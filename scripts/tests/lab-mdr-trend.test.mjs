// สัญญาณแนวโน้มของรายงานทดสอบ MDR (SPC run rules · 20270211010000_lab_mdr_trend_alerts.sql)
//   กติกา (model.trendDays / trendSignals) · วงจรของแถว (model.trendApply) · ชุดข้อมูลเดียวกับ supabase/tests/database/lab_mdr_trend_alerts.test.sql ให้ผลเดียวกัน
//   หน้าเว็บ (คอลัมน์ "แนวโน้ม" · แถบสัญญาณ · กราฟ ML/MH · เน้นช่วงที่เตือน) · ลิงก์แจ้งเตือนทั้ง 3 ช่องทาง · Supabase จำลอง (?mdrtrend=1)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
require("../../modules/lab-range.js");
const model = require("../../modules/lab-mdr-model.js");
globalThis.MNP_LAB_MDR = model;
globalThis.MNP_LAB_SECTIONS = require("../../modules/lab-sections.js");
const views = require("../../modules/lab-mdr-views.js");
const { createMockSupabase } = await import("../pilot-harness-mock.mjs");

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").split("\r\n").join("\n");
const MIGRATION = read("supabase/migrations/20270211010000_lab_mdr_trend_alerts.sql");
const visibleText = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// ผลทดสอบ F2 (30 นาที 155 °C) วันละครั้งต่อค่า ML ตั้งแต่ first · MH คงที่ (ไม่มีสัญญาณ) · เหมือน pg_temp.days ของเทสต์ฐานข้อมูล
const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const daysOf = (first, values, extra = {}) => values.map((ml, index) => ({ test_date: addDays(first, index), test_time: "08:00", machine_id: "M1", set_minutes: 30, temperature_c: 155, ml, mh: 100000, ...extra }));
const signalsOf = (tests, part = "F2") => model.trendEvaluate(tests, part).signals;
const BASE = [10, 12, 10, 12, 10, 12];

/* ---------- กติกา ---------- */

test("shift: 7 days above the mean of all earlier days fire at 13 test days, not at 12; a day equal to the mean breaks it", () => {
  const twelve = daysOf("2026-10-01", [...BASE, 13, 13, 13, 13, 13, 13]);
  assert.deepEqual(signalsOf(twelve), [], "12 test days are one short");
  const thirteen = daysOf("2026-10-01", [...BASE, 13, 13, 13, 13, 13, 13, 13]);
  const [signal, ...rest] = signalsOf(thirteen);
  assert.deepEqual(rest, []);
  assert.deepEqual({ ...signal }, { set_minutes: 30, temperature_c: 155, metric: "ml", rule: "shift", direction: "up", first_date: "2026-10-07", last_date: "2026-10-13", points: 7, ref_mean: 11, ref_sd: 1.095445, ref_days: 6 });
  const equal = daysOf("2026-10-01", [...BASE, 13, 13, 13, 11, 13, 13, 13]);
  assert.deepEqual(signalsOf(equal), [], "a point equal to the reference mean is neither above nor below");
  const down = daysOf("2026-10-01", [...BASE, 9, 9, 9, 9, 9, 9, 9]);
  assert.deepEqual(signalsOf(down).map((item) => [item.rule, item.direction]), [["shift", "down"]]);
});

test("trend: 5 strictly rising days fire with 6 reference days before them (11), not with 5 (10); a flat step breaks it", () => {
  const ten = daysOf("2026-10-01", [10, 12, 10, 12, 10, 11.1, 11.2, 11.3, 11.4, 11.5]);
  assert.deepEqual(signalsOf(ten), [], "10 test days are one short");
  const eleven = [...daysOf("2026-09-30", [12]), ...ten];
  assert.deepEqual(signalsOf(eleven).map((item) => ({ rule: item.rule, direction: item.direction, first: item.first_date, last: item.last_date, points: item.points, ref: item.ref_days })),
    [{ rule: "trend", direction: "up", first: "2026-10-06", last: "2026-10-10", points: 5, ref: 6 }]);
  const flat = [...daysOf("2026-09-30", [12]), ...daysOf("2026-10-01", [10, 12, 10, 12, 10, 11.1, 11.2, 11.2, 11.4, 11.5])];
  assert.deepEqual(signalsOf(flat), [], "equal neighbours are not strictly rising");
  const falling = daysOf("2026-10-01", [10, 12, 10, 12, 10, 12, 11.5, 11.4, 11.3, 11.2, 11.1]);
  assert.deepEqual(signalsOf(falling).map((item) => [item.rule, item.direction]), [["trend", "down"]]);
});

test("edge: 2 of the last 3 days beyond AVG ± 2SD of the earlier days fire at 9 test days, not at 8; SD 0 and a single odd day do not", () => {
  assert.deepEqual(signalsOf(daysOf("2026-10-01", [...BASE, 5, 11])), [], "8 test days are one short");
  const nine = signalsOf(daysOf("2026-10-01", [...BASE, 5, 11, 5]));
  assert.deepEqual(nine.map((item) => ({ rule: item.rule, direction: item.direction, first: item.first_date, points: item.points, mean: item.ref_mean, sd: item.ref_sd })),
    [{ rule: "edge", direction: "down", first: "2026-10-07", points: 3, mean: 11, sd: 1.095445 }]);
  assert.deepEqual(signalsOf(daysOf("2026-10-01", [10, 10, 10, 10, 10, 10, 10, 15, 15])), [], "a reference with SD 0 has no edge");
  assert.deepEqual(signalsOf(daysOf("2026-10-01", [...BASE, ...BASE, 30])), [], "one odd day among 13 fires nothing");
  // ขอบพอดี: d²(r−1) = 4r·spread ไม่นับว่าเกิน (เทียบจำนวนเต็ม ไม่มีเศษทศนิยม) · 6 วัน 10/12 (AVG 11 · 2SD = 2.190890…) → 13.19089 ยังไม่เกิน · 13.19090 เกิน
  assert.deepEqual(signalsOf(daysOf("2026-10-01", [...BASE, 13.19089, 11, 13.19089])), []);
  assert.deepEqual(signalsOf(daysOf("2026-10-01", [...BASE, 13.1909, 11, 13.1909])).map((item) => item.rule), ["edge"]);
});

test("a point is the mean of one test day (rounded half up in millionths, like div in SQL); F2 no-swell t90 and empty values are not counted", () => {
  const sameDay = [{ test_date: "2026-10-01", ml: 1.0000005 }, { test_date: "2026-10-01", ml: 1.0000004 }, { test_date: "2026-10-02", ml: 2 }]
    .map((row) => ({ ...row, test_time: "08:00", set_minutes: 30, temperature_c: 155, mh: 9 }));
  const ml = model.trendDays(sameDay, "F2").find((group) => group.metric === "ml");
  // 1.0000005 → 1000001 (ครึ่งปัดขึ้น) · 1.0000004 → 1000000 · ค่าเฉลี่ย (2000001 / 2) = 1000000.5 → 1000001
  assert.deepEqual(ml.points.map((point) => [point.date, point.k]), [["2026-10-01", 1000001n], ["2026-10-02", 2000000n]]);
  const swell = { test_date: "2026-10-01", test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1000, mh: 1005, t90_s: 600 };
  assert.equal(model.trendValue(swell, "t90_s", "F2"), null, "F2 that did not swell: t90 left out");
  assert.equal(model.trendValue(swell, "t90_s", "F1"), 600, "the rule is for F2 only");
  assert.equal(model.trendValue({ ts2_s: null }, "ts2_s", "F2"), null);
  assert.deepEqual(model.trendDays([{ ...swell, mh: 2000, t90_s: 1795 }], "F2").map((group) => group.metric), ["ml", "mh"], "t90 at the end of the test is not counted either");
});

test("groups are per condition: 13 days split over two temperatures are two short groups", () => {
  const tests = daysOf("2026-10-01", [...BASE, 13, 13, 13, 13, 13, 13, 13]).map((row, index) => ({ ...row, temperature_c: index % 2 ? 165 : 155 }));
  assert.deepEqual(signalsOf(tests), []);
  assert.equal(model.trendEvaluate(tests, "F2").days, 7);
  assert.equal(model.trendEvaluate(tests, "F2").enough, false);
});

/* ---------- วงจรของแถว (เหมือน private.lab_mdr_trend_refresh) ---------- */

test("lifecycle: new row, still firing grows the run, resolve, quiet re-activation within 12 hours keeps the acknowledgement, a new row after 12 hours", () => {
  const rows = [];
  let id = 0;
  const apply = (tests, now) => model.trendApply(rows, { formula: "TRSHIFT", part: "F2", evaluation: model.trendEvaluate(tests, "F2"), now, nextId: () => ++id });
  const T0 = Date.parse("2026-12-04T08:00:00Z");
  let tests = daysOf("2026-10-01", [...BASE, 13, 13, 13, 13, 13, 13, 13]);
  assert.equal(apply(tests, T0).length, 1, "one new row (to notify)");
  tests = [...tests, ...daysOf("2026-10-14", [13])];
  assert.equal(apply(tests, T0 + 1000).length, 0, "still firing: no new row");
  assert.deepEqual([rows[0].first_date, rows[0].last_date, rows[0].points], ["2026-10-07", "2026-10-14", 8]);
  Object.assign(rows[0], { acknowledged_at: "2026-12-04T09:00:00Z", acknowledged_by_name: "แล็บ สอง", ack_note: "สารตัวเร่งล็อตใหม่" });
  tests = [...tests, ...daysOf("2026-10-15", [9])];
  apply(tests, T0 + 2000);
  assert.equal(rows[0].active, false, "gone: resolved");
  tests = [...tests, { ...daysOf("2026-10-15", [17])[0], machine_id: "M2" }];
  assert.equal(apply(tests, T0 + 3000).length, 0, "back within 12 hours: no new row");
  assert.deepEqual([rows.length, rows[0].active, rows[0].ack_note, rows[0].last_date], [1, true, "สารตัวเร่งล็อตใหม่", "2026-10-15"]);
  tests = [...tests, { ...daysOf("2026-10-15", [1])[0], machine_id: "M3" }];
  apply(tests, T0 + 4000);
  assert.equal(rows[0].active, false);
  tests = [...tests, { ...daysOf("2026-10-15", [30])[0], machine_id: "M4" }];
  const opened = apply(tests, T0 + 4000 + 13 * 3600 * 1000);
  assert.equal(opened.length, 1, "after 12 hours: a new row that notifies again");
  assert.deepEqual([rows.length, opened[0].acknowledged_at, opened[0].points], [2, null, 7]);
});

test("lifecycle: a direction flip closes the old row and opens one in the new direction; another formula is left alone", () => {
  const rows = [{ id: 99, formula: "OTHER", part: "F2", set_minutes: 30, temperature_c: 155, metric: "ml", rule: "shift", direction: "up", active: true, resolved_at: null }];
  let id = 0;
  const apply = (tests) => model.trendApply(rows, { formula: "TRFLIP", part: "F2", evaluation: model.trendEvaluate(tests, "F2"), now: Date.parse("2026-12-04T08:00:00Z"), nextId: () => ++id });
  apply(daysOf("2026-10-01", [...BASE, 13, 13, 13, 13, 13, 13, 13]));
  apply(daysOf("2026-10-01", [...BASE, 13, 13, 13, 13, 13, 13, 13]).map((row) => ({ ...row, ml: row.ml === 13 ? 9 : row.ml })));
  assert.deepEqual(rows.filter((row) => row.formula === "TRFLIP").map((row) => [row.direction, row.active]), [["up", false], ["down", true]]);
  assert.equal(rows[0].active, true, "rows of another formula are not touched");
});

/* ---------- ข้อความ: หน้าเว็บกับฐานข้อมูลใช้คำเดียวกัน ---------- */

test("alert text and date range match the database's message functions", () => {
  assert.equal(model.trendAlertText({ metric: "ml", rule: "shift", direction: "up", points: 7 }), "ML สูงกว่าค่าอ้างอิง 7 วันทดสอบติดกัน");
  assert.equal(model.trendAlertText({ metric: "t90_s", rule: "trend", direction: "down", points: 5 }), "t90 ต่ำลงต่อเนื่อง 5 วันทดสอบ");
  assert.equal(model.trendAlertText({ metric: "mh", rule: "edge", direction: "up", points: 3 }), "MH เกินขอบบน 2 ใน 3 วันทดสอบล่าสุด");
  assert.equal(model.trendAlertText({ metric: "ts2_s", rule: "edge", direction: "down", points: 3 }), "ts2 ต่ำกว่าขอบล่าง 2 ใน 3 วันทดสอบล่าสุด");
  for (const piece of ["'ค่าอ้างอิง '", "' วันทดสอบติดกัน'", "'ต่อเนื่อง '", "' วันทดสอบ'", "' 2 ใน 3 วันทดสอบล่าสุด'", "'สูงกว่า'", "'ต่ำกว่า'", "'สูงขึ้น'", "'ต่ำลง'", "'เกินขอบบน'", "'ต่ำกว่าขอบล่าง'"]) {
    assert.ok(MIGRATION.includes(piece), `the migration composes ${piece}`);
  }
  assert.equal(model.formatDateRange("2026-10-07", "2026-10-13"), "7–13 ต.ค. 2569");
  assert.equal(model.formatDateRange("2026-10-28", "2026-11-03"), "28 ต.ค.–3 พ.ย. 2569");
  assert.equal(model.formatDateRange("2025-12-28", "2026-01-03"), "28 ธ.ค. 2568–3 ม.ค. 2569");
  assert.equal(model.formatDateRange("2026-10-13", "2026-10-13"), "13 ต.ค. 2569");
  assert.ok(MIGRATION.includes("'/lab/mdr/' || v_alert.part || '/' || v_alert.formula"), "the notification links to /lab/mdr/<part>/<formula>");
});

/* ---------- หน้าเว็บ ---------- */

const ALERT = { id: 7, formula: "A2004", set_minutes: 5, temperature_c: 160, metric: "ml", rule: "shift", direction: "up", first_date: "2026-11-20", last_date: "2026-12-01", points: 7, ref_mean: 2.01, ref_sd: 0.02, ref_days: 9, acknowledged: false, acknowledged_at: null, acknowledged_by_name: null, ack_note: null };
const SUMMARY = {
  min_days: 9,
  formulas: [{ formula: "A2004", days: 20 }, { formula: "B0005", days: 14 }, { formula: "C0001", days: 4 }, { formula: "D0001", days: 12 }],
  alerts: [ALERT, { ...ALERT, id: 8, metric: "t90_s", rule: "trend", points: 5 }, { ...ALERT, id: 9, formula: "D0001", rule: "edge", metric: "mh", acknowledged: true, acknowledged_at: "2026-12-02T03:00:00Z", acknowledged_by_name: "แล็บ <หนึ่ง>", ack_note: "เปลี่ยนล็อต & ตรวจแล้ว" }, { id: "x" }],
};

test("list column: a count of warnings (unacknowledged stronger), ปกติ, or a dash whose reason is ข้อมูลยังไม่พอ", () => {
  const summary = views.trendFromSummary(SUMMARY);
  assert.equal(summary.alerts.length, 3, "a malformed alert row is skipped");
  const results = new Map(["A2004", "B0005", "C0001", "D0001", "E0001"].map((name) => [name, views.trendResult(summary, name)]));
  assert.deepEqual({ ...results.get("A2004"), alerts: undefined }, { alerts: undefined, count: 2, unacked: 2 });
  assert.deepEqual(results.get("B0005"), { ok: true, days: 14 });
  assert.deepEqual(results.get("C0001"), { few: true, days: 4, min: 9 });
  assert.deepEqual(results.get("E0001"), { few: true, days: 0, min: 9 }, "a formula the answer does not list has no test days yet");
  const a = views.trendCell(results.get("A2004"));
  assert.match(a, /class="lab-mdr-trend-badge is-new"/);
  assert.match(visibleText(a), /^2 สัญญาณ ยังไม่รับทราบ 2$/);
  assert.match(a, /title="ML สูงกว่าค่าอ้างอิง 7 วันทดสอบติดกัน · 20 พ.ย.–1 ธ.ค. 2569\nt90 สูงขึ้นต่อเนื่อง 5 วันทดสอบ · 20 พ.ย.–1 ธ.ค. 2569"/);
  assert.match(views.trendCell(results.get("D0001")), /class="lab-mdr-trend-badge is-acked"[^>]*title="MH เกินขอบบน 2 ใน 3 วันทดสอบล่าสุด · 20 พ.ย.–1 ธ.ค. 2569 \(รับทราบแล้ว\)"/);
  assert.equal(visibleText(views.trendCell(results.get("B0005"))), "ปกติ");
  const few = views.trendCell(results.get("C0001"));
  assert.match(few, /<button type="button" class="lab-mdr-oor-na" data-trend-why="few" aria-expanded="false" title="ข้อมูลยังไม่พอ: มี 4 วันทดสอบ ต้องมีอย่างน้อย 9">–/);
  assert.equal(views.trendReason(results.get("C0001")), "ข้อมูลยังไม่พอ: มี 4 วันทดสอบ ต้องมีอย่างน้อย 9");
  assert.match(views.trendCell({ failed: true }), /data-trend-why="failed"[^>]*title="อ่านสัญญาณแนวโน้มไม่สำเร็จ"/);
  assert.match(views.trendCell(undefined), /lab-mdr-trend-wait/);
  assert.equal(views.trendFromSummary([]), null, "the out-of-range answer (an array) is not a trend answer");
  assert.equal(views.trendFromSummary({ formulas: [] }), null);
  assert.deepEqual(views.sortByTrend(["B0005", "C0001", "D0001", "A2004", "E0001"], new Map([...results].filter(([name]) => name !== "E0001"))),
    ["A2004", "D0001", "B0005", "E0001", "C0001"], "unacknowledged first, then acknowledged, ปกติ, still reading, dash last");
});

test("formula list: the trend column sits after the out-of-range column, is hidden without the RPC, sorts on its own, and the reason row spans 6 columns", () => {
  const formulas = [{ formula: "A2004", tests: 60, days: 20, last_date: "2026-12-01" }, { formula: "B0005", tests: 40, days: 14, last_date: "2026-12-02" }];
  const results = new Map([["A2004", { ok: true, days: 20 }], ["B0005", { alerts: [ALERT], count: 1, unacked: 1 }]]);
  const html = views.overview("F1", formulas, { trend: results });
  assert.match(html, /นอกช่วงอ้างอิง \(30 วัน\)[\s\S]*id="mdr-trend-sort"[^>]*>แนวโน้ม/);
  assert.match(html, /data-oor="A2004">[\s\S]*?<\/td>\s*<td class="num lab-mdr-trend-col" data-trend-cell="A2004"><span class="lab-mdr-trend-ok">ปกติ<\/span><\/td>/);
  assert.doesNotMatch(views.overview("F1", formulas, { trend: null }), /data-trend-cell|mdr-trend-sort/, "no RPC = no column");
  const sorted = views.overview("F1", formulas, { trend: results, trendSorted: true, sorted: true });
  assert.ok(sorted.indexOf('data-formula="B0005"') < sorted.indexOf('data-formula="A2004"'), "sorted by the trend column");
  assert.match(sorted, /<th scope="col" class="num lab-mdr-trend-col" aria-sort="descending">/);
  assert.doesNotMatch(sorted, /lab-mdr-oor-head" aria-sort/, "one sorted column at a time");
  assert.equal(views.outOfRangeWhyRow("A2004", "เหตุผล", 6), '<tr class="lab-mdr-oor-whyrow"><td colspan="6" id="mdr-oor-why" role="status">A2004: เหตุผล</td></tr>');
});

test("formula page strip: plain-text alerts, a รับทราบ button with a required cause for writers, the acknowledgement once given, no strip when normal", () => {
  const summary = views.trendFromSummary(SUMMARY);
  const a = views.trendResult(summary, "A2004");
  const writer = views.trendStrip(a, { canAck: true, conditions: 1, focused: 7 });
  assert.match(writer, /<h2 class="lab-mdr-alerts-title"[^>]*>.*สัญญาณแนวโน้ม<\/h2>/);
  assert.match(writer, /data-trend-alert="7" aria-pressed="true"[^>]*><span class="lab-mdr-alert-text">ML สูงกว่าค่าอ้างอิง 7 วันทดสอบติดกัน<\/span><span class="lab-mdr-alert-when">20 พ.ย.–1 ธ.ค. 2569<\/span>/);
  assert.match(writer, /data-trend-alert="8" aria-pressed="false"/);
  assert.equal((writer.match(/data-trend-ack="\d+"[^>]*>รับทราบ</g) ?? []).length, 2);
  assert.doesNotMatch(writer, /นาที · 160 °C/, "one condition: not repeated in the strip");
  assert.match(views.trendStrip(a, { canAck: true, conditions: 2 }), /20 พ.ย.–1 ธ.ค. 2569 · 5 นาที · 160 °C/, "several conditions: each alert says its condition");
  const open = views.trendStrip(a, { canAck: true, ackOpen: 8 });
  assert.match(open, /<form class="lab-mdr-ack" data-ack-form="8" novalidate>[\s\S]*<label class="lab-mdr-ack-label" for="mdr-ack-note">สาเหตุ \(จำเป็น\)<\/label>[\s\S]*maxlength="500"/);
  assert.doesNotMatch(open, /<dialog|data-popup/, "inline, no popup");
  const reader = views.trendStrip(a, { canAck: false });
  assert.doesNotMatch(reader, /data-trend-ack|<form/, "view-only accounts get no button");
  assert.match(visibleText(reader), /ยังไม่รับทราบ/);
  const acked = views.trendStrip(views.trendResult(summary, "D0001"), { canAck: true });
  assert.match(acked, /<p class="lab-mdr-alert-ack" title="รับทราบเมื่อ [^"]+">รับทราบแล้ว โดย แล็บ &lt;หนึ่ง&gt; · เปลี่ยนล็อต &amp; ตรวจแล้ว<\/p>/, "names and causes are escaped");
  assert.doesNotMatch(acked, /data-trend-ack/);
  assert.equal(views.trendStrip(views.trendResult(summary, "B0005")), "", "normal: no strip");
  assert.equal(views.trendStrip({ failed: true }), "");
  assert.equal(views.trendStrip(views.trendResult(summary, "C0001")), "", "too few days: said once under the chart (views.trendFewText), not in the strip");
  assert.match(views.trendStrip({ ok: true }, { notice: "สัญญาณนี้หายไปแล้ว" }), /<p class="lab-mdr-alerts-notice" role="status">สัญญาณนี้หายไปแล้ว<\/p>/);
});

test("acknowledge: the cause is trimmed and must be 3–500 characters; database errors become user-safe Thai messages", () => {
  assert.deepEqual(views.ackNote("  ab  "), { ok: false, message: "พิมพ์สาเหตุอย่างน้อย 3 ตัวอักษร" });
  assert.deepEqual(views.ackNote("  abc "), { ok: true, note: "abc" });
  assert.deepEqual(views.ackNote("ก".repeat(500)), { ok: true, note: "ก".repeat(500) });
  assert.equal(views.ackNote("ก".repeat(501)).ok, false);
  assert.equal(views.ackNote(null).ok, false);
  assert.deepEqual(views.ackError({ message: "LAB_MDR_TREND_ALREADY_ACKNOWLEDGED" }), { message: "มีผู้รับทราบสัญญาณนี้แล้ว", refresh: true });
  assert.equal(views.ackError({ message: "LAB_MDR_TREND_NOT_ACTIVE" }).refresh, true);
  assert.equal(views.ackError({ message: "LAB_MDR_TREND_NOT_FOUND" }).refresh, true);
  assert.equal(views.ackError({ message: "LAB_MDR_TREND_INVALID_NOTE" }).refresh, false);
  assert.match(views.ackError({ message: "NOT_AUTHORIZED" }).message, /ดูได้อย่างเดียว/);
  assert.match(views.ackError({ message: "SANDBOX_MODULE_UNSUPPORTED" }).message, /โหมดทดสอบ/);
  assert.equal(views.ackError({ message: "timeout" }), null, "anything else goes to friendlyError");
});

test("trend chart: ML and MH are extra buttons after t90 without a normal band; a tapped alert highlights its run, reference and edge line", () => {
  const tests = model.normalizeTests(daysOf("2026-10-01", [...BASE, 5, 11, 5]).map((row, index) => ({ id: index + 1, ...row, mh: 20 + index, t90_s: 600 })));
  const days = model.groupByDate(tests);
  assert.deepEqual(views.chartModes(days).map((mode) => mode.key), ["delta", "t90_s", "ml", "mh"]);
  assert.deepEqual(views.trendModes(days).map((mode) => mode.key), ["delta", "t90_s"], "the band keys (out-of-range column, ▲▼) are unchanged");
  assert.match(views.trendCard({ formula: "A2004" }, days), /data-trend="t90_s" aria-pressed="false">t90<\/button><button[^>]*data-trend="ml"[^>]*>ML<\/button><button[^>]*data-trend="mh"[^>]*>MH</);
  const plain = views.trendSvg(days, "ml", 800, "F2");
  assert.equal(plain.hasBand, false);
  assert.equal(plain.note, "ยังไม่มีค่าอ้างอิง: ต้องมีผลอย่างน้อย 10 ผลใน 2 วันทดสอบ มี 9 ผล 9 วัน", "ML never gets a band; with too few results it has no reference value either");
  assert.equal(plain.hasCentre, false);
  assert.doesNotMatch(plain.svg, /lab-mdr-band|is-out/);
  const [signal] = signalsOf(tests);
  const alert = { ...signal, id: 1 };
  const lit = views.trendSvg(days, "ml", 800, "F2", null, "30|155", null, alert);
  assert.equal(lit.highlighted, true);
  assert.match(lit.svg, /<rect class="lab-mdr-run"[^>]*><title>ML ต่ำกว่าขอบล่าง 2 ใน 3 วันทดสอบล่าสุด · 7–9 ต.ค. 2569<\/title><\/rect>/);
  assert.match(lit.svg, /<line class="lab-mdr-ref"[^>]*><title>ค่าอ้างอิง ML [^<]*\(AVG รายวันของ 6 วันทดสอบก่อนช่วงที่เตือน\)<\/title>/);
  assert.match(lit.svg, /<line class="lab-mdr-limit"[^>]*><title>ขอบล่าง ML /);
  assert.equal((lit.svg.match(/lab-mdr-avg-pt is-run/g) ?? []).length, 3, "the 3 run days are ringed");
  assert.equal(views.trendSvg(days, "mh", 800, "F2", null, "30|155", null, alert).highlighted, false, "another metric: no highlight");
  assert.equal(views.trendSvg(days, "ml", 800, "F2", null, "30|160", null, alert).highlighted, false, "another condition: no highlight");
  const outside = views.trendSvg(days, "ml", 800, "F2", { start: 0, end: 3 }, "30|155", null, alert);
  assert.match(outside.note, /ช่วงที่เตือน \(7–9 ต.ค. 2569\) อยู่นอกช่วงวันที่เลือก/);
});

/* ---------- ลิงก์ของแจ้งเตือน (กระดิ่ง · push · อีเมล) ---------- */

function extractFunction(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `${signature} not found`);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}

test("bell, push and email: /lab/mdr/<F1|F2>/<formula> opens the formula page; anything else does not", () => {
  const context = vm.createContext({ encodeURIComponent, Array });
  vm.runInContext(extractFunction(read("app.js"), "function notificationHref("), context);
  const href = (url) => vm.runInContext("notificationHref", context)({ request_id: null, action_url: url, kind: "event", digest: null });
  const pushOutput = ts.transpileModule(read("supabase/functions/notify-push/payload.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const pushExports = {};
  vm.runInNewContext(pushOutput, { exports: pushExports, URL, encodeURIComponent, Array, String });
  const push = (url) => pushExports.pushUrlFor({ request_id: null, action_url: url, kind: "event", digest: null });
  const emailSource = extractFunction(read("supabase/functions/notify-email/index.ts"), "function linkFor(");
  const emailOutput = ts.transpileModule(`type PendingNotification = { request_id: string | null; action_url: string | null };\n${emailSource}`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const emailContext = vm.createContext({ encodeURIComponent, appBaseUrl: () => "https://example.test/app" });
  vm.runInContext(`${emailOutput}\nglobalThis.linkFor = linkFor;`, emailContext);
  const email = (url) => vm.runInContext("linkFor", emailContext)({ request_id: null, action_url: url });
  for (const [url, hash] of [["/lab/mdr/F1/A2004", "#/lab?module=mdr&part=F1&formula=A2004"], ["/lab/mdr/F2/B-0.5_x", "#/lab?module=mdr&part=F2&formula=B-0.5_x"]]) {
    assert.equal(href(url), hash, `bell ${url}`);
    assert.equal(push(url), hash, `push ${url}`);
    assert.equal(email(url), `https://example.test/app/${hash}`, `email ${url}`);
    assert.equal(hash, model.routeUrl(model.readRoute(new URLSearchParams(hash.split("?")[1]))), "the page reads the same route back");
  }
  for (const url of ["/lab/mdr/F3/A2004", "/lab/mdr/F1/", "/lab/mdr/F1/A 1", "/lab/mdr/F1/A2004/x", "/lab/mdr"]) {
    assert.equal(href(url), null, `bell ${url}`);
    assert.equal(push(url), "#/notifications", `push ${url}`);
    assert.equal(email(url), "https://example.test/app/#/notifications", `email ${url}`);
  }
});

/* ---------- Supabase จำลอง (?mdrtrend=1) ---------- */

test("harness mock: ?mdrtrend=1 shows an unacknowledged shift and trend, an acknowledged edge, a normal and a too-few formula; ack follows the RPC rules", async () => {
  const { client } = createMockSupabase({ sandbox: true, mdrTrendDemo: true, now: () => Date.parse("2026-12-04T03:00:00Z") });
  const rpc = (name, args) => client.rpc(name, args);
  const { data, error } = await rpc("app_lab_mdr_trend", { p_part: "F1", p_formula: null });
  assert.equal(error, null);
  const summary = views.trendFromSummary(data);
  const state = Object.fromEntries(["DEMO-SHIFT", "DEMO-TREND", "DEMO-EDGE", "DEMO-OK", "DEMO-FEW"].map((name) => {
    const result = views.trendResult(summary, name);
    return [name, result.alerts ? result.alerts.map((alert) => `${alert.metric} ${alert.rule} ${alert.direction}${alert.acknowledged ? " acked" : ""}`) : result.ok ? "ok" : `few ${result.days}`];
  }));
  assert.deepEqual(state, {
    "DEMO-SHIFT": ["ml shift up"], "DEMO-TREND": ["t90_s trend up"], "DEMO-EDGE": ["mh edge up acked"], "DEMO-OK": "ok", "DEMO-FEW": "few 5",
  });
  // กติกาเดียวกับหน้าเว็บ: model.trendEvaluate ของฟีดสูตรนั้นได้สัญญาณเดียวกับคำตอบของ RPC
  const feed = await rpc("app_lab_mdr_feed", { p_part: "F1", p_formula: "DEMO-SHIFT", p_date: null });
  const local = model.trendEvaluate(model.normalizeTests(feed.data.tests, "DEMO-SHIFT"), "F1").signals.map((item) => [item.metric, item.rule, item.direction, item.first_date, item.last_date]);
  assert.deepEqual(local, data.alerts.filter((alert) => alert.formula === "DEMO-SHIFT").map((alert) => [alert.metric, alert.rule, alert.direction, alert.first_date, alert.last_date]));
  const shift = data.alerts.find((alert) => alert.formula === "DEMO-SHIFT");
  assert.equal((await rpc("app_lab_mdr_trend_ack", { p_id: shift.id, p_note: " ab " })).error.message, "LAB_MDR_TREND_INVALID_NOTE");
  assert.equal((await rpc("app_lab_mdr_trend_ack", { p_id: 9999, p_note: "ตรวจแล้ว" })).error.message, "LAB_MDR_TREND_NOT_FOUND");
  assert.equal((await rpc("app_lab_mdr_trend_ack", { p_id: shift.id, p_note: "  ตรวจแล้ว  " })).error, null);
  assert.equal((await rpc("app_lab_mdr_trend_ack", { p_id: shift.id, p_note: "ซ้ำ" })).error.message, "LAB_MDR_TREND_ALREADY_ACKNOWLEDGED");
  const after = await rpc("app_lab_mdr_trend", { p_part: "F1", p_formula: "DEMO-SHIFT" });
  assert.deepEqual(after.data.alerts.map((alert) => [alert.acknowledged, alert.ack_note]), [[true, "ตรวจแล้ว"]]);
  assert.deepEqual(after.data.formulas, [{ formula: "DEMO-SHIFT", days: 20 }]);
  assert.equal((await rpc("app_lab_mdr_trend", { p_part: "F3" })).error.message, "LAB_MDR_INVALID_PART");
  const plainMock = createMockSupabase({ sandbox: true, now: () => Date.parse("2026-12-04T03:00:00Z") });
  assert.deepEqual((await plainMock.client.rpc("app_lab_mdr_trend", { p_part: "F1", p_formula: null })).data, { min_days: 9, formulas: [], alerts: [] }, "without the switch: no demo formulas");
});

/* ---------- การโหลดของหน้า (lab-mdr-page.js ในกล่อง vm) ---------- */

function pageSetup(respond) {
  const calls = [];
  const elements = new Map();
  const cells = new Map();
  const removed = [];
  const element = (selector) => {
    if (!elements.has(selector)) {
      const node = {
        value: "", textContent: "", hidden: false, disabled: false, clientWidth: 600, listeners: {}, _html: "",
        addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute() {}, getAttribute() { return ""; }, removeAttribute() {}, classList: { toggle() {} },
        querySelector: (inner) => element(inner), querySelectorAll: () => [], contains: () => false, focus() {}, click() {},
      };
      Object.defineProperty(node, "innerHTML", {
        get() { return this._html; },
        set(html) {
          this._html = html;
          if (selector !== "#mdr-body") return;
          cells.clear();
          for (const match of html.matchAll(/data-trend-cell="([^"]+)">([\s\S]*?)<\/td>/g)) cells.set(match[1], { dataset: { trendCell: match[1] }, innerHTML: match[2] });
        },
      });
      elements.set(selector, node);
    }
    return elements.get(selector);
  };
  const querySelectorAll = (selector) => {
    if (selector === "[data-trend-cell]") return [...cells.values()];
    if (selector === ".lab-mdr-trend-col") return [...cells.keys()].map((name) => ({ remove() { removed.push(name); cells.delete(name); } }));
    return [];
  };
  const window = { addEventListener() {}, setInterval: () => 1, clearInterval() {}, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {} };
  class ResizeObserver { observe() {} disconnect() {} }
  const context = vm.createContext({ window, ResizeObserver, console, URLSearchParams, Map, Set, Date, Intl, Blob, TextDecoder, TextEncoder,
    location: { hash: "#/lab" }, history: { replaceState() {} }, friendlyError: (error) => String(error?.message ?? error), closePopup() {}, confirmDialog: async () => true,
    document: { hidden: false, addEventListener() {}, removeEventListener() {}, querySelector: element, querySelectorAll },
    state: { employee: { id: "admin", labAccess: true } }, app: { innerHTML: "" },
    sb: { auth: { onAuthStateChange() {} }, rpc: async (name, args) => { calls.push({ name, args: JSON.parse(JSON.stringify(args)) }); return respond(name, args); } },
    shell: (html) => html, bindShell() {}, loadingShell() {}, renderNotFound() {}, zoomIntoContent() {},
  });
  for (const file of ["lab-range.js", "lab-mooney-model.js", "lab-mooney-chart.js", "lab-sections.js", "lab-mooney-views.js", "bom-xlsx.js", "lab-mdr-model.js", "lab-mdr-views.js", "lab-mdr-page.js", "module-lab.js"]) {
    vm.runInContext(readFileSync(new URL(`../../modules/${file}`, import.meta.url), "utf8"), context);
  }
  const shown = () => Object.fromEntries([...cells].map(([name, cell]) => [name, visibleText(cell.innerHTML)]));
  return { calls, shown, removed, element, open: (params) => window.MNP_REQUEST_MODULES.MNP_LAB.pages.lab(new URLSearchParams(params)) };
}
const until = async (check) => { for (let index = 0; index < 400; index += 1) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 5)); } assert.fail("timed out waiting for the page"); };
const LIST_FEED = { formulas: [{ formula: "A2004", tests: 3, days: 1, last_date: "2026-12-01" }, { formula: "B0005", tests: 3, days: 1, last_date: "2026-12-01" }], tests: [], curve_date: null, curves: [] };

test("list page: one app_lab_mdr_trend call fills the trend column; a database without the RPC loses the column and is not asked again", async () => {
  const answer = { min_days: 9, formulas: [{ formula: "A2004", days: 12 }, { formula: "B0005", days: 3 }], alerts: [] };
  const app = pageSetup(async (name) => (name === "app_lab_mdr_trend" ? { data: answer, error: null } : { data: LIST_FEED, error: null }));
  await app.open("module=mdr&part=F1");
  await until(() => !Object.values(app.shown()).includes("…"));
  assert.deepEqual(app.shown(), { A2004: "ปกติ", B0005: "– ข้อมูลยังไม่พอ: มี 3 วันทดสอบ ต้องมีอย่างน้อย 9" });
  assert.deepEqual(app.calls.filter((call) => call.name === "app_lab_mdr_trend").map((call) => call.args), [{ p_part: "F1", p_formula: null }]);

  const missing = pageSetup(async (name) => (name === "app_lab_mdr_trend" ? { data: null, error: { code: "PGRST202", message: "Could not find the function public.app_lab_mdr_trend" } } : { data: LIST_FEED, error: null }));
  await missing.open("module=mdr&part=F1");
  await until(() => missing.removed.length === 2);
  assert.deepEqual(missing.removed, ["A2004", "B0005"], "the column is taken out");
  await missing.open("module=mdr&part=F2");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(missing.calls.filter((call) => call.name === "app_lab_mdr_trend").length, 1, "the missing RPC is remembered");
  assert.doesNotMatch(missing.element("#mdr-body").innerHTML, /data-trend-cell/, "the next list is drawn without the column");

  const broken = pageSetup(async (name) => (name === "app_lab_mdr_trend" ? { data: null, error: { message: "timeout" } } : { data: LIST_FEED, error: null }));
  await broken.open("module=mdr&part=F1");
  await until(() => !Object.values(broken.shown()).includes("…"));
  assert.deepEqual(broken.shown(), { A2004: "– อ่านสัญญาณแนวโน้มไม่สำเร็จ", B0005: "– อ่านสัญญาณแนวโน้มไม่สำเร็จ" }, "another error: a dash, the column stays");
});

test("formula page: the strip is drawn from app_lab_mdr_trend of that formula; nothing when the RPC is missing", async () => {
  const tests = daysOf("2026-11-01", [1, 2, 3]).map((row, index) => ({ id: index + 1, ...row, set_minutes: 5, temperature_c: 160, ml: 2, mh: 8, ts2_s: 40, t90_s: 180 }));
  const feed = { ...LIST_FEED, tests };
  const answer = { min_days: 9, formulas: [{ formula: "A2004", days: 20 }], alerts: [ALERT] };
  const app = pageSetup(async (name) => (name === "app_lab_mdr_trend" ? { data: answer, error: null } : name === "app_lab_mdr_curves" ? { data: { step: 1, from: null, to: null, truncated: false, curves: [] }, error: null } : { data: feed, error: null }));
  await app.open("module=mdr&part=F2&formula=A2004");
  await until(() => app.element("#mdr-alerts").innerHTML !== "");
  assert.deepEqual(app.calls.filter((call) => call.name === "app_lab_mdr_trend").map((call) => call.args), [{ p_part: "F2", p_formula: "A2004" }]);
  assert.match(app.element("#mdr-alerts").innerHTML, /ML สูงกว่าค่าอ้างอิง 7 วันทดสอบติดกัน[\s\S]*data-trend-ack="7"/, "the admin (a LAB writer) can acknowledge");
  const missing = pageSetup(async (name) => (name === "app_lab_mdr_trend" ? { data: null, error: { code: "42883", message: "function does not exist" } } : name === "app_lab_mdr_curves" ? { data: { step: 1, from: null, to: null, truncated: false, curves: [] }, error: null } : { data: feed, error: null }));
  await missing.open("module=mdr&part=F2&formula=A2004");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(missing.element("#mdr-alerts").innerHTML, "", "no strip and no message");
});

test("ชุดอัปโหลดไม่ผ่ากลุ่มสูตร + วันทดสอบ (ค่าเฉลี่ยรายวันที่ยังไม่ครบเตือนผิดได้)", () => {
  const item = (formula, date, n) => ({ formula, test: { test_date: date }, n });
  const keyOf = (entry) => `${entry.formula}|${entry.test.test_date}`;
  const items = [
    ...Array.from({ length: 12 }, (_, n) => item("B", "2026-12-01", n)),
    ...Array.from({ length: 12 }, (_, n) => item("A", "2026-12-01", n)),
    ...Array.from({ length: 3 }, (_, n) => item("A", "2026-12-02", n)),
  ];
  const batches = model.chunkGroups(items, keyOf, 20);
  assert.deepEqual(batches.map((batch) => batch.length), [15, 12]);
  for (const batch of batches) assert.ok(batch.length <= 20);
  const seen = new Map();
  batches.forEach((batch, index) => batch.forEach((entry) => {
    const key = keyOf(entry);
    assert.equal(seen.get(key) ?? index, index, `${key} ถูกแบ่งไปคนละชุด`);
    seen.set(key, index);
  }));
  assert.equal(batches.flat().length, items.length);
  // กลุ่มที่ใหญ่กว่าชุด: แบ่งตามขนาดชุดเหมือนเดิม ไม่หาย
  const big = Array.from({ length: 45 }, (_, n) => item("C", "2026-12-03", n));
  assert.deepEqual(model.chunkGroups(big, keyOf, 20).map((batch) => batch.length), [20, 20, 5]);
  assert.deepEqual(model.chunkGroups([], keyOf), []);
});
