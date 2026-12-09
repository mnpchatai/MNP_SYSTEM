import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const model = require("../../modules/lab-mdr-model.js");

// ไฟล์ .ini จำลองรูปแบบเดียวกับเครื่อง MDR (CRLF, หัวไฟล์ key value, แถวละวินาที: ลำดับ แรงบิดก่อนหน้า วินาที แรงบิด T1 T2)
// กราฟ: ลดจาก 3.0 ถึงต่ำสุด 2.0 ที่วินาที 10 แล้วขึ้นเป็นเส้นตรง 0.05 dNm/วินาที จนถึง 8.0 ที่วินาที 130 แล้วคงที่
const torqueAt = (second) => (second <= 10 ? 3 - second * 0.1 : Math.min(8, 2 + (second - 10) * 0.05));
function iniText({ name = "A2004F1", id = "112", date = "2026-11-02", time = "16:21", seconds = 300, header = {}, rows = null } = {}) {
  const head = { ID: id, Name: name, Testdate: date, Testtime: time, Testtemperature: "155", Settime: "5", MH: "8.000", ML: "2.000",
    T5: "0:23", T30: "0:46", T50: "1:10", T90: "1:58", T100: "2:10", TS1: "0:30", TS2: "0:50", VC1: "14.49", VC2: "14.85", Result: "OK", ...header };
  const lines = Object.entries(head).filter(([, value]) => value !== undefined).map(([key, value]) => `${key} ${value}`);
  lines.push("T,s F,M T,s F,M T1 T2");
  const data = rows ?? Array.from({ length: seconds + 1 }, (_, second) => `${Math.max(0, second - 1)} ${torqueAt(Math.max(0, second - 1)).toFixed(4)} ${second} ${torqueAt(second).toFixed(4)} 155.002 155.006`);
  return [...lines, ...data].join("\r\n") + "\r\n";
}

test("cure results are computed from the curve: ML/MH = min/max, ts = ML + 1/2 dNm, tx = ML + x% of the rise", () => {
  const parsed = model.parseIni(iniText());
  assert.equal(parsed.ok, true);
  assert.equal(parsed.formula, "A2004");
  assert.equal(parsed.part, "F1");
  const t = parsed.test;
  assert.equal(t.ml, 2);
  assert.equal(t.mh, 8);
  assert.equal(t.ts1_s, 30, "first second at or above ML + 1");
  assert.equal(t.ts2_s, 50);
  assert.equal(t.t50_s, 70, "ML + 50% of (MH − ML) = 5.0");
  assert.equal(t.t90_s, 118, "ML + 90% = 7.4");
  assert.equal(t.curve.length, 301, "one torque value per second from second 0");
  assert.equal(t.test_time, "16:21");
  assert.equal(t.temperature_c, 155);
  assert.equal(t.vc1, 14.49);
  assert.equal(t.result, "OK");
  assert.equal(t.header.Name, "A2004F1");
  assert.equal(parsed.key, "A2004F1|2026-11-02|16:21|112");
});

test("shifted T labels in the header (T10 … T90, no T100) do not change cure results, because they come from the curve", () => {
  const shifted = model.parseIni(iniText({ header: { T10: "0:46", T30: "1:10", T50: "1:58", T90: "2:10", T100: undefined } }));
  const normal = model.parseIni(iniText());
  for (const key of ["ml", "mh", "ts1_s", "ts2_s", "t50_s", "t90_s"]) assert.equal(shifted.test[key], normal.test[key], key);
});

test("the crossing is searched after the minimum, so the falling start of the curve is never read as a crossing", () => {
  const parsed = model.parseIni(iniText());
  assert.ok(parsed.test.ts1_s > 10, "torque is above ML + 1 during the first seconds, but ts1 is after the minimum");
  const curve = [7, 5, 3, 2, 2.5, 3.1, 4.2, 6, 7, 9, 9];
  assert.deepEqual(model.cureFromCurve([2.4, 2.2, 2, 2, 2.5, 2.6, 2.6, 2.6, 2.6, 2.6]), { ml: 2, mh: 2.6, ts1_s: null, ts2_s: null, t50_s: 4, t90_s: 5, t100_s: 5 },
    "a level never reached after the minimum is null, not a wrong time; ML is the first of equal lows");
  assert.deepEqual(model.cureFromCurve(curve), { ml: 2, mh: 9, ts1_s: 5, ts2_s: 6, t50_s: 7, t90_s: 9, t100_s: 9 });
});

test("MH is the highest torque at or after the lowest point: a curve that starts high (die closing) and falls gives MH, t50 and t90 like the machine", () => {
  // ปิดแม่พิมพ์: วินาที 0 สูงสุดของทั้งกราฟ แรงบิดลดลงถึงต่ำสุด แล้วขึ้นเล็กน้อย (ยางไม่สุก) · ข้อมูลสมมติ
  const falling = [9, 5, 3, 2, 2.5, 3.1, 4.2, 6, 7, 7.5, 7.5];
  assert.deepEqual(model.cureFromCurve(falling), { ml: 2, mh: 7.5, ts1_s: 5, ts2_s: 6, t50_s: 7, t90_s: 8, t100_s: 9 },
    "MH = 7.5 (the 9 at second 0 is before the minimum), so t50/t90 exist");
  const slight = [10.6, 9.8, 9.3, 9.1, 9.05, 9.0, 9.1, 9.3, 9.5, 9.6, 9.65, 9.7, 9.7];
  assert.deepEqual(model.cureFromCurve(slight), { ml: 9, mh: 9.7, ts1_s: null, ts2_s: null, t50_s: 8, t90_s: 10, t100_s: 11 },
    "starts high, falls, rises 0.7 dNm: MH 9.7 not 10.6, ts1 never reached");
  // กราฟที่ค่าสูงสุดอยู่หลังจุดต่ำสุดอยู่แล้ว: ผลเหมือนกติกาเดิม (สูงสุดของทั้งกราฟ)
  const parsed = model.parseIni(iniText());
  assert.deepEqual([parsed.test.ml, parsed.test.mh, parsed.test.t50_s, parsed.test.t90_s], [2, 8, 70, 118]);
  const late = [3, 2.5, 2, 4, 6, 8, 8.5, 8.4, 8.4, 8.4];
  assert.deepEqual(model.cureFromCurve(late), { ml: 2, mh: 8.5, ts1_s: 3, ts2_s: 3, t50_s: 4, t90_s: 5, t100_s: 6 });
  // ค่าสูงสุดเท่ากันทั้งก่อนและหลังจุดต่ำสุด: MH เท่าเดิม
  assert.equal(model.cureFromCurve([8, 4, 2, 5, 8, 8, 8, 8, 8, 8]).mh, 8);
});

test("t100 = the first second at or after the lowest point where the torque reaches MH (same rule as private.lab_mdr_t100)", () => {
  // กราฟคงที่หลังถึงยอด: วินาทีแรกที่ถึงยอด ไม่ใช่วินาทีสุดท้าย · ไฟล์จำลองขึ้นถึง 8.0 ที่วินาที 130 (= T100 "2:10" ในหัวไฟล์)
  assert.equal(model.cureFromCurve([3, 2, 4, 6, 8, 8, 8, 8, 8, 8]).t100_s, 4, "a plateau: the first second at MH");
  assert.equal(model.parseIni(iniText()).test.t100_s, 130);
  // ค่าสูงสุดอยู่ที่วินาทีสุดท้าย (marching modulus)
  assert.equal(model.cureFromCurve([3, 2, 3, 4, 5, 6, 7, 8, 8.5, 9]).t100_s, 9, "the maximum at the last second");
  // ยอดตอนปิดแม่พิมพ์ที่วินาที 0 สูงกว่า MH: ไม่ใช่ t100 (ค้นตั้งแต่จุดต่ำสุด)
  const spike = [12, 6, 2, 4, 6, 7, 7.5, 7.4, 7.4, 7.4];
  assert.deepEqual([model.cureFromCurve(spike).mh, model.cureFromCurve(spike).t100_s], [7.5, 6], "the 12 at second 0 is before the minimum");
  // ไฟล์ที่หัวไฟล์เขียน T100 0:00: t100 ยังมาจากกราฟ
  assert.equal(model.parseIni(iniText({ header: { T100: "0:00" } })).test.t100_s, 130, "the machine wrote 0:00, the curve still gives t100");
  assert.ok("t100_s" in model.parseIni(iniText()).test, "the upload payload (test) carries t100_s");
});

test("F2 t100 comes from the header: T100, or T90 in a shifted header (T10 … T90 = real T30 … T100); 0:00 = no value", () => {
  assert.deepEqual(model.headerTimes({ T50: "1:01", T90: "4:21", T100: "6:40" }), { t50_s: 61, t90_s: 261, t100_s: 400 });
  assert.deepEqual(model.headerTimes({ T10: "0:34", T30: "1:01", T50: "4:21", T90: "9:00" }), { t50_s: 61, t90_s: 261, t100_s: 540 }, "shifted names");
  assert.deepEqual(model.headerTimes({ T50: "1:01", T90: "4:21", T100: "0:00" }), { t50_s: 61, t90_s: 261, t100_s: null }, "0:00 = not measured");
  assert.equal(model.headerTimes({ T50: "1:01", T90: "4:21" }).t100_s, null, "no T100 and no T10: no value");
  const rows = [];
  const normal = model.parseIni(iniText({ name: "A2004F2", rows, header: { MH: "34131.000", ML: "8444.000", T100: "7:05", T50: "1:01", T90: "4:21" } }));
  assert.deepEqual([normal.ok, normal.test.t90_s, normal.test.t100_s], [true, 261, 425]);
  const shifted = model.parseIni(iniText({ name: "SEP001F2", rows, header: { MH: "17983.000", ML: "6192.000", T10: "0:34", T30: "1:01", T50: "4:21", T90: "9:00", T100: undefined } }));
  assert.deepEqual([shifted.test.t90_s, shifted.test.t100_s], [261, 540]);
});

test("the machine wrote T100 0:00: headerT100IsZero (same rule as private.lab_mdr_t100 in 20270218010000) and the stored 0 is not counted", () => {
  assert.equal(model.headerT100IsZero({ T90: "4:21", T100: "0:00" }), true, "T100 0:00");
  assert.equal(model.headerT100IsZero({ T100: " 0:00 " }), true, "spaces are trimmed");
  assert.equal(model.headerT100IsZero({ T10: "0:34", T50: "4:21", T90: "0:00" }), true, "a shifted header: T90 = the real T100");
  assert.equal(model.headerT100IsZero({ T90: "0:00" }), false, "T90 0:00 without T10 is not the T100");
  assert.equal(model.headerT100IsZero({ T10: "0:34", T90: "0:00", T100: "7:05" }), false, "T100 present = not shifted");
  assert.equal(model.headerT100IsZero({ T100: "7:05" }), false);
  assert.equal(model.headerT100IsZero({ T100: "abc" }), false, "unreadable");
  assert.equal(model.headerT100IsZero({}), false);
  assert.equal(model.headerT100IsZero(null), false);
  // ค่าที่หน้าเว็บส่งตอนอัปโหลดไม่เปลี่ยน: F1 ค่าจากกราฟ · F2 null (ฐานข้อมูลเก็บ 0 เอง)
  assert.equal(model.parseIni(iniText({ header: { T100: "0:00" } })).test.t100_s, 130);
  assert.equal(model.parseIni(iniText({ name: "A2004F2", rows: [], header: { MH: "34131.000", ML: "8444.000", T100: "0:00" } })).test.t100_s, null);
  // t100_s = 0 ไม่นับ: metricValue = null · AVG/SD และ n จากครั้งที่มีค่าเท่านั้น
  const zero = { t100_s: 0 };
  assert.equal(model.metricValue(zero, "t100_s"), null);
  assert.equal(model.machineNoT100(zero), true);
  assert.equal(model.machineNoT100({ t100_s: null }), false);
  assert.equal(model.machineNoT100({ t100_s: 400 }), false);
  assert.equal(model.metricValue({ t90_s: 0 }, "t90_s"), 0, "only t100 treats 0 as no value");
  const stats = model.summarize(model.normalizeTests([{ t100_s: 0 }, { t100_s: "400" }, { t100_s: 410 }, { t100_s: 0 }]));
  assert.deepEqual([stats.t100_s.n, stats.t100_s.avg], [2, 405]);
  assert.equal(Math.round(stats.t100_s.sd * 1000) / 1000, 7.071);
  const allZero = model.summarize([{ t100_s: 0 }, { t100_s: 0 }]);
  assert.deepEqual([allZero.t100_s.n, allZero.t100_s.avg], [0, null]);
  const days = model.groupByDate(model.normalizeTests([{ id: 1, machine_id: "1", test_date: "2026-11-14", test_time: "09:00", ml: 2, mh: 8, t100_s: 0 }]));
  assert.equal(model.hasMetric(days, "t100_s"), false, "0 alone is not a measured value (the table keeps the column itself)");
  // ยางไม่สุก: t100 0 ของเครื่องเก็บไว้ที่ t100_raw เหมือนค่าอื่น
  const shown = model.applyDisplayRules(model.normalizeTests([{ id: 1, machine_id: "1", test_date: "2026-11-14", test_time: "09:00", ml: 5, mh: 5.2, t90_s: 30, t100_s: 0 }]), "F1");
  assert.deepEqual([shown[0].not_cured, shown[0].t100_s, shown[0].t100_raw], [true, null, 0]);
});

test("names: trimmed, F1 = cure, F2 = swelling, formula without the suffix; anything else is skipped with a reason", () => {
  assert.deepEqual(model.splitName("B0005F2 "), { name: "B0005F2", formula: "B0005", part: "F2" });
  assert.deepEqual(model.splitName("AF2"), { name: "AF2", formula: "A", part: "F2" });
  assert.equal(model.splitName("B0005 ").error, model.SKIP.noSuffix);
  assert.equal(model.splitName("A").error, model.SKIP.noSuffix);
  assert.equal(model.splitName("F1").error, model.SKIP.noSuffix, "a suffix alone has no formula");
  assert.equal(model.splitName("A2004 F1").error, model.SKIP.badName, "spaces inside the name are not accepted by the database");
  const skipped = model.parseIni(iniText({ name: "B0005 " }));
  assert.deepEqual([skipped.ok, skipped.reason, skipped.name], [false, model.SKIP.noSuffix, "B0005"]);
});

test("swelling (F2) files carry no curve: values come from the header, 0:00 means not measured, shifted labels are mapped", () => {
  const rows = [];
  const parsed = model.parseIni(iniText({ name: "A2004F2", rows, header: { MH: "34131.000", ML: "8444.000", T100: "0:00", TS1: "0:00", TS2: "0:00", T50: "1:01", T90: "4:21" } }));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.part, "F2");
  assert.deepEqual([parsed.test.ml, parsed.test.mh, parsed.test.ts1_s, parsed.test.ts2_s, parsed.test.t50_s, parsed.test.t90_s], [8444, 34131, null, null, 61, 261]);
  assert.equal(parsed.test.curve, null);
  const shifted = model.parseIni(iniText({ name: "SEP001F2", rows, header: { MH: "17983.000", ML: "6192.000", T10: "0:34", T30: "1:01", T50: "4:21", T90: "9:00", T100: undefined } }));
  assert.deepEqual([shifted.test.t50_s, shifted.test.t90_s], [61, 261]);
  const aborted = model.parseIni(iniText({ name: "SEP001F2", rows, header: { MH: "0.000", ML: "6290.000" } }));
  assert.deepEqual([aborted.ok, aborted.reason], [false, model.SKIP.badValues], "an aborted test (MH 0) is skipped and says why");
  assert.equal(model.parseIni(iniText({ rows })).reason, model.SKIP.noCurve, "a cure file without its curve is skipped");
});

test("broken files are skipped with a reason instead of being sent", () => {
  assert.equal(model.parseIni("hello").reason, model.SKIP.unreadable);
  assert.equal(model.parseIni(iniText({ date: "2026-13-45" })).reason, model.SKIP.unreadable);
  assert.equal(model.parseIni(iniText({ id: "1 2" })).reason, model.SKIP.unreadable);
  const gap = iniText().replace(/\r\n5 [^\r]*\r\n/, "\r\n");
  assert.equal(model.parseIni(gap).reason, model.SKIP.badCurve, "a missing second is not silently shifted");
  assert.equal(model.parseIni(iniText({ seconds: model.MAX_POINTS })).reason, model.SKIP.curveTooLong);
  assert.equal(model.parseIni(iniText({ seconds: model.MAX_POINTS - 1 })).ok, true, "120 minutes (7,201 points) still fits");
});

test("classifyFiles accounts for every picked file: accepted, or skipped with a reason (including repeats in one pick)", () => {
  const files = [
    { name: "A2004F1$111.ini", size: 70000, text: iniText({ id: "111", time: "15:49" }) },
    { name: "A2004F1$112.ini", size: 70000, text: iniText() },
    { name: "copy/A2004F1$112.ini", size: 70000, text: iniText() },
    { name: "B0005$111.ini", size: 70000, text: iniText({ name: "B0005" }) },
    { name: "B0005$112.ini", size: 70000, text: iniText({ name: "B0005 " }) },
    { name: "report.xls", size: 5000, text: null },
    { name: "huge.ini", size: model.MAX_FILE_BYTES + 1, text: null },
  ];
  const { accepted, skipped } = model.classifyFiles(files);
  assert.deepEqual(accepted.map((item) => item.file), ["A2004F1$111.ini", "A2004F1$112.ini"]);
  assert.equal(accepted.length + skipped.length, files.length, "nothing is dropped silently");
  assert.deepEqual(model.groupSkipped(skipped), [
    { reason: model.SKIP.noSuffix, files: ["B0005$111.ini", "B0005$112.ini"] },
    { reason: model.SKIP.sameInBatch, files: ["copy/A2004F1$112.ini"] },
    { reason: model.SKIP.notIni, files: ["report.xls"] },
    { reason: model.SKIP.tooBig, files: ["huge.ini"] },
  ]);
  assert.deepEqual(model.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.ok(model.UPLOAD_BATCH <= 25, "batches stay within the database limit");
});

test("AVG and sample SD (n − 1, like Excel STDEV) per test date, newest date first, tests in machine order", () => {
  const tests = model.normalizeTests([
    { id: 3, machine_id: "121", test_date: "2026-11-03", test_time: "08:25", ml: "2.20", mh: "8.60", ts2_s: 40, t90_s: 170 },
    { id: 2, machine_id: "112", test_date: "2026-11-02", test_time: "16:21", ml: "2.18", mh: "8.57", ts2_s: 39, t90_s: 166 },
    { id: 1, machine_id: "111", test_date: "2026-11-02", test_time: "15:49", ml: "2.18", mh: "8.69", ts2_s: 39, t90_s: 177 },
    { id: 4, machine_id: "113", test_date: "2026-11-02", test_time: "16:53", ml: "2.20", mh: "8.55", ts2_s: 41, t90_s: null },
  ]);
  const days = model.groupByDate(tests);
  assert.deepEqual(days.map((day) => day.date), ["2026-11-03", "2026-11-02"]);
  assert.deepEqual(days[1].tests.map((test) => test.machine_id), ["111", "112", "113"]);
  assert.equal(days[1].groups.length, 1, "one set time and temperature: one group");
  const stats = days[1].groups[0].stats;
  assert.ok(Math.abs(stats.mh.avg - 8.6033333) < 1e-6);
  assert.ok(Math.abs(stats.mh.sd - 0.0757188) < 1e-6, "STDEV(8.69, 8.57, 8.55)");
  assert.ok(Math.abs(stats.delta.avg - (8.6033333 - 2.1866667)) < 1e-6, "MH−ML per test, then averaged");
  assert.deepEqual([stats.t90_s.n, stats.t90_s.avg], [2, 171.5], "a missing time is left out, not counted as zero");
  assert.equal(days[0].groups[0].stats.mh.sd, null, "one test has no SD");
  assert.equal(model.sampleSd([1]), null);
});

test("formatting: m:ss times, dNm with 2 decimals, swelling values without decimals, SD of times in seconds, Thai dates", () => {
  assert.equal(model.formatClock(166), "2:46");
  assert.equal(model.formatClock(39.4), "0:39");
  assert.equal(model.formatClock(null), "–");
  assert.equal(model.formatTorque(8.566, "F1"), "8.57");
  assert.equal(model.formatTorque(34131, "F2"), "34,131");
  const time = model.METRICS.find((metric) => metric.key === "t90_s");
  const torque = model.METRICS.find((metric) => metric.key === "mh");
  assert.equal(model.formatSd(time, 4.24), "4.2 วิ");
  assert.equal(model.formatSd(torque, 0.0757, "F1"), "0.076");
  assert.equal(model.formatDate("2026-11-02"), "2 พ.ย. 2569");
  assert.equal(model.parseClock("0:00"), null);
  assert.equal(model.parseClock("12:05"), 725);
});

test("routes: part defaults to F1, formula and date are validated, the date only travels with a formula", () => {
  const params = (query) => new URLSearchParams(query);
  assert.deepEqual(model.readRoute(params("module=mdr")), { part: "F1", formula: "", date: "", lot: "" });
  assert.deepEqual(model.readRoute(params("module=mdr&part=F2&formula=A2004&date=2026-11-02")), { part: "F2", formula: "A2004", date: "2026-11-02", lot: "" });
  assert.deepEqual(model.readRoute(params("module=mdr&part=F9&formula=<x>&date=yesterday")), { part: "F1", formula: "", date: "", lot: "" });
  assert.equal(model.routeUrl({ part: "F2", formula: "B0005", date: "2026-11-03" }), "#/lab?module=mdr&part=F2&formula=B0005&date=2026-11-03");
  assert.equal(model.routeUrl({ part: "F1", date: "2026-11-03" }), "#/lab?module=mdr&part=F1");
});

// ข้อมูลจริง A2004 F1 10 พ.ย. 2569: สามครั้ง 30 นาที + สามครั้ง 20 นาที (รวมกันเฉลี่ย MH−ML ได้ 5.61 แยกกัน 5.25 / 5.98)
const mixedDay = model.normalizeTests([
  { id: 1, machine_id: "111", test_date: "2026-11-10", test_time: "14:35", set_minutes: 30, temperature_c: 155, ml: 1.97, mh: 7.24 },
  { id: 2, machine_id: "112", test_date: "2026-11-10", test_time: "15:05", set_minutes: 30, temperature_c: 155, ml: 1.91, mh: 7.16 },
  { id: 3, machine_id: "113", test_date: "2026-11-10", test_time: "15:36", set_minutes: 30, temperature_c: 155, ml: 1.91, mh: 7.12 },
  { id: 4, machine_id: "121", test_date: "2026-11-10", test_time: "15:58", set_minutes: 20, temperature_c: 155, ml: 2.08, mh: 8.03 },
  { id: 5, machine_id: "122", test_date: "2026-11-10", test_time: "16:18", set_minutes: 20, temperature_c: 155, ml: 1.97, mh: 8.15 },
  { id: 6, machine_id: "123", test_date: "2026-11-10", test_time: "16:39", set_minutes: 20, temperature_c: 155, ml: 1.91, mh: 7.71 },
]);

test("B: tests with different set times (or temperatures) are averaged per group, never together", () => {
  const [day] = model.groupByDate(mixedDay);
  assert.deepEqual(day.groups.map((group) => [group.set_minutes, group.tests.length]), [[30, 3], [20, 3]], "groups in the order they were tested");
  assert.ok(Math.abs(day.groups[0].stats.delta.avg - 5.25) < 0.01);
  assert.ok(Math.abs(day.groups[1].stats.delta.avg - 5.98) < 0.01);
  const hotter = model.normalizeTests([{ ...mixedDay[0], id: 9, temperature_c: 165 }, mixedDay[1]]);
  assert.equal(model.groupByDate(hotter)[0].groups.length, 2, "same set time at another temperature is another group");
  assert.deepEqual(model.conditionsOf([...mixedDay, mixedDay[0]]).map((item) => [item.key, item.n]), [["30|155", 4], ["20|155", 3]], "most tests first");
  assert.equal(model.formatCondition({ set_minutes: 30, temperature_c: 155 }), "30 นาที · 155 °C");
  assert.equal(model.formatCondition({ set_minutes: null, temperature_c: null }), "ไม่ระบุเวลาทดสอบ");
});

test("C: an F2 test where the rubber did not swell keeps ML/MH but its t50/t90 are not measured", () => {
  const f2 = model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: 6092, mh: 6097, t50_s: 1793, t90_s: 1797, t100_s: 1799 },
    { id: 2, machine_id: "112", test_date: "2026-11-16", test_time: "10:45", set_minutes: 40, temperature_c: 155, ml: 6337, mh: 6900, t50_s: 2400, t90_s: 2400 },
    { id: 3, machine_id: "113", test_date: "2026-11-03", test_time: "15:12", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, t50_s: 61, t90_s: 261, t100_s: 400 },
    { id: 4, machine_id: "114", test_date: "2026-11-03", test_time: "15:40", set_minutes: 30, temperature_c: 155, ml: 8000, mh: 8070, t50_s: 120, t90_s: 400 },
  ]);
  const shown = model.applyDisplayRules(f2, "F2");
  assert.deepEqual(shown.map((test) => [test.no_swell === true, test.t90_s]), [[true, null], [true, null], [false, 261], [true, null]],
    "MH−ML under 1% of ML (A2401 14 Nov), or t90 at the set time (SNBR002 40 min), or both");
  assert.deepEqual([shown[0].ml, shown[0].mh, shown[0].t50_s, shown[0].t90_raw], [6092, 6097, null, 1797], "ML/MH stay, the machine's t90 is kept aside");
  assert.deepEqual([shown[0].t100_s, shown[0].t100_raw, shown[2].t100_s, shown[2].t100_raw], [null, 1799, 400, undefined], "t100 is left out the same way, kept aside as t100_raw");
  assert.equal(f2[0].t90_s, 1797, "the stored rows are not changed");
  assert.equal(model.noSwell({ ml: 8000, mh: 8100, set_minutes: 30, t90_s: 1789 }), false, "1.25 % rise and t90 11 s before the end: a real result");
  assert.equal(model.noSwell({ ml: 8000, mh: 8100, set_minutes: 30, t90_s: 1790 }), true, "t90 10 s before the end");
  assert.equal(model.applyDisplayRules(f2, "F1"), f2, "the swelling rule is not applied to cure tests (nothing changes: the same array)");
  const day = model.groupByDate(shown.slice(2))[0];
  assert.equal(day.groups[0].stats.t90_s.n, 1, "a test that did not swell is left out of AVG/SD");
});

test("F1 not cured (MH − ML under 1 dNm): ML/MH stay, t50/t90 are not counted in AVG/SD, the trend or the cure-time columns", () => {
  assert.equal(model.NOT_CURED_RISE, 1);
  const f1 = model.normalizeTests([
    { id: 1, machine_id: "1", test_date: "2026-11-14", test_time: "09:00", set_minutes: 30, temperature_c: 155, ml: "9.263", mh: "10.002", t50_s: 32, t90_s: 48, t100_s: 61 },
    { id: 2, machine_id: "2", test_date: "2026-11-14", test_time: "09:30", set_minutes: 30, temperature_c: 155, ml: "1.23", mh: "15.65", t50_s: 70, t90_s: 118 },
    { id: 3, machine_id: "3", test_date: "2026-11-14", test_time: "10:00", set_minutes: 30, temperature_c: 155, ml: "7.001", mh: "8.001", t50_s: 27, t90_s: 55 },
    { id: 4, machine_id: "4", test_date: "2026-11-14", test_time: "10:30", set_minutes: 30, temperature_c: 155, ml: "7.831", mh: "7.831", t50_s: 1724, t90_s: 1724 },
  ], "XNC01");
  assert.deepEqual(f1.map(model.notCured), [true, false, false, true], "0.739 and 0 dNm are not cured; exactly 1 dNm (8.001 − 7.001 = 0.9999999999999991 in floating point) is cured");
  assert.equal(model.notCured({ ml: 2, mh: 2.999999 }), true);
  assert.equal(model.notCured({ ml: null, mh: 3 }), false, "no value = no rule");
  const shown = model.applyDisplayRules(f1, "F1");
  assert.deepEqual(shown.map((test) => [test.not_cured === true, test.t50_s, test.t90_s]), [[true, null, null], [false, 70, 118], [false, 27, 55], [true, null, null]]);
  assert.deepEqual([shown[0].ml, shown[0].mh, shown[0].t90_raw], [9.263, 10.002, 48], "ML/MH stay, the machine's t90 is kept aside");
  assert.deepEqual([shown[0].t100_s, shown[0].t100_raw, shown[3].t100_raw], [null, 61, null], "t100 too: null, the stored value kept as t100_raw (no value = null)");
  assert.equal(f1[0].t100_s, 61, "the stored t100 is not changed");
  assert.equal(f1[0].t90_s, 48, "the stored rows are not changed");
  assert.equal(model.applyDisplayRules(f1, "F2").some((test) => test.not_cured), false, "the cure rule is for F1 only");
  const stats = model.groupByDate(shown)[0].groups[0].stats;
  assert.deepEqual([stats.t90_s.n, stats.t90_s.avg, stats.mh.n], [2, 86.5, 4], "left out of the t90 AVG/SD, still in MH");
  // แนวโน้ม: ไม่นับ t90 ของครั้งที่ยางไม่สุก (ค่าดิบจากฟีด) · ML/MH ยังนับ
  assert.equal(model.trendValue(f1[0], "t90_s", "F1"), null);
  assert.equal(model.trendValue(f1[0], "mh", "F1"), 10.002);
  assert.equal(model.trendValue(f1[1], "t90_s", "F1"), 118);
  assert.equal(model.trendValue({ ml: 6092, mh: 6092.5, t90_s: 300, set_minutes: 30 }, "t90_s", "F2"), null, "F2 keeps its own rule (0.5 < 1% of ML)");
  assert.equal(model.trendValue({ ml: 8000, mh: 8000.5, t90_s: 300, set_minutes: 30 }, "t90_s", "F1"), null);
  const points = model.trendDays(f1, "F1").find((group) => group.metric === "t90_s").points;
  assert.deepEqual(points.map((point) => point.k), [86500000n], "the day's t90 average uses the cured tests only");
  // ช่วงอ้างอิง: ค่า t90 ของครั้งที่ยางไม่สุกไม่อยู่ในชุดค่า
  const ref = model.referenceOf(shown, "t90_s", model.conditionKey(shown[0]));
  assert.equal(ref.n, 2);
});

test("G: a curve shorter than the set time (machine stopped early) is skipped with a reason", () => {
  assert.equal(model.parseIni(iniText({ seconds: 12, header: { Settime: "30" } })).reason, model.SKIP.curveTooShort, "12 seconds of a 30-minute test");
  assert.equal(model.parseIni(iniText({ seconds: 294 })).reason, model.SKIP.curveTooShort, "6 s short of 5 minutes");
  assert.equal(model.parseIni(iniText({ seconds: 295 })).ok, true, "up to 5 s short is still accepted");
  assert.equal(model.parseIni(iniText({ seconds: 300 })).ok, true);
});

/* ---------- ไฟล์กราฟของ F2 (ไม่มีหัวไฟล์) ---------- */

// กราฟจำลองหน่วยเดียวกับไฟล์จริง (1 ใน 10 ของหัวไฟล์): ต้นกราฟพุ่ง 70 ลงต่ำสุด 40 ที่วินาที 5 แล้วขึ้น 1 ต่อวินาที (ถึง 95 ที่วินาที 60)
const curveTorque = (second) => (second < 5 ? 70 - 6 * second : 40 + (second - 5));
function curveText({ points = 61, rows = null } = {}) {
  const data = rows ?? Array.from({ length: points }, (_, second) => `${Math.max(0, second - 1)} ${(second ? curveTorque(second - 1) : 0).toFixed(3)} ${second} ${curveTorque(second).toFixed(3)}`);
  return `${data.join("\r\n")}\r\n`;
}
const local = (year, month, day, hour = 9) => new Date(year, month - 1, day, hour).getTime();
const NOW = local(2026, 12, 1);

test("a curve-only file is recognised by its first row; a result file with a header is not", () => {
  assert.equal(model.looksLikeCurveFile(curveText()), true);
  assert.equal(model.looksLikeCurveFile(`﻿${curveText()}`), true, "a byte-order mark does not hide it");
  assert.equal(model.looksLikeCurveFile(iniText()), false);
  assert.equal(model.looksLikeCurveFile(""), false);
  assert.equal(model.looksLikeCurveFile("0 0.000 0"), false, "three numbers are not a curve row");
});

test("curve file: name and ID from the file name (IDs stay text), date from the folder, torque = 4th column, seconds must run 0, 1, 2, …", () => {
  const parsed = model.parseCurveFile("MDRf2/2026-11-20/A2004F2$211.ini", curveText(), null, NOW);
  assert.equal(parsed.ok, true);
  assert.deepEqual({ ...parsed.item, curve: parsed.item.curve.length }, { name: "A2004F2", machine_id: "211", test_date: "2026-11-20", curve: 61 });
  assert.equal(parsed.item.curve[0], 70);
  assert.equal(parsed.item.curve[5], 40, "the 4th column, not the previous torque");
  assert.equal(parsed.item.curve[60], 95);
  assert.equal(model.parseCurveFile("2026-11-20/AF2$0000.ini", curveText(), null, NOW).item.machine_id, "0000", "leading zeros are kept");
  assert.equal(model.parseCurveFile("2026-11-20\\A2004F2$211.ini", curveText(), null, NOW).item.test_date, "2026-11-20", "a Windows path works too");
  assert.deepEqual(model.curvePayload({ file: "x", name: "A2004F2", machine_id: "211", test_date: "2026-11-20", curve: [1] }), { name: "A2004F2", test_date: "2026-11-20", machine_id: "211", curve: [1] }, "the file name is not sent");
  const gap = curveText().replace(/\r\n5 [^\r]*\r\n/, "\r\n");
  assert.equal(model.parseCurveFile("2026-11-20/A2004F2$211.ini", gap, null, NOW).reason, model.SKIP.badCurve, "a missing second is not silently shifted");
});

test("curve file date: the nearest folder that is a real date, else the file's modified date in local time, else skipped", () => {
  assert.equal(model.curveDate("MDRf2/2026-11-01/2026-11-20/A2004F2$211.ini", null, NOW), "2026-11-20", "the nearest date folder");
  assert.equal(model.curveDate("2026-11-20/sub/A2004F2$211.ini", null, NOW), "2026-11-20", "a date folder further up is used when the nearest folder is not a date");
  assert.equal(model.curveDate("A2004F2$211.ini", local(2026, 11, 20, 23), NOW), "2026-11-20", "no folder: modified date (local time, late evening stays the same day)");
  assert.equal(model.curveDate("MDRf2/A2004F2$211.ini", local(2026, 11, 3, 0), NOW), "2026-11-03", "a folder that is not a date does not block the fallback");
  assert.equal(model.curveDate("2026-13-45/A2004F2$211.ini", local(2026, 11, 3), NOW), null, "a date-looking folder that is not a date: no guess");
  assert.equal(model.curveDate("2026-02-30/A2004F2$211.ini", null, NOW), null, "30 February");
  assert.equal(model.curveDate("1999-12-31/A2004F2$211.ini", null, NOW), null, "before the database range");
  assert.equal(model.curveDate("2027-01-15/A2004F2$211.ini", null, NOW), null, "after tomorrow");
  assert.equal(model.curveDate("A2004F2$211.ini", null, NOW), null, "nothing to take a date from");
});

test("classifyFiles sorts picked files into results, F2 curves and skipped files with a reason each; nothing is dropped silently", () => {
  const files = [
    { name: "MDRf2/2026-11-20/A2004F2$211.ini", size: 20000, text: curveText() },
    { name: "MDRf2/2026-11-20/A2004F2$212.ini", size: 20000, text: curveText(), modified: local(2026, 11, 2) },
    { name: "MDRf2/2026-11-20/copy/A2004F2$212.ini", size: 20000, text: curveText() },
    { name: "MDRf2/2026-11-20/A$0003.ini", size: 20000, text: curveText() },
    { name: "MDRf2/2026-11-20/B0005$0001.ini", size: 20000, text: curveText() },
    { name: "MDRf2/2026-11-20/B0005F1$323.ini", size: 20000, text: curveText() },
    { name: "MDRf2/2026-11-20/A2004F2.ini", size: 20000, text: curveText() },
    { name: "MDRf2/2026-11-20/A2004F2$21 1.ini", size: 20000, text: curveText() },
    { name: "MDRf2/2026-11-20/A2004F2$213.ini", size: 40, text: curveText({ points: 1 }) },
    { name: "MDRf2/2026-11-20/A2004F2$214.ini", size: 40, text: curveText({ points: 9 }) },
    { name: "MDRf2/2026-11-20/A2004F2$215.ini", size: 600000, text: curveText({ points: model.MAX_POINTS + 1 }) },
    { name: "MDRf2/2026-11-20/A2004F2$216.ini", size: 5000, text: curveText({ rows: ["0 0.000 0 70.000", "0 70.000 1 abc", ...Array(10).fill("1 1.000 2 1.000")] }) },
    { name: "MDRf2/2026-11-20/A2004F2$217.ini", size: model.MAX_FILE_BYTES + 1, text: null },
    { name: "A2004F2$218.ini", size: 20000, text: curveText() },
    { name: "A2004F1$111.ini", size: 70000, text: iniText({ id: "111", time: "15:49" }) },
    { name: "notes.txt", size: 10, text: null },
  ];
  const { accepted, curves, skipped } = model.classifyFiles(files, NOW);
  assert.deepEqual(accepted.map((item) => item.file), ["A2004F1$111.ini"], "result files behave as before");
  assert.deepEqual(curves.map((item) => [item.file, item.name, item.machine_id, item.test_date]), [
    ["MDRf2/2026-11-20/A2004F2$211.ini", "A2004F2", "211", "2026-11-20"],
    ["MDRf2/2026-11-20/A2004F2$212.ini", "A2004F2", "212", "2026-11-20"],
  ], "the folder date beats the modified date");
  assert.equal(accepted.length + curves.length + skipped.length, files.length, "every picked file is accounted for");
  const reasonOf = (suffix) => skipped.find((item) => item.file.endsWith(suffix))?.reason;
  assert.equal(reasonOf("copy/A2004F2$212.ini"), model.SKIP.sameInBatch, "the same name + date + ID twice keeps the first");
  assert.equal(reasonOf("A$0003.ini"), model.SKIP.curveNotF2);
  assert.equal(reasonOf("B0005$0001.ini"), model.SKIP.curveNotF2);
  assert.equal(reasonOf("B0005F1$323.ini"), model.SKIP.curveIsF1, "F1 curves come inside the result file");
  assert.equal(reasonOf("2026-11-20/A2004F2.ini"), model.SKIP.curveNoId);
  assert.equal(reasonOf("A2004F2$21 1.ini"), model.SKIP.curveNoId);
  assert.equal(reasonOf("$213.ini"), model.SKIP.curveFewRows, "a 1-row file");
  assert.equal(reasonOf("$214.ini"), model.SKIP.curveFewRows, "9 rows");
  assert.equal(reasonOf("$215.ini"), model.SKIP.curveTooLong, "more than 7,201 rows");
  assert.equal(reasonOf("$216.ini"), model.SKIP.badCurve, "a row that is not four numbers");
  assert.equal(reasonOf("$217.ini"), model.SKIP.tooBig, "over the size limit");
  assert.equal(reasonOf("A2004F2$218.ini"), model.SKIP.curveNoDate, "no date folder and no modified date to use");
  assert.equal(reasonOf("notes.txt"), model.SKIP.notIni);
  assert.equal(model.classifyFiles([{ name: "x.ini", size: 5, text: "" }]).curves.length, 0, "an empty file is not a curve");
  const modifiedOnly = model.classifyFiles([{ name: "A2004F2$218.ini", size: 20000, text: curveText(), modified: local(2026, 11, 28) }], NOW);
  assert.deepEqual(modifiedOnly.curves.map((item) => item.test_date), ["2026-11-28"], "without a date folder the modified date is used");
});

test("curve upload batches stay within 25 files and a point budget; the outcome of every file is counted once", () => {
  const item = (index, points = 1801) => ({ file: `f${index}.ini`, name: "A2004F2", machine_id: String(index), test_date: "2026-11-20", curve: Array(points).fill(1) });
  const many = Array.from({ length: 60 }, (_, index) => item(index));
  const batches = model.chunkCurves(many);
  assert.equal(batches.flat().length, 60, "no file is lost");
  assert.ok(batches.every((batch) => batch.length <= model.CURVE_BATCH && (batch.length === 1 || batch.reduce((sum, entry) => sum + entry.curve.length, 0) <= model.CURVE_BATCH_POINTS)), "25 files and the point budget");
  assert.ok(batches.length > 2, "30-minute curves need more than the 25-file split alone");
  assert.equal(model.chunkCurves(Array.from({ length: 30 }, (_, index) => item(index, 20))).length, 2, "short curves: 25 per request");
  assert.deepEqual(model.chunkCurves([item(1, 7201)]).map((batch) => batch.length), [1], "one big file still goes alone");
  assert.deepEqual(model.chunkCurves([]), []);
  const tally = model.newCurveTally();
  const batch = [item(1, 10), item(2, 10), item(3, 10)];
  model.tallyCurveOutcomes(tally, batch, { items: [{ index: 1, outcome: "attached" }, { index: 2, outcome: "no_result" }, { index: 3, outcome: "mismatch" }] });
  assert.deepEqual(tally.attached, ["f1.ini"]);
  assert.deepEqual(tally.no_result, ["f2.ini"]);
  assert.deepEqual(tally.mismatch, ["f3.ini"]);
  assert.throws(() => model.tallyCurveOutcomes(tally, batch, { items: [] }), /LAB_MDR_CURVE_RESPONSE/, "an answer that does not match the batch is an error, not a silent drop");
  assert.throws(() => model.tallyCurveOutcomes(tally, [item(4, 10)], { items: [{ index: 1, outcome: "other" }] }), /LAB_MDR_CURVE_RESPONSE/);
});

test("F2 now has the torque chart, but its result files still need no curve", () => {
  assert.equal(model.findPart("F2").hasCurve, true);
  assert.equal(model.findPart("F2").curveInFile, false);
  assert.equal(model.findPart("F1").curveInFile, true);
  assert.equal(model.findPart("F2").curveUnit, "N.m", "the F2 chart is in N.m like the machine screen, at the file's values");
  assert.equal(model.findPart("F1").curveUnit, "dNm");
  assert.equal(model.findPart("F1").curveUnitNote, "", "only F2 needs the chart-versus-table note");
  assert.match(model.findPart("F2").curveUnitNote, /N\.m.*ML\/MH.*10 เท่า/);
  assert.equal("curveScale" in model.findPart("F2"), false, "no scaling of curve values");
  assert.equal(model.parseIni(iniText({ name: "A2004F2", rows: [], header: { MH: "34131.000", ML: "8444.000" } })).ok, true, "an F2 result file without a curve is still accepted");
});

test("start torque: the first column, hidden when empty like the others; numbers from the feed (text or number), a missing key is no value; AVG/SD over the rows that have one", () => {
  assert.deepEqual(model.METRICS.map((metric) => metric.key), ["start_torque", "ml", "mh", "delta", "ts2_s", "t90_s", "t100_s"], "t100 right after t90");
  assert.deepEqual(model.METRICS.at(-1), { key: "t100_s", label: "t100", kind: "time" });
  assert.deepEqual([...model.TREND_METRICS], ["ml", "mh", "ts2_s", "t90_s"], "t100 is not in the trend signals");
  const start = model.METRICS[0];
  assert.deepEqual([start.key, start.label, start.kind], ["start_torque", "แรงบิดเริ่มต้น", "torque"], "first, before ML");
  assert.ok(model.METRICS.every((metric) => !("always" in metric)), "no column is forced to show");
  const rows = model.normalizeTests([
    { id: 1, machine_id: "111", test_date: "2026-11-05", test_time: "08:10", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, start_torque: "775.5" },
    { id: 2, machine_id: "112", test_date: "2026-11-05", test_time: "08:20", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, start_torque: 1224.5 },
    { id: 3, machine_id: "113", test_date: "2026-11-05", test_time: "08:30", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, start_torque: null },
    { id: 4, machine_id: "114", test_date: "2026-11-05", test_time: "08:40", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131 },
    { id: 5, machine_id: "115", test_date: "2026-11-05", test_time: "08:50", set_minutes: 30, temperature_c: 155, ml: 8444, mh: 34131, start_torque: 0 },
  ]);
  assert.deepEqual(rows.map((row) => row.start_torque), [775.5, 1224.5, null, null, 0], "text becomes a number, null and a missing key stay no value, 0 is a value");
  assert.deepEqual(model.normalizeTests([{ t100_s: "400" }, { t100_s: null }, {}]).map((row) => row.t100_s), [400, null, null], "t100: a feed before 20270217010000 has no key = no value");
  assert.deepEqual(rows.map((row) => model.metricValue(row, "start_torque")), [775.5, 1224.5, null, null, 0]);
  const stats = model.groupByDate(rows)[0].groups[0].stats.start_torque;
  assert.equal(stats.n, 3, "rows without a value are left out, not counted as zero");
  assert.ok(Math.abs(stats.avg - 666.6666667) < 1e-6);
  assert.ok(Math.abs(stats.sd - 619.46233) < 1e-4);
  assert.equal(model.groupByDate(model.normalizeTests([rows[2]]))[0].groups[0].stats.start_torque.avg, null, "no value at all: no AVG");
  assert.equal(model.hasMetric(model.groupByDate(model.normalizeTests([rows[3]])), "start_torque"), false);
});

test("start torque: F1 shows 2 decimals, F2 one decimal with thousands separators (the chart's format); SD one more decimal; ML/MH of F2 stay whole", () => {
  const start = model.METRICS[0];
  const mh = model.METRICS.find((metric) => metric.key === "mh");
  assert.equal(model.formatMetric(start, 0.256, "F1"), "0.26");
  assert.equal(model.formatMetric(start, 775.5, "F2"), "775.5");
  assert.equal(model.formatMetric(start, 1234.56, "F2"), "1,234.6");
  assert.equal(model.formatMetric(start, 0, "F2"), "0.0");
  assert.equal(model.formatMetric(start, null, "F2"), "–");
  assert.equal(model.formatStartTorque(1234.56, "F2"), "1,234.6", "the chart tooltip uses the same text as the table");
  assert.equal(model.formatStartTorque(0.256, "F1"), "0.26");
  assert.equal(model.formatStartTorque(undefined, "F2"), "–");
  assert.equal(model.formatSd(start, 0.0757, "F1"), "0.076", "as ML/MH of F1");
  assert.equal(model.formatSd(start, 12.345, "F2"), "12.35", "one decimal more than the values (F2: 2)");
  assert.equal(model.formatMetric(mh, 34131.4, "F2"), "34,131", "ML/MH of F2 are not changed");
  assert.equal(model.formatSd(mh, 12.345, "F2"), "12.3");
});

test("normalBand: AVG ± 2SD needs MIN_BAND_TESTS values that are not all equal; the lower edge is never below 0", () => {
  const values = Array.from({ length: 10 }, (_, index) => 10 + (index % 2));
  const band = model.normalBand(values);
  assert.equal(band.hasBand, true);
  assert.ok(Math.abs(band.average - 10.5) < 1e-9);
  assert.ok(Math.abs(band.high - (band.average + 2 * band.spread)) < 1e-9);
  assert.equal(band.isOut(band.high + 0.01), true);
  assert.equal(band.isOut(10.5), false);
  assert.equal(model.normalBand(values.slice(0, 9)).hasBand, false, "9 values");
  assert.equal(model.normalBand(values.slice(0, 9)).isOut(1000), false, "no band: nothing is out");
  assert.equal(model.normalBand(Array(12).fill(5)).hasBand, false, "all equal");
  assert.equal(model.normalBand([0, 0, 0, 0, 0, 0, 0, 0, 0, 30]).low, 0);
});

test("a result file dated after tomorrow is skipped with its own reason (the database refuses it too); tomorrow is still accepted", () => {
  const now = local(2026, 12, 4);
  assert.deepEqual(model.parseIni(iniText({ date: "2026-12-31" }), now), { ok: false, reason: model.SKIP.futureDate, name: "A2004F1" });
  assert.equal(model.parseIni(iniText({ date: "2026-12-05" }), now).ok, true);
  assert.equal(model.parseIni(iniText({ date: "2026-10-31" }), now).ok, true);
  const { accepted, skipped } = model.classifyFiles([{ name: "x/A2004F1$1.ini", size: 100, text: iniText({ date: "2027-01-02" }) }], now);
  assert.equal(accepted.length, 0);
  assert.equal(skipped[0].reason, model.SKIP.futureDate);
});

test("short formula names (fewer than 3 characters) are accepted but listed for a warning", () => {
  const accepted = [
    { file: "d/AF2$0.ini", formula: "A" }, { file: "d/AF2$1.ini", formula: "A" },
    { file: "d/B0005F1$1.ini", formula: "B0005" }, { file: "d/X9F1$1.ini", formula: "X9" },
  ];
  assert.deepEqual(model.shortFormulaWarnings(accepted), [{ formula: "A", files: ["d/AF2$0.ini", "d/AF2$1.ini"] }, { formula: "X9", files: ["d/X9F1$1.ini"] }]);
  assert.deepEqual(model.shortFormulaWarnings([]), []);
  assert.equal(model.parseIni(iniText({ name: "AF1" })).ok, true, "the name is still valid");
});
