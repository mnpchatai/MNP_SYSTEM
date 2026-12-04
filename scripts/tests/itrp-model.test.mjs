import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

// ส่วนข้อมูลล้วนของใบแจ้งซ่อมคอมพิวเตอร์ (modules/itrp-model.js): แท็บตามบทบาท ปุ่มตาม allowed_actions กติกาฟอร์มแจ้งซ่อม/ส่งงาน อะไหล่ เวลาซ่อม ลายเซ็นบนใบพิมพ์ ไฟล์ และ error
const require = createRequire(import.meta.url);
const model = require("../../modules/itrp-model.js");
require("../../modules/form-steps.js"); // MNP_FORM_STEPS.validate = ตัวตรวจฟอร์มจริงที่หน้าแจ้งซ่อม/ส่งงานใช้
const { validate } = globalThis.MNP_FORM_STEPS;

const plain = (value) => JSON.parse(JSON.stringify(value));
const params = (query) => new URLSearchParams(query);
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

/* ---------- แท็บ / เส้นทาง ---------- */
test("every user gets 'ใบของฉัน'; approvals, IT work and settings follow my_role", () => {
  const keys = (role) => model.visibleTabs(role).map((tab) => tab.key);
  assert.deepEqual(keys({}), ["mine"]);
  assert.deepEqual(keys(null), ["mine"]);
  assert.deepEqual(keys({ is_dept_approver: true }), ["mine", "approvals"]);
  assert.deepEqual(keys({ is_it_approver: true }), ["mine", "approvals", "it", "history"]);
  assert.deepEqual(keys({ is_it_admin: true }), ["mine", "it", "history", "settings"]);
  assert.deepEqual(keys({ is_it_admin: true, is_it_approver: true }), ["mine", "approvals", "it", "history", "settings"]);
  // แท็บ "ประวัติการซ่อม" ต่อจาก "งาน IT" เฉพาะผู้ดูแลงาน IT / ผู้อนุมัติขั้น IT · ผู้แจ้งทั่วไปและผู้จัดการแผนกไม่เห็น
  assert.deepEqual(model.visibleTabs({ is_it_admin: true }).find((tab) => tab.key === "history"), { key: "history", label: "ประวัติการซ่อม" });
  for (const role of [{}, null, { is_dept_approver: true }, { is_it_department: true }]) assert.ok(!keys(role).includes("history"), JSON.stringify(role));
  assert.equal(model.canViewHistory({ is_it_approver: true }), true);
  assert.equal(model.canViewHistory({ is_dept_approver: true }), false);
  assert.equal(model.canEditHistory({ is_it_admin: true }), true, "only the IT admin edits");
  assert.equal(model.canEditHistory({ is_it_approver: true }), false, "the IT approver reads only");
});

test("a tab the user may not see is turned back, while detail/new/print pages are not tabs", () => {
  assert.equal(model.viewAllowed("mine", {}), true);
  for (const view of ["approvals", "it", "history", "settings", "history-print"]) assert.equal(model.viewAllowed(view, {}), false, view);
  assert.equal(model.viewAllowed("history", { is_it_approver: true }), true);
  assert.equal(model.viewAllowed("history-print", { is_it_approver: true }), true, "the FM02 print page needs the same right as the history tab");
  assert.equal(model.viewAllowed("history", { is_dept_approver: true }), false);
  assert.equal(model.viewAllowed("approvals", { is_dept_approver: true }), true);
  for (const view of ["new", "order", "print"]) assert.equal(model.viewAllowed(view, {}), true);
});

test("?view= picks the page and the repair URLs use module=repair", () => {
  assert.equal(model.readView(params("module=repair")), "mine");
  assert.equal(model.readView(null), "mine");
  for (const view of ["mine", "approvals", "it", "history", "settings", "new", "order", "print", "history-print"]) assert.equal(model.readView(params(`view=${view}`)), view);
  for (const view of ["bogus", "constructor", "__proto__"]) assert.equal(model.readView(params(`view=${view}`)), null);
  assert.equal(model.repairUrl(), "#/office?module=repair");
  assert.equal(model.repairUrl("new"), "#/office?module=repair&view=new");
  assert.equal(model.repairUrl("order", { id: "abc" }), "#/office?module=repair&view=order&id=abc");
  assert.equal(model.isUuid("2f6c1b52-9d1e-4c7a-8a43-0c5e8f3a9b10"), true);
  assert.equal(model.isUuid("nope"), false);
});

/* ---------- ตัวเลือกและป้ายไทย ---------- */
test("the four choice lists carry the owner's Thai labels in paper-form order", () => {
  assert.deepEqual(plain(model.REQUEST_KINDS), [
    { value: "repair", label: "ซ่อม" }, { value: "replace_part", label: "เปลี่ยนอะไหล่" }, { value: "inspect", label: "ตรวจเช็ค" }, { value: "install", label: "ติดตั้ง" }, { value: "other", label: "อื่นๆ" },
  ]);
  assert.deepEqual(plain(model.REPAIR_TARGETS).map((item) => item.label), ["เครื่องคอมพิวเตอร์", "อุปกรณ์", "อื่นๆ"]);
  assert.deepEqual(plain(model.CAUSE_KINDS).map((item) => item.label), ["การใช้งาน", "อะไหล่หมดอายุ", "อื่นๆ"]);
  assert.deepEqual(plain(model.REPAIR_METHODS), [
    { value: "internal", label: "ซ่อม-แก้ไขภายใน" }, { value: "external_onsite", label: "เรียกผู้ซ่อมจากภายนอก" }, { value: "sent_out", label: "ส่งซ่อมที่" },
  ]);
  for (const list of [model.REQUEST_KINDS, model.REPAIR_TARGETS, model.CAUSE_KINDS, model.REPAIR_METHODS]) assert.ok(Object.isFrozen(list));
  assert.equal(model.requestKindLabel("replace_part"), "เปลี่ยนอะไหล่");
  assert.equal(model.requestKindLabel("unknown"), "unknown", "an unknown value is shown as it is");
  assert.equal(model.requestKindLabel(null), "");
});

test("'other' choices are shown with the typed text, others without it", () => {
  assert.equal(model.requestKindText("other", " ล้างเครื่อง "), "อื่นๆ · ล้างเครื่อง");
  assert.equal(model.requestKindText("repair", "ignored"), "ซ่อม");
  assert.equal(model.requestKindText("other", ""), "อื่นๆ");
  assert.equal(model.repairTargetText("other", "จอภาพ"), "อื่นๆ · จอภาพ");
  assert.equal(model.repairTargetText("device", "x"), "อุปกรณ์");
  assert.equal(model.causeKindText("other", "ไฟตก"), "อื่นๆ · ไฟตก");
  assert.equal(model.causeKindText("usage", "x"), "การใช้งาน");
  assert.equal(model.repairMethodText("sent_out", "ร้านคอมพิวเตอร์ ก."), "ส่งซ่อมที่ ร้านคอมพิวเตอร์ ก.");
  assert.equal(model.repairMethodText("external_onsite", "นายช่างบี"), "เรียกผู้ซ่อมจากภายนอก นายช่างบี");
  assert.equal(model.repairMethodText("external_onsite", ""), "เรียกผู้ซ่อมจากภายนอก");
  assert.equal(model.repairMethodText("internal", "ตกค้าง"), "ซ่อม-แก้ไขภายใน", "an internal repair never shows an outside repairer");
  assert.equal(model.deviceText({ asset_code: " PC-001 ", device_name: "Dell" }), "PC-001 · Dell");
  assert.equal(model.deviceText({ asset_code: null, device_name: "Dell" }), "Dell");
});

test("status labels, badge classes and the requester's own wording", () => {
  assert.equal(model.statusLabel("pending_it_mgr"), "รอผู้อนุมัติขั้น IT");
  assert.equal(model.statusLabel("received"), "จบงานแล้ว");
  assert.equal(model.statusLabel("need_info"), "รอผู้แจ้งตอบ");
  assert.equal(model.statusBadgeClass("it_closed"), "pending_verify");
  assert.equal(model.statusBadgeClass("need_info"), "more_info");
  assert.equal(model.statusBadgeClass("zzz"), "");
  assert.equal(model.myStatusLabel("it_closed"), "IT ส่งงานแล้ว รอคุณยืนยัน");
  assert.equal(model.myStatusLabel("need_info"), "รอคุณตอบ");
  assert.equal(model.myStatusLabel("approved"), "อนุมัติครบ");
  assert.equal(model.isTestDoc("TEST-IT01-26/001"), true);
  assert.equal(model.isTestDoc("IT01-26/001"), false);
});

test("the module version is 2.02 and no text of this module says 'ใบสั่งงาน'", () => {
  assert.equal(model.MODULE_VERSION, "2.16");
  assert.match(model.VERSION_DATE, /^\d{4}-\d{2}-\d{2}$/);
  for (const file of ["modules/itrp-model.js", "modules/itrp-pages.js", "modules/module-itrp.js"]) {
    // คอมเมนต์อ้างถึงใบสั่งงาน IT (โมดูลต้นแบบ) ได้ และหน้าตั้งค่ามีข้อความ 1 บรรทัดบอกว่าทีม IT แก้ที่ใบสั่งงาน IT · นอกนั้นข้อความที่ผู้ใช้เห็นต้องเป็น "ใบแจ้งซ่อม"
    const code = read(file).split("\n").filter((line) => !/^\s*\/\//.test(line) && !line.includes("รายชื่อเดียวกับใบสั่งงาน IT")).join("\n").replace(/\/\/[^\n]*$/gm, "");
    assert.doesNotMatch(code, /ใบสั่งงาน/, `${file} must say ใบแจ้งซ่อม everywhere`);
  }
});

/* ---------- วันที่ / เวลา ---------- */
test("dates are dd/mm/yyyy in the Buddhist year, times are Bangkok", () => {
  assert.equal(model.formatDate("2026-11-21"), "21/11/2569");
  assert.equal(model.formatDate(null), "—");
  assert.equal(model.formatDateTime("2026-11-21T03:05:00Z"), "21/11/2569 10:05");
  assert.equal(model.formatDateTime("2026-12-31T17:30:00Z"), "01/01/2570 00:30", "crosses midnight in Bangkok");
  assert.equal(model.formatDateOf("2026-11-21T03:05:00Z"), "21/11/2569");
  assert.equal(model.formatTimeOf("2026-11-21T03:05:00Z"), "10:05");
  assert.equal(model.formatDateOf(null), "");
  assert.equal(model.formatTimeOf(undefined), "");
  assert.equal(model.todayBangkok(new Date("2026-12-31T17:30:00Z")), "2027-01-01");
  assert.equal(model.isRealDate("2026-02-30"), false);
  assert.equal(model.isRealDate("2026-02-28"), true);
});

test("total repair time is whole hours from the start event to the latest completion", () => {
  const at = (iso) => iso;
  // นับเฉพาะเวลาทำงาน 08–12 + 13–17 เวลากรุงเทพ จ.–ส. · 1 วัน = 8 ชม.ทำงาน · 2026-11-21 = เสาร์, 22 = อาทิตย์, 23 = จันทร์
  assert.deepEqual(plain(model.repairDuration(at("2026-11-21T01:00:00Z"), at("2026-11-21T03:59:59Z"))), { days: 0, hours: 2, totalHours: 2, text: "2 ชม." }); // 08:00–10:59
  assert.deepEqual(plain(model.repairDuration(at("2026-11-21T01:00:00Z"), at("2026-11-23T04:00:00Z"))), { days: 1, hours: 3, totalHours: 11, text: "1 วัน 3 ชม." }); // เสาร์ 8 + จันทร์ 08–11 (อาทิตย์ไม่นับ)
  assert.equal(model.repairDuration("2026-11-20T01:00:00Z", "2026-11-21T01:00:00Z").text, "1 วัน"); // ศุกร์ 08:00 → เสาร์ 08:00
  assert.equal(model.repairDuration("2026-11-21T01:00:00Z", "2026-11-24T01:00:00Z", ["2026-11-23"]).text, "1 วัน"); // จันทร์เป็นวันหยุดบริษัท
  assert.equal(model.repairDuration("2026-11-21T10:30:00Z", "2026-11-22T23:59:00Z").text, "น้อยกว่า 1 ชม."); // หลัง 17:00 เสาร์ถึงก่อน 08:00 จันทร์
  assert.equal(model.repairDuration("2026-11-21T01:00:00Z", "2026-11-21T01:59:00Z").text, "น้อยกว่า 1 ชม.");
  assert.equal(model.repairDuration("2026-11-21T01:00:00Z", "2026-11-21T01:00:00Z").text, "น้อยกว่า 1 ชม.");
  assert.equal(model.repairDuration("2026-11-22T01:00:00Z", "2026-11-21T01:00:00Z"), null, "time never runs backwards");
  assert.equal(model.repairDuration(null, "2026-11-21T01:00:00Z"), null);
  assert.equal(model.repairDuration("2026-11-21T01:00:00Z", undefined), null);
  assert.equal(model.repairDuration("garbage", "2026-11-21T01:00:00Z"), null);
});

/* ---------- ฟอร์มแจ้งซ่อม ---------- */
const GOOD_FORM = { asset_code: "PC-001", device_name: "Dell OptiPlex", request_kind: "repair", request_kind_note: "", repair_target: "computer", repair_target_note: "", symptom: "เปิดไม่ติด", is_urgent: false };
const repairErrors = (values) => validate(model.repairRules({ requestKind: () => values.request_kind, repairTarget: () => values.repair_target }), values).map((error) => [error.name, error.message]);

test("the repair form: only the device name, request kind, repair target and symptom are required", () => {
  assert.deepEqual(repairErrors(GOOD_FORM), []);
  assert.deepEqual(repairErrors({ ...GOOD_FORM, asset_code: "" }), [], "the asset code is optional");
  assert.deepEqual(repairErrors(model.EMPTY_REPAIR_FORM), [
    ["request_kind", "กรุณาเลือกประเภทคำขอ"],
    ["device_name", "กรุณาระบุชื่อเครื่องคอมพิวเตอร์ / อุปกรณ์"],
    ["repair_target", "กรุณาเลือกประเภทงานซ่อม"],
    ["symptom", "กรุณาระบุอาการเสีย-ขัดข้องที่เกิดขึ้นเบื้องต้น"],
  ]);
  for (const missing of ["device_name", "symptom"]) assert.equal(repairErrors({ ...GOOD_FORM, [missing]: "   " })[0][0], missing, "spaces only is empty");
});

test("choosing 'other' for the request kind or repair target requires the typed text", () => {
  assert.deepEqual(repairErrors({ ...GOOD_FORM, request_kind: "other", request_kind_note: " " }), [["request_kind_note", "กรุณาระบุประเภทคำขอ (เมื่อเลือก \"อื่นๆ\")"]]);
  assert.deepEqual(repairErrors({ ...GOOD_FORM, request_kind: "other", request_kind_note: "ล้างเครื่อง" }), []);
  assert.deepEqual(repairErrors({ ...GOOD_FORM, repair_target: "other", repair_target_note: "" }), [["repair_target_note", "กรุณาระบุประเภทงานซ่อม (เมื่อเลือก \"อื่นๆ\")"]]);
  assert.deepEqual(repairErrors({ ...GOOD_FORM, request_kind: "repair", request_kind_note: "ตกค้างจากตัวเลือกเดิม" }), [], "text kept from an earlier choice is not an error");
});

test("the repair form lengths match the database", () => {
  const long = (n) => "ก".repeat(n);
  assert.deepEqual(repairErrors({ ...GOOD_FORM, asset_code: long(50) }), []);
  assert.equal(repairErrors({ ...GOOD_FORM, asset_code: long(51) })[0][0], "asset_code");
  assert.deepEqual(repairErrors({ ...GOOD_FORM, device_name: long(200) }), []);
  assert.equal(repairErrors({ ...GOOD_FORM, device_name: long(201) })[0][0], "device_name");
  assert.deepEqual(repairErrors({ ...GOOD_FORM, symptom: long(2000) }), []);
  assert.equal(repairErrors({ ...GOOD_FORM, symptom: long(2001) })[0][1], "อาการเสียต้องไม่เกิน 2,000 ตัวอักษร");
  assert.equal(repairErrors({ ...GOOD_FORM, request_kind: "other", request_kind_note: long(201) })[0][0], "request_kind_note");
  assert.equal(repairErrors({ ...GOOD_FORM, repair_target: "other", repair_target_note: long(201) })[0][0], "repair_target_note");
  assert.equal(model.MAX_FILES, 10);
  assert.equal(model.MAX_FILE_BYTES, 20 * 1024 * 1024);
});

test("every repair field is on its step in screen order (kind, machine, symptom)", () => {
  const rules = model.repairRules();
  assert.deepEqual(rules.map((rule) => [rule.name, rule.step]), [["request_kind", 1], ["request_kind_note", 1], ["asset_code", 2], ["device_name", 2], ["repair_target", 2], ["repair_target_note", 2], ["devices", 2], ["symptom", 3]]);
  const form = model.repairRules({ requestKind: () => "other" });
  assert.equal(form.find((rule) => rule.name === "request_kind_note").required, true, "required reads the current choice each time");
  assert.equal(model.repairRules().find((rule) => rule.name === "request_kind_note").required, false);
});

test("createParams trims, sends null for blank/unused text, and never sends a document number", () => {
  assert.deepEqual(plain(model.createParams({ ...GOOD_FORM, asset_code: " PC-001 ", device_name: "  Dell  ", symptom: " เปิดไม่ติด ", request_kind_note: "ignored", repair_target_note: "ignored", is_urgent: true })), {
    p_asset_code: "PC-001", p_device_name: "Dell", p_request_kind: "repair", p_request_kind_note: null, p_repair_target: "computer", p_repair_target_note: null, p_symptom: "เปิดไม่ติด", p_is_urgent: true,
  });
  const other = model.createParams({ ...GOOD_FORM, asset_code: "  ", request_kind: "other", request_kind_note: " ล้างเครื่อง ", repair_target: "other", repair_target_note: " จอ " });
  assert.equal(other.p_asset_code, null);
  assert.equal(other.p_request_kind_note, "ล้างเครื่อง");
  assert.equal(other.p_repair_target_note, "จอ");
  assert.deepEqual(Object.keys(model.createParams(GOOD_FORM)).sort(), ["p_asset_code", "p_device_name", "p_is_urgent", "p_repair_target", "p_repair_target_note", "p_request_kind", "p_request_kind_note", "p_symptom"]);
  assert.equal(model.createParams({ ...GOOD_FORM, is_urgent: undefined }).p_is_urgent, false);
});

/* ---------- เลือกอุปกรณ์จากทะเบียนตอนแจ้งซ่อม ---------- */
const LOOKUP = {
  found: true,
  host: { code: "COM24", type_code: "COMPUTER", name: "Dell OptiPlex", model: "OptiPlex 3080", user_name: "สมชาย ใจดี" },
  devices: [
    { type_code: "MONITOR", code: "MNT53", name: "จอ Dell", model: "P2419H" },
    { type_code: "MONITOR", code: "MNT54", name: "จอ Dell", model: "P2419H" },
    { type_code: "MOUSE", code: "MOU09", name: "", model: "" },
  ],
};
const HOST = model.normalizeLookup(LOOKUP);
const picked = (picks) => plain(model.pickedRows(picks)).map((row) => [row.type_code, row.code]);

test("lookup result: only a found computer counts, the confirm line is 'code · name/model · user'", () => {
  assert.equal(model.normalizeLookup({ found: false }), null);
  assert.equal(model.normalizeLookup(null), null);
  assert.equal(model.normalizeLookup({ found: true, host: { code: " " } }), null);
  assert.equal(HOST.code, "COM24");
  assert.equal(HOST.devices.length, 3);
  assert.equal(model.hostConfirmText(HOST), "COM24 · Dell OptiPlex · OptiPlex 3080 · ผู้ใช้ สมชาย ใจดี");
  assert.equal(model.hostConfirmText({ code: "NBD01", name: "Dell", model: "Dell", user_name: "" }), "NBD01 · Dell", "same name and model show once, no user = no user part");
  assert.equal(model.normalizeLookup({ found: true, host: { code: "NBD01", type_code: "LAPTOP" }, devices: [] }).type_code, "LAPTOP");
});

test("ticking a type fills the code from the register: one device is ticked for you, several are left for the requester to choose", () => {
  const ctx = { host: HOST };
  const computer = model.toggleType([], "COMPUTER", ctx);
  assert.deepEqual(picked(computer), [["COMPUTER", "COM24"]], "the computer is the found host itself");
  const mouse = model.toggleType([], "MOUSE", ctx);
  assert.deepEqual(picked(mouse), [["MOUSE", "MOU09"]], "a single registered device is picked");
  const monitors = model.toggleType([], "MONITOR", ctx);
  assert.equal(monitors.length, 2);
  assert.deepEqual(picked(monitors), [], "two monitors: the requester picks the broken one");
  assert.deepEqual(picked(model.setPickField(monitors, 1, "on", true)), [["MONITOR", "MNT54"]]);
  assert.equal(monitors[0].meta, "จอ Dell · P2419H");
  const printer = model.toggleType([], "PRINTER", ctx);
  assert.deepEqual(plain(printer.map((row) => [row.type_code, row.code, row.on])), [["PRINTER", "", true]], "not in the register: one empty row to type into");
  assert.deepEqual(model.toggleType(computer, "COMPUTER", ctx), [], "ticking again removes the type");
  const laptop = model.toggleType([], "COMPUTER", { host: { ...HOST, code: "NBD01", type_code: "LAPTOP" } });
  assert.equal(laptop[0].type_code, "LAPTOP", "a laptop host sends LAPTOP");
});

test("rows: the code stays editable, rows can be added (and removed only if added), a lone row always counts", () => {
  let picks = model.toggleType([], "MONITOR", { host: HOST });
  picks = model.setPickField(picks, 0, "on", true);
  picks = model.setPickField(picks, 0, "code", " mnt99 ");
  assert.deepEqual(plain(model.pickerDevices(picks)).map((row) => [row.type_code, row.device_code]), [["MONITOR", "MNT99"]], "an edited code is normalised when sent");
  picks = model.addPickRow(picks, "MONITOR");
  assert.equal(picks.length, 3);
  assert.equal(picks[2].added, true);
  assert.deepEqual(model.removePickRow(picks, 0), picks, "a register row cannot be removed, only unticked");
  assert.equal(model.removePickRow(picks, 2).length, 2, "a row the requester added can be removed");
  const single = model.addPickRow(model.toggleType([], "MOUSE", { host: HOST }), "MOUSE");
  assert.equal(single[0].on, true);
  const back = model.removePickRow(model.setPickField(single, 0, "on", false), 1);
  assert.deepEqual(plain(back.map((row) => row.on)), [true], "back to one row: it counts again even if it was unticked");
});

test("only multi types can add rows; the computer has one row; the 10 device limit stops adding", () => {
  const computer = model.toggleType([], "COMPUTER", { host: HOST });
  assert.equal(model.addPickRow(computer, "COMPUTER").length, 1);
  assert.equal(model.addPickRow([], "MOUSE").length, 0, "the type must be ticked first");
  let picks = model.toggleType([], "OTHER", { host: HOST });
  for (let i = 0; i < 15; i += 1) picks = model.addPickRow(picks, "OTHER");
  assert.equal(model.pickedCount(picks), model.MAX_REQUEST_DEVICES);
});

test("picker problems: confirm the host first, then at least one device, 'other' needs text, codes are not duplicated", () => {
  const base = { host_input: "", host: null, picks: [] };
  assert.equal(model.pickerProblem(base), "กรุณาค้นหารหัสเครื่องคอมของคุณก่อน (รหัสติดอยู่บนตัวเครื่อง)");
  assert.match(model.pickerProblem({ ...base, host_input: "COM24" }), /ยังไม่ได้ยืนยันรหัสเครื่อง กดปุ่ม "ค้นหา"/);
  assert.doesNotMatch(model.pickerProblem(base) + model.pickerProblem({ ...base, host_input: "x" }), /ไม่ทราบรหัส/, "there is no way around the lookup");
  assert.equal(model.pickerProblem({ ...base, host: HOST }), "กรุณาเลือกอุปกรณ์ที่มีปัญหาอย่างน้อย 1 รายการ");
  assert.match(model.pickerProblem({ ...base, host_unknown: true }), /กรุณาค้นหารหัสเครื่อง/, "an old draft flag host_unknown changes nothing");
  const monitors = model.toggleType([], "MONITOR", { host: HOST });
  assert.equal(model.pickerProblem({ ...base, host: HOST, picks: monitors }), "กรุณาเลือกรายการ \"หน้าจอ\" ที่มีปัญหา หรือติ๊กชนิดนี้ออก");
  assert.equal(model.pickerProblem({ ...base, host: HOST, picks: model.setPickField(monitors, 0, "on", true) }), "");
  const other = model.toggleType([], "OTHER", { host: HOST });
  assert.equal(model.pickerProblem({ ...base, host: HOST, picks: other }), "กรุณาระบุอุปกรณ์ (เมื่อเลือก \"อื่นๆ\")");
  assert.equal(model.pickerProblem({ ...base, host: HOST, picks: model.setPickField(other, 0, "note", "เครื่องสแกน") }), "");
  const twice = model.setPickField(model.addPickRow(model.toggleType([], "PRINTER", { host: HOST }), "PRINTER"), 0, "code", "prt01");
  assert.equal(model.pickerProblem({ ...base, host: HOST, picks: model.setPickField(twice, 1, "code", "PRT01") }), "รหัสอุปกรณ์ PRT01 ซ้ำกัน");
  assert.equal(model.pickerProblem({ ...base, host: HOST, picks: model.setPickField(twice, 0, "code", "x".repeat(51)) }), "รหัสอุปกรณ์ต้องไม่เกิน 50 ตัวอักษร");
});

test("with the picker the machine fields are not required, and the 'devices' rule shows the live problem", () => {
  let problem = "";
  const rules = model.repairRules({ picker: () => true, pickerProblem: () => problem });
  const errors = (values) => validate(rules, values).map((error) => [error.name, error.message]);
  assert.deepEqual(errors({ request_kind: "repair", symptom: "x", devices: "" }), []);
  problem = "ยังไม่ได้เลือก";
  assert.deepEqual(errors({ request_kind: "repair", symptom: "x", devices: problem }), [["devices", "ยังไม่ได้เลือก"]]);
  problem = "ข้อความใหม่";
  assert.deepEqual(errors({ request_kind: "repair", symptom: "x", devices: "ยังไม่ได้เลือก" }), [["devices", "ข้อความใหม่"]], "the message is read when the rule fails");
  assert.deepEqual(errors({ request_kind: "repair", symptom: "", devices: "x" }).map((error) => error[0]), ["devices", "symptom"], "devices (step 2) comes before symptom (step 3)");
});

test("createParams with the picker: 10 parameters, summary fields filled by the form, host code from the register", () => {
  const form = { request_kind: "repair", request_kind_note: "", symptom: " เปิดไม่ติด ", is_urgent: false, host_input: "com24", host: HOST };
  const computerOnly = model.createParams({ ...form, picks: model.toggleType([], "COMPUTER", { host: HOST }) }, { picker: true });
  assert.deepEqual(plain(computerOnly), {
    p_asset_code: "COM24", p_device_name: "คอมพิวเตอร์", p_request_kind: "repair", p_request_kind_note: null, p_repair_target: "computer", p_repair_target_note: null, p_symptom: "เปิดไม่ติด", p_is_urgent: false,
    p_host_code: "COM24", p_devices: [{ type_code: "COMPUTER", device_code: "COM24", note: null }],
  });
  assert.equal("p_host_unknown" in computerOnly, false, "no 'unknown host' parameter any more");
  let picks = model.toggleType(model.toggleType([], "MOUSE", { host: HOST }), "MONITOR", { host: HOST });
  picks = model.setPickField(picks, 2, "on", true);
  const mixed = model.createParams({ ...form, picks }, { picker: true });
  assert.equal(mixed.p_device_name, "หน้าจอ, เมาส์", "types in screen order, each once");
  assert.equal(mixed.p_repair_target, "device");
  assert.deepEqual(plain(mixed.p_devices), [{ type_code: "MONITOR", device_code: "MNT54", note: null }, { type_code: "MOUSE", device_code: "MOU09", note: null }]);
  const withOther = model.createParams({ ...form, picks: model.setPickField(model.toggleType([], "OTHER", { host: HOST }), 0, "note", " เครื่องสแกน ") }, { picker: true });
  assert.equal(withOther.p_repair_target, "other");
  assert.equal(withOther.p_repair_target_note, "เครื่องสแกน");
  assert.equal(withOther.p_device_name, "อื่นๆ (เครื่องสแกน)");
  assert.deepEqual(plain(withOther.p_devices), [{ type_code: "OTHER", device_code: null, note: "เครื่องสแกน" }]);
  const both = model.createParams({ ...form, picks: [...model.toggleType([], "COMPUTER", { host: HOST }), ...model.setPickField(model.toggleType([], "OTHER", { host: HOST }), 0, "note", "x")] }, { picker: true });
  assert.equal(both.p_repair_target, "other", "computer + other (no peripheral) is 'other' with the typed text");
  const edited = model.createParams({ ...form, picks: model.setPickField(model.toggleType([], "COMPUTER", { host: HOST }), 0, "code", " com99 ") }, { picker: true });
  assert.equal(edited.p_asset_code, "COM24", "the old asset code field is the confirmed host, not what was typed in the row");
  assert.equal(edited.p_devices[0].device_code, "COM99", "the row code the requester edited is sent as typed (normalised)");
  const noCode = model.createParams({ ...form, picks: model.setPickField(model.toggleType([], "MONITOR", { host: { ...HOST, devices: [] } }), 0, "code", "  ") }, { picker: true });
  assert.equal(noCode.p_devices[0].device_code, null, "a blank code is null, not an empty string");
  const longOther = model.createParams({ ...form, picks: model.setPickField(model.toggleType([], "OTHER", { host: HOST }), 0, "note", "ก".repeat(200)) }, { picker: true });
  assert.ok(Array.from(longOther.p_device_name).length <= 200 && Array.from(longOther.p_repair_target_note).length <= 200, "summaries never pass the database limits");
});

test("old database fallback: the two new parameters are dropped and everything else stays", () => {
  const form = { request_kind: "repair", symptom: "x", host: HOST, picks: model.toggleType([], "COMPUTER", { host: HOST }) };
  const full = model.createParams(form, { picker: true });
  const legacy = model.legacyCreateParams(full);
  assert.deepEqual(Object.keys(legacy).sort(), ["p_asset_code", "p_device_name", "p_is_urgent", "p_repair_target", "p_repair_target_note", "p_request_kind", "p_request_kind_note", "p_symptom"]);
  assert.equal(legacy.p_asset_code, "COM24");
  assert.ok("p_devices" in full, "the original is not changed");
  assert.equal(model.isMissingFunction({ code: "PGRST202", message: "x" }), true);
  assert.equal(model.isMissingFunction({ code: "42883", message: "function app_itrp_lookup_host(text) does not exist" }), true);
  assert.equal(model.isMissingFunction({ message: "Could not find the function public.app_itrp_create(p_asset_code) in the schema cache" }), true);
  assert.equal(model.isMissingFunction({ code: "23514", message: "ไม่พบรหัสเครื่อง" }), false);
  assert.equal(model.isMissingFunction(null), false);
});

test("detail of a request: new requests show the host and devices, old ones show the old fields", () => {
  const old = { asset_code: "PC-001", device_name: "Dell", host_code: null, devices: [] };
  assert.equal(model.requestDevices(old).isNew, false);
  assert.equal(model.requestDevices({ ...old, devices: undefined }).isNew, false);
  const fresh = { host_code: "COM24", devices: [
    { seq: 2, type_code: "OTHER", device_code: null, from_register: false, note: "เครื่องสแกน" },
    { seq: 1, type_code: "MONITOR", device_code: "MNT53", from_register: true, note: null },
    { seq: 3, type_code: "MOUSE", device_code: null, from_register: false, note: null },
  ] };
  const view = model.requestDevices(fresh);
  assert.equal(view.isNew, true);
  assert.equal(view.hostText, "COM24");
  assert.deepEqual(plain(view.rows).map((row) => [row.no, row.type, row.code, row.fromRegister]), [[1, "หน้าจอ", "MNT53", true], [2, "อื่นๆ", "", false], [3, "เมาส์", "", false]]);
  assert.equal(model.requestDevicesInline(fresh), "หน้าจอ MNT53 · อื่นๆ (เครื่องสแกน) · เมาส์");
  assert.deepEqual(model.requestedDeviceCodes({ ...fresh, devices: [...fresh.devices, { seq: 4, type_code: "MONITOR", device_code: "mnt53", note: null }] }), ["MNT53"], "codes are unique and upper case");
  assert.deepEqual(model.requestedDeviceCodes(old), []);
});

test("the IT complete form starts from the requested device codes, or the single asset code as before", () => {
  assert.deepEqual(plain(model.initialDeviceRows("COM24", ["MNT53", "mou09"])).map((row) => row.device_code), ["MNT53", "MOU09"]);
  assert.deepEqual(plain(model.initialDeviceRows("COM24", [])).map((row) => row.device_code), ["COM24"]);
  assert.deepEqual(plain(model.initialDeviceRows(null, [])).map((row) => row.device_code), [""]);
});

/* ---------- ฟอร์มส่งงาน (ส่วนสำหรับแผนก IT) ---------- */
const GOOD_COMPLETE = { cause: "แรมเสื่อม", cause_kind: "usage", cause_kind_note: "", repair_method: "internal", repair_vendor: "", repair_action: "เปลี่ยนแรม", pr_po_no: "" };
const completeErrors = (values) => validate(model.completeRules({ causeKind: () => values.cause_kind, repairMethod: () => values.repair_method }), values).map((error) => [error.name, error.message]);

test("the IT section requires cause, cause summary, repair method and repair action", () => {
  assert.deepEqual(completeErrors(GOOD_COMPLETE), []);
  assert.deepEqual(completeErrors(model.EMPTY_COMPLETE_FORM), [
    ["cause", "กรุณาระบุสาเหตุ"],
    ["cause_kind", "กรุณาเลือกสรุปสาเหตุเกิดจาก"],
    ["repair_method", "กรุณาเลือกการตรวจซ่อม"],
    ["repair_action", "กรุณาระบุการซ่อม-แก้ไขที่เกิดขึ้น"],
  ]);
  assert.deepEqual(completeErrors({ ...GOOD_COMPLETE, pr_po_no: "" }), [], "PR./PO. is optional");
});

test("'other' cause needs text and 'sent out' needs the place, while an outside repairer's name is optional", () => {
  assert.deepEqual(completeErrors({ ...GOOD_COMPLETE, cause_kind: "other" }), [["cause_kind_note", "กรุณาระบุสรุปสาเหตุ (เมื่อเลือก \"อื่นๆ\")"]]);
  assert.deepEqual(completeErrors({ ...GOOD_COMPLETE, cause_kind: "other", cause_kind_note: "ไฟตก" }), []);
  assert.deepEqual(completeErrors({ ...GOOD_COMPLETE, repair_method: "sent_out" }), [["repair_vendor", "กรุณาระบุสถานที่ที่ส่งซ่อม"]]);
  assert.deepEqual(completeErrors({ ...GOOD_COMPLETE, repair_method: "sent_out", repair_vendor: "ร้าน ก." }), []);
  assert.deepEqual(completeErrors({ ...GOOD_COMPLETE, repair_method: "external_onsite" }), [], "the repairer's name is optional");
  const long = (n) => "ก".repeat(n);
  assert.equal(completeErrors({ ...GOOD_COMPLETE, cause: long(2001) })[0][0], "cause");
  assert.equal(completeErrors({ ...GOOD_COMPLETE, repair_action: long(2001) })[0][0], "repair_action");
  assert.equal(completeErrors({ ...GOOD_COMPLETE, pr_po_no: long(101) })[0][0], "pr_po_no");
  assert.equal(completeErrors({ ...GOOD_COMPLETE, repair_method: "sent_out", repair_vendor: long(201) })[0][0], "repair_vendor");
  assert.equal(completeErrors({ ...GOOD_COMPLETE, cause_kind: "other", cause_kind_note: long(201) })[0][0], "cause_kind_note");
});

test("parts: blank rows are skipped, a filled row needs an item and a quantity above zero, price is optional", () => {
  const blank = { ...model.EMPTY_PART_ROW };
  assert.deepEqual(plain(model.normalizeParts([blank, blank])), { rows: [{ item_name: "", quantity: "", price: null, note: "" }, { item_name: "", quantity: "", price: null, note: "" }], errors: [], filled: 0, invalid: [] });
  assert.deepEqual(plain(model.normalizeParts([{ item_name: " RAM 8GB ", quantity: "2", price: "1,250.50", note: " ใหม่ " }])), {
    rows: [{ item_name: "RAM 8GB", quantity: "2", price: "1250.50", note: "ใหม่" }], errors: [], filled: 1, invalid: [],
  });
  assert.equal(model.normalizeParts([{ item_name: "สาย", quantity: "1", price: "", note: "" }]).rows[0].price, null, "an empty price is null");
  assert.deepEqual(model.normalizeParts([blank, { item_name: "", quantity: "1", price: "", note: "" }]).errors, ["แถวที่ 2: กรุณาระบุรายการอะไหล่/วัสดุ"], "the row number is the row on screen");
  assert.deepEqual(model.normalizeParts([{ item_name: "สาย", quantity: "", price: "", note: "" }]).errors, ["แถวที่ 1: กรุณาระบุจำนวน"]);
  assert.deepEqual(model.normalizeParts([{ item_name: "", quantity: "", price: "", note: "หมายเหตุอย่างเดียว" }]).errors, ["แถวที่ 1: กรุณาระบุรายการอะไหล่/วัสดุ", "แถวที่ 1: กรุณาระบุจำนวน"]);
});

test("parts: invalid points at the exact row and field that failed (not the first row)", () => {
  const good = { item_name: "WIFI62", quantity: "1", price: "2100", note: "" };
  const bug = model.normalizeParts([good, { item_name: "awdwadaw", quantity: "-", price: "-", note: "" }]);
  assert.deepEqual(bug.errors[0], "แถวที่ 2: จำนวนต้องเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)");
  assert.deepEqual(plain(bug.invalid), [{ row: 1, field: "quantity" }, { row: 1, field: "price" }]);
  assert.equal(bug.invalid.length, bug.errors.length);
  assert.deepEqual(plain(model.normalizeParts([good, good]).invalid), []);
  assert.deepEqual(plain(model.normalizeParts([{ item_name: "", quantity: "", price: "", note: "x" }, good]).invalid), [{ row: 0, field: "item_name" }, { row: 0, field: "quantity" }]);
  assert.deepEqual(plain(model.normalizeParts([good, { item_name: "ก".repeat(201), quantity: "1", price: "", note: "ก".repeat(201) }]).invalid), [{ row: 1, field: "item_name" }, { row: 1, field: "note" }]);
  const tooMany = model.normalizeParts(Array.from({ length: 11 }, () => good));
  assert.deepEqual(plain(tooMany.invalid), [], "the too-many-rows error has no field");
});

test("parts numbers follow the database pattern: up to 8 digits and 2 decimals, quantity above zero, price not negative", () => {
  const row = (quantity, price = "") => [{ item_name: "x", quantity, price, note: "" }];
  const qtyMessage = "แถวที่ 1: จำนวนต้องเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)";
  const priceMessage = "แถวที่ 1: ราคาต่อหน่วยต้องเป็นตัวเลขไม่ติดลบ (ทศนิยมไม่เกิน 2 ตำแหน่ง)";
  for (const ok of ["1", "0.5", "0.01", "12345678", "1.25", "1,000"]) assert.deepEqual(model.normalizeParts(row(ok)).errors, [], `quantity ${ok}`);
  for (const bad of ["0", "0.00", "-1", "abc", "1.234", "123456789", ".5", "1e3", "1 2"]) assert.deepEqual(model.normalizeParts(row(bad)).errors, [qtyMessage], `quantity ${bad}`);
  for (const ok of ["0", "0.00", "99999999.99", "1,250.5"]) assert.deepEqual(model.normalizeParts(row("1", ok)).errors, [], `price ${ok}`);
  for (const bad of ["-5", "abc", "1.234", "123456789", "NaN"]) assert.deepEqual(model.normalizeParts(row("1", bad)).errors, [priceMessage], `price ${bad}`);
  assert.equal(model.normalizeParts(row("1", "0")).rows[0].price, "0", "a free part keeps price 0, not null");
  assert.deepEqual(model.normalizeParts([{ item_name: "ก".repeat(201), quantity: "1", price: "", note: "" }]).errors, ["แถวที่ 1: ชื่อรายการต้องไม่เกิน 200 ตัวอักษร"]);
  assert.deepEqual(model.normalizeParts([{ item_name: "x", quantity: "1", price: "", note: "ก".repeat(201) }]).errors, ["แถวที่ 1: หมายเหตุต้องไม่เกิน 200 ตัวอักษร"]);
});

test("at most 10 parts rows", () => {
  const rows = (n) => Array.from({ length: n }, () => ({ item_name: "x", quantity: "1", price: "", note: "" }));
  assert.deepEqual(model.normalizeParts(rows(10)).errors, []);
  assert.deepEqual(model.normalizeParts(rows(11)).errors, ["รายการอะไหล่/วัสดุที่ใช้ต้องไม่เกิน 10 แถว"]);
  assert.equal(model.MAX_PARTS, 10);
  assert.deepEqual(plain(model.normalizeParts(undefined)), { rows: [], errors: [], filled: 0, invalid: [] });
});

test("completeParams matches app_itrp_complete and clears text that does not belong to the choice", () => {
  const parts = model.normalizeParts([{ item_name: "RAM", quantity: "1", price: "100", note: "" }]).rows;
  assert.deepEqual(plain(model.completeParams("rid", { ...GOOD_COMPLETE, cause: " แรมเสื่อม ", repair_action: " เปลี่ยนแรม ", pr_po_no: " PO-1 ", cause_kind_note: "ignored", repair_vendor: "ignored" }, parts)), {
    p_request_id: "rid", p_cause: "แรมเสื่อม", p_cause_kind: "usage", p_cause_kind_note: null, p_repair_method: "internal", p_repair_vendor: null,
    p_repair_action: "เปลี่ยนแรม", p_pr_po_no: "PO-1", p_parts: [{ item_name: "RAM", quantity: "1", price: "100", note: "" }], p_devices: [],
  });
  const other = model.completeParams("rid", { ...GOOD_COMPLETE, cause_kind: "other", cause_kind_note: " ไฟตก ", repair_method: "sent_out", repair_vendor: " ร้าน ก. " }, []);
  assert.equal(other.p_cause_kind_note, "ไฟตก");
  assert.equal(other.p_repair_vendor, "ร้าน ก.");
  assert.deepEqual(other.p_parts, []);
  assert.equal(model.completeParams("rid", { ...GOOD_COMPLETE, repair_method: "external_onsite" }, undefined).p_repair_vendor, null, "an optional repairer name left blank is null");
  assert.deepEqual(model.completeParams("rid", GOOD_COMPLETE).p_parts, []);
  assert.deepEqual(model.completeParams("rid", GOOD_COMPLETE).p_devices, [], "no devices argument = an empty list (the database default)");
  const devices = model.normalizeDevices([{ device_code: " com05 ", remark: " ควรเปลี่ยน ", symptom_note: "", action_note: "" }]).rows;
  assert.deepEqual(plain(model.completeParams("rid", GOOD_COMPLETE, [], devices).p_devices), [{ device_code: "COM05", symptom_note: null, action_note: null, remark: "ควรเปลี่ยน" }]);
});

/* ---------- บันทึกการซ่อมชุดล่าสุดและประวัติ ---------- */
const REPORT_A = { id: "ra", completed_at: "2026-11-21T03:00:00Z", completed_by_full_name: "ช่าง ก", cause: "เก่า", cause_kind: "usage", cause_kind_note: null, repair_method: "internal", repair_vendor: null, repair_action: "ซ่อมรอบแรก", pr_po_no: null, parts: [] };
const REPORT_B = { id: "rb", completed_at: "2026-11-22T03:00:00Z", completed_by_full_name: "ช่าง ข", cause: "ใหม่", cause_kind: "other", cause_kind_note: "ไฟตก", repair_method: "sent_out", repair_vendor: "ร้าน ก.", repair_action: "ส่งซ่อม", pr_po_no: "PO-9",
  parts: [{ line_no: 2, item_name: "สาย", quantity: 1, price: null, note: null }, { line_no: 1, item_name: "RAM", quantity: 2.5, price: 1250, note: "ใหม่" }] };

test("the latest repair report is for display/print and earlier sets are history", () => {
  assert.deepEqual(plain(model.repairReports({})), { latest: null, earlier: [] });
  assert.deepEqual(plain(model.repairReports({ repair_report: REPORT_A, repair_reports: [REPORT_A] })), { latest: REPORT_A, earlier: [] });
  const both = model.repairReports({ repair_report: REPORT_B, repair_reports: [REPORT_A, REPORT_B] });
  assert.equal(both.latest.id, "rb");
  assert.deepEqual(both.earlier.map((report) => report.id), ["ra"]);
  assert.equal(model.repairReports({ repair_reports: [REPORT_A, REPORT_B] }).latest.id, "rb", "falls back to the last of the list");
  assert.equal(model.reportView(null), null);
});

test("a report is shown with Thai labels and its parts in line order", () => {
  const view = model.reportView(REPORT_B);
  assert.equal(view.causeKind, "อื่นๆ · ไฟตก");
  assert.equal(view.repairMethod, "ส่งซ่อมที่ ร้าน ก.");
  assert.equal(view.prPoNo, "PO-9");
  assert.deepEqual(plain(view.parts), [
    { no: 1, item: "RAM", quantity: "2.5", price: "1,250.00", note: "ใหม่" },
    { no: 2, item: "สาย", quantity: "1", price: "", note: "" },
  ]);
  assert.equal(model.reportView(REPORT_A).causeKind, "การใช้งาน");
  assert.equal(model.formatQuantity(3), "3");
  assert.equal(model.formatQuantity("0.50"), "0.5");
  assert.equal(model.formatPrice("0"), "0.00");
  assert.equal(model.formatPrice(null), "");
  assert.equal(model.formatPrice(1234567.5), "1,234,567.50");
});

/* ---------- ลายเซ็นและช่องสรุปบนใบพิมพ์ ---------- */
test("print signatures map approver / delivery / receipt / management acknowledgement from the detail", () => {
  const detail = {
    requester: { full_name: "สมหญิง ผู้แจ้ง" },
    approvals: { dept: { by: "สมชาย ผจก.", at: "2026-11-21T01:00:00Z" }, it_mgr: { by: "รสริน เชน", at: "2026-11-21T02:00:00Z" } },
    completed: { by: "ช่าง ไอที", at: "2026-11-22T03:00:00Z" },
    received: { by: "สมหญิง ผู้แจ้ง", at: "2026-11-23T04:00:00Z" },
  };
  assert.deepEqual(plain(model.printSignoffs(detail)), {
    approver: { name: "สมชาย ผจก.", at: "2026-11-21T01:00:00Z", remark: null },
    delivered: { name: "ช่าง ไอที", at: "2026-11-22T03:00:00Z" },
    received: { name: "สมหญิง ผู้แจ้ง", at: "2026-11-23T04:00:00Z" },
    acknowledged: { name: "รสริน เชน", at: "2026-11-21T02:00:00Z", remark: null },
  });
  const empty = model.printSignoffs({ approvals: { dept: null, it_mgr: null }, completed: null, received: null });
  for (const key of ["approver", "delivered", "received", "acknowledged"]) assert.equal(empty[key].name, null, `${key} stays blank until it happens`);
  assert.deepEqual(plain(model.printSignoffs({})), plain(empty));
});

test("one person approving both steps and a manager self-approving are marked on the sheet", () => {
  const same = model.printSignoffs({ requester: { full_name: "อ" }, approvals: { dept: { by: "รสริน เชน", at: "t1" }, it_mgr: { by: "รสริน เชน", at: "t1" } } });
  assert.equal(same.approver.remark, "อนุมัติครั้งเดียว นับเป็นทั้งสองขั้น");
  assert.equal(same.acknowledged.remark, "อนุมัติครั้งเดียว นับเป็นทั้งสองขั้น");
  const self = model.printSignoffs({ requester: { full_name: "สมชาย ผจก." }, approvals: { dept: { by: "สมชาย ผจก.", at: "t1" }, it_mgr: { by: "รสริน เชน", at: "t2" } } });
  assert.equal(self.approver.remark, "อนุมัติในตัวเมื่อแจ้งซ่อม");
  assert.equal(self.acknowledged.remark, null);
});

test("outcome boxes: 'complete' ticks when the requester confirmed receipt, 'rework' while a rework request is open", () => {
  assert.deepEqual(plain(model.printOutcome({ status: "received", rework_open: false })), { complete: true, rework: false });
  assert.deepEqual(plain(model.printOutcome({ status: "in_progress", rework_open: true })), { complete: false, rework: true });
  assert.deepEqual(plain(model.printOutcome({ status: "it_closed", rework_open: false })), { complete: false, rework: false });
  assert.deepEqual(plain(model.printOutcome(null)), { complete: false, rework: false });
});

/* ---------- ปุ่มตาม allowed_actions ---------- */
test("buttons come only from allowed_actions in a fixed order, and unknown actions are dropped", () => {
  const labels = (allowed) => model.actionButtons(allowed).map((button) => button.label);
  assert.deepEqual(labels([]), []);
  assert.deepEqual(labels(undefined), []);
  assert.deepEqual(labels(["cancel", "approve", "reject", "request_info"]), ["อนุมัติ", "ไม่อนุมัติ", "ถามผู้แจ้ง", "ยกเลิกใบแจ้งซ่อม"]);
  assert.deepEqual(labels(["complete", "start", "request_info"]), ["ถามผู้แจ้ง", "เริ่มดำเนินการ", "ส่งงาน"]);
  assert.deepEqual(labels(["receive", "request_rework", "cancel"]), ["ได้รับงานเรียบร้อยแล้ว", "แก้ไขงาน", "ยกเลิกใบแจ้งซ่อม"]);
  assert.deepEqual(labels(["edit_access", "approve"]), ["อนุมัติ"], "there is no access section in repair requests");
});

test("'send work' opens the IT form instead of calling the RPC straight away; reasons are required for reject and cancel only", () => {
  assert.equal(model.ACTION_BUTTONS.complete.opens, "complete");
  assert.equal(model.ACTION_BUTTONS.complete.rpc, "app_itrp_complete");
  assert.equal(model.ACTION_BUTTONS.request_rework.opens, "rework");
  assert.equal(model.ACTION_BUTTONS.request_info.opens, "ask");
  assert.equal(model.ACTION_BUTTONS.provide_info.inline, true);
  for (const [action, spec] of Object.entries(model.ACTION_BUTTONS)) {
    assert.equal(Boolean(spec.reason), ["reject", "cancel"].includes(action), action);
    if (spec.rpc) assert.match(spec.rpc, /^app_itrp_/, action);
  }
  const buttons = model.actionButtons(["provide_info", "complete"]);
  assert.deepEqual(buttons.map((button) => button.action), ["complete", "provide_info"]);
});

test("cancelling a request that waits for an answer, by someone other than the requester, is shown as cancelling on behalf", () => {
  const detail = { requester: { employee_no: "AA1" } };
  assert.equal(model.isCancelOnBehalf(detail, { employee_no: "IT3462" }), true);
  assert.equal(model.isCancelOnBehalf(detail, { employee_no: "AA1" }), false);
  assert.equal(model.isCancelOnBehalf(detail, {}), false);
  assert.equal(model.cancelReasonSpec(detail, { employee_no: "IT3462" }).maxLength, 470);
  assert.equal(model.cancelReasonSpec(detail, { employee_no: "AA1" }).maxLength, 500);
  assert.match(model.cancelReasonSpec(detail, { employee_no: "IT3462" }).title, /แทนผู้แจ้ง/);
  assert.equal(model.eventLabelFor({ action: "cancelled", actor_employee_no: "IT3462" }, { employee_no: "AA1" }), "IT ยกเลิกแทนผู้แจ้ง");
  assert.equal(model.eventLabelFor({ action: "cancelled", actor_employee_no: "AA1" }, { employee_no: "AA1" }), "ผู้แจ้งยกเลิก");
  assert.equal(model.eventLabel("created"), "แจ้งซ่อม");
});

test("approving as the IT-step approver before the department step counts as both steps", () => {
  const role = { is_it_approver: true };
  assert.equal(model.countsAsBothSteps({ approvals: { dept: null, it_mgr: null } }, role), true);
  assert.equal(model.countsAsBothSteps({ approvals: { dept: { by: "x" }, it_mgr: null } }, role), false);
  assert.equal(model.countsAsBothSteps({ approvals: { dept: null, it_mgr: null } }, { is_it_approver: false }), false);
  assert.match(model.confirmMessageFor("approve", { approvals: { dept: null, it_mgr: null } }, role), /^ใบนี้จะนับเป็นการอนุมัติทั้งขั้นแผนกและขั้น IT · /);
  assert.doesNotMatch(model.confirmMessageFor("approve", { approvals: { dept: { by: "x" }, it_mgr: null } }, role), /ทั้งขั้นแผนก/);
  assert.equal(model.confirmMessageFor("nope", {}, {}), "");
});

test("the approval summary and the post-send toast", () => {
  const detail = { status: "pending_it_mgr", approvals: { dept: { by: "ผจก", at: "t" }, it_mgr: null }, events: [] };
  assert.deepEqual(plain(model.approvalSummary(detail)).map((step) => step.state), ["approved", "waiting"]);
  assert.deepEqual(plain(model.approvalSummary({ status: "rejected", approvals: { dept: null, it_mgr: null }, events: [{ action: "dept_rejected", actor_full_name: "ผจก", created_at: "t" }] })).map((step) => step.state), ["rejected", "none"]);
  assert.equal(model.completeToast({ requester: { full_name: "สมหญิง" } }, false), "ส่งกลับให้ สมหญิง ตรวจและยืนยันแล้ว");
  assert.match(model.completeToast({ requester: { full_name: "สมหญิง" } }, true), /สลับเป็นบัญชีผู้แจ้ง/);
  assert.equal(model.answerToast("it"), "ส่งคำตอบแล้ว ใบกลับไปที่ทีม IT");
});

/* ---------- งานของ IT และตัวเลขบนการ์ด ---------- */
const row = (id, status, extra = {}) => ({ id, doc_no: `IT01-26/${String(id).padStart(3, "0")}`, status, is_urgent: false, created_at: `2026-11-${10 + Number(id)}T00:00:00Z`, ...extra });

test("IT work is grouped by status, urgent first, then rework due date, then the time reported", () => {
  const groups = model.groupItOrders([
    row(1, "approved"), row(2, "approved", { is_urgent: true }), row(3, "pending_it_mgr", { is_urgent: true }), row(4, "pending_dept"), row(5, "in_progress", { rework_round: 1, rework_due_date: "2026-12-01" }),
    row(6, "in_progress", { rework_round: 1, rework_due_date: "2026-11-30" }), row(7, "in_progress"), row(8, "it_closed"), row(9, "need_info"), row(10, "received"), row(11, "cancelled"),
  ]);
  assert.deepEqual(groups.to_start.map((item) => item.id), [2, 3, 1], "an urgent request waiting for approval can already start");
  assert.deepEqual(groups.awaiting_approval.map((item) => item.id), [4]);
  assert.deepEqual(groups.in_progress.map((item) => item.id), [6, 5, 7], "earlier rework due date first, no rework last");
  assert.deepEqual(groups.awaiting_receive.map((item) => item.id), [8]);
  assert.deepEqual(groups.awaiting_info.map((item) => item.id), [9]);
  assert.deepEqual(groups.closed.map((item) => item.id), [11, 10], "closed ones: newest first");
  assert.deepEqual(model.IT_GROUPS.map((group) => group.key), ["to_start", "in_progress", "awaiting_info", "awaiting_receive", "awaiting_approval", "closed"]);
});

test("counts: IT actionable, waiting for me, and open requests without double counting", () => {
  const rows = [row(1, "approved"), row(2, "in_progress"), row(3, "it_closed"), row(4, "need_info"), row(5, "pending_dept"), row(6, "received")];
  assert.equal(model.itActionableCount(rows), 2);
  assert.equal(model.itActionableCount(null), 0);
  assert.deepEqual(model.mineWaiting(rows), { confirm: 1, answer: 1, total: 2 });
  assert.equal(model.waitingForMeCount(rows), 5);
  assert.equal(model.mineWaitingNote({ confirm: 1, answer: 1 }), " (รอคุณยืนยัน 1 · รอคุณตอบ 1)");
  assert.equal(model.mineWaitingNote({ confirm: 2, answer: 0 }), " ที่รอคุณยืนยัน");
  assert.equal(model.mineWaitingNote({ confirm: 0, answer: 2 }), " ที่รอคุณตอบ");
  assert.equal(model.openOrderCount(rows, [row(1, "approved"), row(7, "pending_dept")], null, undefined), 6, "request 1 is counted once");
  assert.equal(model.openOrderCount([row(1, "received"), row(2, "rejected"), row(3, "cancelled")]), 0);
  assert.equal(model.openOrderCount([{ status: "approved" }]), 0, "a row without an id is skipped");
  assert.deepEqual(model.itApprovalProgress({ has_dept_approved: true, has_it_mgr_approved: false }).map((step) => step.done), [true, false]);
});

test("the card summary shows 'N รอคุณ' only for work waiting on me, and keeps the open count apart", () => {
  const summary = model.cardSummary({ approvals: 2, itWork: 1, toConfirm: 0, toAnswer: 3, openCount: 7 });
  assert.equal(summary.total, 6);
  assert.equal(summary.badge, "6 รอคุณ");
  assert.equal(summary.openCount, 7);
  assert.equal(summary.title, "รออนุมัติ 2 · งาน IT ค้าง 1 · รอคุณตอบ 3");
  const none = model.cardSummary({ approvals: null, itWork: null, openCount: null });
  assert.deepEqual(plain(none), { total: 0, parts: [], openCount: null, badge: "", title: "" });
  assert.equal(model.cardSummary().openCount, null);
  assert.equal(model.cardSummary({ openCount: 0 }).openCount, 0);
});

/* ---------- รอบแก้ไข / ถาม-ตอบ ---------- */
test("rework: details and a due date that is not in the past are required", () => {
  const rules = model.reworkRules({ today: () => "2026-11-21" });
  const errors = (values) => validate(rules, values).map((error) => error.name);
  assert.deepEqual(errors({ details: "", due_date: "" }), ["details", "due_date"]);
  assert.deepEqual(errors({ details: "ยังไม่หาย", due_date: "2026-11-20" }), ["due_date"]);
  assert.deepEqual(errors({ details: "ยังไม่หาย", due_date: "2026-11-21" }), []);
  assert.deepEqual(errors({ details: "ยังไม่หาย", due_date: "2026-02-30" }), ["due_date"]);
  assert.deepEqual(plain(model.reworkParams("rid", { details: " ยังไม่หาย ", due_date: " 2026-11-25 " })), { p_request_id: "rid", p_details: "ยังไม่หาย", p_due_date: "2026-11-25" });
  assert.equal(model.reworkTag(2, "2026-11-25"), "แก้ไขครั้งที่ 2 · กำหนด 25/11/2569");
  assert.equal(model.reworkTag(0, "2026-11-25"), "");
});

test("question/answer rows, the pending question and the info form rules", () => {
  const detail = {
    info_return_status: "in_progress",
    info_pending: { comment_id: 2, stage: "it", body: "รุ่นอะไร", asked_at: "t", asked_by_full_name: "ช่าง" },
    comments: [
      { id: 2, kind: "question", stage: "it", body: "รุ่นอะไร", created_at: "t", author_full_name: "ช่าง", attachments: [{ id: "f2" }] },
      { id: 1, kind: "answer", stage: "dept", body: "ตอบเก่า", created_at: "t0", author_full_name: "ผู้แจ้ง" },
    ],
  };
  assert.deepEqual(model.commentRows(detail).map((comment) => [comment.no, comment.id, comment.kindLabel, comment.stageLabel]), [[1, 1, "ตอบ", "ผู้จัดการแผนก"], [2, 2, "ถาม", "ทีม IT"]]);
  assert.equal(model.pendingQuestion(detail).returnLabel, "กำลังดำเนินการ");
  assert.equal(model.pendingQuestion({}), null);
  assert.equal(model.allFiles(detail).length, 1);
  assert.equal(model.infoBadgeTitle({ status: "need_info", info_stage: "it", info_return_status: "in_progress" }, true), "ทีม IT ถามคุณ · ตอบแล้วใบกลับไปที่ กำลังดำเนินการ");
  assert.equal(model.infoBadgeTitle({ status: "approved" }), "");
  assert.deepEqual(validate(model.infoRules("ask"), { body: "" }).map((error) => error.message), ["กรุณาพิมพ์ข้อความที่ต้องการถามผู้แจ้ง"]);
  assert.deepEqual(validate(model.infoRules("answer"), { body: "" }).map((error) => error.message), ["กรุณาพิมพ์คำตอบ"]);
  assert.deepEqual(plain(model.infoParams("rid", { body: " สวัสดี " })), { p_request_id: "rid", p_body: "สวัสดี" });
  assert.equal(model.validateReason("  "), "กรุณาระบุเหตุผลที่ไม่อนุมัติ");
  assert.equal(model.validateReason("", "ยกเลิก"), "กรุณาระบุเหตุผลที่ยกเลิก");
  assert.equal(model.validateReason("ก".repeat(501)), "เหตุผลต้องไม่เกิน 500 ตัวอักษร");
  assert.equal(model.validateReason("ก".repeat(500)), null);
});

/* ---------- ไฟล์ ---------- */
test("files: type follows the extension, limits are 10 files and 20 MB each", () => {
  const file = (name, size = 10) => ({ name, size });
  assert.equal(model.fileMime(file("a.CSV")), "text/csv");
  assert.equal(model.fileMime(file("a.ppt")), null, ".ppt is not accepted");
  assert.equal(model.fileMime(file("a.heic")), "image/heic");
  assert.equal(model.validateFiles([file("a.jpg")]), null);
  assert.equal(model.validateFiles(Array.from({ length: 11 }, (_, i) => file(`${i}.jpg`))), "แนบได้ไม่เกิน 10 ไฟล์ต่อครั้ง");
  assert.match(model.validateFiles([file("a.exe")]), /^a\.exe: ชนิดไฟล์นี้ไม่รองรับ/);
  assert.equal(model.validateFiles([file("a.jpg", 0)]), "a.jpg: ไฟล์ว่างเปล่า");
  assert.equal(model.validateFiles([file("a.pdf", 20 * 1024 * 1024 + 1)]), "a.pdf: ไฟล์ต้องมีขนาดไม่เกิน 20 MB");
  assert.equal(model.fileBucket(false), "itrp-files");
  assert.equal(model.fileBucket(true), "itrp-test-files");
  assert.equal(model.filePath("2F6C1B52-9D1E-4C7A-8A43-0C5E8F3A9B10", "ABC", file("Photo.JPG")), "2f6c1b52-9d1e-4c7a-8a43-0c5e8f3a9b10/abc.jpg");
  assert.equal(model.formatFileSize(0), "—");
  assert.equal(model.formatFileSize(2048), "2.0 KB");
  assert.equal(model.formatFileSize(5 * 1024 * 1024), "5.0 MB");
});

test("uploads: each file keeps its path, a failure does not stop the others, and a retry skips finished files", async () => {
  const calls = [];
  const entries = model.makeUploadEntries("rid", [{ name: "a.jpg", size: 1 }, { name: "b.png", size: 1 }, { name: "c.pdf", size: 1 }], (() => { let n = 0; return () => `u${(n += 1)}`; })());
  assert.deepEqual(entries.map((entry) => entry.path), ["rid/u1.jpg", "rid/u2.png", "rid/u3.pdf"]);
  let failB = true;
  const handlers = {
    upload: async (entry) => { calls.push(`up ${entry.path}`); },
    register: async (entry) => { calls.push(`reg ${entry.path}`); if (entry.file.name === "b.png" && failB) throw Object.assign(new Error("x"), { code: "" }); },
  };
  const failed = await model.runUploads(entries, handlers);
  assert.deepEqual(failed.map((entry) => entry.file.name), ["b.png"]);
  failB = false;
  calls.length = 0;
  assert.deepEqual(await model.runUploads(entries, handlers), []);
  assert.deepEqual(calls, ["reg rid/u2.png"], "only the failed registration is retried; the file is not uploaded twice");
  assert.equal(model.isAlreadyUploaded({ statusCode: "409" }), true);
  assert.equal(model.isFileRejection({ message: "กรุณาอัปโหลดไฟล์ใหม่" }), true);
  assert.equal(model.isFileRejection({ message: "network" }), false);
});

test("a file the database rejects is re-uploaded under a new path on retry", async () => {
  const [entry] = model.makeUploadEntries("rid", [{ name: "a.csv", size: 1 }], (() => { let n = 0; return () => `u${(n += 1)}`; })());
  let reject = true;
  const handlers = { upload: async () => {}, register: async () => { if (reject) throw Object.assign(new Error("กรุณาอัปโหลดไฟล์ใหม่"), { code: "23514" }); } };
  await model.runUploads([entry], handlers);
  assert.equal(entry.uploaded, false);
  assert.equal(entry.path, "rid/u2.csv");
  reject = false;
  assert.deepEqual(await model.runUploads([entry], handlers), []);
});

test("rework rounds carry their own files and attachment groups are ordered by round", () => {
  const detail = {
    reworks: [{ id: "r2", round_no: 2, details: "b", due_date: "2026-12-02", created_at: "t2", requested_by_full_name: "ผู้แจ้ง" }, { id: "r1", round_no: 1, details: "a", due_date: "2026-12-01", created_at: "t1", requested_by_full_name: "ผู้แจ้ง" }],
    attachments: [{ id: "f1", rework_id: "r1", round_no: 1 }, { id: "f0", rework_id: null, round_no: 0 }, { id: "f2", rework_id: "r2", round_no: 2 }],
  };
  assert.deepEqual(model.reworkRounds(detail).map((round) => [round.roundNo, round.label, round.files.map((file) => file.id)]), [[1, "แก้ไขครั้งที่ 1", ["f1"]], [2, "แก้ไขครั้งที่ 2", ["f2"]]]);
  assert.deepEqual(model.attachmentGroups(detail).map((group) => [group.roundNo, group.label]), [[0, "ตอนแจ้ง"], [1, "แก้ไขครั้งที่ 1"], [2, "แก้ไขครั้งที่ 2"]]);
  assert.deepEqual(plain(model.galleryFile({ id: "f", file_name: "a.pdf", mime_type: "application/pdf", size_bytes: 3, storage_path: "p" })), { id: "f", file_name: "a.pdf", content_type: "application/pdf", size_bytes: 3, storage_path: "p" });
});

/* ---------- ตั้งค่า (เลขถัดไป / รายชื่อทีม) ---------- */
test("document numbers use IT01 and the next number can only move forward", () => {
  assert.equal(model.formatDocNo(false, 2026, 50), "IT01-26/050");
  assert.equal(model.formatDocNo(true, 2026, 5), "TEST-IT01-26/005");
  assert.equal(model.formatDocNo(false, 2027, 1234), "IT01-27/1234");
  assert.equal(model.validateNextSeq("50", 10), null);
  assert.match(model.validateNextSeq("10", 10), /ถอยหลังหรือซ้ำไม่ได้/);
  assert.equal(model.validateNextSeq("abc", 10), "กรุณากรอกเลขถัดไปเป็นจำนวนเต็ม");
  assert.equal(model.validateNextSeq("10000", 10), "เลขถัดไปต้องเป็นจำนวนเต็ม 1 ถึง 9999");
  assert.equal(model.staffRoleText({ is_it_admin: true, is_it_approver: true }), "ผู้ดูแลงาน IT · ผู้อนุมัติขั้น IT");
  assert.equal(model.staffRoleText({ is_it_approver: true }), "ผู้อนุมัติขั้น IT");
  assert.equal(model.staffRoleText({}), "");
});

test("the purge summary tells the owner when files are left to delete", () => {
  assert.deepEqual(plain(model.purgeSummary({ deleted: 12, total: 0, removed: 0 })), { complete: true, message: "ล้างข้อมูลทดสอบแล้ว 12 แถว" });
  assert.deepEqual(plain(model.purgeSummary({ deleted: 12, total: 3, removed: 3 })), { complete: true, message: "ล้างข้อมูลทดสอบแล้ว 12 แถว · ลบไฟล์ 3 ไฟล์" });
  const partial = model.purgeSummary({ deleted: 12, total: 3, removed: 1 });
  assert.equal(partial.complete, false);
  assert.match(partial.message, /ลบไฟล์ได้ 1 จาก 3 ไฟล์ ยังเหลือ 2 ไฟล์/);
});

/* ---------- error จาก RPC ---------- */
test("errors: Thai database messages are forwarded, technical ones are replaced", () => {
  assert.equal(model.describeError({ code: "23514", message: "ไม่พบใบแจ้งซ่อมนี้" }).message, "ไม่พบใบแจ้งซ่อมนี้");
  assert.equal(model.describeError({ code: "42501", message: "เฉพาะผู้ดูแลงาน IT เท่านั้นที่ส่งงานได้" }).forwarded, true);
  assert.equal(model.describeError({ code: "XX000", message: "boom" }).message, "ทำรายการไม่สำเร็จ กรุณาลองใหม่ ถ้ายังไม่ได้ให้แจ้งผู้ดูแลระบบ");
  assert.equal(model.describeError({ status: 401 }).kind, "session");
  assert.equal(model.describeError({ code: "PGRST202" }).message, "ฐานข้อมูลยังไม่ได้อัปเดตสำหรับใบแจ้งซ่อม กรุณาแจ้งผู้ดูแลระบบ");
  assert.equal(model.describeError({ message: "Failed to fetch" }, { write: true }).kind, "unknown");
  assert.match(model.describeError({ message: "Failed to fetch" }, { write: true }).message, /ผลไม่แน่ชัด/);
  assert.match(model.describeError({ message: "Failed to fetch" }).message, /โหลดข้อมูลไม่สำเร็จ/);
  assert.equal(model.describeError(new Error("ไม่ได้รับเลขที่เอกสารจากระบบ")).forwarded, true);
  assert.equal(model.describeUploadError({ statusCode: "403" }).kind, "rejected");
  assert.equal(model.describeUploadError({ statusCode: "413" }).message, "ไฟล์ต้องมีขนาดไม่เกิน 20 MB");
  assert.equal(model.describeUploadError({ statusCode: "415" }).message, model.describeUploadError({ message: "invalid mime type" }).message);
  assert.equal(model.describeUploadError({ message: "Failed to fetch" }).kind, "unknown");
  assert.match(model.describeUploadError({ statusCode: "403" }, { comment: true }).message, /หลังส่งข้อความ/);
});

/* ---------- เครื่อง/อุปกรณ์ที่ซ่อม (ฟอร์มส่งงาน) ---------- */
test("a device code is trimmed and upper-cased; the same checks as the database give the same Thai messages", () => {
  assert.equal(model.normalizeDeviceCode("  com05 "), "COM05");
  assert.equal(model.normalizeDeviceCode(null), "");
  assert.equal(model.deviceCodeError(""), "กรุณาระบุรหัสเครื่อง");
  assert.equal(model.deviceCodeError("X".repeat(51)), "รหัสเครื่องต้องไม่เกิน 50 ตัวอักษร");
  assert.equal(model.deviceCodeError("X".repeat(50)), null);
  assert.equal(model.deviceCodeError("A\tB"), "รหัสเครื่องมีอักขระที่ใช้ไม่ได้");
  assert.deepEqual(plain(model.initialDeviceRows(" pc-001 ")), [{ device_code: "PC-001", remark: "", symptom_note: "", action_note: "" }], "the first row starts with the requester's code");
  assert.deepEqual(plain(model.initialDeviceRows(null)), [{ device_code: "", remark: "", symptom_note: "", action_note: "" }]);
});

test("normalizeDevices needs at least one device or the no-device tick, and sends [] when ticked", () => {
  const none = model.normalizeDevices([{ device_code: "", remark: "", symptom_note: "", action_note: "" }]);
  assert.deepEqual(none.errors, ['กรุณาระบุรหัสเครื่องอย่างน้อย 1 เครื่อง หรือติ๊ก "งานนี้ไม่มีรหัสเครื่อง (เช่น งานเครือข่าย)"']);
  assert.deepEqual(none.invalid, [{ row: 0, field: "device_code" }], "the red frame goes to the first code input");
  assert.equal(none.filled, 0);
  assert.deepEqual(plain(model.normalizeDevices(undefined).invalid), [{ row: 0, field: "device_code" }]);
  const ticked = model.normalizeDevices([{ device_code: "", remark: "x" }], { noDevice: true });
  assert.deepEqual(plain(ticked), { rows: [], errors: [], filled: 0, invalid: [] }, "ticked = nothing is sent, whatever the table holds");
  assert.deepEqual(model.completeParams("rid", GOOD_COMPLETE, [], ticked.rows).p_devices, []);
  assert.equal(model.NO_DEVICE_LABEL, "งานนี้ไม่มีรหัสเครื่อง (เช่น งานเครือข่าย)");
});

test("normalizeDevices cleans each row, keeps blank rows so row numbers match the screen, and marks the exact failing input", () => {
  const ok = model.normalizeDevices([
    { device_code: " com05 ", remark: " ควรเปลี่ยนแบต ", symptom_note: " จอดับ ", action_note: "" },
    { device_code: "", remark: "", symptom_note: "", action_note: "" },
    { device_code: "prt22", remark: "", symptom_note: "", action_note: " ล้างหัวพิมพ์ " },
  ]);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.filled, 2);
  assert.deepEqual(plain(ok.rows), [
    { device_code: "COM05", symptom_note: "จอดับ", action_note: null, remark: "ควรเปลี่ยนแบต" },
    { device_code: "", symptom_note: null, action_note: null, remark: null },
    { device_code: "PRT22", symptom_note: null, action_note: "ล้างหัวพิมพ์", remark: null },
  ]);
  const bad = model.normalizeDevices([
    { device_code: "COM05" },
    { device_code: "com05", remark: "x" },
    { device_code: "", remark: "มีแต่ข้อเสนอแนะ" },
    { device_code: "OK", remark: "ย".repeat(501), symptom_note: "ก".repeat(2001), action_note: "ข".repeat(2001) },
  ]);
  assert.deepEqual(bad.errors, [
    "แถวที่ 2: รหัสเครื่อง COM05 ซ้ำกับแถวก่อนหน้า (ใส่รหัสเดียวกันสองครั้งในการส่งงานเดียวกันไม่ได้)",
    "แถวที่ 3: กรุณาระบุรหัสเครื่อง",
    "แถวที่ 4: อาการของเครื่องต้องไม่เกิน 2,000 ตัวอักษร",
    "แถวที่ 4: การแก้ไขของเครื่องต้องไม่เกิน 2,000 ตัวอักษร",
    "แถวที่ 4: ข้อเสนอแนะต้องไม่เกิน 500 ตัวอักษร",
  ]);
  assert.deepEqual(plain(bad.invalid), [
    { row: 1, field: "device_code" }, { row: 2, field: "device_code" }, { row: 3, field: "symptom_note" }, { row: 3, field: "action_note" }, { row: 3, field: "remark" },
  ]);
  const many = Array.from({ length: 11 }, (_, index) => ({ device_code: `D${index}` }));
  assert.deepEqual(model.normalizeDevices(many).errors, ["เครื่อง/อุปกรณ์ที่ซ่อมต้องไม่เกิน 10 รายการ"]);
  assert.deepEqual(model.normalizeDevices(many.slice(0, 10)).errors, []);
  assert.equal(model.MAX_DEVICES, 10);
});

test("a report shows its devices in seq order and tolerates a database that has no devices key", () => {
  const view = model.reportView({ id: "r", cause_kind: "usage", repair_method: "internal", parts: [],
    devices: [{ seq: 2, device_code: "PRT22", symptom_note: null, action_note: "ล้าง", remark: null }, { seq: 1, device_code: "COM05", symptom_note: "จอดับ", action_note: null, remark: "ควรเปลี่ยน" }] });
  assert.deepEqual(plain(view.devices), [
    { seq: 1, code: "COM05", symptom: "จอดับ", action: "", remark: "ควรเปลี่ยน" },
    { seq: 2, code: "PRT22", symptom: "", action: "ล้าง", remark: "" },
  ]);
  assert.deepEqual(model.reportView({ id: "r", cause_kind: "usage", repair_method: "internal" }).devices, [], "no devices key (old database) does not break");
  assert.equal(model.deviceOptionText({ code: "COM05", user_name: "สมชาย", division: "บัญชี" }), "COM05 · สมชาย · บัญชี");
  assert.match(model.deviceOptionText({ code: "COM01", status: "retired" }), /\(ยกเลิกการใช้งานแล้ว\)/);
});

/* ---------- แท็บประวัติการซ่อม (FM02) ---------- */
test("history URLs keep the machine code, and the device list is searched on every word", () => {
  assert.equal(model.historyUrl("COM05"), "#/office?module=repair&view=history&code=COM05");
  assert.equal(model.historyPrintUrl("COM 05/1"), "#/office?module=repair&view=history-print&code=COM+05%2F1");
  const devices = [
    { code: "COM05", user_name: "สมชาย ใจดี", division: "บัญชี", asset_no: "AS-100", cpu_name: "Intel Core i5", cpu_model: "10400" },
    { code: "PRT22", user_name: null, division: "คลังสินค้า", asset_no: null, cpu_name: null, cpu_model: null },
    { code: "ZZ9", in_registry: false },
  ];
  assert.equal(model.filterDevices(devices, "").length, 3);
  assert.deepEqual(model.filterDevices(devices, "com").map((d) => d.code), ["COM05"], "case-insensitive on the code");
  assert.deepEqual(model.filterDevices(devices, "สมชาย บัญชี").map((d) => d.code), ["COM05"], "every word must match");
  assert.deepEqual(model.filterDevices(devices, "สมชาย คลัง").map((d) => d.code), []);
  assert.deepEqual(model.filterDevices(devices, "as-100").map((d) => d.code), ["COM05"], "the asset number is searchable");
  assert.deepEqual(model.filterDevices(devices, "i5 10400").map((d) => d.code), ["COM05"]);
  assert.deepEqual(model.filterDevices(null, "x"), []);
});

test("the FM02 header and rows read the 7 columns in the order the database sends them, with dashes for blanks", () => {
  const header = model.deviceHeader({ code: "COM05", device: { started_on: "2023-04-01", user_name: "สมชาย", division: "บัญชี", cpu_name: "Intel Core i5", cpu_model: "10400", asset_no: "AS-100" } });
  assert.deepEqual(plain(header), { code: "COM05", inRegistry: true, startedOn: "01/04/2566", user: "สมชาย", section: "บัญชี", processor: "Intel Core i5 10400", assetNo: "AS-100" });
  assert.deepEqual(plain(model.deviceHeader({ code: "ZZ9", device: null })), { code: "ZZ9", inRegistry: false, startedOn: "-", user: "-", section: "-", processor: "-", assetNo: "-" }, "a code with history but no register entry shows dashes");
  assert.equal(model.deviceHeader({ code: "C", device: { cpu_name: "Ryzen 5", cpu_model: null } }).processor, "Ryzen 5");
  const rows = model.historyRowsView([
    { source: "request", entry_id: null, request_id: "rid-1", request_status: "it_closed", doc_no: "IT01-26/050", reported_on: "2026-11-02", symptom: "เปิดไม่ติด", action: "เปลี่ยนแหล่งจ่าย", finished_on: "2026-11-03", remark: null, reporter_name: "สมหญิง", revision_count: 0 },
    { source: "import", entry_id: 7, request_id: null, request_status: null, doc_no: "IT01-16/0001", reported_on: "2016-03-05", symptom: "จอเสีย", action: null, finished_on: null, remark: "ควรเปลี่ยน", reporter_name: null, revision_count: 2 },
    { source: "manual", entry_id: 8, doc_no: null, reported_on: null, symptom: null, action: "x", finished_on: null },
  ]);
  assert.deepEqual(rows.map((row) => row.docNo), ["IT01-26/050", "IT01-16/0001", "-"]);
  assert.deepEqual(rows.map((row) => row.reportedOn), ["02/11/2569", "05/03/2559", "-"], "dates are shown in the Buddhist year like the rest of the module");
  assert.deepEqual(rows.map((row) => row.finishedOn), ["03/11/2569", "-", "-"]);
  assert.deepEqual(rows.map((row) => row.editable), [false, true, true], "a request row is edited in its own page, import/manual rows here");
  assert.deepEqual(rows.map((row) => row.sourceLabel), ["ใบในระบบ", "นำเข้าจาก Excel", "ลงย้อนหลัง"]);
  assert.equal(rows[0].requestStatus, "IT ส่งงาน (รอผู้แจ้งยืนยัน)", "a request not yet confirmed by the requester says so");
  assert.equal(model.historyRowsView([{ source: "request", request_id: "r", request_status: "received" }])[0].requestStatus, "");
  assert.equal(rows[1].revisionCount, 2);
  assert.deepEqual(model.historyRowsView(null), []);
});

test("the back-dated history form follows the database rules and sends all eight fields", () => {
  const today = "2026-11-23";
  const rules = (action = "") => model.historyRules({ today: () => today, action: () => action });
  const names = (values) => validate(rules(values.action), values).map((error) => error.name);
  const ok = { ...model.EMPTY_HISTORY_FORM, device_code: "com05", reported_on: "2026-11-01", symptom: "เปิดไม่ติด" };
  assert.deepEqual(names(ok), []);
  assert.deepEqual(names({ ...model.EMPTY_HISTORY_FORM }), ["device_code", "reported_on", "symptom"], "code, report date and symptom-or-action are required");
  assert.deepEqual(names({ ...ok, symptom: "", action: "เปลี่ยนแรม" }), [], "an action alone is enough");
  assert.equal(validate(rules(), { ...ok, symptom: "" })[0].message, "กรุณาระบุอาการเสียหรือการแก้ไขอย่างน้อยหนึ่งอย่าง");
  assert.equal(validate(rules(), { ...ok, reported_on: "2026-11-24" })[0].message, "วันที่แจ้งซ่อมไม่ถูกต้อง (พิมพ์เป็น วว/ดด/ปปปป และต้องไม่เป็นวันในอนาคต)");
  assert.equal(validate(rules(), { ...ok, reported_on: "1989-12-31" })[0].name, "reported_on");
  assert.equal(validate(rules(), { ...ok, reported_on: "2026-02-30" })[0].name, "reported_on", "not a real date");
  assert.equal(validate(rules(), { ...ok, finished_on: "2026-10-31" })[0].message, "วันที่ซ่อมเสร็จไม่ถูกต้อง (พิมพ์เป็น วว/ดด/ปปปป ต้องไม่ก่อนวันที่แจ้งและไม่เป็นวันในอนาคต)");
  assert.equal(validate(rules(), { ...ok, finished_on: "2026-11-24" })[0].name, "finished_on");
  assert.deepEqual(validate(rules(), { ...ok, finished_on: "2026-11-01" }), [], "finished on the same day is fine");
  assert.deepEqual(names({ ...ok, doc_no: "D".repeat(51), remark: "ย".repeat(501), reporter_name: "ช".repeat(201), action: "ก".repeat(2001) }), ["doc_no", "action", "remark", "reporter_name"]);
  assert.deepEqual(plain(model.historyParams({ ...ok, doc_no: " IT01-25/012 ", action: " ", remark: "", reporter_name: " สมชาย ", finished_on: "" })), {
    p_device_code: "COM05", p_doc_no: "IT01-25/012", p_reported_on: "2026-11-01", p_symptom: "เปิดไม่ติด", p_action: null, p_finished_on: null, p_remark: null, p_reporter_name: "สมชาย",
  });
  assert.deepEqual(Object.keys(model.historyUpdateParams(5, ok)), ["p_entry_id", "p_device_code", "p_doc_no", "p_reported_on", "p_symptom", "p_action", "p_finished_on", "p_remark", "p_reporter_name"]);
  assert.equal(model.historyUpdateParams(5, ok).p_entry_id, 5);
  assert.deepEqual(plain(model.historyFormValues({ doc_no: null, reported_on: "2026-11-01", symptom: "ก", action: null, finished_on: null, remark: "ข", reporter_name: "ค" }, "COM05")),
    { doc_no: "", device_code: "COM05", reported_on: "2026-11-01", symptom: "ก", action: "", finished_on: "", remark: "ข", reporter_name: "ค", cost: "" });
});

test("typed dates (dd/mm/yyyy, Buddhist or Christian year) become ISO, and anything that is not a real date is refused", () => {
  const parse = model.parseDateInput;
  // พ.ศ. / ค.ศ.: ปี >= 2400 ถือเป็น พ.ศ.
  assert.equal(parse("05/03/2566"), "2023-03-05");
  assert.equal(parse("05/03/2023"), "2023-03-05");
  assert.equal(parse("5/3/2566"), "2023-03-05", "one-digit day and month");
  assert.equal(parse("01/01/2400"), "1857-01-01", "2400 is the first year read as Buddhist");
  assert.equal(parse("31/12/2399"), "2399-12-31", "2399 is still Christian");
  assert.equal(parse("05/03/1990"), "1990-03-05");
  // ปีอธิกสุรทิน: 2024 = 2567 · 2000 = 2543 อธิกสุรทิน · 1900 = 2443 ไม่ใช่ · 2023 = 2566 ไม่ใช่
  assert.equal(parse("29/02/2024"), "2024-02-29");
  assert.equal(parse("29/02/2567"), "2024-02-29", "the same leap day in the Buddhist year");
  assert.equal(parse("29/02/2543"), "2000-02-29", "2000 is a leap year");
  assert.equal(parse("29/02/2023"), null);
  assert.equal(parse("29/02/2566"), null, "the same non-leap year in the Buddhist era");
  assert.equal(parse("29/02/2443"), null, "1900 is not a leap year");
  // วันที่ไม่จริง
  for (const bad of ["31/04/2566", "31/06/2023", "30/02/2024", "00/01/2566", "01/00/2566", "32/01/2566", "01/13/2566", "31/11/2566"]) assert.equal(parse(bad), null, bad);
  // ตัวคั่น/ช่องว่าง/เลขไทย/พิมพ์ติด/ISO
  assert.equal(parse("  05/03/2566  "), "2023-03-05", "surrounding spaces");
  assert.equal(parse("05 / 03 / 2566"), "2023-03-05", "spaces around the slashes");
  assert.equal(parse("05 03 2566"), "2023-03-05", "spaces as separators");
  assert.equal(parse("05-03-2566"), "2023-03-05");
  assert.equal(parse("05.03.2566"), "2023-03-05");
  assert.equal(parse("๐๕/๐๓/๒๕๖๖"), "2023-03-05", "Thai digits");
  assert.equal(parse("05032566"), "2023-03-05", "eight digits typed together");
  assert.equal(parse("2023-03-05"), "2023-03-05", "ISO from a stored value");
  assert.equal(parse("2023-02-30"), null);
  // ไม่ใช่วันที่
  for (const bad of ["", "   ", "abc", "05/03", "05/03/23", "05/03/202", "05/03/20233", "5/3/566", "0000-01-01", "1/1/0999", "05//2566", "2566", null, undefined]) assert.equal(parse(bad), null, String(bad));
  // ค่าที่อ่านจากช่อง: จริง = ISO · ผิด = ข้อความเดิม (ให้กติกาปฏิเสธ) · ว่าง = ""
  assert.equal(model.normalizeDateField(" 05/03/2566 "), "2023-03-05");
  assert.equal(model.normalizeDateField("31/04/2566"), "31/04/2566");
  assert.equal(model.normalizeDateField("   "), "");
  assert.equal(model.normalizeDateField(undefined), "");
  assert.equal(model.dateInputText("2016-03-05"), "05/03/2559");
  assert.equal(model.dateInputText("31/04/2566"), "31/04/2566", "what the user typed is kept");
  assert.equal(model.dateInputText(""), "");
  assert.equal(model.dateInputText(null), "");
  assert.match(model.DATE_INPUT_HINT, /วว\/ดด\/ปปปป/);
  // ต่อเข้ากติกาของฟอร์ม: พ.ศ./ค.ศ. ที่พิมพ์ผ่าน ส่วนวันอนาคต/วันที่ไม่จริง/ก่อน 1990 ไม่ผ่าน
  const today = "2026-11-23";
  const rules = model.historyRules({ today: () => today });
  const ok = { ...model.EMPTY_HISTORY_FORM, device_code: "COM05", symptom: "x" };
  const errorsFor = (values) => validate(rules, { ...ok, ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, model.normalizeDateField(value)])) }).map((error) => error.name);
  assert.deepEqual(errorsFor({ reported_on: "05/03/2559" }), []);
  assert.deepEqual(errorsFor({ reported_on: "05/03/2016" }), []);
  assert.deepEqual(errorsFor({ reported_on: "24/11/2569" }), ["reported_on"], "tomorrow (Buddhist year) is the future");
  assert.deepEqual(errorsFor({ reported_on: "23/11/2569" }), [], "today is fine");
  assert.deepEqual(errorsFor({ reported_on: "31/12/1989" }), ["reported_on"], "before the 1990 floor");
  assert.deepEqual(errorsFor({ reported_on: "31/04/2566" }), ["reported_on"], "not a real date");
  assert.deepEqual(errorsFor({ reported_on: "สวัสดี" }), ["reported_on"]);
  assert.deepEqual(errorsFor({ reported_on: "05/03/2566", finished_on: "04/03/2566" }), ["finished_on"], "finished before reported");
  assert.deepEqual(errorsFor({ reported_on: "05/03/2566", finished_on: "05/03/2566" }), []);
  assert.deepEqual(errorsFor({ reported_on: "05/03/2566", finished_on: "" }), [], "finished is optional");
  const deviceErrors = (started) => validate(model.deviceRules(), { ...model.EMPTY_DEVICE_FORM, code: "X", started_on: model.normalizeDateField(started) }).map((error) => error.name);
  assert.deepEqual(deviceErrors("01/04/2566"), []);
  assert.deepEqual(deviceErrors(""), []);
  assert.deepEqual(deviceErrors("30/02/2566"), ["started_on"]);
});

test("the revisions view shows each earlier version with dashes for blanks and the reason", () => {
  const data = { entry: { id: 7 }, revisions: [
    { revision_no: 1, change_kind: "update", snapshot: { doc_no: "IT01-16/0001", device_code: "COM05", reported_on: "2016-03-05", symptom: "จอเสีย", action: null, finished_on: null, remark: null, reporter_name: "สมชาย" }, changed_by_full_name: "สุริยา", reason: null, created_at: "2026-11-23T03:00:00Z" },
    { revision_no: 2, change_kind: "void", snapshot: { doc_no: "IT01-16/0001", device_code: "COM05", reported_on: "2016-03-05", symptom: "จอเสีย", action: "x", finished_on: "2016-03-06" }, changed_by_full_name: "สุริยา", reason: "ลงผิดเครื่อง", created_at: "2026-11-23T04:00:00Z" },
  ] };
  const view = model.revisionsView(data);
  assert.deepEqual(view.map((revision) => [revision.no, revision.kindLabel, revision.reason]), [[1, "แก้ไข", ""], [2, "ยกเลิกรายการ", "ลงผิดเครื่อง"]]);
  assert.deepEqual(view[0].fields.map((field) => [field.label, field.value]), [
    ["เลขที่ใบแจ้งซ่อม", "IT01-16/0001"], ["รหัสเครื่อง", "COM05"], ["วันที่แจ้ง", "05/03/2559"], ["อาการเสีย", "จอเสีย"], ["การแก้ไข", "-"], ["ซ่อมเสร็จ", "-"], ["ข้อเสนอแนะ", "-"], ["ผู้แจ้ง", "สมชาย"],
  ]);
  assert.equal(view[1].fields[5].value, "06/03/2559");
  assert.deepEqual(model.revisionsView(null), []);
});

test("the device register form sends every field every time (the database clears what is not sent)", () => {
  const device = { code: "COM05", kind: "laptop", user_name: "สมชาย", division: "บัญชี", cpu_name: "Intel", cpu_model: "10400", started_on: "2023-04-01", asset_no: "AS-1", status: "retired", note: "เก่า" };
  const values = model.deviceFormValues(device);
  assert.deepEqual(plain(values), { code: "COM05", kind: "laptop", user_name: "สมชาย", division: "บัญชี", cpu_name: "Intel", cpu_model: "10400", started_on: "2023-04-01", asset_no: "AS-1", status: "retired", note: "เก่า" }, "edit loads the full current values");
  assert.deepEqual(plain(model.deviceParams(values)), {
    p_code: "COM05", p_kind: "laptop", p_user_name: "สมชาย", p_division: "บัญชี", p_cpu_name: "Intel", p_cpu_model: "10400", p_started_on: "2023-04-01", p_asset_no: "AS-1", p_status: "retired", p_note: "เก่า",
  });
  const sparse = model.deviceParams({ code: " prt22 ", kind: "printer", user_name: " ", status: "active" });
  assert.deepEqual(Object.keys(sparse).sort(), ["p_asset_no", "p_code", "p_cpu_model", "p_cpu_name", "p_division", "p_kind", "p_note", "p_started_on", "p_status", "p_user_name"], "all ten fields are always present");
  assert.equal(sparse.p_code, "PRT22");
  assert.equal(sparse.p_user_name, null, "a blank field is sent as null on purpose (clears it)");
  assert.equal(sparse.p_status, "active");
  assert.deepEqual(plain(model.deviceFormValues(null)), { code: "", kind: "other", user_name: "", division: "", cpu_name: "", cpu_model: "", started_on: "", asset_no: "", status: "active", note: "" });
  const check = (values, isNew = true) => validate(model.deviceRules({ isNew }), values).map((error) => error.name);
  assert.deepEqual(check({ ...model.EMPTY_DEVICE_FORM }), ["code"]);
  assert.deepEqual(check({ ...model.EMPTY_DEVICE_FORM }, false), [], "an existing machine's code is not editable so it is not checked");
  assert.deepEqual(check({ ...model.EMPTY_DEVICE_FORM, code: "X", kind: "bogus", status: "bogus", started_on: "2101-01-01" }), ["kind", "started_on", "status"]);
  assert.deepEqual(check({ ...model.EMPTY_DEVICE_FORM, code: "X", user_name: "ก".repeat(201), division: "ก".repeat(201), cpu_name: "ก".repeat(201), cpu_model: "ก".repeat(201), asset_no: "ก".repeat(101), note: "ก".repeat(1001) }), ["user_name", "division", "cpu_name", "cpu_model", "asset_no", "note"]);
  assert.deepEqual(model.DEVICE_KINDS.map((kind) => kind.value), ["computer", "laptop", "monitor", "printer", "ups", "other"]);
  assert.equal(model.deviceKindLabel("ups"), "UPS");
  assert.equal(model.deviceStatusLabel("retired"), "ยกเลิกการใช้งาน");
});

/* ---------- หัวหน้า IT (ดูอย่างเดียว) + เวลาทำงาน (สเปก it-approver-worktime 26/11/2026) ---------- */
test("the IT head (is_it_viewer) sees the approvals and IT-work tabs read-only, never settings; an old database (no key) behaves as before", () => {
  const keys = (role) => model.visibleTabs(role).map((tab) => tab.key);
  assert.ok(keys({ is_it_viewer: true }).includes("approvals"), "approves the requests an IT-step approver raised himself");
  assert.ok(keys({ is_it_viewer: true }).includes("it"));
  assert.ok(!keys({ is_it_viewer: true }).includes("settings"), "viewer is not an admin");
  assert.deepEqual(keys({ is_it_viewer: false }), ["mine"]);
  assert.deepEqual(keys({ is_it_approver: true }), keys({ is_it_approver: true, is_it_viewer: undefined }), "no key = old database = same as before");
  assert.equal(model.isItViewer({ is_it_viewer: true }), true);
  assert.equal(model.isItViewer({}), false);
  assert.equal(model.isItViewer(null), false);
  assert.equal(model.canSeeAllOrders({ is_it_viewer: true }), true);
  assert.equal(model.canSeeAllOrders({ is_dept_approver: true }), false);
  assert.equal(model.canApprove({ is_it_viewer: true }), true);
  assert.equal(model.canApprove({}), false);
  // ผู้ดูแลระบบ (can_view_all จากฐานข้อมูล) เห็นแท็บ "งาน IT" แบบดูอย่างเดียว · ไม่ได้แท็บรออนุมัติ/ตั้งค่า · ฐานข้อมูลเก่าไม่มีคีย์ = เหมือนเดิม
  assert.equal(model.canSeeAllOrders({ can_view_all: true }), true);
  assert.equal(model.canSeeAllOrders({ can_view_all: false }), false);
  assert.equal(model.canSeeAllOrders({ can_view_all: "true" }), false, "only a real true counts");
  assert.deepEqual(keys({ can_view_all: true }), ["mine", "it"]);
  assert.equal(model.canApprove({ can_view_all: true }), false, "viewing everything gives no approval tab");
  assert.equal(model.canViewHistory({ can_view_all: true }), false, "an admin outside the IT team does not get the repair history tab");
  assert.equal(model.canViewHistory({ is_it_viewer: true }), true);
});

test("staffRoleText names the IT head role, and the viewer flag is only offered when the database list carries it", () => {
  assert.equal(model.staffRoleText({ is_it_viewer: true }), "หัวหน้า IT (ดูอย่างเดียว)");
  assert.equal(model.staffRoleText({ is_it_admin: true, is_it_approver: true, is_it_viewer: false }), "ผู้ดูแลงาน IT · ผู้อนุมัติขั้น IT");
  assert.equal(model.VIEWER_LABEL, "หัวหน้า IT (ดูอย่างเดียว)");
  assert.equal(model.staffSupportsViewer([{ employee_no: "A", is_it_admin: true }]), false, "old database list: no column");
  assert.equal(model.staffSupportsViewer([{ employee_no: "A", is_it_admin: true, is_it_viewer: false }]), true);
  assert.equal(model.staffSupportsViewer([]), false);
  assert.equal(model.staffSupportsViewer(undefined), false);
});

test("a viewer in an IT-approver request counts as both steps in the confirm text (same as the approver)", () => {
  const detail = { approvals: { dept: null, it_mgr: null } };
  assert.match(model.confirmMessageFor("approve", detail, { is_it_viewer: true }), /ทั้งขั้นแผนกและขั้น IT/);
  assert.doesNotMatch(model.confirmMessageFor("approve", detail, {}), /ทั้งขั้นแผนกและขั้น IT/);
});

test("work minutes show as days (8 working hours) / hours / minutes; missing, null or garbage shows nothing", () => {
  assert.equal(model.formatWorkMinutes(0), "0 นาที");
  assert.equal(model.formatWorkMinutes(45), "0 วัน 0 ชม. 45 นาที");
  assert.equal(model.formatWorkMinutes(660), "1 วัน 3 ชม. 0 นาที", "11 working hours = 1 day 3 hours");
  assert.equal(model.formatWorkMinutes(480), "1 วัน 0 ชม. 0 นาที");
  assert.equal(model.formatWorkMinutes(479), "0 วัน 7 ชม. 59 นาที");
  assert.equal(model.formatWorkMinutes(2 * 480 + 5 * 60 + 7), "2 วัน 5 ชม. 7 นาที");
  for (const bad of [null, undefined, "", "660", -1, Number.NaN, {}]) assert.equal(model.formatWorkMinutes(bad), "", String(bad));
  assert.equal(model.workTimeText({ status: "it_closed", work_minutes: 660 }), "ใช้เวลาทำงาน 1 วัน 3 ชม. 0 นาที");
  assert.equal(model.workTimeText({ status: "received", work_minutes: 0 }), "ใช้เวลาทำงาน 0 นาที");
  // กลับมาทำใหม่หลังขอแก้ไข/ยังไม่จบ: มี work_minutes ของรอบก่อนแต่ห้ามแสดง
  for (const status of ["in_progress", "approved", "pending_dept", "pending_it", "need_info", "cancelled", "rejected", undefined]) {
    assert.equal(model.workTimeText({ status, work_minutes: 660 }), "", String(status));
    assert.equal(model.showsWorkTime({ status }), false, String(status));
  }
  assert.equal(model.showsWorkTime({ status: "it_closed" }), true);
  assert.equal(model.showsWorkTime({ status: "received" }), true);
  assert.equal(model.workTimeText({ work_minutes: null }), "");
  assert.equal(model.workTimeText({}), "");
  assert.equal(model.workTimeText(null), "");
  // workDuration: ส่งงาน/จบงาน + work_minutes = เวลาจากเซิร์ฟเวอร์ · สถานะอื่น = คำนวณแบบเดิมจากเวลาเริ่ม/เสร็จ
  const times = { started: { at: "2026-11-02T01:00:00Z" }, completed: { at: "2026-11-02T03:00:00Z" } };
  assert.deepEqual(model.workDuration({ status: "it_closed", work_minutes: 660, ...times }), { text: "1 วัน 3 ชม. 0 นาที", note: model.WORK_TIME_NOTE });
  assert.equal(model.workDuration({ status: "in_progress", work_minutes: 660, ...times }).note, "", "กลับมาทำใหม่ใช้แบบเดิม ไม่ใช้ work_minutes");
  assert.notEqual(model.workDuration({ status: "in_progress", work_minutes: 660, ...times }).text, "1 วัน 3 ชม. 0 นาที");
  assert.equal(model.workDuration({ status: "in_progress", work_minutes: 660 }), null);
  assert.match(model.WORK_TIME_NOTE, /จ\.–ส\..*ไม่นับวันอาทิตย์.*วันหยุดบริษัท.*ช่วงรอผู้แจ้งตอบ/);
});

test("the IT head reads the repair history (read-only): tab and print are allowed but editing is admin only", () => {
  assert.equal(model.canViewHistory({ is_it_viewer: true }), true);
  assert.equal(model.canEditHistory({ is_it_viewer: true }), false);
  assert.ok(model.visibleTabs({ is_it_viewer: true }).some((tab) => tab.key === "history"));
  assert.equal(model.viewAllowed("history-print", { is_it_viewer: true }), true);
  assert.equal(model.viewAllowed("history-print", {}), false);
});

/* ---------- ฟอร์มส่งงาน: เติมรายการเครื่องจากที่ผู้แจ้งระบุ + ไฟล์ผลงานของ IT ---------- */
const seedView = (detail) => { const seeds = model.completionDeviceSeeds(detail); return { source: seeds.source, rows: plain(seeds.rows).map((row) => [row.device_code, row.hint]) }; };

test("the send form is seeded with every device the requester ticked that has a code, plus a labelled blank row for each one without a code", () => {
  const picked = { asset_code: "COM24", host_code: "COM24", devices: [
    { seq: 1, type_code: "COMPUTER", device_code: "COM24", from_register: true, note: null },
    { seq: 2, type_code: "MONITOR", device_code: "mnt53", from_register: true, note: null },
    { seq: 3, type_code: "MOUSE", device_code: null, from_register: false, note: null },
    { seq: 4, type_code: "OTHER", device_code: null, from_register: false, note: "เครื่องสแกน" },
  ] };
  assert.deepEqual(seedView(picked), { source: "request", rows: [
    ["COM24", "จากที่ผู้แจ้งระบุ · คอมพิวเตอร์"], ["MNT53", "จากที่ผู้แจ้งระบุ · หน้าจอ"],
    ["", "ผู้แจ้งเลือก เมาส์ แต่ไม่ได้ระบุรหัส"], ["", "ผู้แจ้งเลือก อื่นๆ (เครื่องสแกน) แต่ไม่ได้ระบุรหัส"],
  ] });
  // ฐานข้อมูลที่ยังไม่ส่ง hint ใด ๆ มา = ไม่พัง · แถวที่ได้ไม่มีฟิลด์เกินจากสี่ช่องของฟอร์ม + hint
  assert.deepEqual(Object.keys(model.completionDeviceSeeds(picked).rows[0]).sort(), ["action_note", "device_code", "hint", "remark", "symptom_note"]);
});

test("a request with no ticked devices starts from its main machine: host_code of a new request, asset_code of an old one", () => {
  assert.deepEqual(seedView({ asset_code: "COM24", host_code: "COM24", devices: [] }), { source: "request", rows: [["COM24", "จากที่ผู้แจ้งระบุ · เครื่องที่ผู้แจ้งเลือก"]] });
  assert.deepEqual(seedView({ asset_code: " pc-001 ", host_code: null, devices: [] }), { source: "request", rows: [["PC-001", "จากที่ผู้แจ้งระบุ · รหัสเครื่องที่ผู้แจ้งกรอก"]] });
  assert.deepEqual(seedView({ asset_code: "PC-001" }), { source: "request", rows: [["PC-001", "จากที่ผู้แจ้งระบุ · รหัสเครื่องที่ผู้แจ้งกรอก"]] }, "a response without the new keys");
  assert.deepEqual(seedView({ asset_code: null, host_code: null, devices: [] }), { source: "", rows: [] }, "nothing to seed = the page keeps its one blank row");
  assert.deepEqual(seedView(null), { source: "", rows: [] });
  // ผู้แจ้งติ๊กแต่จอที่ไม่มีรหัส: ไม่เติมรหัสคอมที่ไม่ได้เสีย ได้แถวว่างของจอแทน
  assert.deepEqual(seedView({ asset_code: "COM24", host_code: "COM24", devices: [{ seq: 1, type_code: "MONITOR", device_code: null, note: null }] }), { source: "request", rows: [["", "ผู้แจ้งเลือก หน้าจอ แต่ไม่ได้ระบุรหัส"]] });
});

test("after a rework the send form starts from the machines of the last delivery, and falls back to the request when that delivery listed none", () => {
  const base = { asset_code: "PC-001", host_code: null, devices: [] };
  const withReport = (devices) => ({ ...base, repair_report: { id: "r1", devices }, repair_reports: [{ id: "r1", devices }] });
  assert.deepEqual(seedView(withReport([{ seq: 2, device_code: "MNT53" }, { seq: 1, device_code: "com24" }])), { source: "previous", rows: [["COM24", "จากการส่งงานครั้งก่อน"], ["MNT53", "จากการส่งงานครั้งก่อน"]] }, "the report view sorts by seq, then upper-cases");
  assert.deepEqual(seedView(withReport([])), { source: "request", rows: [["PC-001", "จากที่ผู้แจ้งระบุ · รหัสเครื่องที่ผู้แจ้งกรอก"]] }, "a delivery without machines changes nothing");
  assert.deepEqual(seedView({ ...base, repair_report: { id: "r1" } }), { source: "request", rows: [["PC-001", "จากที่ผู้แจ้งระบุ · รหัสเครื่องที่ผู้แจ้งกรอก"]] }, "an old report row without the devices key");
});

test("seeded rows never repeat a code and never exceed the machine limit", () => {
  const many = { host_code: "COM1", devices: Array.from({ length: 14 }, (_, index) => ({ seq: index + 1, type_code: "MONITOR", device_code: `MNT${index + 1}`, note: null })) };
  assert.equal(model.completionDeviceSeeds(many).rows.length, model.MAX_DEVICES);
  assert.deepEqual(seedView({ devices: [{ seq: 1, type_code: "MONITOR", device_code: "mnt1" }, { seq: 2, type_code: "MONITOR", device_code: "MNT1" }] }).rows, [["MNT1", "จากที่ผู้แจ้งระบุ · หน้าจอ"]]);
  // แถวที่เติมให้ผ่าน normalizeDevices ได้ทันที: แถวรหัสว่างที่ IT ไม่ได้กรอกถูกข้าม ไม่ทำให้ส่งงานไม่ผ่าน
  const seeded = model.completionDeviceSeeds({ host_code: "COM1", devices: [{ seq: 1, type_code: "COMPUTER", device_code: "COM1" }, { seq: 2, type_code: "MOUSE", device_code: null }] });
  const checked = model.normalizeDevices(seeded.rows);
  assert.deepEqual(checked.errors, []);
  assert.deepEqual(plain(checked.rows).map((row) => row.device_code), ["COM1", ""]);
  assert.equal(checked.filled, 1);
  assert.ok(!("hint" in checked.rows[0]), "the hint is never sent to the database");
  assert.equal(model.completionSeedNote("request"), "เติมรหัสเครื่องให้จากที่ผู้แจ้งระบุตอนแจ้งซ่อมแล้ว · แก้ เพิ่ม หรือลบได้");
  assert.equal(model.completionSeedNote("previous"), "เติมรหัสเครื่องให้จากการส่งงานครั้งก่อนแล้ว · แก้ เพิ่ม หรือลบได้");
  assert.equal(model.completionSeedNote(""), "");
});

test("result files of the IT delivery: read per report, joined into the gallery list once, and tolerated when the database has no such key", () => {
  const f0 = { id: "f0", file_name: "ก่อน.jpg", mime_type: "image/jpeg", size_bytes: 10, storage_path: "p/f0.jpg", bucket: "itrp-files" };
  const f1 = { id: "f1", file_name: "หลัง.jpg", mime_type: "image/jpeg", size_bytes: 20, storage_path: "p/f1.jpg", bucket: "itrp-files" };
  const detail = { attachments: [{ id: "a1" }], comments: [], repair_report: { id: "r2", attachments: [f1] }, repair_reports: [{ id: "r1", attachments: [f0] }, { id: "r2", attachments: [f1] }] };
  assert.deepEqual(model.allFiles(detail).map((file) => file.id), ["a1", "f0", "f1"], "the latest report is in both keys but its file is listed once");
  assert.deepEqual(model.reportFiles(detail.repair_report).map((file) => file.id), ["f1"]);
  assert.deepEqual(model.reportFiles({ id: "r9" }), [], "an older database without the key");
  assert.deepEqual(model.reportFiles(null), []);
  assert.deepEqual(model.allFiles({ attachments: [], comments: [], repair_report: { id: "r9" }, repair_reports: [{ id: "r9" }] }), []);
  assert.deepEqual(model.reportView(detail.repair_report).files.map((file) => file.id), ["f1"]);
  assert.deepEqual(model.reportView({ id: "r9" }).files, []);
});

test("an upload that fails for a result file explains the 30 minute window that starts at delivery", () => {
  const forbidden = { statusCode: "403", message: "new row violates row-level security policy" };
  assert.match(model.describeUploadError(forbidden, { report: true }).message, /30 นาทีหลังส่งงาน.*ผู้แจ้งตอบรับ\/ขอแก้ไขงาน/);
  assert.match(model.describeUploadError(forbidden).message, /30 นาที\) หรือมีผู้อนุมัติใบนี้แล้ว/, "the filing-time wording is unchanged");
  assert.match(model.describeUploadError({ statusCode: "413", message: "too large" }, { report: true }).message, /20 MB/);
});

/* ---------- ค่าใช้จ่าย (แดชบอร์ด/ต้นทุนซ่อม) ---------- */
test("cost fields: supported only when my_role carries can_view_dashboard, money text rules, baht format", () => {
  assert.equal(model.costSupported({ can_view_dashboard: false }), true, "false still means the migration is applied");
  assert.equal(model.costSupported({}), false);
  assert.equal(model.costSupported(null), false);
  for (const ok of ["", " ", "0", "12", "1,200.5", "99999999.99", "0.00"]) assert.equal(model.isMoneyText(ok), true, ok);
  for (const bad of ["-1", "1.234", "abc", "100000000", "1e3"]) assert.equal(model.isMoneyText(bad), false, bad);
  assert.equal(model.formatBaht(1234.5), "฿1,234.50");
  assert.equal(model.formatBaht(null), "");
  assert.equal(model.formatBaht(0), "฿0.00");
});

test("complete params send p_service_cost only when filled; history add/update send p_cost / p_clear_cost per the contract", () => {
  const base = { cause: "x", cause_kind: "usage", repair_method: "internal", repair_action: "y" };
  assert.ok(!("p_service_cost" in model.completeParams("r1", base, [], [])));
  assert.ok(!("p_service_cost" in model.completeParams("r1", { ...base, service_cost: "  " }, [], [])));
  assert.equal(model.completeParams("r1", { ...base, service_cost: "1,500" }, [], []).p_service_cost, 1500);
  const rules = model.completeRules({ method: () => "internal", cause: () => "usage", devices: () => [] });
  const rule = rules.find((item) => item.name === "service_cost");
  assert.ok(rule, "service_cost rule exists");
  assert.equal(rule.check("-3"), false);
  assert.equal(rule.check(""), true);
  // ประวัติ: เพิ่ม
  const form = { device_code: "com01", reported_on: "2026-01-02", symptom: "เสีย", cost: "" };
  assert.ok(!("p_cost" in model.historyAddParams(form)));
  assert.equal(model.historyAddParams({ ...form, cost: "250" }).p_cost, 250);
  // ประวัติ: แก้ — ไม่แตะ = ไม่ส่งอะไร · เปลี่ยน = p_cost · ล้าง (เดิมมีค่า) = p_clear_cost · เดิมไม่มีค่าและยังว่าง = ไม่ส่ง · ไม่มีช่อง = ไม่ส่งเลย
  const same = model.historyUpdateParams(7, { ...form, cost: "250" }, { originalCost: 250 });
  assert.ok(!("p_cost" in same) && !("p_clear_cost" in same));
  assert.equal(model.historyUpdateParams(7, { ...form, cost: "300" }, { originalCost: 250 }).p_cost, 300);
  const cleared = model.historyUpdateParams(7, form, { originalCost: 250 });
  assert.equal(cleared.p_clear_cost, true);
  assert.ok(!("p_cost" in cleared));
  const untouched = model.historyUpdateParams(7, form, { originalCost: null });
  assert.ok(!("p_cost" in untouched) && !("p_clear_cost" in untouched));
  const noField = model.historyUpdateParams(7, form, { originalCost: 250, costField: false });
  assert.ok(!("p_cost" in noField) && !("p_clear_cost" in noField));
});

test("report costs and history cost shares: per-device split matches the dashboard (cost / cost_devices)", () => {
  assert.equal(model.reportCosts({}), null, "old database: no cost keys");
  assert.equal(model.reportCosts({ service_cost: null, parts_cost: 0, total_cost: 0 }), null, "no money at all: nothing drawn");
  const costs = model.reportCosts({ service_cost: 500, parts_cost: 250.5, total_cost: 750.5 });
  assert.equal(costs.totalText, "฿750.50");
  assert.equal(costs.serviceText, "฿500.00");
  assert.equal(costs.partsText, "฿250.50");
  const rows = model.historyRowsView([{ cost: 100, cost_devices: 2 }, { cost: 50 }, { cost: null }]);
  assert.deepEqual(rows.map((row) => row.costShare), [50, 50, null]);
  assert.equal(model.historyTotalCost(rows), 100);
  assert.equal(model.historyTotalCost(model.historyRowsView([{ cost: null }])), null);
  assert.equal(model.historyFormValues({ cost: 12.5, device_code: "COM01" }, "COM01").cost, "12.5");
  assert.equal(model.historyFormValues({ cost: null }, "COM01").cost, "");
});

/* ---------- ลิงก์รหัสเครื่อง → แดชบอร์ด (2.16) ---------- */
test("device dashboard link: custom range from 2016-01-01 to today, code normalised and encoded, over-long codes give no link", () => {
  assert.equal(model.deviceDashboardUrl("com05", "2026-12-04"), "#/office?module=repair&view=dashboard&range=custom&from=2016-01-01&to=2026-12-04&device=COM05");
  assert.equal(model.deviceDashboardUrl("A/B C", "2026-12-04"), "#/office?module=repair&view=dashboard&range=custom&from=2016-01-01&to=2026-12-04&device=A%2FB+C");
  assert.equal(model.deviceDashboardUrl("", "2026-12-04"), "");
  assert.equal(model.deviceDashboardUrl("X".repeat(51), "2026-12-04"), "");
});

test("device dashboard range: the real validator accepts it, and when the span grows past 15 years the start moves forward by whole years until it passes", () => {
  const od = require("../../modules/office-dashboard.js");
  assert.equal(od.validateCustom("2016-01-01", "2026-12-04"), null, "the owner's range passes the existing rule");
  assert.equal(od.readRange(new URLSearchParams("range=custom&from=2016-01-01&to=2026-12-04"), "2026-12-04").bucket, "year", "this rule gives yearly points");
  assert.deepEqual(model.deviceDashboardRange("2026-12-04", od.validateCustom), { from: "2016-01-01", to: "2026-12-04" });
  const late = model.deviceDashboardRange("2033-06-01", od.validateCustom);
  assert.equal(od.validateCustom(late.from, late.to), null);
  assert.ok(late.from > "2016-01-01" && late.from.endsWith("-01-01"));
  assert.equal(model.deviceDashboardRange("2026-12-04").from, "2016-01-01", "no validator = fixed start");
});

test("looksLikeDeviceCode: a code from an old request's name field is a link target; a name with spaces or without digits is not", () => {
  for (const code of ["AP2026001", "COM05", "MNT-27", "UPS/09", " pc-001 "]) assert.equal(model.looksLikeDeviceCode(code), true, code);
  for (const text of ["Dell OptiPlex", "เครื่องบัญชี", "Laptop", "", null, "A", "COM 05", "X".repeat(31) + "1"]) assert.equal(model.looksLikeDeviceCode(text), false, String(text));
});
