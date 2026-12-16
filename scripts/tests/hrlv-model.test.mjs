import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// ข้อมูลล้วนของใบลาออนไลน์ (modules/hrlv-model.js): ป้ายสถานะ/กลุ่มลา การนับวัน ตรวจฟอร์ม ปุ่มตาม allowed_actions สายอนุมัติ ทะเบียนรายปี งานหน้าแรก และกติกาตั้งค่า
const require = createRequire(import.meta.url);
globalThis.MNP_ITWO_MODEL = require("../../modules/itwo-model.js");
require("../../modules/office-stepper.js"); // ตั้ง globalThis.MNP_OFFICE_STEPPER เอง
require("../../modules/form-steps.js");
const stepsApi = globalThis.MNP_FORM_STEPS;
const model = require("../../modules/hrlv-model.js");

const D = 480; // นาทีต่อวัน
const TYPES = [
  { id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, sort_order: 10, attach_hint_days: null, max_backdate_days: null },
  { id: 2, name_th: "ลาป่วย", pay_group: "plus", is_active: true, sort_order: 20, attach_hint_days: 3, max_backdate_days: 7 },
  { id: 3, name_th: "ลาไม่ได้รับค่าจ้าง", pay_group: "minus", is_active: true, sort_order: 30, attach_hint_days: null, max_backdate_days: null },
  { id: 4, name_th: "ลาเก่า", pay_group: "plus", is_active: false, sort_order: 5 },
];

/* ---------- เปิดใช้ / กลุ่มลา / ป้าย ---------- */
test("the module is limited to test mode by one flag, and the card code and palette are fixed", () => {
  assert.equal(model.SANDBOX_ONLY, true, "owner 04/12/2026: sandbox only until told otherwise");
  assert.equal(model.MODULE_CODE, "HR_LEAVE");
  assert.equal(model.PALETTE, "pk");
  assert.match(model.MODULE_VERSION, /^\d+\.\d{2}$/);
});

test("pay groups are labelled leave+ / leave- and the final approver follows the employment type", () => {
  assert.equal(model.payGroupLabel("plus"), "ลา+ (ไม่หักเงิน)");
  assert.equal(model.payGroupLabel("minus"), "ลา− (หักเงิน)");
  assert.equal(model.payGroupShort("minus"), "ลา−");
  assert.equal(model.finalApproverLabel("monthly"), "ผู้จัดการทั่วไป");
  assert.equal(model.finalApproverLabel("daily"), "ผู้จัดการโรงงาน");
  assert.equal(model.finalApproverLabel(null), "ผู้อนุมัติขั้นสุดท้าย");
  assert.equal(model.stepLabel("dept"), "ผู้จัดการแผนก");
  assert.equal(model.stepLabel("final", "daily"), "ผู้จัดการโรงงาน");
});

test("every status has a Thai label and a badge class; closed means approved, rejected or cancelled", () => {
  for (const status of ["pending_dept", "pending_hr", "pending_final", "approved", "rejected", "cancelled"]) {
    assert.ok(model.statusLabel(status), status);
    assert.ok(model.statusBadgeClass(status), status);
  }
  assert.deepEqual([...model.CLOSED_STATUSES], ["approved", "rejected", "cancelled"]);
  assert.equal(model.evidenceLabel("overdue"), "หลักฐานเลยกำหนด");
  assert.equal(model.evidenceText("requested", "2026-12-20"), "รอหลักฐาน · กำหนด 20/12/2569");
  assert.equal(model.evidenceText("received", "2026-12-20"), "ได้รับหลักฐานแล้ว");
  assert.equal(model.evidenceText("none"), "");
});

/* ---------- จำนวนวัน/ช่วงวันที่ ---------- */
test("durations are shown as days and hours from minutes (1 day = 8 hours)", () => {
  assert.equal(model.formatDuration(5 * D + 120), "5 วัน 2 ชม.");
  assert.equal(model.formatDuration(D), "1 วัน");
  assert.equal(model.formatDuration(240), "4 ชม.");
  assert.equal(model.formatDuration(90), "1.5 ชม.");
  assert.equal(model.formatDuration(0), "0 วัน");
  assert.equal(model.formatDuration(null), "");
  assert.deepEqual(model.splitMinutes(2 * D + 60), { days: 2, hours: 1 });
});

test("the leave period text covers full days, one day, half days and hours", () => {
  assert.equal(model.leavePeriodText({ unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-09" }), "07/12/2569 – 09/12/2569");
  assert.equal(model.leavePeriodText({ unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-07" }), "07/12/2569");
  assert.equal(model.leavePeriodText({ unit: "half_day", start_date: "2026-12-07", half: "pm" }), "07/12/2569 (ครึ่งวันบ่าย)");
  assert.equal(model.leavePeriodText({ unit: "hours", start_date: "2026-12-07", start_time: "09:00:00", end_time: "11:30:00" }), "07/12/2569 09:00–11:30 น.");
  assert.equal(model.leavePeriodText({}), "");
});

test("year options are shown in the Buddhist era but carry the Gregorian year", () => {
  const options = model.yearOptions("2026-12-04");
  assert.deepEqual(options.map((item) => item.value), ["2027", "2026", "2025", "2024", "2023"]);
  assert.equal(options[1].label, "2569");
  assert.equal(model.readYear("2025", 2026), 2025);
  assert.equal(model.readYear("abc", 2026), 2026);
  assert.equal(model.readYear("1999", 2026), 2026);
});

/* ---------- ยอดสิทธิ์ ---------- */
test("balance rows show limited entitlements with what is left, unlimited types as unlimited, and the reason when the entitlement is zero", () => {
  const rows = model.balanceRows({ items: [
    { leave_type_id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, limited: true, source: "rule", entitlement_minutes: 3 * D, used_minutes: D, pending_minutes: 240, remaining_minutes: 1.5 * D },
    { leave_type_id: 2, name_th: "พักผ่อน", pay_group: "plus", is_active: true, limited: true, source: "rule_not_yet", entitlement_minutes: 0, used_minutes: 0, pending_minutes: 0, remaining_minutes: 0 },
    { leave_type_id: 3, name_th: "ลาไม่ได้รับค่าจ้าง", pay_group: "minus", is_active: true, limited: false, source: "none", used_minutes: 2 * D, pending_minutes: 0 },
  ] });
  assert.equal(rows[0].entitlement, "3 วัน");
  assert.equal(rows[0].used, "1 วัน");
  assert.equal(rows[0].pending, "4 ชม.");
  assert.equal(rows[0].remaining, "1 วัน 4 ชม.");
  assert.equal(rows[0].exhausted, false);
  assert.equal(rows[1].exhausted, true);
  assert.equal(rows[1].note, "อายุงานยังไม่ถึงเกณฑ์");
  assert.equal(rows[2].entitlement, "ไม่จำกัด");
  assert.equal(rows[2].remaining, "");
  assert.deepEqual(model.balanceRows(null), []);
});

test("leave types are grouped plus/minus, inactive ones are hidden, and the first minus type is offered when the entitlement is refused", () => {
  const grouped = model.groupLeaveTypes(TYPES);
  assert.deepEqual(grouped.plus.map((type) => type.name_th), ["ลากิจ", "ลาป่วย"]);
  assert.deepEqual(grouped.minus.map((type) => type.name_th), ["ลาไม่ได้รับค่าจ้าง"]);
  assert.equal(model.firstMinusType(TYPES).id, 3);
  assert.equal(model.firstMinusType([TYPES[0]]), null);
  // ข้อความไทยของฐานข้อมูลเมื่อสิทธิ์ไม่พอ / ยังไม่มีสิทธิ์ → หน้าเว็บเสนอเปลี่ยนเป็นลา−
  assert.equal(model.isQuotaRefusal("สิทธิ์ลากิจปี 2569 ไม่พอ: สิทธิ์ทั้งปี 3 วัน ใช้ไป 3 วัน"), true);
  assert.equal(model.isQuotaRefusal("ยังไม่มีสิทธิ์พักผ่อนประจำปี (อายุงานยังไม่ถึงเกณฑ์)"), true);
  assert.equal(model.isQuotaRefusal("วันที่ลาซ้อนกับใบเดิม"), false);
  assert.equal(model.backdateNote(TYPES[1]), "ประเภทนี้ยื่นย้อนหลังได้ไม่เกิน 7 วัน (HR บันทึกแทนไม่จำกัด)");
  assert.equal(model.backdateNote(TYPES[0]), "");
  assert.match(model.attachHintText(3), /แนะนำให้แนบเอกสาร.*ไม่บังคับ/);
});

/* ---------- ฟอร์มยื่นใบลา ---------- */
const validForm = (over = {}) => ({ ...model.EMPTY_LEAVE_FORM, leave_type_id: "1", unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-08", reason: "ธุระ", ...over });
const errorsOf = (values, options = {}) => stepsApi.validate(model.leaveRules({ unit: () => values.unit, ...options }), values).map((error) => error.name);

test("a full-day leave needs a type, dates and a reason; the end date cannot precede the start", () => {
  assert.deepEqual(errorsOf(validForm()), []);
  assert.deepEqual(errorsOf(validForm({ leave_type_id: "", reason: "" })), ["leave_type_id", "reason"]);
  assert.deepEqual(errorsOf(validForm({ end_date: "" })), ["end_date"]);
  assert.deepEqual(errorsOf(validForm({ start_date: "2026-12-09", end_date: "2026-12-08" })), ["end_date"]);
  assert.deepEqual(errorsOf(validForm({ start_date: "" })), ["start_date"]);
});

test("half-day and hourly leaves do not need an end date; hourly needs a valid time range", () => {
  assert.deepEqual(errorsOf(validForm({ unit: "half_day", end_date: "" })), []);
  assert.deepEqual(errorsOf(validForm({ unit: "hours", end_date: "" })), ["start_time", "end_time"]);
  assert.deepEqual(errorsOf(validForm({ unit: "hours", end_date: "", start_time: "09:00", end_time: "11:00" })), []);
  assert.deepEqual(errorsOf(validForm({ unit: "hours", end_date: "", start_time: "11:00", end_time: "09:00" })), ["end_time"]);
});

test("filing for someone else needs the employee and the reason it was filed on their behalf", () => {
  assert.deepEqual(errorsOf(validForm(), { behalf: true }), ["employee_id", "filed_reason"]);
  assert.deepEqual(errorsOf(validForm({ employee_id: "e1", filed_reason: "ไม่แจ้งล่วงหน้า" }), { behalf: true }), []);
});

test("a leave across two calendar years is refused before sending, and the preview waits until the form is complete", () => {
  assert.equal(model.validateSpan(validForm({ start_date: "2026-12-30", end_date: "2027-01-02" })).name, "end_date");
  assert.equal(model.validateSpan(validForm()), null);
  assert.equal(model.previewReady(validForm()), true);
  assert.equal(model.previewReady(validForm({ end_date: "" })), false);
  assert.equal(model.previewReady(validForm({ start_date: "2026-12-30", end_date: "2027-01-02" })), false);
  assert.equal(model.previewReady(validForm({ unit: "hours", start_time: "09:00", end_time: "10:00" })), true);
  assert.equal(model.previewReady(validForm({ unit: "hours", start_time: "", end_time: "" })), false);
  assert.equal(model.previewReady(validForm({ leave_type_id: "" })), false);
});

test("RPC parameters follow the contract for each unit (no time for full days, one day for half days and hours)", () => {
  assert.deepEqual(model.createParams(validForm({ reason: "  ธุระ  " })), {
    p_leave_type_id: 1, p_unit: "full_day", p_start_date: "2026-12-07", p_end_date: "2026-12-08", p_half: null, p_start_time: null, p_end_time: null, p_reason: "ธุระ",
  });
  assert.deepEqual(model.createParams(validForm({ unit: "half_day", half: "pm", end_date: "2026-12-30" })), {
    p_leave_type_id: 1, p_unit: "half_day", p_start_date: "2026-12-07", p_end_date: "2026-12-07", p_half: "pm", p_start_time: null, p_end_time: null, p_reason: "ธุระ",
  });
  const hours = model.createParams(validForm({ unit: "hours", start_time: "09:00", end_time: "11:00" }));
  assert.equal(hours.p_start_time, "09:00");
  assert.equal(hours.p_end_date, "2026-12-07");
  assert.equal(model.previewParams(validForm(), "e9").p_employee_id, "e9");
  assert.equal(model.previewParams(validForm()).p_employee_id, null);
  const behalf = model.createForParams(validForm({ employee_id: "e9", filed_reason: " เหตุผลบันทึกแทน " }));
  assert.equal(behalf.p_employee_id, "e9");
  assert.equal(behalf.p_filed_reason, "เหตุผลบันทึกแทน");
  assert.equal("p_employee_id" in model.createParams(validForm()), false);
});

test("the preview answer is turned into text: duration, what is left, over-quota warning, attach hint, or the database refusal", () => {
  const ok = model.describePreview({ ok: true, total_minutes: 2 * D, duration_text: "2 วัน", pay_group: "plus", limited: true, remaining_minutes: 5 * D, remaining_after_minutes: 3 * D, over_quota: false, attach_hint: true, attach_hint_days: 3, leave_type: { name_th: "ลาป่วย" } });
  assert.equal(ok.duration, "2 วัน");
  assert.equal(ok.remaining, "5 วัน");
  assert.equal(ok.remainingAfter, "3 วัน");
  assert.equal(ok.attachHintDays, 3);
  assert.equal(ok.overQuota, false);
  const minus = model.describePreview({ ok: true, total_minutes: D, pay_group: "minus", limited: false });
  assert.equal(minus.remaining, "");
  assert.equal(model.describePreview({ ok: false, error: "ใบลาข้ามปีไม่ได้" }).error, "ใบลาข้ามปีไม่ได้");
  assert.equal(model.describePreview({ ok: true, total_minutes: D, pay_group: "plus", limited: true, remaining_minutes: 0, remaining_after_minutes: -D, over_quota: true }).overQuota, true);
  assert.equal(model.describePreview(null), null);
});

/* ---------- ปุ่มตาม allowed_actions ---------- */
test("buttons follow allowed_actions in the database order and unknown actions never become buttons", () => {
  assert.deepEqual(model.actionButtons(["attach", "approve", "cancel", "reject", "reclassify", "request_evidence", "ghost"]).map((button) => button.action), ["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]);
  assert.deepEqual(model.actionButtons(undefined), []);
  const byAction = Object.fromEntries(model.actionButtons(["approve", "reject", "cancel", "reclassify", "request_evidence", "attach"]).map((button) => [button.action, button]));
  assert.equal(byAction.approve.rpc, "app_hrlv_approve");
  assert.ok(byAction.reject.reason, "reject asks for a reason");
  assert.ok(byAction.cancel.reason, "cancel asks for a reason");
  assert.equal(byAction.reclassify.opens, "reclassify");
  assert.equal(byAction.request_evidence.opens, "evidence");
  assert.equal(byAction.attach.opens, "attach");
});

test("HR cancelling someone else's leave gets its own wording; the requester keeps the original", () => {
  const detail = { employee: { employee_no: "MK1" } };
  assert.equal(model.isCancelByOther(detail, { employee_no: "HR1" }), true);
  assert.equal(model.isCancelByOther(detail, { employee_no: "MK1" }), false);
  assert.match(model.cancelReasonSpec(detail, { employee_no: "HR1" }).title, /ของพนักงานนี้/);
  assert.equal(model.cancelReasonSpec(detail, { employee_no: "MK1" }).title, "ยกเลิกใบลานี้?");
  assert.match(model.validateReason("", "ยกเลิก"), /ระบุเหตุผล/);
  assert.equal(model.validateReason("ขอยกเลิก"), null);
  assert.match(model.validateReason("ก".repeat(501)), /ไม่เกิน 500/);
});

test("reclassify and evidence forms: reason is required, the due date stays within today..+90 days, the default is +7 days", () => {
  const rules = model.reclassifyRules();
  assert.deepEqual(stepsApi.validate(rules, { new_leave_type_id: "", reason: "" }).map((error) => error.name), ["new_leave_type_id", "reason"]);
  assert.deepEqual(model.reclassifyParams("r1", { new_leave_type_id: "3", reason: " ไม่ส่งหลักฐาน " }), { p_request_id: "r1", p_new_leave_type_id: 3, p_reason: "ไม่ส่งหลักฐาน" });
  assert.deepEqual(model.reclassifyOptions(TYPES, { leave_type: { id: 1 } }).map((type) => type.id), [2, 3], "not the current type, not an inactive one");
  assert.equal(model.defaultEvidenceDue("2026-12-04"), "2026-12-11");
  const range = model.evidenceDateRange("2026-12-04");
  assert.deepEqual(range, { min: "2026-12-04", max: "2027-03-04" });
  const evidence = model.evidenceRules({ today: () => "2026-12-04" });
  assert.deepEqual(stepsApi.validate(evidence, { due_date: "2026-12-03" }).map((error) => error.name), ["due_date"]);
  assert.deepEqual(stepsApi.validate(evidence, { due_date: "2027-03-05" }).map((error) => error.name), ["due_date"]);
  assert.deepEqual(stepsApi.validate(evidence, { due_date: "2026-12-11" }), []);
  assert.deepEqual(model.evidenceParams("r1", { due_date: "2026-12-11", note: "" }), { p_request_id: "r1", p_due_date: "2026-12-11", p_note: null });
});

/* ---------- สายอนุมัติ / ประวัติ ---------- */
const DETAIL = {
  status: "pending_final", employment_type: "daily",
  employee: { employee_no: "MK1", full_name: "สมชาย" },
  approvals: { dept: { state: "skipped", by: "สมชาย", at: "2026-12-04T01:00:00Z", reason: "แผนกไม่มีผู้จัดการ" }, hr: { state: "approved", by: "HR คนหนึ่ง", at: "2026-12-04T02:00:00Z" }, final: null },
  events: [
    { id: 1, action: "created", step: null, actor_full_name: "สมชาย", actor_employee_no: "MK1", created_at: "2026-12-04T00:00:00Z" },
    { id: 2, action: "hr_reclassified", step: null, detail: { from: { name_th: "ลาป่วย", pay_group: "plus" }, to: { name_th: "ลาไม่ได้รับค่าจ้าง", pay_group: "minus" } }, reason: "ไม่ส่งหลักฐาน", actor_full_name: "HR", actor_employee_no: "HR1", created_at: "2026-12-05T00:00:00Z" },
    { id: 3, action: "evidence_requested", detail: { due_date: "2026-12-12" }, actor_full_name: "HR", actor_employee_no: "HR1", created_at: "2026-12-05T01:00:00Z" },
    { id: 4, action: "attachment_added", detail: { attachment_id: "a1", file_name: "ใบรับรองแพทย์.pdf" }, actor_full_name: "สมชาย", actor_employee_no: "MK1", created_at: "2026-12-06T01:00:00Z" },
  ],
};

test("the approval summary names the final approver by employment type and shows skipped steps with their reason", () => {
  const summary = model.approvalSummary(DETAIL);
  assert.deepEqual(summary.map((step) => [step.key, step.state]), [["dept", "skipped"], ["hr", "approved"], ["final", "waiting"]]);
  assert.equal(summary[0].reason, "แผนกไม่มีผู้จัดการ");
  assert.equal(summary[2].label, "ผู้จัดการโรงงาน");
  const rejected = model.approvalSummary({ status: "rejected", employment_type: "monthly", approvals: { dept: null, hr: null, final: null }, events: [{ action: "rejected", step: "dept", actor_full_name: "ผจก.", reason: "ไม่เหมาะสม", created_at: "2026-12-04T03:00:00Z" }] });
  assert.deepEqual(rejected.map((step) => step.state), ["rejected", "none", "none"]);
  assert.equal(rejected[0].reason, "ไม่เหมาะสม");
  assert.equal(model.approvalSummary({ status: "cancelled", approvals: {}, events: [] })[1].state, "none");
});

test("the progress stepper ends at the approved step and is hidden for rejected or cancelled leaves", () => {
  const step = model.stepperFor({ status: "pending_hr", employment_type: "monthly" }, globalThis.MNP_OFFICE_STEPPER);
  assert.equal(step.index, 2);
  assert.equal(step.total, 5);
  assert.equal(step.steps[3].short, "ผจก.ทั่วไป");
  assert.equal(model.stepperFor({ status: "approved", employment_type: "daily" }, globalThis.MNP_OFFICE_STEPPER).final, true);
  assert.equal(model.stepperFor({ status: "rejected" }, globalThis.MNP_OFFICE_STEPPER), null);
  assert.equal(model.stepperFor({ status: "cancelled" }, globalThis.MNP_OFFICE_STEPPER), null);
});

test("timeline labels say which step rejected and when HR cancelled for someone else; extra detail shows from→to, due date and file name", () => {
  assert.equal(model.eventLabelFor({ action: "rejected", step: "final" }, DETAIL), "ผู้จัดการโรงงานไม่อนุมัติ");
  assert.equal(model.eventLabelFor({ action: "cancelled", actor_employee_no: "MK1" }, DETAIL), "ยกเลิกใบลา");
  assert.equal(model.eventLabelFor({ action: "cancelled", actor_employee_no: "HR1" }, DETAIL), "HR ยกเลิกใบลาแทนผู้ลา");
  assert.equal(model.eventLabelFor({ action: "filed_by_hr" }, DETAIL), "HR บันทึกใบลาแทนผู้ลา");
  assert.equal(model.eventDetailText(DETAIL.events[1]), "จาก ลาป่วย (ลา+) เป็น ลาไม่ได้รับค่าจ้าง (ลา−)");
  assert.equal(model.eventDetailText(DETAIL.events[2]), "กำหนดส่งหลักฐาน 12/12/2569");
  assert.equal(model.eventDetailText(DETAIL.events[3]), "ใบรับรองแพทย์.pdf");
  assert.equal(model.eventDetailText(DETAIL.events[0]), "");
  for (const action of ["created", "filed_by_hr", "dept_approved", "hr_approved", "final_approved", "dept_skipped", "hr_skipped", "final_skipped", "rejected", "cancelled", "hr_reclassified", "evidence_requested", "attachment_added"]) {
    assert.ok(model.EVENT_LABELS[action], action);
  }
});

/* ---------- ตัวเลขบนการ์ด / งานหน้าแรก ---------- */
test("open leaves are counted once across sources and closed ones are left out", () => {
  const mine = [{ id: "a", status: "pending_dept" }, { id: "b", status: "approved" }, { id: "c", status: "cancelled" }];
  const pending = [{ id: "a", status: "pending_dept" }, { id: "d", status: "pending_hr" }];
  assert.equal(model.openLeaveCount(mine, pending, undefined), 2);
  assert.equal(model.openLeaveCount(), 0);
});

test("the card badge adds approvals, overdue evidence and evidence asked of me, and skips what could not be counted", () => {
  const summary = model.cardSummary({ approvals: 2, overdue: 1, toProve: null, openCount: 5 });
  assert.equal(summary.total, 3);
  assert.equal(summary.badge, "3 รอคุณ");
  assert.equal(summary.openCount, 5);
  assert.equal(summary.title, "รออนุมัติ 2 · หลักฐานเลยกำหนด 1");
  assert.equal(model.cardSummary({}).badge, "");
  assert.equal(model.cardSummary({ openCount: undefined }).openCount, null);
});

test("home work: approvals and evidence due go to 'to do', my open leaves get a stepper, and nothing appears twice", () => {
  const row = (id, status, over = {}) => ({ id, doc_no: `LV-26/00${id}`, status, leave_type_name: "ลากิจ", unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-07", total_minutes: D, employee_name: "สมชาย", department_name: "การตลาด", employment_type: "monthly", created_at: "2026-12-04T00:00:00Z", evidence_status: "none", ...over });
  const work = model.homeWork({
    role: { is_hr: true },
    pending: [row("1", "pending_dept"), row("2", "approved")],
    evidence: [row("3", "approved", { evidence_status: "overdue" }), row("1", "pending_dept", { evidence_status: "overdue" })],
    mine: [row("4", "pending_hr"), row("5", "approved", { evidence_status: "requested", evidence_due_date: "2026-12-20" }), row("6", "approved"), row("1", "pending_dept")],
  }, globalThis.MNP_OFFICE_STEPPER);
  assert.deepEqual(work.tasks.map((task) => [task.id, task.task]), [["1", "รออนุมัติ"], ["3", "หลักฐานเลยกำหนด"], ["5", "ถูกขอหลักฐาน"]]);
  assert.equal(work.tasks[0].href, "#/office?module=leave&view=order&id=1");
  assert.equal(work.tasks[0].typeCode, "HR_LEAVE");
  assert.equal(work.tasks[2].meta, "รอหลักฐาน · กำหนด 20/12/2569");
  assert.deepEqual(work.mine.map((item) => item.id), ["4"], "approved leaves are finished, and leave 1 is already a task");
  assert.equal(work.mine[0].step.index, 2);
  assert.equal(work.mine[0].label, "รอฝ่าย HR");
  assert.deepEqual(model.homeWork({ role: {}, pending: [], evidence: [row("9", "approved", { evidence_status: "overdue" })], mine: [] }).tasks, [], "evidence due is HR work only");
});

/* ---------- ทะเบียนรายปี ---------- */
const ledgerRow = (n, typeId, typeName, group, minutes, over = {}) => ({
  id: `r${n}`, doc_no: `LV-26/${String(n).padStart(3, "0")}`, created_at: "2026-03-01T02:00:00Z", leave_type_id: typeId, leave_type_name: typeName, pay_group: group, unit: "full_day",
  start_date: "2026-03-02", end_date: "2026-03-02", total_minutes: minutes, reason: `เหตุผล ${n}`, filed_by_name: null,
  approvals: { dept: { state: "approved", by: "ผจก.", at: "2026-03-01T03:00:00Z" }, hr: { state: "approved", by: "HR", at: "2026-03-01T04:00:00Z" }, final: { state: "skipped", by: "สมชาย" } }, ...over,
});
const LEDGER = {
  year: 2026, employee: { id: "e1", employee_no: "MK1", full_name: "สมชาย ใจดี", employment_type: "monthly", start_date: "2020-01-01", department: { name_th: "การตลาด" } },
  form: { form_code: "HR-FM17", form_rev: "Rev.00" }, balance: { items: [{ leave_type_id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, limited: true, source: "rule", entitlement_minutes: 3 * D, used_minutes: 0, pending_minutes: 0, remaining_minutes: 3 * D }] },
  rows: [
    ...Array.from({ length: 16 }, (_, index) => ledgerRow(index + 1, index % 2 ? 2 : 1, index % 2 ? "ลาป่วย" : "ลากิจ", "plus", D)),
    ledgerRow(17, 3, "ลาไม่ได้รับค่าจ้าง", "minus", 240, { filed_by_name: "เอช อาร์" }),
    ledgerRow(18, 9, "ลาที่ปิดไปแล้ว", "plus", 2 * D),
  ],
};

test("the plus sheet has one column per active plus type (plus any type used that year), 15 rows per sheet and sheet totals", () => {
  const sheets = model.ledgerSheets(LEDGER, TYPES, "plus");
  assert.deepEqual(sheets.columns.map((column) => column.name), ["ลากิจ", "ลาป่วย", "ลาที่ปิดไปแล้ว"], "active plus types by display order, then a closed type that has leaves");
  assert.equal(sheets.sheetCount, 2, "17 plus leaves = two sheets");
  assert.equal(sheets.sheets[0].rows.length, 15);
  assert.equal(sheets.sheets[0].blanks, 0);
  assert.equal(sheets.sheets[1].rows.length, 2);
  assert.equal(sheets.sheets[1].blanks, 13, "the last sheet is filled up to 15 rows with empty lines");
  assert.deepEqual(sheets.sheets[0].totals[1], { days: 8, hours: "" }, "8 of the first 15 rows are leave 1");
  assert.deepEqual(sheets.sheets[1].totals[9], { days: 2, hours: "" });
  assert.equal(sheets.yearTotals[1].days, 8);
  assert.ok(sheets.yearTotals, "a year total row exists once there is more than one sheet");
  assert.equal(sheets.hasRows, true);
});

test("the minus sheet only carries pay-deducted leaves, with hours for partial days", () => {
  const sheets = model.ledgerSheets(LEDGER, TYPES, "minus");
  assert.deepEqual(sheets.columns.map((column) => column.name), ["ลาไม่ได้รับค่าจ้าง"]);
  assert.equal(sheets.sheetCount, 1);
  assert.equal(sheets.yearTotals, null);
  assert.deepEqual(sheets.sheets[0].rows[0].cell, { days: "", hours: 4 });
  assert.equal(sheets.sheets[0].rows[0].signs.employee.name, "HR บันทึกแทน: เอช อาร์", "the requester did not sign a leave HR filed");
  assert.equal(sheets.sheets[0].rows[0].signs.final.name, "ข้าม", "a skipped step is written as skipped");
  assert.equal(sheets.sheets[0].rows[0].signs.dept.name, "ผจก.");
  assert.match(sheets.sheets[0].rows[0].signs.dept.at, /^01\/03\/2569 10:00$/, "signature time in Thai time");
});

test("a year without leaves still gives one empty sheet; the sheet head carries the company, employee data, year and form code", () => {
  const empty = model.ledgerSheets({ ...LEDGER, rows: [] }, TYPES, "minus");
  assert.equal(empty.hasRows, false);
  assert.equal(empty.sheetCount, 1);
  assert.equal(empty.sheets[0].blanks, 15);
  const head = model.ledgerHead(LEDGER);
  assert.equal(head.company, "บริษัท เอ็ม แอนด์ พี เวิลด์ โพลิเมอร์ จำกัด");
  assert.deepEqual([head.employeeName, head.employmentLabel, head.startDate, head.department, head.employeeNo, head.year, head.formCode], ["สมชาย ใจดี", "รายเดือน", "01/01/2563", "การตลาด", "MK1", "2569", "HR-FM17 Rev.00"]);
  assert.equal(model.entitlementText(LEDGER.balance, "plus"), "ลากิจ 3 วัน");
  assert.equal(model.entitlementText(LEDGER.balance, "minus"), "");
  assert.equal(model.ledgerTitle("plus", "daily"), "ใบลาหยุดงาน (พนักงานรายวัน)");
  assert.equal(model.ledgerTitle("minus", "monthly"), "ใบบันทึกหยุดงาน (พนักงานรายเดือน)");
  assert.equal(model.LEDGER_NOTES.length, 2);
});

/* ---------- แท็บ / เส้นทาง ---------- */
test("tabs follow my_role: employee sees one tab, approvers see approvals, HR sees HR and settings", () => {
  const labels = (role) => model.visibleTabs(role).map((tab) => tab.key);
  assert.deepEqual(labels({}), ["mine"]);
  assert.deepEqual(labels({ can_approve: true }), ["mine", "approvals"]);
  assert.deepEqual(labels({ can_approve: true, is_hr: true }), ["mine", "approvals", "hr", "settings"]);
  assert.equal(model.viewAllowed("settings", { can_approve: true }), false);
  assert.equal(model.viewAllowed("settings", { is_hr: true }), true);
  assert.equal(model.viewAllowed("order", {}), true, "pages that are not tabs are not tab-gated");
});

test("view and part come from the URL and unknown ones fall back safely", () => {
  assert.equal(model.readView(new URLSearchParams("")), "mine");
  assert.equal(model.readView(new URLSearchParams("view=hr")), "hr");
  assert.equal(model.readView(new URLSearchParams("view=nope")), null);
  assert.equal(model.readPart(new URLSearchParams("part=ledger"), model.HR_PARTS, "all"), "ledger");
  assert.equal(model.readPart(new URLSearchParams("part=x"), model.HR_PARTS, "all"), "all");
  assert.equal(model.leaveUrl("mine"), "#/office?module=leave");
  assert.equal(model.leaveUrl("hr", { part: "ledger", employee: "e1", year: "" }), "#/office?module=leave&view=hr&part=ledger&employee=e1");
  assert.equal(model.isUuid("12345678-1234-4234-8234-123456789012"), true);
});

/* ---------- ตั้งค่า ---------- */
test("leave type form: name, group and order are required, hint and back-date days are optional whole numbers", () => {
  const rules = model.typeRules();
  assert.deepEqual(stepsApi.validate(rules, { name_th: "", pay_group: "", sort_order: "" }).map((error) => error.name), ["name_th", "pay_group", "sort_order"]);
  assert.deepEqual(stepsApi.validate(rules, { name_th: "ลาบวช", pay_group: "plus", sort_order: "40", attach_hint_days: "0", max_backdate_days: "x" }).map((error) => error.name), ["attach_hint_days", "max_backdate_days"]);
  assert.deepEqual(stepsApi.validate(rules, { name_th: "ลาบวช", pay_group: "plus", sort_order: "40", attach_hint_days: "", max_backdate_days: "" }), []);
  assert.deepEqual(model.typeParams({ id: "", name_th: " ลาบวช ", pay_group: "plus", is_active: true, sort_order: "40", attach_hint_days: "", max_backdate_days: "3" }), { p_id: null, p_name_th: "ลาบวช", p_pay_group: "plus", p_is_active: true, p_sort_order: 40, p_attach_hint_days: null, p_max_backdate_days: 3 });
});

test("quota rule form: leave type, years + months of service and days a year; service text reads in years and months", () => {
  const rules = model.quotaRuleRules();
  assert.deepEqual(stepsApi.validate(rules, { leave_type_id: "", service_years: "", service_months: "", days_per_year: "" }).map((error) => error.name), ["leave_type_id", "days_per_year"], "blank years/months mean 0");
  assert.deepEqual(stepsApi.validate(rules, { leave_type_id: "1", service_years: "1", service_months: "", days_per_year: "367" }).map((error) => error.name), ["days_per_year"]);
  assert.deepEqual(stepsApi.validate(rules, { leave_type_id: "1", service_years: "x", service_months: "12", days_per_year: "6" }).map((error) => error.name), ["service_years", "service_months"], "months above 11 must be entered as years");
  assert.deepEqual(stepsApi.validate(rules, { leave_type_id: "1", service_years: "0", service_months: "0", days_per_year: "7.5" }), []);
  assert.deepEqual(model.quotaRuleParams({ id: "", leave_type_id: "1", employment_type: "", service_years: "1", service_months: "6", days_per_year: "6" }), { p_id: null, p_leave_type_id: 1, p_employment_type: null, p_min_service_months: 18, p_days_per_year: 6 });
  assert.equal(model.quotaRuleParams({ leave_type_id: "1", service_years: "", service_months: "", days_per_year: "6" }).p_min_service_months, 0);
  assert.equal(model.serviceMonthsFromParts("3", ""), 36);
  assert.equal(model.serviceText(0), "ไม่จำกัดอายุงาน");
  assert.equal(model.serviceText(12), "ครบ 1 ปี");
  assert.equal(model.serviceText(18), "ครบ 1 ปี 6 เดือน");
  assert.equal(model.serviceText(6), "ครบ 6 เดือน");
  assert.deepEqual(model.splitServiceMonths(18), { years: 1, months: 6 });
});

test("a rule reads back as one plain sentence", () => {
  assert.equal(model.quotaRuleSummary({ leave_type_name: "พักผ่อนประจำปี", employment_type: "monthly", min_service_months: 36, days_per_year: "8.00" }), "พนักงานรายเดือน ทำงานครบ 3 ปี → พักผ่อนประจำปี 8 วัน/ปี");
  assert.equal(model.quotaRuleSummary({ leave_type_name: "ลากิจ", employment_type: null, min_service_months: 0, days_per_year: 6 }), "ทุกคน (รายเดือนและรายวัน) ไม่จำกัดอายุงาน → ลากิจ 6 วัน/ปี");
  assert.match(model.quotaRuleSummary({ leave_type_name: "พักผ่อน", employment_type: "daily", min_service_months: 18, days_per_year: 7.5 }), /พนักงานรายวัน ทำงานครบ 1 ปี 6 เดือน → พักผ่อน 7.5 วัน\/ปี/);
});

test("adding the first quota rule to a type warns that employees who do not match it will get 0 days", () => {
  const existing = [{ id: 1, leave_type_id: 2 }];
  assert.match(model.quotaRuleWarning(existing, 1), /ไม่ตรงกฎ.*0 วัน/);
  assert.equal(model.quotaRuleWarning(existing, 2), "", "the type already has rules");
  assert.match(model.quotaRuleWarning(existing, 2, 1), /0 วัน/, "editing its only rule is the same case");
  assert.equal(model.quotaRuleWarning(existing, ""), "");
});

test("profile row: type and start date are required, a reason is needed only when editing an existing profile", () => {
  const base = { employee_id: "e1", employment_type: "daily", start_date: "2020-01-01", reason: "" };
  assert.deepEqual(model.validateProfileRow(base), []);
  assert.deepEqual(model.validateProfileRow(base, { isEdit: true }).map((error) => error.name), ["reason"]);
  assert.deepEqual(model.validateProfileRow({ ...base, reason: "แก้ผิด" }, { isEdit: true }), []);
  assert.deepEqual(model.validateProfileRow({ employee_id: "e1", employment_type: "", start_date: "" }).map((error) => error.name), ["employment_type", "start_date"]);
  assert.match(model.validateProfileRow({ ...base, start_date: "1980-01-01" })[0].message, /วันที่เริ่มงานไม่ถูกต้อง/, "the database accepts 1990-01-01 .. 2100-01-01 only");
  assert.deepEqual(model.validateProfileRow({ ...base, start_date: "2026-02-30" }).map((error) => error.name), ["start_date"]);
  assert.equal(model.validateProfileReason("", { required: true }), "การแก้ข้อมูลเดิมต้องระบุเหตุผล");
  assert.equal(model.validateProfileReason("", { required: false }), "");
  assert.match(model.validateProfileReason("ก".repeat(501)), /ไม่เกิน 500/);
  assert.deepEqual(model.profileParams({ ...base, reason: " แก้ผิด " }), { p_employee_id: "e1", p_employment_type: "daily", p_start_date: "2020-01-01", p_reason: "แก้ผิด" });
  assert.equal(model.profileParams(base).p_reason, null);
});

test("service age counts whole months like the database age(), today is passed in", () => {
  const age = (start, today) => model.serviceAgeText(start, today);
  assert.equal(age("2024-09-10", "2026-12-16"), "2 ปี 3 เดือน");
  assert.equal(age("2026-04-16", "2026-12-16"), "8 เดือน", "same day of month counts the month");
  assert.equal(age("2026-04-17", "2026-12-16"), "7 เดือน", "a day short = one month less");
  assert.equal(age("2024-12-16", "2026-12-16"), "2 ปี", "no zero-month suffix");
  assert.equal(age("2026-12-01", "2026-12-16"), "ยังไม่ครบ 1 เดือน");
  assert.equal(age("2026-12-16", "2026-12-16"), "ยังไม่ครบ 1 เดือน", "started today");
  assert.equal(age("2027-01-01", "2026-12-16"), "ยังไม่เริ่มงาน");
  assert.equal(age("", "2026-12-16"), "");
  assert.equal(age(null, "2026-12-16"), "");
  assert.equal(model.serviceMonthsBetween("2026-01-31", "2026-02-28"), 0, "end of month: not yet a full month");
  assert.equal(model.serviceMonthsBetween("2020-02-29", "2024-02-29"), 48);
  assert.equal(model.serviceMonthsBetween("2026-12-20", "2026-12-16"), -1);
  assert.equal(model.serviceMonthsBetween("bad", "2026-12-16"), null);
  assert.equal(model.formatServiceSpan(25), "2 ปี 1 เดือน");
});

const PEOPLE = [
  { employee_id: "e1", employee_no: "MK1", full_name: "สมชาย ใจดี", department_name: "การตลาด", is_active: true, has_profile: true, employment_type: "monthly", start_date: "2020-01-01" },
  { employee_id: "e2", employee_no: "PP2", full_name: "สมหญิง", department_name: "ผลิต", is_active: true, has_profile: false },
  { employee_id: "e3", employee_no: "PP3", full_name: "ใหม่ ล่าสุด", department_name: "ผลิต", is_active: true, has_profile: true, employment_type: "daily", start_date: "2025-05-05" },
  { employee_id: "e4", employee_no: "XX9", full_name: "ลาออกแล้ว", department_name: "ผลิต", is_active: false, has_profile: false },
];

test("profile list: counts and filters ignore inactive people, search covers code, name and department", () => {
  assert.deepEqual(model.profileCounts(PEOPLE), { total: 3, configured: 2, missing: 1, monthly: 1, daily: 1 });
  assert.deepEqual(model.filterProfiles(PEOPLE).map((row) => row.employee_id), ["e1", "e2", "e3"]);
  assert.deepEqual(model.filterProfiles(PEOPLE, { filter: "missing" }).map((row) => row.employee_id), ["e2"]);
  assert.deepEqual(model.filterProfiles(PEOPLE, { filter: "monthly" }).map((row) => row.employee_id), ["e1"]);
  assert.deepEqual(model.filterProfiles(PEOPLE, { filter: "daily" }).map((row) => row.employee_id), ["e3"]);
  assert.deepEqual(model.filterProfiles(PEOPLE, { query: "ผลิต" }).map((row) => row.employee_id), ["e2", "e3"]);
  assert.deepEqual(model.filterProfiles(PEOPLE, { query: " mk1 " }).map((row) => row.employee_id), ["e1"]);
  assert.equal(model.readProfileFilter("daily"), "daily");
  assert.equal(model.readProfileFilter("nope"), "all");
});

test("paste cells: types and dates accept the forms HR will actually copy from Excel", () => {
  for (const [text, expected] of [["รายเดือน", "monthly"], [" Monthly ", "monthly"], ["ด", "monthly"], ["รายวัน", "daily"], ["DAILY", "daily"], ["ว", "daily"], ["", ""], ["รายสัปดาห์", ""]]) assert.equal(model.parsePasteType(text), expected, text);
  for (const [text, expected] of [
    ["01/03/2563", "2020-03-01"], ["1/3/2563", "2020-03-01"], ["01-03-2020", "2020-03-01"], ["01.03.2020", "2020-03-01"],
    ["2020-03-01", "2020-03-01"], ["2020-03-01 00:00:00", "2020-03-01"], ["2563-03-01", "2020-03-01"],
    ["31/02/2563", ""], ["", ""], ["abc", ""], ["01/03/1980", ""], ["01/03/2700", ""],
  ]) assert.equal(model.parsePasteDate(text), expected, text);
});

test("paste review: header skipped, each row classified, duplicates and unknown codes rejected, a reason is asked for only when something changes", () => {
  const text = [
    "รหัสพนักงาน\tประเภท\tวันที่เริ่มงาน",
    "PP2\tรายเดือน\t05/05/2564", // ใหม่
    "mk1\tรายวัน\t01/01/2563", // เปลี่ยนประเภท
    "PP3\tรายวัน\t2025-05-05", // เท่าเดิม
    "NOPE\tรายวัน\t01/01/2563", // ไม่พบรหัส
    "",
    "PP2\tรายวัน\t01/01/2563", // ซ้ำ (ทั้งสองแถวของ PP2 ผิด)
  ].join("\r\n");
  const review = model.parseProfilePaste(text, PEOPLE);
  assert.equal(review.error, "");
  assert.equal(review.skippedHeader, true);
  assert.deepEqual(review.rows.map((row) => [row.line, row.employeeNo, row.status]), [[2, "PP2", "error"], [3, "mk1", "change"], [4, "PP3", "same"], [5, "NOPE", "error"], [7, "PP2", "error"]]);
  assert.match(review.rows[0].message, /ซ้ำ/);
  assert.match(review.rows[3].message, /ไม่พบรหัส/);
  assert.deepEqual(review.rows[1].previous, { employmentType: "monthly", startDate: "2020-01-01" });
  assert.equal(review.rows[1].name, "สมชาย ใจดี");
  assert.deepEqual(review.counts, { new: 0, change: 1, same: 1, error: 3 });
  assert.equal(review.needsReason, true);
  assert.deepEqual(review.savable.map((row) => row.employeeId), ["e1"]);

  const onlyNew = model.parseProfilePaste("PP2,ด,01/01/2563", PEOPLE);
  assert.equal(onlyNew.skippedHeader, false);
  assert.equal(onlyNew.needsReason, false, "first-time setup needs no reason");
  assert.deepEqual(onlyNew.rows.map((row) => [row.status, row.employmentType, row.startDate]), [["new", "monthly", "2020-01-01"]]);

  assert.match(model.parseProfilePaste("PP2\tรายเดือน\t99/99/2563", PEOPLE).rows[0].message, /วันที่/);
  assert.match(model.parseProfilePaste("PP2\tx\t01/01/2563", PEOPLE).rows[0].message, /ประเภท/);
  assert.match(model.parseProfilePaste("PP2\tรายเดือน", PEOPLE).rows[0].message, /วันที่/, "a missing third column is a date problem");
  assert.match(model.parseProfilePaste("   \n ", PEOPLE).error, /ยังไม่ได้วางข้อมูล/);
  assert.match(model.parseProfilePaste("รหัส\tประเภท\tวันที่", PEOPLE).error, /มีแต่แถวหัวตาราง/);
  const many = Array.from({ length: model.MAX_PASTE_ROWS + 1 }, (_, index) => `A${index}\tด\t01/01/2563`).join("\n");
  assert.match(model.parseProfilePaste(many, PEOPLE).error, /ไม่เกิน 200 แถว/);
  const exactly = Array.from({ length: model.MAX_PASTE_ROWS }, (_, index) => `A${index}\tด\t01/01/2563`).join("\n");
  assert.equal(model.parseProfilePaste(exactly, PEOPLE).error, "", "200 rows is the limit, not over it");
});

test("paste save runs one person at a time in order, a failure does not stop the rest, and only changed rows carry the reason", async () => {
  const review = model.parseProfilePaste("PP2\tด\t01/01/2563\nMK1\tว\t01/01/2563\nPP3\tด\t05/05/2025", PEOPLE);
  const order = [];
  let running = 0;
  let maxRunning = 0;
  const progress = [];
  const results = await model.runProfileBatch(review.savable, async (params) => {
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    order.push(params);
    await new Promise((resolve) => setImmediate(resolve));
    running -= 1;
    if (params.p_employee_id === "e2") throw new Error("ฝ่าย HR แก้ข้อมูลของตัวเองไม่ได้");
  }, { reason: "HR ตรวจทานใหม่", onProgress: (info) => progress.push([info.done, info.total]) });
  assert.equal(maxRunning, 1, "never in parallel");
  assert.deepEqual(order.map((params) => params.p_employee_id), ["e2", "e1", "e3"]);
  assert.deepEqual(order.map((params) => params.p_reason), [null, "HR ตรวจทานใหม่", "HR ตรวจทานใหม่"], "new person: no reason; changed people: the shared reason");
  assert.deepEqual(results.map((item) => item.ok), [false, true, true]);
  assert.equal(results[0].message, "ฝ่าย HR แก้ข้อมูลของตัวเองไม่ได้");
  assert.deepEqual(progress, [[0, 3], [1, 3], [2, 3], [3, 3]]);
  assert.deepEqual(model.batchSummary(results), { ok: 2, failed: 1, complete: false, message: "บันทึกสำเร็จ 2 คน · ไม่สำเร็จ 1 คน" });
  assert.equal(model.batchSummary([{ ok: true }]).message, "บันทึกสำเร็จครบ 1 คน");
});

test("override, form-settings and staff forms", () => {
  assert.deepEqual(stepsApi.validate(model.overrideRules(), { employee_id: "e1", year: "2026", leave_type_id: "1", days: "10", reason: "" }).map((error) => error.name), ["reason"]);
  assert.deepEqual(model.overrideParams({ employee_id: "e1", year: "2026", leave_type_id: "1", days: "10.5", reason: " โบนัส " }), { p_employee_id: "e1", p_year: 2026, p_leave_type_id: 1, p_days: 10.5, p_reason: "โบนัส" });
  assert.deepEqual(stepsApi.validate(model.formSettingsRules(), { form_code: "", form_rev: "ก".repeat(31) }).map((error) => error.name), ["form_code", "form_rev"]);
  assert.deepEqual(model.formSettingsParams({ form_code: " HR-FM17 ", form_rev: "Rev.01" }), { p_form_code: "HR-FM17", p_form_rev: "Rev.01" });
  assert.match(model.validateStaffNo("hr1", "HR1"), /ตัวเอง/);
  assert.match(model.validateStaffNo("", "HR1"), /เลือกหรือกรอก/);
  assert.equal(model.validateStaffNo("HR2", "HR1"), null);
});

test("the overlap error from the database does not show the document number", () => {
  const info = model.describeError({ code: "23514", message: "ช่วงเวลานี้ซ้อนทับกับใบลาเลขที่ LV-26/012 ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ" }, { write: true });
  assert.equal(info.message, "ช่วงเวลานี้ซ้อนทับกับใบลาอื่น ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ");
});

test("document numbers are not exposed by the model any more", () => {
  assert.equal(model.formatDocNo, undefined);
  assert.equal(model.validateNextSeq, undefined);
  assert.equal(model.isTestDoc, undefined);
});

test("employee choices keep only active people (and only those with leave data when asked), sorted by the label", () => {
  const profiles = [
    { employee_id: "b", employee_no: "B2", full_name: "บี", department_name: "ผลิต", is_active: true, has_profile: true },
    { employee_id: "a", employee_no: "A1", full_name: "เอ", department_name: "", is_active: true, has_profile: false },
    { employee_id: "c", employee_no: "C3", full_name: "ซี", is_active: false, has_profile: true },
  ];
  assert.deepEqual(model.employeeOptions(profiles).map((item) => item.label), ["A1 เอ", "B2 บี · ผลิต"]);
  assert.deepEqual(model.employeeOptions(profiles, { onlyWithProfile: true }).map((item) => item.value), ["b"]);
});

test("HR filters keep a department and a search text on top of what the database filtered", () => {
  const rows = [{ doc_no: "LV-26/001", employee_name: "สมชาย", employee_no: "MK1", department_name: "การตลาด", leave_type_name: "ลากิจ" }, { doc_no: "LV-26/002", employee_name: "สมหญิง", employee_no: "PP2", department_name: "ผลิต", leave_type_name: "ลาป่วย" }];
  assert.equal(model.filterRows(rows, { department: "ผลิต" }).length, 1);
  assert.equal(model.filterRows(rows, { query: "mk1" })[0].doc_no, "LV-26/001");
  assert.equal(model.filterRows(rows, { query: "ลาป่วย" })[0].doc_no, "LV-26/002");
  assert.equal(model.filterRows(rows, { query: "LV-26" }).length, 0, "the document number is no longer searchable");
  assert.deepEqual(model.departmentsOf(rows).map((item) => item.name), ["การตลาด", "ผลิต"]);
});

/* ---------- error จาก RPC ---------- */
test("errors: Thai database messages pass through, a missing function names the leave module, and an upload refusal is explained for leave rules", () => {
  assert.equal(model.describeError({ code: "23514", message: "ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้" }).message, "ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้");
  const missing = model.describeError({ code: "PGRST202", message: "Could not find the function" });
  assert.equal(missing.kind, "missing");
  assert.match(missing.message, /ใบลาออนไลน์/);
  assert.doesNotMatch(missing.message, /ใบสั่งงาน/);
  assert.equal(model.describeError({ message: "Failed to fetch" }, { write: true }).kind, "unknown");
  const denied = model.describeUploadError({ statusCode: "403", message: "new row violates row-level security policy" });
  assert.match(denied.message, /30 วัน/);
  assert.doesNotMatch(denied.message, /30 นาที/);
  assert.match(model.describeUploadError({ statusCode: "413", message: "too large" }).message, /20 MB/);
  assert.equal(model.fileBucket(true), "hrlv-test-files");
  assert.equal(model.fileBucket(false), "hrlv-files");
});

test("the purge summary reuses the shared wording and asks for a second press when files remain", () => {
  assert.equal(model.purgeSummary({ deleted: 12, total: 0, removed: 0 }).complete, true);
  const partial = model.purgeSummary({ deleted: 12, total: 5, removed: 3 });
  assert.equal(partial.complete, false);
  assert.match(partial.message, /ยังเหลือ 2 ไฟล์/);
});
