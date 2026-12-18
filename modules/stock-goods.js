// หน้า "สินค้า" ของโมดูลสต็อกสินค้า #/stock — รายการสินค้า (เปิดที่ของที่มียอด · ชิป มีของ / ต่ำกว่าขั้นต่ำ / ติดลบ / ทั้งหมด / ข้อมูลซ้ำ · ตัวเลือกคลัง · ป้าย · ค้นหาและเครื่องสแกนบาร์โค้ด)
// · หน้ารายละเอียด ?goods=<id> (รูป ข้อมูล ยอดต่อคลังพร้อมขั้นต่ำ ประวัติการเคลื่อนไหว ปุ่มรับเข้า/จ่ายออก/โอน/นับ) · ฟอร์มสร้าง/แก้ไข (ถามแค่ชื่อกับหน่วยก่อน ที่เหลืออยู่ใต้ "เพิ่มเติม") · เก็บถาวรแทนลบ
// · จัดการคลังและป้ายใน dialog · หน้าพิมพ์ป้าย ?labels=1 (modules/stock-label.js) · ปุ่มไปหน้านำเข้า (?import=1 · modules/stock-admin.js)
// ลงทะเบียนกับ modules/stock-pages.js · ซ่อนปุ่มตามสิทธิ์เป็นแค่ UX สิทธิ์จริงตัดสินที่ฐานข้อมูล
(function (root) {
  const S = root.MNP_STOCK_PAGES;
  const { esc, attr } = S;
  const R = () => root.MNP_STOCK_RULES;
  const D = () => root.MNP_STOCK_DATA;
  const PAGE_ROWS = 50;
  const MOVE_ROWS = 100;
  const detailUrl = (id) => S.stockUrl({ goods: id });
  const docNewUrl = (type, goodsId, storeId = "") => S.stockUrl({ v: "docs", new: type, goods: goodsId, store: storeId || null });

  // ---------- รายการสินค้า ----------
  const CHIPS = Object.freeze([["stock", "มีของ"], ["low", "ต่ำกว่าขั้นต่ำ"], ["neg", "ติดลบ"], ["all", "ทั้งหมด"], ["dup", "ข้อมูลซ้ำ"]]);
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), "th");

  function stateBadges(ctx, goods, { low, neg, dup }) {
    const out = [];
    if (!goods.isActive) out.push(S.badge("", "เก็บถาวร"));
    if (neg) out.push(S.badge("bad", "ติดลบ"));
    if (low) out.push(S.badge("warn", "ต่ำกว่าขั้นต่ำ"));
    if (dup) out.push(S.badge("info", "ข้อมูลซ้ำ"));
    return out.join(" ");
  }
  function quantityCell(ctx, goods, store) {
    const { snap } = ctx;
    if (store) return `<strong class="rf-mono">${esc(R().fmtQty(R().quantityIn(snap, goods.id, store)))}</strong>`;
    const rows = [...(snap.balanceOf.get(goods.id)?.values() ?? [])].filter((row) => row.quantity !== 0);
    const chips = rows.length > 1 ? `<div class="stk-chips">${rows.map((row) => S.storeChip(snap, row.storeId, `${S.storeName(snap, row.storeId)} ${R().fmtQty(row.quantity)}`)).join("")}</div>` : "";
    return `<strong class="rf-mono">${esc(R().fmtQty(R().quantityOf(snap, goods.id)))}</strong>${chips}`;
  }

  function listView(ctx) {
    const { snap, params, ui, q } = ctx;
    const store = snap.storeById.has(params.get("st")) ? params.get("st") : "";
    const tag = snap.tagById.has(params.get("tag")) ? params.get("tag") : "";
    const chip = CHIPS.some(([id]) => id === params.get("f")) ? params.get("f") : q ? "all" : "stock";
    const dup = R().duplicateGoods(snap.goods);
    const lowIds = new Set(R().belowMinimumRows(snap, store || null).map((row) => row.goodsId));
    const negIds = new Set(R().negativeRows(snap, store || null).map((row) => row.goodsId));
    const base = snap.goods.filter((goods) => !tag || goods.tagIds.includes(tag));
    const tests = {
      stock: (goods) => goods.isActive && R().quantityOf(snap, goods.id, store || null) !== 0,
      low: (goods) => lowIds.has(goods.id), neg: (goods) => negIds.has(goods.id), all: () => true, dup: (goods) => dup.ids.has(goods.id),
    };
    const counts = Object.fromEntries(CHIPS.map(([id]) => [id, base.filter(tests[id]).length]));
    let list = base.filter(tests[chip]).sort(byName);
    if (q) list = R().searchGoods(list, q);
    const paging = S.pager(ctx, list.length, PAGE_ROWS);
    const shown = list.slice(paging.offset, paging.offset + PAGE_ROWS);

    const chips = `<nav class="stk-filters" aria-label="กรองสินค้า">${CHIPS.map(([id, label]) => `<a class="stk-filter${id === chip ? " is-active" : ""}" href="${attr(ctx.pageUrl({ f: id === "stock" ? null : id }))}"${id === chip ? ' aria-current="true"' : ""}>${esc(label)} <span class="stk-filter-count">${esc(R().fmtQty(counts[id]))}</span></a>`).join("")}</nav>`;
    const storeSelect = `<div class="field rf-field sr-filter"><label class="sr-only" for="stk-store">คลัง</label>${ui.select("st", snap.stores.filter((row) => row.isActive || row.id === store).map((row) => ({ value: row.id, label: row.name })), { value: store, placeholder: `ทุกคลัง (${snap.stores.filter((row) => row.isActive).length})`, id: "stk-store", extra: 'data-stk-filter title="เลือกคลัง"' })}</div>`;
    const tagSelect = snap.tags.length ? `<div class="field rf-field sr-filter"><label class="sr-only" for="stk-tag">แท็ก</label>${ui.select("tag", snap.tags.filter((row) => row.isActive || row.id === tag).map((row) => ({ value: row.id, label: row.name })), { value: tag, placeholder: "ทุกแท็ก", id: "stk-tag", extra: 'data-stk-filter title="เลือกแท็ก"' })}</div>` : "";
    const hidden = ["st", "tag", "f"].map((key) => (params.get(key) ? `<input type="hidden" name="${key}" value="${attr(params.get(key))}">` : "")).join("");
    const search = `<form novalidate class="rf-search" data-stk-search role="search"><label class="sr-only" for="stk-q">ค้นหา</label>${ui.input("q", { id: "stk-q", type: "search", value: q, placeholder: "ค้นหาชื่อ SKU หรือสแกนบาร์โค้ด" })}${hidden}<button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;
    const tools = ctx.canWrite
      ? `${S.actButton("เพิ่มสินค้า", "newGoods", {}, { className: "small" })}${S.actButton("คลัง", "stores", {}, { title: "จัดการคลัง" })}${S.actButton("แท็ก", "tags", {}, { title: "จัดการแท็กโซน" })}${S.linkButton("พิมพ์ป้าย", S.stockUrl({ labels: 1 }))}${S.linkButton("นำเข้า", S.stockUrl({ import: 1 }))}`
      : S.linkButton("พิมพ์ป้าย", S.stockUrl({ labels: 1 }));
    const toolbar = `<div class="rf-row sr-toolbar">${search}${storeSelect}${tagSelect}${q ? ui.link("ล้างคำค้น", ctx.pageUrl({ q: null }), "btn rf-btn secondary small") : ""}</div>`;

    const rows = shown.map((goods) => {
      const flags = { low: lowIds.has(goods.id), neg: negIds.has(goods.id), dup: dup.ids.has(goods.id) };
      const sub = [goods.sku, goods.barcode].filter(Boolean).join(" · ");
      return `<tr class="row-link"><td class="stk-col-thumb">${S.thumb(ctx, goods)}</td><td><a class="row-link-main" href="${attr(detailUrl(goods.id))}">${esc(goods.name)}</a>${sub ? `<div class="small muted rf-mono">${esc(sub)}</div>` : ""}<div>${stateBadges(ctx, goods, flags)}</div></td><td class="right">${quantityCell(ctx, goods, store)}</td><td>${goods.unit ? esc(goods.unit) : S.dash}</td></tr>`;
    });
    const emptyText = q ? "ไม่พบสินค้าที่ค้นหา" : chip === "stock" ? "ยังไม่มีสินค้าที่มียอดคงเหลือ" : "ไม่มีสินค้าในหมวดนี้";
    const table = ui.table(["", "สินค้า", { label: "คงเหลือ", className: "right" }, "หน่วย"], rows, { emptyText });
    return { html: `${S.pageHead("สินค้า", `<div class="rf-row">${tools}</div>`)}${S.readOnlyNote(ctx)}${chips}${toolbar}${ui.card(`${table}${paging.html}`, { flush: true })}`, bind: bindList };
  }

  function bindList(node, ctx) {
    const { snap } = ctx;
    node.querySelectorAll("[data-stk-filter]").forEach((select) => select.addEventListener("change", () => { location.hash = ctx.pageUrl({ [select.name]: select.value || null }); }));
    node.querySelector("form[data-stk-search]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const value = String(new FormData(form).get("q") ?? "").trim().slice(0, 100);
      // เครื่องสแกนพิมพ์ตัวเลขแล้วกด Enter: บาร์โค้ดตรงกับสินค้าเดียว = เปิดหน้าสินค้านั้นเลย
      const hit = R().scanHit(snap.goods, value);
      if (hit) { location.hash = detailUrl(hit.id); return; }
      location.hash = ctx.pageUrl({ q: value || null });
    });
    S.delegate(node, "click", "[data-stk-act]", (element) => {
      const act = element.dataset.stkAct;
      if (act === "newGoods") goodsDialog(ctx, null);
      else if (act === "stores") manageDialog(ctx, "store");
      else if (act === "tags") manageDialog(ctx, "tag");
    });
  }

  // ---------- ฟอร์มสินค้า (dialog) ----------
  const hex = (value, fallback = "#64748b") => (/^#[0-9a-f]{6}$/i.test(String(value ?? "")) ? value : fallback);
  function goodsDialog(ctx, goods) {
    const { snap, ui } = ctx;
    const id = goods?.id ?? D().newId(); // สร้างครั้งเดียวต่อฟอร์ม: ส่งซ้ำ (ลองอีกครั้ง) ไม่ทำให้เกิดสินค้าสองตัว
    const units = [...new Set(snap.goods.map((row) => row.unit).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));
    const stores = snap.stores.filter((row) => row.isActive);
    const mins = stores.map((store) => ui.field(store.name, ui.input(`smin.${store.id}`, { type: "number", step: "any", min: 0, value: goods ? String(R().balanceRow(snap, goods.id, store.id)?.minQuantity || "") : "", placeholder: "ไม่กำหนด" }), { className: "stk-min-field" })).join("");
    const tagBoxes = snap.tags.filter((row) => row.isActive || goods?.tagIds.includes(row.id)).map((tag) => `<label class="stk-check"><input type="checkbox" name="tag" value="${attr(tag.id)}"${goods?.tagIds.includes(tag.id) ? " checked" : ""}> <span class="stk-chip"${S.colorVar(tag.color)}>${esc(tag.name)}</span></label>`).join("");
    const body = `<form novalidate id="stk-goods-form" data-stk-goods>
      <input type="hidden" name="revision" value="${attr(goods?.revision ?? "")}">
      <div class="rf-grid rf-g2">${ui.field("ชื่อสินค้า", ui.input("name", { value: goods?.name ?? "", required: true, id: "stk-g-name" }), { id: "stk-g-name", required: true })}${ui.field("หน่วย", ui.input("unit", { value: goods?.unit ?? "", required: true, id: "stk-g-unit", list: "stk-units" }), { id: "stk-g-unit", required: true })}</div>
      <datalist id="stk-units">${units.map((unit) => `<option value="${attr(unit)}"></option>`).join("")}</datalist>
      <details class="stk-more"${goods ? " open" : ""}><summary>เพิ่มเติม</summary>
        <div class="rf-grid rf-g2">${ui.field("SKU", ui.input("sku", { value: goods?.sku ?? "", id: "stk-g-sku" }), { id: "stk-g-sku" })}${ui.field("บาร์โค้ด (Barcode)", ui.input("barcode", { value: goods?.barcode ?? "", id: "stk-g-bar" }), { id: "stk-g-bar" })}</div>
        ${ui.field("รายละเอียด", ui.textarea("description", { value: goods?.description ?? "", rows: 2 }))}
        ${ui.field("ขั้นต่ำ (ใช้กับคลังที่ไม่ได้ตั้งค่าแยก)", ui.input("minQuantity", { type: "number", step: "any", min: 0, value: goods ? String(goods.minQuantity || "") : "", placeholder: "ไม่กำหนด", id: "stk-g-min" }), { id: "stk-g-min" })}
        ${tagBoxes ? `<fieldset class="stk-fieldset"><legend>แท็ก</legend><div class="stk-checks">${tagBoxes}</div></fieldset>` : ""}
        ${stores.length ? `<fieldset class="stk-fieldset"><legend>ขั้นต่ำแยกตามคลัง</legend><div class="rf-grid rf-g3">${mins}</div></fieldset>` : ""}
      </details></form>`;
    const dialog = S.openDialog({
      name: "stockGoods", title: goods ? "แก้ไขสินค้า" : "เพิ่มสินค้า", body, wide: true,
      footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="stk-goods-form">บันทึก</button>`,
      bind: (box) => S.bindForm(box, "#stk-goods-form", async (values, form) => {
        const data = new FormData(form);
        const row = {
          id, revision: values.revision === "" ? null : Number(values.revision), name: String(values.name).trim(), unit: String(values.unit).trim(), sku: String(values.sku ?? "").trim(),
          barcode: String(values.barcode ?? "").trim(), description: String(values.description ?? "").trim(), minQuantity: values.minQuantity === "" || values.minQuantity === undefined ? 0 : Number(values.minQuantity),
          tagIds: data.getAll("tag"), storeMins: stores.filter((store) => data.has(`smin.${store.id}`)).map((store) => ({ storeId: store.id, minQuantity: Number(data.get(`smin.${store.id}`) || 0) }))
            .filter((entry) => entry.minQuantity !== (R().balanceRow(snap, id, entry.storeId)?.minQuantity ?? 0)),
        };
        if (!goods) row.isActive = true;
        const same = snap.goods.filter((other) => other.id !== id && ((row.barcode && other.barcode === row.barcode) || R().normText(other.name) === R().normText(row.name)));
        if (same.length && !(await confirmDialog({ title: "มีสินค้าชื่อหรือบาร์โค้ดซ้ำ", message: `ซ้ำกับ "${same[0].name}"${same.length > 1 ? ` และอีก ${same.length - 1} รายการ` : ""} ต้องการบันทึกต่อหรือไม่` , confirmLabel: "บันทึกต่อ" }))) return { ok: false, message: "ยังไม่ได้บันทึก" };
        const result = await D().saveGoods([row]);
        if (!result.ok && result.code === "STK_STALE") {
          await D().loadSnapshot({ force: true });
          const fresh = D().snapshot().data?.goodsById.get(id);
          const field = box.querySelector('input[name="revision"]');
          if (fresh && field) field.value = String(fresh.revision);
        }
        return result;
      }, { success: goods ? "บันทึกสินค้าแล้ว" : "เพิ่มสินค้าแล้ว" }),
    });
    return dialog;
  }

  // ---------- จัดการคลัง / ป้าย (dialog) ----------
  const KINDS = {
    store: { title: "จัดการคลัง", list: (snap) => snap.stores, save: (row) => D().saveStore(row), noun: "คลัง", sorted: true },
    tag: { title: "จัดการแท็ก", list: (snap) => snap.tags, save: (row) => D().saveTag(row), noun: "แท็ก", sorted: false },
  };
  function manageDialog(ctx, kind) {
    const { snap, ui } = ctx;
    const def = KINDS[kind];
    const rows = def.list(snap);
    let editing = { id: D().newId(), isNew: true };
    const listHtml = rows.map((row) => `<tr><td>${S.storeChip({ storeById: new Map([[row.id, row]]) }, row.id, row.name)}</td><td>${row.isActive ? S.badge("good", "ใช้งานอยู่") : S.badge("", "ปิดแล้ว")}</td><td class="right">${S.actButton("แก้ไข", "edit", { id: row.id }, { ariaLabel: `แก้ไข${def.noun} ${row.name}` })}</td></tr>`);
    const body = `<form novalidate id="stk-manage-form" data-stk-manage>
        <div class="rf-grid rf-g2">${ui.field(`ชื่อ${def.noun}`, ui.input("name", { required: true, id: "stk-m-name" }), { id: "stk-m-name", required: true })}${ui.field("สี", `<input class="input rf-input stk-color" type="color" name="color" id="stk-m-color" value="#64748b"><label class="stk-check"><input type="checkbox" name="noColor"> <span>ไม่กำหนดสี</span></label>`, { id: "stk-m-color" })}</div>
        <label class="stk-check"><input type="checkbox" name="isActive" checked> <span>ใช้งานอยู่</span></label>
        <p class="small muted" data-stk-editing>กำลังเพิ่ม${esc(def.noun)}ใหม่</p>
      </form>${ui.table([def.noun, "สถานะ", ""], listHtml, { emptyText: `ยังไม่มี${def.noun}` })}`;
    S.openDialog({
      name: kind === "store" ? "stockStores" : "stockTags", title: def.title, body, wide: true,
      footer: `${ui.closeButton("ปิด")}<button class="btn rf-btn" type="submit" form="stk-manage-form">บันทึก${esc(def.noun)}</button>`,
      bind: (box) => {
        const form = box.querySelector("#stk-manage-form");
        S.delegate(box, "click", '[data-stk-act="edit"]', (element) => {
          const row = rows.find((entry) => entry.id === S.argsOf(element).id);
          if (!row) return;
          editing = { id: row.id, sort: row.sort, isNew: false };
          form.elements.name.value = row.name;
          form.elements.color.value = hex(row.color);
          form.elements.noColor.checked = !row.color;
          form.elements.isActive.checked = row.isActive;
          box.querySelector("[data-stk-editing]").textContent = `กำลังแก้ไข ${row.name}`;
          form.elements.name.focus();
        });
        S.bindForm(box, "#stk-manage-form", async (values) => {
          const row = { id: editing.id, name: String(values.name).trim(), color: values.noColor ? null : String(values.color), isActive: values.isActive === "on" };
          if (kind === "store") row.sort = editing.isNew ? Math.max(0, ...rows.map((entry) => Number(entry.sort) || 0)) + 1 : editing.sort;
          const result = await def.save(row);
          if (result.ok) editing = { id: D().newId(), isNew: true };
          return result;
        }, { success: `บันทึก${def.noun}แล้ว` });
      },
    });
  }

  // ---------- รายละเอียดสินค้า ----------
  function kvRow(label, html) { return html ? [label, html] : null; }
  function detailView(ctx, id) {
    const { snap, ui, params } = ctx;
    const goods = snap.goodsById.get(id);
    const backLink = S.back(S.stockUrl(), "‹ สินค้า");
    if (!goods) return { html: `${backLink}${S.pageHead("สินค้า")}${ui.card(ui.empty("ไม่พบสินค้านี้ (อาจถูกลบ หรือยังโหลดไม่เสร็จ)"))}` };
    const rows = [...(snap.balanceOf.get(goods.id)?.values() ?? [])].sort((a, b) => String(S.storeName(snap, a.storeId)).localeCompare(S.storeName(snap, b.storeId), "th"));
    const dup = R().duplicateGoods(snap.goods);
    const photos = snap.photosByGoods.get(goods.id) ?? [];
    const flags = stateBadges(ctx, goods, { low: rows.some(R().isBelowMinimum), neg: rows.some((row) => row.quantity < 0), dup: dup.ids.has(goods.id) });
    const actions = ctx.canWrite
      ? `${S.linkButton("รับเข้า", docNewUrl("in", goods.id), "small")}${S.linkButton("จ่ายออก", docNewUrl("out", goods.id))}${S.linkButton("โอน", docNewUrl("transfer", goods.id))}${S.linkButton("นับ", docNewUrl("count", goods.id))}${S.actButton("แก้ไข", "edit", {})}${S.linkButton("พิมพ์ป้าย", S.stockUrl({ labels: 1, lg: goods.id }))}${goods.isActive ? S.actButton("เก็บถาวร", "archive", {}) : S.actButton("นำกลับมาใช้", "restore", {})}`
      : S.linkButton("พิมพ์ป้าย", S.stockUrl({ labels: 1, lg: goods.id }));
    const tags = goods.tagIds.map((tagId) => snap.tagById.get(tagId)).filter(Boolean).map((tag) => `<span class="stk-chip"${S.colorVar(tag.color)}>${esc(tag.name)}</span>`).join(" ");
    const kv = ui.kv([
      kvRow("SKU", goods.sku ? ui.mono(goods.sku) : ""), kvRow("บาร์โค้ด", goods.barcode ? ui.mono(goods.barcode) : ""), kvRow("หน่วย", goods.unit ? esc(goods.unit) : ""),
      kvRow("รายละเอียด", goods.description ? esc(goods.description) : ""), kvRow("แท็ก", tags), kvRow("ขั้นต่ำตั้งต้น", goods.minQuantity ? esc(R().fmtQty(goods.minQuantity)) : ""),
    ]);
    const photoCards = photos.map((photo) => `<figure class="stk-photo"><button class="stk-photo-open" type="button" data-stk-act="photo" data-stk-args="${attr(JSON.stringify({ path: photo.path }))}" aria-label="ดูรูปใหญ่"><img data-stk-img="${attr(photo.thumbPath || photo.path)}" alt="${attr(goods.name)}" loading="lazy"></button>${photo.isMain ? `<figcaption>${S.badge("good", "รูปหลัก")}</figcaption>` : ""}${ctx.canWrite ? `<div class="rf-row">${photo.isMain ? "" : S.actButton("ตั้งเป็นรูปหลัก", "mainPhoto", { id: photo.id })}${S.actButton("ลบรูป", "removePhoto", { id: photo.id }, { ariaLabel: "ลบรูปนี้" })}</div>` : ""}</figure>`).join("");
    const addPhoto = ctx.canWrite ? `<div class="rf-row">${ui.filePick("stk-photo-input", "", "เพิ่มรูป", { title: "รูปจะถูกย่อให้ด้านยาวไม่เกิน 1280 พิกเซล", accept: "image/*", icon: "camera", extra: "multiple" })}<span class="small muted" data-stk-photo-status role="status"></span></div>` : "";
    const photoCard = photos.length || ctx.canWrite ? ui.card(`${photoCards ? `<div class="stk-photos">${photoCards}</div>` : ui.empty("ยังไม่มีรูป")}${addPhoto}`, { title: esc("รูปภาพ") }) : "";

    const minOf = (row) => (row.minQuantity > 0 ? esc(R().fmtQty(row.minQuantity)) : S.dash);
    const stockRows = rows.map((row) => `<tr><td>${S.storeChip(snap, row.storeId)}</td><td class="right rf-mono">${esc(R().fmtQty(row.quantity))} ${row.quantity < 0 ? S.badge("bad", "ติดลบ") : R().isBelowMinimum(row) ? S.badge("warn", "ต่ำกว่าขั้นต่ำ") : ""}</td><td class="right rf-mono">${minOf(row)}</td></tr>`);
    if (rows.length > 1) stockRows.push(`<tr class="cost-sum"><td><strong>รวม</strong></td><td class="right rf-mono"><strong>${esc(R().fmtQty(R().quantityOf(snap, goods.id)))}</strong></td><td></td></tr>`);
    const stockCard = ui.card(ui.table(["คลัง", { label: `คงเหลือ${goods.unit ? ` (${goods.unit})` : ""}`, className: "right" }, { label: "ขั้นต่ำ", className: "right" }], stockRows, { emptyText: "ยังไม่มียอดในคลังใด" }), { title: esc("ยอดคงเหลือแยกตามคลัง"), flush: true });

    // ประวัติการเคลื่อนไหว (โหลดแยก · แบ่งหน้า)
    const page = Math.max(1, Number(params.get("p")) || 1);
    const moves = D().moves(goods.id, null, { limit: MOVE_ROWS, offset: (page - 1) * MOVE_ROWS });
    let movesCard;
    if (moves.status === "error") movesCard = ui.card(ui.empty(R().errorText(moves.error)));
    else if (moves.status !== "ready" || !moves.data) movesCard = ui.card(ui.empty("กำลังโหลดประวัติ…"), { title: esc("ประวัติการเคลื่อนไหว") });
    else {
      const paging = S.pager(ctx, moves.data.total ?? 0, MOVE_ROWS);
      const lines = (moves.data.rows ?? []).map((move) => `<tr><td class="nowrap small">${esc(R().fmtDateTime(move.at))}${R().fmtDateTime(move.at).startsWith(R().fmtDay(move.docDate)) ? "" : `<div class="muted" title="วันที่ในเอกสาร">เอกสาร ${esc(R().fmtDay(move.docDate))}</div>`}</td><td>${move.documentId ? ui.link(move.docNo || "(ไม่มีเลขที่)", S.stockUrl({ v: "docs", doc: move.documentId }), "rf-mono row-link-main") : S.dash} <span class="small muted">${esc(R().typeLabel(move.type))}</span>${move.kind && move.kind !== "post" ? ` ${S.badge("", R().MOVE_LABEL[move.kind] ?? move.kind)}` : ""}</td><td>${S.storeChip(snap, move.storeId)}</td><td class="right rf-mono"><strong class="${move.quantity < 0 ? "stk-out" : "stk-in"}">${esc(R().signed(move.quantity))}</strong></td><td class="right rf-mono">${esc(R().fmtQty(move.balance))}</td><td class="small">${esc(move.by ?? "")}</td></tr>`);
      movesCard = ui.card(`${ui.table(["วันที่", "เอกสาร", "คลัง", { label: "จำนวน", className: "right" }, { label: "คงเหลือ", className: "right" }, "โดย"], lines, { emptyText: "ยังไม่มีการเคลื่อนไหว" })}${paging.html}`, { title: esc("ประวัติการเคลื่อนไหว"), flush: true });
    }
    return {
      html: `${backLink}${S.pageHead(goods.name, `<div class="rf-row">${actions}</div>`)}${flags ? `<p>${flags}</p>` : ""}${S.readOnlyNote(ctx)}<div class="stk-detail-grid">${ui.card(kv, { title: esc("ข้อมูลสินค้า") })}${photoCard}</div>${stockCard}${movesCard}`,
      bind: (node, bound) => bindDetail(node, bound, goods),
    };
  }
  function bindDetail(node, ctx, goods) {
    S.delegate(node, "click", "[data-stk-act]", async (element) => {
      const act = element.dataset.stkAct;
      const args = S.argsOf(element);
      if (act === "edit") goodsDialog(ctx, goods);
      else if (act === "archive" || act === "restore") {
        const archive = act === "archive";
        if (!(await confirmDialog({ title: archive ? `เก็บสินค้า "${goods.name}" ถาวร?` : `นำสินค้า "${goods.name}" กลับมาใช้?`, message: archive ? "สินค้าจะไม่อยู่ในรายการปกติ แต่ประวัติยังอยู่ครบ (เก็บได้เมื่อยอดทุกคลังเป็น 0)" : "", confirmLabel: archive ? "เก็บถาวร" : "นำกลับมาใช้" }))) return;
        const result = await D().saveGoods([{ id: goods.id, revision: goods.revision, isActive: !archive }]);
        if (!result.ok) { S.toast(result.message, "error"); return; }
        S.toast(archive ? "เก็บสินค้าถาวรแล้ว" : "นำสินค้ากลับมาใช้แล้ว");
        S.repaintNow();
      } else if (act === "photo") {
        const url = (await D().signPaths([args.path])).get(args.path);
        if (url) S.openDialog({ name: "stockPhoto", title: goods.name, body: `<img class="stk-photo-large" src="${attr(url)}" alt="${attr(goods.name)}">`, footer: ctx.ui.closeButton("ปิด") });
      } else if (act === "mainPhoto") {
        const result = await D().setMainPhoto(args.id);
        if (!result.ok) S.toast(result.message, "error"); else S.repaintNow();
      } else if (act === "removePhoto") {
        if (!(await confirmDialog({ title: "ลบรูปนี้?", message: "ลบรูปออกจากสินค้านี้ถาวร", confirmLabel: "ลบรูป", danger: true }))) return;
        const result = await D().removePhoto(args.id);
        if (!result.ok) S.toast(result.message, "error"); else { S.toast("ลบรูปแล้ว"); S.repaintNow(); }
      }
    });
    node.querySelector("#stk-photo-input")?.addEventListener("change", async (event) => {
      const input = event.currentTarget;
      const files = [...input.files];
      input.value = "";
      if (!files.length) return;
      const status = node.querySelector("[data-stk-photo-status]");
      if (status) status.textContent = `กำลังอัปโหลด ${files.length} รูป…`;
      const result = await D().uploadPhotos(goods.id, files, { isMain: !(ctx.snap.photosByGoods.get(goods.id)?.length) });
      if (result.failed.length) S.toast(`อัปโหลดไม่สำเร็จ ${result.failed.length} รูป: ${result.failed[0].reason}`, "error");
      else S.toast(result.added ? `เพิ่มรูป ${result.added} รูปแล้ว` : "รูปนี้มีอยู่แล้ว");
      S.repaintNow();
    });
  }

  // ---------- พิมพ์ป้าย ----------
  // รายการที่เลือกอยู่ค้างในหน่วยความจำของหน้า (ไม่เก็บลงเครื่อง) · ?lg=<id> เพิ่มสินค้านั้นเข้าไปหนึ่งครั้ง
  const labelState = { size: "50x30", items: [], seeded: "" };
  function labelsView(ctx) {
    const { snap, ui, params } = ctx;
    const L = root.MNP_STOCK_LABEL;
    const lg = params.get("lg");
    if (lg && labelState.seeded !== lg && snap.goodsById.has(lg)) { labelState.seeded = lg; if (!labelState.items.some((item) => item.goodsId === lg)) labelState.items.push({ goodsId: lg, copies: 1 }); }
    ctx.hold();
    const options = snap.goods.filter((goods) => goods.isActive).sort(byName).map((goods) => ({ value: goods.id, label: `${goods.name}${goods.sku ? ` · ${goods.sku}` : ""}${goods.barcode ? ` · ${goods.barcode}` : ""}` }));
    const sizes = Object.entries(L.SIZES).map(([id, size]) => `<label class="stk-check"><input type="radio" name="size" value="${attr(id)}"${id === labelState.size ? " checked" : ""}> <span>${esc(size.label)}</span></label>`).join("");
    const body = `<div class="stk-labels-tools no-print"><div class="field rf-field"><label for="stk-label-pick">เพิ่มสินค้า</label>${ui.select("pick", options, { value: "", placeholder: "เลือกสินค้าที่จะพิมพ์ป้าย", id: "stk-label-pick" })}</div><fieldset class="stk-fieldset"><legend>ขนาดป้าย</legend><div class="stk-checks">${sizes}</div></fieldset></div>
      <div data-stk-label-items class="no-print"></div>`;
    return { html: `${S.back(S.stockUrl(), "‹ สินค้า")}${S.pageHead("พิมพ์ป้ายสินค้า", `<div class="rf-row"><button class="btn rf-btn" type="button" data-stk-act="print">พิมพ์ป้าย</button></div>`)}${ui.card(body)}<div data-stk-label-preview></div>`, bind: bindLabels };
  }
  function bindLabels(node, ctx) {
    const { snap, ui } = ctx;
    const L = root.MNP_STOCK_LABEL;
    const base = `${root.location.origin}${root.location.pathname}`;
    const paint = () => {
      const items = labelState.items.filter((item) => snap.goodsById.has(item.goodsId));
      node.querySelector("[data-stk-label-items]").innerHTML = items.length
        ? ui.table(["สินค้า", { label: "จำนวนป้าย", className: "right" }, ""], items.map((item) => `<tr><td>${esc(snap.goodsById.get(item.goodsId).name)}</td><td class="right"><input class="input rf-input stk-copies" type="number" min="1" max="200" step="1" inputmode="numeric" value="${attr(item.copies)}" data-stk-copies="${attr(item.goodsId)}" aria-label="${attr(`จำนวนป้ายของ ${snap.goodsById.get(item.goodsId).name}`)}"></td><td class="right">${S.actButton("เอาออก", "unlabel", { id: item.goodsId })}</td></tr>`))
        : `<p class="small muted">เลือกสินค้าที่จะพิมพ์ป้ายจากรายการด้านบน</p>`;
      ui.labelTables(node.querySelector("[data-stk-label-items]"));
      const labels = items.flatMap((item) => Array.from({ length: Math.min(200, Math.max(1, item.copies)) }, () => L.labelHtml(snap.goodsById.get(item.goodsId), { size: labelState.size, base })));
      node.querySelector("[data-stk-label-preview]").innerHTML = `<div class="stk-label-sheet is-${attr(labelState.size)}">${labels.join("")}</div>`;
    };
    paint();
    node.querySelector("#stk-label-pick")?.addEventListener("change", (event) => {
      const value = event.currentTarget.value;
      if (value && !labelState.items.some((item) => item.goodsId === value)) labelState.items.push({ goodsId: value, copies: 1 });
      event.currentTarget.value = "";
      paint();
    });
    node.querySelectorAll('input[name="size"]').forEach((input) => input.addEventListener("change", () => { labelState.size = input.value; paint(); }));
    node.querySelector("[data-stk-label-items]").addEventListener("change", (event) => {
      const input = event.target.closest?.("[data-stk-copies]");
      const item = labelState.items.find((entry) => entry.goodsId === input?.dataset.stkCopies);
      if (item) { item.copies = Math.min(200, Math.max(1, Math.floor(Number(input.value)) || 1)); paint(); }
    });
    S.delegate(node, "click", "[data-stk-act]", (element) => {
      const act = element.dataset.stkAct;
      if (act === "unlabel") { labelState.items = labelState.items.filter((item) => item.goodsId !== S.argsOf(element).id); paint(); }
      else if (act === "print") {
        if (!labelState.items.length) { S.toast("เลือกสินค้าที่จะพิมพ์ป้ายก่อน", "error"); return; }
        const html = root.document.documentElement;
        const cls = ["stk-printing", `stk-print-${labelState.size}`];
        html.classList.add(...cls);
        root.addEventListener("afterprint", () => html.classList.remove(...cls), { once: true });
        root.print();
      }
    });
  }

  // ---------- มุมมอง ----------
  S.register({
    id: "goods",
    render(ctx) {
      if (ctx.params.get("import")) return root.MNP_STOCK_ADMIN?.render ? root.MNP_STOCK_ADMIN.render(ctx) : { html: `${S.pageHead("นำเข้า")}${ctx.ui.card(ctx.ui.empty("หน้านี้ยังไม่พร้อม"))}` };
      if (ctx.params.get("labels")) return labelsView(ctx);
      if (ctx.params.get("goods")) return detailView(ctx, ctx.params.get("goods"));
      return listView(ctx);
    },
  });
  root.MNP_STOCK_GOODS = Object.freeze({ goodsDialog, manageDialog, detailUrl, docNewUrl });
})(window);
