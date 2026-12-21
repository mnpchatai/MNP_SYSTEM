import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// มอบหมายงาน GR (20270302010000_bom_gr_assignments.sql): กฎกลางใน modules/bom-rules.js (grSplit, gr*Assignment*, grStaffAssigned, grStepRemaining)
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

// ---------- แบ่งยอด ----------
test("split: hours × target at 100%, shared by hours, never over what is left, rounding sums exactly", () => {
  // มีเป้า: ยอดรวม = Σ ชั่วโมง × เป้า · แบ่งตามสัดส่วนชั่วโมง
  const even = R.grSplit([{ hours: 4 }, { hours: 4 }], 12, 1000);
  assert.deepEqual([even.mode, even.qtys, even.total, even.capped, even.error], ["target", [48, 48], 96, false, ""]);
  const uneven = R.grSplit([{ hours: 3 }, { hours: 5 }], 10, 1000);
  assert.deepEqual([uneven.qtys, uneven.total], [[30, 50], 80]);
  // เพดาน = ยอดที่ยังไม่ได้มอบ: แบ่งตามชั่วโมง ผลรวมเท่ายอดที่เหลือพอดี
  const capped = R.grSplit([{ hours: 3 }, { hours: 5 }], 10, 40);
  assert.deepEqual([capped.qtys, capped.total, capped.capped, capped.remaining], [[15, 25], 40, true, 40]);
  // ปัดเศษ: ปัดลงก่อน เศษที่เหลือให้คนที่เศษมากสุด (เท่ากัน = คนแรก) ผลรวมเท่ายอดรวมเสมอ
  const thirds = R.grSplit([{ hours: 1 }, { hours: 1 }, { hours: 1 }], 10, 10);
  assert.deepEqual([thirds.qtys, thirds.total], [[4, 3, 3], 10]);
  for (const remaining of [7, 11, 29, 31, 97]) {
    for (const hours of [[1, 2, 4], [0.5, 0.75, 8], [8, 8, 8, 8, 1]]) {
      const out = R.grSplit(hours.map((value) => ({ hours: value })), 7.3, remaining);
      assert.equal(out.qtys.reduce((sum, qty) => sum + qty, 0), out.total, `sum ${hours} / ${remaining}`);
      assert.ok(out.total <= remaining, `cap ${hours} / ${remaining}`);
      assert.ok(out.qtys.every((qty) => Number.isInteger(qty)), "whole pieces");
    }
  }
  // ผิดปกติ
  assert.equal(R.grSplit([{ hours: 1 }, { hours: 1 }, { hours: 1 }], 10, 2).error, "too_small", "fewer pieces than people");
  assert.equal(R.grSplit([{ hours: 1 }], 10, 0).error, "none_left");
  assert.equal(R.grSplit([{ hours: 0 }], 10, 5).error, "no_hours");
  assert.equal(R.grSplit([], 10, 5).error, "no_hours");
});

test("split: a step without a target takes each person's own quantity, whole pieces, within what is left", () => {
  const ok = R.grSplit([{ hours: 4, qty: "30" }, { hours: 4, qty: 20 }], null, 60);
  assert.deepEqual([ok.mode, ok.qtys, ok.total, ok.error], ["manual", [30, 20], 50, ""]);
  assert.equal(R.grSplit([{ hours: 4, qty: "" }], null, 60).error, "bad_qty");
  assert.equal(R.grSplit([{ hours: 4, qty: 2.5 }], null, 60).error, "bad_qty");
  assert.equal(R.grSplit([{ hours: 4, qty: 0 }], null, 60).error, "bad_qty");
  assert.equal(R.grSplit([{ hours: 4, qty: 40 }, { hours: 4, qty: 30 }], null, 60).error, "exceeds");
  assert.equal(R.grSplit([{ hours: 4, qty: 5 }], 0, 60).mode, "manual", "a zero target counts as none");
});

// ---------- ยอดค้างและยกไปวันถัดไป ----------
const row = (extra = {}) => ({ id: "a1", jobId: "J1", stepCode: "GR-04", workerId: "W1", assignedDate: "2026-11-22", hours: 8, qty: 100, status: "open", ...extra });
const rec = (extra = {}) => ({ id: "r", jobId: "J1", stepCode: "GR-04", workerId: "W1", workDate: "2026-11-22", good: 30, reject: 0, status: "active", ...extra });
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

test("actions: GR staff record only a job × step assigned to them; the head and the planner record for anyone; over-reporting is allowed", () => {
  const d = fresh();
  const hl = jobOf(d);
  const base = { jobId: hl.id, hours: 2, good: 5 };
  // ข้อมูลสาธิต: B05 ได้รับมอบ GR-09 (ยกมาจากวันก่อน) และ GR-05 · ไม่ได้รับมอบ GR-04
  rejects(() => A.addGrRecord(d, { ...base, stepCode: "GR-04" }, ctx("gr")), /ยังไม่ได้มอบหมายให้คุณ/);
  assert.ok(A.addGrRecord(d, { ...base, stepCode: "GR-09" }, ctx("gr")).id, "the carried assignment still allows today's record");
  A.addGrRecord(d, { ...base, stepCode: "GR-04", workerId: "B05", good: 1 }, ctx("head"));
  A.addGrRecord(d, { ...base, stepCode: "GR-06", workerId: "B05", good: 1 }, ctx("planner"));
  // มอบแล้วบันทึกได้ · เกินยอดที่มอบได้ (ทำเร็วกว่าเป้า) และงานนั้นปิด
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-04", workers: [{ workerId: "B05", hours: 1, qty: undefined }] }, ctx("head"));
  const assigned = d.grAssignments.find((entry) => entry.id === out.id);
  assert.ok(assigned.qty >= 1);
  A.addGrRecord(d, { ...base, stepCode: "GR-04", good: assigned.qty + 7 }, ctx("gr"));
  assert.equal(R.grAssignmentOpen(d, assigned), false, "reported more than assigned closes it");
  rejects(() => A.addGrRecord(d, { ...base, stepCode: "GR-04" }, ctx("gr")), /ยังไม่ได้มอบหมายให้คุณ \(หรือคุณรายงานครบยอด/);
  // PT / BG / PK ไม่เปลี่ยน (กติกานี้ใช้เฉพาะงาน GR): ครอบคลุมใน bom-dept-steps.test.mjs
  assert.equal(A.helpers.canGrAssign(USERS.pt), false);
});

test("actions: assign — head or planner only, GR job and step in the plan, several workers at once, cap on what is left, overtime allowed, no duplicates", () => {
  const d = fresh();
  const hl = jobOf(d);
  // ตั้งเป้า GR-06 = 10 ชิ้น/ชม. (ข้อมูลสาธิตไม่มีเป้าขั้นนี้)
  const config = R.grConfig(d);
  A.saveGrConfig(d, { steps: config.steps, reasons: config.reasons, targets: [...config.targets, { itemCode: HL, stepCode: "GR-06", perHour: 10 }] }, ctx("head"));
  const left = R.grStepRemaining(d, hl.id, "GR-06");
  assert.ok(left > 4 && left < 40, "the demo leaves some of GR-06 to assign, less than the two workers could do");
  const body = { jobId: hl.id, stepCode: "GR-06", workers: [{ workerId: "B05", hours: 2 }, { workerId: "GR-DEMO-2", hours: 2 }] };
  rejects(() => A.assignGrWork(d, body, ctx("gr")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  rejects(() => A.assignGrWork(d, body, ctx("pt")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  rejects(() => A.assignGrWork(d, body, ctx("ptHead")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  rejects(() => A.assignGrWork(d, { ...body, stepCode: "GR-99" }, ctx("head")), /ไม่อยู่ในขั้นตอนของงานนี้/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [] }, ctx("head")), /อย่างน้อย 1 คน/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "NOPE", hours: 1 }] }, ctx("head")), /พนักงานของแผนก GR/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", hours: 1 }, { workerId: "B05", hours: 1 }] }, ctx("head")), /ซ้ำ/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", hours: 0 }] }, ctx("head")), /มากกว่า 0/);
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", hours: 25 }] }, ctx("head")), /ไม่เกิน 24/);
  rejects(() => A.assignGrWork(d, { ...body, jobId: jobOf(d, "PT-00320")?.id ?? "NOPE" }, ctx("head")), /./);
  const out = A.assignGrWork(d, body, ctx("head"));
  assert.equal(out.section, "grAssignments");
  assert.equal(out.request.length, 2, "one call, one row per worker");
  const rows = out.request.map((entry) => d.grAssignments.find((stored) => stored.id === entry.id));
  assert.ok(rows.every((entry) => entry.assignedDate === TODAY && entry.status === "open"), "dated today by the system");
  assert.equal(R.grTarget(R.grConfig(d), HL, "GR-06"), 10);
  assert.equal(rows[0].qty + rows[1].qty, left, "4 h × 10 = 40 is more than is left, so it is capped at what is left");
  assert.ok(Math.abs(rows[0].qty - rows[1].qty) <= 1, "equal hours share equally");
  assert.equal(R.grStepRemaining(d, hl.id, "GR-06"), 0, "nothing is left to assign");
  // เกิน 8 ชม. ได้ (OT) · คนที่มีงานขั้นนี้ค้างอยู่ มอบซ้ำไม่ได้
  rejects(() => A.assignGrWork(d, { ...body, workers: [{ workerId: "B05", hours: 1 }] }, ctx("planner")), /ยังไม่ครบยอดอยู่แล้ว/);
  const ot = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-04", workers: [{ workerId: "B05", hours: 12 }] }, ctx("planner"));
  assert.equal(ot.request[0].hours, 12);
  assert.ok(R.grWorkerHours(d, "B05") > R.GR_DAY_HOURS, "over 8 h a day is allowed (overtime)");
});

test("actions: assign without a target needs each person's quantity; the total never passes what is left", () => {
  const d = fresh();
  const hl = jobOf(d);
  const noTarget = "GR-05";
  assert.equal(R.grTarget(R.grConfig(d), HL, noTarget), null, "the demo has no target for GR-05");
  const left = R.grStepRemaining(d, hl.id, noTarget);
  const cancelAll = () => d.grAssignments.filter((entry) => entry.stepCode === noTarget).forEach((entry) => { entry.status = "cancelled"; entry.cancelReason = "ทดสอบ"; });
  cancelAll();
  const free = R.grStepRemaining(d, hl.id, noTarget);
  assert.ok(free >= left);
  rejects(() => A.assignGrWork(d, { jobId: hl.id, stepCode: noTarget, workers: [{ workerId: "B05", hours: 2 }] }, ctx("head")), /จำนวนชิ้นของแต่ละคน/);
  rejects(() => A.assignGrWork(d, { jobId: hl.id, stepCode: noTarget, workers: [{ workerId: "B05", hours: 2, qty: free + 1 }] }, ctx("head")), /เกินที่ยังไม่ได้มอบ/);
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: noTarget, workers: [{ workerId: "B05", hours: 2, qty: "3" }, { workerId: "GR-DEMO-2", hours: 2, qty: 2 }] }, ctx("head"));
  assert.deepEqual(out.request.map((entry) => entry.qty), [3, 2]);
});

test("actions: cancel — head or planner, only while the worker has no record since the day, a reason every time", () => {
  const d = fresh();
  const hl = jobOf(d);
  const out = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-04", workers: [{ workerId: "GR-DEMO-2", hours: 1 }] }, ctx("head"));
  const id = out.id;
  rejects(() => A.cancelGrAssignment(d, { assignmentId: id, reason: "มอบผิดคน" }, ctx("gr")), /หัวหน้าแผนก GR หรือฝ่ายวางแผน/);
  rejects(() => A.cancelGrAssignment(d, { assignmentId: id }, ctx("head")), /เหตุผล/);
  rejects(() => A.cancelGrAssignment(d, { assignmentId: "NOPE", reason: "มอบผิดคน" }, ctx("head")), /ไม่พบการมอบหมาย/);
  // ผู้ทำเริ่มรายงานแล้ว = ยกเลิกไม่ได้ (งานที่ยกมาจากวันก่อนที่มีผลแล้วก็เช่นกัน)
  A.addGrRecord(d, { jobId: hl.id, stepCode: "GR-04", workerId: "GR-DEMO-2", hours: 1, good: 1 }, ctx("head"));
  rejects(() => A.cancelGrAssignment(d, { assignmentId: id, reason: "มอบผิดคน" }, ctx("head")), /เริ่มบันทึกผลของงานนี้แล้ว/);
  const carried = d.grAssignments.find((entry) => entry.stepCode === "GR-09" && entry.workerId === "B05");
  rejects(() => A.cancelGrAssignment(d, { assignmentId: carried.id, reason: "ไม่ทำแล้ว" }, ctx("planner")), /เริ่มบันทึกผลของงานนี้แล้ว/);
  const fresh2 = A.assignGrWork(d, { jobId: hl.id, stepCode: "GR-06", workers: [{ workerId: "GR-DEMO-2", hours: 1, qty: 2 }] }, ctx("planner"));
  const done = A.cancelGrAssignment(d, { assignmentId: fresh2.id, reason: "มอบผิดคน" }, ctx("head"));
  assert.equal(done.section, "grAssignments");
  assert.equal(d.grAssignments.find((entry) => entry.id === fresh2.id).status, "cancelled");
  rejects(() => A.cancelGrAssignment(d, { assignmentId: fresh2.id, reason: "ซ้ำ" }, ctx("head")), /ยกเลิกแล้ว/);
  assert.equal(R.grStaffAssigned(d, "GR-DEMO-2", hl.id, "GR-06", TODAY), false, "a cancelled assignment no longer allows records");
});
