import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// งานของระบบสำนักงาน (ใบสั่งงาน IT / ใบแจ้งซ่อม IT) บนหน้าแรก "งานของคุณวันนี้" — กติกากลางที่ modules/office-home.js
// ใช้ model จริงของทั้งสองโมดูล (กติกานับเดียวกับแท็บ/การ์ด) ส่วนการต่อ RPC ของแต่ละโมดูลทดสอบที่ itwo-module.test.mjs / itrp-module.test.mjs
const require = createRequire(import.meta.url);
await import("../../modules/office-home.js");
const rules = globalThis.MNP_OFFICE_HOME_RULES;
const itwo = require("../../modules/itwo-model.js");
const itrp = require("../../modules/itrp-model.js");

const ROLE_EMP = { is_dept_approver: false, is_it_admin: false, is_it_approver: false };
const ROLE_DEPT = { ...ROLE_EMP, is_dept_approver: true };
const ROLE_IT_ADMIN = { ...ROLE_EMP, is_it_admin: true };
const ROLE_VIEWER = { ...ROLE_EMP, is_it_viewer: true };

const SOURCES = {
  itwo: { model: itwo, source: { code: "IT_WORK_ORDER", typeName: "ใบสั่งงาน IT", urlOf: (id) => itwo.workOrderUrl("order", { id }), titleOf: (row) => row.details } },
  itrp: { model: itrp, source: { code: "IT_COMPUTER_REPAIR", typeName: "ใบแจ้งซ่อม IT", urlOf: (id) => itrp.repairUrl("order", { id }), titleOf: (row) => row.device_name } },
};
const row = (id, status, extra = {}) => ({ id: `id-${id}`, doc_no: `IT06-26/0${id}`, status, is_urgent: false, details: `งาน ${id}`, device_name: `เครื่อง ${id}`, created_at: `2026-11-2${id}T01:00:00Z`, rework_round: 0, rework_due_date: null, ...extra });
const build = (name, input) => rules.build({ ...SOURCES[name], approvals: [], it: [], mine: [], ...input });
const ids = (list) => list.map((item) => item.id);

for (const name of Object.keys(SOURCES)) {
  const { model } = SOURCES[name];

  test(`${name}: an approver gets the orders waiting on them, not the ones already asked back to the requester`, () => {
    const approvals = [row(1, "pending_dept", { requester_name: "สมหญิง", department_name: "การตลาด", is_urgent: true }), row(2, "need_info"), row(3, "pending_it_mgr")];
    const result = build(name, { role: ROLE_DEPT, approvals });
    assert.deepEqual(ids(result.tasks), ["id-1", "id-3"]);
    assert.equal(result.tasks[0].task, "รออนุมัติ");
    assert.equal(result.tasks[0].meta, "สมหญิง · การตลาด");
    assert.equal(result.tasks[0].urgent, true);
    assert.equal(result.tasks[0].typeName, SOURCES[name].source.typeName);
    assert.equal(result.tasks.length, model.waitingForMeCount(approvals), "same count as the approvals tab");
    assert.deepEqual(result.mine, []);
  });

  test(`${name}: a user with no approval right ignores approval rows; a read-only IT head has nothing to act on`, () => {
    const approvals = [row(1, "pending_dept")];
    assert.deepEqual(build(name, { role: ROLE_EMP, approvals }).tasks, []);
    // หัวหน้า IT (ดูอย่างเดียว) ได้รายการรออนุมัติจากฐานข้อมูลเฉพาะใบที่กดได้จริง · ไม่มีงาน IT ให้ลงมือ แม้ฐานข้อมูลส่งรายการงาน IT มา
    const viewer = build(name, { role: ROLE_VIEWER, approvals: [], it: [row(4, "approved"), row(5, "in_progress")] });
    assert.deepEqual(viewer.tasks, []);
  });

  test(`${name}: the IT admin gets exactly the work the tab/card counts (to start + in progress), not waiting-for-requester or finished work`, () => {
    const it = [
      row(1, "approved"),
      row(2, "pending_dept", { is_urgent: true }), // งานด่วน เริ่มก่อนอนุมัติครบได้
      row(3, "pending_dept"), // งานปกติที่ยังไม่อนุมัติ = ไม่ใช่งาน IT
      row(4, "in_progress"),
      row(5, "in_progress", { rework_round: 2, rework_due_date: "2026-12-01" }),
      row(6, "need_info"),
      row(7, "it_closed"),
      row(8, "received"),
      row(9, "cancelled"),
    ];
    const result = build(name, { role: ROLE_IT_ADMIN, it });
    assert.deepEqual(ids(result.tasks), ["id-1", "id-2", "id-4", "id-5"]);
    assert.deepEqual(result.tasks.map((task) => task.task), ["เริ่มงาน", "เริ่มงานก่อนอนุมัติ", "ส่งงาน", "แก้ไขงานครั้งที่ 2"]);
    assert.equal(result.tasks.length, model.itActionableCount(it), "same count as the IT tab / card");
    assert.equal(result.tasks[1].urgent, true);
    // ผู้ที่ไม่ใช่ผู้ดูแลงาน IT (เช่น ผู้อนุมัติขั้น IT) ไม่ได้งานจากรายการนี้
    assert.deepEqual(build(name, { role: { ...ROLE_EMP, is_it_approver: true }, it }).tasks, []);
  });

  test(`${name}: the requester gets the orders waiting for their answer or confirmation; their other open orders go to "mine" with a progress stage`, () => {
    const mine = [
      row(1, "need_info", { info_return_status: "pending_it_mgr", info_stage: "it_mgr" }),
      row(2, "it_closed"),
      row(3, "pending_dept", { is_urgent: true }),
      row(4, "in_progress", { rework_round: 1, rework_due_date: "2026-12-05" }),
      row(5, "received"),
      row(6, "rejected"),
      row(7, "cancelled"),
    ];
    const result = build(name, { role: ROLE_EMP, mine });
    assert.deepEqual(result.tasks.map((task) => [task.id, task.task]), [["id-1", "รอคุณตอบ"], ["id-2", "IT ส่งงานแล้ว รอคุณยืนยัน"]]);
    assert.equal(result.tasks.length, model.mineWaiting(mine).total, "same count as the 'รอคุณ' badge on the my-orders tab");
    assert.deepEqual(ids(result.mine), ["id-3", "id-4"], "finished orders and orders already in the queue are not repeated");
    assert.equal(result.mine[0].urgent, true);
    assert.equal(result.mine[0].progressStatus, "pending_dept");
    assert.equal(result.mine[0].label, "รอผู้จัดการแผนก");
    assert.equal(result.mine[1].label, "กำลังดำเนินการ · แก้ไขครั้งที่ 1 · กำหนด 05/12/2569");
    assert.equal(result.mine[0].href, SOURCES[name].source.urlOf("id-3"));
  });

  test(`${name}: an order is never listed twice (approval + IT work + own order) and an own order in the queue is not in "mine"`, () => {
    const same = row(1, "pending_it_mgr", { is_urgent: true });
    const result = build(name, { role: { ...ROLE_DEPT, is_it_admin: true }, approvals: [same], it: [same], mine: [same, row(2, "approved")] });
    assert.deepEqual(ids(result.tasks), ["id-1"]);
    assert.equal(result.tasks[0].task, "รออนุมัติ", "the approval comes first (it is the earlier step)");
    assert.deepEqual(ids(result.mine), ["id-2"]);
  });

  test(`${name}: every open status sits on a stage of the progress bar, and a question keeps the order on the stage it was asked at`, () => {
    for (const status of ["pending_dept", "pending_it_mgr", "approved", "in_progress", "it_closed", "received"]) {
      assert.ok(rules.PROGRESS_STAGES.some((stage) => stage.statuses.includes(status)), `${status} has a stage`);
    }
    assert.equal(rules.progressStatusOf(row(1, "need_info", { info_return_status: "pending_dept" })), "pending_dept");
    assert.equal(rules.progressStatusOf(row(1, "need_info", { info_stage: "it" })), "in_progress", "no return status: use the asker's stage");
    assert.equal(rules.progressStatusOf(row(1, "need_info", { info_stage: "dept" })), "pending_dept");
    assert.equal(rules.progressStatusOf(row(1, "need_info")), "need_info", "unknown stays as it is (the bar shows only the label)");
    assert.equal(rules.progressStatusOf(row(1, "approved")), "approved");
  });
}

test("the progress bar goes: report → department manager → IT approver → IT working → waiting to confirm → done", () => {
  assert.deepEqual(rules.PROGRESS_STAGES.map((stage) => stage.label), ["แจ้งงาน", "ผู้จัดการแผนก", "ผู้อนุมัติ IT", "IT ดำเนินการ", "รอยืนยัน", "จบงาน"]);
  assert.equal(Object.isFrozen(rules.PROGRESS_STAGES), true);
});

test("a task becomes a queue row the same shape as the NCR row, link only (kind office), urgent first", () => {
  const task = { id: "id-1", docNo: "IT06-26/080", typeCode: "IT_WORK_ORDER", typeName: "ใบสั่งงาน IT", title: "ออกแบบกล่อง", task: "รออนุมัติ", href: "#/office?module=work-order&view=order&id=id-1", urgent: true, createdAt: "2026-11-27T01:00:00Z", meta: "สมหญิง · การตลาด" };
  const item = rules.queueItem(task);
  const { waitingDays, ...shape } = item; // waitingDays ขึ้นกับเวลาปัจจุบัน ทดสอบแยกด้านล่าง
  assert.equal(Number.isInteger(waitingDays) && waitingDays >= 0, true);
  assert.deepEqual({ ...shape, request: { ...item.request, request_type: { ...item.request.request_type } } }, {
    kind: "office", id: "id-1", href: task.href, task: "รออนุมัติ", flag: "ด่วน", meta: "สมหญิง · การตลาด",
    request: { request_no: "IT06-26/080", title: "ออกแบบกล่อง", request_type: { code: "IT_WORK_ORDER", name_th: "ใบสั่งงาน IT" } },
    priority: "urgent", palette: "itwo", createdAt: "2026-11-27T01:00:00Z", officeStep: null,
  });
  const normal = rules.queueItem({ ...task, urgent: false, meta: undefined });
  assert.equal(normal.flag, null);
  assert.equal(normal.priority, null);
  assert.equal(normal.meta, "");
});

test("a 'mine' row has the same look as a request row, escapes everything from the database, and passes the stages and Thai label to the progress bar", () => {
  const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const seen = [];
  const deps = {
    escapeHtml,
    requestTypeIcon: (code) => `<svg data-icon="${code}"></svg>`,
    requestPalette: () => "it",
    progressTracker: (status, repair, options) => { seen.push({ status, repair, options }); return `<div class="progress-cell">${escapeHtml(options.label)}</div>`; },
  };
  const evil = '<img src=x onerror="alert(1)">';
  const html = rules.mineRowHtml({ id: "id-1", at: "2026-11-27T01:00:00Z", docNo: evil, typeCode: "IT_WORK_ORDER", typeName: evil, title: evil, href: '#/office?x="><script>', urgent: true, progressStatus: "pending_dept", stages: rules.PROGRESS_STAGES, label: "รอผู้จัดการแผนก" }, deps);
  assert.doesNotMatch(html, /<img|<script/, "nothing from the database becomes markup");
  assert.match(html, /class="home-mine-row"/);
  assert.match(html, /urgent-flag">ด่วน</);
  assert.match(html, /data-icon="IT_WORK_ORDER"/);
  assert.deepEqual(seen, [{ status: "pending_dept", repair: false, options: { stages: rules.PROGRESS_STAGES, label: "รอผู้จัดการแผนก" } }]);
  assert.doesNotMatch(rules.mineRowHtml({ id: "x", docNo: "A", typeCode: "IT_WORK_ORDER", typeName: "B", title: "C", href: "#/o", urgent: false, progressStatus: "approved", stages: [], label: "x" }, deps), /urgent-flag/);
});

/* ---------- ทะเบียนโมดูลบนหน้าแรก ---------- */
const task = (id, extra = {}) => ({ id, docNo: id, typeCode: "X", typeName: "X", title: id, task: "t", href: `#/o?id=${id}`, urgent: false, createdAt: "2026-11-27T01:00:00Z", ...extra });
const mineRow = (id, extra = {}) => ({ id, at: "2026-11-27T01:00:00Z", docNo: id, typeCode: "X", typeName: "X", title: id, href: `#/o?id=${id}`, urgent: false, progressStatus: "approved", stages: [], label: "x", ...extra });

test("collect gathers every registered module in parallel, skips the departments that may not see it, and keeps the others when one fails", async () => {
  const called = [];
  const registry = {
    IT_WORK_ORDER: { label: "ใบสั่งงาน IT", load: async (employee) => { called.push(["IT_WORK_ORDER", employee.id]); return { tasks: [task("a")], mine: [mineRow("m1")] }; } },
    IT_COMPUTER_REPAIR: { label: "ใบแจ้งซ่อม IT", load: async () => { called.push(["IT_COMPUTER_REPAIR"]); throw new Error("rpc down"); } },
    FUTURE: { label: "โมดูลใหม่", load: async () => ({ tasks: [task("f")], mine: [] }) },
    BROKEN: { label: "ไม่มี load" },
  };
  const result = await rules.collect(registry, { id: "me" });
  assert.deepEqual(ids(result.tasks), ["a", "f"]);
  assert.deepEqual(ids(result.mine), ["m1"]);
  assert.deepEqual(result.failed, [{ code: "IT_COMPUTER_REPAIR", label: "ใบแจ้งซ่อม IT" }]);
  assert.deepEqual(called, [["IT_WORK_ORDER", "me"], ["IT_COMPUTER_REPAIR"]]);

  // แผนกที่จำกัดโมดูล (แผนก ID เห็นแค่ใบแจ้งซ่อม IT): โมดูลที่ไม่ได้สิทธิ์ไม่ถูกเรียกเลย
  called.length = 0;
  const restricted = await rules.collect(registry, { id: "me" }, { isAllowed: (code) => code === "IT_COMPUTER_REPAIR" });
  assert.deepEqual(called, [["IT_COMPUTER_REPAIR"]]);
  assert.deepEqual(restricted.tasks, []);
  assert.deepEqual(restricted.failed, [{ code: "IT_COMPUTER_REPAIR", label: "ใบแจ้งซ่อม IT" }]);
});

test("collect never rejects: no registry, empty result, or a module that never answers (timeout) leaves the rest of the home page alone", async () => {
  assert.deepEqual(await rules.collect(undefined, {}), { tasks: [], mine: [], track: [], failed: [] });
  assert.deepEqual(await rules.collect({}, {}), { tasks: [], mine: [], track: [], failed: [] });
  assert.deepEqual(await rules.collect({ A: { label: "A", load: async () => null } }, {}), { tasks: [], mine: [], track: [], failed: [] });
  const slow = { SLOW: { label: "ช้า", load: () => new Promise(() => {}) }, OK: { label: "ปกติ", load: async () => ({ tasks: [task("ok")], mine: [] }) } };
  const result = await rules.collect(slow, {}, { timeoutMs: 20 });
  assert.deepEqual(ids(result.tasks), ["ok"]);
  assert.deepEqual(result.failed, [{ code: "SLOW", label: "ช้า" }]);
  // ไม่มีตัวจับเวลาค้างหลังตอบเสร็จ (ไม่ทำให้โปรเซสไม่จบ)
  assert.equal(rules.LOAD_TIMEOUT_MS, 3000);
});

test("collect drops malformed rows: no id, or a link that is not an in-app route", async () => {
  const registry = { X: { label: "X", load: async () => ({
    tasks: [task("ok"), task("", { id: "" }), task("js", { href: "javascript:alert(1)" }), task("abs", { href: "https://evil.example/" }), { ...task("nohref"), href: undefined }, null],
    mine: [mineRow("ok2"), mineRow("js2", { href: "javascript:alert(1)" }), mineRow("", { id: undefined })],
  }) } };
  const result = await rules.collect(registry, {});
  assert.deepEqual(ids(result.tasks), ["ok"]);
  assert.deepEqual(ids(result.mine), ["ok2"]);
  assert.deepEqual(result.failed, []);
});

/* ---------- การต่อสายใน app.js / index.html (ตรวจจากซอร์ส เพราะ app.js ต้องมี DOM) ---------- */
const read = (file) => require("node:fs").readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

test("the home page wires office work in: loader is isolated, tasks join the queue as link rows, mine rows are merged, the keyboard shortcuts skip them", () => {
  const app = read("app.js");
  assert.match(app, /function homeQueueItems\(pending, repairTasks, ncrTasks, officeTasks = \[\]\)/);
  assert.ok(app.includes("...officeTasks.map(window.MNP_OFFICE_HOME_RULES?.queueItem"));
  assert.ok(app.includes("rules.collect(window.MNP_OFFICE_HOME, employee, { isAllowed: deptModuleAllowed })"), "departments restricted to some modules (ID) do not load the others");
  // ทั้งหน้าหลักและแผง "งานถัดไป" (loadHomeQueueItems) นับงานชุดเดียวกัน
  assert.equal(app.match(/homeQueueItems\(pending, repairTasks, ncrItems\.tasks, officeItems\.tasks\)/g)?.length, 2);
  assert.ok(app.includes("officeItems.mine.map((row) => ({ at: row.at, html: window.MNP_OFFICE_HOME_RULES?.mineRowHtml?.("));
  // ลิงก์อย่างเดียว: แถว office ใช้แถวแบบ is-task ไม่มีปุ่มตัดสินใจ และคีย์ลัด A/R ข้ามแถว is-task
  assert.match(app, /item\.kind === "repair" \|\| item\.kind === "ncr" \|\| item\.kind === "office"/);
  assert.match(app, /if \(target instanceof HTMLElement && target\.closest\("\.queue-item\.is-task"\)\) return;/);
  // โมดูลสำนักงานล้ม: บอกผู้ใช้ แต่ไม่ throw (loadOfficeHome ไม่มี catch ภายนอกเพราะ collect ไม่ throw)
  assert.match(app, /if \(officeItems\.failed\.length\) showToast\(/);
});

test("index.html loads office-home.js before app.js with the same cache token as every other script", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)\?v=([^"]+)"/g)].map((match) => ({ file: match[1], token: match[2] }));
  const position = (file) => scripts.findIndex((script) => script.file === file);
  assert.ok(position("modules/office-home.js") >= 0, "office-home.js is loaded");
  assert.ok(position("modules/office-home.js") < position("app.js"), "before app.js");
  assert.equal(new Set(scripts.map((script) => script.token)).size, 1, "one token for every script");
  assert.equal(scripts[0].token, "20261221factoryabc1");
});

test("each office module announces its home work under the same code as its card, and the department rule keeps the work-order module away from department ID", () => {
  const registered = { "modules/module-itwo.js": "IT_WORK_ORDER", "modules/module-itrp.js": "IT_COMPUTER_REPAIR", "modules/module-itar.js": "IT_ACCESS_REQUEST" };
  for (const [file, code] of Object.entries(registered)) {
    const source = read(file);
    assert.ok(source.includes(`(window.MNP_OFFICE_HOME ??= {}).${code} = { label: `), `${file} registers its home work`);
    assert.ok(source.includes(", load: loadHome };"), `${file} uses its loadHome`);
    assert.ok(source.includes(`(window.MNP_OFFICE_CARDS ??= {}).${code} = api`), "same key as the card");
  }
  const access = require("../../modules/department-access.js");
  const idDept = { department: { code: "ID" } };
  assert.equal(access.moduleAllowed(idDept, "IT_WORK_ORDER"), false);
  assert.equal(access.moduleAllowed(idDept, "IT_COMPUTER_REPAIR"), true);
});

test("if office-home.js fails to load, the home page and the next-item panel skip office work instead of throwing", () => {
  const app = read("app.js");
  // loader: ไม่มี collect = ผลว่างทันที (ไม่เรียก property ของ undefined)
  assert.ok(app.includes('if (typeof rules?.collect !== "function") return { tasks: [], mine: [], track: [], failed: [] };'));
  assert.ok(app.includes("window.MNP_OFFICE_HOME_RULES?.queueItem ?? (() => null)).filter(Boolean)"));
  assert.ok(app.includes('window.MNP_OFFICE_HOME_RULES?.mineRowHtml?.(row, { escapeHtml, requestTypeIcon, requestPalette, progressTracker }) ?? ""'));
  assert.ok(!app.includes("window.MNP_OFFICE_HOME_RULES.queueItem") && !app.includes("window.MNP_OFFICE_HOME_RULES.collect") && !app.includes("window.MNP_OFFICE_HOME_RULES.mineRowHtml"), "every use is guarded");
  // รันตัวเลือกจริงของ loadOfficeHome ใน context ที่ไม่มี RULES
  const start = app.indexOf("async function loadOfficeHome(employee) {") + "async function loadOfficeHome(employee) {".length;
  const body = app.slice(start, app.indexOf(String.fromCharCode(10) + "}", start));
  assert.ok(body, "loadOfficeHome found");
  const run = new Function("window", "deptModuleAllowed", "employee", `return (async () => {${body}})();`);
  return Promise.all([
    run({}, () => true, {}).then((result) => assert.deepEqual(result, { tasks: [], mine: [], track: [], failed: [] })),
    run({ MNP_OFFICE_HOME_RULES: {} }, () => true, {}).then((result) => assert.deepEqual(result, { tasks: [], mine: [], track: [], failed: [] })),
  ]);
});

// ---- "ค้าง N วัน" นับเฉพาะวันทำงาน (ไม่รวมอาทิตย์/วันหยุดบริษัท) ตามเวลาไทย ----
// 2026-11-28 = เสาร์, 29 = อาทิตย์, 30 = จันทร์, 12-01 = อังคาร
const waited = (created, now, holidays) => rules.workingDaysWaited(created, Date.parse(now), holidays);

test("working days waited: arrived Saturday, Monday = 1 (Sunday is skipped)", () => {
  assert.equal(waited("2026-11-28T03:00:00Z", "2026-11-30T03:00:00Z"), 1);
  assert.equal(waited("2026-11-28T03:00:00Z", "2026-12-01T03:00:00Z"), 2);
});

test("working days waited: arrived today = 0, a plain weekday gap counts calendar days", () => {
  assert.equal(waited("2026-11-30T01:00:00Z", "2026-11-30T10:00:00Z"), 0);
  assert.equal(waited("2026-11-24T01:00:00Z", "2026-11-26T01:00:00Z"), 2); // อังคาร → พฤหัส
});

test("working days waited: a whole Sunday-spanning week skips one day, arriving on Sunday counts from Monday", () => {
  assert.equal(waited("2026-11-23T03:00:00Z", "2026-11-30T03:00:00Z"), 6); // จันทร์ → จันทร์ถัดไป 7 วันปฏิทิน ไม่นับอาทิตย์
  assert.equal(waited("2026-11-29T03:00:00Z", "2026-11-30T03:00:00Z"), 0, "arrived Sunday, Monday = reached today");
  assert.equal(waited("2026-11-29T03:00:00Z", "2026-12-01T03:00:00Z"), 1);
  assert.equal(waited("2026-11-27T03:00:00Z", "2026-11-29T03:00:00Z"), 1, "today is Sunday: only Saturday passed");
});

test("working days waited: company holidays are skipped (array of dates, rows, or a Set)", () => {
  // หยุด 2026-12-01 (อังคาร): เสาร์ → พุธ = จันทร์ + พุธ = 2 (ไม่นับอาทิตย์ ไม่นับอังคาร)
  assert.equal(waited("2026-11-28T03:00:00Z", "2026-12-02T03:00:00Z", ["2026-12-01"]), 2);
  assert.equal(waited("2026-11-28T03:00:00Z", "2026-12-02T03:00:00Z", [{ holiday_date: "2026-12-01" }]), 2);
  assert.equal(waited("2026-11-28T03:00:00Z", "2026-12-02T03:00:00Z", new Set(["2026-12-01"])), 2);
  assert.equal(waited("2026-11-28T03:00:00Z", "2026-12-02T03:00:00Z"), 3, "without the holiday list only Sunday is skipped");
  // เข้ามาวันหยุดบริษัท (จันทร์ 11-30) แล้ววันอังคารยังเป็นวันหยุดอีกวัน → นับจากพุธ
  assert.equal(waited("2026-11-30T03:00:00Z", "2026-12-02T03:00:00Z", ["2026-11-30", "2026-12-01"]), 0);
  assert.equal(waited("2026-11-30T03:00:00Z", "2026-12-03T03:00:00Z", ["2026-11-30", "2026-12-01"]), 1);
});

test("working days waited: the day changes at Bangkok midnight, not UTC midnight", () => {
  // 2026-11-30 16:59Z = จันทร์ 23:59 ไทย · 17:01Z = อังคาร 00:01 ไทย
  assert.equal(waited("2026-11-30T01:00:00Z", "2026-11-30T16:59:00Z"), 0);
  assert.equal(waited("2026-11-30T01:00:00Z", "2026-11-30T17:01:00Z"), 1);
  // เสาร์ 23:30 ไทย (16:30Z) → จันทร์ 00:10 ไทย (อาทิตย์ 17:10Z) = ค้าง 1 วัน
  assert.equal(waited("2026-11-28T16:30:00Z", "2026-11-29T17:10:00Z"), 1);
  // เสาร์ 06:00Z (13:00 ไทย) → อาทิตย์ 17:30Z = จันทร์ 00:30 ไทย: ผ่านเที่ยงคืนไทยแล้วจึงนับ 1 (ถ้านับแบบ UTC จะยังเป็น 0)
  assert.equal(waited("2026-11-28T06:00:00Z", "2026-11-29T17:30:00Z"), 1);
});

test("working days waited: missing/invalid/future times give 0", () => {
  assert.equal(waited(null, "2026-11-30T03:00:00Z"), 0);
  assert.equal(waited("ไม่ใช่วันที่", "2026-11-30T03:00:00Z"), 0);
  assert.equal(waited("2026-12-05T03:00:00Z", "2026-11-30T03:00:00Z"), 0);
  assert.equal(waited("2026-11-28T03:00:00Z", "2026-12-02T03:00:00Z", ["ผิดรูป", null, 5, { holiday_date: "x" }]), 3, "malformed holiday entries are ignored");
});

test("queueItem carries the working-day count; holidays that failed to load only skip Sundays", () => {
  const task = { id: "a", href: "#/office", task: "รออนุมัติ", docNo: "IT06-26/001", title: "t", typeCode: "X", typeName: "x", createdAt: "2026-11-01T03:00:00Z" };
  const saved = globalThis.MNP_WORKING_TIME;
  const realNow = Date.now;
  try {
    Date.now = () => Date.parse("2026-11-30T03:00:00Z"); // จันทร์ · ใบเข้ามาอาทิตย์ 11-01 → นับจากจันทร์ 11-02
    globalThis.MNP_WORKING_TIME = undefined; // โหลดวันหยุดไม่ได้
    const without = rules.queueItem(task).waitingDays;
    assert.equal(without, 24, "28 calendar days minus the 4 Sundays passed (8, 15, 22, 29), counted from the Monday after Sunday 11-01");
    globalThis.MNP_WORKING_TIME = { holidays: () => new Set(["2026-11-10"]) };
    assert.equal(rules.queueItem(task).waitingDays, without - 1, "a holiday on a counted weekday = one day fewer");
    assert.equal(rules.queueItem({ ...task, createdAt: null }).waitingDays, 0);
  } finally {
    Date.now = realNow;
    globalThis.MNP_WORKING_TIME = saved;
  }
});

test("the waiting days count from the time the request reached the current step (stageSince), falling back to the filing time", () => {
  // ใบ IT01-26/009: แจ้ง ศ. 27/11 09:59 · IT รับงาน จ. 30/11 11:12 (ไทย) → วันนี้ (จ. 30/11) งานของ IT ต้องเป็น "ถึงวันนี้" ไม่ใช่ค้างจาก ศ.
  const task = { id: "a", href: "#/office", task: "ส่งงาน", docNo: "IT01-26/009", title: "t", typeCode: "X", typeName: "x", createdAt: "2026-11-27T02:59:00Z" };
  const saved = globalThis.MNP_WORKING_TIME;
  const realNow = Date.now;
  try {
    Date.now = () => Date.parse("2026-11-30T05:00:00Z"); // จันทร์ 30/11 12:00 ไทย
    globalThis.MNP_WORKING_TIME = undefined;
    assert.equal(rules.queueItem(task).waitingDays, 2, "from the filing day (Fri): Sat counts, Sun does not, Mon counts");
    assert.equal(rules.queueItem({ ...task, stageSince: "2026-11-30T04:12:00Z" }).waitingDays, 0, "from the day IT took the work (today): arrived today");
    assert.equal(rules.queueItem({ ...task, stageSince: "2026-11-28T03:00:00Z" }).waitingDays, 1, "reached the step on Saturday: Monday is one working day later");
    assert.equal(rules.queueItem({ ...task, stageSince: null }).waitingDays, 2, "no stageSince (before the migration) = the filing time");
    assert.equal(rules.queueItem({ ...task, stageSince: undefined }).waitingDays, 2);
  } finally {
    Date.now = realNow;
    globalThis.MNP_WORKING_TIME = saved;
  }
});

for (const name of Object.keys(SOURCES)) {
  test(`${name}: every kind of task carries stage_since from the RPC row (stageSince is null before the column exists)`, () => {
    const stage = "2026-11-30T04:12:00Z";
    const result = build(name, {
      role: { ...ROLE_EMP, is_dept_approver: true, is_it_admin: true },
      approvals: [row(1, "pending_dept", { stage_since: stage })],
      it: [row(2, "approved", { stage_since: stage }), row(3, "in_progress")],
      mine: [row(4, "it_closed", { stage_since: stage }), row(5, "need_info"), row(6, "pending_dept", { stage_since: stage })],
    });
    assert.deepEqual(result.tasks.map((task) => [task.id, task.stageSince]), [["id-1", stage], ["id-2", stage], ["id-3", null], ["id-4", stage], ["id-5", null]]);
    assert.equal(result.tasks[2].createdAt, "2026-11-23T01:00:00Z", "createdAt is still the filing time");
    assert.equal(rules.queueItem(result.tasks[0]).waitingDays <= rules.queueItem({ ...result.tasks[0], stageSince: null }).waitingDays, true);
  });
}

test("preloadHolidays never throws and does not wait longer than the timeout", async () => {
  await rules.preloadHolidays(undefined, {});
  await rules.preloadHolidays({}, {});
  await rules.preloadHolidays({ loadHolidays: () => Promise.reject(new Error("rls")) }, {});
  await rules.preloadHolidays({ loadHolidays: () => { throw new Error("sync"); } }, {});
  const started = Date.now();
  await rules.preloadHolidays({ loadHolidays: () => new Promise(() => {}) }, {}, 50);
  assert.ok(Date.now() - started < 1000, "a hung load is abandoned");
  let seen = null;
  await rules.preloadHolidays({ loadHolidays: (client) => { seen = client; return Promise.resolve(); } }, "client");
  assert.equal(seen, "client");
});

test("app.js uses the office waitingDays when present and loads holidays alongside the office work", () => {
  const app = read("app.js");
  assert.ok(app.includes("const waitedDays = item.waitingDays ?? rules.waitingDays(item.createdAt);"));
  assert.ok(app.includes("const age = rules.waitingLabel(waitedDays);"));
  assert.ok(app.includes("rules.preloadHolidays?.(window.MNP_WORKING_TIME, sb)"));
});

/* ---------- หน้าตาของหน้าแรก (2026-12-02): จานสีต่อโมดูล ---------- */
test("office rows take their own module palette (work order blue, repair orange, access request violet, leave pink), unknown codes fall back to the caller's own", () => {
  assert.deepEqual({ ...rules.OFFICE_PALETTES }, { IT_WORK_ORDER: "itwo", IT_COMPUTER_REPAIR: "itrp", IT_ACCESS_REQUEST: "itar", HR_LEAVE: "pk" });
  assert.equal(rules.paletteOf("IT_WORK_ORDER"), "itwo");
  assert.equal(rules.paletteOf("X"), null);
  for (const [code, palette] of Object.entries(rules.OFFICE_PALETTES)) assert.equal(rules.queueItem(task("p", { typeCode: code })).palette, palette);
  assert.equal(rules.queueItem(task("p")).palette, null, "a future module without a palette entry: app.js falls back to requestPalette");
  const deps = { escapeHtml: (value) => String(value ?? ""), requestTypeIcon: () => "", requestPalette: () => "it", progressTracker: () => "" };
  const html = rules.mineRowHtml(mineRow("m", { typeCode: "IT_COMPUTER_REPAIR" }), deps);
  assert.match(html, /<a class="home-mine-row" data-module="itrp" href=/);
  assert.match(html, /class="queue-item-icon" data-module="itrp"/);
  assert.match(rules.mineRowHtml(mineRow("m", { typeCode: "FUTURE" }), deps), /data-module="it"/, "unknown code keeps requestPalette");
});

test("a 'mine' row can carry shortcut links (e.g. ขยายเวลา): drawn as sibling links outside the row link, escaped, only in-app links; rows without actions look exactly as before", () => {
  const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const deps = { escapeHtml, requestTypeIcon: () => "", requestPalette: () => "it", progressTracker: () => "<div></div>" };
  const base = { id: "x", docNo: "A", typeCode: "IT_WORK_ORDER", typeName: "B", title: "C", href: "#/o?id=1", urgent: false, progressStatus: "approved", stages: [], label: "x" };
  const without = rules.mineRowHtml(base, deps);
  assert.doesNotMatch(without, /home-mine-action/);
  assert.equal(rules.mineRowHtml({ ...base, actions: [] }, deps), without, "an empty action list changes nothing");
  const html = rules.mineRowHtml({ ...base, actions: [
    { key: "extend", label: "ขยายเวลา <b>", href: "#/o?id=1&extend=1" },
    { key: "evil", label: "ภายนอก", href: "https://example.com/" },
    { key: "nolabel", label: "", href: "#/o" },
  ] }, deps);
  assert.equal((html.match(/home-mine-action"/g) ?? []).length, 1, "only the in-app link with a label is drawn");
  assert.match(html, /<\/a><a class="home-mine-action" data-module="itwo" data-action="extend" href="#\/o\?id=1&amp;extend=1">[\s\S]*?ขยายเวลา &lt;b&gt;<\/a><\/li>$/, "a sibling of the row link, inside the same <li>, escaped");
  assert.doesNotMatch(html, /<b>|example\.com/);
});
