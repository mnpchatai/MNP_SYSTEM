import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// แท็บ "แดชบอร์ด" ของใบแจ้งซ่อม: กติกาแท็บ/หน้าแรกตามสิทธิ์ (itrp-model.js), HTML (itrp-dashboard-pages.js) และการต่อ RPC (module-itrp.js)
// ตัวช่วยช่วงเวลา/กราฟกลางทดสอบที่ office-dashboard.test.mjs
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const flush = () => new Promise((resolve) => setImmediate(resolve));
const plain = (value) => JSON.parse(JSON.stringify(value));
const visibleText = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const params = (query) => new URLSearchParams(query);

/* ---------- ข้อมูลตัวอย่างตามสัญญา app_itrp_dashboard ---------- */
const DASH = {
  range: { from: "2026-03-01", to: "2026-03-31", bucket: "day", is_test: false, device_code: null },
  device: null,
  requests: {
    created: 5, urgent: 1,
    by_status: { pending_dept: 1, pending_it_mgr: 0, approved: 0, in_progress: 0, need_info: 0, it_closed: 2, received: 1, rejected: 0, cancelled: 1 },
    waiting_approval: 1, open: 3,
    by_kind: { repair: 3, replace_part: 1, inspect: 1, install: 0, other: 0 },
    by_target: { computer: 3, device: 2, other: 0 },
    by_department: [{ department_id: "d1", code: "ZDA", name_th: "ออกแบบ <b>", count: 4, finished: 1 }],
  },
  repairs: {
    count: 6, from_requests: 3, from_history: 3,
    by_cause_kind: { usage: 1, part_expired: 1, other: 1 }, by_repair_method: { internal: 1, external_onsite: 1, sent_out: 1 },
    avg_work_minutes: 160, median_work_minutes: 60, without_device: 0, history_undated: 2,
  },
  cost: { parts: 5100.5, service: 600, history: 750.25, requests_total: 5700.5, total: 6450.75, avg_per_repair: 1075.13 },
  series: [
    { bucket_start: "2026-03-01", bucket_end: "2026-03-01", requests_created: 2, repairs: 1, repairs_from_requests: 1, repairs_from_history: 0, cost_parts: 100, cost_service: 50, cost_history: 0, cost_total: 150 },
    { bucket_start: "2026-03-02", bucket_end: "2026-03-02", requests_created: 3, repairs: 5, repairs_from_requests: 2, repairs_from_history: 3, cost_parts: 5000.5, cost_service: 550, cost_history: 750.25, cost_total: 6300.75 },
  ],
  top_devices: [
    { device_code: "DASH-PC1", repairs: 5, cost: 5450.75, type_code: "COMPUTER", type_name: "คอมพิวเตอร์", name: "เครื่องบัญชี", model: "Dell" },
    { device_code: "OLD1", repairs: 1, cost: 0, type_code: null, type_name: null, name: null, model: null },
  ],
  lifetime: null,
};
const DEVICE_DASH = {
  ...DASH,
  range: { ...DASH.range, device_code: "DASH-PC1" },
  device: {
    code: "DASH-PC1",
    itas: { type_code: "COMPUTER", type_name: "คอมพิวเตอร์", name: "เครื่องบัญชี", model: "OptiPlex", vendor: "Dell", purchase_date: "2024-05-01", price: 25000, status: "in_use", place: "สำนักงาน" },
    register: { kind: "computer", user_name: "สมชาย", division: "บัญชี", cpu_name: "Intel i5", started_on: "2024-06-01", status: "active" },
  },
  top_devices: [],
  lifetime: { repairs: 5, cost: 5450.75, first_done_on: "2026-03-03", last_done_on: "2026-03-26" },
};
const EMPTY = {
  range: { from: "2026-03-01", to: "2026-03-31", bucket: "day", is_test: false, device_code: null }, device: null,
  requests: { created: 0, urgent: 0, by_status: {}, waiting_approval: 0, open: 0, by_kind: { repair: 0 }, by_target: {}, by_department: [] },
  repairs: { count: 0, from_requests: 0, from_history: 0, by_cause_kind: {}, by_repair_method: {}, avg_work_minutes: null, median_work_minutes: null, without_device: 0, history_undated: 0 },
  cost: { parts: 0, service: 0, history: 0, requests_total: 0, total: 0, avg_per_repair: null },
  series: [{ bucket_start: "2026-03-01", bucket_end: "2026-03-01", requests_created: 0, repairs: 0, repairs_from_requests: 0, repairs_from_history: 0, cost_parts: 0, cost_service: 0, cost_history: 0, cost_total: 0 }],
  top_devices: [], lifetime: null,
};

/* ---------- คอนเท็กซ์จำลอง ---------- */
const sandbox = () => { const ctx = vm.createContext({}); Object.assign(ctx, { window: ctx, URLSearchParams, Intl, console }); return ctx; };
function el(props = {}) {
  const listeners = {};
  const node = { dataset: {}, style: {}, hidden: false, disabled: false, isConnected: true, value: "", checked: false, innerHTML: "", textContent: "", listeners, classList: { add() {}, remove() {}, toggle() {} }, addEventListener(type, handler) { (listeners[type] ??= []).push(handler); }, focus() {}, scrollIntoView() {}, querySelector: () => null, querySelectorAll: () => [] };
  return Object.defineProperties(node, Object.getOwnPropertyDescriptors(props));
}
const ITRP_FILES = ["modules/office-home.js", "modules/date-picker.js", "modules/office-dashboard.js", "modules/itrp-model.js", "modules/itrp-pages.js", "modules/itrp-history-pages.js", "modules/itrp-dashboard-pages.js", "modules/module-itrp.js"];

function world({ role, dashboard = () => DASH, suggestions = () => [], withDashboardScripts = true, pageClass = "" } = {}) {
  const calls = { rpc: [], loading: 0, swaps: [] };
  const rpcFail = new Map();
  const elements = {};
  let painted = "";
  let currentParams = params("");
  const handlers = {
    app_itrp_my_role: () => role, app_itrp_list_mine: () => [], app_itrp_pending_count: () => 0, app_itrp_list_it: () => [], app_itrp_list_pending_approvals: () => [],
    app_itrp_dashboard: (args) => dashboard(args), app_itrp_device_suggestions: () => suggestions(),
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
  const documentStub = pageDocument ?? {
    querySelector(selector) {
      const id = /^#([\w-]+)$/.exec(selector)?.[1];
      if (id && painted.includes(`id="${id}"`)) return (elements[selector] ??= el());
      return null;
    },
    querySelectorAll: () => [],
  };
  Object.assign(context, {
    window: context, console, setTimeout, clearTimeout, URLSearchParams, Intl, Date, Number, Object, Promise, Array, JSON, Math, Set, Map, String, Boolean,
    document: documentStub, location: { hash: "" }, app: { set innerHTML(value) { painted = value; live.page = Boolean(pageClass) && value.includes(`class="${pageClass}"`); }, get innerHTML() { return painted; } },
    state: { employee: { id: "me" }, sandbox: null },
    sb: {
      async rpc(name, args) {
        calls.rpc.push({ name, args: plain(args ?? {}) });
        if (rpcFail.has(name)) { const error = rpcFail.get(name); rpcFail.delete(name); return { data: null, error }; }
        try { return { data: plain(await handlers[name](args ?? {})), error: null }; } catch (error) { return { data: null, error }; }
      },
    },
    shell: (html) => { for (const key of Object.keys(elements)) delete elements[key]; return html; }, bindShell() {}, loadingShell() { calls.loading += 1; live.page = false; }, renderNotFound() {},
    showToast() {}, friendlyError: (error) => String(error?.message), confirmDialog: async () => true, textPromptDialog: async () => "", setFormBusy() {}, setButtonBusy() {},
    renderRoute: async () => { await context.window.MNP_ITRP.render(currentParams); },
    escapeHtml: (value) => String(value ?? ""), formatDate: (value) => String(value),
  });
  context.window.MNP_ERROR_LOG = { report() {} };
  context.window.MNP_FORM_STEPS = { clearFieldError() {}, clearFieldErrors() {}, showFieldErrors() {}, validate: () => [] };
  for (const file of ITRP_FILES.filter((name) => withDashboardScripts || !/dashboard/.test(name))) vm.runInContext(read(file), context);
  return {
    calls, rpcFail, context, elements, handlers,
    get html() { return painted; },
    get hash() { return context.location.hash; },
    names: () => calls.rpc.map((call) => call.name),
    last: (name) => [...calls.rpc].reverse().find((call) => call.name === name),
    async open(query = "") {
      currentParams = params(query);
      await context.window.MNP_ITRP.render(currentParams);
      await flush();
    },
  };
}

const IT_ADMIN = { employee_id: "e1", is_it_admin: true, is_it_approver: false, can_view_dashboard: true };
const IT_APPROVER = { employee_id: "e5", is_it_admin: false, is_it_approver: true, can_view_dashboard: true };
const GM = { employee_id: "e2", is_it_admin: false, is_it_approver: false, can_view_dashboard: true };
const STAFF = { employee_id: "e3", is_it_admin: false, is_it_approver: false, can_view_dashboard: false };
const OLD_DB = { employee_id: "e4", is_it_admin: false, is_it_approver: false };

const modelCtx = sandbox();
vm.runInContext(read("modules/itrp-model.js"), modelCtx);
const model = modelCtx.window.MNP_ITRP_MODEL;

/* ---------- model ---------- */
test("dashboard tab comes first for a dashboard viewer only (the key must be a real boolean from the database)", () => {
  const keys = (role) => plain(model.visibleTabs(role).map((tab) => tab.key));
  assert.deepEqual(keys(IT_ADMIN), ["dashboard", "mine", "it", "history", "settings"]);
  assert.deepEqual(keys(IT_APPROVER), ["dashboard", "mine", "approvals", "it", "history"]);
  assert.deepEqual(keys(GM), ["dashboard", "mine"], "a general manager outside the IT team has no history tab");
  assert.deepEqual(keys(STAFF), ["mine"]);
  assert.deepEqual(keys(OLD_DB), ["mine"], "no key = migration not applied = no tab");
  assert.deepEqual(keys({ can_view_dashboard: 1 }), ["mine"]);
  assert.equal(model.canViewHistory(GM), false);
});

test("landing view and tab links: dashboard first for viewers, 'ใบของฉัน' explicit, everyone else unchanged", () => {
  assert.equal(model.landingView(params("module=repair"), IT_ADMIN), "dashboard");
  assert.equal(model.landingView(params("module=repair&view=mine"), IT_ADMIN), "mine");
  assert.equal(model.landingView(params("module=repair&view=history"), IT_ADMIN), "history");
  assert.equal(model.landingView(params("module=repair"), STAFF), "mine");
  assert.equal(model.landingView(params("module=repair"), OLD_DB), "mine");
  assert.equal(model.viewAllowed("dashboard", STAFF), false);
  assert.equal(model.viewAllowed("dashboard", GM), true);
  assert.equal(model.tabUrl("mine", GM), "#/office?module=repair&view=mine");
  assert.equal(model.tabUrl("mine", STAFF), "#/office?module=repair");
  assert.equal(model.tabUrl("dashboard", GM), "#/office?module=repair&view=dashboard");
  assert.equal(model.repairUrl("dashboard", { range: "week", at: "2026-03-02", device: "COM05" }), "#/office?module=repair&view=dashboard&range=week&at=2026-03-02&device=COM05");
});

/* ---------- หน้า ---------- */
const DP = (() => {
  const ctx = sandbox();
  for (const file of ["modules/date-picker.js", "modules/office-dashboard.js", "modules/itrp-model.js", "modules/itrp-dashboard-pages.js"]) vm.runInContext(read(file), ctx);
  return { pages: ctx.window.MNP_ITRP_DASHBOARD_PAGES, od: ctx.window.MNP_OFFICE_DASHBOARD };
})();
const render = (data, query = "range=month&at=2026-03-10", extra = {}) => {
  const range = DP.od.readRange(params(query), "2026-12-03");
  return DP.pages.dashboardPage({ data, range, today: "2026-12-03", hrefOf: (q) => model.repairUrl("dashboard", q), width: 640, ...extra });
};

test("the dashboard shows the hero numbers, the cost curves, cause donut, four gradient cards, department timeline and the top-10 devices table", () => {
  const html = render(DASH);
  const text = visibleText(html);
  assert.ok(html.includes('<span class="od-figure-label">ต้นทุนรวม</span><strong class="od-figure-value">฿6,450.75</strong>'));
  assert.ok(html.includes('<span class="od-figure-label">ครั้งซ่อม</span><strong class="od-figure-value">6</strong>'));
  assert.ok(text.includes("เฉลี่ย ฿1,075.13 ต่อครั้ง") && text.includes("จากใบ 3 · จากประวัติ 3"));
  for (const [label, value] of [["ค่าอะไหล่", "฿5,100.50"], ["ค่าบริการ", "฿600.00"], ["ประวัติเดิม", "฿750.25"], ["เวลาซ่อมเฉลี่ย", "0 วัน 2 ชม. 40 นาที"]]) {
    assert.ok(html.includes(`<strong class="od-sub-value">${value}</strong><span class="od-sub-label">${label}</span>`), label);
  }
  assert.ok(html.includes("od-hero") && html.includes("od-filter is-embedded"));
  assert.equal((html.match(/<path class="od-curve-line/g) ?? []).length, 3, "parts + service + history (history cost exists)");
  assert.ok(html.includes("จากประวัติ") && html.includes("ดูตัวเลขของกราฟเป็นตาราง"));
  assert.equal((html.match(/class="od-gcard is-/g) ?? []).length, 4);
  assert.ok(text.includes("ใบแจ้งซ่อม") && text.includes("ต้นทุนเฉลี่ยต่อครั้ง") && text.includes("฿1,075.13") && text.includes("ครั้งซ่อมจากใบ") && text.includes("ใบที่ยังไม่จบ"));
  // โดนัทสาเหตุ: 3 หมวด ๆ ละ 1 ครั้ง = 33/33/34 (วิธีเศษมากสุด รวม 100 พอดี)
  assert.equal((html.match(/class="od-seg od-p/g) ?? []).length, 3);
  assert.equal((html.match(/<strong class="od-pct">33%/g) ?? []).length, 2);
  assert.equal((html.match(/<strong class="od-pct">34%/g) ?? []).length, 1);
  assert.ok(html.includes("ระบุสาเหตุ"), "donut centre label");
  assert.ok(html.includes("od-mini-cap") && html.includes("แนวโน้มต้นทุนรวม") && html.includes("แนวโน้มใบแจ้งซ่อม"), "mini charts are captioned");
  assert.ok(html.includes("ดูตัวเลขใบแจ้งซ่อม เทียบกับครั้งซ่อม ตามช่วงเวลา"), "requests vs repairs fold-able table");
  for (const label of ["แยกตามสาเหตุ", "แยกตามแผนกผู้แจ้ง", "เครื่องที่ซ่อมบ่อยที่สุด", "แยกตามประเภทคำขอ", "แยกตามอุปกรณ์ที่แจ้ง", "แยกตามวิธีซ่อม"]) assert.ok(text.includes(label), label);
  assert.ok(text.includes("ซ่อม-แก้ไขภายใน") && text.includes("การใช้งาน") && text.includes("เปลี่ยนอะไหล่"));
  assert.ok(!text.includes("ติดตั้ง"), "kinds with zero count are not listed");
  assert.ok(text.includes("มีรายการประวัติ 2 รายการที่ไม่มีวันที่"), "undated history is reported separately");
  assert.ok(html.includes("ออกแบบ &lt;b&gt;") && !html.includes("ออกแบบ <b>"));
  assert.ok(html.includes("od-timeline") && html.includes("od-stat-table") && html.includes("od-pill is-bad"), "5 repairs = red pill");
  // top devices: link filters the device and keeps the range
  assert.ok(html.includes('href="#/office?module=repair&amp;view=dashboard&amp;range=month&amp;at=2026-03-01&amp;device=DASH-PC1"'));
  assert.ok(text.includes("฿5,450.75") && text.includes("คอมพิวเตอร์ · เครื่องบัญชี · Dell"));
  assert.ok(html.includes('id="od-device-form"') && html.includes('list="od-device-list"'));
  assert.ok(!html.includes('id="od-device-clear"'));
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

test("filtering one device shows the register info, lifetime numbers and the history button only when allowed; the top-10 list is hidden", () => {
  const withButton = render(DEVICE_DASH, "range=month&at=2026-03-10", { deviceCode: "DASH-PC1", historyHref: model.historyUrl });
  const text = visibleText(withButton);
  assert.ok(text.includes("เครื่อง DASH-PC1"));
  assert.ok(text.includes("คอมพิวเตอร์") && text.includes("Dell OptiPlex") && text.includes("01/05/2567") && text.includes("฿25,000.00") && text.includes("สมชาย") && text.includes("Intel i5"));
  assert.ok(text.includes("ซ่อมตลอดอายุเครื่อง") && text.includes("฿5,450.75") && text.includes("03/03/2569") && text.includes("26/03/2569"));
  assert.ok(withButton.includes('id="od-device-history"') && withButton.includes("view=history&amp;code=DASH-PC1"));
  assert.ok(withButton.includes('id="od-device-clear"'), "a way back to all devices");
  assert.ok(!text.includes("เครื่องที่ซ่อมบ่อยที่สุด"));
  assert.ok(withButton.includes("od-row-bottom is-single"), "the timeline takes the whole row");
  assert.ok(withButton.includes("device=DASH-PC1"), "range links keep the device filter");
  assert.ok(withButton.includes('value="DASH-PC1"'));
  const noHistory = render(DEVICE_DASH, "range=month", { deviceCode: "DASH-PC1", historyHref: null });
  assert.ok(!noHistory.includes("od-device-history"), "a viewer without the history tab gets no button");
  const unknown = render({ ...DEVICE_DASH, device: { code: "ZZZ", itas: null, register: null }, lifetime: { repairs: 0, cost: 0, first_done_on: null, last_done_on: null } }, "range=month", { deviceCode: "ZZZ" });
  assert.ok(visibleText(unknown).includes("ไม่พบเครื่องนี้ในทะเบียน"));
  assert.doesNotMatch(unknown, /NaN|undefined|null/);
  assert.ok(!/รหัสผ่าน|password|secret/i.test(withButton.replace("ไม่แสดงรหัสผ่านหรือข้อมูลลับใด ๆ", "")), "no secret-looking fields");
});

test("an empty period shows empty-state text, no NaN, and no curves or donut", () => {
  const html = render(EMPTY);
  const text = visibleText(html);
  assert.ok(text.includes("ไม่มีค่าใช้จ่ายในช่วงนี้") && text.includes("ไม่มีข้อมูลในช่วงนี้") && text.includes("ไม่มีครั้งซ่อมจากใบแจ้งซ่อมที่ระบุสาเหตุในช่วงนี้"));
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  assert.ok(!html.includes("od-curve-line") && !html.includes("od-seg "));
  assert.ok(!text.includes("ที่ไม่มีวันที่"), "no undated note when zero");
  assert.ok(html.includes('<strong class="od-sub-value">—</strong><span class="od-sub-label">เวลาซ่อมเฉลี่ย</span>'));
  assert.equal((html.match(/class="od-gcard is-/g) ?? []).length, 4);
});

test("test-mode note and load error: the filter bar and device box stay, the error has a retry button", () => {
  assert.ok(visibleText(render({ ...DASH, range: { ...DASH.range, is_test: true } })).includes("โหมดทดสอบ"));
  const failed = render(null, "range=week", { error: "โหลดไม่ได้" });
  assert.ok(failed.includes("od-filter") && failed.includes("od-device-form") && failed.includes("โหลดไม่ได้") && failed.includes('id="itrp-retry"'));
});

/* ---------- โมดูล: เรียก RPC ตามสิทธิ์ ---------- */
test("a dashboard viewer lands on the dashboard; range and device go to the RPC (device only when filtered)", async () => {
  const w = world({ role: IT_ADMIN });
  await w.open("module=repair&range=month&at=2026-03-10");
  assert.deepEqual(w.last("app_itrp_dashboard").args, { p_from: "2026-03-01", p_to: "2026-03-31", p_bucket: "day" });
  assert.match(w.html, /aria-current="page" href="#\/office\?module=repair&amp;view=dashboard">แดชบอร์ด/);
  assert.ok(w.html.indexOf("แดชบอร์ด") < w.html.indexOf("ใบของฉัน"));
  assert.ok(w.html.includes('href="#/office?module=repair&amp;view=mine"'));
  await w.open("view=dashboard&range=year&at=2026-06-01&device=com05");
  assert.deepEqual(w.last("app_itrp_dashboard").args, { p_from: "2026-01-01", p_to: "2026-12-31", p_bucket: "month", p_device_code: "COM05" });
  await w.open(`view=dashboard&device=${"X".repeat(80)}`);
  assert.ok(!("p_device_code" in w.last("app_itrp_dashboard").args), "an over-long device code in the URL is ignored");
});

test("the device box submit goes to the dashboard of that device with the same range, empty goes back to all devices", async () => {
  const w = world({ role: IT_ADMIN });
  await w.open("view=dashboard&range=month&at=2026-03-10");
  const form = w.elements["#od-device-form"];
  const input = el({ value: " com05 " });
  form.querySelector = (selector) => (selector.includes("device") ? input : null);
  const submit = form.listeners.submit[0];
  submit({ preventDefault() {} });
  assert.equal(w.hash, "#/office?module=repair&view=dashboard&range=month&at=2026-03-01&device=COM05");
  input.value = "";
  submit({ preventDefault() {} });
  assert.equal(w.hash, "#/office?module=repair&view=dashboard&range=month&at=2026-03-01");
});

test("the device suggestions fill the datalist when readable, and a denied/failed read leaves free typing", async () => {
  const ok = world({ role: IT_ADMIN, suggestions: () => [{ code: "COM05", label: "คอม · สมชาย" }] });
  await ok.open("view=dashboard");
  assert.ok(ok.elements["#od-device-list"].innerHTML.includes("COM05"));
  const denied = world({ role: GM });
  denied.rpcFail.set("app_itrp_device_suggestions", Object.assign(new Error("denied"), { code: "42501" }));
  await denied.open("view=dashboard");
  assert.ok(denied.html.includes('id="od-device-code"'), "the box is still there");
  assert.equal(denied.elements["#od-device-list"].innerHTML, "", "no suggestions, free typing");
});

test("the history button is offered only to viewers who can open the history tab (IT team), not to a general manager", async () => {
  const it = world({ role: IT_ADMIN, dashboard: () => DEVICE_DASH });
  await it.open("view=dashboard&device=DASH-PC1");
  assert.ok(it.html.includes('id="od-device-history"'));
  const gm = world({ role: GM, dashboard: () => DEVICE_DASH });
  await gm.open("view=dashboard&device=DASH-PC1");
  assert.ok(!gm.html.includes("od-device-history"));
  assert.ok(gm.html.includes("เครื่อง DASH-PC1"), "still sees the device info and numbers");
});

test("a general manager outside the IT team sees the dashboard and own orders only", async () => {
  const w = world({ role: GM });
  await w.open("module=repair");
  assert.ok(w.names().includes("app_itrp_dashboard"));
  assert.ok(!w.names().includes("app_itrp_list_it"));
  assert.doesNotMatch(w.html, />งาน IT</);
  assert.doesNotMatch(w.html, />ประวัติการซ่อม</);
});

test("everyone else keeps today's behaviour; the dashboard URL turns back; missing scripts mean no tab", async () => {
  for (const role of [STAFF, OLD_DB]) {
    const w = world({ role });
    await w.open("");
    assert.deepEqual(w.names(), ["app_itrp_my_role", "app_itrp_list_mine"]);
    assert.doesNotMatch(w.html, /แดชบอร์ด/);
    const typed = world({ role });
    await typed.open("view=dashboard");
    assert.deepEqual(typed.names(), ["app_itrp_my_role"]);
    assert.equal(typed.hash, "#/office?module=repair");
  }
  const missing = world({ role: IT_ADMIN, withDashboardScripts: false });
  await missing.open("");
  assert.ok(!missing.names().includes("app_itrp_dashboard"));
  assert.ok(missing.names().includes("app_itrp_list_mine"), "lands on 'ใบของฉัน' as before");
  assert.doesNotMatch(missing.html, /แดชบอร์ด/, "no dashboard tab even though the role may view it");
  assert.doesNotMatch(missing.html, /view=mine/, "the 'mine' link is the plain one");
  await missing.open("view=dashboard");
  assert.equal(missing.hash, "#/office?module=repair");
});

test("a failing dashboard call shows the message inside the tab and keeps the tabs", async () => {
  const w = world({ role: IT_ADMIN });
  w.rpcFail.set("app_itrp_dashboard", Object.assign(new Error("เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้"), { code: "42501" }));
  await w.open("view=dashboard");
  assert.ok(visibleText(w.html).includes("เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้"));
  assert.ok(w.html.includes("view-tabs") && w.html.includes('id="itrp-retry"'));
});

/* ---------- เปลี่ยนช่วงเวลา/เครื่อง/แท็บโดยไม่กระพริบ (itrp 2.15) ---------- */
const RDAY = (day, extra = "") => `module=repair&view=dashboard&range=day&at=2026-03-${day}${extra}`;
test("changing the range or the machine keeps the page: no loading shell, one swap each, only the dashboard is asked, the cache is per machine", async () => {
  const w = world({ role: IT_ADMIN, pageClass: "itrp-page" });
  await w.open(RDAY("04"));
  assert.equal(w.calls.loading, 1, "first draw only");
  const before = w.names().length;
  await w.open(RDAY("05"));
  assert.equal(w.calls.loading, 1);
  assert.equal(w.calls.swaps.length, 1);
  assert.deepEqual(w.names().slice(before), ["app_itrp_dashboard"], "role and tab numbers are reused");
  assert.ok(w.html.includes('title="วันที่ 05/03/2569"'));
  const count = () => w.names().filter((name) => name === "app_itrp_dashboard").length;
  await w.open(RDAY("05", "&device=COM05"));
  assert.equal(count(), 3, "a machine filter is a different cache entry");
  assert.deepEqual(w.last("app_itrp_dashboard").args.p_device_code, "COM05");
  await w.open(RDAY("05"));
  await w.open(RDAY("05", "&device=COM05"));
  assert.equal(count(), 3, "both the plain view and the COM05 view come back from the cache");
  assert.equal(w.calls.loading, 1);
  assert.equal(w.calls.swaps.length, 4);
});

test("a slow answer for an older range never overwrites the newer one; another tab keeps the page and clears the cache", async () => {
  const w = world({ role: IT_ADMIN, pageClass: "itrp-page" });
  await w.open(RDAY("04"));
  let release;
  w.handlers.app_itrp_dashboard = (args) => (args.p_from === "2026-03-06" ? new Promise((resolve) => { release = () => resolve(DASH); }) : DASH);
  const slow = w.context.window.MNP_ITRP.render(params(RDAY("06")));
  await flush();
  await w.open(RDAY("05"));
  release();
  await slow;
  await flush();
  assert.ok(w.html.includes('title="วันที่ 05/03/2569"') && !w.html.includes('title="วันที่ 06/03/2569"'));
  assert.equal(w.calls.swaps.length, 1);
  await w.open("module=repair&view=mine");
  assert.equal(w.calls.loading, 1, "tab switch keeps the page");
  const count = () => w.names().filter((name) => name === "app_itrp_dashboard").length;
  const seen = count();
  await w.open(RDAY("05"));
  assert.equal(count(), seen + 1, "the cache was cleared by leaving the dashboard");
  w.context.state.employee = { id: "another" };
  const loading = w.calls.loading;
  await w.open(RDAY("05"));
  assert.equal(w.calls.loading, loading + 1, "another account gets the whole page");
});
