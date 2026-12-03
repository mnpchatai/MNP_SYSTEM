import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// แผนผลิตเฟส 4 M3 (modules/production-schedule.js): alertState = ชุดสถานะที่หน้าแผนผลิตส่งให้ app_gantt_alerts_sync
//   ใบเลยกำหนด (แผนกที่ทำให้ช้า) · วัตถุดิบไม่พอของงานที่เริ่มภายใน 3 วันทำงาน · กลุ่มเครื่องจริงที่ภาระเกิน 100% ใน 4 สัปดาห์
//   ฝั่งฐานข้อมูล (ผู้รับ ไม่แจ้งซ้ำ ปฏิเสธกุญแจผิด) ทดสอบใน supabase/tests/database/gantt_phase4_m3.test.sql
const require = createRequire(import.meta.url);
const P = require("../../modules/production-schedule.js");

// เวลากรุงเทพ · 2026-11-23 = จันทร์
const at = (local) => Date.parse(`${local}+07:00`);
const MON_8 = at("2026-11-23T08:00:00");
const HOUR = 3600000;
const DAY = 24 * HOUR;

const CONFIG = [
  { dept: "GR", steps: [{ code: "GR-04", name: "ตัดยาง", seq: 1 }], targets: [{ itemCode: "SEX", stepCode: "GR-04", perHour: 30, people: 1 }] },
  { dept: "PK", steps: [{ code: "PK-01", name: "ประกอบ", seq: 1 }], targets: [{ itemCode: "FGW", stepCode: "PK-01", perHour: 10, people: 1 }] },
];
const order = (id, whDue, over = {}) => ({ id, customer: `ลูกค้า ${id}`, status: "released", whDue, orderedAt: at("2026-11-01T09:00:00"), ...over });
const job = (id, orderId, dept, itemCode, qtyPlanned, over = {}) => ({
  id, orderId, dept, itemCode, name: itemCode, kind: "", uom: "pcs", qtyPlanned, qtyDone: 0, qtyReject: 0, dueAt: null, status: "queued", createdAt: 1, reports: [], ...over,
});
const input = (over = {}) => ({
  now: MON_8, holidays: [], grConfig: CONFIG, grPlans: [], grRecords: [], grHandovers: [], items: [], boms: [], compounds: [], recipes: [], standards: [],
  orders: [], jobs: [], ...over,
});

test("alertState: a late order names the department whose own job finishes after its due date", () => {
  // ใบ A กำหนดส่งคลังผ่านไปแล้ว: งาน GR (8 ชม.) เสร็จหลังกำหนด = สถานะ late · ใบ B ส่งปลายเดือน = ไม่ช้า
  const result = P.buildSchedule(input({
    orders: [order("A", at("2026-11-20T00:00:00")), order("B", at("2026-12-28T00:00:00"))],
    jobs: [job("GA", "A", "GR", "SEX", 240), job("GB", "B", "GR", "SEX", 240)],
  }));
  const state = P.alertState(result, { now: MON_8 });
  assert.equal(state.late.length, 1);
  assert.equal(state.late[0].order, "A");
  assert.deepEqual(state.late[0].depts, ["GR"]);
  assert.ok(Number.isInteger(state.late[0].daysLate) && state.late[0].daysLate >= 1, "whole days, at least one");
  assert.equal(state.shortage, null, "no shortage source = not computed");
  assert.equal(state.overload, null, "no load = not computed");
});

test("alertState: late only because of the warehouse day after packing → the last open job's department; completed work is not blamed", () => {
  // ใบ C กำหนดส่งคลังวันนี้: GR เสร็จวันนี้ (ทันกำหนดของตัวเอง) แต่ช่วงรับเข้าคลังหนึ่งวันทำให้ใบเลยกำหนด
  const result = P.buildSchedule(input({ orders: [order("C", at("2026-11-23T00:00:00"))], jobs: [job("GC", "C", "GR", "SEX", 60)] }));
  const row = result.orders.find((item) => item.id === "C");
  assert.equal(row.late, true);
  const state = P.alertState(result, { now: MON_8 });
  assert.deepEqual(state.late, [{ order: "C", daysLate: row.daysLate, depts: ["GR"] }]);
  // งานเสร็จแล้วทั้งหมด (ไม่มีงานค้าง) = ไม่ระบุแผนก
  const synthetic = { now: MON_8, orders: [{ id: "D", status: "released", late: true, daysLate: 2.4 }], stages: [{ id: "GD", jobId: "GD", orderId: "D", dept: "GR", synthetic: false, done: true, state: "done", plannedFinish: MON_8 }] };
  assert.deepEqual(P.alertState(synthetic).late, [{ order: "D", daysLate: 2, depts: [] }]);
});

test("alertState: shortages within 3 working days only, one row per job and source, only the declared sources", () => {
  const stages = [
    { id: "J1", jobId: "J1", orderId: "A", dept: "GR", synthetic: false, done: false, plannedStart: MON_8 + 2 * HOUR },
    { id: "J2", jobId: "J2", orderId: "A", dept: "PK", synthetic: false, done: false, plannedStart: at("2026-11-26T08:00:00") }, // พฤหัส 08:00 = 24 ชม.ทำงานพอดี
    { id: "J3", jobId: "J3", orderId: "B", dept: "GR", synthetic: false, done: false, plannedStart: at("2026-11-26T09:00:00") }, // 25 ชม. = เกิน
    { id: "J4", jobId: "J4", orderId: "B", dept: "RB", synthetic: false, done: false, plannedStart: MON_8 - DAY }, // เลยเวลาเริ่มแล้ว
  ];
  const shortages = {
    J1: [{ kind: "part", code: "P1" }, { kind: "part", code: "P2" }, { kind: "chemical", code: "C1" }],
    J2: [{ kind: "part", code: "P1" }],
    J3: [{ kind: "part", code: "P1" }],
    J4: [{ kind: "chemical", code: "C2" }],
    GONE: [{ kind: "part", code: "P1" }],
  };
  const state = P.alertState({ now: MON_8, stages, orders: [] }, { shortages, shortageKinds: ["part"] });
  assert.deepEqual(state.shortage.sources, ["part"]);
  assert.deepEqual(state.shortage.items.map((item) => [item.job, item.source, item.codes]), [["J1", "part", 2], ["J2", "part", 1]],
    "J3 starts after 3 working days; J4's chemical source was not declared; an unknown stage is skipped");
  assert.equal(state.shortage.items[0].plannedStart, new Date(MON_8 + 2 * HOUR).toISOString());

  const both = P.alertState({ now: MON_8, stages, orders: [] }, { shortages, shortageKinds: ["chemical", "part", "stock", "part"] });
  assert.deepEqual(both.shortage.sources, ["chemical", "part"], "unknown kinds are dropped, the list is sorted and unique");
  assert.deepEqual(both.shortage.items.map((item) => `${item.job}:${item.source}`), ["J1:chemical", "J1:part", "J2:part", "J4:chemical"]);

  // วันหยุดอังคาร: พฤหัส 09:00 เหลือ 17 ชม.ทำงาน = อยู่ในช่วง
  const holiday = P.alertState({ now: MON_8, stages, orders: [] }, { shortages, shortageKinds: ["part"], holidays: ["2026-11-24"] });
  assert.ok(holiday.shortage.items.some((item) => item.job === "J3"), "company holidays do not count as working days");
  assert.equal(P.alertState({ now: MON_8, stages, orders: [] }, { shortages, shortageKinds: [] }).shortage, null, "no complete source = not sent");
  const ancient = [{ id: "J5", jobId: "J5", orderId: "B", dept: "GR", synthetic: false, done: false, plannedStart: MON_8 - 40 * DAY }];
  assert.deepEqual(P.alertState({ now: MON_8, stages: ancient, orders: [] }, { shortages: { J5: [{ kind: "part", code: "P1" }] }, shortageKinds: ["part"] }).shortage.items, [],
    "a start older than the 30 days the database accepts is left out instead of failing the whole set");
  // วันหยุดยาว 10 วัน: "3 วันทำงาน" ไปไกลกว่า 10 วันที่ฐานข้อมูลรับ → ไม่ส่งแถวนั้น (ไม่เช่นนั้นทั้งชุด GANTT_INVALID)
  const longBreak = Array.from({ length: 12 }, (_, index) => new Date(MON_8 + (index + 1) * DAY).toISOString().slice(0, 10));
  const far = [{ id: "J6", jobId: "J6", orderId: "B", dept: "GR", synthetic: false, done: false, plannedStart: MON_8 + 14 * DAY }];
  assert.deepEqual(P.alertState({ now: MON_8, stages: far, orders: [] }, { shortages: { J6: [{ kind: "part", code: "P1" }] }, shortageKinds: ["part"], holidays: longBreak }).shortage.items, [],
    "within 3 working days but beyond the 10 days the database accepts");
  assert.deepEqual(P.alertState({ now: MON_8, stages, orders: [] }, { shortages: {}, shortageKinds: ["part"] }).shortage, { sources: ["part"], items: [] },
    "a complete source with nothing short is sent empty (clears old alerts)");
});

test("alertState: real machine groups above 100% in any of the next 4 weeks, with the worst week", () => {
  const weekStart = at("2026-11-23T00:00:00");
  const load = {
    weeks: [0, 1, 2, 3, 4].map((index) => ({ start: weekStart + index * 7 * DAY })),
    rows: [
      { laneId: "g1", cells: [{ pct: 90 }, { pct: 130.44 }, { pct: 150.06 }, { pct: null }, { pct: 400 }] },
      { laneId: "g2", cells: [{ pct: 100 }, { pct: 99.9 }] },
      { laneId: "GR:all", cells: [{ pct: 200 }] },
      { laneId: "GR:none", cells: [{ pct: 200 }] },
    ],
  };
  const lanes = [
    { id: "g1", virtual: false, assigned: true }, { id: "g2", virtual: false, assigned: true },
    { id: "GR:all", virtual: true, assigned: true }, { id: "GR:none", virtual: true, assigned: false },
  ];
  const state = P.alertState({ now: MON_8, stages: [], orders: [], lanes }, { load });
  assert.deepEqual(state.overload, [{ group: "g1", week: "2026-12-07", pct: 150.1, weeks: 2 }],
    "the fifth week is outside the window; exactly 100% is not over; department-wide and unassigned lanes have no group to report");
  assert.deepEqual(P.alertState({ now: MON_8, stages: [], orders: [], lanes }, { load: { weeks: load.weeks, rows: [] } }).overload, [], "loaded with nothing over = empty list");
});

test("alertState: the real capacity load of a one-machine group gives the same Monday key as the capacity view", () => {
  // กลุ่ม PK หนึ่งเครื่อง: สามใบ งาน PK 60 ชม. ต้องเสร็จในสัปดาห์นี้ = เกินกำลังของสัปดาห์นี้
  const capacity = { groups: [{ id: "pk-line", dept: "PK", name: "ไลน์บรรจุ", units: 1, machineIds: [], active: true, sort: 0 }], items: [], overtime: [] };
  const data = input({
    capacity,
    plan: { plans: [{ jobId: "PA", dept: "PK", rank: null, startNotBefore: null, urgent: false, locked: false, machineGroupId: "pk-line" },
      { jobId: "PB", dept: "PK", rank: null, startNotBefore: null, urgent: false, locked: false, machineGroupId: "pk-line" }], queues: null },
    orders: [order("A", at("2026-11-27T00:00:00")), order("B", at("2026-11-27T00:00:00"))],
    jobs: [job("PA", "A", "PK", "FGW", 300), job("PB", "B", "PK", "FGW", 300)],
  });
  const result = P.buildSchedule(data);
  const load = P.capacityLoad(result, data, { weeks: 4 });
  const row = load.rows.find((item) => item.laneId === "pk-line");
  assert.ok(row && row.cells[0].pct > 100, "the capacity view shows this week above 100%");
  const state = P.alertState(result, { load });
  assert.equal(state.overload.length, 1);
  assert.equal(state.overload[0].group, "pk-line");
  assert.equal(state.overload[0].week, "2026-11-23", "Monday of this week in Thai time");
  assert.equal(state.overload[0].pct, Math.round(row.cells[0].pct * 10) / 10);
});
