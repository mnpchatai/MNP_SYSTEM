// หน้า "รายงาน" ของโมดูลสต็อกสินค้า #/stock?v=reports — ยอดคงเหลือ · ความเคลื่อนไหว (ช่วงวันที่ + คลัง) · เอกสาร · ต้องสั่งซื้อ (ต่ำกว่าขั้นต่ำ) · ทุกรายงานส่งออก .xlsx (modules/stock-xlsx.js)
// ฟังก์ชันสร้างแถวรายงาน (balanceSheet / movesSheet / docsSheet / reorderSheet) เป็นฟังก์ชันล้วน ทดสอบที่ scripts/tests/stock-reports.test.mjs · ตัวเลขเป็นตัวเลข ข้อความเป็นข้อความ
// ลงทะเบียนกับ modules/stock-pages.js · อ่านอย่างเดียว (ทุกคนที่เห็นโมดูลดูได้) สิทธิ์จริงตัดสินที่ฐานข้อมูล
(function (root) {
  const S = root.MNP_STOCK_PAGES;
  const { esc } = S;
  const R = () => root.MNP_STOCK_RULES;
  const D = () => root.MNP_STOCK_DATA;
  const PAGE_ROWS = 100;
  const REPORTS = Object.freeze([
    { id: "balance", label: "ยอดคงเหลือ" }, { id: "moves", label: "ความเคลื่อนไหว" }, { id: "docs", label: "เอกสาร" }, { id: "reorder", label: "ต้องสั่งซื้อ" },
  ]);
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), "th");
  const nameOf = (snap, id) => snap.goodsById.get(id)?.name ?? "(สินค้าที่ถูกลบ)";

  // ---------- แถวของรายงาน (หัวตาราง + ข้อมูล) ----------
  // ยอดคงเหลือ: เลือกคลัง = ยอดและขั้นต่ำของคลังนั้น · ทุกคลัง = หนึ่งคอลัมน์ต่อคลังที่ใช้งาน + รวม
  function balanceRows(snap, storeId = "") {
    const stores = snap.stores.filter((row) => row.isActive);
    const goods = snap.goods.filter((row) => row.isActive && R().quantityOf(snap, row.id, storeId || null) !== 0).sort(byName);
    if (storeId) {
      return { head: ["ชื่อสินค้า", "SKU", "บาร์โค้ด", "หน่วย", "คงเหลือ", "ขั้นต่ำ"], rows: goods.map((row) => [row.name, row.sku ?? "", row.barcode ?? "", row.unit ?? "", R().quantityIn(snap, row.id, storeId), R().balanceRow(snap, row.id, storeId)?.minQuantity ?? 0]) };
    }
    return { head: ["ชื่อสินค้า", "SKU", "บาร์โค้ด", "หน่วย", ...stores.map((store) => store.name), "รวม"], rows: goods.map((row) => [row.name, row.sku ?? "", row.barcode ?? "", row.unit ?? "", ...stores.map((store) => R().quantityIn(snap, row.id, store.id)), R().quantityOf(snap, row.id)]) };
  }
  function reorderRows(snap, storeId = "") {
    const rows = R().belowMinimumRows(snap, storeId || null).map((row) => ({ row, goods: snap.goodsById.get(row.goodsId) })).filter((entry) => entry.goods)
      .sort((a, b) => byName(a.goods, b.goods) || String(S.storeName(snap, a.row.storeId)).localeCompare(S.storeName(snap, b.row.storeId), "th"));
    return { head: ["ชื่อสินค้า", "SKU", "คลัง", "หน่วย", "คงเหลือ", "ขั้นต่ำ", "ควรสั่งเพิ่ม"], rows: rows.map(({ row, goods }) => [goods.name, goods.sku ?? "", S.storeName(snap, row.storeId), goods.unit ?? "", row.quantity, row.minQuantity, R().reorderSuggestion(row)]) };
  }
  function movesRows(snap, report) {
    const rows = (report?.rows ?? []).slice().sort((a, b) => String(nameOf(snap, a.goodsId)).localeCompare(nameOf(snap, b.goodsId), "th"));
    return { head: ["ชื่อสินค้า", "SKU", "หน่วย", "ยอดยกมา", "รับเข้า", "จ่ายออก", "โอนเข้า", "โอนออก", "ปรับยอด", "คงเหลือ"], rows: rows.map((row) => { const goods = snap.goodsById.get(row.goodsId); return [nameOf(snap, row.goodsId), goods?.sku ?? "", goods?.unit ?? "", row.opening, row.incoming, row.outgoing, row.transferIn, row.transferOut, row.adjusted, row.closing].map((value) => (typeof value === "number" || typeof value === "string" ? value : Number(value) || 0)); }) };
  }
  function docsRows(snap, docs) {
    return { head: ["วันที่", "ชนิด", "เลขที่", "คลัง", "คลังปลายทาง", "ผู้ขาย / ลูกค้า", "สถานะ", "การชำระ", "จำนวนรายการ", "จำนวนรวม", "หมายเหตุ"], rows: (docs ?? []).map((doc) => [doc.docDate, R().typeLabel(doc.type), doc.docNo ?? "", S.storeName(snap, doc.storeId), S.storeName(snap, doc.destStoreId), S.partnerName(snap, doc.partnerId), R().statusLabel(doc.status), doc.type === "in" || doc.type === "out" ? (doc.isPaid ? "ชำระแล้ว" : "ยังไม่ชำระ") : "", Number(doc.lineCount) || 0, Number(doc.totalQuantity) || 0, doc.note ?? ""]) };
  }
  // แถวข้อมูลของ sheet: หัวตารางเป็นแถวแรก
  const sheetOf = (name, table) => ({ name, rows: [table.head, ...table.rows], widths: table.head.map((title, index) => (index === 0 ? 36 : Math.max(10, String(title).length + 4))) });

  function download(name, bytes) {
    const blob = new Blob([bytes], { type: root.MNP_STOCK_XLSX.MIME });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const exportButton = (label = "ส่งออก Excel") => S.actButton(label, "export", {}, { title: "ดาวน์โหลดเป็นไฟล์ .xlsx" });

  // ---------- หน้า ----------
  const monthStart = (day) => `${day.slice(0, 8)}01`;
  function view(ctx) {
    const { snap, ui, params } = ctx;
    const report = REPORTS.some((entry) => entry.id === params.get("r")) ? params.get("r") : "balance";
    const store = snap.storeById.has(params.get("st")) ? params.get("st") : "";
    const today = R().bangkokDay(ctx.now);
    const from = R().ymd(params.get("from")) || monthStart(today);
    const to = R().ymd(params.get("to")) || today;
    const tabs = ui.tabs(REPORTS, report, (id) => S.stockUrl({ v: "reports", r: id === "balance" ? null : id }));
    const storeSelect = `<div class="field rf-field sr-filter"><label class="sr-only" for="stk-r-store">คลัง</label>${ui.select("st", snap.stores.filter((row) => row.isActive || row.id === store).map((row) => ({ value: row.id, label: row.name })), { value: store, placeholder: "ทุกคลัง", id: "stk-r-store", extra: 'data-stk-filter title="เลือกคลัง"' })}</div>`;
    const dates = ui.field("ตั้งแต่", ui.input("from", { type: "date", value: from, id: "stk-r-from", extra: 'data-stk-filter title="วันที่เริ่ม"' }), { id: "stk-r-from", className: "sr-filter" }) + ui.field("ถึง", ui.input("to", { type: "date", value: to, id: "stk-r-to", extra: 'data-stk-filter title="วันที่สิ้นสุด"' }), { id: "stk-r-to", className: "sr-filter" });
    const bound = { report, store, from, to };
    let table = null;
    let status = "";
    let toolbar = "";
    if (report === "balance") { table = balanceRows(snap, store); toolbar = storeSelect; }
    else if (report === "reorder") { table = reorderRows(snap, store); toolbar = storeSelect; }
    else if (report === "moves") {
      toolbar = `${dates}${storeSelect}`;
      if (from > to) status = ui.empty("วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด");
      else {
        const entry = D().movementReport(from, to, store || null);
        if (entry.status === "error") status = ui.empty(R().errorText(entry.error));
        else if (entry.status !== "ready" || !entry.data) status = ui.empty("กำลังโหลดรายงาน…");
        else table = movesRows(snap, entry.data);
      }
    } else {
      toolbar = `${dates}${storeSelect}`;
      const filter = { from, to, ...(store ? { storeId: store } : {}) };
      bound.filter = filter;
      if (from > to) status = ui.empty("วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด");
      else {
        const page = Math.max(1, Number(params.get("p")) || 1);
        const entry = D().documents(filter, { limit: PAGE_ROWS, offset: (page - 1) * PAGE_ROWS });
        if (entry.status === "error") status = ui.empty(R().errorText(entry.error));
        else if (entry.status !== "ready" || !entry.data) status = ui.empty("กำลังโหลดรายงาน…");
        else { table = docsRows(snap, entry.data.rows); bound.total = entry.data.total ?? table.rows.length; }
      }
    }
    let body = status ? ui.card(status) : "";
    if (table) {
      const paging = S.pager(ctx, bound.total ?? table.rows.length, PAGE_ROWS);
      const shown = report === "docs" ? table.rows : table.rows.slice(paging.offset, paging.offset + PAGE_ROWS);
      const right = (index) => (report === "docs" ? index >= 8 && index <= 9 : report === "reorder" ? index >= 4 : report === "moves" ? index >= 3 : index >= 4);
      const head = table.head.map((title, index) => ({ label: title, className: right(index) ? "right" : "" }));
      const cells = shown.map((row) => `<tr>${row.map((value, index) => `<td${right(index) ? ' class="right rf-mono"' : ""}>${typeof value === "number" ? esc(R().fmtQty(value)) : value === "" ? S.dash : esc(report === "docs" && index === 0 ? R().fmtDay(value) : value)}</td>`).join("")}</tr>`);
      body = ui.card(`${ui.table(head, cells, { emptyText: "ไม่มีข้อมูลในรายงานนี้" })}${paging.html}`, { flush: true });
    }
    return { html: `${S.pageHead("รายงาน", table && (table.rows.length || report === "docs") ? `<div class="rf-row">${exportButton()}</div>` : "")}${tabs}<div class="rf-row sr-toolbar">${toolbar}</div>${body}`, bind: (node, bindCtx) => bindReport(node, bindCtx, bound) };
  }

  function bindReport(node, ctx, bound) {
    node.querySelectorAll("[data-stk-filter]").forEach((control) => control.addEventListener("change", () => { location.hash = ctx.pageUrl({ [control.name]: control.value || null }); }));
    S.delegate(node, "click", '[data-stk-act="export"]', async (element) => {
      const { snap } = ctx;
      const label = REPORTS.find((entry) => entry.id === bound.report).label;
      element.disabled = true;
      try {
        let table;
        if (bound.report === "balance") table = balanceRows(snap, bound.store);
        else if (bound.report === "reorder") table = reorderRows(snap, bound.store);
        else if (bound.report === "moves") table = movesRows(snap, D().cached(`report:${bound.from}:${bound.to}:${bound.store ?? ""}`)?.data);
        else table = docsRows(snap, (await D().allDocuments(bound.filter)).rows);
        const day = R().bangkokDay();
        download(`stock-${bound.report}-${day}.xlsx`, root.MNP_STOCK_XLSX.buildXlsx([sheetOf(label, table)]));
        S.toast(`ส่งออก${label}แล้ว`);
      } catch (error) {
        S.toast(D().errorText(error), "error");
      } finally {
        element.disabled = false;
      }
    });
  }

  S.register({ id: "reports", render: view });
  root.MNP_STOCK_REPORTS = Object.freeze({ REPORTS, balanceRows, reorderRows, movesRows, docsRows, sheetOf });
})(window);
