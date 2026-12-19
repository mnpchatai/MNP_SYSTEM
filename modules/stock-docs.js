// หน้า "เอกสาร" และ "ผู้ขาย / ลูกค้า" ของโมดูลสต็อกสินค้า #/stock
// เอกสาร: รายการกรองตามชนิด สถานะ การชำระ คลัง คู่ค้า ช่วงวันที่ ค้นหา (RPC app_stk_documents แบ่งหน้า) · หน้าเอกสาร ?doc=<id> (รายการ ปุ่มยืนยัน/ชำระ/แก้ไข/ยกเลิก ประวัติ ก่อน-หลังแก้)
// · ฟอร์มสร้าง/แก้ไข ?new=in|out|transfer|count / ?edit=<id> (เลือกสินค้าพร้อมยอดคงเหลือในคลังที่เลือก · แสดงยอดที่ขาดก่อนบันทึก · ใบนับแสดงยอดในระบบ ยอดที่นับ ผลต่าง)
// เลขรหัสเอกสารสร้างครั้งเดียวต่อฟอร์ม (ส่งซ้ำไม่บันทึกซ้ำ) · STK_STALE = โหลดข้อมูลล่าสุดและแจ้ง โดยไม่ล้างสิ่งที่พิมพ์ · ใบชนิด adjust อ่านอย่างเดียว
// ผู้ขาย / ลูกค้า: สองแท็บ ค้นหา เพิ่ม/แก้ไข/ปิดใช้งาน ลิงก์ไปเอกสารของคู่ค้า · ลงทะเบียนกับ modules/stock-pages.js · สิทธิ์จริงตัดสินที่ฐานข้อมูล
(function (root) {
  const S = root.MNP_STOCK_PAGES;
  const { esc, attr } = S;
  const R = () => root.MNP_STOCK_RULES;
  const D = () => root.MNP_STOCK_DATA;
  const PAGE_ROWS = 50;
  const docUrl = (id) => S.stockUrl({ v: "docs", doc: id });
  const NEW_TYPES = Object.freeze(["in", "out", "transfer", "count"]);
  const NEW_LABEL = Object.freeze({ in: "รับเข้า", out: "จ่ายออก", transfer: "โอนระหว่างคลัง", count: "นับสต็อก" });
  const TITLE_ADJUST = "ปรับยอดให้ตรงกับ StoDo";
  const docTitle = (doc) => (doc.type === "adjust" ? TITLE_ADJUST : `${R().typeLabel(doc.type)}${doc.docNo ? ` ${doc.docNo}` : ""}`);
  const isTrade = (type) => type === "in" || type === "out";

  const statusBadges = (doc) => [
    doc.status && doc.status !== "posted" ? S.badge(R().STATUS_TONE[doc.status] ?? "", R().statusLabel(doc.status)) : "",
    isTrade(doc.type) && doc.status === "posted" && !doc.isPaid ? S.badge("warn", "ยังไม่ชำระ") : "",
  ].filter(Boolean).join(" ");
  const storesText = (ctx, doc) => (doc.type === "transfer" ? `${S.storeChip(ctx.snap, doc.storeId)} → ${S.storeChip(ctx.snap, doc.destStoreId)}` : doc.storeId ? S.storeChip(ctx.snap, doc.storeId) : S.dash);

  // ---------- รายการเอกสาร ----------
  const FILTER_KEYS = Object.freeze(["type", "status", "paid", "st", "partner", "from", "to", "q"]);
  function filterOf(ctx) {
    const { params, snap, q } = ctx;
    const filter = {};
    if (R().TYPE_LABEL[params.get("type")]) filter.type = params.get("type");
    if (R().STATUS_LABEL[params.get("status")]) filter.status = params.get("status");
    if (params.get("paid") === "1" || params.get("paid") === "0") filter.paid = params.get("paid") === "1";
    if (snap.storeById.has(params.get("st"))) filter.storeId = params.get("st");
    if (snap.partnerById.has(params.get("partner"))) filter.partnerId = params.get("partner");
    if (R().ymd(params.get("from"))) filter.from = R().ymd(params.get("from"));
    if (R().ymd(params.get("to"))) filter.to = R().ymd(params.get("to"));
    if (q) filter.q = q;
    return filter;
  }
  function listView(ctx) {
    const { snap, ui, params } = ctx;
    const filter = filterOf(ctx);
    const page = Math.max(1, Number(params.get("p")) || 1);
    const result = D().documents(filter, { limit: PAGE_ROWS, offset: (page - 1) * PAGE_ROWS });
    const opt = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));
    const select = (name, label, options, value, placeholder) => `<div class="field rf-field sr-filter"><label class="sr-only" for="stk-f-${name}">${esc(label)}</label>${ui.select(name, options, { value, placeholder, id: `stk-f-${name}`, extra: `data-stk-filter title="${attr(label)}"` })}</div>`;
    const date = (name, label, value) => ui.field(label, ui.input(name, { type: "date", value: value ?? "", id: `stk-f-${name}`, extra: `data-stk-filter title="${attr(label)}"` }), { id: `stk-f-${name}`, className: "sr-filter" });
    const search = `<form novalidate class="rf-search" data-stk-search role="search"><label class="sr-only" for="stk-q">ค้นหา</label>${ui.input("q", { id: "stk-q", type: "search", value: ctx.q, placeholder: "ค้นหาเลขที่ หมายเหตุ หรือคู่ค้า" })}<button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;
    const partners = snap.partners.map((row) => ({ value: row.id, label: `${row.name} (${R().KIND_LABEL[row.kind] ?? row.kind})` }));
    const toolbar = `<div class="rf-row sr-toolbar">${search}${select("type", "ชนิดเอกสาร", opt(R().TYPE_LABEL), filter.type ?? "", "ทุกชนิด")}${select("status", "สถานะ", opt(R().STATUS_LABEL), filter.status ?? "", "ทุกสถานะ")}${select("paid", "การชำระ", [{ value: "1", label: "ชำระแล้ว" }, { value: "0", label: "ยังไม่ชำระ" }], params.get("paid") ?? "", "ชำระแล้วและยังไม่ชำระ")}${select("st", "คลัง", snap.stores.map((row) => ({ value: row.id, label: row.name })), filter.storeId ?? "", "ทุกคลัง")}${select("partner", "ผู้ขาย / ลูกค้า", partners, filter.partnerId ?? "", "ทุกคู่ค้า")}${date("from", "ตั้งแต่", filter.from)}${date("to", "ถึง", filter.to)}${Object.keys(filter).length ? ui.link("ล้างตัวกรอง", S.stockUrl({ v: "docs" }), "btn rf-btn secondary small") : ""}</div>`;
    const tools = ctx.canWrite ? NEW_TYPES.map((type, index) => S.linkButton(NEW_LABEL[type], S.stockUrl({ v: "docs", new: type }), index === 0 ? "small" : "secondary small")).join("") : "";
    let body;
    if (result.status === "error") body = ui.card(ui.empty(R().errorText(result.error), '<div class="rf-row"><button class="btn rf-btn secondary" type="button" data-stk-act="retry">ลองอีกครั้ง</button></div>'));
    else if (result.status !== "ready" || !result.data) body = ui.card(ui.empty("กำลังโหลดเอกสาร…"));
    else {
      const paging = S.pager(ctx, result.data.total ?? 0, PAGE_ROWS);
      const rows = (result.data.rows ?? []).map((doc) => `<tr class="row-link"><td class="nowrap small">${esc(R().fmtDay(doc.docDate))}</td><td>${ui.link(doc.docNo || "(ไม่มีเลขที่)", docUrl(doc.id), "rf-mono row-link-main")} ${S.badge(R().TYPE_TONE[doc.type] ?? "", R().TYPE_SHORT[doc.type] ?? doc.type)}<div>${statusBadges(doc)}</div></td><td>${storesText(ctx, doc)}</td><td>${doc.partnerId ? esc(S.partnerName(snap, doc.partnerId)) : S.dash}</td><td class="right rf-mono">${esc(R().fmtQty(doc.lineCount))} รายการ${doc.type === "count" || doc.type === "adjust" ? "" : `<div class="small muted">${esc(R().fmtQty(doc.totalQuantity))} หน่วย</div>`}</td></tr>`);
      body = ui.card(`${ui.table(["วันที่", "เอกสาร", "คลัง", "ผู้ขาย / ลูกค้า", { label: "รายการ", className: "right" }], rows, { emptyText: Object.keys(filter).length ? "ไม่พบเอกสารตามตัวกรอง" : "ยังไม่มีเอกสาร" })}${paging.html}`, { flush: true });
    }
    return { html: `${S.pageHead("เอกสาร", tools ? `<div class="rf-row">${tools}</div>` : "")}${S.readOnlyNote(ctx)}${toolbar}${body}`, bind: bindList };
  }
  function bindList(node, ctx) {
    node.querySelectorAll("[data-stk-filter]").forEach((control) => control.addEventListener("change", () => { location.hash = ctx.pageUrl({ [control.name]: control.value || null }); }));
    node.querySelector("form[data-stk-search]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      location.hash = ctx.pageUrl({ q: String(new FormData(event.currentTarget).get("q") ?? "").trim().slice(0, 100) || null });
    });
    S.delegate(node, "click", '[data-stk-act="retry"]', () => { D().invalidate(); S.repaintNow(); });
  }

  // ---------- หน้าเอกสาร ----------
  const changeText = (ctx, changes) => {
    const before = changes?.before;
    const after = changes?.after;
    if (!before || !after) return "";
    const { snap } = ctx;
    const nameOf = { storeId: (id) => S.storeName(snap, id), destStoreId: (id) => S.storeName(snap, id), partnerId: (id) => S.partnerName(snap, id), docDate: (v) => R().fmtDay(v) };
    const label = { docDate: "วันที่", docNo: "เลขที่", storeId: "คลัง", destStoreId: "คลังปลายทาง", partnerId: "คู่ค้า", note: "หมายเหตุ" };
    const parts = Object.keys(label).filter((key) => (before[key] ?? "") !== (after[key] ?? "")).map((key) => {
      const show = (value) => (value ? (nameOf[key] ? nameOf[key](value) : String(value)) : "ว่าง");
      return `${label[key]}: ${show(before[key])} → ${show(after[key])}`;
    });
    const map = (lines) => new Map((lines ?? []).map((line) => [line.goodsId, Number(line.quantity)]));
    const was = map(before.lines);
    const now = map(after.lines);
    for (const id of new Set([...was.keys(), ...now.keys()])) {
      if (was.get(id) !== now.get(id)) parts.push(`${S.goodsName(snap, id) || "สินค้า"}: ${was.has(id) ? R().fmtQty(was.get(id)) : "ไม่มี"} → ${now.has(id) ? R().fmtQty(now.get(id)) : "เอาออก"}`);
    }
    return parts.join(" · ");
  }
  function detailView(ctx, id) {
    const { snap, ui } = ctx;
    const backLink = S.back(S.stockUrl({ v: "docs" }), "‹ เอกสาร");
    const entry = D().document(id);
    if (entry.status === "error") return { html: `${backLink}${S.pageHead("เอกสาร")}${ui.card(ui.empty(R().errorText(entry.error)))}` };
    if (entry.status !== "ready" || !entry.data) return { html: `${backLink}${S.pageHead("เอกสาร")}${ui.card(ui.empty("กำลังโหลดเอกสาร…"))}` };
    const doc = entry.data;
    const isCount = doc.type === "count" || doc.type === "adjust"; // สองชนิดนี้ตั้งยอดใหม่ จึงแสดงยอดเดิมและผลต่าง
    const editable = ctx.canWrite && doc.type !== "adjust" && doc.status !== "cancelled";
    const actions = [];
    if (editable && doc.status === "draft") actions.push(S.actButton("ยืนยันเอกสาร", "post", {}, { className: "small" }));
    if (editable) actions.push(S.linkButton("แก้ไข", S.stockUrl({ v: "docs", edit: doc.id })));
    if (editable && isTrade(doc.type) && doc.status === "posted") actions.push(doc.isPaid ? S.actButton("ทำเครื่องหมายยังไม่ชำระ", "unpaid", {}) : S.actButton("ทำเครื่องหมายชำระแล้ว", "paid", {}));
    if (editable) actions.push(S.actButton("ยกเลิกเอกสาร", "cancel", {}, { className: "secondary small" }));
    const kv = ui.kv([
      ["วันที่", esc(R().fmtDay(doc.docDate))], ["คลัง", storesText(ctx, doc)], doc.partnerId ? [R().KIND_LABEL[snap.partnerById.get(doc.partnerId)?.kind] ?? "คู่ค้า", esc(S.partnerName(snap, doc.partnerId))] : null,
      isTrade(doc.type) && doc.status === "posted" ? ["การชำระ", doc.isPaid ? S.badge("good", "ชำระแล้ว") : S.badge("warn", "ยังไม่ชำระ")] : null,
      doc.note ? ["หมายเหตุ", esc(doc.note)] : null, ["สร้าง", esc(`${R().fmtDateTime(doc.createdAt)}${doc.createdBy ? ` · ${doc.createdBy}` : ""}`)],
      doc.status === "cancelled" ? ["ยกเลิก", esc(`${R().fmtDateTime(doc.cancelledAt)}${doc.cancelledBy ? ` · ${doc.cancelledBy}` : ""}${doc.cancelReason ? ` · ${doc.cancelReason}` : ""}`)] : null,
    ]);
    const head = isCount ? ["สินค้า", { label: doc.type === "adjust" ? "ผลรวมจากเอกสาร" : "ยอดในระบบ", className: "right" }, { label: doc.type === "adjust" ? "ยอดใน StoDo" : "นับได้", className: "right" }, { label: "ผลต่าง", className: "right" }] : ["สินค้า", { label: "จำนวน", className: "right" }];
    const lines = (doc.lines ?? []).map((line) => {
      const goods = snap.goodsById.get(line.goodsId);
      const name = goods ? ui.link(goods.name, S.stockUrl({ goods: goods.id }), "row-link-main") : esc("(สินค้าที่ถูกลบ)");
      const unit = goods?.unit ? ` <span class="muted">${esc(goods.unit)}</span>` : "";
      if (!isCount) return `<tr><td>${name}</td><td class="right rf-mono">${esc(R().fmtQty(line.quantity))}${unit}</td></tr>`;
      const diff = Number(line.difference) || 0;
      return `<tr><td>${name}</td><td class="right rf-mono">${line.previousQuantity === null || line.previousQuantity === undefined ? S.dash : esc(R().fmtQty(line.previousQuantity))}</td><td class="right rf-mono">${esc(R().fmtQty(line.quantity))}${unit}</td><td class="right rf-mono"><strong class="${diff < 0 ? "stk-out" : diff > 0 ? "stk-in" : ""}">${esc(R().signed(diff))}</strong></td></tr>`;
    });
    const events = (doc.events ?? []).slice().reverse().map((event) => `<tr><td class="nowrap small">${esc(R().fmtDateTime(event.at))}</td><td class="small">${esc(event.by ?? "")}</td><td>${esc(R().ACTION_LABEL[event.action] ?? event.action)}</td><td class="small">${esc([event.reason, changeText(ctx, event.changes)].filter(Boolean).join(" · "))}</td></tr>`);
    const adjustNote = doc.type === "adjust" ? ui.callout("info", esc("เอกสารนี้ระบบสร้างตอนนำเข้าข้อมูลจาก StoDo เพื่อให้ยอดตรงกับ StoDo แก้ไขหรือยกเลิกไม่ได้")) : "";
    return {
      html: `${backLink}${S.pageHead(docTitle(doc), `<div class="rf-row">${statusBadges(doc)}${actions.join("")}</div>`)}${adjustNote}${S.readOnlyNote(ctx)}${ui.card(kv, { title: esc("ข้อมูลเอกสาร") })}${ui.card(ui.table(head, lines, { emptyText: "เอกสารนี้ไม่มีรายการสินค้า" }), { title: esc("รายการสินค้า"), flush: true })}${ui.card(ui.table(["เมื่อ", "โดย", "การกระทำ", "รายละเอียด"], events, { emptyText: "ยังไม่มีประวัติ" }), { title: esc("ประวัติ"), flush: true })}`,
      bind: (node, bound) => bindDetail(node, bound, doc),
    };
  }
  function bindDetail(node, ctx, doc) {
    const run = async (promise, done) => {
      const result = await promise;
      if (!result.ok) {
        S.toast(result.message, "error");
        if (["STK_STALE", "STK_NOT_DRAFT", "STK_CANCELLED"].includes(result.code)) { D().document(doc.id, { force: true }); D().loadSnapshot({ force: true }); }
        return;
      }
      S.toast(done);
      S.repaintNow();
    };
    S.delegate(node, "click", "[data-stk-act]", async (element) => {
      const act = element.dataset.stkAct;
      if (act === "post") {
        if (await confirmDialog({ title: `ยืนยัน${docTitle(doc)}?`, message: "ระบบจะเพิ่มหรือลดยอดคงเหลือตามรายการในเอกสารนี้ทันที", confirmLabel: "ยืนยันเอกสาร" })) await run(D().postDraft(doc.id, doc.revision), "ยืนยันเอกสารและปรับยอดแล้ว");
      } else if (act === "paid" || act === "unpaid") await run(D().setPaid(doc.id, act === "paid", doc.revision), act === "paid" ? "ทำเครื่องหมายชำระแล้ว" : "ทำเครื่องหมายยังไม่ชำระ");
      else if (act === "cancel") cancelDialog(ctx, doc);
    });
  }

  // ยกเลิกเอกสาร: เหตุผลไม่บังคับ (เก็บไว้ในประวัติ)
  function cancelDialog(ctx, doc) {
    const { ui } = ctx;
    S.openDialog({
      name: "stockCancel", title: `ยกเลิก${docTitle(doc)}?`,
      body: `<form novalidate id="stk-cancel-form"><p>${esc(doc.status === "posted" ? "ระบบจะย้อนผลของเอกสารนี้ต่อยอดคงเหลือ และเอกสารที่ยกเลิกแล้วแก้ไขไม่ได้" : "เอกสารที่ยกเลิกแล้วแก้ไขไม่ได้")}</p>${ui.field("เหตุผล (ไม่บังคับ)", ui.input("reason", { id: "stk-c-reason", extra: 'maxlength="500"' }), { id: "stk-c-reason" })}</form>`,
      footer: `${ui.closeButton("ไม่ยกเลิก")}<button class="btn rf-btn danger" type="submit" form="stk-cancel-form">ยกเลิกเอกสาร</button>`,
      bind: (box) => S.bindForm(box, "#stk-cancel-form", async (values) => {
        const result = await D().cancelDocument(doc.id, doc.revision, String(values.reason ?? "").trim() || null);
        if (!result.ok) { D().document(doc.id, { force: true }); D().loadSnapshot({ force: true }); }
        return result;
      }, { success: "ยกเลิกเอกสารแล้ว" }),
    });
  }

  // ---------- ฟอร์มเอกสาร ----------
  // ค้างในหน่วยความจำของหน้า: กลับมาที่ฟอร์มเดิมแล้วข้อมูลยังอยู่ · id สร้างครั้งเดียวต่อฟอร์ม (กุญแจกันบันทึกซ้ำ)
  let form = null;
  const blankForm = (key, type) => ({ key, id: D().newId(), revision: null, type, docNo: "", docDate: R().bangkokDay(), storeId: "", destStoreId: "", partnerId: "", note: "", isPaid: type === "in" || type === "out" ? true : false, lines: [], draft: false });
  function startForm(ctx, key) {
    const { params, snap } = ctx;
    if (form?.key === key) return form;
    if (params.get("new")) {
      const type = params.get("new");
      form = blankForm(key, type);
      const store = params.get("store");
      const active = snap.stores.filter((row) => row.isActive);
      form.storeId = snap.storeById.has(store) ? store : active.length === 1 ? active[0].id : "";
      const goods = params.get("goods");
      if (goods && snap.goodsById.has(goods) && !form.storeId) {
        // มาจากหน้าสินค้า: ของอยู่คลังเดียว = เลือกคลังนั้นให้
        const held = active.filter((row) => R().quantityIn(snap, goods, row.id) > 0);
        if (held.length === 1) form.storeId = held[0].id;
      }
      if (goods && snap.goodsById.has(goods)) form.lines.push({ goodsId: goods, quantity: type === "count" ? "" : "1" });
    }
    return form;
  }
  function formView(ctx) {
    const { snap, ui, params } = ctx;
    const editId = params.get("edit");
    const type = editId ? null : params.get("new");
    const backHref = editId ? docUrl(editId) : S.stockUrl({ v: "docs" });
    const backLink = S.back(backHref, editId ? "‹ เอกสาร" : "‹ เอกสาร");
    if (!ctx.canWrite) return { html: `${backLink}${S.pageHead("เอกสาร")}${ui.card(ui.empty("บัญชีนี้ไม่มีสิทธิ์บันทึกเอกสาร (ผู้ที่บันทึกได้คือแผนก WH ผู้จัดการทั่วไป ผู้จัดการโรงงาน ผู้ช่วยผู้จัดการโรงงาน และผู้ดูแลระบบ)"))}` };
    let key;
    let original = null;
    if (editId) {
      const entry = D().document(editId);
      if (entry.status === "error") return { html: `${backLink}${S.pageHead("เอกสาร")}${ui.card(ui.empty(R().errorText(entry.error)))}` };
      if (entry.status !== "ready" || !entry.data) return { html: `${backLink}${S.pageHead("เอกสาร")}${ui.card(ui.empty("กำลังโหลดเอกสาร…"))}` };
      original = entry.data;
      if (original.type === "adjust" || original.status === "cancelled") return { html: `${backLink}${S.pageHead(docTitle(original))}${ui.card(ui.empty(original.type === "adjust" ? "เอกสารปรับยอดแก้ไขไม่ได้" : "เอกสารที่ยกเลิกแล้วแก้ไขไม่ได้"))}` };
      key = `edit:${editId}`;
      if (form?.key !== key) {
        form = { key, id: original.id, revision: original.revision, type: original.type, docNo: original.docNo ?? "", docDate: R().ymd(original.docDate), storeId: original.storeId ?? "", destStoreId: original.destStoreId ?? "", partnerId: original.partnerId ?? "", note: original.note ?? "", isPaid: original.isPaid === true, draft: original.status === "draft", lines: (original.lines ?? []).map((line) => ({ goodsId: line.goodsId, quantity: String(line.quantity) })) };
      }
    } else {
      if (!NEW_TYPES.includes(type)) return { html: `${backLink}${S.pageHead("เอกสาร")}${ui.card(ui.empty("ไม่รู้จักชนิดเอกสารนี้"))}` };
      key = `new:${type}`;
      startForm(ctx, key);
    }
    ctx.hold();
    const f = form;
    const title = editId ? `แก้ไข${docTitle(original)}` : `${R().typeLabel(f.type)}ใหม่`;
    const stores = snap.stores.filter((row) => row.isActive || row.id === f.storeId || row.id === f.destStoreId);
    const partnerKind = f.type === "in" ? "supplier" : "customer";
    const partners = snap.partners.filter((row) => row.kind === partnerKind && (row.isActive || row.id === f.partnerId));
    const storeOpts = stores.map((row) => ({ value: row.id, label: row.name }));
    const body = `<form novalidate id="stk-doc-form" data-stk-doc>
      <div class="rf-grid rf-g3">
        ${ui.field("วันที่", ui.input("docDate", { type: "date", value: f.docDate, required: true, id: "stk-d-date" }), { id: "stk-d-date", required: true })}
        ${ui.field("เลขที่เอกสาร", ui.input("docNo", { value: f.docNo, id: "stk-d-no", placeholder: "เว้นว่าง = ระบบออกเลขให้" }), { id: "stk-d-no" })}
        ${ui.field(f.type === "transfer" ? "คลังต้นทาง" : "คลัง", ui.select("storeId", storeOpts, { value: f.storeId, placeholder: "เลือกคลัง", id: "stk-d-store", extra: f.type === "count" && editId ? "disabled" : "required" }), { id: "stk-d-store", required: true })}
        ${f.type === "transfer" ? ui.field("คลังปลายทาง", ui.select("destStoreId", storeOpts, { value: f.destStoreId, placeholder: "เลือกคลังปลายทาง", id: "stk-d-dest", extra: "required" }), { id: "stk-d-dest", required: true }) : ""}
        ${isTrade(f.type) ? ui.field(R().KIND_LABEL[partnerKind], ui.select("partnerId", partners.map((row) => ({ value: row.id, label: row.name })), { value: f.partnerId, placeholder: `ไม่ระบุ${R().KIND_LABEL[partnerKind]}`, id: "stk-d-partner" }), { id: "stk-d-partner" }) : ""}
      </div>
      ${isTrade(f.type) ? `<label class="stk-check"><input type="checkbox" name="isPaid"${f.isPaid ? " checked" : ""}> <span>ชำระแล้ว</span></label>` : ""}
      ${ui.field("หมายเหตุ", ui.textarea("note", { value: f.note, rows: 2 }))}
      <section class="stk-lines" aria-label="รายการสินค้า">
        <h2 class="bom-h3">รายการสินค้า <span class="field-required">(จำเป็น)</span></h2>
        <div class="rf-row stk-pick"><div class="field rf-field stk-pick-goods"><label for="stk-d-pick">เพิ่มสินค้า</label><select class="select rf-select" id="stk-d-pick" data-stk-pick></select></div>
          <div class="field rf-field"><label for="stk-d-scan">สแกนบาร์โค้ด</label><input class="input rf-input" id="stk-d-scan" type="text" inputmode="numeric" autocomplete="off" placeholder="สแกนแล้วกด Enter" data-stk-scan></div>
          ${f.type === "count" ? S.actButton("เพิ่มสินค้าทุกตัวที่มียอดในคลังนี้", "addAll", {}) : ""}</div>
        <div data-stk-lines></div>
        <div data-stk-problems role="alert"></div>
      </section></form>`;
    const draftOk = !editId && f.type !== "count";
    const buttons = `${draftOk ? `<button class="btn rf-btn secondary" type="submit" form="stk-doc-form" data-stk-save="draft">บันทึกเป็นร่าง / ใบสั่ง</button>` : ""}<button class="btn rf-btn" type="submit" form="stk-doc-form" data-stk-save="post">${esc(editId ? "บันทึกการแก้ไข" : f.type === "count" ? "บันทึกการนับ" : "บันทึก")}</button>`;
    return { html: `${backLink}${S.pageHead(title)}${ui.card(body)}<div class="stk-formbar rf-row">${S.linkButton("ยกเลิก", backHref)}${buttons}</div>`, bind: (node, bound) => bindForm(node, bound, { original }) };
  }

  function bindForm(node, ctx, { original }) {
    const { snap, ui } = ctx;
    const f = form;
    const formNode = node.querySelector("#stk-doc-form");
    const balanceOf = (goodsId, storeId) => R().quantityIn(snap, goodsId, storeId);
    const options = () => {
      const pick = node.querySelector("[data-stk-pick]");
      const goods = snap.goods.filter((row) => row.isActive).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), "th"));
      pick.innerHTML = `<option value="">${esc(f.storeId ? "เลือกสินค้า" : "เลือกคลังก่อน")}</option>${goods.map((row) => `<option value="${attr(row.id)}">${esc(`${row.name}${row.sku ? ` · ${row.sku}` : ""}${f.storeId ? ` · คงเหลือ ${R().fmtQty(balanceOf(row.id, f.storeId))}${row.unit ? ` ${row.unit}` : ""}` : ""}`)}</option>`).join("")}`;
      pick.value = "";
    };
    const validate = () => R().validateDocument({ ...f, draft: f.draft }, { balanceOf, original: original && original.status !== "draft" ? original : null, partnerKind: (id) => snap.partnerById.get(id)?.kind ?? null });
    const paintLines = () => {
      const check = validate();
      const rows = f.lines.map((line, index) => {
        const goods = snap.goodsById.get(line.goodsId);
        const recorded = f.type === "count" && original && original.type === "count" ? Number((original.lines ?? []).find((entry) => entry.goodsId === line.goodsId)?.previousQuantity ?? balanceOf(line.goodsId, f.storeId)) : balanceOf(line.goodsId, f.storeId);
        const after = check.projected.get(`${line.goodsId}|${f.storeId}`);
        const input = `<input class="input rf-input stk-qty" type="number" step="any" min="0" inputmode="decimal" value="${attr(line.quantity)}" data-stk-qty="${index}" aria-label="${attr(`${f.type === "count" ? "จำนวนที่นับ" : "จำนวน"} ${goods?.name ?? ""}`)}">`;
        const cells = f.type === "count"
          ? `<td class="right rf-mono">${esc(R().fmtQty(recorded))}</td><td class="right">${input}</td><td class="right rf-mono" data-stk-diff="${index}">${line.quantity === "" ? S.dash : esc(R().signed((Number(line.quantity) || 0) - recorded))}</td>`
          : `<td class="right rf-mono">${f.storeId ? esc(R().fmtQty(recorded)) : S.dash}</td><td class="right">${input}</td><td class="right rf-mono" data-stk-after="${index}">${after === undefined || f.draft ? S.dash : esc(R().fmtQty(after))}</td>`;
        return `<tr><td>${goods ? esc(goods.name) : esc("(สินค้าที่ถูกลบ)")}${goods?.unit ? ` <span class="muted small">${esc(goods.unit)}</span>` : ""}</td>${cells}<td class="right">${S.actButton("เอาออก", "remove", { index }, { ariaLabel: `เอา ${goods?.name ?? ""} ออก` })}</td></tr>`;
      });
      const head = f.type === "count" ? ["สินค้า", { label: "ยอดในระบบ", className: "right" }, { label: "นับได้", className: "right" }, { label: "ผลต่าง", className: "right" }, ""] : ["สินค้า", { label: "คงเหลือตอนนี้", className: "right" }, { label: "จำนวน", className: "right" }, { label: "คงเหลือหลังบันทึก", className: "right" }, ""];
      node.querySelector("[data-stk-lines]").innerHTML = ui.table(head, rows, { emptyText: "ยังไม่มีสินค้า เลือกสินค้าจากช่องด้านบน" });
      ui.labelTables(node.querySelector("[data-stk-lines]"));
      paintProblems(check);
    };
    // ยอดที่ขาด (ก่อนบันทึก) และข้อผิดพลาดของรายการ · ไม่ทับสิ่งที่พิมพ์ในช่องจำนวน
    const paintProblems = (check = validate()) => {
      const lineErrors = check.errors.filter((error) => error.field.startsWith("lines")).map((error) => error.message);
      const shortage = check.shortages.map((item) => `${S.goodsName(snap, item.goodsId)} (${S.storeName(snap, item.storeId)}) มี ${R().fmtQty(item.balance)} ต้องการ ${R().fmtQty(Math.abs(item.change))} ขาด ${R().fmtQty(item.shortage)}`);
      node.querySelector("[data-stk-problems]").innerHTML = shortage.length ? ui.callout("bad", `<strong>${esc("สต็อกไม่พอ ระบบไม่ให้ยอดติดลบ")}</strong><ul class="cost-missing">${shortage.map((text) => `<li>${esc(text)}</li>`).join("")}</ul>`) : lineErrors.length && f.showErrors ? ui.callout("warn", esc([...new Set(lineErrors)].join(" · "))) : "";
      f.lines.forEach((line, index) => {
        const goods = snap.goodsById.get(line.goodsId);
        const after = check.projected.get(`${line.goodsId}|${f.storeId}`);
        const cell = node.querySelector(`[data-stk-after="${index}"]`);
        if (cell) cell.innerHTML = after === undefined || f.draft ? S.dash : `<span class="${after < 0 ? "stk-out" : ""}">${esc(R().fmtQty(after))}</span>`;
        const diff = node.querySelector(`[data-stk-diff="${index}"]`);
        if (diff) {
          const recorded = balanceOf(line.goodsId, f.storeId);
          diff.innerHTML = line.quantity === "" ? S.dash : esc(R().signed((Number(line.quantity) || 0) - (original && original.type === "count" ? Number((original.lines ?? []).find((entry) => entry.goodsId === line.goodsId)?.previousQuantity ?? recorded) : recorded)));
        }
        void goods;
      });
    };
    const addGoods = (goodsId, quantity) => {
      const existing = f.lines.find((line) => line.goodsId === goodsId);
      if (existing) {
        if (f.type !== "count") existing.quantity = String((Number(existing.quantity) || 0) + 1);
        else { S.toast("สินค้านี้อยู่ในใบนับแล้ว", "error"); return; }
      } else f.lines.push({ goodsId, quantity: quantity ?? (f.type === "count" ? "" : "1") });
      paintLines();
    };
    options();
    paintLines();

    // ช่องข้อมูลของเอกสาร → ค่าในฟอร์ม (ไม่วาดหน้าใหม่)
    formNode.addEventListener("input", (event) => {
      const target = event.target;
      if (target.dataset.stkQty !== undefined) { f.lines[Number(target.dataset.stkQty)].quantity = target.value; paintProblems(); return; }
      if (target.name === "docDate") f.docDate = target.value;
      else if (target.name === "docNo") f.docNo = target.value;
      else if (target.name === "note") f.note = target.value;
    });
    formNode.addEventListener("change", (event) => {
      const target = event.target;
      if (target.name === "storeId") { f.storeId = target.value; options(); paintLines(); }
      else if (target.name === "destStoreId") { f.destStoreId = target.value; paintProblems(); }
      else if (target.name === "partnerId") f.partnerId = target.value;
      else if (target.name === "isPaid") f.isPaid = target.checked;
      else if (target.name === "docDate") f.docDate = target.value;
      else if (target.dataset.stkPick !== undefined && target.value) { addGoods(target.value); options(); }
    });
    node.querySelector("[data-stk-scan]")?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const hit = R().scanHit(snap.goods.filter((row) => row.isActive), event.currentTarget.value);
      if (!hit) { S.toast("ไม่พบสินค้าที่มีบาร์โค้ดนี้", "error"); return; }
      event.currentTarget.value = "";
      addGoods(hit.id);
    });
    S.delegate(node, "click", "[data-stk-act]", (element) => {
      const act = element.dataset.stkAct;
      if (act === "remove") { f.lines.splice(S.argsOf(element).index, 1); paintLines(); }
      else if (act === "addAll") {
        if (!f.storeId) { S.toast("เลือกคลังก่อน", "error"); return; }
        for (const row of snap.balances.filter((entry) => entry.storeId === f.storeId && entry.quantity !== 0)) if (!f.lines.some((line) => line.goodsId === row.goodsId)) f.lines.push({ goodsId: row.goodsId, quantity: "" }); // ไม่เติมยอดให้: ตัวที่ไม่ได้นับจริงต้องไม่ถูกบันทึกว่านับแล้ว
        paintLines();
      }
    });

    let saving = false;
    formNode.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (saving) return;
      const submitter = event.submitter ?? document.querySelector("[data-stk-save=post]");
      const asDraft = submitter?.dataset?.stkSave === "draft";
      f.showErrors = true;
      f.draft = asDraft || (original?.status === "draft");
      if (!ui.validateForm(formNode)) return;
      const blanks = f.type === "count" ? f.lines.filter((line) => line.quantity === "").length : 0;
      if (blanks && blanks < f.lines.length) {
        if (!(await confirmDialog({ title: `ยังไม่ได้กรอก ${R().fmtQty(blanks)} รายการ`, message: "ระบบจะบันทึกเฉพาะรายการที่กรอกจำนวนแล้ว ส่วนที่เว้นว่างจะคงยอดเดิม", confirmLabel: "บันทึกเฉพาะที่กรอก", cancelLabel: "กลับไปกรอก" }))) return;
        f.lines = f.lines.filter((line) => line.quantity !== "");
        paintLines();
      }
      const check = validate();
      if (check.errors.length) { paintProblems(check); S.toast(check.errors[0].message, "error"); return; }
      if (check.shortages.length && !asDraft && original?.status !== "draft") { paintProblems(check); node.querySelector("[data-stk-problems]")?.scrollIntoView?.({ block: "center" }); S.toast("สต็อกไม่พอ แก้จำนวนก่อนบันทึก", "error"); return; }
      const doc = {
        id: f.id, revision: f.revision, type: f.type, docNo: f.docNo.trim(), docDate: f.docDate, storeId: f.storeId, destStoreId: f.type === "transfer" ? f.destStoreId : null,
        partnerId: isTrade(f.type) ? f.partnerId || null : null, note: f.note.trim(), isPaid: isTrade(f.type) ? f.isPaid : false, reason: null,
        lines: f.lines.map((line) => ({ goodsId: line.goodsId, quantity: Number(line.quantity) })),
      };
      if (!f.revision && f.type !== "count") doc.draft = asDraft;
      saving = true;
      const buttons = [...document.querySelectorAll("[data-stk-save]")];
      buttons.forEach((button) => { button.disabled = true; });
      const result = await D().saveDocument(doc);
      saving = false;
      buttons.forEach((button) => { button.disabled = false; });
      if (!result.ok) {
        S.toast(result.message, "error");
        if (["STK_STALE", "STK_INSUFFICIENT"].includes(result.code)) {
          await D().loadSnapshot({ force: true });
          if (result.code === "STK_STALE" && f.revision !== null) {
            const fresh = await D().document(f.id, { force: true });
            const loaded = await waitFor(fresh);
            if (loaded?.revision !== undefined) f.revision = loaded.revision;
          }
          options();
          paintLines();
        }
        return;
      }
      const saved = result.data;
      form = null;
      S.toast(asDraft ? "บันทึกเป็นร่างแล้ว" : editOrNew(original, f));
      location.hash = docUrl(saved.id);
    });
  }
  const editOrNew = (original, f) => (original ? "บันทึกการแก้ไขแล้ว" : f.type === "count" ? "บันทึกการนับสต็อกแล้ว" : "บันทึกเอกสารแล้ว");
  // รอผลโหลดเอกสาร (ensure คืนรายการที่กำลังโหลด): เช็กแคชสั้น ๆ
  async function waitFor(entry) {
    for (let tries = 0; tries < 40; tries += 1) {
      const current = entry.status === "ready" ? entry : D().cached(`doc:${form?.id ?? ""}`);
      if (current?.status === "ready") return current.data;
      if (current?.status === "error") return null;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return null;
  }

  // ---------- ผู้ขาย / ลูกค้า ----------
  function partnersView(ctx) {
    const { snap, ui, params, q } = ctx;
    const kind = params.get("kind") === "customer" ? "customer" : "supplier";
    const all = snap.partners.filter((row) => row.kind === kind);
    const list = all.filter((row) => !q || R().normText(`${row.name} ${row.phone ?? ""} ${row.note ?? ""}`).includes(R().normText(q))).sort((a, b) => (b.isActive === true) - (a.isActive === true) || String(a.name).localeCompare(String(b.name), "th"));
    const tabs = ui.tabs([{ id: "supplier", label: `ผู้ขาย (${snap.partners.filter((row) => row.kind === "supplier").length})` }, { id: "customer", label: `ลูกค้า (${snap.partners.filter((row) => row.kind === "customer").length})` }], kind, (id) => ctx.pageUrl({ kind: id === "supplier" ? null : id, q: null }));
    const search = `<form novalidate class="rf-search" data-stk-search role="search"><label class="sr-only" for="stk-q">ค้นหา</label>${ui.input("q", { id: "stk-q", type: "search", value: q, placeholder: "ค้นหาชื่อ เบอร์โทร หรือหมายเหตุ" })}<button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;
    const rows = list.map((row) => `<tr><td>${esc(row.name)}${row.isActive ? "" : ` ${S.badge("", "ปิดแล้ว")}`}</td><td>${row.phone ? esc(row.phone) : S.dash}</td><td class="small">${row.note ? esc(row.note) : S.dash}</td><td class="right">${ui.link("เอกสาร", S.stockUrl({ v: "docs", partner: row.id }), "btn rf-btn secondary small")}${ctx.canWrite ? `${S.actButton("แก้ไข", "edit", { id: row.id }, { ariaLabel: `แก้ไข ${row.name}` })}${S.actButton(row.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน", "toggle", { id: row.id }, { ariaLabel: `${row.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"} ${row.name}` })}` : ""}</td></tr>`);
    const add = ctx.canWrite ? S.actButton(`เพิ่ม${R().KIND_LABEL[kind]}`, "new", { kind }, { className: "small" }) : "";
    return { html: `${S.pageHead("ผู้ขาย / ลูกค้า", add ? `<div class="rf-row">${add}</div>` : "")}${S.readOnlyNote(ctx)}${tabs}<div class="rf-row sr-toolbar">${search}${q ? ui.link("ล้างคำค้น", ctx.pageUrl({ q: null }), "btn rf-btn secondary small") : ""}</div>${ui.card(ui.table([R().KIND_LABEL[kind], "โทรศัพท์", "หมายเหตุ", ""], rows, { emptyText: q ? "ไม่พบที่ค้นหา" : `ยังไม่มี${R().KIND_LABEL[kind]}` }), { flush: true })}`, bind: bindPartners };
  }
  function partnerDialog(ctx, row, kind) {
    const { ui } = ctx;
    const id = row?.id ?? D().newId();
    const body = `<form novalidate id="stk-partner-form">
      <div class="rf-grid rf-g2">${ui.field(`ชื่อ${R().KIND_LABEL[kind]}`, ui.input("name", { value: row?.name ?? "", required: true, id: "stk-p-name" }), { id: "stk-p-name", required: true })}${ui.field("โทรศัพท์", ui.input("phone", { value: row?.phone ?? "", id: "stk-p-phone", type: "tel" }), { id: "stk-p-phone" })}</div>
      ${ui.field("หมายเหตุ", ui.textarea("note", { value: row?.note ?? "", rows: 2 }))}
      ${row ? `<label class="stk-check"><input type="checkbox" name="isActive"${row.isActive ? " checked" : ""}> <span>ใช้งานอยู่</span></label>` : ""}</form>`;
    S.openDialog({
      name: "stockPartner", title: row ? `แก้ไข${R().KIND_LABEL[kind]}` : `เพิ่ม${R().KIND_LABEL[kind]}`, body,
      footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="stk-partner-form">บันทึก</button>`,
      bind: (box) => S.bindForm(box, "#stk-partner-form", (values) => D().savePartner({ id, kind, name: String(values.name).trim(), phone: String(values.phone ?? "").trim(), note: String(values.note ?? "").trim(), isActive: row ? values.isActive === "on" : true }), { success: "บันทึกแล้ว" }),
    });
  }
  function bindPartners(node, ctx) {
    node.querySelector("form[data-stk-search]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      location.hash = ctx.pageUrl({ q: String(new FormData(event.currentTarget).get("q") ?? "").trim().slice(0, 100) || null });
    });
    S.delegate(node, "click", "[data-stk-act]", async (element) => {
      const act = element.dataset.stkAct;
      const args = S.argsOf(element);
      if (act === "new") partnerDialog(ctx, null, args.kind);
      else if (act === "edit") { const row = ctx.snap.partnerById.get(args.id); if (row) partnerDialog(ctx, row, row.kind); }
      else if (act === "toggle") {
        const row = ctx.snap.partnerById.get(args.id);
        if (!row) return;
        if (row.isActive && !(await confirmDialog({ title: `ปิดใช้งาน "${row.name}"?`, message: "เอกสารเดิมยังอยู่ครบ แต่จะเลือกคู่ค้านี้ในเอกสารใหม่ไม่ได้", confirmLabel: "ปิดใช้งาน" }))) return;
        const result = await D().savePartner({ id: row.id, kind: row.kind, name: row.name, phone: row.phone ?? "", note: row.note ?? "", isActive: !row.isActive });
        if (!result.ok) S.toast(result.message, "error"); else { S.toast(row.isActive ? "ปิดใช้งานแล้ว" : "เปิดใช้งานแล้ว"); S.repaintNow(); }
      }
    });
  }

  S.register({
    id: "docs",
    render(ctx) {
      if (ctx.params.get("new") || ctx.params.get("edit")) return formView(ctx);
      if (ctx.params.get("doc")) return detailView(ctx, ctx.params.get("doc"));
      return listView(ctx);
    },
  });
  S.register({ id: "partners", render: partnersView });
  root.MNP_STOCK_DOCS = Object.freeze({ docUrl, docTitle, TITLE_ADJUST, FILTER_KEYS });
})(window);
