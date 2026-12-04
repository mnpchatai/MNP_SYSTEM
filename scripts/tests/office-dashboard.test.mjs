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
test("filter bar: five presets + custom, arrows, a calendar button + empty popover, 'current period' link, and no separate date form any more", () => {
  const month = OD.readRange(params("range=month&at=2026-03-05"), TODAY);
  const html = OD.filterBar({ range: month, today: TODAY, hrefOf });
  for (const label of ["วัน", "สัปดาห์", "เดือน", "ไตรมาส", "ปี", "กำหนดเอง"]) assert.ok(html.includes(`>${label}</a>`), label);
  assert.ok(html.includes('aria-current="true"'), "the active preset is marked");
  assert.ok(html.includes("◀") && html.includes("▶"));
  assert.ok(html.includes("ช่วงปัจจุบัน"), "an old period offers a way back");
  assert.ok(!html.includes("od-custom-form"));
  assert.ok(html.includes('class="od-range-btn"') && html.includes('aria-haspopup="dialog"') && html.includes('aria-expanded="false"'), "the range label is a button that opens the calendar");
  assert.ok(html.includes('<div class="od-pop" id="od-pop" role="dialog"') && html.includes("hidden></div>"), "popover container starts hidden and empty (drawn by bindRangePicker)");
  assert.ok(html.includes(">มีนาคม 2569<"), "short label = month name");
  assert.ok(html.includes('<p class="od-bucket-note muted small">กราฟแสดงรายวัน · เวลาตามเขตเวลาไทย</p>'), "the chart-unit note stays in the filter bar as before");
  assert.ok(html.includes("range=month&amp;at=2026-02-01"), "previous month link");
  const current = OD.filterBar({ range: OD.readRange(params(""), TODAY), today: TODAY, hrefOf });
  assert.ok(!current.includes("ช่วงปัจจุบัน"), "already current");
  assert.ok(current.includes('class="od-step is-disabled"'), "cannot step into the future");
  const custom = OD.filterBar({ range: OD.readRange(params("range=custom&from=2026-01-01&to=2026-02-01"), TODAY), today: TODAY, hrefOf });
  assert.ok(!custom.includes("od-custom-form") && custom.includes("01/01/2569 – 01/02/2569"), "custom range is shown as dd/mm/yyyy – dd/mm/yyyy on the calendar button");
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

/* ---------- ปฏิทินเลือกช่วงเวลา (popover) ---------- */
test("shortLabel: the calendar-button label drops the mode name (already in the tab) and uses dd/mm/yyyy (Buddhist era)", () => {
  assert.equal(OD.shortLabel(OD.makeRange("day", TODAY, TODAY)), "03/12/2569");
  assert.equal(OD.shortLabel(OD.makeRange("week", TODAY, TODAY)), "30/11 – 06/12/2569");
  assert.equal(OD.shortLabel(OD.makeRange("week", "2026-12-30", TODAY)), "28/12/2569 – 03/01/2570", "a week crossing the new year shows both years");
  assert.equal(OD.shortLabel(OD.makeRange("month", TODAY, TODAY)), "ธันวาคม 2569");
  assert.equal(OD.shortLabel(OD.makeRange("quarter", TODAY, TODAY)), "ไตรมาส 4 ปี 2569");
  assert.equal(OD.shortLabel(OD.makeRange("year", TODAY, TODAY)), "ปี 2569");
  assert.equal(OD.shortLabel(OD.readRange(params("range=custom&from=2026-01-15&to=2026-03-20"), TODAY)), "15/01/2569 – 20/03/2569");
});

test("pickRange: a clicked day gives the whole week (Mon-Sun) / month / quarter / year, the same range the tab links produce; future periods are refused", () => {
  const same = (preset, iso) => {
    const picked = OD.pickRange(preset, iso, TODAY);
    const viaTab = OD.makeRange(preset, iso, TODAY);
    assert.deepEqual(picked, viaTab, `${preset} ${iso}`);
    return picked;
  };
  assert.deepEqual([same("day", "2026-12-01").from, same("day", "2026-12-01").to], ["2026-12-01", "2026-12-01"]);
  assert.deepEqual([same("week", "2026-11-26").from, same("week", "2026-11-26").to], ["2026-11-23", "2026-11-29"], "Thursday click -> Monday..Sunday");
  assert.deepEqual([same("week", "2026-11-29").from, same("week", "2026-11-29").to], ["2026-11-23", "2026-11-29"], "Sunday click belongs to the week that started Monday");
  assert.deepEqual([same("week", "2026-12-06").from, same("week", "2026-12-06").to], ["2026-11-30", "2026-12-06"], "the current week can be picked on its days after today");
  assert.deepEqual([same("month", "2026-02-01").from, same("month", "2026-02-01").to], ["2026-02-01", "2026-02-28"]);
  assert.deepEqual([same("quarter", "2026-07-01").from, same("quarter", "2026-07-01").to], ["2026-07-01", "2026-09-30"]);
  assert.deepEqual([same("year", "2025-01-01").from, same("year", "2025-01-01").to], ["2025-01-01", "2025-12-31"]);
  assert.equal(OD.pickRange("day", "2026-12-04", TODAY), null, "tomorrow");
  assert.equal(OD.pickRange("week", "2026-12-07", TODAY), null, "next week has not started");
  assert.equal(OD.pickRange("month", "2027-01-01", TODAY), null);
  assert.equal(OD.pickRange("quarter", "2027-01-01", TODAY), null);
  assert.equal(OD.pickRange("year", "2027-01-01", TODAY), null);
  assert.equal(OD.pickRange("year", "1989-01-01", TODAY), null, "before 1990 is outside what the database accepts");
  assert.equal(OD.pickRange("custom", "2026-01-01", TODAY), null, "custom is picked as a pair (pickCustom)");
  assert.equal(OD.pickRange("nonsense", "2026-01-01", TODAY), null);
  assert.equal(OD.isSelectable("custom", "2026-12-31", TODAY), true, "a custom range may end in the future, as the old form allowed");
  assert.equal(OD.isSelectable("custom", "2100-01-02", TODAY), false, "but not past what the database accepts");
  assert.equal(OD.isSelectable("week", "2100-01-01", TODAY), false, "the week of 1 Jan 2100 (Mon 28 Dec – Sun 3 Jan) ends after what the database accepts");
});

test("pickCustom: either click order works, the database rules and messages apply, and the bucket follows the length", () => {
  const forward = OD.pickCustom("2026-01-15", "2026-03-20", TODAY);
  const backward = OD.pickCustom("2026-03-20", "2026-01-15", TODAY);
  assert.deepEqual(forward, backward, "clicking the end first gives the same range");
  assert.deepEqual({ preset: forward.range.preset, from: forward.range.from, to: forward.range.to, bucket: forward.range.bucket }, { preset: "custom", from: "2026-01-15", to: "2026-03-20", bucket: "week" });
  assert.deepEqual(OD.rpcArgs(OD.pickCustom("2026-12-01", "2026-12-03", TODAY).range), { p_from: "2026-12-01", p_to: "2026-12-03", p_bucket: "day" });
  assert.equal(OD.pickCustom("2026-05-05", "2026-05-05", TODAY).range.from, "2026-05-05", "one day is a valid range");
  assert.equal(OD.pickCustom("2026-01-01", "", TODAY).error, "กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด");
  assert.equal(OD.pickCustom("", "", TODAY).error, "กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด");
  assert.equal(OD.pickCustom("2010-12-31", "2026-01-01", TODAY).error, "ช่วงวันที่ยาวเกินไป (ดูได้ไม่เกิน 15 ปีต่อครั้ง)");
  assert.equal(OD.pickCustom("2026-03-01", "2026-12-31", TODAY).range.isCurrent, true, "contains today");
});

test("dayGrid: 6 weeks covering the month, Sunday-first for day/custom and Monday-first for the week mode (one row = one database week)", () => {
  const sunday = OD.dayGrid("2026-12-15", 0);
  assert.equal(sunday.length, 6);
  assert.ok(sunday.every((week) => week.length === 7));
  assert.equal(sunday[0][0].iso, "2026-11-29", "1 Dec 2026 is a Tuesday: the grid starts the Sunday before");
  assert.equal(sunday[0][2].iso, "2026-12-01");
  assert.equal(sunday[0][0].inMonth, false);
  assert.equal(sunday[0][2].inMonth, true);
  assert.equal(sunday[5][6].iso, "2027-01-09");
  const monday = OD.dayGrid("2026-12-15", 1);
  assert.equal(monday[0][0].iso, "2026-11-30");
  assert.equal(monday[0][1].iso, "2026-12-01");
  for (const week of monday) {
    assert.deepEqual([OD.periodOf("week", week[0].iso).from, OD.periodOf("week", week[6].iso).to], [week[0].iso, week[6].iso], "every row is exactly one Mon-Sun week");
  }
  assert.equal(OD.dayGrid("2026-02-10", 0)[0][0].iso, "2026-02-01", "a month starting on a Sunday has no leading days in the Sunday-first grid");
});

test("yearWindow: the year table opens with the chosen year in the third row (8 earlier years visible), never before 1990", () => {
  assert.equal(OD.yearWindow(2026), 2018);
  assert.equal(OD.yearWindow(1995), 1990);
  assert.equal(OD.yearWindow(1990), 1990);
  assert.equal(OD.yearWindow(1900), 1990);
});

test("popoverHtml: day mode = month calendar with today marked, the selected day pressed, future days disabled, and Buddhist-era titles", () => {
  const range = OD.makeRange("day", "2026-12-01", TODAY);
  const html = OD.popoverHtml({ preset: "day", today: TODAY, range, view: "2026-12-01", focus: "2026-12-01" });
  assert.ok(html.includes(">ธันวาคม 2569<"), "month title in Thai with Buddhist year");
  assert.equal((html.match(/data-date="/g) ?? []).length, 42);
  assert.match(html, /data-date="2026-12-01" tabindex="0" aria-pressed="true"/);
  assert.match(html, /data-date="2026-12-02" tabindex="-1" aria-pressed="false"/);
  assert.match(html, /is-today" data-date="2026-12-03"/);
  assert.match(html, /data-date="2026-12-04"[^>]*aria-disabled="true" aria-label="วัน[^"]*4 ธันวาคม 2569 \(เลือกไม่ได้\)"/, "tomorrow cannot be picked");
  assert.ok(html.includes('data-nav="-1"') && html.includes('data-nav="1"') && html.includes('data-nav="-12"') && html.includes('data-nav="12"'), "month and year arrows");
  assert.ok(html.includes('data-now="1">วันนี้</button>'));
  assert.ok(!html.includes("กราฟแสดง"), "the bucket note stays in the filter bar, not in the popover");
  assert.ok(html.includes('role="grid"') && html.includes('abbr="พฤหัสบดี"'));
  noBadNumber(html);
});

test("popoverHtml: week mode highlights the whole selected row (Monday first) and labels each day with its week", () => {
  const range = OD.makeRange("week", TODAY, TODAY);
  const html = OD.popoverHtml({ preset: "week", today: TODAY, range, view: "2026-12-01", focus: "2026-11-30" });
  assert.equal((html.match(/class="is-selected-week"/g) ?? []).length, 1);
  assert.match(html, /<tr class="is-selected-week"><td><button[^>]*data-date="2026-11-30"/, "the highlighted row starts on Monday 30 Nov");
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 7, "all seven days of the week are marked");
  assert.ok(html.indexOf('abbr="จันทร์"') < html.indexOf('abbr="อาทิตย์"'), "Monday-first header");
  assert.ok(html.includes("สัปดาห์ 30/11/2569 – 06/12/2569"));
  assert.ok(html.includes('data-now="1">สัปดาห์นี้</button>'));
  assert.match(html, /data-date="2026-12-07"[^>]*aria-disabled="true"/, "next week is refused");
  assert.doesNotMatch(html, /data-date="2026-12-05"[^>]*aria-disabled/, "the rest of the current week can still be picked");
});

test("popoverHtml: month / quarter / year panes show the right cells, mark the selected one, and disable what has not started", () => {
  const month = OD.popoverHtml({ preset: "month", today: TODAY, range: OD.makeRange("month", TODAY, TODAY), view: "2026-01-01", focus: "2026-12-01" });
  assert.ok(month.includes(">ปี 2569<") && month.includes('data-cols="3"'));
  assert.equal((month.match(/data-date="/g) ?? []).length, 12);
  assert.match(month, /data-date="2026-12-01" tabindex="0" aria-pressed="true"[^>]*aria-label="ธันวาคม 2569"/);
  assert.match(month, /data-date="2026-01-01" tabindex="-1" aria-pressed="false" aria-label="มกราคม 2569"/);
  const nextYear = OD.popoverHtml({ preset: "month", today: TODAY, range: OD.makeRange("month", TODAY, TODAY), view: "2027-01-01", focus: "2027-01-01" });
  assert.equal((nextYear.match(/aria-disabled="true"/g) ?? []).length, 12, "every month of next year is in the future");
  const quarter = OD.popoverHtml({ preset: "quarter", today: TODAY, range: OD.makeRange("quarter", TODAY, TODAY), view: "2026-12-01", focus: "2026-10-01" });
  assert.equal((quarter.match(/data-date="/g) ?? []).length, 4);
  assert.ok(quarter.includes("ไตรมาส 1") && quarter.includes("ม.ค.–มี.ค.") && quarter.includes("ต.ค.–ธ.ค."));
  assert.match(quarter, /data-date="2026-10-01" tabindex="0" aria-pressed="true"/);
  const year = OD.popoverHtml({ preset: "year", today: TODAY, range: OD.makeRange("year", TODAY, TODAY), view: "2018-01-01", focus: "2026-01-01" });
  assert.ok(year.includes(">ปี 2561 – 2572<"), "2018-2029 shown in Buddhist years");
  assert.equal((year.match(/data-date="/g) ?? []).length, 12);
  assert.match(year, /data-date="2026-01-01" tabindex="0" aria-pressed="true"/);
  assert.match(year, /data-date="2027-01-01"[^>]*aria-disabled="true"/);
  const early = OD.popoverHtml({ preset: "year", today: TODAY, range: OD.makeRange("year", TODAY, TODAY), view: "1990-01-01", focus: "1990-01-01" });
  assert.ok(early.includes(">ปี 2533 – 2544<") && !early.includes("aria-disabled"), "the first page starts at 1990 and every year in it is allowed");
  noBadNumber(month + quarter + year);
});

test("popoverHtml: custom mode shows the picked range (start/end/between), its length, and enables Apply only when both days are chosen", () => {
  const range = OD.readRange(params("range=custom&from=2026-12-01&to=2026-12-02"), TODAY);
  const both = OD.popoverHtml({ preset: "custom", today: TODAY, range, view: "2026-12-01", focus: "2026-12-10", pick: { from: "2026-12-08", to: "2026-12-02" } });
  assert.match(both, /is-range-start" data-date="2026-12-02"/, "the earlier day is the start even if it was clicked last");
  assert.match(both, /is-range-end" data-date="2026-12-08"/);
  assert.equal((both.match(/is-in-range/g) ?? []).length, 5, "3rd to 7th");
  assert.ok(both.includes("02/12/2569 – 08/12/2569 (7 วัน)"));
  assert.ok(both.includes('data-apply="1">ใช้ช่วงนี้') && !/data-apply="1" disabled/.test(both));
  assert.ok(both.includes('data-cancel="1">ยกเลิก'));
  const onlyStart = OD.popoverHtml({ preset: "custom", today: TODAY, range, view: "2026-12-01", pick: { from: "2026-12-08", to: "" } });
  assert.ok(onlyStart.includes("เริ่ม 08/12/2569 · คลิกวันสิ้นสุด") && /data-apply="1" disabled/.test(onlyStart));
  assert.ok(!onlyStart.includes("is-in-range") && !onlyStart.includes("is-range-start"), "a lone start day is only marked pressed");
  const none = OD.popoverHtml({ preset: "custom", today: TODAY, range, view: "2026-12-01", pick: null });
  assert.ok(none.includes("คลิกวันเริ่มต้น") && /data-apply="1" disabled/.test(none));
  assert.match(none, /data-date="2026-12-31"/);
  assert.doesNotMatch(none, /data-date="2026-12-31"[^>]*aria-disabled/, "future days stay selectable in custom mode");
  const errored = OD.popoverHtml({ preset: "custom", today: TODAY, range, view: "2026-12-01", pick: null, message: "ช่วงวันที่ไม่ถูกต้อง <b>" });
  assert.ok(errored.includes('role="alert">ช่วงวันที่ไม่ถูกต้อง &lt;b&gt;'), "messages are escaped and shown");
  assert.ok(!OD.popoverHtml({ preset: "custom", today: TODAY, range, view: "2026-12-01", pick: null }).includes('data-now="1"'), "no 'now' shortcut for a custom range");
});

/* ---------- ผูกปฏิทิน (DOM จำลองเล็ก ๆ) ---------- */
// DOM จำลอง: ปุ่มป้ายช่วง + popover ที่ innerHTML ถูกวาดแล้ว parse หา button[data-...] อย่างง่าย · ทดสอบเฉพาะการเปิด/ปิด/เลือกแล้วไปหน้า (ตัวฟังอยู่บน popover)
function fakePicker() {
  const buttons = new Map();
  const listeners = {};
  const docListeners = {};
  const attrs = { "aria-expanded": "false" };
  const doc = {
    defaultView: {},
    addEventListener(type, handler) { docListeners[type] = handler; },
    querySelectorAll: () => [pop],
    documentElement: { clientWidth: 1000 },
  };
  const button = {
    listeners: {},
    addEventListener(type, handler) { button.listeners[type] = handler; },
    setAttribute(name, value) { attrs[name] = value; },
    focus() { button.focused = true; },
  };
  const wrap = { contains: () => false };
  const pop = {
    dataset: {},
    hidden: true,
    style: {},
    ownerDocument: doc,
    parentElement: wrap,
    _html: "",
    set innerHTML(value) { pop._html = value; },
    get innerHTML() { return pop._html; },
    addEventListener(type, handler) { listeners[type] = handler; },
    contains: () => true,
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 100, right: 400 }),
  };
  const scope = { querySelector: (selector) => (selector === ".od-range-btn" ? button : selector === ".od-pop" ? pop : null) };
  const press = (dataset) => listeners.click({ target: { closest: () => ({ dataset, getAttribute: (name) => (name === "aria-disabled" ? dataset.disabled ?? null : null) }) } });
  return { scope, button, pop, attrs, listeners, doc, docListeners, press, buttons };
}

test("bindRangePicker: the label button opens/closes the calendar; picking a day goes to that period; the same period only closes; clicking outside or Esc closes", () => {
  const fake = fakePicker();
  const went = [];
  OD.bindRangePicker(fake.scope, { range: OD.makeRange("week", TODAY, TODAY), today: TODAY, hrefOf, go: (href) => went.push(href) });
  assert.equal(fake.pop.hidden, true);
  fake.button.listeners.click();
  assert.equal(fake.pop.hidden, false);
  assert.equal(fake.attrs["aria-expanded"], "true");
  assert.ok(fake.pop.innerHTML.includes("is-selected-week"), "week calendar is drawn on open");
  fake.press({ date: "2026-11-18" });
  assert.deepEqual(went, ["#/x?range=week&at=2026-11-16"], "an old week gets an 'at' in the URL");
  assert.equal(fake.pop.hidden, true);
  assert.equal(fake.attrs["aria-expanded"], "false");
  fake.button.listeners.click();
  fake.press({ date: "2026-12-02" }); // สัปดาห์เดิม
  assert.equal(went.length, 1, "picking the week that is already shown does not navigate");
  assert.equal(fake.pop.hidden, true);
  fake.button.listeners.click();
  fake.press({ date: "2026-12-10", disabled: "true" });
  assert.equal(went.length, 1, "a disabled (future) day does nothing");
  assert.equal(fake.pop.hidden, false, "and keeps the calendar open");
  fake.listeners.keydown({ key: "Escape", preventDefault() {}, stopPropagation() {}, target: { closest: () => null } });
  assert.equal(fake.pop.hidden, true, "Esc closes");
  fake.button.listeners.click();
  fake.pop.__odClose({ restoreFocus: false });
  assert.equal(fake.pop.hidden, true, "the outside-click handler closes through __odClose");
  assert.equal(typeof fake.docListeners.pointerdown, "function", "outside click / focus listeners are installed once on the document");
  OD.bindRangePicker({ querySelector: () => null }, { range: OD.makeRange("week", TODAY, TODAY), today: TODAY, hrefOf, go() {} }); // ไม่มีแถบ = ไม่ทำอะไร ไม่ error
});

test("bindRangePicker: month/year arrows page the calendar (a day calendar by month, the year table by 12 years, never before 1990) and keep it open", () => {
  const fake = fakePicker();
  const day = OD.makeRange("day", TODAY, TODAY);
  OD.bindRangePicker(fake.scope, { range: day, today: TODAY, hrefOf, go() { assert.fail("arrows must not navigate"); } });
  fake.button.listeners.click();
  assert.ok(fake.pop.innerHTML.includes(">ธันวาคม 2569<"));
  fake.press({ nav: "-1" });
  assert.ok(fake.pop.innerHTML.includes(">พฤศจิกายน 2569<"));
  fake.press({ nav: "-12" });
  assert.ok(fake.pop.innerHTML.includes(">พฤศจิกายน 2568<"));
  fake.press({ nav: "12" });
  fake.press({ nav: "1" });
  assert.ok(fake.pop.innerHTML.includes(">ธันวาคม 2569<"));
  assert.equal(fake.pop.hidden, false);
  const fakeYear = fakePicker();
  OD.bindRangePicker(fakeYear.scope, { range: OD.makeRange("year", TODAY, TODAY), today: TODAY, hrefOf, go() { assert.fail("arrows must not navigate"); } });
  fakeYear.button.listeners.click();
  assert.ok(fakeYear.pop.innerHTML.includes(">ปี 2561 – 2572<"), "2026 is visible with the 8 years before it");
  fakeYear.press({ nav: "-12" });
  assert.ok(fakeYear.pop.innerHTML.includes(">ปี 2549 – 2560<"));
  for (let i = 0; i < 5; i += 1) fakeYear.press({ nav: "-12" });
  assert.ok(fakeYear.pop.innerHTML.includes(">ปี 2533 – 2544<"), "the first page starts at 1990 (2533) and stops there");
  fakeYear.press({ nav: "12" });
  assert.ok(fakeYear.pop.innerHTML.includes(">ปี 2545 – 2556<"));
});

test("bindRangePicker: custom range = click start, click end, then Apply; a range that is too long shows the database message and stays open", () => {
  const fake = fakePicker();
  const went = [];
  const range = OD.readRange(params("range=custom&from=2026-01-01&to=2026-01-31"), TODAY);
  OD.bindRangePicker(fake.scope, { range, today: TODAY, hrefOf, go: (href) => went.push(href) });
  fake.button.listeners.click();
  assert.ok(fake.pop.innerHTML.includes("01/01/2569 – 31/01/2569 (31 วัน)"), "starts from the range already in use");
  fake.press({ date: "2026-03-20" }); // เริ่มเลือกใหม่
  assert.ok(fake.pop.innerHTML.includes("เริ่ม 20/03/2569 · คลิกวันสิ้นสุด"));
  fake.press({ date: "2026-02-10" }); // วันจบมาก่อนวันเริ่ม: สลับให้เอง
  assert.ok(fake.pop.innerHTML.includes("10/02/2569 – 20/03/2569"));
  assert.deepEqual(went, [], "nothing happens until Apply");
  fake.press({ apply: "1" });
  assert.deepEqual(went, ["#/x?range=custom&from=2026-02-10&to=2026-03-20"]);
  assert.equal(fake.pop.hidden, true);
  fake.button.listeners.click();
  fake.press({ date: "2000-01-01" });
  fake.press({ date: "2026-12-01" });
  fake.press({ apply: "1" });
  assert.equal(went.length, 1);
  assert.equal(fake.pop.hidden, false, "stays open on an invalid range");
  assert.ok(fake.pop.innerHTML.includes("ช่วงวันที่ยาวเกินไป (ดูได้ไม่เกิน 15 ปีต่อครั้ง)"));
  fake.press({ cancel: "1" });
  assert.equal(fake.pop.hidden, true);
  assert.equal(went.length, 1, "Cancel changes nothing");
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

/* ---------- เปลี่ยนช่วงเวลา/แท็บโดยไม่กระพริบ ---------- */
// element จำลองแบบเล็กที่สุดที่ตัวช่วยใช้ (classList/attribute/textContent/replaceWith/contains/focus)
function fakeEl(name, { attrs = {}, classes = [], text = "" } = {}) {
  const attributes = new Map(Object.entries(attrs));
  const set = new Set(classes);
  return {
    name, textContent: text, replacedWith: null, focused: 0, children: [],
    classList: { toggle(c, on) { if (on) set.add(c); else set.delete(c); }, contains: (c) => set.has(c) },
    getAttribute: (k) => (attributes.has(k) ? attributes.get(k) : null),
    setAttribute: (k, v) => attributes.set(k, String(v)),
    removeAttribute: (k) => attributes.delete(k),
    replaceWith(next) { this.replacedWith = next; },
    contains(node) { return node === this || this.children.includes(node); },
    closest: () => null,
    querySelector(selector) { return this.found?.[selector] ?? null; },
    focus() { this.focused += 1; },
    get id() { return attributes.get("id") ?? ""; },
  };
}

test("createCache keeps a value for the ttl only, can be cleared and drops the oldest beyond its limit", () => {
  let clock = 1000;
  const cache = OD.createCache({ ttlMs: 60000, now: () => clock, limit: 2 });
  assert.equal(cache.get("a"), undefined);
  cache.set("a", { n: 1 });
  clock += 59999;
  assert.deepEqual(cache.get("a"), { n: 1 }, "still fresh just inside the ttl");
  clock += 2;
  assert.equal(cache.get("a"), undefined, "expired");
  assert.equal(cache.size, 0, "an expired entry is removed when read");
  cache.set("a", 1); cache.set("b", 2); cache.set("c", 3);
  assert.equal(cache.get("a"), undefined, "oldest dropped over the limit");
  assert.equal(cache.get("b"), 2);
  assert.equal(cache.get("c"), 3);
  cache.clear();
  assert.equal(cache.get("c"), undefined);
});

test("cacheKey separates every part (account, range, bucket, device) so two ranges never share an entry", () => {
  const a = OD.cacheKey("e1|real", "2026-12-01", "2026-12-31", "day", "");
  assert.notEqual(a, OD.cacheKey("e1|real", "2026-12-01", "2026-12-31", "day", "COM05"));
  assert.notEqual(a, OD.cacheKey("e1|test", "2026-12-01", "2026-12-31", "day", ""));
  assert.notEqual(a, OD.cacheKey("e1|real", "2026-11-01", "2026-11-30", "day", ""));
  assert.equal(a, OD.cacheKey("e1|real", "2026-12-01", "2026-12-31", "day", undefined), "no device = empty part");
});

test("stripLiftedBack removes the back link that sits before the heading (as shell() lifts it) and nothing else", () => {
  const withBack = '<div class="itwo-page"><a class="request-back-link" href="#/x">‹ กลับ</a><h1>หัว</h1><a class="request-back-link" href="#/y">ลิงก์อื่น</a></div>';
  assert.equal(OD.stripLiftedBack(withBack), '<div class="itwo-page"><h1>หัว</h1><a class="request-back-link" href="#/y">ลิงก์อื่น</a></div>');
  const afterHeading = '<div class="itwo-page"><h1>หัว</h1><a class="request-back-link" href="#/y">ลิงก์</a></div>';
  assert.equal(OD.stripLiftedBack(afterHeading), afterHeading, "a link after the heading stays in the content");
  assert.equal(OD.stripLiftedBack("<p>x</p>"), "<p>x</p>");
});

test("swapPage replaces only the module page (once), restores focus by data-od-key, and refuses when nothing can be swapped", () => {
  const prevButton = fakeEl("prev", { attrs: { "data-od-key": "prev" } });
  const newPrev = fakeEl("newPrev");
  const current = fakeEl("current-page");
  current.children = [prevButton];
  const next = fakeEl("next-page");
  next.found = { '[data-od-key="prev"]': newPrev };
  let parsed = "";
  const doc = {
    activeElement: prevButton, body: fakeEl("body"),
    querySelector: (selector) => (selector === ".itwo-page" ? current : null),
    createElement: () => ({ set innerHTML(html) { parsed = html; }, content: { querySelector: (selector) => (selector === ".itwo-page" ? next : null) } }),
  };
  assert.equal(OD.swapPage(doc, ".itwo-page", '<div class="itwo-page"><a class="request-back-link" href="#/x">‹ กลับ</a><h1>หัว</h1></div>'), true);
  assert.equal(current.replacedWith, next, "the old page is replaced by the new one in a single swap");
  assert.equal(parsed, '<div class="itwo-page"><h1>หัว</h1></div>', "the back link that the top bar already has is not drawn again");
  assert.equal(newPrev.focused, 1, "keyboard focus returns to the same control in the new page");

  // ไม่มีกรอบเดิม = ไม่สลับ (ผู้เรียกวาดทั้งหน้า)
  assert.equal(OD.swapPage({ querySelector: () => null }, ".itwo-page", "<div></div>"), false);
  // html ใหม่ไม่มีกรอบหน้า = ไม่แตะของเดิม
  const keep = fakeEl("keep");
  const noPage = { activeElement: null, querySelector: () => keep, createElement: () => ({ set innerHTML(_) {}, content: { querySelector: () => null } }) };
  assert.equal(OD.swapPage(noPage, ".itwo-page", "<p>x</p>"), false);
  assert.equal(keep.replacedWith, null, "the current page is left alone when the new html has no page");
});

test("swapPage restores focus by id for fields and by href for the tab links, and does nothing when focus was outside the page", () => {
  const field = fakeEl("field", { attrs: { id: "od-device-input" } });
  const current = fakeEl("page");
  current.children = [field];
  const next = fakeEl("next");
  const newField = fakeEl("newField");
  next.found = { '[id="od-device-input"]': newField };
  const make = (active) => ({ activeElement: active, body: fakeEl("body"), querySelector: () => current, createElement: () => ({ set innerHTML(_) {}, content: { querySelector: () => next } }) });
  OD.swapPage(make(field), ".itrp-page", "<div class='itrp-page'></div>");
  assert.equal(newField.focused, 1);
  const tab = fakeEl("tab", { attrs: { href: '#/office?module=repair&view=it' } });
  tab.closest = (selector) => (selector === ".view-tabs" ? {} : null);
  current.children = [tab];
  const newTab = fakeEl("newTab");
  next.found = { '.view-tabs [href="#/office?module=repair&view=it"]': newTab };
  OD.swapPage(make(tab), ".itrp-page", "<div class='itrp-page'></div>");
  assert.equal(newTab.focused, 1);
  const outside = fakeEl("outside");
  const untouched = fakeEl("untouched");
  next.found = { '[id="od-device-input"]': untouched };
  OD.swapPage(make(outside), ".itrp-page", "<div class='itrp-page'></div>");
  assert.equal(untouched.focused, 0, "focus that was outside the swapped page is not pulled in");
});

test("markLoading toggles the class and aria-busy on the module page; no page = no-op", () => {
  const page = fakeEl("page");
  const doc = { querySelector: (selector) => (selector === ".itwo-page" ? page : null) };
  assert.equal(OD.markLoading(doc, ".itwo-page", true), true);
  assert.equal(page.classList.contains("is-loading"), true);
  assert.equal(page.getAttribute("aria-busy"), "true");
  OD.markLoading(doc, ".itwo-page", false);
  assert.equal(page.classList.contains("is-loading"), false);
  assert.equal(page.getAttribute("aria-busy"), null);
  assert.equal(OD.markLoading({ querySelector: () => null }, ".itwo-page"), false);
});

test("previewRange updates the mode buttons, the range label and the chart-unit note in place before the data arrives", () => {
  const chips = OD.PRESETS.map((preset, index) => fakeEl(preset.key, { classes: index === 2 ? ["od-chip", "is-active"] : ["od-chip"], attrs: index === 2 ? { "aria-current": "true" } : {} }));
  const label = fakeEl("label", { text: "ธันวาคม 2569" });
  const button = fakeEl("button");
  const note = fakeEl("note");
  const doc = {
    querySelector: (selector) => ({ ".od-filter .od-range-label": label, ".od-filter .od-range-btn": button, ".od-filter .od-bucket-note": note })[selector] ?? null,
    querySelectorAll: (selector) => (selector === ".od-filter .od-presets .od-chip" ? chips : []),
  };
  const week = OD.makeRange("week", "2026-12-03", TODAY);
  assert.equal(OD.previewRange(doc, week), true);
  assert.equal(chips[1].classList.contains("is-active"), true, "week button becomes active");
  assert.equal(chips[1].getAttribute("aria-current"), "true");
  assert.equal(chips[2].classList.contains("is-active"), false, "month button is no longer active");
  assert.equal(chips[2].getAttribute("aria-current"), null);
  assert.equal(label.textContent, OD.shortLabel(week));
  assert.ok(button.getAttribute("aria-label").includes(OD.rangeLabel(week)));
  assert.equal(note.textContent, "กราฟแสดงรายวัน · เวลาตามเขตเวลาไทย");
  assert.equal(OD.previewRange({ querySelector: () => null }, week), false, "no filter bar = no-op");
});

test("the filter bar controls carry data-od-key so keyboard focus can come back after the content is swapped", () => {
  const html = OD.filterBar({ range: OD.readRange(params("range=month&at=2026-03-05"), TODAY), today: TODAY, hrefOf });
  for (const key of ["preset-day", "preset-week", "preset-month", "preset-quarter", "preset-year", "preset-custom", "prev", "next", "range", "now"]) assert.ok(html.includes(`data-od-key="${key}"`), key);
});
