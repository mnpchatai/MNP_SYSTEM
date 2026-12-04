import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

const require = createRequire(import.meta.url);
require("../../modules/date-picker.js"); // ตั้ง globalThis.MNP_DATE_PICKER (คณิตวันที่ที่ปฏิทินใช้ร่วม)
const cal = require("../../modules/lab-calendar.js");

const tests = new Set(["2026-11-01", "2026-11-03", "2026-12-02"]);
const view = { focus: "2026-12-02", selected: "2026-12-02", today: "2026-12-04", first: "2026-11-01", last: "2026-12-02", tests };

test("the grid starts on Monday, always six weeks, Thai weekday headers จ … อา", () => {
  const weeks = cal.matrix("2026-12");
  assert.equal(weeks.length, 6);
  assert.equal(weeks[0][0].iso, "2026-11-30", "1 Dec 2026 is a Tuesday: the grid starts on Monday 30 Nov");
  assert.equal(weeks[0][0].inMonth, false);
  assert.equal(weeks[0][1].iso, "2026-12-01");
  assert.equal(weeks[5][6].iso, "2027-01-10");
  assert.deepEqual(cal.WEEKDAYS, ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"]);
  assert.equal(cal.mondayIndex("2026-12-06"), 6, "Sunday is the last column");
});

test("calendar HTML: month select in Buddhist-era years, ‹ › off past the months with tests, days marked", () => {
  const html = cal.html(view);
  assert.match(html, /<select class="select lab-cal-month" data-native-select aria-label="เดือนและปี"><option value="2026-11">พฤศจิกายน 2569<\/option><option value="2026-12" selected>ธันวาคม 2569<\/option><\/select>/);
  assert.match(html, /data-month-step="1" aria-label="เดือนถัดไป" title="เดือนถัดไป" disabled>/, "December holds the newest test: no next month");
  assert.doesNotMatch(html, /data-month-step="-1"[^>]*disabled/, "November can still be reached");
  assert.match(html, /<th scope="col" abbr="จันทร์">จ<\/th>/);
  assert.match(html, /<table class="lab-cal-grid" role="grid" aria-label="ธันวาคม 2569"/);
  assert.match(html, /class="lab-cal-day is-test" data-date="2026-12-02" tabindex="0" aria-pressed="true" aria-label="วันพุธที่ 2 ธันวาคม 2569 \(มีผลทดสอบ\)" title="มีผลทดสอบ">2</, "selected test day, focusable");
  assert.match(html, /class="lab-cal-day is-today" data-date="2026-12-04" tabindex="-1" aria-pressed="false" aria-current="date" disabled aria-label="[^"]*\(วันนี้, ไม่มีผลทดสอบในช่วงนี้\)"/, "today is outlined, after the newest test: not pickable");
  assert.match(html, /class="lab-cal-day is-outside" data-date="2026-11-30" tabindex="-1" aria-pressed="false" aria-label/, "a day of the month before: dimmed, still pickable inside the test range");
  assert.match(html, /class="lab-cal-day" data-date="2026-12-01" tabindex="-1" aria-pressed="false" aria-label="วันอังคารที่ 1 ธันวาคม 2569">1</, "a day without tests inside the range: plain and pickable");
  assert.equal(cal.monthsBetween("2026-10-30", "2027-01-02").join(), "2026-10,2026-11,2026-12,2027-01", "every month between, even without tests");
});

test("month steps keep the day, stop at the months with tests, and stay inside the test range", () => {
  assert.equal(cal.stepMonth("2026-12-02", -1, "2026-11-01", "2026-12-02"), "2026-11-02");
  assert.equal(cal.stepMonth("2026-11-02", -1, "2026-11-01", "2026-12-02"), null, "no month before the first test month");
  assert.equal(cal.stepMonth("2026-11-20", 1, "2026-11-01", "2026-12-02"), "2026-12-02", "20 Dec is after the newest test: the newest test day");
  assert.equal(cal.stepMonth("2027-01-31", 1, null, null), "2027-02-28", "31 → the last day of a short month");
  assert.equal(cal.toMonth("2026-12-02", "2026-11", "2026-11-01", "2026-12-02"), "2026-11-02", "the month select");
});

test("keyboard: arrows move the day (crossing months), PageUp/PageDown the month, Home/End the Monday-first week", () => {
  const range = ["2026-01-01", "2027-12-31"];
  assert.equal(cal.keyTarget("2026-12-01", "ArrowLeft", ...range), "2026-11-30", "left from the 1st goes to the month before");
  assert.equal(cal.keyTarget("2026-12-31", "ArrowDown", ...range), "2027-01-07");
  assert.equal(cal.keyTarget("2026-12-02", "PageUp", ...range), "2026-11-02");
  assert.equal(cal.keyTarget("2026-12-02", "PageDown", ...range), "2027-01-02");
  assert.equal(cal.keyTarget("2026-12-02", "Home", ...range), "2026-11-30", "Monday");
  assert.equal(cal.keyTarget("2026-12-02", "End", ...range), "2026-12-06", "Sunday");
  assert.equal(cal.keyTarget("2026-12-02", "ArrowRight", "2026-11-01", "2026-12-02"), "2026-12-02", "never past the newest test day");
  assert.equal(cal.keyTarget("2026-12-02", "Tab", ...range), null, "other keys are left alone");
});

test("wheel: one month per gesture, a pause starts the next; swipe left or up = next month", () => {
  let result = cal.wheelStep(null, { deltaY: 4, timeStamp: 1000 });
  assert.equal(result.step, 1, "down = next month");
  for (let time = 1016; time < 2000; time += 16) {
    result = cal.wheelStep(result.gate, { deltaY: 30, timeStamp: time });
    assert.equal(result.step, 0, "a trackpad's long fling stays one month");
  }
  result = cal.wheelStep(result.gate, { deltaY: -3, timeStamp: 2400 });
  assert.equal(result.step, -1, "after a pause, up = the month before");
  assert.equal(cal.wheelStep(null, { deltaY: 0.5, timeStamp: 0 }).step, 0, "noise is ignored");
  assert.equal(cal.wheelStep(null, { deltaX: 20, deltaY: 1, timeStamp: 0 }).step, 1, "sideways: right = next");
  assert.equal(cal.swipeStep(-60, 5), 1, "swipe left = next month");
  assert.equal(cal.swipeStep(60, 5), -1);
  assert.equal(cal.swipeStep(5, -80), 1, "swipe up = next month");
  assert.equal(cal.swipeStep(5, 80), -1);
  assert.equal(cal.swipeStep(10, 12), 0, "a tap is not a swipe");
});

// ปฏิทินที่ต่อกับ DOM จำลอง: ปุ่ม + popup ในกรอบเดียวกัน · popup.querySelector คืนโหนดจำลองต่อ selector
function mount({ value = "2026-12-02" } = {}) {
  const node = (props = {}) => ({ listeners: {}, attributes: {}, hidden: false, innerHTML: "", value: "", focused: 0,
    addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute(name, val) { this.attributes[name] = String(val); }, removeAttribute(name) { delete this.attributes[name]; },
    focus() { this.focused += 1; }, ...props });
  const parts = new Map();
  const popup = node({ hidden: true, querySelector: (selector) => { if (!parts.has(selector)) parts.set(selector, node({ dataset: {}, tabIndex: -1 })); return parts.get(selector); }, querySelectorAll: () => [] });
  const valueText = node();
  const button = node({ querySelector: () => valueText });
  const box = { contains: (target) => target === button || target === popup || target?.inside === true };
  popup.parentElement = box;
  const picks = [];
  const state = { value, first: "2026-11-01", last: "2026-12-02", tests };
  const api = cal.attach({ button, popup, state: () => state, onPick: (iso) => picks.push(iso) });
  return { button, popup, parts, valueText, picks, api, state, box,
    day: (date) => ({ closest: (selector) => (selector === "[data-date]" ? { dataset: { date }, disabled: false } : null) }),
    wheel: (deltaY, timeStamp) => popup.listeners.wheel({ deltaX: 0, deltaY, deltaMode: 0, timeStamp, preventDefault() { this.prevented = true; } }) };
}

test("the calendar opens under its field, the button shows the Thai date, a day pick closes it and reports the day", () => {
  const ui = mount();
  ui.api.paint();
  assert.equal(ui.valueText.textContent, "2 ธ.ค. 2569");
  assert.equal(ui.button.value, "2026-12-02");
  ui.button.listeners.click();
  assert.equal(ui.popup.hidden, false);
  assert.equal(ui.button.attributes["aria-expanded"], "true");
  assert.match(ui.popup.innerHTML, /data-date="2026-12-02" tabindex="0" aria-pressed="true"/);
  ui.popup.listeners.click({ target: ui.day("2026-11-03") });
  assert.deepEqual(ui.picks, ["2026-11-03"]);
  assert.equal(ui.popup.hidden, true);
  assert.equal(ui.button.attributes["aria-expanded"], "false");
  assert.equal(ui.button.focused, 1, "focus goes back to the field");
});

test("wheel and swipe over the days change the month and the heading follows; the page does not scroll", () => {
  const ui = mount();
  ui.button.listeners.click();
  const select = ui.parts.get(".lab-cal-month") ?? ui.popup.querySelector(".lab-cal-month");
  const event = { deltaX: 0, deltaY: -40, deltaMode: 0, timeStamp: 100, preventDefault() { this.prevented = true; } };
  ui.popup.listeners.wheel(event);
  assert.equal(event.prevented, true, "the wheel does not scroll the page");
  assert.equal(select.value, "2026-11", "the month select follows");
  assert.match(ui.popup.querySelector("tbody").innerHTML, /data-date="2026-11-02" tabindex="0"/, "same day of the month before");
  assert.equal(ui.parts.get(".lab-cal-grid").attributes["aria-label"], "พฤศจิกายน 2569");
  ui.wheel(-40, 120);
  assert.equal(select.value, "2026-11", "still the same gesture: no runaway");
  ui.wheel(40, 600);
  assert.equal(select.value, "2026-12", "a new gesture: the next month");
  // a finger swipe to the right = the month before; the click that follows is not a pick
  const grid = { closest: (selector) => (selector === ".lab-cal-grid" ? {} : null) };
  ui.popup.listeners.pointerdown({ pointerType: "touch", pointerId: 7, clientX: 50, clientY: 100, target: grid });
  ui.popup.listeners.pointerup({ pointerId: 7, clientX: 130, clientY: 104 });
  assert.equal(select.value, "2026-11");
  ui.popup.listeners.click({ target: ui.day("2026-11-03") });
  assert.deepEqual(ui.picks, [], "the swipe's click picks nothing");
  assert.equal(ui.popup.querySelector("[data-cal-live]").textContent, "พฤศจิกายน 2569", "a screen reader hears the new month");
  // after a swipe whose click never came, a keyboard pick (Enter on a day) still picks
  ui.popup.listeners.pointerdown({ pointerType: "touch", pointerId: 9, clientX: 50, clientY: 100, target: grid });
  ui.popup.listeners.pointerup({ pointerId: 9, clientX: 50, clientY: 20 });
  ui.popup.listeners.keydown({ key: "Enter", target: { matches: () => true }, preventDefault() {} });
  ui.popup.listeners.click({ target: ui.day("2026-12-01") });
  assert.deepEqual(ui.picks, ["2026-12-01"], "Enter after a swipe picks");
  ui.button.listeners.click();
  ui.popup.listeners.pointerdown({ pointerType: "touch", pointerId: 8, clientX: 50, clientY: 100, target: grid });
  ui.popup.listeners.pointerup({ pointerId: 8, clientX: 52, clientY: 101 });
  ui.popup.listeners.click({ target: ui.day("2026-11-03") });
  assert.deepEqual(ui.picks, ["2026-12-01", "2026-11-03"], "a tap picks");
});

test("the month select and the ‹ › buttons move the month", () => {
  const ui = mount();
  ui.button.listeners.click();
  ui.popup.listeners.change({ target: { matches: (selector) => selector === ".lab-cal-month", value: "2026-11" } });
  assert.match(ui.popup.querySelector("tbody").innerHTML, /data-date="2026-11-02" tabindex="0"/);
  ui.popup.listeners.click({ target: { closest: (selector) => (selector === "[data-month-step]" ? { dataset: { monthStep: "1" }, disabled: false } : null) } });
  assert.equal(ui.popup.querySelector(".lab-cal-month").value, "2026-12");
  assert.deepEqual(ui.picks, []);
});

test("keyboard in the grid: arrows move the focused day across months; Escape closes and returns to the field", () => {
  const ui = mount({ value: "2026-12-01" });
  ui.button.listeners.click();
  const key = (name) => { const event = { key: name, target: { matches: (selector) => selector === "[data-date]" }, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } }; ui.popup.listeners.keydown(event); return event; };
  assert.equal(key("ArrowLeft").prevented, true);
  assert.match(ui.popup.querySelector("tbody").innerHTML, /data-date="2026-11-30" tabindex="0"/, "left from 1 Dec moves to November");
  assert.equal(ui.popup.querySelector(".lab-cal-month").value, "2026-11");
  key("PageDown");
  assert.equal(ui.popup.querySelector(".lab-cal-month").value, "2026-12");
  const escape = key("Escape");
  assert.equal(escape.stopped, true, "the page's own Escape handlers do not run as well");
  assert.equal(ui.popup.hidden, true);
  assert.equal(ui.button.focused, 1);
  // Escape with the focus back on the field (Shift+Tab) closes it too
  ui.button.listeners.click();
  const onButton = { key: "Escape", preventDefault() {}, stopPropagation() {} };
  ui.button.listeners.keydown(onButton);
  assert.equal(ui.popup.hidden, true);
});

test("a pointerdown outside closes the calendar through the shared closePopup rule of app.js; inside keeps it open", () => {
  // the two functions of app.js, run as they are
  const source = readFileSync(new URL("../../app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const rule = source.slice(source.indexOf("function closePopup(popup)"), source.indexOf("document.addEventListener(\"pointerdown\", closePopupsOutside);"));
  assert.match(rule, /function closePopupsOutside\(event\)/);
  const ui = mount();
  const context = vm.createContext({ CustomEvent: class { constructor(type) { this.type = type; } }, document: { querySelectorAll: () => (ui.popup.hidden ? [] : [ui.popup]) } });
  vm.runInContext(rule, context);
  ui.popup.dispatchEvent = () => {};
  ui.box.querySelector = () => ui.button;
  ui.button.listeners.click();
  context.closePopupsOutside({ target: { inside: true } });
  assert.equal(ui.popup.hidden, false, "a tap inside the field's box (a day, the month select) keeps it open");
  context.closePopupsOutside({ target: { inside: false } });
  assert.equal(ui.popup.hidden, true, "a tap elsewhere closes it");
  assert.equal(ui.button.attributes["aria-expanded"], "false");
  ui.button.listeners.click();
  assert.equal(ui.popup.hidden, false, "it opens again after an outside close");
});
