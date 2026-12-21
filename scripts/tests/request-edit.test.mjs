// กติกาของการแก้ไขรายละเอียดใบโดยผู้แจ้ง (modules/request-edit.js) ตรงกับ public.app_edit_request
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

await import("../../modules/request-edit.js");
const rules = globalThis.MNP_REQUEST_EDIT;

const me = { id: "e-me" };
const generalType = { code: "MANAGEMENT", uses_repair_workflow: false, form_schema: { fields: ["attachment_note"] } };
const repairType = { code: "MT_REPAIR", uses_repair_workflow: true, form_schema: null };
const pending = [{ status: "pending", acted_at: null }, { status: "pending", acted_at: null }];
const generalRequest = (extra = {}) => ({
  requester_id: "e-me", status: "pending_approval", title: "ขอปรับกะ", description: "รายละเอียดเดิม", assignee_id: null,
  details: { attachment_note: "ใบเสนอราคา", cc_other_note: "บัญชี" }, ...extra,
});
const repairRequest = (extra = {}) => ({
  requester_id: "e-me", status: "pending_approval", title: "เครื่อง A — ท่อรั่ว", description: "ท่อรั่ว", needed_date: "2030-01-15", is_urgent: false,
  assignee_id: null, details: {}, ...extra,
});
const can = (overrides = {}) => rules.canEdit({ request: generalRequest(), type: generalType, steps: pending, technicianIds: [], employee: me, ...overrides });

test("only the requester can edit", () => {
  assert.equal(can(), true);
  assert.equal(can({ employee: { id: "e-other" } }), false);
  assert.equal(can({ employee: null }), false);
  assert.equal(can({ request: null }), false);
});

test("pending_approval is editable only while no step has a decision", () => {
  assert.equal(can({ steps: [{ status: "approved", acted_at: "2026-12-01T01:00:00Z" }, { status: "pending", acted_at: null }] }), false);
  assert.equal(can({ steps: [{ status: "pending", acted_at: "2026-12-01T01:00:00Z" }] }), false);
  assert.equal(can({ steps: [] }), true);
});

test("more_info is editable even after earlier steps were approved", () => {
  const steps = [{ status: "approved", acted_at: "2026-12-01T01:00:00Z" }, { status: "more_info", acted_at: "2026-12-01T02:00:00Z" }];
  assert.equal(can({ request: generalRequest({ status: "more_info" }), steps }), true);
});

test("every other status is closed to edits", () => {
  for (const status of ["draft", "approved", "rejected", "cancelled", "in_progress", "completed", "pending_assign", "assigned", "pending_verify", "acknowledged"]) {
    assert.equal(can({ request: generalRequest({ status }) }), false, status);
  }
});

test("IT_REPAIR is never offered", () => {
  assert.equal(can({ type: { code: "IT_REPAIR", uses_repair_workflow: false, form_schema: { fields: ["asset_code"] } } }), false);
});

test("a repair request is closed once a technician is assigned", () => {
  const base = { request: repairRequest(), type: repairType };
  assert.equal(can(base), true);
  assert.equal(can({ ...base, request: repairRequest({ assignee_id: "e-tech" }) }), false);
  assert.equal(can({ ...base, technicianIds: ["e-tech"] }), false);
});

test("a generic request keeps the title, description and the form fields except the cc note", () => {
  const fields = rules.fieldsFor({ request: generalRequest({ details: { attachment_note: "ใบเสนอราคา", cc_other_note: "บัญชี", extra_key: "x" } }), type: generalType, labels: { attachment_note: "สิ่งที่แนบมาด้วย" } });
  assert.deepEqual(fields.map((field) => field.name), ["title", "description", "d_attachment_note", "d_extra_key"]);
  const note = fields.find((field) => field.name === "d_attachment_note");
  assert.equal(note.label, "สิ่งที่แนบมาด้วย");
  assert.equal(note.value, "ใบเสนอราคา");
  assert.equal(fields.find((field) => field.name === "d_extra_key").label, "extra_key");
  assert.ok(!fields.some((field) => field.key === "cc_other_note"));
});

test("form-schema fields the request does not have yet are still offered", () => {
  const fields = rules.fieldsFor({ request: generalRequest({ details: {} }), type: generalType });
  assert.ok(fields.some((field) => field.key === "attachment_note" && field.value === ""));
});

test("detail fields use a date or number input only when the stored value fits it", () => {
  const type = { code: "X", form_schema: { fields: ["required_date", "estimated_cost", "odometer"] } };
  const fields = rules.fieldsFor({ request: generalRequest({ details: { required_date: "2030-02-01", estimated_cost: "1200", odometer: "abc" } }), type });
  const by = Object.fromEntries(fields.filter((field) => field.key).map((field) => [field.key, field.input]));
  assert.deepEqual(by, { required_date: "date", estimated_cost: "number", odometer: "text" });
});

test("a repair request edits the symptom text, needed date and urgent flag only, with the MT form labels", () => {
  const fields = rules.fieldsFor({ request: repairRequest(), type: repairType });
  assert.deepEqual(fields.map((field) => field.name), ["description", "needed_date", "is_urgent"]);
  assert.deepEqual(fields.map((field) => field.label), ["อาการ / รายละเอียด", "วันที่ต้องการใช้งาน (ถ้ามี)", "แจ้งด่วน"]);
  assert.equal(fields[1].value, "2030-01-15");
  assert.equal(fields[2].value, false);
});

test("validate follows the database limits", () => {
  const fields = rules.fieldsFor({ request: generalRequest(), type: generalType });
  const ok = { title: "หัวข้อใหม่", description: "รายละเอียดใหม่", d_attachment_note: "x" };
  assert.deepEqual(rules.validate({ fields, values: ok }), []);
  assert.deepEqual(rules.validate({ fields, values: { ...ok, title: " ab " } }).map((error) => error.name), ["title"]);
  assert.deepEqual(rules.validate({ fields, values: { ...ok, title: "ก".repeat(201) } }).map((error) => error.name), ["title"]);
  assert.deepEqual(rules.validate({ fields, values: { ...ok, description: "ab" } }).map((error) => error.name), ["description"]);
  assert.deepEqual(rules.validate({ fields, values: { ...ok, description: "ก".repeat(5001) } }).map((error) => error.name), ["description"]);
  assert.deepEqual(rules.validate({ fields, values: { ...ok, d_attachment_note: "ก".repeat(2001) } }).map((error) => error.name), ["d_attachment_note"]);
});

test("validate refuses a past needed date only when the date was changed", () => {
  const fields = rules.fieldsFor({ request: repairRequest({ needed_date: "2020-01-01" }), type: repairType });
  const base = { description: "ท่อรั่ว", needed_date: "2020-01-01", is_urgent: false };
  assert.deepEqual(rules.validate({ fields, values: base, todayIso: "2026-12-03" }), []);
  assert.deepEqual(rules.validate({ fields, values: { ...base, needed_date: "2026-12-02" }, todayIso: "2026-12-03" }).map((error) => error.name), ["needed_date"]);
  assert.deepEqual(rules.validate({ fields, values: { ...base, needed_date: "2026-12-03" }, todayIso: "2026-12-03" }), []);
  assert.deepEqual(rules.validate({ fields, values: { ...base, needed_date: "" }, todayIso: "2026-12-03" }), []);
});

test("buildChanges keeps only the changed fields", () => {
  const fields = rules.fieldsFor({ request: generalRequest(), type: generalType });
  const same = { title: "ขอปรับกะ", description: "รายละเอียดเดิม", d_attachment_note: "ใบเสนอราคา" };
  assert.deepEqual(rules.buildChanges({ fields, values: same }), {});
  assert.deepEqual(rules.buildChanges({ fields, values: { ...same, title: "  ขอปรับกะใหม่  " } }), { title: "ขอปรับกะใหม่" });
  assert.deepEqual(rules.buildChanges({ fields, values: { ...same, d_attachment_note: "" } }), { details: { attachment_note: "" } });
  assert.deepEqual(rules.buildChanges({ fields, values: { ...same, description: "ใหม่ทั้งหมด", d_attachment_note: "สองฉบับ" } }), { description: "ใหม่ทั้งหมด", details: { attachment_note: "สองฉบับ" } });
});

test("buildChanges for a repair request sends null to clear the date and the flag as a boolean", () => {
  const fields = rules.fieldsFor({ request: repairRequest(), type: repairType });
  const same = { description: "ท่อรั่ว", needed_date: "2030-01-15", is_urgent: false };
  assert.deepEqual(rules.buildChanges({ fields, values: same }), {});
  assert.deepEqual(rules.buildChanges({ fields, values: { ...same, needed_date: "" } }), { needed_date: null });
  assert.deepEqual(rules.buildChanges({ fields, values: { ...same, needed_date: "2030-02-01", is_urgent: true } }), { needed_date: "2030-02-01", is_urgent: true });
});

test("a history entry reads field: old → new and shortens long text", () => {
  const edit = { id: "1", created_at: "2026-12-03T05:00:00Z", after_step_name: null, old_values: { title: "เดิม", details: { attachment_note: null } }, new_values: { title: "ใหม่", details: { attachment_note: "ก".repeat(200) } } };
  const entries = rules.entriesOf(edit, { labels: { attachment_note: "สิ่งที่แนบมาด้วย" } });
  assert.equal(rules.formatEntry(entries[0]), "หัวข้อ: เดิม → ใหม่");
  assert.equal(entries[1].label, "สิ่งที่แนบมาด้วย");
  assert.equal(entries[1].oldText, "(ว่าง)");
  assert.equal(Array.from(entries[1].newText).length, 80);
  assert.ok(entries[1].newText.endsWith("…"));
});

test("a repair history hides the derived title and formats booleans and dates", () => {
  const edit = { id: "2", created_at: "2026-12-03T05:00:00Z", old_values: { title: "A — เดิม", description: "เดิม", needed_date: "2030-01-15", is_urgent: false }, new_values: { title: "A — ใหม่", description: "ใหม่", needed_date: null, is_urgent: true } };
  const lines = rules.entriesOf(edit, { isRepair: true, formatDate: (value) => `วันที่ ${value}` }).map(rules.formatEntry);
  assert.deepEqual(lines, [
    "อาการ / รายละเอียด: เดิม → ใหม่",
    "วันที่ต้องการใช้งาน: วันที่ 2030-01-15 → (ว่าง)",
    "แจ้งด่วน: ไม่ใช่ → ใช่",
  ]);
});

test("the timeline item names the editor and the step approved before the edit", () => {
  const plain = rules.timelineItem({ edit: { id: "3", created_at: "2026-12-03T05:00:00Z", after_step_name: null, old_values: { description: "เดิม" }, new_values: { description: "ใหม่" } }, actorName: "สายฝน พนักงาน" });
  assert.deepEqual(plain, { id: "edit-3", at: "2026-12-03T05:00:00Z", title: "แก้ไขรายละเอียด", detail: "สายฝน พนักงาน", message: "รายละเอียด: เดิม → ใหม่" });
  const after = rules.timelineItem({ edit: { id: "4", created_at: "2026-12-03T06:00:00Z", after_step_name: "ผู้จัดการโรงงาน", old_values: { title: "ก" , description: "ข" }, new_values: { title: "ค", description: "ง" } }, actorName: "—" });
  assert.equal(after.title, "แก้ไขรายละเอียด · แก้ไขหลังผู้จัดการโรงงานอนุมัติ");
  assert.equal(after.detail, "ผู้แจ้ง");
  assert.equal(after.message, "หัวข้อ: ก → ค\nรายละเอียด: ข → ง");
});

test("lastEditAt returns the newest edit time or an empty text", () => {
  assert.equal(rules.lastEditAt([]), "");
  assert.equal(rules.lastEditAt(undefined), "");
  assert.equal(rules.lastEditAt([{ created_at: "2026-12-03T05:00:00Z" }, { created_at: "2026-12-03T07:00:00Z" }, { created_at: "2026-12-02T01:00:00Z" }]), "2026-12-03T07:00:00Z");
});

test("the page loads the module before app.js and wires the database error codes", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)\?v=([^"]+)"/g)].map((match) => match[1]);
  assert.ok(scripts.indexOf("modules/request-edit.js") >= 0, "request-edit.js is loaded");
  assert.ok(scripts.indexOf("modules/request-edit.js") < scripts.indexOf("app.js"), "before app.js");
  const app = readFileSync(new URL("../../app.js", import.meta.url), "utf8");
  for (const code of ["REQUEST_NOT_EDITABLE", "REQUEST_TYPE_NOT_EDITABLE", "NO_CHANGES", "INVALID_CHANGES", "INVALID_DETAILS", "INVALID_NEEDED_DATE"]) {
    assert.ok(app.includes(`${code}:`), `friendlyError maps ${code}`);
  }
});

// ---- สำเนาถึงแผนก (ตรงกับ public.app_edit_request_cc) ----
const mgType = { code: "MANAGEMENT" };
const ccRequest = (status, extra = {}) => ({ requester_id: "e-me", status, cc_department_ids: ["d-qa"], details: { cc_other_note: "บัญชี" }, ...extra });
const canCc = (overrides = {}) => rules.canEditCc({ request: ccRequest("pending_approval"), type: mgType, employee: me, ...overrides });

test("cc: only the requester of a MANAGEMENT request can edit the copy list", () => {
  assert.equal(canCc(), true);
  assert.equal(canCc({ employee: { id: "e-other" } }), false);
  assert.equal(canCc({ employee: null }), false);
  assert.equal(canCc({ request: null }), false);
  assert.equal(canCc({ type: { code: "MT_REPAIR" } }), false);
  assert.equal(canCc({ type: undefined }), false);
});

test("cc: editable until the request is closed, including after approval", () => {
  for (const status of ["pending_approval", "more_info", "approved", "in_progress"]) {
    assert.equal(canCc({ request: ccRequest(status) }), true, status);
  }
  for (const status of ["rejected", "cancelled", "completed", "acknowledged", "draft"]) {
    assert.equal(canCc({ request: ccRequest(status) }), false, status);
  }
  // ต่างจากการแก้รายละเอียด: ขั้นที่อนุมัติแล้วไม่ทำให้แก้สำเนาไม่ได้
  assert.equal(rules.ccIsFinal(ccRequest("approved")), true);
  assert.equal(rules.ccIsFinal(ccRequest("more_info")), false);
});

test("cc: departments missing from the grid are kept when saving", () => {
  assert.deepEqual(rules.ccSelection({ currentIds: ["d-qa", "d-old"], shownIds: ["d-qa", "d-pp"], checkedIds: ["d-pp"] }), ["d-old", "d-pp"]);
  assert.deepEqual(rules.ccSelection({ currentIds: ["d-qa"], shownIds: ["d-qa"], checkedIds: [] }), []);
  assert.deepEqual(rules.ccSelection({ currentIds: [], shownIds: ["d-qa"], checkedIds: ["d-qa", "d-qa"] }), ["d-qa"]);
});

test("cc: the diff lists added and removed departments and detects no change", () => {
  assert.deepEqual(rules.ccDiff({ before: ["a", "b"], after: ["b", "c"] }), { added: ["c"], removed: ["a"] });
  assert.equal(rules.ccUnchanged({ currentIds: ["a", "b"], nextIds: ["b", "a"], currentNote: " x ", nextNote: "x" }), true);
  assert.equal(rules.ccUnchanged({ currentIds: ["a"], nextIds: ["a", "b"], currentNote: "", nextNote: "" }), false);
  assert.equal(rules.ccUnchanged({ currentIds: ["a"], nextIds: ["a"], currentNote: "x", nextNote: "" }), false);
});

test("cc: the other-note is limited to 200 characters", () => {
  assert.equal(rules.ccNoteError("ก".repeat(200)), "");
  assert.notEqual(rules.ccNoteError("ก".repeat(201)), "");
});

test("cc: removing a department after approval asks for confirmation, adding does not", () => {
  const approved = ccRequest("approved");
  const confirmation = rules.ccConfirm({ request: approved, removedCodes: ["QA", "PP"] });
  assert.match(confirmation.title, /QA, PP/);
  assert.match(confirmation.message, /เปิดอ่านใบนี้ไม่ได้อีก/);
  assert.equal(rules.ccConfirm({ request: approved, removedCodes: [] }), null);
  assert.equal(rules.ccConfirm({ request: ccRequest("pending_approval"), removedCodes: ["QA"] }), null);
});

test("cc: the saved message mentions notifications only for an approved request with new departments", () => {
  assert.equal(rules.ccSavedMessage({ request: ccRequest("approved"), addedCodes: ["PP"] }), "บันทึกสำเนาถึงแผนกแล้ว · แจ้งเตือนแผนก PP แล้ว");
  assert.equal(rules.ccSavedMessage({ request: ccRequest("approved"), addedCodes: [] }), "บันทึกสำเนาถึงแผนกแล้ว");
  assert.equal(rules.ccSavedMessage({ request: ccRequest("pending_approval"), addedCodes: ["PP"] }), "บันทึกสำเนาถึงแผนกแล้ว");
  assert.match(rules.ccHint(ccRequest("approved")), /แจ้งเตือน/);
  assert.match(rules.ccHint(ccRequest("pending_approval")), /อนุมัติครบ/);
});

test("cc: a missing database function is reported politely and other errors fall back", () => {
  const missing = { code: "PGRST202", message: "Could not find the function public.app_edit_request_cc(...) in the schema cache" };
  assert.equal(rules.isMissingFunctionError(missing), true);
  assert.equal(rules.ccErrorMessage(missing, () => "x"), rules.MISSING_FUNCTION_TEXT);
  assert.equal(rules.ccErrorMessage({ message: "REQUEST_NOT_EDITABLE" }, () => "x").includes("ปิดแล้ว"), true);
  assert.equal(rules.ccErrorMessage({ message: "INVALID_CC_OTHER_NOTE" }, () => "x").includes("200"), true);
  assert.equal(rules.ccErrorMessage({ message: "INVALID_CC_DEPARTMENTS" }, (error) => `fallback:${error.message}`), "fallback:INVALID_CC_DEPARTMENTS");
  assert.equal(rules.isMissingFunctionError({ message: "NOT_AUTHORIZED" }), false);
});

test("cc: the timeline shows department codes, added and removed, under its own title", () => {
  const edit = {
    id: "c1", created_at: "2026-12-21T03:00:00Z", edited_by: "e-me", after_step_name: "ผู้จัดการทั่วไป",
    old_values: { cc_departments: ["QA"], cc_other_note: "บัญชี" },
    new_values: { cc_departments: ["PP", "QA"], cc_other_note: null },
  };
  const item = rules.timelineItem({ edit, actorName: "สายฝน" });
  assert.equal(item.title, "แก้ไขสำเนาถึงแผนก · แก้ไขหลังผู้จัดการทั่วไปอนุมัติ");
  assert.equal(item.detail, "สายฝน");
  assert.equal(item.message, "สำเนาถึงแผนก: เพิ่ม PP\nสำเนาถึงแผนก (อื่นๆ): บัญชี → (ว่าง)");
  const onlyRemoved = rules.entriesOf({ old_values: { cc_departments: ["PP", "QA"] }, new_values: { cc_departments: [] } });
  assert.equal(rules.formatEntry(onlyRemoved[0]), "สำเนาถึงแผนก: เอาออก PP, QA");
  assert.equal(onlyRemoved[0].newText, "(ไม่มี)");
  // แถวที่แก้รายละเอียดทั่วไปยังใช้หัวเดิม
  assert.equal(rules.timelineItem({ edit: { id: "g1", created_at: "2026-12-21T03:00:00Z", old_values: { title: "ก" }, new_values: { title: "ข" } } }).title, "แก้ไขรายละเอียด");
});

test("cc: the page wires module-mg to the new function and passes the employee and type to loadDetail", () => {
  const mg = readFileSync(new URL("../../modules/module-mg.js", import.meta.url), "utf8");
  assert.ok(mg.includes('sb.rpc("app_edit_request_cc"'), "calls the RPC");
  assert.ok(mg.includes('action: "edit-cc"'), "the copy card is a button for the requester");
  const app = readFileSync(new URL("../../app.js", import.meta.url), "utf8");
  assert.ok(app.includes("separateModule.loadDetail({ sb, request, steps, directory, employee, type,"), "app.js passes employee and type");
});
