import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

// แผนผลิต (modules/gantt-pages.js · Gantt เฟส 1 อ่านอย่างเดียว): สเกลเวลา · ช่วงที่แสดง · โมเดลแถวของสองมุมมอง · ตัวกรอง · ข้อความรายละเอียด · โครง HTML (แท่ง + popup ตามกฎกลางของ app.js)
// ส่วนที่ต้องมี DOM จริง (เลื่อน / popup / คลิก) ทดสอบด้วย DOM จำลองเล็กๆ ที่ท้ายไฟล์ · การดูในเบราว์เซอร์ทำที่ harness ?ganttdemo=1
const require = createRequire(import.meta.url);
const G = require("../../modules/gantt-pages.js");
const P = require("../../modules/production-schedule.js");
globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
const rules = globalThis.MNP_BOM_RULES;
const seed = require("../../modules/bom-seed.js");

const DAY = 86400000;
const at = (local) => Date.parse(`${local}+07:00`);
const NOW = at("2026-11-30T09:00:00"); // จันทร์
const LABELS = { dept: rules.DEPT_LABEL };
// มุมมองแรกเป็นภาพรวมแล้ว (กติกาเจ้าของ 2026-12-10): เทสต์ของมุมมองตามแผนกที่ไม่ระบุ gv ใส่ gv=dept ให้ (rawFilters / rawCtx = URL ตามที่เขียนจริง)
const asDept = (query = "") => (/(^|&)gv=/.test(query) ? query : query ? `gv=dept&${query}` : "gv=dept");
const rawFilters = (query = "", options = {}) => G.readFilters((name) => new URLSearchParams(query).get(name), options);
const filters = (query = "", options = {}) => rawFilters(asDept(query), options);

// ---------- ผลลัพธ์ของเครื่องคำนวณที่เขียนมือ (รูปแบบเดียวกับ buildSchedule) ----------
const stage = (over) => ({
  id: "x", orderId: "PI-A", dept: "GR", itemCode: "SE-1", name: "", kind: "SE", uom: "pcs", synthetic: false, jobId: "x", status: "queued", hold: false, done: false,
  qtyPlanned: 100, qtyDone: 0, qtyReject: 0, dueAt: null, plannedStart: NOW, plannedFinish: NOW + 2 * DAY, hours: 16, source: "standard", reason: "",
  actualStart: null, actualFinish: null, progress: 0, lateDept: false, state: "todo", ...over,
});
function fixture() {
  const stages = [
    stage({ id: "a-gr1", orderId: "PI-A", dept: "GR", itemCode: "SE-1", plannedStart: NOW + DAY, plannedFinish: NOW + 4 * DAY, state: "late", dueAt: NOW + 2 * DAY }),
    stage({ id: "a-gr2", orderId: "PI-A", dept: "GR", itemCode: "SE-2", plannedStart: NOW, plannedFinish: NOW + DAY, state: "progress", progress: 0.4, qtyDone: 40, actualStart: NOW - DAY, source: "fallback", reason: "no-target" }),
    stage({ id: "a-pt", orderId: "PI-A", dept: "PT", itemCode: "PT-1", plannedStart: NOW - 3 * DAY, plannedFinish: NOW - DAY, state: "done", done: true, progress: 1, qtyDone: 100, actualStart: NOW - 3 * DAY, actualFinish: NOW - DAY }),
    stage({ id: "a-bg", orderId: "PI-A", dept: "BG", itemCode: "BG-1", plannedStart: NOW, plannedFinish: NOW + 3 * DAY, state: "risk", hold: true, status: "hold" }),
    stage({ id: "a-rb", orderId: "PI-A", dept: "RB", itemCode: "RB-1", uom: "rod", plannedStart: NOW - 2 * DAY, plannedFinish: NOW, state: "todo", source: "fallback", reason: "no-access" }),
    stage({ id: "QA:PI-A", orderId: "PI-A", dept: "QA", itemCode: "", name: "พักยางและปล่อยล็อต", synthetic: true, jobId: null, uom: "", qtyPlanned: 0, source: "fixed", plannedStart: NOW + 4 * DAY, plannedFinish: NOW + 5 * DAY, restStart: NOW, restEnd: NOW + 4 * DAY }),
    stage({ id: "WH:PI-A", orderId: "PI-A", dept: "WH", itemCode: "", name: "รับสินค้าสำเร็จรูปเข้าคลัง", synthetic: true, jobId: null, uom: "", qtyPlanned: 0, source: "fixed", plannedStart: NOW + 5 * DAY, plannedFinish: NOW + 6 * DAY, state: "late" }),
    stage({ id: "b-gr", orderId: "PI-B", dept: "GR", itemCode: "SE-1", plannedStart: NOW + 6 * DAY, plannedFinish: NOW + 8 * DAY, state: "todo" }),
    stage({ id: "b-pt", orderId: "PI-B", dept: "PT", itemCode: "PT-1", plannedStart: NOW + DAY, plannedFinish: NOW + 3 * DAY, state: "todo" }),
    stage({ id: "b-bg", orderId: "PI-B", dept: "BG", itemCode: "BG-1", plannedStart: NOW + 2 * DAY, plannedFinish: NOW + 4 * DAY, state: "progress", progress: 0.2 }),
  ];
  const byDept = Object.fromEntries(P.STAGE_DEPTS.map((dept) => [dept, stages.filter((item) => item.dept === dept).sort((a, b) => a.plannedStart - b.plannedStart).map((item) => item.id)]));
  const orders = [
    { id: "PI-A", no: "PI-A", customer: "ลูกค้า เอ", whDue: NOW + 3 * DAY, status: "in_progress", start: NOW - 3 * DAY, finish: NOW + 6 * DAY, late: true, daysLate: 3, progress: 0.4, hasFallback: true, stageIds: stages.filter((item) => item.orderId === "PI-A").map((item) => item.id) },
    { id: "PI-B", no: "PI-B", customer: "ลูกค้า บี", whDue: NOW + 30 * DAY, status: "released", start: NOW + DAY, finish: NOW + 9 * DAY, late: false, daysLate: 0, progress: 0, hasFallback: false, stageIds: stages.filter((item) => item.orderId === "PI-B").map((item) => item.id) },
  ];
  return { now: NOW, horizon: { start: NOW - 3 * DAY, end: NOW + 30 * DAY }, stages, orders, byDept, counts: {} };
}
const ITEMS = [{ code: "SE-1", name: "ชิ้นยางหนึ่ง" }, { code: "SE-2", name: "ชิ้นยางสอง" }, { code: "PT-1", name: "แกนพลาสติก" }, { code: "BG-1", name: "กระเป๋า" }, { code: "RB-1", name: "เส้นยาง" }];
const model = (query = "", options = {}) => G.buildModel({ result: fixture(), items: ITEMS, labels: LABELS, filters: filters(query, options) });
const ids = (group) => group.rows.map((row) => row.id);

test("range: starts at the Bangkok midnight of min(horizon start, today − 2 days), pads two days after the last stage and is capped at 370 days", () => {
  const range = G.rangeOf({ start: NOW - 10 * DAY, end: NOW + 20 * DAY }, NOW);
  assert.equal(new Date(range.start).toISOString(), "2026-11-19T17:00:00.000Z", "midnight of 2026-11-20 in Bangkok");
  assert.equal(range.days, 33, "from 20 November to the end of 22 December (two full days after the last stage on 20 December)");
  const near = G.rangeOf({ start: NOW + 3 * DAY, end: NOW + 5 * DAY }, NOW);
  assert.equal(new Date(near.start).toISOString(), "2026-11-27T17:00:00.000Z", "today − 2 days when nothing started earlier");
  const huge = G.rangeOf({ start: NOW, end: NOW + 900 * DAY }, NOW);
  assert.equal(huge.days, 370);
  assert.equal(huge.end - huge.start, 370 * DAY);
  assert.equal(G.rangeOf(null, NOW).days >= 3, true, "an empty schedule still has a range around today");
});

test("scale: 36 px per day in day zoom, 11 px in week zoom; xOf is linear in calendar time; bars keep 6 px minimum and are clipped to the range", () => {
  assert.equal(G.ZOOMS.day.dayPx, 36);
  assert.ok(G.ZOOMS.week.dayPx >= 10 && G.ZOOMS.week.dayPx <= 12);
  const range = { start: at("2026-11-23T00:00:00"), days: 10, end: at("2026-11-23T00:00:00") + 10 * DAY };
  assert.equal(G.xOf(range.start + DAY, range, 36), 36);
  assert.equal(G.xOf(range.start + 2.5 * DAY, range, 36), 90, "a sunday or holiday does not stretch the axis: still linear");
  assert.equal(G.chartWidth(range, 36), 360);
  assert.deepEqual(G.barGeometry(range.start + DAY, range.start + 3 * DAY, range, 36), { left: 36, width: 72 });
  assert.equal(G.barGeometry(range.start + DAY, range.start + DAY + 60000, range, 36).width, G.MIN_BAR_PX, "a short job stays tappable");
  assert.deepEqual(G.barGeometry(range.start + 8 * DAY, range.start + 30 * DAY, range, 36), { left: 288, width: 72, cutEnd: true }, "clipped at the edge, marked as continuing");
  assert.deepEqual(G.barGeometry(range.start - 3 * DAY, range.start + 2 * DAY, range, 36), { left: 0, width: 72, cutStart: true }, "starts before the range: square start");
  assert.equal(G.barGeometry(range.start + 20 * DAY, range.start + 30 * DAY, range, 36), null, "outside the range = no bar");
  assert.equal(G.barGeometry(NaN, range.start, range, 36), null);
});

test("off days: sundays and company holidays are merged into runs (one shade per run, not per day); the header follows the zoom", () => {
  const range = { start: at("2026-11-23T00:00:00"), days: 14, end: at("2026-11-23T00:00:00") + 14 * DAY }; // จันทร์ 23 พ.ย. – อาทิตย์ 6 ธ.ค.
  const runs = G.offRuns(range, new Set(["2026-11-30", "2026-12-01", "2026-12-02"]));
  assert.deepEqual(runs, [{ from: 6, count: 1, kind: "sun" }, { from: 7, count: 3, kind: "hol" }, { from: 13, count: 1, kind: "sun" }]);
  const days = G.headerCells(range, "day", new Set(["2026-11-30"]));
  assert.equal(days.cells.length, 14, "one header cell per day");
  assert.deepEqual(days.cells.slice(5, 8).map((cell) => [cell.label, cell.off]), [["28", ""], ["29", "sun"], ["30", "hol"]]);
  assert.deepEqual(days.months.map((month) => month.label), ["พ.ย. 2569", "ธ.ค. 2569"]);
  assert.equal(days.months[0].width, 8 * 36, "eight days of November");
  const weeks = G.headerCells(range, "week", new Set());
  assert.deepEqual(weeks.cells.map((cell) => cell.label), ["23 พ.ย.", "30 พ.ย."], "weeks start on Monday and carry the week-start date");
  assert.equal(weeks.cells[0].width, 7 * G.ZOOMS.week.dayPx);
});

test("filters come from the URL: view, zoom, department (module default or all), states (done off by default), search", () => {
  const base = filters("");
  assert.deepEqual([base.view, base.zoom, base.dept, [...base.states]], ["dept", "day", "", ["late", "risk", "progress", "todo"]]);
  assert.equal(base.states.has("done"), false, "finished jobs do not bury open work");
  const set = filters("gv=order&gz=week&gd=PT&st=done,late&q=%20abc%20");
  assert.deepEqual([set.view, set.zoom, set.dept, [...set.states].sort(), set.q], ["order", "week", "PT", ["done", "late"], "abc"]);
  assert.equal(filters("gd=XX").dept, "", "an unknown department is ignored");
  assert.equal(filters("", { dept: "GR" }).dept, "GR", "a department module opens with its own department");
  assert.equal(filters("gd=all", { dept: "GR" }).dept, "", "…and can show all");
  assert.equal(filters("", { dept: "SA" }).dept, "", "sales has no production stage: all departments");
  assert.deepEqual([...filters("st=none").states], []);
  // ค่าที่ใส่ใน URL: ค่าตั้งต้นไม่ใส่
  assert.equal(G.deptParam("GR", "GR"), null);
  assert.equal(G.deptParam("", "GR"), "all");
  assert.equal(G.deptParam("PT", "GR"), "PT");
  assert.equal(G.deptParam("", ""), null);
  assert.equal(G.toggleStateParam(new Set(G.DEFAULT_STATES), "done"), "late,risk,progress,todo,done");
  assert.equal(G.toggleStateParam(new Set([...G.DEFAULT_STATES, "done"]), "done"), null, "back to the default = no parameter");
  assert.equal(G.toggleStateParam(new Set(["late"]), "late"), "none");
  assert.equal(base.raw.st, null);
  assert.equal(set.raw.st, "late,done");
});

test("department view: one group per department in flow order, rows sorted by planned start, done hidden by default and shown when asked", () => {
  const m = model();
  assert.deepEqual(m.groups.map((group) => group.id), ["dept:RB", "dept:QA", "dept:GR", "dept:PT", "dept:BG", "dept:WH"], "flow order · groups without visible rows are not drawn (PT: only the done one is hidden, b-pt remains)");
  assert.equal(m.groups.find((group) => group.id === "dept:GR").label, LABELS.dept.GR, "the full department name");
  assert.deepEqual(ids(m.groups.find((group) => group.id === "dept:GR")), ["a-gr2", "a-gr1", "b-gr"], "by planned start");
  assert.deepEqual(ids(m.groups.find((group) => group.id === "dept:PT")), ["b-pt"], "the done PT job is hidden");
  assert.deepEqual(m.counts, { late: 1, risk: 1, progress: 2, todo: 4, done: 1 }, "counts include the hidden state so the chip tells what it would add");
  const all = model("st=late,risk,progress,todo,done");
  assert.deepEqual(ids(all.groups.find((group) => group.id === "dept:PT")), ["a-pt", "b-pt"]);
  assert.equal(all.rows, 10);
  assert.equal(model("st=none").groups.length, 0);
});

test("filters: department select, search over order number / customer / item code / item name (case-insensitive) and the state chips combine", () => {
  assert.deepEqual(model("gd=GR").groups.map((group) => group.id), ["dept:GR"]);
  assert.deepEqual(ids(model("q=se-2").groups[0]), ["a-gr2"], "item code, any case");
  assert.deepEqual(ids(model("q=%E0%B9%81%E0%B8%81%E0%B8%99", { }).groups[0]), ["b-pt"], "item name (Thai, plain includes): แกน");
  assert.ok(model("q=pi-b").groups.every((group) => group.rows.every((row) => row.orderId === "PI-B")), "order number");
  assert.ok(model("q=%E0%B8%9A%E0%B8%B5").groups.every((group) => group.rows.every((row) => row.orderId === "PI-B")), "customer: บี");
  assert.equal(model("q=nothing-like-this").groups.length, 0);
  assert.deepEqual(model("gd=GR&st=late").groups.map((group) => ids(group)), [["a-gr2", "a-gr1"]], "late = every unfinished job of a late order, whatever the job's own state");
  // ตัวนับของชิปคิดหลังค้นหา + แผนก ก่อนกรองสถานะ
  assert.deepEqual(model("gd=GR").counts, { late: 1, risk: 0, progress: 1, todo: 1, done: 0 });
});

test("order view: orders by warehouse due, a row per department with PT and BG on their own overlapping rows, state = worst of late > risk > progress > todo > done", () => {
  const m = model("gv=order");
  assert.deepEqual(m.groups.map((group) => group.id), ["order:PI-A", "order:PI-B"], "by the order the engine sorted (warehouse due)");
  const a = m.groups[0];
  assert.deepEqual(a.rows.map((row) => row.dept), ["RB", "QA", "GR", "BG", "WH"], "flow order; PT (done) is hidden by default");
  const gr = a.rows.find((row) => row.dept === "GR");
  assert.equal(gr.count, 2);
  assert.equal(gr.state, "late", "late wins over progress");
  assert.equal(gr.start, NOW, "earliest start of the department's jobs");
  assert.equal(gr.finish, NOW + 4 * DAY, "latest finish");
  assert.equal(gr.source, "fallback", "one job without a standard time makes the row an estimate");
  assert.ok(Math.abs(gr.progress - 0.2) < 1e-9, "progress weighted by planned quantity: (0·100 + 0.4·100) ÷ 200");
  const b = m.groups[1];
  const pt = b.rows.find((row) => row.dept === "PT");
  const bg = b.rows.find((row) => row.dept === "BG");
  assert.ok(pt.start < bg.finish && bg.start < pt.finish, "PT and BG overlap in time on separate rows");
  assert.equal(b.state, "progress");
  assert.equal(a.state, "late");
  assert.equal(G.worstState(["done", "todo", "risk", "progress"]), "risk");
  assert.equal(G.worstState(["done", "done"]), "done");
  assert.equal(G.worstState([]), "done");
  // ใบที่แถวถูกกรองหมดจะหายไป · ตัวกรองแผนกใช้ในมุมมองใบด้วย
  assert.deepEqual(model("gv=order&gd=PT").groups.map((group) => group.id), ["order:PI-B"]);
  assert.deepEqual(model("gv=order&gd=PT&st=done").groups.map((group) => group.id), ["order:PI-A"]);
  // ตัวนับชิปในมุมมองใบนับแถวแผนก · ช้านับใบ
  assert.equal(m.counts.late, 1, "one late order, whatever the number of its rows");
  assert.equal(m.counts.risk + m.counts.progress + m.counts.todo + m.counts.done, 7, "the others are counted per row, not per job");
});

test("groups start open when the rows are few; with more than 150 rows only the first group (or the module's own department) starts open", () => {
  const m = model();
  assert.equal(G.defaultOpen(m).size, m.groups.length);
  const big = { rows: 151, groups: [{ id: "dept:RB", dept: "RB" }, { id: "dept:GR", dept: "GR" }, { id: "dept:PK", dept: "PK" }] };
  assert.deepEqual([...G.defaultOpen(big, {})], ["dept:RB"], "PP: the first group");
  assert.deepEqual([...G.defaultOpen(big, { dept: "GR" })], ["dept:GR"], "a department module: its own department");
  assert.deepEqual([...G.defaultOpen({ rows: 150, groups: big.groups })].length, 3);
});

test("popup text: each source and reason, the quantities with their unit, dates in Thai Buddhist era and the state in words", () => {
  const m = model("st=late,risk,progress,todo,done");
  const find = (id) => m.groups.flatMap((group) => group.rows).find((row) => row.id === id);
  const view = (row) => G.popupModel(row, m, LABELS, rules.UOMS, P.FALLBACK_DAYS);
  const text = (row) => JSON.stringify(view(row).lines.map(([label, value]) => `${label}: ${value}`));
  const standard = view(find("a-gr1"));
  assert.equal(standard.title, "ลูกค้า เอ · PI-A", "customer first, like every other label");
  assert.equal(standard.subtitle, "SE-1 ชิ้นยางหนึ่ง");
  assert.ok(standard.lines.some(([label, value]) => label === "เวลาแผน" && value === "คำนวณจากเวลามาตรฐาน"));
  assert.ok(standard.lines.some(([label, value]) => label === "จำนวน" && value === "แผน 100 · ทำแล้ว 0 · ของเสีย 0 ชิ้น"));
  assert.ok(standard.lines.some(([label, value]) => label === "แผนก" && value === LABELS.dept.GR));
  assert.match(standard.lines.find(([label]) => label === "แผน")[1], /^1 ธ\.ค\. 2569 09:00 – 4 ธ\.ค\. 2569 09:00$/);
  assert.equal(standard.lines.find(([label]) => label === "กำหนดเสร็จของแผนก")[1], "2 ธ.ค. 2569");
  assert.equal(standard.lines.find(([label]) => label === "กำหนดส่งเข้าคลัง")[1], "3 ธ.ค. 2569");
  assert.equal(standard.lines.find(([label]) => label === "สถานะ")[1], "ช้ากว่ากำหนดส่งเข้าคลัง 3 วัน");
  // ใช้เวลาสำรอง
  assert.ok(text(find("a-gr2")).includes(`${G.FALLBACK_NOTE} — ใช้ ${P.FALLBACK_DAYS.GR} วันทำการตามค่าตั้งต้น (ยังไม่ได้ตั้งเป้าชิ้น/ชม.)`));
  for (const [reason, words] of [["no-target", "ยังไม่ได้ตั้งเป้าชิ้น/ชม."], ["no-standard", "ยังไม่ได้ตั้งเวลามาตรฐานของสูตรยาง"], ["no-recipe", "ยังไม่ได้ผูกสูตรยาง"], ["no-weight", "ยังไม่รู้น้ำหนักต่อหน่วย"]]) {
    const row = { ...find("a-rb"), stages: [{ ...find("a-rb").stages[0], reason }], source: "fallback" };
    assert.equal(G.sourceText(row.stages[0], { RB: 4 }), `ยังไม่มีเวลามาตรฐาน — ใช้ 4 วันทำการตามค่าตั้งต้น (${words})`, reason);
  }
  // no-access: งานอาจมีเวลามาตรฐานอยู่จริง แต่บัญชีนี้อ่านไม่ได้ = ประมาณ ไม่ใช่ "ยังไม่มี"
  assert.equal(G.sourceText(find("a-rb").stages[0], { RB: 4 }), "ประมาณจากค่าตั้งต้น 4 วันทำการ — บัญชีนี้อ่านสูตรยางและเวลามาตรฐานของ RB ไม่ได้ แผนของ RB และแผนกถัดไปอาจต่างจากที่ฝ่ายวางแผนเห็น");
  assert.equal(G.REASON_TEXT["no-access"], "บัญชีนี้อ่านสูตรยางและเวลามาตรฐานของ RB ไม่ได้");
  assert.doesNotMatch(G.sourceText(find("a-rb").stages[0], { RB: 4 }), /ยังไม่มีเวลามาตรฐาน/);
  assert.ok(text(find("QA:PI-A")).includes("กำหนดเป็นจำนวนวันคงที่ของแผนก"), "fixed-day stages");
  assert.ok(text(find("QA:PI-A")).includes("พักยาง: 4 วัน"), "the rubber rest of QA");
  assert.equal(view(find("QA:PI-A")).lines.some(([label]) => label === "จำนวน"), false, "a synthetic stage has no quantities");
  // สถานะเป็นคำ
  assert.equal(view(find("a-gr2")).lines.find(([label]) => label === "สถานะ")[1], "กำลังทำ 40%");
  assert.equal(view(find("a-bg")).lines.find(([label]) => label === "สถานะ")[1], "เสี่ยง · ใบนี้ช้ากว่ากำหนดส่งเข้าคลัง 3 วัน · พักงานไว้", "risk while the order is late, and on hold");
  assert.equal(G.stateWords({ state: "risk", progress: 0 }, { late: false, daysLate: 0 }), "เสี่ยง · เลยกำหนดเสร็จของแผนก", "risk while the order is still on time");
  assert.equal(view(find("a-pt")).lines.find(([label]) => label === "สถานะ")[1], "เสร็จแล้ว");
  assert.ok(view(find("a-pt")).lines.some(([label, value]) => label === "ทำจริง" && value.includes("เริ่ม") && value.includes("เสร็จ")), "actual start and finish when known");
  assert.equal(view(find("b-gr")).lines.find(([label]) => label === "สถานะ")[1], "ยังไม่เริ่ม");
  // แถวรวมของแผนก และหัวใบ
  const order = model("gv=order");
  const agg = order.groups[0].rows.find((row) => row.dept === "GR");
  const aggView = G.popupModel(agg, order, LABELS, rules.UOMS, P.FALLBACK_DAYS);
  assert.ok(aggView.lines.some(([label, value]) => label === "งานในแผนก" && value === "2 งาน"));
  assert.ok(aggView.lines.some(([label, value]) => label === "เวลาแผน" && value.includes("1 งานจาก 2")), "how many of the department's jobs are estimates");
  const head = G.popupModel({ kind: "order", orderId: "PI-A", start: NOW, finish: NOW + 6 * DAY, state: "late", stages: [] }, order, LABELS, rules.UOMS, P.FALLBACK_DAYS);
  assert.equal(head.title, "ลูกค้า เอ · PI-A");
  assert.equal(head.lines.find(([label]) => label === "สถานะ")[1], "ช้ากว่ากำหนดส่งเข้าคลัง 3 วัน");
  // HTML ของ popup: ทุกค่าผ่าน escapeHtml
  const xss = G.popupHtml({ title: "<img src=x onerror=alert(1)>", subtitle: "", lines: [["a", "<b>"]] });
  assert.doesNotMatch(xss, /<img|<b>/);
  assert.match(xss, /data-gantt-close/);
});

// ---------- โครง HTML ----------
const rawCtx = (query = "", data = {}) => ({ data, rules, now: NOW, params: new URLSearchParams(query), pageUrl: (extra) => `#/pp?${new URLSearchParams(Object.entries({ p: "gantt", ...extra }).filter(([, value]) => value)).toString()}` });
const ctxOf = (query = "", data = {}) => rawCtx(asDept(query), data);
function fixtureData(n = 3) {
  const orders = [];
  const jobs = [];
  for (let i = 0; i < n; i += 1) {
    const id = `PI-${String(i + 1).padStart(4, "0")}`;
    orders.push({ id, customer: `ลูกค้า ${i % 7}`, whDue: NOW + (10 + (i % 25)) * DAY, orderedAt: NOW - 5 * DAY, status: i % 2 ? "in_progress" : "released" });
    for (const dept of ["GR", "PT", "BG"]) jobs.push({ id: `${id}-${dept}`, orderId: id, dept, itemCode: `${dept}-ITEM`, name: `${dept} งาน`, kind: dept === "GR" ? "SE" : dept, uom: "pcs", qtyPlanned: 100, qtyDone: i % 3 === 0 ? 30 : 0, qtyReject: 0, status: i % 3 === 0 ? "in_progress" : "queued", dueAt: NOW + 12 * DAY, createdAt: NOW - 4 * DAY, reports: [] });
  }
  return { orders, jobs, items: [], boms: [], compounds: [], grConfig: [], grPlans: [], grRecords: [], grHandovers: [] };
}

test("html: the toolbar is a view switch, zoom switch, today, search, department select and the state chips that carry the counts and aria-pressed", () => {
  const { html } = G.render(ctxOf("", fixtureData(4)), { dept: null });
  assert.match(html, /^<section class="gantt" data-gantt-ui /);
  for (const label of ["ตามแผนก", "ตามใบสั่งผลิต", "วัน", "สัปดาห์", "วันนี้"]) assert.ok(html.includes(`>${label}</button>`), label);
  assert.match(html, /<input class="input" id="gantt-q" type="search"/);
  assert.match(html, /<select class="select" data-gantt-dept/);
  for (const label of ["ช้ากว่ากำหนด", "เสี่ยง", "กำลังทำ", "ยังไม่เริ่ม", "เสร็จแล้ว"]) assert.match(html, new RegExp(`aria-pressed="(true|false)"[^>]*>(<i class="gantt-dot" aria-hidden="true"></i>)?${label}( <span class="gantt-count">\\d+ (ใบ|แท่ง)</span>)?</button>`), label);
  assert.match(html, /<i class="gantt-dot" aria-hidden="true"><\/i>ช้ากว่ากำหนด <span class="gantt-count">\d+ ใบ<\/span>/, "late counts orders and says so; the only chip with a border sample");
  assert.match(html, />เสี่ยง <span class="gantt-count">\d+ แท่ง<\/span>/, "risk counts bars and says so");
  assert.match(html, /gantt-chip is-done"[^>]*aria-pressed="false"/, "done is off by default");
  assert.match(html, /gantt-chip is-todo active"[^>]*aria-pressed="true"/);
  assert.equal((html.match(/gantt-count/g) ?? []).length, 2, "only the two counts someone acts on are printed (the rest is in the chip's title)");
  assert.equal((html.match(/gantt-dot/g) ?? []).length, 1);
  assert.ok(html.includes('data-gantt-go="#/pp?p=gantt&amp;gv=order"'), "links keep the state in the URL");
  assert.match(html, /<option value="" selected>ทุกแผนก<\/option>/);
  assert.ok(html.includes(`<option value="GR">${rules.DEPT_LABEL.GR}</option>`));
});

test("html: bars are buttons inside their own wrapper with aria-expanded (the shared popup rule), each with an accessible name; fallback bars carry the visible note; no blur or focusout", () => {
  const { html } = G.render(ctxOf("gz=day", fixtureData(3)), { dept: null });
  const wraps = html.match(/<span class="gantt-bar-wrap"[^>]*><button[^>]*><\/button><\/span>|<span class="gantt-bar-wrap"[^>]*><button[^>]*>.*?<\/button><\/span>/g) ?? [];
  assert.ok(wraps.length >= 9, `a wrapper per bar (${wraps.length})`);
  for (const wrap of wraps) {
    assert.match(wrap, /<button type="button" class="gantt-bar [^"]*"[^>]*aria-expanded="false" aria-haspopup="dialog" aria-label="[^"]+" title="[^"]+"/);
    assert.equal((wrap.match(/aria-expanded/g) ?? []).length, 1, "the wrapper holds exactly one trigger, so popup.parentElement.querySelector('[aria-expanded]') finds this bar");
  }
  assert.ok(wraps.some((wrap) => wrap.includes("is-fallback") && wrap.includes(G.FALLBACK_NOTE)), "an estimate says so in its title");
  assert.doesNotMatch(html, /onblur|onfocusout|focusout|\sblur/i);
  assert.doesNotMatch(html, /<script|javascript:|onerror=/i);
  assert.match(html, /<div class="gantt-scroll" data-gantt-scroll tabindex="0" role="region" aria-label="[^"]+"/);
  const source = fs.readFileSync("modules/gantt-pages.js", "utf8");
  assert.doesNotMatch(source, /addEventListener\(\s*["'](blur|focusout)["']/, "popups are never closed from blur / focusout");
  assert.match(source, /setAttribute\("data-popup", ""\)/, "the popup is marked data-popup for the shared closePopup rule");
});

test("html: the order view draws the whole span and a warehouse-due marker on the group row; the department view draws a due tick on each job", () => {
  const data = fixtureData(2);
  const orderView = G.render(ctxOf("gv=order", data), { dept: null }).html;
  assert.match(orderView, /class="gantt-bar is-span /);
  assert.match(orderView, /<span class="gantt-whdue" style="left:[\d.]+px" role="img" aria-label="กำหนดส่งเข้าคลัง \d+ [^"]+" title="กำหนดส่งเข้าคลัง/);
  assert.match(orderView, /data-gantt-bar="agg"/);
  const deptView = G.render(ctxOf("", data), { dept: null }).html;
  assert.match(deptView, /<span class="gantt-due" style="left:[\d.]+px" title="กำหนดเสร็จของแผนก \d+ /);
  assert.doesNotMatch(deptView, /gantt-whdue/);
  // แผนก = ตัวกรองตั้งต้นของโมดูลแผนก
  const gr = G.render(ctxOf("", data), { dept: "GR" }).html;
  assert.match(gr, /<option value="GR" selected>/);
  assert.ok(!gr.includes('data-gantt-group="dept:PT"'));
});

test("html: an empty or fully filtered schedule shows one plain line and no chart; collapsed groups do not render their rows", () => {
  const none = G.render(ctxOf("", { orders: [], jobs: [] }), { dept: null }).html;
  assert.match(none, /<p class="gantt-empty" role="status">ยังไม่มีใบสั่งผลิตที่ปล่อยผลิตหรือกำลังผลิต<\/p>/);
  assert.doesNotMatch(none, /gantt-scroll/);
  const filtered = G.render(ctxOf("q=zzzz-nothing", fixtureData(2)), { dept: null }).html;
  assert.match(filtered, /ไม่มีงานที่ตรงกับตัวกรอง/);
  assert.match(filtered, /class="gantt-toolbar"/, "the filters stay so they can be changed");
  // กลุ่มที่พับไม่วาดแถวลูก
  const m = G.buildModel({ result: fixture(), items: ITEMS, labels: LABELS, filters: filters("") });
  const layout = { range: G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW), dayPx: 36, zoom: "day", holidays: new Set(), now: NOW };
  const open = G.rowsHtml(m, layout, LABELS, () => true);
  const closed = G.rowsHtml(m, layout, LABELS, (id) => id !== "dept:GR");
  assert.ok(open.includes("a-gr1") || open.includes("SE-1"));
  assert.equal((closed.match(/aria-expanded="false"/g) ?? []).length >= 1, true, "the collapsed group says so");
  const jobRows = (html) => (html.match(/class="gantt-row[ "](?!is-group)/g) ?? []).length;
  assert.ok(jobRows(closed) < jobRows(open), "its rows are not rendered");
});

test("volume: ~600 rows render fast with one row element and one bar per job and no per-day cells in the rows; a long list starts with only its first group open", () => {
  // ตั้งเป้าเร็วให้งานทุกชิ้นสั้น: ไม่ใช้เวลาสำรอง (2 วันทำการต่องาน ต่อคิวเดียว 200 ใบจะยาวเกินช่วงที่วาด 370 วัน แท่งท้ายๆ ไม่ถูกวาด)
  const data = fixtureData(200); // 600 งาน GR / PT / BG + ช่วงสังเคราะห์
  data.grConfig = ["GR", "PT", "BG"].map((dept) => { const config = rules.grConfig({}, dept); return { dept, steps: config.steps, reasons: config.reasons, targets: [{ itemCode: `${dept}-ITEM`, stepCode: config.steps[0].code, perHour: 1000, people: 1 }] }; });
  const query = "st=late,risk,progress,todo,done&gz=day";
  const started = Date.now();
  const { html } = G.render(ctxOf(query, data), { dept: null });
  const result = P.buildSchedule(G.engineInput({ data, rules, now: NOW, holidays: new Set() }));
  const all = G.buildModel({ result, items: [], labels: LABELS, filters: filters(query) });
  const layout = { range: G.rangeOf(result.horizon, NOW), dayPx: 36, zoom: "day", holidays: new Set(), now: NOW };
  const body = G.rowsHtml(all, layout, LABELS, () => true);
  const elapsed = Date.now() - started;
  const rowCount = (body.match(/class="gantt-row[ "]/g) ?? []).length;
  const bars = (body.match(/class="gantt-bar /g) ?? []).length;
  assert.ok(all.rows >= 600, `child rows ${all.rows}`);
  assert.equal(rowCount, all.rows + all.groups.length, "one row element per job plus one per group");
  assert.equal(bars, all.rows, "one bar per job");
  assert.equal((body.match(/gantt-day/g) ?? []).length, 0, "day cells exist only in the sticky header");
  const tags = (body.match(/<[a-z]/g) ?? []).length;
  assert.ok(tags / rowCount < 14, `about ten elements per row (${(tags / rowCount).toFixed(1)})`);
  assert.ok(body.length < 3.5 * 1024 * 1024, `rows ${body.length} bytes`);
  assert.ok(elapsed < 3000, `built and drawn in ${elapsed} ms`);
  // หน้าจริง: เกิน 150 แถว = เปิดแค่กลุ่มแรก (ที่เหลือพับ ไม่วางแถวลูก)
  const drawn = html.slice(html.indexOf("data-gantt-rows"));
  const drawnRows = (drawn.match(/class="gantt-row[ "]/g) ?? []).length;
  assert.equal((html.match(/data-gantt-group="[^"]+" aria-expanded="true"/g) ?? []).length, 1, "only the first group is open");
  assert.ok(drawnRows < all.rows / 2, `a long list draws ${drawnRows} of ${all.rows + all.groups.length} rows`);
  // ซูมสัปดาห์: แคบลงแต่ยังไม่มีเซลล์ต่อวันในแถว
  const week = G.render(ctxOf("gz=week&gv=order", data), { dept: null }).html;
  assert.equal((week.slice(week.indexOf("data-gantt-rows")).match(/gantt-day/g) ?? []).length, 0);
});

test("the demo seed (buildSeed gantt: true) schedules every source and every state, with one order clearly late and a PT and BG overlap", () => {
  const data = seed.buildSeed(NOW, { costTargets: true, gantt: true });
  const base = seed.buildSeed(NOW, { costTargets: true });
  assert.equal(base.orders.some((order) => order.id.startsWith("DEMO-G")), false, "without the flag the demo is unchanged");
  const live = data.orders.filter((order) => ["released", "in_progress"].includes(order.status));
  assert.ok(live.length >= 8, `${live.length} live orders`);
  assert.ok(new Set(live.map((order) => order.customer)).size >= 5, "different customers");
  const dueDays = live.map((order) => (order.whDue - NOW) / DAY);
  assert.ok(Math.min(...dueDays) <= 5 && Math.max(...dueDays) >= 30, "whDue from a few days to about five weeks");
  const configs = ["GR", "PT", "BG", "PK"].map((dept) => rules.grConfig(data, dept));
  const input = (extra = {}) => ({ now: NOW, orders: data.orders, jobs: data.jobs, holidays: [], grConfig: configs, grPlans: data.grPlans, grRecords: data.grRecords, grHandovers: data.grHandovers, items: data.items, boms: data.boms, compounds: data.compounds, ...extra });
  // เวลามาตรฐาน RB ของฮูล่า (เหมือน harness): สูตรของ DM02 ที่ผูก RC-NBR-OR02
  const steps = (minutes, workers) => ["prep", "mix1", "mix2", "mix3", "extrusion", "curing", "finishing"].map((step, index) => ({ step, minutes: minutes[index], workers: workers[index] }));
  const standards = [{ id: "s", productCode: "OR-4030", effectiveFrom: "2026-01-01", steps: steps([10, 5, 4, 0, 30, 40, 20], [2, 2, 2, 0, 2, 1, 3]) }];
  const rfRules = require("../../modules/rubberflow-rules.js");
  const rfActions = require("../../modules/rubberflow-actions.js");
  globalThis.MNP_RUBBERFLOW_RULES = rfRules;
  globalThis.MNP_RUBBERFLOW_ACTIONS = rfActions;
  const recipes = require("../../modules/rubberflow-seed.js").buildSeed(NOW).recipes;
  const result = P.buildSchedule(input({ recipes, standards }));
  for (const source of ["standard", "fallback", "fixed"]) assert.ok(result.stages.some((item) => item.source === source), `source ${source}`);
  for (const state of ["late", "risk", "progress", "todo", "done"]) assert.ok(result.stages.some((item) => item.state === state), `state ${state}`);
  assert.ok(result.stages.some((item) => item.dept === "RB" && item.source === "standard"), "RB computed from a recipe and a station standard");
  assert.ok(result.stages.some((item) => item.dept === "RB" && item.source === "fallback" && item.reason === "no-standard"), "RB without a standard");
  assert.ok(result.stages.some((item) => item.hold), "a job on hold");
  assert.ok(result.stages.some((item) => item.dept === "GR" && item.source === "standard"), "GR with a target");
  const late = result.orders.filter((order) => order.late);
  assert.ok(late.length >= 1 && late.some((order) => order.id === "DEMO-G01"), "one order is clearly late");
  const risk = result.orders.find((order) => order.id === "DEMO-G02");
  assert.equal(risk.late, false);
  assert.ok(result.stages.some((item) => item.orderId === "DEMO-G02" && item.state === "risk" && item.lateDept), "at risk: a department past its due while the order is on time");
  const overlap = result.stages.filter((item) => item.orderId === "DEMO-G03" && ["PT", "BG"].includes(item.dept));
  const pt = overlap.find((item) => item.dept === "PT");
  const bg = overlap.find((item) => item.dept === "BG");
  assert.ok(pt && bg && pt.plannedStart < bg.plannedFinish && bg.plannedStart < pt.plannedFinish, "PT and BG overlap in one order");
  assert.ok(data.grRecords.length > 0 && data.grHandovers.length > 0, "daily records and a hand-over");
  assert.ok(data.jobs.some((job) => job.status === "done" && job.doneAt), "a done job with doneAt");
  // บัญชีที่อ่านไม่ได้ (recipes / standards = null): งาน RB ทุกงานใช้เวลาสำรอง "no-access"
  const blind = P.buildSchedule(input({ recipes: null, standards: null }));
  assert.ok(blind.stages.filter((item) => item.dept === "RB").every((item) => item.source === "fallback" && item.reason === "no-access"));
  // และหน้าวาดได้ครบจากชุดนี้ทั้งสองมุมมอง
  for (const query of ["", "gv=order", "gz=week", "st=late,risk,progress,todo,done"]) {
    const html = G.render({ ...ctxOf(query, data), now: NOW }, { dept: null }).html;
    assert.match(html, /class="gantt-bar /, query);
    assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, query);
  }
});


test("no-access wording: the bar, its accessible name, the department row and the order popup call it an estimate, never 'no standard time yet'", () => {
  const m = model("st=late,risk,progress,todo,done");
  const rb = m.groups.flatMap((group) => group.rows).find((row) => row.id === "a-rb");
  assert.match(G.rowTitle(rb, m, LABELS), /a-rb|PI-A/);
  const html = G.rowsHtml(m, { range: G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW), dayPx: 36, zoom: "day", holidays: new Set(), now: NOW }, LABELS, () => true);
  const bar = (id) => html.match(new RegExp(`<button[^>]*data-id="${id}"[^>]*>`))[0];
  const rbBar = bar("a-rb");
  assert.match(rbBar, /aria-label="[^"]*ประมาณจากค่าตั้งต้น"/);
  assert.match(rbBar, /title="[^"]*· ประมาณจากค่าตั้งต้น"/);
  assert.doesNotMatch(rbBar, /ยังไม่มีเวลามาตรฐาน/);
  assert.match(bar("a-gr2"), /aria-label="[^"]*ยังไม่มีเวลามาตรฐาน"/, "other reasons keep the old note");
  // มุมมองใบ: แถวรวมของ RB (ทั้งหมด no-access) และแถวรวมของ GR (no-target)
  const order = model("gv=order&st=late,risk,progress,todo,done");
  const agg = (dept) => order.groups[0].rows.find((row) => row.dept === dept);
  const orderHtml = G.rowsHtml(order, { range: G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW), dayPx: 36, zoom: "day", holidays: new Set(), now: NOW }, LABELS, () => true);
  const aggBar = (dept) => orderHtml.match(new RegExp(`<button[^>]*data-gantt-bar="agg" data-id="PI-A" data-dept="${dept}"[^>]*>`))[0];
  assert.match(aggBar("RB"), /aria-label="[^"]*ประมาณจากค่าตั้งต้น"/);
  assert.doesNotMatch(aggBar("RB"), /ยังไม่มีเวลามาตรฐาน/);
  assert.match(aggBar("GR"), /aria-label="[^"]*ยังไม่มีเวลามาตรฐาน"/);
  const aggText = (row) => G.popupModel(row, order, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.find(([label]) => label === "เวลาแผน")[1];
  assert.equal(aggText(agg("RB")), "1 งานจาก 1 ประมาณจากค่าตั้งต้น — บัญชีนี้อ่านสูตรยางและเวลามาตรฐานของ RB ไม่ได้ แผนของ RB และแผนกถัดไปอาจต่างจากที่ฝ่ายวางแผนเห็น");
  assert.match(aggText(agg("GR")), /^1 งานจาก 2 ยังไม่มีเวลามาตรฐาน — ใช้ค่าตั้งต้น$/);
  // popup ของใบ: นับ no-access แยกจาก "ยังไม่มีเวลามาตรฐาน"
  const head = (orderRow) => G.popupModel({ kind: "order", orderId: orderRow, start: NOW, finish: NOW + DAY, state: "late", stages: [] }, order, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.find(([label]) => label === "เวลาแผน")[1];
  assert.equal(head("PI-A"), "บางงานยังไม่มีเวลามาตรฐาน — ใช้ค่าตั้งต้น · บางงานของ RB ประมาณจากค่าตั้งต้น — บัญชีนี้อ่านสูตรยางและเวลามาตรฐานของ RB ไม่ได้");
  // ใบที่มีแต่ no-access
  const only = fixture();
  only.stages = only.stages.filter((item) => item.id !== "a-gr2");
  only.orders[0].stageIds = only.orders[0].stageIds.filter((id) => id !== "a-gr2");
  const onlyModel = G.buildModel({ result: only, items: ITEMS, labels: LABELS, filters: filters("gv=order&st=late,risk,progress,todo,done") });
  assert.equal(G.popupModel({ kind: "order", orderId: "PI-A", start: NOW, finish: NOW + DAY, state: "late", stages: [] }, onlyModel, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.find(([label]) => label === "เวลาแผน")[1],
    "บางงานของ RB ประมาณจากค่าตั้งต้น — บัญชีนี้อ่านสูตรยางและเวลามาตรฐานของ RB ไม่ได้");
});

test("html: a job row in the department view has two single-line rows (customer, then item code · order), the full text in title; department rows of the order view stay one line", () => {
  const m = model("st=late,risk,progress,todo,done");
  const layout = { range: G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW), dayPx: 36, zoom: "day", holidays: new Set(), now: NOW };
  const html = G.rowsHtml(m, layout, LABELS, () => true);
  // กติกาเจ้าของ 2026-12-10 (Sheet ของเจ้าของ): บรรทัดบน = ลูกค้า · บรรทัดล่าง = รหัสสินค้า · เลขใบ
  assert.ok(html.includes('<div class="gantt-row is-two"><div class="gantt-label is-two" title="ลูกค้า เอ · PI-A · SE-1 ชิ้นยางหนึ่ง"><span class="gantt-label-text">ลูกค้า เอ</span><span class="gantt-label-sub">SE-1 · PI-A</span></div>'));
  // ช่วงสังเคราะห์ (SR / QA / WH): บรรทัดบน = ลูกค้า · บรรทัดล่าง = เลขใบ · ชื่อช่วง (หัวกลุ่มบอกแผนกอยู่แล้ว)
  assert.ok(html.includes('<span class="gantt-label-text">ลูกค้า เอ</span><span class="gantt-label-sub">PI-A · พักยางและปล่อยล็อต</span>'), "a synthetic stage: customer, then order number · stage name");
  const qaRow = m.groups.find((group) => group.id === "dept:QA").rows[0];
  assert.deepEqual(G.rowLabelParts(qaRow, m, LABELS), { main: "ลูกค้า เอ", sub: "PI-A · พักยางและปล่อยล็อต" });
  assert.equal(G.rowLabel(qaRow, m, LABELS), "ลูกค้า เอ · PI-A · พักยางและปล่อยล็อต");
  const grRow = m.groups.find((group) => group.id === "dept:GR").rows[0];
  assert.deepEqual(G.rowLabelParts(grRow, m, LABELS), { main: "ลูกค้า เอ", sub: "SE-2 · PI-A" });
  assert.equal(G.rowLabel(grRow, m, LABELS), "ลูกค้า เอ · SE-2 · PI-A", "the one-line text keeps the same order as the two lines");
  // ใบที่ไม่มีลูกค้า: เลขใบขึ้นบรรทัดบน ไม่ซ้ำในบรรทัดล่าง
  const nameless = { ...m, orderById: new Map([...m.orderById].map(([id, order]) => [id, { ...order, customer: "" }])) };
  assert.deepEqual(G.rowLabelParts(grRow, nameless, LABELS), { main: "PI-A", sub: "SE-2" });
  assert.deepEqual(G.rowLabelParts(qaRow, nameless, LABELS), { main: "PI-A", sub: "พักยางและปล่อยล็อต" });
  const order = model("gv=order&st=late,risk,progress,todo,done");
  const orderHtml = G.rowsHtml(order, layout, LABELS, () => true);
  assert.ok(orderHtml.includes(`<div class="gantt-row"><div class="gantt-label" title="${LABELS.dept.GR} · 2 งาน"><span class="gantt-label-text">${LABELS.dept.GR} (2)</span></div>`));
  assert.doesNotMatch(orderHtml, /gantt-label-sub|is-two/);
  const css = fs.readFileSync("styles.css", "utf8");
  assert.match(css, /\.gantt-row\.is-two \{ height: var\(--gantt-row-two, 40px\); \}/, "two lines need a taller row (still 32 px or more)");
  assert.match(css, /\.gantt-label-text, \.gantt-label-sub \{[^}]*text-overflow: ellipsis; white-space: nowrap;/, "each line is single-line with an ellipsis");
  assert.match(css, /\.gantt-row\.is-two \.gantt-bar-wrap \{ top: 7px; bottom: 7px; \}/, "the bar stays vertically centred");
});

test("async data (holidays, cost data) arriving later repaints the page only when no detail popup is open", async () => {
  const saved = { renderRoute: globalThis.renderRoute, currentRoute: globalThis.currentRoute, document: globalThis.document, W: globalThis.MNP_WORKING_TIME };
  let renders = 0;
  let popupOpen = true;
  globalThis.renderRoute = () => { renders += 1; };
  globalThis.currentRoute = () => ({ path: "pp" });
  globalThis.document = { querySelector: (selector) => (popupOpen && selector === "[data-gantt-ui] [data-popup]:not([hidden])" ? {} : null) };
  globalThis.MNP_WORKING_TIME = { holidays: () => new Set(), loadHolidays: async () => new Set(["2026-12-01"]) };
  try {
    G.render(ctxOf("", fixtureData(2)), { dept: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(renders, 0, "an open popup is not closed by the late data");
    popupOpen = false;
    G.render(ctxOf("", fixtureData(2)), { dept: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(renders, 1, "without a popup the page repaints with the new holidays");
  } finally {
    for (const [name, value] of [["renderRoute", saved.renderRoute], ["currentRoute", saved.currentRoute], ["document", saved.document], ["MNP_WORKING_TIME", saved.W]]) {
      if (value === undefined) delete globalThis[name]; else globalThis[name] = value;
    }
  }
});

test("phase 4 M1: late data reached from the SA pages (orderForecast) never repaints over an open dialog or a form being typed", async () => {
  const saved = { renderRoute: globalThis.renderRoute, currentRoute: globalThis.currentRoute, document: globalThis.document, W: globalThis.MNP_WORKING_TIME, BOM: globalThis.MNP_BOM };
  let renders = 0;
  let dialogOpen = true;
  let editing = false;
  let holidaySize = 1;
  globalThis.renderRoute = () => { renders += 1; };
  globalThis.currentRoute = () => ({ path: "sa" });
  globalThis.document = { querySelector: (selector) => (dialogOpen && selector === "dialog[open]" ? {} : null) };
  globalThis.MNP_BOM = { isEditing: () => editing };
  globalThis.MNP_WORKING_TIME = { holidays: () => new Set(), loadHolidays: async () => new Set(Array.from({ length: holidaySize }, (_, index) => `2026-12-0${index + 1}`)) };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  try {
    G.orderForecast(ctxOf("", fixtureData(2)));
    await settle();
    assert.equal(renders, 0, "an open dialog (the cancel-reason dialog on #/sa?order=…) is not wiped");
    dialogOpen = false;
    editing = true;
    holidaySize = 2;
    G.orderForecast(ctxOf("", fixtureData(2)));
    await settle();
    assert.equal(renders, 0, "a form being typed (MNP_BOM.isEditing) is not wiped");
    editing = false;
    holidaySize = 3;
    G.orderForecast(ctxOf("", fixtureData(2)));
    await settle();
    assert.equal(renders, 1, "with nothing open the page repaints with the new data");
  } finally {
    for (const [name, value] of [["renderRoute", saved.renderRoute], ["currentRoute", saved.currentRoute], ["document", saved.document], ["MNP_WORKING_TIME", saved.W], ["MNP_BOM", saved.BOM]]) {
      if (value === undefined) delete globalThis[name]; else globalThis[name] = value;
    }
  }
});

// ---------- DOM จำลองเล็กๆ: popup / เลื่อน / คลิกที่ bind ผูก ----------
function fakeDom() {
  const make = (tag = "div") => {
    const el = {
      tag, children: [], parentElement: null, attrs: new Map(), listeners: {}, style: {}, hidden: false, innerHTML: "", className: "",
      classList: { set: new Set(), toggle(name, on) { if (on) this.set.add(name); else this.set.delete(name); }, contains(name) { return this.set.has(name); }, add(name) { this.set.add(name); }, remove(name) { this.set.delete(name); } },
      setAttribute(name, value) { this.attrs.set(name, String(value)); }, getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; },
      hasAttribute(name) { return this.attrs.has(name); }, removeAttribute(name) { this.attrs.delete(name); },
      appendChild(child) { child.parentElement = this; this.children.push(child); return child; },
      addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler); },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
      querySelectorAll(selector) {
        const found = [];
        const visit = (node) => { for (const child of node.children) { if (matches(child, selector)) found.push(child); visit(child); } };
        visit(this);
        return found;
      },
      closest(selector) { for (let node = el; node; node = node.parentElement) if (matches(node, selector)) return node; return null; },
      focus() { el.focused = true; }, getBoundingClientRect: () => ({ left: 100, top: 100, right: 150, bottom: 130 }),
      offsetWidth: 340, offsetHeight: 200,
    };
    return el;
  };
  const matches = (node, selector) => selector.split(",").map((part) => part.trim()).some((part) => {
    const popup = /^\[data-popup\](:not\(\[hidden\]\))?$/.exec(part);
    if (popup) return node.hasAttribute("data-popup") && (!popup[1] || !node.hidden);
    // .คลาส (จาก classList) · ชื่อแท็ก
    const cls = /^\.([\w-]+)$/.exec(part);
    if (cls) return node.classList.set.has(cls[1]);
    if (/^[a-z]+$/.test(part)) return node.tag === part;
    const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
    return attr ? node.hasAttribute(attr[1]) && (attr[2] === undefined || node.getAttribute(attr[1]) === attr[2]) : false;
  });
  return { make, matches };
}

test("bind: tapping a bar creates a data-popup inside that bar's wrapper, sets aria-expanded and fills the detail; tapping again, Escape and the close button close it; opening another closes the first", () => {
  const { make } = fakeDom();
  const section = make("section");
  section.setAttribute("data-gantt-ui", "");
  const scroller = make();
  scroller.setAttribute("data-gantt-scroll", "");
  scroller.scrollTo = undefined;
  const rowsNode = make();
  rowsNode.setAttribute("data-gantt-rows", "");
  scroller.appendChild(rowsNode);
  section.appendChild(scroller);
  const data = fixtureData(2);
  const built = G.render(ctxOf("", data), { dept: null });
  // เดินตาม html จริงเพื่อหา id ของแท่ง แล้วสร้างปุ่มจำลองสองปุ่มในกรอบของมันเอง
  const ids = [...built.html.matchAll(/data-gantt-bar="stage" data-id="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(ids.length >= 2);
  const bars = ids.slice(0, 2).map((id) => {
    const wrap = make("span");
    const bar = make("button");
    bar.setAttribute("data-gantt-bar", "stage");
    bar.setAttribute("data-id", id);
    bar.setAttribute("aria-expanded", "false");
    wrap.appendChild(bar);
    rowsNode.appendChild(wrap);
    return { wrap, bar };
  });
  const created = [];
  globalThis.document = { createElement: () => { const el = make("div"); created.push(el); return el; }, querySelector: () => null };
  globalThis.closePopup = (popup) => { popup.hidden = true; popup.parentElement.querySelector("[aria-expanded]")?.setAttribute("aria-expanded", "false"); };
  try {
    built.bind(section);
    const click = (target) => section.listeners.click.forEach((handler) => handler({ target }));
    const pressTarget = (bar) => bar;
    // เปิดแท่งแรก
    click(pressTarget(bars[0].bar));
    const popup = bars[0].wrap.children.find((child) => child.hasAttribute("data-popup"));
    assert.ok(popup, "the popup lives in the same wrapper as the bar");
    assert.equal(popup.parentElement, bars[0].wrap);
    assert.equal(bars[0].bar.getAttribute("aria-expanded"), "true");
    assert.equal(popup.hidden, false);
    assert.match(popup.innerHTML, /gantt-popup-list/);
    assert.equal(popup.getAttribute("role"), "dialog");
    assert.equal(bars[0].wrap.querySelector("[aria-expanded]"), bars[0].bar, "the shared rule finds this bar as the owner");
    // แตะแท่งเดิมอีกครั้ง = ปิด
    click(pressTarget(bars[0].bar));
    assert.equal(popup.hidden, true);
    assert.equal(bars[0].bar.getAttribute("aria-expanded"), "false");
    // เปิดอีกครั้งใช้ popup เดิม (ไม่สร้างใหม่) แล้ว Esc ปิด
    click(pressTarget(bars[0].bar));
    assert.equal(bars[0].wrap.children.filter((child) => child.hasAttribute("data-popup")).length, 1, "reused, not duplicated");
    section.listeners.keydown.forEach((handler) => handler({ key: "Escape" }));
    assert.equal(popup.hidden, true, "Escape closes");
    assert.equal(bars[0].bar.focused, true, "focus returns to the bar");
    // เปิดแท่งที่สอง ขณะแรกเปิดอยู่: แรกถูกปิด
    click(pressTarget(bars[0].bar));
    click(pressTarget(bars[1].bar));
    assert.equal(popup.hidden, true, "opening another closes the first");
    const second = bars[1].wrap.children.find((child) => child.hasAttribute("data-popup"));
    assert.equal(second.hidden, false);
    // ปุ่มปิดในรายละเอียด
    const closer = make("button");
    closer.setAttribute("data-gantt-close", "");
    second.appendChild(closer);
    click(closer);
    assert.equal(second.hidden, true);
    // แตะที่ว่างในแผนผัง = เลิกเลือกแท่ง (แท่งที่เลือกไม่ค้างในหน่วยความจำไปเทสต์อื่น)
    click(rowsNode);
  } finally {
    delete globalThis.document;
    delete globalThis.closePopup;
  }
});

// ---------- เฟส 2: แก้แผน (สิทธิ์ · ปุ่มเลื่อน · ล็อก · แผนที่เสนอ + ผลกระทบ · ประวัติ · ตัวโหลด) ----------
const D = require("../../modules/gantt-data.js");
const helpers = globalThis.MNP_BOM_ACTIONS.helpers;
const USERS = {
  pp: { id: "u-pp", role: "planner", dept: "PK", roleCode: "staff", name: "ฝ่ายวางแผน" },
  grHead: { id: "u-grh", role: "gr", dept: "GR", roleCode: "assistant_department_manager", name: "หัวหน้า GR" },
  grStaff: { id: "u-gr", role: "gr", dept: "GR", roleCode: "staff", name: "พนักงาน GR" },
  // เฟส 3.1: ผู้แก้เรื่องเครื่องจักรทุกแผนก (ผู้จัดการโรงงาน / ผู้ช่วย / admin) · ผู้จัดการทั่วไปจัดคิวได้ และแก้เรื่องเครื่องจักรได้ตั้งแต่เฟส 4 M1
  fm: { id: "u-fm", role: "manager", dept: "FM", roleCode: "factory_manager", name: "ผู้จัดการโรงงาน" },
  afm: { id: "u-afm", role: "manager", dept: "AF", roleCode: "assistant_factory_manager", name: "ผู้ช่วยผู้จัดการโรงงาน" },
  admin: { id: "u-admin", role: "admin", dept: "AD", roleCode: "admin", name: "ผู้ดูแลระบบ" },
  gm: { id: "u-gm", role: "manager", dept: "GM", roleCode: "general_manager", name: "ผู้จัดการทั่วไป" },
};
const ALL_DEPTS = ["RB", "GR", "PT", "BG", "PK"];
// 5 ใบ งาน GR ใบละงาน (ใบแรกเริ่มแล้ว) · กำหนดส่งเรียงตามเลขใบ
function queueData() {
  const orders = [];
  const jobs = [];
  for (let i = 1; i <= 5; i += 1) {
    const id = `PI-Q${i}`;
    orders.push({ id, customer: `ลูกค้า ${i}`, whDue: NOW + (3 + i) * DAY, orderedAt: NOW - 5 * DAY, status: "released" });
    jobs.push({ id: `J${i}`, orderId: id, dept: "GR", itemCode: `SE-${i}`, name: "", kind: "SE", uom: "pcs", qtyPlanned: 100, qtyDone: i === 1 ? 10 : 0, qtyReject: 0, status: i === 1 ? "in_progress" : "queued", dueAt: null, createdAt: NOW - 4 * DAY, reports: [] });
  }
  return { orders, jobs, items: [], boms: [], compounds: [], grConfig: [], grPlans: [], grRecords: [], grHandovers: [] };
}
const planRow = (jobId, over = {}) => ({ jobId, dept: "GR", rank: null, startNotBefore: null, urgent: false, locked: false, ...over });
// plan = แค่ plans (ทางสำรอง) หรือ { plans, queues } ของ app_gantt_plan (คิวที่รอทำจากฐานข้อมูล)
const scheduleFor = (data, plan) => P.buildSchedule({ ...G.engineInput({ data, rules, now: NOW, holidays: new Set(), plan }) });
// คิวที่ฐานข้อมูลจะส่งสำหรับ queueData() + plans (ทางสำรองของเครื่องคำนวณเท่ากับ private.gantt_queue)
const serverQueues = (plans) => { const result = scheduleFor(queueData(), plans); return Object.fromEntries(ALL_DEPTS.map((dept) => [dept, P.queueOrder(result, dept)])); };
// ตัวโหลดจำลอง (สถานะ ready) ที่หน้าอ่านผ่าน globalThis.MNP_GANTT_DATA
function withPlan(planData, run, status = "ready") {
  const saved = globalThis.MNP_GANTT_DATA;
  globalThis.MNP_GANTT_DATA = { ...D, plan: () => ({ status, data: status === "ready" ? planData : null }), rates: () => ({ status, data: status === "ready" ? { rates: [], missing: [] } : null }), needsPlan: () => false, needsRates: () => false };
  try { return run(); } finally { if (saved === undefined) delete globalThis.MNP_GANTT_DATA; else globalThis.MNP_GANTT_DATA = saved; }
}
const planData = (plans, rights = { pp: true, depts: ALL_DEPTS }, changes = [], queues = serverQueues(plans)) => ({ versions: { RB: 0, GR: 2, PT: 0, BG: 0, PK: 0 }, queues, plans, changes, rights });

test("edit rights: the database rights and the client role rule must both agree, and the database must send the department's queue; read-only staff and a missing plan get nothing", () => {
  assert.deepEqual(G.editRights(planData([], undefined, [], null), USERS.pp, helpers), { pp: true, depts: [], machineDepts: [] }, "no server queue = nothing to build p_order from");
  assert.deepEqual(G.editRights(planData([], undefined, [], { GR: ["J2"] }), USERS.pp, helpers), { pp: true, depts: ["GR"], machineDepts: [] });
  assert.deepEqual(G.editRights(planData([]), USERS.pp, helpers), { pp: true, depts: ALL_DEPTS, machineDepts: [] });
  assert.deepEqual(G.editRights(planData([], { pp: false, depts: ["GR"] }), USERS.grHead, helpers), { pp: false, depts: ["GR"], machineDepts: [] }, "an old database sends no machineDepts: no job group select");
  assert.deepEqual(G.editRights(planData([], { pp: false, depts: [] }), USERS.grStaff, helpers), { pp: false, depts: [], machineDepts: [] });
  assert.deepEqual(G.editRights(planData([], { pp: true, depts: ALL_DEPTS }), USERS.grHead, helpers), { pp: false, depts: ["GR"], machineDepts: [] }, "server says PP but the client role is a GR head: own department only");
  assert.deepEqual(G.editRights(planData([], { pp: false, depts: ["GR"] }), USERS.grStaff, helpers), { pp: false, depts: [], machineDepts: [] }, "server grants GR but the client says staff");
  assert.deepEqual(G.editRights(null, USERS.pp, helpers), { pp: false, depts: [], machineDepts: [] }, "RPC missing / forbidden = phase 1 read-only");
  assert.deepEqual(G.editRights(planData([]), null, helpers), { pp: false, depts: [], machineDepts: [] });
});

test("phase 3.1 machine rights: canEditMachines = own-department head, factory manager, assistant, general manager (phase 4 M1) or admin; job group rights need the database and the client rule, inside the queue departments", () => {
  const can = (user) => ALL_DEPTS.filter((dept) => helpers.canEditMachines(user, dept));
  assert.deepEqual(can(USERS.grHead), ["GR"], "a head: own department only");
  for (const who of ["fm", "afm", "gm", "admin"]) assert.deepEqual(can(USERS[who]), ALL_DEPTS, `${who}: every department`);
  for (const who of ["pp", "grStaff"]) assert.deepEqual(can(USERS[who]), [], `${who}: no machine matter`);
  assert.equal(helpers.canEditMachines(null, "GR"), false);
  assert.equal(helpers.canEditMachines(USERS.fm, ""), false, "no department = no right");
  // บทบาทสาธิตในเครื่อง (ไม่มี roleCode): admin และ manager ทุกแผนก · หัวหน้าแผนก = manager ของแผนกนั้น
  assert.deepEqual(can({ role: "manager", dept: "GR" }), ALL_DEPTS);
  assert.deepEqual(can({ role: "planner", dept: "PK" }), []);
  const every = { pp: true, depts: ALL_DEPTS, machineDepts: ALL_DEPTS };
  assert.deepEqual(G.editRights(planData([], every), USERS.fm, helpers), { pp: true, depts: ALL_DEPTS, machineDepts: ALL_DEPTS }, "the factory manager orders queues and sets job groups everywhere");
  assert.deepEqual(G.editRights(planData([], every), USERS.afm, helpers).machineDepts, ALL_DEPTS);
  assert.deepEqual(G.editRights(planData([], every), USERS.admin, helpers).machineDepts, ALL_DEPTS);
  assert.deepEqual(G.editRights(planData([], every), USERS.pp, helpers), { pp: true, depts: ALL_DEPTS, machineDepts: [] }, "the planner never gets the job group select, even if the server said so");
  assert.deepEqual(G.editRights(planData([], every), USERS.gm, helpers), { pp: true, depts: ALL_DEPTS, machineDepts: ALL_DEPTS }, "the general manager orders queues and sets job groups everywhere (phase 4 M1)");
  assert.deepEqual(G.editRights(planData([], { pp: true, depts: ALL_DEPTS, machineDepts: [] }), USERS.gm, helpers).machineDepts, [], "a phase 3.1 database gives the general manager no job group select");
  assert.deepEqual(G.editRights(planData([], { pp: false, depts: ["GR"], machineDepts: ["GR"] }), USERS.grHead, helpers), { pp: false, depts: ["GR"], machineDepts: ["GR"] });
  assert.deepEqual(G.editRights(planData([], { pp: false, depts: ["GR"], machineDepts: ["GR", "RB"] }), USERS.grHead, helpers).machineDepts, ["GR"], "never outside the queue departments the head may edit");
  assert.deepEqual(G.editRights(planData([], every, [], { GR: ["J2"] }), USERS.fm, helpers).machineDepts, ["GR"], "a department without a server queue gets no job group select");
  // ตัวโหลด: machineDepts ตามที่ฐานข้อมูลส่ง (กรองแผนกที่ไม่มีคิว) · ฐานเก่าไม่ส่ง = []
  //   baseline (เฟส 4 M2) = เก็บแผนตั้งต้นได้ · ฐานเก่าไม่ส่ง = false
  assert.deepEqual(D.normalizePlan({ rights: { pp: false, depts: ["GR"], machineDepts: ["GR", "QA"] } }).rights, { pp: false, depts: ["GR"], machineDepts: ["GR"], baseline: false });
  assert.deepEqual(D.normalizePlan({ rights: { pp: true, depts: [], baseline: true } }).rights, { pp: true, depts: ALL_DEPTS, machineDepts: [], baseline: true });
});

test("move buttons: started jobs never move, the first / last of a group cannot go further, urgent jobs stay in their group, a head gets no buttons on a locked job and cannot pass it", () => {
  const data = queueData();
  // ลำดับที่เก็บตรงกับที่ฐานข้อมูลเขียนตอนตั้งงานด่วน (งานด่วนลำดับ 1)
  const plans = [planRow("J5", { rank: 1, urgent: true }), planRow("J2", { rank: 2 }), planRow("J3", { rank: 3, locked: true }), planRow("J4", { rank: 4 })];
  const result = scheduleFor(data, { plans, queues: { GR: ["J5", "J2", "J3", "J4"] } });
  const queues = new Map();
  const edit = (pp) => ({ pp, depts: ["GR"], plans, queue: (dept) => { if (!queues.has(dept)) queues.set(dept, G.queueOf(result, dept, plans)); return queues.get(dept); } });
  const stage = (id) => result.stages.find((item) => item.id === id);
  assert.deepEqual(P.queueOrder(result, "GR"), ["J5", "J2", "J3", "J4"], "the server queue: urgent first, then the ranked order");
  assert.deepEqual(["J1", "J5", "J2", "J3", "J4"].map((id) => stage(id).pendingIndex), [null, 1, 2, 3, 4], "positions count only jobs not yet started");
  const pp = edit(true);
  assert.deepEqual(G.moveState(pp, stage("J1")), { show: false, up: false, down: false }, "started");
  assert.deepEqual(G.moveState(pp, stage("J5")), { show: true, up: false, down: false }, "the only urgent job: nothing to swap with");
  assert.deepEqual(G.moveState(pp, stage("J2")), { show: true, up: false, down: true }, "first of the normal group");
  assert.deepEqual(G.moveState(pp, stage("J3")), { show: true, up: true, down: true }, "PP moves a locked job");
  const head = edit(false);
  assert.deepEqual(G.moveState(head, stage("J3")), { show: false, up: false, down: false }, "a head gets no control on a locked job");
  assert.deepEqual(G.moveState(head, stage("J2")), { show: true, up: false, down: false }, "J2 cannot pass the locked J3");
  assert.deepEqual(G.moveState(head, stage("J4")), { show: true, up: false, down: false });
  const queue = G.queueOf(result, "GR", plans);
  assert.equal(G.lockViolation(queue, ["J5", "J3", "J2", "J4"]), true);
  assert.equal(G.lockViolation(queue, ["J2", "J5", "J3", "J4"]), false, "the locked job keeps its index");
  // งานใหม่ที่ยังไม่มีลำดับ (J9 ไม่มีแถวแผน) นับเหมือนงานอื่น: ย้ายมันข้ามงานที่ล็อกจนงานที่ล็อกเลื่อน = ผิดกติกา (ตรงกับ app_gantt_save)
  const withNew = { ...queue, order: ["J5", "J2", "J3", "J9", "J4"] };
  assert.equal(G.lockViolation(withNew, ["J5", "J9", "J2", "J3", "J4"]), true, "a new job moved in front of the locked one shifts it");
  assert.equal(G.lockViolation(withNew, ["J5", "J2", "J3", "J4", "J9"]), false, "moving it behind the locked job does not");
  assert.equal(queue.urgent("J5") && queue.locked("J3") && !queue.locked("J9"), true, "flags come from the plan rows, unknown ids are plain");
  assert.deepEqual(G.moveState(null, stage("J2")), { show: false, up: false, down: false }, "read-only");
});

test("proposal: p_order is the server queue with only the edited job moved (unknown ids kept); positions are among jobs not yet started; nothing changed = null", () => {
  const data = queueData();
  // คิวของฐานข้อมูลมี J9 ที่หน้านี้ยังไม่รู้จัก (ข้อมูลงานในหน้ายังไม่ตามทัน): p_order ต้องมี J9 เสมอ
  const input = G.engineInput({ data, rules, now: NOW, holidays: new Set(), plan: { plans: [], queues: { GR: ["J2", "J3", "J9", "J4", "J5"] } } });
  const result = P.buildSchedule(input);
  assert.deepEqual(P.queueOrder(result, "GR"), ["J2", "J3", "J9", "J4", "J5"]);
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("st=late,risk,progress,todo,done") });
  // J5 ขึ้นหัวคิว (ดัชนี 0): ใบ PI-Q2..Q4 เสร็จช้าลง
  const move = G.buildProposal({ input, result, plans: [], dept: "GR", jobId: "J5", kind: "move", value: 0 });
  assert.deepEqual(move.order, ["J5", "J2", "J3", "J9", "J4"], "built from the server queue, not from the jobs on the page");
  assert.equal(move.patch, null);
  assert.deepEqual([move.from, move.to], [5, 1], "positions among jobs not yet started, the same numbers the history writes");
  assert.deepEqual(P.queueOrder(move.after, "GR"), move.order, "the preview schedule follows the proposed queue");
  assert.ok(move.impact.length >= 1 && move.impact.every((row) => row.orderId !== "PI-Q5"));
  const text = G.proposalText(move, model, LABELS);
  assert.match(text.title, /^ย้าย SE-5 \(PI-Q5\) ในคิว .+ จากลำดับที่รอทำ 5 เป็น 1$/);
  assert.ok(text.impact.every((line) => /^PI-Q\d · ลูกค้า \d: เสร็จช้าลง/.test(line)), text.impact.join("\n"));
  assert.equal(text.worse, true);
  // ตั้งงานด่วน: งานนี้ไปท้ายกลุ่มงานด่วน (ที่นี่ = หัวคิว) งานอื่นคงลำดับ
  const urgent = G.buildProposal({ input, result, plans: [], dept: "GR", jobId: "J4", kind: "urgent", value: true });
  assert.deepEqual(urgent.patch, { urgent: true });
  assert.deepEqual(urgent.order, ["J4", "J2", "J3", "J9", "J5"]);
  assert.match(G.proposalText(urgent, model, LABELS).title, /^ตั้ง SE-4 \(PI-Q4\) เป็นงานด่วน · ลำดับที่รอทำ 4 → 1$/);
  // ยกเลิกงานด่วน: งานนี้ไปหัวกลุ่มงานปกติ
  const urgentPlans = [planRow("J3", { rank: 1, urgent: true }), planRow("J5", { rank: 2, urgent: true })];
  const urgentInput = G.engineInput({ data, rules, now: NOW, holidays: new Set(), plan: { plans: urgentPlans, queues: { GR: ["J3", "J5", "J2", "J4"] } } });
  const off = G.buildProposal({ input: urgentInput, result: P.buildSchedule(urgentInput), plans: urgentPlans, dept: "GR", jobId: "J3", kind: "urgent", value: false });
  assert.deepEqual([off.order, off.from, off.to], [["J5", "J3", "J2", "J4"], 1, 2]);
  // วันที่เริ่มได้ไม่ก่อนที่ไม่กระทบใครเลย
  const later = G.buildProposal({ input, result, plans: [], dept: "GR", jobId: "J5", kind: "date", value: "2026-12-01" });
  assert.deepEqual(later.patch, { startNotBefore: "2026-12-01" });
  assert.deepEqual(G.proposalText(later, model, LABELS).impact, ["ไม่มีใบไหนเสร็จช้าลง"]);
  // ไม่เปลี่ยน / ข้อมูลผิด
  assert.equal(G.buildProposal({ input, result, plans: [], dept: "GR", jobId: "J2", kind: "move", value: 0 }), null);
  assert.equal(G.buildProposal({ input, result, plans: [], dept: "GR", jobId: "J2", kind: "urgent", value: false }), null);
  assert.equal(G.buildProposal({ input, result, plans: [], dept: "GR", jobId: "J1", kind: "move", value: 0 }), null, "a started job");
  assert.equal(G.buildProposal({ input, result, plans: [], dept: "GR", jobId: "J2", kind: "move", value: 9 }), null, "outside the group");
});

test("html: PP and the GR head see move buttons (44 px on touch), lock / urgent / date marks and the confirm host; read-only staff and a missing RPC see none of it", () => {
  const data = queueData();
  const plans = [planRow("J2", { rank: 1 }), planRow("J3", { rank: 2, locked: true }), planRow("J4", { rank: 3, startNotBefore: "2026-12-03" }), planRow("J5", { rank: 4, urgent: true })];
  const query = "st=late,risk,progress,todo,done";
  const ctx = (user) => ({ ...ctxOf(query, data), user, helpers });
  const pp = withPlan(planData(plans), () => G.render(ctx(USERS.pp), { dept: "GR" }).html);
  assert.match(pp, /<section class="gantt is-edit" data-gantt-ui/);
  assert.match(pp, /data-gantt-confirm-host/);
  assert.equal((pp.match(/data-gantt-move="up"/g) ?? []).length, 4, "every pending job has buttons, the started one not");
  assert.match(pp, /<div class="gantt-row is-two has-move" data-gantt-job="J3" data-gantt-dept="GR">/);
  assert.match(pp, /aria-label="ฝ่ายวางแผนล็อกตำแหน่ง"/);
  assert.match(pp, /aria-label="งานด่วน"/);
  assert.match(pp, /aria-label="เริ่มได้ไม่ก่อน 3 ธ\.ค\. 2569"/);
  assert.match(pp, /aria-label="เริ่มแล้ว ย้ายไม่ได้"/, "editors see why the started row has no buttons");
  assert.match(pp, />ประวัติการแก้<\/button>/, "the history view is offered once the plan is loaded");
  const head = withPlan(planData(plans, { pp: false, depts: ["GR"] }), () => G.render(ctx(USERS.grHead), { dept: "GR" }).html);
  assert.doesNotMatch(head, /data-gantt-job="J3"/, "no controls on the PP-locked row for a head");
  const noQueues = withPlan(planData(plans, undefined, [], null), () => G.render(ctx(USERS.pp), { dept: "GR" }).html);
  assert.doesNotMatch(noQueues, /data-gantt-move|is-edit/, "a plan without the server queues is read-only");
  assert.match(noQueues, /aria-label="ฝ่ายวางแผนล็อกตำแหน่ง"/, "but still shows the saved marks");
  const staff = withPlan(planData(plans, { pp: false, depts: [] }), () => G.render(ctx(USERS.grStaff), { dept: "GR" }).html);
  assert.doesNotMatch(staff, /data-gantt-move|data-gantt-drag|data-gantt-confirm-host|is-edit/);
  assert.match(staff, /aria-label="ฝ่ายวางแผนล็อกตำแหน่ง"/, "readers still see the marks");
  assert.doesNotMatch(staff, /aria-label="เริ่มแล้ว ย้ายไม่ได้"/);
  for (const status of ["unavailable", "forbidden"]) {
    const missing = withPlan(null, () => G.render(ctx(USERS.pp), { dept: "GR" }).html, status);
    assert.doesNotMatch(missing, /data-gantt-move|ประวัติการแก้|gantt-note|is-edit/, `${status}: exactly phase 1`);
  }
  const failed = withPlan(null, () => G.render(ctx(USERS.pp), { dept: "GR" }).html, "error");
  assert.match(failed, /<p class="gantt-note" role="status">โหลดลำดับคิวที่จัดไว้ไม่สำเร็จ/);
  // order view: ไม่มีปุ่มแก้
  const orderView = withPlan(planData(plans), () => G.render({ ...ctx(USERS.pp), params: new URLSearchParams("gv=order") }, { dept: "GR" }).html);
  assert.doesNotMatch(orderView, /data-gantt-move/);
  const css = fs.readFileSync("styles.css", "utf8");
  assert.match(css, /@media \(max-width: 700px\), \(pointer: coarse\) \{\s*\.gantt-move \{ width: 44px; height: 44px; \}/, "44 px touch targets on narrow / touch screens");
  assert.match(css, /@media \(pointer: coarse\) \{ \.gantt-grip \{ display: none; \} \}/, "dragging is a mouse extra");
  const source = fs.readFileSync("modules/gantt-pages.js", "utf8");
  assert.doesNotMatch(source, /addEventListener\(\s*["'](blur|focusout)["']/);
  assert.match(source, /popup\.className = "gantt-confirm";\s*popup\.setAttribute\("data-popup", ""\)/, "the confirm dialog follows the shared popup rule");
});

test("detail popup: editors get move-to, start-not-before and (PP only) urgent / lock toggles; a head on a locked job gets a note; readers get the plan line", () => {
  const data = queueData();
  const plans = [planRow("J2", { rank: 1, locked: true }), planRow("J3", { rank: 2, startNotBefore: "2026-12-03" }), planRow("J4", { rank: 3 }), planRow("J5", { rank: 4 })];
  const result = scheduleFor(data, { plans, queues: serverQueues(plans) });
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("st=late,risk,progress,todo,done") });
  const stage = (id) => result.stages.find((item) => item.id === id);
  const edit = (pp) => ({ pp, depts: ["GR"], plans, queue: (dept) => G.queueOf(result, dept, plans) });
  const ppPanel = G.editPanelHtml(stage("J3"), edit(true), NOW);
  assert.match(ppPanel, /ย้ายไปลำดับที่รอทำ \(1–4\)<\/span><input [^>]*value="2" data-gantt-pos/, "positions among jobs not yet started, as in the history");
  assert.match(ppPanel, /type="date" min="2025-11-30" max="2028-11-29" value="2026-12-03" data-gantt-snb/);
  assert.match(ppPanel, /data-gantt-act="date-clear"/);
  assert.match(ppPanel, /data-gantt-act="urgent" data-id="J3" aria-pressed="false"/);
  assert.match(ppPanel, /data-gantt-act="locked" data-id="J3" aria-pressed="false"/);
  assert.doesNotMatch(ppPanel, /\sid="/, "no ids: several popups live in the DOM at once");
  const headPanel = G.editPanelHtml(stage("J3"), edit(false), NOW);
  assert.doesNotMatch(headPanel, /data-gantt-act="urgent"|data-gantt-act="locked"/, "urgent / lock are PP only");
  assert.match(G.editPanelHtml(stage("J2"), edit(false), NOW), /ฝ่ายวางแผนล็อกตำแหน่งงานนี้ไว้/);
  assert.equal(G.editPanelHtml(stage("J1"), edit(true), NOW), "", "started: nothing to edit");
  const row = model.groups.flatMap((group) => group.rows).find((item) => item.id === "J3");
  const reader = G.popupModel(row, model, LABELS, rules.UOMS, P.FALLBACK_DAYS);
  assert.deepEqual(reader.lines.find(([label]) => label === "ลำดับที่รอทำ"), ["ลำดับที่รอทำ", "2 จาก 4"]);
  assert.deepEqual(reader.lines.find(([label]) => label === "แผนที่จัด"), ["แผนที่จัด", "เริ่มได้ไม่ก่อน 3 ธ.ค. 2569"]);
  const editor = G.popupModel(row, model, LABELS, rules.UOMS, P.FALLBACK_DAYS, { editing: true });
  assert.equal(editor.lines.find(([label]) => label === "แผนที่จัด"), undefined, "editors read it from their controls");
  const started = model.groups.flatMap((group) => group.rows).find((item) => item.id === "J1");
  assert.deepEqual(G.popupModel(started, model, LABELS, rules.UOMS, P.FALLBACK_DAYS, { editing: true }).lines.find(([label]) => label === "ลำดับที่รอทำ"), ["ลำดับที่รอทำ", "เริ่มแล้ว ย้ายไม่ได้"]);
  assert.deepEqual(G.popupModel(started, model, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.find(([label]) => label === "ลำดับที่รอทำ"), undefined, "readers read the started state from the status line once, not again here");
  const html = G.popupHtml(editor, ppPanel);
  assert.match(html, /gantt-popup-list[\s\S]*gantt-edit/);
  assert.doesNotMatch(G.confirmHtml({ title: "<b>x</b>", impact: ["<i>"], worse: true }), /<b>|<i>/, "the confirm dialog escapes every value");
  assert.match(G.confirmHtml({ title: "t", impact: ["ไม่มีใบไหนเสร็จช้าลง"], worse: false }), /เหตุผล \(จำเป็น\)[\s\S]*data-gantt-reason[\s\S]*data-gantt-cancel[\s\S]*data-gantt-confirm/);
  assert.doesNotMatch(G.confirmHtml({ title: "t", impact: [], worse: false }), /\sname="/, "no named field (not an unsaved BOM form)");
});

test("held rows sit outside the queue with a พักงาน badge for everyone", () => {
  const data = queueData();
  data.jobs[3].status = "hold";
  const result = scheduleFor(data, []);
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("st=late,risk,progress,todo,done") });
  assert.deepEqual(result.byDept.GR, ["J1", "J2", "J3", "J5", "J4"], "the held job is listed after the queue");
  const html = G.rowsHtml(model, { range: G.rangeOf(result.horizon, NOW), dayPx: 36, zoom: "day", holidays: new Set(), now: NOW }, LABELS, () => true);
  assert.match(html, /<span class="gantt-mark is-hold" title="พักงาน อยู่นอกคิวจนกว่าจะกลับมาทำต่อ">พักงาน<\/span>/);
  const row = model.groups.flatMap((group) => group.rows).find((item) => item.id === "J4");
  assert.deepEqual(G.popupModel(row, model, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.find(([label]) => label === "ลำดับที่รอทำ"), ["ลำดับที่รอทำ", "พักงาน อยู่นอกคิวจนกว่าจะกลับมาทำต่อ"]);
});

test("history view: one entry per save (same time, person, department, reason), newest first, department filter and search, 50 at a time with a 'show more' link", () => {
  const at = (n) => NOW - n * 60000;
  const change = (n, over) => ({ at: at(n), by: "สมศรี วางแผน", dept: "GR", jobId: "J2", orderId: "PI-Q2", field: "order", from: "3", to: "1", reason: `เหตุผล ${n}`, ...over });
  const changes = [
    change(1, { field: "urgent", from: "false", to: "true" }), change(1, { field: "order", from: "4", to: "1" }),
    change(2, { dept: "PK", jobId: "J9", orderId: "PI-Q9", field: "start_not_before", from: null, to: "2026-12-03", by: "ปกรณ์ หัวหน้าบรรจุ" }),
    change(3, { field: "locked", from: "false", to: "true" }),
    ...Array.from({ length: 60 }, (_, i) => change(10 + i, { from: null, to: String(i + 1) })),
  ];
  const all = G.historyModel(changes, { jobs: queueData().jobs });
  assert.equal(all.total, 63, "the two rows of one save are one entry");
  assert.equal(all.entries.length, 50);
  assert.equal(all.more, true);
  assert.deepEqual(all.entries[0].changes.map((row) => row.field), ["urgent", "order"]);
  assert.equal(all.entries[0].changes[0].itemCode, "SE-2");
  assert.equal(G.historyModel(changes, { dept: "PK" }).total, 1);
  assert.equal(G.historyModel(changes, { q: "ปกรณ์" }).total, 1);
  assert.equal(G.historyModel(changes, { q: "se-2", jobs: queueData().jobs }).total, 62, "search matches the item code");
  assert.equal(G.changeText(changes[1]), "ลำดับที่รอทำ 4 → 1");
  assert.equal(G.changeText(change(0, { from: null, to: "2" })), "ลำดับที่รอทำ ยังไม่จัด → 2");
  assert.equal(G.changeText(changes[2]), "เริ่มได้ไม่ก่อน ไม่กำหนด → 3 ธ.ค. 2569");
  assert.equal(G.changeText(changes[0]), "ตั้งเป็นงานด่วน");
  assert.equal(G.changeText(change(0, { field: "locked", to: "false" })), "ปลดล็อกตำแหน่ง");
  // หน้าจริง: มุมมองประวัติ (gv=history) อ่านได้ทุกคน · ไม่มีซูม / ชิปสถานะ · แสดงเพิ่มด้วย gn
  const page = withPlan(planData([], { pp: false, depts: [] }, changes), () => G.render({ ...ctxOf("gv=history", queueData()), user: USERS.grStaff, helpers }, { dept: null }).html);
  assert.match(page, /<section class="gantt is-history" data-gantt-ui>/);
  assert.match(page, /aria-pressed="true" data-gantt-go="[^"]*gv=history[^"]*">ประวัติการแก้<\/button>/);
  assert.doesNotMatch(page, /gantt-chip|data-gantt-today|gantt-scroll/);
  assert.equal((page.match(/class="gantt-hist-item"/g) ?? []).length, 50);
  assert.ok(page.includes('data-gantt-go="#/pp?p=gantt&amp;gv=history&amp;gn=100"'), "show more keeps the view");
  assert.match(page, /<option value="GR">/);
  assert.doesNotMatch(page, /<option value="SR">/, "only departments with a queue");
  const more = withPlan(planData([], { pp: false, depts: [] }, changes), () => G.render({ ...ctxOf("gv=history&gn=100", queueData()), user: USERS.grStaff, helpers }, { dept: null }).html);
  assert.equal((more.match(/class="gantt-hist-item"/g) ?? []).length, 63);
  assert.doesNotMatch(more, /gantt-hist-next/);
  assert.match(withPlan(planData([], { pp: false, depts: [] }, []), () => G.render({ ...ctxOf("gv=history", queueData()) }, { dept: null }).html), /ยังไม่มีการแก้แผน/);
  assert.match(withPlan(null, () => G.render({ ...ctxOf("gv=history", queueData()) }, { dept: null }).html, "unavailable"), /ประวัติการแก้แผนยังไม่พร้อมใช้งาน/);
  assert.equal(filters("gn=999").shown, 500);
  assert.equal(filters("gn=7").shown, 50);
});

test("gantt-data: missing RPC and BOM_FORBIDDEN fall back quietly, other errors are 'error'; save maps the codes, reloads on GANTT_STALE and on success, and checks the reason first", async () => {
  const calls = [];
  let mode = "missing";
  let owner = "a";
  const answers = {
    missing: () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.app_gantt_plan without parameters in the schema cache" } }),
    forbidden: () => ({ data: null, error: { message: "BOM_FORBIDDEN" } }),
    broken: () => ({ data: null, error: { message: "boom" } }),
    ok: (name) => (name === "app_gantt_rb_rates" ? { data: { rates: [{ compound: "C1", minutesPerKg: "2.5" }, { compound: "", minutesPerKg: 1 }], missing: [{ compound: "C2", reason: "no-standard" }] }, error: null }
      : name === "app_gantt_save" ? { data: { version: 7 }, error: null }
        : { data: { versions: { GR: 6, XX: 9 }, plans: [{ jobId: "J1", dept: "GR", rank: 2, startNotBefore: "2026-12-03", urgent: true, locked: "yes" }, { jobId: "" }], changes: [{ at: "2026-11-30T02:00:00Z", by: "ก", dept: "GR", jobId: "J1", orderId: "PI", field: "order", from: null, to: "2", reason: "r" }, { field: "bogus" }], rights: { pp: false, depts: ["GR", "QA"] } }, error: null }),
  };
  const data = D.createGanttData({ rpc: async (name, args) => { calls.push([name, args]); return (typeof answers[mode] === "function" ? answers[mode] : answers.ok)(name, args); }, owner: () => owner });
  await data.loadPlan();
  assert.equal(data.plan().status, "unavailable");
  assert.equal(data.needsPlan(), false, "a missing RPC is not retried on every render");
  owner = "b";
  mode = "forbidden";
  await data.loadPlan();
  assert.equal(data.plan().status, "forbidden", "a new user starts over; BOM_FORBIDDEN = read-only like a missing RPC");
  owner = "c";
  mode = "broken";
  await data.loadPlan();
  assert.equal(data.plan().status, "error");
  owner = "d";
  mode = "ok";
  await Promise.all([data.loadPlan(), data.loadRates()]);
  assert.deepEqual(data.plan().data, {
    versions: { RB: 0, GR: 6, PT: 0, BG: 0, PK: 0 },
    queues: null,
    plans: [{ jobId: "J1", dept: "GR", rank: 2, startNotBefore: "2026-12-03", urgent: true, locked: false, machineGroupId: null, manualDays: null }],
    changes: [{ at: Date.parse("2026-11-30T02:00:00Z"), by: "ก", dept: "GR", jobId: "J1", orderId: "PI", field: "order", from: null, to: "2", reason: "r", subject: null }],
    rights: { pp: false, depts: ["GR"], machineDepts: [], baseline: false },
    baselines: null,
    manualDays: false, // ฐานข้อมูลก่อน 20270221010000 ไม่ส่งธง = ไม่มีการกำหนดจำนวนวันเอง
  });
  assert.deepEqual(data.rates().data, { rates: [{ compound: "C1", minutesPerKg: 2.5 }], missing: [{ compound: "C2", reason: "no-standard" }] });
  calls.length = 0;
  assert.deepEqual(await data.save({ dept: "GR", expectedVersion: 6, order: ["J1"], jobId: "J1", patch: {}, reason: "  ab " }), { ok: false, code: "GANTT_REASON_REQUIRED", message: D.errorText("GANTT_REASON_REQUIRED") });
  assert.equal(calls.length, 0, "a short reason never reaches the database");
  assert.deepEqual(await data.save({ dept: "GR", expectedVersion: 6, order: ["J1"], jobId: "J1", patch: {}, reason: " ย้ายเพราะลูกค้าเร่ง " }), { ok: true, version: 7 });
  assert.deepEqual(calls[0], ["app_gantt_save", { p_dept: "GR", p_expected_version: 6, p_order: ["J1"], p_job_id: "J1", p_patch: null, p_reason: "ย้ายเพราะลูกค้าเร่ง" }]);
  assert.equal(calls[1][0], "app_gantt_plan", "the plan is reloaded after a save");
  answers.ok = (() => { const base = answers.ok; return (name, args) => (name === "app_gantt_save" ? { data: null, error: { message: "GANTT_STALE" } } : base(name, args)); })();
  calls.length = 0;
  const stale = await data.save({ dept: "GR", expectedVersion: 5, order: ["J1"], jobId: "J1", patch: null, reason: "เหตุผลยาวพอ" });
  assert.deepEqual([stale.ok, stale.code], [false, "GANTT_STALE"]);
  assert.match(stale.message, /มีคนเปลี่ยนแผน.*โหลดแผนล่าสุดแล้ว/);
  assert.equal(calls[1][0], "app_gantt_plan", "stale = reload the plan");
  for (const code of ["BOM_FORBIDDEN", "BOM_TEST_MODE_ONLY", "GANTT_LOCKED", "GANTT_STARTED", "GANTT_REASON_REQUIRED", "GANTT_NO_CHANGE", "GANTT_INVALID"]) {
    assert.equal(D.errorCode({ message: `ERROR: ${code}` }), code);
    assert.ok(/[฀-๿]/.test(D.errorText(code)), `${code} has a Thai message`);
  }
  assert.equal(D.errorText(""), "ติดต่อฐานข้อมูลไม่สำเร็จ ลองอีกครั้ง");
  // คิวที่รอทำ: ทุกแผนกมีอาร์เรย์ (ไม่ส่ง = ว่าง) · ตัดค่าว่าง / ซ้ำ · แผนกที่ไม่รู้จักทิ้ง · ไม่ใช่ object = null
  assert.deepEqual(D.normalizePlan({ queues: { GR: ["J2", "J1", "J2", null, "", 7], XX: ["Z"] } }).queues, { RB: [], GR: ["J2", "J1", "7"], PT: [], BG: [], PK: [] });
  assert.equal(D.normalizePlan({ queues: ["J1"] }).queues, null);
  assert.equal(D.statusOf({ message: "BOM_TEST_MODE_ONLY" }), "forbidden");
});

test("GANTT_STALE catch-up: only remote stores that are loaded are asked to catch up, then the page repaints once", async () => {
  const saved = { BOM: globalThis.MNP_BOM, RF: globalThis.MNP_RUBBERFLOW, renderRoute: globalThis.renderRoute, currentRoute: globalThis.currentRoute, document: globalThis.document };
  const calls = [];
  let renders = 0;
  const store = (name, over = {}) => ({ isRemote: () => true, status: () => "ready", catchUp: async () => { calls.push(name); return true; }, ...over });
  globalThis.renderRoute = () => { renders += 1; };
  globalThis.currentRoute = () => ({ path: "pp" });
  globalThis.document = { querySelector: () => null };
  try {
    globalThis.MNP_BOM = { store: store("bom") };
    globalThis.MNP_RUBBERFLOW = { store: store("rf", { status: () => "idle" }) };
    G.catchUpStores("pp");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, ["bom"], "the RubberFlow store that is not loaded is left alone");
    assert.equal(renders, 1);
    globalThis.MNP_RUBBERFLOW = { store: store("rf") };
    globalThis.MNP_BOM = { store: store("bom", { isRemote: () => false }) };
    G.catchUpStores("pp");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, ["bom", "rf"], "a local (non-remote) BOM store has nothing to catch up");
    delete globalThis.MNP_BOM;
    delete globalThis.MNP_RUBBERFLOW;
    assert.doesNotThrow(() => G.catchUpStores("pp"), "no stores = nothing to do");
  } finally {
    for (const [name, value] of [["MNP_BOM", saved.BOM], ["MNP_RUBBERFLOW", saved.RF], ["renderRoute", saved.renderRoute], ["currentRoute", saved.currentRoute], ["document", saved.document]]) {
      if (value === undefined) delete globalThis[name]; else globalThis[name] = value;
    }
  }
});

test("the page no longer loads RubberFlow work orders to decide which RB jobs are pending: the server queue lists them", () => {
  const source = fs.readFileSync("modules/gantt-pages.js", "utf8");
  assert.doesNotMatch(source, /rfOrders|ensureLoaded\(\)\.then\(done/);
  // งาน RB ที่ผูก WO และฐานข้อมูลบอกว่ารอทำ: ฝ่ายวางแผนได้ปุ่มเลื่อน แม้หน้านี้ไม่มีรายการ WO
  const data = queueData();
  data.orders.push({ id: "PI-R", customer: "ลูกค้า R", whDue: NOW + 9 * DAY, orderedAt: NOW - 5 * DAY, status: "released" });
  for (const n of [1, 2]) data.jobs.push({ id: `R${n}`, orderId: "PI-R", dept: "RB", itemCode: `RB-${n}`, name: "", kind: "RB", uom: "rod", qtyPlanned: 10, qtyDone: 0, qtyReject: 0, status: "queued", dueAt: null, createdAt: NOW - 4 * DAY, reports: [], externalRef: { system: "rubberflow", woId: `WO-${n}` } });
  const queues = { ...serverQueues([]), RB: ["R2", "R1"] };
  const html = withPlan(planData([], undefined, [], queues), () => G.render({ ...ctxOf("st=late,risk,progress,todo,done", data), user: USERS.pp, helpers }, { dept: "RB" }).html);
  assert.match(html, /data-gantt-job="R2" data-gantt-dept="RB"[\s\S]*data-gantt-job="R1" data-gantt-dept="RB"/, "drawn in the server order with move buttons");
});
// ---------- เฟส 3: กลุ่มเครื่อง · กำลังการผลิต · OT ----------
// GR: เจียร์ออโต้ (2 เครื่อง) · เจียร์บอล (1 เครื่อง) · กลุ่มเก่าที่ปิดใช้ · ชิ้น SE-1 / SE-2 → เจียร์ออโต้ · SE-4 → เจียร์บอล · SE-5 ไม่ระบุ · J3 ตั้งกลุ่มเองเป็นเจียร์บอล
const CAP_GROUPS = [
  { id: "g1", dept: "GR", name: "เจียร์ออโต้", units: 2, machineIds: ["m1", "m2"], active: true, sort: 1 },
  { id: "g2", dept: "GR", name: "เจียร์บอล", units: 1, machineIds: [], active: true, sort: 2 },
  { id: "g9", dept: "GR", name: "กลุ่มเก่า", units: 1, machineIds: [], active: false, sort: 3 },
];
const capFixture = (over = {}) => ({
  groups: CAP_GROUPS.map((group) => ({ ...group, machineIds: [...group.machineIds] })),
  items: [{ dept: "GR", itemCode: "SE-1", groupId: "g1" }, { dept: "GR", itemCode: "SE-2", groupId: "g1" }, { dept: "GR", itemCode: "SE-4", groupId: "g2" }],
  overtime: [], machines: [{ id: "m1", code: "GR-AG01", name: "เจียร์ออโต้ #1", dept: "GR" }, { id: "m2", code: "GR-AG02", name: "เจียร์ออโต้ #2", dept: "GR" }, { id: "m3", code: "GR-BC01", name: "เจียร์บอล #1", dept: "GR" }],
  rights: { pp: true, all: true, depts: ALL_DEPTS }, ...over,
});
// ตัวโหลดจำลองที่มีทั้งแผนและกำลังการผลิต (capStatus ไม่ใช่ ready = ฐานข้อมูลยังไม่มี RPC / ไม่มีสิทธิ์)
function withCapacity(planInfo, capData, run, capStatus = "ready") {
  const saved = globalThis.MNP_GANTT_DATA;
  globalThis.MNP_GANTT_DATA = {
    ...D, plan: () => ({ status: "ready", data: planInfo }), rates: () => ({ status: "ready", data: { rates: [], missing: [] } }), needsPlan: () => false, needsRates: () => false,
    capacity: () => ({ status: capStatus, data: capStatus === "ready" ? capData : null }), needsCapacity: () => false,
  };
  try { return run(); } finally { if (saved === undefined) delete globalThis.MNP_GANTT_DATA; else globalThis.MNP_GANTT_DATA = saved; }
}
const capPlans = () => [planRow("J3", { machineGroupId: "g2" })];

test("phase 3 department view: a department with machine groups gets one sub-header per lane in engine order, phase 2 order inside a lane, and the bar popup names the lane once", () => {
  const data = queueData();
  const plans = capPlans();
  const cap = capFixture();
  const input = G.engineInput({ data, rules, now: NOW, holidays: new Set(), plan: { plans, queues: serverQueues(plans) }, capacity: cap });
  const result = P.buildSchedule(input);
  const lane = (id) => result.stages.find((item) => item.id === id).laneId;
  assert.deepEqual(["J1", "J2", "J3", "J4", "J5"].map(lane), ["g1", "g1", "g2", "g2", "GR:none"], "job override → item default → unassigned");
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("st=late,risk,progress,todo,done") });
  const gr = model.groups.find((group) => group.dept === "GR");
  assert.deepEqual(gr.lanes.map((section) => [section.lane.name, section.rows.map((row) => row.id)]), [["เจียร์ออโต้", ["J1", "J2"]], ["เจียร์บอล", ["J3", "J4"]], ["ยังไม่ระบุกลุ่มเครื่อง", ["J5"]]]);
  assert.equal(model.groups.find((group) => group.dept === "PT"), undefined);
  const html = withCapacity(planData(plans), cap, () => G.render({ ...ctxOf("st=late,risk,progress,todo,done", data), user: USERS.pp, helpers }, { dept: "GR" }).html);
  assert.deepEqual([...html.matchAll(/<div class="gantt-row is-lane"><div class="gantt-label is-lane" title="([^"]*)"><span class="gantt-label-text">([^<]*)<\/span>(?:<span class="gantt-n">([^<]*)<\/span>)?/g)].map((match) => [match[2], match[3] ?? ""]),
    [["เจียร์ออโต้", "2 เครื่อง"], ["เจียร์บอล", ""], ["ยังไม่ระบุกลุ่มเครื่อง", ""]], "lane name once, units only when more than one");
  assert.match(html, /title="งานที่ยังไม่ระบุกลุ่มเครื่อง ทำทีละงาน"/);
  const rowOf = (id) => model.groups.flatMap((group) => group.rows).find((row) => row.id === id);
  const lines = (id) => G.popupModel(rowOf(id), model, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.filter(([label]) => label === "กลุ่มเครื่อง");
  assert.match(lines("J2")[0][1], /^เจียร์ออโต้ · เครื่องที่ [12]$/, "a group with two units names the unit");
  assert.deepEqual(lines("J3"), [["กลุ่มเครื่อง", "เจียร์บอล"]]);
  assert.deepEqual(lines("J5"), [["กลุ่มเครื่อง", "ยังไม่ระบุกลุ่มเครื่อง"]]);
  // แผนกที่ไม่มีกลุ่มเครื่อง (และไม่มีกำลังการผลิตเลย) = แบบเฟส 2 ทุกประการ: ไม่มีหัวกลุ่ม ไม่มีบรรทัดกลุ่มเครื่อง
  const plain = scheduleFor(data, { plans: [], queues: serverQueues([]) });
  const plainModel = G.buildModel({ result: plain, items: [], labels: LABELS, filters: filters("st=late,risk,progress,todo,done") });
  assert.equal(plainModel.groups[0].lanes, undefined);
  assert.equal(G.popupModel(plainModel.groups[0].rows[1], plainModel, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.some(([label]) => label === "กลุ่มเครื่อง"), false);
  const phase2 = withPlan(planData([]), () => G.render({ ...ctxOf("st=late,risk,progress,todo,done", data), user: USERS.pp, helpers }, { dept: "GR" }).html);
  assert.doesNotMatch(phase2, /is-lane|data-gantt-mg|กำลังการผลิต/, "no capacity loader = phase 2 page");
});

test("phase 3 editing: move buttons jump to the neighbour in the same machine group; the job panel offers the active groups and 'follow the item default'; the proposal sends machineGroup", () => {
  const data = queueData();
  const plans = capPlans();
  const cap = capFixture();
  const queues = serverQueues(plans);
  const input = G.engineInput({ data, rules, now: NOW, holidays: new Set(), plan: { plans, queues }, capacity: cap });
  const result = P.buildSchedule(input);
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("st=late,risk,progress,todo,done") });
  const stage = (id) => result.stages.find((item) => item.id === id);
  const edit = (pp, machineDepts = ["GR"]) => ({ pp, depts: ["GR"], machineDepts, plans, queue: (dept) => G.queueOf(result, dept, plans), laned: model.laned, groupsOf: (dept) => G.groupsOfDept(cap, dept), groupOf: (jobId) => plans.find((row) => row.jobId === jobId)?.machineGroupId ?? null, groupName: (id) => cap.groups.find((group) => group.id === id)?.name ?? "" });
  assert.deepEqual(P.queueOrder(result, "GR"), ["J2", "J3", "J4", "J5"]);
  assert.deepEqual(G.moveState(edit(true), stage("J2")), { show: true, up: false, down: false }, "J2 is alone among the pending jobs of its group");
  const j4 = G.moveTargets(edit(true), stage("J4"));
  assert.deepEqual([j4.up, j4.down], [1, null], "J4 goes up past J3 (same group), not past J2");
  assert.deepEqual(G.moveState(edit(true), stage("J4")), { show: true, up: true, down: false });
  const phase2Edit = { ...edit(true), laned: undefined };
  assert.deepEqual([G.moveTargets(phase2Edit, stage("J4")).up, G.moveTargets(phase2Edit, stage("J4")).down], [1, 3], "without groups the neighbours are the plain queue");
  const panel = G.editPanelHtml(stage("J3"), edit(false), NOW);
  assert.match(panel, /<span>กลุ่มเครื่อง<\/span><select class="select" data-gantt-mg><option value="">ตามค่าตั้งต้นของชิ้น<\/option><option value="g1">เจียร์ออโต้<\/option><option value="g2" selected>เจียร์บอล<\/option><\/select><\/label><button type="button" class="btn rf-btn secondary" data-gantt-act="group" data-id="J3">/);
  assert.doesNotMatch(panel, /กลุ่มเก่า/, "inactive groups are not offered");
  assert.match(G.editPanelHtml(stage("J4"), edit(false), NOW), /<option value="" selected>ตามค่าตั้งต้นของชิ้น<\/option>/);
  const stale = G.editPanelHtml(stage("J4"), { ...edit(true), groupOf: () => "g9" }, NOW);
  assert.match(stale, /<option value="g9" selected>กลุ่มเก่า \(ปิดใช้\)<\/option>/, "a job still pointing at a closed group shows it as selected");
  assert.doesNotMatch(G.editPanelHtml(stage("J4"), { ...edit(true), groupsOf: null }, NOW), /data-gantt-mg/, "no capacity data = no group select");
  const locked = scheduleFor(data, { plans: [planRow("J4", { locked: true })], queues });
  // เฟส 3.1: ล็อกของฝ่ายวางแผนคุมตำแหน่งในคิวเท่านั้น · หัวหน้าแผนกได้ข้อความล็อก + กลุ่มเครื่อง (ไม่มีช่องย้าย / วันเริ่ม / ด่วน / ล็อก)
  const lockedJ4 = locked.stages.find((item) => item.id === "J4");
  const lockedEdit = { ...edit(false), queue: (dept) => G.queueOf(locked, dept, [planRow("J4", { locked: true })]) };
  const lockedPanel = G.editPanelHtml(lockedJ4, lockedEdit, NOW);
  assert.match(lockedPanel, /^<div class="gantt-edit" role="group" aria-label="แก้แผนของงานนี้"><p class="gantt-edit-note">[\s\S]*ฝ่ายวางแผนล็อกตำแหน่งงานนี้ไว้ ผู้จัดการแผนกย้ายหรือเปลี่ยนวันเริ่มไม่ได้<\/p><div class="gantt-edit-row">[\s\S]*data-gantt-mg[\s\S]*data-gantt-act="group" data-id="J4"/,
    "a head keeps the lock note and still gets the group select on a PP-locked job");
  assert.doesNotMatch(lockedPanel, /data-gantt-pos|data-gantt-snb|data-gantt-act="(urgent|locked|move|date)"/, "but no move, date, urgent or lock control");
  const lockedNoMachine = G.editPanelHtml(lockedJ4, { ...lockedEdit, machineDepts: [] }, NOW);
  assert.match(lockedNoMachine, /^<div class="gantt-edit"><p class="gantt-edit-note">[\s\S]*<\/p><\/div>$/, "without the machine right only the lock note is left");
  // ฝ่ายวางแผน: ปุ่มของคิวครบ ไม่มีกลุ่มเครื่อง · ผู้จัดการโรงงาน (pp + ผู้แก้กลุ่มเครื่อง): ทั้งสองอย่าง
  const ppPanel = G.editPanelHtml(stage("J3"), edit(true, []), NOW);
  assert.match(ppPanel, /data-gantt-pos[\s\S]*data-gantt-snb[\s\S]*data-gantt-act="locked"/);
  assert.doesNotMatch(ppPanel, /data-gantt-mg/, "the planner never gets the group select");
  assert.match(G.editPanelHtml(stage("J3"), edit(true), NOW), /data-gantt-pos[\s\S]*data-gantt-mg[\s\S]*data-gantt-act="locked"/, "the factory manager gets the queue controls and the group select");
  assert.match(G.editPanelHtml(lockedJ4, { ...lockedEdit, pp: true }, NOW), /data-gantt-pos|data-gantt-snb/, "a planner-level user still moves a locked job");
  // เลือกกลุ่มให้ J4: patch ของฐานข้อมูล = machineGroup · คิวไม่เปลี่ยน · แผนใหม่วาง J4 ในเจียร์ออโต้
  const proposal = G.buildProposal({ input, result, plans, dept: "GR", jobId: "J4", kind: "group", value: "g1" });
  assert.deepEqual(proposal.patch, { machineGroup: "g1" });
  assert.deepEqual(proposal.order, queues.GR);
  assert.equal(proposal.after.stages.find((item) => item.id === "J4").laneId, "g1");
  assert.equal(G.proposalText(proposal, model, LABELS).title, "ให้ SE-4 (PI-Q4) ใช้กลุ่มเครื่อง เจียร์ออโต้");
  const back = G.buildProposal({ input, result, plans, dept: "GR", jobId: "J3", kind: "group", value: null });
  assert.deepEqual(back.patch, { machineGroup: null });
  assert.equal(G.proposalText(back, model, LABELS).title, "ให้ SE-3 (PI-Q3) ใช้กลุ่มเครื่องตามค่าตั้งต้นของชิ้น");
  assert.equal(G.buildProposal({ input, result, plans, dept: "GR", jobId: "J3", kind: "group", value: "g2" }), null, "the same group = no change");
});

// งาน GR 15 ใบ ใบละ 16 ชม. (ค่าตั้งต้น 2 วันทำการ) ทุกใบส่งเข้าคลังในอีก 3 วัน ทุกงานลงเจียร์บอล (1 เครื่อง) = เกินกำลังทั้ง 4 สัปดาห์
function overloadData(count = 15) {
  const orders = [];
  const jobs = [];
  for (let i = 1; i <= count; i += 1) {
    const id = `PI-L${String(i).padStart(2, "0")}`;
    orders.push({ id, customer: `ลูกค้า ${i}`, whDue: NOW + 3 * DAY, orderedAt: NOW - 5 * DAY, status: "released" });
    jobs.push({ id: `L${i}`, orderId: id, dept: "GR", itemCode: "SE-4", name: "", kind: "SE", uom: "pcs", qtyPlanned: 100, qtyDone: 0, qtyReject: 0, status: "queued", dueAt: null, createdAt: NOW - 4 * DAY, reports: [] });
  }
  return { orders, jobs, items: [], boms: [], compounds: [], grConfig: [], grPlans: [], grRecords: [], grHandovers: [] };
}

test("capacity view: lanes × 8 weeks with coloured % cells, the bottleneck line only from 100 %, the load meaning in a tooltip, and the settings button for editors only", () => {
  const data = overloadData();
  const cap = capFixture();
  const empty = { versions: { RB: 0, GR: 0, PT: 0, BG: 0, PK: 0 }, queues: null, plans: [], changes: [], rights: { pp: true, depts: ALL_DEPTS } };
  const page = (user, query = "gv=capacity", capData = cap, status = "ready") => withCapacity(empty, capData, () => G.render({ ...ctxOf(query, data), user, helpers }, { dept: null }).html, status);
  const fm = page(USERS.fm); // ผู้จัดการโรงงาน = ผู้ตั้งค่ากลุ่มเครื่องทุกแผนก
  assert.match(fm, /<section class="gantt is-capacity" data-gantt-ui>/);
  assert.match(fm, /aria-pressed="true" data-gantt-go="[^"]*gv=capacity[^"]*">กำลังการผลิต<\/button>/);
  assert.doesNotMatch(fm, /gantt-chip|data-gantt-today|gantt-search/, "no zoom, today, search or state chips");
  assert.match(fm, /data-gantt-cap-open aria-haspopup="dialog">[\s\S]*ตั้งค่ากลุ่มเครื่อง<\/button>/);
  assert.match(fm, /data-gantt-cap-host/);
  const line = (fm.match(/<p class="gantt-cap-bottleneck" role="status" title="[^"]+">[\s\S]*?<span>([^<]+)<\/span><\/p>/) ?? [])[1];
  assert.match(line ?? "", /^คอขวด: GR · เจียร์บอล — \d+% ใน 4 สัปดาห์ · ต้องเพิ่ม OT ≈ [\d.,]+ ชม\.$/, line);
  assert.equal((fm.match(/class="gantt-cap-bottleneck"/g) ?? []).length, 1, "one bottleneck line");
  assert.match(fm, /<tr class="is-bottleneck"><th scope="row" class="gantt-cap-lane"><span class="gantt-cap-name">เจียร์บอล<\/span><\/th>/);
  assert.match(fm, /class="gantt-cap-cell is-over" data-gantt-cap-cell data-lane="g2" data-week="0" aria-haspopup="dialog" aria-expanded="false"/);
  assert.equal((fm.match(/<th scope="col"[^>]*>[^<]*<\/th>/g) ?? []).length, 8, "eight week columns");
  assert.match(fm, /<th scope="col" class="is-now" title="สัปดาห์นี้">/);
  assert.ok(fm.includes(`title="${G.LOAD_HELP}"`), "the load meaning is a tooltip");
  assert.equal(fm.split(G.LOAD_HELP).length - 1, 2, "…in the title and the accessible name of one header, not as permanent text");
  assert.match(fm, /<tr class="gantt-cap-dept"><th scope="rowgroup" colspan="9">/, "department sub-headers when all departments are shown");
  assert.equal((fm.match(/<span class="gantt-cap-name">ทั้งแผนก<\/span>/g) ?? []).length, 4, "RB, PT, BG and PK without groups are one row each");
  // ผู้อ่าน: ตารางเดียวกัน ไม่มีปุ่มตั้งค่า
  const staff = page(USERS.grStaff);
  assert.match(staff, /gantt-cap-bottleneck/);
  assert.doesNotMatch(staff, /data-gantt-cap-open|data-gantt-cap-host/);
  // ฝ่ายวางแผน (เฟส 3.1): ตารางเดียวกัน อ่านอย่างเดียว · ฐานข้อมูลเก่าที่ยังให้สิทธิ์ทุกแผนกก็ไม่แสดงปุ่ม (canEditMachines)
  for (const rights of [{ pp: true, all: false, depts: [] }, { pp: true, depts: ALL_DEPTS }]) {
    const pp = page(USERS.pp, "gv=capacity", capFixture({ rights }));
    assert.match(pp, /gantt-cap-bottleneck/);
    assert.doesNotMatch(pp, /data-gantt-cap-open|data-gantt-cap-host/, "the planner reads capacity without the settings button");
  }
  assert.match(page(USERS.gm), /data-gantt-cap-open/, "the general manager sets machine matters (phase 4 M1)");
  assert.doesNotMatch(page(USERS.gm, "gv=capacity", capFixture({ rights: { pp: true, all: false, depts: [] } })), /data-gantt-cap-open/, "but not while the database (phase 3.1) still says no");
  // หัวหน้า GR ได้ปุ่มตั้งค่า (เฉพาะ GR ในหน้าต่าง)
  assert.match(page(USERS.grHead, "gv=capacity", capFixture({ rights: { pp: false, all: false, depts: ["GR"] } })), /data-gantt-cap-open/);
  // กรองแผนก: เฉพาะแถวของแผนกนั้น ไม่มีหัวแผนก
  const pt = page(USERS.pp, "gv=capacity&gd=PT");
  assert.doesNotMatch(pt, /gantt-cap-dept|data-lane="g2"/);
  assert.match(pt, /<p class="gantt-note" role="status">ไม่มีกลุ่มเครื่องที่งานเกินกำลังใน 4 สัปดาห์นี้<\/p>/, "below 100 %: one short line");
  // ฐานข้อมูลยังไม่มี RPC / ไม่มีสิทธิ์ = ไม่มีมุมมองนี้ (URL ตรง ๆ ได้ข้อความเดียว)
  for (const status of ["unavailable", "forbidden"]) {
    const dept = page(USERS.pp, "", null, status);
    assert.doesNotMatch(dept, />กำลังการผลิต<\/button>/, `${status}: no capacity view button`);
    assert.match(page(USERS.pp, "gv=capacity", null, status), /<p class="gantt-empty" role="status">กำลังการผลิตยังไม่พร้อมใช้งาน<\/p>/);
  }
  assert.match(page(USERS.pp, "gv=capacity", null, "loading"), /กำลังโหลดกำลังการผลิต…/);
  assert.equal(G.readFilters((name) => new URLSearchParams("gv=capacity").get(name)).view, "capacity");
  assert.equal(G.readFilters((name) => new URLSearchParams("gv=capacity").get(name)).raw.gv, "capacity");
});

test("capacity model: rows follow the engine lanes, the filtered bottleneck falls back to the rows shown, tones and the bottleneck wording", () => {
  const data = overloadData();
  const cap = capFixture();
  const input = G.engineInput({ data, rules, now: NOW, holidays: new Set(), plan: null, capacity: cap });
  const result = P.buildSchedule(input);
  const all = G.capacityModel({ result, input, filters: filters("gv=capacity") });
  assert.equal(all.weeks.length, G.CAP_WEEKS);
  assert.deepEqual(all.rows.map((row) => row.laneId), ["RB:all", "g1", "g2", "PT:all", "BG:all", "PK:all"], "real groups in order; the closed group is not a row; no unassigned lane when every job has a group");
  assert.equal(all.bottleneck.laneId, "g2");
  assert.ok(all.bottleneck.pct >= 100 && all.bottleneck.otNeeded > 0);
  assert.equal(all.bottleneck.otNeeded % 0.5, 0, "OT needed in half hours");
  const gr = G.capacityModel({ result, input, filters: filters("gv=capacity&gd=GR") });
  assert.deepEqual(gr.depts.map((group) => group.dept), ["GR"]);
  const pk = G.capacityModel({ result, input, filters: filters("gv=capacity&gd=PK") });
  assert.equal(pk.bottleneck, null, "no load in PK = no bottleneck");
  const own = G.bottleneckOf([{ laneId: "a", units: 2, cells: [{ loadHours: 50, availableHours: 40 }, { loadHours: 30, availableHours: 40 }, { loadHours: 0, availableHours: 40 }, { loadHours: 0, availableHours: 40 }, { loadHours: 999, availableHours: 1 }] }]);
  assert.deepEqual(own, { laneId: "a", pct: 50, overloadHours: 10, otNeeded: 5 }, "only the first four weeks count");
  assert.equal(G.capacityTone({ pct: 100, loadHours: 5 }), "over");
  assert.equal(G.capacityTone({ pct: 85, loadHours: 5 }), "warn");
  assert.equal(G.capacityTone({ pct: 84.9, loadHours: 5 }), "ok");
  assert.equal(G.capacityTone({ pct: null, loadHours: 5 }), "over", "work but no capacity left this week");
  assert.equal(G.capacityTone({ pct: 0, loadHours: 0 }), "none");
  const row = { dept: "GR", name: "เจียร์ออโต้ 1 แกน" };
  assert.equal(G.bottleneckText({ bottleneck: { pct: 128.4, otNeeded: 36, row } }), "คอขวด: GR · เจียร์ออโต้ 1 แกน — 128% ใน 4 สัปดาห์ · ต้องเพิ่ม OT ≈ 36 ชม.");
  assert.equal(G.bottleneckText({ bottleneck: { pct: 99.9, otNeeded: 0, row } }), "");
  assert.equal(G.bottleneckText({ bottleneck: null }), "");
  // popup ของช่อง: ภาระเป็นชั่วโมง · OT ของสัปดาห์นั้น · งานที่มีภาระ
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("gv=capacity") });
  const g2 = all.rows.find((item) => item.laneId === "g2");
  const otCap = capFixture({ overtime: [{ groupId: "g2", date: "2026-12-01", hours: 2, reason: "เร่งงาน" }, { groupId: "g2", date: "2026-12-09", hours: 3, reason: "" }] });
  const view = G.capCellView(g2, 0, all, model, otCap, LABELS);
  assert.equal(view.title, "เจียร์บอล");
  assert.match(view.subtitle, /^GR .* · สัปดาห์ 30 พ\.ย\.–6 ธ\.ค\.$/);
  assert.match(view.lines[0][1], /^[\d.,]+ ชม\. จากกำลัง [\d.,]+ ชม\. \(\d+%\)$/);
  assert.deepEqual(view.lines.filter(([label]) => label === "OT"), [["OT", "1 ธ.ค. 2569 · 2 ชม. ต่อเครื่อง · เร่งงาน"]], "only this week's OT");
  assert.ok(view.jobs.length > 0 && view.jobs.length <= 30);
  assert.match(view.jobs[0].main, /^PI-L\d+ · SE-4$/);
});

test("capacity settings: checks before asking for a reason (name, units, duplicates, OT caps, no change), the preview capacity and the confirm titles", () => {
  const cap = capFixture({ overtime: [{ groupId: "g2", date: "2026-12-02", hours: 2, reason: "r" }] });
  const opts = { now: NOW, holidays: new Set(["2026-12-05"]) };
  const problem = (kind, payload) => G.capacityChangeProblem(kind, payload, cap, opts);
  assert.equal(problem("group", { dept: "GR", name: "  ", machineIds: [], units: 2 }), "ตั้งชื่อกลุ่มเครื่อง 1–80 ตัวอักษร");
  assert.equal(problem("group", { dept: "GR", name: "x".repeat(81), machineIds: [], units: 2 }), "ตั้งชื่อกลุ่มเครื่อง 1–80 ตัวอักษร");
  assert.equal(problem("group", { dept: "GR", name: "ใหม่", machineIds: [], units: 0 }), "จำนวนเครื่องต้องเป็นจำนวนเต็ม 1–200");
  assert.equal(problem("group", { dept: "GR", name: "ใหม่", machineIds: [], units: 2.5 }), "จำนวนเครื่องต้องเป็นจำนวนเต็ม 1–200");
  assert.equal(problem("group", { dept: "GR", name: "ใหม่", machineIds: ["m3"], units: 0 }), "", "picked machines set the count");
  assert.equal(problem("group", { dept: "GR", name: "เจียร์บอล", machineIds: [], units: 1 }), "แผนกนี้มีกลุ่มเครื่องชื่อนี้ที่เปิดใช้อยู่แล้ว");
  assert.equal(problem("group", { dept: "GR", name: "กลุ่มเก่า", machineIds: [], units: 1 }), "", "a closed group's name may be reused");
  assert.equal(problem("group", { dept: "PT", name: "เจียร์บอล", machineIds: [], units: 1 }), "", "names are per department");
  assert.equal(problem("group", { id: "g1", dept: "GR", name: "เจียร์ออโต้", machineIds: ["m2", "m1"], units: 9, active: true }), "ไม่มีอะไรเปลี่ยนจากค่าเดิม");
  assert.equal(problem("group", { id: "g1", dept: "GR", name: "เจียร์ออโต้", machineIds: ["m1"], units: 9, active: true }), "");
  assert.equal(problem("group", { id: "g9", dept: "GR", name: "กลุ่มเก่า", machineIds: [], units: 1, active: true }), "", "re-opening a closed group");
  assert.equal(problem("group", { id: "g1", dept: "GR", name: "เจียร์ออโต้ใหม่", machineIds: ["m1", "gone-id"], units: 2, active: true }), "เอาเครื่องที่ไม่อยู่ในทะเบียนแล้วออกจากกลุ่มก่อนบันทึก", "machines removed from the register are flagged before the reason");
  assert.equal(problem("item_group", { dept: "GR", itemCode: "SE-1", groupId: "g1" }), "ไม่มีอะไรเปลี่ยนจากค่าเดิม");
  assert.equal(problem("item_group", { dept: "GR", itemCode: "SE-9", groupId: null }), "ไม่มีอะไรเปลี่ยนจากค่าเดิม");
  assert.equal(problem("item_group", { dept: "GR", itemCode: "SE-1", groupId: null }), "");
  // OT: วันทำงาน 6 ชม. · วันอาทิตย์ / วันหยุด 8 ชม. · ทีละ 0.5 · 7 วันก่อนถึง 1 ปีหลัง · 0 = ลบ · กลุ่มที่ปิดใช้ตั้งไม่ได้
  assert.equal(problem("overtime", { groupId: "g1", date: "2026-12-01", hours: 6 }), "");
  assert.match(problem("overtime", { groupId: "g1", date: "2026-12-01", hours: 6.5 }), /^วันทำงานตั้ง OT ได้ 0–6 ชม\./);
  assert.match(problem("overtime", { groupId: "g1", date: "2026-12-01", hours: 1.25 }), /ทีละ 0\.5/);
  assert.equal(problem("overtime", { groupId: "g1", date: "2026-12-06", hours: 8 }), "", "a sunday");
  assert.equal(problem("overtime", { groupId: "g1", date: "2026-12-05", hours: 8 }), "", "a company holiday");
  assert.match(problem("overtime", { groupId: "g1", date: "2026-12-06", hours: 8.5 }), /^วันอาทิตย์ \/ วันหยุดบริษัทตั้ง OT ได้ 0–8 ชม\./);
  assert.equal(problem("overtime", { groupId: "g1", date: "2026-11-22", hours: 2 }), "เลือกวันที่ตั้งแต่ 7 วันก่อนถึง 1 ปีหลังวันนี้");
  assert.equal(problem("overtime", { groupId: "g1", date: "2026-11-23", hours: 2 }), "");
  assert.equal(problem("overtime", { groupId: "g1", date: "2026-02-30", hours: 2 }), "เลือกวันที่ตั้งแต่ 7 วันก่อนถึง 1 ปีหลังวันนี้");
  assert.equal(problem("overtime", { groupId: "g1", date: "2026-12-01", hours: 0 }), "ไม่มีอะไรเปลี่ยนจากค่าเดิม");
  assert.equal(problem("overtime", { groupId: "g2", date: "2026-12-02", hours: 2 }), "ไม่มีอะไรเปลี่ยนจากค่าเดิม");
  assert.equal(problem("overtime", { groupId: "g2", date: "2026-12-02", hours: 0 }), "", "0 deletes");
  assert.equal(problem("overtime", { groupId: "g9", date: "2026-12-02", hours: 2 }), "กลุ่มเครื่องที่ปิดใช้ตั้ง OT ไม่ได้");
  assert.equal(problem("overtime", { groupId: "zz", date: "2026-12-02", hours: 2 }), "เลือกกลุ่มเครื่อง");
  // กำลังการผลิตหลังแก้ (ไม่แตะของเดิม)
  const added = G.applyCapacityChange(cap, "group", { dept: "GR", name: " ใหม่ ", machineIds: [], units: 3 });
  assert.deepEqual(added.groups.at(-1), { id: "new:GR", dept: "GR", name: "ใหม่", machineIds: [], units: 3, active: true, sort: 4 });
  assert.equal(cap.groups.length, 3);
  assert.deepEqual(G.applyCapacityChange(cap, "group", { id: "g1", name: "ออโต้", machineIds: ["m1"], units: 9, active: false }).groups[0], { ...cap.groups[0], name: "ออโต้", machineIds: ["m1"], units: 1, active: false });
  assert.deepEqual(G.applyCapacityChange(cap, "item_group", { dept: "GR", itemCode: "SE-1", groupId: null }).items.map((row) => row.itemCode), ["SE-2", "SE-4"]);
  assert.deepEqual(G.applyCapacityChange(cap, "item_group", { dept: "GR", itemCode: "SE-5", groupId: "g2" }).items.at(-1), { dept: "GR", itemCode: "SE-5", groupId: "g2" });
  assert.deepEqual(G.applyCapacityChange(cap, "overtime", { groupId: "g2", date: "2026-12-02", hours: 0 }).overtime, []);
  assert.deepEqual(G.applyCapacityChange(cap, "overtime", { groupId: "g1", date: "2026-12-03", hours: 1.5 }).overtime.at(-1), { groupId: "g1", date: "2026-12-03", hours: 1.5, reason: "" });
  // หัวข้อของหน้าต่างยืนยัน
  const title = (kind, payload) => G.capacityChangeTitle(kind, payload, cap, LABELS);
  assert.equal(title("group", { dept: "GR", name: "ใหม่", machineIds: ["m3"], units: 1 }), `เพิ่มกลุ่มเครื่อง ใหม่ (1 เครื่อง) ใน ${LABELS.dept.GR}`);
  assert.equal(title("group", { id: "g1", name: "ออโต้", machineIds: [], units: 3, active: false }), "แก้กลุ่มเครื่อง เจียร์ออโต้: ชื่อเป็น ออโต้ · 2 → 3 เครื่อง · ปิดใช้");
  assert.equal(title("group", { id: "g1", name: "เจียร์ออโต้", machineIds: ["m1", "m3"], units: 2 }), "แก้กลุ่มเครื่อง เจียร์ออโต้: เปลี่ยนเครื่องในกลุ่ม");
  assert.equal(title("item_group", { dept: "GR", itemCode: "SE-5", groupId: "g2" }), "ตั้งค่าตั้งต้นของ SE-5 เป็นกลุ่มเครื่อง เจียร์บอล");
  assert.equal(title("item_group", { dept: "GR", itemCode: "SE-1", groupId: null }), "ล้างค่าตั้งต้นกลุ่มเครื่องของ SE-1");
  assert.equal(title("overtime", { groupId: "g2", date: "2026-12-02", hours: 3 }), "OT เจียร์บอล วันที่ 2 ธ.ค. 2569 2 → 3 ชม. ต่อเครื่อง");
  assert.equal(title("overtime", { groupId: "g1", date: "2026-12-03", hours: 1.5 }), "OT เจียร์ออโต้ วันที่ 3 ธ.ค. 2569 1.5 ชม. ต่อเครื่อง");
  assert.equal(title("overtime", { groupId: "g2", date: "2026-12-02", hours: 0 }), "ลบ OT ของ เจียร์บอล วันที่ 2 ธ.ค. 2569 (2 ชม.)");
  // ผลกระทบ: ข้อความเดียวกับการแก้คิว
  assert.deepEqual(G.impactText([], { orderById: new Map() }), { impact: ["ไม่มีใบไหนเสร็จช้าลง"], worse: false });
});

test("capacity settings html: one dialog per department with groups (machine checklist or a count), item defaults with search, OT with the caps in a tooltip; every value escaped", () => {
  const cap = capFixture({ groups: [...capFixture().groups, { id: "g<x>", dept: "GR", name: "<b>ชื่อ</b>", units: 1, machineIds: [], active: true, sort: 9 }], overtime: [{ groupId: "g2", date: "2026-12-02", hours: 2, reason: "<i>เร่ง</i>" }, { groupId: "g2", date: "2026-11-01", hours: 2, reason: "เก่า" }] });
  const base = { cap, dept: "GR", depts: ["GR"], labels: LABELS, form: null, itemQuery: "", itemCodes: ["SE-1", "SE-2", "SE-5"], itemNames: new Map([["SE-1", "ชิ้นหนึ่ง"]]), now: NOW, error: "", otDraft: null };
  const html = G.capSettingsHtml(base);
  assert.match(html, /<h2 class="gantt-confirm-title">ตั้งค่ากลุ่มเครื่อง · GR /, "one department: its name in the title, no tabs");
  assert.doesNotMatch(html, /data-gantt-cap-dept/);
  assert.doesNotMatch(html, /<b>|<i>/, "escaped");
  assert.match(html, /<span class="gantt-cap-gname">เจียร์ออโต้<\/span><span class="gantt-cap-meta">2 เครื่อง<\/span><button [^>]*data-gantt-cap-edit="g1"/);
  assert.match(html, /<span class="gantt-cap-meta">ปิดใช้<\/span>/);
  assert.match(html, /data-gantt-cap-edit="">เพิ่มกลุ่มเครื่อง<\/button>/);
  assert.match(html, /<select class="select" data-gantt-cap-item="SE-1" aria-label="กลุ่มเครื่องตั้งต้นของ SE-1"><option value="">ไม่ระบุ<\/option><option value="g1" selected>เจียร์ออโต้<\/option>/);
  assert.match(html, /<span class="gantt-cap-code">SE-1<\/span><span class="gantt-label-sub">ชิ้นหนึ่ง<\/span>/);
  assert.match(html, /data-gantt-cap-item="SE-5"[^>]*><option value="" selected>ไม่ระบุ<\/option>/);
  assert.match(html, /title="วันทำงาน: OT ต่อจาก 17:00 ไม่เกิน 6 ชม\. · วันอาทิตย์ \/ วันหยุดบริษัท/, "OT caps in a tooltip");
  assert.match(html, /type="date" min="2026-11-23" max="2027-12-01" value="2026-11-30" data-gantt-cap-ot-date/);
  assert.match(html, /data-gantt-cap-ot-del="g2" data-date="2026-12-02"/);
  assert.doesNotMatch(html, /data-date="2026-11-01"/, "OT older than a week cannot be changed and is not listed");
  assert.doesNotMatch(html, /\sname="/, "no named fields (not an unsaved BOM form)");
  // หลายแผนก (ฝ่ายวางแผน): ปุ่มแผนก · แผนกที่ยังไม่มีกลุ่ม = บรรทัดเดียว ไม่มีค่าตั้งต้น / OT
  const pk = G.capSettingsHtml({ ...base, dept: "PK", depts: ALL_DEPTS });
  assert.match(pk, /<button type="button" class="filter active" aria-pressed="true" data-gantt-cap-dept="PK">/);
  assert.match(pk, /ยังไม่มีกลุ่มเครื่อง แผนกนี้ทำทีละงาน/);
  assert.doesNotMatch(pk, /data-gantt-cap-q|data-gantt-cap-ot-group/);
  // ฟอร์มกลุ่ม: เลือกเครื่องแล้ว = จำนวนถูกล็อก · ไม่เลือก = พิมพ์จำนวน · กลุ่มเดิมมีช่องเปิดใช้
  const edit = G.capSettingsHtml({ ...base, form: { id: "g1", draft: null } });
  assert.match(edit, /<input type="checkbox" value="m1" data-gantt-cap-machine checked \/>[\s\S]*value="m3" data-gantt-cap-machine \/>/);
  assert.match(edit, /value="2" data-gantt-cap-units disabled/);
  assert.match(edit, /data-gantt-cap-active checked/);
  assert.doesNotMatch(edit, /data-gantt-cap-edit="">เพิ่มกลุ่มเครื่อง/, "one form at a time");
  const fresh = G.capSettingsHtml({ ...base, form: { id: null, draft: { name: "ร่าง", machineIds: [], units: 4 } } });
  assert.match(fresh, /value="ร่าง" data-gantt-cap-name/, "the draft survives a cancelled confirm");
  assert.match(fresh, /value="4" data-gantt-cap-units title/);
  assert.doesNotMatch(fresh, /data-gantt-cap-active/);
  // ค้นหาชิ้น: แสดงไม่เกิน 60 + บอกจำนวน
  const many = Array.from({ length: 75 }, (_, i) => `SE-${String(i).padStart(3, "0")}`);
  const list = G.capItemsHtml({ ...base, itemCodes: many });
  assert.equal((list.match(/data-gantt-cap-item=/g) ?? []).length, 60);
  assert.match(list, /แสดง 60 จาก 75 รายการ พิมพ์รหัสเพื่อค้นหา/);
  assert.equal((G.capItemsHtml({ ...base, itemCodes: many, itemQuery: "se-07" }).match(/data-gantt-cap-item=/g) ?? []).length, 5);
  assert.match(G.capItemsHtml({ ...base, itemQuery: "zzz" }), /ไม่พบชิ้นที่ตรงกับคำค้น/);
  // ชิ้นของแผนก: งานในหน้า + ที่ตั้งไว้แล้ว เรียงตามรหัส
  assert.deepEqual(G.deptItemCodes(queueData(), {}, cap, "GR"), ["SE-1", "SE-2", "SE-3", "SE-4", "SE-5"]);
  // กฎกลางของ popup: data-popup · ไม่ปิดจาก blur
  const source = fs.readFileSync("modules/gantt-pages.js", "utf8");
  assert.match(source, /popup\.className = "gantt-confirm gantt-cap-modal";\s*popup\.setAttribute\("data-popup", ""\)/);
  assert.doesNotMatch(source, /addEventListener\(\s*["'](blur|focusout)["']/);
  assert.match(fs.readFileSync("styles.css", "utf8"), /\.gantt-cap-table \.gantt-cap-lane \{ position: sticky; left: 0;/, "lane names stick while the table scrolls sideways");
});

test("capacity rights (phase 3.1, general manager from phase 4 M1): database rights and canEditMachines must agree; the planner never edits machine matters", () => {
  for (const who of ["fm", "afm", "gm", "admin"]) assert.deepEqual(G.capacityRights(capFixture(), USERS[who], helpers), { depts: ALL_DEPTS }, `${who}: every department`);
  assert.deepEqual(G.capacityRights(capFixture({ rights: { pp: false, all: false, depts: ["GR"] } }), USERS.grHead, helpers), { depts: ["GR"] });
  assert.deepEqual(G.capacityRights(capFixture({ rights: { pp: true, all: true, depts: ALL_DEPTS } }), USERS.grHead, helpers), { depts: ["GR"] }, "server says every department, client says GR head");
  assert.deepEqual(G.capacityRights(capFixture({ rights: { pp: false, all: false, depts: ["GR"] } }), USERS.grStaff, helpers), { depts: [] });
  assert.deepEqual(G.capacityRights(capFixture({ rights: { pp: true, all: false, depts: [] } }), USERS.pp, helpers), { depts: [] }, "the planner: no department");
  assert.deepEqual(G.capacityRights(capFixture({ rights: { pp: true, depts: ALL_DEPTS } }), USERS.pp, helpers), { depts: [] }, "an old database still granting the planner: the client rule says no");
  assert.deepEqual(G.capacityRights(capFixture({ rights: { pp: true, depts: ALL_DEPTS } }), USERS.fm, helpers), { depts: ALL_DEPTS }, "an old database and the factory manager: every department as before");
  assert.deepEqual(G.capacityRights(capFixture({ rights: { pp: true, all: false, depts: [] } }), USERS.gm, helpers), { depts: [] }, "the general manager on a phase 3.1 database: no department");
  assert.deepEqual(G.capacityRights(null, USERS.fm, helpers), { depts: [] });
  assert.deepEqual(G.capacityRights(capFixture(), null, helpers), { depts: [] });
  // ตัวโหลด: depts ตามที่ฐานข้อมูลส่ง (ไม่ขยายจาก pp) · all = ทุกแผนก
  assert.deepEqual(D.normalizeCapacity({ rights: { pp: true, all: false, depts: [] } }).rights, { pp: true, all: false, depts: [] }, "pp alone no longer means every department");
  assert.deepEqual(D.normalizeCapacity({ rights: { pp: true, all: true, depts: ["GR"] } }).rights, { pp: true, all: true, depts: ALL_DEPTS });
  assert.deepEqual(D.normalizeCapacity({ rights: { pp: false, depts: ["GR", "QA"] } }).rights, { pp: false, all: false, depts: ["GR"] });
});

test("history: machine group, group, item default and OT rows read as words; rows without a job show their subject (date in Thai) and are searchable", () => {
  const row = (over) => ({ at: NOW, by: "สมศรี วางแผน", dept: "GR", jobId: "", orderId: "", from: null, to: null, reason: "เหตุผล", subject: null, ...over });
  assert.equal(G.changeText(row({ field: "machine_group", jobId: "J2", from: null, to: "เจียร์บอล" })), "กลุ่มเครื่องของงาน ตามค่าตั้งต้นของชิ้น → เจียร์บอล");
  assert.equal(G.changeText(row({ field: "machine_group", jobId: "J2", from: "เจียร์บอล", to: null })), "กลุ่มเครื่องของงาน เจียร์บอล → ตามค่าตั้งต้นของชิ้น");
  assert.equal(G.changeText(row({ field: "group", to: "3 เครื่อง" })), "เพิ่มกลุ่มเครื่อง 3 เครื่อง");
  assert.equal(G.changeText(row({ field: "group", from: "3 เครื่อง", to: "ปิดใช้" })), "กลุ่มเครื่อง 3 เครื่อง → ปิดใช้");
  assert.equal(G.changeText(row({ field: "item_group", to: "เจียร์บอล" })), "ค่าตั้งต้นกลุ่มเครื่อง ไม่ระบุ → เจียร์บอล");
  assert.equal(G.changeText(row({ field: "overtime", to: "2" })), "ตั้ง OT 2 ชม.");
  assert.equal(G.changeText(row({ field: "overtime", from: "2", to: "7.5" })), "OT 2 → 7.5 ชม.");
  assert.equal(G.changeText(row({ field: "overtime", from: "2" })), "ลบ OT 2 ชม.");
  const changes = [
    row({ field: "overtime", to: "2", subject: "เจียร์บอล · 2026-12-02", at: NOW - 1000 }),
    row({ field: "item_group", to: "เจียร์บอล", subject: "SE-4", at: NOW - 2000 }),
    row({ field: "machine_group", jobId: "J2", orderId: "PI-Q2", to: "เจียร์บอล", at: NOW - 3000 }),
  ];
  const page = withPlan(planData([], { pp: false, depts: [] }, D.normalizePlan({ changes: changes.map((item) => ({ ...item, at: new Date(item.at).toISOString() })) }).changes), () => G.render({ ...ctxOf("gv=history", queueData()), user: USERS.grStaff, helpers }, { dept: null }).html);
  assert.match(page, /<span class="gantt-hist-job">เจียร์บอล · 2 ธ\.ค\. 2569<\/span> ตั้ง OT 2 ชม\./);
  assert.match(page, /<span class="gantt-hist-job">SE-4<\/span> ค่าตั้งต้นกลุ่มเครื่อง ไม่ระบุ → เจียร์บอล/);
  assert.match(page, /<span class="gantt-hist-job">PI-Q2 · SE-2<\/span> กลุ่มเครื่องของงาน ตามค่าตั้งต้นของชิ้น → เจียร์บอล/);
  assert.equal(G.historyModel(changes, { q: "se-4" }).total, 1, "the subject is searchable");
});

test("gantt-data capacity: the loader has the same status model, normalizes every field, and saveCapacity checks the reason first, uses the returned capacity and reloads the plan", async () => {
  const calls = [];
  let mode = "missing";
  const capacityAnswer = {
    groups: [{ id: "g1", dept: "GR", name: " เจียร์ ", units: 3, machineIds: ["m1", "m1", null, 5], active: true, sort: 1 }, { id: "g2", dept: "QA", name: "x", units: 1 }, { id: "g3", dept: "GR", name: "y", units: 0 }, { id: "g4", dept: "RB", name: "z", units: 2, active: false, sort: null }],
    items: [{ dept: "GR", itemCode: "SE-1", groupId: "g1" }, { dept: "GR", itemCode: "", groupId: "g1" }, { dept: "XX", itemCode: "A", groupId: "g1" }],
    overtime: [{ groupId: "g1", date: "2026-12-02", hours: "2.5", reason: "r" }, { groupId: "g1", date: "2026-12-03", hours: 9 }, { groupId: "g1", date: "bad", hours: 1 }, { groupId: "g1", date: "2026-12-04", hours: 1.2 }],
    machines: [{ id: "m1", code: "GR-1", name: "เครื่อง", dept: "GR" }, { id: "m2", code: "X", name: "x", dept: "MT" }],
    rights: { pp: false, depts: ["GR", "QA"] },
  };
  const data = D.createGanttData({
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (mode === "missing") return { data: null, error: { code: "PGRST202", message: "Could not find the function public.app_gantt_capacity" } };
      if (mode === "forbidden") return { data: null, error: { message: "BOM_FORBIDDEN" } };
      if (name === "app_gantt_capacity_save" && mode === "invalid") return { data: null, error: { message: "GANTT_INVALID" } };
      if (name === "app_gantt_plan") return { data: { plans: [], changes: [], rights: { pp: false, depts: [] } }, error: null };
      return { data: name === "app_gantt_capacity_save" ? { ...capacityAnswer, groups: [...capacityAnswer.groups, { id: "g5", dept: "GR", name: "ใหม่", units: 1 }] } : capacityAnswer, error: null };
    },
    owner: () => mode,
  });
  await data.loadCapacity();
  assert.equal(data.capacity().status, "unavailable");
  assert.equal(data.needsCapacity(), false, "a missing RPC is not retried on every render");
  mode = "forbidden";
  await data.loadCapacity();
  assert.equal(data.capacity().status, "forbidden");
  mode = "ok";
  await data.loadCapacity();
  assert.deepEqual(data.capacity().data, {
    groups: [{ id: "g1", dept: "GR", name: "เจียร์", units: 3, machineIds: ["m1", "5"], active: true, sort: 1 }, { id: "g4", dept: "RB", name: "z", units: 2, machineIds: [], active: false, sort: null }],
    items: [{ dept: "GR", itemCode: "SE-1", groupId: "g1" }],
    overtime: [{ groupId: "g1", date: "2026-12-02", hours: 2.5, reason: "r" }],
    machines: [{ id: "m1", code: "GR-1", name: "เครื่อง", dept: "GR" }],
    rights: { pp: false, all: false, depts: ["GR"] },
  });
  calls.length = 0;
  assert.deepEqual(await data.saveCapacity("group", { dept: "GR", name: "ใหม่", units: 1 }, " ab "), { ok: false, code: "GANTT_REASON_REQUIRED", message: D.errorText("GANTT_REASON_REQUIRED") });
  assert.deepEqual(await data.saveCapacity("bogus", {}, "เหตุผลยาวพอ"), { ok: false, code: "GANTT_INVALID", message: D.capacityErrorText("GANTT_INVALID") });
  assert.equal(calls.length, 0, "nothing reaches the database");
  assert.deepEqual(await data.saveCapacity("group", { dept: "GR", name: "ใหม่", units: 1 }, " เพิ่มเครื่องใหม่ "), { ok: true });
  assert.deepEqual(calls.map(([name]) => name), ["app_gantt_capacity_save", "app_gantt_plan"]);
  assert.deepEqual(calls[0][1], { p_kind: "group", p_payload: { dept: "GR", name: "ใหม่", units: 1 }, p_reason: "เพิ่มเครื่องใหม่" });
  assert.ok(data.capacity().data.groups.some((group) => group.id === "g5"), "the returned capacity is used at once");
  mode = "invalid";
  const failed = await data.saveCapacity("overtime", { groupId: "g1", date: "2026-12-02", hours: 9 }, "เหตุผลยาวพอ");
  assert.deepEqual([failed.ok, failed.code], [false, "GANTT_INVALID"]);
  assert.match(failed.message, /ชื่อกลุ่มซ้ำ/);
  assert.equal(D.capacityErrorText("BOM_FORBIDDEN"), "บัญชีนี้ไม่มีสิทธิ์ตั้งค่ากลุ่มเครื่องของแผนกนี้");
  assert.equal(D.capacityErrorText("GANTT_STALE"), D.errorText("GANTT_STALE"));
  // แผน: machineGroupId ของแถวแผน · subject ของประวัติ · field ใหม่
  const plan = D.normalizePlan({ plans: [{ jobId: "J1", machineGroupId: "g1" }, { jobId: "J2", machineGroupId: "" }], changes: [{ at: "2026-11-30T02:00:00Z", field: "overtime", jobId: "", orderId: "", subject: "เจียร์ · 2026-12-02", to: "2" }, { field: "group", subject: "" }] });
  assert.deepEqual(plan.plans.map((row) => row.machineGroupId), ["g1", null]);
  assert.deepEqual(plan.changes.map((row) => [row.field, row.subject, row.jobId]), [["overtime", "เจียร์ · 2026-12-02", ""], ["group", null, ""]]);
  // save ส่ง machineGroup ผ่าน p_patch ตามที่ได้
  mode = "ok";
  calls.length = 0;
  await data.save({ dept: "GR", expectedVersion: 0, order: ["J1"], jobId: "J1", patch: { machineGroup: null }, reason: "ใช้ค่าตั้งต้น" });
  assert.deepEqual(calls[0][1].p_patch, { machineGroup: null });
});

// ---------- เฟส 4 M1: วัตถุดิบไม่พอ (เตือนเท่านั้น) · วันเสร็จคาดการณ์ของใบ ----------
const RF = require("../../modules/rubberflow-rules.js");
function partShortData() {
  const orders = [1, 2].map((i) => ({ id: `PI-S${i}`, customer: `ลูกค้า ${i}`, whDue: NOW + (5 + i) * DAY, orderedAt: NOW - 5 * DAY, status: "released" }));
  const jobs = [1, 2].map((i) => ({ id: `S${i}`, orderId: `PI-S${i}`, dept: "ST", itemCode: "P-BOX", name: "กล่อง", kind: "PURCHASED", uom: "pcs", qtyPlanned: 5, qtyDone: 0, qtyReject: 0, status: "queued", dueAt: null, createdAt: NOW - 4 * DAY, reports: [] }));
  return { orders, jobs, items: [], boms: [], compounds: [], grConfig: [], grPlans: [], grRecords: [], grHandovers: [], stock: [{ itemCode: "P-BOX", qty: 6, safetyQty: 0 }] };
}

test("material shortage: a bought part goes to the job that starts first; the short job gets a bar mark, a chip and popup lines; gs=1 shows only short jobs; dates do not move", () => {
  const data = partShortData();
  const result = scheduleFor(data, null);
  const marks = P.materialShortages(result, G.shortageSources({ result, data, now: NOW }));
  assert.deepEqual(Object.keys(marks), ["S2"], "same start: S1 (by id) takes 5 of the 6, S2 is short");
  assert.deepEqual(marks.S2, [{ kind: "part", code: "P-BOX", name: "กล่อง", uom: "pcs", need: 5, available: 1, short: 4 }]);
  const html = G.render({ ...ctxOf("gd=ST", data), user: USERS.grStaff, helpers }, { dept: null }).html;
  assert.match(html, /class="gantt-bar is-todo is-short is-cust-(\d|none)" data-gantt-bar="stage" data-id="S2"[^>]*aria-label="[^"]*วัตถุดิบไม่พอ"/, "the short job is marked and says so to a screen reader");
  assert.doesNotMatch(html, /is-short is-cust-(\d|none)" data-gantt-bar="stage" data-id="S1"/);
  assert.match(html, /class="filter gantt-chip is-short" aria-pressed="false" data-gantt-go="[^"]*gs=1[^"]*"[^>]*>.*วัตถุดิบไม่พอ <span class="gantt-count">1<span class="gantt-unit"> งาน<\/span><\/span>/);
  const only = G.render({ ...ctxOf("gd=ST&gs=1", data), user: USERS.grStaff, helpers }, { dept: null }).html;
  assert.match(only, /data-id="S2"/);
  assert.doesNotMatch(only, /data-id="S1"/, "gs=1 hides jobs with enough material");
  assert.match(only, /class="filter gantt-chip is-short active" aria-pressed="true"/);
  // popup: หนึ่งบรรทัดต่อรหัส
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("gd=ST"), shortages: marks });
  const row = model.groups.flatMap((group) => group.rows).find((item) => item.id === "S2");
  const view = G.popupModel(row, model, LABELS, rules.UOMS, P.FALLBACK_DAYS);
  assert.ok(view.lines.some(([label]) => label === G.SHORT_LABEL));
  const line = view.lines.find(([label]) => label.startsWith("P-BOX"));
  assert.match(line[1], /^ต้องใช้ 5 .* · มีให้งานนี้ 1 .* · ขาด 4 /);
  // ไม่มีงานที่ขาด = ไม่มีชิป · ไม่มีรายการสต็อก = ไม่มีเครื่องหมาย
  const enough = { ...data, stock: [{ itemCode: "P-BOX", qty: 10 }] };
  assert.doesNotMatch(G.render({ ...ctxOf("gd=ST", enough), user: USERS.grStaff, helpers }, { dept: null }).html, /is-short/);
  assert.doesNotMatch(G.render({ ...ctxOf("gd=ST", { ...data, stock: [] }), user: USERS.grStaff, helpers }, { dept: null }).html, /is-short/);
  assert.deepEqual(scheduleFor(data, null).stages.map((item) => [item.id, item.plannedStart, item.plannedFinish]), result.stages.map((item) => [item.id, item.plannedStart, item.plannedFinish]));
});

test("material shortage: RB chemicals come from the WO still to weigh (requisitions being weighed are held), a job without a WO uses its approved recipe, no RubberFlow data = no source", () => {
  const recipe = { id: "R1", revision: 1, status: "approved", batchKg: 10, items: [{ materialCode: "M1", phr: 100 }] };
  const data = {
    jobs: [
      { id: "RB1", orderId: "PI-1", dept: "RB", itemCode: "ROD", qtyPlanned: 50, qtyDone: 0, status: "queued", externalRef: { woId: "WO1" } },
      { id: "RB2", orderId: "PI-2", dept: "RB", itemCode: "ROD", qtyPlanned: 10, qtyDone: 0, status: "queued", externalRef: null },
    ],
    items: [{ code: "ROD", uom: "rod", rubber: { compound: "C1", kgPerRoll: 0.5 } }],
    compounds: [{ code: "C1", recipeId: "R1" }],
    boms: [],
  };
  const rfData = {
    orders: [{ id: "WO1", status: "released", recipeId: "R1", recipeRevision: 1, targetKg: 20, sourceJobId: "RB1" }],
    recipes: [recipe],
    requisitions: [{ id: "Q9", orderId: "WO-OTHER", status: "weighing", lines: [{ materialCode: "M1", targetKg: 3, actualKg: null, lotNo: "L1" }] }],
    materialLots: [{ lotNo: "L1", materialCode: "M1", qtyKg: 15, rbKg: 5, status: "available", expiry: NOW + 100 * DAY }, { lotNo: "L2", materialCode: "M1", qtyKg: 50, rbKg: 0, status: "hold", expiry: NOW + 100 * DAY }],
    materials: [{ code: "M1", name: "สาร 1" }],
  };
  const result = { stages: [
    { id: "RB1", jobId: "RB1", dept: "RB", synthetic: false, done: false, status: "queued", qtyDone: 0, qtyReject: 0, actualStart: null, plannedStart: NOW },
    { id: "RB2", jobId: "RB2", dept: "RB", synthetic: false, done: false, status: "queued", qtyDone: 0, qtyReject: 0, actualStart: null, plannedStart: NOW + DAY },
  ] };
  const source = G.chemicalSource({ result, data, helpers, rf: { data: rfData, remote: true }, rfRules: RF, now: NOW });
  assert.deepEqual(source.onHand, [{ code: "M1", qty: 17 }], "15 + 5 usable, minus 3 being weighed; the held lot counts zero");
  // RB1: WO1 ต้องใช้ 20 kg · RB2: ไม่มี WO → 10 rod × 0.5 kg เผื่อ 5% = 5.25 kg → 1 batch × 10 kg
  assert.deepEqual(source.needs.map((need) => [need.jobId, need.code, need.qty]), [["RB1", "M1", 20], ["RB2", "M1", 10]]);
  const marks = P.materialShortages(result, [source]);
  assert.deepEqual(marks.RB1, [{ kind: "chemical", code: "M1", name: "สาร 1", uom: "kg", need: 20, available: 17, short: 3 }]);
  assert.deepEqual(marks.RB2, [{ kind: "chemical", code: "M1", name: "สาร 1", uom: "kg", need: 10, available: 0, short: 10 }]);
  assert.equal(G.chemicalSource({ result, data, helpers, rf: null, rfRules: RF, now: NOW }), null, "no RubberFlow data (no right / not loaded): no chemical marks");
  assert.equal(G.chemicalSource({ result, data, helpers, rf: { data: { ...rfData, materialLots: [] }, remote: true }, rfRules: RF, now: NOW }), null);
  // WO ที่ผูกแต่หาไม่พบ = ไม่เดา
  const lost = G.chemicalSource({ result, data, helpers, rf: { data: { ...rfData, orders: [] }, remote: true }, rfRules: RF, now: NOW });
  assert.deepEqual(lost.needs.map((need) => need.jobId), ["RB2"]);
});

test("order forecast (SA): the order finish, late flag and days late of the schedule the Gantt draws; orders not scheduled have none", () => {
  const data = queueData();
  data.orders.push({ id: "PI-DRAFT", customer: "ร่าง", whDue: NOW + DAY, orderedAt: NOW, status: "draft" });
  const forecast = G.orderForecast(ctxOf("", data));
  const result = scheduleFor(data, null);
  assert.ok(forecast instanceof Map);
  for (const row of result.orders) assert.deepEqual(forecast.get(row.id), { finish: row.finish, late: row.late === true, daysLate: Math.max(0, Number(row.daysLate) || 0) });
  assert.equal(forecast.has("PI-DRAFT"), false);
  assert.equal(G.orderForecast(ctxOf("", data)), forecast, "remembered while nothing changes");
});

// ---------- เฟส 4 M2: ลองจัดแผน · ส่งออก · แผนตั้งต้น ----------
const trialRender = (user, trials, plan = planData([], { pp: false, depts: [] }), query = "") => withPlan(plan, () => {
  const session = G.trialSession(G.trialKey("", null, user));
  session.on = true;
  session.trials = trials;
  try { return G.render({ ...ctxOf(query, queueData()), user, helpers }, { dept: null }).html; } finally { session.on = false; session.trials = []; }
});

test("trial mode: anyone who reads the plan may try edits; ghost bars show the plan before, the panel lists each edit and the orders that finish later, nothing real can be edited meanwhile", () => {
  const html = trialRender(USERS.grStaff, [{ kind: "move", dept: "GR", jobId: "J5", to: 0 }, { kind: "move", dept: "GR", jobId: "J1", to: 0 }]);
  assert.match(html, /class="gantt is-edit is-trial"/, "read-only staff get the trial edit buttons");
  assert.match(html, /data-gantt-trial-toggle aria-pressed="true"/);
  assert.match(html, /เลิกลองจัดแผน/);
  assert.match(html, /ย้าย SE-5 \(PI-Q5\) ในคิว [^<]+ ไปลำดับที่รอทำ 1/);
  assert.match(html, /งานนี้ไม่อยู่ในคิวที่รอทำแล้ว/, "a started job cannot be moved: listed as skipped");
  assert.match(html, /class="gantt-ghost"/);
  assert.match(html, /ผลต่อใบสั่งผลิต/);
  assert.match(html, /PI-Q2 · ลูกค้า 2: เสร็จช้าลง/);
  assert.ok(!html.includes("data-gantt-confirm-host"), "no real save in trial mode");
  assert.ok(!html.includes("data-gantt-baseline"), "no baseline button in trial mode");
  // ออกจากโหมด = แผนจริงไม่มีแท่งจาง ไม่มีกล่องลองจัด
  const plain = withPlan(planData([], { pp: false, depts: [] }), () => G.render({ ...ctxOf("", queueData()), user: USERS.grStaff, helpers }, { dept: null }).html);
  assert.ok(!plain.includes("gantt-ghost") && !plain.includes("gantt-trial\""));
  assert.match(plain, /data-gantt-trial-toggle aria-pressed="false"/);
  assert.ok(!plain.includes("data-gantt-move"), "staff stay read-only outside trial mode");
  // ผู้ใช้เปลี่ยน = รายการที่ลองถูกทิ้ง
  const session = G.trialSession(G.trialKey("", null, USERS.grStaff));
  session.on = true;
  session.trials = [{ kind: "urgent", dept: "GR", jobId: "J4", value: true }];
  assert.deepEqual(G.trialSession(G.trialKey("", null, USERS.pp)).trials, []);
  assert.equal(G.trialSession(G.trialKey("", null, USERS.pp)).on, false);
});

test("trial edit panel has no lock toggle; trial texts and the made-up order line", () => {
  const data = queueData();
  const result = scheduleFor(data, null);
  const queue = G.queueOf(result, "GR", []);
  const stageJ3 = result.stages.find((row) => row.id === "J3");
  const panel = G.editPanelHtml(stageJ3, { pp: true, trial: true, depts: ["GR"], machineDepts: [], queue: () => queue }, NOW);
  assert.match(panel, /งานด่วน/);
  assert.ok(!panel.includes("ล็อกตำแหน่ง"));
  assert.match(panel, /ลองแก้แผนของงานนี้ \(ไม่บันทึก\)/);
  const m = G.buildModel({ result, items: [], labels: LABELS, filters: filters() });
  const cap = { groups: [{ id: "g1", dept: "GR", name: "เจียร์ 1", units: 1, active: true }] };
  assert.equal(G.trialText({ kind: "overtime", groupId: "g1", date: "2026-12-01", hours: 2 }, m, LABELS, cap), "OT เจียร์ 1 วันที่ 1 ธ.ค. 2569 2 ชม. ต่อเครื่อง");
  assert.equal(G.trialText({ kind: "date", dept: "GR", jobId: "J3", value: "2026-12-02" }, m, LABELS, cap), "ตั้งเริ่มได้ไม่ก่อน 2 ธ.ค. 2569 ให้ SE-3 (PI-Q3)");
  const view = G.trialPanelModel({ problems: [{ index: 0, code: "no-item" }], orderIds: ["ใบสมมติ 1"], impact: [], trialOrders: [{ id: "ใบสมมติ 1", finish: NOW + 3 * DAY, late: true, daysLate: 2 }] },
    [{ kind: "order", itemCode: "X", qty: 1, whDue: "2026-12-01" }, { kind: "order", itemCode: "FG-1", qty: 5, whDue: "2026-12-02" }], m, LABELS, cap);
  assert.equal(view.items[0].problem, "ไม่พบรหัสสินค้านี้");
  assert.match(view.items[1].text, /^ใบสมมติ 1: FG-1 5 · ส่งเข้าคลัง 2 ธ.ค. 2569$/, "the id of the made-up order skips the failed one");
  assert.deepEqual(view.impact, ["ไม่มีใบไหนเสร็จช้าลง", "ใบสมมติ 1: เสร็จ 3 ธ.ค. 2569 · เลยกำหนดส่งเข้าคลัง 2 วัน"]);
  assert.equal(view.worse, true);
  const html = G.trialPanelHtml({ view, items: [{ code: "FG-1", name: "<b>" }], groups: [{ id: "g1", label: "GR · เจียร์ 1" }], now: NOW, labels: LABELS });
  assert.match(html, /data-gantt-trial-add="order"/);
  assert.match(html, /data-gantt-trial-add="overtime"/);
  assert.match(html, /FG-1 · &lt;b&gt;/, "item names are escaped");
  assert.deepEqual(G.trialOrderItems({ items: [{ code: "B", kind: "FG" }, { code: "A", kind: "FG" }, { code: "S", kind: "SE" }], boms: [{ itemCode: "A", status: "approved" }, { itemCode: "B", status: "draft" }, { itemCode: "S", status: "approved" }] }).map((item) => item.code), ["A"]);
});

test("baselines: the button with the count shows for the planner only when the database sends baselines and the right; the job popup shows the baseline once; per-order keep asks a reason when it replaces", () => {
  const data = queueData();
  const result = scheduleFor(data, null);
  const j2 = result.stages.find((row) => row.id === "J2");
  const baselines = [{ jobId: "J2", start: j2.plannedStart, finish: j2.plannedFinish - 2 * DAY, savedAt: NOW - DAY }];
  const withBase = (rights) => ({ ...planData([], rights), baselines });
  const ppHtml = withPlan(withBase({ pp: true, depts: ALL_DEPTS, baseline: true }), () => G.render({ ...ctxOf("", data), user: USERS.pp, helpers }, { dept: null }).html);
  assert.match(ppHtml, /data-gantt-baseline aria-haspopup="dialog"[^>]*>.*เก็บแผนตั้งต้น <span class="gantt-count">4<\/span>/, "J1 (started) J3 J4 J5 have none yet");
  assert.match(ppHtml, /data-gantt-baseline-host/);
  const staff = withPlan(withBase({ pp: false, depts: [] }), () => G.render({ ...ctxOf("", data), user: USERS.grStaff, helpers }, { dept: null }).html);
  assert.ok(!staff.includes("data-gantt-baseline"));
  const noRight = withPlan(withBase({ pp: true, depts: ALL_DEPTS }), () => G.render({ ...ctxOf("", data), user: USERS.pp, helpers }, { dept: null }).html);
  assert.ok(!noRight.includes("data-gantt-baseline"), "an old database without rights.baseline: no button");
  const oldDb = withPlan(planData([], { pp: true, depts: ALL_DEPTS, baseline: true }), () => G.render({ ...ctxOf("", data), user: USERS.pp, helpers }, { dept: null }).html);
  assert.ok(!oldDb.includes("data-gantt-baseline"), "no baselines key = no button");
  const m = G.buildModel({ result, items: [], labels: LABELS, filters: filters() });
  const row = m.groups.flatMap((group) => group.rows).find((item) => item.id === "J2");
  const index = P.baselineIndex(baselines);
  const lines = G.popupModel(row, m, LABELS, {}, {}, { baselines: index }).lines.filter(([label]) => label === "แผนตั้งต้น");
  assert.equal(lines.length, 1);
  assert.match(lines[0][1], /· เสร็จช้ากว่า 2 วัน$/);
  assert.equal(G.popupModel(m.groups.flatMap((group) => group.rows).find((item) => item.id === "J3"), m, LABELS, {}, {}, { baselines: index }).lines.some(([label]) => label === "แผนตั้งต้น"), false);
  const all = P.baselineCandidates(result, index, { orderId: "PI-Q2", all: true });
  assert.deepEqual(all.map((job) => job.jobId), ["J2"]);
  const ask = G.baselineAsk(all, index, { orderNo: "PI-Q2" });
  assert.deepEqual(ask, { title: "เก็บแผนตั้งต้นของใบ PI-Q2 จากแผนวันนี้ (1 งาน)", lines: ["1 งานมีแผนตั้งต้นแล้ว จะถูกแทนด้วยแผนวันนี้"], needReason: true });
  assert.match(G.baselineConfirmHtml(ask), /เหตุผลที่เก็บทับ \(จำเป็น\)/);
  assert.equal(G.baselineAsk(P.baselineCandidates(result, index), index).needReason, false);
  assert.ok(!G.baselineConfirmHtml(G.baselineAsk(P.baselineCandidates(result, index), index)).includes("data-gantt-reason"));
  assert.match(G.changeText({ field: "baseline", from: "2026-12-01 08:00/2026-12-02 17:00", to: "2026-12-03 08:00/2026-12-04 12:00" }), /^แผนตั้งต้น 1 ธ.ค. 2569 08:00 – 2 ธ.ค. 2569 17:00 → 3 ธ.ค. 2569 08:00 – 4 ธ.ค. 2569 12:00$/);
});

test("export: menu items follow what the account can read; CSV rows have Thai headers, Bangkok dates and follow the department filter", () => {
  const data = queueData();
  const result = scheduleFor(data, null);
  const m = G.buildModel({ result, items: [], labels: LABELS, filters: filters() });
  const env = { result, input: G.engineInput({ data, rules, now: NOW, holidays: new Set() }), model: m, labels: LABELS, uoms: rules.UOMS, baselines: null, changes: null, jobs: data.jobs, dept: "", now: NOW, trial: false };
  assert.deepEqual(G.exportItems(env).map((item) => item.id), ["plan", "late", "actual"]);
  assert.equal(G.exportItems(env).find((item) => item.id === "actual").label, "CSV ทำจริงเทียบกำหนด");
  const full = { ...env, baselines: [], changes: [{ at: NOW, by: "ก", dept: "GR", jobId: "J2", orderId: "PI-Q2", field: "baseline", from: null, to: "2026-12-01 08:00/2026-12-01 12:00", reason: "" }], input: { ...env.input, capacity: { groups: [], items: [], overtime: [] } } };
  assert.deepEqual(G.exportItems(full).map((item) => item.id), ["plan", "late", "load", "actual", "history"]);
  const plan = G.reportCsv("plan", env);
  assert.equal(plan.name, "แผนผลิต-2026-11-30.csv");
  assert.equal(plan.rows[0][0], "เลขใบสั่งผลิต");
  const j2 = plan.rows.find((row) => row[4] === "SE-2");
  assert.match(j2[9], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, "planned start in Bangkok time");
  assert.equal(j2[2], "2026-12-05", "warehouse due as a Bangkok date");
  assert.ok(plan.rows.some((row) => row[3] === (LABELS.dept.WH ?? "WH")), "warehouse steps are plan rows too");
  const gr = G.reportCsv("plan", { ...env, dept: "GR", trial: true });
  assert.equal(gr.name, "แผนผลิต-GR-ลองจัดแผน-2026-11-30.csv");
  assert.ok(gr.rows.slice(1).every((row) => row[3] === (LABELS.dept.GR ?? "GR")));
  assert.equal(G.reportCsv("load", env), null, "no capacity = no load report");
  assert.equal(G.reportCsv("history", env), null);
  const actual = G.reportCsv("actual", full);
  assert.equal(actual.rows[0].length, 16, "with baselines: three more columns");
  assert.equal(G.reportCsv("actual", env).rows[0].length, 13);
  const history = G.reportCsv("history", full);
  assert.deepEqual(history.rows[1].slice(1, 7), ["ก", LABELS.dept.GR ?? "GR", "PI-Q2", "J2", "SE-2", "แผนตั้งต้น ไม่กำหนด → 1 ธ.ค. 2569 08:00 – 1 ธ.ค. 2569 12:00"]);
  assert.ok(rules.toCsv(plan.rows).startsWith("﻿"), "UTF-8 BOM for Excel");
  const menu = G.exportMenuHtml(G.exportItems(env));
  assert.match(menu, /data-gantt-export aria-haspopup="menu" aria-expanded="false"/);
  assert.match(menu, /class="gantt-export-menu" data-popup role="menu" aria-label="ส่งออก" hidden/);
  assert.match(menu, /พิมพ์มุมมองนี้/);
});

test("gantt-data: baselines (null on an old database) and saveBaseline send ISO times, ask a reason only when one is typed, and map the codes", async () => {
  assert.equal(D.normalizePlan({}).baselines, null);
  assert.deepEqual(D.normalizePlan({ baselines: [{ jobId: "J1", plannedStart: "2026-12-01T01:00:00.000Z", plannedFinish: "2026-12-01T05:00:00.000Z", savedAt: "2026-11-30T00:00:00.000Z" }, { jobId: "J1", plannedStart: "2026-12-01T01:00:00.000Z", plannedFinish: "2026-12-01T05:00:00.000Z" }, { jobId: "J2", plannedStart: "2026-12-01T05:00:00.000Z", plannedFinish: "2026-12-01T01:00:00.000Z" }, { jobId: "", plannedStart: "x" }] }).baselines,
    [{ jobId: "J1", start: Date.parse("2026-12-01T01:00:00Z"), finish: Date.parse("2026-12-01T05:00:00Z"), savedAt: Date.parse("2026-11-30T00:00:00Z") }]);
  const calls = [];
  let answer = { data: { saved: 2, replaced: 0 }, error: null };
  const data = D.createGanttData({ rpc: async (name, args) => { calls.push([name, args]); return name === "app_gantt_baseline_save" ? answer : { data: {}, error: null }; } });
  const jobs = [{ jobId: "J1", plannedStart: Date.parse("2026-12-01T01:00:00Z"), plannedFinish: Date.parse("2026-12-01T05:00:00Z") }];
  assert.deepEqual(await data.saveBaseline({ jobs }), { ok: true, saved: 2, replaced: 0 });
  assert.deepEqual(calls[0], ["app_gantt_baseline_save", { p_jobs: [{ jobId: "J1", plannedStart: "2026-12-01T01:00:00.000Z", plannedFinish: "2026-12-01T05:00:00.000Z" }], p_reason: null }]);
  assert.equal(calls[1][0], "app_gantt_plan", "the plan is reloaded after a save");
  calls.length = 0;
  assert.equal((await data.saveBaseline({ jobs, reason: " ab " })).code, "GANTT_REASON_REQUIRED");
  assert.equal(calls.length, 0, "a short reason never reaches the database");
  assert.equal((await data.saveBaseline({ jobs: [] })).code, "GANTT_INVALID");
  assert.equal((await data.saveBaseline({ jobs: [{ jobId: "J1", plannedStart: 5, plannedFinish: 1 }] })).code, "GANTT_INVALID");
  await data.saveBaseline({ jobs, reason: " ลูกค้าเลื่อนรับ " });
  assert.equal(calls[0][1].p_reason, "ลูกค้าเลื่อนรับ");
  answer = { data: null, error: { message: "BOM_FORBIDDEN" } };
  assert.deepEqual(await data.saveBaseline({ jobs }), { ok: false, code: "BOM_FORBIDDEN", message: "บัญชีนี้ไม่มีสิทธิ์เก็บแผนตั้งต้น" });
  answer = { data: null, error: { message: "GANTT_REASON_REQUIRED" } };
  assert.match((await data.saveBaseline({ jobs })).message, /มีแผนตั้งต้นแล้ว เก็บทับต้องระบุเหตุผล/);
});

// ---------- เฟส 4 M3: การแจ้งเตือนแผนผลิต ----------
test("gantt-data: alerts are normalised; syncAlerts sends a changed set, skips the same set for 10 minutes, waits 15 seconds between sends and stops when the database refuses", async () => {
  assert.deepEqual(D.normalizeAlerts({ test: true, alerts: [{ at: "2026-12-01T01:30:00.000Z", kind: "late", title: " ใบ A ช้า ", body: "x" }, { kind: "weird", title: "อื่น" }, { title: " " }, null] }),
    { test: true, alerts: [{ at: Date.parse("2026-12-01T01:30:00Z"), kind: "late", title: "ใบ A ช้า", body: "x", url: null }, { at: null, kind: "event", title: "อื่น", body: "", url: null }] });
  assert.deepEqual(D.normalizeAlerts(null), { test: false, alerts: [] });
  let clock = NOW;
  const calls = [];
  let answer = { data: { notified: 1, resolved: 0, alerts: [{ at: "2026-12-01T01:30:00.000Z", kind: "late", title: "ใบ A ช้า", body: "" }] }, error: null };
  const data = D.createGanttData({ rpc: async (name, args) => { calls.push([name, args]); return answer; }, owner: () => "e1", now: () => clock });
  const state = { late: [{ order: "A", daysLate: 2, depts: ["GR"] }], shortage: null, overload: [] };
  assert.deepEqual(await data.syncAlerts(state), { ok: true, sent: true, changed: true }, "the list went from nothing to one alert");
  assert.deepEqual(calls[0], ["app_gantt_alerts_sync", { p_state: state }]);
  assert.equal(data.alerts().status, "ready");
  assert.equal(data.alerts().data.alerts[0].title, "ใบ A ช้า", "the caller's list comes back with the sync");
  clock += 60000;
  assert.deepEqual(await data.syncAlerts({ ...state }), { ok: true, sent: false }, "the same set is not sent again");
  assert.equal(calls.length, 1);
  clock += 1000;
  const changed = { ...state, late: [] };
  const early = await data.syncAlerts({ ...state, late: [{ order: "A", daysLate: 3 }] });
  assert.equal(early.sent, true, "60 seconds after the last send");
  clock += 1000;
  assert.deepEqual(await data.syncAlerts(changed), { ok: true, sent: false, deferred: true }, "within 15 seconds the newest set waits");
  assert.equal(calls.length, 2);
  data.reset(); // เปลี่ยนผู้ใช้ = ทิ้งชุดที่รอ (ตัวจับเวลาไม่ส่งของคนเดิม)
  clock += 20 * 60000;
  assert.equal((await data.syncAlerts(state)).sent, true, "the same set again after 10 minutes / a new owner");
  answer = { data: null, error: { message: "BOM_FORBIDDEN" } };
  clock += 20000;
  assert.deepEqual(await data.syncAlerts(changed), { ok: false, sent: false, code: "BOM_FORBIDDEN" });
  clock += 20 * 60000;
  const before = calls.length;
  assert.deepEqual(await data.syncAlerts(state), { ok: false, sent: false }, "a refused account stops sending");
  assert.equal(calls.length, before);
  // ฐานข้อมูลเก่า (ไม่มี RPC) = หยุดส่งเช่นกัน
  const old = D.createGanttData({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.app_gantt_alerts_sync" } }), owner: () => "e2", now: () => clock });
  assert.equal((await old.syncAlerts(state)).ok, false);
  clock += 20 * 60000;
  assert.deepEqual(await old.syncAlerts(changed), { ok: false, sent: false });
});

test("alerts panel: test mode only, escaped, labelled by kind with the plan's status colours; nothing on a real account or an empty list", () => {
  const data = { test: true, alerts: [
    { at: Date.parse("2026-12-01T01:30:00Z"), kind: "late", title: "ใบ <A> ช้า", body: "แผนก <GR>" },
    { at: null, kind: "queue", title: "ย้ายคิว", body: "ย้ายคิว" },
    { at: null, kind: "event", title: "อื่น", body: "" },
  ] };
  const html = G.alertsPanelHtml(data);
  assert.match(html, /^<details class="gantt-alerts is-compact" data-gantt-alerts><summary title="[^"]+" aria-label="แจ้งเตือน 3 รายการ · การแจ้งเตือนแผนผลิต \(โหมดทดสอบ\)"><svg class="ui-icon"[^>]*>[\s\S]*?<\/svg><span class="gantt-alerts-word">แจ้งเตือน<\/span> <span class="gantt-count">3<\/span><\/summary>/, "a short chip on the plan page; the accessible name starts with the visible words (WCAG 2.5.3) and keeps the full name");
  assert.ok(html.includes("ใบ &lt;A&gt; ช้า") && html.includes("แผนก &lt;GR&gt;") && !html.includes("<A>"), "titles and bodies are escaped");
  assert.match(html, /class="gantt-alert-kind is-late"><span class="gantt-dot" aria-hidden="true"><\/span>เลยกำหนด/);
  assert.match(html, /class="gantt-alert-kind is-progress"><span class="gantt-dot" aria-hidden="true"><\/span>ย้ายคิว<\/span><div class="gantt-alert-text"><strong>ย้ายคิว<\/strong><\/div>/, "a body equal to the title is shown once");
  assert.match(html, /is-todo"><span class="gantt-dot" aria-hidden="true"><\/span>แจ้งเตือน/, "an unknown kind gets the plain label");
  assert.equal((html.match(/<time /g) ?? []).length, 1);
  assert.equal(G.alertsPanelHtml({ test: false, alerts: data.alerts }), "", "real accounts read alerts in the bell");
  assert.equal(G.alertsPanelHtml({ test: true, alerts: [] }), "");
  assert.equal(G.alertsPanelHtml(null), "");
  for (const kind of D.ALERT_KINDS) assert.ok(G.ALERT_LABEL[kind], `${kind} has a label`);
});

test("alertSyncState: only a complete plan (server queues, capacity, RB rates, readable standards, plan in step) is sent", () => {
  const ready = { status: "ready", data: { queues: { GR: [] } }, rates: { rates: [], missing: [] } };
  const cap = { status: "ready", data: { groups: [], items: [], overtime: [] } };
  const base = { stages: [stage({ id: "g1", jobId: "g1", state: "todo" })], orders: [], lanes: [], now: NOW };
  const input = { now: NOW, holidays: [], orders: [], jobs: [] };
  const ok = G.alertSyncState({ result: base, input, planInfo: ready, capInfo: cap, now: NOW });
  assert.ok(ok && Array.isArray(ok.late) && ok.shortage === null, JSON.stringify(ok));
  assert.equal(G.alertSyncState({ result: base, input, planInfo: { ...ready, status: "loading" }, capInfo: cap, now: NOW }), null, "plan not loaded");
  assert.equal(G.alertSyncState({ result: base, input, planInfo: { ...ready, data: { queues: null } }, capInfo: cap, now: NOW }), null, "no server queues (old database)");
  assert.equal(G.alertSyncState({ result: base, input, planInfo: ready, capInfo: { status: "forbidden", data: null }, now: NOW }), null, "capacity unreadable");
  assert.equal(G.alertSyncState({ result: { ...base, planBehind: true }, input, planInfo: ready, capInfo: cap, now: NOW }), null, "the plan is behind the page");
  const rb = { ...base, stages: [...base.stages, stage({ id: "r1", jobId: "r1", dept: "RB" })] };
  assert.equal(G.alertSyncState({ result: rb, input, planInfo: { ...ready, rates: null }, capInfo: cap, now: NOW }), null, "open RB work without minutes per kg");
  const blind = { ...base, stages: [stage({ id: "g2", jobId: "g2", source: "fallback", reason: "no-access" })] };
  assert.equal(G.alertSyncState({ result: blind, input, planInfo: ready, capInfo: cap, now: NOW }), null, "standards this account cannot read");
  const withShort = G.alertSyncState({ result: base, input, planInfo: ready, capInfo: cap, shortages: { g1: [{ kind: "part", code: "P1" }] }, shortageKinds: ["part"], now: NOW });
  assert.deepEqual(withShort.shortage.items.map((item) => [item.job, item.source, item.codes]), [["g1", "part", 1]]);
});

test("gantt-data: a repaint after a deferred sync does not start an endless sync → repaint loop (start times that follow the clock are not a change)", async () => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const timers = [];
  let clock = NOW;
  globalThis.setTimeout = (fn, ms) => { const timer = { fn, at: clock + ms, unref() {} }; timers.push(timer); return timer; };
  globalThis.clearTimeout = (timer) => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); };
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  try {
    let calls = 0;
    let renders = 0;
    const data = D.createGanttData({ rpc: async () => { calls += 1; return { data: { notified: 0, resolved: 0, alerts: [] }, error: null }; }, owner: () => "u1", now: () => clock });
    // หน้าวาด: งานที่เริ่มได้ทันทีมีเวลาเริ่มตามแผน = ตอนนี้ (เปลี่ยนทุกครั้งที่วาด) · listener = วาดใหม่
    const render = () => {
      renders += 1;
      const state = { late: [], shortage: { sources: ["part"], items: [{ job: "J1", source: "part", plannedStart: new Date(clock).toISOString(), codes: 1 }] }, overload: [] };
      data.syncAlerts(state, { listener: render });
    };
    render();
    await tick();
    clock += 300;
    render(); // วาดใหม่หลังโหลดแผน / กำลังการผลิต / วันหยุด
    for (let round = 0; round < 20 && timers.length; round += 1) {
      const timer = timers.shift();
      clock = Math.max(clock, timer.at);
      timer.fn();
      await tick();
      await tick();
    }
    assert.equal(calls, 1, "one send for one set of alerts");
    assert.equal(renders, 2, "no repaint caused by the sync itself");
    assert.equal(timers.length, 0, "nothing left scheduled");
    // ชุดที่เปลี่ยนจริง (งานที่สองขาด) ระหว่างช่วงรอ = ส่งเมื่อครบเวลา · รายการไม่เปลี่ยน = ไม่วาดใหม่ · รายการเปลี่ยน = วาดใหม่ครั้งเดียว
    clock += 1000;
    const more = { late: [], shortage: { sources: ["part"], items: [{ job: "J1", source: "part", plannedStart: new Date(clock).toISOString(), codes: 1 }, { job: "J2", source: "part", plannedStart: new Date(clock).toISOString(), codes: 2 }] }, overload: [] };
    assert.equal((await data.syncAlerts(more, { listener: render })).deferred, true);
    const timer = timers.shift();
    clock = Math.max(clock, timer.at);
    timer.fn();
    await tick();
    await tick();
    assert.equal(calls, 2, "the changed set is sent when the wait is over");
    assert.equal(renders, 2, "the caller's list did not change, so no repaint");
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});

test("alertsKey: only keys and stepwise values count as a change; start times and load percentages that drift with the clock do not", () => {
  const base = { late: [{ order: "A", daysLate: 2, depts: ["GR"] }], shortage: { sources: ["part"], items: [{ job: "J1", source: "part", plannedStart: "2026-12-01T01:00:00.000Z", codes: 2 }] }, overload: [{ group: "g1", week: "2026-11-30", pct: 130.4, weeks: 1 }] };
  const key = D.alertsKey(base);
  assert.equal(D.alertsKey({ ...base, shortage: { ...base.shortage, items: [{ ...base.shortage.items[0], plannedStart: "2026-12-01T01:05:00.000Z" }] } }), key);
  assert.equal(D.alertsKey({ ...base, overload: [{ ...base.overload[0], pct: 131.2 }] }), key);
  assert.notEqual(D.alertsKey({ ...base, late: [{ order: "A", daysLate: 3, depts: ["GR"] }] }), key);
  assert.notEqual(D.alertsKey({ ...base, shortage: { ...base.shortage, items: [{ ...base.shortage.items[0], codes: 3 }] } }), key);
  assert.notEqual(D.alertsKey({ ...base, overload: [] }), key);
  assert.notEqual(D.alertsKey({ ...base, shortage: null }), key, "not computed is not the same as empty");
});

test("alertSyncState: nothing is sent before the company holidays have loaded", () => {
  const ready = { status: "ready", data: { queues: { GR: [] } }, rates: { rates: [], missing: [] } };
  const cap = { status: "ready", data: { groups: [], items: [], overtime: [] } };
  const result = { stages: [stage({ id: "g1", jobId: "g1", state: "todo" })], orders: [], lanes: [], now: NOW };
  const input = { now: NOW, holidays: [], orders: [], jobs: [] };
  assert.equal(G.alertSyncState({ result, input, planInfo: ready, capInfo: cap, holidaysReady: false, now: NOW }), null);
  assert.ok(G.alertSyncState({ result, input, planInfo: ready, capInfo: cap, holidaysReady: true, now: NOW }));
  const W = require("../../modules/working-time.js");
  const loader = W.createHolidayLoader();
  assert.equal(loader.loaded(), false);
  return loader.load({ from: () => ({ select: async () => ({ data: [], error: null }) }) }).then(() => assert.equal(loader.loaded(), true, "an empty holiday table still counts as loaded"));
});

test("gantt-data: A → B → A within the wait sends nothing stale (the waiting B is dropped when A is already sent)", async () => {
  const realSet = globalThis.setTimeout;
  const timers = [];
  let clock = NOW;
  globalThis.setTimeout = (fn, ms) => { const timer = { fn, at: clock + ms, unref() {} }; timers.push(timer); return timer; };
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  try {
    const sent = [];
    const data = D.createGanttData({ rpc: async (name, args) => { sent.push(args.p_state.late.length); return { data: { notified: 0, resolved: 0, alerts: [] }, error: null }; }, owner: () => "u1", now: () => clock });
    const A = { late: [], shortage: null, overload: [] };
    const B = { late: [{ order: "X", daysLate: 2, depts: ["GR"] }], shortage: null, overload: [] };
    await data.syncAlerts(A);
    clock += 3000;
    assert.equal((await data.syncAlerts(B)).deferred, true);
    clock += 3000;
    assert.deepEqual(await data.syncAlerts(A), { ok: true, sent: false });
    const timer = timers.shift();
    clock = Math.max(clock, timer.at);
    timer.fn();
    await tick();
    await tick();
    assert.deepEqual(sent, [0], "only A was sent; the stale B never reached the database");
  } finally {
    globalThis.setTimeout = realSet;
  }
});

test("pilot harness: the page's sb can read tables, so company holidays load and the plan page sends its alert state", () => {
  const source = fs.readFileSync(new URL("../pilot-harness.mjs", import.meta.url), "utf8");
  assert.match(source, /const sb = \{ rpc: \(name, args\) => window\.supabase\.createClient\(\)\.rpc\(name, args\), from: \(table\) => window\.supabase\.createClient\(\)\.from\(table\) \};/);
});

// ---------- เฟส 4 M3.1: แจ้งเตือนของแผนผลิตบนหน้าฝ่ายขาย ----------
test("gantt-data (M3.1): an alert keeps its link when it is a short string, otherwise null (old database)", () => {
  const out = D.normalizeAlerts({ test: true, alerts: [
    { at: null, kind: "late", title: "a", url: "/sa/order/PI 1" },
    { at: null, kind: "late", title: "b", url: 42 },
    { at: null, kind: "late", title: "c", url: "" },
    { at: null, kind: "late", title: "d", url: `/sa/order/${"x".repeat(300)}` },
    { at: null, kind: "late", title: "e" },
  ] });
  assert.deepEqual(out.alerts.map((alert) => alert.url), ["/sa/order/PI 1", null, null, null, null]);
});

test("SA alerts (M3.1): the order of an SA link, the newest alert per order, only SA links, nothing outside test mode", () => {
  assert.equal(G.alertOrderOf("/sa/order/PI-1"), "PI-1");
  assert.equal(G.alertOrderOf("/sa/order/A/B 1"), "A/B 1", "the rest of the path is the order number as stored");
  assert.equal(G.alertOrderOf("/sa/order/"), null);
  assert.equal(G.alertOrderOf("/sa/orders"), null);
  assert.equal(G.alertOrderOf("/pp/gantt"), null);
  assert.equal(G.alertOrderOf(null), null);
  const t = (iso) => Date.parse(iso);
  const data = { test: true, alerts: [
    { at: t("2026-12-03T02:10:00Z"), kind: "on_time", title: "ทัน PI-1", body: "", url: "/sa/order/PI-1" },
    { at: t("2026-12-03T03:00:00Z"), kind: "late", title: "ช้า PI-1", body: "", url: "/sa/order/PI-1" },
    { at: t("2026-12-03T01:30:00Z"), kind: "summary", title: "สรุป", body: "", url: "/sa/orders" },
    { at: t("2026-12-03T04:00:00Z"), kind: "queue", title: "ย้ายคิว", body: "", url: "/pp/gantt" },
    { at: t("2026-12-03T04:00:00Z"), kind: "late", title: "ก่อน migration", body: "", url: null },
    { at: null, kind: "late", title: "ไม่มีเวลา", body: "", url: "/sa/order/PI-2" },
  ] };
  const out = G.orderAlertsOf(data);
  assert.equal(out.test, true);
  assert.deepEqual(out.alerts.map((alert) => alert.title), ["ทัน PI-1", "ช้า PI-1", "สรุป", "ไม่มีเวลา"], "only alerts that link to the SA pages");
  assert.deepEqual([...out.byOrder.keys()].sort(), ["PI-1", "PI-2"]);
  assert.equal(out.byOrder.get("PI-1").title, "ช้า PI-1", "the newest alert of the order wins, whatever the list order");
  assert.equal(out.byOrder.get("PI-2").title, "ไม่มีเวลา");
  const real = G.orderAlertsOf({ test: false, alerts: data.alerts });
  assert.deepEqual([real.alerts.length, real.byOrder.size], [0, 0], "real accounts read alerts in the bell");
  assert.deepEqual([G.orderAlertsOf(null).alerts.length, G.orderAlertsOf(null).byOrder.size], [0, 0]);
  assert.deepEqual([G.orderAlerts().alerts.length, G.orderAlerts().byOrder.size], [0, 0], "no data module = no alerts");
  const saved = globalThis.MNP_GANTT_DATA;
  globalThis.MNP_GANTT_DATA = { alerts: () => ({ status: "ready", data }), needsAlerts: () => false, loadAlerts: async () => ({}) };
  try {
    assert.equal(G.orderAlerts().byOrder.get("PI-1").title, "ช้า PI-1", "the SA pages read the same loader as the plan page");
  } finally { if (saved === undefined) delete globalThis.MNP_GANTT_DATA; else globalThis.MNP_GANTT_DATA = saved; }
});

test("SA alerts (M3.1): the chip shows only when the alert was sent; kind and title go to the tooltip and screen readers, escaped", () => {
  const chip = G.alertChipHtml({ at: Date.parse("2026-12-03T02:10:00Z"), kind: "late", title: "ใบสั่งผลิต <PI> จะเสร็จช้ากว่ากำหนดส่งคลัง", body: "ช้า 3 วัน", url: "/sa/order/PI" });
  assert.equal(chip, '<span class="gantt-alert-kind is-late" title="เลยกำหนด: ใบสั่งผลิต &lt;PI&gt; จะเสร็จช้ากว่ากำหนดส่งคลัง"><span class="gantt-dot" aria-hidden="true"></span>แจ้งช้า <time datetime="2026-12-03T02:10:00.000Z">3 ธ.ค. 09:10</time><span class="sr-only"> · เลยกำหนด: ใบสั่งผลิต &lt;PI&gt; จะเสร็จช้ากว่ากำหนดส่งคลัง</span></span>');
  assert.doesNotMatch(chip, /3 วัน/, "the days late stay with the estimate, not repeated in the chip");
  assert.match(G.alertChipHtml({ at: null, kind: "on_time", title: "ทัน" }), /^<span class="gantt-alert-kind is-done" title="ทันกำหนด: ทัน"><span class="gantt-dot" aria-hidden="true"><\/span>แจ้งทัน<span class="sr-only">/);
  assert.equal(G.alertChipHtml(null), "");
  assert.equal(G.alertChipHtml({ kind: "late", title: "" }), "");
});

test("SA alerts (M3.1): the shared box takes its own hook and open state and links each title through hrefOf; the plan page box is unchanged", () => {
  const alerts = [
    { at: null, kind: "late", title: "ใบ <A>", body: "", url: "/sa/order/A" },
    { at: null, kind: "summary", title: "สรุป", body: "", url: "/sa/orders" },
    { at: null, kind: "queue", title: "อื่น", body: "", url: null },
  ];
  const html = G.alertsBoxHtml(alerts, { open: true, hook: "data-sa-alerts", hrefOf: (alert) => (alert.url === "/sa/order/A" ? "#/sa?order=A&x=1" : alert.url === "/sa/orders" ? "#/sa?tab=orders" : null) });
  assert.match(html, /^<details class="gantt-alerts" data-sa-alerts open><summary title="[^"]+">การแจ้งเตือนแผนผลิต \(โหมดทดสอบ\) <span class="gantt-count">3<\/span><\/summary>/);
  assert.ok(html.includes('<strong><a href="#/sa?order=A&amp;x=1">ใบ &lt;A&gt;</a></strong>'), "the link and the title are escaped");
  assert.ok(html.includes('<strong><a href="#/sa?tab=orders">สรุป</a></strong>'));
  assert.ok(html.includes("<strong>อื่น</strong>"), "no link = plain title");
  assert.doesNotMatch(G.alertsPanelHtml({ test: true, alerts }), /<a href=/, "the plan page box has no links");
  assert.match(G.alertsPanelHtml({ test: true, alerts }), /^<details class="gantt-alerts is-compact" data-gantt-alerts>/);
});

// ---------- งานค้างของแผนผลิต (20270220010000): ค่าตั้งต้น · วันพักยาง · เวลาจริง · ฝ่ายขาย · ป้ายแผนก ----------
// ตัวโหลดจำลองของงานค้าง (ready) · ส่วนที่ไม่ใส่ = unavailable (ฐานข้อมูลก่อน migration)
function withLeftovers(parts, run, base = {}) {
  const saved = globalThis.MNP_GANTT_DATA;
  const state = (value) => () => ({ status: value ? "ready" : "unavailable", data: value ?? null });
  globalThis.MNP_GANTT_DATA = {
    ...D, ...base, settings: state(parts.settings), actuals: state(parts.actuals), forecastInputs: state(parts.forecast),
    needsSettings: () => false, needsActuals: () => false, needsForecastInputs: () => false,
  };
  try { return run(); } finally { if (saved === undefined) delete globalThis.MNP_GANTT_DATA; else globalThis.MNP_GANTT_DATA = saved; }
}
const settingsData = (over = {}) => D.normalizeSettings({ restDays: { "RB-Q": 3 }, history: [], rights: { settings: false, restDays: false }, ...over });

test("labels (owner D): QA releases the rubber, SR receives and measures the long rods", () => {
  assert.equal(rules.DEPT_LABEL.QA, "QA · ปล่อยยาง");
  assert.equal(rules.DEPT_LABEL.SR, "SR · รับและวัดยางเส้นยาว");
});

test("gantt data: settings, actuals and forecast inputs are checked field by field; forecast inputs keep only what the engine needs", () => {
  const plain = D.normalizeSettings(null);
  assert.deepEqual([plain.fixedDays, plain.fallbackDays, plain.restDays, plain.defaultRestDays, plain.history, plain.rights],
    [{ ST: 1, SR: 1, QA: 1, WH: 1 }, { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 }, {}, 4, [], { settings: false, restDays: false }], "missing row = defaults");
  const set = D.normalizeSettings({
    fixedDays: { ST: 2, SR: 0.5, QA: "x", WH: 31 }, fallbackDays: { RB: 5 }, restDays: { A: 6, B: 1.5, "": 2 }, defaultRestDays: 4, rights: { settings: true, restDays: "yes" },
    history: [{ at: "2026-12-09T03:00:00Z", actorName: "PP", kind: "settings", itemCode: null, oldValue: { fixedDays: { SR: 1 } }, newValue: { fixedDays: { SR: 0.5 } }, reason: "ปรับตามจริง" }, { kind: "other" }],
  });
  assert.deepEqual(set.fixedDays, { ST: 2, SR: 0.5, QA: 1, WH: 1 });
  assert.deepEqual(set.fallbackDays, { RB: 5, GR: 2, PT: 2, BG: 2, PK: 2 });
  assert.deepEqual(set.restDays, { A: 6 });
  assert.deepEqual(set.rights, { settings: true, restDays: false }, "only true counts");
  assert.equal(set.history.length, 1);
  assert.deepEqual(set.history[0].newValue, { fixedDays: { SR: 0.5 }, fallbackDays: {} });
  assert.equal(G.settingsChangeText(set.history[0]), "SR 1 → 0.5 วัน");
  assert.equal(D.normalizeSettings({ history: [{ kind: "rest_days", itemCode: "A", oldValue: null, newValue: 6, reason: "r" }] }).history[0].newValue, 6);
  const actuals = D.normalizeActuals({
    rbLotStarts: { J1: "2026-12-01T01:00:00Z", J2: "bad" },
    rod: { J1: { srFirstAt: "2026-12-02T01:00:00Z", srLastAt: "2026-12-02T02:00:00Z", srPending: true, qaReleaseAt: null, qaBlocked: "yes", qcResult: "pass", status: "stored", lots: 3 }, J2: "x", "": {} },
    rodLots: [{ jobId: "J1", receivedAt: "2026-12-02T01:00:00Z", qcResult: "pass" }],
  });
  assert.deepEqual(actuals.rbLotStarts, { J1: Date.parse("2026-12-01T01:00:00Z") });
  assert.deepEqual(actuals.rod, { J1: { srFirstAt: Date.parse("2026-12-02T01:00:00Z"), srLastAt: Date.parse("2026-12-02T02:00:00Z"), srPending: true, qaReleaseAt: null, qaBlocked: false } },
    "only the five aggregate fields per job · only true counts");
  assert.deepEqual(Object.keys(actuals), ["rbLotStarts", "rod"], "per-lot rows are never kept");
  const forecast = D.normalizeForecastInputs({
    orders: [{ id: "O1", status: "released", whDue: 1797724800000, orderedAt: 1797000000000, completedAt: null, customer: "ลูกค้า", price: 9 }],
    jobs: [{ id: "J1", orderId: "O1", dept: "RB", itemCode: "RB-Q", qtyPlanned: "100", qtyDone: 0, qtyReject: 0, status: "queued", linked: true, reports: [{ at: Date.parse("2026-12-01T01:00:00Z"), kind: null, by: "ชื่อคน" }], rbMinutes: 480, compound: "SECRET", kg: 5 }],
    grConfig: [{ dept: "GR", steps: [{ code: "GR-04" }], targets: [{ itemCode: "SE", stepCode: "GR-04", perHour: 30, people: 3 }, { itemCode: "SE", stepCode: "GR-05", perHour: 0 }] }],
    grPlans: [], grRecords: [], grHandovers: [],
  });
  assert.deepEqual(Object.keys(forecast.orders[0]).sort(), ["completedAt", "customer", "id", "orderedAt", "status", "whDue"]);
  assert.deepEqual([forecast.orders[0].whDue, forecast.orders[0].orderedAt], [1797724800000, 1797000000000], "times arrive in ms like app_bom_master");
  assert.deepEqual([forecast.jobs[0].externalRef, D.normalizeForecastInputs({ jobs: [{ id: "J" }] }).jobs[0].externalRef], [{ woId: null }, null], "linked = a WO exists (status unknown)");
  assert.equal(Object.hasOwn(forecast.jobs[0], "compound") || Object.hasOwn(forecast.jobs[0], "kg"), false);
  assert.deepEqual([forecast.jobs[0].qtyPlanned, forecast.jobs[0].rbMinutes, forecast.jobs[0].reports], [100, 480, [{ at: Date.parse("2026-12-01T01:00:00Z"), kind: null }]]);
  assert.equal(forecast.grConfig[0].targets.length, 1);
  assert.equal(D.normalizeForecastInputs({ jobs: [{ id: "J", rbMinutes: null }] }).jobs[0].rbMinutes, null);
  assert.deepEqual(D.settingsPayload({ ST: 1, SR: 1, QA: 1, WH: 1 }, { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2.5 }), { fixedDays: { ST: 1, SR: 1, QA: 1, WH: 1 }, fallbackDays: { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2.5 } });
  assert.equal(D.settingsPayload({ ST: 1, SR: 1, QA: 1 }, { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 }), null, "every key is required");
  assert.equal(D.settingsPayload({ ST: 1, SR: 1, QA: 1, WH: 0.3 }, { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 }), null, "half days only");
  assert.equal(D.settingsPayload({ ST: 1, SR: 1, QA: 1, WH: 1, XX: 1 }, { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 }), null, "no extra keys");
});

test("gantt data: saving settings and rest days sends the contract arguments, needs a reason and takes the returned state; a missing RPC is unavailable", async () => {
  const calls = [];
  const answer = { fixedDays: { ST: 1, SR: 0.5, QA: 1, WH: 1 }, fallbackDays: { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 }, restDays: { "RB-Q": 3 }, defaultRestDays: 4, history: [], rights: { settings: true, restDays: true } };
  const data = D.createGanttData({ rpc: async (name, args) => { calls.push([name, args]); return { data: answer, error: null }; }, owner: () => "e1" });
  const fixed = { ST: 1, SR: 0.5, QA: 1, WH: 1 };
  const fallback = { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 };
  assert.deepEqual(await data.saveSettings({ fixedDays: fixed, fallbackDays: fallback, reason: " " }), { ok: false, code: "GANTT_REASON_REQUIRED", message: D.errorText("GANTT_REASON_REQUIRED") });
  assert.equal((await data.saveSettings({ fixedDays: { ...fixed, SR: 0.3 }, fallbackDays: fallback, reason: "ปรับตามจริง" })).code, "GANTT_INVALID");
  assert.equal(calls.length, 0, "nothing is sent before the checks pass");
  assert.deepEqual(await data.saveSettings({ fixedDays: fixed, fallbackDays: fallback, reason: "  ปรับตามจริง " }), { ok: true });
  assert.deepEqual(calls.at(-1), ["app_gantt_settings_save", { p_fixed_days: fixed, p_fallback_days: fallback, p_reason: "ปรับตามจริง" }]);
  assert.equal(data.settings().status, "ready");
  assert.equal(data.settings().data.fixedDays.SR, 0.5);
  assert.deepEqual(await data.saveRestDays({ itemCode: "RB-Q", restDays: 3, reason: "ยางแข็ง" }), { ok: true });
  assert.deepEqual(calls.at(-1), ["app_gantt_rest_days_save", { p_item_code: "RB-Q", p_rest_days: 3, p_reason: "ยางแข็ง" }]);
  await data.saveRestDays({ itemCode: "RB-Q", restDays: null, reason: "กลับค่าเดิม" });
  assert.deepEqual(calls.at(-1)[1], { p_item_code: "RB-Q", p_rest_days: null, p_reason: "กลับค่าเดิม" }, "null = back to the default");
  assert.equal((await data.saveRestDays({ itemCode: "RB-Q", restDays: 1.5, reason: "ยางแข็ง" })).code, "GANTT_INVALID");
  const denied = D.createGanttData({ rpc: async () => ({ data: null, error: { message: "BOM_FORBIDDEN" } }) });
  assert.deepEqual(await denied.saveRestDays({ itemCode: "RB-Q", restDays: 2, reason: "ยางแข็ง" }), { ok: false, code: "BOM_FORBIDDEN", message: D.SETTINGS_MESSAGES.BOM_FORBIDDEN });
  const old = D.createGanttData({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.app_gantt_settings" } }) });
  for (const [load, get] of [["loadSettings", "settings"], ["loadActuals", "actuals"], ["loadForecastInputs", "forecastInputs"]]) {
    await old[load]();
    assert.equal(old[get]().status, "unavailable", get);
  }
});

test("popup: QA shows the order's rest days and where the actual times came from; RB names the RubberFlow lot; rest-day buttons only for rights.restDays", () => {
  const order = { id: "PI-R", customer: "ลูกค้า อาร์", whDue: NOW + 20 * DAY, orderedAt: NOW - 9 * DAY, status: "in_progress" };
  const rb = { id: "J-RB", orderId: "PI-R", dept: "RB", itemCode: "RB-Q", name: "", kind: "RB", uom: "rod", qtyPlanned: 100, qtyDone: 100, qtyReject: 0, status: "done", doneAt: NOW - 6 * DAY, createdAt: NOW - 9 * DAY, reports: [{ at: NOW - 7 * DAY, good: 100 }], rbMinutes: 480 };
  // ผลรวมของ app_gantt_actuals: รับเมื่อ 6 วันก่อน · พัก 3 วัน → ปล่อยเมื่อ 3 วันก่อน
  const rod = { "J-RB": { srFirstAt: NOW - 6 * DAY, srLastAt: NOW - 6 * DAY, srPending: false, qaReleaseAt: NOW - 3 * DAY, qaBlocked: false } };
  const settings = settingsData();
  const result = P.buildSchedule({ ...G.engineInput({ data: { orders: [order], jobs: [rb] }, rules, now: NOW, holidays: new Set(), settings, actuals: { rbLotStarts: { "J-RB": NOW - 8 * DAY }, rod } }) });
  const m = G.buildModel({ result, items: [], labels: LABELS, filters: filters("gv=order&st=late,risk,progress,todo,done") });
  const rows = m.groups.flatMap((group) => group.rows);
  const lines = (dept) => Object.fromEntries(G.popupModel(rows.find((row) => row.dept === dept), m, LABELS, rules.UOMS, result.settings.fallbackDays).lines);
  assert.equal(lines("QA")["พักยาง"], "3 วัน");
  assert.equal(lines("QA")["เวลาจริงจาก"], "การปล่อยล็อตหลังพักยาง / QA ตัดสิน");
  assert.equal(lines("SR")["เวลาจริงจาก"], "การรับยางเส้นยาวเข้าคลัง (SR)");
  assert.equal(lines("RB")["เวลาจริงจาก"], "ล็อตแรกใน RubberFlow");
  assert.equal(lines("WH")["เวลาจริงจาก"], undefined, "no line when no record was used");
  const qa = rows.find((row) => row.dept === "QA");
  assert.equal(G.restActionsHtml(qa, m, settings), "", "no right = no button");
  const editor = settingsData({ rights: { settings: false, restDays: true } });
  assert.equal(G.restActionsHtml(qa, m, editor), '<div class="gantt-edit" role="group" aria-label="วันพักยางของเส้นยางในใบนี้"><button type="button" class="btn rf-btn secondary" data-gantt-rest="RB-Q" aria-haspopup="dialog">แก้วันพักยาง RB-Q</button></div>');
  assert.equal(G.restActionsHtml(rows.find((row) => row.dept === "SR"), m, editor), "", "only the QA row");
  // เครื่องคำนวณเก่า (ไม่มี restDays) = นับจากช่วงพัก
  assert.equal(G.restDaysOf({ restStart: 0, restEnd: 4 * DAY }), 4);
});

test("settings dialog: nine numbers labelled with the department, a required reason and the readable history; the toolbar button only for rights.settings", () => {
  const settings = settingsData({ rights: { settings: true, restDays: false }, history: [{ at: "2026-12-09T03:00:00Z", actorName: "ฝ่าย <PP>", kind: "settings", oldValue: { fallbackDays: { GR: 2 } }, newValue: { fallbackDays: { GR: 3 } }, reason: "<b>เป้าใหม่</b>" }] });
  const html = G.settingsDialogHtml(settings, LABELS);
  assert.equal((html.match(/data-gantt-set="/g) ?? []).length, 9);
  assert.ok(html.includes(`<span>${LABELS.dept.QA}</span>`) && html.includes("QA · ปล่อยยาง"));
  assert.ok(html.includes("เหตุผล (จำเป็น)"));
  assert.ok(html.includes("GR (สำรอง) 2 → 3 วัน"));
  assert.ok(html.includes("&lt;b&gt;เป้าใหม่&lt;/b&gt;") && html.includes("ฝ่าย &lt;PP&gt;"), "history is escaped");
  const data = queueData();
  const render = (rights) => withPlan(planData([], { pp: true, depts: ALL_DEPTS }), () => withLeftovers({ settings: settingsData({ rights }) }, () => G.render({ ...ctxOf("", data), user: USERS.pp, helpers }, {}).html, globalThis.MNP_GANTT_DATA));
  assert.ok(render({ settings: true, restDays: false }).includes("data-gantt-settings-open"));
  assert.ok(!render({ settings: false, restDays: true }).includes("data-gantt-settings-open"));
  assert.ok(!withPlan(planData([], { pp: true, depts: ALL_DEPTS }), () => G.render({ ...ctxOf("", data), user: USERS.pp, helpers }, {}).html).includes("data-gantt-settings-open"), "no RPC = no button");
});

test("order forecast (SA without BOM read): built from app_gantt_forecast_inputs + actuals + settings; RB time from rbMinutes; others keep the page data", () => {
  const forecast = D.normalizeForecastInputs({
    orders: [{ id: "PI-S1", status: "released", whDue: NOW + 10 * DAY, orderedAt: NOW - 2 * DAY, completedAt: null, customer: "ลูกค้า เอส" }],
    jobs: [
      { id: "S-RB", orderId: "PI-S1", dept: "RB", itemCode: "RB-Q", qtyPlanned: 100, qtyDone: 0, qtyReject: 0, status: "queued", createdAt: NOW - DAY, reports: [], rbMinutes: 480 },
      { id: "S-GR", orderId: "PI-S1", dept: "GR", itemCode: "SE-Q", qtyPlanned: 60, qtyDone: 0, qtyReject: 0, status: "queued", createdAt: NOW - DAY, reports: [], rbMinutes: null },
    ],
    grConfig: [{ dept: "GR", steps: [{ code: "GR-04", name: "ตัด", seq: 1 }], targets: [{ itemCode: "SE-Q", stepCode: "GR-04", perHour: 30 }] }],
    grPlans: [], grRecords: [], grHandovers: [],
  });
  const settings = settingsData({ restDays: { "RB-Q": 2 } });
  const actuals = { rbLotStarts: {}, rod: {} };
  const sales = { id: "u-sa", role: "sa", dept: "SA", roleCode: "staff", name: "ฝ่ายขาย" };
  const expected = P.buildSchedule(G.engineInput({ data: forecast, rules, now: NOW, holidays: new Set(), settings, actuals }));
  assert.equal(expected.stages.find((stage) => stage.id === "S-RB").hours, 8, "480 minutes");
  assert.equal(expected.stages.find((stage) => stage.id === "S-GR").hours, 2, "60 / 30 per hour");
  assert.equal(expected.stages.find((stage) => stage.id === "QA:PI-S1").restDays, 2);
  const got = withLeftovers({ settings, actuals, forecast }, () => G.orderForecast({ ...ctxOf("", {}), user: sales, helpers }));
  assert.deepEqual(got.get("PI-S1"), { finish: expected.orders[0].finish, late: expected.orders[0].late, daysLate: expected.orders[0].daysLate });
  // ผู้วางแผน (ไม่ใช่ฝ่ายขายล้วน) ใช้ข้อมูลของหน้า · ฝ่ายขายที่ RPC ยังไม่มี = ข้อมูลของหน้าเหมือนเดิม
  assert.equal(withLeftovers({ settings, actuals, forecast }, () => G.orderForecast({ ...ctxOf("", { orders: [], jobs: [] }), user: USERS.pp, helpers })).size, 0);
  const page = { orders: [] };
  assert.equal(withLeftovers({}, () => G.forecastSource({ ...ctxOf("", page), user: sales, helpers }, "")), page);
});

// ---------- ภาพรวม (กติกาเจ้าของ 2026-12-10): มุมมองแรก · แถบละแผนก · แท่งละใบ · ช่องซ้อนไม่ทับกัน · ป้ายลูกค้า ----------
const overviewModel = (query = "", options = {}) => G.buildModel({ result: fixture(), items: ITEMS, labels: LABELS, filters: rawFilters(query, options) });
const OV_LAYOUT = () => ({ range: G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW), dayPx: 36, zoom: "day", holidays: new Set(), now: NOW });

test("overview is the first view and the default: no gv or an unknown gv opens it (raw.gv stays empty), gv=dept opens ตามแผนก, the other views are unchanged", () => {
  assert.equal(G.VIEWS[0].id, "overview");
  assert.equal(G.VIEWS[0].label, "ภาพรวม");
  assert.equal(G.DEFAULT_VIEW, "overview");
  assert.deepEqual([...G.TIMELINE_VIEWS], ["overview", "dept", "order"]);
  for (const query of ["", "gv=overview", "gv=nothing", "gv="]) {
    const set = rawFilters(query);
    assert.equal(set.view, "overview", `"${query}" opens the overview`);
    assert.equal(set.raw.gv, null, "the default view never goes into the URL");
  }
  for (const view of ["dept", "order", "history", "capacity"]) {
    const set = rawFilters(`gv=${view}`);
    assert.equal(set.view, view);
    assert.equal(set.raw.gv, view);
  }
  const { html } = G.render(rawCtx("", fixtureData(3)), { dept: null });
  assert.match(html, /^<section class="gantt is-overview" data-gantt-ui /);
  assert.ok(html.includes('aria-pressed="true" data-gantt-go="#/pp?p=gantt">ภาพรวม</button>'), "ภาพรวม is pressed and links without gv");
  assert.ok(html.includes('aria-pressed="false" data-gantt-go="#/pp?p=gantt&amp;gv=dept">ตามแผนก</button>'), "ตามแผนก now needs gv=dept");
  const dept = G.render(rawCtx("gv=dept", fixtureData(3)), { dept: null }).html;
  assert.ok(dept.includes('aria-pressed="false" data-gantt-go="#/pp?p=gantt">ภาพรวม</button>'), "back to the overview drops gv");
  assert.match(dept, /data-gantt-group="dept:GR"/);
  assert.doesNotMatch(dept, /data-gantt-band/);
});

test("overview model: one band per department in flow order, one bar per order (its jobs merged: earliest start, latest finish, worst state, progress by quantity), sorted by start; counts per bar; done hidden by default", () => {
  assert.deepEqual(overviewModel().groups.map((group) => group.id), ["band:RB", "band:GR", "band:PT", "band:BG"], "ST SR QA WH start hidden");
  const m = overviewModel("gx=1");
  assert.deepEqual(m.groups.map((group) => group.id), ["band:RB", "band:QA", "band:GR", "band:PT", "band:BG", "band:WH"], "gx=1 shows every department");
  assert.ok(m.groups.every((group) => group.kind === "band" && group.label === LABELS.dept[group.dept]), "the department name once per band");
  const gr = m.groups.find((group) => group.dept === "GR");
  assert.deepEqual(ids(gr), ["PI-A|GR", "PI-B|GR"], "one bar per order, by start");
  const a = gr.rows[0];
  assert.equal(a.kind, "agg");
  assert.equal(a.count, 2, "both GR jobs of PI-A are in the one bar");
  assert.equal(a.start, NOW, "earliest planned start");
  assert.equal(a.finish, NOW + 4 * DAY, "latest planned finish");
  assert.equal(a.state, "late", "worst state of the jobs (late beats progress)");
  assert.equal(a.progress, 0.2, "progress weighted by planned quantity: (0 × 100 + 0.4 × 100) / 200");
  assert.deepEqual(ids(m.groups.find((group) => group.dept === "PT")), ["PI-B|PT"], "PI-A's finished PT bar is hidden by default");
  assert.deepEqual(m.counts, { late: 1, risk: 1, progress: 1, todo: 4, done: 1 }, "late counts orders (PI-A is late in GR and in WH: one order); the others count bars");
  assert.deepEqual(ids(overviewModel("st=late,risk,progress,todo,done").groups.find((group) => group.dept === "PT")), ["PI-A|PT", "PI-B|PT"]);
  // ตัวกรองเดิมใช้ได้: แผนก · ค้นหา · ชิปสถานะ
  assert.deepEqual(overviewModel("gd=BG").groups.map((group) => group.id), ["band:BG"]);
  assert.deepEqual(overviewModel("", { dept: "GR" }).groups.map((group) => group.id), ["band:GR"], "a department module opens on its own band");
  assert.ok(overviewModel("q=pi-b").groups.every((group) => group.rows.every((row) => row.orderId === "PI-B")));
  const lateOnly = overviewModel("st=late&gx=1");
  assert.ok(lateOnly.groups.length > 2 && lateOnly.groups.every((group) => group.rows.every((row) => row.orderId === "PI-A" && row.orderLate && row.state !== "done")), "the late chip keeps every unfinished bar of the late order");
  assert.equal(overviewModel("st=none").groups.length, 0);
  assert.equal(m.groups.flatMap((group) => group.rows).some((row) => row.orderId === "PI-B" && row.orderLate), false, "PI-B is on time: no red edge");
});

test("packLanes: no two spans in a lane overlap or come closer than the gap; the lane count is the minimum (the deepest overlap); input order is kept; 2000 spans stay fast", () => {
  const check = (spans, gap = G.LANE_GAP) => {
    const { lanes, count } = G.packLanes(spans, gap);
    assert.equal(lanes.length, spans.length);
    for (let i = 0; i < spans.length; i += 1) {
      assert.ok(lanes[i] >= 0 && lanes[i] < count);
      for (let j = i + 1; j < spans.length; j += 1) {
        if (lanes[i] !== lanes[j]) continue;
        const [first, second] = spans[i].from <= spans[j].from ? [spans[i], spans[j]] : [spans[j], spans[i]];
        assert.ok(first.to + gap <= second.from, `spans ${i} and ${j} share lane ${lanes[i]} but overlap`);
      }
    }
    return { lanes, count };
  };
  assert.deepEqual(check([]), { lanes: [], count: 0 });
  // สามช่วงทับกันสูงสุดสองชั้น → สองช่อง · ช่วงที่เริ่มหลังช่วงแรกจบ (รวมระยะห่าง) กลับมาใช้ช่องแรก
  assert.deepEqual(check([{ from: 0, to: 100 }, { from: 50, to: 150 }, { from: 106, to: 200 }]), { lanes: [0, 1, 0], count: 2 });
  assert.deepEqual(check([{ from: 0, to: 100 }, { from: 105, to: 200 }]).count, 2, "closer than the gap = another lane");
  assert.deepEqual(check([{ from: 106, to: 200 }, { from: 0, to: 100 }]), { lanes: [0, 0], count: 1 }, "unsorted input: lanes come back in the input order");
  assert.equal(check([{ from: 0, to: 10 }, { from: 0, to: 10 }, { from: 0, to: 10 }]).count, 3);
  // ช่องน้อยที่สุด = จำนวนช่วงที่ทับกันมากที่สุด ณ จุดใดจุดหนึ่ง (เมื่อนับระยะห่างแล้ว)
  let seed = 7;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const spans = Array.from({ length: 300 }, () => { const from = Math.round(random() * 3000); return { from, to: from + 8 + Math.round(random() * 240) }; });
  const { count } = check(spans);
  const points = spans.flatMap((span) => [[span.from, 1], [span.to + G.LANE_GAP, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let depth = 0;
  let deepest = 0;
  for (const [, step] of points) { depth += step; deepest = Math.max(deepest, depth); }
  assert.equal(count, deepest, "minimum lanes");
  const big = Array.from({ length: 2000 }, (_, i) => ({ from: (i * 37) % 20000, to: ((i * 37) % 20000) + 50 + (i % 400) }));
  const started = performance.now();
  G.packLanes(big);
  assert.ok(performance.now() - started < 200, "2000 bars pack well under 200 ms");
});

test("bar labels: width estimate (Thai marks take no space), inside → right → left at the chart edge, then the shorter texts, then none; the week zoom caps the side label", () => {
  assert.equal(G.textWidth(""), 0);
  assert.equal(G.textWidth("กี่"), G.textWidth("ก"), "upper vowels and tone marks are 0 px");
  assert.equal(G.textWidth("ปุ่ม"), G.textWidth("ปม"), "lower vowels too");
  assert.ok(G.textWidth("ลูกค้าสาธิต ญี่ปุ่น · DEMO-G01 · 40%") >= 192, "never under the width Chrome measured (191.6 px)");
  assert.ok(G.textWidth("GR 40%") >= 46 && G.textWidth("GR 40%") <= 54);
  const texts = ["ลูกค้า เอ · PI-A · 40%", "ลูกค้า เอ · 40%", "ลูกค้า เอ"];
  const [full, mid, short] = texts.map(G.textWidth);
  const inside = G.placeLabel(texts, { left: 100, width: full + 20 }, 2000);
  assert.deepEqual([inside.place, inside.text, inside.from, inside.to], ["in", texts[0], 100, 100 + full + 20]);
  const right = G.placeLabel(texts, { left: 100, width: 20 }, 2000);
  assert.deepEqual([right.place, right.text, right.x, right.from, right.to], ["right", texts[0], 124, 100, 124 + full], "beside the bar on the right, the span reserves the label");
  const left = G.placeLabel(texts, { left: 1900, width: 20 }, 1930);
  assert.deepEqual([left.place, left.text, left.x, left.to], ["left", texts[0], 1896 - full, 1920], "at the chart's right edge the label goes on the left");
  const tight = G.placeLabel(texts, { left: full - 10, width: 20 }, full + 10 + mid);
  assert.equal(tight.text, texts[1], "full text fits on neither side: customer · %");
  assert.equal(G.placeLabel(texts, { left: short + 8, width: 20 }, short + 8 + 20 + 4 + short).text, texts[2], "…then the customer alone");
  assert.equal(G.placeLabel(texts, { left: 4, width: 20 }, 30).place, "none", "…then nothing (the name stays in the accessible name and title)");
  const week = G.placeLabel(["x".repeat(30), "ลูกค้า เอ"], { left: 100, width: 10 }, 2000, { zoom: "week" });
  assert.ok(G.textWidth("x".repeat(30)) > G.SIDE_MAX.week && week.text === "ลูกค้า เอ", "week zoom: a side label longer than the cap falls back");
  // ◆ คร่อมปลายแท่ง (ห่างไม่ถึง 9 px) ที่ขอบซ้ายของแผนผัง: ข้าม ◆ ไปวางทางขวา ไม่หายไป
  const longName = "x".repeat(80);
  const cut = G.placeLabel([`${longName} · A`, longName], { left: 500, width: 20 }, 2000, { clip: true });
  assert.deepEqual([cut.text, cut.place, cut.width], [longName, "right", G.SIDE_MAX.day], "a name over the cap is cut beside the bar instead of vanishing");
  assert.equal(G.placeLabel([longName], { left: 500, width: 20 }, 2000, { clip: true, free: { from: 300, to: 540 } }).place, "left", "…on the side that has room");
  assert.equal(G.placeLabel([longName], { left: 500, width: 20 }, 2000, { clip: true, free: { from: 480, to: 540 } }).place, "none", "…and not when only a few letters would fit");
  const straddle = G.placeLabel(texts, { left: 44, width: 11 }, 1100, { zoom: "week", avoid: { from: 51, to: 69 } });
  assert.deepEqual([straddle.place, straddle.x, straddle.from], ["right", 69, 44], "a ◆ straddling the bar end: the label goes right after the ◆");
  const straddleLeft = G.placeLabel(texts, { left: 1050, width: 11 }, 1070, { zoom: "week", avoid: { from: 1041, to: 1059 } });
  assert.deepEqual([straddleLeft.place, straddleLeft.x + straddleLeft.width, straddleLeft.to], ["left", 1041, 1061], "mirror: a ◆ straddling the bar start at the right edge → label ends before the ◆");
  const reserved = G.placeLabel(["ab"],{ left: 0, width: G.textWidth("ab") + 14 }, 500, { reserve: 16 });
  assert.equal(reserved.place, "right", "the shortage mark keeps its room inside the bar");
  // ◆ กำหนดส่งเข้าคลัง (avoid): ป้ายติดแท่งก่อน · ข้อความสั้นลงในช่องระหว่างแท่งกับ ◆ · ข้าม ◆ เป็นทางสุดท้าย
  const ab = G.textWidth("ab");
  const far = G.placeLabel(["ab"], { left: 0, width: 4 }, 500, { avoid: { from: 300, to: 318 } });
  assert.deepEqual([far.place, far.x, far.to], ["right", 8, 8 + ab], "◆ far after the bar: the label stays next to the bar, not past the ◆");
  const near = G.placeLabel(["ab"], { left: 100, width: 4 }, 500, { avoid: { from: 106, to: 124 } });
  assert.deepEqual([near.place, near.x, near.to], ["left", 96 - ab, 104], "◆ just after the bar: the free left side next to the bar comes first");
  const jump = G.placeLabel(["ab"], { left: 0, width: 4 }, 500, { avoid: { from: 6, to: 24 } });
  assert.deepEqual([jump.place, jump.x, jump.to], ["right", 24, 24 + ab], "◆ just after the bar and no room on the left: only then past the ◆");
  const longText = "ลูกค้า เอ · PI-A · 40%";
  const gap = G.placeLabel([longText, "ลูกค้า เอ"], { left: 0, width: 4 }, 1000, { avoid: { from: 8 + G.textWidth("ลูกค้า เอ") + 2, to: 8 + G.textWidth("ลูกค้า เอ") + 20 } });
  assert.deepEqual([gap.place, gap.text, gap.x], ["right", "ลูกค้า เอ", 8], "the shorter text in the gap before the ◆ beats the full text past it");
  const before = G.placeLabel(["ab"], { left: 480, width: 10 }, 494, { avoid: { from: 470, to: 478 } });
  assert.deepEqual([before.place, before.x], ["left", 470 - ab], "mirror: ◆ just before the bar at the chart's edge, the label goes before the ◆");
  const farBefore = G.placeLabel(["ab"], { left: 480, width: 10 }, 494, { avoid: { from: 100, to: 118 } });
  assert.deepEqual([farBefore.place, farBefore.x, farBefore.from], ["left", 476 - ab, 476 - ab], "mirror: ◆ far before the bar, the label stays next to the bar");
  // ข้อความของแท่ง
  const row = { orderId: "PI-A", dept: "GR", progress: 0.4 };
  assert.deepEqual(G.overviewTexts(row, { no: "PI-A", customer: "ลูกค้า เอ" }), ["ลูกค้า เอ · PI-A · 40%", "ลูกค้า เอ · 40%", "ลูกค้า เอ"]);
  assert.deepEqual(G.overviewTexts(row, { no: "PI-A", customer: "" }), ["PI-A · 40%", "PI-A"], "no customer: the order number takes its place, once");
  assert.deepEqual(G.deptBarTexts(row), ["40%"], "order view: the row already names the department, the bar carries only the %");
  // 0% ไม่แสดง (ยังไม่เริ่ม) · งานเสร็จ = 100% เสมอ
  const fresh = { orderId: "PI-A", dept: "GR", progress: 0, state: "todo" };
  assert.deepEqual(G.overviewTexts(fresh, { no: "PI-A", customer: "ลูกค้า เอ" }), ["ลูกค้า เอ · PI-A", "ลูกค้า เอ"], "no '· 0%'");
  assert.deepEqual(G.deptBarTexts(fresh), [], "order view: nothing on a bar that has not started");
  assert.deepEqual(G.deptBarTexts({ dept: "GR", progress: 0.999, state: "done" }), ["100%"], "done always reads 100%");
  // ชื่อลูกค้าบนแท่ง = ชื่อสั้น (ชื่อเต็มอยู่ใน title / aria-label)
  assert.equal(G.shortCustomer("บริษัท ไทยซัมมิท ฮาร์เนส จำกัด (มหาชน)"), "ไทยซัมมิท ฮาร์เนส");
  assert.equal(G.shortCustomer("Megaform Co., Ltd."), "Megaform");
  assert.equal(G.shortCustomer("ประทีป"), "ประทีป");
  assert.equal(G.shortCustomer("บจก. สยามรับเบอร์"), "สยามรับเบอร์");
  assert.equal(G.shortCustomer("หจก.ทวีทรัพย์"), "ทวีทรัพย์");
  assert.equal(G.shortCustomer("ABC Public Company Limited"), "ABC");
  assert.equal(G.shortCustomer("Thai Rubber Co.,Ltd."), "Thai Rubber");
  assert.equal(G.shortCustomer("XYZ PCL"), "XYZ");
  assert.equal(G.shortCustomer("บริษัท จำกัด"), "บริษัท จำกัด", "never strips to nothing");
  // คำท้ายต้องเป็นคำแยก · ตัดแต่ละส่วนครั้งเดียว (ไม่กินเข้าไปในคำ)
  assert.equal(G.shortCustomer("Siam Zinc"), "Siam Zinc", "'inc' inside a word stays");
  assert.equal(G.shortCustomer("Thai Zinc Co., Ltd."), "Thai Zinc");
  assert.equal(G.shortCustomer("Unlimited Co., Ltd."), "Unlimited", "'limited' inside a word stays");
  assert.equal(G.shortCustomer("Sinc Ltd"), "Sinc");
  assert.equal(G.shortCustomer("บริษัท ไร้ขีดจำกัด จำกัด"), "ไร้ขีดจำกัด", "Thai 'จำกัด' inside a word stays");
  assert.equal(G.shortCustomer("ร้านไม่จำกัด"), "ร้านไม่จำกัด", "Thai suffix needs a space before it");
  assert.equal(G.shortCustomer("บริษัทฯ สยาม"), "สยาม");
  assert.equal(G.shortCustomer("Foo, Inc."), "Foo");
  assert.equal(G.shortCustomer("Limited"), "Limited", "a name that is only a suffix stays whole");
  // % ที่ปัดแล้วเป็น 0 ไม่แสดง
  assert.deepEqual(G.overviewTexts({ orderId: "PI-A", progress: 0.004, state: "progress" }, { no: "PI-A", customer: "ลูกค้า เอ" }), ["ลูกค้า เอ · PI-A", "ลูกค้า เอ"], "0.4% rounds to 0%: no '· 0%'");
  assert.deepEqual(G.deptBarTexts({ dept: "GR", progress: 0.004, state: "progress" }), []);
  assert.deepEqual(G.deptBarTexts({ dept: "GR", progress: 0.005, state: "progress" }), ["1%"]);
  assert.equal(G.overviewTexts(row, { no: "PI-9", customer: "บริษัท สาธิต จำกัด (มหาชน)" })[0], "สาธิต · PI-9 · 40%");
  // เพดานป้ายข้างแท่ง (ซูมสัปดาห์) นับเฉพาะข้อความ: ป้าย "!" ข้างหน้าไม่ทำให้ชื่อที่พอดีเพดานหายไป
  const nearCap = "Demo Precision Parts";
  assert.ok(G.textWidth(nearCap) <= G.SIDE_MAX.week && G.textWidth(nearCap) + 18 > G.SIDE_MAX.week, "fixture sits between the cap and the cap plus the '!'");
  assert.equal(G.placeLabel([nearCap], { left: 0, width: 6 }, 1000, { zoom: "week", reserve: 18 }).place, "right");
});

test("overview html: one band row per department with its name once, bars in lanes that never overlap (side labels included), accessible names with customer, order, department, dates and state; no move buttons", () => {
  const m = overviewModel("st=late,risk,progress,todo,done&gx=1");
  const layout = OV_LAYOUT();
  for (const group of m.groups) {
    const { items, count } = G.bandLayout(group, m, layout);
    assert.equal(items.length, group.rows.length);
    for (const item of items) {
      assert.ok(item.from <= item.geometry.left && item.to >= item.geometry.left + item.geometry.width);
      if (item.label.place === "right") assert.equal(item.to >= item.label.x + item.label.width, true, "the side label is inside the reserved span");
      if (item.label.place === "left") assert.equal(item.from <= item.label.x, true);
    }
    for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) {
      if (items[i].lane !== items[j].lane) continue;
      assert.ok(items[i].to <= items[j].from || items[j].to <= items[i].from, `${group.dept}: bars ${i} and ${j} overlap`);
    }
    assert.ok(count >= 1 && count <= items.length);
  }
  const html = G.rowsHtml(m, layout, LABELS, () => true);
  for (const group of m.groups) {
    assert.equal(html.split(`data-gantt-band="${group.dept}"`).length - 1, 1, `${group.dept}: one band`);
    const name = group.label.split(" · ").slice(1).join(" · ");
    assert.equal(html.split(`<span class="gantt-band-name">${name}</span>`).length - 1, 1, `${group.dept}: name once`);
    assert.ok(html.includes(`<span class="gantt-band-code">${group.dept}</span>`), `${group.dept}: the code tile`);
    assert.ok(html.includes(`title="${group.label} · ${group.count} ใบ"`), `${group.dept}: full name and order count in the title`);
  }
  assert.doesNotMatch(html, /data-gantt-group|data-gantt-move|gantt-label-sub/, "no group toggles, move buttons or second label lines");
  assert.match(html, /<div class="gantt-row is-band" data-gantt-band="GR">[\s\S]*?<div class="gantt-line" style="--lanes:\d+">/);
  assert.match(html, /aria-label="ลูกค้า เอ PI-A [^"]*เจียร์แปรรูปยาง[^"]*"/, "the accessible name starts with customer and order");
  assert.match(html, /<span class="gantt-bar-(text|out[^"]*)" [^>]*aria-hidden="true">(<span class="gantt-short is-lead" aria-hidden="true">!<\/span>)?<b>ลูกค้า (เอ|บี)<\/b><span class="gantt-lt-rest"> · PI-[AB] · \d+%<\/span>/, "the visible label is customer first, bold, the rest lighter (hidden from screen readers: the name already says it)");
  // หัวแผนผัง: มุมซ้ายบอกคอลัมน์ · ชื่อเดือนติดซ้าย (ช่องเดือนแคบไม่มีชื่อ)
  const head = G.render(rawCtx("", fixtureData(3)), { dept: null }).html;
  assert.match(head, /<div class="gantt-corner"><span class="gantt-corner-text">แผนก<\/span><\/div>/);
  assert.match(G.render(rawCtx("gv=order", fixtureData(3)), { dept: null }).html, /<span class="gantt-corner-text">ใบสั่งผลิต · แผนก<\/span>/);
  assert.match(G.render(rawCtx("gv=dept", fixtureData(3)), { dept: null }).html, /<span class="gantt-corner-text">ลูกค้า · สินค้า<\/span>/);
  assert.match(head, /<span class="gantt-month" style="[^"]+"><span class="gantt-month-text">ธ\.ค\. 2569<\/span><\/span>/);
  const monthCells = [...head.matchAll(/<span class="gantt-month" style="left:[\d.]+px;width:([\d.]+)px">(<span|<\/span>)/g)];
  assert.ok(monthCells.length >= 2);
  for (const [, width, inner] of monthCells) assert.equal(inner === "<span", Number(width) >= 64, `a ${width} px month: a name only when it fits (no half-cut name)`);
  assert.equal((html.match(/class="gantt-whdue"/g) ?? []).length, 1, "the warehouse-due mark only on the WH band (one WH bar)");
  // WH: ◆ ไกลหลังแท่ง → ป้ายติดแท่ง · ช่วงที่กันในช่อง = แท่ง ∪ ป้าย ∪ ◆ ที่ใช้จริง
  const wh = m.groups.find((group) => group.dept === "WH");
  const farDue = { ...m, orderById: new Map([...m.orderById].map(([id, order]) => [id, { ...order, whDue: NOW + 25 * DAY }])) };
  const [item] = G.bandLayout(wh, farDue, layout).items;
  assert.equal(item.row.dept, "WH");
  assert.equal(item.label.place, "right");
  assert.equal(item.label.x, item.geometry.left + item.geometry.width + 4, "next to the bar, not past the ◆");
  assert.ok(item.label.x + item.label.width < item.due - 7, "the label ends before the ◆");
  assert.deepEqual([item.from, item.to], [item.geometry.left, item.due + 7]);
  // ลองจัดแผน: แท่งจางของแผนก่อนลองกันที่ในช่องด้วย ไม่ทับแท่งอื่น
  const gr = m.groups.find((group) => group.dept === "GR");
  const shortA = { ...m, orderById: new Map([...m.orderById].map(([id, order]) => [id, id === "PI-A" ? { ...order, customer: "เอ" } : order])) };
  assert.equal(new Set(G.bandLayout(gr, shortA, layout).items.map((entry) => entry.lane)).size, 1, "without the ghost both GR bars share one lane");
  const ghostLayout = { ...layout, ghostOf: (row) => (row.orderId === "PI-B" ? { start: NOW - 2 * DAY, finish: NOW + 3 * DAY } : null) };
  const ghosted = G.bandLayout(gr, shortA, ghostLayout);
  const b = ghosted.items.find((entry) => entry.row.orderId === "PI-B");
  const a = ghosted.items.find((entry) => entry.row.orderId === "PI-A");
  assert.ok(b.from <= G.xOf(NOW - 2 * DAY, layout.range, 36), "the ghost is inside the packed span");
  assert.notEqual(a.lane, b.lane, "so the ghost of PI-B never lies under PI-A's bar");
  // ชื่อลูกค้าที่มีอักขระพิเศษผ่าน esc
  const evil = { ...m, orderById: new Map([...m.orderById].map(([id, order]) => [id, { ...order, customer: "<b>x</b>" }])) };
  assert.doesNotMatch(G.rowsHtml(evil, layout, LABELS, () => true), /<b>x<\/b>/);
});

test("overview popup links: this order in ตามใบสั่งผลิต (search by order number, all departments) and this department's queue in ตามแผนก; other URL state kept", () => {
  const m = overviewModel();
  const row = m.groups.find((group) => group.dept === "GR").rows[0];
  const urlFor = (extra) => `#/gr?${new URLSearchParams(Object.entries({ tab: "gantt", gz: "week", ...extra }).filter(([, value]) => value)).toString()}`;
  assert.deepEqual(G.overviewLinks(row, m, LABELS, urlFor, rawFilters("", { dept: "GR" })), [
    { label: "ดูใบ PI-A ตามใบสั่งผลิต", href: "#/gr?tab=gantt&gz=week&gv=order&q=PI-A&gd=all" },
    { label: `ดูคิวของ ${LABELS.dept.GR} ตามแผนก`, href: "#/gr?tab=gantt&gz=week&gv=dept" },
  ]);
  assert.deepEqual(G.overviewLinks(row, m, LABELS, urlFor, rawFilters("")).map((link) => link.href), ["#/gr?tab=gantt&gz=week&gv=order&q=PI-A", "#/gr?tab=gantt&gz=week&gv=dept&gd=GR"]);
});

test("order view: the group head is customer first, then order number; department bars carry a short label such as 'GR 20%'", () => {
  const m = model("gv=order&st=late,risk,progress,todo,done");
  assert.equal(m.groups[0].label, "ลูกค้า เอ · PI-A");
  const html = G.rowsHtml(m, OV_LAYOUT(), LABELS, () => true);
  assert.match(html, /<span class="gantt-label-text">ลูกค้า เอ · PI-A<\/span>/);
  assert.match(html, /><b>20%<\/b><\/span>/, "GR of PI-A: 20% done, the row names the department");
  assert.doesNotMatch(html, /><b>GR 20%<\/b>/);
});

test("toolbar: secondary commands sit in one เพิ่มเติม menu (data-popup, hidden, same parent as its button, no blur closing); chips in one row; trial mode keeps its toggle visible", () => {
  const { html } = G.render(rawCtx("", fixtureData(3)), { dept: null });
  assert.match(html, /<div class="gantt-toolbar"><div class="gantt-toolbar-row is-nav">/);
  assert.match(html, /<div class="gantt-toolbar-row is-filter">/);
  assert.match(html, /<div class="gantt-more"><button type="button" class="btn rf-btn secondary gantt-more-btn" data-gantt-more aria-expanded="false"[^>]*>[\s\S]*?<\/button><div class="gantt-tools" data-popup role="group" aria-label="คำสั่งเพิ่มเติม" hidden>/, "the menu is the button's sibling, so the shared closePopup rule closes it");
  assert.match(html, /<div class="gantt-group gantt-chips" role="group" aria-label="สถานะ">/);
  const source = fs.readFileSync("modules/gantt-pages.js", "utf8");
  assert.doesNotMatch(source, /addEventListener\("(blur|focusout)"/, "no blur or focusout closing");
  assert.doesNotMatch(html, /data-gantt-more aria-haspopup/, "the menu is a group of buttons, not a menu: no aria-haspopup");
  const css = fs.readFileSync("styles.css", "utf8");
  assert.match(css, /\.gantt-chips \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/, "chips scroll in one row");
  assert.match(css, /\.gantt-toolbar \{ container: gantt-bar \/ inline-size;/, "the toolbar lays out by its own width");
  assert.doesNotMatch(css.match(/\.gantt-toolbar \{[^}]*\}/)[0], /z-index/, "the toolbar never draws over the sticky top bar (z-index 5)");
});

test("legend: one สัญลักษณ์ button before the alerts chip opens a data-popup panel beside it (shared closePopup, no blur); it lists only the marks this view can show, each once, drawn with the real classes", () => {
  const range = G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW);
  const order = G.legendMarks(model("gv=order&st=late,risk,progress,todo,done"), { view: "order", range, holidays: new Set(), now: NOW });
  assert.ok(["customer-side", "late", "estimate", "span", "whdue", "actual", "hold", "today", "off"].every((id) => order.includes(id)), `order view: ${order}`);
  assert.ok(!order.includes("customer") && !order.includes("nocust"), "the order view names the customer in the left column; every order has a customer");
  assert.ok(!order.includes("done"), "the order view's bars carry the % as a number: no darker share");
  assert.ok(!order.includes("ghost") && !order.includes("deptdue"), "no what-if ghost outside the trial, no department due line in the order view");
  const dept = G.legendMarks(model("st=late,risk,progress,todo,done"), { view: "dept", range, holidays: new Set(), now: NOW });
  assert.ok(dept.includes("deptdue") && dept.includes("done") && dept.includes("customer-side") && !dept.includes("whdue") && !dept.includes("span"), `dept view: ${dept}`);
  const overview = G.legendMarks(overviewModel("st=late,risk,progress,todo,done&gx=1"), { view: "overview", range, holidays: new Set(), now: NOW, trial: true });
  assert.ok(overview.includes("whdue") && overview.includes("ghost") && overview.includes("customer") && !overview.includes("customer-side") && !overview.includes("span"), `overview: ${overview}`);
  assert.deepEqual(overview.slice(0, 2), ["customer", "late"], "fill (customer) first, then the red edge (late order)");
  assert.ok(!overview.includes("over") && !overview.includes("done"));
  assert.ok(G.legendMarks(overviewModel(), { view: "overview", range, holidays: new Set(), now: NOW, over: new Map([["GR:all", [{}]]]) }).includes("over"), "the overload strip is explained only when a week is over");
  const clipped = G.legendMarks(overviewModel("st=late,risk,progress,todo,done"), { view: "overview", range: { ...range, start: NOW, end: NOW + 30 * DAY }, holidays: new Set(), now: NOW });
  assert.ok(clipped.includes("cut"), "a bar that starts before the range adds the clipped-edge mark");
  assert.ok(!overview.includes("cut"), "…and nothing clips in the full range");
  assert.equal(new Set(overview).size, overview.length, "each mark once");
  const html = G.legendHtml(order);
  assert.match(html, /^<div class="gantt-legend-wrap"><button type="button" class="btn rf-btn secondary gantt-legend-btn" data-gantt-legend aria-expanded="false" aria-label="สัญลักษณ์บนแผนผัง"[^>]*>[\s\S]*?<span class="gantt-legend-label">สัญลักษณ์<\/span><\/button><div class="gantt-legend" data-popup role="group" aria-label="สัญลักษณ์บนแผนผัง" hidden>/, "the panel is the button's sibling, so the shared closePopup rule closes it");
  assert.match(html, /<span class="gantt-bar is-progress is-fallback is-cust-6"><\/span>/, "estimate drawn with the real bar classes");
  assert.match(html, /<span class="gantt-bar is-todo is-hold is-cust-6"><\/span>/);
  assert.equal((html.match(/<li /g) ?? []).length, order.length);
  const { html: page } = G.render(rawCtx("", fixtureData(3)), { dept: null });
  assert.match(page, /<div class="gantt-legend-wrap">[\s\S]*?<\/div><\/div>(<details class="gantt-alerts|<\/div>)/, "the button ends the chip row, before the alerts chip");
  const css = fs.readFileSync("styles.css", "utf8");
  assert.match(css, /\.gantt-bar\.is-fallback:not\(\.is-order-late\) \{ border-style: dashed; \}/, "estimate = the same edge, dashed; the red edge of a late order stays solid");
  assert.doesNotMatch(css, /\.gantt-bar\.is-fallback::after|--gantt-hatch/, "no hatch behind the text");
  assert.match(css, /\.gantt-bar\.is-cut-start \{[^}]*border-top-left-radius: 0;/, "clipped start is square");
  assert.match(css, /\.gantt-legend\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(css, /\.gantt-alerts\.is-compact > summary \{ padding: 0 10px; \}/, "no dead rule");
});

test("plan board look: shortage '!' at the bar's start or at the start of the side label (never filling a small bar); the reserve counts in the side width; segmented view and zoom; search icon in the field; wide letters measured", () => {
  const layout = OV_LAYOUT();
  const m = overviewModel("st=late,risk,progress,todo,done");
  const first = m.groups.find((group) => group.dept === "GR").rows[0];
  const row = { ...first, finish: first.start + DAY, short: [{ code: "X" }] };
  const tiny = { left: 100, width: 20 };
  const side = G.placeLabel(["ab"], tiny, 2000, { reserve: 16 });
  assert.equal(side.width, G.textWidth("ab") + 16, "the side label keeps room for the '!' at its start");
  const html = G.rowsHtml({ ...m, groups: [{ ...m.groups.find((group) => group.dept === "GR"), rows: [row], lines: null }] }, layout, LABELS, () => true);
  assert.match(html, /<span class="gantt-bar-out is-(right|left)"[^>]*aria-hidden="true"><span class="gantt-short is-lead" aria-hidden="true">!<\/span><b>/, "a narrow overview bar: the '!' leads the side label");
  assert.doesNotMatch(html, /<span class="gantt-short" aria-hidden="true">!<\/span><\/button>/, "…and not inside the small bar");
  // มุมมองแผนก (ไม่มีป้าย): แท่งกว้างพอ = "!" ต้นแท่ง · แท่งแคบ = ถัดจากแท่ง
  const dept = model("st=late,risk,progress,todo,done");
  const stageRow = { ...dept.groups.find((group) => group.id === "dept:GR").rows[0], short: [{ code: "X" }] };
  const wide = G.rowsHtml({ ...dept, groups: [{ ...dept.groups.find((group) => group.id === "dept:GR"), rows: [stageRow] }] }, layout, LABELS, () => true);
  assert.match(wide, /<button [^>]*class="gantt-bar [^"]*is-short is-cust-(\d|none)"[^>]*><span class="gantt-edge" aria-hidden="true"><\/span>(<span class="gantt-fill"[^>]*><\/span>)?<span class="gantt-short" aria-hidden="true">!<\/span><\/button>/);
  const narrowRow = { ...stageRow, finish: stageRow.start + 30 * 60000 };
  const narrow = G.rowsHtml({ ...dept, groups: [{ ...dept.groups.find((group) => group.id === "dept:GR"), rows: [narrowRow] }] }, layout, LABELS, () => true);
  assert.match(narrow, /<\/button><span class="gantt-short is-after" aria-hidden="true">!<\/span><\/span>/);
  // แถบเครื่องมือ
  const { html: page } = G.render(rawCtx("", fixtureData(3)), { dept: null });
  assert.match(page, /<div class="gantt-group gantt-seg gantt-views" role="group" aria-label="มุมมอง">/);
  assert.match(page, /<div class="gantt-group gantt-seg gantt-zoom" role="group" aria-label="ซูม">/);
  assert.match(page, /<span class="gantt-search-field">(<svg class="ui-icon"[\s\S]*?<\/svg>)?<input class="input" id="gantt-q" type="search" value="" placeholder="ลูกค้า เลขใบ สินค้า"/);
  assert.ok(G.textWidth("WH 0%") >= 44, "W and M are wide (43.2 px measured)");
  const css = fs.readFileSync("styles.css", "utf8");
  assert.match(css, /\.gantt \{ --gantt-on: var\(--ink\);/, "text on a bar = the theme's text colour (dark on the light customer tints, light on the dark ones)");
  assert.doesNotMatch(css, /--gantt-on: #|--gantt-done-mix|--gantt-done-k|--gb-done/, "no white-on-status text or status shade left over");
  assert.match(css, /\.gantt-band-head \{ position: sticky; top: 56px;/, "the department name stays in view while a tall band scrolls");
});

test("label room matches the CSS: in-bar room = bar − 18 px (2 px edge, solid or dashed), the '!' takes 18 px inside or at the start of a side label; a narrow bar's '!' after it is reserved in the lane", () => {
  const css = fs.readFileSync("styles.css", "utf8");
  // ป้ายในแท่ง: ขอบ 2 + 2 · max-width 100% − 8 px · padding 3 + 3 = 18 · ป้าย "!" ในแท่ง 14 + ระยะ 4 · ป้าย "!" ต้นป้ายข้างแท่ง 14 + 4
  assert.match(css, /\.gantt-bar-text \{[^}]*max-width: calc\(100% - 8px\);[^}]*padding: 0 3px;/);
  assert.match(css, /\.gantt-bar \{[^}]*border: 2px solid var\(--gs\);/, "the bar edge is 2 px");
  assert.doesNotMatch(css.match(/\.gantt-bar\.is-fallback:not\(\.is-order-late\) \{[^}]*\}/)[0], /width|px/, "an estimate keeps the same edge width (only the style changes)");
  assert.match(css, /\.gantt-bar:has\(> \.gantt-bar-text\) > \.gantt-short \{[^}]*margin: 0 0 0 4px;/);
  assert.match(css, /\.gantt-bar\.is-short \.gantt-bar-text \{ max-width: calc\(100% - 26px\); \}/, "8 px of the plain label + the 18 px mark");
  assert.match(css, /\.gantt-short\.is-lead \{[^}]*margin: 0 4px 0 0;/);
  assert.match(css, /\.gantt-short \{[^}]*width: 14px;/);
  assert.match(css, /\.gantt-short\.is-after \{ left: calc\(100% \+ 3px\); \}/);
  const w = G.textWidth("ab");
  assert.equal(G.placeLabel(["ab"], { left: 0, width: w + 18 }, 500).place, "in", "exactly bar − 18 px fits inside");
  assert.equal(G.placeLabel(["ab"], { left: 0, width: w + 17 }, 500).place, "right", "one pixel less does not");
  assert.equal(G.placeLabel(["ab"], { left: 0, width: w + 36 }, 500, { reserve: 18 }).place, "in", "with the '!': bar − 18 − 18");
  assert.equal(G.placeLabel(["ab"], { left: 0, width: w + 35 }, 500, { reserve: 18 }).place, "right");
  assert.equal(G.placeLabel(["ab"], { left: 0, width: 4 }, 500, { reserve: 18 }).width, w + 18, "the side label reserves the leading '!'");
  // แท่งแคบไม่มีป้าย (ไม่มีที่เลย) + วัตถุดิบไม่พอ: "!" ถัดจากแท่ง 17 px อยู่ในช่วงที่กัน
  const m = overviewModel("st=late,risk,progress,todo,done");
  const layout = OV_LAYOUT();
  const gr = m.groups.find((group) => group.dept === "GR");
  const tiny = { ...gr.rows[0], finish: gr.rows[0].start + 20 * 60000, actualStart: null, actualFinish: null, short: [{ code: "X" }] };
  // งานข้างเคียงชิดสองด้าน = ข้างแท่งไม่มีที่ให้ชื่อแม้ตัดท้ายแล้ว
  const pxMs = 86400000 / layout.dayPx;
  const before = { ...tiny, start: tiny.start - 60 * pxMs, finish: tiny.start, short: [] };
  const after = { ...tiny, start: tiny.start + 45 * pxMs, finish: tiny.start + 105 * pxMs, short: [] };
  const [, item] = G.bandLayout({ ...gr, rows: [before, tiny, after] }, { ...m, orderById: new Map([...m.orderById].map(([id, order]) => [id, { ...order, customer: "ก".repeat(60), no: "" }])) }, layout, { machine: true }).items;
  assert.deepEqual([item.lane, item.label.place], [0, "none"], "no text fits anywhere");
  assert.ok(item.geometry.width < 24);
  assert.equal(item.to, item.geometry.left + item.geometry.width + 17, "the after-mark is inside the packed span");
});

test("alerts overlay: a pointer down or focus outside folds it, a view / filter change starts folded, a tap inside keeps it; never closed from blur", () => {
  const source = fs.readFileSync("modules/gantt-pages.js", "utf8");
  assert.match(source, /const go = \(href\) => \{ alertsOpen = false;/, "navigation starts with the list folded");
  assert.match(source, /document\.addEventListener\("pointerdown", outside, true\);\s*document\.addEventListener\("focusin", outside, true\);/);
  assert.doesNotMatch(source, /addEventListener\("(blur|focusout)"/);
  const listeners = {};
  const prevDocument = globalThis.document;
  globalThis.document = { addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: (type) => { delete listeners[type]; } };
  try {
    const inside = {};
    const alerts = { open: true, isConnected: true, classList: { contains: (name) => name === "is-compact" }, contains: (node) => node === inside, addEventListener: () => {} };
    const section = { addEventListener: () => {}, querySelector: (selector) => (selector === "[data-gantt-alerts]" ? alerts : null) };
    G.bindControls(section, () => "#", rawFilters(""));
    listeners.pointerdown({ target: inside });
    assert.equal(alerts.open, true, "a tap inside the box keeps it open");
    listeners.pointerdown({ target: {} });
    assert.equal(alerts.open, false, "a tap outside folds it");
    alerts.open = true;
    listeners.focusin({ target: {} });
    assert.equal(alerts.open, false, "focus moving out folds it");
    alerts.isConnected = false;
    listeners.pointerdown({ target: {} });
    assert.equal(listeners.pointerdown, undefined, "a box that was redrawn removes its listeners");
  } finally {
    globalThis.document = prevDocument;
  }
});
// ---------- สีพื้น = ลูกค้า · สีขอบ = สถานะ (เจ้าของ 2026-12-10) ----------
test("customer colour: tones go by the Thai-sorted list of customers in the whole plan, keyed by the normalised short name (orders carry no customer id, so renaming a customer changes its colour); no two customers share a colour until there are more than the palette; no customer = the neutral fill", () => {
  assert.equal(G.CUSTOMER_TONES, 10);
  const names = ["ลูกค้าสาธิต ญี่ปุ่น", "ลูกค้าสาธิต ออสเตรเลีย", "ลูกค้าสาธิต เกาหลี", "บริษัท สาธิตยานยนต์ไทย จำกัด (มหาชน)", "Demo Precision Parts Co., Ltd.", "ลูกค้าสาธิต อินโดนีเซีย", "ลูกค้าสาธิต เบลเยียม", "ลูกค้าสาธิต กรุงเทพ", "ลูกค้าสาธิต ระยอง", "ลูกค้า สิบ"];
  const orders = names.flatMap((customer, index) => [{ id: `A${index}`, customer }, { id: `B${index}`, customer }]);
  const tones = G.customerTones(orders);
  const used = names.map((customer) => G.customerTone({ customer }, tones));
  assert.equal(new Set(used).size, names.length, `ten customers, ten different colours: ${used}`);
  assert.ok(used.every((tone) => Number.isInteger(tone) && tone >= 0 && tone < G.CUSTOMER_TONES));
  // ลำดับของใบไม่มีผล (เรียงคีย์ก่อนให้สี) · เรียกซ้ำได้ค่าเดิม
  const shuffled = G.customerTones([...orders].reverse());
  assert.deepEqual([...shuffled], [...tones], "deterministic: the same customers give the same colours whatever the order of the list");
  const sortedKeys = [...tones.keys()];
  assert.deepEqual(sortedKeys, [...sortedKeys].sort((a, b) => a.localeCompare(b, "th")), "Thai localeCompare order");
  assert.deepEqual([...tones.values()], sortedKeys.map((_, index) => index % G.CUSTOMER_TONES), "colour = rank mod palette size");
  // ชื่อเดียวกับป้าย: คำนำหน้า / คำท้าย / ช่องว่าง / ตัวพิมพ์ ไม่ทำให้เป็นลูกค้าคนละราย
  assert.equal(G.customerTone({ customer: "สาธิตยานยนต์ไทย" }, tones), G.customerTone({ customer: "บริษัท สาธิตยานยนต์ไทย จำกัด (มหาชน)" }, tones));
  assert.equal(G.customerTone({ customer: "  demo  precision parts " }, tones), G.customerTone({ customer: "Demo Precision Parts Co., Ltd." }, tones));
  // คีย์ = ชื่อสั้นตัวพิมพ์เล็กเท่านั้น (bom_orders.customer เป็นข้อความ ไม่มีรหัสลูกค้า): ช่องอื่นไม่มีผล · เปลี่ยนชื่อ = อีกคีย์
  assert.equal(G.customerKey({ customer: "บริษัท สาธิตยานยนต์ไทย จำกัด (มหาชน)" }), `name:${G.shortCustomer("บริษัท สาธิตยานยนต์ไทย จำกัด (มหาชน)").toLowerCase()}`);
  assert.equal(G.customerKey({ customerId: "C-7", customer: "Demo Precision" }), G.customerKey({ customer: "demo precision" }), "no id field is read");
  assert.notEqual(G.customerKey({ customer: "ชื่อเดิม" }), G.customerKey({ customer: "ชื่อใหม่" }), "a renamed customer is a new key");
  // ลูกค้าเกินจำนวนสี = วนกลับ (ชื่อบนแท่ง / ชื่อแถวยังแยกได้)
  const eleven = G.customerTones(Array.from({ length: 11 }, (_, i) => ({ customer: `ลูกค้า ${String(i).padStart(2, "0")}` })));
  assert.equal(eleven.get("name:ลูกค้า 10"), eleven.get("name:ลูกค้า 00"));
  // ไม่มีลูกค้า / ไม่อยู่ในแผน = สีกลาง
  for (const empty of [{}, { customer: "" }, { customer: "   " }, null, undefined]) {
    assert.equal(G.customerTone(empty, tones), null);
    assert.equal(G.customerClass(empty, tones), "is-cust-none");
  }
  assert.equal(G.customerClass({ customer: "ไม่อยู่ในแผน" }, tones), "is-cust-none");
  assert.equal(G.customerClass({ customer: "ลูกค้าสาธิต ญี่ปุ่น" }, tones), `is-cust-${G.customerTone({ customer: "ลูกค้าสาธิต ญี่ปุ่น" }, tones)}`);
  // ใบสมมติของการลองจัดแผน: ต่อท้ายลำดับ ลูกค้าจริงสีไม่เลื่อน
  const withTrial = G.customerTones(orders, [...orders, { id: "T1", customer: "ใบสมมติ (ลองจัดแผน)" }]);
  for (const key of tones.keys()) assert.equal(withTrial.get(key), tones.get(key), `${key} keeps its colour during a trial`);
  assert.equal(withTrial.get("name:ใบสมมติ (ลองจัดแผน)"), names.length % G.CUSTOMER_TONES);
});

test("customer colour in every view: each bar of an order carries its customer's class in the overview, order and department views, after filtering too (tones come from the whole plan); status stays on the border class", () => {
  const layout = OV_LAYOUT();
  const classOf = (html) => {
    const out = new Map();
    for (const [, cls, kind, id] of html.matchAll(/<button type="button" class="gantt-bar ([^"]*)" data-gantt-bar="(order|agg|stage)" data-id="([^"]+)"/g)) {
      const orderId = kind === "stage" ? fixture().stages.find((item) => item.id === id).orderId : id;
      const cust = cls.split(" ").filter((name) => name.startsWith("is-cust-"));
      assert.equal(cust.length, 1, `one customer class: ${cls}`);
      assert.match(cls, /^(is-span )?is-(late|risk|progress|todo|done)( |$)/, `the state class stays first (the red edge has its own class): ${cls}`);
      (out.get(orderId) ?? out.set(orderId, new Set()).get(orderId)).add(cust[0]);
    }
    return out;
  };
  const tones = G.customerTones(fixture().orders);
  const expected = { "PI-A": G.customerClass({ customer: "ลูกค้า เอ" }, tones), "PI-B": G.customerClass({ customer: "ลูกค้า บี" }, tones) };
  assert.notEqual(expected["PI-A"], expected["PI-B"], "two customers, two colours");
  const all = "st=late,risk,progress,todo,done";
  const views = {
    overview: G.rowsHtml(overviewModel(all), layout, LABELS, () => true),
    order: G.rowsHtml(model(`gv=order&${all}`), layout, LABELS, () => true),
    dept: G.rowsHtml(model(all), layout, LABELS, () => true),
    filtered: G.rowsHtml(model("gv=order&st=todo&q=PI-B"), layout, LABELS, () => true),
    gr: G.rowsHtml(model("gd=GR&st=todo"), layout, LABELS, () => true),
  };
  for (const [view, html] of Object.entries(views)) {
    const seen = classOf(html);
    assert.ok(seen.size >= 1, `${view}: bars drawn`);
    for (const [orderId, classes] of seen) assert.deepEqual([...classes], [expected[orderId]], `${view}: every bar of ${orderId} has the same customer colour`);
  }
  assert.match(views.order, /class="gantt-bar is-span is-[a-z]+ is-cust-\d"/, "the whole-order bar of the order view uses the customer colour too");
  // กรองเหลือ PI-B อย่างเดียว: สีของ PI-B ยังมาจากแผนทั้งแผน (ไม่กลายเป็นสีแรก)
  assert.equal(model("gv=order&st=todo&q=PI-B").customerTones.get("name:ลูกค้า เอ"), tones.get("name:ลูกค้า เอ"));
  // ใบไม่มีลูกค้า: สีกลาง + คำอธิบายในสัญลักษณ์ (เฉพาะเมื่อมี)
  const m = overviewModel(all);
  const blank = { ...m, orderById: new Map([...m.orderById].map(([id, order]) => [id, id === "PI-B" ? { ...order, customer: "" } : order])) };
  assert.match(G.rowsHtml(blank, layout, LABELS, () => true), /class="gantt-bar [^"]*is-cust-none[^"]*" data-gantt-bar="agg" data-id="PI-B"/);
  const range = G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW);
  assert.ok(G.legendMarks(blank, { view: "overview", range, holidays: new Set(), now: NOW }).includes("nocust"));
  assert.ok(!G.legendMarks(m, { view: "overview", range, holidays: new Set(), now: NOW }).includes("nocust"), "no neutral item when every order has a customer");
  // หน้าเต็ม (render): ลูกค้า 7 รายของ fixtureData ได้ 7 สีต่างกัน
  const { html: page } = G.render(rawCtx("st=late,risk,progress,todo,done", fixtureData(14)), { dept: null });
  const perCustomer = new Map();
  for (const [, cls, id] of page.matchAll(/class="gantt-bar ([^"]*)" data-gantt-bar="agg" data-id="(PI-\d+)"/g)) {
    const customer = (Number(id.slice(3)) - 1) % 7; // fixtureData: ลูกค้า (i % 7) ของใบ PI-(i + 1)
    const cust = cls.match(/is-cust-\w+/)[0];
    assert.equal(perCustomer.get(customer) ?? cust, cust, `customer ${customer}: one colour`);
    perCustomer.set(customer, cust);
  }
  assert.equal(perCustomer.size, 7);
  assert.equal(new Set(perCustomer.values()).size, perCustomer.size, `different customers, different colours: ${[...perCustomer]}`);
});

test("bar state in words: the accessible name and the tooltip say the state (colour is never the only cue), the whole-order bar too", () => {
  const layout = OV_LAYOUT();
  const html = G.rowsHtml(model("gv=order&st=late,risk,progress,todo,done"), layout, LABELS, () => true);
  for (const [, label, title] of html.matchAll(/data-gantt-bar="(?:order|agg)" data-id="[^"]+"[^>]*aria-label="([^"]+)" title="([^"]+)"/g)) {
    assert.match(label, /ช้ากว่ากำหนด|เสี่ยง|กำลังทำ|ยังไม่เริ่ม|เสร็จแล้ว/, label);
    assert.match(title, /ช้ากว่ากำหนด|เสี่ยง|กำลังทำ|ยังไม่เริ่ม|เสร็จแล้ว/, title);
  }
  assert.match(html, /data-gantt-bar="order" data-id="PI-A"[^>]*aria-label="PI-A ทั้งใบ [^"]+ ช้ากว่ากำหนด" title="[^"]+ · ช้ากว่ากำหนด"/);
  const dept = G.rowsHtml(model("st=late,risk,progress,todo,done"), layout, LABELS, () => true);
  assert.match(dept, /data-id="a-bg"[^>]*aria-label="[^"]*เสี่ยง[^"]*พักงานไว้[^"]*" title="[^"]*เสี่ยง[^"]*พักงานไว้[^"]*"/, "a held job says so in words as well as the dotted ring");
});

// สีสำหรับทดสอบจานสี: hue บนวง HSL และ CIEDE2000 (Sharma 2005) จาก hex
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
function hslHue(hex) {
  const [r, g, b] = rgbOf(hex); const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
function labOf(hex) {
  const [r, g, b] = rgbOf(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function deltaE2000(hexA, hexB) {
  const [L1, a1, b1] = labOf(hexA), [L2, a2, b2] = labOf(hexB), rad = Math.PI / 180;
  const Cbar = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G7 = Cbar ** 7, Gf = 0.5 * (1 - Math.sqrt(G7 / (G7 + 25 ** 7)));
  const p1 = a1 * (1 + Gf), p2 = a2 * (1 + Gf), C1 = Math.hypot(p1, b1), C2 = Math.hypot(p2, b2);
  const h1 = (Math.atan2(b1, p1) / rad + 360) % 360, h2 = (Math.atan2(b2, p2) / rad + 360) % 360;
  let dh = C1 * C2 === 0 ? 0 : h2 - h1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad), Lb = (L1 + L2) / 2, Cb = (C1 + C2) / 2;
  let hb = h1 + h2; if (C1 * C2 !== 0) { if (Math.abs(h1 - h2) > 180) hb += hb < 360 ? 360 : -360; hb /= 2; }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2), SC = 1 + 0.045 * Cb, SH = 1 + 0.015 * Cb * T;
  const RT = -2 * Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad);
  return Math.sqrt(((L2 - L1) / SL) ** 2 + ((C2 - C1) / SC) ** 2 + (dH / SH) ** 2 + RT * ((C2 - C1) / SC) * (dH / SH));
}
test("colour helpers of the palette test match known values", () => {
  assert.equal(Math.round(hslHue("#14815a")), 159);
  assert.equal(Math.round(hslHue("#1769e0")), 216);
  assert.equal(deltaE2000("#336699", "#336699"), 0);
  assert.ok(Math.abs(deltaE2000("#ff0000", "#0000ff") - 52.88) < 0.01, "reference: sRGB red / blue = 52.88");
  assert.ok(Math.abs(deltaE2000("#ffffff", "#000000") - 100) < 0.01, "white / black = 100");
  assert.ok(Math.abs(deltaE2000("#ff0000", "#00ff00") - deltaE2000("#00ff00", "#ff0000")) < 1e-9, "symmetric");
});

test("palette (computed from styles.css): text ≥ 4.5:1 on every customer fill and its finished shade, every status edge ≥ 3:1 on the page-coloured ring it always touches, the finished share clearly darker, in both themes; fills ≥ 25° (HSL) from the late / risk / done colours; the first 8 fills ΔE00 ≥ 15 apart (and from the neutral), c8 / c9 ≥ 10 from all; at most one pink in the first 8", () => {
  const css = fs.readFileSync("styles.css", "utf8").replace(/\r\n/g, "\n");
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const vars = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, value]) => [name, value.toLowerCase()]));
  const light = vars(css.match(/^:root \{([\s\S]*?)^\}/m)[1]);
  const dark = vars(css.match(/^:root\[data-theme="dark"\] \{([\s\S]*?)^\}/m)[1]);
  const lightPal = vars(css.match(/^\.gantt \{ --gantt-cn:[^}]*\}/m)[0]);
  const darkPal = vars(css.match(/^:root\[data-theme="dark"\] \.gantt \{ --gantt-cn:[^}]*\}/m)[0]);
  assert.match(css, /\.gantt \{ --gantt-on: var\(--ink\);/, "text on bars = the theme's ink");
  const tones = [...Array.from({ length: G.CUSTOMER_TONES }, (_, i) => `--gantt-c${i}`), "--gantt-cn"];
  for (let i = 0; i < G.CUSTOMER_TONES; i += 1) assert.ok(css.includes(`.gantt-bar.is-cust-${i} { --gc: var(--gantt-c${i}); --gc-done: var(--gantt-c${i}-done); }`), `class for tone ${i}`);
  assert.ok(!css.includes(`.gantt-bar.is-cust-${G.CUSTOMER_TONES} `), "no class beyond the palette");
  const statusNames = ["--quiet", "--primary", "--warning", "--danger", "--success"];
  for (const [theme, tokens, pal] of [["light", light, lightPal], ["dark", dark, darkPal]]) {
    assert.ok(statusNames.every((name) => tokens[name]) && tokens["--ink"] && tokens["--paper"], `${theme}: tokens found`);
    for (const tone of tones) {
      assert.ok(pal[tone] && pal[`${tone}-done`], `${theme}: ${tone} defined`);
      for (const shade of [tone, `${tone}-done`]) assert.ok(ratio(tokens["--ink"], pal[shade]) >= 4.5, `${theme} ${shade}: text ${ratio(tokens["--ink"], pal[shade]).toFixed(2)}`);
      assert.ok(lum(pal[`${tone}-done`]) < lum(pal[tone]) && ratio(pal[tone], pal[`${tone}-done`]) >= 1.3, `${theme} ${tone}: the finished share is clearly deeper (${ratio(pal[tone], pal[`${tone}-done`]).toFixed(2)})`);
    }
    // ขอบสถานะติดสีพื้นหน้าเสมอ ไม่ติดสีลูกค้า (แท่งปกติ = วงใน 1 px · แท่งแคบ = วงนอกเว้นช่อง) จึงวัดกับสีพื้นหน้า
    for (const name of statusNames) assert.ok(ratio(tokens[name], tokens["--paper"]) >= 3, `${theme}: ${name} on the page-coloured ring`);
    // 10 สีต่างกันจริง (ไม่มีคู่ไหนเหมือนกัน)
    assert.equal(new Set(tones.map((tone) => pal[tone])).size, tones.length, `${theme}: every tone differs`);
    // ดูออกในพริบตา (CIEDE2000): 8 สีแรก (หน้าจอส่วนใหญ่มีลูกค้าไม่เกิน 8 ราย) กับสีกลาง ≥ 15 · c8 c9 กับทุกสี ≥ 10
    const fills = tones.map((tone) => [tone, pal[tone]]);
    const extra = (tone) => tone === "--gantt-c8" || tone === "--gantt-c9";
    for (let i = 0; i < fills.length; i += 1) for (let j = i + 1; j < fills.length; j += 1) {
      const d = deltaE2000(fills[i][1], fills[j][1]);
      const need = extra(fills[i][0]) || extra(fills[j][0]) ? 10 : 15;
      assert.ok(d >= need, `${theme}: ${fills[i][0]} / ${fills[j][0]} too alike (ΔE00 ${d.toFixed(2)} < ${need})`);
    }
    // แท่งที่ทำไปมากแล้วยังไม่เหมือนลูกค้ารายอื่น: ส่วนที่ทำแล้วของแต่ละสี ห่างจากสีพื้นและส่วนที่ทำแล้วของสีอื่น (รวมสีกลาง) ≥ 10
    for (const a of tones) for (const b of tones) {
      if (a === b) continue;
      const toFill = deltaE2000(pal[`${a}-done`], pal[b]);
      assert.ok(toFill >= 10, `${theme}: ${a}-done / ${b} too alike (ΔE00 ${toFill.toFixed(2)})`);
      const toDone = deltaE2000(pal[`${a}-done`], pal[`${b}-done`]);
      assert.ok(toDone >= 10, `${theme}: ${a}-done / ${b}-done too alike (ΔE00 ${toDone.toFixed(2)})`);
    }
    // แท่งแคบไม่มีขอบในแท่ง: สีพื้นต้องแยกจากสีพื้นหน้า (ธีมมืด ≥ 2:1 ไม่เป็นก้อนดำ)
    if (theme === "dark") for (const tone of tones) assert.ok(ratio(pal[tone], tokens["--paper"]) >= 2, `dark ${tone} ${pal[tone]} on the page ${ratio(pal[tone], tokens["--paper"]).toFixed(2)}`);
  }
  // ผิวกระจก: สีที่เห็นจริง = สีลูกค้า 86% บนพื้นหน้า + แสงขาวไล่จากบน (--gantt-sheen) · ตัวอักษรยังอ่านออก และลูกค้ายังแยกกันได้
  const over = (under, top, alpha) => `#${[1, 3, 5].map((i) => Math.round(parseInt(under.slice(i, i + 2), 16) * (1 - alpha) + parseInt(top.slice(i, i + 2), 16) * alpha).toString(16).padStart(2, "0")).join("")}`;
  const sheens = [...css.matchAll(/--gantt-sheen: linear-gradient\(180deg, rgb\(255 255 255 \/ (\.\d+)\)/g)].map(([, alpha]) => Number(alpha));
  assert.equal(sheens.length, 2, "one sheen per theme");
  for (const [theme, tokens, pal, sheen] of [["light", light, lightPal, sheens[0]], ["dark", dark, darkPal, sheens[1]]]) {
    const glass = tones.map((tone) => over(tokens["--paper"], pal[tone], 0.86));
    const lit = [...glass, ...tones.map((tone) => pal[`${tone}-done`])].flatMap((shade) => [shade, over(shade, "#ffffff", sheen)]);
    for (const shade of lit) assert.ok(ratio(tokens["--ink"], shade) >= 4.5, `${theme}: text on glass ${shade} ${ratio(tokens["--ink"], shade).toFixed(2)}`);
    const seen = glass.map((shade) => over(shade, "#ffffff", sheen / 3));
    for (let i = 0; i < seen.length; i += 1) for (let j = i + 1; j < seen.length; j += 1) {
      const d = deltaE2000(seen[i], seen[j]);
      assert.ok(d >= ([8, 9].includes(i) || [8, 9].includes(j) ? 8 : 11), `${theme}: ${tones[i]} / ${tones[j]} too alike through the glass (ΔE00 ${d.toFixed(2)})`);
    }
  }
  // ขอบแดงของใบช้า (--gantt-late) เห็นชัดบนวงสีพื้นหน้า และไม่ใกล้สีลูกค้าใด
  const lateReds = [...css.matchAll(/--gantt-late: (#[0-9a-f]{6})/g)].map(([, hex]) => hex);
  assert.equal(lateReds.length, 2, "one late red per theme");
  for (const [tokens, pal, red] of [[light, lightPal, lateReds[0]], [dark, darkPal, lateReds[1]]]) {
    assert.ok(ratio(red, tokens["--paper"]) >= 3, `late edge ${red}`);
    for (let i = 0; i < G.CUSTOMER_TONES; i += 1) assert.ok(hueGap(hslHue(red), hslHue(pal[`--gantt-c${i}`])) >= 25, `late edge / c${i}`);
  }
  // เบลอจริงเฉพาะผิวที่ลอยทับแท่ง (ไม่ใส่กับแท่ง) และมีทางทึบเมื่อเครื่องไม่รองรับหรือผู้ใช้ลดความโปร่งใส
  const blurred = css.split("\n").filter((row) => row.includes("backdrop-filter: blur(") && row.includes(".gantt"));
  const glass = css.slice(css.indexOf("@supports (color: color-mix(in srgb, red 50%, blue)) and ((backdrop-filter: blur(1px))")).split("\n}")[0];
  assert.ok(blurred.length >= 4 && blurred.every((row) => glass.includes(row)), "every blur rule is inside the @supports block");
  assert.ok(blurred.every((row) => !/gantt-bar|gantt-fill/.test(row)), "no blur on bars");
  // Safari / Firefox ไม่รู้จัก prefers-reduced-transparency: ถ้าครอบด้วย not (...) กระจกหายทั้งก้อน จึงเปิดก่อนแล้วคืนพื้นทึบทีหลัง
  assert.match(glass, /^@supports[^{]*\{\s*@media screen \{/);
  assert.doesNotMatch(css, /@media[^{]*not \(prefers-reduced-transparency/);
  const [frosted, solid] = glass.split("@media screen and (prefers-reduced-transparency: reduce)");
  assert.ok(blurred.every((row) => frosted.includes(row)));
  for (const name of ["head", "side", "pop"]) { assert.match(frosted, new RegExp(`--glass-${name}: \\d\\d%`)); assert.match(solid, new RegExp(`--glass-${name}: 100%`)); }
  assert.match(solid, /-webkit-backdrop-filter: none; backdrop-filter: none/);
  // ทุกผิวที่เบลอต้องตอบการลดความโปร่งใส: ทึบด้วยตัวแปร (ไม่ใช่ตัวเลขตายตัว) ปิดเบลอ และคืนปลายจางของคอลัมน์
  const surfaces = [".gantt-head::before", ".gantt-corner", ".gantt.is-overview .gantt-row > .gantt-label.is-band", ":is(.gantt-popup, .gantt-legend, .gantt-more > .gantt-tools)"];
  const off = solid.split("\n").find((row) => row.includes("backdrop-filter: none"));
  for (const name of surfaces) {
    const row = frosted.split("\n").find((line) => line.startsWith(`    ${name} {`));
    assert.match(row, /var\(--paper\) var\(--glass-(head|side|pop)\), transparent\).*-webkit-backdrop-filter: blur\([^v]*; backdrop-filter: blur\(/, name);
    assert.ok(off.includes(name), `${name} turns its blur off`);
  }
  assert.equal(blurred.length, surfaces.length, "every blurred surface is listed above");
  assert.match(solid, /\.gantt-edge \{ visibility: visible; \}/);
  assert.match(frosted, /\.gantt-row:nth-child\(even\) > \.gantt-label\.is-band \{[^}]*var\(--primary\) 5%[^}]*var\(--glass-side\)/);
  // แท่งแคบ: สีพื้น = สีลูกค้าเดิม (เห็นส่วนที่ทำแล้ว) มีขอบบางที่เข้มกว่าพื้นหน้าพอให้เห็นในธีมสว่าง
  assert.match(css, /\.gantt-bar\.is-thin \{ --gantt-ring: inset 0 0 0 1px var\(--gs\); background: var\(--gantt-sheen\), var\(--gc\); \}/);
  assert.doesNotMatch(css, /\.gantt-bar\.is-thin[^{}]*\{[^}]*background:[^}]*var\(--gc-done\)/);
  const edgeMix = Number(css.match(/--gs: color-mix\(in srgb, var\(--gc-done\) (\d+)%, var\(--gc\)\)/)[1]) / 100;
  for (const tone of tones) { const edge = over(lightPal[tone], lightPal[`${tone}-done`], edgeMix); assert.ok(ratio(edge, light["--paper"]) >= 1.5, `thin edge ${tone} ${ratio(edge, light["--paper"]).toFixed(2)}`); }
  // สีพื้นและส่วนที่ทำแล้วห่างจากสีช้า เสี่ยง เสร็จ ของทั้งสองธีม ≥ 25° บนวงสี HSL (ใบยังไม่เริ่มบนพื้นเขียวไม่ดูเหมือนเสร็จ) · ฟ้า น้ำเงิน คราม ใช้ได้
  const statusHues = [light, dark].flatMap((tokens) => ["--warning", "--danger", "--success"].map((name) => [name, hslHue(tokens[name])]));
  for (const pal of [lightPal, darkPal]) for (let i = 0; i < G.CUSTOMER_TONES; i += 1) for (const shade of [`--gantt-c${i}`, `--gantt-c${i}-done`]) {
    for (const [name, hue] of statusHues) assert.ok(hueGap(hslHue(pal[shade]), hue) >= 25, `${shade} ${pal[shade]} is ${hueGap(hslHue(pal[shade]), hue).toFixed(1)}° from ${name}`);
  }
  // ชมพู / บานเย็น (HSL 285–345 · ม่วงต่ำกว่านั้น) ไม่เกินหนึ่งสีใน 8 สีแรก
  const pink = (hex) => { const hue = hslHue(hex); return hue >= 285 && hue <= 345; };
  const pinks = Array.from({ length: 8 }, (_, i) => `--gantt-c${i}`).filter((tone) => pink(lightPal[tone]) || pink(darkPal[tone]));
  assert.ok(pinks.length <= 1, `pinks among c0–c7: ${pinks}`);
  assert.match(css, /\.gantt-fill \{ position: absolute; top: 1px; bottom: 1px; left: 1px; max-width: calc\(100% - 2px\);/, "the finished share sits inside the ring, never against the edge");
});

test("bar edge: red means one thing, an order that will be late to the warehouse; every other bar has its own customer colour, deeper; queue wait, overload, due lines and holidays are not red", () => {
  const css = fs.readFileSync("styles.css", "utf8");
  assert.match(css, /\.gantt-bar\.is-order-late \{ --gs: var\(--gantt-late\); --gantt-ring: inset 0 0 0 1px var\(--paper\); \}/);
  assert.doesNotMatch(css, /\.gantt-bar(\.is-\w+)*\.is-(late|risk|progress|todo|done)\b[^{]*\{/, "no bar rule by state");
  const lineOf = (start) => { const line = css.split(/\r?\n/).find((text) => text.startsWith(start)); assert.ok(line, start); return line; };
  for (const start of [".gantt-day.is-sun {", ".gantt-due {", ".gantt-whdue {", ".gantt-mark.is-urgent {", ".gantt-over-wk {", ".gantt-cap-bottleneck {", ".gantt-cap-cell.is-over {", ".gantt-cap-table tr.is-bottleneck .gantt-cap-lane {"]) assert.doesNotMatch(lineOf(start), /--danger/, `${start} is not red`);
  assert.match(css, /\.gantt-chip \{ --gs: var\(--quiet\); \}/);
  for (const [state, token] of [["progress", "primary"], ["done", "success"], ["risk", "warning"], ["late", "danger"]]) assert.ok(css.includes(`.gantt-chip.is-${state} { --gs: var(--${token}); }`), state);
  assert.match(css, /\.gantt-bar \{ --gc: var\(--gantt-cn\); --gc-done: var\(--gantt-cn-done\); --gs: color-mix\(in srgb, var\(--gc-done\) 72%, var\(--gc\)\);[^}]*background: var\(--gantt-sheen\), color-mix\(in srgb, var\(--gc\) 86%, transparent\); border: 2px solid var\(--gs\);[^}]*box-shadow: var\(--gantt-ring\),/);
  for (const rule of [/\.gantt-bar:hover \{ box-shadow: var\(--gantt-ring\),/, /\.gantt-bar:focus-visible \{[^}]*box-shadow: var\(--gantt-ring\),/, /\.gantt-bar\.is-span \{[^}]*box-shadow: var\(--gantt-ring\); \}/]) assert.match(css, rule, "hover, focus and the whole-order bar keep the inner ring");
  assert.match(css, /\.gantt-fill \{[^}]*background: var\(--gantt-sheen\), var\(--gc-done\); \}/, "finished share = deeper customer shade");
  assert.doesNotMatch(css, /\.gantt-bar\.is-(progress|done|risk|late) \{ --gb/, "no per-state fill rules");
  assert.doesNotMatch(css, /\.gantt-bar[^{]*\{[^}]*--gb\b/, "bars no longer use --gb");
  assert.match(css, /\.gantt \.gantt-chip \.gantt-dot \{ width: 12px; height: 10px; border-radius: 3px; background: var\(--paper\); box-shadow: inset 0 0 0 2\.5px var\(--gs\); \}/, "chip swatch = a small ring in the state colour (12 × 10: the six chips fit at 1280 px with three-digit counts)");
  assert.match(css, /@container gantt-bar \(min-width: 700px\) and \(max-width: 1239px\) \{[\s\S]{0,400}?\.gantt-chips \{ gap: 3px; \}\s*\.gantt \.gantt-chip \{ gap: 3px; padding: 0 5px; \}/, "the compact toolbar tightens the chips");
  assert.doesNotMatch(css, /\.gantt-chip\.active \.gantt-dot/, "the ring stays a ring when the chip is on (the chip itself shows on/off)");
  // พักงาน = เส้นจุดนอกขอบ (เว้นช่อง) สีตัวอักษร ไม่ใช่สีสถานะ · กรอบแผนก่อนลองจัดเป็นเส้นทึบบาง · ปลายที่ถูกตัดจาง ไม่ใช่เส้นประ
  assert.match(css, /\.gantt-bar\.is-hold \{ outline: 2px dotted var\(--ink\); outline-offset: 2px; \}/);
  assert.match(css, /\.gantt-ghost \{[^}]*border: 1px solid /);
  assert.doesNotMatch(css.match(/\.gantt-bar\.is-cut-start::before, \.gantt-bar\.is-cut-end::after \{[^}]*\}/)[0], /dashed|repeating/);
  assert.match(css, /\.gantt-bar\.is-cut-start::before, \.gantt-bar\.is-cut-end::after \{[^}]*width: min\(12px, 50%\);/, "the cut fade never covers more than half a (6 px) bar");
  assert.match(css, /\.gantt-edge \{[^}]*width: min\(12px, 50%\);[^}]*margin-left: max\(-12px, -50%\);/, "the sticky fade at the name column too, and it still takes no room");
  const { html } = G.render(rawCtx("", fixtureData(3)), { dept: null });
  assert.match(html, /class="filter gantt-chip is-late( active)?"[^>]*><i class="gantt-dot" aria-hidden="true"><\/i>/);
  for (const state of ["risk", "progress", "todo", "done"]) assert.doesNotMatch(html, new RegExp(`class="filter gantt-chip is-${state}( active)?"[^>]*><i`), `${state}: no border sample, the bars have no such border`);
  // แถวของใบ: ขอบแดงบนทุกแท่งที่ยังไม่เสร็จของใบที่ช้า ไม่มีบนใบที่ทัน
  const rows = G.rowsHtml(model("gv=order&st=late,risk,progress,todo,done"), OV_LAYOUT(), LABELS, () => true);
  const bars = [...rows.matchAll(/class="gantt-bar ([^"]*)" data-gantt-bar="(?:order|agg)" data-id="([^"]+)"/g)];
  assert.ok(bars.length > 5);
  for (const [, cls, id] of bars) assert.equal(cls.includes("is-order-late"), id === "PI-A" && !/\bis-done\b/.test(cls), `${id}: ${cls}`);
});

test("legend wording: fill = customer (where the name is depends on the view), red edge = late order, dashed edge = estimate, deeper start = done (department view only); each once", () => {
  const range = G.rangeOf({ start: NOW - 3 * DAY, end: NOW + 30 * DAY }, NOW);
  const textOf = (id) => G.LEGEND_ITEMS.find((item) => item.id === id).text;
  assert.equal(textOf("customer"), "สีพื้น = ลูกค้า (ชื่ออยู่บนแท่งหรือข้างแท่ง)");
  assert.equal(textOf("customer-side"), "สีพื้น = ลูกค้า (ชื่ออยู่ในคอลัมน์ซ้าย)");
  assert.equal(textOf("late"), "ขอบแดง = ใบที่จะช้ากว่ากำหนดส่งเข้าคลัง");
  assert.equal(textOf("over"), "แถบกรมท่า = สัปดาห์ที่งานเกินกำลัง (8 สัปดาห์ข้างหน้า)");
  assert.equal(textOf("estimate"), "ขอบเส้นประ = ประมาณจากค่าตั้งต้น");
  assert.equal(textOf("done"), "ต้นแท่งสีเข้ม = ทำไปแล้ว");
  const html = G.legendHtml(G.legendMarks(overviewModel("st=late,risk,progress,todo,done"), { view: "overview", range, holidays: new Set(), now: NOW }));
  assert.match(html, /<span class="gantt-bar is-todo is-order-late is-cust-6"><\/span>/);
  assert.match(html, /<span class="gantt-key is-customer" aria-hidden="true">(<span class="gantt-key-mini"><span class="gantt-bar is-todo is-cust-\d"><\/span><\/span>){3}<\/span>/, "three customer fills with one edge colour");
  const dept = G.legendHtml(G.legendMarks(model("st=late,risk,progress,todo,done"), { view: "dept", range, holidays: new Set(), now: NOW }));
  assert.match(dept, /<span class="gantt-bar is-progress is-cust-\d"><span class="gantt-fill" style="width:45%"><\/span><\/span>/);
  assert.doesNotMatch(html, /ต้นแท่งสีเข้ม/);
  for (const text of ["สีพื้น = ลูกค้า", "ขอบแดง", "ขอบเส้นประ"]) assert.equal(html.split(text).length - 1, 1, `${text} once`);
  assert.doesNotMatch(html, /ลูกค้า เอ|ลูกค้า บี/, "no list of customers");
});

test("narrow bars (< THIN_BAR_PX, from the drawn width): no edge inside, a late order is an outer red ring with a page-coloured gap, the whole bar shows the customer colour; never an inside label", () => {
  const css = fs.readFileSync("styles.css", "utf8");
  assert.equal(G.THIN_BAR_PX, 18);
  assert.match(css, /\.gantt-bar\.is-thin \{ border-width: 0; border-radius: 3px; \}/);
  assert.match(css, /\.gantt-bar\.is-thin\.is-order-late \{ --gantt-ring: 0 0 0 1px var\(--paper\), 0 0 0 2\.5px var\(--gs\); \}/, "late order = outer red ring after a 1 px page-coloured gap (kept by hover and focus, which reuse --gantt-ring)");
  assert.match(css, /\.gantt \.gantt-bar\.is-thin:is\(\.is-hold, :focus-visible\) \{ outline-offset: 4px; \}/, "the hold and focus outlines sit outside the status ring");
  assert.match(css, /\.gantt \.gantt-bar\.is-thin:hover \{ --gantt-ring: 0 0 0 1px var\(--paper\), 0 0 0 3px var\(--gs\); \}/, "hover thickens the ring (the usual hover glow hides under it)");
  assert.match(css, /\.gantt-bar\.is-thin\.is-cut-start \{ clip-path: inset\(-8px -8px -8px 0\); \}/, "no ring on the cut side");
  assert.match(css, /\.gantt-bar\.is-thin\.is-cut-end \{ clip-path: inset\(-8px 0 -8px -8px\); \}/);
  assert.match(css, /\.gantt-bar\.is-thin\.is-cut-start\.is-cut-end \{ clip-path: inset\(-8px 0\); \}/);
  assert.match(css, /\.gantt-bar\.is-thin > \.gantt-fill \{ top: 0; bottom: 0; left: 0; max-width: 100%; \}/);
  // ลำดับ: is-thin หลัง is-span (แถบทั้งใบที่แคบก็บาง) และก่อนปลายที่ถูกตัด (ด้านที่ตัดยังไม่มีขอบ)
  assert.ok(css.indexOf(".gantt-bar.is-span {") < css.indexOf(".gantt-bar.is-thin {") && css.indexOf(".gantt-bar.is-thin {") < css.indexOf(".gantt-bar.is-cut-start {"));
  const layout = { ...OV_LAYOUT(), zoom: "week", dayPx: 10 }; // ซูมสัปดาห์: งานหนึ่งวัน = 10 px
  const html = G.rowsHtml(model("st=late,risk,progress,todo,done"), layout, LABELS, () => true);
  const bars = [...html.matchAll(/<span class="gantt-bar-wrap" style="left:[\d.]+px;width:([\d.]+)px[^"]*"><button type="button" class="gantt-bar ([^"]*)"/g)];
  assert.ok(bars.some(([, w]) => Number(w) < 18) && bars.some(([, w]) => Number(w) >= 18), "the fixture draws both kinds");
  for (const [, w, cls] of bars) assert.equal(/\bis-thin\b/.test(cls), Number(w) < 18, `width ${w}: ${cls}`);
  // ป้ายไม่อยู่ในแท่งแคบ: ที่ในแท่ง = กว้าง − 18 < 0
  for (let width = G.MIN_BAR_PX; width < G.THIN_BAR_PX; width += 1) assert.notEqual(G.placeLabel(["ก"], { left: 100, width }, 600).place, "in", `${width} px`);
});

// ---------- ภาพรวมแบบโปร่ง: บรรทัดละเครื่อง · แผนกที่ซ่อน · งานเกินกำลัง · เหตุที่ช้า ----------
const lineStage = (id, orderId, laneId, unit, from, to, extra = {}) => stage({ id, jobId: id, orderId, dept: "GR", laneId, unit, plannedStart: NOW + from * DAY, workStart: NOW + from * DAY, readyAt: NOW, plannedFinish: NOW + to * DAY, state: "todo", ...extra });
function lanedFixture() {
  const base = fixture();
  const lanes = [{ id: "GR:g1", dept: "GR", name: "กลุ่มใหญ่", units: 2, virtual: false }, { id: "GR:g2", dept: "GR", name: "กลุ่มเล็ก", units: 1, virtual: false }];
  const mine = [
    lineStage("l1", "PI-A", "GR:g1", 1, 0, 2), lineStage("l2", "PI-A", "GR:g1", 1, 2, 4), lineStage("l3", "PI-B", "GR:g1", 1, 4, 6), lineStage("l4", "PI-A", "GR:g1", 1, 6, 8),
    lineStage("l5", "PI-B", "GR:g1", 2, 0, 3), lineStage("l6", "PI-B", "GR:g2", 1, 1, 2), lineStage("l7", "PI-B", "GR:none", null, 1, 3, { hold: true }),
  ];
  const stages = [...base.stages.filter((item) => item.dept !== "GR"), ...mine];
  return { ...base, stages, lanes, byDept: { ...base.byDept, GR: mine.map((item) => item.id) } };
}
test("overview of a department with machine groups: one line per machine in lane order, neighbouring jobs of one order merge, another order between them keeps two bars, held jobs go last; each bar has its own key", () => {
  const m = G.buildModel({ result: lanedFixture(), items: ITEMS, labels: LABELS, filters: rawFilters("gd=GR") });
  const [gr] = m.groups;
  assert.equal(gr.laned, true);
  assert.deepEqual(gr.lines.map((line) => line.name), ["กลุ่มใหญ่ 1", "กลุ่มใหญ่ 2", "กลุ่มเล็ก", "พักงาน"]);
  assert.deepEqual(gr.lines[0].rows.map((row) => [row.orderId, row.stages.map((item) => item.id)]), [["PI-A", ["l1", "l2"]], ["PI-B", ["l3"]], ["PI-A", ["l4"]]]);
  const keys = gr.rows.map((row) => row.key);
  assert.equal(new Set(keys).size, keys.length, "every bar can be told apart");
  // ค้นหา PI-A: ช่วงที่มี PI-B คั่นยังเป็นสองแท่ง (ไม่รวมเป็นแท่งยาวทับช่วงของใบอื่น)
  const found = G.buildModel({ result: lanedFixture(), items: ITEMS, labels: LABELS, filters: rawFilters("gd=GR&q=PI-A") });
  assert.deepEqual(found.groups[0].lines[0].rows.map((row) => row.stages.length), [2, 1]);
  const layout = OV_LAYOUT();
  assert.equal(G.bandLayout({ dept: "GR", rows: gr.lines[0].rows }, m, layout, { machine: true }).count, 1, "jobs that touch stay on the machine's one line");
  const html = G.rowsHtml(m, layout, LABELS, () => true);
  assert.equal((html.match(/class="gantt-line-name"/g) ?? []).length, 4);
  assert.equal((html.match(/class="gantt-line"/g) ?? []).length, 4);
  for (const key of keys) assert.equal(html.split(`data-key="${key}"`).length - 1, 1, key);
  assert.match(html, /<span class="gantt-band-name sr-only">/, "the lines carry the machine names; the department name stays readable");
});

test("overview hides the departments without a queue (ST SR QA WH) by default: a button shows and hides them, choosing one always shows it, the shortage filter too; late orders left only there are announced", () => {
  assert.deepEqual(G.auxDepts(), ["ST", "SR", "QA", "WH"]);
  const page = (query, data = fixtureData(3)) => G.render(rawCtx(query, data), { dept: null }).html;
  const closed = page("");
  assert.match(closed, /<button [^>]*data-gantt-aux data-gantt-go="#\/pp\?p=gantt&amp;gx=1"[^>]*><span class="gantt-aux-word">แสดง<\/span><span class="gantt-aux-sign">\+<\/span> ST SR QA WH<\/button>/);
  assert.doesNotMatch(closed, /data-gantt-band="(ST|SR|QA|WH)"/);
  const open = page("gx=1");
  assert.match(open, /<button [^>]*data-gantt-aux data-gantt-go="#\/pp\?p=gantt"[^>]*><span class="gantt-aux-word">ซ่อน<\/span><span class="gantt-aux-sign">−<\/span> ST SR QA WH<\/button>/);
  assert.match(open, /data-gantt-band="WH"/);
  const wh = page("gd=WH");
  assert.match(wh, /data-gantt-band="WH"/, "picking WH shows WH without the button");
  assert.doesNotMatch(wh, /data-gantt-aux/);
  for (const query of ["gv=dept", "gv=order", "gv=capacity"]) assert.doesNotMatch(page(query), /data-gantt-aux/, query);
  assert.match(page("gv=dept"), /data-gantt-group="dept:WH"/, "the other views are unchanged");
  // PI-A ช้า แต่เหลืองานเฉพาะในแผนกที่ซ่อน
  const base = fixture();
  const left = { ...base, stages: base.stages.map((item) => (item.orderId === "PI-A" && !["QA", "WH"].includes(item.dept) ? { ...item, done: true, state: "done" } : item)) };
  const m = G.buildModel({ result: left, items: ITEMS, labels: LABELS, filters: rawFilters("") });
  assert.equal(m.counts.late, 1, "the chip still counts the order");
  assert.equal(m.hidden.late, 1, "…and the button says where it is");
  assert.equal(overviewModel().hidden.late, 0);
  assert.ok(G.buildModel({ result: left, items: ITEMS, labels: LABELS, filters: rawFilters("gs=1") }).hidden.depts.length === 0, "the shortage filter hides nothing");
});

test("overload in the timeline: only weeks above capacity, the amount over (not the load), 'ประมาณ' when the load is estimated; a link to the capacity view; nothing for a normal week", () => {
  const week = 7 * DAY;
  const load = { weeks: [{ start: NOW, end: NOW + week }, { start: NOW + week, end: NOW + 2 * week }, { start: NOW + 2 * week, end: NOW + 3 * week }], rows: [
    { laneId: "GR:all", cells: [{ pct: 162, loadHours: 77.8, availableHours: 48, stageIds: ["s1"] }, { pct: 100, loadHours: 48, availableHours: 48, stageIds: [] }, { pct: null, loadHours: 5, availableHours: 0, stageIds: ["s2"] }] },
    { laneId: "PT:all", cells: [{ pct: 80, loadHours: 40, availableHours: 48, stageIds: [] }, { pct: null, loadHours: 0, availableHours: 0, stageIds: [] }, { pct: 100.3, loadHours: 48.1, availableHours: 48, stageIds: [] }] },
  ] };
  const over = G.overloadWeeks(load, { stages: [{ id: "s1", source: "fallback" }, { id: "s2", source: "standard" }] });
  assert.deepEqual([...over.keys()], ["GR:all"], "at or under capacity (or under 1% over): nothing");
  assert.deepEqual(over.get("GR:all").map((item) => [item.over, item.estimate]), [[62, true], [null, false]]);
  const layout = { ...OV_LAYOUT(), over, overHref: (dept) => `#/pp?p=gantt&gv=capacity&gd=${dept}` };
  const html = G.rowsHtml(overviewModel("gd=GR"), layout, LABELS, () => true);
  assert.equal((html.match(/class="gantt-over-wk"/g) ?? []).length, 2);
  assert.match(html, /data-gantt-go="#\/pp\?p=gantt&amp;gv=capacity&amp;gd=GR"[^>]*aria-label="GR สัปดาห์ [^"]*งานเกินกำลังประมาณ 62% \(งาน 78 ชม\. กำลัง 48 ชม\.\)[^"]*"[^>]*><span>งานเกินกำลังประมาณ 62%<\/span>/);
  assert.match(html, /<span>งานเกินกำลัง 5 ชม\.<\/span>/, "a week with no capacity says the hours");
  assert.doesNotMatch(html, /162%/);
  assert.match(G.rowsHtml(overviewModel("gd=GR"), { ...layout, zoom: "week", dayPx: 11 }, LABELS, () => true), /<span>เกิน ~62%<\/span>/, "short in the week zoom");
  assert.match(G.rowsHtml(model("gd=GR"), layout, LABELS, () => true), /class="gantt-row is-group"[\s\S]*?gantt-over-wk/, "ตามแผนก: in the group head, no extra row");
  assert.doesNotMatch(G.rowsHtml(model("gv=order"), layout, LABELS, () => true), /gantt-over/);
  assert.doesNotMatch(G.rowsHtml(overviewModel("gd=PT"), layout, LABELS, () => true), /gantt-over/);
});

test("overview without machine groups: a long back-to-back queue keeps a readable customer name on every bar, day and week zoom", () => {
  const m = overviewModel();
  const seed = m.groups.find((group) => group.dept === "GR").rows[0];
  for (const count of [20, 60]) {
    const orders = Array.from({ length: count }, (_, index) => ({ id: `Q${index}`, no: `Q-${index}`, customer: index % 2 ? "ลูกค้าสาธิต ออสเตรเลีย" : "บริษัท สาธิตชิ้นส่วนยานยนต์ จำกัด" }));
    const rows = orders.map((order, index) => ({ ...seed, id: order.id, orderId: order.id, start: NOW + index * 2 * DAY, finish: NOW + (index + 1) * 2 * DAY, actualStart: null, actualFinish: null, short: [], source: "fallback" }));
    for (const [zoom, dayPx] of [["day", 36], ["week", 11]]) {
      const layout = { ...OV_LAYOUT(), range: G.rangeOf({ start: NOW - 3 * DAY, end: NOW + (count * 2 + 20) * DAY }, NOW), zoom, dayPx };
      const { items, count: lanes } = G.bandLayout({ dept: "GR", rows }, { ...m, orderById: new Map(orders.map((order) => [order.id, order])) }, layout);
      assert.deepEqual(items.filter((item) => item.label.place === "none" || item.label.width < 60).map((item) => item.row.id), [], `${count} ${zoom}`);
      assert.ok(lanes <= 7, `${count} ${zoom}: ${lanes} lanes`);
    }
  }
});

test("overview without machine groups: narrow bars of late orders and a bar at the right edge keep their name too", () => {
  const m = overviewModel();
  const seed = m.groups.find((group) => group.dept === "GR").rows[0];
  const names = (count, days, customer, orderLate, end) => {
    const orders = Array.from({ length: count }, (_, index) => ({ id: `Q${index}`, no: `Q-${index}`, customer }));
    const rows = orders.map((order, index) => ({ ...seed, id: order.id, orderId: order.id, orderLate, start: NOW + index * days * DAY, finish: NOW + (index + 1) * days * DAY, actualStart: null, actualFinish: null, short: [], source: "fallback" }));
    return ["day", "week"].map((zoom) => {
      const layout = { ...OV_LAYOUT(), range: G.rangeOf({ start: NOW - 3 * DAY, end: NOW + end * DAY }, NOW), zoom, dayPx: zoom === "day" ? 36 : 11 };
      if (end === count * days) layout.range = { ...layout.range, days: Math.ceil((NOW + end * DAY - layout.range.start) / DAY) }; // แท่งสุดท้ายชิดขอบขวาของแผนผัง
      return G.bandLayout({ dept: "GR", rows }, { ...m, orderById: new Map(orders.map((order) => [order.id, order])) }, layout).items.filter((item) => item.label.place === "none").length;
    });
  };
  assert.deepEqual(names(40, 0.25, "ลูกค้าสาธิต ออสเตรเลีย", true, 40), [0, 0]);
  assert.deepEqual(names(20, 1, "ABC", false, 20), [0, 0]);
  assert.deepEqual(names(20, 1, "ABC", true, 20), [0, 0]);
});

test("clipped name beside a bar goes before or past the due mark, never over it", () => {
  const long = ["Mitsubishi Electric Automation Thailand"];
  const place = (geometry, avoid, total = 400) => G.placeLabel(long, geometry, total, { zoom: "week", avoid, clip: true });
  const after = place({ left: 100, width: 11 }, { from: 115, to: 133 });
  assert.equal(after.place, "right");
  assert.ok(after.x >= 133 && after.width >= 64);
  const over = place({ left: 100, width: 11 }, { from: 300, to: 318 });
  assert.ok(over.place === "right" && over.x + over.width <= 300);
  const before = place({ left: 380, width: 11 }, { from: 350, to: 368 });
  assert.ok(before.place === "left" && before.x + before.width <= 350);
});

test("a named queue is the order's own: moving the job to the front of that queue helps, and the days never exceed its wait there", () => {
  const base = Date.parse("2026-12-01T09:00:00+07:00");
  const iso = (days) => new Date(base + days * DAY).toISOString();
  let seed = 5;
  const pick = (limit) => { seed = (seed * 48271) % 2147483647; return seed % limit; };
  let named = 0;
  let helped = 0;
  for (let round = 0; round < 250; round += 1) {
    const orders = [];
    const jobs = [];
    const plan = [];
    for (let o = 0; o < 2 + pick(5); o += 1) {
      orders.push({ id: `O${o}`, whDue: iso(2 + pick(25)), status: "released" });
      for (const dept of ["RB", "GR", "PT", "BG", "PK"]) {
        if (!pick(3)) continue;
        const id = `${o}${dept}`;
        jobs.push({ id, orderId: `O${o}`, dept, itemCode: dept, name: "x", kind: "SE", uom: "pcs", qtyPlanned: 100, qtyDone: 0, qtyReject: 0, status: "queued", createdAt: iso(-3), reports: [] });
        plan.push({ jobId: id, dept, rank: 10 + pick(50), manualDays: 1 + pick(8) });
      }
    }
    const input = { now: base, holidays: [], orders, jobs, plan, fallbackDays: {} };
    const result = P.buildSchedule(input);
    for (const order of result.orders) {
      const cause = P.delayCause(result, input, order.id);
      if (cause?.cause !== "queue") continue;
      named += 1;
      const id = `${order.id.slice(1)}${cause.dept}`;
      const stage = result.stages.find((row) => row.id === id);
      const front = P.buildSchedule({ ...input, plan: plan.map((row) => (row.jobId === id ? { ...row, rank: 1 } : row)) }).orders.find((row) => row.id === order.id);
      if (front.finish < order.finish) helped += 1;
      // วันปฏิทิน: วันหยุดคร่อมได้ถึง 2 วัน
      assert.ok(cause.days <= (stage.workStart - stage.readyAt) / DAY + 2, `${round} ${id}: ${cause.days} days`);
    }
  }
  // ย้ายไปหัวคิวดันใบอื่นไปด้วย จึงมีส่วนน้อยมากที่ไม่ช่วย แม้ใบนี้รอที่แผนกนั้นจริง
  assert.ok(named > 100 && helped / named > 0.95, `${helped} of ${named}`);
});

test("why an order is late: one sentence from the engine's own queue, no cause is made up, and no date changes", () => {
  const base = Date.parse("2026-12-01T09:00:00+07:00");
  const iso = (days) => new Date(base + days * DAY).toISOString();
  const job = (id, orderId, extra = {}) => ({ id, orderId, dept: "GR", itemCode: "X", name: "X", kind: "SE", uom: "pcs", qtyPlanned: 100, qtyDone: 0, qtyReject: 0, status: "queued", dueAt: iso(30), createdAt: iso(-3), reports: [], ...extra });
  const plan = (rows) => rows.map(([jobId, rank, extra]) => ({ jobId, dept: "GR", rank, ...extra }));
  const input = (whDue, jobs, plans, extra = {}) => ({ now: base, holidays: [], orders: [{ id: "A", customer: "เอ", whDue: iso(whDue), status: "released" }, { id: "B", customer: "บี", whDue: iso(60), status: "released" }, { id: "C", customer: "ซี", whDue: iso(60), status: "released" }], jobs, plan: plans, fallbackDays: { GR: 3 }, ...extra });
  const run = (value) => { const result = P.buildSchedule(value); return { result, cause: P.delayCause(result, value, "A") }; };

  // รอคิว: B สามงานอยู่ก่อน
  const queued = input(5, [job("b1", "B"), job("b2", "B"), job("b3", "B"), job("a1", "A")], plan([["b1", 1], ["b2", 2], ["b3", 3], ["a1", 4]]));
  const before = JSON.stringify(queued);
  const { result, cause } = run(queued);
  assert.equal(result.orders.find((order) => order.id === "A").late, true);
  assert.equal(cause.cause, "queue");
  assert.equal(cause.dept, "GR");
  assert.equal(JSON.stringify(queued), before, "the input is not touched");
  assert.deepEqual(P.buildSchedule(queued).orders, result.orders, "the schedule is not touched");
  assert.match(G.delaySentence(cause), /^ช้า \d+ วัน เพราะรอคิว GR \d+ วัน$/);
  assert.equal(P.delayCause(result, queued, "B"), null, "on time = no sentence");
  assert.equal(P.delayCause(result, queued, "nobody"), null);

  // เริ่มได้ไม่ก่อน
  const held = run(input(5, [job("a1", "A")], plan([["a1", 1, { startNotBefore: "2026-12-14" }]])));
  assert.equal(held.cause.cause, "start");
  assert.match(G.delaySentence(held.cause), /^ช้า \d+ วัน เพราะตั้งให้ GR เริ่มได้ไม่ก่อน 14 ธ\.ค\. 2569$/);

  // งานของใบเอง: ไม่มีคิว ไม่มีข้อจำกัด
  const own = run(input(1, [job("a1", "A")], plan([["a1", 1]])));
  assert.equal(own.cause.cause, "work");
  assert.match(G.delaySentence(own.cause), /^ช้า \d+ วัน เพราะงานที่เหลือใช้เวลาเกินกำหนด แม้ไม่ต้องรอคิว$/);

  // แผนกปลายทางรอเครื่องอยู่แล้ว: การรอของแผนกก่อนหน้าไม่เลื่อนวันเสร็จ จึงไม่ใช่เหตุ
  const far = (days) => ({ manualDays: days });
  const two = (withB) => input(3, [...(withB ? [job("bGR", "B")] : []), job("aGR", "A"), job("cPK", "C", { dept: "PK", itemCode: "Y" }), job("aPK", "A", { dept: "PK", itemCode: "Y" })], [
    ...(withB ? [{ jobId: "bGR", dept: "GR", rank: 1, ...far(4) }] : []), { jobId: "aGR", dept: "GR", rank: 2, ...far(1) },
    { jobId: "cPK", dept: "PK", rank: 1, ...far(25) }, { jobId: "aPK", dept: "PK", rank: 2, ...far(1) },
  ], { fallbackDays: { GR: 1, PK: 1 } });
  const both = run(two(true));
  const finishA = (value) => value.result.orders.find((order) => order.id === "A").finish;
  assert.equal(finishA(run(two(false))), finishA(both), "without B's GR job, A finishes at the same time");
  assert.equal(both.cause.dept, "PK", "so only PK is the cause");
  assert.match(G.delaySentence(both.cause), /^ช้า \d+ วัน เพราะรอคิว PK \d+ วัน$/);
  // แผนกที่ระบุต้องเป็นแผนกที่เอาคิวออกแล้ววันเสร็จเร็วขึ้นจริง
  const queueOf = (list, due) => {
    const jobs = list.map(([id, orderId, dept, , extra]) => job(id, orderId, { dept, itemCode: dept, ...extra }));
    const plans = list.map(([jobId, , dept, days], index) => ({ jobId, dept, rank: index + 1, manualDays: days }));
    return input(due, jobs, plans, { fallbackDays: { GR: 1, PT: 1, PK: 1 } });
  };
  const without = (value, dept) => P.buildSchedule({ ...value, jobs: value.jobs.filter((row) => row.dept !== dept || row.orderId === "A") }).orders.find((order) => order.id === "A").finish;
  // รองานของใบเดียวกันคร่อมวันหยุด ไม่ใช่รอคิว: PK ไม่มีงานของใบอื่น
  const sibling = run(queueOf([["b1", "B", "GR", 2], ["a1", "A", "GR", 2], ["a2", "A", "PK", 1], ["a3", "A", "PK", 1]], 4));
  assert.equal(sibling.cause.dept, "GR");
  // ปลายทางติดเครื่องอยู่แล้ว: เอาคิว GR ออกอย่างเดียววันเสร็จไม่ขยับ
  const busy = queueOf([["b1", "B", "GR", 2], ["b2", "B", "PK", 5, { status: "in_progress" }], ["a1", "A", "GR", 3], ["a2", "A", "PK", 1]], 4);
  assert.equal(without(busy, "GR"), finishA(run(busy)));
  assert.notEqual(run(busy).cause.dept, "GR");
  // สองสายเสร็จพร้อมกัน: ไม่มีแผนกเดียวที่เป็นเหตุ
  const tie = queueOf([["b1", "B", "GR", 5], ["b2", "B", "PT", 2], ["a1", "A", "GR", 3], ["a2", "A", "PT", 6], ["a3", "A", "PK", 1]], 7);
  assert.equal(without(tie, "GR"), finishA(run(tie)));
  assert.equal(run(tie).cause.dept, undefined);
  // คิว GR ของใบอื่นทำให้เครื่อง PK ว่างช้า แต่ใบนี้ไม่ได้รอที่ GR: ต้องบอกว่ารอ PK ไม่ว่างานจะเรียงมาอย่างไร
  const upstream = (own, extra = {}) => {
    const value = queueOf([["b1", "B", "GR", 10], ...own, ["b2", "B", "PK", 1], ["a9", "A", "PK", 1]], 8);
    return { ...value, ...extra };
  };
  const grDone = { status: "done", qtyDone: 100, finishedAt: iso(-1) };
  for (const value of [
    upstream([["a1", "A", "GR", 1, grDone], ["a2", "A", "PT", 3]]),
    upstream([["a1", "A", "GR", 1, { status: "cancelled" }], ["a2", "A", "PT", 3]]),
    (() => { const head = upstream([["a1", "A", "GR", 1]]); return { ...head, plan: head.plan.map((row) => ({ ...row, rank: row.jobId === "a1" ? 1 : row.rank + 1 })) }; })(),
  ]) for (const jobs of [value.jobs, [...value.jobs].reverse()]) assert.equal(run({ ...value, jobs }).cause.dept, "PK");
  // รอ GR แค่ 1 วัน แต่รอ PK นาน: วันของคิวปลายทางต้องไม่ไปอยู่ใต้ชื่อ GR (B ใช้ GR อีกเครื่อง)
  const two2 = queueOf([["c1", "C", "GR", 1], ["b1", "B", "GR", 10], ["a1", "A", "GR", 1], ["b2", "B", "PK", 1], ["a2", "A", "PK", 1]], 9);
  two2.capacity = { groups: ["M1", "M2"].map((id, sort) => ({ id, dept: "GR", name: id, units: 1, active: true, sort })), itemGroups: [], overtime: [] };
  two2.plan = two2.plan.map((row) => (row.dept === "GR" ? { ...row, machineGroupId: row.jobId === "b1" ? "M2" : "M1" } : row));
  const small = run(two2);
  const waitOf = (id) => { const stage = small.result.stages.find((row) => row.id === id); return (stage.workStart - stage.readyAt) / DAY; };
  assert.ok(waitOf("a1") > 0.5 && waitOf("a1") < 2 && waitOf("a2") > 8, "the fixture waits a day at GR and long at PK");
  assert.equal(small.cause.dept, "PK");
  // ใบอื่นมีล็อต RB ที่ SR รับและ QA ปล่อยแล้วบางส่วนระหว่างที่ RB ยังทำอยู่: A รอ RB 1 วัน แต่รอ GR นาน
  const lots = queueOf([["c1", "C", "RB", 1], ["a1", "A", "RB", 1], ["b1", "B", "RB", 15, { status: "in_progress", reports: [{ at: iso(-12), kind: "" }] }], ["b2", "B", "GR", 3], ["a2", "A", "GR", 1]], 20);
  lots.capacity = { groups: ["M1", "M2"].map((id, sort) => ({ id, dept: "RB", name: id, units: 1, active: true, sort })), itemGroups: [], overtime: [] };
  lots.plan = lots.plan.map((row) => (row.dept === "RB" ? { ...row, machineGroupId: row.jobId === "b1" ? "M2" : "M1" } : row));
  const rodRow = { srFirstAt: iso(-11), srLastAt: iso(-10), srPending: false, qaReleaseAt: iso(-6), qaBlocked: false };
  for (const rod of [{ b1: rodRow }, new Map([["b1", rodRow]]), null]) assert.equal(run({ ...lots, rod }).cause.dept, "GR");
  assert.equal(rodRow.srPending, false, "the lot data itself is untouched");
  // เครื่องติดงานของใบอื่นที่เริ่มไปแล้ว = รอคิวของแผนกนั้นเหมือนกัน
  const running = run(queueOf([["b1", "B", "PK", 20, { status: "in_progress" }], ["a1", "A", "PK", 1]], 4));
  assert.equal(running.cause.dept, "PK");
  assert.ok(running.cause.days >= 15);
  const pastQueue = run(input(-4, [job("b1", "B"), job("a1", "A")], plan([["b1", 1], ["a1", 2]])));
  assert.equal(pastQueue.cause.cause, "", "already past due: the wait ahead does not explain the days already lost");

  // เลยกำหนดไปแล้วก่อนวันนี้: แผนไม่รู้อดีต = บอกแค่จำนวนวัน
  const past = run(input(-4, [job("a1", "A")], plan([["a1", 1]])));
  assert.equal(past.cause.cause, "");
  assert.match(G.delaySentence(past.cause), /^ช้า \d+ วัน$/);
  assert.equal(G.delaySentence(null), "");
  assert.equal(G.delaySentence({ daysLate: 5, cause: "queue", dept: "GR", days: 7 }), "ช้า 5 วัน เพราะรอคิว GR 7 วัน");

  // รายละเอียด: ประโยคแทนบรรทัดสถานะของงานที่ยังไม่เสร็จในใบที่ช้า ครั้งเดียว
  const m = overviewModel();
  const row = m.groups.find((group) => group.dept === "GR").rows[0];
  const lines = G.popupModel(row, m, LABELS, rules.UOMS, P.FALLBACK_DAYS, { delay: "ช้า 3 วัน เพราะรอคิว GR 4 วัน" }).lines;
  assert.deepEqual(lines.filter(([label]) => label === "สถานะ").map(([, value]) => value), ["ช้า 3 วัน เพราะรอคิว GR 4 วัน"]);
});

// ---------- กำหนดจำนวนวันเอง (20270221010000): ลากปลายแท่ง · ช่องจำนวนวัน · วงเล็บท้ายแท่ง · ประวัติ · ตัวโหลด ----------
// J2 กำหนดเอง 3 วัน · J3 ฝ่ายวางแผนล็อก · J4 J5 ตามคำนวณ (ไม่มีเป้า = ค่าตั้งต้น 2 วัน) · J1 เริ่มแล้ว
const daysPlans = () => [planRow("J2", { rank: 1, manualDays: 3 }), planRow("J3", { rank: 2, locked: true }), planRow("J4", { rank: 3 }), planRow("J5", { rank: 4 })];
const withDaysFlag = (data) => ({ ...data, manualDays: true });
const handleIds = (html) => [...html.matchAll(/data-gantt-days data-id="([^"]+)"/g)].map((match) => match[1]);

test("manual days: working-day snapping, the end time of N days, the bar's current days and who may change them", () => {
  const start = at("2026-11-30T08:00:00"); // จันทร์
  const none = new Set();
  assert.equal(G.snapDays(start, at("2026-11-30T17:00:00"), none), 1);
  assert.equal(G.snapDays(start, at("2026-12-01T11:00:00"), none), 1, "11 working hours = 1.4 days → 1");
  assert.equal(G.snapDays(start, at("2026-12-01T13:00:00"), none), 2, "12 working hours (lunch not counted) = 1.5 days → 2");
  assert.equal(G.snapDays(start, at("2026-12-05T17:00:00"), none), 6, "Monday to Saturday = 6 working days");
  assert.equal(G.snapDays(start, at("2026-12-06T15:00:00"), none), 6, "Sunday adds nothing");
  assert.equal(G.snapDays(start, at("2026-12-02T17:00:00"), new Set(["2026-12-01"])), 2, "a company holiday adds nothing");
  assert.equal(G.snapDays(start, start - DAY, none), 1, "at least one day");
  assert.equal(G.snapDays(start, start + 400 * DAY, none), 120, "at most 120 days");
  assert.equal(G.daysFinish(start, 2, none), at("2026-12-01T17:00:00"));
  assert.equal(G.daysFinish(start, 7, none), at("2026-12-07T17:00:00"), "Sunday skipped");
  assert.equal(G.daysFinish(start, 2, new Set(["2026-12-01"])), at("2026-12-02T17:00:00"), "the holiday skipped");
  assert.equal(G.currentDays({ manualDays: 4, plannedStart: start, plannedFinish: start + 3600000 }, none), 4, "an override is the bar's days");
  assert.equal(G.currentDays({ manualDays: null, plannedStart: start, plannedFinish: at("2026-12-02T17:00:00") }, none), 3, "otherwise the working days of the planned span");
  const stage = { dept: "GR", movable: true, locked: false, synthetic: false };
  const edit = { pp: false, days: true, depts: ["GR"] };
  assert.equal(G.daysEditable(edit, stage), true);
  assert.equal(G.daysEditable({ ...edit, days: false }, stage), false, "an old database (no flag) = no handle, no field");
  assert.equal(G.daysEditable(edit, { ...stage, locked: true }), false, "a head never changes a PP-locked job");
  assert.equal(G.daysEditable({ ...edit, pp: true }, { ...stage, locked: true }), true, "the planner does");
  assert.equal(G.daysEditable(edit, { ...stage, movable: false }), false, "started / held / done");
  assert.equal(G.daysEditable(edit, { ...stage, dept: "PT" }), false, "another department");
  assert.equal(G.daysEditable(edit, { ...stage, synthetic: true }), false);
  assert.equal(G.daysEditable(null, stage), false);
});

test("manual days html: the end handle shows only in the department view, for editors, on jobs not started, with the database flag; trial mode offers it on every waiting job", () => {
  const data = queueData();
  const plans = daysPlans();
  const query = "st=late,risk,progress,todo,done";
  const ctx = (user, extra = "") => ({ ...ctxOf(`${query}${extra}`, data), user, helpers });
  const pp = withPlan(withDaysFlag(planData(plans)), () => G.render(ctx(USERS.pp), { dept: "GR" }).html);
  assert.deepEqual(handleIds(pp), ["J2", "J3", "J4", "J5"], "the planner: every waiting job, the locked one too; never the started J1");
  const head = withPlan(withDaysFlag(planData(plans, { pp: false, depts: ["GR"] })), () => G.render(ctx(USERS.grHead), { dept: "GR" }).html);
  assert.deepEqual(handleIds(head), ["J2", "J4", "J5"], "the GR head: not the PP-locked job");
  const staff = withPlan(withDaysFlag(planData(plans, { pp: false, depts: [] })), () => G.render(ctx(USERS.grStaff), { dept: "GR" }).html);
  assert.deepEqual(handleIds(staff), [], "read-only staff");
  const old = withPlan(planData(plans), () => G.render(ctx(USERS.pp), { dept: "GR" }).html);
  assert.deepEqual(handleIds(old), [], "an old database without the flag: no handle");
  assert.match(old, /data-gantt-move="up"/, "the rest of the editing is unchanged");
  for (const view of ["&gv=order", "&gv=overview"]) {
    const other = withPlan(withDaysFlag(planData(plans)), () => G.render({ ...rawCtx(`${query}${view}`, data), user: USERS.pp, helpers }, { dept: "GR" }).html);
    assert.deepEqual(handleIds(other), [], `${view}: read-only`);
  }
  // ที่จับอยู่ในกรอบเดียวกับแท่ง หลังปุ่มของแท่ง (กฎ closePopup หาปุ่มเจ้าของได้) · ไม่มี aria-expanded ตัวที่สอง · ไม่รับโฟกัส
  assert.match(pp, /data-gantt-bar="stage" data-id="J4"[^>]*>[\s\S]*?<\/button>(?:(?!<span class="gantt-bar-wrap")[\s\S])*?<span class="gantt-days-handle" data-gantt-days data-id="J4" title="[^"]+" aria-hidden="true"><span class="gantt-days-badge"><\/span><\/span><\/span>/);
  for (const match of pp.matchAll(/<span class="gantt-days-handle"[^>]*>/g)) assert.doesNotMatch(match[0], /aria-expanded|tabindex/);
  // วงเล็บท้ายแท่ง: งานที่กำหนดเองเท่านั้น · ไม่ใช่ประมาณการ (ไม่มีขอบประ) · ชื่อที่อ่านออกเสียงบอกจำนวนวัน · สัญลักษณ์มีบรรทัดของมัน
  const barClass = (html, id) => new RegExp(`class="gantt-bar ([^"]*)" data-gantt-bar="stage" data-id="${id}"`).exec(html)?.[1] ?? "";
  assert.equal((pp.match(/class="gantt-manual" aria-hidden="true"/g) ?? []).length, 1, "J2 only (the legend key draws its own)");
  assert.doesNotMatch(barClass(pp, "J2"), /is-fallback/, "a manual duration is not an estimate");
  assert.match(barClass(pp, "J4"), /is-fallback/);
  assert.match(pp, /aria-label="[^"]*กำหนดจำนวนวันเอง 3 วันทำงาน"/);
  assert.match(pp, /data-key="manual"/);
  assert.match(old, /class="gantt-manual" aria-hidden="true"/, "readers on any database see the override the plan carries");
  assert.match(staff, /class="gantt-manual" aria-hidden="true"/);
  // ลองจัดแผน: ทุกงานที่รอทำลากได้ (ไม่มีธงก็ได้ · ไม่บันทึก) · รายการที่ลองเป็นคำ · งานที่ลองได้วงเล็บ
  const trial = trialRender(USERS.grStaff, [{ kind: "days", dept: "GR", jobId: "J4", days: 5 }]);
  assert.deepEqual(handleIds(trial), ["J2", "J3", "J4", "J5"]);
  assert.match(trial, /ให้ SE-4 \(PI-Q4\) ใช้ 5 วันทำงาน/);
  assert.match(trial, /data-gantt-bar="stage" data-id="J4"[^>]*>[\s\S]*?<\/button><span class="gantt-manual"/);
  assert.equal(G.trialText({ kind: "days", dept: "GR", jobId: "J4", days: null }, G.buildModel({ result: scheduleFor(data, null), items: [], labels: LABELS, filters: filters() }), LABELS), "ล้างจำนวนวันที่กำหนดเองของ SE-4 (PI-Q4)");
  // ที่จับ: touch-action: none เฉพาะที่จับ · กว้างอย่างน้อย 24 px · เห็นเมื่อชี้ / โฟกัส / แท่งที่เลือก
  const css = fs.readFileSync("styles.css", "utf8");
  const handleRule = /\.gantt-days-handle \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(handleRule, /touch-action: none/);
  assert.match(handleRule, /width: (2[4-9]|[3-9]\d)px/);
  assert.match(css, /\.gantt-bar-wrap:hover > \.gantt-days-handle, \.gantt-bar-wrap:focus-within > \.gantt-days-handle, \.gantt-bar\[aria-expanded="true"\] ~ \.gantt-days-handle, \.gantt-bar-wrap\.is-picked > \.gantt-days-handle/);
  assert.doesNotMatch(/\.gantt-bar \{([^}]*)\}/.exec(css)?.[1] ?? "", /touch-action/, "the bar itself still scrolls the chart");
  // ที่จับคลุมปลายแท่งไม่เกิน 4 px (แท่งสั้นยังคลิกตัวแท่งได้) · กว้าง ≥ 24 px · จอสัมผัส ≥ 32 px
  const overlap = (rule) => {
    const width = Number(/width: (\d+)px/.exec(rule)?.[1]);
    const right = Number(/right: (-?\d+)px/.exec(rule)?.[1]);
    return { width, overlap: width + right };
  };
  const fine = overlap(handleRule);
  assert.ok(fine.width >= 24 && fine.overlap <= 4 && fine.overlap > 0, JSON.stringify(fine));
  const coarse = overlap(/@media \(pointer: coarse\) \{ \.gantt-days-handle \{([^}]*)\}/.exec(css)?.[1] ?? "");
  assert.ok(coarse.width >= 32 && coarse.overlap <= 4 && coarse.overlap > 0, JSON.stringify(coarse));
});

test("manual days release: a job without an override is proposed even at its rounded length (compared with the drawn end); an override compares the days", () => {
  const start = at("2026-11-30T08:00:00"); // จันทร์
  const none = new Set();
  const partial = { manualDays: null, plannedStart: start, plannedFinish: at("2026-12-01T11:00:00") }; // 11 ชม. ทำงาน = 1.4 วัน
  assert.equal(G.currentDays(partial, none), 1);
  assert.equal(G.resizeChanged(partial, 1, none, 36), true, "dragged to the rounded 1 day: the bar does change (1.4 → 1 day), so it is proposed");
  const whole = { manualDays: null, plannedStart: start, plannedFinish: at("2026-12-01T17:00:00") };
  assert.equal(G.resizeChanged(whole, 2, none, 36), false, "the same end as drawn");
  assert.equal(G.resizeChanged(whole, 3, none, 36), true);
  assert.equal(G.resizeChanged({ ...whole, plannedFinish: at("2026-12-01T16:00:00") }, 2, none, 36), false, "an hour apart = 1.5 px at the day zoom: not a change");
  assert.equal(G.resizeChanged({ ...whole, plannedFinish: at("2026-12-01T16:00:00") }, 2, none, 120), true, "the same hour is 5 px when zoomed in");
  const manual = { ...whole, manualDays: 2 };
  assert.equal(G.resizeChanged(manual, 2, none, 36), false, "an override: same days = no change");
  assert.equal(G.resizeChanged(manual, 3, none, 36), true);
  assert.equal(G.resizeChanged(whole, null, none, 36), false, "never moved far enough to snap");
  assert.equal(G.resizeChanged(whole, 0, none, 36), false);
  assert.equal(G.TAP_SLOP_PX, 4);
});

test("manual days bind: a handle tap opens the bar's popup like a bar tap; a tapped bar stays picked across repaints until empty space, another bar or a view change; popup-close of the confirm snaps the bar back; Esc on document ends a drag", () => {
  const { make } = fakeDom();
  const data = queueData();
  const plans = daysPlans();
  const query = "st=late,risk,progress,todo,done";
  const ctx = (extra = "") => ({ ...ctxOf(`${query}${extra}`, data), user: USERS.pp, helpers });
  const render = (extra = "") => withPlan(withDaysFlag(planData(plans)), () => G.render(ctx(extra), { dept: "GR" }));
  const pickedIds = (html) => [...html.matchAll(/<span class="gantt-bar-wrap is-picked"[^>]*><button [^>]*data-gantt-bar="stage" data-id="([^"]+)"/g)].map((match) => match[1]);
  // DOM จำลอง: section > scroller > rows > track > wrap (.gantt-bar-wrap) > ปุ่มแท่ง + ที่จับ · host ของหน้าต่างยืนยัน
  const section = make("section");
  section.setAttribute("data-gantt-ui", "");
  const scroller = make();
  scroller.setAttribute("data-gantt-scroll", "");
  const rowsNode = make();
  rowsNode.setAttribute("data-gantt-rows", "");
  scroller.appendChild(rowsNode);
  section.appendChild(scroller);
  const host = make();
  host.setAttribute("data-gantt-confirm-host", "");
  section.appendChild(host);
  const bars = Object.fromEntries(["J4", "J5"].map((id) => {
    const track = make();
    const wrap = make("span");
    wrap.classList.add("gantt-bar-wrap");
    const bar = make("button");
    bar.classList.add("gantt-bar");
    bar.setAttribute("data-gantt-bar", "stage");
    bar.setAttribute("data-id", id);
    bar.setAttribute("aria-expanded", "false");
    const handle = make("span");
    handle.setAttribute("data-gantt-days", "");
    handle.setAttribute("data-id", id);
    wrap.appendChild(bar);
    wrap.appendChild(handle);
    track.appendChild(wrap);
    rowsNode.appendChild(track);
    return [id, { track, wrap, bar, handle }];
  }));
  const docKeys = new Set();
  globalThis.document = {
    createElement: () => make("div"), querySelector: () => null,
    addEventListener: (type, fn) => { if (type === "keydown") docKeys.add(fn); }, removeEventListener: (type, fn) => { if (type === "keydown") docKeys.delete(fn); },
  };
  globalThis.closePopup = (popup) => {
    popup.hidden = true;
    popup.parentElement.querySelector("[aria-expanded]")?.setAttribute("aria-expanded", "false");
    for (const fn of popup.listeners["popup-close"] ?? []) fn();
  };
  const fire = (type, event) => (section.listeners[type] ?? []).forEach((handler) => handler(event));
  const pointer = (target, clientX, over = {}) => ({ target, pointerType: "mouse", button: 0, pointerId: 1, clientX, clientY: 40, prevented: false, preventDefault() { this.prevented = true; }, ...over });
  const popupOf = (wrap) => wrap.children.find((child) => child.hasAttribute("data-popup")) ?? null;
  try {
    withPlan(withDaysFlag(planData(plans)), () => render().bind(section));
    // 1(b) แตะที่จับโดยไม่ลาก (ขยับ 2 px): เปิดรายละเอียดของแท่งเหมือนแตะแท่ง · เลือกแท่งนี้
    const down = pointer(bars.J4.handle, 300);
    fire("pointerdown", down);
    assert.equal(down.prevented, true);
    fire("pointermove", pointer(bars.J4.handle, 302));
    assert.equal(bars.J4.wrap.classList.contains("is-resizing"), false, "under the tap slop: no drag yet");
    fire("pointerup", pointer(bars.J4.handle, 302));
    assert.equal(popupOf(bars.J4.wrap)?.hidden, false, "the bar's popup opened");
    assert.equal(bars.J4.bar.getAttribute("aria-expanded"), "true");
    assert.equal(bars.J4.wrap.classList.contains("is-picked"), true);
    assert.equal(host.children.length, 0, "no confirm dialog");
    // แตะที่จับอีกครั้ง = ปิด (สลับเหมือนแตะแท่ง) แต่ยังเลือกไว้
    fire("pointerdown", pointer(bars.J4.handle, 300));
    fire("pointerup", pointer(bars.J4.handle, 300));
    assert.equal(popupOf(bars.J4.wrap).hidden, true);
    assert.equal(bars.J4.wrap.classList.contains("is-picked"), true, "closing the popup keeps the bar picked (the handle stays visible on touch)");
    // 2: แท่งที่เลือกอยู่ข้ามการวาดใหม่ (วาดแถวใหม่ และวาดทั้งหน้าใหม่)
    // 5: Esc ระหว่างลากผูกกับ document (ถอดเมื่อจบ) → แท่งกลับที่เดิม (วาดแถวใหม่)
    fire("pointerdown", pointer(bars.J4.handle, 300));
    assert.equal(docKeys.size, 1, "Escape listens on the document while dragging");
    fire("pointermove", pointer(bars.J4.handle, 400));
    assert.equal(bars.J4.wrap.classList.contains("is-resizing"), true);
    rowsNode.innerHTML = "stretched";
    [...docKeys].forEach((fn) => fn({ key: "Escape", preventDefault() {} }));
    assert.equal(docKeys.size, 0, "removed when the drag ends");
    assert.notEqual(rowsNode.innerHTML, "stretched", "the rows were repainted (bar back)");
    assert.deepEqual(pickedIds(rowsNode.innerHTML), ["J4"], "the repaint keeps the pick");
    assert.match(rowsNode.innerHTML, /<span class="gantt-bar-wrap is-picked"[^>]*><button [^>]*data-id="J4"[\s\S]*?<span class="gantt-days-handle" data-gantt-days data-id="J4"/, "the picked bar carries its handle");
    fire("pointerup", pointer(bars.J4.handle, 400));
    assert.equal(host.children.length, 0, "the drag was cancelled: nothing proposed");
    assert.deepEqual(pickedIds(render().html), ["J4"], "a full repaint of the page keeps it too");
    // 3 + 4: ลาก J5 (ไม่มีค่าที่กำหนด) ไกล → หน้าต่างยืนยัน · กฎกลางปิดหน้าต่าง (popup-close) = ยกเลิก แท่งกลับที่เดิมครั้งเดียว
    fire("pointerdown", pointer(bars.J5.handle, 300));
    fire("pointermove", pointer(bars.J5.handle, 900));
    fire("pointerup", pointer(bars.J5.handle, 900));
    const confirm = host.children.find((child) => child.hasAttribute("data-popup"));
    assert.ok(confirm, "the confirm dialog opened");
    assert.equal(docKeys.size, 0);
    rowsNode.innerHTML = "stretched";
    globalThis.closePopup(confirm);
    assert.notEqual(rowsNode.innerHTML, "stretched", "popup-close snaps the bar back");
    rowsNode.innerHTML = "stretched";
    for (const fn of confirm.listeners["popup-close"]) fn();
    assert.equal(rowsNode.innerHTML, "stretched", "a second close does not repaint again");
    assert.equal(bars.J4.wrap.classList.contains("is-picked"), true, "a drag does not move the pick");
    // แตะแท่งอื่น = เลือกแท่งนั้น · แตะที่ว่างในแผนผัง = เลิกเลือก
    fire("click", { target: bars.J5.bar });
    assert.deepEqual([bars.J4.wrap.classList.contains("is-picked"), bars.J5.wrap.classList.contains("is-picked")], [false, true]);
    fire("click", { target: bars.J5.handle });
    assert.equal(bars.J5.wrap.classList.contains("is-picked"), true, "the click that follows a handle press is not empty space");
    fire("click", { target: bars.J4.track });
    assert.deepEqual([bars.J4.wrap.classList.contains("is-picked"), bars.J5.wrap.classList.contains("is-picked")], [false, false]);
    assert.deepEqual(pickedIds(render().html), []);
    // เปลี่ยนมุมมอง = เลิกเลือก
    fire("click", { target: bars.J4.bar });
    assert.deepEqual(pickedIds(render().html), ["J4"]);
    assert.deepEqual(pickedIds(render("&gv=order").html), []);
    assert.deepEqual(pickedIds(render().html), [], "back on the department view the pick is gone");
  } finally {
    delete globalThis.document;
    delete globalThis.closePopup;
  }
});

test("manual days panel and proposal: a days field with ล้าง for editors, the same rights and confirm flow as the drag; titles, history and popup words", () => {
  const data = queueData();
  const plans = daysPlans();
  const result = scheduleFor(data, { plans, queues: serverQueues(plans) });
  const input = { ...G.engineInput({ data, rules, now: NOW, holidays: new Set(), plan: { plans, queues: serverQueues(plans) } }) };
  const stage = (id) => result.stages.find((item) => item.id === id);
  const edit = (pp, days = true) => ({ pp, days, holidays: new Set(), depts: ["GR"], plans, queue: (dept) => G.queueOf(result, dept, plans) });
  const j2 = G.editPanelHtml(stage("J2"), edit(false), NOW);
  assert.match(j2, /จำนวนวันทำงาน \(1–120\)<\/span><input class="input" type="number" inputmode="numeric" min="1" max="120" step="1" value="3" placeholder="3" data-gantt-days-input \/>/);
  assert.match(j2, /data-gantt-act="days" data-id="J2">ตั้งจำนวนวัน<\/button><button [^>]*data-gantt-act="days-clear" data-id="J2"[^>]*>ล้าง<\/button>/);
  const j4 = G.editPanelHtml(stage("J4"), edit(false), NOW);
  assert.match(j4, /value="" placeholder="2" data-gantt-days-input/, "no override: empty, the bar's days as the hint");
  assert.doesNotMatch(j4, /days-clear/, "nothing to clear");
  assert.doesNotMatch(G.editPanelHtml(stage("J4"), edit(false, false), NOW), /data-gantt-days-input/, "old database: no field");
  const locked = G.editPanelHtml(stage("J3"), edit(false), NOW);
  assert.match(locked, /ผู้จัดการแผนกย้าย เปลี่ยนวันเริ่ม หรือจำนวนวันไม่ได้/);
  assert.doesNotMatch(locked, /data-gantt-days-input/);
  assert.match(G.editPanelHtml(stage("J3"), edit(true), NOW), /data-gantt-days-input/, "the planner on a locked job");
  assert.equal(G.editPanelHtml(stage("J1"), edit(true), NOW), "", "started");
  assert.doesNotMatch(j2, /\sid="/);
  // แผนที่เสนอ: patch days · ลำดับคิวไม่เปลี่ยน · แผนใหม่ใช้จำนวนวันนั้น · ผลกระทบจากแผนใหม่
  const set = G.buildProposal({ input, result, plans, dept: "GR", jobId: "J4", kind: "days", value: 5 });
  assert.deepEqual(set.patch, { days: 5 });
  assert.deepEqual(set.order, G.queueOf(result, "GR", plans).order);
  const after = set.after.stages.find((row) => row.id === "J4");
  assert.deepEqual([after.source, after.manualDays, after.hours], ["manual", 5, 40]);
  assert.ok(set.impact.some((row) => row.orderId === "PI-Q5"), "the job behind finishes later");
  assert.deepEqual(G.buildProposal({ input, result, plans, dept: "GR", jobId: "J2", kind: "days", value: null }).patch, { days: null }, "clear");
  assert.equal(G.buildProposal({ input, result, plans, dept: "GR", jobId: "J2", kind: "days", value: 3 }), null, "same value");
  assert.equal(G.buildProposal({ input, result, plans, dept: "GR", jobId: "J4", kind: "days", value: null }), null, "nothing to clear");
  for (const bad of [0, 121, 2.5]) assert.equal(G.buildProposal({ input, result, plans, dept: "GR", jobId: "J4", kind: "days", value: bad }), null, String(bad));
  assert.equal(G.buildProposal({ input, result, plans, dept: "GR", jobId: "J1", kind: "days", value: 2 }), null, "a started job");
  const model = G.buildModel({ result, items: [], labels: LABELS, filters: filters("st=late,risk,progress,todo,done") });
  assert.equal(G.proposalText(set, model, LABELS).title, "กำหนดให้ SE-4 (PI-Q4) ใช้ 5 วันทำงาน");
  assert.equal(G.proposalText(G.buildProposal({ input, result, plans, dept: "GR", jobId: "J2", kind: "days", value: null }), model, LABELS).title, "ล้างจำนวนวันที่กำหนดเองของ SE-2 (PI-Q2) (กลับไปตามคำนวณ)");
  // ประวัติ: "จำนวนวันทำงาน" · N วัน / ตามคำนวณ · ตัวโหลดเก็บแถว days
  assert.equal(G.changeText({ field: "days", from: null, to: "5" }), "จำนวนวันทำงาน ตามคำนวณ → 5 วัน");
  assert.equal(G.changeText({ field: "days", from: "5", to: null }), "จำนวนวันทำงาน 5 วัน → ตามคำนวณ");
  const history = D.normalizePlan({ changes: [{ at: "2026-11-30T02:00:00Z", by: "ก", dept: "GR", jobId: "J4", orderId: "PI-Q4", field: "days", from: null, to: "5", reason: "เครื่องรอซ่อม" }] }).changes;
  assert.equal(history.length, 1);
  assert.match(G.historyHtml(G.historyModel(history), LABELS, { dept: "", q: "", shown: 50 }, () => "#"), /จำนวนวันทำงาน ตามคำนวณ → 5 วัน/);
  // รายละเอียด: จำนวนวันที่กำหนด + เวลาที่คำนวณ (ประมาณการ / เวลามาตรฐาน)
  const row = model.groups.flatMap((group) => group.rows).find((item) => item.id === "J2");
  assert.match(G.popupModel(row, model, LABELS, rules.UOMS, P.FALLBACK_DAYS).lines.find(([label]) => label === "เวลาแผน")[1], /^กำหนดจำนวนวันเอง 3 วันทำงาน · ตามคำนวณ: ยังไม่มีเวลามาตรฐาน — ใช้ 2 วันทำการตามค่าตั้งต้น/);
  assert.equal(G.sourceText({ source: "manual", manualDays: 2, computedSource: "standard", computedHours: 4, computedReason: "", dept: "GR" }, P.FALLBACK_DAYS), "กำหนดจำนวนวันเอง 2 วันทำงาน · ตามเวลามาตรฐาน 4 ชม.");
  assert.equal(G.sourceText({ source: "manual", manualDays: 2, computedSource: "standard", computedHours: 20, computedReason: "", dept: "GR" }, P.FALLBACK_DAYS), "กำหนดจำนวนวันเอง 2 วันทำงาน · ตามเวลามาตรฐาน 2.5 วันทำงาน");
  // ส่งออก CSV: ที่มาของเวลา = กำหนดจำนวนวันเอง
  const csv = G.reportCsv("plan", { result, input, model, labels: LABELS, uoms: rules.UOMS, dept: "GR", now: NOW });
  assert.ok(csv.rows.some((line) => line[3] && line.at(-1) === "กำหนดจำนวนวันเอง"));
});

test("gantt-data manual days: manualDays per plan (whole numbers 1–120), the database flag, history rows of field days, and save sends { days: null }", async () => {
  const plan = D.normalizePlan({ manualDays: true, plans: [{ jobId: "J1", manualDays: 3 }, { jobId: "J2", manualDays: 0 }, { jobId: "J3", manualDays: "4" }, { jobId: "J4", manualDays: 2.5 }, { jobId: "J5", manualDays: 121 }, { jobId: "J6", manualDays: 120 }] });
  assert.equal(plan.manualDays, true);
  assert.deepEqual(plan.plans.map((row) => row.manualDays), [3, null, null, null, null, 120]);
  assert.equal(D.normalizePlan({ manualDays: "true" }).manualDays, false, "only a real true");
  assert.equal(D.normalizePlan({}).manualDays, false);
  const calls = [];
  const data = D.createGanttData({ rpc: async (name, args) => { calls.push([name, args]); return name === "app_gantt_save" ? { data: { version: 3 }, error: null } : { data: {}, error: null }; } });
  assert.deepEqual(await data.save({ dept: "GR", expectedVersion: 2, order: ["J2"], jobId: "J2", patch: { days: null }, reason: "กลับไปตามคำนวณ" }), { ok: true, version: 3 });
  assert.deepEqual(calls[0][1].p_patch, { days: null }, "a clear is a real patch, not an empty one");
  assert.match(D.errorText("GANTT_LOCKED"), /จำนวนวัน/);
});

test("popup: wide two-column layout never shows a closed popup", () => {
  const css = fs.readFileSync("styles.css", "utf8");
  const rules = css.split(/\r?\n/).filter((line) => /\.gantt-popup[^{]*:has\(> \.gantt-edit-job\)/.test(line));
  assert.ok(rules.length >= 4, "two-column rules present");
  for (const rule of rules) assert.match(rule, /\.gantt-popup:not\(\.is-sheet\):not\(\[hidden\]\):has\(> \.gantt-edit-job\)/, "display: grid must not override [hidden] (a closed popup stayed on screen under other bars)");
});

test("popup: mouse wheel over a fixed popup scrolls the chart, not the page", () => {
  const { forwardPopupWheel } = G;
  assert.equal(typeof forwardPopupWheel, "function");
  const scrolled = [];
  const scroller = { clientHeight: 500, clientWidth: 800, scrollHeight: 2000, scrollWidth: 3000, scrollTop: 100, scrollLeft: 100, contains: () => true, scrollBy: (opts) => scrolled.push(opts) };
  const popup = (over) => ({ classList: { contains: () => false }, scrollHeight: over ? 900 : 300, clientHeight: 300, scrollTop: 0 });
  const wheel = (p, init) => {
    let prevented = false;
    const event = { target: { closest: () => p }, deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, ...init, preventDefault: () => { prevented = true; } };
    return { handled: forwardPopupWheel(scroller, event), prevented };
  };
  assert.deepEqual(wheel(popup(false), { deltaY: 120 }), { handled: true, prevented: true }, "a popup that fits sends the wheel to the chart");
  assert.deepEqual(scrolled.at(-1), { left: 0, top: 120 });
  wheel(popup(false), { deltaY: 3, deltaMode: 1, shiftKey: true });
  assert.deepEqual(scrolled.at(-1), { left: 48, top: 0 }, "shift + wheel scrolls sideways, line mode in px");
  assert.deepEqual(wheel(popup(true), { deltaY: 120 }), { handled: false, prevented: false }, "a popup with its own scroll keeps the wheel");
  assert.deepEqual(wheel(null, { deltaY: 120 }), { handled: false, prevented: false }, "outside a popup the browser scrolls as usual");
  assert.deepEqual(wheel(popup(false), { deltaY: 120, ctrlKey: true }), { handled: false, prevented: false }, "ctrl + wheel stays the browser zoom");
  scroller.scrollTop = 1500;
  assert.deepEqual(wheel(popup(false), { deltaY: 120 }), { handled: false, prevented: false }, "chart already at the bottom: nothing is swallowed");
});

test("popup: scrolling the page closes floating popups, not phone sheets or the popup's own scroll", () => {
  const { closeFloatingOnScroll } = G;
  const make = (sheet) => ({ hidden: false, classList: { contains: (c) => c === "is-sheet" && sheet }, parentElement: null });
  const floating = make(false);
  const sheet = make(true);
  const doc = { querySelectorAll: () => [floating, sheet] };
  assert.equal(closeFloatingOnScroll({ target: { closest: () => null } }, doc), 0 + 1, "page scroll closes the floating popup");
  assert.equal(floating.hidden, true);
  assert.equal(sheet.hidden, false, "phone bottom sheet stays open");
  const again = make(false);
  assert.equal(closeFloatingOnScroll({ target: { closest: () => again } }, { querySelectorAll: () => [again] }), 0, "scrolling inside the popup keeps it open");
  assert.equal(again.hidden, false);
});
