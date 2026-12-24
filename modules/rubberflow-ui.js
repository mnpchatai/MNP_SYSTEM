// RubberFlow MES (แผนก RB โหมดทดสอบ) — ชิ้นส่วน HTML ที่ใช้ร่วมกันทุกหน้า (ui.jsx ของต้นแบบ แปลงจาก React เป็นสตริง HTML)
// รวมกราฟ SVG (แทน recharts) และบาร์โค้ด Code 39 (เครื่องสแกนแบบยิงและกล้องอ่านได้ · ตัวอ่านจากกล้องใช้ตาราง CODE39 ตัวเดียวกัน ดู rubberflow-scanner.js · ป้ายมี QR คู่กันด้วย ดู rubberflow-documents.js)
// ไม่แตะ DOM เอง: ทุกฟังก์ชันคืน HTML ส่วนการผูก event อยู่ที่ modules/module-rubberflow.js
// โหลดหลัง modules/rubberflow-rules.js ก่อนไฟล์หน้า — ใช้ escapeHtml ของ app.js (เทสต์ส่ง stub เข้ามาทาง globalThis)
(function (root) {
  const rules = root.MNP_RUBBERFLOW_RULES;
  const esc = (value) => root.escapeHtml(value);
  const attr = (value) => esc(value ?? "");
  const n2 = (number) => String(Math.round(Number(number) * 100) / 100);

  // ---------- ป้ายสถานะ ----------
  const STATUS = Object.freeze({
    planned: ["", "วางแผน"], released: ["info", "ปล่อยผลิต"], in_progress: ["info", "กำลังผลิต"], on_hold: ["warn", "พักงาน"],
    completed: ["good", "เสร็จสิ้น"], cancelled: ["", "ยกเลิก"],
    pass: ["good", "ผ่าน"], hold: ["warn", "กักรอตัดสิน"], fail: ["bad", "ไม่ผ่าน"],
    weighing: ["warn", "ค้างจ่าย"], issued: ["info", "จ่ายครบ รอผสม"], consumed: ["good", "ใช้ผสมแล้ว"],
    in_transit: ["warn", "รอรับมอบ"], received: ["good", "รับมอบแล้ว"],
    open: ["info", "เปิดอยู่"], closed: ["good", "ปิดแล้ว"],
    available: ["good", "พร้อมใช้"], expired: ["bad", "หมดอายุ (บล็อก)"], empty: ["", "หมด"],
    pending_wh: ["warn", "รอ WH รับเข้า"], in_stock: ["good", "ในคลัง"], shipped: ["info", "ส่งมอบแล้ว"],
    draft: ["warn", "รออนุมัติ"], approved: ["good", "อนุมัติแล้ว"], superseded: ["", "ถูกแทนที่"],
    critical: ["bad", "วิกฤต"], major: ["warn", "ร้ายแรง"], minor: ["", "เล็กน้อย"],
  });
  const badge = (tone, text) => `<span class="rf-badge${tone ? ` is-${esc(tone)}` : ""}">${esc(text)}</span>`;
  const status = (value) => {
    const [tone, label] = STATUS[value] ?? ["", value];
    return badge(tone, label);
  };
  const statusLabel = (value) => STATUS[value]?.[1] ?? String(value ?? "");
  // ธงด่วน: หน้าตาเดียวกับทั้งระบบ (.badge.urgent-flag)
  const urgent = (text = "ด่วน") => `<span class="badge urgent-flag">${esc(text)}</span>`;

  // ---------- ไอคอน (ไอคอนเส้นชุดเดียวกับระบบหลักจาก modules/ui-icons.js ประจำโมดูลและโทนแจ้งเตือน ใช้ในเมนูข้าง หัวหน้า และกล่องแจ้งเตือน สไตล์ .rf-ico ใน styles.css) ----------
  // ค่า = ชื่อไอคอนใน MNP_UI_ICONS.PATHS (อ้างตอนวาด เพราะเทสต์โหลดไฟล์นี้แยก)
  const ICONS = Object.freeze({
    dashboard: "factory", work: "clipboard-check", orders: "clipboard", recipes: "flask", requisition: "scale", mixing: "mix", extrusion: "ruler", curing: "flame", finishing: "box", wip: "cycle",
    gantt: "calendar", quality: "shield", ncr: "shield", spc: "chart", trace: "search", warehouse: "warehouse", molds: "mold", audit: "history",
    bad: "error", warn: "warning", good: "approve", info: "info",
  });
  const icon = (id) => (ICONS[id] ? `<span class="rf-ico" aria-hidden="true">${root.MNP_UI_ICONS.icon(ICONS[id])}</span>` : "");

  // ---------- โครงหน้า ----------
  // api.module = หน้าปัจจุบัน (shell ตั้งก่อนวาด) ใช้ใส่ไอคอนของหน้าไว้หน้าชื่อ
  // คำอธิบายของหน้าอยู่หลังปุ่ม ⓘ ท้ายชื่อหน้า (ตัวเดียวกับทั้งระบบ modules/dashboard-notes.js) ไม่เป็นย่อหน้าถาวร
  const headingWithNote = (title, desc) => (desc && root.MNP_NOTES ? root.MNP_NOTES.heading("h1", esc(title), `<p>${esc(desc)}</p>`) : `<h1>${esc(title)}</h1>${desc ? `<p>${esc(desc)}</p>` : ""}`);
  const pageHead = (title, desc = "", actions = "") => `<header class="rf-pagehead"><div class="rf-pagehead-main">${api.module && ICONS[api.module] ? `<span class="rf-mod-ico" aria-hidden="true">${icon(api.module)}</span>` : ""}<div>${headingWithNote(title, desc)}</div></div>${actions ? `<div class="rf-row">${actions}</div>` : ""}</header>`;
  // การ์ด: title/actions เป็น HTML ที่ escape แล้ว (ชื่อการ์ดบางอันมีป้าย) body เป็น HTML
  const card = (body, { title = "", actions = "", flush = false, className = "" } = {}) => `<section class="card rf-card${className ? ` ${className}` : ""}">${title || actions ? `<div class="rf-card-head"><h2>${title}</h2><div class="rf-row">${actions}</div></div>` : ""}<div class="rf-card-body${flush ? " is-flush" : ""}">${body}</div></section>`;
  const stat = ({ label, value, sub = "", tone = "" }) => `<div class="card rf-stat${tone ? ` is-${esc(tone)}` : ""}"><span class="rf-stat-label">${esc(label)}</span><strong class="rf-stat-value">${esc(value)}</strong>${sub ? `<span class="rf-stat-sub">${esc(sub)}</span>` : ""}</div>`;
  const stats = (items) => `<div class="rf-grid rf-g4">${items.map(stat).join("")}</div>`;
  // แถบตัวเลขของสถานี: ตัวเลขทั้งชุดอยู่ในแผ่นเดียว แถวเดียว (แทนการ์ดตัวเลขสี่ใบที่ดันฟอร์มลงล่าง) · รายการแบบเดียวกับ stats
  const statStrip = (items) => `<dl class="card rf-strip">${items.map(({ label, value, sub = "", tone = "" }) => `<div${tone ? ` class="is-${esc(tone)}"` : ""}><dt>${esc(label)}</dt><dd><strong>${esc(value)}</strong>${sub ? ` <span>${esc(sub)}</span>` : ""}</dd></div>`).join("")}</dl>`;
  // สายการผลิต: สถานีเรียงต่อกันเป็นสายเดียว หัวสถานีเป็นลูกศรชี้ไปสถานีถัดไป ใต้หัวคืองานที่ค้าง (เฉพาะที่ไม่เป็นศูนย์) กดแล้วเข้าสถานีนั้น
  // items = [{ id, label, href, facts: [{ count, label, tone }], rate?: { text, low, target } }] · href ว่าง = สถานีที่ผู้ใช้เปิดไม่ได้ ไม่เป็นลิงก์
  const stationLine = (items) => `<ol class="card rf-line" aria-label="สายการผลิต">${items.map((item, index) => {
    const facts = item.facts.filter((fact) => fact.count > 0);
    const body = `<span class="rf-line-head"><span class="rf-line-name">${icon(item.id)}<span>${esc(`${index + 1}. ${item.label}`)}</span></span></span>
      <span class="rf-line-body">${facts.length ? facts.map((fact) => `<span class="rf-line-fact${fact.tone ? ` is-${esc(fact.tone)}` : ""}"><strong>${esc(String(fact.count))}</strong> ${esc(fact.label)}</span>`).join(" ") : '<span class="rf-line-clear">ไม่มีงานค้าง</span>'}
      ${item.rate ? `<span class="rf-line-rate${item.rate.low ? " is-low" : ""}">ของดี <strong>${esc(item.rate.text)}</strong> <span>เป้า ${esc(item.rate.target)}</span></span>` : ""}</span>`;
    return `<li class="rf-line-step" data-rf-mod="${attr(item.id)}">${item.href ? `<a class="rf-line-link" href="${attr(item.href)}">${body}</a>` : `<div class="rf-line-link">${body}</div>`}</li>`;
  }).join("")}</ol>`;
  const callout = (tone, html) => `<div class="rf-callout is-${esc(tone)}" role="note"><span class="rf-callout-ico" aria-hidden="true">${icon(tone)}</span><div class="rf-callout-body">${html}</div></div>`;
  // สถานะว่างหน้าตาเดียวกับ emptyState() ของ app.js (ไอคอนกล่องรับ + ข้อความ) · ช่องว่างในตาราง (ui.table) เป็นข้อความล้วน
  // action = ปุ่ม/ลิงก์ที่เป็นทางไปต่อ (HTML ที่ผู้เรียกสร้างและ escape เอง) วางใต้ข้อความของสถานะว่าง
  const empty = (text, action = "") => `<div class="empty empty-state rf-empty">${root.MNP_UI_ICONS?.icon ? root.MNP_UI_ICONS.icon("inbox") : ""}<p>${esc(text)}</p>${action}</div>`;
  const kv = (pairs) => `<dl class="rf-kv">${pairs.filter(Boolean).map(([key, value]) => `<dt>${esc(key)}</dt><dd>${value}</dd>`).join("")}</dl>`;
  const progress = (value, max, tone = "") => `<div class="rf-bar${tone ? ` is-${esc(tone)}` : ""}" role="img" aria-label="${attr(`${rules.fmtNum(value)} จาก ${rules.fmtNum(max)}`)}"><div style="width:${n2(max ? Math.min(100, (Number(value) / Number(max)) * 100) : 0)}%"></div></div>`;
  const table = (head, rows, { emptyText = "ไม่มีข้อมูล", emptyHtml = "", colSpan = head.length, className = "" } = {}) => `<div class="table-wrap"><table class="rf-table${className ? ` ${className}` : ""}"><thead><tr>${head.map((cell) => (typeof cell === "string" ? `<th>${esc(cell)}</th>` : `<th class="${attr(cell.className ?? "")}"${cell.title ? ` title="${attr(cell.title)}"` : ""}>${esc(cell.label ?? "")}</th>`)).join("")}</tr></thead><tbody>${rows.length ? rows.join("") : `<tr><td colspan="${colSpan}" class="empty rf-empty">${emptyHtml || esc(emptyText)}</td></tr>`}</tbody></table></div>`;
  // แท็บเป็นลิงก์ธรรมดา (?tab=) หน้าโหลดใหม่ตาม URL ไม่มี popup
  const tabs = (items, current, urlOf) => `<nav class="rf-tabs" role="tablist">${items.map((tab) => `<a class="rf-tab${tab.id === current ? " is-active" : ""}" role="tab" aria-selected="${tab.id === current}" href="${attr(urlOf(tab.id))}">${esc(tab.label)}</a>`).join("")}</nav>`;
  const mono = (text) => `<span class="rf-mono">${esc(text)}</span>`;

  // ---------- ฟอร์ม ----------
  // ช่องกรอก: ชื่อ name= เป็นคีย์ของ FormData ตอนส่ง hint = ข้อความใต้ช่อง (HTML)
  // required: ต่อท้ายชื่อด้วย "(จำเป็น)" แบบเดียวกับทั้งระบบ (ไม่ใช้ " *")
  const field = (label, control, { hint = "", id = "", className = "", required = false, hintExtra = "" } = {}) => `<div class="field rf-field${className ? ` ${className}` : ""}">${label ? `<label${id ? ` for="${attr(id)}"` : ""}>${esc(label)}${required ? ' <span class="field-required">(จำเป็น)</span>' : ""}</label>` : ""}${control}${hint ? `<small class="rf-hint"${hintExtra ? ` ${hintExtra}` : ""}>${hint}</small>` : ""}</div>`;
  const input = (name, { value = "", type = "text", placeholder = "", step = "", min = "", max = "", required = false, id = "", list = "", className = "", extra = "" } = {}) =>
    `<input class="input rf-input${className ? ` ${className}` : ""}" name="${attr(name)}"${id ? ` id="${attr(id)}"` : ""} type="${attr(type)}" value="${attr(value)}"${placeholder ? ` placeholder="${attr(placeholder)}"` : ""}${step ? ` step="${attr(step)}"` : ""}${min !== "" ? ` min="${attr(min)}"` : ""}${max !== "" ? ` max="${attr(max)}"` : ""}${type === "number" ? ' inputmode="decimal"' : ""}${required ? " required" : ""}${list ? ` list="${attr(list)}"` : ""} autocomplete="off"${extra ? ` ${extra}` : ""}>`;
  const textarea = (name, { value = "", placeholder = "", rows = 3 } = {}) => `<textarea class="textarea rf-textarea" name="${attr(name)}" rows="${rows}"${placeholder ? ` placeholder="${attr(placeholder)}"` : ""}>${esc(value)}</textarea>`;
  // ปุ่มเลือกไฟล์แบบเดียวกับทั้งระบบ (.file-pick) แทนช่อง "Choose File" ของเบราว์เซอร์ · text = ข้อความบนปุ่ม title = เงื่อนไขไฟล์ (ไม่พิมพ์ถาวร)
  const filePick = (id, name, text, { title = "", accept = "", icon = "document", extra = "" } = {}) => `<label class="btn secondary file-pick" for="${attr(id)}"${title ? ` title="${attr(title)}"` : ""}>${root.MNP_UI_ICONS?.icon ? root.MNP_UI_ICONS.icon(icon) : ""} ${esc(text)}</label><input class="file-pick-input" id="${attr(id)}"${name ? ` name="${attr(name)}"` : ""} type="file"${accept ? ` accept="${attr(accept)}"` : ""}${extra ? ` ${extra}` : ""}>`;
  // ช่องวันที่ทุกช่องในขอบเขตนี้แสดงเป็นวันที่ไทย (พ.ศ.) ผ่านตัวเลือกวันที่ของระบบหลัก
  // ปฏิทินไทยซ่อนช่องจริง: ช่องที่ซ่อนอยู่ห้าม required (เบราว์เซอร์จะไม่ยอมส่งฟอร์มและไม่บอกเหตุผล) · action ตรวจค่าว่างเองแล้วแจ้งผ่าน toast
  const enhanceDates = (scope) => scope?.querySelectorAll?.('input[type="date"]').forEach((node) => {
    if (!root.MNP_DATE_PICKER?.enhance) return;
    node.required = false;
    root.MNP_DATE_PICKER.enhance(node);
  });
  // options: สตริง หรือ { value, label, disabled }
  const select = (name, options, { value = "", placeholder = null, id = "", className = "", extra = "" } = {}) => {
    const rows = options.map((option) => (typeof option === "string" ? { value: option, label: option } : option));
    return `<select class="select rf-select${className ? ` ${className}` : ""}" name="${attr(name)}"${id ? ` id="${attr(id)}"` : ""}${extra ? ` ${extra}` : ""}>${placeholder !== null ? `<option value="">${esc(placeholder)}</option>` : ""}${rows.map((option) => `<option value="${attr(option.value)}"${String(option.value) === String(value) ? " selected" : ""}${option.disabled ? " disabled" : ""}>${esc(option.label)}</option>`).join("")}</select>`;
  };
  // ช่องตัวเลขที่เปลี่ยนสีตามสเปกขณะพิมพ์ (module-rubberflow.js ผูก input event จาก data-spec)
  // required = สเปกช่องนี้ action บังคับกรอก (ต่อท้ายชื่อด้วย "(จำเป็น)") · gate = { select, open }: มาตรฐานนี้ใช้กับตัวเลือกของ <select name=…> ในฟอร์มเดียวกันบางตัวเท่านั้น
  // (เช่น สเปกเส้น Door Seal ใช้กับหัวดาย DIE-DS-*) · open = ตัวเลือกที่เลือกอยู่ตอนวาด ปิดอยู่ = ซ่อนข้อความมาตรฐาน และ module-rubberflow.js ไม่ลงสีตามสเปกจนกว่าจะเลือกตัวที่ใช้ได้
  const specInput = (name, label, spec, { value = "", step = "any", required = false } = {}) => {
    const limits = rules.specLimits(spec);
    const data = `data-spec data-lsl="${limits.lsl ?? ""}" data-usl="${limits.usl ?? ""}"`;
    return field(`${label} (${spec.unit})`, input(name, { value, type: "number", step, required, extra: data }), { hint: esc(`มาตรฐาน ${rules.specText(spec)}`), required });
  };
  // ---------- ตรวจช่องก่อนส่งฟอร์ม ----------
  // ฟอร์มทุกอันเป็น novalidate (ไม่ให้เบราว์เซอร์ขึ้นกล่องภาษาอังกฤษ "Please fill out this field") แล้วตรวจที่นี่:
  // อ่านเงื่อนไขจากช่องเอง (required / type=number / min / max / step) → กติกาของ MNP_FORM_STEPS.validate → ข้อความไทยใต้ช่อง
  // ตัวเดียวกับ NCR/MT (.field-error + aria-invalid, ผิดทุกช่องพร้อมกัน, โฟกัสช่องแรก) · กติกาของ action ยังตรวจซ้ำและเป็นตัวตัดสินจริง
  const SKIP_TYPES = new Set(["hidden", "file", "checkbox", "radio", "button", "submit", "reset", "image"]);
  // ชื่อช่องในข้อความผิด: ตัวหนังสือของ label โดยไม่เอา "(จำเป็น)" และหน่วยท้ายชื่อ เช่น "จำนวนส่งมอบ (kg)" → "จำนวนส่งมอบ"
  const plainLabel = (text) => String(text ?? "").replace(/\(จำเป็น\)/g, "").replace(/\s*\([^()]*\)\s*$/, "").replace(/\s+/g, " ").trim();
  // label ที่มีข้อความซ่อน (.sr-only) ใช้เฉพาะข้อความนั้นเป็นชื่อช่อง ไม่ใช่ทั้ง label ที่พ่วงหน่วยข้างช่อง (เช่น "set") ต่อท้าย
  const labelOf = (control, container) => {
    const named = container?.querySelector?.("label");
    return plainLabel(named?.querySelector?.(".sr-only")?.textContent ?? named?.textContent) || plainLabel(control.getAttribute?.("aria-label")) || plainLabel(control.getAttribute?.("placeholder"));
  };
  const numberAttr = (control, name) => {
    const raw = control.getAttribute?.(name);
    const value = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const fmtLimit = (value) => String(Math.round(value * 1e6) / 1e6);

  // คืนกติกา + ค่าของทุกช่องที่ตรวจได้ · ช่องที่อยู่ใน .field (หรือ td) ได้ data-field ของกล่องนั้นเป็นที่แสดงข้อความ
  // เลขของกล่องช่องที่ไม่มี data-field นับต่อทั้งหน้า แถวที่เพิ่มทีหลังจึงไม่ได้เลขซ้ำกับแถวเดิม (ข้อความไม่ไปโผล่ใต้ช่องอื่น)
  let fieldSeq = 0;
  function formChecks(form, steps) {
    const rules = [];
    const values = {};
    const owners = new Map();
    form.querySelectorAll("input, select, textarea").forEach((control) => {
      const type = String(control.type ?? "").toLowerCase();
      // ช่องพิมพ์ของ dropdown ค้นหาได้ (modules/searchable-select.js) เป็นแค่ตัวแทนของ <select> ที่ตรวจอยู่แล้ว
      if (SKIP_TYPES.has(type) || control.disabled || control.readOnly || (control.getAttribute?.("role") === "combobox" && !control.getAttribute?.("name"))) return;
      // ช่องวันที่ที่ปฏิทินไทยซ่อนไว้ต้องตรวจ (เป็นตัวเองที่ hidden) ส่วนช่องที่อยู่ในส่วนที่ซ่อนอยู่ (เช่น กล่องของหมวดอื่น) ไม่ตรวจ
      if (control.parentElement?.closest?.("[hidden]")) return;
      const container = control.closest?.(".field") ?? control.closest?.("td") ?? control.parentElement;
      if (!container) return;
      if (!container.dataset.field) { fieldSeq += 1; container.dataset.field = `rf-field-${fieldSeq}`; }
      const owner = container.dataset.field;
      const name = `${owner}#${(owners.get(owner) ?? 0) + 1}`;
      owners.set(owner, (owners.get(owner) ?? 0) + 1);
      const label = labelOf(control, container);
      const isNumber = type === "number";
      // ปฏิทินไทยถอด required ออกจากช่องจริง (ไม่งั้นเบราว์เซอร์ไม่ยอมส่งโดยไม่บอกเหตุผล) จึงถือว่าช่องวันที่ที่ label ระบุ "(จำเป็น)" ต้องกรอก
      const marked = type === "date" && Boolean(container.querySelector?.(".field-required"));
      const choose = control.tagName === "SELECT" || type === "date";
      const needs = label ? `กรุณา${choose ? "เลือก" : "ระบุ"}${label}` : `กรุณา${choose ? "เลือก" : "ระบุ"}ข้อมูลในช่องนี้`;
      // ชื่อที่ลงท้ายด้วยรหัส/ตัวเลข (เช่น "จำนวนที่รับเข้าคลัง FG-1") ต้องเว้นวรรคก่อนคำว่า "ต้อง..." ไม่งั้นอ่านติดกัน · ชื่อภาษาไทยล้วนติดกันตามปกติ
      const subject = label || "ค่านี้";
      const lead = /[^ก-๛]$/.test(subject) ? `${subject} ` : subject;
      values[name] = isNumber && control.validity?.badInput ? Number.NaN : control.value;
      const rule = { name, owner, required: Boolean(control.required) || marked, message: needs };
      rules.push(rule);
      if (!isNumber) return;
      const min = numberAttr(control, "min");
      const max = numberAttr(control, "max");
      const stepText = control.getAttribute?.("step");
      const step = stepText === "any" ? undefined : (numberAttr(control, "step") ?? 1);
      const number = (value) => steps.numberOf(value);
      rules.push({ name, owner, check: (value) => Number.isFinite(number(value)), checkMessage: `${lead}ต้องเป็นตัวเลข` });
      if (min !== undefined) rules.push({ name, owner, check: (value) => !Number.isFinite(number(value)) || number(value) >= min, checkMessage: `${lead}ต้องไม่น้อยกว่า ${fmtLimit(min)}` });
      if (max !== undefined) rules.push({ name, owner, check: (value) => !Number.isFinite(number(value)) || number(value) <= max, checkMessage: `${lead}ต้องไม่เกิน ${fmtLimit(max)}` });
      if (step) {
        const base = min ?? 0;
        rules.push({ name, owner, check: (value) => !Number.isFinite(number(value)) || Math.abs((number(value) - base) / step - Math.round((number(value) - base) / step)) < 1e-7, checkMessage: step === 1 && Number.isInteger(base) ? `${lead}ต้องเป็นจำนวนเต็ม` : `${lead}ต้องเป็นพหุคูณของ ${fmtLimit(step)}` });
      }
    });
    return { rules, values };
  }

  // ข้อผิดพลาดของฟอร์ม เรียงตามลำดับที่อยู่บนจอ ช่องละหนึ่งข้อความ [{ name: <data-field ของกล่อง>, message }]
  function formErrors(form, steps = root.MNP_FORM_STEPS) {
    if (!steps?.validate) return [];
    const { rules, values } = formChecks(form, steps);
    const owner = new Map(rules.map((rule) => [rule.name, rule.owner]));
    const seen = new Set();
    const errors = [];
    for (const error of steps.validate(rules, values)) {
      const key = owner.get(error.name);
      if (seen.has(key)) continue;
      seen.add(key);
      errors.push({ name: key, message: error.message });
    }
    return errors;
  }

  // ตรวจแล้วแสดงข้อความใต้ช่อง โฟกัสช่องแรกที่ผิด · คืน true เมื่อผ่านทุกช่อง (ฟอร์มส่งต่อให้ action ได้)
  function validateForm(form) {
    const steps = root.MNP_FORM_STEPS;
    if (!steps?.validate) return true;
    if (form.dataset.rfValidation !== "1") {
      form.dataset.rfValidation = "1";
      const clear = (event) => {
        const name = event.target?.closest?.("[data-field]")?.dataset.field;
        if (name) steps.clearFieldError(form, name);
      };
      form.addEventListener("input", clear);
      form.addEventListener("change", clear);
    }
    const errors = formErrors(form, steps);
    if (!errors.length) { steps.clearFieldErrors(form); return true; }
    const target = steps.showFieldErrors(form, errors);
    if (target) {
      target.focus?.({ preventScroll: true });
      const field = target.closest?.("[data-field]");
      (field?.querySelector?.(".field-error[data-generated]") ?? field)?.scrollIntoView?.({ block: "center" });
    }
    return false;
  }
  const submitButton = (text, { className = "", disabled = false } = {}) => `<button class="btn rf-btn${className ? ` ${className}` : ""}" type="submit"${disabled ? " disabled" : ""}>${esc(text)}</button>`;
  const button = (text, { action = "", args = {}, className = "secondary", confirmText = "", type = "button", ariaLabel = "", success = "" } = {}) =>
    `<button class="btn rf-btn ${className}" type="${type}"${action ? ` data-rf-action="${attr(action)}"` : ""}${Object.keys(args).length ? ` data-rf-args="${attr(JSON.stringify(args))}"` : ""}${confirmText ? ` data-rf-confirm="${attr(confirmText)}"` : ""}${success ? ` data-rf-success="${attr(success)}"` : ""}${ariaLabel ? ` aria-label="${attr(ariaLabel)}"` : ""}>${esc(text)}</button>`;
  // data-rf-confirm → ค่าสำหรับ confirmDialog ของ app.js (module-rubberflow.js และ module-bom.js ใช้ร่วมกัน):
  // หัวเรื่องถึง "?" ตัวแรก ที่เหลือเป็นรายละเอียด ปุ่มยืนยันใช้ชื่อปุ่มที่กด (aria-label ถ้ามี) ลบ/ยกเลิก = ปุ่มสีอันตราย
  const confirmOptions = (node) => {
    const text = node.dataset.rfConfirm;
    const split = text.indexOf("? ");
    const label = node.getAttribute?.("aria-label") || String(node.textContent ?? "").trim();
    return { title: split < 0 ? text : text.slice(0, split + 1), message: split < 0 ? "" : text.slice(split + 2).trim(), confirmLabel: label, ...(/^ยกเลิก/.test(label) ? { cancelLabel: "ไม่ยกเลิก" } : {}), danger: /^(ลบ|ยกเลิก)/.test(label) };
  };
  // ปุ่มเปิด dialog (module-rubberflow.js หา data-rf-open แล้วเรียก dialog ตามชื่อ)
  const openButton = (text, dialog, args = {}, { className = "secondary", ariaLabel = "", title = "" } = {}) => `<button class="btn rf-btn ${className}" type="button" data-rf-open="${attr(dialog)}"${Object.keys(args).length ? ` data-rf-args="${attr(JSON.stringify(args))}"` : ""}${ariaLabel ? ` aria-label="${attr(ariaLabel)}"` : ""}${title ? ` title="${attr(title)}"` : ""}>${esc(text)}</button>`;
  const link = (text, href, className = "") => `<a${className ? ` class="${attr(className)}"` : ""} href="${attr(href)}">${esc(text)}</a>`;

  // dialog ของเบราว์เซอร์ (showModal): ปิดด้วย Escape/ปุ่มปิด/แตะฉากหลัง ไม่ปิดจาก blur (แตะบน iPhone ได้)
  const dialog = (name, title, body, { footer = "", wide = false } = {}) => `<dialog class="rf-modal${wide ? " is-wide" : ""}" data-rf-dialog="${attr(name)}" aria-label="${attr(title)}"><div class="rf-modal-box"><div class="rf-modal-head"><h3>${esc(title)}</h3><button class="rf-modal-close" type="button" data-rf-close aria-label="ปิด">×</button></div><div class="rf-modal-body">${body}</div>${footer ? `<div class="rf-modal-foot">${footer}</div>` : ""}</div></dialog>`;
  const closeButton = (text = "ยกเลิก") => `<button class="btn rf-btn secondary" type="button" data-rf-close>${esc(text)}</button>`;

  // ---------- บาร์โค้ด Code 39 (A–Z 0–9 - . $ / + % และช่องว่าง) ----------
  const CODE39 = {
    "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
    "8": "wnnwnnwnn", "9": "nnwwnnwnn", A: "wnnnnwnnw", B: "nnwnnwnnw", C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn", F: "nnwnwwnnn",
    G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn", K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww",
    O: "wnnnwnnwn", P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn", U: "wwnnnnnnw", V: "nwwnnnnnw",
    W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn", Z: "nwwnwnnnn", "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "$": "nwnwnwnnn",
    "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
  };
  // คืน SVG ของบาร์โค้ด (ตัวอักษรที่ Code 39 ไม่รองรับถูกแทนด้วย "-") สูง height px
  function barcode(text, { height = 44, showText = true } = {}) {
    const raw = String(text ?? "").toUpperCase().replace(/[^0-9A-Z\-. $/+%]/g, "-");
    const chars = ["*", ...raw.split(""), "*"];
    const narrow = 1;
    const wide = 2.6;
    let x = 0;
    const bars = [];
    chars.forEach((char) => {
      const pattern = CODE39[char] ?? CODE39["-"];
      pattern.split("").forEach((width, index) => {
        const w = width === "w" ? wide : narrow;
        if (index % 2 === 0) bars.push(`<rect x="${n2(x)}" y="0" width="${n2(w)}" height="${height}"/>`);
        x += w;
      });
      x += narrow; // ช่องว่างระหว่างตัวอักษร
    });
    const width = x - narrow;
    const textHeight = showText ? 14 : 0;
    return `<svg class="rf-barcode" viewBox="0 0 ${n2(width)} ${height + textHeight}" width="${n2(width * 1.6)}" height="${height + textHeight}" role="img" aria-label="${attr(`บาร์โค้ด ${raw}`)}" shape-rendering="crispEdges"><g fill="currentColor">${bars.join("")}</g>${showText ? `<text x="${n2(width / 2)}" y="${height + 11}" text-anchor="middle" font-size="10" font-family="ui-monospace, monospace" fill="currentColor">${esc(raw)}</text>` : ""}</svg>`;
  }

  // ---------- กราฟ SVG ----------
  // แกน x เป็นลำดับ (labels) ซ้าย: series หลัก (แท่ง/พื้นที่) ขวา: series รอง (เส้น ค่า null เว้น) ใช้ niceScale จาก rules
  function dualChart({ labels, bars = null, area = null, line = null, leftName = "", rightName = "", rightDomain = null, unitLeft = "", unitRight = "", height = 220 }) {
    const W = 720;
    const box = { left: 46, right: rightName ? 46 : 16, top: 14, bottom: 30, height: height - 44 };
    const plotWidth = W - box.left - box.right;
    const n = labels.length;
    const slot = n ? plotWidth / n : plotWidth;
    const leftValues = [...(bars ?? []), ...(area ?? [])].filter((value) => value !== null && value !== undefined);
    const leftScale = rules.niceScale(Math.min(0, ...leftValues), Math.max(1, ...leftValues), 4);
    // ทศนิยมของป้ายแกนตามระยะห่างของเส้น (0.5 แสดง "0.5" ไม่ปัดเป็น "1" ซ้ำกับเส้นถัดไป)
    const leftDigits = leftScale.step < 1 ? Math.min(2, Math.ceil(-Math.log10(leftScale.step) - 1e-9)) : 0;
    const yLeft = (value) => box.top + (1 - (value - leftScale.min) / (leftScale.max - leftScale.min)) * box.height;
    const rightValues = (line ?? []).filter((value) => value !== null && value !== undefined);
    const rightScale = rightDomain ? { min: rightDomain[0], max: rightDomain[1], ticks: [rightDomain[0], (rightDomain[0] + rightDomain[1]) / 2, rightDomain[1]] } : rules.niceScale(Math.min(...rightValues), Math.max(...rightValues), 3);
    const yRight = (value) => box.top + (1 - (value - rightScale.min) / (rightScale.max - rightScale.min)) * box.height;
    const xMid = (index) => box.left + slot * (index + 0.5);
    const grid = leftScale.ticks.map((tick) => `<line class="rf-spc-grid" x1="${box.left}" x2="${n2(W - box.right)}" y1="${n2(yLeft(tick))}" y2="${n2(yLeft(tick))}"/><text class="rf-spc-tick" x="${box.left - 6}" y="${n2(yLeft(tick) + 4)}" text-anchor="end">${esc(rules.fmtNum(tick, leftDigits))}</text>`).join("");
    const rightTicks = rightName && rightValues.length ? rightScale.ticks.map((tick) => `<text class="rf-spc-tick" x="${n2(W - box.right + 6)}" y="${n2(yRight(tick) + 4)}">${esc(rules.fmtNum(tick, 1))}</text>`).join("") : "";
    const barsHtml = bars ? bars.map((value, index) => `<rect class="rf-chart-bar" x="${n2(xMid(index) - slot * 0.3)}" y="${n2(yLeft(value))}" width="${n2(slot * 0.6)}" height="${n2(yLeft(leftScale.min) - yLeft(value))}"><title>${esc(`${labels[index]} · ${rules.fmtNum(value, 2)}${unitLeft ? ` ${unitLeft}` : ""}`)}</title></rect>`).join("") : "";
    const areaPoints = area ? area.map((value, index) => `${n2(xMid(index))},${n2(yLeft(value))}`) : [];
    const areaHtml = area && area.length ? `<path class="rf-chart-area" d="M${n2(xMid(0))},${n2(yLeft(leftScale.min))} L${areaPoints.join(" L")} L${n2(xMid(area.length - 1))},${n2(yLeft(leftScale.min))} Z"/><polyline class="rf-chart-line" points="${areaPoints.join(" ")}"/>${area.map((value, index) => `<circle class="rf-chart-dot" cx="${n2(xMid(index))}" cy="${n2(yLeft(value))}" r="3"><title>${esc(`${labels[index]} · ${leftName} ${rules.fmtNum(value)}${unitLeft ? ` ${unitLeft}` : ""}`)}</title></circle>`).join("")}` : "";
    const lineSegments = [];
    let current = [];
    (line ?? []).forEach((value, index) => {
      if (value === null || value === undefined) return;
      current.push(`${n2(xMid(index))},${n2(yRight(value))}`);
      if (index === (line.length - 1)) lineSegments.push(current);
    });
    if (current.length && !lineSegments.includes(current)) lineSegments.push(current);
    const lineHtml = line ? `${lineSegments.map((points) => `<polyline class="rf-chart-line2" points="${points.join(" ")}"/>`).join("")}${line.map((value, index) => (value === null || value === undefined ? "" : `<circle class="rf-chart-dot2" cx="${n2(xMid(index))}" cy="${n2(yRight(value))}" r="3"><title>${esc(`${labels[index]} · ${rightName} ${rules.fmtNum(value, 1)}${unitRight ? ` ${unitRight}` : ""}`)}</title></circle>`)).join("")}` : "";
    const xLabels = labels.map((label, index) => (n > 12 && index % 2 ? "" : `<text class="rf-spc-tick" x="${n2(xMid(index))}" y="${height - 10}" text-anchor="middle">${esc(label)}</text>`)).join("");
    const legend = [leftName ? `<span class="rf-legend-left">${esc(leftName)}</span>` : "", rightName ? `<span class="rf-legend-right">${esc(rightName)}</span>` : ""].filter(Boolean).join("");
    return `<div class="rf-chart-wrap">${legend ? `<div class="rf-legend">${legend}</div>` : ""}<svg class="rf-spc-chart rf-chart" viewBox="0 0 ${W} ${height}" role="img" aria-label="${attr(`${leftName}${rightName ? ` และ ${rightName}` : ""} ${n} ช่วง`)}">${grid}${rightTicks}${barsHtml}${areaHtml}${lineHtml}${xLabels}</svg></div>`;
  }

  // แผนภูมิควบคุมค่ารายตัว (I-chart) (points = [{ id, label, v }]) พร้อมเส้น USL/LSL/UCL/LCL/X̄ (สไตล์ .rf-spc-* ใน styles.css)
  function controlChart(points, { lsl, usl, stat: s, unit = "" }) {
    const W = 720;
    const box = { left: 52, right: 74, top: 12, height: 190, bottom: 26 };
    const plotWidth = W - box.left - box.right;
    const values = points.map((point) => point.v);
    const marks = [s?.ucl, s?.lcl, lsl, usl].filter((mark) => mark !== null && mark !== undefined && Number.isFinite(mark));
    const scale = rules.niceScale(Math.min(...values, ...marks), Math.max(...values, ...marks), 5);
    const x = (index) => box.left + (values.length === 1 ? plotWidth / 2 : (index / (values.length - 1)) * plotWidth);
    const y = (value) => box.top + (1 - (value - scale.min) / (scale.max - scale.min)) * box.height;
    const right = box.left + plotWidth;
    const LABEL_GAP = 13;
    const refs = [[usl, `USL ${rules.fmtNum(usl, 2)}`, "spec"], [s?.ucl, `UCL ${rules.fmtNum(s?.ucl, 2)}`, "limit"], [s?.mean, "X̄", "center"], [s?.lcl, `LCL ${rules.fmtNum(s?.lcl, 2)}`, "limit"], [lsl, `LSL ${rules.fmtNum(lsl, 2)}`, "spec"]]
      .filter(([number]) => number !== null && number !== undefined && Number.isFinite(number)).map(([number, name, cls]) => ({ at: y(number), name, cls })).sort((a, b) => a.at - b.at);
    refs.forEach((ref, position) => { ref.labelAt = position ? Math.max(ref.at, refs[position - 1].labelAt + LABEL_GAP) : ref.at; });
    const lines = refs.map((ref) => `<line class="rf-spc-${ref.cls}" x1="${box.left}" x2="${n2(right)}" y1="${n2(ref.at)}" y2="${n2(ref.at)}"/><text class="rf-spc-label rf-spc-${ref.cls}-label" x="${n2(right + 6)}" y="${n2(ref.labelAt + 4)}">${esc(ref.name)}</text>`).join("");
    const grid = scale.ticks.map((tick) => `<line class="rf-spc-grid" x1="${box.left}" x2="${n2(right)}" y1="${n2(y(tick))}" y2="${n2(y(tick))}"/><text class="rf-spc-tick" x="${box.left - 6}" y="${n2(y(tick) + 4)}" text-anchor="end">${esc(rules.fmtNum(tick, 2))}</text>`).join("");
    const polyline = `<polyline class="rf-spc-line" points="${points.map((point, index) => `${n2(x(index))},${n2(y(point.v))}`).join(" ")}"/>`;
    const dots = points.map((point, index) => {
      const oos = (usl !== undefined && point.v > usl) || (lsl !== undefined && point.v < lsl);
      const ooc = !oos && s && (point.v > s.ucl || point.v < s.lcl);
      const zone = oos ? "oos" : ooc ? "ooc" : "ok";
      const cx = n2(x(index));
      const cy = n2(y(point.v));
      const mark = zone === "ok" ? `<circle cx="${cx}" cy="${cy}" r="3.5"/>` : zone === "ooc" ? `<rect x="${n2(x(index) - 4)}" y="${n2(y(point.v) - 4)}" width="8" height="8"/>` : `<rect x="${n2(x(index) - 4.5)}" y="${n2(y(point.v) - 4.5)}" width="9" height="9" transform="rotate(45 ${cx} ${cy})"/>`;
      return `<g class="rf-spc-pt is-${zone}"><title>${esc(`${point.id} · ${point.label} · ${rules.fmtNum(point.v, 3)}${unit ? ` ${unit}` : ""}`)}</title>${mark}</g>`;
    }).join("");
    const height = box.top + box.height + box.bottom;
    const axisY = box.top + box.height + 18;
    return `<div class="rf-spc-scroll"><svg class="rf-spc-chart" viewBox="0 0 ${W} ${height}" role="img" aria-label="${attr(`แผนภูมิควบคุม ${values.length} ค่า`)}">${grid}${lines}${polyline}${dots}<text class="rf-spc-tick" x="${box.left}" y="${axisY}">${esc(points[0]?.label ?? "")}</text><text class="rf-spc-tick" x="${n2(right)}" y="${axisY}" text-anchor="end">${esc(points.at(-1)?.label ?? "")}</text></svg></div>`;
  }

  // ฮิสโตแกรม (bins = [{ bin, count, oos }])
  function histogram(bins, { unit = "" } = {}) {
    const W = 560;
    const box = { left: 36, right: 10, top: 10, bottom: 26, height: 150 };
    const plotWidth = W - box.left - box.right;
    const max = Math.max(1, ...bins.map((bin) => bin.count));
    const scale = rules.niceScale(0, max, 3);
    const y = (value) => box.top + (1 - value / scale.max) * box.height;
    const slot = bins.length ? plotWidth / bins.length : plotWidth;
    const grid = scale.ticks.map((tick) => `<line class="rf-spc-grid" x1="${box.left}" x2="${n2(W - box.right)}" y1="${n2(y(tick))}" y2="${n2(y(tick))}"/><text class="rf-spc-tick" x="${box.left - 6}" y="${n2(y(tick) + 4)}" text-anchor="end">${esc(String(tick))}</text>`).join("");
    const bars = bins.map((bin, index) => `<rect class="rf-spc-bar${bin.oos ? " is-oos" : ""}" x="${n2(box.left + slot * index + slot * 0.1)}" y="${n2(y(bin.count))}" width="${n2(slot * 0.8)}" height="${n2(y(0) - y(bin.count))}"><title>${esc(`${bin.bin}${unit ? ` ${unit}` : ""} · ${bin.count} ค่า`)}</title></rect><text class="rf-spc-tick" x="${n2(box.left + slot * (index + 0.5))}" y="${box.top + box.height + 16}" text-anchor="middle">${esc(String(bin.bin))}</text>`).join("");
    return `<svg class="rf-spc-chart rf-spc-hist" viewBox="0 0 ${W} ${box.top + box.height + box.bottom}" role="img" aria-label="${attr(`ฮิสโตแกรม ${bins.length} ช่วง`)}">${grid}${bars}</svg>`;
  }

  // มือถือ: ตารางแสดงเป็นการ์ด แต่ละช่องต้องมีชื่อคอลัมน์ (data-label จาก <th> ตามลำดับ ข้ามช่อง colspan)
  // ตารางแก้ไขที่กรอกเป็นแถว (.bom-tree-table) คงเป็นตารางเลื่อนข้าง
  const labelTables = (scope) => {
    // แท็บที่เลือกอยู่กลางแถวแท็บที่เลื่อนข้างได้ (เลื่อนเฉพาะแถวแท็บ ไม่เลื่อนทั้งหน้า)
    scope.querySelectorAll(".rf-tabs .rf-tab.is-active").forEach((tab) => {
      const bar = tab.parentElement;
      const tabBox = tab.getBoundingClientRect();
      const barBox = bar.getBoundingClientRect();
      bar.scrollLeft += tabBox.left - barBox.left - (barBox.width - tabBox.width) / 2;
    });
    // แถวแท็บที่ล้นจอเฟดขอบขวาให้รู้ว่าเลื่อนได้ (ไม่ล้น = ไม่เฟด)
    scope.querySelectorAll(".rf-tabs").forEach((bar) => bar.classList.toggle("is-scrollable", bar.scrollWidth > bar.clientWidth + 1));
    scope.querySelectorAll("table.rf-table:not(.bom-tree-table)").forEach((tableNode) => {
      const labels = [...tableNode.querySelectorAll("thead th")].map((th) => th.textContent.trim());
      tableNode.querySelectorAll("tbody tr").forEach((row) => {
        [...row.children].forEach((cell, index) => {
          if (cell.colSpan > 1) return;
          if (labels[index]) cell.dataset.label = labels[index];
        });
      });
    });
  };

  const api = {
    module: "",
    STATUS, ICONS, icon, badge, status, statusLabel, pageHead, headingWithNote, card, stat, stats, statStrip, stationLine, callout, empty, kv, progress, table, tabs, mono,
    field, input, textarea, select, specInput, formErrors, validateForm, submitButton, button, confirmOptions, openButton, link, dialog, closeButton,
    CODE39, barcode, dualChart, controlChart, histogram, labelTables, urgent, filePick, enhanceDates,
  };
  root.MNP_RUBBERFLOW_UI = api;
})(typeof window !== "undefined" ? window : globalThis);
