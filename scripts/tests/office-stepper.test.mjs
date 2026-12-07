import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

// แถบขั้นตอนแบบจุดของงานระบบสำนักงานบนหน้าแรก (modules/office-stepper.js) และ "งานที่กำลังติดตาม" ของผู้ดูแลงาน IT (office-home.js buildTrack)
const require = createRequire(import.meta.url);
await import("../../modules/office-stepper.js");
await import("../../modules/office-home.js");
const stepper = globalThis.MNP_OFFICE_STEPPER;
const rules = globalThis.MNP_OFFICE_HOME_RULES;
const itwo = require("../../modules/itwo-model.js");
const itar = require("../../modules/itar-model.js");

const STAGES = rules.PROGRESS_STAGES;
const states = (step) => step.steps.map((item) => item.state);
const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");

/* ---------- ขั้นปัจจุบันของแต่ละสถานะ ---------- */
test("stepper: each open status lands on the right dot (report → dept → IT approver → working → submitted → done)", () => {
  const at = (status, extra = {}) => stepper.compute({ stages: STAGES, status, ...extra });
  assert.deepEqual(states(at("pending_dept")), ["done", "current", "todo", "todo", "todo", "todo"]);
  assert.deepEqual(states(at("pending_it_mgr")), ["done", "done", "current", "todo", "todo", "todo"]);
  assert.deepEqual(states(at("approved")), ["done", "done", "done", "current", "todo", "todo"]);
  assert.deepEqual(states(at("in_progress")), ["done", "done", "done", "current", "todo", "todo"]);
  assert.deepEqual(states(at("it_closed")), ["done", "done", "done", "done", "current", "todo"]);
  assert.deepEqual(states(at("received")), ["done", "done", "done", "done", "done", "done"], "the last dot is done, not current");
  assert.equal(at("in_progress").index, 3);
  assert.equal(at("in_progress").summary, "ขั้น 4 จาก 6: กำลังทำ");
  assert.equal(at("received").final, true);
  assert.equal(at("received").summary, "ครบทั้ง 6 ขั้นแล้ว: จบงาน");
  assert.deepEqual(at("pending_dept").steps.map((item) => item.short), ["แจ้งงาน", "อนุมัติแผนก", "อนุมัติ IT", "กำลังทำ", "ส่งงาน", "จบงาน"]);
});

test("stepper: statuses outside the flow (cancelled, rejected, unknown) or no stages draw no bar", () => {
  for (const status of ["cancelled", "rejected", "mystery", "", undefined]) assert.equal(stepper.compute({ stages: STAGES, status }), null);
  assert.equal(stepper.compute({ stages: [], status: "approved" }), null);
  assert.equal(stepper.compute({ status: "approved" }), null);
  assert.equal(stepper.html(null, escapeHtml), "");
});

/* ---------- ป้ายสถานะพิเศษ ---------- */
test("stepper: a question to the requester keeps the dot where it was asked and shows a yellow 'waiting for requester' badge (word per module)", () => {
  const asked = stepper.compute({ stages: STAGES, status: "pending_it_mgr", needInfo: true });
  assert.equal(asked.index, 2);
  assert.deepEqual(asked.badges, [{ kind: "info", text: "รอผู้แจ้งตอบ" }]);
  assert.equal(asked.summary, "ขั้น 3 จาก 6: อนุมัติ IT (รอผู้แจ้งตอบ)");
  assert.deepEqual(stepper.compute({ stages: STAGES, status: "in_progress", needInfo: true, requesterWord: "คุณ" }).badges, [{ kind: "info", text: "รอคุณตอบ" }]);
  assert.deepEqual(stepper.compute({ stages: itar.HOME_STAGES, status: "pending_dept", needInfo: true, requesterWord: "ผู้ยื่น" }).badges, [{ kind: "info", text: "รอผู้ยื่นตอบ" }]);
});

test("stepper: a rework request shows an orange badge with the round on the working dot; the first run of the work has none", () => {
  assert.deepEqual(stepper.compute({ stages: STAGES, status: "in_progress", reworkRound: 2 }).badges, [{ kind: "rework", text: "ขอแก้ไขงาน ครั้งที่ 2" }]);
  assert.deepEqual(stepper.compute({ stages: STAGES, status: "in_progress", reworkRound: 0 }).badges, []);
  // IT ถามระหว่างแก้ไขงาน: ทั้งสองป้ายอยู่ที่จุดเดียวกัน
  assert.deepEqual(stepper.compute({ stages: STAGES, status: "in_progress", reworkRound: 1, needInfo: true }).badges.map((badge) => badge.kind), ["info", "rework"]);
  assert.deepEqual(stepper.compute({ stages: STAGES, status: "approved" }).badges, [{ kind: "idle", text: "รอเริ่มงาน" }]);
});

test("stepper: an urgent order IT started before approval shows the approval dots hollow (still owed) while the current dot is 'working'", () => {
  const none = stepper.compute({ stages: STAGES, status: "in_progress", flags: { dept: false, itMgr: false } });
  assert.deepEqual(states(none), ["done", "todo", "todo", "current", "todo", "todo"]);
  assert.deepEqual(none.badges, [{ kind: "after", text: "อนุมัติตามหลัง" }]);
  const deptOnly = stepper.compute({ stages: STAGES, status: "in_progress", flags: { dept: true, itMgr: false } });
  assert.deepEqual(states(deptOnly), ["done", "done", "todo", "current", "todo", "todo"]);
  // ผู้อนุมัติกดครบแล้ว หรือไม่รู้ (ไม่ส่ง flags) = เรียงตามลำดับปกติ
  assert.deepEqual(states(stepper.compute({ stages: STAGES, status: "in_progress", flags: { dept: true, itMgr: true } })), ["done", "done", "done", "current", "todo", "todo"]);
  assert.deepEqual(states(stepper.compute({ stages: STAGES, status: "in_progress" })), ["done", "done", "done", "current", "todo", "todo"]);
  // ผู้อนุมัติยังไม่กดแต่ใบยังอยู่ที่ขั้นนั้น = ปกติ ไม่ใช่ "ตามหลัง"
  assert.deepEqual(stepper.compute({ stages: STAGES, status: "pending_dept", flags: { dept: false, itMgr: false } }).badges, []);
});

/* ---------- HTML ---------- */
test("stepper html: list semantics, aria-current on the current step only, readable summary, state text for every dot", () => {
  const html = stepper.html(stepper.compute({ stages: STAGES, status: "in_progress", needInfo: true, requesterWord: "คุณ" }), escapeHtml);
  assert.match(html, /<p class="sr-only">ขั้น 4 จาก 6: กำลังทำ \(รอคุณตอบ\)<\/p>/);
  assert.match(html, /<ol class="otrack-list" role="list">/);
  assert.equal(html.match(/aria-current="step"/g)?.length, 1);
  assert.match(html, /<li class="otrack-step is-current" aria-current="step">/);
  assert.equal(html.match(/class="otrack-step is-done"/g)?.length, 3);
  assert.equal(html.match(/class="otrack-step is-todo"/g)?.length, 2);
  assert.match(html, /แจ้งงาน<span class="sr-only"> \(เสร็จแล้ว\)<\/span>/);
  assert.match(html, /กำลังทำ<span class="sr-only"> \(ขั้นปัจจุบัน\)<\/span>/);
  assert.match(html, /จบงาน<span class="sr-only"> \(ยังไม่ถึง\)<\/span>/);
  // ป้ายอยู่ใต้ชื่อของขั้นปัจจุบันเท่านั้น
  assert.match(html, /กำลังทำ<span class="sr-only"> \(ขั้นปัจจุบัน\)<\/span><\/span><span class="otrack-badges"><span class="otrack-badge" data-kind="info">รอคุณตอบ<\/span>/);
  assert.equal(html.match(/otrack-badges/g)?.length, 1);
  assert.doesNotMatch(html, /data-final/);
});

test("stepper html: a finished order has no current step and is marked final; stage names from outside are escaped", () => {
  const html = stepper.html(stepper.compute({ stages: STAGES, status: "received" }), escapeHtml);
  assert.doesNotMatch(html, /aria-current/);
  assert.match(html, /<div class="otrack" data-final="true">/);
  const evil = '<img src=x onerror="alert(1)">';
  const custom = stepper.html(stepper.compute({ stages: [{ statuses: ["a"], label: evil, short: evil }, { statuses: ["b"], label: "x" }], status: "a" }), escapeHtml);
  assert.doesNotMatch(custom, /<img/);
  assert.match(custom, /&lt;img/);
});

test("stepper html: the access-request flow ends 'acknowledge → done' and uses its own names", () => {
  const step = stepper.compute({ stages: itar.HOME_STAGES, status: "awaiting_ack" });
  assert.deepEqual(step.steps.map((item) => item.short), ["ยื่นใบ", "อนุมัติแผนก", "อนุมัติ IT", "ปรับสิทธิ์", "รับทราบ", "จบงาน"]);
  assert.deepEqual(states(step), ["done", "done", "done", "done", "current", "todo"]);
  assert.equal(stepper.compute({ stages: itar.HOME_STAGES, status: "done" }).final, true);
  assert.equal(stepper.compute({ stages: itar.HOME_STAGES, status: "in_progress" }).index, 3);
});

/* ---------- "งานที่กำลังติดตาม" ---------- */
const ROLE_IT_ADMIN = { is_dept_approver: false, is_it_admin: true, is_it_approver: false };
const ROLE_VIEWER = { is_dept_approver: false, is_it_admin: false, is_it_approver: false, is_it_viewer: true };
const SOURCE = { code: "IT_WORK_ORDER", typeName: "ใบสั่งงาน IT", urlOf: (id) => itwo.workOrderUrl("order", { id }), titleOf: (row) => row.details };
const row = (id, status, extra = {}) => ({ id: `id-${id}`, doc_no: `IT06-26/0${id}`, status, is_urgent: false, details: `งาน ${id}`, created_at: "2026-11-20T01:00:00Z", stage_since: `2026-11-2${id}T01:00:00Z`, requester_full_name: "สมหญิง", department_name: "การตลาด", rework_round: 0, rework_due_date: null, has_dept_approved: true, has_it_mgr_approved: true, ...extra });
const build = (input) => rules.build({ model: itwo, role: ROLE_IT_ADMIN, approvals: [], it: [], mine: [], source: SOURCE, ...input });
const ids = (list) => list.map((item) => item.id);

test("track: the IT admin follows the open orders that are NOT in the to-do queue (waiting for requester / approvers / confirmation), never the same order twice", () => {
  const it = [
    row(1, "need_info", { info_stage: "it", info_return_status: "in_progress" }),
    row(2, "it_closed"),
    row(3, "pending_dept"),
    row(4, "pending_it_mgr", { has_dept_approved: true }),
    row(5, "approved"), // ต้องจัดการ: เริ่มงาน
    row(6, "in_progress"), // ต้องจัดการ: ส่งงาน
    row(7, "pending_dept", { is_urgent: true }), // ต้องจัดการ: เริ่มงานก่อนอนุมัติ
    row(8, "received"),
    row(9, "cancelled"),
  ];
  const result = build({ it });
  assert.deepEqual(ids(result.tasks), ["id-5", "id-6", "id-7"]);
  assert.deepEqual(ids(result.track).sort(), ["id-1", "id-2", "id-3", "id-4"]);
  const trackIds = new Set(ids(result.track));
  for (const task of result.tasks) assert.equal(trackIds.has(task.id), false, "no overlap with the queue");
  // จบแล้ว (received / cancelled / rejected / done) ไม่ขึ้น
  assert.deepEqual(ids(build({ it: [row(1, "received"), row(2, "cancelled"), row(3, "rejected"), row(4, "done")] }).track), []);
});

test("track: only the IT admin gets it (requester, approver, read-only IT head, nobody)", () => {
  const it = [row(1, "need_info", { info_stage: "dept" }), row(2, "it_closed")];
  assert.equal(build({ it }).track.length, 2);
  for (const role of [ROLE_VIEWER, { is_dept_approver: true }, { is_it_approver: true }, {}, null, undefined]) assert.deepEqual(build({ role, it }).track, []);
  assert.deepEqual(rules.buildTrack({ role: ROLE_IT_ADMIN, it: undefined, source: SOURCE }), []);
});

test("track: an order the IT admin filed himself shows once, in 'mine' with its stepper, not again in the tracking list", () => {
  const own = row(3, "pending_dept");
  const result = build({ it: [own, row(1, "it_closed")], mine: [own] });
  assert.deepEqual(ids(result.mine), ["id-3"]);
  assert.deepEqual(ids(result.track), ["id-1"]);
  assert.equal(result.mine[0].step.index, 1, "the 'mine' row carries the stepper state");
});

test("track: each row says who the order is waiting for and where it stands on the stepper", () => {
  const it = [
    row(1, "need_info", { info_stage: "dept", info_return_status: "pending_dept" }),
    row(2, "need_info", { info_stage: "it_mgr", info_return_status: "pending_it_mgr" }),
    row(3, "need_info", { info_stage: "it", info_return_status: "in_progress", rework_round: 2 }),
    row(4, "it_closed"),
    row(5, "pending_dept"),
    row(6, "pending_it_mgr", { has_it_mgr_approved: false }),
  ];
  const byId = Object.fromEntries(build({ it }).track.map((item) => [item.id, item]));
  assert.equal(byId["id-1"].waiting, "ผู้แจ้งตอบคำถาม (ผู้จัดการแผนกถาม)");
  assert.equal(byId["id-2"].waiting, "ผู้แจ้งตอบคำถาม (ผู้อนุมัติขั้น IT ถาม)");
  assert.equal(byId["id-3"].waiting, "ผู้แจ้งตอบคำถาม (IT ถาม)");
  assert.equal(byId["id-4"].waiting, "ผู้แจ้งยืนยันรับงาน (IT ส่งงานแล้ว)");
  assert.equal(byId["id-5"].waiting, "ผู้จัดการแผนกอนุมัติ");
  assert.equal(byId["id-6"].waiting, "ผู้อนุมัติขั้น IT อนุมัติ");
  assert.equal(byId["id-1"].step.index, 1);
  assert.equal(byId["id-2"].step.index, 2);
  assert.equal(byId["id-3"].step.index, 3);
  assert.deepEqual(byId["id-3"].step.badges.map((badge) => badge.kind), ["info", "rework"]);
  assert.equal(byId["id-4"].step.index, 4);
  assert.equal(byId["id-6"].step.index, 2);
  assert.deepEqual(byId["id-6"].step.steps.map((item) => item.state), ["done", "done", "current", "todo", "todo", "todo"]);
  assert.equal(byId["id-1"].meta, "สมหญิง · การตลาด");
  assert.equal(byId["id-1"].href, itwo.workOrderUrl("order", { id: "id-1" }));
  assert.equal(byId["id-1"].stageSince, "2026-11-21T01:00:00Z");
});

test("track: urgent first, then the order that has waited longest at its current step (stageSince, else filing time)", () => {
  const it = [
    row(1, "it_closed", { stage_since: "2026-11-25T01:00:00Z" }),
    row(2, "it_closed", { stage_since: "2026-11-22T01:00:00Z" }),
    row(3, "it_closed", { stage_since: null, created_at: "2026-11-23T01:00:00Z" }),
    row(4, "need_info", { info_stage: "it", info_return_status: "in_progress", is_urgent: true, stage_since: "2026-11-27T01:00:00Z" }),
  ];
  assert.deepEqual(ids(build({ it }).track), ["id-4", "id-2", "id-3", "id-1"]);
  assert.deepEqual(ids(rules.sortTrack([{ id: "a", createdAt: "x" }, { id: "b", createdAt: "2026-01-01T00:00:00Z" }])), ["b", "a"], "an unreadable time sorts last");
});

test("track: the access request module uses its own stages, wording and the same buildTrack (no approvals-in-flight for the registrar's own tasks)", () => {
  const it = [
    { id: "a1", doc_no: "IT08-01-26/001", status: "approved", request_type: "new", subject_name: "สมชาย", requester_name: "สมหญิง", department_name: "ผลิต", created_at: "2026-11-20T01:00:00Z", stage_since: "2026-11-20T01:00:00Z" },
    { id: "a2", doc_no: "IT08-01-26/002", status: "awaiting_ack", request_type: "new", subject_name: "สมศรี", requester_name: "สมหญิง", department_name: "ผลิต", created_at: "2026-11-21T01:00:00Z", stage_since: "2026-11-22T01:00:00Z" },
    { id: "a3", doc_no: "IT08-01-26/003", status: "need_info", info_stage: "dept", info_return_status: "pending_dept", request_type: "new", subject_name: "สมใจ", requester_name: "สมหญิง", department_name: "ผลิต", created_at: "2026-11-21T01:00:00Z", stage_since: "2026-11-23T01:00:00Z" },
    { id: "a4", doc_no: "IT08-01-26/004", status: "in_progress", request_type: "new", subject_name: "สมพร", requester_name: "สมหญิง", department_name: "ผลิต", created_at: "2026-11-21T01:00:00Z", stage_since: "2026-11-24T01:00:00Z" },
    { id: "a5", doc_no: "IT08-01-26/005", status: "done", request_type: "new", subject_name: "สมคิด", requester_name: "สมหญิง", department_name: "ผลิต", created_at: "2026-11-21T01:00:00Z", stage_since: "2026-11-24T01:00:00Z" },
  ];
  const role = { is_it_admin: true };
  const work = itar.homeWork({ role, it });
  const taken = new Set([...work.tasks, ...work.mine].map((item) => String(item.id)));
  const track = rules.buildTrack({ role, it, takenIds: taken, source: itar.homeTrackSource, stages: itar.HOME_STAGES, waitingOf: itar.trackWaiting, requesterWord: "ผู้ยื่น" });
  assert.deepEqual(work.tasks.map((item) => item.id), ["a1"], "approved = IT must pick it up; in_progress without registrar rights is not a task for this role");
  assert.deepEqual(ids(track), ["a2", "a3", "a4"], "awaiting acknowledgement (no paper ack), asked back to the requester, and IT recording — done is gone");
  const byId = Object.fromEntries(track.map((item) => [item.id, item]));
  assert.equal(byId.a2.waiting, "ผู้รับสิทธิ์รับทราบสิทธิ์ใหม่");
  assert.equal(byId.a3.waiting, "ผู้ยื่นตอบคำถาม (ผู้จัดการแผนกถาม)");
  assert.equal(byId.a4.waiting, "IT บันทึกสิทธิ์ลงทะเบียน");
  assert.equal(byId.a2.step.steps[4].short, "รับทราบ");
  assert.equal(byId.a2.step.index, 4);
  assert.deepEqual(byId.a3.step.badges, [{ kind: "info", text: "รอผู้ยื่นตอบ" }]);
  assert.equal(byId.a2.typeCode, "IT_ACCESS_REQUEST");
  // ผู้ที่ไม่ใช่ IT admin ไม่ได้ส่วนนี้
  assert.deepEqual(rules.buildTrack({ role: { is_it_admin: false }, it, source: itar.homeTrackSource, stages: itar.HOME_STAGES, waitingOf: itar.trackWaiting }), []);
});

test("track: if the stepper script fails to load the rows still list (no bar), and 'mine' falls back to the old bar", () => {
  const saved = globalThis.MNP_OFFICE_STEPPER;
  try {
    globalThis.MNP_OFFICE_STEPPER = undefined;
    const result = build({ it: [row(1, "it_closed")], mine: [row(2, "pending_dept")] });
    assert.equal(result.track[0].step, null);
    assert.equal(result.mine[0].step, null);
    const seen = [];
    const html = rules.mineRowHtml(result.mine[0], { escapeHtml, requestTypeIcon: () => "", requestPalette: () => "it", progressTracker: (status) => { seen.push(status); return '<div class="progress-cell"></div>'; } });
    assert.match(html, /progress-cell/);
    assert.deepEqual(seen, ["pending_dept"]);
  } finally {
    globalThis.MNP_OFFICE_STEPPER = saved;
  }
});

/* ---------- แถวบนหน้าแรก ---------- */
const deps = {
  escapeHtml,
  requestTypeIcon: (code) => `<svg data-icon="${code}"></svg>`,
  requestPalette: () => "it",
  waitingLabel: (days) => (days <= 0 ? "ถึงวันนี้" : `ค้าง ${days} วัน`),
  waitingTier: (days) => (days >= 5 ? "late" : days >= 2 ? "warn" : "fresh"),
};

test("track row html: palette per module, urgent flag, waiting-days chip, who-we-wait-for line, and the stepper; everything from the database is escaped", () => {
  const evil = '<img src=x onerror="alert(1)">';
  const track = build({ it: [row(1, "need_info", { info_stage: "it", info_return_status: "in_progress", is_urgent: true, details: evil, requester_full_name: evil })] }).track[0];
  const html = rules.trackRowHtml({ ...track, docNo: evil, href: '#/office?x="><script>', stageSince: new Date(Date.now() - 6 * 86400000).toISOString() }, deps);
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /<a class="home-track-row" data-module="itwo" href=/);
  assert.match(html, /urgent-flag">ด่วน</);
  assert.match(html, /data-icon="IT_WORK_ORDER"/);
  assert.match(html, /<span class="home-track-age" data-age="(warn|late)">ค้าง [0-9]+ วัน<\/span>/);
  assert.match(html, /<span class="home-track-wait"><span class="home-track-wait-tag">รอ<\/span>ผู้แจ้งตอบคำถาม \(IT ถาม\)<\/span>/);
  assert.match(html, /<ol class="otrack-list" role="list">/);
  assert.match(html, /data-kind="info">รอผู้แจ้งตอบ</);
  // ไม่มีแถบ/ไม่มีผู้รอ = แถวยังอ่านได้
  const bare = rules.trackRowHtml({ ...track, step: null, waiting: "", meta: "" }, deps);
  assert.doesNotMatch(bare, /otrack|home-track-wait|home-track-meta/);
});

test("collect merges the tracking rows of every module (valid in-app links only) and orders them across modules", async () => {
  const t = (id, extra = {}) => ({ id, docNo: id, typeCode: "X", typeName: "X", title: id, href: `#/o?id=${id}`, urgent: false, createdAt: "2026-11-27T01:00:00Z", stageSince: null, meta: "", waiting: "w", step: null, ...extra });
  const registry = {
    A: { label: "A", load: async () => ({ tasks: [], mine: [], track: [t("late", { stageSince: "2026-11-25T00:00:00Z" }), t("bad", { href: "https://evil.example/" })] }) },
    B: { label: "B", load: async () => ({ tasks: [], mine: [], track: [t("urgent", { urgent: true, stageSince: "2026-11-27T00:00:00Z" }), t("old", { stageSince: "2026-11-20T00:00:00Z" })] }) },
    C: { label: "C", load: async () => ({ tasks: [], mine: [] }) }, // โมดูลที่ไม่ส่ง track
    D: { label: "D", load: async () => { throw new Error("boom"); } },
  };
  const result = await rules.collect(registry, {});
  assert.deepEqual(ids(result.track), ["urgent", "old", "late"]);
  assert.deepEqual(result.failed, [{ code: "D", label: "D" }]);
});

/* ---------- การต่อสาย ---------- */
const read = (file) => require("node:fs").readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

test("the home page shows the tracking section only when there are rows, between 'to do' and 'my orders', and the other sections still behave as before", () => {
  const app = read("app.js");
  assert.match(app, /const trackRows = officeItems\.track \?\? \[\];/);
  assert.ok(app.includes("window.MNP_OFFICE_HOME_RULES?.trackRowHtml?.(row,"), "guarded: a missing office-home.js does not throw");
  assert.ok(app.includes('<section class="home-track" aria-labelledby="home-track-title">'));
  assert.ok(app.includes("งานที่กำลังติดตาม"));
  assert.ok(app.includes("items.length || trackSection ? `${queueSection}${trackSection}${mineSection}` : `${mineSection}${queueSection}`"));
  assert.ok(app.includes("const nothingAtAll = !showQueue && !mine.length && !trackSection;"));
  // คิว "ต้องจัดการ" ไม่เกี่ยวกับส่วนติดตาม: ใช้ items ชุดเดิม ไม่นับแถวติดตาม
  assert.equal(app.match(/homeQueueItems\(pending, repairTasks, ncrItems\.tasks, officeItems\.tasks\)/g)?.length, 2);
  // แถวติดตามไม่ใช้ class ของคิว จึงไม่ถูกคีย์ลัด J/K/A/R หรือการเลือกหลายใบจับ
  assert.doesNotMatch(read("modules/office-home.js").match(/function trackRowHtml[\s\S]*?\r?\n  }\r?\n/)[0], /queue-item(?!-icon)/);
});

test("index.html loads the stepper before office-home.js with the same cache token, and the access-request module hands its track to office-home", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)\?v=([^"]+)"/g)].map((match) => match[1]);
  assert.ok(scripts.indexOf("modules/office-stepper.js") >= 0);
  assert.ok(scripts.indexOf("modules/office-stepper.js") < scripts.indexOf("modules/office-home.js"));
  const moduleSource = read("modules/module-itar.js");
  assert.ok(moduleSource.includes("buildTrack?.({ role, it, takenIds: taken, source: model.homeTrackSource, stages: model.HOME_STAGES, waitingOf: model.trackWaiting"));
});

test("styles: the stepper respects reduced motion, the section has its own colour, and the rules stay on the home page", () => {
  const css = read("styles.css");
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.home-mine \.otrack-step\.is-current \.otrack-dot, \.home-track \.otrack-step\.is-current \.otrack-dot, \.home-queue \.otrack-step\.is-current \.otrack-dot \{ animation: otrack-pulse/);
  assert.equal(css.match(/animation: otrack-pulse/g)?.length, 1, "the only animation sits inside the no-preference query");
  assert.match(css, /\.home-track \{ --home-500: #14b8a6;/);
  assert.doesNotMatch(css, /^\.otrack-step\.is-current \.otrack-dot \{[^}]*animation/m, "no motion outside the no-preference media query");
});

/* ---------- ความคมชัดของสี (AA 4.5:1 สำหรับข้อความ · 3:1 สำหรับจุด) ---------- */
const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
const lum = (rgb) => { const [r, g, b] = rgb.map((channel) => { const c = channel / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const mix = (a, weight, b) => a.map((channel, i) => channel * weight + b[i] * (1 - weight));

test("tracking section colours: the count badge and the title on the tinted band read at 4.5:1 in both themes", () => {
  assert.ok(ratio(hex("#ffffff"), hex("#0f766e")) >= 4.5, "white on the teal badge / 'รอ' tag");
  assert.ok(ratio(hex("#134e4a"), mix(hex("#14b8a6"), 0.15, hex("#ffffff"))) >= 4.5, "title, light");
  assert.ok(ratio(hex("#99f6e4"), mix(hex("#14b8a6"), 0.15, hex("#08111f"))) >= 4.5, "title, dark");
});

test("stepper dots: every module's filled dot colour (m600 light / m400 dark) is visible at 3:1 against the card, and white on it for the check mark", () => {
  // m600 ของจานสีโมดูลที่ขึ้นหน้าแรก (styles.css [data-module=…]) · ขาวบนจุด 3:1 ขึ้นไปสำหรับเครื่องหมายถูก
  const css = read("styles.css");
  for (const name of ["itwo", "itrp", "itar"]) {
    const rule = css.match(new RegExp(`\\[data-module="${name}"\\] \\{([^}]*)\\}`))[1];
    const m600 = rule.match(/--m600:(#[0-9a-f]{6})/i)[1];
    const m400 = rule.match(/--m400:(#[0-9a-f]{6})/i)[1];
    assert.ok(ratio(hex(m600), hex("#ffffff")) >= 3, `${name} dot on a white card`);
    assert.ok(ratio(hex("#ffffff"), hex(m600)) >= 3, `${name} check mark`);
    assert.ok(ratio(hex(m400), hex("#08111f")) >= 3, `${name} dot on the dark card`);
    assert.ok(ratio(hex("#08111f"), hex(m400)) >= 3, `${name} check mark, dark`);
  }
});
