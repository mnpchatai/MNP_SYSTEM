import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

// เวลาทำงานของบริษัท (modules/working-time.js): 08–12 + 13–17 เวลากรุงเทพ จันทร์–เสาร์ ไม่นับวันอาทิตย์และวันหยุดบริษัท
const require = createRequire(import.meta.url);
const wt = require("../../modules/working-time.js");

// เวลากรุงเทพ (+07:00) อ่านง่ายกว่า UTC · 2026-11-23 = วันจันทร์, 2026-11-28 = เสาร์, 2026-11-29 = อาทิตย์
const bkk = (local) => `${local}+07:00`;
const hours = (from, to, holidays) => wt.workingHours(bkk(from), bkk(to), holidays);

test("same-day span counts only the clock time inside working hours", () => {
  assert.equal(hours("2026-11-23T09:00:00", "2026-11-23T11:30:00"), 2.5);
  assert.equal(hours("2026-11-23T08:00:00", "2026-11-23T17:00:00"), 8);
});

test("lunch 12:00–13:00 is not counted", () => {
  assert.equal(hours("2026-11-23T11:00:00", "2026-11-23T14:00:00"), 2);
  assert.equal(hours("2026-11-23T12:10:00", "2026-11-23T12:50:00"), 0);
});

test("overnight counts the end of one day and the start of the next", () => {
  assert.equal(hours("2026-11-23T16:00:00", "2026-11-24T09:00:00"), 2);
});

test("Sunday is skipped, Saturday is a working day", () => {
  assert.equal(hours("2026-11-28T16:00:00", "2026-11-30T09:00:00"), 2); // Sat 16–17 + Mon 08–09
  assert.equal(hours("2026-11-29T08:00:00", "2026-11-29T17:00:00"), 0);
  assert.equal(hours("2026-11-28T08:00:00", "2026-11-28T17:00:00"), 8);
});

test("company holidays are skipped (Set, array of dates, or holiday rows)", () => {
  const span = ["2026-11-23T16:00:00", "2026-11-25T09:00:00"]; // Mon 16:00 → Wed 09:00
  assert.equal(hours(...span), 10);
  assert.equal(hours(...span, new Set(["2026-11-24"])), 2);
  assert.equal(hours(...span, ["2026-11-24"]), 2);
  assert.equal(hours(...span, [{ holiday_date: "2026-11-24", name_th: "หยุด" }]), 2);
});

test("start or end outside working hours is clamped to the working window", () => {
  assert.equal(hours("2026-11-23T06:00:00", "2026-11-23T10:00:00"), 2);
  assert.equal(hours("2026-11-23T15:00:00", "2026-11-23T22:00:00"), 2);
  assert.equal(hours("2026-11-23T18:00:00", "2026-11-24T07:59:00"), 0);
});

test("end before start, equal times or missing values give 0", () => {
  assert.equal(hours("2026-11-24T10:00:00", "2026-11-23T10:00:00"), 0);
  assert.equal(hours("2026-11-23T10:00:00", "2026-11-23T10:00:00"), 0);
  assert.equal(wt.workingMs(null, bkk("2026-11-23T10:00:00")), 0);
  assert.equal(wt.workingMs("garbage", bkk("2026-11-23T10:00:00")), 0);
});

test("accepts ms and Date as well as ISO text", () => {
  const start = Date.parse(bkk("2026-11-23T08:00:00"));
  assert.equal(wt.workingMs(start, new Date(start + 2 * wt.HOUR_MS)), 2 * wt.HOUR_MS);
});

test("splitWorkingHours: one day = 8 working hours, partial hours are floored", () => {
  assert.deepEqual(wt.splitWorkingHours(19.9 * wt.HOUR_MS), { totalHours: 19, days: 2, hours: 3 });
  assert.deepEqual(wt.splitWorkingHours(0), { totalHours: 0, days: 0, hours: 0 });
  assert.deepEqual(wt.splitWorkingHours(-5), { totalHours: 0, days: 0, hours: 0 });
});

test("holiday loader reads company_holidays once and retries after a failure", async () => {
  let calls = 0;
  let fail = true;
  const client = { from: (table) => ({ select: (columns) => {
    calls += 1;
    assert.equal(table, "company_holidays"); assert.equal(columns, "holiday_date");
    return Promise.resolve(fail ? { data: null, error: new Error("offline") } : { data: [{ holiday_date: "2026-12-05" }], error: null });
  } }) };
  const loader = wt.createHolidayLoader();
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal((await loader.load(client)).size, 0);
  } finally {
    console.warn = warn;
  }
  fail = false;
  assert.deepEqual([...await loader.load(client)], ["2026-12-05"]);
  await loader.load(client);
  assert.equal(calls, 2);
  assert.ok(loader.holidays().has("2026-12-05"));
});

test("the notify-email Edge Function counts working time exactly like the pilot helper", () => {
  const source = readFileSync(new URL("../../supabase/functions/notify-email/index.ts", import.meta.url), "utf8");
  assert.match(source, /from\("company_holidays"\)/);
  // ตัดค่าคงที่และ workingMs ของฝั่ง TypeScript ออกมา ลบ type annotation แล้วรันเทียบกับ modules/working-time.js
  const start = source.indexOf("const HOUR_MS = 3_600_000;");
  const end = source.indexOf("\n}", source.indexOf("function workingMs(")) + 2;
  assert.ok(start > 0 && end > start, "workingMs block found in the Edge Function");
  const js = source.slice(start, end)
    .replace(" as const", "")
    .replace(/\((startMs): number, (endMs): number, (holidays): Set<string>\)/, "($1, $2, $3)");
  assert.doesNotMatch(js, /: (number|Set)/, "every type annotation was stripped");
  const edgeWorkingMs = new Function(`${js}\nreturn workingMs;`)();
  const holidays = new Set(["2026-11-24"]);
  const cases = [
    ["2026-11-23T09:00:00", "2026-11-23T11:30:00"], ["2026-11-23T11:00:00", "2026-11-23T14:00:00"],
    ["2026-11-23T16:00:00", "2026-11-25T09:00:00"], ["2026-11-28T16:00:00", "2026-11-30T09:00:00"],
    ["2026-11-23T06:00:00", "2026-11-23T22:00:00"], ["2026-11-24T10:00:00", "2026-11-23T10:00:00"],
    ["2026-11-01T00:00:00", "2026-12-31T23:59:00"],
  ];
  for (const [from, to] of cases) {
    const a = Date.parse(bkk(from));
    const b = Date.parse(bkk(to));
    assert.equal(edgeWorkingMs(a, b, holidays), wt.workingMs(a, b, holidays), `${from} → ${to}`);
  }
});

// ---------- nextWorkingInstant / addWorkingHours ----------
const at = (local) => Date.parse(bkk(local));
const next = (local, holidays) => wt.nextWorkingInstant(at(local), holidays);
const plus = (local, h, holidays) => wt.addWorkingHours(at(local), h, holidays);
const show = (ms) => new Date(ms + 7 * wt.HOUR_MS).toISOString().slice(0, 16); // เวลากรุงเทพ "YYYY-MM-DDTHH:mm"

test("nextWorkingInstant: inside a block stays, outside moves to the next block start", () => {
  assert.equal(show(next("2026-11-23T09:30:00")), "2026-11-23T09:30");
  assert.equal(show(next("2026-11-23T07:00:00")), "2026-11-23T08:00");
  assert.equal(show(next("2026-11-23T12:30:00")), "2026-11-23T13:00");
  assert.equal(show(next("2026-11-23T18:00:00")), "2026-11-24T08:00");
});

test("nextWorkingInstant: an instant exactly at a block end moves to the next block start", () => {
  assert.equal(show(next("2026-11-23T12:00:00")), "2026-11-23T13:00");
  assert.equal(show(next("2026-11-23T17:00:00")), "2026-11-24T08:00");
  assert.equal(show(next("2026-11-23T08:00:00")), "2026-11-23T08:00");
});

test("nextWorkingInstant: skips Sunday and company holidays, Saturday is a working day", () => {
  assert.equal(show(next("2026-11-28T17:00:00")), "2026-11-30T08:00"); // Sat 17:00 → Mon (Sunday skipped)
  assert.equal(show(next("2026-11-28T10:00:00")), "2026-11-28T10:00");
  assert.equal(show(next("2026-11-23T17:30:00", ["2026-11-24"])), "2026-11-25T08:00");
  assert.equal(show(next("2026-11-29T10:00:00", new Set(["2026-11-30"]))), "2026-12-01T08:00");
});

test("nextWorkingInstant / addWorkingHours: invalid input gives NaN", () => {
  assert.ok(Number.isNaN(wt.nextWorkingInstant(null)));
  assert.ok(Number.isNaN(wt.nextWorkingInstant("garbage")));
  assert.ok(Number.isNaN(wt.addWorkingHours(undefined, 2)));
  assert.ok(Number.isNaN(wt.addWorkingHours(at("2026-11-23T09:00:00"), "x")));
  assert.ok(Number.isNaN(wt.addWorkingHours(at("2026-11-23T09:00:00"), Number.NaN)));
});

test("addWorkingHours: within a block, across lunch, across 17:00", () => {
  assert.equal(show(plus("2026-11-23T09:00:00", 2)), "2026-11-23T11:00");
  assert.equal(show(plus("2026-11-23T11:00:00", 2)), "2026-11-23T14:00"); // lunch is skipped
  assert.equal(show(plus("2026-11-23T16:00:00", 2)), "2026-11-24T09:00");
  assert.equal(show(plus("2026-11-23T08:00:00", 12)), "2026-11-24T12:00");
});

test("addWorkingHours: a result exactly on a block end stays at the block end", () => {
  assert.equal(show(plus("2026-11-23T08:00:00", 8)), "2026-11-23T17:00");
  assert.equal(show(plus("2026-11-23T08:00:00", 4)), "2026-11-23T12:00");
  assert.equal(show(plus("2026-11-23T14:00:00", 3)), "2026-11-23T17:00");
  assert.equal(show(plus("2026-11-23T08:00:00", 16)), "2026-11-24T17:00");
});

test("addWorkingHours: across Sunday and across a holiday", () => {
  assert.equal(show(plus("2026-11-28T16:00:00", 2)), "2026-11-30T09:00"); // Sat 16–17 + Mon 08–09
  assert.equal(show(plus("2026-11-23T16:00:00", 2, ["2026-11-24"])), "2026-11-25T09:00");
  assert.equal(show(plus("2026-11-28T08:00:00", 24)), "2026-12-01T17:00"); // Sat 8 + Mon 8 + Tue 8
});

test("addWorkingHours: start outside working hours begins at the next work block; hours <= 0 gives that instant", () => {
  assert.equal(show(plus("2026-11-23T06:00:00", 2)), "2026-11-23T10:00");
  assert.equal(show(plus("2026-11-23T12:20:00", 1)), "2026-11-23T14:00");
  assert.equal(show(plus("2026-11-29T10:00:00", 1)), "2026-11-30T09:00");
  assert.equal(show(plus("2026-11-23T18:00:00", 0)), "2026-11-24T08:00");
  assert.equal(show(plus("2026-11-23T09:00:00", -3)), "2026-11-23T09:00");
});

test("addWorkingHours: fractional hours", () => {
  assert.equal(show(plus("2026-11-23T08:00:00", 0.5)), "2026-11-23T08:30");
  assert.equal(show(plus("2026-11-23T11:45:00", 0.5)), "2026-11-23T13:15");
  assert.equal(show(plus("2026-11-23T16:30:00", 1.25)), "2026-11-24T08:45");
});

test("round trip: workingHours(start, addWorkingHours(start, h)) = h", () => {
  const holidays = new Set(["2026-11-25"]);
  const starts = ["2026-11-23T08:00:00", "2026-11-23T10:17:00", "2026-11-23T12:00:00", "2026-11-23T16:45:00", "2026-11-27T15:00:00", "2026-11-28T09:00:00", "2026-11-29T09:00:00"];
  for (const start of starts) {
    for (const h of [0.25, 1, 3.5, 4, 8, 13.3, 30, 100]) {
      const end = wt.addWorkingHours(at(start), h, holidays);
      assert.ok(Math.abs(wt.workingHours(at(start), end, holidays) - h) < 1e-6, `${start} + ${h}h`);
    }
  }
});

test("addWorkingHours: absurd hours or all days off end in NaN instead of looping", () => {
  assert.ok(Number.isNaN(wt.addWorkingHours(at("2026-11-23T09:00:00"), 1e9)));
  const everyDay = new Set();
  for (let day = 0; day < 4000; day += 1) everyDay.add(new Date(at("2026-11-23T12:00:00") + day * 86400000).toISOString().slice(0, 10));
  assert.ok(Number.isNaN(wt.nextWorkingInstant(at("2026-11-23T09:00:00"), everyDay)));
  assert.ok(Number.isNaN(wt.addWorkingHours(at("2026-11-23T09:00:00"), 1, everyDay)));
});

// ---------- OT ของกลุ่มเครื่อง (แผนผลิต เฟส 3): วันทำงาน 17:00 + ชม. · วันอาทิตย์ / วันหยุด 08:00–12:00 แล้ว 13:00 ----------
test("overtime: without extra (or with an empty one) every result is unchanged, and workingHoursBetween equals workingHours", () => {
  const holidays = new Set(["2026-11-25"]);
  const empties = [undefined, null, {}, new Map(), { "2026-11-23": 0, "bad-date": 3 }];
  for (let ms = at("2026-11-22T00:00:00"); ms < at("2026-12-01T00:00:00"); ms += 37 * 60000) {
    const plain = wt.nextWorkingInstant(ms, holidays);
    for (const extra of empties) assert.equal(wt.nextWorkingInstant(ms, holidays, extra), plain);
    for (const h of [0.5, 3, 8.25, 20]) {
      const end = wt.addWorkingHours(ms, h, holidays);
      for (const extra of empties) assert.equal(wt.addWorkingHours(ms, h, holidays, extra), end);
      assert.equal(wt.workingHoursBetween(ms, end, holidays), wt.workingHours(ms, end, holidays));
    }
  }
  assert.equal(wt.workingHoursBetween(null, at("2026-11-23T10:00:00")), 0);
  assert.equal(wt.workingHoursBetween(at("2026-11-24T10:00:00"), at("2026-11-23T10:00:00"), [], { "2026-11-23": 2 }), 0);
});

test("overtime on a working day runs from 17:00 for the given hours", () => {
  const ot = { "2026-11-23": 2 };
  assert.equal(show(wt.nextWorkingInstant(at("2026-11-23T17:00:00"), [], ot)), "2026-11-23T17:00");
  assert.equal(show(wt.nextWorkingInstant(at("2026-11-23T18:30:00"), [], ot)), "2026-11-23T18:30");
  assert.equal(show(wt.nextWorkingInstant(at("2026-11-23T19:00:00"), [], ot)), "2026-11-24T08:00", "the end of the OT window moves on");
  assert.equal(show(wt.addWorkingHours(at("2026-11-23T16:00:00"), 3, [], ot)), "2026-11-23T19:00");
  assert.equal(show(wt.addWorkingHours(at("2026-11-23T16:00:00"), 4, [], ot)), "2026-11-24T09:00");
  assert.equal(show(wt.addWorkingHours(at("2026-11-23T08:00:00"), 8, [], ot)), "2026-11-23T17:00", "a result on 17:00 stays there");
  assert.equal(wt.workingHoursBetween(at("2026-11-23T08:00:00"), at("2026-11-24T08:00:00"), [], ot), 10);
  // วันอื่นไม่มี OT · Map ให้ผลเท่าวัตถุ
  assert.equal(show(wt.addWorkingHours(at("2026-11-24T16:00:00"), 2, [], ot)), "2026-11-25T09:00");
  assert.equal(wt.addWorkingHours(at("2026-11-23T16:00:00"), 3, [], new Map([["2026-11-23", 2]])), wt.addWorkingHours(at("2026-11-23T16:00:00"), 3, [], ot));
});

test("overtime on Sunday or a company holiday fills 08:00–12:00 first, then from 13:00", () => {
  const sunday = { "2026-11-29": 6 };
  assert.equal(show(wt.nextWorkingInstant(at("2026-11-28T17:00:00"), [], sunday)), "2026-11-29T08:00");
  assert.equal(show(wt.addWorkingHours(at("2026-11-28T16:00:00"), 4, [], sunday)), "2026-11-29T11:00"); // เสาร์ 1 + อาทิตย์ 3
  assert.equal(show(wt.addWorkingHours(at("2026-11-28T16:00:00"), 7, [], sunday)), "2026-11-29T15:00"); // เสาร์ 1 + 08–12 + 13–15
  assert.equal(show(wt.addWorkingHours(at("2026-11-28T16:00:00"), 8, [], sunday)), "2026-11-30T09:00");
  assert.equal(show(wt.nextWorkingInstant(at("2026-11-29T12:00:00"), [], sunday)), "2026-11-29T13:00", "lunch is still a break");
  const holiday = ["2026-11-24"];
  assert.equal(show(wt.addWorkingHours(at("2026-11-23T16:00:00"), 3, holiday, { "2026-11-24": 3 })), "2026-11-24T10:00"); // จันทร์ 1 + วันหยุด 08–10
  assert.equal(wt.workingHoursBetween(at("2026-11-23T00:00:00"), at("2026-11-30T00:00:00"), holiday, { "2026-11-24": 3, "2026-11-29": 2 }), 40 + 3 + 2);
});

test("overtime hours above the caps are cut (working day 6 h, day off 8 h); zero, negative or bad values mean no overtime", () => {
  assert.equal(wt.OT_MAX_WORKDAY_HOURS, 6);
  assert.equal(wt.OT_MAX_OFFDAY_HOURS, 8);
  assert.equal(wt.workingHoursBetween(at("2026-11-23T00:00:00"), at("2026-11-24T00:00:00"), [], { "2026-11-23": 10 }), 14);
  assert.equal(wt.workingHoursBetween(at("2026-11-29T00:00:00"), at("2026-11-30T00:00:00"), [], { "2026-11-29": 12 }), 8);
  for (const bad of [{ "2026-11-23": -2 }, { "2026-11-23": "x" }, { "2026-11-23": null }, new Map([["2026-11-23", "nope"]])]) {
    assert.equal(wt.workingHoursBetween(at("2026-11-23T00:00:00"), at("2026-11-24T00:00:00"), [], bad), 8, JSON.stringify([...Object.entries(bad)]));
  }
});

test("round trip with overtime: workingHoursBetween(start, addWorkingHours(start, h, holidays, extra), holidays, extra) = h", () => {
  const holidays = new Set(["2026-11-25"]);
  const extra = new Map([["2026-11-23", 2.5], ["2026-11-25", 5], ["2026-11-28", 6], ["2026-11-29", 7.5]]);
  for (const start of ["2026-11-23T08:00:00", "2026-11-23T17:45:00", "2026-11-24T19:00:00", "2026-11-25T11:00:00", "2026-11-28T16:59:00", "2026-11-29T12:30:00"]) {
    for (const h of [0.25, 1, 3.5, 8, 13.3, 30, 100]) {
      const end = wt.addWorkingHours(at(start), h, holidays, extra);
      assert.ok(Math.abs(wt.workingHoursBetween(at(start), end, holidays, extra) - h) < 1e-6, `${start} + ${h}h`);
    }
  }
});

test("overtimeWindows gives the real clock windows of one day's overtime", () => {
  const windows = (date, hours, holidays) => wt.overtimeWindows(date, hours, holidays).map(({ start, end }) => `${show(start)}–${show(end).slice(11)}`);
  assert.deepEqual(windows("2026-11-23", 2), ["2026-11-23T17:00–19:00"]);
  assert.deepEqual(windows("2026-11-23", 9), ["2026-11-23T17:00–23:00"]);
  assert.deepEqual(windows("2026-11-29", 6), ["2026-11-29T08:00–12:00", "2026-11-29T13:00–15:00"]);
  assert.deepEqual(windows("2026-11-24", 3.5, ["2026-11-24"]), ["2026-11-24T08:00–11:30"]);
  assert.deepEqual(windows("2026-11-23", 0), []);
  assert.deepEqual(windows("23/11/2026", 2), []);
  assert.deepEqual(windows(null, 2), []);
});
