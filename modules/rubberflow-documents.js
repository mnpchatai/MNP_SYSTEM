// RubberFlow MES (แผนก RB โหมดทดสอบ) — dialog เอกสาร: สแกนรหัส (รวมกล้อง · ตัวอ่านภาพอยู่ที่ modules/rubberflow-scanner.js) · ป้ายติดตามงาน (Traveler Tag) ·
// ใบรับรองผลวิเคราะห์ (CoA) · รายการแจ้งเตือน ยกมาจาก components/Documents.jsx และส่วนแจ้งเตือนของ App.jsx ของต้นแบบ
// ป้ายมี QR (ลิงก์ …#/rubberflow?scan=<รหัส> ให้กล้องมือถือเปิดผลการสแกน · vendor/qrcode-generator) คู่กับบาร์โค้ด Code 39 (เครื่องสแกนแบบยิง · modules/rubberflow-ui.js) พิมพ์ด้วย window.print() (CSS @media print ซ่อนทุกอย่างนอก .rf-printable)
// ลงทะเบียนใน window.MNP_RUBBERFLOW_DIALOGS กติกา event อยู่ที่ modules/module-rubberflow.js — โหลดหลัง modules/rubberflow-ui.js
(function (root) {
  const dialogs = (root.MNP_RUBBERFLOW_DIALOGS ??= {});
  const esc = (value) => root.escapeHtml(value);
  // หน่วยของ WO/ล็อต/กล่อง: ป้ายไทยของ BOM สำหรับรหัสหน่วยของ BOM (rules.unitText) · ไม่มีกฎ = รหัสเดิม
  const unitText = (code) => root.MNP_RUBBERFLOW_RULES?.unitText?.(code) ?? String(code ?? "");

  // ป้ายและ CoA ไม่พิมพ์ชื่อ / ที่อยู่บริษัท: Pilot ยังไม่มีชื่อบริษัทสำหรับเอกสารพิมพ์ (เดิมเป็นชื่อสมมติของต้นแบบ ถูกเอาออกใน batch 1)
  const KIND_LABEL = Object.freeze({ order: "ใบสั่งผลิต", lot: "ล็อตงานระหว่างผลิต", box: "กล่องสินค้าสำเร็จรูป", material: "ล็อตวัตถุดิบ", requisition: "ใบเบิกวัตถุดิบ", transfer: "ใบส่งมอบ WIP", mold: "แม่พิมพ์/หัวดาย" });
  // หน้าของ RubberFlow ที่เปิดดูรหัสแต่ละชนิด (lot = หน้าสถานีของล็อต) · ล็อต กล่อง ล็อตวัตถุดิบ ไปโมดูลแผนกที่เป็นเจ้าของถ้าผู้ใช้เปิดได้ (deptTarget · โรงงานขั้น 6)
  const KIND_PAGE = Object.freeze({ order: "orders", box: "finishing", material: "warehouse", requisition: "requisition", transfer: "wip", mold: "molds" });
  const KIND_PARAM = Object.freeze({ order: "q", lot: "q", box: "q", material: "q", requisition: "sel", transfer: "q", mold: null });
  const codeOf = (hit) => hit.item.id || hit.item.lotNo;

  // ลิงก์ไปหน้าของโมดูลแผนกที่เป็นเจ้าของเรื่อง เฉพาะเมื่อผู้ใช้เปิดโมดูลนั้นได้เต็มตัว (ไม่มีลิงก์ที่พาไปหน้า "ไม่พบ") · แผนก RB เข้า ST ได้แค่ดูเคมีในฐานะผู้เข้าชม จึงไปคลังเคมี RB ของตัวเองแทน
  // คืน null = เปิดไม่ได้ ผู้เรียกใช้หน้าของ RubberFlow แทน (ถ้าเมนูของบัญชีนี้มี) หรือไม่ใส่ลิงก์
  function deptTarget(target) {
    const factory = root.MNP_FACTORY;
    const employee = typeof state !== "undefined" ? state.employee : null;
    if (!target?.dept || !factory || !employee) return null;
    return factory.canOpenDeptModule?.(employee, target.dept, `FACTORY_${target.dept}`) ? factory.routeUrl(target.dept.toLowerCase(), target.query ?? {}) : null;
  }
  // ลิงก์ของหน้า RubberFlow ที่ใช้แทน: ต้องเป็นหน้าที่เมนูของบัญชีนี้มี
  const rfPageHref = (ctx, page, params) => (page && ctx.canSee(page) ? ctx.url(page, params ?? {}) : null);
  // ลิงก์ของการแจ้งเตือน: โมดูลแผนกที่เป็นเจ้าของเรื่องก่อน (alert.target) ไม่ได้ก็หน้าของ RubberFlow (alert.module)
  const alertHref = (ctx, alert) => deptTarget(alert.target) ?? rfPageHref(ctx, alert.module, alert.params);
  // ลิงก์ของรหัสที่สแกน: ล็อต → สืบย้อนกลับที่ QA · กล่อง → ล็อตของ WH · ล็อตวัตถุดิบ → เคมีในคลัง ST · ไม่ได้ก็หน้าของ RubberFlow
  function deptScanHref(hit) {
    const code = codeOf(hit);
    if (hit.kind === "lot") return deptTarget({ dept: "QA", query: { tab: "trace", q: code } });
    if (hit.kind === "box") return deptTarget({ dept: "WH", query: { lot: hit.item.lotId } });
    if (hit.kind === "material") return deptTarget({ dept: "ST", query: { tab: "stock", kind: "chem", q: code } });
    return null;
  }
  function scanHref(ctx, hit) {
    const code = codeOf(hit);
    const page = KIND_PAGE[hit.kind];
    const param = KIND_PARAM[hit.kind];
    const dept = deptScanHref(hit);
    if (dept) return dept;
    if (hit.kind === "lot") return rfPageHref(ctx, hit.item.stage, { q: code });
    if (hit.kind === "box") return rfPageHref(ctx, page, { q: hit.item.lotId });
    return rfPageHref(ctx, page, param ? { [param]: code } : {});
  }
  // QR บนป้ายของผู้ที่เปิดหน้า RubberFlow ไม่ได้ (WH QA ST SR): หน้าเดียวกันในโมดูลแผนกของตัวเอง (เฉพาะที่บัญชีนั้นเปิดได้) · module-rubberflow.js ใช้ตอนเปิดลิงก์ ?scan=
  // คืน { found: พบรหัสหรือไม่, href: ลิงก์ หรือ null = บัญชีนี้ไม่มีหน้าที่เปิดรายการนี้ได้ }
  root.MNP_RUBBERFLOW_SCAN_OUTSIDE = (data, code) => {
    const hit = root.MNP_RUBBERFLOW_DERIVE?.lookupCode?.(data, code) ?? null;
    return { found: Boolean(hit), href: hit ? deptScanHref(hit) : null };
  };
  // ลิงก์เต็มของ QR บนป้าย: เปิดด้วยกล้องมือถือปกติแล้วมาที่ผลการสแกนของรหัสนี้ (ต้นทางเดียวกับหน้าที่พิมพ์ป้าย)
  const scanLink = (ctx, code) => `${root.location.origin}${root.location.pathname}${ctx.url("dashboard", { scan: code })}`;
  // QR ของลิงก์ด้วย vendor/qrcode-generator (MIT ตัวเดียวกับป้ายล็อตของ SR · modules/module-sr.js) ระดับแก้ข้อผิดพลาด M · ไลบรารีไม่โหลด = ไม่มี QR (ป้ายยังมี Code 39)
  function qrSvg(text) {
    try {
      if (typeof root.qrcode !== "function") return "";
      const qr = root.qrcode(0, "M");
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, title: "QR สแกนด้วยกล้องมือถือเพื่อเปิดรายการนี้" });
    } catch { return ""; }
  }
  const printButton = (ui, text = "พิมพ์") => `<button class="btn rf-btn" type="button" data-rf-print>${esc(text)}</button>`;
  const bindPrint = (dialog) => dialog.querySelector("[data-rf-print]")?.addEventListener("click", () => window.print());

  // ---------- สแกน ----------
  function scanSummary(ctx, hit) {
    const { data, now, ui, rules } = ctx;
    const { STAGE_LABEL, lotState, fmtDate, fmtDateTime, fmtNum } = rules;
    const it = hit.item;
    if (hit.kind === "material") {
      const material = data.materials.find((row) => row.code === it.materialCode);
      return ui.kv([["วัตถุดิบ", esc(material?.name ?? "-")], ["คงเหลือ", esc(`${fmtNum(it.qtyKg, 2)} kg`)], ["หมดอายุ", esc(fmtDate(it.expiry))], ["สถานะ", ui.status(lotState(it, now))], ["ที่เก็บ", esc(it.location)]]);
    }
    if (hit.kind === "lot") return ui.kv([["ขั้นตอน", esc(STAGE_LABEL[it.stage])], ["ใบสั่งผลิต", ui.mono(it.orderId)], ...(rules.inProgress(it) ? [["ทำแล้ว", esc(rules.stepsDoneText(it))]] : [["งานดี", esc(`${fmtNum(it.goodQty, 2)} ${unitText(it.uom)}`)], ["QC", ui.status(it.qc)]]), ["บันทึกเมื่อ", esc(`${fmtDateTime(it.createdAt)} · ${it.operator ?? "-"}`)]]);
    if (hit.kind === "box") return ui.kv([["สินค้า", esc(rules.orderLabel(it))], ["จำนวน", esc(`${fmtNum(it.qty)} ${unitText(it.uom)}`)], ["เกรด", esc(it.grade)], ["สถานะ", ui.status(it.status)], ["ล็อตต้นทาง", ui.mono(it.lotId)]]);
    if (hit.kind === "order") return ui.kv([["ลูกค้า", esc(it.customer)], ["สินค้า", esc(rules.orderLabel(it))], ["ความคืบหน้า", esc(`${fmtNum(it.producedQty)} / ${fmtNum(it.targetQty)} ${unitText(it.uom)}`)], ["สถานะ", ui.status(it.status)]]);
    if (hit.kind === "transfer") return ui.kv([["เส้นทาง", esc(`${STAGE_LABEL[it.from]} → ${STAGE_LABEL[it.to]}`)], ["ล็อต", ui.mono(it.lotId)], ["จำนวน", esc(`${it.qtySent} ${unitText(it.uom)}`)], ["สถานะ", ui.status(it.status)]]);
    // ผสมไปบางชุด = "ผสมแล้ว m/n ชุด"
    if (hit.kind === "requisition") return ui.kv([["ใบสั่งผลิต", ui.mono(it.orderId)], ["จำนวน", esc(`${it.batches} ชุดผสม · ${fmtNum(it.totalKg, 2)} kg`)], ["สถานะ", it.status === "issued" && rules.mixedBatchCount(it, data.lots) > 0 ? ui.badge("info", rules.mixedText(it, data.lots)) : ui.status(it.status)]]);
    return ui.kv([["ชื่อ", esc(it.name)], ["รอบตั้งแต่ล้าง", esc(`${fmtNum(it.usageSinceClean)} / ${fmtNum(it.cleanEvery)}`)]]);
  }

  function scanResult(ctx, query) {
    const { data, ui, derive } = ctx;
    const hit = query ? derive.lookupCode(data, query) : null;
    if (query && !hit) return ui.callout("bad", esc(`ไม่พบรหัส “${query}” ในระบบ ตรวจสอบป้ายบาร์โค้ดอีกครั้ง`));
    if (!hit) return "";
    // ไม่มีหน้าที่บัญชีนี้เปิดได้ = ไม่มีปุ่ม (ไม่มีลิงก์ที่พาไปหน้า "ไม่พบ")
    const href = scanHref(ctx, hit);
    const open = href ? `<a class="btn rf-btn" href="${esc(href)}" data-rf-close>เปิดดูรายละเอียด</a>` : "";
    const print = ["lot", "box", "material", "order", "requisition", "transfer"].includes(hit.kind) ? ui.openButton("พิมพ์ป้าย", "tag", { kind: hit.kind, id: codeOf(hit) }, { className: "secondary" }) : "";
    return `<div class="card rf-card rf-scan-hit"><div class="rf-row rf-between"><div><div class="small muted">${esc(KIND_LABEL[hit.kind])}</div><h3 class="rf-mono">${esc(codeOf(hit))}</h3></div><div class="rf-row">${print}${open}</div></div>${scanSummary(ctx, hit)}</div>`;
  }

  dialogs.scan = (ctx, { code = "" } = {}) => {
    const { data, ui } = ctx;
    const samples = [data.fgBoxes[0]?.id, data.lots.find((lot) => lot.stage === "mixing")?.id, data.materialLots[0]?.lotNo, data.orders[0]?.id].filter(Boolean);
    // ปุ่มเปิดกล้องมีทุกเบราว์เซอร์ (กล้องเปิดเมื่อกดเท่านั้น ไม่ถามสิทธิ์กล้องทุกครั้งที่ค้นหา · เจ้าของเลือก 2026-12-09) ไม่มีกล้องหรือไม่ได้รับอนุญาต = คำเตือนหลังกด
    const body = `<form novalidate class="rf-row rf-scan-form" data-rf-scan-form><div class="rf-grow">${ui.input("code", { value: code, placeholder: "ใช้เครื่องสแกนยิงรหัส หรือพิมพ์แล้วกด Enter" })}</div><button class="btn rf-btn" type="submit">ค้นหา</button><button class="btn rf-btn secondary" type="button" data-rf-camera title="สแกน QR หรือบาร์โค้ดบนป้ายด้วยกล้องของเครื่องนี้">เปิดกล้อง</button></form>
      <div data-rf-camera-box hidden></div>
      <div class="rf-row small muted rf-samples">ตัวอย่างรหัส: ${samples.map((sample) => `<button class="rf-badge" type="button" data-rf-sample="${esc(sample)}">${esc(sample)}</button>`).join("")}</div>
      <div data-rf-scan-result>${scanResult(ctx, code)}</div>`;
    const html = ui.dialog("scan", "สแกนบาร์โค้ด / QR", body, { wide: true });
    const bind = (dialog, context) => {
      const form = dialog.querySelector("[data-rf-scan-form]");
      const input = form.querySelector('[name="code"]');
      const result = dialog.querySelector("[data-rf-scan-result]");
      const cameraBox = dialog.querySelector("[data-rf-camera-box]");
      let stop = null;
      let starting = false;
      const show = (value) => {
        // ลิงก์จาก QR ของป้าย (กล้องในแอปหรือเครื่องสแกนอ่าน QR) = รหัสใน scan=
        const code = context.derive.scanCodeOf(value).slice(0, 60);
        input.value = code;
        result.innerHTML = scanResult(context, code);
        root.MNP_RUBBERFLOW_BIND?.(result, context);
        result.querySelectorAll("[data-rf-close]").forEach((link) => link.addEventListener("click", () => dialog.close()));
      };
      form.addEventListener("submit", (event) => { event.preventDefault(); show(input.value); });
      dialog.querySelectorAll("[data-rf-sample]").forEach((button) => button.addEventListener("click", () => show(button.dataset.rfSample)));
      dialog.querySelector("[data-rf-camera]")?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        if (starting) return; // กดซ้ำระหว่างรอสิทธิ์กล้อง
        if (stop) { stop(); stop = null; cameraBox.hidden = true; button.textContent = "เปิดกล้อง"; return; }
        cameraBox.hidden = false;
        cameraBox.innerHTML = `<video class="rf-camera" muted playsinline></video>`;
        const video = cameraBox.querySelector("video");
        let stream = null;
        let halted = false;
        starting = true;
        try {
          const media = root.navigator?.mediaDevices;
          if (typeof media?.getUserMedia !== "function") throw new Error("no camera");
          // ขอกล้องก่อน (ยังอยู่ในจังหวะที่ผู้ใช้กด) แล้วเตรียมตัวอ่านคู่กัน: BarcodeDetector ของเบราว์เซอร์ หรือ jsQR + Code 39 (rubberflow-scanner.js)
          // ขอภาพละเอียด (มือถือหลายรุ่นให้ 640×480 ถ้าไม่ขอ · แท่งแคบของ Code 39 ต้องกว้างพอ) · ideal = กล้องที่ทำไม่ได้ก็ยังเปิดได้
          const asking = media.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } } });
          asking.catch(() => {}); // ปฏิเสธสิทธิ์ระหว่างเตรียมตัวอ่าน: จัดการที่ await ด้านล่าง
          let detector;
          try {
            detector = await root.MNP_RUBBERFLOW_SCANNER.createDetector();
          } catch (error) {
            asking.then((granted) => granted.getTracks().forEach((track) => track.stop()), () => {}); // ไม่มีตัวอ่าน = ปิดกล้องที่ได้มา
            throw error;
          }
          stream = await asking;
          // กำหนด stop ก่อนเริ่มวนอ่านภาพ: ถ้า dialog ถูกปิด/ถอดระหว่างรอสิทธิ์กล้อง สตรีมที่เพิ่งมาถึงต้องถูกปิดทันที
          stop = () => { halted = true; stream?.getTracks().forEach((track) => track.stop()); };
          if (!dialog.isConnected || !dialog.open) { stop(); stop = null; return; }
          dialog.addEventListener("close", () => stop?.(), { once: true });
          video.srcObject = stream;
          await video.play();
          const tick = async () => {
            if (halted) return;
            if (!dialog.isConnected) { stop?.(); return; } // dialog ถูกถอดโดยไม่เกิด close (เช่น hash เปลี่ยน) → ปิดกล้อง
            try {
              const value = await detector.detect(video);
              if (halted) return;
              if (value) { show(value); stop?.(); stop = null; cameraBox.hidden = true; button.textContent = "เปิดกล้อง"; return; }
            } catch { /* เฟรมยังไม่พร้อม */ }
            // ตัวอ่านของเบราว์เซอร์ทุกเฟรม · jsQR + Code 39 อ่านด้วย CPU จึงเว้นระยะ ไม่ให้มือถือร้อน
            if (detector.native) root.requestAnimationFrame(tick);
            else root.setTimeout(tick, 150);
          };
          tick();
          button.textContent = "ปิดกล้อง";
        } catch {
          stream?.getTracks().forEach((track) => track.stop());
          stop = null; // เช่น video.play() ไม่สำเร็จหลังได้สตรีม: กดครั้งถัดไปต้องเปิดกล้องใหม่ ไม่ใช่ปิด
          button.textContent = "เปิดกล้อง";
          cameraBox.innerHTML = ui.callout("warn", "เปิดกล้องไม่ได้ (ไม่ได้รับอนุญาตหรือไม่มีกล้อง)");
        } finally {
          starting = false;
        }
      });
      result.querySelectorAll("[data-rf-close]").forEach((link) => link.addEventListener("click", () => dialog.close()));
    };
    return { html, bind };
  };

  // ---------- ป้ายติดตามงาน ----------
  dialogs.tag = (ctx, { kind, id }) => {
    const { data, ui, rules, derive } = ctx;
    const { STAGE_LABEL, fmtDate, fmtDateTime, fmtNum } = rules;
    const hit = derive.lookupCode(data, id);
    if (!hit || !KIND_LABEL[kind]) return null;
    const it = hit.item;
    const order = data.orders.find((row) => row.id === (it.orderId || it.id));
    const rows = [];
    if (kind === "lot") rows.push(["ขั้นตอน", STAGE_LABEL[it.stage]], ...(rules.inProgress(it) ? [["ทำแล้ว", rules.stepsDoneText(it)]] : [["จำนวนงานดี", `${fmtNum(it.goodQty, 2)} ${unitText(it.uom)}`], ["QC", String(it.qc).toUpperCase()]]), ["ล็อตต้นทาง", derive.parentLotIds(data, it).join(", ") || (it.sources?.[0]?.id ?? "-")]);
    if (kind === "lot" && rules.isBatchLot(it)) rows.splice(1, 0, ["ชุดผสมที่", String(it.params.batchNo)]);
    if (kind === "box") rows.push(["สินค้า", rules.orderLabel(it)], ["จำนวน", `${fmtNum(it.qty)} ${unitText(it.uom)}`], ["เกรด", it.grade], ["ล็อตตกแต่ง", it.lotId]);
    if (kind === "material") { const material = data.materials.find((row) => row.code === it.materialCode); rows.push(["วัตถุดิบ", material?.name ?? "-"], ["รับเข้า", `${fmtNum(it.initialKg, 2)} kg`], ["หมดอายุ", fmtDate(it.expiry)], ["ผู้ขาย", it.supplier]); }
    if (kind === "requisition") rows.push(["จำนวน", `${it.batches} ชุดผสม · ${fmtNum(it.totalKg, 2)} kg`], ["รายการ", `${it.lines.length} ล็อตวัตถุดิบ`]);
    if (kind === "requisition" && it.extra) rows.push(["เหตุผลที่เบิกเกิน", it.extra.reason]);
    if (kind === "transfer") rows.push(["เส้นทาง", `${STAGE_LABEL[it.from]} → ${STAGE_LABEL[it.to]}`], ["ล็อต", it.lotId], ["จำนวนส่ง", `${it.qtySent} ${unitText(it.uom)}`]);
    if (kind === "order") rows.push(["ลูกค้า", it.customer], ["จำนวน", `${fmtNum(it.targetQty)} ${unitText(it.uom)}`], ["กำหนดส่ง", fmtDate(it.dueDate)]);
    const code = codeOf(hit);
    const body = `<div class="rf-tag rf-printable"><div class="rf-stack rf-tight">
        <div class="rf-tag-code rf-mono">${esc(code)}</div>
        <div><strong>${esc(KIND_LABEL[kind])}</strong>${order && kind !== "order" ? ` · ${esc(order.id)}` : ""}</div>
        ${order ? `<div class="small">${esc(`${rules.orderLabel(order)} · ${order.customer}`)}</div>` : ""}
        <table class="rf-tag-table small"><tbody>${rows.map(([key, value]) => `<tr><td>${esc(key)}</td><td><strong>${esc(value ?? "-")}</strong></td></tr>`).join("")}</tbody></table>
        <div class="small">พิมพ์เมื่อ ${esc(fmtDateTime(Date.now()))}</div></div>
        <div class="rf-tag-qr">${qrSvg(scanLink(ctx, code))}</div>
        <div class="rf-tag-barcode">${ui.barcode(code)}</div></div>`;
    const html = ui.dialog("tag", "ป้ายติดตามงาน (Traveler Tag)", body, { footer: `${ui.closeButton("ปิด")}${printButton(ui)}` });
    return { html, bind: bindPrint };
  };

  // ---------- ใบรับรองผลวิเคราะห์ ----------
  dialogs.coa = (ctx, { lotId }) => {
    const { data, ui, rules, derive } = ctx;
    const { SPECS, specText, fmtDate } = rules;
    const lot = data.lots.find((row) => row.id === lotId);
    if (!lot) return null;
    const order = data.orders.find((row) => row.id === lot.orderId);
    const recipe = order ? rules.recipeOf(data.recipes, order.recipeId, order.recipeRevision) : undefined;
    // รวบรวมผลแล็บจากล็อตนี้และทุกล็อตต้นทาง
    const chain = [];
    const walk = (current) => { chain.push(current); derive.parentLotIds(data, current).forEach((parentId) => { const parent = data.lots.find((row) => row.id === parentId); if (parent) walk(parent); }); };
    walk(lot);
    const records = data.qcRecords.filter((record) => chain.some((item) => item.id === record.lotId));
    const latest = {};
    records.forEach((record) => record.tests.forEach((test) => { if (!latest[test.key] || latest[test.key].at < record.at) latest[test.key] = { ...test, at: record.at, lotId: record.lotId }; }));
    const curing = chain.find((item) => item.stage === "curing");
    const allPass = Object.values(latest).every((test) => test.pass) && lot.qc === "pass";
    const boxes = data.fgBoxes.filter((box) => box.lotId === lot.id);
    const body = `<div class="rf-doc rf-printable rf-stack">
        <div class="rf-row rf-between"><div><h2>CERTIFICATE OF ANALYSIS</h2></div>${ui.barcode(lot.id, { height: 36 })}</div>
        ${ui.kv([["ลูกค้า", esc(`${order?.customer ?? "-"} (PO ${order?.customerPo || "-"})`)], ["สินค้า", esc(order?.productCode || "-")], ["สูตร", esc(`${recipe?.id ?? "-"} Rev.${recipe?.revision ?? "-"}`)], ["ล็อต", `${ui.mono(lot.id)} ${esc(`(ผลิต ${fmtDate(lot.createdAt)})`)}`],
          ["จำนวน", esc(`${rules.fmtNum(lot.goodQty)} ${unitText(lot.uom)} · ${boxes.length} กล่อง · เกรด ${lot.grade || "A"}`)], curing ? ["สภาวะอบ", esc(`${rules.cureText(curing.params)} (${curing.id})`)] : null])}
        ${ui.table(["รายการทดสอบ", "วิธีทดสอบ", "สเปก", "ผลทดสอบ", "ผล"], Object.entries(SPECS.lab).map(([key, spec]) => `<tr><td>${esc(spec.label)}</td><td>${esc(spec.method)}</td><td>${esc(specText(spec))}</td><td>${esc(latest[key] ? `${latest[key].value} ${spec.unit}` : "ไม่ได้ทดสอบ")}</td><td>${esc(latest[key] ? (latest[key].pass ? "PASS" : "FAIL") : "-")}</td></tr>`), { className: "rf-doc-table" })}
        <div><strong>${esc(`สรุปผล: ${allPass ? "ผ่านเกณฑ์ (ACCEPTED)" : "ยังไม่สามารถรับรองได้"}`)}</strong></div>
        ${allPass ? "" : ui.badge("bad", "มีรายการไม่ผ่านหรือล็อตยังถูกกักกัน")}
        <div class="rf-row rf-between small rf-doc-sign"><div>ผู้ตรวจสอบ: ${esc(records[0]?.inspector || "-")}<br>วันที่ออก: ${esc(fmtDate(Date.now()))}</div><div>________________________<br>ผู้อนุมัติ (QA)</div></div></div>`;
    const html = ui.dialog("coa", `ใบรับรองผลวิเคราะห์ (CoA) · ${lot.id}`, body, { footer: `${ui.closeButton("ปิด")}${printButton(ui, "พิมพ์ / บันทึก PDF")}`, wide: true });
    return { html, bind: bindPrint };
  };

  // ---------- การแจ้งเตือน ----------
  dialogs.alerts = (ctx) => {
    const { data, now, ui, derive } = ctx;
    const alerts = derive.buildAlerts(data, now, ctx.can);
    const body = alerts.length ? `<div class="rf-stack">${alerts.map((alert) => ui.callout(alert.tone, `<div class="rf-row rf-between rf-grow"><div><strong>${esc(alert.title)}</strong><br>${esc(alert.text)}</div>${alertHref(ctx, alert) ? `<a class="btn rf-btn secondary small" href="${esc(alertHref(ctx, alert))}" data-rf-close>ไปที่หน้า</a>` : ""}</div>`)).join("")}</div>` : ui.empty("ไม่มีการแจ้งเตือน");
    const html = ui.dialog("alerts", "การแจ้งเตือน", body);
    return { html };
  };
})(typeof window !== "undefined" ? window : globalThis);
