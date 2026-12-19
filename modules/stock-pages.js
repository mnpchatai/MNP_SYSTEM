// หน้าของโมดูลสต็อกสินค้า #/stock (โหมดทดสอบ · เมนูกลุ่ม "โรงงาน") — ส่วนกลาง: เมนูข้าง 4 รายการ · ตัวเลือกวาดหน้า · ชิ้นส่วนที่ทุกหน้าใช้ร่วมกัน (dialog, ตัวแบ่งหน้า, ป้าย, รูปย่อ)
// หน้าจริงอยู่ในไฟล์ต่อไปนี้ (โหลดหลังไฟล์นี้ ก่อน modules/module-stock.js): stock-goods.js (สินค้า รายละเอียด ป้าย) · stock-docs.js (เอกสาร ผู้ขาย/ลูกค้า) · stock-reports.js (รายงาน) · stock-admin.js (นำเข้า StoDo)
// แต่ละไฟล์ลงทะเบียนมุมมองด้วย MNP_STOCK_PAGES.register({ id, render(ctx) → { html, bind? } }) · ข้อมูลมาจาก modules/stock-data.js กติกาจาก modules/stock-rules.js
// ซ่อนเมนู/ปุ่มเป็นแค่ UX สิทธิ์จริงตัดสินที่ฐานข้อมูล · ทุกค่าที่แสดงผ่าน escapeHtml · app / state / shell / bindShell / renderRoute / renderNotFound / currentRoute / showToast / confirmDialog เป็น global ของ app.js
(function (root) {
  const esc = (value) => root.escapeHtml(value);
  const attr = (value) => esc(value ?? "");
  const ROUTE = "stock";
  const LABEL = "สต็อกสินค้า";
  const ICON = "box";
  const R = () => root.MNP_STOCK_RULES;
  const D = () => root.MNP_STOCK_DATA;
  const UI = () => root.MNP_RUBBERFLOW_UI;
  const F = () => root.MNP_FACTORY;

  // เมนูข้าง (ไม่เกินสี่รายการ): หน้านำเข้า / ป้าย / รายละเอียดสินค้าอยู่ใต้ "สินค้า" · หน้าเอกสาร ?doc= ?new= ?edit= อยู่ใต้ "เอกสาร"
  const MENU = Object.freeze([
    { id: "goods", label: "สินค้า", icon: "layers", params: {} },
    { id: "docs", label: "เอกสาร", icon: "clipboard", params: { v: "docs" } },
    { id: "partners", label: "ผู้ขาย / ลูกค้า", icon: "user", params: { v: "partners" } },
    { id: "reports", label: "รายงาน", icon: "chart", params: { v: "reports" } },
  ]);
  const views = new Map();
  const register = (view) => { views.set(view.id, view); };
  const viewIdOf = (params) => {
    const v = params.get("v");
    if (MENU.some((item) => item.id === v)) return v;
    if (params.get("doc") || params.get("new") || params.get("edit")) return "docs";
    return "goods";
  };
  const stockUrl = (query = {}) => F().routeUrl(ROUTE, query);
  // ที่อยู่หน้าปัจจุบันพร้อมเปลี่ยนบางพารามิเตอร์ (null = ลบ) · เปลี่ยนตัวกรองแล้วกลับหน้าแรกของรายการ
  function withParams(params, extra = {}) {
    const query = Object.fromEntries([...params.entries()]);
    const next = { ...query, ...(Object.keys(extra).some((key) => key !== "p") ? { p: null } : {}), ...extra };
    return stockUrl(next);
  }

  const iconHtml = (name) => root.MNP_UI_ICONS?.icon?.(name) ?? "";
  function subnav(active) {
    if (active !== ROUTE) return "";
    let params = new URLSearchParams();
    try { params = currentRoute().params ?? params; } catch { /* ไม่มี route */ }
    const current = viewIdOf(params);
    const items = MENU.map((item) => `<li><a class="rf-nav-item${item.id === current ? " is-active" : ""}" href="${attr(stockUrl(item.params))}"${item.id === current ? ' aria-current="page"' : ""}><span class="rf-nav-ico" aria-hidden="true"><span class="rf-ico" aria-hidden="true">${iconHtml(item.icon)}</span></span><span class="rf-nav-text">${esc(item.label)}</span></a></li>`).join("");
    return `<div class="nav-sub rf-nav" data-module="stock"><ul class="rf-nav-list">${items}</ul></div>`;
  }

  // ---------- ชิ้นส่วนร่วม ----------
  const toast = (text, tone) => { try { showToast(text, tone); } catch { /* ไม่มีแถบแจ้ง */ } };
  const hashNow = () => root.location?.hash ?? "";
  const repaintNow = () => { try { if (currentRoute().path === ROUTE) renderRoute(); } catch { /* ออกจากหน้าแล้ว */ } };
  let holding = false;
  // วาดใหม่จากข้อมูลที่โหลดเสร็จ: ไม่วาดทับฟอร์มที่กำลังกรอก (hold) หรือ dialog ที่เปิดอยู่
  const repaint = () => {
    if (holding || root.document?.querySelector?.("dialog[open]")) return;
    repaintNow();
  };
  // รหัสสีที่ผู้ใช้ตั้ง (#rrggbb) ใส่เป็นตัวแปร CSS เท่านั้น · ค่าอื่น = ไม่มีสี
  const colorVar = (color) => (/^#[0-9a-f]{6}$/i.test(String(color ?? "")) ? ` style="--stk-c:${color}"` : "");
  const badge = (tone, text) => UI().badge(tone, text);
  const dash = '<span class="muted">—</span>';
  const storeName = (snap, id) => snap.storeById.get(id)?.name ?? "";
  const goodsName = (snap, id) => snap.goodsById.get(id)?.name ?? "";
  const partnerName = (snap, id) => snap.partnerById.get(id)?.name ?? "";
  const storeChip = (snap, id, text = null) => { const store = snap.storeById.get(id); return `<span class="stk-chip"${colorVar(store?.color)}>${esc(text ?? store?.name ?? "")}</span>`; };

  // รูปย่อของสินค้า (ขอ signed URL เฉพาะรูปที่แสดง: hydrateImages) · ไม่มีรูป = กล่องว่างมีไอคอน
  function thumb(ctx, goods, size = "sm") {
    const photo = ctx.snap.photosByGoods.get(goods.id)?.[0];
    const path = photo?.thumbPath || photo?.path;
    return path ? `<img class="stk-thumb is-${size}" data-stk-img="${attr(path)}" alt="" loading="lazy">` : `<span class="stk-thumb is-${size} is-empty" aria-hidden="true">${iconHtml("box")}</span>`;
  }
  // ตัวแบ่งหน้า: ลิงก์ ?p= · total = จำนวนทั้งหมด size = แถวต่อหน้า
  function pager(ctx, total, size) {
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(pages, Math.max(1, Number(ctx.params.get("p")) || 1));
    const from = total ? (page - 1) * size + 1 : 0;
    const to = Math.min(total, page * size);
    const link = (target, text, label) => (target < 1 || target > pages
      ? `<span class="btn rf-btn secondary small is-disabled" aria-disabled="true">${esc(text)}</span>`
      : `<a class="btn rf-btn secondary small" href="${attr(ctx.pageUrl({ p: target > 1 ? target : null }))}" aria-label="${attr(label)}">${esc(text)}</a>`);
    return { page, offset: (page - 1) * size, html: total > size ? `<nav class="stk-pager" aria-label="เลือกหน้า">${link(page - 1, "‹ ก่อนหน้า", "หน้าก่อนหน้า")}<span class="small muted">${esc(`${R().fmtQty(from)}–${R().fmtQty(to)} จาก ${R().fmtQty(total)}`)}</span>${link(page + 1, "ถัดไป ›", "หน้าถัดไป")}</nav>` : "" };
  }

  // ---------- dialog ----------
  // เปิด dialog (วางท้าย .content แล้ว showModal) · ปิดด้วย Esc / ปุ่มปิด / แตะฉากหลัง ไม่ปิดจาก blur · bind(dialog) ผูกปุ่มและฟอร์ม
  function openDialog({ name, title, body, footer = "", wide = false, bind }) {
    const host = root.document.querySelector(".content") ?? root.document.body;
    host.querySelectorAll("dialog[data-rf-dialog]").forEach((node) => { node.close?.(); node.remove(); });
    host.insertAdjacentHTML("beforeend", UI().dialog(name, title, body, { footer, wide }));
    const dialog = host.lastElementChild;
    if (!dialog || dialog.tagName !== "DIALOG") return null;
    dialog.querySelectorAll("[data-rf-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));
    dialog.addEventListener("pointerdown", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => dialog.remove());
    UI().enhanceDates?.(dialog);
    bind?.(dialog);
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    dialog.querySelector("input:not([type=hidden]):not([hidden]), select:not([hidden])")?.focus?.();
    return dialog;
  }
  // ผูกฟอร์มของ dialog: ตรวจช่อง (ข้อความไทยใต้ช่อง) → run(values) คืน { ok, message? } · สำเร็จ = ปิด + toast + วาดใหม่
  function bindForm(dialog, formSelector, run, { success = "บันทึกแล้ว" } = {}) {
    const form = dialog.querySelector(formSelector);
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!UI().validateForm(form)) return;
      const buttons = [...dialog.querySelectorAll("button")];
      buttons.forEach((button) => { button.disabled = true; });
      const result = await run(Object.fromEntries(new FormData(form).entries()), form);
      if (!result?.ok) { toast(result?.message ?? "บันทึกไม่สำเร็จ", "error"); buttons.forEach((button) => { button.disabled = false; }); return; }
      toast(typeof success === "function" ? success(result) : success);
      dialog.close?.();
      repaintNow();
    });
  }
  // ตัวฟังแบบมอบหมาย: delegate(node, "click", "[data-stk-x]", (element, event) => …)
  function delegate(node, type, selector, handler) {
    node.addEventListener(type, (event) => {
      const element = event.target?.closest?.(selector);
      if (element && node.contains(element)) handler(element, event);
    });
  }
  const argsOf = (element) => { try { return element.dataset.stkArgs ? JSON.parse(element.dataset.stkArgs) : {}; } catch { return {}; } };
  const argsAttr = (args) => ` data-stk-args="${attr(JSON.stringify(args))}"`;
  // ปุ่มทำงาน: <button data-stk-act="ชื่อ" data-stk-args="…"> ผูกโดยมุมมองด้วย delegate
  const actButton = (text, act, args = {}, { className = "secondary small", title = "", ariaLabel = "" } = {}) => `<button class="btn rf-btn ${className}" type="button" data-stk-act="${attr(act)}"${argsAttr(args)}${title ? ` title="${attr(title)}"` : ""}${ariaLabel ? ` aria-label="${attr(ariaLabel)}"` : ""}>${esc(text)}</button>`;
  const linkButton = (text, href, className = "secondary small") => `<a class="btn rf-btn ${className}" href="${attr(href)}">${esc(text)}</a>`;

  // หัวหน้า: ชื่อหน้า + ปุ่มของหน้า
  const pageHead = (title, actions = "") => F().pageHead({ factory: { icon: ICON } }, title, actions);
  const back = (href, text) => `<a class="request-back-link" href="${attr(href)}">${esc(text)}</a>`;
  const note = (text) => `<p class="small muted">${esc(text)}</p>`;
  const readOnlyNote = (ctx) => (ctx.canWrite ? "" : `<p class="small muted" role="note">${esc("บัญชีนี้ดูได้อย่างเดียว ผู้ที่บันทึกหรือแก้ไขได้คือแผนก WH ผู้จัดการทั่วไป ผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน และผู้ดูแลระบบ")}</p>`);

  // ---------- วาดหน้า ----------
  function pageCtx(params, snap) {
    const employee = state.employee;
    return {
      ui: UI(), params, snap: snap.data, q: (params.get("q") ?? "").trim().slice(0, 100), now: Date.now(), employee,
      canWrite: snap.data.access.canWrite && R().canWrite(employee), canImport: snap.data.access.canImport,
      pageUrl: (extra = {}) => withParams(params, extra), url: stockUrl,
      hold: () => { holding = true; },
    };
  }
  async function render(params) {
    const employee = state.employee;
    if (!R() || !D() || !F() || !R().canSee(employee)) return renderNotFound();
    const ui = UI();
    ui.module = "";
    holding = false;
    D().onChange(repaint);
    if (D().needsSnapshot()) D().loadSnapshot().then(repaint);
    const snap = D().snapshot();
    const id = viewIdOf(params);
    const view = views.get(id);
    const head = pageHead(LABEL);
    let body;
    let built = null;
    if (snap.status === "forbidden") body = `${head}${ui.card(ui.empty("บัญชีนี้ไม่มีสิทธิ์ดูสต็อกสินค้า"))}`;
    else if (snap.status === "error") body = `${head}${ui.card(ui.empty(R().errorText(snap.error), '<div class="rf-row"><button class="btn rf-btn secondary" type="button" data-stk-retry>ลองอีกครั้ง</button></div>'))}`;
    else if (!snap.data) body = `${head}${ui.card(ui.empty("กำลังโหลดข้อมูลสต็อก…"))}`;
    else if (!view) body = `${head}${ui.card(ui.empty("หน้านี้ยังไม่พร้อม"))}`;
    else {
      const ctx = pageCtx(params, snap);
      built = view.render(ctx);
      body = built.html;
      built.ctx = ctx;
    }
    app.innerHTML = shell(`<div class="rf-page bom-page stk-page" data-module="stock" data-rf-mod="" data-stk-view="${attr(id)}">${body}</div>`, ROUTE, LABEL);
    bindShell();
    const node = document.querySelector(".content");
    node.querySelector("[data-stk-retry]")?.addEventListener("click", () => { D().loadSnapshot({ force: true }).then(repaintNow); });
    delegate(node, "click", "[data-rf-go]", (element) => { location.hash = element.dataset.rfGo; });
    ui.labelTables(node);
    ui.enhanceDates(node);
    D().hydrateImages(node);
    built?.bind?.(node, built.ctx);
    return undefined;
  }

  root.MNP_STOCK_PAGES = {
    ROUTE, LABEL, ICON, MENU, render, subnav, register, viewIdOf, esc, attr, toast, repaint, repaintNow, hashNow, colorVar, badge, dash, storeName, goodsName, partnerName, storeChip, thumb, pager,
    openDialog, bindForm, delegate, argsOf, argsAttr, actButton, linkButton, pageHead, back, note, readOnlyNote, stockUrl, withParams, views,
  };
})(window);
