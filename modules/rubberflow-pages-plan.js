// RubberFlow MES (แผนก RB โหมดทดสอบ) — หน้า ภาพรวม RB · ใบสั่งผลิต · สูตรยาง · คลังเคมี RB · แม่พิมพ์ · บันทึกการใช้งาน
// ยกมาจาก pages/Dashboard.jsx, Orders.jsx, Recipes.jsx, Warehouse.jsx, Molds.jsx, Audit.jsx ของต้นแบบ (React → HTML สตริง + bind)
// ทุกหน้าคืน { html, bind?(root, ctx) } และ dialog คืน { html, bind? } ลงทะเบียนใน window.MNP_RUBBERFLOW_PAGES / _DIALOGS
// กติกา event (data-rf-form / data-rf-action / data-rf-open) อยู่ที่ modules/module-rubberflow.js — โหลดหลัง modules/rubberflow-ui.js
(function (root) {
  const pages = (root.MNP_RUBBERFLOW_PAGES ??= {});
  const dialogs = (root.MNP_RUBBERFLOW_DIALOGS ??= {});
  const esc = (value) => root.escapeHtml(value);
  // หน่วยของ WO/ล็อต/กล่อง: ป้ายไทยของ BOM สำหรับรหัสหน่วยของ BOM (rules.unitText) · ไม่มีกฎ = รหัสเดิม
  const unitText = (code) => root.MNP_RUBBERFLOW_RULES?.unitText?.(code) ?? String(code ?? "");

  const yieldOf = (lots) => {
    const good = lots.reduce((sum, lot) => sum + lot.goodQty, 0);
    const scrap = lots.reduce((sum, lot) => sum + lot.scrapQty, 0);
    return good + scrap ? (good / (good + scrap)) * 100 : 100;
  };
  // ยังไม่มีล็อตที่ผลิต = ยังไม่มีอัตราให้บอก แสดง "—" (ไม่ใช่ 100%)
  const hasOutput = (lots) => lots.some((lot) => lot.goodQty + lot.scrapQty > 0);
  const yieldText = (lots, digits = 2) => (hasOutput(lots) ? `${yieldOf(lots).toFixed(digits)}%` : "—");
  // ชิ้นงานของ BOM ที่ใช้หาชื่อของซื้อในใบสั่งซื้อ (บรรทัดของซื้อเก็บแต่รหัส): ctx.bomItems (สั่งโหลด BOM ให้ถ้ายังไม่โหลด) · ไม่มี = รายการว่าง แสดงแต่รหัส
  const bomItemsOf = (ctx) => {
    if (typeof ctx.bomItems === "function") return ctx.bomItems() ?? [];
    try { return root.MNP_BOM?.store?.isRemote?.() && root.MNP_BOM.store.status() === "ready" ? root.MNP_BOM.store.data().items : []; } catch { return []; }
  };
  // ชื่อของบรรทัดใบสั่งซื้อ: ของซื้อ (source bom) จาก item master ของ BOM ถ้าไม่มีลองทะเบียนวัตถุดิบ · เคมีจากทะเบียนวัตถุดิบ ไม่พบ = "" (ผู้เรียกแสดงรหัสอย่างเดียว)
  const poLineName = (ctx, line, bomItems = bomItemsOf(ctx)) => (line.source === "bom" ? bomItems.find((item) => item.code === line.materialCode)?.name : null) || ctx.data.materials.find((row) => row.code === line.materialCode)?.name || "";
  const includes = (haystack, q) => !q || String(haystack).toLowerCase().includes(q.toLowerCase());
  const searchForm = (ctx, placeholder, { tab = null } = {}) => `<form novalidate class="rf-search" data-rf-search${tab ? ` data-rf-keep="tab"` : ""} role="search"><label class="sr-only" for="rf-q">ค้นหา</label>${ctx.ui.input("q", { id: "rf-q", type: "search", value: ctx.q, placeholder })}<button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;

  // ---------- ภาพรวม RB ----------
  pages.dashboard = (ctx) => {
    const { data, now, ui, rules, derive, actions } = ctx;
    const { STAGES, STAGE_LABEL, DAY, fmtDate, fmtNum } = rules;
    const byStage = Object.fromEntries(STAGES.map((stage) => [stage, data.lots.filter((lot) => lot.stage === stage)]));
    const stageYield = Object.fromEntries(STAGES.map((stage) => [stage, yieldOf(byStage[stage])]));
    const overall = STAGES.reduce((product, stage) => product * (stageYield[stage] / 100), 1) * 100;
    const starts = [...Array(10)].map((_, i) => new Date(now - (9 - i) * DAY).setHours(0, 0, 0, 0));
    // ผลผลิตสำเร็จรูปแยกตามหน่วยของ WO (ทุกหน่วย ไม่ใช่เฉพาะเมตร) · หลายหน่วย = แท็บเลือกหน่วยของกราฟ (?out=) ค่าตั้งต้น = หน่วยที่ผลิตมากสุด
    const output = rules.dailyOutputByUnit(data.lots, starts, DAY);
    const outUnit = output.units.includes(ctx.params.get("out")) ? ctx.params.get("out") : output.units[0] ?? null;
    const days = starts.map((start, i) => {
      const dayLots = data.lots.filter((lot) => lot.createdAt >= start && lot.createdAt < start + DAY);
      return {
        day: fmtDate(start).split(" ").slice(0, 2).join(" "),
        output: outUnit ? Math.round(output.byUnit[outUnit][i]) : 0,
        yield: dayLots.length ? +yieldOf(dayLots).toFixed(1) : null,
      };
    });
    const outLabel = outUnit ? unitText(outUnit) : "";
    const outTabs = output.units.length > 1 ? ui.tabs(output.units.map((unit) => ({ id: unit, label: unitText(unit) })), outUnit, (id) => ctx.pageUrl({ out: id === output.units[0] ? null : id })) : "";
    const mixingScrapKg = byStage.mixing.reduce((sum, lot) => sum + lot.scrapQty, 0);
    const wipAt = (stage) => data.transfers.filter((transfer) => transfer.to === stage && (transfer.status === "in_transit" || transfer.remaining > 0));
    const active = data.orders.filter((order) => ["released", "in_progress", "on_hold"].includes(order.status));
    const alerts = derive.buildAlerts(data, now);
    // ล็อตที่ผ่านแล้วและยังมียอดรอส่งไปสถานีถัดไป (ข้อเท็จจริงของ RB เอง · สินค้าสำเร็จรูปในคลังเป็นของ WH ดูที่ #/wh)
    const waitingHandover = data.lots.filter((lot) => actions.transferableQty(lot, now) > 0).length;

    // หนึ่งแถวต่อสถานี: ชื่อคอลัมน์อยู่ครั้งเดียวที่หัวตาราง (ไม่พิมพ์ซ้ำทุกการ์ด) · งานรอ = ใบส่งมอบที่รอเข้าสถานี (ห้องผสม = ชุดผสมที่กำลังบ่ม)
    const flowRows = STAGES.map((stage, i) => {
      const lots = byStage[stage];
      const held = lots.filter((lot) => lot.qc === "hold").length;
      const name = `${i + 1}. ${esc(STAGE_LABEL[stage])}`;
      return `<tr><td>${ctx.canSee(stage) ? `<a href="${esc(ctx.url(stage))}">${name}</a>` : name}</td><td class="right">${esc(String(lots.length))}</td><td class="right">${esc(yieldText(lots))}</td>
        <td>${esc(stage !== "mixing" ? `${wipAt(stage).length} ใบส่งมอบ` : `บ่มอยู่ ${lots.filter((lot) => lot.readyAt > now).length} ชุดผสม`)}</td><td>${held ? ui.badge("warn", `กักรอตัดสิน ${held}`) : ""}</td></tr>`;
    });
    const flow = ui.card(ui.table(["สถานี", { label: "ล็อต", className: "right" }, { label: "อัตราได้ของดี", className: "right" }, "งานรอ", ""], flowRows), { flush: true });

    const orderRows = active.map((order) => `<tr>
        <td>${ui.link(order.id, ctx.url("orders", { q: order.id }), "rf-mono")}${order.priority === "urgent" ? ` ${ui.urgent()}` : ""}</td>
        <td>${esc(order.customer)}<div class="small muted rf-mono">${esc(rules.orderLabel(order))}</div></td>
        <td class="rf-progress-cell">${ui.progress(order.producedQty, order.targetQty)}<div class="small muted">${esc(`${fmtNum(order.producedQty)} / ${fmtNum(order.targetQty)} ${unitText(order.uom)}`)}</div></td>
        <td class="nowrap">${esc(fmtDate(order.dueDate))}</td><td>${ui.status(order.status)}</td></tr>`);
    const alertList = alerts.length ? alerts.slice(0, 8).map((alert) => ui.callout(alert.tone, `<strong>${esc(alert.title)}</strong><br>${esc(alert.text)}`)).join("") : ui.empty("ไม่มีการแจ้งเตือน");

    // ยังไม่มีล็อตที่บันทึกผลผลิตเลย: กราฟสองใบบอกว่าว่าง ไม่วาดแกนที่ไม่มีความหมาย (ของเสีย 0% ของล็อตจริงยังวาดเป็นกราฟ)
    const hasProduction = data.lots.some((lot) => lot.goodQty + lot.scrapQty > 0);
    const noProduction = ui.empty("ยังไม่มีผลผลิตที่บันทึก");
    // ยังไม่มีข้อมูลเลย: ขั้นแรกคือสูตรยางที่อนุมัติ (ใบสั่งผลิตเปิดที่โมดูล BOM โดยฝ่ายวางแผน · โรงงานขั้น 6) · ปุ่มเดียวนี้หายไปเมื่อมีใบสั่งแล้วหรือมีสูตรที่อนุมัติแล้ว
    const start = data.orders.length || rules.approvedRecipes(data.recipes).length ? "" : ctx.canSee("recipes") ? ui.link("สร้างสูตรยาง", ctx.url("recipes"), "btn rf-btn") : "";
    const html = `${ui.pageHead("ภาพรวม RB", `ข้อมูล ณ ${rules.fmtDateTime(now)}`, start)}
      ${ctx.bomJobsSlot?.() ?? ""}
      ${ui.stats([
        { label: "อัตราได้ของดีรวม 4 ขั้นตอน", value: hasProduction ? `${overall.toFixed(1)}%` : "—", sub: "เป้าหมาย ≥ 95.0%", tone: overall >= 95 ? "good" : "warn" },
        { label: "ใบสั่งผลิตที่เปิดอยู่", value: String(active.length), sub: `ด่วน ${active.filter((order) => order.priority === "urgent").length} รายการ` },
        { label: "ของเสียห้องผสม (สะสม)", value: `${fmtNum(mixingScrapKg, 1)} kg`, },
        { label: "ล็อตรอส่งมอบ WIP", value: String(waitingHandover) },
      ])}
      ${flow}
      <div class="rf-grid rf-g2">
        ${ui.card(!hasProduction ? noProduction : `${outTabs}${ui.dualChart({ labels: days.map((day) => day.day), area: days.map((day) => day.output), line: days.map((day) => day.yield), leftName: outLabel ? `ผลผลิต (${outLabel})` : "ผลผลิต", rightName: "อัตราได้ของดี %", rightDomain: [90, 100], unitLeft: outLabel, unitRight: "%" })}`, { title: "ผลผลิตสำเร็จรูปและอัตราได้ของดีรายวัน" })}
        ${ui.card(!hasProduction ? noProduction : ui.dualChart({ labels: STAGES.map((stage) => STAGE_LABEL[stage]), bars: STAGES.map((stage) => +(100 - stageYield[stage]).toFixed(2)), leftName: "ของเสีย (%)", unitLeft: "%" }), { title: "สัดส่วนของเสียแยกตามขั้นตอน (%)" })}
      </div>
      <div class="rf-grid rf-g2-wide">
        ${ui.card(ui.table(["เลขที่", "ลูกค้า / สินค้า", "ความคืบหน้า", "กำหนดส่ง", "สถานะ"], orderRows, { emptyText: "ไม่มีใบสั่งผลิตที่กำลังดำเนินการ" }), { title: "ใบสั่งผลิตที่กำลังดำเนินการ", actions: ctx.canSee("orders") ? ui.link("ดูทั้งหมด", ctx.url("orders"), "btn rf-btn secondary small") : "", flush: true })}
        ${ui.card(`<div class="rf-stack rf-alert-list">${alertList}</div>`, { title: "การแจ้งเตือน" })}
      </div>`;
    return { html };
  };

  // ---------- ใบสั่งผลิต ----------
  const ORDER_FILTERS = [
    { id: "all", label: "ทั้งหมด" }, { id: "planned", label: "วางแผน" }, { id: "released", label: "ปล่อยผลิต" },
    { id: "in_progress", label: "กำลังผลิต" }, { id: "on_hold", label: "พักงาน" }, { id: "completed", label: "เสร็จสิ้น" },
  ];
  // ใบสั่งผลิตที่ยังเป็นวางแผน: ฝ่ายวางแผนเป็นผู้ปล่อยผลิต (ที่โมดูล BOM · โรงงานขั้น 6) แผนก RB เริ่มงานได้หลังปล่อยแล้ว
  const PLANNED_HINT = "ฝ่ายวางแผนปล่อยผลิตที่โมดูล BOM แล้วแผนก RB จึงเริ่มงานได้";
  pages.orders = (ctx) => {
    const { data, now, ui, rules, params } = ctx;
    const { fmtDate, fmtNum } = rules;
    const filter = ORDER_FILTERS.some((row) => row.id === params.get("tab")) ? params.get("tab") : "all";
    const mayWork = ctx.can("workOrder");
    const rows = [...data.orders]
      .sort((a, b) => b.createdAt - a.createdAt)
      .filter((order) => filter === "all" || order.status === filter)
      .filter((order) => includes(`${order.id} ${order.customer} ${order.customerPo} ${order.recipeId} ${order.productCode}`, ctx.q));
    const tabs = ui.tabs(ORDER_FILTERS.map((row) => ({ ...row, label: `${row.label} (${row.id === "all" ? data.orders.length : data.orders.filter((order) => order.status === row.id).length})` })), filter, (id) => ctx.pageUrl({ tab: id === "all" ? null : id }));
    const setStatus = (order, status, text, label, { className = "secondary small", confirmText = "" } = {}) => ui.button(label, { action: "setOrderStatus", args: { id: order.id, status }, className, confirmText, ariaLabel: `${label} ${order.id}` });
    const body = rows.map((order) => {
      const late = order.dueDate < now && order.status !== "completed";
      const buttons = [
        ui.openButton("ป้าย", "tag", { kind: "order", id: order.id }, { className: "secondary small", ariaLabel: `พิมพ์ป้าย ${order.id}` }),
        mayWork && order.status === "planned" ? setStatus(order, "cancelled", "", "ยกเลิก", { className: "danger small", confirmText: `ยกเลิก ${order.id}?` }) : "",
        mayWork && ["released", "in_progress"].includes(order.status) ? setStatus(order, "on_hold", "", "พัก") : "",
        mayWork && order.status === "on_hold" ? setStatus(order, "in_progress", "", "ผลิตต่อ") : "",
        // ปิดงาน: dialog ถามปริมาณผลิตจริง (ใบที่มาจากงาน BOM ต้องมี เพราะส่งยอดนี้กลับไปที่งาน) · ใบที่ไม่มียอดผลิตและไม่ได้มาจากงาน BOM ยังปิดไม่ได้เหมือนเดิม
        mayWork && order.status === "in_progress" && (order.producedQty > 0 || order.sourceJobId) ? ui.openButton("ปิดงาน", "closeOrder", { id: order.id }, { className: "secondary small", ariaLabel: `ปิดงาน ${order.id}` }) : "",
      ].filter(Boolean).join(" ");
      return `<tr>
        <td>${ui.mono(order.id)}${order.priority === "urgent" ? ` ${ui.urgent()}` : ""}<div class="small muted">${esc(order.customerPo || "-")}${order.sourceJobId ? ` · ${esc(order.sourceJobId)}` : ""}</div></td>
        <td>${esc(order.customer)}</td>
        <td class="rf-mono">${esc(rules.orderLabel(order))}${order.recipeRevision ? `<div class="small muted">${esc(`Rev.${order.recipeRevision}`)}</div>` : ""}</td>
        <td class="nowrap">${esc(`${fmtNum(order.targetQty)} ${unitText(order.uom)}`)}<div class="small muted">${order.targetKg ? `${esc(`≈ ${fmtNum(order.targetKg, 1)} kg`)} · ` : ""}สี ${esc(order.color)}</div></td>
        <td class="rf-progress-cell">${ui.progress(order.producedQty, order.targetQty, late ? "bad" : "")}<div class="small muted">${esc(`${fmtNum(order.producedQty)} (${Math.round((order.producedQty / order.targetQty) * 100)}%)`)}</div></td>
        <td class="nowrap small">${esc(fmtDate(order.startDate))}<br><span${late ? ' class="rf-late"' : ""}>${esc(fmtDate(order.dueDate))}</span></td>
        <td>${order.status === "planned" ? `<span title="${esc(PLANNED_HINT)}">${ui.badge("warn", "รอฝ่ายวางแผนปล่อย")}</span>` : ui.status(order.status)}</td>
        <td class="right"><div class="rf-row rf-end">${buttons}</div></td></tr>`;
    });
    // ยังไม่มีใบสั่งผลิตเลย (ไม่ใช่ค้นหา/กรองแล้วไม่เจอ): บอกว่ายังไม่มีและใครเป็นคนเปิด (ฝ่ายวางแผนเปิดและปล่อยผลิตที่โมดูล BOM · โรงงานขั้น 6) · "ไม่พบ" ใช้เมื่อค้นหา/กรองแล้วไม่มีผลเท่านั้น
    const noOrdersYet = !data.orders.length;
    const ordersEmpty = noOrdersYet ? { emptyText: "ยังไม่มีใบสั่งผลิต", emptyHtml: `<div class="empty-state"><p>${esc("ยังไม่มีใบสั่งผลิต")}</p><small>${esc("ฝ่ายวางแผนเปิดใบสั่งผลิตและปล่อยผลิตที่โมดูล BOM")}</small></div>` } : { emptyText: "ไม่พบใบสั่งผลิต" };
    const html = `${ui.pageHead("ใบสั่งผลิต", "ติดตามความคืบหน้า พักงาน ผลิตต่อ และปิดงานของแต่ละใบสั่งผลิต")}
      ${ui.card(`<div class="rf-listbar">${tabs}${searchForm(ctx, "ค้นหาเลขที่ ลูกค้า สินค้า…", { tab: true })}</div>${ui.table(["เลขที่ / PO ลูกค้า", "ลูกค้า", "สินค้า / สูตร", "จำนวน", "ความคืบหน้า", "เริ่ม – ส่ง", "สถานะ", { label: "จัดการ", className: "right" }], body, ordersEmpty)}`, { flush: true })}`;
    return { html };
  };

  dialogs.createOrder = (ctx) => {
    const { data, now, ui, rules } = ctx;
    const { DAY, fmtNum, toInputDate } = rules;
    const approved = rules.approvedRecipes(data.recipes);
    // ยังไม่มีสูตรที่อนุมัติ: ไม่วางช่องเลือกที่ไม่มีตัวเลือก บอกเหตุผลพร้อมทางไปหน้าสูตรยาง และปิดปุ่มบันทึก (ปุ่มลิงก์ปิด dialog ก่อนไปหน้านั้น)
    // dialog นี้เปิดจาก #/bom ด้วย: ผู้จัดการแผนกอื่นในสายผลิตเปิดหน้า RubberFlow ไม่ได้ จึงไม่มีลิงก์ที่พาไป "ไม่พบ"
    const canGoRf = typeof state !== "undefined" && Boolean(root.MNP_RUBBERFLOW_STORE?.canOpenRubberFlowPage?.(state.employee));
    const recipeLink = canGoRf && ctx.canSee("recipes") ? `<a class="btn rf-btn secondary small" href="${esc(ctx.url("recipes"))}" data-rf-close>ไปที่สูตรยาง</a>` : "";
    const recipeField = approved.length
      ? ui.field("สินค้า / สูตร (เฉพาะสูตรที่อนุมัติแล้ว)", ui.select("recipeId", approved.map((recipe) => ({ value: recipe.id, label: rules.recipeLabel(recipe) })), { value: approved[0].id, placeholder: "เลือกสินค้า / สูตร", extra: "data-rf-recipe required" }), { required: true })
      : ui.field("สินค้า / สูตร", ui.callout("warn", `<strong>ยังไม่มีสูตรที่อนุมัติ</strong><br>ต้องมีสูตรที่อนุมัติแล้วก่อนจึงเปิดใบสั่งผลิตได้${recipeLink ? `<div>${recipeLink}</div>` : ""}`));
    const body = `<div class="rf-grid rf-g2">
        ${ui.field("ลูกค้า", ui.input("customer", { required: true }), { required: true })}
        ${ui.field("เลขที่ PO ลูกค้า", ui.input("customerPo"))}
        ${recipeField}
        ${ui.field("จำนวนเป้าหมาย", ui.input("targetQty", { type: "number", required: true, min: 1, extra: 'data-rf-target' }), { hint: '<span data-rf-need></span>', required: true })}
        ${ui.field("สี", ui.select("color", ["ดำ", "เทา", "น้ำตาล"]))}
        ${ui.field("ความเร่งด่วน", ui.select("priority", [{ value: "normal", label: "ปกติ" }, { value: "urgent", label: "ด่วน" }]))}
        ${ui.field("วันเริ่มผลิต", ui.input("startDate", { type: "date", value: toInputDate(now + DAY), required: true }), { required: true })}
        ${ui.field("วันกำหนดส่ง", ui.input("dueDate", { type: "date", value: toInputDate(now + 10 * DAY), required: true }), { required: true })}
      </div>${ui.field("หมายเหตุ / ข้อกำหนดพิเศษของลูกค้า", ui.textarea("note"))}`;
    const html = ui.dialog("createOrder", "เปิดใบสั่งผลิตใหม่", `<form novalidate data-rf-form="createOrder" data-rf-success="เปิดใบสั่งผลิต {result} แล้ว" id="rf-create-order">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-create-order"${approved.length ? "" : " disabled"}>บันทึกใบสั่งผลิต</button>` });
    const bind = (dialog) => {
      const recipeSelect = dialog.querySelector("[data-rf-recipe]");
      const target = dialog.querySelector("[data-rf-target]");
      const need = dialog.querySelector("[data-rf-need]");
      const paint = () => {
        const recipe = approved.find((row) => row.id === recipeSelect?.value);
        const kg = recipe && Number(target.value) > 0 ? Number(target.value) / recipe.yieldPerKg : 0;
        need.textContent = kg ? `ต้องใช้คอมปาวด์ประมาณ ${fmtNum(kg, 1)} kg ≈ ${Math.ceil(kg / recipe.batchKg)} ชุดผสม (หน่วย ${recipe.uom})` : recipe ? `หน่วย ${recipe.uom}` : "";
      };
      recipeSelect?.addEventListener("change", paint);
      target?.addEventListener("input", paint);
      paint();
    };
    return { html, bind };
  };

  // ---------- สูตรยาง ----------
  // หนึ่งรหัสสูตรหนึ่งแถว (revision ที่ใช้งาน: อนุมัติแล้ว ไม่มีก็ร่างล่าสุด) · เลือกดู revision อื่นด้วย ?rev= · ออก revision ใหม่ = แก้สูตรที่อนุมัติแล้ว (ฐานข้อมูลเก็บทุก revision เปลี่ยนแปลงไม่ได้)
  pages.recipes = (ctx) => {
    const { data, ui, rules, params } = ctx;
    const { recipeLines, totalPhr, fmtDate, fmtNum, currentRecipes, revisionsOf, recipeOf } = rules;
    const rows = currentRecipes(data.recipes);
    const selectedId = rows.find((recipe) => recipe.id === params.get("sel"))?.id ?? rows[0]?.id ?? null;
    const history = selectedId ? revisionsOf(data.recipes, selectedId) : [];
    const selected = selectedId ? recipeOf(data.recipes, selectedId, params.get("rev")) : null;
    const draftOf = (id) => revisionsOf(data.recipes, id).find((recipe) => recipe.status === "draft");
    const list = rows.map((recipe) => {
      const pending = recipe.status === "approved" ? draftOf(recipe.id) : null;
      return `<a class="rf-list-item${recipe.id === selected?.id ? " is-selected" : ""}" href="${esc(ctx.pageUrl({ sel: recipe.id, rev: null }))}"${recipe.id === selected?.id ? ' aria-current="true"' : ""}>
        <div class="rf-row rf-between"><strong class="rf-mono">${esc(recipe.id)}</strong><span>${ui.status(recipe.status)}${pending ? ` ${ui.badge("warn", `ร่าง Rev.${pending.revision}`)}` : ""}</span></div><div class="small muted">${esc(`${recipe.productCode ? `${recipe.productCode} · ` : ""}${recipe.batchKg} kg/ชุดผสม`)}</div></a>`;
    }).join("");
    let detail = ui.card(ui.empty("เลือกสูตรจากรายการด้านซ้าย"));
    if (selected) {
      const weight = rules.isWeightRecipe(selected);
      const materialOf = (code) => data.materials.find((row) => row.code === code);
      // สูตรแบบน้ำหนัก: ตารางแยกตามส่วน (ขั้นเตรียมวัตถุดิบ / ขั้น 1–3) พร้อมผลรวมของส่วน · น้ำหนักแสดงในหน่วยที่กรอก · บรรทัด kg = 0 แสดง "ไม่ใส่"
      const weightRow = (line) => {
        const material = materialOf(line.materialCode);
        return `<tr><td class="rf-mono">${esc(line.materialCode)}</td><td>${esc(material?.name ?? "")}</td><td class="small">${esc(material?.category ?? "")}</td><td class="right rf-mono${line.kgPerBatch > 0 ? "" : " muted"}">${esc(rules.lineWeightText(line))}</td><td class="small muted">${esc(material?.storage ?? "")}</td></tr>`;
      };
      const partTables = weight ? rules.partTotals(selected).map((total) => `<div class="rf-stack rf-tight"><div class="rf-row rf-between"><strong>${esc(rules.partLabel(total.stage))}</strong><span class="small muted rf-mono">${esc(`รวม ${rules.partTotalText(total)}`)}</span></div>
          ${ui.table(["รหัส", "วัตถุดิบ", "หมวด", { label: "น้ำหนัก / ชุดผสม", className: "right" }, "การจัดเก็บ"], total.lines.map(weightRow))}</div>`).join("") : "";
      const lines = weight ? [] : recipeLines(selected).map((line) => {
        const material = materialOf(line.materialCode);
        return `<tr><td class="rf-mono">${esc(line.materialCode)}</td><td>${esc(material?.name ?? "")}</td><td class="small">${esc(material?.category ?? "")}</td><td class="nowrap">${esc(`ขั้น ${line.stage}`)}</td><td class="right">${esc(String(line.phr))}</td><td class="right rf-mono">${esc(fmtNum(line.kgPerBatch, 3))}</td><td class="small muted">${esc(material?.storage ?? "")}</td></tr>`;
      });
      const mayEdit = ctx.can("editMaster");
      const newestIsApproved = history[0]?.status === "approved";
      const actions = [
        selected.status === "draft" && mayEdit ? ui.openButton("แก้ร่างสูตร", "recipeEdit", { id: selected.id }, { className: "secondary small" }) : "",
        selected.status === "draft" && mayEdit && weight ? ui.openButton("ค่ามาตรฐานการผสม", "recipeStandards", { id: selected.id }, { className: "secondary small" }) : "",
        selected.status === "approved" && newestIsApproved && mayEdit ? ui.openButton("ออกฉบับแก้ไขใหม่", "recipeEdit", { id: selected.id }, { className: "secondary small" }) : "",
        selected.status === "draft" && ctx.can("approveRecipe") ? ui.button("อนุมัติสูตร", { action: "approveRecipe", args: { id: selected.id, revision: selected.revision }, className: "small", confirmText: "" }) : "",
      ].filter(Boolean).join(" ");
      const revisions = history.length > 1 ? `<nav class="rf-tabs" aria-label="ฉบับแก้ไขของสูตร ${esc(selected.id)}">${history.map((recipe) => `<a class="rf-tab${recipe.revision === selected.revision ? " is-active" : ""}" href="${esc(ctx.pageUrl({ sel: recipe.id, rev: recipe.revision }))}">${esc(`Rev.${recipe.revision} ${ui.statusLabel(recipe.status)}`)}</a>`).join("")}</nav>` : "";
      const stageRows = rules.MIX_STAGES.map((stage) => {
        const row = rules.recipeStage(selected, stage);
        return row ? `<tr><td class="nowrap">${esc(`ขั้น ${stage}`)}</td><td class="right rf-mono">${esc(String(row.mixerTemp))}</td><td class="right rf-mono">${esc(`${row.dumpTemp} ± ${selected.dumpTol}`)}</td><td class="right rf-mono">${esc(String(row.mixMin))}</td></tr>` : "";
      });
      detail = ui.card(`${revisions}<div class="rf-grid rf-g3 rf-facts">
          ${weight ? "" : `<div><span class="small muted">PHR รวม</span><strong>${esc(fmtNum(totalPhr(selected), 1))}</strong></div>`}
          <div><span class="small muted">น้ำหนักต่อชุดผสม</span><strong>${esc(`${selected.batchKg} kg`)}</strong></div>
          <div><span class="small muted">บ่มขั้นต่ำ</span><strong>${esc(`${selected.restHours} ชม.`)}</strong></div></div>
        ${ui.table(["ขั้นผสม", { label: "เครื่องผสม (°C)", className: "right" }, { label: "อุณหภูมิปล่อยยาง (°C)", className: "right" }, { label: "เวลาผสม (นาที)", className: "right" }], stageRows)}
        ${root.MNP_COST_LABOUR?.recipeSection?.(selected) ?? ""}
        ${weight ? partTables : ui.table(["รหัส", "วัตถุดิบ", "หมวด", "ขั้น", { label: "PHR", className: "right" }, { label: "kg / ชุดผสม", className: "right" }, "การจัดเก็บ"], lines)}
        ${ui.kv([["หน่วยสินค้า", esc(selected.uom)], ["ผลผลิตโดยประมาณ", esc(`${selected.yieldPerKg} ${selected.uom} ต่อคอมปาวด์ 1 kg`)],
          ["สเปกมิติการฉีด", esc(Object.values(rules.extrusionSpecOf(selected)).map((spec) => `${spec.label} ${rules.specText(spec)}`).join(" · ") || "ไม่กำหนด (ล็อตฉีดไม่ถูกกักตามมิติ)")],
          ["ฉบับแก้ไข", esc(`Rev.${selected.revision}`)],
          ["ผู้สร้าง", esc(`${selected.createdBy ?? "-"} · ${fmtDate(selected.createdAt)}`)], ["ผู้อนุมัติ", esc(selected.approvedBy ? `${selected.approvedBy} · ${fmtDate(selected.approvedAt)}` : selected.status === "draft" ? "รออนุมัติ" : "-")]])}`,
      { title: esc(rules.recipeLabel(selected)), actions });
    }
    const html = `${ui.pageHead("สูตรยาง", "สูตรใส่เป็นน้ำหนักต่อชุดผสมตามใบสูตรของโรงงาน (ขั้นเตรียมวัตถุดิบ + ขั้น 1–3) สูตรเดิมแบบ PHR ยังใช้ได้ สูตรต้องได้รับอนุมัติก่อนใช้เปิดใบสั่งผลิต · สูตรที่อนุมัติแล้วแก้ตรงๆ ไม่ได้ ต้องออกฉบับแก้ไขใหม่", ctx.can("editMaster") ? ui.openButton("สร้างสูตรใหม่", "createRecipe", {}, { className: "" }) : "")}
      <div class="rf-split">${ui.card(`<div class="rf-list">${list || ui.empty("ยังไม่มีสูตร")}</div>`, { title: "สูตรทั้งหมด", flush: true })}${detail}</div>`;
    return { html };
  };

  // ช่องค่ามาตรฐานการผสมของสูตร (ค่าที่ฐานข้อมูลบังคับ แต่ฟอร์มสูตรแบบน้ำหนักไม่ถาม): ฟอร์มสูตรเดิมแบบ PHR ใช้ครบ · สูตรแบบน้ำหนักแก้ที่ dialog "ค่ามาตรฐานการผสม" (dialogs.recipeStandards)
  // current = null = ค่าเริ่มต้น (rules.RECIPE_DEFAULTS)
  function standardsFields(ctx, current) {
    const { ui, rules } = ctx;
    const standards = rules.recipeStandards(current);
    // ผสมสองขั้น: สองแถว แถวละสามช่อง (อุณหภูมิเครื่องผสม อุณหภูมิปล่อยยาง เวลา)
    const stageFields = standards.stages.map((value) => {
      const stage = value.stage;
      return `${ui.field(`อุณหภูมิเครื่องผสม ขั้น ${stage} (°C)`, ui.input(`mixerTemp${stage}`, { type: "number", step: "any", min: 0, max: 1000, required: true, value: String(value.mixerTemp) }), { required: true })}
        ${ui.field(`อุณหภูมิปล่อยยาง ขั้น ${stage} (°C)`, ui.input(`dumpTemp${stage}`, { type: "number", step: "any", min: 0, max: 1000, required: true, value: String(value.dumpTemp) }), { required: true })}
        ${ui.field(`เวลาผสม ขั้น ${stage} (นาที)`, ui.input(`mixMin${stage}`, { type: "number", step: "any", min: 0, required: true, value: String(value.mixMin) }), { required: true })}`;
    }).join("");
    // สเปกมิติการฉีด (ไม่บังคับ · 20261129010000): ต่อค่ากรอกค่ามาตรฐานและค่าเผื่อคู่กัน · เว้นว่างทั้งคู่ = ล็อตฉีดของสูตรนี้ไม่ถูกกักตามค่านั้น
    // ฉบับที่อนุมัติแล้วแก้ไม่ได้ (ฐานข้อมูลเทียบสเปกตอนอนุมัติด้วย) จึงแก้ได้ในร่างหรือฉบับแก้ไขใหม่เท่านั้น
    const spec = rules.extrusionSpecOf(current);
    const specFields = rules.EXTRUSION_KEYS.map((key) => {
      const meta = rules.SPECS.extrusion[key];
      const hint = 'title="เว้นว่างทั้งค่ามาตรฐานและค่าเผื่อ = ไม่กักล็อตฉีดตามค่านี้"';
      return `${ui.field(`${meta.label} มาตรฐาน (${meta.unit})`, ui.input(`extrusionSpec.${key}.target`, { type: "number", step: "any", min: 0, value: spec[key] ? String(spec[key].target) : "", extra: hint }))}
        ${ui.field(`${meta.label} ค่าเผื่อ ± (${meta.unit})`, ui.input(`extrusionSpec.${key}.tol`, { type: "number", step: "any", min: 0, value: spec[key] ? String(spec[key].tol) : "", extra: hint }))}`;
    }).join("");
    return {
      product: ui.field("รหัสสินค้า", ui.input("productCode", { value: standards.productCode })),
      uom: ui.field("หน่วยสินค้า", ui.select("uom", [{ value: "m", label: "เมตร (m)" }, { value: "pcs", label: "ชิ้น (pcs)" }], { value: standards.uom })),
      yieldPerKg: ui.field("ผลผลิตต่อ kg", ui.input("yieldPerKg", { type: "number", value: String(standards.yieldPerKg), step: "any" })),
      restHours: ui.field("เวลาบ่มขั้นต่ำ (ชม.)", ui.input("restHours", { type: "number", value: String(standards.restHours), step: "any" })),
      mixing: `<div class="rf-grid rf-g3">${stageFields}
        ${ui.field("ค่าเผื่ออุณหภูมิปล่อยยางทั้งสองขั้น (±°C)", ui.input("dumpTol", { type: "number", value: String(standards.dumpTol), step: "any", min: 0 }))}
      </div>`,
      spec: `<div class="rf-stack rf-tight"><strong class="small">สเปกมิติการฉีด</strong><div class="rf-grid rf-g2">${specFields}</div></div>`,
    };
  }


  // ฟอร์มสูตร: สร้างใหม่ (current = null) หรือแก้/ออก revision ใหม่ของรหัสเดิม (current = revision ที่ใช้งาน · รหัสสูตรแก้ไม่ได้)
  function recipeDialog(ctx, current) {
    const { data, ui, rules } = ctx;
    const { fmtNum } = rules;
    const draft = current?.status === "draft";
    // สูตรใหม่และฉบับแก้ไขของสูตรแบบน้ำหนักกรอกเป็นน้ำหนักต่อชุดผสมตามใบสูตรจริง (4 ส่วน: ขั้นเตรียมวัตถุดิบ + ขั้น 1–3) · ร่างของสูตรเดิมแบบ PHR แก้ต่อเป็น PHR
    // ฉบับแก้ไขใหม่ของสูตร PHR (switchable): เลือก "รูปแบบสูตร" ได้ PHR (เดิม · ค่าตั้งต้น) หรือน้ำหนักต่อชุดผสม (เริ่มจากน้ำหนักที่แปลงจาก PHR: rules.phrAsWeight) · แบบน้ำหนักไม่มีทางกลับเป็น PHR
    // หนึ่ง revision มีรูปแบบเดียว (ฐานข้อมูลรับ revision ใหม่แบบน้ำหนักต่อจาก revision PHR) · ค่ามาตรฐานการผสมของฉบับเดิมตามไปเหมือนฉบับแก้ไขแบบน้ำหนัก (TRANSFORMS ใน module-rubberflow.js)
    const weight = !current || rules.isWeightRecipe(current);
    const switchable = Boolean(current) && !weight && !draft;
    const materialOptions = data.materials.filter((material) => material.active !== false).map((material) => ({ value: material.code, label: `${material.code} · ${material.name}` }));
    const phrStarting = current ? current.items.map((item) => [item.materialCode, item.phr, rules.itemStage(item)]) : [["EPDM-55", 100, 1], ["CB-N550", 70, 1], ["ZNO", 5, 1], ["STA", 1, 1], ["S-80", 1.5, 2]].filter(([code]) => materialOptions.some((option) => option.value === code));
    // ปริมาณที่แสดงในช่องตามหน่วยที่กรอกไว้ (g = kg × 1000 ปัดเศษทศนิยมของเครื่อง)
    const amountText = (item) => String(item.unit === "g" ? Math.round(item.kg * 1e7) / 1e4 : item.kg);
    // บรรทัด PHR → บรรทัดน้ำหนัก [รหัส, kg, "kg", ขั้น] (บรรทัดที่ไม่มีรหัสหรือ PHR ไม่มากกว่า 0 ไม่ถูกบันทึกในแบบ PHR อยู่แล้ว จึงไม่ยกมา)
    const convertPhr = (items, batchKg) => rules.phrAsWeight(items.filter((item) => item.materialCode && Number(item.phr) > 0), batchKg).map((line) => [line.materialCode, String(line.kg), "kg", line.stage]);
    const weightStarting = !current ? [[materialOptions[0]?.value ?? "", "", "kg", 0]] : weight ? current.items.map((item) => [item.materialCode, amountText(item), item.unit === "g" ? "g" : "kg", rules.itemStage(item)]) : convertPhr(current.items, current.batchKg);
    const stageOptions = rules.MIX_STAGES.map((stage) => ({ value: stage, label: `ขั้น ${stage}` }));
    const partOptions = rules.PARTS.map((stage) => ({ value: stage, label: rules.partLabel(stage) }));
    const unitOptions = [{ value: "kg", label: "kg" }, { value: "g", label: "g" }];
    const weightRow = (code, amount, unit = "kg", stage = 1) => `<tr class="rf-recipe-row"><td>${ui.select("materialCode[]", materialOptions, { value: code })}</td><td>${ui.select("stage[]", partOptions, { value: stage })}</td><td>${ui.input("amount[]", { type: "number", value: String(amount), step: "any", min: 0, required: true, extra: 'aria-label="ปริมาณ" title="ไม่ใส่ในสูตรนี้ให้กรอก 0"' })}</td><td>${ui.select("unit[]", unitOptions, { value: unit, extra: 'aria-label="หน่วย"' })}</td><td><button class="btn rf-btn secondary small" type="button" data-rf-remove aria-label="ลบรายการ">ลบ</button></td></tr>`;
    const row = (code, phr, stage = 1) =>`<tr class="rf-recipe-row"><td>${ui.select("materialCode[]", materialOptions, { value: code })}</td><td>${ui.select("stage[]", stageOptions, { value: stage })}</td><td>${ui.input("phr[]", { type: "number", value: String(phr), step: "any", min: 0 })}</td><td class="right rf-mono" data-rf-kg>-</td><td><button class="btn rf-btn secondary small" type="button" data-rf-remove aria-label="ลบรายการ">ลบ</button></td></tr>`;
    const fields = standardsFields(ctx, current);
    // สูตรแบบน้ำหนัก (สร้างใหม่ ร่าง ฉบับแก้ไขใหม่): ฟอร์มมีแค่รหัสสูตรกับวัตถุดิบ · ค่ามาตรฐานการผสมอื่นไม่อยู่ในฟอร์ม: สูตรใหม่ใช้ค่าเริ่มต้น ฉบับแก้ไขรับค่าต่อจากฉบับเดิม (TRANSFORMS ใน module-rubberflow.js) แก้ได้ที่ปุ่ม "ค่ามาตรฐานการผสม" ของร่างสูตร
    const codeField = ui.field("รหัสสูตร", current ? `<input class="input rf-input" name="id" value="${esc(current.id)}" readonly>` : ui.input("id", { placeholder: "RC-EPDM-XX01", required: true }), { required: true });
    const weightRows = (rows) => rows.map(([code, amount, unit, stage]) => weightRow(code, amount, unit, stage)).join("");
    const weightBody = `<div class="rf-grid rf-g3">${codeField}</div>
      <div class="table-wrap"><table class="rf-table"><thead><tr><th>วัตถุดิบ</th><th>ขั้น</th><th class="rf-col-phr">ปริมาณ</th><th>หน่วย</th><th></th></tr></thead><tbody data-rf-items>${weightRows(weightStarting)}</tbody></table></div>
      <div class="rf-row rf-between"><button class="btn rf-btn secondary small" type="button" data-rf-add>เพิ่มวัตถุดิบ</button><span class="muted small" data-rf-total></span></div>
      <p class="small" aria-live="polite"><span class="muted">น้ำหนักต่อชุดผสมรวม </span><strong class="rf-mono" data-rf-batch-out></strong></p>`;
    const phrBody = `<div class="rf-grid rf-g3">
        ${codeField}
        ${fields.product}
        ${fields.uom}
        ${ui.field("น้ำหนักต่อชุดผสม (kg)", ui.input("batchKg", { type: "number", value: String(current?.batchKg ?? 50), step: "any", extra: "data-rf-batch" }))}
        ${fields.yieldPerKg}
        ${fields.restHours}
      </div>
      ${fields.mixing}
      ${fields.spec}
      <div class="table-wrap"><table class="rf-table"><thead><tr><th>วัตถุดิบ</th><th>ขั้น</th><th class="rf-col-phr">PHR</th><th class="right">kg / ชุดผสม</th><th></th></tr></thead><tbody data-rf-items>${phrStarting.map(([code, phr, stage]) => row(code, phr, stage)).join("")}</tbody></table></div>
      <div class="rf-row rf-between"><button class="btn rf-btn secondary small" type="button" data-rf-add>เพิ่มวัตถุดิบ</button><span class="muted small" data-rf-total></span></div>`;
    const name = current ? "recipeEdit" : "createRecipe";
    const formId = current ? "rf-edit-recipe" : "rf-create-recipe";
    const title = !current ? "สร้างสูตรการผลิตใหม่" : draft ? `แก้ร่างสูตร ${current.id} Rev.${current.revision}` : `ออกฉบับแก้ไขใหม่ของสูตร ${current.id} (Rev.${current.revision + 1})`;
    const success = !current ? "บันทึกสูตรแล้ว (รออนุมัติ)" : draft ? "บันทึกร่างสูตรแล้ว (รออนุมัติ)" : "ออกฉบับแก้ไขใหม่แล้ว Rev.{result} (รออนุมัติ · ฉบับเดิมใช้งานต่อจนกว่าจะอนุมัติ)";
    // ฉบับแก้ไขใหม่ของสูตร PHR: ฟอร์มทั้งสองแบบอยู่ในฟอร์มเดียว แบบที่ไม่ได้เลือกซ่อนและปิด (fieldset disabled = ไม่ถูกส่ง ไม่ถูกตรวจ) · ตัวเลือกอยู่นอกฟอร์ม (ไม่ถูกส่งไปกับสูตร)
    const MODES = [["phr", "PHR (เดิม)", "คงสูตรแบบ PHR เหมือนฉบับเดิม"], ["weight", "น้ำหนักต่อชุดผสม", "ฉบับใหม่กรอกเป็นน้ำหนักต่อชุดผสม (4 ส่วน) เริ่มจากน้ำหนักที่แปลงจาก PHR · ฉบับแบบน้ำหนักกลับเป็น PHR ไม่ได้"]];
    const modeChoice = switchable
      ? `<fieldset class="field" data-rf-mode-choice><legend>รูปแบบสูตร</legend><div class="rf-row">${MODES.map(([value, label, hint]) => `<label class="rf-row" title="${esc(hint)}"><input type="radio" name="rfRecipeMode" value="${value}"${value === "phr" ? " checked" : ""}> <span>${esc(label)}</span></label>`).join("")}</div></fieldset>`
      : "";
    const body = switchable
      ? `<fieldset class="rf-mode-part" data-rf-mode-part="phr">${phrBody}</fieldset><fieldset class="rf-mode-part" data-rf-mode-part="weight" hidden disabled>${weightBody}</fieldset>`
      : weight ? weightBody : phrBody;
    const html = ui.dialog(name, title, `${modeChoice}<form novalidate data-rf-form="${current ? "saveRecipe" : "createRecipe"}" data-rf-success="${esc(success)}" id="${formId}">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="${formId}">${current && !draft ? "บันทึกเป็นฉบับแก้ไขใหม่" : "บันทึกสูตร"}</button>`, wide: true });
    // ตัวผูกของฟอร์มแบบน้ำหนัก (scope = dialog หรือส่วนแบบน้ำหนัก) · คืน fill(แถว) ไว้ใส่บรรทัดที่แปลงจาก PHR ตอนเปลี่ยนรูปแบบ
    const bindWeight = (scope) => {
      const tbody = scope.querySelector("[data-rf-items]");
      const total = scope.querySelector("[data-rf-total]");
      // ผลรวมต่อส่วนและน้ำหนักต่อชุดผสม (ผลรวมของทุกรายการ) เป็นข้อความอ่านอย่างเดียวใต้ตาราง
      const batchOut = scope.querySelector("[data-rf-batch-out]");
      const paintWeight = () => {
        const rows = [...tbody.querySelectorAll(".rf-recipe-row")].map((tr) => ({
          stage: Number(tr.querySelector('select[name="stage[]"]').value),
          kg: Number(rules.amountToKg(tr.querySelector('input[name="amount[]"]').value, tr.querySelector('select[name="unit[]"]').value)) || 0,
        }));
        total.textContent = rules.PARTS.filter((stage) => rows.some((item) => item.stage === stage))
          .map((stage) => `${rules.partLabel(stage)} ${rules.plainNum(rules.weightBatchKg(rows.filter((item) => item.stage === stage)), 4)} kg`).join(" · ");
        batchOut.textContent = `${rules.plainNum(rules.weightBatchKg(rows), 4)} kg`;
      };
      const wireWeight = (tr) => {
        tr.querySelector("[data-rf-remove]").addEventListener("click", () => { tr.remove(); paintWeight(); });
        tr.addEventListener("input", paintWeight);
        tr.addEventListener("change", paintWeight);
      };
      tbody.querySelectorAll(".rf-recipe-row").forEach(wireWeight);
      scope.querySelector("[data-rf-add]").addEventListener("click", () => {
        const last = [...tbody.querySelectorAll(".rf-recipe-row")].at(-1);
        tbody.insertAdjacentHTML("beforeend", weightRow(materialOptions[0]?.value ?? "", "", "kg", last ? Number(last.querySelector('select[name="stage[]"]').value) : 0));
        wireWeight(tbody.lastElementChild);
        paintWeight();
      });
      paintWeight();
      return {
        fill: (rows) => {
          tbody.innerHTML = weightRows(rows);
          tbody.querySelectorAll(".rf-recipe-row").forEach(wireWeight);
          paintWeight();
        },
      };
    };
    // ตัวผูกของฟอร์มแบบ PHR · คืน lines() = บรรทัด PHR ที่กรอกอยู่ + น้ำหนักต่อชุดผสม (ใช้แปลงเป็นแบบน้ำหนัก)
    const bindPhr = (scope) => {
      const tbody = scope.querySelector("[data-rf-items]");
      const total = scope.querySelector("[data-rf-total]");
      const batch = scope.querySelector("[data-rf-batch]");
      const paint = () => {
        const rows = [...tbody.querySelectorAll(".rf-recipe-row")];
        const phrs = rows.map((tr) => Number(tr.querySelector('input[name="phr[]"]').value) || 0);
        const sum = phrs.reduce((a, b) => a + b, 0);
        const batchKg = Number(batch.value) || 0;
        rows.forEach((tr, index) => { tr.querySelector("[data-rf-kg]").textContent = fmtNum(sum ? (phrs[index] / sum) * batchKg : 0, 3); });
        total.textContent = `รวม PHR ${fmtNum(sum, 1)} · น้ำหนักรวม ${fmtNum(batchKg, 2)} kg`;
      };
      const wire = (tr) => {
        tr.querySelector("[data-rf-remove]").addEventListener("click", () => { tr.remove(); paint(); });
        tr.querySelector('input[name="phr[]"]').addEventListener("input", paint);
      };
      tbody.querySelectorAll(".rf-recipe-row").forEach(wire);
      scope.querySelector("[data-rf-add]").addEventListener("click", () => {
        tbody.insertAdjacentHTML("beforeend", row(materialOptions[0]?.value ?? "", 1));
        wire(tbody.lastElementChild);
        paint();
      });
      batch.addEventListener("input", paint);
      paint();
      return {
        lines: () => ({
          items: [...tbody.querySelectorAll(".rf-recipe-row")].map((tr) => ({ materialCode: tr.querySelector('select[name="materialCode[]"]').value, stage: tr.querySelector('select[name="stage[]"]').value, phr: tr.querySelector('input[name="phr[]"]').value })),
          batchKg: batch.value,
        }),
      };
    };
    const bind = (dialog) => {
      if (!switchable) { if (weight) bindWeight(dialog); else bindPhr(dialog); return; }
      const parts = { phr: dialog.querySelector('[data-rf-mode-part="phr"]'), weight: dialog.querySelector('[data-rf-mode-part="weight"]') };
      const phrPart = bindPhr(parts.phr);
      const weightPart = bindWeight(parts.weight);
      // ส่วนแบบน้ำหนักที่ผู้ใช้ยังไม่ได้แก้: เปลี่ยนเป็นแบบน้ำหนักทุกครั้ง = แปลงจาก PHR ที่กรอกอยู่ตอนนั้นใหม่ · แก้แล้วคงค่าที่แก้ไว้
      let weightTouched = false;
      parts.weight.addEventListener("input", () => { weightTouched = true; });
      parts.weight.addEventListener("click", (event) => { if (event.target?.closest?.("[data-rf-add], [data-rf-remove]")) weightTouched = true; });
      const setMode = (mode) => {
        if (mode === "weight" && !weightTouched) { const { items, batchKg } = phrPart.lines(); weightPart.fill(convertPhr(items, batchKg)); }
        for (const [key, part] of Object.entries(parts)) { part.hidden = key !== mode; part.disabled = key !== mode; }
      };
      dialog.querySelectorAll('input[name="rfRecipeMode"]').forEach((radio) => radio.addEventListener("change", () => { if (radio.checked) setMode(radio.value === "weight" ? "weight" : "phr"); }));
    };
    return { html, bind };
  }
  dialogs.createRecipe = (ctx) => recipeDialog(ctx, null);
  // ค่ามาตรฐานการผสมของร่างสูตรแบบน้ำหนัก (ช่องที่เอาออกจากฟอร์มสูตร): บันทึกผ่าน saveRecipe โดยรายการวัตถุดิบคงเดิม (keepItems · TRANSFORMS ใน module-rubberflow.js ดึงรายการจากร่างเอง)
  dialogs.recipeStandards = (ctx, { id }) => {
    const { ui, rules } = ctx;
    const draft = rules.revisionsOf(ctx.data.recipes, id).find((recipe) => recipe.status === "draft");
    if (!draft || !rules.isWeightRecipe(draft)) return null;
    const fields = standardsFields(ctx, draft);
    const body = `<div class="rf-grid rf-g3">${fields.product}${fields.uom}${fields.yieldPerKg}${fields.restHours}</div>
      ${fields.mixing}
      ${fields.spec}`;
    const html = ui.dialog("recipeStandards", `ค่ามาตรฐานการผสม ${draft.id} Rev.${draft.revision}`, `<form novalidate data-rf-form="saveRecipe" data-rf-args="${esc(JSON.stringify({ id: draft.id, keepItems: true }))}" data-rf-success="บันทึกค่ามาตรฐานการผสมแล้ว (รออนุมัติ)" id="rf-recipe-standards">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-recipe-standards">บันทึกค่ามาตรฐาน</button>`, wide: true });
    return { html };
  };
  dialogs.recipeEdit = (ctx, { id }) => {
    // มีร่างค้างอยู่ = แก้ร่างนั้น (ฐานข้อมูลมีร่างได้หนึ่งฉบับต่อรหัส) · ไม่มี = ออก revision ใหม่จาก revision ที่ใช้งาน
    const current = ctx.rules.revisionsOf(ctx.data.recipes, id).find((recipe) => recipe.status === "draft") ?? ctx.rules.currentRecipe(ctx.data.recipes, id);
    return current ? recipeDialog(ctx, current) : null;
  };

  // ---------- วัตถุดิบ (ข้อมูลหลัก) ----------
  // เพิ่ม/แก้วัตถุดิบ (รหัสแก้ไม่ได้ · ลบไม่ได้ ใช้ "เลิกใช้" แทน)
  dialogs.materialEdit = (ctx, { code = "" } = {}) => {
    const { data, ui } = ctx;
    const material = data.materials.find((row) => row.code === code) ?? null;
    const categories = [...new Set(data.materials.map((row) => row.category).filter(Boolean))];
    const body = `<div class="rf-grid rf-g2">
        ${ui.field("รหัสวัตถุดิบ", material ? `<input class="input rf-input" name="code" value="${esc(material.code)}" readonly>` : ui.input("code", { required: true, placeholder: "เช่น EPDM-55" }), { required: true })}
        ${ui.field("ชื่อวัตถุดิบ", ui.input("name", { required: true, value: material?.name ?? "" }), { required: true })}
        ${ui.field("หมวด", ui.input("category", { value: material?.category ?? "", list: "rf-material-categories" }))}
        ${ui.field("หน่วย", ui.input("uom", { value: material?.uom ?? "kg" }))}
        ${ui.field("ที่จัดเก็บ", ui.input("storage", { value: material?.storage ?? "" }))}
        ${ui.field("สต็อกขั้นต่ำ (kg)", ui.input("safetyKg", { type: "number", step: "any", min: 0, value: String(material?.safetyKg ?? 0) }))}
        ${ui.field("อายุการเก็บ (วัน)", ui.input("shelfLifeDays", { type: "number", step: "1", min: 1, max: 3650, value: String(material?.shelfLifeDays ?? 180) }))}
        ${ui.field("สถานะ", ui.select("active", [{ value: "1", label: "ใช้งาน" }, { value: "0", label: "เลิกใช้ (ไม่แสดงในสูตรและการรับเข้า)" }], { value: material?.active === false ? "0" : "1" }))}
      </div><datalist id="rf-material-categories">${categories.map((category) => `<option value="${esc(category)}"></option>`).join("")}</datalist>`;
    const html = ui.dialog("materialEdit", material ? `แก้วัตถุดิบ ${material.code}` : "เพิ่มวัตถุดิบ", `<form novalidate data-rf-form="saveMaterial" data-rf-success="บันทึกวัตถุดิบ {result} แล้ว" id="rf-material-form">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-material-form">บันทึก</button>` });
    return { html };
  };

  // ปิดใบสั่งผลิต: ถามปริมาณผลิตจริง (หน่วยของใบ) · ใบที่มาจากงาน BOM ต้องระบุ (> 0) เพราะฐานข้อมูลส่งยอดนี้กลับไปที่งาน
  dialogs.closeOrder = (ctx, { id }) => {
    const { data, ui, rules } = ctx;
    const order = data.orders.find((row) => row.id === id);
    if (!order) return null;
    const linked = Boolean(order.sourceJobId);
    // โหมดฐานข้อมูล: ยอดผลิตมาจากล็อตตกแต่งที่นับแล้ว ฐานข้อมูลคำนวณเอง ไม่ต้องกรอก · ยอดดีของล็อตตกแต่งที่ผ่าน QC รายงานเข้างาน BOM ทีละล็อตไปแล้ว ปิดใบไม่ส่งยอดซ้ำ
    const info = `<p class="muted small">${esc(`${rules.orderLabel(order)} · เป้าหมาย ${rules.fmtNum(order.targetQty)} ${unitText(order.uom)}${order.producedQty < order.targetQty ? " · ยังไม่ครบจำนวน ปิดใบก่อนครบได้" : ""}`)}</p>`;
    const body = ctx.store.isRemote()
      ? `${info}${linked ? `<p class="small muted">${esc(`ยอดดีรายงานเข้างาน ${order.sourceJobId} ของ BOM ทีละล็อตแล้ว`)}</p>` : ""}`
      : `${info}
      ${ui.field(`ปริมาณผลิตจริง (${unitText(order.uom)})`, ui.input("producedQty", { type: "number", step: "any", min: linked ? 0.0001 : 0, value: order.producedQty ? String(order.producedQty) : "", required: linked }), { hint: linked ? esc(`ส่งยอดนี้กลับไปที่งาน ${order.sourceJobId} ของ BOM`) : "", required: linked })}`;
    const html = ui.dialog("closeOrder", `ปิดงาน ${order.id}`, `<form novalidate data-rf-form="setOrderStatus" data-rf-args="${esc(JSON.stringify({ id: order.id, status: "completed" }))}" data-rf-success="ปิดงาน ${esc(order.id)} แล้ว" id="rf-close-order">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-close-order">ปิดงาน</button>` });
    return { html };
  };

  // ---------- ใบสั่งซื้อ (ใช้ที่โมดูล ST) ----------
  // ตารางใบสั่งซื้อ (ใช้ที่หน้าใบสั่งซื้อของโมดูล ST #/st ผ่าน MNP_RUBBERFLOW_VIEWS · ปุ่มผูกด้วยตัวผูกของ RubberFlow) · q = คำค้น
  // ใบที่ยังรอรับก่อน แล้วรับครบ/ยกเลิก (ใหม่สุดก่อนในแต่ละกลุ่ม) · หนึ่งแถวหัวใบ (เลขที่ สถานะ ผู้สั่ง ต้นทาง ยกเลิก) แล้วหนึ่งแถวต่อวัตถุดิบ (ปุ่มรับเข้าคลังวัตถุดิบ (ST) / ปิดยอดที่เหลืออยู่ที่บรรทัด)
  // รับได้หลายครั้งต่อบรรทัดจนครบหรือ ST ปิดยอดที่เหลือ (20261128020000): ช่องรับเข้าแสดงยอดสะสม ล็อตของแต่ละครั้ง ยอดที่ค้างรับ และยอดที่ปิดพร้อมเหตุผล
  function purchaseOrderTable(ctx, { q = ctx.q, status = "" } = {}) {
    const { data, ui, rules } = ctx;
    const { fmtDate, fmtNum } = rules;
    const purchaseOrders = data.purchaseOrders ?? [];
    const mayReceive = ctx.can("receiveMaterial");
    const mayCancelPo = ctx.can("cancelPurchase");
    const poStatus = { ordered: ["warn", "รอรับเข้า"], received: ["good", "รับครบแล้ว"], cancelled: ["bad", "ยกเลิก"] };
    // บรรทัดของซื้อ (source bom) นับเป็นหน่วยของชิ้น: ชื่อมาจาก item master ของ BOM ถ้าโหลดอยู่ · หน่วยเก็บมากับบรรทัด
    const bomItems = purchaseOrders.some((po) => po.lines.some((line) => line.source === "bom")) ? bomItemsOf(ctx) : [];
    const bomOrders = (() => { try { return root.MNP_BOM?.store?.isRemote?.() && root.MNP_BOM.store.status() === "ready" ? root.MNP_BOM.store.data().orders : []; } catch { return []; } })();
    const piCancelled = (po) => po.status === "ordered" && Boolean(po.sourcePi) && bomOrders.find((order) => order.id === po.sourcePi)?.status === "cancelled";
    const lineUnit = (line) => (line.source === "bom" ? partUnit(line.uom) : "kg");
    const lineName = (line) => poLineName(ctx, line, bomItems);
    const poRows = purchaseOrders
      .filter((po) => (!status || po.status === status) && includes(`${po.id} ${po.sourcePi ?? ""} ${po.sourceRequisition ?? ""} ${po.lines.map((line) => line.materialCode).join(" ")}`, q))
      .sort((a, b) => (a.status === "ordered" ? 0 : 1) - (b.status === "ordered" ? 0 : 1) || b.createdAt - a.createdAt)
      .flatMap((po) => {
        const cancel = mayCancelPo && po.status === "ordered" && !rules.poTouched(po)
          ? ui.button("ยกเลิกใบ", { action: "cancelPurchaseOrder", args: { id: po.id }, className: "danger small", confirmText: `ยกเลิก ${po.id}? ใบสั่งซื้อที่ยกเลิกแล้วแก้กลับไม่ได้`, ariaLabel: `ยกเลิก ${po.id}` }) : "";
        const source = [po.sourcePi, po.sourceRequisition].filter(Boolean).join(" · ");
        const head = `<tr class="rf-po-head"><td colspan="4"><div class="rf-row rf-between"><div><strong class="rf-mono">${esc(po.id)}</strong> ${ui.badge(...poStatus[po.status] ?? ["", po.status])}${piCancelled(po) ? ` ${ui.badge("bad", "ใบสั่งผลิตถูกยกเลิกแล้ว")}` : ""}<div class="small muted">${esc(`${fmtDate(po.createdAt)} · ${po.createdBy ?? "-"}${source ? ` · ${source}` : ""}`)}</div></div>${cancel}</div></td></tr>`;
        const lines = po.lines.map((line) => {
          const open = po.status === "ordered" && !rules.poLineDone(line);
          const action = open && mayReceive
            ? `<div class="rf-row rf-end">${ui.openButton("รับเข้าคลังวัตถุดิบ (ST)", "receivePurchase", { id: po.id, materialCode: line.materialCode }, { className: "small", ariaLabel: `รับเข้าคลังวัตถุดิบ (ST) ตามใบ ${po.id} ${line.materialCode}` })}${ui.openButton("ปิดยอดที่เหลือ", "closePurchase", { id: po.id, materialCode: line.materialCode }, { className: "secondary small", ariaLabel: `ปิดยอดที่เหลือ ${po.id} ${line.materialCode}` })}</div>`
            : "";
          const receipts = rules.poLineReceipts(line);
          const left = rules.poLineOpen(line);
          // ล็อตของแต่ละครั้ง (เคมี) · ของซื้อที่รับหลายครั้งบอกยอดของแต่ละครั้ง · ครั้งเดียวไม่ต้องบอกยอดซ้ำกับยอดสะสม
          const receiptRows = receipts.map((receipt) => (line.source === "bom"
            ? (receipts.length > 1 ? `<div class="small muted">${esc(`${fmtDate(receipt.at)} · ${fmtNum(receipt.kg, 2)}`)}</div>` : "")
            : `<div class="small muted rf-mono">${esc(`${receipt.lotNo ?? "-"}${receipts.length > 1 ? ` · ${fmtNum(receipt.kg, 2)} kg` : ""} · หมดอายุ ${fmtDate(receipt.expiry)}`)}</div>`)).join("");
          const closed = line.closedRemainder ? `<div class="small muted">${esc(`ปิดยอดที่เหลือ ${fmtNum(line.closedRemainder.kg, 2)} ${lineUnit(line)}: ${line.closedRemainder.reason} (${line.closedRemainder.by ?? "-"})`)}</div>` : "";
          const got = receipts.length || line.closedRemainder
            ? `${receipts.length ? esc(`${fmtNum(rules.poLineReceived(line), 2)} ${lineUnit(line)}`) : ""}${open && left > 0 ? ` ${ui.badge("warn", `ค้างรับ ${fmtNum(left, 2)}`)}` : ""}${receiptRows}${closed}`
            : po.status === "cancelled" ? "-" : ui.badge("warn", "รอรับ");
          return `<tr><td>${ui.mono(line.materialCode)}<div class="small muted">${esc(lineName(line))}</div></td><td class="right nowrap">${esc(`${fmtNum(line.qtyKg, 2)} ${lineUnit(line)}`)}</td><td>${got}</td><td class="right">${action}</td></tr>`;
        });
        return [head, ...lines];
      });
    return ui.table(["วัตถุดิบ", { label: "สั่ง", className: "right" }, "รับเข้า", { label: "", className: "right" }], poRows, { emptyText: q ? "ไม่พบใบสั่งซื้อ" : "ยังไม่มีใบสั่งซื้อ" });
  }
  // ปุ่มสั่งซื้อเคมีที่ใบสั่งผลิตที่เปิดอยู่ต้องใช้ (ทั้งแบบขาดและแบบตรวจ) เฉพาะบัญชีที่สั่งซื้อได้ · "" = ไม่มีใบเปิดหรือไม่มีสิทธิ์
  function purchaseButton(ctx) {
    const { data, now, ui, rules } = ctx;
    const openWoIds = data.orders.filter((order) => rules.OPEN_ORDER.includes(order.status)).map((order) => order.id);
    if (!openWoIds.length || !ctx.can("purchase")) return "";
    const chemShort = rules.chemicalNeeds(data, openWoIds, now, { remote: ctx.store.isRemote() }).rows.filter((row) => row.shortageKg > 0).length;
    return ui.openButton(chemShort ? `สั่งซื้อเคมีที่ขาด ${chemShort} รายการ` : "ตรวจเคมีของใบสั่งผลิตที่เปิดอยู่", "purchase", { allOpen: true, parts: false }, { className: chemShort ? "" : "secondary" });
  }
  root.MNP_RUBBERFLOW_VIEWS = Object.freeze({ ...(root.MNP_RUBBERFLOW_VIEWS ?? {}), purchaseOrderTable, purchaseButton });

  // หน้าคลังเคมี RB: แท็บคลังเคมี RB (ตั้งต้นของผู้ที่เห็น · เนื้อหาอยู่ใน rubberflow-pages-line.js) · รายการวัตถุดิบ (ข้อมูลหลัก แก้โดยฝ่ายวางแผน / RB) · ไม่มีแท็บสินค้าสำเร็จรูป (อยู่ที่โมดูล WH · โรงงานขั้น 6)
  // ล็อตวัตถุดิบและใบสั่งซื้อ (คลัง ST) อยู่ที่ #/st ที่เดียว (โรงงานขั้น 3 · 20261220010000) · ลิงก์เก่า tab=raw / po และ p=rbstore เปิดแท็บตั้งต้น (p=rbstore และ tab=fg เปลี่ยนทางใน module-rubberflow.js)
  pages.warehouse = (ctx) => {
    const { data, ui, rules, params } = ctx;
    const { fmtNum } = rules;
    const rbAllowed = Boolean(ctx.canSeeRbStore?.());
    const chosen = params.get("tab");
    const tab = chosen === "materials" ? chosen : rbAllowed ? "rb" : "materials";
    const firstTab = rbAllowed ? "rb" : "materials";
    const mayEditMaterial = ctx.can("editMaster");
    const tabs = ui.tabs([...(rbAllowed ? [{ id: "rb", label: "คลังเคมี RB" }] : []), { id: "materials", label: "รายการวัตถุดิบ" }], tab, (id) => ctx.pageUrl({ tab: id === firstTab ? null : id, q: null, view: null, days: null }));
    const rbStore = tab === "rb" ? root.MNP_RUBBERFLOW_VIEWS?.rbStoreSection?.(ctx) ?? null : null;
    const materialRows = data.materials
      .filter((material) => includes(`${material.code} ${material.name} ${material.category ?? ""}`, ctx.q))
      .map((material) => `<tr><td class="rf-mono small">${esc(material.code)}</td><td>${esc(material.name)}</td><td class="small">${esc(material.category ?? "")}</td><td class="small">${esc(material.storage ?? "")}</td><td>${esc(material.uom ?? "kg")}</td><td class="right">${esc(fmtNum(material.safetyKg ?? 0, 2))}</td><td class="right">${esc(fmtNum(material.shelfLifeDays ?? 180))}</td><td>${material.active === false ? ui.badge("", "เลิกใช้") : ui.badge("good", "ใช้งาน")}</td><td class="right">${mayEditMaterial ? ui.openButton("แก้ไข", "materialEdit", { code: material.code }, { className: "secondary small", ariaLabel: `แก้ไข ${material.code}` }) : ""}</td></tr>`);
    const listbar = `<div class="rf-listbar">${tabs}<div class="rf-row">${tab === "materials" && mayEditMaterial ? ui.openButton("เพิ่มวัตถุดิบ", "materialEdit", {}, { className: "small" }) : ""}${tab === "materials" ? searchForm(ctx, "ค้นหารหัส…", { tab: true }) : ""}${rbStore ? rbStore.search : ""}</div></div>${rbStore ? rbStore.tabs : ""}`;
    const tableHtml = tab === "rb" ? (rbStore?.body ?? "")
      : ui.table(["รหัส", "ชื่อวัตถุดิบ", "หมวด", "ที่จัดเก็บ", "หน่วย", { label: "สต็อกขั้นต่ำ (kg)", className: "right" }, { label: "อายุการเก็บ (วัน)", className: "right" }, "สถานะ", { label: "", className: "right" }], materialRows, { emptyText: ctx.q ? "ไม่พบวัตถุดิบ" : "ยังไม่มีวัตถุดิบ" });
    const actions = rbStore ? rbStore.actions : "";
    const html = `${ui.pageHead("คลังเคมี RB", "", actions)}${ui.card(`${listbar}${tableHtml}`, { flush: true })}`;
    return { html };
  };

  // หน่วยของบรรทัดของซื้อ (รหัสหน่วยของ BOM → ป้ายไทย ถ้ากฎของ BOM โหลดอยู่ ไม่เช่นนั้นแสดงรหัส)
  const partUnit = (code) => { try { return root.MNP_BOM_RULES?.uomLabel?.(code) || String(code ?? "") || "หน่วย"; } catch { return String(code ?? "") || "หน่วย"; } };

  dialogs.receiveMaterial = (ctx) => {
    const { data, now, ui, rules } = ctx;
    const { DAY, toInputDate } = rules;
    const activeMaterials = data.materials.filter((material) => material.active !== false);
    const first = activeMaterials[0];
    const body = `<div class="rf-grid rf-g2">
        ${ui.field("วัตถุดิบ", ui.select("materialCode", activeMaterials.map((material) => ({ value: material.code, label: `${material.code} · ${material.name}` })), { value: first?.code ?? "", extra: "data-rf-material" }), { required: true })}
        ${ui.field("ปริมาณ (kg)", ui.input("qtyKg", { type: "number", step: "any", min: 0, required: true }), { required: true })}
        ${ui.field("วันหมดอายุ", ui.input("expiry", { type: "date", value: toInputDate(now + (Number(first?.shelfLifeDays) || 180) * DAY), required: true, extra: "data-rf-expiry" }), { required: true })}
        ${ui.field("ผู้ขาย", ui.input("supplier"))}
        ${ui.field("ตำแหน่งจัดเก็บ", ui.input("location"), { hint: `ค่าเริ่มต้น: <span data-rf-storage>${esc(first?.storage ?? "")}</span>` })}
        ${ui.field("เอกสาร CoA จากผู้ขาย", ui.select("coa", [{ value: "yes", label: "มี" }, { value: "no", label: "ไม่มี" }]))}
      </div>`;
    const html = ui.dialog("receiveMaterial", "รับเข้าคลังวัตถุดิบ (ST) นอกใบสั่งซื้อ", `<form novalidate data-rf-form="receiveMaterial" data-rf-success="รับเข้าล็อต {result} แล้ว" id="rf-receive-material">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-receive-material" title="สร้างล็อตใหม่ในคลังวัตถุดิบ (ST)">รับเข้าคลังวัตถุดิบ (ST)</button>` });
    const bind = (dialog) => {
      const select = dialog.querySelector("[data-rf-material]");
      const expiry = dialog.querySelector("[data-rf-expiry]");
      let edited = false;
      expiry?.addEventListener("input", () => { edited = true; });
      // เลือกวัตถุดิบแล้วที่จัดเก็บตั้งต้นและวันหมดอายุ (วันนี้ + อายุการเก็บ) ตามวัตถุดิบนั้น จนกว่าผู้ใช้จะแก้วันหมดอายุเอง
      select?.addEventListener("change", () => {
        const material = data.materials.find((row) => row.code === select.value);
        dialog.querySelector("[data-rf-storage]").textContent = material?.storage ?? "";
        if (expiry && !edited) expiry.value = toInputDate(now + (Number(material?.shelfLifeDays) || 180) * DAY);
      });
    };
    return { html, bind };
  };

  // ตรวจสอบรับเข้าตามใบสั่งซื้อ: ตั้งต้นเป็นยอดที่ยังค้างรับและวันหมดอายุ = วันนี้ + อายุการเก็บของวัตถุดิบ · คลังแก้ปริมาณจริงและวันหมดอายุได้ แล้วยืนยัน (ไม่มีขั้นอนุมัติ)
  // ได้ล็อตวัตถุดิบพร้อมใช้หนึ่งล็อตต่อครั้ง (ผู้ขาย = เลขใบสั่งซื้อถ้าไม่กรอก ที่เก็บ = ที่จัดเก็บของวัตถุดิบ) · รับไม่ครบ = ส่วนที่เหลือยังค้างรับ รับเพิ่มหรือปิดยอดที่เหลือภายหลังได้ (20261128020000)
  dialogs.receivePurchase = (ctx, { id, materialCode } = {}) => {
    const { data, now, ui, rules } = ctx;
    const { DAY, toInputDate, fmtNum } = rules;
    const po = (data.purchaseOrders ?? []).find((row) => row.id === id);
    const line = po?.lines.find((row) => row.materialCode === materialCode);
    if (!po || !line || po.status !== "ordered" || rules.poLineDone(line)) return null;
    // ค่าตั้งต้น = ยอดที่ยังค้างรับ · รับไปแล้วบางส่วนบอกยอดที่รับแล้ว (ครั้งแรกไม่ต้องบอก ช่องตั้งต้นเท่ายอดสั่ง)
    const left = rules.poLineOpen(line);
    const got = rules.poLineReceived(line);
    const unit = line.source === "bom" ? partUnit(line.uom) : "kg";
    const sofar = got > 0 ? [["รับแล้ว", esc(`${fmtNum(got, 2)} จาก ${fmtNum(line.qtyKg, 2)} ${unit}`)]] : [];
    const qtyTitle = got > 0 ? "ตั้งต้น = ยอดที่ยังค้างรับ ส่งมาไม่ครบใส่เท่าที่มา ส่วนที่เหลือยังค้างรับ" : "ตั้งต้น = ปริมาณที่สั่ง ส่งมาไม่ครบใส่เท่าที่มา ส่วนที่เหลือยังค้างรับ";
    // รับเกินยอดที่ค้างรับ (ผู้ใช้ตัดสิน 2026-11-18 · N9): รับได้ แต่ขึ้นคำเตือนพร้อมช่องติ๊กยืนยัน ปุ่มรับเข้ากดได้เมื่อติ๊กแล้ว (action ตรวจซ้ำด้วย overConfirm)
    const overBox = '<div class="rf-callout is-warn bom-compound-change" role="note" data-rf-over hidden><div class="rf-callout-body"><label class="bom-confirm-line"><input type="checkbox" name="overConfirm" value="1" data-rf-over-confirm> <span data-rf-over-text></span></label></div></div>';
    const bind = (dialog) => {
      const qty = dialog.querySelector('[name="qtyKg"]');
      const box = dialog.querySelector("[data-rf-over]");
      const confirm = dialog.querySelector("[data-rf-over-confirm]");
      const text = dialog.querySelector("[data-rf-over-text]");
      const submit = dialog.querySelector('button[type="submit"][form="rf-receive-po"]');
      if (!qty || !box || !confirm) return;
      const sync = () => {
        const over = (Number(qty.value) || 0) - left;
        const show = over > 1e-9;
        box.hidden = !show;
        if (!show) confirm.checked = false;
        if (text) text.textContent = show ? `ยืนยันรับเกินยอดที่ค้างรับ ${fmtNum(over, 2)} ${unit}` : "";
        if (submit) submit.disabled = show && !confirm.checked;
      };
      qty.addEventListener("input", sync);
      confirm.addEventListener("change", sync);
      sync();
    };
    if (line.source === "bom") {
      // ของซื้อ: รับเฉพาะปริมาณจริง (ไม่มีล็อต ไม่มีวันหมดอายุ) ยอดคงเหลือของ BOM เพิ่มในคำสั่งเดียวกัน
      const partName = poLineName(ctx, line);
      const partBody = `${ui.kv([["ของซื้อ", esc(`${materialCode}${partName ? ` · ${partName}` : ""}`)], ...sofar])}
        <div class="rf-grid rf-g2">${ui.field(`ปริมาณที่รับจริง (${esc(partUnit(line.uom))})`, ui.input("qtyKg", { type: "number", step: "any", min: 0, required: true, value: String(left), extra: `title="${esc(qtyTitle)}"` }), { required: true })}</div>${overBox}`;
      return { html: ui.dialog("receivePurchase", `ตรวจสอบรับเข้า · ${po.id}`, `<form novalidate data-rf-form="receivePurchaseLine" data-rf-args='${esc(JSON.stringify({ id: po.id, materialCode }))}' data-rf-success="รับเข้า {result} แล้ว" id="rf-receive-po">${partBody}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-receive-po">รับเข้าคลังวัตถุดิบ (ST)</button>` }), bind };
    }
    const material = data.materials.find((row) => row.code === materialCode);
    const days = Number(material?.shelfLifeDays) || 180;
    // เลขใบสั่งซื้ออยู่ที่หัวเรื่อง · ปริมาณที่สั่งคือค่าตั้งต้นของช่องปริมาณ · คำอธิบายค่าตั้งต้นอยู่ใน title ของช่อง
    const body = `${ui.kv([["วัตถุดิบ", esc(`${materialCode}${material?.name ? ` · ${material.name}` : ""}`)], ...sofar])}
      <div class="rf-grid rf-g2">
        ${ui.field("ปริมาณที่รับจริง (kg)", ui.input("qtyKg", { type: "number", step: "any", min: 0, required: true, value: String(left), extra: `title="${esc(qtyTitle)}"` }), { required: true })}
        ${ui.field("วันหมดอายุ", ui.input("expiry", { type: "date", required: true, value: toInputDate(now + days * DAY), extra: `title="${esc(`ตั้งต้น = วันนี้ + อายุการเก็บ ${days} วัน`)}"` }), { required: true })}
        ${ui.field("ผู้ขาย", ui.input("supplier", { extra: 'title="เว้นว่าง = ใช้เลขใบสั่งซื้อ"' }))}
      </div>${overBox}`;
    const html = ui.dialog("receivePurchase", `ตรวจสอบรับเข้า · ${po.id}`, `<form novalidate data-rf-form="receivePurchaseLine" data-rf-args='${esc(JSON.stringify({ id: po.id, materialCode }))}' data-rf-success="รับเข้าล็อต {result} แล้ว" id="rf-receive-po">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-receive-po">รับเข้าคลังวัตถุดิบ (ST)</button>` });
    return { html, bind };
  };

  // ปิดยอดที่เหลือ (20261128020000): ผู้ขายจะไม่ส่งส่วนที่เหลือ · ส่วนนั้นเลิกนับเป็นสั่งแล้วรอรับ บรรทัดรับเข้าอีกไม่ได้ ไม่แตะสต็อก · ต้องมีเหตุผล
  dialogs.closePurchase = (ctx, { id, materialCode } = {}) => {
    const { data, ui, rules } = ctx;
    const { fmtNum } = rules;
    const po = (data.purchaseOrders ?? []).find((row) => row.id === id);
    const line = po?.lines.find((row) => row.materialCode === materialCode);
    if (!po || !line || po.status !== "ordered" || rules.poLineDone(line)) return null;
    const unit = line.source === "bom" ? partUnit(line.uom) : "kg";
    const name = poLineName(ctx, line);
    const body = `${ui.kv([[line.source === "bom" ? "ของซื้อ" : "วัตถุดิบ", esc(`${materialCode}${name ? ` · ${name}` : ""}`)], ["สั่ง", esc(`${fmtNum(line.qtyKg, 2)} ${unit}`)], ["รับแล้ว", esc(`${fmtNum(rules.poLineReceived(line), 2)} ${unit}`)], ["ปิดยอด (ไม่รับอีก)", esc(`${fmtNum(rules.poLineOpen(line), 2)} ${unit}`)]])}
      ${ui.callout("warn", "ส่วนที่เหลือจะไม่นับเป็นสั่งแล้วรอรับอีก และบรรทัดนี้รับเข้าอีกไม่ได้ ปิดแล้วแก้กลับไม่ได้ ถ้ายังต้องใช้ของ ระบบจะแนะนำให้สั่งซื้อใหม่")}
      ${ui.field("เหตุผล", ui.input("reason", { required: true, placeholder: "เช่น ผู้ขายแจ้งว่าไม่มีของส่งเพิ่ม", extra: 'minlength="3" maxlength="300"' }), { required: true })}`;
    const html = ui.dialog("closePurchase", `ปิดยอดที่เหลือ · ${po.id}`, `<form novalidate data-rf-form="closePurchaseLine" data-rf-args='${esc(JSON.stringify({ id: po.id, materialCode }))}' data-rf-success="ปิดยอดที่เหลือของ {result} แล้ว" id="rf-close-po">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-close-po">ปิดยอดที่เหลือ</button>` });
    return { html };
  };

  // สั่งซื้อวัตถุดิบ — dialog เดียวสามทางเข้า: หลังปล่อยผลิต PI / ปุ่ม "ตรวจวัตถุดิบ" ของ PI (args.woIds: WO ของ PI นั้น คำนวณด้วย rules.chemicalNeeds) และ "สั่งซื้อส่วนที่ขาด" ในใบเบิก (args.rows: ส่วนที่ขาดของใบเบิกนั้น)
  // แต่ละวัตถุดิบ: ต้องใช้ · คงเหลือในคลัง · จองแล้ว · สั่งค้างรับ · ขาด · สต็อกขั้นต่ำ (แก้ได้ บันทึกเข้าวัตถุดิบ) · จำนวนสั่ง (ตั้งต้น = ขาด + สต็อกขั้นต่ำ แก้ได้) · ปุ่ม "สั่งซื้อ" สร้างใบสั่งซื้อหนึ่งใบ บรรทัดละวัตถุดิบที่จำนวนสั่งมากกว่า 0
  // ไม่มีคอลัมน์พร้อมใช้ (= คงเหลือ − จองแล้ว + สั่งค้างรับ) เพราะแต่ละส่วนแสดงอยู่แล้ว · ใบสั่งซื้อยังเก็บ availableKg (ติดลบได้) ตามที่ฐานข้อมูลรับ · args.rows จากใบเบิกเป็นแถวของ rules.chemicalNeeds (ความต้องการ = ของใบเบิกนั้น) จึงได้ตัวเลขชุดเดียวกัน
  dialogs.purchase = (ctx, args = {}) => {
    const { data, now, ui, rules } = ctx;
    const { fmtNum } = rules;
    let rows;
    let skipped = Number(args.skippedJobs) || 0;
    if (Array.isArray(args.rows)) {
      rows = args.rows.map((row) => {
        const material = data.materials.find((item) => item.code === row.materialCode);
        const safetyKg = Math.max(0, Number(row.safetyKg ?? material?.safetyKg) || 0);
        return { ...row, name: row.name ?? material?.name ?? "", safetyKg, orderKg: row.orderKg ?? rules.suggestOrderKg(row.shortageKg, safetyKg) };
      });
    } else {
      // args.draftOrders = WO ชั่วคราวของใบ PI ที่ยังเป็นร่าง (จาก BOM ขั้นตรวจของ): คิดเหมือน WO ที่จะถูกเปิดตอนปล่อยผลิต จึงสั่งเคมีที่ขาดได้ก่อนปล่อย
      const draftOrders = Array.isArray(args.draftOrders) ? args.draftOrders : [];
      // args.reservedDraftOrders = WO ชั่วคราวของใบร่างอื่นที่คำนวณของก่อนใบนี้: นับเป็น WO อื่นที่ยังเปิด (จองเคมีไปก่อน) ไม่ถูกถาม · ไม่ส่ง = เหมือนเดิม
      const reservedDraftOrders = draftOrders.length && Array.isArray(args.reservedDraftOrders) ? args.reservedDraftOrders : [];
      // args.allOpen = ใบสั่งผลิตที่ยังเปิดอยู่ทุกใบ (ปุ่มในแท็บใบสั่งซื้อของหน้าคลัง): ความต้องการรวมของทุกใบเทียบสต็อก
      const woIds = args.allOpen ? data.orders.filter((order) => rules.OPEN_ORDER.includes(order.status)).map((order) => order.id) : args.woIds ?? [];
      const result = rules.chemicalNeeds(draftOrders.length ? { ...data, orders: [...data.orders, ...reservedDraftOrders, ...draftOrders] } : data, [...woIds, ...draftOrders.map((order) => order.id)], now, { remote: ctx.store.isRemote() });
      rows = result.rows;
      skipped += result.skipped.length;
    }
    // ส่วนแยกของสต็อก: ไม่มีค่าแสดง "-" · จองแล้วบอกที่มาใน title
    const stockCell = (value, title = "") => (Number.isFinite(value) ? `<td class="right rf-mono"${title ? ` title="${esc(title)}"` : ""}>${esc(fmtNum(value, 3))}</td>` : '<td class="right muted">-</td>');
    const reservedTitle = (row) => (Number.isFinite(row.requisitionKg) && Number.isFinite(row.otherNeedKg) ? `ใบเบิกเก่าที่ค้างจ่าย ${fmtNum(row.requisitionKg, 3)} + WO อื่นที่ยังไม่ได้เบิก ${fmtNum(row.otherNeedKg, 3)}` : "");
    const readOnly = Boolean(args.readOnly) || !ctx.can("purchase");
    const formArgs = { sourcePi: args.sourcePi ?? "", sourceRequisition: args.sourceRequisition ?? "", note: args.note ?? "" };
    // ของซื้อของ PI (จาก BOM): ความต้องการ = งานของซื้อที่ยังไม่เบิกจ่าย · คงเหลือ/จองแล้ว/สั่งค้างรับ/สต็อกขั้นต่ำ จากคลังของซื้อ · หน่วยตามชิ้น (ใต้ชื่อ) · ใบสั่งซื้อใบเดียวกับเคมี
    const parts = args.parts === false || Array.isArray(args.rows) ? null : ctx.bomPartNeeds?.(args.sourcePi) ?? null;
    const total = rows.length + (parts?.rows ?? []).length;
    // มีทั้งเคมีและของซื้อ = ตารางเดียว (หัวคอลัมน์ไม่ระบุหน่วย หน่วยอยู่ใต้ชื่อของทุกแถว) เพื่อให้แถวที่ต้องสั่งของทั้งสองชนิดอยู่ด้วยกันบนสุด
    const merged = rows.length > 0 && (parts?.rows ?? []).length > 0;
    // แถวเคมีและแถวของซื้อใช้ชื่อช่องเดียวกัน (materialCode[] source[] uom[] ...) ลำดับในฟอร์มคือลำดับแถวในตาราง (ชื่อช่องเรียงตามลำดับ DOM)
    const rowHtml = (cells, row) => {
      const code = esc(row.materialCode);
      const hidden = Object.entries({ materialCode: row.materialCode, source: row.source, uom: row.uom ?? "", needKg: row.needKg, availableKg: row.availableKg, shortageKg: row.shortageKg }).map(([name, value]) => `<input type="hidden" name="${name}[]" value="${esc(String(value))}">`).join("");
      return `<tr data-rf-po-row data-short="${esc(String(row.shortageKg))}"${row.orderKg > 0 ? ' class="rf-po-need"' : ""}><td>${ui.mono(row.materialCode)}<div class="small muted">${esc(row.name)}${row.source === "bom" ? ` · ${esc(partUnit(row.uom))}` : merged ? " · kg" : ""}</div>${hidden}</td>
        ${cells}
        <td>${ui.input("safetyKg[]", { type: "number", step: "any", min: 0, value: String(row.safetyKg), extra: `data-rf-safety aria-label="สต็อกขั้นต่ำ ${code}"${readOnly || !(ctx.user?.st || (row.source === "bom" ? ctx.user?.planner : ctx.can("editMaster"))) ? ' readonly title="สต็อกขั้นต่ำแก้ได้โดยผู้สั่งซื้อ (คลังวัตถุดิบ ST) หรือฝ่ายวางแผน"' : ""}` })}<input type="hidden" name="storedSafetyKg[]" value="${esc(String(row.safetyKg))}"></td>
        <td>${ui.input("qtyKg[]", { type: "number", step: "any", min: 0, value: String(row.orderKg), extra: `data-rf-qty title="ตั้งต้น = ขาด + สต็อกขั้นต่ำ" aria-label="จำนวนสั่ง ${code}"${readOnly ? " readonly" : ""}` })}</td></tr>`;
    };
    const tableRows = rows.map((row) => ({ need: row.orderKg > 0, html: rowHtml(`<td class="right rf-mono">${esc(fmtNum(row.needKg, 3))}</td>${stockCell(row.onHandKg)}${stockCell(row.reservedKg, reservedTitle(row))}${stockCell(row.onOrderKg)}
        <td class="right rf-mono">${row.shortageKg > 0 ? ui.badge("bad", fmtNum(row.shortageKg, 3)) : esc(fmtNum(0, 3))}</td>`, { ...row, source: "rf" }) }));
    const partRows = (parts?.rows ?? []).map((row) => ({ need: row.orderQty > 0, html: rowHtml(`<td class="right rf-mono">${esc(fmtNum(row.needQty, 3))}</td>${stockCell(row.onHandQty)}${stockCell(row.reservedQty, `ใบสั่งผลิตอื่นที่ปล่อยผลิตแล้วและยังไม่ได้เบิกจ่าย${args.draftOrders?.length ? " + ใบร่างที่คำนวณวัตถุดิบก่อนใบนี้" : ""}`)}${stockCell(row.onOrderQty)}
        <td class="right rf-mono">${row.shortage > 0 ? ui.badge("bad", fmtNum(row.shortage, 3)) : esc(fmtNum(0, 3))}</td>`,
      { materialCode: row.itemCode, name: row.name, source: "bom", uom: row.uom, needKg: row.needQty, availableKg: Math.round((row.onHandQty - row.reservedQty + row.onOrderQty) * 1e3) / 1e3, shortageKg: row.shortage, safetyKg: row.safetyQty, orderKg: row.orderQty }) }));
    // สรุปบนสุด: กี่รายการที่ต้องสั่ง (แถวที่ไฮไลต์ ช่องจำนวนสั่งเติมให้แล้ว) หรือไม่มีอะไรต้องสั่ง · ผู้ที่สั่งไม่ได้เห็นว่าใครเป็นผู้สั่ง
    const toOrder = rows.filter((row) => row.orderKg > 0).length + (parts?.rows ?? []).filter((row) => row.orderQty > 0).length;
    const lead = total
      ? ui.callout(toOrder ? "warn" : "good", esc(`${toOrder ? `ต้องสั่ง ${toOrder} รายการ (แถวที่ไฮไลต์)${readOnly ? "" : " ช่องจำนวนสั่งเติมให้แล้ว แก้ได้ก่อนกดสั่งซื้อ"}` : "ไม่มีรายการที่ต้องสั่ง สต็อกรวมของที่สั่งค้างรับพอแล้ว"}${readOnly ? " · สั่งซื้อและรับเข้าโดยคลังวัตถุดิบ (ST) หน้าต่างนี้ดูได้อย่างเดียว" : ""}`))
      : "";
    const notes = `${lead}${skipped ? ui.callout("warn", esc(`ไม่ได้นับ ${skipped} งานที่ยังไม่มี WO หรือไม่มีสูตร`)) : ""}`;
    // ชื่อคอลัมน์เดียวกับตารางขั้น 2 ของหน้าใบสั่งผลิต (modules/bom-hub.js): มีในคลัง · สั่งแล้วรอรับ · ขาดของใบเดียวกับที่นี่คือ "รวมทุกใบขาด" เมื่อเปิดจากใบสั่งผลิต (args.sourcePi)
    // "จองแล้ว" ไม่นับใบร่างเดียวกับ "ใบอื่นต้องใช้" ของขั้น 2 เสมอไป จึงคงชื่อไว้ และ title บอกว่ารวมใบร่างที่คำนวณก่อนเฉพาะเมื่อเปิดจากใบร่าง (args.draftOrders มีค่า)
    const shortLabel = args.sourcePi ? "รวมทุกใบขาด" : "ขาด";
    const shortTitle = "ต้องใช้ − (มีในคลัง − จองแล้ว + สั่งแล้วรอรับ)";
    const draftNote = args.draftOrders?.length ? " + ใบร่างที่คำนวณวัตถุดิบก่อนใบนี้" : "";
    const chemHead = ["วัตถุดิบ", { label: "ต้องใช้ (kg)", className: "right" }, { label: "มีในคลัง (kg)", className: "right", title: "ล็อตที่ใช้ได้ (ไม่หมดอายุ ไม่กักกัน)" }, { label: "จองแล้ว (kg)", className: "right", title: `ใบเบิกเก่าที่ค้างจ่าย + ความต้องการของ WO อื่นที่ยังเปิดอยู่และยังไม่ได้เบิก${draftNote}` }, { label: "สั่งแล้วรอรับ (kg)", className: "right", title: "ใบสั่งซื้อที่ยังไม่ได้รับเข้า" }, { label: `${shortLabel} (kg)`, className: "right", title: shortTitle }, "สต็อกขั้นต่ำ (kg)", "จำนวนสั่ง (kg)"];
    const partHead = ["ของซื้อ (ตามหน่วยของชิ้น)", { label: "ต้องใช้", className: "right" }, { label: "มีในคลัง", className: "right", title: "ยอดคงเหลือในหน้าคลังของซื้อ" }, { label: "จองแล้ว", className: "right", title: `ใบสั่งผลิตอื่นที่ปล่อยผลิตแล้วและยังไม่ได้เบิกจ่าย${draftNote}` },{ label: "สั่งแล้วรอรับ", className: "right", title: "ใบสั่งซื้อที่ยังไม่ได้รับเข้า" }, { label: shortLabel, className: "right", title: shortTitle }, "สต็อกขั้นต่ำ", "จำนวนสั่ง"];
    // หัวตารางรวม: หน่วยของแต่ละแถวอยู่ใต้ชื่อ (kg สำหรับเคมี หน่วยของชิ้นสำหรับของซื้อ) จึงไม่ใส่ (kg) ที่หัวคอลัมน์
    // คำอธิบายหัวคอลัมน์ (title) ใช้ได้กับทั้งเคมีและของซื้อ: ของซื้อนับต่างจากเคมี จึงบอกทั้งสองแบบ
    const bothTitle = (index) => { const chem = chemHead[index]?.title; const part = partHead[index]?.title; return chem && part && chem !== part ? `เคมี: ${chem} · ของซื้อ: ${part}` : chem || part || undefined; };
    const mergedHead = ["วัตถุดิบและของซื้อ", ...chemHead.slice(1).map((head, offset) => { if (typeof head === "string") return head.replace(" (kg)", ""); const title = bothTitle(offset + 1); return { ...head, label: head.label.replace(" (kg)", ""), ...(title ? { title } : {}) }; })];
    // แถวที่ต้องสั่ง (ไฮไลต์) ขึ้นก่อนทั้งหมด แล้วแถวที่เหลือ · ลำดับในแต่ละกลุ่มคงเดิม (เคมีก่อนของซื้อ แต่ละชนิดเรียงตามเดิม) · ลำดับแถวคือลำดับช่อง materialCode[] ที่ส่งไปสร้างใบสั่งซื้อ
    const ordered = (list) => [...list.filter((row) => row.need), ...list.filter((row) => !row.need)].map((row) => row.html);
    const tables = merged
      ? ui.table(mergedHead, ordered([...tableRows, ...partRows]))
      : `${rows.length ? ui.table(chemHead, ordered(tableRows)) : ""}${partRows.length ? ui.table(partHead, ordered(partRows)) : ""}`;
    const body = total
      ? (readOnly
        ? `${notes}<div class="rf-po-view">${tables}</div>`
        : `${notes}<form novalidate data-rf-form="createPurchaseOrder" data-rf-args='${esc(JSON.stringify(formArgs))}' data-rf-success="สั่งซื้อ {result} แล้ว" id="rf-purchase">${tables}</form>`)
      : `${notes}${ui.empty("ไม่มีวัตถุดิบให้ตรวจ (WO ไม่มีสูตร หรือปิด/ยกเลิกแล้ว)")}`;
    const html = ui.dialog("purchase", `${partRows.length ? "สั่งซื้อวัตถุดิบและของซื้อ" : "สั่งซื้อวัตถุดิบ"}${args.sourcePi ? ` · ${args.sourcePi}` : ""}`, body, { wide: true, footer: `${ui.closeButton(readOnly ? "ปิด" : "ยกเลิก")}${total && !readOnly ? '<button class="btn rf-btn" type="submit" form="rf-purchase">สั่งซื้อ</button>' : ""}` });
    // แก้สต็อกขั้นต่ำแล้วจำนวนสั่งตามไปจนกว่าผู้ใช้จะแก้จำนวนสั่งเอง
    const bind = (dialog) => {
      dialog.querySelectorAll("[data-rf-po-row]").forEach((tr) => {
        const short = Number(tr.dataset.short) || 0;
        const safety = tr.querySelector("[data-rf-safety]");
        const qty = tr.querySelector("[data-rf-qty]");
        let touched = false;
        qty.addEventListener("input", () => { touched = true; });
        safety.addEventListener("input", () => { if (!touched) qty.value = String(rules.suggestOrderKg(short, Number(safety.value))); });
      });
    };
    return { html, bind };
  };

  // ---------- แม่พิมพ์และหัวดาย ----------
  const MOLD_KIND = { die: "หัวดายฉีด", mold: "แม่พิมพ์อัด", line: "สายอบต่อเนื่อง" };
  const MOLD_UNIT = { m: "เมตร", pcs: "ชิ้น", shot: "รอบ" };
  pages.molds = (ctx) => {
    const { data, ui, rules } = ctx;
    const { fmtDate, fmtNum } = rules;
    const cards = data.molds.map((mold) => {
      const pct = mold.usageSinceClean / mold.cleanEvery;
      const pmPct = mold.totalUsage / mold.pmLimit;
      const tone = pct >= 1 ? "bad" : pct >= 0.85 ? "warn" : "";
      // อายุสะสมเทียบรอบ PM ใหญ่ใช้เกณฑ์เดียวกับรอบล้าง (85% เตือน · 100% เกิน) และเป็นส่วนหนึ่งของสถานะบนการ์ด
      const pmTone = pmPct >= 1 ? "bad" : pmPct >= 0.85 ? "warn" : "";
      const worst = tone === "bad" || pmTone === "bad" ? "bad" : tone === "warn" || pmTone === "warn" ? "warn" : "";
      const statusText = tone === "bad" ? "เกินรอบล้าง" : pmTone === "bad" ? "เกินรอบ PM" : tone === "warn" ? "ใกล้ถึงรอบล้าง" : pmTone === "warn" ? "ใกล้ถึงรอบ PM" : "ปกติ";
      return ui.card(`<div class="rf-stack">
          <div><strong>${esc(mold.name)}</strong><div class="small muted">${esc(`${MOLD_KIND[mold.kind] ?? mold.kind}${mold.perCycle > 1 ? ` · ${mold.perCycle} ช่อง` : ""}`)}</div></div>
          <div><div class="rf-row rf-between small"><span>ตั้งแต่ทำความสะอาดล่าสุด</span><span>${esc(`${fmtNum(mold.usageSinceClean)} / ${fmtNum(mold.cleanEvery)} ${MOLD_UNIT[mold.unit] ?? mold.unit}`)}</span></div>${ui.progress(mold.usageSinceClean, mold.cleanEvery, tone)}</div>
          <div><div class="rf-row rf-between small"><span>อายุสะสม (PM ใหญ่)</span><span>${esc(`${Math.round(pmPct * 100)}%`)}</span></div>${ui.progress(mold.totalUsage, mold.pmLimit, pmTone)}<div class="small muted">${esc(`${fmtNum(mold.totalUsage)} / ${fmtNum(mold.pmLimit)} ${MOLD_UNIT[mold.unit] ?? mold.unit}`)}</div></div>
          <div class="rf-row rf-between"><span class="small muted">${esc(`ล้างล่าสุด ${fmtDate(mold.lastCleanAt)}`)}</span><div class="rf-row">${ui.openButton("แก้ไข", "moldEdit", { id: mold.id }, { className: "secondary small", ariaLabel: `แก้ไข ${mold.id}` })}${ui.button("บันทึกล้างแล้ว", { action: "cleanMold", args: { id: mold.id }, className: "secondary small", confirmText: `ยืนยันว่าได้ทำความสะอาด ${mold.id} แล้ว?` })}</div></div>
        </div>`, { title: ui.mono(mold.id), actions: ui.badge(worst || "good", statusText) });
    }).join("");
    const html = `${ui.pageHead("แม่พิมพ์และหัวดาย", "ระบบนับรอบการใช้งานจากการบันทึกผลิตจริง แจ้งเตือนเมื่อใกล้ถึงรอบทำความสะอาด และติดตามอายุสะสมเทียบรอบซ่อมบำรุงใหญ่ (PM)", ui.openButton("เพิ่มแม่พิมพ์/หัวดาย", "moldEdit", {}, { className: "" }))}${cards ? `<div class="rf-grid rf-g3">${cards}</div>` : ui.card(ui.empty("ยังไม่มีแม่พิมพ์หรือหัวดาย เพิ่มได้จากปุ่มด้านบน"))}`;
    return { html };
  };

  // เพิ่ม/แก้แม่พิมพ์ หัวดาย สายอบ · รหัสแก้ไม่ได้ · ยอดใช้งานสะสมนับจากการบันทึกผลิตจริงเท่านั้น (ไม่มีช่องให้กรอก)
  dialogs.moldEdit = (ctx, { id = "" } = {}) => {
    const { data, ui } = ctx;
    const mold = data.molds.find((row) => row.id === id) ?? null;
    const body = `<div class="rf-grid rf-g2">
        ${ui.field("รหัส", mold ? `<input class="input rf-input" name="id" value="${esc(mold.id)}" readonly>` : ui.input("id", { required: true, placeholder: "เช่น DIE-DS-02" }), { required: true })}
        ${ui.field("ชื่อ", ui.input("name", { required: true, value: mold?.name ?? "" }), { required: true })}
        ${ui.field("ชนิด", ui.select("kind", Object.entries(MOLD_KIND).map(([value, label]) => ({ value, label })), { value: mold?.kind ?? "die" }), { required: true })}
        ${ui.field("หน่วยนับการใช้งาน", ui.select("unit", Object.entries(MOLD_UNIT).map(([value, label]) => ({ value, label })), { value: mold?.unit ?? "m" }), { hint: "หัวดายและสายอบนับเป็นเมตรหรือชิ้น แม่พิมพ์อัดนับเป็นรอบ", required: true })}
        ${ui.field("จำนวนช่องแม่พิมพ์ต่อรอบ", ui.input("perCycle", { type: "number", step: "1", min: 1, required: true, value: String(mold?.perCycle ?? 1) }), { required: true })}
        ${ui.field("ทำความสะอาดทุก (ตามหน่วยนับ)", ui.input("cleanEvery", { type: "number", step: "any", min: 0, required: true, value: mold ? String(mold.cleanEvery) : "" }), { required: true })}
        ${ui.field("อายุสะสมก่อน PM ใหญ่ (ตามหน่วยนับ)", ui.input("pmLimit", { type: "number", step: "any", min: 0, required: true, value: mold ? String(mold.pmLimit) : "" }), { required: true })}
      </div>`;
    const html = ui.dialog("moldEdit", mold ? `แก้ไข ${mold.id}` : "เพิ่มแม่พิมพ์/หัวดาย", `<form novalidate data-rf-form="saveMold" data-rf-success="บันทึกแม่พิมพ์ {result} แล้ว" id="rf-mold-form">${body}</form>`, { footer: `${ui.closeButton()}<button class="btn rf-btn" type="submit" form="rf-mold-form">บันทึก</button>` });
    return { html };
  };

  // ---------- บันทึกการใช้งาน ----------
  // โหมดฐานข้อมูล: อ่านจาก app_rf_audit (store.loadAudit ดึงเมื่อเปิดหน้าและหลังมีการบันทึก แล้ววาดหน้าใหม่ผ่าน event audit) · การกระทำและจำนวนเป็นสิ่งที่เซิร์ฟเวอร์บันทึกเอง (บรรทัดหลัก)
  // ข้อความที่ผู้บันทึกเขียนเอง (entries) แสดงเป็นหมายเหตุรองใต้รายละเอียด ไม่ใช่ข้อมูลที่ระบบตรวจ · ทุกรายการ (ล็อตวัตถุดิบ ใบเบิก ล็อตผลิต ฯลฯ) อยู่ในฐานข้อมูลและบันทึกที่นี่เหมือนกัน
  const AUDIT_ACTION_LABEL = Object.freeze({
    saveMaterial: "บันทึกวัตถุดิบ", createRecipe: "สร้างสูตรใหม่", saveRecipe: "แก้สูตร / ออกฉบับแก้ไขใหม่", approveRecipe: "อนุมัติสูตร", createOrder: "เปิดใบสั่งผลิต", setOrderStatus: "เปลี่ยนสถานะใบสั่งผลิต",
    receiveMaterial: "รับวัตถุดิบเข้าคลัง", createPurchaseOrder: "สั่งซื้อวัตถุดิบ", receivePurchaseLine: "ตรวจสอบรับเข้าตามใบสั่งซื้อ", closePurchaseLine: "ปิดยอดที่เหลือของใบสั่งซื้อ", cancelPurchaseOrder: "ยกเลิกใบสั่งซื้อ", setMaterialLotStatus: "กักกัน/ปลดกักกันล็อตวัตถุดิบ", createRequisition: "เบิกเคมี (จ่ายทันที)", weighLine: "ชั่งวัตถุดิบ (ใบเก่า)", issueRequisition: "จ่ายทั้งใบเบิก (ใบเก่า)", recordMixing: "บันทึกการผสม", endRest: "ข้ามเวลาบ่ม", returnRequisition: "รับเคมีคืนเข้าล็อตเดิม",
    recordExtrusion: "บันทึกการฉีด", recordCuring: "บันทึกการอบ", recordFinishing: "บันทึกการตกแต่ง/บรรจุ", createTransfer: "ส่งมอบ WIP", receiveTransfer: "รับมอบ WIP", receiveBoxes: "รับกล่องสินค้าเข้าคลังสินค้าสำเร็จรูป (WH)", shipBoxes: "ส่งมอบกล่องสินค้าให้ลูกค้า", reverseBoxReceipt: "ย้อนการรับกล่องเข้าคลังสินค้าสำเร็จรูป (WH)", reverseBoxShip: "ย้อนการส่งมอบกล่องสินค้า",
    addQcRecord: "บันทึกผล QC", createNcr: "เปิด NCR", updateNcr: "บันทึกการแก้ไข/ป้องกัน NCR", closeNcr: "ปิด NCR", cleanMold: "บันทึกล้างแม่พิมพ์", saveMold: "บันทึกแม่พิมพ์/หัวดาย",
    // คลังเคมี ST / RB (20261220010000 · private.rf_client_actions)
    requestChemicals: "ขอเบิกเคมีจาก ST", cancelChemicalRequest: "ยกเลิกใบขอเบิกเคมี", issueChemicals: "จ่ายเคมีให้ RB", closeChemicalRequest: "ปิดยอดใบขอเบิกเคมี", countRbStock: "นับคลังเคมี RB",
    returnChemicals: "คืนเคมีให้ ST", receiveChemicalReturn: "รับเคมีคืนจาก RB", rejectChemicalReturn: "ไม่รับเคมีคืน (กลับคลัง RB)",
    // แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (หัวหน้า RB · batch 1)
    correctLot: "แก้ไขล็อต", cancelLot: "ยกเลิกล็อต", correctTransfer: "แก้ไขใบส่งมอบ WIP", cancelTransfer: "ยกเลิกใบส่งมอบ WIP", cancelRequisition: "ยกเลิกใบเบิก",
  });
  const AUDIT_SECTION_LABEL = Object.freeze({
    chemDocs: "เอกสารคลังเคมี", materials: "วัตถุดิบ", recipes: "สูตร", orders: "ใบสั่งผลิต", materialLots: "ล็อตวัตถุดิบ", requisitions: "ใบเบิก", lots: "ล็อตผลิต", transfers: "ใบส่งมอบ", fgBoxes: "กล่องสินค้า", qcRecords: "ผลตรวจ QC", ncrs: "NCR", molds: "แม่พิมพ์", purchaseOrders: "ใบสั่งซื้อ",
  });
  // "orders +1, recipes +2" (เซิร์ฟเวอร์เขียน) → "ใบสั่งผลิต +1, สูตร +2"
  const auditCounts = (detail) => String(detail ?? "").split(", ").map((part) => part.replace(/^[A-Za-z]+/, (key) => AUDIT_SECTION_LABEL[key] ?? key)).join(", ");
  pages.audit = (ctx) => {
    const { data, ui, rules, store } = ctx;
    store.loadAudit();
    const view = store.audit();
    const remote = store.isRemote();
    const noteOf = (entry) => (entry.entries ?? []).map((note) => `${note.action} ${note.detail}`.trim()).join(" · ");
    const rows = (remote ? view.entries : data.audit).filter((entry) => includes(`${entry.user} ${entry.action} ${remote ? AUDIT_ACTION_LABEL[entry.action] ?? "" : ""} ${entry.detail} ${noteOf(entry)}`, ctx.q)).slice(0, 300)
      .map((entry) => {
        const claimed = remote ? (entry.entries ?? []).map((note) => `${note.action}${note.detail ? ` — ${note.detail}` : ""}`) : [];
        const notes = claimed.length ? `<div class="small muted" title="ข้อความที่ผู้บันทึกเขียนเอง ระบบไม่ได้ตรวจ">ผู้บันทึกระบุ: ${esc(claimed.join(" · "))}</div>` : "";
        return `<tr><td class="nowrap small">${esc(rules.fmtDateTime(entry.at))}</td><td>${esc(entry.user)}</td><td>${esc(remote ? AUDIT_ACTION_LABEL[entry.action] ?? entry.action : entry.action)}</td><td class="rf-mono small">${esc(remote ? auditCounts(entry.detail) : entry.detail)}${notes}</td></tr>`;
      });
    const reload = remote ? `<button class="btn rf-btn secondary" type="button" data-rf-audit-reload title="โหลดบันทึกการใช้งานล่าสุดจากฐานข้อมูล">โหลดใหม่</button>` : "";
    const note = remote && view.status === "error" ? ui.callout("warn", esc(view.error?.message ?? "โหลดบันทึกการใช้งานไม่สำเร็จ")) : "";
    const emptyText = remote && view.status === "loading" ? "กำลังโหลดบันทึกการใช้งาน…" : ctx.q ? "ไม่พบรายการ" : "ยังไม่มีรายการ";
    const html = `${ui.pageHead("บันทึกการใช้งาน (Audit Trail)", remote ? "ทุกการบันทึกข้อมูล RubberFlow ถูกบันทึกพร้อมชื่อผู้ทำและเวลา" : "ทุกการเข้าสู่ระบบและทุกธุรกรรมถูกบันทึกพร้อมชื่อผู้ทำและเวลา", `${searchForm(ctx, "ค้นหาผู้ใช้ การกระทำ หรือรหัส…")}${reload}`)}
      ${note}${ui.card(ui.table(["เวลา", "ผู้ใช้", "การกระทำ", "รายละเอียด"], rows, { emptyText }), { flush: true })}`;
    return { html };
  };
})(typeof window !== "undefined" ? window : globalThis);
