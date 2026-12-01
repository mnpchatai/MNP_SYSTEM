import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";

const require = createRequire(import.meta.url);
const api = require("../../modules/admin-departments.js");
const { normalizeCode, validateInput, isRpcMissing, errorText, filterRows, rowHtml, tableRowsHtml, formHtml, sectionHtml } = api;

const row = (overrides = {}) => ({
  id: "d1", code: "HR", name_th: "ทรัพยากรบุคคล", name_en: "Human Resources", is_active: true, is_repair_site: false,
  active_employee_count: 3, usage: [{ label: "พนักงาน", count: 3 }],
  can_change_code: false, can_delete: false, can_deactivate: false,
  code_locked_reason: "แก้ชื่อย่อไม่ได้ เพราะมีข้อมูลใช้แผนกนี้อยู่แล้ว: พนักงาน 3",
  delete_blocked_reason: "ลบไม่ได้", deactivate_blocked_reason: "ปิดใช้งานไม่ได้ เพราะยังมีพนักงานที่ใช้งานอยู่ 3 คน",
  ...overrides,
});

test("normalizeCode trims and upper-cases", () => {
  assert.equal(normalizeCode(" hr1 "), "HR1");
  assert.equal(normalizeCode(null), "");
});

test("validateInput accepts a good department and explains each bad field in Thai", () => {
  assert.equal(validateInput({ code: "hr", nameTh: "ทรัพยากรบุคคล", nameEn: "" }), null);
  assert.equal(validateInput({ code: "AB12CD", nameTh: "x", nameEn: "y" }), null);
  for (const code of ["", "A", "1AB", "ABCDEFG", "A-B", "A B", "กข"]) {
    assert.match(validateInput({ code, nameTh: "ทดสอบ", nameEn: "" }) ?? "", /ชื่อย่อแผนก/, `code "${code}" must be rejected`);
  }
  assert.match(validateInput({ code: "HR", nameTh: "   ", nameEn: "" }) ?? "", /ชื่อแผนก \(ไทย\)/);
  assert.match(validateInput({ code: "HR", nameTh: "x".repeat(121), nameEn: "" }) ?? "", /ชื่อแผนก \(ไทย\)/);
  assert.match(validateInput({ code: "HR", nameTh: "ทดสอบ", nameEn: "y".repeat(121) }) ?? "", /ชื่อแผนก \(อังกฤษ\)/);
});

test("isRpcMissing recognises a function that is not deployed yet", () => {
  assert.equal(isRpcMissing({ code: "PGRST202" }), true);
  assert.equal(isRpcMissing({ code: "42883" }), true);
  assert.equal(isRpcMissing({ code: "23503" }), false);
  assert.equal(isRpcMissing(null), false);
});

test("errorText shows Thai database messages as they are and delegates the rest", () => {
  const friendly = () => "แปลโดยแอป";
  assert.equal(errorText({ message: "ลบไม่ได้ เพราะมีข้อมูลใช้แผนกนี้อยู่แล้ว: พนักงาน 3" }, friendly), "ลบไม่ได้ เพราะมีข้อมูลใช้แผนกนี้อยู่แล้ว: พนักงาน 3");
  assert.equal(errorText({ message: "NOT_AUTHORIZED" }, friendly), "แปลโดยแอป");
  assert.equal(errorText({ message: "NOT_AUTHORIZED" }), "เกิดข้อผิดพลาด ลองอีกครั้ง");
});

test("filterRows searches code and both names and filters by status", () => {
  const rows = [row(), row({ id: "d2", code: "IT", name_th: "สารสนเทศ", name_en: "Information Technology", is_active: false })];
  assert.deepEqual(filterRows(rows, { query: "hr" }).map((r) => r.id), ["d1"]);
  assert.deepEqual(filterRows(rows, { query: "สารสน" }).map((r) => r.id), ["d2"]);
  assert.deepEqual(filterRows(rows, { query: "information" }).map((r) => r.id), ["d2"]);
  assert.deepEqual(filterRows(rows, { status: "active" }).map((r) => r.id), ["d1"]);
  assert.deepEqual(filterRows(rows, { status: "inactive" }).map((r) => r.id), ["d2"]);
  assert.equal(filterRows(rows, { query: "ไม่มีแผนกนี้" }).length, 0);
  assert.equal(filterRows(rows).length, 2);
});

test("rowHtml shows delete only when the database says it is allowed and escapes every value", () => {
  assert.doesNotMatch(rowHtml(row()), /data-dept-delete/);
  assert.match(rowHtml(row({ can_delete: true })), /data-dept-delete="d1"/);
  assert.match(rowHtml(row()), /data-dept-deactivate="d1"/);
  assert.match(rowHtml(row({ is_active: false })), /data-dept-activate="d1"/);
  assert.match(rowHtml(row({ is_active: false })), /ปิดใช้งาน/);
  assert.match(rowHtml(row({ is_repair_site: true })), /<td class="center">ใช่<\/td>/);
  const hostile = rowHtml(row({ id: '"><script>', code: "<b>", name_th: "<img src=x onerror=1>", name_en: "&" }));
  assert.doesNotMatch(hostile, /<script>|<b>|<img/);
  assert.match(hostile, /&lt;img src=x onerror=1&gt;/);
});

test("tableRowsHtml explains an empty search result", () => {
  assert.match(tableRowsHtml([]), /ไม่พบแผนก/);
  assert.equal((tableRowsHtml([row(), row({ id: "d2" })]).match(/<tr/g) ?? []).length, 2);
});

test("formHtml: a new department has an editable code, a locked one shows the reason", () => {
  const add = formHtml(null);
  assert.match(add, /เพิ่มแผนกใหม่/);
  assert.doesNotMatch(add, /id="dept-code"[^>]*disabled/);

  const locked = formHtml(row());
  assert.match(locked, /แก้ไขแผนก HR/);
  assert.match(locked, /id="dept-code"[^>]*disabled/);
  assert.match(locked, /แก้ชื่อย่อไม่ได้ เพราะมีข้อมูลใช้แผนกนี้อยู่แล้ว: พนักงาน 3/);

  const open = formHtml(row({ can_change_code: true, code_locked_reason: null }));
  assert.doesNotMatch(open, /id="dept-code"[^>]*disabled/);

  // ชื่ออังกฤษที่เท่ากับชื่อไทย (ฐานข้อมูลเติมให้) แสดงเป็นช่องว่างให้แก้ง่าย
  assert.match(formHtml(row({ name_en: "ทรัพยากรบุคคล" })), /name="name_en"[^>]*value=""/);
  assert.match(formHtml(row({ is_repair_site: true })), /name="is_repair_site" checked/);
});

test("sectionHtml opens the form for add and for edit but not for an unknown id", () => {
  const base = { rows: [row()], editing: null, query: "", status: "all" };
  assert.doesNotMatch(sectionHtml(base), /dept-form/);
  assert.match(sectionHtml(base), /data-dept-add/);
  assert.match(sectionHtml({ ...base, editing: "new" }), /เพิ่มแผนกใหม่/);
  assert.match(sectionHtml({ ...base, editing: "d1" }), /แก้ไขแผนก HR/);
  assert.doesNotMatch(sectionHtml({ ...base, editing: "missing" }), /dept-form/);
});

// ---------- mount: จำลอง DOM ขั้นต่ำเพื่อเช็กการเรียก RPC และ fallback ----------
function fakeHost() {
  return { innerHTML: "", querySelector: () => null };
}

test("mount hides the section quietly when the RPC is not deployed yet", async () => {
  api.resetAvailabilityForTest();
  const host = fakeHost();
  const calls = [];
  const sb = { rpc: async (name) => { calls.push(name); return { data: null, error: { code: "PGRST202", message: "Could not find the function" } }; } };
  const result = await api.mount(host, { sb, showToast() {}, confirmDialog: async () => true, friendlyError: String });
  assert.equal(result, false);
  assert.deepEqual(calls, ["app_admin_list_departments"]);
  assert.equal(api.isUnavailable(), true);
  assert.match(host.innerHTML, /ยังไม่เปิดใช้ส่วนจัดการแผนก/);
  api.resetAvailabilityForTest();
});

test("mount shows a Thai message for other load errors and stays available", async () => {
  api.resetAvailabilityForTest();
  const host = fakeHost();
  const sb = { rpc: async () => ({ data: null, error: { code: "42501", message: "NOT_AUTHORIZED" } }) };
  const result = await api.mount(host, { sb, showToast() {}, confirmDialog: async () => true, friendlyError: () => "คุณไม่มีสิทธิ์ดำเนินการนี้" });
  assert.equal(result, true);
  assert.equal(api.isUnavailable(), false);
  assert.match(host.innerHTML, /คุณไม่มีสิทธิ์ดำเนินการนี้/);
});

test("mount without a host does nothing", async () => {
  assert.equal(await api.mount(null, {}), false);
});

test("wiring: index.html loads the module before app.js with the same ?v= and app.js mounts the tab", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)\?v=([^"]+)"/g)].map((m) => ({ file: m[1], token: m[2] }));
  const at = (file) => scripts.findIndex((item) => item.file === file);
  assert.ok(at("modules/admin-departments.js") >= 0, "admin-departments.js must be loaded");
  assert.ok(at("modules/admin-departments.js") < at("app.js"));
  assert.equal(scripts[at("modules/admin-departments.js")].token, scripts[at("app.js")].token);
  const app = readFileSync(new URL("../../app.js", import.meta.url), "utf8");
  assert.match(app, /"holidays", "departments", "sandbox"/);
  assert.match(app, /MNP_ADMIN_DEPARTMENTS\?\.mount\(document\.querySelector\("#admin-departments"\)/);
  assert.match(app, /href="#\/admin\?tab=departments"/);
});
