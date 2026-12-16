import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// HTML ของใบลาออนไลน์ (modules/hrlv-pages.js + hrlv-print.js): หัว แท็บ รายการ ฟอร์ม รายละเอียด ปุ่มตามสิทธิ์ ตั้งค่า และใบพิมพ์ A4 แนวนอน
const require = createRequire(import.meta.url);
globalThis.MNP_UI_ICONS = require("../../modules/ui-icons.js");
globalThis.MNP_ITWO_MODEL = require("../../modules/itwo-model.js");
require("../../modules/office-stepper.js");
require("../../modules/form-steps.js");
const model = require("../../modules/hrlv-model.js");
globalThis.MNP_HRLV_MODEL = model;
globalThis.MNP_ITWO_PAGES = require("../../modules/itwo-pages.js");
const pages = require("../../modules/hrlv-pages.js");
const print = require("../../modules/hrlv-print.js");

const count = (text, pattern) => (text.match(pattern) ?? []).length;
const D = 480;

const TYPES = [
  { id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, sort_order: 10, attach_hint_days: null, max_backdate_days: null, request_count: 2 },
  { id: 2, name_th: "ลาป่วย", pay_group: "plus", is_active: true, sort_order: 20, attach_hint_days: 3, max_backdate_days: 7, request_count: 0 },
  { id: 3, name_th: "ลาไม่ได้รับค่าจ้าง", pay_group: "minus", is_active: true, sort_order: 30, attach_hint_days: null, max_backdate_days: null, request_count: 0 },
];
const ROW = { id: "00000000-0000-4000-8000-000000000001", doc_no: "LV-26/001", status: "pending_hr", current_step: "hr", leave_type_name: "ลาป่วย <b>", pay_group: "plus", unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-08", total_minutes: 2 * D, created_at: "2026-12-04T01:00:00Z", employee_name: "สมชาย <i>", department_name: "การตลาด", employment_type: "monthly", evidence_status: "overdue", evidence_due_date: "2026-12-10", filed_by_name: null };

/* ---------- หัว แท็บ ---------- */
test("the page head has one h1, a back link to HR, the file-a-leave button, and the test tag only in test mode", () => {
  const head = pages.head({ actions: pages.newButton() });
  assert.equal(count(head, /<h1>/g), 1);
  assert.match(head, /<h1>ใบลาออนไลน์<\/h1>/);
  assert.match(head, /href="#\/office\?module=hr">‹ ทรัพยากรบุคคล \(HR\)</);
  assert.match(head, /href="#\/office\?module=leave&amp;view=new"[^>]*>.*ยื่นใบลา/s);
  assert.match(head, /data-module="pk"/);
  assert.doesNotMatch(head, /itwo-test-tag/);
  assert.match(pages.head({ isTest: true }), /<span class="badge itwo-test-tag"[^>]*>ทดสอบ<\/span>/);
});

test("tabs follow my_role, mark the open tab, show counts, and a plain employee sees no tab bar unless evidence was asked", () => {
  assert.equal(pages.tabs({}, "mine"), "");
  const html = pages.tabs({ can_approve: true, is_hr: true }, "approvals", { approvals: 3, hr: 120 });
  assert.deepEqual([...html.matchAll(/class="view-tab[^"]*"[^>]*>([^<]+)</g)].map((match) => match[1].trim()), ["ใบลาของฉัน", "รออนุมัติ", "HR", "ตั้งค่า"]);
  assert.equal(count(html, /aria-current="page"/g), 1);
  assert.match(html, /รออนุมัติ <span class="itwo-tab-count" aria-label="3 รายการ ที่รออนุมัติ"[^>]*>3</);
  assert.match(html, />99\+</);
  assert.doesNotMatch(pages.tabs({ can_approve: true }, "mine", { approvals: 0 }), /itwo-tab-count/);
  assert.match(pages.tabs({}, "mine", { mine: 1 }), /ใบลาของฉัน <span class="itwo-tab-count" aria-label="1 รายการ ที่ถูกขอหลักฐาน"/);
});

test("the sub-navigation links keep the tab and mark the open part", () => {
  const html = pages.subNav("settings", model.SETTINGS_PARTS, "rules", "หมวดตั้งค่า");
  assert.equal(count(html, /aria-current="page"/g), 1);
  assert.match(html, /class="hrlv-subnav-link active" aria-current="page" href="#\/office\?module=leave&amp;view=settings&amp;part=rules">กฎสิทธิ์วันลา</);
  assert.match(html, /part=profiles/);
});

/* ---------- ป้าย / รายการ ---------- */
test("the pay-group badge says leave+ or leave- with the deduction, and statuses use the shared badge classes", () => {
  assert.match(pages.payTag("plus"), /class="badge hrlv-pay is-plus"[^>]*>ลา\+</);
  assert.match(pages.payTag("minus"), /class="badge hrlv-pay is-minus"[^>]*>ลา− หักเงิน</);
  assert.match(pages.statusBadge("pending_hr"), /class="badge pending_approval">รอฝ่าย HR</);
  assert.match(pages.statusBadge("rejected"), /class="badge rejected">ไม่อนุมัติ</);
  assert.match(pages.evidenceBadge("overdue", "2026-12-10"), /หลักฐานเลยกำหนด · กำหนด 10\/12\/2569/);
  assert.equal(pages.evidenceBadge("none"), "");
});

test("my leaves list links each leave, shows type group, period, duration, status and evidence, and escapes database text", () => {
  const html = pages.mineList([ROW]);
  assert.match(html, /href="#\/office\?module=leave&amp;view=order&amp;id=00000000-0000-4000-8000-000000000001"[^>]*>ลาป่วย &lt;b&gt;</);
  assert.doesNotMatch(html, /LV-26|>เลขที่</, "no document number column");
  assert.match(html, /ลาป่วย &lt;b&gt;/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /07\/12\/2569 – 08\/12\/2569/);
  assert.match(html, /2 วัน/);
  assert.match(html, /รอฝ่าย HR/);
  assert.match(html, /หลักฐานเลยกำหนด/);
  assert.match(pages.mineList([]), /ยังไม่มีใบลาที่คุณยื่น/);
});

test("the approvals list shows who is waiting and for which step, the HR list shows filters, and the evidence list has a toggle", () => {
  const approvals = pages.approvalsList([ROW]);
  assert.match(approvals, /สมชาย &lt;i&gt;/);
  assert.match(approvals, /รอฝ่ายทรัพยากรบุคคล \(HR\)/);
  assert.match(pages.approvalsList([]), /ไม่มีใบลาที่รอคุณอนุมัติ/);
  const filters = pages.hrFilters({ status: "approved", year: 2026, years: model.yearOptions("2026-12-04"), department: "การตลาด", departments: [{ name: "การตลาด" }], query: "ลา" });
  assert.match(filters, /<option value="approved" selected>อนุมัติครบ</);
  assert.match(filters, /<option value="2026" selected>2569</);
  assert.match(filters, /<option value="การตลาด" selected>การตลาด</);
  assert.doesNotMatch(pages.hrAllList([ROW]), /LV-26|>เลขที่</);
  assert.match(filters, /ค้นหา \(ชื่อ \/ รหัสพนักงาน \/ ประเภทลา\)/);
  const evidence = pages.evidenceList([ROW], { onlyOpen: true });
  assert.match(evidence, /แสดงที่ได้รับหลักฐานแล้วด้วย/);
  assert.match(evidence, /part=evidence&amp;all=1/);
  assert.match(pages.evidenceList([], { onlyOpen: true }), /ไม่มีใบที่รอหลักฐาน/);
});

test("the balance card lists limited types with what is left, unlimited ones as unlimited, and explains a missing profile", () => {
  const html = pages.balanceCard({ has_profile: true, year: 2026, employment_type: "monthly", service_start_date: "2020-01-01", items: [
    { leave_type_id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, limited: true, source: "rule", entitlement_minutes: 3 * D, used_minutes: D, pending_minutes: 0, remaining_minutes: 2 * D },
    { leave_type_id: 3, name_th: "ลาไม่ได้รับค่าจ้าง", pay_group: "minus", is_active: true, limited: false, source: "none", used_minutes: 0, pending_minutes: 0 },
  ] });
  assert.match(html, /ปี 2569 · รายเดือน · เริ่มงาน 01\/01\/2563/);
  assert.match(html, /<strong>2 วัน<\/strong>/);
  assert.match(html, /ไม่จำกัด/);
  assert.match(pages.balanceCard({ has_profile: false }), /ติดต่อฝ่ายทรัพยากรบุคคล/);
  assert.equal(pages.balanceCard(null), "");
  assert.match(pages.ownPrintCard(2026), /ทะเบียนรายปีของฉัน \(ปี 2569\)/);
  assert.match(pages.ownPrintCard(2026), /group=minus/);
});

/* ---------- ฟอร์มยื่นใบลา ---------- */
test("the leave form groups types into leave+ and leave- with balances, offers the three units, and marks required fields", () => {
  const balance = { items: [{ leave_type_id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, limited: true, entitlement_minutes: 3 * D, used_minutes: 0, pending_minutes: 0, remaining_minutes: 3 * D, source: "rule" }] };
  const html = pages.leaveForm({ types: TYPES, balance, requester: { name: "สมชาย", department: "การตลาด" }, today: "2026-12-07" });
  assert.equal(count(html, /name="leave_type_id"/g), 3);
  assert.match(html, /hrlv-type-group is-plus[\s\S]*hrlv-type-group is-minus/);
  assert.match(html, /ลากิจ<small class="hrlv-remaining">คงเหลือ 3 วัน</);
  assert.deepEqual([...html.matchAll(/name="unit" value="(\w+)"/g)].map((match) => match[1]), ["full_day", "half_day", "hours"]);
  assert.match(html, /name="start_date" type="date" value="2026-12-07"/);
  assert.match(html, /id="hrlv-half-field"[^>]*hidden/);
  assert.match(html, /id="hrlv-time-fields"[^>]*hidden/);
  assert.match(html, /ผู้ลา สมชาย · การตลาด/);
  assert.match(html, /<button type="submit" class="btn is-primary" id="hrlv-submit">ยื่นใบลา</);
  assert.match(html, /type="file"[^>]*data-attachment-accumulate/, "the file field accumulates picks like the other office forms");
  assert.match(html, /แนบเอกสาร \(ไม่บังคับ\)/);
  assert.doesNotMatch(html, /name="employee_id"/);
});

test("filing on behalf adds the employee picker and the reason it was filed for them, and hides balances", () => {
  const html = pages.leaveForm({ types: TYPES, behalf: true, employees: [{ value: "e1", label: "MK1 สมชาย" }] });
  assert.match(html, /name="employee_id"/);
  assert.match(html, /<option value="e1">MK1 สมชาย</);
  assert.match(html, /name="filed_reason"/);
  assert.match(html, /บันทึกใบลา</);
  assert.doesNotMatch(html, /hrlv-remaining/);
});

test("the preview panel shows the duration and the remaining days, the attach hint, and offers leave- when the entitlement is short", () => {
  const ok = pages.previewPanel({ ok: true, duration: "2 วัน", groupLabel: "ลา+ (ไม่หักเงิน)", payGroup: "plus", limited: true, remaining: "5 วัน", remainingAfter: "3 วัน", overQuota: false, attachHintDays: 3, typeName: "ลาป่วย" }, { backdate: "ยื่นย้อนหลังได้ 7 วัน" });
  assert.match(ok, /<strong>2 วัน<\/strong> · ลา\+ \(ไม่หักเงิน\)/);
  assert.match(ok, /คงเหลือก่อนยื่น 5 วัน · หลังใบนี้คงเหลือ 3 วัน/);
  assert.match(ok, /แนะนำให้แนบเอกสาร/);
  assert.match(ok, /ยื่นย้อนหลังได้ 7 วัน/);
  const over = pages.previewPanel({ ok: true, duration: "5 วัน", groupLabel: "ลา+", payGroup: "plus", limited: true, remaining: "1 วัน", remainingAfter: "0 วัน", overQuota: true, typeName: "ลากิจ" }, { offer: { id: 3, name: "ลาไม่ได้รับค่าจ้าง" } });
  assert.match(over, /สิทธิ์ ลากิจ ไม่พอ/);
  assert.match(over, /id="hrlv-switch-minus" data-minus="3">เปลี่ยนเป็น ลาไม่ได้รับค่าจ้าง \(ลา− หักเงิน\)</);
  const refused = pages.previewPanel({ ok: false, error: "ใบลาข้ามปีไม่ได้" });
  assert.match(refused, /role="alert">ใบลาข้ามปีไม่ได้</);
  assert.doesNotMatch(refused, /hrlv-switch-minus/);
  assert.match(pages.previewPanel(null, { pending: true }), /กำลังคำนวณ/);
  assert.equal(pages.previewPanel(null), "");
  assert.match(pages.offerBox({ id: 3, name: "ลาไม่ได้รับค่าจ้าง" }, "สิทธิ์ไม่พอ"), /hrlv-switch-minus/);
  const confirm = pages.confirmText({ unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-08" }, "ลากิจ", { ok: true, duration: "2 วัน", groupLabel: "ลา+ (ไม่หักเงิน)" });
  assert.match(confirm, /ลากิจ · 07\/12\/2569 – 08\/12\/2569 · จำนวน 2 วัน/);
});

/* ---------- หน้ารายละเอียด ---------- */
const DETAIL = {
  id: "00000000-0000-4000-8000-000000000001", doc_no: "LV-26/001", status: "pending_hr", current_step: "hr", employment_type: "monthly", pay_group: "plus", unit: "full_day", start_date: "2026-12-07", end_date: "2026-12-08", total_minutes: 2 * D, duration_text: "2 วัน",
  reason: "ไปธุระ <script>", created_at: "2026-12-04T01:00:00Z", form: { form_code: "HR-FM17", form_rev: "Rev.00" }, filed_by: null, filed_reason: null, attach_until: "2027-01-07",
  employee: { employee_no: "MK1", full_name: "สมชาย", department: { name_th: "การตลาด" } },
  leave_type: { id: 2, name_th: "ลาป่วย", pay_group: "plus" }, original_leave_type: { id: 1, name_th: "ลากิจ", pay_group: "plus" },
  approvals: { dept: { state: "approved", by: "ผจก.", at: "2026-12-04T02:00:00Z" }, hr: null, final: null },
  evidence: { status: "requested", due_date: "2026-12-20", requested_at: "2026-12-04T05:00:00Z", requested_by_name: "เอช อาร์", note: "ขอใบรับรองแพทย์" },
  attachments: [{ id: "f1", file_name: "ใบรับรอง.pdf", mime_type: "application/pdf", size_bytes: 2048, storage_path: "x/y.pdf", bucket: "hrlv-test-files" }],
  events: [{ id: 1, action: "created", step: null, actor_full_name: "สมชาย", actor_employee_no: "MK1", created_at: "2026-12-04T01:00:00Z" }, { id: 2, action: "evidence_requested", detail: { due_date: "2026-12-20" }, reason: "ขอใบรับรองแพทย์", actor_full_name: "เอช อาร์", actor_employee_no: "HR1", created_at: "2026-12-04T05:00:00Z" }],
  allowed_actions: ["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"], is_test: true,
};

test("the detail page shows the facts, the approval lines with the final approver by type, the evidence block, files and the timeline, and escapes text", () => {
  const html = pages.detailPage(DETAIL, { types: TYPES });
  assert.equal(count(html, /<h1>/g), 1);
  assert.match(html, /<h1>ใบลา · ลาป่วย · 07\/12\/2569 – 08\/12\/2569<\/h1>/);
  assert.doesNotMatch(html, /LV-26/, "the detail never shows the document number");
  assert.match(html, /HR-FM17/);
  assert.match(html, /ไปธุระ &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /ตอนยื่นเป็น ลากิจ/, "a reclassified leave remembers the original type");
  assert.match(html, /ผู้จัดการทั่วไป[\s\S]*รอ/, "monthly employee: the final step is the general manager");
  assert.match(html, /hrlv-state is-approved">อนุมัติแล้ว</);
  assert.match(html, /รอหลักฐาน · กำหนด 20\/12\/2569/);
  assert.match(html, /ขอใบรับรองแพทย์/);
  assert.match(html, /กำหนดส่งหลักฐาน 20\/12\/2569/);
  assert.match(html, /แนบไฟล์เพิ่มได้ถึง 07\/01\/2570/);
  assert.match(html, /ผู้ลา → ผู้จัดการแผนก → HR → ผู้จัดการทั่วไป/, "the approval line is spelled out");
  assert.match(html, /ยื่นเมื่อ/);
  assert.match(html, /ทดสอบ/);
});

test("the detail page offers only the buttons allowed, and hides the HR forms when the action is not allowed", () => {
  const full = pages.detailPage(DETAIL, { types: TYPES });
  assert.deepEqual([...full.matchAll(/data-hrlv-action="(\w+)"/g)].map((match) => match[1]), ["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]);
  for (const id of ["hrlv-reclassify-card", "hrlv-evidence-card", "hrlv-attach-card"]) assert.match(full, new RegExp(`id="${id}"[^>]*hidden`));
  const employeeView = pages.detailPage({ ...DETAIL, allowed_actions: ["cancel", "attach"] });
  assert.deepEqual([...employeeView.matchAll(/data-hrlv-action="(\w+)"/g)].map((match) => match[1]), ["cancel", "attach"]);
  assert.doesNotMatch(employeeView, /hrlv-reclassify-card|hrlv-evidence-card/);
  const none = pages.detailPage({ ...DETAIL, allowed_actions: [] });
  assert.doesNotMatch(none, /data-hrlv-action/);
  assert.doesNotMatch(none, /สิ่งที่คุณทำได้กับใบนี้/);
});

test("the reclassify form lists the other active types by group; the evidence form defaults the due date to a week out", () => {
  const reclassify = pages.reclassifyFormCard(DETAIL, model.reclassifyOptions(TYPES, DETAIL));
  assert.match(reclassify, /<optgroup label="ลา\+ \(ไม่หักเงิน\)"><option value="1">ลากิจ<\/option><\/optgroup>/);
  assert.match(reclassify, /<optgroup label="ลา− \(หักเงิน\)"><option value="3">/);
  assert.doesNotMatch(reclassify, /<option value="2">/, "not the current type");
  assert.match(reclassify, /จาก → เป็น/);
  assert.match(pages.evidenceFormCard("2026-12-04"), /name="due_date" type="date" value="2026-12-11"/);
  assert.match(pages.attachFormCard(DETAIL), /แนบได้ถึง 07\/01\/2570/);
});

test("a leave HR filed shows who filed it and why; a skipped step shows its reason", () => {
  const html = pages.detailPage({ ...DETAIL, filed_by: { employee_no: "HR1", full_name: "เอช อาร์" }, filed_reason: "ไม่มีบัญชี", approvals: { dept: { state: "skipped", by: "สมชาย", at: "2026-12-04T01:00:00Z", reason: "แผนกไม่มีผู้จัดการ" }, hr: null, final: null } });
  assert.match(html, /HR เอช อาร์ บันทึกให้ · เหตุผล: ไม่มีบัญชี/);
  assert.match(html, /ข้ามขั้น/);
  assert.match(html, /แผนกไม่มีผู้จัดการ/);
});

/* ---------- ทะเบียนรายปี (HR) ---------- */
test("the ledger part asks for an employee first, then shows two print links with the sheet counts", () => {
  const empty = pages.ledgerPart({ employees: [{ value: "e1", label: "MK1 สมชาย" }], year: 2026, years: model.yearOptions("2026-12-04") });
  assert.match(empty, /เลือกพนักงานและปีเพื่อดูทะเบียน/);
  assert.match(empty, /<option value="e1">MK1 สมชาย</);
  const ledger = { year: 2026, employee: { id: "e1", employee_no: "MK1", full_name: "สมชาย", employment_type: "monthly", start_date: "2020-01-01", department: { name_th: "การตลาด" } }, form: { form_code: "HR-FM17", form_rev: "Rev.00" }, balance: null, rows: [] };
  const html = pages.ledgerPart({ employees: [], employeeId: "e1", year: 2026, years: model.yearOptions("2026-12-04"), ledger, balance: null, types: TYPES });
  assert.match(html, /สมชาย · ปี 2569/);
  assert.match(html, /data-print-group="plus"[^>]*>พิมพ์ใบลาหยุดงาน · 1 แผ่น \(ไม่มีรายการ\)</);
  assert.match(html, /data-print-group="minus"[^>]*>พิมพ์ใบบันทึกหยุดงาน/);
  assert.match(html, /view=print&amp;employee=e1&amp;year=2026&amp;group=plus/);
});

/* ---------- ตั้งค่า ---------- */
test("settings: profiles flag people without data, types show the group and rules, rules explain the zero-day behaviour, staff cannot remove themselves", () => {
  const profiles = pages.profilesPart({ profiles: [
    { employee_id: "e1", employee_no: "MK1", full_name: "สมชาย", department_name: "การตลาด", is_active: true, has_profile: true, employment_type: "daily", start_date: "2020-01-01" },
    { employee_id: "e2", employee_no: "PP2", full_name: "สมหญิง", department_name: "ผลิต", is_active: true, has_profile: false },
  ] });
  assert.match(profiles, /ตั้งค่าแล้ว 1 \/ 2 คน/);
  assert.match(profiles, /เหลือ 1 คนที่ยังไม่ได้ตั้งค่า \(ยื่นใบลาไม่ได้\)/);
  assert.match(profiles, /ยังไม่ตั้งค่า \(1\)/);
  assert.match(profiles, /ยังไม่ได้ตั้งค่า \(ยื่นใบลาไม่ได้\)<\/span>/, "the badge on the person row");
  assert.doesNotMatch(profiles, /วันเข้างาน|ยังไม่มีข้อมูล/);
  assert.match(profiles, /วันที่เริ่มงาน ใช้คำนวณอายุงาน/);
  assert.match(profiles, /รายเดือน → ผู้จัดการทั่วไป · รายวัน → ผู้จัดการโรงงาน/);
  assert.match(profiles, /กรอกเฉพาะตอนแก้ข้อมูลเดิม — ตั้งค่าครั้งแรกไม่ต้องกรอก/);
  // คนที่ตั้งค่าแล้ว = แถวอ่านอย่างเดียว + ปุ่มแก้ไข + อายุงาน · คนที่ยังไม่ตั้งค่า = ช่องกรอกในแถวเลย + ปุ่มบันทึก
  const set = profiles.match(/<tr class="hrlv-prow"[^>]*data-profile-row="e1"[\s\S]*?<\/tr>/)[0];
  assert.match(set, /data-profile-edit="e1">แก้ไข</);
  assert.match(set, /<span data-pf="age">\d+ ปี/);
  assert.doesNotMatch(set, /data-pf="type"|data-pf="start"/);
  const missing = profiles.match(/<tr class="hrlv-prow is-missing is-open"[^>]*data-profile-row="e2"[\s\S]*?<\/tr>/)[0];
  assert.match(missing, /<select class="select" data-pf="type"[^>]*>[\s\S]*<option value="monthly">รายเดือน<\/option>/);
  assert.match(missing, /<input class="input"[^>]*data-pf="start" type="date"/);
  assert.match(missing, /data-profile-save="e2">บันทึก</);
  assert.doesNotMatch(missing, /data-pf="reason"|data-profile-cancel/, "first-time setup: no reason field, nothing to cancel");
  assert.match(missing, /<span data-pf="age">—<\/span>/);
  // กดแก้ไขแล้ว: ช่องกรอก + เหตุผลที่แก้ไข + ยกเลิก
  const editing = pages.profileRow({ employee_id: "e1", employee_no: "MK1", full_name: "สมชาย", has_profile: true, employment_type: "daily", start_date: "2020-01-01" }, { editing: true, today: "2026-12-16", error: "ฝ่าย HR แก้ข้อมูลของตัวเองไม่ได้" });
  assert.match(editing, /<option value="daily" selected>รายวัน</);
  assert.match(editing, /value="2020-01-01"/);
  assert.match(editing, /data-pf="reason"/);
  assert.match(editing, /data-profile-cancel="e1">ยกเลิก</);
  assert.match(editing, /<span data-pf="age">6 ปี 11 เดือน<\/span>/);
  assert.match(editing, /data-pf="error" role="alert">ฝ่าย HR แก้ข้อมูลของตัวเองไม่ได้</);
  // ตัวกรอง "ยังไม่ตั้งค่า" = เห็นเฉพาะคนที่ยังไม่ตั้งค่า
  const onlyMissing = pages.profilesPart({ profiles: [
    { employee_id: "e1", employee_no: "MK1", full_name: "สมชาย", department_name: "การตลาด", is_active: true, has_profile: true, employment_type: "daily", start_date: "2020-01-01" },
    { employee_id: "e2", employee_no: "PP2", full_name: "สมหญิง", department_name: "ผลิต", is_active: true, has_profile: false },
  ], filter: "missing" });
  assert.doesNotMatch(onlyMissing, /data-profile-row="e1"/);
  assert.match(onlyMissing, /data-profile-row="e2"/);
  assert.match(onlyMissing, /class="hrlv-subnav-link active" aria-current="page" href="[^"]*filter=missing"/);
  assert.match(onlyMissing, /id="hrlv-paste-open"/);
  assert.match(onlyMissing, /id="hrlv-paste-card"[^>]*hidden/);
  assert.match(pages.profileSummary({ total: 5, configured: 5, missing: 0, monthly: 3, daily: 2 }), /ตั้งค่าครบทุกคนแล้ว/);
  const types = pages.typesPart({ types: TYPES });
  assert.match(types, /เตือนแนบเอกสารเมื่อลา ≥ 3 วัน · ยื่นย้อนหลังได้ 7 วัน/);
  assert.match(types, /data-type-edit="2"[^>]*data-type-backdate="7"/);
  assert.match(types, /ลบประเภทไม่ได้/);
  const rules = pages.rulesPart({ rules: [{ id: 5, leave_type_id: 1, leave_type_name: "ลากิจ", employment_type: null, min_service_months: 12, days_per_year: "6.00" }], types: TYPES });
  assert.match(rules, /ยังไม่ครบอายุงานตามกฎ = ได้ 0 วัน/);
  assert.match(rules, /ครบ 1 ปี/);
  assert.match(rules, /ทุกคน \(รายเดือนและรายวัน\) ทำงานครบ 1 ปี → ลากิจ 6 วัน\/ปี/, "the plain-language sentence per rule");
  assert.match(rules, /name="service_years"[^>]*>[\s\S]*name="service_months"/, "service is entered as years and months");
  assert.doesNotMatch(rules, /min_service_months/);
  assert.match(rules, /ไม่มีกฎเลย = ลาได้ไม่จำกัดวัน/);
  assert.match(rules, /data-rule-delete="5"/);
  assert.doesNotMatch(rules.match(/<select class="select" id="hrlv-rule-type"[\s\S]*?<\/select>/)[0], /ลาไม่ได้รับค่าจ้าง/, "only leave+ types can have entitlement rules");
  const staff = pages.staffPart({ staff: [{ employee_no: "HR1", full_name: "เอช อาร์", is_active: true }, { employee_no: "HR2", full_name: "เอช สอง", is_active: true }], myEmployeeNo: "HR1" });
  assert.match(staff, /data-staff-remove="HR1" disabled/);
  assert.doesNotMatch(staff, /data-staff-remove="HR2" disabled/);
});

test("settings: overrides need an employee first, then show the balance, the history and the form; the form part has no document number card", () => {
  const empty = pages.overridesPart({ employees: [{ value: "e1", label: "MK1 สมชาย" }], year: 2026, years: model.yearOptions("2026-12-04"), types: TYPES });
  assert.match(empty, /เลือกพนักงานเพื่อดูสิทธิ์ปัจจุบัน/);
  assert.doesNotMatch(empty, /hrlv-override-form/);
  const filled = pages.overridesPart({ employees: [], employeeId: "e1", year: 2026, years: model.yearOptions("2026-12-04"), types: TYPES, overrides: [{ id: 1, year: 2026, leave_type_id: 1, leave_type_name: "ลากิจ", days: "5.00", reason: "โบนัส", created_by_name: "เอช อาร์", created_at: "2026-12-04T01:00:00Z", is_current: true }], balance: null });
  assert.match(filled, /ค่าปัจจุบัน/);
  assert.match(filled, /name="employee_id" value="e1"/);
  assert.match(filled, /เพิ่มได้อย่างเดียว/);
  const form = pages.formPart({ settings: { form_code: "HR-FM17", form_rev: "Rev.00" } });
  assert.match(form, /value="HR-FM17"/);
  assert.doesNotMatch(form, /LV-26|เลขที่เอกสาร|hrlv-counter/, "no document number card on the settings tab");
  assert.match(pages.purgeRow(), /id="hrlv-purge"[^>]*>ล้างข้อมูลใบลาทดสอบ</);
});

/* ---------- ใบพิมพ์ ---------- */
const row = (n, typeId, typeName, group, minutes, over = {}) => ({
  id: `r${n}`, doc_no: `LV-26/${String(n).padStart(3, "0")}`, created_at: "2026-03-01T02:00:00Z", leave_type_id: typeId, leave_type_name: typeName, pay_group: group, unit: "full_day",
  start_date: "2026-03-02", end_date: "2026-03-02", total_minutes: minutes, reason: `เหตุผล <${n}>`, filed_by_name: null,
  approvals: { dept: { state: "approved", by: "ผจก.", at: "2026-03-01T03:00:00Z" }, hr: { state: "approved", by: "HR", at: "2026-03-01T04:00:00Z" }, final: { state: "skipped", by: "สมชาย" } }, ...over,
});
const LEDGER = {
  year: 2026, employee: { id: "e1", employee_no: "MK1", full_name: "สมชาย ใจดี", employment_type: "monthly", start_date: "2020-01-01", department: { name_th: "การตลาด" } },
  form: { form_code: "HR-FM17", form_rev: "Rev.00" },
  balance: { items: [{ leave_type_id: 1, name_th: "ลากิจ", pay_group: "plus", is_active: true, limited: true, source: "rule", entitlement_minutes: 3 * D, used_minutes: 0, pending_minutes: 0, remaining_minutes: 3 * D }] },
  rows: [...Array.from({ length: 16 }, (_, index) => row(index + 1, index % 2 ? 2 : 1, index % 2 ? "ลาป่วย" : "ลากิจ", "plus", D)), row(17, 3, "ลาไม่ได้รับค่าจ้าง", "minus", 240)],
};

test("the leave sheet: company, title for monthly staff, header fields, one column pair per plus type, 15 rows a sheet, totals, four signatures and the two notes", () => {
  const html = print.sheetsHtml({ ledger: LEDGER, types: TYPES, group: "plus" });
  assert.equal(count(html, /<article class="hrlv-sheet/g), 2, "16 plus leaves = 2 sheets");
  assert.match(html, /บริษัท เอ็ม แอนด์ พี เวิลด์ โพลิเมอร์ จำกัด/);
  assert.match(html, /<h1>ใบลาหยุดงาน \(พนักงานรายเดือน\)<\/h1>/);
  assert.match(html, /HR-FM17 Rev\.00/);
  assert.match(html, /สมชาย ใจดี/);
  assert.match(html, /☑<\/span> รายเดือน &nbsp; <span class="hrlv-box" aria-hidden="true">☐<\/span> รายวัน/);
  assert.match(html, /01\/01\/2563/);
  assert.match(html, /แผ่นที่<\/span> <strong>1\/2</);
  assert.match(html, /แผ่นที่<\/span> <strong>2\/2</);
  assert.match(html, /สิทธิการลา<\/th><td colspan="4">ลากิจ 3 วัน</);
  assert.equal(count(html, /<th colspan="2" class="hrlv-type-head">/g), 4, "two plus types on each of the two sheets");
  assert.equal(count(html, /<tr class="hrlv-blank-row">/g), 14, "the second sheet is padded to 15 rows (1 filled + 14 blank)");
  assert.equal(count(html, /รวมวันหยุดที่ใช้ไป/g), 2);
  assert.match(html, /รวมทั้งปี \(ทุกแผ่น\)/);
  assert.match(html, /พนักงานผู้ลา<\/th><th class="hrlv-sign">หัวหน้า \/ ผู้จัดการแผนก<\/th><th class="hrlv-sign">ทรัพยากรบุคคล<\/th><th class="hrlv-sign">ผู้จัดการทั่วไป</, "the fourth signature is the general manager for monthly staff");
  assert.match(html, /<span class="hrlv-sign-name">ผจก\.<\/span><span class="hrlv-sign-time">01\/03\/2569 10:00<\/span>/);
  assert.match(html, /hrlv-sign is-skipped"><span class="hrlv-sign-name">ข้าม</);
  assert.match(html, /เหตุผล &lt;1&gt;/);
  assert.doesNotMatch(html, /เหตุผล <1>/);
  assert.equal(count(html, /<li>/g), 4, "two notes on each sheet");
  assert.doesNotMatch(html, /เอกสารเลขที่/, "the document number column belongs to the pay-deducted sheet only");
  assert.doesNotMatch(html, /ลาไม่ได้รับค่าจ้าง/, "pay-deducted leaves are not on the leave sheet");
});

test("the pay-deducted sheet has the document number column, the daily final approver and no test watermark for real data", () => {
  const html = print.sheetsHtml({ ledger: { ...LEDGER, employee: { ...LEDGER.employee, employment_type: "daily" } }, types: TYPES, group: "minus" });
  assert.equal(count(html, /<article class="hrlv-sheet/g), 1);
  assert.match(html, /<h1>ใบบันทึกหยุดงาน \(พนักงานรายวัน\)<\/h1>/);
  assert.match(html, /<th rowspan="2" class="hrlv-docno">เอกสารเลขที่<\/th>/);
  assert.match(html, /<td class="hrlv-docno"><\/td>/, "the column stays (as on the paper form) but is left blank for handwriting");
  assert.doesNotMatch(html, /LV-26/);
  assert.match(html, /ผู้จัดการโรงงาน/);
  assert.match(html, /ลาไม่ได้รับค่าจ้าง/);
  assert.doesNotMatch(html, /hrlv-watermark|is-test/);
  assert.doesNotMatch(html, /<th scope="row">สิทธิการลา</, "no entitlement row for the pay-deducted form");
});

test("the print page has a toolbar that is not printed, the watermark for test data, and one sheet when there are no leaves", () => {
  const page = print.printPage({ ledger: { ...LEDGER, rows: [] }, types: TYPES, group: "plus", isTest: true, backHref: "#/office?module=leave" });
  assert.match(page, /class="hrlv-print-toolbar no-print"/);
  assert.match(page, /id="hrlv-print-button"/);
  assert.match(page, /hrlv-watermark/);
  assert.match(page, /ใบทดสอบ — ไม่ใช่เอกสารจริง/);
  assert.equal(count(page, /<article class="hrlv-sheet/g), 1);
  assert.equal(count(page, /<tr class="hrlv-blank-row">/g), 15);
});
