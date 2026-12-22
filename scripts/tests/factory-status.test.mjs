import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// กระดานสถานะ (B) / ผังสายการผลิต (C): ตัวคำนวณสถานะต่อใบ × แผนก (modules/factory-status.js) และตัววาด (modules/factory-board-pages.js)
// ข้อมูลทดสอบ = ชุดสาธิตของ modules/bom-seed.js (+ ปรับเฉพาะจุดที่ทดสอบ) · ใบสมมติ 300 ใบสร้างด้วย scripts/pilot-harness-flow-demo.mjs
const require = createRequire(import.meta.url);
globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
const seed = require("../../modules/bom-seed.js");
const S = require("../../modules/factory-status.js");
const B = require("../../modules/factory-board-pages.js");
const { addFlowDemo } = await import("../pilot-harness-flow-demo.mjs");

const NOW = Date.parse("2026-12-21T10:00:00+07:00");
const DAY = 86400000;
const fresh = () => seed.buildSeed(NOW, { costTargets: true, gantt: true, sales: true });
const emp = (dept, role = "employee") => ({ department: { code: dept }, role: { code: role } });
const nodeOf = (model, orderId, dept) => model.orders.find((row) => row.id === orderId).depts[dept];

test("view access: planners, managers, heads and sales see B / C; ordinary staff keep the Gantt only; sales never get the Gantt", () => {
  for (const who of [emp("PP"), emp("FT", "admin"), emp("XX", "general_manager"), emp("XX", "factory_manager"), emp("XX", "assistant_factory_manager")]) assert.deepEqual({ ...S.access(who) }, { board: true, gantt: true, boardOnly: false, kind: "planner" });
  for (const dept of ["GR", "HR", "QA", "MT"]) for (const role of ["department_manager", "assistant_department_manager"]) assert.equal(S.access(emp(dept, role)).board, true, `${dept} ${role}`);
  for (const dept of ["SA", "EX"]) for (const role of ["employee", "staff", "department_manager"]) assert.deepEqual({ ...S.access(emp(dept, role)) }, { board: true, gantt: false, boardOnly: true, kind: "sales" });
  for (const dept of ["GR", "PT", "BG", "PK", "ST", "SR", "QA", "WH", "RB", "HR"]) assert.deepEqual({ ...S.access(emp(dept)) }, { board: false, gantt: true, boardOnly: false, kind: "staff" });
  assert.equal(S.canViewBoard(null), false);
  assert.equal(S.access(undefined).gantt, false);
});

test("due tag and the urgent rule: overdue or within 3 days of the warehouse due date", () => {
  assert.equal(S.dueTag(NOW - 2 * DAY, NOW).text, "เลยกำหนด 2 วัน");
  assert.equal(S.dueTag(NOW, NOW).text, "ส่งวันนี้");
  assert.equal(S.dueTag(NOW + DAY, NOW).text, "ส่งพรุ่งนี้");
  assert.equal(S.dueTag(NOW + 3 * DAY, NOW).urgent, true);
  assert.equal(S.dueTag(NOW + 4 * DAY, NOW).urgent, false);
  assert.equal(S.dueTag(null, NOW).urgent, false);
  const model = S.build(fresh(), { now: NOW });
  const cards = S.boardCards(model);
  const urgent = S.filterCards(cards, { urgent: true });
  assert.ok(urgent.length > 0 && urgent.length < cards.length);
  assert.ok(urgent.every((card) => card.due.days <= 3));
  assert.ok(model.orders.every((row, index, all) => index === 0 || all[index - 1].order.whDue <= row.order.whDue), "sorted by due date");
});

test("each department: sub-steps and status from the real order data", () => {
  const d = fresh();
  const model = S.build(d, { now: NOW });
  const g01 = (dept) => nodeOf(model, "DEMO-G01", dept);
  assert.deepEqual(S.DEPT_ORDER, ["ST", "RB", "SR", "QA", "GR", "PT", "BG", "PK", "WH"]);
  // ST: one sub-step, issued / planned
  assert.deepEqual(g01("ST").steps.map((step) => step.name), ["จ่ายของให้แผนกผลิต"]);
  assert.equal(g01("ST").status, "ne");
  // RB without RubberFlow data: neutral, never faked
  assert.equal(g01("RB").noData, true);
  assert.equal(g01("RB").status, "ne");
  assert.equal(g01("RB").pctEqual, 0);
  // not involved: PT in an order that has no PT job
  assert.equal(g01("PT").involved, false);
  // GR: steps from the plan + a hand-over step, one group per job; PT shows its plan steps
  const o26001 = (dept) => nodeOf(model, "DEMO-26001", dept);
  assert.ok(o26001("GR").groups.length >= 1);
  assert.equal(o26001("GR").steps.at(-1).name, "ส่งให้ PK");
  assert.equal(o26001("PT").steps.at(-1).name, "ส่งให้ PK");
  // PT finished its steps but 4 pieces are still at PT: waiting to be sent = action needed (wa), never 100%
  assert.equal(o26001("PT").status, "wa");
  assert.match(o26001("PT").problem, /รอส่งให้ PK/);
  assert.ok(o26001("PT").pctEqual < 100 && o26001("PT").pctEqual > 50);
  // held job = trouble with the hold reason; GR waiting for rods the store cannot give = trouble
  assert.equal(o26001("BG").status, "da");
  assert.match(o26001("BG").problem, /พักงาน: รอผ้าตาข่ายล็อตใหม่/);
  assert.equal(o26001("GR").status, "da");
  assert.match(o26001("GR").problem, /ในคลังไม่พอ/);
  assert.equal(o26001("SR").status, "da");
  // PK: what GR / PT / BG sent but PK has not received = action needed
  assert.equal(o26001("PK").status, "wa");
  assert.match(o26001("PK").problem, /รอ PK รับ/);
  // WH: PK sent 20 of order 26008 and WH has not received it
  const wh = nodeOf(model, "DEMO-26006", "WH");
  assert.deepEqual(wh.steps.map((step) => step.name), ["รับจาก PK", "ส่งมอบลูกค้า"]);
  assert.equal(wh.status, "wa");
});

test("SR / QA / WH: waiting to be pressed = wa, held lots = da, everything done = ok", () => {
  const d = fresh();
  const order = "DEMO-26006";
  let model = S.build(d, { now: NOW });
  // pending lots wait for SR to receive (wa); stock short for GR is trouble on the second step
  const sr = nodeOf(model, order, "SR");
  assert.deepEqual(sr.steps.map((step) => [step.name, step.status]), [["รับยางเข้าคลัง", "wa"], ["จ่ายให้ GR", "da"]]);
  assert.match(sr.steps[0].problem, /รอ SR รับเข้าคลัง/);
  assert.match(sr.steps[1].problem, /ยางในคลังไม่พอ/);
  assert.equal(sr.status, "da", "trouble outranks action needed");
  // a held rod lot of the order: QA trouble, naming the lot
  assert.equal(nodeOf(model, order, "QA").status, "da");
  assert.match(nodeOf(model, order, "QA").problem, /FN-20261219-105 ถูกกัก/);
  // WH: PK sent and WH has not received
  assert.equal(nodeOf(model, order, "WH").status, "wa");
  assert.match(nodeOf(model, order, "WH").problem, /รอ WH รับเข้าคลัง/);
  // QA decides the held lot and SR receives the pending ones: no trouble and nothing to press at QA / SR step 1
  for (const lot of d.rodLots.filter((row) => row.orderId === order && row.status !== "stored")) { lot.status = "stored"; lot.qtyReceived = lot.qtySent; lot.location = "A-01"; }
  model = S.build(d, { now: NOW });
  assert.notEqual(nodeOf(model, order, "QA").status, "da");
  assert.equal(nodeOf(model, order, "SR").steps[0].status, "ok");
  assert.equal(nodeOf(model, order, "SR").steps[0].done, nodeOf(model, order, "SR").steps[0].total);
});

test("RB: the four RubberFlow stages from the linked work order; held lot = trouble; no link = note, no RubberFlow data = noData", () => {
  const d = fresh();
  const job = d.jobs.find((row) => row.dept === "RB" && row.orderId === "DEMO-26001");
  job.externalRef = { woId: "WO-T" };
  const rf = { orders: [{ id: "WO-T", targetKg: 100, targetQty: 56, uom: "rod" }], lots: [
    { id: "MX-1", orderId: "WO-T", stage: "mixing", goodQty: 100, qc: "pass" },
    { id: "EX-1", orderId: "WO-T", stage: "extrusion", goodQty: 28, qc: "pass" },
    { id: "CU-1", orderId: "WO-T", stage: "curing", goodQty: 14, qc: "hold" },
  ] };
  const node = nodeOf(S.build(d, { now: NOW, rf }), "DEMO-26001", "RB");
  assert.deepEqual(node.steps.map((step) => step.name), ["ผสมยาง", "ฉีดขึ้นรูป", "อบ HCM", "ส่งมอบและบรรจุ"]);
  assert.deepEqual(node.steps.map((step) => step.status), ["ok", "in", "da", "ne"]);
  assert.equal(node.status, "da");
  assert.match(node.problem, /CU-1/);
  assert.equal(node.steps[1].done, 28);
  // no link to a work order: honest note
  job.externalRef = null;
  const unlinked = nodeOf(S.build(d, { now: NOW, rf }), "DEMO-26001", "RB");
  assert.equal(unlinked.noData, false);
  assert.match(unlinked.steps[0].note, /ยังไม่มีใบผลิตใน RubberFlow/);
  assert.equal(nodeOf(S.build(d, { now: NOW }), "DEMO-26001", "RB").noData, true);
});

test("percent: equal-weight and standard-time weighted differ when step times differ; weighted flags steps without a standard", () => {
  const steps = [S.makeStep("a", 10, 10, "ชิ้น", { weight: 10 }), S.makeStep("b", 0, 10, "ชิ้น", { weight: 90 })];
  assert.equal(S.meanRatio(steps), 0.5);
  assert.equal(Math.round(S.weightedRatio(steps).ratio * 100), 10);
  assert.equal(S.weightedRatio(steps).approx, false);
  const partial = [S.makeStep("a", 10, 10, "ชิ้น", { weight: 30 }), S.makeStep("b", 0, 10, "ชิ้น")];
  const result = S.weightedRatio(partial);
  assert.equal(result.approx, true);
  assert.deepEqual(result.missing, ["b"]);
  assert.equal(result.ratio, 0.5, "the unknown step takes the mean weight");
  // hand-over steps carry no time
  assert.equal(S.weightedRatio([S.makeStep("a", 5, 10, "ชิ้น", { weight: 10 }), S.makeStep("send", 0, 10, "ชิ้น", { weight: 0 })]).ratio, 0.5);
  // on real data the two methods can differ and both stay within 0..100, 100 only when done
  const d = fresh();
  const model = S.build(d, { now: NOW });
  const pt = nodeOf(model, "DEMO-G03", "PT");
  assert.ok(pt.pctEqual > 0 && pt.pctWeighted > 0 && pt.pctEqual < 100 && pt.pctWeighted < 100);
  for (const row of model.orders) for (const dept of S.DEPT_ORDER) {
    const node = row.depts[dept];
    for (const value of [node.pctEqual, node.pctWeighted]) { assert.ok(value >= 0 && value <= 100); if (value === 100) assert.equal(node.status, "ok"); }
  }
  const cards = (method) => S.boardCards(model, method);
  assert.equal(cards("wt").length, cards("eq").length);
  assert.ok(cards("wt").some((card, index) => card.pct !== cards("eq")[index].pct), "the switch changes at least one percent");
  assert.ok(cards("eq").every((card) => card.approx === false), "approx is only shown for the weighted method");
});

test("board: counts stack (status x department x urgent x search) and match the filtered list", () => {
  const model = S.build(fresh(), { now: NOW });
  const cards = S.boardCards(model);
  const counts = S.cardCounts(cards, { status: "all", dept: "all", urgent: false });
  assert.equal(counts.status.all, cards.length);
  assert.equal(S.STATUS_ORDER.reduce((sum, id) => sum + counts.status[id], 0), cards.length);
  assert.equal(S.DEPT_ORDER.reduce((sum, id) => sum + counts.dept[id], 0), cards.length);
  const filtered = S.cardCounts(cards, { status: "da", dept: "GR", urgent: false });
  assert.equal(S.filterCards(cards, { status: "da", dept: "GR" }).length, filtered.status.da);
  assert.equal(S.filterCards(cards, { status: "da", dept: "GR" }).length, filtered.dept.GR);
  assert.ok(S.filterCards(cards, { q: "demo-g03" }).every((card) => card.orderId === "DEMO-G03"));
  assert.ok(cards.every((card) => card.dept !== "RB"), "RB without RubberFlow data has no cards");
});

test("flow: problem points headline and filter", () => {
  const model = S.build(fresh(), { now: NOW });
  const points = S.problemPoints(model);
  assert.ok(points.count > 0);
  assert.equal(points.points.length, points.count);
  assert.ok(points.depts.every((dept) => S.DEPT_ORDER.includes(dept)));
  assert.ok(S.filterFlow(model, { f: "da" }).every((row) => S.DEPT_ORDER.some((dept) => row.depts[dept].status === "da")));
  assert.deepEqual(S.filterFlow(model, { q: "DEMO-G0" }).map((row) => row.id).sort(), model.orders.filter((row) => row.id.startsWith("DEMO-G0")).map((row) => row.id).sort());
});

test("scale: 300 generated orders build, filter and render within a time bound and are paged", () => {
  const d = fresh();
  addFlowDemo(d, NOW, 300);
  assert.equal(d.orders.filter((order) => order.id.startsWith("FLOW-")).length, 300);
  const started = performance.now();
  const model = S.build(d, { now: NOW });
  const cards = S.boardCards(model);
  S.cardCounts(cards, { status: "da" });
  const built = performance.now() - started;
  assert.ok(model.orders.length >= 300);
  assert.ok(built < 4000, `build + cards took ${Math.round(built)} ms`);
  const statuses = new Set(cards.map((card) => card.status));
  for (const id of ["da", "wa", "in", "ne", "ok"]) assert.ok(statuses.has(id), `the demo has ${id}`);
  const get = (name) => ({ bs: "all" })[name] ?? null;
  const t2 = performance.now();
  const board = B.render({ view: "board", filters: { q: "", raw: {} }, urlFor: (over) => `#/pp?${new URLSearchParams(Object.entries(over).filter(([, v]) => v))}`, get, data: d, rules: globalThis.MNP_BOM_RULES, now: NOW });
  const flow = B.render({ view: "flow", filters: { q: "", raw: {} }, urlFor: () => "#/x", get: () => null, data: d, rules: globalThis.MNP_BOM_RULES, now: NOW });
  assert.ok(performance.now() - t2 < 6000);
  assert.equal((board.html.match(/class="fb-card /g) ?? []).length, B.CARD_PAGE, "one page of cards");
  assert.match(board.html, /แสดงเพิ่ม \(อีก \d+ งาน\)/);
  assert.equal((flow.html.match(/class="fb-ord"/g) ?? []).length, B.FLOW_PAGE, "one page of order sections");
  assert.match(flow.html, /แสดงเพิ่ม \(อีก \d+ ใบ\)/);
});

test("rendering: board has the status buttons with icon + label + count, department chips, the urgent button; flow has tiles, tube and the % switch; values are escaped", () => {
  const d = fresh();
  d.orders.find((order) => order.id === "DEMO-G01").customer = '<img src=x onerror="alert(1)">';
  const env = { filters: { q: "", raw: {} }, urlFor: (over) => `#/pp?${new URLSearchParams(Object.entries(over).filter(([, v]) => v))}`, data: d, rules: globalThis.MNP_BOM_RULES, now: NOW, deptHref: (dept) => (dept === "GR" ? "#/gr" : null) };
  const board = B.render({ ...env, view: "board", get: () => null }).html;
  for (const label of ["ติดปัญหา", "ต้องจัดการ", "กำลังทำ", "รอ", "เสร็จ", "ทั้งหมด"]) assert.ok(board.includes(label), label);
  assert.equal((board.match(/class="fb-st is-/g) ?? []).length, 6);
  assert.equal((board.match(/class="fb-dc"/g) ?? []).length + (board.match(/class="fb-dc" data-dept-code/g) ?? []).length >= 9, true);
  assert.match(board, /เฉพาะงานด่วน/);
  assert.match(board, /<h2 class="fb-head">ติดปัญหา \d+ งาน<\/h2>/);
  assert.match(board, /href="#\/gr"/, "go link only where the user can open the module");
  assert.doesNotMatch(board, /href="#\/(st|sr|qa|pt|bg|pk|wh)"/);
  assert.doesNotMatch(board, /<img src=x/);
  assert.doesNotMatch(board, /<script|onclick=|onerror="/);
  const all = B.render({ ...env, view: "board", get: (name) => ({ bs: "all", bn: "600" })[name] ?? null }).html;
  assert.ok(all.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"), "customer names are escaped");
  const flow = B.render({ ...env, view: "flow", get: () => null }).html;
  assert.match(flow, /class="fb-tube" style="--p:\d+%"/);
  assert.match(flow, /data-fb-method="eq"/);
  assert.match(flow, /data-fb-method="wt"/);
  assert.match(flow, /ติดปัญหา \d+ จุด ที่แผนก/);
  assert.equal((flow.match(/data-fb-tile data-order="DEMO-G03"/g) ?? []).length, S.build(d, { now: NOW }).orders.find((row) => row.id === "DEMO-G03") ? 8 : 0);
  assert.match(flow, /ไม่มีงาน/);
  assert.match(flow, /ไม่มีข้อมูล/, "RB without RubberFlow data is neutral");
});

test("params: default status is trouble, the method comes from the URL then storage, unknown values fall back", () => {
  const get = (query) => (name) => new URLSearchParams(query).get(name);
  assert.equal(B.readParams(get("")).status, "da");
  assert.equal(B.readParams(get("bs=all")).status, "all");
  assert.equal(B.readParams(get("bs=zzz")).status, "da");
  assert.equal(B.readParams(get("bd=GR&bu=1")).dept, "GR");
  assert.equal(B.readParams(get("bd=XX")).dept, "all");
  assert.equal(B.readParams(get("bu=1")).urgent, true);
  assert.equal(B.readParams(get("")).method, "eq");
  const storage = { getItem: () => "wt" };
  assert.equal(B.readParams(get(""), storage).method, "wt");
  assert.equal(B.readParams(get("cm=eq"), storage).method, "eq", "the URL wins over storage");
  assert.equal(B.readParams(get("bn=99999")).shown, B.CARD_MAX);
  assert.equal(B.readParams(get("bn=-4")).shown, B.CARD_PAGE);
});

test("notify: a missing RPC, a duplicate and a success give distinct results (client call app_gantt_notify_dept)", async () => {
  const D = require("../../modules/gantt-data.js");
  const calls = [];
  const api = D.createGanttData({ rpc: async (name, args) => { calls.push([name, args]); return { data: { ok: true, duplicate: calls.length > 1 }, error: null }; } });
  assert.deepEqual(await api.notifyFactory({ orderId: "DEMO-26001", dept: "GR" }), { ok: true, duplicate: false });
  assert.deepEqual(calls[0], ["app_gantt_notify_dept", { p_order: "DEMO-26001", p_dept: "GR" }]);
  assert.deepEqual(await api.notifyFactory({ orderId: "DEMO-26001", dept: "GR" }), { ok: true, duplicate: true });
  assert.equal((await api.notifyFactory({ orderId: "", dept: "GR" })).ok, false);
  assert.equal((await api.notifyFactory({ orderId: "X", dept: "ZZ" })).ok, false);
  const missing = D.createGanttData({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) });
  const result = await missing.notifyFactory({ orderId: "X", dept: "SR" });
  assert.equal(result.ok, false);
  assert.equal(result.unavailable, true);
  assert.match(result.message, /ยังแจ้งผู้รับผิดชอบไม่ได้/);
  const denied = D.createGanttData({ rpc: async () => ({ data: null, error: { message: "BOM_FORBIDDEN" } }) });
  assert.match((await denied.notifyFactory({ orderId: "X", dept: "SR" })).message, /ไม่มีสิทธิ์/);
});

// เริ่ม / พัก / ส่งงาน (20270303010000): พนักงานส่งครบยอดที่มอบ = ขั้นนั้นของ GR "ต้องจัดการ" รอหัวหน้ายืนยันปิด · ยืนยันแล้วหายไป
test("GR: a step a worker submitted in full waits for the head to close it, and clears once closed", () => {
  const d = fresh();
  const A = globalThis.MNP_BOM_ACTIONS;
  const R = globalThis.MNP_BOM_RULES;
  const gr = seed.USERS.find((row) => row.role === "gr");
  const planner = seed.USERS.find((row) => row.role === "planner");
  const glue = d.grAssignments.find((row) => row.stepCode === "GR-05" && row.workerId === gr.id);
  const job = d.jobs.find((row) => row.id === glue.jobId);
  A.startGrWork(d, { id: glue.id }, { now: NOW, user: gr });
  A.submitGrWork(d, { id: glue.id, good: R.grAssignmentLeft(d, glue) }, { now: NOW + 600000, user: gr });
  const step = (model) => nodeOf(model, job.orderId, "GR").groups.find((group) => group.jobId === job.id).steps.find((row) => row.name === "ทากาว");
  const waiting = step(S.build(d, { now: NOW }));
  assert.equal(waiting.status, "wa");
  assert.match(waiting.problem, /ส่งทากาวครบยอดที่มอบแล้ว รอหัวหน้ายืนยันปิด 1 งาน/);
  assert.equal(waiting.who, "หัวหน้าแผนก GR");
  A.closeGrAssignment(d, { id: glue.id }, { now: NOW + 700000, user: planner });
  assert.notEqual(step(S.build(d, { now: NOW })).status, "wa");
});

// มอบหมายเสร็จสิ้น (เจ้าของสั่ง 2026-12-22): ผังเหลือเฉพาะขั้นที่มอบ · มอบบางส่วนและส่วนนั้นทำครบแล้ว = บอกยอดที่ขาด รอหัวหน้ามอบเพิ่ม
test("GR: after finishing the assignment only the assigned steps are in the flow; a part-assigned step says how many are missing once that part is done", () => {
  const d = fresh();
  const A = globalThis.MNP_BOM_ACTIONS;
  const R = globalThis.MNP_BOM_RULES;
  const gr = seed.USERS.find((row) => row.role === "gr");
  const planner = seed.USERS.find((row) => row.role === "planner");
  const at = (ms) => ({ now: NOW + ms, user: planner });
  const live = (entry) => ["released", "in_progress"].includes(d.orders.find((order) => order.id === entry.orderId)?.status);
  const job = d.jobs.find((entry) => entry.dept === "GR" && live(entry) && entry.status !== "done" && entry.status !== "hold" && !R.grActiveRecords(d, entry.id).length && !d.grAssignments.some((row) => row.jobId === entry.id) && !(entry.qtyDone > 0));
  A.setGrJobSteps(d, { jobId: job.id, steps: R.grDefaultSteps(d, job) }, at(0));
  const qty = R.grPlanOf(d, job.id).steps[0].qtyTarget;
  A.assignGrWork(d, { jobId: job.id, stepCode: "GR-04", perHour: 50, workers: [{ workerId: gr.id, qty: qty - 5 }] }, at(1000));
  const steps = () => nodeOf(S.build(d, { now: NOW }), job.orderId, "GR").groups.find((group) => group.jobId === job.id).steps;
  assert.equal(steps().filter((step) => step.kind !== "handover").length, 9);
  A.setGrJobSteps(d, { jobId: job.id, drop: R.grFinishPlan(d, job).drop.map((step) => step.code) }, at(2000));
  assert.deepEqual(steps().filter((step) => step.kind !== "handover").map((step) => step.name), ["ตัดยาง"]);
  assert.doesNotMatch(steps()[0].problem, /ยังขาด/, "someone is still working on the assigned part");
  const row = d.grAssignments.find((entry) => entry.jobId === job.id);
  A.startGrWork(d, { id: row.id }, { now: NOW + 3000, user: gr });
  A.submitGrWork(d, { id: row.id, good: qty - 5 }, { now: NOW + 600000, user: gr });
  A.closeGrAssignment(d, { id: row.id }, at(700000));
  const cut = steps()[0];
  assert.equal(cut.done, qty - 5);
  assert.equal(cut.status === "ok", false);
  assert.deepEqual([cut.status, cut.who], ["wa", "หัวหน้าแผนก GR"]);
  assert.match(cut.problem, /^ตัดยางยังขาด 5 .*รอหัวหน้ามอบหมายเพิ่ม$/);
});

test("PT / BG / PK: a step a worker submitted in full waits for that department's head", () => {
  const d = seed.buildSeed(NOW, { assign: true });
  const ix = globalThis.MNP_BOM_RULES.grAssignmentIndex(d);
  for (const [dept, name] of [["PT", "ขึ้นรูป"], ["BG", "เย็บ"], ["PK", "ประกอบ"]]) {
    const waiting = ix.waitingOf().find((row) => row.orderId === "DEMO-26009" && row.stepCode.startsWith(dept));
    const step = nodeOf(S.build(d, { now: NOW }), "DEMO-26009", dept).groups.find((group) => group.jobId === waiting.jobId).steps.find((row) => row.name === name);
    assert.deepEqual([step.status, step.who], ["wa", `หัวหน้าแผนก ${dept}`]);
    assert.match(step.problem, /รอหัวหน้ายืนยันปิด 1 งาน/);
  }
});
