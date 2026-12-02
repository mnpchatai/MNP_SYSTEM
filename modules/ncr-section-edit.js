// แก้ไขข้อมูลส่วนที่ 1–4 ของ NCR ที่กรอกไปแล้ว (หน้ารายละเอียด modules/module-ncr.js) — ตัวช่วยที่ไม่แตะ DOM/ฐานข้อมูล
//   - canEditSection: ใครเห็นปุ่ม "แก้ไข" ของส่วนไหน (สะท้อนกติกาของ RPC app_ncr_edit_report / app_ncr_edit_disposition /
//     app_ncr_edit_response / app_ncr_edit_followup ใน supabase/migrations/20270123010000_ncr_section_edits.sql
//     ใช้ซ่อน/แสดงปุ่มเท่านั้น ฐานข้อมูลตรวจสิทธิ์ สถานะ และเวอร์ชันซ้ำเสมอ)
//   - ประวัติการแก้ไขรายช่อง (ncr_edit_history): จัดกลุ่มตามครั้งที่แก้ ผูกกับแถว edit_sectionN ในประวัติเอกสารที่มีเหตุผลอยู่แล้ว
//     (แสดงเหตุผลครั้งเดียว) และสร้าง HTML "ช่อง เดิม → ใหม่" แบบย่อ ค่าที่ยาวตัดไว้และมีค่าเต็มใน title
// ไฟล์นี้โหลดก่อน modules/module-ncr.js (ดู index.html)
(function registerNcrSectionEdit(root) {
  const LOCKED_STATUSES = ["closed", "cancelled"];
  const MANAGER_ROLES = ["department_manager", "assistant_department_manager"];
  const RESPONDER_ROLES = ["staff", ...MANAGER_ROLES];
  // ส่วนที่ 3 แก้ได้เมื่อมีคำตอบที่ยังใช้อยู่ (ไม่นับรอแผนกตอบ ซึ่งใช้ฟอร์มตอบ) · ส่วนที่ 4 ไม่นับรอ QA ติดตาม ซึ่งใช้ฟอร์มติดตาม
  const RESPONSE_EDIT_STATUSES = ["awaiting_followup", "awaiting_signoff", "awaiting_info"];
  const MAX_VALUE_LENGTH = 60;

  // ช่องของแต่ละส่วนตามลำดับที่แสดง (field ตรงกับ ncr_edit_history.field)
  const SECTION_FIELDS = Object.freeze({
    1: [
      ["product_code", "รหัสสินค้า"], ["product_name", "ชื่อสินค้า/วัตถุดิบ"],
      ["customer_name", "ลูกค้า/พ่อค้า"], ["customer_code", "รหัสลูกค้า"], ["po_no", "ใบสั่งซื้อ/ใบส่งของ"], ["lot_no", "ล็อต"],
      ["qty_total", "จำนวนทั้งหมด"], ["qty_sampled", "จำนวนสุ่ม"], ["qty_defect", "จำนวนที่พบปัญหา"], ["qty_returned", "จำนวนที่ส่งคืน"],
      ["unit", "หน่วย"], ["source", "แหล่งที่พบ"], ["defect_type", "ประเภทข้อบกพร่อง"], ["description", "รายละเอียด"],
    ],
    2: [["dispositions", "ความเห็น"], ["disposition_note", "หมายเหตุ"], ["departments", "แผนกที่รับผิดชอบ"]],
    3: [
      ["causes", "เกิดจาก"], ["root_cause", "สาเหตุของปัญหา"], ["correction", "แนวทางแก้ไข"], ["correction_due", "กำหนดแก้ไข"],
      ["prevention", "แนวทางป้องกัน"], ["prevention_due", "กำหนดป้องกัน"],
    ],
    4: [["followup_note", "บันทึกการติดตาม"]],
  });
  const FIELD_ORDER = new Map(Object.entries(SECTION_FIELDS).flatMap(([section, fields]) => fields.map(([field], index) => [`${section}:${field}`, index])));
  const FIELD_LABELS = new Map(Object.entries(SECTION_FIELDS).flatMap(([section, fields]) => fields.map(([field, label]) => [`${section}:${field}`, label])));
  const DATE_FIELDS = ["correction_due", "prevention_due"];
  const QTY_FIELDS = ["qty_total", "qty_sampled", "qty_defect", "qty_returned"];

  const roleOf = (employee) => employee?.role?.code ?? "";
  const isQa = (employee) => employee?.department?.code === "QA";
  // ผู้ตอบ NCR ได้ (ตรงกับ private.ncr_can_respond): พนักงาน/ผจก./ผช.ผจก. ของแผนกที่รับผิดชอบ ถ้าระบุผู้ตอบไว้ ตอบได้เฉพาะคนนั้น
  const canRespond = (ncr, employee) => RESPONDER_ROLES.includes(roleOf(employee))
    && (ncr?.ncr_responsibilities ?? []).some((item) => item.department_id === employee.department_id && (!item.responder_id || item.responder_id === employee.id));

  function canEditSection(section, ncr, employee) {
    if (!ncr || !employee || LOCKED_STATUSES.includes(ncr.status)) return false;
    // ระหว่างรอข้อมูลเพิ่มเติม (ผู้ลงนามขอข้อมูลไว้) แก้ได้เฉพาะส่วนที่ 3 ซึ่งเป็นส่วนที่แผนกตอบ
    if (ncr.status === "awaiting_info" && section !== 3) return false;
    if (section === 1) return ncr.reporter_id === employee.id || (isQa(employee) && MANAGER_ROLES.includes(roleOf(employee)));
    if (section === 2) return roleOf(employee) === "factory_manager" && ncr.status !== "awaiting_disposition" && Boolean(ncr.disposed_at);
    if (section === 3) return Boolean(ncr.responded_at) && RESPONSE_EDIT_STATUSES.includes(ncr.status) && canRespond(ncr, employee);
    if (section === 4) return isQa(employee) && Boolean(ncr.followed_up_at) && ncr.status !== "awaiting_followup";
    return false;
  }
  const editableSections = (ncr, employee) => [1, 2, 3, 4].filter((section) => canEditSection(section, ncr, employee));

  // แก้แล้วลายเซ็นถูกล้างและเริ่มลงนามใหม่หรือไม่ (ตรงกับ private.ncr_edit_after): มีลายเซ็นอยู่ (สถานะไม่เปลี่ยน คำขอข้อมูลที่ค้างยังเปิดอยู่)
  const resetsSignoff = (ncr) => Boolean(ncr?.signoff_qa_at || ncr?.signoff_factory_at || ncr?.signoff_gm_at);
  // บันทึกการติดตามของส่วนที่ 4 บังคับหรือไม่ (ตรงกับ app_ncr_edit_followup): ใบรอแผนกตอบเพราะ QA ส่งกลับต้องมีบันทึกเหตุผล
  // แต่ใบที่รอแผนกตอบเพราะ ผจก.โรงงานเปลี่ยนแผนก (action edit_reopen_response) ไม่บังคับ — ดูแถวล่าสุดของสองการกระทำนี้ใน ncr_status_history
  // (statusHistory เรียงตาม id จากน้อยไปมาก) · ไม่พบแถวทั้งสองแบบ = บังคับ (เหมือนฐานข้อมูล)
  function followupNoteRequired(ncr, statusHistory) {
    if (ncr?.status !== "awaiting_response") return false;
    const latest = [...(statusHistory ?? [])].reverse().find((row) => row.action === "followup_return" || row.action === "edit_reopen_response");
    return latest?.action !== "edit_reopen_response";
  }
  // เปลี่ยนชุดแผนกที่รับผิดชอบหรือไม่ (เทียบเป็นชุด ไม่สนลำดับ)
  function departmentsChanged(ncr, selectedIds) {
    const current = new Set((ncr?.ncr_responsibilities ?? []).map((item) => item.department_id));
    const next = new Set(selectedIds);
    return current.size !== next.size || [...next].some((id) => !current.has(id));
  }
  // เปลี่ยนแผนกหลังแผนกตอบแล้ว = ล้างคำตอบและส่งกลับให้ตอบใหม่ (ตรงกับ app_ncr_edit_disposition)
  const reopensResponse = (ncr, selectedIds) => Boolean(ncr?.responded_at) && departmentsChanged(ncr, selectedIds);
  // ข้อความเตือนก่อนบันทึก (ว่าง = ไม่ต้องยืนยัน)
  function confirmMessage(section, ncr, { departmentIds = null } = {}) {
    const reopen = section === 2 && departmentIds !== null && reopensResponse(ncr, departmentIds);
    const notes = [];
    if (reopen) notes.push("เปลี่ยนแผนกที่รับผิดชอบหลังแผนกตอบแล้ว คำตอบของแผนก (ส่วนที่ 3) จะถูกล้าง และส่งกลับให้แผนกตอบใหม่ภายใน 5 วัน");
    if (resetsSignoff(ncr)) notes.push("ลายเซ็นที่ลงนามไว้ทั้งหมดจะถูกล้าง และเริ่มลงนามใหม่ตั้งแต่ผู้จัดการแผนก QA");
    return notes.join(" · ");
  }

  const isBlank = (value) => value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
  // ค่าที่แสดงให้คนอ่าน (ยังไม่ escape) ctx = { labels: { source, dispositions, causes }, formatDate, formatQty }
  function formatValue(field, value, ctx = {}) {
    if (isBlank(value)) return "—";
    const labels = ctx.labels ?? {};
    if (field === "source") return labels.source?.[value] ?? String(value);
    // ประเภทข้อบกพร่องเก็บเป็น { code, name } (เทียบด้วยรหัส แสดงชื่อ)
    if (field === "defect_type") return typeof value === "object" ? String(value.name ?? value.code ?? "—") : String(value);
    if (field === "dispositions") return [].concat(value).map((item) => labels.dispositions?.[item] ?? item).join(", ");
    if (field === "causes") return [].concat(value).map((item) => labels.causes?.[item] ?? item).join(", ");
    if (field === "departments") return [].concat(value).join(" + ");
    if (DATE_FIELDS.includes(field)) return ctx.formatDate ? String(ctx.formatDate(value)) : String(value);
    if (QTY_FIELDS.includes(field)) return ctx.formatQty ? String(ctx.formatQty(Number(value))) : String(value);
    return typeof value === "object" ? JSON.stringify(value) : String(value);
  }
  const shorten = (text) => (text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text);

  // แถวประวัติ -> กลุ่มตามครั้งที่แก้ (ผู้แก้ + เวลาเดียวกัน ซึ่งเป็นธุรกรรมเดียว) เรียงช่องตามที่แสดงในฟอร์ม
  function groupEdits(rows) {
    const groups = new Map();
    for (const row of rows ?? []) {
      const key = `${row.edited_by}|${row.edited_at}`;
      if (!groups.has(key)) groups.set(key, { key, edited_by: row.edited_by, edited_at: row.edited_at, reason: row.reason, rows: [] });
      groups.get(key).rows.push(row);
    }
    for (const group of groups.values()) {
      group.rows.sort((a, b) => a.section - b.section
        || (FIELD_ORDER.get(`${a.section}:${a.field}`) ?? 99) - (FIELD_ORDER.get(`${b.section}:${b.field}`) ?? 99) || a.id - b.id);
    }
    return [...groups.values()];
  }

  // ประวัติเอกสารเรียงตามเวลา: แต่ละครั้งที่แก้ผูกกับแถว edit_sectionN ของครั้งนั้น (ผู้ทำและเวลาตรงกัน — เขียนในธุรกรรมเดียวกัน)
  // กลุ่มที่หาแถวคู่ไม่เจอแทรกเป็นรายการของตัวเอง ไม่ทิ้งประวัติ
  function timeline(statusRows, editRows) {
    const groups = groupEdits(editRows);
    const unmatched = new Map(groups.map((group) => [group.key, group]));
    const entries = (statusRows ?? []).map((item) => {
      const key = `${item.changed_by}|${item.changed_at}`;
      const group = String(item.action ?? "").startsWith("edit_section") ? unmatched.get(key) : undefined;
      if (group) unmatched.delete(key);
      return { item, group: group ?? null };
    });
    for (const group of unmatched.values()) {
      const at = entries.findIndex((entry) => entry.item && entry.item.changed_at > group.edited_at);
      entries.splice(at === -1 ? entries.length : at, 0, { item: null, group });
    }
    return entries;
  }

  // ช่อง เดิม → ใหม่ แบบย่อ (ไม่แสดงเหตุผลซ้ำ เหตุผลอยู่ในหมายเหตุของแถวประวัติแล้ว) ทุกค่า escape ก่อนใส่ HTML
  function diffHtml(group, ctx = {}) {
    const escape = ctx.escapeHtml ?? ((value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;"));
    if (!group?.rows?.length) return "";
    const items = group.rows.map((row) => {
      const label = FIELD_LABELS.get(`${row.section}:${row.field}`) ?? row.field;
      const before = formatValue(row.field, row.old_value, ctx);
      const after = formatValue(row.field, row.new_value, ctx);
      return `<li><span class="ncr-edit-field">${escape(label)}</span> <span class="ncr-edit-old" title="${escape(before)}">${escape(shorten(before))}</span> <span class="ncr-edit-arrow" role="img" aria-label="เปลี่ยนเป็น">→</span> <span class="ncr-edit-new" title="${escape(after)}">${escape(shorten(after))}</span></li>`;
    });
    return `<ul class="ncr-edit-diff">${items.join("")}</ul>`;
  }

  root.MNP_NCR_SECTION_EDIT = Object.freeze({
    SECTION_FIELDS, canEditSection, editableSections, canRespond, resetsSignoff, followupNoteRequired, departmentsChanged, reopensResponse, confirmMessage,
    formatValue, groupEdits, timeline, diffHtml, MAX_VALUE_LENGTH,
  });
})(typeof window === "undefined" ? globalThis : window);
