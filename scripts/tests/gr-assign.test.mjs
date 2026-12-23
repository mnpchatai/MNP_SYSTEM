import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// มอบหมายงาน GR (20270302010000_bom_gr_assignments.sql): กฎกลางใน modules/bom-rules.js (grAssignCheck, grAssignTarget, grPlanHours, gr*Assignment*, grStaffAssigned, grStepRemaining)
// และคำสั่งใน modules/bom-actions.js (assignGrWork, cancelGrAssignment, กติกาบันทึกผลของพนักงาน GR) · pgTAP คู่กัน: supabase/tests/database/bom_gr_assignments.test.sql
// หน้าจอ (gr-pages.js) ทดสอบใน gr-module.test.mjs · เป้า 100% (GR_TARGET_FACTOR = 1 ตามเจ้าของสั่ง 2026-12-21)
const require = createRequire(import.meta.url);
globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
const R = globalThis.MNP_BOM_RULES;
const A = globalThis.MNP_BOM_ACTIONS;
const seed = require("../../modules/bom-seed.js");

const NOW = Date.parse("2026-11-23T10:00:00+07:00");
const TODAY = "2026-11-23";
const HL = "SE-HL24-YE03-400-19-30";
const fresh = () => seed.buildSeed(NOW);
const jobOf = (d, itemCode = HL) => d.jobs.find((job) => job.orderId === "DEMO-26001" && job.itemCode === itemCode && job.dept === "GR");
const rejects = (fn, pattern) => assert.throws(fn, (error) => { assert.match(error.message, pattern); return true; });
const USERS = {
  gr: seed.USERS.find((row) => row.role === "gr"),
  head: { id: "GR-HEAD", role: "gr", dept: "GR", roleCode: "assistant_department_manager", name: "หัวหน้า GR ทดสอบ" },
  planner: seed.USERS.find((row) => row.role === "planner"),
  pt: { id: "PT-1", role: "pt", dept: "PT", roleCode: "staff", name: "พนักงาน PT ทดสอบ" },
  ptHead: { id: "PT-HEAD", role: "pt", dept: "PT", roleCode: "department_manager", name: "หัวหน้า PT ทดสอบ" },
};
const ctx = (who, extra = {}) => ({ now: NOW, user: USERS[who], ...extra });

// ---------- เป้า 100% ----------
test("the target factor is 100%: needed = hours × target, no 0.95", () => {
  assert.equal(R.GR_TARGET_FACTOR, 1);
  assert.equal(R.grRequired(8, 12), 96);
  assert.equal(R.grRequired(2.5, 20), 50);
  assert.equal(R.grRequired(0, 20), null);
  assert.equal(R.grRequired(8, null), null);
});

// ---------- ฟอร์มมอบหมาย (เจ้าของสั่ง 2026-12-22) ----------
test("assign check: each person's typed quantity, one target per hour, planned hours = quantity ÷ target, above the order is allowed", () => {
  const ok = R.grAssignCheck([{ qty: "30" }, { qty: 20 }], 12, 100);
  assert.deepEqual([ok.qtys, ok.hours, ok.total, ok.over, ok.error], [[30, 20], [2.5, 1.67], 50, 0, ""]);
  // เกินยอดของใบได้ (ทำเผื่อสต็อก): บอกส่วนที่เกิน ไม่ใช่ข้อผิดพลาด
  const extra = R.grAssignCheck([{ qty: 150 }], "20", 100);
  assert.deepEqual([extra.total, extra.over, extra.hours, extra.error], [150, 50, [7.5], ""]);
  assert.equal(R.grPlanHours(1, 1000), 0.01, "at least 0.01 hours");
  assert.equal(R.grPlanHours(10, null), null);
  // ข้อผิดพลาด
  assert.equal(R.grAssignCheck([], 10, 50).error, "none");
  assert.equal(R.grAssignCheck([{ qty: 5 }], 10, 0).error, "none_left", "a step with nothing left to assign");
  for (const per of ["", null, undefined, 0, "abc"]) assert.equal(R.grAssignCheck([{ qty: 5 }], per, 50).error, "no_target", `target ${per}`);
  assert.equal(R.grAssignCheck([{ qty: 5 }], -2, 50).error, "no_target");
  assert.equal(R.grAssignCheck([{ qty: 5 }], R.GR_LIMITS.perHour + 1, 50).error, "bad_target");
  for (const qty of ["", 2.5, 0, -1, R.GR_LIMITS.qty + 1, "x"]) assert.equal(R.grAssignCheck([{ qty }], 10, 50).error, "bad_qty", `qty ${qty}`);
  assert.equal(R.grAssignCheck([{ qty: 6000000 }, { qty: 6000000 }], 100000, 50).error, "too_many");
  assert.equal(R.grAssignCheck([{ qty: R.GR_LIMITS.planHours + 1 }], 1, 50).error, "too_long", "planned hours over the limit");
  assert.equal(R.grAssignCheck([{ qty: R.GR_LIMITS.planHours }], 1, 50).error, "", "exactly the limit");
});

test("assign target: the item × step target first, else the last assignment of that item × step, else none", () => {
  const config = { targets: [{ itemCode: "SE-A", stepCode: "GR-04", perHour: 20 }] };
  const data = { grAssignments: [
    { itemCode: "SE-A", stepCode: "GR-05", hours: 4, qty: 30, status: "open", createdAt: 10 },
    { itemCode: "SE-A", stepCode: "GR-05", hours: 2, qty: 30, status: "closed", createdAt: 20 },
    { itemCode: "SE-A", stepCode: "GR-05", hours: 1, qty: 99, status: "cancelled", createdAt: 30 },
    { itemCode: "SE-B", stepCode: "GR-05", hours: 1, qty: 50, status: "open", createdAt: 40 },
  ] };
  assert.equal(R.grAssignTarget(data, config, "se-a", "GR-04"), 20, "the standard target");
  assert.equal(R.grAssignTarget(data, config, "SE-A", "GR-05"), 15, "the latest one not cancelled: 30 ÷ 2");
  assert.equal(R.grAssignTarget(data, config, "SE-A", "GR-06"), null, "never set: the head enters it");
});

// ---------- ยอดค้างและยกไปวันถัดไป ----------
const row = (extra = {}) => ({ id: "a1", jobId: "J1", stepCode: "GR-04", workerId: "W1", assignedDate: "2026-11-22", hours: 8, qty: 100, status: "open", createdAt: 10, ...extra });
const rec = (extra = {}) => ({ id: "r", jobId: "J1", stepCode: "GR-04", workerId: "W1", workDate: "2026-11-22", good: 30, reject: 0, status: "active", createdAt: 100, ...extra });
const world = (assignments, records) => ({ grAssignments: assignments, grRecords: records, grPlans: [{ jobId: "J1", steps: [{ code: "GR-04", qtyTarget: 500 }] }] });

test("carry-over: done = good + reject of the same worker on the job × step since the assignment day; open until the quantity is reached or it is cancelled", () => {
  const d = world([row()], [rec({ good: 30, reject: 5 }), rec({ id: "r2", workDate: "2026-11-23", good: 20 }), rec({ id: "r3", workDate: "2026-11-21", good: 99 }), rec({ id: "r4", status: "void", good: 50 }),
    rec({ id: "r5", workerId: "W2", good: 50 }), rec({ id: "r6", stepCode: "GR-05", good: 50 })]);
  const a = d.grAssignments[0];
  assert.equal(R.grAssignmentDone(d, a), 55, "before the day, voided, another worker and another step are not counted");
  assert.equal(R.grAssignmentGood(d, a), 50);
  assert.equal(R.grAssignmentLeft(d, a), 45);
  assert.equal(R.grAssignmentOpen(d, a), true);
  assert.equal(R.grAssignmentCarried(d, a, "2026-11-23"), true, "from yesterday and not finished");
  assert.equal(R.grAssignmentCarried(d, a, "2026-11-22"), false, "same day is not carried");
  assert.equal(R.grAssignmentCancelable(d, a), false, "the worker has records since the day");
  assert.equal(R.grAssignmentCancelable(world([row()], []), row()), true);
  assert.equal(R.grAssignmentCancelable(world([row()], [rec({ workDate: "2026-11-21" })]), row()), true, "a record before the day does not block");
  d.grRecords.push(rec({ id: "r7", workDate: "2026-11-23", good: 60 }));
  assert.equal(R.grAssignmentLeft(d, a), 0, "reported more than assigned is allowed and closes it");
  assert.equal(R.grAssignmentOpen(d, a), false);
  assert.deepEqual(R.grOpenAssignments(d, "W1"), []);
  assert.equal(R.grAssignmentOpen(d, row({ status: "cancelled" })), false);
});

test("carry-over: the open assignments of a worker come oldest first; remaining of a step and hours of a day follow", () => {
  const d = world([row({ id: "new", assignedDate: "2026-11-23", createdAt: 5, hours: 4, qty: 50 }), row({ id: "old", createdAt: 1, hours: 8, qty: 100 }), row({ id: "other", workerId: "W2" }), row({ id: "gone", status: "cancelled", qty: 40 })], [rec({ good: 50 })]);
  assert.deepEqual(R.grOpenAssignments(d, "W1").map((entry) => entry.id), ["old", "new"], "the carried one first");
  assert.deepEqual(R.grOpenAssignments(d), [], "nobody means nothing");
  // ยังไม่ได้มอบ = ต้องทำของขั้น - ดี/เสียที่บันทึก - ส่วนที่มอบไว้ยังไม่ทำ (ไม่นับที่ยกเลิก)
  // old: 100 - 50 done = 50 left · new (วันนี้ ยังไม่ทำ) 50 · other 100 (ผู้ทำอื่นมีผลของตัวเอง 0) → 500 - 50 - (50 + 50 + 100) = 250
  assert.equal(R.grStepRemaining(d, "J1", "GR-04"), 250);
  assert.equal(R.grStepRemaining(d, "J1", "GR-99"), null, "a step outside the plan");
  // ชั่วโมงที่ยังเหลือ = ชั่วโมงที่มอบ × ส่วนที่ยังไม่ทำ ÷ ยอดที่มอบ: old 8 × 50/100 = 4 · new 4 × 50/50 = 4
  assert.equal(R.grWorkerHours(d, "W1"), 8);
  assert.equal(R.GR_DAY_HOURS, 8);
});

// ---------- พนักงานบันทึกได้เฉพาะงานที่ได้รับมอบ ----------
test("staff filter: only a worker with an open assignment dated on or before the work day, for that job × step", () => {
  const d = world([row({ assignedDate: "2026-11-22" })], []);
  assert.equal(R.grStaffAssigned(d, "W1", "J1", "GR-04", "2026-11-22"), true);
  assert.equal(R.grStaffAssigned(d, "W1", "J1", "GR-04", "2026-11-23"), true, "carried to the next day");
  assert.equal(R.grStaffAssigned(d, "W1", "J1", "GR-04", "2026-11-21"), false, "not before the assignment day");
  assert.equal(R.grStaffAssigned(d, "W2", "J1", "GR-04", "2026-11-23"), false, "another worker");
  assert.equal(R.grStaffAssigned(d, "W1", "J1", "GR-05", "2026-11-23"), false, "another step");
  assert.equal(R.grStaffAssigned(d, "W1", "J2", "GR-04", "2026-11-23"), false, "another job");
  assert.equal(R.grStaffAssigned(d, undefined, "J1", "GR-04", "2026-11-23"), false, "nobody is never assigned");
  assert.equal(R.grStaffAssigned(world([row({ status: "cancelled" })], []), "W1", "J1", "GR-04", "2026-11-23"), false);
  assert.equal(R.grStaffAssigned(world([row({ qty: 30 })], [rec({ good: 30 })]), "W1", "J1", "GR-04", "2026-11-23"), false, "finished assignment");
});

test("actions: GR staff report only through start and submit of work assigned to them; the head and the planner record for anyone; over-reporting is allowed", () => {
  const d = fresh();
  const hl = jobOf(d);
  const base = { jobId: hl.id, hours: 2, good: 5 };
  // พนักงาน GR ลงจำนวนตรง ๆ ไม่ได้ (20270303010000) · ข้อมูลสาธิต: B05 ได้รับมอบ GR-09 (ยกมาจากวันก่อน · กำลังทำตั้งแต่ 20 นาทีก่อน) และ GR-05 · ไม่ได้รับมอบ GR-04
  rejects(() => A.addGrRecord(d, { ...base, stepCode: "GR-09" }, ctx("gr")), /กด เริ่มงาน/);
  const drill = d.grAssignments.find((entry) => entry.workerId === "B05" && entry.stepCode === "GR-09");
  assert.equal(R.grWorkRunning(drill), true);
  const sent = A.submitGrWork(d, { id: drill.id, good: 5 }, ctx("gr"));
  assert.deepEqual(sent.request, [{ id: drill.id, recordId: sent.id, good: 5, reject: 0, reason: "", note: "" }]);
  const record = d.grRecords.find((entry) => entry.id === sent.id);
  assert.deepEqual([record.stepCode, record.workDate, record.workerId, record.hours, record.people], ["GR-09", TODAY, "B05", 0.33, 1], "hours = the 20 minutes worked since the start");
  assert.equal(R.grWorkRunning(drill), true, "submitting keeps the clock running");
  A.addGrRecord(d, { ...base, stepCode: "GR-04", workerId: "B05", good: 1 }, ctx("head"));
  A.addGrRecord(d, { ...base, stepCode: "GR-06", workerId: "B05", good: 1 }, ctx("planner"));
  // มอบแล้ว: ส่งก่อนเริ่มไม่ได้ · เริ่มงานใหม่ = งานเดิมพักให้ · ส่งเกินยอดได้ (ทำเร็วกว่าเป้า) แล้วงานหยุดนับเวลาและรอหัวหน้ายืนยันปิด
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-04", perHour: 20, workers: [{ workerId: "B05", qty: 20 }] }, ctx("head"));
  const assigned = d.grAssignments.find((entry) => entry.id === out.id);
  assert.deepEqual([assigned.qty, assigned.hours], [20, 1]);
  rejects(() => A.submitGrWork(d, { id: assigned.id, good: 1 }, ctx("gr")), /กด เริ่มงาน ก่อน/);
  rejects(() => A.startGrWork(d, { id: assigned.id }, ctx("planner")), /งานที่มอบให้คุณเอง/);
  A.startGrWork(d, { id: assigned.id }, ctx("gr"));
  assert.equal(R.grWorkRunning(drill), false, "one job at a time: the drill is paused");
  rejects(() => A.startGrWork(d, { id: assigned.id }, ctx("gr")), /กำลังทำอยู่แล้ว/);
  A.submitGrWork(d, { id: assigned.id, good: assigned.qty + 7 }, ctx("gr", { now: NOW + 30 * 60000 }));
  assert.equal(R.grAssignmentOpen(d, assigned), false, "reported more than assigned");
  assert.equal(R.grWorkRunning(assigned), false, "a full assignment stops the clock");
  assert.equal(R.grAssignmentIndex(d).isWaiting(assigned), true, "waits for the head to close it");
  assert.deepEqual(R.grAssignmentIndex(d).waitingOf("B05").map((entry) => entry.id), [assigned.id]);
  rejects(() => A.startGrWork(d, { id: assigned.id }, ctx("gr")), /ครบยอดแล้ว/);
  rejects(() => A.submitGrWork(d, { id: assigned.id, good: 1 }, ctx("gr")), /ครบยอดแล้ว/);
  rejects(() => A.addGrRecord(d, { ...base, stepCode: "GR-04" }, ctx("gr")), /กด เริ่มงาน/);
  // ยืนยันปิด: หัวหน้า GR / ฝ่ายวางแผนเท่านั้น · ปิดแล้วยอดที่นับให้แถวนี้ยังอยู่ (ไม่ไหลไปแถวถัดไป)
  rejects(() => A.closeGrAssignment(d, { id: assigned.id }, ctx("gr")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  rejects(() => A.closeGrAssignment(d, { id: drill.id }, ctx("head")), /ยังส่งงานไม่ครบยอด/);
  const closed = A.closeGrAssignment(d, { id: assigned.id }, ctx("head"));
  assert.deepEqual(closed.request, [{ id: assigned.id }]);
  assert.deepEqual([assigned.status, assigned.closedBy, R.grAssignmentDone(d, assigned), R.grAssignmentIndex(d).isWaiting(assigned)], ["closed", USERS.head.name, assigned.qty, false]);
  rejects(() => A.closeGrAssignment(d, { id: assigned.id }, ctx("head")), /ปิดแล้ว/);
  rejects(() => A.startGrWork(d, { id: assigned.id }, ctx("gr")), /ปิดงานนี้แล้ว/);
  // PT / BG / PK ใช้กติกาเดียวกัน (20270304010000): ครอบคลุมใน bom-dept-steps.test.mjs
  assert.equal(A.helpers.canGrAssign(USERS.pt), false);
});

test("actions: the clock — pauses add up, each submit takes the time since the last one, at least 0.01 hours", () => {
  const d = fresh();
  const hl = jobOf(d);
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-01", perHour: 12.5, workers: [{ workerId: "B05", qty: 100 }] }, ctx("head"));
  const row = d.grAssignments.find((entry) => entry.id === out.id);
  const base = NOW + 3 * 3600000; // 13:00 เพื่อไม่คร่อมพักเที่ยง
  const at = (minutes) => ctx("gr", { now: base + minutes * 60000 });
  rejects(() => A.pauseGrWork(d, { id: row.id }, at(0)), /พักอยู่แล้ว/);
  A.startGrWork(d, { id: row.id }, at(0));
  assert.equal(row.startedAt, base);
  A.pauseGrWork(d, { id: row.id }, at(60));
  assert.deepEqual([row.runSince, row.workedSec, row.unbilledSec], [null, 3600, 3600]);
  A.startGrWork(d, { id: row.id }, at(120));
  assert.equal(R.grWorkSeconds(row, base + 150 * 60000), 5400, "an hour paused does not count");
  const first = A.submitGrWork(d, { id: row.id, good: 10 }, at(150));
  assert.equal(d.grRecords.find((entry) => entry.id === first.id).hours, 1.5);
  const second = A.submitGrWork(d, { id: row.id, good: 4, reject: 1, reason: "ขนาดไม่ได้" }, at(180));
  assert.equal(d.grRecords.find((entry) => entry.id === second.id).hours, 0.5, "only the time since the last submit");
  A.pauseGrWork(d, { id: row.id }, at(180));
  const third = A.submitGrWork(d, { id: row.id, good: 1 }, at(200));
  assert.equal(d.grRecords.find((entry) => entry.id === third.id).hours, 0.01, "paused and already billed: the least hours");
  assert.equal(R.grClock(R.grWorkSeconds(row, base + 200 * 60000)), "0 วัน 2 ชม. 0 นาที 0 วินาที");
  rejects(() => A.submitGrWork(d, { id: row.id, good: 1, reject: 1 }, at(200)), /เลือกเหตุผล/);
  rejects(() => A.submitGrWork(d, { id: row.id, good: 0 }, at(200)), /จำนวนดีหรือจำนวนเสีย/);
  // งานถูกพัก (หัวหน้าสั่ง) หรือการมอบถูกยกเลิก = เริ่มไม่ได้
  hl.status = "hold";
  rejects(() => A.startGrWork(d, { id: row.id }, at(210)), /หัวหน้าสั่งพักงาน/);
});

test("actions: assign — head or planner only, GR job and step in the plan, a target is required, typed quantities, above the order allowed, overtime allowed, no duplicates", () => {
  const d = fresh();
  const hl = jobOf(d);
  assert.equal(R.grTarget(R.grConfig(d), HL, "GR-06"), null, "the demo has no target for GR-06");
  const left = R.grStepRemaining(d, hl.id, "GR-06");
  assert.ok(left >= 2, "the demo leaves some of GR-06 to assign");
  const body = { jobId: hl.id, stepCode: "GR-06", perHour: 10, workers: [{ workerId: "B05", qty: left }, { workerId: "GR-DEMO-2", qty: 25 }] };
  // ปฏิเสธ: พนักงาน GR / แผนกอื่น / หัวหน้าแผนกอื่น มอบงานและตั้งเป้าไม่ได้
  rejects(() => A.assignGrWork(d, body, ctx("gr")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  for (const who of ["pt", "ptHead"]) rejects(() => A.assignGrWork(d, body, ctx(who)), /ไม่ใช่งานของแผนก PT/);
  assert.equal(R.grTarget(R.grConfig(d), HL, "GR-06"), null, "a refused call sets no target");
  rejects(() => A.assignGrWork(d, { ...body, stepCode: "GR-99" }, ctx("head")), /ไม่อยู่ในขั้นตอนของงานนี้/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [] }, ctx("head")), /อย่างน้อย 1 คน/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "NOPE", qty: 1 }] }, ctx("head")), /พนักงานของแผนก GR/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", qty: 1 }, { workerId: "B05", qty: 1 }] }, ctx("head")), /ซ้ำ/);
  rejects(() => A.assignGrWork(d, { ...body, perHour: "" }, ctx("head")), /กรุณาระบุเป้า\/ชม\./, "no target: the head must enter one");
  rejects(() => A.assignGrWork(d, { ...body, perHour: 0 }, ctx("head")), /กรุณาระบุเป้า\/ชม\./);
  rejects(() => A.assignGrWork(d, { ...body, perHour: 100001 }, ctx("head")), /ไม่เกิน/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", qty: "" }] }, ctx("head")), /จำนวนชิ้นของแต่ละคน/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", qty: 2.5 }] }, ctx("head")), /จำนวนชิ้นของแต่ละคน/);
  rejects(() => A.assignGrWork(d, { ...body, perHour: 0.01, workers: [{ workerId: "B05", qty: 11 }] }, ctx("head")), /ไม่เกิน 1,000 ชม\./, "planned hours over the limit");
  rejects(() => A.assignGrWork(d, { ...body, jobId: jobOf(d, "PT-00320")?.id ?? "NOPE" }, ctx("head")), /./);
  // ผ่าน: รวมเกินยอดของใบได้ (ทำเผื่อสต็อก) · แถวคำขอมี perHour เดียวกันทุกแถว ไม่มีชั่วโมง · ชั่วโมงตามแผน = จำนวน ÷ เป้า
  const out = A.assignGrWork(d, body, ctx("head"));
  assert.equal(out.section, "grAssignments");
  assert.deepEqual(out.request.map((entry) => [entry.workerId, entry.qty, entry.perHour, "hours" in entry]), [["B05", left, 10, false], ["GR-DEMO-2", 25, 10, false]]);
  const rows = out.request.map((entry) => d.grAssignments.find((stored) => stored.id === entry.id));
  assert.ok(rows.every((entry) => entry.assignedDate === TODAY && entry.status === "open"), "dated today by the system");
  assert.deepEqual(rows.map((entry) => entry.hours), [R.grPlanHours(left, 10), 2.5]);
  assert.equal(R.grStepRemaining(d, hl.id, "GR-06"), 0, "nothing is left to assign");
  // เป้าที่ใช้มอบ = เป้ามาตรฐานใหม่ของรหัสชิ้น × ขั้น (ใหม่ = 1 คน)
  const added = R.grConfig(d).targets.find((target) => target.itemCode === HL && target.stepCode === "GR-06");
  assert.deepEqual([added.perHour, added.people], [10, 1]);
  assert.match(d.audit[1].action, /ตั้งเป้ามาตรฐาน/);
  // ขั้นที่มอบครบแล้ว: มอบเพิ่มไม่ได้ · คนที่มีงานขั้นนี้ค้างอยู่ มอบซ้ำไม่ได้
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "GR-DEMO-3", qty: 1 }] }, ctx("planner")), /มอบครบแล้ว/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", qty: 1 }] }, ctx("planner")), /ยังไม่ครบยอดอยู่แล้ว/);
  // เกิน 8 ชม. ได้ (OT): 240 ชิ้น ÷ 20 = 12 ชม.
  const ot = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-04", perHour: 20, workers: [{ workerId: "B05", qty: 240 }] }, ctx("planner"));
  assert.equal(d.grAssignments.find((entry) => entry.id === ot.id).hours, 12);
  assert.ok(R.grWorkerHours(d, "B05") > R.GR_DAY_HOURS, "over 8 h a day is allowed (overtime)");
});

test("actions: assign with an edited target replaces the standard target and keeps its people; the same target leaves the settings untouched", () => {
  const d = fresh();
  const hl = jobOf(d);
  const before = R.grConfig(d).targets.find((target) => target.itemCode === HL && target.stepCode === "GR-04");
  assert.deepEqual([before.perHour, before.people], [20, 2], "the demo target of GR-04: 20 an hour, 2 people");
  const stamp = d.grConfig.find((row) => R.configDept(row) === "GR").updatedAt;
  A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-09", perHour: 12, workers: [{ workerId: "GR-DEMO-3", qty: 5 }] }, ctx("head"));
  assert.equal(d.grConfig.find((row) => R.configDept(row) === "GR").updatedAt, stamp, "same target: settings not rewritten");
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-04", perHour: 25, workers: [{ workerId: "B05", qty: 50 }] }, ctx("planner", { now: NOW + 60000 }));
  const after = R.grConfig(d).targets.find((target) => target.itemCode === HL && target.stepCode === "GR-04");
  assert.deepEqual([after.perHour, after.people], [25, 2], "the new standard target, people kept");
  assert.equal(R.grConfig(d).targets.length, R.grConfig(fresh()).targets.length, "replaced, not added");
  assert.equal(d.grAssignments.find((entry) => entry.id === out.id).hours, 2, "50 ÷ 25");
  // ต้องทำ (ต้องทำได้/วัน) ใช้เป้าใหม่ทันที
  assert.equal(R.grRequired(8, R.grTarget(R.grConfig(d), HL, "GR-04")), 200);
  assert.equal(R.grAssignTarget(d, R.grConfig(d), HL, "GR-04"), 25, "the form starts from the new target next time");
});

test("actions: work above the order — once the job is done by quantity the open assignment still starts, submits and closes; a job the planners closed short does not", () => {
  const d = fresh();
  d.grAssignments = [];
  const hl = jobOf(d);
  const last = R.grPlanOf(d, hl.id).steps.at(-1).code;
  const left = R.grStepRemaining(d, hl.id, last);
  assert.ok(left >= 1, "the demo leaves some of the last step to assign");
  const need = hl.qtyPlanned - hl.qtyDone;
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: last, perHour: 20, workers: [{ workerId: "B05", qty: need + 4 }] }, ctx("head"));
  const row = d.grAssignments.find((entry) => entry.id === out.id);
  A.startGrWork(d, { id: row.id }, ctx("gr"));
  A.submitGrWork(d, { id: row.id, good: need }, ctx("gr", { now: NOW + 60000 }));
  assert.equal(hl.status, "done", "the order's quantity is reached");
  assert.equal(R.grAssignmentOpen(d, row), true, "four pieces for stock are still open");
  rejects(() => A.closeGrAssignment(d, { id: row.id }, ctx("head")), /ยังส่งงานไม่ครบยอด/);
  A.pauseGrWork(d, { id: row.id }, ctx("gr", { now: NOW + 120000 }));
  A.startGrWork(d, { id: row.id }, ctx("gr", { now: NOW + 180000 }));
  A.submitGrWork(d, { id: row.id, good: 4 }, ctx("gr", { now: NOW + 240000 }));
  assert.deepEqual([hl.status, hl.qtyDone, R.grAssignmentOpen(d, row)], ["done", hl.qtyPlanned + 4, false]);
  A.closeGrAssignment(d, { id: row.id }, ctx("head"));
  assert.equal(row.status, "closed");
  // ฝ่ายวางแผนปิดก่อนครบแผน: เริ่ม / ส่งต่อไม่ได้
  const e = fresh();
  const job = jobOf(e);
  const drill = e.grAssignments.find((entry) => entry.workerId === "B05" && entry.stepCode === "GR-09" && entry.jobId === job.id);
  job.status = "done";
  assert.ok(job.qtyDone < job.qtyPlanned);
  rejects(() => A.submitGrWork(e, { id: drill.id, good: 1 }, ctx("gr")), /ฝ่ายวางแผนปิดงานนี้แล้ว/);
  A.pauseGrWork(e, { id: drill.id }, ctx("gr"));
  rejects(() => A.startGrWork(e, { id: drill.id }, ctx("gr")), /ฝ่ายวางแผนปิดงานนี้แล้ว/);
});

test("actions: cancel — head or planner, only while the worker has no record since the day, a reason every time", () => {
  const d = fresh();
  const hl = jobOf(d);
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-04", perHour: 20, workers: [{ workerId: "GR-DEMO-2", qty: 20 }] }, ctx("head"));
  const id = out.id;
  rejects(() => A.cancelGrAssignment(d, { assignmentId: id, reason: "มอบผิดคน" }, ctx("gr")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  rejects(() => A.cancelGrAssignment(d, { assignmentId: id }, ctx("head")), /เหตุผล/);
  rejects(() => A.cancelGrAssignment(d, { assignmentId: "NOPE", reason: "มอบผิดคน" }, ctx("head")), /ไม่พบการมอบหมาย/);
  // ผู้ทำเริ่มรายงานแล้ว = ยกเลิกไม่ได้ (งานที่ยกมาจากวันก่อนที่มีผลแล้วก็เช่นกัน)
  A.addGrRecord(d, { jobId: hl.id, stepCode: "GR-04", workerId: "GR-DEMO-2", hours: 1, good: 1 }, ctx("head"));
  rejects(() => A.cancelGrAssignment(d, { assignmentId: id, reason: "มอบผิดคน" }, ctx("head")), /เริ่มบันทึกผลของงานนี้แล้ว/);
  const carried = d.grAssignments.find((entry) => entry.stepCode === "GR-09" && entry.workerId === "B05");
  rejects(() => A.cancelGrAssignment(d, { assignmentId: carried.id, reason: "ไม่ทำแล้ว" }, ctx("planner")), /เริ่มบันทึกผลของงานนี้แล้ว/);
  const fresh2 = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-06", perHour: 10, workers: [{ workerId: "GR-DEMO-2", qty: 2 }] }, ctx("planner"));
  const done = A.cancelGrAssignment(d, { assignmentId: fresh2.id, reason: "มอบผิดคน" }, ctx("head"));
  assert.equal(done.section, "grAssignments");
  assert.equal(d.grAssignments.find((entry) => entry.id === fresh2.id).status, "cancelled");
  rejects(() => A.cancelGrAssignment(d, { assignmentId: fresh2.id, reason: "ซ้ำ" }, ctx("head")), /ยกเลิกแล้ว/);
  assert.equal(R.grStaffAssigned(d, "GR-DEMO-2", hl.id, "GR-06", TODAY), false, "a cancelled assignment no longer allows records");
});

// ---------- นับผลเข้ากับแถวมอบ (เก่าก่อน · ตรงกับ private.bom_gr_assigned_done) ----------
test("allocation: a second assignment of the same day starts at zero; the first one is filled first", () => {
  const a1 = row({ id: "a1", assignedDate: TODAY, createdAt: 10, qty: 4 });
  const a2 = row({ id: "a2", assignedDate: TODAY, createdAt: 20, qty: 3 });
  const d = world([a2, a1], [rec({ id: "r1", workDate: TODAY, createdAt: 15, good: 4 })]);
  assert.deepEqual([R.grAssignmentDone(d, a1), R.grAssignmentDone(d, a2)], [4, 0], "four pieces fill the first only");
  assert.equal(R.grAssignmentOpen(d, a1), false);
  assert.equal(R.grAssignmentOpen(d, a2), true, "the second is not finished at once");
  assert.equal(R.grAssignmentCancelable(d, a2), true, "nothing counts for it, so the head may cancel it");
  assert.equal(R.grStaffAssigned(d, "W1", "J1", "GR-04", TODAY), true);
  d.grRecords.push(rec({ id: "r2", workDate: TODAY, createdAt: 30, good: 1, reject: 1 }));
  assert.deepEqual([R.grAssignmentDone(d, a2), R.grAssignmentGood(d, a2), R.grAssignmentLeft(d, a2)], [2, 1, 1], "good and reject both count; one piece left");
  assert.equal(R.grAssignmentCancelable(d, a2), false);
  // ที่ยังไม่ได้มอบ = 500 - 6 บันทึก - 1 ค้างของ a2 = 493
  assert.equal(R.grStepRemaining(d, "J1", "GR-04"), 493);
  d.grRecords.push(rec({ id: "r3", workDate: TODAY, createdAt: 40, good: 9 }));
  assert.deepEqual([R.grAssignmentDone(d, a2), R.grAssignmentOpen(d, a2)], [3, false], "more than assigned is allowed and the surplus counts for nobody");
});

test("allocation: the carried-over one is filled before today's; a cancelled one is not in the order", () => {
  const old = row({ id: "old", assignedDate: "2026-11-22", createdAt: 10, qty: 50 });
  const fresh2 = row({ id: "new", assignedDate: TODAY, createdAt: 20, qty: 30 });
  const gone = row({ id: "gone", assignedDate: "2026-11-22", createdAt: 11, qty: 40, status: "cancelled" });
  const d = world([fresh2, gone, old], [rec({ id: "r1", workDate: "2026-11-22", createdAt: 100, good: 20 }), rec({ id: "r2", workDate: TODAY, createdAt: 200, good: 40 })]);
  assert.deepEqual([R.grAssignmentDone(d, old), R.grAssignmentDone(d, fresh2), R.grAssignmentDone(d, gone)], [50, 10, 0], "60 pieces: 50 to yesterday's, 10 to today's, none to the cancelled");
  assert.deepEqual(R.grOpenAssignments(d, "W1").map((entry) => entry.id), ["new"]);
  assert.equal(R.grAssignmentCarried(d, fresh2, TODAY), false);
});

test("allocation: records the head made before the assignment do not count for it", () => {
  const a = row({ assignedDate: TODAY, createdAt: 50, qty: 5 });
  const d = world([a], [rec({ id: "before", workDate: TODAY, createdAt: 40, good: 3 }), rec({ id: "yesterday", workDate: "2026-11-22", createdAt: 100, good: 3 })]);
  assert.equal(R.grAssignmentDone(d, a), 0, "one was recorded before, one is dated before the assignment day");
  d.grRecords.push(rec({ id: "after", workDate: TODAY, createdAt: 60, good: 2 }));
  assert.equal(R.grAssignmentDone(d, a), 2);
  // ยอดที่ยังไม่ได้มอบ: 500 - (3 + 3 + 2 บันทึก) - 3 ค้าง = 489
  assert.equal(R.grStepRemaining(d, "J1", "GR-04"), 489);
});

test("actions: GR staff edit only the numbers of their record; the head may move it", () => {
  const d = fresh();
  const hl = jobOf(d);
  const drill = d.grAssignments.find((entry) => entry.workerId === "B05" && entry.stepCode === "GR-09");
  const out = A.submitGrWork(d, { id: drill.id, good: 3 }, ctx("gr"));
  const recordId = out.id;
  rejects(() => A.editGrRecord(d, { recordId, hours: 2, editReason: "ลืมนับ" }, ctx("gr")), /พนักงานแก้เองไม่ได้/);
  rejects(() => A.editGrRecord(d, { recordId, stepCode: "GR-05", editReason: "ลงผิดขั้น" }, ctx("gr")), /แก้ขั้นหรือวันที่/);
  rejects(() => A.editGrRecord(d, { recordId, workDate: R.grDay(NOW, -1), editReason: "ลงผิดวัน" }, ctx("gr")), /แก้ขั้นหรือวันที่/);
  A.editGrRecord(d, { recordId, good: 4, editReason: "นับผิด" }, ctx("gr"));
  assert.equal(d.grRecords.find((entry) => entry.id === recordId).good, 4, "the same step and date, other numbers");
  A.editGrRecord(d, { recordId, stepCode: "GR-05", editReason: "ลงผิดขั้น" }, ctx("head"));
  assert.equal(d.grRecords.find((entry) => entry.id === recordId).stepCode, "GR-05", "the head may");
});

test("actions: assign is refused for a job on hold and for an order waiting on the planning choice after a sales cancel", () => {
  const d = fresh();
  const hl = jobOf(d);
  const body = { jobId: hl.id, stepCode: "GR-06", perHour: 10, workers: [{ workerId: "GR-DEMO-3", qty: 1 }] };
  const status = hl.status;
  hl.status = "hold";
  rejects(() => A.assignGrWork(d, body, ctx("head")), /พักอยู่/);
  hl.status = status;
  const order = d.orders.find((entry) => entry.id === hl.orderId);
  Object.assign(order, { salesCancelAt: NOW - 1000, salesCancelBy: "ฝ่ายขาย", salesCancelReason: "ลูกค้ายกเลิก", salesCancelChoice: null });
  rejects(() => A.assignGrWork(d, body, ctx("head")), new RegExp(order.id));
  order.salesCancelChoice = "continue";
  assert.ok(A.assignGrWork(d, body, ctx("head")).id, "after the planning choice the order takes work again");
});

// ---------- ปริมาณมาก: ดัชนีครั้งเดียวต่อการวาด ----------
test("performance: one index serves hundreds of assignments over fifteen thousand records without rescanning", () => {
  const workers = 60;
  const assignments = [];
  const records = [];
  for (let n = 0; n < 300; n += 1) assignments.push(row({ id: `a${n}`, jobId: `J${n % 100}`, workerId: `W${n % workers}`, stepCode: `GR-0${(n % 3) + 4}`, assignedDate: "2026-11-20", createdAt: 10 + n, qty: 500 }));
  for (let n = 0; n < 15000; n += 1) records.push(rec({ id: `r${n}`, jobId: `J${n % 100}`, workerId: `W${n % workers}`, stepCode: `GR-0${(n % 3) + 4}`, workDate: "2026-11-21", createdAt: 1000 + n, good: 1 + (n % 3), reject: n % 7 === 0 ? 1 : 0 }));
  const d = { grAssignments: assignments, grRecords: records, grPlans: Array.from({ length: 100 }, (_, n) => ({ jobId: `J${n}`, steps: [4, 5, 6].map((k) => ({ code: `GR-0${k}`, qtyTarget: 5000 })) })) };
  const started = performance.now();
  const ix = R.grAssignmentIndex(d);
  let open = 0;
  let hours = 0;
  for (const a of d.grAssignments) {
    if (R.grAssignmentOpen(d, a, ix)) open += 1;
    R.grAssignmentGood(d, a, ix);
    R.grAssignmentCancelable(d, a, ix);
    R.grStaffAssigned(d, a.workerId, a.jobId, a.stepCode, TODAY, ix);
  }
  for (let w = 0; w < workers; w += 1) hours += R.grWorkerHours(d, `W${w}`, ix) + R.grOpenAssignments(d, `W${w}`, ix).length;
  for (let n = 0; n < 100; n += 1) for (const code of ["GR-04", "GR-05", "GR-06"]) R.grStepRemaining(d, `J${n}`, code, ix);
  const took = performance.now() - started;
  assert.ok(open >= 0 && hours > 0);
  assert.ok(took < 1500, `index and queries took ${Math.round(took)} ms`);
  // ผลลัพธ์ตรงกับการนับทีละแถว (ดัชนีเริ่มใหม่ต่อแถว) บนตัวอย่างย่อย
  const small = { ...d, grAssignments: assignments.slice(0, 5), grRecords: records.filter((entry) => ["J0", "J1", "J2", "J3", "J4"].includes(entry.jobId)) };
  const sixx = R.grAssignmentIndex(small);
  for (const a of small.grAssignments) assert.equal(R.grAssignmentDone(small, a), sixx.doneOf(a));
});

// ---------- มอบหมายเสร็จสิ้น (เจ้าของสั่ง 2026-12-22) ----------
// งาน GR ที่ยังไม่เคยมอบ พร้อมขั้นสายหลักครบ 9 ขั้น
const untouched = () => {
  const d = fresh();
  const job = d.jobs.find((entry) => entry.dept === "GR" && !["done", "hold"].includes(entry.status) && !R.grActiveRecords(d, entry.id).length && !(entry.qtyDone > 0) && ["released", "in_progress"].includes(d.orders.find((order) => order.id === entry.orderId)?.status) && !d.grAssignments.some((row) => row.jobId === entry.id));
  A.setGrJobSteps(d, { jobId: job.id, steps: R.grDefaultSteps(d, job) }, ctx("head"));
  return { d, job, qty: R.grPlanOf(d, job.id).steps[0].qtyTarget };
};
const assign = (d, job, stepCode, qty) => A.assignGrWork(d, { jobId: job.id, stepCode, perHour: 50, workers: [{ workerId: "B05", qty }] }, ctx("head"));
const dropOf = (d, job) => R.grFinishPlan(d, job).drop.map((step) => step.code);

test("finish assigning: steps never assigned leave the job, a step assigned in part keeps its target and shows what is missing", () => {
  const { d, job, qty } = untouched();
  assert.equal(R.grPlanOf(d, job.id).steps.length, 9);
  rejects(() => A.setGrJobSteps(d, { jobId: job.id, drop: [] }, ctx("head")), /ยังไม่ได้มอบหมายขั้นใดเลย/);
  assign(d, job, "GR-04", qty);
  assign(d, job, "GR-06", qty - 10);
  const plan = R.grFinishPlan(d, job);
  assert.deepEqual(plan.keep.map((step) => step.code), ["GR-04", "GR-06"]);
  assert.equal(plan.drop.length, 7);
  assert.deepEqual(plan.short, [{ code: "GR-06", left: 10 }]);
  assert.equal(plan.completes, false);
  const drop = dropOf(d, job);
  rejects(() => A.setGrJobSteps(d, { jobId: job.id, drop }, ctx("gr")), /หัวหน้าแผนก GR/);
  for (const dept of ["PT", "PK"]) rejects(() => A.setGrJobSteps(d, { jobId: job.id, drop }, { ...ctx("head"), user: { ...ctx("head").user, id: `${dept}-HEAD`, dept } }), /ไม่ใช่งานของแผนก/);
  assert.equal(R.grPlanOf(d, job.id).steps.length, 9);
  const out = A.setGrJobSteps(d, { jobId: job.id, drop }, ctx("head"));
  assert.equal(out.section, "grPlans");
  assert.deepEqual(out.request, [{ jobId: job.id, steps: [{ code: "GR-04", qtyTarget: qty }, { code: "GR-06", qtyTarget: qty }] }], "the server gets a plain step plan");
  assert.equal(d.audit[0].action, "มอบหมายเสร็จสิ้น (GR)");
  assert.equal(R.grStepRemaining(d, job.id, "GR-06"), 10, "the missing pieces can still be assigned");
  A.assignGrWork(d, { jobId: job.id, stepCode: "GR-06", perHour: 50, workers: [{ workerId: "GR-DEMO-2", qty: 10 }] }, ctx("head"));
  assert.equal(R.grStepRemaining(d, job.id, "GR-06"), 0);
  rejects(() => A.setGrJobSteps(d, { jobId: job.id, drop: [] }, ctx("head")), /ไม่มีขั้นที่ต้องเอาออก/);
});

test("finish assigning: the job can now close on the last step really done", () => {
  const { d, job, qty } = untouched();
  assign(d, job, "GR-06", qty);
  A.addGrRecord(d, { jobId: job.id, stepCode: "GR-06", workerId: "B05", hours: 2, good: qty }, ctx("head"));
  assert.notEqual(job.status, "done", "GR-09 is still the last step");
  assert.equal(R.grFinishPlan(d, job).completes, true, "the dialog warns that confirming finishes the job");
  A.setGrJobSteps(d, { jobId: job.id, drop: dropOf(d, job) }, ctx("head"));
  assert.equal(job.status, "done");
  assert.equal(job.qtyDone, qty);
});

test("finish assigning: a list that changed since the dialog opened, a cancelled assignment and a job on hold", () => {
  const { d, job, qty } = untouched();
  assign(d, job, "GR-04", qty);
  const old = dropOf(d, job);
  assign(d, job, "GR-06", qty);
  rejects(() => A.setGrJobSteps(d, { jobId: job.id, drop: old }, ctx("head")), /ตรวจขั้นที่จะเอาออกแล้วกดใหม่/);
  assert.equal(R.grPlanOf(d, job.id).steps.length, 9, "nothing is removed");
  const row = d.grAssignments.find((entry) => entry.jobId === job.id && entry.stepCode === "GR-06");
  A.cancelGrAssignment(d, { assignmentId: row.id, reason: "มอบผิดขั้น" }, ctx("head"));
  assert.deepEqual(dropOf(d, job), old, "a cancelled assignment does not count as assigned");
  job.status = "hold";
  rejects(() => A.setGrJobSteps(d, { jobId: job.id, drop: old }, ctx("head")), /พักอยู่/);
});

test("step plan: a step that is assigned cannot be taken out until the assignment is cancelled", () => {
  const { d, job, qty } = untouched();
  assign(d, job, "GR-04", qty);
  assign(d, job, "GR-06", qty);
  const only = { jobId: job.id, steps: [{ code: "GR-04", qtyTarget: qty }] };
  rejects(() => A.setGrJobSteps(d, only, ctx("head")), /มอบหมายไปแล้ว เอาออกจากงานไม่ได้/);
  A.cancelGrAssignment(d, { assignmentId: d.grAssignments.find((entry) => entry.jobId === job.id && entry.stepCode === "GR-06").id, reason: "มอบผิดขั้น" }, ctx("head"));
  A.setGrJobSteps(d, only, ctx("head"));
  assert.deepEqual(R.grPlanOf(d, job.id).steps.map((step) => step.code), ["GR-04"]);
});

test("finish assigning: planning may confirm too, and an early step still short is named before the job closes", () => {
  const { d, job, qty } = untouched();
  assign(d, job, "GR-04", qty - 10);
  assign(d, job, "GR-06", qty);
  A.addGrRecord(d, { jobId: job.id, stepCode: "GR-06", workerId: "B05", hours: 2, good: qty }, ctx("head"));
  const plan = R.grFinishPlan(d, job);
  assert.equal(plan.completes, true);
  assert.deepEqual(plan.short, [{ code: "GR-04", left: 10 }]);
  A.setGrJobSteps(d, { jobId: job.id, drop: dropOf(d, job) }, ctx("planner"));
  assert.equal(job.status, "done");
});

test("step plan: a closed assignment does not lock the step once its result is cancelled", () => {
  const { d, job, qty } = untouched();
  assign(d, job, "GR-04", qty);
  assign(d, job, "GR-06", 5);
  const row = d.grAssignments.find((entry) => entry.jobId === job.id && entry.stepCode === "GR-06");
  const only = { jobId: job.id, steps: [{ code: "GR-04", qtyTarget: qty }] };
  const record = A.addGrRecord(d, { jobId: job.id, stepCode: "GR-06", workerId: "B05", hours: 1, good: 5 }, ctx("head"));
  A.closeGrAssignment(d, { id: row.id }, ctx("head"));
  assert.equal(row.status, "closed");
  rejects(() => A.setGrJobSteps(d, only, ctx("head")), /มีผลบันทึกแล้ว/);
  A.voidGrRecord(d, { recordId: record.id, reason: "มอบผิดขั้น" }, ctx("head"));
  A.setGrJobSteps(d, only, ctx("head"));
  assert.deepEqual(R.grPlanOf(d, job.id).steps.map((step) => step.code), ["GR-04"]);
});

// ---------- รูปแบบเวลาและ OT (เจ้าของสั่ง 2026-12-23 · 20270306010000_bom_work_overtime.sql · pgTAP คู่กัน: bom_work_overtime.test.sql) ----------
const T = (text) => Date.parse(`${text}+07:00`);
test("clock text: days, hours, minutes and seconds are always shown, one day = 8 working hours", () => {
  assert.equal(R.grClock(5905), "0 วัน 1 ชม. 38 นาที 25 วินาที");
  assert.equal(R.grClock(0), "0 วัน 0 ชม. 0 นาที 0 วินาที");
  assert.equal(R.grClock(9 * 3600 + 38 * 60), "1 วัน 1 ชม. 38 นาที 0 วินาที");
});

test("clock rules: lunch out, stop at 17:00, OT after 17:00 to midnight, Sunday daytime is ordinary", () => {
  const span = (since, to, runOt = false, from) => { const out = R.grWorkSpan({ runSince: T(since), runOt }, T(to), from && T(from)); return [out.normal, out.ot]; };
  assert.deepEqual(span("2026-12-23T09:26:00", "2026-12-23T11:04:25"), [5905, 0]);
  assert.deepEqual(span("2026-12-23T11:00:00", "2026-12-23T14:00:00"), [7200, 0]);
  assert.deepEqual(span("2026-12-23T12:10:00", "2026-12-23T12:50:00"), [0, 0]);
  assert.deepEqual(span("2026-12-23T16:00:00", "2026-12-24T08:00:00"), [3600, 0]);
  assert.deepEqual(span("2026-12-23T16:00:00", "2026-12-23T18:30:00", true), [3600, 5400]);
  assert.deepEqual(span("2026-12-23T17:05:00", "2026-12-24T08:00:00", true), [0, 24900]);
  assert.deepEqual(span("2026-12-27T08:00:00", "2026-12-27T17:00:00"), [28800, 0]);
  assert.deepEqual(span("2026-12-23T16:00:00", "2026-12-23T18:30:00", true, "2026-12-23T17:30:00"), [0, 3600]);
  assert.deepEqual(span("2026-12-23T08:00:00", "2026-12-24T08:00:00", false, "2026-12-23T19:00:00"), [0, 0]);
});

test("actions: OT — switched on before 17:00 or by starting after it; the head confirms before or after; the worker cannot", () => {
  const d = fresh();
  const hl = jobOf(d);
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-01", perHour: 12.5, workers: [{ workerId: "B05", qty: 100 }] }, ctx("head"));
  const row = d.grAssignments.find((entry) => entry.id === out.id);
  const at = (who, time) => ctx(who, { now: T(`${TODAY}T${time}:00`) });
  A.startGrWork(d, { id: row.id }, at("gr", "16:00"));
  rejects(() => A.startGrOt(d, { id: row.id }, at("gr", "17:20")), /หลัง 17:00 นับเป็น OT/);
  A.startGrWork(d, { id: row.id }, at("gr", "18:00"));
  assert.deepEqual([row.workedSec, row.runOt], [3600, true], "stopped at 17:00, then a new OT period");
  assert.equal(R.grOtDays(row, at("gr", "18:30").now)[0].sec, 1800, "the running OT is visible at once");
  A.pauseGrWork(d, { id: row.id }, at("gr", "19:00"));
  assert.deepEqual([row.workedSec, row.otDays.map((day) => [day.date, day.sec, day.confirmedAt])], [7200, [[TODAY, 3600, null]]]);
  const body = { rows: [{ id: row.id, workDate: TODAY }] };
  rejects(() => A.confirmGrOt(d, body, at("gr", "19:00")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  rejects(() => A.confirmGrOt(d, { rows: [{ id: row.id, workDate: "2020-01-01" }] }, at("head", "19:00")), /ไม่มี OT/);
  assert.deepEqual(A.confirmGrOt(d, body, at("head", "19:00")).request, body.rows);
  assert.deepEqual([row.otDays[0].sec, row.otDays[0].confirmedBy], [3600, USERS.head.name]);
  // ก่อนทำ: ยืนยันไว้แล้วคงอยู่เมื่อ OT เกิดขึ้นจริง
  const next = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-02", perHour: 10, workers: [{ workerId: "B05", qty: 50 }] }, ctx("head"));
  const early = d.grAssignments.find((entry) => entry.id === next.id);
  A.confirmGrOt(d, { rows: [{ id: early.id, workDate: TODAY }] }, at("planner", "15:00"));
  A.startGrWork(d, { id: early.id }, at("gr", "16:30"));
  A.startGrOt(d, { id: early.id }, at("gr", "16:40"));
  A.pauseGrWork(d, { id: early.id }, at("gr", "17:45"));
  assert.deepEqual([early.workedSec, early.otDays[0].sec, early.otDays[0].confirmedBy], [4500, 2700, USERS.planner.name]);
});

test("actions: OT once switched on holds for the whole day across a pause or another job; a head's own OT takes the factory manager", () => {
  const d = fresh();
  const hl = jobOf(d);
  const make = (stepCode) => { const out = A.assignGrWork(d, { jobId: hl.id, stepCode, perHour: 10, workers: [{ workerId: "B05", qty: 50 }] }, ctx("head")); return d.grAssignments.find((entry) => entry.id === out.id); };
  const [one, two] = [make("GR-01"), make("GR-02")];
  const at = (who, time, day = TODAY) => ctx(who, { now: T(`${day}T${time}:00`) });
  A.startGrWork(d, { id: one.id }, at("gr", "16:00"));
  A.startGrOt(d, { id: one.id }, at("gr", "16:10"));
  A.startGrWork(d, { id: two.id }, at("gr", "16:30"));
  assert.deepEqual([one.runOt, two.runOt], [false, true]);
  A.pauseGrWork(d, { id: two.id }, at("gr", "16:40"));
  A.startGrWork(d, { id: two.id }, at("gr", "16:50"));
  A.pauseGrWork(d, { id: two.id }, at("gr", "19:00"));
  assert.deepEqual([two.workedSec, two.otDays[0].sec], [8400, 7200]);
  const next = R.grDay(T(`${TODAY}T12:00:00`), 1);
  A.startGrWork(d, { id: two.id }, at("gr", "00:10", next));
  assert.equal(two.runOt, false, "only that day; after midnight is ordinary time");
  A.pauseGrWork(d, { id: two.id }, at("gr", "00:20", next));
  // OT ของหัวหน้าแผนก
  two.workerHead = true;
  const fm = { id: "FM-1", role: "manager", dept: "FM", roleCode: "factory_manager", name: "ผู้จัดการโรงงานทดสอบ" };
  const body = { rows: [{ id: two.id, workDate: TODAY }] };
  for (const who of ["head", "planner"]) rejects(() => A.confirmGrOt(d, body, at(who, "20:00")), /ผู้จัดการโรงงานเท่านั้น/);
  A.confirmGrOt(d, body, { ...at("head", "20:00"), user: fm });
  assert.equal(two.otDays[0].confirmedBy, fm.name);
});
