import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";

// ตารางเวลาผลิต (modules/production-schedule.js): เวลาของงาน · งานที่ทำไปแล้ว · คิวต่อแผนก · การรอแผนกก่อนหน้า · สถานะเลยกำหนด
const require = createRequire(import.meta.url);
const P = require("../../modules/production-schedule.js");
const C = require("../../modules/cost-rules.js");
const WT = require("../../modules/working-time.js");
const bomRules = require("../../modules/bom-rules.js");

// เวลากรุงเทพ · 2026-11-23 = จันทร์, 11-28 = เสาร์, 11-29 = อาทิตย์, 11-30 = จันทร์
const at = (local) => Date.parse(`${local}+07:00`);
const show = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 16);
const MON_8 = at("2026-11-23T08:00:00");
const FAR = at("2027-03-01T00:00:00"); // วันส่งมอบที่ไม่เลยกำหนด

// ---------- ข้อมูลสมมติ ----------
const w = (materialCode, stage, kg) => ({ materialCode, stage, kg, unit: "kg", phr: 0 });
const ITEMS = [
  { code: "SEX", name: "ชิ้นยาง", kind: "SE", ownerDept: "GR", uom: "pcs" },
  { code: "SEY", name: "ชิ้นยางขั้นเดียว", kind: "SE", ownerDept: "GR", uom: "pcs" },
  { code: "NOT", name: "ชิ้นที่ไม่มีเป้า", kind: "SE", ownerDept: "GR", uom: "pcs" },
  { code: "FGX", name: "สินค้า", kind: "FG", ownerDept: "PK", uom: "set" },
  { code: "PTX", name: "ชิ้นพลาสติก", kind: "PT", ownerDept: "PT", uom: "pcs" },
  { code: "BAGX", name: "กระเป๋า", kind: "BG", ownerDept: "BG", uom: "pcs" },
  { code: "RBX", name: "เส้นยาง", kind: "RB", ownerDept: "RB", uom: "rod", rubber: { compound: "CPX", kgPerRoll: 0.4 } },
  { code: "RBNW", name: "เส้นยางไม่มีน้ำหนัก", kind: "RB", ownerDept: "RB", uom: "rod", rubber: { compound: "CPX" } },
  { code: "RBNC", name: "เส้นยางไม่มีสูตร", kind: "RB", ownerDept: "RB", uom: "rod", rubber: { kgPerRoll: 0.4 } },
  { code: "RBNL", name: "เส้นยางสูตรไม่ผูก", kind: "RB", ownerDept: "RB", uom: "rod", rubber: { compound: "CPZ", kgPerRoll: 0.4 } },
  { code: "RBNS", name: "เส้นยางไม่มีเวลา", kind: "RB", ownerDept: "RB", uom: "rod", rubber: { compound: "CPS", kgPerRoll: 0.4 } },
];
// สูตร RW: 10 kg ต่อชุดผสม · เวลามาตรฐาน PX = 60 นาทีต่อชุด · สูตร RS ไม่มีเวลามาตรฐาน
const RECIPES = [
  { id: "RW", revision: 1, status: "approved", productCode: "PX", batchKg: 10, items: [w("M1", 0, 8), w("M2", 1, 2)] },
  { id: "RS", revision: 1, status: "approved", productCode: "PNONE", batchKg: 10, items: [w("M1", 0, 8), w("M2", 1, 2)] },
];
const STANDARDS = [{ id: "s1", productCode: "PX", effectiveFrom: "2026-01-01", steps: [{ step: "prep", minutes: 40, workers: 1 }, { step: "mix1", minutes: 20, workers: 2 }], createdAt: 1 }];
const COMPOUNDS = [{ code: "CPX", recipeId: "RW" }, { code: "CPS", recipeId: "RS" }, { code: "CPZ", recipeId: "" }];
const gr = (targets) => ({ dept: "GR", steps: [{ code: "GR-04", name: "ตัดยาง", seq: 1 }, { code: "GR-05", name: "ทากาว", seq: 2 }, { code: "GR-09", name: "เจาะ", seq: 3 }], targets });
const CONFIG = [
  gr([
    { itemCode: "SEX", stepCode: "GR-04", perHour: 30, people: 1 }, { itemCode: "SEX", stepCode: "GR-05", perHour: 60, people: 2 },
    { itemCode: "SEY", stepCode: "GR-04", perHour: 30, people: 1 }, { itemCode: "FGX", stepCode: "GR-04", perHour: 5, people: 1 },
  ]),
  { dept: "PT", steps: [{ code: "PT-01", name: "ขึ้นรูป", seq: 1 }], targets: [{ itemCode: "PTX", stepCode: "PT-01", perHour: 20, people: 1 }] },
  { dept: "BG", steps: [{ code: "BG-02", name: "เย็บ", seq: 1 }], targets: [{ itemCode: "BAGX", stepCode: "BG-02", perHour: 4, people: 1 }] },
  { dept: "PK", steps: [{ code: "PK-01", name: "ประกอบ", seq: 1 }], targets: [{ itemCode: "FGX", stepCode: "PK-01", perHour: 10, people: 2 }] },
];

let jobSeq = 0;
const job = (orderId, dept, itemCode, qtyPlanned, over = {}) => ({
  id: over.id ?? `J${++jobSeq}`, orderId, dept, itemCode, name: itemCode, kind: "", uom: "pcs", qtyPlanned, qtyDone: 0, qtyReject: 0, dueAt: null, status: "queued", createdAt: 1, reports: [], ...over,
});
const order = (id, whDue, over = {}) => ({ id, customer: `ลูกค้า ${id}`, status: "released", whDue, orderedAt: at("2026-11-01T09:00:00"), ...over });
const base = (over = {}) => ({
  now: MON_8, orders: [], jobs: [], holidays: [], grConfig: CONFIG, grPlans: [], grRecords: [], grHandovers: [],
  items: ITEMS, boms: [], compounds: COMPOUNDS, recipes: RECIPES, standards: STANDARDS, ...over,
});
const stageOf = (result, id) => result.stages.find((stage) => stage.id === id);
const span = (result, id) => { const stage = stageOf(result, id); return [show(stage.plannedStart), show(stage.plannedFinish)]; };

// ---------- ค่าคงที่ ----------
test("constants: display order equals the BOM flow order and the rules only name known departments", () => {
  assert.deepEqual([...P.STAGE_DEPTS], [...bomRules.FLOW_DEPTS]);
  for (const dept of P.QUEUE_DEPTS) assert.ok(P.STAGE_DEPTS.includes(dept));
  for (const [dept, before] of Object.entries(P.PREDECESSORS)) {
    assert.ok(P.STAGE_DEPTS.includes(dept));
    for (const name of before) assert.ok(P.STAGE_DEPTS.includes(name));
  }
  assert.equal(P.RUBBER_REST_DAYS, 4);
  assert.deepEqual({ ...P.FIXED_STAGE_DAYS }, { ST: 1, SR: 1, QA: 1, WH: 1 });
  assert.deepEqual({ ...P.FALLBACK_DAYS }, { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 });
});

// ---------- เวลาของงาน ----------
test("jobHours GR: sum of quantity / perHour over the steps, people does not change hours", () => {
  const hours = P.jobHours(job("O", "GR", "SEX", 120), base());
  assert.deepEqual(hours, { hours: 4 + 2, source: "standard", reason: "" }); // 120/30 + 120/60
  const crowded = CONFIG.map((config) => (config.dept === "GR" ? { ...config, targets: config.targets.map((target) => ({ ...target, people: 9 })) } : config));
  assert.equal(P.jobHours(job("O", "GR", "SEX", 120), base({ grConfig: crowded })).hours, 6);
  assert.equal(P.jobHours(job("O", "PK", "FGX", 40), base()).hours, 4); // PK ใช้เฉพาะเป้าของ PK ไม่ปนเป้า GR ของ FGX
});

test("jobHours: a job plan limits the steps, a planned step without a target falls back", () => {
  const plan = (jobId, codes) => ({ jobId, steps: codes.map((code) => ({ code, qtyTarget: 1 })) });
  const one = job("O", "GR", "SEX", 120, { id: "JP1" });
  assert.equal(P.jobHours(one, base({ grPlans: [plan("JP1", ["GR-05"])] })).hours, 2);
  const missing = job("O", "GR", "SEX", 120, { id: "JP2" });
  assert.deepEqual(P.jobHours(missing, base({ grPlans: [plan("JP2", ["GR-04", "GR-09"])] })), { hours: 16, source: "fallback", reason: "no-target" });
  assert.equal(P.jobHours(missing, base({ grPlans: [{ jobId: "JP2", steps: [] }] })).hours, 6, "แผนว่างใช้ทุกเป้าของชิ้น");
  assert.deepEqual(P.jobHours(job("O", "GR", "NOT", 10), base()), { hours: 16, source: "fallback", reason: "no-target" });
});

test("jobHours: remaining quantity for started jobs, planned quantity for done jobs, ST is fixed", () => {
  assert.equal(P.jobHours(job("O", "GR", "SEX", 120, { qtyDone: 60, status: "in_progress" }), base()).hours, 3);
  assert.equal(P.jobHours(job("O", "GR", "SEX", 120, { qtyDone: 120, status: "done" }), base()).hours, 6);
  assert.equal(P.jobHours(job("O", "GR", "SEX", 120, { qtyDone: 200, status: "in_progress" }), base()).hours, 0);
  assert.deepEqual(P.jobHours(job("O", "ST", "BOXP", 500), base()), { hours: 8, source: "fixed", reason: "" });
  // เวลาสำรองของงานที่เริ่มแล้วลดตามส่วนที่เหลือ ขั้นต่ำ 1 ชม. ขณะยังไม่เสร็จ
  assert.equal(P.jobHours(job("O", "GR", "NOT", 100, { qtyDone: 50, status: "in_progress" }), base()).hours, 8);
  assert.equal(P.jobHours(job("O", "GR", "NOT", 120, { qtyDone: 119, status: "in_progress" }), base()).hours, 1);
  assert.equal(P.jobHours(job("O", "GR", "NOT", 100, { qtyDone: 100, status: "done" }), base()).hours, 16);
});

test("jobHours RB: batches x standard minutes, matches cost-rules helpers, batches are not rounded up", () => {
  const rb = (qty) => P.jobHours(job("O", "RB", "RBX", qty), base());
  assert.deepEqual(rb(50), { hours: 2, source: "standard", reason: "" }); // 50 เส้น × 0.4 kg = 20 kg = 2 ชุด × 60 นาที
  assert.ok(Math.abs(rb(30).hours - 1.2) < 1e-9, "12 kg ÷ 10 kg = 1.2 ชุด");
  // เทียบกับตัวช่วยต้นทุน: kg ต่อเส้น · น้ำหนักต่อชุดผสม · นาทีมาตรฐานรวม
  const item = ITEMS.find((row) => row.code === "RBX");
  const unit = C.rbUnitCost(item, { itemOf: (code) => ITEMS.find((row) => row.code === code) ?? null, compounds: COMPOUNDS, recipes: RECIPES, standards: STANDARDS, date: MON_8 });
  const labour = C.labourCost(unit.recipe, STANDARDS, [], MON_8, unit.formula.batchKg);
  assert.equal(labour.minutes, 60);
  assert.ok(Math.abs(rb(50).hours - ((50 * unit.kgPerUnit) / unit.formula.batchKg) * (labour.minutes / 60)) < 1e-9);
  assert.equal(P.jobHours(job("O", "RB", "RBX", 50, { qtyDone: 25, status: "in_progress" }), base()).hours, 1, "เหลือ 25 เส้น");
});

test("jobHours RB: fallback reasons", () => {
  const reason = (code, over = {}) => P.jobHours(job("O", "RB", code, 50), base(over));
  assert.deepEqual(reason("RBX", { recipes: null }), { hours: 32, source: "fallback", reason: "no-access" });
  assert.equal(reason("RBX", { standards: null }).reason, "no-access");
  assert.equal(reason("RBNC").reason, "no-recipe", "ไม่มีสูตรยาง");
  assert.equal(reason("RBNL").reason, "no-recipe", "สูตรยางไม่ผูกกับสูตรผสม");
  assert.equal(reason("RBX", { recipes: [] }).reason, "no-recipe");
  assert.equal(reason("RBX", { items: [] }).reason, "no-recipe", "ไม่มีชิ้นงาน");
  assert.equal(reason("RBNS").reason, "no-standard");
  assert.equal(reason("RBX", { standards: [] }).reason, "no-standard");
  assert.equal(reason("RBNW").reason, "no-weight");
  const emptyRecipe = [{ id: "RW", revision: 1, status: "approved", productCode: "PX", batchKg: 0, items: [] }];
  assert.equal(reason("RBX", { recipes: emptyRecipe }).reason, "no-weight", "ชุดผสมไม่มีน้ำหนัก");
});

// ---------- งานที่ทำไปแล้ว ----------
test("actualsOf: earliest of reports, active daily records and active handovers; finish and progress", () => {
  const input = base({
    grRecords: [
      { jobId: "A", workDate: "2026-11-20", createdAt: at("2026-11-21T10:00:00"), status: "active" },
      { jobId: "A", workDate: "2026-11-10", createdAt: at("2026-11-10T10:00:00"), status: "void" },
      { jobId: "B", workDate: "garbage", createdAt: at("2026-11-19T10:00:00"), status: "active" },
    ],
    grHandovers: [{ jobId: "A", sentAt: at("2026-11-22T10:00:00"), status: "sent" }, { jobId: "C", sentAt: at("2026-11-01T10:00:00"), status: "cancelled" }, { jobId: "C", sentAt: at("2026-11-15T10:00:00"), status: "received" }],
  });
  const a = P.actualsOf(job("O", "GR", "SEX", 100, { id: "A", qtyDone: 25, reports: [{ at: at("2026-11-22T09:00:00"), good: 5 }] }), input);
  assert.equal(show(a.start), "2026-11-20T08:00", "ผลรายวัน (วันที่ทำงาน 08:00) เร็วสุด ไม่นับที่ยกเลิก");
  assert.deepEqual([a.finish, a.progress], [null, 0.25]);
  assert.equal(show(P.actualsOf(job("O", "GR", "SEX", 100, { id: "B" }), input).start), "2026-11-19T10:00", "วันที่ทำงานผิดใช้เวลาบันทึก");
  assert.equal(show(P.actualsOf(job("O", "GR", "SEX", 100, { id: "C" }), input).start), "2026-11-15T10:00", "ส่งงานที่ยกเลิกไม่นับ");
  assert.equal(P.actualsOf(job("O", "GR", "SEX", 100, { id: "Z" }), input).start, null);
  // รายงานพักงานไม่ใช่การเริ่มทำ
  assert.equal(P.actualsOf(job("O", "GR", "SEX", 100, { id: "H", reports: [{ at: 5, kind: "hold" }] }), input).start, null);
  const done = P.actualsOf(job("O", "GR", "SEX", 100, { id: "D", status: "done", doneAt: at("2026-11-22T12:00:00"), qtyDone: 10 }), input);
  assert.deepEqual([done.finish, done.progress], [at("2026-11-22T12:00:00"), 1]);
  assert.equal(P.actualsOf(job("O", "GR", "SEX", 0, { id: "E" }), input).progress, 0);
  assert.equal(P.actualsOf(job("O", "GR", "SEX", 10, { id: "F", qtyDone: 99 }), input).progress, 1);
});

// ---------- สถานะ ----------
test("stageState precedence", () => {
  const s = P.stageState;
  assert.equal(s({ done: true, orderLate: true, stageLate: true, lateDept: true }), "done");
  assert.equal(s({ orderLate: true, stageLate: true }), "late");
  assert.equal(s({ orderLate: true, stageLate: false }), "risk");
  assert.equal(s({ lateDept: true, started: true }), "risk");
  assert.equal(s({ started: true }), "progress");
  assert.equal(s({}), "todo");
  assert.equal(s(), "todo");
});

test("endOfBangkokDay is 23:59:59.999 Bangkok time", () => {
  assert.equal(P.endOfBangkokDay(at("2026-11-23T00:00:00")), at("2026-11-23T23:59:59.999"));
  assert.equal(P.endOfBangkokDay(at("2026-11-23T23:59:59")), at("2026-11-23T23:59:59.999"));
  assert.equal(P.endOfBangkokDay(at("2026-11-23T17:00:00")), at("2026-11-23T23:59:59.999"));
  assert.ok(Number.isNaN(P.endOfBangkokDay("x")));
});

// ---------- คิว ----------
test("queue: one queue per department ordered by whDue, started jobs first, missing whDue last", () => {
  const orders = [order("OL", at("2026-12-20T00:00:00")), order("OE", at("2026-12-05T00:00:00")), order("ON", null), order("OS", at("2026-12-30T00:00:00"))];
  const jobs = [
    job("OL", "GR", "SEY", 240, { id: "gl" }), job("OE", "GR", "SEY", 240, { id: "ge" }), job("ON", "GR", "SEY", 240, { id: "gn" }),
    job("OS", "GR", "SEY", 240, { id: "gs", status: "in_progress", qtyDone: 120, reports: [{ at: at("2026-11-22T09:00:00"), good: 120 }] }),
  ];
  const result = P.buildSchedule(base({ orders, jobs }));
  // gs เริ่มแล้ว (เหลือ 120 = 4 ชม.) ไปก่อน · แล้ว OE → OL → ON (ไม่มี whDue ท้ายสุด) งานละ 8 ชม.
  assert.deepEqual(span(result, "gs"), ["2026-11-22T09:00", "2026-11-23T12:00"]);
  assert.deepEqual(span(result, "ge"), ["2026-11-23T13:00", "2026-11-24T12:00"]);
  assert.deepEqual(span(result, "gl"), ["2026-11-24T13:00", "2026-11-25T12:00"]);
  assert.deepEqual(span(result, "gn"), ["2026-11-25T13:00", "2026-11-26T12:00"]);
  assert.deepEqual(result.byDept.GR, ["gs", "ge", "gl", "gn"]);
  assert.deepEqual(result.orders.map((row) => row.id), ["OE", "OL", "OS", "ON"]);
});

// เฟส 2 (กติกาเจ้าของ 2026-12-01): งานที่พักไว้ออกจากคิว ไม่ดันงานข้างหลัง (เฟส 1 คงที่เดิมในคิว) · แถวของงานพักอยู่ท้ายแผนก
test("queue: ties on whDue go to orderedAt then id; a job on hold leaves the queue, is flagged and does not delay the jobs behind it", () => {
  const due = at("2026-12-10T00:00:00");
  const orders = [order("B", due, { orderedAt: at("2026-11-02T09:00:00") }), order("A", due, { orderedAt: at("2026-11-02T09:00:00") }), order("C", due, { orderedAt: at("2026-11-01T09:00:00") })];
  const jobs = [job("B", "GR", "SEY", 30, { id: "jb" }), job("A", "GR", "SEY", 30, { id: "ja", status: "hold" }), job("C", "GR", "SEY", 30, { id: "jc" })];
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.deepEqual(result.byDept.GR, ["jc", "jb", "ja"]);
  assert.equal(stageOf(result, "ja").hold, true);
  assert.equal(stageOf(result, "jb").hold, false);
  assert.deepEqual(span(result, "jc"), ["2026-11-23T08:00", "2026-11-23T09:00"]);
  assert.deepEqual(span(result, "jb"), ["2026-11-23T09:00", "2026-11-23T10:00"], "jb follows jc directly, the held job takes no queue time");
  assert.deepEqual(span(result, "ja"), ["2026-11-23T08:00", "2026-11-23T09:00"], "held: drawn from when it is ready");
  assert.deepEqual([stageOf(result, "ja").queueIndex, stageOf(result, "ja").movable], [null, false]);
});

test("queue: only released / in_progress orders are scheduled, draft / cancelled / completed are skipped", () => {
  const orders = [order("R", FAR), order("P", FAR, { status: "in_progress" }), order("D", FAR, { status: "draft" }), order("X", FAR, { status: "cancelled" }), order("Z", FAR, { status: "completed", completedAt: at("2026-11-20T15:00:00") })];
  const jobs = ["R", "P", "D", "X", "Z"].map((id) => job(id, "GR", "SEY", 30, { id: `j${id}` }));
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.deepEqual(result.orders.map((row) => row.id).sort(), ["P", "R"]);
  assert.deepEqual(result.stages.filter((stage) => !stage.synthetic).map((stage) => stage.id).sort(), ["jP", "jR"]);
});

test("queue: includeCompleted shows completed orders with actual dates and a done WH stage", () => {
  const orders = [order("Z", FAR, { status: "completed", completedAt: at("2026-11-20T15:00:00") })];
  const jobs = [job("Z", "GR", "SEY", 30, { id: "jz", status: "done", qtyDone: 30, doneAt: at("2026-11-19T10:00:00"), reports: [{ at: at("2026-11-18T10:00:00"), good: 30 }] })];
  const result = P.buildSchedule(base({ orders, jobs, includeCompleted: true }));
  assert.deepEqual(span(result, "jz"), ["2026-11-18T10:00", "2026-11-19T10:00"]);
  const wh = stageOf(result, "WH:Z");
  assert.deepEqual([wh.done, wh.state, show(wh.plannedFinish)], [true, "done", "2026-11-20T15:00"]);
  assert.equal(result.orders[0].late, false);
});

test("queue: standard jobs of one department never overlap", () => {
  const orders = [order("O1", FAR), order("O2", at("2027-02-01T00:00:00"))];
  const jobs = [job("O1", "PK", "FGX", 30, { id: "k1" }), job("O2", "PK", "FGX", 50, { id: "k2" }), job("O2", "PK", "FGX", 70, { id: "k3" })];
  const result = P.buildSchedule(base({ orders, jobs }));
  const times = result.byDept.PK.map((id) => stageOf(result, id));
  for (let index = 1; index < times.length; index += 1) assert.ok(times[index].plannedStart >= times[index - 1].plannedFinish);
  assert.deepEqual(result.byDept.PK, ["k2", "k3", "k1"], "O2 กำหนดส่งก่อน");
});

// ---------- การรอแผนกก่อนหน้า ----------
test("predecessors: GR waits for RB + SR + rubber rest + QA, PK waits for the latest of ST / GR / PT / BG, PT and BG overlap", () => {
  const orders = [order("O1", FAR)];
  const jobs = [
    job("O1", "RB", "RBX", 25, { id: "rb" }), job("O1", "ST", "BOXP", 100, { id: "st" }), job("O1", "GR", "SEX", 120, { id: "gr" }),
    job("O1", "PT", "PTX", 160, { id: "pt" }), job("O1", "BG", "BAGX", 32, { id: "bg" }), job("O1", "PK", "FGX", 40, { id: "pk" }),
  ];
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.deepEqual(span(result, "rb"), ["2026-11-23T08:00", "2026-11-23T09:00"]);
  assert.deepEqual(span(result, "SR:O1"), ["2026-11-23T09:00", "2026-11-24T09:00"]);
  const qa = stageOf(result, "QA:O1");
  assert.deepEqual([show(qa.restStart), show(qa.restEnd)], ["2026-11-23T09:00", "2026-11-27T09:00"]);
  assert.deepEqual(span(result, "QA:O1"), ["2026-11-27T09:00", "2026-11-28T09:00"]);
  assert.deepEqual(span(result, "gr"), ["2026-11-28T09:00", "2026-11-28T16:00"]);
  assert.deepEqual(span(result, "st"), ["2026-11-23T08:00", "2026-11-23T17:00"]);
  assert.deepEqual(span(result, "pt"), ["2026-11-23T08:00", "2026-11-23T17:00"]);
  assert.deepEqual(span(result, "bg"), ["2026-11-23T08:00", "2026-11-23T17:00"], "PT และ BG ของใบเดียวกันซ้อนกันได้");
  assert.deepEqual(span(result, "pk"), ["2026-11-28T16:00", "2026-11-30T11:00"], "รอ GR (ช้าสุด) ข้ามวันอาทิตย์");
  assert.deepEqual(span(result, "WH:O1"), ["2026-11-30T11:00", "2026-12-01T11:00"]);
  assert.equal(result.orders[0].start, at("2026-11-23T08:00:00"));
  assert.equal(result.orders[0].finish, stageOf(result, "WH:O1").plannedFinish);
});

test("rubber rest is calendar time; SR / QA / WH are working days (spanning a Sunday and a holiday)", () => {
  const now = at("2026-11-26T08:00:00"); // พฤหัสบดี
  const orders = [order("O1", FAR)];
  const jobs = [job("O1", "RB", "RBX", 25, { id: "rb" }), job("O1", "GR", "SEX", 120, { id: "gr" })];
  const result = P.buildSchedule(base({ now, orders, jobs, holidays: ["2026-12-01"] }));
  assert.deepEqual(span(result, "rb"), ["2026-11-26T08:00", "2026-11-26T09:00"]);
  assert.deepEqual(span(result, "SR:O1"), ["2026-11-26T09:00", "2026-11-27T09:00"]);
  // พัก 4 วันปฏิทิน (96 ชม.) ถึงจันทร์ 09:00 · QA 1 วันทำงานข้ามวันหยุดอังคาร → พุธ 09:00
  assert.equal(show(stageOf(result, "QA:O1").restEnd), "2026-11-30T09:00");
  assert.deepEqual(span(result, "QA:O1"), ["2026-11-30T09:00", "2026-12-02T09:00"]);
  assert.deepEqual(span(result, "gr"), ["2026-12-02T09:00", "2026-12-02T16:00"]);
  assert.deepEqual(span(result, "WH:O1"), ["2026-12-02T16:00", "2026-12-03T16:00"]);
});

test("SR / QA exist only for orders with an RB job; SR / QA are done when RB is done and GR has started", () => {
  const orders = [order("NO", FAR), order("YES", FAR)];
  const jobs = [
    job("NO", "GR", "SEY", 30, { id: "g1" }),
    job("YES", "RB", "RBX", 25, { id: "r2", status: "done", qtyDone: 25, doneAt: at("2026-11-20T10:00:00"), reports: [{ at: at("2026-11-20T09:00:00"), good: 25 }] }),
    job("YES", "GR", "SEY", 30, { id: "g2", status: "in_progress", qtyDone: 5, reports: [{ at: at("2026-11-23T08:30:00"), good: 5 }] }),
  ];
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.equal(stageOf(result, "SR:NO"), undefined);
  assert.equal(stageOf(result, "QA:NO"), undefined);
  assert.equal(stageOf(result, "SR:YES").done, true);
  assert.equal(stageOf(result, "QA:YES").state, "done");
  assert.deepEqual(span(result, "SR:YES"), ["2026-11-20T10:00", "2026-11-21T10:00"], "คำนวณจากเวลา RB เสร็จจริง");
  // GR ยังไม่เริ่ม: SR เสร็จตามเวลาที่ผ่านไปแล้ว (เวลาในอดีตตามจริงของ RB) ส่วน QA ยังรอพักยาง
  // (เฟส 2: "เริ่มแล้ว" = กติกาเดียวกับฐานข้อมูล ยอดดี > 0 ก็นับว่าเริ่ม จึงตั้งยอดเป็น 0 ด้วย)
  const notStarted = P.buildSchedule(base({ orders: [order("YES", FAR)], jobs: [jobs[1], { ...jobs[2], status: "queued", qtyDone: 0, reports: [] }] }));
  assert.equal(stageOf(notStarted, "SR:YES").done, true);
  assert.deepEqual(span(notStarted, "SR:YES"), ["2026-11-20T10:00", "2026-11-21T10:00"]);
  assert.equal(stageOf(notStarted, "QA:YES").done, false);
  assert.equal(stageOf(notStarted, "QA:YES").state, "todo");
  assert.deepEqual(span(notStarted, "QA:YES"), ["2026-11-24T10:00", "2026-11-25T10:00"], "พักยาง 4 วันปฏิทินนับจาก RB เสร็จ");
});

test("SR / QA follow the actual RB finish: RB done long ago does not restart them from now; a started stage is progress", () => {
  const rbDone = (doneAt) => job("O1", "RB", "RBX", 25, { id: "rb", status: "done", qtyDone: 25, doneAt: at(doneAt), reports: [{ at: at(doneAt), good: 25 }] });
  const gr = job("O1", "GR", "SEY", 60, { id: "gr", dueAt: at("2026-11-24T00:00:00") }); // 2 ชม. มีเป้า · กำหนดแผนกพรุ่งนี้
  const longAgo = P.buildSchedule(base({ orders: [order("O1", at("2026-11-27T00:00:00"))], jobs: [rbDone("2026-11-13T10:00:00"), gr] }));
  assert.deepEqual(span(longAgo, "SR:O1"), ["2026-11-13T10:00", "2026-11-14T10:00"]);
  assert.deepEqual(span(longAgo, "QA:O1"), ["2026-11-17T10:00", "2026-11-18T10:00"], "พัก 4 วันปฏิทินจาก RB เสร็จ");
  assert.deepEqual([stageOf(longAgo, "SR:O1").done, stageOf(longAgo, "QA:O1").done], [true, true]);
  assert.equal(stageOf(longAgo, "QA:O1").state, "done");
  assert.deepEqual(span(longAgo, "gr"), ["2026-11-23T08:00", "2026-11-23T10:00"], "GR เริ่มที่เวลาทำงานแรกนับจากตอนนี้");
  assert.equal(stageOf(longAgo, "gr").state, "todo");
  assert.equal(longAgo.orders[0].late, false);
  // ช่วงที่เริ่มแล้วแต่ยังไม่เสร็จ: QA เริ่มจันทร์ 08:00 จบ 17:00 ตอนนี้ 10:00
  const now = at("2026-11-23T10:00:00");
  const running = P.buildSchedule(base({ now, orders: [order("O1", FAR)], jobs: [rbDone("2026-11-18T10:00:00"), gr] }));
  assert.deepEqual(span(running, "QA:O1"), ["2026-11-23T08:00", "2026-11-23T17:00"]);
  assert.deepEqual([stageOf(running, "SR:O1").state, stageOf(running, "QA:O1").state], ["done", "progress"]);
  assert.equal(stageOf(running, "QA:O1").done, false);
  assert.equal(stageOf(running, "gr").plannedStart, at("2026-11-24T08:00:00"), "GR รอ QA เสร็จ");
  // RB ยังไม่เสร็จ: ตามเวลา RB ที่วางแผน (ไม่ก่อนตอนนี้) และยังไม่เริ่ม
  const pending = P.buildSchedule(base({ orders: [order("O1", FAR)], jobs: [job("O1", "RB", "RBX", 25, { id: "rb" })] }));
  assert.deepEqual([stageOf(pending, "SR:O1").state, stageOf(pending, "QA:O1").state], ["todo", "todo"]);
  assert.ok(stageOf(pending, "SR:O1").plannedStart >= stageOf(pending, "rb").plannedFinish);
  // งาน GR เริ่มแล้ว = SR และ QA เสร็จทั้งคู่ แม้ RB เพิ่งเสร็จ
  const started = P.buildSchedule(base({ orders: [order("O1", FAR)], jobs: [rbDone("2026-11-23T08:00:00"), job("O1", "GR", "SEY", 60, { id: "g2", status: "in_progress", qtyDone: 5 })] }));
  assert.deepEqual([stageOf(started, "SR:O1").done, stageOf(started, "QA:O1").done], [true, true]);
});

test("synthetic stage names say who does the work: SR receives rods, QA releases the lot, WH receives finished goods", () => {
  const result = P.buildSchedule(base({ orders: [order("O1", FAR)], jobs: [job("O1", "RB", "RBX", 25, { id: "rb" })] }));
  assert.equal(stageOf(result, "SR:O1").name, "รับยางเส้นยาวเข้าคลัง");
  assert.equal(stageOf(result, "QA:O1").name, "พักยางและปล่อยล็อต");
  assert.equal(stageOf(result, "WH:O1").name, "รับสินค้าสำเร็จรูปเข้าคลัง");
});

test("a job too long to scan finishes far in the future (not at its start): the order is late and the horizon stays finite", () => {
  const slow = CONFIG.map((config) => (config.dept === "GR" ? { ...config, targets: [{ itemCode: "SEY", stepCode: "GR-04", perHour: 0.5, people: 1 }] } : config));
  const result = P.buildSchedule(base({ grConfig: slow, orders: [order("O1", FAR), order("O2", FAR)], jobs: [job("O1", "GR", "SEY", 20000, { id: "huge" }), job("O2", "GR", "SEY", 10, { id: "after" })] }));
  const huge = stageOf(result, "huge");
  assert.equal(huge.source, "standard");
  assert.ok(huge.plannedFinish > huge.plannedStart);
  assert.ok(huge.plannedFinish - huge.plannedStart >= 3650 * 86400000 - 86400000);
  assert.equal(result.orders.find((row) => row.id === "O1").late, true);
  assert.ok(Number.isFinite(result.horizon.end) && Number.isFinite(result.horizon.start));
  assert.ok(result.stages.every((stage) => Number.isFinite(stage.plannedStart) && Number.isFinite(stage.plannedFinish)));
  assert.ok(stageOf(result, "after").plannedStart >= huge.plannedFinish, "the queue behind it waits (single queue)");
});

test("fallback jobs queue like standard jobs: one job after another in a department (owner rule: single queue)", () => {
  const orders = [order("O1", at("2026-12-10T00:00:00")), order("O2", at("2026-12-20T00:00:00"))];
  const jobs = [job("O1", "GR", "NOT", 10, { id: "fb" }), job("O2", "GR", "SEY", 240, { id: "std" })];
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.deepEqual(span(result, "fb"), ["2026-11-23T08:00", "2026-11-24T17:00"]);
  assert.deepEqual(span(result, "std"), ["2026-11-25T08:00", "2026-11-25T17:00"], "งานที่มีมาตรฐานรอคิวหลังงานที่ใช้เวลาสำรอง");
  assert.equal(stageOf(result, "fb").source, "fallback");
  assert.equal(result.orders[0].hasFallback, true);
  assert.equal(result.orders[1].hasFallback, false);
  assert.deepEqual([result.counts.standard, result.counts.fallback], [1, 1]);
});

test("queue: five GR jobs without targets in five orders run one after another in whDue order, the last orders become late", () => {
  const orders = [1, 2, 3, 4, 5].map((n) => order(`Q${n}`, at(`2026-11-${24 + n}T00:00:00`))).reverse(); // วันส่งมอบ 25 → 29 พ.ย. (ใส่กลับด้านเพื่อพิสูจน์ว่าเรียงตาม whDue)
  const jobs = [1, 2, 3, 4, 5].map((n) => job(`Q${n}`, "GR", "NOT", 10, { id: `q${n}` }));
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.deepEqual(result.byDept.GR, ["q1", "q2", "q3", "q4", "q5"]);
  assert.deepEqual(["q1", "q2", "q3", "q4", "q5"].map((id) => span(result, id)), [
    ["2026-11-23T08:00", "2026-11-24T17:00"], ["2026-11-25T08:00", "2026-11-26T17:00"], ["2026-11-27T08:00", "2026-11-28T17:00"],
    ["2026-11-30T08:00", "2026-12-01T17:00"], ["2026-12-02T08:00", "2026-12-03T17:00"],
  ]);
  const times = result.byDept.GR.map((id) => stageOf(result, id));
  for (let index = 1; index < times.length; index += 1) assert.ok(times[index].plannedStart >= times[index - 1].plannedFinish, "no overlap");
  assert.deepEqual(result.orders.map((row) => [row.id, row.late]), [["Q1", false], ["Q2", true], ["Q3", true], ["Q4", true], ["Q5", true]]);
  assert.equal(result.counts.fallback, 5);
  // งานที่เริ่มแล้วแต่ไม่มีเวลามาตรฐานก็ต่อคิวและขยับคิว: งานถัดไปเริ่มหลังมัน
  const running = job("Q1", "GR", "NOT", 100, { id: "run", status: "in_progress", qtyDone: 50, reports: [{ at: at("2026-11-22T09:00:00"), good: 50 }] });
  const second = P.buildSchedule(base({ orders: orders.filter((row) => ["Q1", "Q2"].includes(row.id)), jobs: [running, jobs[1]] }));
  assert.deepEqual(span(second, "run"), ["2026-11-22T09:00", "2026-11-23T17:00"], "เหลือครึ่งหนึ่งของ 16 ชม. = 8 ชม. นับจากตอนนี้");
  assert.equal(show(stageOf(second, "q2").plannedStart), "2026-11-24T08:00");
});

test("done jobs use their actual dates and take no queue time", () => {
  const orders = [order("O1", FAR)];
  const jobs = [
    job("O1", "GR", "SEY", 240, { id: "d", status: "done", qtyDone: 240, doneAt: at("2026-11-23T15:00:00"), reports: [{ at: at("2026-11-20T09:00:00"), good: 240 }] }),
    job("O1", "GR", "SEY", 240, { id: "n" }),
    job("O1", "PK", "FGX", 40, { id: "pk" }),
  ];
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.deepEqual(span(result, "d"), ["2026-11-20T09:00", "2026-11-23T15:00"]);
  assert.equal(stageOf(result, "d").state, "done");
  assert.equal(stageOf(result, "d").progress, 1);
  assert.deepEqual(span(result, "n"), ["2026-11-23T08:00", "2026-11-23T17:00"], "ไม่ต้องรอ d");
  assert.deepEqual(span(result, "pk"), ["2026-11-24T08:00", "2026-11-24T12:00"], "PK รอ GR ที่ยังไม่เสร็จ (จบ จันทร์ 17:00)");
});

// ---------- สถานะ / เลยกำหนด ----------
test("late / risk / progress / todo / done states and daysLate", () => {
  const orders = [order("LATE", at("2026-11-23T00:00:00")), order("OK", FAR), order("DEPT", FAR)];
  const jobs = [
    job("LATE", "GR", "NOT", 10, { id: "lg" }), // 16 ชม. ต่อคิว GR หลัง og (เหลือ 54 นาที จบจันทร์ 08:54) จบพุธ 08:54 เลยวันส่งมอบ (จันทร์)
    job("LATE", "ST", "BOXP", 10, { id: "ls" }), // 1 วัน ทันกำหนด แต่ใบเลยกำหนด
    job("OK", "GR", "SEY", 30, { id: "og", status: "in_progress", qtyDone: 3, reports: [{ at: at("2026-11-23T08:00:00"), good: 3 }] }),
    job("OK", "PT", "PTX", 20, { id: "op" }),
    job("OK", "BG", "BAGX", 4, { id: "ob", status: "done", qtyDone: 4, doneAt: at("2026-11-22T10:00:00") }),
    job("DEPT", "PT", "PTX", 20, { id: "dp", dueAt: at("2026-11-22T00:00:00") }), // เลยกำหนดของแผนก แต่ใบไม่เลย
  ];
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.equal(stageOf(result, "lg").state, "late");
  assert.equal(stageOf(result, "ls").state, "risk");
  assert.equal(stageOf(result, "og").state, "progress");
  assert.equal(stageOf(result, "op").state, "todo");
  assert.equal(stageOf(result, "ob").state, "done");
  assert.equal(stageOf(result, "dp").state, "risk");
  assert.equal(stageOf(result, "dp").lateDept, true);
  assert.equal(stageOf(result, "lg").lateDept, false);
  const late = result.orders.find((row) => row.id === "LATE");
  assert.equal(late.late, true);
  // ไม่มีงาน PK: WH ตามช่วงที่ช้าสุด (lg จบ พุธ 08:54) → WH ต่อเวลาทำงาน 8 ชม. จบ พฤหัสบดี 08:54 · เลยสิ้นวันจันทร์ 3 วันปฏิทิน
  assert.equal(show(late.finish), "2026-11-26T08:54");
  assert.equal(late.daysLate, 3);
  assert.equal(result.orders.find((row) => row.id === "OK").late, false);
  assert.equal(result.orders.find((row) => row.id === "OK").daysLate, 0);
  assert.equal(stageOf(result, "WH:LATE").state, "late");
  assert.deepEqual([result.counts.lateOrders, result.counts.riskStages], [1, 2]);
});

test("an order finishing on the due day itself is not late (end of Bangkok day)", () => {
  const orders = [order("O1", at("2026-11-24T00:00:00"))];
  const jobs = [job("O1", "GR", "SEY", 240, { id: "g" })]; // 8 ชม. จบ จันทร์ 17:00 + WH 1 วัน จบ อังคาร 17:00
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.equal(show(result.orders[0].finish), "2026-11-24T17:00");
  assert.equal(result.orders[0].late, false);
});

test("order progress is sum(qtyDone) / sum(qtyPlanned) of its real jobs; horizon covers starts, finishes and whDue", () => {
  const orders = [order("O1", at("2027-01-15T00:00:00"))];
  const jobs = [
    job("O1", "GR", "SEY", 100, { id: "a", qtyDone: 25, status: "in_progress", reports: [{ at: at("2026-11-10T09:00:00"), good: 25 }] }),
    job("O1", "PK", "FGX", 100, { id: "b", qtyDone: 75, status: "in_progress", reports: [{ at: at("2026-11-12T09:00:00"), good: 75 }] }),
  ];
  const result = P.buildSchedule(base({ orders, jobs }));
  assert.equal(result.orders[0].progress, 0.5);
  assert.equal(result.horizon.start, at("2026-11-10T09:00:00"));
  assert.equal(result.horizon.end, at("2027-01-15T00:00:00"));
  assert.equal(result.now, MON_8);
  const empty = P.buildSchedule(base());
  assert.deepEqual(empty.horizon, { start: MON_8, end: MON_8 });
  assert.deepEqual(empty.counts, { stages: 0, standard: 0, fallback: 0, fixed: 0, manual: 0, lateOrders: 0, riskStages: 0 });
  assert.deepEqual(Object.keys(empty.byDept), [...P.STAGE_DEPTS]);
});

test("result shape of a stage and an order", () => {
  const result = P.buildSchedule(base({ orders: [order("O1", FAR)], jobs: [job("O1", "RB", "RBX", 25, { id: "rb", dueAt: at("2026-12-01T00:00:00") })] }));
  // เฟส 2 เพิ่ม queueIndex / pendingIndex / rank / urgent / locked / startNotBefore / movable · เฟส 3 เพิ่ม groupId / laneId / unit / workStart / readyAt
  // กำหนดจำนวนวันเอง (20270221010000) เพิ่ม manualDays / computedHours / computedSource / computedReason
  const keys = ["actualFinish", "actualSource", "actualStart", "computedHours", "computedReason", "computedSource", "dept", "done", "dueAt", "groupId", "hold", "hours", "id", "itemCode", "jobId", "kind", "laneId", "lateDept", "locked", "manualDays", "movable", "name", "orderId",
    "pendingIndex", "plannedFinish", "plannedStart", "progress", "qtyDone", "qtyPlanned", "qtyReject", "queueIndex", "rank", "readyAt", "reason", "source", "startNotBefore", "state", "status", "synthetic", "unit", "uom", "urgent", "workStart"];
  assert.deepEqual(Object.keys(stageOf(result, "rb")).sort(), keys);
  assert.deepEqual(Object.keys(stageOf(result, "WH:O1")).sort(), keys, "synthetic stages have the same fields");
  assert.deepEqual(Object.keys(stageOf(result, "QA:O1")).sort(), [...keys, "restDays", "restEnd", "restStart"].sort(), "QA adds the rest window and the order's rest days");
  assert.deepEqual(Object.keys(result.orders[0]).sort(), ["customer", "daysLate", "finish", "hasFallback", "id", "late", "no", "progress", "stageIds", "start", "status", "whDue"]);
  assert.deepEqual(result.orders[0].stageIds, ["rb", "SR:O1", "QA:O1", "WH:O1"]);
  assert.equal(stageOf(result, "WH:O1").synthetic, true);
  assert.equal(stageOf(result, "WH:O1").jobId, null);
});

// ---------- ข้อมูลผิด / ประสิทธิภาพ ----------
test("bad rows do not throw", () => {
  const orders = [null, 5, order("BAD", "not a date"), order("NODUE", undefined), { status: "released" }, order("O1", FAR, { orderedAt: "x" })];
  const jobs = [
    null, "x", job("BAD", "GR", undefined, 10, { id: "m1" }), job("BAD", "GR", "SEY", 0, { id: "m2" }), job("NODUE", "PK", "FGX", Number.NaN, { id: "m3" }),
    job("O1", "GR", "SEY", "abc", { id: "m4", qtyDone: "q", dueAt: "bad", createdAt: "x", reports: [null, { at: "nope" }] }), job("O1", "ZZ", "SEY", 1, { id: "m5" }),
    { orderId: "O1", dept: "GR", itemCode: "SEY", qtyPlanned: 5 }, job("GONE", "GR", "SEY", 5, { id: "m6" }), job("O1", "GR", "SEY", 5, { id: "m7", status: "cancelled" }),
  ];
  const result = P.buildSchedule(base({ orders, jobs, grRecords: [null, { jobId: "m1", workDate: "x" }], grHandovers: [null], holidays: [null, 7, "x"], grPlans: [null, { jobId: "m1" }] }));
  assert.ok(result.stages.every((stage) => Number.isFinite(stage.plannedStart) && Number.isFinite(stage.plannedFinish)));
  assert.equal(result.orders.find((row) => row.id === "BAD").late, false);
  assert.equal(result.orders.find((row) => row.id === "BAD").whDue, null);
  assert.deepEqual(result.orders.map((row) => row.id).sort(), ["BAD", "NODUE", "O1"]);
  for (const bad of [undefined, null, {}, { now: "x" }, { orders: "x", jobs: 3 }]) assert.doesNotThrow(() => P.buildSchedule(bad));
  assert.doesNotThrow(() => P.jobHours(null, null));
  assert.doesNotThrow(() => P.actualsOf(null, null));
});

test("performance: 2000 jobs in 300 orders schedule quickly and queued standard jobs never overlap", () => {
  const orders = [];
  const jobs = [];
  const depts = [["GR", "SEY", 90], ["PK", "FGX", 40], ["PT", "PTX", 60], ["BG", "BAGX", 8], ["RB", "RBX", 25], ["ST", "BOXP", 100], ["GR", "NOT", 10]];
  for (let index = 0; index < 300; index += 1) orders.push(order(`P${String(index).padStart(3, "0")}`, at("2026-12-01T00:00:00") + index * 86400000));
  for (let index = 0; index < 2000; index += 1) {
    const [dept, itemCode, qty] = depts[index % depts.length];
    jobs.push(job(orders[index % 300].id, dept, itemCode, qty, { id: `perf-${index}`, createdAt: index }));
  }
  const started = Date.now();
  const result = P.buildSchedule(base({ orders, jobs }));
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 2000, `${elapsed} ms`);
  assert.equal(result.stages.filter((stage) => !stage.synthetic).length, 2000);
  for (const dept of P.QUEUE_DEPTS) {
    const queued = result.byDept[dept].map((id) => stageOf(result, id)).filter((stage) => stage.source === "standard" && stage.status === "queued");
    for (let index = 1; index < queued.length; index += 1) assert.ok(queued[index].plannedStart >= queued[index - 1].plannedFinish, `${dept} overlap at ${index}`);
  }
});

test("addWorkingHours agrees with the schedule: plannedFinish is the working-time end of plannedStart + hours", () => {
  const result = P.buildSchedule(base({ orders: [order("O1", FAR)], jobs: [job("O1", "GR", "SEX", 120, { id: "g" })] }));
  const stage = stageOf(result, "g");
  assert.equal(WT.addWorkingHours(stage.plannedStart, stage.hours, []), stage.plannedFinish);
});

// ---------- เฟส 2: แผนที่จัดไว้ (plan) · นาทีต่อ kg ของ RB (rbRates) · ลำดับที่ส่งให้ฐานข้อมูล · ผลของการแก้ ----------
const plan = (jobId, over = {}) => ({ jobId, dept: "GR", rank: null, startNotBefore: null, urgent: false, locked: false, ...over });
// งาน GR 4 งาน งานละ 1 ชม. (SEY 30 ชิ้น ÷ 30 ชิ้น/ชม.) ใน 4 ใบ กำหนดส่ง O1 < O2 < O3 < O4
const fourOrders = () => [1, 2, 3, 4].map((n) => order(`O${n}`, at(`2026-12-0${n}T00:00:00`)));
const fourJobs = () => [1, 2, 3, 4].map((n) => job(`O${n}`, "GR", "SEY", 30, { id: `g${n}` }));

test("plan null (database before the migration) keeps the phase 1 order; ranks equal to that order change nothing", () => {
  const none = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs() }));
  const nulls = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: null, rbRates: null }));
  assert.deepEqual(nulls, none);
  assert.deepEqual(none.byDept.GR, ["g1", "g2", "g3", "g4"]);
  const same = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: ["g1", "g2", "g3", "g4"].map((id, index) => plan(id, { rank: index + 1 })) }));
  assert.deepEqual(same.stages.map((stage) => [stage.id, stage.plannedStart]), none.stages.map((stage) => [stage.id, stage.plannedStart]));
  assert.deepEqual(none.stages.filter((stage) => !stage.synthetic).map((stage) => [stage.id, stage.queueIndex, stage.movable]), [["g1", 1, true], ["g2", 2, true], ["g3", 3, true], ["g4", 4, true]]);
});

test("manual ranks: ranked jobs keep their own order, new (unranked) jobs merge in by the default order", () => {
  // จัดไว้ g4 → g2 · g1 / g3 ยังไม่ถูกจัด: g1 (O1) มาก่อนหัวของรายการที่จัด (g4 ของ O4) · g3 (O3) มาก่อน g4 แต่หลัง g1
  const result = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: [plan("g4", { rank: 1 }), plan("g2", { rank: 2 })] }));
  assert.deepEqual(P.queueOrder(result, "GR"), ["g1", "g3", "g4", "g2"]);
  assert.deepEqual(result.byDept.GR, ["g1", "g3", "g4", "g2"]);
  assert.deepEqual(span(result, "g4"), ["2026-11-23T10:00", "2026-11-23T11:00"]);
  assert.deepEqual(["g1", "g2", "g3", "g4"].map((id) => stageOf(result, id).rank), [null, 2, null, 1]);
  // จัดครบทุกงาน: ตามลำดับที่จัดเท่านั้น
  const full = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: ["g3", "g1", "g4", "g2"].map((id, index) => plan(id, { rank: index + 1 })) }));
  assert.deepEqual(P.queueOrder(full, "GR"), ["g3", "g1", "g4", "g2"]);
  // แถวแผนที่ผิดรูป / งานที่ไม่มีอยู่ไม่ทำให้พัง
  assert.doesNotThrow(() => P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: [null, 3, { jobId: "" }, plan("zz", { rank: 1 }), plan("g2", { rank: "x" })] })));
});

test("urgent jobs go to the front of the queue, after jobs that already started; a started job never moves", () => {
  const jobs = fourJobs();
  jobs[2] = { ...jobs[2], status: "in_progress", qtyDone: 10, reports: [{ at: at("2026-11-22T09:00:00"), good: 10 }] }; // g3 เริ่มแล้ว (เหลือ 20 ชิ้น)
  const result = P.buildSchedule(base({ orders: fourOrders(), jobs, plan: [plan("g4", { urgent: true }), plan("g3", { rank: 9 }), plan("g1", { rank: 1 }), plan("g2", { rank: 2 })] }));
  assert.deepEqual(result.byDept.GR, ["g3", "g4", "g1", "g2"]);
  assert.deepEqual(P.queueOrder(result, "GR"), ["g4", "g1", "g2"], "started jobs are not part of the order sent to the database");
  assert.deepEqual(["g3", "g4", "g1", "g2"].map((id) => [stageOf(result, id).queueIndex, stageOf(result, id).movable, stageOf(result, id).urgent]), [[1, false, false], [2, true, true], [3, true, false], [4, true, false]]);
  // งานที่เริ่มแล้วแต่มีธงล็อก / ลำดับท้ายในแผนก็ยังอยู่หน้าสุดตามเวลาเริ่ม
  const locked = P.buildSchedule(base({ orders: fourOrders(), jobs, plan: [plan("g3", { locked: true, rank: 4 })] }));
  assert.equal(locked.byDept.GR[0], "g3");
});

test("start-not-before: the first job whose date has come takes the free queue; when none has, the earliest date goes first at 08:00 Bangkok", () => {
  // g1 เริ่มได้ไม่ก่อนพุธ 25 → g2 g3 g4 ทำก่อน (จันทร์ 08–11) แล้วคิวว่างจนพุธ 08:00 จึงเริ่ม g1
  const result = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: [plan("g1", { startNotBefore: "2026-11-25" })] }));
  assert.deepEqual(span(result, "g2"), ["2026-11-23T08:00", "2026-11-23T09:00"]);
  assert.deepEqual(span(result, "g4"), ["2026-11-23T10:00", "2026-11-23T11:00"]);
  assert.deepEqual(span(result, "g1"), ["2026-11-25T08:00", "2026-11-25T09:00"]);
  assert.equal(stageOf(result, "g1").startNotBefore, at("2026-11-25T08:00:00"));
  assert.equal(stageOf(result, "g1").queueIndex, 1, "the queue position is the priority, the bar shows when it can start");
  // ทุกงานยังเริ่มไม่ได้: วันที่เร็วสุดก่อน (g3 อังคาร) · เท่ากัน = ตามลำดับ (g2 ก่อน g4 ซึ่งตรงกันคือพุธ)
  const all = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: [plan("g1", { startNotBefore: "2026-11-26" }), plan("g2", { startNotBefore: "2026-11-25" }), plan("g3", { startNotBefore: "2026-11-24" }), plan("g4", { startNotBefore: "2026-11-25" })] }));
  assert.deepEqual(span(all, "g3"), ["2026-11-24T08:00", "2026-11-24T09:00"]);
  assert.deepEqual(span(all, "g2"), ["2026-11-25T08:00", "2026-11-25T09:00"]);
  assert.deepEqual(span(all, "g4"), ["2026-11-25T09:00", "2026-11-25T10:00"]);
  assert.deepEqual(span(all, "g1"), ["2026-11-26T08:00", "2026-11-26T09:00"]);
  // วันที่ตกวันอาทิตย์ = เวลาทำงานถัดไป · วันที่ผ่านไปแล้วไม่มีผล
  const sunday = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs().slice(0, 1), plan: [plan("g1", { startNotBefore: "2026-11-29" })] }));
  assert.deepEqual(span(sunday, "g1"), ["2026-11-30T08:00", "2026-11-30T09:00"]);
  const past = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs().slice(0, 1), plan: [plan("g1", { startNotBefore: "2026-11-01" })] }));
  assert.deepEqual(span(past, "g1"), ["2026-11-23T08:00", "2026-11-23T09:00"]);
});

test("start-not-before still waits for the previous departments (readiness keeps the phase 1 rule)", () => {
  // GR ของ O1 รอ RB + SR + พักยาง + QA · วันที่เริ่มได้ไม่ก่อนที่เร็วกว่านั้นไม่ทำให้เริ่มก่อน
  const orders = [order("O1", FAR)];
  const jobs = [job("O1", "RB", "RBX", 25, { id: "rb" }), job("O1", "GR", "SEY", 30, { id: "gr" })];
  const plain = P.buildSchedule(base({ orders, jobs }));
  const dated = P.buildSchedule(base({ orders, jobs, plan: [plan("gr", { startNotBefore: "2026-11-24" })] }));
  assert.equal(stageOf(dated, "gr").plannedStart, stageOf(plain, "gr").plannedStart);
  assert.ok(stageOf(dated, "gr").plannedStart >= stageOf(dated, "QA:O1").plannedFinish);
});

test("plan flags are reported on the stage; done stages carry none", () => {
  const jobs = [...fourJobs().slice(0, 2), job("O3", "GR", "SEY", 30, { id: "gd", status: "done", qtyDone: 30, doneAt: at("2026-11-20T10:00:00") })];
  const result = P.buildSchedule(base({ orders: fourOrders(), jobs, plan: [plan("g2", { rank: 1, locked: true, urgent: true, startNotBefore: "2026-11-24" }), plan("gd", { rank: 3, urgent: true })] }));
  const g2 = stageOf(result, "g2");
  assert.deepEqual([g2.rank, g2.locked, g2.urgent, g2.startNotBefore, g2.queueIndex, g2.movable], [1, true, true, at("2026-11-24T08:00:00"), 1, true]);
  const gd = stageOf(result, "gd");
  assert.deepEqual([gd.rank, gd.urgent, gd.queueIndex, gd.movable], [null, false, null, false]);
  assert.equal(result.byDept.GR[0], "gd", "done rows come first in the department list, then the queue");
});

test("manual days (20270221010000): N working days replace the computed time, not an estimate, computed time kept beside it", () => {
  // g1 = 1 ชม. ตามเวลามาตรฐาน · กำหนดเอง 2 วัน = 16 ชม. (จันทร์ 08:00 → อังคาร 17:00) · g2 ต่อคิวพุธ 08:00
  const result = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs().slice(0, 2), plan: [plan("g1", { manualDays: 2 })] }));
  const g1 = stageOf(result, "g1");
  assert.deepEqual(span(result, "g1"), ["2026-11-23T08:00", "2026-11-24T17:00"]);
  assert.deepEqual([g1.hours, g1.source, g1.reason, g1.manualDays], [16, "manual", "", 2]);
  assert.deepEqual([g1.computedHours, g1.computedSource, g1.computedReason], [1, "standard", ""]);
  assert.deepEqual(span(result, "g2"), ["2026-11-25T08:00", "2026-11-25T09:00"]);
  assert.equal(result.orders.find((row) => row.id === "O1").hasFallback, false, "a manual duration is not an estimate");
  // จำนวนตามที่มาของเวลา: งานที่กำหนดเองนับแยก ทุกงานนับครั้งเดียว
  const c = result.counts;
  assert.deepEqual([c.standard, c.fallback, c.fixed, c.manual], [result.stages.filter((stage) => stage.source === "standard").length, result.stages.filter((stage) => stage.source === "fallback").length, result.stages.filter((stage) => stage.source === "fixed").length, 1]);
  assert.equal(c.standard + c.fallback + c.fixed + c.manual, c.stages, "standard + fallback + fixed + manual = stages");
  const g2 = stageOf(result, "g2");
  assert.deepEqual([g2.manualDays, g2.computedHours, g2.computedSource], [null, g2.hours, g2.source], "without an override the computed time is the time used");
  // งานที่ไม่มีเวลามาตรฐาน (ประมาณการ): กำหนดเองแทน · เวลาที่คำนวณยังบอกเหตุผลของประมาณการ
  const estimate = P.buildSchedule(base({ orders: fourOrders(), jobs: [job("O1", "GR", "NOT", 10, { id: "gn" })], plan: [plan("gn", { manualDays: 3 })] }));
  const gn = stageOf(estimate, "gn");
  assert.deepEqual([gn.hours, gn.source, gn.computedSource, gn.computedReason], [24, "manual", "fallback", "no-target"]);
  assert.equal(estimate.orders.find((row) => row.id === "O1").hasFallback, false);
  // ค่าที่ไม่ใช่จำนวนเต็ม 1–120 ไม่มีผล
  for (const bad of [0, 121, 2.5, "3", true, null]) {
    const ignored = stageOf(P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs().slice(0, 1), plan: [plan("g1", { manualDays: bad })] })), "g1");
    assert.deepEqual([ignored.source, ignored.manualDays, ignored.hours], ["standard", null, 1], String(bad));
  }
});

test("manual days: a started job keeps the proportional rest like the estimate; a done job ignores the override", () => {
  const jobs = fourJobs().slice(0, 2);
  jobs[0] = { ...jobs[0], status: "in_progress", qtyDone: 10, reports: [{ at: at("2026-11-22T09:00:00"), good: 10 }] }; // เหลือ 20 จาก 30
  const started = stageOf(P.buildSchedule(base({ orders: fourOrders(), jobs, plan: [plan("g1", { manualDays: 3 })] })), "g1");
  assert.deepEqual([started.hours, started.source, started.movable], [16, "manual", false], "3 days × 8 h × 20 / 30 = 16 h");
  const tiny = stageOf(P.buildSchedule(base({ orders: fourOrders(), jobs: [{ ...jobs[0], qtyDone: 30, status: "in_progress" }], plan: [plan("g1", { manualDays: 1 })] })), "g1");
  assert.equal(tiny.hours, 1, "at least one hour while the job is still open");
  const done = [job("O1", "GR", "SEY", 30, { id: "gd", status: "done", qtyDone: 30, doneAt: at("2026-11-20T10:00:00") })];
  const doneStage = stageOf(P.buildSchedule(base({ orders: fourOrders(), jobs: done, plan: [plan("gd", { manualDays: 5 })] })), "gd");
  assert.deepEqual([doneStage.source, doneStage.manualDays], ["standard", null]);
});

test("RB hours from app_gantt_rb_rates: qty x kg per unit x minutes per kg / 60, missing reasons, unknown compound = no-recipe, rates beat no-access", () => {
  const rates = { rates: [{ compound: "CPX", minutesPerKg: 6 }, { compound: "CPS", minutesPerKg: 0 }], missing: [{ compound: "CPZ", reason: "no-standard" }, { compound: "CPQ", reason: "bogus" }] };
  const hours = (code, over = {}) => P.jobHours(job("O", "RB", code, 50), base({ rbRates: rates, recipes: null, standards: null, ...over }));
  assert.deepEqual(hours("RBX"), { hours: 2, source: "standard", reason: "" }, "50 × 0.4 kg × 6 min/kg ÷ 60 = 2 h, the same as 2 batches × 60 min");
  assert.equal(hours("RBX").hours, P.jobHours(job("O", "RB", "RBX", 50), base()).hours, "identical to the recipe + standard path");
  assert.equal(hours("RBNS").reason, "no-standard", "minutes per kg of 0");
  assert.equal(hours("RBNL").reason, "no-standard", "the reason the database gave");
  assert.equal(hours("RBNC").reason, "no-recipe", "no compound on the item");
  assert.equal(hours("RBNW").reason, "no-weight");
  assert.equal(hours("RBX", { rbRates: { rates: [], missing: [] } }).reason, "no-recipe", "compound absent from both lists");
  assert.equal(hours("RBX", { rbRates: { rates: [], missing: [{ compound: "CPX", reason: "bogus" }] } }).reason, "no-recipe", "unknown reasons are not trusted");
  assert.equal(hours("RBX", { rbRates: null }).reason, "no-access", "without rates the old path applies");
  assert.equal(hours("RBX", { rbRates: { nope: true } }).reason, "no-access", "a malformed answer is ignored");
});

test("isJobStarted is the same predicate as bom-actions startedJobs / woStarted and private.bom_started_jobs (a linked WO counts only once it is past released or missing)", () => {
  globalThis.MNP_BOM_RULES = bomRules;
  const actions = require("../../modules/bom-actions.js");
  const linked = { status: "queued", externalRef: { woId: "WO-1" } };
  const cases = [
    { status: "queued" }, { status: "in_progress" }, { status: "hold" }, { status: "done" }, { status: "queued", qtyDone: 1 }, { status: "queued", qtyReject: 2 },
    { status: "queued", reports: [{ at: 1 }] }, linked, { status: "queued", qtyDone: 0, qtyReject: 0, reports: [] },
  ];
  const woLists = [null, [], ...["planned", "released", "cancelled", "in_progress", "on_hold", "completed"].map((status) => [{ id: "WO-1", sourceJobId: "JOB", status }]), [{ id: "WO-1", sourceJobId: "OTHER", status: "planned" }]];
  for (const over of cases) {
    for (const rfOrders of woLists) {
      const row = { id: "JOB", orderId: "O", dept: "RB", qtyDone: 0, qtyReject: 0, reports: [], ...over };
      assert.equal(P.isJobStarted(row, rfOrders), actions.helpers.startedJobs({ jobs: [row] }, { id: "O" }, rfOrders).length > 0, `${JSON.stringify(over)} with ${JSON.stringify(rfOrders)}`);
    }
  }
  // WO planned / released ที่ชี้กลับมางานนี้ = ยังไม่เริ่ม (จัดลำดับได้) · ไม่รู้รายการ WO = ถือว่าเริ่มแล้ว
  const row = { id: "JOB", status: "queued", qtyDone: 0, qtyReject: 0, reports: [], externalRef: { woId: "WO-1" } };
  assert.equal(P.isJobStarted(row, [{ id: "WO-1", sourceJobId: "JOB", status: "released" }]), false);
  assert.equal(P.isJobStarted(row, null), true);
  assert.equal(P.isJobStarted(row, [{ id: "WO-1", sourceJobId: "JOB", status: "in_progress" }]), true);
  assert.equal(P.isJobStarted(null), false);
  // ต่างจาก bom_started_jobs โดยตั้งใจ (คำตัดสิน 2026-12-01 · private.gantt_job_started): รายงานพักงานอย่างเดียวไม่นับว่าเริ่ม · รายงานอื่น (มี / ไม่มี kind) นับ
  const heldOnly = { id: "JOB", orderId: "O", status: "queued", qtyDone: 0, qtyReject: 0, reports: [{ at: 1, kind: "hold", note: "รอวัตถุดิบ" }] };
  assert.equal(P.isJobStarted(heldOnly), false);
  assert.equal(actions.helpers.startedJobs({ jobs: [heldOnly] }, { id: "O" }, null).length, 1, "bom-actions still counts it (orders, not the Gantt)");
  assert.equal(P.isJobStarted({ ...heldOnly, reports: [...heldOnly.reports, { at: 2, good: 1 }] }), true);
  assert.equal(P.isJobStarted({ ...heldOnly, reports: [{ at: 2, kind: "report" }] }), true);
  // ไม่รู้รายการ WO แต่บอกว่าไม่นับการผูก (ทางสำรองของตาราง) = ยังไม่เริ่ม
  assert.equal(P.isJobStarted(row, null, false), false);
  assert.equal(P.isJobStarted(row, [{ id: "WO-1", sourceJobId: "JOB", status: "in_progress" }], false), true, "a known WO still decides");
  // ในตาราง (ทางสำรองเมื่อไม่มีคิวจากฐานข้อมูล): ไม่มีรายการ WO = แบบเฟส 1 ไม่นับการผูกว่าเริ่ม · มีรายการ = ตาม WO
  const orders = [order("O1", FAR)];
  const jobs = [job("O1", "RB", "RBX", 25, { id: "JOB", externalRef: { woId: "WO-1" } })];
  assert.equal(stageOf(P.buildSchedule(base({ orders, jobs })), "JOB").movable, true, "without work orders the link is not counted (phase 1)");
  assert.equal(stageOf(P.buildSchedule(base({ orders, jobs, rfOrders: [{ id: "WO-1", sourceJobId: "JOB", status: "planned" }] })), "JOB").movable, true);
  assert.equal(stageOf(P.buildSchedule(base({ orders, jobs, rfOrders: [{ id: "WO-1", sourceJobId: "JOB", status: "in_progress" }] })), "JOB").movable, false);
});

test("a job held before any real work and released back to queued returns to its old queue place and stays movable", () => {
  const jobs = fourJobs();
  jobs[1] = { ...jobs[1], reports: [{ at: at("2026-11-20T09:00:00"), kind: "hold", good: 0, reject: 0, note: "รอวัตถุดิบ" }] }; // g2 พักแล้วกลับมาเป็น queued
  const ranks = [plan("g3", { rank: 1 }), plan("g2", { rank: 2 }), plan("g1", { rank: 3 }), plan("g4", { rank: 4 })];
  const result = P.buildSchedule(base({ orders: fourOrders(), jobs, plan: ranks }));
  assert.deepEqual(P.queueOrder(result, "GR"), ["g3", "g2", "g1", "g4"]);
  assert.deepEqual([stageOf(result, "g2").queueIndex, stageOf(result, "g2").movable], [2, true]);
  // ระหว่างที่ยังพักอยู่: นอกคิว
  const held = P.buildSchedule(base({ orders: fourOrders(), jobs: jobs.map((row) => (row.id === "g2" ? { ...row, status: "hold" } : row)), plan: ranks }));
  assert.deepEqual(P.queueOrder(held, "GR"), ["g3", "g1", "g4"]);
});

test("compareSchedules lists orders that finish later (Bangkok calendar days) or become late, worst first", () => {
  const orders = [order("O1", at("2026-11-24T00:00:00")), order("O2", FAR), order("O3", FAR)];
  const jobs = [job("O1", "GR", "SEY", 240, { id: "a" }), job("O2", "GR", "SEY", 240, { id: "b" }), job("O3", "GR", "SEY", 30, { id: "c" })];
  const before = P.buildSchedule(base({ orders, jobs }));
  // ย้าย b ไปหัวคิว: a (O1) เสร็จช้าลงและเลยกำหนด · c ทำหลังทั้งสองเหมือนเดิม (วันเสร็จไม่เปลี่ยน) จึงไม่อยู่ในรายการ
  const after = P.buildSchedule(base({ orders, jobs, plan: [plan("b", { rank: 1 }), plan("a", { rank: 2 }), plan("c", { rank: 3 })] }));
  const diff = P.compareSchedules(before, after);
  assert.deepEqual(diff.map((row) => row.orderId), ["O1"]);
  assert.ok(diff[0].daysLater >= 1);
  assert.equal(diff[0].becomesLate, true);
  assert.ok(diff[0].lateDays >= 1);
  assert.deepEqual(P.compareSchedules(before, before), [], "no change = nothing");
  assert.deepEqual(P.compareSchedules(after, before).map((row) => row.orderId), ["O2"], "the reverse change: O1 finishing earlier is not listed, O2 finishing later is");
  assert.deepEqual(P.compareSchedules(null, undefined), []);
});

// ---------- คิวที่รอทำจากฐานข้อมูล (app_gantt_plan().queues · private.gantt_queue) ----------
test("server queues decide the pending jobs: listed ids are pending in that order, unlisted live jobs have started, unknown ids keep their number but are not drawn", () => {
  const jobs = [...fourJobs(), job("O1", "GR", "SEY", 30, { id: "g5", externalRef: { woId: "WO-X" } })]; // g5 ผูก WO ที่หน้านี้ไม่รู้สถานะ
  const server = { plans: [plan("g1", { rank: 9, urgent: true })], queues: { GR: ["g4", "zz", "g2", "g5", "g1", "g4"] } };
  const result = P.buildSchedule(base({ orders: fourOrders(), jobs, plan: server }));
  assert.deepEqual(P.queueOrder(result, "GR"), ["g4", "zz", "g2", "g5", "g1"], "p_order = the server list itself (duplicates dropped), unknown ids included");
  assert.deepEqual(result.queues.GR, ["g4", "zz", "g2", "g5", "g1"]);
  assert.deepEqual(result.byDept.GR, ["g3", "g4", "g2", "g5", "g1"], "the unlisted g3 has started and heads the queue; the order of the list is kept as sent");
  assert.deepEqual(["g3", "g4", "g2", "g5", "g1"].map((id) => [stageOf(result, id).queueIndex, stageOf(result, id).pendingIndex, stageOf(result, id).movable]),
    [[1, null, false], [2, 1, true], [3, 3, true], [4, 4, true], [5, 5, true]], "pendingIndex counts the unknown id like the history does");
  assert.equal(stageOf(result, "g5").movable, true, "a job the server lists is pending even when the page knows nothing about its work order");
  assert.equal(stageOf(result, "g1").urgent, true, "plan flags still come from the plan rows");
  // แผนกที่ฐานข้อมูลไม่ส่งรายการ = ทางสำรอง · รายการว่าง = ทุกงานที่ไม่เสร็จ ไม่พัก ของแผนกนั้นเริ่มแล้ว
  const empty = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: { plans: [], queues: { GR: [] } } }));
  assert.ok(["g1", "g2", "g3", "g4"].every((id) => stageOf(empty, id).movable === false && stageOf(empty, id).pendingIndex === null));
  const none = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: { plans: [], queues: { PK: [] } } }));
  assert.deepEqual(P.queueOrder(none, "GR"), ["g1", "g2", "g3", "g4"]);
  // งานที่พักในหน้านี้แต่ฐานข้อมูลบอกว่ารอทำ (ข้อมูลในหน้ายังไม่ตามทัน) = ตามฐานข้อมูล · งานที่พักและไม่อยู่ในรายการ = นอกคิว
  const held = fourJobs().map((row) => (row.id === "g2" || row.id === "g3" ? { ...row, status: "hold" } : row));
  const mixed = P.buildSchedule(base({ orders: fourOrders(), jobs: held, plan: { plans: [], queues: { GR: ["g2", "g1", "g4"] } } }));
  assert.deepEqual([stageOf(mixed, "g2").movable, stageOf(mixed, "g2").hold, stageOf(mixed, "g3").hold, stageOf(mixed, "g3").queueIndex], [true, false, true, null]);
});

test("planBehind: a job the loaded server queue does not list but that shows no sign of work in the page asks for a plan reload; WO-linked jobs never do", () => {
  const all = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: { plans: [], queues: { GR: ["g1", "g2", "g3", "g4"] } } }));
  assert.equal(all.planBehind, false);
  const missing = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs(), plan: { plans: [], queues: { GR: ["g1", "g2", "g4"] } } }));
  assert.equal(missing.planBehind, true, "g3 was released after the plan was loaded");
  const worked = fourJobs().map((row) => (row.id === "g3" ? { ...row, qtyDone: 5 } : row));
  assert.equal(P.buildSchedule(base({ orders: fourOrders(), jobs: worked, plan: { plans: [], queues: { GR: ["g1", "g2", "g4"] } } })).planBehind, false, "g3 has work recorded: started, not behind");
  const linked = fourJobs().map((row) => (row.id === "g3" ? { ...row, externalRef: { woId: "WO-X" } } : row));
  assert.equal(P.buildSchedule(base({ orders: fourOrders(), jobs: linked, plan: { plans: [], queues: { GR: ["g1", "g2", "g4"] } } })).planBehind, false, "the page cannot judge a WO link");
  assert.equal(P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs() })).planBehind, false, "no server plan = never behind");
});

test("fallback order (no server queue) equals private.gantt_queue: urgent first, ranked jobs merge with unranked ones by the default key, equal ranks and missing dates fall back the same way", () => {
  // ชุดเดียวกับข้อ 12 ของ supabase/tests/database/gantt_plan_edits.test.sql
  const orders = [order("PI-1", at("2026-12-01T00:00:00")), order("PI-4", at("2026-12-02T00:00:00")), order("PI-2", at("2026-12-03T00:00:00")), order("PI-5", at("2026-12-04T00:00:00"))];
  const pk = (id, orderId) => job(orderId, "PK", "FGX", 10, { id });
  const jobs = [pk("KJ-1", "PI-1"), pk("KJ-5", "PI-1"), pk("KJ-7", "PI-1"), pk("KJ-3", "PI-4"), pk("KJ-2", "PI-2"), pk("KJ-4", "PI-5"), pk("KJ-6", "PI-5")];
  const plans = [plan("KJ-4", { dept: "PK", rank: 1 }), plan("KJ-2", { dept: "PK", rank: 1 }), plan("KJ-7", { dept: "PK", rank: 3 }), plan("KJ-5", { dept: "PK", urgent: true }), plan("KJ-3", { dept: "PK", rank: 7, urgent: true })];
  const result = P.buildSchedule(base({ orders, jobs, plan: plans }));
  assert.deepEqual(P.queueOrder(result, "PK"), ["KJ-5", "KJ-3", "KJ-1", "KJ-2", "KJ-4", "KJ-7", "KJ-6"]);
  assert.deepEqual(result.queues.PK, ["KJ-5", "KJ-3", "KJ-1", "KJ-2", "KJ-4", "KJ-7", "KJ-6"]);
  assert.deepEqual(["KJ-5", "KJ-6"].map((id) => stageOf(result, id).pendingIndex), [1, 7]);
  // ไม่มีแผน: วันส่งมอบคลัง → วันที่สั่ง (ไม่มี = ท้าย) → เลขใบ → เวลาสร้างงาน (ไม่มี = ท้าย) → id
  const same = at("2026-12-01T00:00:00");
  const tie = P.buildSchedule(base({
    orders: [order("B", same), order("A", same, { orderedAt: null }), order("C", same)],
    jobs: [job("A", "GR", "SEY", 1, { id: "a1" }), job("B", "GR", "SEY", 1, { id: "b2", createdAt: null }), job("B", "GR", "SEY", 1, { id: "b9", createdAt: 5 }), job("B", "GR", "SEY", 1, { id: "b1", createdAt: 5 }), job("C", "GR", "SEY", 1, { id: "c1" })],
  }));
  assert.deepEqual(P.queueOrder(tie, "GR"), ["b1", "b9", "b2", "c1", "a1"], "order B before C by number, A (no order date) last; inside B created 5 before missing, then id");
});

// ---------- เฟส 3: กลุ่มเครื่อง (capacity = app_gantt_capacity()) · OT · ภาระเทียบกำลังการผลิต ----------
// รูปแบบเดียวกับ app_gantt_capacity(): { groups, items, overtime, machines, rights }
const capacity = (groups, items = [], overtime = []) => ({
  groups: groups.map((group, index) => ({ id: group.id, dept: group.dept ?? "GR", name: group.name ?? `กลุ่ม ${group.id}`, units: group.units ?? 1, machineIds: [], active: group.active ?? true, sort: group.sort ?? index + 1 })),
  items: items.map(([itemCode, groupId, dept = "GR"]) => ({ dept, itemCode, groupId })), overtime: overtime.map(([groupId, date, hours]) => ({ groupId, date, hours, reason: "เร่งงาน" })),
  machines: [], rights: { pp: false, depts: [] },
});
const NEW_STAGE_KEYS = ["groupId", "laneId", "unit", "workStart", "readyAt"];
// งานค้างของแผนผลิต (20270220010000): ช่องใหม่ที่ไม่เปลี่ยนเวลาเมื่อไม่มีค่าที่ตั้ง / ข้อมูลจริง (ที่มาของเวลาจริง · วันพักยางของใบ · ค่าที่ใช้คำนวณ)
const LEFTOVER_STAGE_KEYS = ["actualSource", "restDays"];
// กำหนดจำนวนวันเอง (20270221010000): ช่องใหม่ที่ไม่เปลี่ยนเวลาเมื่อไม่มีงานที่กำหนดวันเอง
const MANUAL_DAYS_STAGE_KEYS = ["manualDays", "computedHours", "computedSource", "computedReason"];
// ผลแบบเฟส 2: ตัด result.lanes และช่องของเฟส 3 ในแต่ละช่วงออก
const withoutKeys = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
//   counts.manual (20270221010000) = 0 เมื่อไม่มีงานที่กำหนดวันเอง: ตัดออกเหมือนช่องใหม่ของช่วง
const phase2View = (result) => ({ ...withoutKeys(result, ["lanes", "settings"]), counts: withoutKeys(result.counts, ["manual"]), stages: result.stages.map((stage) => withoutKeys(stage, [...NEW_STAGE_KEYS, ...LEFTOVER_STAGE_KEYS, ...MANUAL_DAYS_STAGE_KEYS])) });
const canonical = (value) => JSON.stringify(value, (key, inner) => (inner && typeof inner === "object" && !Array.isArray(inner) ? Object.fromEntries(Object.keys(inner).sort().map((name) => [name, inner[name]])) : inner));
const digest = (result) => createHash("sha256").update(canonical(phase2View(result))).digest("hex").slice(0, 16);
// ชุดข้อมูลผสม: ทุกแผนก งานเริ่มแล้ว / พัก / เสร็จ / กำหนดของงาน / ลำดับที่จัด / งานด่วน / เริ่มได้ไม่ก่อน / วันหยุด
function mixedFixture() {
  const orders = [];
  const jobs = [];
  const plans = [];
  for (let index = 0; index < 40; index += 1) {
    orders.push(order(`R${String(index).padStart(2, "0")}`, index % 9 === 4 ? null : at("2026-11-26T00:00:00") + index * 64800000, { orderedAt: at("2026-11-01T09:00:00") + (index % 5) * 3600000 }));
  }
  const kinds = [["GR", "SEY", 90], ["PK", "FGX", 40], ["PT", "PTX", 60], ["BG", "BAGX", 8], ["RB", "RBX", 25], ["ST", "BOXP", 100], ["GR", "NOT", 10], ["GR", "SEX", 120]];
  for (let index = 0; index < 240; index += 1) {
    const [dept, itemCode, qty] = kinds[index % kinds.length];
    const over = { id: `x${index}`, createdAt: index };
    if (index % 13 === 5) Object.assign(over, { status: "done", qtyDone: qty, doneAt: at("2026-11-20T10:00:00") + index * 60000, reports: [{ at: at("2026-11-19T09:00:00"), good: qty }] });
    else if (index % 11 === 3) over.status = "hold";
    else if (index % 7 === 2) Object.assign(over, { status: "in_progress", qtyDone: Math.floor(qty / 3), reports: [{ at: at("2026-11-21T09:00:00") + index * 60000, good: 1 }] });
    if (index % 17 === 0) over.dueAt = at("2026-11-27T00:00:00");
    jobs.push(job(orders[index % 40].id, dept, itemCode, qty, over));
    if (index % 5 === 1) plans.push(plan(`x${index}`, { dept, rank: ((index * 7) % 23) + 1 }));
    if (index % 19 === 6) plans.push(plan(`x${index}`, { dept, urgent: true }));
    if (index % 23 === 8) plans.push(plan(`x${index}`, { dept, startNotBefore: "2026-11-30" }));
  }
  return base({ orders, jobs, plan: plans, holidays: ["2026-11-25", "2026-12-05"] });
}
const serverQueueFixture = () => {
  const input = mixedFixture();
  const gr = input.jobs.filter((row) => row.dept === "GR" && !["done", "hold", "in_progress"].includes(row.status)).map((row) => row.id).reverse();
  return { ...input, plan: { plans: input.plan, queues: { GR: gr, PK: [] } } };
};

test("phase 2 regression: without capacity the schedule equals phase 2 exactly (digests taken from the phase 2 engine, commit 53ea05f)", () => {
  // ค่าแฮชคำนวณจาก modules/production-schedule.js ของเฟส 2 (ก่อนมีกลุ่มเครื่อง) บนชุดข้อมูลเดียวกัน · เปลี่ยนเมื่อพฤติกรรมของแผนกที่ไม่มีกลุ่มเปลี่ยนเท่านั้น
  const golden = { mixed: "16cbf759419f8c8e", server: "cf31803b8991ab30", predecessors: "4fd84fa5b317a5e3" };
  const predecessors = base({ orders: [order("O1", FAR)], jobs: [
    job("O1", "RB", "RBX", 25, { id: "rb" }), job("O1", "ST", "BOXP", 100, { id: "st" }), job("O1", "GR", "SEX", 120, { id: "gr" }),
    job("O1", "PT", "PTX", 160, { id: "pt" }), job("O1", "BG", "BAGX", 32, { id: "bg" }), job("O1", "PK", "FGX", 40, { id: "pk" }),
  ] });
  assert.equal(digest(P.buildSchedule(mixedFixture())), golden.mixed);
  assert.equal(digest(P.buildSchedule(serverQueueFixture())), golden.server);
  assert.equal(digest(P.buildSchedule(predecessors)), golden.predecessors);
});

test("phase 2 regression: capacity null, empty, only inactive groups, or groups of a department without jobs change nothing but the lanes", () => {
  for (const make of [mixedFixture, serverQueueFixture]) {
    const plain = P.buildSchedule(make());
    const variants = [
      null, {}, capacity([]),
      capacity([{ id: "off-gr", units: 5, active: false }, { id: "off-rb", dept: "RB", units: 2, active: false }], [["SEY", "off-gr"]], [["off-gr", "2026-11-23", 6]]),
    ];
    for (const value of variants) assert.deepEqual(P.buildSchedule({ ...make(), capacity: value }), plain, JSON.stringify(value));
    // กลุ่มของแผนกที่ไม่มีงานในชุดนี้ (ชื่อแผนกผิด = ไม่ใช่แผนกที่มีคิว) ไม่กระทบช่วงใด
    const elsewhere = P.buildSchedule({ ...make(), capacity: capacity([{ id: "wh", dept: "WH", units: 3 }, { id: "st", dept: "ST", units: 2 }]) });
    assert.deepEqual(elsewhere, plain);
  }
  const plain = P.buildSchedule(mixedFixture());
  // ทุกแผนกที่มีคิวเป็นช่องทางเสมือน "ทั้งแผนก" 1 เครื่อง · ช่วงของแผนกที่มีคิวชี้ช่องทางนั้น ไม่มีกลุ่ม ไม่มีเลขเครื่อง
  assert.deepEqual(plain.lanes, P.QUEUE_DEPTS.map((dept) => ({ id: `${dept}:all`, dept, name: "ทั้งแผนก", units: 1, assigned: true, virtual: true })));
  for (const stage of plain.stages) {
    assert.equal(stage.laneId, !stage.synthetic && P.QUEUE_DEPTS.includes(stage.dept) ? `${stage.dept}:all` : null, stage.id);
    assert.deepEqual([stage.groupId, stage.unit], [null, null], stage.id);
  }
});

test("machine groups: a group with N units runs N jobs at once, in queue order, on the earliest free unit", () => {
  const orders = [1, 2, 3, 4, 5, 6].map((n) => order(`O${n}`, at(`2026-12-0${n}T00:00:00`)));
  const jobs = [1, 2, 3, 4, 5, 6].map((n) => job(`O${n}`, "GR", "SEY", 240, { id: `g${n}` })); // 8 ชม. ต่องาน
  const result = P.buildSchedule(base({ orders, jobs, capacity: capacity([{ id: "A", name: "เจียร์ออโต้", units: 3 }], [["SEY", "A"]]) }));
  assert.deepEqual(["g1", "g2", "g3", "g4", "g5", "g6"].map((id) => [...span(result, id), stageOf(result, id).unit]), [
    ["2026-11-23T08:00", "2026-11-23T17:00", 1], ["2026-11-23T08:00", "2026-11-23T17:00", 2], ["2026-11-23T08:00", "2026-11-23T17:00", 3],
    ["2026-11-24T08:00", "2026-11-24T17:00", 1], ["2026-11-24T08:00", "2026-11-24T17:00", 2], ["2026-11-24T08:00", "2026-11-24T17:00", 3],
  ]);
  assert.ok(result.stages.filter((stage) => stage.dept === "GR").every((stage) => stage.groupId === "A" && stage.laneId === "A"));
  assert.deepEqual(result.byDept.GR, ["g1", "g2", "g3", "g4", "g5", "g6"], "the department queue stays the priority");
  assert.deepEqual(P.queueOrder(result, "GR"), ["g1", "g2", "g3", "g4", "g5", "g6"]);
  assert.deepEqual(result.lanes, [
    { id: "RB:all", dept: "RB", name: "ทั้งแผนก", units: 1, assigned: true, virtual: true },
    { id: "A", dept: "GR", name: "เจียร์ออโต้", units: 3, assigned: true, virtual: false },
    ...["PT", "BG", "PK"].map((dept) => ({ id: `${dept}:all`, dept, name: "ทั้งแผนก", units: 1, assigned: true, virtual: true })),
  ]);
  // PK ของใบรอ GR ของใบเดียวกัน (ไม่ใช่ GR ทั้งแผนก)
  const withPk = P.buildSchedule(base({ orders, jobs: [...jobs, job("O1", "PK", "FGX", 10, { id: "k1" })], capacity: capacity([{ id: "A", units: 3 }], [["SEY", "A"]]) }));
  assert.equal(show(stageOf(withPk, "k1").plannedStart), "2026-11-24T08:00");
});

test("machine groups: job override beats the item default, unknown / inactive / other-department groups are ignored, jobs without a group go to the unassigned lane", () => {
  const orders = [1, 2, 3, 4].map((n) => order(`O${n}`, at(`2026-12-0${n}T00:00:00`)));
  const jobs = [
    job("O1", "GR", "SEY", 240, { id: "a1" }), job("O2", "GR", "SEY", 240, { id: "a2" }), // ค่าตั้งต้น A แต่ a2 ตั้งเป็น B
    job("O3", "GR", "NOT", 10, { id: "n1" }), // ไม่มีกลุ่ม (เวลาสำรอง 16 ชม.)
    job("O4", "GR", "SEX", 120, { id: "x1" }), // ค่าตั้งต้นชี้กลุ่มที่ปิดใช้ → ยังไม่ระบุ
    job("O4", "GR", "SEY", 30, { id: "a3" }), // ตั้งเป็นกลุ่มของ RB → ไม่สน ใช้ค่าตั้งต้น A
  ];
  const cap = capacity([{ id: "A", units: 1 }, { id: "B", units: 1 }, { id: "OFF", active: false }, { id: "RBL", dept: "RB" }], [["SEY", "A"], ["SEX", "OFF"], ["NOT", "RBL"]]);
  const plans = [plan("a2", { machineGroupId: "B" }), plan("a3", { machineGroupId: "RBL" }), plan("n1", { machineGroupId: "ghost" })];
  const result = P.buildSchedule(base({ orders, jobs, capacity: cap, plan: plans }));
  assert.deepEqual(["a1", "a2", "a3", "n1", "x1"].map((id) => [stageOf(result, id).laneId, stageOf(result, id).groupId, stageOf(result, id).unit]), [
    ["A", "A", 1], ["B", "B", 1], ["A", "A", 1], ["GR:none", null, null], ["GR:none", null, null],
  ]);
  assert.deepEqual(span(result, "a1"), ["2026-11-23T08:00", "2026-11-23T17:00"]);
  assert.deepEqual(span(result, "a2"), ["2026-11-23T08:00", "2026-11-23T17:00"], "B runs beside A");
  assert.deepEqual(span(result, "a3"), ["2026-11-24T08:00", "2026-11-24T09:00"], "after a1 on A");
  assert.deepEqual(span(result, "n1"), ["2026-11-23T08:00", "2026-11-24T17:00"], "the unassigned lane is one queue of its own");
  assert.deepEqual(span(result, "x1"), ["2026-11-25T08:00", "2026-11-25T15:00"], "one job at a time in the unassigned lane (SEX = 6 h, lunch skipped)");
  assert.deepEqual(result.lanes.filter((lane) => lane.dept === "GR"), [
    { id: "A", dept: "GR", name: "กลุ่ม A", units: 1, assigned: true, virtual: false }, { id: "B", dept: "GR", name: "กลุ่ม B", units: 1, assigned: true, virtual: false },
    { id: "GR:none", dept: "GR", name: "ยังไม่ระบุกลุ่มเครื่อง", units: 1, assigned: false, virtual: true },
  ]);
  assert.deepEqual(result.lanes.find((lane) => lane.dept === "RB"), { id: "RBL", dept: "RB", name: "กลุ่ม RBL", units: 1, assigned: true, virtual: false });
  // ทุกงานมีกลุ่ม = ไม่มีช่องทาง "ยังไม่ระบุกลุ่มเครื่อง"
  const allSet = P.buildSchedule(base({ orders, jobs: jobs.slice(0, 2), capacity: cap, plan: plans }));
  assert.equal(allSet.lanes.some((lane) => lane.id === "GR:none"), false);
  // งานที่ไม่มีกลุ่มแต่เสร็จแล้วอย่างเดียว = ไม่มีช่องทาง "ยังไม่ระบุกลุ่มเครื่อง" (แถวว่าง)
  const doneOnly = P.buildSchedule(base({ orders, jobs: [...jobs.slice(0, 2), job("O3", "GR", "NOT", 10, { id: "n1", status: "done", doneAt: "2026-11-20T10:00:00+07:00" })], capacity: cap, plan: plans }));
  assert.equal(doneOnly.lanes.some((lane) => lane.id === "GR:none"), false);
  // กลุ่มเรียงตาม sort แล้วชื่อ · units ผิด = 1 · มากเกิน = 200
  const sorted = P.buildSchedule(base({ capacity: { groups: [{ id: "z", dept: "PK", name: "ข", units: 0, sort: null }, { id: "y", dept: "PK", name: "ก", units: 999, sort: 2 }, { id: "w", dept: "PK", name: "ค", units: "x", sort: 2 }] } }));
  assert.deepEqual(sorted.lanes.filter((lane) => lane.dept === "PK").map((lane) => [lane.id, lane.units]), [["y", 200], ["w", 1], ["z", 1]]);
});

test("machine groups: started jobs take units first (extra started jobs stack on the earliest free unit), start-not-before is judged per lane", () => {
  const orders = [1, 2, 3, 4].map((n) => order(`O${n}`, at(`2026-12-0${n}T00:00:00`)));
  const started = (n, day) => job(`O${n}`, "GR", "SEY", 240, { id: `s${n}`, status: "in_progress", reports: [{ at: at(`2026-11-${day}T09:00:00`), good: 0 }] });
  const jobs = [started(1, 20), started(2, 21), started(3, 22), job("O4", "GR", "SEY", 240, { id: "p4" })];
  const result = P.buildSchedule(base({ orders, jobs, capacity: capacity([{ id: "A", units: 2 }], [["SEY", "A"]]) }));
  assert.deepEqual(["s1", "s2", "s3", "p4"].map((id) => [...span(result, id), show(stageOf(result, id).workStart), stageOf(result, id).unit]), [
    ["2026-11-20T09:00", "2026-11-23T17:00", "2026-11-23T08:00", 1], ["2026-11-21T09:00", "2026-11-23T17:00", "2026-11-23T08:00", 2],
    ["2026-11-22T09:00", "2026-11-24T17:00", "2026-11-24T08:00", 1], ["2026-11-24T08:00", "2026-11-24T17:00", "2026-11-24T08:00", 2],
  ]);
  assert.equal(stageOf(result, "s3").readyAt, at("2026-11-23T08:00:00"), "a started job could run from now");
  // เริ่มได้ไม่ก่อน: เครื่องที่ว่างเร็วสุดรับงานแรกที่ถึงวันแล้ว
  const snb = P.buildSchedule(base({ orders: fourOrders(), jobs: fourJobs().slice(0, 3), capacity: capacity([{ id: "A", units: 2 }], [["SEY", "A"]]), plan: [plan("g1", { startNotBefore: "2026-11-25" })] }));
  assert.deepEqual(["g1", "g2", "g3"].map((id) => [...span(snb, id), stageOf(snb, id).unit]), [
    ["2026-11-25T08:00", "2026-11-25T09:00", 1], ["2026-11-23T08:00", "2026-11-23T09:00", 1], ["2026-11-23T08:00", "2026-11-23T09:00", 2],
  ]);
  assert.equal(stageOf(snb, "g1").readyAt, at("2026-11-25T08:00:00"));
});

test("overtime: a group's OT adds working time to every unit (working day 17:00 + h, Sunday / holiday 08:00 first) and finishes jobs earlier", () => {
  const orders = [order("O1", FAR), order("O2", FAR)];
  const jobs = [job("O1", "GR", "SEY", 270, { id: "long" }), job("O2", "GR", "SEY", 30, { id: "next" })]; // 9 ชม. + 1 ชม.
  const without = P.buildSchedule(base({ orders, jobs, capacity: capacity([{ id: "A" }], [["SEY", "A"]]) }));
  assert.deepEqual(span(without, "long"), ["2026-11-23T08:00", "2026-11-24T09:00"]);
  const ot = P.buildSchedule(base({ orders, jobs, capacity: capacity([{ id: "A" }], [["SEY", "A"]], [["A", "2026-11-23", 1.5]]) }));
  assert.deepEqual(span(ot, "long"), ["2026-11-23T08:00", "2026-11-23T18:00"]);
  assert.deepEqual(span(ot, "next"), ["2026-11-23T18:00", "2026-11-24T08:30"], "the last half hour of OT is used, the rest runs the next morning");
  // OT ของกลุ่มอื่นไม่มีผล · OT วันอาทิตย์: งานที่ล้นวันเสาร์ทำต่อวันอาทิตย์ 08:00
  const other = P.buildSchedule(base({ orders, jobs, capacity: capacity([{ id: "A" }, { id: "B" }], [["SEY", "A"]], [["B", "2026-11-23", 6]]) }));
  assert.deepEqual(span(other, "long"), span(without, "long"));
  const saturday = at("2026-11-28T08:00:00");
  const sunday = P.buildSchedule(base({ now: saturday, orders, jobs, capacity: capacity([{ id: "A" }], [["SEY", "A"]], [["A", "2026-11-29", 6]]) }));
  assert.deepEqual(span(sunday, "long"), ["2026-11-28T08:00", "2026-11-29T09:00"]);
  // งานที่พักไว้ใช้ปฏิทิน OT ของช่องทางของมัน
  const held = P.buildSchedule(base({ orders, jobs: [{ ...jobs[0], status: "hold" }], capacity: capacity([{ id: "A" }], [["SEY", "A"]], [["A", "2026-11-23", 1]]) }));
  assert.deepEqual(span(held, "long"), ["2026-11-23T08:00", "2026-11-23T18:00"]);
  assert.deepEqual([stageOf(held, "long").laneId, stageOf(held, "long").unit, stageOf(held, "long").queueIndex], ["A", null, null]);
});

test("capacityLoad: weeks Monday to Sunday in Bangkok, available = units x (working hours from now + OT), load split by planned working hours", () => {
  const orders = [1, 2, 3, 4].map((n) => order(`O${n}`, FAR));
  const jobs = [1, 2, 3, 4].map((n) => job(`O${n}`, "GR", "SEY", 240, { id: `g${n}` }));
  const input = base({ orders, jobs, capacity: capacity([{ id: "A", units: 2 }], [["SEY", "A"]], [["A", "2026-11-24", 2], ["A", "2026-11-29", 4]]) });
  const result = P.buildSchedule(input);
  const load = P.capacityLoad(result, input);
  assert.equal(load.weeks.length, 8);
  assert.deepEqual(load.weeks.slice(0, 2), [
    { start: at("2026-11-23T00:00:00"), end: at("2026-11-30T00:00:00"), label: "23–29 พ.ย." },
    { start: at("2026-11-30T00:00:00"), end: at("2026-12-07T00:00:00"), label: "30 พ.ย.–6 ธ.ค." },
  ]);
  assert.deepEqual(load.rows.map((row) => row.laneId), result.lanes.map((lane) => lane.id));
  const row = load.rows.find((item) => item.laneId === "A");
  assert.deepEqual([row.dept, row.name, row.units], ["GR", "กลุ่ม A", 2]);
  // 4 งาน × 8 ชม. ในสัปดาห์แรก · กำลัง = 2 เครื่อง × (48 + OT 6) = 108
  assert.deepEqual(row.cells[0], { loadHours: 32, availableHours: 108, otHours: 6, pct: 29.6, stageIds: ["g1", "g2", "g3", "g4"] });
  assert.deepEqual(row.cells[1], { loadHours: 0, availableHours: 96, otHours: 0, pct: 0, stageIds: [] });
  assert.deepEqual(load.rows.find((item) => item.laneId === "PK:all").cells[0], { loadHours: 0, availableHours: 48, otHours: 0, pct: 0, stageIds: [] });
  assert.deepEqual(load.bottleneck, { laneId: "A", pct: Math.round((32 / (108 + 96 * 3)) * 1000) / 10, overloadHours: 0, otNeeded: 0 });
  // ตอนนี้วันพุธ: กำลังของสัปดาห์นี้นับจากตอนนี้ (พุธ–เสาร์ 32 ชม.) · weeks / from เลือกช่วงที่ดู
  const wednesday = { ...input, now: at("2026-11-25T08:00:00") };
  const later = P.capacityLoad(P.buildSchedule(wednesday), wednesday, { weeks: 2, from: at("2026-12-01T12:00:00") });
  assert.deepEqual(later.weeks.map((week) => week.label), ["30 พ.ย.–6 ธ.ค.", "7–13 ธ.ค."]);
  const current = P.capacityLoad(P.buildSchedule(wednesday), wednesday, { weeks: 1 });
  assert.equal(current.rows.find((item) => item.laneId === "PK:all").cells[0].availableHours, 32);
  assert.equal(current.rows.find((item) => item.laneId === "A").cells[0].availableHours, 2 * (32 + 4), "Sunday OT still ahead, Tuesday OT already past");
  assert.ok(later.bottleneck && later.bottleneck.laneId === "A", "the bottleneck always looks at the 4 weeks from this week");
  // งานที่ข้ามสัปดาห์: แบ่งตามชั่วโมงทำงาน · งานเริ่มแล้วนับเฉพาะเวลาที่เหลือ · งานพัก / เสร็จไม่นับ
  const span2 = base({ now: at("2026-11-28T13:00:00"), orders: [order("O1", FAR), order("O2", FAR), order("O3", FAR)], jobs: [
    job("O1", "PK", "FGX", 80, { id: "k1" }), // 8 ชม.: เสาร์ 13–17 (4) + จันทร์ 08–12 (4)
    job("O2", "PK", "FGX", 40, { id: "k2", status: "hold" }),
    job("O3", "PK", "FGX", 40, { id: "k3", status: "done", qtyDone: 40, doneAt: at("2026-11-27T10:00:00") }),
  ] });
  const split = P.capacityLoad(P.buildSchedule(span2), span2, { weeks: 2 }).rows.find((item) => item.laneId === "PK:all");
  assert.deepEqual(split.cells.map((cell) => [cell.loadHours, cell.availableHours, cell.stageIds]), [[4, 4, ["k1"]], [4, 48, ["k1"]]]);
  assert.equal(split.cells[0].pct, 100);
});

test("capacityLoad: work the plan pushes past its due counts in the week it is due (can exceed 100%); a job ready only after its due is not counted back in time", () => {
  // 1 เครื่อง · 3 งาน งานละ 40 ชม. กำหนดของงาน = พุธ 25 พ.ย. · งานแรกทำทัน 24 ชม. ก่อนกำหนด ที่เหลือทั้งหมดต้องเสร็จในสัปดาห์แรก
  const orders = [1, 2, 3].map((n) => order(`O${n}`, FAR));
  const jobs = [1, 2, 3].map((n) => job(`O${n}`, "GR", "SEY", 1200, { id: `b${n}`, dueAt: at("2026-11-25T00:00:00") }));
  const input = base({ orders, jobs, capacity: capacity([{ id: "B", units: 1 }], [["SEY", "B"]]) });
  const result = P.buildSchedule(input);
  assert.deepEqual(span(result, "b2"), ["2026-11-28T08:00", "2026-12-03T17:00"]);
  const load = P.capacityLoad(result, input, { weeks: 4 });
  const row = load.rows.find((item) => item.laneId === "B");
  assert.deepEqual(row.cells.map((cell) => [cell.loadHours, cell.pct]), [[120, 250], [0, 0], [0, 0], [0, 0]]);
  assert.deepEqual(row.cells[0].stageIds, ["b1", "b2", "b3"]);
  assert.deepEqual(load.bottleneck, { laneId: "B", pct: 62.5, overloadHours: 72, otNeeded: 72 });
  // ไม่มีกำหนด = ตามแผนเท่านั้น (ไม่เกิน 100%)
  const noDue = base({ orders, jobs: jobs.map((row) => ({ ...row, dueAt: null })), capacity: input.capacity });
  const flat = P.capacityLoad(P.buildSchedule(noDue), noDue, { weeks: 4 }).rows.find((item) => item.laneId === "B");
  assert.deepEqual(flat.cells.map((cell) => cell.loadHours), [48, 48, 24, 0]);
  // GR ที่พร้อมหลังกำหนด (กำหนดจันทร์ 23) เพราะรอ RB 40 ชม. → SR → พักยาง → QA: ไม่นับย้อนไปสัปดาห์ของกำหนด แต่นับในสัปดาห์ที่พร้อม (พฤหัส 3 ธ.ค.)
  const waiting = base({ orders: [order("W1", FAR)], jobs: [job("W1", "RB", "RBX", 1000, { id: "rb" }), job("W1", "GR", "SEY", 30, { id: "gr", dueAt: at("2026-11-23T00:00:00") })], capacity: input.capacity });
  const waited = P.buildSchedule(waiting);
  assert.deepEqual(span(waited, "gr"), ["2026-12-03T08:00", "2026-12-03T09:00"]);
  assert.equal(stageOf(waited, "gr").readyAt, at("2026-12-03T08:00:00"));
  assert.equal(stageOf(waited, "gr").state, "risk");
  const gr = P.capacityLoad(waited, waiting, { weeks: 2 }).rows.find((item) => item.laneId === "B");
  assert.deepEqual(gr.cells.map((cell) => cell.loadHours), [0, 1]);
});

test("capacityLoad: the bottleneck is the highest 4-week load, ties go to more overload hours, OT needed = overload / units rounded up to 0.5 h, no load = null", () => {
  const orders = [1, 2, 3].map((n) => order(`O${n}`, FAR));
  // X: 96 ชม. ไม่มีกำหนด = 50% ไม่เกิน · Y: 72 ชม. กำหนดวันนี้ + 24 ชม. ไม่มีกำหนด = 50% และเกินกำลังสัปดาห์แรก 24 ชม.
  const items = [["SEY", "X"], ["SEX", "Y"]];
  const jobs = [
    job("O1", "GR", "SEY", 2880, { id: "x1" }),
    job("O2", "GR", "SEX", 1440, { id: "y1", dueAt: at("2026-11-23T00:00:00") }), job("O3", "GR", "SEX", 480, { id: "y2" }),
  ];
  const input = base({ orders, jobs, capacity: capacity([{ id: "X" }, { id: "Y" }], items) });
  const load = P.capacityLoad(P.buildSchedule(input), input);
  assert.deepEqual(["X", "Y"].map((id) => load.rows.find((row) => row.laneId === id).cells.slice(0, 4).map((cell) => cell.loadHours)), [[48, 48, 0, 0], [72, 24, 0, 0]]);
  assert.deepEqual(load.bottleneck, { laneId: "Y", pct: 50, overloadHours: 24, otNeeded: 24 });
  // 3 เครื่อง · 8 งาน งานละ 20 ชม. กำหนดวันนี้: 160 ชม. ในสัปดาห์แรก กำลัง 144 → เกิน 16 ÷ 3 = 5.33 → 5.5
  const many = base({
    orders: [order("M", FAR)], jobs: Array.from({ length: 8 }, (_, index) => job("M", "PK", "FGX", 200, { id: `m${index}`, dueAt: at("2026-11-23T00:00:00") })),
    capacity: capacity([{ id: "PKL", dept: "PK", units: 3 }], [["FGX", "PKL", "PK"]]),
  });
  const packed = P.capacityLoad(P.buildSchedule(many), many);
  assert.deepEqual(packed.rows.find((row) => row.laneId === "PKL").cells[0].loadHours, 160);
  assert.deepEqual(packed.bottleneck, { laneId: "PKL", pct: Math.round((160 / (144 * 4)) * 1000) / 10, overloadHours: 16, otNeeded: 5.5 });
  // ช่องทาง "ยังไม่ระบุกลุ่มเครื่อง" เป็นแถว 1 เครื่อง และเป็นคอขวดได้
  const loose = base({ orders: [order("L", FAR)], jobs: [job("L", "GR", "NOT", 10, { id: "n1" })], capacity: capacity([{ id: "X", units: 4 }], items) });
  const looseLoad = P.capacityLoad(P.buildSchedule(loose), loose, { weeks: 2 });
  assert.deepEqual(looseLoad.rows.find((row) => row.laneId === "GR:none").cells.map((cell) => [cell.loadHours, cell.availableHours]), [[16, 48], [0, 48]]);
  assert.equal(looseLoad.bottleneck.laneId, "GR:none");
  assert.equal(P.capacityLoad(P.buildSchedule(base()), base()).bottleneck, null);
  assert.doesNotThrow(() => P.capacityLoad(null, null));
  assert.doesNotThrow(() => P.capacityLoad({ now: MON_8, lanes: [null, { id: "q", units: "x" }], stages: [null, { laneId: "q", hours: "x" }] }, { capacity: "bad" }, { weeks: "x", from: "bad" }));
});

test("machine groups performance: 900 jobs over three groups and the unassigned lane schedule quickly and no unit ever runs two jobs at once", () => {
  const orders = [];
  const jobs = [];
  for (let index = 0; index < 200; index += 1) orders.push(order(`P${String(index).padStart(3, "0")}`, at("2026-12-01T00:00:00") + index * 86400000));
  const items = [["SEY", "G1", 90], ["SEX", "G2", 120], ["FGX", "G3", 40], ["NOT", null, 10]];
  for (let index = 0; index < 900; index += 1) {
    const [itemCode, , qty] = items[index % items.length];
    jobs.push(job(orders[index % 200].id, "GR", itemCode, qty, { id: `pg-${index}`, createdAt: index }));
  }
  const cap = capacity([{ id: "G1", units: 3 }, { id: "G2", units: 2 }, { id: "G3", units: 1 }], items.filter((row) => row[1]).map(([code, id]) => [code, id]), [["G1", "2026-11-24", 3], ["G2", "2026-11-29", 8]]);
  const input = base({ orders, jobs, capacity: cap });
  const started = Date.now();
  const result = P.buildSchedule(input);
  const load = P.capacityLoad(result, input, { weeks: 12 });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 3000, `${elapsed} ms`);
  const byUnit = new Map();
  for (const stage of result.stages.filter((row) => row.dept === "GR")) {
    const key = `${stage.laneId}#${stage.unit}`;
    if (!byUnit.has(key)) byUnit.set(key, []);
    byUnit.get(key).push(stage);
  }
  assert.deepEqual([...byUnit.keys()].sort(), ["G1#1", "G1#2", "G1#3", "G2#1", "G2#2", "G3#1", "GR:none#null"]);
  for (const [key, list] of byUnit) {
    list.sort((a, b) => a.plannedStart - b.plannedStart);
    for (let index = 1; index < list.length; index += 1) assert.ok(list[index].plannedStart >= list[index - 1].plannedFinish, `${key} overlap at ${index}`);
  }
  assert.equal(load.rows.length, result.lanes.length);
  assert.ok(load.rows.every((row) => row.cells.length === 12));
  assert.ok(load.bottleneck !== null);
});

// ---------- เฟส 4 M1: วัตถุดิบไม่พอ ----------
const shortStage = (id, extra = {}) => ({
  id, jobId: id, orderId: "O", dept: "RB", itemCode: "X", name: id, kind: "RB", uom: "rod", synthetic: false, status: "queued", done: false, hold: false,
  qtyPlanned: 10, qtyDone: 0, qtyReject: 0, actualStart: null, plannedStart: MON_8, ...extra,
});

test("materialShortages: the job that starts earlier gets the stock first, dates are never moved", () => {
  const result = { stages: [shortStage("B", { plannedStart: MON_8 + 3600000 }), shortStage("A", { plannedStart: MON_8 })] };
  const before = JSON.stringify(result);
  const marks = P.materialShortages(result, [{
    kind: "chemical", onHand: [{ code: "M1", qty: 5 }],
    needs: [{ jobId: "B", code: "M1", name: "สาร 1", uom: "kg", qty: 4 }, { jobId: "A", code: "M1", name: "สาร 1", uom: "kg", qty: 3 }],
  }]);
  assert.deepEqual(Object.keys(marks), ["B"], "A starts first and is fully covered");
  assert.deepEqual(marks.B, [{ kind: "chemical", code: "M1", name: "สาร 1", uom: "kg", need: 4, available: 2, short: 2 }]);
  assert.equal(JSON.stringify(result), before, "the schedule is not changed");
});

test("materialShortages: a started job takes its remaining need first and is never marked; issued stock is not counted again", () => {
  // งาน ST ที่เบิกไปแล้ว 6 จาก 10: เหลือ 4 · สต็อก 5 (หลังเบิก) → งานที่ยังไม่เริ่มได้ 1
  const started = shortStage("S1", { dept: "ST", kind: "PURCHASED", itemCode: "P1", uom: "pcs", status: "in_progress", qtyDone: 6, plannedStart: MON_8 + 7200000 });
  const waiting = shortStage("S2", { dept: "ST", kind: "PURCHASED", itemCode: "P1", uom: "pcs", qtyPlanned: 3, plannedStart: MON_8 });
  const result = { stages: [started, waiting] };
  assert.deepEqual(P.partNeeds(result).map((need) => [need.jobId, need.qty]), [["S1", 4], ["S2", 3]]);
  const marks = P.materialShortages(result, [{ kind: "part", onHand: [{ code: "P1", qty: 5 }], needs: P.partNeeds(result) }]);
  assert.deepEqual(Object.keys(marks), ["S2"]);
  assert.deepEqual(marks.S2[0], { kind: "part", code: "P1", name: "S2", uom: "pcs", need: 3, available: 1, short: 2 });
  // งานที่เสร็จแล้วไม่ต้องการอีก
  assert.deepEqual(P.partNeeds({ stages: [{ ...started, done: true }] }), []);
});

test("materialShortages: no stock data gives no mark; a code missing from a loaded list counts as zero", () => {
  const result = { stages: [shortStage("A")] };
  const needs = [{ jobId: "A", code: "M9", name: "สาร 9", uom: "kg", qty: 1 }];
  assert.deepEqual(P.materialShortages(result, [{ kind: "chemical", onHand: null, needs }]), {});
  assert.deepEqual(P.materialShortages(result, [{ kind: "chemical", onHand: [], needs }]), {});
  assert.deepEqual(P.materialShortages(result, null), {});
  assert.deepEqual(P.materialShortages(result, [{ kind: "chemical", onHand: [{ code: "M1", qty: 50 }], needs }]).A,
    [{ kind: "chemical", code: "M9", name: "สาร 9", uom: "kg", need: 1, available: 0, short: 1 }]);
});

test("materialShortages: needs without a job in the schedule (an unlinked WO) are served first; held and synthetic stages are not marked", () => {
  const result = { stages: [shortStage("A"), shortStage("H", { status: "hold", hold: true, plannedStart: MON_8 - 3600000 })] };
  const marks = P.materialShortages(result, [{
    kind: "chemical", onHand: [{ code: "M1", qty: 10 }, { code: "M1", qty: 2 }],
    needs: [{ jobId: null, code: "M1", qty: 9 }, { jobId: "H", code: "M1", qty: 1 }, { jobId: "A", code: "M1", qty: 1.5 }, { jobId: "A", code: "M1", qty: 1 }],
  }]);
  assert.deepEqual(Object.keys(marks), ["A"]);
  assert.deepEqual(marks.A[0], { kind: "chemical", code: "M1", name: "", uom: "", need: 2.5, available: 2, short: 0.5 });
  const enough = P.materialShortages(result, [{ kind: "chemical", onHand: [{ code: "M1", qty: 100 }], needs: [{ jobId: "A", code: "M1", qty: 3 }] }]);
  assert.deepEqual(enough, {});
});

test("materialShortages: a held job that has not started takes stock at its drawn start like a queued job, so an earlier queued job is not falsely short", () => {
  // A (รอคิว) วาดก่อน H (พัก ยังไม่ลงมือ) · ของ 3 พอให้ A ครบ · H ได้ไม่ครบแต่ไม่ทำเครื่องหมาย (งานพัก) · B ที่ตามหลังได้ 0
  const result = { stages: [
    shortStage("H", { status: "hold", hold: true, plannedStart: MON_8 + 3600000 }),
    shortStage("A", { plannedStart: MON_8 }),
    shortStage("B", { plannedStart: MON_8 + 7200000 }),
  ] };
  const needs = [{ jobId: "H", code: "M1", qty: 2 }, { jobId: "A", code: "M1", qty: 3 }, { jobId: "B", code: "M1", qty: 1 }];
  const marks = P.materialShortages(result, [{ kind: "chemical", onHand: [{ code: "M1", qty: 3 }], needs }]);
  assert.deepEqual(Object.keys(marks), ["B"], "A is covered, the held job is never marked");
  assert.deepEqual(marks.B[0], { kind: "chemical", code: "M1", name: "", uom: "", need: 1, available: 0, short: 1 });
  // งานพักที่ลงมือแล้ว (มีเวลาเริ่มจริง) รับก่อนงานที่ยังไม่เริ่ม
  const startedHold = { stages: [shortStage("H", { status: "hold", hold: true, actualStart: MON_8 - 3600000, plannedStart: MON_8 + 3600000 }), shortStage("A", { plannedStart: MON_8 })] };
  const startedMarks = P.materialShortages(startedHold, [{ kind: "chemical", onHand: [{ code: "M1", qty: 3 }], needs: needs.slice(0, 2) }]);
  assert.deepEqual(startedMarks.A?.[0], { kind: "chemical", code: "M1", name: "", uom: "", need: 3, available: 1, short: 2 });
});

// ---------- งานค้างของแผนผลิต (20270220010000): ค่าที่เจ้าของแก้ได้ · วันพักยางต่อชิ้น · เวลาจริงของ RB / SR / QA · rbMinutes ของฝ่ายขาย ----------
test("settingsOf: owner values replace the constants, bad values keep the constant, rest days per item default to 4", () => {
  const plain = P.settingsOf(null);
  assert.deepEqual({ ...plain.fixedDays }, { ...P.FIXED_STAGE_DAYS });
  assert.deepEqual({ ...plain.fallbackDays }, { ...P.FALLBACK_DAYS });
  assert.equal(plain.defaultRestDays, 4);
  assert.equal(plain.restOf("RBX"), 4);
  const set = P.settingsOf({ fixedDays: { ST: 2, SR: 0.5, QA: 0, WH: 30 }, fallbackDays: { RB: 5, GR: 1.5 }, restDays: { RBX: 6, RBNW: 0 }, defaultRestDays: 4 });
  assert.deepEqual({ ...set.fixedDays }, { ST: 2, SR: 0.5, QA: 0, WH: 30 });
  assert.deepEqual({ ...set.fallbackDays }, { RB: 5, GR: 1.5, PT: 2, BG: 2, PK: 2 });
  assert.deepEqual([set.restOf("RBX"), set.restOf("RBNW"), set.restOf("OTHER")], [6, 0, 4]);
  const bad = P.settingsOf({ fixedDays: { SR: -1, QA: 0.3, WH: "x", ZZ: 3 }, fallbackDays: { RB: 31, GR: null }, defaultRestDays: 2.5, restDays: { RBX: 1.5, "": 3, RBNC: "7" } });
  assert.deepEqual({ ...bad.fixedDays }, { ...P.FIXED_STAGE_DAYS });
  assert.deepEqual({ ...bad.fallbackDays }, { ...P.FALLBACK_DAYS });
  assert.equal(bad.defaultRestDays, 4);
  assert.deepEqual([...bad.restDays], [["RBNC", 7]]);
  assert.deepEqual([...P.settingsOf({ restDays: new Map([["RBX", 2]]) }).restDays], [["RBX", 2]], "a Map works too");
});

test("settings: fixed and fallback days change the plan at once, ST uses its fixed days", () => {
  const settings = { fixedDays: { ST: 2 }, fallbackDays: { GR: 3 } };
  assert.deepEqual(P.jobHours(job("O", "GR", "NOT", 10), base({ settings })), { hours: 24, source: "fallback", reason: "no-target" });
  assert.deepEqual(P.jobHours(job("O", "ST", "BOXP", 10), base({ settings })), { hours: 16, source: "fixed", reason: "" });
  assert.equal(P.jobHours(job("O", "GR", "SEX", 120), base({ settings })).hours, 6, "a job with a standard ignores the fallback days");
  const orders = [order("O1", FAR)];
  const jobs = [job("O1", "RB", "RBX", 25, { id: "rb" }), job("O1", "GR", "SEX", 120, { id: "gr" })];
  const result = P.buildSchedule(base({ orders, jobs, settings: { fixedDays: { SR: 0.5, QA: 2, WH: 0.5 }, restDays: { RBX: 2 } } }));
  assert.deepEqual(span(result, "rb"), ["2026-11-23T08:00", "2026-11-23T09:00"]);
  assert.deepEqual(span(result, "SR:O1"), ["2026-11-23T09:00", "2026-11-23T14:00"], "ครึ่งวันทำงาน = 4 ชม. ข้ามพักเที่ยง");
  const qa = stageOf(result, "QA:O1");
  assert.deepEqual([show(qa.restStart), show(qa.restEnd), qa.restDays], ["2026-11-23T09:00", "2026-11-25T09:00", 2], "พักยางของ RBX 2 วันปฏิทิน");
  assert.deepEqual(span(result, "QA:O1"), ["2026-11-25T09:00", "2026-11-27T09:00"], "QA 2 วันทำงาน");
  assert.deepEqual(span(result, "WH:O1"), ["2026-11-27T16:00", "2026-11-28T11:00"]);
  assert.deepEqual(result.settings.fixedDays, { ST: 1, SR: 0.5, QA: 2, WH: 0.5 });
  assert.equal(result.settings.defaultRestDays, 4);
  // ชิ้นอื่นที่ตั้งวันพักไว้ไม่กระทบใบนี้ · ใบที่มีหลายชิ้น: QA รอการพักที่จบช้าสุด และ restDays = นานสุด
  const other = P.buildSchedule(base({ orders, jobs, settings: { restDays: { RBNW: 9 } } }));
  assert.equal(show(stageOf(other, "QA:O1").restEnd), "2026-11-27T09:00");
  const mixed = P.buildSchedule(base({ orders, jobs: [...jobs, job("O1", "RB", "RBNW", 10, { id: "rb2" })], settings: { restDays: { RBX: 6, RBNW: 1 } } }));
  const rbx = stageOf(mixed, "rb");
  assert.equal(stageOf(mixed, "QA:O1").restDays, 6);
  assert.equal(stageOf(mixed, "QA:O1").restEnd, Math.max(rbx.plannedFinish + 6 * 86400000, stageOf(mixed, "rb2").plannedFinish + 86400000));
});

// ผลรวมต่องาน RB รูปแบบเดียวกับ app_gantt_actuals().rod (ฐานข้อมูลคำนวณจากล็อต · ไม่มีข้อมูลรายล็อต)
const rodRow = (over = {}) => ({ srFirstAt: null, srLastAt: null, srPending: false, qaReleaseAt: null, qaBlocked: false, ...over });
const rbDoneJob = () => job("O1", "RB", "RBX", 25, { id: "rb", status: "done", qtyDone: 25, doneAt: at("2026-11-18T10:00:00"), reports: [{ at: at("2026-11-18T09:00:00"), good: 25 }] });
const iso = (local) => new Date(at(local)).toISOString();
const LATE_NOW = at("2026-12-10T09:00:00"); // นานหลังแผน QA ที่คำนวณจากเวลา (ทางเดิมจะบอกว่าเสร็จแล้ว)

test("actuals: RB starts at the first RubberFlow lot when it is earlier than the reports", () => {
  const orders = [order("O1", FAR)];
  const early = P.buildSchedule(base({ orders, jobs: [rbDoneJob()], rbLotStarts: { rb: iso("2026-11-17T13:00:00") } }));
  assert.deepEqual([show(stageOf(early, "rb").actualStart), stageOf(early, "rb").actualSource], ["2026-11-17T13:00", "rf_lot"]);
  const late = P.buildSchedule(base({ orders, jobs: [rbDoneJob()], rbLotStarts: { rb: iso("2026-11-18T09:30:00") } }));
  assert.deepEqual([show(stageOf(late, "rb").actualStart), stageOf(late, "rb").actualSource], ["2026-11-18T09:00", null], "รายงานเร็วกว่า = ใช้รายงาน");
  assert.equal(P.actualsOf(rbDoneJob(), { rbLotStarts: { rb: iso("2026-11-17T13:00:00") } }).source, "rf_lot");
  assert.equal(P.actualsOf(job("O1", "GR", "SEX", 1, { id: "rb" }), { rbLotStarts: { rb: iso("2026-11-17T13:00:00") } }).start, null, "ล็อต RubberFlow ใช้กับงาน RB เท่านั้น");
  // ทางสำรอง (ไม่มีคิวจากฐานข้อมูล): งาน RB ที่มีล็อตแล้วนับว่าเริ่ม แม้ยังไม่มีรายงาน
  const queued = P.buildSchedule(base({ orders, jobs: [job("O1", "RB", "RBX", 25, { id: "rb" })], rbLotStarts: { rb: iso("2026-11-23T07:00:00") } }));
  assert.deepEqual([stageOf(queued, "rb").state, stageOf(queued, "rb").movable, show(stageOf(queued, "rb").plannedStart)], ["progress", false, "2026-11-23T07:00"]);
});

test("rodIndex: per-job aggregates only; bad rows and unknown fields are dropped", () => {
  const index = P.rodIndex({
    rb: { srFirstAt: iso("2026-11-18T11:00:00"), srLastAt: iso("2026-11-18T16:00:00"), srPending: "yes", qaReleaseAt: "bad", qaBlocked: true, status: "held", qcResult: "fail" },
    bad: "x", "": rodRow(),
  });
  assert.deepEqual([...index.keys()], ["rb"]);
  assert.deepEqual(index.get("rb"), { srFirstAt: at("2026-11-18T11:00:00"), srLastAt: at("2026-11-18T16:00:00"), srPending: false, qaReleaseAt: null, qaBlocked: true });
  assert.equal(P.rodIndex(null).size, 0);
  assert.equal(P.rodIndex([rodRow()]).size, 0, "a list is not the aggregate shape");
});

test("actuals: SR from the first and last receipt; QA done at the release time (the QA accept time of a held lot or the rest days after a pass)", () => {
  const orders = [order("O1", FAR)];
  // ฐานข้อมูลคำนวณแล้ว: ล็อตที่กักแล้วหัวหน้า QA รับเมื่อ 21 11:00 ปล่อยช้าสุด
  const rod = { rb: rodRow({ srFirstAt: iso("2026-11-18T11:00:00"), srLastAt: iso("2026-11-18T16:00:00"), qaReleaseAt: iso("2026-11-21T11:00:00") }) };
  const input = base({ orders, jobs: [rbDoneJob(), job("O1", "GR", "SEX", 120, { id: "gr" })], rod, settings: { restDays: { RBX: 3 } } });
  const result = P.buildSchedule(input);
  const sr = stageOf(result, "SR:O1");
  assert.deepEqual([show(sr.actualStart), show(sr.actualFinish), sr.actualSource, sr.done], ["2026-11-18T11:00", "2026-11-18T16:00", "rod_receive", true]);
  assert.deepEqual(span(result, "SR:O1"), ["2026-11-18T11:00", "2026-11-18T16:00"]);
  const qa = stageOf(result, "QA:O1");
  assert.deepEqual([show(qa.actualStart), show(qa.actualFinish), qa.actualSource, qa.done, qa.state], ["2026-11-21T11:00", "2026-11-21T11:00", "qa_release", true, "done"]);
  assert.deepEqual(span(result, "gr"), ["2026-11-23T08:00", "2026-11-23T15:00"], "GR เริ่มได้ทันทีหลัง QA ปล่อยจริง");
  // ยังไม่ถึงเวลาปล่อย (อนาคต): QA ยังไม่เสร็จ แผนเสร็จไม่ก่อนเวลาปล่อย
  const midway = P.buildSchedule({ ...input, now: at("2026-11-20T08:00:00") });
  const open = stageOf(midway, "QA:O1");
  assert.deepEqual([open.actualFinish, open.actualSource, open.done], [null, null, false]);
  assert.ok(open.plannedFinish >= at("2026-11-21T11:00:00"));
});

test("actuals: a held lot without a QA decision keeps QA open long after the planned finish, and GR waits for now", () => {
  const orders = [order("O1", FAR)];
  const jobs = [rbDoneJob(), job("O1", "GR", "SEX", 120, { id: "gr" })];
  const inferred = P.buildSchedule(base({ now: LATE_NOW, orders, jobs }));
  assert.equal(stageOf(inferred, "QA:O1").done, true, "ทางเดิม (ไม่มีข้อมูลจริง): เวลาผ่านไปแล้ว = เสร็จ");
  const rod = { rb: rodRow({ srFirstAt: iso("2026-11-18T11:00:00"), srLastAt: iso("2026-11-18T15:00:00"), qaBlocked: true }) };
  const held = P.buildSchedule(base({ now: LATE_NOW, orders, jobs, rod }));
  const qa = stageOf(held, "QA:O1");
  assert.deepEqual([qa.done, qa.actualFinish, qa.actualSource], [false, null, null]);
  assert.ok(qa.plannedFinish >= LATE_NOW, "แผนเสร็จของ QA ไม่ก่อนตอนนี้");
  assert.equal(stageOf(held, "SR:O1").done, true, "SR รับครบแล้ว");
  assert.ok(stageOf(held, "gr").plannedStart >= LATE_NOW, "GR ไม่เริ่มก่อนตอนนี้");
  assert.ok(stageOf(held, "gr").plannedStart >= qa.plannedFinish, "GR รอ QA");
});

test("actuals: a passed lot still resting, or every lot scrapped / returned, is not released", () => {
  const orders = [order("O1", FAR)];
  const jobs = [rbDoneJob(), job("O1", "GR", "SEX", 120, { id: "gr" })];
  const restingUntil = LATE_NOW + 2 * 86400000;
  const resting = P.buildSchedule(base({ now: LATE_NOW, orders, jobs, rod: { rb: rodRow({ srFirstAt: iso("2026-12-08T11:00:00"), srLastAt: iso("2026-12-08T11:00:00"), qaReleaseAt: new Date(restingUntil).toISOString() }) } }));
  const qa = stageOf(resting, "QA:O1");
  assert.deepEqual([qa.done, qa.actualFinish], [false, null]);
  assert.ok(qa.plannedFinish >= restingUntil, "แผนเสร็จไม่ก่อนเวลาที่พักยางครบ");
  assert.ok(stageOf(resting, "gr").plannedStart >= restingUntil);
  const gone = P.buildSchedule(base({ now: LATE_NOW, orders, jobs, rod: { rb: rodRow({ srFirstAt: iso("2026-11-18T11:00:00"), srLastAt: iso("2026-11-18T12:00:00"), qaBlocked: true }) } }));
  assert.deepEqual([stageOf(gone, "QA:O1").done, stageOf(gone, "QA:O1").actualFinish], [false, null], "ทุกล็อตถูกคืน / ทิ้ง = ยังไม่มียางให้ GR");
  assert.ok(stageOf(gone, "QA:O1").plannedFinish >= LATE_NOW);
});

test("actuals: a lot SR has not received keeps SR (and QA) open even when the time says done", () => {
  const orders = [order("O1", FAR)];
  const jobs = [rbDoneJob(), job("O1", "GR", "SEX", 120, { id: "gr" })];
  const rod = { rb: rodRow({ srFirstAt: iso("2026-11-18T11:00:00"), srLastAt: iso("2026-11-18T12:00:00"), srPending: true, qaReleaseAt: iso("2026-11-21T11:00:00") }) };
  const result = P.buildSchedule(base({ now: LATE_NOW, orders, jobs, rod }));
  const sr = stageOf(result, "SR:O1");
  assert.deepEqual([sr.done, sr.actualFinish, show(sr.actualStart), sr.actualSource], [false, null, "2026-11-18T11:00", "rod_receive"]);
  assert.ok(sr.plannedFinish >= LATE_NOW);
  assert.equal(stageOf(result, "QA:O1").done, false, "QA รอ SR");
  assert.ok(stageOf(result, "gr").plannedStart >= LATE_NOW);
});

test("actuals: an order with several rubber items waits for every RB job before QA is done", () => {
  const orders = [order("O1", FAR)];
  const rb2 = job("O1", "RB", "RBNW", 10, { id: "rb2", status: "done", qtyDone: 10, doneAt: at("2026-11-18T11:00:00") });
  const jobs = [rbDoneJob(), rb2, job("O1", "GR", "SEX", 120, { id: "gr" })];
  const released = rodRow({ srFirstAt: iso("2026-11-18T11:00:00"), srLastAt: iso("2026-11-18T12:00:00"), qaReleaseAt: iso("2026-11-21T11:00:00") });
  const waiting = P.buildSchedule(base({ now: LATE_NOW, orders, jobs, rod: { rb: released, rb2: rodRow({ srFirstAt: iso("2026-11-18T13:00:00"), srLastAt: iso("2026-11-18T13:00:00"), qaBlocked: true }) } }));
  const qa = stageOf(waiting, "QA:O1");
  assert.deepEqual([qa.done, show(qa.actualStart), qa.actualFinish, qa.actualSource], [false, "2026-11-21T11:00", null, "qa_release"], "งานแรกปล่อยแล้ว งานที่สองยังติด");
  assert.ok(qa.plannedFinish >= LATE_NOW);
  const both = P.buildSchedule(base({ now: LATE_NOW, orders, jobs, rod: { rb: released, rb2: rodRow({ srFirstAt: iso("2026-11-18T13:00:00"), srLastAt: iso("2026-11-18T14:00:00"), qaReleaseAt: iso("2026-11-22T09:00:00") }) } }));
  const done = stageOf(both, "QA:O1");
  assert.deepEqual([done.done, show(done.actualStart), show(done.actualFinish)], [true, "2026-11-21T11:00", "2026-11-22T09:00"], "เสร็จเมื่องานสุดท้ายปล่อย");
  assert.deepEqual([show(stageOf(both, "SR:O1").actualFinish), stageOf(both, "SR:O1").done], ["2026-11-18T14:00", true]);
});

test("actuals: SR is not finished while RB is still running; no rod data = the phase 1 inference", () => {
  const orders = [order("O1", FAR)];
  const running = job("O1", "RB", "RBX", 50, { id: "rb", status: "in_progress", qtyDone: 25, reports: [{ at: at("2026-11-20T09:00:00"), good: 25 }] });
  const rod = { rb: rodRow({ srFirstAt: iso("2026-11-20T15:00:00"), srLastAt: iso("2026-11-20T15:00:00"), qaReleaseAt: iso("2026-11-24T15:00:00") }) };
  const result = P.buildSchedule(base({ orders, jobs: [running], rod }));
  const sr = stageOf(result, "SR:O1");
  assert.deepEqual([show(sr.actualStart), sr.actualFinish, sr.done, sr.state, show(sr.plannedStart)], ["2026-11-20T15:00", null, false, "progress", "2026-11-20T15:00"]);
  assert.ok(sr.plannedFinish >= stageOf(result, "rb").plannedFinish, "SR จบหลัง RB ที่เหลือ");
  assert.equal(stageOf(result, "QA:O1").actualSource, null, "ล็อตผ่านแต่ยังพักไม่ครบ");
  const without = P.buildSchedule(base({ orders, jobs: [running] }));
  assert.deepEqual([stageOf(without, "SR:O1").actualStart, stageOf(without, "SR:O1").actualSource, stageOf(without, "QA:O1").actualSource], [null, null, null]);
  const ignored = P.buildSchedule(base({ orders, jobs: [running], rod: { rb: "x", other: rodRow({ srFirstAt: iso("2026-11-20T15:00:00") }) } }));
  assert.equal(stageOf(ignored, "SR:O1").actualStart, null, "แถวผิดรูป / งานอื่นไม่นับ");
});

test("rbMinutes (sales forecast inputs): standard minutes of the whole job when the item is unknown, null falls back", () => {
  const input = base({ items: [], boms: [], compounds: [], recipes: null, standards: null });
  assert.deepEqual(P.jobHours(job("O", "RB", "RBQ", 50, { rbMinutes: 120 }), input), { hours: 2, source: "standard", reason: "" });
  assert.equal(P.jobHours(job("O", "RB", "RBQ", 50, { rbMinutes: 120, qtyDone: 25, status: "in_progress" }), input).hours, 1);
  assert.deepEqual(P.jobHours(job("O", "RB", "RBQ", 50, { rbMinutes: null }), input), { hours: 32, source: "fallback", reason: "no-standard" });
  assert.deepEqual(P.jobHours(job("O", "RB", "RBQ", 50), input), { hours: 32, source: "fallback", reason: "no-access" }, "ไม่มี rbMinutes = ทางเดิม");
  assert.equal(P.jobHours(job("O", "RB", "RBX", 50, { rbMinutes: 999 }), base()).hours, 2, "ชิ้นที่หน้ารู้จัก = ทางเดิม (สูตร + เวลามาตรฐาน)");
});
