// โมดูล NCR (QA02-FM01 Rev.00) ของ Pilot Web — Phase 1
//
// ใบรายงานผลิตภัณฑ์ที่ไม่เป็นไปตามข้อกำหนดมี workflow ของตัวเองในตาราง ncr_* (ไม่ใช่ requests)
// ดู supabase/migrations/20261002020000_ncr_phase1.sql:
//   ส่วนที่ 1 ออก NCR (พนักงานทุกคน) -> ส่วนที่ 2 ผจก.โรงงานพิจารณา (ระบุผู้ตอบของแต่ละแผนกได้ ไม่บังคับ)
//   -> ส่วนที่ 3 พนักงานหรือหัวหน้าของแผนกที่รับผิดชอบตอบ (ระบุแล้วตอบได้เฉพาะคนนั้น)
//   -> ส่วนที่ 4 QA ติดตามผล -> ลงนาม ผจก.QA -> ผจก.โรงงาน -> ผจก.ทั่วไป -> ปิด
// การ์ด "NCR/CAR" ในหน้าสร้างคำร้องเปิดฟอร์ม NCR นี้แทนฟอร์มคำร้องทั่วไป ทะเบียน NCR แสดงในหน้า NCR ของศูนย์คำร้อง
// (renderCenterList) ที่เดียว ลิงก์ #/ncr พาไปที่นั่น (app.js) ยกเว้นโหมดทดสอบที่ไม่มีหน้าคำร้องจึงใช้หน้าทะเบียนของไฟล์นี้
// รายละเอียดอยู่ที่ #/ncr?id=<uuid> (app.js เรียกผ่าน pages.ncr)
// ฟอร์มความสูญเสีย/ผลดำเนินการ/ยืนยันยอด (modules/ncr-loss-form.js, ncr-costs.js) ใช้เหมือนกันทั้งโหมดทดสอบและข้อมูลจริง
//
// ไฟล์นี้โหลดก่อน app.js (ดู index.html) — ฟังก์ชันข้างในเรียก helper ของ app.js (sb, state, shell,
// bindShell, loadingShell, escapeHtml, formatDate, showToast, friendlyError, setFormBusy,
// confirmDialog, loadEmployeeDirectory, personName, DEPT_MANAGER_ROLE_CODES) ได้เพราะถูกเรียกหลัง app.js โหลดเสร็จ
// การคำนวณสิทธิ์ในไฟล์นี้ใช้ตัดสินว่าจะแสดงฟอร์มไหนเท่านั้น RPC ในฐานข้อมูลเป็นตัวบังคับสิทธิ์จริง
//
// CAR (MR04-FM01) ยังเป็นคำร้องทั่วไปจนถึง Phase 2 — คู่กับฝั่ง Next.js: src/lib/request-modules/module-ncr.ts
(function registerNcrCarModule() {
  const STATUS_LABELS = {
    awaiting_disposition: "รอผู้จัดการโรงงานพิจารณา",
    awaiting_response: "รอแผนกตอบ",
    awaiting_followup: "รอ QA ติดตามผล",
    awaiting_signoff: "รอลงนามปิด",
    awaiting_info: "รอข้อมูลเพิ่มเติม",
    closed: "ปิดแล้ว",
    cancelled: "ยกเลิก",
  };
  const OPEN_STATUSES = ["awaiting_disposition", "awaiting_response", "awaiting_followup", "awaiting_signoff", "awaiting_info"];
  // แหล่งที่พบตามช่องของใบ QA02-FM01: ไทยก่อน คำบนฟอร์มกระดาษในวงเล็บ
  const SOURCES = { incoming: "รับเข้า (In-Coming)", in_process: "ระหว่างผลิต (In-Process)", final_fg: "สินค้าสำเร็จรูป (Final FG)", customer_reject: "ลูกค้าตีกลับ (Reject from Customer)", other: "อื่น ๆ" };
  const UNITS = ["ชุด", "ชิ้น", "เซต", "ม้วน", "เส้น", "กก.", "ท่อน", "เมตร", "ลูก", "ใบ", "รายการ"];
  const DISPOSITIONS = { return: "ส่งคืนพ่อค้า", accept: "ยอมรับใช้สภาพตามนั้น", reproduce: "ผลิตเพิ่มตามจำนวนที่ขาด", exchange: "แลกเปลี่ยน", repair: "ซ่อมแซม", sort: "คัดแยก", scrap: "ทิ้ง / ทำลาย", sell: "จำหน่าย", other: "อื่น ๆ" };
  const CAUSES = { man: "บุคลากร", machine: "เครื่องจักร", material: "วัตถุดิบ", method: "วิธีการ", measure: "การวัด", environment: "สิ่งแวดล้อม", other: "อื่น ๆ" };
  const LOSS_TYPES = { scrap: "ของเสีย/ทิ้ง", material: "ต้นทุนวัตถุดิบ", repair: "ค่าซ่อม (Repair)", rework: "ค่าแก้ไขงาน (Rework)", sort: "ค่าแรงคัดแยก", reproduce: "ผลิตทดแทน", logistics: "ขนส่ง/ส่งคืน", claim: "เคลม/ส่วนลดลูกค้า", downtime: "เครื่องหยุด/รอ", other: "อื่น ๆ" };
  const OTHER_LOSS_NOTE_MIN = 5;
  // เหตุผลที่ยกเลิกรายการความสูญเสีย: ตรงกับ app_ncr_void_loss (3–500) · ยกเลิกทั้งใบ (app_ncr_cancel) ต้อง 5 ตัวอักษร ตาม INVALID_REASON
  const VOID_REASON_MIN = 3;
  const VOID_REASON_MAX = 500;
  // รอข้อมูลเพิ่มเติมใช้ป้าย "?" แบบเดียวกับ "ขอข้อมูลเพิ่ม" ของคำร้อง ไม่ใช่นาฬิกา
  const STATUS_BADGE_CLASS = { closed: "completed", cancelled: "cancelled", awaiting_info: "more_info" };

  const ERROR_MESSAGES = {
    NCR_NOT_FOUND: "ไม่พบ NCR นี้ หรือคุณไม่มีสิทธิ์เปิดดู",
    NCR_RETURN_NOTE_REQUIRED: "กรุณาระบุเหตุผลที่ส่งกลับให้แผนกแก้ไขคำตอบ",
    NCR_LOCKED: "NCR นี้ปิดหรือยกเลิกแล้ว แก้ไขไม่ได้",
    NCR_EDIT_REASON_REQUIRED: "กรุณาระบุเหตุผลการแก้ไข อย่างน้อย 3 ตัวอักษร",
    NCR_EDIT_NO_CHANGE: "ไม่มีช่องไหนเปลี่ยนจากค่าเดิม",
    NCR_EDIT_CONFLICT: "มีผู้อื่นแก้ NCR ใบนี้ไปแล้ว กรุณาโหลดหน้าใหม่แล้วแก้ไขอีกครั้ง",
    NCR_EDIT_NOT_AVAILABLE: "ส่วนนี้ยังแก้ไขไม่ได้ในสถานะปัจจุบัน ให้ใช้ฟอร์มของขั้นตอนตามปกติ",
    NCR_EDIT_PREVENTION_REQUIRED: "ลบแนวทางป้องกันไม่ได้ เพราะ QA ปิดประเด็นไปแล้ว",
    OUTCOME_EXCEEDS_LOT: "ผลดำเนินการจริงที่บันทึกไว้เกินจำนวนทั้งหมดที่แก้ กรุณาแก้ผลดำเนินการให้ตรงก่อน หรือใส่จำนวนทั้งหมดให้ไม่ต่ำกว่าผลดำเนินการ",
    LOSS_ESTIMATE_ONLY: "ผู้ตอบใส่และแก้ได้เฉพาะยอดประมาณการ ยืนยันยอดโดยผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน ผู้จัดการทั่วไป หรือผู้จัดการ/ผู้ช่วยผู้จัดการแผนก QA",
    INVALID_PRODUCT_NAME: "กรุณากรอกชื่อสินค้า/วัตถุดิบ 2–300 ตัวอักษร",
    INVALID_NCR_DESCRIPTION: "รายละเอียดปัญหาต้องมี 10–5,000 ตัวอักษร",
    INVALID_QUANTITY: "จำนวนไม่ถูกต้อง: จำนวนทั้งหมดและที่พบปัญหาต้องมากกว่า 0 และจำนวนสุ่ม/พบปัญหา/ส่งคืนต้องไม่เกินจำนวนทั้งหมด",
    INVALID_UNIT: "กรุณาเลือกหน่วย",
    INVALID_SOURCE: "กรุณาเลือกแหล่งที่พบ",
    INVALID_DEFECT_TYPE: "กรุณาเลือกประเภทข้อบกพร่อง",
    INVALID_DISPOSITION: "กรุณาเลือกวิธีจัดการอย่างน้อย 1 ข้อ",
    INVALID_RESPONSIBILITIES: "กรุณาเลือกแผนกที่รับผิดชอบอย่างน้อย 1 แผนก (ไม่เกิน 10 แผนก)",
    INVALID_RESPONDER: "ผู้ตอบที่เลือกไม่ถูกต้อง ต้องเป็นพนักงานหรือหัวหน้าที่ยังใช้งานอยู่ในแผนกนั้น และระบุได้แผนกละ 1 คน",
    INVALID_CAUSES: "กรุณาเลือกสาเหตุ (4M) อย่างน้อย 1 ข้อ",
    INVALID_ROOT_CAUSE: "กรุณาระบุสาเหตุของปัญหา",
    INVALID_CORRECTION: "กรุณาระบุแนวทางการแก้ไขปัญหา",
    INVALID_PREVENTION: "แนวทางการป้องกันไม่ให้เกิดซ้ำต้องมี 5–5,000 ตัวอักษร",
    NCR_PREVENTION_ALREADY_SUBMITTED: "ส่งแนวทางการป้องกันไม่ให้เกิดซ้ำไปแล้ว ถ้าต้องแก้ไข ให้ QA ส่งกลับให้แผนกแก้ไขคำตอบ",
    NCR_PREVENTION_REQUIRED: "ยังปิดประเด็นไม่ได้ แผนกที่รับผิดชอบยังไม่ได้ส่งแนวทางการป้องกันไม่ให้เกิดซ้ำ (ส่งกลับได้ตามปกติ)",
    INVALID_DUE_DATE: "กรุณาระบุกำหนดเสร็จ (ต้องไม่ก่อนวันที่ออก NCR)",
    INVALID_FOLLOWUP_RESULT: "กรุณาเลือกผลการติดตาม",
    INVALID_REASON: "กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร",
    INVALID_NOTE: "หมายเหตุยาวเกินไป",
    INVALID_LOSS_TYPE: "กรุณาเลือกประเภทความสูญเสีย",
    // friendlyError เลือกรหัสแรกที่พบในข้อความ จึงต้องวาง INVALID_LOSS_NOTE ไว้ก่อน INVALID_LOSS
    INVALID_LOSS_NOTE: `ประเภท "อื่น ๆ" ต้องระบุหมายเหตุอธิบายว่าเป็นค่าอะไร (อย่างน้อย ${OTHER_LOSS_NOTE_MIN} ตัวอักษร)`,
    INVALID_LOSS_STATUS: "กรุณาเลือกประมาณการหรือยืนยันยอดจริง",
    INVALID_LOSS_COMPONENT: "ส่วนประกอบค่าใช้จ่ายไม่ตรงกับประเภท",
    INVALID_LOSS_DATE: "กรุณาตรวจวันที่เกิดค่าใช้จ่าย ยอดจริงต้องไม่เป็นวันที่ในอนาคต",
    LOSS_EVIDENCE_REQUIRED: "กรุณาระบุหลักฐานอ้างอิงก่อนยืนยันยอด",
    COST_REVIEW_PENDING: "ยังมีรายการรอยืนยัน กรุณาตรวจยอดก่อนระบุว่าประเมินครบ",
    ZERO_COST_REASON_REQUIRED: "กรุณาระบุเหตุผลกรณีไม่มีความสูญเสีย",
    INVALID_LOSS: "จำนวนต้องมากกว่า 0 ราคาต่อหน่วยต้องไม่ติดลบ และต้องระบุหน่วย",
    INVALID_INFO_REQUEST: "กรุณาระบุข้อมูลที่ต้องการเพิ่มเติม (5–2,000 ตัวอักษร)",
    INVALID_INFO_ANSWER: "กรุณาระบุข้อมูลที่ตอบ (5–5,000 ตัวอักษร)",
    LOSS_NOT_FOUND: "ไม่พบรายการความสูญเสียนี้",
    LOSS_ALREADY_VOIDED: "รายการนี้ถูกยกเลิกไปแล้ว",
    INVALID_ATTACHMENT: "ไฟล์แนบไม่ถูกต้อง กรุณาเลือกไฟล์ใหม่",
    ATTACHMENT_NOT_UPLOADED: "อัปโหลดไฟล์ไม่สำเร็จ กรุณาลองใหม่",
  };

  const NAV_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4M12 17h.01"/></svg>`;

  const roleCode = (employee) => employee?.role?.code ?? "";
  const isQa = (employee) => employee?.department?.code === "QA";
  const isDeptManager = (employee) => DEPT_MANAGER_ROLE_CODES.includes(roleCode(employee));
  const LOSS_EDITOR_ROLE_CODES = ["factory_manager", "assistant_factory_manager", "general_manager"];
  const isQaManager = (employee) => isQa(employee) && isDeptManager(employee);
  // บทบาทที่ทำงาน: บัญชี admin ที่ตั้ง "บทบาทหลักในการทำงาน" ใช้บทบาทนั้น — ใช้กับผู้ยืนยันยอดและขั้นลงนาม ผจก.ทั่วไป เท่านั้น
  // ขั้นอื่นของ NCR ยังดู role จริง (ตรงกับ migration 20261101010000 และ 20261102010000)
  const workingRoleCode = (employee) => employee?.actingRole?.code ?? roleCode(employee);
  // ผู้ตอบ NCR ได้: พนักงาน/ผจก./ผช.ผจก. ของแผนกที่รับผิดชอบ ถ้า ผจก.โรงงานระบุผู้ตอบของแผนกไว้ ตอบได้เฉพาะคนนั้น
  // (ตรงกับ private.ncr_can_respond ใน migration 20261020010000 — ใช้ตัดสินว่าจะแสดงฟอร์มเท่านั้น ฐานข้อมูลตัดสินสิทธิ์จริง)
  const isResponderRole = (employee) => roleCode(employee) === "staff" || isDeptManager(employee);
  const canRespond = (ncr, employee) => isResponderRole(employee)
    && (ncr.ncr_responsibilities ?? []).some((item) => item.department_id === employee.department_id && (!item.responder_id || item.responder_id === employee.id));
  const ROLE_LABELS = { staff: "พนักงาน", department_manager: "ผู้จัดการแผนก", assistant_department_manager: "ผู้ช่วยผู้จัดการแผนก" };
  // ผู้ที่ระบุเป็นผู้ตอบของแผนกหนึ่งได้ (staff = loadNcrStaff()) เรียงตามชื่อ
  // บัญชีที่เห็นเฉพาะ MNP LAB ไม่ใช่ผู้รับผิดชอบ/ผู้ตอบของ NCR (ตรงกับ private.ncr_audience และ private.ncr_responder_valid, migration 20270125010000)
  const isLabOnlyPerson = (person) => window.MNP_LAB_ONLY?.isLabOnlyEmployeeNo(person?.employee_no) === true;
  const responderCandidates = (staff, departmentId) => staff
    .filter((person) => !isLabOnlyPerson(person) && person.department_id === departmentId && isResponderRole(person))
    .sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, "th"));
  const personLabel = (person) => `${person.first_name} ${person.last_name} · ${ROLE_LABELS[roleCode(person)] ?? ""}`.trim();
  const todayBangkok = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  // กำหนดตอบนับจากวันออกใบ (+5 วัน) จึงเลยกำหนดได้ตั้งแต่ยังรอ ผจก.โรงงานพิจารณา
  const RESPONSE_PENDING_STATUSES = ["awaiting_disposition", "awaiting_response"];
  const isOverdue = (ncr) => RESPONSE_PENDING_STATUSES.includes(ncr.status) && Boolean(ncr.response_due) && ncr.response_due < todayBangkok();
  // บรรทัดกำหนดในฟอร์มตอบ NCR: วันกำหนดตอบอยู่ในส่วนที่ 2 แล้ว จึงบอกเหลือ/เลยกี่วัน และวันส่งแนวทางป้องกัน (กำหนดตอบ + 7 วัน)
  const responseDueNote = (ncr, today = todayBangkok()) => {
    if (!ncr.response_due) return "";
    const late = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${ncr.response_due}T00:00:00Z`)) / 86400000);
    const when = late > 0 ? `เลยกำหนดตอบ <strong>${late} วัน</strong>` : late === 0 ? "ครบกำหนดตอบ <strong>วันนี้</strong>" : `เหลือเวลาตอบ <strong>${-late} วัน</strong>`;
    return `<p class="ncr-due-note">${when} · ส่งแนวทางป้องกันไม่ให้เกิดซ้ำภายใน <strong>${formatDate(addDays(ncr.response_due, 7))}</strong></p>`;
  };
  // ฟอร์มของขั้นที่แนบหลักฐานไปพร้อมงานได้ (พิจารณา ตอบ ส่งแนวทางป้องกัน ติดตาม ให้ข้อมูลเพิ่ม)
  // ไม่นับ ยกเลิก NCR (แนบแล้วใบถูกยกเลิก) ลงนาม (ไม่มีช่องไฟล์) และขอข้อมูลก่อนลงนาม (ไม่ใช่งานของขั้น) ผู้ที่มีแค่ฟอร์มเหล่านี้ยังแนบในการ์ดไฟล์หลักฐาน
  const STEP_FILE_ACTIONS = Object.freeze(["dispose", "respond", "submit_prevention", "followup", "answer_info"]);
  // ร่างของฟอร์มขั้นที่พิมพ์ยาว: ตอบ NCR · ส่งแนวทางป้องกัน · ให้ข้อมูลเพิ่ม (หลักการ "เก็บร่างไว้" ใน PRODUCT.md)
  // เก็บบนเครื่อง (localStorage ผ่าน modules/form-draft.js) ต่อใบ ต่อผู้ใช้ ต่อการกระทำ ไม่เก็บไฟล์ · ออกจากระบบแล้วร่างถูกลบ (clearAll)
  const STEP_DRAFT_ACTIONS = Object.freeze(["respond", "submit_prevention", "answer_info"]);
  const STEP_DRAFT_SKIP_TYPES = ["file", "submit", "button", "hidden", "reset"];
  const stepDraftValues = (form) => {
    const values = {};
    for (const input of form.elements) {
      if (!input.name || STEP_DRAFT_SKIP_TYPES.includes(input.type)) continue;
      if (input.type === "checkbox") {
        values[input.name] ??= [];
        if (input.checked) values[input.name].push(input.value);
      } else if (input.type === "radio") {
        if (input.checked) values[input.name] = input.value;
        else values[input.name] ??= "";
      } else {
        values[input.name] = input.value;
      }
    }
    return values;
  };
  const restoreStepDraft = (form, values) => {
    for (const input of form.elements) {
      if (!input.name || !Object.hasOwn(values, input.name) || STEP_DRAFT_SKIP_TYPES.includes(input.type)) continue;
      const value = values[input.name];
      if (input.type === "checkbox") input.checked = Array.isArray(value) && value.includes(input.value);
      else if (input.type === "radio") input.checked = value === input.value;
      else if (typeof value === "string") input.value = value;
    }
  };
  // คืน store ของร่าง (ผู้เรียกล้างเมื่อส่งสำเร็จ) หรือ null เมื่อฟอร์มนี้ไม่เก็บร่าง
  // ร่างเป็นของเสริม: พังเมื่อไร (storage แปลก วันที่เสีย) ฟอร์มยังส่งได้ตามปกติ
  const bindStepDraft = (form, ncrId, employeeId, { draftApi = window.MNP_FORM_DRAFT, updatedAt = null } = {}) => {
    try {
      return bindStepDraftUnsafe(form, ncrId, employeeId, draftApi, updatedAt);
    } catch {
      return null;
    }
  };
  const bindStepDraftUnsafe = (form, ncrId, employeeId, draftApi, updatedAt) => {
    if (!draftApi || !employeeId || !STEP_DRAFT_ACTIONS.includes(form.dataset?.action)) return null;
    const store = draftApi.createDraftStore({ key: draftApi.draftKey(`NCR_STEP:${form.dataset.action}:${ncrId}`, employeeId) });
    const autosave = draftApi.createAutosave({ store, values: () => stepDraftValues(form) });
    form.addEventListener("input", () => autosave.schedule());
    form.addEventListener("change", () => autosave.schedule());
    // ค่าตั้งต้นของฟอร์ม: ฟอร์มตอบที่ QA ส่งกลับมีคำตอบเดิมจากเซิร์ฟเวอร์อยู่แล้ว "เริ่มกรอกเอง" จึงนับเมื่อค่าเปลี่ยนจากนี้ ไม่ใช่เมื่อฟอร์มไม่ว่าง
    const baseline = JSON.stringify(stepDraftValues(form));
    const loaded = store.load();
    // ร่างที่วันที่เสีย (แก้ storage เอง) ลบทิ้งแล้วทำงานแบบไม่มีร่าง autosave ยังเดินต่อ
    const savedAt = loaded ? new Date(loaded.savedAt) : null;
    const draft = savedAt && !Number.isNaN(savedAt.getTime()) && loaded.savedAt <= Date.now() + 60000 ? loaded : null;
    if (loaded && !draft) store.clear();
    // ร่างที่ตรงกับค่าในฟอร์มอยู่แล้ว (เช่น ส่งไปแล้วแต่ล้างไม่ทัน) ไม่ต้องถาม
    if (draft && JSON.stringify(draft.values) !== baseline) {
      autosave.stop();
      // ใบถูกแก้หลังบันทึกร่าง (เช่น QA ส่งกลับอีกรอบ): บอกก่อนให้เลือก ใช้ร่างต่อ จะแทนข้อความในฟอร์ม
      const newer = updatedAt && Date.parse(updatedAt) > draft.savedAt ? " · ใบนี้มีการอัปเดตหลังร่างนี้ ใช้ร่างต่อจะแทนข้อความในฟอร์ม" : "";
      form.insertAdjacentHTML("afterbegin", '<div class="draft-banner" role="region" aria-label="ร่างที่ค้างอยู่" hidden></div>');
      draftApi.offerDraft({
        banner: form.querySelector(".draft-banner"),
        message: `มีร่างที่พิมพ์ค้างไว้จาก ${formatDate(savedAt.toISOString(), true)}${newer}`,
        onUse: () => { autosave.start(); restoreStepDraft(form, draft.values); form.querySelector("textarea, input:not([type=hidden])")?.focus(); },
        onDiscard: () => { autosave.start(); store.clear(); },
        form,
        onEdit: () => { autosave.start(); autosave.schedule(); },
        hasInput: () => JSON.stringify(stepDraftValues(form)) !== baseline,
      });
    } else if (draft) {
      store.clear();
    }
    return { clear: () => { autosave.stop(); store.clear(); } };
  };

  const stepFileInput = (forms) => {
    for (const form of forms) {
      if (!STEP_FILE_ACTIONS.includes(form?.dataset?.action)) continue;
      const input = form.querySelector('input[type="file"]');
      if (input) return input;
    }
    return null;
  };
  const addDays = (iso, days) => { const date = new Date(`${iso}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
  const ATTACHMENT_SECTION_BY_STATUS = { awaiting_disposition: "report", awaiting_response: "response" };
  // ไฟล์ที่แนบมากับการกระทำ (ตอบ ให้ข้อมูล พิจารณา ติดตาม ขอข้อมูล ยกเลิก บันทึกต้นทุน/ผล) ใช้หมวดตามสถานะก่อนกระทำ
  // ยกเว้นการตอบและการให้ข้อมูลเพิ่มซึ่งเป็นหมวดคำตอบเสมอ (ncr_attachments.section ต้องเป็น report/response/followup)
  const attachmentSectionFor = (action, status) => (["respond", "submit_prevention", "answer_info"].includes(action) ? "response" : ATTACHMENT_SECTION_BY_STATUS[status] ?? "followup");
  // hint: false = ไม่แสดงคำอธิบายชนิด/ขนาดไฟล์ใต้ช่อง (หน้ารายละเอียดแสดงครั้งเดียวที่ส่วน "ไฟล์หลักฐาน" ช่องอื่นมีใน title)
  const evidenceFieldHtml = (id, label, options) => window.MNP_NCR_ATTACHMENTS.fieldHtml(id, label, options);
  // อ่านไฟล์ทั้งหมดจากฟอร์มและตรวจขนาด/ชนิด/ขนาดรวมก่อนเรียก RPC (optionalAttachments ของ app.js โยน error เป็นข้อความไทย)
  const evidencesOf = (form) => (form.elements.evidence ? optionalAttachments(form.elements.evidence.files) : []);

  const uploadNcrAttachment = (ncrId, file, section) => window.MNP_NCR_ATTACHMENTS.uploadOne(ncrId, file, section);
  const formatQty = (value) => (value === null || value === undefined ? "—" : Number(value).toLocaleString("th-TH", { maximumFractionDigits: 3 }));
  const formatBaht = (value) => `${Number(value || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ฿`;
  const optionalText = (form, name) => {
    const value = String(new FormData(form).get(name) ?? "").trim();
    return value === "" ? null : value;
  };
  const optionalNumber = (form, name) => {
    const value = optionalText(form, name);
    return value === null ? null : Number(value.replaceAll(",", ""));
  };
  const checkedValues = (form, name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((input) => input.value);

  // รอลงนามปิด: บอกด้วยว่ารอลำดับไหน (ต้องมี signoff_qa_at และ signoff_factory_at ในข้อมูลที่ส่งมา)
  const SIGNER_SHORT_LABELS = { qa: "QA", factory: "ผจก.โรงงาน", gm: "ผจก.ทั่วไป" };
  function statusLabel(ncr) {
    const label = STATUS_LABELS[ncr.status] ?? ncr.status;
    return ncr.status === "awaiting_signoff" ? `${label} · ${SIGNER_SHORT_LABELS[nextSigner(ncr).key]}` : label;
  }

  // ทะเบียนเท่านั้น (หน้ารายละเอียดบอกในบรรทัดรอแล้ว): ใบรอ QA ติดตามผลที่แผนกยังไม่ส่งแนวทางป้องกัน — กติกาเดียวกับ preventionPending ของแดชบอร์ด
  const preventionPendingBadge = (ncr) => (ncr.status === "awaiting_followup" && Object.hasOwn(ncr, "prevention") && !ncr.prevention ? ' <span class="badge pending_approval">รอแนวทางป้องกัน</span>' : "");

  // lossPending = ผลของ MNP_NCR_COSTS.lossDataPending (ต้องโหลดยอดความสูญเสียและผลดำเนินการของใบนั้นมาก่อน)
  function statusBadgeHtml(ncr, lossPending = false) {
    // ป้ายบนจอใช้ชื่อสถานะอย่างเดียว ผู้ที่ต้องลงนามอยู่ในป้ายผู้รับผิดชอบหรือบรรทัด "ขั้นตอนนี้รอ" แล้ว (statusLabel พร้อมลำดับผู้ลงนามใช้กับชีต)
    const badges = [`<span class="badge ${STATUS_BADGE_CLASS[ncr.status] ?? "pending_approval"}">${escapeHtml(STATUS_LABELS[ncr.status] ?? ncr.status)}</span>`];
    if (isOverdue(ncr)) badges.push('<span class="badge urgent-flag">เลยกำหนดตอบ</span>');
    if (lossPending) badges.push('<span class="badge loss-pending-flag">รอข้อมูลความสูญเสีย</span>');
    return badges.join(" ");
  }

  // ในทะเบียน NCR: ป้ายพื้นสีใต้สถานะ บอกว่าใครเป็นผู้รับผิดชอบ — ที่ยังไม่ปิด = ผู้รับผิดชอบตอนนี้ (รอลงนามบอกด้วยว่าลงนามไปแล้วกี่ขั้น),
  // ปิดแล้ว = ผู้จัดการทั่วไปที่ลงนามปิด, ยกเลิก = ผู้ที่ยกเลิก (ต้องมี signoff_*_at/by, cancelled_at/by และ ncr_responsibilities
  // ในข้อมูลที่ส่งมา; staff = loadNcrStaff(), directory = loadEmployeeDirectory() ซึ่งรวมคนที่ปิดบัญชีแล้ว)
  function ownerChipHtml(ncr, staff = [], directory = new Map()) {
    // ไม่รู้ชื่อ (เช่น อ่านรายชื่อไม่ได้) ก็บอกเฉพาะวันที่ ไม่เขียนว่า "โดย" ลอย ๆ
    const done = (verb, by, at) => {
      const name = directory.has(by) ? personName(directory, by) : "";
      const date = at ? formatDate(at) : "";
      if (!name && !date) return "";
      return name ? `${verb}โดย ${[name, date].filter(Boolean).join(" · ")}` : `${verb}เมื่อ ${date}`;
    };
    const finished = ncr.status === "closed" ? { tone: "is-closed", text: done("ปิด", ncr.signoff_gm_by, ncr.signoff_gm_at) }
      : ncr.status === "cancelled" ? { tone: "is-cancelled", text: done("ยกเลิก", ncr.cancelled_by, ncr.cancelled_at) } : null;
    if (finished) return finished.text ? registerSubHtml(finished.text) : "";
    const waiting = waitingOn(ncr, staff);
    if (!waiting) return "";
    const signed = (ncr.signoff_qa_at ? 1 : 0) + (ncr.signoff_factory_at ? 1 : 0);
    const progress = ncr.status === "awaiting_signoff" ? ` · ลงนามแล้ว ${signed}/3` : "";
    // แบบเดียวกับบรรทัด "ขั้นตอนนี้รอ" ของหน้ารายละเอียด: หน่วย (ชื่อ) ไม่ตัดแผนกออกแม้คอลัมน์แผนกบอกแล้ว
    const roleAndNames = waiting.party.match(/^(.+?) \((.+)\)$/);
    const party = roleAndNames && (STATUS_LABELS[ncr.status] ?? "").includes(roleAndNames[1]) ? roleAndNames[2] : waiting.party;
    // บรรทัดไอคอนแบบเดียวกับผู้รับผิดชอบในรายการคำร้อง (app.js requestRows) การ์ดบนมือถือจึงเรียงเหมือนกัน
    return registerSubHtml(`${party}${progress}`, `${uiIcon("user")} `, `ผู้รับผิดชอบ: ${party}${progress}`);
  }

  function checksHtml(name, options, selected = []) {
    return `<div class="ncr-checks">${Object.entries(options).map(([value, label]) => `<label class="ncr-check"><input type="checkbox" name="${name}" value="${escapeHtml(value)}"${selected.includes(value) ? " checked" : ""}><span>${escapeHtml(label)}</span></label>`).join("")}</div>`;
  }

  function radiosHtml(name, options, selected = "") {
    return `<div class="ncr-checks">${Object.entries(options).map(([value, label]) => `<label class="ncr-check"><input type="radio" name="${name}" value="${escapeHtml(value)}"${value === selected ? " checked" : ""} required><span>${escapeHtml(label)}</span></label>`).join("")}</div>`;
  }

  function showFormError(form, error) {
    const box = form.querySelector(".ncr-form-message");
    if (box) {
      box.innerHTML = `<div class="form-message error" role="alert">${escapeHtml(friendlyError(error))}</div>`;
      box.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  // ---- ตรวจช่องของฟอร์มการกระทำในหน้ารายละเอียดก่อนเรียก RPC (กฎเดียวกับ MNP_FORM_STEPS ของฟอร์มออก NCR และ MT) ----
  // บอกทุกช่องที่ขาดพร้อมกันใต้ช่องนั้น (ไม่ต้องเสียรอบเครือข่ายต่อช่อง) · เงื่อนไขตรงกับ RPC ของแต่ละขั้น (ความยาวต่ำสุดคิดหลัง trim)
  // ฐานข้อมูลยังตรวจซ้ำเสมอ ข้อผิดพลาดจาก RPC แสดงในกล่อง .ncr-form-message ผ่าน friendlyError เหมือนเดิม
  const textOf = (form, name) => optionalText(form, name) ?? "";
  const pickedOf = (form, name) => checkedValues(form, name).join(",");
  const needText = (name, message, minLength) => ({ name, required: true, minLength, message });
  const EDIT_REASON_RULE = needText("edit_reason", "เขียนเหตุผลการแก้ไขอย่างน้อย 3 ตัวอักษร", 3);
  const ACTION_CHECKS = {
    // app_ncr_dispose: วิธีจัดการ ≥ 1 และแผนก ≥ 1
    dispose: {
      read: (form) => ({ dispositions: pickedOf(form, "dispositions"), department_ids: pickedOf(form, "department_ids") }),
      rules: () => [
        { name: "dispositions", required: true, message: "เลือกวิธีจัดการอย่างน้อย 1 วิธี" },
        { name: "department_ids", required: true, message: "เลือกแผนกที่รับผิดชอบอย่างน้อย 1 แผนก" },
      ],
    },
    // app_ncr_respond: สาเหตุ 4M+E ≥ 1 · สาเหตุของปัญหาและแนวทางแก้ไข 5–5000 ตัวอักษร · แนวทางป้องกันเว้นว่างได้ แต่ถ้ากรอกต้องไม่ต่ำกว่า 5
    respond: {
      read: (form) => ({ causes: pickedOf(form, "causes"), root_cause: textOf(form, "root_cause"), correction: textOf(form, "correction"), prevention: textOf(form, "prevention") }),
      rules: () => [
        { name: "causes", required: true, message: "เลือกสาเหตุ (4M+E) อย่างน้อย 1 ข้อ" },
        needText("root_cause", "เขียนสาเหตุของปัญหาอย่างน้อย 5 ตัวอักษร", 5),
        needText("correction", "เขียนแนวทางการแก้ไขปัญหาอย่างน้อย 5 ตัวอักษร", 5),
        { name: "prevention", minLength: 5, message: "แนวทางการป้องกันต้องมีอย่างน้อย 5 ตัวอักษร (หรือเว้นว่างไว้ส่งภายหลัง)" },
      ],
    },
    // app_ncr_submit_prevention: 5–5000 ตัวอักษร
    submit_prevention: { read: (form) => ({ prevention: textOf(form, "prevention") }), rules: () => [needText("prevention", "เขียนแนวทางการป้องกันอย่างน้อย 5 ตัวอักษร", 5)] },
    // app_ncr_followup: ผลต้องเป็น close/return · ส่งกลับต้องมีบันทึกอย่างน้อย 3 ตัวอักษร (NCR_RETURN_NOTE_REQUIRED)
    followup: {
      read: (form) => ({ result: pickedOf(form, "result"), note: textOf(form, "note") }),
      rules: (values) => [
        { name: "result", required: true, message: "เลือกผลการติดตาม" },
        ...(values.result === "return" ? [needText("note", "เขียนบันทึกการติดตามอย่างน้อย 3 ตัวอักษรเมื่อส่งกลับให้แก้ไข", 3)] : []),
      ],
    },
    // app_ncr_request_info / app_ncr_answer_info: 5 ตัวอักษรขึ้นไป · app_ncr_cancel: เหตุผล 5 ตัวอักษรขึ้นไป
    request_info: { read: (form) => ({ note: textOf(form, "note") }), rules: () => [needText("note", "เขียนข้อมูลที่ต้องการอย่างน้อย 5 ตัวอักษร", 5)] },
    answer_info: { read: (form) => ({ note: textOf(form, "note") }), rules: () => [needText("note", "เขียนข้อมูลที่ตอบอย่างน้อย 5 ตัวอักษร", 5)] },
    cancel: { read: (form) => ({ reason: textOf(form, "reason") }), rules: () => [needText("reason", "เขียนเหตุผลอย่างน้อย 5 ตัวอักษร", 5)] },
    // แก้ไขส่วนที่ 1–4: ช่องของส่วนนั้นตามกติกาของ RPC ที่ฟอร์มปกติใช้ (app_ncr_issue / dispose / respond / followup) + เหตุผลการแก้ไข
    edit_section1: {
      read: (form) => ({ ...Object.fromEntries(ISSUE_FIELDS.map((name) => [name, textOf(form, name)])), source: pickedOf(form, "source"), edit_reason: textOf(form, "edit_reason") }),
      rules: () => [...ISSUE_RULES, EDIT_REASON_RULE],
    },
    edit_section2: {
      read: (form) => ({ dispositions: pickedOf(form, "dispositions"), department_ids: pickedOf(form, "department_ids"), edit_reason: textOf(form, "edit_reason") }),
      rules: () => [
        { name: "dispositions", required: true, message: "เลือกวิธีจัดการอย่างน้อย 1 วิธี" },
        { name: "department_ids", required: true, message: "เลือกแผนกที่รับผิดชอบอย่างน้อย 1 แผนก" },
        EDIT_REASON_RULE,
      ],
    },
    edit_section3: {
      read: (form) => ({ causes: pickedOf(form, "causes"), root_cause: textOf(form, "root_cause"), correction: textOf(form, "correction"), prevention: textOf(form, "prevention"),
        correction_due: textOf(form, "correction_due"), prevention_due: textOf(form, "prevention_due"), prevention_required: form.dataset?.preventionRequired === "true" ? "1" : "", edit_reason: textOf(form, "edit_reason") }),
      rules: (values) => [
        { name: "causes", required: true, message: "เลือกสาเหตุ (4M+E) อย่างน้อย 1 ข้อ" },
        needText("root_cause", "เขียนสาเหตุของปัญหาอย่างน้อย 5 ตัวอักษร", 5),
        needText("correction", "เขียนแนวทางการแก้ไขปัญหาอย่างน้อย 5 ตัวอักษร", 5),
        { name: "correction_due", required: true, message: "เลือกกำหนดแก้ไข" },
        { name: "prevention", required: Boolean(values.prevention_required), minLength: 5, message: values.prevention_required ? "QA ปิดประเด็นไปแล้ว ต้องมีแนวทางป้องกันอย่างน้อย 5 ตัวอักษร" : "แนวทางการป้องกันต้องมีอย่างน้อย 5 ตัวอักษร (หรือเว้นว่างไว้)" },
        { name: "prevention_due", required: true, message: "เลือกกำหนดส่งแนวทางป้องกัน" },
        EDIT_REASON_RULE,
      ],
    },
    edit_section4: {
      read: (form) => ({ followup_note: textOf(form, "followup_note"), note_required: form.dataset?.noteRequired === "true" ? "1" : "", edit_reason: textOf(form, "edit_reason") }),
      rules: (values) => [
        ...(values.note_required ? [needText("followup_note", "ใบที่ส่งกลับต้องมีบันทึกอย่างน้อย 3 ตัวอักษร", 3)] : []),
        EDIT_REASON_RULE,
      ],
    },
  };
  const actionErrors = (action, form) => {
    // ฟอร์มบันทึกความสูญเสียมีช่องตามประเภท/ส่วนประกอบ (ncr-loss-form.js) จึงตรวจเองด้วย MNP_FORM_STEPS.validate เช่นกัน
    if (action === "add_loss") return window.MNP_NCR_LOSS_UI.errors(form, todayBangkok());
    const check = ACTION_CHECKS[action];
    if (!check) return [];
    const values = check.read(form);
    return window.MNP_FORM_STEPS.validate(check.rules(values), values);
  };
  // ข้อความใต้ช่องทุกช่อง แล้วพาไปช่องแรกที่ผิด (ล้างข้อผิดพลาดของ RPC ที่ค้างอยู่ในกล่องบนฟอร์มด้วย)
  function showActionErrors(form, errors) {
    form.querySelector(".ncr-form-message")?.replaceChildren();
    const target = window.MNP_FORM_STEPS.showFieldErrors(form, errors);
    const first = form.querySelector(`[data-field="${errors[0].name}"]`);
    target?.focus?.({ preventScroll: true });
    first?.scrollIntoView?.({ block: "center" });
  }
  // แก้ช่องไหน ล้างข้อผิดของช่องนั้น (ผลติดตามเปลี่ยนแล้วบันทึกที่จำเป็นเมื่อส่งกลับก็เปลี่ยนตาม จึงล้างบันทึกด้วย)
  function clearActionErrorOnEdit(form) {
    const clear = (event) => {
      const name = event.target.closest?.("[data-field]")?.dataset.field;
      if (!name) return;
      window.MNP_FORM_STEPS.clearFieldError(form, name);
      if (name === "result") window.MNP_FORM_STEPS.clearFieldError(form, "note");
    };
    form.addEventListener("input", clear);
    form.addEventListener("change", clear);
  }

  // ---- ส่วนที่ 1: ฟอร์มออก NCR (ใช้ทั้งจากการ์ดในหน้าสร้างคำร้อง และ #/ncr?new=1) ----
  async function loadDefectTypes() {
    const { data, error } = await sb.from("ncr_defect_types").select("code,name_th").eq("is_active", true).order("sort_order");
    if (error) throw error;
    return data ?? [];
  }

  // ฟอร์มออก NCR ทีละขั้นบนจอแคบ (หน้าเดียวบนจอกว้าง): ขั้น 1 สินค้าและล็อต · ขั้น 2 ปัญหาที่พบ · ขั้น 3 หลักฐาน · ขั้น 4 ทบทวน
  // ช่องเดิมทุกช่องและส่ง app_ncr_issue ด้วยค่าเดิม — โครงเดียวกับฟอร์มแจ้งซ่อม MT (modules/form-steps.js)
  const REQUIRED = '<span class="field-required">(จำเป็น)</span>';
  // ค่าตามที่ฐานข้อมูลจะเก็บจริง (numeric(14,3)): ปัดทศนิยม 3 ตำแหน่ง เกินช่วงของคอลัมน์ = ใช้ไม่ได้ (NaN ไม่ผ่านทุกกติกา)
  // ฐานข้อมูลตรวจสองชั้น: app_ncr_issue เทียบค่าที่ส่งมา (ดิบ) แล้ว CHECK ของตารางเทียบค่าที่เก็บเป็น numeric(14,3) (ปัด 3 ตำแหน่ง)
  // ฝั่งฟอร์มจึงต้องให้ผ่านทั้งสองแบบ ไม่ยอมรับค่าที่ฐานข้อมูลจะปฏิเสธ และไม่ปฏิเสธค่าที่ฐานข้อมูลรับ
  const qty = (value) => {
    const raw = window.MNP_FORM_STEPS.numberOf(value);
    const stored = Math.round(raw * 1000) / 1000;
    return Number.isFinite(raw) && Math.abs(stored) < 1e11 ? { raw, stored } : null;
  };
  const both = (value, test) => { const number = qty(value); return Boolean(number) && test(number.raw) && test(number.stored); };
  const positive = (value) => both(value, (number) => number > 0);
  const nonNegative = (value) => both(value, (number) => number >= 0);
  // จำนวนทั้งหมดยังไม่ได้กรอก/ไม่ถูก: ไม่เทียบ (ช่องจำนวนทั้งหมดบอกข้อผิดของตัวเองแล้ว)
  const withinTotal = (value, values) => {
    const total = qty(values.qty_total);
    const number = qty(value);
    if (!positive(values.qty_total)) return true;
    return Boolean(number) && number.raw <= total.raw && number.stored <= total.stored;
  };
  // ช่องของส่วนที่ 1 ที่ใช้ร่วมกันระหว่างฟอร์มออก NCR และฟอร์มแก้ไขส่วนที่ 1 (idPrefix แยก id ไม่ให้ชนกัน)
  const fieldId = (idPrefix, name) => `${idPrefix}-${name.replaceAll("_", "-")}`;
  const textFieldHtml = (name, label, { required = false, max = 100, type = "text", value = null, idPrefix = "ncr" } = {}) => {
    const numeric = type === "number";
    const valueAttr = value === null || value === undefined ? "" : ` value="${escapeHtml(value)}"`;
    return `<div class="field" data-field="${name}"><label for="${fieldId(idPrefix, name)}">${escapeHtml(label)}${required ? ` ${REQUIRED}` : ""}</label><input class="input" id="${fieldId(idPrefix, name)}" name="${name}"${numeric ? ' type="number" min="0" step="any" inputmode="decimal"' : ` maxlength="${max}"`}${valueAttr}></div>`;
  };
  const unitFieldHtml = (selected = "", idPrefix = "ncr") => `<div class="field" data-field="unit"><label for="${idPrefix}-unit">หน่วย ${REQUIRED}</label><select class="select" id="${idPrefix}-unit" name="unit"><option value="">— เลือก —</option>${UNITS.map((unit) => `<option${unit === selected ? " selected" : ""}>${escapeHtml(unit)}</option>`).join("")}</select></div>`;
  const defectTypeFieldHtml = (defectTypes, selected = "", idPrefix = "ncr") => `<div class="field" data-field="defect_type"><label for="${idPrefix}-defect-type">ประเภทข้อบกพร่อง ${REQUIRED}</label><select class="select" id="${idPrefix}-defect-type" name="defect_type"><option value="">— เลือก —</option>${defectTypes.map((type) => `<option value="${escapeHtml(type.code)}"${type.code === selected ? " selected" : ""}>${escapeHtml(type.name_th)}</option>`).join("")}</select>${defectTypes.length ? "" : '<small class="field-hint is-warning">ยังไม่มีประเภทข้อบกพร่องในระบบ จึงออก NCR ไม่ได้ แจ้งฝ่าย QA หรือผู้ดูแลระบบให้เพิ่มก่อน</small>'}</div>`;
  const sourceFieldHtml = (selected = "") => `<fieldset class="field full ncr-fieldset" data-field="source"><legend>แหล่งที่พบ ${REQUIRED}</legend>${radiosHtml("source", SOURCES, selected)}</fieldset>`;
  const descriptionFieldHtml = (value = "", idPrefix = "ncr") => `<div class="field full" data-field="description"><label for="${idPrefix}-description">รายละเอียด (ปัญหา สเปค และค่าที่วัดได้จริง) ${REQUIRED}</label><textarea class="textarea" id="${idPrefix}-description" name="description" maxlength="5000" rows="4">${escapeHtml(value)}</textarea></div>`;
  const ISSUE_RULES = [
    { name: "product_name", step: 1, required: true, minLength: 2, message: "กรุณาใส่ชื่อสินค้า/วัตถุดิบ อย่างน้อย 2 ตัวอักษร" },
    // จำนวน: กติกาเดียวกับ app_ncr_issue (20261002020000_ncr_phase1.sql) ผิดแล้วรู้ในช่องนั้น ไม่ต้องรอฐานข้อมูลปฏิเสธทั้งใบ
    { name: "qty_total", step: 2, required: true, message: "กรุณาใส่จำนวนทั้งหมด", check: (value) => positive(value), checkMessage: "จำนวนทั้งหมดต้องมากกว่า 0" },
    { name: "qty_sampled", step: 2, check: (value, values) => positive(value) && withinTotal(value, values), checkMessage: "จำนวนสุ่มต้องมากกว่า 0 และไม่เกินจำนวนทั้งหมด" },
    { name: "qty_defect", step: 2, required: true, message: "กรุณาใส่จำนวนที่พบปัญหา", check: (value, values) => positive(value) && withinTotal(value, values), checkMessage: "จำนวนที่พบปัญหาต้องมากกว่า 0 และไม่เกินจำนวนทั้งหมด" },
    { name: "qty_returned", step: 2, check: (value, values) => nonNegative(value) && withinTotal(value, values), checkMessage: "จำนวนที่ส่งคืนต้องไม่ติดลบและไม่เกินจำนวนทั้งหมด" },
    { name: "unit", step: 2, required: true, message: "กรุณาเลือกหน่วย" },
    { name: "defect_type", step: 2, required: true, message: "กรุณาเลือกประเภทข้อบกพร่อง" },
    { name: "source", step: 2, required: true, message: "กรุณาเลือกแหล่งที่พบ" },
    { name: "description", step: 2, required: true, minLength: 10, message: "กรุณาอธิบายปัญหา สเปค และค่าที่วัดได้ อย่างน้อย 10 ตัวอักษร" },
  ];
  // ช่องข้อความ/ตัวเลข/ตัวเลือกของฟอร์ม (ไม่รวมแหล่งที่พบซึ่งเป็นปุ่มเลือก และไฟล์)
  const ISSUE_FIELDS = ["product_code", "product_name", "customer_name", "customer_code", "po_no", "lot_no", "qty_total", "qty_sampled", "qty_defect", "qty_returned", "unit", "defect_type", "description"];

  function issueFormHtml(defectTypes, employee) {
    const text = textFieldHtml;
    return `
      <section class="card ncr-card form-card" id="ncr-issue-card"><div class="ncr-form-message"></div>
      <div class="draft-banner" id="ncr-issue-draft" role="region" aria-label="ร่างที่ค้างอยู่" hidden></div>
      <form id="ncr-issue-form" class="stepped-form" novalidate>
        ${window.MNP_FORM_STEPS.headHtml()}
        <fieldset class="form-step" data-step="1">
          <legend class="form-step-title">สินค้าและล็อต</legend>
          <p class="muted small">ผู้รายงาน ${escapeHtml(`${employee.first_name} ${employee.last_name}`)} · แผนก ${escapeHtml(employee.department?.code ?? "—")} · ตรวจตาม AQL 2.5</p>
          <div class="form-grid">
            ${text("product_code", "รหัสสินค้า/วัตถุดิบ")}
            ${text("product_name", "ชื่อสินค้า/วัตถุดิบ", { required: true, max: 300 })}
            ${text("customer_name", "ชื่อลูกค้า/พ่อค้า", { max: 200 })}
            ${text("customer_code", "รหัสลูกค้า", { max: 50 })}
            ${text("po_no", "เลขที่ใบสั่งซื้อ/ใบส่งของ")}
            ${text("lot_no", "ล็อต")}
          </div>
        </fieldset>
        <fieldset class="form-step" data-step="2">
          <legend class="form-step-title">ปัญหาที่พบ</legend>
          <div class="form-grid">
            ${text("qty_total", "จำนวนทั้งหมด", { required: true, type: "number" })}
            ${text("qty_sampled", "จำนวนสุ่ม", { type: "number" })}
            ${text("qty_defect", "จำนวนที่พบปัญหา", { required: true, type: "number" })}
            ${text("qty_returned", "จำนวนที่ส่งคืน", { type: "number" })}
            ${unitFieldHtml()}
            ${defectTypeFieldHtml(defectTypes)}
            ${sourceFieldHtml()}
            ${descriptionFieldHtml()}
          </div>
        </fieldset>
        <fieldset class="form-step" data-step="3">
          <legend class="form-step-title">หลักฐาน</legend>
          ${evidenceFieldHtml("ncr-issue-evidence", "แนบหลักฐาน (ถ้ามี) เช่น รูปชิ้นงาน ผลวัด")}
        </fieldset>
        <fieldset class="form-step form-step-review" data-step="4">
          <legend class="form-step-title">ทบทวนก่อนออก NCR</legend>
          <div id="ncr-issue-review"></div>
        </fieldset>
        ${window.MNP_FORM_STEPS.actionsHtml({ cancelHref: "#/ncr", submitLabel: "ออก NCR" })}
      </form></section>`;
  }

  function bindIssueForm() {
    const form = document.querySelector("#ncr-issue-form");
    if (!form) return;
    const card = document.querySelector("#ncr-issue-card");
    const stepsApi = window.MNP_FORM_STEPS;
    const draftApi = window.MNP_FORM_DRAFT;
    const field = (name) => form.elements[name];
    let submitted = false;

    const currentValues = () => ({
      ...Object.fromEntries(ISSUE_FIELDS.map((name) => [name, field(name).value])),
      source: checkedValues(form, "source")[0] ?? "",
    });

    const renderReview = () => {
      const value = (name) => field(name).value.trim();
      // ช่องที่ไม่ได้กรอกไม่ขึ้นในหน้าทบทวน (ช่องจำเป็นผ่านการตรวจมาแล้วจึงมีค่าเสมอ)
      const row = (label, content, full = false) => (content ? definition(label, escapeHtml(content), full) : "");
      const qty = (name) => (value(name) ? `${formatQty(Number(value(name)))} ${value("unit")}`.trim() : "");
      const defectType = field("defect_type").selectedOptions[0];
      const source = checkedValues(form, "source")[0];
      const files = [...(form.elements.evidence?.files ?? [])];
      form.querySelector("#ncr-issue-review").innerHTML = `<dl class="definition-grid review-grid">
          ${row("สินค้า/วัตถุดิบ", [value("product_code"), value("product_name")].filter(Boolean).join(" · "))}
          ${row("ลูกค้า", [value("customer_code"), value("customer_name")].filter(Boolean).join(" · "))}
          ${row("ใบสั่งซื้อ/ใบส่งของ · ล็อต", [value("po_no"), value("lot_no")].filter(Boolean).join(" · "))}
          ${row("จำนวนทั้งหมด", qty("qty_total"))}
          ${row("จำนวนสุ่ม", qty("qty_sampled"))}
          ${row("จำนวนที่พบปัญหา", qty("qty_defect"))}
          ${row("จำนวนที่ส่งคืน", qty("qty_returned"))}
          ${row("ประเภทข้อบกพร่อง", defectType?.value ? defectType.textContent : "")}
          ${row("แหล่งที่พบ", source ? SOURCES[source] ?? source : "")}
          ${row("หลักฐาน", files.length ? `${files.length} ไฟล์` : "ไม่มี")}
          ${row("รายละเอียด", value("description"), true)}
        </dl>
        <p class="muted small">ตรวจแล้วกดออก NCR หรือย้อนกลับไปแก้</p>`;
    };

    // ---- ร่างบนเครื่อง ----
    const drafts = draftApi.createDraftStore({ key: draftApi.draftKey("NCR_CAR", state.employee.id) });
    const autosave = draftApi.createAutosave({ store: drafts, values: currentValues });
    form.addEventListener("input", (event) => {
      autosave.schedule();
      // แก้จำนวนทั้งหมด: ข้อความ "ไม่เกินจำนวนทั้งหมด" ของช่องอื่นอาจไม่จริงแล้ว ล้างไว้ก่อน ตรวจใหม่ตอนกดถัดไป/ส่ง
      if (event.target.name === "qty_total") ["qty_sampled", "qty_defect", "qty_returned"].forEach((name) => stepsApi.clearFieldError(form, name));
    });
    form.addEventListener("change", () => autosave.schedule());
    const restoreDraft = (values) => {
      ISSUE_FIELDS.forEach((name) => {
        const input = field(name);
        if (typeof values[name] !== "string") return;
        // ตัวเลือกที่ไม่มีแล้ว (เช่น ประเภทข้อบกพร่องที่ปิดไป) ปล่อยว่างให้เลือกใหม่
        if (input.tagName === "SELECT" && ![...input.options].some((option) => option.value === values[name])) return;
        input.value = values[name];
      });
      form.querySelectorAll('input[name="source"]').forEach((radio) => { radio.checked = radio.value === values.source; });
    };
    const draft = drafts.load();
    let draftPending = Boolean(draft);
    if (draft) {
      autosave.stop();
      draftApi.offerDraft({
        banner: document.querySelector("#ncr-issue-draft"),
        message: `มีร่าง NCR ค้างจาก ${formatDate(new Date(draft.savedAt).toISOString(), true)}`,
        onUse: () => { draftPending = false; autosave.start(); restoreDraft(draft.values); field("product_name").focus(); },
        onDiscard: () => { draftPending = false; autosave.start(); drafts.clear(); focusFirstStep(form); },
        // กรอกเองโดยไม่ตอบแถบ = เริ่มใบใหม่ ร่างเดิมถูกแทนด้วยสิ่งที่กรอก
        form,
        onEdit: () => { draftPending = false; autosave.start(); autosave.schedule(); },
        hasInput: () => !draftApi.isEmptyDraft(currentValues()),
      });
    }

    bindFormCancel(form, {
      title: "ทิ้ง NCR ที่กรอกไว้?",
      isDirty: () => !submitted && !draftPending && (!draftApi.isEmptyDraft(currentValues()) || Boolean(form.elements.evidence?.files?.length)),
      onDiscard: () => { autosave.stop(); drafts.clear(); },
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const messageBox = form.parentElement.querySelector(".ncr-form-message");
      messageBox.innerHTML = "";
      if (!stepper.check("all")) return;
      // อ่านค่าก่อน setFormBusy เสมอ — ช่องที่ถูก disable จะไม่อยู่ใน FormData
      const args = {
          p_product_name: optionalText(form, "product_name") ?? "",
          p_qty_total: optionalNumber(form, "qty_total"),
          p_qty_defect: optionalNumber(form, "qty_defect"),
          p_unit: optionalText(form, "unit") ?? "",
          p_source: checkedValues(form, "source")[0] ?? "",
          p_defect_type_code: optionalText(form, "defect_type") ?? "",
          p_description: optionalText(form, "description") ?? "",
          p_product_code: optionalText(form, "product_code"),
          p_customer_name: optionalText(form, "customer_name"),
          p_customer_code: optionalText(form, "customer_code"),
          p_po_no: optionalText(form, "po_no"),
          p_lot_no: optionalText(form, "lot_no"),
          p_qty_sampled: optionalNumber(form, "qty_sampled"),
          p_qty_returned: optionalNumber(form, "qty_returned"),
      };
      let evidences;
      try {
        evidences = evidencesOf(form);
      } catch (error) {
        stepper.goTo(3, { focus: false });
        showFormError(form.parentElement, error);
        form.elements.evidence?.focus();
        return;
      }
      setFormBusy(form, true);
      let issued;
      try {
        const { data, error } = await sb.rpc("app_ncr_issue", args);
        if (error) throw error;
        // ไม่มีเลขที่กลับมา = ถือว่าออกไม่สำเร็จ (ไม่ทิ้งฟอร์มค้างสถานะกำลังส่ง)
        if (!data?.id) throw new Error("NCR_NOT_ISSUED");
        issued = data;
      } catch (error) {
        showFormSubmitError(form, messageBox, error);
        return;
      }
      submitted = true;
      autosave.stop();
      drafts.clear();
      window.MNP_REQUEST_MODULES.NCR_CAR.shared.invalidateDashboard?.();
      const uploadWarning = await uploadAfterCreate(evidences, (file) => uploadNcrAttachment(issued.id, file, "report"), "แนบใหม่ได้ในหน้า NCR");
      if (!card.isConnected) {
        showToast(`ออก NCR เลขที่ ${issued.ncr_no} แล้ว`);
        return;
      }
      stepsApi.showReceipt(card, {
        title: "ออก NCR แล้ว", number: issued.ncr_no, warning: uploadWarning,
        viewHref: `#/ncr?id=${encodeURIComponent(issued.id)}`, viewLabel: "ดู NCR",
        againLabel: "ออกอีกใบ", onAgain: () => renderRoute(),
      });
    });

    const stepper = stepsApi.bindStepper({ form, count: 4, rules: ISSUE_RULES, values: currentValues, onReview: renderReview, scrollTarget: card });
  }

  // ---- ทะเบียน NCR (QA02-FM02) ----
  const LIST_FILTERS = [["open", "ยังไม่ปิด"], ["overdue", "เลยกำหนดตอบ"], ["loss", "รอข้อมูลความสูญเสีย"], ["closed", "ปิดแล้ว"], ["cancelled", "ยกเลิก"], ["all", "ทั้งหมด"]];

  // หมวดสถานะของทะเบียนในหน้าคำร้อง: app.js วางในแถวตัวกรองชุดเดียวกับโมดูลอื่น (requestListFilters) · applied = ข้อความบนปุ่มตัวกรองที่พับอยู่
  function centerStatusFilter(params) {
    const filter = LIST_FILTERS.some(([value]) => value === params.get("ncrStatus")) ? params.get("ncrStatus") : "open";
    return {
      html: hrefSelectHtml({ id: "ncr-filter-status", label: "สถานะ", options: LIST_FILTERS.map(([value, label]) => ({ value, label, href: requestCenterUrl(params, { ncrStatus: value }) })), value: filter }),
      applied: filter === "open" ? "" : `สถานะ ${LIST_FILTERS.find(([value]) => value === filter)[1]}`,
    };
  }

  async function renderList(params, embedded = false) {
    if (!embedded) loadingShell("ncr", "ทะเบียน NCR");
    const statusParam = embedded ? "ncrStatus" : "status";
    const filter = LIST_FILTERS.some(([value]) => value === params.get(statusParam)) ? params.get(statusParam) : "open";
    let query = sb.from("ncr_reports")
      .select("id,ncr_no,status,issue_date,product_name,customer_name,qty_defect,unit,response_due,prevention,signoff_qa_at,signoff_factory_at,signoff_gm_by,signoff_gm_at,cancelled_by,cancelled_at,defect_type:ncr_defect_types(name_th),ncr_responsibilities(share,department_id,responder_id,department:departments(code))")
      .order("issue_date", { ascending: false })
      .order("ncr_no", { ascending: false })
      .limit(300);
    if (embedded && params.get("scope") === "mine") query = query.eq("reporter_id", state.employee.id);
    if (filter === "open") query = query.in("status", OPEN_STATUSES);
    else if (filter === "overdue") query = query.in("status", RESPONSE_PENDING_STATUSES).lt("response_due", todayBangkok());
    else if (filter === "loss") query = query.in("status", window.MNP_NCR_COSTS.ASSESSMENT_STATUSES);
    else if (filter !== "all") query = query.eq("status", filter);
    const { data, error } = await query;
    if (error) throw error;
    let rows = data ?? [];
    const lossByNcr = new Map();
    if (rows.length) {
      const ids = rows.map((row) => row.id);
      const [lossResult, outcomeResult] = await Promise.all([
        sb.from("ncr_losses").select("ncr_id,amount,cost_status,entry_kind").is("voided_at", null).in("ncr_id", ids),
        sb.from("ncr_outcomes").select("ncr_id,cost_reviewed").in("ncr_id", ids),
      ]);
      if (lossResult.error) throw lossResult.error;
      if (outcomeResult.error) throw outcomeResult.error;
      for (const loss of lossResult.data ?? []) {
        if (!lossByNcr.has(loss.ncr_id)) lossByNcr.set(loss.ncr_id, []);
        lossByNcr.get(loss.ncr_id).push(loss);
      }
      // รอข้อมูลความสูญเสีย: กฎเดียวกับแดชบอร์ด (ncr-costs.js lossDataPending) ใช้ทั้งป้ายบนการ์ดและแท็บกรอง
      const outcomes = new Map((outcomeResult.data ?? []).map((item) => [item.ncr_id, item]));
      for (const row of rows) row.lossPending = window.MNP_NCR_COSTS.lossDataPending(row.status, outcomes.get(row.id), window.MNP_NCR_COSTS.summarize(lossByNcr.get(row.id) ?? []));
      if (filter === "loss") rows = rows.filter((row) => row.lossPending);
    }
    // ค้นหาในหน้าคำร้อง: เลขที่ สินค้า ลูกค้า หรือชนิดข้อบกพร่อง (ไม่สนตัวพิมพ์เล็ก/ใหญ่)
    const search = embedded ? (params.get("q") ?? "").trim().toLocaleLowerCase("th-TH") : "";
    if (search) rows = rows.filter((row) => [row.ncr_no, row.product_name, row.customer_name, relation(row.defect_type)?.name_th].some((value) => String(value ?? "").toLocaleLowerCase("th-TH").includes(search)));
    // ระบุชื่อผู้รับผิดชอบใต้สถานะ — ถ้าโหลดรายชื่อไม่ได้ก็แสดงเฉพาะตำแหน่ง/แผนก ไม่ให้ทะเบียนทั้งหน้าพัง
    const staff = rows.some((row) => OPEN_STATUSES.includes(row.status)) ? await loadNcrStaff().catch(() => []) : [];
    // ผู้ปิด/ผู้ยกเลิกอาจเป็นคนที่ปิดบัญชีไปแล้ว จึงใช้รายชื่อที่รวมคนที่ไม่ใช้งานแล้ว
    const directory = rows.some((row) => !OPEN_STATUSES.includes(row.status)) ? await loadEmployeeDirectory().catch(() => new Map()) : new Map();
    // ทะเบียนแบบตารางชุดเดียวกับรายการคำร้อง (registerTableHtml ใน app.js): จอกว้างเรียงคอลัมน์ จอแคบเป็นแถวการ์ดเตี้ย
    const columns = [
      { key: "no", label: "เลขที่", role: "no" },
      { key: "subject", label: "สินค้า/วัตถุดิบ", role: "subject" },
      { key: "defect", label: "ข้อบกพร่อง" },
      { key: "departments", label: "แผนกรับผิดชอบ" },
      { key: "issued", label: "วันที่ออก", sorted: "descending" },
      { key: "loss", label: "ความสูญเสีย" },
      { key: "status", label: "สถานะ", role: "status" },
    ];
    const tableRow = (row) => {
      const href = `#/ncr?id=${encodeURIComponent(row.id)}`;
      const departments = (row.ncr_responsibilities ?? []).map((item) => relation(item.department)?.code).filter(Boolean).join(" + ");
      const entries = lossByNcr.get(row.id);
      const summary = entries ? window.MNP_NCR_COSTS.summarize(entries) : null;
      const defect = [relation(row.defect_type)?.name_th, row.qty_defect !== null && row.qty_defect !== undefined ? `${formatQty(row.qty_defect)} ${row.unit ?? ""}`.trim() : ""].filter(Boolean).join(" · ");
      return {
        className: `status-${row.status}`,
        sort: { issued: row.issue_date ?? "", loss: summary ? summary.net : "" },
        cells: {
          no: registerNoHtml(row.ncr_no, href),
          subject: registerSubjectHtml(row.product_name, href, row.customer_name ?? ""),
          defect: escapeHtml(defect),
          departments: escapeHtml(departments),
          issued: formatDate(row.issue_date),
          loss: `${row.lossPending ? '<span class="badge loss-pending-flag" title="รอข้อมูลความสูญเสีย">รอข้อมูล</span>' : ""}${summary ? `${row.lossPending ? "<br>" : ""}${escapeHtml(formatBaht(summary.net))}${summary.pending ? `<span class="register-sub">รอยืนยัน ${summary.pending} รายการ</span>` : ""}` : ""}`,
          status: `<span class="register-badges">${statusBadgeHtml(row)}${preventionPendingBadge(row)}</span>${ownerChipHtml(row, staff, directory)}`,
        },
      };
    };
    const body = rows.length
      ? `<section class="request-list-panel">${registerTableHtml({ label: "ทะเบียน NCR", columns, rows: rows.map(tableRow) })}</section>`
      : embedded && (search || filter !== "open")
        ? `<section class="card">${emptyState(search ? "ไม่พบ NCR ที่ตรงกับคำค้นนี้" : "ไม่มี NCR ในหมวดนี้ที่คุณมีสิทธิ์เห็น", { hint: "ล้างตัวกรองเพื่อดูทุกใบที่ยังไม่ปิด", action: { href: requestCenterUrl(params, { q: null, ncrStatus: null }), label: "ล้างตัวกรอง" } })}</section>`
        : `<section class="card"><div class="empty">ไม่มี NCR ในหมวดนี้ที่คุณมีสิทธิ์เห็น</div></section>`;
    const capped = (data ?? []).length >= 300 ? `<p class="muted small">แสดงและค้นหาใน 300 ใบล่าสุดของหมวดนี้</p>` : "";
    const filterUrl = (value) => embedded ? requestCenterUrl(params, { ncrStatus: value }) : `#/ncr?status=${value}`;
    // หน้าทะเบียนแบบเดี่ยวใช้เฉพาะโหมดทดสอบ (ไม่มีหน้าคำร้อง ซึ่งเป็นที่อยู่ของปุ่ม "ออก NCR" และลิงก์แดชบอร์ดตามปกติ)
    // จึงต้องมีทางเข้าฟอร์มออกใบและแดชบอร์ดจากทะเบียนโดยตรง
    const headerLinks = (modules.NCR_CAR.headerLinks ?? []).map((link) => `<a class="btn secondary" href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join("");
    // ในหน้าคำร้อง (embedded) หัวโมดูล NCR/CAR บอกแล้ว ไม่ซ้อนหัว "ทะเบียน NCR" อีกชั้น
    const content = `
      ${embedded ? "" : `<div class="page-heading"><div><div class="eyebrow">QA02-FM02</div><h1>ทะเบียน NCR</h1><p>NCR ที่คุณเกี่ยวข้อง</p></div><div class="ncr-heading-status">${headerLinks}${state.employee?.isSandbox
        ? '<a class="btn" id="sandbox-issue-ncr" href="#/ncr?new=1"><span class="plus-icon" aria-hidden="true"></span> ออก NCR</a>'
        : '<a class="btn secondary" href="#/requests">ไปหน้าคำร้อง →</a>'}</div></div>`}
      ${embedded ? "" : `<div class="list-filters">${hrefSelectHtml({ id: "ncr-filter-status", label: "สถานะ", options: LIST_FILTERS.map(([value, label]) => ({ value, label, href: filterUrl(value) })), value: filter })}</div>`}
      ${capped}${body}`;
    if (embedded) return `<section class="request-center-ncr">${content}</section>`;
    app.innerHTML = shell(content, "ncr", "ทะเบียน NCR");
    bindShell();
  }

  async function renderIssuePage() {
    loadingShell("ncr", "ออก NCR");
    const defectTypes = await loadDefectTypes();
    const content = `<div class="page-heading"><div><div class="eyebrow">QA02-FM01 Rev.00</div><h1>ออก NCR</h1><p>ใบรายงานผลิตภัณฑ์ที่ไม่เป็นไปตามข้อกำหนด (Non Conforming Report)</p></div></div>${issueFormHtml(defectTypes, state.employee)}`;
    app.innerHTML = shell(content, "ncr", "ออก NCR");
    bindShell();
    bindIssueForm();
  }

  // ---- รายละเอียด + ฟอร์มของแต่ละขั้น ----
  // full = กินเต็มแถว (ข้อความยาวอย่างรายละเอียดปัญหา/หมายเหตุ)
  function definition(label, value, full = false) {
    return `<div class="definition${full ? " full" : ""}"><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`;
  }

  const STEP_LABELS = { qa: "ผู้จัดการแผนก QA", factory: "ผู้จัดการโรงงาน", gm: "ผู้จัดการทั่วไป" };

  function nextSigner(ncr) {
    if (!ncr.signoff_qa_at) return { key: "qa", label: "ผู้จัดการแผนก QA" };
    if (!ncr.signoff_factory_at) return { key: "factory", label: "ผู้จัดการโรงงาน" };
    return { key: "gm", label: "ผู้จัดการทั่วไป" };
  }

  function canSignNext(ncr, employee) {
    const signer = nextSigner(ncr).key;
    if (signer === "qa") return isQaManager(employee);
    if (signer === "factory") return roleCode(employee) === "factory_manager";
    // ขั้น ผจก.ทั่วไป นับบัญชี admin ตามบทบาทหลักในการทำงาน (ตรงกับ app_ncr_signoff / app_ncr_request_info, migration 20261102010000)
    return workingRoleCode(employee) === "general_manager";
  }

  // ช่องเลือกผู้ตอบของแผนกหนึ่ง (ไม่บังคับ): ค่าว่าง = ไม่ระบุ ทุกคนที่เข้าเกณฑ์ในแผนกตอบได้
  // current = id ผู้ที่ระบุอยู่ตอนนี้ — ถ้าไม่อยู่ในรายชื่อที่เลือกได้ (เช่น ปิดบัญชีแล้ว) ยังแสดงเป็นตัวเลือกที่เลือกอยู่
  function responderSelectHtml(id, candidates, { current = null, directory = new Map(), disabled = false } = {}) {
    const options = candidates.map((person) => `<option value="${escapeHtml(person.id)}"${person.id === current ? " selected" : ""}>${escapeHtml(personLabel(person))}</option>`);
    if (current && !candidates.some((person) => person.id === current)) {
      options.unshift(`<option value="${escapeHtml(current)}" selected>${escapeHtml(personName(directory, current))} (ใช้งานไม่ได้แล้ว)</option>`);
    }
    return `<select class="select" id="${escapeHtml(id)}" name="responder"${disabled ? " disabled" : ""}><option value="">ไม่ระบุ — ทุกคนในแผนกตอบได้</option>${options.join("")}</select>`;
  }

  // ช่องของส่วนที่ 3 ใช้ร่วมกันระหว่างฟอร์มตอบ NCR และฟอร์มแก้ไขส่วนที่ 3 (แก้ไขมีกำหนดเสร็จทั้งสองวันเพิ่ม และบอกว่าลบแนวทางป้องกันได้เมื่อไร)
  function responseFieldsHtml(ncr, { idPrefix = "ncr", editing = false } = {}) {
    const dateField = (name, label, value) => `<div class="field" data-field="${name}"><label for="${idPrefix}-${name.replaceAll("_", "-")}">${label} ${REQUIRED}</label><input class="input" type="date" id="${idPrefix}-${name.replaceAll("_", "-")}" name="${name}" value="${escapeHtml(value ?? "")}"></div>`;
    const preventionHint = editing ? "ลบได้เฉพาะตอนรอ QA ติดตาม (หลัง QA ปิดประเด็นต้องมีแนวทางป้องกันเสมอ)" : "ส่งภายหลังได้หลังวิเคราะห์เสร็จ";
    return `<fieldset class="field ncr-fieldset" data-field="causes"><legend>เกิดจาก (4M+E) ${REQUIRED}</legend>${checksHtml("causes", CAUSES, ncr.causes ?? [])}</fieldset>
        <div class="field" data-field="root_cause"><label for="${idPrefix}-root-cause">สาเหตุของปัญหา ${REQUIRED}</label><textarea class="textarea" id="${idPrefix}-root-cause" name="root_cause" maxlength="5000" data-min-length="5">${escapeHtml(ncr.root_cause ?? "")}</textarea><small>อย่างน้อย 5 ตัวอักษร</small></div>
        <div class="form-grid">
          <div class="field full" data-field="correction"><label for="${idPrefix}-correction">แนวทางการแก้ไขปัญหา ${REQUIRED}</label><textarea class="textarea" id="${idPrefix}-correction" name="correction" maxlength="5000" data-min-length="5">${escapeHtml(ncr.correction ?? "")}</textarea><small>อย่างน้อย 5 ตัวอักษร</small></div>
          ${editing ? dateField("correction_due", "กำหนดแก้ไข", ncr.correction_due) : ""}
          <div class="field full" data-field="prevention"><label for="${idPrefix}-prevention">แนวทางการป้องกันไม่ให้เกิดซ้ำ (ถ้ามี)</label><textarea class="textarea" id="${idPrefix}-prevention" name="prevention" maxlength="5000">${escapeHtml(ncr.prevention ?? "")}</textarea><small>${preventionHint}</small></div>
          ${editing ? dateField("prevention_due", "กำหนดส่งแนวทางป้องกัน", ncr.prevention_due) : ""}
        </div>`;
  }

  function actionForms(ncr, employee, departments, openInfoRequest = null, staff = []) {
    const forms = [];
    const respondable = canRespond(ncr, employee);
    if (ncr.status === "awaiting_disposition" && roleCode(employee) === "factory_manager") {
      // ช่องระบุผู้ตอบของแต่ละแผนกโผล่เมื่อติ๊กแผนกนั้น (bindResponderPicks) แผนกที่ไม่มีพนักงาน/หัวหน้าที่ใช้งานอยู่ไม่มีช่อง
      const responderPicks = departments.map((department) => {
        const candidates = responderCandidates(staff, department.id);
        return candidates.length
          ? `<div class="field ncr-responder-pick" data-responder-dept="${escapeHtml(department.id)}" hidden><label for="ncr-responder-${escapeHtml(department.id)}">ผู้ตอบของ ${escapeHtml(department.code)}</label>${responderSelectHtml(`ncr-responder-${department.id}`, candidates, { disabled: true })}</div>`
          : "";
      }).join("");
      forms.push(`<form class="ncr-action" data-action="dispose" novalidate><div class="ncr-form-message"></div>
        <h3>ส่วนที่ 2 — ความเห็นผู้บริหารโรงงาน</h3>
        <fieldset class="field ncr-fieldset" data-field="dispositions"><legend>วิธีจัดการ ${REQUIRED}</legend>${checksHtml("dispositions", DISPOSITIONS)}</fieldset>
        <fieldset class="field ncr-fieldset" data-field="department_ids"><legend>แผนกที่รับผิดชอบ ${REQUIRED} <small class="muted">(เลือกได้หลายแผนก ระบบแบ่งสัดส่วนเท่ากันให้)</small></legend>
          <div class="ncr-checks">${departments.map((department) => `<label class="ncr-check"><input type="checkbox" name="department_ids" value="${escapeHtml(department.id)}"><span>${escapeHtml(department.code)} · ${escapeHtml(department.name_th)}</span></label>`).join("")}</div>
        </fieldset>
        ${responderPicks ? `<div class="ncr-responder-picks">${responderPicks}</div>` : ""}
        <div class="field"><label for="ncr-dispose-note">หมายเหตุ</label><input class="input" id="ncr-dispose-note" name="note" maxlength="1000"></div>
        ${evidenceFieldHtml("ncr-dispose-evidence", "แนบไฟล์เพิ่มเติม (ถ้ามี)", { hint: false })}
        <div class="form-actions"><button class="btn" type="submit">บันทึกและส่งแผนก (ตอบภายใน ${formatDate(ncr.response_due)})</button></div></form>`);
    }
    if (ncr.status === "awaiting_response" && respondable) {
      forms.push(`<form class="ncr-action" data-action="respond" novalidate><div class="ncr-form-message"></div>
        <h3>ส่วนที่ 3 — ตอบ NCR</h3>
        ${responseDueNote(ncr)}
        ${responseFieldsHtml(ncr)}
        ${evidenceFieldHtml("ncr-respond-evidence", "แนบหลักฐาน (ถ้ามี) เช่น รูปหลังแก้ไข เอกสาร WI ที่ปรับ", { hint: false })}
        <div class="form-actions"><button class="btn" type="submit">ส่งคำตอบ</button></div></form>`);
    }
    // ส่งได้ครั้งเดียว ถ้าต้องแก้หลังส่งแล้ว QA ส่งกลับให้แผนกแก้ในฟอร์มตอบ NCR (app_ncr_submit_prevention ตรวจซ้ำ)
    if (ncr.status === "awaiting_followup" && !ncr.prevention && respondable) {
      forms.push(`<form class="ncr-action" data-action="submit_prevention" novalidate><div class="ncr-form-message"></div>
        <h3>ส่วนที่ 3 — แนวทางการป้องกันไม่ให้เกิดซ้ำ</h3>
        <p class="muted small">ส่งภายใน <strong>${formatDate(ncr.prevention_due)}</strong> · ส่งได้ครั้งเดียว ถ้าต้องแก้ภายหลัง QA จะส่งกลับให้แก้ไขคำตอบ · QA ปิดประเด็นได้เมื่อได้รับแนวทางป้องกันแล้ว</p>
        <div class="field" data-field="prevention"><label for="ncr-prevention-later">แนวทางการป้องกันไม่ให้เกิดซ้ำ ${REQUIRED}</label><textarea class="textarea" id="ncr-prevention-later" name="prevention" maxlength="5000"></textarea></div>
        ${evidenceFieldHtml("ncr-prevention-evidence", "แนบหลักฐาน (ถ้ามี) เช่น WI ที่ปรับ ผลวิเคราะห์", { hint: false })}
        <div class="form-actions"><button class="btn" type="submit">ส่งแนวทางป้องกัน</button></div></form>`);
    }
    if (ncr.status === "awaiting_followup" && isQa(employee)) {
      forms.push(`<form class="ncr-action" data-action="followup" novalidate><div class="ncr-form-message"></div>
        <h3>ส่วนที่ 4 — สรุปผลการติดตาม</h3>
        ${ncr.prevention ? "" : `<p class="ncr-due-note">แผนกยังไม่ส่งแนวทางป้องกันไม่ให้เกิดซ้ำ (กำหนด ${formatDate(ncr.prevention_due)}) · ติดตามผลการแก้ไขและส่งกลับได้ แต่ปิดประเด็นได้เมื่อได้รับแนวทางป้องกันแล้ว</p>`}
        <fieldset class="field ncr-fieldset" data-field="result"><legend class="sr-only">ผลการติดตาม (จำเป็น)</legend>${radiosHtml("result", { close: "ปิดประเด็นความไม่สอดคล้อง", return: "ส่งกลับให้แผนกแก้ไขคำตอบ" })}</fieldset>
        <p class="muted small">ปิดประเด็นไม่ได้หรือเกิดซ้ำ ให้ออก CAR จากการ์ด NCR/CAR ในหน้าสร้างคำร้อง</p>
        <div class="field" data-field="note"><label for="ncr-followup-note">บันทึกการติดตาม (จำเป็นเมื่อส่งกลับ)</label><input class="input" id="ncr-followup-note" name="note" maxlength="2000"></div>
        ${evidenceFieldHtml("ncr-followup-evidence", "แนบไฟล์เพิ่มเติม (ถ้ามี)", { hint: false })}
        <div class="form-actions"><button class="btn" type="submit">บันทึกผล</button></div></form>`);
    }
    if (ncr.status === "awaiting_signoff" && canSignNext(ncr, employee)) {
      forms.push(`<form class="ncr-action" data-action="signoff"><div class="ncr-form-message"></div>
        <h3>ลงนามปิด NCR ในฐานะ${escapeHtml(nextSigner(ncr).label)}</h3>
        <div class="form-actions"><button class="btn" type="submit">ลงนาม</button></div></form>`);
      forms.push(`<form class="ncr-action" data-action="request_info" novalidate><div class="ncr-form-message"></div>
        <h3>ขอข้อมูลเพิ่มเติมก่อนลงนาม</h3>
        <p class="muted small">ผู้ตอบของแผนกได้รับข้อความ ตอบแล้วใบกลับมารอคุณลงนาม</p>
        <div class="field" data-field="note"><label for="ncr-info-request">ข้อมูลที่ต้องการ ${REQUIRED}</label><textarea class="textarea" id="ncr-info-request" name="note" maxlength="2000"></textarea></div>
        ${evidenceFieldHtml("ncr-info-request-evidence", "แนบไฟล์เพิ่มเติม (ถ้ามี)", { hint: false })}
        <div class="form-actions"><button class="btn secondary" type="submit">ขอข้อมูลเพิ่มเติม</button></div></form>`);
    }
    if (ncr.status === "awaiting_info" && respondable) {
      forms.push(`<form class="ncr-action" data-action="answer_info" novalidate><div class="ncr-form-message"></div>
        <h3>ให้ข้อมูลเพิ่มเติม</h3>
        ${openInfoRequest ? `<p class="muted small">${escapeHtml(STEP_LABELS[openInfoRequest.step] ?? "ผู้ลงนาม")} ขอ: <strong>${escapeHtml(openInfoRequest.request_note)}</strong></p>` : ""}
        <div class="field" data-field="note"><label for="ncr-info-answer">ข้อมูลที่ตอบ ${REQUIRED}</label><textarea class="textarea" id="ncr-info-answer" name="note" maxlength="5000"></textarea></div>
        ${evidenceFieldHtml("ncr-info-evidence", "แนบหลักฐาน (ถ้ามี) เช่น เอกสาร รูปภาพ ผลตรวจ", { hint: false })}
        <div class="form-actions"><button class="btn" type="submit">ส่งข้อมูล</button></div></form>`);
    }
    if (OPEN_STATUSES.includes(ncr.status) && isQaManager(employee)) {
      forms.push(`<form class="ncr-action" data-action="cancel" novalidate><div class="ncr-form-message"></div>
        <h3>ยกเลิก NCR</h3><p class="muted small">เลขที่ยังอยู่ในทะเบียนพร้อมสถานะ "ยกเลิก" ไม่นำกลับมาใช้ใหม่</p>
        <div class="field" data-field="reason"><label for="ncr-cancel-reason">เหตุผล ${REQUIRED}</label><input class="input" id="ncr-cancel-reason" name="reason" maxlength="1000"></div>
        ${evidenceFieldHtml("ncr-cancel-evidence", "แนบไฟล์เพิ่มเติม (ถ้ามี)", { hint: false })}
        <div class="form-actions"><button class="btn danger" type="submit">ยกเลิก NCR</button></div></form>`);
    }
    return forms;
  }

  // ---- แก้ไขส่วนที่ 1–4 ที่กรอกไปแล้ว (ฟอร์มซ่อนอยู่ในการ์ดของส่วนนั้น เปิดด้วยปุ่ม "แก้ไข") ----
  // ใช้ช่องชุดเดียวกับฟอร์มของขั้นตอนปกติ (ออก NCR · พิจารณา · ตอบ · ติดตาม) ใส่ค่าปัจจุบันไว้ให้ และต้องระบุเหตุผลการแก้ไขทุกครั้ง
  // ส่งเวอร์ชัน (ncr.updated_at) ที่เห็นตอนเปิดหน้าไปกับ RPC ถ้ามีผู้อื่นแก้ไปก่อนจะได้ NCR_EDIT_CONFLICT (ดู app_ncr_edit_* ใน migration 20270123010000)
  const EDIT_SECTION_ACTIONS = Object.freeze({ 1: "edit_section1", 2: "edit_section2", 3: "edit_section3", 4: "edit_section4" });
  const EDIT_REASON_MAX = 1000;

  function editFormShell(section, ncr, fieldsHtml, attrs = "") {
    return `<form class="ncr-action ncr-edit-form" data-action="${EDIT_SECTION_ACTIONS[section]}" data-edit-form="${section}"${attrs} hidden novalidate><div class="ncr-form-message"></div>
        ${fieldsHtml}
        <div class="field full" data-field="edit_reason"><label for="ncr-edit${section}-reason">เหตุผลการแก้ไข ${REQUIRED}</label><input class="input" id="ncr-edit${section}-reason" name="edit_reason" maxlength="${EDIT_REASON_MAX}" autocomplete="off"></div>
        <div class="form-actions"><button class="btn" type="submit">บันทึกการแก้ไข</button><button class="btn secondary" type="button" data-edit-cancel="${section}">ยกเลิก</button></div></form>`;
  }

  function editReportFormHtml(ncr, defectTypes) {
    const idPrefix = "ncr-edit1";
    const text = (name, label, options = {}) => textFieldHtml(name, label, { idPrefix, value: ncr[name], ...options });
    const currentType = relation(ncr.defect_type);
    // ประเภทที่ใบใช้อยู่แต่ถูกปิดใช้งานแล้วยังเลือกค้างไว้ได้ (ฐานข้อมูลอนุญาตเฉพาะค่าเดิมของใบ)
    const types = currentType?.code && !defectTypes.some((type) => type.code === currentType.code)
      ? [{ code: currentType.code, name_th: `${currentType.name_th} (ปิดใช้งานแล้ว)` }, ...defectTypes] : defectTypes;
    return editFormShell(1, ncr, `<div class="form-grid">
          ${text("product_code", "รหัสสินค้า/วัตถุดิบ")}
          ${text("product_name", "ชื่อสินค้า/วัตถุดิบ", { required: true, max: 300 })}
          ${text("customer_name", "ชื่อลูกค้า/พ่อค้า", { max: 200 })}
          ${text("customer_code", "รหัสลูกค้า", { max: 50 })}
          ${text("po_no", "เลขที่ใบสั่งซื้อ/ใบส่งของ")}
          ${text("lot_no", "ล็อต")}
          ${text("qty_total", "จำนวนทั้งหมด", { required: true, type: "number" })}
          ${text("qty_sampled", "จำนวนสุ่ม", { type: "number" })}
          ${text("qty_defect", "จำนวนที่พบปัญหา", { required: true, type: "number" })}
          ${text("qty_returned", "จำนวนที่ส่งคืน", { type: "number" })}
          ${unitFieldHtml(ncr.unit ?? "", idPrefix)}
          ${defectTypeFieldHtml(types, currentType?.code ?? "", idPrefix)}
          ${sourceFieldHtml(ncr.source ?? "")}
          ${descriptionFieldHtml(ncr.description ?? "", idPrefix)}
        </div>`);
  }

  // departments = แผนกที่เปิดใช้งานทั้งหมด · แผนกที่ใบรับผิดชอบอยู่แล้วแต่ปิดใช้งานไปแล้วยังติ๊กค้างไว้ได้
  function editDispositionFormHtml(ncr, departments) {
    const chosen = new Set((ncr.ncr_responsibilities ?? []).map((item) => item.department_id));
    const listed = new Set(departments.map((department) => department.id));
    const extra = (ncr.ncr_responsibilities ?? []).filter((item) => !listed.has(item.department_id))
      .map((item) => ({ id: item.department_id, code: relation(item.department)?.code ?? "", name_th: relation(item.department)?.name_th ?? "" }));
    return editFormShell(2, ncr, `<fieldset class="field ncr-fieldset" data-field="dispositions"><legend>วิธีจัดการ ${REQUIRED}</legend>${checksHtml("dispositions", DISPOSITIONS, ncr.dispositions ?? [])}</fieldset>
        <fieldset class="field ncr-fieldset" data-field="department_ids"><legend>แผนกที่รับผิดชอบ ${REQUIRED} <small class="muted">(เลือกได้หลายแผนก ระบบแบ่งสัดส่วนเท่ากันให้)</small></legend>
          <div class="ncr-checks">${[...departments, ...extra].map((department) => `<label class="ncr-check"><input type="checkbox" name="department_ids" value="${escapeHtml(department.id)}"${chosen.has(department.id) ? " checked" : ""}><span>${escapeHtml(department.code)} · ${escapeHtml(department.name_th)}</span></label>`).join("")}</div>
        </fieldset>
        <div class="field" data-field="note"><label for="ncr-edit2-note">หมายเหตุ</label><input class="input" id="ncr-edit2-note" name="note" maxlength="1000" value="${escapeHtml(ncr.disposition_note ?? "")}"></div>`);
  }

  // หลัง QA ปิดประเด็นแล้ว (ไม่ใช่รอ QA ติดตาม) แนวทางป้องกันต้องมีเสมอ — ตรงกับ NCR_EDIT_PREVENTION_REQUIRED
  const editResponseFormHtml = (ncr) => editFormShell(3, ncr, responseFieldsHtml(ncr, { idPrefix: "ncr-edit3", editing: true }), ncr.status === "awaiting_followup" ? "" : ' data-prevention-required="true"');

  // ใบที่ QA ส่งกลับ (รอแผนกตอบ) ต้องมีบันทึกเหตุผลที่ส่งกลับเสมอ — ตรงกับ NCR_RETURN_NOTE_REQUIRED แต่ใบที่รอแผนกตอบเพราะ ผจก.โรงงานเปลี่ยนแผนกไม่บังคับ
  // (ดูแถวล่าสุดของ followup_return / edit_reopen_response ในประวัติสถานะ)
  function editFollowupFormHtml(ncr, statusHistory) {
    const required = window.MNP_NCR_SECTION_EDIT.followupNoteRequired(ncr, statusHistory);
    return editFormShell(4, ncr, `<div class="field" data-field="followup_note"><label for="ncr-edit4-note">บันทึกการติดตาม${required ? ` ${REQUIRED}` : ""}</label><input class="input" id="ncr-edit4-note" name="followup_note" maxlength="2000" value="${escapeHtml(ncr.followup_note ?? "")}"></div>`, required ? ' data-note-required="true"' : "");
  }

  // พนักงานที่ใช้ระบุชื่อผู้รับผิดชอบและเลือกเป็นผู้ตอบ — เฉพาะที่ยังใช้งานอยู่ (RLS ซ่อนคนที่ปิดบัญชีแล้วอยู่แล้ว) พร้อมบทบาทและแผนก
  async function loadNcrStaff() {
    // โหมดทดสอบ: ใบทดสอบมีแต่บัญชีทดสอบ (persona) ซึ่ง RLS ซ่อนจากตาราง employees จึงใช้รายชื่อที่ฐานข้อมูลส่งให้ admin
    if (state.employee?.isSandbox) return [...(state.sandbox?.personas ?? [])];
    const [{ data, error }, { data: roles, error: rolesError }] = await Promise.all([
      sb.from("employees")
        .select("id,employee_no,first_name,last_name,department_id,acting_role_id,role:roles(code),department:departments(code)")
        .eq("is_active", true),
      sb.from("roles").select("id,code"),
    ]);
    if (error) throw error;
    if (rolesError) throw rolesError;
    // บทบาทหลักในการทำงานของบัญชี admin — embed ไม่ได้เพราะ acting_role_id ตั้งใจไม่มี foreign key ไป roles (migration 20261003010000)
    const roleById = new Map((roles ?? []).map((role) => [role.id, role]));
    return (data ?? []).filter((person) => !isLabOnlyPerson(person)).map((person) => ({ ...person, actingRole: roleById.get(person.acting_role_id) ?? null }));
  }

  const MAX_NAMES = 3;
  const staffNames = (list) => {
    const names = list.map((person) => `${person.first_name} ${person.last_name}`).sort((a, b) => a.localeCompare(b, "th"));
    return names.length > MAX_NAMES ? `${names.slice(0, MAX_NAMES).join(", ")} และอีก ${names.length - MAX_NAMES} คน` : names.join(", ");
  };
  const withNames = (label, list) => (list.length ? `${label} (${staffNames(list)})` : label);

  // ใครต้องทำอะไรในสถานะปัจจุบัน — ใช้ทั้งในหน้ารายละเอียด (waitingText) และทะเบียน NCR (statusBadgeHtml)
  // ผู้รับผิดชอบตรงกับผู้ที่ฐานข้อมูลส่งแจ้งเตือน/อนุญาตให้ทำขั้นนั้น (private.ncr_audience และ RPC ของแต่ละขั้น)
  // staff = ผลของ loadNcrStaff() ถ้าไม่ส่งมา (หรือหาคนไม่เจอ) จะแสดงเฉพาะตำแหน่ง/แผนก
  function waitingOn(ncr, allStaff = []) {
    const staff = allStaff.filter((person) => !isLabOnlyPerson(person));
    const hasRole = (person, codes) => codes.includes(relation(person.role)?.code);
    const respondersOf = (departmentId) => staff.filter((person) => person.department_id === departmentId && isResponderRole(person));
    const qaStaff = staff.filter((person) => relation(person.department)?.code === "QA");
    if (ncr.status === "awaiting_disposition") {
      return { party: withNames("ผู้จัดการโรงงาน", staff.filter((person) => hasRole(person, ["factory_manager"]))), action: "พิจารณา" };
    }
    if (ncr.status === "awaiting_response" || ncr.status === "awaiting_info") {
      // ระบุผู้ตอบแล้ว = คนนั้นคนเดียว (ไม่พบในรายชื่อที่ใช้งานอยู่ก็ยังบอกว่าระบุไว้) ไม่ระบุ = พนักงานและหัวหน้าทั้งแผนก
      const parts = (ncr.ncr_responsibilities ?? [])
        .map((item) => ({ code: relation(item.department)?.code, id: item.department_id, responderId: item.responder_id }))
        .filter((item) => item.code)
        .map((item) => {
          if (!item.responderId) return withNames(item.code, respondersOf(item.id));
          const named = staff.find((person) => person.id === item.responderId);
          return named ? `${item.code} (${named.first_name} ${named.last_name} · ผู้ตอบที่ระบุ)` : `${item.code} (ผู้ตอบที่ระบุ)`;
        });
      return { party: parts.length ? parts.map((part) => `แผนก ${part}`).join(" · ") : "แผนกที่รับผิดชอบ", action: ncr.status === "awaiting_info" ? "ให้ข้อมูลเพิ่มเติม" : "ตอบ" };
    }
    if (ncr.status === "awaiting_followup") return { party: withNames("แผนก QA", qaStaff), action: "ติดตามผล" };
    if (ncr.status === "awaiting_signoff") {
      const signer = nextSigner(ncr);
      const holders = { qa: qaStaff.filter((person) => hasRole(person, DEPT_MANAGER_ROLE_CODES)), factory: staff.filter((person) => hasRole(person, ["factory_manager"])), gm: staff.filter((person) => workingRoleCode(person) === "general_manager") }[signer.key];
      return { party: withNames(signer.label, holders), action: "ลงนาม" };
    }
    return null;
  }

  function waitingText(ncr, staff = []) {
    const waiting = waitingOn(ncr, staff);
    if (!waiting) return "";
    const due = formatDate(ncr.response_due);
    if (ncr.status === "awaiting_disposition") return `${waiting.party} ${waiting.action} (แผนกต้องตอบภายใน ${due})`;
    if (ncr.status === "awaiting_response") return `${waiting.party} ${waiting.action}ภายใน ${due}`;
    if (ncr.status === "awaiting_followup" && !ncr.prevention) return `${waiting.party} ${waiting.action} · แผนกที่รับผิดชอบส่งแนวทางป้องกันภายใน ${formatDate(ncr.prevention_due)}`;
    return `${waiting.party} ${waiting.action}`;
  }

  function canEditLosses(ncr, employee) {
    // ลงยอดย้อนหลังได้หลังปิด NCR แล้ว ล็อกเฉพาะใบที่ยกเลิก (ตรงกับ app_ncr_record_loss / app_ncr_review_costs / app_ncr_void_loss)
    if (ncr.status === "cancelled") return false;
    // ทั้งใบจริงและใบทดสอบ: ผจก.ทั่วไป ผจก.โรงงาน ผช.ผจก.โรงงาน และ ผจก./ผช.ผจก.แผนก QA เท่านั้น ไม่ขึ้นกับแผนกที่รับผิดชอบ
    // นับ admin ตามบทบาทหลักในการทำงานด้วย (ตรงกับ private.can_edit_ncr_losses, migration 20261101010000)
    const role = workingRoleCode(employee);
    return LOSS_EDITOR_ROLE_CODES.includes(role) || (isQa(employee) && DEPT_MANAGER_ROLE_CODES.includes(role));
  }

  // ผจก.โรงงานระบุ/เปลี่ยน/ยกเลิกผู้ตอบของแต่ละแผนกได้ตราบที่แผนกยังมีงานต้องทำ (ตรงกับ app_ncr_assign_responder)
  // ใช้เมื่อผู้ที่ระบุไว้ลา/ลาออก หรือต้องการเปลี่ยนคน — ไม่เช่นนั้นใบจะค้างเพราะคนอื่นในแผนกตอบแทนไม่ได้
  const RESPONDER_EDIT_STATUSES = ["awaiting_response", "awaiting_followup", "awaiting_info"];
  function responderSectionHtml(ncr, employee, staff, directory) {
    if (roleCode(employee) !== "factory_manager" || !RESPONDER_EDIT_STATUSES.includes(ncr.status)) return "";
    const rows = (ncr.ncr_responsibilities ?? []).map((item) => {
      const candidates = responderCandidates(staff, item.department_id);
      if (!candidates.length && !item.responder_id) return "";
      return `<form class="ncr-action ncr-responder-form" data-action="assign_responder" data-department-id="${escapeHtml(item.department_id)}"><div class="ncr-form-message"></div>
        <div class="field"><label for="ncr-assign-${escapeHtml(item.department_id)}">ผู้ตอบของ ${escapeHtml(relation(item.department)?.code ?? "")}</label>${responderSelectHtml(`ncr-assign-${item.department_id}`, candidates, { current: item.responder_id, directory })}</div>
        <div class="form-actions"><button class="btn secondary" type="submit">บันทึกผู้ตอบ${relation(item.department)?.code ? ` ${escapeHtml(relation(item.department).code)}` : "ของแผนก"}</button></div></form>`;
    }).join("");
    // เป็นงานที่ต้องกรอก จึงอยู่ในการ์ด "สิ่งที่คุณต้องดำเนินการ" (ผู้เรียกวางให้)
    return rows ? `<div class="ncr-action-group"><h3>ผู้ตอบของแผนก (ถ้ามี)</h3>${rows}</div>` : "";
  }

  // สิทธิ์ในการ์ดความสูญเสีย: "full" = ผู้ยืนยันยอด (ใส่ แก้ ยืนยัน ยกเลิก ติ๊กประเมินครบ) · "estimate" = ผู้ตอบ NCR ใบนั้น
  // ใส่และแก้ได้เฉพาะยอดประมาณการ (ตรงกับ app_ncr_record_loss, migration 20261115010000) · false = ดูอย่างเดียว
  function lossAccess(ncr, employee) {
    if (ncr.status === "cancelled") return false;
    if (canEditLosses(ncr, employee)) return "full";
    return canRespond(ncr, employee) ? "estimate" : false;
  }
  const lossSectionHtml = (ncr, losses, directory, access, embedded = false) => window.MNP_NCR_LOSS_UI.render(ncr, losses, directory, access, todayBangkok(), formatBaht, formatQty, embedded);

  const HISTORY_LABELS = {
    issue: "ออก NCR", dispose: "ผู้จัดการโรงงานพิจารณา", respond: "แผนกตอบ NCR", prevention: "แผนกส่งแนวทางป้องกัน", followup_close: "QA ปิดประเด็น",
    followup_return: "QA ส่งกลับให้แก้ไขคำตอบ", signoff_qa: "ผู้จัดการแผนก QA ลงนาม", signoff_factory: "ผู้จัดการโรงงานลงนาม",
    signoff_gm: "ผู้จัดการทั่วไปลงนาม", request_info: "ผู้ลงนามขอข้อมูลเพิ่มเติม", answer_info: "แผนกให้ข้อมูลเพิ่มเติม", assign_responder: "ผู้จัดการโรงงานระบุผู้ตอบ", cancel: "ยกเลิก NCR", attachment: "แนบไฟล์หลักฐาน",
    loss_record: "บันทึก/แก้ไขความสูญเสีย", outcome_record: "บันทึกผลดำเนินการจริง", cost_review: "สรุปการประเมินความสูญเสีย",
    edit_section1: "แก้ไขส่วนที่ 1 (ผู้รายงาน)", edit_section2: "แก้ไขส่วนที่ 2 (ความเห็นผู้บริหารโรงงาน)", edit_section3: "แก้ไขส่วนที่ 3 (คำตอบของแผนก)", edit_section4: "แก้ไขส่วนที่ 4 (การติดตาม)",
    signoff_reset: "ล้างลายเซ็น เริ่มลงนามใหม่", edit_reopen_response: "ส่งกลับให้แผนกตอบใหม่ (แผนกที่รับผิดชอบเปลี่ยน)",
  };

  async function renderDetail(id) {
    loadingShell("ncr", "NCR");
    const employee = state.employee;
    const [ncrResult, lossResult, historyResult, attachmentResult, directory, outcomeResult, staff, infoResult, editResult] = await Promise.all([
      sb.from("ncr_reports").select("*,defect_type:ncr_defect_types(code,name_th),reporter_department:departments!ncr_reports_reporter_department_id_fkey(code),ncr_responsibilities(share,department_id,responder_id,department:departments(code,name_th))").eq("id", id).maybeSingle(),
      sb.from("ncr_losses").select("*").eq("ncr_id", id).order("recorded_at"),
      sb.from("ncr_status_history").select("*").eq("ncr_id", id).order("id"),
      sb.from("ncr_attachments").select("*").eq("ncr_id", id).order("created_at"),
      loadEmployeeDirectory(),
      sb.from("ncr_outcomes").select("*").eq("ncr_id", id).maybeSingle(),
      loadNcrStaff().catch(() => []),
      // ถ้าฐานข้อมูลยังไม่มีตารางนี้ (ยังไม่ได้ push migration) ก็แสดงใบตามปกติ ไม่ให้หน้าทั้งหน้าพัง
      sb.from("ncr_info_requests").select("*").eq("ncr_id", id).order("requested_at").then((result) => (result.error ? { data: [] } : result)),
      // เช่นเดียวกัน: ฐานข้อมูลที่ยังไม่มีตารางประวัติการแก้ไข (migration 20270123010000) ไม่แสดงปุ่ม "แก้ไข" และไม่แสดงประวัติ ใบอื่นทุกอย่างแสดงตามปกติ
      sb.from("ncr_edit_history").select("*").eq("ncr_id", id).order("id").then((result) => (result.error ? { data: [], error: result.error } : result), (error) => ({ data: [], error })),
    ]);
    if (ncrResult.error) throw ncrResult.error;
    if (lossResult.error) throw lossResult.error;
    if (historyResult.error) throw historyResult.error;
    if (attachmentResult.error) throw attachmentResult.error;
    if (outcomeResult.error) throw outcomeResult.error;
    const attachments = attachmentResult.data ?? [];
    const ncr = ncrResult.data;
    if (!ncr) {
      app.innerHTML = shell(`<div class="empty"><h2>ไม่พบ NCR</h2><p>${escapeHtml(ERROR_MESSAGES.NCR_NOT_FOUND)}</p><a class="btn secondary" href="#/ncr">กลับไป NCR/CAR</a></div>`, "ncr", "NCR");
      bindShell();
      return;
    }
    ncr.outcome = outcomeResult.data;
    const SECTION_EDIT = window.MNP_NCR_SECTION_EDIT;
    const editSupported = !editResult.error;
    const canEdit = (section) => editSupported && SECTION_EDIT.canEditSection(section, ncr, employee);
    let departments = [];
    if ((ncr.status === "awaiting_disposition" && roleCode(employee) === "factory_manager") || canEdit(2)) {
      const { data, error } = await sb.from("departments").select("id,code,name_th").eq("is_active", true).order("code");
      if (error) throw error;
      departments = data ?? [];
    }
    // ประเภทข้อบกพร่องของฟอร์มแก้ไขส่วนที่ 1: โหลดไม่ได้ = ไม่เปิดฟอร์มนั้น (ดีกว่าเปิดฟอร์มที่เลือกประเภทไม่ได้)
    const defectTypes = canEdit(1) ? await loadDefectTypes().catch(() => null) : null;
    const editForms = {
      1: canEdit(1) && defectTypes ? editReportFormHtml(ncr, defectTypes) : "",
      2: canEdit(2) ? editDispositionFormHtml(ncr, departments) : "",
      3: canEdit(3) ? editResponseFormHtml(ncr) : "",
      4: canEdit(4) ? editFollowupFormHtml(ncr, historyResult.data ?? []) : "",
    };
    const infoRequests = infoResult.data ?? [];
    const forms = actionForms(ncr, employee, departments, infoRequests.find((request) => !request.answered_at) ?? null, staff);
    const waiting = waitingText(ncr, staff);
    // งานที่ผู้ดูต้องทำทั้งหมดอยู่ในการ์ด "สิ่งที่คุณต้องดำเนินการ" การ์ดเดียว (กติกาหน้ารายละเอียด ผู้ใช้อนุมัติ 2026-11-12):
    // ฟอร์มของขั้น ผู้ตอบของแผนก (ผู้จัดการโรงงาน) และความสูญเสีย (ผู้ยืนยันยอดขณะยังรอข้อมูลความสูญเสีย) แต่ละส่วนยังบันทึกแยกกันเหมือนเดิม
    const responderSection = responderSectionHtml(ncr, employee, staff, directory);
    const lossesInWork = lossAccess(ncr, employee) === "full" && window.MNP_NCR_COSTS.lossDataPending(ncr.status, ncr.outcome, window.MNP_NCR_COSTS.summarize(lossResult.data ?? []));
    const lossesSection = lossSectionHtml(ncr, lossResult.data ?? [], directory, lossAccess(ncr, employee), lossesInWork);
    // งานที่บังคับ (ฟอร์มของขั้น ความสูญเสียที่ป้ายหัวใบบอกว่ารอ) มาก่อนผู้ตอบของแผนกที่ไม่บังคับ
    const work = [...forms, ...(lossesInWork ? [lossesSection] : []), responderSection].filter(Boolean);
    // ฟอร์มตอบบอกเหลือ/เลยกำหนดกี่วันแล้ว ส่วนที่ 2 จึงไม่บอกวันกำหนดตอบซ้ำ (ไม่แสดงวันที่คู่กับอายุที่คำนวณจากวันนั้น)
    const dueInForm = forms.some((html) => html.includes('data-action="respond"'));
    // มีงานในการ์ด (ตอบ พิจารณา ระบุผู้ตอบ หรือกรอกความสูญเสีย): ผู้กรอกอ่านรายละเอียดที่พบได้ในการ์ดงานทันที (ส่วนที่ 1 จึงไม่บอกซ้ำ)
    const briefInAction = Boolean(String(ncr.description ?? "").trim()) && work.length > 0;
    // บรรทัด "ขั้นตอนนี้รอ" (แสดงเมื่อผู้ดูไม่มีงานในใบนี้) บอกกำหนดตอบและชื่อผู้ตอบที่ระบุแล้ว ส่วนที่ 2 จึงไม่บอกซ้ำ
    // ชื่อผู้ตอบที่ไม่พบในรายชื่อที่ใช้งานอยู่ บรรทัดนั้นบอกแค่ "(ผู้ตอบที่ระบุ)" ส่วนที่ 2 จึงยังแสดงชื่อ
    const waitingShown = !work.length && Boolean(waiting);
    const waitingSaysDue = waitingShown && ["awaiting_disposition", "awaiting_response"].includes(ncr.status);
    const waitingSaysResponder = waitingShown && ["awaiting_response", "awaiting_info"].includes(ncr.status)
      && (ncr.ncr_responsibilities ?? []).filter((item) => item.responder_id).every((item) => staff.some((person) => person.id === item.responder_id));
    const responsibilities = escapeHtml((ncr.ncr_responsibilities ?? []).map((item) => relation(item.department)?.code ?? "").join(" + "));
    // เฉพาะแผนกที่ระบุผู้ตอบไว้ — แผนกที่ไม่ระบุ ทุกคนที่เข้าเกณฑ์ตอบได้ จึงไม่ต้องแสดง
    const designated = escapeHtml((ncr.ncr_responsibilities ?? []).filter((item) => item.responder_id)
      .map((item) => `${relation(item.department)?.code ?? ""}: ${personName(directory, item.responder_id)}`).join(" · "));
    const ng = ncr.qty_sampled ? (Number(ncr.qty_defect) / Number(ncr.qty_sampled)) * 100 : null;
    const signoff = (by, at) => (at ? `✓ ${escapeHtml(personName(directory, by))} · ${formatDate(at)}` : "—");
    // ปุ่ม "แก้ไข" อยู่ในหัวการ์ดของส่วนนั้น เปิดฟอร์มที่ซ่อนอยู่ท้ายการ์ด (editForms) เห็นเฉพาะผู้ที่แก้ส่วนนั้นได้
    const editButton = (number) => (editForms[number] ? `<button class="btn secondary small ncr-part-edit" type="button" data-edit-open="${number}" aria-expanded="false" aria-label="แก้ไขส่วนที่ ${number}">แก้ไข</button>` : "");
    const partOpening = (number, title, description) => `<section class="card ncr-card ncr-detail-part ncr-detail-part--${number}" data-module="ncr" aria-labelledby="ncr-part-${number}-title">
          <header class="ncr-part-heading">
            <span class="ncr-part-number" aria-hidden="true">0${number}</span>
            <div class="ncr-part-heading-copy">
              <h2 id="ncr-part-${number}-title"><span class="ncr-part-eyebrow">ส่วนที่ ${number}</span> ${escapeHtml(title)}</h2>
              <p>${escapeHtml(description)}</p>
            </div>
            ${editButton(number)}
          </header><dl class="definition-grid">`;
    const partIcons = {
      calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18"/>',
      person: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
      product: '<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm0 9v9M3 8l9 4 9-4M8 5l9 5"/>',
      building: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 21v-4h6v4M8 7h1m6 0h1M8 12h1m6 0h1"/>',
      document: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 12h8M8 16h6"/>',
      inspect: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6M10 7v6"/>',
      action: '<path d="m9 11 3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
      shield: '<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Zm-4 9 3 3 5-5"/>',
    };
    const partField = (label, value, full = false, icon = "document", narrative = false) => `<div class="definition ncr-fact${full ? " full" : ""}${narrative ? " ncr-fact--narrative" : ""}${value === "—" ? " ncr-fact--empty" : ""}">
        <dt><svg class="ncr-fact-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${partIcons[icon]}</svg>${escapeHtml(label)}</dt><dd>${value}</dd>
      </div>`;
    const quantities = `<div class="definition full ncr-quantity-summary"><dt>จำนวน <span class="ncr-quantity-unit">หน่วย: ${escapeHtml(ncr.unit)}</span></dt>
          <dd><dl class="ncr-quantity-values">
            ${[["ทั้งหมด", formatQty(ncr.qty_total)], ["สุ่ม", formatQty(ncr.qty_sampled)], ["พบปัญหา", formatQty(ncr.qty_defect)], ["ส่งคืน", formatQty(ncr.qty_returned)], ].map(([label, value], index) => `<div${index === 2 ? ' class="ncr-quantity-defect"' : ""}><dt>${label}</dt><dd>${value}</dd></div>`).join("")}
          </dl></dd>
        </div>`;
    // ข้อเท็จจริงที่ผู้อนุมัติต้องเห็นก่อนตัดสินอยู่ในหัวใบ (ย้ายมาจากส่วนที่ 1 ไม่แสดงซ้ำ)
    const headFacts = `<dl class="ncr-head-facts">${[
      ["ข้อบกพร่อง", relation(ncr.defect_type)?.name_th ?? "—"],
      ["แหล่งที่พบ", SOURCES[ncr.source] ?? ncr.source ?? "—"],
      ["%NG จากการสุ่ม", ng === null ? "—" : `${ng.toLocaleString("th-TH", { maximumFractionDigits: 1 })}%`],
    ].map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>`;
    const heading = `${typeof detailBackLinkHtml === "function" ? detailBackLinkHtml("#/ncr", "NCR/CAR") : `<a class="request-back-link" href="#/ncr">‹ NCR/CAR</a>`}
      <header class="request-detail-head request-module-header ncr-detail-head" data-module="ncr">
        <div class="request-detail-kicker"><span class="eyebrow"><span class="nowrap">${escapeHtml(ncr.form_code)}</span><span class="eyebrow-sep"> · </span><span class="nowrap">${escapeHtml(ncr.ncr_no)}</span></span><div class="request-detail-kicker-end">${statusBadgeHtml(ncr, window.MNP_NCR_COSTS.lossDataPending(ncr.status, ncr.outcome, window.MNP_NCR_COSTS.summarize(lossResult.data ?? [])))}</div></div>
        <h1>${headingTextHtml(ncr.product_name || ncr.ncr_no)}</h1>
        <p class="request-detail-meta">โดย ${escapeHtml(personName(directory, ncr.reporter_id))} (${escapeHtml(relation(ncr.reporter_department)?.code ?? "—")}) · ${formatDate(ncr.issue_date)}</p>${work.length || !waiting ? "" : `<p class="ncr-waiting">ขั้นตอนนี้รอ: <strong>${escapeHtml(waiting)}</strong></p>`}${headFacts}
      </header>
      ${ncr.status === "cancelled" ? `<div class="form-message error">ยกเลิกโดย ${escapeHtml(personName(directory, ncr.cancelled_by))} · ${formatDate(ncr.cancelled_at)} · ${escapeHtml(ncr.cancel_reason ?? "")}</div>` : ""}
`;
    const part1 = `
      ${partOpening(1, "ผู้รายงาน/ผู้ตรวจสอบ", "ข้อมูลสินค้าและรายละเอียดความไม่สอดคล้อง")}
        ${partField("รหัสสินค้า", escapeHtml(ncr.product_code ?? "—"), false, "product")}
        ${partField("ลูกค้า/พ่อค้า", `${escapeHtml(ncr.customer_name ?? "—")}${ncr.customer_code ? ` (${escapeHtml(ncr.customer_code)})` : ""}`, false, "building")}
        ${partField("ใบสั่งซื้อ/ใบส่งของ · ล็อต", `${escapeHtml(ncr.po_no ?? "—")} · ${escapeHtml(ncr.lot_no ?? "—")}`)}
        ${quantities}
        ${briefInAction ? "" : partField("รายละเอียด (ปัญหา สเปค และค่าที่วัดได้จริง)", escapeHtml(ncr.description || "—"), true)}
      </dl>${editForms[1]}</section>
`;
    const part2 = `
      ${partOpening(2, "ฝ่ายบริหารโรงงานพิจารณา", "แนวทางจัดการ ผู้รับผิดชอบ และกำหนดตอบ")}
        ${partField("ความเห็น", escapeHtml((ncr.dispositions ?? []).map((value) => DISPOSITIONS[value] ?? value).join(", ") || "—"), false, "action")}
        ${partField("แผนกที่รับผิดชอบ", responsibilities || "—", false, "building")}
        ${designated && !responderSection && !waitingSaysResponder ? partField("ผู้ตอบที่ระบุ", designated, false, "person") : ""}
        ${partField("ผู้พิจารณา", ncr.disposed_at ? `${escapeHtml(personName(directory, ncr.disposed_by))} · ${formatDate(ncr.disposed_at)}` : "—", false, "person")}
        ${dueInForm || waitingSaysDue ? "" : partField("กำหนดตอบ", formatDate(ncr.response_due), false, "calendar")}
        ${ncr.disposition_note ? partField("หมายเหตุ", escapeHtml(ncr.disposition_note), true) : ""}
      </dl>${editForms[2]}</section>
`;
    const part3 = `
      ${partOpening(3, "ผู้รับเรื่องดำเนินการ", "วิเคราะห์สาเหตุ แก้ไข และป้องกันการเกิดซ้ำ")}
        ${partField("เกิดจาก", escapeHtml((ncr.causes ?? []).map((value) => CAUSES[value] ?? value).join(", ") || "—"), false, "inspect")}
        ${partField("ผู้ตอบ", ncr.responded_at ? `${escapeHtml(personName(directory, ncr.responded_by))} · ${formatDate(ncr.responded_at)}` : "—", false, "person")}
        ${partField("สาเหตุของปัญหา", escapeHtml(ncr.root_cause ?? "—"), false, "inspect", true)}
        ${partField("แนวทางแก้ไข · กำหนดเสร็จ", `${escapeHtml(ncr.correction ?? "—")} · ${formatDate(ncr.correction_due)}`, false, "action", true)}
        ${partField("แนวทางป้องกัน · กำหนดเสร็จ", `${escapeHtml(ncr.prevention ?? (ncr.prevention_due ? "ยังไม่ส่ง" : "—"))} · ${formatDate(ncr.prevention_due)}`, false, "shield", true)}
      </dl>${editForms[3]}</section>
`;
    const part4 = `
      ${partOpening(4, "การตรวจติดตาม", "ผลการติดตาม การลงนาม และการปิด NCR")}
        ${partField("ผู้ติดตาม", ncr.followed_up_at ? `${escapeHtml(personName(directory, ncr.followed_up_by))} · ${formatDate(ncr.followed_up_at)}` : "—", false, "person")}
        ${partField("บันทึก", escapeHtml(ncr.followup_note ?? "—"))}
        ${partField("ผู้จัดการแผนก QA", signoff(ncr.signoff_qa_by, ncr.signoff_qa_at), false, "action")}
        ${partField("ผู้จัดการโรงงาน", signoff(ncr.signoff_factory_by, ncr.signoff_factory_at), false, "action")}
        ${partField("ผู้จัดการทั่วไป", signoff(ncr.signoff_gm_by, ncr.signoff_gm_at), false, "action")}
        ${partField("วันที่ปิด", formatDate(ncr.closed_at), false, "calendar")}
      </dl>${editForms[4]}</section>
`;
    // คำขอข้อมูลเพิ่มเติมจากผู้ลงนามและคำตอบของแผนก — อ่านได้ทุกคนที่เห็นใบนี้ (คำขอที่ยังไม่ตอบขึ้นก่อน)
    const infoSection = infoRequests.length ? `
      <section class="card ncr-card"><h2>ขอข้อมูลเพิ่มเติมก่อนลงนาม</h2>
        ${infoRequests.map((request) => `<div class="definition-grid ncr-info-request">
          ${definition(`${STEP_LABELS[request.step] ?? "ผู้ลงนาม"} ขอ · ${formatDate(request.requested_at)}`, `${escapeHtml(request.request_note)}<div class="muted small">โดย ${escapeHtml(personName(directory, request.requested_by))}</div>`, true)}
          ${request.answered_at
            ? definition(`ตอบแล้ว · ${formatDate(request.answered_at)}`, `${escapeHtml(request.answer_note)}<div class="muted small">โดย ${escapeHtml(personName(directory, request.answered_by))}</div>`, true)
            : definition("ยังไม่มีคำตอบ", `รอ ${escapeHtml(waiting || "แผนกที่รับผิดชอบ")}`, true)}
        </div>`).join("")}
      </section>
` : "";
    const filesSection = `
      <section class="card ncr-card">${window.MNP_NOTES?.heading("h2", "ไฟล์หลักฐาน", "<p>ทุกคนที่เห็นใบนี้แนบไฟล์เพิ่มได้จนกว่าจะปิดใบ ไฟล์ที่แนบแล้วลบไม่ได้เพราะเป็นหลักฐาน · ผู้แนบและเวลาดูได้ในประวัติเอกสาร</p>", { name: "กติกาไฟล์หลักฐาน" }) ?? "<h2>ไฟล์หลักฐาน</h2>"}
        ${attachmentGalleryHtml(attachments)}
        ${OPEN_STATUSES.includes(ncr.status) ? `<form class="ncr-action ncr-attach-form" data-action="attach"><div class="ncr-form-message"></div>${evidenceFieldHtml("ncr-attach-evidence", "แนบไฟล์เพิ่ม")}<div class="form-actions"><button class="btn secondary" type="submit">อัปโหลด</button></div></form>` : ""}
      </section>
`;
    // การ์ดประวัติเอกสารชิ้นเดียวกับหน้าคำร้อง/MT (historyCardHtml ใน app.js) แถวเดียวกัน: เหตุการณ์ · ผู้ทำ · หมายเหตุ · เวลา
    // การแก้ไขส่วนที่ 1–4 แสดงใต้แถว edit_sectionN ของครั้งนั้น (เหตุผลอยู่ในหมายเหตุของแถวแล้ว): ช่อง เดิม → ใหม่
    const diffContext = { escapeHtml, formatDate, formatQty, labels: { source: SOURCES, dispositions: DISPOSITIONS, causes: CAUSES } };
    const historySection = historyCardHtml(SECTION_EDIT.timeline(historyResult.data ?? [], editSupported ? editResult.data ?? [] : []).map(({ item: found, group }) => {
      // กลุ่มแก้ไขที่หาแถวประวัติคู่ไม่เจอยังแสดงเป็นรายการของตัวเอง ไม่ทิ้งประวัติ
      const item = found ?? { action: "edit_section", from_status: null, to_status: null, note: group.reason, changed_by: group.edited_by, changed_at: group.edited_at };
      const actionLabel = HISTORY_LABELS[item.action] ?? (item.action === "edit_section" ? "แก้ไขข้อมูล NCR" : item.action);
      const statusChanged = item.to_status && item.to_status !== item.from_status;
      const heading = statusChanged ? STATUS_LABELS[item.to_status] ?? item.to_status : actionLabel;
      const detail = statusChanged && !actionLabel.startsWith(heading) ? `${actionLabel} · ${personName(directory, item.changed_by)}` : personName(directory, item.changed_by);
      return `<div class="timeline-item"><strong>${escapeHtml(heading)}</strong><p class="timeline-item-detail">${escapeHtml(detail)}</p>${item.note ? `<p class="timeline-item-message">${escapeHtml(item.note)}</p>` : ""}${group ? SECTION_EDIT.diffHtml(group, diffContext) : ""}<time class="timeline-item-time" datetime="${escapeHtml(item.changed_at)}">${formatDate(item.changed_at, true)}</time></div>`;
    }).join(""));
    // ส่วนที่ 3 และ 4 ยังว่างจนกว่าจะถึงขั้นของมัน ไม่แสดงบล็อกที่มีแต่ "—" (ฟอร์มของขั้นนั้นอยู่ที่ "สิ่งที่คุณต้องดำเนินการ" แล้ว)
    const part3Filled = Boolean(ncr.responded_at || ncr.root_cause || ncr.correction || ncr.prevention);
    const part4Filled = Boolean(ncr.followed_up_at || ncr.followup_note || ncr.signoff_qa_at || ncr.signoff_factory_at || ncr.signoff_gm_at || ncr.closed_at);
    // กำหนดตอบตั้งตั้งแต่ออกใบ (อยู่ในฟอร์มพิจารณาแล้ว) จึงไม่นับว่าส่วนที่ 2 มีข้อมูล
    const part2Filled = Boolean(ncr.disposed_at || ncr.dispositions?.length || ncr.ncr_responsibilities?.length || ncr.disposition_note);
    const parts = [part1, ...(part2Filled ? [part2] : []), ...(part3Filled ? [part3] : []), ...(part4Filled ? [part4] : []), ...(infoSection ? [infoSection] : [])];
    // งานที่ผู้ดูต้องทำขึ้นก่อนหลักฐาน (เหมือนแผงตัดสินใจของใบคำร้อง): ฟอร์มของขั้นนี้อยู่บนสุดของหน้า ส่วนที่ 1–4 และไฟล์หลักฐานอ่านต่อใต้ฟอร์ม
    const actionsSection = `<section class="card ncr-card ncr-actions" data-module="ncr"><h2>สิ่งที่คุณต้องดำเนินการ</h2>${briefInAction ? `<div class="detail-actions-brief"><h3 class="request-brief-label">รายละเอียด (ปัญหา สเปค และค่าที่วัดได้จริง)</h3><p class="request-summary-text">${escapeHtml(ncr.description)}</p></div>` : ""}${work.join("")}</section>`;
    // โครงหน้ารายละเอียดเดียวทุกโมดูล (ผู้ใช้อนุมัติ 2026-11-12): งานของผู้ดูบนสุดของคอลัมน์ซ้าย ประวัติอยู่คอลัมน์ขวา
    const main = [
      ...(work.length ? [actionsSection] : []),
      ...parts, filesSection,
      ...(lossesInWork ? [] : [lossesSection]),
    ];
    // ผล Lab ของล็อตนี้ (รอบ 1): เฉพาะผู้ดูแลระบบในระบบจริง และเฉพาะใบที่อ่านล็อตยางได้ — ผู้ใช้อื่นไม่มีองค์ประกอบนี้และไม่เรียก RPC
    // การ์ดว่างซ่อนไว้ใต้ส่วนที่ 1 แล้วเติมหลังหน้าแสดง (loadLabLots) ผล Lab ช้าหรือผิดพลาดต้องไม่ทำให้ใบ NCR ช้าหรือพัง
    const labLots = roleCode(employee) === "admin" && !employee?.isSandbox && !ncr.is_test && window.MNP_NCR_LAB_LOTS
      ? window.MNP_NCR_LAB_LOTS.parseLots(ncr.lot_no, ncr.description) : [];
    if (labLots.length) main.splice(main.indexOf(part1) + 1, 0, `<section class="card ncr-card ncr-lab-card" id="ncr-lab-lots" data-module="ncr" hidden></section>`);
    const content = `${heading}<div class="detail-grid ncr-detail-grid"><div class="stack">${main.join("")}</div><aside class="stack">${historySection}</aside></div>`;
    // เลขที่ NCR เป็นหัวเรื่องของหน้าแล้ว แถบบนบอกทะเบียน ส่วนชื่อแท็บยังเป็นเลขที่
    app.innerHTML = shell(content, "ncr", "NCR/CAR", ncr.ncr_no);
    bindShell();
    bindDetail(ncr, lossResult.data ?? []);
    if (labLots.length) void loadLabLots(ncr.id, labLots);
    document.querySelector("#attachment-gallery")?.addEventListener("click", (event) => {
      const trigger = event.target.closest("[data-attachment-open]");
      if (trigger) openAttachmentLightbox(trigger.dataset.attachmentOpen);
    });
    hydrateAttachmentGallery(attachments, window.MNP_NCR_ATTACHMENTS.bucket(ncr.is_test)).catch((error) => showToast(friendlyError(error), "error"));
    // หน้านี้ถูกวาดใหม่หลังออก NCR และหลังส่งทุกขั้นตอน จึงซิงก์สำเนาไปสเปรดชีต NCR/CAR ตรงนี้ที่เดียว
    // (modules/ncr-sheet-sync.js) — เป็นแค่สำเนาสำรอง ผิดพลาดต้องไม่ทำให้หน้ารายละเอียดพัง
    try {
      window.MNP_NCR_SHEET_SYNC.sync(window.MNP_NCR_SHEET_SYNC.buildRecord(ncr, { directory, statusLabel: statusLabel(ncr) }));
    } catch (error) {
      console.warn("เตรียมข้อมูล NCR สำหรับสเปรดชีตไม่สำเร็จ", error);
    }
  }

  // เติมการ์ด "ผล Lab ของล็อตนี้" (public.app_ncr_lab_lots · admin เท่านั้น) — ฐานข้อมูลที่ยังไม่มีฟังก์ชันนี้หรือเรียกไม่สำเร็จ = ไม่แสดงการ์ด
  async function loadLabLots(ncrId, lots) {
    const card = document.querySelector("#ncr-lab-lots");
    if (!card) return;
    try {
      const { data, error } = await sb.rpc("app_ncr_lab_lots", { p_ncr_id: ncrId, p_lots: window.MNP_NCR_LAB_LOTS.payload(lots) });
      if (error) throw error;
      // หน้าถูกวาดใหม่ระหว่างรอ (ส่งขั้นตอน เปลี่ยนใบ): การ์ดเดิมไม่อยู่ในหน้าแล้ว ไม่เติม
      if (!card.isConnected) return;
      const html = window.MNP_NCR_LAB_LOTS.cardHtml(data, {
        escapeHtml, formatDate, formatTorque: window.MNP_LAB_MDR.formatTorque, formatClock: window.MNP_LAB_MDR.formatClock, routeUrl: window.MNP_LAB_MDR.routeUrl,
      });
      if (!html) return;
      card.innerHTML = html;
      card.hidden = false;
    } catch (error) {
      console.warn("โหลดผล Lab ของล็อตไม่สำเร็จ", error);
    }
  }

  function bindDetail(ncr, losses) {
    window.MNP_NCR_LOSS_UI.bind({ ...ncr, today: todayBangkok() }, losses, formatBaht);
    // ฟอร์มของขั้นนี้มีช่องหลักฐาน (STEP_FILE_ACTIONS): แนบพร้อมงานทางเดียว ไม่ให้ไฟล์ที่เลือกในการ์ดไฟล์หายเมื่อกดส่ง
    // ผู้ที่ไม่มีฟอร์มของขั้น (เช่น ผจก.QA ที่มีแค่ยกเลิก NCR ผู้ลงนาม ผู้ดู) ยังแนบผ่านการ์ดไฟล์หลักฐานได้
    window.pointToStepFiles?.(document.querySelector(".ncr-attach-form"), stepFileInput(document.querySelectorAll(".ncr-actions form.ncr-action")), "แนบไฟล์พร้อมงานของคุณใน “สิ่งที่คุณต้องดำเนินการ”");

    const calls = {
      dispose: (form) => {
        // ผู้ตอบที่ระบุของแผนกที่ติ๊กไว้ — ส่ง p_responder_ids เฉพาะเมื่อมีการระบุ ใช้กับฐานข้อมูลเดิมได้ถ้าไม่ระบุ
        const responderIds = checkedValues(form, "department_ids")
          .map((departmentId) => form.querySelector(`[data-responder-dept="${departmentId}"] select`)?.value ?? "")
          .filter(Boolean);
        return sb.rpc("app_ncr_dispose", {
          p_ncr_id: ncr.id,
          p_dispositions: checkedValues(form, "dispositions"),
          p_department_ids: checkedValues(form, "department_ids"),
          p_note: optionalText(form, "note"),
          ...(responderIds.length ? { p_responder_ids: responderIds } : {}),
        });
      },
      assign_responder: (form) => sb.rpc("app_ncr_assign_responder", {
        p_ncr_id: ncr.id,
        p_department_id: form.dataset.departmentId,
        p_responder_id: optionalText(form, "responder"),
      }),
      respond: (form) => sb.rpc("app_ncr_respond", {
        p_ncr_id: ncr.id,
        p_causes: checkedValues(form, "causes"),
        p_root_cause: optionalText(form, "root_cause") ?? "",
        p_correction: optionalText(form, "correction") ?? "",
        p_prevention: optionalText(form, "prevention") ?? "",
      }),
      submit_prevention: (form) => sb.rpc("app_ncr_submit_prevention", { p_ncr_id: ncr.id, p_prevention: optionalText(form, "prevention") ?? "" }),
      followup: (form) => sb.rpc("app_ncr_followup", { p_ncr_id: ncr.id, p_result: checkedValues(form, "result")[0] ?? "", p_note: optionalText(form, "note") }),
      signoff: () => sb.rpc("app_ncr_signoff", { p_ncr_id: ncr.id }),
      request_info: (form) => sb.rpc("app_ncr_request_info", { p_ncr_id: ncr.id, p_note: optionalText(form, "note") ?? "" }),
      answer_info: (form) => sb.rpc("app_ncr_answer_info", { p_ncr_id: ncr.id, p_note: optionalText(form, "note") ?? "" }),
      attach: async (form, evidences) => {
        if (!evidences.length) return { error: new Error("กรุณาเลือกไฟล์") };
        const section = ATTACHMENT_SECTION_BY_STATUS[ncr.status] ?? "followup";
        const uploaded = await uploadAttachmentBatch(evidences, (file) => uploadNcrAttachment(ncr.id, file, section));
        // ไม่มีไฟล์ไหนขึ้นเลย = ข้อผิดพลาด (อยู่หน้าเดิมให้เลือกใหม่) ขึ้นบางไฟล์ = โหลดหน้าใหม่ให้เห็นไฟล์ที่ขึ้นแล้ว พร้อมแจ้งไฟล์ที่พลาด
        if (uploaded.failed.length === evidences.length) return { error: new Error(attachmentBatchFailureText(uploaded)) };
        if (uploaded.failed.length) return { error: null, message: attachmentBatchFailureText(uploaded), failed: true };
        return { error: null, message: `แนบไฟล์แล้ว${evidences.length > 1 ? ` ${evidences.length} ไฟล์` : ""}` };
      },
      cancel: (form) => sb.rpc("app_ncr_cancel", { p_ncr_id: ncr.id, p_reason: optionalText(form, "reason") ?? "" }),
      review_costs: (form) => {
        const review = window.MNP_NCR_LOSS_UI.readReview(form, losses);
        return sb.rpc("app_ncr_review_costs", { p_ncr_id: ncr.id, p_reviewed: review.reviewed, p_note: review.note });
      },
      add_loss: (form) => sb.rpc("app_ncr_record_loss", { p_ncr_id: ncr.id, p_entry: window.MNP_NCR_LOSS_UI.readEntry(form), p_loss_id: optionalText(form, "loss_id") }),
      // แก้ไขส่วนที่ 1–4: ส่งค่าของทั้งส่วนที่ฟอร์มมี (ฐานข้อมูลหาช่องที่เปลี่ยนเอง) พร้อมเหตุผลและเวอร์ชันที่เห็นตอนเปิดหน้า
      edit_section1: (form) => editRpc("app_ncr_edit_report", {
        p_ncr_id: ncr.id,
        p_expected_updated_at: ncr.updated_at,
        p_reason: optionalText(form, "edit_reason") ?? "",
        p_product_code: optionalText(form, "product_code"),
        p_product_name: optionalText(form, "product_name") ?? "",
        p_customer_name: optionalText(form, "customer_name"),
        p_customer_code: optionalText(form, "customer_code"),
        p_po_no: optionalText(form, "po_no"),
        p_lot_no: optionalText(form, "lot_no"),
        p_qty_total: optionalNumber(form, "qty_total"),
        p_qty_sampled: optionalNumber(form, "qty_sampled"),
        p_qty_defect: optionalNumber(form, "qty_defect"),
        p_qty_returned: optionalNumber(form, "qty_returned"),
        p_unit: optionalText(form, "unit") ?? "",
        p_source: checkedValues(form, "source")[0] ?? "",
        p_defect_type_code: optionalText(form, "defect_type") ?? "",
        p_description: optionalText(form, "description") ?? "",
      }),
      edit_section2: (form) => editRpc("app_ncr_edit_disposition", {
        p_ncr_id: ncr.id,
        p_expected_updated_at: ncr.updated_at,
        p_reason: optionalText(form, "edit_reason") ?? "",
        p_dispositions: checkedValues(form, "dispositions"),
        p_note: optionalText(form, "note"),
        p_department_ids: checkedValues(form, "department_ids"),
      }),
      edit_section3: (form) => editRpc("app_ncr_edit_response", {
        p_ncr_id: ncr.id,
        p_expected_updated_at: ncr.updated_at,
        p_reason: optionalText(form, "edit_reason") ?? "",
        p_causes: checkedValues(form, "causes"),
        p_root_cause: optionalText(form, "root_cause") ?? "",
        p_correction: optionalText(form, "correction") ?? "",
        p_prevention: optionalText(form, "prevention"),
        p_correction_due: optionalText(form, "correction_due"),
        p_prevention_due: optionalText(form, "prevention_due"),
      }),
      edit_section4: (form) => editRpc("app_ncr_edit_followup", {
        p_ncr_id: ncr.id,
        p_expected_updated_at: ncr.updated_at,
        p_reason: optionalText(form, "edit_reason") ?? "",
        p_note: optionalText(form, "followup_note"),
      }),
    };
    // ข้อความหลังแก้ไข: บอกผลข้างเคียงที่ฐานข้อมูลทำให้ (ล้างลายเซ็น / ส่งกลับให้แผนกตอบใหม่)
    const editRpc = async (name, args) => {
      const result = await sb.rpc(name, args);
      if (result.error) return result;
      const effects = [result.data?.reopened ? "ส่งกลับให้แผนกตอบใหม่" : "", result.data?.signoff_reset ? "ล้างลายเซ็นแล้ว เริ่มลงนามใหม่" : ""].filter(Boolean);
      return { ...result, message: ["บันทึกการแก้ไขแล้ว", ...effects].join(" · ") };
    };
    const doneMessages = { attach: "แนบไฟล์แล้ว", dispose: "ส่งให้แผนกที่รับผิดชอบแล้ว", assign_responder: "บันทึกผู้ตอบของแผนกแล้ว", respond: "ส่งคำตอบแล้ว", submit_prevention: "ส่งแนวทางป้องกันแล้ว", followup: "บันทึกผลการติดตามแล้ว", signoff: "ลงนามแล้ว", request_info: "ส่งคำขอข้อมูลเพิ่มเติมแล้ว", answer_info: "ส่งข้อมูลเพิ่มเติมแล้ว กลับไปรอลงนาม", review_costs: "บันทึกสรุปการประเมินแล้ว", cancel: "ยกเลิก NCR แล้ว", add_loss: "บันทึกความสูญเสียแล้ว", edit_section1: "บันทึกการแก้ไขแล้ว", edit_section2: "บันทึกการแก้ไขแล้ว", edit_section3: "บันทึกการแก้ไขแล้ว", edit_section4: "บันทึกการแก้ไขแล้ว" };

    // ช่องผู้ตอบของแผนกในฟอร์มพิจารณา: โผล่และใช้งานได้เมื่อติ๊กแผนกนั้น (แผนกที่เอาติ๊กออกถูกล้างค่า ไม่ส่งไปกับฟอร์ม)
    document.querySelectorAll('form[data-action="dispose"]').forEach((form) => {
      const sync = () => form.querySelectorAll("[data-responder-dept]").forEach((row) => {
        const checked = Boolean(form.querySelector(`input[name="department_ids"][value="${row.dataset.responderDept}"]:checked`));
        const select = row.querySelector("select");
        row.hidden = !checked;
        select.disabled = !checked;
        if (!checked) select.value = "";
      });
      form.querySelectorAll('input[name="department_ids"]').forEach((box) => box.addEventListener("change", sync));
    });

    // ปุ่ม "แก้ไข" ในหัวการ์ดเปิด/ปิดฟอร์มแก้ไขของส่วนนั้น (ยกเลิก = ปิดและคืนค่าเดิมในฟอร์ม ไม่ส่งอะไร)
    const toggleEditForm = (section, open) => {
      const form = document.querySelector(`form[data-edit-form="${section}"]`);
      const opener = document.querySelector(`[data-edit-open="${section}"]`);
      if (!form) return;
      if (!open) {
        form.reset();
        window.MNP_FORM_STEPS.clearFieldErrors(form);
        form.querySelector(".ncr-form-message")?.replaceChildren();
      }
      form.hidden = !open;
      if (opener) { opener.hidden = open; opener.setAttribute("aria-expanded", String(open)); }
      if (open) form.querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select")?.focus();
      else opener?.focus();
    };
    document.querySelectorAll("[data-edit-open]").forEach((button) => button.addEventListener("click", () => toggleEditForm(button.dataset.editOpen, true)));
    document.querySelectorAll("[data-edit-cancel]").forEach((button) => button.addEventListener("click", () => toggleEditForm(button.dataset.editCancel, false)));

    document.querySelectorAll("form.ncr-action").forEach((form) => clearActionErrorOnEdit(form));
    const stepDrafts = new Map([...document.querySelectorAll("form.ncr-action")].map((form) => [form, bindStepDraft(form, ncr.id, state.employee?.id, { updatedAt: ncr.updated_at ?? null })]));
    document.querySelectorAll("form.ncr-action").forEach((form) => form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const action = form.dataset.action;
      // ช่องที่ขาดหรือไม่ถูกบอกครบในครั้งเดียวก่อนเรียก RPC (ฟอร์มปิด validation ของเบราว์เซอร์ด้วย novalidate)
      const errors = actionErrors(action, form);
      if (errors.length) {
        showActionErrors(form, errors);
        return;
      }
      window.MNP_FORM_STEPS.clearFieldErrors(form);
      if (action === "cancel" && !(await confirmDialog({ title: `ยืนยันยกเลิก ${ncr.ncr_no}?`, confirmLabel: "ยกเลิก NCR", cancelLabel: "ไม่ยกเลิก", danger: true }))) return;
      // แก้ไขระหว่างลงนาม หรือเปลี่ยนแผนกหลังแผนกตอบแล้ว มีผลล้างข้อมูล: ให้ยืนยันก่อน (ผลจริงเป็นของฐานข้อมูล)
      if (form.dataset.editForm) {
        const section = Number(form.dataset.editForm);
        const warning = window.MNP_NCR_SECTION_EDIT.confirmMessage(section, ncr, { departmentIds: section === 2 ? checkedValues(form, "department_ids") : null });
        if (warning && !(await confirmDialog({ title: `ยืนยันแก้ไข ${ncr.ncr_no}?`, message: warning, confirmLabel: "แก้ไขต่อ", cancelLabel: "ยังไม่แก้ไข", danger: true }))) return;
      }
      let evidences;
      try {
        evidences = evidencesOf(form);
      } catch (error) {
        showFormError(form, error);
        return;
      }
      // เรียก RPC (ซึ่งอ่านค่าจากฟอร์มทันที) ก่อน setFormBusy — ช่องที่ถูก disable จะไม่อยู่ใน FormData
      try {
        const section = attachmentSectionFor(action, ncr.status);
        const attachWithAction = action !== "attach" && evidences.length > 0;
        // การยกเลิกทำให้ใบถูกล็อก (อัปโหลดหลังยกเลิกไม่ได้) จึงแนบไฟล์ก่อนแล้วค่อยยกเลิก
        if (attachWithAction && action === "cancel") {
          setFormBusy(form, true);
          const first = await uploadAttachmentBatch(evidences, (file) => uploadNcrAttachment(ncr.id, file, section));
          if (first.failed.length) throw new Error(attachmentBatchFailureText(first));
        }
        const pending = calls[action](form, evidences);
        setFormBusy(form, true);
        const result = await pending;
        if (result.error) throw result.error;
        stepDrafts.get(form)?.clear();
        let message = result.message ?? doneMessages[action];
        let failed = result.failed;
        // ไฟล์ที่แนบมากับการกระทำอัปโหลดหลังบันทึกสำเร็จ ถ้าอัปโหลดไม่ผ่าน การกระทำยังบันทึกอยู่และแนบใหม่ได้
        if (attachWithAction && action !== "cancel") {
          const uploaded = await uploadAttachmentBatch(evidences, (file) => uploadNcrAttachment(ncr.id, file, section));
          if (uploaded.failed.length) {
            message += ` แต่${attachmentBatchFailureText(uploaded)} แนบใหม่ได้ที่ส่วนไฟล์หลักฐาน`;
            failed = true;
          }
        }
        showToast(message, failed ? "error" : "success");
        window.MNP_REQUEST_MODULES.NCR_CAR.shared.invalidateDashboard?.();
        await renderDetail(ncr.id);
      } catch (error) {
        setFormBusy(form, false);
        showFormError(form, error);
      }
    }));

    document.querySelectorAll("[data-void-loss]").forEach((button) => button.addEventListener("click", async () => {
      const reason = await textPromptDialog({ title: "ยกเลิกรายการความสูญเสียนี้?", label: "เหตุผลที่ยกเลิก (จำเป็น)", hint: `อย่างน้อย ${VOID_REASON_MIN} ตัวอักษร`, minLength: VOID_REASON_MIN, maxLength: VOID_REASON_MAX, confirmLabel: "ยกเลิกรายการ", cancelLabel: "ไม่ยกเลิก", danger: true });
      if (reason === null) return;
      // app_ncr_void_loss รับ 3–500 ตัวอักษร (ต่างจากยกเลิกทั้งใบ 5 ตัวอักษร) ตรวจก่อนส่ง ข้อความ INVALID_REASON จึงไม่บอกเลขผิด
      const reasonLength = [...reason.trim()].length; // นับเป็นตัวอักษรแบบ char_length ของฐานข้อมูล ไม่ใช่ UTF-16
      if (reasonLength < VOID_REASON_MIN || reasonLength > VOID_REASON_MAX) {
        showToast(`เหตุผลที่ยกเลิกรายการต้องมี ${VOID_REASON_MIN}–${VOID_REASON_MAX} ตัวอักษร`, "error");
        return;
      }
      button.disabled = true;
      const { error } = await sb.rpc("app_ncr_void_loss", { p_loss_id: button.dataset.voidLoss, p_reason: reason.trim() });
      if (error) {
        button.disabled = false;
        showToast(friendlyError(error), "error");
        return;
      }
      showToast("ยกเลิกรายการแล้ว");
      window.MNP_REQUEST_MODULES.NCR_CAR.shared.invalidateDashboard?.();
      await renderDetail(ncr.id);
    }));
  }

  // ---- หน้าหลัก (app.js renderDashboard): NCR ที่ถึงขั้นของผู้ใช้ขึ้นคิว "ต้องจัดการ" และ NCR ที่ผู้ใช้ออกและยังไม่ปิดขึ้น "ใบของฉันที่ยังไม่จบ" ----
  // งานของผู้ใช้ = ขั้นที่หน้ารายละเอียดแสดงฟอร์มให้คนนั้น (actionForms) ไม่นับการยกเลิกของ ผจก.QA เพราะเป็นทางเลือก ไม่ใช่งานค้าง
  // ใช้ตัดสินว่าแถวไหนขึ้นหน้าหลักเท่านั้น RPC ของแต่ละขั้นเป็นตัวบังคับสิทธิ์จริง
  function homeTask(ncr, employee) {
    const respondable = canRespond(ncr, employee);
    if (ncr.status === "awaiting_disposition" && roleCode(employee) === "factory_manager") return "พิจารณา NCR";
    if (ncr.status === "awaiting_response" && respondable) return "ตอบ NCR";
    if (ncr.status === "awaiting_followup" && !ncr.prevention && respondable) return "ส่งแนวทางป้องกัน";
    if (ncr.status === "awaiting_followup" && isQa(employee)) return "ติดตามผล";
    if (ncr.status === "awaiting_signoff" && canSignNext(ncr, employee)) return "ลงนามปิด";
    if (ncr.status === "awaiting_info" && respondable) return "ให้ข้อมูลเพิ่มเติม";
    return null;
  }

  // ขั้นของแถบ "ไปถึงไหนแล้ว" ในใบของฉัน (progressTracker ของ app.js) — ขอข้อมูลเพิ่มเกิดระหว่างลงนาม จึงนับเป็นขั้นลงนาม
  const PROGRESS_STAGES = [
    { status: "awaiting_disposition", label: STATUS_LABELS.awaiting_disposition },
    { status: "awaiting_response", label: STATUS_LABELS.awaiting_response },
    { status: "awaiting_followup", label: STATUS_LABELS.awaiting_followup },
    { statuses: ["awaiting_signoff", "awaiting_info"], label: STATUS_LABELS.awaiting_signoff },
    { status: "closed", label: STATUS_LABELS.closed },
  ];

  // RLS ส่งเฉพาะใบที่ผู้ใช้เกี่ยวข้อง (private.can_access_ncr) และแยกใบทดสอบออกให้แล้ว
  // tasks เรียงใบที่ออกก่อนขึ้นก่อน (app.js เรียงคิวรวมอีกครั้ง) · ใบที่อยู่ใน tasks แล้วไม่อยู่ใน mine
  async function loadHomeItems(employee) {
    const { data, error } = await sb.from("ncr_reports")
      .select("id,ncr_no,status,product_name,reporter_id,prevention,response_due,signoff_qa_at,signoff_factory_at,created_at,updated_at,ncr_responsibilities(department_id,responder_id)")
      .in("status", OPEN_STATUSES)
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) throw error;
    const tasks = [];
    const mine = [];
    for (const ncr of data ?? []) {
      const task = homeTask(ncr, employee);
      if (task) tasks.push({ ncr, task, overdue: isOverdue(ncr) });
      else if (ncr.reporter_id === employee.id) mine.push(ncr);
    }
    // ค้างกี่วันนับจากรายการล่าสุดในประวัติของใบ เหมือนคอลัมน์ "ค้างมา" ของแดชบอร์ด NCR ตัวเลขสองหน้าจึงตรงกัน
    if (tasks.length) {
      const ids = tasks.map(({ ncr }) => ncr.id);
      const batches = [];
      for (let index = 0; index < ids.length; index += 100) batches.push(ids.slice(index, index + 100));
      const history = (await Promise.all(batches.map((batch) => sb.from("ncr_status_history").select("ncr_id,changed_at").in("ncr_id", batch).order("id")
        .then((result) => (result.error ? [] : result.data ?? []), () => [])))).flat();
      const latest = new Map();
      for (const item of history) if (!latest.has(item.ncr_id) || item.changed_at > latest.get(item.ncr_id)) latest.set(item.ncr_id, item.changed_at);
      // ใบที่ไม่มีประวัติ (หรือโหลดประวัติไม่ได้) นับจากวันออกใบ เหมือนที่แดชบอร์ดใช้วันที่ออกเมื่อไม่มีประวัติ
      for (const { ncr } of tasks) ncr.step_since = latest.get(ncr.id) ?? ncr.created_at;
    }
    return { tasks, mine };
  }

  const modules = (window.MNP_REQUEST_MODULES ??= {});
  modules.NCR_CAR = {
    code: "NCR_CAR",
    enabled: true,
    // ฐานข้อมูลรองรับโหมดทดสอบของ admin แล้ว (migration 20261005030000) — โมดูลอื่นที่ยังไม่รองรับต้องไม่ใส่ค่านี้
    sandbox: true,
    // ไม่ระบุ label — ใช้ชื่อจาก request_types.name_th ("NCR/CAR") เหมือนเดิม
    palette: "ncr",
    errorMessages: ERROR_MESSAGES,
    // ผู้ใช้ปกติเข้าหน้า NCR จากหน้าคำร้อง (เลือกโมดูล NCR/CAR) ไม่มีเมนูข้างแยก ส่วนโหมดทดสอบซ่อนหน้าคำร้อง จึงมีเมนูเดียวพาไปหน้า NCR
    // (ทะเบียน + ปุ่มออก NCR/แดชบอร์ด) — ลิงก์แดชบอร์ด headerLinks ลงทะเบียนโดย modules/module-ncr-dashboard.js
    nav: [{ path: "ncr", label: "NCR/CAR", icon: NAV_ICON, sandboxOnly: true }],

    // การ์ด NCR/CAR ในหน้าสร้างคำร้อง -> ฟอร์ม NCR (QA02-FM01) แทนฟอร์มคำร้องทั่วไป
    async prepareForm() {
      return { defectTypes: await loadDefectTypes() };
    },
    renderCreateForm({ defectTypes }, { employee }) {
      return issueFormHtml(defectTypes, employee);
    },
    bindCreateForm() {
      bindIssueForm();
    },

    renderCenterList: (params) => renderList(params, true),
    centerStatusFilter,

    home: { load: loadHomeItems, task: homeTask, statusLabel, PROGRESS_STAGES },

    // ป้ายกำกับ/ตัวช่วยที่ modules/module-ncr-dashboard.js ใช้ร่วม — แก้ที่นี่ที่เดียว
    // ISSUE_RULES เปิดให้เทสต์ตรวจกติกาจริงของฟอร์มออก NCR (scripts/tests/ncr-detail-page.test.mjs)
    shared: { preventionPendingBadge, stepDraftValues, restoreStepDraft, bindStepDraft, STEP_DRAFT_ACTIONS, evidenceFieldHtml, STATUS_LABELS, OPEN_STATUSES, SOURCES, CAUSES, LOSS_TYPES, todayBangkok, isOverdue, stepFileInput, formatQty, formatBaht, ISSUE_RULES },

    pages: {
      async ncr(params) {
        if (params.get("id")) return await renderDetail(params.get("id"));
        if (params.get("new")) return await renderIssuePage();
        return await renderList(params);
      },
    },
  };
})();
