import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { randomUUID } from "node:crypto";
import { createMockSupabase, mockSupabaseScript } from "../pilot-harness-mock.mjs";

const NOW = Date.UTC(2026, 10, 3, 3, 0, 0);
function mock(options = {}) {
  const warnings = [];
  const { client, db } = createMockSupabase({ now: () => NOW, warn: (message) => warnings.push(message), ...options });
  return { sb: client, db, warnings };
}
const decide = (sb, stepId, decision, comment = "") => sb.rpc("app_approval_decision", { p_step_id: stepId, p_decision: decision, p_comment: comment });
// คิว "รอฉันอนุมัติ" แบบเดียวกับ getPendingApprovals ใน app.js (ขั้นที่ pending และเป็นขั้นปัจจุบันของใบ ระบุตัวผู้ใช้จำลอง)
async function myQueue(sb) {
  const { data } = await sb.from("approval_steps").select("*,request:requests!inner(*)").eq("status", "pending").order("created_at", { ascending: true });
  return data.filter((step) => step.step_order === step.request.current_step && step.approver_employee_id === "e1");
}

test("?id= resolves each request, with its type, steps, history and attachments", async () => {
  const { sb } = mock();
  for (const [id, code] of [["req-mt-0412", "MT_REPAIR"], ["req-ncr-0088", "NCR_CAR"], ["req-it-0057", "IT_REPAIR"], ["req-mg-0019", "MANAGEMENT"]]) {
    const { data } = await sb.from("requests").select("*,request_type:request_types(code)").eq("id", id).maybeSingle();
    assert.equal(data.id, id);
    assert.equal(data.request_type.code, code);
    const { data: steps } = await sb.from("approval_steps").select("*").eq("request_id", id).order("step_order");
    assert.ok(steps.length >= 1 && steps.every((step, index) => step.step_order === index + 1 && step.step_name));
    const { data: history } = await sb.from("request_status_history").select("*").eq("request_id", id);
    assert.ok(history.some((row) => row.from_status === null && row.to_status === "pending_approval"));
  }
  const { data: missing } = await sb.from("requests").select("*").eq("id", "nope").maybeSingle();
  assert.equal(missing, null);
  const { data: files } = await sb.from("request_attachments").select("*").eq("request_id", "req-mt-0412").order("created_at");
  assert.equal(files.length, 2);
  const paths = [files[0].storage_path, `${files[0].storage_path}.thumb.jpg`, "unknown/path.png"];
  const { data: signed } = await sb.storage.from("request-attachments").createSignedUrls(paths, 60);
  assert.deepEqual(signed.map((item) => item.path), paths);
  assert.match(signed[0].signedUrl, /^data:image\/svg\+xml/);
  assert.equal(signed[1].signedUrl, signed[0].signedUrl);
  assert.equal(signed[2].signedUrl, null);
});

test("the mock employee is an MT department manager with two approvals and mixed repair work", async () => {
  const { sb } = mock();
  const { data: me } = await sb.from("employees").select("*").eq("auth_user_id", "u1").eq("is_active", true).maybeSingle();
  assert.equal(me.role.code, "department_manager");
  const { data: mtType } = await sb.from("request_types").select("*").eq("code", "MT_REPAIR").maybeSingle();
  assert.equal(mtType.owning_department_id, me.department_id);
  assert.deepEqual((await myQueue(sb)).map((step) => step.request.request_no), ["NCR-2569-0088", "MT-2569-0412"]);
  const { data: repairs } = await sb.from("requests").select("*").in("status", ["pending_assign", "assigned", "in_progress", "pending_verify"]).order("created_at", { ascending: true });
  assert.deepEqual(repairs.map((row) => row.status), ["pending_verify", "in_progress", "assigned", "pending_assign"]);
  assert.ok(repairs.find((row) => row.status === "assigned").request_technicians.some((row) => row.technician_id === "e1"));
});

test("approving an intermediate step moves current_step without a history row and leaves the queue", async () => {
  const { sb, db } = mock();
  const historyBefore = db.request_status_history.length;
  assert.equal((await decide(sb, "req-ncr-0088-s2", "approved", "รับทราบ")).error, null);
  const { data: request } = await sb.from("requests").select("*").eq("id", "req-ncr-0088").maybeSingle();
  assert.equal(request.status, "pending_approval");
  assert.equal(request.current_step, 3);
  const { data: step } = await sb.from("approval_steps").select("*").eq("id", "req-ncr-0088-s2").maybeSingle();
  assert.deepEqual([step.status, step.acted_by, step.comment, typeof step.acted_at], ["approved", "e1", "รับทราบ", "string"]);
  assert.equal(db.request_status_history.length, historyBefore);
  assert.deepEqual((await myQueue(sb)).map((row) => row.request_id), ["req-mt-0412"]);
  assert.equal((await decide(sb, "req-ncr-0088-s2", "approved")).error.message, "STEP_NOT_PENDING");
});

test("approving the last repair step sends it to pending_assign and records history", async () => {
  const { sb } = mock();
  assert.equal((await decide(sb, "req-mt-0412-s2", "approved")).error, null);
  const { data: request } = await sb.from("requests").select("*").eq("id", "req-mt-0412").maybeSingle();
  assert.deepEqual([request.status, request.current_step, typeof request.approved_at], ["pending_assign", 0, "string"]);
  const { data: history } = await sb.from("request_status_history").select("*").eq("request_id", "req-mt-0412").order("created_at", { ascending: false }).limit(1);
  assert.deepEqual([history[0].from_status, history[0].to_status, history[0].changed_by], ["pending_approval", "pending_assign", "e1"]);
  const { count } = await sb.from("requests").select("id", { count: "exact", head: true }).eq("status", "pending_assign");
  assert.equal(count, 2);
});

test("decisions are checked: comment required, someone else's step, not the current step", async () => {
  const { sb } = mock();
  assert.equal((await decide(sb, "req-mt-0412-s2", "rejected", "")).error.message, "COMMENT_REQUIRED");
  assert.equal((await decide(sb, "req-it-0057-s2", "approved")).error.message, "NOT_AUTHORIZED");
  assert.equal((await decide(sb, "req-ncr-0088-s3", "approved")).error.message, "STEP_NOT_CURRENT");
  assert.equal((await decide(sb, "req-mt-0412-s2", "acknowledged")).error.message, "DECISION_NOT_ALLOWED");
  assert.equal((await decide(sb, "req-mt-0412-s2", "rejected", "ไม่ใช่งานซ่อม ส่งแผนกผลิตแก้เอง")).error, null);
  const { data } = await sb.from("requests").select("*").eq("id", "req-mt-0412").maybeSingle();
  assert.equal(data.status, "rejected");
});

test("more_info then resubmit returns the step to the queue", async () => {
  const { sb, db } = mock();
  // ใบที่ผู้ใช้จำลองยื่นเอง: สร้างใหม่ ขั้นแรกเป็นของผู้ใช้จำลอง
  const { data: types } = await sb.from("request_types").select("*").eq("code", "IT_REPAIR");
  const { data: id } = await sb.rpc("app_create_request", { p_type_id: types[0].id, p_title: "เมาส์เสีย", p_description: "คลิกขวาไม่ติด", p_priority: "low", p_details: {}, p_cc_department_ids: [] });
  const step = db.approval_steps.find((row) => row.request_id === id && row.step_order === 1);
  assert.equal((await decide(sb, step.id, "more_info", "ขอรหัสอุปกรณ์")).error, null);
  assert.equal(db.requests.find((row) => row.id === id).status, "more_info");
  assert.equal((await sb.rpc("app_resubmit_request", { p_request_id: id, p_comment: "PC-MT-07" })).error, null);
  const request = db.requests.find((row) => row.id === id);
  assert.deepEqual([request.status, request.current_step, step.status], ["pending_approval", 1, "pending"]);
  assert.deepEqual(db.request_status_history.filter((row) => row.request_id === id).map((row) => [row.from_status, row.to_status, row.note]),
    [[null, "pending_approval", null], ["pending_approval", "more_info", "ขอรหัสอุปกรณ์"], ["more_info", "pending_approval", "PC-MT-07"]]);
  assert.equal((await sb.rpc("app_resubmit_request", { p_request_id: id })).error.message, "REQUEST_NOT_AWAITING_INFO");
});

test("general requests take app_update_request_status approved → in_progress → completed only", async () => {
  const { sb, db } = mock();
  const { data: types } = await sb.from("request_types").select("*").eq("code", "IT_REPAIR");
  const { data: id } = await sb.rpc("app_create_request", { p_type_id: types[0].id, p_title: "ขอสิทธิ์ ERP", p_description: "ขอสิทธิ์ดูรายงานคลัง" });
  assert.equal((await sb.rpc("app_update_request_status", { p_request_id: id, p_status: "in_progress" })).error.message, "INVALID_TRANSITION");
  db.requests.find((row) => row.id === id).status = "approved";
  assert.equal((await sb.rpc("app_update_request_status", { p_request_id: id, p_status: "in_progress" })).error, null);
  assert.equal((await sb.rpc("app_update_request_status", { p_request_id: id, p_status: "completed" })).error, null);
  assert.equal(db.requests.find((row) => row.id === id).status, "completed");
  assert.equal((await sb.rpc("app_update_request_status", { p_request_id: "req-mt-0405", p_status: "in_progress" })).error.message, "REPAIR_USES_OWN_WORKFLOW");
});

test("MT form: repair departments, machines, doc number, and the new request shows up in reads", async () => {
  const { sb } = mock();
  const { data: departments } = await sb.from("departments").select("id,code,name_th").eq("is_active", true).eq("is_repair_site", true).order("code");
  assert.deepEqual(departments.map((row) => row.code), ["MT", "QA", "RB"]);
  const { data: machines } = await sb.from("machines").select("*").eq("is_active", true).order("sort_order");
  assert.ok(machines.length >= 6);
  const rb = departments.find((row) => row.code === "RB");
  assert.equal((await sb.rpc("app_peek_repair_doc_number", { p_department_id: rb.id })).data, "MT-2569-0413");
  const machine = machines.find((row) => row.department_id === rb.id);
  const wrongMachine = machines.find((row) => row.department_id !== rb.id);
  const args = { p_department_id: rb.id, p_machine_id: wrongMachine.id, p_doc_type: "repair", p_description: "ฮีตเตอร์ไม่ร้อน", p_is_urgent: true, p_needed_date: null, p_requester_name: "" };
  assert.equal((await sb.rpc("app_create_repair_request", args)).error.message, "MACHINE_NOT_FOUND");
  const { data: id, error } = await sb.rpc("app_create_repair_request", { ...args, p_machine_id: machine.id });
  assert.equal(error, null);
  const { data: created } = await sb.from("requests").select("*").eq("id", id).maybeSingle();
  assert.deepEqual([created.request_no, created.status, created.machine_code, created.request_type.code], ["MT-2569-0413", "pending_approval", machine.code, "MT_REPAIR"]);
  const { data: list } = await sb.from("requests").select("*").order("created_at", { ascending: false }).limit(1);
  assert.equal(list[0].id, id);
  assert.ok((await myQueue(sb)).some((step) => step.request_id === id));
  assert.equal((await sb.rpc("app_peek_repair_doc_number", {})).data, "MT-2569-0414");
});

test("repair workflow: assign, start, finish, verify", async () => {
  const { sb, db } = mock();
  const id = "req-mt-0405";
  assert.equal((await sb.rpc("app_start_repair_work", { p_request_id: id })).error.message, "REQUEST_NOT_ASSIGNED");
  assert.equal((await sb.rpc("app_assign_repair_technician", { p_request_id: id, p_technician_ids: ["e2", "e8"], p_execution_plan: "immediate" })).error, null);
  const { data: techs } = await sb.from("request_technicians").select("technician_id").eq("request_id", id);
  assert.deepEqual(techs.map((row) => row.technician_id), ["e2", "e8"]);
  await sb.rpc("app_start_repair_work", { p_request_id: id });
  await sb.rpc("app_finish_repair_work", { p_request_id: id, p_cause_analysis: "สายพานเก่า", p_parts_used_items: [] });
  assert.equal(db.requests.find((row) => row.id === id).status, "pending_verify");
  // ผู้แจ้งใบนี้คือ e4 ผู้ใช้จำลองตรวจรับไม่ได้
  assert.equal((await sb.rpc("app_verify_repair", { p_request_id: id, p_result: "pass" })).error.message, "NOT_AUTHORIZED");
  assert.equal((await sb.rpc("app_verify_repair", { p_request_id: "req-mt-0390", p_result: "fail" })).error.message, "NOTE_REQUIRED");
  assert.equal((await sb.rpc("app_verify_repair", { p_request_id: "req-mt-0390", p_result: "pass", p_note: "ไฟติดครบ" })).error, null);
  assert.equal(db.requests.find((row) => row.id === "req-mt-0390").status, "completed");
  assert.equal(db.request_verifications.length, 1);
});

test("query coverage: head counts, in, not/is, ilike, order and limit", async () => {
  const { sb } = mock();
  const { count, data } = await sb.from("requests").select("id", { count: "exact", head: true }).eq("requester_id", "e1");
  assert.equal(data, null);
  assert.equal(count, 7);
  assert.equal((await sb.from("notifications").select("id", { count: "exact", head: true }).eq("recipient_id", "e1").is("read_at", null)).count, 2);
  await sb.from("notifications").update({ read_at: new Date(NOW).toISOString() }).eq("recipient_id", "e1").is("read_at", null);
  assert.equal((await sb.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null)).count, 0);
  const { data: like } = await sb.from("requests").select("*").ilike("request_no", "%MT-2569-04_2%");
  assert.deepEqual(like.map((row) => row.id), ["req-mt-0412"]);
  const { data: escaped } = await sb.from("requests").select("*").ilike("request_no", "%\\%%");
  assert.deepEqual(escaped, []);
  const { data: firstTwo } = await sb.from("requests").select("*").order("created_at", { ascending: false }).limit(2);
  assert.deepEqual(firstTwo.map((row) => row.id), ["req-mt-0412", "req-ncr-0088"]);
  const { data: withStep } = await sb.from("approval_steps").select("*").not("acted_by", "is", null).eq("request_id", "req-ncr-0088");
  assert.deepEqual(withStep.map((row) => row.id), ["req-ncr-0088-s1"]);
  // ผลที่อ่านได้เป็นสำเนา แก้แล้วไม่กระทบข้อมูลในหน่วยความจำ
  firstTwo[0].status = "completed";
  assert.equal((await sb.from("requests").select("*").eq("id", "req-mt-0412").maybeSingle()).data.status, "pending_approval");
});

test("unknown tables, filters and RPCs warn once and return empty", async () => {
  const { sb, warnings } = mock();
  assert.deepEqual((await sb.from("no_such_table").select("*")).data, []);
  await sb.from("no_such_table").select("*");
  assert.deepEqual((await sb.from("requests").select("*").textSearch("title", "x").textSearch("title", "y")).data.length, 12);
  assert.equal((await sb.rpc("app_no_such_rpc")).data, null);
  await sb.rpc("app_no_such_rpc");
  assert.equal(warnings.length, 3);
});

test("?empty=1 has no requests but keeps the form fixtures", async () => {
  const { sb } = mock({ empty: true });
  assert.deepEqual((await sb.from("requests").select("*")).data, []);
  assert.deepEqual((await sb.from("approval_steps").select("*").eq("status", "pending")).data, []);
  assert.equal((await sb.from("notifications").select("id", { count: "exact", head: true })).count, 0);
  assert.ok((await sb.from("machines").select("*")).data.length >= 6);
});

test("the served script is self-contained: installs window.supabase and stubs cross-origin fetch", async () => {
  const calls = [];
  const window = {
    navigator: {}, location: { search: "?empty=1", href: "http://localhost:5181/pilot-shell.html", origin: "http://localhost:5181" },
    console: { warn: () => {} }, URL, URLSearchParams, Response,
    fetch(input) { calls.push(String(input)); return Promise.resolve(new Response("same")); },
  };
  vm.runInNewContext(mockSupabaseScript(), { window });
  assert.equal(typeof window.supabase.createClient, "function");
  assert.equal(window.createMockSupabase, undefined);
  const sb = window.supabase.createClient();
  assert.equal((await sb.from("requests").select("id", { count: "exact", head: true })).count, 0);
  // เส้นทางเขียนผ่านสคริปต์ที่เสิร์ฟจริง: จับการอ้างตัวแปรนอกฟังก์ชันใน RPC ด้วย
  const { data: id, error } = await sb.rpc("app_create_repair_request", { p_department_id: "dep-rb", p_machine_id: "m-hcm03", p_description: "เครื่องหยุดเอง" });
  assert.equal(error, null);
  const { data: steps } = await sb.from("approval_steps").select("*").eq("request_id", id);
  assert.equal((await sb.rpc("app_approval_decision", { p_step_id: steps[0].id, p_decision: "approved", p_comment: "" })).error, null);
  assert.equal((await sb.from("requests").select("*").eq("id", id).maybeSingle()).data.status, "pending_assign");
  assert.equal(await (await window.fetch("https://script.google.com/macros/x")).text(), "{}");
  assert.equal(await (await window.fetch("/modules/x.js")).text(), "same");
  assert.deepEqual(calls, ["/modules/x.js"]);
  assert.equal(typeof window.navigator.serviceWorker.register, "function");
});

test("?ncr=1 has only NCRs, one per step, and each role moves an NCR to the next role through the app_ncr_* RPCs", async () => {
  // storage แชร์ระหว่าง mock แต่ละตัว = สลับผู้ใช้ด้วย ?as= แล้วโหลดหน้าใหม่ ใบยังเดินต่อจากเดิม
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };
  const as = (id) => mock({ ncr: true, as: id, storage });
  const first = as("e5");
  assert.equal(first.db.requests.length, 0, "no requests other than NCR");
  const { data: statuses } = await first.sb.from("ncr_reports").select("status");
  assert.deepEqual([...new Set(statuses.map((row) => row.status))].sort(), ["awaiting_disposition", "awaiting_followup", "awaiting_info", "awaiting_response", "awaiting_signoff", "closed"]);
  const { data: me } = await first.sb.from("employees").select("*").eq("auth_user_id", (await first.sb.auth.getSession()).data.session.user.id).maybeSingle();
  assert.equal(me.id, "e5", "?as= signs in as that employee");

  const id = "ncr-QA060-26";
  const status = async (sb) => (await sb.from("ncr_reports").select("*").eq("id", id).maybeSingle()).data;
  const call = async (who, name, args) => (await as(who).sb.rpc(name, { p_ncr_id: id, ...args })).error?.message ?? null;
  assert.equal(await call("e9", "app_ncr_dispose", { p_dispositions: ["sort"], p_department_ids: ["dep-rb"] }), "NOT_AUTHORIZED", "only the factory manager disposes");
  assert.equal(await call("e5", "app_ncr_dispose", { p_dispositions: ["sort"], p_department_ids: ["dep-rb", "dep-mt"], p_responder_ids: ["e9"] }), null);
  let row = await status(as("e1").sb);
  assert.equal(row.status, "awaiting_response");
  assert.deepEqual(row.ncr_responsibilities.map((item) => [item.department.code, item.responder_id, item.share]), [["RB", "e9", 0.5], ["MT", null, 0.5]]);
  assert.equal(await call("e10", "app_ncr_respond", { p_causes: ["machine"], p_root_cause: "สึก", p_correction: "ปรับ", p_prevention: "" }), "NOT_AUTHORIZED", "a named responder shuts out the rest of RB");
  assert.equal(await call("e9", "app_ncr_respond", { p_causes: ["machine"], p_root_cause: "สึก", p_correction: "ปรับ", p_prevention: "" }), null);
  assert.equal(await call("e3", "app_ncr_followup", { p_result: "close" }), "NCR_PREVENTION_REQUIRED");
  assert.equal(await call("e9", "app_ncr_submit_prevention", { p_prevention: "ตรวจแม่พิมพ์ทุกกะ" }), null);
  assert.equal(await call("e3", "app_ncr_followup", { p_result: "close" }), null);
  assert.equal(await call("e5", "app_ncr_signoff", {}), "NOT_AUTHORIZED", "QA signs first");
  assert.equal(await call("e11", "app_ncr_signoff", {}), null);
  assert.equal(await call("e5", "app_ncr_request_info", { p_note: "ขอผลวัดซ้ำ" }), null);
  assert.equal((await status(as("e9").sb)).status, "awaiting_info");
  assert.equal(await call("e9", "app_ncr_answer_info", { p_note: "แนบผลวัดซ้ำแล้ว" }), null);
  assert.equal(await call("e5", "app_ncr_signoff", {}), null);
  assert.equal(await call("e7", "app_ncr_signoff", {}), null);
  row = await status(as("e3").sb);
  assert.equal(row.status, "closed");
  const { data: history } = await as("e3").sb.from("ncr_status_history").select("*").eq("ncr_id", id).order("id");
  assert.deepEqual(history.map((entry) => entry.action), ["issue", "dispose", "respond", "followup_close", "signoff_qa", "request_info", "answer_info", "signoff_factory", "signoff_gm"]);

  const issued = (await as("e1").sb.rpc("app_ncr_issue", { p_product_name: "ยางทดสอบ", p_qty_total: 10, p_qty_defect: 2, p_unit: "ชิ้น", p_source: "in_process", p_defect_type_code: "dimension", p_description: "ทดสอบออกใบใหม่" })).data;
  assert.equal(issued.ncr_no, "QA062/26");
  assert.equal((await as("e5").sb.from("ncr_reports").select("*").eq("id", issued.id).maybeSingle()).data.status, "awaiting_disposition");
  assert.equal(mock({ as: "e5" }).db.employees.find((row) => row.id === "e1").auth_user_id, "u1", "?as= only applies to the NCR scenario");
});

test("?ncr=1 edit RPCs follow the database rules: reason, version, no-change, signature reset, awaiting_info only part 3, departments change keeps part 4", async () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };
  const as = (id) => mock({ ncr: true, as: id, storage });
  const id = "ncr-QA060-26";
  const row = async () => (await as("e5").sb.from("ncr_reports").select("*").eq("id", id).maybeSingle()).data;
  const step = async (who, name, args) => (await as(who).sb.rpc(name, { p_ncr_id: id, ...args })).error?.message ?? null;
  assert.equal(await step("e5", "app_ncr_dispose", { p_dispositions: ["sort"], p_department_ids: ["dep-rb"] }), null);
  assert.equal(await step("e9", "app_ncr_respond", { p_causes: ["machine"], p_root_cause: "แม่พิมพ์สึก", p_correction: "เปลี่ยนแม่พิมพ์", p_prevention: "ตรวจแม่พิมพ์ทุกกะ" }), null);
  assert.equal(await step("e3", "app_ncr_followup", { p_result: "close", p_note: "ติดตามแล้ว" }), null);
  assert.equal(await step("e11", "app_ncr_signoff", {}), null);
  const report = async (who, version, over = {}) => {
    const current = await row();
    return as(who).sb.rpc("app_ncr_edit_report", {
      p_ncr_id: id, p_expected_updated_at: version ?? current.updated_at, p_reason: "พิมพ์ชื่อสินค้าผิด", p_product_code: null, p_product_name: current.product_name, p_customer_name: null, p_customer_code: null,
      p_po_no: null, p_lot_no: null, p_qty_total: current.qty_total, p_qty_sampled: current.qty_sampled, p_qty_defect: current.qty_defect, p_qty_returned: current.qty_returned,
      p_unit: current.unit, p_source: current.source, p_defect_type_code: current.defect_type.code, p_description: current.description, ...over,
    });
  };
  assert.equal((await report("e3", null, { p_product_name: "ปะเก็นใหม่" })).error.message, "NOT_AUTHORIZED", "only the reporter or a QA manager edits part 1");
  assert.equal((await report("e9", null, { p_reason: "ab", p_product_name: "ปะเก็นใหม่" })).error.message, "NCR_EDIT_REASON_REQUIRED");
  assert.equal((await report("e9", "2000-01-01T00:00:00.000Z", { p_product_name: "ปะเก็นใหม่" })).error.message, "NCR_EDIT_CONFLICT");
  assert.equal((await report("e9")).error.message, "NCR_EDIT_NO_CHANGE");
  const done = (await report("e9", null, { p_product_name: "ปะเก็นยางใหม่", p_defect_type_code: "bubble" })).data;
  assert.deepEqual([done.changed, done.signoff_reset, done.reopened], [2, true, false]);
  let current = await row();
  assert.equal(current.status, "awaiting_signoff");
  assert.equal(current.signoff_qa_at, null, "the QA signature is cleared and the status stays");
  const { data: edits } = await as("e9").sb.from("ncr_edit_history").select("*").eq("ncr_id", id).order("id");
  assert.deepEqual(edits.map((item) => [item.section, item.field, item.reason]), [[1, "product_name", "พิมพ์ชื่อสินค้าผิด"], [1, "defect_type", "พิมพ์ชื่อสินค้าผิด"]]);
  assert.deepEqual(edits[1].new_value, { code: "bubble", name: "ฟองอากาศ/ผิวไม่เรียบ" }, "defect types are compared by code and kept with their name");
  const { data: history } = await as("e9").sb.from("ncr_status_history").select("*").eq("ncr_id", id).order("id");
  assert.deepEqual(history.slice(-2).map((item) => [item.action, item.note, item.changed_at === edits[0].edited_at]), [["edit_section1", "พิมพ์ชื่อสินค้าผิด", true], ["signoff_reset", null, true]], "the timeline can match an edit row to its status row");
  // ส่วนที่ 2: เปลี่ยนแผนกหลังตอบแล้ว = ล้างส่วนที่ 3 ส่วนที่ 4 คงไว้ ใบกลับไปรอแผนกตอบ
  const disposition = async (who, departmentIds) => (await as(who).sb.rpc("app_ncr_edit_disposition", { p_ncr_id: id, p_expected_updated_at: (await row()).updated_at, p_reason: "ให้ MT ร่วมรับผิดชอบ", p_dispositions: ["sort"], p_note: null, p_department_ids: departmentIds })).error?.message ?? "ok";
  assert.equal(await disposition("e9", ["dep-rb", "dep-mt"]), "NOT_AUTHORIZED");
  assert.equal(await disposition("e5", ["dep-rb", "dep-mt"]), "ok");
  current = await row();
  assert.deepEqual([current.status, current.root_cause, current.responded_at, current.followup_note, Boolean(current.followed_up_at)], ["awaiting_response", null, null, "ติดตามแล้ว", true]);
  assert.deepEqual(current.ncr_responsibilities.map((item) => [item.department.code, item.share]), [["RB", 0.5], ["MT", 0.5]]);
  const { data: after } = await as("e9").sb.from("ncr_status_history").select("*").eq("ncr_id", id).order("id");
  assert.deepEqual(after.slice(-2).map((item) => item.action), ["edit_section2", "edit_reopen_response"], "no signature was left to reset");
  assert.equal((await as("e9").sb.rpc("app_ncr_edit_response", { p_ncr_id: id, p_expected_updated_at: current.updated_at, p_reason: "แก้คำตอบ", p_causes: ["machine"], p_root_cause: "ก", p_correction: "ข", p_prevention: null, p_correction_due: current.issue_date, p_prevention_due: current.issue_date })).error.message, "NCR_EDIT_NOT_AVAILABLE");
  // ส่วนที่ 4: ใบที่รอแผนกตอบเพราะ ผจก.โรงงานเปลี่ยนแผนก (edit_reopen_response ล่าสุด) ไม่บังคับบันทึก · หลัง QA ส่งกลับ (followup_return ล่าสุด) บังคับอีกครั้ง
  const followupNote = async (note) => (await as("e3").sb.rpc("app_ncr_edit_followup", { p_ncr_id: id, p_expected_updated_at: (await row()).updated_at, p_reason: "แก้บันทึก", p_note: note })).error?.message ?? "ok";
  assert.equal(await followupNote(null), "ok", "a blank note is allowed while the departments changed");
  assert.equal(await step("e9", "app_ncr_respond", { p_causes: ["machine"], p_root_cause: "แม่พิมพ์สึกอีก", p_correction: "เปลี่ยนแม่พิมพ์ใหม่", p_prevention: "ตรวจแม่พิมพ์ทุกกะ" }), null);
  assert.equal(await step("e3", "app_ncr_followup", { p_result: "return", p_note: "ผลวัดยังไม่ครบ" }), null);
  assert.equal(await followupNote(null), "NCR_RETURN_NOTE_REQUIRED", "a return by QA after the reopen requires the note again");
  assert.equal(await followupNote("ผลวัดยังไม่ครบ เพิ่มรูปถ่าย"), "ok");

  // รอข้อมูลเพิ่มเติม (QA045/26): แก้ได้เฉพาะส่วนที่ 3 ล้างลายเซ็นแต่สถานะและคำขอข้อมูลไม่เปลี่ยน
  const info = "ncr-QA045-26";
  const infoRow = async () => (await as("e5").sb.from("ncr_reports").select("*").eq("id", info).maybeSingle()).data;
  let waiting = await infoRow();
  assert.equal(waiting.status, "awaiting_info");
  const reporterEdit = await as("e9").sb.rpc("app_ncr_edit_followup", { p_ncr_id: info, p_expected_updated_at: waiting.updated_at, p_reason: "แก้บันทึก", p_note: "ใหม่" });
  assert.equal(reporterEdit.error.message, "NOT_AUTHORIZED");
  const qaEdit = await as("e11").sb.rpc("app_ncr_edit_followup", { p_ncr_id: info, p_expected_updated_at: waiting.updated_at, p_reason: "แก้บันทึก", p_note: "ใหม่" });
  assert.equal(qaEdit.error.message, "NCR_EDIT_NOT_AVAILABLE", "QA cannot edit part 4 while the NCR waits for information");
  const answer = await as("e9").sb.rpc("app_ncr_edit_response", {
    p_ncr_id: info, p_expected_updated_at: waiting.updated_at, p_reason: "ตรวจซ้ำพบสาเหตุเพิ่ม", p_causes: ["machine", "method"], p_root_cause: waiting.root_cause, p_correction: waiting.correction,
    p_prevention: waiting.prevention, p_correction_due: waiting.correction_due, p_prevention_due: waiting.prevention_due,
  });
  assert.equal(answer.error, null);
  waiting = await infoRow();
  assert.equal(waiting.status, "awaiting_info", "the status does not change");
  assert.equal([waiting.signoff_qa_at, waiting.signoff_factory_at, waiting.signoff_gm_at].filter(Boolean).length, 0);
  assert.equal((await as("e5").sb.from("ncr_info_requests").select("*").eq("ncr_id", info)).data.filter((item) => !item.answered_at).length, 1, "the open request stays open");
  assert.equal(await (async () => (await as("e9").sb.rpc("app_ncr_answer_info", { p_ncr_id: info, p_note: "แนบผลวัดแล้ว" })).error?.message ?? null)(), null);
  assert.equal((await infoRow()).status, "awaiting_signoff");
});

// ราคาวัตถุดิบ (เคมี + ของซื้อ) และต้นทุนการผลิต (app_rf_prices / app_rf_price_save / app_rf_cost_data): สิทธิ์ตามแผนก/ตำแหน่งของบัญชีทดสอบ · ตรวจข้อมูลเหมือนฐานข้อมูล · ราคาสาธิตและประวัติ
test("cost RPCs: permissions follow the acting persona, prices are append-only history, validation answers RF_INVALID_PRICE", async () => {
  const { client: sb, rf, bom } = createMockSupabase({ sandbox: true, now: () => NOW });
  const as = async (id) => { assert.equal((await sb.rpc("app_sandbox_enter", { p_persona_id: id })).error, null); };
  const error = async (name, args) => (await sb.rpc(name, args)).error?.message ?? null;
  // ของซื้อของ BOM (ชนิด PURCHASED) ก่อนโหลดราคาครั้งแรก: ราคาสาธิตของซื้อใส่ให้ 2 ใน 3 ชิ้น (เรียงตามรหัส ชิ้นที่สามยังไม่มีราคา) ชิ้นงานชนิดอื่นไม่ได้ราคา
  bom.edit((current) => {
    current.items.push({ code: "P-A", kind: "PURCHASED", name: "ของซื้อ A", uom: "pcs" }, { code: "P-B", kind: "PURCHASED", name: "ของซื้อ B", uom: "kg" }, { code: "P-C", kind: "PURCHASED", name: "ของซื้อ C", uom: "m" }, { code: "FG-1", kind: "FG", name: "สินค้า", uom: "pcs" });
  });
  rf.edit((current) => {
    current.materials.push({ code: "ZNO", name: "ซิงค์ออกไซด์", category: "สารกระตุ้น" });
    current.recipes.push({ id: "RC-1", revision: 2, status: "approved", productCode: "FG-1", batchKg: 10, items: [{ materialCode: "ZNO", stage: 1, kg: 10, unit: "kg", phr: 0 }] });
    current.requisitions.push({ id: "REQ-1", orderId: "WO-1", recipeId: "RC-1", recipeRevision: 2, batches: 1, status: "consumed", issuedAt: NOW - 1000, lines: [{ materialCode: "ZNO", stage: 1, lotNo: "L1", targetKg: 10, actualKg: 10.2, weighedAt: NOW - 2000 }] });
    current.lots.push({ id: "MX-1", stage: "mixing", orderId: "WO-1", recipeId: "RC-1", createdAt: NOW - 500, sources: [{ type: "requisition", id: "REQ-1" }], params: { batches: 1 } }, { id: "EX-1", stage: "extrusion", createdAt: NOW });
  });
  // admin (บัญชีแรก): เห็นทุกอย่างและบันทึกราคาได้ · ราคาสาธิตมีประวัติ ZNO สองแถว และ DM-CH-05 / DM-FIL-C ยังไม่มีราคา
  const first = (await sb.rpc("app_rf_prices", {})).data;
  assert.equal(first.canWrite, true);
  assert.ok(first.prices.filter((row) => row.materialCode === "ZNO").length >= 2, "history of one material");
  for (const code of ["DM-RUB-A", "DM-RUB-B", "DM-FIL-A", "DM-FIL-B", "DM-PLS-A", "DM-OIL-A", "DM-CH-01", "DM-CH-02", "DM-CH-03", "DM-CH-04", "DM-CH-06", "DM-CH-07", "DM-CH-08", "DM-CH-09", "DM-CH-10", "DM-CH-11", "DM-CH-12", "DM-CH-13", "EPDM-55", "S-80"]) assert.ok(first.prices.some((row) => row.materialCode === code), `${code} has a demo price`);
  assert.ok(!first.prices.some((row) => ["DM-CH-05", "DM-FIL-C"].includes(row.materialCode)), "the no-price state stays visible");
  assert.ok(first.prices.every((row) => row.id && ["chem", "part"].includes(row.kind) && typeof row.unitPrice === "number" && /^\d{4}-\d{2}-\d{2}$/.test(row.effectiveFrom) && Number.isFinite(row.createdAt) && typeof row.createdBy === "string"));
  assert.deepEqual([...new Set(first.prices.filter((row) => row.kind === "part").map((row) => row.materialCode))], ["P-A", "P-B"], "demo part prices: the third part has none, FG items never");
  // ร้าน / ผู้ขาย (ชื่อสมมติ): ทุกแถวสาธิตมีร้าน · เคมี ZNO / S-80 และของซื้อชิ้นแรก (P-A) มีราคาจากสองร้าน · ราคาที่ใช้ของ P-A ยังเป็นแถวล่าสุด (ร้านที่สองถูกกว่าแต่เก่ากว่า)
  assert.ok(first.prices.every((row) => typeof row.supplier === "string" && row.supplier.startsWith("ร้านสาธิต")), "every demo price names a fictional shop");
  const shopsOf = (code, kind) => new Set(first.prices.filter((row) => row.materialCode === code && row.kind === kind).map((row) => row.supplier)).size;
  assert.deepEqual([shopsOf("ZNO", "chem"), shopsOf("S-80", "chem"), shopsOf("P-A", "part"), shopsOf("P-B", "part")], [2, 2, 2, 1]);
  assert.deepEqual(first.prices.filter((row) => row.materialCode === "P-A").map((row) => [row.unitPrice, row.supplier]), [[4.05, "ร้านสาธิต ข"], [4.5, "ร้านสาธิต ก"]], "oldest first");
  assert.ok(first.prices.filter((row) => row.kind === "chem").every((row) => !row.materialCode.startsWith("P-")));
  const saved = (await sb.rpc("app_rf_price_save", { p_kind: "chem", p_material_code: "DM-CH-05", p_unit_price: 125.5, p_effective_from: "2026-11-03", p_note: "  ใบเสนอราคา " })).data;
  assert.equal(saved.prices.length, first.prices.length + 1);
  const row = saved.prices.at(-1);
  assert.deepEqual([row.kind, row.materialCode, row.unitPrice, row.effectiveFrom, row.note, row.supplier], ["chem", "DM-CH-05", 125.5, "2026-11-03", "ใบเสนอราคา", ""], "no p_supplier (five arguments) = an empty supplier");
  const zno = first.prices.filter((entry) => entry.materialCode === "ZNO");
  await sb.rpc("app_rf_price_save", { p_kind: "chem", p_material_code: "ZNO", p_unit_price: 99, p_effective_from: zno[0].effectiveFrom, p_note: "" });
  assert.equal((await sb.rpc("app_rf_prices", {})).data.prices.length, first.prices.length + 2, "a correction is a new row, old rows stay");
  // เหมือนฐานข้อมูล: บันทึกซ้ำด้วยราคาและหมายเหตุเดียวกับแถวล่าสุดของวัตถุดิบและวันที่มีผลเดียวกัน = ไม่เพิ่มแถว
  await sb.rpc("app_rf_price_save", { p_kind: "chem", p_material_code: "ZNO", p_unit_price: 99, p_effective_from: zno[0].effectiveFrom, p_note: " " });
  assert.equal((await sb.rpc("app_rf_prices", {})).data.prices.length, first.prices.length + 2, "saving the same price and note again adds no row");
  await sb.rpc("app_rf_price_save", { p_kind: "chem", p_material_code: "ZNO", p_unit_price: 99, p_effective_from: zno[0].effectiveFrom, p_note: "ยืนยันราคา" });
  assert.equal((await sb.rpc("app_rf_prices", {})).data.prices.length, first.prices.length + 3, "a different note is a new row");
  // ร้าน: ตัดช่องว่าง · ร้านต่างกันวันเดียวกันราคาเดียวกัน = แถวใหม่ · ร้านเดิมซ้ำ = ไม่เพิ่ม · null = ว่าง
  const shopSave = { p_kind: "chem", p_material_code: "ZNO", p_unit_price: 99, p_effective_from: zno[0].effectiveFrom, p_note: "ยืนยันราคา" };
  const shopRows = async () => (await sb.rpc("app_rf_prices", {})).data.prices.length;
  const beforeShops = await shopRows();
  assert.equal((await sb.rpc("app_rf_price_save", { ...shopSave, p_supplier: "  ร้านทดสอบ  " })).data.prices.at(-1).supplier, "ร้านทดสอบ");
  await sb.rpc("app_rf_price_save", { ...shopSave, p_supplier: "ร้านทดสอบ" });
  assert.equal(await shopRows(), beforeShops + 1, "the same supplier again adds no row");
  await sb.rpc("app_rf_price_save", { ...shopSave, p_supplier: null });
  assert.equal(await shopRows(), beforeShops + 2, "back to no supplier is a new row");
  assert.equal((await sb.rpc("app_rf_prices", {})).data.prices.at(-1).supplier, "");
  // ตรวจข้อมูล
  const ok = { p_kind: "chem", p_material_code: "ZNO", p_unit_price: 10, p_effective_from: "2026-11-03", p_note: "" };
  for (const bad of [{ p_supplier: "x".repeat(81) }, { p_supplier: "ร้าน\tก" }, { p_supplier: "ร้าน\nก" }, { p_supplier: 5 }, { p_material_code: "NOPE" }, { p_material_code: null }, { p_kind: null }, { p_kind: "other" }, { p_kind: "part" }, { p_kind: "part", p_material_code: "FG-1" }, { p_kind: "chem", p_material_code: "P-A" }, { p_unit_price: 0 }, { p_unit_price: -1 }, { p_unit_price: 10000001 }, { p_unit_price: 1.23456 }, { p_unit_price: "10" }, { p_effective_from: null }, { p_effective_from: "03/11/2026" }, { p_effective_from: "2026-02-31" }, { p_effective_from: "2028-01-01" }, { p_note: "x".repeat(301) }]) {
    assert.equal(await error("app_rf_price_save", { ...ok, ...bad }), "RF_INVALID_PRICE", JSON.stringify(bad));
  }
  assert.equal(await error("app_rf_price_save", { ...ok, p_unit_price: 10000000, p_effective_from: "2027-11-03", p_note: "x".repeat(300), p_supplier: "ร".repeat(80) }), null, "the limits themselves are accepted (366 days ahead, an 80-character supplier)");
  // ของซื้อ: บันทึกราคาต่อหน่วยของชิ้น (kind part) · ไม่ปนกับเคมี · ซ้ำ (ชนิด + รหัส + วัน + ราคา + หมายเหตุ) ไม่เพิ่มแถว
  const partSave = { p_kind: "part", p_material_code: "P-C", p_unit_price: 7.25, p_effective_from: "2026-11-03", p_note: "ใบเสนอราคา" };
  const partSaved = (await sb.rpc("app_rf_price_save", partSave)).data;
  assert.equal(partSaved.prices.at(-1).kind, "part");
  assert.deepEqual(partSaved.prices.filter((entry) => entry.materialCode === "P-C").map((entry) => [entry.kind, entry.unitPrice]), [["part", 7.25]]);
  await sb.rpc("app_rf_price_save", partSave);
  assert.equal((await sb.rpc("app_rf_prices", {})).data.prices.filter((entry) => entry.materialCode === "P-C").length, 1, "the same part price again adds no row");
  await sb.rpc("app_rf_price_save", { ...partSave, p_kind: "chem", p_material_code: "ZNO" });
  assert.ok((await sb.rpc("app_rf_prices", {})).data.prices.some((entry) => entry.kind === "chem" && entry.materialCode === "ZNO" && entry.unitPrice === 7.25), "the same date and price on a chemical is its own row");
  // ต้นทุน: สูตรทุก revision · ล็อตผสมพร้อมใบเบิก (ล็อตสถานีอื่นไม่มี)
  const cost = (await sb.rpc("app_rf_cost_data", {})).data;
  assert.deepEqual(cost.materials, [{ code: "ZNO", name: "ซิงค์ออกไซด์", category: "สารกระตุ้น" }]);
  assert.deepEqual(cost.recipes.map((entry) => [entry.id, entry.revision, entry.status, entry.productCode, entry.batchKg]), [["RC-1", 2, "approved", "FG-1", 10]]);
  assert.equal(cost.lots.length, 1);
  assert.deepEqual(cost.lots[0], { lotNo: "MX-1", orderId: "WO-1", recipeId: "RC-1", recipeRevision: 2, batches: 1, createdAt: NOW - 500, requisitions: [{ id: "REQ-1", issuedAt: NOW - 1000, lines: [{ materialCode: "ZNO", stage: 1, targetKg: 10, actualKg: 10.2, weighedAt: NOW - 2000 }] }] });
  assert.ok(cost.prices.length > first.prices.length);
  // ใครทำอะไรได้ (ตรงกับฐานข้อมูล): [บัญชี, เห็นราคา, บันทึกราคา, เห็นต้นทุน]
  const matrix = [
    ["persona-st", true, true, false], ["persona-sth", true, true, false], ["persona-pp", true, false, true], ["persona-fm", true, false, true], ["persona-gm", true, false, true],
    ["persona-afm", false, false, false], ["persona-rb", false, false, false], ["persona-rbh", false, false, false], ["persona-wh", false, false, false], ["persona-sa", false, false, false], ["persona-qah", false, false, false],
  ];
  for (const [persona, prices, write, seeCost] of matrix) {
    await as(persona);
    const read = await sb.rpc("app_rf_prices", {});
    assert.equal(read.error?.message ?? null, prices ? null : "RF_FORBIDDEN", `${persona} prices`);
    if (prices) assert.equal(read.data.canWrite, write, `${persona} canWrite`);
    assert.equal(await error("app_rf_price_save", ok), write ? null : "RF_FORBIDDEN", `${persona} save`);
    assert.equal(await error("app_rf_cost_data", {}), seeCost ? null : "RF_FORBIDDEN", `${persona} cost`);
  }
});

// ชุดราคาที่เก็บไว้ก่อนมีร้าน (ไม่มีช่อง supplier) ยังโหลดได้: ร้านว่าง · บันทึกราคาใหม่พร้อมร้านได้
test("cost RPCs: a stored price set from before suppliers loads with empty suppliers", async () => {
  const store = new Map([["mnp-harness-rf-prices", JSON.stringify({ rows: [
    { id: "price-1", kind: "chem", materialCode: "ZNO", unitPrice: 62, effectiveFrom: "2026-01-01", note: "", createdAt: 1, createdBy: "ผู้ทดสอบ" },
    { id: "price-2", materialCode: "S-80", pricePerKg: 145, effectiveFrom: "2026-01-01", note: "", createdAt: 2, createdBy: "ผู้ทดสอบ" },
  ], partsSeeded: true, categories: [], categoriesSeeded: true })]]);
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) };
  const { client: sb, rf } = createMockSupabase({ sandbox: true, now: () => NOW, storage });
  rf.edit((current) => { current.materials.push({ code: "ZNO", name: "ซิงค์ออกไซด์", category: "สารกระตุ้น" }); });
  const read = (await sb.rpc("app_rf_prices", {})).data.prices;
  assert.deepEqual(read.map((row) => [row.materialCode, row.unitPrice, row.supplier]), [["ZNO", 62, ""], ["S-80", 145, ""]]);
  const saved = (await sb.rpc("app_rf_price_save", { p_kind: "chem", p_material_code: "ZNO", p_unit_price: 63, p_effective_from: "2026-02-01", p_note: "", p_supplier: "ร้านทดสอบ" })).data.prices;
  assert.deepEqual(saved.map((row) => row.supplier), ["", "", "ร้านทดสอบ"]);
});

// หมวดของซื้อ (ต้นทุนเฟส 3 · app_rf_part_categories / app_rf_part_category_save): สิทธิ์ชุดเดียวกับราคา · ของซื้อของ BOM เท่านั้น · แถวเพิ่มอย่างเดียว ล้างด้วยหมวดว่าง · ล้างข้อมูล RubberFlow ทดสอบลบราคาและหมวดด้วย
test("part category RPCs: price readers read, price writers save purchased parts only, an empty category clears it, and the purge clears prices and categories", async () => {
  const { client: sb, bom } = createMockSupabase({ sandbox: true, now: () => NOW });
  const as = async (id) => { assert.equal((await sb.rpc("app_sandbox_enter", { p_persona_id: id })).error, null); };
  const error = async (name, args) => (await sb.rpc(name, args)).error?.message ?? null;
  bom.edit((current) => {
    current.items.push({ code: "P-A", kind: "PURCHASED", name: "ของซื้อ A", uom: "pcs" }, { code: "P-B", kind: "PURCHASED", name: "ของซื้อ B", uom: "kg" }, { code: "FG-1", kind: "FG", name: "สินค้า", uom: "pcs" });
  });
  const first = (await sb.rpc("app_rf_part_categories", {})).data;
  assert.deepEqual(first, { categories: [], canWrite: true }, "no demo category for parts outside the demo BOM");
  const saved = (await sb.rpc("app_rf_part_category_save", { p_item_code: "P-B", p_category: "  หมวดทดสอบ  " })).data;
  assert.deepEqual(saved.categories, [{ itemCode: "P-B", category: "หมวดทดสอบ" }]);
  await sb.rpc("app_rf_part_category_save", { p_item_code: "P-A", p_category: "x".repeat(40) });
  assert.deepEqual((await sb.rpc("app_rf_part_categories", {})).data.categories.map((row) => row.itemCode), ["P-A", "P-B"], "sorted by code, the 40-character limit is accepted");
  assert.deepEqual((await sb.rpc("app_rf_part_category_save", { p_item_code: "P-A", p_category: "" })).data.categories.map((row) => row.itemCode), ["P-B"], "an empty category clears it");
  for (const bad of [{ p_item_code: "FG-1" }, { p_item_code: "NOPE" }, { p_item_code: "" }, { p_item_code: null }, { p_category: "x".repeat(41) }, { p_category: "a\tb" }, { p_category: 5 }]) {
    assert.equal(await error("app_rf_part_category_save", { p_item_code: "P-A", p_category: "ok", ...bad }), "RF_INVALID_CATEGORY", JSON.stringify(bad));
  }
  // [บัญชี, อ่าน, ตั้งหมวด] (เหมือนราคา)
  for (const [persona, read, write] of [["persona-st", true, true], ["persona-sth", true, true], ["persona-pp", true, false], ["persona-fm", true, false], ["persona-gm", true, false], ["persona-afm", false, false], ["persona-rb", false, false], ["persona-wh", false, false], ["persona-sa", false, false]]) {
    await as(persona);
    const got = await sb.rpc("app_rf_part_categories", {});
    assert.equal(got.error?.message ?? null, read ? null : "RF_FORBIDDEN", `${persona} read`);
    if (read) assert.equal(got.data.canWrite, write, `${persona} canWrite`);
    assert.equal(await error("app_rf_part_category_save", { p_item_code: "P-A", p_category: persona }), write ? null : "RF_FORBIDDEN", `${persona} save`);
  }
  // ล้างข้อมูล RubberFlow ทดสอบ (admin): ราคาและหมวดของโหมดทดสอบหายไป และไม่ใส่ข้อมูลสาธิตกลับ
  await as("persona-pp");
  assert.ok((await sb.rpc("app_rf_prices", {})).data.prices.length > 0);
  assert.equal(await error("app_sandbox_purge_rf", {}), null);
  assert.deepEqual((await sb.rpc("app_rf_prices", {})).data.prices, [], "the purge clears the test prices");
  assert.deepEqual((await sb.rpc("app_rf_part_categories", {})).data.categories, [], "the purge clears the test categories");
});

// ค่าแรง (เฟส 2 · app_rf_labour / app_rf_labour_rate_save / app_rf_station_standard_save) และต้นทุนต่อหน่วยของชิ้นงาน BOM: สิทธิ์ตามบัญชีที่ทำหน้าที่อยู่ ตรงกับฐานข้อมูล
test("labour RPCs: rates for cost viewers only, time standards for cost viewers and RB, append-only history, validation", async () => {
  const { client: sb, rf } = createMockSupabase({ sandbox: true, now: () => NOW });
  const as = async (id) => { assert.equal((await sb.rpc("app_sandbox_enter", { p_persona_id: id })).error, null); };
  const error = async (name, args) => (await sb.rpc(name, args)).error?.message ?? null;
  rf.edit((current) => {
    current.materials.push({ code: "ZNO", name: "ซิงค์ออกไซด์", category: "สารกระตุ้น" });
    current.recipes.push({ id: "RC-1", revision: 1, status: "approved", productCode: "FG-1", batchKg: 10, items: [{ materialCode: "ZNO", stage: 1, kg: 10, unit: "kg", phr: 0 }] });
  });
  const steps = ["prep", "mix1", "mix2", "mix3", "extrusion", "curing", "finishing"].map((step, index) => ({ step, minutes: index + 1, workers: 2 }));
  const first = (await sb.rpc("app_rf_labour", {})).data;
  assert.deepEqual([first.canSeeRates, first.canWriteRates, first.canWriteStandards], [true, true, true]);
  assert.ok(first.rates.filter((row) => row.departmentCode === "RB").length >= 2, "the demo data has a rate history for RB");
  const okRate = { p_department_code: "RB", p_rate_per_hour: 61.25, p_effective_from: "2026-11-03", p_note: " ปรับ " };
  const saved = (await sb.rpc("app_rf_labour_rate_save", okRate)).data;
  assert.equal(saved.rates.length, first.rates.length + 1);
  assert.deepEqual([saved.rates.at(-1).ratePerHour, saved.rates.at(-1).note], [61.25, "ปรับ"]);
  assert.equal((await sb.rpc("app_rf_labour_rate_save", okRate)).data.rates.length, first.rates.length + 1, "the same rate again adds no row");
  for (const bad of [{ p_department_code: "ST" }, { p_department_code: null }, { p_rate_per_hour: 0 }, { p_rate_per_hour: -1 }, { p_rate_per_hour: 100001 }, { p_rate_per_hour: 1.234 }, { p_rate_per_hour: "60" },
    { p_effective_from: "2026-13-01" }, { p_effective_from: null }, { p_effective_from: "1999-12-31" }, { p_effective_from: "2028-01-01" }, { p_note: "x".repeat(301) }]) {
    assert.equal(await error("app_rf_labour_rate_save", { ...okRate, ...bad }), "RF_INVALID_LABOUR", JSON.stringify(bad));
  }
  const okStd = { p_product_code: "FG-1", p_effective_from: "2026-11-03", p_steps: steps, p_note: "" };
  const std = (await sb.rpc("app_rf_station_standard_save", okStd)).data;
  assert.deepEqual(std.standards.at(-1).steps, steps);
  assert.equal((await sb.rpc("app_rf_station_standard_save", okStd)).data.standards.length, std.standards.length, "the same standard again adds no row");
  assert.equal((await sb.rpc("app_rf_station_standard_save", { ...okStd, p_note: "จับเวลาใหม่" })).data.standards.length, std.standards.length + 1, "a correction is a new row");
  const withStep = (index, change) => steps.map((row, at) => (at === index ? { ...row, ...change } : row));
  for (const bad of [{ p_product_code: "FG-NONE" }, { p_product_code: "" }, { p_product_code: null }, { p_effective_from: "2028-01-01" }, { p_effective_from: null }, { p_note: "x".repeat(301) },
    { p_steps: null }, { p_steps: {} }, { p_steps: steps.slice(0, 6) }, { p_steps: withStep(6, { step: "prep" }) }, { p_steps: withStep(6, { step: "packing" }) }, { p_steps: withStep(0, { minutes: -1 }) },
    { p_steps: withStep(0, { minutes: 100001 }) }, { p_steps: withStep(0, { minutes: 1.234 }) }, { p_steps: withStep(0, { minutes: "10" }) }, { p_steps: withStep(0, { workers: 1001 }) },
    { p_steps: withStep(0, { workers: null }) }, { p_steps: steps.map((row) => ({ ...row, minutes: 0 })) }, { p_steps: [1, 2, 3, 4, 5, 6, 7] }]) {
    assert.equal(await error("app_rf_station_standard_save", { ...okStd, ...bad }), "RF_INVALID_STANDARD", JSON.stringify(bad).slice(0, 80));
  }
  // [บัญชี, อ่าน, เห็น/แก้อัตรา, แก้เวลามาตรฐาน]
  const matrix = [
    ["persona-pp", true, true, true], ["persona-fm", true, true, true], ["persona-gm", true, true, true],
    ["persona-rb", true, false, false], ["persona-rbh", true, false, true],
    ["persona-afm", false, false, false], ["persona-st", false, false, false], ["persona-sth", false, false, false], ["persona-grh", false, false, false],
    ["persona-wh", false, false, false], ["persona-sa", false, false, false], ["persona-qah", false, false, false],
  ];
  for (const [persona, read, rates, standards] of matrix) {
    await as(persona);
    const got = await sb.rpc("app_rf_labour", {});
    assert.equal(got.error?.message ?? null, read ? null : "RF_FORBIDDEN", `${persona} read`);
    if (read) {
      assert.deepEqual([got.data.canSeeRates, got.data.canWriteRates, got.data.canWriteStandards], [rates, rates, standards], `${persona} flags`);
      assert.equal(got.data.rates.length > 0, rates, `${persona} rates are ${rates ? "listed" : "hidden"}`);
      assert.ok(got.data.standards.length > 0, `${persona} sees the time standards`);
    }
    assert.equal(await error("app_rf_labour_rate_save", { ...okRate, p_rate_per_hour: 70 }), rates ? null : "RF_FORBIDDEN", `${persona} rate save`);
    assert.equal(await error("app_rf_station_standard_save", { ...okStd, p_note: persona }), standards ? null : "RF_FORBIDDEN", `${persona} standard save`);
  }
  // ล้างข้อมูล RubberFlow ทดสอบ: ลบอัตราและเวลามาตรฐานของโหมดทดสอบด้วย (เหมือนฐานข้อมูล) และไม่ใส่ตัวเลขสาธิตกลับ
  await as("persona-pp");
  assert.equal(await error("app_sandbox_purge_rf", {}), null);
  const purged = (await sb.rpc("app_rf_labour", {})).data;
  assert.deepEqual([purged.rates, purged.standards], [[], []], "the purge clears the test labour rates and time standards");
});

test("BOM unit cost: sent to cost viewers only, and a save by someone who cannot see it keeps the stored value", async () => {
  const { client: sb, bom } = createMockSupabase({ sandbox: true, now: () => NOW });
  const as = async (id) => { assert.equal((await sb.rpc("app_sandbox_enter", { p_persona_id: id })).error, null); };
  bom.edit((current) => {
    current.items.push({ code: "P-A", kind: "PURCHASED", name: "ของซื้อ A", ownerDept: "ST", uom: "pcs", unitCost: 5.5 }, { code: "P-B", kind: "PURCHASED", name: "ของซื้อ B", ownerDept: "ST", uom: "pcs" });
  });
  const itemOf = async (code) => (await sb.rpc("app_bom_master", {})).data.items.find((item) => item.code === code);
  for (const [persona, sees] of [["persona-pp", true], ["persona-fm", true], ["persona-gm", true], ["persona-rb", false], ["persona-rbh", false], ["persona-st", false], ["persona-afm", false], ["persona-wh", false]]) {
    await as(persona);
    const item = await itemOf("P-A");
    assert.equal(item.name, "ของซื้อ A", `${persona} reads the item`);
    assert.equal(item.unitCost, sees ? 5.5 : undefined, `${persona} unit cost`);
  }
  // หัวหน้าแผนก RB เป็นกลุ่มวางแผนของ BOM (แก้ชิ้นงานได้) แต่ไม่เห็นต้นทุน: ส่งค่าใหม่ / ไม่ส่ง = ค่าที่เก็บไว้คงเดิม
  await as("persona-rbh");
  const version = (await sb.rpc("app_bom_master", {})).data.version;
  const edit = await sb.rpc("app_bom_save_master", { p_changes: { items: { upsert: [{ code: "P-A", kind: "PURCHASED", name: "ของซื้อ A2", ownerDept: "ST", uom: "pcs", unitCost: 99 }, { code: "P-B", kind: "PURCHASED", name: "ของซื้อ B2", ownerDept: "ST", uom: "pcs", unitCost: 7 }] } }, p_base_version: version, p_action: "saveItem" });
  assert.equal(edit.error, null);
  assert.equal(edit.data.changes.items.upsert.some((row) => "unitCost" in row), false, "the answer to a non-viewer carries no unit cost");
  await as("persona-pp");
  assert.deepEqual([(await itemOf("P-A")).name, (await itemOf("P-A")).unitCost], ["ของซื้อ A2", 5.5], "the stored cost survived and the value sent was ignored");
  assert.deepEqual([(await itemOf("P-B")).name, (await itemOf("P-B")).unitCost], ["ของซื้อ B2", undefined], "an item without a cost stays without one");
  const next = (await sb.rpc("app_bom_master", {})).data.version;
  assert.equal((await sb.rpc("app_bom_save_master", { p_changes: { items: { upsert: [{ ...(await itemOf("P-A")), unitCost: 6.25 }] } }, p_base_version: next, p_action: "setItemCost" })).error, null);
  assert.equal((await itemOf("P-A")).unitCost, 6.25, "a cost viewer changes the cost");
  // บันทึกการใช้งาน: รายการตั้งราคาที่หน้าเว็บรุ่นก่อนเขียนตัวเลขไว้ ส่งรายละเอียดเฉพาะผู้เห็นต้นทุน · รายการอื่นของคำสั่งเดียวกันคงเดิม
  const last = (await sb.rpc("app_bom_master", {})).data.version;
  assert.equal((await sb.rpc("app_bom_save_master", { p_changes: { items: { upsert: [{ ...(await itemOf("P-A")), unitCost: 3.25 }] } }, p_base_version: last, p_action: "setItemCost",
    p_audit: [{ action: "ตั้งราคาต้นทุน", detail: "P-A = 3.25 บาท/ชิ้น" }, { action: "หมายเหตุทดสอบ", detail: "ข้อความอื่น" }] })).error, null);
  const entries = async () => (await sb.rpc("app_bom_audit", {})).data.find((row) => row.entries.some((entry) => entry.action === "ตั้งราคาต้นทุน")).entries;
  for (const [persona, sees] of [["persona-pp", true], ["persona-fm", true], ["persona-gm", true], ["persona-rb", false], ["persona-rbh", false], ["persona-st", false], ["persona-afm", false]]) {
    await as(persona);
    assert.deepEqual(await entries(), [{ action: "ตั้งราคาต้นทุน", detail: sees ? "P-A = 3.25 บาท/ชิ้น" : "" }, { action: "หมายเหตุทดสอบ", detail: "ข้อความอื่น" }], `${persona} audit detail`);
  }
});

// ต้นทุนเฟส 3 + 4: ?bomdemo=1 ใส่ชุดสาธิตของ BOM ครั้งเดียวเมื่อฐานจำลองยังว่าง (เป้าพร้อมจำนวนคนของ GR / PT / BG / PK) · อัตราสาธิตของ PT / BG / PK · ไม่มี ?bomdemo = ว่างเหมือนเดิม
test("?bomdemo=1 seeds the BOM demo once with targets and people; the labour demo has rates for GR, PT, BG and PK", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    const plain = createMockSupabase({ sandbox: true, now: () => NOW });
    assert.equal((await plain.client.rpc("app_bom_master", {})).data.items.length, 0, "without the flag the BOM stays empty");
    const { client: sb } = createMockSupabase({ sandbox: true, bomDemo: true, now: () => NOW });
    const master = (await sb.rpc("app_bom_master", {})).data;
    assert.ok(master.items.some((item) => item.code === "DEMO-HL-24(B)-A") && master.boms.length > 0, "the demo items and BOMs are there");
    assert.equal(master.items.some((item) => "unitCost" in item), false, "the demo sets no unit cost");
    const targets = (dept) => master.grConfig.find((row) => (row.dept ?? "GR") === dept)?.targets ?? [];
    assert.deepEqual(targets("GR").map((row) => [row.stepCode, row.people]), [["GR-04", 2], ["GR-09", 1], ["GR-05", 1], ["GR-06", 1]]);
    assert.deepEqual(targets("PT").map((row) => [row.itemCode, row.people]), [["PT-00320", 2]]);
    assert.equal(targets("PK").length, 3);
    assert.deepEqual(targets("BG").map((row) => [row.itemCode, row.stepCode]), [["BG-0092", "BG-02"]], "the hula bag has a BG target (phase 4: the hula rolls up complete)");
    const again = (await sb.rpc("app_bom_master", {})).data;
    assert.equal(again.version, master.version, "seeded once");
    const labour = (await sb.rpc("app_rf_labour", {})).data;
    assert.deepEqual(["GR", "PT", "BG", "PK"].map((dept) => labour.rates.some((row) => row.departmentCode === dept)), [true, true, true, true]);
    // ราคาสาธิตของของซื้อ: บางชิ้นมี บางชิ้นไม่มี (ให้เห็นยอดบางส่วน)
    const parts = (await sb.rpc("app_rf_prices", {})).data.prices.filter((row) => row.kind === "part").map((row) => row.materialCode);
    const bought = master.items.filter((item) => item.kind === "PURCHASED").map((item) => item.code);
    assert.ok(parts.length > 0 && new Set(parts).size < bought.length, "some purchased parts have a price, some do not");
    // หมวดสาธิตของซื้อสองหมวด (ชื่อสมมติ) · ชิ้นอื่นไม่มีหมวด (อยู่ใต้ ของซื้อ)
    const categories = (await sb.rpc("app_rf_part_categories", {})).data.categories;
    assert.equal(new Set(categories.map((row) => row.category)).size, 2);
    assert.ok(categories.length > 0 && categories.length < bought.length && categories.every((row) => bought.includes(row.itemCode)));
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

// ต้นทุนเฟส 4: ?bomdemo=1&rfdemo=1 ลิงก์เดียวพอ · ฮูล่าคิดต้นทุนรวมได้ครบ (สูตรยางของเส้นยางมีรหัสสินค้าและเวลามาตรฐาน OR-4030) · ล็อตผสมของ WO ที่งาน RB ของใบ DEMO-26006 ผูกไว้
// ใบของฮูล่าอย่างน้อยสามใบมีผลรายวันของแผนก · ใบ DEMO-26001 แพงกว่ามาตรฐานที่ GR · ราคาที่ขาดตั้งใจไว้ตัวเดียว (P-PEL-BK ของแกนตอปิโด) และตอปิโดยังขาดเป้า
test("?bomdemo=1&rfdemo=1: the hula rolls up complete, its orders have department records, one order is over at GR, the torpedo shows what is missing", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    const C = require("../../modules/cost-rules.js");
    const R = globalThis.MNP_BOM_RULES;
    const { client: sb } = createMockSupabase({ sandbox: true, bomDemo: true, rfDemo: true, now: () => NOW });
    const bom = (await sb.rpc("app_bom_master", {})).data;
    const cost = (await sb.rpc("app_rf_cost_data", {})).data;
    const labour = (await sb.rpc("app_rf_labour", {})).data;
    assert.ok(labour.standards.some((row) => row.productCode === "OR-4030"), "a time standard for the product code of the hula compound recipe");
    assert.deepEqual(["RB", "GR", "PT", "BG", "PK"].map((dept) => labour.rates.some((row) => row.departmentCode === dept)), [true, true, true, true, true]);
    const rbJob = bom.jobs.find((job) => job.orderId === "DEMO-26006" && job.dept === "RB");
    assert.ok(rbJob?.externalRef?.woId && cost.lots.some((lot) => lot.orderId === rbJob.externalRef.woId), "mixing lots of the WO linked to the RB job");
    const parts = cost.prices.filter((row) => row.kind === "part").map((row) => row.materialCode);
    assert.deepEqual(bom.items.filter((item) => item.kind === "PURCHASED" && !parts.includes(item.code)).map((item) => item.code), ["P-PEL-BK"], "one part is left without a price on purpose");
    const byCode = new Map(bom.items.map((item) => [item.code, item]));
    const approved = new Map(bom.boms.filter((entry) => entry.status === "approved").map((entry) => [entry.itemCode, entry]));
    const inputs = { itemOf: (code) => byCode.get(code) ?? null, bomOf: (code) => approved.get(code) ?? null, configs: R.STEP_DEPTS.map((dept) => R.grConfig(bom, dept)), compounds: bom.compounds, prices: cost.prices, rates: labour.rates, standards: labour.standards, recipes: cost.recipes, date: "2026-11-27" };
    const hula = C.itemRollup("DEMO-HL-24(B)-A", inputs);
    assert.deepEqual([hula.partial, hula.missing], [false, []], "the hula has every price, rate, target and standard");
    assert.deepEqual(hula.depts.map((row) => row.dept), ["RB", "GR", "BG", "PK"]);
    assert.ok(hula.depts.every((row) => row.total > 0));
    const orders = C.orderCosts(hula, { orders: bom.orders, jobs: bom.jobs, records: bom.grRecords, lots: cost.lots, prices: cost.prices, rates: labour.rates });
    assert.ok(orders.filter((row) => row.depts.some((dept) => dept.source === "records")).length >= 3, "three orders or more have department records");
    assert.ok(orders.find((row) => row.orderId === "DEMO-26006").depts.some((dept) => dept.dept === "RB" && dept.source === "lots"), "the RB actual comes from the linked mixing lots");
    assert.deepEqual(orders.filter((row) => row.flagged).map((row) => [row.orderId, row.worstDept]), [["DEMO-26001", "GR"]]);
    const torpedo = C.itemRollup("DEMO-TP-01(P)-Y", inputs);
    assert.ok(torpedo.missing.some((row) => row.type === "partPrice" && row.code === "P-PEL-BK") && torpedo.missing.some((row) => row.type === "noTarget"));
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

// แผนผลิต (Gantt เฟส 1): ?ganttdemo=1 = ชุดของ ?bomdemo=1 + ใบสาธิตแผนผลิต + วันหยุดบริษัทข้างหน้า · ?bomdemo=1 อย่างเดียวไม่เปลี่ยน · ผ่านเครื่องคำนวณแล้วได้ทุกที่มาของเวลาและทุกสถานะ
test("?ganttdemo=1 seeds the gantt demo and holidays ahead; ?bomdemo=1 alone is unchanged; the schedule has every source and state, and a non-privileged account gets the no-access fallback for RB", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    const P = require("../../modules/production-schedule.js");
    const R = globalThis.MNP_BOM_RULES;
    const plain = createMockSupabase({ sandbox: true, bomDemo: true, now: () => NOW });
    const bomOnly = (await plain.client.rpc("app_bom_master", {})).data;
    assert.equal(bomOnly.orders.some((order) => order.id.startsWith("DEMO-G")), false, "?bomdemo=1 alone seeds what it always did");
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, now: () => NOW });
    const master = (await sb.rpc("app_bom_master", {})).data;
    assert.ok(master.orders.filter((order) => ["released", "in_progress"].includes(order.status)).length >= 8, "at least eight live orders");
    assert.deepEqual(master.orders.filter((order) => order.id.startsWith("DEMO-G")).map((order) => order.id).sort(), ["DEMO-G01", "DEMO-G02", "DEMO-G03", "DEMO-G04", "DEMO-G05", "DEMO-G06"]);
    assert.ok(bomOnly.orders.every((order) => master.orders.some((entry) => entry.id === order.id)), "everything of ?bomdemo=1 is still there");
    assert.equal((await sb.rpc("app_bom_master", {})).data.version, master.version, "seeded once");
    // วันหยุดบริษัท: ของเดิมสองวัน (อดีต) + อย่างน้อยสามวันข้างหน้าภายในสามสัปดาห์ ไม่ใช่วันอาทิตย์
    const holidays = (await sb.from("company_holidays").select("holiday_date")).data.map((row) => row.holiday_date);
    const day = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
    const ahead = holidays.filter((date) => date > day(NOW) && date <= day(NOW + 21 * 86400000));
    assert.ok(ahead.length >= 3, `holidays ahead ${ahead}`);
    assert.ok(ahead.every((date) => new Date(`${date}T00:00:00Z`).getUTCDay() !== 0), "never a sunday");
    assert.ok(holidays.filter((date) => date < day(NOW)).length >= 2, "the existing sample holidays stay");
    // ตารางเวลา: ผู้เห็นต้นทุน (admin) อ่านสูตร + เวลามาตรฐานได้ = RB คำนวณได้ · ผู้ที่อ่านไม่ได้ = null = "no-access"
    const labour = (await sb.rpc("app_rf_labour", {})).data;
    const cost = (await sb.rpc("app_rf_cost_data", {})).data;
    const schedule = (recipes, standards) => P.buildSchedule({
      now: NOW, orders: master.orders, jobs: master.jobs, holidays, grConfig: ["GR", "PT", "BG", "PK"].map((dept) => R.grConfig(master, dept)), grPlans: master.grPlans, grRecords: master.grRecords, grHandovers: master.grHandovers,
      items: master.items, boms: master.boms, compounds: master.compounds, recipes, standards,
    });
    const full = schedule(cost.recipes, labour.standards);
    for (const source of ["standard", "fallback", "fixed"]) assert.ok(full.stages.some((stage) => stage.source === source), `source ${source}`);
    for (const state of ["late", "risk", "progress", "done"]) assert.ok(full.stages.some((stage) => stage.state === state), `state ${state}`);
    assert.ok(full.stages.some((stage) => stage.dept === "RB" && stage.source === "standard"), "RB computed for the admin");
    assert.ok(full.orders.some((order) => order.late) && full.orders.some((order) => !order.late), "one late, others on time");
    for (const persona of ["persona-gr", "persona-st", "persona-sa"]) {
      assert.equal((await sb.rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
      assert.ok((await sb.rpc("app_rf_labour", {})).error, `${persona} cannot read the station standards`);
      assert.ok((await sb.rpc("app_rf_cost_data", {})).error, `${persona} cannot read the recipes`);
    }
    const blind = schedule(null, null);
    assert.ok(blind.stages.filter((stage) => stage.dept === "RB").every((stage) => stage.source === "fallback" && stage.reason === "no-access"));
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

// แผนผลิต เฟส 2: app_gantt_plan / app_gantt_rb_rates / app_gantt_save ของ mock บังคับสัญญาเดียวกับฐานข้อมูล (ฝ่ายวางแผน / หัวหน้าแผนก / อ่านอย่างเดียว · ล็อก · เวอร์ชัน · เหตุผล)
// และชุดงานที่เครื่องคำนวณส่ง (queueOrder) ตรงกับชุดงานที่ยังไม่เริ่มของ mock พอดี
test("gantt phase 2: plan, RB rates and save follow the contract for PP, a department head and read-only staff; ?ganttdemo=1 seeds an urgent, a locked and a dated job with history", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const P = require("../../modules/production-schedule.js");
    const R = globalThis.MNP_BOM_RULES;
    // ?as=persona-grh เปิดเป็นบัญชีทดสอบนั้นทันทีเมื่อคู่กับ ?ganttdemo=1
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-grh", now: () => NOW });
    const rpc = async (name, args = {}) => sb.rpc(name, args);
    const as = async (persona) => assert.equal((await rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
    const master = (await rpc("app_bom_master")).data;
    const head = (await rpc("app_gantt_plan")).data;
    assert.deepEqual(head.rights, { pp: false, depts: ["GR"], machineDepts: ["GR"], baseline: false }, "opened directly as the GR head");
    assert.equal(head.versions.GR, 4, "three demo saves + the manual days demo (20270221010000)");
    assert.deepEqual(Object.keys(head.versions), ["RB", "GR", "PT", "BG", "PK"]);
    const planOf = (plan, orderId) => plan.plans.find((row) => master.jobs.find((job) => job.id === row.jobId)?.orderId === orderId && row.dept === "GR");
    assert.equal(planOf(head, "DEMO-G04").urgent, true, "an urgent job");
    assert.equal(planOf(head, "DEMO-G02").locked, true, "a PP-locked job");
    assert.match(planOf(head, "DEMO-G06").startNotBefore, /^\d{4}-\d{2}-\d{2}$/, "a start-not-before date");
    assert.ok(master.jobs.some((job) => job.dept === "GR" && job.status === "hold"), "a held GR job");
    assert.ok(head.changes.length >= 3 && head.changes.every((row, index) => index === 0 || row.at <= head.changes[index - 1].at), "history, newest first");
    // นาทีต่อ kg: สูตรที่มีเวลามาตรฐาน (DM02) คำนวณได้ · ไม่มีสูตร น้ำหนัก ราคาในคำตอบ
    const rates = (await rpc("app_gantt_rb_rates")).data;
    assert.ok(rates.rates.some((row) => row.compound === "DM02" && row.minutesPerKg > 0), JSON.stringify(rates));
    for (const row of rates.rates) assert.deepEqual(Object.keys(row).sort(), ["compound", "minutesPerKg"]);
    for (const row of rates.missing) assert.ok(["no-recipe", "no-standard", "no-weight"].includes(row.reason));

    // คิวที่รอทำ = queues ที่ mock ส่ง (private.gantt_queue) · เครื่องคำนวณวาดตามคิวนี้ และทางสำรอง (แค่ plans) ให้ลำดับเดียวกัน (กติกาเท่ากันรวมการตัดสินเมื่อเท่ากัน)
    const scheduleOf = (plan) => P.buildSchedule({ now: NOW, orders: master.orders, jobs: master.jobs, holidays: [], grConfig: ["GR", "PT", "BG", "PK"].map((dept) => R.grConfig(master, dept)), grPlans: master.grPlans, grRecords: master.grRecords, grHandovers: master.grHandovers, items: master.items, boms: master.boms, compounds: master.compounds, plan, rbRates: rates });
    assert.deepEqual(Object.keys(head.queues), ["RB", "GR", "PT", "BG", "PK"]);
    const order = head.queues.GR;
    assert.deepEqual(P.queueOrder(scheduleOf({ plans: head.plans, queues: head.queues }), "GR"), order, "the engine follows the server queue");
    for (const dept of ["GR", "PT", "BG", "PK"]) assert.deepEqual(P.queueOrder(scheduleOf(head.plans), dept), head.queues[dept], `${dept}: the fallback order equals the mock queue`);
    const urgentId = planOf(head, "DEMO-G04").jobId;
    const lockedId = planOf(head, "DEMO-G02").jobId;
    assert.equal(order[0], urgentId, "the urgent job heads the pending queue");
    const urgentRows = head.changes.filter((row) => row.jobId === urgentId);
    assert.deepEqual(urgentRows.map((row) => row.field).sort(), ["order", "urgent"], "the demo urgent save moved the job to the front: an order row and an urgent row");
    assert.equal(urgentRows.find((row) => row.field === "order").to, "1");
    const save = (args) => rpc("app_gantt_save", { p_dept: "GR", p_expected_version: 4, p_order: order, p_job_id: null, p_patch: null, p_reason: "ทดสอบการแก้แผน", ...args });
    const code = async (args) => (await save(args)).error?.message;
    const moved = (id, to) => { const next = order.filter((item) => item !== id); next.splice(to, 0, id); return next; };
    // หัวหน้า GR: ย้ายงานที่ล็อก / ข้ามงานที่ล็อก / เปลี่ยนวันของงานที่ล็อก = GANTT_LOCKED · งานด่วน / ล็อก = BOM_FORBIDDEN
    const lockedAt = order.indexOf(lockedId);
    assert.equal(await code({ p_order: moved(lockedId, lockedAt + 1), p_job_id: lockedId }), "GANTT_LOCKED");
    assert.equal(await code({ p_order: moved(order[lockedAt + 1], lockedAt), p_job_id: order[lockedAt + 1] }), "GANTT_LOCKED", "moving a neighbour past the locked job");
    assert.equal(await code({ p_job_id: lockedId, p_patch: { startNotBefore: "2026-11-20" } }), "GANTT_LOCKED");
    assert.equal(await code({ p_job_id: order[1], p_patch: { urgent: true } }), "BOM_FORBIDDEN");
    assert.equal(await code({ p_dept: "PT" }), "BOM_FORBIDDEN", "another department's queue");
    assert.equal(await code({ p_reason: " ab " }), "GANTT_REASON_REQUIRED");
    assert.equal(await code({ p_expected_version: 3 }), "GANTT_STALE");
    assert.equal(await code({ p_order: order.slice(1) }), "GANTT_STALE", "a job missing from the order");
    assert.equal(await code({ p_order: [...order, order[0]] }), "GANTT_STALE", "a duplicate");
    assert.equal(await code({ p_job_id: order[2] }), "GANTT_NO_CHANGE");
    assert.equal(await code({ p_patch: { startNotBefore: "2026-11-20" } }), "GANTT_INVALID", "a patch without a job");
    assert.equal(await code({}), "GANTT_INVALID", "p_job_id is required, as in the database");
    assert.equal(await code({ p_job_id: "  " }), "GANTT_INVALID", "a blank job is not a job");
    assert.equal(await code({ p_job_id: lockedId, p_patch: { startNotBefore: null } }), "GANTT_NO_CHANGE", "an unchanged date on a locked job is no change, not a lock error");
    const last = order.length - 1;
    assert.ok(last - 1 > lockedAt, "the last two jobs are behind the locked one");
    assert.equal(await code({ p_order: moved(order[last], last - 1), p_job_id: order[1] }), "GANTT_INVALID", "only the named job may move");
    // ย้ายงานท้ายคิวขึ้นหนึ่งลำดับ (ไม่ข้ามงานที่ล็อก): สำเร็จ · ประวัติแถว "order" เดียวของงานนั้น (ลำดับที่รอทำเดิม → ใหม่)
    const ok = await save({ p_order: moved(order[last], last - 1), p_job_id: order[last] });
    assert.equal(ok.error, null);
    assert.deepEqual(ok.data, { version: 5 });
    const after = (await rpc("app_gantt_plan")).data;
    assert.deepEqual(after.queues.GR, moved(order[last], last - 1), "the queue readers get is the saved order");
    const fresh = after.changes.filter((row) => row.reason === "ทดสอบการแก้แผน");
    assert.deepEqual(fresh.map((row) => [row.jobId, row.field, row.from, row.to]), [[order[last], "order", String(last + 1), String(last)]], "one order row, for the moved job only");
    assert.equal(fresh[0].by, "วิไล หัวหน้าแปรรูป");
    assert.equal(await code({}), "GANTT_STALE", "the old version is stale now");

    // พนักงาน GR: อ่านได้ ไม่มีสิทธิ์แก้
    await as("persona-gr");
    assert.deepEqual((await rpc("app_gantt_plan")).data.rights, { pp: false, depts: [], machineDepts: [], baseline: false });
    assert.equal(await code({ p_expected_version: 5 }), "BOM_FORBIDDEN");
    // ฝ่ายวางแผน: ทุกคิว · ตั้งงานด่วน / ล็อกได้ · งานที่เริ่มแล้ว = GANTT_STARTED · ช่องที่ไม่รู้จัก / วันที่ผิด = GANTT_INVALID
    await as("persona-pp");
    const pp = (await rpc("app_gantt_plan")).data;
    assert.deepEqual(pp.rights, { pp: true, depts: ["RB", "GR", "PT", "BG", "PK"], machineDepts: [], baseline: true }, "the planner orders every queue and no job machine group (phase 3.1)");
    const ppOrder = pp.queues.GR;
    const live = (job) => ["released", "in_progress"].includes(master.orders.find((row) => row.id === job.orderId)?.status);
    const started = master.jobs.find((job) => job.dept === "GR" && job.status === "in_progress" && live(job));
    const ppSave = (args) => rpc("app_gantt_save", { p_dept: "GR", p_expected_version: 5, p_order: ppOrder, p_job_id: null, p_patch: null, p_reason: "ฝ่ายวางแผนปรับแผน", ...args });
    assert.equal((await ppSave({ p_dept: "XX" })).error?.message, "GANTT_INVALID");
    assert.equal((await ppSave({ p_job_id: started.id, p_patch: { urgent: true } })).error?.message, "GANTT_STARTED");
    assert.equal((await ppSave({ p_job_id: ppOrder[3], p_patch: { colour: "red" } })).error?.message, "GANTT_INVALID");
    assert.equal((await ppSave({ p_job_id: ppOrder[3], p_patch: { startNotBefore: "2031-01-01" } })).error?.message, "GANTT_INVALID", "more than two years ahead");
    assert.equal((await ppSave({ p_job_id: ppOrder[3], p_patch: { urgent: "yes" } })).error?.message, "GANTT_INVALID");
    const tail = ppOrder[ppOrder.length - 1];
    assert.equal((await ppSave({ p_job_id: tail, p_patch: { urgent: true } })).error?.message, "GANTT_INVALID", "an urgent job left behind non-urgent jobs");
    assert.equal((await ppSave({ p_order: [ppOrder[1], ppOrder[0], ...ppOrder.slice(2)], p_job_id: ppOrder[1] })).error?.message, "GANTT_INVALID", "a normal job in front of the urgent one");
    const flagged = await ppSave({ p_job_id: ppOrder[3], p_patch: { locked: true, startNotBefore: "2026-11-10" } });
    assert.equal(flagged.error, null);
    const done = (await rpc("app_gantt_plan")).data;
    assert.deepEqual(done.changes.filter((row) => row.reason === "ฝ่ายวางแผนปรับแผน").map((row) => row.field).sort(), ["locked", "start_not_before"], "one row per changed field, no order row (position unchanged)");
    assert.equal(done.plans.find((row) => row.jobId === ppOrder[3]).locked, true);
    // ตั้งงานด่วนพร้อมย้ายไปท้ายกลุ่มงานด่วน: แถว order + urgent · PP ย้ายข้ามงานที่ล็อกได้
    const urgentOrder = [ppOrder[0], tail, ...ppOrder.slice(1, -1)];
    const raised = await rpc("app_gantt_save", { p_dept: "GR", p_expected_version: 6, p_order: urgentOrder, p_job_id: tail, p_patch: { urgent: true }, p_reason: "ลูกค้าขอด่วน" });
    assert.equal(raised.error, null);
    const last2 = (await rpc("app_gantt_plan")).data;
    assert.deepEqual(last2.queues.GR, urgentOrder);
    assert.deepEqual(last2.changes.filter((row) => row.reason === "ลูกค้าขอด่วน").map((row) => [row.field, row.from, row.to]),
      [["urgent", "false", "true"], ["order", String(ppOrder.length), "2"]], "newest first within a save, like seq desc in the database");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});
// แผนผลิต กำหนดจำนวนวันเอง (20270221010000): app_gantt_plan ส่ง manualDays + ธง · app_gantt_save รับ days ตามสัญญา (สิทธิ์ เริ่มแล้ว ล็อก ช่วงค่า ไม่เปลี่ยน ประวัติ)
test("gantt manual days: ?ganttdemo=1 seeds one GR override with history; days follow the save contract for PP, the GR head and staff", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const P = require("../../modules/production-schedule.js");
    const R = globalThis.MNP_BOM_RULES;
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-grh", now: () => NOW });
    const rpc = async (name, args = {}) => sb.rpc(name, args);
    const as = async (persona) => assert.equal((await rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
    const master = (await rpc("app_bom_master")).data;
    const plan = (await rpc("app_gantt_plan")).data;
    assert.equal(plan.manualDays, true, "the feature flag of the new database");
    assert.ok(plan.plans.every((row) => row.manualDays === null || Number.isInteger(row.manualDays)));
    const seeded = plan.plans.filter((row) => row.manualDays !== null);
    assert.equal(seeded.length, 1, "one demo override");
    assert.equal(seeded[0].manualDays, 3);
    assert.equal(seeded[0].urgent || seeded[0].locked || seeded[0].startNotBefore !== null, false, "on a plain job");
    assert.ok(plan.queues.GR.includes(seeded[0].jobId), "a job still waiting");
    assert.deepEqual(plan.changes.filter((row) => row.field === "days").map((row) => [row.jobId, row.from, row.to, row.by]), [[seeded[0].jobId, null, "3", "วิไล หัวหน้าแปรรูป"]]);
    // เครื่องคำนวณ: งานที่กำหนดเอง = 3 วันทำงาน ที่มา manual
    const stage = P.buildSchedule({ now: NOW, orders: master.orders, jobs: master.jobs, holidays: [], grConfig: ["GR", "PT", "BG", "PK"].map((dept) => R.grConfig(master, dept)), grPlans: master.grPlans, grRecords: master.grRecords, grHandovers: master.grHandovers, items: master.items, boms: master.boms, compounds: master.compounds, plan: { plans: plan.plans, queues: plan.queues } })
      .stages.find((row) => row.id === seeded[0].jobId);
    assert.deepEqual([stage.source, stage.manualDays, stage.hours], ["manual", 3, 24]);

    const order = plan.queues.GR;
    const lockedId = plan.plans.find((row) => row.locked)?.jobId;
    const free = order.find((id) => { const row = plan.plans.find((item) => item.jobId === id); return !row?.locked && !row?.urgent && row?.manualDays === null; });
    let version = plan.versions.GR;
    const save = (args) => rpc("app_gantt_save", { p_dept: "GR", p_expected_version: version, p_order: order, p_job_id: free, p_patch: null, p_reason: "ปรับจำนวนวัน", ...args });
    const code = async (args) => (await save(args)).error?.message;
    // ค่าผิด = GANTT_INVALID (0 · 121 · 2.5 · "3" · true · {})
    for (const bad of [0, 121, 2.5, "3", true, {}]) assert.equal(await code({ p_patch: { days: bad } }), "GANTT_INVALID", JSON.stringify(bad));
    // หัวหน้า GR: งานที่ฝ่ายวางแผนล็อก = GANTT_LOCKED · ค่าเท่าเดิม = GANTT_NO_CHANGE · งานที่เริ่มแล้ว = GANTT_STARTED
    assert.equal(await code({ p_job_id: lockedId, p_patch: { days: 2 } }), "GANTT_LOCKED");
    assert.equal(await code({ p_job_id: lockedId, p_patch: { days: null } }), "GANTT_NO_CHANGE", "clearing nothing on a locked job is no change, not a lock error");
    assert.equal(await code({ p_patch: { days: null } }), "GANTT_NO_CHANGE");
    assert.equal(await code({ p_job_id: seeded[0].jobId, p_patch: { days: 3 } }), "GANTT_NO_CHANGE");
    const live = (job) => ["released", "in_progress"].includes(master.orders.find((row) => row.id === job.orderId)?.status);
    const started = master.jobs.find((job) => job.dept === "GR" && job.status === "in_progress" && live(job));
    assert.equal(await code({ p_job_id: started.id, p_patch: { days: 2 } }), "GANTT_STARTED");
    // หัวหน้า GR ตั้ง 5 วัน: ประวัติ days null → "5" · เวอร์ชัน + 1
    const set = await save({ p_patch: { days: 5 } });
    assert.equal(set.error, null);
    assert.deepEqual(set.data, { version: version + 1 });
    version += 1;
    let after = (await rpc("app_gantt_plan")).data;
    assert.equal(after.plans.find((row) => row.jobId === free).manualDays, 5);
    assert.deepEqual(after.changes.filter((row) => row.reason === "ปรับจำนวนวัน").map((row) => [row.jobId, row.field, row.from, row.to]), [[free, "days", null, "5"]]);
    // ล้าง (null): "5" → null
    assert.equal((await save({ p_patch: { days: null }, p_reason: "กลับไปตามคำนวณ" })).error, null);
    version += 1;
    after = (await rpc("app_gantt_plan")).data;
    assert.equal(after.plans.find((row) => row.jobId === free).manualDays, null);
    assert.deepEqual(after.changes.filter((row) => row.reason === "กลับไปตามคำนวณ").map((row) => [row.field, row.from, row.to]), [["days", "5", null]]);
    // พนักงาน GR: ไม่มีสิทธิ์ · หัวหน้าแผนกอื่นก็ไม่มี (คิว PT)
    await as("persona-gr");
    assert.equal(await code({ p_patch: { days: 2 } }), "BOM_FORBIDDEN");
    // ฝ่ายวางแผน: แก้จำนวนวันของงานที่ล็อกได้
    await as("persona-pp");
    assert.equal((await save({ p_job_id: lockedId, p_patch: { days: 4 }, p_reason: "ฝ่ายวางแผนกำหนดวัน" })).error, null);
    after = (await rpc("app_gantt_plan")).data;
    assert.equal(after.plans.find((row) => row.jobId === lockedId).manualDays, 4);
    assert.equal(after.plans.find((row) => row.jobId === lockedId).locked, true, "the lock stays");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});
// แผนผลิต เฟส 3: app_gantt_capacity / app_gantt_capacity_save / machineGroup ของ app_gantt_save บังคับสัญญาเดียวกับ 20270115010000 (สิทธิ์ ลำดับตรวจ เพดาน OT ประวัติ)
// และชุดสาธิต ?ganttdemo=1 มีกลุ่มเครื่อง ค่าตั้งต้นของชิ้น OT และคอขวดที่เกิน 100% ใน 4 สัปดาห์
test("gantt phase 3: capacity read / save and the job machine group follow the contract; ?ganttdemo=1 seeds groups, item defaults, one OT row and a clear bottleneck", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const P = require("../../modules/production-schedule.js");
    const D = require("../../modules/gantt-data.js");
    const R = globalThis.MNP_BOM_RULES;
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-pp", now: () => NOW });
    const rpc = async (name, args = {}) => sb.rpc(name, args);
    const as = async (persona) => assert.equal((await rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
    const day = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);

    // ชุดสาธิต: GR สองกลุ่ม (3 + 2 เครื่อง) · RB สองกลุ่ม (1 + 1) · PK หนึ่งกลุ่ม · ค่าตั้งต้นของชิ้น · OT หนึ่งแถว · เครื่องทุกแผนกสำหรับฝ่ายวางแผน
    const cap = (await rpc("app_gantt_capacity")).data;
    const groupOf = (name) => cap.groups.find((group) => group.name === name);
    assert.deepEqual(cap.groups.map((group) => [group.dept, group.name, group.units, group.active]), [
      ["RB", "ไลน์อบ Oven", 1, true], ["RB", "ไลน์อบ HCM", 1, true], ["GR", "เจียร์ออโต้ 1 แกน", 3, true], ["GR", "เจียร์บอล-ถ้วย", 2, true], ["PK", "ไลน์บรรจุ", 1, true],
    ], "sorted by department, then sort");
    assert.deepEqual(groupOf("เจียร์ออโต้ 1 แกน").machineIds, ["m-gr-ag1", "m-gr-ag2", "m-gr-ag3"]);
    // เฟส 3.1: ฝ่ายวางแผนเห็นกำลังการผลิตทั้งหมด แต่ไม่แก้เรื่องเครื่องจักร (ไม่มีรายการเครื่องให้เลือก)
    assert.deepEqual([cap.rights, cap.machines], [{ pp: true, all: false, depts: [] }, []]);
    // ผู้จัดการโรงงาน: ทุกแผนก · เครื่องของทุกแผนกที่มีคิว
    await as("persona-fm");
    const fmCap = (await rpc("app_gantt_capacity")).data;
    assert.deepEqual(fmCap.rights, { pp: true, all: true, depts: ["RB", "GR", "PT", "BG", "PK"] });
    assert.ok(fmCap.machines.some((row) => row.dept === "GR") && fmCap.machines.some((row) => row.dept === "RB") && fmCap.machines.some((row) => row.dept === "PK"));
    for (const row of fmCap.machines) assert.deepEqual(Object.keys(row).sort(), ["code", "dept", "id", "name"]);
    assert.deepEqual((await rpc("app_gantt_plan")).data.rights.machineDepts, ["RB", "GR", "PT", "BG", "PK"]);
    await as("persona-pp");
    assert.equal(cap.overtime.length, 1);
    assert.equal(cap.overtime[0].groupId, groupOf("เจียร์บอล-ถ้วย").id);
    const master = (await rpc("app_bom_master")).data;
    const demoGr = [...new Set(master.jobs.filter((job) => job.dept === "GR" && job.orderId.startsWith("DEMO-G")).map((job) => job.itemCode))];
    const assigned = new Set(cap.items.filter((row) => row.dept === "GR").map((row) => row.itemCode));
    assert.equal(demoGr.filter((code) => !assigned.has(code)).length, 1, "one GR item of the demo is left without a default");
    assert.ok(cap.items.some((row) => row.dept === "RB"));
    // ตารางภาระ: คอขวดเกิน 100% ใน 4 สัปดาห์
    const plan = (await rpc("app_gantt_plan")).data;
    const rates = (await rpc("app_gantt_rb_rates")).data;
    const holidays = (await sb.from("company_holidays").select("holiday_date")).data.map((row) => row.holiday_date);
    const input = { now: NOW, orders: master.orders, jobs: master.jobs, holidays, grConfig: ["GR", "PT", "BG", "PK"].map((dept) => R.grConfig(master, dept)), grPlans: master.grPlans, grRecords: master.grRecords, grHandovers: master.grHandovers, items: master.items, boms: master.boms, compounds: master.compounds, plan: { plans: plan.plans, queues: plan.queues }, rbRates: rates, capacity: D.normalizeCapacity(cap) };
    const result = P.buildSchedule(input);
    assert.ok(result.lanes.some((lane) => lane.id === "GR:none"), "the unassigned GR item has its own lane");
    const load = P.capacityLoad(result, input);
    assert.ok(load.bottleneck && load.bottleneck.pct >= 100, JSON.stringify(load.bottleneck));
    assert.equal(result.lanes.find((lane) => lane.id === load.bottleneck.laneId)?.virtual, false, "the bottleneck is a real machine group");
    assert.ok(plan.plans.every((row) => "machineGroupId" in row));
    assert.ok(plan.changes.some((row) => row.field === "group" && row.jobId === "" && row.orderId === "" && row.subject === "เจียร์ออโต้ 1 แกน"), "history rows of the settings");
    assert.ok(plan.changes.every((row) => "subject" in row));

    const save = async (kind, payload, reason = "ทดสอบกำลังการผลิต") => (await rpc("app_gantt_capacity_save", { p_kind: kind, p_payload: payload, p_reason: reason }));
    const code = async (...args) => (await save(...args)).error?.message;
    // หัวหน้า GR: แผนก GR ได้ · RB ไม่ได้ · เครื่องที่เลือกได้เฉพาะ GR
    await as("persona-grh");
    const head = (await rpc("app_gantt_capacity")).data;
    assert.deepEqual(head.rights, { pp: false, all: false, depts: ["GR"] });
    assert.ok(head.machines.length && head.machines.every((row) => row.dept === "GR"));
    assert.equal(await code("group", { dept: "RB", name: "ไลน์ใหม่", units: 1 }), "BOM_FORBIDDEN");
    assert.equal(await code("overtime", { groupId: groupOf("ไลน์อบ Oven").id, date: day(NOW + 86400000), hours: 2 }), "BOM_FORBIDDEN", "OT of another department");
    // ลำดับตรวจ: รูป / แผนก / กลุ่มที่อ้างผิดมาก่อนสิทธิ์และเหตุผล
    assert.equal(await code("bogus", {}), "GANTT_INVALID");
    assert.equal(await code("group", null), "GANTT_INVALID");
    assert.equal(await code("group", { dept: "QA", name: "x", units: 1 }, ""), "GANTT_INVALID", "a department without a queue, before the reason");
    assert.equal(await code("overtime", { groupId: "nope", date: "2026-11-04", hours: 1 }, ""), "GANTT_INVALID", "an unknown group, before the reason");
    assert.equal(await code("group", { dept: "GR", name: "x", units: 1 }, " ab "), "GANTT_REASON_REQUIRED");
    // ค่า
    assert.equal(await code("group", { dept: "GR", name: "  ", units: 1 }), "GANTT_INVALID");
    assert.equal(await code("group", { dept: "GR", name: "ใหม่", units: 0 }), "GANTT_INVALID");
    assert.equal(await code("group", { dept: "GR", name: "ใหม่", units: 2.5 }), "GANTT_INVALID");
    assert.equal(await code("group", { dept: "GR", name: "ใหม่", machineIds: ["m-rb-ov1"] }), "GANTT_INVALID", "a machine of another department");
    assert.equal(await code("group", { dept: "GR", name: "ใหม่", machineIds: ["m-gr-ct1", "m-gr-ct1"] }), "GANTT_INVALID", "a machine twice");
    assert.equal(await code("group", { dept: "GR", name: "เจียร์บอล-ถ้วย", units: 1 }), "GANTT_INVALID", "an active name twice (case-insensitive)");
    assert.equal(await code("group", { id: groupOf("เจียร์ออโต้ 1 แกน").id, dept: "RB", name: "x", units: 1 }), "GANTT_INVALID", "the department of a group cannot change");
    assert.equal(await code("group", { id: groupOf("เจียร์ออโต้ 1 แกน").id, name: "เจียร์ออโต้ 1 แกน", machineIds: ["m-gr-ag3", "m-gr-ag1", "m-gr-ag2"], units: 99 }), "GANTT_NO_CHANGE", "same machines in another order, units ignored");
    // สร้างกลุ่มด้วยเครื่องที่เลือก: จำนวน = เครื่อง · ต่อท้ายแผนก · ประวัติ "group"
    const created = await save("group", { dept: "GR", name: "ตัดชิ้น", machineIds: ["m-gr-ct1"], units: 50 }, "  เพิ่มเครื่องตัด  ");
    assert.equal(created.error, null);
    const cut = created.data.groups.find((group) => group.name === "ตัดชิ้น");
    assert.deepEqual([cut.units, cut.active, cut.sort, cut.machineIds], [1, true, 3, ["m-gr-ct1"]]);
    // ค่าตั้งต้นของชิ้น: กลุ่มต้องเปิดใช้และเป็นของแผนกเดียวกัน · เท่าเดิม = GANTT_NO_CHANGE
    const item = demoGr.find((code) => !assigned.has(code));
    assert.equal(await code("item_group", { dept: "GR", itemCode: item, groupId: groupOf("ไลน์อบ Oven").id }), "GANTT_INVALID", "a group of another department");
    assert.equal(await code("item_group", { dept: "GR", itemCode: item, groupId: null }), "GANTT_NO_CHANGE");
    assert.equal((await save("item_group", { dept: "GR", itemCode: item, groupId: cut.id })).error, null);
    // ปิดกลุ่ม: ตั้ง OT ไม่ได้ · ใช้เป็นค่าตั้งต้นไม่ได้ · ชื่อใช้ซ้ำได้
    assert.equal((await save("group", { id: cut.id, name: "ตัดชิ้น", machineIds: ["m-gr-ct1"], active: false })).error, null);
    assert.equal(await code("overtime", { groupId: cut.id, date: day(NOW + 86400000), hours: 2 }), "GANTT_INVALID");
    assert.equal(await code("item_group", { dept: "GR", itemCode: "SE-X", groupId: cut.id }), "GANTT_INVALID");
    assert.equal(await code("item_group", { dept: "GR", itemCode: item, groupId: cut.id }), "GANTT_NO_CHANGE", "re-sending the old (now closed) group is no change");
    assert.equal((await save("group", { dept: "GR", name: "ตัดชิ้น", units: 2 })).error, null, "the name of a closed group is free");
    // OT: วันทำงาน ≤ 6 · วันอาทิตย์ / วันหยุด ≤ 8 · ทีละ 0.5 · 7 วันก่อนถึง 1 ปี · 0 = ลบ
    const auto = groupOf("เจียร์ออโต้ 1 แกน").id;
    // วันทำงานแรกหลังวันนี้ที่ไม่ใช่วันหยุดบริษัท (ชุดสาธิตมีวันหยุดข้างหน้า)
    let weekday = day(NOW + 86400000);
    for (let n = 2; new Date(`${weekday}T00:00:00Z`).getUTCDay() === 0 || holidays.includes(weekday); n += 1) weekday = day(NOW + n * 86400000);
    const sunday = "2026-11-08"; // วันอาทิตย์
    assert.equal(await code("overtime", { groupId: auto, date: weekday, hours: 6.5 }), "GANTT_INVALID");
    assert.equal(await code("overtime", { groupId: auto, date: weekday, hours: 1.25 }), "GANTT_INVALID");
    assert.equal(await code("overtime", { groupId: auto, date: sunday, hours: 8.5 }), "GANTT_INVALID");
    assert.equal(await code("overtime", { groupId: auto, date: "2026-10-26", hours: 2 }), "GANTT_INVALID", "more than seven days ago");
    assert.equal(await code("overtime", { groupId: auto, date: weekday, hours: 0 }), "GANTT_NO_CHANGE");
    assert.equal((await save("overtime", { groupId: auto, date: sunday, hours: 8 })).error, null);
    assert.equal((await save("overtime", { groupId: auto, date: weekday, hours: 6 })).error, null);
    assert.equal(await code("overtime", { groupId: auto, date: weekday, hours: 6 }), "GANTT_NO_CHANGE");
    assert.equal((await save("overtime", { groupId: auto, date: weekday, hours: 0 }, "ยกเลิก OT")).error, null);
    const after = (await rpc("app_gantt_capacity")).data;
    assert.deepEqual(after.overtime.filter((row) => row.groupId === auto).map((row) => [row.date, row.hours]), [[sunday, 8]]);
    const history = (await rpc("app_gantt_plan")).data.changes;
    const mine = history.filter((row) => row.by === "วิไล หัวหน้าแปรรูป" && row.jobId === "");
    assert.deepEqual(mine.find((row) => row.reason === "เพิ่มเครื่องตัด"), { at: mine.find((row) => row.reason === "เพิ่มเครื่องตัด").at, by: "วิไล หัวหน้าแปรรูป", dept: "GR", jobId: "", orderId: "", field: "group", from: null, to: "1 เครื่อง", reason: "เพิ่มเครื่องตัด", subject: "ตัดชิ้น" });
    assert.ok(mine.some((row) => row.field === "group" && row.from === "1 เครื่อง" && row.to === "ปิดใช้"));
    assert.ok(mine.some((row) => row.field === "item_group" && row.subject === item && row.from === null && row.to === "ตัดชิ้น"));
    assert.ok(mine.some((row) => row.field === "overtime" && row.subject === `เจียร์ออโต้ 1 แกน · ${weekday}` && row.from === "6" && row.to === null && row.reason === "ยกเลิก OT"));

    // กลุ่มเครื่องของงาน (app_gantt_save · machineGroup): กลุ่มต้องเปิดใช้และอยู่แผนกเดียวกัน · หัวหน้าแผนกเปลี่ยนงานที่ล็อกไม่ได้ · ประวัติ = ชื่อกลุ่ม
    const fresh = (await rpc("app_gantt_plan")).data;
    const order = fresh.queues.GR;
    const lockedId = fresh.plans.find((row) => row.locked && row.dept === "GR").jobId;
    const free = order.find((id) => id !== lockedId && !fresh.plans.find((row) => row.jobId === id)?.urgent);
    const jobSave = (args) => rpc("app_gantt_save", { p_dept: "GR", p_expected_version: fresh.versions.GR, p_order: order, p_job_id: free, p_patch: null, p_reason: "ย้ายไปเครื่องที่ว่าง", ...args });
    assert.equal((await jobSave({ p_patch: { machineGroup: groupOf("ไลน์อบ Oven").id } })).error?.message, "GANTT_INVALID", "a group of another department");
    assert.equal((await jobSave({ p_patch: { machineGroup: cut.id } })).error?.message, "GANTT_INVALID", "a closed group");
    assert.equal((await jobSave({ p_patch: { machineGroup: 5 } })).error?.message, "GANTT_INVALID");
    assert.equal((await jobSave({ p_patch: { machineGroup: null } })).error?.message, "GANTT_NO_CHANGE", "already following the item default");
    assert.equal((await jobSave({ p_patch: { machineGroup: auto } })).error, null);
    const moved = (await rpc("app_gantt_plan")).data;
    assert.equal(moved.plans.find((row) => row.jobId === free).machineGroupId, auto);
    assert.deepEqual(moved.changes.filter((row) => row.reason === "ย้ายไปเครื่องที่ว่าง").map((row) => [row.jobId, row.field, row.from, row.to, row.subject]), [[free, "machine_group", null, "เจียร์ออโต้ 1 แกน", null]]);
    // เฟส 3.1: ล็อกของฝ่ายวางแผนคุมตำแหน่งในคิวเท่านั้น · หัวหน้าแผนกเปลี่ยนกลุ่มเครื่องของงานที่ล็อกได้ (มีเหตุผล มีประวัติ) แต่ยังย้ายมันไม่ได้
    const lockedOrder = moved.queues.GR;
    const lockedAt = lockedOrder.indexOf(lockedId);
    const lockedDown = [...lockedOrder.slice(0, lockedAt), lockedOrder[lockedAt + 1], lockedId, ...lockedOrder.slice(lockedAt + 2)];
    const lockedSave = (args) => rpc("app_gantt_save", { p_dept: "GR", p_expected_version: moved.versions.GR, p_order: lockedOrder, p_job_id: lockedId, p_patch: { machineGroup: auto }, p_reason: "เครื่องเสีย ย้ายกลุ่ม", ...args });
    assert.equal((await lockedSave({ p_order: lockedDown })).error?.message, "GANTT_LOCKED", "a group change that also moves the locked job is refused");
    assert.equal((await lockedSave({ p_patch: { machineGroup: auto, startNotBefore: "2026-11-20" } })).error?.message, "GANTT_LOCKED", "so is one that changes its start date");
    assert.equal((await lockedSave({})).error, null, "the head changes the machine group of the PP-locked job without approval");
    const relocked = (await rpc("app_gantt_plan")).data;
    assert.deepEqual([relocked.plans.find((row) => row.jobId === lockedId).locked, relocked.plans.find((row) => row.jobId === lockedId).machineGroupId], [true, auto], "the lock stays");
    assert.deepEqual(relocked.queues.GR, lockedOrder, "and so does the queue");
    assert.deepEqual(relocked.changes.filter((row) => row.reason === "เครื่องเสีย ย้ายกลุ่ม").map((row) => [row.jobId, row.field, row.to, row.by]), [[lockedId, "machine_group", "เจียร์ออโต้ 1 แกน", "วิไล หัวหน้าแปรรูป"]]);

    // พนักงาน GR: อ่านได้ ไม่มีเครื่องให้เลือก แก้ไม่ได้
    await as("persona-gr");
    const staff = (await rpc("app_gantt_capacity")).data;
    assert.deepEqual([staff.rights, staff.machines], [{ pp: false, all: false, depts: [] }, []]);
    assert.ok(staff.groups.length >= 5);
    assert.equal(await code("group", { dept: "GR", name: "x", units: 1 }), "BOM_FORBIDDEN", "no department at all comes first");
    assert.equal(await code("bogus", {}), "BOM_FORBIDDEN");
    // ฝ่ายวางแผน (เฟส 3.1): ไม่แก้เรื่องเครื่องจักร · สิทธิ์ตรวจก่อนรูปของ payload · ยังล็อกตำแหน่งได้
    await as("persona-pp");
    assert.equal(await code("group", { dept: "PT", name: "ฉีดแกน", units: 2 }), "BOM_FORBIDDEN");
    assert.equal(await code("item_group", { dept: "GR", itemCode: item, groupId: auto }), "BOM_FORBIDDEN");
    assert.equal(await code("overtime", { groupId: auto, date: weekday, hours: 2 }), "BOM_FORBIDDEN");
    assert.equal(await code("bogus", {}), "BOM_FORBIDDEN");
    const ppPlan = (await rpc("app_gantt_plan")).data;
    const ppJob = (args) => rpc("app_gantt_save", { p_dept: "GR", p_expected_version: ppPlan.versions.GR, p_order: ppPlan.queues.GR, p_job_id: free, p_patch: null, p_reason: "ฝ่ายวางแผนปรับแผน", ...args });
    assert.equal((await ppJob({ p_patch: { machineGroup: null } })).error?.message, "BOM_FORBIDDEN", "the planner cannot send machineGroup, even unchanged");
    assert.equal((await ppJob({ p_patch: { locked: true } })).error, null, "but still locks a queue position");
    // ผู้จัดการทั่วไป (เฟส 4 M1 · 20270127010000): จัดคิวได้ และแก้เรื่องเครื่องจักรได้ทุกแผนก
    await as("persona-gm");
    assert.deepEqual((await rpc("app_gantt_capacity")).data.rights, { pp: true, all: true, depts: ["RB", "GR", "PT", "BG", "PK"] });
    assert.deepEqual((await rpc("app_gantt_plan")).data.rights.machineDepts, ["RB", "GR", "PT", "BG", "PK"]);
    assert.equal((await save("group", { dept: "PT", name: "ฉีดแกนสำรอง", units: 1 })).error, null, "the general manager creates a group");
    assert.equal((await save("overtime", { groupId: auto, date: weekday, hours: 2.5 })).error, null, "and changes overtime");
    // ฝ่ายขาย (เฟส 4 M1): อ่านแผน / กำลังการผลิต / นาทีต่อ kg ได้ (วันเสร็จคาดการณ์) แต่ไม่เห็นประวัติ เหตุผลของ OT เครื่อง หรือสิทธิ์ · บันทึกไม่ได้
    await as("persona-sa");
    const saPlan = (await rpc("app_gantt_plan")).data;
    assert.deepEqual(saPlan.rights, { pp: false, depts: [], machineDepts: [], baseline: false });
    assert.deepEqual(saPlan.changes, [], "no history for sales");
    assert.ok(saPlan.queues.GR.length > 0 && saPlan.plans.length > 0, "but the queues and plans the estimate needs");
    const saCap = (await rpc("app_gantt_capacity")).data;
    assert.deepEqual(saCap.rights, { pp: false, all: false, depts: [] });
    assert.deepEqual(saCap.machines, []);
    assert.ok(saCap.groups.length > 0 && saCap.overtime.length > 0 && saCap.overtime.every((row) => !Object.hasOwn(row, "reason")), "overtime hours without the reason");
    assert.equal((await rpc("app_gantt_rb_rates")).error, null);
    assert.equal(await code("group", { dept: "PT", name: "ฝ่ายขายตั้ง", units: 1 }), "BOM_FORBIDDEN");
    assert.equal((await rpc("app_gantt_save", { p_dept: "GR", p_expected_version: saPlan.versions.GR, p_order: saPlan.queues.GR, p_job_id: saPlan.queues.GR[0], p_patch: { urgent: true }, p_reason: "ฝ่ายขายเร่งงาน" })).error?.message, "BOM_FORBIDDEN");
    // ผู้จัดการโรงงาน / ผู้ช่วย: ทุกแผนก
    await as("persona-fm");
    assert.equal((await save("group", { dept: "PT", name: "ฉีดแกน", units: 2 })).error, null);
    const fmPlan = (await rpc("app_gantt_plan")).data;
    assert.equal((await rpc("app_gantt_save", { p_dept: "GR", p_expected_version: fmPlan.versions.GR, p_order: fmPlan.queues.GR, p_job_id: free, p_patch: { machineGroup: null }, p_reason: "กลับไปตามค่าตั้งต้น" })).error, null,
      "the factory manager sets the group of a job");
    await as("persona-afm");
    assert.deepEqual((await rpc("app_gantt_capacity")).data.rights.depts, ["RB", "GR", "PT", "BG", "PK"]);
    assert.equal((await save("overtime", { groupId: auto, date: weekday, hours: 1.5 })).error, null, "the assistant factory manager adds overtime");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

test("MDR F2 curves: the mock attaches a curve with the same outcomes as app_lab_mdr_attach_curves and never overwrites", async () => {
  const keys = ["MNP_HARNESS_MDR_SEED", "MNP_HARNESS_MDR_CURVES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  const result = (name, id, mh, setMinutes = 1) => ({ name, machine_id: id, test_date: "2026-11-03", test_time: "08:00", temperature_c: 155, set_minutes: setMinutes, ml: 400, mh, t90_s: 100, curve: null });
  const curve = Array.from({ length: 61 }, (_, second) => (second < 5 ? 70 - 6 * second : 40 + (second - 5)));
  const item = (name, id, values = curve) => ({ name, test_date: "2026-11-03", machine_id: id, curve: values });
  try {
    globalThis.MNP_HARNESS_MDR_SEED = [result("A2004F2", "111", 950), result("A2004F2", "112", 950), result("A2004F2", "113", 950, 5), result("A2004F2", "114", 999)];
    globalThis.MNP_HARNESS_MDR_CURVES = [item("A2004F2", "112")]; // seeded from the sample folder
    const { sb } = mock();
    const attach = (items) => sb.rpc("app_lab_mdr_attach_curves", { p_curves: items });
    const { data } = await attach([item("A2004F2", "111"), item("A2004F2", "112"), item("A2004F2", "113"), item("A2004F2", "114"), item("A2004F2", "999")]);
    assert.deepEqual(data.items.map((entry) => entry.outcome), ["attached", "already", "short", "mismatch", "no_result"]);
    assert.deepEqual([data.received, data.attached, data.already, data.short, data.mismatch, data.no_result, data.ambiguous], [5, 1, 1, 1, 1, 1, 0]);
    const feed = (await sb.rpc("app_lab_mdr_feed", { p_part: "F2", p_formula: "A2004", p_date: "2026-11-03" })).data;
    assert.equal(feed.curves.length, 2, "the seeded curve (112) and the attached one (111)");
    assert.equal((await attach([item("A2004F2", "111", curve.map((value) => value + 1))])).data.items[0].outcome, "already", "a stored curve is not overwritten");
    const bad = await attach([item("A2004F2", "111"), item("A2004F1", "111")]);
    assert.equal(bad.error.message, "LAB_MDR_INVALID_CURVE");
    assert.equal(bad.error.details, "2", "the index of the bad item, 1-based");
    assert.equal((await attach([])).error.message, "LAB_MDR_INVALID_PAYLOAD");
    assert.equal((await attach([item("A2004F2", "111", curve.slice(0, 9))])).error.message, "LAB_MDR_INVALID_CURVE");
    // the MH tolerance is 0.5 header units (the curve peaks at 95 = 950): 0.4 and exactly 0.5 attach, 0.6 is a mismatch
    globalThis.MNP_HARNESS_MDR_SEED = [result("B2F2", "1", 950.4), result("B2F2", "2", 950.5), result("B2F2", "3", 950.6)];
    globalThis.MNP_HARNESS_MDR_CURVES = [];
    const edge = mock().sb;
    const outcomes = (await edge.rpc("app_lab_mdr_attach_curves", { p_curves: [item("B2F2", "1"), item("B2F2", "2"), item("B2F2", "3")] })).data.items.map((entry) => entry.outcome);
    assert.deepEqual(outcomes, ["attached", "attached", "mismatch"]);
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

test("MDR start torque: the mock feed sends the first value of each test's curve as start_torque, null without a curve (like app_lab_mdr_feed)", async () => {
  const keys = ["MNP_HARNESS_MDR_SEED", "MNP_HARNESS_MDR_CURVES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  const base = { test_date: "2026-11-03", test_time: "08:00", temperature_c: 155, set_minutes: 1, ml: 400, mh: 950, t90_s: 100 };
  try {
    globalThis.MNP_HARNESS_MDR_SEED = [
      { ...base, name: "A2004F2", machine_id: "111", curve: null },
      { ...base, name: "A2004F2", machine_id: "112", curve: [775.5, 700, 650, 600, 650, 700, 800, 900, 1000, 1100] },
      { ...base, name: "A2004F2", machine_id: "113", curve: [0, 100, 200, 300, 400, 500, 600, 700, 800, 900] },
    ];
    globalThis.MNP_HARNESS_MDR_CURVES = [];
    const { sb } = mock();
    const { data } = await sb.rpc("app_lab_mdr_feed", { p_part: "F2", p_formula: "A2004", p_date: "2026-11-03" });
    const byId = Object.fromEntries(data.tests.map((row) => [row.machine_id, row.start_torque]));
    assert.deepEqual(byId, { 111: null, 112: 775.5, 113: 0 }, "no curve = null, a stored curve = its first value, 0 stays 0");
    assert.ok(data.tests.every((row) => "start_torque" in row && "t90_s" in row && "machine_id" in row), "the key is added next to the existing ones");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

test("MDR batch lot: the mock sets, keeps, conflicts and replaces a lot with the outcomes of app_lab_mdr_set_lots, and the feed carries the five lot keys", async () => {
  const keys = ["MNP_HARNESS_MDR_SEED", "MNP_HARNESS_MDR_CURVES", "MNP_HARNESS_MDR_LOTS"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  const result = (id, time) => ({ name: "T0001F1", machine_id: id, test_date: "2026-11-10", test_time: time, temperature_c: 155, set_minutes: 5, ml: 2, mh: 8, t90_s: 160, curve: Array.from({ length: 301 }, (_, second) => Math.min(8, 2 + second * 0.05)) });
  const lot = (time, reportId, production = "2026-11-05", name = "T0001F1") => ({ name, test_date: "2026-11-10", test_time: time, report_id: reportId, production_date: production, source_file: "T0001F1 5-11-26.xls" });
  try {
    globalThis.MNP_HARNESS_MDR_SEED = [result("111", "08:23"), result("112", "08:40"), result("113", "09:00"), result("114", "09:00"), result("115", "09:30")];
    globalThis.MNP_HARNESS_MDR_CURVES = [];
    globalThis.MNP_HARNESS_MDR_LOTS = [];
    const { sb } = mock();
    const rows = async () => Object.fromEntries((await sb.rpc("app_lab_mdr_feed", { p_part: "F1", p_formula: "T0001", p_date: null })).data.tests.map((row) => [row.machine_id, row]));
    const setLots = (list, replace = false) => sb.rpc("app_lab_mdr_set_lots", { p_rows: list, p_replace: replace });
    const lotKeys = (row) => [row.production_date, row.lot_mill, row.lot_strand, row.lot_specimen, row.lot_report_id];
    assert.ok(Object.values(await rows()).every((row) => lotKeys(row).every((value) => value === null)), "no lot yet: the five keys are there and null");

    const first = await setLots([lot("08:23", "123"), lot("08:40", "112"), lot("07:00", "111"), lot("09:00", "113"), lot("09:00", "999")]);
    assert.deepEqual(first.data.items.map((entry) => entry.outcome), ["set", "set", "no_result", "set", "ambiguous"]);
    assert.deepEqual(first.data.items.map((entry) => entry.index), [1, 2, 3, 4, 5]);
    assert.deepEqual([first.data.received, first.data.set, first.data.unchanged, first.data.no_result, first.data.ambiguous, first.data.conflict], [5, 3, 0, 1, 1, 0]);
    assert.deepEqual(first.data.items.slice(0, 2).map((entry) => [entry.machine_id, entry.id_differs]), [["111", true], ["112", false]], "the report ID 123 differs from the machine ID 111");
    assert.equal(first.data.items[3].machine_id, "113", "two tests at 09:00: the report ID picks the one with the same machine ID");
    let now = await rows();
    assert.deepEqual(lotKeys(now["111"]), ["2026-11-05", 1, 2, 3, "123"], "a three-digit report ID 1-9 = mill, strand, specimen");
    assert.deepEqual(lotKeys(now["112"]), ["2026-11-05", 1, 1, 2, "112"]);
    assert.deepEqual(lotKeys(now["113"]), ["2026-11-05", 1, 1, 3, "113"]);
    assert.deepEqual(lotKeys(now["114"]), [null, null, null, null, null], "the other test at 09:00 was not touched");

    assert.equal((await setLots([lot("08:23", "123")])).data.items[0].outcome, "unchanged", "the same lot again");
    const conflict = await setLots([lot("08:23", "123", "2026-11-06")]);
    assert.deepEqual([conflict.data.items[0].outcome, conflict.data.items[0].stored_production_date], ["conflict", "2026-11-05"]);
    assert.equal((await rows())["111"].production_date, "2026-11-05", "not replaced without p_replace");
    const replaced = await setLots([lot("08:23", "123", "2026-11-06")], true);
    assert.equal(replaced.data.items[0].outcome, "set");
    assert.equal((await rows())["111"].production_date, "2026-11-06");
    assert.equal((await setLots([lot("08:23", "124", "2026-11-06")])).data.items[0].outcome, "set", "the same date with another report ID is not a conflict");
    assert.deepEqual(lotKeys((await rows())["111"]).slice(1), [1, 2, 4, "124"]);

    const bad = await setLots([lot("08:23", "123"), lot("08:23", "123", "2026-11-05", "T0001")]);
    assert.equal(bad.error.message, "LAB_MDR_INVALID_LOT");
    assert.equal(bad.error.details, "2", "the place of the bad row, 1-based");
    assert.equal((await setLots([lot("08:23", "123", "2999-01-01")])).error.message, "LAB_MDR_INVALID_LOT");
    assert.equal((await setLots([{ ...lot("08:23", "123"), source_file: "badname" }])).error.message, "LAB_MDR_INVALID_LOT");
    assert.equal((await setLots([])).error.message, "LAB_MDR_INVALID_PAYLOAD");
    assert.equal((await setLots(Array.from({ length: 26 }, () => lot("08:23", "123")))).error.message, "LAB_MDR_INVALID_PAYLOAD");

    // lots found in the sample folder are set when the page opens
    globalThis.MNP_HARNESS_MDR_LOTS = [lot("09:30", "115")];
    assert.deepEqual(lotKeys((await (async () => { const edge = mock().sb; return Object.fromEntries((await edge.rpc("app_lab_mdr_feed", { p_part: "F1", p_formula: "T0001", p_date: null })).data.tests.map((row) => [row.machine_id, row])); })())["115"]), ["2026-11-05", 1, 1, 5, "115"]);
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

// แผนผลิต เฟส 4 M1: ชุดสาธิต ?ganttdemo=1 มีงานของซื้อและงาน RB ที่วัตถุดิบไม่พอ และใบของฝ่ายขายที่คาดว่าเสร็จหลังกำหนดส่งคลัง (ดูได้บน localhost)
test("gantt phase 4 M1: ?ganttdemo=1 shows a bought part and an RB chemical that run short, and a sales order expected after its warehouse due date", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const P = require("../../modules/production-schedule.js");
    const G = require("../../modules/gantt-pages.js");
    const R = globalThis.MNP_BOM_RULES;
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-pp", now: () => NOW });
    const rpc = async (name, args = {}) => (await sb.rpc(name, args)).data;
    const master = await rpc("app_bom_master");
    const rf = await rpc("app_rf_master");
    const plan = await rpc("app_gantt_plan");
    const input = G.engineInput({ data: master, rules: R, now: NOW, holidays: new Set(), plan: { plans: plan.plans, queues: plan.queues }, rbRates: await rpc("app_gantt_rb_rates"), capacity: await rpc("app_gantt_capacity") });
    const result = P.buildSchedule(input);
    const marks = P.materialShortages(result, G.shortageSources({ result, data: master, helpers: globalThis.MNP_BOM_ACTIONS.helpers, rf: { data: rf, remote: true }, rfRules: globalThis.MNP_RUBBERFLOW_RULES, now: NOW }));
    const shortOf = (kind, dept) => Object.entries(marks).filter(([id, list]) => result.stages.find((stage) => stage.id === id)?.dept === dept && list.some((item) => item.kind === kind));
    assert.ok(shortOf("part", "ST").some(([, list]) => list.some((item) => item.code === "P-BOX-01")), "P-BOX-01 runs short for a later bought-part job");
    assert.ok(shortOf("chemical", "RB").some(([, list]) => list.some((item) => item.code === "TMTD")), "TMTD runs short for a later RB job");
    for (const id of Object.keys(marks)) {
      const stage = result.stages.find((item) => item.id === id);
      assert.ok(stage.status === "queued" && stage.actualStart === null, `${id}: only jobs not started are marked`);
    }
    const sales = result.orders.find((order) => order.id === "DEMO-SA-03");
    assert.ok(sales && sales.late === true && sales.daysLate > 0, "DEMO-SA-03 is expected after its warehouse due date");
    assert.ok(master.orders.some((order) => order.id === "DEMO-SA-01"), "the sales demo orders are there");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

// แผนผลิต เฟส 4 M2: app_gantt_baseline_save + baselines ของ app_gantt_plan (สัญญาเดียวกับ 20270129010000) และชุดสาธิต ?ganttdemo=1
test("gantt phase 4 M2: baselines follow the contract (planner only, reason to replace, history row, codes) and ?ganttdemo=1 seeds some baselines", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const DAY = 86400000;
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-pp", now: () => NOW });
    const rpc = async (name, args = {}) => sb.rpc(name, args);
    const as = async (persona) => assert.equal((await rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
    const code = async (args) => { const out = await rpc("app_gantt_baseline_save", args); return out.error ? String(out.error.message) : null; };
    const master = (await rpc("app_bom_master")).data;
    const plan = (await rpc("app_gantt_plan")).data;
    assert.equal(plan.rights.baseline, true);
    assert.ok(plan.baselines.length > 0, "the demo keeps some baselines");
    const kept = new Set(plan.baselines.map((row) => row.jobId));
    const orderOf = (jobId) => master.jobs.find((job) => job.id === jobId)?.orderId;
    assert.ok(plan.baselines.every((row) => ["DEMO-G01", "DEMO-G02", "DEMO-G03"].includes(orderOf(row.jobId)) && /Z$/.test(row.plannedStart) && Date.parse(row.plannedFinish) > Date.parse(row.plannedStart)));
    assert.equal(plan.changes.filter((row) => row.field === "baseline").length, 1, "one demo re-save in the history");
    const live = (job) => ["released", "in_progress"].includes(master.orders.find((row) => row.id === job.orderId)?.status);
    const free = master.jobs.filter((job) => live(job) && ["GR", "PK"].includes(job.dept) && job.status !== "done" && job.status !== "cancelled" && !kept.has(job.id)).slice(0, 2);
    assert.equal(free.length, 2, "some open jobs have no baseline yet");
    const row = (job, startDays = 1, finishDays = 2) => ({ jobId: job.id, plannedStart: new Date(NOW + startDays * DAY).toISOString(), plannedFinish: new Date(NOW + finishDays * DAY).toISOString() });
    assert.deepEqual((await rpc("app_gantt_baseline_save", { p_jobs: free.map((job) => row(job)) })).data, { saved: 2, replaced: 0 });
    const keptJob = master.jobs.find((job) => job.id === plan.baselines[0].jobId);
    assert.equal(await code({ p_jobs: [row(free[0], 1, 3), row(keptJob)] }), "GANTT_REASON_REQUIRED", "replacing needs a reason");
    assert.equal(await code({ p_jobs: [row(free[0], 1, 3)], p_reason: "ab" }), "GANTT_REASON_REQUIRED");
    assert.deepEqual((await rpc("app_gantt_baseline_save", { p_jobs: [row(free[0], 1, 3), row(free[1])], p_reason: "ลูกค้าเลื่อนรับ" })).data, { saved: 0, replaced: 1 }, "the same value is skipped");
    assert.equal(await code({ p_jobs: [row(free[0], 1, 3)], p_reason: "ลูกค้าเลื่อนรับ" }), "GANTT_NO_CHANGE");
    const after = (await rpc("app_gantt_plan")).data;
    const history = after.changes.filter((item) => item.field === "baseline" && item.reason === "ลูกค้าเลื่อนรับ");
    assert.equal(history.length, 1);
    assert.match(history[0].from, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}\/\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    assert.equal(after.baselines.find((item) => item.jobId === free[0].id).plannedFinish, new Date(NOW + 3 * DAY).toISOString());
    assert.equal(await code({ p_jobs: [row(free[0], 2, 1)] }), "GANTT_INVALID", "finish before start");
    assert.equal(await code({ p_jobs: [{ ...row(free[0]), plannedStart: "2027-02-30T08:00:00Z" }] }), "GANTT_INVALID", "a date that does not exist");
    assert.equal(await code({ p_jobs: [row(free[0]), row(free[0])] }), "GANTT_INVALID", "the same job twice");
    assert.equal(await code({ p_jobs: [] }), "GANTT_INVALID");
    assert.equal(await code({ p_jobs: [{ ...row(free[0]), jobId: "NOPE" }] }), "GANTT_STALE");
    const st = master.jobs.find((job) => live(job) && job.dept === "ST");
    if (st) assert.equal(await code({ p_jobs: [row(st)] }), "GANTT_INVALID", "only queue departments keep a baseline");
    // หัวหน้าแผนก / พนักงาน: อ่านแผนตั้งต้นได้ เก็บไม่ได้
    await as("persona-grh");
    const head = (await rpc("app_gantt_plan")).data;
    assert.equal(head.rights.baseline, false);
    assert.equal(head.baselines.length, after.baselines.length);
    assert.equal(await code({ p_jobs: [row(free[1], 1, 4)], p_reason: "ลองดู" }), "BOM_FORBIDDEN");
    await as("persona-gr");
    assert.equal(await code({ p_jobs: [row(free[1], 1, 4)], p_reason: "ลองดู" }), "BOM_FORBIDDEN");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

test("gantt phase 4 M3: alert sync follows the contract (recipients, no repeat, back on time, 12 hour hold, validation) and queue moves alert the department head except the actor", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const HOUR = 3600000;
    let clock = NOW;
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-pp", now: () => clock });
    const rpc = async (name, args = {}) => sb.rpc(name, args);
    const as = async (persona) => assert.equal((await rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
    const sync = async (state) => { const out = await rpc("app_gantt_alerts_sync", { p_state: state }); return out.error ? String(out.error.message) : out.data; };
    const feedOf = async (persona) => { await as(persona); const out = (await rpc("app_gantt_alerts")).data; await as("persona-pp"); return out.alerts; };
    const master = (await rpc("app_bom_master")).data;
    const live = (order) => ["released", "in_progress"].includes(order?.status);
    const order = master.orders.find((row) => live(row) && master.jobs.some((job) => job.orderId === row.id && job.dept === "GR" && job.status !== "cancelled"));
    assert.ok(order, "an open order with GR work");
    const deptsOf = new Set(master.jobs.filter((job) => job.orderId === order.id && job.status !== "cancelled").map((job) => job.dept));
    const outside = ["ST", "RB", "GR", "PT", "BG", "PK"].find((dept) => !deptsOf.has(dept));

    // ใบเลยกำหนด: PP + ฝ่ายขาย + หัวหน้าแผนกที่ทำให้ช้า · พนักงาน GR / หัวหน้า PK ไม่ได้รับ
    const first = await sync({ late: [{ order: order.id, daysLate: 2, depts: ["GR"] }] });
    assert.ok(first.notified >= 4, JSON.stringify(first));
    assert.equal(first.alerts.length, 1, "the caller (PP) is a recipient");
    assert.equal(first.alerts[0].kind, "late");
    assert.equal(first.alerts[0].title, `ใบสั่งผลิต ${order.id} จะเสร็จช้ากว่ากำหนดส่งคลัง`);
    assert.match(first.alerts[0].body, /2 วัน · แผนกที่ทำให้ช้า: GR$/);
    for (const persona of ["persona-sa", "persona-sah", "persona-grh"]) assert.equal((await feedOf(persona)).length, 1, persona);
    // M3.1: ลิงก์ต่อผู้รับ · ฝ่ายขาย = หน้าใบของฝ่ายขาย · ฝ่ายวางแผน / หัวหน้าแผนก = หน้าแผนผลิต
    assert.equal(first.alerts[0].url, "/pp/gantt");
    for (const persona of ["persona-sa", "persona-sah"]) assert.equal((await feedOf(persona))[0].url, `/sa/order/${order.id}`, persona);
    assert.equal((await feedOf("persona-grh"))[0].url, "/pp/gantt");
    for (const persona of ["persona-gr", "persona-pkh", "persona-fm"]) assert.equal((await feedOf(persona)).length, 0, `${persona} only gets the morning summary or nothing`);
    // ยังเลยอยู่ = ไม่แจ้งซ้ำ · ชนิดที่ไม่ส่งมาไม่ถูกแตะ
    assert.deepEqual(await sync({ late: [{ order: order.id, daysLate: 3, depts: ["GR"] }] }).then((out) => [out.notified, out.resolved]), [0, 0]);
    assert.deepEqual(await sync({ overload: [] }).then((out) => [out.notified, out.resolved]), [0, 0]);
    // กลับมาทันกำหนด: ล้าง + แจ้งผู้รับชุดเดิม
    const back = await sync({ late: [] });
    assert.equal(back.resolved, 1);
    assert.equal(back.alerts[0].kind, "on_time");
    assert.equal((await feedOf("persona-grh"))[0].title, `ใบสั่งผลิต ${order.id} กลับมาทันกำหนดส่งคลัง`);
    assert.equal((await feedOf("persona-sa"))[0].url, `/sa/order/${order.id}`, "back on time keeps the SA order link");
    // เลยอีกภายใน 12 ชม. = เก็บสถานะเงียบ ๆ · หลัง 12 ชม. แจ้งได้อีก
    clock += HOUR;
    assert.equal((await sync({ late: [{ order: order.id, daysLate: 1 }] })).notified, 0);
    await sync({ late: [] });
    clock += 13 * HOUR;
    assert.ok((await sync({ late: [{ order: order.id, daysLate: 1 }] })).notified >= 3);

    // ตรวจทั้งชุดก่อนเขียน
    assert.equal(await sync({ other: [] }), "GANTT_INVALID");
    assert.equal(await sync([]), "GANTT_INVALID");
    assert.equal(await sync({ late: [{ order: order.id, daysLate: 0 }] }), "GANTT_INVALID");
    assert.equal(await sync({ late: [{ order: order.id, daysLate: 1.5 }] }), "GANTT_INVALID");
    assert.equal(await sync({ late: [{ order: order.id, daysLate: 1 }, { order: order.id, daysLate: 2 }] }), "GANTT_INVALID", "the same order twice");
    if (outside) assert.equal(await sync({ late: [{ order: order.id, daysLate: 1, depts: [outside] }] }), "GANTT_INVALID", "a department with no job on the order");
    assert.equal(await sync({ late: [{ order: "NOPE", daysLate: 1 }] }), "GANTT_STALE");
    assert.equal(await sync({ shortage: { sources: ["stock"], items: [] } }), "GANTT_INVALID");
    assert.equal(await sync({ shortage: { sources: ["part", "part"], items: [] } }), "GANTT_INVALID");
    const queued = master.jobs.find((job) => job.status === "queued" && job.dept === "GR" && live(master.orders.find((row) => row.id === job.orderId)));
    assert.equal(await sync({ shortage: { sources: ["part"], items: [{ job: queued.id, source: "chemical", plannedStart: new Date(clock).toISOString(), codes: 1 }] } }), "GANTT_INVALID", "a source that was not declared");
    assert.equal(await sync({ shortage: { sources: ["part"], items: [{ job: queued.id, source: "part", plannedStart: new Date(clock + 11 * 24 * HOUR).toISOString(), codes: 1 }] } }), "GANTT_INVALID", "too far ahead");
    const started = master.jobs.find((job) => job.status === "in_progress" && live(master.orders.find((row) => row.id === job.orderId)));
    if (started) assert.equal(await sync({ shortage: { sources: ["part"], items: [{ job: started.id, source: "part", plannedStart: new Date(clock).toISOString(), codes: 1 }] } }), "GANTT_STALE", "a started job");

    // วัตถุดิบไม่พอ: PP + หัวหน้า ST + หัวหน้าแผนกของงาน · ล้างเฉพาะแหล่งที่ส่งมา
    const short = await sync({ shortage: { sources: ["part"], items: [{ job: queued.id, source: "part", plannedStart: new Date(clock + 2 * HOUR).toISOString(), codes: 2 }] } });
    assert.ok(short.notified >= 3);
    assert.equal(short.alerts[0].title, `วัตถุดิบไม่พอสำหรับงาน ${queued.id} (GR)`);
    assert.match(short.alerts[0].body, /^ชิ้นส่วนซื้อ ไม่พอ 2 รายการ/);
    assert.equal((await feedOf("persona-sth"))[0].kind, "shortage");
    assert.equal((await sync({ shortage: { sources: ["chemical"], items: [] } })).resolved, 0, "the part alert is not touched by a chemical-only sync");
    assert.equal((await sync({ shortage: { sources: ["part"], items: [] } })).resolved, 1);

    // กลุ่มเครื่องเกินกำลัง: หัวหน้าแผนกของกลุ่ม + PP · สัปดาห์ = วันจันทร์ของสัปดาห์นี้ถึง +3 สัปดาห์
    const group = (await rpc("app_gantt_capacity")).data.groups.find((row) => row.active && row.dept === "GR");
    assert.ok(group, "the demo has an active GR machine group");
    const monday = "2026-11-09"; // นาฬิกา = พุธ 4 พ.ย. 2026 (สัปดาห์ที่เริ่ม 2 พ.ย.) → สัปดาห์ถัดไป
    assert.equal(await sync({ overload: [{ group: group.id, week: "2026-11-10", pct: 120, weeks: 1 }] }), "GANTT_INVALID", "not a Monday");
    assert.equal(await sync({ overload: [{ group: group.id, week: "2026-10-26", pct: 120, weeks: 1 }] }), "GANTT_INVALID", "a past week");
    assert.equal(await sync({ overload: [{ group: group.id, week: monday, pct: 100, weeks: 1 }] }), "GANTT_INVALID", "exactly 100% is not over");
    assert.equal(await sync({ overload: [{ group: "00000000-0000-4000-8000-000000000000", week: monday, pct: 120, weeks: 1 }] }), "GANTT_STALE");
    const over = await sync({ overload: [{ group: group.id, week: monday, pct: 150.06, weeks: 2 }] });
    assert.ok(over.notified >= 2);
    assert.equal(over.alerts[0].title, `กลุ่มเครื่อง ${group.name} (GR) ภาระเกินกำลัง`);
    assert.match(over.alerts[0].body, /^ภาระสูงสุด 150\.1% ในสัปดาห์ที่เริ่ม 09\/11\/2569 · เกิน 100% 2 จาก 4 สัปดาห์ข้างหน้า$/);

    // ย้ายคิว: หัวหน้า GR ย้ายเอง = ไม่แจ้งตัวเอง · ฝ่ายวางแผนย้าย = หัวหน้า GR ได้รับ
    await as("persona-grh");
    const headBefore = (await rpc("app_gantt_alerts")).data.alerts.length;
    const plan = (await rpc("app_gantt_plan")).data;
    const q = plan.queues.GR;
    const up = (list) => [...list.slice(0, -2), list[list.length - 1], list[list.length - 2]];
    const moved = await rpc("app_gantt_save", { p_dept: "GR", p_expected_version: plan.versions.GR, p_order: up(q), p_job_id: q[q.length - 1], p_patch: null, p_reason: "หัวหน้าย้ายเอง" });
    assert.equal(moved.error, null);
    assert.equal((await rpc("app_gantt_alerts")).data.alerts.length, headBefore, "the actor is not alerted");
    await as("persona-pp");
    const q2 = up(q);
    assert.equal((await rpc("app_gantt_save", { p_dept: "GR", p_expected_version: plan.versions.GR + 1, p_order: up(q2), p_job_id: q2[q2.length - 1], p_patch: null, p_reason: "ฝ่ายวางแผนสลับคิว" })).error, null);
    const headFeed = await feedOf("persona-grh");
    assert.equal(headFeed.length, headBefore + 1);
    assert.equal(headFeed[0].kind, "queue");
    assert.equal(headFeed[0].url, "/pp/gantt", "queue moves open the plan page");
    assert.equal(headFeed[0].title, `มีการย้ายคิวงาน ${q2[q2.length - 1]} (GR)`);
    assert.match(headFeed[0].body, / · เหตุผล: ฝ่ายวางแผนสลับคิว$/);

    // ฝ่ายขาย: อ่านรายการของตัวเองได้ ส่งสถานะไม่ได้ (คำนวณแผนครบไม่ได้)
    await as("persona-sa");
    const sa = (await rpc("app_gantt_alerts")).data;
    assert.equal(sa.test, true);
    assert.ok(sa.alerts.length >= 1 && sa.alerts.every((row) => ["late", "on_time"].includes(row.kind)), "sales only hears about late orders");
    assert.equal(await sync({ late: [] }), "BOM_FORBIDDEN");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

test("gantt phase 4 M3.1: with ?ganttdemo=1 sales sees a late-order alert and a morning summary before anyone opens the plan, linked to the SA pages; once a state exists nothing is seeded", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-sa", now: () => NOW });
    const rpc = async (name, args = {}) => sb.rpc(name, args);
    const as = async (persona) => assert.equal((await rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
    const sa = (await rpc("app_gantt_alerts")).data;
    assert.equal(sa.test, true);
    assert.deepEqual(sa.alerts.map((row) => [row.kind, row.url]), [["summary", "/sa/orders"], ["late", "/sa/order/DEMO-SA-03"]], "newest first: the summary, then the late alert");
    assert.equal(sa.alerts[1].title, "ใบสั่งผลิต DEMO-SA-03 จะเสร็จช้ากว่ากำหนดส่งคลัง");
    assert.equal(sa.alerts[0].title, "สรุปแผนผลิตเช้านี้: ใบเลยกำหนด 1 ใบ");
    assert.ok(Date.parse(sa.alerts[1].at) < Date.parse(sa.alerts[0].at) && Date.parse(sa.alerts[0].at) <= NOW, "the late alert came before the latest 08:30 summary");
    assert.equal((await rpc("app_gantt_alerts")).data.alerts.length, 2, "seeded once");
    await as("persona-sah");
    assert.deepEqual((await rpc("app_gantt_alerts")).data.alerts.map((row) => row.url), ["/sa/orders", "/sa/order/DEMO-SA-03"], "the SA head too");
    await as("persona-pp");
    assert.deepEqual((await rpc("app_gantt_alerts")).data.alerts.map((row) => [row.kind, row.url]), [["late", "/pp/gantt"]], "PP got the late alert with the plan link, no SA summary");
    // แผนผลิตเปิดแล้วใบยังเลยกำหนด = ปรับสถานะเงียบ ๆ (ไม่แจ้งซ้ำ)
    const again = await rpc("app_gantt_alerts_sync", { p_state: { late: [{ order: "DEMO-SA-03", daysLate: 3 }] } });
    assert.equal(again.data.notified, 0, "the seeded state counts as already notified");
    // ไม่มี ?ganttdemo=1 หรือมีสถานะแล้ว = ไม่ใส่ตัวอย่าง
    const plain = createMockSupabase({ sandbox: true, bomDemo: true, as: "persona-sa", now: () => NOW }).client;
    const none = (await plain.rpc("app_gantt_alerts", {})).data;
    assert.deepEqual(none.alerts, [], "no demo alerts without ?ganttdemo=1");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

test("gantt leftovers (20270220010000): settings / rest days / actuals / forecast inputs follow the contract rights and checks; ?ganttdemo=1 seeds one custom item, one settings change and demo actuals", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED", "MNP_COST_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    globalThis.MNP_COST_RULES = require("../../modules/cost-rules.js");
    const D = require("../../modules/gantt-data.js");
    let clock = NOW; // เลื่อนนาฬิกาท้ายเทสต์เพื่อตรวจช่วง 60 วันของใบที่ปิดแล้ว
    const { client: sb } = createMockSupabase({ sandbox: true, ganttDemo: true, as: "persona-pp", now: () => clock });
    const rpc = async (name, args = {}) => sb.rpc(name, args);
    const as = async (persona) => assert.equal((await rpc("app_sandbox_enter", { p_persona_id: persona })).error, null);
    const code = async (name, args) => (await rpc(name, args)).error?.message ?? null;
    const master = (await rpc("app_bom_master")).data;
    const rb = master.jobs.find((job) => job.orderId === "DEMO-G01" && job.dept === "RB");
    // ชุดสาธิต
    const set = (await rpc("app_gantt_settings")).data;
    assert.deepEqual([set.fixedDays.SR, set.restDays[rb.itemCode], set.defaultRestDays, set.rights], [0.5, 3, 4, { settings: true, restDays: true }]);
    assert.deepEqual(set.history.map((row) => row.kind), ["settings", "rest_days"], "newest first");
    const actuals = D.normalizeActuals((await rpc("app_gantt_actuals")).data);
    assert.ok(actuals.rbLotStarts[rb.id] > 0, "the RubberFlow lot start of DEMO-G01");
    // ผลรวมต่องานของล็อตสาธิต: ผ่าน (รับ 0.6 วันก่อน + พัก 3 วัน = ยังพักอยู่) · กักแล้วหัวหน้า QA รับ (0.2 วันก่อน) → ปล่อยช้าสุด = ล็อตที่ยังพัก
    const raw = (await rpc("app_gantt_actuals")).data;
    assert.deepEqual(Object.keys(raw).sort(), ["rbLotStarts", "rod"]);
    assert.deepEqual(raw.rod[rb.id], {
      srFirstAt: new Date(NOW - 0.6 * 86400000).toISOString(), srLastAt: new Date(NOW - 0.5 * 86400000).toISOString(), srPending: false,
      qaReleaseAt: new Date(NOW - 0.6 * 86400000 + 3 * 86400000).toISOString(), qaBlocked: false,
    });
    assert.ok(Object.values(raw.rod).every((row) => Object.keys(row).sort().join() === "qaBlocked,qaReleaseAt,srFirstAt,srLastAt,srPending"), "no per-lot fields");
    assert.deepEqual(actuals.rod[rb.id].qaReleaseAt, NOW + 2.4 * 86400000);
    // ค่าตั้งต้นของแผน: ตรวจตามลำดับ
    const fixed = { ST: 1, SR: 1, QA: 1, WH: 1 };
    const fallback = { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 };
    assert.equal(await code("app_gantt_settings_save", { p_fixed_days: { ...fixed, WH: 0.3 }, p_fallback_days: fallback, p_reason: " x " }), "GANTT_INVALID", "values are checked before the reason");
    assert.equal(await code("app_gantt_settings_save", { p_fixed_days: fixed, p_fallback_days: fallback, p_reason: " x " }), "GANTT_REASON_REQUIRED");
    assert.equal(await code("app_gantt_settings_save", { p_fixed_days: { ...fixed, SR: 0.5 }, p_fallback_days: fallback, p_reason: "ปรับตามจริง" }), "GANTT_NO_CHANGE", "the same values as in use");
    assert.equal(await code("app_gantt_settings_save", { p_fixed_days: { ...fixed, WH: "1" }, p_fallback_days: fallback, p_reason: "ปรับตามจริง" }), "GANTT_INVALID", "numbers only");
    assert.equal(await code("app_gantt_settings_save", { p_fixed_days: { ...fixed, XX: 1 }, p_fallback_days: fallback, p_reason: "ปรับตามจริง" }), "GANTT_INVALID");
    assert.equal(await code("app_gantt_settings_save", { p_fixed_days: fixed, p_fallback_days: { ...fallback, GR: 31 }, p_reason: "ปรับตามจริง" }), "GANTT_INVALID");
    const after = await rpc("app_gantt_settings_save", { p_fixed_days: fixed, p_fallback_days: { ...fallback, GR: 2.5 }, p_reason: "ปรับตามจริง" });
    assert.equal(after.error, null);
    assert.deepEqual([after.data.fixedDays.SR, after.data.fallbackDays.GR, after.data.history[0].reason], [1, 2.5, "ปรับตามจริง"]);
    // วันพักยาง
    assert.equal(await code("app_gantt_rest_days_save", { p_item_code: "NO-SUCH", p_rest_days: 2, p_reason: "ยางแข็ง" }), "GANTT_INVALID");
    const notRod = master.items.find((item) => item.kind !== "RB");
    assert.ok(notRod, "the demo master has an item that is not a rubber rod");
    assert.equal(await code("app_gantt_rest_days_save", { p_item_code: notRod.code, p_rest_days: 2, p_reason: "ยางแข็ง" }), "GANTT_INVALID", "rest days are for RB items only");
    assert.equal(await code("app_gantt_rest_days_save", { p_item_code: "NO-SUCH", p_rest_days: 2, p_reason: "x" }), "GANTT_REASON_REQUIRED", "the reason before the item lookup");
    assert.equal(await code("app_gantt_rest_days_save", { p_item_code: rb.itemCode, p_rest_days: 40, p_reason: "x" }), "GANTT_INVALID", "days before the reason");
    assert.equal(await code("app_gantt_rest_days_save", { p_item_code: rb.itemCode, p_rest_days: 31, p_reason: "ยางแข็ง" }), "GANTT_INVALID");
    assert.equal(await code("app_gantt_rest_days_save", { p_item_code: rb.itemCode, p_rest_days: 3, p_reason: "ยางแข็ง" }), "GANTT_NO_CHANGE");
    const cleared = await rpc("app_gantt_rest_days_save", { p_item_code: rb.itemCode, p_rest_days: null, p_reason: "กลับค่าเดิม" });
    assert.equal(Object.hasOwn(cleared.data.restDays, rb.itemCode), false, "null = back to the default");
    assert.deepEqual([cleared.data.history[0].oldValue, cleared.data.history[0].newValue], [3, null]);
    // สิทธิ์
    const rights = {};
    for (const persona of ["persona-qah", "persona-rbh", "persona-fm", "persona-afm", "persona-gm", "persona-grh", "persona-qa", "persona-sa"]) {
      await as(persona);
      rights[persona] = (await rpc("app_gantt_settings")).data.rights;
    }
    assert.deepEqual(rights, {
      "persona-qah": { settings: false, restDays: true }, "persona-rbh": { settings: false, restDays: true }, "persona-fm": { settings: true, restDays: true },
      "persona-afm": { settings: false, restDays: true }, "persona-gm": { settings: false, restDays: false }, "persona-grh": { settings: false, restDays: false },
      "persona-qa": { settings: false, restDays: false }, "persona-sa": { settings: false, restDays: false },
    });
    assert.equal(await code("app_gantt_rest_days_save", { p_item_code: rb.itemCode, p_rest_days: 5, p_reason: "ยางแข็ง" }), "BOM_FORBIDDEN", "SA cannot edit");
    assert.equal(await code("app_gantt_settings_save", { p_fixed_days: fixed, p_fallback_days: fallback, p_reason: "ปรับตามจริง" }), "BOM_FORBIDDEN");
    assert.deepEqual((await rpc("app_gantt_settings")).data.history, [], "SA alone sees no names or reasons");
    // ฝ่ายขายอ่านข้อมูลคาดการณ์ได้ (เฉพาะช่องตามสัญญา · เวลาเป็นมิลลิวินาที · เฉพาะใบที่ปล่อย / กำลังผลิต / ปิดแล้ว)
    const forecast = (await rpc("app_gantt_forecast_inputs")).data;
    assert.ok(forecast.orders.every((order) => ["released", "in_progress"].includes(order.status) || (order.status === "completed" && order.completedAt >= NOW - 60 * 86400000)),
      "released / in progress, or completed within the last 60 days");
    const done = master.orders.find((order) => order.status === "completed");
    assert.ok(done && forecast.orders.some((order) => order.id === done.id) && forecast.jobs.some((job) => job.orderId === done.id), "a recently completed order is in, with its jobs");
    assert.ok(forecast.orders.every((order) => typeof order.whDue === "number" && typeof order.orderedAt === "number"));
    assert.ok(forecast.jobs.every((job) => typeof job.createdAt === "number" && typeof job.linked === "boolean"));
    assert.ok(forecast.grConfig.every((row) => row.steps.every((step) => Object.keys(step).sort().join() === "active,code,kind,name,seq")));
    assert.deepEqual(Object.keys(forecast).sort(), ["grConfig", "grHandovers", "grPlans", "grRecords", "jobs", "orders"]);
    assert.deepEqual(Object.keys(forecast.jobs[0]).sort(), ["createdAt", "dept", "doneAt", "dueAt", "id", "itemCode", "linked", "orderId", "qtyDone", "qtyPlanned", "qtyReject", "reports", "status", "rbMinutes"].sort());
    assert.deepEqual(Object.keys(forecast.orders[0]).sort(), ["completedAt", "customer", "id", "orderedAt", "status", "whDue"]);
    assert.ok(forecast.jobs.some((job) => job.dept === "RB" && job.rbMinutes > 0), "RB minutes from the demo rates");
    // 61 วันหลังปิด: ใบนั้นและงาน / ผลรายวัน / การส่งงานของมันไม่อยู่ในข้อมูลคาดการณ์แล้ว
    clock = done.completedAt + 61 * 86400000;
    const later = (await rpc("app_gantt_forecast_inputs")).data;
    const doneJobs = new Set(master.jobs.filter((job) => job.orderId === done.id).map((job) => job.id));
    assert.ok(!later.orders.some((order) => order.id === done.id) && !later.jobs.some((job) => job.orderId === done.id), "an order completed over 60 days ago is left out with its jobs");
    assert.ok([...later.grPlans, ...later.grRecords, ...later.grHandovers].every((row) => !doneJobs.has(row.jobId)), "and with its plans, daily records and hand-overs");
    assert.ok(later.orders.length > 0 && later.orders.every((order) => order.status !== "completed"));
    clock = NOW;
    await as("persona-qah");
    assert.equal((await rpc("app_gantt_rest_days_save", { p_item_code: rb.itemCode, p_rest_days: 5, p_reason: "ยางแข็ง" })).data.restDays[rb.itemCode], 5);
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

test("SR rod slots (20270301010000): one lot in several slots follows the database rules and codes — receive, relocate, issue (new and old client), reverse, adjust, release / reopen, record slot, length unit", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_BOM_RULES", "MNP_BOM_ACTIONS", "MNP_BOM_SEED", "MNP_RUBBERFLOW_RULES"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    globalThis.MNP_BOM_RULES = require("../../modules/bom-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_BOM_ACTIONS = require("../../modules/bom-actions.js");
    globalThis.MNP_BOM_SEED = require("../../modules/bom-seed.js");
    const A = globalThis.MNP_BOM_ACTIONS;
    const RB = "RB-DM02-02-YE03-204-19-34";
    const day = Date.parse("2026-11-18T10:00:00+07:00");
    const data = globalThis.MNP_BOM_SEED.buildSeed(day);
    // เริ่มจากคลังที่ไม่มีสต็อก: เหลือเฉพาะล็อตรอรับของใบ DEMO-26006 (L2, L3)
    data.rodLots = data.rodLots.filter((row) => row.status === "pending");
    data.rodMoves = [];
    const lists = ["items", "compounds", "colors", "colorSets", "packages", "boms", "processes", "routings", "customers", "orders", "jobs", "stock", "stockMoves", "fgMoves", "rodLots", "rodMoves"];
    const map = new Map([["mnp-harness-bom-master", JSON.stringify({ version: 1, epoch: "slot-e1", versions: {}, tombstones: [], audit: [], ...Object.fromEntries(lists.map((list) => [list, data[list] ?? []])) })]]);
    const storage = { getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) };
    const { client } = createMockSupabase({ sandbox: true, now: () => day, storage });
    const call = async (name, args) => { const { data: out, error } = await client.rpc(name, args); if (error) throw Object.assign(new Error(error.message), { code: error.code }); return out; };
    const master = () => call("app_bom_master");
    const save = async (persona, action, changes) => {
      await call("app_sandbox_enter", { p_persona_id: persona });
      const { data: out, error } = await client.rpc("app_bom_save_master", { p_changes: changes, p_base_version: (await master()).version, p_action: action, p_audit: [] });
      return error ? { code: error.code } : { data: out };
    };
    const codeOf = async (promise) => (await promise).code ?? "ok";
    const uuid = (n) => `5c1d0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const lotsOf = (rows) => ({ rodLots: { upsert: rows } });
    const movesOf = (rows) => ({ rodMoves: { upsert: rows } });
    const opening = (n, lotNo, qty, extra) => lotsOf([{ id: uuid(n), lotNo, itemCode: RB, qty, note: "ยกยอดจากการนับ", ...extra }]);
    // ยอดต่อช่องของถัง (ล็อต, เจ้าของ) เป็นข้อความ 'A-10:30 A-2:20' เรียงตามช่อง
    const bk = (m, lotNo, owner = null) => {
      const id = m.rodLots.find((row) => row.lotNo === lotNo).id;
      const sums = new Map();
      for (const move of m.rodMoves) if (move.lotId === id && (move.ownerOrderId ?? null) === owner) sums.set(move.slot, Math.round(((sums.get(move.slot) ?? 0) + move.qty) * 1e9) / 1e9);
      return [...sums].filter(([, qty]) => qty !== 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([slot, qty]) => `${slot}:${qty}`).join(" ") || "-";
    };
    const idOf = async (lotNo) => (await master()).rodLots.find((row) => row.lotNo === lotNo).id;
    const planner = { now: day, user: { id: "p", role: "planner", dept: "PK", name: "สมศรี วางแผน" }, remote: true, idSuffix: () => "abc123" };

    // รับนอกใบสั่งแบ่งหลายช่อง: ปฏิเสธ
    const slots3 = [{ slot: " a-10 ", qty: 30 }, { slot: "a-2", qty: 20 }, { slot: "B-1", qty: 10 }];
    assert.equal(await codeOf(save("persona-gr", "receiveRodsOpening", opening(1, "OP-1", 60, { slots: slots3 }))), "BOM_FORBIDDEN");
    for (const [qty, extra, why] of [[59, { slots: slots3 }, "sum too small"], [61, { slots: slots3 }, "sum too large"],
      [50, { slots: [{ slot: "a-2", qty: 20 }, { slot: " A-2 ", qty: 30 }] }, "a slot twice"], [10, { slots: [{ slot: " ", qty: 10 }] }, "blank slot"],
      [10, { slots: [{ slot: "B".repeat(41), qty: 10 }] }, "slot too long"], [10, { slots: [{ slot: "A-1", qty: 0 }, { slot: "A-2", qty: 10 }] }, "zero qty"],
      [10, { slots: [{ slot: "A-1", qty: "10" }] }, "text qty"], [10, { slots: [] }, "no slot"], [10, { slots: "A-1" }, "not a list"],
      [21, { slots: Array.from({ length: 21 }, (_, index) => ({ slot: `S-${index}`, qty: 1 })) }, "21 slots"]]) {
      assert.equal(await codeOf(save("persona-sr", "receiveRodsOpening", opening(1, "OP-1", qty, extra))), "BOM_ROD_SLOT_INVALID", why);
    }
    assert.equal((await master()).rodMoves.length, 0);
    assert.ok((await save("persona-sr", "receiveRodsOpening", opening(1, "OP-1", 60, { slots: slots3 }))).data);
    let m = await master();
    assert.equal(bk(m, "OP-1"), "A-10:30 A-2:20 B-1:10");
    assert.equal(m.rodLots.find((row) => row.lotNo === "OP-1").location, "A-10");
    assert.equal((await call("app_bom_audit", {}))[0].detail, "rodLots +1, rodMoves +3");
    assert.ok((await save("persona-sr", "receiveRodsOpening", opening(2, "OP-2", 5, { location: " c-1 " }))).data, "the old shape works");
    assert.ok((await save("persona-sr", "receiveRodsOpening", opening(3, "OP-3", 12, { location: "X-1", slots: [{ slot: "x-1", qty: 7 }, { slot: "x-2", qty: 5 }] }))).data);
    m = await master();
    assert.deepEqual([bk(m, "OP-2"), m.rodLots.find((row) => row.lotNo === "OP-2").location, bk(m, "OP-3")], ["C-1:5", "C-1", "X-1:7 X-2:5"]);
    assert.ok((await save("persona-sr", "receiveRodsOpening", opening(4, "OP-4", 20, { slots: [{ slot: "A-10", qty: 8 }, { slot: "A-2", qty: 12 }] }))).data);

    // receiveRods: ล็อตของใบ DEMO-26006 แบ่งสองช่อง (ส่วนที่งานต้องการเป็นของใบ) · ล็อตที่กักช่องเดียว
    const pending = (await master()).rodLots.filter((row) => row.status === "pending").sort((a, b) => (a.id < b.id ? -1 : 1));
    assert.equal(pending.length, 2);
    const PASS = { thickness: 7.5, width: 34.1, weightPerM: 1205 };
    const qc = (result, note = "") => ({ values: result === "fail" ? { ...PASS, thickness: 7.95 } : PASS, result, note });
    const rcv = (lot, qty, result, extra) => lotsOf([{ id: lot.id, qtyReceived: qty, qc: qc(result, result === "fail" ? "หนาเกิน" : ""), ...extra }]);
    const [lotA, lotB] = pending.sort((a, b) => b.qtySent - a.qtySent);
    assert.equal(await codeOf(save("persona-gr", "receiveRods", rcv(lotA, lotA.qtySent, "pass", { slots: [{ slot: "A-2", qty: lotA.qtySent }] }))), "BOM_FORBIDDEN");
    assert.equal(await codeOf(save("persona-sr", "receiveRods", rcv(lotA, lotA.qtySent, "pass", { slots: [{ slot: "A-2", qty: 1 }, { slot: "D-1", qty: 1 }] }))), "BOM_ROD_SLOT_INVALID", "sum mismatch");
    assert.equal(await codeOf(save("persona-sr", "receiveRods", rcv(lotA, 4, "pass", { slots: [{ slot: "A-2", qty: 2 }, { slot: "a-2", qty: 2 }] }))), "BOM_ROD_SLOT_INVALID", "duplicate slot");
    assert.equal(await codeOf(save("persona-sr", "receiveRods", rcv(lotA, 4, "pass", {}))), "BOM_INVALID_ROD", "without slots a location is required");
    assert.equal(await codeOf(save("persona-sr", "receiveRods", rcv(lotB, 4, "fail", { slots: [{ slot: "Q-1", qty: 3 }, { slot: "Q-2", qty: 1 }] }))), "BOM_ROD_SLOT_INVALID", "a held lot has one slot");
    assert.ok((await save("persona-sr", "receiveRods", rcv(lotA, 12, "pass", { slots: [{ slot: "a-2", qty: 8 }, { slot: "D-1", qty: 4 }] }))).data);
    m = await master();
    const lotAno = m.rodLots.find((row) => row.id === lotA.id).lotNo;
    assert.deepEqual([m.rodLots.find((row) => row.id === lotA.id).location, bk(m, lotAno, lotA.orderId), bk(m, lotAno)], ["A-2", "A-2:8 D-1:4", "-"], "the order needs all 12");
    assert.ok((await save("persona-sr", "receiveRods", rcv(lotB, 4, "fail", { slots: [{ slot: " q-1 ", qty: 4 }] }))).data);
    m = await master();
    const lotBno = m.rodLots.find((row) => row.id === lotB.id).lotNo;
    assert.deepEqual([m.rodLots.find((row) => row.id === lotB.id).status, m.rodLots.find((row) => row.id === lotB.id).location, m.rodMoves.filter((move) => move.lotId === lotB.id).length], ["held", "Q-1", 0]);
    assert.ok((await save("persona-sr", "setRodLocation", lotsOf([{ id: lotB.id, from: "Q-1", to: "p-2", moveId: randomUUID() }]))).data, "a held lot only changes where it waits");
    m = await master();
    assert.deepEqual([m.rodLots.find((row) => row.id === lotB.id).location, m.rodMoves.filter((move) => move.lotId === lotB.id).length], ["P-2", 0]);
    assert.ok((await save("persona-qah", "decideRods", lotsOf([{ id: lotB.id, decision: "accept", decisionNote: "ใช้ตามสภาพ" }]))).data);
    m = await master();
    assert.equal(bk(m, lotBno, lotB.orderId) + "/" + bk(m, lotBno), "P-2:4/-", "accepting uses the slot the lot waits in");

    // setRodLocation
    const move = (lotNo, extra) => idOf(lotNo).then((id) => lotsOf([{ id, ...(extra.to !== undefined ? { moveId: randomUUID() } : {}), ...extra }]));
    for (const persona of ["persona-gr", "persona-qa"]) assert.equal(await codeOf(move("OP-1", { from: "A-2", to: "E-5", qty: 5 }).then((rows) => save(persona, "setRodLocation", rows))), "BOM_FORBIDDEN", persona);
    const sr = (action, rowsPromise) => rowsPromise.then((rows) => save("persona-sr", action, rows));
    for (const [extra, code, why] of [[{ from: "A-2", to: "E-5", qty: 21 }, "BOM_ROD_SLOT_SHORT", "more than the slot holds"], [{ from: "Z-9", to: "E-5" }, "BOM_ROD_SLOT_SHORT", "empty slot"],
      [{ from: "A-2", to: "E-5", qty: 0 }, "BOM_ROD_SLOT_INVALID", "zero"], [{ from: "A-2", to: " a-2 " }, "BOM_ROD_SLOT_INVALID", "same slot"], [{ to: "E-5", qty: 5 }, "BOM_ROD_SLOT_INVALID", "no from"],
      [{ from: "A-2", to: " " }, "BOM_ROD_SLOT_INVALID", "blank to"], [{ from: "A-2", to: "E".repeat(41) }, "BOM_ROD_SLOT_INVALID", "to too long"], [{ from: "A-2", to: "E-5", note: "x".repeat(301) }, "BOM_INVALID_ROD", "long note"]]) {
      assert.equal(await codeOf(sr("setRodLocation", move("OP-1", extra))), code, why);
    }
    const before = (await master()).rodMoves.length;
    const out = await sr("setRodLocation", move("OP-1", { from: "a-2", to: "e-5", qty: 5, note: "จัดชั้น" }));
    assert.ok(out.data);
    m = await master();
    assert.deepEqual([bk(m, "OP-1"), m.rodMoves.length - before, m.rodLots.find((row) => row.lotNo === "OP-1").location], ["A-10:30 A-2:15 B-1:10 E-5:5", 2, "A-10"]);
    assert.deepEqual(out.data.changes.rodMoves.upsert.map((row) => [row.kind, row.slot, row.qty, row.note]).sort((a, b) => a[2] - b[2]), [["relocate", "A-2", -5, "จัดชั้น"], ["relocate", "E-5", 5, "จัดชั้น"]]);
    // ส่งซ้ำหลังคำตอบหาย: moveId เดิม = id ของแถว -n แถวแรก → BOM_INVALID_ROD ไม่ย้ายซ้ำ · ไม่มี moveId / ไม่ใช่ uuid = BOM_INVALID_ROD
    const firstId = out.data.changes.rodMoves.upsert.find((row) => row.qty < 0).id;
    assert.equal(await codeOf(sr("setRodLocation", move("OP-1", { from: "a-2", to: "e-5", qty: 5, moveId: firstId }))), "BOM_INVALID_ROD", "the same move sent again");
    assert.equal(await codeOf(sr("setRodLocation", idOf("OP-1").then((id) => lotsOf([{ id, from: "A-2", to: "E-5", qty: 1 }])))), "BOM_INVALID_ROD", "a move needs its moveId");
    assert.equal(await codeOf(sr("setRodLocation", move("OP-1", { from: "A-2", to: "E-5", qty: 1, moveId: "nope" }))), "BOM_INVALID_ROD", "a moveId is a uuid");
    m = await master();
    assert.deepEqual([bk(m, "OP-1"), m.rodMoves.length - before], ["A-10:30 A-2:15 B-1:10 E-5:5", 2], "the replay moved nothing more");
    assert.ok((await sr("setRodLocation", move("OP-1", { from: "A-10", to: "A-2" }))).data);
    m = await master();
    assert.deepEqual([bk(m, "OP-1"), m.rodLots.find((row) => row.lotNo === "OP-1").location], ["A-2:45 B-1:10 E-5:5", "A-2"], "the first slot follows when it empties");
    assert.ok((await sr("setRodLocation", move(lotAno, { from: "A-2", to: "F-1", qty: 4 }))).data);
    assert.equal(bk(await master(), lotAno, lotA.orderId), "A-2:4 D-1:4 F-1:4", "a bucket of an order moves inside its own bucket");
    assert.equal(await codeOf(sr("setRodLocation", move(lotAno, { from: "A-2", to: "F-1", qty: 5 }))), "BOM_ROD_SLOT_SHORT");
    const n0 = (await master()).rodMoves.length;
    assert.ok((await sr("setRodLocation", move("OP-3", { location: " x-3 " }))).data, "old shape moves everything");
    m = await master();
    assert.deepEqual([bk(m, "OP-3"), m.rodLots.find((row) => row.lotNo === "OP-3").location, m.rodMoves.length - n0], ["X-3:12", "X-3", 4]);
    assert.ok((await sr("setRodLocation", move("OP-3", { location: "X-3" }))).data);
    assert.equal((await master()).rodMoves.length - n0, 4, "nothing to move");

    // issueRods (ไปให้ DEMO-26001 ที่ปล่อยผลิตแล้ว)
    const issue = (n, lotNo, qty, extra = {}) => idOf(lotNo).then((id) => movesOf([{ id: uuid(n), kind: "issue", lotId: id, ownerOrderId: null, forOrderId: "DEMO-26001", itemCode: RB, qty, ...extra }]));
    assert.equal(await codeOf(issue(701, "OP-1", -4, { slot: "B-1" }).then((rows) => save("persona-gr", "issueRods", rows))), "BOM_FORBIDDEN");
    for (const [extra, qty, code, why] of [[{ slot: "E-5" }, -6, "BOM_ROD_SLOT_SHORT", "overdraw a slot"], [{ slot: "Z-9" }, -1, "BOM_ROD_SLOT_SHORT", "unknown slot"],
      [{ slot: 7 }, -1, "BOM_ROD_SLOT_INVALID", "slot not text"], [{ slot: "B".repeat(41) }, -1, "BOM_ROD_SLOT_INVALID", "slot too long"]]) {
      assert.equal(await codeOf(sr("issueRods", issue(701, "OP-1", qty, extra))), code, why);
    }
    assert.ok((await sr("issueRods", issue(701, "OP-1", -4, { slot: "b-1" }))).data);
    assert.ok((await sr("issueRods", issue(702, "OP-1", -12, { slot: "A-2" }))).data);
    m = await master();
    assert.equal(bk(m, "OP-1"), "A-2:33 B-1:6 E-5:5");
    assert.equal(m.rodMoves.find((row) => row.id === uuid(701)).slot, "B-1");
    // client เก่า: ไม่ระบุช่อง แบ่งตามเลขช่อง (A-2 ก่อน A-10)
    const n1 = m.rodMoves.length;
    const old = await sr("issueRods", issue(703, "OP-4", -15));
    assert.ok(old.data);
    m = await master();
    assert.deepEqual([bk(m, "OP-4"), m.rodMoves.length - n1, m.rodMoves.find((row) => row.id === uuid(703)).slot], ["A-10:5", 2, "A-2"]);
    assert.equal(await codeOf(sr("issueRods", issue(705, "OP-4", -6))), "BOM_ROD_EXCEEDS");
    assert.ok((await sr("issueRods", issue(704, "OP-2", -2))).data);
    assert.equal(bk(await master(), "OP-2"), "C-1:3");
    // reverse
    const reverse = (n, reverses) => movesOf([{ id: uuid(n), kind: "unissue", reversesId: uuid(reverses), note: "จ่ายผิดใบ" }]);
    assert.ok((await save("persona-sr", "reverseRodIssue", reverse(711, 701))).data);
    m = await master();
    assert.deepEqual([bk(m, "OP-1"), m.rodMoves.find((row) => row.id === uuid(711)).slot], ["A-2:33 B-1:10 E-5:5", "B-1"]);
    assert.ok((await save("persona-sr", "reverseRodIssue", reverse(712, 703))).data);
    assert.equal(bk(await master(), "OP-4"), "A-10:5 A-2:12");
    assert.ok((await sr("issueRods", issue(706, "OP-4", -12, { slot: "A-2" }))).data);

    // adjustRods
    const adjust = (n, lotNo, qty, extra = {}) => idOf(lotNo).then((id) => movesOf([{ id: uuid(n), kind: "adjust", lotId: id, qty, note: "นับจริงไม่ตรง", ...extra }]));
    assert.equal(await codeOf(adjust(801, "OP-1", -1, { slot: "B-1" }).then((rows) => save("persona-gr", "adjustRods", rows))), "BOM_FORBIDDEN");
    for (const [qty, extra, code, why] of [[-1, {}, "BOM_ROD_SLOT_REQUIRED", "three slots"], [-100, {}, "BOM_ROD_EXCEEDS", "bucket first"], [-11, { slot: "b-1" }, "BOM_ROD_SLOT_SHORT", "slot short"], [-1, { slot: ["B-1"] }, "BOM_ROD_SLOT_INVALID", "slot not text"]]) {
      assert.equal(await codeOf(sr("adjustRods", adjust(801, "OP-1", qty, extra))), code, why);
    }
    assert.ok((await sr("adjustRods", adjust(801, "OP-1", -3, { slot: "b-1" }))).data);
    assert.ok((await sr("adjustRods", adjust(802, "OP-1", 2, { slot: "g-7" }))).data);
    assert.equal(bk(await master(), "OP-1"), "A-2:33 B-1:7 E-5:5 G-7:2");
    assert.ok((await sr("adjustRods", adjust(803, "OP-2", -1))).data);
    assert.equal(bk(await master(), "OP-2"), "C-1:2");
    assert.equal(await codeOf(sr("adjustRods", adjust(804, "OP-2", -9))), "BOM_ROD_EXCEEDS");
    assert.ok((await sr("adjustRods", adjust(805, "OP-4", 1))).data);
    assert.equal(bk(await master(), "OP-4"), "A-10:6", "free stock in one slot only (A-2 is empty)");
    assert.ok((await sr("adjustRods", adjust(806, lotAno, 1))).data, "a lot with no free stock uses its first slot");
    assert.equal(bk(await master(), lotAno), "A-2:1");

    // ปล่อยผลิต DEMO-26002 หยิบ 40 (ล็อต FN 1 เส้นก่อน แล้ว OP-1: A-2 33 แล้ว B-1 6) · ย้ายช่องของใบหลังหยิบ แล้วเปิดกลับต้องคืนครบตามช่อง
    await call("app_sandbox_enter", { p_persona_id: "persona-pp" });
    {
      const d = JSON.parse(JSON.stringify({ ...(await master()), counters: {}, audit: [], users: [] }));
      d.orders.find((row) => row.id === "DEMO-26002").stockCounts = { [RB]: 40 };
      A.releaseOrder(d, { orderId: "DEMO-26002" }, planner);
      const released = await save("persona-pp", "releaseOrder", { orders: { upsert: d.orders.filter((row) => row.id === "DEMO-26002") }, jobs: { upsert: d.jobs.filter((row) => row.orderId === "DEMO-26002") } });
      assert.ok(released.data, released.code);
    }
    m = await master();
    assert.deepEqual([bk(m, "OP-1", "DEMO-26002"), bk(m, "OP-1")], ["A-2:33 B-1:6", "B-1:1 E-5:5 G-7:2"], "40 rods: the FN lot first (1 rod, same receive time), then OP-1 slots in natural order (A-2, then B-1) · the pairs keep their slot");
    assert.ok((await sr("setRodLocation", move("OP-1", { from: "A-2", to: "H-1", qty: 10 }))).data);
    assert.equal(bk(await master(), "OP-1", "DEMO-26002"), "A-2:23 B-1:6 H-1:10");
    const order = (await master()).orders.find((row) => row.id === "DEMO-26002");
    const nBefore = (await master()).rodMoves.length;
    assert.ok((await save("persona-pp", "updateOrderItem", { orders: { upsert: [{ ...order, status: "draft", revision: Number(order.revision) + 1, explodedAt: null }] } })).data);
    m = await master();
    assert.deepEqual([bk(m, "OP-1", "DEMO-26002"), bk(m, "OP-1"), m.rodMoves.length - nBefore], ["-", "A-2:23 B-1:7 E-5:5 G-7:2 H-1:10", 8], "the rods return to the free bucket in the slots they sit in now");

    // ชุดเรคอร์ด: ทุกแถวมี slot ตัวพิมพ์ใหญ่
    assert.ok(m.rodMoves.length > 0 && m.rodMoves.every((row) => typeof row.slot === "string" && row.slot === row.slot.trim().toUpperCase()));
    assert.ok(m.rodMoves.some((row) => row.kind === "relocate"));

    // หน่วยความยาว
    const item = (code, rubber) => ({ items: { upsert: [{ code, kind: "RB", name: code, ownerDept: "RB", uom: "pcs", active: true, rubber }] } });
    for (const unit of ["inch", "CM", "", 5]) assert.equal(await codeOf(save("persona-pp", "importFlat", item("RB-U1", { lengthMm: 10, lengthUnit: unit }))), "BOM_INVALID_RUBBER", `unit ${JSON.stringify(unit)}`);
    for (const unit of ["mm", "cm", "m", null]) assert.ok((await save("persona-pp", "importFlat", item(`RB-U-${unit}`, { lengthMm: 10, lengthUnit: unit }))).data, `unit ${unit}`);
    assert.equal((await master()).items.find((row) => row.code === "RB-U-cm").rubber.lengthUnit, "cm");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

// ผสมยางทีละชุด: ?rfmix=1 (คู่กับ ?sandbox=1 และ &as=persona-rbh / persona-rb) ใส่ใบเบิกตัวอย่างครบทุกกรณีครั้งเดียว
test("?rfmix=1 seeds a part-mixed requisition, a two-part recipe one, a cancelled WO and a completed one with unmixed shares, and an old whole lot", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    const R = require("../../modules/rubberflow-rules.js");
    globalThis.MNP_RUBBERFLOW_RULES = R;
    globalThis.MNP_RUBBERFLOW_ACTIONS = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    const warnings = [];
    const { client: sb } = createMockSupabase({ sandbox: true, rfMix: true, as: "persona-rbh", now: () => NOW, warn: (message) => warnings.push(message) });
    const master = (await sb.rpc("app_rf_master", {})).data;
    assert.deepEqual(warnings.filter((message) => String(message).includes("rfmix")), []);
    const mine = master.orders.filter((order) => order.customerPo.startsWith("DEMO-MIX"));
    const of = (po) => {
      const order = mine.find((row) => row.customerPo === po);
      const requisition = master.requisitions.find((row) => row.orderId === order.id);
      return { order, requisition, lots: R.mixingLotsOf(requisition, master.lots) };
    };
    const part = of("DEMO-MIX-3");
    assert.deepEqual([part.requisition.batches, part.requisition.status, part.lots.map((lot) => lot.params.batchNo), R.waitingBatches(part.requisition, master.lots)], [3, "issued", [1], [2, 3]]);
    assert.deepEqual(master.recipes.find((row) => row.id === part.requisition.recipeId).stages.map((row) => row.stage), [0, 1, 2, 3], "all four parts");
    const two = of("DEMO-MIX-12");
    assert.deepEqual([two.requisition.status, two.lots.length, master.recipes.find((row) => row.id === two.requisition.recipeId && row.revision === two.requisition.recipeRevision).stages.map((row) => row.stage)], ["issued", 0, [1, 2]]);
    const stopped = of("DEMO-MIX-CANCEL");
    assert.deepEqual([stopped.order.status, stopped.requisition.status, stopped.lots.length, R.requisitionReturnState(master, stopped.requisition)], ["cancelled", "issued", 1, "pending"]);
    const line = stopped.requisition.lines[0];
    assert.ok(R.returnableKgOf(stopped.requisition, line, master.lots) < line.actualKg);
    const old = of("DEMO-MIX-OLD");
    assert.deepEqual([old.requisition.status, old.lots.length, R.isBatchLot(old.lots[0]), old.lots[0].params.batches], ["consumed", 1, false, 2]);
    const closed = of("DEMO-MIX-CLOSED");
    assert.deepEqual([closed.order.status, closed.requisition.store, closed.requisition.status, closed.requisition.batches, closed.lots.map((lot) => lot.params.batchNo), R.requisitionReturnState(master, closed.requisition)], ["completed", "RB", "issued", 3, [1], "pending"]);
    assert.equal((await sb.rpc("app_rf_master", {})).data.version, master.version, "seeded once");
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
});

// ใบมาตรฐานและใบเบิกเกิน: ชุดสาธิต ?rfcure=1 / ?rffloor=N / ?rfstd=N (คู่กับ ?sandbox=1 และ &as=persona-rbh / persona-rb / persona-qah) ค่าและรหัสทั้งหมดสมมติ
async function withRubberflow(run) {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const keys = ["MNP_RUBBERFLOW_RULES", "MNP_RUBBERFLOW_ACTIONS", "MNP_RUBBERFLOW_SEED"];
  const saved = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  try {
    const R = require("../../modules/rubberflow-rules.js");
    const A = require("../../modules/rubberflow-actions.js");
    globalThis.MNP_RUBBERFLOW_RULES = R;
    globalThis.MNP_RUBBERFLOW_ACTIONS = A;
    globalThis.MNP_RUBBERFLOW_SEED = require("../../modules/rubberflow-seed.js");
    await run({ R, A, seed: globalThis.MNP_RUBBERFLOW_SEED, storeApi: require("../../modules/rubberflow-store.js") });
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }
  }
}
const rfStorage = () => {
  const map = new Map();
  return { getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) };
};
// ชุดสาธิตของ mock พร้อมตัวช่วย: master() และ save(persona, ชื่อ action, payload) ผ่าน store ของหน้าจริง (คืนผลของฐานข้อมูลจำลอง)
// options.now = นาฬิกาของฐานข้อมูลและหน้า · tamper(lot) = แก้ล็อตที่หน้ากำลังส่ง (จำลองหน้าเว็บรุ่นก่อน / คำสั่งที่แต่งเอง)
function rfScenario({ storeApi, A, seed }, { tamper = null, ...options }) {
  const storage = options.storage ?? rfStorage();
  const warnings = [];
  const { client } = createMockSupabase({ sandbox: true, as: "persona-rbh", now: () => NOW, warn: (message) => warnings.push(String(message)), ...options, storage });
  const call = async (name, args) => {
    const reply = await client.rpc(name, args);
    if (reply.error) throw new Error(reply.error.message);
    return reply.data;
  };
  const master = () => call("app_rf_master");
  const clock = options.now ?? (() => NOW);
  const run = async (persona, name, payload, edit = tamper) => {
    await call("app_sandbox_enter", { p_persona_id: persona });
    const row = (await call("app_sandbox_status")).personas.find((item) => item.id === persona);
    const store = storeApi.createStore({
      storage: rfStorage(), seed: () => seed.buildSeed(NOW), actions: A, now: clock, persona: () => storeApi.personaUser(row),
      remote: {
        load: master,
        save: (changes, baseVersion, action, audit, epoch) => call("app_rf_save", { p_changes: edit ? tampered(changes, edit) : changes, p_base_version: baseVersion, p_action: action, p_audit: audit ?? [], p_epoch: epoch ?? null }),
        since: (version) => call("app_rf_master_since", { p_version: version }),
        audit: (limit) => call("app_rf_audit", { p_limit: limit }),
        purge: () => call("app_sandbox_purge_rf"),
      },
    });
    await store.ensureLoaded();
    const out = store.run(name, payload);
    if (!out.ok) return out;
    const saved = await out.saving;
    return saved.ok ? out : saved;
  };
  return { client, storage, warnings, master, run };
}
function tampered(changes, edit) {
  const out = structuredClone(changes);
  for (const lot of out.lots?.upsert ?? []) edit(lot);
  return out;
}
const scenarioWarnings = (warnings) => warnings.filter((message) => /\?rf(cure|floor|flow|std)/.test(message));
const invented = (master) => {
  for (const sheet of master.standards) {
    assert.match(sheet.itemCode, /^RB-DM0[1-9]-0[1-5]-\d/, sheet.itemCode);
    assert.ok(["BK01", "RD02", "GN03", "WH01", "OR01", "YE03"].includes(sheet.color), sheet.color);
    assert.match(sheet.customer, /^(ลูกค้า(ตัวอย่าง|สาธิต).*)?$/, sheet.customer);
  }
};

test("?rfcure=1 seeds four items of one recipe by their standard sheets, two old lots, a held Oven lot and an extra requisition, and the queue can be worked", async () => {
  await withRubberflow(async (rf) => {
    const { R } = rf;
    const s = rfScenario(rf, { rfCure: true });
    let master = await s.master();
    assert.deepEqual(scenarioWarnings(s.warnings), []);
    const mine = () => master.orders.filter((order) => order.customerPo.startsWith("DEMO-CURE"));
    const order = (po) => mine().find((row) => row.customerPo === `DEMO-CURE-${po}`);
    assert.deepEqual(mine().map((row) => row.itemCode).sort(), ["RB-DM05-04-BK01-2000-3-25", "RB-DM06-02-RD02-500-12-20", "RB-DM07-01-GN03-300-0-10", "RB-DM08-05-1000-3-22"]);
    assert.equal(new Set(mine().map((row) => row.recipeId)).size, 1, "one recipe");
    assert.deepEqual(["BOTH", "OVEN", "NOSPEC", "PICK"].map((po) => R.cureRouteFor(master, order(po))?.id ?? null), ["oven_hcm", "oven", null, null]);
    assert.deepEqual(["BOTH", "OVEN", "NOSPEC", "PICK"].map((po) => R.standardFor(master, order(po)).needColor), [false, false, false, true]);
    assert.ok(master.standards.filter((sheet) => sheet.id.startsWith("STD-CURE-")).every((sheet) => sheet.status === "approved" && !sheet.unknownCode && R.standardGaps(sheet).length === 0));
    invented(master);
    const waiting = (po) => master.transfers.find((row) => row.orderId === order(po).id && row.to === "curing" && row.status === "received" && row.remaining > 0);
    for (const po of ["BOTH", "OVEN", "NOSPEC", "PICK"]) assert.ok(waiting(po), po);
    const cured = () => master.lots.filter((lot) => lot.stage === "curing" && mine().some((row) => row.id === lot.orderId));
    const noMethod = cured().find((lot) => !lot.params.method);
    const oldHcm = cured().find((lot) => lot.params.method === "hcm");
    assert.deepEqual([noMethod, oldHcm].map((lot) => [lot && "std" in lot.params, lot?.qc]), [[false, "pass"], [false, "hold"]]);
    const held = cured().find((lot) => lot.params.method === "oven");
    assert.deepEqual([held.qc, held.holdReasons, held.params.std.id], ["hold", ["เวลาอบ 36 นาที นอกสเปก 30±2"], "STD-CURE-02"]);
    const extra = master.requisitions.find((row) => row.extra);
    const wo = mine().find((row) => row.id === extra.orderId);
    assert.ok(extra.extra.reason.length >= 3);
    assert.equal(R.remainingBatches(wo, R.recipeOf(master.recipes, wo.recipeId, wo.recipeRevision), master.requisitions), 0, "fully drawn: staff have nothing left to draw");
    // โหลดซ้ำไม่สร้างซ้ำ
    assert.equal((await s.master()).orders.length, master.orders.length);

    // รหัสหลายสี: ต้องเลือกสีก่อน แล้วสีที่เลือกถูกจำกับใบสั่งผลิต
    const pick = { transferId: waiting("PICK").id, useQty: 10, moldId: "CL-UHF-01", shift: "D", method: "oven", temp: 150, time: 45, goodQty: 10 };
    assert.equal((await s.run("persona-rb", "recordCuring", pick)).error.message, R.STD_COLOR_TEXT);
    assert.equal((await s.run("persona-rb", "recordCuring", { ...pick, stdId: "STD-CURE-04" })).ok, true);
    // Oven ต่อด้วย HCM จากใบ
    const both = await s.run("persona-rb", "recordCuring", { transferId: waiting("BOTH").id, useQty: 10, moldId: "CL-UHF-01", shift: "D", temp: 160, time: 240 });
    assert.equal(both.ok, true, both.error?.message);
    const hcm = await s.run("persona-rb", "recordCuring", { openLot: both.result, moldId: "CL-UHF-01", shift: "D", cabinets: [{ temp: 88, speed: 4.2 }, { temp: 88, speed: 4.4 }, { temp: 140, speed: 4.6 }, { temp: 146, speed: 4.7 }], goodQty: 10 });
    assert.equal(hcm.ok, true, hcm.error?.message);
    // ล็อตเก่าแก้ตามกฎเดิม
    for (const [lot, params] of [[noMethod, { temp: 190 }], [oldHcm, { temp: 200 }]]) {
      const fixed = await s.run("persona-rbh", "correctLot", { lotId: lot.id, reason: "อ่านค่าผิด", params });
      assert.equal(fixed.ok, true, fixed.error?.message);
    }
    master = await s.master();
    assert.equal(order("PICK").stdColor, "WH01");
    assert.deepEqual(master.lots.find((lot) => lot.id === both.result).params.steps.map((step) => [step.method, step.std.id]), [["oven", "STD-CURE-01"], ["hcm", "STD-CURE-01"]]);
    assert.equal(master.lots.find((lot) => lot.id === both.result).qc, "pass");
    const after = [noMethod, oldHcm].map((lot) => master.lots.find((row) => row.id === lot.id));
    assert.deepEqual(after.map((lot) => [lot.qc, "std" in lot.params]), [["hold", false], ["pass", false]]);
    assert.deepEqual(scenarioWarnings(s.warnings), []);
  });
});

test("?rfflow=1 can be worked from the requisition to the hand-over by the sheet, the server repeats every rule, and a page from before the new keys must be reloaded", async () => {
  await withRubberflow(async (rf) => {
    const { R } = rf;
    let clock = NOW;
    const s = rfScenario(rf, { rfFlow: true, now: () => clock });
    let master = await s.master();
    assert.deepEqual(scenarioWarnings(s.warnings), []);
    invented(master);
    const order = (po) => master.orders.find((row) => row.customerPo === `DEMO-FLOW-${po}`);
    const requisition = (po) => master.requisitions.find((row) => row.orderId === order(po).id && row.status === "issued");
    const refused = async (name, payload, edit, code) => {
      const out = await s.run("persona-rb", name, payload, edit);
      assert.equal(out.ok, false, name);
      if (code) assert.match(out.error.message, code);
    };
    const done = async (name, payload, edit) => {
      const out = await s.run("persona-rb", name, payload, edit);
      assert.equal(out.ok, true, `${name}: ${out.error?.message}`);
      master = await s.master();
      return master.lots.find((lot) => lot.id === out.result) ?? out.result;
    };
    const step1 = { stage: 1, mixerTemp: 78, dumpTemp: 112, mixMin: 4 };
    const step2 = { stage: 2, mixerTemp: 92, mixMin: 5, color: "BK01" };
    const MIXED = { outputKg: 74, scrapKg: 0.4, scrapReason: "เศษ" };
    const step3 = { added: true, method: "2 ลูกกลิ้ง", temp: 55, min: 6 };
    const size = { rpm: 510, thickness: 2, width: 20 };

    // มีใบ: ขั้น 1 → ตาก 8 ชม. → ขั้น 2 (สี ไม่เกินที่กำหนด) → ตาก 6 ชม. → ฉีดพร้อมขั้นที่ 3 → Oven → HCM → ตกแต่ง
    const sheet = { reqId: requisition("SHEET").id, batchNo: 8, machine: "เครื่องตียาง Auto", shift: "D" };
    await refused("recordMixing", { ...sheet, stages: [step1] }, (lot) => { lot.params.std = null; });
    const lot = await done("recordMixing", { ...sheet, stages: [step1] });
    assert.deepEqual([lot.params.std.id, lot.params.std.spec.color, lot.params.std.spec.step3, lot.readyAt - clock], ["STD-FLOW-01", "BK01", true, 8 * R.HOUR]);
    const next = { ...sheet, lotId: lot.id, stages: [step2], ...MIXED };
    await refused("recordMixing", next, null, /ตาก/);
    clock += 8 * R.HOUR;
    await refused("recordMixing", { ...next, stages: [{ ...step2, color: "" }] }, null, /ยืนยันว่าใส่สี BK01/);
    await refused("recordMixing", next, (row) => { delete row.params.stages[1].color; });
    const mixed = await done("recordMixing", next);
    assert.deepEqual([mixed.qc, mixed.params.stages[1].color, "dumpTemp" in mixed.params.stages[1], mixed.readyAt - clock], ["pass", "BK01", false, 6 * R.HOUR], "92 is the limit itself");
    clock += 6 * R.HOUR;
    const shot = { sourceLot: mixed.id, useKg: 40, goodQty: 200, scrapQty: 2, shift: "D", step3, ...size };
    await refused("recordExtrusion", { ...shot, step3: null }, null, /เคมีขั้นที่ 3/);
    await refused("recordExtrusion", shot, (row) => { row.params.step3 = null; });
    await refused("recordExtrusion", shot, (row) => { delete row.params.step3.temp; });
    const extruded = await done("recordExtrusion", shot);
    assert.deepEqual([extruded.machine, extruded.dieId, extruded.params.step3, extruded.qc], ["เครื่องฉีด", undefined, step3, "pass"]);
    // หน้าเว็บรุ่นก่อนไม่ส่งคีย์ step3: ไม่รับ และบอกให้โหลดหน้าใหม่ · หัวดายที่ส่งมาพร้อมคีย์ครบยังรับและนับรอบ
    const usage = master.molds.find((row) => row.id === "DIE-DS-01").usageSinceClean;
    const RELOAD = /กรุณาโหลดหน้าใหม่แล้วบันทึกอีกครั้ง/;
    await refused("recordExtrusion", { ...shot, useKg: 30, goodQty: 150, dieId: "DIE-DS-01" }, (row) => { delete row.params.step3; }, RELOAD);
    const died = await done("recordExtrusion", { ...shot, useKg: 30, goodQty: 150, dieId: "DIE-DS-01" });
    assert.deepEqual([died.dieId, died.params.step3, master.molds.find((row) => row.id === "DIE-DS-01").usageSinceClean], ["DIE-DS-01", step3, usage + 150]);
    await refused("recordExtrusion", { ...shot, useKg: 1, goodQty: 1 }, (row) => { row.dieId = "NOPE"; });
    const baked = await done("recordCuring", { sourceLot: extruded.id, useQty: 200, shift: "D", temp: 155, time: 90 });
    const cured = await done("recordCuring", { openLot: baked.id, shift: "D", cabinets: [[86, 4], [90, 4.2], [138, 4.4], [144, 4.4]].map(([temp, speed]) => ({ temp, speed })), goodQty: 198, scrapQty: 2 });
    assert.deepEqual([baked.machine, cured.machine, cured.moldId, cured.params.steps.some((step) => "moldId" in step), cured.qc], ["ตู้อบ", "HCM", undefined, false, "pass"]);
    const finished = await done("recordFinishing", { sourceLot: cured.id, useQty: 198, passedQty: 198, perBox: 50, grade: "A" });
    assert.deepEqual([finished.qc, finished.boxes], ["pass", 4]);

    // หัวหน้าแก้ค่าขั้นที่ 3 ได้ ล็อตที่เกินค่าสูงสุดถูกกัก และแก้ค่าผสมตัดสินด้วยใบที่เก็บกับล็อต
    const fix = await s.run("persona-rbh", "correctLot", { lotId: extruded.id, reason: "อ่านค่าผิด", params: { step3: { temp: 57 } } });
    assert.equal(fix.ok, true, fix.error?.message);
    const hot = master.lots.find((row) => row.stage === "mixing" && row.qc === "hold");
    assert.deepEqual(hot.holdReasons, ["เครื่องผสมขั้น 2 97°C เกินที่กำหนด (ไม่เกิน 92)"]);
    const cooled = await s.run("persona-rbh", "correctLot", { lotId: hot.id, reason: "อ่านค่าผิด", params: { stage2: { mixerTemp: 90 } } });
    assert.equal(cooled.ok, true, cooled.error?.message);
    master = await s.master();
    const after = master.lots.find((row) => row.id === hot.id);
    assert.deepEqual([after.qc, after.params.stages[1].color, after.params.std.id], ["pass", "BK01", "STD-FLOW-01"]);
    const corrected = master.lots.find((row) => row.id === extruded.id);
    assert.deepEqual([corrected.params.step3, corrected.corrections.at(-1).changes], [{ ...step3, temp: 57 }, { "step3.temp": [55, 57] }]);

    // ไม่มีใบ: ค่าของสูตร ไม่ถามสี · เคมีขั้น 3 ในใบเบิกยังต้องยืนยันตอนฉีด
    const recipe = R.recipeOf(master.recipes, order("NOSHEET").recipeId, order("NOSHEET").recipeRevision);
    const plain = await done("recordMixing", { reqId: requisition("NOSHEET").id, batchNo: 2, machine: "Auto เล็ก", shift: "D", stages: recipe.stages, ...MIXED });
    assert.deepEqual([plain.params.std, plain.qc, "color" in plain.params.stages[1]], [null, "pass", false]);
    // หน้าเว็บรุ่นก่อนไม่ส่งคีย์ std: เริ่มชุดใหม่ไม่ได้ (รหัสที่ไม่มีใบ · รหัสที่มีใบอยู่ในหัวข้อหลายสีข้างล่าง)
    const noStd = (row) => { delete row.params.std; };
    await refused("recordMixing", { reqId: requisition("NOSHEET").id, batchNo: 3, machine: "Auto เล็ก", shift: "D", stages: recipe.stages, ...MIXED }, noStd, RELOAD);
    assert.equal((await s.master()).lots.length, master.lots.length, "nothing is stored");

    // หลายสี: เลือกสีตอนผสม จำไว้กับใบสั่งผลิต · ใบที่ไม่ผสมสีไม่ถามสี
    const pick = { reqId: requisition("COLORS").id, batchNo: 1, machine: "เครื่องตียาง Auto", shift: "D", stages: [step1] };
    await refused("recordMixing", pick, null, /สี/);
    await refused("recordMixing", { ...pick, stdId: "STD-FLOW-03" }, noStd, RELOAD);
    const picked = await done("recordMixing", { ...pick, stdId: "STD-FLOW-03" });
    assert.deepEqual([picked.params.std.spec.color, order("COLORS").stdColor], ["WH01", "WH01"]);
    const open = master.lots.find((row) => row.orderId === order("NOCOLOR").id && row.inProgress);
    const clear = await done("recordMixing", { reqId: requisition("NOCOLOR").id, batchNo: 2, lotId: open.id, machine: "Auto เล็ก", shift: "D", stages: [{ stage: 2, mixerTemp: 90, mixMin: 5 }], ...MIXED }, noStd);
    assert.deepEqual([clear.params.std.id, clear.qc, "color" in clear.params.stages[1]], ["STD-FLOW-04", "pass", false], "a batch already started goes on without the key");

    // แก้สีที่ชุดถัดไปแล้วค่อยฉีดและอบชุดแรกด้วยสีเดิมของมัน: ใบสั่งผลิตยังจำสีที่แก้
    const finish = async (lot, color) => { clock += 24 * R.HOUR; return done("recordMixing", { ...pick, lotId: lot.id, batchNo: lot.params.batchNo, stages: [{ ...step2, color }], ...MIXED }); };
    const white = await finish(picked, "WH01");
    await finish(await done("recordMixing", { ...pick, batchNo: 2, stdId: "STD-FLOW-02" }), "BK01");
    assert.equal(order("COLORS").stdColor, "BK01");
    clock += 24 * R.HOUR;
    const own = { stdId: "STD-FLOW-03", shift: "D" };
    const shape = { ...size, thickness: 3, width: 22 };
    const pale = await done("recordExtrusion", { ...shot, ...own, ...shape, sourceLot: white.id });
    const bakedPale = await done("recordCuring", { ...own, sourceLot: pale.id, useQty: 50, temp: 155, time: 90, goodQty: 50 });
    assert.deepEqual([pale.params.std.id, (bakedPale.params.steps?.[0] ?? bakedPale.params).std.id, order("COLORS").stdColor], ["STD-FLOW-03", "STD-FLOW-03", "BK01"]);
    assert.deepEqual(scenarioWarnings(s.warnings), []);
  });
});

test("?rffloor=N keeps its queues with a standard sheet for every item, so Oven then HCM still comes from the sheet", async () => {
  await withRubberflow(async (rf) => {
    const { R } = rf;
    const s = rfScenario(rf, { rfFloor: 25 });
    const master = await s.master();
    assert.deepEqual(scenarioWarnings(s.warnings), []);
    // งานเร่งด่วน (DEMO-FLOOR-URGENT) เป็นของสูตรสาธิตเดิม ไม่มีใบ
    const mine = master.orders.filter((order) => /^DEMO-FLOOR-\d+$/.test(order.customerPo));
    assert.equal(mine.length, 2);
    for (const order of mine) assert.equal(R.standardFor(master, order).sheet?.status, "approved", order.itemCode);
    assert.ok(mine.every((order) => R.cureRouteFor(master, order).id === "oven_hcm"));
    const curing = master.lots.filter((lot) => lot.stage === "curing" && lot.params.route === "oven_hcm");
    assert.ok(curing.length > 0);
    assert.ok(curing.some((lot) => lot.inProgress) && curing.some((lot) => !lot.inProgress), "lots waiting for HCM and finished lots");
    assert.ok(curing.filter((lot) => !lot.inProgress).every((lot) => lot.qc === "pass" && lot.params.steps[1].std.spec.cabinets.length === 4));
    invented(master);
    assert.equal((await s.master()).lots.length, master.lots.length, "not created twice");
    const none = rfScenario(rf, { rfFloor: 0 });
    assert.equal((await none.master()).lots.length, 0);
    assert.deepEqual(scenarioWarnings(none.warnings), []);
  });
});

test("?rfstd=N adds N made-up sheets in every state, the same ones each time, once per data set, beside the other demo flags", async () => {
  await withRubberflow(async (rf) => {
    const { R } = rf;
    const generated = (master) => master.standards.filter((sheet) => sheet.id.startsWith("STD-GEN-"));
    for (const [rfStd, count] of [["", 136], ["1", 136], [1, 136], ["200", 200], ["5000", 1063]]) {
      assert.equal(generated(await rfScenario(rf, { rfStd }).master()).length, count, String(rfStd));
    }
    const s = rfScenario(rf, { rfStd: 136 });
    const master = await s.master();
    assert.deepEqual(scenarioWarnings(s.warnings), []);
    const sheets = generated(master);
    const count = (test) => sheets.filter(test).length;
    assert.deepEqual(Object.keys(Object.fromEntries(sheets.map((sheet) => [R.standardState(sheet), 1]))).sort(), ["approved", "fix", "ready", "retired"]);
    assert.ok(count((sheet) => sheet.status === "draft" && sheet.issues.length) > 0, "import issues");
    assert.ok(count((sheet) => sheet.status === "draft" && !sheet.issues.length && !sheet.unknownCode && R.standardGaps(sheet).length) > 0, "missing fields");
    assert.ok(count((sheet) => sheet.customer) > 0, "customer sheets");
    assert.ok(count((sheet) => sheet.status === "retired" && sheets.some((other) => other.status === "approved" && other.itemCode === sheet.itemCode && other.color === sheet.color && other.rev > sheet.rev)) > 0, "retired revisions");
    const drafts = sheets.filter((sheet) => sheet.status === "draft").map((sheet) => `${sheet.itemCode}|${sheet.color}|${sheet.customer}`);
    assert.ok(drafts.length > new Set(drafts).size, "duplicate drafts of one key");
    assert.ok(count((sheet) => sheet.unknownCode) > 0 && count((sheet) => !sheet.unknownCode) > 0, "known and unknown codes");
    invented(master);
    // ชุดเดิมทุกครั้ง และเปิดซ้ำไม่เพิ่ม
    assert.deepEqual(generated(await rfScenario(rf, { rfStd: 136 }).master()), sheets);
    assert.deepEqual(generated(await rfScenario(rf, { rfStd: 136, storage: s.storage }).master()), sheets);
    // ใบสั่งผลิตของรหัสที่ยังไม่มีใบ: หนึ่งแถวต่อรหัส บางรหัสหลายใบสั่งผลิต บางรหัสมีร่างแล้ว
    const missing = R.standardMissing(master);
    assert.ok(missing.length > 30, String(missing.length));
    assert.ok(missing.some((row) => row.orders.length > 1) && missing.some((row) => row.valid && !row.color));
    assert.deepEqual([...new Set(missing.filter((row) => row.drafts.length).map((row) => R.standardState(row.drafts[0])))].sort(), ["fix", "ready"]);
    // อนุมัติร่างที่พร้อมได้จริง
    const ready = sheets.find((sheet) => R.standardState(sheet) === "ready" && drafts.filter((key) => key === `${sheet.itemCode}|${sheet.color}|${sheet.customer}`).length === 1);
    const approved = await s.run("persona-rbh", "approveStandards", { ids: [ready.id] });
    assert.equal(approved.ok, true, approved.error?.message);
    assert.equal((await s.master()).standards.find((sheet) => sheet.id === ready.id).status, "approved");

    const all = rfScenario(rf, { rfStd: 30, rfCure: true, rfFix: true, rfMix: true });
    const both = await all.master();
    assert.equal(generated(both).length, 30);
    assert.ok(both.orders.some((order) => order.customerPo.startsWith("DEMO-CURE")));
    assert.equal(new Set(both.standards.map((sheet) => sheet.id)).size, both.standards.length);
    assert.deepEqual(scenarioWarnings(all.warnings), []);

    // ข้อมูลที่เบราว์เซอร์เก็บไว้ก่อนมีใบมาตรฐานยังเปิดได้
    const stored = JSON.parse(s.storage.getItem("mnp-harness-rf-master"));
    delete stored.standards;
    delete stored.standardTols;
    delete stored.versions.standards;
    delete stored.versions.standardTols;
    s.storage.setItem("mnp-harness-rf-master", JSON.stringify(stored));
    const reopened = await rfScenario(rf, { storage: s.storage }).master();
    assert.deepEqual([reopened.standards, reopened.standardTols, reopened.orders.length], [[], [], master.orders.length]);
  });
});
