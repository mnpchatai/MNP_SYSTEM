import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// คลังยางเส้นยาว SR แบบการ์ดช่อง (ล็อตเดียวแยกเก็บหลายช่อง · ยอดต่อช่องจากสมุดเข้าออก bom_rod_moves.slot): กฎของช่อง (modules/bom-rules.js)
// · คำสั่งที่ทำงานรายช่อง (modules/bom-actions.js) · หน่วยความยาวของเส้นยาง · ชุดสาธิตแบบแยกช่อง (modules/bom-seed.js srSlots / srScale)
// หน้าจอการ์ดช่องทดสอบใน scripts/tests/factory-menu.test.mjs · คำสั่งแบบฐานข้อมูลจำลองใน scripts/tests/pilot-harness-mock.test.mjs
const require = createRequire(import.meta.url);
globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
const rules = globalThis.MNP_BOM_RULES;
const A = globalThis.MNP_BOM_ACTIONS;
const seed = require("../../modules/bom-seed.js");
const storeApi = require("../../modules/bom-store.js");

const NOW = Date.parse("2026-12-21T10:00:00+07:00");
const user = (role) => seed.USERS.find((row) => row.role === role);
const ctx = (role = "sr") => ({ now: NOW, user: user(role) });
const rejects = (fn, pattern) => assert.throws(fn, (error) => { assert.match(error.message, pattern); return true; });
const plain = (value) => JSON.parse(JSON.stringify(value));
const lotByNo = (d, no) => d.rodLots.find((lot) => lot.lotNo === no);
const slotsOf = (d, no) => plain(rules.rodLotSlots(d, lotByNo(d, no).id));
const OP = "RB-DM02-02-BK01-225-3-20";

test("slotNorm trims and upper-cases; slotZone takes the part before the first dash, else the leading letters, else the no-zone group", () => {
  assert.equal(rules.slotNorm("  a-01 "), "A-01");
  assert.equal(rules.slotNorm(null), "");
  assert.equal(rules.slotNorm(undefined), "");
  assert.equal(rules.slotZone("A-01"), "A");
  assert.equal(rules.slotZone("a-01"), "A");
  assert.equal(rules.slotZone("RACK2-05"), "RACK2", "everything before the first dash");
  assert.equal(rules.slotZone("B12"), "B", "no dash: the leading letters");
  assert.equal(rules.slotZone("ชั้น1"), "ชั้น", "Thai letters count");
  assert.equal(rules.slotZone("-3"), "-3", "nothing before the dash: a zone of its own named by the slot");
  assert.equal(rules.slotZone("12"), "12", "no letters: a zone of its own named by the slot");
  assert.equal(rules.slotZone("  "), rules.SLOT_NONE_ZONE, "only an empty slot is in no zone");
  assert.equal(rules.slotLabel(""), "ไม่ระบุช่อง");
  assert.equal(rules.slotLabel(" a-1 "), "A-1");
  assert.equal(rules.slotZone(""), rules.SLOT_NONE_ZONE);
  assert.equal(rules.SLOT_NONE_ZONE, "ไม่ระบุ");
});

test("slotCompare orders digits as numbers (A-2 before A-10), letters first, and an empty slot last of its kind", () => {
  const sorted = ["B-01", "A-10", "A-2", "A-01", "a-03", "C-1", "A-9"].sort(rules.slotCompare);
  assert.deepEqual(sorted, ["A-01", "A-2", "a-03", "A-9", "A-10", "B-01", "C-1"]);
  assert.equal(rules.slotCompare("A-02", "a-02"), 0, "case does not matter");
  assert.ok(rules.slotCompare("A-2", "A-10") < 0);
  assert.ok(rules.slotCompare("A-10", "A-2") > 0);
  assert.ok(rules.slotCompare("A-99", "B-01") < 0, "the zone comes first");
  assert.equal(rules.slotSortKey("A-2"), rules.slotSortKey("a-02"), "A-2 and A-02 sort alike");
});

test("rodBuckets are lot × owner × slot; rodLotSlots and rodSlotBalance read them; a move without a slot falls back to the lot's location", () => {
  const data = {
    orders: [{ id: "A", status: "in_progress", releasedAt: 1 }],
    rodLots: [{ id: "L1", lotNo: "FN-1", itemCode: OP, status: "stored", receivedAt: 10, location: "A-02" }],
    rodMoves: [
      { id: "m1", lotId: "L1", itemCode: OP, kind: "receive", qty: 30, ownerOrderId: null, at: 1, slot: "A-02" },
      { id: "m2", lotId: "L1", itemCode: OP, kind: "receive", qty: 20, ownerOrderId: null, at: 2, slot: "a-10" },
      { id: "m3", lotId: "L1", itemCode: OP, kind: "receive", qty: 5, ownerOrderId: "A", at: 3, slot: "A-02" },
      { id: "m4", lotId: "L1", itemCode: OP, kind: "receive", qty: 4, ownerOrderId: null, at: 4 }, // รุ่นเก่า: ไม่มีช่อง
    ],
  };
  const buckets = rules.rodBuckets(data);
  assert.equal(buckets.length, 3, "A-02 free, A-02 order A, A-10 free");
  assert.deepEqual(plain(buckets.map((bucket) => [bucket.owner, bucket.slot, bucket.qty]).sort()), [[null, "A-02", 34], [null, "A-10", 20], ["A", "A-02", 5]]);
  assert.deepEqual(plain(rules.rodLotSlots(data, "L1")), [{ slot: "A-02", qty: 39 }, { slot: "A-10", qty: 20 }], "natural order, owners summed");
  assert.equal(rules.rodSlotBalance(data, "L1", "A-02"), 39);
  assert.equal(rules.rodSlotBalance(data, "L1", "A-02", null), 34, "central stock only");
  assert.equal(rules.rodSlotBalance(data, "L1", "A-02", "A"), 5);
  assert.equal(rules.rodSlotBalance(data, "L1", "Z-99"), 0);
  // ย้ายช่อง = คู่ −n ที่ต้นทาง / +n ที่ปลายทาง ยอดรวมของล็อตไม่เปลี่ยน
  data.rodMoves.push({ id: "m5", lotId: "L1", itemCode: OP, kind: "relocate", qty: -10, ownerOrderId: null, at: 5, slot: "A-10" }, { id: "m6", lotId: "L1", itemCode: OP, kind: "relocate", qty: 10, ownerOrderId: null, at: 5, slot: "B-01" });
  assert.deepEqual(plain(rules.rodLotSlots(data, "L1")), [{ slot: "A-02", qty: 39 }, { slot: "A-10", qty: 10 }, { slot: "B-01", qty: 10 }]);
});

test("rodFifo takes the oldest lot first, and inside one lot the slots in slot-number order, with the slot on every plan row", () => {
  const d = seed.buildSeed(NOW);
  const order = d.orders.find((entry) => entry.id === "DEMO-26006");
  // ล็อตเก่าที่สุดของเส้นยาง OR01-200 = ล็อตใน 3 ช่อง (A-02 10 · A-10 30 · B-03 20 = 60)
  const code = "RB-DM01-01-OR01-200-0-72";
  const all = rules.rodFifo(d, code, 60, { own: order.id });
  assert.equal(all.short, 0);
  assert.deepEqual(plain(all.rows.map((row) => [row.slot, row.qty])), [["A-02", 10], ["A-10", 30], ["B-03", 20]], "A-02, then A-10 (not before A-2), then B-03");
  for (const row of all.rows) assert.ok(row.slot, "every row names its slot");
  const part = rules.rodFifo(d, code, 25, { own: order.id });
  assert.deepEqual(plain(part.rows.map((row) => [row.slot, row.qty])), [["A-02", 10], ["A-10", 15]], "stops mid-slot");
  // ลำดับช่องเป็นตัวเลข: A-2 ก่อน A-10 แม้พิมพ์ต่างกัน
  const data = {
    orders: [],
    rodLots: [{ id: "L1", lotNo: "X-1", itemCode: OP, status: "stored", receivedAt: 5, location: "A-10" }],
    rodMoves: [
      { id: "m1", lotId: "L1", itemCode: OP, kind: "receive", qty: 5, ownerOrderId: null, at: 1, slot: "A-10" },
      { id: "m2", lotId: "L1", itemCode: OP, kind: "receive", qty: 5, ownerOrderId: null, at: 2, slot: "A-2" },
    ],
  };
  assert.deepEqual(plain(rules.rodFifo(data, OP, 7).rows.map((row) => [row.slot, row.qty])), [["A-2", 5], ["A-10", 2]]);
});

test("lengthUnitOf: the item's own unit, else cm for rods (RB) and mm for others; lengthText and rodAttrs print the length with its unit", () => {
  assert.equal(rules.lengthUnitOf({ kind: "RB" }), "cm");
  assert.equal(rules.lengthUnitOf({ kind: "SE" }), "mm");
  assert.equal(rules.lengthUnitOf({ kind: "RB", rubber: { lengthUnit: "m" } }), "m");
  assert.equal(rules.lengthUnitOf({ kind: "SE", rubber: { lengthUnit: "cm" } }), "cm");
  assert.equal(rules.lengthUnitOf({ kind: "RB", rubber: { lengthUnit: "ft" } }), "cm", "an unknown unit falls back to the kind's");
  assert.equal(rules.lengthUnitOf({ code: "SE-TP01-BK01-140-3-20" }), "mm", "the SE prefix");
  assert.equal(rules.lengthUnitOf(null), "cm");
  assert.deepEqual(plain(rules.LENGTH_UNITS), { mm: "มม.", cm: "ซม.", m: "ม." });
  assert.equal(rules.lengthText(204, "cm"), "204 ซม.");
  assert.equal(rules.lengthText(3, "m"), "3 ม.");
  assert.equal(rules.lengthText(1200, "mm"), "1,200 มม.");
  const d = seed.buildSeed(NOW);
  const attrs = rules.rodAttrs(d.items, "RB-DM02-02-YE03-204-19-34", d.colors);
  assert.equal(attrs.lengthText, "204 ซม.");
  assert.equal(attrs.holeText, "19 มม.");
  assert.equal(attrs.odText, "Ø 34");
  assert.equal(attrs.size, "ยาว 204 ซม. × รู 19 มม. × วงนอก 34 มม.");
  // เปลี่ยนหน่วยของเส้นยางเป็น ม. แล้วข้อความตามหน่วยใหม่
  const items = d.items.map((item) => (item.code === "RB-DM02-02-YE03-204-19-34" ? { ...item, rubber: { ...item.rubber, lengthMm: 2, lengthUnit: "m" } } : item));
  assert.equal(rules.rodAttrs(items, "RB-DM02-02-YE03-204-19-34", d.colors).lengthText, "2 ม.");
});

test("rodSlots groups the stored lots into zones and slots with sizes and held lots; each lot knows its other slots and the rods held for an order", () => {
  const d = seed.buildSeed(NOW);
  const zones = rules.rodSlots(d);
  assert.deepEqual(plain(zones.map((zone) => zone.zone)), ["A", "B", "C"]);
  const slotOf = (name) => zones.flatMap((zone) => zone.slots).find((entry) => entry.slot === name);
  assert.deepEqual(plain(zones.flatMap((zone) => zone.slots.map((entry) => entry.slot))), ["A-01", "A-02", "A-10", "B-01", "B-03", "C-01", "C-02"], "only slots with rods, natural order");
  assert.equal(slotOf("A-02").qty, 45);
  assert.equal(slotOf("A-02").lots.length, 3);
  assert.equal(zones[0].lots, 4, "a lot in two slots of the zone counts once");
  assert.equal(zones[0].qty, 106);
  const three = slotOf("A-10").lots[0];
  assert.deepEqual(plain(three.otherSlots), [{ slot: "A-02", qty: 10 }, { slot: "B-03", qty: 20 }]);
  const owned = slotOf("A-02").lots.find((entry) => entry.lot.lotNo === "FN-20261220-91");
  assert.deepEqual(plain(owned.owned), [{ owner: "DEMO-26006", qty: 20 }]);
  assert.equal(slotOf("C-02").held, true, "a QA-held lot makes its slot held");
  assert.equal(slotOf("C-01").held, false);
  assert.deepEqual(plain(slotOf("A-02").sizes.map((size) => `${size.colorName} ${size.text}`)), ["ส้ม Ø 70", "ส้ม Ø 72", "เหลืองสด Ø 34"], "one entry per colour and size, with the colour name");
  for (const size of slotOf("A-02").sizes) assert.ok(size.colorName && size.color, "a size carries the rubber colour for its dot");
  // ล็อตที่ยอดหมดแล้วไม่มีช่อง · ล็อตที่ยังรอรับไม่ใช่สต็อก
  assert.ok(!zones.flatMap((zone) => zone.slots).some((entry) => entry.lots.some((lot) => lot.lot.status === "pending")));
  // ช่องว่าง (ไม่ระบุ) อยู่โซนท้ายสุด
  const legacy = structuredClone(d);
  const lot = lotByNo(legacy, "OP-20261218-01");
  lot.location = "";
  for (const move of legacy.rodMoves.filter((row) => row.lotId === lot.id)) move.slot = "";
  const last = rules.rodSlots(legacy).at(-1);
  assert.equal(last.zone, rules.SLOT_NONE_ZONE);
});

test("rodSlotSearch finds a slot, lot number, code, colour (code or Thai name) or size (Ø34 or 34) and keeps only the slots that match", () => {
  const zones = rules.rodSlots(seed.buildSeed(NOW));
  const find = (query) => { const result = rules.rodSlotSearch(zones, query); return { lots: result.lots, slots: result.slots, names: result.zones.flatMap((zone) => zone.slots.map((entry) => entry.slot)), filtered: result.filtered }; };
  assert.deepEqual(find(""), { lots: 8, slots: 7, names: ["A-01", "A-02", "A-10", "B-01", "B-03", "C-01", "C-02"], filtered: false });
  assert.deepEqual(find("a-02"), { lots: 3, slots: 1, names: ["A-02"], filtered: true });
  assert.deepEqual(find("OP-20261213-12"), { lots: 1, slots: 3, names: ["A-02", "A-10", "B-03"], filtered: true });
  assert.deepEqual(find("ดำ"), find("BK"), "colour by Thai name or code");
  assert.deepEqual(find("Ø34"), find("34"));
  assert.equal(find("Ø34").lots, 2);
  assert.deepEqual(find("Ø 34"), find("34"), "spaces and the Ø sign are ignored for a size");
  assert.deepEqual(find("ZZZ"), { lots: 0, slots: 0, names: [], filtered: true });
  assert.equal(find("3").lots >= find("34").lots, true);
});

test("the slot demo seed has a lot in 3 slots, a QA-held lot and several zones; srSlots false restores the five original lots; srScale makes hundreds of lots", () => {
  const d = seed.buildSeed(NOW);
  assert.ok(storeApi.isValidState(d));
  assert.equal(slotsOf(d, "OP-20261213-12").length, 3);
  assert.ok(d.rodLots.some((lot) => lot.status === "held" && lot.location === "C-02"));
  assert.ok(new Set(rules.rodSlots(d).map((zone) => zone.zone)).size >= 3);
  const plainSeed = seed.buildSeed(NOW, { srSlots: false });
  assert.equal(plainSeed.rodLots.length, 5);
  assert.ok(storeApi.isValidState(plainSeed));
  const big = seed.buildSeed(NOW, { srScale: 300 });
  assert.ok(storeApi.isValidState(big));
  assert.ok(big.rodLots.filter((lot) => lot.status === "stored").length >= 290);
  const zones = rules.rodSlots(big);
  assert.ok(zones.length >= 6);
  assert.deepEqual(plain(seed.buildSeed(NOW, { srScale: 300 })), plain(big), "deterministic: no randomness");
  for (const zone of zones) assert.deepEqual(plain(zone.slots.map((entry) => entry.slot)), plain([...zone.slots.map((entry) => entry.slot)].sort(rules.slotCompare)));
  // ยอดของทุกช่อง = ยอดของทุกล็อตในคลัง (ไม่หายไม่ซ้ำ)
  const bySlots = zones.reduce((sum, zone) => sum + zone.qty, 0);
  const byLots = rules.rodBuckets(big).filter((bucket) => bucket.lot.status === "stored").reduce((sum, bucket) => sum + bucket.qty, 0) + big.rodLots.filter((lot) => lot.status === "held").reduce((sum, lot) => sum + (lot.qtyReceived ?? 0), 0);
  assert.equal(bySlots, byLots);
});

test("receiveRodsOpening takes slot rows: the rows must add up to the quantity, repeat no slot and number at most 20", () => {
  const base = { itemCode: OP, lotNo: "slot-1", qty: 50, note: "นับยกยอด" };
  const d = seed.buildSeed(NOW);
  rejects(() => A.receiveRodsOpening(structuredClone(d), { ...base, slots: [{ slot: "D-01", qty: 30 }, { slot: "D-02", qty: 10 }] }, ctx()), /จำนวนรวมของทุกช่อง 40 ต้องเท่ากับจำนวนที่รับ 50/);
  rejects(() => A.receiveRodsOpening(structuredClone(d), { ...base, slots: [{ slot: "D-01", qty: 25 }, { slot: "d-01", qty: 25 }] }, ctx()), /ช่อง D-01 ซ้ำกัน/);
  rejects(() => A.receiveRodsOpening(structuredClone(d), { ...base, slots: [] }, ctx()), /อย่างน้อย 1 ช่อง/);
  rejects(() => A.receiveRodsOpening(structuredClone(d), { ...base, slots: [{ slot: "D-01", qty: 0 }, { slot: "D-02", qty: 50 }] }, ctx()), /ต้องมากกว่า 0/);
  rejects(() => A.receiveRodsOpening(structuredClone(d), { ...base, qty: 21, slots: Array.from({ length: 21 }, (_, n) => ({ slot: `D-${n + 1}`, qty: 1 })) }, ctx()), /ไม่เกิน 20 ช่อง/);
  rejects(() => A.receiveRodsOpening(structuredClone(d), { ...base, slots: [{ slot: "D-01", qty: 50 }] }, ctx("gr")), /คลังยางเส้นยาว \(SR\) หรือฝ่ายวางแผน/);
  const out = A.receiveRodsOpening(d, { ...base, slots: [{ slot: "d-01", qty: 30 }, { slot: "D-02", qty: 20 }] }, ctx());
  assert.deepEqual(slotsOf(d, "SLOT-1"), [{ slot: "D-01", qty: 30 }, { slot: "D-02", qty: 20 }]);
  assert.equal(lotByNo(d, "SLOT-1").location, "D-01", "the lot's own place is its first slot");
  assert.equal(d.rodMoves.filter((move) => move.lotId === out.id && move.kind === "receive").length, 2, "one receive move per slot");
  assert.deepEqual(plain(out.request[0].slots), [{ slot: "D-01", qty: 30 }, { slot: "D-02", qty: 20 }], "the request carries the rows for the database");
  assert.ok(storeApi.isValidState(d));
  // รูปแบบเดิม (ช่องเดียว ไม่ส่ง slots) ยังใช้ได้และไม่ส่ง slots ไปฐานข้อมูล
  const old = A.receiveRodsOpening(d, { ...base, lotNo: "slot-2", qty: 7, location: "e-05" }, ctx());
  assert.deepEqual(slotsOf(d, "SLOT-2"), [{ slot: "E-05", qty: 7 }]);
  assert.equal("slots" in old.request[0], false);
});

test("receiveRods (a lot from RB) takes slot rows too; a lot that fails QA is held in one slot only", () => {
  const PASS = { thickness: 7.5, width: 34.1, weightPerM: 1205 };
  const FAIL = { thickness: 7.95, width: 34.1, weightPerM: 1205 };
  const d = seed.buildSeed(NOW, { srSlots: false });
  const pending = d.rodLots.find((lot) => lot.status === "pending");
  const total = pending.qtySent;
  rejects(() => A.receiveRods(structuredClone(d), { lotId: pending.id, qtyReceived: total, values: PASS, slots: [{ slot: "D-01", qty: total - 1 }] }, ctx()), /ต้องเท่ากับจำนวนที่รับ/);
  rejects(() => A.receiveRods(structuredClone(d), { lotId: pending.id, qtyReceived: total, values: FAIL, note: "ผิวเป็นคลื่น", slots: [{ slot: "D-01", qty: 6 }, { slot: "D-02", qty: total - 6 }] }, ctx()), /ช่องเดียว/);
  A.receiveRods(d, { lotId: pending.id, qtyReceived: total, values: PASS, slots: [{ slot: "D-01", qty: 5 }, { slot: "D-02", qty: total - 5 }] }, ctx());
  assert.equal(d.rodLots.find((lot) => lot.id === pending.id).status, "stored");
  assert.deepEqual(plain(rules.rodLotSlots(d, pending.id)), [{ slot: "D-01", qty: 5 }, { slot: "D-02", qty: total - 5 }]);
  const held = seed.buildSeed(NOW, { srSlots: false });
  const lot2 = held.rodLots.find((lot) => lot.status === "pending");
  A.receiveRods(held, { lotId: lot2.id, qtyReceived: lot2.qtySent, values: FAIL, note: "ผิวเป็นคลื่น", slots: [{ slot: "h-01", qty: lot2.qtySent }] }, ctx());
  const heldLot = held.rodLots.find((lot) => lot.id === lot2.id);
  assert.deepEqual(plain([heldLot.status, heldLot.location]), ["held", "H-01"]);
});

test("setRodLocation moves rods between slots: from, to, quantity; the old shape moves the whole lot; a held lot only changes its place", () => {
  const d = seed.buildSeed(NOW);
  const id = lotByNo(d, "OP-20261213-12").id; // A-02 10 · A-10 30 · B-03 20 · ที่ตั้งของล็อต A-02
  rejects(() => A.setRodLocation(structuredClone(d), { lotId: id, from: "A-02", to: "A-02" }, ctx()), /ต่างกัน/);
  rejects(() => A.setRodLocation(structuredClone(d), { lotId: id, from: "A-02", to: "C-09", qty: 11 }, ctx()), /ช่อง A-02 มี.* 10 ย้าย 11 ไม่ได้/);
  rejects(() => A.setRodLocation(structuredClone(d), { lotId: id, from: "Z-09", to: "C-09" }, ctx()), /ช่อง Z-09 ไม่มียาง/);
  rejects(() => A.setRodLocation(structuredClone(d), { lotId: id, from: "A-02", to: "C-09", qty: 0 }, ctx()), /ต้องมากกว่า 0/);
  rejects(() => A.setRodLocation(structuredClone(d), { lotId: id, from: "A-02", to: "C-09" }, ctx("gr")), /คลังยางเส้นยาว \(SR\) หรือฝ่ายวางแผน/);
  // ย้ายบางส่วน: ต้นทางเหลือ · ที่ตั้งของล็อตไม่เปลี่ยนเพราะช่องต้นทางยังมียาง
  const part = A.setRodLocation(d, { lotId: id, from: "A-10", to: "c-09", qty: 12, note: "จัดชั้นใหม่" }, ctx());
  assert.deepEqual(slotsOf(d, "OP-20261213-12"), [{ slot: "A-02", qty: 10 }, { slot: "A-10", qty: 18 }, { slot: "B-03", qty: 20 }, { slot: "C-09", qty: 12 }]);
  assert.equal(lotByNo(d, "OP-20261213-12").location, "A-02");
  const moves = d.rodMoves.filter((move) => move.kind === "relocate" && move.lotId === id);
  assert.match(part.request[0].moveId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, "a moveId is made when the dialog sends none");
  assert.deepEqual(plain(part.request[0]), { id, from: "A-10", to: "C-09", moveId: part.request[0].moveId, qty: 12, note: "จัดชั้นใหม่" });
  assert.deepEqual(plain(moves.map((move) => [move.slot, move.qty])), [["A-10", -12], ["C-09", 12]], "a pair that nets to zero");
  assert.equal(moves[0].id, part.request[0].moveId, "the moveId is the id of the first (-n) row");
  // ส่งซ้ำด้วย moveId เดิม (คำตอบหายแล้วลองใหม่) = ปฏิเสธ ไม่ย้ายซ้ำ
  rejects(() => A.setRodLocation(d, { lotId: id, from: "A-10", to: "C-09", qty: 12, moveId: part.request[0].moveId }, ctx()), /ถูกบันทึกแล้ว/);
  assert.deepEqual(slotsOf(d, "OP-20261213-12"), [{ slot: "A-02", qty: 10 }, { slot: "A-10", qty: 18 }, { slot: "B-03", qty: 20 }, { slot: "C-09", qty: 12 }], "the replay moved nothing");
  // ไม่ส่ง qty = ย้ายทั้งช่อง · ช่องต้นทางที่เป็นที่ตั้งของล็อตและหมด = ที่ตั้งตามไปช่องปลายทาง
  A.setRodLocation(d, { lotId: id, from: "A-02", to: "B-03" }, ctx());
  assert.deepEqual(slotsOf(d, "OP-20261213-12"), [{ slot: "A-10", qty: 18 }, { slot: "B-03", qty: 30 }, { slot: "C-09", qty: 12 }]);
  assert.equal(lotByNo(d, "OP-20261213-12").location, "B-03");
  assert.ok(storeApi.isValidState(d));
  // รูปแบบเดิม { lotId, location }: ล็อตในคลังย้ายทั้งก้อนไปช่องนั้น
  const old = A.setRodLocation(d, { lotId: id, location: "z-01" }, ctx());
  assert.deepEqual(slotsOf(d, "OP-20261213-12"), [{ slot: "Z-01", qty: 60 }]);
  assert.equal(lotByNo(d, "OP-20261213-12").location, "Z-01");
  assert.deepEqual(plain(old.request[0]), { id, location: "Z-01" });
  // ล็อตที่กัก (QA): แก้เฉพาะที่ตั้งของล็อต ไม่มีแถวย้ายยอด
  const held = lotByNo(d, "FN-20261219-105");
  const before = d.rodMoves.length;
  A.setRodLocation(d, { lotId: held.id, location: "h-07" }, ctx());
  assert.equal(held.location, "H-07");
  assert.equal(d.rodMoves.length, before);
  // ล็อตเดิมที่ไม่เคยระบุช่อง (ช่องว่าง) ย้ายเข้าช่องจริงได้ · ต้นทางต้องระบุเป็นข้อความ (ว่างได้)
  const legacy = lotByNo(d, "OP-20261213-12");
  d.rodMoves.push({ id: "legacy-recv", lotId: legacy.id, itemCode: legacy.itemCode, kind: "receive", qty: 7, ownerOrderId: null, forOrderId: null, reversesId: null, note: "", slot: "", at: NOW, by: "" });
  rejects(() => A.setRodLocation(structuredClone(d), { lotId: id, to: "D-01" }, ctx()), /ช่องต้นทาง/);
  A.setRodLocation(d, { lotId: id, from: "", to: "d-01" }, ctx());
  assert.deepEqual(slotsOf(d, "OP-20261213-12").find((entry) => entry.slot === "D-01"), { slot: "D-01", qty: 7 });
  assert.equal(rules.rodSlotBalance(d, id, ""), 0, "the empty slot is emptied");
});

test("issueRods records the slot of every pick, in slot order; reverseRodIssue puts the rods back in the same slot", () => {
  const d = seed.buildSeed(NOW);
  const RB = "RB-DM02-02-YE03-204-19-34";
  const out = A.issueRods(d, { orderId: "DEMO-26006", itemCode: RB, qty: 22 }, ctx());
  assert.ok(out.request.every((row) => row.slot), "every issue row carries its slot");
  assert.deepEqual(plain(out.request.map((row) => [row.slot, -row.qty])), [["A-02", 20], ["A-01", 2]], "the order's own 20 in A-02 first, then free stock");
  const issue = d.rodMoves.find((move) => move.id === out.request[0].id);
  assert.equal(issue.slot, "A-02");
  const slotBefore = rules.rodSlotBalance(d, issue.lotId, "A-02");
  A.reverseRodIssue(d, { moveId: issue.id, note: "จ่ายผิดใบ" }, ctx());
  const back = d.rodMoves.find((move) => move.reversesId === issue.id);
  assert.equal(back.slot, "A-02", "back into the slot it came from");
  assert.equal(rules.rodSlotBalance(d, issue.lotId, "A-02"), slotBefore + 20);
  for (const bucket of rules.rodBuckets(d)) assert.ok(bucket.qty >= 0, `${bucket.slot} stays at or above 0`);
});

test("adjustRods works per slot: the slot is required when the central stock sits in several, and a cut cannot go below the slot's balance", () => {
  const d = seed.buildSeed(NOW);
  const id = lotByNo(d, "OP-20261213-12").id;
  rejects(() => A.adjustRods(structuredClone(d), { lotId: id, qty: -1, note: "นับจริงไม่พบ" }, ctx()), /ไม่ใช่ช่องเดียว/);
  rejects(() => A.adjustRods(structuredClone(d), { lotId: id, slot: "A-02", qty: -11, note: "นับจริงไม่พบ" }, ctx()), /ช่อง A-02 มีสต็อกกลาง 10 ลด 11 ไม่ได้/);
  rejects(() => A.adjustRods(structuredClone(d), { lotId: id, slot: "A-02", qty: -1, note: "" }, ctx()), /เหตุผล/);
  A.adjustRods(d, { lotId: id, slot: "a-02", qty: -4, note: "นับจริงไม่พบ" }, ctx());
  assert.deepEqual(slotsOf(d, "OP-20261213-12"), [{ slot: "A-02", qty: 6 }, { slot: "A-10", qty: 30 }, { slot: "B-03", qty: 20 }]);
  const move = d.rodMoves.filter((row) => row.kind === "adjust" && row.lotId === id).at(-1);
  assert.deepEqual(plain([move.slot, move.qty]), ["A-02", -4]);
  // เพิ่มยอดในช่องใหม่ได้ (นับเจอของที่ช่องอื่น)
  A.adjustRods(d, { lotId: id, slot: "D-04", qty: 3, note: "เจอเพิ่มที่ชั้นหลัง" }, ctx());
  assert.equal(rules.rodSlotBalance(d, id, "D-04"), 3);
  // ล็อตที่สต็อกกลางอยู่ช่องเดียวไม่ต้องระบุช่อง
  const single = lotByNo(d, "OP-20261218-01").id;
  A.adjustRods(d, { lotId: single, qty: -1, note: "ชำรุดหนึ่งเส้น" }, ctx());
  assert.equal(rules.rodSlotBalance(d, single, "B-01"), 14);
});

test("saveItem keeps the length unit of a rod: mm, cm or m only; an empty value removes it and the kind's default applies", () => {
  const d = seed.buildSeed(NOW, { srSlots: false });
  const item = d.items.find((entry) => entry.code === "RB-DM02-02-YE03-204-19-34");
  const save = (rubber) => A.saveItem(d, { ...item, code: item.code, rubber: { ...item.rubber, ...rubber } }, ctx("planner"));
  rejects(() => save({ lengthUnit: "ft" }), /หน่วยความยาวต้องเป็น มม\. ซม\. หรือ ม\./);
  save({ lengthUnit: "m", lengthMm: 2 });
  assert.equal(d.items.find((entry) => entry.code === item.code).rubber.lengthUnit, "m");
  assert.equal(rules.lengthUnitOf(d.items.find((entry) => entry.code === item.code)), "m");
  save({ lengthUnit: "" });
  assert.equal(d.items.find((entry) => entry.code === item.code).rubber.lengthUnit, undefined);
  assert.equal(rules.lengthUnitOf(d.items.find((entry) => entry.code === item.code)), "cm");
});

test("the store maps the slot error codes to Thai messages and treats a short slot as a conflict", () => {
  for (const code of ["BOM_ROD_SLOT_SHORT", "BOM_ROD_SLOT_REQUIRED", "BOM_ROD_SLOT_INVALID"]) {
    const error = storeApi.mapRemoteError({ message: `${code}: detail` });
    assert.equal(error.code, code);
    assert.match(error.message, /[\u0E00-\u0E7F]/, `${code} has a Thai message`);
    assert.doesNotMatch(error.message, /BOM_ROD/, "no raw code shown to the user");
  }
});

test("rodSlots totals per unit: a slot or zone with rods and rolls prints both ('24 เส้น · 4 ม้วน'), never rolls added up as rods", () => {
  const data = {
    orders: [],
    items: [],
    rodLots: [
      { id: "L1", lotNo: "X-1", itemCode: OP, uom: "rod", status: "stored", receivedAt: 1, location: "A-1" },
      { id: "L2", lotNo: "X-2", itemCode: OP, uom: "roll", status: "stored", receivedAt: 2, location: "A-1" },
      { id: "L3", lotNo: "X-3", itemCode: OP, uom: "rod", status: "stored", receivedAt: 3, location: "A-2" },
    ],
    rodMoves: [
      { id: "m1", lotId: "L1", itemCode: OP, kind: "receive", qty: 24, ownerOrderId: null, at: 1, slot: "A-1" },
      { id: "m2", lotId: "L2", itemCode: OP, kind: "receive", qty: 4, ownerOrderId: null, at: 2, slot: "A-1" },
      { id: "m3", lotId: "L3", itemCode: OP, kind: "receive", qty: 6, ownerOrderId: null, at: 3, slot: "A-2" },
    ],
  };
  const zones = rules.rodSlots(data);
  assert.equal(zones.length, 1);
  assert.equal(rules.unitsText(zones[0].slots[0].units), "24 เส้น · 4 ม้วน");
  assert.equal(rules.unitsText(zones[0].slots[1].units), "6 เส้น");
  assert.equal(rules.unitsText(zones[0].units), "30 เส้น · 4 ม้วน");
  assert.equal(rules.unitsText(rules.rodSlotSearch(zones, "a-2").zones[0].units), "6 เส้น", "a filtered zone recounts its own units");
});

test("rodTaken follows bom_rod_return: per lot min(net transfer in, owner balance), then spread over the owner's slots in slot order", () => {
  const mv = (id, kind, qty, owner, slot, forOrder = null) => ({ id, lotId: "L1", itemCode: OP, kind, qty, ownerOrderId: owner, forOrderId: forOrder, at: 1, slot });
  const data = {
    orders: [{ id: "O1", status: "released", releasedAt: 1 }],
    rodLots: [{ id: "L1", lotNo: "X-1", itemCode: OP, uom: "rod", status: "stored", receivedAt: 1, location: "A-2" }],
    rodMoves: [
      mv("a", "receive", 50, null, "A-2"), mv("b", "receive", 50, null, "A-10"),
      // ปล่อยผลิต: ใบ O1 ได้ 30 จาก A-2 และ 20 จาก A-10 (ถังของใบ)
      mv("c", "transfer", -30, null, "A-2", "O1"), mv("d", "transfer", 30, "O1", "A-2", "O1"),
      mv("e", "transfer", -20, null, "A-10", "O1"), mv("f", "transfer", 20, "O1", "A-10", "O1"),
      // ใบใช้ไปแล้ว 35 (จ่ายให้ GR) เหลือในถังของใบ 15 (A-10) · ถังของใบที่ A-2 หมด
      mv("g", "issue", -30, "O1", "A-2", "O1"), mv("h", "issue", -5, "O1", "A-10", "O1"),
    ],
  };
  assert.deepEqual(plain(rules.rodTaken(data, "O1")), [{ lotId: "L1", itemCode: OP, slot: "A-10", qty: 15 }], "k = min(50, 15) = 15, only A-10 still holds the order's rods");
  data.rodMoves.push(mv("i", "unissue", 30, "O1", "A-2", "O1"));
  assert.deepEqual(plain(rules.rodTaken(data, "O1")).map((row) => [row.slot, row.qty]), [["A-2", 30], ["A-10", 15]], "k = min(50, 45) = 45 spread in slot order");
});
