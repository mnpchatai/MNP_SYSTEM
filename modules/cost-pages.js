// หน้าของโมดูลต้นทุนการผลิต #/cost (โหมดทดสอบ · เมนูกลุ่ม "โรงงาน") — โหลดก่อน modules/module-cost.js (ดู index.html) · กฎอยู่ที่ modules/cost-rules.js ข้อมูลที่ modules/cost-data.js
// หน้า: ต้นทุนสูตร (ค่าตั้งต้น · ทุกสูตร revision ที่ใช้งาน ต้นทุนต่อชุดผสม / ต่อ kg) · ?recipe=<รหัสสูตร> (&rev=<revision> &asof=<YYYY-MM-DD> &tab=lots) รายละเอียด: แยกตามขั้น รายการเรียงตามต้นทุน เคมีที่ยังไม่มีราคา และเทียบกับจริงรายล็อตผสม
//       · ?tab=lots สูตรเทียบจริง (ล็อตผสมล่าสุดทุกสูตร) · ?q= ค้นหา · ?n= แสดงเพิ่ม
//       · ?tab=items ต้นทุนต่อชิ้น (ต้นทุนรวมทั้งโครงสร้าง เฟส 4 · ชิ้นที่ผลิตเองรวมเส้นยาง RB) · ?item=<รหัส> (&asof= &tab=tree|orders) รายละเอียดของชิ้น:
//         ยอดรวมต่อชิ้น + ตารางแยกตามแผนก RB → GR → PT → BG → PK (วัตถุดิบ / ค่าแรง / แถบสัดส่วน) · โครงสร้าง (ชิ้นที่ผลิตเองทั้งต้น + รายละเอียดของชิ้นนี้ของเฟส 3) · เทียบใบสั่งผลิต (มาตรฐานเทียบจริง) · กล่องสิ่งที่ขาด
// ค่าแรง (เฟส 2): ทุกสูตรมีค่าแรงต่อชุดผสมคู่กับต้นทุนวัตถุดิบ และยอดรวม · หน้าสูตรมีแท็บ "ค่าแรง" (แยกตามขั้นและสถานี) · อัตราค่าแรงแก้ที่ปุ่ม "อัตราค่าแรง" เวลามาตรฐานแก้ที่ปุ่ม "เวลามาตรฐาน" หรือที่หน้าสูตรยางของ RubberFlow (modules/cost-labour-ui.js)
// เห็นเฉพาะผู้ที่เห็นต้นทุน (canSeeCost: ผู้จัดการทั่วไป · ผู้จัดการโรงงาน · admin · แผนก PP) ในโหมดทดสอบ · ราคาต้นทุนทั้งหมดมาจาก app_rf_cost_data (RF_FORBIDDEN = แสดงว่าไม่มีสิทธิ์) ไม่เก็บลงเครื่อง
// อ่านอย่างเดียว: ราคาตั้งในรายการ "ในคลัง" ของ ST (#/st?tab=stock&price=missing ·แผนก ST และ admin) · ซ่อนเมนู/หน้าเป็นแค่ UX สิทธิ์จริงตัดสินที่ฐานข้อมูล
// app / state / shell / bindShell / renderRoute / renderNotFound / currentRoute เป็น global ของ app.js (อ้างตอนวาดเท่านั้น)
(function registerCostPages(root) {
  const F = root.MNP_FACTORY;
  const esc = (value) => root.escapeHtml(value);
  const attr = (value) => esc(value ?? "");
  const ROUTE = "cost";
  const LABEL = "ต้นทุนการผลิต";
  const ICON = "chart";
  const costRules = () => root.MNP_COST_RULES;
  const costData = () => root.MNP_COST_DATA;
  const dash = '<span class="muted">—</span>';
  const costUrl = (query = {}) => F.routeUrl(ROUTE, query);
  const KEYS = Object.freeze(["recipe", "rev", "asof", "tab", "q", "item"]);

  // เมนูข้าง: ต้นทุนสูตร (หน้าสูตรอยู่ใต้รายการนี้) · สูตรเทียบจริง · ต้นทุนต่อชิ้น (เฟส 3 · หน้าชิ้น ?item= อยู่ใต้รายการนี้)
  const VIEWS = Object.freeze([
    { id: "recipes", label: "ต้นทุนสูตร", icon: "flask", params: {} },
    { id: "lots", label: "สูตรเทียบจริง", icon: "scale", params: { tab: "lots" } },
    { id: "items", label: "ต้นทุนต่อชิ้น", icon: "box", params: { tab: "items" } },
  ]);
  const viewOf = (params) => (params.get("recipe") ? VIEWS[0] : params.get("item") || params.get("tab") === "items" ? VIEWS[2] : params.get("tab") === "lots" ? VIEWS[1] : VIEWS[0]);
  const iconHtml = (name) => root.MNP_UI_ICONS?.icon?.(name) ?? "";
  function subnav(active) {
    if (active !== ROUTE) return "";
    let params = new URLSearchParams();
    try { params = currentRoute().params ?? params; } catch { /* ไม่มี route */ }
    const current = viewOf(params);
    const items = VIEWS.map((item) => `<li><a class="rf-nav-item${item.id === current.id ? " is-active" : ""}" href="${attr(costUrl(item.params))}"${item.id === current.id ? ' aria-current="page"' : ""}><span class="rf-nav-ico" aria-hidden="true"><span class="rf-ico" aria-hidden="true">${iconHtml(item.icon)}</span></span><span class="rf-nav-text">${esc(item.label)}</span></a></li>`).join("");
    return `<div class="nav-sub rf-nav" data-module="cost"><ul class="rf-nav-list">${items}</ul></div>`;
  }

  // ctx ของหน้า: ui · q · params · now · view · factory (หัวหน้า: ไอคอน) · pageUrl (ลิงก์ในหน้าพาตัวกรองที่เปิดอยู่ไปด้วย) — ใช้ตัวผูกกลางของโรงงาน (ค้นหา / ลิงก์) ชุดเดียวกับหน้าแผนก
  function pageCtx(params) {
    const kept = Object.fromEntries(KEYS.map((key) => [key, params.get(key) || null]));
    const view = viewOf(params);
    return { ui: root.MNP_RUBBERFLOW_UI, q: (params.get("q") ?? "").trim().slice(0, 100), params, now: Date.now(), view, factory: { icon: ICON, palette: "cost" }, pageUrl: (extra = {}) => costUrl({ ...kept, ...extra }) };
  }

  // ---------- ส่วนประกอบ ----------
  const rowLink = (ui, text, href) => ui.link(text, href, "rf-mono row-link-main");
  const approx = (partial, text, title = "ยังไม่รวมเคมีที่ไม่มีราคา") => (partial ? `<span title="${attr(title)}">≥ ${esc(text)}</span>` : esc(text));
  // ค่าแรง: ข้อมูลที่โหลดแล้ว (ยังไม่พร้อม = ว่าง: ช่องค่าแรงเป็นขีด ไม่มีป้าย "ยังไม่มีค่าแรง" เพราะยังไม่รู้) · เหตุที่คิดค่าแรงไม่ได้ · ยอดรวมวัตถุดิบ + ค่าแรง (ขาดส่วนใด = ยอดบางส่วน)
  const NO_LABOUR = Object.freeze({ status: "idle", rates: [], standards: [], canSeeRates: false, canWriteRates: false, canWriteStandards: false });
  const labourData = () => { const labour = costData().labour(); return labour.status === "ready" ? labour : { ...NO_LABOUR, status: labour.status }; };
  const LABOUR_REASON = Object.freeze({ noProduct: "สูตรยังไม่มีรหัสสินค้า (เวลามาตรฐานผูกกับรหัสสินค้า)", noStandard: "สินค้านี้ยังไม่มีเวลามาตรฐานที่มีผล", noRate: "ยังไม่มีอัตราค่าแรงของแผนก RB ที่มีผล" });
  const PARTIAL_TOTAL = "ยอดบางส่วน: ยังไม่รวมเคมีที่ไม่มีราคา หรือค่าแรงที่ยังคิดไม่ได้";
  const labourBadge = (ui, labour, pay) => (labour.complete || pay.status !== "ready" ? "" : `<span title="${attr(LABOUR_REASON[labour.reason] ?? "")}">${ui.badge("warn", "ยังไม่มีค่าแรง")}</span>`);
  // โหลดค่าแรงไม่สำเร็จ: บรรทัดเดียวเหนือตาราง พร้อมปุ่มลองอีกครั้ง (โหลดใหม่ทันที ไม่รอให้ข้อมูลเก่า) แทนป้ายในทุกแถว
  const labourRetryLine = (pay) => (pay.status === "error"
    ? `<p class="small muted" role="status">${esc("โหลดข้อมูลค่าแรงไม่สำเร็จ")} <button class="btn rf-btn secondary small" type="button" data-cost-retry="labour">ลองอีกครั้ง</button></p>` : "");
  const totalOf = (cost, labour) => { const total = cost.cost + (labour.cost ?? 0); return { total, perKg: cost.batchKg > 0 ? total / cost.batchKg : null, partial: !cost.complete || !labour.complete }; };
  const nameOf = (data) => { const map = new Map((data.materials ?? []).map((material) => [material.code, material.name ?? ""])); return (code) => map.get(code) ?? ""; };
  const missingBadge = (ui, missing) => (missing.length ? `<span title="${attr(missing.join(", "))}">${ui.badge("warn", `ขาดราคา ${missing.length}`)}</span>` : "");
  const backLink = (href, text) => `<a class="request-back-link" href="${attr(href)}">${esc(text)}</a>`;

  // ---------- ต้นทุนสูตร (รายการ) ----------
  function recipesView(ctx, data) {
    const C = costRules();
    const { ui, q } = ctx;
    const pay = labourData();
    const today = C.bangkokDay(ctx.now);
    const ids = [...new Set(data.recipes.map((recipe) => recipe.id))].sort((a, b) => String(a).localeCompare(String(b)));
    const list = ids.map((id) => C.currentRevision(data.recipes, id)).filter((recipe) => recipe && F.includesText(`${recipe.id} ${recipe.productCode ?? ""}`, q))
      .map((recipe) => { const cost = C.formulaCost(recipe, data.prices, today); return { recipe, cost, labour: C.labourCost(recipe, pay.standards, pay.rates, today, cost.batchKg) }; });
    const { shown, more } = F.limited(ctx, list);
    const rows = shown.map(({ recipe, cost, labour }) => {
      const sum = totalOf(cost, labour);
      const href = costUrl({ recipe: recipe.id });
      const sub = [recipe.productCode ? `${recipe.productCode}` : "", `rev ${recipe.revision}`].filter(Boolean).join(" · ");
      const state = recipe.status === "approved" ? "" : ` ${ui.status(recipe.status)}`;
      return `<tr class="row-link"><td>${rowLink(ui, recipe.id, href)}${state}<div class="small muted">${esc(sub)}</div></td><td class="right rf-mono">${esc(C.fmtWeight(cost.batchKg))}</td><td class="right rf-mono">${approx(!cost.complete, C.fmtBaht(cost.cost))}</td><td class="right rf-mono">${labour.cost === null ? dash : esc(C.fmtBaht(labour.cost))}</td><td class="right rf-mono">${approx(sum.partial, C.fmtBaht(sum.total), PARTIAL_TOTAL)}</td><td class="right rf-mono">${sum.perKg === null ? dash : approx(sum.partial, C.fmtBaht(sum.perKg), PARTIAL_TOTAL)}</td><td>${missingBadge(ui, cost.missing)} ${labourBadge(ui, labour, pay)}</td></tr>`;
    });
    const toolbar = `<div class="rf-row sr-toolbar">${F.searchForm(ctx, "ค้นหารหัสสูตรหรือรหัสสินค้า")}${q ? ui.link("ล้างคำค้น", ctx.pageUrl({ q: null, n: null }), "btn rf-btn secondary small") : ""}${pay.canSeeRates ? ui.openButton("อัตราค่าแรง", "labourRates", {}, { className: "secondary small", title: "อัตราค่าแรง บาท/ชม. ต่อแผนก" }) : ""}</div>`;
    const empty = q ? "ไม่พบสูตรที่ค้นหา" : "ยังไม่มีสูตรในทะเบียน RubberFlow";
    const head = ["สูตร", { label: "น้ำหนักต่อชุดผสม", className: "right" }, { label: "วัตถุดิบ (บาท)", className: "right", title: "ต้นทุนวัตถุดิบต่อชุดผสม" }, { label: "ค่าแรง (บาท)", className: "right", title: "ค่าแรงต่อชุดผสม ตามเวลามาตรฐานของสินค้าและอัตราค่าแรงของแผนก RB" }, { label: "รวมต่อชุดผสม (บาท)", className: "right" }, { label: "รวม/kg (บาท)", className: "right" }, ""];
    return `${F.pageHead(ctx, LABEL)}${toolbar}${labourRetryLine(pay)}${ui.card(`${ui.table(head, rows, { emptyText: empty })}${more}`, { flush: true })}`;
  }

  // ---------- เทียบกับจริง (ตารางล็อตผสม) ----------
  // ผลต่าง = จริง − สูตร: บวก (แพงกว่าสูตร) สีเตือน · ลบ (ถูกกว่า) สีดี · ราคาไม่ครบ = ตัวเลขเป็นยอดบางส่วน (ป้ายเตือน)
  function lotsTable(ctx, data, lots, { showRecipe = false, emptyText }) {
    const C = costRules();
    const { ui } = ctx;
    const { shown, more } = F.limited(ctx, lots);
    const rows = shown.map((lot) => {
      const recipe = C.recipeOfLot(data.recipes, lot);
      const result = C.lotCost(lot, recipe, data.prices);
      const weighed = result.actualKg > 0;
      const sub = [lot.orderId ? `WO ${lot.orderId}` : "", showRecipe && lot.recipeId ? `${lot.recipeId}${lot.recipeRevision !== undefined && lot.recipeRevision !== null ? ` rev ${lot.recipeRevision}` : ""}` : ""].filter(Boolean).join(" · ");
      const partial = !result.complete;
      const diff = result.diff !== null && weighed
        ? `<span class="cost-diff${result.diff > 0.005 ? " is-up" : result.diff < -0.005 ? " is-down" : ""}${partial ? " is-partial" : ""}">${esc(`${result.diff > 0 ? "+" : ""}${C.fmtBaht(result.diff)}`)}</span>${result.diffPct === null ? "" : `<div class="small muted">${esc(`${result.diffPct > 0 ? "+" : ""}${C.fmtBaht(result.diffPct, 1)}%`)}</div>`}`
        : dash;
      const flag = partial ? `<div>${missingBadge(ui, result.missing)}</div>` : "";
      return `<tr><td><span class="rf-mono">${esc(lot.lotNo)}</span><div class="small muted">${esc(sub)}</div></td><td class="nowrap small">${esc(C.fmtDay(lot.createdAt))}</td><td class="right rf-mono">${esc(String(lot.batches ?? ""))}</td><td class="right rf-mono">${result.formula === null ? dash : esc(C.fmtBaht(result.formula))}</td><td class="right rf-mono">${weighed ? approx(partial, C.fmtBaht(result.actual)) : '<span class="muted" title="ยังไม่มียอดที่ชั่งจริง">—</span>'}${flag}</td><td class="right rf-mono">${diff}</td></tr>`;
    });
    const head = ["ล็อตผสม", "วันที่", { label: "ชุดผสม", className: "right" }, { label: "ต้นทุนสูตร (บาท)", className: "right" }, { label: "ต้นทุนจริง (บาท)", className: "right" }, { label: "ผลต่าง (บาท)", className: "right", title: "ต้นทุนจริง − ต้นทุนสูตร · บวก = แพงกว่าสูตร" }];
    return ui.card(`${ui.table(head, rows, { emptyText })}${more}`, { flush: true });
  }
  function lotsView(ctx, data) {
    const { ui, q } = ctx;
    const lots = data.lots.filter((lot) => F.includesText(`${lot.lotNo} ${lot.orderId ?? ""} ${lot.recipeId ?? ""}`, q)).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    const toolbar = `<div class="rf-row sr-toolbar">${F.searchForm(ctx, "ค้นหาล็อต ใบสั่งผลิต หรือรหัสสูตร")}${q ? ui.link("ล้างคำค้น", ctx.pageUrl({ q: null, n: null }), "btn rf-btn secondary small") : ""}</div>`;
    return `${F.pageHead(ctx, ctx.view.label)}${toolbar}${lotsTable(ctx, data, lots, { showRecipe: true, emptyText: q ? "ไม่พบล็อตที่ค้นหา" : "ยังไม่มีล็อตผสม" })}`;
  }

  // ---------- รายละเอียดสูตร ----------
  // ลิงก์ไปรายการที่ยังไม่มีราคาในหน้า "ในคลัง" ของ ST (ราคาอยู่ในรายการคลัง ไม่มีเมนูแยก): เฉพาะผู้ที่เปิดโมดูล ST ได้ (ไม่พาไปหน้า "ไม่พบ") · เปิดไม่ได้ = ข้อความบอกว่าตั้งราคาที่ไหน ไม่มีลิงก์
  function priceLink(ctx) {
    const C = costRules();
    const employee = state.employee;
    if (!C.canSeePrices(employee)) return "";
    if (!F.canOpenDeptModule(employee, "ST", "FACTORY_ST")) return '<p class="small muted">ราคาตั้งที่รายการ "ในคลัง" ของโมดูลคลังวัตถุดิบ (ST)</p>';
    return `<p>${ctx.ui.link(C.canEditPrices(employee) ? "ไปตั้งราคาที่ในคลัง (ST)" : "ดูรายการที่ยังไม่มีราคาที่ในคลัง (ST)", "#/st?tab=stock&price=missing", "btn rf-btn secondary small")}</p>`;
  }
  // ค่าแรงของสูตร: ตารางเดียวแยกตามขั้น (นาทีต่อชุดผสม × จำนวนคน × อัตราของแผนก RB) มีแถวรวมของสถานีผสม (4 ส่วน) ต่อจากขั้นผสม
  // แถว "รวม" มีแค่นาทีและชั่วโมงคน: ค่าแรงรวมอยู่ที่ตัวเลข "ค่าแรงต่อชุดผสม" ด้านบนแล้ว (ไม่ซ้ำ) · คิดไม่ได้ = บอกเหตุและปุ่มไปตั้งค่า
  function labourView(ctx, pay, labour) {
    const C = costRules();
    const { ui } = ctx;
    if (pay.status === "error") return ui.card(ui.empty("โหลดข้อมูลค่าแรงไม่สำเร็จ", '<div class="rf-row"><button class="btn rf-btn secondary" type="button" data-cost-retry="labour">ลองอีกครั้ง</button></div>'));
    if (pay.status !== "ready") return ui.card(ui.empty(pay.status === "forbidden" ? "บัญชีนี้ไม่มีสิทธิ์ดูค่าแรง" : "กำลังโหลดข้อมูลค่าแรง…"));
    const standardButton = labour.productCode && (pay.canWriteStandards || labour.standard) ? ui.openButton(pay.canWriteStandards ? "เวลามาตรฐาน" : "ประวัติเวลามาตรฐาน", "stationStandard", { productCode: labour.productCode }, { className: "secondary small" }) : "";
    const rateButton = pay.canSeeRates ? ui.openButton("อัตราค่าแรง", "labourRates", {}, { className: "secondary small" }) : "";
    const warn = labour.complete ? "" : ui.callout("warn", `<strong>${esc("ยังคิดค่าแรงไม่ได้")}</strong> ${esc(LABOUR_REASON[labour.reason] ?? "")}${labour.reason === "noProduct" ? `<p class="small muted">${esc('กรอกรหัสสินค้าที่ "ค่ามาตรฐานการผสม" ของร่างสูตรในหน้าสูตรยาง (RubberFlow)')}</p>` : ""}`);
    if (!labour.standard) return `${warn}${ui.card(ui.empty("ยังไม่มีเวลามาตรฐานให้แสดง", `<div class="rf-row">${standardButton}${rateButton}</div>`))}`;
    const money = (value) => (value === null ? dash : esc(C.fmtBaht(value)));
    const stepRow = (step) => `<tr><td>${esc(step.label)}</td><td class="right rf-mono">${esc(C.fmtMinutes(step.minutes))}</td><td class="right rf-mono">${esc(C.fmtMinutes(step.workers))}</td><td class="right rf-mono">${esc(C.fmtBaht(step.manHours))}</td><td class="right rf-mono">${money(step.cost)}</td></tr>`;
    // แถวรวมสถานีผสม: ไม่แสดงเมื่อขั้นนอกสถานีผสมเป็น 0 ทุกขั้น (ตัวเลขเท่าแถว "รวม" ทุกช่อง ไม่บอกอะไรเพิ่ม)
    const mixing = labour.steps.some((step) => step.station !== "mixing" && step.minutes > 0) ? labour.stations.find((station) => station.station === "mixing") : null;
    const mixingRow = mixing ? `<tr class="cost-sum"><td title="${attr("ขั้นเตรียมวัตถุดิบ + ขั้น 1–3")}">${esc(`รวมสถานี${mixing.label}`)}</td><td class="right rf-mono">${esc(C.fmtMinutes(mixing.minutes))}</td><td></td><td class="right rf-mono">${esc(C.fmtBaht(mixing.manHours))}</td><td class="right rf-mono">${money(mixing.cost)}</td></tr>` : "";
    const lastMix = labour.steps.reduce((at, step, index) => (step.station === "mixing" ? index : at), -1);
    const rows = labour.steps.flatMap((step, index) => (index === lastMix ? [stepRow(step), mixingRow] : [stepRow(step)])).filter(Boolean);
    rows.push(`<tr class="cost-sum"><td><strong>รวม</strong></td><td class="right rf-mono">${esc(C.fmtMinutes(labour.minutes))}</td><td></td><td class="right rf-mono">${esc(C.fmtBaht(labour.manHours))}</td><td></td></tr>`);
    const head = ["ขั้น", { label: "นาที / ชุดผสม", className: "right" }, { label: "จำนวนคน", className: "right" }, { label: "ชั่วโมงคน", className: "right", title: "นาที ÷ 60 × จำนวนคน" }, { label: "ค่าแรง (บาท)", className: "right" }];
    const rateText = labour.ratePerHour === null ? "" : `<span class="small muted">${esc(`อัตรา RB ${C.fmtBaht(labour.ratePerHour)} บาท/ชม.`)}</span>`;
    const steps = ui.card(`${ui.table(head, rows)}<p class="small muted cost-note">${esc(`เวลามาตรฐานของสินค้า ${labour.productCode} มีผลตั้งแต่ ${C.fmtDay(labour.standard.effectiveFrom)}`)}</p>`, { title: esc("ค่าแรงแยกตามขั้น"), actions: `${rateText}${standardButton}${rateButton}`, flush: true });
    return `${warn}${steps}`;
  }
  function detailView(ctx, data, recipeId) {
    const C = costRules();
    const { ui, params } = ctx;
    const back = backLink(costUrl(), "‹ ต้นทุนสูตร");
    const revisions = C.revisionsOf(data.recipes, recipeId);
    if (!revisions.length) return `${back}${F.pageHead(ctx, LABEL)}${ui.card(ui.empty("ไม่พบสูตรนี้ (อาจถูกลบหรือยังโหลดไม่เสร็จ)"))}`;
    const today = C.bangkokDay(ctx.now);
    const recipe = revisions.find((entry) => String(entry.revision) === params.get("rev")) ?? C.currentRevision(data.recipes, recipeId);
    const asof = C.dayKey(params.get("asof")) || today;
    const cost = C.formulaCost(recipe, data.prices, asof);
    const pay = labourData();
    const labour = C.labourCost(recipe, pay.standards, pay.rates, asof, cost.batchKg);
    const sum = totalOf(cost, labour);
    const nameFor = nameOf(data);
    const partial = !cost.complete;
    const money = (value, part) => `${part ? "≥ " : ""}${C.fmtBaht(value)} บาท`;
    const stats = `<div class="rf-grid rf-g4">${ui.stat({ label: "วัตถุดิบต่อชุดผสม", value: money(cost.cost, partial), tone: partial ? "warn" : "" })}${ui.stat({ label: "ค่าแรงต่อชุดผสม", value: labour.cost === null ? "-" : money(labour.cost, false), tone: labour.complete ? "" : "warn" })}${ui.stat({ label: "รวมต่อชุดผสม", value: money(sum.total, sum.partial), sub: `ชุดผสมละ ${C.fmtWeight(cost.batchKg)}`, tone: sum.partial ? "warn" : "" })}${ui.stat({ label: "รวมต่อ kg", value: sum.perKg === null ? "-" : money(sum.perKg, sum.partial), tone: sum.partial ? "warn" : "" })}</div>`;
    const revisionPick = revisions.length > 1
      ? `<div class="field rf-field sr-filter"><label class="sr-only" for="cost-rev">ฉบับของสูตร</label>${ui.select("rev", revisions.map((entry) => ({ value: String(entry.revision), label: `rev ${entry.revision} · ${ui.statusLabel(entry.status)}` })), { value: String(recipe.revision), id: "cost-rev", extra: `data-cost-filter title="ฉบับของสูตร"` })}</div>` : "";
    const datePick = ui.field("ราคา ณ วันที่", ui.input("asof", { type: "date", value: asof, id: "cost-asof", extra: 'data-cost-filter title="ใช้ราคาที่มีผลในวันนี้"' }), { id: "cost-asof", className: "sr-filter" });
    const toolbar = `<div class="rf-row sr-toolbar">${revisionPick}${datePick}</div>`;
    const missing = partial
      ? ui.callout("warn", `<strong>${esc(`ยังไม่มีราคา ${cost.missing.length} รายการ`)}</strong> ${esc("ต้นทุนข้างบนเป็นยอดบางส่วน ยังไม่รวมรายการเหล่านี้")}<ul class="cost-missing">${cost.missing.map((code) => `<li>${ui.badge("warn", nameFor(code) ? `${code} · ${nameFor(code)}` : code)}</li>`).join("")}</ul>${priceLink(ctx)}`)
      : "";
    const tab = ["lots", "labour"].includes(params.get("tab")) ? params.get("tab") : "cost";
    const lotCount = data.lots.filter((lot) => lot.recipeId === recipeId).length;
    const tabs = ui.tabs([{ id: "cost", label: "วัตถุดิบแยกตามขั้น" }, { id: "labour", label: "ค่าแรง" }, { id: "lots", label: `เทียบกับจริง${lotCount ? ` (${lotCount})` : ""}` }], tab, (id) => ctx.pageUrl({ tab: id === "cost" ? null : id, n: null }));
    let body;
    if (tab === "lots") {
      const lots = data.lots.filter((lot) => lot.recipeId === recipeId).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
      body = lotsTable(ctx, data, lots, { emptyText: "ยังไม่มีล็อตผสมของสูตรนี้" });
    } else if (tab === "labour") {
      body = labourView(ctx, pay, labour);
    } else {
      // ค่าแรงโหลดไม่สำเร็จ: บรรทัดเดียวพร้อมลองอีกครั้งเหนือตารางวัตถุดิบ (ช่อง "ค่าแรงต่อชุดผสม" ข้างบนเป็นขีด) · แท็บค่าแรงมีปุ่มของตัวเอง
      body = labourRetryLine(pay);
      const head = ["วัตถุดิบ", { label: "น้ำหนักต่อชุดผสม", className: "right" }, { label: "ราคา (บาท/kg)", className: "right" }, { label: "ต้นทุน (บาท)", className: "right" }, { label: "สัดส่วน", className: "right" }];
      body += cost.parts.map((part) => {
        const rows = part.lines.map((line) => {
          const name = nameFor(line.materialCode);
          const used = line.kg > 0;
          const price = line.pricePerKg === null ? (used ? ui.badge("warn", "ยังไม่มีราคา") : dash) : `<span class="rf-mono">${esc(C.fmtPrice(line.pricePerKg))}</span>`;
          const share = line.share === null ? dash : `<div class="cost-share"><span class="rf-mono">${esc(`${C.fmtBaht(line.share * 100, 1)}%`)}</span>${ui.progress(line.share * 100, 100)}</div>`;
          return `<tr><td>${ui.mono(line.materialCode)}${name ? `<div class="small muted">${esc(name)}</div>` : ""}</td><td class="right rf-mono">${used ? esc(C.fmtWeight(line.kg, line.unit)) : '<span class="muted" title="มีในสูตรแต่ไม่ได้ใช้">0</span>'}</td><td class="right">${price}</td><td class="right rf-mono">${used ? (line.cost === null ? dash : esc(C.fmtBaht(line.cost))) : '<span class="muted">0.00</span>'}</td><td class="right">${share}</td></tr>`;
        });
        const sums = `<span class="rf-mono">${esc(C.fmtWeight(part.kg))}</span><span class="rf-mono">${esc(`${C.fmtBaht(part.cost)} บาท`)}</span>`;
        return ui.card(ui.table(head, rows), { title: esc(part.label), actions: sums, flush: true });
      }).join("") || ui.card(ui.empty("สูตรนี้ไม่มีรายการวัตถุดิบ"));
    }
    const title = recipe.productCode ? `${recipe.id} · ${recipe.productCode}` : String(recipe.id);
    return `${back}${F.pageHead(ctx, title)}${toolbar}${stats}${missing}${tabs}${body}`;
  }

  // ---------- ต้นทุนต่อชิ้น (เฟส 3 + ต้นทุนรวมเฟส 4) ----------
  // ข้อมูล BOM มาจาก store ของ BOM ที่หน้าอื่นใช้ (window.MNP_BOM.store · ผู้เห็นต้นทุนอ่าน BOM ได้) · ราคา = app_rf_cost_data · อัตรา / เวลามาตรฐาน = ตัวโหลดค่าแรง
  // ชิ้นที่แสดง = ชิ้นงานที่ใช้อยู่ที่ผลิตเอง รวมเส้นยาง RB (C.hasRollup: ไม่ใช่ของซื้อหรือสูตรยาง) · ยอด = ต้นทุนรวมทั้งโครงสร้าง (C.itemRollup) ไม่รวมของเสีย ราคาขาย และค่าโสหุ้ย
  const bomStore = () => root.MNP_BOM?.store ?? null;
  const bomRules = () => root.MNP_BOM_RULES;
  // ชุดข้อมูลของชิ้นงานที่ itemCost / itemRollup ใช้ (ตั้งค่าเป้าของ GR / PT / BG / PK · BOM ที่อนุมัติ · ชิ้นงานตามรหัส · สูตรยาง)
  function itemInputs(bom) {
    const R = bomRules();
    const byCode = new Map((bom.items ?? []).map((item) => [item.code, item]));
    const approved = new Map((bom.boms ?? []).filter((entry) => entry.status === "approved").map((entry) => [entry.itemCode, entry]));
    const configs = (R?.STEP_DEPTS ?? ["GR", "PT", "BG", "PK"]).map((dept) => R?.grConfig?.(bom, dept) ?? { dept, steps: [], targets: [] });
    return { byCode, approved, configs, compounds: bom.compounds ?? [], itemOf: (code) => byCode.get(code) ?? null, bomOf: (code) => approved.get(code) ?? null };
  }
  // ต้นทุนรวมของชิ้น ณ วัน date · memo = Map ใช้ร่วมทุกแถวของหน้า (ลูกที่ซ้ำกันคิดครั้งเดียว)
  const rollupOf = (code, inputs, data, pay, date, memo) => costRules().itemRollup(code, {
    itemOf: inputs.itemOf, bomOf: inputs.bomOf, configs: inputs.configs, compounds: inputs.compounds, prices: data.prices, rates: pay.rates, standards: pay.standards, recipes: data.recipes, date, memo,
  });
  const perPiece = (value) => esc(costRules().fmtPrice(value));
  const ITEM_PARTIAL = "ยอดบางส่วน: ยังไม่รวมส่วนที่ขาดข้อมูล (ราคา อัตราค่าแรง เป้า หรือโครงสร้าง)";
  const deptName = (dept) => (dept ? bomRules()?.DEPT_LABEL?.[dept] ?? dept : "ไม่ระบุแผนก");
  const uomOf = (uom) => bomRules()?.uomLabel?.(uom) ?? uom ?? "";
  const SCRAP_NOTE = () => (costRules().COUNT_SCRAP_ALLOWANCE ? " รวมเผื่อเสีย" : "");
  // ชนิดของสิ่งที่ขาด → กลุ่มของป้ายเตือน / กล่องเตือน
  const PRICE_GAPS = Object.freeze(["chemPrice", "partPrice"]);
  const STRUCTURE_GAPS = Object.freeze(["noBom", "noCompound", "noRecipeLink", "recipeNotFound", "noKg", "recipeEmpty", "cycle", "unknownItem"]);
  const STANDARD_GAPS = Object.freeze(["noProduct", "noStandard"]);
  // ข้อความของสิ่งที่ขาดด้านโครงสร้าง / เวลามาตรฐาน (ชิ้นเดียว)
  const gapText = (row) => ({
    noBom: () => `${row.code} ยังไม่มี BOM ที่อนุมัติ`, noCompound: () => `${row.code} ยังไม่ได้ระบุสูตรยาง (คอมปาวด์)`,
    noRecipeLink: () => `สูตรยาง ${row.compound} ยังไม่ผูกกับสูตรของ RubberFlow`, recipeNotFound: () => `ไม่พบสูตร ${row.recipeId} ที่สูตรยาง ${row.compound} ผูกไว้`,
    noKg: () => `${row.code} ยังไม่มีน้ำหนักต่อหน่วย (กก./เส้น)`, recipeEmpty: () => `สูตร ${row.recipeId} ไม่มีรายการวัตถุดิบ`,
    cycle: () => `โครงสร้างวนกลับมาที่ ${row.code}`, unknownItem: () => `ไม่พบ ${row.code} ในทะเบียน BOM`,
    noProduct: () => `สูตร ${row.recipeId} ยังไม่มีรหัสสินค้า (เวลามาตรฐานผูกกับรหัสสินค้า)`, noStandard: () => `สินค้า ${row.productCode} (สูตร ${row.recipeId}) ยังไม่มีเวลามาตรฐานของ RB ที่มีผล`,
  }[row.type]?.() ?? String(row.type));
  // ป้ายเตือนของชิ้นในรายการ (รายละเอียดใน title): ขาดราคา n · ยังไม่มีเป้า · ยังไม่มีอัตราค่าแรง · ข้อมูลไม่ครบ n (โครงสร้าง / เวลามาตรฐาน)
  function itemBadges(ui, rollup) {
    const of = (types) => rollup.missing.filter((row) => types.includes(row.type));
    const prices = of(PRICE_GAPS);
    const targets = of(["noTarget"]);
    const rates = [...new Set(of(["noRate"]).map((row) => row.dept))];
    const others = of([...STRUCTURE_GAPS, ...STANDARD_GAPS]);
    const targetText = [...new Set(targets.map((row) => row.dept))].map((dept) => `แผนก ${dept} ยังไม่ได้ตั้งเป้าชิ้น/ชม. ของ ${targets.filter((row) => row.dept === dept).map((row) => row.code).join(", ")}`).join(" · ");
    return [
      missingBadge(ui, [...new Set(prices.map((row) => row.code))]),
      targets.length ? `<span title="${attr(targetText)}">${ui.badge("warn", "ยังไม่มีเป้า")}</span>` : "",
      rates.length ? `<span title="${attr(`ยังไม่มีอัตราค่าแรงที่มีผลของแผนก ${rates.join(", ")}`)}">${ui.badge("warn", "ยังไม่มีอัตราค่าแรง")}</span>` : "",
      others.length ? `<span title="${attr(others.map(gapText).join(" · "))}">${ui.badge("warn", `ข้อมูลไม่ครบ ${others.length}`)}</span>` : "",
    ].filter(Boolean).join(" ");
  }
  function itemsView(ctx, data, bom, pay) {
    const C = costRules();
    const { ui, q } = ctx;
    const today = C.bangkokDay(ctx.now);
    const inputs = itemInputs(bom);
    const list = (bom.items ?? []).filter((item) => item.active !== false && C.hasRollup(item) && F.includesText(`${item.code} ${item.name ?? ""}`, q))
      .sort((a, b) => String(a.code).localeCompare(String(b.code)));
    // คิดต้นทุนเฉพาะแถวที่แสดง (ทะเบียนจริงมีหลายพันรหัส) · ลูกที่ใช้ร่วมกันคิดครั้งเดียว (memo)
    const { shown, more } = F.limited(ctx, list);
    const memo = new Map();
    const rows = shown.map((item) => {
      const rollup = rollupOf(item.code, inputs, data, pay, today, memo);
      const sub = [item.name ?? "", item.ownerDept ? deptName(item.ownerDept) : ""].filter(Boolean).join(" · ");
      return `<tr class="row-link"><td>${rowLink(ui, item.code, costUrl({ item: item.code }))}<div class="small muted">${esc(sub)}</div></td><td class="right rf-mono">${approx(rollup.partial, C.fmtPrice(rollup.total), ITEM_PARTIAL)}</td><td>${itemBadges(ui, rollup)}</td></tr>`;
    });
    const toolbar = `<div class="rf-row sr-toolbar">${F.searchForm(ctx, "ค้นหารหัสหรือชื่อชิ้นงาน")}${q ? ui.link("ล้างคำค้น", ctx.pageUrl({ q: null, n: null }), "btn rf-btn secondary small") : ""}${pay.canSeeRates ? ui.openButton("อัตราค่าแรง", "labourRates", {}, { className: "secondary small", title: "อัตราค่าแรง บาท/ชม. ต่อแผนก" }) : ""}</div>`;
    const head = ["ชิ้นงาน", { label: "รวมต่อชิ้น (บาท)", className: "right", title: "ต่อ 1 หน่วยของชิ้นงาน รวมชิ้นที่ผลิตเองข้างใต้ทั้งโครงสร้าง (วัตถุดิบ + ค่าแรง RB GR PT BG PK) ไม่รวมของเสีย ราคาขาย และค่าโสหุ้ย" }, ""];
    const empty = q ? "ไม่พบชิ้นงานที่ค้นหา" : "ยังไม่มีชิ้นงานที่ผลิตเองในทะเบียน BOM";
    return `${F.pageHead(ctx, ctx.view.label)}${toolbar}${ui.card(`${ui.table(head, rows, { emptyText: empty })}${more}`, { flush: true })}`;
  }
  // สิ่งที่ขาดของต้นทุนรวม: กล่องเตือนกล่องเดียว แยกตามชนิด พร้อมที่แก้ · ราคา = ลิงก์ในคลังของ ST (priceLink) · อัตรา = ปุ่ม "อัตราค่าแรง"
  //   เป้า = หน้าตั้งค่าของแผนกนั้น (เปิดได้เฉพาะผู้ที่เปิดโมดูลแผนกได้ ไม่งั้นบอกเป็นข้อความ) · เวลามาตรฐาน = ปุ่ม "เวลามาตรฐาน" · โครงสร้าง = ข้อความบอกว่าแก้ที่ไหน
  function rollupCallout(ctx, rollup, pay, data, inputs) {
    const { ui } = ctx;
    if (!rollup.missing.length) return "";
    const employee = state.employee;
    const of = (types) => rollup.missing.filter((row) => types.includes(row.type));
    const chemName = nameOf(data);
    const nameFor = (row) => (row.type === "chemPrice" ? chemName(row.code) : inputs.itemOf(row.code)?.name ?? "");
    const parts = [];
    const prices = of(PRICE_GAPS);
    if (prices.length) {
      const items = prices.map((row) => { const name = nameFor(row); const where = row.type === "chemPrice" ? `เคมีของสูตร ${row.recipeId}` : `ของซื้อของ ${row.consumer}`; return `<li><span title="${attr(where)}">${ui.badge("warn", name ? `${row.code} · ${name}` : row.code)}</span></li>`; });
      parts.push(`<div><strong>${esc(`ยังไม่มีราคา ${prices.length} รายการ`)}</strong><ul class="cost-missing">${items.join("")}</ul>${priceLink(ctx)}</div>`);
    }
    const rates = [...new Set(of(["noRate"]).map((row) => row.dept))];
    if (rates.length) {
      const fix = pay.canSeeRates ? `<p>${ui.openButton("อัตราค่าแรง", "labourRates", {}, { className: "secondary small" })}</p>` : "";
      parts.push(`<div><strong>${esc(`ยังไม่มีอัตราค่าแรงของแผนก ${rates.join(", ")} ที่มีผล ณ วันที่เลือก`)}</strong>${fix}</div>`);
    }
    const targets = of(["noTarget"]);
    for (const dept of [...new Set(targets.map((row) => row.dept))]) {
      const route = F.deptLink(employee, dept);
      const fix = route ? ui.link(`ไปตั้งเป้าที่ ${dept}`, `${route}?tab=settings`, "btn rf-btn secondary small") : `<span class="small muted">${esc(`ตั้งที่ "ตั้งค่าขั้นตอนและเป้า" ของโมดูลแผนก ${dept} (หัวหน้าแผนก ${dept} หรือฝ่ายวางแผน)`)}</span>`;
      const codes = targets.filter((row) => row.dept === dept).map((row) => `<li>${ui.badge("warn", row.code)}</li>`).join("");
      parts.push(`<div><strong>${esc(`แผนก ${dept} ยังไม่มีเป้าของชิ้นนี้`)}</strong><ul class="cost-missing">${codes}</ul><p>${fix}</p></div>`);
    }
    const standards = of(STANDARD_GAPS);
    if (standards.length) {
      const buttons = standards.filter((row) => row.type === "noStandard" && pay.canWriteStandards).map((row) => ui.openButton(`เวลามาตรฐาน ${row.productCode}`, "stationStandard", { productCode: row.productCode }, { className: "secondary small" })).join("");
      const hint = standards.some((row) => row.type === "noProduct") ? `<p class="small muted">${esc('กรอกรหัสสินค้าที่ "ค่ามาตรฐานการผสม" ของร่างสูตรในหน้าสูตรยาง (RubberFlow)')}</p>` : "";
      parts.push(`<div><strong>${esc("ค่าแรง RB ยังคิดไม่ได้")}</strong><ul class="cost-gap-list">${standards.map((row) => `<li>${esc(gapText(row))}</li>`).join("")}</ul>${hint}${buttons ? `<div class="rf-row">${buttons}</div>` : ""}</div>`);
    }
    const structure = of(STRUCTURE_GAPS);
    if (structure.length) {
      parts.push(`<div><strong>${esc("ข้อมูลในทะเบียน BOM ยังไม่ครบ")}</strong><ul class="cost-gap-list">${structure.map((row) => `<li>${esc(gapText(row))}</li>`).join("")}</ul><p class="small muted">${esc("แก้ที่ทะเบียนชิ้นงาน / สูตรยาง / BOM ของโมดูล BOM (ฝ่ายวางแผน)")}</p></div>`);
    }
    return ui.callout("warn", `<strong>${esc("ยอดบางส่วน")}</strong> ${esc("ยังไม่รวมส่วนที่ขาดข้อมูลต่อไปนี้")}<div class="cost-gaps">${parts.join("")}</div>`);
  }
  // ตารางแยกตามแผนก (แถวตามเส้นทางผลิต): วัตถุดิบ · ค่าแรง · รวม · แถบสัดส่วนของรวม (สีเข้ม = วัตถุดิบ สีอ่อน = ค่าแรง · ตัวเลขอยู่ใน title)
  function deptTable(ctx, rollup) {
    const C = costRules();
    const { ui } = ctx;
    const pct = (value) => C.round(rollup.total > 0 ? (Math.max(0, value) / rollup.total) * 100 : 0, 2);
    const rows = rollup.depts.map((row) => {
      const text = `${deptName(row.dept)}: วัตถุดิบ ${C.fmtPrice(row.material)} บาท · ค่าแรง ${C.fmtPrice(row.labour)} บาท · ${C.fmtBaht(pct(row.total), 1)}% ของรวม`;
      const bar = `<div class="cost-split" role="img" aria-label="${attr(text)}" title="${attr(text)}"><span class="is-material" style="width:${pct(row.material)}%"></span><span class="is-labour" style="width:${pct(row.labour)}%"></span></div>`;
      return `<tr><td>${esc(deptName(row.dept))}</td><td class="right rf-mono">${approx(row.materialPartial, C.fmtPrice(row.material), ITEM_PARTIAL)}</td><td class="right rf-mono">${approx(row.labourPartial, C.fmtPrice(row.labour), ITEM_PARTIAL)}</td><td class="right rf-mono">${approx(row.partial, C.fmtPrice(row.total), ITEM_PARTIAL)}</td><td class="cost-split-cell">${bar}</td></tr>`;
    });
    const head = ["แผนก", { label: "วัตถุดิบ (บาท)", className: "right", title: `ของซื้อของชิ้นที่แผนกนี้เป็นเจ้าของ (แถว PK = บรรจุภัณฑ์) · แถว RB = คอมปาวด์ยาง${SCRAP_NOTE()}` }, { label: "ค่าแรง (บาท)", className: "right", title: "GR PT BG PK = อัตรา × จำนวนคน ÷ เป้าชิ้น/ชม. · RB = เวลามาตรฐานต่อชุดผสม" }, { label: "รวม (บาท)", className: "right" }, { label: "สัดส่วน", title: "สัดส่วนของรวม · สีเข้ม = วัตถุดิบ สีอ่อน = ค่าแรง" }];
    return ui.card(ui.table(head, rows, { emptyText: "ยังไม่มีต้นทุนของชิ้นนี้" }), { flush: true });
  }
  // โครงสร้าง: ชิ้นที่ผลิตเองทั้งต้น (ย่อหน้าตามชั้น) จำนวนต่อชิ้น และต้นทุนของชิ้นนั้นต่อ 1 หน่วยของชิ้นนี้ · ลูกที่ผลิตเองลิงก์ไปหน้าของตัวเอง · ของซื้อรวมอยู่ในวัตถุดิบของชิ้นที่ใช้
  function treeTable(ctx, rollup) {
    const C = costRules();
    const { ui } = ctx;
    const rows = rollup.nodes.map((node) => {
      const depth = Math.max(0, Math.min(12, Number(node.depth) || 0));
      const name = node.depth > 0 && node.kind && C.hasRollup({ kind: node.kind }) ? ui.link(node.code, costUrl({ item: node.code }), "rf-mono") : ui.mono(node.code);
      const sub = node.kind === null ? "ไม่พบในทะเบียน" : node.name;
      return `<tr><td class="cost-tree-cell" style="--cost-depth:${depth}">${name}${sub ? `<div class="small muted">${esc(sub)}</div>` : ""}</td><td>${esc(node.dept || "-")}</td><td class="right rf-mono nowrap">${esc(`${C.fmtQtyPer(node.qty)} ${uomOf(node.uom)}`.trim())}</td><td class="right rf-mono">${approx(node.partial, C.fmtPrice(node.labour), ITEM_PARTIAL)}</td><td class="right rf-mono">${approx(node.partial, C.fmtPrice(node.material), ITEM_PARTIAL)}</td></tr>`;
    });
    const head = ["ชิ้นงาน", "แผนก", { label: "จำนวนต่อชิ้น", className: "right", title: `ปริมาณต่อ 1 หน่วยของชิ้นนี้ ตามบรรทัด BOM${SCRAP_NOTE()}` }, { label: "ค่าแรง (บาท)", className: "right", title: "ค่าแรงที่ชิ้นนั้น ต่อ 1 หน่วยของชิ้นนี้" }, { label: "วัตถุดิบ (บาท)", className: "right", title: "ของซื้อที่ชิ้นนั้นใช้ (เส้นยาง = คอมปาวด์) ต่อ 1 หน่วยของชิ้นนี้" }];
    return ui.card(ui.table(head, rows), { title: esc("โครงสร้าง"), flush: true });
  }
  // รายละเอียดของชิ้นนี้เอง (เฟส 3): ค่าแรงแยกตามขั้น (อัตราของแผนกแสดงครั้งเดียวที่หัวการ์ด) และของซื้อในบรรทัด BOM · เส้นยาง = สูตรยางที่ใช้และต้นทุนต่อ kg
  function ownCards(ctx, rollup, inputs) {
    const C = costRules();
    const { ui } = ctx;
    const cost = rollup.own;
    const item = rollup.item;
    if (!cost) return "";
    const out = [];
    if (rollup.rb) {
      const rb = rollup.rb;
      const recipe = rb.recipe ? `${ui.link(rb.recipe.id, costUrl({ recipe: rb.recipe.id }), "rf-mono")} <span class="small muted">${esc(`rev ${rb.recipe.revision}`)}</span>` : dash;
      const kgOf = (value) => (value === null || value === undefined ? dash : `${perPiece(value)}`);
      const rows = [
        `<tr><th scope="row">${esc("สูตรยาง (คอมปาวด์)")}</th><td>${rb.compound ? ui.mono(rb.compound) : dash} · ${recipe}</td></tr>`,
        `<tr><th scope="row">${esc(`น้ำหนักต่อ 1 ${uomOf(item.uom)}`)}</th><td class="rf-mono">${rb.kgPerUnit === null ? dash : esc(C.fmtWeight(rb.kgPerUnit))}</td></tr>`,
        `<tr><th scope="row">${esc("วัตถุดิบต่อ kg (บาท)")}</th><td class="rf-mono">${kgOf(rb.formula?.costPerKg)}</td></tr>`,
        `<tr><th scope="row">${esc("ค่าแรงต่อ kg (บาท)")}</th><td class="rf-mono">${kgOf(rb.labourDetail?.costPerKg)}</td></tr>`,
      ];
      out.push(ui.card(`<table class="table rf-table cost-facts"><tbody>${rows.join("")}</tbody></table>`, { title: esc("คอมปาวด์ยาง"), flush: true }));
    }
    if (cost.labour.steps.length || !rollup.rb) {
      const stepRows = cost.labour.steps.map((step) => `<tr><td>${esc(`${step.dept} · ${step.stepName}`)}</td><td class="right rf-mono">${esc(C.fmtPerHour(step.perHour))}</td><td class="right rf-mono">${esc(String(step.people))}</td><td class="right rf-mono">${esc(C.fmtMinutes(step.minutes))}</td><td class="right rf-mono">${step.cost === null ? dash : perPiece(step.cost)}</td></tr>`);
      const rateText = cost.labour.depts.filter((row) => row.ratePerHour !== null).map((row) => `อัตรา ${row.dept} ${C.fmtBaht(row.ratePerHour)} บาท/ชม.`).join(" · ");
      const labourHead = ["แผนก · ขั้น", { label: "เป้าชิ้น/ชม.", className: "right" }, { label: "จำนวนคน", className: "right" }, { label: "นาที/ชิ้น", className: "right", title: "60 ÷ เป้าชิ้น/ชม." }, { label: "ค่าแรง/ชิ้น (บาท)", className: "right", title: "อัตราของแผนก × จำนวนคน ÷ เป้าชิ้น/ชม." }];
      out.push(ui.card(ui.table(labourHead, stepRows, { emptyText: "ยังไม่มีเป้าของชิ้นนี้ในแผนกใด" }), { title: esc(`ค่าแรงแยกตามขั้นของ ${item.code}`), actions: rateText ? `<span class="small muted">${esc(rateText)}</span>` : "", flush: true }));
    }
    const hasBom = inputs.approved.has(item.code);
    if (cost.materials.lines.length || !rollup.rb) {
      const lineRows = cost.materials.lines.map((line) => {
        const scrap = C.COUNT_SCRAP_ALLOWANCE && line.scrapPct ? `<div class="small muted">${esc(`${C.fmtQtyPer(line.qty)} + เผื่อเสีย ${C.fmtQtyPer(line.scrapPct)}%`)}</div>` : "";
        const price = line.unitPrice === null ? ui.badge("warn", "ยังไม่มีราคา") : `<span class="rf-mono">${esc(C.fmtPrice(line.unitPrice))}</span>`;
        return `<tr><td>${ui.mono(line.childCode)}${line.name ? `<div class="small muted">${esc(line.name)}</div>` : ""}</td><td class="right rf-mono">${esc(`${C.fmtQtyPer(line.factor)} ${uomOf(line.uom)}`)}${scrap}</td><td class="right">${price}</td><td class="right rf-mono">${line.cost === null ? dash : perPiece(line.cost)}</td></tr>`;
      });
      out.push(ui.card(ui.table(["ของซื้อ", { label: "จำนวนต่อชิ้น", className: "right", title: `ปริมาณในบรรทัด BOM${SCRAP_NOTE()}` }, { label: "ราคา/หน่วย (บาท)", className: "right" }, { label: "ต้นทุน (บาท)", className: "right" }], lineRows, { emptyText: hasBom ? "BOM ของชิ้นนี้ไม่มีของซื้อ" : "ชิ้นนี้ยังไม่มี BOM ที่อนุมัติ" }), { title: esc(`ของซื้อของ ${item.code}`), flush: true }));
    }
    return out.join("");
  }
  // เทียบใบสั่งผลิต: ใหม่ก่อน · จริงต่อชิ้น (≈ = บางแผนกหรือบางขั้นยังไม่มีบันทึก ใช้มาตรฐานแทน หรือเคมีในล็อตผสมยังไม่มีราคา · รายละเอียดต่อแผนกใน title) · ผลต่างจากรวมต่อชิ้นด้านบน · ป้ายเมื่อแพงกว่ามาตรฐานเกินเกณฑ์ บอกแผนกที่ทำให้สูงที่สุด
  // orderList = C.ordersOfItem ของชิ้นนี้ (ตัวเลขในแท็บ) · คิดต้นทุนจริงเฉพาะใบที่แสดง (F.limited)
  function ordersTable(ctx, rollup, orderList, sources) {
    const C = costRules();
    const { ui } = ctx;
    const item = rollup.item;
    const { shown: shownOrders, more } = F.limited(ctx, orderList);
    const shown = shownOrders.length ? C.orderCosts(rollup, { ...sources, orders: shownOrders.map((entry) => entry.order) }) : [];
    const sourceText = { records: "จากบันทึกรายวัน", lots: "วัตถุดิบจากล็อตผสม ค่าแรงตามมาตรฐาน", standard: "ตามมาตรฐาน" };
    const deptNote = (dept) => {
      if (dept.actual === null) return `${C.fmtPrice(dept.standard)} (ยังไม่มีบันทึก ใช้มาตรฐาน)`;
      const notes = [sourceText[dept.source] ?? ""];
      if (dept.source === "records" && dept.estimated) notes.push("บางขั้นยังไม่มีบันทึก ใช้มาตรฐาน");
      if (dept.missing?.length) notes.push(`ยังไม่รวมเคมีที่ไม่มีราคา ${dept.missing.join(", ")}`);
      return `${C.fmtPrice(dept.actual)} (${notes.filter(Boolean).join(" · ")})`;
    };
    const rows = shown.map((row) => {
      const breakdown = row.depts.map((dept) => `${dept.dept} ${deptNote(dept)}`).join(" · ");
      const estimated = row.estimatedDepts.length > 0;
      const actual = row.hasActual
        ? `<span title="${attr(breakdown)}">${estimated ? "≈ " : ""}${esc(C.fmtPrice(row.actual))}</span>`
        : `<span class="muted" title="${attr("ยังไม่มีบันทึกของใบนี้ ใช้มาตรฐานทุกแผนก")}">—</span>`;
      const diff = row.hasActual
        ? `<span class="cost-diff${row.diff > 0.00005 ? " is-up" : row.diff < -0.00005 ? " is-down" : ""}${estimated ? " is-partial" : ""}">${esc(`${row.diff > 0 ? "+" : ""}${C.fmtPrice(row.diff)}`)}</span>${row.diffPct === null ? "" : `<div class="small muted">${esc(`${row.diffPct > 0 ? "+" : ""}${C.fmtBaht(row.diffPct, 1)}%`)}</div>`}`
        : dash;
      const flag = row.flagged && row.worstDept ? `<span title="${attr(`ต้นทุนจริงสูงกว่ามาตรฐานเกิน ${C.ORDER_FLAG_PCT}% · แผนกที่ทำให้สูงที่สุด ${deptName(row.worstDept)}`)}">${ui.badge("warn", `สูงกว่ามาตรฐานที่ ${row.worstDept}`)}</span>` : "";
      const state = ["completed", "cancelled"].includes(row.status) ? ` ${ui.status(row.status)}` : "";
      return `<tr><td>${ui.mono(row.orderId)}${state}</td><td class="nowrap small">${esc(C.fmtDay(row.orderedAt))}</td><td class="right rf-mono nowrap">${esc(`${C.fmtQtyPer(row.qty)} ${uomOf(item?.uom)}`.trim())}</td><td class="right rf-mono">${actual}</td><td class="right rf-mono">${diff}</td><td>${flag}</td></tr>`;
    });
    const head = ["ใบสั่งผลิต", "วันที่สั่ง", { label: "จำนวน", className: "right" },
      { label: "จริงต่อชิ้น (บาท)", className: "right", title: "ค่าแรง GR PT BG PK = ชั่วโมงคน ÷ ชิ้นที่ทำ (ดี + เสีย) × อัตราในวันทำงาน · วัตถุดิบยาง = ล็อตผสมของ WO · ส่วนอื่นและแผนกที่ยังไม่มีบันทึก = มาตรฐาน (≈)" },
      { label: "ผลต่างจากมาตรฐาน (บาท)", className: "right", title: "จริง − รวมต่อชิ้นด้านบน · บวก = แพงกว่ามาตรฐาน" }, ""];
    return ui.card(`${ui.table(head, rows, { emptyText: "ยังไม่มีใบสั่งผลิตของชิ้นนี้" })}${more}`, { flush: true });
  }
  function itemDetailView(ctx, data, bom, pay, code) {
    const C = costRules();
    const { ui, params } = ctx;
    const back = backLink(costUrl({ tab: "items" }), "‹ ต้นทุนต่อชิ้น");
    const key = bomRules()?.canonicalCode?.(code) ?? code;
    const inputs = itemInputs(bom);
    const item = inputs.itemOf(key);
    if (!item) return `${back}${F.pageHead(ctx, ctx.view.label)}${ui.card(ui.empty("ไม่พบชิ้นงานนี้ในทะเบียน BOM"))}`;
    const title = `${item.code} · ${item.name ?? ""}`;
    if (!C.hasRollup(item)) return `${back}${F.pageHead(ctx, title)}${ui.card(ui.empty("ชิ้นนี้เป็นของซื้อหรือสูตรยาง จึงไม่มีต้นทุนต่อชิ้น (ราคาของซื้อตั้งที่ในคลังของ ST · ต้นทุนสูตรยางอยู่ที่ต้นทุนสูตร)"))}`;
    const today = C.bangkokDay(ctx.now);
    const asof = C.dayKey(params.get("asof")) || today;
    const rollup = rollupOf(item.code, inputs, data, pay, asof, new Map());
    const money = (value, part) => `${part ? "≥ " : ""}${C.fmtPrice(value)} บาท`;
    const stat = `<div class="rf-grid rf-g3">${ui.stat({ label: `รวมต่อ 1 ${uomOf(item.uom)}`.trim(), value: money(rollup.total, rollup.partial), sub: `วัตถุดิบ ${C.fmtPrice(rollup.material)} · ค่าแรง ${C.fmtPrice(rollup.labour)}`, tone: rollup.partial ? "warn" : "" })}</div>`;
    const datePick = ui.field("ราคา ณ วันที่", ui.input("asof", { type: "date", value: asof, id: "cost-asof", extra: 'data-cost-filter title="ใช้ราคา อัตราค่าแรง และเวลามาตรฐานที่มีผลในวันนี้"' }), { id: "cost-asof", className: "sr-filter" });
    const orderList = C.ordersOfItem(item, bom.orders, bom.jobs);
    const tab = ["tree", "orders"].includes(params.get("tab")) ? params.get("tab") : "depts";
    const tabs = ui.tabs([{ id: "depts", label: "แยกตามแผนก" }, { id: "tree", label: "โครงสร้าง" }, { id: "orders", label: `เทียบใบสั่งผลิต (${orderList.length})` }], tab, (id) => ctx.pageUrl({ tab: id === "depts" ? null : id, n: null }));
    let body;
    if (tab === "tree") body = `${treeTable(ctx, rollup)}${ownCards(ctx, rollup, inputs)}`;
    else if (tab === "orders") body = ordersTable(ctx, rollup, orderList, { jobs: bom.jobs, records: bom.grRecords, lots: data.lots, prices: data.prices, rates: pay.rates });
    else body = deptTable(ctx, rollup);
    return `${back}${F.pageHead(ctx, title, datePick)}${stat}${tabs}${body}${rollupCallout(ctx, rollup, pay, data, inputs)}`;
  }
  // หน้าต้นทุนต่อชิ้นต้องมีข้อมูล BOM และค่าแรงครบก่อน (อัตราที่ยังไม่โหลดไม่ใช่ "ไม่มีอัตรา"): คืน HTML ของสถานะ หรือ "" = พร้อม
  function itemsWaiting(ctx, pay) {
    const { ui } = ctx;
    const store = bomStore();
    const head = F.pageHead(ctx, ctx.view.label);
    if (!store) return `${head}${ui.card(ui.empty("ข้อมูล BOM ยังไม่พร้อม"))}`;
    const status = store.status();
    if (status === "error") return `${head}${ui.card(ui.empty("โหลดข้อมูล BOM ไม่สำเร็จ", '<div class="rf-row"><button class="btn rf-btn secondary" type="button" data-cost-retry="bom">ลองอีกครั้ง</button></div>'))}`;
    if (status !== "ready") return `${head}${ui.card(ui.empty("กำลังโหลดข้อมูล BOM…"))}`;
    // ต้นทุนต่อชิ้นรวมจากบรรทัดสูตร BOM: ชุดแรกแบบกระชับไม่มีบรรทัด (20270222010000) โหลดก่อน (wakeBom สั่งโหลดแล้ววาดใหม่)
    if (typeof store.linesReady === "function" && !store.linesReady()) {
      if (store.linesError?.() && !store.linesLoading?.()) return `${head}${ui.card(ui.empty("โหลดบรรทัดสูตร BOM ไม่สำเร็จ", '<div class="rf-row"><button class="btn rf-btn secondary" type="button" data-cost-retry="lines">ลองอีกครั้ง</button></div>'))}`;
      return `${head}${ui.card(ui.empty("กำลังโหลดบรรทัดสูตร BOM…"))}`;
    }
    if (pay.status === "error") return `${head}${ui.card(ui.empty("โหลดข้อมูลค่าแรงไม่สำเร็จ", '<div class="rf-row"><button class="btn rf-btn secondary" type="button" data-cost-retry="labour">ลองอีกครั้ง</button></div>'))}`;
    if (pay.status === "forbidden") return `${head}${ui.card(ui.empty("บัญชีนี้ไม่มีสิทธิ์ดูค่าแรง"))}`;
    if (pay.status !== "ready") return `${head}${ui.card(ui.empty("กำลังโหลดข้อมูลค่าแรง…"))}`;
    return "";
  }
  // ขอโหลด BOM ครั้งเดียวต่อรอบ แล้ววาดหน้าใหม่เมื่อเสร็จ (ตัวรับ event ของ module-bom วาดเฉพาะหน้า BOM / หน้าแผนก)
  let bomWaking = false;
  function wakeBom() {
    const store = bomStore();
    if (!store || bomWaking) return;
    // บรรทัดสูตร: โหลดเมื่อชุดแรกพร้อมแล้วแต่ยังไม่มีบรรทัด (ไม่สำเร็จแล้วไม่โหลดซ้ำเอง: ปุ่มลองอีกครั้ง)
    if (store.status() === "ready" && typeof store.linesReady === "function" && !store.linesReady() && !store.linesError?.()) {
      bomWaking = true;
      const done = () => { bomWaking = false; repaint(); };
      Promise.resolve(store.ensureLines()).then(done, done);
      return;
    }
    if (!["idle", "loading"].includes(store.status())) return;
    bomWaking = true;
    const done = () => { bomWaking = false; repaint(); };
    Promise.resolve(store.ensureLoaded()).then(done, done);
  }

  // ---------- วาดหน้า ----------
  const repaint = () => { try { if (currentRoute().path === ROUTE) renderRoute(); } catch { /* ออกจากหน้าแล้ว */ } };
  function bindControls(node, ctx) {
    node.querySelectorAll("[data-cost-filter]").forEach((control) => control.addEventListener("change", () => {
      const value = control.name === "asof" && control.value === costRules().bangkokDay(ctx.now) ? "" : control.value;
      location.hash = ctx.pageUrl({ [control.name]: value || null, n: null });
    }));
    // ลองอีกครั้ง: data-cost-retry="labour" = โหลดค่าแรงใหม่ (force ข้ามสถานะผิดพลาดที่ไม่โหลดซ้ำเอง) · "bom" = โหลดข้อมูล BOM ใหม่ · ไม่มีค่า = โหลดข้อมูลต้นทุนใหม่
    node.querySelectorAll("[data-cost-retry]").forEach((button) => button.addEventListener("click", () => {
      button.disabled = true;
      const D = costData();
      const which = button.getAttribute?.("data-cost-retry");
      const job = which === "labour" ? D.loadLabour({ force: true }) : which === "bom" ? Promise.resolve(bomStore()?.reload?.()) : which === "lines" ? Promise.resolve(bomStore()?.ensureLines?.()) : D.loadCost({ force: true });
      job.then(repaint, repaint);
    }));
  }
  async function render(params) {
    const employee = state.employee;
    const C = costRules();
    const D = costData();
    if (!C || !D || !F || employee?.isSandbox !== true || !C.canSeeCost(employee)) return renderNotFound();
    const ui = root.MNP_RUBBERFLOW_UI;
    ui.module = "";
    const ctx = pageCtx(params);
    if (D.needsCost()) D.loadCost().then(repaint);
    if (D.needsLabour()) D.loadLabour().then(repaint);
    const cost = D.cost();
    let body;
    if (cost.status === "forbidden") body = `${F.pageHead(ctx, LABEL)}${ui.card(ui.empty("บัญชีนี้ไม่มีสิทธิ์ดูต้นทุนการผลิต"))}`;
    else if (cost.status === "error") body = `${F.pageHead(ctx, LABEL)}${ui.card(ui.empty(D.errorText(cost.error), '<div class="rf-row"><button class="btn rf-btn secondary" type="button" data-cost-retry>ลองอีกครั้ง</button></div>'))}`;
    else if (cost.status !== "ready" || !cost.data) body = `${F.pageHead(ctx, LABEL)}${ui.card(ui.empty("กำลังโหลดข้อมูลต้นทุน…"))}`;
    else if (params.get("recipe")) body = detailView(ctx, cost.data, params.get("recipe"));
    else if (ctx.view.id === "items") {
      wakeBom();
      const pay = labourData();
      body = itemsWaiting(ctx, pay) || (params.get("item") ? itemDetailView(ctx, cost.data, bomStore().data(), pay, params.get("item")) : itemsView(ctx, cost.data, bomStore().data(), pay));
    } else if (ctx.view.id === "lots") body = lotsView(ctx, cost.data);
    else body = recipesView(ctx, cost.data);
    app.innerHTML = shell(`<div class="rf-page bom-page" data-module="cost" data-rf-mod="">${body}</div>`, ROUTE, LABEL);
    bindShell();
    const node = document.querySelector(".content");
    F.bindRoot(node, ctx, { run: () => false, ui, openDialog: (name, args) => root.MNP_COST_LABOUR?.open(name, args) });
    ui.labelTables(node);
    ui.enhanceDates(node);
    bindControls(node, ctx);
    return undefined;
  }

  root.MNP_COST_PAGES = Object.freeze({ ROUTE, LABEL, ICON, render, subnav, viewOf });
})(window);
