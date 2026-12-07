import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createMockSupabase } from "../pilot-harness-mock.mjs";
import { OOR_EXPECTED, OOR_REFERENCES, OOR_ROWS } from "./mdr-out-of-range-fixture.mjs";

// คอลัมน์ "นอกช่วงอ้างอิง (30 วัน)" ของรายการสูตร MDR: กติกาเดียวกันสามที่ (หน้าเว็บ / ตัวจำลอง / SQL ใน lab_mdr_out_of_range.test.sql)
// และการโหลดของหน้า: อ่าน app_lab_mdr_out_of_range ครั้งเดียว · ฐานข้อมูลที่ยังไม่มีฟังก์ชัน = อ่านฟีดทีละสูตรแบบเดิม
const require = createRequire(import.meta.url);
require("../../modules/lab-range.js");
const model = require("../../modules/lab-mdr-model.js");
globalThis.MNP_LAB_MDR = model;
globalThis.MNP_LAB_SECTIONS = require("../../modules/lab-sections.js");
const views = require("../../modules/lab-mdr-views.js");

const rowsOf = (part, formula) => OOR_ROWS.filter((row) => row.part === part && (!formula || row.formula === formula));
// ช่วงที่ตั้งไว้ที่ใช้อยู่ (คำตอบ active ของ app_lab_mdr_reference)
const activeRefs = (part, formula) => OOR_REFERENCES.filter((ref) => ref.active && ref.part === part && (!formula || ref.formula === formula)).map((ref, index) => ({ id: index + 1, ...ref }));
const pageCount = (part, formula) => {
  const runs = views.outOfRangeRuns(model.groupByDate(model.applyDisplayRules(model.normalizeTests(rowsOf(part, formula), formula), part)), activeRefs(part, formula));
  return runs ? runs.count : null;
};
function formulasOf(part) {
  const by = new Map();
  for (const row of rowsOf(part)) {
    if (!by.has(row.formula)) by.set(row.formula, []);
    by.get(row.formula).push(row);
  }
  return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([formula, items]) => {
    const dates = items.map((item) => item.test_date).sort();
    return { formula, tests: items.length, days: new Set(dates).size, first_date: dates[0], last_date: dates.at(-1) };
  });
}

test("the page rule (views.outOfRangeRuns) gives the counts the SQL test expects on the shared fixture", () => {
  for (const [part, expected] of Object.entries(OOR_EXPECTED)) {
    for (const [formula, count] of Object.entries(expected)) assert.equal(pageCount(part, formula), count, `${part} ${formula}`);
  }
});

test("the harness mock of app_lab_mdr_out_of_range gives the same counts, every formula once and sorted", async () => {
  const saved = globalThis.MNP_HARNESS_MDR_SEED;
  const savedRefs = globalThis.MNP_HARNESS_MDR_REFERENCES;
  try {
    globalThis.MNP_HARNESS_MDR_SEED = OOR_ROWS;
    globalThis.MNP_HARNESS_MDR_REFERENCES = OOR_REFERENCES;
    const { client } = createMockSupabase({ now: () => Date.UTC(2026, 11, 4), warn() {} });
    for (const [part, expected] of Object.entries(OOR_EXPECTED)) {
      const { data, error } = await client.rpc("app_lab_mdr_out_of_range", { p_part: part });
      assert.equal(error, null);
      assert.deepEqual(data, Object.entries(expected).map(([formula, count]) => ({ formula, count })));
    }
    const bad = await client.rpc("app_lab_mdr_out_of_range", { p_part: "F3" });
    assert.match(String(bad.error?.message ?? bad.error?.code), /LAB_MDR_INVALID_PART/);
  } finally {
    globalThis.MNP_HARNESS_MDR_SEED = saved;
    globalThis.MNP_HARNESS_MDR_REFERENCES = savedRefs;
  }
});

test("harness mock of app_lab_mdr_reference / _set: set, read, history, back to automatic, and the rule checks", async () => {
  const saved = globalThis.MNP_HARNESS_MDR_SEED;
  try {
    globalThis.MNP_HARNESS_MDR_SEED = OOR_ROWS;
    const { client } = createMockSupabase({ now: () => Date.UTC(2026, 11, 4), warn() {} });
    const rpc = (name, args) => client.rpc(name, args);
    const set = (fields) => rpc("app_lab_mdr_reference_set", { p_part: "F1", p_formula: "OORA10", p_set_minutes: 5, p_temperature_c: 155, p_from: "2026-11-12", p_to: "2026-11-21", p_note: "เปลี่ยนสูตร", ...fields });
    assert.deepEqual((await rpc("app_lab_mdr_reference", { p_part: "F1", p_formula: "OORA10" })).data, { active: [], history: [] });
    assert.equal((await rpc("app_lab_mdr_out_of_range", { p_part: "F1" })).data.find((row) => row.formula === "OORA10").count, 12, "automatic before any setting");
    assert.equal((await set({ p_note: " ab " })).error.message, "LAB_MDR_REF_INVALID_NOTE");
    assert.equal((await set({ p_from: "2026-11-12", p_to: "2026-11-12" })).error.message, "LAB_MDR_REF_TOO_FEW", "one test day is not enough");
    assert.equal((await set({ p_from: "2026-11-21", p_to: "2026-11-12" })).error.message, "LAB_MDR_REF_INVALID_RANGE");
    assert.equal((await set({ p_from: null })).error.message, "LAB_MDR_REF_INVALID_RANGE");
    assert.equal((await set({ p_temperature_c: 170 })).error.message, "LAB_MDR_REF_NO_TESTS");
    assert.equal((await set({ p_from: null, p_to: null })).error.message, "LAB_MDR_REF_NOT_ACTIVE");
    assert.equal((await set({})).error, null);
    const read = (await rpc("app_lab_mdr_reference", { p_part: "F1", p_formula: "OORA10" })).data;
    assert.equal(read.active.length, 1);
    assert.deepEqual([read.active[0].ref_from, read.active[0].ref_to, read.active[0].note, read.active[0].active], ["2026-11-12", "2026-11-21", "เปลี่ยนสูตร", true]);
    assert.equal((await rpc("app_lab_mdr_out_of_range", { p_part: "F1" })).data.find((row) => row.formula === "OORA10").count, 10, "the setting drives the count");
    assert.deepEqual((await rpc("app_lab_mdr_reference", { p_part: "F1", p_formula: null })).data.history, [], "the whole part has no history");
    assert.equal((await set({ p_from: null, p_to: null, p_note: "กลับไปใช้อัตโนมัติ" })).error, null);
    const after = (await rpc("app_lab_mdr_reference", { p_part: "F1", p_formula: "OORA10" })).data;
    assert.deepEqual(after.active, []);
    assert.equal(after.history[0].end_note, "กลับไปใช้อัตโนมัติ");
    assert.equal((await rpc("app_lab_mdr_out_of_range", { p_part: "F1" })).data.find((row) => row.formula === "OORA10").count, 12);
  } finally {
    globalThis.MNP_HARNESS_MDR_SEED = saved;
  }
});

test("outOfRangeFromSummary: count → { count }, null → { none }, other shapes skipped, not an array → null", () => {
  const map = views.outOfRangeFromSummary([{ formula: "A", count: 2 }, { formula: "B", count: 0 }, { formula: "C", count: null }, { formula: "D", count: "3" }, { formula: "E", count: -1 }, { formula: "", count: 1 }, null]);
  assert.deepEqual([...map], [["A", { count: 2 }], ["B", { count: 0 }], ["C", { none: true }]]);
  assert.equal(views.outOfRangeFromSummary({ formulas: [] }), null);
  assert.equal(views.outOfRangeFromSummary(null), null);
});

/* ---------- การโหลดของหน้า (lab-mdr-page.js ในกล่อง vm) ---------- */

function setup(respond) {
  const calls = [];
  const elements = new Map();
  const cells = new Map();
  const element = (selector) => {
    if (!elements.has(selector)) {
      const node = {
        value: "", textContent: "", hidden: false, disabled: false, clientWidth: 600, listeners: {}, _html: "",
        addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute() {}, getAttribute() { return ""; }, removeAttribute() {}, classList: { toggle() {} },
        querySelector: (inner) => element(inner), querySelectorAll: () => [], contains: () => false, focus() {}, click() {},
      };
      // เนื้อหาใหม่ของ #mdr-body = ช่อง "นอกช่วง" ชุดใหม่
      Object.defineProperty(node, "innerHTML", {
        get() { return this._html; },
        set(html) {
          this._html = html;
          if (selector !== "#mdr-body") return;
          cells.clear();
          for (const match of html.matchAll(/data-oor="([^"]+)">([\s\S]*?)<\/td>/g)) cells.set(match[1], { dataset: { oor: match[1] }, innerHTML: match[2] });
        },
      });
      elements.set(selector, node);
    }
    return elements.get(selector);
  };
  const querySelectorAll = (selector) => {
    if (selector === "[data-oor]") return [...cells.values()];
    if (selector === ".lab-mdr-oor-wait") {
      return [...cells.values()].filter((cell) => cell.innerHTML.includes("lab-mdr-oor-wait")).map((cell) => ({ set outerHTML(html) { cell.innerHTML = html; } }));
    }
    return [];
  };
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
  const shown = () => Object.fromEntries([...cells].map(([formula, cell]) => [formula, cell.innerHTML.includes("lab-mdr-oor-wait") ? "wait" : cell.innerHTML.includes("lab-mdr-oor-na") ? (/ไม่สำเร็จ/.test(cell.innerHTML) ? "failed" : "none") : Number(cell.innerHTML.replace(/<[^>]+>/g, ""))]));
  return { calls, shown, open: (params) => window.MNP_REQUEST_MODULES.MNP_LAB.pages.lab(new URLSearchParams(params)) };
}
const until = async (check) => { for (let index = 0; index < 400; index += 1) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 5)); } assert.fail("timed out waiting for the page"); };
const feed = (part, formula) => ({ formulas: formulasOf(part), tests: formula ? rowsOf(part, formula) : [], curve_date: null, curves: [] });
const summaryOf = (part, skip = []) => Object.entries(OOR_EXPECTED[part]).filter(([formula]) => !skip.includes(formula)).map(([formula, count]) => ({ formula, count }));
const expectedShown = (part) => Object.fromEntries(Object.entries(OOR_EXPECTED[part]).map(([formula, count]) => [formula, count === null ? "none" : count]));
const knownRefs = (args) => ({ data: { active: activeRefs(args.p_part, args.p_formula), history: [] }, error: null });
const router = (summary, references = knownRefs) => async (name, args) => {
  if (name === "app_lab_mdr_out_of_range") return summary(args);
  if (name === "app_lab_mdr_reference") return references(args);
  return { data: feed(args.p_part, args.p_formula), error: null };
};
const named = (app, name) => app.calls.filter((call) => call.name === name);
const formulaFeeds = (app) => named(app, "app_lab_mdr_feed").filter((call) => call.args.p_formula);
const settled = (app) => () => Object.keys(app.shown()).length > 0 && !Object.values(app.shown()).includes("wait");

test("list page: one app_lab_mdr_out_of_range call fills every cell, no per-formula feed; opening the list again uses the cache", async () => {
  const app = setup(router((args) => ({ data: summaryOf(args.p_part), error: null })));
  await app.open("module=mdr&part=F1");
  await until(settled(app));
  assert.deepEqual(named(app, "app_lab_mdr_out_of_range").map((call) => call.args), [{ p_part: "F1" }]);
  assert.equal(formulaFeeds(app).length, 0, "no per-formula feed reads");
  assert.deepEqual(app.shown(), expectedShown("F1"));
  await app.open("module=mdr&part=F1");
  await until(settled(app));
  assert.equal(named(app, "app_lab_mdr_out_of_range").length, 1, "the cached results are reused");
  assert.deepEqual(app.shown(), expectedShown("F1"));
});

test("database without the RPC (PGRST202): falls back to the per-formula feed with the same counts and does not ask again", async () => {
  const app = setup(router(() => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.app_lab_mdr_out_of_range(p_part)" } })));
  await app.open("module=mdr&part=F1");
  await until(settled(app));
  assert.deepEqual(app.shown(), expectedShown("F1"), "the old path gives the same counts");
  assert.deepEqual(formulaFeeds(app).map((call) => call.args.p_formula).sort(), ["OORA1", "OORA10", "OORA2", "OORA4", "OORA5", "OORA6", "OORA7", "OORA8", "OORA9"], "formulas under 10 runs are not read");
  await app.open("module=mdr&part=F2");
  await until(settled(app));
  assert.deepEqual(app.shown(), expectedShown("F2"));
  assert.equal(named(app, "app_lab_mdr_out_of_range").length, 1, "the missing RPC is remembered");
});

test("a formula the summary does not list (uploaded after the list was read) is read on its own; the rest come from the summary", async () => {
  const app = setup(router((args) => ({ data: summaryOf(args.p_part, ["OORA5"]), error: null })));
  await app.open("module=mdr&part=F1");
  await until(settled(app));
  assert.deepEqual(formulaFeeds(app).map((call) => call.args.p_formula), ["OORA5"]);
  assert.deepEqual(app.shown(), expectedShown("F1"));
});

test("another error or a refused right: every waiting cell shows the failed mark, no per-formula reads, nothing cached", async () => {
  for (const error of [{ message: "timeout" }, { message: "NOT_AUTHORIZED" }]) {
    let fail = true;
    const app = setup(router((args) => (fail ? { data: null, error } : { data: summaryOf(args.p_part), error: null })));
    await app.open("module=mdr&part=F1");
    await until(settled(app));
    assert.deepEqual(app.shown(), { OORA1: "failed", OORA10: "failed", OORA2: "failed", OORA3: "none", OORA4: "failed", OORA5: "failed", OORA6: "failed", OORA7: "failed", OORA8: "failed", OORA9: "failed" }, error.message);
    assert.equal(formulaFeeds(app).length, 0);
    fail = false;
    await app.open("module=mdr&part=F1");
    await until(settled(app));
    assert.deepEqual(app.shown(), expectedShown("F1"), "asked again next time");
  }
});

test("an unreadable answer (not an array) counts as a failure, not as a missing RPC", async () => {
  const app = setup(router(() => ({ data: { formulas: [] }, error: null })));
  await app.open("module=mdr&part=F2");
  await until(settled(app));
  assert.deepEqual(app.shown(), { OORB1: "failed", OORB2: "failed" });
  assert.equal(formulaFeeds(app).length, 0);
});
