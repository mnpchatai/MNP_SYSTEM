import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { HEADER_A, HEADER_B, fractionOf, ole2Bytes, reportRow, reportXlsx, serialOf } from "./mdr-report-fixture.mjs";
import { makeZip } from "./zip-fixture.mjs";

// ล็อตผลิต (Batch lot) ของรายงานทดสอบ MDR: ไฟล์รายงานจำลองสร้างในเทสต์ (สูตร T0001F1 …) ไม่ใช้ไฟล์จริงของห้อง LAB
const require = createRequire(import.meta.url);
const model = require("../../modules/lab-mdr-model.js");
const xlsx = require("../../modules/bom-xlsx.js");

const NOW = new Date(2026, 11, 3, 9).getTime(); // 3 ธ.ค. 2026 เวลาท้องถิ่น
const read = (path, rows, now = NOW) => model.readReportFile(path, reportXlsx(rows), xlsx, now);

test("file kind comes from the first bytes, not the extension", () => {
  assert.equal(model.fileKind(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14])), "zip");
  assert.equal(model.fileKind(reportXlsx([HEADER_A])), "zip", "an ArrayBuffer works, an .xlsx saved as .xls too");
  assert.equal(model.fileKind(ole2Bytes()), "ole2", "the old binary .xls");
  assert.equal(model.fileKind(new TextEncoder().encode("ID 111\r\nName T0001F1")), "other");
  assert.equal(model.fileKind(new Uint8Array([0x50, 0x4b, 0x03])), "other", "too short");
  assert.equal(model.fileKind(new Uint8Array(0)), "other");
  assert.equal(model.fileKind(null), "other");
  assert.equal(model.fileKind(new Uint8Array([9, 0x50, 0x4b, 0x03, 0x04]).subarray(1)), "zip", "a view with an offset");
});

test("report file name: <name> d-m-yy[ n].<ext> → name and production date (20yy), path and the last extension removed", () => {
  const ok = (path) => { const parsed = model.parseReportFileName(path, NOW); assert.equal(parsed.ok, true, path); return [parsed.name, parsed.production_date]; };
  assert.deepEqual(ok("T0001F1 5-11-26.xls"), ["T0001F1", "2026-11-05"], "no zero padding");
  assert.deepEqual(ok("T0002F2 14-1-26.xls"), ["T0002F2", "2026-01-14"]);
  assert.deepEqual(ok("T0001F1 5-11-26 2.xls"), ["T0001F1", "2026-11-05"], "a trailing copy number is ignored");
  assert.deepEqual(ok("T0001F1 5-11-26.xlsx"), ["T0001F1", "2026-11-05"]);
  assert.deepEqual(ok("D:\\reports\\nov\\T0001F1 05-11-26.xls"), ["T0001F1", "2026-11-05"], "a Windows path, a zero-padded day");
  assert.deepEqual(ok("folder/sub/T0001F1 5-11-26 12.XLS"), ["T0001F1", "2026-11-05"], "a path with folders, upper case extension, two-digit copy number");
  assert.deepEqual(ok("T0001F1 5-11-26"), ["T0001F1", "2026-11-05"], "no extension at all");
  assert.deepEqual(ok("SEP-001F1 5-11-26.xls"), ["SEP-001F1", "2026-11-05"], "a formula may contain a dash");
  assert.deepEqual(ok("T0001F1 4-12-26.xls"), ["T0001F1", "2026-12-04"], "tomorrow is the last accepted day");
  assert.deepEqual(ok("T0001F1 1-1-00.xls"), ["T0001F1", "2000-01-01"], "the first accepted day");
  const bad = (path) => { const parsed = model.parseReportFileName(path, NOW); assert.deepEqual([parsed.ok, parsed.reason], [false, model.SKIP.reportBadName], path); };
  bad("T0001F1 31-2-26.xls"); // 31 February
  bad("T0001F1 0-1-26.xls"); // day 0
  bad("T0001F1 5-13-26.xls"); // month 13
  bad("T0001F1.xls"); // no date
  bad("T0001F1 5-11.xls");
  bad("T0001F1 5-11-2026.xls"); // four-digit year
  bad("5-11-26.xls"); // no name
  bad("T0001F1 5-12-26.xls"); // two days after "now": in the future
  bad("T0001F1 5-11-26 (1).xls");
  bad("");
  assert.match(model.SKIP.reportBadName, /ชื่อสูตร วัน-เดือน-ปี.*5-11-26/, "the reason shows the expected form");
});

test("report sheet: header ID, Name, TestDate, Time in either variant; Excel serial date and day fraction become YYYY-MM-DD and HH:MM", async () => {
  for (const header of [HEADER_A, HEADER_B]) {
    const result = await read("T0001F1 5-11-26.xls", [header, reportRow("121", "T0001F1", "2026-11-10", "08:23"), reportRow("212", "T0001F1", "2026-11-10", "16:11")]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.report.rows, [
      { report_id: "121", name: "T0001F1", test_date: "2026-11-10", test_time: "08:23", temperature_c: 155 },
      { report_id: "212", name: "T0001F1", test_date: "2026-11-10", test_time: "16:11", temperature_c: 155 },
    ]);
    assert.deepEqual([result.report.name, result.report.production_date, result.report.bad], ["T0001F1", "2026-11-05", 0]);
  }
  assert.equal(serialOf("2026-11-10"), 46336, "the serial the fixture writes");
  assert.equal(model.reportDate("46336", NOW), "2026-11-10");
  assert.equal(model.reportDate("46336.75", NOW), "2026-11-10", "the fraction of a date cell is dropped");
  assert.equal(model.reportTime(String(0.6743055555555556)), "16:11", "rounded to the nearest second first: 58260.00000000001 s");
  assert.equal(model.reportTime(String(fractionOf("08:23:30"))), "08:23", "seconds are dropped, not rounded up");
  assert.equal(model.reportTime("0"), "00:00");
  assert.equal(model.reportTime("0.99999999"), null, "rounds up to 24:00: not a time");
  assert.equal(model.reportTime("1.5"), null, "a date-time serial is not a day fraction");
});

test("report sheet: text fallbacks, empty rows ignored, unreadable rows counted and not returned", async () => {
  const result = await read("T0001F1 5-11-26.xls", [
    HEADER_A.map((cell) => ` ${cell.toUpperCase()} `), // header: spaces and upper case are fine
    ["121", "T0001F1", "2026-11-10", "8:05", "155"], // ISO date and H:MM text
    ["122", "T0001F1", "2026-11-10T00:00:00", "08:06:59"], // ISO date-time text and H:MM:SS text
    [], // empty
    [null, null, null, null, 155, 30], // the four key cells are empty: ignored
    ["", "T0001F1", serialOf("2026-11-10"), fractionOf("09:00")], // no ID
    ["12 3", "T0001F1", serialOf("2026-11-10"), fractionOf("09:00")], // ID with a space
    ["123", "", serialOf("2026-11-10"), fractionOf("09:00")], // no name
    ["123", "T0001F1", "abc", fractionOf("09:00")], // not a date
    ["123", "T0001F1", serialOf("2026-02-30".replace("30", "28")) + 0, "25:00"], // not a time
    ["123", "T0001F1", serialOf("2099-01-01"), fractionOf("09:00")], // after tomorrow
    ["123", "T0001F1", 5, fractionOf("09:00")], // a serial in 1899
    [131, "T0001F1", serialOf("2026-11-11"), fractionOf("10:00")], // a numeric ID cell
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.report.rows.map((row) => [row.report_id, row.test_date, row.test_time]), [["121", "2026-11-10", "08:05"], ["122", "2026-11-10", "08:06"], ["131", "2026-11-11", "10:00"]]);
  assert.equal(result.report.bad, 7, "the unreadable rows are counted");
});

test("report sheet: the first sheet with the report header is used; no such sheet, a header only, or too many rows is a skip with a reason", async () => {
  const second = await read("T0001F1 5-11-26.xls", [
    { name: "Notes", rows: [["Operator", "note"], ["x", "y"]] },
    { name: "Sheet1", rows: [HEADER_A, reportRow("121", "T0001F1", "2026-11-10", "08:23")] },
    { name: "Sheet2", rows: [HEADER_A, reportRow("999", "T0001F1", "2026-11-10", "09:00")] },
  ]);
  assert.deepEqual(second.report.rows.map((row) => row.report_id), ["121"], "the first matching sheet only");
  const none = await read("T0001F1 5-11-26.xls", [["Operator", "note"], ["x", "y"]]);
  assert.deepEqual([none.ok, none.reason], [false, model.SKIP.reportNoSheet]);
  const wrongOrder = await read("T0001F1 5-11-26.xls", [["Name", "ID", "TestDate", "Time"], ["T0001F1", "121", 1, 0.5]]);
  assert.equal(wrongOrder.reason, model.SKIP.reportNoSheet, "the header must start with ID, Name, TestDate, Time");
  const empty = await read("T0001F1 5-11-26.xls", [HEADER_A]);
  assert.deepEqual([empty.ok, empty.reason], [false, model.SKIP.reportNoRows]);
  const many = await read("T0001F1 5-11-26.xls", [HEADER_A, ...Array.from({ length: model.REPORT_MAX_ROWS + 1 }, (_, index) => reportRow(String(100 + (index % 800)), "T0001F1", "2026-11-10", "08:23"))]);
  assert.deepEqual([many.ok, many.reason], [false, model.SKIP.reportTooMany]);
  const edge = await read("T0001F1 5-11-26.xls", [HEADER_A, ...Array.from({ length: model.REPORT_MAX_ROWS }, () => reportRow("121", "T0001F1", "2026-11-10", "08:23"))]);
  assert.equal(edge.report.rows.length, model.REPORT_MAX_ROWS, "exactly the limit still reads");
  const named = await read("T0001F1.xls", [HEADER_A, reportRow("121", "T0001F1", "2026-11-10", "08:23")]);
  assert.deepEqual([named.ok, named.reason], [false, model.SKIP.reportBadName], "a good sheet with a bad file name is skipped with the expected form");
});

test("reader failures become fixed Thai reasons that never carry file content", async () => {
  const reasons = new Set(Object.values(model.SKIP));
  const secret = "SECRET-ENTRY-NAME";
  const attempts = [
    await model.readReportFile("T0001F1 5-11-26.xls", new TextEncoder().encode("PK not really a zip").buffer, xlsx, NOW),
    await model.readReportFile("T0001F1 5-11-26.xls", makeZip([{ name: `${secret}/document.xml`, data: "<w/>" }]), xlsx, NOW),
    await model.readReportFile("T0001F1 5-11-26.xls", ole2Bytes(), xlsx, NOW),
    await model.readReportFile("T0001F1 5-11-26.xls", reportXlsx([HEADER_A]), null, NOW),
    await model.readReportFile("T0001F1 5-11-26.xls", reportXlsx([HEADER_A]), { openWorkbook: async () => { throw new Error(`${secret} leaked cell text`); } }, NOW),
    await model.readReportFile("T0001F1 5-11-26.xls", reportXlsx([HEADER_A]), { openWorkbook: async () => { throw new Error("เบราว์เซอร์นี้แตกไฟล์ Excel ไม่ได้ ให้คัดลอก"); } }, NOW),
  ];
  assert.deepEqual(attempts.map((attempt) => attempt.ok), Array(6).fill(false));
  assert.ok(attempts.every((attempt) => reasons.has(attempt.reason)), "every reason is one of the fixed texts");
  assert.ok(attempts.every((attempt) => !attempt.reason.includes(secret)));
  assert.equal(attempts[4].reason, model.SKIP.reportUnreadable);
  assert.equal(attempts[5].reason, model.SKIP.reportNoInflate, "a browser without DecompressionStream says so");
});

test("classifyReportFiles: every non-.ini file is a report or skipped with its reason (old .xls, not an MDR file, too big, unreadable)", async () => {
  const good = reportXlsx([HEADER_A, reportRow("121", "T0001F1", "2026-11-10", "08:23")]);
  const files = [
    { name: "nov/T0001F1 5-11-26.xls", size: 9000, kind: "zip", buffer: good },
    { name: "old/T0002F1 5-11-26.xls", size: 20000, kind: "ole2", buffer: null },
    { name: "notes.txt", size: 10, kind: "other", buffer: null },
    { name: "old/Thumbs.db", size: 20000, kind: "ole2", buffer: null },
    { name: "huge.xlsx", size: model.REPORT_MAX_BYTES + 1, kind: "zip", buffer: null },
    { name: "T0003F1 5-11-26.xlsx", size: 100, kind: "zip", buffer: new TextEncoder().encode("PK\u0003\u0004 garbage").buffer },
    { name: "T0004F1 5-11-26 2.xlsx", size: 9000, kind: "zip", buffer: good },
  ];
  const { reports, skipped } = await model.classifyReportFiles(files, xlsx, NOW);
  assert.deepEqual(reports.map((report) => report.file), ["nov/T0001F1 5-11-26.xls", "T0004F1 5-11-26 2.xlsx"]);
  assert.equal(reports.length + skipped.length, files.length, "nothing is dropped silently");
  const reasonOf = (name) => skipped.find((item) => item.file === name)?.reason;
  assert.equal(reasonOf("old/T0002F1 5-11-26.xls"), model.SKIP.oldXls);
  assert.match(model.SKIP.oldXls, /บันทึกเป็น \.xlsx/);
  assert.equal(reasonOf("notes.txt"), model.SKIP.notMdr);
  assert.equal(reasonOf("old/Thumbs.db"), model.SKIP.notMdr, "an OLE2 file that is not named .xls is not an old report");
  assert.equal(reasonOf("huge.xlsx"), model.SKIP.reportTooBig);
  assert.equal(reasonOf("T0003F1 5-11-26.xlsx"), model.SKIP.reportUnreadable);
});

// รายงานที่อ่านแล้ว (รูปแบบเดียวกับ readReportFile) สำหรับทดสอบแผนส่ง
const report = (file, name, production, rows, bad = 0) => ({ file, name, production_date: production, rows: rows.map(([id, rowName, date, time]) => ({ report_id: id, name: rowName, test_date: date, test_time: time })), bad });

test("the name inside the file is compared with the name in the file name: equal sends, the other F1/F2 warns and sends, another formula warns and is not sent", () => {
  const plan = model.planLots([
    report("a/T0001F1 5-11-26.xls", "T0001F1", "2026-11-05", [
      ["121", "T0001F1", "2026-11-10", "08:23"], // same
      ["122", "t0001F1", "2026-11-10", "08:30"], // same, other case: no warning
      ["123", "T0001F2", "2026-11-10", "08:40"], // same formula, other part: warn, send
      ["131", "T0001", "2026-11-10", "08:50"], // no part on the row: warn, no such test
      ["132", "T0009F1", "2026-11-10", "09:00"], // another formula: warn, not sent
    ]),
    report("T0001 5-11-26.xls", "T0001", "2026-11-05", [
      ["211", "T0001F1", "2026-11-11", "08:23"], // the file name has no part: warn, send
      ["212", "T0001", "2026-11-11", "08:30"], // equal but not an F1/F2 name: no such test, no warning
    ]),
  ]);
  assert.deepEqual(plan.items.map((item) => [item.file, item.payload.name, item.payload.report_id]), [
    ["a/T0001F1 5-11-26.xls", "T0001F1", "121"], ["a/T0001F1 5-11-26.xls", "t0001F1", "122"], ["a/T0001F1 5-11-26.xls", "T0001F2", "123"], ["T0001 5-11-26.xls", "T0001F1", "211"],
  ]);
  assert.equal(plan.rows, 7);
  assert.deepEqual(plan.noTest.map((entry) => entry.file), ["a/T0001F1 5-11-26.xls", "T0001 5-11-26.xls"], "a name that is not F1/F2 counts as no test");
  assert.deepEqual(plan.names.map((entry) => [entry.file, entry.expected, entry.count, entry.notSent, entry.names]), [
    ["a/T0001F1 5-11-26.xls", "T0001F1", 3, 2, ["T0001F2", "T0001", "T0009F1"]],
    ["T0001 5-11-26.xls", "T0001", 1, 0, ["T0001F1"]],
  ]);
});

test("payload: exactly the six fields, source_file = base file name without control characters (cut at 200); identical rows go once; batches of at most 25", () => {
  const rows = [["121", "T0001F1", "2026-11-10", "08:23"], ["121", "T0001F1", "2026-11-10", "08:23"], ["122", "T0001F1", "2026-11-10", "08:23"]];
  const plan = model.planLots([report("D:\\r\\T0001F1 5-11-26.xls", "T0001F1", "2026-11-05", rows), report("copy/T0001F1 5-11-26 2.xls", "T0001F1", "2026-11-05", rows)]);
  assert.equal(plan.items.length, 2, "the same row twice in a file or in a copy of the file is sent once");
  assert.deepEqual(model.lotPayload(plan.items[0]), { name: "T0001F1", test_date: "2026-11-10", test_time: "08:23", report_id: "121", production_date: "2026-11-05", source_file: "T0001F1 5-11-26.xls" });
  assert.deepEqual(Object.keys(model.lotPayload(plan.items[0])), ["name", "test_date", "test_time", "report_id", "production_date", "source_file"]);
  const long = model.planLots([report(`x/${"y".repeat(300)}\u0001z.xls`, "T0001F1", "2026-11-05", rows)]);
  assert.equal(long.items[0].payload.source_file.length, 200);
  assert.doesNotMatch(long.items[0].payload.source_file, /[\u0000-\u001f]/);
  const many = model.planLots([report("T0001F1 5-11-26.xls", "T0001F1", "2026-11-05", Array.from({ length: 60 }, (_, index) => [String(111 + index), "T0001F1", "2026-11-10", "08:23"]))]);
  assert.deepEqual(model.chunk(many.items, model.LOT_BATCH).map((batch) => batch.length), [25, 25, 10]);
  assert.equal(model.LOT_BATCH, 25, "the database takes at most 25 rows");
  assert.equal(model.planLots([]).items.length, 0);
});

const respond = (outcomes) => ({
  received: outcomes.length,
  items: outcomes.map((outcome, index) => ({ index: index + 1, outcome: outcome.outcome ?? outcome, test_id: 1, machine_id: outcome.machine_id ?? "111", id_differs: outcome.id_differs ?? false, stored_production_date: outcome.stored ?? null })),
});

test("tally: every outcome of the batch is recorded once; an answer that does not line up with the batch is an error and changes nothing", () => {
  const plan = model.planLots([report("T0001F1 5-11-26.xls", "T0001F1", "2026-11-05", [["121", "T0001F1", "2026-11-10", "08:23"], ["122", "T0001F1", "2026-11-10", "08:30"], ["123", "T0001F1", "2026-11-10", "08:40"], ["131", "T0001F1", "2026-11-10", "08:50"], ["132", "T0001F1", "2026-11-10", "09:00"]])]);
  const tally = model.newLotTally();
  model.tallyLotOutcomes(tally, plan.items, respond(["set", "unchanged", "no_result", "ambiguous", { outcome: "conflict", stored: "2026-11-01" }]));
  assert.deepEqual(model.LOT_OUTCOMES.map((key) => tally[key].length), [1, 1, 1, 1, 1]);
  assert.equal(tally.conflict[0].stored, "2026-11-01");
  assert.equal(tally.conflict[0].item, plan.items[4], "the conflict keeps its item so it can be sent again with replace");
  const before = JSON.stringify(tally);
  const batch = plan.items.slice(0, 2);
  for (const bad of [{ items: [] }, null, { items: [{ outcome: "set" }] }, respond(["set", "other"]), { items: [{ index: 1, outcome: "set" }, { index: 5, outcome: "set" }] }, { received: 7, items: respond(["set", "set"]).items }]) {
    assert.throws(() => model.tallyLotOutcomes(tally, batch, bad), /LAB_MDR_LOT_RESPONSE/);
  }
  assert.throws(() => model.tallyLotOutcomes(tally, batch, respond(["set", "bogus"])), /LAB_MDR_LOT_RESPONSE/);
  assert.equal(JSON.stringify(tally), before, "a rejected answer leaves the tally as it was");
});

test("summary data: counts, the not-set groups, each warning with the files it concerns, and the conflict lines", () => {
  const plan = model.planLots([
    report("a/T0001F1 5-11-26.xls", "T0001F1", "2026-11-05", [
      ["121", "T0001F1", "2026-11-10", "08:23"], // set
      ["122", "T0001F1", "2026-11-10", "08:30"], // set, production after the test date? no: before
      ["123", "T0001F1", "2026-11-10", "08:40"], // no result
      ["124", "T0001F1", "2026-11-10", "08:50"], // ambiguous
      ["125", "T0001F1", "2026-11-10", "09:00"], // conflict
      ["126", "T0001F1", "2026-11-10", "09:10"], // unchanged
      ["127", "T0009F1", "2026-11-10", "09:20"], // another formula
    ], 2),
    report("b/T0002F1 20-12-25.xls", "T0002F1", "2025-12-20", [["211", "T0002F1", "2026-03-01", "10:00"]]), // 71 days before the test: old
    report("c/T0003F1 5-11-26.xls", "T0003F1", "2026-11-05", [["311", "T0003F1", "2026-11-01", "10:00"]]), // production after the test date
  ]);
  const tally = model.newLotTally();
  model.tallyLotOutcomes(tally, plan.items.slice(0, 6), respond([{ outcome: "set", machine_id: "121" }, { outcome: "set", machine_id: "112", id_differs: true }, "no_result", "ambiguous", { outcome: "conflict", stored: "2026-11-01" }, "unchanged"]));
  model.tallyLotOutcomes(tally, plan.items.slice(6), respond(["set", "set"]));
  const lots = { sent: plan.items.length, plan, tally };
  const summary = model.lotReport(lots);
  assert.deepEqual([summary.sent, summary.set, summary.unchanged, summary.noTest, summary.ambiguous, summary.conflicts], [8, 4, 1, 1, 1, 1]);
  assert.deepEqual(summary.problems.map((group) => [group.key, group.count, group.entries]), [["no_result", 1, ["a/T0001F1 5-11-26.xls"]], ["ambiguous", 1, ["a/T0001F1 5-11-26.xls"]]]);
  const warning = (key) => summary.warnings.find((group) => group.key === key);
  assert.deepEqual(warning("after").entries, ["c/T0003F1 5-11-26.xls"], "production date after the test date");
  assert.deepEqual(warning("old").entries, ["b/T0002F1 20-12-25.xls"], "more than 60 days before the test date");
  assert.deepEqual(warning("id").entries, ["a/T0001F1 5-11-26.xls (รายงาน 122 · เครื่อง 112)"], "both IDs are shown");
  assert.deepEqual(warning("name").entries, ["a/T0001F1 5-11-26.xls (ชื่อไฟล์ T0001F1 · ในไฟล์ T0009F1 · ไม่ได้ส่ง 1 แถว)"]);
  assert.deepEqual([warning("bad").count, warning("bad").entries], [2, ["a/T0001F1 5-11-26.xls · 2 แถว"]], "unreadable rows are reported with their count");
  assert.deepEqual(summary.conflictLines, ["a/T0001F1 5-11-26.xls · T0001F1 10 พ.ย. 2569 09:00 · วันผลิตเดิม 1 พ.ย. 2569 · ใหม่ 5 พ.ย. 2569"], "stored and new date");
  // exactly 60 days is not "more than 60"
  const edge = model.planLots([report("b/T0002F1 1-1-26.xls", "T0002F1", "2026-01-01", [["211", "T0002F1", "2026-03-02", "10:00"]])]);
  const edgeTally = model.tallyLotOutcomes(model.newLotTally(), edge.items, respond(["set"]));
  assert.equal(model.lotReport({ sent: 1, plan: edge, tally: edgeTally }).warnings.length, 0);
  assert.equal(model.LOT_OLD_DAYS, 60);
  // the same files uploaded again (every row unchanged) still carry the date and ID warnings: they describe the stored lot, not the write
  const again = model.newLotTally();
  model.tallyLotOutcomes(again, plan.items.slice(6), respond([{ outcome: "unchanged", machine_id: "219", id_differs: true }, "unchanged"]));
  const repeat = model.lotReport({ sent: 2, plan: { ...plan, names: [], bad: [] }, tally: again });
  assert.deepEqual([repeat.set, repeat.unchanged], [0, 2]);
  assert.deepEqual(repeat.warnings.map((group) => [group.key, group.count]), [["after", 1], ["old", 1], ["id", 1]]);
});

test("lot text and the label that replaces \"ID <machine_id>\": lot with the specimen, production date with the ID, or the ID alone", () => {
  const base = { machine_id: "112", formula: "T0001", production_date: "2026-11-05", lot_mill: 1, lot_strand: 2, lot_specimen: 3, lot_report_id: "123" };
  assert.equal(model.formatLot(base), "051126-T0001-1-2");
  assert.equal(model.formatLot({ ...base, lot_mill: null, lot_strand: null, lot_specimen: null }), "051126-T0001", "the report ID has no digits: date and formula only");
  assert.equal(model.formatLot({ ...base, production_date: null }), "");
  assert.equal(model.formatLot(base, "SEP-001"), "051126-SEP-001-1-2", "a formula passed in wins (and may contain a dash)");
  assert.deepEqual(model.lotLabel(base), { kind: "lot", lot: "051126-T0001-1-2", main: "051126-T0001-1-2", sub: "ชิ้นที่ 3", text: "051126-T0001-1-2 · ชิ้นที่ 3" });
  assert.deepEqual(model.lotLabel({ ...base, lot_mill: null, lot_strand: null, lot_specimen: null, lot_report_id: "A1B" }), { kind: "date", lot: "051126-T0001", main: "051126-T0001", sub: "ID 112", text: "051126-T0001 · ID 112" });
  assert.deepEqual(model.lotLabel({ machine_id: "112", formula: "T0001", production_date: null }), { kind: "none", lot: "", main: "ID 112", sub: "", text: "ID 112" });
  assert.equal(model.lotLabel({ machine_id: "112" }).text, "ID 112", "a test from a feed without the new keys");
  assert.equal(model.lotLabel({ ...base, lot_mill: 0 }).kind, "date", "a digit outside 1-9 is not a lot digit");
  assert.equal(model.idDiffers(base), true, "report ID 123 against machine ID 112");
  assert.equal(model.idDiffers({ ...base, lot_report_id: "112" }), false);
  assert.equal(model.idDiffers({ machine_id: "112", lot_report_id: null }), false);
  assert.equal(model.ddmmyy("2026-01-04"), "040126");
});

test("the feed's lot keys: missing = null (an old database), text digits become numbers, impossible values are dropped, the formula is attached", () => {
  const [old, full, odd] = model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-10", test_time: "08:23:00" },
    { id: 2, machine_id: "112", test_date: "2026-11-10", test_time: "08:30", production_date: "2026-11-05", lot_mill: "1", lot_strand: 2, lot_specimen: "3", lot_report_id: "123" },
    { id: 3, machine_id: "113", test_date: "2026-11-10", test_time: "08:40", production_date: "2026-02-30", lot_mill: 0, lot_strand: 10, lot_specimen: "x", lot_report_id: "" },
  ], "T0001");
  assert.deepEqual([old.production_date, old.lot_mill, old.lot_strand, old.lot_specimen, old.lot_report_id, old.formula], [null, null, null, null, null, "T0001"]);
  assert.deepEqual([full.production_date, full.lot_mill, full.lot_strand, full.lot_specimen, full.lot_report_id], ["2026-11-05", 1, 2, 3, "123"]);
  assert.deepEqual([odd.production_date, odd.lot_mill, odd.lot_strand, odd.lot_specimen, odd.lot_report_id], [null, null, null, null, null]);
  assert.equal(model.normalizeTests([{ machine_id: "1", test_date: "2026-11-10", test_time: "08:23" }])[0].formula, "", "no formula given");
});

test("lot search text: ddmmyy-formula[-mill[-strand]] against the known formulas, preferring a reading whose formula exists", () => {
  const formulas = ["T0001", "T0002", "SEP-001", "SEP"];
  const found = (text, list = formulas) => { const parsed = model.parseLotQuery(text, list); assert.equal(parsed.ok, true, text); return [parsed.lot, parsed.formula, parsed.date, parsed.mill, parsed.strand]; };
  assert.deepEqual(found("051126-T0001-1-2"), ["051126-T0001-1-2", "T0001", "2026-11-05", 1, 2], "the full lot");
  assert.deepEqual(found("051126-T0001-3"), ["051126-T0001-3", "T0001", "2026-11-05", 3, null], "without the strand");
  assert.deepEqual(found("051126-T0001"), ["051126-T0001", "T0001", "2026-11-05", null, null], "without the mill");
  assert.deepEqual(found("051126-SEP-001"), ["051126-SEP-001", "SEP-001", "2026-11-05", null, null], "a formula that contains a dash");
  assert.deepEqual(found("051126-SEP-001-2-3"), ["051126-SEP-001-2-3", "SEP-001", "2026-11-05", 2, 3]);
  assert.deepEqual(found("051126-SEP-2"), ["051126-SEP-2", "SEP", "2026-11-05", 2, null], "the reading whose formula exists");
  assert.deepEqual(found("051126-t0001-1"), ["051126-T0001-1", "T0001", "2026-11-05", 1, null], "the known formula's spelling is used");
  assert.deepEqual(found("  051126–T0001–1  "), ["051126-T0001-1", "T0001", "2026-11-05", 1, null], "spaces and en dashes");
  assert.deepEqual(found("051126-T0002", [{ formula: "T0002", tests: 3 }]), ["051126-T0002", "T0002", "2026-11-05", null, null], "feed formula items work too");
  assert.deepEqual(found("051126-A-1", ["A", "A-1"]), ["051126-A-1", "A-1", "2026-11-05", null, null], "two readings exist: the longer formula");
  assert.deepEqual(model.parseLotQuery("051126-T9999-1", formulas), { ok: false, error: "formula", formula: "T9999-1" }, "unknown formula");
  for (const garbage of ["", "hello", "T0001", "5-11-26-T0001", "051126", "051126-", "051126T0001", null, undefined, "0511266-T0001"]) {
    assert.equal(model.parseLotQuery(garbage, formulas).error, "format", String(garbage));
  }
  assert.equal(model.parseLotQuery("311326-T0001", formulas).error, "date", "day 31, month 13");
  assert.equal(model.parseLotQuery("300226-T0001", formulas).error, "date", "30 February");
  assert.equal(model.parseLotQuery("051126-T0001", []).error, "formula", "no formulas to match");
  assert.equal(model.parseLotQuery(`051126-${"A".repeat(100)}`, formulas).error, "format", "too long");
  assert.match(model.lotError({ error: "format" }), /ddmmyy-สูตร-โม่-เส้น.*051126-B0005-1-1/);
  assert.equal(model.lotError({ error: "formula", formula: "T9999" }, "ทดสอบการสุกของยาง"), "ไม่พบสูตร “T9999” ในผลทดสอบการสุกของยาง");
  assert.match(model.lotError({ error: "date" }), /ไม่ใช่วันที่ที่มีจริง/);
});

test("lot filter from the URL: read against the page's formula; a test belongs to the lot by production date and the mill/strand when given", () => {
  assert.deepEqual(model.lotFilter("051126-T0001-1-2", "T0001"), { lot: "051126-T0001-1-2", date: "2026-11-05", mill: 1, strand: 2 });
  assert.deepEqual(model.lotFilter("051126-T0001", "T0001"), { lot: "051126-T0001", date: "2026-11-05", mill: null, strand: null });
  assert.deepEqual(model.lotFilter("051126-SEP-001-2", "SEP-001"), { lot: "051126-SEP-001-2", date: "2026-11-05", mill: 2, strand: null }, "the page's formula decides, so a dash in it is not ambiguous");
  assert.equal(model.lotFilter("051126-T0002-1", "T0001"), null, "a lot of another formula");
  assert.equal(model.lotFilter("051126-T0001-1-2-3", "T0001"), null);
  assert.equal(model.lotFilter("051126-T0001-0", "T0001"), null, "a mill must be 1-9");
  assert.equal(model.lotFilter("300226-T0001", "T0001"), null, "30 February");
  assert.equal(model.lotFilter("", "T0001"), null);
  assert.equal(model.lotFilter("051126-T0001", ""), null);
  const test = (overrides) => ({ production_date: "2026-11-05", lot_mill: 1, lot_strand: 2, lot_specimen: 3, ...overrides });
  const whole = model.lotFilter("051126-T0001", "T0001");
  const mill = model.lotFilter("051126-T0001-1", "T0001");
  const strand = model.lotFilter("051126-T0001-1-2", "T0001");
  assert.deepEqual([whole, mill, strand].map((filter) => model.inLot(test({}), filter)), [true, true, true]);
  assert.deepEqual([whole, mill, strand].map((filter) => model.inLot(test({ lot_strand: 3 }), filter)), [true, true, false]);
  assert.deepEqual([whole, mill, strand].map((filter) => model.inLot(test({ lot_mill: 2 }), filter)), [true, false, false]);
  assert.deepEqual([whole, mill].map((filter) => model.inLot(test({ production_date: "2026-11-06" }), filter)), [false, false], "another production date");
  assert.deepEqual([whole, mill].map((filter) => model.inLot(test({ production_date: null, lot_mill: null, lot_strand: null, lot_specimen: null }), filter)), [false, false], "a test without a lot is in no lot");
  assert.equal(model.inLot(test({ lot_mill: null, lot_strand: null, lot_specimen: null }), whole), true, "a lot without digits belongs to the whole lot only");
  assert.equal(model.inLot(test({}), null), false);
});

test("routes keep the lot with the formula only; a lot that is not shaped like a lot is dropped; the round trip is stable", () => {
  const params = (query) => new URLSearchParams(query);
  const route = model.readRoute(params("module=mdr&part=F2&formula=T0001&date=2026-11-10&lot=051126-T0001-1-2"));
  assert.deepEqual(route, { part: "F2", formula: "T0001", date: "2026-11-10", lot: "051126-T0001-1-2" });
  assert.equal(model.routeUrl(route), "#/lab?module=mdr&part=F2&formula=T0001&date=2026-11-10&lot=051126-T0001-1-2");
  assert.deepEqual(model.readRoute(params(model.routeUrl(route).split("?")[1])), route, "round trip");
  assert.equal(model.routeUrl({ part: "F1", formula: "T0001", lot: "051126-T0001" }), "#/lab?module=mdr&part=F1&formula=T0001&lot=051126-T0001");
  assert.equal(model.routeUrl({ part: "F1", lot: "051126-T0001" }), "#/lab?module=mdr&part=F1", "no formula: no lot");
  assert.equal(model.readRoute(params("module=mdr&lot=051126-T0001")).lot, "", "no formula: no lot");
  for (const lot of ["<x>", "5-11-26-T0001", "051126-", "051126", `051126-${"A".repeat(60)}`]) {
    assert.equal(model.readRoute(params(`module=mdr&formula=T0001&lot=${encodeURIComponent(lot)}`)).lot, "", lot);
  }
  assert.equal(model.routeUrl({ part: "F1", formula: "T0001", date: "2026-11-10" }), "#/lab?module=mdr&part=F1&formula=T0001&date=2026-11-10", "without a lot the link is as before");
});
