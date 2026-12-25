import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// กฎธุรกิจของ RubberFlow (modules/rubberflow-actions.js) บนข้อมูลสาธิต (modules/rubberflow-seed.js): ทุก action ทำบนร่าง และ throw เมื่อกฎไม่ผ่าน
const require = createRequire(import.meta.url);
const rules = require("../../modules/rubberflow-rules.js");
globalThis.MNP_RUBBERFLOW_RULES = rules;
const A = require("../../modules/rubberflow-actions.js");
globalThis.MNP_RUBBERFLOW_ACTIONS = A;
const seed = require("../../modules/rubberflow-seed.js");

const NOW = Date.parse("2026-10-28T10:00:00+07:00");
const { DAY, HOUR } = rules;
const user = (role) => seed.USERS.find((row) => row.role === role);
const ctx = (role = "admin", now = NOW) => ({ now, user: user(role) });
const fresh = () => seed.buildSeed(NOW);
// สูตรผสมสองขั้น: ค่าตัวอย่างที่ฟอร์มสูตร/สถานีผสมส่งเป็น stages
const STAGES = [{ stage: 1, mixerTemp: 80, dumpTemp: 110, mixMin: 3 }, { stage: 2, mixerTemp: 90, dumpTemp: 130, mixMin: 2 }];
const recipeForm = (over = {}) => ({ id: "RC-NEW", items: [{ materialCode: "ZNO", phr: "5" }], batchKg: "40", stages: STAGES, yieldPerKg: "3", ...over });
const rejects = (fn, pattern) => assert.throws(fn, (error) => { assert.match(error.message, pattern); return true; });
// ใบเก่าที่ค้างสถานะ weighing (ข้อมูลก่อนมีการจ่ายทันที และก่อนกฎจำนวน batch จาก WO): สร้างด้วย createRequisition (ctx.history ข้ามกฎ) แล้วคืนสถานะและสต็อกให้เป็นแบบเดิม
// ใบเบิกผสมตัดคลังเคมีของ RB (20261220010000) จึงคืนกิโลเข้าคลัง RB (rbKg) · ใบค้างชั่งของคลัง ST ตรวจใน scripts/tests/st-rb-chemical-store.test.mjs
function legacyWeighing(d, orderId, batches = 1) {
  const id = A.createRequisition(d, { orderId, batches }, { ...ctx("store"), history: true });
  const req = d.requisitions.find((row) => row.id === id);
  for (const line of req.lines) {
    d.materialLots.find((lot) => lot.lotNo === line.lotNo).rbKg += line.actualKg;
    line.actualKg = null;
    line.weighedAt = null;
    delete line.weighedBy;
  }
  req.status = "weighing";
  delete req.issuedAt;
  delete req.issuedBy;
  return req;
}

test("the demo seed is deterministic and internally consistent", () => {
  const a = fresh();
  const b = fresh();
  assert.deepEqual(a, b, "same now → same data");
  assert.equal(a.orders.length, 5);
  assert.ok(a.lots.length > 40 && a.transfers.length > 30 && a.fgBoxes.length > 30);
  assert.equal(a.orders.filter((order) => order.status === "completed").length, 1, "order 1 is complete");
  assert.deepEqual(a.lots.filter((lot) => lot.qc === "hold").map((lot) => lot.stage), ["extrusion"], "one extrusion lot is held by the NCR");
  assert.equal(a.ncrs.filter((ncr) => ncr.status === "open").length, 1);
  assert.equal(a.requisitions.filter((req) => req.status === "weighing").length, 0, "no requisition waits on a scale any more");
  assert.equal(a.requisitions.filter((req) => req.status === "issued").length, 1, "one requisition is issued and waits for mixing");
  assert.ok(a.requisitions.every((req) => req.lines.every((line) => line.actualKg === line.targetKg && line.weighedAt)), "every line is issued at its target");
  assert.equal(a.materialLots.filter((lot) => rules.lotState(lot, NOW) === "expired").length, 1);
  assert.equal(a.materialLots.filter((lot) => lot.status === "hold").length, 1);
  for (const transfer of a.transfers) assert.ok(transfer.remaining >= 0 && transfer.qtySent > 0, transfer.id);
  for (const lot of a.lots) assert.ok(lot.transferredQty <= lot.goodQty + 1e-9, lot.id);
  assert.ok(a.audit.length > 100 && a.audit.length <= 400);
  const empty = seed.emptyState();
  assert.equal(empty.users.length, 9);
  assert.deepEqual(empty.orders, []);
});

test("orders: only approved recipes, positive quantities and ordered dates; the status flow is enforced", () => {
  const d = fresh();
  rejects(() => A.createOrder(d, { recipeId: "RC-NR-AM01", customer: "x", targetQty: 1, startDate: NOW, dueDate: NOW }, ctx("planner")), /ยังไม่ได้รับอนุมัติ/);
  rejects(() => A.createOrder(d, { recipeId: "RC-EPDM-DS01", customer: " ", targetQty: 1, startDate: NOW, dueDate: NOW }, ctx("planner")), /ชื่อลูกค้า/);
  rejects(() => A.createOrder(d, { recipeId: "RC-EPDM-DS01", customer: "x", targetQty: 0, startDate: NOW, dueDate: NOW }, ctx("planner")), /มากกว่า 0/);
  rejects(() => A.createOrder(d, { recipeId: "RC-EPDM-DS01", customer: "x", targetQty: 1, startDate: NaN, dueDate: NOW }, ctx("planner")), /วันเริ่มผลิต/);
  rejects(() => A.createOrder(d, { recipeId: "RC-EPDM-DS01", customer: "x", targetQty: 1, startDate: NOW, dueDate: NOW - DAY }, ctx("planner")), /ไม่ก่อนวันเริ่ม/);
  const id = A.createOrder(d, { recipeId: "RC-EPDM-DS01", customer: " ลูกค้าใหม่ ", customerPo: "PO-1", targetQty: "120", startDate: NOW, dueDate: NOW + DAY }, ctx("planner"));
  assert.match(id, new RegExp(`^WO-${rules.ymd(NOW)}-\\d\\d$`), "the id carries the local date of now (not tied to the machine's timezone)");
  const order = d.orders[0];
  assert.equal(order.id, id);
  assert.equal(order.customer, "ลูกค้าใหม่");
  assert.equal(order.targetQty, 120);
  assert.equal(order.uom, "m");
  assert.equal(order.status, "planned");
  assert.equal(d.audit[0].action, "เปิดใบสั่งผลิต");
  assert.equal(d.audit[0].user, user("planner").name);
  rejects(() => A.setOrderStatus(d, { id, status: "completed" }, ctx()), /เปลี่ยนสถานะจาก planned เป็น completed ไม่ได้/);
  A.setOrderStatus(d, { id, status: "released" }, ctx());
  A.setOrderStatus(d, { id, status: "on_hold" }, ctx());
  A.setOrderStatus(d, { id, status: "in_progress" }, ctx());
  rejects(() => A.setOrderStatus(d, { id, status: "cancelled" }, ctx()), /ไม่ได้/);
  rejects(() => A.setOrderStatus(d, { id: "nope", status: "released" }, ctx()), /ไม่พบใบสั่งผลิต/);
});

test("recipes: required fields, unique ids, at least one material, draft until approved once", () => {
  const d = fresh();
  rejects(() => A.createRecipe(d, recipeForm({ id: "" }), ctx("qc")), /กรุณากรอกรหัสสูตร/);
  rejects(() => A.createRecipe(d, recipeForm({ id: "RC-EPDM-DS01" }), ctx("qc")), /มีอยู่แล้ว/);
  rejects(() => A.createRecipe(d, recipeForm({ items: [{ materialCode: "ZNO", phr: "0" }] }), ctx("qc")), /อย่างน้อย 1 รายการ/);
  rejects(() => A.createRecipe(d, recipeForm({ batchKg: "" }), ctx("qc")), /น้ำหนักต่อชุดผสม/);
  // ผสมสองขั้น: ต้องมีครบทั้งสองขั้น อุณหภูมิ 0–1000 °C เวลา (นาที) > 0
  rejects(() => A.createRecipe(d, recipeForm({ stages: undefined }), ctx("qc")), /อุณหภูมิเครื่องผสม ขั้น 1/);
  rejects(() => A.createRecipe(d, recipeForm({ stages: [STAGES[0]] }), ctx("qc")), /อุณหภูมิเครื่องผสม ขั้น 2/);
  rejects(() => A.createRecipe(d, recipeForm({ stages: [STAGES[0], { ...STAGES[1], dumpTemp: "" }] }), ctx("qc")), /อุณหภูมิปล่อยยาง ขั้น 2/);
  rejects(() => A.createRecipe(d, recipeForm({ stages: [STAGES[0], { ...STAGES[1], mixMin: "0" }] }), ctx("qc")), /เวลาผสม ขั้น 2/);
  rejects(() => A.createRecipe(d, recipeForm({ stages: [{ ...STAGES[0], mixerTemp: 1200 }, STAGES[1]] }), ctx("qc")), /0–1000/);
  rejects(() => A.createRecipe(d, recipeForm({ productCode: "P".repeat(61) }), ctx("qc")), /รหัสสินค้า/);
  A.createRecipe(d, recipeForm({ id: " RC-NEW ", items: [{ materialCode: "ZNO", phr: "5", stage: "2" }, { materialCode: "STA", phr: "1" }, { materialCode: "", phr: 9 }], stages: [STAGES[1], STAGES[0]], dumpTol: "", restHours: "" }), ctx("qc"));
  const recipe = d.recipes.find((row) => row.id === "RC-NEW");
  assert.deepEqual(recipe.items, [{ materialCode: "ZNO", phr: 5, stage: 2 }, { materialCode: "STA", phr: 1, stage: 1 }], "each line has a stage, default 1");
  assert.deepEqual(recipe.stages, STAGES, "stages are stored in order 1, 2");
  assert.equal(recipe.productCode, "", "the product code is optional and no longer defaults to the recipe id");
  assert.ok(!("name" in recipe) && !("productName" in recipe) && !("mixSec" in recipe) && !("dumpTemp" in recipe), "no recipe name, product name, seconds or single dump temp");
  assert.deepEqual(rules.recipeLines(recipe).map((line) => [line.materialCode, line.stage]), [["STA", 1], ["ZNO", 2]], "recipe lines are grouped by stage");
  assert.equal(recipe.dumpTol, 5, "defaults");
  assert.equal(recipe.restHours, 4);
  assert.equal(recipe.status, "draft");
  A.approveRecipe(d, { id: "RC-NEW" }, ctx("manager"));
  assert.equal(recipe.status, "approved");
  assert.equal(recipe.approvedBy, user("manager").name);
  rejects(() => A.approveRecipe(d, { id: "RC-NEW" }, ctx("manager")), /อนุมัติแล้ว/);
});

test("a requisition is issued in one press: FEFO lots, every line at its target, stock drawn down at once; old weighing requisitions still reserve their kilos; short stock refuses", () => {
  const d = fresh();
  // ใบเบิกผสมจัดสรรและตัดคลังเคมีของ RB (rbKg) · คลัง ST (qtyKg) ไม่ถูกแตะ
  const stBefore = Object.fromEntries(d.materialLots.map((lot) => [lot.lotNo, lot.qtyKg]));
  const released = d.orders.find((order) => order.status === "released");
  rejects(() => A.createRequisition(d, { orderId: d.orders.find((order) => order.status === "planned").id }, ctx("store")), /ปล่อยผลิต/);
  // จำนวน batch มาจาก WO (ต้องใช้ 120 kg ÷ 60 kg ต่อ batch = 2) ค่า batches ที่ส่งมาเมิน
  released.targetKg = 120;
  const stockBefore = Object.fromEntries(d.materialLots.map((lot) => [lot.lotNo, lot.rbKg]));
  const id = A.createRequisition(d, { orderId: released.id, batches: 7 }, ctx("store"));
  const req = d.requisitions.find((row) => row.id === id);
  assert.equal(req.batches, 2, "batches come from the work order, not from the input");
  assert.equal(req.status, "issued", "issued at once, ready for mixing");
  assert.equal(req.issuedBy, user("store").name);
  assert.equal(req.issuedAt, NOW);
  assert.ok(req.lines.every((line) => line.actualKg === line.targetKg && line.weighedAt === NOW && line.weighedBy === user("store").name), "every line is issued at its target");
  const drawn = {};
  for (const line of req.lines) drawn[line.lotNo] = (drawn[line.lotNo] || 0) + line.targetKg;
  for (const [lotNo, kg] of Object.entries(drawn)) assert.ok(Math.abs(d.materialLots.find((lot) => lot.lotNo === lotNo).rbKg - (stockBefore[lotNo] - kg)) < 1e-6, `${lotNo} is drawn down by what was issued`);
  assert.deepEqual(Object.fromEntries(d.materialLots.map((lot) => [lot.lotNo, lot.qtyKg])), stBefore, "the ST store is not touched");
  assert.equal(req.store, "RB", "the requisition belongs to the RB store");
  assert.equal(req.totalKg, 120);
  const recipe = d.recipes.find((row) => row.id === released.recipeId);
  for (const line of rules.recipeLines(recipe)) {
    const got = req.lines.filter((row) => row.materialCode === line.materialCode).reduce((sum, row) => sum + row.targetKg, 0);
    assert.ok(Math.abs(got - line.kgPerBatch * 2) < 1e-9, line.materialCode);
  }
  for (const line of req.lines) {
    const lot = d.materialLots.find((row) => row.lotNo === line.lotNo);
    assert.equal(rules.lotState({ ...lot, rbKg: stockBefore[line.lotNo] }, NOW, "RB"), "available", "no expired or held lot is issued");
  }
  // ล็อต EPDM ที่จะหมดอายุก่อนถูกหยิบก่อน
  const epdm = req.lines.filter((line) => line.materialCode === "EPDM-55");
  const soonest = d.materialLots.map((lot) => ({ ...lot, rbKg: stockBefore[lot.lotNo] })).filter((lot) => lot.materialCode === "EPDM-55" && rules.lotState(lot, NOW, "RB") === "available").sort((a, b) => a.expiry - b.expiry)[0];
  assert.equal(epdm[0].lotNo, soonest.lotNo);
  // ใบเก่าที่ค้าง weighing จองกิโลที่ยังไม่จ่าย ใบใหม่ไม่หยิบซ้ำ · สต็อกไม่พอ → ปฏิเสธทั้งใบ ไม่สร้างใบเบิกครึ่งเดียว
  // WO เบิกครบแล้ว (เบิก 2 batch ตามที่ต้องใช้) เบิกอีกไม่ได้ จนกว่ายอดที่ต้องใช้จะเพิ่ม
  const before = d.requisitions.length;
  rejects(() => A.createRequisition(d, { orderId: released.id, batches: 1 }, ctx("store")), /เบิกเคมีครบตามที่ใบสั่งผลิตต้องใช้แล้ว/);
  assert.equal(d.requisitions.length, before);
  const old = legacyWeighing(d, released.id, 1);
  released.targetKg = 240;
  A.createRequisition(d, { orderId: released.id }, ctx("store"));
  assert.equal(d.requisitions[0].batches, 1, "240 kg needed − 120 issued − 60 old requisition = 1 batch");
  const owed = {};
  old.lines.forEach((line) => { owed[line.lotNo] = (owed[line.lotNo] || 0) + line.targetKg; });
  for (const [lotNo, kg] of Object.entries(owed)) assert.ok(d.materialLots.find((lot) => lot.lotNo === lotNo).rbKg >= kg - 1e-9, `the kilos the old requisition promised on ${lotNo} are not taken again`);
  const reservedEpdm = 1;
  d.materialLots.filter((lot) => lot.materialCode === "EPDM-55").forEach((lot) => { lot.rbKg = Math.min(lot.rbKg, reservedEpdm); });
  const count = d.requisitions.length;
  released.targetKg = 1200;
  rejects(() => A.createRequisition(d, { orderId: released.id }, ctx("store")), /สต็อกไม่พอตามหลัก FEFO: EPDM-55 ขาด/);
  assert.equal(d.requisitions.length, count);
});

test("an old requisition that is still weighing has no line-by-line weighing on the page any more: issueRequisition is the one path (batch 1)", () => {
  assert.equal(A.weighLine, undefined, "the unreachable weighLine action is gone from the client");
  const d = fresh();
  const req = legacyWeighing(d, d.orders.find((order) => order.status === "released").id);
  const before = Object.fromEntries(req.lines.map((row) => [row.lotNo, d.materialLots.find((item) => item.lotNo === row.lotNo).rbKg]));
  A.issueRequisition(d, { id: req.id }, ctx("store"));
  assert.equal(req.status, "issued");
  assert.equal(req.issuedBy, user("store").name);
  for (const row of req.lines) assert.ok(d.materialLots.find((item) => item.lotNo === row.lotNo).rbKg < before[row.lotNo], `${row.lotNo} was drawn down`);
});

test("issueRequisition issues every line of an old weighing requisition at its target kilos in one press and draws the stock down once", () => {
  for (const remote of [false, true]) {
    const d = fresh();
    const released = d.orders.find((order) => order.status === "released");
    const req = legacyWeighing(d, released.id, 2);
    const run = (name, payload) => A[name](d, payload, { ...ctx("store"), remote, user: { ...user("store"), rb: true } });
    const before = Object.fromEntries(d.materialLots.map((lot) => [lot.lotNo, lot.rbKg]));
    rejects(() => run("issueRequisition", { id: "REQ-NOPE" }), /ไม่พบใบเบิก/);
    // ถ้าบางบรรทัดถูกชั่งไปแล้ว (ค่าจริงต่างจากเป้าหมายได้) ที่เหลือจ่ายตามเป้าหมาย
    const first = req.lines[0];
    const odd = +(first.targetKg * 0.995).toFixed(3);
    // ใบเก่าที่ชั่งไปแล้วบางบรรทัด (ข้อมูลเดิม): โหมดฐานข้อมูลหักสต็อกของบรรทัดนั้นไปแล้วตอนชั่ง · โหมดสาธิตหักตอนจ่ายครบ
    Object.assign(first, { actualKg: odd, weighedAt: NOW - HOUR, weighedBy: "ผู้ชั่งเดิม" });
    if (remote) d.materialLots.find((row) => row.lotNo === first.lotNo).rbKg -= odd;
    const lot = d.materialLots.find((row) => row.lotNo === req.lines[1].lotNo);
    lot.status = "hold";
    rejects(() => run("issueRequisition", { id: req.id }), /ใช้ไม่ได้แล้ว/);
    assert.equal(req.status, "weighing", "nothing changed when a lot is blocked");
    assert.ok(req.lines.slice(1).every((line) => line.actualKg === null));
    lot.status = "available";
    run("issueRequisition", { id: req.id });
    assert.equal(req.status, "issued");
    assert.equal(req.issuedBy, user("store").name);
    assert.equal(req.issuedAt, NOW);
    assert.equal(req.lines[0].actualKg, odd, "a line weighed earlier keeps its weight");
    assert.ok(req.lines.slice(1).every((line) => line.actualKg === line.targetKg && line.weighedAt === NOW && line.weighedBy === user("store").name));
    const expected = {};
    req.lines.forEach((line) => { expected[line.lotNo] = (expected[line.lotNo] || 0) + line.actualKg; });
    for (const [lotNo, kg] of Object.entries(expected)) assert.ok(Math.abs(d.materialLots.find((row) => row.lotNo === lotNo).rbKg - (before[lotNo] - kg)) < 1e-6, `${remote ? "database" : "demo"} mode draws ${lotNo} down exactly once`);
    rejects(() => run("issueRequisition", { id: req.id }), /จ่ายวัตถุดิบครบแล้ว/);
  }
  const d = fresh();
  const req = legacyWeighing(d, d.orders.find((order) => order.status === "released").id);
  rejects(() => A.issueRequisition(d, { id: req.id }, { ...ctx("qc"), remote: true }), /ไม่มีสิทธิ์/);
  rejects(() => A.issueRequisition(d, { id: req.id }, { ...ctx("store"), remote: true, user: { ...user("store"), rb: false, planner: false } }), /ไม่มีสิทธิ์/);
  A.issueRequisition(d, { id: req.id }, { ...ctx("store"), remote: true, user: { ...user("store"), rb: true } });
  assert.equal(req.status, "issued");
});

test("receiving material needs a future expiry and positive quantity; hold/release toggles the lot", () => {
  const d = fresh();
  rejects(() => A.receiveMaterial(d, { materialCode: "nope", qtyKg: 1, expiry: NOW + DAY }, ctx("store")), /เลือกวัตถุดิบ/);
  rejects(() => A.receiveMaterial(d, { materialCode: "ZNO", qtyKg: 0, expiry: NOW + DAY }, ctx("store")), /มากกว่า 0/);
  rejects(() => A.receiveMaterial(d, { materialCode: "ZNO", qtyKg: 5, expiry: NOW - 1 }, ctx("store")), /อนาคต/);
  const lotNo = A.receiveMaterial(d, { materialCode: "ZNO", qtyKg: "5", expiry: NOW + 30 * DAY, coa: "yes" }, ctx("store"));
  const lot = d.materialLots.find((row) => row.lotNo === lotNo);
  assert.match(lotNo, new RegExp(`^RM-ZNO-${rules.ymd(NOW)}-\\d\\d$`));
  assert.equal(lot.location, "ห้องเคมี D-1", "default storage of the material");
  assert.equal(lot.coa, true);
  A.setMaterialLotStatus(d, { lotNo, status: "hold" }, ctx("qc"));
  assert.equal(rules.lotState(lot, NOW), "hold");
  A.setMaterialLotStatus(d, { lotNo, status: "available" }, ctx("qc"));
  assert.equal(lot.status, "available");
  rejects(() => A.setMaterialLotStatus(d, { lotNo, status: "shipped" }, ctx("qc")), /ไม่ถูกต้อง/);
});

test("mixing consumes an issued requisition, auto-holds on dump temperature and starts the rest clock; rest gates the transfer", () => {
  const d = fresh();
  const req = d.requisitions.find((row) => row.status === "issued");
  const issued = req.lines.reduce((sum, row) => sum + row.actualKg, 0);
  const recipe = d.recipes.find((row) => row.id === req.recipeId);
  const onSpec = recipe.stages.map((row) => ({ stage: row.stage, mixerTemp: row.mixerTemp, dumpTemp: row.dumpTemp, mixMin: row.mixMin }));
  rejects(() => A.recordMixing(d, { reqId: req.id, batchNo: 1, stages: onSpec, outputKg: issued + 1 }, ctx("mixer")), /เกินวัตถุดิบที่จ่าย/);
  rejects(() => A.recordMixing(d, { reqId: req.id, batchNo: 1, stages: [onSpec[0], { ...onSpec[1], mixMin: "" }], outputKg: 1 }, ctx("mixer")), /ต้องกรอกค่าของ ขั้น 2 ให้ครบ/);
  const bothOut = onSpec.map((row) => ({ ...row, dumpTemp: row.dumpTemp + recipe.dumpTol + 1 }));
  const lotId = A.recordMixing(d, { reqId: req.id, batchNo: 1, machine: "BM-02 Banbury 110L", shift: "N", stages: bothOut, outputKg: issued - 1, scrapKg: "0.5" }, ctx("mixer"));
  const lot = d.lots.find((row) => row.id === lotId);
  assert.equal(lot.qc, "hold", "dump temp outside the recipe window holds the lot");
  assert.deepEqual(lot.params.stages.map(({ stage, mixerTemp, dumpTemp, mixMin }) => ({ stage, mixerTemp, dumpTemp, mixMin })), bothOut, "the lot records mixer temp, dump temp and minutes of both stages");
  assert.equal(lot.holdReasons.length, 2, "each stage out of tolerance adds a reason");
  assert.match(lot.holdReasons[0], /Dump temp ขั้น 1/);
  assert.match(lot.holdReasons[1], /Dump temp ขั้น 2/);
  assert.equal(lot.readyAt, NOW + recipe.restHours * HOUR);
  assert.equal(req.status, "consumed");
  assert.equal(req.consumedBy, lotId);
  rejects(() => A.recordMixing(d, { reqId: req.id, batchNo: 1, stages: onSpec, outputKg: 1 }, ctx("mixer")), /ชุดผสมนี้บันทึกแล้ว/);
  assert.equal(A.transferableQty(lot, NOW), 0, "held lots cannot move");
  rejects(() => A.createTransfer(d, { lotId, qty: 1 }, ctx("mixer")), /ยังไม่ผ่าน QC/);
  A.addQcRecord(d, { lotId, values: { t90: 3.2 }, result: "pass" }, ctx("qc"));
  assert.equal(lot.qc, "pass");
  rejects(() => A.createTransfer(d, { lotId, qty: 1 }, ctx("mixer")), /ยังตากไม่ครบเวลา/);
  assert.equal(A.transferableQty(lot, NOW + recipe.restHours * HOUR), +lot.goodQty.toFixed(3));
  rejects(() => A.endRest(d, { lotId }, ctx("mixer")), /เหตุผลที่ข้ามเวลาตาก/);
  A.endRest(d, { lotId, reason: "  ตรวจความหนืดแล้ว  " }, ctx("mixer"));
  assert.deepEqual(lot.params.stages.at(-1).skipRest, { by: ctx("mixer").user.name, reason: "ตรวจความหนืดแล้ว", at: NOW }, "the lot keeps who skipped, why and when");
  assert.equal(A.transferableQty(lot, NOW), +lot.goodQty.toFixed(3));
  const transferId = A.createTransfer(d, { lotId, qty: +lot.goodQty.toFixed(3) }, ctx("mixer"));
  assert.equal(d.transfers[0].id, transferId);
  assert.equal(d.transfers[0].to, "extrusion");
  rejects(() => A.createTransfer(d, { lotId, qty: 1 }, ctx("mixer")), /ปริมาณส่งมอบต้องอยู่ระหว่าง 0–0/);
});

test("mixing hold rule: each stage's dump temp is compared with the recipe's value for that stage (one shared tolerance)", () => {
  const cases = [
    { label: "both stages in tolerance", delta: [0, 0], hold: [] },
    { label: "edge of the window is still in", delta: "edge", hold: [] },
    { label: "only stage 1 out", delta: [7, 0], hold: [1] },
    { label: "only stage 2 out", delta: [0, -7], hold: [2] },
    { label: "the two stages values swapped", delta: "swap", hold: [1, 2] },
  ];
  for (const { label, delta, hold } of cases) {
    const d = fresh();
    const req = d.requisitions.find((row) => row.status === "issued");
    const issued = req.lines.reduce((sum, row) => sum + row.actualKg, 0);
    const recipe = d.recipes.find((row) => row.id === req.recipeId);
    const [s1, s2] = recipe.stages;
    let temps;
    if (delta === "edge") temps = [s1.dumpTemp + recipe.dumpTol, s2.dumpTemp - recipe.dumpTol];
    else if (delta === "swap") temps = [s2.dumpTemp, s1.dumpTemp];
    else temps = [s1.dumpTemp + delta[0] * (recipe.dumpTol / 6), s2.dumpTemp + delta[1] * (recipe.dumpTol / 6)];
    const stages = [{ ...s1, dumpTemp: temps[0] }, { ...s2, dumpTemp: temps[1] }];
    const lotId = A.recordMixing(d, { reqId: req.id, batchNo: 1, stages, outputKg: issued - 1 }, ctx("mixer"));
    const lot = d.lots.find((row) => row.id === lotId);
    assert.equal(lot.qc, hold.length ? "hold" : "pass", label);
    assert.deepEqual(lot.holdReasons.map((reason) => Number(/ขั้น (\d)/.exec(reason)[1])), hold, label);
  }
});

test("the gatekeeper: a station can only consume a transfer it received, within the received quantity", () => {
  const d = fresh();
  const transfer = d.transfers.find((row) => row.status === "in_transit" && row.to === "finishing");
  rejects(() => A.recordFinishing(d, { transferId: transfer.id, useQty: 10, passedQty: 10, perBox: 10 }, ctx("finisher")), /ด่านรับมอบ: ต้องกดรับมอบงานก่อน/);
  rejects(() => A.receiveTransfer(d, { id: transfer.id, qtyReceived: transfer.qtySent * 1.03 }, ctx("finisher")), /\+2%/);
  A.receiveTransfer(d, { id: transfer.id, qtyReceived: transfer.qtySent - 3, condition: "ภาชนะชำรุด" }, ctx("finisher"));
  assert.equal(transfer.status, "received");
  assert.equal(transfer.remaining, transfer.qtySent - 3);
  rejects(() => A.receiveTransfer(d, { id: transfer.id, qtyReceived: 1 }, ctx("finisher")), /รับไปแล้ว/);
  rejects(() => A.recordFinishing(d, { transferId: transfer.id, useQty: transfer.remaining + 1, passedQty: 1, perBox: 10 }, ctx("finisher")), /เกินที่รับมา/);
  rejects(() => A.recordCuring(d, { transferId: transfer.id, useQty: 1, moldId: "MD-OR-24", method: "hcm", temp: 200, time: 150, pressure: 150, goodQty: 1 }, ctx("curer")), /ไม่ได้ส่งมาที่สถานีนี้/);
});

test("extrusion caps rework at 10%, auto-holds out-of-spec dimensions and counts die usage", () => {
  const d = fresh();
  // ยางที่ยังตากอยู่ → ข้ามเวลาตาก ส่งต่อ 10 kg และรับมอบที่สถานีฉีด
  const mixing = d.lots.find((lot) => lot.stage === "mixing" && lot.qc === "pass" && lot.transferredQty < lot.goodQty);
  A.endRest(d, { lotId: mixing.id, reason: "ทดสอบเร่งด่วน" }, ctx("mixer"));
  const transferId = A.createTransfer(d, { lotId: mixing.id, qty: 10 }, ctx("mixer"));
  A.receiveTransfer(d, { id: transferId, qtyReceived: 10 }, ctx("extruder"));
  const transfer = d.transfers.find((row) => row.id === transferId);
  const base = { transferId: transfer.id, useKg: 5, machine: "EX-11 Extruder Ø90", shift: "D", dieId: "DIE-DS-01", rpm: 540, thickness: 2.5, width: 18, weightPerM: 160, goodQty: 30, scrapQty: 1, step3: { added: true, method: "Auto เล็ก", temp: 60, min: 2 } };
  // ใบของรหัสนี้มีขั้นที่ 3: ต้องยืนยันว่าใส่เคมีแล้วในการบันทึกเดียวกัน
  rejects(() => A.recordExtrusion(structuredClone(d), { ...base, step3: undefined }, ctx("extruder")), /กรุณายืนยันว่าใส่เคมีขั้นที่ 3 แล้ว/);
  rejects(() => A.recordExtrusion(structuredClone(d), { ...base, step3: { added: true, temp: 60, min: 2 } }, ctx("extruder")), /กรุณาเลือกวิธีใส่เคมีขั้นที่ 3/);
  // หัวดายและเครื่องไม่ต้องส่งแล้ว: ระบบบันทึกเครื่องฉีดเอง และไม่มีตัวนับหัวดายไหนขยับ
  const later = structuredClone(d);
  const plainId = A.recordExtrusion(later, { ...base, dieId: undefined, machine: undefined }, ctx("extruder"));
  const plain = later.lots.find((row) => row.id === plainId);
  assert.deepEqual([plain.machine, plain.dieId ?? null, later.molds], ["เครื่องฉีด", null, d.molds]);
  rejects(() => A.recordExtrusion(structuredClone(d), { ...base, rpm: "" }, ctx("extruder")), /กรุณาระบุรอบเครื่อง/);
  rejects(() => A.recordExtrusion(d, { ...base, reworkKg: 1 }, ctx("extruder")), /ยางหมุนเวียน 16\.7% เกิน 10%/);
  // ตรวจหัวดายหลังหักจากใบส่งมอบ: ในแอปทุก action ทำบนร่างที่ clone ไว้ (store.run) ร่างที่ล้มเหลวจึงถูกทิ้ง เทสต์นี้จึง clone เอง
  rejects(() => A.recordExtrusion(structuredClone(d), { ...base, dieId: "nope" }, ctx("extruder")), /ไม่พบหัวดาย/);
  const die = d.molds.find((mold) => mold.id === "DIE-DS-01");
  const usage = die.usageSinceClean;
  const lotId = A.recordExtrusion(d, { ...base, rpm: 900, thickness: 2.7 }, ctx("extruder"));
  const lot = d.lots.find((row) => row.id === lotId);
  assert.equal(lot.qc, "hold");
  assert.deepEqual(lot.holdReasons, ["ความหนา 2.7 mm นอกสเปก 2.5±0.12"], "the screw speed is recorded and never holds a lot");
  assert.equal(lot.params.std.rev, 2, "the lot keeps the sheet it was recorded against");
  assert.equal(die.usageSinceClean, usage + 30);
  assert.equal(transfer.remaining, +(transfer.qtyReceived - 5).toFixed(3));
  assert.equal(lot.sources[0].lotId, transfer.lotId, "genealogy points at the mixing lot");
});

test("curing checks good + scrap against the input, auto-holds on temperature and counts mold shots", () => {
  const d = fresh();
  // ใบของเส้นขอบประตูให้อบ Oven อย่างเดียวในข้อนี้ (สองขั้นอยู่ใน rubberflow-standards.test.mjs)
  delete d.standards.find((row) => row.status === "approved" && row.values.raw.th).values.hcm;
  // ล็อตฉีดที่ถูกกักกันในชุดสาธิต: QC ผ่านแล้วส่งต่อไปอบและรับมอบ
  const held = d.lots.find((lot) => lot.stage === "extrusion" && lot.qc === "hold");
  A.addQcRecord(d, { lotId: held.id, values: { hardness: 65 }, result: "pass" }, ctx("qc"));
  const sendQty = A.transferableQty(held, NOW);
  const transferId = A.createTransfer(d, { lotId: held.id, qty: sendQty }, ctx("extruder"));
  A.receiveTransfer(d, { id: transferId, qtyReceived: sendQty }, ctx("curer"));
  const transfer = d.transfers.find((row) => row.id === transferId);
  assert.ok(transfer.remaining >= 100, "enough to cure 100 pieces");
  const base = { transferId: transfer.id, useQty: 100, moldId: "MD-OR-24", shift: "E", temp: 92, time: 50, goodQty: 98, scrapQty: 2 };
  rejects(() => A.recordCuring(d, { ...base, goodQty: 99 }, ctx("curer")), /ต้องไม่เกินปริมาณที่นำเข้าอบ/);
  const mold = d.molds.find((row) => row.id === "MD-OR-24");
  const shots = mold.usageSinceClean;
  const untouched = structuredClone(d);
  const plainId = A.recordCuring(untouched, { ...base, moldId: undefined }, ctx("curer"));
  const plain = untouched.lots.find((row) => row.id === plainId);
  const lotId = A.recordCuring(d, { ...base, temp: 100 }, ctx("curer"));
  const lot = d.lots.find((row) => row.id === lotId);
  assert.equal(lot.qc, "hold");
  assert.deepEqual(lot.holdReasons, ["อุณหภูมิอบ 100 °C นอกสเปก 92±5"]);
  assert.equal(mold.usageSinceClean, shots + Math.ceil(100 / 24));
  assert.equal(lot.machine, mold.name);
  // ไม่ส่งแม่พิมพ์: บันทึกได้ เครื่อง = ตู้อบ และตัวนับไม่ขยับ
  assert.deepEqual([plain.machine, plain.moldId ?? null, "moldId" in plain.params], ["ตู้อบ", null, false]);
  assert.equal(untouched.molds.find((row) => row.id === "MD-OR-24").usageSinceClean, shots);
});

test("finishing creates numbered boxes, counts passed quantity into the order and completes it when the target is reached", () => {
  const d = fresh();
  const transfer = d.transfers.find((row) => row.status === "in_transit" && row.to === "finishing");
  A.receiveTransfer(d, { id: transfer.id, qtyReceived: transfer.qtySent }, ctx("finisher"));
  const order = d.orders.find((row) => row.id === transfer.orderId);
  order.producedQty = order.targetQty - 50;
  rejects(() => A.recordFinishing(d, { transferId: transfer.id, useQty: 100, passedQty: 100, perBox: 0 }, ctx("finisher")), /ต่อกล่องต้องมากกว่า 0/);
  rejects(() => A.recordFinishing(d, { transferId: transfer.id, useQty: 100, passedQty: 99, scrapQty: 2, perBox: 10 }, ctx("finisher")), /ต้องไม่เกินปริมาณที่รับเข้า/);
  const lotId = A.recordFinishing(d, { transferId: transfer.id, useQty: 100, passedQty: 95, scrapQty: 5, perBox: 30, grade: "A", qcResult: "pass", shift: "D" }, ctx("finisher"));
  const lot = d.lots.find((row) => row.id === lotId);
  assert.equal(lot.boxes, 4, "30 + 30 + 30 + 5");
  const boxes = d.fgBoxes.filter((box) => box.lotId === lotId);
  assert.deepEqual(boxes.map((box) => box.qty).sort((a, b) => a - b), [5, 30, 30, 30]);
  // 20261207010000: กล่องที่ผ่านรอคลังสินค้าสำเร็จรูป (WH) รับเข้า พร้อมลูกค้า / PO ของใบสั่งผลิต · ล็อตส่งมอบให้ลูกค้า
  assert.ok(boxes.every((box) => box.status === "pending_wh" && box.id.startsWith(lotId.replace("FN", "BOX")) && box.customer === order.customer && box.customerPo === order.customerPo && box.moves.length === 0));
  assert.deepEqual([lot.destination, lot.whCredit], ["customer", null]);
  assert.equal(order.producedQty, order.targetQty + 45);
  assert.equal(order.status, "completed", "reaching the target completes the order");
  // ล็อตที่กักกันไว้นับเข้าใบสั่งผลิตเมื่อ QC ผ่านเท่านั้น
  const d2 = fresh();
  const t2 = d2.transfers.find((row) => row.status === "in_transit" && row.to === "finishing");
  A.receiveTransfer(d2, { id: t2.id, qtyReceived: t2.qtySent }, ctx("finisher"));
  const o2 = d2.orders.find((row) => row.id === t2.orderId);
  const produced = o2.producedQty;
  const held = A.recordFinishing(d2, { transferId: t2.id, useQty: 20, passedQty: 20, perBox: 20, qcResult: "hold" }, ctx("finisher"));
  assert.equal(o2.producedQty, produced);
  assert.equal(d2.fgBoxes.find((box) => box.lotId === held).status, "hold");
  assert.equal(d2.lots.find((row) => row.id === held).destination, null, "a held lot has no destination yet");
  A.addQcRecord(d2, { lotId: held, values: { hardness: 65 }, result: "pass" }, ctx("qc"));
  assert.equal(o2.producedQty, produced + 20, "counted once it passes");
  assert.equal(d2.fgBoxes.find((box) => box.lotId === held).status, "pending_wh", "released by QA, the box waits for the WH receipt");
  assert.equal(d2.lots.find((row) => row.id === held).destination, "customer", "a lot for sale goes to the customer through WH");
  A.receiveBoxes(d2, { lotId: held }, ctx("store"));
  assert.equal(d2.fgBoxes.find((box) => box.lotId === held).status, "in_stock");
  rejects(() => A.shipBoxes(d2, { ids: [] }, ctx("store")), /เลือกกล่อง/);
  const inStock = d2.fgBoxes.filter((box) => box.status === "in_stock").slice(0, 2).map((box) => box.id);
  A.shipBoxes(d2, { ids: inStock }, ctx("store"));
  assert.ok(inStock.every((id) => d2.fgBoxes.find((box) => box.id === id).status === "shipped"));
  rejects(() => A.shipBoxes(d2, { ids: inStock }, ctx("store")), /ไม่พร้อมส่ง/);
});

test("finishing of a work order linked to a BOM job may leave perBox out (no boxes, like rf_save_lots); a perBox that is sent must be above zero and a work order for sale still needs it", () => {
  const d = fresh();
  const transfer = d.transfers.find((row) => row.status === "in_transit" && row.to === "finishing");
  A.receiveTransfer(d, { id: transfer.id, qtyReceived: transfer.qtySent }, ctx("finisher"));
  rejects(() => A.recordFinishing(structuredClone(d), { transferId: transfer.id, useQty: 10, passedQty: 10, perBox: "" }, ctx("finisher")), /จำนวนต่อกล่อง/);
  const order = d.orders.find((row) => row.id === transfer.orderId);
  order.sourceJobId = "JOB-X";
  rejects(() => A.recordFinishing(structuredClone(d), { transferId: transfer.id, useQty: 10, passedQty: 10, perBox: 0 }, ctx("finisher")), /ต่อกล่องต้องมากกว่า 0/);
  const lotId = A.recordFinishing(d, { transferId: transfer.id, useQty: 10, passedQty: 10, perBox: "", qcResult: "pass" }, ctx("finisher"));
  const lot = d.lots.find((row) => row.id === lotId);
  assert.deepEqual([lot.params, lot.boxes, d.fgBoxes.filter((box) => box.lotId === lotId).length, lot.destination], [{}, 0, 0, "sr"]);
});

test("QC records judge from the measured values, cannot pass with a value out of spec, and NCRs hold lots until closed with a corrective action", () => {
  const d = fresh();
  const held = d.lots.find((lot) => lot.qc === "hold");
  rejects(() => A.addQcRecord(d, { lotId: held.id, values: {} }, ctx("qc")), /อย่างน้อย 1 รายการ/);
  rejects(() => A.addQcRecord(d, { lotId: held.id, values: { hardness: 80 }, result: "pass" }, ctx("qc")), /ตัดสินเป็น "ผ่าน" ไม่ได้/);
  rejects(() => A.addQcRecord(d, { lotId: held.id, values: { hardness: 65 }, result: "weird" }, ctx("qc")), /ไม่ถูกต้อง/);
  const auto = A.addQcRecord(d, { lotId: held.id, values: { hardness: "80", tensile: "" } }, ctx("qc"));
  const record = d.qcRecords.find((row) => row.id === auto);
  assert.deepEqual(record.tests, [{ key: "hardness", value: 80, pass: false }]);
  assert.equal(record.result, "hold", "out of spec → hold when no verdict is given");
  assert.equal(held.qc, "hold");
  A.addQcRecord(d, { lotId: held.id, values: { hardness: 65 } }, ctx("qc"));
  assert.equal(held.qc, "pass");
  assert.deepEqual(held.holdReasons, []);
  // NCR
  const passing = d.lots.find((lot) => lot.qc === "pass" && lot.stage === "curing");
  rejects(() => A.createNcr(d, { title: "", lotId: passing.id }, ctx("qc")), /หัวข้อปัญหา/);
  rejects(() => A.createNcr(d, { title: "x", lotId: " " }, ctx("qc")), /ล็อตที่พบปัญหา/);
  const ncrId = A.createNcr(d, { title: "รอยขีด", lotId: passing.id, stage: "curing", whys: ["a", "", "b"], defectQty: "3" }, ctx("qc"));
  assert.equal(passing.qc, "hold");
  assert.deepEqual(passing.holdReasons, [`เปิด ${ncrId}`]);
  const ncr = d.ncrs.find((row) => row.id === ncrId);
  assert.deepEqual(ncr.whys, ["a", "b"]);
  assert.equal(ncr.defectQty, 3);
  assert.equal(ncr.severity, "major");
  rejects(() => A.closeNcr(d, { id: ncrId, verification: "ok" }, ctx("qc")), /Corrective action/);
  ncr.corrective = "แก้แล้ว";
  A.closeNcr(d, { id: ncrId, verification: "ติดตามแล้ว" }, ctx("qc"));
  assert.equal(ncr.status, "closed");
  assert.equal(ncr.closedBy, user("qc").name);
  rejects(() => A.closeNcr(d, { id: ncrId }, ctx("qc")), /ปิดแล้ว/);
});

test("cleaning a mold resets its counter and every action leaves an audit entry with the actor", () => {
  const d = fresh();
  const mold = d.molds[0];
  mold.usageSinceClean = 999;
  A.cleanMold(d, { id: mold.id }, ctx("extruder"));
  assert.equal(mold.usageSinceClean, 0);
  assert.equal(mold.lastCleanAt, NOW);
  assert.deepEqual(d.audit[0], { at: NOW, user: user("extruder").name, action: "บันทึกทำความสะอาดแม่พิมพ์/หัวดาย", detail: mold.id });
  rejects(() => A.cleanMold(d, { id: "nope" }, ctx()), /ไม่พบแม่พิมพ์/);
  A.cleanMold(d, { id: mold.id }, { now: NOW, user: null });
  assert.equal(d.audit[0].user, "ระบบ", "no user → ระบบ");
  for (let i = 0; i < 400; i += 1) A.cleanMold(d, { id: mold.id }, ctx());
  assert.equal(d.audit.length, 400, "the audit trail is capped");
});

// ---------- ใบสั่งซื้อวัตถุดิบ ----------
const remoteCtx = (flags, now = NOW) => ({ now, user: { name: "ผู้ทดสอบ", ...flags }, remote: true });
const poLine = (code, over = {}) => ({ materialCode: code, needKg: 50, availableKg: 20, shortageKg: 30, qtyKg: 40, ...over });

test("materials carry a safety stock (kg) and a shelf life (days): defaults 0 and 180, kept when not sent, validated when sent", () => {
  const d = fresh();
  A.saveMaterial(d, { code: "NEW-1", name: "ใหม่" }, ctx("planner"));
  const created = d.materials.find((row) => row.code === "NEW-1");
  assert.deepEqual([created.safetyKg, created.shelfLifeDays], [0, 180]);
  A.saveMaterial(d, { code: "NEW-1", name: "ใหม่", safetyKg: "25.5", shelfLifeDays: "365" }, ctx("planner"));
  assert.deepEqual([created.safetyKg, created.shelfLifeDays], [25.5, 365]);
  A.saveMaterial(d, { code: "NEW-1", name: "ใหม่ แก้ชื่อ" }, ctx("planner"));
  assert.deepEqual([created.safetyKg, created.shelfLifeDays], [25.5, 365], "not sent = kept");
  A.saveMaterial(d, { code: "NEW-1", name: "x", safetyKg: "", shelfLifeDays: " " }, ctx("planner"));
  assert.deepEqual([created.safetyKg, created.shelfLifeDays], [25.5, 365], "blank = kept");
  rejects(() => A.saveMaterial(d, { code: "NEW-2", name: "x", safetyKg: -1 }, ctx("planner")), /สต็อกขั้นต่ำ/);
  rejects(() => A.saveMaterial(d, { code: "NEW-2", name: "x", safetyKg: "abc" }, ctx("planner")), /สต็อกขั้นต่ำ/);
  rejects(() => A.saveMaterial(d, { code: "NEW-2", name: "x", safetyKg: 1e9 + 1 }, ctx("planner")), /สต็อกขั้นต่ำ/);
  rejects(() => A.saveMaterial(d, { code: "NEW-2", name: "x", shelfLifeDays: 0 }, ctx("planner")), /อายุการเก็บ/);
  rejects(() => A.saveMaterial(d, { code: "NEW-2", name: "x", shelfLifeDays: 3651 }, ctx("planner")), /อายุการเก็บ/);
  rejects(() => A.saveMaterial(d, { code: "NEW-2", name: "x", shelfLifeDays: 1.5 }, ctx("planner")), /อายุการเก็บ/);
  assert.equal(d.materials.some((row) => row.code === "NEW-2"), false, "a refused save adds nothing");
});

test("a purchase order: one line per material with an order quantity, the edited safety stock goes to the materials, the number is PO-yyyymmdd-nn", () => {
  const d = fresh();
  const user = ctx("planner");
  // ชุดสาธิตมีใบสั่งซื้อที่รอรับอยู่แล้วหนึ่งใบ (ลองรับไม่ครบ / ปิดยอดที่เหลือ · 20261128020000)
  const seeded = (d.purchaseOrders ?? []).length;
  rejects(() => A.createPurchaseOrder(d, { lines: [] }, user), /อย่างน้อย 1 รายการ/);
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("ZNO", { qtyKg: 0 })] }, user), /อย่างน้อย 1 รายการ/);
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("NOPE")] }, user), /ไม่พบวัตถุดิบ/);
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("ZNO"), poLine("ZNO")] }, user), /ซ้ำ/);
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("ZNO", { qtyKg: 2e9 })] }, user), /จำนวนสั่ง/);
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("ZNO", { needKg: -1 })] }, user), /ความต้องการ/);
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("ZNO", { availableKg: -2e9 })] }, user), /พร้อมใช้/);
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("ZNO", { shortageKg: -1 })] }, user), /ส่วนที่ขาด/);
  rejects(() => A.createPurchaseOrder(d, { lines: Array.from({ length: 101 }, (_, i) => poLine(`M${i}`)) }, user), /ไม่เกิน 100/);
  d.materials.find((row) => row.code === "STA").active = false;
  rejects(() => A.createPurchaseOrder(d, { lines: [poLine("STA")] }, user), /เลิกใช้/);
  assert.equal((d.purchaseOrders ?? []).length, seeded, "refused: nothing was added");

  const id = A.createPurchaseOrder(d, {
    lines: [poLine("ZNO", { qtyKg: "40.12345", safetyKg: 7 }), poLine("CBS", { qtyKg: 5 }), poLine("S-80", { qtyKg: "" })],
    safety: { ZNO: "12", CBS: "3", "S-80": "9", "NR-SVR10": "4", STA: "99", NOPE: "5" },
    sourcePi: " PI-1 ", note: "  เร่งด่วน  ",
  }, user);
  assert.match(id, new RegExp(`^PO-${rules.ymd(NOW)}-01$`));
  const [po] = d.purchaseOrders;
  assert.deepEqual(po, {
    id, status: "ordered", sourcePi: "PI-1", sourceRequisition: null, note: "เร่งด่วน", createdAt: NOW, createdBy: user.user.name, cancelledAt: null,
    lines: [
      { materialCode: "ZNO", source: "rf", uom: null, needKg: 50, availableKg: 20, shortageKg: 30, safetyKg: 12, qtyKg: 40.123, receivedKg: null, lotNo: null, expiry: null, receivedAt: null, receivedBy: null },
      { materialCode: "CBS", source: "rf", uom: null, needKg: 50, availableKg: 20, shortageKg: 30, safetyKg: 3, qtyKg: 5, receivedKg: null, lotNo: null, expiry: null, receivedAt: null, receivedBy: null },
    ],
  }, "the zero-quantity line is skipped; the safety map wins over the line's own value");
  const stock = (code) => d.materials.find((row) => row.code === code).safetyKg;
  assert.deepEqual([stock("ZNO"), stock("CBS"), stock("S-80"), stock("NR-SVR10")], [12, 3, 9, 4], "safety stock edited in the dialog is saved to the material, ordered or not");
  assert.equal(stock("STA") ?? 0, 0, "an inactive material is not touched");
  assert.ok(d.audit.some((row) => row.action === "สั่งซื้อวัตถุดิบ" && row.detail === `${id} 2 รายการ`));
  const second = A.createPurchaseOrder(d, { lines: [poLine("ZNO")], sourceRequisition: "ใบเบิก" }, user);
  assert.equal(second, `PO-${rules.ymd(NOW)}-02`);
  assert.equal(d.purchaseOrders[0].id, second, "newest first");
  assert.equal(d.purchaseOrders[0].sourceRequisition, "ใบเบิก");
});

test("receiving a purchase line makes one lot per receipt; a short receipt keeps the rest on order until it arrives or the store closes it; the order becomes received when every line is done", () => {
  const d = fresh();
  const planner = ctx("planner");
  const id = A.createPurchaseOrder(d, { lines: [poLine("ZNO", { qtyKg: 40 }), poLine("CBS", { qtyKg: 10 })] }, planner);
  const lotsBefore = d.materialLots.length;
  rejects(() => A.receivePurchaseLine(d, { id: "PO-NOPE", materialCode: "ZNO", qtyKg: 1, expiry: NOW + DAY }, ctx("store")), /ไม่พบใบสั่งซื้อ/);
  rejects(() => A.receivePurchaseLine(d, { id, materialCode: "TMTD", qtyKg: 1, expiry: NOW + DAY }, ctx("store")), /ไม่พบวัตถุดิบ TMTD ในใบสั่งซื้อ/);
  rejects(() => A.receivePurchaseLine(d, { id, materialCode: "ZNO", qtyKg: 0, expiry: NOW + DAY }, ctx("store")), /มากกว่า 0/);
  rejects(() => A.receivePurchaseLine(d, { id, materialCode: "ZNO", qtyKg: 5, expiry: NOW - 1 }, ctx("store")), /อนาคต/);
  assert.equal(d.materialLots.length, lotsBefore, "a refused receipt makes no lot");
  assert.equal(d.purchaseOrders[0].lines[0].receivedKg, null);

  // ST corrects the actual quantity and the expiry; the supplier defaults to the PO number
  const lotNo = A.receivePurchaseLine(d, { id, materialCode: "ZNO", qtyKg: "38.5", expiry: NOW + 200 * DAY }, ctx("store"));
  const lot = d.materialLots.find((row) => row.lotNo === lotNo);
  assert.deepEqual([lot.materialCode, lot.qtyKg, lot.initialKg, lot.expiry, lot.supplier, lot.status, lot.location], ["ZNO", 38.5, 38.5, NOW + 200 * DAY, id, "available", "ห้องเคมี D-1"]);
  const line = d.purchaseOrders[0].lines[0];
  assert.deepEqual([line.receivedKg, line.lotNo, line.expiry, line.receivedAt, line.receivedBy], [38.5, lotNo, NOW + 200 * DAY, NOW, user("store").name]);
  assert.deepEqual(line.receipts, [{ kg: 38.5, lotNo, expiry: NOW + 200 * DAY, at: NOW, by: user("store").name }]);
  assert.equal(d.purchaseOrders[0].status, "ordered", "one line still open");
  // รับไม่ครบ (20261128020000): ส่วนที่เหลือยังค้างรับ รับเพิ่มได้เป็นล็อตใหม่ · ใบที่รับไปแล้วยกเลิกไม่ได้
  assert.equal(rules.poLineOpen(line), 1.5, "the 1.5 kg not delivered yet stay on order");
  rejects(() => A.cancelPurchaseOrder(d, { id }, planner), /รับเข้าหรือปิดยอดแล้ว/);
  const second = A.receivePurchaseLine(d, { id, materialCode: "ZNO", qtyKg: 1.5, expiry: NOW + 150 * DAY }, ctx("store"));
  assert.notEqual(second, lotNo, "every receipt makes its own lot");
  assert.deepEqual([line.receivedKg, line.lotNo, line.receipts.map((receipt) => [receipt.kg, receipt.lotNo])], [40, second, [[38.5, lotNo], [1.5, second]]]);
  assert.equal(rules.poLineDone(line), true);
  rejects(() => A.receivePurchaseLine(d, { id, materialCode: "ZNO", qtyKg: 1, expiry: NOW + DAY }, ctx("store")), /ZNO ในใบสั่งซื้อ .* รับครบแล้ว/);
  rejects(() => A.closePurchaseLine(d, { id, materialCode: "ZNO", reason: "ไม่ต้องรับแล้ว" }, ctx("store")), /รับครบแล้ว ไม่มียอดที่เหลือให้ปิด/);
  A.receivePurchaseLine(d, { id, materialCode: "CBS", qtyKg: 10, expiry: NOW + 100 * DAY, supplier: "ผู้ขาย ก" }, ctx("store"));
  assert.equal(d.materialLots.at(-1).supplier, "ผู้ขาย ก");
  assert.equal(d.purchaseOrders[0].status, "received");
  rejects(() => A.receivePurchaseLine(d, { id, materialCode: "CBS", qtyKg: 1, expiry: NOW + DAY }, ctx("store")), /รับครบแล้ว/);
  rejects(() => A.cancelPurchaseOrder(d, { id }, planner), /รับครบแล้ว/);

  // a cancelled order cannot be received; cancel only before any receipt
  const other = A.createPurchaseOrder(d, { lines: [poLine("ZNO")] }, planner);
  A.cancelPurchaseOrder(d, { id: other }, planner);
  const cancelled = d.purchaseOrders.find((row) => row.id === other);
  assert.deepEqual([cancelled.status, cancelled.cancelledAt], ["cancelled", NOW]);
  rejects(() => A.receivePurchaseLine(d, { id: other, materialCode: "ZNO", qtyKg: 1, expiry: NOW + DAY }, ctx("store")), /ถูกยกเลิกแล้ว/);
  rejects(() => A.cancelPurchaseOrder(d, { id: other }, planner), /ถูกยกเลิกไปแล้ว/);
  // the on-order quantity the purchase dialog subtracts follows the order: the cancelled and received ones no longer count
  const third = A.createPurchaseOrder(d, { lines: [poLine("ZNO", { qtyKg: 25 })] }, planner);
  assert.ok(third);
  const onOrder = rules.chemicalNeeds({ ...d, orders: [{ id: "W", status: "planned", recipeId: "RC-EPDM-DS01", recipeRevision: 3, targetKg: 60 }] }, ["W"], NOW).rows.find((row) => row.materialCode === "ZNO");
  assert.equal(onOrder.onOrderKg, 25);
});

test("purchasing rights on the database accounts: only ST (and the admin) order, receive and cancel; the planner group (even a manager), RB and the others only look", () => {
  const planner = { planner: true, role: "planner" }; // department PP
  const manager = { planner: true, role: "manager" }; // department manager or above
  const rb = { rb: true };
  const st = { st: true };
  const qa = { qa: true };
  const admin = { planner: true, role: "admin" };
  const d = fresh();
  const seeded = new Set((d.purchaseOrders ?? []).map((order) => order.id)); // ใบสั่งซื้อของชุดสาธิต
  const make = (flags) => A.createPurchaseOrder(d, { lines: [poLine("ZNO")] }, remoteCtx(flags));
  const receive = (id, flags) => A.receivePurchaseLine(d, { id, materialCode: "ZNO", qtyKg: 1, expiry: NOW + DAY }, remoteCtx(flags));
  // order: ST and the admin; the planner group, RB, QA and an account with no flag are refused and nothing is written
  for (const flags of [planner, manager, rb, qa, {}]) rejects(() => make(flags), /ไม่มีสิทธิ์: สั่งซื้อวัตถุดิบได้โดยแผนกคลังวัตถุดิบ \(ST\) เท่านั้น/);
  assert.equal(d.purchaseOrders.length, seeded.size, "the refused orders wrote nothing");
  const byAdmin = make(admin);
  const bySt = make(st);
  assert.deepEqual(d.purchaseOrders.map((order) => order.id).filter((id) => !seeded.has(id)).sort(), [byAdmin, bySt].sort());
  // receive: ST and the admin
  for (const flags of [planner, manager, rb, qa, {}]) rejects(() => receive(bySt, flags), /ไม่มีสิทธิ์: รับวัตถุดิบเข้าคลัง/);
  assert.equal(d.purchaseOrders.find((order) => order.id === bySt).lines[0].receivedKg, null, "the refused receipts wrote nothing");
  assert.ok(receive(bySt, st));
  assert.ok(receive(byAdmin, admin));
  // cancel: ST and the admin (an order with no received line is needed, so two more)
  const open = make(st);
  const open2 = make(admin);
  for (const flags of [planner, manager, rb, qa, {}]) rejects(() => A.cancelPurchaseOrder(d, { id: open }, remoteCtx(flags)), /ไม่มีสิทธิ์: ยกเลิกใบสั่งซื้อได้โดยแผนกคลังวัตถุดิบ \(ST\) เท่านั้น/);
  assert.equal(d.purchaseOrders.find((order) => order.id === open).status, "ordered", "the refused cancels wrote nothing");
  assert.equal(A.cancelPurchaseOrder(d, { id: open }, remoteCtx(st)), open);
  assert.equal(A.cancelPurchaseOrder(d, { id: open2 }, remoteCtx(admin)), open2);
  // the demo mode checks no rights in the actions, as before
  assert.ok(A.createPurchaseOrder(d, { lines: [poLine("ZNO")] }, ctx("viewer")));
});

test("a purchase order can mix chemical lines and purchased-part lines: a part line carries its unit and its own safety stock, and is received by quantity only", () => {
  const d = fresh();
  const planner = ctx("planner");
  const part = (code, extra = {}) => ({ materialCode: code, source: "bom", uom: "box", needKg: 7, availableKg: -2, shortageKg: 9, safetyKg: 10, qtyKg: 19, ...extra });
  rejects(() => A.createPurchaseOrder(d, { lines: [part("P-BOX-01", { uom: "" })] }, planner), /ไม่ทราบหน่วย/);
  rejects(() => A.createPurchaseOrder(d, { lines: [part("P-BOX-01"), part("P-BOX-01")] }, planner), /ซ้ำ/);
  rejects(() => A.createPurchaseOrder(d, { lines: [part("P-BOX-01", { safetyKg: -1 })] }, planner), /สต็อกขั้นต่ำ/);
  rejects(() => A.createPurchaseOrder(d, { lines: [part("")] }, planner), /รหัสของซื้อ/);
  const id = A.createPurchaseOrder(d, { lines: [poLine("ZNO", { qtyKg: 40 }), part("P-BOX-01"), part("P-STK-01", { uom: "pcs", qtyKg: 0 })], safety: { ZNO: "12", "P-BOX-01": "15" }, sourcePi: "PI-9" }, planner);
  const [po] = d.purchaseOrders;
  assert.deepEqual(po.lines.map((line) => [line.materialCode, line.source, line.uom]), [["ZNO", "rf", null], ["P-BOX-01", "bom", "box"]], "the zero-quantity part line is skipped");
  assert.equal(po.lines[1].safetyKg, 15, "the safety map wins over the line's own value, like a chemical");
  assert.deepEqual([po.lines[1].qtyKg, po.lines[1].availableKg, po.lines[1].receivedKg, po.lines[1].lotNo, po.lines[1].expiry], [19, -2, null, null, null]);
  assert.equal(d.materials.find((row) => row.code === "ZNO").safetyKg, 12, "the chemical keeps its own safety stock on the material");
  assert.ok(!d.materials.some((row) => row.code === "P-BOX-01"), "a part is not turned into a material");

  // รับบรรทัดของซื้อ: เฉพาะปริมาณ ไม่มีล็อต ไม่มีวันหมดอายุ
  const lots = d.materialLots.length;
  rejects(() => A.receivePurchaseLine(d, { id, materialCode: "P-BOX-01", qtyKg: 0 }, ctx("store")), /มากกว่า 0/);
  assert.equal(A.receivePurchaseLine(d, { id, materialCode: "P-BOX-01", qtyKg: "18.5" }, ctx("store")), "P-BOX-01");
  const received = d.purchaseOrders[0].lines[1];
  assert.deepEqual([received.receivedKg, received.lotNo, received.expiry, received.receivedAt, received.receivedBy], [18.5, null, null, NOW, user("store").name]);
  assert.equal(d.materialLots.length, lots, "a part receipt makes no lot");
  assert.equal(d.purchaseOrders[0].status, "ordered", "the chemical line is still open");
  // ของซื้อรับไม่ครบ (18.5 จาก 19): ส่วนที่เหลือค้างรับ ST ปิดยอดที่เหลือพร้อมเหตุผลได้ (ไม่แตะสต็อก ไม่มีล็อต)
  assert.equal(rules.poLineOpen(received), 0.5);
  rejects(() => A.closePurchaseLine(d, { id, materialCode: "P-BOX-01", reason: "ab" }, ctx("store")), /อย่างน้อย 3 ตัวอักษร/);
  rejects(() => A.closePurchaseLine(d, { id, materialCode: "P-BOX-01", reason: "ก".repeat(301) }, ctx("store")), /ยาวเกิน 300/);
  assert.equal(A.closePurchaseLine(d, { id, materialCode: "P-BOX-01", reason: "  ผู้ขายไม่มีของส่งเพิ่ม  " }, ctx("store")), "P-BOX-01");
  assert.deepEqual(received.closedRemainder, { kg: 0.5, reason: "ผู้ขายไม่มีของส่งเพิ่ม", at: NOW, by: user("store").name });
  assert.equal(d.materialLots.length, lots, "closing makes no lot");
  rejects(() => A.receivePurchaseLine(d, { id, materialCode: "P-BOX-01", qtyKg: 1 }, ctx("store")), /ปิดยอดที่เหลือแล้ว/);
  A.receivePurchaseLine(d, { id, materialCode: "ZNO", qtyKg: 40, expiry: NOW + 100 * DAY }, ctx("store"));
  assert.equal(d.purchaseOrders[0].status, "received", "the order is received once the chemical line is in and the part line is closed");
  assert.ok(d.audit.some((row) => row.action === "ตรวจสอบรับเข้าตามใบสั่งซื้อ" && row.detail.startsWith(`${id} P-BOX-01 18.5 box`)));
  assert.ok(d.audit.some((row) => row.action === "ปิดยอดที่เหลือของใบสั่งซื้อ" && row.detail === `${id} P-BOX-01 ไม่รับอีก 0.5 box — ผู้ขายไม่มีของส่งเพิ่ม`));
});

test("a part's safety stock keeps the stock page's 4 decimals: ST orders a part with the stored 4 decimals and may change it with the order, an admin without planner or ST flags may order but not change it, RB cannot order", () => {
  const d = fresh();
  const stCtx = remoteCtx({ st: true }); // ST orders and may change the stored safety stock with the order
  const line = { materialCode: "P-KG-01", source: "bom", uom: "kg", needKg: 2, availableKg: 0, shortageKg: 2, safetyKg: 1.2345, storedSafetyKg: 1.2345, qtyKg: 3 };
  A.createPurchaseOrder(d, { lines: [line], safety: { "P-KG-01": "1.2345" } }, stCtx);
  assert.equal(d.purchaseOrders[0].lines[0].safetyKg, 1.2345, "sent exactly as stored (the database compares numerics exactly)");
  // deny: an admin account without the planner or ST flag orders (the admin role) but cannot change a part's stored safety stock
  const adminOnly = remoteCtx({ role: "admin" });
  A.createPurchaseOrder(d, { lines: [line], safety: { "P-KG-01": "1.2345" } }, adminOnly);
  assert.equal(d.purchaseOrders[0].lines[0].safetyKg, 1.2345, "the unchanged value is accepted");
  const before = d.purchaseOrders.length;
  rejects(() => A.createPurchaseOrder(d, { lines: [{ ...line, safetyKg: 1.235 }], safety: { "P-KG-01": "1.235" } }, adminOnly), /ฝ่ายวางแผนหรือคลังวัตถุดิบ \(ST\)/);
  rejects(() => A.createPurchaseOrder(d, { lines: [line], safety: { "P-KG-01": "2" } }, adminOnly), /ฝ่ายวางแผนหรือคลังวัตถุดิบ \(ST\)/, "a change in the safety map alone is refused too");
  assert.equal(d.purchaseOrders.length, before, "a refused order is not created");
  // deny: RB (even with the planner-less master right) has no purchase right at all
  rejects(() => A.createPurchaseOrder(d, { lines: [line], safety: { "P-KG-01": "1.2345" } }, remoteCtx({ rb: true })), /ไม่มีสิทธิ์/);
  // allow: ST changes the stored safety stock with the order (the stored value is only the page's baseline)
  A.createPurchaseOrder(d, { lines: [{ ...line, safetyKg: 1.235 }], safety: { "P-KG-01": "1.235" } }, stCtx);
  assert.equal(d.purchaseOrders[0].lines[0].safetyKg, 1.235, "ST changes the part's safety stock with the order");
  // the admin is in the planner group as well as ST, so a changed safety stock comes with the order
  A.createPurchaseOrder(d, { lines: [{ ...line, safetyKg: 1.236 }], safety: { "P-KG-01": "1.236" } }, remoteCtx({ planner: true, role: "admin" }));
  assert.equal(d.purchaseOrders[0].lines[0].safetyKg, 1.236);
});

test("a missing recipe, material or record is named neutrally: no message prints undefined or null", () => {
  const d = fresh();
  const planner = ctx("planner");
  const base = { customer: "x", targetQty: 1, startDate: NOW, dueDate: NOW + DAY };
  // ไม่ได้เลือกสูตร: บอกให้เลือก (มีสูตรที่อนุมัติ) หรือบอกว่ายังไม่มีสูตรที่อนุมัติ (ไม่มีเลย)
  rejects(() => A.createOrder(d, { ...base, recipeId: "" }, planner), /กรุณาเลือกสินค้า \/ สูตร/);
  rejects(() => A.createOrder(d, base, planner), /กรุณาเลือกสินค้า \/ สูตร/);
  const none = fresh();
  none.recipes = none.recipes.filter((recipe) => recipe.status !== "approved");
  rejects(() => A.createOrder(none, { ...base, recipeId: "" }, planner), /ยังไม่มีสูตรที่อนุมัติ/);
  // รหัสที่ไม่มีในระบบยังบอกรหัสนั้น · รหัสที่ขาด = คำกลาง "ที่เลือก"
  rejects(() => A.createOrder(d, { ...base, recipeId: "RC-NOPE" }, planner), /^ไม่พบสูตร RC-NOPE$/);
  for (const missing of [undefined, null, "", "  "]) {
    rejects(() => A.setOrderStatus(d, { id: missing, status: "released" }, planner), /^ไม่พบใบสั่งผลิตที่เลือก$/);
    rejects(() => A.approveRecipe(d, { id: missing }, ctx("admin")), /^ไม่พบสูตรที่เลือก$/);
  }
  const message = (fn) => { try { fn(); } catch (error) { return error.message; } return ""; };
  for (const text of [
    message(() => A.createOrder(d, base, planner)),
    message(() => A.setOrderStatus(d, {}, planner)),
    message(() => A.approveRecipe(d, {}, ctx("admin"))),
    message(() => A.receivePurchaseLine(d, { id: undefined }, ctx("store"))),
  ]) assert.doesNotMatch(text, /undefined|null|NaN/, text);
});

test("closing the rest of a purchase order line is refused with its own wording, not the receive wording (7g)", () => {
  const d = fresh();
  const close = (flags) => () => A.closePurchaseLine(d, { id: "PO-NONE", materialCode: "ZNO", reason: "ผู้ขายไม่มีของส่งเพิ่ม" }, remoteCtx(flags));
  for (const flags of [{ planner: true, role: "planner" }, { planner: true, role: "manager" }, { rb: true }, { qa: true }, {}]) {
    rejects(close(flags), /^บัญชีนี้ไม่มีสิทธิ์: ปิดยอดที่เหลือของใบสั่งซื้อได้โดยแผนกคลังวัตถุดิบ \(ST\) เท่านั้น$/);
  }
  // ST passes the rights check (and then fails on the missing order, which is a different message)
  rejects(close({ st: true }), /ไม่พบใบสั่งซื้อ/);
});

// สูตรแบบน้ำหนัก: บรรทัดคือ { materialCode, stage 0..3, kg, unit, phr = kg } · batchKg คำนวณเป็นผลรวม kg
const weightForm = (over = {}) => ({
  id: "B-TEST", stages: STAGES, yieldPerKg: "6", dumpTol: "6",
  items: [
    { materialCode: "EPDM-55", stage: "0", kg: "10", unit: "kg" }, { materialCode: "ZNO", stage: "0", kg: "2", unit: "kg" },
    { materialCode: "STA", stage: "1", kg: "0.5", unit: "g" }, { materialCode: "CBS", stage: "1", kg: "0", unit: "g" },
    { materialCode: "S-80", stage: "2", kg: "0.24", unit: "g" }, { materialCode: "TMTD", stage: "3", kg: "0.04", unit: "g" },
  ], ...over,
});

test("weight recipes: createRecipe stores kg lines with phr equal to kg, keeps zero lines, computes batchKg and ignores a typed one", () => {
  const d = fresh();
  A.createRecipe(d, weightForm({ batchKg: "999" }), ctx("qc"));
  const recipe = d.recipes.find((row) => row.id === "B-TEST");
  assert.equal(recipe.batchKg, 12.78, "batchKg = 10 + 2 + 0.5 + 0 + 0.24 + 0.04");
  assert.deepEqual(recipe.items.map((item) => [item.materialCode, item.stage, item.kg, item.unit, item.phr]), [
    ["EPDM-55", 0, 10, "kg", 10], ["ZNO", 0, 2, "kg", 2], ["STA", 1, 0.5, "g", 0.5], ["CBS", 1, 0, "g", 0], ["S-80", 2, 0.24, "g", 0.24], ["TMTD", 3, 0.04, "g", 0.04],
  ]);
  assert.equal(recipe.stages.length, 2, "only stages 1 and 2 carry mixing parameters");
  assert.equal(recipe.status, "draft");
  assert.deepEqual(rules.partTotals(recipe).map((total) => [total.stage, total.kg]), [[0, 12], [1, 0.5], [2, 0.24], [3, 0.04]]);
  // ฉบับแก้ไขใหม่ของสูตรแบบน้ำหนักเป็นแบบน้ำหนัก และ batchKg คิดใหม่
  A.approveRecipe(d, { id: "B-TEST" }, ctx("manager"));
  const revision = A.saveRecipe(d, weightForm({ items: [{ materialCode: "ZNO", stage: 0, kg: 3.5, unit: "kg" }] }), ctx("qc"));
  assert.equal(revision, 2);
  const next = d.recipes.find((row) => row.id === "B-TEST" && row.revision === 2);
  assert.deepEqual([next.batchKg, next.items], [3.5, [{ materialCode: "ZNO", stage: 0, kg: 3.5, unit: "kg", phr: 3.5 }]]);
  assert.equal(d.recipes.find((row) => row.id === "B-TEST" && row.revision === 1).batchKg, 12.78, "the approved revision is untouched");
});

test("weight recipes: invalid input is refused in Thai — mixed with PHR, no weight above zero, bad part, bad unit, too many decimals, blank or negative amounts, duplicate material", () => {
  const d = fresh();
  const make = (items, over = {}) => () => A.createRecipe(d, weightForm({ items, ...over }), ctx("qc"));
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 1 }, { materialCode: "STA", stage: 1, phr: 5 }]), /ผสมกับ PHR ไม่ได้/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 0 }, { materialCode: "STA", stage: 1, kg: "0" }]), /มากกว่า 0 อย่างน้อย 1 รายการ/);
  rejects(make([{ materialCode: "ZNO", stage: 4, kg: 1 }]), /ขั้นของ ZNO/);
  rejects(make([{ materialCode: "ZNO", stage: -1, kg: 1 }]), /ขั้นของ ZNO/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 1, unit: "lb" }]), /หน่วยของ ZNO/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 0.00001 }]), /4 ตำแหน่ง/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 0.0005 }]), /ไม่น้อยกว่า 0.001 kg/, "a non-zero weight under 1 g is refused like the database");
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 10000.5 }]), /ไม่เกิน 10,000 kg/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 1e6 }]), /ไม่เกิน 10,000 kg/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: "" }]), /กรุณาระบุปริมาณของ ZNO/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: -1 }]), /0 ขึ้นไป/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: "abc" }]), /0 ขึ้นไป/);
  rejects(make([{ materialCode: "ZNO", stage: 0, kg: 1 }, { materialCode: "ZNO", stage: 1, kg: 2 }]), /ซ้ำในสูตร/);
  rejects(make([{ materialCode: "", stage: 0, kg: 3 }]), /ยังไม่ได้เลือกวัตถุดิบ/);
  rejects(make([]), /อย่างน้อย 1 รายการ/);
  assert.ok(!d.recipes.some((row) => row.id === "B-TEST"), "nothing was saved");
  // ขอบเขต: 0.001 kg (1 g) และ 10000 kg รับได้ · 0 = ไม่ใส่
  A.createRecipe(d, weightForm({ id: "B-LIMIT", items: [{ materialCode: "ZNO", stage: 0, kg: 10000 }, { materialCode: "STA", stage: 1, kg: 0.001, unit: "g" }, { materialCode: "CBS", stage: 2, kg: 0 }] }), ctx("qc"));
  assert.equal(d.recipes.find((row) => row.id === "B-LIMIT").batchKg, 10000.001);
  // แถวว่างทั้งแถวถูกข้าม · ไม่ระบุขั้น = ขั้น 1 · ไม่ระบุหน่วย = kg
  A.createRecipe(d, weightForm({ items: [{ materialCode: "ZNO", kg: 2 }, { materialCode: "", kg: "" }] }), ctx("qc"));
  assert.deepEqual(d.recipes.find((row) => row.id === "B-TEST").items, [{ materialCode: "ZNO", stage: 1, kg: 2, unit: "kg", phr: 2 }]);
});

test("weight recipes: a PHR recipe saves exactly as before (stage 1|2, no kg, typed batchKg) and refuses a duplicate material", () => {
  const d = fresh();
  A.createRecipe(d, recipeForm({ items: [{ materialCode: "ZNO", phr: "5", stage: "2" }, { materialCode: "STA", phr: "1" }] }), ctx("qc"));
  const recipe = d.recipes.find((row) => row.id === "RC-NEW");
  assert.deepEqual(recipe.items, [{ materialCode: "ZNO", phr: 5, stage: 2 }, { materialCode: "STA", phr: 1, stage: 1 }]);
  assert.equal(recipe.batchKg, 40);
  assert.equal(rules.isWeightRecipe(recipe), false);
  rejects(() => A.createRecipe(d, recipeForm({ id: "RC-DUP", items: [{ materialCode: "ZNO", phr: 5 }, { materialCode: "ZNO", phr: 1 }] }), ctx("qc")), /ซ้ำในสูตร/);
  // สูตร PHR ที่มีอยู่เดิมในชุดสาธิตไม่ถูกแปลง
  assert.ok(d.recipes.filter((row) => row.id.startsWith("RC-")).every((row) => !rules.isWeightRecipe(row) && row.items.every((item) => !("kg" in item))));
});

test("weight recipes: a requisition of DEMO-W01 issues the lines of all four parts, skips the zero lines and mixing works on it", () => {
  const d = fresh();
  const order = A.createOrder(d, { customer: "ลูกค้าทดสอบ", customerPo: "PO-W01", recipeId: "DEMO-W01", targetQty: 900, color: "ดำ", startDate: NOW, dueDate: NOW + 5 * DAY }, ctx("planner"));
  A.setOrderStatus(d, { id: order, status: "released" }, ctx("planner"));
  const reqId = A.createRequisition(d, { orderId: order }, ctx("store"));
  const req = d.requisitions.find((row) => row.id === reqId);
  assert.equal(req.batches, 2, "900 m ÷ 6 m per kg = 150 kg ÷ 75.6 kg per batch, rounded up");
  assert.equal(req.totalKg, 151.2);
  assert.deepEqual([...new Set(req.lines.map((line) => line.stage))], [0, 1, 2, 3], "lines carry stages 0..3 in part order");
  assert.ok(!req.lines.some((line) => ["DM-CH-06", "DM-CH-07"].includes(line.materialCode)), "zero-weight lines are never requisitioned");
  const kgOf = (code) => req.lines.filter((line) => line.materialCode === code).reduce((sum, line) => sum + line.actualKg, 0);
  assert.equal(+kgOf("DM-RUB-A").toFixed(4), 22, "2 batches × 11 kg");
  assert.equal(+kgOf("DM-CH-03").toFixed(4), 1.6, "2 batches × 800 g");
  assert.equal(+req.lines.reduce((sum, line) => sum + line.actualKg, 0).toFixed(4), 151.2, "every kilogram of the sheet is issued");
  // ผสมจากใบเบิกนี้: ยางที่ได้เทียบกับวัตถุดิบที่จ่ายทั้งสี่ส่วน
  const stages = d.recipes.find((row) => row.id === "DEMO-W01").stages;
  // หนึ่งล็อตต่อหนึ่งชุดผสม: น้ำหนักเทียบกับวัตถุดิบต่อชุด (151.2 ÷ 2) และใบเบิกใช้หมดเมื่อครบสองชุด
  rejects(() => A.recordMixing(d, { reqId, batchNo: 1, stages, outputKg: 140 }, ctx("mixer")), /เกินวัตถุดิบที่จ่ายต่อชุดผสม \(75\.60 kg\)/);
  const lotId = A.recordMixing(d, { reqId, batchNo: 1, stages, outputKg: 70 }, ctx("mixer"));
  const params = d.lots.find((row) => row.id === lotId).params;
  assert.deepEqual([params.batchNo, params.batches], [1, 1]);
  assert.equal(req.status, "issued", "batch 2 is still waiting");
  const second = A.recordMixing(d, { reqId, batchNo: 2, stages, outputKg: 70 }, ctx("mixer"));
  assert.deepEqual([req.status, req.consumedBy], ["consumed", second]);
  rejects(() => A.createRequisition(d, { orderId: order }, ctx("store")), /เบิกเคมีครบตามที่ใบสั่งผลิตต้องใช้แล้ว/);
});

test("สูตร: ค่าเผื่ออุณหภูมิปล่อยยางและเวลาตากตั้งเป็น 0 ได้ · ว่าง = ค่าเริ่มต้น · นอกช่วงถูกปฏิเสธ", () => {
  const d = fresh();
  A.createRecipe(d, recipeForm({ id: "RC-ZERO", dumpTol: "0", restHours: 0 }), ctx("qc"));
  const zero = d.recipes.find((row) => row.id === "RC-ZERO");
  assert.equal(zero.dumpTol, 0, "0 ไม่ถูกแทนด้วยค่าเริ่มต้น");
  assert.equal(zero.restHours, 0);
  A.createRecipe(d, recipeForm({ id: "RC-BLANK", dumpTol: " ", restHours: null }), ctx("qc"));
  const blank = d.recipes.find((row) => row.id === "RC-BLANK");
  assert.deepEqual([blank.dumpTol, blank.restHours], [5, 4]);
  A.createRecipe(d, recipeForm({ id: "RC-SET", dumpTol: "7.5", restHours: "12" }), ctx("qc"));
  const set = d.recipes.find((row) => row.id === "RC-SET");
  assert.deepEqual([set.dumpTol, set.restHours], [7.5, 12]);
  rejects(() => A.createRecipe(d, recipeForm({ id: "RC-BAD", dumpTol: "-1" }), ctx("qc")), /ค่าเผื่ออุณหภูมิปล่อยยาง/);
  rejects(() => A.createRecipe(d, recipeForm({ id: "RC-BAD", dumpTol: "101" }), ctx("qc")), /0 ถึง 100/);
  rejects(() => A.createRecipe(d, recipeForm({ id: "RC-BAD", restHours: "abc" }), ctx("qc")), /เวลาตากขั้นต่ำ/);
  rejects(() => A.createRecipe(d, recipeForm({ id: "RC-BAD", restHours: "1001" }), ctx("qc")), /0 ถึง 1000/);
});

test('batch 1: corrections and cancels need the RB head and a 3-300 character reason in database mode; the demo mode keeps its own rules', () => {
  const d = fresh();
  const lot = d.lots.find((row) => row.stage === 'curing' && !d.transfers.some((transfer) => transfer.lotId === row.id))
    ?? d.lots.find((row) => row.stage === 'finishing' && !d.fgBoxes.some((box) => box.lotId === row.id && box.status !== 'pending_wh'));
  const staff = { ...ctx('curer'), remote: true, user: { ...user('curer'), rb: true, rbHead: false } };
  const head = { ...ctx('manager'), remote: true, user: { ...user('manager'), rb: true, rbHead: true } };
  rejects(() => A.cancelLot(d, { lotId: lot.id, reason: 'บันทึกซ้ำ' }, staff), new RegExp(rules.FIX_FORBIDDEN_TEXT));
  rejects(() => A.cancelLot(d, { lotId: lot.id, reason: 'ab' }, head), /กรุณาระบุเหตุผล/);
  rejects(() => A.cancelLot(d, { lotId: lot.id, reason: 'x'.repeat(301) }, head), /เหตุผลยาวเกิน 300/);
  rejects(() => A.correctLot(d, { lotId: lot.id, reason: 'ไม่มีอะไรเปลี่ยน', goodQty: lot.goodQty }, head), /ไม่มีค่าที่เปลี่ยน/);
  const source = d.transfers.find((transfer) => transfer.id === lot.sources[0].id);
  const remaining = source.remaining;
  A.cancelLot(d, { lotId: lot.id, reason: 'บันทึกซ้ำ' }, head);
  assert.deepEqual([lot.cancelled.reason, lot.cancel.reason, Math.round((source.remaining - remaining) * 1000) / 1000], ['บันทึกซ้ำ', 'บันทึกซ้ำ', lot.sources[0].qty], 'the marker rides on the row in database mode and the source gets its quantity back');
  assert.equal(A.transferableQty(lot, NOW), 0, 'a cancelled lot sends nothing');
  rejects(() => A.cancelLot(d, { lotId: lot.id, reason: 'บันทึกซ้ำ' }, head), /ถูกยกเลิกไปแล้ว/);
  // โหมดสาธิต: ไม่ตรวจสิทธิ์ในคำสั่ง และไม่มีเครื่องหมาย
  const e = fresh();
  const other = e.lots.find((row) => row.id === lot.id);
  A.cancelLot(e, { lotId: other.id, reason: 'สาธิต' }, ctx('curer'));
  assert.deepEqual([other.cancelled.reason, other.cancel], ['สาธิต', undefined]);
});

// ---------- หนึ่งล็อตผสมต่อหนึ่งชุดผสม ----------
test("mixing batches: an old whole lot holds every batch, a cancelled lot holds none, and the returnable share rounds like the database", () => {
  const requisition = { id: "REQ-1", batches: 3 };
  const lot = (id, params, extra = {}) => ({ id, stage: "mixing", sources: [{ type: "requisition", id: "REQ-1" }], params, ...extra });
  assert.deepEqual(rules.waitingBatches(requisition, []), [1, 2, 3]);
  assert.deepEqual(rules.waitingBatches(requisition, [lot("MX-2", { batchNo: 2 }), lot("MX-1", { batchNo: 1 }, { cancelled: { at: 1 } })]), [1, 3]);
  assert.deepEqual(rules.requisitionBatches(requisition, [lot("MX-9", { batches: 3 })]).map((row) => row.lot?.id), ["MX-9", "MX-9", "MX-9"], "an old lot without batchNo is the whole requisition");
  assert.equal(rules.mixedText(requisition, [lot("MX-2", { batchNo: 2 })]), "ผสมแล้ว 1/3 ชุด");
  assert.equal(rules.mixedText({ id: "REQ-1", batches: 1 }, []), "", "one batch has no count");

  const two = { id: "REQ-1", batches: 2 };
  const one = [lot("MX-1", { batchNo: 1 })];
  assert.equal(rules.returnableKgOf(two, { actualKg: 1.234567891 }, []), 1.234567891, "nothing mixed = the issued kilograms exactly");
  assert.equal(rules.returnableKgOf(two, { actualKg: 1.0005 }, one), 0.5003, "an exact half rounds up, as round(numeric, 4) does");
  assert.equal(rules.returnableKgOf(requisition, { actualKg: 10 }, one), 6.6667);
  assert.equal(rules.returnableKgOf(two, { actualKg: null }, one), 0);
  // ยอดเกิน 4 ตำแหน่ง (ใบเก่าที่ชั่งมือ): ปัดครั้งเดียวตอนท้าย ไม่ปัดยอดที่จ่ายก่อนคูณ
  assert.equal(rules.returnableKgOf({ id: "REQ-1", batches: 7 }, { actualKg: 20.681672 }, one), 17.7271);
  assert.equal(rules.returnableKgOf(two, { actualKg: 0.0003 }, one), 0.0002);
});

test("a completed work order's RB requisition takes back the unmixed batches once; after that its mixing lot can be corrected but not cancelled", () => {
  const d = fresh();
  const req = d.requisitions.find((row) => row.status === "issued" && row.lines.some((line) => line.actualKg > 0));
  const order = d.orders.find((row) => row.id === req.orderId);
  order.status = "in_progress";
  req.batches = 3;
  req.store = "RB";
  for (const line of req.lines) d.materialLots.find((lot) => lot.lotNo === line.lotNo).initialKg += 10000;
  const recipe = rules.recipeOf(d.recipes, req.recipeId, req.recipeRevision);
  const perBatch = req.lines.reduce((sum, line) => sum + line.actualKg, 0) / 3;
  const lotId = A.recordMixing(d, { reqId: req.id, batchNo: 1, machine: "BM-02 Banbury 110L", shift: "D", stages: recipe.stages, outputKg: +(perBatch - 1).toFixed(2), scrapKg: 0 }, ctx());
  order.status = "completed";
  const full = req.lines.map((line) => line.actualKg);
  const share = req.lines.map((line) => rules.returnableKgOf(req, line, d.lots));
  assert.ok(share.every((kg, index) => kg < full[index]));
  req.store = "ST";
  rejects(() => A.returnRequisition(d, { id: req.id, kgs: share }, ctx()), /ของใบสั่งผลิตที่ถูกยกเลิก$/);
  req.store = "RB";
  rejects(() => A.returnRequisition(d, { id: req.id, kgs: full, note: "คืนเต็ม" }, ctx()), /ส่วนที่ยังไม่ผสม/);
  rejects(() => A.returnRequisition(d, { id: req.id, kgs: share.map(() => 0) }, ctx()), /กรุณาระบุเหตุผล/);
  A.returnRequisition(d, { id: req.id, kgs: share }, ctx());
  assert.deepEqual(req.lines.map((line) => line.returnedKg), share);
  rejects(() => A.returnRequisition(d, { id: req.id, kgs: share }, ctx()), /รับคืนแล้ว/);
  rejects(() => A.cancelLot(d, { lotId, reason: "บันทึกซ้ำ" }, ctx()), new RegExp(`ใบเบิก ${req.id} คืนเคมีเข้าคลังแล้ว ยกเลิกล็อตผสมไม่ได้`));
  const lot = d.lots.find((row) => row.id === lotId);
  assert.equal(lot.cancelled, undefined);
  A.correctLot(d, { lotId, reason: "ชั่งใหม่", goodQty: +(lot.goodQty - 0.5).toFixed(2) }, ctx());
  assert.equal(lot.corrections.length, 1);
});

test("mixing is offered only for work orders the database takes a mixing lot for: released, in progress or on hold", () => {
  const statuses = ["planned", "released", "in_progress", "on_hold", "completed", "cancelled"];
  const data = {
    orders: statuses.map((status) => ({ id: status, status })),
    requisitions: statuses.map((status) => ({ id: `R-${status}`, orderId: status, status: "issued", lines: [] })),
  };
  assert.deepEqual(rules.mixableRequisitions(data).map((row) => row.orderId), ["released", "in_progress", "on_hold"]);
});

// ---------- ใบมาตรฐานการผลิต ----------
const STD_VALUES = () => ({
  extrusion: { plate: "20", rpm: "30" }, raw: { od: { target: "20" } },
  oven: { temp: { target: "92" }, min: { target: "60" } },
});
// สิทธิ์ตรวจเฉพาะบัญชีของโหมดฐานข้อมูล (โหมดสาธิตซ่อนปุ่มที่หน้าจอ)
const STD_ACCOUNTS = {
  planner: { id: "e-pp", name: "ฝ่ายวางแผน ทดสอบ", role: "planner", roleCode: "employee", dept: "PP", planner: true },
  staff: { id: "e-rb", name: "พนักงาน RB ทดสอบ", role: "rb", roleCode: "employee", dept: "RB", rb: true },
  head: { id: "e-rbh", name: "หัวหน้า RB ทดสอบ", role: "manager", roleCode: "department_manager", dept: "RB", planner: true, rb: true, rbHead: true },
  qaHead: { id: "e-qah", name: "หัวหน้า QA ทดสอบ", role: "qc", roleCode: "assistant_department_manager", dept: "QA", qa: true },
};
const account = (who) => ({ now: NOW, user: STD_ACCOUNTS[who], remote: true, idSuffix: () => "abc123" });
const STD_ROW = (extra = {}) => ({ itemCode: "RB-DM09-01-BK01-500-0-20", color: "", customer: "", values: STD_VALUES(), ...extra });

test("standard sheets: the colour leaves the code, one open draft per code + colour + customer, and an approved sheet is never edited in place", () => {
  const d = fresh();
  const id = A.saveStandard(d, STD_ROW(), account("planner"));
  const row = () => d.standards.find((entry) => entry.id === id);
  assert.match(id, /^STD-\d{8}-/);
  assert.deepEqual([row().itemCode, row().color, row().rev, row().status], ["RB-DM09-01-500-0-20", "BK01", 1, "draft"]);
  rejects(() => A.saveStandard(d, STD_ROW({ color: "RD02" }), account("planner")), /สีในรหัสยาง \(BK01\) ไม่ตรงกับสีของใบ/);
  rejects(() => A.saveStandard(d, STD_ROW(), account("planner")), /มีร่างของรหัส สี และลูกค้านี้อยู่แล้ว \(Rev\.1\)/);
  const own = A.saveStandard(d, STD_ROW({ customer: "ลูกค้า ทดสอบ" }), account("planner"));
  assert.equal(d.standards.find((entry) => entry.id === own).rev, 1, "a customer's sheet counts its own revisions");
  rejects(() => A.saveStandard(d, { ...STD_ROW(), id, values: { ...STD_VALUES(), oven: { temp: { target: "ร้อน" } } } }, account("planner")), /./);
  A.approveStandards(d, { ids: [id] }, account("head"));
  rejects(() => A.saveStandard(d, { ...STD_ROW(), id }, account("planner")), /แก้ไม่ได้ ให้ออก Rev\. ใหม่/);
});

test("standard sheets: approval is all or nothing, retires the revision in use, and belongs to the RB head", () => {
  const d = fresh();
  const first = A.saveStandard(d, STD_ROW(), account("planner"));
  for (const who of ["planner", "staff", "qaHead"]) rejects(() => A.approveStandards(d, { ids: [first] }, account(who)), /ไม่มีสิทธิ์/);
  A.approveStandards(d, { ids: [first] }, account("head"));
  const second = A.saveStandard(d, STD_ROW({ values: { ...STD_VALUES(), oven: { temp: { target: "95" }, min: { target: "60" } } } }), account("planner"));
  const incomplete = A.saveStandard(d, STD_ROW({ itemCode: "RB-DM09-01-BK01-500-0-30", values: { oven: { temp: { target: "92" } } } }), account("head"));
  const status = (id) => d.standards.find((row) => row.id === id).status;
  rejects(() => A.approveStandards(d, { ids: [second, incomplete] }, account("head")), /ยังอนุมัติไม่ได้: ไม่มี/);
  assert.deepEqual([first, second, incomplete].map(status), ["approved", "draft", "draft"], "one bad sheet approves nothing");
  A.approveStandards(d, { ids: [second] }, account("head"));
  assert.deepEqual([first, second].map(status), ["retired", "approved"]);
  assert.ok(d.standards.find((row) => row.id === first).retiredAt > 0);
  assert.deepEqual([d.standards.find((row) => row.id === second).rev, d.standards.find((row) => row.id === second).approvedBy], [2, account("head").user.name]);
  assert.match(d.audit[0].action, /อนุมัติใบมาตรฐาน/);
});

test("standard sheets: planning edits values but not tolerances; the department tolerances keep their history and change later lots only", () => {
  const d = fresh();
  const id = A.saveStandard(d, STD_ROW({ values: { ...STD_VALUES(), oven: { temp: { target: "92" }, min: { target: "60" } } } }), account("planner"));
  const withTol = { ...STD_VALUES(), raw: { od: { target: "20", tol: "0.4" } } };
  rejects(() => A.saveStandard(d, { ...STD_ROW(), id, values: withTol }, account("planner")), /ไม่มีสิทธิ์/);
  A.saveStandard(d, { ...STD_ROW(), id, values: withTol }, account("head"));
  assert.equal(d.standards.find((row) => row.id === id).values.raw.od.tol, 0.4);
  for (const who of ["planner", "staff"]) rejects(() => A.saveStandardTol(d, { id: "raw", tol: "1" }, account(who)), /ไม่มีสิทธิ์/);
  rejects(() => A.saveStandard(d, { ...STD_ROW(), id, values: { ...withTol, oven: { temp: { target: "99" }, min: { target: "60" } } } }, account("qaHead")), /ไม่มีสิทธิ์/);
  A.saveStandard(d, { ...STD_ROW(), id, values: { ...withTol, raw: { od: { target: "20", tol: "0.5" } }, oven: { temp: { target: "92" }, min: { target: "60" } } } }, account("qaHead"));
  assert.equal(d.standards.find((row) => row.id === id).values.raw.od.tol, 0.5, "the QA head changes tolerances only");
  rejects(() => A.saveStandardTol(d, { id: "nope", tol: "1" }, account("head")), /ไม่พบค่าเผื่อที่เลือก/);
  rejects(() => A.saveStandardTol(d, { id: "raw", tol: "-1" }, account("head")), /ตั้งแต่ 0 ขึ้นไป/);
  assert.deepEqual(A.saveStandardTol(d, { tols: { ovenMin: "8", hcmLow: "5", hcmHigh: "", raw: "" } }, account("head")), ["ovenMin", "hcmHigh"], "only what changed is written");
  const tol = (key) => d.standardTols.find((row) => row.id === key);
  assert.deepEqual([tol("ovenMin").tol, tol("hcmHigh").tol, tol("hcmHigh").history.length], [8, null, 2]);
  assert.deepEqual(d.lots.filter((lot) => lot.params?.std || lot.params?.steps?.some((step) => step.std)).map((lot) => lot.qc), fresh().lots.filter((lot) => lot.params?.std || lot.params?.steps?.some((step) => step.std)).map((lot) => lot.qc), "recorded lots are not judged again");
});
