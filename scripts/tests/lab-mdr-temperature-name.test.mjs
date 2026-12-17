import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { serialOf, fractionOf, reportXlsx } from "./mdr-report-fixture.mjs";

// ชื่อในไฟล์ที่ต่อท้ายด้วยอุณหภูมิทดสอบ (หน้างาน SCR 16 ธ.ค. 2569: SCR001F1160, SCR001F2150, SCR001F150)
// อุณหภูมิที่ใช้คือค่าในไฟล์ (Testtemperature / Temp) เสมอ ชื่อเป็นแค่ป้ายให้คนค้นหา (เจ้าของงาน 2026-12-17)
const require = createRequire(import.meta.url);
const model = require("../../modules/lab-mdr-model.js");
const xlsx = require("../../modules/bom-xlsx.js");
const NOW = new Date(2026, 11, 17, 9).getTime();

// .ini ของเครื่อง MDR: F1 มีกราฟทุกวินาที · F2 มีเฉพาะหัวไฟล์ (ค่าจากรายงานจริง SCR001F2150 ID 111)
const cure = (second) => (second <= 10 ? 3.4 - second * 0.01 : Math.min(9.4, 3.3 + (second - 10) * 0.005));
function ini({ name, temperature, curve = true, id = "111", time = "10:26" }) {
  const head = { ID: id, Name: name, Testdate: "2026-12-16", Testtime: time, Testtemperature: String(temperature), Settime: "30",
    MH: curve ? "9.42" : "5581", ML: curve ? "3.36" : "5579", T5: "6:03", T30: "6:03", T50: "6:03", T90: "6:00", T100: "6:00", TS1: "0:00", Result: "OK" };
  const lines = Object.entries(head).map(([key, value]) => `${key} ${value}`);
  if (curve) {
    lines.push("T,s F,M T,s F,M T1 T2");
    for (let second = 0; second <= 1800; second += 1) lines.push(`${Math.max(0, second - 1)} ${cure(Math.max(0, second - 1)).toFixed(4)} ${second} ${cure(second).toFixed(4)} 150.0 150.0`);
  }
  return lines.join("\r\n") + "\r\n";
}

test("readName: the temperature at the end of the name is removed only when it equals the temperature in the file", () => {
  const pick = (named) => [named.name, named.formula, named.part, named.error ?? null];
  assert.deepEqual(pick(model.readName("SCR001F1160", 160)), ["SCR001F1", "SCR001", "F1", null]);
  assert.deepEqual(pick(model.readName("SCR001F2150", 150)), ["SCR001F2", "SCR001", "F2", null]);
  assert.deepEqual(pick(model.readName("SCR001F150", 150)), ["SCR001F150", "SCR001", null, null], "no F1/F2 in the name: the caller decides from the file");
  assert.deepEqual(pick(model.readName("A2004F1", 155)), ["A2004F1", "A2004", "F1", null], "a name ending in F1/F2 is unchanged");
  assert.equal(model.readName("SCR001F1160", 150).error, model.SKIP.noSuffix, "160 in the name but 150 in the file: the file wins, the name is not guessed");
  assert.equal(model.readName("SCR001F1160", null).error, model.SKIP.noSuffix, "no temperature in the file");
  assert.equal(model.readName("SCR001F1160", 160.5).error, model.SKIP.noSuffix, "not a whole number");
  assert.equal(model.readName("SCR001F1160", 160).raw, "SCR001F1160", "the name in the file is kept as raw");
});

test(".ini: SCR names become one formula, the temperature comes from Testtemperature, F1/F2 from the name or else from the file", () => {
  const f1 = model.parseIni(ini({ name: "SCR001F1160", temperature: 160 }), NOW);
  assert.equal(f1.ok, true);
  assert.deepEqual([f1.formula, f1.part, f1.test.name, f1.test.temperature_c, f1.source_name], ["SCR001", "F1", "SCR001F1", 160, "SCR001F1160"]);
  assert.equal(f1.test.header.Name, "SCR001F1160", "the machine header is stored as read");
  const f2 = model.parseIni(ini({ name: "SCR001F2150", temperature: 150, curve: false, time: "12:00" }), NOW);
  assert.deepEqual([f2.ok, f2.formula, f2.part, f2.test.name, f2.test.temperature_c, f2.test.ml, f2.test.mh], [true, "SCR001", "F2", "SCR001F2", 150, 5579, 5581]);
  const noPart = model.parseIni(ini({ name: "SCR001F150", temperature: 150 }), NOW);
  assert.deepEqual([noPart.ok, noPart.part, noPart.test.name, noPart.test.temperature_c], [true, "F1", "SCR001F1", 150], "a curve in the file = cure test (F1)");
  const noPartF2 = model.parseIni(ini({ name: "SCR001F150", temperature: 150, curve: false }), NOW);
  assert.deepEqual([noPartF2.ok, noPartF2.part, noPartF2.test.name], [true, "F2", "SCR001F2"], "header only = swell test (F2)");
  const mismatch = model.parseIni(ini({ name: "SCR001F1160", temperature: 150 }), NOW);
  assert.deepEqual([mismatch.ok, mismatch.reason], [false, model.SKIP.noSuffix]);
  const plain = model.parseIni(ini({ name: "B0005F1", temperature: 155 }), NOW);
  assert.deepEqual([plain.test.name, "source_name" in plain], ["B0005F1", false], "other names behave as before");
});

test("one formula at two temperatures: the results group and average per temperature", () => {
  const files = [ini({ name: "SCR001F150", temperature: 150, time: "10:26" }), ini({ name: "SCR001F1160", temperature: 160, id: "112", time: "13:49" })]
    .map((text, index) => ({ name: `f${index}.ini`, size: text.length, text }));
  const { accepted, skipped } = model.classifyFiles(files, NOW);
  assert.equal(skipped.length, 0);
  assert.deepEqual([...new Set(accepted.map((item) => item.formula))], ["SCR001"]);
  const tests = model.normalizeTests(accepted.map((item, index) => ({ id: index + 1, ...item.test })));
  assert.deepEqual(model.conditionsOf(tests).map(model.formatCondition), ["30 นาที · 150 °C", "30 นาที · 160 °C"]);
});

test("F2 curve file: a temperature at the end of the name maps to the stored F2 name", () => {
  const rows = Array.from({ length: 20 }, (_, second) => `${second} 1 ${second} 2`).join("\r\n");
  const name = (file) => model.parseCurveFile(`2026-12-16/${file}`, rows, null, NOW);
  assert.equal(name("SCR001F2150$111.ini").item.name, "SCR001F2");
  assert.equal(name("SCR001F150$111.ini").item.name, "SCR001F2", "curve files are F2 only");
  assert.equal(name("SCR001F1160$111.ini").reason, model.SKIP.curveIsF1);
  assert.equal(name("B0005F2$111.ini").item.name, "B0005F2");
});

// ไฟล์รายงานจริงของหน้างาน (ค่าในแถวตามไฟล์ที่อัปโหลด ตัดคอลัมน์หลังสุดให้สั้น)
const HEADER = ["ID", "Name", "TestDate", "Time", "Temp", "t", "ML", "MH"];
const row = (id, name, clock, temperature) => [id, name, serialOf("2026-12-16"), fractionOf(clock), temperature, 30, 3.36, 9.42];

test("report: file name with _ before the date, rows carry Temp, lots go to the stored names", async () => {
  const read = (file, rows) => model.readReportFile(file, reportXlsx([HEADER, ...rows]), xlsx, NOW);
  const f1 = await read("SCR001F1160_16-12-26.xls", [row("111", "SCR001F1160", "13:49", 160)]);
  const f2 = await read("SCR001F2150_16-12-26.xls", [row("111", "SCR001F2150", "12:00", 150)]);
  const noPart = await read("SCR001F150_16-12-26.xls", [row("111", "SCR001F150", "10:26", 150), row("112", "SCR001F150", "10:57", 150)]);
  for (const result of [f1, f2, noPart]) assert.equal(result.ok, true);
  assert.deepEqual([f1.report.name, f1.report.production_date, f1.report.rows[0].temperature_c], ["SCR001F1160", "2026-12-16", 160]);
  const plan = model.planLots([f1.report, f2.report, noPart.report]);
  assert.deepEqual(plan.names, [], "file name and row name agree: no name warning");
  assert.deepEqual(plan.noTest, []);
  assert.deepEqual(plan.items.map((item) => `${item.payload.name} ${item.payload.test_time}`),
    ["SCR001F1 13:49", "SCR001F2 12:00", "SCR001F1 10:26", "SCR001F2 10:26", "SCR001F1 10:57", "SCR001F2 10:57"], "no F1/F2 in the name: both are sent");

  // ฐานข้อมูลพบผลเฉพาะชื่อเดียวในเวลานั้น อีกชื่อตอบ no_result ซึ่งไม่นับ · ไม่พบทั้งคู่ = นับครั้งเดียว
  const tally = model.newLotTally();
  const outcomes = ["set", "set", "set", "no_result", "no_result", "no_result"];
  model.tallyLotOutcomes(tally, plan.items, { received: plan.items.length, items: outcomes.map((outcome, index) => ({ index: index + 1, outcome, machine_id: "111" })) });
  const report = model.lotReport({ sent: plan.items.length, plan, tally });
  assert.equal(report.set, 3);
  assert.equal(report.noTest, 1, "10:57 found under neither name: one row, not two");
});
