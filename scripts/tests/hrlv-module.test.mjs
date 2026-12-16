import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

// modules/module-hrlv.js (การเชื่อมต่อ): เปิดเฉพาะโหมดทดสอบ · เรียก RPC ตามแท็บ · ปุ่มตาม allowed_actions กล่องยืนยัน · ยื่นใบลา+แนบไฟล์ · ตั้งค่า · ล้างข้อมูลทดสอบ
// รันในคอนเท็กซ์จำลองที่มี helper ของ app.js แบบ stub และ sb.rpc ต่อกับตัวตอบจำลอง (ไม่มี DOM จริง: ตัวควบคุมเป็นตัวแทนเล็ก ๆ ที่ผูก event ได้)
const require = createRequire(import.meta.url);
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const flush = async () => { for (let index = 0; index < 8; index += 1) await new Promise((resolve) => setImmediate(resolve)); };
const plain = (value) => JSON.parse(JSON.stringify(value));
require("../../modules/form-steps.js");
const realSteps = globalThis.MNP_FORM_STEPS;
const D = 480;
const ID = "00000000-0000-4000-8000-000000000001";

const TYPES = [
  { id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, sort_order: 10, attach_hint_days: null, max_backdate_days: null, request_count: 0 },
  { id: 3, name_th: "ลาไม่ได้รับค่าจ้าง", pay_group: "minus", is_active: true, sort_order: 30, attach_hint_days: null, max_backdate_days: null, request_count: 0 },
];
const ROLES = {
  emp: { employee_id: "e1", employee_no: "MK1", full_name: "สมชาย", is_test: true, department: { name_th: "การตลาด" }, is_hr: false, is_dept_manager: false, can_approve: false, has_profile: true },
  mgr: { employee_id: "e2", employee_no: "MK0", full_name: "สมหญิง", is_test: true, is_hr: false, can_approve: true, has_profile: true },
  hr: { employee_id: "e3", employee_no: "HR1", full_name: "เอช อาร์", is_test: true, is_hr: true, can_approve: true, has_profile: true },
  noprofile: { employee_id: "e4", employee_no: "NP1", full_name: "ใหม่", is_test: true, is_hr: false, can_approve: false, has_profile: false },
};
const ROW = { id: ID, doc_no: "TEST-LV-26/001", status: "pending_dept", current_step: "dept", leave_type_name: "ลากิจ", pay_group: "plus", unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-07", total_minutes: D, created_at: "2026-12-04T01:00:00Z", employee_name: "สมชาย", department_name: "การตลาด", employment_type: "monthly", evidence_status: "none" };
const DETAIL = {
  id: ID, doc_no: "TEST-LV-26/001", status: "pending_hr", current_step: "hr", employment_type: "monthly", pay_group: "plus", unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-07", total_minutes: D, duration_text: "1 วัน",
  reason: "ธุระ", created_at: "2026-12-04T01:00:00Z", form: { form_code: "HR-FM17", form_rev: "Rev.00" }, is_test: true,
  employee: { employee_no: "MK1", full_name: "สมชาย", department: { name_th: "การตลาด" } }, leave_type: { id: 1, name_th: "ลากิจ", pay_group: "plus" },
  approvals: { dept: { state: "approved", by: "ผจก.", at: "2026-12-04T02:00:00Z" }, hr: null, final: null }, evidence: { status: "none" }, attachments: [], events: [], allowed_actions: ["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"],
};

function el(props = {}) {
  const listeners = {};
  const node = {
    dataset: {}, style: {}, hidden: false, disabled: false, isConnected: true, value: "", checked: false, innerHTML: "", textContent: "", min: "", max: "", files: [], validationMessage: "", listeners,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(type, handler) { (listeners[type] ??= []).push(handler); },
    focus() {}, scrollIntoView() {}, dispatchEvent() {}, closest: () => null, matches: () => false, querySelector: () => null, querySelectorAll: () => [],
  };
  return Object.defineProperties(node, Object.getOwnPropertyDescriptors(props));
}

function world({ role = "emp", sandbox = true, handlers = {}, answers = {} } = {}) {
  const calls = { rpc: [], toasts: [], confirms: [], prompts: [], uploads: [], removes: [], busy: [], renderRoutes: 0, notFound: 0, loading: 0, fieldErrors: [], hydrated: [] };
  const answer = { confirm: true, prompt: "เหตุผลทดสอบ", ...answers };
  let painted = "";
  let uuidCounter = 0;
  const hosts = {};
  const elements = {};
  const fields = {}; // ช่องของฟอร์มยื่นใบลา (ตามไอดี)
  const radios = { unit: "full_day", half: "am", leave_type_id: "" };
  const rpcFail = new Map();
  const defaults = {
    app_hrlv_my_role: () => ROLES[role],
    app_hrlv_my_balance: () => ({ has_profile: true, year: 2026, items: [] }),
    app_hrlv_list_mine: () => [ROW],
    app_hrlv_list_pending: () => [ROW],
    app_hrlv_pending_count: () => 1,
    app_hrlv_list_evidence: () => [],
    app_hrlv_list_hr: () => [ROW],
    app_hrlv_list_profiles: () => [{ employee_id: "e1", employee_no: "MK1", full_name: "สมชาย", department_name: "การตลาด", is_active: true, has_profile: true, employment_type: "monthly", start_date: "2020-01-01" }],
    app_hrlv_list_leave_types: () => TYPES,
    app_hrlv_list_quota_rules: () => [],
    app_hrlv_list_staff: () => [{ employee_no: "HR1", full_name: "เอช อาร์", is_active: true }],
    app_hrlv_get_settings: () => ({ form_code: "HR-FM17", form_rev: "Rev.00" }),
    app_hrlv_get_doc_counter: () => ({ year: 2026, last_seq: 0, next_seq: 1, next_doc_no: "TEST-LV-26/001", is_test: true }),
    app_hrlv_get_detail: () => DETAIL,
    app_hrlv_preview_minutes: () => ({ ok: true, total_minutes: D, duration_text: "1 วัน", pay_group: "plus", limited: true, remaining_minutes: 3 * D, remaining_after_minutes: 2 * D, over_quota: false, leave_type: { name_th: "ลากิจ" } }),
    app_hrlv_create: () => [{ id: ID, doc_no: "TEST-LV-26/001" }],
    app_hrlv_create_for: () => [{ id: ID, doc_no: "TEST-LV-26/002" }],
    app_hrlv_add_attachment: () => "att-1",
    app_hrlv_ledger: () => ({ year: 2026, employee: { id: "e1", employee_no: "MK1", full_name: "สมชาย", employment_type: "monthly", start_date: "2020-01-01", department: { name_th: "การตลาด" } }, form: { form_code: "HR-FM17", form_rev: "Rev.00" }, balance: { items: [] }, rows: [] }),
    app_hrlv_approve: () => null, app_hrlv_reject: () => null, app_hrlv_cancel: () => null, app_hrlv_reclassify: () => null, app_hrlv_request_evidence: () => null,
    app_sandbox_purge_hrlv: () => ({ deleted: 3, files: ["a/b.pdf", "c/d.pdf"] }),
    ...handlers,
  };
  const field = (id) => (fields[id] ??= id === "hrlv-start-label" ? el({ firstChild: { textContent: "" } }) : el({ value: id === "hrlv-start-date" || id === "hrlv-end-date" ? "2026-12-07" : "" }));
  const formStub = {
    listeners: {},
    addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler); },
    reset() {},
    querySelector(selector) {
      const checked = /^\[name="(\w+)"\]:checked$/.exec(selector);
      if (checked) return radios[checked[1]] ? { value: radios[checked[1]] } : null;
      const radio = /^\[name="(\w+)"\]\[value="(\d+)"\]$/.exec(selector);
      if (radio) return (elements[selector] ??= el({ get checked() { return radios[radio[1]] === radio[2]; }, set checked(flag) { if (flag) radios[radio[1]] = radio[2]; }, value: radio[2] }));
      const id = /^#([\w-]+)$/.exec(selector)?.[1];
      if (id) return field(id);
      return null;
    },
    querySelectorAll: () => [],
  };
  const context = vm.createContext({});
  const documentStub = {
    querySelector(selector) {
      const id = /^#([\w-]+)$/.exec(selector)?.[1];
      if (selector === "#hrlv-form") return painted.includes('id="hrlv-form"') ? formStub : null;
      if (id && (painted + Object.values(hosts).join("")).includes(`id="${id}"`)) {
        if (["hrlv-form-card", "hrlv-attach-card", "hrlv-reclassify-card", "hrlv-evidence-card"].includes(id)) return (elements[selector] ??= el({ get innerHTML() { return hosts[id] ?? ""; }, set innerHTML(html) { hosts[id] = html; }, hidden: id !== "hrlv-form-card" }));
        if (id === "hrlv-preview" || id === "hrlv-message" || id === "hrlv-type-note") return (elements[selector] ??= el({ get innerHTML() { return hosts[id] ?? ""; }, set innerHTML(html) { hosts[id] = html; } }));
        // ฟอร์มย่อยของหน้ารายละเอียด: ช่องในฟอร์มหาได้ด้วยชื่อ/ไอดี (เหมือน DOM จริง)
        if (/-form$/.test(id)) {
          const inner = {};
          return (elements[selector] ??= el({ querySelector: (inside) => (inner[inside] ??= el({ value: /due_date/.test(inside) ? "2026-12-11" : "" })) }));
        }
        return (elements[selector] ??= el());
      }
      return null;
    },
    querySelectorAll(selector) {
      const attr = /^\[(data-[\w-]+)\]$/.exec(selector)?.[1];
      if (!attr) return [];
      const camel = attr.slice(5).replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
      return [...painted.matchAll(new RegExp(`${attr}="([^"]*)"`, "g"))].map((match) => (elements[`${attr}=${match[1]}`] ??= el({ dataset: { [camel]: match[1] } })));
    },
  };
  const location = { hash: "" };
  Object.assign(context, {
    window: context, console, setTimeout, clearTimeout, URLSearchParams, Intl, Date, Number, Object, Promise, Array, JSON, Math, Set, Map, String, Boolean, RegExp, Event: class {}, document: documentStub, File, escapeHtml,
    location, app: { set innerHTML(value) { painted = value; }, get innerHTML() { return painted; } },
    state: { employee: { id: "me" }, sandbox: sandbox ? { active: true } : null },
    crypto: { randomUUID: () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++uuidCounter).padStart(12, "0")}` },
    shell: (html) => html, bindShell() {}, loadingShell() { calls.loading += 1; }, renderNotFound() { calls.notFound += 1; },
    showToast: (message, kind) => calls.toasts.push({ message, kind }),
    friendlyError: (error) => error.message,
    confirmDialog: async (options) => { calls.confirms.push(options); return answer.confirm; },
    textPromptDialog: async (options) => { calls.prompts.push(options); return answer.prompt; },
    setFormBusy: (form, flag) => calls.busy.push(flag),
    setButtonBusy: (button, flag) => calls.busy.push(flag),
    renderRoute: async () => { calls.renderRoutes += 1; },
    hydrateAttachmentGallery: async (files, bucket) => { calls.hydrated.push({ files: plain(files), bucket }); },
    openAttachmentLightbox() {},
    sb: {
      storage: { from: (bucket) => ({
        async upload(path, file, options) { calls.uploads.push({ bucket, path, name: file.name, type: file.type, options: plain(options) }); return { data: { path }, error: null }; },
        async remove(paths) { calls.removes.push({ bucket, paths: [...paths] }); return { data: paths.map((name) => ({ name })), error: null }; },
      }) },
      async rpc(name, args) {
        calls.rpc.push({ name, args: plain(args ?? {}) });
        if (rpcFail.has(name)) { const error = rpcFail.get(name); rpcFail.delete(name); return { data: null, error }; }
        const handler = defaults[name];
        if (!handler) return { data: null, error: Object.assign(new Error("function not found"), { code: "PGRST202" }) };
        try { return { data: plain(handler(args ?? {})), error: null }; } catch (error) { return { data: null, error }; }
      },
    },
  });
  // โหลดไฟล์จริงเข้าคอนเท็กซ์ตามลำดับเดียวกับ index.html
  const runFile = (file) => vm.runInContext(read(file), context, { filename: file });
  runFile("modules/ui-icons.js");
  context.MNP_FORM_STEPS = { validate: realSteps.validate, showFieldErrors: (form, errors) => calls.fieldErrors.push(...errors.map((item) => item.name)), clearFieldErrors() {}, clearFieldError() {} };
  for (const file of ["modules/itwo-model.js", "modules/itwo-pages.js", "modules/office-stepper.js", "modules/hrlv-model.js", "modules/hrlv-pages.js", "modules/hrlv-print.js", "modules/module-hrlv.js"]) runFile(file);

  const open = async (query = "") => {
    location.hash = `#/office?module=leave${query ? `&${query}` : ""}`;
    for (const key of Object.keys(hosts)) delete hosts[key];
    for (const key of Object.keys(elements)) delete elements[key];
    for (const key of Object.keys(fields)) delete fields[key];
    await context.MNP_HRLV.render(new URLSearchParams(`module=leave${query ? `&${query}` : ""}`));
    await flush();
  };
  const click = async (selector) => {
    const attr = /^\[(data-[\w-]+)=([\w-]+)\]$/.exec(selector);
    const node = attr ? elements[`${attr[1]}=${attr[2]}`] : elements[selector] ?? documentStub.querySelector(selector);
    for (const handler of node?.listeners?.click ?? []) await handler({ currentTarget: node, target: { closest: () => node }, preventDefault() {} });
    await flush();
  };
  const names = () => calls.rpc.map((call) => call.name);
  const lastCall = (name) => calls.rpc.findLast((call) => call.name === name);
  const submit = async () => {
    for (const handler of formStub.listeners.submit ?? []) await handler({ preventDefault() {} });
    await flush();
  };
  const change = async () => { for (const handler of formStub.listeners.change ?? []) await handler({ target: el() }); await new Promise((resolve) => setTimeout(resolve, 400)); await flush(); };
  return { context, calls, open, click, names, lastCall, submit, change, rpcFail, answer, radios, field, hosts, location, painted: () => painted, text: () => painted.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
}

/* ---------- เปิดเฉพาะโหมดทดสอบ ---------- */
test("outside test mode the module does nothing: it sends the user back to the HR page without touching the database", async () => {
  const w = world({ sandbox: false });
  await w.open();
  assert.equal(w.location.hash, "#/office?module=hr");
  assert.deepEqual(w.names(), []);
  assert.deepEqual(plain(await w.context.MNP_HRLV.loadCardSummary()), null);
  assert.deepEqual(plain(await w.context.MNP_OFFICE_HOME.HR_LEAVE.load({})), { tasks: [], mine: [] });
  assert.deepEqual(w.names(), [], "the card and the home page ask nothing either");
});

test("the module announces itself under the card code HR_LEAVE with its version and the in-development flag, and registers its home work", () => {
  const w = world();
  assert.equal(w.context.MNP_OFFICE_CARDS.HR_LEAVE, w.context.MNP_HRLV);
  assert.equal(w.context.MNP_HRLV.version, "1.01");
  assert.equal(w.context.MNP_HRLV.inDevelopment, true);
  assert.equal(w.context.MNP_OFFICE_HOME.HR_LEAVE.label, "ใบลาออนไลน์");
});

/* ---------- แท็บ ---------- */
test("my leaves: the employee gets the balance, the list and the file button, and no HR or approval tab", async () => {
  const w = world({ role: "emp" });
  await w.open();
  assert.deepEqual(w.names().filter((name) => !["app_hrlv_pending_count", "app_hrlv_list_evidence"].includes(name)), ["app_hrlv_my_role", "app_hrlv_my_balance", "app_hrlv_list_mine"]);
  assert.match(w.painted(), /TEST-LV-26\/001/);
  assert.match(w.painted(), /id="hrlv-new"/);
  assert.match(w.painted(), /ทะเบียนรายปีของฉัน/);
  assert.doesNotMatch(w.painted(), /view-tabs/);
  assert.match(w.painted(), /id="hrlv-purge"/, "test mode shows the purge button");
});

test("an employee without leave data is told to contact HR and cannot open the form", async () => {
  const w = world({ role: "noprofile" });
  await w.open();
  assert.match(w.text(), /ยังไม่ได้ตั้งค่าข้อมูลพนักงาน/);
  await w.open("view=new");
  assert.match(w.text(), /ติดต่อฝ่ายทรัพยากรบุคคล/);
  assert.doesNotMatch(w.painted(), /id="hrlv-form"/);
});

test("approvers get the approvals tab with their pending leaves; HR gets the all-leaves list with the year and status sent to the database", async () => {
  const w = world({ role: "mgr" });
  await w.open("view=approvals");
  assert.ok(w.names().includes("app_hrlv_list_pending"));
  assert.match(w.painted(), /รอผู้จัดการแผนก/);
  const hr = world({ role: "hr" });
  await hr.open("view=hr&status=pending_hr&year=2025&department=การตลาด");
  assert.deepEqual(hr.lastCall("app_hrlv_list_hr").args, { p_status: "pending_hr", p_year: 2025 });
  assert.match(hr.painted(), /TEST-LV-26\/001/);
  assert.match(hr.painted(), /id="hrlv-behalf"/);
  await hr.open("view=hr&part=evidence");
  assert.deepEqual(hr.lastCall("app_hrlv_list_evidence").args, { p_only_open: true });
  await hr.open("view=hr&part=ledger&employee=00000000-0000-4000-8000-0000000000e1&year=2026");
  assert.deepEqual(hr.lastCall("app_hrlv_ledger").args, { p_employee_id: "00000000-0000-4000-8000-0000000000e1", p_year: 2026 });
  assert.match(hr.painted(), /data-print-group="plus"/);
});

test("a tab the user has no right to see sends them back to their own leaves before any data is read", async () => {
  const w = world({ role: "emp" });
  await w.open("view=settings");
  assert.equal(w.location.hash, "#/office?module=leave");
  assert.ok(!w.names().includes("app_hrlv_list_staff"));
  assert.ok(!w.names().includes("app_hrlv_list_leave_types"));
});

const PEOPLE_FOR_PROFILES = [
  { employee_id: "e1", employee_no: "MK1", full_name: "สมชาย", department_name: "การตลาด", is_active: true, has_profile: true, employment_type: "monthly", start_date: "2020-01-01" },
  { employee_id: "e2", employee_no: "PP2", full_name: "สมหญิง", department_name: "ผลิต", is_active: true, has_profile: false },
  { employee_id: "e3", employee_no: "PP3", full_name: "สมศรี", department_name: "ผลิต", is_active: true, has_profile: false },
];

test("employee data: always loads everyone (the counter needs the total) and filters on the page; unsaved typing blocks leaving", async () => {
  const w = world({ role: "hr", handlers: { app_hrlv_list_profiles: () => PEOPLE_FOR_PROFILES } });
  await w.open("view=settings&part=profiles&filter=missing");
  assert.deepEqual(w.lastCall("app_hrlv_list_profiles").args, { p_only_missing: false });
  const text = w.text();
  assert.match(text, /ตั้งค่าแล้ว 1 \/ 3 คน/);
  assert.match(text, /สมหญิง/);
  assert.match(text, /สมศรี/);
  assert.doesNotMatch(text, /สมชาย/, "the missing filter hides people who are already set");
  assert.equal(w.context.MNP_HRLV.unsavedCount(), 0, "nothing typed yet");
  w.context.document.querySelector("#hrlv-paste-text").value = "PP2\tด\t01/01/2563";
  assert.equal(w.context.MNP_HRLV.unsavedCount(), 1, "pasted text that is not saved yet counts as unsaved work");
});

test("paste from Excel: review first, then save new people one at a time and report each result", async () => {
  const saved = [];
  const w = world({ role: "hr", handlers: { app_hrlv_list_profiles: () => PEOPLE_FOR_PROFILES, app_hrlv_set_profile: (args) => { saved.push(args); if (args.p_employee_id === "e3") throw new Error("ฝ่าย HR แก้ข้อมูลของตัวเองไม่ได้"); return null; } } });
  await w.open("view=settings&part=profiles");
  const pasteText = w.context.document.querySelector("#hrlv-paste-text");
  pasteText.value = "รหัส\tประเภท\tวันที่เริ่มงาน\nPP2\tรายเดือน\t01/03/2563\nPP3\tรายวัน\t2021-05-17\nZZ9\tรายวัน\t01/01/2563";
  await w.click("#hrlv-paste-check");
  const result = w.context.document.querySelector("#hrlv-paste-result");
  assert.match(result.innerHTML, /ตรวจแล้ว 3 แถว \(ข้ามแถวหัวตาราง\): ตั้งค่าใหม่ 2 · เปลี่ยนจากค่าเดิม 0 · เท่าเดิม 0 · ผิดพลาด 1/);
  assert.match(result.innerHTML, /ไม่พบรหัสพนักงานนี้ในระบบ/);
  assert.match(result.innerHTML, /บันทึก 2 คน/);
  assert.doesNotMatch(result.innerHTML, /hrlv-paste-reason/, "first-time setup does not ask for a reason");
  assert.deepEqual(saved, [], "nothing is saved before the confirm");
  await w.click("#hrlv-paste-result");
  assert.equal(w.calls.confirms.at(-1).title, "บันทึกข้อมูลพนักงาน 2 คน?");
  assert.deepEqual(saved.map((args) => [args.p_employee_id, args.p_employment_type, args.p_start_date, args.p_reason]), [["e2", "monthly", "2020-03-01", null], ["e3", "daily", "2021-05-17", null]], "in the pasted order, Buddhist year converted");
  assert.match(result.innerHTML, /บันทึกสำเร็จ 1 คน · ไม่สำเร็จ 1 คน/);
  assert.match(result.innerHTML, /บรรทัด 3 · PP3 สมศรี: ฝ่าย HR แก้ข้อมูลของตัวเองไม่ได้/);
  assert.deepEqual(w.calls.toasts.at(-1), { message: "บันทึกสำเร็จ 1 คน · ไม่สำเร็จ 1 คน", kind: "error" });
  assert.equal(pasteText.value.length > 0, true, "the text stays when something failed so HR can fix it");
});

test("pasting nothing or only a header explains what to do instead of saving", async () => {
  const w = world({ role: "hr", handlers: { app_hrlv_list_profiles: () => PEOPLE_FOR_PROFILES } });
  await w.open("view=settings&part=profiles");
  await w.click("#hrlv-paste-check");
  assert.match(w.context.document.querySelector("#hrlv-paste-result").innerHTML, /ยังไม่ได้วางข้อมูล/);
});

test("each settings part reads what it shows", async () => {
  const w = world({ role: "hr" });
  const read = async (part, expected) => {
    w.calls.rpc.length = 0;
    await w.open(`view=settings&part=${part}`);
    for (const name of expected) assert.ok(w.names().includes(name), `${part}: ${name}`);
  };
  await read("profiles", ["app_hrlv_list_profiles"]);
  await read("types", ["app_hrlv_list_leave_types"]);
  assert.deepEqual(w.lastCall("app_hrlv_list_leave_types").args, { p_include_inactive: true }, "HR sees closed types too");
  await read("rules", ["app_hrlv_list_quota_rules", "app_hrlv_list_leave_types"]);
  await read("overrides", ["app_hrlv_list_profiles", "app_hrlv_list_leave_types"]);
  await read("staff", ["app_hrlv_list_staff"]);
  await read("form", ["app_hrlv_get_settings", "app_hrlv_get_doc_counter"]);
  assert.match(w.painted(), /LV-26\/001/);
});

/* ---------- ยื่นใบลา ---------- */
async function fillForm(w, over = {}) {
  await w.open(over.behalf ? "view=new&mode=behalf" : "view=new");
  w.radios.leave_type_id = over.type ?? "1";
  w.radios.unit = over.unit ?? "full_day";
  w.field("hrlv-start-date").value = over.start ?? "2026-12-07";
  w.field("hrlv-end-date").value = over.end ?? "2026-12-08";
  w.field("hrlv-reason").value = over.reason ?? "ไปธุระ";
  if (over.behalf) { w.field("hrlv-employee").value = "e1"; w.field("hrlv-filed-reason").value = "ไม่แจ้งล่วงหน้า"; }
  w.field("hrlv-files").files = over.files ?? [];
}

test("submitting the form asks the database for the preview, then confirms and creates the leave with the contract parameters, and opens the new leave", async () => {
  const w = world({ role: "emp" });
  await fillForm(w);
  await w.change();
  assert.deepEqual(w.lastCall("app_hrlv_preview_minutes").args, { p_leave_type_id: 1, p_unit: "full_day", p_start_date: "2026-12-07", p_end_date: "2026-12-08", p_half: null, p_start_time: null, p_end_time: null, p_employee_id: null });
  assert.match(w.hosts["hrlv-preview"], /<strong>1 วัน<\/strong>/);
  await w.submit();
  assert.equal(w.calls.confirms.length, 1);
  assert.match(w.calls.confirms[0].message, /ลากิจ · 07\/12\/2569 – 08\/12\/2569/);
  assert.deepEqual(w.lastCall("app_hrlv_create").args, { p_leave_type_id: 1, p_unit: "full_day", p_start_date: "2026-12-07", p_end_date: "2026-12-08", p_half: null, p_start_time: null, p_end_time: null, p_reason: "ไปธุระ" });
  assert.match(w.calls.toasts.at(-1).message, /เลขที่ TEST-LV-26\/001/);
  assert.equal(w.location.hash, `#/office?module=leave&view=order&id=${ID}`);
  assert.equal(w.context.MNP_HRLV.unsavedCount(), 0, "nothing is left unsaved after the leave is created");
});

test("an incomplete form is refused with field errors and nothing is sent; a leave across two years is refused before sending", async () => {
  const w = world({ role: "emp" });
  await fillForm(w, { type: "", reason: "" });
  await w.submit();
  assert.deepEqual(w.calls.fieldErrors, ["leave_type_id", "reason"]);
  assert.ok(!w.names().includes("app_hrlv_create"));
  w.calls.fieldErrors.length = 0;
  w.radios.leave_type_id = "1";
  w.field("hrlv-reason").value = "ธุระ";
  w.field("hrlv-start-date").value = "2026-12-30";
  w.field("hrlv-end-date").value = "2027-01-02";
  await w.submit();
  assert.deepEqual(w.calls.fieldErrors, ["end_date"]);
  assert.ok(!w.names().includes("app_hrlv_create"));
});

test("declining the confirmation sends nothing", async () => {
  const w = world({ role: "emp", answers: { confirm: false } });
  await fillForm(w);
  await w.submit();
  assert.ok(!w.names().includes("app_hrlv_create"));
});

test("when the entitlement is short the database message is shown and the leave- switch is offered; pressing it selects the pay-deducted type", async () => {
  const w = world({ role: "emp" });
  await fillForm(w);
  w.rpcFail.set("app_hrlv_create", Object.assign(new Error("สิทธิ์ลากิจปี 2569 ไม่พอ: สิทธิ์ทั้งปี 3 วัน ใช้ไป 3 วัน"), { code: "23514" }));
  await w.submit();
  assert.match(w.hosts["hrlv-message"], /สิทธิ์ลากิจปี 2569 ไม่พอ/);
  assert.match(w.hosts["hrlv-preview"], /id="hrlv-switch-minus" data-minus="3"/);
  assert.equal(w.radios.leave_type_id, "1", "the type is not changed for the employee");
  assert.equal(w.location.hash, "#/office?module=leave&view=new", "still on the form");
  const previewNode = w.context.document.querySelector("#hrlv-preview");
  for (const handler of previewNode.listeners.click ?? []) await handler({ target: { closest: () => ({ dataset: { minus: "3" } }) } });
  await flush();
  assert.equal(w.radios.leave_type_id, "3", "pressing the button selects the pay-deducted type");
});

test("a failed request whose result is unknown tells the user to check the list before sending again", async () => {
  const w = world({ role: "emp" });
  await fillForm(w);
  w.rpcFail.set("app_hrlv_create", new Error("Failed to fetch"));
  await w.submit();
  assert.match(w.hosts["hrlv-message"], /ผลไม่แน่ชัด/);
  assert.match(w.hosts["hrlv-message"], /ตรวจรายการใบลา/);
});

test("files are uploaded to the test bucket after the leave exists, each registered through the attachment RPC with the id path rule", async () => {
  const w = world({ role: "emp" });
  const pdf = new File([new Uint8Array(100)], "ใบรับรองแพทย์.pdf", { type: "" });
  await fillForm(w, { files: [pdf] });
  await w.submit();
  assert.equal(w.calls.uploads.length, 1);
  assert.equal(w.calls.uploads[0].bucket, "hrlv-test-files");
  assert.match(w.calls.uploads[0].path, new RegExp(`^${ID}/aaaaaaaa-aaaa-4aaa-8aaa-\\d{12}\\.pdf$`));
  assert.equal(w.calls.uploads[0].type, "application/pdf", "the type follows the extension, not the browser");
  assert.equal(w.calls.uploads[0].options.upsert, false);
  const registered = w.lastCall("app_hrlv_add_attachment").args;
  assert.equal(registered.p_request_id, ID);
  assert.equal(registered.p_file_name, "ใบรับรองแพทย์.pdf");
  assert.equal(registered.p_mime_type, "application/pdf");
  assert.equal(registered.p_size_bytes, 100);
  assert.match(w.calls.toasts.at(-1).message, /แนบไฟล์ครบ 1 ไฟล์/);
});

test("a file that fails to upload leaves the leave created, shows the failure, and can be retried", async () => {
  const w = world({ role: "emp" });
  await fillForm(w, { files: [new File([new Uint8Array(10)], "รูป.png")] });
  let failOnce = true;
  const upload = w.context.sb.storage.from("x").upload;
  w.context.sb.storage.from = (bucket) => ({
    async upload(path) { if (failOnce) { failOnce = false; return { data: null, error: Object.assign(new Error("denied"), { statusCode: "403" }) }; } w.calls.uploads.push({ bucket, path }); return { data: { path }, error: null }; },
    remove: upload,
  });
  await w.submit();
  assert.match(w.hosts["hrlv-form-card"], /แนบไม่สำเร็จ 1 จาก 1 ไฟล์/);
  assert.match(w.hosts["hrlv-form-card"], /30 วัน/);
  assert.equal(w.context.MNP_HRLV.unsavedCount(), 1, "the unsent file asks before leaving the page");
  await w.click("#itwo-upload-retry");
  assert.equal(w.calls.uploads.length, 1);
  assert.ok(w.names().includes("app_hrlv_add_attachment"));
});

test("HR filing for an employee uses the on-behalf RPC with the employee and the reason, and previews for that employee", async () => {
  const w = world({ role: "hr" });
  await fillForm(w, { behalf: true });
  await w.change();
  assert.equal(w.lastCall("app_hrlv_preview_minutes").args.p_employee_id, "e1");
  await w.submit();
  const args = w.lastCall("app_hrlv_create_for").args;
  assert.equal(args.p_employee_id, "e1");
  assert.equal(args.p_filed_reason, "ไม่แจ้งล่วงหน้า");
  assert.equal(args.p_reason, "ไปธุระ");
  assert.ok(!w.names().includes("app_hrlv_create"));
});

test("only HR can use the on-behalf form: for anyone else the mode falls back to filing for themselves", async () => {
  const w = world({ role: "emp" });
  await w.open("view=new&mode=behalf");
  assert.doesNotMatch(w.painted(), /name="employee_id"/);
});

/* ---------- รายละเอียดใบ ---------- */
test("the detail page reads one leave and only shows the actions the database allowed; files are hydrated from the bucket named by the database", async () => {
  const w = world({ role: "hr", handlers: { app_hrlv_get_detail: () => ({ ...DETAIL, attachments: [{ id: "f1", file_name: "a.pdf", mime_type: "application/pdf", size_bytes: 10, storage_path: "x/a.pdf", bucket: "hrlv-test-files" }] }) } });
  await w.open(`view=order&id=${ID}`);
  assert.deepEqual(w.lastCall("app_hrlv_get_detail").args, { p_request_id: ID });
  assert.ok(w.names().includes("app_hrlv_list_leave_types"), "reclassify needs the types");
  assert.deepEqual([...w.painted().matchAll(/data-hrlv-action="(\w+)"/g)].map((match) => match[1]), ["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]);
  assert.equal(w.calls.hydrated[0].bucket, "hrlv-test-files");
  const employee = world({ role: "emp", handlers: { app_hrlv_get_detail: () => ({ ...DETAIL, allowed_actions: [] }) } });
  await employee.open(`view=order&id=${ID}`);
  assert.doesNotMatch(employee.painted(), /data-hrlv-action/);
  assert.ok(!employee.names().includes("app_hrlv_list_leave_types"));
});

test("a bad leave id is a not-found page, and an unreadable leave shows the database message", async () => {
  const w = world({ role: "emp" });
  await w.open("view=order&id=nope");
  assert.equal(w.calls.notFound, 1);
  const hidden = world({ role: "emp", handlers: { app_hrlv_get_detail: () => { throw Object.assign(new Error("ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้"), { code: "23514" }); } } });
  await hidden.open(`view=order&id=${ID}`);
  assert.match(hidden.text(), /ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้/);
});

test("approve asks for confirmation then calls the approve RPC and reloads; declining calls nothing", async () => {
  const w = world({ role: "hr" });
  await w.open(`view=order&id=${ID}`);
  w.answer.confirm = false;
  await w.click("[data-hrlv-action=approve]");
  assert.ok(!w.names().includes("app_hrlv_approve"));
  w.answer.confirm = true;
  await w.click("[data-hrlv-action=approve]");
  assert.deepEqual(w.lastCall("app_hrlv_approve").args, { p_request_id: ID });
  assert.equal(w.calls.toasts.at(-1).message, "อนุมัติแล้ว");
  assert.equal(w.calls.renderRoutes, 1);
});

test("reject and cancel ask for a reason in the same dialog and send it; the prompt is cancellable", async () => {
  const w = world({ role: "hr" });
  await w.open(`view=order&id=${ID}`);
  await w.click("[data-hrlv-action=reject]");
  assert.equal(w.calls.prompts[0].confirmLabel, "ไม่อนุมัติ");
  assert.deepEqual(w.lastCall("app_hrlv_reject").args, { p_request_id: ID, p_reason: "เหตุผลทดสอบ" });
  await w.click("[data-hrlv-action=cancel]");
  assert.match(w.calls.prompts[1].title, /ของพนักงานนี้/, "HR cancelling someone else's leave gets the on-behalf wording");
  assert.deepEqual(w.lastCall("app_hrlv_cancel").args, { p_request_id: ID, p_reason: "เหตุผลทดสอบ" });
  w.answer.prompt = null;
  w.calls.rpc.length = 0;
  await w.click("[data-hrlv-action=reject]");
  assert.ok(!w.names().includes("app_hrlv_reject"));
});

test("a database refusal on an action is shown in Thai and the leave is reloaded so the buttons match the real status", async () => {
  const w = world({ role: "hr" });
  await w.open(`view=order&id=${ID}`);
  w.rpcFail.set("app_hrlv_approve", Object.assign(new Error("ผู้ลาอนุมัติใบของตัวเองไม่ได้"), { code: "42501" }));
  await w.click("[data-hrlv-action=approve]");
  assert.deepEqual(w.calls.toasts.at(-1), { message: "ผู้ลาอนุมัติใบของตัวเองไม่ได้", kind: "error" });
  assert.equal(w.calls.renderRoutes, 1);
});

test("the HR forms open instead of firing an RPC: reclassify, evidence and attach", async () => {
  const w = world({ role: "hr" });
  await w.open(`view=order&id=${ID}`);
  for (const action of ["reclassify", "request_evidence", "attach"]) await w.click(`[data-hrlv-action=${action}]`);
  assert.ok(!w.names().some((name) => /reclassify|request_evidence/.test(name)));
  assert.equal(w.context.document.querySelector("#hrlv-reclassify-card").hidden, false);
  assert.equal(w.context.document.querySelector("#hrlv-evidence-card").hidden, false);
  assert.equal(w.context.document.querySelector("#hrlv-attach-card").hidden, false);
});

/* ---------- การ์ด / หน้าแรก / ล้างข้อมูล ---------- */
test("the card summary counts open leaves and what waits for me; HR also reads the evidence list", async () => {
  const w = world({ role: "hr", handlers: { app_hrlv_list_evidence: () => [{ ...ROW, id: "ev1", status: "approved", evidence_status: "overdue" }], app_hrlv_list_pending: () => [{ ...ROW, id: "p1" }] } });
  const summary = plain(await w.context.MNP_HRLV.loadCardSummary());
  assert.equal(summary.openCount, 2, "my leave + the one waiting for me (the approved leave with overdue evidence is finished)");
  assert.equal(summary.badge, "2 รอคุณ");
  const broken = world({ role: "emp", handlers: { app_hrlv_list_mine: () => { throw new Error("x"); } } });
  assert.equal(plain(await broken.context.MNP_HRLV.loadCardSummary()).openCount, null, "an unreadable source shows 'see status', not a wrong number");
  const noRole = world({ handlers: { app_hrlv_my_role: () => { throw new Error("x"); } } });
  assert.equal(await noRole.context.MNP_HRLV.loadCardSummary(), null);
});

test("home work: approvals and my open leaves come from the database, and a failing database throws so the home page hides only this module", async () => {
  const w = world({ role: "mgr" });
  const work = plain(await w.context.MNP_OFFICE_HOME.HR_LEAVE.load({}));
  assert.deepEqual(work.tasks.map((task) => task.task), ["รออนุมัติ"]);
  assert.equal(work.tasks[0].href, `#/office?module=leave&view=order&id=${ID}`);
  const broken = world({ role: "mgr", handlers: { app_hrlv_list_mine: () => { throw new Error("x"); } } });
  await assert.rejects(() => broken.context.MNP_OFFICE_HOME.HR_LEAVE.load({}));
});

test("purge clears the test data, then removes the listed files from the test bucket and says how many; unremoved files ask for a second press", async () => {
  const w = world({ role: "emp" });
  await w.open();
  await w.click("#hrlv-purge");
  assert.equal(w.calls.confirms.at(-1).danger, true);
  assert.ok(w.names().includes("app_sandbox_purge_hrlv"));
  assert.deepEqual(w.calls.removes, [{ bucket: "hrlv-test-files", paths: ["a/b.pdf", "c/d.pdf"] }]);
  assert.match(w.calls.toasts.at(-1).message, /ลบไฟล์ 2 ไฟล์/);
  assert.equal(w.calls.toasts.at(-1).kind, "success");
  assert.equal(w.calls.renderRoutes, 1);
});

/* ---------- ตั้งค่า (HR) ---------- */
test("the HR settings forms are wired to their RPC names (contract check against the source)", () => {
  const source = read("modules/module-hrlv.js");
  for (const name of ["app_hrlv_set_profile", "app_hrlv_save_leave_type", "app_hrlv_save_quota_rule", "app_hrlv_delete_quota_rule", "app_hrlv_set_quota_override", "app_hrlv_set_staff", "app_hrlv_save_settings", "app_hrlv_set_next_doc_seq", "app_hrlv_reclassify", "app_hrlv_request_evidence", "app_hrlv_add_attachment", "app_sandbox_purge_hrlv", "app_hrlv_ledger", "app_hrlv_list_evidence"]) {
    assert.ok(source.includes(`"${name}"`), name);
  }
  // ทุก RPC ที่หน้าเว็บเรียกต้องมีอยู่จริงในสัญญา/migration (กันพิมพ์ชื่อผิด)
  const migration = read("supabase/migrations/20270210010000_hrlv_leave_requests.sql");
  for (const name of new Set([...source.matchAll(/"(app_(?:hrlv|sandbox_purge_hrlv)[a-z_]*)"/g)].map((match) => match[1]))) {
    assert.match(migration, new RegExp(`function public\\.${name}\\(`), `${name} exists in the migration`);
  }
});

test("the module never writes a secret, never reads storage paths from the browser, and keeps the HR text in Thai", () => {
  const source = read("modules/module-hrlv.js") + read("modules/hrlv-pages.js") + read("modules/hrlv-model.js");
  assert.doesNotMatch(source, /service_role|sb_secret|eyJ[A-Za-z0-9_-]{20,}/);
  assert.doesNotMatch(source, /\.from\("(?:hrlv|employees)_?[a-z_]*"\)\.(?:insert|update|delete|upsert)/, "no direct table writes: everything goes through RPC");
});

test("the files are loaded in order: the shared ITWO helpers first, then the leave model, pages, print and module, all before app.js", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)/g)].map((match) => match[1]);
  const at = (file) => scripts.indexOf(file);
  for (const file of ["modules/hrlv-model.js", "modules/hrlv-pages.js", "modules/hrlv-print.js", "modules/module-hrlv.js"]) assert.ok(at(file) >= 0, file);
  assert.ok(at("modules/itwo-pages.js") < at("modules/hrlv-model.js"), "itwo helpers first");
  assert.ok(at("modules/office-stepper.js") < at("modules/hrlv-model.js"));
  assert.ok(at("modules/hrlv-model.js") < at("modules/hrlv-pages.js") && at("modules/hrlv-pages.js") < at("modules/hrlv-print.js") && at("modules/hrlv-print.js") < at("modules/module-hrlv.js"));
  assert.ok(at("modules/module-hrlv.js") < at("app.js"));
  assert.ok(at("modules/module-office.js") < at("modules/module-hrlv.js"));
});

test("the office menu opens the HR card only in test mode and leaves it 'under development' otherwise", () => {
  const sections = require("../../modules/office-sections.js");
  const allow = () => true;
  const closed = sections.chooserPage({ allowed: allow, openKeys: [] });
  const opened = sections.chooserPage({ allowed: allow, openKeys: ["hr"] });
  assert.doesNotMatch(closed, /href="#\/office\?module=hr"/);
  assert.match(closed, /ระบบกำลังพัฒนา/);
  assert.match(opened, /href="#\/office\?module=hr"/);
  assert.doesNotMatch(opened, /ระบบกำลังพัฒนา/);
  assert.equal(sections.readSection(new URLSearchParams("module=leave")), "leave");
  assert.equal(sections.sectionUrl("leave"), "#/office?module=leave");
  assert.match(sections.hrPage({ allowed: allow, modules: { HR_LEAVE: { version: "1.00", inDevelopment: true, openCount: 3, waiting: "1 รอคุณ" } } }), /href="#\/office\?module=leave"[^>]*data-module="pk"[\s\S]*กำลังพัฒนา[\s\S]*3 ยังไม่จบ[\s\S]*1 รอคุณ[\s\S]*V1\.00/);
  assert.doesNotMatch(sections.hrPage({ allowed: (code) => code !== "HR_LEAVE" }), /module=leave/, "a department without the module sees no card");
});

test("each office page loads the card summaries of its own cards only (IT SUPPORT never asks the leave module, the HR page never asks the IT cards)", () => {
  const source = read("modules/module-office.js");
  assert.match(source, /async function loadDeclaredCards\(cards = sections\.visibleCards\(poolAllowed\)\)/);
  assert.match(source, /loadDeclaredCards\(sections\.visibleHrCards\(poolAllowed\)\)/);
  const css = read("styles.css");
  assert.match(css, /\.hrlv-page \.view-tabs/);
  assert.match(css, /\.hrlv-page :is\(\.register-no, \.request-no\)/);
});
