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

test("the route reader accepts only known topics and cases", () => {
  assert.deepEqual(pages.readRoute(params("")), { topic: null, caseId: null, dept: null });
  assert.deepEqual(pages.readRoute(params("topic=ncr")), { topic: "ncr", caseId: null, dept: null });
  assert.deepEqual(pages.readRoute(params("topic=ncr&dept=GR")), { topic: "ncr", caseId: null, dept: "GR" });
  assert.deepEqual(pages.readRoute(params("topic=ncr&case=gr-adhesion")), { topic: "ncr", caseId: "gr-adhesion", dept: null });
  assert.equal(pages.readRoute(params("topic=hr")), null);
  assert.equal(pages.readRoute(params("topic=ncr&case=nope")), null);
  assert.equal(pages.readRoute(params("topic=ncr&dept=QA")), null);
  assert.equal(pages.readRoute(params("topic=ncr&dept=GR&case=gr-adhesion")), null);
  assert.equal(pages.readRoute(params("case=gr-adhesion")), null);
  assert.equal(pages.readRoute(params("dept=GR")), null);
});

test("the case list shows one department at a time, with a tab for each department", () => {
  for (const dept of content.DEPARTMENTS) {
    const topic = pages.ncrTopicPage({ done: new Set(["gr-adhesion"]), dept: dept.code });
    for (const item of content.CASES) {
      assert.equal(topic.includes(`href="#/training?topic=ncr&amp;case=${item.id}"`), item.dept === dept.code, `${dept.code}: ${item.id}`);
    }
    for (const other of content.DEPARTMENTS) assert.ok(topic.includes(`href="#/training?topic=ncr&amp;dept=${other.code}"`), `tab ${other.code}`);
    assert.equal((topic.match(/aria-current="true"/g) ?? []).length, 1);
    assert.ok(topic.includes(`href="#/training?topic=ncr&amp;dept=${dept.code}" aria-current="true"`));
    assert.equal((topic.match(/ตรวจแล้ว/g) ?? []).length, dept.code === "GR" ? 1 : 0);
  }
  assert.ok(pages.ncrTopicPage().includes('dept=RB" aria-current="true"'), "no department = the first one");
  const sheet = pages.casePage(content.findCase("bg-zipper"));
  assert.ok(sheet.includes('href="#/training?topic=ncr&amp;dept=BG"'), "back link returns to the case's department");
  assert.ok(sheet.includes("เย็บจักร (BG)"));
});

test("pages escape what the trainee typed", () => {
  assert.ok(pages.chooserPage().includes('href="#/training?topic=ncr"'));
  const hostile = '<img src=x onerror=alert(1)>';
  const html = pages.casePage(content.CASES[0], { answer: { root_cause: hostile, correction: hostile, prevention: hostile, causes: ["machine"] } });
  assert.ok(!html.includes(hostile));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.match(html, /value="machine" checked/);
});

test("the model answer appears only after checking", () => {
  const item = content.CASES[0];
  const before = pages.resultAsideHtml(item);
  assert.ok(!before.includes("คำตอบตัวอย่าง</h2>"));
  assert.ok(before.includes("เกณฑ์ที่ใช้ตรวจ"));
  assert.ok(before.includes(" disabled"), "self-ticks wait for a check");
  const review = content.reviewAnswer(item, item.model);
  const after = pages.resultAsideHtml(item, { review, ticks: new Set(["causes"]) });
  assert.ok(after.includes("คำตอบตัวอย่าง</h2>"));
  assert.ok(after.includes("ผลตรวจเบื้องต้น"));
  assert.match(after, /data-training-tick="causes" checked/);
  assert.ok(after.includes(item.model.root_cause));
});

test("the training files store nothing and call no database", () => {
  for (const path of ["modules/training-ncr.js", "modules/training-pages.js", "modules/module-training.js"]) {
    const source = read(path);
    assert.doesNotMatch(source, /\bsb\.|\.rpc\(|\.from\(|localStorage|sessionStorage|indexedDB|fetch\(/, path);
  }
});

test("the module registers a standalone sidebar entry for every signed-in employee, sandbox included", () => {
  const window = { MNP_TRAINING_NCR: content, MNP_TRAINING_PAGES: pages, MNP_UI_ICONS: { icon: () => "<svg></svg>" } };
  vm.runInNewContext(read("modules/module-training.js"), { window, document: {}, console });
  const entry = window.MNP_REQUEST_MODULES.TRAINING;
  assert.equal(entry.code, "TRAINING");
  assert.equal(entry.standalone, true);
  assert.equal(entry.sandbox, true);
  assert.equal(entry.enabled, true);
  assert.equal(entry.navAllowed({ id: "e1" }), true);
  assert.equal(entry.navAllowed(null), false);
  assert.deepEqual(JSON.parse(JSON.stringify(entry.nav.map((item) => [item.path, item.label]))), [["training", "อบรมการทำงาน"]]);
  assert.equal(typeof entry.pages.training, "function");
});

test("the case list opens on the employee's own department, or RB for other departments", () => {
  const open = (department, query = "topic=ncr") => {
    const app = { innerHTML: "" };
    const window = { MNP_TRAINING_NCR: content, MNP_TRAINING_PAGES: pages, MNP_UI_ICONS: { icon: () => "" } };
    const context = { window, document: {}, console, app, state: { employee: { id: "e1", department } }, shell: (html) => html, bindShell: () => {}, renderNotFound: () => { app.innerHTML = "not-found"; } };
    vm.runInNewContext(read("modules/module-training.js"), context);
    window.MNP_REQUEST_MODULES.TRAINING.pages.training(new URLSearchParams(query));
    return app.innerHTML.match(/dept=([A-Z]+)" aria-current="true"/)?.[1] ?? app.innerHTML;
  };
  assert.equal(open({ code: "GR" }), "GR");
  assert.equal(open({ code: "PK" }), "PK");
  assert.equal(open({ code: "ID" }), "RB");
  assert.equal(open(null), "RB");
  assert.equal(open({ code: "GR" }, "topic=ncr&dept=BG"), "BG", "a chosen tab wins over the own department");
  assert.equal(open({ code: "GR" }, "topic=ncr&dept=rb"), "not-found", "department codes are upper case");
  assert.equal(open({ code: "GR" }, "topic=ncr&dept="), "GR", "an empty dept means none");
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
