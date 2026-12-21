// หน้าของโมดูลต้นทุนการผลิต #/cost (โหมดทดสอบ · เมนูกลุ่ม "โรงงาน") — โหลดก่อน modules/module-cost.js (ดู index.html) · กฎอยู่ที่ modules/cost-rules.js ข้อมูลที่ modules/cost-data.js
// หน้า: ต้นทุนสูตร (ค่าตั้งต้น · ทุกสูตร revision ที่ใช้งาน ต้นทุนต่อ kg เป็นแท่งเทียบกันทุกสูตร) · ?recipe=<รหัสสูตร> (&rev=<revision> &asof=<YYYY-MM-DD> &tab=labour|lots) รายละเอียด: ต้นทุนสะสมตามขั้น รายการวัตถุดิบ เคมีที่ยังไม่มีราคา และเทียบกับจริงรายล็อตผสม
//       · ?tab=lots สูตรเทียบจริง (ล็อตผสมล่าสุดทุกสูตร) · ?q= ค้นหา · ?show=ready|missing ข้อมูลครบ / ยังขาด · ?dept= แผนกเจ้าของชิ้น · ?sort=cost แพงสุดก่อน · ?n= แสดงเพิ่ม
//       · ?tab=items ต้นทุนต่อชิ้น (ต้นทุนรวมทั้งโครงสร้าง เฟส 4 · ชิ้นที่ผลิตเองรวมเส้นยาง RB) · ?item=<รหัส> (&asof= &tab=orders) รายละเอียดของชิ้น:
//         ยอดรวมต่อชิ้น + กราฟต้นทุนสะสมตามเส้นทางผลิต RB → GR → PT → BG → PK · โครงสร้าง (ชิ้นที่ผลิตเองทั้งต้น + รายละเอียดของชิ้นนี้ของเฟส 3) · เทียบใบสั่งผลิต (มาตรฐานเทียบจริง) · กล่องสิ่งที่ขาด
// สีของทั้งโมดูล: วัตถุดิบ = เขียว (สีโมดูล) · ค่าแรง = เหลืองอำพัน (สีคู่ของโมดูล) ทุกแท่งทุกหน้า (styles.css .cost-*)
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
  const KEYS = Object.freeze(["recipe", "rev", "asof", "tab", "q", "item", "show", "dept", "sort"]);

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
  // สิ่งที่ขาดในแถวของรายการ: ข้อความสั้นสีเตือน (เหตุเต็มใน title) ไม่ใช่ป้ายทึบ เพื่อให้ตัวเลขต้นทุนเด่นกว่าคำเตือน
  const flag = (text, title) => `<span class="cost-flag" title="${attr(title)}">${esc(text)}</span>`;
  const flags = (list) => { const shown = list.filter(Boolean); return shown.length ? `<div class="cost-flags">${shown.join("")}</div>` : ""; };
  const labourFlag = (labour, pay) => (labour.complete || pay.status !== "ready" ? "" : flag("ยังไม่มีค่าแรง", LABOUR_REASON[labour.reason] ?? ""));
  // โหลดค่าแรงไม่สำเร็จ: บรรทัดเดียวเหนือตาราง พร้อมปุ่มลองอีกครั้ง (โหลดใหม่ทันที ไม่รอให้ข้อมูลเก่า) แทนป้ายในทุกแถว
  const labourRetryLine = (pay) => (pay.status === "error"
    ? `<p class="small muted" role="status">${esc("โหลดข้อมูลค่าแรงไม่สำเร็จ")} <button class="btn rf-btn secondary small" type="button" data-cost-retry="labour">ลองอีกครั้ง</button></p>` : "");
  const totalOf = (cost, labour) => { const total = cost.cost + (labour.cost ?? 0); return { total, perKg: cost.batchKg > 0 ? total / cost.batchKg : null, partial: !cost.complete || !labour.complete }; };
  const nameOf = (data) => { const map = new Map((data.materials ?? []).map((material) => [material.code, material.name ?? ""])); return (code) => map.get(code) ?? ""; };
  const missingFlag = (missing) => (missing.length ? flag(`ขาดราคา ${missing.length}`, missing.join(", ")) : "");
  // บาทต่อหน่วยที่อ่านเร็ว: ตั้งแต่ 1 บาท = 2 ทศนิยม · ต่ำกว่า 1 บาท = ถึง 4 ทศนิยม (ค่าเต็มอยู่ใน title)
  const fmtUnit = (value) => { const C = costRules(); return Math.abs(Number(value)) >= 1 ? C.fmtBaht(value) : C.fmtPrice(value); };
  const pctText = (part, total) => `${costRules().fmtBaht(total > 0 ? (part / total) * 100 : 0, 1)}%`;
  const cssPct = (value) => `${costRules().round(Math.max(0, Math.min(100, Number(value) || 0)), 3)}%`;
  // ยอดที่ยังไม่รู้อะไรเลย (บางส่วนและเป็น 0) = บอกตรง ๆ ไม่แสดง "≥ 0.00"
  const unknownTotal = (partial, value) => partial && !(value > 0);
  const UNKNOWN = '<span class="muted">ยังคิดไม่ได้</span>';
  // แท่งวัตถุดิบ + ค่าแรง: scale = ค่าที่เต็มความกว้าง (ต้นทุนสูงสุดของรายการ หรือยอดของแถวเองเมื่อดูสัดส่วน) · ตัวเลขอยู่ใน title / aria-label
  function splitBar(material, labour, scale, text) {
    const width = (value) => cssPct(scale > 0 ? (value / scale) * 100 : 0);
    return `<div class="cost-split" role="img" aria-label="${attr(text)}" title="${attr(text)}"><span class="is-material" style="width:${width(material)}"></span><span class="is-labour" style="width:${width(labour)}"></span></div>`;
  }
  const splitText = (material, labour) => `วัตถุดิบ ${fmtUnit(material)} บาท · ค่าแรง ${fmtUnit(labour)} บาท`;
  // ผลต่างจริง − มาตรฐาน: แท่งออกจากเส้นกลาง ขวา = แพงกว่า ซ้าย = ถูกกว่า · scale = % ที่เต็มครึ่งแท่ง
  const diffScale = (values) => Math.max(5, ...values.filter((value) => Number.isFinite(value)).map(Math.abs));
  function diffBar(pct, scale, text) {
    if (pct === null || !Number.isFinite(pct)) return "";
    return `<div class="cost-diffbar ${pct > 0 ? "is-up" : "is-down"}" role="img" aria-label="${attr(text)}" title="${attr(text)}"><span style="width:${cssPct((Math.abs(pct) / scale) * 50)}"></span></div>`;
  }
  // ตัวกรองเป็นชิปลิงก์ (ตัวเลข = จำนวนที่จะเห็นเมื่อกด) · options = [{ value, label, count }] value ว่าง = ทั้งหมด
  function chips(ctx, key, current, label, options) {
    return `<nav class="cost-chips" aria-label="${attr(label)}">${options.map((option) => `<a class="cost-chip${option.value === current ? " is-active" : ""}" href="${attr(ctx.pageUrl({ [key]: option.value || null, n: null }))}"${option.value === current ? ' aria-current="true"' : ""}>${esc(option.label)}${option.count === undefined ? "" : ` <b>${esc(String(option.count))}</b>`}</a>`).join("")}</nav>`;
  }
  const SHOWS = Object.freeze(["ready", "missing"]);
  const showOf = (ctx) => (SHOWS.includes(ctx.params.get("show")) ? ctx.params.get("show") : "");
  const sortOf = (ctx) => (ctx.params.get("sort") === "cost" ? "cost" : "");
  const byShow = (show) => (row) => !show || (show === "missing" ? row.partial : !row.partial);
  const showChips = (ctx, rows) => chips(ctx, "show", showOf(ctx), "ความครบของข้อมูล", [
    { value: "", label: "ทั้งหมด", count: rows.length }, { value: "ready", label: "ข้อมูลครบ", count: rows.filter(byShow("ready")).length }, { value: "missing", label: "ยังขาดข้อมูล", count: rows.filter(byShow("missing")).length },
  ]);
  const sortChips = (ctx) => chips(ctx, "sort", sortOf(ctx), "เรียงลำดับ", [{ value: "", label: "เรียงตามรหัส" }, { value: "cost", label: "แพงสุดก่อน" }]);
  const ratesButton = (ui, pay) => (pay.canSeeRates ? ui.openButton("อัตราค่าแรง", "labourRates", {}, { className: "secondary small", title: "อัตราค่าแรง บาท/ชม. ต่อแผนก" }) : "");
  const clearSearch = (ctx) => (ctx.q ? ctx.ui.link("ล้างคำค้น", ctx.pageUrl({ q: null, n: null }), "btn rf-btn secondary small") : "");
  const listTools = (ctx, placeholder, filters) => `<div class="cost-tools"><div class="rf-row sr-toolbar">${F.searchForm(ctx, placeholder)}${clearSearch(ctx)}</div>${filters}</div>`;
  const COLOUR_KEY = '<div class="cost-key" aria-hidden="true"><span class="is-material">วัตถุดิบ</span><span class="is-labour">ค่าแรง</span></div>';

  // กราฟต้นทุนสะสม: แต่ละขั้น/แผนกเริ่มแท่งที่จุดที่ขั้นก่อนหน้าจบ (เขียว = วัตถุดิบ · เหลือง = ค่าแรง) จอกว้าง = เสาเรียงซ้ายไปขวา จอแคบ = แท่งนอนเรียงลง (DOM เดียว)
  // steps = [{ name, chip (HTML), material, labour, partial }] · ขั้นเดียวหรือยอด 0 = ไม่มีกราฟ (ยอดรวมบอกครบแล้ว)
  function costFlow(steps, total, label) {
    if (steps.length < 2 || !(total > 0)) return "";
    let from = 0;
    const items = steps.map((step) => {
      const sum = step.material + step.labour;
      const start = from;
      from += sum;
      const text = `${step.name}: ${splitText(step.material, step.labour)} · ${pctText(sum, total)} ของรวม${step.partial ? " (ยอดบางส่วน)" : ""}`;
      const unknown = unknownTotal(step.partial, sum);
      const value = unknown ? '<span class="muted">ยังคิดไม่ได้</span>' : approx(step.partial, fmtUnit(sum), ITEM_PARTIAL);
      return `<li class="cost-flow-step" style="--from:${cssPct((start / total) * 100)};--mat:${cssPct((step.material / total) * 100)};--lab:${cssPct((step.labour / total) * 100)};--end:${cssPct((from / total) * 100)}"><div class="cost-flow-plot" role="img" aria-label="${attr(text)}" title="${attr(text)}"><span class="is-material"></span><span class="is-labour"></span><i></i></div><div class="cost-flow-label"><span class="cost-flow-name">${step.chip ?? ""}<span>${esc(step.name)}</span></span><span class="cost-flow-value"><strong>${value}</strong>${unknown ? "" : `<small>${esc(pctText(sum, total))}</small>`}</span></div></li>`;
    });
    return `<ol class="cost-flow" style="--steps:${steps.length}" aria-label="${attr(label)}">${items.join("")}</ol>`;
  }
  // แผงหลักของหน้ารายละเอียด: ซ้าย = ยอดรวม + สัดส่วนวัตถุดิบ/ค่าแรง + ก้อนที่ใหญ่ที่สุด · ขวา = กราฟต้นทุนสะสม
  // totals = [{ label, value, partial, sub }] ตัวแรกใหญ่สุด · material / labour = { value (null = ยังไม่รู้), partial }
  function costHero({ totals, material, labour, steps, total, flowLabel, partial }) {
    const row = (name, className, entry) => `<li class="${className}"><span>${esc(name)}</span><b title="${attr(entry.value === null ? "" : `${costRules().fmtPrice(entry.value)} บาท`)}">${entry.value === null ? "-" : approx(entry.partial, `${fmtUnit(entry.value)} บาท`, PARTIAL_TOTAL)}</b><small>${entry.value === null ? "" : esc(pctText(entry.value, total))}</small></li>`;
    const pieces = steps.flatMap((step) => [{ what: "วัตถุดิบ", step, value: step.material }, { what: "ค่าแรง", step, value: step.labour }]).sort((a, b) => b.value - a.value);
    const top = !partial && steps.length > 1 && total > 0 ? `<p class="cost-insight">${esc("ก้อนใหญ่สุดคือ")} <strong>${esc(`${pieces[0].what} ${pieces[0].step.name}`)}</strong> ${esc(pctText(pieces[0].value, total))}</p>` : "";
    const figures = totals.map((entry) => `<div class="cost-total"><span>${esc(entry.label)}</span><strong title="${attr(entry.value === null ? "" : `${costRules().fmtPrice(entry.value)} บาท`)}">${entry.value === null || unknownTotal(entry.partial, entry.value) ? UNKNOWN : `${approx(entry.partial, fmtUnit(entry.value), PARTIAL_TOTAL)} <small>บาท</small>`}</strong></div>`).join("");
    const flow = costFlow(steps, total, flowLabel);
    return `<section class="card cost-hero${flow ? "" : " is-solo"}"><div class="cost-hero-sum"><div class="cost-totals">${figures}</div><div class="cost-mix">${splitBar(material.value ?? 0, labour.value ?? 0, total, splitText(material.value ?? 0, labour.value ?? 0))}<ul>${row("วัตถุดิบ", "is-material", material)}${row("ค่าแรง", "is-labour", labour)}</ul></div>${top}</div>${flow ? `<div class="cost-hero-flow"><h2>${esc(flowLabel)}</h2>${flow}</div>` : ""}</section>`;
  }
  // สิ่งที่ยังขาด: แถบเดียวพับไว้ (บอกจำนวนและชนิด) กดแล้วเห็นรายการพร้อมปุ่มแก้ · rows = [{ kind (คำสั้น), title, codes (HTML ของ li), note (HTML), action (HTML) }]
  function todoPanel(ui, rows) {
    if (!rows.length) return "";
    const items = rows.map((row) => `<li><div class="cost-todo-text"><strong>${esc(row.title)}</strong>${row.codes?.length ? `<ul class="cost-codes">${row.codes.join("")}</ul>` : ""}${row.note ?? ""}</div>${row.action ? `<div class="cost-todo-action">${row.action}</div>` : ""}</li>`).join("");
    return `<details class="cost-todo"><summary><span class="cost-todo-ico" aria-hidden="true">${ui.icon?.("warn") ?? ""}</span><span class="cost-todo-head"><strong>${esc("ยอดยังไม่ครบ ต้นทุนจริงจะสูงกว่านี้")}</strong><span>${esc(`ขาด ${[...new Set(rows.map((row) => row.kind))].join(" · ")}`)}</span></span><span class="cost-todo-more">${esc("ดูวิธีแก้")}</span></summary><ol class="cost-todo-list">${items}</ol></details>`;
  }
  const codeItem = (text, title = "") => `<li${title ? ` title="${attr(title)}"` : ""}>${esc(text)}</li>`;
  const backLink = (href, text) => `<a class="request-back-link" href="${attr(href)}">${esc(text)}</a>`;

  // ---------- ต้นทุนสูตร (รายการ) ----------
  function recipesView(ctx, data) {
    const C = costRules();
    const { ui, q } = ctx;
    const pay = labourData();
    const today = C.bangkokDay(ctx.now);
    const ids = [...new Set(data.recipes.map((recipe) => recipe.id))].sort((a, b) => String(a).localeCompare(String(b)));
    const list = ids.map((id) => C.currentRevision(data.recipes, id)).filter((recipe) => recipe && F.includesText(`${recipe.id} ${recipe.productCode ?? ""}`, q))
      .map((recipe) => {
        const cost = C.formulaCost(recipe, data.prices, today);
        const labour = C.labourCost(recipe, pay.standards, pay.rates, today, cost.batchKg);
        const sum = totalOf(cost, labour);
        return { recipe, cost, labour, sum, partial: sum.partial };
      });
    // ความครบของข้อมูลรู้ได้เมื่อค่าแรงโหลดแล้วเท่านั้น (ระหว่างโหลด / ผิดพลาด = ไม่มีตัวกรองนี้)
    const ready = pay.status === "ready";
    const rowsShown = ready ? list.filter(byShow(showOf(ctx))) : list;
    if (sortOf(ctx)) rowsShown.sort((a, b) => (b.sum.perKg ?? -1) - (a.sum.perKg ?? -1));
    const { shown, more } = F.limited(ctx, rowsShown);
    const scale = Math.max(0, ...list.map((row) => row.sum.perKg ?? 0));
    const rows = shown.map(({ recipe, cost, labour, sum }) => {
      const href = costUrl({ recipe: recipe.id });
      const sub = [recipe.productCode ? `${recipe.productCode}` : "", `rev ${recipe.revision}`].filter(Boolean).join(" · ");
      const state = recipe.status === "approved" ? "" : ` ${ui.status(recipe.status)}`;
      const perKg = (value) => (cost.batchKg > 0 ? (value ?? 0) / cost.batchKg : 0);
      const bar = sum.perKg === null ? dash : unknownTotal(sum.partial, sum.perKg) ? UNKNOWN : `<div class="cost-barcell"><span class="rf-mono">${approx(sum.partial, C.fmtBaht(sum.perKg), PARTIAL_TOTAL)}</span>${splitBar(perKg(cost.cost), perKg(labour.cost), scale, `ต่อ kg: ${splitText(perKg(cost.cost), perKg(labour.cost))}`)}</div>`;
      return `<tr class="row-link"><td>${rowLink(ui, recipe.id, href)}${state}<div class="small muted">${esc(sub)}</div></td><td class="cost-bar-col">${bar}</td><td class="right rf-mono">${esc(C.fmtWeight(cost.batchKg))}</td><td class="right rf-mono">${approx(!cost.complete, C.fmtBaht(cost.cost))}</td><td class="right rf-mono">${labour.cost === null ? dash : esc(C.fmtBaht(labour.cost))}</td><td class="right rf-mono">${unknownTotal(sum.partial, sum.total) ? UNKNOWN : approx(sum.partial, C.fmtBaht(sum.total), PARTIAL_TOTAL)}</td><td>${flags([missingFlag(cost.missing), labourFlag(labour, pay)])}</td></tr>`;
    });
    const tools = listTools(ctx, "ค้นหารหัสสูตรหรือรหัสสินค้า", `${ready ? showChips(ctx, list) : ""}${sortChips(ctx)}${COLOUR_KEY}`);
    const empty = q || showOf(ctx) ? "ไม่พบสูตรที่ค้นหา" : "ยังไม่มีสูตรในทะเบียน RubberFlow";
    const head = ["สูตร", { label: "รวมต่อ kg (บาท)", title: "แท่งยาว = แพงกว่า เทียบกันทุกสูตรในรายการ" }, { label: "น้ำหนักต่อชุดผสม", className: "right" }, { label: "วัตถุดิบ (บาท)", className: "right", title: "ต้นทุนวัตถุดิบต่อชุดผสม" }, { label: "ค่าแรง (บาท)", className: "right", title: "ค่าแรงต่อชุดผสม ตามเวลามาตรฐานของสินค้าและอัตราค่าแรงของแผนก RB" }, { label: "รวมต่อชุดผสม (บาท)", className: "right" }, ""];
    return `${F.pageHead(ctx, ctx.view.label, ratesButton(ui, pay))}${tools}${labourRetryLine(pay)}${ui.card(`${ui.table(head, rows, { emptyText: empty })}${more}`, { flush: true })}`;
  }

  // ---------- เทียบกับจริง (ตารางล็อตผสม) ----------
  // ผลต่าง = จริง − สูตร: บวก (แพงกว่าสูตร) สีเตือน · ลบ (ถูกกว่า) สีดี · ราคาไม่ครบ = ตัวเลขเป็นยอดบางส่วน (ป้ายเตือน)
  // ช่องผลต่าง: ตัวเลข + % + แท่งออกจากเส้นกลาง · เท่ากัน (ต่างไม่เกิน tolerance) = "ตรงตาม..." ไม่มีแท่ง
  function diffCell(diff, pct, scale, partial, format, tolerance, against) {
    if (diff === null) return dash;
    if (Math.abs(diff) <= tolerance) return `<span class="cost-diff muted${partial ? " is-partial" : ""}">${esc(`ตรงตาม${against}`)}</span>`;
    const sign = diff > 0 ? "+" : "";
    const pctLabel = pct === null ? "" : `${sign}${costRules().fmtBaht(pct, 1)}%`;
    return `<div class="cost-diffcell"><span><span class="cost-diff${diff > 0 ? " is-up" : " is-down"}${partial ? " is-partial" : ""}">${esc(`${sign}${format(diff)}`)}</span>${pctLabel ? ` <span class="small muted">${esc(pctLabel)}</span>` : ""}</span>${diffBar(pct, scale, `${diff > 0 ? "แพงกว่า" : "ถูกกว่า"}${against} ${pctLabel}`)}</div>`;
  }
  function lotsTable(ctx, data, lots, { showRecipe = false, emptyText }) {
    const C = costRules();
    const { ui } = ctx;
    const { shown, more } = F.limited(ctx, lots);
    const costed = shown.map((lot) => ({ lot, result: C.lotCost(lot, C.recipeOfLot(data.recipes, lot), data.prices) }));
    const scale = diffScale(costed.filter(({ result }) => result.actualKg > 0).map(({ result }) => result.diffPct));
    const rows = costed.map(({ lot, result }) => {
      const weighed = result.actualKg > 0;
      const sub = [lot.orderId ? `WO ${lot.orderId}` : "", showRecipe && lot.recipeId ? `${lot.recipeId}${lot.recipeRevision !== undefined && lot.recipeRevision !== null ? ` rev ${lot.recipeRevision}` : ""}` : ""].filter(Boolean).join(" · ");
      const partial = !result.complete;
      const flagged = partial ? flags([missingFlag(result.missing)]) : "";
      return `<tr><td><span class="rf-mono">${esc(lot.lotNo)}</span><div class="small muted">${esc(sub)}</div></td><td class="nowrap small">${esc(C.fmtDay(lot.createdAt))}</td><td class="right rf-mono">${esc(String(lot.batches ?? ""))}</td><td class="right rf-mono">${result.formula === null ? dash : esc(C.fmtBaht(result.formula))}</td><td class="right rf-mono">${weighed ? approx(partial, C.fmtBaht(result.actual)) : '<span class="muted" title="ยังไม่มียอดที่ชั่งจริง">—</span>'}${flagged}</td><td class="cost-diff-col">${diffCell(weighed ? result.diff : null, result.diffPct, scale, partial, (value) => C.fmtBaht(value), 0.005, "สูตร")}</td></tr>`;
    });
    const head = ["ล็อตผสม", "วันที่", { label: "ชุดผสม", className: "right" }, { label: "ต้นทุนสูตร (บาท)", className: "right" }, { label: "ต้นทุนจริง (บาท)", className: "right" }, { label: "ผลต่าง (บาท)", title: "ต้นทุนจริง − ต้นทุนสูตร · ไปทางขวา = แพงกว่าสูตร ทางซ้าย = ถูกกว่า" }];
    return ui.card(`${ui.table(head, rows, { emptyText })}${more}`, { flush: true });
  }
  function lotsView(ctx, data) {
    const { q } = ctx;
    const lots = data.lots.filter((lot) => F.includesText(`${lot.lotNo} ${lot.orderId ?? ""} ${lot.recipeId ?? ""}`, q)).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    return `${F.pageHead(ctx, ctx.view.label)}${listTools(ctx, "ค้นหาล็อต ใบสั่งผลิต หรือรหัสสูตร", "")}${lotsTable(ctx, data, lots, { showRecipe: true, emptyText: q ? "ไม่พบล็อตที่ค้นหา" : "ยังไม่มีล็อตผสม" })}`;
  }

  // ---------- รายละเอียดสูตร ----------
  // ลิงก์ไปรายการที่ยังไม่มีราคาในหน้า "ในคลัง" ของ ST (ราคาอยู่ในรายการคลัง ไม่มีเมนูแยก): เฉพาะผู้ที่เปิดโมดูล ST ได้ (ไม่พาไปหน้า "ไม่พบ") · เปิดไม่ได้ = ข้อความบอกว่าตั้งราคาที่ไหน ไม่มีลิงก์
  function priceLink(ctx) {
    const C = costRules();
    const employee = state.employee;
    if (!C.canSeePrices(employee)) return "";
    if (!F.canOpenDeptModule(employee, "ST", "FACTORY_ST")) return '<span class="small muted">ราคาตั้งที่รายการ "ในคลัง" ของโมดูลคลังวัตถุดิบ (ST)</span>';
    return ctx.ui.link(C.canEditPrices(employee) ? "ไปตั้งราคาที่ในคลัง (ST)" : "ดูรายการที่ยังไม่มีราคาที่ในคลัง (ST)", "#/st?tab=stock&price=missing", "btn rf-btn secondary small");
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
  // ต้นทุนสะสมของสูตรตามขั้นงานจริง 7 ขั้น: วัตถุดิบของขั้นเตรียม / ขั้น 1–3 + ค่าแรงของขั้นเดียวกัน แล้วฉีดขึ้นรูป อบ ส่งมอบ (ค่าแรงอย่างเดียว) · ขั้นที่ไม่มีทั้งสองอย่างไม่แสดง
  const STAGE_STEP = Object.freeze({ 0: "prep", 1: "mix1", 2: "mix2", 3: "mix3" });
  function recipeSteps(cost, labour) {
    const steps = new Map(costRules().STEPS.map((step) => [step.id, { name: step.label.replace("ผสม · ", ""), material: 0, labour: 0, partial: false }]));
    for (const part of cost.parts) {
      const key = STAGE_STEP[part.stage] ?? `stage-${part.stage}`;
      if (!steps.has(key)) steps.set(key, { name: part.label, material: 0, labour: 0, partial: false });
      const step = steps.get(key);
      step.material += part.cost;
      step.partial ||= part.lines.some((line) => line.kg > 0 && line.cost === null);
    }
    if (labour.cost !== null) for (const row of labour.steps) steps.get(row.step).labour += row.cost ?? 0;
    return [...steps.values()].filter((step) => step.material + step.labour > 0 || step.partial);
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
    const hero = costHero({
      totals: [{ label: "รวมต่อ kg", value: sum.perKg, partial: sum.partial }, { label: `รวมต่อชุดผสม ${C.fmtWeight(cost.batchKg)}`, value: sum.total, partial: sum.partial }],
      material: { value: cost.cost, partial }, labour: { value: labour.cost, partial: false },
      steps: recipeSteps(cost, labour), total: sum.total, flowLabel: "ต้นทุนสะสมต่อชุดผสม", partial: sum.partial,
    });
    const revisionPick = revisions.length > 1
      ? `<div class="field rf-field sr-filter"><label class="sr-only" for="cost-rev">ฉบับของสูตร</label>${ui.select("rev", revisions.map((entry) => ({ value: String(entry.revision), label: `rev ${entry.revision} · ${ui.statusLabel(entry.status)}` })), { value: String(recipe.revision), id: "cost-rev", extra: `data-cost-filter title="ฉบับของสูตร"` })}</div>` : "";
    const datePick = ui.field("ราคา ณ วันที่", ui.input("asof", { type: "date", value: asof, id: "cost-asof", extra: 'data-cost-filter title="ใช้ราคาที่มีผลในวันนี้"' }), { id: "cost-asof", className: "sr-filter" });
    const missing = partial
      ? todoPanel(ui, [{ kind: `ราคา ${cost.missing.length} รายการ`, title: `ยังไม่มีราคา ${cost.missing.length} รายการ`, codes: cost.missing.map((code) => codeItem(nameFor(code) ? `${code} · ${nameFor(code)}` : code)), action: priceLink(ctx) }])
      : "";
    const tab = ["lots", "labour"].includes(params.get("tab")) ? params.get("tab") : "cost";
    const lotCount = data.lots.filter((lot) => lot.recipeId === recipeId).length;
    const tabs = ui.tabs([{ id: "cost", label: "วัตถุดิบ" }, { id: "labour", label: "ค่าแรง" }, { id: "lots", label: `เทียบกับจริง${lotCount ? ` (${lotCount})` : ""}` }], tab, (id) => ctx.pageUrl({ tab: id === "cost" ? null : id, n: null }));
    let body;
    if (tab === "lots") {
      const lots = data.lots.filter((lot) => lot.recipeId === recipeId).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
      body = lotsTable(ctx, data, lots, { emptyText: "ยังไม่มีล็อตผสมของสูตรนี้" });
    } else if (tab === "labour") {
      body = labourView(ctx, pay, labour);
    } else {
      // ค่าแรงโหลดไม่สำเร็จ: บรรทัดเดียวพร้อมลองอีกครั้งเหนือตารางวัตถุดิบ (ค่าแรงในแผงข้างบนเป็นขีด) · แท็บค่าแรงมีปุ่มของตัวเอง
      body = labourRetryLine(pay);
      const head = ["วัตถุดิบ", { label: "น้ำหนักต่อชุดผสม", className: "right" }, { label: "ราคา (บาท/kg)", className: "right" }, { label: "ต้นทุน (บาท)", className: "right" }, { label: "สัดส่วนของวัตถุดิบ", title: "แท่งเต็ม = ตัวที่แพงที่สุดของสูตร" }];
      // ตารางเดียวทุกขั้น: แถวคั่นบอกชื่อขั้นและน้ำหนักรวม (บาทของขั้นอยู่ในกราฟข้างบนแล้ว) · แท่งเทียบกับตัวที่แพงที่สุด
      const widest = Math.max(0, ...cost.lines.map((line) => line.share ?? 0));
      const rows = cost.parts.flatMap((part) => [
        `<tr class="cost-group"><th colspan="5" scope="colgroup">${esc(part.label)} <span class="rf-mono">${esc(C.fmtWeight(part.kg))}</span></th></tr>`,
        ...part.lines.map((line) => {
          const name = nameFor(line.materialCode);
          const used = line.kg > 0;
          const price = line.pricePerKg === null ? (used ? flag("ยังไม่มีราคา", "ตั้งราคาที่ในคลังของ ST") : dash) : `<span class="rf-mono">${esc(C.fmtPrice(line.pricePerKg))}</span>`;
          const share = line.share === null || !used ? dash : `<div class="cost-share"><span class="rf-mono">${esc(`${C.fmtBaht(line.share * 100, 1)}%`)}</span><div class="cost-split" aria-hidden="true"><span class="is-material" style="width:${cssPct(widest > 0 ? (line.share / widest) * 100 : 0)}"></span></div></div>`;
          return `<tr${used ? "" : ' class="is-unused"'}><td>${ui.mono(line.materialCode)}${name ? `<div class="small muted">${esc(name)}</div>` : ""}</td><td class="right rf-mono">${used ? esc(C.fmtWeight(line.kg, line.unit)) : '<span class="muted" title="มีในสูตรแต่ไม่ได้ใช้">0</span>'}</td><td class="right">${price}</td><td class="right rf-mono">${used ? (line.cost === null ? dash : esc(C.fmtBaht(line.cost))) : '<span class="muted">0.00</span>'}</td><td class="cost-bar-col">${share}</td></tr>`;
        }),
      ]);
      body += ui.card(ui.table(head, rows, { emptyText: "สูตรนี้ไม่มีรายการวัตถุดิบ" }), { flush: true });
    }
    const title = recipe.productCode ? `${recipe.id} · ${recipe.productCode}` : String(recipe.id);
    return `${back}${F.pageHead(ctx, title, `${revisionPick}${datePick}`)}${hero}${missing}${tabs}${body}`;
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
  // สิ่งที่ขาดของชิ้นในรายการ (รายละเอียดใน title): ขาดราคา n · ยังไม่มีเป้า · ยังไม่มีอัตราค่าแรง · ข้อมูลไม่ครบ n (โครงสร้าง / เวลามาตรฐาน)
  function itemFlags(rollup) {
    const of = (types) => rollup.missing.filter((row) => types.includes(row.type));
    const prices = of(PRICE_GAPS);
    const targets = of(["noTarget"]);
    const rates = [...new Set(of(["noRate"]).map((row) => row.dept))];
    const others = of([...STRUCTURE_GAPS, ...STANDARD_GAPS]);
    const targetText = [...new Set(targets.map((row) => row.dept))].map((dept) => `แผนก ${dept} ยังไม่ได้ตั้งเป้าชิ้น/ชม. ของ ${targets.filter((row) => row.dept === dept).map((row) => row.code).join(", ")}`).join(" · ");
    return flags([
      missingFlag([...new Set(prices.map((row) => row.code))]),
      targets.length ? flag("ยังไม่มีเป้า", targetText) : "",
      rates.length ? flag("ยังไม่มีอัตราค่าแรง", `ยังไม่มีอัตราค่าแรงที่มีผลของแผนก ${rates.join(", ")}`) : "",
      others.length ? flag(`ข้อมูลไม่ครบ ${others.length}`, others.map(gapText).join(" · ")) : "",
    ]);
  }
  const deptChip = (dept) => (dept ? `<span class="bom-dept" data-dept="${attr(dept)}" title="${attr(deptName(dept))}">${esc(dept)}</span>` : dash);
  function itemsView(ctx, data, bom, pay) {
    const C = costRules();
    const { ui, q } = ctx;
    const today = C.bangkokDay(ctx.now);
    const inputs = itemInputs(bom);
    const memo = new Map();
    // คิดทุกชิ้นที่ค้นเจอ เพื่อกรองความครบและเรียงตามต้นทุนได้ (memo ใช้ร่วมกัน: 4,000 ชิ้น ≈ 40 ms)
    const found = (bom.items ?? []).filter((item) => item.active !== false && C.hasRollup(item) && F.includesText(`${item.code} ${item.name ?? ""}`, q))
      .sort((a, b) => String(a.code).localeCompare(String(b.code)))
      .map((item) => { const rollup = rollupOf(item.code, inputs, data, pay, today, memo); return { item, rollup, partial: rollup.partial, dept: String(item.ownerDept ?? "").toUpperCase() }; });
    const route = C.LABOUR_DEPTS.filter((dept) => found.some((row) => row.dept === dept));
    const dept = route.includes(ctx.params.get("dept")) ? ctx.params.get("dept") : "";
    const inDept = found.filter((row) => !dept || row.dept === dept);
    const list = inDept.filter(byShow(showOf(ctx)));
    if (sortOf(ctx)) list.sort((a, b) => b.rollup.total - a.rollup.total);
    const { shown, more } = F.limited(ctx, list);
    const rows = shown.map(({ item, rollup }) => {
      const total = unknownTotal(rollup.partial, rollup.total) ? UNKNOWN : `<span title="${attr(`${C.fmtPrice(rollup.total)} บาท${rollup.partial ? ` · ${ITEM_PARTIAL}` : ""}`)}">${rollup.partial ? "≥ " : ""}${esc(fmtUnit(rollup.total))}</span>`;
      const mix = rollup.total > 0 ? splitBar(rollup.material, rollup.labour, rollup.total, splitText(rollup.material, rollup.labour)) : "";
      return `<tr class="row-link"><td>${rowLink(ui, item.code, costUrl({ item: item.code }))}<div class="small muted">${esc(item.name ?? "")}</div></td><td>${deptChip(item.ownerDept)}</td><td class="right rf-mono">${total}</td><td class="cost-bar-col">${mix}</td><td>${itemFlags(rollup)}</td></tr>`;
    });
    const shownFor = found.filter(byShow(showOf(ctx)));
    const deptChips = route.length > 1 ? chips(ctx, "dept", dept, "แผนกเจ้าของชิ้น", [{ value: "", label: "ทุกแผนก" }, ...route.map((code) => ({ value: code, label: code, count: shownFor.filter((row) => row.dept === code).length }))]) : "";
    const tools = listTools(ctx, "ค้นหารหัสหรือชื่อชิ้นงาน", `${showChips(ctx, inDept)}${deptChips}${sortChips(ctx)}${COLOUR_KEY}`);
    const head = ["ชิ้นงาน", "แผนก", { label: "รวมต่อชิ้น (บาท)", className: "right", title: "ต่อ 1 หน่วยของชิ้นงาน รวมชิ้นที่ผลิตเองข้างใต้ทั้งโครงสร้าง (วัตถุดิบ + ค่าแรง RB GR PT BG PK) ไม่รวมของเสีย ราคาขาย และค่าโสหุ้ย" }, { label: "วัตถุดิบ : ค่าแรง", title: "สัดส่วนของต้นทุนชิ้นนี้ (แท่งเต็ม = 100%)" }, ""];
    const empty = q || dept || showOf(ctx) ? "ไม่พบชิ้นงานที่ค้นหา" : "ยังไม่มีชิ้นงานที่ผลิตเองในทะเบียน BOM";
    return `${F.pageHead(ctx, ctx.view.label, ratesButton(ui, pay))}${tools}${ui.card(`${ui.table(head, rows, { emptyText: empty })}${more}`, { flush: true })}`;
  }
  // สิ่งที่ขาดของต้นทุนรวม: แถบเดียว (todoPanel) แยกตามชนิด พร้อมที่แก้ · ราคา = ลิงก์ในคลังของ ST (priceLink) · อัตรา = ปุ่ม "อัตราค่าแรง"
  //   เป้า = หน้าตั้งค่าของแผนกนั้น (เปิดได้เฉพาะผู้ที่เปิดโมดูลแผนกได้ ไม่งั้นบอกเป็นข้อความ) · เวลามาตรฐาน = ปุ่ม "เวลามาตรฐาน" · โครงสร้าง = ข้อความบอกว่าแก้ที่ไหน
  function rollupCallout(ctx, rollup, pay, data, inputs) {
    const { ui } = ctx;
    if (!rollup.missing.length) return "";
    const employee = state.employee;
    const of = (types) => rollup.missing.filter((row) => types.includes(row.type));
    const chemName = nameOf(data);
    const nameFor = (row) => (row.type === "chemPrice" ? chemName(row.code) : inputs.itemOf(row.code)?.name ?? "");
    const rows = [];
    const prices = of(PRICE_GAPS);
    if (prices.length) {
      const codes = prices.map((row) => { const name = nameFor(row); return codeItem(name ? `${row.code} · ${name}` : row.code, row.type === "chemPrice" ? `เคมีของสูตร ${row.recipeId}` : `ของซื้อของ ${row.consumer}`); });
      rows.push({ kind: `ราคา ${prices.length} รายการ`, title: `ยังไม่มีราคา ${prices.length} รายการ`, codes, action: priceLink(ctx) });
    }
    const rates = [...new Set(of(["noRate"]).map((row) => row.dept))];
    if (rates.length) rows.push({ kind: "อัตราค่าแรง", title: `ยังไม่มีอัตราค่าแรงของแผนก ${rates.join(", ")} ที่มีผล ณ วันที่เลือก`, action: ratesButton(ui, pay) });
    const targets = of(["noTarget"]);
    for (const dept of [...new Set(targets.map((row) => row.dept))]) {
      const route = F.deptLink(employee, dept);
      const action = route ? ui.link(`ไปตั้งเป้าที่ ${dept}`, `${route}?tab=settings`, "btn rf-btn secondary small") : `<span class="small muted">${esc(`ตั้งที่ "ตั้งค่าขั้นตอนและเป้า" ของโมดูลแผนก ${dept} (หัวหน้าแผนก ${dept} หรือฝ่ายวางแผน)`)}</span>`;
      rows.push({ kind: `เป้า ${dept}`, title: `แผนก ${dept} ยังไม่มีเป้าของชิ้นนี้`, codes: targets.filter((row) => row.dept === dept).map((row) => codeItem(row.code)), action });
    }
    const standards = of(STANDARD_GAPS);
    if (standards.length) {
      const action = standards.filter((row) => row.type === "noStandard" && pay.canWriteStandards).map((row) => ui.openButton(`เวลามาตรฐาน ${row.productCode}`, "stationStandard", { productCode: row.productCode }, { className: "secondary small" })).join("");
      const note = standards.some((row) => row.type === "noProduct") ? `<p class="small muted">${esc('กรอกรหัสสินค้าที่ "ค่ามาตรฐานการผสม" ของร่างสูตรในหน้าสูตรยาง (RubberFlow)')}</p>` : "";
      rows.push({ kind: "ค่าแรง RB", title: "ค่าแรง RB ยังคิดไม่ได้", codes: standards.map((row) => codeItem(gapText(row))), note, action });
    }
    const structure = of(STRUCTURE_GAPS);
    if (structure.length) rows.push({ kind: "ข้อมูล BOM", title: "ข้อมูลในทะเบียน BOM ยังไม่ครบ", codes: structure.map((row) => codeItem(gapText(row))), note: `<p class="small muted">${esc("แก้ที่ทะเบียนชิ้นงาน / สูตรยาง / BOM ของโมดูล BOM (ฝ่ายวางแผน)")}</p>` });
    return todoPanel(ui, rows);
  }
  // โครงสร้าง: ชิ้นที่ผลิตเองทั้งต้น (ย่อหน้าตามชั้น) จำนวนต่อชิ้น และต้นทุนของชิ้นนั้นต่อ 1 หน่วยของชิ้นนี้ · ลูกที่ผลิตเองลิงก์ไปหน้าของตัวเอง · ของซื้อรวมอยู่ในวัตถุดิบของชิ้นที่ใช้
  function treeTable(ctx, rollup) {
    const C = costRules();
    const { ui } = ctx;
    const rows = rollup.nodes.map((node) => {
      const depth = Math.max(0, Math.min(12, Number(node.depth) || 0));
      const name = node.depth > 0 && node.kind && C.hasRollup({ kind: node.kind }) ? ui.link(node.code, costUrl({ item: node.code }), "rf-mono") : ui.mono(node.code);
      const sum = node.material + node.labour;
      const bar = sum > 0 ? splitBar(node.material, node.labour, rollup.total, `${node.code}: ${splitText(node.material, node.labour)} · ${pctText(sum, rollup.total)} ของรวม`) : "";
      const sub = node.kind === null ? "ไม่พบในทะเบียน" : node.name;
      return `<tr><td class="cost-tree-cell" style="--cost-depth:${depth}">${name}${sub ? `<div class="small muted">${esc(sub)}</div>` : ""}</td><td>${deptChip(node.dept)}</td><td class="right rf-mono nowrap">${esc(`${C.fmtQtyPer(node.qty)} ${uomOf(node.uom)}`.trim())}</td><td class="right rf-mono">${approx(node.partial, C.fmtPrice(node.material), ITEM_PARTIAL)}</td><td class="right rf-mono">${approx(node.partial, C.fmtPrice(node.labour), ITEM_PARTIAL)}</td><td class="cost-bar-col">${bar}</td></tr>`;
    });
    const head = ["ชิ้นงาน", "แผนก", { label: "จำนวนต่อชิ้น", className: "right", title: `ปริมาณต่อ 1 หน่วยของชิ้นนี้ ตามบรรทัด BOM${SCRAP_NOTE()}` }, { label: "วัตถุดิบ (บาท)", className: "right", title: "ของซื้อที่ชิ้นนั้นใช้ (เส้นยาง = คอมปาวด์) ต่อ 1 หน่วยของชิ้นนี้" }, { label: "ค่าแรง (บาท)", className: "right", title: "ค่าแรงที่ชิ้นนั้น ต่อ 1 หน่วยของชิ้นนี้" }, { label: "สัดส่วนของรวม", title: "แท่งเต็ม = ต้นทุนรวมของชิ้นนี้" }];
    return ui.card(ui.table(head, rows), { flush: true });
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
    const scale = diffScale(shown.filter((row) => row.hasActual).map((row) => row.diffPct));
    const rows = shown.map((row) => {
      const breakdown = row.depts.map((dept) => `${dept.dept} ${deptNote(dept)}`).join(" · ");
      const estimated = row.estimatedDepts.length > 0;
      const actual = row.hasActual
        ? `<span title="${attr(breakdown)}">${estimated ? "≈ " : ""}${esc(C.fmtPrice(row.actual))}</span>`
        : `<span class="muted" title="${attr("ยังไม่มีบันทึกของใบนี้ ใช้มาตรฐานทุกแผนก")}">—</span>`;
      const diff = diffCell(row.hasActual ? row.diff : null, row.diffPct, scale, estimated, fmtUnit, 0.00005, "มาตรฐาน");
      const over = row.flagged && row.worstDept ? flags([flag(`สูงกว่ามาตรฐานที่ ${row.worstDept}`, `ต้นทุนจริงสูงกว่ามาตรฐานเกิน ${C.ORDER_FLAG_PCT}% · แผนกที่ทำให้สูงที่สุด ${deptName(row.worstDept)}`)]) : "";
      const state = ["completed", "cancelled"].includes(row.status) ? ` ${ui.status(row.status)}` : "";
      return `<tr><td>${ui.mono(row.orderId)}${state}</td><td class="nowrap small">${esc(C.fmtDay(row.orderedAt))}</td><td class="right rf-mono nowrap">${esc(`${C.fmtQtyPer(row.qty)} ${uomOf(item?.uom)}`.trim())}</td><td class="right rf-mono">${actual}</td><td class="cost-diff-col">${diff}</td><td>${over}</td></tr>`;
    });
    const head = ["ใบสั่งผลิต", "วันที่สั่ง", { label: "จำนวน", className: "right" },
      { label: "จริงต่อชิ้น (บาท)", className: "right", title: "ค่าแรง GR PT BG PK = ชั่วโมงคน ÷ ชิ้นที่ทำ (ดี + เสีย) × อัตราในวันทำงาน · วัตถุดิบยาง = ล็อตผสมของ WO · ส่วนอื่นและแผนกที่ยังไม่มีบันทึก = มาตรฐาน (≈)" },
      { label: "ผลต่างจากมาตรฐาน (บาท)", title: "จริง − รวมต่อชิ้นด้านบน · ไปทางขวา = แพงกว่ามาตรฐาน ทางซ้าย = ถูกกว่า" }, ""];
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
    const hero = costHero({
      totals: [{ label: `รวมต่อ 1 ${uomOf(item.uom)}`.trim(), value: rollup.total, partial: rollup.partial }],
      material: { value: rollup.material, partial: rollup.depts.some((row) => row.materialPartial) }, labour: { value: rollup.labour, partial: rollup.depts.some((row) => row.labourPartial) },
      steps: rollup.depts.map((row) => ({ name: deptName(row.dept).replace(`${row.dept} · `, ""), chip: row.dept ? deptChip(row.dept) : "", material: row.material, labour: row.labour, partial: row.partial })),
      total: rollup.total, flowLabel: "ต้นทุนสะสมตามเส้นทางผลิต", partial: rollup.partial,
    });
    const datePick = ui.field("ราคา ณ วันที่", ui.input("asof", { type: "date", value: asof, id: "cost-asof", extra: 'data-cost-filter title="ใช้ราคา อัตราค่าแรง และเวลามาตรฐานที่มีผลในวันนี้"' }), { id: "cost-asof", className: "sr-filter" });
    const orderList = C.ordersOfItem(item, bom.orders, bom.jobs);
    const tab = params.get("tab") === "orders" ? "orders" : "tree";
    const tabs = ui.tabs([{ id: "tree", label: "โครงสร้างและรายการ" }, { id: "orders", label: `เทียบใบสั่งผลิต (${orderList.length})` }], tab, (id) => ctx.pageUrl({ tab: id === "tree" ? null : id, n: null }));
    const body = tab === "orders"
      ? ordersTable(ctx, rollup, orderList, { jobs: bom.jobs, records: bom.grRecords, lots: data.lots, prices: data.prices, rates: pay.rates })
      : `${treeTable(ctx, rollup)}${ownCards(ctx, rollup, inputs)}`;
    return `${back}${F.pageHead(ctx, title, datePick)}${hero}${rollupCallout(ctx, rollup, pay, data, inputs)}${tabs}${body}`;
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
