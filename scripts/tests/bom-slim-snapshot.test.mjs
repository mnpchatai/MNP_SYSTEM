import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { createMockSupabase } from "../pilot-harness-mock.mjs";

// โหลด BOM ครั้งแรกแบบกระชับ (20270222010000_bom_slim_snapshot.sql): app_bom_master_slim ไม่มีบรรทัดสูตร และชิ้นงาน/BOM เป็นรูปตาราง
// บรรทัดสูตรโหลดทีหลังด้วย app_bom_lines (modules/bom-store.js ensureLines) · ข้อมูลที่หน้าได้หลังโหลดครบต้องเท่ากับ app_bom_master เดิม
const require = createRequire(import.meta.url);
const rules = require("../../modules/bom-rules.js");
globalThis.MNP_BOM_RULES = rules;
const A = require("../../modules/bom-actions.js");
globalThis.MNP_BOM_ACTIONS = A;
const storeApi = require("../../modules/bom-store.js");
globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");

const NOW = Date.parse("2026-12-10T10:00:00+07:00");
const planner = { id: "persona-pp", role: "planner", dept: "PK", name: "ฝ่ายวางแผน", costViewer: true };
const plain = (value) => JSON.parse(JSON.stringify(value));
const item = (code, kind = "PURCHASED") => ({ code, kind, name: `ชื่อ ${code}`, ownerDept: "ST", uom: "pcs", weightG: 0, legacyCodes: [], active: true });

// ฐานข้อมูลจำลองของ harness ที่มีชิ้นงาน BOM สองรุ่น (รุ่นแรกถูกแทน) และบรรทัดที่มี / ไม่มี step · remote นับการเรียกแต่ละ RPC
async function setup() {
  const { client } = createMockSupabase({ sandbox: true, now: () => NOW });
  const rpc = async (name, args) => {
    const reply = await client.rpc(name, args);
    if (reply.error) throw reply.error;
    return reply.data;
  };
  const save = async (changes, action) => rpc("app_bom_save_master", { p_changes: changes, p_base_version: (await rpc("app_bom_master")).version, p_action: action });
  await save({ items: { upsert: [item("FG-1", "FG"), item("P-1"), item("P-2")] } }, "saveItem");
  await save({ boms: { upsert: [{ id: "BOM-69-0001", itemCode: "FG-1", revision: 1, status: "approved", ownerDept: "PK", lines: [{ childCode: "P-1", qty: 2 }], note: "" }] } }, "saveBom");
  const calls = { load: 0, lines: 0, since: 0, save: [] };
  const remote = {
    load: async () => { calls.load += 1; return rpc("app_bom_master_slim"); },
    lines: async () => { calls.lines += 1; return rpc("app_bom_lines"); },
    since: async (version) => { calls.since += 1; return rpc("app_bom_master_since", { p_version: version }); },
    save: async (changes, baseVersion, action, audit, epoch) => { calls.save.push({ changes: plain(changes), action }); return rpc("app_bom_save_master", { p_changes: changes, p_base_version: baseVersion, p_action: action, p_audit: audit, p_epoch: epoch }); },
    audit: async () => [],
  };
  return { client, rpc, save, remote, calls };
}

test("the slim snapshot decodes to the full snapshot minus the BOM lines, and the lines RPC returns the same lines", async () => {
  const { rpc } = await setup();
  const full = await rpc("app_bom_master");
  const slim = await rpc("app_bom_master_slim");
  assert.equal(slim.slim, true);
  assert.ok(Array.isArray(slim.items.cols) && Array.isArray(slim.items.rows) && !Array.isArray(slim.items), "items come as a table");
  assert.ok(!slim.boms.cols.includes("lines"), "the BOM table has no lines column");
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote: { load: async () => slim, lines: async () => rpc("app_bom_lines"), since: async () => null, save: async () => null }, persona: () => planner });
  await store.ensureLoaded();
  const data = store.data();
  assert.deepEqual(plain(data.items), full.items, "decoded items equal app_bom_master items, value for value");
  assert.deepEqual(plain(data.boms), full.boms.map((bom) => Object.fromEntries(Object.entries(bom).filter(([key]) => key !== "lines"))), "decoded BOMs equal app_bom_master BOMs without lines");
  for (const list of storeApi.REMOTE_LISTS.filter((name) => !["items", "boms"].includes(name))) assert.deepEqual(plain(data[list]), full[list], `${list} is unchanged`);
  assert.equal(store.linesReady(), false);
  assert.equal(await store.ensureLines(), true);
  assert.equal(store.linesReady(), true);
  assert.deepEqual(plain(store.data().boms), full.boms, "after the lines load the BOMs equal app_bom_master exactly");
  const only = await rpc("app_bom_lines", { p_bom_ids: ["BOM-69-0001", "BOM-NONE"] });
  assert.deepEqual(Object.keys(only.boms), ["BOM-69-0001"], "asking for ids returns only those that exist");
});

test("a page that reads BOM lines before they load gets an empty list once and starts the load, then the lines event repaints", async () => {
  const { remote, calls, rpc } = await setup();
  const full = await rpc("app_bom_master");
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote, persona: () => planner });
  const events = [];
  store.subscribe((event) => events.push(event.type));
  await store.ensureLoaded();
  const bom = store.data().boms.find((row) => row.id === "BOM-69-0001");
  assert.deepEqual([...bom.lines], [], "not loaded yet = empty list, never undefined");
  assert.equal(store.linesLoading(), true, "reading started the load");
  assert.ok(!Object.keys(bom).includes("lines"), "the placeholder is not a field of the record (diffs and copies skip it)");
  await store.ensureLines();
  assert.equal(calls.lines, 1, "one lines call for every reader");
  assert.ok(events.includes("lines"));
  assert.deepEqual(plain(store.data().boms.find((row) => row.id === "BOM-69-0001").lines), full.boms.find((row) => row.id === "BOM-69-0001").lines);
  assert.equal(store.data().boms.find((row) => row.id === "BOM-69-0001").lines.length, 1);
});

test("a command that reads BOM lines before they load saves nothing, loads them, and works on the next try; lines survive a full reload without a new call", async () => {
  const { remote, calls } = await setup();
  const actions = {
    ...A,
    readLines(d) { const bom = d.boms.find((row) => row.id === "BOM-69-0001"); return { count: bom.lines.length }; },
    editNote(d) { const bom = d.boms.find((row) => row.id === "BOM-69-0001"); Object.assign(d.boms, d.boms.map((row) => (row === bom ? { ...row, note: "แก้" } : row))); return true; },
  };
  const store = storeApi.createStore({ actions, now: () => NOW, remote, persona: () => planner });
  await store.ensureLoaded();
  const first = store.run("readLines", {});
  assert.equal(first.ok, false);
  assert.equal(first.linesLoading, true);
  assert.equal(first.error.code, "BOM_LINES_LOADING");
  assert.equal(calls.save.length, 0, "nothing was sent");
  // ระเบียน BOM ที่ถูกสร้างใหม่โดยไม่มีบรรทัด (กระจายด้วย ...) ไม่ถูกส่งไปเป็นบรรทัดว่าง
  const second = store.run("editNote", {});
  assert.equal(second.ok, false);
  assert.equal(second.linesLoading, true, "a BOM record without lines is never sent");
  assert.equal(calls.save.length, 0);
  await store.ensureLines();
  const third = store.run("readLines", {});
  assert.equal(third.ok, true);
  assert.deepEqual(third.result, { count: 1 }, "computed from the real lines");
  // โหลดทั้งชุดใหม่ที่รุ่นข้อมูลไม่เปลี่ยน: บรรทัดที่จำไว้เติมให้เอง ไม่ดึงซ้ำ
  await store.reload();
  assert.equal(calls.load, 2);
  assert.equal(store.linesReady(), true, "the remembered lines fill the new snapshot");
  assert.equal(calls.lines, 1, "no second lines call");
});

// บรรทัดของ BOM เลขเดิมแก้ได้ (บันทึกฉบับเดิม): โหลดทั้งชุดใหม่ที่รุ่นใหม่กว่าแคช = ไม่เติมจากแคช ดึงบรรทัดใหม่
test("after another session edits a BOM's lines in place, a full reload does not reuse the remembered lines", async () => {
  const { remote, calls, save, rpc } = await setup();
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote, persona: () => planner });
  await store.ensureLoaded();
  await store.ensureLines();
  const bom = (await rpc("app_bom_master")).boms.find((row) => row.id === "BOM-69-0001");
  await save({ boms: { upsert: [{ ...bom, lines: [{ childCode: "P-1", qty: 2 }, { childCode: "P-2", qty: 5 }], changeLog: [...(bom.changeLog ?? []), { at: NOW, by: "อื่น", text: "แก้ในฉบับเดิม" }] }] } }, "saveBom");
  await store.reload();
  assert.equal(store.linesReady(), false, "the remembered lines are older than the new snapshot");
  assert.equal(await store.ensureLines(), true);
  assert.equal(calls.lines, 2, "the lines are fetched again");
  assert.equal(store.data().boms.find((row) => row.id === "BOM-69-0001").lines.length, 2, "the client shows the database lines");
});

// ส่วนต่างที่มี BOM แก้ในฉบับเดิมพาบรรทัดใหม่มาด้วย: แคชเลื่อนรุ่นตาม โหลดทั้งชุดใหม่ที่รุ่นเดียวกันจึงไม่ต้องดึงซ้ำและได้บรรทัดใหม่
test("a delta keeps the remembered lines current, so a later full reload at that version reuses them", async () => {
  const { remote, calls, save, rpc } = await setup();
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote, persona: () => planner });
  await store.ensureLoaded();
  await store.ensureLines();
  const bom = (await rpc("app_bom_master")).boms.find((row) => row.id === "BOM-69-0001");
  await save({ boms: { upsert: [{ ...bom, lines: [{ childCode: "P-2", qty: 7 }], changeLog: [...(bom.changeLog ?? []), { at: NOW, by: "อื่น", text: "แก้ในฉบับเดิม" }] }] } }, "saveBom");
  await store.catchUp();
  await store.reload();
  assert.equal(store.linesReady(), true);
  assert.equal(calls.lines, 1);
  assert.deepEqual(plain(store.data().boms.find((row) => row.id === "BOM-69-0001").lines).map((line) => [line.childCode, line.qty]), [["P-2", 7]]);
});

// ดึงบรรทัดได้ผลที่เก่ากว่าชุดที่ถือ (โหลดทั้งชุดใหม่ระหว่างดึง): ไม่ตั้ง BOM ใหม่เป็นไม่มีบรรทัด ดึงอีกครั้ง
test("a lines reply older than the snapshot is fetched again instead of marking new BOMs empty", async () => {
  const { remote, calls, save } = await setup();
  const old = await remote.lines();
  calls.lines = 0;
  await save({ items: { upsert: [item("FG-3", "FG")] } }, "saveItem");
  await save({ boms: { upsert: [{ id: "BOM-69-0003", itemCode: "FG-3", revision: 1, status: "approved", ownerDept: "PK", lines: [{ childCode: "P-1", qty: 4 }], note: "" }] } }, "saveBom");
  let first = true;
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote: { ...remote, lines: async () => { if (first) { first = false; calls.lines += 1; return old; } return remote.lines(); } }, persona: () => planner });
  await store.ensureLoaded();
  assert.equal(await store.ensureLines(), true);
  assert.equal(calls.lines, 2);
  assert.equal(store.data().boms.find((row) => row.id === "BOM-69-0003").lines.length, 1);
});

test("lines of a BOM that arrives in a delta are kept, and lines from another data round are not used", async () => {
  const { remote, calls, save } = await setup();
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote, persona: () => planner });
  await store.ensureLoaded();
  await save({ items: { upsert: [item("FG-2", "FG")] } }, "saveItem");
  await save({ boms: { upsert: [{ id: "BOM-69-0002", itemCode: "FG-2", revision: 1, status: "approved", ownerDept: "PK", lines: [{ childCode: "P-2", qty: 3, step: "PK-01" }], note: "" }] } }, "saveBom");
  await store.catchUp();
  assert.equal(calls.since, 1);
  const fresh = store.data().boms.find((row) => row.id === "BOM-69-0002");
  assert.equal(fresh.lines.length, 1, "the delta brings the new BOM with its lines");
  assert.equal(store.linesReady(), false, "the older BOM still waits for its lines");

  const stale = storeApi.createStore({ actions: A, now: () => NOW, remote: { ...remote, lines: async () => ({ ...(await remote.lines()), epoch: "another-round" }) }, persona: () => planner });
  await stale.ensureLoaded();
  assert.equal(await stale.ensureLines(), false, "lines of another data round are ignored");
  assert.equal(stale.linesReady(), false);
});

test("the old snapshot shape still loads complete (database without the slim RPC)", async () => {
  const { rpc } = await setup();
  const full = await rpc("app_bom_master");
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote: { load: async () => full, since: async () => null, save: async () => null }, persona: () => planner });
  await store.ensureLoaded();
  assert.equal(store.linesReady(), true);
  assert.deepEqual(plain(store.data().boms), full.boms);
});

// ดึงบรรทัดแล้วผลเก่ากว่าชุดที่ถือทุกครั้ง: หยุดหลังดึงซ้ำ 3 ครั้ง แจ้ง lines-failed ไม่ reject และครั้งถัดไปเริ่มนับใหม่
test("lines that stay older than the snapshot fail cleanly after three retries, without a rejection", async () => {
  const { remote, save } = await setup();
  const old = await remote.lines();
  await save({ items: { upsert: [item("FG-4", "FG")] } }, "saveItem");
  let fetches = 0;
  const store = storeApi.createStore({ actions: A, now: () => NOW, remote: { ...remote, lines: async () => { fetches += 1; return old; } }, persona: () => planner });
  const events = [];
  store.subscribe((event) => events.push(event.type));
  await store.ensureLoaded();
  const [a, b] = await Promise.all([store.ensureLines(), store.ensureLines()]);
  assert.equal(a, false);
  assert.equal(b, false, "a concurrent caller gets the final result");
  assert.equal(fetches, 4, "one fetch and three retries");
  assert.ok(store.linesError(), "the failure is reported");
  assert.ok(events.includes("lines-failed"));
  assert.equal(store.linesReady(), false);
  assert.equal(await store.ensureLines(), false);
  assert.equal(fetches, 8, "the next try starts counting again");
});

// ทุกทางเข้าแผนผลิตถาม linesWait() ก่อนวาด (gantt-pages.js · factory-kit ganttLanding · SA)
test("linesWait holds the schedule until the BOM lines are ready, and loads them once", async () => {
  const G = require("../../modules/gantt-pages.js");
  let ready = false;
  let loads = 0;
  const store = { status: () => "ready", linesReady: () => ready, linesError: () => null, linesLoading: () => false, ensureLines: () => { loads += 1; return new Promise(() => {}); } };
  assert.equal(G.linesWait(store), "กำลังโหลดบรรทัดสูตร BOM…");
  assert.equal(G.linesWait(store), "กำลังโหลดบรรทัดสูตร BOM…");
  assert.equal(loads, 1, "one load while waiting");
  ready = true;
  assert.equal(G.linesWait(store), null);
  assert.equal(G.linesWait({ status: () => "ready" }), null, "a store without split lines never waits");
});
