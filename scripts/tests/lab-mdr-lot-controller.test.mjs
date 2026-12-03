import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { HEADER_A, reportRow, reportXlsx } from "./mdr-report-fixture.mjs";

// หน้ารายงานทดสอบ MDR: อัปโหลดไฟล์รายงาน (ล็อตผลิต) ผ่านตัวควบคุมจริงในกล่อง vm · ไฟล์ทุกไฟล์สร้างในเทสต์ (สูตร T0001F1 …)
const torqueAt = (second) => (second <= 10 ? 3 - second * 0.1 : Math.min(8, 2 + (second - 10) * 0.05));
function iniText({ name = "T0001F1", id = "112", date = "2026-11-10", time = "08:23" } = {}) {
  const head = { ID: id, Name: name, Testdate: date, Testtime: time, Testtemperature: "155", Settime: "5", MH: "8.000", ML: "2.000", T5: "0:23", T30: "0:46", T50: "1:10", T90: "1:58", T100: "2:10", TS1: "0:30", TS2: "0:50", VC1: "14.49", VC2: "14.85", Result: "OK" };
  const lines = Object.entries(head).map(([key, value]) => `${key} ${value}`);
  lines.push("T,s F,M T,s F,M T1 T2");
  for (let second = 0; second <= 300; second += 1) lines.push(`${Math.max(0, second - 1)} ${torqueAt(Math.max(0, second - 1)).toFixed(4)} ${second} ${torqueAt(second).toFixed(4)} 155.002 155.006`);
  return lines.join("\r\n") + "\r\n";
}
const fakeFile = (name, data) => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  const copy = (from, to) => bytes.buffer.slice(bytes.byteOffset + from, bytes.byteOffset + (to ?? bytes.byteLength));
  return {
    name, size: bytes.length, lastModified: Date.UTC(2026, 10, 10), webkitRelativePath: "",
    text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => copy(0),
    slice: (from, to) => ({ arrayBuffer: async () => copy(from, to) }),
  };
};
const report = (path, rows) => fakeFile(path, reportXlsx([HEADER_A, ...rows]));
const row = (id, name, date, time) => reportRow(id, name, date, time);

function setup(respond, { confirm = true } = {}) {
  const elements = new Map();
  const documentEvents = {};
  const calls = [];
  const replaced = [];
  const dialogs = [];
  let denied = 0;
  const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, {
      value: "", textContent: "", innerHTML: "", hidden: false, disabled: false, clientWidth: 600, listeners: {},
      addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute() {}, getAttribute() { return ""; }, removeAttribute() {}, classList: { toggle() {} },
      querySelector: (inner) => element(inner), querySelectorAll: () => [], contains: (target) => target === elements.get(selector), focus() {}, click() {},
    });
    return elements.get(selector);
  };
  const window = { addEventListener() {}, setInterval: () => 1, clearInterval() {}, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {} };
  class ResizeObserver { observe() {} disconnect() {} }
  const context = vm.createContext({ window, ResizeObserver, console, URLSearchParams, Map, Set, Date, Intl, Blob, DecompressionStream, TextDecoder, TextEncoder,
    location: { hash: "#/lab" }, history: { replaceState: (_state, _title, url) => { replaced.push(url); } },
    friendlyError: (error) => String(error?.message ?? error), closePopup() {},
    confirmDialog: async (options) => { dialogs.push(options); return confirm; },
    document: { hidden: false, addEventListener(name, fn) { (documentEvents[name] ??= []).push(fn); }, removeEventListener() {}, querySelector: element, querySelectorAll: () => [] },
    state: { employee: { id: "admin", labAccess: true } }, app: { innerHTML: "" },
    sb: { auth: { onAuthStateChange() {} }, rpc: async (name, args) => { calls.push({ name, args: JSON.parse(JSON.stringify(args)) }); return respond(name, args); } },
    shell: (html) => html, bindShell() {}, loadingShell() {}, renderNotFound() { denied += 1; }, zoomIntoContent() {},
  });
  for (const file of ["lab-range.js", "lab-mooney-model.js", "lab-mooney-chart.js", "lab-sections.js", "lab-mooney-views.js", "bom-xlsx.js", "lab-mdr-model.js", "lab-mdr-views.js", "lab-mdr-page.js", "module-lab.js"]) {
    vm.runInContext(readFileSync(new URL(`../../modules/${file}`, import.meta.url), "utf8"), context);
  }
  const pick = (files) => { const input = element("#mdr-pick-files"); input.files = files; input.listeners.change(); };
  return { context, calls, element, replaced, dialogs, denied: () => denied, pick, result: () => element("#mdr-result"),
    open: (params = "module=mdr") => window.MNP_REQUEST_MODULES.MNP_LAB.pages.lab(new URLSearchParams(params)) };
}
const until = async (check) => { for (let index = 0; index < 400; index += 1) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 5)); } assert.fail("timed out waiting for the page"); };
const feedBody = { formulas: [{ formula: "T0001", tests: 2, days: 1, first_date: "2026-11-10", last_date: "2026-11-10" }], tests: [], curve_date: null, curves: [] };
const lotCalls = (app) => app.calls.filter((call) => call.name === "app_lab_mdr_set_lots");
const setResponse = (rows, outcome = "set") => ({ data: { received: rows.length, items: rows.map((_, index) => ({ index: index + 1, outcome, test_id: index + 1, machine_id: "112", id_differs: false, stored_production_date: outcome === "conflict" ? "2026-11-01" : null })) }, error: null });
const router = (lots) => async (name, args) => {
  if (name === "app_lab_mdr_upload") return { data: { inserted: args.p_tests.length, duplicates: 0 }, error: null };
  if (name === "app_lab_mdr_set_lots") return lots(args);
  return { data: feedBody, error: null };
};
const oneRow = () => report("nov/T0001F1 5-11-26.xls", [row("112", "T0001F1", "2026-11-10", "08:23")]);

test("upload: result files first, then the report rows with p_replace false; the summary names the lot and the page reads the feed again", async () => {
  const app = setup(router((args) => setResponse(args.p_rows)));
  await app.open();
  const feedBefore = app.calls.filter((call) => call.name === "app_lab_mdr_feed").length;
  app.pick([fakeFile("nov/T0001F1.ini", iniText()), oneRow()]);
  await until(() => /ตั้งล็อต/.test(app.result().innerHTML));
  const names = app.calls.map((call) => call.name);
  assert.ok(names.indexOf("app_lab_mdr_upload") < names.indexOf("app_lab_mdr_set_lots"), "the lot rows go after the results they attach to");
  const [call] = lotCalls(app);
  assert.deepEqual(call.args, { p_rows: [{ name: "T0001F1", test_date: "2026-11-10", test_time: "08:23", report_id: "112", production_date: "2026-11-05", source_file: "T0001F1 5-11-26.xls" }], p_replace: false });
  assert.match(app.result().innerHTML, /<strong>ตั้งล็อต 1 ครั้ง<\/strong>/);
  assert.match(app.result().innerHTML, /เพิ่มผลใหม่ 1 ครั้ง/);
  await until(() => app.calls.filter((entry) => entry.name === "app_lab_mdr_feed").length > feedBefore);
});

test("upload: only a report, no result files: no results RPC; more than 25 rows go in batches of 25", async () => {
  const app = setup(router((args) => setResponse(args.p_rows)));
  await app.open();
  const rows = Array.from({ length: 30 }, (_, index) => row(`1${String(index % 9 + 1)}2`, "T0001F1", "2026-11-10", `${String(8 + Math.floor(index / 6)).padStart(2, "0")}:${String((index % 6) * 9).padStart(2, "0")}`));
  app.pick([report("nov/T0001F1 5-11-26.xls", rows)]);
  await until(() => /ตั้งล็อต/.test(app.result().innerHTML));
  assert.equal(app.calls.some((call) => call.name === "app_lab_mdr_upload"), false);
  assert.deepEqual(lotCalls(app).map((call) => call.args.p_rows.length), [25, 5]);
  assert.match(app.result().innerHTML, /ตั้งล็อต 30 ครั้ง/);
});

test("upload on a database without app_lab_mdr_set_lots: results are saved, the summary says lots cannot be saved yet, nothing fails", async () => {
  const app = setup(router(() => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.app_lab_mdr_set_lots" } })));
  await app.open();
  app.pick([fakeFile("nov/T0001F1.ini", iniText()), oneRow()]);
  await until(() => /ยังบันทึกล็อตไม่ได้/.test(app.result().innerHTML));
  assert.match(app.result().innerHTML, /เพิ่มผลใหม่ 1 ครั้ง/);
  assert.doesNotMatch(app.result().innerHTML, /ตั้งล็อตไม่สำเร็จ/);
  assert.equal(lotCalls(app).length, 1, "asked once, not retried");
});

test("upload: a row the database rejects (details = its place) is skipped with a reason and the batch is sent again without it", async () => {
  let attempt = 0;
  const app = setup(router((args) => {
    attempt += 1;
    return attempt === 1 ? { data: null, error: { message: "LAB_MDR_INVALID_LOT", details: "2" } } : setResponse(args.p_rows);
  }));
  await app.open();
  app.pick([report("nov/T0001F1 5-11-26.xls", [row("112", "T0001F1", "2026-11-10", "08:23"), row("113", "T0001F1", "2026-11-10", "08:40")])]);
  await until(() => /ตั้งล็อต/.test(app.result().innerHTML));
  const [first, second] = lotCalls(app);
  assert.equal(first.args.p_rows.length, 2);
  assert.deepEqual(second.args.p_rows.map((entry) => entry.report_id), ["112"], "the second row left, the first sent again");
  assert.match(app.result().innerHTML, /ตั้งล็อต 1 ครั้ง/);
  assert.match(app.result().innerHTML, /แถวในรายงานไม่ผ่านการตรวจของระบบ/);
});

test("upload without the right to write: the page drops the module like any other denied call and shows no summary", async () => {
  const app = setup(router(() => ({ data: null, error: { message: "NOT_AUTHORIZED" } })));
  await app.open();
  app.pick([oneRow()]);
  await until(() => app.denied() === 1);
  assert.doesNotMatch(app.result().innerHTML, /ตั้งล็อต|lab-mdr-result-error/);
});

test("upload: another error is shown in the summary with the count not yet set; the rest of the page keeps working", async () => {
  const app = setup(router(() => ({ data: null, error: { message: "timeout" } })));
  await app.open();
  app.pick([oneRow()]);
  await until(() => /lab-mdr-result-error/.test(app.result().innerHTML));
  assert.match(app.result().innerHTML, /ตั้งล็อตไม่สำเร็จ 1 แถว: timeout/);
});

test("upload: leaving the page while the lots are sent stops the round: no summary, no repaint of the new page", async () => {
  let release;
  const app = setup(router((args) => new Promise((resolve) => { release = () => resolve(setResponse(args.p_rows)); })));
  await app.open();
  app.pick([oneRow()]);
  await until(() => lotCalls(app).length === 1);
  await app.open("module=mdr&part=F2");
  const html = app.result().innerHTML;
  const calls = app.calls.length;
  release();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(app.result().innerHTML, html, "the old round does not paint the new page");
  assert.equal(app.calls.length, calls, "and sends nothing more");
});

test("a report file that is not a report, or an old .xls, is skipped with its reason and sends nothing", async () => {
  const app = setup(router(() => assert.fail("no lots RPC")));
  await app.open();
  const old = fakeFile("old/T0001F1 5-11-26.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]).buffer);
  app.pick([old, fakeFile("notes.txt", "hello")]);
  await until(() => /ข้าม/.test(app.result().innerHTML));
  assert.equal(lotCalls(app).length, 0);
  assert.match(app.result().innerHTML, /\.xls แบบเก่า/);
});

test("replace: only the rows whose production date differs are sent again with p_replace true, after a confirmation; the summary moves them to the new result", async () => {
  const app = setup(router((args) => (args.p_replace ? setResponse(args.p_rows) : { data: { received: 2, items: [
    { index: 1, outcome: "conflict", test_id: 1, machine_id: "112", id_differs: false, stored_production_date: "2026-11-01" },
    { index: 2, outcome: "set", test_id: 2, machine_id: "113", id_differs: false, stored_production_date: null },
  ] }, error: null })));
  await app.open();
  app.pick([report("nov/T0001F1 5-11-26.xls", [row("112", "T0001F1", "2026-11-10", "08:23"), row("113", "T0001F1", "2026-11-10", "08:40")])]);
  await until(() => /mdr-lots-replace/.test(app.result().innerHTML));
  assert.match(app.result().innerHTML, /วันผลิตเดิม 1 พ\.ย\. 2569 · ใหม่ 5 พ\.ย\. 2569/);
  app.element("#mdr-lots-replace").listeners.click();
  await until(() => lotCalls(app).length === 2 && !/mdr-lots-replace/.test(app.result().innerHTML));
  assert.equal(app.dialogs.length, 1);
  assert.match(app.dialogs[0].title, /แทนที่วันผลิตเดิม 1 ครั้ง/);
  const replace = lotCalls(app)[1];
  assert.equal(replace.args.p_replace, true);
  assert.deepEqual(replace.args.p_rows.map((entry) => entry.report_id), ["112"], "the row that was set is not sent again");
  assert.match(app.result().innerHTML, /ตั้งล็อต 2 ครั้ง/);
});

test("replace: declining the confirmation sends nothing", async () => {
  const app = setup(router((args) => ({ data: { received: args.p_rows.length, items: args.p_rows.map((_, index) => ({ index: index + 1, outcome: "conflict", test_id: 1, machine_id: "112", id_differs: false, stored_production_date: "2026-11-01" })) }, error: null })), { confirm: false });
  await app.open();
  app.pick([oneRow()]);
  await until(() => /mdr-lots-replace/.test(app.result().innerHTML));
  app.element("#mdr-lots-replace").listeners.click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(app.dialogs.length, 1);
  assert.equal(lotCalls(app).length, 1);
});

// ค้นหาล็อต
const lotFeed = {
  formulas: feedBody.formulas, curve_date: null, curves: [],
  tests: [
    { id: 1, machine_id: "112", test_date: "2026-11-10", test_time: "08:23", temperature_c: 155, ml: 2, mh: 8, ts2_s: 40, t90_s: 160, production_date: "2026-11-05", lot_mill: 1, lot_strand: 2, lot_specimen: 3, lot_report_id: "123" },
    { id: 2, machine_id: "113", test_date: "2026-11-10", test_time: "08:40", temperature_c: 155, ml: 2, mh: 8, ts2_s: 40, t90_s: 161, production_date: "2026-11-05", lot_mill: 2, lot_strand: 1, lot_specimen: 1, lot_report_id: "211" },
  ],
};

test("lot search: a lot of the formula opens the formula page with that lot (URL and rows), the other lots are filtered out; the chip clears it", async () => {
  const app = setup(async () => ({ data: lotFeed, error: null }));
  await app.open("module=mdr");
  assert.match(app.element("#mdr-body").innerHTML, /id="mdr-lot-form"/);
  app.element("#mdr-lot").value = "051126-T0001-1";
  app.element("#mdr-lot-form").listeners.submit({ preventDefault() {} });
  await until(() => /lab-mdr-lotchip/.test(app.element("#mdr-body").innerHTML));
  assert.deepEqual(app.replaced, ["#/lab?module=mdr&part=F1&formula=T0001&lot=051126-T0001-1"]);
  const body = app.element("#mdr-body").innerHTML;
  assert.match(body, /051126-T0001-1-2/);
  assert.doesNotMatch(body, /051126-T0001-2-1/, "another mill of the same day is not in this lot");
  assert.match(body, /href="#\/lab\?module=mdr&amp;part=F1&amp;formula=T0001"/, "the chip's link drops the lot");
  const reads = app.calls.filter((call) => call.name === "app_lab_mdr_feed").map((call) => call.args.p_formula);
  assert.deepEqual(reads, [null, "T0001"]);
});

test("lot search: opening the link of a lot filters the formula page; text that is not a lot is explained below the box and the page stays", async () => {
  const app = setup(async () => ({ data: lotFeed, error: null }));
  await app.open("module=mdr&part=F1&formula=T0001&lot=051126-T0001-2");
  const body = app.element("#mdr-body").innerHTML;
  assert.match(body, /051126-T0001-2-1/);
  assert.doesNotMatch(body, /051126-T0001-1-2/);
  app.element("#mdr-lot").value = "hello";
  app.element("#mdr-lot-form").listeners.submit({ preventDefault() {} });
  assert.notEqual(app.element("#mdr-lot-msg").textContent, "");
  assert.equal(app.element("#mdr-lot-msg").hidden, false);
  assert.deepEqual(app.replaced, [], "the address did not change");
});
