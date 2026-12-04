import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

// แท็บ "แดชบอร์ด" ของใบสั่งงาน IT: กติกาแท็บ/หน้าแรกตามสิทธิ์ (itwo-model.js), HTML ของแดชบอร์ด (itwo-dashboard-pages.js) และการต่อ RPC (module-itwo.js)
// ตัวช่วยช่วงเวลา/กราฟกลางทดสอบที่ office-dashboard.test.mjs
const require = createRequire(import.meta.url);
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const flush = () => new Promise((resolve) => setImmediate(resolve));
const plain = (value) => JSON.parse(JSON.stringify(value));
const visibleText = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const params = (query) => new URLSearchParams(query);

/* ---------- ข้อมูลตัวอย่างตามสัญญา app_itwo_dashboard ---------- */
const DASH = {
  range: { from: "2026-03-01", to: "2026-03-31", bucket: "day", is_test: false },
  totals: {
    created: 6, urgent: 1,
    by_status: { pending_dept: 2, pending_it_mgr: 0, approved: 1, in_progress: 3, need_info: 0, it_closed: 1, received: 1, rejected: 1, cancelled: 0 },
    waiting_approval: 2, open: 4, delivered_in_range: 3, received_in_range: 2,
  },
  by_type: [{ key: "design", count: 5, finished: 1 }, { key: "system_access", count: 0, finished: 0 }, { key: "misc", count: 1, finished: 0 }],
  by_department: [{ department_id: "d1", code: "ZDA", name_th: "ออกแบบ <b>", count: 5, finished: 1 }, { department_id: "d2", code: "MK", name_th: "การตลาด", count: 1, finished: 0 }],
  series: [
    { bucket_start: "2026-03-01", bucket_end: "2026-03-01", created: 2, delivered: 0, received: 0 },
    { bucket_start: "2026-03-02", bucket_end: "2026-03-02", created: 4, delivered: 3, received: 2 },
  ],
  performance: { delivered: 3, with_work_minutes: 3, avg_work_minutes: 283, median_work_minutes: 100, on_time: 2, late: 1 },
  rework: { rounds: 1, orders: 1 },
  questions: { asked: 1, answered: 1, orders: 1 },
};
const EMPTY = {
  range: { from: "2026-03-01", to: "2026-03-31", bucket: "day", is_test: false },
  totals: { created: 0, urgent: 0, by_status: {}, waiting_approval: 0, open: 0, delivered_in_range: 0, received_in_range: 0 },
  by_type: [{ key: "design", count: 0, finished: 0 }, { key: "system_access", count: 0, finished: 0 }, { key: "misc", count: 0, finished: 0 }],
  by_department: [], series: [{ bucket_start: "2026-03-01", bucket_end: "2026-03-01", created: 0, delivered: 0, received: 0 }],
  performance: { delivered: 0, with_work_minutes: 0, avg_work_minutes: null, median_work_minutes: null, on_time: 0, late: 0 },
  rework: { rounds: 0, orders: 0 }, questions: { asked: 0, answered: 0, orders: 0 },
};

/* ---------- ตัวโมดูลในคอนเท็กซ์จำลอง (ไม่มี DOM จริง) ---------- */
function el(props = {}) {
  const listeners = {};
  const node = { dataset: {}, style: {}, hidden: false, disabled: false, isConnected: true, value: "", checked: false, innerHTML: "", listeners, classList: { add() {}, remove() {}, toggle() {} }, addEventListener(type, handler) { (listeners[type] ??= []).push(handler); }, focus() {}, scrollIntoView() {}, querySelector: () => null, querySelectorAll: () => [] };
  return Object.defineProperties(node, Object.getOwnPropertyDescriptors(props));
}

function world({ role, dashboard = () => DASH, withDashboardScripts = true, pageClass = "" } = {}) {
  const calls = { rpc: [], loading: 0, renderRoutes: 0, swaps: [] };
  const rpcFail = new Map();
  let painted = "";
  let currentParams = params("");
  const handlers = {
    app_itwo_my_role: () => role,
    app_itwo_list_mine: () => [],
    app_itwo_pending_count: () => 0,
    app_itwo_list_it: () => [],
    app_itwo_list_pending_approvals: () => [],
    app_itwo_dashboard: (args) => dashboard(args),
  };
  const context = vm.createContext({});
    // กรอบหน้าจำลอง: จำว่ามีหน้าของโมดูลอยู่บนจอไหม (วาดทั้งหน้า = มี · วาดโครงโหลด = ไม่มี) และจดทุกครั้งที่สลับเฉพาะกรอบหน้า (swaps)
    const live = { page: false };
    const pageDocument = pageClass ? {
      activeElement: null, body: {},
      querySelector: (selector) => (live.page && [`.${pageClass}`, `#main-content .${pageClass}`].includes(selector)
        ? { classList: { toggle(name, on) { if (name === "is-loading") calls.dim = on ? (calls.dim ?? 0) + 1 : calls.dim; } }, setAttribute() {}, removeAttribute() {}, contains: () => false, replaceWith(next) { calls.swaps.push(next.html); painted = next.html; } }
        : null),
      querySelectorAll: () => [],
      createElement: () => { const template = { html: "", set innerHTML(value) { template.html = value; }, content: { querySelector: (selector) => (selector === `.${pageClass}` ? { html: template.html } : null) } }; return template; },
    } : null;
  Object.assign(context, {
    window: context, console, setTimeout, clearTimeout, URLSearchParams, Intl, Date, Number, Object, Promise, Array, JSON, Math, Set, Map, String, Boolean,
    document: pageDocument ?? { querySelector: () => null, querySelectorAll: () => [] },
    location: { hash: "" }, app: { set innerHTML(value) { painted = value; live.page = Boolean(pageClass) && value.includes(`class="${pageClass}"`); }, get innerHTML() { return painted; } },
    state: { employee: { id: "me" }, sandbox: null },
    sb: {
      async rpc(name, args) {
        calls.rpc.push({ name, args: plain(args ?? {}) });
        if (rpcFail.has(name)) { const error = rpcFail.get(name); rpcFail.delete(name); return { data: null, error }; }
        try { return { data: plain(await handlers[name](args ?? {})), error: null }; } catch (error) { return { data: null, error }; }
      },
    },
    shell: (html) => html, bindShell() {}, loadingShell() { calls.loading += 1; live.page = false; }, renderNotFound() { calls.notFound = (calls.notFound ?? 0) + 1; },
    showToast() {}, friendlyError: (error) => String(error?.message), confirmDialog: async () => true, textPromptDialog: async () => "", setFormBusy() {}, setButtonBusy() {},
    renderRoute: async () => { calls.renderRoutes += 1; await context.window.MNP_ITWO.render(currentParams); },
    escapeHtml: (value) => String(value ?? ""), formatDate: (value) => String(value),
  });
  context.window.MNP_ERROR_LOG = { report() {} };
  context.window.MNP_FORM_STEPS = { clearFieldError() {}, clearFieldErrors() {}, showFieldErrors() {}, validate: () => [] };
  const files = ["modules/office-home.js", "modules/date-picker.js"];
  if (withDashboardScripts) files.push("modules/office-dashboard.js");
  files.push("modules/itwo-model.js", "modules/itwo-pages.js");
  if (withDashboardScripts) files.push("modules/itwo-dashboard-pages.js");
  files.push("modules/module-itwo.js");
  for (const file of files) vm.runInContext(read(file), context);
  return {
    calls, rpcFail, context, handlers,
    get html() { return painted; },
    get hash() { return context.location.hash; },
    names: () => calls.rpc.map((call) => call.name),
    last: (name) => [...calls.rpc].reverse().find((call) => call.name === name),
    async open(query = "") {
      currentParams = params(query);
      await context.window.MNP_ITWO.render(currentParams);
      await flush();
    },
  };
}

const IT_ADMIN = { employee_id: "e1", is_it_admin: true, is_it_approver: false, can_view_dashboard: true };
const GM = { employee_id: "e2", is_it_admin: false, is_it_approver: false, can_view_dashboard: true };
const STAFF = { employee_id: "e3", is_it_admin: false, is_it_approver: false, can_view_dashboard: false };
const OLD_DB = { employee_id: "e4", is_it_admin: false, is_it_approver: false }; // ยังไม่ apply migration: ไม่มีคีย์ can_view_dashboard

/* ---------- model: แท็บและหน้าแรก ---------- */
const sandbox = () => { const ctx = vm.createContext({}); Object.assign(ctx, { window: ctx, URLSearchParams, Intl, console }); return ctx; };
const model = (() => { const ctx = sandbox(); vm.runInContext(read("modules/itwo-model.js"), ctx); return ctx.window.MNP_ITWO_MODEL; })();

test("dashboard tab comes first for a dashboard viewer only; the key must be a real boolean from the database", () => {
  const keys = (role) => plain(model.visibleTabs(role).map((tab) => tab.key));
  assert.deepEqual(keys(IT_ADMIN), ["dashboard", "mine", "it", "settings"]);
  assert.deepEqual(keys(GM), ["dashboard", "mine"], "a general manager who is not on the IT team sees just the dashboard and their own orders");
  assert.deepEqual(keys(STAFF), ["mine"]);
  assert.deepEqual(keys(OLD_DB), ["mine"], "no key = migration not applied = no tab");
  assert.deepEqual(keys({ can_view_dashboard: "true" }), ["mine"], "a truthy string is not enough");
  assert.deepEqual(keys(null), ["mine"]);
  assert.equal(model.visibleTabs(IT_ADMIN)[0].label, "แดชบอร์ด");
  assert.equal(model.canViewDashboard(GM), true);
  assert.equal(model.canViewDashboard(OLD_DB), false);
});

test("landing view: no 'view' = dashboard for a viewer, 'ใบของฉัน' for everyone else; an explicit view is respected", () => {
  assert.equal(model.landingView(params("module=work-order"), IT_ADMIN), "dashboard");
  assert.equal(model.landingView(params("module=work-order&view=mine"), IT_ADMIN), "mine");
  assert.equal(model.landingView(params("module=work-order&view=it"), IT_ADMIN), "it");
  assert.equal(model.landingView(params("module=work-order"), STAFF), "mine");
  assert.equal(model.landingView(params("module=work-order"), OLD_DB), "mine");
  assert.equal(model.landingView(params("module=work-order&view=dashboard"), STAFF), "dashboard", "the URL is read as is; viewAllowed turns the user back");
  assert.equal(model.viewAllowed("dashboard", STAFF), false);
  assert.equal(model.viewAllowed("dashboard", OLD_DB), false);
  assert.equal(model.viewAllowed("dashboard", GM), true);
  assert.equal(model.readView(params("view=dashboard")), "dashboard");
});

test("tab links: 'ใบของฉัน' of a viewer carries view=mine, the dashboard tab keeps the range keys, others are unchanged", () => {
  assert.equal(model.tabUrl("mine", IT_ADMIN), "#/office?module=work-order&view=mine");
  assert.equal(model.tabUrl("mine", STAFF), "#/office?module=work-order");
  assert.equal(model.tabUrl("it", IT_ADMIN), "#/office?module=work-order&view=it");
  assert.equal(model.tabUrl("dashboard", IT_ADMIN), "#/office?module=work-order&view=dashboard");
  assert.equal(model.workOrderUrl("dashboard", { range: "week", at: "2026-03-02" }), "#/office?module=work-order&view=dashboard&range=week&at=2026-03-02");
  assert.equal(model.mineUrl(GM), "#/office?module=work-order&view=mine");
});

/* ---------- หน้า (HTML) ---------- */
const DP = (() => {
  const ctx = sandbox();
  for (const file of ["modules/date-picker.js", "modules/office-dashboard.js", "modules/itwo-model.js", "modules/itwo-dashboard-pages.js"]) vm.runInContext(read(file), ctx);
  return { pages: ctx.window.MNP_ITWO_DASHBOARD_PAGES, od: ctx.window.MNP_OFFICE_DASHBOARD };
})();
const render = (data, query = "range=month&at=2026-03-10", extra = {}) => {
  const range = DP.od.readRange(params(query), "2026-12-03");
  return DP.pages.dashboardPage({ data, range, today: "2026-12-03", hrefOf: (q) => model.workOrderUrl("dashboard", q), width: 640, ...extra });
};

test("the dashboard shows the hero numbers, smooth-curve trend, type donut, four gradient cards, department timeline and type table", () => {
  const html = render(DASH);
  const text = visibleText(html);
  assert.ok(html.includes('<div class="od-figure"><span class="od-figure-label">ใบเข้า</span><strong class="od-figure-value">6</strong>'));
  assert.ok(html.includes('<div class="od-figure"><span class="od-figure-label">จบงาน</span><strong class="od-figure-value">2</strong>'));
  assert.ok(text.includes("IT ส่งงาน 3 ใบ"));
  // ตัวเลขย่อย 4 ช่อง: กำลังทำ 3 · รออนุมัติ 2 · งานด่วน 1 · ตรงเวลา 67% (2 ใบ)
  for (const [label, value] of [["กำลังทำ", "3"], ["รออนุมัติ", "2"], ["งานด่วน", "1"]]) assert.ok(html.includes(`<strong class="od-sub-value">${value}</strong><span class="od-sub-label">${label}</span>`), label);
  assert.ok(html.includes('<strong class="od-sub-value">67%</strong><span class="od-sub-label">ส่งงานตรงเวลา (2 ใบ)</span>'));
  assert.ok(html.includes("od-hero") && html.includes("od-filter is-embedded"), "the range tabs live inside the hero card");
  assert.ok(!html.includes('<section class="card od-filter"'), "no separate filter card");
  assert.equal((html.match(/<path class="od-curve-line/g) ?? []).length, 2, "created and finished curves");
  assert.equal((html.match(/<path class="od-area/g) ?? []).length, 2, "each curve has a gradient area under it");
  assert.ok(html.includes("<polyline") === false && text.includes("ใบเข้า") && text.includes("จบงาน"));
  assert.ok(html.includes("od-donut") && html.includes("แยกตามประเภทงาน"));
  assert.equal((html.match(/class="od-seg od-p/g) ?? []).length, 2, "design 5 + misc 1 (zero types are skipped)");
  assert.ok(text.includes("83%") && text.includes("17%"));
  assert.ok(text.includes("งานออกแบบ") && text.includes("เบ็ดเตล็ดอื่นๆ"));
  assert.equal((html.match(/class="od-gcard is-/g) ?? []).length, 4, "four gradient cards");
  for (const tone of ["pink", "purple", "sky", "amber"]) assert.ok(html.includes(`od-gcard is-${tone}`), tone);
  assert.ok(html.includes("แนวโน้มใบส่งงาน") && html.includes("แนวโน้มใบเข้า"), "mini charts name the series they draw");
  assert.ok(html.includes("od-mini"), "each gradient card has a tiny chart");
  // เวลาทำงานใช้ตัวจัดรูปแบบเดิม (1 วัน = 8 ชม.): 283 นาที = 0 วัน 4 ชม. 43 นาที · 100 นาที = 0 วัน 1 ชม. 40 นาที
  assert.ok(text.includes("0 วัน 4 ชม. 43 นาที"));
  assert.ok(text.includes("มัธยฐาน 0 วัน 1 ชม. 40 นาที"));
  assert.ok(text.includes("33% ของใบที่ส่งงาน"), "late 1 of 3");
  assert.ok(text.includes("รอบขอแก้ไขงาน") && text.includes("ถามผู้แจ้ง"));
  assert.ok(html.includes("ออกแบบ &lt;b&gt;"), "department names are shown as escaped text");
  assert.ok(!html.includes("ออกแบบ <b>"), "never raw HTML");
  assert.ok(html.includes("od-timeline") && html.includes("od-stat-table") && html.includes("od-pill is-"));
  assert.ok(text.includes("สถิติตามประเภทงาน") && text.includes("17%") && text.includes("20%"), "finish rate per type: design 1/5, misc 0/1");
  assert.ok(text.includes("กำลังดำเนินการ 3"), "status pills");
  assert.ok(html.includes("ดูตัวเลขของกราฟเป็นตาราง"), "the chart numbers are also available as a table");
  assert.ok(html.includes("od-row-top") && html.includes("od-row-bottom") && html.includes("od-board"));
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

test("many departments: the timeline shows the first eight and a table lists them all", () => {
  const many = { ...DASH, by_department: Array.from({ length: 11 }, (_, i) => ({ department_id: `d${i}`, code: `C${i}`, name_th: `แผนก${i}`, count: 20 - i, finished: i })) };
  const html = render(many);
  assert.equal((html.match(/class="od-tl-item"/g) ?? []).length, 8);
  assert.ok(visibleText(html).includes("แสดง 8 จาก 11 แผนก"));
  assert.ok(html.includes("แผนก10 (C10)"), "the fallback table has every department");
});

test("an empty period shows empty-state text instead of blank charts and does not divide by zero", () => {
  const html = render(EMPTY);
  const text = visibleText(html);
  assert.ok(text.includes("ไม่มีข้อมูลในช่วงนี้"));
  assert.ok(text.includes("ยังไม่มีใบที่ส่งงานในช่วงนี้"));
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  assert.ok(!html.includes("<polyline") && !html.includes("od-curve-line") && !html.includes("od-seg "), "no chart, no donut");
  assert.equal((html.match(/class="od-gcard is-/g) ?? []).length, 4, "the gradient cards still show zero/dash values");
  assert.ok(html.includes('<strong class="od-sub-value">—</strong><span class="od-sub-label">ส่งงานตรงเวลา</span>'));
});

test("a long window with a single bucket and an all-same series still renders (no NaN paths)", () => {
  const one = { ...DASH, series: [{ bucket_start: "2026-03-01", bucket_end: "2026-03-31", created: 3, delivered: 3, received: 3 }] };
  const html = render(one);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  assert.ok(html.includes("od-curve-line"));
});

test("test-mode note and load error: the filter bar stays, the error has a retry button", () => {
  assert.ok(visibleText(render({ ...DASH, range: { ...DASH.range, is_test: true } })).includes("โหมดทดสอบ"));
  const failed = render(null, "range=week", { error: "โหลดไม่ได้" });
  assert.ok(failed.includes("od-filter") && failed.includes("โหลดไม่ได้") && failed.includes('id="itwo-retry"'));
});

/* ---------- โมดูล: เรียก RPC ตามสิทธิ์ ---------- */
test("a dashboard viewer lands on the dashboard, with the range from the URL sent to the RPC", async () => {
  const w = world({ role: IT_ADMIN });
  await w.open("module=work-order&range=month&at=2026-03-10");
  assert.deepEqual(w.last("app_itwo_dashboard").args, { p_from: "2026-03-01", p_to: "2026-03-31", p_bucket: "day" });
  assert.match(w.html, /aria-current="page" href="#\/office\?module=work-order&amp;view=dashboard">แดชบอร์ด/);
  assert.ok(w.html.indexOf("แดชบอร์ด") < w.html.indexOf("ใบของฉัน"), "dashboard tab first");
  assert.ok(w.html.includes('href="#/office?module=work-order&amp;view=mine"'), "'ใบของฉัน' is explicit so it does not bounce back to the dashboard");
  await w.open("view=dashboard&range=quarter&at=2026-05-05");
  assert.deepEqual(w.last("app_itwo_dashboard").args, { p_from: "2026-04-01", p_to: "2026-06-30", p_bucket: "week" });
  await w.open("view=dashboard&range=custom&from=2025-01-01&to=2026-03-01");
  assert.deepEqual(w.last("app_itwo_dashboard").args, { p_from: "2025-01-01", p_to: "2026-03-01", p_bucket: "month" });
  assert.ok(!w.html.includes("od-custom-form") && w.html.includes("01/01/2568 – 01/03/2569"), "the custom range shows on the calendar button");
  await w.open("view=dashboard&range=custom&from=2026-05-01&to=2026-04-01");
  assert.ok(visibleText(w.html).includes("ช่วงวันที่ในลิงก์ไม่ถูกต้อง"), "a bad custom range falls back to the current month with a notice");
  assert.equal(w.last("app_itwo_dashboard").args.p_bucket, "day");
});

test("'view=mine' still shows the list for a viewer and does not read the dashboard", async () => {
  const w = world({ role: IT_ADMIN });
  await w.open("module=work-order&view=mine");
  assert.ok(!w.names().includes("app_itwo_dashboard"));
  assert.ok(w.names().includes("app_itwo_list_mine"));
  assert.match(w.html, /aria-current="page" href="#\/office\?module=work-order&amp;view=mine"/);
});

test("a general manager outside the IT team can enter the module and sees the dashboard + own orders", async () => {
  const w = world({ role: GM });
  await w.open("module=work-order");
  assert.ok(w.names().includes("app_itwo_dashboard"));
  assert.ok(!w.names().includes("app_itwo_list_it"), "no IT queue for a non-IT viewer");
  assert.match(w.html, /view=dashboard">แดชบอร์ด/);
  assert.doesNotMatch(w.html, />งาน IT</);
  assert.doesNotMatch(w.html, />ตั้งค่า</);
});

test("everyone else keeps today's behaviour: no dashboard tab, no dashboard call, the dashboard URL turns back to 'ใบของฉัน'", async () => {
  for (const role of [STAFF, OLD_DB]) {
    const w = world({ role });
    await w.open("");
    assert.deepEqual(w.names(), ["app_itwo_my_role", "app_itwo_list_mine"]);
    assert.doesNotMatch(w.html, /แดชบอร์ด/);
    const typed = world({ role });
    await typed.open("view=dashboard");
    assert.deepEqual(typed.names(), ["app_itwo_my_role"], "turned back before any data call");
    assert.equal(typed.hash, "#/office?module=work-order");
  }
});

test("if the dashboard scripts are missing the module still works as before (no tab, URL turns back)", async () => {
  const w = world({ role: IT_ADMIN, withDashboardScripts: false });
  await w.open("");
  assert.ok(!w.names().includes("app_itwo_dashboard"));
  assert.ok(w.names().includes("app_itwo_list_mine"));
  assert.doesNotMatch(w.html, /แดชบอร์ด/, "no dashboard tab even though the role may view it");
  assert.doesNotMatch(w.html, /view=mine/, "the 'mine' link is the plain one");
  await w.open("view=dashboard");
  assert.equal(w.hash, "#/office?module=work-order");
});

test("a failing dashboard call shows the message inside the tab (tabs stay, no whole-page error) and retry re-renders", async () => {
  const w = world({ role: IT_ADMIN });
  w.rpcFail.set("app_itwo_dashboard", Object.assign(new Error("เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้"), { code: "42501" }));
  await w.open("view=dashboard");
  assert.ok(visibleText(w.html).includes("เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้"));
  assert.ok(w.html.includes("view-tabs"), "tabs are still drawn");
  assert.ok(w.html.includes('id="itwo-retry"'));
});

test("the late card also says how many orders had the deadline extended by the requester (1.20); no key or zero shows nothing", () => {
  const withExt = visibleText(render({ ...DASH, extensions: { count: 3, orders: 2 } }));
  assert.ok(withExt.includes("33% ของใบที่ส่งงาน · ผู้แจ้งขยายเวลา 2 ใบ"));
  assert.ok(!visibleText(render(DASH)).includes("ผู้แจ้งขยายเวลา"), "old database without the key");
  assert.ok(!visibleText(render({ ...DASH, extensions: { count: 0, orders: 0 } })).includes("ผู้แจ้งขยายเวลา"), "zero");
});

/* ---------- เปลี่ยนช่วงเวลา/แท็บโดยไม่กระพริบ (itwo 1.22) ---------- */
const DAY = (day) => `module=work-order&view=dashboard&range=day&at=2026-03-${day}`;
test("changing the range keeps the page: no loading shell, a single swap, only the dashboard is asked again, and a range seen before comes back without a call", async () => {
  const w = world({ role: IT_ADMIN, pageClass: "itwo-page" });
  await w.open(DAY("04"));
  assert.equal(w.calls.loading, 1, "first draw: nothing on screen yet, the loading shell is fine");
  assert.equal(w.calls.swaps.length, 0, "first draw paints the whole page");
  const roleCalls = () => w.names().filter((name) => name === "app_itwo_my_role").length;
  const before = w.names().length;
  await w.open(DAY("05"));
  assert.equal(w.calls.loading, 1, "no skeleton while the next range loads");
  assert.equal(w.calls.swaps.length, 1, "the new page replaces the old one in a single swap");
  assert.deepEqual(w.names().slice(before), ["app_itwo_dashboard"], "role and tab numbers are reused, only the dashboard is asked");
  assert.equal(roleCalls(), 1);
  assert.ok(w.html.includes('title="วันที่ 05/03/2569"') && w.calls.dim >= 1, "the new range shows and the old page was marked as loading meanwhile");
  const dashboardCalls = () => w.names().filter((name) => name === "app_itwo_dashboard").length;
  assert.equal(dashboardCalls(), 2);
  await w.open(DAY("04"));
  assert.equal(dashboardCalls(), 2, "a range visited within a minute is served from the cache");
  assert.equal(w.calls.swaps.length, 2);
  assert.equal(w.calls.loading, 1);
});

test("a slow answer for an older range never overwrites the newer range", async () => {
  const w = world({ role: IT_ADMIN, pageClass: "itwo-page" });
  await w.open(DAY("04"));
  let release;
  w.handlers.app_itwo_dashboard = (args) => (args.p_from === "2026-03-06" ? new Promise((resolve) => { release = () => resolve(DASH); }) : DASH);
  const slow = w.context.window.MNP_ITWO.render(params(DAY("06"))); // กดช่วงที่ช้าก่อน
  await flush();
  await w.open(DAY("05")); // แล้วกดช่วงที่เร็วกว่าตามมา
  assert.ok(w.html.includes('title="วันที่ 05/03/2569"'));
  release();
  await slow;
  await flush();
  assert.ok(w.html.includes('title="วันที่ 05/03/2569"') && !w.html.includes('title="วันที่ 06/03/2569"'), "the late answer is dropped");
  assert.equal(w.calls.swaps.length, 1, "only the newer range was drawn");
});

test("failed answers are not cached, and visiting another tab clears the cache so numbers are fresh when you come back", async () => {
  const w = world({ role: IT_ADMIN, pageClass: "itwo-page" });
  await w.open(DAY("04"));
  w.rpcFail.set("app_itwo_dashboard", Object.assign(new Error("เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้"), { code: "42501" }));
  await w.open(DAY("05"));
  assert.ok(visibleText(w.html).includes("เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้น"));
  const count = () => w.names().filter((name) => name === "app_itwo_dashboard").length;
  assert.equal(count(), 2);
  await w.open(DAY("05"));
  assert.equal(count(), 3, "the failure was not remembered");
  assert.ok(!visibleText(w.html).includes("เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้น"));
  await w.open("module=work-order&view=mine");
  assert.equal(w.calls.loading, 1, "switching tabs also keeps the page instead of showing the loading shell");
  assert.ok(w.names().includes("app_itwo_list_mine"));
  await w.open(DAY("04"));
  assert.equal(count(), 4, "back on the dashboard the cache was cleared, so the numbers are read again");
});

test("another account or persona gets the whole page again (the menu and the test-mode bar belong to the account) and never sees the other's cache", async () => {
  const w = world({ role: IT_ADMIN, pageClass: "itwo-page" });
  await w.open(DAY("04"));
  w.context.state.employee = { id: "someone-else" };
  const before = w.calls.loading;
  await w.open(DAY("04"));
  assert.equal(w.calls.loading, before + 1, "full draw for a different account");
  assert.equal(w.names().filter((name) => name === "app_itwo_dashboard").length, 2, "the cache is per account");
});

test("without a page on screen (first visit, after the order or print view) the module still draws the whole page like before", async () => {
  const w = world({ role: IT_ADMIN, pageClass: "itwo-page" });
  await w.open(DAY("04"));
  w.context.window.document; // เปิดแล้ว
  await w.open("module=work-order&view=it");
  assert.equal(w.calls.swaps.length, 1);
  // หน้าอื่นมาวาดทับ (เช่น ใบ/หน้าอื่นของระบบ) = ไม่มีกรอบหน้าของโมดูลแล้ว
  w.context.app.innerHTML = "<p>หน้าอื่น</p>";
  const loading = w.calls.loading;
  await w.open(DAY("04"));
  assert.equal(w.calls.loading, loading + 1, "the page is gone, so the loading shell and a whole-page draw are used");
  assert.equal(w.calls.swaps.length, 1);
});
