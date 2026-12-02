// อบรมการทำงาน (#/training): เนื้อหา ตัวตรวจคำตอบ HTML และการลงทะเบียนเมนู — modules/training-ncr.js, training-pages.js, module-training.js
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const content = require("../../modules/training-ncr.js");
const pages = require("../../modules/training-pages.js");
const read = (path) => fs.readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const params = (query) => new URLSearchParams(query);

test("the 4M+E cause categories match the real NCR response form", () => {
  const source = read("modules/module-ncr.js");
  const match = source.match(/const CAUSES = (\{[^}]*\});/);
  assert.ok(match, "CAUSES found in module-ncr.js");
  const real = vm.runInNewContext(`(${match[1]})`);
  assert.deepEqual({ ...content.CAUSES }, { ...real });
});

test("the practice form uses the field names and labels of the real response form", () => {
  const ncr = read("modules/module-ncr.js");
  const html = pages.casePage(content.CASES[0]);
  for (const label of ["เกิดจาก (4M+E)", "สาเหตุของปัญหา", "แนวทางการแก้ไขปัญหา", "แนวทางการป้องกันไม่ให้เกิดซ้ำ (ถ้ามี)"]) {
    assert.ok(ncr.includes(label), `${label} is a label of the real form`);
    assert.ok(html.includes(label), `${label} is on the practice form`);
  }
  for (const name of ["root_cause", "correction", "prevention"]) assert.match(html, new RegExp(`name="${name}" maxlength="5000"`));
  assert.equal((html.match(/name="causes"/g) ?? []).length, Object.keys(content.CAUSES).length);
  assert.equal((html.match(/class="field-required">\(จำเป็น\)/g) ?? []).length, 3, "causes, root cause and correction are required like app_ncr_respond");
  assert.equal(content.MIN_TEXT, 5, "same minimum as app_ncr_respond");
});

test("every department RB, GR, PT, BG and PK has its own mock cases", () => {
  assert.deepEqual(content.DEPARTMENTS.map((item) => item.code), ["RB", "GR", "PT", "BG", "PK"]);
  for (const dept of content.DEPARTMENTS) assert.ok(content.casesOf(dept.code).length >= 3, `${dept.code} has at least 3 cases`);
  assert.ok(content.CASES.every((item) => content.findDept(item.dept)), "every case belongs to a known department");
  assert.equal(content.findDept("QA"), null);
});

test("mock cases have unique ids, mock numbers and complete model answers", () => {
  assert.equal(new Set(content.CASES.map((item) => item.id)).size, content.CASES.length);
  assert.equal(new Set(content.CASES.map((item) => item.no)).size, content.CASES.length);
  for (const item of content.CASES) {
    assert.match(item.no, new RegExp(`^ฝึก-${item.dept}-\\d{2}$`), "mock number, never a real or TEST NCR number");
    assert.ok(Object.hasOwn(content.SOURCES, item.source), `${item.id} source`);
    assert.ok(item.qty.defect <= item.qty.sampled && item.qty.sampled <= item.qty.total, `${item.id} quantities`);
    assert.ok(item.model.causes.length > 0 && item.model.causes.every((code) => Object.hasOwn(content.CAUSES, code)), `${item.id} causes`);
    assert.equal(item.model.whys.length, 5, `${item.id} has a 5-Why chain`);
    for (const field of ["root_cause", "correction", "prevention"]) assert.ok(item.model[field].length >= content.MIN_TEXT, `${item.id} ${field}`);
    const text = JSON.stringify(item);
    assert.doesNotMatch(text, /TEST-QA|NCR-\d|บริษัท|คุณ[ก-๙]/, `${item.id} has no real number, company or person name`);
  }
});

test("every model answer passes its own checklist (no warn, no missing)", () => {
  for (const item of content.CASES) {
    const review = content.reviewAnswer(item, item.model);
    const bad = review.filter((row) => row.status === "warn" || row.status === "missing");
    assert.deepEqual(bad, [], `${item.id}: ${JSON.stringify(bad)}`);
  }
});

test("an empty answer is reported as missing, never as passed", () => {
  const review = content.reviewAnswer(content.CASES[0], {});
  assert.equal(review.length, 7);
  assert.ok(review.every((row) => row.status === "missing"), JSON.stringify(review));
  assert.deepEqual(content.tally(review), { ok: 0, warn: 0, missing: 7, self: 0 });
});

test("weak answers get a review note", () => {
  const item = content.CASES[0];
  const status = (answer, id) => content.reviewAnswer(item, answer).find((row) => row.id === id).status;
  // เล่าอาการซ้ำ
  assert.equal(status({ root_cause: item.description }, "root_specific"), "warn");
  assert.equal(status({ root_cause: "ขนาดเกินสเปค" }, "root_specific"), "warn", "too short to explain why");
  // โทษคน
  assert.equal(status({ root_cause: "พนักงานประมาทไม่ดูให้ดีตอนผลิตงานล็อตนี้" }, "root_system"), "warn");
  assert.equal(status({ root_cause: "พนักงานลืมวัดเพราะเช็กชีตไม่มีช่องให้วัดแยกตามเบ้า" }, "root_system"), "self", "blame plus a system reason goes to self-check");
  // แก้ไขไม่ได้จัดการของเสีย
  assert.equal(status({ correction: "จะระมัดระวังมากขึ้นในครั้งต่อไป" }, "correction"), "warn");
  assert.equal(status({ correction: "กักล็อตและคัดวัด 100%" }, "correction"), "ok");
  // ป้องกันเป็นแค่การอบรม
  assert.equal(status({ prevention: "อบรมพนักงานใหม่อีกครั้ง" }, "control"), "warn");
  // แก้ไขกับป้องกันเหมือนกัน
  const same = "กักล็อตทั้งหมดและคัดวัดขนาด 100% แยกชิ้นเสียทิ้ง";
  assert.equal(status({ correction: same, prevention: same }, "separated"), "warn");
  assert.equal(status({ prevention: "หัวหน้าแผนก QC วัดชิ้นแรกทุกกะ" }, "separated"), "missing", "no correction means nothing to separate yet");
  // ผู้รับผิดชอบ/ความถี่
  assert.equal(status({ prevention: "แก้ WI ให้มีการวัดแยกเบ้า" }, "owner"), "warn");
  assert.equal(status({ prevention: "หัวหน้าแผนก QC วัดชิ้นแรกทุกกะ" }, "owner"), "ok");
  // เลือกทุกหมวดเผื่อไว้
  assert.equal(status({ causes: Object.keys(content.CAUSES) }, "causes"), "warn");
  assert.equal(status({ causes: ["environment"] }, "causes"), "warn");
  assert.equal(status({ causes: ["machine", "not-a-cause"] }, "causes"), "ok");
});

test("overlap compares Thai text by character pairs and ignores spacing", () => {
  assert.equal(content.overlap("ขนาดเกินสเปค", "ขนาด เกิน สเปค มาก"), 1);
  assert.equal(content.overlap("ab", "ab"), 0, "too short to compare");
  assert.ok(content.overlap("เบ้าสึกเพราะไม่มีแผน PM", "ขนาดในโตเกินสเปค") < 0.3);
});

test("the route reader accepts only known topics, cases and the reviewer views", () => {
  const none = { topic: null, caseId: null, dept: null, view: null, sub: null };
  const uuid = "7a1d0000-0000-4000-8000-000000000001";
  assert.deepEqual(pages.readRoute(params("")), none);
  assert.deepEqual(pages.readRoute(params("topic=ncr")), { ...none, topic: "ncr" });
  assert.deepEqual(pages.readRoute(params("topic=ncr&dept=GR")), { ...none, topic: "ncr", dept: "GR" });
  assert.deepEqual(pages.readRoute(params("topic=ncr&case=gr-adhesion")), { ...none, topic: "ncr", caseId: "gr-adhesion" });
  assert.deepEqual(pages.readRoute(params("topic=ncr&view=review")), { ...none, topic: "ncr", view: "review" });
  assert.deepEqual(pages.readRoute(params(`topic=ncr&view=review&sub=${uuid.toUpperCase()}`)), { ...none, topic: "ncr", view: "review", sub: uuid });
  assert.equal(pages.readRoute(params("topic=hr")), null);
  assert.equal(pages.readRoute(params("topic=ncr&case=nope")), null);
  assert.equal(pages.readRoute(params("topic=ncr&dept=QA")), null);
  assert.equal(pages.readRoute(params("topic=ncr&dept=GR&case=gr-adhesion")), null);
  assert.equal(pages.readRoute(params("case=gr-adhesion")), null);
  assert.equal(pages.readRoute(params("dept=GR")), null);
  assert.equal(pages.readRoute(params("view=review")), null);
  assert.equal(pages.readRoute(params("topic=ncr&view=all")), null);
  assert.equal(pages.readRoute(params("topic=ncr&view=review&sub=1")), null, "sub must be a uuid");
  assert.equal(pages.readRoute(params(`topic=ncr&sub=${uuid}`)), null, "sub needs view=review");
  assert.equal(pages.readRoute(params("topic=ncr&view=review&case=gr-adhesion")), null);
});

test("the case list shows one department at a time, with what the trainee already sent", () => {
  const mine = pages.mineByCase([
    { case_id: "gr-adhesion", comments: [{ body: "ดี" }] },
    { case_id: "gr-adhesion", comments: [] },
  ]);
  assert.deepEqual(mine.get("gr-adhesion"), { sent: 2, comments: 1 });
  for (const dept of content.DEPARTMENTS) {
    const topic = pages.ncrTopicPage({ mine, dept: dept.code });
    for (const item of content.CASES) {
      assert.equal(topic.includes(`href="#/training?topic=ncr&amp;case=${item.id}"`), item.dept === dept.code, `${dept.code}: ${item.id}`);
    }
    for (const other of content.DEPARTMENTS) assert.ok(topic.includes(`href="#/training?topic=ncr&amp;dept=${other.code}"`), `tab ${other.code}`);
    assert.equal((topic.match(/aria-current="true"/g) ?? []).length, 1);
    assert.ok(topic.includes(`href="#/training?topic=ncr&amp;dept=${dept.code}" aria-current="true"`));
    assert.equal((topic.match(/ส่งแล้ว 2 ครั้ง/g) ?? []).length, dept.code === "GR" ? 1 : 0);
    assert.equal((topic.match(/ความเห็น 1/g) ?? []).length, dept.code === "GR" ? 1 : 0);
    assert.ok(!topic.includes("view=review"), "no reviewer link for a trainee");
  }
  assert.ok(pages.ncrTopicPage().includes('dept=RB" aria-current="true"'), "no department = the first one");
  assert.ok(pages.ncrTopicPage({ reviewer: true }).includes('href="#/training?topic=ncr&amp;view=review"'), "reviewers get a link to the review list");
  assert.ok(pages.caseListHtml({ mineError: true }).includes('role="alert"'));
  const sheet = pages.casePage(content.findCase("bg-zipper"));
  assert.ok(sheet.includes('href="#/training?topic=ncr&amp;dept=BG"'), "back link returns to the case's department");
  assert.ok(sheet.includes("เย็บจักร (BG)"));
});

test("pages escape what the trainee and the reviewer typed", () => {
  assert.ok(pages.chooserPage().includes('href="#/training?topic=ncr"'));
  const hostile = '<img src=x onerror=alert(1)>';
  const escaped = "&lt;img src=x onerror=alert(1)&gt;";
  const html = pages.casePage(content.CASES[0], { answer: { root_cause: hostile, correction: hostile, prevention: hostile, causes: ["machine"] } });
  assert.ok(!html.includes(hostile));
  assert.ok(html.includes(escaped));
  assert.match(html, /value="machine" checked/);
  const sent = { id: "s1", case_id: "rb-diameter", created_at: "2026-12-02T03:00:00Z", causes: ["machine"], root_cause: hostile, correction: hostile, prevention: null, comments: [{ body: hostile, author_name: hostile, created_at: "2026-12-02T04:00:00Z" }] };
  const aside = pages.mySubmissionsHtml([sent]);
  assert.ok(!aside.includes(hostile) && aside.includes(escaped));
  const row = { id: "7a1d0000-0000-4000-8000-000000000001", case_id: "rb-diameter", created_at: "2026-12-02T03:00:00Z", employee_id: "e1", employee_name: hostile, employee_no: hostile, department_code: hostile, department_name: hostile, comment_count: 0 };
  const list = pages.reviewListPage({ rows: [row] });
  assert.ok(!list.includes(hostile) && list.includes(escaped));
  const detail = pages.reviewDetailPage({ ...row, ...sent, id: row.id, attempt: 1, attempts: 1 });
  assert.ok(!detail.includes(hostile) && detail.includes(escaped));
});

test("the lesson page every trainee sees gives away no answer of a practice case", () => {
  const lesson = pages.ncrTopicPage({ mine: new Map(), dept: "RB" });
  for (const item of content.CASES) {
    for (const part of [item.model.root_cause, item.model.correction, item.model.prevention, ...item.model.whys]) {
      assert.ok(!lesson.includes(part), `${item.id}: ${part}`);
    }
    for (const lessonText of [content.FIVE_WHY_EXAMPLE.rootCause, ...content.EXAMPLES.map((row) => row.strong)]) {
      for (const part of [item.model.root_cause, item.model.correction, item.model.prevention]) {
        assert.ok(content.overlap(lessonText, part) < 0.5, `${item.id} is too close to the lesson: ${lessonText}`);
      }
    }
  }
});

test("trainees never see the model answer, the 5-Why of the case or the checklist; they see what they sent and the comments", () => {
  for (const item of content.CASES) {
    const page = pages.casePage(item, { mine: [] });
    assert.ok(!page.includes(item.model.root_cause), `${item.id}: model root cause hidden`);
    assert.ok(!page.includes(item.model.whys[0]), `${item.id}: model 5-Why hidden`);
    assert.ok(!page.includes("คำตอบตัวอย่าง") && !page.includes("training-checks") && !page.includes("ผ่านเบื้องต้น"), `${item.id}: no model answer or checklist`);
    assert.ok(page.includes(">ส่งคำตอบ</button>"));
    assert.ok(!page.includes("ตรวจคำตอบ</button>"));
  }
  const item = content.CASES[0];
  assert.ok(pages.mySubmissionsHtml([]).includes("ยังไม่ได้ส่งคำตอบของใบนี้"));
  assert.ok(pages.mySubmissionsHtml([], { status: "loading" }).includes("กำลังโหลด"));
  assert.ok(pages.mySubmissionsHtml([], { status: "error" }).includes('role="alert"'));
  const sent = [
    { id: "s2", case_id: item.id, created_at: "2026-12-02T05:00:00Z", causes: ["machine"], root_cause: "รูดายสึกเพราะไม่มีบันทึกชั่วโมง", correction: "กักล็อตทั้งหมด", prevention: null, comments: [] },
    { id: "s1", case_id: item.id, created_at: "2026-12-02T03:00:00Z", causes: ["man"], root_cause: "พนักงานไม่ระวัง", correction: "ระวังมากขึ้น", prevention: null, comments: [{ body: "ถามทำไมต่อ", author_name: "ผจก.โรงงาน", created_at: "2026-12-02T04:00:00Z" }] },
  ];
  const aside = pages.mySubmissionsHtml(sent, { justSent: "s2" });
  assert.equal((aside.match(/class="badge approved">ส่งแล้ว</g) ?? []).length, 2, "each submission says sent");
  assert.ok(aside.includes("ถามทำไมต่อ") && aside.includes("ผจก.โรงงาน"), "the reviewer's comment and name are shown");
  assert.match(aside, /is-new[\s\S]*<details open>/, "the answer just sent is open");
  assert.ok(!aside.includes(item.model.root_cause) && !aside.includes("ผ่านเบื้องต้น"));
});

test("reviewers see the answer next to the model answer, the auto check and a comment form", () => {
  const item = content.findCase("gr-cut-length");
  const sub = {
    id: "7a1d0000-0000-4000-8000-000000000002", case_id: item.id, created_at: "2026-12-02T03:00:00Z", employee_id: "e9", employee_no: "E052", employee_name: "มานพ ขึ้นรูปดี",
    department_code: "GR", department_name: "ฝ่ายผลิต GR", causes: ["machine"], root_cause: "ใบมีดทื่อเพราะไม่มีรอบเปลี่ยน", correction: "กักล็อตวัด 100%", prevention: null,
    attempt: 2, attempts: 3, comments: [{ body: "ดีขึ้นมาก", author_name: "กมล รัตนชัย", created_at: "2026-12-02T04:00:00Z" }],
  };
  const html = pages.reviewDetailPage(sub);
  assert.ok(html.includes(item.model.root_cause) && html.includes(item.model.whys[0]), "the model answer with its 5-Why");
  assert.ok(html.includes("ใบมีดทื่อเพราะไม่มีรอบเปลี่ยน"), "the trainee's answer");
  assert.ok(html.includes("ครั้งที่ 2 จาก 3"));
  assert.ok(html.includes("training-checks") && html.includes("Auto check"));
  assert.ok(html.includes('id="training-comment"') && html.includes('name="body" maxlength="2000"'));
  assert.ok(html.includes("ดีขึ้นมาก") && html.includes("กมล รัตนชัย"));
  assert.ok(html.includes(`href="#/training?topic=ncr&amp;view=review"`), "back to the list");
  assert.ok(!pages.reviewDetailPage({ ...sub, attempt: 1, attempts: 1 }).includes("ครั้งที่ 1 จาก"), "a single attempt shows no attempt counter");
  const orphan = pages.reviewDetailPage({ ...sub, case_id: "rb-retired-case" });
  assert.ok(orphan.includes("ใบฝึกนี้ไม่มีในหน้าเว็บแล้ว") && orphan.includes("ใบมีดทื่อ"), "an answer to a removed case still opens");
});

test("the review list filters by person, department and case", () => {
  const rows = [
    { id: "a", case_id: "rb-diameter", created_at: "2026-12-02T05:00:00Z", employee_id: "p1", employee_name: "หนึ่ง", employee_no: "E1", department_code: "RB", department_name: "ฝ่ายผลิต RB", comment_count: 1 },
    { id: "b", case_id: "gr-cut-length", created_at: "2026-12-02T04:00:00Z", employee_id: "p2", employee_name: "สอง", employee_no: "E2", department_code: "GR", department_name: "ฝ่ายผลิต GR", comment_count: 0 },
    { id: "c", case_id: "rb-diameter", created_at: "2026-12-02T03:00:00Z", employee_id: "p2", employee_name: "สอง", employee_no: "E2", department_code: null, department_name: null, comment_count: 0 },
  ];
  assert.deepEqual(pages.filterRows(rows, {}).map((row) => row.id), ["a", "b", "c"]);
  assert.deepEqual(pages.filterRows(rows, { person: "p2" }).map((row) => row.id), ["b", "c"]);
  assert.deepEqual(pages.filterRows(rows, { dept: "RB" }).map((row) => row.id), ["a"]);
  assert.deepEqual(pages.filterRows(rows, { caseId: "rb-diameter", person: "p2" }).map((row) => row.id), ["c"]);
  const options = pages.filterOptions(rows);
  assert.deepEqual(options.people.map(([value]) => value).sort(), ["p1", "p2"], "each person once");
  assert.ok(options.depts.some(([value, label]) => value === "" && label === "ไม่ระบุแผนก"));
  const table = pages.reviewTableHtml(rows, { person: "p2" });
  assert.ok(table.includes("2 คำตอบ"));
  assert.equal((table.match(/<tr>/g) ?? []).length, 3, "header + two rows");
  assert.ok(pages.reviewTableHtml(rows, { person: "nobody" }).includes("ไม่มีคำตอบตามตัวกรองนี้"));
  assert.ok(pages.reviewTableHtml([], {}).includes("ยังไม่มีพนักงานส่งคำตอบ"));
  assert.ok(pages.reviewListPage({ status: "error" }).includes('role="alert"'));
});

test("the answer check before sending uses the same rules as app_training_submit", () => {
  const good = { causes: ["machine"], root_cause: "ดายสึก", correction: "กักล็อต", prevention: "" };
  assert.deepEqual(content.validateAnswer(good), []);
  const names = (answer) => content.validateAnswer(answer).map((error) => error.name);
  assert.deepEqual(names({}), ["causes", "root_cause", "correction"]);
  assert.deepEqual(names({ ...good, causes: ["luck"] }), ["causes"]);
  assert.deepEqual(names({ ...good, root_cause: "  สึก \n " }), ["root_cause"], "spaces and line breaks do not count");
  assert.deepEqual(names({ ...good, correction: "ก".repeat(5001) }), ["correction"]);
  assert.deepEqual(names({ ...good, prevention: "ไม่" }), ["prevention"], "a written prevention needs 5 characters");
  assert.deepEqual(content.answerPayload({ causes: ["man", "man", "luck"], root_cause: " ดายสึก ", correction: "กักล็อต", prevention: "  " }),
    { causes: ["man"], root_cause: "ดายสึก", correction: "กักล็อต", prevention: null });
});

test("the database migration matches the page: causes, case ids, reviewer roles and lab-only access", () => {
  const sql = read("supabase/migrations/20270128010000_training_submissions.sql");
  const causes = sql.match(/causes <@ array\[([^\]]+)\]::text\[\]/)[1].match(/'([a-z]+)'/g).map((value) => value.slice(1, -1));
  assert.deepEqual(causes, Object.keys(content.CAUSES));
  const caseId = new RegExp(sql.match(/case_id ~ '([^']+)'/)[1]);
  for (const item of content.CASES) assert.match(item.id, caseId, `${item.id} fits the database check`);
  const roles = sql.match(/r\.code in \(([^)]+)\)/)[1].match(/'([a-z_]+)'/g).map((value) => value.slice(1, -1));
  const window = { MNP_TRAINING_NCR: content, MNP_TRAINING_PAGES: pages, MNP_UI_ICONS: { icon: () => "" } };
  vm.runInNewContext(read("modules/module-training.js"), { window, document: {}, console });
  assert.deepEqual([...window.MNP_REQUEST_MODULES.TRAINING.reviewerRoles], roles);
  assert.deepEqual(roles, ["admin", "factory_manager", "assistant_factory_manager", "general_manager"]);
  const allowed = sql.match(/create or replace function private\.lab_only_allowed_functions\(\)[\s\S]*?\$\$;/)[0];
  const rpcs = [...read("modules/module-training.js").matchAll(/rpc\("(app_[a-z_]+)"/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(rpcs)].sort(), ["app_training_comment", "app_training_my_submissions", "app_training_review_detail", "app_training_review_list", "app_training_submit"]);
  for (const name of rpcs) {
    assert.ok(allowed.includes(`'${name}'`), `${name} is open to lab-only accounts`);
    assert.match(sql, new RegExp(`create function public\\.${name}\\(`), `${name} is created by the migration`);
  }
});

test("only the wiring file calls the database, and nothing is kept in browser storage", () => {
  for (const path of ["modules/training-ncr.js", "modules/training-pages.js"]) {
    assert.doesNotMatch(read(path), /\bsb\.|\.rpc\(|\.from\(|localStorage|sessionStorage|indexedDB|fetch\(/, path);
  }
  assert.doesNotMatch(read("modules/module-training.js"), /\.from\(|localStorage|sessionStorage|indexedDB|fetch\(/);
});

test("the module registers a standalone sidebar entry for every signed-in employee, hidden in test mode", () => {
  const window = { MNP_TRAINING_NCR: content, MNP_TRAINING_PAGES: pages, MNP_UI_ICONS: { icon: () => "<svg></svg>" } };
  vm.runInNewContext(read("modules/module-training.js"), { window, document: {}, console });
  const entry = window.MNP_REQUEST_MODULES.TRAINING;
  assert.equal(entry.code, "TRAINING");
  assert.equal(entry.standalone, true);
  assert.equal(entry.sandbox, false, "the database refuses answers from admin test mode");
  assert.equal(entry.enabled, true);
  assert.equal(entry.navAllowed({ id: "e1" }), true);
  assert.equal(entry.navAllowed(null), false);
  assert.deepEqual(JSON.parse(JSON.stringify(entry.nav.map((item) => [item.path, item.label]))), [["training", "อบรมการทำงาน"]]);
  assert.equal(typeof entry.pages.training, "function");
  for (const code of ["TRAINING_CAUSES_REQUIRED", "TRAINING_COMMENT_INVALID", "TRAINING_NOT_FOUND"]) assert.ok(entry.errorMessages[code], code);
});

// เปิดหน้าใน vm: sb จำลองตอบ RPC ได้ (ไม่ส่ง = ไม่มี sb เหมือนยังไม่ล็อกอิน) · คืน { app, calls, page }
function openTraining({ employee = { id: "e1", department: { code: "GR" }, role: { code: "employee" } }, query = "topic=ncr", answers = {} } = {}) {
  const app = { innerHTML: "" };
  const calls = [];
  const window = { MNP_TRAINING_NCR: content, MNP_TRAINING_PAGES: pages, MNP_UI_ICONS: { icon: () => "" }, MNP_LAB_ONLY: require("../../modules/lab-only-access.js") };
  const sb = { rpc: async (name, args) => { calls.push([name, args]); return name in answers ? { data: answers[name], error: null } : { data: null, error: { message: "NOT_AUTHORIZED" } }; } };
  const context = {
    window, document: { querySelector: () => null }, console, app, state: { employee }, sb, location: { hash: "#/training" },
    shell: (html) => html, bindShell: () => {}, renderNotFound: () => { app.innerHTML = "not-found"; }, showToast: () => {}, friendlyError: (error) => String(error?.message ?? error),
  };
  vm.runInNewContext(read("modules/module-training.js"), context);
  const page = window.MNP_REQUEST_MODULES.TRAINING.pages.training;
  return { app, calls, page, location: context.location, run: async (q = query) => { await page(new URLSearchParams(q)); return app.innerHTML; } };
}

test("an answer that arrives after the user left for another module does not paint over that page", async () => {
  const rows = [{ id: "7a1d0000-0000-4000-8000-000000000001", case_id: "rb-diameter", created_at: "2026-12-02T03:00:00Z", employee_id: "p1", employee_name: "หนึ่ง", employee_no: "E1", department_code: "RB", department_name: "RB", comment_count: 0 }];
  const view = openTraining({ employee: { id: "r1", role: { code: "factory_manager" } }, answers: { app_training_review_list: rows } });
  view.location.hash = "#/training?topic=ncr&view=review";
  const pending = view.page(new URLSearchParams("topic=ncr&view=review"));
  view.location.hash = "#/ncr";
  view.app.innerHTML = "ncr-page";
  await pending;
  assert.equal(view.app.innerHTML, "ncr-page");
  assert.ok((await view.run("topic=ncr&view=review")).includes("หนึ่ง (E1)"), "the same page still paints when the user stays");
});

test("the case list opens on the employee's own department, or RB for other departments", async () => {
  const tab = async (department, query = "topic=ncr") => {
    const view = openTraining({ employee: { id: "e1", department, role: { code: "employee" } }, answers: { app_training_my_submissions: [] } });
    const html = await view.run(query);
    return html.match(/dept=([A-Z]+)" aria-current="true"/)?.[1] ?? html;
  };
  assert.equal(await tab({ code: "GR" }), "GR");
  assert.equal(await tab({ code: "PK" }), "PK");
  assert.equal(await tab({ code: "ID" }), "RB");
  assert.equal(await tab(null), "RB");
  assert.equal(await tab({ code: "GR" }, "topic=ncr&dept=BG"), "BG", "a chosen tab wins over the own department");
  assert.equal(await tab({ code: "GR" }, "topic=ncr&dept=rb"), "not-found", "department codes are upper case");
  assert.equal(await tab({ code: "GR" }, "topic=ncr&dept="), "GR", "an empty dept means none");
});

test("the review pages are for the four reviewer roles only, and lab-only accounts are not reviewers", async () => {
  const rows = [{ id: "7a1d0000-0000-4000-8000-000000000001", case_id: "rb-diameter", created_at: "2026-12-02T03:00:00Z", employee_id: "p1", employee_name: "หนึ่ง", employee_no: "E1", department_code: "RB", department_name: "RB", comment_count: 0 }];
  for (const role of ["admin", "factory_manager", "assistant_factory_manager", "general_manager"]) {
    const view = openTraining({ employee: { id: "r1", role: { code: role } }, answers: { app_training_review_list: rows, app_training_my_submissions: [] } });
    const html = await view.run("topic=ncr&view=review");
    assert.ok(html.includes("ตรวจคำตอบของพนักงาน") && html.includes("หนึ่ง (E1)"), role);
    assert.ok((await view.run("topic=ncr")).includes("view=review"), `${role} gets the link`);
  }
  for (const employee of [{ id: "t1", role: { code: "department_manager" } }, { id: "t2", role: { code: "employee" } }, { id: "l1", role: { code: "admin" }, labOnly: true }]) {
    const view = openTraining({ employee, answers: { app_training_review_list: rows, app_training_my_submissions: [] } });
    assert.equal(await view.run("topic=ncr&view=review"), "not-found", employee.labOnly ? "lab-only admin" : employee.role.code);
    assert.ok(!view.calls.some(([name]) => name === "app_training_review_list"), "no review call for a non-reviewer");
    assert.ok(!(await view.run("topic=ncr")).includes("view=review"), "and no link");
  }
});

test("the harness mock keeps trainee and reviewer apart and stores comments for the trainee", async () => {
  const { createMockSupabase } = await import("../pilot-harness-mock.mjs");
  const memory = new Map();
  const storage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  const trainee = createMockSupabase({ real: "rb", storage }).client;
  const reviewer = createMockSupabase({ real: "fm", storage }).client;
  const sent = await trainee.rpc("app_training_submit", { p_topic: "ncr", p_case_id: "rb-diameter", p_answer: { causes: ["machine"], root_cause: "ดายสึกมาก", correction: "กักล็อตทั้งหมด", prevention: null } });
  assert.match(sent.data.id, /^[0-9a-f-]{36}$/);
  assert.equal((await trainee.rpc("app_training_review_list", { p_topic: "ncr" })).error.message, "NOT_AUTHORIZED");
  const list = (await reviewer.rpc("app_training_review_list", { p_topic: "ncr" })).data;
  assert.ok(list.some((row) => row.id === sent.data.id), "the reviewer sees the new answer");
  await reviewer.rpc("app_training_comment", { p_submission_id: sent.data.id, p_body: "ถามทำไมต่อ" });
  const mine = (await createMockSupabase({ real: "rb", storage }).client.rpc("app_training_my_submissions", { p_topic: "ncr" })).data;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].comments[0].body, "ถามทำไมต่อ");
  assert.equal((await createMockSupabase({ sandbox: true, storage }).client.rpc("app_training_my_submissions", { p_topic: "ncr" })).error.message, "SANDBOX_MODULE_UNSUPPORTED");
});

test("clearing an answer empties the fields instead of resetting to the answer the form was drawn with", () => {
  const source = read("modules/module-training.js");
  assert.ok(!source.includes("form.reset()"));
  assert.ok(source.includes('field.value = ""'));
  assert.ok(source.includes("box.checked = false"));
  assert.ok(!source.includes("window.confirm("), "uses the shared confirmDialog");
});

test("lab-only accounts and the ID department see the training menu", () => {
  const labOnly = require("../../modules/lab-only-access.js");
  const dept = require("../../modules/department-access.js");
  assert.equal(labOnly.routeAllowed("training"), true);
  assert.equal(labOnly.moduleAllowed("TRAINING"), true);
  const indesign = { department: { code: "ID" }, role: { code: "employee" } };
  assert.equal(dept.moduleAllowed(indesign, "TRAINING"), true);
  assert.equal(dept.routeAllowed(indesign, "training", "TRAINING"), true);
});

test("index.html loads the training files before app.js with the shared ?v=", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)\?v=([^"]+)"/g)].map((match) => ({ path: match[1], token: match[2] }));
  const at = (path) => scripts.findIndex((item) => item.path === path);
  const app = at("app.js");
  assert.ok(at("modules/ui-icons.js") < at("modules/training-ncr.js"));
  assert.ok(at("modules/training-ncr.js") < at("modules/training-pages.js"));
  assert.ok(at("modules/training-pages.js") < at("modules/module-training.js"));
  assert.ok(at("modules/module-training.js") >= 0 && at("modules/module-training.js") < app);
  assert.equal(new Set(scripts.map((item) => item.token)).size, 1);
});
