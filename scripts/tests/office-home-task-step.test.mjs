import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

// แถบขั้นตอนแบบจุดในแถว "ต้องจัดการ" ของงานระบบสำนักงานบนหน้าแรก (เจ้าของสั่ง 2026-12-07)
// ใช้ลำดับขั้น/ป้ายเดียวกับ "ใบของฉัน" และ "งานที่กำลังติดตาม" (modules/office-stepper.js) · ข้อมูลที่แถวไม่มีไม่เดา
const require = createRequire(import.meta.url);
await import("../../modules/office-stepper.js");
await import("../../modules/office-home.js");
const stepper = globalThis.MNP_OFFICE_STEPPER;
const rules = globalThis.MNP_OFFICE_HOME_RULES;
const itwo = require("../../modules/itwo-model.js");
const itrp = require("../../modules/itrp-model.js");
const itar = require("../../modules/itar-model.js");
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

const SOURCES = {
  itwo: { model: itwo, source: { code: "IT_WORK_ORDER", typeName: "ใบสั่งงาน IT", urlOf: (id) => itwo.workOrderUrl("order", { id }), titleOf: (row) => row.details } },
  itrp: { model: itrp, source: { code: "IT_COMPUTER_REPAIR", typeName: "ใบแจ้งซ่อม IT", urlOf: (id) => itrp.repairUrl("order", { id }), titleOf: (row) => row.device_name } },
};
const ROLE_EMP = { is_dept_approver: false, is_it_admin: false, is_it_approver: false };
const ROLE_DEPT = { ...ROLE_EMP, is_dept_approver: true };
const ROLE_IT_APPROVER = { ...ROLE_EMP, is_it_approver: true };
const ROLE_IT_ADMIN = { ...ROLE_EMP, is_it_admin: true };
const row = (id, status, extra = {}) => ({ id: `id-${id}`, doc_no: `IT06-26/0${id}`, status, is_urgent: false, details: `งาน ${id}`, device_name: `เครื่อง ${id}`, created_at: `2026-11-2${id}T01:00:00Z`, rework_round: 0, ...extra });
const states = (step) => step.steps.map((item) => item.state);
const badges = (step) => step.badges.map((badge) => badge.text);
const build = (name, input) => rules.build({ ...SOURCES[name], approvals: [], it: [], mine: [], ...input });
const only = (result) => {
  assert.equal(result.tasks.length, 1);
  return result.tasks[0].step;
};

for (const name of Object.keys(SOURCES)) {
  test(`${name}: approver rows show the dot of the step they are waiting on`, () => {
    const dept = only(build(name, { role: ROLE_DEPT, approvals: [row(1, "pending_dept", { pending_step: "dept" })] }));
    assert.deepEqual(states(dept), ["done", "current", "todo", "todo", "todo", "todo"]);
    assert.equal(dept.summary, "ขั้น 2 จาก 6: อนุมัติแผนก");
    const itMgr = only(build(name, { role: ROLE_IT_APPROVER, approvals: [row(2, "pending_it_mgr", { pending_step: "it_mgr" })] }));
    assert.deepEqual(states(itMgr), ["done", "done", "current", "todo", "todo", "todo"]);
    assert.deepEqual(badges(itMgr), [], "an ordinary approval has no special tag");
  });

  test(`${name}: IT admin rows: approved = waiting to start, working, urgent started before approval = approvals still owed`, () => {
    const approved = only(build(name, { role: ROLE_IT_ADMIN, it: [row(1, "approved", { has_dept_approved: true, has_it_mgr_approved: true })] }));
    assert.deepEqual(states(approved), ["done", "done", "done", "current", "todo", "todo"]);
    assert.deepEqual(badges(approved), ["รอเริ่มงาน"]);
    const working = only(build(name, { role: ROLE_IT_ADMIN, it: [row(2, "in_progress", { has_dept_approved: true, has_it_mgr_approved: true })] }));
    assert.deepEqual(states(working), ["done", "done", "done", "current", "todo", "todo"]);
    assert.equal(working.summary, "ขั้น 4 จาก 6: กำลังทำ");
    const rework = only(build(name, { role: ROLE_IT_ADMIN, it: [row(3, "in_progress", { rework_round: 2, has_dept_approved: true, has_it_mgr_approved: true })] }));
    assert.deepEqual(badges(rework), ["ขอแก้ไขงาน ครั้งที่ 2"]);
    // งานด่วนที่ IT เริ่มก่อน: ผู้อนุมัติที่ยังไม่กดเป็นจุดโปร่ง + ป้าย "อนุมัติตามหลัง"
    const urgent = only(build(name, { role: ROLE_IT_ADMIN, it: [row(4, "in_progress", { is_urgent: true, has_dept_approved: true, has_it_mgr_approved: false })] }));
    assert.deepEqual(states(urgent), ["done", "done", "todo", "current", "todo", "todo"]);
    assert.deepEqual(badges(urgent), ["อนุมัติตามหลัง"]);
  });

  test(`${name}: the requester's own rows: submitted-and-waiting-to-confirm lands on the submit dot, asked-back stays at the step it was asked from`, () => {
    const confirm = only(build(name, { role: ROLE_EMP, mine: [row(1, "it_closed")] }));
    assert.deepEqual(states(confirm), ["done", "done", "done", "done", "current", "todo"]);
    const asked = only(build(name, { role: ROLE_EMP, mine: [row(2, "need_info", { info_return_status: "pending_it_mgr", info_stage: "it_mgr" })] }));
    assert.deepEqual(states(asked), ["done", "done", "current", "todo", "todo", "todo"]);
    assert.deepEqual(badges(asked), ["รอคุณตอบ"], "the requester sees 'you' not 'the requester'");
    const askedByIt = only(build(name, { role: ROLE_EMP, mine: [row(3, "need_info", { info_stage: "it" })] }));
    assert.equal(askedByIt.index, 3, "no return status: the asker's step (IT) decides");
  });
}

test("rows with less data are shown as far as the data goes: approvals owed are unknown for the requester's own rows, and only ordinary order is assumed", () => {
  // list_mine ไม่มี has_* → ไม่มีจุดโปร่ง/ป้ายอนุมัติตามหลัง (ไม่เดา) แม้เป็นงานด่วน
  const step = only(build("itwo", { role: ROLE_EMP, mine: [row(1, "need_info", { is_urgent: true, info_return_status: "in_progress" })] }));
  assert.deepEqual(states(step), ["done", "done", "done", "current", "todo", "todo"]);
  assert.deepEqual(badges(step), ["รอคุณตอบ"]);
  // pending_step ใช้บอกเฉพาะขั้นที่ผู้ดูกำลังรอกดของตัวเอง (งานด่วนที่เริ่มแล้ว ผู้อนุมัติแผนกยังไม่กด)
  assert.deepEqual(stepper.flagsOf({ pending_step: "dept" }), { dept: false, itMgr: undefined });
  assert.deepEqual(stepper.flagsOf({ pending_step: "it_mgr", has_dept_approved: true }), { dept: true, itMgr: false });
  assert.deepEqual(stepper.flagsOf({ has_dept_approved: null, has_it_mgr_approved: true }), { dept: undefined, itMgr: true });
  assert.deepEqual(stepper.flagsOf(null), { dept: undefined, itMgr: undefined });
  const lateApprover = only(build("itwo", { role: ROLE_DEPT, approvals: [row(2, "in_progress", { is_urgent: true, pending_step: "dept" })] }));
  assert.deepEqual(states(lateApprover), ["done", "todo", "done", "current", "todo", "todo"]);
  assert.deepEqual(badges(lateApprover), ["อนุมัติตามหลัง"]);
});

test("a status that is not on the bar (cancelled / rejected / unknown) gives no stepper; without office-stepper.js the row simply has none", () => {
  assert.equal(only(build("itwo", { role: ROLE_EMP, mine: [row(1, "need_info", { info_return_status: "weird" })] })), null);
  const saved = globalThis.MNP_OFFICE_STEPPER;
  try {
    delete globalThis.MNP_OFFICE_STEPPER;
    assert.equal(rules.taskStepOf(row(1, "pending_dept")), null);
    assert.equal(only(build("itwo", { role: ROLE_DEPT, approvals: [row(1, "pending_dept", { pending_step: "dept" })] })), null);
    assert.equal(rules.queueItem({ id: "x", docNo: "A", typeCode: "IT_WORK_ORDER", typeName: "B", title: "C", task: "t", href: "#/o", createdAt: "2026-11-27T01:00:00Z" }).officeStep, null);
  } finally {
    globalThis.MNP_OFFICE_STEPPER = saved;
  }
});

test("queueItem passes the stepper on as officeStep (not 'step', which is the approval step of the friend's request rows) and the row HTML is the shared stepper", () => {
  const result = build("itwo", { role: ROLE_IT_ADMIN, it: [row(1, "in_progress", { has_dept_approved: true, has_it_mgr_approved: true })] });
  const item = rules.queueItem(result.tasks[0]);
  assert.equal(item.officeStep, result.tasks[0].step);
  assert.equal("step" in item, false);
  const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const html = stepper.html(item.officeStep, escapeHtml);
  assert.match(html, /<li class="otrack-step is-current" aria-current="step">/);
  assert.match(html, /กำลังทำ/);
});

test("itar rows get the same stepper with its own stages and 'ผู้ยื่น' wording; the paper-acknowledge step is the receive dot", () => {
  const itarRow = (id, status, extra = {}) => ({ id: `a-${id}`, doc_no: `IT08-01-26/00${id}`, status, request_type: "new", subject_name: "สมชาย", department_name: "บัญชี", requester_name: "สมหญิง", created_at: "2026-11-27T01:00:00Z", ...extra });
  const roleApprover = { is_dept_approver: true, is_it_admin: false, is_it_approver: false };
  const approval = itar.homeWork({ role: roleApprover, approvals: [itarRow(1, "pending_dept", { pending_step: "dept" })] });
  assert.deepEqual(states(approval.tasks[0].step), ["done", "current", "todo", "todo", "todo", "todo"]);
  const paper = itar.homeWork({ role: { is_it_admin: true }, it: [itarRow(2, "awaiting_ack", { has_dept_approved: true, has_it_mgr_approved: true })], paperAckIds: ["a-2"] });
  assert.deepEqual(states(paper.tasks[0].step), ["done", "done", "done", "done", "current", "todo"]);
  assert.equal(paper.tasks[0].step.summary, "ขั้น 5 จาก 6: รับทราบ");
  const asked = itar.homeWork({ role: ROLE_EMP, mine: [itarRow(3, "need_info", { is_requester: true, info_return_status: "pending_dept" })] });
  assert.deepEqual(badges(asked.tasks[0].step), ["รอคุณตอบ"]);
  assert.equal(asked.tasks[0].step.index, 1);
});

test("wiring: app.js draws the stepper only for office rows that carry one, inside the row link under the meta line; the friend's rows are untouched", () => {
  const app = read("app.js");
  assert.match(app, /const officeStepper = item\.kind === "office" && item\.officeStep \? window\.MNP_OFFICE_STEPPER\?\.html\?\.\(item\.officeStep, escapeHtml\) \?\? "" : "";/);
  assert.match(app, /<\/span>\$\{officeStepper\}`;\s*const hiddenAttr/);
  assert.equal((app.match(/\$\{officeStepper\}/g) ?? []).length, 1);
});

test("styles: every stepper rule of the 'my work' and 'tracking' cards also applies inside the 'to do' card (.home-queue), and the placement rules stay in the home block", () => {
  const css = read("styles.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rulesWith = (needle) => [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((match) => match[1].trim().replace(/\s+/g, " ")).filter((selector) => selector.includes(needle));
  const mineRules = rulesWith(".home-mine .otrack");
  assert.ok(mineRules.length >= 30, "the stepper rules exist");
  for (const selector of mineRules) assert.match(selector, /\.home-queue \.otrack/, selector.slice(0, 120));
  assert.match(css, /\.home-queue \.queue-item-main > \.otrack \{ grid-column: 2;/);
  assert.match(css, /@media \(max-width: 600px\) \{\s*\.home-queue \.queue-item-main > \.otrack \{ grid-column: 1 \/ -1; \}/);
});
