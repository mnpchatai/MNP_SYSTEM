import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

// ใบมาตรฐานการผลิตต่อรหัสยาง + สี (modules/rubberflow-rules.js · docs/specs/rubberflow-standards.md) · ค่าทุกตัวในไฟล์นี้สมมติขึ้น
const require = createRequire(import.meta.url);
const rules = require("../../modules/rubberflow-rules.js");
const plain = (value) => JSON.parse(JSON.stringify(value));

const ITEM = "RB-DM01-02-1000-10-20";
const values = (extra = {}) => ({
  extrusion: { plate: "Ø22", rpm: [30] },
  raw: { id: { target: 10, tol: 0.3 }, od: { target: 20 } },
  oven: { temp: { target: 160, tol: 5 }, min: { target: 60 } },
  hcm: { cabinets: [1, 2, 3, 4].map((n) => ({ temp: { target: 100 + n * 10 }, speed: 5 + n })) },
  ...extra,
});
const sheet = (extra = {}) => ({ id: "STD-1", itemCode: ITEM, color: "BK01", customer: "", rev: 1, status: "approved", values: values(), issues: [], ...extra });

test("standard code: the colour comes out of the rubber code, and a code in another shape has no colour", () => {
  assert.deepEqual(rules.stdCode(" rb-dm01-02--bk01-1000-10-20 "), { code: ITEM, color: "BK01", compound: "DM01", type: "02", valid: true });
  assert.deepEqual(rules.stdCode(ITEM), { code: ITEM, color: "", compound: "DM01", type: "02", valid: true });
  assert.deepEqual(plain(rules.stdCode("RB-DM01-02-GN-03-1000-10.5-20")), { code: "RB-DM01-02-1000-10.5-20", color: "GN-03", compound: "DM01", type: "02", valid: true }, "a colour may hold a dash");
  for (const code of ["FG-100", "RB-DM01-02-1000-10", "RB-DM01-02-BK01-1000-10-X", ""]) {
    assert.deepEqual([rules.stdCode(code).valid, rules.stdCode(code).color, rules.stdCode(code).code], [false, "", code], code);
  }
});

test("choosing the sheet: approved only, exact colour, the customer's own sheet before the general one", () => {
  const general = sheet();
  const own = sheet({ id: "STD-2", customer: "ลูกค้าตัวอย่าง ก" });
  const red = sheet({ id: "STD-3", color: "RD02" });
  const data = { standards: [general, own, red, sheet({ id: "STD-4", rev: 2, status: "draft" }), sheet({ id: "STD-5", rev: 0, status: "retired" })] };
  const pick = (order, id) => rules.standardFor(data, order, id);
  assert.equal(pick({ itemCode: "RB-DM01-02-BK01-1000-10-20", customer: "ลูกค้าตัวอย่าง ข" }).sheet.id, "STD-1");
  assert.equal(pick({ itemCode: "RB-DM01-02-BK01-1000-10-20", customer: " ลูกค้าตัวอย่าง   ก " }).sheet.id, "STD-2", "names compare without extra spaces");
  assert.equal(pick({ productCode: "RB-DM01-02-RD02-1000-10-20", customer: "ลูกค้าตัวอย่าง ก" }).sheet.id, "STD-3", "no own sheet in that colour: the general one");
  assert.deepEqual(plain(pick({ itemCode: "RB-DM01-02-WH01-1000-10-20" })), { sheet: null, choices: [], needColor: false }, "a colour without a sheet never borrows another colour");
  assert.deepEqual(plain(rules.standardFor({}, { itemCode: ITEM })), { sheet: null, choices: [], needColor: false }, "an older database sends no sheets");
  assert.equal(rules.standardFor({ standards: [sheet({ itemCode: "" })] }, { itemCode: "" }).sheet, null);
});

test("choosing the sheet: a work order without a colour asks once, then remembers the answer", () => {
  const data = { standards: [sheet({ id: "STD-R", color: "RD02" }), sheet({ id: "STD-B", color: "BK01" })] };
  const order = { itemCode: ITEM };
  const open = rules.standardFor(data, order);
  assert.deepEqual([open.sheet, open.needColor, open.choices.map((row) => row.color)], [null, true, ["BK01", "RD02"]]);
  assert.equal(rules.standardFor(data, order, "STD-R").sheet.id, "STD-R");
  assert.equal(rules.standardFor(data, { ...order, stdColor: "rd02" }).sheet.id, "STD-R");
  assert.equal(rules.standardFor(data, { ...order, stdColor: "RD02" }, "STD-B").sheet.id, "STD-B", "the choice on the screen wins over the remembered one");
  assert.equal(rules.standardFor({ standards: [data.standards[0]] }, order).sheet.id, "STD-R", "one colour left: nothing to ask");
  const own = { standards: [...data.standards, sheet({ id: "STD-O", color: "WH01", customer: "ลูกค้าตัวอย่าง ก" })] };
  assert.equal(rules.standardFor(own, { ...order, customer: "ลูกค้าตัวอย่าง ก" }).sheet.id, "STD-O", "the customer's sheet leaves one choice");
});

test("tolerance order: the sheet's own, then the department's, then none; the lot keeps what was used", () => {
  const data = { standards: [sheet()], standardTols: [{ id: "raw", tol: 0.5 }, { id: "ovenMin", tol: 5 }, { id: "hcmLow", tol: 4 }, { id: "hcmHigh", tol: null }] };
  const order = { itemCode: ITEM };
  assert.deepEqual(plain(rules.standardTols(data)), { ovenMin: 5, hcmLow: 4, hcmHigh: null, raw: 0.5 });
  assert.deepEqual(plain(rules.standardRef(data, order, "extrusion")), { id: "STD-1", rev: 1, spec: { rpm: [30], innerDia: { target: 10, tol: 0.3 }, outerDia: { target: 20, tol: 0.5 } } });
  assert.deepEqual(plain(rules.standardRef(data, order, "oven")), { id: "STD-1", rev: 1, spec: { temp: { target: 160, tol: 5 }, time: { target: 60, tol: 5 } } });
  assert.deepEqual(plain(rules.standardRef(data, order, "hcm").spec.cabinets), [
    { temp: { target: 110, tol: 4 }, speed: 6 }, { temp: { target: 120, tol: 4 }, speed: 7 }, { temp: { target: 130 }, speed: 8 }, { temp: { target: 140 }, speed: 9 },
  ], "cabinets 3 and 4 use their own department value, which is not set");
  const zero = { ...data, standards: [sheet({ values: values({ raw: { od: { target: 20, tol: 0 } } }) })] };
  assert.equal(rules.standardRef(zero, order, "extrusion").spec.outerDia.tol, 0, "zero on the sheet is a tolerance, not a blank");
  const oven = { ...data, standards: [sheet({ values: values({ oven: { temp: { target: 160 }, min: { target: 60 } } }) })] };
  assert.equal(rules.standardRef(oven, order, "oven").spec.temp.tol, undefined, "there is no department value for the oven temperature");
  const range = { ...data, standards: [sheet({ values: values({ raw: { od: { min: 19, max: 21 } } }) })] };
  assert.deepEqual(plain(rules.standardRef(range, order, "extrusion").spec.outerDia), { min: 19, max: 21 });
  assert.deepEqual(plain(rules.standardRef({ ...data, standards: [sheet({ values: values({ hcm: undefined }) })] }, order, "hcm")), { id: "STD-1", rev: 1, spec: { cabinets: [{}, {}, {}, {}] } }, "a sheet without HCM values is named but sets no limit");
  assert.equal(rules.standardRef({}, order, "oven"), null);
});

test("hold reasons: out of the range holds, the edge does not, and a value without a tolerance or without a sheet never holds", () => {
  const spec = { innerDia: { target: 10, tol: 0.3 }, outerDia: { target: 20 }, thickness: { min: 1.4, max: 1.5 }, rpm: [30] };
  const extrusion = (params) => rules.standardHoldReasons("extrusion", params, spec);
  assert.deepEqual(extrusion({ innerDia: 10.4, outerDia: 99, thickness: 1.6, rpm: 99 }), ["ID 10.4 mm นอกสเปก 10±0.3", "ความหนา 1.6 mm นอกสเปก 1.4–1.5"], "OD has no tolerance, the RPM never holds");
  assert.deepEqual(extrusion({ innerDia: 10.3, outerDia: 20, thickness: 1.4, rpm: 30 }), [], "the edges are inside");
  assert.deepEqual(rules.standardHoldReasons("extrusion", { innerDia: 1 }, undefined), []);
  const oven = { temp: { target: 160, tol: 5 }, time: { target: 60, tol: 5 } };
  assert.deepEqual(rules.standardHoldReasons("oven", { temp: 175, time: 70 }, oven), ["อุณหภูมิอบ 175 °C นอกสเปก 160±5", "เวลาอบ 70 นาที นอกสเปก 60±5"]);
  const hcm = { cabinets: [{ temp: { target: 110, tol: 4 }, speed: 6 }, { temp: { target: 120 }, speed: 7 }, { temp: { target: 146, tol: 5 }, speed: 8 }, {}] };
  const cabinets = [{ temp: 114, speed: 1 }, { temp: 200, speed: 7 }, { temp: 151.5, speed: 8 }, { temp: 1, speed: 1 }];
  assert.deepEqual(rules.standardHoldReasons("hcm", { cabinets }, hcm), ["HCM ตู้ 3 151.5 °C นอกสเปก 146±5"], "the belt speed never holds");
  const step = (method, params, std) => ({ method, ...params, std: std && { id: "STD-1", rev: 1, spec: std } });
  assert.deepEqual(rules.cureHoldReasons(step("oven", { temp: 175, time: 60 }, oven), undefined), ["อุณหภูมิอบ 175 °C นอกสเปก 160±5"], "a new lot reads the sheet it kept");
  assert.deepEqual(rules.cureHoldReasons({ method: "oven", temp: 1, time: 1, std: null }, { temp: { target: 160, tol: 5 } }), [], "recorded without a sheet: the retired curing spec is not used");
  assert.deepEqual(rules.cureStepReasons([step("oven", { temp: 175, time: 60 }, oven), step("hcm", { cabinets }, hcm)], () => ({})), ["Oven อุณหภูมิอบ 175 °C นอกสเปก 160±5", "HCM ตู้ 3 151.5 °C นอกสเปก 146±5"]);
  assert.deepEqual(rules.cureStepReasons([{ method: "oven", temp: 175, time: 60 }, { method: "hcm", temp: 210, time: 150, pressure: 150 }], (method) => (method === "oven" ? oven : { temp: { target: 200, tol: 6 } })),
    ["Oven อุณหภูมิอบ 175 °C นอกสเปก 160±5", "HCM อุณหภูมิอบ 210 °C นอกสเปก 200±6"], "an old two-step lot keeps its old rules");
});

test("values that never hold stay visible when they differ from the sheet", () => {
  const std = { id: "STD-1", rev: 2, spec: { rpm: [28, 30] } };
  assert.deepEqual(rules.standardDiffs({ rpm: 30 }, std), [], "any of the listed RPM values matches");
  assert.deepEqual(rules.standardDiffs({ rpm: 35 }, std), ["รอบเครื่อง 35 RPM ใบกำหนด 28 หรือ 30"]);
  const cabinets = [{ temp: 1, speed: 6 }, { temp: 1, speed: 9.5 }];
  assert.deepEqual(rules.standardDiffs({ cabinets }, { spec: { cabinets: [{ speed: 6 }, { speed: 7 }, { speed: 8 }] } }), ["สายพานตู้ 2 9.5 ใบกำหนด 7"]);
  assert.deepEqual(rules.standardDiffs({ rpm: 35 }, null), []);
  const lot = { params: { route: "oven_hcm", steps: [{ method: "oven", std: { id: "STD-1", rev: 2, spec: {} } }, { method: "hcm", cabinets, std: { id: "STD-9", rev: 3, spec: { cabinets: [{ speed: 5 }] } } }] } };
  assert.deepEqual(rules.standardEntries(lot).map((row) => [row.method, row.std.rev, row.diffs]), [["oven", 2, []], ["hcm", 3, ["สายพานตู้ 1 6 ใบกำหนด 5"]]]);
  assert.deepEqual(rules.standardEntries({ params: { method: "oven", temp: 1, time: 1 } }), [], "an old lot has no sheet");
});

test("curing route: HCM values on the sheet mean Oven then HCM; without a sheet the staff choose", () => {
  const order = { itemCode: ITEM };
  assert.equal(rules.cureRouteFor({ standards: [sheet()] }, order).id, "oven_hcm");
  assert.equal(rules.cureRouteFor({ standards: [sheet({ values: values({ hcm: undefined }) })] }, order).id, "oven");
  assert.equal(rules.cureRouteFor({ standards: [], cureSpecs: [{ id: ITEM, cure: { route: "hcm" } }] }, order), null, "the retired curing spec no longer sets the route");
});

test("gaps: the raw size follows the shape, HCM needs all four cabinets, and a missing tolerance is not a gap", () => {
  const paths = (row) => rules.standardGaps(row).map((gap) => gap.path);
  assert.deepEqual(paths(sheet()), []);
  const bare = (type) => paths(sheet({ itemCode: `RB-DM01-${type}-1000-10-20`, color: "", values: {} }));
  const rest = ["oven.temp", "oven.min"];
  assert.deepEqual(bare("01"), ["color", "extrusion.plate", "extrusion.rpm", "raw.od", ...rest]);
  assert.deepEqual(bare("02"), ["color", "extrusion.plate", "extrusion.rpm", "raw.id", "raw.od", ...rest]);
  assert.deepEqual(bare("03"), ["color", "extrusion.plate", "extrusion.rpm", "raw.th", "raw.w", ...rest]);
  assert.deepEqual(bare("04"), bare("03"));
  assert.deepEqual(bare("05"), ["color", "extrusion.plate", "extrusion.rpm", "raw", ...rest], "a profile needs at least one size");
  assert.deepEqual(paths(sheet({ values: values({ hcm: { cabinets: [{ temp: { target: 1 }, speed: 1 }, { temp: { target: 1 } }, { speed: 1 }, {}] } }) })), ["hcm.2.speed", "hcm.3.temp", "hcm.4.temp", "hcm.4.speed"]);
  assert.deepEqual(paths(sheet({ itemCode: "FG-1" })), ["itemCode"]);
  assert.deepEqual(rules.standardGaps(sheet({ unknownCode: true })), [{ path: "itemCode", text: "ยังไม่มีรหัสนี้ใน BOM" }]);
  assert.deepEqual(rules.standardGaps(sheet({ issues: [{ path: "oven.min", text: "อ่านเวลาไม่ชัด" }] })), [{ path: "oven.min", text: "อ่านเวลาไม่ชัด", issue: true }]);
  assert.deepEqual([sheet(), sheet({ status: "draft" }), sheet({ status: "draft", color: "" }), sheet({ status: "retired" })].map(rules.standardState), ["approved", "ready", "fix", "retired"]);
  assert.deepEqual(rules.standardOpenTols(values(), { ovenMin: null, hcmLow: 4, hcmHigh: null, raw: null }), ["raw.od", "oven.min", "hcm.3.temp", "hcm.4.temp"]);
});

test("sheet form: numbers, ranges and several RPM values are read; blanks disappear and bad input is named by field", () => {
  const { values: read, errors } = rules.standardValues({
    mix: { notes: "ใส่เคมีที่ 80°C\n\n กลับยาง ", stages: [{ stage: 1, mixerTemp: "80", mixMin: "" }, { stage: 2 }] },
    step3: { method: "รีด", temp: "", min: " 5 " },
    extrusion: { screen: "40", water: ["30", "", "35"], plate: "Ø22", rpm: "28 / 30.5" },
    raw: { id: { target: "10-11" }, od: { target: "20", tol: "0" }, th: { target: "", tol: "" } },
    oven: { temp: { target: 160, tol: 5 }, min: { min: 50, max: 60 }, tray: "" },
    hcm: { cabinets: [{ temp: { target: "110" }, speed: "6" }, {}, {}, {}], strands: "3" },
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(plain(read), {
    mix: { notes: ["ใส่เคมีที่ 80°C", "กลับยาง"], stages: [{ stage: 1, mixerTemp: 80 }] }, step3: { method: "รีด", min: "5" },
    extrusion: { screen: "40", plate: "Ø22", water: ["30", "", "35"], rpm: [28, 30.5] }, raw: { id: { min: 10, max: 11 }, od: { target: 20, tol: 0 } },
    oven: { temp: { target: 160, tol: 5 }, min: { min: 50, max: 60 } }, hcm: { cabinets: [{ temp: { target: 110 }, speed: 6 }, {}, {}, {}], strands: "3" },
  });
  assert.deepEqual(plain(rules.standardValues(read).values), plain(read), "what is stored reads back the same");
  assert.deepEqual(plain(rules.standardValues({}).values), {});
  const bad = (raw) => rules.standardValues(raw).errors.map((row) => row.path);
  assert.deepEqual(bad({ oven: { temp: { target: "ร้อน" }, min: { target: "0" } } }), ["oven.temp", "oven.min"]);
  assert.deepEqual(bad({ raw: { od: { target: "20", tol: "-1" }, id: { target: "", tol: "1" }, w: { target: "12-10" } } }), ["raw.id", "raw.od.tol", "raw.w"]);
  assert.deepEqual(bad({ extrusion: { rpm: "1/2/3/4/5", plate: "x".repeat(201) } }), ["extrusion.rpm", "extrusion.plate"]);
  assert.deepEqual(bad({ hcm: { cabinets: [{}, { speed: "-2" }, {}, {}] } }), ["hcm.2.speed"]);
});

test("tolerances are compared apart from the other values, because another right sets them", () => {
  const before = values();
  const after = values({ raw: { id: { target: 10, tol: 0.5 }, od: { target: 20, tol: 1 } } });
  assert.deepEqual(plain(rules.withoutTols(before)), plain(rules.withoutTols(after)));
  assert.deepEqual(rules.standardTolMap(after), { "raw.id": 0.5, "raw.od": 1, "oven.temp": 5 });
});

test("mixing rules of one batch: the sheet first, the recipe for what the sheet leaves out; the recipe is found by order or by compound", () => {
  const recipe = { id: "R-1", revision: 2, status: "approved", stages: [{ stage: 1, mixerTemp: 80, dumpTemp: 110, mixMin: 3 }, { stage: 2, mixerTemp: 90 }] };
  const mix = { stages: [{ stage: 1, mixerTemp: 85, dumpTemp: 110 }, { stage: 2, mixerMax: 91, mixMin: 9, restHours: 0 }] };
  const full = { ...recipe, dumpTol: 4, restHours: 12, stages: [recipe.stages[0], { stage: 2, mixerTemp: 70, dumpTemp: 120, mixMin: 2 }, { stage: 3, mixerTemp: 60, dumpTemp: 90, mixMin: 1 }] };
  assert.deepEqual(rules.standardMixGaps({ mix }), ["ขั้น 1 เวลาผสม", "ขั้น 1 เวลาตาก"], "a sheet with a stage 2 row and no discharge temperature asks for none");
  assert.equal(rules.standardMixGaps({}).length, 8, "nothing on the sheet: the whole recipe is used");
  assert.deepEqual(rules.mixSpec(full), { stages: [
    { stage: 1, mixerTemp: { target: 80 }, dumpTemp: { target: 110, tol: 4 }, mixMin: { target: 3 }, restHours: 0 },
    { stage: 2, mixerTemp: { target: 70 }, dumpTemp: { target: 120, tol: 4 }, mixMin: { target: 2 }, restHours: 0 },
    { stage: 3, mixerTemp: { target: 60 }, dumpTemp: { target: 90, tol: 4 }, mixMin: { target: 1 }, restHours: 12 },
  ] }, "no sheet: the recipe as before, the old single rest after the last step");
  const led = rules.mixSpec(full, sheet({ color: "RD02", values: { mix, step3: { method: "2 ลูกกลิ้ง" } } }));
  assert.deepEqual(led, { stages: [
    { stage: 1, mixerTemp: { target: 85 }, dumpTemp: { target: 110, tol: 4 }, mixMin: { target: 3 }, restHours: 0 },
    { stage: 2, mixerTemp: { max: 91 }, mixMin: { target: 9 }, restHours: 0 },
  ], color: "RD02", step3: true }, "step 3 of the sheet moves to the extrusion form");
  assert.deepEqual(rules.mixHoldReasons(led, [{ stage: 1, dumpTemp: 114, mixerTemp: 500, mixMin: 99 }, { stage: 2, mixerTemp: 91, dumpTemp: 999 }]), [], "on the edge, and values without a limit never hold");
  assert.deepEqual(rules.mixHoldReasons(led, [{ stage: 1, dumpTemp: 114.5 }, { stage: 2, mixerTemp: 91.1 }]), ["Dump temp ขั้น 1 114.5°C นอกช่วง 110±4", "เครื่องผสมขั้น 2 91.1°C เกินที่กำหนด (ไม่เกิน 91)"]);
  assert.equal(rules.mixSpec(full, sheet({ color: "RD02", values: { mix: { noColor: true } } })).color, undefined);
  const data = { recipes: [recipe], orders: [{ itemCode: "RB-DM01-02-RD02-1000-10-20", recipeId: "R-1", createdAt: 5 }] };
  assert.equal(rules.standardRecipe(data, sheet())?.id, "R-1", "any colour of the same rubber uses the same recipe");
  assert.equal(rules.standardRecipe({ ...data, orders: [] }, sheet(), [{ code: "DM01", recipeId: "R-1" }])?.id, "R-1");
  assert.equal(rules.standardRecipe({ ...data, orders: [] }, sheet()), null);
});

test("the new mixing keys of a sheet: checked, kept through the form, and named in the change list", () => {
  const { values } = rules.standardValues({ ...sheet().values, mix: { stages: [{ stage: 1, mixerTemp: "80", restHours: "0" }, { stage: 2, mixerTemp: "", mixerMax: "95", mixMin: "2", restHours: "8" }], noColor: true } });
  assert.deepEqual(values.mix, { stages: [{ stage: 1, mixerTemp: 80, restHours: 0 }, { stage: 2, mixerMax: 95, mixMin: 2, restHours: 8 }], noColor: true });
  const wrong = (stage2) => rules.standardValues({ ...sheet().values, mix: { stages: [{ stage: 2, ...stage2 }] } });
  assert.deepEqual(wrong({ mixerTemp: "96", mixerMax: "95" }).errors, [{ path: "mix.2.mixerTemp", text: "ต้องไม่เกินค่าสูงสุดที่ใบกำหนด" }]);
  for (const restHours of ["1001", "-1", "x"]) assert.deepEqual(wrong({ restHours }).errors.map((row) => row.path), ["mix.2.restHours"], restHours);
  const before = sheet();
  const after = sheet({ values: { ...before.values, mix: values.mix } });
  const round = rules.standardValues(rules.standardPayload(rules.standardForm(after)).values).values;
  assert.deepEqual(round.mix, values.mix);
  assert.ok(rules.standardChanges(before, after).some((row) => row.label === "ไม่ผสมสี" && row.from === "ไม่ใช่" && row.to === "ใช่"));
});

test("codes on order without a sheet: one row per code, the earliest delivery first, and the order's own colour is never used", () => {
  const order = (id, itemCode, dueDate, extra = {}) => ({ id, itemCode, dueDate, status: "released", customer: "ลูกค้าตัวอย่าง ข", color: "ดำ", ...extra });
  const CODED = "RB-DM02-01-RD02-300-0-50";
  const data = {
    standards: [sheet(), sheet({ id: "STD-R", color: "RD02" })],
    orders: [
      order("WO-1", ITEM, 50), // มีใบใช้งานสองสี: ต้องเลือกสี ไม่ใช่ไม่มีใบ
      order("WO-2", "RB-DM01-02-BK01-1000-10-20", 40), // มีใบใช้งาน
      order("WO-3", CODED, 30), order("WO-4", ` ${CODED.toLowerCase()} `, 20, { status: "planned" }),
      order("WO-5", "RB-DM03-01-300-0-50", 25, { color: "แดง" }),
      order("WO-6", "FG-100", 10, { status: "on_hold" }),
      order("WO-7", "RB-DM04-01-300-0-50", 5, { status: "completed" }), order("WO-8", "RB-DM05-01-300-0-50", 5, { status: "cancelled" }),
      order("WO-9", "RB-DM06-01-300-0-50", null), order("WO-0", "", 1),
    ],
  };
  assert.equal(rules.standardFor(data, data.orders[0]).needColor, true);
  const rows = rules.standardMissing(data);
  assert.deepEqual(rows.map((row) => [row.code, row.color, row.valid, row.dueDate, row.orders.map((item) => item.id), row.drafts.length, row.needsNew]), [
    ["FG-100", "", false, 10, ["WO-6"], 0, true],
    [CODED, "RD02", true, 20, ["WO-4", "WO-3"], 0, true],
    ["RB-DM03-01-300-0-50", "", true, 25, ["WO-5"], 0, true],
    ["RB-DM06-01-300-0-50", "", true, Infinity, ["WO-9"], 0, true],
  ]);
  assert.equal(rows[1].itemCode, "RB-DM02-01-300-0-50", "the sheet's own code has no colour in it");
  assert.deepEqual(rules.standardMissing({}), [], "an older database sends no sheets");
});

test("codes on order without a sheet: a draft that would be used is named, and another customer's draft or colour is not", () => {
  const order = (id, customer, extra = {}) => ({ id, itemCode: "RB-DM01-02-BK01-1000-10-20", customer, status: "released", dueDate: 1, ...extra });
  const draft = (id, extra = {}) => sheet({ id, status: "draft", ...extra });
  const rows = (standards, orders) => rules.standardMissing({ standards, orders }).map((row) => [row.drafts.map((item) => item.id), row.needsNew]);
  assert.deepEqual(rows([draft("D-1")], [order("WO-1", "ก"), order("WO-2", "ข")]), [[["D-1"], false]], "one general draft serves both orders");
  assert.deepEqual(rows([draft("D-1", { customer: "ก" })], [order("WO-1", "ก"), order("WO-2", "ข")]), [[["D-1"], true]], "the other customer still needs a sheet");
  assert.deepEqual(rows([draft("D-1", { customer: "ค" }), draft("D-2", { color: "RD02" }), draft("D-3", { status: "retired" })], [order("WO-1", "ก")]), [[[], true]]);
  assert.deepEqual(rows([sheet({ customer: "ก" })], [order("WO-1", "ก"), order("WO-2", "ข")]), [[[], true]], "an approved sheet of one customer does not cover the others");
});

test("what is wrong with a draft falls in three causes, and a sheet can have more than one", () => {
  const causes = (extra) => rules.standardGaps(sheet({ status: "draft", ...extra })).map(rules.gapCause);
  assert.deepEqual(causes({}), []);
  assert.deepEqual(causes({ unknownCode: true }), ["code"]);
  assert.deepEqual(causes({ itemCode: "FG-100" }).slice(0, 1), ["code"]);
  assert.deepEqual(causes({ color: "" }), ["value"]);
  assert.deepEqual(causes({ unknownCode: true, values: values({ oven: { temp: { target: 160 } } }), issues: [{ path: "itemCode", text: "อ่านรหัสได้สองแบบ" }] }), ["code", "value", "note"], "a problem noted at import is a note, whatever field it is about");
  assert.deepEqual(rules.STD_CAUSES.map((cause) => cause.id), ["code", "value", "note"]);
});
