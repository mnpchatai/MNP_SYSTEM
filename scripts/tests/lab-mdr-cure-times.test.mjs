import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createMockSupabase } from "../pilot-harness-mock.mjs";
import { CURE_EXPECTED, CURE_ROWS, CURE_VECTORS, cureCurve } from "./mdr-cure-fixture.mjs";

// คอลัมน์ "เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง" ของรายการสูตร MDR: กติกาเดียวกันสามที่
// (model.plateauOf / cureTimes ของหน้าเว็บ · ตัวจำลองของ harness · SQL ใน lab_mdr_cure_times.test.sql บนชุดข้อมูลเดียวกัน)
// และการแสดงผล: หนึ่งแถว = เงื่อนไขที่ทดสอบล่าสุด ไม่รวมเงื่อนไข · การโหลดของหน้า (ฐานข้อมูลที่ยังไม่มีฟังก์ชัน = ไม่มีสามคอลัมน์)
const require = createRequire(import.meta.url);
require("../../modules/lab-range.js");
const model = require("../../modules/lab-mdr-model.js");
globalThis.MNP_LAB_MDR = model;
globalThis.MNP_LAB_SECTIONS = require("../../modules/lab-sections.js");
const views = require("../../modules/lab-mdr-views.js");

const text = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

test("plateauOf: first second at 99% of the rise after the lowest point; flat only when 5 minutes of test remain", () => {
  for (const [kind, points, top, expected] of CURE_VECTORS) {
    assert.deepEqual(model.plateauOf(cureCurve(kind, points, top)), expected, `${kind} ${points} ${top}`);
  }
  assert.equal(model.plateauOf(null), null);
  assert.equal(model.plateauOf([]), null);
  assert.equal(model.plateauOf([null, "x", NaN, Infinity]), null, "no usable point");
  // จุดที่อ่านไม่ได้ถูกข้าม ตำแหน่ง (วินาที) ของจุดอื่นไม่เลื่อน
  const holes = cureCurve("plateau", 1801, 400);
  holes[416] = null;
  holes[100] = NaN;
  assert.deepEqual(model.plateauOf(holes), { second: 417, flat: true });
  assert.equal(model.PLATEAU_PERCENT, 99);
  assert.equal(model.PLATEAU_HOLD_S, 300);
});

test("cureTimes: one row per formula × condition, no-swell and missing values left out, the latest condition first", () => {
  for (const part of ["F1", "F2"]) {
    assert.deepEqual(model.cureTimes(CURE_ROWS.filter((row) => row.part === part), part), CURE_EXPECTED[part], part);
  }
  // numeric ของ Postgres อาจมาเป็นข้อความ
  const asText = CURE_ROWS.filter((row) => row.part === "F2").map((row) => ({ ...row, ml: String(row.ml), mh: String(row.mh), t90_s: row.t90_s === null ? null : String(row.t90_s), set_minutes: String(row.set_minutes), temperature_c: "155.0" }));
  assert.deepEqual(model.cureTimes(asText, "F2"), CURE_EXPECTED.F2);
  // กติกายางไม่พองตัวใช้กับ F2 เท่านั้น
  assert.equal(model.cureTimes(CURE_ROWS.filter((row) => row.part === "F2"), "F1")[0].no_swell, 0);
  assert.deepEqual(model.cureTimes(null, "F1"), []);
});

test("the harness mock of app_lab_mdr_cure_times answers like the SQL test expects and refuses an unknown part", async () => {
  const saved = globalThis.MNP_HARNESS_MDR_SEED;
  try {
    globalThis.MNP_HARNESS_MDR_SEED = CURE_ROWS;
    const { client } = createMockSupabase({ now: () => Date.UTC(2026, 11, 4), warn() {} });
    for (const part of ["F1", "F2"]) {
      const { data, error } = await client.rpc("app_lab_mdr_cure_times", { p_part: part });
      assert.equal(error, null);
      assert.deepEqual(data, CURE_EXPECTED[part]);
    }
    const bad = await client.rpc("app_lab_mdr_cure_times", { p_part: "F3" });
    assert.match(String(bad.error?.message ?? bad.error?.code), /LAB_MDR_INVALID_PART/);
  } finally {
    globalThis.MNP_HARNESS_MDR_SEED = saved;
  }
});

test("the ?mdrcure=1 demo set shows every case of the list: several conditions, still rising, no curve, no swell", async () => {
  const saved = globalThis.MNP_HARNESS_MDR_SEED;
  try {
    globalThis.MNP_HARNESS_MDR_SEED = [];
    const { client } = createMockSupabase({ mdrCureDemo: true, warn() {} });
    const f1 = views.cureFromSummary((await client.rpc("app_lab_mdr_cure_times", { p_part: "F1" })).data);
    const f2 = views.cureFromSummary((await client.rpc("app_lab_mdr_cure_times", { p_part: "F2" })).data);
    assert.deepEqual(f1.get("CURE-MULTI").map((row) => row.set_minutes), [30, 20, 40], "latest condition first, older ones after");
    assert.ok(f1.get("CURE-PLATEAU")[0].plateau_n === 6 && f1.get("CURE-REVERT")[0].plateau_n === 3 && f1.get("CURE-SPIKE")[0].plateau_n === 3);
    assert.ok(f1.get("CURE-SPIKE")[0].plateau_max < 600, "the spike at second 0 is not the peak");
    assert.deepEqual([f1.get("CURE-CREEP")[0].plateau_n, f1.get("CURE-CREEP")[0].not_flat], [0, 3]);
    assert.deepEqual([f1.get("CURE-MIXED")[0].plateau_n, f1.get("CURE-MIXED")[0].not_flat], [2, 1]);
    assert.equal(f1.has("CURE-NOCURVE"), false, "F1 always has a curve");
    assert.deepEqual([f2.get("CURE-NOCURVE")[0].no_curve, f2.get("CURE-NOCURVE")[0].t90_n], [3, 3]);
    assert.deepEqual([f2.get("CURE-NOSWELL")[0].no_swell, f2.get("CURE-NOSWELL")[0].t90_n], [3, 0]);
    assert.deepEqual([f2.get("CURE-PARTIAL")[0].no_swell, f2.get("CURE-PARTIAL")[0].t90_n, f2.get("CURE-PARTIAL")[0].plateau_n], [1, 2, 2]);
  } finally {
    globalThis.MNP_HARNESS_MDR_SEED = saved;
  }
});

test("cureFromSummary: rows grouped per formula in display order, malformed rows skipped, not an array → null", () => {
  const good = CURE_EXPECTED.F1;
  const map = views.cureFromSummary([...good].reverse().concat([null, { formula: "X" }, { ...good[0], formula: "BAD1", tests: 0 }, { ...good[0], formula: "BAD2", last_date: "10/11/2026" }, { ...good[0], formula: "BAD3", t90_avg: null }, { ...good[0], formula: "BAD4", not_flat: -1 }]));
  assert.deepEqual([...map.keys()], ["CURE1", "CURE2", "CURE3", "CURE4", "CURE5"]);
  assert.deepEqual(map.get("CURE1").map((row) => [row.set_minutes, row.temperature_c]), [[30, 155], [30, 165], [20, 155]]);
  assert.equal(views.cureFromSummary({ rows: [] }), null);
  assert.equal(views.cureFromSummary(null), null);
  assert.deepEqual(views.cureResult(map, "CURE2"), { rows: map.get("CURE2") });
  assert.deepEqual(views.cureResult(map, "NEW"), { failed: true });
  assert.deepEqual(views.cureResult(null, "CURE1"), { failed: true });
});

test("cureCell: the shown condition only; counts appear only when they differ; every dash and badge is a button with the reason", () => {
  const map = views.cureFromSummary([...CURE_EXPECTED.F1, ...CURE_EXPECTED.F2]);
  const cell = (kind, formula, tests) => views.cureCell(kind, views.cureResult(map, formula), { formula, tests });
  // CURE1: 5 ครั้งทั้งสูตร แสดงเงื่อนไข 30 นาที 155 °C (3 ครั้ง) + ปุ่มของอีก 2 เงื่อนไข
  assert.equal(text(cell("cond", "CURE1", 5)), "30 นาที · 155 °C3 ครั้ง+2 เงื่อนไขอื่น แตะเพื่อดู");
  assert.match(cell("cond", "CURE1", 5), /class="lab-mdr-cure-more" data-cure-why aria-expanded="false"/);
  assert.equal(text(cell("t90", "CURE1", 5)), "3:26 / 3:312 ครั้ง", "t90 of 2 of the 3 runs");
  assert.equal(text(cell("plateau", "CURE1", 5)), "7:29 / 10:14", "never mixed with the 20-minute runs");
  // CURE2: เงื่อนไขเดียว ไม่ซ้ำจำนวนครั้งของแถว · ยังไม่นิ่ง 2 ครั้งเป็นปุ่ม
  assert.equal(text(cell("cond", "CURE2", 3)), "30 นาที · 155 °C");
  assert.equal(text(cell("t90", "CURE2", 3)), "15:03 / 20:10");
  assert.equal(text(cell("plateau", "CURE2", 3)), "6:56 / 6:56ยังไม่นิ่ง 2 ยังไม่นิ่งภายในเวลาทดสอบ 2 ครั้ง แตะเพื่อดู");
  assert.match(cell("plateau", "CURE2", 3), /<button type="button" class="lab-mdr-cure-rising" data-cure-why/);
  // CURE5: ยังไม่นิ่งทุกครั้ง = ไม่มีตัวเลข · CURE3: ไม่มีไฟล์กราฟ = "–" พร้อมเหตุผล · CURE4: ไม่มีทั้งสองค่า
  assert.equal(text(cell("plateau", "CURE5", 1)).startsWith("ยังไม่นิ่ง "), true);
  assert.doesNotMatch(cell("plateau", "CURE5", 1), /lab-mdr-cure-value/);
  assert.match(cell("plateau", "CURE3", 2), /class="lab-mdr-oor-na" data-cure-why[^>]*title="[^"]*ยังไม่มีไฟล์กราฟ 2 ครั้ง/);
  assert.match(cell("t90", "CURE4", 1), /data-cure-why[^>]*title="[^"]*ไม่มีค่า t90[^"]*แรงบิดไม่ขึ้น/);
  // F2: ยางไม่พองตัวไม่นับ จำนวนครั้งที่ใช้คิดต่างจากของเงื่อนไข จึงบอก
  assert.equal(text(cell("t90", "CUREB1", 4)), "10:20 / 10:402 ครั้ง");
  assert.equal(text(cell("plateau", "CUREB1", 4)), "6:56 / 6:561 ครั้ง");
  assert.match(views.cureLines(views.cureResult(map, "CUREB1"))[0], /ยางไม่พองตัว 2 ครั้ง \(ไม่นับ\) · ยังไม่มีไฟล์กราฟ 1 ครั้ง$/);
  // กำลังอ่าน และอ่านไม่สำเร็จ
  assert.match(views.cureCell("t90", undefined, { tests: 1 }), /lab-mdr-cure-wait/);
  assert.match(views.cureCell("plateau", { failed: true }, { tests: 1 }), /data-cure-why[^>]*title="อ่านค่า t90 และนาทีที่กราฟนิ่งไม่สำเร็จ"/);
});

test("cureDetailRow lists every condition of the formula, the shown one first", () => {
  const map = views.cureFromSummary(CURE_EXPECTED.F1);
  const html = views.cureDetailRow("CURE1", views.cureResult(map, "CURE1"), 9);
  assert.match(html, /^<tr class="lab-mdr-oor-whyrow"><td colspan="9" id="mdr-oor-why" role="status"><div class="lab-mdr-cure-detail">CURE1: <ul/);
  assert.deepEqual([...html.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1].split(" · ").slice(0, 3).join(" · ")),
    ["30 นาที · 155 °C · 3 ครั้ง", "30 นาที · 165 °C · 1 ครั้ง", "20 นาที · 155 °C · 1 ครั้ง"]);
  assert.match(views.cureDetailRow("<b>", { failed: true }), /&lt;b&gt;: อ่านค่า t90 และนาทีที่กราฟนิ่งไม่สำเร็จ/);
});

test("sortByCure: longest first, still rising above every number (every run rising first), waiting then dashes last, ties keep the list order", () => {
  const map = views.cureFromSummary(CURE_EXPECTED.F1);
  const results = new Map(["CURE1", "CURE2", "CURE3", "CURE4", "CURE5"].map((formula) => [formula, views.cureResult(map, formula)]));
  results.set("WAIT", undefined);
  const names = ["CURE1", "CURE2", "CURE3", "CURE4", "CURE5", "WAIT"];
  assert.deepEqual(views.sortByCure(names, results, "t90"), ["CURE2", "CURE1", "CURE3", "CURE5", "WAIT", "CURE4"]);
  assert.deepEqual(views.sortByCure(names, results, "plateau"), ["CURE5", "CURE2", "CURE1", "WAIT", "CURE3", "CURE4"]);
});

test("overview: three columns after the latest test date, sortable, and absent when the database has no RPC", () => {
  const formulas = [{ formula: "CURE1", tests: 5, days: 3, last_date: "2026-11-10" }, { formula: "CURE2", tests: 3, days: 1, last_date: "2026-11-10" }];
  const map = views.cureFromSummary(CURE_EXPECTED.F1);
  const cure = new Map(formulas.map((item) => [item.formula, views.cureResult(map, item.formula)]));
  const html = views.overview("F1", formulas, { cure, cureSorted: "plateau" });
  const heads = [...html.matchAll(/<th scope="col"[^>]*>([\s\S]*?)<\/th>/g)].map((match) => text(match[1]).replace(/ กดเพื่อ.*$/, "").replace(/[↓↕]$/, ""));
  assert.deepEqual(heads, ["สูตร (Formula)", "จำนวนครั้ง", "จำนวนวัน", "ทดสอบล่าสุด", "เงื่อนไขทดสอบ", "t90 เฉลี่ย / สูงสุด", "นาทีที่กราฟนิ่ง เฉลี่ย / สูงสุด", "นอกช่วงอ้างอิง (30 วัน)"]);
  assert.deepEqual([...html.matchAll(/<tr data-formula="([^"]+)"/g)].map((match) => match[1]), ["CURE2", "CURE1"], "sorted by the plateau column");
  assert.match(html, /aria-sort="descending"><button type="button" class="lab-mdr-sort" id="mdr-plateau-sort"/);
  assert.doesNotMatch(html, /aria-sort="descending"><button type="button" class="lab-mdr-sort" id="mdr-(oor|t90)-sort"/);
  assert.equal([...html.matchAll(/data-cure-cell="(cond|t90|plateau)" data-cure-formula="CURE1"/g)].length, 3);
  assert.match(views.PLATEAU_TITLE, /99%.*5 นาทีสุดท้าย/);
  const waiting = views.overview("F1", formulas, { cure: new Map() });
  assert.equal([...waiting.matchAll(/lab-mdr-cure-wait/g)].length, 6);
  const none = views.overview("F1", formulas, {});
  assert.doesNotMatch(none, /lab-mdr-cure|mdr-t90-sort|mdr-plateau-sort/);
});

/* ---------- การโหลดของหน้า (lab-mdr-page.js ในกล่อง vm) ---------- */

function setup(respond) {
  const calls = [];
  const elements = new Map();
  let cells = [];
  const element = (selector) => {
    if (!elements.has(selector)) {
      const node = {
        value: "", textContent: "", hidden: false, disabled: false, clientWidth: 600, listeners: {}, _html: "",
        addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute() {}, getAttribute() { return ""; }, removeAttribute() {}, classList: { toggle() {} },
        querySelector: (inner) => element(inner), querySelectorAll: () => [], contains: () => false, focus() {}, click() {},
      };
      Object.defineProperty(node, "innerHTML", {
        get() { return this._html; },
        set(html) {
          this._html = html;
          if (selector !== "#mdr-body") return;
          cells = [...html.matchAll(/data-cure-cell="([^"]+)" data-cure-formula="([^"]+)">([\s\S]*?)<\/td>/g)]
            .map((match) => ({ dataset: { cureCell: match[1], cureFormula: match[2] }, innerHTML: match[3], removed: false, remove() { this.removed = true; } }));
        },
      });
      elements.set(selector, node);
    }
    return elements.get(selector);
  };
  const querySelectorAll = (selector) => (selector === "[data-cure-cell]" || selector === ".lab-mdr-cure-col" ? cells.filter((cell) => !cell.removed) : []);
  const window = { addEventListener() {}, setInterval: () => 1, clearInterval() {}, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {} };
  class ResizeObserver { observe() {} disconnect() {} }
  const context = vm.createContext({ window, ResizeObserver, console, URLSearchParams, Map, Set, Date, Intl, Blob, TextDecoder, TextEncoder,
    location: { hash: "#/lab" }, history: { replaceState() {} }, friendlyError: (error) => String(error?.message ?? error), closePopup() {}, confirmDialog: async () => true,
    document: { hidden: false, addEventListener() {}, removeEventListener() {}, querySelector: element, querySelectorAll },
    state: { employee: { id: "admin", labAccess: true } }, app: { innerHTML: "" },
    sb: { auth: { onAuthStateChange() {} }, rpc: async (name, args) => { calls.push({ name, args: JSON.parse(JSON.stringify(args)) }); return respond(name, args); } },
    shell: (html) => html, bindShell() {}, loadingShell() {}, renderNotFound() {}, zoomIntoContent() {},
  });
  for (const file of ["lab-range.js", "lab-mooney-model.js", "lab-mooney-chart.js", "lab-sections.js", "lab-mooney-views.js", "bom-xlsx.js", "lab-mdr-model.js", "lab-mdr-views.js", "lab-mdr-page.js", "module-lab.js"]) {
    vm.runInContext(readFileSync(new URL(`../../modules/${file}`, import.meta.url), "utf8"), context);
  }
  const shown = () => Object.fromEntries(cells.filter((cell) => !cell.removed).map((cell) => [`${cell.dataset.cureFormula} ${cell.dataset.cureCell}`, cell.innerHTML.includes("lab-mdr-cure-wait") ? "wait" : text(cell.innerHTML)]));
  return { calls, shown, body: () => element("#mdr-body").innerHTML, open: (params) => window.MNP_REQUEST_MODULES.MNP_LAB.pages.lab(new URLSearchParams(params)) };
}
const until = async (check) => { for (let index = 0; index < 400; index += 1) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 5)); } assert.fail("timed out waiting for the page"); };
function formulasOf(part) {
  const by = new Map();
  for (const row of CURE_ROWS.filter((item) => item.part === part)) by.set(row.formula, [...(by.get(row.formula) ?? []), row]);
  return [...by].map(([formula, items]) => {
    const dates = items.map((item) => item.test_date).sort();
    return { formula, tests: items.length, days: new Set(dates).size, first_date: dates[0], last_date: dates.at(-1) };
  });
}
const missing = (name) => ({ data: null, error: { code: "PGRST202", message: `Could not find the function public.${name}` } });
const router = (cure) => async (name, args) => {
  if (name === "app_lab_mdr_cure_times") return cure(args);
  if (name === "app_lab_mdr_feed") return { data: { formulas: formulasOf(args.p_part), tests: [], curve_date: null, curves: [] }, error: null };
  return missing(name);
};
const cureCalls = (app) => app.calls.filter((call) => call.name === "app_lab_mdr_cure_times");
const settled = (app) => () => !Object.values(app.shown()).includes("wait") && cureCalls(app).length > 0;

test("list page: one app_lab_mdr_cure_times call per paint fills the three cells of every formula", async () => {
  const app = setup(router((args) => ({ data: CURE_EXPECTED[args.p_part], error: null })));
  await app.open("module=mdr&part=F1");
  await until(() => Object.keys(app.shown()).length > 0 && settled(app)());
  assert.deepEqual(cureCalls(app).map((call) => call.args), [{ p_part: "F1" }]);
  const shown = app.shown();
  assert.equal(Object.keys(shown).length, 15);
  assert.equal(shown["CURE1 cond"], "30 นาที · 155 °C3 ครั้ง+2 เงื่อนไขอื่น แตะเพื่อดู");
  assert.equal(shown["CURE1 plateau"], "7:29 / 10:14");
  assert.equal(shown["CURE3 t90"], "1:50 / 2:00");
  await app.open("module=mdr&part=F2");
  await until(() => "CUREB1 t90" in app.shown() && settled(app)());
  assert.equal(app.shown()["CUREB1 t90"], "10:20 / 10:402 ครั้ง");
  assert.equal(cureCalls(app).length, 2, "read again on every paint (no cache)");
});

test("database without the RPC (PGRST202): the three columns go away and the page does not ask again", async () => {
  const app = setup(router(() => missing("app_lab_mdr_cure_times(p_part)")));
  await app.open("module=mdr&part=F1");
  await until(() => cureCalls(app).length === 1 && Object.keys(app.shown()).length === 0);
  await app.open("module=mdr&part=F2");
  await until(() => /CUREB1/.test(app.body()));
  assert.doesNotMatch(app.body(), /lab-mdr-cure-col|mdr-t90-sort/, "painted without the columns");
  assert.equal(cureCalls(app).length, 1, "the missing RPC is remembered");
});

test("another error, an unreadable answer or a formula the answer does not list: a dash with the reason, asked again next time", async () => {
  let mode = "error";
  const app = setup(router((args) => (mode === "error" ? { data: null, error: { message: "timeout" } } : mode === "shape" ? { data: { formulas: [] }, error: null }
    : { data: CURE_EXPECTED[args.p_part].filter((row) => row.formula !== "CURE3"), error: null })));
  for (const next of ["shape", "partial"]) {
    await app.open("module=mdr&part=F1");
    await until(() => Object.keys(app.shown()).length > 0 && settled(app)());
    assert.ok(Object.values(app.shown()).every((value) => value === "– อ่านค่า t90 และนาทีที่กราฟนิ่งไม่สำเร็จ"), mode);
    mode = next;
  }
  await app.open("module=mdr&part=F1");
  await until(() => app.shown()["CURE1 plateau"] === "7:29 / 10:14");
  assert.equal(app.shown()["CURE3 t90"], "– อ่านค่า t90 และนาทีที่กราฟนิ่งไม่สำเร็จ");
  assert.equal(cureCalls(app).length, 3);
});
