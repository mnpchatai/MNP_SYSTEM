// หน้านำเข้าของโมดูลสต็อกสินค้า #/stock?import=1 (เข้าจากปุ่ม "นำเข้า" ในหน้าสินค้า ไม่ใช่เมนูข้าง)
// 1) ไฟล์สำรอง StoDo (.bp2): อ่านในเครื่อง (modules/stock-sqlite.js) แสดงจำนวนที่พบและคำเตือนก่อนกด "นำเข้า" แล้วส่ง app_stk_import_stodo ผ่าน modules/stock-data.js · แสดงตัวเลขที่คาดไว้เทียบที่ฐานข้อมูลเก็บ + ใบปรับยอด
//    ถ้าโมดูลมีข้อมูลที่บันทึกเองอยู่ (STK_IMPORT_HAS_LOCAL) ถามยืนยันแบบอันตรายพร้อมจำนวนเอกสารและสินค้าที่จะหาย แล้วส่งซ้ำพร้อม p_replace
// 2) รูปภาพเป็นโฟลเดอร์ (manifest.json + รูป) จับคู่สินค้าผ่านไฟล์สำรองที่เลือกไว้ในหน้าเดียวกัน · แสดงความคืบหน้า ทำต่อจากที่ค้างได้ แสดงรายการที่ล้มเหลว
// 3) นำเข้าสินค้าจาก Excel (จับคู่ตามรหัสระบบ แล้ว SKU / บาร์โค้ดที่เป็นของสินค้าเดียว มิฉะนั้นเป็นสินค้าใหม่ · ยอดคงเหลือในไฟล์ไม่ถูกนำเข้า) 4) ล้างข้อมูลทดสอบ
// ปุ่มและหน้านี้ซ่อนตามสิทธิ์เป็นแค่ UX สิทธิ์จริงตัดสินที่ฐานข้อมูล · ข้อมูลในไฟล์อยู่ในหน่วยความจำของหน้านี้เท่านั้น ไม่เก็บลงเครื่อง
(function (root) {
  const S = root.MNP_STOCK_PAGES;
  const { esc } = S;
  const R = () => root.MNP_STOCK_RULES;
  const D = () => root.MNP_STOCK_DATA;
  const I = () => root.MNP_STOCK_IMPORT;
  const MAX_EXCEL_ROWS = 2000;

  // ไฟล์ที่เลือกไว้ในหน้านี้ (ล้างทุกครั้งที่เปิดหน้า)
  let loaded = { backup: null, excel: null };

  const COUNT_ROWS = Object.freeze([
    ["goods", "สินค้า"], ["stores", "คลัง"], ["tags", "แท็ก"], ["partners", "ผู้ขาย / ลูกค้า"], ["documents", "เอกสารทั้งหมด"], ["incoming", "  รับเข้า"], ["outgoing", "  จ่ายออก"],
    ["counts", "  นับสต็อก"], ["transfers", "  โอน"], ["drafts", "  ร่าง / ใบสั่ง (ไม่กระทบยอด)"], ["lines", "รายการในเอกสาร"], ["stockRows", "ยอดคงเหลือ (สินค้า × คลัง)"], ["totalQuantity", "ยอดรวมทุกคลัง"], ["negative", "ยอดติดลบ"],
  ]);

  function lastImportCard(ctx) {
    const last = ctx.snap.lastImport;
    if (!last) return ctx.ui.card(`<p class="small muted">${esc("ยังไม่เคยนำเข้าไฟล์ StoDo")}</p>`, { title: esc("การนำเข้าล่าสุด") });
    return ctx.ui.card(ctx.ui.kv([["เมื่อ", esc(R().fmtDateTime(last.at))], ["โดย", esc(last.by ?? "")], ["ไฟล์", esc(`${last.fileName ?? ""}${last.backupDate ? ` (สำรอง ${R().fmtDay(last.backupDate)})` : ""}`)], last.adjustments ? ["ใบปรับยอด", esc(`${R().fmtQty(last.adjustments.rows)} รายการ · ผลต่างสุทธิ ${R().signed(last.adjustments.net)}`)] : null]), { title: esc("การนำเข้าล่าสุด") });
  }

  // ---------- 1) ไฟล์สำรอง StoDo ----------
  function backupCard(ctx) {
    const { ui } = ctx;
    return ui.card(`<div class="rf-row">${ui.filePick("stk-backup-file", "", "เลือกไฟล์สำรอง StoDo (.bp2)", { title: "ไฟล์ .bp2 จาก StoDo ขนาดไม่เกิน 64 MB · อ่านในเครื่องนี้ก่อน ยังไม่ส่งไปที่ไหน", accept: ".bp2,.sqlite,.db", icon: "download" })}</div><div data-stk-backup-preview role="status"></div><div data-stk-backup-result></div>`, { title: esc("นำเข้าจากไฟล์สำรอง StoDo") });
  }
  function previewHtml(ctx, summary) {
    const { ui } = ctx;
    const rows = COUNT_ROWS.map(([key, label]) => `<tr><td>${esc(label)}</td><td class="right rf-mono">${esc(R().fmtQty(summary[key]))}</td></tr>`);
    const warnings = [
      summary.duplicateNames ? `ชื่อสินค้าซ้ำกัน ${R().fmtQty(summary.duplicateNames)} กลุ่ม` : "", summary.duplicateBarcodes ? `บาร์โค้ดซ้ำกัน ${R().fmtQty(summary.duplicateBarcodes)} กลุ่ม` : "",
      summary.negative ? `ยอดติดลบ ${R().fmtQty(summary.negative)} แถว (นำเข้าตามที่เป็นและทำเครื่องหมายไว้)` : "", summary.skippedTagLinks ? `ข้ามแท็กที่ชี้ไปสินค้าหรือแท็กที่ถูกลบ ${R().fmtQty(summary.skippedTagLinks)} รายการ` : "",
      summary.withoutUnit ? `สินค้าที่ไม่มีหน่วย ${R().fmtQty(summary.withoutUnit)} รายการ` : "", summary.documentsWithoutLines ? `เอกสารที่ไม่มีรายการสินค้า ${R().fmtQty(summary.documentsWithoutLines)} ใบ` : "",
    ].filter(Boolean);
    return `${ui.table(["ที่พบในไฟล์", { label: "จำนวน", className: "right" }], rows)}${warnings.length ? ui.callout("warn", `<strong>${esc("คำเตือน (ไม่ขัดการนำเข้า)")}</strong><ul class="cost-missing">${warnings.map((text) => `<li>${esc(text)}</li>`).join("")}</ul>`) : ""}<div class="rf-row"><button class="btn rf-btn" type="button" data-stk-act="importStodo">นำเข้า</button></div>`;
  }
  function resultHtml(ctx, payload, data) {
    const { ui } = ctx;
    const totals = data?.totals ?? {};
    const rows = COUNT_ROWS.map(([key, label]) => {
      const expected = payload.expected[key];
      const stored = totals[key];
      const same = Number(expected) === Number(stored);
      return `<tr><td>${esc(label)}</td><td class="right rf-mono">${esc(R().fmtQty(expected))}</td><td class="right rf-mono">${esc(R().fmtQty(stored))}</td><td>${same ? S.badge("good", "ตรงกัน") : S.badge("bad", "ไม่ตรง")}</td></tr>`;
    });
    const adjustments = data?.adjustments ?? {};
    return `${ui.callout("good", `<strong>${esc("นำเข้าเรียบร้อย")}</strong> ${esc(`ใบปรับยอด ${R().fmtQty(adjustments.documents ?? 0)} ใบ · ${R().fmtQty(adjustments.rows ?? 0)} รายการ · ผลต่างสุทธิ ${R().signed(adjustments.net ?? 0)} หน่วย (ทำให้ยอดตรงกับ StoDo)`)}`)}${ui.table(["รายการ", { label: "ที่คาดไว้", className: "right" }, { label: "ที่เก็บจริง", className: "right" }, ""], rows)}`;
  }
  async function readBackup(node, ctx, file) {
    const preview = node.querySelector("[data-stk-backup-preview]");
    const result = node.querySelector("[data-stk-backup-result]");
    result.innerHTML = "";
    loaded.backup = null;
    preview.innerHTML = `<p class="small muted">${esc("กำลังอ่านไฟล์…")}</p>`;
    try {
      const db = root.MNP_STOCK_SQLITE.openDatabase(await file.arrayBuffer());
      const mapped = I().mapStodo(db, { fileName: file.name });
      loaded.backup = { payload: mapped.payload, summary: mapped.summary, cloudIds: new Map(db.rows("tovars").map((row) => [Number(row._id), row.cloud_id])) };
      preview.innerHTML = previewHtml(ctx, mapped.summary);
    } catch (error) {
      preview.innerHTML = ctx.ui.callout("bad", esc(error?.message || "อ่านไฟล์ไม่สำเร็จ"));
    }
    refreshPhotoCard(node);
  }
  async function runImport(node, ctx) {
    const backup = loaded.backup;
    if (!backup) return;
    const button = node.querySelector('[data-stk-act="importStodo"]');
    if (button) button.disabled = true;
    let result = await D().importStodo(backup.payload, false);
    if (!result.ok && result.code === "STK_IMPORT_HAS_LOCAL") {
      const { details } = R().parseError(result.error);
      const confirmed = await confirmDialog({
        title: "นำเข้าใหม่จะลบข้อมูลที่บันทึกไว้ในโมดูลนี้",
        message: `เอกสาร ${R().fmtQty(details.documents ?? 0)} ใบ สินค้า ${R().fmtQty(details.goods ?? 0)} รายการ และคลัง แท็ก หรือผู้ขาย/ลูกค้า ${R().fmtQty(details.others ?? 0)} รายการที่บันทึกไว้เองในโมดูลนี้จะหายไปและกู้คืนไม่ได้ (รูปของสินค้าที่ยังอยู่ในไฟล์จะคงไว้) ต้องการนำเข้าทับหรือไม่`,
        confirmLabel: "นำเข้าและลบข้อมูลเดิม", cancelLabel: "ไม่นำเข้า", danger: true,
      });
      if (!confirmed) { if (button) button.disabled = false; return; }
      result = await D().importStodo(backup.payload, true);
    }
    if (button) button.disabled = false;
    const box = node.querySelector("[data-stk-backup-result]");
    if (!result.ok) { box.innerHTML = ctx.ui.callout("bad", esc(result.message)); S.toast(result.message, "error"); return; }
    box.innerHTML = resultHtml(ctx, backup.payload, result.data);
    S.toast("นำเข้าไฟล์ StoDo แล้ว");
  }

  // ---------- 2) โฟลเดอร์รูปภาพ ----------
  function photoCard(ctx) {
    const { ui } = ctx;
    return ui.card(`<p class="small muted">${esc("เลือกโฟลเดอร์ที่มี manifest.json และไฟล์รูป ต้องเลือกไฟล์สำรอง StoDo ด้านบนก่อน เพื่อจับคู่รูปกับสินค้า (นำเข้าซ้ำได้ รูปที่มีแล้วจะข้าม)")}</p><div class="rf-row"><label class="btn secondary file-pick" for="stk-photo-folder">${root.MNP_UI_ICONS?.icon?.("camera") ?? ""} ${esc("เลือกโฟลเดอร์รูป")}</label><input class="file-pick-input" id="stk-photo-folder" type="file" webkitdirectory multiple><button class="btn rf-btn" type="button" data-stk-act="startPhotos" disabled>เริ่มนำเข้ารูป</button><button class="btn rf-btn secondary" type="button" data-stk-act="stopPhotos" hidden>หยุด</button></div><p class="small" data-stk-photo-progress role="status"></p><div data-stk-photo-failed></div>`, { title: esc("นำเข้ารูปภาพ (โฟลเดอร์)") });
  }
  const photoState = { files: null, stop: false };
  function refreshPhotoCard(node) {
    const start = node.querySelector('[data-stk-act="startPhotos"]');
    if (start) start.disabled = !(loaded.backup && photoState.files?.length);
  }
  // ผลของการนำเข้ารูป: สาเหตุที่ทำให้หยุดกลางทาง (ถ้ามี) · จำนวนต่อเหตุผล (เหตุผลเดียวกันหลายร้อยแถวไม่บังเหตุผลอื่น) · รายการไฟล์ 200 แถวแรก
  function photoFailedHtml(ctx, sum) {
    const aborted = sum.aborted ? ctx.ui.callout("bad", esc(sum.aborted)) : "";
    if (!sum.failed.length) return aborted;
    const byReason = new Map();
    for (const item of sum.failed) byReason.set(item.reason, (byReason.get(item.reason) ?? 0) + 1);
    const reasons = byReason.size > 1 ? `<p class="small">${esc([...byReason].sort((a, b) => b[1] - a[1]).map(([reason, count]) => `${reason} ${R().fmtQty(count)}`).join(" · "))}</p>` : "";
    const table = ctx.ui.table(["ไฟล์", "เหตุผล"], sum.failed.slice(0, 200).map((item) => `<tr><td class="rf-mono">${esc(item.file)}</td><td class="small">${esc(item.reason)}</td></tr>`));
    return `${aborted}${reasons}${table}${sum.failed.length > 200 ? `<p class="small muted">${esc(`แสดง 200 จาก ${R().fmtQty(sum.failed.length)} รายการ`)}</p>` : ""}`;
  }
  async function runPhotos(node, ctx) {
    const progress = node.querySelector("[data-stk-photo-progress]");
    const failedBox = node.querySelector("[data-stk-photo-failed]");
    const start = node.querySelector('[data-stk-act="startPhotos"]');
    const stop = node.querySelector('[data-stk-act="stopPhotos"]');
    photoState.stop = false;
    start.disabled = true;
    stop.hidden = false;
    failedBox.innerHTML = "";
    try {
      const sum = await D().importPhotoFolder(photoState.files, {
        cloudIdOf: (tovarNo) => loaded.backup.cloudIds.get(Number(tovarNo)),
        shouldStop: () => photoState.stop,
        onProgress: (now) => { progress.textContent = `กำลังนำเข้า ${R().fmtQty(now.done)} / ${R().fmtQty(now.total)} · เพิ่ม ${R().fmtQty(now.added)} · ข้าม ${R().fmtQty(now.skipped)} · ไม่สำเร็จ ${R().fmtQty(now.failed.length)}`; },
      });
      progress.textContent = `${sum.aborted || photoState.stop ? "หยุดแล้ว" : "เสร็จแล้ว"}: ประมวลผล ${R().fmtQty(sum.done)} จาก ${R().fmtQty(sum.total)} · เพิ่ม ${R().fmtQty(sum.added)} · ข้ามที่มีอยู่แล้ว ${R().fmtQty(sum.skipped)} · ไม่สำเร็จ ${R().fmtQty(sum.failed.length)}`;
      failedBox.innerHTML = photoFailedHtml(ctx, sum);
    } catch (error) {
      progress.textContent = String(error?.message ?? error);
    } finally {
      stop.hidden = true;
      refreshPhotoCard(node);
    }
  }

  // ---------- 3) Excel ----------
  function excelCard(ctx) {
    const { ui } = ctx;
    return ui.card(`<p class="small muted">${esc("คอลัมน์ที่รู้จัก: รหัสระบบ ชื่อสินค้า SKU บาร์โค้ด รายละเอียด หน่วย ขั้นต่ำ แท็ก · ยอดคงเหลือในไฟล์ไม่ถูกนำเข้า (ยอดต้องบันทึกเป็นเอกสารรับเข้าหรือนับสต็อก)")}</p><div class="rf-row">${ui.filePick("stk-excel-file", "", "เลือกไฟล์ Excel (.xlsx)", { accept: ".xlsx,.xlsm", icon: "document" })}</div><div data-stk-excel-preview role="status"></div>`, { title: esc("นำเข้าสินค้าจาก Excel") });
  }
  // ชื่อช่องที่ Excel จะแก้ ใช้คำเดียวกับหัวคอลัมน์ที่หน้านี้บอกว่ารู้จัก
  const CHANGE_LABEL = Object.freeze({ name: "ชื่อสินค้า", description: "รายละเอียด", tagIds: "แท็ก" });
  const STATUS_LABEL = Object.freeze({ new: ["good", "ใหม่"], changed: ["info", "เปลี่ยนแปลง"], unchanged: ["", "ไม่เปลี่ยน"], problem: ["bad", "มีปัญหา"] });
  function excelPreviewHtml(ctx, mapped) {
    const { ui } = ctx;
    if (mapped.error) return ui.callout("bad", esc(mapped.error));
    const { counts } = mapped;
    const tableRows = mapped.items.filter((item) => item.status !== "unchanged").slice(0, 100).map((item) => `<tr><td class="rf-mono">${esc(item.line)}</td><td>${esc(item.name)}</td><td>${S.badge(...STATUS_LABEL[item.status])}</td><td class="small">${esc([item.reason, item.changes.length ? `แก้: ${item.changes.map((key) => CHANGE_LABEL[key] ?? R().FIELD_LABEL[key] ?? key).join(", ")}` : "", ...item.warnings].filter(Boolean).join(" · "))}</td></tr>`);
    const quantity = mapped.quantityColumns.length ? ui.callout("info", esc(`คอลัมน์ ${mapped.quantityColumns.join(", ")} ไม่ถูกนำเข้า`)) : "";
    const tooMany = mapped.rows.length > MAX_EXCEL_ROWS ? ui.callout("bad", esc(`นำเข้าได้ครั้งละไม่เกิน ${MAX_EXCEL_ROWS} แถวที่มีการเปลี่ยนแปลง แบ่งไฟล์แล้วนำเข้าทีละส่วน`)) : "";
    return `<div class="rf-grid rf-g4">${[["ใหม่", counts.new, "good"], ["เปลี่ยนแปลง", counts.changed, "info"], ["ไม่เปลี่ยน", counts.unchanged, ""], ["มีปัญหา (ไม่นำเข้า)", counts.problem, counts.problem ? "warn" : ""]].map(([label, value, tone]) => ui.stat({ label, value: R().fmtQty(value), tone })).join("")}</div>${quantity}${tooMany}${ui.table(["แถว", "สินค้า", "สถานะ", "รายละเอียด"], tableRows, { emptyText: "ไม่มีแถวที่ต้องนำเข้า" })}${mapped.rows.length && !tooMany ? `<div class="rf-row"><button class="btn rf-btn" type="button" data-stk-act="importExcel">${esc(`นำเข้า ${R().fmtQty(mapped.rows.length)} รายการ`)}</button></div>` : ""}`;
  }
  async function readExcel(node, ctx, file) {
    const box = node.querySelector("[data-stk-excel-preview]");
    loaded.excel = null;
    box.innerHTML = `<p class="small muted">${esc("กำลังอ่านไฟล์…")}</p>`;
    try {
      const book = await root.MNP_BOM_XLSX.openWorkbook(await file.arrayBuffer());
      const sheetName = book.sheets.find((sheet) => !sheet.hidden)?.name ?? book.sheets[0]?.name;
      if (!sheetName) throw new Error("ไม่พบชีตในไฟล์");
      const mapped = I().mapGoodsSheet(await book.rows(sheetName), ctx.snap.goods, ctx.snap.tags.filter((tag) => tag.isActive), { makeId: () => D().newId() });
      loaded.excel = mapped;
      box.innerHTML = excelPreviewHtml(ctx, mapped);
    } catch (error) {
      box.innerHTML = ctx.ui.callout("bad", esc(error?.message || "อ่านไฟล์ Excel ไม่สำเร็จ"));
    }
  }
  async function runExcel(node, ctx) {
    const mapped = loaded.excel;
    if (!mapped?.rows.length) return;
    const button = node.querySelector('[data-stk-act="importExcel"]');
    button.disabled = true;
    const result = await D().saveGoods(mapped.rows);
    if (!result.ok) { button.disabled = false; S.toast(result.message, "error"); return; }
    loaded.excel = null;
    node.querySelector("[data-stk-excel-preview]").innerHTML = ctx.ui.callout("good", esc(`นำเข้าสินค้า ${R().fmtQty(result.data?.saved ?? mapped.rows.length)} รายการแล้ว`));
    S.toast("นำเข้าสินค้าจาก Excel แล้ว");
  }

  // ---------- 4) ล้างข้อมูลทดสอบ ----------
  function purgeCard(ctx) {
    return ctx.ui.card(`<p class="small muted">${esc("ลบเอกสาร สินค้า คลัง แท็ก ผู้ขาย/ลูกค้า และรูปภาพทั้งหมดของโมดูลนี้ในโหมดทดสอบ (ข้อมูลของระบบจริงไม่ถูกแตะ)")}</p><div class="rf-row"><button class="btn rf-btn danger" type="button" data-stk-act="purge">ล้างข้อมูลทดสอบ</button></div>`, { title: esc("ล้างข้อมูลทดสอบ") });
  }

  function render(ctx) {
    const { ui } = ctx;
    loaded = { backup: null, excel: null };
    photoState.files = null;
    ctx.hold();
    const back = S.back(S.stockUrl(), "‹ สินค้า");
    if (!ctx.canWrite) return { html: `${back}${S.pageHead("นำเข้า")}${ui.card(ui.empty("บัญชีนี้ไม่มีสิทธิ์นำเข้าข้อมูล"))}` };
    const admin = ctx.canImport;
    return {
      html: `${back}${S.pageHead("นำเข้า")}${lastImportCard(ctx)}${admin ? backupCard(ctx) : ""}${admin ? photoCard(ctx) : ""}${excelCard(ctx)}${admin ? purgeCard(ctx) : ui.card(`<p class="small muted">${esc("บัญชีนี้นำเข้าไฟล์ StoDo นำเข้ารูปทั้งโฟลเดอร์ และล้างข้อมูลทดสอบไม่ได้")}</p>`)}`,
      bind(node, bound) {
        node.querySelector("#stk-backup-file")?.addEventListener("change", (event) => { const file = event.currentTarget.files?.[0]; if (file) readBackup(node, bound, file); });
        node.querySelector("#stk-excel-file")?.addEventListener("change", (event) => { const file = event.currentTarget.files?.[0]; if (file) readExcel(node, bound, file); });
        node.querySelector("#stk-photo-folder")?.addEventListener("change", (event) => { photoState.files = [...event.currentTarget.files]; refreshPhotoCard(node); node.querySelector("[data-stk-photo-progress]").textContent = `เลือกไฟล์ ${R().fmtQty(photoState.files.length)} ไฟล์`; });
        S.delegate(node, "click", "[data-stk-act]", async (element) => {
          const act = element.dataset.stkAct;
          if (act === "importStodo") await runImport(node, bound);
          else if (act === "importExcel") await runExcel(node, bound);
          else if (act === "startPhotos") await runPhotos(node, bound);
          else if (act === "stopPhotos") photoState.stop = true;
          else if (act === "purge") {
            if (!(await confirmDialog({ title: "ล้างข้อมูลทดสอบของสต็อกสินค้า?", message: "เอกสาร สินค้า และรูปภาพทั้งหมดของโมดูลนี้จะถูกลบและกู้คืนไม่ได้ (นำเข้าไฟล์ StoDo ใหม่ได้ภายหลัง)", confirmLabel: "ล้างข้อมูลทดสอบ", danger: true }))) return;
            element.disabled = true;
            const result = await D().purge();
            element.disabled = false;
            if (!result.ok) S.toast(result.message, "error");
            else S.toast(`ล้างข้อมูลทดสอบแล้ว (${R().fmtQty(result.data?.deleted ?? 0)} รายการ)`);
          }
        });
      },
    };
  }

  root.MNP_STOCK_ADMIN = Object.freeze({ render, previewHtml, resultHtml, excelPreviewHtml, photoFailedHtml });
})(window);
