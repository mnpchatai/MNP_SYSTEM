// ใบลาออนไลน์ (HR) — HTML ของหน้าต่าง ๆ เป็นสตริงล้วน ไม่มี DOM/Supabase (เทสต์ที่ scripts/tests/hrlv-pages.test.mjs)
// การเชื่อมต่อ (เรียก RPC ผูกปุ่ม กล่องยืนยัน) อยู่ที่ modules/module-hrlv.js · ข้อมูลล้วน/กติกาอยู่ที่ modules/hrlv-model.js · ใบพิมพ์อยู่ที่ modules/hrlv-print.js
//
// ใช้หน้าตา/ตัวช่วยกลางของใบสั่งงาน IT (modules/itwo-pages.js: ตาราง ช่องไฟล์ ช่องบังคับ แผงอัปโหลด) ไม่คัดลอกซ้ำ · หัวโมดูล .request-module-header · แท็บ .view-tabs ·
// ไทม์ไลน์ .timeline · .definition-grid · กล่องไฟล์ attachmentGalleryHtml ของ app.js (อ้างตอนวาดหน้าเท่านั้น)
(function (root) {
  "use strict";

  const model = root.MNP_HRLV_MODEL;
  const shared = root.MNP_ITWO_PAGES; // ตัวช่วยหน้าตากลางของใบสั่งงาน IT · ในเทสต์ Node ตั้ง globalThis.MNP_HRLV_MODEL / MNP_ITWO_PAGES ก่อนโหลดไฟล์นี้
  if (!model || !shared) return;

  const { table, emptyBlock, noLink, subText, subjectCell, fileField, REQUIRED } = shared;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const iconOf = (name) => root.MNP_UI_ICONS?.icon(name) ?? "";
  const PALETTE = model.PALETTE;
  const orderHref = (id) => model.leaveUrl("order", { id });

  /* ---------- ป้าย ---------- */
  const testTag = (isTest) => (isTest ? '<span class="badge itwo-test-tag" title="ข้อมูลทดสอบ แยกจากระบบจริง">ทดสอบ</span>' : "");
  // ป้ายกลุ่ม ลา+ (เขียว ไม่หักเงิน) / ลา− (ส้ม หักเงิน) · มีข้อความกำกับ ไม่พึ่งสีอย่างเดียว
  const payTag = (group) => `<span class="badge hrlv-pay is-${esc(group)}" title="${esc(model.PAY_GROUPS[group]?.hint ?? "")}">${esc(model.payGroupShort(group))}${group === "minus" ? " หักเงิน" : ""}</span>`;
  const statusBadge = (status) => `<span class="badge ${esc(model.statusBadgeClass(status))}">${esc(model.statusLabel(status))}</span>`;
  const evidenceBadge = (status, dueDate) => (model.evidenceLabel(status) ? `<span class="badge ${esc(model.evidenceBadgeClass(status))}" title="${esc(model.evidenceText(status, dueDate))}">${esc(model.evidenceText(status, dueDate))}</span>` : "");
  const stepWaitText = (row) => (row.current_step ? `รอ${model.stepLabel(row.current_step, row.employment_type)}` : model.statusLabel(row.status));

  /* ---------- หัว แท็บ ---------- */
  function head({ title = "ใบลาออนไลน์", back = { href: "#/office?module=hr", label: "‹ ทรัพยากรบุคคล (HR)" }, actions = "", isTest = false } = {}) {
    return `${back ? `<a class="request-back-link" href="${esc(back.href)}">${esc(back.label)}</a>` : ""}
      <div class="page-heading request-module-header hrlv-head" data-module="${PALETTE}">
        <div class="request-module-title"><span class="type-card-badge">${iconOf("calendar")}</span><h1>${esc(title)}</h1>${testTag(isTest)}</div>
        ${actions ? `<div class="request-create-entry">${actions}</div>` : ""}
      </div>`;
  }
  const newButton = () => `<a class="btn" id="hrlv-new" href="${esc(model.leaveUrl("new"))}"><span class="plus-icon" aria-hidden="true"></span> ยื่นใบลา</a>`;

  // counts = { mine, approvals, hr } ตัวเลขบนแท็บ (ไม่ระบุ/นับไม่ได้ = ไม่แสดง) · mine = ใบของฉันที่ถูก HR ขอหลักฐาน · hr = หลักฐานที่เลยกำหนด
  const COUNT_NOTES = Object.freeze({ mine: " ที่ถูกขอหลักฐาน", approvals: " ที่รออนุมัติ", hr: " ที่หลักฐานเลยกำหนด" });
  function tabs(role, active, counts = {}) {
    const items = model.visibleTabs(role).map((tab) => {
      const count = counts[tab.key];
      const note = COUNT_NOTES[tab.key] ?? "";
      const badge = Number.isFinite(count) && count > 0 ? ` <span class="itwo-tab-count" aria-label="${count} รายการ${esc(note)}" title="${count} รายการ${esc(note)}">${count > 99 ? "99+" : count}</span>` : "";
      return `<a class="view-tab${tab.key === active ? " active" : ""}"${tab.key === active ? ' aria-current="page"' : ""} href="${esc(model.leaveUrl(tab.key))}">${esc(tab.label)}${badge}</a>`;
    });
    return items.length > 1 || counts.mine > 0 ? `<nav class="view-tabs" aria-label="หมวดใบลาออนไลน์">${items.join("")}</nav>` : "";
  }
  // เมนูย่อยภายในแท็บ (HR / ตั้งค่า): ลิงก์ ?view=<แท็บ>&part=<ส่วน>
  function subNav(view, parts, active, label) {
    return `<nav class="hrlv-subnav" aria-label="${esc(label)}">${parts.map((part) => `<a class="hrlv-subnav-link${part.key === active ? " active" : ""}"${part.key === active ? ' aria-current="page"' : ""} href="${esc(model.leaveUrl(view, { part: part.key }))}">${esc(part.label)}</a>`).join("")}</nav>`;
  }

  const versionTag = () => `<p class="itwo-version no-print" title="ใบลาออนไลน์ เวอร์ชัน ${esc(model.MODULE_VERSION)} · อัปเดต ${esc(model.formatDate(model.VERSION_DATE))}">V${esc(model.MODULE_VERSION)}</p>`;
  const page = (inner) => `<div class="hrlv-page" data-module="${PALETTE}">${inner}${versionTag()}</div>`;
  const errorCard = (message, { retry = true } = {}) => `<section class="card"><div class="form-message error" role="alert">${esc(message)}</div>${retry ? '<button class="btn secondary" type="button" id="hrlv-retry">ลองอีกครั้ง</button>' : ""}</section>`;
  const sandboxNote = () => '<p class="muted small hrlv-sandbox-note">ใบลาออนไลน์เปิดให้ลองเฉพาะในโหมดทดสอบ ข้อมูลที่กรอกจะไม่ปะปนกับระบบจริง</p>';

  /* ---------- ยอดสิทธิ์ ---------- */
  // balance = app_hrlv_my_balance / app_hrlv_employee_balance · แสดงเฉพาะประเภทที่มีสิทธิ์จำกัด + ลา− ที่ใช้ไป
  function balanceCard(balance, { title = "สิทธิ์วันลาของฉัน" } = {}) {
    if (!balance) return "";
    if (balance.has_profile === false) return `<section class="card hrlv-balance"><h2>${esc(title)}</h2><div class="form-message warning" role="status">${esc(model.NO_PROFILE_MESSAGE)}</div></section>`;
    const rows = model.balanceRows(balance);
    if (!rows.length) return "";
    const cells = rows.map((row) => `<tr class="${row.exhausted ? "is-exhausted" : ""}">
        <th scope="row">${payTag(row.payGroup)} ${esc(row.name)}${row.isActive ? "" : ' <span class="muted small">(ปิดใช้งานแล้ว)</span>'}${row.note ? `<span class="register-sub">${esc(row.note)}</span>` : ""}</th>
        <td data-label="สิทธิ์ทั้งปี">${esc(row.entitlement)}</td>
        <td data-label="ใช้ไป (อนุมัติแล้ว)">${esc(row.used)}</td>
        <td data-label="รออนุมัติ">${esc(row.pending) || "—"}</td>
        <td data-label="คงเหลือ">${row.limited ? `<strong>${esc(row.remaining)}</strong>` : "—"}</td></tr>`).join("");
    const meta = [balance.year ? `ปี ${model.yearLabel(balance.year)}` : "", model.employmentLabel(balance.employment_type), balance.service_start_date ? `เริ่มงาน ${model.formatDate(balance.service_start_date)}` : ""].filter(Boolean).join(" · ");
    return `<section class="card hrlv-balance" aria-labelledby="hrlv-balance-title"><h2 id="hrlv-balance-title">${esc(title)}</h2>${meta ? `<p class="muted small">${esc(meta)}</p>` : ""}
      <div class="table-wrap"><table class="hrlv-balance-table"><thead><tr><th scope="col">ประเภทลา</th><th scope="col">สิทธิ์ทั้งปี</th><th scope="col">ใช้ไป (อนุมัติแล้ว)</th><th scope="col">รออนุมัติ</th><th scope="col">คงเหลือ</th></tr></thead><tbody>${cells}</tbody></table></div></section>`;
  }

  /* ---------- รายการ ---------- */
  const periodCell = (row) => `${esc(model.leavePeriodText(row))}${row.total_minutes ? `<span class="register-sub">${esc(model.formatDuration(row.total_minutes))}</span>` : ""}`;
  function mineList(rows) {
    if (!rows.length) return `<section class="card">${emptyBlock("ยังไม่มีใบลาที่คุณยื่น", "กด \"ยื่นใบลา\" เพื่อสร้างใบลา")}</section>`;
    return table({
      label: "ใบลาของฉัน",
      columns: [
        { key: "no", label: "เลขที่", role: "no" },
        { key: "subject", label: "ประเภท", role: "subject" },
        { key: "period", label: "วันที่ลา" },
        { key: "created", label: "ยื่นเมื่อ", sorted: "descending" },
        { key: "status", label: "สถานะ", role: "status" },
      ],
      rows: rows.map((row) => ({
        className: `status-${row.status}`,
        sort: { created: row.created_at ?? "", period: row.start_date ?? "" },
        cells: {
          no: noLink(row.doc_no, orderHref(row.id)),
          subject: subjectCell(row.leave_type_name, orderHref(row.id), row.filed_by_name ? `HR ${row.filed_by_name} บันทึกให้` : ""),
          period: periodCell(row),
          created: esc(model.formatDateTime(row.created_at)),
          status: `<span class="register-badges">${payTag(row.pay_group)}<span class="badge ${esc(model.statusBadgeClass(row.status))}" title="${esc(stepWaitText(row))}">${esc(model.statusLabel(row.status))}</span>${evidenceBadge(row.evidence_status, row.evidence_due_date)}</span>`,
        },
      })),
    });
  }

  function approvalsList(rows) {
    if (!rows.length) return `<section class="card">${emptyBlock("ไม่มีใบลาที่รอคุณอนุมัติ")}</section>`;
    return table({
      label: "ใบลาที่รอคุณอนุมัติ",
      columns: [
        { key: "no", label: "เลขที่", role: "no" },
        { key: "subject", label: "ผู้ลา", role: "subject" },
        { key: "period", label: "วันที่ลา" },
        { key: "created", label: "ยื่นเมื่อ", sorted: "descending" },
        { key: "status", label: "รอคุณ", role: "status" },
      ],
      rows: rows.map((row) => ({
        className: `status-${row.status}`,
        sort: { created: row.created_at ?? "", period: row.start_date ?? "" },
        cells: {
          no: noLink(row.doc_no, orderHref(row.id)),
          subject: subjectCell(row.employee_name, orderHref(row.id), [row.leave_type_name, row.department_name].filter(Boolean).join(" · ")),
          period: periodCell(row),
          created: esc(model.formatDateTime(row.created_at)),
          status: `<span class="register-badges">${payTag(row.pay_group)}<span class="badge pending_approval">${esc(stepWaitText(row))}</span>${evidenceBadge(row.evidence_status, row.evidence_due_date)}</span>`,
        },
      })),
    });
  }

  // รายการของ HR: ตัวกรอง (สถานะ/ปี ส่งไปฐานข้อมูล · แผนก/ค้นหา กรองในหน้า) + ตาราง + ปุ่มบันทึกแทน
  function hrFilters({ status = "", year, years, department = "", departments = [], query = "" }) {
    return `<form class="hrlv-filter" id="hrlv-hr-filter" novalidate>
      <div class="field"><label for="hrlv-f-status">สถานะ</label><select class="select" id="hrlv-f-status" name="status">${model.HR_STATUS_FILTERS.map((item) => `<option value="${esc(item.value)}"${item.value === status ? " selected" : ""}>${esc(item.label)}</option>`).join("")}</select></div>
      <div class="field"><label for="hrlv-f-year">ปี (ตามวันที่ลา)</label><select class="select" id="hrlv-f-year" name="year">${years.map((item) => `<option value="${esc(item.value)}"${String(item.value) === String(year) ? " selected" : ""}>${esc(item.label)}</option>`).join("")}</select></div>
      <div class="field"><label for="hrlv-f-dept">แผนก</label><select class="select" id="hrlv-f-dept" name="department"><option value="">ทุกแผนก</option>${departments.map((item) => `<option value="${esc(item.name)}"${item.name === department ? " selected" : ""}>${esc(item.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="hrlv-f-query">ค้นหา (เลขที่ / ชื่อ / รหัส)</label><input class="input" id="hrlv-f-query" name="query" value="${esc(query)}" autocomplete="off"></div>
      <div class="form-actions"><button type="submit" class="btn is-primary">กรอง</button></div>
    </form>`;
  }
  function hrAllList(rows) {
    if (!rows.length) return `<section class="card">${emptyBlock("ไม่มีใบลาตามตัวกรองนี้")}</section>`;
    return table({
      label: "ใบลาทั้งหมด",
      columns: [
        { key: "no", label: "เลขที่", role: "no" },
        { key: "subject", label: "ผู้ลา", role: "subject" },
        { key: "period", label: "วันที่ลา" },
        { key: "created", label: "ยื่นเมื่อ", sorted: "descending" },
        { key: "status", label: "สถานะ", role: "status" },
      ],
      rows: rows.map((row) => ({
        className: `status-${row.status}`,
        sort: { created: row.created_at ?? "", period: row.start_date ?? "" },
        cells: {
          no: noLink(row.doc_no, orderHref(row.id)),
          subject: subjectCell(row.employee_name, orderHref(row.id), [row.leave_type_name, row.department_name, row.filed_by_name ? `บันทึกแทนโดย ${row.filed_by_name}` : ""].filter(Boolean).join(" · ")),
          period: periodCell(row),
          created: esc(model.formatDateTime(row.created_at)),
          status: `<span class="register-badges">${payTag(row.pay_group)}<span class="badge ${esc(model.statusBadgeClass(row.status))}" title="${esc(stepWaitText(row))}">${esc(model.statusLabel(row.status))}</span>${evidenceBadge(row.evidence_status, row.evidence_due_date)}</span>`,
        },
      })),
    });
  }
  // รายการรอหลักฐาน/เลยกำหนด (HR): เลยกำหนดก่อน แล้วตามวันกำหนดส่ง (ฐานข้อมูลเรียงให้แล้ว)
  function evidenceList(rows, { onlyOpen = true } = {}) {
    const toggle = `<p class="hrlv-toggle"><a class="btn secondary small" href="${esc(model.leaveUrl("hr", { part: "evidence", all: onlyOpen ? "1" : "" }))}">${onlyOpen ? "แสดงที่ได้รับหลักฐานแล้วด้วย" : "แสดงเฉพาะที่ยังรอ"}</a></p>`;
    if (!rows.length) return `<section class="card">${toggle}${emptyBlock(onlyOpen ? "ไม่มีใบที่รอหลักฐานหรือเลยกำหนด" : "ยังไม่เคยขอหลักฐานจากใบไหน")}</section>`;
    return `${toggle}${table({
      label: "ใบลาที่ขอหลักฐาน",
      columns: [
        { key: "no", label: "เลขที่", role: "no" },
        { key: "subject", label: "ผู้ลา", role: "subject" },
        { key: "period", label: "วันที่ลา" },
        { key: "evidence", label: "หลักฐาน", role: "status" },
      ],
      rows: rows.map((row) => ({
        className: `evidence-${row.evidence_status}`,
        sort: { evidence: row.evidence_due_date ?? "" },
        cells: {
          no: noLink(row.doc_no, orderHref(row.id)),
          subject: subjectCell(row.employee_name, orderHref(row.id), [row.leave_type_name, row.department_name].filter(Boolean).join(" · ")),
          period: periodCell(row),
          evidence: `<span class="register-badges">${statusBadge(row.status)}${evidenceBadge(row.evidence_status, row.evidence_due_date)}</span>`,
        },
      })),
    })}`;
  }
  const behalfButton = () => `<a class="btn secondary" id="hrlv-behalf" href="${esc(model.leaveUrl("new", { mode: "behalf" }))}">บันทึกใบลาแทนพนักงาน</a>`;

  // ทะเบียนรายปี: เลือกพนักงาน + ปี แล้วพิมพ์ 2 แบบ · ledger = app_hrlv_ledger (ไม่ส่ง = ยังไม่ได้เลือก) · เฉพาะ HR
  function ledgerPart({ employees, employeeId = "", year, years, ledger = null, balance = null, types = [] }) {
    const picker = `<form class="hrlv-filter" id="hrlv-ledger-form" novalidate>
      <div class="field" data-field="employee"><label for="hrlv-l-employee">พนักงาน</label><select class="select" id="hrlv-l-employee" name="employee"><option value="">เลือกพนักงาน</option>${employees.map((item) => `<option value="${esc(item.value)}"${item.value === employeeId ? " selected" : ""}>${esc(item.label)}</option>`).join("")}</select></div>
      <div class="field"><label for="hrlv-l-year">ปี</label><select class="select" id="hrlv-l-year" name="year">${years.map((item) => `<option value="${esc(item.value)}"${String(item.value) === String(year) ? " selected" : ""}>${esc(item.label)}</option>`).join("")}</select></div>
      <div class="form-actions"><button type="submit" class="btn is-primary">ดูทะเบียน</button></div>
    </form>`;
    if (!ledger) return `<section class="card" aria-labelledby="hrlv-ledger-title"><h2 id="hrlv-ledger-title">ทะเบียนรายปีต่อพนักงาน</h2><p class="muted small">เลือกพนักงานและปีเพื่อดูทะเบียนการลา และพิมพ์ใบลาหยุดงาน (ลา+) / ใบบันทึกหยุดงาน (ลา−) ตามฟอร์ม HR-FM17</p>${picker}</section>`;
    const head = model.ledgerHead(ledger);
    const printLink = (group) => {
      const sheets = model.ledgerSheets(ledger, types, group);
      return `<a class="btn${sheets.hasRows ? " is-primary" : " secondary"}" data-print-group="${group}" href="${esc(model.leaveUrl("print", { employee: employeeId, year: ledger.year, group }))}">พิมพ์${esc(model.LEDGER_DOCS[group].title)} · ${sheets.sheetCount} แผ่น${sheets.hasRows ? "" : " (ไม่มีรายการ)"}</a>`;
    };
    return `<section class="card" aria-labelledby="hrlv-ledger-title"><h2 id="hrlv-ledger-title">ทะเบียนรายปีต่อพนักงาน</h2>${picker}</section>
      <section class="card"><h2>${esc(head.employeeName)} · ปี ${esc(head.year)}</h2>
        <p class="muted small">${esc([head.employeeNo, head.department, head.employmentLabel, head.startDate ? `เริ่มงาน ${head.startDate}` : ""].filter(Boolean).join(" · "))} · ${esc(head.formCode)}</p>
        <p class="muted small">ทะเบียนนี้นับเฉพาะใบที่อนุมัติครบแล้ว ใบที่รออนุมัติ ไม่อนุมัติ หรือยกเลิกไม่ขึ้นในใบพิมพ์</p>
        <div class="action-panel-buttons">${printLink("plus")}${printLink("minus")}</div></section>
      ${balanceCard(balance, { title: "สิทธิ์วันลาและยอดที่ใช้ไป" })}`;
  }

  // ทะเบียนรายปีของตัวเอง (พิมพ์ใบลาหยุดงาน/ใบบันทึกหยุดงานของตัวเองได้ · ฐานข้อมูลให้ดูเฉพาะของตัวเอง) · year = ปี ค.ศ.
  function ownPrintCard(year) {
    const link = (group) => `<a class="btn secondary small" data-print-group="${group}" href="${esc(model.leaveUrl("print", { year, group }))}">พิมพ์${esc(model.LEDGER_DOCS[group].title)}</a>`;
    return `<section class="card hrlv-own-print" aria-labelledby="hrlv-own-print-title"><h2 id="hrlv-own-print-title">ทะเบียนรายปีของฉัน (ปี ${esc(model.yearLabel(year))})</h2><p class="muted small">ตามฟอร์ม HR-FM17 เฉพาะใบที่อนุมัติครบแล้ว</p><div class="action-panel-buttons">${link("plus")}${link("minus")}</div></section>`;
  }

  /* ---------- ฟอร์มยื่นใบลา ---------- */
  // types = app_hrlv_list_leave_types (เปิดใช้) · balance = app_hrlv_my_balance (ใช้บอก "คงเหลือ" ข้างประเภทลา+) ไม่มี = ไม่แสดง
  // behalf = HR บันทึกแทน: employees = ตัวเลือกพนักงาน (มีข้อมูลพนักงานแล้ว) · requester = { name, department } จาก my_role
  function typeChoices(types, balance, behalf) {
    const grouped = model.groupLeaveTypes(types);
    const remaining = new Map(model.balanceRows(balance).filter((row) => row.limited).map((row) => [Number(row.leaveTypeId), row]));
    const group = (key) => {
      const list = grouped[key];
      if (!list.length) return "";
      return `<div class="hrlv-type-group is-${key}"><p class="hrlv-group-title">${payTag(key)} <span>${esc(model.PAY_GROUPS[key].hint)}</span></p>
        <div class="itwo-choices" role="radiogroup" aria-label="${esc(model.PAY_GROUPS[key].label)}">${list.map((type) => {
          const row = !behalf ? remaining.get(Number(type.id)) : null;
          return `<label class="itwo-choice hrlv-type-choice"><input type="radio" name="leave_type_id" value="${esc(type.id)}" data-group="${key}"> <span>${esc(type.name_th)}${row ? `<small class="hrlv-remaining${row.exhausted ? " is-out" : ""}">คงเหลือ ${esc(row.remaining)}</small>` : ""}</span></label>`;
        }).join("")}</div></div>`;
    };
    return `<fieldset class="field hrlv-types" data-field="leave_type_id"><legend>ประเภทการลา ${REQUIRED}</legend><div data-invalid-target>${group("plus")}${group("minus")}</div></fieldset>`;
  }
  const radios = (name, options, value) => options.map((option) => `<label class="itwo-choice"><input type="radio" name="${name}" value="${esc(option.value)}"${option.value === value ? " checked" : ""}> <span>${esc(option.label)}</span></label>`).join("");

  function leaveForm({ types, balance = null, behalf = false, employees = [], requester = null, today = model.todayBangkok() } = {}) {
    const who = requester ? `${esc(requester.name)}${requester.department ? ` · ${esc(requester.department)}` : ""}` : "";
    const behalfFields = behalf ? `<div class="field" data-field="employee_id"><label for="hrlv-employee">พนักงานที่ลา ${REQUIRED}</label><select class="select" id="hrlv-employee" name="employee_id"><option value="">ค้นหาด้วยรหัสหรือชื่อ</option>${employees.map((item) => `<option value="${esc(item.value)}">${esc(item.label)}</option>`).join("")}</select><small>เฉพาะพนักงานที่ HR ตั้งค่ารายเดือน/รายวันและวันที่เริ่มงานแล้ว</small></div>
        <div class="field" data-field="filed_reason"><label for="hrlv-filed-reason">เหตุผลที่บันทึกแทน ${REQUIRED}</label><textarea class="textarea" id="hrlv-filed-reason" name="filed_reason" rows="2" maxlength="${model.MAX_REASON}"></textarea><small>เช่น พนักงานไม่แจ้งล่วงหน้า หรือยังไม่มีบัญชีใช้งาน · ระบบบันทึกชื่อคุณเป็นผู้บันทึก และใบวิ่งสายอนุมัติตามปกติ</small></div>` : "";
    return `<section class="card form-card" id="hrlv-form-card"><div id="hrlv-message" role="status"></div>
      <form id="hrlv-form" novalidate>
        ${who && !behalf ? `<p class="muted small hrlv-requester">ผู้ลา ${who} · ระบบบันทึกวันและเวลาที่ยื่นให้เอง</p>` : ""}
        ${behalf ? `<p class="muted small hrlv-requester">บันทึกใบลาแทนพนักงาน · ระบบบันทึกชื่อคุณเป็นผู้บันทึก (พนักงานไม่ได้เซ็นใบนี้)</p>` : ""}
        ${behalfFields}
        ${typeChoices(types, balance, behalf)}
        <p class="muted small" id="hrlv-type-note" aria-live="polite"></p>
        <fieldset class="field" data-field="unit"><legend>ลาเป็น</legend><div class="itwo-choices" role="radiogroup" aria-label="หน่วยการลา">${radios("unit", model.UNITS, "full_day")}</div></fieldset>
        <div class="form-grid hrlv-dates">
          <div class="field" data-field="start_date"><label for="hrlv-start-date" id="hrlv-start-label">วันที่ลา ${REQUIRED}</label><input class="input" id="hrlv-start-date" name="start_date" type="date" value="${esc(today)}"></div>
          <div class="field" data-field="end_date" id="hrlv-end-field"><label for="hrlv-end-date">ถึงวันที่ ${REQUIRED}</label><input class="input" id="hrlv-end-date" name="end_date" type="date" value="${esc(today)}"></div>
        </div>
        <fieldset class="field" data-field="half" id="hrlv-half-field" hidden><legend>ช่วงของวัน</legend><div class="itwo-choices" role="radiogroup" aria-label="ช่วงของวัน">${radios("half", model.HALVES, "am")}</div></fieldset>
        <div class="form-grid hrlv-times" id="hrlv-time-fields" hidden>
          <div class="field" data-field="start_time"><label for="hrlv-start-time">เวลาเริ่ม ${REQUIRED}</label><input class="input" id="hrlv-start-time" name="start_time" type="time" step="900"></div>
          <div class="field" data-field="end_time"><label for="hrlv-end-time">เวลาสิ้นสุด ${REQUIRED}</label><input class="input" id="hrlv-end-time" name="end_time" type="time" step="900"></div>
        </div>
        <div class="hrlv-preview" id="hrlv-preview" role="status" aria-live="polite"></div>
        <div class="field" data-field="reason"><label for="hrlv-reason">เหตุผลการลา ${REQUIRED}</label><textarea class="textarea" id="hrlv-reason" name="reason" rows="3" maxlength="${model.MAX_REASON}"></textarea></div>
        ${fileField({ id: "hrlv-files", field: "attachment_files", label: "แนบเอกสาร (ไม่บังคับ)" })}
        <p class="muted small">${esc(model.ATTACH_WINDOW_NOTE)}</p>
        <div class="form-actions"><a class="btn secondary" id="hrlv-cancel" href="${esc(model.leaveUrl(behalf ? "hr" : "mine"))}">ยกเลิก</a><button type="submit" class="btn is-primary" id="hrlv-submit">${behalf ? "บันทึกใบลา" : "ยื่นใบลา"}</button></div>
      </form></section>`;
  }
  // แผงตัวอย่างจำนวนวัน: described = model.describePreview(ผลของ app_hrlv_preview_minutes) · pending = กำลังถาม
  // offer = { typeName } เมื่อสิทธิ์ลา+ ไม่พอ: ปุ่ม "เปลี่ยนเป็น <ลา−>" (ผู้ลากดเอง ไม่เปลี่ยนให้อัตโนมัติ)
  // กล่องเสนอเปลี่ยนเป็นลา− (ใช้ทั้งในแผงตัวอย่างและหลังฐานข้อมูลปฏิเสธเพราะสิทธิ์ไม่พอ) · ปุ่มนี้ผู้ลากดเอง ไม่เปลี่ยนให้อัตโนมัติ
  const offerButton = (offer) => (offer ? `<button type="button" class="btn secondary small" id="hrlv-switch-minus" data-minus="${esc(offer.id)}">เปลี่ยนเป็น ${esc(offer.name)} (ลา− หักเงิน)</button>` : "");
  const offerBox = (offer, text) => `<div class="form-message warning" role="status">${esc(text)}${offer ? `<div class="hrlv-offer">${offerButton(offer)}</div>` : ""}</div>`;
  function previewPanel(described, { pending = false, offer = null, backdate = "" } = {}) {
    if (pending) return '<p class="muted small">กำลังคำนวณจำนวนวัน…</p>';
    if (!described) return "";
    const offerHtml = offerButton(offer);
    if (!described.ok) {
      return `<div class="form-message error" role="alert">${esc(described.error)}${offerHtml ? `<div class="hrlv-offer">${offerHtml}</div>` : ""}</div>`;
    }
    const lines = [`<p class="hrlv-preview-main"><strong>${esc(described.duration)}</strong> · ${esc(described.groupLabel)}</p>`];
    if (described.payGroup === "plus" && described.limited) lines.push(`<p class="muted small">คงเหลือก่อนยื่น ${esc(described.remaining)} · หลังใบนี้คงเหลือ ${esc(described.remainingAfter)}</p>`);
    if (described.overQuota) lines.push(`<div class="form-message warning" role="status">สิทธิ์ ${esc(described.typeName)} ไม่พอสำหรับใบนี้ ฐานข้อมูลจะไม่รับใบนี้ ถ้าต้องการลา สามารถเปลี่ยนเป็นลาไม่ได้รับค่าจ้างได้${offerHtml ? `<div class="hrlv-offer">${offerHtml}</div>` : ""}</div>`);
    if (described.attachHintDays) lines.push(`<p class="muted small hrlv-hint">${esc(model.attachHintText(described.attachHintDays))}</p>`);
    if (backdate) lines.push(`<p class="muted small">${esc(backdate)}</p>`);
    return lines.join("");
  }
  // สรุปก่อนส่ง (กล่องยืนยัน) · values = ค่าในฟอร์ม · described = ผลตัวอย่าง (ไม่มี = ข้ามบรรทัดจำนวนวัน)
  function confirmText(values, typeName, described) {
    const period = model.leavePeriodText({ unit: values.unit, start_date: values.start_date, end_date: values.end_date, half: values.half, start_time: values.start_time, end_time: values.end_time });
    return [`${typeName || "ลา"} · ${period}`, described?.ok ? `จำนวน ${described.duration} (${described.groupLabel})` : "", "ระบบบันทึกชื่อ วันที่ และเวลาของคุณไว้ในประวัติเอกสาร แก้ไขย้อนหลังไม่ได้"].filter(Boolean).join(" · ");
  }

  /* ---------- หน้ารายละเอียด ---------- */
  const fact = (label, value, wide = false) => `<div class="definition${wide ? " wide" : ""}"><dt>${esc(label)}</dt><dd${wide ? ' class="itwo-text"' : ""}>${value}</dd></div>`;
  function detailHead(detail, back = { href: model.leaveUrl("mine"), label: "‹ ใบลาออนไลน์" }) {
    const meta = [detail.employee?.full_name, detail.employee?.department?.name_th, `ยื่นเมื่อ ${model.formatDateTime(detail.created_at)}`].filter(Boolean).join(" · ");
    return `<a class="request-back-link" href="${esc(back.href)}">${esc(back.label)}</a>
      <header class="request-detail-head request-module-header hrlv-detail-head" data-module="${PALETTE}">
        <div class="request-detail-kicker">
          <span class="eyebrow"><span class="nowrap">${esc(detail.form?.form_code ?? "HR-FM17")}</span></span>
          <div class="request-detail-kicker-end">${statusBadge(detail.status)}${payTag(detail.pay_group)}${evidenceBadge(detail.evidence?.status, detail.evidence?.due_date)}${testTag(detail.is_test || model.isTestDoc(detail.doc_no))}</div>
        </div>
        <h1>${esc(detail.doc_no)}</h1>
        <p class="request-detail-meta">${esc(meta)}</p>
        ${detail.filed_by ? `<p class="request-detail-meta">HR ${esc(detail.filed_by.full_name)} บันทึกให้${detail.filed_reason ? ` · เหตุผล: ${esc(detail.filed_reason)}` : ""}</p>` : ""}
      </header>`;
  }
  function actionsCard(buttons) {
    if (!buttons.length) return "";
    return `<section class="card detail-actions hrlv-actions" aria-labelledby="hrlv-actions-title">
      <h2 id="hrlv-actions-title">สิ่งที่คุณทำได้กับใบนี้</h2>
      <div class="action-panel-buttons">${buttons.map((button) => {
        const tone = button.tone === "danger" ? " danger" : button.tone === "success" ? " success" : button.tone === "secondary" ? " secondary" : "";
        return `<button type="button" class="btn${tone}" data-hrlv-action="${esc(button.action)}">${esc(button.label)}</button>`;
      }).join("")}</div>
    </section>`;
  }
  // สายอนุมัติ 3 ขั้น: อนุมัติ/ข้าม(เหตุผล)/ไม่อนุมัติ/รอ · ชื่อและเวลาเป็นลายเซ็นอิเล็กทรอนิกส์
  function approvalsCard(detail) {
    const rows = model.approvalSummary(detail).map((step) => {
      const text = model.APPROVAL_STATE_LABELS[step.state] ?? "";
      const who = step.state === "waiting" || step.state === "none" ? "" : [step.by, step.at ? model.formatDateTime(step.at) : ""].filter(Boolean).join(" · ");
      return `<tr class="is-${esc(step.state)}"><th scope="row">${esc(step.label)}</th><td data-label="สถานะ"><span class="hrlv-state is-${esc(step.state)}">${esc(text)}</span></td><td data-label="โดย / เมื่อ">${esc(who) || "—"}${step.reason ? `<span class="register-sub">${esc(step.reason)}</span>` : ""}</td></tr>`;
    }).join("");
    return `<section class="card hrlv-approvals" aria-labelledby="hrlv-approvals-title"><h2 id="hrlv-approvals-title">สายอนุมัติ</h2><p class="muted small">ผู้ลา → ผู้จัดการแผนก → HR → ${esc(model.finalApproverLabel(detail.employment_type))} · ขั้นที่ไม่มีผู้อนุมัติหรือผู้ลาเป็นผู้อนุมัติเองถูกข้ามพร้อมบันทึกเหตุผล</p>
      <div class="table-wrap"><table class="hrlv-approvals-table"><thead><tr><th scope="col">ขั้น</th><th scope="col">สถานะ</th><th scope="col">โดย / เมื่อ</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }
  function evidenceCard(detail) {
    const evidence = detail.evidence;
    if (!evidence || evidence.status === "none") return "";
    return `<section class="card hrlv-evidence" aria-labelledby="hrlv-evidence-title"><h2 id="hrlv-evidence-title">หลักฐาน</h2>
      <p>${evidenceBadge(evidence.status, evidence.due_date)}</p>
      <p class="muted small">${evidence.requested_by_name ? `HR ${esc(evidence.requested_by_name)} ขอหลักฐานเมื่อ ${esc(model.formatDateTime(evidence.requested_at))}` : ""}${evidence.due_date ? ` · กำหนดส่ง ${esc(model.formatDate(evidence.due_date))}` : ""}</p>
      ${evidence.note ? `<p class="itwo-text">${esc(evidence.note)}</p>` : ""}</section>`;
  }
  // ไฟล์แนบ: ใช้กล่องไฟล์ของ app.js (attachmentGalleryHtml · ตัวเติมตัวอย่างคือ hydrateAttachmentGallery ที่ module-hrlv.js เรียก) · ไม่มีไฟล์ = ไม่วาด
  function filesCard(detail) {
    const files = Array.isArray(detail.attachments) ? detail.attachments : [];
    if (!files.length) return "";
    const grid = typeof attachmentGalleryHtml === "function"
      ? attachmentGalleryHtml(files.map(model.galleryFile))
      : `<ul>${files.map((file) => `<li>${esc(file.file_name)} (${esc(model.formatFileSize(file.size_bytes))})</li>`).join("")}</ul>`;
    return `<section class="card hrlv-files" aria-labelledby="hrlv-files-title"><h2 id="hrlv-files-title">ไฟล์แนบ <span class="detail-section-count">${files.length}</span></h2>${grid}</section>`;
  }
  function historyCard(detail) {
    const items = (detail.events ?? []).map((event) => {
      const extra = model.eventDetailText(event);
      return `<div class="timeline-item"><strong>${esc(model.eventLabelFor(event, detail))}</strong><p class="timeline-item-detail">โดย ${esc(event.actor_full_name)}${extra ? ` · ${esc(extra)}` : ""}</p>${event.reason ? `<p class="timeline-item-message">${esc(event.reason)}</p>` : ""}<time class="timeline-item-time" datetime="${esc(event.created_at)}">${esc(model.formatDateTime(event.created_at))}</time></div>`;
    }).join("");
    return `<section class="card detail-history" aria-labelledby="detail-history-title"><h2 id="detail-history-title">ประวัติเอกสาร</h2><div class="timeline">${items || '<div class="muted small">ยังไม่มีประวัติ</div>'}</div></section>`;
  }
  // ฟอร์มเปลี่ยนประเภทลา (HR): ซ่อนไว้จนกดปุ่ม · types = ประเภทที่เปลี่ยนไปได้ (model.reclassifyOptions) แยกกลุ่ม ลา+ / ลา−
  function reclassifyFormCard(detail, types) {
    const grouped = model.groupLeaveTypes(types);
    const options = ["plus", "minus"].filter((key) => grouped[key].length).map((key) => `<optgroup label="${esc(model.PAY_GROUPS[key].label)}">${grouped[key].map((type) => `<option value="${esc(type.id)}">${esc(type.name_th)}</option>`).join("")}</optgroup>`).join("");
    return `<section class="card hrlv-reclassify-card" id="hrlv-reclassify-card" aria-labelledby="hrlv-reclassify-title" hidden>
      <h2 id="hrlv-reclassify-title">เปลี่ยนประเภทลา</h2>
      <p class="muted small">ประเภทปัจจุบัน: <strong>${esc(detail.leave_type?.name_th ?? "")}</strong> (${esc(model.payGroupLabel(detail.pay_group))}) · ระบบคำนวณสิทธิ์ใหม่ แจ้งผู้ลา และบันทึกประวัติ (จาก → เป็น) ที่ลบไม่ได้ · ไม่เดินขั้นอนุมัติ ขั้น HR ต้องกดอนุมัติเอง</p>
      <div id="hrlv-reclassify-message" role="status"></div>
      <form id="hrlv-reclassify-form" novalidate>
        <div class="field" data-field="new_leave_type_id"><label for="hrlv-reclassify-type">เปลี่ยนเป็น ${REQUIRED}</label><select class="select" id="hrlv-reclassify-type" name="new_leave_type_id"><option value="">เลือกประเภทลาใหม่</option>${options}</select></div>
        <div class="field" data-field="reason"><label for="hrlv-reclassify-reason">เหตุผล ${REQUIRED}</label><textarea class="textarea" id="hrlv-reclassify-reason" name="reason" rows="3" maxlength="${model.MAX_REASON}"></textarea></div>
        <div class="form-actions"><button type="button" class="btn secondary" id="hrlv-reclassify-cancel">ยกเลิก</button><button type="submit" class="btn is-primary">เปลี่ยนประเภทลา</button></div>
      </form></section>`;
  }
  // ฟอร์มขอหลักฐาน (HR): วันกำหนดส่ง (ค่าเริ่มต้น วันนี้ + 7) + หมายเหตุ
  function evidenceFormCard(today = model.todayBangkok()) {
    return `<section class="card hrlv-evidence-card" id="hrlv-evidence-card" aria-labelledby="hrlv-evidence-form-title" hidden>
      <h2 id="hrlv-evidence-form-title">ขอหลักฐาน</h2>
      <p class="muted small">ไม่หยุดสายอนุมัติ · ผู้ลาจะได้รับแจ้งและเห็นป้าย "รอหลักฐาน" · ถ้าไม่ส่งตามกำหนด HR เปลี่ยนประเภทลาได้ (แม้อนุมัติครบแล้ว)</p>
      <div id="hrlv-evidence-message" role="status"></div>
      <form id="hrlv-evidence-form" novalidate>
        <div class="field" data-field="due_date"><label for="hrlv-evidence-due">กำหนดส่งหลักฐาน ${REQUIRED}</label><input class="input" id="hrlv-evidence-due" name="due_date" type="date" value="${esc(model.defaultEvidenceDue(today))}"></div>
        <div class="field" data-field="note"><label for="hrlv-evidence-note">หมายเหตุ (ไม่บังคับ)</label><textarea class="textarea" id="hrlv-evidence-note" name="note" rows="2" maxlength="${model.MAX_REASON}"></textarea></div>
        <div class="form-actions"><button type="button" class="btn secondary" id="hrlv-evidence-cancel">ยกเลิก</button><button type="submit" class="btn is-primary">ส่งคำขอหลักฐาน</button></div>
      </form></section>`;
  }
  // ฟอร์มแนบไฟล์เพิ่ม (ถึง attach_until)
  function attachFormCard(detail) {
    return `<section class="card hrlv-attach-card" id="hrlv-attach-card" aria-labelledby="hrlv-attach-title" hidden>
      <h2 id="hrlv-attach-title">แนบไฟล์เพิ่ม</h2>
      <p class="muted small">${detail.attach_until ? `แนบได้ถึง ${esc(model.formatDate(detail.attach_until))} · ` : ""}ไฟล์ที่แนบแล้วลบไม่ได้ · ระบบบันทึกประวัติและแจ้ง HR</p>
      <div id="hrlv-attach-message" role="status"></div>
      <form id="hrlv-attach-form" novalidate>
        ${fileField({ id: "hrlv-attach-files", field: "attach_files", label: "ไฟล์ที่จะแนบ" })}
        <div class="form-actions"><button type="button" class="btn secondary" id="hrlv-attach-cancel">ยกเลิก</button><button type="submit" class="btn is-primary">แนบไฟล์</button></div>
      </form></section>`;
  }
  // ใบทั้งใบ · types = ประเภทลาที่เปิดใช้ (ใช้ในฟอร์มเปลี่ยนประเภท · ไม่ส่ง = ไม่มีฟอร์ม)
  function detailPage(detail, { back, types = [], today } = {}) {
    const buttons = model.actionButtons(detail.allowed_actions);
    const has = (action) => buttons.some((button) => button.action === action);
    const original = detail.original_leave_type && detail.original_leave_type.id !== detail.leave_type?.id
      ? `<span class="muted small">(ตอนยื่นเป็น ${esc(detail.original_leave_type.name_th)} · ${esc(model.payGroupShort(detail.original_leave_type.pay_group))} · HR เปลี่ยนประเภท)</span>` : "";
    return page(`${detailHead(detail, back)}
      <div class="detail-grid">
        <div class="stack">
          ${actionsCard(buttons)}
          ${has("reclassify") ? reclassifyFormCard(detail, model.reclassifyOptions(types, detail)) : ""}
          ${has("request_evidence") ? evidenceFormCard(today) : ""}
          ${has("attach") ? attachFormCard(detail) : ""}
          <section class="card hrlv-facts" aria-labelledby="hrlv-facts-title"><h2 id="hrlv-facts-title">ข้อมูลใบลา</h2>
            <dl class="definition-grid">
              ${fact("ผู้ลา", esc([detail.employee?.full_name, detail.employee?.employee_no ? `(${detail.employee.employee_no})` : ""].filter(Boolean).join(" ")))}
              ${fact("แผนก", esc(detail.employee?.department?.name_th ?? "") || "—")}
              ${fact("ประเภทพนักงาน", esc(model.employmentLabel(detail.employment_type)) || "—")}
              ${fact("ประเภทการลา", `${esc(detail.leave_type?.name_th ?? "")} ${payTag(detail.pay_group)} ${original}`)}
              ${fact("ลาเป็น", esc(model.unitLabel(detail.unit)))}
              ${fact("วันที่ลา", esc(model.leavePeriodText(detail)))}
              ${fact("จำนวน", esc(detail.duration_text || model.formatDuration(detail.total_minutes)))}
              ${fact("ยื่นเมื่อ", esc(model.formatDateTime(detail.created_at)))}
              ${fact("เหตุผล", esc(detail.reason), true)}
            </dl>
            ${detail.attach_until ? `<p class="muted small">แนบไฟล์เพิ่มได้ถึง ${esc(model.formatDate(detail.attach_until))}</p>` : ""}
          </section>
          ${evidenceCard(detail)}
          ${approvalsCard(detail)}
          ${filesCard(detail)}
        </div>
        <aside class="stack">${historyCard(detail)}</aside>
      </div>`);
  }

  /* ---------- ตั้งค่า (HR) ---------- */
  const selectOptions = (options, placeholder) => `<option value="">${esc(placeholder)}</option>${options.map((item) => `<option value="${esc(item.value)}">${esc(item.label)}</option>`).join("")}`;
  const payOptions = () => ["plus", "minus"].map((key) => ({ value: key, label: model.PAY_GROUPS[key].label }));

  /* ---------- ข้อมูลพนักงาน: ตารางที่แก้ได้ในแถว + วางจาก Excel ---------- */
  // คำอธิบายบนส่วนข้อมูลพนักงาน (ภาษาคน ไม่ใช้ศัพท์เทคนิค)
  const PROFILE_HINTS = Object.freeze([
    "วันที่เริ่มงาน ใช้คำนวณอายุงาน เพื่อให้สิทธิ์ลาตามกฎสิทธิ์วันลา (เช่น พักผ่อนประจำปีตามอายุงาน)",
    "ประเภทพนักงาน กำหนดผู้อนุมัติขั้นสุดท้าย: รายเดือน → ผู้จัดการทั่วไป · รายวัน → ผู้จัดการโรงงาน",
    "พนักงานที่ยังไม่ได้ตั้งค่า จะยื่นใบลาไม่ได้",
    "ช่อง \"เหตุผลที่แก้ไข\" กรอกเฉพาะตอนแก้ข้อมูลเดิม — ตั้งค่าครั้งแรกไม่ต้องกรอก",
  ]);

  // ตัวนับ "ตั้งค่าแล้ว X / N คน" + ตัวกรอง (ลิงก์ ?filter=) · วาดซ้ำได้โดยไม่แตะตาราง (module-hrlv.js อัปเดตหลังบันทึกแต่ละแถว)
  function profileSummary(counts, { filter = "all", query = "" } = {}) {
    const shown = { all: counts.total, missing: counts.missing, monthly: counts.monthly, daily: counts.daily };
    const status = counts.missing ? `เหลือ ${counts.missing} คนที่ยังไม่ได้ตั้งค่า (ยื่นใบลาไม่ได้)` : "ตั้งค่าครบทุกคนแล้ว";
    const chips = model.PROFILE_FILTERS.map((item) => `<a class="hrlv-subnav-link${item.value === filter ? " active" : ""}"${item.value === filter ? ' aria-current="page"' : ""} href="${esc(model.leaveUrl("settings", { part: "profiles", filter: item.value === "all" ? "" : item.value, query }))}">${esc(item.label)} (${shown[item.value]})</a>`).join("");
    return `<p class="hrlv-profile-count" role="status"><strong>ตั้งค่าแล้ว ${counts.configured} / ${counts.total} คน</strong> · ${esc(status)}</p>
      <nav class="hrlv-subnav" aria-label="กรองรายชื่อพนักงาน">${chips}</nav>`;
  }

  // แถวของตาราง 1 คน · open = แสดงช่องกรอก (ยังไม่ตั้งค่า หรือกด "แก้ไข") · ไม่ open = แสดงค่าแบบอ่าน + ปุ่มแก้ไข
  // ค่าเดิมเก็บใน data-orig-* ไว้เทียบว่ามีช่องที่กรอกค้างหรือไม่ (module-hrlv.js)
  function profileRow(row, { editing = false, today = model.todayBangkok(), error = "" } = {}) {
    const has = Boolean(row.has_profile);
    const open = !has || editing;
    const id = esc(row.employee_id);
    const name = esc(row.full_name ?? "");
    const fieldId = `hrlv-pf-${id}`;
    const typeOptions = model.EMPLOYMENT_TYPES.map((item) => `<option value="${esc(item.value)}"${item.value === row.employment_type ? " selected" : ""}>${esc(item.label)}</option>`).join("");
    const reasonField = has ? `<div class="hrlv-prow-reason"><label class="small" for="${fieldId}-reason">เหตุผลที่แก้ไข ${REQUIRED}</label><input class="input" id="${fieldId}-reason" data-pf="reason" maxlength="${model.MAX_REASON}" autocomplete="off"></div>` : "";
    const ageText = model.serviceAgeText(row.start_date, today);
    const actions = open
      ? `<button type="button" class="btn small is-primary" data-profile-save="${id}">บันทึก</button>${has ? `<button type="button" class="btn secondary small" data-profile-cancel="${id}">ยกเลิก</button>` : ""}`
      : `<button type="button" class="btn secondary small" data-profile-edit="${id}">แก้ไข</button>`;
    return `<tr class="hrlv-prow${has ? "" : " is-missing"}${open ? " is-open" : ""}" data-profile-row="${id}" data-orig-type="${esc(row.employment_type ?? "")}" data-orig-start="${esc(row.start_date ?? "")}">
      <td class="register-subject" data-label="พนักงาน"><strong class="register-title">${name}</strong>${subText([row.employee_no, row.department_name].filter(Boolean).join(" · "))}${has ? "" : '<span class="badge more_info hrlv-missing-tag">ยังไม่ได้ตั้งค่า (ยื่นใบลาไม่ได้)</span>'}</td>
      <td class="register-meta" data-label="อายุงาน"><span data-pf="age">${esc(ageText) || "—"}</span></td>
      <td class="register-meta hrlv-pcell" data-label="ประเภท">${open ? `<select class="select" data-pf="type" aria-label="ประเภทพนักงานของ ${name}"><option value="">เลือกรายเดือน/รายวัน</option>${typeOptions}</select>` : esc(model.employmentLabel(row.employment_type))}</td>
      <td class="register-meta hrlv-pcell" data-label="วันที่เริ่มงาน">${open ? `<label class="sr-only" for="${fieldId}-start">วันที่เริ่มงานของ ${name}</label><input class="input" id="${fieldId}-start" data-pf="start" type="date" value="${esc(row.start_date ?? "")}">${reasonField}` : esc(model.formatDate(row.start_date))}</td>
      <td class="register-meta hrlv-pcell" data-label="จัดการ"><div class="hrlv-prow-actions">${actions}</div><p class="field-error hrlv-prow-error" data-pf="error" role="alert"${error ? "" : " hidden"}>${esc(error)}</p></td></tr>`;
  }

  // กล่องวางจาก Excel (ซ่อนไว้ก่อน ปุ่ม "วางข้อมูลจาก Excel" เปิด) · ผลตรวจอยู่ใน #hrlv-paste-result
  function pastePanel() {
    return `<section class="card hrlv-paste" id="hrlv-paste-card" aria-labelledby="hrlv-paste-title" hidden><h2 id="hrlv-paste-title">วางข้อมูลจาก Excel</h2>
      <p class="muted small">คัดลอกจาก Excel 3 คอลัมน์ตามลำดับนี้ แล้ววางในช่องด้านล่าง (แถวหัวตารางข้ามให้อัตโนมัติ · วางได้ครั้งละไม่เกิน ${model.MAX_PASTE_ROWS} แถว)</p>
      <ol class="hrlv-hint-list"><li>รหัสพนักงาน</li><li>ประเภท: รายเดือน หรือ รายวัน (ใช้ ด หรือ ว ก็ได้)</li><li>วันที่เริ่มงาน: วว/ดด/ปปปป (ปี พ.ศ. หรือ ค.ศ. ก็ได้)</li></ol>
      <div class="field"><label for="hrlv-paste-text">ข้อมูลที่วาง</label><textarea class="textarea hrlv-paste-text" id="hrlv-paste-text" rows="7" spellcheck="false" placeholder="ตัวอย่าง&#10;MK1&#9;รายเดือน&#9;01/03/2563"></textarea></div>
      <div class="form-actions"><button type="button" class="btn secondary" id="hrlv-paste-close">ปิด</button><button type="button" class="btn is-primary" id="hrlv-paste-check">ตรวจข้อมูล</button></div>
      <div id="hrlv-paste-result" aria-live="polite"></div></section>`;
  }
  // หน้าตรวจก่อนบันทึก · review = model.parseProfilePaste
  function pasteReview(review) {
    const statusCell = (row) => {
      const meta = model.PASTE_STATUS[row.status];
      const before = row.previous ? `<span class="register-sub">เดิม: ${esc(model.employmentLabel(row.previous.employmentType))} · ${esc(model.formatDate(row.previous.startDate))}</span>` : "";
      return `<span class="badge ${esc(meta.badge)}">${esc(meta.label)}</span>${before}${row.message ? `<span class="register-sub hrlv-paste-msg">${esc(row.message)}</span>` : ""}`;
    };
    const body = review.rows.map((row) => `<tr class="hrlv-paste-${esc(row.status)}">
        <td data-label="บรรทัด">${row.line}</td>
        <td data-label="รหัส">${esc(row.employeeNo) || "—"}</td>
        <td data-label="ชื่อ">${esc(row.name) || "—"}${row.department ? `<span class="register-sub">${esc(row.department)}</span>` : ""}</td>
        <td data-label="ประเภท">${esc(model.employmentLabel(row.employmentType)) || "—"}</td>
        <td data-label="วันที่เริ่มงาน">${row.startDate ? esc(model.formatDate(row.startDate)) : "—"}</td>
        <td data-label="สถานะ">${statusCell(row)}</td></tr>`).join("");
    const { counts } = review;
    const total = review.savable.length;
    return `<p class="hrlv-paste-summary" role="status">ตรวจแล้ว ${review.rows.length} แถว${review.skippedHeader ? " (ข้ามแถวหัวตาราง)" : ""}: ตั้งค่าใหม่ ${counts.new} · เปลี่ยนจากค่าเดิม ${counts.change} · เท่าเดิม ${counts.same} · ผิดพลาด ${counts.error}</p>
      <div class="register-wrap"><table class="register-table hrlv-paste-table" aria-label="ผลตรวจข้อมูลที่วาง"><thead><tr><th scope="col">บรรทัด</th><th scope="col">รหัส</th><th scope="col">ชื่อ</th><th scope="col">ประเภท</th><th scope="col">วันที่เริ่มงาน</th><th scope="col">สถานะ</th></tr></thead><tbody>${body}</tbody></table></div>
      ${counts.error ? '<p class="muted small">แถวที่ผิดพลาดจะไม่ถูกบันทึก — แก้ใน Excel แล้ววางตรวจใหม่ได้ (แถวที่บันทึกไปแล้วจะกลายเป็น "เท่าเดิม" ไม่ซ้ำ)</p>' : ""}
      ${review.needsReason ? `<div class="field" data-field="reason"><label for="hrlv-paste-reason">เหตุผลที่แก้ไข (ใช้กับทุกคนที่เปลี่ยนจากค่าเดิม) ${REQUIRED}</label><input class="input" id="hrlv-paste-reason" maxlength="${model.MAX_REASON}" autocomplete="off"></div>` : ""}
      <div class="form-actions"><button type="button" class="btn is-primary" id="hrlv-paste-save"${total ? "" : " disabled"}>บันทึก ${total} คน</button></div>
      <p class="muted small" id="hrlv-paste-progress" role="status" aria-live="polite"></p>`;
  }
  // ผลหลังบันทึกทีละคน · results = model.runProfileBatch · แสดงรายการที่ไม่สำเร็จพร้อมเหตุผล
  function pasteResult(results) {
    const summary = model.batchSummary(results);
    const failed = results.filter((item) => !item.ok);
    const list = failed.length ? `<ul class="hrlv-hint-list">${failed.map((item) => `<li>บรรทัด ${item.row.line} · ${esc(item.row.employeeNo)} ${esc(item.row.name)}: ${esc(item.message)}</li>`).join("")}</ul>` : "";
    return `<div class="form-message ${summary.complete ? "success" : "error"}" role="${summary.complete ? "status" : "alert"}">${esc(summary.message)}</div>${list}`;
  }

  // ข้อมูลพนักงาน: ตัวนับ/ตัวกรอง + ตารางแก้ในแถว + วางจาก Excel · profiles = app_hrlv_list_profiles (ทั้งหมด กรองฝั่งหน้าเว็บ)
  function profilesPart({ profiles, filter = "all", query = "", today = model.todayBangkok() }) {
    const shownFilter = model.readProfileFilter(filter);
    const list = model.filterProfiles(profiles, { filter: shownFilter, query });
    const rows = list.length
      ? `<div class="register-wrap"><table class="register-table hrlv-profile-table" aria-label="ข้อมูลพนักงานสำหรับใบลา"><thead><tr><th scope="col">พนักงาน</th><th scope="col">อายุงาน</th><th scope="col">ประเภท</th><th scope="col">วันที่เริ่มงาน</th><th scope="col">จัดการ</th></tr></thead><tbody id="hrlv-profile-rows">${list.map((row) => profileRow(row, { today })).join("")}</tbody></table></div>`
      : emptyBlock("ไม่พบพนักงานตามเงื่อนไขนี้");
    return `<div class="stack hrlv-profiles">
      <section class="card" aria-labelledby="hrlv-profiles-title"><h2 id="hrlv-profiles-title">ข้อมูลพนักงาน</h2>
        <ul class="hrlv-hint-list">${PROFILE_HINTS.map((hint) => `<li>${esc(hint)}</li>`).join("")}</ul>
        <div id="hrlv-profile-summary">${profileSummary(model.profileCounts(profiles), { filter: shownFilter, query })}</div>
        <div class="hrlv-profile-tools">
          <form class="hrlv-filter" id="hrlv-profile-search" novalidate>
            <input type="hidden" name="filter" value="${esc(shownFilter === "all" ? "" : shownFilter)}">
            <div class="field"><label for="hrlv-p-query">ค้นหา (รหัส / ชื่อ / แผนก)</label><input class="input" id="hrlv-p-query" name="query" value="${esc(query)}" autocomplete="off"></div>
            <div class="form-actions"><button type="submit" class="btn is-primary">ค้นหา</button></div>
          </form>
          <button type="button" class="btn secondary" id="hrlv-paste-open" aria-controls="hrlv-paste-card" aria-expanded="false">วางข้อมูลจาก Excel</button>
        </div>
        ${rows}
        <p class="muted small">HR แก้ข้อมูลของตัวเองไม่ได้ถ้ามี HR คนอื่น (แยกหน้าที่) · ทุกการแก้บันทึกก่อน→หลังในประวัติที่ลบไม่ได้</p>
      </section>
      ${pastePanel()}</div>`;
  }

  // ประเภทลา: ตาราง + ฟอร์มเพิ่ม/แก้ (ลบไม่ได้ ปิดใช้งานแทน)
  function typesPart({ types }) {
    const rows = table({
      label: "ประเภทลา",
      columns: [
        { key: "name", label: "ประเภท", role: "subject" },
        { key: "group", label: "กลุ่ม" },
        { key: "rules", label: "เงื่อนไข" },
        { key: "used", label: "ใบที่ใช้" },
        { key: "act", label: "จัดการ" },
      ],
      rows: types.slice().sort((a, b) => (Number(a.sort_order) - Number(b.sort_order)) || (Number(a.id) - Number(b.id))).map((type) => ({
        className: type.is_active ? "" : "is-off",
        cells: {
          name: `<strong class="register-title">${esc(type.name_th)}</strong>${subText([`ลำดับ ${type.sort_order}`, type.is_active ? "" : "ปิดใช้งานแล้ว"].filter(Boolean).join(" · "))}`,
          group: payTag(type.pay_group),
          rules: esc([type.attach_hint_days ? `เตือนแนบเอกสารเมื่อลา ≥ ${type.attach_hint_days} วัน` : "", Number.isInteger(type.max_backdate_days) ? `ยื่นย้อนหลังได้ ${type.max_backdate_days} วัน` : ""].filter(Boolean).join(" · ")),
          used: esc(String(type.request_count ?? 0)),
          act: `<button type="button" class="btn secondary small" data-type-edit="${esc(type.id)}" data-type-name="${esc(type.name_th)}" data-type-group="${esc(type.pay_group)}" data-type-active="${type.is_active ? "1" : "0"}" data-type-sort="${esc(type.sort_order)}" data-type-hint="${esc(type.attach_hint_days ?? "")}" data-type-backdate="${esc(type.max_backdate_days ?? "")}">แก้ไข</button>`,
        },
      })),
    });
    return `<div class="stack">
      <section class="card" aria-labelledby="hrlv-types-title"><h2 id="hrlv-types-title">ประเภทลา</h2>${types.length ? rows : emptyBlock("ยังไม่มีประเภทลา")}</section>
      <section class="card" id="hrlv-type-card" aria-labelledby="hrlv-type-form-title"><h2 id="hrlv-type-form-title" data-mode="add">เพิ่มประเภทลา</h2>
        <form id="hrlv-type-form" novalidate>
          <input type="hidden" name="id" value="">
          <div class="form-grid">
            <div class="field" data-field="name_th"><label for="hrlv-type-name">ชื่อประเภทลา ${REQUIRED}</label><input class="input" id="hrlv-type-name" name="name_th" maxlength="80" autocomplete="off"></div>
            <fieldset class="field" data-field="pay_group"><legend>กลุ่ม ${REQUIRED}</legend><div class="itwo-choices" role="radiogroup" aria-label="กลุ่ม">${radios("pay_group", payOptions(), "")}</div></fieldset>
            <div class="field" data-field="sort_order"><label for="hrlv-type-sort">ลำดับแสดง ${REQUIRED}</label><input class="input" id="hrlv-type-sort" name="sort_order" inputmode="numeric" value="100" maxlength="6"></div>
            <div class="field" data-field="attach_hint_days"><label for="hrlv-type-hint">เตือนแนบเอกสารเมื่อลา ≥ (วัน)</label><input class="input" id="hrlv-type-hint" name="attach_hint_days" inputmode="numeric" maxlength="3"><small>เว้นว่าง = ไม่เตือน · เตือนอย่างเดียว ไม่บังคับแนบ</small></div>
            <div class="field" data-field="max_backdate_days"><label for="hrlv-type-backdate">ยื่นย้อนหลังได้ไม่เกิน (วัน)</label><input class="input" id="hrlv-type-backdate" name="max_backdate_days" inputmode="numeric" maxlength="4"><small>เว้นว่าง = ไม่จำกัด · HR บันทึกแทนไม่ติดเพดาน</small></div>
            <div class="field"><label class="itwo-choice"><input type="checkbox" name="is_active" checked> <span>เปิดใช้งาน</span></label><small>ลบประเภทไม่ได้ (ปิดใช้งานแทน) · ใบเดิมไม่กระทบเมื่อเปลี่ยนกลุ่ม</small></div>
          </div>
          <div class="form-actions"><button type="button" class="btn secondary" id="hrlv-type-reset">ล้างฟอร์ม</button><button type="submit" class="btn is-primary">บันทึกประเภทลา</button></div>
        </form></section></div>`;
  }

  // กฎสิทธิ์: ตาราง + ฟอร์มเพิ่ม/แก้ + คำเตือนเมื่อเพิ่มกฎให้ประเภทที่ยังไม่มีกฎ
  function rulesPart({ rules, types }) {
    const plusTypes = model.groupLeaveTypes(types).plus.map((type) => ({ value: String(type.id), label: type.name_th }));
    const rows = table({
      label: "กฎสิทธิ์วันลา",
      columns: [
        { key: "type", label: "ประเภทลา", role: "subject" },
        { key: "emp", label: "ใช้กับพนักงาน" },
        { key: "service", label: "ต้องทำงานครบ" },
        { key: "days", label: "วัน/ปี" },
        { key: "act", label: "จัดการ" },
      ],
      rows: rules.map((rule) => ({
        cells: {
          type: `<strong class="register-title">${esc(rule.leave_type_name)}</strong>${subText(model.quotaRuleSummary(rule))}`,
          emp: esc(model.employmentLabel(rule.employment_type) || "ทุกคน (รายเดือนและรายวัน)"),
          service: esc(model.serviceText(rule.min_service_months)),
          days: esc(String(Number(rule.days_per_year))),
          act: `<span class="register-badges"><button type="button" class="btn secondary small" data-rule-edit="${esc(rule.id)}" data-rule-type="${esc(rule.leave_type_id)}" data-rule-emp="${esc(rule.employment_type ?? "")}" data-rule-months="${esc(rule.min_service_months)}" data-rule-days="${esc(Number(rule.days_per_year))}">แก้ไข</button><button type="button" class="btn danger small" data-rule-delete="${esc(rule.id)}" data-rule-label="${esc(`${rule.leave_type_name} ${model.employmentLabel(rule.employment_type) || "ทุกประเภท"} ${model.serviceText(rule.min_service_months)}`)}">ลบ</button></span>`,
        },
      })),
    });
    return `<div class="stack">
      <section class="card" aria-labelledby="hrlv-rules-title"><h2 id="hrlv-rules-title">กฎสิทธิ์วันลาต่อปี</h2>
        <p class="muted small">กำหนดว่าพนักงานแต่ละประเภท ทำงานครบกี่ปี ได้สิทธิ์ลาประเภทนั้นกี่วันต่อปี · ตัวอย่าง: "พนักงานรายเดือน ทำงานครบ 1 ปี → พักผ่อนประจำปี 6 วัน/ปี"</p>
        <ul class="hrlv-hint-list">
          <li>ประเภทลาที่ <strong>ไม่มีกฎเลย = ลาได้ไม่จำกัดวัน</strong></li>
          <li>ประเภทลาที่ <strong>มีกฎแล้ว แต่พนักงานยังไม่ครบอายุงานตามกฎ = ได้ 0 วัน</strong> (ควรมีกฎ "ไม่จำกัดอายุงาน" ไว้ถ้าให้สิทธิ์ตั้งแต่วันแรก)</li>
          <li>นับอายุงานถึง <strong>วันแรกที่ลา</strong> · ถ้ามีหลายกฎที่เข้าเงื่อนไข ใช้กฎที่ต้องทำงานครบนานที่สุด</li>
        </ul>
        ${rules.length ? rows : emptyBlock("ยังไม่มีกฎสิทธิ์ ทุกประเภทลาไม่จำกัดวัน")}</section>
      <section class="card" id="hrlv-rule-card" aria-labelledby="hrlv-rule-form-title"><h2 id="hrlv-rule-form-title">เพิ่มหรือแก้กฎสิทธิ์</h2>
        <form id="hrlv-rule-form" novalidate>
          <input type="hidden" name="id" value="">
          <div class="form-grid">
            <div class="field" data-field="leave_type_id"><label for="hrlv-rule-type">ประเภทลา (ลา+) ${REQUIRED}</label><select class="select" id="hrlv-rule-type" name="leave_type_id">${selectOptions(plusTypes, "เลือกประเภทลา")}</select></div>
            <div class="field" data-field="employment_type"><label for="hrlv-rule-emp">ใช้กับพนักงาน</label><select class="select" id="hrlv-rule-emp" name="employment_type"><option value="">ทุกคน (รายเดือนและรายวัน)</option>${model.EMPLOYMENT_TYPES.map((item) => `<option value="${esc(item.value)}">${esc(item.label)}</option>`).join("")}</select></div>
            <div class="field hrlv-service-field"><span class="hrlv-service-label" id="hrlv-service-label">ต้องทำงานครบ</span>
              <div class="hrlv-service-inputs" role="group" aria-labelledby="hrlv-service-label">
                <div data-field="service_years"><label class="sr-only" for="hrlv-rule-years">จำนวนปี</label><input class="input" id="hrlv-rule-years" name="service_years" inputmode="numeric" value="0" maxlength="2"> <span>ปี</span></div>
                <div data-field="service_months"><label class="sr-only" for="hrlv-rule-months">จำนวนเดือน</label><input class="input" id="hrlv-rule-months" name="service_months" inputmode="numeric" value="0" maxlength="2"> <span>เดือน</span></div>
              </div><small>ใส่ 0 ปี 0 เดือน = ไม่จำกัดอายุงาน (ได้สิทธิ์ตั้งแต่วันแรก)</small></div>
            <div class="field" data-field="days_per_year"><label for="hrlv-rule-days">จำนวนวันต่อปี ${REQUIRED}</label><input class="input" id="hrlv-rule-days" name="days_per_year" inputmode="decimal" maxlength="6"></div>
          </div>
          <p class="hrlv-rule-preview" id="hrlv-rule-preview" role="status" hidden></p>
          <div class="form-message warning" id="hrlv-rule-warning" role="status" hidden></div>
          <div class="form-actions"><button type="button" class="btn secondary" id="hrlv-rule-reset">ล้างฟอร์ม</button><button type="submit" class="btn is-primary">บันทึกกฎสิทธิ์</button></div>
        </form></section></div>`;
  }

  // ปรับสิทธิ์รายคน: เลือกพนักงาน → ประวัติการปรับ + ยอดปัจจุบัน + ฟอร์มปรับ (เหตุผลบังคับ เพิ่มได้อย่างเดียว)
  function overridesPart({ employees, employeeId = "", year, years, types, overrides = [], balance = null }) {
    const plusTypes = model.groupLeaveTypes(types).plus.map((type) => ({ value: String(type.id), label: type.name_th }));
    const picker = `<form class="hrlv-filter" id="hrlv-override-pick" novalidate>
      <div class="field"><label for="hrlv-o-employee">พนักงาน</label><select class="select" id="hrlv-o-employee" name="employee"><option value="">เลือกพนักงาน</option>${employees.map((item) => `<option value="${esc(item.value)}"${item.value === employeeId ? " selected" : ""}>${esc(item.label)}</option>`).join("")}</select></div>
      <div class="field"><label for="hrlv-o-year">ปี</label><select class="select" id="hrlv-o-year" name="year">${years.map((item) => `<option value="${esc(item.value)}"${String(item.value) === String(year) ? " selected" : ""}>${esc(item.label)}</option>`).join("")}</select></div>
      <div class="form-actions"><button type="submit" class="btn is-primary">ดูสิทธิ์</button></div></form>`;
    if (!employeeId) return `<section class="card" aria-labelledby="hrlv-overrides-title"><h2 id="hrlv-overrides-title">ปรับสิทธิ์รายคน</h2><p class="muted small">เลือกพนักงานเพื่อดูสิทธิ์ปัจจุบันและประวัติการปรับ</p>${picker}</section>`;
    const history = overrides.length ? table({
      label: "ประวัติการปรับสิทธิ์",
      columns: [
        { key: "type", label: "ประเภทลา", role: "subject" },
        { key: "days", label: "วัน" },
        { key: "reason", label: "เหตุผล" },
        { key: "by", label: "โดย / เมื่อ" },
      ],
      rows: overrides.map((item) => ({
        className: item.is_current ? "is-current" : "is-old",
        cells: {
          type: `<strong class="register-title">${esc(item.leave_type_name)}</strong>${subText(`ปี ${model.yearLabel(item.year)}${item.is_current ? " · ค่าปัจจุบัน" : " · ถูกแทนที่แล้ว"}`)}`,
          days: esc(String(Number(item.days))),
          reason: esc(item.reason ?? ""),
          by: `${esc(item.created_by_name ?? "")}<span class="register-sub">${esc(model.formatDateTime(item.created_at))}</span>`,
        },
      })),
    }) : emptyBlock("ยังไม่เคยปรับสิทธิ์ของพนักงานคนนี้ในปีนี้");
    return `<div class="stack">
      <section class="card" aria-labelledby="hrlv-overrides-title"><h2 id="hrlv-overrides-title">ปรับสิทธิ์รายคน</h2>${picker}</section>
      ${balanceCard(balance, { title: "สิทธิ์ปัจจุบัน" })}
      <section class="card"><h2>ประวัติการปรับสิทธิ์ (เพิ่มได้อย่างเดียว)</h2>${history}</section>
      <section class="card" id="hrlv-override-card" aria-labelledby="hrlv-override-form-title"><h2 id="hrlv-override-form-title">ปรับสิทธิ์</h2>
        <form id="hrlv-override-form" novalidate>
          <input type="hidden" name="employee_id" value="${esc(employeeId)}"><input type="hidden" name="year" value="${esc(year)}">
          <div class="form-grid">
            <div class="field" data-field="leave_type_id"><label for="hrlv-override-type">ประเภทลา (ลา+) ${REQUIRED}</label><select class="select" id="hrlv-override-type" name="leave_type_id">${selectOptions(plusTypes, "เลือกประเภทลา")}</select></div>
            <div class="field" data-field="days"><label for="hrlv-override-days">สิทธิ์ใหม่ทั้งปี (วัน) ${REQUIRED}</label><input class="input" id="hrlv-override-days" name="days" inputmode="decimal" maxlength="6"><small>ใช้แทนค่าจากกฎสิทธิ์ของปี ${esc(model.yearLabel(year))} เฉพาะพนักงานคนนี้</small></div>
            <div class="field" data-field="reason"><label for="hrlv-override-reason">เหตุผล ${REQUIRED}</label><input class="input" id="hrlv-override-reason" name="reason" maxlength="${model.MAX_REASON}" autocomplete="off"></div>
          </div>
          <p class="muted small">HR ปรับสิทธิ์ของตัวเองไม่ได้ถ้ามี HR คนอื่น · ทุกการปรับบันทึกในประวัติที่ลบไม่ได้</p>
          <div class="form-actions"><button type="submit" class="btn is-primary">บันทึกการปรับสิทธิ์</button></div>
        </form></section></div>`;
  }

  // รายชื่อ HR: เพิ่ม/ถอดด้วยรหัสพนักงาน (แก้ของตัวเองไม่ได้ ต้องเหลือ ≥ 1 คน)
  function staffPart({ staff, myEmployeeNo = "", isTest = false, candidates = [] }) {
    const rows = table({
      label: "รายชื่อ HR",
      columns: [{ key: "who", label: "พนักงาน", role: "subject" }, { key: "act", label: "จัดการ" }],
      rows: staff.map((row) => {
        const mine = myEmployeeNo && row.employee_no === myEmployeeNo;
        const disabled = mine || isTest ? ` disabled title="${esc(isTest ? "ตั้งรายชื่อ HR ในโหมดทดสอบไม่ได้" : "แก้สิทธิ์ของตัวเองไม่ได้")}"` : "";
        return { cells: {
          who: `<strong class="register-title">${esc(row.full_name)}</strong>${subText([row.employee_no, row.department_name, row.is_active ? "" : "ปิดใช้งานแล้ว"].filter(Boolean).join(" · "))}`,
          act: `<button type="button" class="btn danger small" data-staff-remove="${esc(row.employee_no)}"${disabled}>ถอนสิทธิ์ HR</button>`,
        } };
      }),
    });
    const picker = candidates.length
      ? `<select class="select" id="hrlv-staff-no" name="employee_no"${isTest ? " disabled" : ""}><option value="">ค้นหาด้วยรหัสหรือชื่อ</option>${candidates.map((option) => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join("")}</select>`
      : `<input class="input" id="hrlv-staff-no" name="employee_no" maxlength="20" autocomplete="off"${isTest ? " disabled" : ""}>`;
    return `<div class="stack">
      <section class="card" aria-labelledby="hrlv-staff-title"><h2 id="hrlv-staff-title">รายชื่อ HR</h2>${staff.length ? rows : emptyBlock("ยังไม่มีรายชื่อ HR")}</section>
      <section class="card" aria-labelledby="hrlv-staff-form-title"><h2 id="hrlv-staff-form-title">เพิ่ม HR</h2>
        ${isTest ? '<p class="muted small">ตั้งรายชื่อ HR ในโหมดทดสอบไม่ได้ (ใช้ได้เฉพาะระบบจริง · persona ทดสอบมี HR ให้แล้ว)</p>' : ""}
        <form id="hrlv-staff-form" novalidate><div class="field" data-field="employee_no"><label for="hrlv-staff-no">พนักงาน</label>${picker}</div>
          <div class="form-actions"><button type="submit" class="btn is-primary"${isTest ? " disabled" : ""}>เพิ่มเป็น HR</button></div></form></section></div>`;
  }

  // รหัสฟอร์ม/Rev + เลขที่เอกสารถัดไป · counter = app_hrlv_get_doc_counter · settings = app_hrlv_get_settings
  function formPart({ settings, counter }) {
    const counterCard = counter ? `<section class="card itwo-counter" aria-labelledby="hrlv-counter-title"><h2 id="hrlv-counter-title">เลขที่เอกสารถัดไป</h2>
      <p class="itwo-counter-no"><span class="request-no">${esc(counter.next_doc_no)}</span></p>
      <form id="hrlv-counter-form" novalidate>
        <div class="field" data-field="next_seq"><label for="hrlv-next-seq">ตั้งเลขถัดไปเป็น</label><input class="input" id="hrlv-next-seq" name="next_seq" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="${esc(String(counter.next_seq + 1))}"><small>ตั้งได้เฉพาะเดินหน้า ถอยหลังหรือซ้ำเลขที่ใช้แล้วไม่ได้ และมีบันทึกการตั้งเลขที่ลบไม่ได้ · เลขที่เอกสารออกจากฐานข้อมูลเสมอ</small></div>
        <div class="form-actions"><button type="submit" class="btn is-primary">ตั้งเลขถัดไป</button></div>
      </form></section>` : "";
    return `<div class="stack">
      <section class="card" aria-labelledby="hrlv-form-title"><h2 id="hrlv-form-title">รหัสฟอร์มบนใบพิมพ์</h2>
        <form id="hrlv-settings-form" novalidate>
          <div class="form-grid">
            <div class="field" data-field="form_code"><label for="hrlv-form-code">รหัสฟอร์ม ${REQUIRED}</label><input class="input" id="hrlv-form-code" name="form_code" maxlength="30" value="${esc(settings?.form_code ?? "")}" autocomplete="off"></div>
            <div class="field" data-field="form_rev"><label for="hrlv-form-rev">ฉบับแก้ไข (Rev.) ${REQUIRED}</label><input class="input" id="hrlv-form-rev" name="form_rev" maxlength="30" value="${esc(settings?.form_rev ?? "")}" autocomplete="off"></div>
          </div>
          <div class="form-actions"><button type="submit" class="btn is-primary">บันทึกรหัสฟอร์ม</button></div>
        </form></section>
      ${counterCard}</div>`;
  }

  const purgeRow = () => '<div class="itwo-purge"><button type="button" class="btn danger small" id="hrlv-purge">ล้างข้อมูลใบลาทดสอบ</button></div>';

  const api = {
    head, newButton, tabs, subNav, page, errorCard, sandboxNote, payTag, statusBadge, evidenceBadge, balanceCard, ownPrintCard, mineList, approvalsList, hrFilters, hrAllList, evidenceList, behalfButton, ledgerPart,
    leaveForm, previewPanel, offerBox, confirmText, detailHead, detailPage, actionsCard, approvalsCard, evidenceCard, filesCard, historyCard, reclassifyFormCard, evidenceFormCard, attachFormCard,
    profilesPart, profileRow, profileSummary, pasteReview, pasteResult, typesPart, rulesPart, overridesPart, staffPart, formPart, purgeRow,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_HRLV_PAGES = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
