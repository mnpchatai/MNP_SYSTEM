import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

// modules/ncr-section-edit.js: ใครเห็นปุ่ม "แก้ไข" ของส่วนไหน (ซ่อน/แสดงเท่านั้น — ฐานข้อมูลตัดสินสิทธิ์จริงใน app_ncr_edit_*) และการแสดงประวัติ ช่อง เดิม → ใหม่
// ไม่มี window ในเทสต์ ไฟล์จึงลงทะเบียนที่ globalThis (รันใน realm เดียวกับเทสต์ เพื่อให้ deepEqual เทียบอาร์เรย์ได้)
vm.runInThisContext(fs.readFileSync("modules/ncr-section-edit.js", "utf8"), { filename: "modules/ncr-section-edit.js" });
const EDIT = globalThis.MNP_NCR_SECTION_EDIT;

const person = (id, deptId, deptCode, role) => ({ id, department_id: deptId, department: { code: deptCode }, role: { code: role } });
const NCR = {
  id: "n1", status: "awaiting_signoff", reporter_id: "rep", disposed_at: "2026-10-02", responded_at: "2026-10-04", followed_up_at: "2026-10-08",
  ncr_responsibilities: [{ department_id: "d-rb", responder_id: null }],
};
const sections = (employee, overrides = {}) => EDIT.editableSections({ ...NCR, ...overrides }, employee);

test("part 1: the reporter or a QA manager or assistant manager, never other QA staff", () => {
  assert.deepEqual(sections(person("rep", "d-pk", "PK", "staff")), [1]);
  assert.deepEqual(sections(person("qm", "d-qa", "QA", "department_manager")), [1, 4]);
  assert.deepEqual(sections(person("qa", "d-qa", "QA", "assistant_department_manager")), [1, 4]);
  assert.deepEqual(sections(person("qs", "d-qa", "QA", "staff")), [4]);
  assert.deepEqual(sections(person("rm", "d-rb", "RB", "department_manager")), [3], "a manager of another department does not edit the report");
  assert.deepEqual(sections(person("x", "d-pk", "PK", "staff")), []);
});

test("part 2: the factory manager, only after the decision", () => {
  const fm = person("fm", "d-ft", "FT", "factory_manager");
  assert.deepEqual(sections(fm), [2]);
  assert.deepEqual(sections(fm, { status: "awaiting_disposition" }), []);
  assert.deepEqual(sections(fm, { disposed_at: null }), []);
  assert.deepEqual(sections(person("gm", "d-mgt", "MGT", "general_manager")), []);
  assert.deepEqual(sections(person("afm", "d-ft", "FT", "assistant_factory_manager")), [], "the assistant factory manager is not in the dispose rule");
});

test("part 3: whoever may respond, once an answer exists and it is not waiting to be answered again", () => {
  const staff = person("s1", "d-rb", "RB", "staff");
  for (const status of ["awaiting_followup", "awaiting_signoff", "awaiting_info"]) assert.deepEqual(sections(staff, { status }), [3], status);
  for (const status of ["awaiting_response", "awaiting_disposition"]) assert.deepEqual(sections(staff, { status }), [], status);
  assert.deepEqual(sections(staff, { responded_at: null, status: "awaiting_followup" }), []);
  assert.deepEqual(sections(staff, { ncr_responsibilities: [{ department_id: "d-rb", responder_id: "s2" }] }), [], "somebody else is named");
  assert.deepEqual(sections(person("s2", "d-rb", "RB", "staff"), { ncr_responsibilities: [{ department_id: "d-rb", responder_id: "s2" }] }), [3]);
  assert.deepEqual(sections(person("s3", "d-gr", "GR", "staff")), [], "another department");
});

test("part 4: QA staff after the follow-up, not while QA still has to follow up", () => {
  const qa = person("qs", "d-qa", "QA", "staff");
  assert.deepEqual(sections(qa), [4]);
  assert.deepEqual(sections(qa, { status: "awaiting_followup" }), []);
  assert.deepEqual(sections(qa, { followed_up_at: null }), []);
  assert.deepEqual(sections(qa, { status: "awaiting_response" }), [4], "the note of a returned NCR");
});

test("while the NCR waits for information only part 3 can be edited", () => {
  const waiting = { status: "awaiting_info" };
  assert.deepEqual(sections(person("rep", "d-pk", "PK", "staff"), waiting), []);
  assert.deepEqual(sections(person("qm", "d-qa", "QA", "department_manager"), waiting), []);
  assert.deepEqual(sections(person("fm", "d-ft", "FT", "factory_manager"), waiting), []);
  assert.deepEqual(sections(person("s1", "d-rb", "RB", "staff"), waiting), [3]);
});

test("closed and cancelled NCRs are locked for everyone, and bad input shows nothing", () => {
  for (const status of ["closed", "cancelled"]) {
    for (const employee of [person("rep", "d-pk", "PK", "staff"), person("qm", "d-qa", "QA", "department_manager"), person("fm", "d-ft", "FT", "factory_manager"), person("s1", "d-rb", "RB", "staff")]) {
      assert.deepEqual(sections(employee, { status }), []);
    }
  }
  assert.equal(EDIT.canEditSection(1, null, person("rep", "d-pk", "PK", "staff")), false);
  assert.equal(EDIT.canEditSection(1, NCR, null), false);
  assert.equal(EDIT.canEditSection(5, NCR, person("rep", "d-pk", "PK", "staff")), false);
});

test("what an edit will clear is told before saving", () => {
  assert.equal(EDIT.resetsSignoff({ status: "awaiting_signoff", signoff_qa_at: "2026-10-09" }), true);
  assert.equal(EDIT.resetsSignoff({ status: "awaiting_signoff" }), false, "nobody has signed yet");
  assert.equal(EDIT.resetsSignoff({ status: "awaiting_info" }), false, "waiting for information alone clears nothing: the request stays open");
  assert.equal(EDIT.resetsSignoff({ status: "awaiting_info", signoff_factory_at: "2026-10-09" }), true);
  assert.equal(EDIT.resetsSignoff({ status: "awaiting_followup" }), false);
  assert.equal(EDIT.departmentsChanged(NCR, ["d-rb"]), false);
  assert.equal(EDIT.departmentsChanged(NCR, ["d-rb", "d-gr"]), true);
  assert.equal(EDIT.departmentsChanged(NCR, ["d-gr"]), true);
  assert.equal(EDIT.departmentsChanged({ ncr_responsibilities: [{ department_id: "a" }, { department_id: "b" }] }, ["b", "a"]), false, "order does not matter");
  const unsigned = { ...NCR, status: "awaiting_followup" };
  assert.equal(EDIT.confirmMessage(1, unsigned), "");
  assert.match(EDIT.confirmMessage(1, { ...NCR, signoff_qa_at: "x" }), /ลายเซ็น/);
  assert.match(EDIT.confirmMessage(2, unsigned, { departmentIds: ["d-rb", "d-gr"] }), /ส่งกลับให้แผนกตอบใหม่/);
  assert.equal(EDIT.confirmMessage(2, unsigned, { departmentIds: ["d-rb"] }), "");
  assert.equal(EDIT.confirmMessage(2, { ...unsigned, responded_at: null }, { departmentIds: ["d-rb", "d-gr"] }), "", "no answer yet: nothing to clear");
  assert.equal(EDIT.confirmMessage(3, unsigned, { departmentIds: ["d-gr"] }), "", "only part 2 changes departments");
});

const labels = { source: { incoming: "รับเข้า" }, dispositions: { sort: "คัดแยก", scrap: "ทิ้ง" }, causes: { machine: "เครื่องจักร" } };
const ctx = { labels, formatDate: (value) => `d:${value}`, formatQty: (value) => `q:${value}`, escapeHtml: (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;") };

test("values read as people write them: labels, dates, quantities, lists, dashes for empty", () => {
  assert.equal(EDIT.formatValue("source", "incoming", ctx), "รับเข้า");
  assert.equal(EDIT.formatValue("source", "mystery", ctx), "mystery", "an unknown code is shown as it is");
  assert.equal(EDIT.formatValue("dispositions", ["sort", "scrap"], ctx), "คัดแยก, ทิ้ง");
  assert.equal(EDIT.formatValue("causes", ["machine"], ctx), "เครื่องจักร");
  assert.equal(EDIT.formatValue("departments", ["GR", "RB"], ctx), "GR + RB");
  assert.equal(EDIT.formatValue("defect_type", { code: "DIM", name: "ขนาดไม่ได้สเปค" }, ctx), "ขนาดไม่ได้สเปค", "defect types are stored as code + name and shown by name");
  assert.equal(EDIT.formatValue("defect_type", { code: "DIM" }, ctx), "DIM");
  assert.equal(EDIT.formatValue("defect_type", "ชื่อเดิม", ctx), "ชื่อเดิม");
  assert.equal(EDIT.formatValue("correction_due", "2026-10-06", ctx), "d:2026-10-06");
  assert.equal(EDIT.formatValue("qty_defect", "12.000", ctx), "q:12");
  for (const empty of [null, undefined, "", []]) assert.equal(EDIT.formatValue("root_cause", empty, ctx), "—");
  assert.equal(EDIT.formatValue("qty_returned", 0, ctx), "q:0", "zero is a value, not empty");
});

test("history rows group by editor and moment, fields in the order of the form", () => {
  const rows = [
    { id: 3, section: 3, field: "root_cause", edited_by: "e1", edited_at: "T1", reason: "r" },
    { id: 1, section: 2, field: "departments", edited_by: "e1", edited_at: "T1", reason: "r" },
    { id: 2, section: 2, field: "dispositions", edited_by: "e1", edited_at: "T1", reason: "r" },
    { id: 4, section: 1, field: "qty_total", edited_by: "e2", edited_at: "T2", reason: "other" },
  ];
  const groups = EDIT.groupEdits(rows);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].rows.map((row) => row.field), ["dispositions", "departments", "root_cause"]);
  assert.deepEqual(groups[1].rows.map((row) => row.field), ["qty_total"]);
});

test("each edit group hangs under its own edit row once; an orphan is placed by time, not lost", () => {
  const status = [
    { id: 1, action: "issue", changed_by: "e1", changed_at: "T0" },
    { id: 2, action: "edit_section2", changed_by: "e1", changed_at: "T1" },
    { id: 3, action: "signoff_reset", changed_by: "e1", changed_at: "T1" },
    { id: 4, action: "edit_reopen_response", changed_by: "e1", changed_at: "T1" },
    { id: 5, action: "respond", changed_by: "e3", changed_at: "T3" },
  ];
  const edits = [
    { id: 1, section: 2, field: "departments", edited_by: "e1", edited_at: "T1", reason: "r" },
    { id: 2, section: 3, field: "root_cause", edited_by: "e1", edited_at: "T1", reason: "r" },
    { id: 3, section: 1, field: "unit", edited_by: "e2", edited_at: "T2", reason: "orphan" },
  ];
  const entries = EDIT.timeline(status, edits);
  assert.deepEqual(entries.map((entry) => entry.item?.id ?? "orphan"), [1, 2, 3, 4, "orphan", 5]);
  assert.equal(entries[1].group.rows.length, 2, "the departments change and the cleared answer field are one event");
  assert.deepEqual(entries.filter((entry) => entry.group).map((entry) => entry.group.reason), ["r", "orphan"]);
  assert.equal(entries[2].group, null, "the signature reset row has no diff of its own");
  assert.deepEqual(EDIT.timeline(status, []).map((entry) => entry.group), [null, null, null, null, null]);
  assert.deepEqual(EDIT.timeline([], []), []);
});

test("the diff is escaped, short and carries the full values in titles", () => {
  const group = EDIT.groupEdits([
    { id: 1, section: 1, field: "product_name", old_value: '<img src=x onerror="alert(1)">', new_value: "ก".repeat(100), edited_by: "e", edited_at: "T", reason: "r" },
    { id: 2, section: 1, field: "unknown_field", old_value: null, new_value: { a: 1 }, edited_by: "e", edited_at: "T", reason: "r" },
  ])[0];
  const html = EDIT.diffHtml(group, ctx);
  assert.doesNotMatch(html, /<img/, "no raw markup from a stored value");
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, new RegExp(`title="${"ก".repeat(100)}">ก{${EDIT.MAX_VALUE_LENGTH - 1}}…<`));
  assert.match(html, /<span class="ncr-edit-field">unknown_field<\/span>/, "a field the page does not know keeps its code");
  assert.match(html, /\{&quot;a&quot;:1\}/);
  // ไม่ส่ง escapeHtml มา ก็ต้อง escape เอง (ไม่ปล่อยค่าดิบลง HTML)
  const bare = EDIT.diffHtml(group, { labels });
  assert.doesNotMatch(bare, /<img/);
  assert.match(bare, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.equal(EDIT.diffHtml({ rows: [] }, ctx), "");
  assert.equal(EDIT.diffHtml(null, ctx), "");
});

test("index.html loads the edit helper before the NCR module with the shared cache token", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const scripts = [...html.matchAll(/<script defer src="\.\/([^"?]+)\?v=([^"]+)"/g)].map((match) => ({ file: match[1], token: match[2] }));
  const at = (file) => scripts.findIndex((script) => script.file === file);
  assert.ok(at("modules/ncr-section-edit.js") >= 0 && at("modules/ncr-section-edit.js") < at("modules/module-ncr.js"));
  assert.ok(at("modules/module-ncr.js") < at("app.js"));
  assert.equal(new Set(scripts.map((script) => script.token)).size, 1);
});

test("part 4 note: required only when QA sent the NCR back, not when the factory manager changed the departments", () => {
  const waiting = { ...NCR, status: "awaiting_response" };
  const row = (id, action) => ({ id, action });
  assert.equal(EDIT.followupNoteRequired(waiting, [row(1, "respond"), row(2, "followup_return")]), true, "QA returned it");
  assert.equal(EDIT.followupNoteRequired(waiting, [row(1, "followup_return"), row(2, "edit_reopen_response")]), false, "the departments changed after the return");
  assert.equal(EDIT.followupNoteRequired(waiting, [row(1, "edit_reopen_response"), row(2, "respond"), row(3, "followup_return")]), true, "QA returned it again after the reopen");
  assert.equal(EDIT.followupNoteRequired(waiting, [row(1, "followup_return"), row(2, "followup_close"), row(3, "edit_section2"), row(4, "edit_reopen_response")]), false, "other actions in between do not matter");
  assert.equal(EDIT.followupNoteRequired(waiting, []), true, "no history row: required, like the database");
  assert.equal(EDIT.followupNoteRequired(waiting, undefined), true);
  assert.equal(EDIT.followupNoteRequired({ ...NCR, status: "awaiting_signoff" }, [row(1, "followup_return")]), false, "only an NCR waiting for the departments needs it");
});
