import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// ล็อตผลิต (Batch lot) ในหน้ารายงานทดสอบ MDR: ป้ายแทน "ID <machine_id>" ตาราง ปุ่มเส้น ป้ายตอนชี้ ผลอัปโหลด ค้นหาและตัวกรองล็อต
const require = createRequire(import.meta.url);
require("../../modules/lab-range.js");
const model = require("../../modules/lab-mdr-model.js");
globalThis.MNP_LAB_MDR = model;
globalThis.MNP_LAB_SECTIONS = require("../../modules/lab-sections.js");
const views = require("../../modules/lab-mdr-views.js");

const count = (text, pattern) => (text.match(pattern) ?? []).length;
const visibleText = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const curve = Array.from({ length: 301 }, (_, second) => Math.min(8, 2 + second * 0.05));
const base = { test_date: "2026-11-10", temperature_c: 155, set_minutes: 5, ml: 2, mh: 8, ts2_s: 40, t90_s: 160 };
// หนึ่งครั้งมีล็อตครบ (ID ในรายงาน 123 ต่างจากเครื่อง 112) · หนึ่งครั้งมีวันผลิตแต่ ID ในรายงานไม่ใช่ 3 หลัก · หนึ่งครั้งยังไม่มีล็อต
const rows = [
  { ...base, id: 1, machine_id: "112", test_time: "08:23", production_date: "2026-11-05", lot_mill: 1, lot_strand: 2, lot_specimen: 3, lot_report_id: "123" },
  { ...base, id: 2, machine_id: "113", test_time: "08:40", production_date: "2026-11-05", lot_mill: null, lot_strand: null, lot_specimen: null, lot_report_id: "A1B" },
  { ...base, id: 3, machine_id: "11<b>", test_time: "09:00" },
];
const tests = model.normalizeTests(rows, "T0001");
const days = model.groupByDate(tests);
const formulas = [{ formula: "T0001", tests: 3, days: 1, last_date: "2026-11-10" }, { formula: "T0002", tests: 1, days: 1, last_date: "2026-11-10" }];

test("results table: the first column is headed ล็อต (Batch lot) and shows the lot with the specimen, the production date with the ID, or the ID with a mark", () => {
  const html = views.resultsTable("F1", days, []);
  assert.match(html, /<th scope="col" class="sticky">ล็อต \(Batch lot\)<\/th>/);
  assert.doesNotMatch(html, /<th scope="col" class="sticky">ID<\/th>/);
  const [lot, date, none] = ["051126-T0001-1-2", "051126-T0001", "ID 11&lt;b&gt;"].map((main) => html.split("<tr>").find((row) => row.includes(`>${main}<`)));
  assert.match(lot, /<span class="lab-mdr-lotmain" title="051126-T0001-1-2 · ชิ้นที่ 3">051126-T0001-1-2<\/span>/);
  assert.match(lot, /<small class="lab-mdr-lotsub">ชิ้นที่ 3<\/small>/);
  assert.match(date, /<small class="lab-mdr-lotsub">ID 113<\/small>/, "the report ID is not three digits: the production date and the machine ID");
  assert.match(date, /title="051126-T0001 · ID 113"/);
  assert.doesNotMatch(date, /ยังไม่มีไฟล์รายงาน/);
  assert.match(none, /<small class="lab-mdr-nolot" title="[^"]*ไฟล์รายงานทดสอบ[^"]*">ยังไม่มีไฟล์รายงาน<\/small>/, "no lot yet: the row says why (no report file has this test)");
  assert.equal(count(html, />ยังไม่มีไฟล์รายงาน</g), 1, "once per row without a lot, and only there");
  assert.doesNotMatch(html, /ยังไม่ระบุล็อต/, "the old wording gave no reason");
  assert.doesNotMatch(none, /lab-mdr-lotsub/);
  assert.doesNotMatch(html, /11<b>/, "the machine ID is escaped");
  assert.match(lot, /class="sticky lab-mdr-lotcell"/, "the first column stays a sticky row header");
});

test("results table: a report ID that differs from the machine file ID gets a mark that names both IDs; equal IDs do not", () => {
  const html = views.resultsTable("F1", days, []);
  const marks = html.match(/<span class="lab-mdr-iddiff"[^>]*>/g) ?? [];
  assert.equal(marks.length, 2, "123 vs 112, and A1B vs 113; the row without a report ID has none");
  assert.match(marks[0], /title="ID ในรายงานทดสอบ 123 ต่างจาก ID ของไฟล์เครื่อง 112"/);
  assert.match(marks[0], /aria-label="ID ในรายงานทดสอบ 123 ต่างจาก ID ของไฟล์เครื่อง 112"/);
  assert.match(marks[0], /role="img"/);
  const same = views.resultsTable("F1", model.groupByDate(model.normalizeTests([{ ...rows[0], lot_report_id: "112" }], "T0001")), []);
  assert.doesNotMatch(same, /lab-mdr-iddiff/);
  const hostile = views.resultsTable("F1", model.groupByDate(model.normalizeTests([{ ...rows[0], machine_id: "9\"><i>", lot_report_id: "A\"><b>" }], "T0001")), []);
  assert.doesNotMatch(hostile, /<i>|<b>/, "both IDs are escaped in the title");
});

test("a feed without the lot keys (migration not applied) shows the ID as before, with the per-row note", () => {
  const old = model.normalizeTests([{ ...base, id: 9, machine_id: "112", test_time: "08:23" }], "T0001");
  const html = views.resultsTable("F2", model.groupByDate(old), []);
  assert.match(html, /<span class="lab-mdr-lotmain" title="ID 112">ID 112<\/span>/);
  assert.equal(count(html, />ยังไม่มีไฟล์รายงาน</g), 1);
});

test("torque chart buttons carry the same label; the picked-line tooltip, the phone strip and the t90 tooltip use it for F1 and F2", () => {
  for (const partKey of ["F1", "F2"]) {
    const view = views.curveView(days, ["2026-11-10"], tests.map((test) => ({ id: test.id, curve })), 1);
    assert.deepEqual(view.series.map((item) => item.label), ["051126-T0001-1-2 · ชิ้นที่ 3", "051126-T0001 · ID 113", "ID 11<b>"]);
    assert.match(view.legend, /<span>051126-T0001-1-2 · ชิ้นที่ 3<\/span><small>08:23<\/small>/);
    assert.match(view.legend, /<span>051126-T0001 · ID 113<\/span>/);
    assert.match(view.legend, /<span>ID 11&lt;b&gt;<\/span>/);
    assert.doesNotMatch(view.legend, /11<b>/);
    const [first, , third] = view.series;
    const tip = views.pickTipHtml({ item: first, second: 100, torque: 5 }, partKey);
    assert.match(tip, /<span class="lab-mdr-lotname">051126-T0001-1-2 · ชิ้นที่ 3<\/span>/);
    assert.doesNotMatch(tip, />ID 112</, "the machine ID is replaced by the lot, not repeated");
    assert.match(views.pickTipHtml({ item: third, second: 100, torque: 5 }, partKey), /<span class="lab-mdr-lotname">ID 11&lt;b&gt;<\/span>/);
    const strip = views.stripHtml({ item: first, second: 100, torque: 5 }, partKey);
    assert.match(strip, /<span class="lab-mdr-lotname">051126-T0001-1-2 · ชิ้นที่ 3<\/span>/);
    assert.equal(count(strip, /051126-T0001-1-2/g), 1, "once on the strip");
    const rowsTip = views.tipHtml(view.series.map((item) => ({ color: item.color, machineId: item.machineId, label: item.label, t90: item.t90 })));
    assert.match(rowsTip, /<span class="lab-mdr-lotname">051126-T0001 · ID 113<\/span><b>2:40<\/b>/);
    assert.match(views.tipHtml([{ color: "#fff", machineId: "112", t90: 166 }]), /ID 112<\/span><b>2:46<\/b>/, "a row without a label falls back to the ID");
  }
});

test("trend chart: the point tooltip names the test by its label (the page's own tip, no native <title> on points)", () => {
  const chart = views.trendSvg(days, "t90_s", 600, "F1");
  assert.doesNotMatch(chart.svg, /<title>/);
  const points = chart.geometry.points.filter((point) => point.kind === "test");
  const tips = points.map((point) => views.trendTipHtml(point, "t90_s", "F1"));
  assert.ok(tips.some((tip) => /10 พ\.ย\. 2569 · 08:23[\s\S]*051126-T0001-1-2 · ชิ้นที่ 3[\s\S]*t90 \(นาที:วินาที\)<b>2:40</.test(tip)), "date, time, lot label and value");
  assert.ok(tips.some((tip) => /10 พ\.ย\. 2569 · 09:00[\s\S]*ID 11&lt;b&gt;/.test(tip)), "a test without a lot is named by its escaped ID");
  const strips = points.map((point) => views.trendStripHtml(point, "t90_s", "F1"));
  assert.ok(strips.some((strip) => /051126-T0001-1-2 · ชิ้นที่ 3[\s\S]*10 พ\.ย\. <span class="lab-mdr-year">2569<\/span> · 08:23[\s\S]*t90<b>2:40</.test(strip)), "the phone strip: label and date on line 1, value on line 2");
  assert.equal(views.trendStripHtml(null, "t90_s", "F1"), '<span class="lab-mdr-strip-hint">แตะหรือชี้ที่จุดเพื่อดูค่า</span>');
});

test("lot search form on the overview and the formula page; the active lot is a chip that clears the filter; the other tab keeps the lot", () => {
  const overview = views.overview("F1", formulas);
  assert.match(overview, /<form class="lab-mdr-lotform" id="mdr-lot-form" role="search"/);
  assert.match(overview, /<input class="input" type="search" id="mdr-lot" name="lot"[^>]*aria-label="ค้นหาล็อต \(Batch lot\)"/);
  assert.match(overview, /title="รูปแบบ ddmmyy-สูตร-โม่-เส้น/, "the format is explained in the title, not in permanent text");
  assert.match(overview, /<p class="lab-mdr-lotmsg" id="mdr-lot-msg" role="status" hidden>/);
  assert.equal(count(overview, /id="mdr-lot-form"/g), 1);
  assert.doesNotMatch(views.overview("F1", []), /mdr-lot-form/, "no formulas: the empty state alone");
  const route = { part: "F1", formula: "T0001", date: "", lot: "051126-T0001-1" };
  const page = views.formulaBody(route, { formulas, tests: model.groupByDate ? tests.filter((test) => model.inLot(test, model.lotFilter(route.lot, "T0001"))) : [], curveDate: null, curves: [], lot: { filter: model.lotFilter(route.lot, "T0001") } });
  assert.match(page, /id="mdr-lot-form"/);
  assert.match(page, /<span class="lab-mdr-lotchip" role="group" aria-label="ตัวกรองล็อต"><span>ล็อต <b>051126-T0001-1<\/b><\/span><a class="lab-mdr-lotchip-x" href="#\/lab\?module=mdr&amp;part=F1&amp;formula=T0001" aria-label="ล้างตัวกรองล็อต 051126-T0001-1" title="ล้างตัวกรองล็อต">×<\/a><\/span>/);
  assert.equal(count(page, /lab-mdr-lotchip"/g), 1);
  assert.doesNotMatch(views.formulaBody({ ...route, lot: "" }, { formulas, tests, curveDate: null, curves: [] }), /lab-mdr-lotchip/, "no lot: no chip");
  const shell = views.page(route);
  assert.match(shell, /href="#\/lab\?module=mdr&amp;part=F2&amp;formula=T0001&amp;lot=051126-T0001-1" data-part="F2"/, "the F2 tab keeps formula and lot");
  assert.match(shell, /href="#\/lab\?module=mdr&amp;part=F1" data-part="F1" aria-current="page"/, "the open tab goes back to the list");
  assert.match(views.page({ part: "F1", formula: "T0001", lot: "" }), /href="#\/lab\?module=mdr&amp;part=F2&amp;formula=T0001" data-part="F2"/);
  assert.match(views.partTabs("F1", "T0001", "051126-T0001"), /part=F2&amp;formula=T0001&amp;lot=051126-T0001/);
});

test("lot filter empty states: no test of the formula carries the lot, or the text in the link is not a lot of this formula", () => {
  const route = { part: "F2", formula: "T0001", date: "", lot: "051126-T0001-3" };
  const none = views.formulaBody(route, { formulas, tests: [], curveDate: null, curves: [], lot: { filter: model.lotFilter(route.lot, "T0001") } });
  assert.match(visibleText(none), /ไม่พบผลทดสอบการพองตัวของยางของสูตร “T0001” ที่ระบุล็อต “051126-T0001-3”/);
  assert.match(none, /lab-mdr-lotchip/, "the filter can be removed from here");
  const unreadable = views.formulaBody({ ...route, lot: "051126-T0002-1" }, { formulas, tests: [], curveDate: null, curves: [], lot: { filter: null } });
  assert.match(visibleText(unreadable), /อ่านล็อตไม่ได้ ใช้รูปแบบ ddmmyy-สูตร-โม่-เส้น/);
  assert.doesNotMatch(unreadable, /ที่ระบุล็อต/);
  assert.match(views.formulaBody({ ...route, lot: "" }, { formulas, tests: [], curveDate: null, curves: [], }), /ไม่พบผลทดสอบการพองตัวของยางของสูตร “T0001”<|ไม่พบผลทดสอบการพองตัวของยางของสูตร “T0001”/, "without a lot the old message");
});

// ผลการตั้งล็อต: สรุปจาก model.lotReport
const report = (file, name, production, list, bad = 0) => ({ file, name, production_date: production, rows: list.map(([id, rowName, date, time]) => ({ report_id: id, name: rowName, test_date: date, test_time: time })), bad });
const respond = (outcomes) => ({ received: outcomes.length, items: outcomes.map((outcome, index) => ({ index: index + 1, outcome: outcome.outcome ?? outcome, test_id: 1, machine_id: outcome.machine_id ?? "111", id_differs: outcome.id_differs ?? false, stored_production_date: outcome.stored ?? null })) });
function lots() {
  const plan = model.planLots([
    report("a/T0001F1 5-11-26.xls", "T0001F1", "2026-11-05", [
      ["121", "T0001F1", "2026-11-10", "08:23"], ["122", "T0001F1", "2026-11-10", "08:30"], ["123", "T0001F1", "2026-11-10", "08:40"], ["124", "T0001F1", "2026-11-10", "08:50"],
      ["125", "T0001F1", "2026-11-10", "09:00"], ["126", "T0001F1", "2026-11-10", "09:10"], ["127", "T0009F1", "2026-11-10", "09:20"],
    ], 2),
    report("b/T0002F1 20-12-25.xls", "T0002F1", "2025-12-20", [["211", "T0002F1", "2026-03-01", "10:00"]]),
    report("c/<img src=x>T0003F1 5-11-26.xls", "T0003F1", "2026-11-05", [["311", "T0003F1", "2026-11-01", "10:00"]]),
  ]);
  const tally = model.newLotTally();
  model.tallyLotOutcomes(tally, plan.items.slice(0, 6), respond([{ outcome: "set", machine_id: "121" }, { outcome: "set", machine_id: "112", id_differs: true }, "no_result", "ambiguous", { outcome: "conflict", stored: "2026-11-01" }, "unchanged"]));
  model.tallyLotOutcomes(tally, plan.items.slice(6), respond(["set", "set"]));
  return { sent: plan.items.length, unsupported: false, failed: null, replacing: false, plan, tally };
}
const result = (extra = {}) => views.uploadResult({ added: { F1: 0, F2: 0 }, duplicates: 0, failed: null, skipped: [], curves: null, ...extra });

test("upload summary, lot part: how many tests got a lot, already had it, found no test or were ambiguous", () => {
  const html = result({ lots: lots() });
  assert.match(html, /<strong>ตั้งล็อต 4 ครั้ง<\/strong>/);
  assert.match(html, /มีล็อตเดียวกันอยู่แล้ว 1 ครั้ง — ไม่ได้บันทึกซ้ำ/);
  assert.match(html, /<summary>ตั้งล็อตไม่ได้ 2 แถว<\/summary>/);
  assert.match(html, /<strong>ยังไม่มีผลทดสอบของแถวนี้[^<]*<\/strong> · 1 แถว<small>a\/T0001F1 5-11-26\.xls<\/small>/);
  assert.match(html, /<strong>มีผลทดสอบหลายครั้งที่ชื่อ วันที่ เวลาเดียวกัน[^<]*<\/strong> · 1 แถว/);
  assert.doesNotMatch(html, /เพิ่มผลใหม่ 0 ครั้ง/, "a round with only report files does not report \"0 new results\"");
  assert.match(result({ lots: lots(), added: { F1: 2, F2: 0 } }), /เพิ่มผลใหม่ 2 ครั้ง/);
  assert.match(result({ lots: lots(), failed: "x" }), /lab-mdr-result-error/);
});

test("upload summary, warnings: each one names its files and rows; both IDs are shown; everything from the files is escaped", () => {
  const html = result({ lots: lots() });
  assert.match(html, /<summary>ควรตรวจ 5 เรื่อง<\/summary>/);
  assert.match(html, /<strong>วันผลิตอยู่หลังวันทดสอบ[^<]*<\/strong> · 1 แถว<small>c\/&lt;img src=x&gt;T0003F1 5-11-26\.xls<\/small>/, "production date after the test date");
  assert.match(html, /<strong>วันผลิตก่อนวันทดสอบเกิน 60 วัน<\/strong> · 1 แถว<small>b\/T0002F1 20-12-25\.xls<\/small>/);
  assert.match(html, /<strong>ID ในรายงานต่างจาก ID ของไฟล์เครื่อง<\/strong> · 1 แถว<small>a\/T0001F1 5-11-26\.xls \(รายงาน 122 · เครื่อง 112\)<\/small>/);
  assert.match(html, /<strong>ชื่อในไฟล์รายงานต่างจากชื่อไฟล์<\/strong> · 1 แถว<small>a\/T0001F1 5-11-26\.xls \(ชื่อไฟล์ T0001F1 · ในไฟล์ T0009F1 · ไม่ได้ส่ง 1 แถว\)/);
  assert.match(html, /<strong>แถวที่อ่าน ID วันที่ หรือเวลาไม่ได้ \(ไม่ได้ส่ง\)<\/strong> · 2 แถว/);
  assert.doesNotMatch(html, /<img/, "file names are escaped");
});

test("upload summary, conflicts: stored and new production date are shown with a replace button; no conflict, no button; replacing disables it", () => {
  const html = result({ lots: lots() });
  assert.match(html, /<strong>วันผลิตไม่ตรงกับที่บันทึกไว้ 1 ครั้ง<\/strong> — ยังไม่ได้เปลี่ยน/);
  assert.match(html, /<button type="button" class="btn secondary small" id="mdr-lots-replace">แทนที่ด้วยวันผลิตใหม่<\/button>/);
  assert.match(html, /วันผลิตเดิม 1 พ\.ย\. 2569 · ใหม่ 5 พ\.ย\. 2569/, "both dates");
  assert.equal(count(html, /id="mdr-lots-replace"/g), 1);
  const busy = result({ lots: { ...lots(), replacing: true } });
  assert.match(busy, /id="mdr-lots-replace" disabled>กำลังแทนที่…<\/button>/);
  const done = lots();
  done.tally.conflict = [];
  assert.doesNotMatch(result({ lots: done }), /mdr-lots-replace|วันผลิตไม่ตรงกับ/);
});

test("upload summary: a database without the function says lots cannot be saved yet (nothing else is hidden); a failure is shown", () => {
  const plan = model.planLots([report("a/T0001F1 5-11-26.xls", "T0001F1", "2026-11-05", [["121", "T0001F1", "2026-11-10", "08:23"]])]);
  const html = result({ added: { F1: 2, F2: 0 }, lots: { sent: 1, unsupported: true, failed: null, plan, tally: model.newLotTally() } });
  assert.match(html, /ยังบันทึกล็อตไม่ได้ — ฐานข้อมูลยังไม่รองรับ \(รายงาน 1 แถวยังไม่ได้ส่ง ผลทดสอบบันทึกตามปกติ\)/);
  assert.match(html, /เพิ่มผลใหม่ 2 ครั้ง/, "the result files are still reported");
  assert.doesNotMatch(html, /ตั้งล็อต \d+ ครั้ง|mdr-lots-replace/);
  const failed = result({ lots: { sent: 1, unsupported: false, failed: "ตั้งล็อตไม่สำเร็จ 1 แถว: <b>", plan, tally: model.newLotTally() } });
  assert.match(failed, /<p class="lab-mdr-result-error">ตั้งล็อตไม่สำเร็จ 1 แถว: &lt;b&gt;<\/p>/);
  assert.equal(result({ lots: null }), result({}), "no lots part when no report was read");
});

test("the file report skips (old .xls, bad file name …) go through the same skipped list", () => {
  const html = result({ skipped: [{ reason: model.SKIP.oldXls, files: ["old/T0001F1 5-11-26.xls"] }, { reason: model.SKIP.reportBadName, files: ["T0001F1.xls"] }] });
  assert.match(html, /<summary>ข้าม 2 ไฟล์<\/summary>/);
  assert.match(html, /<strong>ไฟล์ \.xls แบบเก่าอ่านไม่ได้ ให้เปิดใน Excel แล้วบันทึกเป็น \.xlsx<\/strong>/);
  assert.match(html, /ชื่อไฟล์ต้องเป็น “ชื่อสูตร วัน-เดือน-ปี” เช่น B0005F1 5-11-26/);
});

test("upload control: menu and button no longer say only .ini; the picker accepts result files and reports; popup rules kept", () => {
  const page = views.page({ part: "F1", formula: "", date: "", lot: "" });
  assert.match(page, /aria-label="อัปโหลดไฟล์ MDR"[^>]*>[\s\S]*<span>อัปโหลด<span class="lab-mdr-upload-rest">ไฟล์ MDR<\/span><\/span>/, "the accessible name stays the full text when a phone shortens the label");
  assert.match(page, /<input type="file" id="mdr-pick-files" accept="\.ini,\.xls,\.xlsx" multiple hidden data-attachment-skip \/>/);
  assert.match(page, /<small>ผล \.ini หรือรายงานทดสอบ \.xlsx เลือกได้หลายไฟล์<\/small>/);
  assert.match(page, /id="mdr-upload-menu" role="menu" data-popup hidden/, "the menu still uses the shared popup rule");
  assert.doesNotMatch(views.overview("F1", []), /\(\.ini\)/);
  assert.match(views.overview("F1", []), /กด “อัปโหลดไฟล์ MDR” แล้วเลือกไฟล์หรือโฟลเดอร์ของวัน/);
});
