// ใบแจ้งซ่อมคอมพิวเตอร์ (itrp) — HTML ของหน้าต่าง ๆ เป็นสตริงล้วน ไม่มี DOM/Supabase (เทสต์ที่ scripts/tests/itrp-pages.test.mjs)
// การเชื่อมต่อ (เรียก RPC ผูกปุ่ม กล่องยืนยัน) อยู่ที่ modules/module-itrp.js · ข้อมูลล้วน/กติกาอยู่ที่ modules/itrp-model.js
// คัดโครงจากใบสั่งงาน IT (itwo-pages.js) แล้วปรับฟิลด์: ไม่มีวันที่ต้องการงาน/ออเดอร์/ส่วนสิทธิ์ · มีฟอร์มส่งงาน (บันทึกการซ่อม + ตารางอะไหล่) และใบพิมพ์ตามฟอร์มกระดาษ "ใบแจ้งซ่อมคอมพิวเตอร์"
//
// หน้าตาใช้คอมโพเนนต์เดิมของ Pilot: หัวโมดูล .request-module-header (data-module = PALETTE ของโมดูลนี้) · แท็บ .view-tabs · ตาราง .register-table
// (ผ่าน registerTableHtml ของ app.js ซึ่งมีเรียงคอลัมน์และการ์ดบนมือถือในตัว) · ไทม์ไลน์ .timeline · .definition-grid · ฟอร์มทีละขั้นของ MNP_FORM_STEPS
// ไฟล์นี้โหลดก่อน app.js: helper ของ app.js (registerTableHtml ฯลฯ) อ้างตอนวาดหน้าเท่านั้น ในเทสต์ Node ถอยไปใช้ตัวสำรองที่เรียบกว่า
(function (root) {
  "use strict";

  const model = root.MNP_ITRP_MODEL;
  const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const iconOf = (name) => root.MNP_UI_ICONS?.icon(name) ?? "";
  // วันหยุดบริษัทที่ module-itrp.js โหลดไว้ก่อนวาดหน้า (เวลาซ่อมนับเฉพาะเวลาทำงาน)
  const holidays = () => root.MNP_WORKING_TIME?.holidays?.() ?? [];
  const REQUIRED = '<span class="field-required office-required"><span aria-hidden="true">*จำเป็น</span><span class="sr-only">(จำเป็น)</span></span>';
  const PALETTE = "itrp";
  const TITLE = "ใบแจ้งซ่อม";
  const FORM_TITLE = "ใบแจ้งซ่อมคอมพิวเตอร์";

  /* ---------- ตัวช่วยร่วม ---------- */
  // ตารางรายการ: ใช้ registerTableHtml ของ app.js ถ้ามี (เรียงคอลัมน์ + การ์ดมือถือ) ไม่มี (เทสต์) ใช้ตารางเรียบ ๆ ชุด class เดียวกัน
  function table({ label, columns, rows }) {
    if (typeof registerTableHtml === "function") return registerTableHtml({ label, columns, rows });
    const head = columns.map((column) => `<th scope="col">${esc(column.label)}</th>`).join("");
    const body = rows.map((row) => `<tr>${columns.map((column) => `<td class="register-${column.role ?? "meta"}" data-label="${esc(column.label)}">${row.cells[column.key] || "—"}</td>`).join("")}</tr>`).join("");
    return `<div class="register-wrap"><table class="register-table" aria-label="${esc(label)}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  const emptyBlock = (text, hint = "") => (typeof emptyState === "function"
    ? emptyState(text, { hint })
    : `<div class="empty"><p>${esc(text)}</p>${hint ? `<small>${esc(hint)}</small>` : ""}</div>`);
  const noLink = (docNo, href) => `<a class="request-no register-no-link" href="${esc(href)}">${esc(docNo)}</a>`;
  const subText = (text) => `<span class="register-sub" title="${esc(text)}">${esc(text)}</span>`;
  const subjectCell = (main, href, secondary) => `<a class="register-title" href="${esc(href)}">${esc(main)}</a>${secondary ? subText(secondary) : ""}`;
  const testTag = (isTest) => (isTest ? '<span class="badge itrp-test-tag" title="ข้อมูลทดสอบ แยกจากระบบจริง">ทดสอบ</span>' : "");
  const urgentTag = (urgent) => (urgent ? '<span class="badge urgent-flag">ด่วน</span>' : "");
  // row = แถวของรายการ (ใช้ใส่ title ของป้าย "รอผู้แจ้งตอบ": ใครถาม ตอบแล้วใบกลับไปที่ไหน)
  const statusBadge = (status, mine = false, row = null) => {
    const title = row ? model.infoBadgeTitle({ ...row, status }, mine) : "";
    return `<span class="badge ${esc(model.statusBadgeClass(status))}"${title ? ` title="${esc(title)}"` : ""}>${esc(mine ? model.myStatusLabel(status) : model.statusLabel(status))}</span>`;
  };
  // เรื่องของแถวในรายการ: เครื่องที่แจ้ง (รหัส · ชื่อ) เป็นหัวเรื่อง · ใต้เรื่องคือประเภทคำขอ + อาการเสียย่อ (ผู้แจ้ง/แผนกต่อท้ายในหน้าที่คนอื่นเป็นคนดู)
  const subjectOf = (row) => model.clip(model.deviceText(row), 90);
  const subjectNote = (row, ...more) => [model.requestKindText(row.request_kind, row.request_kind_note), model.clip(row.symptom, 80), ...more].filter(Boolean).join(" · ");
  // ป้ายงานแก้ไข "แก้ไขครั้งที่ N · กำหนด วว/ดด/ปปปป" (ไม่เคยขอแก้ไข = ไม่มีป้าย)
  const reworkBadge = (roundNo, dueDate) => {
    const text = model.reworkTag(roundNo, dueDate);
    return text ? `<span class="badge itrp-rework-tag">${esc(text)}</span>` : "";
  };
  const orderHref = (id) => model.repairUrl("order", { id });

  /* ---------- หัวหน้า ---------- */
  // ชื่อโมดูลเป็น h1 ที่นี่ที่เดียว · isTest = ผู้ใช้อยู่ในโหมดทดสอบ (ข้อมูลของหน้านี้เป็นข้อมูลทดสอบทั้งหมด)
  function head({ title = TITLE, back = { href: "#/office?module=it-support", label: "‹ ไอทีซัพพอร์ต (IT)" }, actions = "", isTest = false } = {}) {
    return `${back ? `<a class="request-back-link" href="${esc(back.href)}">${esc(back.label)}</a>` : ""}
      <div class="page-heading request-module-header itrp-head" data-module="${PALETTE}">
        <div class="request-module-title"><span class="type-card-badge">${iconOf("monitor")}</span><h1>${esc(title)}</h1>${testTag(isTest)}</div>
        ${actions ? `<div class="request-create-entry">${actions}</div>` : ""}
      </div>`;
  }
  const newButton = () => `<a class="btn" id="itrp-new" href="${esc(model.repairUrl("new"))}"><span class="plus-icon" aria-hidden="true"></span> แจ้งซ่อมใหม่</a>`;

  // แท็บตามสิทธิ์ · counts = { mine, approvals, it } ตัวเลขบนแท็บ (ไม่ระบุ/นับไม่ได้ = ไม่แสดง)
  // mine = ใบที่ IT ส่งงานแล้วรอผู้แจ้ง (คุณ) ยืนยัน/ขอแก้ไข + ใบที่มีคนถามมารอคุณตอบ · counts.mineParts = { confirm, answer } บอกว่ารออะไร (ไม่ส่ง = รอยืนยัน)
  const COUNT_NOTES = Object.freeze({ mine: " ที่รอคุณยืนยัน", approvals: " ที่รออนุมัติ", it: " ที่ต้องดำเนินการ" });
  function tabs(role, active, counts = {}) {
    const items = model.visibleTabs(role).map((tab) => {
      const count = counts[tab.key];
      const note = tab.key === "mine" && counts.mineParts ? model.mineWaitingNote(counts.mineParts) : COUNT_NOTES[tab.key] ?? "";
      const badge = Number.isFinite(count) && count > 0 ? ` <span class="itrp-tab-count" aria-label="${count} รายการ${esc(note)}" title="${count} รายการ${esc(note)}">${count > 99 ? "99+" : count}</span>` : "";
      return `<a class="view-tab${tab.key === active ? " active" : ""}"${tab.key === active ? ' aria-current="page"' : ""} href="${esc(model.tabUrl(tab.key, role))}">${esc(tab.label)}${badge}</a>`;
    });
    // ผู้ใช้ที่มีแท็บเดียว (พนักงานทั่วไป) ไม่มีแถบแท็บ ยกเว้นมีใบรอคุณยืนยัน/รอคุณตอบ: ต้องเห็นตัวเลขว่างานกลับมาหาตัวเอง
    return items.length > 1 || counts.mine > 0 ? `<nav class="view-tabs" aria-label="หมวดใบแจ้งซ่อม">${items.join("")}</nav>` : "";
  }

  // ครอบทั้งหน้าด้วยจานสีของโมดูล + ข้อความข้อผิดพลาดของหน้า (ข้อความเดียว อยู่เหนือเนื้อหา)
  // เลขเวอร์ชันของโมดูลท้ายหน้า ชิดขวา (ไม่พิมพ์ลงใบ A4) · วันที่ปล่อยอยู่ใน title ไม่เป็นข้อความถาวร
  const versionTag = () => `<p class="itrp-version no-print" title="${FORM_TITLE} เวอร์ชัน ${esc(model.MODULE_VERSION)} · อัปเดต ${esc(model.formatDate(model.VERSION_DATE))}">V${esc(model.MODULE_VERSION)}</p>`;
  // แถบ "กำลังพัฒนา" บนสุดของทุกหน้า (ผูกกับธง IN_DEVELOPMENT ใน itrp-model.js) · ใช้ .rf-callout.is-warn เดิมของแอป · ไม่ขวางการใช้งาน และไม่พิมพ์ลงกระดาษ
  const DEV_NOTICE = "ระบบใบแจ้งซ่อมคอมพิวเตอร์กำลังพัฒนาและทดสอบ ยังไม่เปิดใช้งานจริง";
  const devNotice = () => (model.IN_DEVELOPMENT ? `<p class="rf-callout is-warn itrp-dev-notice no-print" role="status">${DEV_NOTICE}</p>` : "");
  // showDevNotice: false = หน้าพิมพ์ (ใบ A4 ไม่มีแถบนี้)
  const page = (inner, { showDevNotice = true } = {}) => `<div class="itrp-page" data-module="${PALETTE}">${showDevNotice ? devNotice() : ""}${inner}${versionTag()}</div>`;
  const errorCard = (message, { retry = true } = {}) => `<section class="card"><div class="form-message error" role="alert">${esc(message)}</div>${retry ? '<button class="btn secondary" type="button" id="itrp-retry">ลองอีกครั้ง</button>' : ""}</section>`;

  /* ---------- รายการ: ใบของฉัน / รออนุมัติ / งาน IT ---------- */
  function mineList(rows) {
    if (!rows.length) return `<section class="card">${emptyBlock("ยังไม่มีใบแจ้งซ่อมที่คุณแจ้ง", "กด \"แจ้งซ่อมใหม่\" เพื่อสร้างใบแจ้งซ่อมคอมพิวเตอร์")}</section>`;
    return table({
      label: "ใบแจ้งซ่อมของฉัน",
      columns: [
        { key: "no", label: "เลขที่", role: "no" },
        { key: "subject", label: "เครื่อง", role: "subject" },
        { key: "created", label: "แจ้งเมื่อ", sorted: "descending" },
        { key: "status", label: "สถานะ", role: "status" },
      ],
      rows: rows.map((row) => ({
        className: `status-${row.status}`,
        sort: { created: row.created_at ?? "" },
        cells: {
          no: noLink(row.doc_no, orderHref(row.id)),
          subject: subjectCell(subjectOf(row), orderHref(row.id), subjectNote(row)),
          created: esc(model.formatDateTime(row.created_at)),
          status: `<span class="register-badges">${statusBadge(row.status, true, row)}${urgentTag(row.is_urgent)}${reworkBadge(row.rework_round, row.rework_due_date)}</span>`,
        },
      })),
    });
  }

  // รออนุมัติ: ใบที่ "รอคุณ" เป็นตารางหลัก · ใบที่ถามผู้แจ้งไปแล้วและรอผู้แจ้งตอบ (need_info) แยกเป็นกลุ่มของตัวเอง (ไม่ใช่งานที่ต้องกดอนุมัติ ไม่นับบนแท็บ)
  function approvalsList(rows) {
    if (!rows.length) return `<section class="card">${emptyBlock("ไม่มีใบแจ้งซ่อมที่รออนุมัติจากคุณ")}</section>`;
    const waiting = rows.filter((row) => row.status !== "need_info");
    const asked = rows.filter((row) => row.status === "need_info");
    const build = (label, statusHeading, items) => table({
      label,
      columns: [
        { key: "no", label: "เลขที่", role: "no" },
        { key: "subject", label: "เครื่อง", role: "subject" },
        { key: "created", label: "แจ้งเมื่อ", sorted: "descending" },
        { key: "status", label: statusHeading, role: "status" },
      ],
      rows: items.map((row) => ({
        className: `status-${row.status}`,
        sort: { created: row.created_at ?? "" },
        cells: {
          no: noLink(row.doc_no, orderHref(row.id)),
          subject: subjectCell(subjectOf(row), orderHref(row.id), subjectNote(row, row.requester_name, row.department_name)),
          created: esc(model.formatDateTime(row.created_at)),
          status: `<span class="register-badges">${row.status === "need_info" ? statusBadge(row.status, false, row) : `<span class="badge pending_approval">${esc(model.pendingStepLabel(row.pending_step))}</span>`}${urgentTag(row.is_urgent)}</span>`,
        },
      })),
    });
    const waitingTable = waiting.length ? build("ใบแจ้งซ่อมที่รอคุณอนุมัติ", "รอคุณ", waiting) : "";
    if (!asked.length) return waitingTable;
    const askedLabel = model.statusLabel("need_info");
    return `<div class="stack">
      ${waitingTable || `<section class="card">${emptyBlock("ไม่มีใบแจ้งซ่อมที่รออนุมัติจากคุณ")}</section>`}
      <section class="card detail-section itrp-group" data-group="awaiting_info" aria-labelledby="itrp-g-awaiting-info"><h2 id="itrp-g-awaiting-info">${esc(askedLabel)} <span class="detail-section-count">${asked.length}</span></h2>${build(askedLabel, "สถานะ", asked)}</section>
    </div>`;
  }

  // งาน IT แยกตามสถานะ งานด่วนอยู่บนสุดของแต่ละกลุ่ม · กลุ่ม "จบแล้ว" พับไว้ (ไม่ใช่งานที่ต้องลงมือ)
  function itList(rows) {
    if (!rows.length) return `<section class="card">${emptyBlock("ยังไม่มีใบแจ้งซ่อม")}</section>`;
    const groups = model.groupItOrders(rows);
    const sections = model.IT_GROUPS.filter((group) => groups[group.key].length).map((group) => {
      const items = groups[group.key];
      const closed = group.key === "closed";
      const content = table({
        label: group.label,
        columns: [
          { key: "no", label: "เลขที่", role: "no" },
          { key: "subject", label: "เครื่อง", role: "subject" },
          { key: "approval", label: "อนุมัติ" },
          { key: "status", label: "สถานะ", role: "status" },
        ],
        rows: items.map((row) => ({
          className: `status-${row.status}`,
          cells: {
            no: noLink(row.doc_no, orderHref(row.id)),
            subject: subjectCell(subjectOf(row), orderHref(row.id), subjectNote(row, row.requester_full_name, row.department_name)),
            approval: model.itApprovalProgress(row).map((step) => `<span class="itrp-step${step.done ? " is-done" : ""}">${step.done ? "✓" : "○"} ${esc(step.label)}</span>`).join(""),
            status: `<span class="register-badges">${statusBadge(row.status, false, row)}${urgentTag(row.is_urgent)}${reworkBadge(row.rework_round, row.rework_due_date)}</span>`,
          },
        })),
      });
      const title = `${esc(group.label)} <span class="detail-section-count">${items.length}</span>`;
      return closed
        ? `<details class="card detail-section itrp-group" data-group="${group.key}"><summary><h2>${title}</h2></summary>${content}</details>`
        : `<section class="card detail-section itrp-group" data-group="${group.key}" aria-labelledby="itrp-g-${group.key}"><h2 id="itrp-g-${group.key}">${title}</h2>${content}</section>`;
    });
    return `<div class="stack">${sections.join("")}</div>`;
  }

  /* ---------- ฟอร์มแจ้งซ่อมใหม่ (MNP_FORM_STEPS: 2 ขั้น + ทบทวน) ---------- */
  function choiceGroup({ name, legend, options, value, required = false, field }) {
    return `<fieldset class="field" data-field="${field ?? name}">
      <legend>${esc(legend)} ${required ? REQUIRED : ""}</legend>
      <div class="itrp-choices" data-invalid-target role="radiogroup" aria-label="${esc(legend)}">${options.map((option) => `<label class="itrp-choice"><input type="radio" name="${name}" value="${esc(option.value)}"${option.value === value ? " checked" : ""}> <span>${esc(option.label)}</span></label>`).join("")}</div>
    </fieldset>`;
  }

  // ช่องเลือกไฟล์: ปุ่มเดียวกับฟอร์มอื่นของ Pilot · modules/attachment-image.js ดักช่องไฟล์ทุกช่องทั้งหน้า (แปลงรูป HEIC/รูปใหญ่เป็น JPG ตรวจจำนวนและขนาด)
  // ช่องนี้ใส่ data-attachment-limit="per-file" = เพดานไฟล์ละ 20 MB (ไม่รวมกัน) ตรงกับ bucket/RPC ของใบแจ้งซ่อม ส่วนโมดูลอื่นยังใช้เพดานรวม 20 MB เหมือนเดิม
  // และ attachment-preview.js วาดรายการไฟล์ที่เลือกใต้ช่อง (มีปุ่ม × ลบออกจากรายการได้) จึงไม่ต้องเขียนรายการเองที่นี่
  const fileField = ({ id, field, label = "ไฟล์แนบ", hidden = false }) => `<div class="field itrp-file-field" data-field="${esc(field)}" id="${esc(id)}-field"${hidden ? " hidden" : ""}>
        <span class="field-label">${esc(label)}</span>
        <label class="btn secondary file-pick" for="${esc(id)}" title="${esc(model.FILE_HINT)}">${iconOf("camera")} ถ่ายรูป / เลือกไฟล์</label>
        <input class="file-pick-input" id="${esc(id)}" name="${esc(id)}" type="file" multiple data-attachment-limit="per-file" data-attachment-accumulate accept="${esc(model.FILE_ACCEPT)}">
        <small>${esc(model.FILE_HINT)}</small>
      </div>`;

  /* ---------- ส่วนเลือกอุปกรณ์จากทะเบียน (ฟอร์มแจ้งซ่อมขั้นที่ 2) ---------- */
  // state = { host (เครื่องที่ค้นพบ หรือ null), picks, lookup: "idle" | "loading" | "notfound" | "error", message }
  // ส่วนบนสุด (ช่องรหัส ปุ่มค้นหา) วาดครั้งเดียว · สถานะผลค้นหา (#itrp-host-status) กับรายการชนิดอุปกรณ์ (#itrp-pick-body) วาดใหม่ตามสถานะ
  // แยกกันเพื่อไม่ให้ปุ่ม/ช่องที่ผู้ใช้กำลังกดถูกแทนที่กลางการกด (บนมือถือ blur ของช่องรหัสเกิดก่อน click)
  function hostStatus(state = {}) {
    if (state.lookup === "loading") return `<p class="muted small itrp-host-note" role="status">กำลังค้นหา…</p>`;
    if (state.host) {
      const rest = model.hostConfirmText(state.host).slice(String(state.host.code).length); // " · ชื่อ/รุ่น · ผู้ใช้ …" (ข้อความเริ่มด้วยรหัสเสมอ)
      return `<div class="itrp-host-card" role="status"><strong>${esc(state.host.code)}</strong>${rest ? `<span>${esc(rest)}</span>` : ""}</div>
        <p class="muted small itrp-host-note">ตรวจว่าเป็นเครื่องของคุณ ถ้าไม่ใช่ให้แก้รหัสแล้วกด "ค้นหา" ใหม่</p>`;
    }
    if (state.lookup === "notfound") return `<p class="field-error itrp-host-note" role="alert">ไม่พบรหัสนี้ในทะเบียน กรุณาตรวจรหัสที่ติดบนเครื่อง หรือติดต่อ IT</p>`;
    if (state.lookup === "error") {
      // ข้อความไทยจากฐานข้อมูล (เช่น บัญชีไม่พร้อมใช้งาน) แสดงตามนั้น · ไม่มี = ค้นไม่ถึง (เน็ตหลุด)
      if (state.message) return `<p class="field-error itrp-host-note" role="alert">${esc(state.message)}</p>`;
      return `<p class="field-error itrp-host-note" role="alert">ค้นหาไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกด "ค้นหา" อีกครั้ง</p>`;
    }
    return "";
  }
  // แถวหนึ่งของชนิดที่ติ๊ก · index = ตำแหน่งใน picks · showUse = มีหลายแถวในชนิดเดียวกัน (ให้ติ๊กตัวที่เสีย) · canRemove = แถวที่ผู้แจ้งเพิ่มเอง
  function pickRow(row, index, { showUse, label }) {
    const isOther = row.type_code === "OTHER";
    return `<li class="itrp-pick-row" data-pick-row="${index}">
        ${showUse ? `<label class="itrp-pick-use"><input type="checkbox" data-pick-use="${index}"${row.on ? " checked" : ""} aria-label="${esc(label)} ${esc(row.code || "ไม่ระบุรหัส")} มีปัญหา"></label>` : ""}
        <div class="itrp-pick-fields">
          ${isOther ? `<input class="input" data-pick-note="${index}" maxlength="${model.MAX_NOTE}" autocomplete="off" placeholder="ระบุอุปกรณ์ *จำเป็น เช่น เครื่องสแกน" aria-label="ระบุอุปกรณ์อื่นๆ" value="${esc(row.note)}">` : ""}
          <input class="input itrp-pick-code" data-pick-code="${index}" list="itrp-pick-codes-${esc(row.type_code)}" maxlength="${model.MAX_DEVICE_CODE}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="รหัส (ไม่ทราบเว้นว่างได้)" aria-label="รหัส ${esc(label)}" value="${esc(row.code)}">
          ${row.meta ? `<small class="muted itrp-pick-meta">${esc(row.meta)}</small>` : ""}
        </div>
        ${row.added ? `<button type="button" class="btn secondary small" data-pick-remove="${index}" aria-label="ลบรายการ ${esc(label)}">ลบ</button>` : ""}
      </li>`;
  }
  function pickTypes(state = {}) {
    const picks = Array.isArray(state.picks) ? state.picks : [];
    if (!state.host) {
      return `<p class="muted small itrp-pick-gate">ค้นหารหัสเครื่องคอมของคุณก่อน แล้วจึงเลือกอุปกรณ์ที่มีปัญหาได้</p>`;
    }
    return model.PICK_TYPES.map((type) => {
      const rows = model.rowsOfKey(picks, type.key);
      const on = rows.length > 0;
      const first = on ? rows[0].row : null;
      const label = first ? model.requestDeviceLabel(first.type_code) : type.label;
      const registered = (state.host?.devices ?? []).filter((device) => device.type_code === type.key);
      const options = registered.map((device) => `<option value="${esc(device.code)}" label="${esc([device.name, device.model].filter(Boolean).join(" · "))}"></option>`).join("");
      const hint = on && !registered.length && type.key !== "COMPUTER" && type.key !== "OTHER" ? `<small class="muted">ไม่มีรายการในทะเบียน พิมพ์รหัสเอง ไม่ทราบเว้นว่างได้ IT จะเติมให้</small>` : "";
      const add = on && type.multi ? `<button type="button" class="btn secondary small" data-pick-add="${esc(type.key)}"${model.pickedCount(picks) >= model.MAX_REQUEST_DEVICES ? " disabled" : ""}>+ เพิ่มอีกรายการ</button>` : "";
      return `<div class="itrp-pick-type${on ? " is-on" : ""}" data-pick-type-box="${esc(type.key)}">
        <label class="itrp-choice itrp-pick-head"><input type="checkbox" data-pick-type="${esc(type.key)}"${on ? " checked" : ""}> <span>${esc(type.label)}</span></label>
        ${on ? `${options ? `<datalist id="itrp-pick-codes-${esc(type.key)}">${options}</datalist>` : ""}<ul class="itrp-pick-rows">${rows.map(({ row, index }) => pickRow(row, index, { showUse: rows.length > 1, label })).join("")}</ul>${hint}${add}` : ""}
      </div>`;
    }).join("");
  }
  // ส่วนเลือกอุปกรณ์ทั้งก้อน (วาดตอนเปิดฟอร์ม · state ตั้งต้น/ร่างที่กู้)
  function devicePicker(state = {}, { hostInput = "" } = {}) {
    return `<div class="itrp-picker" id="itrp-picker">
        <div class="field" data-field="host">
          <label for="itrp-host-input">รหัสเครื่องคอมของคุณ</label>
          <div class="itrp-host-row"><input class="input" id="itrp-host-input" name="host_input" maxlength="${model.MAX_ASSET_CODE}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="เช่น COM24" value="${esc(hostInput)}"><button type="button" class="btn secondary" id="itrp-host-search">ค้นหา</button></div>
          <small>รหัสติดอยู่บนตัวเครื่อง เช่น COM24 หรือ NBD01</small>
          <div id="itrp-host-status" aria-live="polite">${hostStatus(state)}</div>
        </div>
        <div class="field" data-field="devices">
          <span class="field-label">อุปกรณ์ที่มีปัญหา (เลือกได้หลายอย่าง) ${REQUIRED}</span>
          <div id="itrp-pick-body">${pickTypes(state)}</div>
        </div>
      </div>`;
  }
  // ช่องแบบเดิม (ใช้เมื่อฐานข้อมูลยังไม่มีฟังก์ชันค้นทะเบียน): รหัสเครื่อง ชื่อเครื่อง ประเภทงานซ่อม
  const legacyMachineFields = () => `<div class="field" data-field="asset_code"><label for="itrp-asset-code">รหัสเครื่องคอมพิวเตอร์ (ไม่บังคับ)</label><input class="input" id="itrp-asset-code" name="asset_code" maxlength="${model.MAX_ASSET_CODE}" autocomplete="off"></div>
          <div class="field" data-field="device_name"><label for="itrp-device-name">ชื่อเครื่องคอมพิวเตอร์ / อุปกรณ์ ${REQUIRED}</label><input class="input" id="itrp-device-name" name="device_name" maxlength="${model.MAX_DEVICE_NAME}" autocomplete="off"></div>
          ${choiceGroup({ name: "repair_target", field: "repair_target", legend: "ประเภทงานซ่อม", options: model.REPAIR_TARGETS, value: "", required: true })}
          <div class="field" data-field="repair_target_note" id="itrp-target-note-field" hidden><label for="itrp-target-note">ระบุประเภทงานซ่อม ${REQUIRED}</label><input class="input" id="itrp-target-note" name="repair_target_note" maxlength="${model.MAX_NOTE}" autocomplete="off"></div>`;

  // requester = { name, department } จาก my_role · ระบบเติมชื่อ/แผนก/วันเวลาให้เอง จึงบอกไว้ครั้งเดียวที่ขั้นแรก
  // picker = true: ขั้นที่ 2 เป็นส่วนเลือกอุปกรณ์จากทะเบียน (state/hostInput = ค่าตั้งต้นหรือร่างที่กู้) · false: ช่องแบบเดิม (ฐานข้อมูลยังไม่มีฟังก์ชันใหม่)
  // ลำดับขั้น: 1 ประเภทคำขอ → 2 เครื่องและอุปกรณ์ → 3 อาการเสีย → 4 ทบทวน
  function orderForm({ requester = null, picker = false, state = {}, hostInput = "" } = {}) {
    const steps = root.MNP_FORM_STEPS;
    const who = requester ? `${esc(requester.name)}${requester.department ? ` · ${esc(requester.department)}` : ""}` : "";
    return `<section class="card form-card" id="itrp-form-card"><div id="itrp-message" role="status"></div>
      <div class="draft-banner" id="itrp-draft" role="region" aria-label="ร่างที่ค้างอยู่" hidden></div>
      <form id="itrp-form" class="stepped-form" novalidate>
        ${steps?.headHtml?.() ?? ""}
        <fieldset class="form-step" data-step="1">
          <legend class="form-step-title">ประเภทคำขอ</legend>
          ${who ? `<p class="muted small itrp-requester">ผู้แจ้ง ${who} · ระบบบันทึกวันและเวลาที่แจ้งให้เอง</p>` : ""}
          ${choiceGroup({ name: "request_kind", field: "request_kind", legend: "ประเภทคำขอ", options: model.REQUEST_KINDS, value: "", required: true })}
          <div class="field" data-field="request_kind_note" id="itrp-kind-note-field" hidden><label for="itrp-kind-note">ระบุประเภทคำขอ ${REQUIRED}</label><input class="input" id="itrp-kind-note" name="request_kind_note" maxlength="${model.MAX_NOTE}" autocomplete="off"></div>
        </fieldset>
        <fieldset class="form-step" data-step="2">
          <legend class="form-step-title">เครื่องที่แจ้งซ่อม</legend>
          ${picker ? devicePicker(state, { hostInput }) : legacyMachineFields()}
        </fieldset>
        <fieldset class="form-step" data-step="3">
          <legend class="form-step-title">อาการเสีย</legend>
          <div class="field" data-field="symptom"><label for="itrp-symptom">ระบุอาการเสีย-ขัดข้องที่เกิดขึ้นเบื้องต้น ${REQUIRED}</label><textarea class="textarea" id="itrp-symptom" name="symptom" rows="5" maxlength="${model.MAX_SYMPTOM}"></textarea><small>บอกให้ชัดว่าเกิดอะไรขึ้น เพื่อให้ IT ไม่ต้องถามซ้ำ (ไม่เกิน ${model.MAX_SYMPTOM.toLocaleString("en-US")} ตัวอักษร)</small></div>
          ${fileField({ id: "itrp-files", field: "attachment_files", label: "แนบรูปหรือไฟล์ (ถ้ามี)" })}
          <div class="field"><label class="itrp-choice itrp-urgent"><input type="checkbox" id="itrp-urgent" name="is_urgent"> <span>งานด่วน</span></label><small>IT เริ่มทำได้ก่อนอนุมัติครบ แต่ผู้จัดการยังต้องอนุมัติตามหลัง และใบจะส่งงานได้เมื่ออนุมัติครบแล้วเท่านั้น</small></div>
        </fieldset>
        <fieldset class="form-step form-step-review" data-step="4">
          <legend class="form-step-title">ทบทวนก่อนส่ง</legend>
          <div id="itrp-review"></div>
        </fieldset>
        ${steps?.actionsHtml?.({ cancelHref: model.repairUrl("mine"), submitLabel: "ส่งใบแจ้งซ่อม" }) ?? ""}
      </form></section>`;
  }
  // รายการไฟล์ที่เลือก "ชื่อ (ขนาด)" คั่นด้วยจุลภาค · files = [{ name, size }]
  const fileListText = (files) => files.map((file) => `${file.name} (${model.formatFileSize(file.size)})`).join(", ");
  // ขั้นทบทวน: ช่องที่ไม่ได้กรอกไม่ขึ้น (รหัสเครื่อง ไฟล์) · values = ค่าในฟอร์ม · files = ไฟล์ที่เลือก
  // picker = true: แสดงเครื่องคอม + อุปกรณ์ที่เลือกแทนช่องรหัส/ชื่อ/ประเภทงานซ่อมแบบเดิม
  function orderReview(values, files = [], { picker = false } = {}) {
    const row = (label, value, wide = false) => (value ? `<div class="definition${wide ? " wide" : ""}"><dt>${esc(label)}</dt><dd${wide ? ' class="review-text"' : ""}>${esc(value)}</dd></div>` : "");
    const attached = files.length ? `${files.length} ไฟล์: ${fileListText(files)}` : "";
    const machine = picker
      ? model.pickerReviewRows(values).map((item) => row(item.label, item.value, true)).join("\n        ")
      : `${row("รหัสเครื่องคอมพิวเตอร์", String(values.asset_code ?? "").trim())}
        ${row("ชื่อเครื่องคอมพิวเตอร์ / อุปกรณ์", String(values.device_name ?? "").trim())}`;
    return `<dl class="definition-grid review-grid">
        ${machine}
        ${row("ประเภทคำขอ", model.requestKindText(values.request_kind, values.request_kind_note))}
        ${picker ? "" : row("ประเภทงานซ่อม", model.repairTargetText(values.repair_target, values.repair_target_note))}
        ${row("ไฟล์แนบ", attached, true)}
        ${row("ความเร่งด่วน", values.is_urgent ? "งานด่วน" : "ปกติ")}
        ${row("อาการเสีย", String(values.symptom ?? "").trim(), true)}
      </dl>
      <p class="muted small">ตรวจแล้วกดส่ง หรือย้อนกลับไปแก้</p>`;
  }

  /* ---------- ความคืบหน้าอัปโหลดไฟล์ (หลังสร้างใบ / ส่งคำขอแก้ไข / ถาม-ตอบ) ---------- */
  // rows = [{ name, size, state: "done" | "working" | "waiting" | "failed", message }] · busy = กำลังอัปโหลดอยู่
  // ใบ/รอบแก้ไขถูกบันทึกไปแล้ว ไฟล์เป็นส่วนเสริม: ล้มไฟล์ไหนลองซ้ำได้ (ภายใน 30 นาทีหลังแจ้ง) ไม่ทำให้ใบหาย
  const UPLOAD_STATE_TEXT = Object.freeze({ done: "แนบแล้ว", working: "กำลังแนบ…", waiting: "รอคิว", failed: "แนบไม่สำเร็จ" });
  function uploadPanel({ heading, intro = "", rows, busy = false, continueLabel = "ไปที่ใบแจ้งซ่อม" }) {
    const done = rows.filter((row) => row.state === "done").length;
    const failed = rows.filter((row) => row.state === "failed").length;
    const summary = busy
      ? `กำลังแนบไฟล์ ${Math.min(done + 1, rows.length)} จาก ${rows.length}`
      : failed ? `แนบไม่สำเร็จ ${failed} จาก ${rows.length} ไฟล์ (แนบแล้ว ${done})` : `แนบครบ ${done} ไฟล์`;
    const items = rows.map((row) => `<li class="itrp-upload-row is-${esc(row.state)}"><span class="itrp-upload-name" title="${esc(row.name)}">${esc(row.name)} <span class="muted small">${esc(model.formatFileSize(row.size))}</span></span><span class="itrp-upload-state">${esc(UPLOAD_STATE_TEXT[row.state] ?? "")}</span>${row.message ? `<span class="itrp-upload-message">${esc(row.message)}</span>` : ""}</li>`).join("");
    return `<section class="itrp-upload" aria-labelledby="itrp-upload-title"${busy ? ' aria-busy="true"' : ""}>
        <h2 id="itrp-upload-title">${esc(heading)}</h2>
        ${intro ? `<p class="muted small">${esc(intro)}</p>` : ""}
        <p class="itrp-upload-summary" role="status">${esc(summary)}</p>
        <ul class="itrp-upload-list">${items}</ul>
        ${busy ? "" : `<div class="form-actions">${failed ? '<button type="button" class="btn is-primary" id="itrp-upload-retry">ลองแนบไฟล์ที่ไม่สำเร็จอีกครั้ง</button>' : ""}<button type="button" class="btn secondary" id="itrp-upload-continue">${esc(continueLabel)}</button></div>`}
      </section>`;
  }

  /* ---------- หน้ารายละเอียด ---------- */
  // ลิงก์รหัสเครื่อง → แดชบอร์ดที่เลือกเครื่องนั้นไว้ (ดูได้ทั้งใบที่ยังซ่อมอยู่และประวัติหลังจบงาน) · เปิดเฉพาะผู้ที่ดูแดชบอร์ดได้:
  // module-itrp.js เรียก setDeviceLinks(code => href) หลังรู้บทบาท · ไม่ตั้ง (หรือ builder คืนค่าว่าง) = ข้อความธรรมดาเหมือนเดิม · ใบพิมพ์ไม่ใช้
  let deviceLinkBuilder = null;
  const setDeviceLinks = (builder) => { deviceLinkBuilder = typeof builder === "function" ? builder : null; };
  const deviceLinkTitle = "ดูแดชบอร์ดของเครื่องนี้";
  function deviceCodeLink(code, { strong = false } = {}) {
    const text = String(code ?? "").trim();
    const label = strong ? `<strong>${esc(text)}</strong>` : esc(text);
    const href = text && deviceLinkBuilder ? deviceLinkBuilder(text) : "";
    if (!href) return label;
    return `<a class="itrp-device-link" href="${esc(href)}" title="${deviceLinkTitle}" aria-label="${esc(`${text} — ${deviceLinkTitle}`)}">${label}<span class="itrp-device-link-icon" aria-hidden="true">${iconOf("chart")}</span></a>`;
  }
  // ใบเก่า: รหัสอยู่ในช่องชื่อเครื่อง (device_name) → ลิงก์เฉพาะที่หน้าตาเป็นรหัส · ชื่อที่มีช่องว่างเป็นข้อความธรรมดา
  const deviceNameHtml = (name) => (model.looksLikeDeviceCode(name) ? deviceCodeLink(name) : esc(name));
  const fact = (label, value, wide = false) => `<div class="definition${wide ? " wide" : ""}"><dt>${esc(label)}</dt><dd${wide ? ' class="itrp-text"' : ""}>${value}</dd></div>`;

  function detailHead(detail, back = { href: model.repairUrl("mine"), label: "‹ ใบแจ้งซ่อม" }) {
    const summary = model.approvalSummary(detail);
    const waiting = !["cancelled", "rejected", "received"].includes(detail.status);
    // ขั้นอนุมัติบอกเฉพาะที่ยังไม่เสร็จ (ผู้อนุมัติ/เวลาของขั้นที่เสร็จแล้วอยู่ในประวัติเอกสารแล้ว)
    const pending = waiting ? summary.filter((step) => step.state === "waiting").map((step) => step.label) : [];
    const meta = [`โดย ${detail.requester?.full_name ?? "—"}`, detail.department?.name_th, `แจ้งเมื่อ ${model.formatDateTime(detail.created_at)}`].filter(Boolean).join(" · ");
    return `<a class="request-back-link" href="${esc(back.href)}">${esc(back.label)}</a>
      <header class="request-detail-head request-module-header itrp-detail-head" data-module="${PALETTE}">
        <div class="request-detail-kicker">
          <span class="eyebrow"><span class="nowrap">${esc(FORM_TITLE)}</span></span>
          <div class="request-detail-kicker-end">${statusBadge(detail.status)}${urgentTag(detail.is_urgent)}${reworkBadge(detail.rework_round, detail.latest_due_date)}${testTag(detail.is_test || model.isTestDoc(detail.doc_no))}</div>
        </div>
        <h1>${esc(detail.doc_no)}</h1>
        <p class="request-detail-meta">${esc(meta)}</p>
        ${pending.length ? `<p class="request-detail-meta itrp-pending-steps">ยังไม่ได้อนุมัติ: ${esc(pending.join(" · "))}</p>` : ""}
      </header>`;
  }

  // ปุ่มการกระทำตาม allowed_actions (ทุกปุ่มมีกล่องยืนยันที่ module-itrp.js · "แก้ไขงาน" "ถามผู้แจ้ง" "ส่งงาน" เปิดฟอร์มของตัวเองแทนกล่องยืนยัน) · ไม่มีปุ่มก็ไม่แสดงการ์ด
  // inline = ปุ่มที่ฟอร์มของมันวาดเปิดไว้ในหน้าอยู่แล้ว (ตอบคำถาม) ไม่ซ้ำเป็นปุ่ม
  function actionsCard(allButtons) {
    const buttons = allButtons.filter((button) => !button.inline);
    if (!buttons.length) return "";
    return `<section class="card detail-actions itrp-actions" aria-labelledby="itrp-actions-title">
      <h2 id="itrp-actions-title">สิ่งที่คุณทำได้กับใบนี้</h2>
      <div class="action-panel-buttons">${buttons.map((button) => {
        const tone = button.tone === "danger" ? " danger" : button.tone === "success" ? " success" : button.tone === "secondary" ? " secondary" : "";
        return `<button type="button" class="btn${tone}" data-itrp-action="${esc(button.action)}">${esc(button.label)}</button>`;
      }).join("")}</div>
      <div class="form-message error" id="itrp-action-error" role="alert" hidden></div>
    </section>`;
  }

  /* ---------- ไฟล์แนบ (แยกตามรอบ) ---------- */
  // ชนิดไฟล์สำหรับป้ายบนกระเบื้อง (เกณฑ์เดียวกับ attachmentKind ใน app.js แต่อ่านจาก mime_type ของ itrp_attachments)
  const FILE_KIND_LABELS = Object.freeze({ image: "รูปภาพ", pdf: "PDF", text: "ข้อความ", sheet: "Excel", doc: "Word", other: "ไฟล์แนบ" });
  function fileKind(file) {
    const type = String(file.mime_type ?? "").toLowerCase();
    const name = String(file.file_name ?? "").toLowerCase();
    if (type.startsWith("image/")) return "image";
    if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
    if (type.startsWith("text/") || name.endsWith(".txt") || name.endsWith(".csv")) return "text";
    if (type.includes("spreadsheet") || name.endsWith(".xlsx") || name.endsWith(".xls")) return "sheet";
    if (type.includes("wordprocessing") || name.endsWith(".docx") || name.endsWith(".doc")) return "doc";
    return "other";
  }
  // กระเบื้องแบบเดียวกับ attachmentGalleryHtml ของ app.js (สไตล์ + การเติมตัวอย่าง/ลิงก์ดาวน์โหลด/กล่องดูไฟล์ใช้ของเดิม) ต่างที่ไฟล์ของใบแจ้งซ่อมไม่มีภาพย่อ
  const fileTile = (file) => `<figure class="attachment-tile" data-attachment="${esc(file.id)}">
        <button class="attachment-preview" type="button" data-attachment-open="${esc(file.id)}" aria-label="ดูขนาดใหญ่: ${esc(file.file_name)}">
          <span class="attachment-preview-state">กำลังสร้างตัวอย่าง…</span>
          <span class="attachment-kind">${esc(FILE_KIND_LABELS[fileKind(file)])}</span>
        </button>
        <figcaption class="attachment-caption">
          <span class="attachment-name" title="${esc(file.file_name)}">${esc(file.file_name)}</span>
          <span class="attachment-meta"><span>${esc(model.formatFileSize(file.size_bytes))}</span><a class="attachment-download" data-attachment-download="${esc(file.id)}" hidden download>ดาวน์โหลด</a></span>
        </figcaption>
      </figure>`;
  const fileGrid = (files) => `<div class="attachment-grid">${files.map(fileTile).join("")}</div>`;

  // รอบแก้ไขงาน: ทุกรอบเรียงตามลำดับ (รายละเอียดที่ต้องแก้ วันที่กำหนด ผู้ขอ ไฟล์ของรอบนั้น)
  function reworkRoundsCard(rounds) {
    return `<section class="card itrp-reworks" aria-labelledby="itrp-reworks-title"><h2 id="itrp-reworks-title">ประวัติการแก้ไขงาน <span class="detail-section-count">${rounds.length}</span></h2>
      ${rounds.map((round) => `<article class="itrp-rework-round" data-round="${round.roundNo}">
        <h3>${esc(round.label)} <span class="muted small">· กำหนดเสร็จ ${esc(model.formatDate(round.dueDate))}</span></h3>
        <p class="itrp-text">${esc(round.details)}</p>
        <p class="muted small">ขอโดย ${esc(round.requestedBy)} · ${esc(model.formatDateTime(round.createdAt))}</p>
        ${round.files.length ? fileGrid(round.files) : ""}
      </article>`).join("")}
    </section>`;
  }

  // บล็อกไฟล์ + รอบแก้ไข · ไม่มีไฟล์และไม่มีรอบแก้ไข = ไม่วาดอะไร
  // #attachment-gallery (app.js: hydrateAttachmentGallery / กล่องดูไฟล์ หา id นี้) อยู่ที่คอลัมน์หลักของ detailPage ตัวเดียว ครอบทั้งไฟล์ตอนแจ้ง รอบแก้ไข และไฟล์ของข้อความถาม-ตอบ
  // ไฟล์ที่แนบตอนแจ้ง (ไม่รวมรอบแก้ไข/ถาม-ตอบ) + การ์ด "ไฟล์แนบ" ของมัน
  const initialFiles = (detail) => (detail.attachments ?? []).filter((file) => !file.rework_id);
  const initialFilesCard = (initial) => (initial.length ? `<section class="card itrp-files" aria-labelledby="itrp-files-title"><h2 id="itrp-files-title">ไฟล์แนบ <span class="detail-section-count">${initial.length}</span></h2>${fileGrid(initial)}</section>` : "");
  // skipInitial = การ์ดไฟล์ตอนแจ้งถูกวาดไปแล้วเหนือปุ่มอนุมัติ (ไม่วาดซ้ำ)
  function filesAndReworks(detail, { skipInitial = false } = {}) {
    const initial = skipInitial ? [] : initialFiles(detail);
    const rounds = model.reworkRounds(detail);
    if (!initial.length && !rounds.length) return "";
    return `<div class="stack">
      ${initialFilesCard(initial)}
      ${rounds.length ? reworkRoundsCard(rounds) : ""}
    </div>`;
  }

  /* ---------- บันทึกการซ่อม (ส่วน "สำหรับแผนก IT") ---------- */
  // ตารางอะไหล่แบบอ่านอย่างเดียว · parts = reportView(...).parts
  function partsTable(parts) {
    if (!parts.length) return "";
    return `<div class="table-wrap"><table class="itrp-parts-table"><thead><tr><th scope="col">ลำดับ</th><th scope="col">รายการอะไหล่ / วัสดุที่ใช้</th><th scope="col">จำนวน</th><th scope="col">ราคาต่อหน่วย</th><th scope="col">หมายเหตุ</th></tr></thead><tbody>${parts.map((part) => `<tr>
        <td data-label="ลำดับ">${esc(part.no)}</td>
        <td data-label="รายการ">${esc(part.item)}</td>
        <td data-label="จำนวน">${esc(part.quantity) || "—"}</td>
        <td data-label="ราคาต่อหน่วย">${esc(part.price) || "—"}</td>
        <td data-label="หมายเหตุ">${esc(part.note) || "—"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  // อุปกรณ์ที่ผู้แจ้งเลือกตอนแจ้ง (อ่านอย่างเดียว) · info = model.requestDevices(detail) · ใบเก่าที่ไม่มีรายการ = ไม่แสดง
  // "จากทะเบียน" = รหัสนี้ระบบเติมจากทะเบียน (ฐานข้อมูลคำนวณ) · ไม่มีเครื่องหมาย = ผู้แจ้งพิมพ์เอง/แก้เอง
  function requestedDevicesTable(info) {
    if (!info?.rows?.length) return "";
    return `<h3 class="itrp-subhead">อุปกรณ์ที่แจ้ง</h3><div class="table-wrap"><table class="itrp-parts-table itrp-reqdev-table"><thead><tr><th scope="col">ลำดับ</th><th scope="col">ชนิด</th><th scope="col">รหัส</th><th scope="col">หมายเหตุ</th></tr></thead><tbody>${info.rows.map((device) => `<tr>
        <td data-label="ลำดับ">${esc(device.no)}</td>
        <td data-label="ชนิด">${esc(device.type)}</td>
        <td data-label="รหัส">${device.code ? `${deviceCodeLink(device.code, { strong: true })}${device.fromRegister ? ' <span class="itrp-from-register">จากทะเบียน</span>' : ""}` : '<span class="muted">ยังไม่ระบุรหัส</span>'}</td>
        <td data-label="หมายเหตุ" class="itrp-text">${esc(device.note) || "—"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  // เครื่อง/อุปกรณ์ที่ซ่อมในรอบนี้ (อ่านอย่างเดียว) · devices = reportView(...).devices · อาการ/การแก้ไขเฉพาะเครื่องว่าง = ใช้ของใบ (แสดง "—")
  function devicesTable(devices) {
    if (!devices.length) return "";
    return `<h3 class="itrp-subhead">เครื่อง / อุปกรณ์ที่ซ่อม</h3><div class="table-wrap"><table class="itrp-parts-table itrp-devices-table"><thead><tr><th scope="col">ลำดับ</th><th scope="col">รหัสเครื่อง</th><th scope="col">อาการ (เฉพาะเครื่องนี้)</th><th scope="col">การแก้ไข (เฉพาะเครื่องนี้)</th><th scope="col">ข้อเสนอแนะ</th></tr></thead><tbody>${devices.map((device) => `<tr>
        <td data-label="ลำดับ">${esc(device.seq)}</td>
        <td data-label="รหัสเครื่อง">${deviceCodeLink(device.code, { strong: true })}</td>
        <td data-label="อาการ" class="itrp-text">${esc(device.symptom) || "—"}</td>
        <td data-label="การแก้ไข" class="itrp-text">${esc(device.action) || "—"}</td>
        <td data-label="ข้อเสนอแนะ" class="itrp-text">${esc(device.remark) || "—"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  // เนื้อหาของบันทึกการซ่อมหนึ่งชุด (ใช้ทั้งชุดล่าสุดและประวัติชุดก่อน) · duration = ผลของ model.repairDuration (เฉพาะชุดล่าสุด) หรือ null
  // ระยะเวลาซ่อม: work_minutes แสดงเฉพาะใบที่ส่งงาน/จบงานแล้ว (ดู model.workDuration) · นอกนั้นคำนวณจากเวลาเริ่ม/เสร็จเหมือนเดิม (note ว่าง)
  const workDuration = (detail) => model.workDuration(detail, holidays());
  // ไฟล์ผลงานที่ IT แนบตอนส่งงาน (รูปย่อ/ดูขนาดใหญ่/ดาวน์โหลดแบบเดียวกับไฟล์อื่นของใบ) · ไม่มีไฟล์ = ไม่วาด
  const reportFilesBlock = (files) => (files.length ? `<h3 class="itrp-subhead">รูป / ไฟล์ผลงาน <span class="detail-section-count">${files.length}</span></h3>${fileGrid(files)}` : "");
  // ค่าใช้จ่ายของรายงาน: ค่าบริการ/ค่าอะไหล่/รวม (ตัวเลขมาจากฐานข้อมูล) · ใช้ทั้งในหน้ารายละเอียด (ไม่มีค่าอะไหล่ = ไม่แสดงบรรทัดนั้น)
  const costFacts = (costs) => [
    costs.service !== null ? `ค่าซ่อมภายนอก/ค่าบริการ ${esc(costs.serviceText)}` : "",
    costs.parts ? `ค่าอะไหล่ ${esc(costs.partsText)}` : "",
    `<strong>รวม ${esc(costs.totalText)}</strong>`,
  ].filter(Boolean).join("<br>");
  // ประวัติการแก้ค่าบริการหลังส่งงาน (เก่า → ใหม่) · ไม่เคยแก้ = ไม่วาด
  const costRevisionsBlock = (rows) => (rows?.length
    ? `<h3 class="itrp-subhead">ประวัติการแก้ค่าบริการ <span class="detail-section-count">${rows.length}</span></h3><div class="table-wrap"><table class="itrp-parts-table itrp-cost-revisions"><thead><tr><th scope="col">ค่าเดิม → ค่าใหม่</th><th scope="col">ผู้แก้</th><th scope="col">เวลา</th><th scope="col">เหตุผล</th></tr></thead><tbody>${rows.map((row) => `<tr>
        <td data-label="ค่าเดิม → ค่าใหม่">${esc(row.oldText)} → <strong>${esc(row.newText)}</strong></td>
        <td data-label="ผู้แก้">${esc(row.by) || "—"}</td>
        <td data-label="เวลา">${esc(model.formatDateTime(row.at))}</td>
        <td data-label="เหตุผล" class="itrp-text">${esc(row.reason) || "—"}</td></tr>`).join("")}</tbody></table></div>`
    : "");
  // ปุ่ม + ฟอร์มแก้ค่าบริการ (ผู้ดูแลงาน IT) ซ่อนฟอร์มไว้จนกดปุ่ม · ช่องเงินว่าง = ล้างค่า · เหตุผลบังคับ (เก็บลงรอยแก้ ลบไม่ได้)
  function serviceCostEditPanel(view) {
    const current = view.costs?.service ?? "";
    return `<div class="itrp-cost-edit" id="itrp-cost-edit" data-report="${esc(view.id)}">
      <button type="button" class="btn secondary small" id="itrp-cost-open">แก้ค่าบริการ</button>
      <form id="itrp-cost-form" class="itrp-cost-form" novalidate hidden>
        <p class="muted small">การแก้ไขจะถูกบันทึกเป็นประวัติ (ค่าเดิม ค่าใหม่ ผู้แก้ เวลา เหตุผล) แก้ย้อนหลังหรือลบไม่ได้</p>
        <div id="itrp-cost-message" role="status"></div>
        <div class="field" data-field="cost"><label for="itrp-cost-value">ค่าซ่อมภายนอก/ค่าบริการใหม่ (บาท)</label><input class="input" id="itrp-cost-value" name="cost" inputmode="decimal" autocomplete="off" maxlength="14" value="${esc(current)}" placeholder="เช่น 1,200.00"><small>เว้นว่างเพื่อล้างค่าบริการ</small></div>
        <div class="field" data-field="reason"><label for="itrp-cost-reason">เหตุผลที่แก้ ${REQUIRED}</label><textarea class="textarea" id="itrp-cost-reason" name="reason" rows="3" maxlength="${model.MAX_REASON}"></textarea></div>
        <div class="form-actions"><button type="button" class="btn secondary" id="itrp-cost-cancel">ยกเลิก</button><button type="submit" class="btn is-primary">บันทึกการแก้ไข</button></div>
      </form>
    </div>`;
  }
  const reportBody = (view, duration = null, { showFiles = true } = {}) => `<dl class="definition-grid">
      ${fact("สาเหตุ", esc(view.cause), true)}
      ${fact("สรุปสาเหตุเกิดจาก", esc(view.causeKind))}
      ${fact("การตรวจซ่อม", esc(view.repairMethod))}
      ${fact("การซ่อม-แก้ไขที่เกิดขึ้น", esc(view.repairAction), true)}
      ${view.prPoNo ? fact("เอกสารอ้างอิง ใบ PR./PO.No.", esc(view.prPoNo)) : ""}
      ${view.costs ? fact("ค่าใช้จ่ายในการซ่อม", costFacts(view.costs)) : ""}
      ${duration ? fact(duration.note ? "ใช้เวลาทำงาน" : "รวมเวลาในการซ่อม", esc(duration.text) + (duration.note ? `<br><span class="muted small">${esc(duration.note)}</span>` : "")) : ""}
    </dl>${costRevisionsBlock(view.serviceCostRevisions)}${devicesTable(view.devices ?? [])}${partsTable(view.parts)}${showFiles ? reportFilesBlock(view.files ?? []) : ""}`;
  // การ์ดบันทึกการซ่อมล่าสุด + ประวัติชุดก่อน (พับไว้) · ยังไม่เคยส่งงาน = ไม่วาดอะไร
  // skipLatestFiles = ไฟล์ผลงานของชุดล่าสุดถูกวาดเป็นการ์ด "ผลงานจาก IT" เหนือปุ่มแล้ว (ไม่วาดซ้ำ เพราะกล่องดูไฟล์หา tile ตาม id ตัวเดียว)
  function reportCards(detail, { skipLatestFiles = false, costEdit = false } = {}) {
    const { latest, earlier } = model.repairReports(detail);
    if (!latest && !earlier.length) return "";
    const latestView = model.reportView(latest);
    const duration = workDuration(detail);
    const history = earlier.length
      ? `<details class="card itrp-report-history"><summary><h2>บันทึกการซ่อมครั้งก่อน <span class="detail-section-count">${earlier.length}</span></h2></summary>
        ${earlier.map((report) => {
          const view = model.reportView(report);
          return `<article class="itrp-report-earlier" data-report="${esc(view.id)}"><h3>ส่งงานเมื่อ ${esc(model.formatDateTime(view.completedAt))} <span class="muted small">· โดย ${esc(view.completedBy)}</span></h3>${reportBody(view)}</article>`;
        }).join("")}</details>`
      : "";
    return `<div class="stack">
      ${latestView ? `<section class="card itrp-report" aria-labelledby="itrp-report-title"><h2 id="itrp-report-title">บันทึกการซ่อม (สำหรับแผนก IT)</h2>${reportBody(latestView, duration, { showFiles: !skipLatestFiles })}${costEdit ? serviceCostEditPanel(latestView) : ""}</section>` : ""}
      ${history}
    </div>`;
  }

  // การ์ด "ผลงานจาก IT": รูป/ไฟล์ที่ IT แนบตอนส่งงานครั้งล่าสุด วางใกล้ปุ่ม "ได้รับงานเรียบร้อยแล้ว / แก้ไขงาน" ให้ผู้แจ้งดูก่อนตัดสินใจ · ไม่มีไฟล์ = ไม่วาด
  function resultFilesCard(detail) {
    const files = model.reportFiles(model.repairReports(detail).latest);
    if (!files.length) return "";
    return `<section class="card itrp-result-files" aria-labelledby="itrp-result-files-title"><h2 id="itrp-result-files-title">ผลงานจาก IT <span class="detail-section-count">${files.length}</span></h2>
      <p class="muted small">รูปและไฟล์ที่ IT แนบมาตอนส่งงาน ดูประกอบก่อนกดยืนยันรับงานหรือขอแก้ไข</p>${fileGrid(files)}</section>`;
  }

  // ป้ายช่องชื่อผู้ซ่อม/สถานที่ส่งซ่อม (spec = model.vendorField) · เปลี่ยนตามการตรวจซ่อมที่เลือก
  const vendorLabel = (spec) => `${esc(spec.label)}${spec.required ? ` ${REQUIRED}` : ""}`;

  // จำนวน/ราคา: maxlength 14 พอสำหรับเลขสูงสุดที่รับ (8 หลัก + จุลภาคคั่นหลัก + ทศนิยม 2 ตำแหน่ง = 13 ตัวอักษร) ต้องไม่ต่ำกว่านี้ไม่งั้นพิมพ์ไม่ครบ
  // แถวอะไหล่ในฟอร์มส่งงาน · index เริ่ม 0 (ลำดับที่แสดง = index + 1) · row = { item_name, quantity, price, note } ค่าที่กรอก
  function partRow(index, row = {}) {
    const no = index + 1;
    return `<tr class="itrp-part-row" data-part-row>
        <td class="itrp-part-no" data-label="ลำดับ">${no}</td>
        <td data-label="รายการ"><input class="input" name="part_item" maxlength="${model.MAX_NOTE}" autocomplete="off" aria-label="รายการอะไหล่ แถวที่ ${no}" value="${esc(row.item_name)}"></td>
        <td data-label="จำนวน"><input class="input" name="part_quantity" inputmode="decimal" maxlength="14" autocomplete="off" aria-label="จำนวน แถวที่ ${no}" value="${esc(row.quantity)}"></td>
        <td data-label="ราคาต่อหน่วย (บาท)"><input class="input" name="part_price" inputmode="decimal" maxlength="14" autocomplete="off" aria-label="ราคาต่อหน่วย (บาท) แถวที่ ${no}" value="${esc(row.price)}"></td>
        <td data-label="หมายเหตุ"><input class="input" name="part_note" maxlength="${model.MAX_NOTE}" autocomplete="off" aria-label="หมายเหตุ แถวที่ ${no}" value="${esc(row.note)}"></td>
        <td class="itrp-part-act"><button type="button" class="btn secondary small" data-part-remove aria-label="ลบแถวที่ ${no}">ลบ</button></td>
      </tr>`;
  }
  // แถวเครื่อง/อุปกรณ์ที่ซ่อมในฟอร์มส่งงาน · index เริ่ม 0 · row = { device_code, remark, symptom_note, action_note } ค่าที่กรอก
  // ช่องอาการ/การแก้ไขเฉพาะเครื่องอยู่ใน details (พับไว้ เปิดเองเมื่อมีค่า) · datalist #itrp-device-codes เติมจากทะเบียนเครื่องที่ module-itrp.js (โหลดไม่ได้ก็พิมพ์รหัสเองได้)
  function deviceRow(index, row = {}) {
    const no = index + 1;
    const hasNotes = Boolean(String(row.symptom_note ?? "").trim() || String(row.action_note ?? "").trim());
    // hint = ที่มาของแถวที่เติมให้จากที่ผู้แจ้งระบุ (ไม่ส่งให้ฐานข้อมูล) · แถวที่มีที่มาแต่รหัสยังว่าง = ช่องรหัสบอกให้พิมพ์หรือลบแถว
    const hint = String(row.hint ?? "").trim();
    const placeholder = hint && !String(row.device_code ?? "").trim() ? "ผู้แจ้งไม่ได้ระบุรหัส พิมพ์รหัสหรือลบแถวนี้" : model.DEVICE_CODE_PLACEHOLDER;
    return `<li class="itrp-device-row" data-device-row data-hint="${esc(hint)}">
        ${hint ? `<small class="itrp-device-hint">${esc(hint)}</small>` : ""}
        <div class="itrp-device-main">
          <span class="itrp-device-no" aria-hidden="true">${no}</span>
          <input class="input itrp-device-code" name="device_code" list="itrp-device-codes" data-focus maxlength="${model.MAX_DEVICE_CODE}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${esc(placeholder)}" aria-label="รหัสเครื่อง แถวที่ ${no}" value="${esc(row.device_code)}">
          <input class="input itrp-device-remark" name="device_remark" maxlength="${model.MAX_REMARK}" autocomplete="off" placeholder="ข้อเสนอแนะ (ไม่บังคับ)" aria-label="ข้อเสนอแนะ แถวที่ ${no}" value="${esc(row.remark)}">
          <button type="button" class="btn secondary small" data-device-remove aria-label="ลบแถวที่ ${no}">ลบ</button>
        </div>
        <details class="itrp-device-notes"${hasNotes ? " open" : ""}>
          <summary>ระบุอาการ / การแก้ไขเฉพาะเครื่องนี้ (ไม่บังคับ)</summary>
          <label class="itrp-device-note"><span>อาการเสียของเครื่องนี้</span><textarea class="textarea" name="device_symptom" rows="2" maxlength="${model.MAX_LONG_TEXT}" aria-label="อาการเสียของเครื่อง แถวที่ ${no}">${esc(row.symptom_note)}</textarea></label>
          <label class="itrp-device-note"><span>การแก้ไขเครื่องนี้</span><textarea class="textarea" name="device_action" rows="2" maxlength="${model.MAX_LONG_TEXT}" aria-label="การแก้ไขของเครื่อง แถวที่ ${no}">${esc(row.action_note)}</textarea></label>
          <small>ไม่กรอก = ใช้อาการของใบ และ "การซ่อม-แก้ไขที่เกิดขึ้น" ด้านบน</small>
        </details>
      </li>`;
  }
  // ตัวเลือกรหัสเครื่องของ datalist (ฟอร์มส่งงาน / ฟอร์มลงประวัติย้อนหลัง) · เครื่องที่ยกเลิกการใช้งานแล้วมีหมายเหตุใน label · devices = ผลของ app_itrp_device_suggestions (หรือ app_itrp_list_devices เมื่อฐานข้อมูลยังไม่มี)
  const codeOptions = (devices) => (Array.isArray(devices) ? devices : []).map((device) => `<option value="${esc(device.code)}" label="${esc(model.deviceOptionText(device))}"></option>`).join("");
  // ตารางเครื่องที่ซ่อม: ต้องมีอย่างน้อย 1 เครื่อง หรือติ๊ก "งานนี้ไม่มีรหัสเครื่อง" (ติ๊กแล้วซ่อนตาราง ส่งรายการว่าง)
  // ช่องติ๊กอยู่ใต้หัวข้อก่อนตาราง (เห็นทันทีบนมือถือ ไม่ต้องเลื่อนผ่านตาราง) · ช่องที่โฟกัสเมื่อผิดยังเป็นรหัสเครื่องแถวแรก (module-itrp.js สั่งโฟกัสเอง)
  // seeds = ผลของ model.completionDeviceSeeds (แถวตั้งต้น + ที่มา) · ไม่ส่ง = แถวตั้งต้นจากรหัสเครื่องเดี่ยว/รายการรหัส (ทางเดิม)
  const devicesEditor = ({ assetCode = "", requestedCodes = [], seeds = null } = {}) => `<div class="field itrp-devices" data-field="devices">
      <span class="field-label">เครื่อง / อุปกรณ์ที่ซ่อม ${REQUIRED}</span>
      <small class="itrp-devices-help" id="itrp-devices-help">${esc(model.DEVICE_CODE_HELP)}</small>
      ${seeds?.source ? `<small class="itrp-devices-seeded" id="itrp-devices-seeded">${esc(model.completionSeedNote(seeds.source))}</small>` : ""}
      <label class="itrp-choice itrp-no-device"><input type="checkbox" id="itrp-no-device" name="no_device"> <span>${esc(model.NO_DEVICE_LABEL)}</span></label>
      <div id="itrp-devices-wrap">
        <ul class="itrp-devices-list" id="itrp-devices-body">${(seeds?.rows?.length ? seeds.rows : model.initialDeviceRows(assetCode, requestedCodes)).map((row, index) => deviceRow(index, row)).join("")}</ul>
        <datalist id="itrp-device-codes"></datalist>
        <div class="itrp-parts-tools"><button type="button" class="btn secondary small" id="itrp-device-add">เพิ่มเครื่อง</button><small>ไม่เกิน ${model.MAX_DEVICES} เครื่อง · ใช้เป็นประวัติการซ่อมของแต่ละเครื่อง</small></div>
      </div>
    </div>`;
  const partsEditor = () => `<div class="field itrp-parts" data-field="parts">
      <span class="field-label">รายการอะไหล่ / วัสดุที่ใช้ (ถ้ามี)</span>
      <div class="table-wrap"><table class="itrp-parts-edit"><thead><tr><th scope="col">ลำดับ</th><th scope="col">รายการ</th><th scope="col">จำนวน</th><th scope="col">ราคาต่อหน่วย (บาท)</th><th scope="col">หมายเหตุ</th><th scope="col"><span class="sr-only">ลบ</span></th></tr></thead>
        <tbody id="itrp-parts-body">${partRow(0)}</tbody></table></div>
      <div class="itrp-parts-tools"><button type="button" class="btn secondary small" id="itrp-part-add">เพิ่มแถว</button><small>ไม่เกิน ${model.MAX_PARTS} แถว · แถวที่ว่างทั้งแถวไม่ถูกบันทึก</small></div>
    </div>`;

  // ฟอร์มส่งงาน (ผู้ดูแลงาน IT) ซ่อนไว้จนกดปุ่ม "ส่งงาน" · ส่วน "สำหรับแผนก IT": สาเหตุ สรุปสาเหตุ การตรวจซ่อม การซ่อม-แก้ไข PR./PO. อะไหล่
  // ชื่อผู้ซ่อม/สถานที่ส่งซ่อมใช้ช่องเดียว: ซ่อมภายในซ่อนช่อง · เรียกผู้ซ่อมภายนอกไม่บังคับ · ส่งซ่อมที่บังคับ (ป้ายช่องเปลี่ยนที่ module-itrp.js)
  // assetCode = รหัสเครื่องที่ผู้แจ้งกรอกไว้ในใบ (เติมให้แถวแรกของตารางเครื่อง แก้ได้)
  // requestedCodes = รหัสอุปกรณ์ที่ผู้แจ้งเลือกไว้ตอนแจ้ง (มี = เติมเป็นแถวเริ่มต้นแทนรหัสเครื่องเดี่ยว IT แก้/ลบได้)
  // seeds = model.completionDeviceSeeds(detail) แถวตั้งต้นพร้อมที่มา (ใช้แทนสองตัวบน) · ช่องแนบไฟล์ผลงานซ่อนไว้จนหน้าเว็บยืนยันว่าฐานข้อมูลรองรับ (module-itrp.js)
  function completeFormCard({ assetCode = "", requestedCodes = [], seeds = null, costField = false } = {}) {
    return `<section class="card itrp-complete-card" id="itrp-complete-card" aria-labelledby="itrp-complete-title" hidden>
      <h2 id="itrp-complete-title">ส่งงาน · บันทึกการซ่อม (สำหรับแผนก IT)</h2>
      <p class="muted small">กรอกผลการซ่อมก่อนส่งใบกลับให้ผู้แจ้งตรวจ · ระบบบันทึกคุณเป็นช่างผู้ดำเนินการซ่อมพร้อมวันและเวลา</p>
      <div id="itrp-complete-message" role="status"></div>
      <form id="itrp-complete-form" novalidate>
        <div class="field" data-field="cause"><label for="itrp-cause">สาเหตุ ${REQUIRED}</label><textarea class="textarea" id="itrp-cause" name="cause" rows="3" maxlength="${model.MAX_LONG_TEXT}"></textarea></div>
        ${choiceGroup({ name: "cause_kind", field: "cause_kind", legend: "สรุปสาเหตุเกิดจาก", options: model.CAUSE_KINDS, value: "", required: true })}
        <div class="field" data-field="cause_kind_note" id="itrp-cause-note-field" hidden><label for="itrp-cause-note">ระบุสรุปสาเหตุ ${REQUIRED}</label><input class="input" id="itrp-cause-note" name="cause_kind_note" maxlength="${model.MAX_NOTE}" autocomplete="off"></div>
        ${choiceGroup({ name: "repair_method", field: "repair_method", legend: "การตรวจซ่อม", options: model.REPAIR_METHODS, value: "", required: true })}
        <div class="field" data-field="repair_vendor" id="itrp-vendor-field" hidden><label for="itrp-vendor" id="itrp-vendor-label">ชื่อผู้ซ่อม</label><input class="input" id="itrp-vendor" name="repair_vendor" maxlength="${model.MAX_NOTE}" autocomplete="off"></div>
        <div class="field" data-field="repair_action"><label for="itrp-repair-action">การซ่อม-แก้ไขที่เกิดขึ้น ${REQUIRED}</label><textarea class="textarea" id="itrp-repair-action" name="repair_action" rows="3" maxlength="${model.MAX_LONG_TEXT}"></textarea></div>
        <div class="field" data-field="pr_po_no"><label for="itrp-pr-po">เอกสารสำคัญอ้างอิง ใบ PR./PO.No. (ไม่บังคับ)</label><input class="input" id="itrp-pr-po" name="pr_po_no" maxlength="${model.MAX_PR_PO}" autocomplete="off"></div>
        ${costField ? `<div class="field" data-field="service_cost"><label for="itrp-service-cost">ค่าซ่อมภายนอก/ค่าบริการ (บาท) (ไม่บังคับ)</label><input class="input" id="itrp-service-cost" name="service_cost" inputmode="decimal" autocomplete="off" placeholder="เช่น 1,200.00"><small>กรอกเมื่อมีค่าใช้จ่ายซ่อมภายนอกหรือค่าบริการ · ค่าอะไหล่ระบบคำนวณจากตารางอะไหล่ด้านล่าง</small></div>` : ""}
        ${devicesEditor({ assetCode, requestedCodes, seeds })}
        ${partsEditor()}
        ${fileField({ id: "itrp-complete-files", field: "complete_files", label: "รูป / ไฟล์ผลงาน (ไม่บังคับ) · ผู้แจ้งจะเห็นก่อนยืนยันรับงาน", hidden: true })}
        <div class="form-actions"><button type="button" class="btn secondary" id="itrp-complete-cancel">ยกเลิก</button><button type="submit" class="btn is-primary">ส่งงาน</button></div>
      </form>
    </section>`;
  }

  /* ---------- ฟอร์มแก้ไขงาน / ถาม / ตอบ ---------- */
  // ฟอร์มขอแก้ไขงาน (ผู้แจ้ง ตอน IT ส่งงานแล้ว) ซ่อนไว้จนกดปุ่ม "แก้ไขงาน" · กรอก 3 อย่าง: รายละเอียด วันที่กำหนดเสร็จ ไฟล์ (ไม่บังคับ)
  function reworkFormCard() {
    return `<section class="card itrp-rework-card" id="itrp-rework-card" aria-labelledby="itrp-rework-title" hidden>
      <h2 id="itrp-rework-title">แก้ไขงาน</h2>
      <p class="muted small">บอกสิ่งที่ต้องการให้ IT แก้ไข ใบจะกลับไปที่ IT ทันทีโดยไม่ต้องอนุมัติใหม่</p>
      <div id="itrp-rework-message" role="status"></div>
      <form id="itrp-rework-form" novalidate>
        <div class="field" data-field="details"><label for="itrp-rework-details">รายละเอียดที่ต้องแก้ ${REQUIRED}</label><textarea class="textarea" id="itrp-rework-details" name="details" rows="4" maxlength="${model.MAX_LONG_TEXT}"></textarea></div>
        <div class="field" data-field="due_date"><label for="itrp-rework-due">วันที่ต้องการให้แก้ไขเสร็จ ${REQUIRED}</label><input class="input" id="itrp-rework-due" name="due_date" type="date"></div>
        ${fileField({ id: "itrp-rework-files", field: "rework_files", label: "แนบไฟล์ (ถ้ามี)" })}
        <div class="form-actions"><button type="button" class="btn secondary" id="itrp-rework-cancel">ยกเลิก</button><button type="submit" class="btn is-primary">ส่งให้ IT แก้ไข</button></div>
      </form>
    </section>`;
  }

  // ฟอร์มถามผู้แจ้ง (ผู้อนุมัติของขั้นที่ใบรออยู่ / IT) ซ่อนไว้จนกดปุ่ม "ถามผู้แจ้ง" · ข้อความ (บังคับ) + ไฟล์ (ไม่บังคับ)
  function askFormCard() {
    return `<section class="card itrp-ask-card" id="itrp-ask-card" aria-labelledby="itrp-ask-title" hidden>
      <h2 id="itrp-ask-title">ถามผู้แจ้ง</h2>
      <p class="muted small">ใบจะเปลี่ยนเป็น รอผู้แจ้งตอบ จนกว่าผู้แจ้งจะตอบ ผู้แจ้งเห็นคำถามนี้และแนบไฟล์ตอบได้</p>
      <div id="itrp-ask-message" role="status"></div>
      <form id="itrp-ask-form" novalidate>
        <div class="field" data-field="body"><label for="itrp-ask-body">ข้อความที่ต้องการถาม ${REQUIRED}</label><textarea class="textarea" id="itrp-ask-body" name="body" rows="4" maxlength="${model.MAX_INFO_BODY}"></textarea></div>
        ${fileField({ id: "itrp-ask-files", field: "ask_files", label: "แนบไฟล์ (ถ้ามี)" })}
        <div class="form-actions"><button type="button" class="btn secondary" id="itrp-ask-cancel">ยกเลิก</button><button type="submit" class="btn is-primary">ส่งคำถาม</button></div>
      </form>
    </section>`;
  }

  // คำถามที่รอผู้แจ้งตอบ (เห็นเด่นที่ผู้แจ้ง) + ฟอร์มตอบที่เปิดไว้ · ตอบแล้วใบกลับสถานะเดิมก่อนถาม · pending = model.pendingQuestion(detail)
  function answerCard(pending) {
    return `<section class="card itrp-answer-card" id="itrp-answer-card" aria-labelledby="itrp-answer-title">
      <h2 id="itrp-answer-title">${esc(pending.stageLabel)} ถามคุณ</h2>
      <article class="itrp-question" data-comment="${esc(pending.commentId)}">
        <p class="muted small">โดย ${esc(pending.askedBy)} · ${esc(model.formatDateTime(pending.askedAt))}</p>
        <p class="itrp-text">${esc(pending.body)}</p>
        ${pending.files.length ? fileGrid(pending.files) : ""}
      </article>
      <div id="itrp-answer-message" role="status"></div>
      <form id="itrp-answer-form" novalidate>
        <div class="field" data-field="body"><label for="itrp-answer-body">คำตอบของคุณ ${REQUIRED}</label><textarea class="textarea" id="itrp-answer-body" name="body" rows="4" maxlength="${model.MAX_INFO_BODY}"></textarea>${pending.returnLabel ? `<small>ตอบแล้วใบจะกลับไปที่ ${esc(pending.returnLabel)}</small>` : ""}</div>
        ${fileField({ id: "itrp-answer-files", field: "answer_files", label: "แนบไฟล์ (ถ้ามี)" })}
        <div class="form-actions"><button type="submit" class="btn is-primary">ส่งคำตอบ</button></div>
      </form>
    </section>`;
  }

  // ถาม-ตอบทุกข้อความตามลำดับ (ถาม/ตอบ ขั้น ผู้เขียน วันเวลา ข้อความ ไฟล์ของข้อความนั้น) · hideId = ข้อความที่แสดงที่ฟอร์มตอบอยู่แล้ว (ไม่ซ้ำ) · ไม่มีข้อความ = ไม่วาด
  function commentsCard(rows, { pendingId = null, hideId = null } = {}) {
    const shown = rows.filter((row) => hideId === null || String(row.id) !== String(hideId));
    if (!shown.length) return "";
    return `<section class="card itrp-comments" id="itrp-comments" aria-labelledby="itrp-comments-title"><h2 id="itrp-comments-title">ถาม-ตอบ <span class="detail-section-count">${shown.length}</span></h2>
      ${shown.map((row) => `<article class="itrp-comment is-${esc(row.kind)}" data-comment="${esc(row.id)}">
        <h3><span class="itrp-comment-kind">${esc(row.kindLabel)}</span> · ${esc(row.stageLabel)}${pendingId !== null && String(row.id) === String(pendingId) ? ` <span class="badge more_info">ยังไม่ตอบ</span>` : ""}</h3>
        <p class="muted small">โดย ${esc(row.by)} · <time datetime="${esc(row.at)}">${esc(model.formatDateTime(row.at))}</time></p>
        <p class="itrp-text">${esc(row.body)}</p>
        ${row.files.length ? fileGrid(row.files) : ""}
      </article>`).join("")}
    </section>`;
  }

  function historyCard(events, requester) {
    const items = events.map((event) => `<div class="timeline-item"><strong>${esc(model.eventLabelFor(event, requester))}</strong><p class="timeline-item-detail">โดย ${esc(event.actor_full_name)}</p>${event.reason ? `<p class="timeline-item-message">${esc(event.reason)}</p>` : ""}<time class="timeline-item-time" datetime="${esc(event.created_at)}">${esc(model.formatDateTime(event.created_at))}</time></div>`).join("");
    return `<section class="card detail-history" aria-labelledby="detail-history-title"><h2 id="detail-history-title">ประวัติเอกสาร</h2><div class="timeline">${items || '<div class="muted small">ยังไม่มีประวัติ</div>'}</div></section>`;
  }

  /* ---------- เปลี่ยน / ย้ายชิ้นส่วน (ผู้ดูแลงาน IT บันทึกลงทะเบียนอุปกรณ์ · ทุกคนที่เห็นใบอ่านประวัติได้) ---------- */
  // ที่ว่างสองที่ในหน้ารายละเอียด: module-itrp.js โหลดข้อมูลแล้วเติมทีหลัง (ไม่มีข้อมูล/ไม่มีสิทธิ์ = ซ่อนไว้ ไม่กระทบส่วนอื่นของใบ)
  const partChangesPlaceholders = () => '<div id="itrp-partchg-apply" hidden></div><div id="itrp-partchg-history" hidden></div>';

  // ประวัติที่บันทึกแล้ว (items = model.partChangeItems) · ไม่มีรายการ = ไม่วาด
  function partChangesHistoryCard(items) {
    if (!items.length) return "";
    return `<section class="card itrp-partchg-history" aria-labelledby="itrp-partchg-history-title"><h2 id="itrp-partchg-history-title">ประวัติการเปลี่ยน / ย้ายชิ้นส่วน <span class="detail-section-count">${items.length}</span></h2>
      <div class="table-wrap"><table class="itrp-parts-table"><thead><tr><th scope="col">ลำดับ</th><th scope="col">วันเวลา</th><th scope="col">เครื่อง</th><th scope="col">รายการ</th><th scope="col">ผู้บันทึก</th></tr></thead><tbody>${items.map((item) => `<tr>
        <td data-label="ลำดับ">${esc(item.no)}</td>
        <td data-label="วันเวลา">${esc(item.atText)}</td>
        <td data-label="เครื่อง">${deviceCodeLink(item.host, { strong: true })}</td>
        <td data-label="รายการ" class="itrp-text">${esc(item.text)}${item.slot ? ` <span class="muted small">· ช่อง ${esc(item.slot)}</span>` : ""}${item.note ? `<br><span class="muted small">หมายเหตุ: ${esc(item.note)}</span>` : ""}</td>
        <td data-label="ผู้บันทึก">${esc(item.by)}</td></tr>`).join("")}</tbody></table></div>
    </section>`;
  }

  const pcButton = (action, label, { host = "", asset = "", index = null, tone = "secondary", disabled = false, aria = "" } = {}) => `<button type="button" class="btn ${tone} small" data-pc-act="${esc(action)}"${host ? ` data-pc-host="${esc(host)}"` : ""}${asset ? ` data-pc-asset="${esc(asset)}"` : ""}${index !== null ? ` data-pc-index="${index}"` : ""}${aria ? ` aria-label="${esc(aria)}"` : ""}${disabled ? " disabled" : ""}>${esc(label)}</button>`;
  const spareOption = (item) => `<option value="${esc(item.id)}">${esc(model.partAssetDetail(item))}</option>`;
  // ตัวเลือกของ select ชิ้นสำรอง (วาดใหม่เมื่อพิมพ์ค้นหา) · groups = model.availableSpares · หลายชนิดจัดเป็น optgroup
  function spareOptions(groups, { grouped = false } = {}) {
    if (!groups.length) return '<option value="">ไม่พบชิ้นสำรองที่ตรงกัน</option>';
    const body = grouped
      ? groups.map((group) => `<optgroup label="${esc(group.typeName)}">${group.items.map(spareOption).join("")}</optgroup>`).join("")
      : groups.flatMap((group) => group.items).map(spareOption).join("");
    return `<option value="">— เลือกชิ้นสำรอง —</option>${body}`;
  }
  const resultStatusField = (value = "broken") => `<div class="field" data-field="result_status"><label for="itrp-pc-result">สถานะของชิ้นเดิมหลังถอดออก ${REQUIRED}</label><select class="select" id="itrp-pc-result" name="result_status">${model.PART_RESULT_STATUSES.map((item) => `<option value="${esc(item.value)}"${item.value === value ? " selected" : ""}>${esc(item.label)}</option>`).join("")}</select></div>`;
  const slotField = (hint) => `<div class="field" data-field="slot"><label for="itrp-pc-slot">ช่อง / Slot (ไม่บังคับ)</label><input class="input" id="itrp-pc-slot" name="slot" maxlength="${model.MAX_PART_SLOT}" autocomplete="off">${hint ? `<small>${esc(hint)}</small>` : ""}</div>`;
  const noteField = () => `<div class="field" data-field="note"><label for="itrp-pc-note">หมายเหตุ (ไม่บังคับ)</label><input class="input" id="itrp-pc-note" name="note" maxlength="${model.MAX_PART_NOTE}" autocomplete="off"></div>`;
  const spareSearchField = () => '<div class="field" data-field="spare_q"><label for="itrp-pc-spare-q">ค้นหาชิ้นสำรอง (เลขทะเบียน ชื่อ รุ่น ซีเรียล ที่เก็บ)</label><input class="input" id="itrp-pc-spare-q" name="spare_q" type="search" autocomplete="off" spellcheck="false"></div>';

  // ฟอร์มเลือกรายละเอียดของรายการหนึ่ง (วาดใต้ชิ้นส่วนที่กด หรือใต้ปุ่ม "ติดตั้งชิ้นสำรองเพิ่ม") · editor = { action, host_code, asset_id }
  function partChangeEditor({ ctx, rows, editor, busy }) {
    const part = editor.action === "install" ? null : model.findInstalledPart(ctx, editor.host_code, editor.asset_id);
    if (editor.action !== "install" && !part) return "";
    let body = "";
    let title = "";
    let blocked = "";
    if (editor.action === "replace") {
      title = `เปลี่ยน ${model.partAssetLabel(part)}`;
      const groups = model.availableSpares(ctx, rows, { typeCode: part.type_code });
      if (!groups.length) blocked = `ไม่มีชิ้นสำรองชนิด ${part.type_name ?? part.type_code} ในทะเบียน (เลือกได้เฉพาะชนิดเดียวกัน) กรุณาเพิ่มชิ้นสำรองในทะเบียนอุปกรณ์ก่อน`;
      body = `${spareSearchField()}
        <div class="field" data-field="new_asset_id"><label for="itrp-pc-spare">ชิ้นสำรองที่จะใส่แทน (ชนิด ${esc(part.type_name ?? part.type_code)}) ${REQUIRED}</label><select class="select" id="itrp-pc-spare" name="new_asset_id" data-spare-type="${esc(part.type_code)}">${spareOptions(groups)}</select></div>
        ${resultStatusField("broken")}${slotField("ไม่กรอก = ใช้ช่องเดิมของชิ้นที่ถอด")}${noteField()}`;
    } else if (editor.action === "remove") {
      title = `ถอด ${model.partAssetLabel(part)} ออกจากเครื่อง`;
      body = `${resultStatusField("broken")}${noteField()}`;
    } else if (editor.action === "move") {
      title = `ย้าย ${model.partAssetLabel(part)} ไปเครื่องอื่น`;
      const targets = model.availableMoveTargets(ctx, editor.host_code);
      if (!targets.length) blocked = "ไม่มีเครื่องปลายทางในทะเบียน";
      body = `<div class="field" data-field="to_host_code"><label for="itrp-pc-target">เครื่องปลายทาง (พิมพ์รหัสหรือเลือกจากรายการ) ${REQUIRED}</label><input class="input" id="itrp-pc-target" name="to_host_code" list="itrp-pc-target-list" maxlength="50" autocomplete="off" autocapitalize="characters" spellcheck="false"><datalist id="itrp-pc-target-list">${targets.map((target) => `<option value="${esc(target.code)}" label="${esc(target.name)}"></option>`).join("")}</datalist></div>
        ${slotField("ไม่กรอก = ล้างช่องเดิม (ชิ้นส่วนอยู่ในเครื่องปลายทางโดยไม่ระบุช่อง)")}${noteField()}`;
    } else {
      title = `ติดตั้งชิ้นสำรองเพิ่มในเครื่อง ${editor.host_code}`;
      const groups = model.availableSpares(ctx, rows);
      if (!groups.length) blocked = "ไม่มีชิ้นสำรองในทะเบียน (เลือกได้เฉพาะชิ้นที่สถานะสำรองและยังไม่ผูกเครื่อง)";
      body = `${spareSearchField()}
        <div class="field" data-field="asset_id"><label for="itrp-pc-spare">ชิ้นสำรองที่จะติดตั้ง ${REQUIRED}</label><select class="select" id="itrp-pc-spare" name="asset_id" data-spare-type="">${spareOptions(groups, { grouped: true })}</select></div>
        ${slotField("")}${noteField()}`;
    }
    return `<form class="itrp-partchg-editor" id="itrp-partchg-editor" data-pc-editor novalidate>
      <h4>${esc(title)}</h4>
      <div class="itrp-partchg-editor-message" data-pc-editor-message role="alert"></div>
      ${blocked ? `<p class="rf-callout is-warn" role="status">${esc(blocked)}</p>` : body}
      <div class="form-actions">${pcButton("editor-cancel", "ยกเลิก", { disabled: busy })}${blocked ? "" : `<button type="submit" class="btn is-primary small"${busy ? " disabled" : ""}>เพิ่มเข้ารายการ</button>`}</div>
    </form>`;
  }

  // รายละเอียดรองของชิ้นส่วน (รุ่น / ซีเรียล / ที่เก็บ) ที่ยังไม่อยู่ในชื่อ
  function partExtraText(part, label) {
    return [part.model, part.serial ? `S/N ${part.serial}` : "", part.place].map((bit) => String(bit ?? "").trim()).filter((bit) => bit && !label.includes(bit)).join(" · ");
  }

  const PART_CHANGE_VISIBLE_STATUSES = ["in_progress", "it_closed"];

  // การ์ดบันทึกการเปลี่ยนชิ้นส่วน (ผู้ดูแลงาน IT) · ctx = model.normalizePartContext · rows = รายการที่เลือกไว้ยังไม่บันทึก
  // message = ข้อความ (HTML ที่ escape แล้ว) เหนือรายการ · errorRow = เลขแถว (เริ่ม 1) ที่ฐานข้อมูลบอกว่าผิด
  function partChangesCard({ ctx, rows = [], editor = null, busy = false, message = "", errorRow = null } = {}) {
    const open = (inner) => `<section class="card itrp-partchg-card" id="itrp-partchg-card" aria-labelledby="itrp-partchg-title"${busy ? ' aria-busy="true"' : ""}><h2 id="itrp-partchg-title">เปลี่ยน / ย้ายชิ้นส่วน</h2>${inner}</section>`;
    // ใบที่ยังไม่ถึงขั้นทำงาน/ส่งงาน (หรือปิดไปแล้ว) และบันทึกไม่ได้ = ไม่มีอะไรให้ทำ ซ่อนการ์ดทั้งใบ ไม่ต้องโชว์คำเตือน
    // ใบที่กำลังทำ/ส่งงานแล้วแต่บันทึกไม่ได้ (เช่น ไม่มีรหัสเครื่อง) ยังแสดงเหตุผลให้ IT รู้ว่าต้องแก้อะไร
    if (!ctx.canApply && !PART_CHANGE_VISIBLE_STATUSES.includes(ctx.status)) return "";
    if (!ctx.canApply) return open(`<p class="rf-callout is-warn" role="status">${esc(ctx.blockedReason || "ยังบันทึกการเปลี่ยนชิ้นส่วนไม่ได้")}</p>`);
    const used = model.usedPartIds(rows);
    const editorHtml = editor ? partChangeEditor({ ctx, rows, editor, busy }) : "";
    const partRow = (host, part) => {
      const pending = used.has(part.id);
      const label = model.partAssetLabel(part);
      const extra = partExtraText(part, label);
      const actions = model.canChangePart(part) && !pending
        ? ["replace", "remove", "move"].map((action) => pcButton(action, model.partActionLabel(action), { host: host.code, asset: part.id, disabled: busy, aria: `${model.partActionLabel(action)} ${label}` })).join("")
        : "";
      const editingThis = editor && editor.action !== "install" && editor.host_code === host.code && editor.asset_id === part.id;
      return `<li class="itrp-partchg-part${pending ? " is-pending" : ""}" data-asset="${esc(part.id)}">
        <div class="itrp-partchg-part-main"><strong>${esc(label)}</strong> <span class="badge itrp-partchg-status is-${esc(part.status)}">${esc(model.partAssetStatusLabel(part.status))}</span>${part.slot ? ` <span class="muted small">ช่อง ${esc(part.slot)}</span>` : ""}${extra ? ` <span class="muted small">${esc(extra)}</span>` : ""}${pending ? ' <span class="badge itrp-partchg-pending">รอบันทึก</span>' : ""}</div>
        ${actions ? `<div class="itrp-partchg-part-actions">${actions}</div>` : ""}
        ${editingThis ? editorHtml : ""}
      </li>`;
    };
    const hostHtml = ctx.hosts.map((host) => {
      const groups = model.partGroups(host.parts);
      return `<section class="itrp-partchg-host" data-host="${esc(host.code)}" aria-label="เครื่อง ${esc(host.code)}">
        <h3>${esc(host.code)}${host.device?.name ? ` <span class="muted small">${esc(host.device.name)}</span>` : ""} <span class="badge itrp-partchg-source">${esc(model.partHostSourceLabel(host.source) || "เครื่องของใบ")}</span></h3>
        ${groups.length ? groups.map((group) => `<div class="itrp-partchg-group"><h4>${esc(group.typeName)}</h4><ul class="itrp-partchg-parts">${group.items.map((part) => partRow(host, part)).join("")}</ul></div>`).join("") : '<p class="muted small">ยังไม่มีชิ้นส่วนที่ผูกกับเครื่องนี้ในทะเบียน</p>'}
        <div class="itrp-partchg-host-actions">${pcButton("install", "ติดตั้งชิ้นสำรองเพิ่ม", { host: host.code, disabled: busy })}</div>
        ${editor && editor.action === "install" && editor.host_code === host.code ? editorHtml : ""}
      </section>`;
    }).join("");
    const pendingHtml = rows.length
      ? `<div class="itrp-partchg-pending-box"><h3>รายการที่เลือก <span class="detail-section-count">${rows.length}/${ctx.max}</span></h3>
        <ol class="itrp-partchg-pending-list">${rows.map((row, index) => `<li class="itrp-partchg-pending-row${errorRow === index + 1 ? " is-error" : ""}" data-pc-line="${index + 1}"><span class="itrp-text">${esc(model.partChangeSummary(row, ctx))}</span>${pcButton("remove-row", "ลบ", { index, disabled: busy, aria: `ลบรายการที่ ${index + 1}` })}</li>`).join("")}</ol>
        <div class="form-actions"><button type="button" class="btn is-primary" data-pc-act="save"${busy ? " disabled" : ""}>บันทึกการเปลี่ยนชิ้นส่วน (${rows.length} รายการ)</button></div></div>`
      : '<p class="muted small">ยังไม่ได้เลือกรายการ · กดปุ่มที่ชิ้นส่วนเพื่อเปลี่ยน ถอด หรือย้าย แล้วกดบันทึกทีเดียว</p>';
    return open(`<p class="muted small">เลือกรายการกับเครื่องของใบนี้ได้ครั้งละไม่เกิน ${ctx.max} รายการ แล้วกดบันทึกทีเดียว ระบบอัปเดตทะเบียนอุปกรณ์พร้อมกัน ถ้ามีแถวไหนผิดจะไม่บันทึกเลย · ประวัติที่บันทึกแล้วแก้หรือลบไม่ได้</p>
      <div id="itrp-partchg-message" role="status">${message}</div>
      ${hostHtml}${pendingHtml}`);
  }

  // โหลดข้อมูลชิ้นส่วนไม่สำเร็จ (เน็ตหลุด) · ผู้ดูแลงาน IT ลองใหม่ได้โดยไม่ต้องโหลดทั้งหน้า
  const partChangesLoadFailed = () => `<section class="card itrp-partchg-card" aria-labelledby="itrp-partchg-title"><h2 id="itrp-partchg-title">เปลี่ยน / ย้ายชิ้นส่วน</h2><p class="muted small">โหลดข้อมูลชิ้นส่วนไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่</p><div class="form-actions">${pcButton("reload", "ลองอีกครั้ง")}</div></section>`;

  // ใบทั้งใบ · ปุ่มซ่อนตาม allowed_actions อยู่แล้ว (ฟอร์มถาม/ส่งงาน/แก้ไขงานวาดเฉพาะผู้ที่มีปุ่มนั้น)
  function detailPage(detail, { back, costField = false, costEdit = false } = {}) {
    const buttons = model.actionButtons(detail.allowed_actions);
    const has = (action) => buttons.some((button) => button.action === action);
    // ผู้อนุมัติ (มีปุ่มอนุมัติ/ไม่อนุมัติ) ต้องเห็นไฟล์แนบก่อนตัดสินใจ: ยกการ์ด "ไฟล์แนบ" ขึ้นเหนือการ์ดปุ่ม · บทบาทอื่นลำดับเดิมทุกอย่าง
    const canDecide = has("approve") || has("reject");
    const pending = has("provide_info") ? model.pendingQuestion(detail) : null;
    const comments = model.commentRows(detail);
    const hasFiles = model.allFiles(detail).length > 0;
    const requested = model.requestDevices(detail);
    // ผู้ที่ตัดสินใจรับงาน/ขอแก้ไขได้ เห็นไฟล์ผลงานของ IT ใกล้ปุ่มนั้น (คนอื่นเห็นในการ์ดบันทึกการซ่อมตามปกติ)
    const resultNearActions = (has("receive") || has("request_rework")) && model.reportFiles(model.repairReports(detail).latest).length > 0;
    return page(`${detailHead(detail, back)}
      <div class="detail-grid">
        <div class="stack"${hasFiles ? ' id="attachment-gallery"' : ""}>
          ${pending ? answerCard(pending) : ""}
          ${canDecide ? initialFilesCard(initialFiles(detail)) : ""}
          ${resultNearActions ? resultFilesCard(detail) : ""}
          ${actionsCard(buttons)}
          ${has("complete") ? completeFormCard({ seeds: model.completionDeviceSeeds(detail), costField }) : ""}
          ${has("request_rework") ? reworkFormCard() : ""}
          ${has("request_info") ? askFormCard() : ""}
          <section class="card itrp-facts" aria-labelledby="itrp-facts-title"><h2 id="itrp-facts-title">ข้อมูลใบแจ้งซ่อม</h2>
            <dl class="definition-grid">
              ${requested.isNew
                ? fact("เครื่องคอม", deviceCodeLink(requested.hostText) || "—")
                : `${fact("รหัสเครื่องคอมพิวเตอร์", deviceCodeLink(detail.asset_code ?? "") || "—")}
              ${fact("ชื่อเครื่องคอมพิวเตอร์ / อุปกรณ์", deviceNameHtml(detail.device_name))}`}
              ${fact("ประเภทคำขอ", esc(model.requestKindText(detail.request_kind, detail.request_kind_note)))}
              ${requested.isNew ? "" : fact("ประเภทงานซ่อม", esc(model.repairTargetText(detail.repair_target, detail.repair_target_note)))}
              ${fact("อาการเสีย", esc(detail.symptom), true)}
            </dl>${requestedDevicesTable(requested)}
          </section>
          ${reportCards(detail, { skipLatestFiles: resultNearActions, costEdit })}
          ${partChangesPlaceholders()}
          ${commentsCard(comments, { pendingId: detail.info_pending?.comment_id ?? null, hideId: pending ? pending.commentId : null })}
          ${filesAndReworks(detail, { skipInitial: canDecide })}
        </div>
        <aside class="stack">
          <section class="card itrp-print-card"><h2>เอกสาร</h2><div class="action-panel-buttons"><a class="btn secondary" id="itrp-print" href="${esc(model.repairUrl("print", { id: detail.id }))}">พิมพ์ใบแจ้งซ่อม (A4)</a></div></section>
          ${historyCard(detail.events ?? [], detail.requester)}
        </aside>
      </div>`);
  }

  /* ---------- หน้าพิมพ์ A4 (เลย์เอาต์ตามฟอร์มกระดาษ "ใบแจ้งซ่อมคอมพิวเตอร์" 1 หน้า) ---------- */
  // วงกลมทึบ = ตัวที่เลือก (ใช้ตัวอักษร ● ○ ไม่พึ่งสีพื้นหลัง จึงพิมพ์ขาวดำได้) · ☑ ☐ ใช้กับช่องสรุปผลการซ่อม
  const radio = (on) => `<span class="itrp-radio" aria-hidden="true">${on ? "●" : "○"}</span>`;
  const box = (checked) => `<span class="itrp-box" aria-hidden="true">${checked ? "☑" : "☐"}</span>`;
  // ตัวเลือกวงกลมบนกระดาษ: options = รายการตัวเลือก · selected = ค่าที่เลือก · extra(option) = ข้อความต่อท้ายตัวเลือกที่เลือก (เช่น "(ระบุ: …)") · ไม่มีค่าที่เลือก = วงกลมโล่งทั้งหมด
  const printChoices = (options, selected, extra = () => "") => options.map((option) => {
    const on = option.value === selected;
    const more = on ? extra(option) : "";
    return `<span class="itrp-choice-print" data-option="${esc(option.value)}"${on ? ' data-selected="1"' : ""}>${radio(on)} ${esc(option.label)}${more ? ` ${more}` : ""}</span>`;
  }).join("");
  const blank = (text) => (text ? esc(text) : '<span class="itrp-blank-line"></span>');
  const MIN_PART_ROWS = 4; // แถวอะไหล่ขั้นต่ำบนกระดาษ (เกินให้ต่อแถว)
  // กล่องลายเซ็น: ชื่อ + วันที่และเวลาที่กดในระบบ · ว่าง = เว้นช่อง · remark = หมายเหตุใต้ชื่อ (อนุมัติครั้งเดียวนับทั้งสองขั้น ฯลฯ)
  const signBox = (key, label, sign) => `<div class="itrp-sign" data-slot="${key}">
        <div class="itrp-sign-label">${esc(label)}</div>
        <div class="itrp-sign-name">${esc(sign.name ?? "")}</div>
        ${sign.remark ? `<div class="itrp-sign-remark">(${esc(sign.remark)})</div>` : ""}
        <div class="itrp-sign-time">${sign.at ? esc(model.formatDateTime(sign.at)) : ""}</div>
      </div>`;

  // ประวัติการแก้ไขงานบนกระดาษ: ตารางทุกรอบ (ครั้งที่ · วันที่ขอ · รายละเอียดที่ต้องแก้ · กำหนดเสร็จ) ไม่มีรอบ = ไม่มีส่วนนี้ · ต่อท้ายฟอร์ม (ถ้ามีจะล้นไปหน้าถัดไป)
  function printReworks(rounds) {
    if (!rounds.length) return "";
    return `<h2 class="itrp-sheet-section">ประวัติการแก้ไขงาน</h2>
        <table class="itrp-sheet-table itrp-sheet-reworks"><thead><tr><th>ครั้งที่</th><th>ขอเมื่อ / โดย</th><th>รายละเอียดที่ต้องแก้</th><th>กำหนดเสร็จ</th></tr></thead><tbody>${rounds.map((round) => `<tr>
          <td class="itrp-center">${round.roundNo}</td>
          <td>${esc(model.formatDateTime(round.createdAt))}<br>${esc(round.requestedBy)}</td>
          <td class="itrp-sheet-text">${esc(round.details)}</td>
          <td>${esc(model.formatDate(round.dueDate))}</td></tr>`).join("")}</tbody></table>`;
  }
  // ประวัติถาม-ตอบบนกระดาษ: ตารางทุกข้อความ (ลำดับ · ถาม/ตอบ · ขั้น · โดย · วันเวลา · ข้อความ) ไม่มีข้อความ = ไม่มีส่วนนี้
  function printComments(rows) {
    if (!rows.length) return "";
    return `<h2 class="itrp-sheet-section">ประวัติถาม-ตอบ</h2>
        <table class="itrp-sheet-table itrp-sheet-comments"><thead><tr><th>ลำดับ</th><th>ถาม/ตอบ</th><th>ขั้น</th><th>โดย</th><th>วันเวลา</th><th>ข้อความ</th></tr></thead><tbody>${rows.map((row) => `<tr>
          <td class="itrp-center">${row.no}</td>
          <td>${esc(row.kindLabel)}</td>
          <td>${esc(row.stageLabel)}</td>
          <td>${esc(row.by)}</td>
          <td>${esc(model.formatDateTime(row.at))}</td>
          <td class="itrp-sheet-text">${esc(row.body)}</td></tr>`).join("")}</tbody></table>`;
  }

  // ประวัติเปลี่ยน/ย้ายชิ้นส่วน (ตารางเล็กท้ายใบ) · items = model.partChangeItems · ไม่มีรายการ = ไม่มีส่วนนี้
  function printPartChanges(items) {
    if (!items.length) return "";
    return `<h2 class="itrp-sheet-section">ประวัติการเปลี่ยน / ย้ายชิ้นส่วน</h2>
        <table class="itrp-sheet-table itrp-sheet-partchg"><thead><tr><th>ลำดับ</th><th>วันเวลา</th><th>เครื่อง</th><th>รายการ</th><th>ผู้บันทึก</th></tr></thead><tbody>${items.map((item) => `<tr>
          <td class="itrp-center">${item.no}</td>
          <td>${esc(item.atText)}</td>
          <td>${esc(item.host)}</td>
          <td class="itrp-sheet-text">${esc(item.text)}${item.slot ? ` · ช่อง ${esc(item.slot)}` : ""}${item.note ? ` · ${esc(item.note)}` : ""}</td>
          <td>${esc(item.by)}</td></tr>`).join("")}</tbody></table>`;
  }

  function printSheet(detail, { partChanges = [] } = {}) {
    const isTest = Boolean(detail.is_test) || model.isTestDoc(detail.doc_no);
    const latest = model.repairReports(detail).latest;
    const report = model.reportView(latest);
    const sign = model.printSignoffs(detail);
    const outcome = model.printOutcome(detail);
    const requestedInfo = model.requestDevices(detail);
    const duration = workDuration(detail);
    // ข้อความ "(ระบุ: …)" ต่อท้ายเฉพาะตัวเลือก "อื่นๆ" ที่ถูกเลือก
    const otherNote = (note) => (option) => (option.value === "other" ? `(ระบุ: ${esc(note ?? "")})` : "");
    const kindChoices = printChoices(model.REQUEST_KINDS, detail.request_kind, otherNote(detail.request_kind_note));
    const targetChoices = printChoices(model.REPAIR_TARGETS, detail.repair_target, otherNote(detail.repair_target_note));
    // สรุปสาเหตุ/การตรวจซ่อม มาจากบันทึกการซ่อมชุดล่าสุด (ยังไม่เคยส่งงาน = วงกลมโล่งทั้งหมด) · ส่งซ่อมที่ = สถานที่ · เรียกผู้ซ่อมภายนอก = ชื่อผู้ซ่อมถ้ามี
    const causeChoices = printChoices(model.CAUSE_KINDS, latest?.cause_kind, otherNote(latest?.cause_kind_note));
    const methodChoices = printChoices(model.REPAIR_METHODS, latest?.repair_method, (option) => {
      const vendor = esc(latest?.repair_vendor ?? "");
      if (option.value === "sent_out") return `<span class="itrp-underline">${vendor}</span>`;
      return option.value === "external_onsite" && vendor ? `(${vendor})` : "";
    });
    const partRows = report?.parts ?? [];
    const blankRows = Math.max(0, MIN_PART_ROWS - partRows.length);
    const partsBody = [
      ...partRows.map((part) => `<tr><td class="itrp-center">${esc(part.no)}</td><td>${esc(part.item)}</td><td class="itrp-right">${esc(part.quantity)}</td><td class="itrp-right">${esc(part.price)}</td><td>${esc(part.note)}</td></tr>`),
      ...Array.from({ length: blankRows }, (_, index) => `<tr class="itrp-part-blank"><td class="itrp-center">${partRows.length + index + 1}</td><td></td><td></td><td></td><td></td></tr>`),
    ].join("");
    return `<article class="itrp-sheet${isTest ? " is-test" : ""}" aria-label="${esc(FORM_TITLE)} ${esc(detail.doc_no)}">
        ${isTest ? '<div class="itrp-watermark" aria-hidden="true">ทดสอบ</div>' : ""}
        <header class="itrp-sheet-title">
          <img class="itrp-sheet-logo" src="./icons/icon-192.png" alt="">
          <h1>${esc(FORM_TITLE)}${detail.is_urgent ? ' <span class="itrp-urgent-mark">(งานด่วน)</span>' : ""}</h1>
          <div class="itrp-docbox"><span>เลขที่ใบแจ้งซ่อม</span><strong>${esc(detail.doc_no)}</strong></div>
        </header>
        ${isTest ? '<p class="itrp-test-note">ใบทดสอบ — ไม่ใช่เอกสารจริง</p>' : ""}
        <table class="itrp-sheet-table"><tbody>
          <tr><th scope="row">ผู้แจ้งซ่อม</th><td>${esc(detail.requester?.full_name ?? "—")}</td><th scope="row">หน่วยงาน</th><td>${esc(detail.department?.name_th ?? "—")}</td></tr>
          <tr><th scope="row">วันที่แจ้งซ่อม</th><td>${esc(model.formatDateOf(detail.created_at))}</td><th scope="row">เวลา</th><td>${esc(model.formatTimeOf(detail.created_at))}</td></tr>
          ${requestedInfo.isNew
    ? `<tr><th scope="row">เครื่องคอม</th><td>${esc(requestedInfo.hostText)}</td><th scope="row">อุปกรณ์ที่แจ้ง</th><td>${esc(model.requestDevicesInline(detail))}</td></tr>`
    : `<tr><th scope="row">รหัสเครื่องคอมพิวเตอร์</th><td>${esc(detail.asset_code ?? "")}</td><th scope="row">ชื่อเครื่อง / อุปกรณ์</th><td>${esc(detail.device_name)}</td></tr>`}
          <tr><th scope="row">ประเภทคำขอ</th><td colspan="3">${kindChoices}</td></tr>
          <tr><th scope="row">ประเภทงานซ่อม</th><td colspan="3">${targetChoices}</td></tr>
        </tbody></table>
        <div class="itrp-symptom-row">
          <div class="itrp-symptom"><div class="itrp-sheet-label">ระบุอาการเสีย-ขัดข้องที่เกิดขึ้นเบื้องต้น</div><div class="itrp-sheet-text itrp-symptom-text">${esc(detail.symptom)}</div></div>
          ${signBox("approver", "ลงชื่อผู้อนุมัติ", sign.approver)}
        </div>
        <div class="itrp-band">สำหรับแผนก IT.</div>
        <table class="itrp-sheet-table"><tbody>
          <tr><th scope="row">สาเหตุ</th><td class="itrp-sheet-text">${esc(report?.cause ?? "")}</td></tr>
          <tr><th scope="row">สรุปสาเหตุเกิดจาก</th><td>${causeChoices}</td></tr>
          <tr><th scope="row">การตรวจซ่อม</th><td>${methodChoices}</td></tr>
          <tr><th scope="row">การซ่อม-แก้ไขที่เกิดขึ้น</th><td class="itrp-sheet-text">${esc(report?.repairAction ?? "")}</td></tr>
          <tr><th scope="row">เอกสารสำคัญอ้างอิง ใบ PR./PO.No.</th><td>${esc(report?.prPoNo ?? "")}</td></tr>
          ${report?.costs ? `<tr><th scope="row">ค่าใช้จ่ายในการซ่อม</th><td>${costFacts(report.costs)}</td></tr>` : ""}
        </tbody></table>
        <table class="itrp-sheet-table itrp-sheet-parts"><thead><tr><th>ลำดับ</th><th>รายการอะไหล่ / วัสดุที่ใช้</th><th>จำนวน</th><th>ราคา</th><th>หมายเหตุ</th></tr></thead><tbody>${partsBody}</tbody></table>
        <table class="itrp-sheet-table"><tbody>
          <tr><th scope="row">เริ่มดำเนินการซ่อม</th><td>วันที่ ${blank(model.formatDateOf(detail.started?.at))} เวลา ${blank(model.formatTimeOf(detail.started?.at))}</td><th scope="row">ซ่อมเสร็จ</th><td>วันที่ ${blank(model.formatDateOf(detail.completed?.at))} เวลา ${blank(model.formatTimeOf(detail.completed?.at))}</td></tr>
          <tr><th scope="row">รวมเวลาในการซ่อม</th><td>${blank(duration?.text ?? "")}</td><th scope="row">ช่างผู้ดำเนินการซ่อม</th><td>${blank(detail.completed?.by ?? "")}</td></tr>
        </tbody></table>
        ${duration?.note ? `<p class="itrp-sheet-note">หมายเหตุ: รวมเวลาในการซ่อม ${esc(duration.note)}</p>` : ""}
        ${report?.files?.length ? `<p class="itrp-sheet-note itrp-sheet-result-files">แนบรูป/ไฟล์ผลงานในระบบ ${esc(report.files.length)} ไฟล์ (ดูได้ในหน้ารายละเอียดใบ)</p>` : ""}
        <div class="itrp-outcome"><strong>สรุปผลการซ่อม</strong> <span class="itrp-outcome-item" data-outcome="complete">${box(outcome.complete)} ใช้งานได้สมบูรณ์</span> <span class="itrp-outcome-item" data-outcome="rework">${box(outcome.rework)} ส่งแก้ไข เลขที่ <span class="itrp-blank-line"></span></span></div>
        <div class="itrp-signs">
          ${signBox("delivered", "ส่งมอบงาน (แผนก IT)", sign.delivered)}
          ${signBox("received", "รับมอบงาน", sign.received)}
          ${signBox("acknowledged", "รับทราบ ฝ่ายบริหาร", sign.acknowledged)}
        </div>
        ${printReworks(model.reworkRounds(detail))}
        ${printComments(model.commentRows(detail))}
        ${printPartChanges(partChanges)}
        <p class="itrp-sheet-note">ลงนามอิเล็กทรอนิกส์ผ่านระบบ (ชื่อและวันเวลาตามที่กดในระบบ) · สถานะใบแจ้งซ่อม ณ ที่พิมพ์: ${esc(model.statusLabel(detail.status))}</p>
      </article>`;
  }

  function printPage(detail, { partChanges = [] } = {}) {
    return page(`<div class="itrp-print-toolbar no-print">
        <a class="btn secondary" href="${esc(orderHref(detail.id))}">‹ กลับไปรายละเอียด</a>
        <button type="button" class="btn is-primary" id="itrp-print-button">พิมพ์</button>
      </div>
      ${printSheet(detail, { partChanges })}`, { showDevNotice: false });
  }

  /* ---------- ตั้งค่า (it_admin) ---------- */
  // รายชื่อทีม IT อ่านอย่างเดียว: ใช้ชุดเดียวกับใบสั่งงาน IT (ตาราง itwo_staff) การแก้สิทธิ์ทำที่ใบสั่งงาน IT ไม่ใช่ที่นี่
  function staffTable({ staff }) {
    if (!staff.length) return emptyBlock("ยังไม่มีรายชื่อทีม IT");
    return table({
      label: "ทีม IT ของใบแจ้งซ่อม",
      columns: [
        { key: "who", label: "พนักงาน", role: "subject" },
        { key: "roles", label: "สิทธิ์" },
      ],
      rows: staff.map((row) => ({
        cells: {
          who: `<strong class="register-title">${esc(row.full_name)}</strong>${subText([row.employee_no, row.department_name, row.is_active ? "" : "ปิดใช้งานแล้ว"].filter(Boolean).join(" · "))}`,
          roles: esc(model.staffRoleText(row)),
        },
      })),
    });
  }

  // counter = ผลของ app_itrp_get_doc_counter · ตั้งเลขถัดไปได้เฉพาะเดินหน้า
  function docCounterCard(counter) {
    if (!counter) return "";
    return `<section class="card itrp-counter" aria-labelledby="itrp-counter-title"><h2 id="itrp-counter-title">เลขที่เอกสารถัดไป</h2>
      <p class="itrp-counter-no"><span class="request-no">${esc(counter.next_doc_no)}</span></p>
      <form id="itrp-counter-form" novalidate>
        <div class="field" data-field="next_seq"><label for="itrp-next-seq">ตั้งเลขถัดไปเป็น</label><input class="input" id="itrp-next-seq" name="next_seq" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="${esc(String(counter.next_seq + 1))}"><small>ตั้งได้เฉพาะเดินหน้า (ใช้ต่อจากทะเบียนกระดาษ เช่น 51) ถอยหลังหรือซ้ำเลขที่ใช้แล้วไม่ได้ และมีบันทึกการตั้งเลขที่ลบไม่ได้</small></div>
        <div class="form-actions"><button type="submit" class="btn is-primary">ตั้งเลขถัดไป</button></div>
      </form></section>`;
  }

  function settingsPage({ staff, counter }) {
    return `<div class="stack">
      <section class="card" aria-labelledby="itrp-staff-title"><h2 id="itrp-staff-title">ทีม IT</h2>
        <p class="muted small">รายชื่อเดียวกับใบสั่งงาน IT (ดูอย่างเดียว) ถ้าต้องการเพิ่มหรือแก้สิทธิ์ ให้แก้ที่แท็บตั้งค่าของใบสั่งงาน IT</p>
        ${staffTable({ staff })}
      </section>
      ${docCounterCard(counter)}
    </div>`;
  }

  // ล้างข้อมูลใบแจ้งซ่อมทดสอบ: เฉพาะ admin ตัวจริงที่อยู่ในโหมดทดสอบ (state.sandbox ตั้งโดย app.js)
  const purgeRow = () => `<div class="itrp-purge"><button type="button" class="btn danger small" id="itrp-purge">ล้างข้อมูลใบแจ้งซ่อมทดสอบ</button></div>`;

  const api = { head, newButton, tabs, page, errorCard, mineList, approvalsList, itList, orderForm, orderReview, hostStatus, pickTypes, devicePicker, requestedDevicesTable, setDeviceLinks, deviceCodeLink, uploadPanel, detailPage, detailHead, completeFormCard, partRow, deviceRow, devicesTable, codeOptions, vendorLabel, reworkFormCard, askFormCard, answerCard, commentsCard, reportCards, resultFilesCard, partsTable, printComments, reworkRoundsCard, filesAndReworks, historyCard, actionsCard, partChangesCard, partChangesLoadFailed, partChangeEditor, partChangesHistoryCard, spareOptions, printPartChanges, printSheet, printPage, settingsPage, staffTable, docCounterCard, purgeRow, testTag };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_ITRP_PAGES = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
