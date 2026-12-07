import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

function setup(respond) {
  const elements = new Map();
  const events = {};
  const documentEvents = {};
  const calls = [];
  let authChange;
  let denied = 0;
  const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, {
      value: selector === "#lab-sort" ? "recent" : "", textContent: "", innerHTML: "", hidden: false, clientWidth: 600, listeners: {},
      addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute() {}, getAttribute() { return ""; }, removeAttribute() {}, classList: { toggle() {} },
      querySelector: (inner) => element(inner), querySelectorAll: () => [], contains: (target) => target === elements.get(selector),
    });
    return elements.get(selector);
  };
  const ticks = [];
  const frames = new Map(); // animation frames the page asked for, run by hand with frame()
  let frameId = 0;
  const window = { addEventListener: (name, fn) => { events[name] = fn; }, setInterval: (fn) => { ticks.push(fn); return ticks.length; }, clearInterval() {}, clearTimeout() {},
    requestAnimationFrame: (fn) => { frameId += 1; frames.set(frameId, fn); return frameId; }, cancelAnimationFrame: (id) => { frames.delete(id); } };
  const resizers = [];
  class ResizeObserver { constructor(fn) { resizers.push(fn); } observe() {} disconnect() {} }
  const context = vm.createContext({ window, ResizeObserver, console, URLSearchParams, Map, Set, Date, Intl, location: { hash: "#/lab" }, history: { replaceState() {} },
    friendlyError: (error) => String(error?.message ?? error),
    document: { hidden: false, addEventListener(name, fn) { (documentEvents[name] ??= []).push(fn); }, removeEventListener(name, fn) { documentEvents[name] = (documentEvents[name] ?? []).filter((item) => item !== fn); }, querySelector: element, querySelectorAll: () => [] },
    state: { employee: { id: "admin", labAccess: true } }, app: { innerHTML: "" },
    sb: { auth: { onAuthStateChange: (fn) => { authChange = fn; } }, rpc: async (name, args) => {
      calls.push({ name, args }); return respond(name, args);
    } },
    shell: (html) => html, bindShell() {}, loadingShell() {}, renderNotFound() { denied += 1; }, zoomIntoContent() {},
    closePopup: (popup) => { popup.hidden = true; },
  });
  for (const file of ["date-picker.js", "lab-range.js", "lab-calendar.js", "lab-mooney-model.js", "lab-mooney-chart.js", "lab-sections.js", "lab-mooney-views.js", "lab-mdr-model.js", "lab-mdr-views.js", "lab-mdr-page.js", "module-lab.js"]) {
    vm.runInContext(readFileSync(new URL(`../../modules/${file}`, import.meta.url), "utf8"), context);
  }
  const frame = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach((fn) => fn()); return pending.length; };
  return { context, calls, element, events, documentEvents, frame, pendingFrames: () => frames.size, resize: () => resizers.forEach((fn) => fn()), auth: (event) => authChange(event), denied: () => denied, tick: () => ticks.at(-1)(),
    open: (params = "") => window.MNP_REQUEST_MODULES.MNP_LAB.pages.lab(new URLSearchParams(params)) };
}
const body = (materials = []) => ({ generated_at: new Date().toISOString(), materials, rows: [] });
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("overview uses one scoped RPC and paints precomputed summaries without raw rows", async () => {
  const app = setup(async () => ({ data: body([{ material: "A", resultCount: 12000, lastTested: "2026-10-01" }]), error: null }));
  await app.open("module=mooney");
  assert.deepEqual(JSON.parse(JSON.stringify(app.calls)), [{ name: "app_lab_mooney_feed", args: { p_material: null } }]);
  assert.match(app.element("#lab-materials").innerHTML, /A/);
  assert.match(app.element("#lab-materials").innerHTML, /12,000/);
  assert.match(app.element("#lab-updated").textContent, /ข้อมูลชีต/);
});

test("cached navigation paints before slow revalidation, then removes access when revoked", async () => {
  let resolve;
  let count = 0;
  const app = setup(async () => ++count === 1 ? { data: body([{ material: "A", resultCount: 1 }]), error: null }
    : await new Promise((done) => { resolve = done; }));
  await app.open("module=mooney");
  app.context.app.innerHTML = "reset";
  await app.open("module=mooney");
  assert.notEqual(app.context.app.innerHTML, "reset", "cached screen paints without waiting for RPC");
  assert.equal(app.calls.length, 2, "server permissions still rechecked");
  resolve({ error: { message: "NOT_AUTHORIZED" } });
  await flush();
  assert.equal(app.denied(), 1);
  assert.equal(app.context.state.employee.labAccess, false);
});

test("sign out clears caches and an old in-flight page cannot repaint another account", async () => {
  let resolve;
  const app = setup(() => new Promise((done) => { resolve = done; }));
  const pending = app.open("module=mooney");
  app.auth("SIGNED_OUT");
  app.context.state.employee = { id: "other", labAccess: false };
  app.context.app.innerHTML = "other account";
  resolve({ data: body(), error: null });
  await pending;
  assert.equal(app.context.app.innerHTML, "other account");
  assert.equal(app.denied(), 0, "old response cannot revoke the new account");
});

test("leaving LAB cancels stale initial renders; no permission means no RPC", async () => {
  let resolve;
  const app = setup(() => new Promise((done) => { resolve = done; }));
  const pending = app.open("module=mooney");
  app.context.location.hash = "#/requests";
  app.events.hashchange();
  app.context.app.innerHTML = "requests";
  resolve({ data: body(), error: null });
  await pending;
  assert.equal(app.context.app.innerHTML, "requests");
  const denied = setup(() => { throw new Error("must not query"); });
  denied.context.state.employee.labAccess = false;
  await denied.open("module=mooney");
  assert.equal(denied.calls.length, 0);
});

test("material navigation scopes its RPC and keeps the full material selector on an empty result", async () => {
  const app = setup(async () => ({ data: body([{ material: "A", resultCount: 2 }, { material: "B", resultCount: 3 }]), error: null }));
  await app.open("module=mooney&material=A");
  assert.equal(app.calls[0].args.p_material, "A");
  assert.match(app.element("#lab-material-select").innerHTML, /value="A" selected/);
  assert.match(app.element("#lab-material-select").innerHTML, /value="B"/);
  assert.equal(app.element("#lab-none").hidden, false);
  assert.equal(app.element("#lab-body").hidden, true);
});

test("stale data retains its original date and gives a freshness warning", async () => {
  const data = { ...body(), generated_at: "2026-01-01T01:02:03Z" };
  const app = setup(async () => ({ data, error: null }));
  await app.open("module=dashboard");
  assert.match(app.element("#lab-updated").textContent, /1 ม.ค. 2569/);
  assert.match(app.element("#lab-status").textContent, /ยังไม่อัปเดต/);
});

test("the dashboard reads the same compact overview RPC the Mooney list uses", async () => {
  const app = setup(async () => ({ data: body([{ material: "A", resultCount: 12000, lastTested: "2026-10-01" }, { material: "B", resultCount: 5, lastTested: "2026-10-03" }]), error: null }));
  await app.open("module=dashboard");
  assert.deepEqual(JSON.parse(JSON.stringify(app.calls)), [{ name: "app_lab_mooney_feed", args: { p_material: null } }]);
  assert.match(app.context.app.innerHTML, /<h1>แดชบอร์ด<\/h1>/);
  assert.match(app.element("#lab-dash-mooney").innerHTML, /12,005/);
  assert.match(app.element("#lab-dash-mooney").innerHTML, /3 ต.ค. 2569/);
  // แดชบอร์ดกับรายการวัสดุใช้แคชชุดเดียวกัน: เปิดรายการทันที แล้วตรวจสิทธิ์/ข้อมูลใหม่เบื้องหลังหนึ่งครั้ง
  await app.open("module=mooney");
  assert.match(app.element("#lab-materials").innerHTML, /A/);
  assert.equal(app.calls.length, 2);
});

test("modules without a data source open without any RPC; unknown modules look like a missing page", async () => {
  const app = setup(() => { throw new Error("must not query"); });
  for (const key of ["chemical"]) {
    await app.open(`module=${key}`);
    assert.match(app.context.app.innerHTML, /ยังไม่เปิดใช้งาน/);
    assert.match(app.context.app.innerHTML, /lab-module-header is-off/);
  }
  assert.equal(app.calls.length, 0);
  await app.open("module=unknown");
  assert.equal(app.denied(), 1);
  assert.equal(app.calls.length, 0);
  const denied = setup(() => { throw new Error("must not query"); });
  denied.context.state.employee.labAccess = false;
  await denied.open("module=chemical");
  assert.equal(denied.denied(), 1, "no LAB access: even a page without data is not shown");
});

test("links made before the modules were split (#/lab?material=…) still open the Mooney material page", async () => {
  const app = setup(async () => ({ data: body([{ material: "A", resultCount: 2 }]), error: null }));
  await app.open("material=A");
  assert.equal(app.calls[0].args.p_material, "A");
  assert.match(app.element("#lab-material-select").innerHTML, /value="A" selected/);
});

test("dashboard auto-refresh repaints only when the numbers change and removes the page when access is revoked", async () => {
  let response = { data: body([{ material: "A", resultCount: 1, lastTested: "2026-10-01" }]), error: null };
  const app = setup(async () => response);
  await app.open("module=dashboard");
  const tiles = app.element("#lab-dash-mooney");
  tiles.innerHTML = "unchanged";
  app.tick();
  await flush();
  assert.equal(tiles.innerHTML, "unchanged", "same numbers: nothing is redrawn inside the aria-live region");
  response = { data: body([{ material: "A", resultCount: 2, lastTested: "2026-10-02" }]), error: null };
  app.tick();
  await flush();
  assert.match(tiles.innerHTML, /2 ต.ค. 2569/);
  response = { data: null, error: { message: "NOT_AUTHORIZED" } };
  app.tick();
  await flush();
  assert.equal(app.denied(), 1);
  assert.equal(app.context.state.employee.labAccess, false);
  assert.equal(app.calls.length, 4);
});

test("#/lab is the module chooser: no RPC, a card per module, and only modules with a page are links", async () => {
  const app = setup(() => { throw new Error("must not query"); });
  await app.open();
  const page = app.context.app.innerHTML;
  assert.equal(app.calls.length, 0, "the chooser shows no test data, so it reads nothing");
  assert.equal((page.match(/lab-module-card/g) ?? []).length, 4);
  assert.match(page, /href="#\/lab\?module=dashboard"/);
  assert.match(page, /href="#\/lab\?module=mooney"/);
  assert.match(page, /href="#\/lab\?module=mdr"/);
  assert.doesNotMatch(page, /href="#\/lab\?module=chemical"/);
  const denied = setup(() => { throw new Error("must not query"); });
  denied.context.state.employee.labAccess = false;
  await denied.open();
  assert.equal(denied.denied(), 1);
});

test("entering a module from its card zooms the module page in once it is painted; typing the URL does not", async () => {
  const app = setup(async () => ({ data: body([{ material: "A", resultCount: 1, lastTested: "2026-10-01" }]), error: null }));
  let zooms = 0;
  app.context.zoomIntoContent = () => { zooms += 1; };
  const card = { hash: "#/lab?module=dashboard", addEventListener(name, fn) { this[name] = fn; } };
  app.context.document.querySelectorAll = (selector) => (selector === ".lab-module-card[href]" ? [card] : []);
  await app.open();
  card.click({ button: 0 });
  app.context.location.hash = card.hash;
  await app.open("module=dashboard");
  assert.equal(zooms, 1);
  await app.open("module=dashboard");
  assert.equal(zooms, 1, "a refresh or direct link does not replay the zoom");
  await app.open();
  card.click({ button: 0, ctrlKey: true });
  await app.open("module=dashboard");
  assert.equal(zooms, 1, "ctrl-click opens a new tab; no zoom is queued here");
});

test("with health summaries the dashboard shows the latest day, the trends, the heatmaps and the drill-down of the formula to look at first until the user picks one", async () => {
  const model = (await import("node:module")).createRequire(import.meta.url)("../../modules/lab-mooney-model.js");
  const today = model.todayInBangkok();
  const rows = [];
  // วันละสองโม่ โม่ละสองเส้น เส้นละสามส่วน (ID = โม่ เส้น ส่วน) ค่าเฉลี่ยของโม่ตาม mills
  const add = (material, date, mills) => Object.entries(mills).forEach(([mill, mv]) => [1, 2].forEach((strand) => [1, 2, 3].forEach((part) => rows.push({
    source_sheet: material, material, sample_id: `${mill}${strand}${part}`, test_date: date, test_time: `0${mill}:${strand}${part}:00`,
    temperature_c: 100, test_minutes: 4, mv, avg_mv: mv, sd_mv: 0.2, mh: mv + 30, avg_mh: mv + 30, sd_mh: 0.2,
  }))));
  for (let day = 25; day >= 1; day -= 1) {
    add("A2004", model.shiftDate(today, -day), { 1: 40 + Math.sin(day) * 0.4, 2: 40 + Math.cos(day) * 0.4 });
    add("B0005", model.shiftDate(today, -day), { 1: 48 + Math.sin(day) * 0.4, 2: 48 + Math.cos(day) * 0.4 });
  }
  add("A2004", today, { 1: 40.2, 2: 46.8 });
  add("B0005", today, { 1: 48.1, 2: 48.2 });
  const materials = JSON.parse(JSON.stringify(model.buildMaterialSummaries(model.normalizeFeed({ rows }).rows)));
  const app = setup(async () => ({ data: body(materials), error: null }));
  await app.open("module=dashboard");
  const root = app.element("#lab-dash-mooney");
  assert.match(root.innerHTML, /id="lab-trends"/, "the health layout replaces the number tiles");
  assert.doesNotMatch(root.innerHTML, /lab-mill-query|lab-activity|lab-zones/);
  const strip = app.element("#lab-today").innerHTML;
  assert.match(strip, /^<h3 class="lab-dash-card-title" id="lab-today-title">ทดสอบล่าสุด/);
  assert.match(strip, /<button type="button" class="lab-tile is-warn" data-material="A2004"/, "A2004's mills disagree by 6.6 MU on the latest day");
  assert.match(strip, /<button type="button" class="lab-tile is-ok" data-material="B0005"/);
  assert.match(app.element("#lab-trends").innerHTML, new RegExp(`>${model.formatShortDate(model.shiftDate(today, -29))}</text>`), "the trend axis starts 30 days back by default");
  assert.match(app.element("#lab-trends").innerHTML, /^<button type="button" class="lab-trend" data-material="A2004"/, "the formula to look at first comes first");
  assert.match(app.element("#lab-bias").innerHTML, /^<table class="lab-hm">/);
  assert.match(app.element("#lab-uniform").innerHTML, /^<table class="lab-hm">/);
  assert.match(app.element("#lab-control-plot").innerHTML, /^<svg class="lab-cc lab-cc-mv"[^>]*aria-label="A2004 MV/);
  assert.equal(app.element("#lab-control-name").textContent, "A2004");
  assert.equal(app.element("#lab-control-link").href, "#/lab?module=mooney&material=A2004");
  assert.match(app.element("#lab-control-note").textContent, /^CL 40\.\d\d · σ /);
  assert.match(app.element("#lab-drill").innerHTML, /class="lab-flag is-out"[^>]*>ห่างค่ากลางเกิน ±5 \(\+6\.\d\d\)</, "mill 2 alone is more than 5 MU from the centre");
  root.listeners.click({ target: { closest: (selector) => (selector === "[data-measure]" ? { dataset: { measure: "mh" } } : null) } });
  assert.match(app.element("#lab-control-plot").innerHTML, /^<svg class="lab-cc lab-cc-mh"/);
  root.listeners.click({ target: { closest: (selector) => (selector === "[data-material]" ? { dataset: { material: "B0005" } } : null) } });
  assert.match(app.element("#lab-control-plot").innerHTML, /aria-label="B0005 MH/);
  assert.match(app.element("#lab-drill").innerHTML, /class="lab-flag is-ok">ปกติ</);
  root.listeners.click({ target: { closest: (selector) => (selector === "[data-days]" ? { dataset: { days: "14" } } : null) } });
  assert.match(app.element("#lab-trends").innerHTML, new RegExp(`>${model.formatShortDate(model.shiftDate(today, -13))}</text>`), "the trend axis follows the chosen range");
  assert.match(app.element("#lab-control-plot").innerHTML, /aria-label="B0005 MH/, "the user's pick survives a range change");
  // รีเฟรชแล้วข้อมูลเดิม: คงสูตรที่ผู้ใช้เลือกและค่า MH ไว้
  await app.tick();
  await flush();
  assert.match(app.element("#lab-control-plot").innerHTML, /aria-label="B0005 MH/);
});

test("the MDR module reads its own feed per test set, opens the formula page, and drops access when revoked", async () => {
  const feed = { formulas: [{ formula: "A2004", tests: 2, days: 1, first_date: "2026-11-02", last_date: "2026-11-02" }], tests: [], curve_date: null, curves: [] };
  let response = { data: feed, error: null };
  const app = setup(async () => response);
  await app.open("module=mdr");
  // รายการสูตรถามสัญญาณแนวโน้ม (คอลัมน์ "แนวโน้ม") และ t90 / นาทีที่กราฟนิ่ง ของทั้งชุดอย่างละครั้ง · สูตรที่ผลน้อยกว่า 10 ครั้งไม่ถาม "นอกช่วง"
  assert.deepEqual(JSON.parse(JSON.stringify(app.calls)), [
    { name: "app_lab_mdr_feed", args: { p_part: "F1", p_formula: null, p_date: null } },
    { name: "app_lab_mdr_trend", args: { p_part: "F1", p_formula: null } },
    { name: "app_lab_mdr_cure_times", args: { p_part: "F1" } },
  ]);
  assert.match(app.context.app.innerHTML, /<h1>รายงานทดสอบ MDR<\/h1>/);
  assert.match(app.context.app.innerHTML, /aria-label="อัปโหลดไฟล์ MDR"/);
  assert.match(app.element("#mdr-body").innerHTML, /href="#\/lab\?module=mdr&amp;part=F1&amp;formula=A2004"/);
  response = { data: { ...feed, tests: [
    { id: 1, machine_id: "111", test_date: "2026-11-02", test_time: "15:49", temperature_c: 155, ml: 2.18, mh: 8.69, ts2_s: 39, t90_s: 177 },
    { id: 2, machine_id: "112", test_date: "2026-11-02", test_time: "16:21", temperature_c: 155, ml: 2.18, mh: 8.57, ts2_s: 39, t90_s: 166 },
  ] }, error: null };
  await app.open("module=mdr&part=F2&formula=A2004&date=2026-11-02");
  const feedCalls = app.calls.filter((call) => call.name === "app_lab_mdr_feed");
  assert.deepEqual(JSON.parse(JSON.stringify(feedCalls.at(-1).args)), { p_part: "F2", p_formula: "A2004", p_date: "2026-11-02" });
  // F2 has the torque chart too: the day of ?date= is not the feed's curve day (null here), so its curves are read like F1's
  assert.deepEqual(JSON.parse(JSON.stringify(app.calls.at(-1))), { name: "app_lab_mdr_curves", args: { p_part: "F2", p_formula: "A2004", p_from: "2026-11-02", p_to: "2026-11-02" } });
  assert.match(app.element("#mdr-body").innerHTML, /AVG/);
  response = { data: null, error: { message: "NOT_AUTHORIZED" } };
  await app.open("module=mdr");
  assert.equal(app.denied(), 1);
  assert.equal(app.context.state.employee.labAccess, false);
});

test("MDR daily trend: the range bar pans, zooms and picks months, and the table follows; a new formula starts at the latest days", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, machine_id: "111", test_date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), test_time: "08:00", temperature_c: 155, ml: 1, mh: 2 + i, ts2_s: 30, t90_s: 100 + i }));
  const feed = { formulas: [{ formula: "A2004", tests: 40, days: 40, last_date: "2026-11-09" }], tests: rows, curve_date: null, curves: [] };
  const app = setup(async () => ({ data: feed, error: null }));
  await app.open("module=mdr&part=F2&formula=A2004");
  const table = app.element("#mdr-table-scroll");
  const bar = app.element("#mdr-zoom");
  const dayRows = (html = table.innerHTML) => (html.match(/class="lab-mdr-day-row/g) ?? []).length;
  assert.equal(dayRows(app.element("#mdr-body").innerHTML), 30, "the latest 30 test days by default");
  assert.equal(bar.hidden, false);
  assert.equal(app.element("#mdr-month-from").value, "2026-10");
  assert.equal(app.element("#mdr-month-to").value, "2026-11");
  assert.match(app.element("#mdr-trend").innerHTML, /<svg/);
  const press = (dataset) => bar.listeners.click({ target: { closest: () => ({ dataset, disabled: false }) } });
  press({ step: "in" });
  assert.equal(dayRows(), 15, "zoom in halves the days, keeping the newest");
  assert.match(table.innerHTML, /9 พ.ย. 2569/);
  assert.match(app.element("#mdr-range-announce").textContent, /^แสดง 26 ต.ค. 2569 ถึง 9 พ.ย. 2569 15 จาก 40 วันที่ทดสอบ$/);
  press({ step: "back" });
  assert.doesNotMatch(table.innerHTML, /9 พ.ย. 2569/, "pan back leaves the newest days");
  press({ range: "all" });
  assert.equal(dayRows(), 40);
  app.element("#mdr-month-from").value = "2026-11";
  app.element("#mdr-month-to").value = "2026-10";
  bar.listeners.change({ target: app.element("#mdr-month-from") });
  assert.equal(dayRows(), 9, "a start month after the end month moves the end along: November only");
  await app.open("module=mdr&part=F2&formula=B0005");
  assert.equal(dayRows(app.element("#mdr-body").innerHTML), 30, "another formula starts at the latest days again");
});

test("MDR torque chart: its own range bar (latest day by default), several days coloured by day from the curves RPC, the table's button and ?date= mean one day", async () => {
  const dates = ["2026-11-01", "2026-11-02", "2026-11-03"];
  const rows = dates.flatMap((date, d) => [0, 1].map((k) => ({ id: d * 2 + k + 1, machine_id: String(111 + k), test_date: date, test_time: `0${8 + k}:00`, temperature_c: 155, ml: 1, mh: 8, ts2_s: 30, t90_s: 160 + d * 10 + k * 2 })));
  const curve = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.02));
  const short = curve.filter((_, index) => index % 5 === 0);
  const feed = (date) => ({ formulas: [{ formula: "A2004", tests: 6, days: 3, last_date: "2026-11-03" }], tests: rows, curve_date: date,
    curves: rows.filter((row) => row.test_date === date).map((row) => ({ id: row.id, curve })) });
  let curvesError = null;
  const app = setup(async (name, args) => {
    if (name === "app_lab_mdr_feed") return { data: feed(args.p_date || "2026-11-03"), error: null };
    if (curvesError) return { data: null, error: curvesError };
    const inRange = rows.filter((row) => row.test_date >= args.p_from && row.test_date <= args.p_to);
    const one = args.p_from === args.p_to;
    return { data: { step: one ? 1 : 5, from: inRange[0]?.test_date ?? null, to: inRange.at(-1)?.test_date ?? null, truncated: false,
      curves: inRange.map((row) => ({ id: row.id, test_date: row.test_date, curve: one ? curve : short })) }, error: null };
  });
  const urls = [];
  app.context.history.replaceState = (_state, _title, url) => { urls.push(url); };
  const curveCalls = () => app.calls.filter((call) => call.name === "app_lab_mdr_curves").map((call) => JSON.parse(JSON.stringify(call.args)));

  await app.open("module=mdr&part=F1&formula=A2004");
  const bar = app.element("#mdr-curve-zoom");
  const legend = app.element("#mdr-legend");
  const table = app.element("#mdr-table-scroll");
  const press = (dataset) => bar.listeners.click({ target: { closest: () => ({ dataset, disabled: false }) } });
  assert.equal(bar.hidden, false, "the torque chart has its own bar");
  assert.equal(curveCalls().length, 0, "today's view uses the curves the feed already sent");
  assert.equal((legend.innerHTML.match(/data-test=/g) ?? []).length, 2, "one day: a key per test");
  assert.match(app.element("#mdr-curve-when").textContent, /3 พ.ย. 2569/);
  assert.match(app.element("#mdr-plot").innerHTML, /<svg/);
  assert.equal((app.element("#mdr-body").innerHTML.match(/lab-mdr-day-flag/g) ?? []).length, 1, "only the charted day is marked in the table");

  press({ step: "out" });
  await flush();
  assert.deepEqual(curveCalls(), [{ p_part: "F1", p_formula: "A2004", p_from: "2026-11-02", p_to: "2026-11-03" }], "− widens to two days keeping the newest");
  assert.equal((legend.innerHTML.match(/data-day=/g) ?? []).length, 2, "several days: a key per day");
  assert.match(legend.innerHTML, /3 พ.ย. 2569<\/span><small>2 ครั้ง<\/small>/);
  assert.equal(app.element("#mdr-curve-when").textContent, "", "the dates are on the day keys, not repeated in the heading");
  assert.match(app.element("#mdr-plot").innerHTML, /data-day="2026-11-02"/);
  assert.equal((table.innerHTML.match(/lab-mdr-day-flag/g) ?? []).length, 2, "the table marks both charted days");
  assert.equal(urls.at(-1), "#/lab?module=mdr&part=F1&formula=A2004", "several days are not put in the link");
  assert.match(app.element("#mdr-curve-announce").textContent, /^แสดง 2 พ.ย. 2569 ถึง 3 พ.ย. 2569 2 จาก 3 วันที่ทดสอบ$/);

  press({ step: "in" });
  await flush();
  assert.equal(curveCalls().length, 1, "+ back to the newest day: no new read");
  assert.equal((legend.innerHTML.match(/data-test=/g) ?? []).length, 2);

  press({ step: "back" });
  await flush();
  assert.deepEqual(curveCalls().at(-1), { p_part: "F1", p_formula: "A2004", p_from: "2026-11-02", p_to: "2026-11-02" }, "‹ steps one day back at width 1");
  assert.equal(urls.at(-1), "#/lab?module=mdr&part=F1&formula=A2004&date=2026-11-02", "one past day goes into the link");

  table.listeners.click({ target: { closest: (selector) => (selector === "[data-show-date]" ? { dataset: { showDate: "2026-11-01" } } : null) } });
  await flush();
  assert.deepEqual(curveCalls().at(-1), { p_part: "F1", p_formula: "A2004", p_from: "2026-11-01", p_to: "2026-11-01" }, "the table's ดูกราฟ = that one day");
  assert.match(app.element("#mdr-curve-when").textContent, /1 พ.ย. 2569/);

  // the date fields open the app's own calendar (lab-calendar.js): they show the day drawn; picking a day keeps every range rule of #506
  const dateFrom = app.element("#mdr-curve-date-from");
  const dateTo = app.element("#mdr-curve-date-to");
  const calFrom = app.element("#mdr-curve-date-from-cal");
  const calTo = app.element("#mdr-curve-date-to-cal");
  // a day button inside the calendar, as event.target.closest() finds it
  const dayTarget = (date) => ({ closest: (selector) => (selector === "[data-date]" ? { dataset: { date }, disabled: false } : null) });
  const pickDay = (button, popup, date) => {
    button.listeners.click();
    assert.equal(popup.hidden, false, "the field opens its calendar");
    popup.listeners.click({ target: dayTarget(date) });
    assert.equal(popup.hidden, true, "picking a day closes it");
  };
  assert.equal(dateFrom.value, "2026-11-01");
  assert.equal(dateTo.value, "2026-11-01");
  calFrom.hidden = true;
  dateFrom.listeners.click();
  assert.equal(calFrom.hidden, false);
  assert.match(calFrom.innerHTML, /<option value="2026-11" selected>พฤศจิกายน 2569<\/option><\/select>/, "the month select lists the months that have tests, Buddhist-era years");
  assert.match(calFrom.innerHTML, /class="lab-cal-day is-test" data-date="2026-11-01" tabindex="0" aria-pressed="true"/, "the day drawn is selected and focused, marked as a test day");
  assert.match(calFrom.innerHTML, /data-date="2026-11-04" tabindex="-1" aria-pressed="false" disabled/, "after the newest test day: not pickable");
  assert.match(calFrom.innerHTML, /data-date="2026-10-31" tabindex="-1" aria-pressed="false" disabled/, "before the first test day: not pickable");
  calFrom.listeners.keydown({ key: "Escape", target: {}, preventDefault() {}, stopPropagation() {} });
  assert.equal(calFrom.hidden, true, "Escape closes the calendar");
  const before = curveCalls().length;
  pickDay(dateFrom, calFrom, "2026-11-02");
  await flush();
  pickDay(dateTo, calTo, "2026-11-03");
  await flush();
  assert.equal(curveCalls().length, before, "2 to 3 Nov was read earlier with −: from the page's memory");
  assert.equal((legend.innerHTML.match(/data-day=/g) ?? []).length, 2, "2 to 3 Nov: a key per day");
  assert.match(legend.innerHTML, /data-day="2026-11-02"/);
  assert.equal(dateFrom.value, "2026-11-02");
  assert.equal(dateTo.value, "2026-11-03");
  // a start after the end moves the end along
  pickDay(dateFrom, calFrom, "2026-11-03");
  await flush();
  assert.equal(dateTo.value, "2026-11-03", "the end follows the start");
  assert.equal(urls.at(-1), "#/lab?module=mdr&part=F1&formula=A2004", "the newest day alone is the default view: no date in the link");
  // an end before the start moves the start along
  pickDay(dateTo, calTo, "2026-11-01");
  await flush();
  assert.equal(dateFrom.value, "2026-11-01", "the start follows the end");
  assert.equal(urls.at(-1), "#/lab?module=mdr&part=F1&formula=A2004&date=2026-11-01");
  // a day outside the test days is refused by the calendar: nothing is read
  const reads = curveCalls().length;
  dateFrom.listeners.click();
  calFrom.listeners.click({ target: dayTarget("2026-11-05") });
  await flush();
  assert.equal(curveCalls().length, reads);
  assert.equal(calFrom.hidden, false, "the calendar stays open");
  calFrom.hidden = true;

  press({ range: "all" });
  await flush();
  assert.deepEqual(curveCalls().at(-1), { p_part: "F1", p_formula: "A2004", p_from: "2026-11-01", p_to: "2026-11-03" });
  assert.equal((legend.innerHTML.match(/data-day=/g) ?? []).length, 3);

  curvesError = { message: "LAB_MDR_INVALID_RANGE" };
  table.listeners.click({ target: { closest: (selector) => (selector === "[data-show-date]" ? { dataset: { showDate: "2026-11-01" } } : null) } });
  press({ step: "out" }); // 1–2 พ.ย. ยังไม่เคยอ่าน
  await flush();
  assert.match(app.element("#mdr-curve-note").textContent, /^อ่านกราฟแรงบิดไม่สำเร็จ/, "a failed read says so under the chart");
  assert.equal(legend.innerHTML, "");
  curvesError = { message: "NOT_AUTHORIZED" };
  press({ step: "back" });
  await flush();
  assert.equal(app.denied(), 1, "losing LAB access while reading curves drops the page");

  // ลิงก์ที่มี date= เปิดกราฟวันนั้นวันเดียว (กราฟจาก feed ไม่ต้องอ่านซ้ำ)
  const linked = setup(async (name, args) => ({ data: feed(args.p_date || "2026-11-03"), error: null }));
  await linked.open("module=mdr&part=F1&formula=A2004&date=2026-11-02");
  assert.equal(linked.calls.filter((call) => call.name === "app_lab_mdr_curves").length, 0);
  assert.match(linked.element("#mdr-curve-when").textContent, /2 พ.ย. 2569/);
  assert.match(linked.element("#mdr-body").innerHTML, /data-show-date="2026-11-03"/, "the newest day offers its chart: the link's day is charted");
});

test("MDR torque chart default range: F2 opens on all days of the formula through the same curves RPC, F1 on the latest day; ?date= wins; the F2 note is a title", async () => {
  const dates = ["2026-11-01", "2026-11-02", "2026-11-03"];
  const rows = dates.map((date, d) => ({ id: d + 1, machine_id: "111", test_date: date, test_time: "08:00", temperature_c: 155, ml: 1, mh: 8, ts2_s: 30, t90_s: 160 + d }));
  const curve = Array.from({ length: 361 }, (_, index) => Math.min(8, 1 + index * 0.02));
  const feed = (date) => ({ formulas: [{ formula: "A2004", tests: 3, days: 3, last_date: "2026-11-03" }], tests: rows, curve_date: date,
    curves: rows.filter((row) => row.test_date === date).map((row) => ({ id: row.id, curve })) });
  const make = () => setup(async (name, args) => {
    if (name === "app_lab_mdr_feed") return { data: feed(args.p_date || "2026-11-03"), error: null };
    const inRange = rows.filter((row) => row.test_date >= args.p_from && row.test_date <= args.p_to);
    return { data: { step: args.p_from === args.p_to ? 1 : 5, from: args.p_from, to: args.p_to, truncated: false, curves: inRange.map((row) => ({ id: row.id, curve })) }, error: null };
  });
  const curveCalls = (app) => app.calls.filter((call) => call.name === "app_lab_mdr_curves").map((call) => JSON.parse(JSON.stringify(call.args)));
  const f2 = make();
  const urls = [];
  f2.context.history.replaceState = (_state, _title, url) => { urls.push(url); };
  await f2.open("module=mdr&part=F2&formula=A2004");
  await flush();
  assert.deepEqual(curveCalls(f2), [{ p_part: "F2", p_formula: "A2004", p_from: "2026-11-01", p_to: "2026-11-03" }], "all days in one read of app_lab_mdr_curves");
  assert.equal((f2.element("#mdr-legend").innerHTML.match(/data-day=/g) ?? []).length, 3, "a key per day");
  const bar = f2.element("#mdr-curve-zoom");
  assert.match(f2.element("#mdr-body").innerHTML, /data-range="all"/);
  assert.equal(f2.element("#mdr-curve-when").textContent, "");
  assert.match(f2.element("#mdr-body").innerHTML, /id="mdr-curve-title" title="กราฟแสดงแรงบิดเป็น N\.m/);
  assert.match(f2.element("#mdr-plot").innerHTML, />N\.m</);
  // the existing bar still switches range: "วันล่าสุด" = the newest day; the link then carries that day so a reload opens it, not all days
  bar.listeners.click({ target: { closest: () => ({ dataset: { range: "latest" }, disabled: false }) } });
  await flush();
  assert.equal(urls.at(-1), "#/lab?module=mdr&part=F2&formula=A2004&date=2026-11-03");
  assert.equal(curveCalls(f2).length, 1, "the newest day's curves came with the feed: no extra read");

  const f1 = make();
  await f1.open("module=mdr&part=F1&formula=A2004");
  await flush();
  assert.equal(curveCalls(f1).length, 0, "F1 opens on the latest day from the feed");
  assert.equal((f1.element("#mdr-legend").innerHTML.match(/data-test=/g) ?? []).length, 1);
  assert.doesNotMatch(f1.element("#mdr-body").innerHTML, /id="mdr-curve-title" title=/);

  const dated = make();
  await dated.open("module=mdr&part=F2&formula=A2004&date=2026-11-02");
  await flush();
  assert.equal(curveCalls(dated).length, 0, "a date in the link wins over the default: that one day, from the feed's own curves");
  assert.match(dated.element("#mdr-curve-when").textContent, /2 พ\.ย\. 2569/);
  assert.equal((dated.element("#mdr-legend").innerHTML.match(/data-test=/g) ?? []).length, 1);
});

test("MDR month pick (A): October with two test days shows those two days, the boxes keep October, and ‹ › keep the width", async () => {
  const dates = ["2026-10-27", "2026-10-28", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"];
  const rows = dates.map((date, i) => ({ id: i + 1, machine_id: "111", test_date: date, test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 6 + i * 0.1, t90_s: 150 }));
  const app = setup(async () => ({ data: { formulas: [{ formula: "A2004", tests: 6, days: 6, last_date: "2026-11-05" }], tests: rows, curve_date: null, curves: [] }, error: null }));
  await app.open("module=mdr&part=F2&formula=A2004");
  const bar = app.element("#mdr-zoom");
  const table = app.element("#mdr-table-scroll");
  app.element("#mdr-month-from").value = "2026-10";
  app.element("#mdr-month-to").value = "2026-10";
  bar.listeners.change({ target: app.element("#mdr-month-to") });
  assert.equal((table.innerHTML.match(/class="lab-mdr-day-row/g) ?? []).length, 2);
  assert.doesNotMatch(table.innerHTML, /2 พ.ย./, "no November day added");
  assert.equal(app.element("#mdr-month-to").value, "2026-10", "the end box keeps October");
  bar.listeners.click({ target: { closest: () => ({ dataset: { step: "forward" }, disabled: false }) } });
  assert.equal((table.innerHTML.match(/class="lab-mdr-day-row/g) ?? []).length, 2, "panning a two-day pick moves two days, it does not widen to three");
  // เดือนล่าสุดที่มี 2 วัน: ‹ แล้ว › กลับมาถึงวันล่าสุด ยังกว้าง 2 วัน
  const latestTwo = setup(async () => ({ data: { formulas: [{ formula: "A2004" }], tests: [...rows.slice(0, 4).map((row, i) => ({ ...row, test_date: `2026-10-2${4 + i}` })), ...rows.slice(4)], curve_date: null, curves: [] }, error: null }));
  await latestTwo.open("module=mdr&part=F2&formula=A2004");
  const bar2 = latestTwo.element("#mdr-zoom");
  latestTwo.element("#mdr-month-from").value = "2026-11";
  latestTwo.element("#mdr-month-to").value = "2026-11";
  bar2.listeners.change({ target: latestTwo.element("#mdr-month-to") });
  const step = (key) => bar2.listeners.click({ target: { closest: () => ({ dataset: { step: key }, disabled: false }) } });
  step("back");
  step("forward");
  assert.equal((latestTwo.element("#mdr-table-scroll").innerHTML.match(/class="lab-mdr-day-row/g) ?? []).length, 2, "back at the newest day: still two days");
});

test("MDR: a chosen day stays when older days arrive (E); a late feed of a formula left behind does not paint over the new one (G)", async () => {
  const row = (id, date) => ({ id, machine_id: "111", test_date: date, test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, ts2_s: 30, t90_s: 160 });
  let rows = [row(1, "2026-11-01"), row(2, "2026-11-02"), row(3, "2026-11-03")];
  const curve = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.02));
  const gates = new Map();
  const app = setup(async (name, args) => {
    if (gates.has(args.p_formula)) await gates.get(args.p_formula);
    if (name === "app_lab_mdr_curves") {
      const inRange = rows.filter((item) => item.test_date >= args.p_from && item.test_date <= args.p_to);
      return { data: { step: 1, from: args.p_from, to: args.p_to, truncated: false, curves: inRange.map((item) => ({ id: item.id, curve })) }, error: null };
    }
    const date = args.p_date || rows.at(-1).test_date;
    return { data: { formulas: [{ formula: "A2004" }, { formula: "B0005" }, { formula: "C1" }], tests: rows, curve_date: date,
      curves: rows.filter((item) => item.test_date === date).map((item) => ({ id: item.id, curve })) }, error: null };
  });
  await app.open("module=mdr&part=F1&formula=A2004&date=2026-11-02");
  assert.match(app.element("#mdr-curve-when").textContent, /2 พ.ย. 2569/);
  rows = [row(8, "2026-10-29"), row(9, "2026-10-30"), ...rows];
  app.element("#mdr-formula").listeners.change({ target: { value: "A2004" } }); // วาดสูตรเดิมใหม่ (เหมือนหลังอัปโหลด)
  await flush();
  await flush();
  assert.match(app.element("#mdr-curve-when").textContent, /2 พ.ย. 2569/, "still 2 Nov after two older days arrived (was 31 Oct before the fix)");

  let release;
  gates.set("B0005", new Promise((resolve) => { release = resolve; }));
  app.element("#mdr-formula").listeners.change({ target: { value: "B0005" } });
  app.element("#mdr-formula").listeners.change({ target: { value: "C1" } });
  await flush();
  await flush();
  assert.match(app.element("#mdr-body").innerHTML, /<option value="C1" selected>/);
  release();
  await flush();
  await flush();
  assert.match(app.element("#mdr-body").innerHTML, /<option value="C1" selected>/, "B0005 answered last but C1 stays on screen");
});

test("MDR torque chart: the table marks only the days actually drawn when the 1,000-curve cap trims old days (F)", async () => {
  const dates = ["2026-11-01", "2026-11-02", "2026-11-03"];
  const rows = dates.map((date, i) => ({ id: i + 1, machine_id: "111", test_date: date, test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, ts2_s: 30, t90_s: 160 }));
  const curve = Array.from({ length: 361 }, (_, i) => Math.min(8, 1 + i * 0.1));
  const app = setup(async (name) => (name === "app_lab_mdr_feed"
    ? { data: { formulas: [{ formula: "A2004" }], tests: rows, curve_date: "2026-11-03", curves: [{ id: 3, curve }] }, error: null }
    : { data: { step: 5, from: "2026-11-02", to: "2026-11-03", truncated: true, curves: [{ id: 2, curve }, { id: 3, curve }] }, error: null }));
  await app.open("module=mdr&part=F1&formula=A2004");
  app.element("#mdr-curve-zoom").listeners.click({ target: { closest: () => ({ dataset: { range: "all" }, disabled: false }) } });
  await flush();
  const table = app.element("#mdr-table-scroll").innerHTML;
  assert.equal((table.match(/lab-mdr-day-flag/g) ?? []).length, 2, "1 Nov was cut by the cap: no tag");
  assert.match(table, /data-show-date="2026-11-01"/, "the cut day offers its own chart instead");
  assert.match(app.element("#mdr-curve-note").textContent, /^กราฟแสดงได้ไม่เกิน 1,000 ครั้ง/);
});

test("MDR torque chart: going back to the drawn range while another range is still loading cancels that read", async () => {
  const dates = ["2026-11-01", "2026-11-02", "2026-11-03"];
  const rows = dates.flatMap((date, d) => [0, 1].map((k) => ({ id: d * 2 + k + 1, machine_id: String(111 + k), test_date: date, test_time: `0${8 + k}:00`, temperature_c: 155, ml: 1, mh: 8, ts2_s: 30, t90_s: 160 })));
  const curve = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.02));
  const feed = { formulas: [{ formula: "A2004", tests: 6, days: 3, last_date: "2026-11-03" }], tests: rows, curve_date: "2026-11-03",
    curves: rows.filter((row) => row.test_date === "2026-11-03").map((row) => ({ id: row.id, curve })) };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const app = setup(async (name, args) => {
    if (name === "app_lab_mdr_feed") return { data: feed, error: null };
    if (name === "app_lab_mdr_reference") return { data: null, error: { code: "PGRST202" } }; // ฐานข้อมูลก่อน 20270212010000
    await gate;
    const inRange = rows.filter((row) => row.test_date >= args.p_from && row.test_date <= args.p_to);
    return { data: { step: 5, from: args.p_from, to: args.p_to, truncated: false, curves: inRange.map((row) => ({ id: row.id, curve: curve.filter((_, i) => i % 5 === 0) })) }, error: null };
  });
  await app.open("module=mdr&part=F1&formula=A2004");
  const bar = app.element("#mdr-curve-zoom");
  const legend = app.element("#mdr-legend");
  const press = (dataset) => bar.listeners.click({ target: { closest: () => ({ dataset, disabled: false }) } });
  press({ step: "out" });
  await flush();
  assert.equal(app.element("#mdr-curve-note").textContent, "กำลังโหลดกราฟ…");
  press({ step: "in" });
  await flush();
  assert.equal(app.element("#mdr-curve-note").textContent, "", "back on the drawn day: no loading message left behind");
  release();
  await flush();
  await flush();
  assert.equal((legend.innerHTML.match(/data-day=/g) ?? []).length, 0, "the late two-day answer does not draw over the one-day chart");
  assert.equal((legend.innerHTML.match(/data-test=/g) ?? []).length, 2);
  assert.match(app.element("#mdr-curve-when").textContent, /3 พ.ย. 2569/);
});

test("MDR torque chart: a tap anywhere outside the chart hides the t90 tooltip (iPhone does not always blur), and the listener leaves with the page", async () => {
  const rows = [{ id: 1, machine_id: "111", test_date: "2026-11-03", test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, t90_s: 160 }];
  const curve = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.02));
  const app = setup(async () => ({ data: { formulas: [{ formula: "A2004" }], tests: rows, curve_date: "2026-11-03", curves: [{ id: 1, curve }] }, error: null }));
  await app.open("module=mdr&part=F1&formula=A2004");
  const tip = app.element("#mdr-tip");
  const plot = app.element("#mdr-plot");
  const taps = () => app.documentEvents.pointerdown ?? [];
  assert.equal(taps().length, 2, "one document listener per chart (torque chart + daily trend chart)");
  tip.hidden = false;
  taps().forEach((fn) => fn({ target: plot }));
  assert.equal(tip.hidden, false, "a tap on the chart itself keeps the tooltip");
  taps().forEach((fn) => fn({ target: app.element("#mdr-table-scroll") }));
  assert.equal(tip.hidden, true, "a tap elsewhere hides it");
  app.element("#mdr-formula").listeners.change({ target: { value: "A2004" } }); // วาดสูตรใหม่ในหน้าเดิม (ไม่ผ่าน dispose)
  await flush();
  await flush();
  assert.equal(taps().length, 4, "the new charts add their own listeners");
  [...taps()].forEach((fn) => fn({ target: app.element("#mdr-table-scroll") }));
  assert.equal(taps().length, 2, "the replaced charts' listeners removed themselves on the next tap: no pile-up");
  await app.open("module=mdr&part=F2"); // หน้าอื่น (รายการสูตร ไม่มีกราฟ) แทนที่หน้านี้
  [...taps()].forEach((fn) => fn({ target: app.element("#mdr-table-scroll") }));
  assert.equal(taps().length, 0, "after leaving the page the listener removes itself");
});

test("MDR torque chart: pointing picks the nearest line (emphasis + its own tooltip), and leaving, Esc or a tap outside drops it", async () => {
  const rows = [
    { id: 1, machine_id: "111", test_date: "2026-11-03", test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, t90_s: 160 },
    { id: 2, machine_id: "11<2>", test_date: "2026-11-03", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, t90_s: null },
  ];
  const slow = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.02)); // 100 s = 3.00
  const fast = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.04)); // 100 s = 5.00
  const app = setup(async () => ({ data: { formulas: [{ formula: "A2004" }], tests: rows, curve_date: "2026-11-03", curves: [{ id: 1, curve: slow }, { id: 2, curve: fast }] }, error: null }));
  await app.open("module=mdr&part=F1&formula=A2004");
  // a minimal SVG: two <g> lines in series order, a plot with the real class bookkeeping
  const svg = { children: [], appendChild(node) { this.children = this.children.filter((item) => item !== node); this.children.push(node); }, insertBefore(node, ref) { this.children = this.children.filter((item) => item !== node); const at = ref ? this.children.indexOf(ref) : -1; if (at < 0) this.children.push(node); else this.children.splice(at, 0, node); }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 564, height: 240 }) };
  const makeLine = (id) => { const line = { id, classes: new Set(), dataset: { test: String(id) }, parentNode: svg, classList: { add: (name) => line.classes.add(name), remove: (name) => line.classes.delete(name), toggle: (name, on) => (on ? line.classes.add(name) : line.classes.delete(name)) } }; Object.defineProperty(line, "nextSibling", { get: () => svg.children[svg.children.indexOf(line) + 1] ?? null }); return line; };
  const lines = [makeLine(1), makeLine(2)];
  svg.children = [...lines];
  const plot = app.element("#mdr-plot");
  const plotClasses = new Set();
  plot.classList = { toggle: (name, on) => (on ? plotClasses.add(name) : plotClasses.delete(name)) };
  plot.querySelectorAll = (selector) => (selector === ".lab-mdr-line" ? svg.children.length ? lines : [] : []);
  plot.querySelector = (selector) => (selector === "svg" ? svg : app.element(selector));
  const tip = app.element("#mdr-tip");
  tip.style = {};
  app.element("#mdr-formula").listeners.change({ target: { value: "A2004" } }); // วาดใหม่ด้วย stub ข้างบน
  await flush();
  await flush();
  // geometry at 564 px: left 46, plotW 504, 1,800 s, top 22, plotH 184, yMax 10 → at 100 s: x = 74, slow = 3.00 → y 150.8, fast = 5.00 → y 114
  const at = (x, y, extra = {}) => { plot.listeners.pointermove({ clientX: x, clientY: y, ...extra }); app.frame(); }; // the pick runs on the next animation frame
  at(74, 118);
  assert.ok(lines[1].classes.has("is-picked") && !lines[0].classes.has("is-picked"), "the fast line is the nearest (4 px away; the slow one is 20 px away)");
  at(74, 114);
  assert.ok(plotClasses.has("is-picking"), "the others are dimmed through the plot class");
  assert.equal(svg.children.at(-1), lines[1], "the picked line is drawn on top");
  assert.match(tip.innerHTML, /ID 11&lt;2&gt;/);
  assert.match(tip.innerHTML, /เวลา \(นาที:วินาที\)<b>1:40<\/b>/);
  assert.doesNotMatch(tip.innerHTML, /พ\.ย\./, "one day: no date in the line tooltip");
  assert.match(tip.innerHTML, /แรงบิด<b>5\.00 dNm<\/b>/);
  assert.doesNotMatch(tip.innerHTML, /t90/, "that test has no t90");
  at(74, 150);
  assert.ok(lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"), "moving to the other line swaps the emphasis");
  assert.deepEqual(svg.children, [lines[1], lines[0]], "the second line went back where it was (first), the picked one is on top");
  assert.match(tip.innerHTML, /ID 111/);
  assert.match(tip.innerHTML, /t90<b>2:40<\/b>/);
  at(74, 30);
  assert.ok(!lines[0].classes.has("is-picked") && !plotClasses.has("is-picking"), "nothing within 24 px: no pick");
  assert.match(tip.innerHTML, /t90 \(นาที:วินาที\)/, "the usual t90 tooltip is shown");
  assert.deepEqual(svg.children, lines);
  at(74, 150);
  plot.listeners.pointerleave({ pointerType: "mouse" });
  assert.ok(!lines[0].classes.has("is-picked") && !plotClasses.has("is-picking") && tip.hidden, "leaving with the mouse drops the pick");
  at(74, 150);
  plot.listeners.keydown({ key: "Escape", preventDefault() {} });
  assert.ok(!lines[0].classes.has("is-picked") && tip.hidden, "Esc drops the pick");
  plot.listeners.pointerdown({ clientX: 74, clientY: 114, pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked"), "a tap picks too");
  plot.listeners.pointerleave({ pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked"), "lifting a finger does not drop it");
  [...(app.documentEvents.pointerdown ?? [])].forEach((fn) => fn({ target: app.element("#mdr-table-scroll") }));
  assert.ok(!lines[1].classes.has("is-picked") && tip.hidden, "a tap outside the chart drops it");
  plot.listeners.pointerdown({ clientX: 74, clientY: 114, pointerType: "touch" });
  plot.listeners.keydown({ key: "ArrowRight", preventDefault() {} });
  assert.ok(!lines[1].classes.has("is-picked"), "the keyboard moves the cursor without picking a line");
  assert.match(tip.innerHTML, /t90 \(นาที:วินาที\)/);
});

// กราฟที่มีสองเส้น (id 1 ช้า · id 2 เร็ว) พร้อม SVG จำลอง · multi = ดูหลายวัน (id 1 = 2 พ.ย. · id 2 = 3 พ.ย.)
// geometry ที่กว้าง 564 px: ซ้าย 46 · plotW 504 · 1,800 วินาที · บน 22 · plotH 184 · yMax 10 → ที่ 100 วินาที: x = 74 · เส้นช้า 3.00 → y 150.8 · เส้นเร็ว 5.00 → y 114
async function pickChart({ multi = false, phone = false } = {}) {
  const rows = [
    { id: 1, machine_id: "111", test_date: multi ? "2026-11-02" : "2026-11-03", test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, t90_s: 160 },
    { id: 2, machine_id: "11<2>", test_date: "2026-11-03", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, t90_s: null },
  ];
  const slow = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.02));
  const fast = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.04));
  const every5 = (curve) => curve.filter((_, second) => second % 5 === 0);
  const app = setup(async (name) => (name === "app_lab_mdr_feed"
    ? { data: { formulas: [{ formula: "A2004" }], tests: rows, curve_date: "2026-11-03", curves: multi ? [{ id: 2, curve: fast }] : [{ id: 1, curve: slow }, { id: 2, curve: fast }] }, error: null }
    : { data: { step: 5, from: "2026-11-02", to: "2026-11-03", truncated: false, curves: [{ id: 1, curve: every5(slow) }, { id: 2, curve: every5(fast) }] }, error: null }));
  if (phone) { app.context.window.matchMedia = () => ({ matches: true }); app.context.window.innerHeight = 700; } // a 700 px tall phone: the plot is 406 px tall, 592 px wide (600 − 2 × 4)
  await app.open("module=mdr&part=F1&formula=A2004");
  const svg = { children: [], appendChild(node) { this.children = this.children.filter((item) => item !== node); this.children.push(node); }, insertBefore(node, ref) { this.children = this.children.filter((item) => item !== node); const at = ref ? this.children.indexOf(ref) : -1; if (at < 0) this.children.push(node); else this.children.splice(at, 0, node); }, getBoundingClientRect: () => (phone ? { left: 0, top: 0, width: 592, height: 406 } : { left: 0, top: 0, width: 564, height: 240 }) };
  svg.moves = 0;
  const append = svg.appendChild;
  svg.appendChild = function (node) { svg.moves += 1; return append.call(this, node); }; // a pick change moves the line to the top: counts the class/DOM work
  const makeLine = (id, day) => { const line = { id, classes: new Set(), dataset: { test: String(id), day }, parentNode: svg, classList: { add: (name) => line.classes.add(name), remove: (name) => line.classes.delete(name), toggle: (name, on) => (on ? line.classes.add(name) : line.classes.delete(name)) } }; Object.defineProperty(line, "nextSibling", { get: () => svg.children[svg.children.indexOf(line) + 1] ?? null }); return line; };
  const lines = [makeLine(1, rows[0].test_date), makeLine(2, rows[1].test_date)];
  svg.children = [...lines];
  const plot = app.element("#mdr-plot");
  const plotClasses = new Set();
  plot.classList = { toggle: (name, on) => (on ? plotClasses.add(name) : plotClasses.delete(name)) };
  plot.querySelectorAll = (selector) => (selector === ".lab-mdr-line" ? svg.children.length ? lines : [] : []);
  plot.querySelector = (selector) => (selector === "svg" ? svg : app.element(selector));
  // เหมือน SVG ใหม่หลังวาดใหม่: เส้นทั้งหมดกลับเป็นสถานะเริ่มต้น
  const fresh = () => { lines.forEach((line) => line.classes.clear()); plotClasses.clear(); svg.children = [...lines]; svg.moves = 0; };
  const legend = app.element("#mdr-legend");
  // ปุ่มเส้นของทั้งสองครั้ง: key = เส้นช้า (id 1) · กดปุ่ม = แสดงเฉพาะเส้นนั้น
  const makeKey = (row) => ({ dataset: { test: String(row.id), day: row.test_date }, listeners: {}, pressed: "true", addEventListener(name, fn) { this.listeners[name] = fn; }, getAttribute(name) { return name === "aria-pressed" ? this.pressed : null; }, setAttribute(name, value) { if (name === "aria-pressed") this.pressed = value; } });
  const key = makeKey(rows[0]);
  const fastKey = makeKey(rows[1]);
  legend.querySelectorAll = (selector) => (selector === ".lab-mdr-key" ? [key, fastKey] : []);
  const tip = app.element("#mdr-tip");
  tip.style = {};
  if (multi) {
    app.element("#mdr-curve-zoom").listeners.click({ target: { closest: () => ({ dataset: { range: "all" }, disabled: false }) } });
  } else {
    app.element("#mdr-formula").listeners.change({ target: { value: "A2004" } });
  }
  await flush();
  await flush();
  const move = (x, y, pointerType) => plot.listeners.pointermove({ clientX: x, clientY: y, pointerType });
  return { app, plot, plotClasses, svg, lines, tip, key, fastKey, fresh, move, strip: app.element("#mdr-strip"), at: (x, y, pointerType) => { move(x, y, pointerType); app.frame(); } };
}

test("MDR torque chart: pointermove runs the pick at most once per animation frame with the latest position; a tap does not wait", async () => {
  const { app, plot, svg, lines, tip, move, at } = await pickChart();
  const views = app.context.window.MNP_LAB_MDR_VIEWS;
  const original = views.nearestCurve;
  let searches = 0;
  views.nearestCurve = (...args) => { searches += 1; return original(...args); };
  svg.moves = 0;
  move(74, 118);
  move(74, 150);
  move(74, 114);
  assert.equal(app.pendingFrames(), 1, "three moves ask for one frame");
  assert.equal(searches, 0, "nothing is searched before the frame");
  assert.ok(!lines[1].classes.has("is-picked"));
  assert.equal(app.frame(), 1);
  assert.equal(searches, 1, "one search for the three moves");
  assert.ok(lines[1].classes.has("is-picked"), "the latest position (on the fast line) was used");
  assert.equal(svg.moves, 1);
  at(74, 116);
  at(74, 112);
  assert.equal(searches, 3, "one search per frame");
  assert.equal(svg.moves, 1, "the same line stays picked: no class or DOM change");
  // a tap picks immediately, and a move that was waiting for its frame is dropped
  at(74, 150);
  assert.ok(lines[0].classes.has("is-picked"));
  move(74, 150);
  plot.listeners.pointerdown({ clientX: 74, clientY: 114, pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked") && !lines[0].classes.has("is-picked"), "a tap picks without a frame");
  assert.equal(app.pendingFrames(), 0, "the tap took over the waiting move");
  // leaving cancels a move that is waiting: the frame must not bring the tooltip back
  move(74, 150);
  plot.listeners.pointerleave({ pointerType: "mouse" });
  assert.equal(app.frame(), 0);
  assert.ok(tip.hidden && !lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"));
});

test("MDR torque chart: a redraw (screen rotated, width changed) keeps the picked line by its test and second, never by the old pointer position", async () => {
  const { app, plot, plotClasses, svg, lines, tip, key, fresh, at } = await pickChart();
  at(74, 118);
  assert.ok(lines[1].classes.has("is-picked"));
  // the chart gets narrower and moves on the screen: the old clientX/clientY (74, 118) now point outside the chart
  fresh();
  plot.clientWidth = 400;
  svg.getBoundingClientRect = () => ({ left: 300, top: 0, width: 364, height: 240 });
  app.resize();
  assert.ok(lines[1].classes.has("is-picked") && !lines[0].classes.has("is-picked"), "the same test is picked again");
  assert.ok(plotClasses.has("is-picking"));
  assert.match(tip.innerHTML, /ID 11&lt;2&gt;/);
  assert.match(tip.innerHTML, /เวลา \(นาที:วินาที\)<b>1:40<\/b>/, "at the second the cursor was on");
  assert.match(tip.innerHTML, /แรงบิด<b>5\.00 dNm<\/b>/);
  // nothing was picked before the redraw: nothing is invented afterwards, whatever the old coordinates would hit
  plot.listeners.pointerleave({ pointerType: "mouse" });
  at(74, 30);
  assert.ok(!lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"));
  fresh();
  plot.clientWidth = 600;
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 564, height: 240 });
  app.resize();
  assert.ok(!lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked") && !plotClasses.has("is-picking"), "no pick before, no pick after");
  assert.match(tip.innerHTML, /t90 \(นาที:วินาที\)/);
  // the slow test's key button shows that line only, so the picked (fast) test is hidden: the pointer re-picks among the visible lines (the slow one is 20 px away),
  // and after a redraw the hidden test is not brought back, the pick that is on screen is kept
  at(74, 118);
  assert.ok(lines[1].classes.has("is-picked"));
  key.listeners.click();
  assert.ok(lines[1].classes.has("is-off") && !lines[1].classes.has("is-picked"), "hidden: not picked any more");
  assert.ok(lines[0].classes.has("is-picked"), "the nearest visible line is picked instead");
  fresh();
  lines[1].classes.add("is-off");
  plot.clientWidth = 400;
  app.resize();
  assert.ok(lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"), "the slow test is restored by its id, the hidden one is not");
  assert.doesNotMatch(tip.innerHTML, /ID 11&lt;2&gt;/);
  assert.match(tip.innerHTML, /ID 111/);
});

test("MDR torque chart: a key button shows only its line, more keys add lines, the last shown key brings every line back", async () => {
  const { lines, key, fastKey } = await pickChart();
  const off = () => lines.map((line) => line.classes.has("is-off"));
  assert.deepEqual(off(), [false, false]);
  key.listeners.click();
  assert.deepEqual(off(), [false, true], "the slow line only");
  assert.equal(key.pressed, "true");
  assert.equal(fastKey.pressed, "false");
  fastKey.listeners.click();
  assert.deepEqual(off(), [false, false], "a hidden line's key adds it");
  assert.equal(fastKey.pressed, "true");
  key.listeners.click();
  assert.deepEqual(off(), [false, true], "every line shown again: a key shows its line only");
  fastKey.listeners.click();
  assert.deepEqual(off(), [false, false]);
  fastKey.listeners.click();
  assert.deepEqual(off(), [true, false], "the fast line only");
  fastKey.listeners.click();
  assert.deepEqual(off(), [false, false], "the last shown line's key brings every line back, never an empty chart");
  assert.equal(key.pressed, "true");
  assert.equal(fastKey.pressed, "true");
  // several days: the same rule per day
  const many = await pickChart({ multi: true });
  many.fastKey.listeners.click();
  assert.deepEqual(many.lines.map((line) => line.classes.has("is-off")), [true, false], "3 Nov only");
});

test("MDR torque chart: the picked line's tooltip shows the date only when several days are drawn", async () => {
  const one = await pickChart();
  one.at(74, 118);
  assert.match(one.tip.innerHTML, /09:00/);
  assert.doesNotMatch(one.tip.innerHTML, /พ\.ย\./, "one day: the date is in the card heading");
  const many = await pickChart({ multi: true });
  many.at(74, 118);
  assert.ok(many.lines[1].classes.has("is-picked"));
  assert.match(many.tip.innerHTML, /3 พ\.ย\. 2569 · 09:00/, "several days: date and test time");
  many.at(74, 150);
  assert.match(many.tip.innerHTML, /2 พ\.ย\. 2569 · 08:00/);
});

test("MDR torque chart on a phone: the tooltip goes to the strip above the plot, the hint shows only while nothing is picked, the floating tooltip stays hidden", async () => {
  const wide = await pickChart();
  assert.equal(wide.strip.innerHTML, "", "wide screens: the strip stays empty");
  wide.at(74, 114);
  assert.equal(wide.strip.innerHTML, "");
  assert.equal(wide.tip.hidden, false, "wide screens: the floating tooltip as before");
  const { app, plot, strip, tip, lines, plotClasses, key, at } = await pickChart({ phone: true });
  assert.match(strip.innerHTML, /^<span class="lab-mdr-strip-hint">แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน<\/span>$/, "nothing picked: the hint, once");
  assert.match(app.element("#mdr-plot").innerHTML, /height="406"/, "the SVG follows the phone height (58% of 700)");
  // geometry at 592 px wide, 406 px tall: left 36, plotW 546, top 22, plotH 350, 1,800 s, yMax 10 → at 100 s: x 66.3 · fast line 5.00 → y 197 · slow line 3.00 → y 267
  at(66, 197, "touch");
  assert.ok(lines[1].classes.has("is-picked") && plotClasses.has("is-picking"));
  assert.match(strip.innerHTML, /ID 11&lt;2&gt;/);
  assert.match(strip.innerHTML, /นาทีที่<span class="lab-mdr-unit"> \(นาที:วินาที\)<\/span><b>1:40<\/b>/);
  assert.equal(strip.innerHTML.split('class="lab-mdr-strip-line"').length - 1, 2, "a picked line is always two lines");
  assert.doesNotMatch(strip.innerHTML, /แตะหรือชี้/, "the hint is gone while a line is picked");
  assert.equal(tip.hidden, true, "nothing floats over the curves");
  at(66, 267, "touch");
  assert.ok(lines[0].classes.has("is-picked"));
  assert.match(strip.innerHTML, /ID 111/);
  assert.match(strip.innerHTML, /t90<b>2:40<\/b>/);
  // a tap away from every line (even for a finger) clears the pick and brings the hint back, not the t90 list
  plot.listeners.pointerdown({ clientX: 66, clientY: 40, pointerType: "touch" });
  assert.ok(!lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked") && !plotClasses.has("is-picking"));
  assert.match(strip.innerHTML, /แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน/);
  assert.doesNotMatch(strip.innerHTML, /t90 \(นาที:วินาที\)/);
  assert.equal(tip.hidden, true);
  // lifting the finger keeps the pick (pointerleave only drops it for a mouse); a tap outside the chart drops it
  at(66, 197, "touch");
  plot.listeners.pointerleave({ pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked"));
  [...(app.documentEvents.pointerdown ?? [])].forEach((fn) => fn({ target: app.element("#mdr-table-scroll") }));
  assert.ok(!lines[1].classes.has("is-picked"));
  assert.match(strip.innerHTML, /แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน/);
  // the keyboard on a phone-sized window (a desktop zoomed to 200%): no line is picked, but the strip is still useful, in the same two lines:
  // the minute under the cursor, then how many curves are shown there and their torque range (never the t90 list)
  plot.listeners.keydown({ key: "ArrowRight", preventDefault() {} });
  assert.equal(strip.innerHTML.split('class="lab-mdr-strip-line"').length - 1, 2, "two lines, as for a picked line");
  assert.match(strip.innerHTML, /นาทีที่<span class="lab-mdr-unit"> \(นาที:วินาที\)<\/span><b>0:10<\/b>/, "the cursor moved 10 s");
  assert.match(strip.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /เส้น 2 แรงบิด 1\.20–1\.40 dNm/, "both curves are shown; at 10 s: slow 1.20, fast 1.40");
  assert.doesNotMatch(strip.innerHTML, /แตะหรือชี้|t90/, "no hint, no t90 list once the keyboard has moved the cursor");
  assert.ok(!lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"), "the keyboard picks no line");
  assert.equal(tip.hidden, true, "nothing floats over the curves");
  plot.listeners.keydown({ key: "PageUp", preventDefault() {} });
  assert.match(strip.innerHTML, /<b>1:10<\/b>/, "PageUp moves a minute");
  // the slow curve's key button shows only that curve: the summary follows the visible curves only
  key.listeners.click();
  assert.match(strip.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /เส้น 1 แรงบิด 2\.40 dNm/, "only the slow curve is left: one value, at 70 s slow = 2.40");
  // Esc / a tap away drop the cursor: the hint is back, and a tap elsewhere is not treated as the keyboard
  plot.listeners.keydown({ key: "Escape", preventDefault() {} });
  assert.match(strip.innerHTML, /แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน/);
  plot.listeners.keydown({ key: "ArrowRight", preventDefault() {} });
  plot.listeners.pointerdown({ clientX: 66, clientY: 40, pointerType: "touch" });
  assert.match(strip.innerHTML, /แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน/, "a finger away from every line after the keyboard: the hint, not the keyboard summary");
  plot.listeners.pointerup({});
  // turned wide again: the strip empties
  app.context.window.matchMedia = () => ({ matches: false });
  plot.clientWidth = 700;
  app.resize();
  assert.equal(strip.innerHTML, "");
});

test("MDR torque chart on a phone: a finger picks within 40 screen px, a mouse still needs 24, and a dragged finger keeps updating the pick", async () => {
  const { svg, strip, lines, at, plot } = await pickChart({ phone: true });
  // both curves are flat at 8.0 after 350 s: y 92 from x 142 on; x 300 = 870 s. Distances below are straight down from that line
  at(300, 92 + 35, "mouse");
  assert.ok(!lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"), "a mouse needs to be within 24 px");
  at(300, 92 + 35, "touch");
  assert.ok(lines[0].classes.has("is-picked"), "a finger reaches 40 px (identical lines: the first drawn)");
  at(300, 40, "touch");
  assert.ok(!lines[0].classes.has("is-picked"), "far from every line: nothing picked");
  at(300, 92 + 39, "pen");
  assert.ok(lines[0].classes.has("is-picked"), "a pen counts as a finger");
  at(300, 40, "touch");
  at(300, 92 + 43, "pen");
  assert.ok(!lines[0].classes.has("is-picked"), "43 px is outside 40");
  // dragging along the slow line: every move re-picks and the strip follows the second under the finger (1:40 → 4:37)
  at(66, 267, "touch");
  assert.ok(lines[0].classes.has("is-picked"));
  assert.match(strip.innerHTML, /นาทีที่<span class="lab-mdr-unit"> \(นาที:วินาที\)<\/span><b>1:40<\/b>/);
  at(120, 143, "touch");
  assert.ok(lines[0].classes.has("is-picked"));
  assert.match(strip.innerHTML, /นาทีที่<span class="lab-mdr-unit"> \(นาที:วินาที\)<\/span><b>4:37<\/b>/, "the drag moved the pick along the curve");
  plot.listeners.pointerleave({ pointerType: "touch" });
  // the SVG is shown at half its drawn size (296 px for 592 chart units): 40 screen px = 80 chart units
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 296, height: 203 });
  at(150, 3.5, "touch"); // chart y 7 = 85 units above the flat line: out of reach
  assert.ok(!lines[0].classes.has("is-picked"));
  at(150, 11.5, "touch"); // chart y 23 = 69 units (34.5 screen px) above the line
  assert.ok(lines[0].classes.has("is-picked"), "the radius follows the screen size, not the chart units");
  at(150, 11.5, "mouse");
  assert.ok(!lines[0].classes.has("is-picked"), "a mouse keeps 24 chart units");
});

test("MDR torque chart on a phone: a touch the browser cancels (a page scroll that started on the plot) puts back what was picked before it; a mouse and a finished touch do not", async () => {
  const { app, plot, strip, lines, plotClasses, at } = await pickChart({ phone: true });
  const text = () => strip.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  // geometry at 592 px wide, 406 px tall: at 100 s the fast line is y 197 and the slow line y 267
  at(66, 197, "touch");
  assert.ok(lines[1].classes.has("is-picked"));
  plot.listeners.pointerup({ pointerType: "touch" });
  // a finger lands on the slow line (picked at once), then the browser takes the gesture for a vertical scroll
  plot.listeners.pointerdown({ clientX: 66, clientY: 267, pointerType: "touch" });
  assert.ok(lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"));
  plot.listeners.pointercancel({ pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked") && !lines[0].classes.has("is-picked"), "the line that was picked before the touch is picked again");
  assert.ok(plotClasses.has("is-picking"), "the other lines stay dimmed for that pick only");
  assert.match(text(), /ID 11<2>|ID 11&lt;2&gt;/);
  assert.match(strip.innerHTML, /<b>1:40<\/b>/, "at the same second as before");
  plot.listeners.pointercancel({ pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked"), "a second cancel with nothing to put back changes nothing");
  // nothing was picked before the touch: the cancel leaves nothing picked and the hint is back
  [...(app.documentEvents.pointerdown ?? [])].forEach((fn) => fn({ target: app.element("#mdr-table-scroll") }));
  assert.ok(!lines[1].classes.has("is-picked") && !plotClasses.has("is-picking"));
  plot.listeners.pointerdown({ clientX: 66, clientY: 197, pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked") && plotClasses.has("is-picking"));
  plot.listeners.pointercancel({ pointerType: "pen" });
  assert.ok(!lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked") && !plotClasses.has("is-picking"), "no pick before, no pick after (a pen counts as a finger)");
  assert.match(strip.innerHTML, /แตะหรือชี้ที่เส้นเพื่อดูว่าเป็นครั้งไหน/);
  // a touch that ended normally keeps its pick even if a cancel arrives later; a mouse never restores
  plot.listeners.pointerdown({ clientX: 66, clientY: 197, pointerType: "touch" });
  plot.listeners.pointerup({ pointerType: "touch" });
  plot.listeners.pointercancel({ pointerType: "touch" });
  assert.ok(lines[1].classes.has("is-picked"), "pointerup finished the gesture");
  plot.listeners.pointerdown({ clientX: 66, clientY: 267, pointerType: "mouse" });
  plot.listeners.pointercancel({ pointerType: "mouse" });
  assert.ok(lines[0].classes.has("is-picked"), "a mouse has no scroll gesture to cancel");
  // a move that was waiting for its frame must not undo the restore
  plot.listeners.pointerup({ pointerType: "mouse" });
  plot.listeners.pointerdown({ clientX: 66, clientY: 197, pointerType: "touch" });
  plot.listeners.pointermove({ clientX: 66, clientY: 267, pointerType: "touch" });
  plot.listeners.pointercancel({ pointerType: "touch" });
  assert.equal(app.pendingFrames(), 0, "the waiting move is dropped");
  assert.ok(lines[0].classes.has("is-picked") && !lines[1].classes.has("is-picked"), "back to the slow line that was picked before");
});

test("MDR formula page: crossing the 640 px breakpoint repaints the month labels, the legend fold and the chart without another read, and the listener leaves with the page", async () => {
  const rows = [
    { id: 20, machine_id: "9", test_date: "2026-10-20", test_time: "08:00", set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, t90_s: 160 },
    ...Array.from({ length: 10 }, (_, index) => ({ id: index + 1, machine_id: String(100 + index), test_date: "2026-11-03", test_time: `0${index}:00`, set_minutes: 30, temperature_c: 155, ml: 1, mh: 8, t90_s: 160 })),
  ];
  const curve = Array.from({ length: 1801 }, (_, second) => Math.min(8, 1 + second * 0.02));
  const app = setup(async () => ({ data: { formulas: [{ formula: "A2004" }], tests: rows, curve_date: "2026-11-03", curves: rows.slice(1).map((row) => ({ id: row.id, curve })) }, error: null }));
  const mql = { matches: true, handlers: [], addEventListener(type, fn) { if (type === "change") this.handlers.push(fn); }, removeEventListener(type, fn) { this.handlers = this.handlers.filter((item) => item !== fn); } };
  const fire = (matches) => { mql.matches = matches; [...mql.handlers].forEach((fn) => fn({ matches })); };
  app.context.window.matchMedia = () => mql;
  await app.open("module=mdr&part=F1&formula=A2004");
  const from = app.element("#mdr-curve-date-from");
  const trendFrom = app.element("#mdr-month-from");
  const legend = app.element("#mdr-legend");
  const plot = app.element("#mdr-plot");
  assert.equal(mql.handlers.length, 1, "one listener for the page");
  assert.equal(from.innerHTML, "", "the torque chart picks days from a calendar, there are no month labels to repaint");
  assert.equal(from.value, "2026-11-03", "the date field shows the day drawn");
  assert.match(trendFrom.innerHTML, /พ\.ย\. 69</);
  assert.doesNotMatch(legend.innerHTML, /keys-toggle/, "phone: one row of chips, no fold");
  assert.match(plot.innerHTML, /height="348"/, "phone: the chart height follows the screen (58% of the 600 px default)");
  const reads = app.calls.length;
  fire(false);
  assert.match(trendFrom.innerHTML, /พ\.ย\. 2569</);
  assert.match(legend.innerHTML, /keys-toggle/, "wide: ten keys fold behind one button");
  assert.match(plot.innerHTML, /height="240"/, "wide: the chart is drawn again with the wide height");
  assert.equal(app.element("#mdr-strip").innerHTML, "", "wide: no strip");
  fire(true);
  assert.doesNotMatch(legend.innerHTML, /keys-toggle/);
  assert.match(plot.innerHTML, /height="348"/);
  assert.match(app.element("#mdr-strip").innerHTML, /แตะหรือชี้ที่เส้น/, "phone: the hint is back");
  assert.equal(app.calls.length, reads, "no new read of the database");
  // another formula in the same page replaces the page: its watcher replaces the old one
  app.element("#mdr-formula").listeners.change({ target: { value: "A2004" } });
  await flush();
  await flush();
  assert.equal(mql.handlers.length, 1, "the replaced page's listener is gone, the new one is there");
  await app.open("module=mdr&part=F2"); // a page without charts
  assert.equal(mql.handlers.length, 0, "leaving the page removes the listener");
});
