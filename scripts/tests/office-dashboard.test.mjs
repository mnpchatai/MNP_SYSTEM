import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// ตัวช่วยกลางของแดชบอร์ดระบบสำนักงาน (modules/office-dashboard.js): คำนวณช่วงเวลา/เลือก bucket (เวลาไทย, สัปดาห์เริ่มวันจันทร์, ไตรมาส ม.ค./เม.ย./ก.ค./ต.ค.),
// ตรวจช่วงกำหนดเอง, ลิงก์/แถบตัวกรอง, ตัวเลขเงิน, และกราฟ SVG (ไม่มี DOM)
const require = createRequire(import.meta.url);
require("../../modules/date-picker.js"); // ตั้ง globalThis.MNP_DATE_PICKER เอง (ตัวคิดวันกลางของทั้งระบบ)
const OD = require("../../modules/office-dashboard.js");

const params = (query) => new URLSearchParams(query);
const TODAY = "2026-12-03"; // พฤหัสบดี

/* ---------- ช่วงเวลา ---------- */
test("presets map to the right calendar ranges (week starts Monday, quarters Jan/Apr/Jul/Oct)", () => {
  assert.deepEqual(OD.periodOf("day", "2026-12-03"), { from: "2026-12-03", to: "2026-12-03" });
  assert.deepEqual(OD.periodOf("week", "2026-12-03"), { from: "2026-11-30", to: "2026-12-06" }, "Thursday -> Monday..Sunday");
  assert.deepEqual(OD.periodOf("week", "2026-11-30"), { from: "2026-11-30", to: "2026-12-06" }, "Monday itself");
  assert.deepEqual(OD.periodOf("week", "2026-12-06"), { from: "2026-11-30", to: "2026-12-06" }, "Sunday belongs to the week that started Monday");
  assert.deepEqual(OD.periodOf("month", "2026-02-15"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(OD.periodOf("month", "2028-02-10"), { from: "2028-02-01", to: "2028-02-29" }, "leap year");
  assert.deepEqual(OD.periodOf("quarter", "2026-12-03"), { from: "2026-10-01", to: "2026-12-31" });
  assert.deepEqual(OD.periodOf("quarter", "2026-03-31"), { from: "2026-01-01", to: "2026-03-31" });
  assert.deepEqual(OD.periodOf("quarter", "2026-04-01"), { from: "2026-04-01", to: "2026-06-30" });
  assert.deepEqual(OD.periodOf("quarter", "2026-07-15"), { from: "2026-07-01", to: "2026-09-30" });
  assert.deepEqual(OD.periodOf("year", "2026-06-15"), { from: "2026-01-01", to: "2026-12-31" });
  // ขอบปี: 1 ม.ค. ที่เป็นวันอังคาร สัปดาห์เริ่มปีก่อน
  assert.deepEqual(OD.periodOf("week", "2030-01-01"), { from: "2029-12-31", to: "2030-01-06" });
});

test("the chart bucket follows the length of the range (never more than ~45 points, day only up to 45 days)", () => {
  assert.equal(OD.bucketFor("2026-12-03", "2026-12-03"), "day");
  assert.equal(OD.bucketFor("2026-11-30", "2026-12-06"), "day", "week preset -> daily points");
  assert.equal(OD.bucketFor("2026-12-01", "2026-12-31"), "day", "month preset (31 days) -> daily points");
  assert.equal(OD.bucketFor("2026-01-01", "2026-02-14"), "day", "45 days is the last daily range");
  assert.equal(OD.bucketFor("2026-01-01", "2026-02-15"), "week", "46 days -> weekly");
  assert.equal(OD.bucketFor("2026-10-01", "2026-12-31"), "week", "quarter preset -> weekly");
  assert.equal(OD.bucketFor("2026-01-01", "2026-12-31"), "month", "year preset -> monthly");
  assert.equal(OD.bucketFor("2024-01-01", "2026-12-31"), "month", "3 years (1,096 days) -> monthly");
  assert.equal(OD.bucketFor("2023-01-01", "2026-12-31"), "quarter", "4 years -> quarterly");
  assert.equal(OD.bucketFor("2020-01-01", "2026-12-31"), "year", "7 years -> yearly");
  // ไม่เคยเลือกรายวันเกิน 400 วัน (ฐานข้อมูลปฏิเสธ)
  for (const days of [46, 100, 400, 401, 1000, 5480]) {
    const to = globalThis.MNP_DATE_PICKER.shiftDays("2020-01-01", days - 1);
    assert.notEqual(OD.bucketFor("2020-01-01", to), "day", String(days));
  }
});

test("makeRange marks the current period and carries the bucket", () => {
  const month = OD.makeRange("month", TODAY, TODAY);
  assert.deepEqual({ from: month.from, to: month.to, bucket: month.bucket, isCurrent: month.isCurrent }, { from: "2026-12-01", to: "2026-12-31", bucket: "day", isCurrent: true });
  const old = OD.makeRange("month", "2026-03-10", TODAY);
  assert.equal(old.isCurrent, false);
  assert.deepEqual(OD.rpcArgs(OD.makeRange("year", TODAY, TODAY)), { p_from: "2026-01-01", p_to: "2026-12-31", p_bucket: "month" });
});

test("readRange: defaults to the current month, reads preset/at from the URL, and falls back safely on a bad custom range", () => {
  const dflt = OD.readRange(params(""), TODAY);
  assert.equal(dflt.preset, "month");
  assert.equal(dflt.from, "2026-12-01");
  assert.equal(OD.readRange(params("range=week"), TODAY).from, "2026-11-30");
  assert.equal(OD.readRange(params("range=quarter&at=2026-02-10"), TODAY).from, "2026-01-01");
  assert.equal(OD.readRange(params("range=nonsense&at=2026-02-10"), TODAY).preset, "month", "unknown preset");
  assert.equal(OD.readRange(params("range=day&at=2026-02-31"), TODAY).from, TODAY, "a date that does not exist is ignored");
  assert.equal(OD.readRange(params("range=day&at=1980-01-01"), TODAY).from, TODAY, "before 1990 is ignored");
  const custom = OD.readRange(params("range=custom&from=2026-01-15&to=2026-03-20"), TODAY);
  assert.deepEqual({ preset: custom.preset, from: custom.from, to: custom.to, bucket: custom.bucket, notice: custom.notice }, { preset: "custom", from: "2026-01-15", to: "2026-03-20", bucket: "week", notice: "" });
  for (const bad of ["range=custom", "range=custom&from=2026-05-01&to=2026-04-01", "range=custom&from=2026-02-30&to=2026-03-01", "range=custom&from=2026-01-01&to=2101-01-01", "range=custom&from=2000-01-01&to=2026-01-01"]) {
    const range = OD.readRange(params(bad), TODAY);
    assert.equal(range.preset, "month", bad);
    assert.equal(range.notice, OD.INVALID_RANGE_NOTICE, bad);
  }
});

test("validateCustom mirrors the database rules and messages", () => {
  assert.equal(OD.validateCustom("2026-01-01", "2026-12-31"), null);
  assert.equal(OD.MAX_DATE, "2100-01-01", "the database refuses p_to after 2100-01-01");
  assert.equal(OD.validateCustom("2099-12-01", "2100-01-01"), null);
  assert.equal(OD.validateCustom("2099-12-01", "2100-01-02"), "ช่วงวันที่ไม่ถูกต้อง");
  assert.equal(OD.validateCustom("", "2026-12-31"), "กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด");
  assert.equal(OD.validateCustom("2026-12-31", "2026-01-01"), "วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด");
  assert.equal(OD.validateCustom("1989-12-31", "2026-01-01"), "ช่วงวันที่ไม่ถูกต้อง");
  assert.equal(OD.validateCustom("2026-01-01", "2101-01-01"), "ช่วงวันที่ไม่ถูกต้อง");
  assert.equal(OD.validateCustom("2026-02-30", "2026-03-01"), "ช่วงวันที่ไม่ถูกต้อง");
  assert.equal(OD.validateCustom("2010-12-31", "2026-01-01"), "ช่วงวันที่ยาวเกินไป (ดูได้ไม่เกิน 15 ปีต่อครั้ง)", "5,481 days");
  assert.equal(OD.validateCustom("2011-01-01", "2026-01-01"), null, "exactly 5,480 days inclusive");
  assert.equal(OD.validateCustom("1990-01-01", "2004-12-30"), null, "5,478 days");
});

test("rangeQuery omits 'at' for the current period so a saved link follows today; shiftRange moves by one period and stops at the bounds", () => {
  assert.deepEqual(OD.rangeQuery(OD.makeRange("month", TODAY, TODAY), TODAY), { range: "month" });
  assert.deepEqual(OD.rangeQuery(OD.makeRange("month", "2026-03-10", TODAY), TODAY), { range: "month", at: "2026-03-01" });
  assert.deepEqual(OD.rangeQuery(OD.readRange(params("range=custom&from=2026-01-01&to=2026-01-31"), TODAY), TODAY), { range: "custom", from: "2026-01-01", to: "2026-01-31" });
  const month = OD.makeRange("month", TODAY, TODAY);
  assert.equal(OD.shiftRange(month, -1, TODAY).from, "2026-11-01");
  assert.equal(OD.shiftRange(month, 1, TODAY).from, "2027-01-01");
  assert.equal(OD.shiftRange(OD.makeRange("quarter", TODAY, TODAY), -1, TODAY).from, "2026-07-01");
  assert.equal(OD.shiftRange(OD.makeRange("week", TODAY, TODAY), -1, TODAY).from, "2026-11-23");
  assert.equal(OD.shiftRange(OD.makeRange("year", TODAY, TODAY), -1, TODAY).from, "2025-01-01");
  assert.equal(OD.shiftRange(OD.makeRange("year", "1990-06-01", TODAY), -1, TODAY), null, "cannot go before 1990");
  assert.equal(OD.shiftRange(OD.makeRange("year", "2100-06-01", TODAY), 1, TODAY), null, "cannot go past 2100");
  const custom = OD.readRange(params("range=custom&from=2026-01-01&to=2026-01-10"), TODAY);
  assert.deepEqual([OD.shiftRange(custom, 1, TODAY).from, OD.shiftRange(custom, 1, TODAY).to], ["2026-01-11", "2026-01-20"], "custom steps by its own length");
});

test("labels use Buddhist-era dates dd/mm/yyyy and Thai names", () => {
  assert.equal(OD.formatDate("2026-12-03"), "03/12/2569");
  assert.equal(OD.rangeLabel(OD.makeRange("day", TODAY, TODAY)), "วันที่ 03/12/2569");
  assert.equal(OD.rangeLabel(OD.makeRange("week", TODAY, TODAY)), "สัปดาห์ 30/11/2569 – 06/12/2569");
  assert.equal(OD.rangeLabel(OD.makeRange("quarter", TODAY, TODAY)), "ไตรมาส 4 ปี 2569");
  assert.equal(OD.rangeLabel(OD.makeRange("year", TODAY, TODAY)), "ปี 2569");
  assert.match(OD.rangeLabel(OD.makeRange("month", TODAY, TODAY)), /ธันวาคม/);
  assert.equal(OD.bucketLabel("2026-12-03", "day"), "3/12");
  assert.equal(OD.bucketLabel("2026-10-01", "quarter"), "ไตร.4/69");
  assert.equal(OD.bucketLabel("2026-01-01", "year"), "2569");
});

/* ---------- ตัวเลข ---------- */
test("numbers: counts, baht with two decimals, percentages", () => {
  assert.equal(OD.formatCount(1234), "1,234");
  assert.equal(OD.formatCount(null), "—");
  assert.equal(OD.formatBaht(1234.5), "฿1,234.50");
  assert.equal(OD.formatBaht(0), "฿0.00");
  assert.equal(OD.formatBaht(undefined), "—");
  assert.equal(OD.formatBahtAxis(12500), "12,500");
  assert.equal(OD.formatPercent(1, 3), "33%");
  assert.equal(OD.formatPercent(1, 0), "—");
});

/* ---------- แถบตัวกรอง ---------- */
const hrefOf = (query) => `#/x?${new URLSearchParams(query).toString()}`;
test("filter bar: five presets + custom, arrows, 'current period' link, and the custom form only in custom mode", () => {
  const month = OD.readRange(params("range=month&at=2026-03-05"), TODAY);
  const html = OD.filterBar({ range: month, today: TODAY, hrefOf });
  for (const label of ["วัน", "สัปดาห์", "เดือน", "ไตรมาส", "ปี", "กำหนดเอง"]) assert.ok(html.includes(`>${label}</a>`), label);
  assert.ok(html.includes('aria-current="true"'), "the active preset is marked");
  assert.ok(html.includes("◀") && html.includes("▶"));
  assert.ok(html.includes("ช่วงปัจจุบัน"), "an old period offers a way back");
  assert.ok(!html.includes("od-custom-form"));
  assert.ok(html.includes("range=month&amp;at=2026-02-01"), "previous month link");
  const current = OD.filterBar({ range: OD.readRange(params(""), TODAY), today: TODAY, hrefOf });
  assert.ok(!current.includes("ช่วงปัจจุบัน"), "already current");
  assert.ok(current.includes('class="od-step is-disabled"'), "cannot step into the future");
  const custom = OD.filterBar({ range: OD.readRange(params("range=custom&from=2026-01-01&to=2026-02-01"), TODAY), today: TODAY, hrefOf });
  assert.ok(custom.includes('id="od-custom-form"'));
  assert.ok(custom.includes('value="2026-01-01"'));
  const bad = OD.filterBar({ range: OD.readRange(params("range=custom&from=2026-05-01&to=2026-04-01"), TODAY), today: TODAY, hrefOf });
  assert.ok(bad.includes(OD.INVALID_RANGE_NOTICE));
});

test("switching preset from the current period goes to today's period of the new preset; from an old period keeps its first day", () => {
  const now = OD.filterBar({ range: OD.readRange(params("range=week"), TODAY), today: TODAY, hrefOf });
  assert.ok(now.includes("href=\"#/x?range=month\""), "current -> no 'at'");
  const old = OD.filterBar({ range: OD.readRange(params("range=week&at=2026-03-04"), TODAY), today: TODAY, hrefOf });
  assert.ok(old.includes("href=\"#/x?range=month&amp;at=2026-03-01\""), "old week (Mon 2 Mar) -> March");
});

/* ---------- กราฟ ---------- */
test("charts are SVG strings with an accessible label, a legend, and escaped text", () => {
  const points = [{ label: "1/12", title: "01/12/2569", values: { a: 2, b: 1 } }, { label: "2/12", title: "02/12/2569", values: { a: 0, b: 3 } }];
  const line = OD.lineChart({ width: 400, points, series: [{ key: "a", label: "ใบเข้า" }, { key: "b", label: "จบงาน <x>" }], label: "กราฟทดสอบ" });
  assert.match(line, /<svg class="od-svg" width="400" height="220" viewBox="0 0 400 220" role="img" aria-label="กราฟทดสอบ"/);
  assert.equal((line.match(/<polyline/g) ?? []).length, 2);
  assert.ok(line.includes("จบงาน &lt;x&gt;"));
  assert.ok(!line.includes("<x>"));
  const bars = OD.stackedBarChart({ width: 400, points, series: [{ key: "a", label: "A" }, { key: "b", label: "B" }], label: "แท่ง" });
  assert.equal((bars.match(/class="od-bar-seg/g) ?? []).length, 3, "zero values draw no segment");
  assert.ok(bars.includes("฿"), "tooltips show baht");
  const empty = OD.lineChart({ points: [], series: [{ key: "a", label: "A" }], label: "ว่าง" });
  assert.ok(empty.includes("<svg"), "an empty series still draws the frame without throwing");
  const ranked = OD.rankedBars({ rows: [{ label: "A", value: 4, text: "4 ใบ" }, { label: "B", value: 2, text: "2 ใบ", href: "#/b" }] });
  assert.ok(ranked.includes('width="100"'), "the longest bar is full width");
  assert.ok(ranked.includes('width="50"'));
  assert.ok(ranked.includes('<a href="#/b">B</a>'));
  assert.ok(OD.rankedBars({ rows: [] }).includes("ไม่มีข้อมูลในช่วงนี้"));
});

test("niceScale gives whole-number ticks for counts and a top above the maximum", () => {
  assert.deepEqual(OD.niceScale(0, true).ticks, [0, 1, 2, 3, 4]);
  const scale = OD.niceScale(7, true);
  assert.ok(scale.top >= 7);
  assert.ok(scale.ticks.every(Number.isInteger));
  assert.ok(OD.niceScale(12345.5, false).top >= 12345.5);
});

test("seriesPoints maps database series rows to chart points; chartWidth stays between 280 and 880", () => {
  const points = OD.seriesPoints([{ bucket_start: "2026-12-01", bucket_end: "2026-12-01", created: 2, junk: 9 }], "day", ["created"]);
  assert.deepEqual(points, [{ label: "1/12", title: "01/12/2569", values: { created: 2 } }]);
  assert.deepEqual(OD.seriesPoints(null, "day", ["created"]), []);
  assert.equal(OD.chartWidth(360), 304);
  assert.equal(OD.chartWidth(100), 280);
  assert.equal(OD.chartWidth(5000), 880);
});

test("stat cards and tables escape user text and skip empty tables", () => {
  const html = OD.statCards([{ label: "<b>", value: "1", note: "n", tone: "bad" }]);
  assert.ok(html.includes("&lt;b&gt;") && html.includes("is-bad"));
  assert.equal(OD.dataTable({ summary: "s", columns: [{ label: "a" }], rows: [] }), "");
  assert.ok(OD.dataTable({ summary: "s", columns: [{ label: "a" }, { label: "b", align: "right" }], rows: [["x", "1"]] }).includes('<th scope="row">x</th><td class="od-num">1</td>'));
});

/* ---------- ฟอร์มกำหนดเอง ---------- */
test("bindCustomForm validates the two dates, shows the database-style message, and only navigates when valid", () => {
  const listeners = {};
  const inputs = { from: { value: "" }, to: { value: "" } };
  const message = { textContent: "", hidden: true };
  const form = {
    addEventListener(type, handler) { listeners[type] = handler; },
    querySelectorAll: () => [], // ตัวเลือกวันที่ไทยจริง (MNP_DATE_PICKER.enhance) ต้องใช้ DOM · ที่นี่ตรวจเฉพาะการตรวจช่วงและการไปหน้า
    querySelector: (selector) => (selector === "#od-custom-message" ? message : inputs[/name="(\w+)"/.exec(selector)?.[1]] ?? null),
  };
  const went = [];
  OD.bindCustomForm({ querySelector: (selector) => (selector === "#od-custom-form" ? form : null) }, { hrefOf, go: (href) => went.push(href) });
  const submit = () => listeners.submit({ preventDefault() {} });
  submit();
  assert.equal(message.textContent, "กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด");
  assert.equal(message.hidden, false);
  inputs.from.value = "2026-05-01"; inputs.to.value = "2026-04-01";
  submit();
  assert.equal(message.textContent, "วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด");
  assert.deepEqual(went, []);
  inputs.from.value = "2026-04-01"; inputs.to.value = "2026-05-01";
  submit();
  assert.equal(message.hidden, true);
  assert.deepEqual(went, ["#/x?range=custom&from=2026-04-01&to=2026-05-01"]);
  OD.bindCustomForm({ querySelector: () => null }, { hrefOf, go() {} }); // ไม่มีฟอร์ม = ไม่ทำอะไร ไม่ error
});

/* ---------- หน้าตาแดชบอร์ด (การ์ดมีสีสัน) ---------- */
const noBadNumber = (html) => assert.doesNotMatch(html, /NaN|Infinity|undefined|null/);
const pts = (rows) => rows.map(([a, b], i) => ({ label: `${i + 1}/12`, title: `0${i + 1}/12/2569`, values: { a, b } }));

test("smoothPath: passes every point, never overshoots the data range (monotone), and handles 0/1/2 points", () => {
  assert.equal(OD.smoothPath([]), "");
  assert.equal(OD.smoothPath([[5, 7]]), "M5,7");
  assert.match(OD.smoothPath([[0, 10], [10, 0]]), /^M0,10C[\d.,-]+,10,0$/);
  // ข้อมูลขึ้นแล้วคงที่แล้วลง: ทุกจุดควบคุมของเส้นต้องอยู่ในช่วง y ของข้อมูล (ไม่ทะลุเส้นฐาน/เพดาน)
  const coords = [[0, 100], [20, 20], [40, 20], [60, 100], [80, 100]];
  const path = OD.smoothPath(coords);
  const ys = [...path.matchAll(/C([\d.-]+),([\d.-]+),([\d.-]+),([\d.-]+),/g)].flatMap((m) => [Number(m[2]), Number(m[4])]);
  assert.ok(ys.length === 8 && ys.every((y) => y >= 20 - 1e-6 && y <= 100 + 1e-6), `control points stay inside [20,100]: ${ys}`);
  noBadNumber(path);
});

test("curveChart: smooth lines + gradient areas, hover columns with tooltip text, a highlighted peak, escaped labels, and no NaN for odd data", () => {
  const html = OD.curveChart({ width: 520, points: pts([[2, 1], [5, 3], [0, 4]]), series: [{ key: "a", label: "ใบเข้า <x>" }, { key: "b", label: "จบงาน" }], label: "กราฟ", uid: "t1" });
  assert.equal((html.match(/<path class="od-curve-line/g) ?? []).length, 2);
  assert.equal((html.match(/<path class="od-area/g) ?? []).length, 2);
  assert.ok(html.includes('id="t1-g1"') && html.includes('fill="url(#t1-g1)"') && html.includes('id="t1-g2"'));
  assert.equal((html.match(/class="od-col"/g) ?? []).length, 3);
  assert.ok(html.includes('data-tip="02/12/2569 · ใบเข้า &lt;x&gt; 5 · จบงาน 3"'));
  assert.ok(html.includes("<title>02/12/2569"), "keeps the browser tooltip too");
  assert.equal((html.match(/class="od-peak /g) ?? []).length, 1, "one peak mark for series 1");
  assert.ok(html.includes('cx="') && html.includes("ใบเข้า &lt;x&gt;") && !html.includes("<x>"));
  noBadNumber(html);
  for (const odd of [[], [[0, 0]], [[0, 0], [0, 0], [0, 0]], [[7, 1]], [[1, 0], [2, 0]]]) {
    const out = OD.curveChart({ points: pts(odd), series: [{ key: "a", label: "A" }, { key: "b", label: "B" }], label: "ว่าง" });
    assert.ok(out.includes("<svg"), "frame is drawn");
    noBadNumber(out);
  }
  const money = OD.curveChart({ points: pts([[1500.5, 20], [30, 0]]), series: [{ key: "a", label: "A" }, { key: "b", label: "B" }], integer: false, formatY: OD.formatBahtAxis, label: "เงิน" });
  assert.ok(money.includes("1,500") || money.includes("2,000"), "baht axis labels");
  noBadNumber(money);
});

test("mergeTop keeps the top two and folds the rest into 'อื่นๆ' when there are more than three categories; zeros are dropped", () => {
  const rows = [{ label: "a", value: 1 }, { label: "b", value: 5 }, { label: "c", value: 0 }, { label: "d", value: 3 }, { label: "e", value: 2 }];
  const merged = OD.mergeTop(rows);
  assert.deepEqual(merged.map((row) => [row.label, row.value]), [["b", 5], ["d", 3], ["อื่นๆ", 3]]);
  assert.deepEqual(merged[2].merged, ["e", "a"]);
  assert.equal(OD.mergeTop(rows.slice(0, 3)).length, 2, "exactly the non-zero ones when three or fewer");
  assert.deepEqual(OD.mergeTop(null), []);
});

test("donut: segments sum to 100, three big percentages with colour dots, merged tooltip names, escaped text, empty = message", () => {
  const html = OD.donut({ rows: [{ label: "ก <b>", value: 6 }, { label: "ข", value: 3 }, { label: "ค", value: 1 }, { label: "ง", value: 1 }], centerLabel: "ใบทั้งหมด", label: "สัดส่วน", unit: "ใบ" });
  const dashes = [...html.matchAll(/stroke-dasharray="([\d.]+) ([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.equal(dashes.length, 3);
  assert.ok(Math.abs(dashes.reduce((a, b) => a + b, 0) - 100) < 0.01, "arcs add up to the full circle");
  assert.equal((html.match(/<strong class="od-pct">/g) ?? []).length, 3);
  assert.ok(html.includes('<strong class="od-pct">55%</strong>') && html.includes('<strong class="od-pct">27%</strong>') && html.includes('<strong class="od-pct">18%</strong>'));
  assert.equal((html.match(/class="od-sw od-p\d"/g) ?? []).length, 3);
  assert.ok(html.includes("อื่นๆ (ค, ง) · 2 ใบ (18%)"), "the merged slice names what it holds");
  assert.ok(html.includes("ก &lt;b&gt;") && !html.includes("<b>"));
  assert.ok(html.includes(">11<") && html.includes("ใบทั้งหมด"), "total in the middle");
  assert.ok(OD.donut({ rows: [{ label: "x", value: 0 }] }).includes("ไม่มีข้อมูลในช่วงนี้"));
  assert.ok(OD.donut({ rows: [], emptyText: "ไม่มี" }).includes("ไม่มี"));
  assert.ok(OD.donut({ rows: [{ label: "เดี่ยว", value: 4 }] }).includes('stroke-dasharray="100.000 0.000"'), "a single category is a full ring");
  assert.ok(OD.donut({ rows: [{ label: "a", value: 1 }, { label: "b", value: 999 }] }).includes('<strong class="od-pct">&lt;1%</strong>'), "a tiny share shows <1% instead of 0%");
  noBadNumber(html);
});

test("miniChart draws bars / spark / wave, tolerates empty and all-zero series, and downsamples long series", () => {
  for (const type of ["bars", "spark", "wave"]) {
    for (const values of [[], [0, 0, 0], [3], [1, 4, 2, 8, 5], Array.from({ length: 90 }, (_, i) => i % 7)]) {
      const html = OD.miniChart({ type, values, uid: "m" });
      assert.ok(html.startsWith("<svg") && html.includes('aria-hidden="true"'));
      noBadNumber(html);
    }
  }
  assert.equal((OD.miniChart({ type: "bars", values: Array.from({ length: 60 }, () => 1) }).match(/<rect/g) ?? []).length, 14, "long series are folded into 14 bars");
  assert.ok(OD.miniChart({ type: "wave", values: [1, 2, 3] }).includes("linearGradient"));
});

test("gradientCards / panel / heroCard / timelineList / statTable escape user text and keep their structure", () => {
  const cards = OD.gradientCards([{ label: "<i>", value: "9", note: "n&", tone: "pink", icon: "clock", chart: { type: "bars", values: [1, 2] } }, { label: "ข", value: "0 วัน", tone: "bogus", textValue: true }]);
  assert.ok(cards.includes("&lt;i&gt;") && cards.includes("n&amp;") && !cards.includes("<i>"));
  assert.ok(cards.includes("od-gcard is-pink") && cards.includes("od-gcard is-sky"), "unknown tone falls back");
  assert.ok(cards.includes("is-text"));
  const hero = OD.heroCard({ filter: "<div id=f></div>", figures: [{ label: "<a>", value: "1", note: "x" }], chart: "<p id=c></p>", subs: [{ icon: "coin", tone: "amber", label: "L&", value: "V" }] });
  assert.ok(hero.includes("&lt;a&gt;") && hero.includes('<div id=f></div>') && hero.includes('<p id=c></p>') && hero.includes("od-sub-icon is-amber") && hero.includes("L&amp;"));
  const timeline = OD.timelineList({ rows: [{ label: "แผนก <z>", sub: "(Z)", value: 4, text: "4 ใบ", icon: "users" }, { label: "B", value: 2, text: "2 ใบ", href: "#/b" }] });
  assert.ok(timeline.includes("แผนก &lt;z&gt;") && timeline.includes('style="width:100%"') && timeline.includes('style="width:50%"') && timeline.includes('<a href="#/b">B</a>'));
  assert.ok(timeline.includes("od-tl-dot is-c1") && timeline.includes("od-tl-dot is-c2"));
  assert.ok(OD.timelineList({ rows: [] }).includes("ไม่มีข้อมูลในช่วงนี้"));
  const table = OD.statTable({ columns: [{ label: "ก" }, { label: "ข", align: "right" }], rows: [["<b>", { html: OD.pill("ดี <x>", "good") }], ["c", "9"]] });
  assert.ok(table.includes("&lt;b&gt;") && table.includes('<span class="od-pill is-good">ดี &lt;x&gt;</span>') && table.includes('data-label="ข"'));
  assert.equal(OD.pill("a", "nonsense"), '<span class="od-pill is-muted">a</span>');
  assert.ok(OD.statTable({ columns: [], rows: [] }).includes("ไม่มีข้อมูลในช่วงนี้"));
  assert.ok(OD.icon("clock").includes("<svg") && OD.icon("no-such").includes("<circle"));
});

test("filter bar: embedded = a plain <div> that closes properly (for the hero card); default stays a card", () => {
  const range = OD.readRange(params("range=month&at=2026-03-05"), TODAY);
  const embedded = OD.filterBar({ range, today: TODAY, hrefOf, embedded: true });
  assert.ok(embedded.startsWith('<div class="od-filter is-embedded"') && embedded.trimEnd().endsWith("</div>") && !embedded.includes("<section"));
  const card = OD.filterBar({ range, today: TODAY, hrefOf });
  assert.ok(card.startsWith('<section class="card od-filter"') && card.trimEnd().endsWith("</section>"));
});

test("heroChartWidth: wide screens leave room for the big numbers, narrow screens use the full card, always within bounds", () => {
  assert.equal(OD.heroChartWidth(1280), 363, "1,280px screen: 980px of content (230px menu) -> two thirds of it minus the big numbers");
  assert.ok(OD.heroChartWidth(1920) > OD.heroChartWidth(1280), "a wider screen gives the chart more room");
  assert.equal(OD.heroChartWidth(390), 328, "phone: full card width");
  assert.equal(OD.heroChartWidth(200), 280, "never below 280");
  assert.ok(OD.heroChartWidth(1000) <= 760);
  assert.ok(Number.isFinite(OD.heroChartWidth(undefined)));
});

test("bindCharts: a tooltip appears with the column text, binds once, hides on leave, and does nothing without charts", () => {
  OD.bindCharts({ querySelectorAll: () => [] }); // ไม่มีกราฟ = ไม่ error
  OD.bindCharts(null);
  const listeners = {};
  const classes = new Set();
  const column = {
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
    getAttribute: (name) => (name === "data-tip" ? "02/12/2569 · ใบเข้า 5" : null),
    getBoundingClientRect: () => ({ left: 100, top: 40, width: 20, height: 100 }),
  };
  const tip = { hidden: true, textContent: "", style: {}, offsetWidth: 80, offsetHeight: 30, className: "", setAttribute() {} };
  const chart = {
    dataset: {}, ownerDocument: { createElement: () => tip },
    appendChild() {}, contains: () => true,
    addEventListener: (type, handler) => { listeners[type] = handler; },
    getBoundingClientRect: () => ({ left: 50, top: 10, width: 400, height: 240 }),
    querySelectorAll: () => (classes.has("is-on") ? [column] : []),
  };
  const scope = { querySelectorAll: (selector) => (selector === ".od-chart" ? [chart] : []), defaultView: null };
  OD.bindCharts(scope);
  OD.bindCharts(scope); // เรียกซ้ำ = ผูกครั้งเดียว
  assert.equal(chart.dataset.odBound, "1");
  listeners.pointermove({ target: { closest: () => column } });
  assert.equal(tip.hidden, false);
  assert.equal(tip.textContent, "02/12/2569 · ใบเข้า 5");
  assert.equal(tip.style.left, "60px", "centered over the column, clamped inside the chart");
  listeners.pointermove({ target: { closest: () => null } });
  assert.equal(tip.hidden, true, "pointing at empty space hides it");
  listeners.pointerdown({ target: { closest: () => column } });
  assert.equal(tip.hidden, false, "a tap shows it too");
  listeners.pointerleave({ pointerType: "mouse" });
  assert.equal(tip.hidden, true);
});

test("sharesOf: integer percentages always add up to exactly 100 (largest remainder); donut legend uses them", () => {
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  assert.deepEqual(OD.sharesOf([1, 1, 1]), [34, 33, 33]);
  assert.equal(sum(OD.sharesOf([1, 1, 1])), 100);
  assert.equal(sum(OD.sharesOf([6, 3, 2])), 100);
  assert.equal(sum(OD.sharesOf([5, 5, 5, 5, 5, 5, 5])), 100);
  assert.equal(sum(OD.sharesOf([1, 2, 4, 9, 33])), 100);
  assert.deepEqual(OD.sharesOf([0, 0]), [0, 0]);
  assert.deepEqual(OD.sharesOf([0, 4]), [0, 100], "a zero value never takes a leftover point");
  assert.deepEqual(OD.sharesOf([]), []);
  const html = OD.donut({ rows: [{ label: "a", value: 1 }, { label: "b", value: 1 }, { label: "c", value: 1 }] });
  const shown = [...html.matchAll(/<strong class="od-pct">(\d+)%<\/strong>/g)].map((m) => Number(m[1]));
  assert.equal(sum(shown), 100, "legend adds up to 100");
});

test("gradientCards: a chart caption says which trend the little chart shows; statTable is wrapped for the scroll hint", () => {
  const cards = OD.gradientCards([{ label: "ก", value: "1", tone: "sky", chart: { type: "bars", values: [1, 2] }, chartNote: "แนวโน้ม <x>" }, { label: "ข", value: "2", tone: "pink", chart: { type: "bars", values: [1] } }]);
  assert.ok(cards.includes('<span class="od-mini-cap">แนวโน้ม &lt;x&gt;</span>'));
  assert.equal((cards.match(/od-mini-cap/g) ?? []).length, 1, "no caption when none is given");
  assert.ok(OD.statTable({ columns: [{ label: "ก" }], rows: [["x"]] }).startsWith('<div class="od-stat-wrap"><div class="table-wrap od-stat-table">'));
});
