import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
require("../../modules/lab-range.js"); // ตั้ง globalThis.MNP_LAB_RANGE ให้กราฟ/หน้าที่ใช้แถบช่วง
const model = require("../../modules/lab-mdr-model.js");
globalThis.MNP_LAB_MDR = model;
globalThis.MNP_LAB_SECTIONS = require("../../modules/lab-sections.js");
const views = require("../../modules/lab-mdr-views.js");

const visibleText = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const count = (text, pattern) => (text.match(pattern) ?? []).length;
const tests = model.normalizeTests([
  { id: 1, machine_id: "111", test_date: "2026-11-02", test_time: "15:49", temperature_c: 155, ml: 2.18, mh: 8.69, ts2_s: 39, t90_s: 177 },
  { id: 2, machine_id: "112", test_date: "2026-11-02", test_time: "16:21", temperature_c: 155, ml: 2.18, mh: 8.57, ts2_s: 39, t90_s: 166 },
  { id: 3, machine_id: "121", test_date: "2026-11-03", test_time: "08:25", temperature_c: 155, ml: 2.2, mh: 8.6, ts2_s: 40, t90_s: 170 },
]);
const formulas = [{ formula: "A2004", tests: 3, days: 2, last_date: "2026-11-03" }, { formula: "B0005", tests: 15, days: 5, last_date: "2026-11-06" }];
const curve = Array.from({ length: 1801 }, (_, second) => Math.min(8.6, 2.2 + second * 0.02));

test("the page: module banner with the upload control, one tab per test set, the open tab marked as current", () => {
  const page = views.page({ part: "F2", formula: "A2004", date: "" });
  assert.match(page, /<h1>รายงานทดสอบ MDR<\/h1>/);
  assert.match(page, /id="mdr-pick-folder" webkitdirectory/);
  assert.match(page, /id="mdr-pick-files" accept="\.ini,\.xls,\.xlsx" multiple/, "result files and test reports (xlsx saved with an .xls name) are accepted");
  assert.doesNotMatch(page, /อัปโหลดไฟล์ MDR \(\.ini\)/, "the button no longer says only .ini");
  assert.match(page, /data-popup hidden/, "the menu uses the shared popup rule");
  assert.equal(count(page, /type="file"[^>]*data-attachment-skip/g), 2, "both pickers opt out of the 10-file attachment rule of app.js");
  assert.match(page, /href="#\/lab\?module=mdr&amp;part=F1&amp;formula=A2004" data-part="F1">/, "the other tab keeps the formula");
  assert.match(page, /<nav class="lab-mdr-parts" aria-label="ชุดทดสอบ">/, "the part switch is a nav of links");
  assert.doesNotMatch(page, /role="tab(list)?"|aria-selected/, "links, not an ARIA tab list (there is no panel on the same page)");
  assert.match(page, /class="lab-page lab-mdr is-compact"/, "a formula page gets the compact header");
  assert.doesNotMatch(views.page({ part: "F2", formula: "", date: "" }), /is-compact/, "the formula list keeps the full module header");
  assert.match(page, /href="#\/lab\?module=mdr&amp;part=F2" data-part="F2" aria-current="page"/, "the open tab goes back to its formula list");
  assert.equal(count(visibleText(page), /ทดสอบการสุกของยาง/g), 1);
  assert.equal(count(visibleText(page), /ทดสอบการพองตัวของยาง/g), 1);
});

test("the page for a view-only account has no upload control but keeps the tabs", () => {
  const page = views.page({ part: "F2", formula: "A2004", date: "" }, { canUpload: false });
  assert.doesNotMatch(page, /id="mdr-upload"/);
  assert.doesNotMatch(page, /type="file"/);
  assert.match(page, /<h1>รายงานทดสอบ MDR<\/h1>/);
  assert.match(page, /data-part="F2" aria-current="page"/);
  assert.doesNotMatch(views.overview("F2", [], { canUpload: false }), /อัปโหลด/, "the empty state does not point at a hidden button");
  assert.match(views.overview("F2", []), /อัปโหลดไฟล์ MDR/);
});

test("formula list: one row per formula linking to its page; an empty set explains how to upload", () => {
  const html = views.overview("F1", formulas);
  assert.match(html, /href="#\/lab\?module=mdr&amp;part=F1&amp;formula=B0005">B0005<\/a>/);
  assert.match(html, /3 พ.ย. 2569/);
  assert.match(views.overview("F2", []), /ยังไม่มีผลทดสอบการพองตัวของยาง/);
});

test("cure formula page: chart of the chosen day with a key per test, then one table grouped by date with AVG and SD rows", () => {
  const curveZoom = views.curveZoomFor(model.groupByDate(tests), "2026-11-02");
  const html = views.formulaBody({ part: "F1", formula: "A2004" }, { formulas, tests, curveDate: "2026-11-02", curves: [{ id: 1, curve }, { id: 2, curve }] }, undefined, curveZoom);
  assert.match(html, /id="mdr-formula"/);
  assert.match(html, /<option value="A2004" selected>A2004<\/option>/);
  assert.doesNotMatch(html, /id="mdr-date"/, "the one-day select is gone: the torque chart has its own range bar");
  assert.match(html, /กราฟแรงบิด<span class="lab-mdr-chart-when" id="mdr-curve-when"> · 2 พ.ย. 2569<\/span>/, "one day: its date in the card heading");
  assert.equal(count(html, /class="lab-mdr-key"/g), 2, "a key per test drawn on the chart");
  assert.equal(count(html, /class="lab-mdr-stat"/g), 2, "an AVG row per date");
  assert.equal(count(html, /lab-mdr-sd/g), 2, "an SD row per date");
  assert.match(html, /<span class="lab-mdr-day-flag">ในกราฟแรงบิด<\/span>/, "the charted day is marked, not repeated");
  assert.match(html, /data-show-date="2026-11-03"/, "other days offer their chart");
  assert.match(html, /ts2 \(นาที:วินาที\)/);
  assert.match(html, /ML \(dNm\)/);
  assert.match(html, /8\.63/, "AVG MH of 2 Nov = (8.69 + 8.57) / 2");
  assert.match(html, /<td class="num">2:46<\/td>/);
  assert.doesNotMatch(html, /T1|T2|°C<\/text>/, "die temperature curves are not shown");
});

test("swelling formula page: the torque chart card (curves come from the separate curve files), and columns that the machine never fills (ts2) are left out", () => {
  const swelling = model.normalizeTests([
    { id: 9, machine_id: "111", test_date: "2026-11-03", test_time: "15:12", temperature_c: 155, ml: 8444, mh: 34131, ts2_s: null, t90_s: 261 },
    { id: 10, machine_id: "112", test_date: "2026-11-03", test_time: "15:49", temperature_c: 155, ml: 9170, mh: 32526, ts2_s: null, t90_s: 235 },
  ]);
  const html = views.formulaBody({ part: "F2", formula: "A2004" }, { formulas, tests: swelling, curveDate: null, curves: [] });
  assert.match(html, /id="mdr-curve-zoom"[\s\S]*id="mdr-plot"[\s\S]*id="mdr-trend"/, "same torque chart and day-range bar as F1, above the trend");
  assert.doesNotMatch(html, /mdr-date/);
  assert.doesNotMatch(html, />ts2/);
  assert.match(html, />MH \(N\.m\)</, "swelling values carry N.m (owner confirmed 2026-12-04)");
  assert.match(html, />MH−ML \(N\.m\)</);
  assert.match(html, />t90 \(นาที:วินาที\)</, "times keep their own unit");
  assert.match(html, /34,131/);
  assert.match(html, /1,134\.9/, "SD of MH: STDEV(34131, 32526)");
  assert.match(views.formulaBody({ part: "F2", formula: "Z9" }, { formulas, tests: [], curveDate: null, curves: [] }), /ไม่พบผลทดสอบการพองตัวของยางของสูตร “Z9”/);
});

test("upload result: added per test set, duplicates, and every skipped file grouped by its reason", () => {
  const html = views.uploadResult({ added: { F1: 3, F2: 0 }, duplicates: 2, failed: null, skipped: [{ reason: model.SKIP.noSuffix, files: ["B0005$111.ini", "B0005$112.ini"] }] });
  assert.match(visibleText(html), /เพิ่มผลใหม่ 3 ครั้ง \(ทดสอบการสุกของยาง 3\)/);
  assert.match(html, /มีอยู่แล้ว 2 ครั้ง/);
  assert.match(html, /<summary>ข้าม 2 ไฟล์<\/summary>/);
  assert.match(html, /ชื่อสูตรไม่ลงท้ายด้วย F1 หรือ F2 \(หรือ F1\/F2 ตามด้วยอุณหภูมิทดสอบที่ตรงกับในไฟล์\)<\/strong> · 2 ไฟล์/);
  assert.match(html, /B0005\$111\.ini, B0005\$112\.ini/);
  const failed = views.uploadResult({ added: { F1: 0, F2: 0 }, duplicates: 0, failed: "อัปโหลดไม่สำเร็จ 4 ครั้ง: <b>", skipped: [] });
  assert.match(failed, /&lt;b&gt;/, "error text is escaped");
  assert.doesNotMatch(failed, /<details/);
});

test("chart: grid in minutes and dNm, one path per test with its colour, a t90 mark, and geometry for the pointer", () => {
  const { svg, geometry } = views.chartSvg([{ id: "1", color: "#4ea8ff", curve, t90: 160 }, { id: "2", color: "#ff8a3d", curve: curve.slice(0, 601), t90: null }], 800);
  assert.equal(count(svg, /class="lab-mdr-line"/g), 2);
  assert.equal(count(svg, /class="lab-mdr-t90"/g), 1);
  assert.match(svg, /--line-color:#4ea8ff/);
  assert.match(svg, />นาที<\/text>/);
  assert.match(svg, />dNm<\/text>/);
  assert.match(svg, />30<\/text>/, "the time axis reaches 30 minutes");
  assert.equal(geometry.seconds, 1800);
  assert.equal(geometry.width, 800);
  assert.equal(views.niceStep(9, 5), 2);
  const tip = views.tipHtml([{ color: "#fff", machineId: "112", t90: 166 }, { color: "#000", machineId: "113", t90: null }]);
  assert.match(tip, /t90 \(นาที:วินาที\)[\s\S]*ID 112<\/span><b>2:46<\/b>/, "the tooltip shows each test t90, not the torque at the pointer");
  assert.match(tip, /ID 113<\/span><b>–<\/b>/, "a test that never reached 90% shows a dash");
  assert.doesNotMatch(views.chartSvg([{ id: "1", color: "#fff", curve, t90: 160 }], 800).svg, /mdr-cross/, "no vertical pointer line: the tooltip no longer depends on the pointer time");
});

test("swelling trend chart: one value at a time (MH−ML or t90), a dot per test, a daily AVG line, and a normal band from the formula history", () => {
  const swelling = model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-03", test_time: "15:12", ml: 8444, mh: 34131, t90_s: 261 },
    { id: 2, machine_id: "112", test_date: "2026-11-03", test_time: "15:49", ml: 9170, mh: 32526, t90_s: 235 },
    { id: 3, machine_id: "111", test_date: "2026-11-12", test_time: "09:00", ml: 6938, mh: 33776, t90_s: 396 },
    { id: 4, machine_id: "112", test_date: "2026-11-12", test_time: "09:30", ml: 7356, mh: 35009, t90_s: null },
  ]);
  const page = views.formulaBody({ part: "F2", formula: "A2004" }, { formulas, tests: swelling, curveDate: null, curves: [] });
  assert.match(page, /id="mdr-trend"/);
  assert.match(page, /data-trend="delta" aria-pressed="true">MH−ML</);
  assert.match(page, /data-trend="t90_s" aria-pressed="false">t90</);
  assert.doesNotMatch(page, /data-trend="ts2_s"/, "swelling files have no ts2, so no ts2 button");
  const cure = views.formulaBody({ part: "F1", formula: "A2004" }, { formulas, tests, curveDate: "2026-11-02", curves: [{ id: 1, curve }] });
  assert.ok(cure.indexOf('id="mdr-plot"') < cure.indexOf('id="mdr-trend"'), "cure keeps the torque chart of one day first, then the daily trend");
  assert.match(cure, /data-trend="delta" aria-pressed="true">MH−ML<\/button><button[^>]*data-trend="ts2_s"[^>]*>ts2<\/button><button[^>]*data-trend="t90_s"/);
  const days = model.groupByDate(swelling);
  const delta = views.trendSvg(days, "delta", 600, "F2").svg;
  assert.equal(count(delta, /class="lab-mdr-dot/g), 4, "a dot per test");
  assert.equal(count(delta, /class="lab-mdr-avg-pt"/g), 2, "an AVG point per day");
  assert.doesNotMatch(delta, /lab-mdr-band/, "4 tests are not enough for a normal band");
  assert.ok(delta.indexOf("3 พ.ย.") < delta.indexOf("12 พ.ย."), "oldest day on the left");
  assert.doesNotMatch(delta, /<title>/, "no native tooltip on points: the page shows its own tip at once");
  const chart = views.trendSvg(days, "delta", 600, "F2");
  const first = chart.geometry.points.find((point) => point.kind === "test" && point.test.machine_id === "111" && point.date === "2026-11-03");
  assert.equal(first.value, 25687);
  assert.match(delta, new RegExp(`data-pt="${chart.geometry.points.indexOf(first)}"`), "each geometry point is a data-pt in the SVG");
  const tip = views.trendTipHtml(first, "delta", "F2");
  assert.match(tip, /15:12/);
  assert.match(tip, /ID 111/);
  assert.match(tip, /MH−ML<b>25,687/);
  assert.match(views.trendTipHtml(chart.geometry.points.find((point) => point.kind === "avg"), "delta", "F2"), /AVG MH−ML[\s\S]*SD[\s\S]*จำนวน<b>2 ครั้ง/);
  assert.match(delta, /lab-mdr-gap-label[^>]*>เว้น 8 วัน</, "3 → 12 Nov: the axis breaks and says how many days were skipped");
  assert.match(delta, /class="lab-mdr-avg is-gap"/, "the AVG line is dashed across the break");
  const time = views.trendSvg(days, "t90_s", 600, "F2").svg;
  assert.equal(count(time, /class="lab-mdr-dot/g), 3, "a test without t90 is left out, not drawn as zero");
  assert.match(time, />[0-9]+:[0-5][05]<\/text>/, "time ticks are m:ss");
  assert.match(views.trendSvg([], "t90_s", 600, "F2").note, /ไม่มีค่า t90/);
  assert.equal(views.trendSvg(days, "delta", 600, "F2").note, "ยังไม่มีช่วงอ้างอิง: ต้องมีผลอย่างน้อย 10 ผลใน 2 วันทดสอบ มี 4 ผล 2 วัน");
  const one = views.trendSvg(model.groupByDate(swelling.slice(0, 1)), "delta", 600, "F2");
  assert.doesNotMatch(one.svg, /lab-mdr-band/, "one test: no normal band");
  assert.match(one.note, /^ยังไม่มีช่วงอ้างอิง: ต้องมีผลอย่างน้อย 10 ผลใน 2 วันทดสอบ มี 1 ผล 1 วัน$/);
  const spread = model.normalizeTests([10, 300, 15, 12].map((t90, i) => ({ id: i, machine_id: String(i), test_date: "2026-11-0" + (i + 1), test_time: "08:00", ml: 1, mh: 2, t90_s: t90 })));
  assert.doesNotMatch(views.trendSvg(model.groupByDate(spread), "t90_s", 400, "F2").svg, />-d|y="-/, "no negative axis or band for values that cannot be negative");
  const many = model.normalizeTests(Array.from({ length: 11 }, (_, i) => ({ id: i, machine_id: "1", test_date: "2026-11-" + String(i + 1).padStart(2, "0"), test_time: "08:00", ml: 1, mh: 2 + i, t90_s: 100 })));
  const xs = [...views.trendSvg(model.groupByDate(many), "delta", 400, "F2").svg.matchAll(/<text class="lab-tick" x="([d.]+)" y="[d.]+" text-anchor="middle">/g)].map((m) => Number(m[1]));
  assert.ok(xs.every((x, i) => i === 0 || x - xs[i - 1] >= 60), "date labels never crowd each other");
});

// 40 วันที่ทดสอบ (ต.ค.–พ.ย.) วันละ 2 ครั้ง ค่า MH−ML เพิ่มทีละวัน: ใช้ทดสอบช่วงวัน
const longRun = model.normalizeTests(Array.from({ length: 40 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
  return [0, 1].map((k) => ({ id: i * 2 + k, machine_id: String(110 + k), test_date: date, test_time: `0${8 + k}:00`, ml: 1, mh: 2 + i + k * 0.1, ts2_s: 30, t90_s: 100 + i }));
}).flat());

test("trend range: the latest 30 test days by default, all, months, and the table follows the range", () => {
  const days = model.groupByDate(longRun);
  assert.deepEqual(views.trendRange({ kind: "latest" }, days), { start: 10, end: 40 }, "the latest 30 days");
  assert.deepEqual(views.trendRange(undefined, days), { start: 10, end: 40 });
  assert.deepEqual(views.trendRange({ kind: "all" }, days), { start: 0, end: 40 });
  assert.deepEqual(views.trendRange({ kind: "months", from: "2026-11", to: "2026-11" }, days), { start: 31, end: 40 }, "November = 1–9 Nov");
  assert.deepEqual(views.trendRange({ kind: "custom", start: 38, end: 39 }, days), { start: 37, end: 40 }, "never narrower than 3 days");
  assert.deepEqual(views.trendRange({ kind: "latest" }, days.slice(0, 16)), { start: 0, end: 16 }, "fewer days than 30: all of them");
  const shown = views.rangeDays(days, { start: 37, end: 40 });
  assert.deepEqual(shown.map((day) => day.date), ["2026-11-09", "2026-11-08", "2026-11-07"], "newest first, like the table");
  assert.equal(views.rangeAnnouncement(days, { start: 37, end: 40 }), "แสดง 7 พ.ย. 2569 ถึง 9 พ.ย. 2569 3 จาก 40 วันที่ทดสอบ");
  assert.equal(views.formatMonth("2026-10"), "ต.ค. 2569");
  const page = views.formulaBody({ part: "F2", formula: "A2004" }, { formulas, tests: longRun, curveDate: null, curves: [] }, { kind: "custom", start: 37, end: 40 });
  assert.equal(count(page, /class="lab-mdr-day-row/g), 3, "the table lists only the days in the range");
  assert.match(page, /id="mdr-zoom"[^>]*hidden/, "the bar waits for the page script to paint its state");
  assert.match(page, />ล่าสุด 30 วัน</);
  assert.match(page, />ทั้งหมด</);
  assert.match(page, /id="mdr-month-from" data-native-select/, "native month selects: tappable on iPhone, no app popup");
  assert.equal(count(page, /class="lab-step" data-step="(back|forward|out|in)"/g), 8, "four buttons for the torque chart's bar and four for the trend's");
});

test("trend chart over a range: only the days in range are drawn, the normal band still comes from every test", () => {
  const days = model.groupByDate(longRun);
  const all = views.trendSvg(days, "delta", 800, "F1");
  const part = views.trendSvg(days, "delta", 800, "F1", { start: 37, end: 40 });
  assert.equal(count(part.svg, /class="lab-mdr-avg-pt"/g), 3, "an AVG point per day in range");
  assert.equal(count(part.svg, /class="lab-mdr-dot/g), 6);
  assert.equal(part.note, all.note, "same normal band whatever the range");
  assert.notEqual(part.note, views.trendSvg(views.rangeDays(days, { start: 37, end: 40 }), "delta", 800, "F1").note, "a band of the range alone would differ");
  assert.match(views.trendSvg(days, "ts2_s", 800, "F1").svg, /lab-mdr-dot/, "cure trend can show ts2");
  const noValue = model.normalizeTests([{ id: 1, machine_id: "1", test_date: "2026-11-01", test_time: "08:00", ml: 1, mh: 2, t90_s: 100 }, { id: 2, machine_id: "1", test_date: "2026-11-05", test_time: "08:00", ml: 1, mh: 2, t90_s: null }]);
  assert.match(views.trendSvg(model.groupByDate(noValue), "t90_s", 600, "F1", { start: 1, end: 2 }).note, /ไม่มีค่า t90 ในช่วงวันที่เลือก/);
  assert.deepEqual(views.trendModes(model.groupByDate(noValue)).map((mode) => mode.key), ["delta", "t90_s"]);
});

test("torque chart range: the latest test day by default, one day at least, links and the table's button mean one day", () => {
  const days = model.groupByDate(longRun);
  assert.equal(views.CURVE_DEFAULT_DAYS, 1);
  assert.deepEqual(views.curveRange({ kind: "latest" }, days), { start: 39, end: 40 }, "today's view: the newest day only");
  assert.deepEqual(views.curveRange({ kind: "all" }, days), { start: 0, end: 40 });
  assert.deepEqual(views.curveRange({ kind: "custom", start: 20, end: 20 }, days), { start: 20, end: 21 }, "never narrower than one day");
  assert.deepEqual(views.curveZoomFor(days, "2026-11-02"), { kind: "dates", from: "2026-11-02", to: "2026-11-02" }, "?date= = that day, kept as a date");
  assert.deepEqual(views.curveRange(views.curveZoomFor(days, "2026-11-02"), days), { start: 32, end: 33 });
  assert.deepEqual(views.curveZoomFor(days, "2026-11-09"), { kind: "latest" }, "the newest day = the latest button (follows new uploads)");
  assert.deepEqual(views.curveZoomFor(days, "2020-01-01"), { kind: "latest" }, "an unknown day falls back to the latest");
  assert.deepEqual(views.curveRangeDates(days, { start: 37, end: 40 }), ["2026-11-07", "2026-11-08", "2026-11-09"], "oldest first");
  const page = views.formulaBody({ part: "F1", formula: "A2004" }, { formulas, tests: longRun, curveDate: "2026-11-09", curves: [] }, undefined, { kind: "all" });
  assert.match(page, /id="mdr-curve-zoom" role="toolbar" aria-label="ช่วงวันของกราฟแรงบิด" hidden/, "the torque bar is named for its chart");
  assert.match(page, /id="mdr-zoom" role="toolbar" aria-label="ช่วงวันของกราฟแนวโน้มและตาราง" hidden/, "the trend bar keeps its own name");
  assert.match(page, />วันล่าสุด</, "the torque bar's latest button");
  // the torque chart picks its days from the app's own calendar: a button per field, its popup (data-popup) in the same box for closePopup of app.js
  assert.doesNotMatch(page, /type="date"/, "no browser date picker any more");
  assert.match(page, /<div class="lab-cal-field"><button type="button" class="input lab-date" id="mdr-curve-date-from" aria-haspopup="dialog" aria-expanded="false" aria-controls="mdr-curve-date-from-cal" title="ตั้งแต่วันที่ \(เลือกจากปฏิทิน\)"><span class="sr-only">ตั้งแต่วันที่ <\/span><span class="lab-date-value"><\/span><\/button><div class="lab-cal" id="mdr-curve-date-from-cal" role="dialog" aria-label="ปฏิทินตั้งแต่วันที่" data-popup hidden><\/div><\/div>/);
  assert.match(page, /id="mdr-curve-date-to" aria-haspopup="dialog"[^>]*><span class="sr-only">ถึงวันที่ <\/span>[^]*?<div class="lab-cal" id="mdr-curve-date-to-cal" role="dialog" aria-label="ปฏิทินถึงวันที่" data-popup hidden>/);
  assert.match(page, /id="mdr-month-from" data-native-select/, "the trend chart keeps its month fields");
  assert.equal(count(page, /lab-mdr-day-flag/g), 30, "every day of the torque range shown in the table is marked as charted");
  assert.match(page, /<span class="lab-mdr-chart-when" id="mdr-curve-when"><\/span>/, "several days: no date in the heading (the day keys carry them)");
  const trendCut = views.formulaBody({ part: "F1", formula: "A2004" }, { formulas, tests: longRun, curveDate: "2026-11-09", curves: [] }, { kind: "latest" }, { kind: "custom", start: 37, end: 38, follow: false });
  assert.match(trendCut, /data-show-date="2026-11-09"/, "days outside the torque range offer their chart");
  assert.equal(count(trendCut, /lab-mdr-day-flag/g), 1);
});

test("torque chart over several days: a colour and a key per day, the tooltip lists each day's average t90", () => {
  const days = model.groupByDate(tests);
  const short = Array.from({ length: 361 }, (_, i) => Math.min(8.6, 2.2 + i * 0.1));
  const curves = [{ id: 1, curve: short }, { id: 2, curve: short }, { id: 3, curve: short }, { id: 99, curve: short }];
  const one = views.curveView(days, ["2026-11-02"], curves);
  assert.equal(one.multi, false);
  assert.deepEqual(one.series.map((item) => [item.id, item.color]), [["1", views.LINE_COLORS[0]], ["2", views.LINE_COLORS[1]]], "one day: a colour per test, curves of other days left out");
  assert.match(one.legend, /data-test="1"[\s\S]*ID 111<\/span><small>15:49<\/small>/);
  const both = views.curveView(days, ["2026-11-02", "2026-11-03"], curves, 5);
  assert.equal(both.multi, true);
  assert.deepEqual(both.series.map((item) => [item.id, item.day, item.color, item.step]), [
    ["1", "2026-11-02", views.LINE_COLORS[0], 5], ["2", "2026-11-02", views.LINE_COLORS[0], 5], ["3", "2026-11-03", views.LINE_COLORS[1], 5],
  ], "several days: one colour per day, oldest day first; a curve without a test (id 99) is not drawn");
  assert.equal(count(both.legend, /class="lab-mdr-key"/g), 2, "a key per day");
  assert.match(both.legend, /data-day="2026-11-02"[\s\S]*2 พ.ย. 2569<\/span><small>2 ครั้ง<\/small>/, "day key = date + count");
  const rows = views.dayTipRows(both.series);
  assert.deepEqual(rows.map((row) => [row.date, row.t90]), [["2026-11-02", 172], ["2026-11-03", 170]], "average t90 per day: (177 + 166) / 2 rounds to 172");
  assert.match(views.dayTipHtml(rows), /t90 เฉลี่ย \(นาที:วินาที\)[\s\S]*2 พ.ย. 2569<b>2:52<\/b>/);
  assert.equal(views.dayTipRows([{ day: "2026-11-02", color: "#fff", t90: null }])[0].t90, null, "a day where no test reached 90%: no average");
  const manyRows = Array.from({ length: 20 }, (_, i) => ({ color: "#fff", date: `2026-10-${String(i + 1).padStart(2, "0")}`, t90: 160 }));
  const longTip = views.dayTipHtml(manyRows);
  assert.equal(count(longTip, /lab-mdr-tip-row/g), 8, "the tooltip never grows taller than the chart: the latest 8 days");
  assert.match(longTip, /วันก่อนหน้าอีก 12 วัน/);
  assert.match(longTip, /20 ต.ค. 2569/);
  assert.doesNotMatch(longTip, />1 ต.ค. 2569</);
  const { svg, geometry } = views.chartSvg(both.series, 800);
  assert.equal(geometry.seconds, 1800, "361 points every 5 s still span 30 minutes");
  assert.match(svg, />30<\/text>/, "same 0–30 min axis");
  assert.equal(count(svg, /data-day="2026-11-02"/g), 2, "lines carry their day for the day keys");
  assert.match(svg, /<circle class="lab-mdr-t90" cx="[\d.]+" cy="[\d.]+" r="3.5"\/>/, "t90 marked at the nearest sampled point");
  assert.match(views.plotLabel(["2026-11-02", "2026-11-03"]), /2 วัน ตั้งแต่ 2 พ.ย. 2569 ถึง 3 พ.ย. 2569 สีตามวัน/);
});

// ต.ค. มี 2 วันที่ทดสอบ (27, 28) แล้ว พ.ย. 5 วัน: กรณีที่ผู้ใช้เลือก ต.ค. → ต.ค. แล้วระบบเติม 2 พ.ย. เอง
const twoOctoberDays = model.normalizeTests(["2026-10-27", "2026-10-28", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]
  .map((date, i) => ({ id: i + 1, machine_id: "111", test_date: date, test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 6 + i * 0.1, ts2_s: 30, t90_s: 150 })));

test("A: a month pick shows exactly the test days of the chosen months, even fewer than the zoom minimum", () => {
  const days = model.groupByDate(twoOctoberDays);
  assert.deepEqual(views.trendRange({ kind: "months", from: "2026-10", to: "2026-10" }, days), { start: 0, end: 2 }, "27 and 28 Oct only, no 2 Nov added");
  assert.deepEqual(views.rangeDays(days, views.trendRange({ kind: "months", from: "2026-10", to: "2026-10" }, days)).map((day) => day.date), ["2026-10-28", "2026-10-27"]);
  const oneDay = model.groupByDate(twoOctoberDays.filter((test) => test.test_date !== "2026-10-27"));
  assert.deepEqual(views.trendRange({ kind: "months", from: "2026-10", to: "2026-10" }, oneDay), { start: 0, end: 1 }, "a month with one test day = that one day");
  assert.deepEqual(views.curveRange({ kind: "months", from: "2026-10", to: "2026-10" }, days), { start: 0, end: 2 }, "the torque chart's month pick too");
  assert.deepEqual(views.trendRange({ kind: "custom", start: 5, end: 6 }, days), { start: 4, end: 7 }, "the + button still stops at 3 days");
  const svg = views.trendSvg(days, "delta", 600, "F1", views.trendRange({ kind: "months", from: "2026-10", to: "2026-10" }, days)).svg;
  assert.equal(count(svg, /class="lab-mdr-avg-pt"/g), 2, "the chart draws the two October days only");
  assert.doesNotMatch(svg, /2 พ.ย./);
});

test("B: the table shows the set time once, and a day with two set times gets two labelled AVG/SD blocks; the trend follows one condition", () => {
  const mixed = model.normalizeTests([
    ...[["111", 30, 7.24], ["112", 30, 7.16], ["113", 30, 7.12], ["121", 20, 8.03], ["122", 20, 8.15], ["123", 20, 7.71]].map(([id, minutes, mh], i) => ({ id: i + 1, machine_id: id, test_date: "2026-11-10", test_time: `1${i}:00`, set_minutes: minutes, temperature_c: 155, ml: 1.95, mh, t90_s: 160, result: "OK" })),
    { id: 7, machine_id: "111", test_date: "2026-11-11", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 1.9, mh: 7.2, t90_s: 158, result: "OK" },
  ]);
  const days = model.groupByDate(mixed);
  const html = views.resultsTable("F1", days, []);
  const text = visibleText(html);
  assert.equal(count(html, /class="lab-mdr-stat"/g), 3, "two AVG rows on 10 Nov (30 and 20 min), one on 11 Nov");
  assert.equal(count(html, /class="lab-mdr-cond-row"/g), 2, "each block on 10 Nov has its own heading");
  assert.match(text, /30 นาที · 155 °C 3 ครั้ง .* 20 นาที · 155 °C 3 ครั้ง/);
  assert.match(html, /AVG<span class="sr-only"> 20 นาที · 155 °C<\/span>/, "the AVG row names its condition for screen readers");
  assert.match(html, /<td class="num">5.22<\/td>/, "AVG MH−ML of the 30-minute tests");
  assert.match(html, /<td class="num">6.01<\/td>/, "AVG MH−ML of the 20-minute tests");
  assert.match(html, /<span class="lab-mdr-day-cond">30 นาที · 155 °C<\/span>/, "11 Nov has one condition: said once in its day row");
  assert.equal(count(visibleText(html.replace(/<span class="sr-only">[^<]*<\/span>/g, "")), /30 นาที/g), 2, "seen once per day, not on every test row");
  assert.doesNotMatch(html, /Result/, "no Result column when every test is OK");
  assert.match(html, /<th scope="col" class="num" title="อุณหภูมิทดสอบจากไฟล์ของเครื่อง">อุณหภูมิ \(°C\)<\/th>/, "a temperature column: one formula can be tested at several temperatures (owner 2026-12-17)");
  assert.match(html, /<td>10:00<\/td><td class="num">155<\/td>/, "each test row shows its own temperature from the machine file");
  const single = views.resultsTable("F1", model.groupByDate(mixed.slice(0, 3)), []);
  assert.match(single, /<p class="lab-mdr-cond-all">ทุกครั้งทดสอบ 30 นาที · 155 °C<\/p>/, "one condition in the whole table: stated once above it");
  assert.doesNotMatch(single, /lab-mdr-day-cond|lab-mdr-cond-row/);
  const bad = views.resultsTable("F1", model.groupByDate([{ ...mixed[0], result: "NG" }, mixed[1]]), []);
  assert.match(bad, /ผลของเครื่อง \(Result\)/);
  assert.match(bad, /<td class="lab-mdr-result-bad">NG<\/td>/, "a result that is not OK is shown");
  const thirty = views.trendSvg(days, "delta", 600, "F1", null, "30|155").svg;
  assert.equal(count(thirty, /class="lab-mdr-dot/g), 4, "the trend draws only the chosen condition");
  assert.equal(views.trendCondition(mixed, null), "30|155", "default condition = the latest test's (11 Nov, 30 min)");
  assert.equal(views.trendCondition(mixed.slice(0, 6), null), "20|155", "latest test on 10 Nov was 20 min, though 30 min has as many tests");
  assert.equal(views.trendCondition(mixed, "20|155"), "20|155");
  assert.equal(views.trendCondition(mixed, "99|155"), "30|155", "a condition no longer in the data falls back");
  const card = views.trendCard({ formula: "A2004" }, days, "20|155");
  assert.match(card, /<option value="20\|155" selected>20 นาที · 155 °C \(3 ครั้ง\)<\/option>/);
  assert.doesNotMatch(views.trendCard({ formula: "A2004" }, model.groupByDate(mixed.slice(0, 3)), "30|155"), /id="mdr-cond"/, "one condition: no picker");
});

test("C: t90 of a test that did not swell shows a dash with the reason and stays out of the trend", () => {
  const f2 = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 6092, mh: 6097, t50_s: 1793, t90_s: 1797 },
    { id: 2, machine_id: "112", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t50_s: 61, t90_s: 261 },
  ]), "F2");
  const days = model.groupByDate(f2);
  const html = views.resultsTable("F2", days, []);
  assert.match(html, /<td class="num">6,092<\/td><td class="num">6,097<\/td>/, "ML and MH stay visible");
  assert.match(html, /<td class="num lab-mdr-unmeasured" title="ยางไม่พองตัว[^"]*">–/);
  assert.match(html, /lab-mdr-swell-note/, "the dash is explained once above the table");
  assert.match(html, /<td class="num">4:21<\/td>/, "the test that swelled keeps its t90");
  assert.equal(count(views.trendSvg(days, "t90_s", 600, "F2").svg, /class="lab-mdr-dot/g), 1);
  const none = views.resultsTable("F2", model.groupByDate(f2.slice(0, 1)), []);
  assert.match(none, /t90 \(นาที:วินาที\)/, "the t90 column stays even when no test of the range swelled");
});

test("F1 not cured (MH − ML under 1 dNm): t90 shows the machine's value in grey with a label, ML/MH stay, AVG and the trend leave it out", () => {
  const f1 = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "1", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 7.926, mh: 8.4, t50_s: 1634, t90_s: 1661 },
    { id: 2, machine_id: "2", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 2, mh: 8, t50_s: 70, t90_s: 118 },
    { id: 3, machine_id: "3", test_date: "2026-11-14", test_time: "10:20", set_minutes: 30, temperature_c: 155, ml: 5, mh: 5.2, t50_s: null, t90_s: null },
  ]), "F1");
  const days = model.groupByDate(f1);
  const html = views.resultsTable("F1", days, []);
  assert.match(html, /<td class="num">7\.93<\/td><td class="num">8\.40<\/td>/, "ML and MH stay visible");
  assert.match(html, /<td class="num lab-mdr-unmeasured" title="ยางไม่สุก: MH−ML น้อยกว่า 1 dNm \(ไม่นับใน AVG\/SD\)">27:41<small class="lab-mdr-unmeasured-tag" aria-hidden="true">ยางไม่สุก<\/small><span class="sr-only"> ยางไม่สุก: MH−ML น้อยกว่า 1 dNm · ไม่นับใน AVG\/SD<\/span><\/td>/, "the machine's t90 shows in grey with the label");
  assert.match(html, /<td class="num lab-mdr-unmeasured" title="ยางไม่สุก: MH−ML น้อยกว่า 1 dNm">–<span class="sr-only"> ยางไม่สุก: MH−ML น้อยกว่า 1 dNm<\/span><\/td>/, "no stored t90 = dash");
  assert.equal(count(html, /lab-mdr-swell-note/g), 1, "explained once above the table");
  assert.match(html, /t90 สีเทา = ยางไม่สุก: MH−ML น้อยกว่า 1 dNm เป็นค่าที่เครื่องวัดได้ \(ไม่นับใน AVG\/SD กราฟ และช่วงอ้างอิง\)/);
  assert.doesNotMatch(html, /t90 “–”/, "the note no longer calls the not-cured t90 a dash");
  assert.doesNotMatch(html, /ยางไม่พองตัว/, "no swelling wording on a cure test");
  assert.match(html, /<td class="num">1:58<\/td>/, "the cured test keeps its t90");
  assert.equal(days[0].groups[0].stats.t90_s.n, 1, "AVG/SD of t90 only from the cured test");
  assert.equal(views.resultsTable("F1", days, []).match(/<tr class="lab-mdr-stat"><th[^>]*>AVG<\/th>.*?<\/tr>/)[0].includes("1:58"), true, "AVG t90 = the cured test only");
  assert.equal(count(views.trendSvg(days, "t90_s", 600, "F1").svg, /class="lab-mdr-dot/g), 1);
  const none = views.resultsTable("F1", model.groupByDate(f1.slice(0, 1)), []);
  assert.match(none, /t90 \(นาที:วินาที\)/, "the t90 column stays even when no test of the range cured");
  assert.match(none, />27:41<small/, "all not cured: the machine's value still shows");
});

test("t100: a column right after t90, left out like t90 when not cured / not swelled, absent on a database without t100, never in the trend or reference range", () => {
  const f1 = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "1", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 7.926, mh: 8.4, t90_s: 1661, t100_s: 1700 },
    { id: 2, machine_id: "2", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 2, mh: 8, ts2_s: 50, t90_s: 118, t100_s: 130 },
    { id: 3, machine_id: "3", test_date: "2026-11-14", test_time: "10:20", set_minutes: 30, temperature_c: 155, ml: 5, mh: 5.2, t90_s: null, t100_s: null },
  ]), "F1");
  const days = model.groupByDate(f1);
  const html = views.resultsTable("F1", days, []);
  assert.match(html, /<th scope="col" class="num">t90 \(นาที:วินาที\)<\/th><th scope="col" class="num">t100 \(นาที:วินาที\)<\/th>/, "t100 right after t90");
  assert.match(html, />27:41<small class="lab-mdr-unmeasured-tag" aria-hidden="true">ยางไม่สุก<\/small>.*?<\/td><td class="num lab-mdr-unmeasured" title="ยางไม่สุก: MH−ML น้อยกว่า 1 dNm \(ไม่นับใน AVG\/SD\)">28:20<span class="sr-only">/, "not cured: the machine's t100 in grey, like t90, without a second label");
  assert.equal(count(html, /<small class="lab-mdr-unmeasured-tag"/g), count(html, />27:41<small/g), "one ยางไม่สุก label per row");
  assert.match(html, /<td class="num">1:58<\/td><td class="num">2:10<\/td>/, "the cured test keeps its t100");
  assert.equal(count(html, /title="ยางไม่สุก: MH−ML น้อยกว่า 1 dNm">–/g), 2, "no stored t90 or t100 = dash in both");
  assert.match(html, /t90 \/ t100 สีเทา = ยางไม่สุก/, "one note names both columns");
  assert.equal(days[0].groups[0].stats.t100_s.n, 1, "AVG/SD of t100 only from the cured test");
  // ฐานข้อมูลก่อน 20270217010000: ฟีดไม่มี t100_s = ไม่มีคอลัมน์ (แม้มีครั้งที่ยางไม่สุก)
  const old = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "1", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 7.926, mh: 8.4, t90_s: 1661 },
    { id: 2, machine_id: "2", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 2, mh: 8, t90_s: 118 },
  ]), "F1");
  const oldHtml = views.resultsTable("F1", model.groupByDate(old), []);
  assert.doesNotMatch(oldHtml, /t100/, "no t100 column and no t100 in the note");
  assert.match(oldHtml, /t90 สีเทา = ยางไม่สุก/);
  // F2 ยางไม่พองตัว: t100 เป็น "–" พร้อมเหตุผล เหมือน t90
  const f2 = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 6092, mh: 6097, t90_s: 1797, t100_s: 1799 },
    { id: 2, machine_id: "112", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t90_s: 261, t100_s: 425 },
  ]), "F2");
  const f2Html = views.resultsTable("F2", model.groupByDate(f2), []);
  assert.equal(count(f2Html, /<td class="num lab-mdr-unmeasured" title="ยางไม่พองตัว[^"]*">–/g), 2, "t90 and t100 of the test that did not swell");
  assert.match(f2Html, /<td class="num">4:21<\/td><td class="num">7:05<\/td>/);
  // กราฟแนวโน้ม ช่วงอ้างอิง และนอกช่วงอ้างอิง ไม่มี t100
  assert.equal(views.TREND_MODES.some((mode) => mode.key === "t100_s"), false);
  assert.equal(views.bandLookup(days).keys.includes("t100_s"), false);
});

test("t100 0:00 (the machine wrote 0:00, stored as 0 by 20270218010000): grey 0:00 with the reason, not counted in AVG/SD, the column kept", () => {
  const zeroCell = /<td class="num lab-mdr-unmeasured" title="เครื่องเขียน T100 เป็น 0:00 \(ไม่มีค่า\) \(ไม่นับใน AVG\/SD\)">0:00<span class="sr-only"> เครื่องเขียน T100 เป็น 0:00 \(ไม่มีค่า\) · ไม่นับใน AVG\/SD<\/span><\/td>/g;
  const f2 = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t90_s: 261, t100_s: 0 },
    { id: 2, machine_id: "112", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t90_s: 261, t100_s: 425 },
    { id: 3, machine_id: "113", test_date: "2026-11-14", test_time: "10:20", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t90_s: 261, t100_s: 435 },
  ]), "F2");
  const days = model.groupByDate(f2);
  const html = views.resultsTable("F2", days, []);
  assert.equal(count(html, zeroCell), 1, "the 0:00 test: grey with the reason in title and for screen readers");
  assert.match(html, /<td class="num">4:21<\/td><td class="num">7:05<\/td>/, "a measured t100 is unchanged");
  assert.deepEqual([days[0].groups[0].stats.t100_s.n, days[0].groups[0].stats.t100_s.avg], [2, 430], "AVG/SD of t100 skip the 0:00 test");
  assert.match(html.match(/<tr class="lab-mdr-stat"><th[^>]*>AVG<\/th>.*?<\/tr>/)[0], /<td class="num">7:10<\/td>/, "AVG row = 7:10, not pulled down by 0");
  assert.equal(count(html, /t100 0:00 สีเทา = เครื่องไม่ได้ให้ค่า T100/g), 1, "one short clause above the table");
  // ทุกครั้งเป็น 0:00: คอลัมน์ t100 ยังอยู่ AVG/SD เป็น "–"
  const allZero = model.groupByDate(model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t90_s: 261, t100_s: 0 },
    { id: 2, machine_id: "112", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t90_s: 270, t100_s: 0 },
  ]));
  const allHtml = views.resultsTable("F2", allZero, []);
  assert.match(allHtml, /<th scope="col" class="num">t100 \(นาที:วินาที\)<\/th>/, "the column stays when every t100 is 0:00");
  assert.equal(count(allHtml, zeroCell), 2);
  assert.match(allHtml.match(/<tr class="lab-mdr-stat"><th[^>]*>AVG<\/th>.*?<\/tr>/)[0], /<td class="num">–<\/td><\/tr>$/, "AVG of t100 = –");
  // ไม่มี 0:00: ไม่มีข้อความเพิ่ม
  const plain = views.resultsTable("F2", model.groupByDate(f2.slice(1)), []);
  assert.doesNotMatch(plain, /เครื่องไม่ได้ให้ค่า T100|เครื่องเขียน T100/);
  // F1 ยางไม่สุกที่เครื่องเขียน 0:00: ช่อง t100 = 0:00 สีเทาแบบยางไม่สุก (ไม่ใช่ข้อความ 0:00 ของเครื่อง) · ไม่มีข้อความ 0:00 เหนือตาราง
  const f1 = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "1", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 7.926, mh: 8.4, t90_s: 1661, t100_s: 0 },
    { id: 2, machine_id: "2", test_date: "2026-11-14", test_time: "09:40", set_minutes: 30, temperature_c: 155, ml: 2, mh: 8, ts2_s: 50, t90_s: 118, t100_s: 130 },
  ]), "F1");
  const f1Html = views.resultsTable("F1", model.groupByDate(f1), []);
  assert.match(f1Html, /<td class="num lab-mdr-unmeasured" title="ยางไม่สุก: MH−ML น้อยกว่า 1 dNm \(ไม่นับใน AVG\/SD\)">0:00<span class="sr-only">/, "not cured: the machine's 0:00 in grey as not cured");
  assert.doesNotMatch(f1Html, /เครื่องไม่ได้ให้ค่า T100/);
  assert.match(f1Html, /<td class="num">1:58<\/td><td class="num">2:10<\/td>/);
});

test("D: the normal band needs 10 tests of one condition and says how many it is based on", () => {
  const make = (n) => model.groupByDate(model.normalizeTests(Array.from({ length: n }, (_, i) => ({ id: i, machine_id: "1", test_date: `2026-11-${String(1 + (i % 9)).padStart(2, "0")}`, test_time: `0${i % 9}:00`, set_minutes: 30, temperature_c: 155, ml: 1, mh: 6 + (i % 3) * 0.2 }))));
  const nine = views.trendSvg(make(9), "delta", 600, "F1");
  assert.equal(nine.hasBand, false);
  assert.doesNotMatch(nine.svg, /lab-mdr-band/);
  assert.equal(nine.note, "ยังไม่มีช่วงอ้างอิง: ต้องมีผลอย่างน้อย 10 ผลใน 2 วันทดสอบ มี 9 ผล 9 วัน");
  assert.equal(nine.hasCentre, false, "no reference value either");
  const ten = views.trendSvg(make(10), "delta", 600, "F1");
  assert.equal(ten.hasBand, true);
  assert.match(ten.svg, /lab-mdr-band/);
  assert.match(ten.note, /^ช่วงอ้างอิง MH−ML [\d.]+ – [\d.]+ · ค่าอ้างอิง [\d.]+ · จาก 10 ผล 9 วันทดสอบ .+ · อัตโนมัติ$/);
  assert.match(ten.svg, /class="lab-mdr-centre"/, "the reference value line is drawn with the band");
  assert.match(ten.svg, /class="lab-mdr-refday"/, "the reference days are marked under the axis");
  const page = views.formulaBody({ part: "F1", formula: "A2004" }, { formulas, tests, curveDate: null, curves: [] });
  assert.match(page, /<span class="lab-mdr-key-band" id="mdr-band-key" hidden>/, "the band key waits until a band is drawn");
  assert.match(page, /<h2 id="mdr-table-title" title="แสดงวันในช่วงเดียวกับกราฟแนวโน้ม[^"]*">ผลทดสอบรายครั้ง<span class="sr-only">/, "the table's link to the trend range is a title and screen-reader text, not permanent text");
});

test("E: a chosen range is kept as dates, so days uploaded before it do not move it", () => {
  const days = model.groupByDate(longRun);
  const zoom = views.toDayZoom({ kind: "custom", start: 32, end: 34, follow: false }, days);
  assert.deepEqual(zoom, { kind: "dates", from: "2026-11-02", to: "2026-11-03" });
  const older = model.groupByDate([...longRun, ...model.normalizeTests([{ id: 900, machine_id: "1", test_date: "2026-09-20", test_time: "08:00", ml: 1, mh: 2 }, { id: 901, machine_id: "1", test_date: "2026-09-21", test_time: "08:00", ml: 1, mh: 2 }])]);
  assert.deepEqual(views.curveRangeDates(older, views.curveRange(zoom, older)), ["2026-11-02", "2026-11-03"], "same two days after two older days arrive");
  assert.deepEqual(views.rangeDays(older, views.trendRange({ kind: "dates", from: "2026-10-05", to: "2026-10-20" }, older)).length, 16);
  assert.deepEqual(views.toDayZoom({ kind: "custom", start: 30, end: 40, follow: true }, days), { kind: "custom", start: 30, end: 40, follow: true }, "a range on the newest day keeps following new days");
  assert.deepEqual(views.fromDayZoom({ kind: "dates", from: "2020-01-01", to: "2020-02-01" }, days), { kind: "latest" }, "dates that are gone fall back to the latest");
});

test("F/G: many line keys fold behind one button, the t90 tooltip uses columns, colours do not repeat after 16", () => {
  const many = model.normalizeTests(Array.from({ length: 15 }, (_, i) => ({ id: i + 1, machine_id: String(200 + i), test_date: "2026-11-18", test_time: `${String(8 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`, set_minutes: 30, temperature_c: 155, ml: 2, mh: 8, t90_s: 150 })));
  const view = views.curveView(model.groupByDate(many), ["2026-11-18"], many.map((test) => ({ id: test.id, curve })));
  assert.match(view.legend, /^<button type="button" class="lab-mdr-keys-toggle" id="mdr-keys-toggle" aria-expanded="false" aria-controls="mdr-legend-keys">/);
  assert.match(view.legend, /<div class="lab-mdr-keys" id="mdr-legend-keys" hidden>/);
  assert.equal(count(view.legend, /class="lab-mdr-key"/g), 15, "every key is still there behind the button");
  assert.doesNotMatch(views.curveView(model.groupByDate(tests), ["2026-11-02"], [{ id: 1, curve }, { id: 2, curve }]).legend, /keys-toggle/, "two keys stay open");
  const tip = views.tipHtml(view.series.map((item) => ({ color: item.color, machineId: item.machineId, t90: item.t90 })));
  assert.match(tip, /<span class="lab-mdr-tip-rows" style="--tip-rows:8">/, "15 rows = two columns of 8");
  assert.match(views.tipHtml([{ color: "#fff", machineId: "1", t90: 100 }]), /--tip-rows:1"/);
  const colours = Array.from({ length: 40 }, (_, i) => views.lineColor(i));
  assert.equal(new Set(colours).size, 40, "40 days in a range: 40 different colours");
  assert.equal(views.lineColor(3), views.LINE_COLORS[3]);
});

/* ---------- กราฟแรงบิดของ F2 ---------- */

// ค่ากราฟของไฟล์กราฟ F2 คือแรงบิด N.m (หัวไฟล์ผล MH 34,131 ↔ ยอดกราฟ 3,413): ต้นกราฟพุ่ง 2,000 ลงต่ำสุด 844 ที่วินาที 5 แล้วขึ้นช้า ๆ ถึง 3,413
const f2Curve = Array.from({ length: 1801 }, (_, second) => (second < 5 ? 2000 - second * 250 : Math.min(3413, 844 + (second - 5) * 5)));
const f2Tests = model.applyDisplayRules(model.normalizeTests([
  { id: 1, machine_id: "111", test_date: "2026-11-03", test_time: "15:12", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t50_s: 61, t90_s: 261 },
  { id: 2, machine_id: "112", test_date: "2026-11-03", test_time: "15:49", set_minutes: 30, temperature_c: 155, ml: 9170, mh: 32526, t50_s: 70, t90_s: 235 },
  { id: 3, machine_id: "113", test_date: "2026-11-03", test_time: "16:30", set_minutes: 30, temperature_c: 155, ml: 6092, mh: 6097, t50_s: 1793, t90_s: 1797 },
]), "F2");

test("F2 torque chart: curves are drawn at the file's values in N.m on a 0-5,000 axis; the table keeps the result-file ML/MH", () => {
  const days = model.groupByDate(f2Tests);
  const view = views.curveView(days, ["2026-11-03"], [{ id: 1, curve: f2Curve }, { id: 2, curve: f2Curve }, { id: 3, curve: f2Curve }], 1);
  assert.equal(view.series.length, 3, "a test that did not swell is still drawn");
  assert.equal(view.series[0].curve[5], 844, "file values, not multiplied");
  assert.equal(Math.max(...view.series[0].curve), 3413);
  assert.equal(views.curveView(days, ["2026-11-03"], [{ id: 1, curve: [1, 2] }], 1).series[0].curve[1], 2, "F1 is not changed either");
  assert.equal(view.series[2].t90, null, "no t90 for a test that did not swell, so no marker");
  const chart = views.chartSvg(view.series, 800, "F2");
  assert.equal(count(chart.svg, /class="lab-mdr-line"/g), 3);
  assert.equal(count(chart.svg, /class="lab-mdr-t90"/g), 2, "t90 marks only where the table has a t90");
  assert.match(chart.svg, /text-anchor="end">N\.m<title>[^<]*10 เท่า[^<]*<\/title><\/text>/, "the unit label carries the chart-versus-table note");
  assert.doesNotMatch(chart.svg, />dNm</);
  assert.match(chart.svg, />นาที<\/text>/);
  const ticks = [...chart.svg.matchAll(/class="lab-tick" x="[\d.]+" y="[\d.]+" text-anchor="end">([^<]+)<\/text>/g)].map((match) => match[1]);
  assert.deepEqual(ticks, ["0", "1,000", "2,000", "3,000", "4,000", "5,000"], "0-5,000, thousands separators, no decimals");
  assert.equal(chart.geometry.left, 58, "room for the wider axis labels");
  assert.equal(views.chartSvg(view.series.slice(0, 1).map((item) => ({ ...item, curve: [1, 2, 3] })), 800).geometry.left, 46, "F1 axis is unchanged");
  // t90 marker sits on its curve: the file value at the t90 second (261 s → 844 + 256 × 5 = 2,124 N.m) on the 0-5,000 axis
  const markY = Number(chart.svg.match(/class="lab-mdr-t90" cx="[\d.]+" cy="([\d.]+)"/)[1]);
  const plotH = chart.geometry.height - 22 - 34;
  assert.ok(Math.abs(markY - (22 + plotH - (2124 / 5000) * plotH)) < 0.1, "the t90 marker is on the curve");
  assert.match(views.plotLabel(["2026-11-03"], "F2"), /\(N\.m\)/);
  assert.match(views.plotLabel(["2026-11-03"], "F2"), /ML\/MH ในตารางเป็นค่าจากไฟล์ผล/);
  assert.doesNotMatch(views.plotLabel(["2026-11-03"], "F1"), /ML\/MH/);
  assert.match(views.plotLabel(["2026-11-03"], "F1"), /\(dNm\)/);
  // the table keeps the result-file values (ten times the chart)
  assert.match(views.resultsTable("F2", days, []), /<td class="num">8,444<\/td><td class="num">34,131<\/td>/);
});

test("F2 axis stays 0-5,000 until a curve goes above it, then grows by a round step; F1 axis is untouched", () => {
  const axis = (peak, partKey = "F2") => {
    const { svg } = views.chartSvg([{ id: "1", color: "#fff", curve: [0, peak / 2, peak], step: 1, t90: null }], 800, partKey);
    return [...svg.matchAll(/class="lab-tick" x="[\d.]+" y="[\d.]+" text-anchor="end">([^<]+)<\/text>/g)].map((match) => match[1]);
  };
  assert.deepEqual(axis(100), ["0", "1,000", "2,000", "3,000", "4,000", "5,000"], "a small curve still gets the machine's 0-5,000");
  assert.deepEqual(axis(5000), ["0", "1,000", "2,000", "3,000", "4,000", "5,000"], "exactly 5,000 does not grow");
  assert.deepEqual(axis(5500), ["0", "2,000", "4,000", "6,000"], "above 5,000: a round step with room above the peak");
  assert.deepEqual(axis(8200), ["0", "2,000", "4,000", "6,000", "8,000", "10,000"]);
  assert.deepEqual(axis(8.2, "F1"), ["0", "2", "4", "6", "8", "10"], "F1 keeps fitting its own peak");
  const f1 = views.chartSvg([{ id: "1", color: "#fff", curve: [0, 4, 8.2], step: 1, t90: null }], 800, "F1").svg;
  assert.match(f1, /text-anchor="end">dNm<\/text>/, "F1 unit label as before, with no note");
});

test("the chart's default range: F2 opens on every day of the formula, F1 on the latest day; a date in the link wins", () => {
  assert.deepEqual(views.curveDefaultZoom("F2"), { kind: "all" });
  assert.deepEqual(views.curveDefaultZoom("F1"), { kind: "latest" });
  const days = model.groupByDate(longRun);
  const data = { formulas, tests: longRun, curveDate: "2026-11-09", curves: [] };
  const f1 = views.formulaBody({ part: "F1", formula: "A2004" }, data);
  const f2 = views.formulaBody({ part: "F2", formula: "A2004" }, data);
  assert.match(f1, /id="mdr-curve-when"> · 9 พ\.ย\. 2569/, "F1: the latest day only, named in the heading");
  assert.match(f2, /id="mdr-curve-when"><\/span>/, "F2: several days, so the dates are on the keys and not in the heading");
  assert.equal(count(f1, /class="lab-mdr-day-flag"/g), 1, "F1: only the latest day is flagged as charted in the table");
  assert.equal(count(f2, /class="lab-mdr-day-flag"/g), 30, "F2: every day the table lists (the trend's latest 30) is flagged as charted");
  assert.match(views.formulaBody({ part: "F2", formula: "A2004" }, data, undefined, views.curveZoomFor(days, "2026-11-02")), /id="mdr-curve-when"> · 2 พ.ย. 2569/, "an explicit day wins over the default");
  assert.match(f2, /<h2 class="lab-mdr-chart-title" id="mdr-curve-title" title="กราฟแสดงแรงบิดเป็น N\.m[^"]*10 เท่า[^"]*">/, "the note is a title on the heading");
  assert.doesNotMatch(f1, /id="mdr-curve-title" title=/);
});

test("F2 page: the torque chart sits above the trend and the table; the first day's curves are drawn from the feed", () => {
  const data = { formulas, tests: f2Tests, curveDate: "2026-11-03", curves: [{ id: 1, curve: f2Curve }, { id: 2, curve: f2Curve }] };
  const page = views.formulaBody({ part: "F2", formula: "A2004" }, data);
  assert.ok(page.indexOf('id="mdr-plot"') < page.indexOf('id="mdr-trend"') && page.indexOf('id="mdr-trend"') < page.indexOf('id="mdr-table-scroll"'));
  assert.equal(count(page, /class="lab-mdr-key"/g), 2, "a key for each of the two tests that have a curve");
  assert.match(page, /aria-label="กราฟแรงบิด \(N\.m\) ตามเวลา \(นาที\)/);
  assert.match(page, /data-show-date="2026-11-03"|lab-mdr-day-flag/, "the table keeps its chart flag/button per day");
  assert.match(page, />MH−ML</, "the trend and table stay as they were");
});

test("F2 chart note: says how many tests have a curve only when some do not; an empty state tells how to add them", () => {
  const days = model.groupByDate(f2Tests);
  const dates = ["2026-11-03"];
  assert.equal(views.curveNote(days, dates, 3, "F2"), "", "all three have one: nothing to say");
  assert.equal(views.curveNote(days, dates, 2, "F2"), "มีกราฟ 2 จาก 3 ครั้ง");
  assert.equal(views.curveNote(days, dates, 0, "F2"), "ยังไม่มีกราฟของครั้งเหล่านี้ — อัปโหลดไฟล์กราฟ (โฟลเดอร์ MDRf2)");
  assert.equal(views.curveNote(days, dates, 0, "F2", { canUpload: false }), "ยังไม่มีกราฟของครั้งเหล่านี้", "a view-only user is not told to upload");
  assert.equal(views.curveNote(days, dates, 0, "F1"), "ไม่มีกราฟแรงบิดในช่วงวันที่เลือก", "F1 keeps its sentence");
  assert.equal(views.curveNote(days, dates, 8, "F1"), "", "F1 with every curve: nothing");
  assert.equal(views.curveNote(model.groupByDate(tests), ["2026-11-02", "2026-11-03"], 3, "F1"), "");
});

test("upload result with F2 curves: attached and already-there counts, the files that wait or do not agree are listed once, escaped", () => {
  const tally = model.newCurveTally();
  tally.attached.push("a.ini", "b.ini");
  tally.already.push("c.ini");
  tally.no_result.push("d$1.ini", "e<b>.ini");
  tally.mismatch.push("f.ini");
  tally.short.push("g.ini");
  tally.ambiguous.push("h.ini");
  const html = views.uploadResult({ added: { F1: 0, F2: 0 }, duplicates: 0, failed: null, skipped: [], curves: { sent: 8, tally, unsupported: false, failed: null } });
  const text = visibleText(html);
  assert.match(text, /แนบกราฟ 2 ครั้ง \(ทดสอบการพองตัวของยาง\)/);
  assert.match(text, /มีกราฟอยู่แล้ว 1 ครั้ง — ไม่ได้บันทึกซ้ำ/);
  assert.match(html, /<summary>กราฟที่ยังไม่ได้แนบ 5 ไฟล์<\/summary>/);
  assert.match(html, /ยังไม่มีผลทดสอบของไฟล์นี้ อัปโหลดไฟล์ผลก่อน[^<]*<\/strong> · 2 ไฟล์<small>d\$1\.ini, e&lt;b&gt;\.ini<\/small>/);
  assert.match(html, /กราฟไม่ตรงกับผลทดสอบ[^<]*<\/strong> · 1 ไฟล์<small>f\.ini<\/small>/);
  assert.match(html, /กราฟสั้นกว่าเวลาทดสอบ/);
  assert.match(html, /ชื่อ วันที่ และ ID เดียวกัน/);
  assert.doesNotMatch(text, /เพิ่มผลใหม่ 0 ครั้ง/, "a pick of curve files only: no 'new results 0' line");
  const both = visibleText(views.uploadResult({ added: { F1: 0, F2: 4 }, duplicates: 0, failed: null, skipped: [], curves: { sent: 1, tally: model.newCurveTally(), unsupported: false, failed: null } }));
  assert.match(both, /เพิ่มผลใหม่ 4 ครั้ง[\s\S]*แนบกราฟ 0 ครั้ง/);
  const old = views.uploadResult({ added: { F1: 0, F2: 2 }, duplicates: 0, failed: null, skipped: [], curves: { sent: 3, tally: model.newCurveTally(), unsupported: true, failed: null } });
  assert.match(visibleText(old), /ยังบันทึกกราฟ F2 ไม่ได้ — ฐานข้อมูลยังไม่รองรับ \(ไฟล์กราฟ 3 ไฟล์ยังไม่ได้ส่ง ผลทดสอบบันทึกตามปกติ\)/, "an old database: results are saved, curves are reported, nothing vanishes");
  assert.match(old, /เพิ่มผลใหม่ 2 ครั้ง/);
  assert.doesNotMatch(old, /แนบกราฟ 0 ครั้ง/);
  const failed = views.uploadResult({ added: { F1: 0, F2: 0 }, duplicates: 0, failed: null, skipped: [], curves: { sent: 2, tally: model.newCurveTally(), unsupported: false, failed: "แนบกราฟไม่สำเร็จ 2 ไฟล์: <i>" } });
  assert.match(failed, /&lt;i&gt;/, "error text is escaped");
  assert.doesNotMatch(views.uploadResult({ added: { F1: 1, F2: 0 }, duplicates: 0, failed: null, skipped: [] }), /แนบกราฟ|กราฟที่ยังไม่ได้แนบ/, "no curve files picked: the summary is as before");
});

/* ---------- เส้นที่ชี้ในกราฟแรงบิด ---------- */

test("pointing at the chart picks the nearest visible curve by torque at the pointed second", () => {
  const ramp = (slope, length = 1801, step = 1) => Array.from({ length }, (_, index) => Math.min(8, 1 + index * step * slope));
  const series = [
    { id: "1", day: "2026-11-02", color: "#4ea8ff", curve: ramp(0.01), step: 1, t90: 160, machineId: "111", time: "15:49" },
    { id: "2", day: "2026-11-02", color: "#ff8a3d", curve: ramp(0.02), step: 1, t90: null, machineId: "112", time: "16:21" },
    { id: "3", day: "2026-11-03", color: "#3ddc97", curve: ramp(0.01, 301), step: 1, t90: 90, machineId: "121", time: "" },
  ];
  const { geometry } = views.chartSvg(series, 800);
  const y = (torque) => geometry.top + geometry.plotH - (torque / geometry.yMax) * geometry.plotH;
  // at 100 s: curve 1 = 2.0, curve 2 = 3.0, curve 3 = 2.0 (same as curve 1)
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: y(2.9) }).index, 1, "closest to the drawn line");
  const hit = views.nearestCurve(series, geometry, { second: 100, y: y(3) });
  assert.equal(hit.index, 1);
  assert.equal(hit.torque, 3, "the reported sample is the nearest one on the picked curve");
  assert.equal(hit.second, 100);
  assert.ok(hit.distance < 0.01, "on the line");
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: y(2.05) }).index, 0, "ties on identical curves keep the first drawn");
  // hidden lines are skipped
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: y(2.5) }, { isVisible: (item) => item.id !== "2" })?.index, 0);
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: y(3) }, { isVisible: () => false }), null);
  // a curve shorter than the pointed second is skipped (curve 3 ends at 300 s)
  const late = views.nearestCurve(series, geometry, { second: 500, y: y(1 + 500 * 0.01) });
  assert.equal(late.index, 0);
  assert.equal(views.nearestCurve([series[2]], geometry, { second: 500, y: y(6) }), null, "only a short curve left: nothing to pick");
  // nothing within the radius: no pick, the page keeps the old tooltip
  assert.equal(views.PICK_RADIUS, 24);
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: y(7.5) }), null);
  assert.ok(views.nearestCurve(series, geometry, { second: 100, y: y(3) + 23 }), "inside 24 px");
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: y(3) + 60 }), null);
  // pointer outside the plot in time, or without a usable position
  assert.equal(views.nearestCurve(series, geometry, { second: -5, y: y(1) }), null);
  assert.equal(views.nearestCurve(series, geometry, { second: geometry.seconds + 1, y: y(1) }), null);
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: Number.NaN }), null);
  assert.equal(views.nearestCurve(series, null, { second: 100, y: 10 }), null);
  assert.equal(views.nearestCurve([], geometry, { second: 100, y: 10 }), null);
});

test("pointing respects the sampling step of multi-day curves", () => {
  // 5 s per point: 361 points = 1,800 s · index 0..360, torque = index
  const series = [
    { id: "1", day: "2026-11-02", color: "#fff", curve: Array.from({ length: 361 }, (_, index) => index * 10), step: 5, t90: null, machineId: "1", time: "08:00" },
    { id: "2", day: "2026-11-03", color: "#000", curve: Array.from({ length: 61 }, () => 50), step: 5, t90: null, machineId: "2", time: "09:00" },
  ];
  const { geometry } = views.chartSvg(series, 800, "F2");
  const y = (torque) => geometry.top + geometry.plotH - (torque / geometry.yMax) * geometry.plotH;
  const hit = views.nearestCurve(series, geometry, { second: 62, y: y(120) });
  assert.equal(hit.index, 0);
  assert.equal(hit.second, 60, "62 s reads the sample at 60 s (index 12)");
  assert.equal(hit.torque, 120);
  assert.equal(views.nearestCurve(series, geometry, { second: 63, y: y(130) }).second, 65, "63 s is nearer the sample at 65 s");
  // the second curve has 61 points = 300 s: skipped after that even though index 60 exists at 300 s
  assert.equal(views.nearestCurve(series, geometry, { second: 300, y: y(50) }).index, 1, "the last sample counts");
  // distance is measured in pixels: 5 s past the end of the short curve is only ~2 px from its last sample, 100 s is ~40 px
  assert.equal(views.nearestCurve(series, geometry, { second: 305, y: y(50) }).index, 1, "just past the end: still in the radius of the last sample");
  assert.equal(views.nearestCurve(series, geometry, { second: 400, y: y(50) }), null, "well past the end of the short curve and far from the long one");
  // the sample of the picked curve nearest the pointer is the one reported
  assert.deepEqual(views.curveSample(series[0], 62), { second: 60, torque: 120 });
  assert.deepEqual(views.curveSample(series[1], 300), { second: 300, torque: 50 });
  assert.equal(views.curveSample(series[1], 305), null);
});

test("pointing measures the pixel distance to the drawn line, so a steep rise is picked from beside it", () => {
  const level = (torque) => Array.from({ length: 1801 }, () => torque);
  // F1 at 800 px: plotW 740 for 1,800 s (0.41 px/s), yMax 10 over plotH 248 (24.8 px per unit)
  const flat = { id: "f", day: "2026-11-02", color: "#4ea8ff", curve: level(6), step: 1, t90: null, machineId: "1", time: "08:00" };
  const steep = { id: "s", day: "2026-11-02", color: "#ff8a3d", curve: Array.from({ length: 1801 }, (_, second) => Math.min(8, second * 0.5)), step: 1, t90: null, machineId: "2", time: "09:00" }; // 0 → 8 in 16 s, then flat at 8
  const series = [flat, steep];
  const { geometry } = views.chartSvg(series, 800);
  const y = (torque) => geometry.top + geometry.plotH - (torque / geometry.yMax) * geometry.plotH;
  // pointer 24 s right of the steep line at torque 4 (~10 px): at that second the steep curve is already at 8, 99 px above the pointer
  const side = views.nearestCurve(series, geometry, { second: 32, y: y(4) });
  assert.equal(side.index, 1, "picked from beside the steep part");
  assert.equal(side.second, 8);
  assert.equal(side.torque, 4);
  assert.ok(side.distance > 8 && side.distance < 11, `about 10 px, got ${side.distance}`);
  // between two curves the geometrically nearer one wins, even where the other is nearer straight up and down:
  // at 30 s the flat curve (6) is 12.4 px above the pointer, the steep one is 7.8 px away sideways
  assert.equal(views.nearestCurve(series, geometry, { second: 30, y: y(5.5) }).index, 1);
  // and two parallel flat curves 24.8 px apart: the nearer one wins on either side of the middle
  const pair = [{ ...flat, curve: level(2) }, { ...flat, id: "g", curve: level(3) }];
  assert.equal(views.nearestCurve(pair, geometry, { second: 600, y: y(2.5) + 5 }).index, 0);
  assert.equal(views.nearestCurve(pair, geometry, { second: 600, y: y(2.5) - 5 }).index, 1);
  // out of the radius (~40 px from the steep line, 50 px from the flat one): nothing; a bigger radius does pick
  assert.equal(views.nearestCurve(series, geometry, { second: 105, y: y(4) }), null);
  assert.equal(views.nearestCurve(series, geometry, { second: 105, y: y(4) }, { radius: 60 })?.index, 1);
  // a hidden curve is never picked, however near; the other one is still found
  assert.equal(views.nearestCurve(series, geometry, { second: 32, y: y(4) }, { isVisible: (item) => item.id !== "s" }), null);
  assert.equal(views.nearestCurve(series, geometry, { second: 32, y: y(5.8) }, { isVisible: (item) => item.id !== "s" }).index, 0);
});

test("the picked line's tooltip: test time, machine ID, elapsed time, torque with the unit, t90 when present; the date only over several days", () => {
  const item = { id: "7", day: "2026-11-02", color: "#4ea8ff", machineId: "11<b>", time: "15:49", t90: 177 };
  const f1 = views.pickTipHtml({ item, second: 155, torque: 6.789 }, "F1");
  assert.equal(visibleText(f1).trim(), "15:49 ID 11&lt;b&gt; เวลา (นาที:วินาที) 2:35 แรงบิด 6.79 dNm t90 2:57", "one day: the date is in the card heading, not here");
  assert.doesNotMatch(f1, /พ\.ย\./);
  assert.match(f1, /ID 11&lt;b&gt;/, "the machine ID is escaped");
  assert.doesNotMatch(f1, /<b>11/);
  assert.match(f1, /เวลา \(นาที:วินาที\)<b>2:35<\/b>/, "the elapsed time is labelled so 2:35 cannot be read as a clock time");
  const multi = views.pickTipHtml({ item, second: 155, torque: 6.789 }, "F1", { multi: true });
  assert.equal(visibleText(multi).trim(), "2 พ.ย. 2569 · 15:49 ID 11&lt;b&gt; เวลา (นาที:วินาที) 2:35 แรงบิด 6.79 dNm t90 2:57", "several days: the date comes first");
  const f2 = views.pickTipHtml({ item: { ...item, t90: null, time: "" }, second: 65, torque: 1234.56 }, "F2", { multi: true });
  assert.match(visibleText(f2), /^ ?2 พ\.ย\. 2569 ID 11&lt;b&gt; เวลา \(นาที:วินาที\) 1:05 แรงบิด 1,234\.6 N\.m $/);
  assert.doesNotMatch(f2, /t90/, "no t90: no t90 row");
  assert.doesNotMatch(f2, /·/, "no test time: no separator");
  assert.equal(count(f2, /N\.m/g), 1, "the unit appears once");
  assert.equal(count(f1, /dNm/g), 1);
  const bare = views.pickTipHtml({ item: { ...item, t90: null, time: "" }, second: 65, torque: 1234.56 }, "F2");
  assert.doesNotMatch(bare, /lab-tip-when/, "one day and no test time: no empty header line");
  const t100 = views.pickTipHtml({ item: { ...item, t100: 210 }, second: 155, torque: 6.789 }, "F1");
  assert.match(visibleText(t100), / t90 2:57 t100 3:30 $/, "t100 right after t90");
  assert.doesNotMatch(f1, /t100/, "no t100: no t100 row");
});

test("phone: the touch pick radius is 40 screen px converted to chart units, the mouse keeps 24 chart units", () => {
  assert.equal(views.pickRadius("mouse", 2), views.PICK_RADIUS, "the mouse radius is not scaled");
  assert.equal(views.pickRadius(undefined, 2), views.PICK_RADIUS);
  assert.equal(views.pickRadius("touch"), 40);
  assert.equal(views.pickRadius("pen", 1), 40);
  assert.equal(views.pickRadius("touch", 1.5), 60, "an SVG drawn 564 wide but shown 376 wide: 40 screen px = 60 chart units");
  assert.equal(views.pickRadius("touch", 0), 40, "a missing or zero scale falls back to 1");
  assert.equal(views.pickRadius("touch", Number.NaN), 40);
  const series = [{ id: "a", step: 1, curve: Array.from({ length: 1801 }, () => 4) }];
  const { geometry } = views.chartSvg(series, 800);
  const y = (torque) => geometry.top + geometry.plotH - (torque / geometry.yMax) * geometry.plotH;
  const finger = { second: 100, y: y(4) + 35 };
  assert.equal(views.nearestCurve(series, geometry, finger), null, "35 px away: outside the mouse radius");
  assert.equal(views.nearestCurve(series, geometry, finger, { radius: views.pickRadius("touch", 1) })?.index, 0, "inside the finger radius");
  assert.equal(views.nearestCurve(series, geometry, { second: 100, y: y(4) + 45 }, { radius: views.pickRadius("touch", 1) }), null, "45 px away: outside even for a finger");
});

test("phone: the plot is as tall as asked, the axis gutter is narrow, tick labels keep their class; wide screens are unchanged", () => {
  const series = [{ id: "a", step: 1, curve: [0, 4, 8], t90: null }];
  assert.equal(views.phoneChartHeight(667), 387);
  assert.equal(views.phoneChartHeight(400), 320, "never below 320");
  assert.equal(views.phoneChartHeight(1400), 460, "never above 460");
  assert.equal(views.phoneChartHeight(Number.NaN), 348, "no viewport height: a middle value");
  const phone = views.chartSvg(series, 367, "F1", { height: 387 });
  assert.equal(phone.geometry.height, 387);
  assert.match(phone.svg, /viewBox="0 0 367 387" width="367" height="387"/);
  assert.equal(phone.geometry.left, 36, "F1 gutter fits 4 characters");
  assert.equal(views.chartSvg(series, 367, "F2", { height: 387 }).geometry.left, 44, "F2 gutter fits 5,000");
  assert.equal(phone.geometry.plotW, 367 - 36 - 10);
  assert.ok(count(phone.svg, /class="lab-tick"/g) > 2, "tick labels use the .lab-tick class (never smaller than the caption size)");
  const wide = views.chartSvg(series, 800, "F1");
  assert.equal(wide.geometry.left, 46);
  assert.equal(wide.geometry.height, 304, "wide: height from the width as before");
  assert.equal(views.chartSvg(series, 800, "F1", null).svg, wide.svg, "no phone option = the same drawing");
  assert.equal(views.plotPadding(true), 8);
  assert.equal(views.plotPadding(false), 36);
  // the trend plot follows the same height
  const days = model.groupByDate(tests);
  const trend = views.trendSvg(days, "delta", 367, "F1", null, null, { height: 387 });
  assert.equal(trend.height, 387);
  assert.match(trend.svg, /viewBox="0 0 367 387"/);
  assert.equal(views.trendSvg(days, "delta", 700, "F1").height, 196, "wide trend: unchanged");
});

test("phone: the strip above the plot shows the picked line, otherwise only the hint (never the t90 list)", () => {
  const item = { id: "7", day: "2026-11-02", color: "#4ea8ff", machineId: "11<b>", time: "15:49", t90: 177 };
  const pick = { item, second: 155, torque: 6.789 };
  // exactly two lines: 1 = swatch · ID · date (several days only) · test time, 2 = time under the finger · torque with unit · t90
  const one = views.stripHtml(pick, "F1");
  const lines = one.split('<span class="lab-mdr-strip-line">').slice(1);
  assert.equal(lines.length, 2, "two lines");
  assert.match(lines[0], /^<span class="lab-mdr-tip-row" style="--line-color:#4ea8ff"><span class="lab-mdr-swatch" aria-hidden="true"><\/span><span class="lab-mdr-lotname">ID 11&lt;b&gt;<\/span><\/span><span class="lab-tip-when">15:49<\/span><\/span>$/, "one day: no date on the strip");
  assert.match(visibleText(lines[1]), /^ นาทีที่ \(นาที:วินาที\) 2:35 แรงบิด 6\.79 dNm t90 2:57 $/, "minute · torque · t90 in this order (นาทีที่, not เวลา: the test's clock time is on line 1)");
  assert.match(lines[1], /นาทีที่<span class="lab-mdr-unit"> \(นาที:วินาที\)<\/span><b>2:35<\/b>/, "the minute:second clarification stays in the markup (phones hide it by CSS)");
  assert.match(lines[1], /title="เวลา \(นาที:วินาที\) นับจากเริ่มทดสอบ"/, "and in the row's title");
  const multi = views.stripHtml(pick, "F1", { multi: true }).split('<span class="lab-mdr-strip-line">').slice(1);
  assert.match(visibleText(multi[0]), /^ ID 11&lt;b&gt; 2 พ\.ย\. 2569 · 15:49 $/, "several days: the date joins line 1");
  assert.doesNotMatch(views.stripHtml({ ...pick, item: { ...item, t90: null } }, "F1"), /t90/, "no t90 in the line when the curve never reached 90%");
  const withT100 = views.stripHtml({ ...pick, item: { ...item, t100: 210 } }, "F1").split('<span class="lab-mdr-strip-line">').slice(1);
  assert.match(visibleText(withT100[1]), / t90 2:57 t100 3:30 $/, "t100 after t90 on line 2");
  assert.match(withT100[1], /<span class="lab-mdr-strip-t100"><span class="lab-mdr-tip-row" title="t100 \(นาที:วินาที\)">t100<b>3:30<\/b><\/span><\/span>/, "in its own wrapper (narrow phones hide it by CSS)");
  assert.doesNotMatch(one, /t100/);
  assert.doesNotMatch(one, /lab-mdr-tip-rows|วันก่อนหน้า/, "no list");
  const hint = views.stripHtml(null, "F1", { multi: true });
  assert.equal(visibleText(hint).trim(), "แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน", "the hint fits a finger and a mouse");
  // the keyboard moves the cursor without picking a line: two lines again, the minute under the cursor, then how many curves and their torque range there
  const cursorItems = [
    { id: "1", day: "2026-11-02", color: "#4ea8ff", machineId: "1", time: "08:00", t90: null, step: 1, curve: [1, 2, 3, 4] },
    { id: "2", day: "2026-11-02", color: "#f59e0b", machineId: "2", time: "09:00", t90: null, step: 1, curve: [2, 5, 8, 9] },
    { id: "3", day: "2026-11-02", color: "#22c55e", machineId: "3", time: "10:00", t90: null, step: 1, curve: [1, 1] },
  ];
  const keyboard = views.stripCursorHtml(cursorItems, 2, "F1").split('<span class="lab-mdr-strip-line">').slice(1);
  assert.equal(keyboard.length, 2, "two lines, never a list");
  assert.match(visibleText(keyboard[0]), /^ นาทีที่ \(นาที:วินาที\) 0:02 $/);
  assert.match(visibleText(keyboard[1]), /^ เส้น 2 แรงบิด 3\.00–8\.00 dNm $/, "the line that ended before this second is not counted");
  assert.match(keyboard[0], /<span class="lab-mdr-unit"> \(นาที:วินาที\)<\/span><b>0:02<\/b>/);
  assert.match(visibleText(views.stripCursorHtml(cursorItems.slice(0, 1), 2, "F1")), /เส้น 1 แรงบิด 3\.00 dNm/, "one curve: a single value, not a range");
  assert.match(visibleText(views.stripCursorHtml([], 2, "F1")), /นาทีที่ \(นาที:วินาที\) 0:02 ไม่มีเส้นถึงนาทีนี้/);
  assert.match(visibleText(views.stripCursorHtml(cursorItems.slice(2), 3, "F1")), /ไม่มีเส้นถึงนาทีนี้/, "past the end of every shown curve");
  assert.match(visibleText(views.stripCursorHtml([{ ...cursorItems[0], curve: [1234.56, 2000, 2345.67] }, { ...cursorItems[1], curve: [1, 1500.04, 1] }], 1, "F2")), /เส้น 2 แรงบิด 1,500\.0–2,000\.0 N\.m/, "F2 uses one decimal and the N.m unit");
  assert.doesNotMatch(views.stripCursorHtml(cursorItems, 2, "F1"), /lab-mdr-tip-rows|t90/, "no t90 list");
  assert.equal(views.stripHtml(null), hint, "the hint is the same for one day and several days");
  assert.doesNotMatch(hint, /lab-mdr-tip-row|t90/);
  const card = views.formulaBody({ part: "F1", formula: "A2004", date: "" }, { formulas, tests, curveDate: "2026-11-03", curves: [{ id: 3, curve }] }, { kind: "latest" });
  assert.equal(count(card, /id="mdr-strip"/g), 1, "one strip, empty until the page fills it (phones only)");
  assert.match(card, /<div class="lab-mdr-strip" id="mdr-strip"><\/div>\s*<div class="lab-plot-wrap">/, "directly above the plot");
  assert.equal(count(card, /id="mdr-tip"/g), 1, "the floating tooltip stays for wide screens");
});

test("phone: the legend is one row of toggle chips (no fold) and the month labels are short", () => {
  const many = model.normalizeTests(Array.from({ length: 15 }, (_, i) => ({ id: i + 1, machine_id: String(200 + i), test_date: "2026-11-18", test_time: `${String(8 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`, set_minutes: 30, temperature_c: 155, ml: 2, mh: 8, t90_s: 150 })));
  const curves = many.map((test) => ({ id: test.id, curve }));
  const folded = views.curveView(model.groupByDate(many), ["2026-11-18"], curves);
  const flat = views.curveView(model.groupByDate(many), ["2026-11-18"], curves, 1, { fold: false });
  assert.match(folded.legend, /keys-toggle/, "wide screens keep the fold");
  assert.doesNotMatch(flat.legend, /keys-toggle|lab-mdr-keys"/, "phone: no toggle button, no hidden box");
  assert.equal(count(flat.legend, /<button type="button" class="lab-mdr-key" data-test=/g), 15);
  assert.equal(count(flat.legend, /aria-pressed="true"/g), 15, "the chips are still toggles");
  assert.equal(flat.series.length, folded.series.length);
  // the page redraws the legend when the breakpoint is crossed (rotation) from these, without reading the curves again
  assert.equal(folded.keys, flat.legend, "the unfolded buttons are available to both modes");
  assert.equal(folded.count, 15);
  assert.equal(views.legendHtml(folded.keys, folded.count, folded.multi), folded.legend);
  assert.equal(views.formatMonth("2026-10"), "ต.ค. 2569");
  assert.equal(views.formatMonthShort("2026-10"), "ต.ค. 69");
  assert.equal(views.formatMonthShort("2027-01"), "ม.ค. 70");
});

test("phone: styles.css keeps the phone rules inside max-width 640px and uses no colour literals there", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = css.indexOf("@media (max-width: 640px) {\n  .lab-mdr-chart, .lab-mdr-trend");
  assert.ok(start > 0, "the phone block exists");
  const block = css.slice(start, css.indexOf("\n}\n", start));
  assert.match(block, /\.lab-mdr \.lab-plot \{[^}]*touch-action: pan-y/, "vertical scrolling stays with the browser, horizontal drags reach the page");
  assert.match(block, /\.lab-mdr-legend \{[^}]*flex-wrap: nowrap[^}]*overflow-x: auto[^}]*scrollbar-width: none[^}]*mask-image/);
  assert.match(block, /\.lab-mdr \.lab-month\.select \{[^}]*font-size: 16px/, "16px stops iOS zoom on focus");
  assert.match(block, /\.lab-mdr \.lab-step \{ width: 40px; height: 40px; \}/);
  // header grid: ① title (trend: title + metric switch) ② range switch left + step/zoom buttons right ③ both month selects over the full row ④ legend / condition select
  assert.match(block, /\.lab-mdr-chart-title \{ grid-area: 1 \/ 1 \/ 2 \/ -1;/);
  assert.match(block, /#mdr-trend-title \{[^}]*position: static[^}]*grid-area: 1 \/ 1;/, "the trend card's heading is plain text on phones");
  assert.match(block, /\.lab-mdr \.lab-ranges \{ grid-area: 2 \/ 1;/);
  assert.match(block, /\.lab-mdr \.lab-steps \{ grid-area: 2 \/ 2;/);
  assert.match(block, /\.lab-mdr \.lab-months \{ grid-area: 3 \/ 1 \/ 4 \/ -1;/, "the month selects share the whole row");
  assert.match(block, /\.lab-mdr \.lab-month\.select \{ flex: 1 1 0; min-width: 0;/, "equal widths");
  assert.match(block, /\.lab-mdr \.lab-cal-field \{ position: static; flex: 1 1 0; min-width: 0; \}/, "the torque chart's date fields: equal widths");
  assert.match(block, /\.lab-mdr \.lab-date\.input \{[^}]*min-height: 40px;[^}]*font-size: 16px/, "16px stops iOS zoom");
  assert.match(block, /\.lab-mdr \.lab-cal, \.lab-mdr \.lab-cal-field:last-child \.lab-cal \{ left: 0; right: 0; width: auto; \}/, "phone: the calendar spans the row, inside the card");
  assert.match(block, /\.lab-mdr \.lab-cal-nav \{ width: 44px; height: 44px; \}/);
  assert.match(block, /\.lab-mdr \.lab-cal-month\.select \{ min-height: 44px; font-size: 16px; \}/);
  assert.match(block, /\.lab-mdr \.lab-cal-day \{ height: 42px; font-size: 16px; \}/, "day targets of 40 px and more");
  assert.match(css, /\.lab-cal-grid \{[^}]*touch-action: none;/, "a swipe on the days changes the month, the page does not scroll");
  assert.match(block, /\.lab-mdr-chart-head > \.lab-mdr-legend \{ grid-area: 4 \/ 1 \/ 5 \/ -1;/);
  assert.match(block, /\.lab-mdr-trend \.lab-seg \{ grid-area: 1 \/ 2;/);
  assert.match(block, /\.lab-mdr-trend \.lab-mdr-cond \{ grid-area: 4 \/ 1 \/ 5 \/ -1;/);
  // the strip: two lines, 64 px, text centred vertically
  assert.match(block, /\.lab-mdr-strip:not\(:empty\) \{ height: 64px; padding: 6px 12px; display: flex; flex-direction: column; justify-content: center;/);
  assert.match(block, /\.lab-mdr-strip-line \{ display: flex; align-items: center;[^}]*white-space: nowrap;/);
  assert.match(block, /\.lab-mdr-strip \.lab-mdr-unit \{ position: absolute;[^}]*clip: rect\(0, 0, 0, 0\)/, "hidden by eye, still read aloud");
  // under 375px the step/zoom buttons narrow to 36px (still 40px tall) so the range switch and the four buttons share one row at 360px
  assert.match(css, /@media \(max-width: 374px\) \{\n  \.lab-mdr \.lab-step \{ width: 36px; \}\n\}/);
  // under 340px (320px): the range switch (124 / 127 px wide) did not fit the 112 px left of the buttons: buttons 32 px wide (4 × 32 + 3 × 2 = 134 px, 16 px less), tighter switch padding, 13px text
  assert.match(css, /@media \(max-width: 339px\) \{\n  \.lab-mdr \.lab-step \{ width: 32px; \}\n  \.lab-mdr \.lab-range-btn \{ padding: 0 6px; font-size: var\(--text-meta\); \}\n  \.lab-mdr-trend \.lab-range-btn \{ padding: 0 3px; \}\n/);
  // and the strip's "แรงบิด" label is hidden by eye there (still read aloud): line 2 of an F2 pick needed 292 px of 286 px
  const narrow = css.slice(css.indexOf("@media (max-width: 339px)"), css.indexOf("\n}\n", css.indexOf("@media (max-width: 339px)")));
  assert.match(narrow, /\.lab-mdr-strip \.lab-mdr-narrow-label \{ position: absolute;[^}]*clip: rect\(0, 0, 0, 0\)/, "hidden by eye, still read aloud");
  assert.match(narrow, /\.lab-mdr-narrow-label \+ b \{ margin-left: 0; \}/, "the value does not keep the gap that followed the label");
  assert.equal(count(views.stripHtml({ item: { id: "1", day: "2026-11-02", color: "#4ea8ff", machineId: "1", time: "08:00", t90: 313 }, second: 765, torque: 3598.3 }, "F2"), /<span class="lab-mdr-narrow-label">แรงบิด<\/span><b>/g), 1, "the pick line carries the hideable label");
  assert.equal(count(views.stripCursorHtml([{ id: "1", day: "2026-11-02", color: "#4ea8ff", machineId: "1", time: "08:00", t90: null, step: 1, curve: [1, 2, 3, 4] }], 2, "F2"), /<span class="lab-mdr-narrow-label">แรงบิด<\/span><b>/g), 1, "so does the keyboard line");
  assert.ok(css.indexOf("@media (max-width: 339px)") > css.indexOf("@media (max-width: 374px)"), "later than the 374px rule: wins at equal specificity");
  assert.equal((css.match(/ป้ายของเส้นที่ชี้: แถบความสูงคงที่/g) ?? []).length, 0, "the duplicated strip comment is gone");
  assert.match(block, /\.lab-mdr-key, \.lab-mdr-keys-toggle \{[^}]*min-height: 40px/);
  const withoutMask = block.replace(/(-webkit-)?mask-image: [^;]*;/g, ""); // a mask only carries alpha, not a visible colour
  assert.doesNotMatch(withoutMask, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, "colours come from the existing tokens");
  assert.doesNotMatch(block, /\.lab-tick/, "tick labels keep the shared size (12px, never below 11px)");
});

test("start torque in the results table: a column before ML with the chart unit, F1 2 decimals, F2 1 decimal, a dash without a value, AVG/SD over the rows that have one", () => {
  const f1 = model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-02", test_time: "15:49", set_minutes: 30, temperature_c: 155, ml: 2.18, mh: 8.69, t90_s: 177, start_torque: 0.25 },
    { id: 2, machine_id: "112", test_date: "2026-11-02", test_time: "16:21", set_minutes: 30, temperature_c: 155, ml: 2.18, mh: 8.57, t90_s: 166, start_torque: 0.35 },
  ]);
  const html = views.resultsTable("F1", model.groupByDate(f1), []);
  const heads = [...html.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
  assert.deepEqual(heads.slice(0, 5), ["ล็อต (Batch lot)", "เวลา", "อุณหภูมิ (°C)", "แรงบิดเริ่มต้น (dNm)", "ML (dNm)"], "before ML, unit in the header like the other columns");
  assert.match(html, /<th scope="col" class="num" title="แรงบิดที่วินาทีที่ 0 ของกราฟ">แรงบิดเริ่มต้น \(dNm\)<\/th>/, "F1: the explanation is in title only, the visible text stays the accessible name");
  assert.doesNotMatch(html, /aria-label=/, "no aria-label replaces the header name");
  assert.doesNotMatch(visibleText(html), /วินาทีที่ 0 ของกราฟ/, "no permanent explanation text");
  assert.match(html, /<td>15:49<\/td><td class="num">\d+<\/td><td class="num">0\.25<\/td><td class="num">2\.18<\/td>/, "F1 value with 2 decimals, in front of ML");
  assert.match(html, /<td class="num">0\.30<\/td>/, "AVG");
  assert.match(html, /<td class="num">0\.071<\/td>/, "SD with one more decimal, as ML");

  const f2 = model.applyDisplayRules(model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-05", test_time: "08:10", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t50_s: 61, t90_s: 261, start_torque: 775.5 },
    { id: 2, machine_id: "112", test_date: "2026-11-05", test_time: "08:20", set_minutes: 30, temperature_c: 155, ml: 6092, mh: 6097, t50_s: 1793, t90_s: 1797, start_torque: 1224.5 },
    { id: 3, machine_id: "113", test_date: "2026-11-05", test_time: "08:30", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t50_s: 61, t90_s: 261, start_torque: null },
  ]), "F2");
  const f2Html = views.resultsTable("F2", model.groupByDate(f2), []);
  assert.match(f2Html, /<th scope="col" class="num" title="แรงบิดที่วินาทีที่ 0 ของกราฟ กราฟแสดงแรงบิดเป็น N\.m[^"]*10 เท่าของกราฟ">แรงบิดเริ่มต้น \(N\.m\)<\/th><th scope="col" class="num">ML \(N\.m\)<\/th><th scope="col" class="num">MH \(N\.m\)<\/th><th scope="col" class="num">MH−ML \(N\.m\)<\/th>/,
    "F2: N.m in every torque header (owner confirmed 2026-12-04), the unit note reused in the title");
  assert.match(f2Html, /<td class="num">775\.5<\/td><td class="num">8,444<\/td><td class="num">34,131<\/td>/, "F2: 1 decimal; ML/MH are the result-file values, unchanged");
  assert.match(f2Html, /<td>08:20<\/td><td class="num">155<\/td><td class="num">1,224\.5<\/td><td class="num">6,092<\/td>/, "thousands separator");
  assert.match(f2Html, /<td>08:30<\/td><td class="num">155<\/td><td class="num">–<\/td><td class="num">8,444<\/td>/, "a test without a curve yet: a dash");
  assert.match(f2Html, /<td class="num">1,000\.0<\/td>/, "AVG of the two rows that have a value (not of three)");
  assert.match(f2Html, /<td class="num">317\.49<\/td>/, "SD of those two, one decimal more");
  assert.equal(f2[1].no_swell, true);
  assert.equal(f2[1].start_torque, 1224.5, "a test that did not swell keeps its start torque (only t50/t90 are left out)");
  assert.equal(count(f2Html, /title="แรงบิดที่วินาทีที่ 0 ของกราฟ/g), 1, "the explanation is on the header only");
});

test("start torque: a feed without the key (migration not applied, or no curve attached yet) hides the column like any empty column and does not break", () => {
  const old = model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-02", test_time: "15:49", set_minutes: 30, temperature_c: 155, ml: 2.18, mh: 8.69, t90_s: 177 },
    { id: 2, machine_id: "112", test_date: "2026-11-02", test_time: "16:21", set_minutes: 30, temperature_c: 155, ml: 2.18, mh: 8.57, t90_s: 166 },
  ]);
  const html = views.resultsTable("F1", model.groupByDate(old), []);
  assert.doesNotMatch(html, /แรงบิดเริ่มต้น/, "no value in any shown row: no column");
  const heads = [...html.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
  assert.deepEqual(heads.slice(0, 4), ["ล็อต (Batch lot)", "เวลา", "อุณหภูมิ (°C)", "ML (dNm)"], "ML is the first value column");
  const rows = html.split("<tr").filter((row) => /<th scope="row"/.test(row));
  assert.equal(rows.length, 4, "two tests + AVG + SD");
  const headCells = count(html.slice(html.indexOf("<thead>"), html.indexOf("</thead>")), /<th /g);
  assert.ok(rows.every((row) => count(row, /<t[dh][ >]/g) === headCells), "every row has one cell per header");
  assert.doesNotMatch(html, /NaN|undefined|null/);
});

test("start torque in the picked line tooltip and the phone strip: the picked curve's first value, labelled เริ่มต้น, shown once", () => {
  const f2Item = { id: "7", day: "2026-11-02", color: "#4ea8ff", machineId: "301", time: "08:20", t90: 261, step: 1, curve: [775.5, 700, 650, 3598.3] };
  const f2Pick = { item: f2Item, second: 765, torque: 3598.3 };
  const tip = views.pickTipHtml(f2Pick, "F2");
  assert.equal(visibleText(tip).trim(), "08:20 ID 301 เวลา (นาที:วินาที) 12:45 แรงบิด 3,598.3 N.m เริ่มต้น 775.5 N.m t90 4:21", "F2: after the torque at the pointer, before t90");
  assert.equal(count(tip, /เริ่มต้น/g), 1);
  const f1Tip = views.pickTipHtml({ item: { ...f2Item, curve: [0.256, 1, 2, 6.789] }, second: 3, torque: 6.789 }, "F1");
  assert.match(visibleText(f1Tip), /แรงบิด 6\.79 dNm เริ่มต้น 0\.26 dNm/, "F1: 2 decimals");
  assert.match(visibleText(views.pickTipHtml({ item: { ...f2Item, curve: [0, 5, 6] }, second: 1, torque: 5 }, "F2")), /เริ่มต้น 0\.0 N\.m/, "a start torque of 0 is a value");
  // a multi-day curve is sampled (step 5) but its first point is still second 0
  assert.match(visibleText(views.pickTipHtml({ item: { ...f2Item, step: 5 }, second: 5, torque: 700 }, "F2", { multi: true })), /เริ่มต้น 775\.5 N\.m/);
  for (const curve of [undefined, [], [null, 1, 2], ["", 1, 2], [Number.NaN, 1]]) {
    assert.doesNotMatch(views.pickTipHtml({ item: { ...f2Item, curve }, second: 1, torque: 1 }, "F2"), /เริ่มต้น/, "no first value: no row, no dash");
    assert.doesNotMatch(views.stripHtml({ item: { ...f2Item, curve }, second: 1, torque: 1 }, "F2"), /เริ่มต้น/);
  }

  const strip = views.stripHtml(f2Pick, "F2").split('<span class="lab-mdr-strip-line">').slice(1);
  assert.equal(strip.length, 2, "still two lines");
  assert.match(visibleText(strip[0]), /^ ID 301 08:20 เริ่มต้น 775\.5 N\.m $/, "line 1: ID, test time, then the start torque");
  assert.match(strip[0], /<span class="lab-mdr-tip-row" title="แรงบิดเริ่มต้น \(วินาทีที่ 0 ของกราฟ\)">เริ่มต้น<b>775\.5<span class="lab-mdr-start-unit"> N\.m<\/span><\/b><\/span><\/span>$/, "the unit can be hidden on the narrowest phones");
  assert.match(visibleText(strip[1]), /^ นาทีที่ \(นาที:วินาที\) 12:45 แรงบิด 3,598\.3 N\.m t90 4:21 $/, "line 2 is unchanged");
  assert.equal(count(visibleText(views.stripHtml(f2Pick, "F2")), /เริ่มต้น/g), 1, "once (the row title is not visible text)");
  const multi = views.stripHtml(f2Pick, "F2", { multi: true }).split('<span class="lab-mdr-strip-line">').slice(1);
  assert.match(visibleText(multi[0]), /^ ID 301 2 พ\.ย\. 2569 · 08:20 เริ่มต้น 775\.5 N\.m $/, "several days: the date joins line 1, the text is unchanged");
  assert.match(multi[0], /<span class="lab-tip-when">2 พ\.ย\. <span class="lab-mdr-year">2569<\/span> · 08:20<\/span>/, "the year can be hidden on narrow phones");
  assert.equal(views.stripHtml(f2Pick, "F2").includes("lab-mdr-year"), false, "one day: no date, no year");
  assert.match(visibleText(views.stripHtml({ item: { ...f2Item, time: "", curve: [775.5, 1] }, second: 1, torque: 1 }, "F2")), /^ ID 301 เริ่มต้น 775\.5 N\.m /, "no test time: the start torque still follows the ID");
  // the keyboard summary strip does not get the value (no line is picked)
  assert.doesNotMatch(views.stripCursorHtml([f2Item], 2, "F2"), /เริ่มต้น/);
});

test("start torque on the phone strip: styles.css hides the year under 380px and the unit and extra gap under 340px (by eye only)", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const year = css.indexOf("@media (max-width: 379px) {\n  .lab-mdr-strip .lab-mdr-year {");
  assert.ok(year > 0, "the year rule exists");
  assert.match(css.slice(year, css.indexOf("\n}\n", year)), /\.lab-mdr-year \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect\(0, 0, 0, 0\); white-space: nowrap; \}/, "hidden by eye, still read aloud");
  const narrowStart = css.indexOf("@media (max-width: 339px)");
  const narrow = css.slice(narrowStart, css.indexOf("\n}\n", narrowStart));
  assert.match(narrow, /\.lab-mdr-strip-line \{ column-gap: 6px; \}/);
  assert.match(narrow, /\.lab-mdr-strip \.lab-mdr-start-unit \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect\(0, 0, 0, 0\); white-space: nowrap; \}/);
  assert.ok(narrowStart > css.indexOf("@media (max-width: 640px) {\n  .lab-mdr-chart, .lab-mdr-trend"), "after the phone block: wins at equal specificity");
  assert.ok(css.includes("@media (max-width: 374px) {\n  .lab-mdr .lab-step { width: 36px; }\n}"), "the 374px step rule is untouched");
});

/* ---------- คอลัมน์ "นอกช่วง" ของรายการสูตร ---------- */

// 40 วัน วันละ 1 ครั้ง (เรียงเก่า → ใหม่ วัน 0..39): ค่าปกติ MH−ML 5.9 / 6.1 และ t90 168 / 172 · MH−ML ผิดปกติวัน 5, 25, 39 · t90 ผิดปกติวัน 20, 25
// ช่วงอ้างอิงอัตโนมัติ = วัน 0..9 (รวม MH−ML 20 ของวัน 5: ช่วงกว้างขึ้นแต่ 20 ยังสูงกว่า)
// ช่วงเริ่มต้นของกราฟ = 30 วันล่าสุด (วัน 10..39): วัน 5 อยู่นอกช่วง จึงนับ วัน 39 (MH−ML), 25 (ทั้งสองค่า นับครั้งเดียว), 20 (t90) = 3
const dayIso = (index) => new Date(Date.UTC(2026, 8, 1 + index)).toISOString().slice(0, 10);
function oorRun(overrides = {}, count = 40, extra = {}) {
  return model.normalizeTests(Array.from({ length: count }, (_, index) => {
    const base = { id: index + 1, machine_id: "1", test_date: dayIso(index), test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 2, mh: 8 + (index % 2 ? 0.1 : -0.1), t90_s: 170 + (index % 2 ? 2 : -2), ...extra };
    return { ...base, ...(overrides[index] ?? {}) };
  }));
}
const oorOutliers = { 5: { mh: 22 }, 25: { mh: 22, t90_s: 600 }, 39: { mh: 22 }, 20: { t90_s: 600 } };

test("out-of-range runs: latest 30 days, any plotted value outside its reference range (AVG ± 2SD of the reference days), a run counted once", () => {
  const days = model.groupByDate(oorRun(oorOutliers));
  assert.deepEqual(views.outOfRangeRuns(days), { count: 3, runs: 30 });
  // the same rule as the chart: the red triangles of MH−ML and of t90 over the same window, joined by run
  const redOf = (mode) => count(views.trendSvg(days, mode, 900, "F1", views.trendRange({ kind: "latest" }, days)).svg, /class="lab-mdr-dot is-out"/g);
  assert.equal(redOf("delta"), 2, "days 25 and 39 (day 5 is before the window)");
  assert.equal(redOf("t90_s"), 2, "days 20 and 25");
  assert.equal(views.outOfRangeRuns(model.groupByDate(oorRun({}))).count, 0, "no outlier: 0, not a missing value");
});

test("out-of-range runs: no band (under 10 runs of the condition, or every value equal) gives null; each condition has its own band", () => {
  assert.equal(views.outOfRangeRuns(model.groupByDate(oorRun({ 3: { mh: 30 } }, 9))), null, "9 runs: no band yet");
  assert.equal(views.outOfRangeRuns(model.groupByDate(oorRun({}, 40, { mh: 8, ml: 2, t90_s: 170 }))), null, "all equal: SD is 0, no band");
  assert.equal(views.outOfRangeRuns(model.groupByDate(oorRun({}, 12).map((test) => ({ ...test, test_date: dayIso(0) })))), null, "12 runs on one test day: no band (2 days needed)");
  // 40 runs at 30 min plus 3 runs at 40 min with a far higher MH: the 40 min runs have no band of their own and are not judged by the 30 min band
  const mixed = [...oorRun(oorOutliers), ...model.normalizeTests([0, 1, 2].map((index) => ({ id: 900 + index, machine_id: "9", test_date: dayIso(38 + index % 2), test_time: `1${index}:00`, set_minutes: 40, temperature_c: 155, ml: 2, mh: 60, t90_s: 900 })))];
  assert.equal(views.outOfRangeRuns(model.groupByDate(mixed)).count, 3);
  assert.equal(views.outOfRangeRuns(model.groupByDate(mixed)).runs, 33);
});

test("out-of-range runs: F2 without ts2 and a run that did not swell (t90 left out) use the values the chart offers", () => {
  const f2 = model.applyDisplayRules(oorRun({ 39: { mh: 30000 } }, 40, { ml: 8000, mh: 30000, ts2_s: null, t90_s: 260 }).map((test, index) => ({ ...test, mh: test.mh + (index % 2 ? 10 : -10), t50_s: 61 })), "F2");
  const days = model.groupByDate(f2.map((test, index) => (index === 39 ? { ...test, mh: 60000 } : test)));
  assert.deepEqual(views.trendModes(days).map((mode) => mode.key), ["delta", "t90_s"]);
  assert.equal(views.outOfRangeRuns(days).count, 1);
});

test("formula list: the out-of-range column shows a red badge, a muted 0, a dash with the reason, and is calculated per formula", () => {
  const list = [
    { formula: "A2004", tests: 3, days: 2, last_date: "2026-11-03" },
    { formula: "B0005", tests: 40, days: 40, last_date: "2026-10-10" },
    { formula: "C1", tests: 40, days: 40, last_date: "2026-10-10" },
    { formula: "D2", tests: 40, days: 40, last_date: "2026-10-10" },
    { formula: "E3", tests: 40, days: 40, last_date: "2026-10-10" },
    { formula: "F4", tests: 40, days: 40, last_date: "2026-10-10" },
  ];
  const html = views.overview("F1", list, { outOfRange: new Map([["B0005", { count: 4 }], ["C1", { count: 0 }], ["D2", { none: true }], ["E3", { failed: true }]]) });
  assert.match(html, /<th scope="col" class="num lab-mdr-oor-head"><button type="button" class="lab-mdr-sort" id="mdr-oor-sort" title="[^"]*30 วันล่าสุด[^"]*ค่าใดค่าหนึ่ง[^"]*เงื่อนไขการทดสอบใดก็ตาม[^"]*หนึ่งครั้งต่อหนึ่งครั้งทดสอบ[^"]*AVG ± 2SD ของผลช่วงอ้างอิง[^"]*ไม่ใช่สเปก[^"]* · กดเพื่อเรียงจากมากไปน้อย">นอกช่วงอ้างอิง \(30 วัน\)<span class="lab-mdr-sort-mark" aria-hidden="true">↕<\/span><span class="sr-only lab-mdr-sort-sr"> กดเพื่อเรียงจากมากไปน้อย<\/span><\/button><\/th>/, "the column head is a sort button whose action screen readers hear, not sorted by default");
  assert.doesNotMatch(html, /aria-sort|aria-pressed|id="mdr-oor-why"/, "no reason line until a dash is tapped");
  assert.equal(views.outOfRangeWhyRow("A<1", "เหตุผล"), '<tr class="lab-mdr-oor-whyrow"><td colspan="5" id="mdr-oor-why" role="status">A&lt;1: เหตุผล</td></tr>', "the tapped reason goes in a row right under the tapped row");
  const cell = (name) => html.match(new RegExp(`data-oor="${name}">([\\s\\S]*?)</td>`))[1];
  assert.match(cell("A2004"), /^<button type="button" class="lab-mdr-oor-na" data-oor-why="none" aria-expanded="false" title="[^"]*อย่างน้อย 10 ครั้งใน 2 วันทดสอบ[^"]*">–<span class="sr-only"> ยังไม่มีช่วงอ้างอิง[^<]*อย่างน้อย 10 ครั้งใน 2 วันทดสอบ[^<]*<\/span><\/button>$/, "under 10 runs: a tappable dash with the reason, also as screen-reader text, no feed needed");
  assert.equal(cell("B0005"), '<span class="lab-mdr-oor-badge">4</span>');
  assert.equal(cell("C1"), '<span class="lab-mdr-oor-zero">0</span>');
  assert.match(cell("D2"), /lab-mdr-oor-na/);
  assert.match(cell("E3"), /title="อ่านผลของสูตรนี้ไม่สำเร็จ">–<span class="sr-only"> อ่านผลของสูตรนี้ไม่สำเร็จ<\/span>/);
  assert.match(cell("F4"), /lab-mdr-oor-wait/, "not read yet: waiting mark");
  assert.deepEqual(views.outOfRangeKnown(list[0]), { none: true });
  assert.equal(views.outOfRangeKnown(list[1]), undefined);
  assert.deepEqual(views.outOfRangeKnown({ formula: "G", tests: 12, days: 1 }), { none: true }, "one test day can never have a reference range");
  assert.deepEqual([...html.matchAll(/lab-name"><a href="[^"]*formula=([^"]+)"/g)].map((match) => match[1]), list.map((item) => item.formula), "the order of the list is unchanged");
});

test("formula list sorted by the out-of-range column: most first, then 0, still calculating, dash last; ties keep the list order", () => {
  const list = ["A", "B", "C", "D", "E", "F"].map((formula) => ({ formula, tests: 40, days: 40, last_date: "2026-10-10" }));
  const results = new Map([["A", { none: true }], ["B", { count: 2 }], ["C", { count: 0 }], ["E", { count: 5 }], ["F", { failed: true }]]);
  assert.deepEqual(views.sortByOutOfRange(list.map((item) => item.formula), results), ["E", "B", "C", "D", "A", "F"]);
  const html = views.overview("F1", list, { outOfRange: results, sorted: true });
  assert.deepEqual([...html.matchAll(/<tr data-formula="([^"]+)">/g)].map((match) => match[1]), ["E", "B", "C", "D", "A", "F"]);
  assert.match(html, /<th scope="col" class="num lab-mdr-oor-head" aria-sort="descending"><button [^>]*กดเพื่อกลับลำดับเดิม">นอกช่วงอ้างอิง \(30 วัน\)<span class="lab-mdr-sort-mark" aria-hidden="true">↓<\/span><span class="sr-only lab-mdr-sort-sr"> กดเพื่อกลับลำดับเดิม<\/span>/);
  assert.equal(views.oorReason({ failed: true }), "อ่านผลของสูตรนี้ไม่สำเร็จ");
  assert.match(views.oorReason({ none: true }), /^ยังไม่มีช่วงอ้างอิง/);
  assert.equal(views.oorReason({ count: 1 }), "");
});

test("results table: a value outside its normal band (the same rule as the trend chart's red triangles) is red with ▲/▼ and screen-reader text", () => {
  const all = model.groupByDate(oorRun(oorOutliers));
  const html = views.resultsTable("F1", all.slice(0, 20), [], all);
  const outCells = [...html.matchAll(/<td class="num lab-mdr-out" title="([^"]+)"><span class="lab-mdr-out-mark" aria-hidden="true">([▲▼])<\/span>([^<]+)<span class="sr-only"> (สูงกว่า|ต่ำกว่า)ช่วงอ้างอิง<\/span><\/td>/g)];
  // วันล่าสุด 20 วัน (index 20–39): MH−ML ของ 25 และ 39 สูงกว่าช่วง · t90 ของ 25 และ 20 สูงกว่าช่วง
  assert.equal(outCells.length, 4);
  assert.ok(outCells.every((match) => match[2] === "▲" && /^สูงกว่าช่วงอ้างอิง \([^)]*คิดจากผลทดสอบช่วงอ้างอิง ไม่ใช่สเปก\)$/.test(match[1])));
  assert.deepEqual(outCells.map((match) => match[3]).sort(), ["10:00", "10:00", "20.00", "20.00"]);
  // the band comes from every day of the formula, not only the shown ones: 5 shown days alone have no band (fewer than 10 runs)
  assert.match(views.resultsTable("F1", all.slice(0, 1), [], all), /lab-mdr-out/, "day 39 alone is still marked against the whole history");
  assert.doesNotMatch(views.resultsTable("F1", all.slice(0, 5)), /lab-mdr-out/);
  const below = model.groupByDate(oorRun({ 30: { mh: 4 } }));
  assert.match(views.resultsTable("F1", below, [], below), /<span class="lab-mdr-out-mark" aria-hidden="true">▼<\/span>2\.00<span class="sr-only"> ต่ำกว่าช่วงอ้างอิง/);
  // no band (fewer than 10 runs) = no marks
  const few = model.groupByDate(oorRun({ 2: { mh: 22 } }, 9));
  assert.doesNotMatch(views.resultsTable("F1", few, [], few), /lab-mdr-out/);
  // ML/MH are not trend values: never marked
  assert.doesNotMatch(html, /lab-mdr-out[^>]*>[^<]*<[^>]*>[▲▼]<\/span>22\.00/);
});

test("upload result: short formula names are listed as a warning (saved anyway), not as skipped", () => {
  const html = views.uploadResult({ added: { F1: 0, F2: 3 }, duplicates: 0, skipped: [], failed: null, nameWarnings: [{ formula: "A", files: ["2026-10-31/AF2$0000.ini"] }] });
  assert.match(html, /<summary>ควรตรวจชื่อสูตร 1 สูตร<\/summary><ul><li><strong>สูตร “A” ชื่อสั้นผิดปกติ \(ไม่ถึง 3 ตัว\)<\/strong> · 1 ไฟล์ — บันทึกตามปกติแล้ว[^<]*<small>2026-10-31\/AF2\$0000\.ini<\/small>/);
  assert.doesNotMatch(views.uploadResult({ added: { F1: 1, F2: 0 }, duplicates: 0, skipped: [], failed: null }), /ควรตรวจชื่อสูตร/);
});

/* ---------- ช่วงอ้างอิง (Reference range · 20270212010000) ---------- */

const refItems = (spec) => spec.flatMap(([date, values]) => values.map((value) => ({ date, value })));

test("reference range (automatic): the first test days until 2 days and 10 results, whole days; centre = their mean", () => {
  // วันแรกมี 10 ผลแล้ว แต่ยังต้องมีวันที่ 2 (ทั้งวัน) · วันที่ 3 ไม่อยู่ในช่วง
  const two = model.referenceBand(refItems([["2026-11-01", [5, 5.2, 5, 5.2, 5, 5.2, 5, 5.2, 5, 5.2]], ["2026-11-02", [5.6, 5.6]], ["2026-11-03", [5.6]]]));
  assert.deepEqual([two.n, two.days, two.dates, two.manual, two.totalDays], [12, 2, ["2026-11-01", "2026-11-02"], false, 3]);
  assert.equal(two.hasBand, true);
  assert.ok(Math.abs(two.centre - 62.2 / 12) < 1e-9, "centre = mean of the reference results");
  assert.equal(two.isOut(5.6), false, "5.6 is inside (with day 1 alone it would be out)");
  assert.equal(model.referenceBand(refItems([["2026-11-01", [5, 5.2, 5, 5.2, 5, 5.2, 5, 5.2, 5, 5.2]]])).hasBand, false, "one test day is never enough");
  // วันละน้อย: วันที่ i อยู่ในช่วงเมื่อผลของวันก่อนหน้ายังไม่ถึง 10
  const small = model.referenceBand(refItems([["2026-11-01", [1, 2, 3, 4, 5]], ["2026-11-02", [1, 2, 3]], ["2026-11-03", [1, 2, 3, 4]], ["2026-11-04", [99]]]));
  assert.deepEqual([small.n, small.days, small.to], [12, 3, "2026-11-03"], "day 3 joins (8 results before it), day 4 does not (12 before it)");
  assert.equal(small.isOut(99), true);
  const unordered = model.referenceBand([{ date: "2026-11-04", value: 99 }, ...refItems([["2026-11-03", [1, 2, 3, 4]], ["2026-11-01", [1, 2, 3, 4, 5]], ["2026-11-02", [1, 2, 3]]])]);
  assert.equal(unordered.n, 12, "the order of the items does not matter");
  const flat = model.referenceBand(refItems([["2026-11-01", [5, 5, 5, 5, 5]], ["2026-11-02", [5, 5, 5, 5, 5]]]));
  assert.deepEqual([flat.enough, flat.hasBand, flat.centre, flat.isOut(9)], [true, false, 5, false], "all equal: a reference value but no range");
  const nine = model.referenceBand(refItems([["2026-11-01", [1, 2, 3, 4]], ["2026-11-02", [1, 2, 3, 4, 5]]]));
  assert.deepEqual([nine.enough, nine.hasBand], [false, false], "9 results: nothing yet");
  assert.equal(model.referenceBand([{ date: "2026-11-01", value: null }, { date: "bad", value: 1 }]).n, 0, "missing values and bad dates are skipped");
  assert.equal(model.referenceBand(refItems([["2026-11-01", [8, 9, 10, 11, 12]], ["2026-11-02", [8, 9, 10, 11, 12]]])).low >= 0, true);
});

test("reference range (set): only the results in the period count; an unknown or invalid setting falls back to automatic", () => {
  const items = refItems([["2026-11-01", [5, 5.2, 5, 5.2, 5]], ["2026-11-02", [5, 5.2, 5, 5.2, 5]], ["2026-11-10", [7, 7.2, 7, 7.2, 7]], ["2026-11-11", [7, 7.2, 7, 7.2, 7]]]);
  const set = model.referenceBand(items, { ref_from: "2026-11-10", ref_to: "2026-11-11" });
  assert.deepEqual([set.manual, set.n, set.from, set.to, set.isOut(5.1), set.isOut(7.1)], [true, 10, "2026-11-10", "2026-11-11", true, false]);
  assert.equal(model.referenceBand(items, { ref_from: "2026-11-10", ref_to: "2026-11-10" }).hasBand, false, "a period with one test day has no range");
  assert.equal(model.referenceBand(items, { ref_from: "x", ref_to: "2026-11-10" }).manual, false);
  const settings = [{ formula: "A", set_minutes: "5", temperature_c: 160, ref_from: "2026-11-10", ref_to: "2026-11-11" }, { formula: "A", set_minutes: 5, temperature_c: 170, ref_from: "bad", ref_to: "2026-11-11" }];
  assert.equal(model.referenceFor(settings, "5|160"), settings[0], "the setting of the same condition (numbers compared as numbers)");
  assert.equal(model.referenceFor(settings, "5|170"), null, "a setting with a bad date is ignored");
  assert.equal(model.referenceFor(null, "5|160"), null);
  assert.equal(model.referenceKey({ set_minutes: 5, temperature_c: 160 }), model.conditionKey({ set_minutes: 5, temperature_c: 160 }));
});

// แบบสูตร B0005: สองวันแรก (6 + 5 ผล) แล้วหายไป 19 วัน และต่ำลงทุกวัน
const dropTests = () => {
  let id = 0;
  return model.normalizeTests([["2026-10-31", 6, 6.61], ["2026-11-01", 5, 6.37], ["2026-11-20", 3, 4.22], ["2026-11-22", 3, 5.22], ["2026-11-25", 3, 4.73], ["2026-11-28", 3, 3.65], ["2026-12-03", 3, 4.63]]
    .flatMap(([date, n, average]) => Array.from({ length: n }, (_, at) => ({
      id: ++id, machine_id: String(301 + at), test_date: date, test_time: `${String(8 + at).padStart(2, "0")}:15`, set_minutes: 5, temperature_c: 160,
      ml: 1.5, mh: Math.round((1.5 + average + (at - (n - 1) / 2) * 0.08) * 100) / 100, ts2_s: 40, t90_s: 180,
    }))));
};

test("trend chart signals: reference range and centre line, reference days under the axis, an axis break, the run label, a few labelled outliers", () => {
  const days = model.groupByDate(dropTests());
  const chart = views.trendSvg(days, "delta", 900, "F1", null, "5|160");
  assert.equal(chart.hasBand, true);
  assert.equal(chart.hasCentre, true);
  assert.equal(chart.note, "ช่วงอ้างอิง MH−ML 6.14 – 6.87 · ค่าอ้างอิง 6.50 · จาก 11 ผล 2 วันทดสอบ 31 ต.ค.–1 พ.ย. 2569 · อัตโนมัติ");
  assert.equal(count(chart.svg, /class="lab-mdr-centre"/g), 1);
  assert.match(chart.svg, /<rect class="lab-mdr-refday"[^>]*><title>วันทดสอบของช่วงอ้างอิง \(31 ต.ค.–1 พ.ย. 2569\)<\/title><\/rect>/, "the two reference days are one mark");
  assert.match(chart.svg, /class="lab-tick lab-mdr-gap-label"[^>]*>เว้น 18 วัน</);
  assert.equal(count(chart.svg, /class="lab-mdr-break"/g), 1, "one break (the other gaps are 7 days or less)");
  assert.match(chart.svg, /<path class="lab-mdr-avg is-gap" d="M[^"]+"\/>/);
  assert.equal(chart.runText, "ต่ำกว่าค่าอ้างอิง 6 วันทดสอบติดกัน", "the 6 newest day averages are below the reference value");
  assert.match(chart.svg, /class="lab-val lab-mdr-label is-run"[^>]*>ต่ำกว่าค่าอ้างอิง 6 วันทดสอบติดกัน</);
  assert.match(chart.svg, /class="lab-mdr-runmark"/);
  assert.ok(count(chart.svg, /lab-mdr-label is-out/g) >= 1 && count(chart.svg, /lab-mdr-label is-out/g) <= 3, "at most 3 outlier labels");
  assert.match(chart.svg, /lab-mdr-label is-out"[^>]*>3\.57 · ID 301</, "the farthest result: value · lot (or ID)");
  assert.doesNotMatch(chart.svg, /<(circle|path)[^>]*data-pt="\d+"[^>]*>\s*<title>/, "no native tooltip on points");
  // ป้ายไม่ทับกัน: กรอบของป้ายบนกราฟ (ประมาณ) ไม่ซ้อนกัน
  const boxes = [...chart.svg.matchAll(/<text class="lab-val lab-mdr-label[^"]*" x="([\d.]+)" y="([\d.]+)" text-anchor="(start|end|middle)">([^<]*)<\/text>/g)].map(([, x, y, anchor, text]) => {
    const w = [...text].length * 6;
    const x1 = anchor === "end" ? Number(x) - w : anchor === "middle" ? Number(x) - w / 2 : Number(x);
    return { x1, x2: x1 + w, y1: Number(y) - 11, y2: Number(y) + 3 };
  });
  assert.ok(boxes.every((a, i) => boxes.every((b, j) => i === j || !(a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2))), "labels never overlap");
  // ML: เส้นค่าอ้างอิงอย่างเดียว ไม่มีแถบ ไม่มีจุดนอกช่วง
  const ml = views.trendSvg(days, "ml", 900, "F1", null, "5|160");
  assert.deepEqual([ml.hasBand, ml.hasCentre], [false, true]);
  assert.match(ml.note, /^ค่าอ้างอิง ML 1\.50 · จาก 11 ผล 2 วันทดสอบ/);
  assert.doesNotMatch(ml.svg, /lab-mdr-band|is-out/);
  // ช่วงที่ตั้งไว้: ข้อความบอกผู้ตั้ง วันที่ และเหตุผล · ช่วงนั้นเปลี่ยนจุดนอกช่วง
  const references = [{ id: 1, formula: "B0005", set_minutes: 5, temperature_c: 160, ref_from: "2026-11-20", ref_to: "2026-12-03", note: "เปลี่ยนสูตร", set_by_name: "แล็บ หนึ่ง", set_at: "2026-12-04T03:00:00Z", active: true }];
  const set = views.trendSvg(days, "delta", 900, "F1", null, "5|160", null, null, { references });
  assert.equal(set.note, "ช่วงอ้างอิง MH−ML 3.39 – 5.59 · ค่าอ้างอิง 4.49 · จาก 15 ผล 5 วันทดสอบ 20 พ.ย.–3 ธ.ค. 2569 · ตั้งโดย แล็บ หนึ่ง 4 ธ.ค. 2569 (เปลี่ยนสูตร)");
  assert.equal(views.trendSvg(days, "delta", 900, "F1", null, "5|170", null, null, { references }).note, "ไม่มีค่า MH−ML ในผลของเงื่อนไขนี้", "a setting of another condition is not used");
  assert.match(views.trendSvg(days, "delta", 900, "F1", null, "5|160", null, null, { referenceFailed: true }).note, / · อ่านช่วงอ้างอิงที่ตั้งไว้ไม่สำเร็จ จึงใช้แบบอัตโนมัติ$/);
  // ตั้งไว้แต่ผลในช่วงไม่พอ: บอกว่าใช้ช่วงที่ตั้งไว้
  const thin = views.trendSvg(days, "delta", 900, "F1", null, "5|160", null, null, { references: [{ ...references[0], ref_from: "2026-12-03", ref_to: "2026-12-03" }] });
  assert.match(thin.note, /^ยังไม่มีช่วงอ้างอิง: ต้องมีผลอย่างน้อย 10 ผลใน 2 วันทดสอบ มี 3 ผล 1 วัน ในช่วงที่ตั้งไว้ 3 ธ.ค. 2569 \(ตั้งโดย แล็บ หนึ่ง/);
});

test("trend chart axis: a far result becomes an edge arrow with its real value; normal scatter of one day is never cut", () => {
  const out = model.normalizeTests(Array.from({ length: 14 }, (_, d) => [0, 1, 2].map((k) => ({
    id: d * 3 + k, machine_id: String(301 + k), test_date: `2026-11-${String(1 + d).padStart(2, "0")}`, test_time: `0${8 + k}:00`, set_minutes: 5, temperature_c: 160,
    ml: 2, mh: d === 11 && k === 1 ? 14.2 : 8.5 + (k - 1) * 0.03 + (d % 3) * 0.02, ts2_s: 40, t90_s: 180,
  }))).flat());
  const chart = views.trendSvg(model.groupByDate(out), "delta", 900, "F1", null, "5|160");
  const clipped = chart.geometry.points.filter((point) => point.clipped);
  assert.equal(clipped.length, 1);
  assert.deepEqual([clipped[0].clipped, clipped[0].value, clipped[0].out], ["top", 12.2, 1]);
  assert.match(chart.svg, /<path class="lab-mdr-clip is-out" data-pt="\d+" d="M[\d.]+ 16l6 10h-12z"\/>/, "an arrow at the top edge");
  assert.match(chart.svg, /lab-mdr-label is-clip"[^>]*>12\.20 · ID 302</, "the arrow carries the real value");
  const ticks = [...chart.svg.matchAll(/<text class="lab-tick" x="[\d.]+" y="[\d.]+" text-anchor="end">([^<]+)<\/text>/g)].map((match) => Number(match[1]));
  assert.ok(ticks.length > 1 && Math.max(...ticks) < 9, "the axis covers the day averages (8.4 with the outlier), not the outlier (12.2)");
  // ยังไม่มีแถบและมีวันเดียว: ไม่ตัด
  const one = views.trendSvg(model.groupByDate(out.slice(33, 36)), "delta", 900, "F1", null, "5|160");
  assert.equal(one.geometry.points.filter((point) => point.clipped).length, 0);
  // สองวันที่ AVG ใกล้กันมาก: ผลปกติของวันไม่ถูกตัด
  const near = model.normalizeTests([[1, 7.24], [2, 7.16], [3, 7.12], [4, 7.2]].map(([i, mh]) => ({ id: i, machine_id: String(i), test_date: i < 4 ? "2026-11-10" : "2026-11-11", test_time: `1${i}:00`, set_minutes: 30, temperature_c: 155, ml: 1.95, mh })));
  assert.equal(views.trendSvg(model.groupByDate(near), "delta", 600, "F1").geometry.points.filter((point) => point.clipped).length, 0);
});

test("trend chart points: geometry for the tooltip, nearest point within the radius, arrow-key order, tooltip and phone strip text", () => {
  const days = model.groupByDate(dropTests());
  const { geometry } = views.trendSvg(days, "delta", 900, "F1", null, "5|160");
  assert.equal(geometry.points.length, 26 + 7, "every test and every day average");
  const target = geometry.points[3];
  assert.equal(views.nearestTrendPoint(geometry.points, { x: target.x + 1, y: target.y - 1 }), 3);
  assert.equal(views.nearestTrendPoint(geometry.points, { x: -100, y: -100 }), -1, "nothing within the radius");
  assert.equal(views.nearestTrendPoint(null, { x: 0, y: 0 }), -1);
  const order = views.trendPointOrder(geometry.points);
  assert.equal(order.length, geometry.points.length);
  assert.equal(geometry.points[order[0]].kind, "avg", "the first day's average comes first");
  assert.ok(order.every((index, at) => at === 0 || geometry.points[order[at - 1]].day <= geometry.points[index].day), "day by day, oldest first");
  const low = geometry.points.find((point) => point.kind === "test" && point.out < 0);
  assert.match(views.trendTipHtml(low, "delta", "F1"), /<span class="lab-mdr-tip-out">ต่ำกว่าช่วงอ้างอิง<\/span>$/);
  assert.match(views.trendStripHtml(low, "delta", "F1"), /<span class="lab-mdr-tip-out">ต่ำกว่าช่วงอ้างอิง<\/span><\/span>$/);
  const avg = geometry.points.find((point) => point.kind === "avg");
  assert.match(views.trendTipHtml(avg, "delta", "F1"), /^<span class="lab-tip-when">31 ต.ค. 2569<\/span>.*AVG MH−ML<b>6.61 dNm<\/b>.*จำนวน<b>6 ครั้ง<\/b>/);
  assert.match(views.trendStripHtml(avg, "delta", "F1"), /AVG รายวัน/);
  assert.equal(views.trendTipHtml(null, "delta", "F1"), "");
});

test("trend chart: too few test days for trend warnings is said once, for the shown value and condition", () => {
  const days = model.groupByDate(dropTests());
  assert.equal(views.trendFewText(days, "delta", "5|160", 9), "ยังเตือนแนวโน้มไม่ได้: ต้องมีผลอีก 2 วันทดสอบ (มี 7 จาก 9)");
  assert.equal(views.trendFewText(days, "delta", "5|170", 9), "ยังเตือนแนวโน้มไม่ได้: ต้องมีผลอีก 9 วันทดสอบ (มี 0 จาก 9)");
  assert.equal(views.trendFewText(days, "delta", "5|160", 7), "", "enough days: nothing");
  const card = views.trendCard({ formula: "B0005" }, days);
  assert.equal(count(card, /id="mdr-trend-few"/g), 1);
  assert.match(card, /<p class="lab-mdr-trend-few" id="mdr-trend-few"[^>]*hidden><\/p>/, "the page fills it once it knows the minimum from the database");
});

test("trend card: the tooltip sits in the plot wrap, a phone strip above, keys for the reference value and range, a hidden set-reference popup", () => {
  const card = views.trendCard({ formula: "B0005" }, model.groupByDate(dropTests()));
  assert.match(card, /<div class="lab-mdr-strip" id="mdr-trend-strip"><\/div>\s*<div class="lab-plot-wrap">\s*<div class="lab-plot lab-mdr-trend-plot" id="mdr-trend" tabindex="0" role="img"[^>]*><\/div>\s*<div class="lab-tip lab-mdr-tip" id="mdr-trend-tip" hidden><\/div>/);
  assert.match(card, /id="mdr-centre-key" hidden><span class="lab-mdr-k lab-mdr-k-centre"><\/span><span title="[^"]*คิดจากผลทดสอบช่วงอ้างอิง ไม่ใช่สเปก[^"]*">ค่าอ้างอิง \(Reference\)<\/span>/);
  assert.match(card, /id="mdr-band-key" hidden><span class="lab-mdr-k lab-mdr-k-band"><\/span><span title="[^"]*">ช่วงอ้างอิง \(Reference range\)<\/span>/);
  assert.match(card, /<div class="lab-mdr-refset" id="mdr-refset" hidden>\s*<button type="button" class="btn secondary small lab-mdr-refset-btn" id="mdr-refset-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="mdr-refset-pop"[^>]*>ตั้งช่วงอ้างอิง<\/button>\s*<div class="lab-mdr-refpop" id="mdr-refset-pop" role="dialog" aria-labelledby="mdr-refpop-title" data-popup hidden><\/div>/,
    "the popup is a data-popup next to its button (shared closePopup rule)");
  assert.doesNotMatch(card, /ช่วงปกติ/, "the old wording is gone");
});

test("set reference: popup form, reason rules, count of results in the period, history, database errors in Thai", () => {
  const tests = dropTests();
  assert.deepEqual(views.referenceCount(tests, "5|160", "2026-11-20", "2026-12-03"), { n: 15, days: 5 });
  assert.deepEqual(views.referenceCount(tests, "5|160", "2026-12-03", "2026-12-03"), { n: 3, days: 1 });
  assert.equal(views.referenceEnough({ n: 15, days: 5 }), true);
  assert.equal(views.referenceEnough({ n: 12, days: 1 }), false);
  assert.equal(views.referenceCountText({ n: 3, days: 1 }), "ในช่วงนี้มี 3 ผล 1 วันทดสอบ — ยังไม่พอ: ต้องมีอย่างน้อย 10 ผลใน 2 วันทดสอบ");
  assert.equal(views.referenceCountText({ n: 15, days: 5 }), "ในช่วงนี้มี 15 ผล 5 วันทดสอบ");
  const active = { id: 2, formula: "B0005", set_minutes: 5, temperature_c: 160, ref_from: "2026-11-20", ref_to: "2026-12-03", note: "เปลี่ยน <สูตร>", set_by_name: "แล็บ หนึ่ง", set_at: "2026-12-04T03:00:00Z", active: true, ended_at: "", ended_by_name: "", end_note: "" };
  const ended = { ...active, id: 1, ref_from: "2026-10-31", ref_to: "2026-11-01", note: "ช่วงแรก", active: false, ended_at: "2026-12-04T03:00:00Z", ended_by_name: "แล็บ หนึ่ง", end_note: "" };
  const popup = views.referencePopup({ conditionLabel: "5 นาที · 160 °C", count: { n: 15, days: 5 }, active, history: [active, ended] });
  assert.match(popup, /<h3 class="lab-mdr-refpop-title" id="mdr-refpop-title"[^>]*>ตั้งช่วงอ้างอิงใหม่<small>5 นาที · 160 °C<\/small><\/h3>/);
  assert.equal(count(popup, /class="lab-cal" id="mdr-ref-(from|to)-cal" role="dialog"[^>]*data-popup hidden/g), 2, "two app calendars, each a data-popup");
  assert.match(popup, /<label class="lab-mdr-ack-label" for="mdr-ref-note">เหตุผล \(จำเป็น\)<\/label>/);
  assert.match(popup, /<button type="submit" class="btn">บันทึก<\/button><button type="button" class="btn secondary" data-ref-auto[^>]*>กลับไปใช้อัตโนมัติ<\/button><button type="button" class="btn secondary" data-ref-cancel>ยกเลิก<\/button>/);
  assert.match(popup, /<summary>ประวัติการตั้งช่วงอ้างอิง 2 ครั้ง<\/summary>/);
  assert.match(popup, /เปลี่ยน &lt;สูตร&gt;<small>ใช้อยู่<\/small>/, "the reason is escaped");
  assert.match(popup, /ช่วงแรก<small>เลิกใช้ [^<]+ \(ตั้งช่วงใหม่\)<\/small>/);
  assert.match(views.referencePopup({ history: [{ ...ended, end_note: "ผิดพลาด" }] }), /<small>กลับไปใช้อัตโนมัติ โดย แล็บ หนึ่ง [^<]+ · ผิดพลาด<\/small>/);
  const auto = views.referencePopup({ count: { n: 3, days: 1 } });
  assert.doesNotMatch(auto, /data-ref-auto|<details/, "no back-to-automatic button and no history when nothing was set");
  assert.match(auto, /ยังไม่พอ/);
  assert.deepEqual(views.referenceNote("  ab "), { ok: false, message: "พิมพ์เหตุผลอย่างน้อย 3 ตัวอักษร" });
  assert.deepEqual(views.referenceNote(" เปลี่ยนสูตร "), { ok: true, note: "เปลี่ยนสูตร" });
  assert.equal(views.referenceNote("ก".repeat(501)).message, "เหตุผลยาวได้ไม่เกิน 500 ตัวอักษร");
  assert.equal(views.referenceError({ message: "LAB_MDR_REF_TOO_FEW" }), "ช่วงนี้มีผลไม่พอ: ต้องมีอย่างน้อย 10 ผลใน 2 วันทดสอบ");
  assert.match(views.referenceError({ message: "NOT_AUTHORIZED" }), /ดูได้อย่างเดียว/);
  assert.match(views.referenceError({ message: "SANDBOX_MODULE_UNSUPPORTED" }), /โหมดทดสอบ/);
  assert.equal(views.referenceError({ message: "timeout" }), null, "anything else goes to friendlyError");
});

test("set reference: the read answer is checked row by row; the same setting drives the out-of-range count and the table marks", () => {
  const row = { id: "3", formula: "B0005", set_minutes: 5, temperature_c: 160, ref_from: "2026-11-20", ref_to: "2026-12-03", note: "x", set_by_name: null, set_at: "2026-12-04T03:00:00Z", active: true };
  const read = views.referenceFromSummary({ active: [row, { ...row, ref_from: "bad" }, null], history: [] });
  assert.equal(read.active.length, 1);
  assert.deepEqual([read.active[0].id, read.active[0].set_by_name, read.active[0].end_note], [3, "", ""]);
  assert.equal(views.referenceFromSummary([]), null, "not the expected shape = read failed");
  assert.equal(views.referenceFromSummary(null), null);
  const days = model.groupByDate(dropTests());
  assert.equal(views.outOfRangeRuns(days).count, 15, "automatic: every result after the break is below the range");
  assert.equal(views.outOfRangeRuns(days, read.active).count, 11, "set to the later days: the first two days are above it");
  const table = views.resultsTable("F1", days, [], days, read.active);
  assert.equal(count(table, /class="num lab-mdr-out"/g), 11, "the table marks the same 11 results");
  assert.match(table, /title="สูงกว่าช่วงอ้างอิง \(3\.39–5\.59 คิดจากผลทดสอบช่วงอ้างอิง ไม่ใช่สเปก\)"/);
});
