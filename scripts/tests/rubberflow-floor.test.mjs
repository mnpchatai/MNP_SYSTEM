import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// งานหน้าเครื่องของ RubberFlow (modules/rubberflow-floor.js · spec: docs/specs/rubberflow-floor.md): คิวงาน ช่องของแต่ละขั้น
// ค่าที่เติมให้ และคำสั่งที่ส่ง · เดินงานจริงผ่าน modules/rubberflow-actions.js ทุกขั้น ไม่ปั้นล็อตเอง
const require = createRequire(import.meta.url);
const R = require("../../modules/rubberflow-rules.js");
globalThis.MNP_RUBBERFLOW_RULES = R;
const A = require("../../modules/rubberflow-actions.js");
globalThis.MNP_RUBBERFLOW_ACTIONS = A;
const seed = require("../../modules/rubberflow-seed.js");
const F = require("../../modules/rubberflow-floor.js");

const NOW = Date.parse("2026-10-28T10:00:00+07:00");
const { HOUR, DAY } = R;
const STAFF = { name: "สมชาย หน้างาน", role: "station" };
const ENV = { shift: "D", machine: (station) => ({ mixing: "BM-02 Banbury 110L", extrusion: "EX-11 Extruder Ø90", die: "DIE-DS-01" })[station] ?? "" };
const STAGES = [
  { stage: 1, mixerTemp: 80, dumpTemp: 115, mixMin: 3, restHours: 4 },
  { stage: 2, mixerTemp: 90, dumpTemp: 140, mixMin: 2, restHours: 4 },
  { stage: 3, mixerTemp: 60, dumpTemp: 95, mixMin: 2, restHours: 0 },
];
const CURE = {
  oven: { temp: { target: 160, tol: 5 }, time: { target: 240, tol: 10 } },
  hcm: { temp: { target: 200, tol: 6 }, time: { target: 150, tol: 10 }, pressure: { target: 150, tol: 15 } },
  route: "oven_hcm",
};

// ข้อมูลของยางแบบ JBP-07: สูตรสามขั้น ตาก 4 / 4 / 0 ชม. · อบ Oven ต่อด้วย HCM · ใบเบิกจ่ายครบ รอผสม
function floor({ batches = 1, priority = "normal", dueDays = 5 } = {}) {
  const full = seed.buildSeed(NOW);
  const base = full.recipes.find((row) => row.id === "RC-EPDM-DS01" && row.status === "approved");
  const d = { ...full, orders: [], requisitions: [], lots: [], transfers: [], fgBoxes: [], qcRecords: [], ncrs: [] };
  d.recipes = [...full.recipes, { ...structuredClone(base), id: "RC-JBP07", productCode: "JBP-07", revision: 1, stages: structuredClone(STAGES), restHours: 0 }];
  d.cureSpecs = [{ id: "JBP-07", cure: structuredClone(CURE) }];
  for (const lot of d.materialLots) { lot.qtyKg += 5000; lot.rbKg = 5000; }
  const reqId = addRequisition(d, { batches, priority, dueDays });
  return { d, reqId };
}
function addRequisition(d, { batches = 1, priority = "normal", dueDays = 5, issuedAt = NOW - HOUR } = {}) {
  const at = { now: issuedAt, user: { name: "วางแผน", role: "admin" } };
  const recipe = d.recipes.find((row) => row.id === "RC-JBP07");
  const orderId = A.createOrder(d, { recipeId: "RC-JBP07", customer: "ลูกค้าทดสอบ", targetQty: Math.floor(batches * recipe.batchKg * recipe.yieldPerKg), startDate: NOW, dueDate: NOW + dueDays * DAY, priority }, at);
  Object.assign(d.orders.find((row) => row.id === orderId), { demoItemCode: "JBP-07" });
  A.setOrderStatus(d, { id: orderId, status: "released" }, at);
  return A.createRequisition(d, { orderId, batches }, at);
}
const view = (d) => R.activeData(d);
const jobs = (d, now) => F.jobsOf(view(d), now);
const only = (d, now, station) => { const list = jobs(d, now).filter((job) => job.station === station); assert.equal(list.length, 1, `${station}: ${list.map((job) => job.key)}`); return list[0]; };
// กรอกฟอร์มแล้วบันทึกเหมือนหน้าจอ: ตรวจ → สร้างคำสั่ง → action
function save(d, job, values, now, user = STAFF) {
  const draft = F.emptyDraft();
  for (const [key, value] of Object.entries(values)) F.setValue(draft, key, value);
  assert.equal(F.check(job, draft, view(d), ENV), null);
  const { action, row } = F.payloadOf(job, draft, view(d), ENV);
  return A[action](d, row, { now, user });
}

test("JBP-07 runs step by step to the hand-over without a transfer note", () => {
  const { d, reqId } = floor();
  let job = only(d, NOW, "mixing");
  assert.deepEqual([job.status, job.label, job.ref, job.final, job.track], ["ready", "ผสมขั้น 1", reqId, false, ["ขั้น 1", "ขั้น 2", "ขั้น 3"]]);
  assert.ok(!F.fieldsOf(job, null, view(d), ENV).some((field) => field.k === "goodQty"), "the weight is asked at the last step only");
  save(d, job, {}, NOW);
  const mixId = d.lots[0].id;
  assert.match(mixId, /^MX-/);
  assert.equal(d.lots.length, 1);

  job = only(d, NOW + HOUR, "mixing");
  assert.deepEqual([job.status, job.label, job.ref, job.readyAt, F.canStart(job)], ["rest", "ผสมขั้น 2", mixId, NOW + 4 * HOUR, false]);
  assert.throws(() => save(d, job, {}, NOW + HOUR), /ตาก/, "a step cannot start before its rest is over");
  assert.equal(view(d).lots.length, 0, "an unfinished lot is not in any total");

  job = only(d, NOW + 4 * HOUR, "mixing");
  assert.equal(job.status, "ready");
  save(d, job, {}, NOW + 4 * HOUR, { name: "คนที่สอง", role: "station" });
  assert.deepEqual(d.lots[0].params.stages.map((row) => [row.stage, row.by, row.at]), [[1, STAFF.name, NOW], [2, "คนที่สอง", NOW + 4 * HOUR]], "every step keeps its own person and time");

  const third = NOW + 8 * HOUR;
  job = only(d, third, "mixing");
  assert.deepEqual([job.label, job.final], ["ผสมขั้น 3", true]);
  save(d, job, { goodQty: "58", scrapQty: "0,4", scrapReason: "ปนเปื้อน" }, third);
  assert.equal(d.lots.length, 1, "one batch stays one record");
  assert.deepEqual([d.lots[0].goodQty, d.lots[0].scrapQty, d.lots[0].inProgress ?? false, d.lots[0].qc], [58, 0.4, false, "pass"]);
  assert.equal(d.requisitions.find((row) => row.id === reqId).status, "consumed");

  job = only(d, third, "extrusion");
  assert.deepEqual([job.status, job.sourceLot, job.qty], ["rush", mixId, 58], "a step with no rest goes to the top group at once");
  save(d, job, { useQty: "40", thickness: "2.5", width: "18", weightPerM: "160", goodQty: "110" }, third + HOUR);
  job = only(d, third + HOUR, "extrusion");
  assert.equal(job.qty, 18, "the rest of the lot stays in the queue");
  assert.equal(F.check(job, { values: { useQty: "19" }, touched: { useQty: true } }, view(d), ENV).k, "useQty");

  job = only(d, third + 2 * HOUR, "curing");
  assert.deepEqual([job.label, job.twoStep, job.track], ["อบ Oven", true, ["Oven", "HCM"]]);
  assert.ok(!F.fieldsOf(job, null, view(d), ENV).some((field) => ["method", "goodQty"].includes(field.k)), "no method to choose, no yield after the Oven");
  save(d, job, { moldId: "CL-UHF-01" }, third + 2 * HOUR);
  const cureId = d.lots.find((lot) => lot.stage === "curing").id;
  job = only(d, third + 2 * HOUR, "curing");
  assert.deepEqual([job.status, job.label, job.openLot], ["rush", "อบ HCM", cureId]);
  save(d, job, { moldId: "CL-UHF-01", goodQty: "108", scrapQty: "2", scrapReason: F.OTHER, scrapOther: "ขอบฉีก" }, third + 3 * HOUR);
  const cured = d.lots.find((lot) => lot.id === cureId);
  assert.equal(d.lots.filter((lot) => lot.stage === "curing").length, 1, "Oven and HCM are one lot");
  assert.deepEqual([cured.params.route, cured.params.steps.map((row) => row.method), cured.goodQty, cured.scrapReason, cured.qc], ["oven_hcm", ["oven", "hcm"], 108, "ขอบฉีก", "pass"]);

  job = only(d, third + 4 * HOUR, "finishing");
  save(d, job, { goodQty: "108", result: "pass:customer" }, third + 4 * HOUR);
  assert.equal(d.transfers.length, 0, "no transfer note anywhere on the way");
  assert.equal(d.lots.find((lot) => lot.stage === "finishing").boxes, 2);
  assert.deepEqual(jobs(d, third + 4 * HOUR).map((row) => row.station), ["extrusion"], "only the unused part of the mixed lot is left");
});

test("the queue is ordered: straight on, ready (urgent, then due), resting (nearest first), held", () => {
  const { d } = floor({ batches: 4, dueDays: 9 });
  const step = (batchNo, now, values = {}) => save(d, jobs(d, now).find((job) => job.station === "mixing" && job.batchNo === batchNo && job.order.id === d.orders.at(-1).id), values, now);
  const first = d.orders[0].id;
  addRequisition(d, { dueDays: 2 });
  addRequisition(d, { dueDays: 8, priority: "urgent" });
  assert.equal(d.orders.at(-1).id, first, "new orders come first in the list");
  step(1, NOW - 9 * HOUR); step(1, NOW - 5 * HOUR); step(1, NOW - HOUR, { goodQty: "58" });
  step(2, NOW - HOUR);
  step(3, NOW - 2 * HOUR);
  step(4, NOW - 9 * HOUR); step(4, NOW - 5 * HOUR); step(4, NOW - HOUR, { goodQty: "58", dumpTemp: "108" });
  const list = jobs(d, NOW);
  assert.deepEqual(list.map((job) => [job.status, job.batchNo, job.urgent]), [["rush", 1, false], ["ready", 1, true], ["ready", 1, false], ["rest", 3, false], ["rest", 2, false], ["hold", 4, false]]);
  assert.ok(list[1].due > list[2].due, "urgent goes before an earlier due date");
  assert.equal(F.readyCount(list), 3);
  assert.equal(F.readyCount(list, "extrusion"), 1);
  assert.deepEqual(F.groupsOf(list).map((group) => [group.label, group.jobs.length]), [["ทำต่อทันที", 1], ["พร้อมทำ", 2], ["กำลังตาก", 2], ["กักรอ QC", 1]]);
  assert.match(list.at(-1).holdReasons.join(), /ขั้น 3.*108.*95/, "the held lot says which step, the value and the range");
  assert.deepEqual(F.jobsOf(null, NOW), []);
});

test("standard values are filled in with their range; amounts and measured sizes never are", () => {
  const { d } = floor();
  const job = only(d, NOW, "mixing");
  const fields = F.fieldsOf(job, null, view(d), ENV);
  const field = (k) => fields.find((row) => row.k === k);
  const draft = F.emptyDraft();
  assert.deepEqual(["mixerTemp", "dumpTemp", "mixMin"].map((k) => [F.valueOf(draft, field(k)), F.fieldState(draft, field(k))]), [["80", "std"], ["115", "std"], ["3", "std"]]);
  const tol = field("dumpTemp").tol;
  assert.equal(F.rangeOf(field("dumpTemp")), `115 ± ${tol}`);
  F.setValue(draft, "dumpTemp", String(115 + tol));
  assert.equal(F.fieldState(draft, field("dumpTemp")), "edited", "the edge of the range is inside");
  F.setValue(draft, "dumpTemp", String(115 + tol + 1));
  assert.equal(F.fieldState(draft, field("dumpTemp")), "out");
  assert.deepEqual(F.outFields(job, draft, view(d), ENV).map((row) => row.k), ["dumpTemp"]);
  assert.equal(F.check(job, draft, view(d), ENV), null, "out of range is a warning, not a stop");
  assert.deepEqual(F.payloadOf(job, draft, view(d), ENV).row.stages[0].auto, ["mixerTemp", "mixMin"], "only untouched values are marked as filled in");

  save(d, job, {}, NOW - 8 * HOUR);
  save(d, only(d, NOW - 4 * HOUR, "mixing"), {}, NOW - 4 * HOUR);
  const last = F.fieldsOf(only(d, NOW, "mixing"), null, view(d), ENV);
  save(d, only(d, NOW, "mixing"), { goodQty: "58" }, NOW);
  const extrude = F.fieldsOf(only(d, NOW, "extrusion"), null, view(d), ENV);
  for (const row of [...last, ...extrude].filter((item) => ["goodQty", "scrapQty", "thickness", "width", "weightPerM"].includes(item.k))) assert.equal(F.valueOf(null, row), "", row.k);
});

test("the form stops at the first wrong field and says which one", () => {
  const { d } = floor();
  save(d, only(d, NOW - 8 * HOUR, "mixing"), {}, NOW - 8 * HOUR);
  save(d, only(d, NOW - 4 * HOUR, "mixing"), {}, NOW - 4 * HOUR);
  const job = only(d, NOW, "mixing");
  const wrong = (values, env = ENV) => { const draft = F.emptyDraft(); for (const [k, v] of Object.entries(values)) F.setValue(draft, k, v); return F.check(job, draft, view(d), env)?.k ?? null; };
  assert.equal(wrong({}), "goodQty");
  assert.equal(wrong({ goodQty: "58", mixMin: "" }), "mixMin");
  assert.equal(wrong({ goodQty: "abc" }), "goodQty");
  assert.equal(wrong({ goodQty: "-1" }), "goodQty");
  assert.equal(wrong({ goodQty: "0" }), "goodQty");
  assert.equal(wrong({ goodQty: String(job.max + 1) }), "goodQty", "more rubber than was issued");
  assert.equal(wrong({ goodQty: "58", scrapQty: "1" }), "scrapReason");
  assert.equal(wrong({ goodQty: "58", scrapQty: "1", scrapReason: F.OTHER }), "scrapOther");
  assert.equal(wrong({ goodQty: "58" }, { shift: "D", machine: () => "" }), "machine");
  assert.equal(wrong({ goodQty: "58" }, { ...ENV, shift: "" }), "shift");
  assert.equal(wrong({ goodQty: "58" }), null);
});

test("a save whose answer was lost counts as done only when it is our own record", () => {
  const { d } = floor();
  const job = only(d, NOW, "mixing");
  const { row } = F.payloadOf(job, F.emptyDraft(), view(d), ENV, `MX-${R.ymd(NOW)}-77`);
  assert.equal(row.newId, `MX-${R.ymd(NOW)}-77`);
  assert.equal(F.alreadySaved(job, row, view(d), STAFF.name), false);
  const id = A.recordMixing(d, row, { now: NOW, user: STAFF });
  const sent = { ...row, newId: [].concat(id)[0] };
  assert.equal(F.alreadySaved(job, sent, view(d), STAFF.name), true);
  assert.equal(F.alreadySaved(job, sent, view(d), "คนอื่น"), false);

  const next = only(d, NOW + 4 * HOUR, "mixing");
  const second = F.payloadOf(next, F.emptyDraft(), view(d), ENV).row;
  assert.equal(F.alreadySaved(next, second, view(d), STAFF.name), false);
  A.recordMixing(d, second, { now: NOW + 4 * HOUR, user: STAFF });
  assert.equal(F.alreadySaved(next, second, view(d), STAFF.name), true);
  assert.equal(F.alreadySaved(next, { ...second, stages: [{ ...second.stages[0], dumpTemp: 141 }] }, view(d), STAFF.name), false, "other values = someone else's step");
});

test("the key of a job names its step, so a form opened for one step cannot find the next one", () => {
  const { d, reqId } = floor();
  const first = only(d, NOW, "mixing");
  assert.equal(first.key, `mx:${reqId}:1|mix1`);
  save(d, first, {}, NOW);
  const later = jobs(d, NOW + 4 * HOUR);
  assert.equal(later.find((job) => job.key === first.key), undefined);
  assert.equal(F.movedOn(later, first.key), true, "the same batch waits for another step");
  assert.equal(F.movedOn(later, later[0].key), false);
  assert.equal(F.movedOn(later, "mx:REQ-0:1|mix1"), false, "a job that is gone altogether");
});

test("the message after a save names the lot and what comes next", () => {
  const { d } = floor();
  const first = only(d, NOW, "mixing");
  save(d, first, {}, NOW);
  const id = d.lots[0].id;
  assert.equal(F.resultText(first, view(d), id, NOW + 5000), `บันทึกผสมขั้น 1 แล้ว (${id}) ตากยาง 4 ชม. แล้วทำขั้น 2`);
  save(d, only(d, NOW + 4 * HOUR, "mixing"), {}, NOW + 4 * HOUR);
  const last = only(d, NOW + 8 * HOUR, "mixing");
  save(d, last, { goodQty: "58", dumpTemp: "120" }, NOW + 8 * HOUR);
  assert.match(F.resultText(last, view(d), id, NOW + 8 * HOUR), new RegExp(`^ได้ล็อต ${id} ถูกกักรอ QC: .*ขั้น 3`));
});

test("results of the last station follow the order; the shift follows the clock", () => {
  assert.deepEqual(F.resultOptions(true).map((row) => row.value), ["pass:sr", "pass:customer", "hold"]);
  assert.deepEqual(F.resultOptions(false).map((row) => row.value), ["pass:customer", "hold"]);
  assert.deepEqual(F.resultOptions(true, true).map((row) => row.value), ["pass:sr", "hold"], "a stopped order never goes to the customer");
  const at = (hour, minute = 0) => new Date(2026, 9, 28, hour, minute).getTime();
  assert.deepEqual([at(6, 59), at(7), at(14, 59), at(15), at(22, 59), at(23), at(2)].map(F.shiftAt), ["N", "D", "D", "E", "E", "N", "N"]);
});
