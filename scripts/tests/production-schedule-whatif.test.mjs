import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// แผนผลิตเฟส 4 M2 (modules/production-schedule.js): ลองจัดแผน (whatIf / applyTrials / trialOrder) และแถวของรายงาน · แผนตั้งต้น
const require = createRequire(import.meta.url);
const P = require("../../modules/production-schedule.js");
const R = require("../../modules/bom-rules.js");

// เวลากรุงเทพ · 2026-11-23 = จันทร์
const at = (local) => Date.parse(`${local}+07:00`);
const MON_8 = at("2026-11-23T08:00:00");
const DAY = 24 * 3600000;

const ITEMS = [
  { code: "SEX", name: "ชิ้นยาง", kind: "SE", ownerDept: "GR", uom: "pcs" },
  { code: "PTX", name: "ชิ้นพลาสติก", kind: "PT", ownerDept: "PT", uom: "pcs" },
  { code: "PBOX", name: "กล่อง", kind: "PURCHASED", ownerDept: "ST", uom: "pcs" },
  { code: "FGW", name: "สินค้า", kind: "FG", ownerDept: "PK", uom: "set" },
];
const BOMS = [{ id: "B1", itemCode: "FGW", status: "approved", revision: 1, lines: [{ childCode: "SEX", qty: 2, scrapPct: 0 }, { childCode: "PTX", qty: 1 }, { childCode: "PBOX", qty: 1 }] }];
// GR: 30 ชิ้น/ชม. (60 ชิ้น = 2 ชม.) · PT: 20 ชิ้น/ชม. · PK: 10 ชุด/ชม.
const CONFIG = [
  { dept: "GR", steps: [{ code: "GR-04", name: "ตัดยาง", seq: 1 }], targets: [{ itemCode: "SEX", stepCode: "GR-04", perHour: 30, people: 1 }] },
  { dept: "PT", steps: [{ code: "PT-01", name: "ขึ้นรูป", seq: 1 }], targets: [{ itemCode: "PTX", stepCode: "PT-01", perHour: 20, people: 1 }] },
  { dept: "PK", steps: [{ code: "PK-01", name: "ประกอบ", seq: 1 }], targets: [{ itemCode: "FGW", stepCode: "PK-01", perHour: 10, people: 1 }] },
];
const order = (id, whDue, over = {}) => ({ id, customer: `ลูกค้า ${id}`, status: "released", whDue, orderedAt: at("2026-11-01T09:00:00"), ...over });
const job = (id, orderId, dept, itemCode, qtyPlanned, over = {}) => ({
  id, orderId, dept, itemCode, name: itemCode, kind: "", uom: "pcs", qtyPlanned, qtyDone: 0, qtyReject: 0, dueAt: null, status: "queued", createdAt: 1, reports: [], ...over,
});
// สามใบ งาน GR ละ 8 ชม. (240 ชิ้น) · ใบ A ส่งเร็วสุด
const base = (over = {}) => ({
  now: MON_8, holidays: [], grConfig: CONFIG, grPlans: [], grRecords: [], grHandovers: [], items: ITEMS, boms: BOMS, compounds: [], recipes: [], standards: [],
  orders: [order("A", at("2026-11-26T00:00:00")), order("B", at("2026-12-10T00:00:00")), order("C", at("2026-12-20T00:00:00"))],
  jobs: [job("GA", "A", "GR", "SEX", 240), job("GB", "B", "GR", "SEX", 240), job("GC", "C", "GR", "SEX", 240)],
  ...over,
});
const stage = (result, id) => result.stages.find((row) => row.id === id);

test("whatIf days (20270221010000): set N working days on a waiting job, clear it again, refuse bad values and jobs outside the queue", () => {
  const out = P.whatIf(base(), [{ kind: "days", dept: "GR", jobId: "GA", days: 3 }]);
  assert.deepEqual(out.problems, []);
  assert.deepEqual([stage(out.after, "GA").hours, stage(out.after, "GA").source, stage(out.after, "GA").manualDays], [24, "manual", 3]);
  assert.ok(stage(out.after, "GB").plannedStart >= stage(out.after, "GA").plannedFinish);
  assert.ok(stage(out.after, "GB").plannedStart > stage(out.before, "GB").plannedStart, "the next job waits for the longer one");
  assert.ok(out.impact.length > 0);
  // ล้าง (null) = กลับไปเวลาที่คำนวณ
  const set = base({ plan: { plans: [{ jobId: "GA", dept: "GR", rank: null, startNotBefore: null, urgent: false, locked: false, manualDays: 3 }] } });
  const cleared = P.whatIf(set, [{ kind: "days", dept: "GR", jobId: "GA", days: null }]);
  assert.equal(stage(cleared.before, "GA").source, "manual");
  assert.deepEqual([stage(cleared.after, "GA").source, stage(cleared.after, "GA").manualDays, stage(cleared.after, "GA").hours], ["standard", null, 8]);
  // ค่าผิด / งานที่ไม่รอทำ
  const bad = P.whatIf(base(), [{ kind: "days", dept: "GR", jobId: "GA", days: 0 }, { kind: "days", dept: "GR", jobId: "GA", days: 121 }, { kind: "days", dept: "GR", jobId: "GA", days: "3" },
    { kind: "days", dept: "PT", jobId: "GA", days: 2 }, { kind: "days", dept: "GR", jobId: "ZZ", days: 2 }]);
  assert.deepEqual(bad.problems, [{ index: 0, code: "invalid" }, { index: 1, code: "invalid" }, { index: 2, code: "invalid" }, { index: 3, code: "not-waiting" }, { index: 4, code: "not-waiting" }]);
  assert.equal(stage(bad.after, "GA").source, "standard");
});

test("whatIf with no trial edits = today's plan (the queues put into the input change nothing)", () => {
  const input = base();
  const out = P.whatIf(input, []);
  for (const row of out.before.stages) {
    const twin = stage(out.after, row.id);
    assert.equal(twin.plannedStart, row.plannedStart, row.id);
    assert.equal(twin.plannedFinish, row.plannedFinish, row.id);
  }
  assert.deepEqual(out.impact, []);
  assert.deepEqual(out.after.queues.GR, ["GA", "GB", "GC"]);
  assert.deepEqual(out.trialOrders, []);
  assert.deepEqual(out.problems, []);
  assert.equal(input.plan, undefined, "the input is never changed");
});

test("move / urgent / start-not-before stack in order and the impact lists the orders that finish later", () => {
  const input = base();
  const before = P.buildSchedule(input);
  const moved = P.whatIf(input, [{ kind: "move", dept: "GR", jobId: "GC", to: 0 }], { base: before });
  assert.deepEqual(moved.after.queues.GR, ["GC", "GA", "GB"]);
  assert.ok(stage(moved.after, "GA").plannedStart > stage(before, "GA").plannedStart, "A starts later");
  assert.deepEqual(moved.impact.map((row) => row.orderId).sort(), ["A", "B"], "A and B finish later, C earlier (not listed)");
  assert.ok(moved.impact.find((row) => row.orderId === "A").becomesLate || moved.impact.find((row) => row.orderId === "A").daysLater > 0);

  // งานด่วน: ขึ้นหน้าคิว (คงลำดับเดิมของงานอื่น) · ย้ายงานปกติขึ้นไปก่อนงานด่วนไม่ได้ (ถูกบีบไว้ท้ายกลุ่มงานด่วน)
  const urgent = P.whatIf(input, [{ kind: "urgent", dept: "GR", jobId: "GB", value: true }, { kind: "move", dept: "GR", jobId: "GC", to: 0 }], { base: before });
  assert.deepEqual(urgent.after.queues.GR, ["GB", "GC", "GA"]);
  assert.equal(urgent.input.plan.plans.find((row) => row.jobId === "GB").urgent, true);

  // เริ่มได้ไม่ก่อน: 08:00 ของวันนั้น
  const dated = P.whatIf(input, [{ kind: "date", dept: "GR", jobId: "GA", value: "2026-11-30" }], { base: before });
  assert.ok(stage(dated.after, "GA").plannedStart >= at("2026-11-30T08:00:00"));
  assert.ok(dated.impact.some((row) => row.orderId === "A"));
});

test("machine group and overtime: a second group runs in parallel; overtime on a day makes the group finish earlier", () => {
  const capacity = { groups: [{ id: "g1", dept: "GR", name: "เจียร์ 1", units: 1, active: true, sort: 1 }, { id: "g2", dept: "GR", name: "เจียร์ 2", units: 1, active: true, sort: 2 }], items: [{ dept: "GR", itemCode: "SEX", groupId: "g1" }], overtime: [] };
  const input = base({ capacity });
  const before = P.buildSchedule(input);
  const grouped = P.whatIf(input, [{ kind: "group", dept: "GR", jobId: "GC", value: "g2" }], { base: before });
  assert.equal(stage(grouped.after, "GC").laneId, "g2");
  assert.equal(stage(grouped.after, "GC").plannedStart, stage(before, "GA").plannedStart, "C starts at once on the second group");
  assert.deepEqual(grouped.impact, [], "nobody finishes later");

  const ot = P.whatIf(input, [{ kind: "overtime", groupId: "g1", date: "2026-11-23", hours: 4 }], { base: before });
  assert.ok(stage(ot.after, "GC").plannedFinish < stage(before, "GC").plannedFinish, "4 h overtime on Monday pulls the last job in");
  assert.deepEqual(ot.input.capacity.overtime, [{ groupId: "g1", date: "2026-11-23", hours: 4, reason: "" }]);
  assert.deepEqual(input.capacity.overtime, [], "the page's capacity is not changed");
  const removed = P.whatIf({ ...input, capacity: { ...capacity, overtime: [{ groupId: "g1", date: "2026-11-23", hours: 2, reason: "จริง" }] } }, [{ kind: "overtime", groupId: "g1", date: "2026-11-23", hours: 0 }]);
  assert.deepEqual(removed.input.capacity.overtime, [], "0 hours removes the overtime of that day");
  assert.deepEqual(P.whatIf(base(), [{ kind: "overtime", groupId: "g1", date: "2026-11-23", hours: 2 }]).problems, [{ index: 0, code: "no-capacity" }]);
});

test("a made-up order gets its jobs like a release (BOM explosion, PK for the FG, ST for bought parts) and joins each queue by its warehouse due", () => {
  const made = P.trialOrder({ id: "ใบสมมติ 1", itemCode: "FGW", qty: 10, whDue: "2026-11-25", now: MON_8 }, { items: ITEMS, boms: BOMS }, R);
  assert.equal(made.problem, "");
  assert.equal(made.order.trial, true);
  assert.equal(made.order.status, "released");
  assert.deepEqual(made.jobs.map((row) => [row.dept, row.itemCode, row.qtyPlanned]).sort(), [["GR", "SEX", 20], ["PK", "FGW", 10], ["PT", "PTX", 10], ["ST", "PBOX", 10]]);
  assert.ok(made.jobs.every((row) => row.trial === true && row.status === "queued" && row.orderId === "ใบสมมติ 1"));
  const due = R.defaultDueDates(made.order.whDue);
  assert.equal(made.jobs.find((row) => row.dept === "GR").dueAt, due.GR, "department due dates follow the lead times");
  assert.equal(P.trialOrder({ id: "x", itemCode: "NOPE", qty: 1, whDue: "2026-11-25" }, { items: ITEMS, boms: BOMS }, R).problem, "no-item");
  assert.equal(P.trialOrder({ id: "x", itemCode: "FGW", qty: 0, whDue: "2026-11-25" }, { items: ITEMS, boms: BOMS }, R).problem, "invalid");
  assert.equal(P.trialOrder({ id: "x", itemCode: "FGW", qty: 1, whDue: "2026-11-25" }, { items: ITEMS, boms: BOMS }, null).problem, "no-rules");

  const input = base();
  const out = P.whatIf(input, [{ kind: "order", itemCode: "FGW", qty: 10, whDue: "2026-11-25" }], { rules: R });
  assert.deepEqual(out.orderIds, ["ใบสมมติ 1"]);
  assert.deepEqual(out.after.queues.GR, ["ใบสมมติ 1:2", "GA", "GB", "GC"], "due before A = head of the GR queue");
  assert.equal(out.trialOrders.length, 1);
  assert.ok(Number.isFinite(out.trialOrders[0].finish));
  assert.ok(out.impact.some((row) => row.orderId === "A"), "the earlier made-up order pushes A");
  assert.ok(!out.impact.some((row) => row.orderId === "ใบสมมติ 1"), "the made-up order itself is not an impact row");
  assert.equal(input.orders.length, 3, "the page data is not changed");
  const later = P.whatIf(input, [{ kind: "order", itemCode: "FGW", qty: 10, whDue: "2027-01-30" }], { rules: R });
  assert.equal(later.after.queues.GR.at(-1), "ใบสมมติ 1:2", "a later due goes behind every job");
  assert.deepEqual(later.impact, []);
});

test("trial edits that cannot apply are skipped and reported; the rest still apply", () => {
  const out = P.whatIf(base({ jobs: [...base().jobs, job("GD", "C", "GR", "SEX", 10, { status: "in_progress", qtyDone: 2 })] }), [
    { kind: "move", dept: "GR", jobId: "NOPE", to: 0 },
    { kind: "move", dept: "GR", jobId: "GD", to: 0 },
    { kind: "date", dept: "GR", jobId: "GA", value: "30/11/2026" },
    { kind: "order", itemCode: "FGW", qty: 5, whDue: "2026-12-01" },
    { kind: "colour", dept: "GR", jobId: "GA" },
    { kind: "move", dept: "GR", jobId: "GC", to: 0 },
  ]);
  assert.deepEqual(out.problems, [{ index: 0, code: "not-waiting" }, { index: 1, code: "not-waiting" }, { index: 2, code: "invalid" }, { index: 3, code: "no-rules" }, { index: 4, code: "invalid" }]);
  assert.equal(out.after.queues.GR[0], "GC", "the valid move still applies");
});

test("report rows: plan, late / at risk, load per group per week, actual vs due vs baseline, history; baseline candidates", () => {
  // ใบ A ส่งวันนี้ (เลยกำหนด) · งาน GB มีกำหนดของแผนกวันนี้ (ใบ B ยังทัน แต่ช่วง GR เสี่ยง)
  const input = base({ orders: [order("A", at("2026-11-23T00:00:00")), order("B", at("2026-12-10T00:00:00")), order("C", at("2026-12-20T00:00:00"))], jobs: [job("GA", "A", "GR", "SEX", 240), job("GB", "B", "GR", "SEX", 240, { dueAt: at("2026-11-23T00:00:00") }), job("GC", "C", "GR", "SEX", 240), job("PA", "A", "PT", "PTX", 20),job("DONE", "B", "GR", "SEX", 10, { status: "done", qtyDone: 10, doneAt: at("2026-11-20T10:00:00") }), job("SA", "A", "ST", "PBOX", 5)] });
  const result = P.buildSchedule(input);
  const plan = P.planReportRows(result);
  assert.deepEqual([...new Set(plan.map((row) => row.orderId))], ["A", "B", "C"], "orders by warehouse due");
  const deptsOfA = plan.filter((row) => row.orderId === "A").map((row) => row.dept);
  assert.deepEqual(deptsOfA, [...deptsOfA].sort((a, b) => P.STAGE_DEPTS.indexOf(a) - P.STAGE_DEPTS.indexOf(b)), "flow order inside an order");
  assert.ok(plan.some((row) => row.synthetic && row.dept === "WH"), "the warehouse step of each order is a plan row too");

  const late = P.lateReportRows(result);
  assert.deepEqual(late.map((row) => [row.orderId, row.late]), [["A", true], ["B", false]], "late first, then at risk; C is on time");
  assert.deepEqual(late[1].riskDepts, ["GR"]);
  for (let index = 1; index < late.length; index += 1) assert.ok(late[index - 1].daysLate >= late[index].daysLate);
  assert.ok(late.every((row) => row.late || row.riskDepts.length));

  const capacity = { groups: [{ id: "g1", dept: "GR", name: "เจียร์ 1", units: 2, active: true, sort: 1 }], items: [{ dept: "GR", itemCode: "SEX", groupId: "g1" }], overtime: [{ groupId: "g1", date: "2026-11-24", hours: 2 }] };
  const capInput = { ...input, capacity };
  const capResult = P.buildSchedule(capInput);
  const load = P.capacityLoad(capResult, capInput, { weeks: 2 });
  const loadRows = P.loadReportRows(load);
  assert.equal(loadRows.length, load.rows.length * 2, "one row per lane per week");
  const g1 = loadRows.filter((row) => row.laneId === "g1");
  assert.equal(g1[0].weekStart, load.weeks[0].start);
  assert.equal(g1[0].otHours, 2);
  assert.equal(g1[0].units, 2);
  assert.ok(loadRows.filter((row) => row.bottleneck).every((row) => row.laneId === load.bottleneck.laneId));

  const baselines = [{ jobId: "GA", plannedStart: new Date(MON_8).toISOString(), plannedFinish: new Date(MON_8 + 2 * DAY).toISOString(), savedAt: "2026-11-20T00:00:00.000Z" }];
  const rows = P.baselineReportRows(result, baselines);
  assert.ok(rows.every((row) => !row.synthetic));
  const ga = rows.find((row) => row.jobId === "GA");
  assert.equal(ga.baselineFinish, MON_8 + 2 * DAY);
  assert.equal(ga.vsBaseline, P.daysBetween(MON_8 + 2 * DAY, ga.plannedFinish));
  assert.equal(rows.find((row) => row.jobId === "GB").vsBaseline, null, "no baseline = empty");
  const done = rows.find((row) => row.jobId === "DONE");
  assert.equal(done.finish, at("2026-11-20T10:00:00"), "a finished job compares its actual finish");
  assert.equal(done.vsDue, -20, "no job due = the warehouse due · negative = early");

  const history = P.historyReportRows([{ at: 1, by: "ก", jobId: "GA", field: "order" }, { at: 3, by: "ข", jobId: "GB", field: "baseline", from: "a", to: "b" }, { at: 2, by: "ค", jobId: "", subject: "เจียร์ 1", field: "group" }], input.jobs);
  assert.deepEqual(history.map((row) => row.by), ["ข", "ค", "ก"], "newest first");
  assert.equal(history[0].itemCode, "SEX");

  const open = P.baselineCandidates(result, baselines);
  assert.deepEqual(open.map((row) => row.jobId).sort(), ["GB", "GC", "PA"], "open queue-department jobs without a baseline (not done, not ST, not GA)");
  assert.deepEqual(P.baselineCandidates(result, baselines, { orderId: "A", all: true }).map((row) => row.jobId).sort(), ["GA", "PA"], "a whole order to keep again");
  assert.ok(open.every((row) => row.plannedFinish >= row.plannedStart));
  assert.equal(P.daysBetween(at("2026-11-23T23:00:00"), at("2026-11-24T01:00:00")), 1, "calendar days in Bangkok time");
  assert.equal(P.daysBetween(null, 1), null);
});
