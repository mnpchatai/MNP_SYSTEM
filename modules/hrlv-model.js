// ใบลาออนไลน์ (HR · แทนฟอร์มกระดาษ HR-FM17) — ส่วนข้อมูลล้วนของหน้าเว็บ ไม่มี DOM/Supabase (เทสต์ที่ scripts/tests/hrlv-model.test.mjs)
// ฐานข้อมูลเป็นผู้ตัดสินทุกอย่าง (เลขที่เอกสาร สิทธิ์ สายอนุมัติ การนับวัน/ชั่วโมง สิทธิ์วันลา): ไฟล์นี้แค่ตั้งชื่อ จัดกลุ่ม ซ่อน/แสดงปุ่มตาม my_role / allowed_actions
// และตรวจฟอร์มให้ผู้ใช้เห็นข้อความไทยก่อนส่ง (ฐานข้อมูลตรวจซ้ำเสมอ) · สัญญา RPC อยู่ที่ docs/hrlv-contract.md
//
// ใช้ของกลางจาก modules/itwo-model.js (โหลดก่อนไฟล์นี้เสมอ): รูปแบบวันที่ไทย/เวลาไทย, ตรวจข้อผิดพลาดของ RPC, ตรวจ/อัปโหลดไฟล์แนบ, ตั้งเลขถัดไป
// จึงไม่คัดลอก helper ซ้ำ · ข้อความที่ผูกชื่อ "ใบสั่งงาน IT" ของฝั่งนั้น (ฐานข้อมูลยังไม่อัปเดต / อัปโหลดถูกปฏิเสธ) เปลี่ยนเป็นข้อความของใบลาที่ไฟล์นี้
(function (root) {
  "use strict";

  const base = root.MNP_ITWO_MODEL; // ในเทสต์ Node ตั้ง globalThis.MNP_ITWO_MODEL ก่อนโหลดไฟล์นี้ (เหมือนโมดูลอื่น)
  if (!base) return; // ไม่มี helper กลาง = ไม่เปิดโมดูล (module-hrlv.js ไม่ลงทะเบียน การ์ด HR เป็น "กำลังพัฒนา" ตามเดิม)

  // ===== การเปิดใช้ =====
  // true = เปิดเฉพาะในโหมดทดสอบ (sandbox) ตามที่เจ้าของสั่ง 04/12/2026 · โหมดปกติการ์ด HR ยังเป็น "ระบบกำลังพัฒนา" เหมือนเดิม
  // เปลี่ยนเป็น false (PR แยก) เมื่อเจ้าของสั่งเปิดใช้จริง
  const SANDBOX_ONLY = true;
  // เลขเวอร์ชันของโมดูล (ป้าย V… มุมบนขวาของการ์ด) รูปแบบ <ใหญ่>.<ย่อย 2 หลัก> · อัปเดตย่อย = +0.01 · อัปเดตใหญ่ = ขึ้นหลักหน่วย
  const MODULE_VERSION = "1.01";
  const VERSION_DATE = "2026-12-16";
  const MODULE_CODE = "HR_LEAVE"; // รหัสโมดูลของการ์ด (ใช้ตัดสินสิทธิ์แผนก · key ของ MNP_OFFICE_CARDS / MNP_OFFICE_HOME)
  const TYPE_NAME = "ใบลาออนไลน์";
  const PALETTE = "pk"; // จานสีชมพูของ HR (ตรงกับการ์ด HR ใน office-sections.js)
  const MAX_REASON = 500;
  const MAX_TYPE_NAME = 80;
  const MAX_FORM_TEXT = 30;
  const EVIDENCE_DEFAULT_DAYS = 7;
  const EVIDENCE_MAX_DAYS = 90;
  const ATTACH_WINDOW_NOTE = "ผู้ลาแนบไฟล์ได้ระหว่างรออนุมัติ และหลังอนุมัติครบจนถึง 30 วันหลังวันสุดท้ายที่ลา";
  const MINUTES_PER_DAY = 480; // 1 วัน = 8 ชม. ตรงกับฐานข้อมูล
  const ROWS_PER_SHEET = 15; // แถวต่อแผ่นของฟอร์ม HR-FM17

  const { formatDate, formatDateTime, formatDateOf, todayBangkok, isRealDate, charCount, clip, isUuid, formatFileSize } = base;

  /* ---------- กลุ่มประเภทลา / หน่วย / ประเภทพนักงาน ---------- */
  const PAY_GROUPS = Object.freeze({
    plus: { value: "plus", short: "ลา+", label: "ลา+ (ไม่หักเงิน)", hint: "ไม่หักค่าจ้าง มีสิทธิ์วันลาต่อปีตามที่ HR กำหนด" },
    minus: { value: "minus", short: "ลา−", label: "ลา− (หักเงิน)", hint: "หักค่าจ้างตามจำนวนวันที่ลา ไม่จำกัดสิทธิ์" },
  });
  const payGroupLabel = (group) => PAY_GROUPS[group]?.label ?? group ?? "";
  const payGroupShort = (group) => PAY_GROUPS[group]?.short ?? group ?? "";
  const UNITS = Object.freeze([
    { value: "full_day", label: "ทั้งวัน" },
    { value: "half_day", label: "ครึ่งวัน" },
    { value: "hours", label: "รายชั่วโมง" },
  ]);
  const HALVES = Object.freeze([{ value: "am", label: "ครึ่งวันเช้า" }, { value: "pm", label: "ครึ่งวันบ่าย" }]);
  const unitLabel = (unit) => UNITS.find((item) => item.value === unit)?.label ?? unit ?? "";
  const halfLabel = (half) => HALVES.find((item) => item.value === half)?.label ?? "";
  const EMPLOYMENT_TYPES = Object.freeze([{ value: "daily", label: "รายวัน" }, { value: "monthly", label: "รายเดือน" }]);
  const employmentLabel = (type) => EMPLOYMENT_TYPES.find((item) => item.value === type)?.label ?? "";
  // ผู้อนุมัติขั้นสุดท้ายตามประเภทพนักงาน (เจ้าของตัดสิน 04/12/2026): รายเดือน = ผู้จัดการทั่วไป · รายวัน = ผู้จัดการโรงงาน
  const finalApproverLabel = (employmentType) => (employmentType === "monthly" ? "ผู้จัดการทั่วไป" : employmentType === "daily" ? "ผู้จัดการโรงงาน" : "ผู้อนุมัติขั้นสุดท้าย");
  const STEP_LABELS = Object.freeze({ dept: "ผู้จัดการแผนก", hr: "ฝ่ายทรัพยากรบุคคล (HR)" });
  const stepLabel = (step, employmentType) => (step === "final" ? finalApproverLabel(employmentType) : STEP_LABELS[step] ?? step ?? "");

  /* ---------- สถานะ ---------- */
  const STATUS_LABELS = Object.freeze({
    pending_dept: "รอผู้จัดการแผนก",
    pending_hr: "รอฝ่าย HR",
    pending_final: "รอผู้อนุมัติขั้นสุดท้าย",
    approved: "อนุมัติครบ",
    rejected: "ไม่อนุมัติ",
    cancelled: "ยกเลิก",
  });
  // ป้ายสถานะใช้ class .badge ของระบบ (styles.css) จึงแปลงเป็นชื่อ class ที่ระบบมีสีให้แล้ว
  const STATUS_BADGE_CLASS = Object.freeze({
    pending_dept: "pending_approval", pending_hr: "pending_approval", pending_final: "pending_approval",
    approved: "completed", rejected: "rejected", cancelled: "cancelled",
  });
  const statusLabel = (status) => STATUS_LABELS[status] ?? status ?? "";
  const statusBadgeClass = (status) => STATUS_BADGE_CLASS[status] ?? "";
  // ใบที่จบแล้ว (ไม่ใช่งานค้าง): อนุมัติครบ · ไม่อนุมัติ · ยกเลิก
  const CLOSED_STATUSES = Object.freeze(["approved", "rejected", "cancelled"]);
  const isTestDoc = (docNo) => String(docNo ?? "").startsWith("TEST-");

  // ป้ายหลักฐาน (evidence_status จากฐานข้อมูล): none = ไม่เคยถูกขอ (ไม่แสดง)
  const EVIDENCE_LABELS = Object.freeze({ requested: "รอหลักฐาน", overdue: "หลักฐานเลยกำหนด", received: "ได้รับหลักฐานแล้ว" });
  const EVIDENCE_BADGE_CLASS = Object.freeze({ requested: "more_info", overdue: "rejected", received: "completed" });
  const evidenceLabel = (status) => EVIDENCE_LABELS[status] ?? "";
  const evidenceBadgeClass = (status) => EVIDENCE_BADGE_CLASS[status] ?? "";
  const evidenceText = (status, dueDate) => (EVIDENCE_LABELS[status] ? `${EVIDENCE_LABELS[status]}${dueDate && status !== "received" ? ` · กำหนด ${formatDate(dueDate)}` : ""}` : "");

  /* ---------- จำนวนวัน/ชั่วโมง/ช่วงวันที่ (ฐานข้อมูลเก็บเป็นนาที) ---------- */
  const roundHours = (hours) => Math.round(hours * 100) / 100;
  function splitMinutes(minutes) {
    const total = Number(minutes);
    if (!Number.isFinite(total) || total <= 0) return { days: 0, hours: 0 };
    return { days: Math.floor(total / MINUTES_PER_DAY), hours: roundHours((total % MINUTES_PER_DAY) / 60) };
  }
  // "5 วัน 2 ชม." (รูปเดียวกับ duration_text ของฐานข้อมูล) · ไม่มีค่า = ""
  function formatDuration(minutes) {
    if (minutes === null || minutes === undefined || minutes === "" || !Number.isFinite(Number(minutes))) return "";
    const { days, hours } = splitMinutes(minutes);
    if (!days && !hours) return "0 วัน";
    return [days ? `${days} วัน` : "", hours ? `${hours} ชม.` : ""].filter(Boolean).join(" ");
  }
  const timeText = (time) => String(time ?? "").slice(0, 5);
  // ช่วงที่ลาของแถว/ใบ: ทั้งวัน = วันเดียวหรือช่วงวัน · ครึ่งวัน = วัน + เช้า/บ่าย · รายชั่วโมง = วัน + เวลา
  function leavePeriodText(row) {
    if (!row?.start_date) return "";
    if (row.unit === "half_day") return `${formatDate(row.start_date)} (${halfLabel(row.half) || "ครึ่งวัน"})`;
    if (row.unit === "hours") return `${formatDate(row.start_date)} ${timeText(row.start_time)}–${timeText(row.end_time)} น.`;
    return !row.end_date || row.end_date === row.start_date ? formatDate(row.start_date) : `${formatDate(row.start_date)} – ${formatDate(row.end_date)}`;
  }
  // ปีของสิทธิ์แสดงเป็น พ.ศ. เหมือนวันที่ทั้งระบบ (value ที่ส่งฐานข้อมูลเป็น ค.ศ.)
  const yearLabel = (year) => `${Number(year) + base.YEAR_OFFSET}`;
  // ตัวเลือกปี: ปีนี้ ย้อนหลัง 3 ปี และปีหน้า (เรียงใหม่ก่อน)
  function yearOptions(today = todayBangkok()) {
    const current = Number(String(today).slice(0, 4));
    return [current + 1, current, current - 1, current - 2, current - 3].map((year) => ({ value: String(year), label: yearLabel(year) }));
  }
  const readYear = (value, fallback) => {
    const year = Number(value);
    return Number.isInteger(year) && year >= 2000 && year <= 2200 ? year : fallback;
  };

  /* ---------- ยอดสิทธิ์ ---------- */
  // items จาก app_hrlv_my_balance: ลา+ แสดงสิทธิ์/ใช้ไป/รออนุมัติ/คงเหลือ · ลา− แสดงยอดที่ใช้ไป · limited = false → ไม่จำกัด
  function balanceRows(balance) {
    const items = Array.isArray(balance?.items) ? balance.items : [];
    return items.map((item) => {
      const limited = Boolean(item.limited);
      return {
        leaveTypeId: item.leave_type_id,
        name: item.name_th,
        payGroup: item.pay_group,
        isActive: item.is_active !== false,
        limited,
        entitlement: limited ? formatDuration(item.entitlement_minutes) : "ไม่จำกัด",
        used: formatDuration(item.used_minutes) || "0 วัน",
        pending: Number(item.pending_minutes) > 0 ? formatDuration(item.pending_minutes) : "",
        remaining: limited ? formatDuration(item.remaining_minutes) || "0 วัน" : "",
        exhausted: limited && Number(item.remaining_minutes) <= 0,
        note: BALANCE_SOURCE_NOTES[item.source] ?? "",
      };
    });
  }
  const BALANCE_SOURCE_NOTES = Object.freeze({
    override: "HR ปรับสิทธิ์ให้เฉพาะคุณ",
    rule_not_yet: "อายุงานยังไม่ถึงเกณฑ์",
    rule_not_applicable: "ไม่มีสิทธิ์สำหรับประเภทพนักงานของคุณ",
    no_profile: "ยังไม่ได้ตั้งค่าข้อมูลพนักงาน",
  });
  const NO_PROFILE_MESSAGE = "ยังไม่ได้ตั้งค่าข้อมูลพนักงาน (รายเดือน/รายวัน และวันที่เริ่มงาน) ในระบบใบลา กรุณาติดต่อฝ่ายทรัพยากรบุคคล (HR) ให้ตั้งค่าก่อนจึงจะยื่นใบลาได้";
  // ตัวเลือกประเภทลา: เฉพาะที่เปิดใช้ จัดกลุ่ม ลา+ / ลา− เรียงตาม sort_order แล้วชื่อ
  function groupLeaveTypes(types) {
    const active = (Array.isArray(types) ? types : []).filter((type) => type?.is_active !== false);
    const sorted = active.slice().sort((a, b) => (Number(a.sort_order) - Number(b.sort_order)) || (Number(a.id) - Number(b.id)));
    return { plus: sorted.filter((type) => type.pay_group === "plus"), minus: sorted.filter((type) => type.pay_group === "minus") };
  }
  // เมื่อสิทธิ์ลา+ ไม่พอ ฐานข้อมูลปฏิเสธด้วยข้อความไทย (สิทธิ์…ไม่พอ / ยังไม่มีสิทธิ์ / ไม่มีสิทธิ์) → หน้าเว็บเสนอ "เปลี่ยนเป็นลาไม่ได้รับค่าจ้าง" (ผู้ลากดเอง ไม่เปลี่ยนให้อัตโนมัติ)
  const QUOTA_REFUSAL = /สิทธิ์.{0,60}(ไม่พอ|เกิน)|ยังไม่มีสิทธิ์|ไม่มีสิทธิ์/;
  const isQuotaRefusal = (message) => QUOTA_REFUSAL.test(String(message ?? ""));
  // ประเภทลา− ตัวแรก (ลำดับแสดง) ที่เสนอให้เปลี่ยนไปใช้ · ไม่มี = null
  const firstMinusType = (types) => groupLeaveTypes(types).minus[0] ?? null;
  // ข้อความเตือนตอนยื่นย้อนหลัง/แนบเอกสาร จากประเภทที่เลือก (เตือนอย่างเดียว ฐานข้อมูลเป็นผู้ตัดสิน)
  const backdateNote = (type) => (Number.isInteger(type?.max_backdate_days) ? `ประเภทนี้ยื่นย้อนหลังได้ไม่เกิน ${type.max_backdate_days} วัน (HR บันทึกแทนไม่จำกัด)` : "");
  const attachHintText = (days) => `ลาตั้งแต่ ${days} วันขึ้นไป แนะนำให้แนบเอกสาร (เช่น ใบรับรองแพทย์) · ไม่บังคับ แนบตอนนี้หรือภายหลังได้ (${ATTACH_WINDOW_NOTE})`;

  /* ---------- ฟอร์มยื่นใบลา ---------- */
  const EMPTY_LEAVE_FORM = Object.freeze({
    leave_type_id: "", unit: "full_day", start_date: "", end_date: "", half: "am", start_time: "", end_time: "", reason: "", employee_id: "", filed_reason: "",
  });
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  // กติกาตามรูปแบบของ MNP_FORM_STEPS.validate (modules/form-steps.js) · behalf = HR บันทึกแทนพนักงาน (ต้องเลือกพนักงานและใส่เหตุผลการบันทึกแทน)
  // today() อ่านใหม่ทุกครั้ง · วันที่ย้อนหลังได้ (ลาป่วยย้อนหลัง) ฐานข้อมูลตัดสินเพดานของแต่ละประเภท
  function leaveRules({ unit = () => "full_day", behalf = false } = {}) {
    const rules = [];
    if (behalf) {
      rules.push({ name: "employee_id", required: true, message: "กรุณาเลือกพนักงานที่ต้องการบันทึกใบลาแทน" });
      rules.push({ name: "filed_reason", required: true, message: "กรุณาระบุเหตุผลที่บันทึกแทนพนักงาน", check: (value) => charCount(value) <= MAX_REASON, checkMessage: `เหตุผลต้องไม่เกิน ${MAX_REASON} ตัวอักษร` });
    }
    rules.push(
      { name: "leave_type_id", required: true, message: "กรุณาเลือกประเภทการลา" },
      { name: "start_date", required: true, message: "กรุณาเลือกวันที่ลา", check: (value) => isRealDate(value), checkMessage: "วันที่ลาไม่ถูกต้อง" },
      {
        name: "end_date", message: "กรุณาเลือกวันสุดท้ายที่ลา",
        get required() { return unit() === "full_day"; },
        check: (value, values) => unit() !== "full_day" || (isRealDate(value) && (!isRealDate(values?.start_date) || value >= values.start_date)),
        checkMessage: "วันสุดท้ายต้องเป็นวันเดียวกับวันเริ่มหรือหลังจากนั้น",
      },
      {
        name: "start_time", message: "กรุณาเลือกเวลาเริ่ม",
        get required() { return unit() === "hours"; },
        check: (value) => unit() !== "hours" || TIME_RE.test(String(value ?? "")), checkMessage: "เวลาเริ่มไม่ถูกต้อง",
      },
      {
        name: "end_time", message: "กรุณาเลือกเวลาสิ้นสุด",
        get required() { return unit() === "hours"; },
        check: (value, values) => unit() !== "hours" || (TIME_RE.test(String(value ?? "")) && (!TIME_RE.test(String(values?.start_time ?? "")) || value > values.start_time)),
        checkMessage: "เวลาสิ้นสุดต้องหลังเวลาเริ่ม",
      },
      { name: "reason", required: true, message: "กรุณาระบุเหตุผลการลา", check: (value) => charCount(value) <= MAX_REASON, checkMessage: `เหตุผลต้องไม่เกิน ${MAX_REASON} ตัวอักษร` },
    );
    return rules;
  }
  // ข้ามปีปฏิทินไม่ได้ (ให้แยกเป็น 2 ใบ) · ตรวจฝั่งหน้าเว็บให้เห็นก่อนส่ง (ฐานข้อมูลตรวจซ้ำ) · ไม่ผิด = null
  function validateSpan(values) {
    if (values.unit === "full_day" && isRealDate(values.start_date) && isRealDate(values.end_date) && values.start_date.slice(0, 4) !== values.end_date.slice(0, 4)) {
      return { name: "end_date", message: "ใบลาข้ามปีไม่ได้ กรุณาแยกเป็น 2 ใบ (ถึง 31 ธ.ค. และตั้งแต่ 1 ม.ค.)" };
    }
    return null;
  }
  // ครบพอให้ขอ "ตัวอย่างจำนวนวัน" จากฐานข้อมูลได้หรือยัง (ยังไม่ครบ = ไม่ยิงคำขอ)
  function previewReady(values) {
    if (!values.leave_type_id || !isRealDate(values.start_date)) return false;
    if (values.unit === "full_day") return isRealDate(values.end_date) && values.end_date >= values.start_date && !validateSpan(values);
    if (values.unit === "half_day") return values.half === "am" || values.half === "pm";
    if (values.unit === "hours") return TIME_RE.test(String(values.start_time ?? "")) && TIME_RE.test(String(values.end_time ?? "")) && values.end_time > values.start_time;
    return false;
  }
  function spanParams(values) {
    const unit = values.unit;
    return {
      p_leave_type_id: Number(values.leave_type_id),
      p_unit: unit,
      p_start_date: String(values.start_date).trim(),
      p_end_date: unit === "full_day" ? String(values.end_date || values.start_date).trim() : String(values.start_date).trim(),
      p_half: unit === "half_day" ? values.half : null,
      p_start_time: unit === "hours" ? String(values.start_time).trim() : null,
      p_end_time: unit === "hours" ? String(values.end_time).trim() : null,
    };
  }
  const previewParams = (values, employeeId = null) => ({ ...spanParams(values), p_employee_id: employeeId || null });
  const createParams = (values) => ({ ...spanParams(values), p_reason: String(values.reason ?? "").trim() });
  const createForParams = (values) => ({ p_employee_id: values.employee_id, ...spanParams(values), p_reason: String(values.reason ?? "").trim(), p_filed_reason: String(values.filed_reason ?? "").trim() });

  // ผลของ app_hrlv_preview_minutes → ข้อความ/สถานะบนแผงตัวอย่าง (ok:false = ฐานข้อมูลบอกว่ายื่นแบบนี้ไม่ได้ พร้อมเหตุผลไทย)
  function describePreview(preview) {
    if (!preview) return null;
    if (!preview.ok) return { ok: false, error: String(preview.error ?? "") };
    const plus = preview.pay_group === "plus";
    return {
      ok: true,
      duration: preview.duration_text || formatDuration(preview.total_minutes),
      payGroup: preview.pay_group,
      groupLabel: payGroupLabel(preview.pay_group),
      limited: Boolean(preview.limited),
      remaining: plus && preview.limited ? formatDuration(preview.remaining_minutes) || "0 วัน" : "",
      remainingAfter: plus && preview.limited ? formatDuration(Math.max(0, Number(preview.remaining_after_minutes) || 0)) || "0 วัน" : "",
      overQuota: Boolean(preview.over_quota),
      attachHintDays: preview.attach_hint && Number.isInteger(preview.attach_hint_days) ? preview.attach_hint_days : null,
      typeName: preview.leave_type?.name_th ?? "",
    };
  }

  /* ---------- ปุ่มตาม allowed_actions ---------- */
  // ลำดับตามฐานข้อมูล: approve reject reclassify request_evidence cancel attach · reason = ต้องกรอกเหตุผล · opens = เปิดฟอร์มของตัวเอง (ไม่ยิง RPC ทันที)
  const ACTION_BUTTONS = Object.freeze({
    approve: { label: "อนุมัติ", tone: "success", rpc: "app_hrlv_approve", done: "อนุมัติแล้ว", confirmTitle: "อนุมัติใบลานี้?", confirmMessage: "การกดอนุมัติบันทึกชื่อ วันที่ และเวลาของคุณเป็นลายเซ็นอิเล็กทรอนิกส์ แก้ไขย้อนหลังไม่ได้" },
    reject: { label: "ไม่อนุมัติ", tone: "danger", rpc: "app_hrlv_reject", done: "บันทึกการไม่อนุมัติแล้ว", reason: { title: "ไม่อนุมัติใบลานี้?", label: "เหตุผลที่ไม่อนุมัติ", hint: "ใบนี้จะจบทันทีและเปิดใหม่ไม่ได้ ผู้ลาต้องยื่นเป็นใบใหม่", confirmLabel: "ไม่อนุมัติ" } },
    reclassify: { label: "เปลี่ยนประเภทลา", tone: "secondary", opens: "reclassify" },
    request_evidence: { label: "ขอหลักฐาน", tone: "secondary", opens: "evidence" },
    cancel: { label: "ยกเลิกใบลา", tone: "danger", rpc: "app_hrlv_cancel", done: "ยกเลิกใบลาแล้ว", reason: { title: "ยกเลิกใบลานี้?", label: "เหตุผลที่ยกเลิก", hint: "ใบที่ยกเลิกแล้วเปิดใหม่ไม่ได้ ต้องยื่นเป็นใบใหม่และได้เลขใหม่", confirmLabel: "ยกเลิกใบลา" } },
    attach: { label: "แนบไฟล์เพิ่ม", tone: "secondary", opens: "attach" },
  });
  const ACTION_ORDER = Object.freeze(["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]);
  // allowed = allowed_actions จาก app_hrlv_get_detail · action ที่ไม่รู้จักไม่ขึ้นเป็นปุ่ม
  function actionButtons(allowed) {
    const set = new Set(Array.isArray(allowed) ? allowed : []);
    return ACTION_ORDER.filter((action) => set.has(action)).map((action) => ({ action, ...ACTION_BUTTONS[action] }));
  }
  // อนุมัติแทนผู้ลา/ยกเลิกของคนอื่น: ผู้กดไม่ใช่ผู้ลา (HR ยกเลิกใบที่อนุมัติครบแล้วหรือใบที่ค้าง) · ใช้ปรับข้อความกล่องเหตุผล
  const isCancelByOther = (detail, role) => Boolean(role?.employee_no) && Boolean(detail?.employee?.employee_no) && role.employee_no !== detail.employee.employee_no;
  const CANCEL_BY_HR = Object.freeze({ title: "ยกเลิกใบลาของพนักงานนี้?", label: "เหตุผลที่ยกเลิก", hint: "ระบบบันทึกชื่อคุณว่าเป็นผู้ยกเลิกแทนผู้ลาพร้อมเหตุผลนี้ และแจ้งผู้ลา ใบที่ยกเลิกแล้วเปิดใหม่ไม่ได้", confirmLabel: "ยกเลิกใบลา" });
  const cancelReasonSpec = (detail, role) => ({ ...(isCancelByOther(detail, role) ? CANCEL_BY_HR : ACTION_BUTTONS.cancel.reason), maxLength: MAX_REASON });
  function validateReason(reason, kind = "ไม่อนุมัติ") {
    const text = String(reason ?? "").trim();
    if (!text) return `กรุณาระบุเหตุผลที่${kind}`;
    if (charCount(text) > MAX_REASON) return `เหตุผลต้องไม่เกิน ${MAX_REASON} ตัวอักษร`;
    return null;
  }

  /* ---------- เปลี่ยนประเภทลา (HR) / ขอหลักฐาน (HR) ---------- */
  const EMPTY_RECLASSIFY_FORM = Object.freeze({ new_leave_type_id: "", reason: "" });
  function reclassifyRules() {
    return [
      { name: "new_leave_type_id", required: true, message: "กรุณาเลือกประเภทลาใหม่" },
      { name: "reason", required: true, message: "กรุณาระบุเหตุผลที่เปลี่ยนประเภทลา", check: (value) => charCount(value) <= MAX_REASON, checkMessage: `เหตุผลต้องไม่เกิน ${MAX_REASON} ตัวอักษร` },
    ];
  }
  const reclassifyParams = (requestId, values) => ({ p_request_id: requestId, p_new_leave_type_id: Number(values.new_leave_type_id), p_reason: String(values.reason ?? "").trim() });
  // ประเภทที่เปลี่ยนไปได้: เปิดใช้ ไม่ใช่ประเภทปัจจุบัน และกลุ่มเดียวกับใบ (ฐานข้อมูลบังคับ "ฝั่งเดียวกับใบ"เฉพาะบางกรณี ตัดสินจริงที่ฐานข้อมูล) → แสดงทุกประเภทที่เปิดใช้ ยกเว้นประเภทเดิม
  const reclassifyOptions = (types, detail) => (Array.isArray(types) ? types : []).filter((type) => type?.is_active !== false && Number(type.id) !== Number(detail?.leave_type?.id));
  const addDaysIso = (dateOnly, days) => {
    const [year, month, day] = String(dateOnly).split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  };
  const defaultEvidenceDue = (today = todayBangkok()) => addDaysIso(today, EVIDENCE_DEFAULT_DAYS);
  const evidenceDateRange = (today = todayBangkok()) => ({ min: today, max: addDaysIso(today, EVIDENCE_MAX_DAYS) });
  function evidenceRules({ today = () => todayBangkok() } = {}) {
    return [
      {
        name: "due_date", required: true, message: "กรุณาเลือกวันกำหนดส่งหลักฐาน",
        check: (value) => { const range = evidenceDateRange(today()); return isRealDate(value) && value >= range.min && value <= range.max; },
        checkMessage: `วันกำหนดต้องไม่ย้อนอดีตและไม่เกิน ${EVIDENCE_MAX_DAYS} วันนับจากวันนี้`,
      },
      { name: "note", message: "", check: (value) => charCount(value) <= MAX_REASON, checkMessage: `หมายเหตุต้องไม่เกิน ${MAX_REASON} ตัวอักษร` },
    ];
  }
  const evidenceParams = (requestId, values) => ({ p_request_id: requestId, p_due_date: String(values.due_date ?? "").trim(), p_note: String(values.note ?? "").trim() || null });

  /* ---------- สายอนุมัติ / ประวัติ ---------- */
  // ขั้นของแถบ "ไปถึงไหนแล้ว" (รูปแบบเดียวกับ MNP_OFFICE_STEPPER.compute) · "submitted" ไม่ใช่สถานะจริง (ขั้นแรกผ่านแล้วเสมอเมื่อมีใบ) · ขั้นสุดท้ายเรียกตามประเภทพนักงาน
  const stagesFor = (employmentType) => Object.freeze([
    Object.freeze({ statuses: Object.freeze(["submitted"]), label: "ยื่นใบลา", short: "ยื่นใบลา" }),
    Object.freeze({ statuses: Object.freeze(["pending_dept"]), label: "ผู้จัดการแผนก", short: "อนุมัติแผนก" }),
    Object.freeze({ statuses: Object.freeze(["pending_hr"]), label: "ฝ่าย HR", short: "HR" }),
    Object.freeze({ statuses: Object.freeze(["pending_final"]), label: finalApproverLabel(employmentType), short: employmentType === "daily" ? "ผจก.โรงงาน" : employmentType === "monthly" ? "ผจก.ทั่วไป" : "ขั้นสุดท้าย" }),
    Object.freeze({ statuses: Object.freeze(["approved"]), label: "อนุมัติครบ", short: "อนุมัติครบ" }),
  ]);
  const HOME_STAGES = stagesFor(null);
  // แถบขั้นตอนของใบ (ใบที่ไม่อนุมัติ/ยกเลิกไม่แสดง = null) · ขั้นที่ถูกข้ามบอกในตารางสายอนุมัติ ไม่ใช่ที่แถบ
  function stepperFor(detail, stepper = root.MNP_OFFICE_STEPPER) {
    return stepper?.compute?.({ stages: stagesFor(detail?.employment_type), status: detail?.status, requesterWord: "ผู้ลา" }) ?? null;
  }
  // สรุป 3 ขั้นในหน้ารายละเอียด: อนุมัติแล้ว · ข้าม (พร้อมเหตุผล) · ไม่อนุมัติ (จาก events) · รอ · ไม่มี (ใบจบไปก่อนถึงขั้นนี้)
  function approvalSummary(detail) {
    const events = Array.isArray(detail?.events) ? detail.events : [];
    const closedWithoutDecision = detail?.status === "cancelled" || detail?.status === "rejected";
    return ["dept", "hr", "final"].map((step) => {
      const label = stepLabel(step, detail?.employment_type);
      const done = detail?.approvals?.[step];
      if (done?.state === "approved") return { key: step, label, state: "approved", by: done.by, at: done.at, reason: "" };
      if (done?.state === "skipped") return { key: step, label, state: "skipped", by: done.by, at: done.at, reason: done.reason ?? "" };
      const rejection = events.find((event) => event.action === "rejected" && event.step === step);
      if (rejection) return { key: step, label, state: "rejected", by: rejection.actor_full_name, at: rejection.created_at, reason: rejection.reason ?? "" };
      return { key: step, label, state: closedWithoutDecision ? "none" : "waiting", by: null, at: null, reason: "" };
    });
  }
  const APPROVAL_STATE_LABELS = Object.freeze({ approved: "อนุมัติแล้ว", skipped: "ข้ามขั้น", rejected: "ไม่อนุมัติ", waiting: "รอ", none: "—" });

  const EVENT_LABELS = Object.freeze({
    created: "ผู้ลายื่นใบลา",
    filed_by_hr: "HR บันทึกใบลาแทนผู้ลา",
    dept_approved: "ผู้จัดการแผนกอนุมัติ",
    hr_approved: "ฝ่าย HR อนุมัติ",
    final_approved: "ผู้อนุมัติขั้นสุดท้ายอนุมัติ",
    dept_skipped: "ข้ามขั้นผู้จัดการแผนก",
    hr_skipped: "ข้ามขั้นฝ่าย HR",
    final_skipped: "ข้ามขั้นผู้อนุมัติสุดท้าย",
    rejected: "ไม่อนุมัติ",
    cancelled: "ยกเลิกใบลา",
    hr_reclassified: "HR เปลี่ยนประเภทลา",
    evidence_requested: "HR ขอหลักฐาน",
    attachment_added: "แนบไฟล์",
  });
  // ป้ายในไทม์ไลน์: ไม่อนุมัติบอกขั้น · ยกเลิกโดยคนอื่นที่ไม่ใช่ผู้ลา = ยกเลิกแทน
  function eventLabelFor(event, detail) {
    if (event?.action === "rejected" && event.step) return `${stepLabel(event.step, detail?.employment_type)}ไม่อนุมัติ`;
    if (event?.action === "cancelled" && detail?.employee?.employee_no && event.actor_employee_no && event.actor_employee_no !== detail.employee.employee_no) return "HR ยกเลิกใบลาแทนผู้ลา";
    return EVENT_LABELS[event?.action] ?? event?.action ?? "";
  }
  // บรรทัดรายละเอียดใต้ป้าย (เฉพาะเหตุการณ์ที่มีข้อมูลเพิ่ม): เปลี่ยนประเภท จาก→เป็น · ขอหลักฐาน วันกำหนด · แนบไฟล์ ชื่อไฟล์
  function eventDetailText(event) {
    const detail = event?.detail ?? {};
    if (event?.action === "hr_reclassified" && detail.from && detail.to) {
      return `จาก ${detail.from.name_th} (${payGroupShort(detail.from.pay_group)}) เป็น ${detail.to.name_th} (${payGroupShort(detail.to.pay_group)})`;
    }
    if (event?.action === "evidence_requested" && detail.due_date) return `กำหนดส่งหลักฐาน ${formatDate(detail.due_date)}`;
    if (event?.action === "attachment_added" && detail.file_name) return detail.file_name;
    return "";
  }

  /* ---------- ไฟล์แนบ ---------- */
  const fileBucket = (isTest) => (isTest ? "hrlv-test-files" : "hrlv-files");
  // ไฟล์ของ gallery ใน app.js (attachmentGalleryHtml / hydrateAttachmentGallery) ใช้ชื่อฟิลด์ content_type
  const galleryFile = (file) => ({ id: file.id, file_name: file.file_name, content_type: file.mime_type, size_bytes: file.size_bytes, storage_path: file.storage_path });
  const EMPTY_ATTACH_FILES_MESSAGE = "กรุณาเลือกไฟล์ที่ต้องการแนบ";
  // ผลล้างข้อมูลทดสอบ (ฐานข้อมูลลบแถว · หน้าเว็บลบไฟล์ใน Storage ตามรายการ path) ใช้ตัวกลางของใบสั่งงาน IT
  const purgeSummary = (args) => base.purgeSummary(args);

  /* ---------- ตัวเลขบนการ์ด / งานบนหน้าแรก ---------- */
  const rowId = (row) => (row?.id === null || row?.id === undefined ? null : String(row.id));
  // จำนวนใบที่ยังไม่จบที่ผู้ใช้เห็น (นับไม่ซ้ำ) จากทุกแหล่ง · แหล่งที่อ่านไม่ได้ผู้เรียกไม่ส่งมา (ใช้ null ที่ผู้เรียก)
  function openLeaveCount(...sources) {
    const ids = new Set();
    for (const rows of sources) for (const row of Array.isArray(rows) ? rows : []) {
      const id = rowId(row);
      if (id && !CLOSED_STATUSES.includes(row.status)) ids.add(id);
    }
    return ids.size;
  }
  // รวมงานที่รอ "คุณ": รออนุมัติ + (HR) หลักฐานเลยกำหนด + (ผู้ลา) ถูกขอหลักฐาน · ค่าที่นับไม่ได้ (null) ข้ามไป
  function cardSummary({ approvals = null, overdue = null, toProve = null, openCount = null } = {}) {
    const parts = [
      { key: "approvals", label: "รออนุมัติ", count: approvals },
      { key: "overdue", label: "หลักฐานเลยกำหนด", count: overdue },
      { key: "prove", label: "ถูกขอหลักฐาน", count: toProve },
    ].filter((part) => Number.isFinite(part.count) && part.count > 0);
    const total = parts.reduce((sum, part) => sum + part.count, 0);
    return {
      total, parts,
      openCount: Number.isFinite(openCount) ? openCount : null,
      badge: total > 0 ? `${total} รอคุณ` : "",
      title: parts.map((part) => `${part.label} ${part.count}`).join(" · "),
    };
  }
  const leaveUrl = (view = "mine", extra = {}) => {
    const query = new URLSearchParams({ module: "leave" });
    if (view && view !== "mine") query.set("view", view);
    for (const [key, value] of Object.entries(extra)) if (value) query.set(key, value);
    return `#/office?${query.toString()}`;
  };
  const rowTitle = (row) => [row?.leave_type_name, leavePeriodText(row)].filter(Boolean).join(" · ");
  const rowMeta = (row) => [row?.employee_name, row?.department_name, formatDuration(row?.total_minutes)].filter(Boolean).join(" · ");
  // งานบนหน้าแรก "งานของคุณวันนี้" (สัญญาที่หัว modules/office-home.js) · pending = app_hrlv_list_pending · evidence = app_hrlv_list_evidence (HR) · mine = app_hrlv_list_mine
  // tasks = รออนุมัติ · หลักฐานเลยกำหนด (HR) · ถูกขอหลักฐาน (ผู้ลา) ไม่ซ้ำกันด้วย id · mine = ใบของฉันที่ยังไม่จบ (ไม่ซ้ำกับ tasks)
  function homeWork({ role, pending, evidence, mine }, stepper = root.MNP_OFFICE_STEPPER) {
    const tasks = [];
    const taken = new Set();
    const list = (value) => (Array.isArray(value) ? value : []);
    const addTask = (row, task, meta) => {
      const id = rowId(row);
      if (!id || taken.has(id)) return;
      taken.add(id);
      tasks.push({ id: row.id, docNo: row.doc_no, typeCode: MODULE_CODE, typeName: TYPE_NAME, title: rowTitle(row), task, href: leaveUrl("order", { id: row.id }), urgent: false, createdAt: row.created_at, stageSince: null, meta });
    };
    for (const row of list(pending)) if (!CLOSED_STATUSES.includes(row.status)) addTask(row, "รออนุมัติ", rowMeta(row));
    if (role?.is_hr) for (const row of list(evidence)) if (row.evidence_status === "overdue") addTask(row, "หลักฐานเลยกำหนด", rowMeta(row));
    const mineRows = list(mine);
    for (const row of mineRows) if (row.evidence_status === "requested" || row.evidence_status === "overdue") addTask(row, row.evidence_status === "overdue" ? "หลักฐานเลยกำหนด" : "ถูกขอหลักฐาน", evidenceText(row.evidence_status, row.evidence_due_date));
    const mineOpen = mineRows.filter((row) => rowId(row) && !CLOSED_STATUSES.includes(row.status) && !taken.has(rowId(row))).map((row) => ({
      id: row.id, at: row.created_at, docNo: row.doc_no, typeCode: MODULE_CODE, typeName: TYPE_NAME, title: rowTitle(row), href: leaveUrl("order", { id: row.id }), urgent: false,
      progressStatus: row.status, stages: stagesFor(row.employment_type),
      step: stepper?.compute?.({ stages: stagesFor(row.employment_type), status: row.status, requesterWord: "คุณ" }) ?? null,
      label: statusLabel(row.status),
    }));
    return { tasks, mine: mineOpen };
  }

  /* ---------- ทะเบียนรายปี + ใบพิมพ์ (ledger) ---------- */
  const LEDGER_DOCS = Object.freeze({
    plus: { group: "plus", title: "ใบลาหยุดงาน", note: "เฉพาะการลาที่ไม่หักเงิน (ลา+)" },
    minus: { group: "minus", title: "ใบบันทึกหยุดงาน", note: "เฉพาะการลาที่หักเงิน (ลา−)" },
  });
  const COMPANY_NAME = "บริษัท เอ็ม แอนด์ พี เวิลด์ โพลิเมอร์ จำกัด";
  // หมายเหตุท้ายฟอร์ม (2 ข้อตามฟอร์ม HR-FM17) · ไม่ใส่จำนวนวันตายตัว เพราะสิทธิ์ต่อปี HR ตั้งเองในหน้าตั้งค่า
  const LEDGER_NOTES = Object.freeze([
    "สิทธิการลาเกิดขึ้นเมื่อลาถูกต้องตามระเบียบของบริษัท (สิทธิพักผ่อนประจำปีเริ่มเมื่ออายุงานครบตามเกณฑ์ที่บริษัทกำหนด)",
    "การลาที่ไม่ถูกต้องตามระเบียบ หรือไม่ได้รับอนุญาต ถือเป็นการขาดงาน",
  ]);
  const MINUTES_CELL = (minutes) => {
    const { days, hours } = splitMinutes(minutes);
    return { days: days || "", hours: hours || "" };
  };
  // คอลัมน์ของแผ่น: ประเภทลาที่เปิดใช้ของกลุ่มนั้น (ตามลำดับแสดง) + ประเภทที่มีใบในปีนั้นแต่ปิดใช้แล้ว · สร้างจากข้อมูลจริง ไม่ฮาร์ดโค้ดรายชื่อประเภท
  function ledgerColumns(group, types, rows) {
    const columns = [];
    const seen = new Set();
    const add = (id, name) => { if (!seen.has(Number(id))) { seen.add(Number(id)); columns.push({ id: Number(id), name }); } };
    const ordered = (Array.isArray(types) ? types : []).filter((type) => type.pay_group === group && type.is_active !== false).sort((a, b) => (Number(a.sort_order) - Number(b.sort_order)) || (Number(a.id) - Number(b.id)));
    for (const type of ordered) add(type.id, type.name_th);
    for (const row of rows) if (row.pay_group === group) add(row.leave_type_id, row.leave_type_name);
    return columns;
  }
  // สิทธิการลาในหัวฟอร์ม: ลา+ ที่จำกัดสิทธิ์ "ชื่อ N วัน" · ไม่มี = ""
  function entitlementText(balance, group) {
    return balanceRows(balance).filter((row) => row.payGroup === group && row.limited && row.isActive).map((row) => `${row.name} ${row.entitlement}`).join(" · ");
  }
  const personName = (info) => info?.by ?? "";
  // ช่องลายเซ็น 4 ช่องของแถว: ผู้ลา (ถ้า HR บันทึกแทน ผู้ลาไม่ได้เซ็น) · หัวหน้า/ผจก.แผนก · HR · ผู้อนุมัติ · ขั้นที่ข้าม = "ข้าม"
  function ledgerSignatures(row, employeeName) {
    const approval = (step) => {
      const info = row.approvals?.[step];
      if (!info) return { name: "", at: "", skipped: false };
      return info.state === "skipped" ? { name: "ข้าม", at: "", skipped: true } : { name: personName(info), at: info.at ? formatDateTime(info.at) : "", skipped: false };
    };
    const employee = row.filed_by_name
      ? { name: `HR บันทึกแทน: ${row.filed_by_name}`, at: row.created_at ? formatDateTime(row.created_at) : "", skipped: false }
      : { name: employeeName ?? "", at: row.created_at ? formatDateTime(row.created_at) : "", skipped: false };
    return { employee, dept: approval("dept"), hr: approval("hr"), final: approval("final") };
  }
  // แบ่งแถวเป็นแผ่น (ROWS_PER_SHEET ต่อแผ่น) พร้อมยอดรวมของแผ่น และ (ถ้ามีหลายแผ่น) ยอดรวมทั้งปี
  // ledger = app_hrlv_ledger · types = app_hrlv_list_leave_types · group = "plus" | "minus" · คืน null ถ้ากลุ่มนี้ไม่มีรายการและไม่มีคอลัมน์
  function ledgerSheets(ledger, types, group, rowsPerSheet = ROWS_PER_SHEET) {
    const allRows = (Array.isArray(ledger?.rows) ? ledger.rows : []).filter((row) => row.pay_group === group);
    const columns = ledgerColumns(group, types, allRows);
    const employeeName = ledger?.employee?.full_name ?? "";
    const prepared = allRows.map((row) => ({
      docNo: row.doc_no,
      writtenOn: formatDateOf(row.created_at),
      period: leavePeriodText(row),
      typeId: Number(row.leave_type_id),
      minutes: Number(row.total_minutes) || 0,
      cell: MINUTES_CELL(row.total_minutes),
      reason: row.reason ?? "",
      signs: ledgerSignatures(row, employeeName),
    }));
    const sum = (list) => Object.fromEntries(columns.map((column) => [column.id, MINUTES_CELL(list.filter((row) => row.typeId === column.id).reduce((total, row) => total + row.minutes, 0))]));
    const chunks = [];
    for (let index = 0; index < prepared.length; index += rowsPerSheet) chunks.push(prepared.slice(index, index + rowsPerSheet));
    if (!chunks.length) chunks.push([]); // ไม่มีรายการ = ยังพิมพ์ฟอร์มเปล่า 1 แผ่นได้
    const sheets = chunks.map((rows, index) => ({ no: index + 1, rows, blanks: Math.max(0, rowsPerSheet - rows.length), totals: sum(rows) }));
    return { group, doc: LEDGER_DOCS[group], columns, sheets, sheetCount: sheets.length, yearTotals: sheets.length > 1 ? sum(prepared) : null, hasRows: prepared.length > 0 };
  }
  // หัวฟอร์ม: ชื่อบริษัท + ข้อมูลพนักงาน
  function ledgerHead(ledger) {
    const employee = ledger?.employee ?? {};
    return {
      company: COMPANY_NAME,
      employeeName: employee.full_name ?? "",
      employmentLabel: employmentLabel(employee.employment_type),
      startDate: employee.start_date ? formatDate(employee.start_date) : "",
      department: employee.department?.name_th ?? employee.department_name ?? (typeof employee.department === "string" ? employee.department : ""),
      employeeNo: employee.employee_no ?? "",
      year: ledger?.year ? yearLabel(ledger.year) : "",
      formCode: [ledger?.form?.form_code, ledger?.form?.form_rev].filter(Boolean).join(" "),
    };
  }
  // ชื่อใบพิมพ์เต็ม: "ใบลาหยุดงาน (พนักงานรายเดือน)"
  const ledgerTitle = (group, employmentType) => `${LEDGER_DOCS[group].title}${employmentLabel(employmentType) ? ` (พนักงาน${employmentLabel(employmentType)})` : ""}`;

  /* ---------- รายการของ HR: กรอง ---------- */
  const HR_STATUS_FILTERS = Object.freeze([{ value: "", label: "ทุกสถานะ" }, ...["pending_dept", "pending_hr", "pending_final", "approved", "rejected", "cancelled"].map((status) => ({ value: status, label: STATUS_LABELS[status] }))]);
  // กรองฝั่งหน้าเว็บ (แผนก/ค้นหา) ต่อจากที่ฐานข้อมูลกรองสถานะ/ปี · departments = รายชื่อแผนกจากแถว (ไม่ซ้ำ เรียงชื่อ)
  function departmentsOf(rows) {
    const map = new Map();
    for (const row of Array.isArray(rows) ? rows : []) if (row.department_name) map.set(row.department_name, row.department_code ?? "");
    return [...map.entries()].map(([name, code]) => ({ name, code })).sort((a, b) => (a.name === b.name ? 0 : a.name < b.name ? -1 : 1));
  }
  function filterRows(rows, { department = "", query = "" } = {}) {
    const needle = String(query ?? "").trim().toLowerCase();
    return (Array.isArray(rows) ? rows : []).filter((row) => (!department || row.department_name === department)
      && (!needle || [row.doc_no, row.employee_name, row.employee_no, row.leave_type_name].some((value) => String(value ?? "").toLowerCase().includes(needle))));
  }

  /* ---------- สิทธิ์ → แท็บ ---------- */
  // role = ผลของ app_hrlv_my_role · แท็บเป็น UX ล้วน ฐานข้อมูลตรวจสิทธิ์ซ้ำทุก RPC
  function visibleTabs(role) {
    const tabs = [{ key: "mine", label: "ใบลาของฉัน" }];
    if (role?.can_approve) tabs.push({ key: "approvals", label: "รออนุมัติ" });
    if (role?.is_hr) tabs.push({ key: "hr", label: "HR" }, { key: "settings", label: "ตั้งค่า" });
    return tabs;
  }
  const VIEWS = Object.freeze(["mine", "approvals", "hr", "settings", "new", "order", "print"]);
  const TAB_VIEWS = Object.freeze(["mine", "approvals", "hr", "settings"]);
  const HR_PARTS = Object.freeze([{ key: "all", label: "ทุกใบ" }, { key: "evidence", label: "รอหลักฐาน" }, { key: "ledger", label: "ทะเบียนรายปี / พิมพ์" }]);
  const SETTINGS_PARTS = Object.freeze([
    { key: "profiles", label: "ข้อมูลพนักงาน" },
    { key: "types", label: "ประเภทลา" },
    { key: "rules", label: "กฎสิทธิ์วันลา" },
    { key: "overrides", label: "ปรับสิทธิ์รายคน" },
    { key: "staff", label: "รายชื่อ HR" },
    { key: "form", label: "รหัสฟอร์ม / เลขเอกสาร" },
  ]);
  function readView(params) {
    const view = params?.get?.("view") ?? "";
    if (view === "") return "mine";
    return VIEWS.includes(view) ? view : null;
  }
  const readPart = (params, parts, fallback) => {
    const part = params?.get?.("part") ?? "";
    return parts.some((item) => item.key === part) ? part : fallback;
  };
  // หน้าแท็บที่ผู้ใช้ไม่มีสิทธิ์เห็น (พิมพ์ URL เอง) ให้กลับ "ใบลาของฉัน" · หน้าอื่นไม่ใช่แท็บ
  const viewAllowed = (view, role) => !TAB_VIEWS.includes(view) || visibleTabs(role).some((tab) => tab.key === view);

  /* ---------- ตั้งค่า (HR) ---------- */
  // ----- ข้อมูลพนักงาน: ประเภท (รายเดือน/รายวัน) + วันที่เริ่มงาน · ฐานข้อมูลรับวันที่ช่วง 1990-01-01 ถึง 2100-01-01 -----
  const PROFILE_DATE_MIN = "1990-01-01";
  const PROFILE_DATE_MAX = "2100-01-01";
  const MAX_PASTE_ROWS = 200; // วางจาก Excel ได้ครั้งละกี่แถว
  const isProfileDate = (value) => isRealDate(value) && value >= PROFILE_DATE_MIN && value <= PROFILE_DATE_MAX;

  // อายุงานเป็นเดือนเต็มแบบ age() ของฐานข้อมูล (ฐานข้อมูลนับ ณ วันแรกที่ลา · ที่นี่นับ ณ วันที่ส่งมา ใช้แสดงผลอย่างเดียว)
  // คืน null = ไม่มี/อ่านวันที่ไม่ได้ · -1 = ยังไม่ถึงวันเริ่มงาน · ตั้งแต่ 0 = จำนวนเดือนเต็ม
  function serviceMonthsBetween(startDate, today = todayBangkok()) {
    const start = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startDate ?? ""));
    const end = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(today ?? ""));
    if (!start || !end) return null;
    if (startDate > today) return -1;
    const [startYear, startMonth, startDay] = start.slice(1).map(Number);
    const [endYear, endMonth, endDay] = end.slice(1).map(Number);
    return (endYear - startYear) * 12 + (endMonth - startMonth) - (endDay < startDay ? 1 : 0);
  }
  const splitServiceMonths = (totalMonths) => {
    const total = Math.max(0, Math.trunc(Number(totalMonths) || 0));
    return { years: Math.floor(total / 12), months: total % 12 };
  };
  // "2 ปี 3 เดือน" / "8 เดือน" / "1 ปี" (0 เดือนไม่แสดงเป็นข้อความ จัดการที่ผู้เรียก)
  function formatServiceSpan(totalMonths) {
    const { years, months } = splitServiceMonths(totalMonths);
    return [years ? `${years} ปี` : "", months ? `${months} เดือน` : ""].filter(Boolean).join(" ");
  }
  // อายุงานสำหรับแสดงในตาราง · ไม่มีวันที่ = ""
  function serviceAgeText(startDate, today = todayBangkok()) {
    const months = serviceMonthsBetween(startDate, today);
    if (months === null) return "";
    if (months < 0) return "ยังไม่เริ่มงาน";
    return months === 0 ? "ยังไม่ครบ 1 เดือน" : formatServiceSpan(months);
  }

  // ตัวกรองรายชื่อ: ทั้งหมด / ยังไม่ตั้งค่า / รายเดือน / รายวัน (นับเฉพาะพนักงานที่ยังใช้งาน)
  const PROFILE_FILTERS = Object.freeze([
    { value: "all", label: "ทั้งหมด" },
    { value: "missing", label: "ยังไม่ตั้งค่า" },
    { value: "monthly", label: "รายเดือน" },
    { value: "daily", label: "รายวัน" },
  ]);
  const readProfileFilter = (value) => (PROFILE_FILTERS.some((item) => item.value === value) ? value : "all");
  const activeProfiles = (profiles) => (Array.isArray(profiles) ? profiles : []).filter((row) => row?.employee_id && row.is_active !== false);
  function profileCounts(profiles) {
    const active = activeProfiles(profiles);
    const configured = active.filter((row) => row.has_profile);
    return {
      total: active.length,
      configured: configured.length,
      missing: active.length - configured.length,
      monthly: configured.filter((row) => row.employment_type === "monthly").length,
      daily: configured.filter((row) => row.employment_type === "daily").length,
    };
  }
  function filterProfiles(profiles, { filter = "all", query = "" } = {}) {
    const needle = String(query ?? "").trim().toLowerCase();
    return activeProfiles(profiles).filter((row) => {
      if (filter === "missing" && row.has_profile) return false;
      if ((filter === "monthly" || filter === "daily") && !(row.has_profile && row.employment_type === filter)) return false;
      return !needle || [row.employee_no, row.full_name, row.department_name, row.department_code].some((value) => String(value ?? "").toLowerCase().includes(needle));
    });
  }

  // ตรวจช่องในแถวของตารางข้อมูลพนักงาน (แทนฟอร์มเดิม) · isEdit = แก้ข้อมูลเดิม (ต้องมีเหตุผล) · คืนรายการผิด [{ name, message }]
  function validateProfileRow(values, { isEdit = false } = {}) {
    const errors = [];
    if (!values?.employee_id) errors.push({ name: "employee_id", message: "กรุณาเลือกพนักงาน" });
    if (!EMPLOYMENT_TYPES.some((item) => item.value === values?.employment_type)) errors.push({ name: "employment_type", message: "กรุณาเลือกรายเดือนหรือรายวัน" });
    if (!String(values?.start_date ?? "").trim()) errors.push({ name: "start_date", message: "กรุณาเลือกวันที่เริ่มงาน" });
    else if (!isProfileDate(String(values.start_date).trim())) errors.push({ name: "start_date", message: "วันที่เริ่มงานไม่ถูกต้อง (ต้องอยู่ระหว่างปี 2533–2643 พ.ศ.)" });
    const reasonProblem = validateProfileReason(values?.reason, { required: isEdit });
    if (reasonProblem) errors.push({ name: "reason", message: reasonProblem });
    return errors;
  }
  // เหตุผลที่แก้ข้อมูลเดิม (ใช้ทั้งในแถวและตอนวางหลายคน) · คืนข้อความผิด หรือ "" ถ้าผ่าน
  function validateProfileReason(reason, { required = false } = {}) {
    const text = String(reason ?? "").trim();
    if (required && !text) return "การแก้ข้อมูลเดิมต้องระบุเหตุผล";
    return charCount(text) > MAX_REASON ? `เหตุผลต้องไม่เกิน ${MAX_REASON} ตัวอักษร` : "";
  }
  const profileParams = (values) => ({ p_employee_id: values.employee_id, p_employment_type: values.employment_type, p_start_date: String(values.start_date).trim(), p_reason: String(values.reason ?? "").trim() || null });

  /* ----- วางข้อมูลจาก Excel ครั้งละหลายคน ----- */
  // ประเภทในเซลล์: รับ รายเดือน/รายวัน/monthly/daily/ด/ว (ไม่สนตัวพิมพ์เล็ก-ใหญ่) · อ่านไม่ได้ = ""
  const PASTE_TYPE_WORDS = Object.freeze({ "รายเดือน": "monthly", monthly: "monthly", "ด": "monthly", "รายวัน": "daily", daily: "daily", "ว": "daily" });
  const parsePasteType = (text) => PASTE_TYPE_WORDS[String(text ?? "").trim().toLowerCase()] ?? "";
  // วันที่ในเซลล์: วว/ดด/ปปปป (คั่นด้วย / - .) หรือ ปปปป-ดด-วว (ตามด้วยเวลาได้) · ปี > 2400 = พ.ศ. · ผิด/นอกช่วงที่ฐานข้อมูลรับ = ""
  function parsePasteDate(text) {
    const raw = String(text ?? "").trim();
    let year; let month; let day;
    let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(raw);
    if (match) [year, month, day] = match.slice(1).map(Number);
    else {
      match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(raw);
      if (!match) return "";
      [day, month, year] = match.slice(1).map(Number);
    }
    if (year > 2400) year -= 543;
    const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return isProfileDate(iso) ? iso : "";
  }
  const splitPasteLine = (line) => (line.includes("\t") ? line.split("\t") : line.split(",")).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").trim());
  const PASTE_STATUS = Object.freeze({
    new: { label: "ตั้งค่าใหม่", badge: "approved" },
    change: { label: "เปลี่ยนจากค่าเดิม", badge: "pending_approval" },
    same: { label: "เท่าเดิม (ข้าม)", badge: "cancelled" },
    error: { label: "ผิดพลาด", badge: "rejected" },
  });
  // ตรวจข้อความที่วาง เทียบกับรายชื่อ (ผลของ app_hrlv_list_profiles) · ยังไม่บันทึกอะไร
  // คืน { error, rows, counts, savable, needsReason, skippedHeader } · rows[].status = new | change | same | error
  function parseProfilePaste(text, profiles) {
    const byNo = new Map(activeProfiles(profiles).map((row) => [String(row.employee_no ?? "").trim().toLowerCase(), row]));
    const lines = String(text ?? "").split(/\r?\n/).map((line, index) => ({ line: index + 1, text: line })).filter((item) => item.text.trim() !== "");
    const empty = { rows: [], counts: { new: 0, change: 0, same: 0, error: 0 }, savable: [], needsReason: false, skippedHeader: false };
    if (!lines.length) return { ...empty, error: "ยังไม่ได้วางข้อมูล กรุณาคัดลอกจาก Excel แล้ววางในช่อง" };
    // แถวแรกที่ไม่ใช่รหัสในระบบและไม่มีประเภท/วันที่ที่อ่านได้ = หัวตาราง ข้ามให้
    const firstCells = splitPasteLine(lines[0].text);
    const skippedHeader = !byNo.has(String(firstCells[0] ?? "").toLowerCase()) && !parsePasteType(firstCells[1]) && !parsePasteDate(firstCells[2]);
    const dataLines = skippedHeader ? lines.slice(1) : lines;
    if (!dataLines.length) return { ...empty, skippedHeader, error: "ไม่พบข้อมูลพนักงานในที่วาง (มีแต่แถวหัวตาราง)" };
    if (dataLines.length > MAX_PASTE_ROWS) return { ...empty, skippedHeader, error: `วางได้ครั้งละไม่เกิน ${MAX_PASTE_ROWS} แถว (ที่วางมา ${dataLines.length} แถว) กรุณาแบ่งวางเป็นหลายครั้ง` };
    const seen = new Map();
    for (const item of dataLines) {
      const key = String(splitPasteLine(item.text)[0] ?? "").toLowerCase();
      if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    const rows = dataLines.map((item) => {
      const [employeeNo = "", typeCell = "", dateCell = ""] = splitPasteLine(item.text);
      const person = byNo.get(employeeNo.toLowerCase());
      const employmentType = parsePasteType(typeCell);
      const startDate = parsePasteDate(dateCell);
      const row = { line: item.line, employeeNo, employeeId: person?.employee_id ?? "", name: person?.full_name ?? "", department: person?.department_name ?? "", employmentType, startDate, status: "error", message: "", previous: null };
      if (!employeeNo) row.message = "ไม่มีรหัสพนักงาน";
      else if (!person) row.message = "ไม่พบรหัสพนักงานนี้ในระบบ";
      else if (seen.get(employeeNo.toLowerCase()) > 1) row.message = "รหัสนี้ซ้ำกันในข้อมูลที่วาง (ไม่รู้ว่าจะใช้แถวไหน)";
      else if (!employmentType) row.message = "ประเภทไม่ถูกต้อง (ใช้ รายเดือน หรือ รายวัน)";
      else if (!startDate) row.message = "วันที่เริ่มงานไม่ถูกต้อง (ใช้ วว/ดด/ปปปป)";
      else if (!person.has_profile) row.status = "new";
      else {
        row.previous = { employmentType: person.employment_type, startDate: person.start_date };
        row.status = person.employment_type === employmentType && person.start_date === startDate ? "same" : "change";
      }
      return row;
    });
    const counts = { new: 0, change: 0, same: 0, error: 0 };
    for (const row of rows) counts[row.status] += 1;
    return { error: "", rows, counts, savable: rows.filter((row) => row.status === "new" || row.status === "change"), needsReason: counts.change > 0, skippedHeader };
  }
  // บันทึกทีละคนตามลำดับ (ไม่ขนาน) · คนที่ล้มไม่หยุดทั้งชุด · save(params) เรียก RPC · describe(error) แปลงเป็นข้อความไทย
  async function runProfileBatch(rows, save, { reason = "", describe = (error) => String(error?.message ?? error ?? ""), onProgress } = {}) {
    const todo = (Array.isArray(rows) ? rows : []).filter((row) => row.status === "new" || row.status === "change");
    const results = [];
    for (const [index, row] of todo.entries()) {
      onProgress?.({ done: index, total: todo.length, row });
      try {
        await save(profileParams({ employee_id: row.employeeId, employment_type: row.employmentType, start_date: row.startDate, reason: row.status === "change" ? reason : "" }));
        results.push({ row, ok: true, message: "" });
      } catch (error) {
        results.push({ row, ok: false, message: describe(error) });
      }
    }
    onProgress?.({ done: todo.length, total: todo.length, row: null });
    return results;
  }
  function batchSummary(results) {
    const ok = results.filter((item) => item.ok).length;
    const failed = results.length - ok;
    return { ok, failed, complete: failed === 0, message: failed ? `บันทึกสำเร็จ ${ok} คน · ไม่สำเร็จ ${failed} คน` : `บันทึกสำเร็จครบ ${ok} คน` };
  }
  const intOrNull = (value) => (String(value ?? "").trim() === "" ? null : Number(value));
  function typeRules() {
    return [
      { name: "name_th", required: true, message: "กรุณากรอกชื่อประเภทลา", check: (value) => charCount(value) <= MAX_TYPE_NAME, checkMessage: `ชื่อต้องไม่เกิน ${MAX_TYPE_NAME} ตัวอักษร` },
      { name: "pay_group", required: true, message: "กรุณาเลือกกลุ่ม ลา+ หรือ ลา−" },
      { name: "sort_order", required: true, message: "กรุณากรอกลำดับแสดง", check: (value) => /^-?\d{1,5}$/.test(String(value).trim()), checkMessage: "ลำดับแสดงต้องเป็นจำนวนเต็ม" },
      { name: "attach_hint_days", message: "", check: (value) => String(value ?? "").trim() === "" || /^[1-9]\d{0,2}$/.test(String(value).trim()), checkMessage: "จำนวนวันที่เตือนแนบเอกสารต้องเป็นจำนวนเต็มตั้งแต่ 1 (เว้นว่าง = ไม่เตือน)" },
      { name: "max_backdate_days", message: "", check: (value) => String(value ?? "").trim() === "" || /^\d{1,4}$/.test(String(value).trim()), checkMessage: "ยื่นย้อนหลังได้กี่วันต้องเป็นจำนวนเต็มตั้งแต่ 0 (เว้นว่าง = ไม่จำกัด)" },
    ];
  }
  const typeParams = (values) => ({
    p_id: values.id ? Number(values.id) : null,
    p_name_th: String(values.name_th ?? "").trim(),
    p_pay_group: values.pay_group,
    p_is_active: Boolean(values.is_active),
    p_sort_order: Number(String(values.sort_order).trim()),
    p_attach_hint_days: intOrNull(values.attach_hint_days),
    p_max_backdate_days: intOrNull(values.max_backdate_days),
  });
  // อายุงานขั้นต่ำกรอกเป็น "ครบ __ ปี __ เดือน" (เว้นว่าง = 0) แล้วแปลงเป็นเดือนส่งฐานข้อมูล (ฐานข้อมูลรับ 0–1200 เดือน)
  const isBlank = (value) => String(value ?? "").trim() === "";
  const serviceMonthsFromParts = (years, months) => (isBlank(years) ? 0 : Number(String(years).trim())) * 12 + (isBlank(months) ? 0 : Number(String(months).trim()));
  function quotaRuleRules() {
    return [
      { name: "leave_type_id", required: true, message: "กรุณาเลือกประเภทลา (ลา+)" },
      { name: "service_years", message: "", check: (value) => isBlank(value) || /^\d{1,2}$/.test(String(value).trim()), checkMessage: "จำนวนปีต้องเป็นเลขจำนวนเต็ม 0–99 (เว้นว่าง = 0)" },
      { name: "service_months", message: "", check: (value) => isBlank(value) || (/^\d{1,2}$/.test(String(value).trim()) && Number(value) <= 11), checkMessage: "จำนวนเดือนต้องเป็นเลขจำนวนเต็ม 0–11 (ถ้าถึง 12 เดือนให้ใส่เป็น 1 ปี)" },
      { name: "days_per_year", required: true, message: "กรุณากรอกจำนวนวันต่อปี", check: (value) => /^\d{1,3}(\.\d{1,2})?$/.test(String(value).trim()) && Number(value) <= 366, checkMessage: "จำนวนวันต่อปีต้องไม่เกิน 366 (ทศนิยมได้ไม่เกิน 2 ตำแหน่ง)" },
    ];
  }
  const quotaRuleParams = (values) => ({
    p_id: values.id ? Number(values.id) : null,
    p_leave_type_id: Number(values.leave_type_id),
    p_employment_type: values.employment_type || null,
    p_min_service_months: serviceMonthsFromParts(values.service_years, values.service_months),
    p_days_per_year: Number(String(values.days_per_year).trim()),
  });
  // ประโยคสรุปกฎ เช่น "พนักงานรายเดือน ทำงานครบ 3 ปี → พักผ่อนประจำปี 8 วัน/ปี" · ประเภทพนักงานว่าง = ทุกคน
  function quotaRuleSummary({ leave_type_name: leaveTypeName, employment_type: employmentType, min_service_months: minMonths, days_per_year: days }) {
    const who = employmentType ? `พนักงาน${employmentLabel(employmentType)}` : "ทุกคน (รายเดือนและรายวัน)";
    const months = Number(minMonths);
    const service = months > 0 ? `ทำงานครบ ${formatServiceSpan(months)}` : "ไม่จำกัดอายุงาน";
    return `${who} ${service} → ${leaveTypeName ?? "ประเภทลานี้"} ${Number(days)} วัน/ปี`;
  }
  // เตือนตอนเพิ่มกฎให้ประเภทลาที่ "ยังไม่มีกฎเลย": ตอนนี้ไม่จำกัดสิทธิ์ แต่พอมีกฎแล้ว พนักงานที่ไม่ตรงกฎ (ประเภทพนักงานอื่น / อายุงานยังไม่ถึง) จะได้ 0 วัน
  function quotaRuleWarning(rules, leaveTypeId, editingId = null) {
    if (!leaveTypeId) return "";
    const existing = (Array.isArray(rules) ? rules : []).filter((rule) => Number(rule.leave_type_id) === Number(leaveTypeId) && (editingId === null || Number(rule.id) !== Number(editingId)));
    if (existing.length) return "";
    return "ประเภทลานี้ยังไม่มีกฎสิทธิ์ ตอนนี้ไม่จำกัดวัน · เมื่อเพิ่มกฎแล้ว พนักงานที่ไม่ตรงกฎ (ประเภทพนักงานอื่น หรืออายุงานยังไม่ถึงเกณฑ์) จะได้สิทธิ์ 0 วัน — ควรเพิ่มกฎให้ครบทั้งรายวันและรายเดือนที่ควรได้สิทธิ์";
  }
  // อายุงานขั้นต่ำในตาราง: "ครบ 1 ปี" / "ครบ 1 ปี 6 เดือน" / "ไม่จำกัดอายุงาน" (0 เดือน = ใช้ได้ตั้งแต่วันแรก)
  const serviceText = (months) => {
    const total = Number(months);
    return !Number.isFinite(total) || total <= 0 ? "ไม่จำกัดอายุงาน" : `ครบ ${formatServiceSpan(total)}`;
  };
  const EMPTY_OVERRIDE_FORM = Object.freeze({ employee_id: "", year: "", leave_type_id: "", days: "", reason: "" });
  function overrideRules() {
    return [
      { name: "employee_id", required: true, message: "กรุณาเลือกพนักงาน" },
      { name: "year", required: true, message: "กรุณาเลือกปี" },
      { name: "leave_type_id", required: true, message: "กรุณาเลือกประเภทลา (ลา+)" },
      { name: "days", required: true, message: "กรุณากรอกจำนวนวันสิทธิ์ใหม่", check: (value) => /^\d{1,3}(\.\d{1,2})?$/.test(String(value).trim()) && Number(value) <= 366, checkMessage: "จำนวนวันต้องไม่เกิน 366 (ทศนิยมได้ไม่เกิน 2 ตำแหน่ง)" },
      { name: "reason", required: true, message: "กรุณาระบุเหตุผลที่ปรับสิทธิ์", check: (value) => charCount(value) <= MAX_REASON, checkMessage: `เหตุผลต้องไม่เกิน ${MAX_REASON} ตัวอักษร` },
    ];
  }
  const overrideParams = (values) => ({ p_employee_id: values.employee_id, p_year: Number(values.year), p_leave_type_id: Number(values.leave_type_id), p_days: Number(String(values.days).trim()), p_reason: String(values.reason ?? "").trim() });
  function formSettingsRules() {
    return [
      { name: "form_code", required: true, message: "กรุณากรอกรหัสฟอร์ม", check: (value) => charCount(value) <= MAX_FORM_TEXT, checkMessage: `รหัสฟอร์มต้องไม่เกิน ${MAX_FORM_TEXT} ตัวอักษร` },
      { name: "form_rev", required: true, message: "กรุณากรอกฉบับแก้ไข (Rev.)", check: (value) => charCount(value) <= MAX_FORM_TEXT, checkMessage: `Rev. ต้องไม่เกิน ${MAX_FORM_TEXT} ตัวอักษร` },
    ];
  }
  const formSettingsParams = (values) => ({ p_form_code: String(values.form_code ?? "").trim(), p_form_rev: String(values.form_rev ?? "").trim() });
  // รายชื่อ HR: เพิ่ม/ถอดด้วยรหัสพนักงาน · แก้ของตัวเองไม่ได้ (ฐานข้อมูลตรวจซ้ำ)
  function validateStaffNo(employeeNo, myEmployeeNo) {
    const text = String(employeeNo ?? "").trim();
    if (!text) return "กรุณาเลือกหรือกรอกรหัสพนักงาน";
    if (myEmployeeNo && text.toUpperCase() === String(myEmployeeNo).trim().toUpperCase()) return "แก้สิทธิ์ HR ของตัวเองไม่ได้ ให้ HR คนอื่นตั้งให้";
    return null;
  }
  // เลขที่เอกสารตัวอย่างก่อนกดบันทึก (รูปแบบเดียวกับฐานข้อมูล LV-YY/NNN) · ฐานข้อมูลออกเลขจริงเองเสมอ
  function formatDocNo(isTest, year, seq) {
    const seqText = seq < 1000 ? String(seq).padStart(3, "0") : String(seq);
    return `${isTest ? "TEST-" : ""}LV-${String(Number(year) % 100).padStart(2, "0")}/${seqText}`;
  }
  const validateNextSeq = (value, nextSeq) => base.validateNextSeq(value, nextSeq);
  // ตัวเลือกพนักงานสำหรับกล่องค้นหา (searchable-select ทำงานกับ <select>): "รหัส ชื่อ · แผนก" จาก app_hrlv_list_profiles
  // onlyWithProfile = เฉพาะที่มีข้อมูลพนักงานแล้ว (บันทึกใบแทน/ดูทะเบียน) · ตัดคนที่ปิดใช้งาน
  function employeeOptions(profiles, { onlyWithProfile = false } = {}) {
    return (Array.isArray(profiles) ? profiles : [])
      .filter((person) => person?.employee_id && person.is_active !== false && (!onlyWithProfile || person.has_profile))
      .map((person) => ({ value: person.employee_id, label: `${person.employee_no ?? ""} ${person.full_name ?? ""}${person.department_name ? ` · ${person.department_name}` : ""}`.trim(), hasProfile: Boolean(person.has_profile) }))
      .sort((a, b) => (a.label === b.label ? 0 : a.label < b.label ? -1 : 1));
  }

  /* ---------- error จาก RPC ---------- */
  const MISSING_MESSAGE = "ฐานข้อมูลยังไม่ได้อัปเดตสำหรับใบลาออนไลน์ กรุณาแจ้งผู้ดูแลระบบ";
  function describeError(error, options) {
    const info = base.describeError(error, options);
    return info.kind === "missing" ? { ...info, message: MISSING_MESSAGE } : info;
  }
  // การอัปโหลดไฟล์ขึ้น Storage ถูกปฏิเสธ (403): ข้อความของใบลา (ไม่ใช่ "30 นาที/มีผู้อนุมัติ" ของใบสั่งงาน IT)
  function describeUploadError(error) {
    const status = String(error?.statusCode ?? error?.status ?? "");
    if (status === "403" || /row-level security|not authorized|unauthorized/i.test(String(error?.message ?? ""))) {
      return { kind: "rejected", message: "อัปโหลดไฟล์ไม่ได้ อาจหมดเวลาแนบไฟล์ (หลังอนุมัติครบแนบได้ถึง 30 วันหลังวันสุดท้ายที่ลา) หรือใบนี้ไม่อนุมัติ/ยกเลิกแล้ว" };
    }
    const info = base.describeUploadError(error);
    return info.kind === "missing" ? { ...info, message: MISSING_MESSAGE } : info;
  }

  const api = {
    SANDBOX_ONLY, MODULE_VERSION, VERSION_DATE, MODULE_CODE, TYPE_NAME, PALETTE, MAX_REASON, MINUTES_PER_DAY, ROWS_PER_SHEET, COMPANY_NAME, ATTACH_WINDOW_NOTE,
    PAY_GROUPS, UNITS, HALVES, EMPLOYMENT_TYPES, STATUS_LABELS, CLOSED_STATUSES, ACTION_BUTTONS, ACTION_ORDER, EVENT_LABELS, APPROVAL_STATE_LABELS, LEDGER_DOCS, LEDGER_NOTES,
    EMPTY_LEAVE_FORM, EMPTY_RECLASSIFY_FORM, EMPTY_OVERRIDE_FORM, HR_STATUS_FILTERS, HR_PARTS, SETTINGS_PARTS, NO_PROFILE_MESSAGE, EMPTY_ATTACH_FILES_MESSAGE, EVIDENCE_DEFAULT_DAYS, EVIDENCE_MAX_DAYS, HOME_STAGES,
    payGroupLabel, payGroupShort, unitLabel, halfLabel, employmentLabel, finalApproverLabel, stepLabel, statusLabel, statusBadgeClass, isTestDoc, evidenceLabel, evidenceBadgeClass, evidenceText,
    splitMinutes, formatDuration, timeText, leavePeriodText, yearLabel, yearOptions, readYear,
    balanceRows, groupLeaveTypes, isQuotaRefusal, firstMinusType, backdateNote, attachHintText,
    leaveRules, validateSpan, previewReady, previewParams, createParams, createForParams, describePreview,
    actionButtons, isCancelByOther, cancelReasonSpec, validateReason, reclassifyRules, reclassifyParams, reclassifyOptions, defaultEvidenceDue, evidenceDateRange, evidenceRules, evidenceParams,
    stagesFor, stepperFor, approvalSummary, eventLabelFor, eventDetailText,
    fileBucket, galleryFile, purgeSummary,
    openLeaveCount, cardSummary, leaveUrl, rowTitle, rowMeta, homeWork,
    ledgerColumns, entitlementText, ledgerSignatures, ledgerSheets, ledgerHead, ledgerTitle,
    departmentsOf, filterRows, visibleTabs, readView, readPart, viewAllowed, isUuid,
    profileParams, validateProfileRow, validateProfileReason, typeRules, typeParams, quotaRuleRules, quotaRuleParams, quotaRuleWarning, quotaRuleSummary, serviceMonthsFromParts, serviceText, overrideRules, overrideParams, formSettingsRules, formSettingsParams, validateStaffNo, formatDocNo, validateNextSeq, employeeOptions,
    PROFILE_FILTERS, MAX_PASTE_ROWS, PASTE_STATUS, readProfileFilter, profileCounts, filterProfiles, isProfileDate,
    serviceMonthsBetween, splitServiceMonths, formatServiceSpan, serviceAgeText,
    parsePasteType, parsePasteDate, parseProfilePaste, runProfileBatch, batchSummary,
    describeError, describeUploadError,
    // ผ่านจาก helper กลางของใบสั่งงาน IT (ไม่คัดลอก): ใช้จากหน้าเว็บของโมดูลนี้ผ่านตัวแปรเดียวกันนี้
    formatDate, formatDateTime, formatDateOf, todayBangkok, isRealDate, charCount, clip, formatFileSize,
    validateFiles: base.validateFiles, fileMime: base.fileMime, FILE_ACCEPT: base.FILE_ACCEPT, FILE_HINT: base.FILE_HINT, FILES_PREPARING_MESSAGE: base.FILES_PREPARING_MESSAGE, MAX_FILES: base.MAX_FILES,
    makeUploadEntries: base.makeUploadEntries, runUploads: base.runUploads,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_HRLV_MODEL = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
