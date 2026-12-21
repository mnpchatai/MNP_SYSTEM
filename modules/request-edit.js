// ผู้แจ้งแก้ไขรายละเอียดใบที่ส่งแล้ว (หน้ารายละเอียดคำร้อง app.js) — กติกาล้วนที่ทดสอบได้ใน Node
// ตรงกับ public.app_edit_request (supabase/migrations/20270202010000_requester_edit_request.sql): ฐานข้อมูลตรวจซ้ำทุกข้อ ตรงนี้ใช้ซ่อนปุ่ม/ตรวจก่อนส่ง/จัดรูปประวัติเท่านั้น
//   - แก้ได้เฉพาะผู้แจ้ง ตอน pending_approval ที่ยังไม่มีขั้นไหนมีมติ หรือตอน more_info · ใบแจ้งซ่อมแก้ไม่ได้อีกเมื่อมีช่างแล้ว · IT_REPAIR ไม่รองรับ
//   - ใบทั่วไปแก้ได้ หัวข้อ รายละเอียด และช่อง details ของฟอร์ม · ใบแจ้งซ่อม MT แก้ได้ อาการ/รายละเอียด วันที่ต้องการใช้งาน แจ้งด่วน (หัวข้อฐานข้อมูลคำนวณใหม่เอง)
//   - ส่งไปเป็นแพตช์ มีเฉพาะช่องที่เปลี่ยน: { title, description, details: { <key>: text }, needed_date: "YYYY-MM-DD" | null, is_urgent }
// "สำเนาถึงแผนก" ของใบคำร้องถึงฝ่ายบริหาร (MANAGEMENT) แก้ผ่าน public.app_edit_request_cc (supabase/migrations/20270227010000_mg_edit_cc.sql)
//   - ผู้ยื่นเท่านั้น แก้ได้ทุกสถานะที่ยังไม่ปิด (รออนุมัติ ขอข้อมูลเพิ่ม อนุมัติแล้ว) เพิ่ม/เอาแผนกออกและแก้ช่อง "อื่นๆ" ได้
//   - ส่วนที่เกี่ยวกับสำเนา (canEditCc, ccSelection, ccDiff, ccConfirm, ccSavedMessage) แยกจากการแก้รายละเอียดข้างบน และประวัติใช้ตาราง request_edits เดียวกัน
(function (root) {
  "use strict";

  const EXCLUDED_TYPE_CODES = Object.freeze(["IT_REPAIR"]);
  // ส่วนของ "สำเนาถึงแผนก" ไม่แก้ผ่าน app_edit_request (ฐานข้อมูลกันซ้ำ) ใช้ app_edit_request_cc แทน
  const RESERVED_DETAIL_KEYS = Object.freeze(["cc_other_note"]);
  const TITLE_RANGE = Object.freeze({ min: 3, max: 200 });
  const DESCRIPTION_RANGE = Object.freeze({ min: 3, max: 5000 });
  const DETAIL_MAX = 2000;
  // ช่องกรอกจำกัดเท่าตอนสร้างใบ (ฐานข้อมูลรับถึง 2,000)
  const DETAIL_INPUT_MAX = 500;
  const PREVIEW_MAX = 80;
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const LABELS = Object.freeze({
    title: "หัวข้อ",
    description: "รายละเอียด",
    repairDescription: "อาการ / รายละเอียด",
    needed_date: "วันที่ต้องการใช้งาน",
    is_urgent: "แจ้งด่วน",
    cc_departments: "สำเนาถึงแผนก",
    cc_other_note: "สำเนาถึงแผนก (อื่นๆ)",
  });
  const EMPTY_TEXT = "(ว่าง)";
  const CC_EMPTY_TEXT = "(ไม่มี)";

  const text = (value) => String(value ?? "").trim();
  const isRepair = (type) => Boolean(type?.uses_repair_workflow);
  const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

  // ยังไม่มีขั้นไหนมีมติ: ทุกขั้นรอพิจารณาและไม่มีเวลาที่ตัดสิน (เงื่อนไขเดียวกับฝั่งฐานข้อมูล)
  function noDecisionYet(steps) {
    return (steps ?? []).every((step) => step.status === "pending" && !step.acted_at);
  }

  function canEdit({ request, type, steps, technicianIds, employee } = {}) {
    if (!request || !employee?.id || request.requester_id !== employee.id) return false;
    if (EXCLUDED_TYPE_CODES.includes(type?.code)) return false;
    if (request.status === "pending_approval") {
      if (!noDecisionYet(steps)) return false;
    } else if (request.status !== "more_info") {
      return false;
    }
    if (isRepair(type) && (request.assignee_id || (technicianIds ?? []).length > 0)) return false;
    return true;
  }

  // ช่องของฟอร์ม: ช่องของฟอร์มประเภทนี้ก่อน ตามด้วยช่องที่ใบนี้มีอยู่แล้ว (ไม่รวมช่องที่กันไว้)
  function detailKeys(request, type) {
    const keys = [];
    const add = (key) => { if (typeof key === "string" && key && !keys.includes(key) && !RESERVED_DETAIL_KEYS.includes(key)) keys.push(key); };
    if (Array.isArray(type?.form_schema?.fields)) type.form_schema.fields.forEach(add);
    if (isPlainObject(request?.details)) Object.keys(request.details).forEach(add);
    return keys;
  }

  function detailInputType(key, current) {
    const value = text(current);
    if (key.includes("date")) return value === "" || ISO_DATE.test(value) ? "date" : "text";
    if (key === "estimated_cost" || key === "odometer") return value === "" || Number.isFinite(Number(value)) ? "number" : "text";
    return "text";
  }

  // คำอธิบายช่องที่แก้ได้ของใบนี้ name = ชื่อ input ในฟอร์ม · value = ค่าปัจจุบัน
  function fieldsFor({ request, type, labels = {} } = {}) {
    if (isRepair(type)) {
      return [
        { name: "description", kind: "description", label: LABELS.repairDescription, input: "textarea", required: true, ...DESCRIPTION_RANGE, message: "กรุณาอธิบายอาการ อย่างน้อย 3 ตัวอักษร", value: text(request?.description) },
        { name: "needed_date", kind: "needed_date", label: `${LABELS.needed_date} (ถ้ามี)`, input: "date", required: false, value: text(request?.needed_date) },
        { name: "is_urgent", kind: "is_urgent", label: LABELS.is_urgent, input: "checkbox", required: false, value: Boolean(request?.is_urgent) },
      ];
    }
    return [
      { name: "title", kind: "title", label: LABELS.title, input: "text", required: true, ...TITLE_RANGE, message: "หัวข้อต้องมี 3–200 ตัวอักษร", value: text(request?.title) },
      { name: "description", kind: "description", label: LABELS.description, input: "textarea", required: true, ...DESCRIPTION_RANGE, message: "รายละเอียดต้องมี 3–5,000 ตัวอักษร", value: text(request?.description) },
      ...detailKeys(request, type).map((key) => {
        const value = text(request?.details?.[key]);
        return { name: `d_${key}`, kind: "detail", key, label: labels[key] ?? key, input: detailInputType(key, value), required: false, max: DETAIL_INPUT_MAX, value };
      }),
    ];
  }

  // values: { <name>: string | boolean } ของช่องที่ผู้ใช้เห็นตอนกดบันทึก
  function readValue(field, values) {
    const raw = values?.[field.name];
    return field.input === "checkbox" ? Boolean(raw) : text(raw);
  }

  // ข้อผิดพลาดต่อช่อง [{ name, message }] ว่าง = ส่งได้ todayIso ใช้กันวันที่ย้อนหลังเฉพาะเมื่อผู้ใช้เปลี่ยนวัน
  function validate({ fields, values, todayIso = "" }) {
    const errors = [];
    for (const field of fields) {
      const value = readValue(field, values);
      if (field.input === "checkbox") continue;
      if ((field.kind === "title" || field.kind === "description") && (value.length < field.min || value.length > field.max)) {
        errors.push({ name: field.name, message: field.message });
      } else if (field.kind === "detail" && value.length > DETAIL_MAX) {
        errors.push({ name: field.name, message: `ยาวเกิน ${DETAIL_MAX.toLocaleString("en-US")} ตัวอักษร` });
      } else if (field.kind === "needed_date" && value) {
        if (!ISO_DATE.test(value)) errors.push({ name: field.name, message: "กรุณาเลือกวันที่ให้ถูกต้อง" });
        else if (todayIso && value !== field.value && value < todayIso) errors.push({ name: field.name, message: "วันที่ต้องการใช้งานต้องเป็นวันนี้หรือหลังจากนี้" });
      }
    }
    return errors;
  }

  // แพตช์สำหรับ app_edit_request เฉพาะช่องที่เปลี่ยนจริง ({} = ไม่มีอะไรเปลี่ยน ไม่ต้องเรียก RPC)
  function buildChanges({ fields, values }) {
    const changes = {};
    const details = {};
    for (const field of fields) {
      const value = readValue(field, values);
      if (value === field.value) continue;
      if (field.kind === "detail") details[field.key] = value; // ค่าว่าง = ลบช่อง
      else if (field.kind === "needed_date") changes.needed_date = value || null; // null = ล้างวันที่
      else changes[field.kind] = value;
    }
    if (Object.keys(details).length) changes.details = details;
    return changes;
  }

  // ---- สำเนาถึงแผนก (ใบคำร้องถึงฝ่ายบริหาร) ----
  const CC_TYPE_CODES = Object.freeze(["MANAGEMENT"]);
  // สถานะที่ยังแก้สำเนาได้ ตรงกับ app_edit_request_cc (in_progress คือใบเก่าที่เคยถูกกดรับงาน)
  const CC_EDITABLE_STATUSES = Object.freeze(["pending_approval", "more_info", "approved", "in_progress"]);
  // อนุมัติครบแล้ว: แผนกที่ถูกสำเนาอ่านใบได้ และแผนกที่เพิ่มใหม่จะได้รับแจ้งเตือน
  const CC_FINAL_STATUSES = Object.freeze(["approved", "in_progress"]);
  const CC_NOTE_MAX = 200;
  const CC_ERROR_MESSAGES = Object.freeze({
    REQUEST_NOT_EDITABLE: "ใบนี้ปิดแล้ว (ไม่อนุมัติ ยกเลิก รับทราบข้อมูล หรือเสร็จสิ้น) แก้ไขสำเนาถึงแผนกไม่ได้",
    REQUEST_TYPE_NOT_EDITABLE: "ใบประเภทนี้แก้ไขสำเนาถึงแผนกไม่ได้",
    INVALID_CC_OTHER_NOTE: `ช่อง "อื่นๆ" ต้องไม่เกิน ${CC_NOTE_MAX} ตัวอักษร`,
    NO_CHANGES: "ยังไม่ได้แก้ไขข้อมูล",
  });
  const MISSING_FUNCTION_TEXT = "ฟีเจอร์แก้ไขสำเนาถึงแผนกยังไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง";

  // ผู้ยื่นเท่านั้น · เฉพาะใบ MANAGEMENT · สถานะที่ยังไม่ปิด (ฐานข้อมูลตรวจซ้ำทุกข้อ)
  function canEditCc({ request, type, employee } = {}) {
    if (!request || !employee?.id || request.requester_id !== employee.id) return false;
    if (!CC_TYPE_CODES.includes(type?.code)) return false;
    return CC_EDITABLE_STATUSES.includes(request.status);
  }

  const ccIsFinal = (request) => CC_FINAL_STATUSES.includes(request?.status);

  // แผนกที่ส่งไปบันทึก = แผนกที่ติ๊กในกริด + แผนกเดิมที่ไม่มีในกริดเลย (เช่น แผนกที่ถูกปิดภายหลัง) เพื่อไม่ให้หลุดไปโดยผู้ใช้ไม่ได้ตั้งใจ
  function ccSelection({ currentIds = [], shownIds = [], checkedIds = [] } = {}) {
    const shown = new Set(shownIds);
    const kept = (currentIds ?? []).filter((id) => !shown.has(id));
    return [...new Set([...kept, ...checkedIds])];
  }

  // เทียบรายการแผนก (id) ก่อน/หลัง
  function ccDiff({ before = [], after = [] } = {}) {
    const beforeSet = new Set(before);
    const afterSet = new Set(after);
    return {
      added: [...afterSet].filter((id) => !beforeSet.has(id)),
      removed: [...beforeSet].filter((id) => !afterSet.has(id)),
    };
  }

  const cleanNote = (value) => text(value);

  // ไม่มีอะไรเปลี่ยน (ไม่ต้องเรียก RPC)
  function ccUnchanged({ currentIds, nextIds, currentNote, nextNote }) {
    const { added, removed } = ccDiff({ before: currentIds, after: nextIds });
    return added.length === 0 && removed.length === 0 && cleanNote(currentNote) === cleanNote(nextNote);
  }

  function ccNoteError(value) {
    return Array.from(cleanNote(value)).length > CC_NOTE_MAX ? CC_ERROR_MESSAGES.INVALID_CC_OTHER_NOTE : "";
  }

  // ต้องถามยืนยันก่อนบันทึกเมื่อ "เอาแผนกออกหลังอนุมัติ" เพราะแผนกนั้นจะเปิดอ่านใบไม่ได้อีก (คืน null = ไม่ต้องถาม)
  function ccConfirm({ request, removedCodes = [] } = {}) {
    if (!ccIsFinal(request) || removedCodes.length === 0) return null;
    return {
      title: `เอาแผนก ${removedCodes.join(", ")} ออกจากสำเนา?`,
      message: "ใบนี้อนุมัติแล้ว แผนกที่เอาออกจะเปิดอ่านใบนี้ไม่ได้อีก",
    };
  }

  // ข้อความแจ้งตอนบันทึกสำเร็จ
  function ccSavedMessage({ request, addedCodes = [] } = {}) {
    return ccIsFinal(request) && addedCodes.length
      ? `บันทึกสำเนาถึงแผนกแล้ว · แจ้งเตือนแผนก ${addedCodes.join(", ")} แล้ว`
      : "บันทึกสำเนาถึงแผนกแล้ว";
  }

  // คำอธิบายใต้กริดในกล่องแก้ไข
  function ccHint(request) {
    return ccIsFinal(request)
      ? "ใบนี้อนุมัติแล้ว แผนกที่เพิ่มใหม่จะได้รับแจ้งเตือนและเปิดอ่านใบได้ · แผนกที่เอาออกจะเปิดอ่านใบนี้ไม่ได้อีก"
      : "ระบบจะส่งสำเนาให้แผนกที่เลือกเมื่อใบอนุมัติครบทุกขั้น";
  }

  function isMissingFunctionError(error) {
    const code = String(error?.code ?? "");
    const message = String(error?.message ?? error ?? "");
    return code === "PGRST202" || /could not find the function|schema cache/i.test(message);
  }

  // ข้อความผิดพลาดเป็นไทย: รหัสของฟังก์ชันนี้ก่อน ฟังก์ชันยังไม่มีบนฐานข้อมูล = แจ้งว่ายังไม่พร้อม ที่เหลือส่งให้ fallback (friendlyError ของ app.js)
  function ccErrorMessage(error, fallback) {
    if (isMissingFunctionError(error)) return MISSING_FUNCTION_TEXT;
    const raw = String(error?.message ?? error ?? "");
    const known = Object.keys(CC_ERROR_MESSAGES).find((code) => raw.includes(code));
    if (known) return CC_ERROR_MESSAGES[known];
    return typeof fallback === "function" ? fallback(error) : raw;
  }

  // ---- ประวัติการแก้ไข (แถว request_edits) ----
  function clip(value) {
    const flat = String(value).replace(/\s+/g, " ").trim();
    const chars = Array.from(flat);
    return chars.length > PREVIEW_MAX ? `${chars.slice(0, PREVIEW_MAX - 1).join("")}…` : flat;
  }

  function formatValue(kind, value, formatDate) {
    if (value === null || value === undefined || value === "") return EMPTY_TEXT;
    if (typeof value === "boolean") return value ? "ใช่" : "ไม่ใช่";
    if (kind === "needed_date" && typeof formatDate === "function") return clip(formatDate(value));
    return clip(typeof value === "string" ? value : JSON.stringify(value));
  }

  // ช่องที่เปลี่ยนของแถวหนึ่ง เรียงหัวข้อ รายละเอียด วันที่ แจ้งด่วน แล้วช่องของฟอร์ม
  // ใบแจ้งซ่อมไม่แสดงหัวข้อ (คำนวณจากเครื่อง + อาการ จึงซ้ำกับรายละเอียด)
  function entriesOf(edit, { isRepair: repair = false, labels = {}, formatDate } = {}) {
    const before = isPlainObject(edit?.old_values) ? edit.old_values : {};
    const after = isPlainObject(edit?.new_values) ? edit.new_values : {};
    const entries = [];
    const push = (kind, label, oldValue, newValue) => entries.push({ kind, label, oldText: formatValue(kind, oldValue, formatDate), newText: formatValue(kind, newValue, formatDate) });
    if (!repair && "title" in after) push("title", LABELS.title, before.title, after.title);
    if ("description" in after) push("description", repair ? LABELS.repairDescription : LABELS.description, before.description, after.description);
    if ("needed_date" in after) push("needed_date", LABELS.needed_date, before.needed_date, after.needed_date);
    if ("is_urgent" in after) push("is_urgent", LABELS.is_urgent, before.is_urgent, after.is_urgent);
    if (isPlainObject(after.details)) {
      const oldDetails = isPlainObject(before.details) ? before.details : {};
      for (const key of Object.keys(after.details)) push("detail", labels[key] ?? key, oldDetails[key], after.details[key]);
    }
    // สำเนาถึงแผนก: ฐานข้อมูลเก็บเป็นรหัสแผนก (เช่น ["PP","QA"]) แสดงเป็น "เพิ่ม … · เอาออก …"
    if (Array.isArray(after.cc_departments)) {
      const oldCodes = Array.isArray(before.cc_departments) ? before.cc_departments : [];
      const added = after.cc_departments.filter((code) => !oldCodes.includes(code));
      const removed = oldCodes.filter((code) => !after.cc_departments.includes(code));
      const parts = [added.length ? `เพิ่ม ${added.join(", ")}` : "", removed.length ? `เอาออก ${removed.join(", ")}` : ""].filter(Boolean);
      entries.push({
        kind: "cc_departments", label: LABELS.cc_departments,
        oldText: oldCodes.length ? oldCodes.join(", ") : CC_EMPTY_TEXT, newText: after.cc_departments.length ? after.cc_departments.join(", ") : CC_EMPTY_TEXT,
        text: `${LABELS.cc_departments}: ${parts.join(" · ")}`,
      });
    }
    if ("cc_other_note" in after) push("cc_other_note", LABELS.cc_other_note, before.cc_other_note, after.cc_other_note);
    return entries;
  }

  // "หัวข้อ: เก่า → ใหม่"
  function formatEntry(entry) {
    if (entry.text) return entry.text;
    return `${entry.label}: ${entry.oldText} → ${entry.newText}`;
  }

  function afterStepNote(edit) {
    const step = text(edit?.after_step_name);
    return step ? `แก้ไขหลัง${step}อนุมัติ` : "";
  }

  // รายการในประวัติเอกสาร (รูปเดียวกับ buildRequestTimeline ใน app.js)
  function timelineItem({ edit, actorName = "", isRepair: repair = false, labels = {}, formatDate } = {}) {
    const note = afterStepNote(edit);
    // แถวที่แก้เฉพาะสำเนาถึงแผนก (คีย์ขึ้นต้น cc_) ใช้หัว "แก้ไขสำเนาถึงแผนก"
    const keys = isPlainObject(edit?.new_values) ? Object.keys(edit.new_values) : [];
    const ccOnly = keys.length > 0 && keys.every((key) => key.startsWith("cc_"));
    return {
      id: `edit-${edit.id}`,
      at: edit.created_at,
      title: `${ccOnly ? "แก้ไขสำเนาถึงแผนก" : "แก้ไขรายละเอียด"}${note ? ` · ${note}` : ""}`,
      detail: actorName && actorName !== "—" ? actorName : "ผู้แจ้ง",
      message: entriesOf(edit, { isRepair: repair, labels, formatDate }).map(formatEntry).join("\n"),
    };
  }

  // เวลาที่แก้ล่าสุด (ISO) หรือ "" ถ้ายังไม่เคยแก้ — ใช้กับป้าย "แก้ไขแล้ว"
  function lastEditAt(edits) {
    return (edits ?? []).reduce((latest, edit) => (edit?.created_at && edit.created_at > latest ? edit.created_at : latest), "");
  }

  root.MNP_REQUEST_EDIT = Object.freeze({
    EXCLUDED_TYPE_CODES, RESERVED_DETAIL_KEYS, TITLE_RANGE, DESCRIPTION_RANGE, DETAIL_MAX, DETAIL_INPUT_MAX, LABELS,
    canEdit, fieldsFor, validate, buildChanges, entriesOf, formatEntry, afterStepNote, timelineItem, lastEditAt,
    CC_TYPE_CODES, CC_EDITABLE_STATUSES, CC_FINAL_STATUSES, CC_NOTE_MAX, MISSING_FUNCTION_TEXT,
    canEditCc, ccIsFinal, ccSelection, ccDiff, ccUnchanged, ccNoteError, ccConfirm, ccSavedMessage, ccHint, isMissingFunctionError, ccErrorMessage,
  });
})(typeof window !== "undefined" ? window : globalThis);
