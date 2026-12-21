// กระดานสถานะ (B) และผังสายการผลิต (C) ในหน้าแผนผลิต — วาดจากตัวคำนวณ modules/factory-status.js (ชุดเดียวกันทั้งสองมุมมอง) ไม่แก้ข้อมูลใด ๆ จากหน้านี้
// มุมมองเหล่านี้มาจาก modules/gantt-pages.js (gv=board · gv=flow) · render(env) คืน { html, bind } แบบเดียวกับหน้าอื่นของแผนผลิต
//   env = { view: "board" | "flow", filters (readFilters ของ gantt-pages: q · raw), urlFor(extra) → href, data (BOM) · rf (ข้อมูล RubberFlow | null) · rates (app_gantt_rb_rates | null)
//           employee · now · rules · get(name) → ค่าพารามิเตอร์ของ URL }
// กระดาน: ปุ่มสถานะ + ชิปแผนก + "เฉพาะงานด่วน" → การ์ดต่อใบ × แผนก (GR แยกต่องาน) · ไม่มีปุ่มสั่งงาน มีแต่ลิงก์ "ไปทำต่อ" ไปโมดูลของแผนก (เฉพาะที่ผู้ใช้เปิดได้)
// ผัง: หนึ่งช่วงต่อใบ มีช่อง 9 แผนกเรียงตามผังงาน · แตะช่อง = รายละเอียดขั้นย่อย + ปุ่ม "แจ้งผู้รับผิดชอบ" (app_gantt_notify_dept ผ่าน modules/gantt-data.js · สิทธิ์จริงตัดสินที่ฐานข้อมูล)
// นับ % สองแบบ (cm=eq ขั้นเท่ากัน · cm=wt ถ่วงเวลามาตรฐาน) จำไว้ใน localStorage · จำนวนการ์ด / ช่วงของใบ แสดงทีละหน้า (bn · cn) เพราะข้อมูลจริงมีหลายร้อยใบ
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeStatus = isNode ? require("./factory-status.js") : null;
  const S = () => nodeStatus ?? root.MNP_FACTORY_STATUS;
  const fallbackEsc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const esc = (value) => (typeof root.escapeHtml === "function" ? root.escapeHtml(value) : fallbackEsc(value));

  const CARD_PAGE = 24; // การ์ดกระดานต่อครั้ง ("แสดงเพิ่ม" ทีละเท่านี้)
  const CARD_MAX = 600;
  const FLOW_PAGE = 20; // ช่วงของใบในผังต่อครั้ง
  const FLOW_MAX = 400;
  const STORE_KEY = "mnp-factory-pct-method";
  const METHODS = Object.freeze([{ id: "eq", label: "ขั้นเท่ากัน", help: "ทุกขั้นย่อยมีน้ำหนักเท่ากัน" }, { id: "wt", label: "ถ่วงเวลามาตรฐาน", help: "ขั้นที่ใช้เวลามาตรฐานนานนับมากกว่า (ขั้นที่ยังไม่มีเวลามาตรฐานใช้น้ำหนักเฉลี่ย)" }]);
  const FLOW_FILTERS = Object.freeze([{ id: "all", label: "ทุกใบ" }, { id: "da", label: "มีจุดติดปัญหา" }, { id: "wa", label: "มีจุดรอจัดการ" }, { id: "urgent", label: "เฉพาะงานด่วน" }]);

  // ไอคอนสถานะ (สถานะบอกด้วยไอคอนและคำ ไม่ใช้สีอย่างเดียว) · เส้นเดียวกับไอคอนของระบบ (stroke)
  const PATHS = Object.freeze({
    ok: '<path d="m4 12 5 5L20 6"/>', da: '<path d="M12 3 2 20h20zM12 9v5m0 3v.5"/>', wa: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>', in: '<path d="M7 4v16l13-8z"/>', ne: '<path d="M8 5v14M16 5v14"/>',
    all: '<path d="M4 6h16M4 12h16M4 18h16"/>', go: '<path d="M5 12h14m-6-6 6 6-6 6"/>', bell: '<path d="M6 17h12l-1.5-2v-4a4.5 4.5 0 0 0-9 0v4zM10 20h4"/>', steps: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', bolt: '<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  });
  const ic = (name) => `<svg class="fb-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] ?? ""}</svg>`;
  const tag = (status, text) => `<span class="fb-tag is-${esc(status)}">${ic(status)}${esc(text ?? S().STATUS[status]?.label ?? status)}</span>`;

  // ---------- สถานะของหน้า (อยู่ข้ามการวาดใหม่ของหน้าเดียวกัน) ----------
  // steps = การ์ดที่กางขั้นตอน · pick = ช่องที่แตะของแต่ละใบ (orderId → แผนก) · all = ใบที่กาง "ดูทุกแผนก" · sent = แจ้งผู้รับผิดชอบแล้ว (ใบ|แผนก · วันนี้)
  const mem = { steps: new Set(), pick: new Map(), all: new Set(), sent: new Set(), day: "" };
  const todayKey = (now) => new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  function touchMemory(now) {
    const day = todayKey(now);
    if (mem.day !== day) { mem.day = day; mem.sent = new Set(); }
    return mem;
  }

  // ---------- พารามิเตอร์ของมุมมอง ----------
  const clampInt = (value, lo, hi, fallback) => { const n = Number(value); return Number.isInteger(n) && n >= lo ? Math.min(hi, n) : fallback; };
  function storedMethod(storage) {
    try { const value = storage?.getItem?.(STORE_KEY); return value === "wt" || value === "eq" ? value : null; } catch { return null; }
  }
  // get(name) = ค่าพารามิเตอร์ของ URL · storage = localStorage (ไม่มี = ใช้ค่าตั้งต้น)
  function readParams(get, storage = null) {
    const status = get("bs");
    const dept = String(get("bd") ?? "");
    const method = get("cm") === "wt" ? "wt" : get("cm") === "eq" ? "eq" : (storedMethod(storage) ?? "eq");
    const flow = String(get("cf") ?? "");
    return {
      status: S().STATUS_ORDER.includes(status) ? status : status === "all" ? "all" : "da",
      dept: S().DEPT_ORDER.includes(dept) ? dept : "all",
      urgent: get("bu") === "1",
      shown: clampInt(get("bn"), CARD_PAGE + 1, CARD_MAX, CARD_PAGE),
      flowShown: clampInt(get("cn"), FLOW_PAGE + 1, FLOW_MAX, FLOW_PAGE),
      method,
      flow: FLOW_FILTERS.some((item) => item.id === flow) ? flow : "all",
    };
  }
  // พารามิเตอร์ที่อยู่ใน URL จริง (ค่าตั้งต้น = ไม่ใส่): ใช้สร้างลิงก์ที่คงตัวกรองไว้
  function rawParams(params, get) {
    return {
      bs: params.status === "da" ? null : params.status, bd: params.dept === "all" ? null : params.dept, bu: params.urgent ? "1" : null, bn: params.shown > CARD_PAGE ? String(params.shown) : null,
      cm: get("cm") === "wt" || get("cm") === "eq" ? get("cm") : null, cf: params.flow === "all" ? null : params.flow, cn: params.flowShown > FLOW_PAGE ? String(params.flowShown) : null,
    };
  }

  // ---------- ตัวช่วยแสดงผล ----------
  const fmt = (value, rules) => (typeof rules?.fmtQty === "function" ? rules.fmtQty(value) : Number(value).toLocaleString("th-TH", { maximumFractionDigits: 2 }));
  // ขั้นที่มีเป้า = ทำแล้ว/เป้า หน่วย · ไม่มีเป้าแต่มียอด = ยอดเดียว · ไม่มีทั้งคู่ = หมายเหตุของขั้น (เช่น ยังไม่มีใบผลิตใน RubberFlow)
  const stepText = (step, rules) => (step.total > 0 ? `${fmt(step.done, rules)}/${fmt(step.total, rules)} ${step.unit}` : step.done > 0 ? `${fmt(step.done, rules)} ${step.unit}` : step.note || `0 ${step.unit}`);
  const dueTagHtml = (due) => `<span class="fb-due is-${esc(due.tone)}">${esc(due.text)}</span>`;
  const deptChip = (dept, name) => `<span class="fb-dept" data-dept-code="${esc(dept)}" title="${esc(name)}"><b>${esc(dept)}</b>${name ? `<span>${esc(name)}</span>` : ""}</span>`;
  const barHtml = (ratio, status) => `<div class="fb-bar is-${esc(status)}" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Math.round(ratio * 100)))}%"></i></div>`;
  // หลอดเปอร์เซ็นต์: ข้อความสองชั้น (ชั้นล่างสีปกติ ชั้นบนสีขาวถูกตัดตามความยาวของสี) จึงอ่านได้ทั้งในและนอกส่วนที่เติม
  function tubeHtml(pct, approx) {
    const text = `${approx ? "≈" : ""}${pct}%`;
    return `<span class="fb-tube" style="--p:${pct}%" role="img" aria-label="${esc(text)}"><span>${esc(text)}</span><span aria-hidden="true">${esc(text)}</span></span>`;
  }
  const approxTitle = (node) => (node.approx ? ` title="${esc(`ประมาณ: ${node.missing.slice(0, 3).join(", ")}${node.missing.length > 3 ? " …" : ""} ยังไม่มีเวลามาตรฐาน ใช้น้ำหนักเฉลี่ย`)}"` : "");
  function stepRow(step, rules) {
    const ratio = step.status === "ok" ? 1 : step.ratio ?? 0;
    return `<li class="fb-sr"><span class="fb-tag is-${esc(step.status)} is-mini" title="${esc(S().STATUS[step.status].label)}">${ic(step.status)}<span class="sr-only">${esc(S().STATUS[step.status].label)}</span></span><span class="fb-sr-name">${esc(step.name)}${step.reject ? ` <small class="fb-reject">เสีย ${esc(fmt(step.reject, rules))}</small>` : ""}</span><b>${esc(stepText(step, rules))}</b>${barHtml(ratio, step.status)}</li>`;
  }
  const stepsList = (steps, rules) => `<ol class="fb-sl">${steps.map((step) => stepRow(step, rules)).join("")}</ol>`;

  // ---------- B กระดานสถานะ ----------
  function boardHtml(model, params, env) {
    const st = S();
    const rules = env.rules;
    const cards = st.boardCards(model, params.method);
    const query = env.filters?.q ?? "";
    const counts = st.cardCounts(cards, { status: params.status, dept: params.dept, urgent: params.urgent, q: query });
    const list = st.filterCards(cards, { status: params.status, dept: params.dept, urgent: params.urgent, q: query });
    const shown = list.slice(0, params.shown);
    const link = (over) => esc(env.urlFor({ ...env.own, ...over }));
    const buttons = st.STATUS_ORDER.map((id) => `<button type="button" class="fb-st is-${id}" aria-pressed="${params.status === id}" data-gantt-go="${link({ bs: id === "da" ? null : id, bn: null })}"><span class="fb-st-head">${ic(id)}${esc(st.STATUS[id].label)}</span><b>${counts.status[id]}</b><small>${esc(st.STATUS[id].hint)}</small></button>`).join("");
    const all = `<button type="button" class="fb-st is-all" aria-pressed="${params.status === "all"}" data-gantt-go="${link({ bs: "all", bn: null })}"><span class="fb-st-head">${ic("all")}ทั้งหมด</span><b>${counts.status.all}</b><small>ทุกสถานะ</small></button>`;
    const chips = [`<button type="button" class="fb-dc" aria-pressed="${params.dept === "all"}" data-gantt-go="${link({ bd: null, bn: null })}">ทุกแผนก</button>`]
      .concat(st.DEPT_ORDER.map((dept) => `<button type="button" class="fb-dc" data-dept-code="${dept}" aria-pressed="${params.dept === dept}" aria-label="${esc(`${st.DEPT_NAME[dept]} ${counts.dept[dept]} งาน`)}" title="${esc(st.DEPT_NAME[dept])}" data-gantt-go="${link({ bd: dept, bn: null })}"><i aria-hidden="true"></i>${dept} <span>${counts.dept[dept]}</span></button>`)).join("");
    const urgentBtn = `<button type="button" class="fb-urgent" aria-pressed="${params.urgent}" data-gantt-go="${link({ bu: params.urgent ? null : "1", bn: null })}" title="${esc(`ใบที่เลยกำหนดส่งเข้าคลัง หรือเหลือไม่เกิน ${st.URGENT_DAYS} วัน`)}">${ic("bolt")}เฉพาะงานด่วน</button>`;
    const heading = `${params.status === "all" ? "ทุกสถานะ" : st.STATUS[params.status].label} ${list.length} งาน${params.dept === "all" ? "" : ` ที่${st.DEPT_NAME[params.dept]}`}`;
    const more = list.length > shown.length ? `<div class="fb-more"><button type="button" class="btn rf-btn secondary" data-gantt-go="${link({ bn: String(Math.min(CARD_MAX, params.shown + CARD_PAGE)) })}">แสดงเพิ่ม (อีก ${list.length - shown.length} งาน)</button></div>` : "";
    const body = shown.length ? `<div class="fb-grid">${shown.map((card) => cardHtml(card, env, rules)).join("")}</div>${more}` : `<p class="fb-empty" role="status">${model.orders.length ? "ไม่มีงานในสถานะนี้" : "ยังไม่มีใบสั่งผลิตที่ปล่อยผลิตหรือกำลังผลิต"}</p>`;
    return `<div class="fb-board"><div class="fb-sts" role="group" aria-label="สถานะ">${buttons}${all}</div><div class="fb-row"><div class="fb-chips" role="group" aria-label="แผนก">${chips}</div>${urgentBtn}</div><h2 class="fb-head">${esc(heading)}</h2>${body}</div>`;
  }
  function cardHtml(card, env, rules) {
    const open = mem.steps.has(card.key);
    const href = typeof env.deptHref === "function" ? env.deptHref(card.dept) : null;
    const now = card.now;
    const progress = now ? `ขั้น ${esc(now.name)} ${esc(stepText(now, rules))}` : "ครบทุกขั้น";
    const ratio = card.pct / 100;
    return `<article class="fb-card is-${esc(card.status)}" data-dept-code="${esc(card.dept)}" data-fb-card="${esc(card.key)}">
      <div class="fb-card-top">${deptChip(card.dept, card.deptName)}${tag(card.status)}</div>
      <h3>${esc(card.title)}</h3><p class="fb-sub">ใบ ${esc(card.orderId)}${card.customer ? ` · ${esc(card.customer)}` : ""}</p>
      <div class="fb-prog"><span>${progress}</span><b${card.approx ? ` title="ประมาณ: บางขั้นยังไม่มีเวลามาตรฐาน"` : ""}>${card.approx ? "≈" : ""}${card.pct}%</b></div>${barHtml(ratio, card.status)}
      ${card.problem ? `<p class="fb-note is-${esc(card.status)}">${esc(card.problem)}</p>` : ""}
      <div class="fb-meta">${dueTagHtml(card.due)}</div>
      <div class="fb-actions">${href ? `<a class="btn rf-btn" href="${esc(href)}">${ic("go")}ไปทำต่อ</a>` : ""}<button type="button" class="btn rf-btn secondary" data-fb-steps="${esc(card.key)}" aria-expanded="${open}">${ic("steps")}${open ? "ซ่อนขั้นตอน" : "ดูขั้นตอน"}</button></div>
      <div class="fb-steps"${open ? "" : " hidden"}>${stepsList(card.steps, rules)}</div></article>`;
  }

  // ---------- C ผังสายการผลิต ----------
  function toolbarFlow(model, params, env) {
    const st = S();
    const link = (over) => esc(env.urlFor({ ...env.own, ...over }));
    const points = st.problemPoints(model);
    const method = METHODS.map((item) => `<button type="button" class="filter${params.method === item.id ? " active" : ""}" aria-pressed="${params.method === item.id}" title="${esc(item.help)}" data-fb-method="${item.id}" data-gantt-go="${link({ cm: item.id })}">${esc(item.label)}</button>`).join("");
    const filters = FLOW_FILTERS.map((item) => `<button type="button" class="filter${params.flow === item.id ? " active" : ""}" aria-pressed="${params.flow === item.id}" data-gantt-go="${link({ cf: item.id === "all" ? null : item.id, cn: null })}">${esc(item.label)}</button>`).join("");
    const legend = st.STATUS_ORDER.map((id) => tag(id)).join("");
    const headline = points.count ? `ติดปัญหา ${points.count} จุด ที่แผนก ${points.depts.join(", ")}` : "ไม่มีจุดติดปัญหา";
    return `<div class="fb-flow-top"><h2 class="fb-head">${esc(headline)}</h2><div class="fb-legend" aria-label="ความหมายสถานะ">${legend}</div></div>
      <div class="fb-row"><div class="gantt-group gantt-seg fb-methods" role="group" aria-label="นับเปอร์เซ็นต์"><span class="fb-methods-label">นับ %</span>${method}</div><div class="gantt-group fb-filters" role="group" aria-label="กรองใบ">${filters}</div></div>`;
  }
  function tileHtml(row, dept, params, env) {
    const st = S();
    const node = row.depts[dept];
    const name = st.DEPT_NAME[dept];
    if (!node.involved) return `<div class="fb-tile is-off" data-dept-code="${dept}" aria-label="${esc(`${name} ไม่มีงาน`)}"><span class="fb-tile-head"><b>${dept}</b></span><span class="fb-tile-now">ไม่มีงาน</span></div>`;
    if (node.noData) return `<div class="fb-tile is-nodata" data-dept-code="${dept}" aria-label="${esc(`${name} ไม่มีข้อมูล`)}"><span class="fb-tile-head"><b>${dept}</b></span><span class="fb-tile-now">ไม่มีข้อมูล</span></div>`;
    const pct = st.chosen(node, params.method);
    const picked = mem.pick.get(row.id) === dept && !mem.all.has(row.id);
    const now = node.now;
    const text = node.status === "ok" ? `ครบ ${node.count} ขั้น` : now ? `${now.name} ${stepText(now, env.rules)}` : "";
    return `<button type="button" class="fb-tile is-${esc(node.status)}" data-fb-tile data-order="${esc(row.id)}" data-dept="${dept}" data-dept-code="${dept}" aria-pressed="${picked}" aria-label="${esc(`${row.id} ${name} ${st.STATUS[node.status].label} ${pct}% ${text}`)}"><span class="fb-tile-head">${ic(node.status)}<b>${dept}</b></span>${tubeHtml(pct, params.method === "wt" && node.approx)}<span class="fb-tile-now">${esc(text)}</span></button>`;
  }
  function panelHtml(row, dept, params, env) {
    const st = S();
    const node = row.depts[dept];
    const rules = env.rules;
    const sent = mem.sent.has(`${row.id}|${dept}`);
    const pct = st.chosen(node, params.method);
    const groups = node.groups.length ? node.groups.map((group) => `<div class="fb-group"><div class="fb-row sb"><h4>${esc(group.name)}</h4>${tag(group.status)}</div>${stepsList(group.steps, rules)}</div>`).join("") : stepsList(node.steps, rules);
    const notice = node.problem ? `<div class="fb-problem is-${esc(node.status)}"><div><p>${esc(node.problem)}</p>${node.who ? `<small>ผู้รับผิดชอบ: ${esc(node.who)}</small>` : ""}</div><button type="button" class="btn rf-btn" data-fb-notify data-order="${esc(row.id)}" data-dept="${dept}"${sent ? " disabled" : ""}>${ic("bell")}${sent ? "แจ้งแล้ว" : "แจ้งผู้รับผิดชอบ"}</button></div>` : "";
    return `<div class="fb-panel is-${esc(node.status)}" data-dept-code="${dept}"><div class="fb-row sb"><h3>${esc(st.DEPT_NAME[dept])} (${dept}) เสร็จแล้ว ${node.done} จาก ${node.count} ขั้น</h3>${tag(node.status)}</div>
      <div class="fb-panel-pct"${approxTitle(node)}>${tubeHtml(pct, params.method === "wt" && node.approx)}</div>${notice}<div class="fb-groups">${groups}</div></div>`;
  }
  function sectionInner(row, params, env) {
    const st = S();
    const all = mem.all.has(row.id);
    const dept = mem.pick.get(row.id);
    const tiles = st.DEPT_ORDER.map((code) => tileHtml(row, code, params, env)).join("");
    let detail = "";
    if (all) detail = `<div class="fb-alls">${st.DEPT_ORDER.filter((code) => row.depts[code].involved && !row.depts[code].noData).map((code) => panelHtml(row, code, params, env)).join("")}</div>`;
    else if (dept && row.depts[dept]?.involved && !row.depts[dept].noData) detail = panelHtml(row, dept, params, env);
    return `<div class="fb-ord-head"><h3>${esc(row.id)}${row.customer ? ` · ${esc(row.customer)}` : ""}</h3><div class="fb-row">${dueTagHtml(row.due)}<button type="button" class="btn rf-btn secondary" data-fb-all="${esc(row.id)}" aria-expanded="${all}">${all ? "ย่อ" : "ดูทุกแผนก"}</button></div></div><div class="fb-flow">${tiles}</div>${detail}`;
  }
  function flowHtml(model, params, env) {
    const st = S();
    const rows = st.filterFlow(model, { f: params.flow, q: env.filters?.q ?? "" });
    const shown = rows.slice(0, params.flowShown);
    const link = (over) => esc(env.urlFor({ ...env.own, ...over }));
    const more = rows.length > shown.length ? `<div class="fb-more"><button type="button" class="btn rf-btn secondary" data-gantt-go="${link({ cn: String(Math.min(FLOW_MAX, params.flowShown + FLOW_PAGE)) })}">แสดงเพิ่ม (อีก ${rows.length - shown.length} ใบ)</button></div>` : "";
    const body = shown.length ? shown.map((row) => `<section class="fb-ord" data-fb-order="${esc(row.id)}" aria-label="${esc(`ใบ ${row.id}`)}">${sectionInner(row, params, env)}</section>`).join("") : `<p class="fb-empty" role="status">${model.orders.length ? "ไม่มีใบที่ตรงกับตัวกรอง" : "ยังไม่มีใบสั่งผลิตที่ปล่อยผลิตหรือกำลังผลิต"}</p>`;
    return `<div class="fb-flowview">${toolbarFlow(model, params, env)}<div class="fb-ords">${body}</div>${more}</div>`;
  }

  // ---------- วางหน้า ----------
  // คืน { html: ส่วนเนื้อหา, bind(section) } · หน้า (gantt-pages) ครอบด้วยแถบมุมมองของแผนผลิตแล้ววางเนื้อหานี้
  function render(env) {
    const st = S();
    const get = env.get ?? (() => null);
    const storage = env.storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
    const params = readParams(get, storage);
    touchMemory(env.now ?? Date.now());
    const model = st.build(env.data, { rules: env.rules, now: env.now, rf: env.rf ?? null, rbMinutes: env.rbMinutes ?? null, rfRules: env.rfRules ?? undefined });
    const full = { ...env, own: rawParams(params, get) };
    const html = env.view === "flow" ? flowHtml(model, params, full) : boardHtml(model, params, full);
    return { html, params, model, bind: (section) => bind(section, { model, params, env: full }) };
  }

  // ---------- ผูกการกด ----------
  function bind(section, { model, params, env }) {
    if (!section?.addEventListener) return;
    const rowOf = (id) => model.orders.find((row) => row.id === id) ?? null;
    const repaint = (orderId) => {
      const host = [...section.querySelectorAll("[data-fb-order]")].find((node) => node.getAttribute("data-fb-order") === orderId);
      const row = rowOf(orderId);
      if (host && row) host.innerHTML = sectionInner(row, params, env);
    };
    section.addEventListener("click", async (event) => {
      const target = event.target;
      if (!target?.closest) return;
      const method = target.closest("[data-fb-method]");
      if (method) { try { localStorage.setItem(STORE_KEY, method.getAttribute("data-fb-method")); } catch { /* ไม่มีที่เก็บ = ใช้ได้เฉพาะใน URL */ } return; }
      const steps = target.closest("[data-fb-steps]");
      if (steps) {
        const key = steps.getAttribute("data-fb-steps");
        const open = !mem.steps.has(key);
        if (open) mem.steps.add(key); else mem.steps.delete(key);
        steps.setAttribute("aria-expanded", String(open));
        steps.lastChild.textContent = open ? "ซ่อนขั้นตอน" : "ดูขั้นตอน";
        const list = steps.closest("[data-fb-card]")?.querySelector(".fb-steps");
        if (list) list.hidden = !open;
        return;
      }
      const tile = target.closest("[data-fb-tile]");
      if (tile) {
        const orderId = tile.getAttribute("data-order");
        const dept = tile.getAttribute("data-dept");
        if (mem.pick.get(orderId) === dept && !mem.all.has(orderId)) mem.pick.delete(orderId); else { mem.pick.set(orderId, dept); mem.all.delete(orderId); }
        repaint(orderId);
        [...section.querySelectorAll("[data-fb-tile]")].find((node) => node.getAttribute("data-order") === orderId && node.getAttribute("data-dept") === dept)?.focus?.();
        return;
      }
      const all = target.closest("[data-fb-all]");
      if (all) {
        const orderId = all.getAttribute("data-fb-all");
        if (mem.all.has(orderId)) mem.all.delete(orderId); else mem.all.add(orderId);
        repaint(orderId);
        [...section.querySelectorAll("[data-fb-all]")].find((node) => node.getAttribute("data-fb-all") === orderId)?.focus?.();
        return;
      }
      const notify = target.closest("[data-fb-notify]");
      if (notify && !notify.disabled) await sendNotify(notify, repaint);
    });
  }

  // แจ้งผู้รับผิดชอบของจุดที่ติดปัญหา / รอจัดการ (RPC app_gantt_notify_dept · ฐานข้อมูลตัดสินสิทธิ์ และกันแจ้งซ้ำภายในวัน) · สำเร็จหรือซ้ำ = ปุ่มเป็น "แจ้งแล้ว"
  async function sendNotify(button, repaint) {
    const orderId = button.getAttribute("data-order");
    const dept = button.getAttribute("data-dept");
    const toast = (message, type) => { try { if (typeof showToast === "function") showToast(message, type); } catch { /* ไม่มีที่แสดง */ } };
    const data = root.MNP_GANTT_DATA;
    if (typeof data?.notifyFactory !== "function") { toast("แจ้งผู้รับผิดชอบยังใช้ไม่ได้ในหน้านี้", "error"); return; }
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    let result = null;
    try { result = await data.notifyFactory({ orderId, dept }); } catch { result = { ok: false, message: "แจ้งไม่สำเร็จ ลองอีกครั้ง" }; }
    if (!result?.ok) {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      toast(result?.message || "แจ้งไม่สำเร็จ ลองอีกครั้ง", "error");
      return;
    }
    mem.sent.add(`${orderId}|${dept}`);
    toast(result.duplicate ? "วันนี้แจ้งผู้รับผิดชอบจุดนี้ไปแล้ว" : "แจ้งผู้รับผิดชอบแล้ว", "success");
    repaint(orderId);
  }

  // นาทีมาตรฐานของงาน RB = จำนวน × kg ต่อหน่วย × นาทีต่อ kg ของสูตรยาง (app_gantt_rb_rates) · ไม่มีค่า = null (ตัวคำนวณใช้น้ำหนักเฉลี่ยและบอก "ประมาณ")
  function rbMinutesOf(data, rates) {
    const cost = root.MNP_COST_RULES;
    const table = rates?.rates;
    if (!(table instanceof Map) || typeof cost?.rbCompoundOf !== "function" || typeof cost?.rbKgPerUnit !== "function") return null;
    const items = new Map((data?.items ?? []).map((item) => [item.code, item]));
    const boms = new Map((data?.boms ?? []).filter((bom) => bom?.status === "approved").map((bom) => [bom.itemCode, bom]));
    return (job) => {
      try {
        const item = items.get(job.itemCode);
        if (!item) return null;
        const bom = boms.get(job.itemCode) ?? null;
        const perKg = table.get(cost.rbCompoundOf(item, bom, (code) => items.get(code)));
        const kg = cost.rbKgPerUnit(item, bom);
        const minutes = Number(job.qtyPlanned) * kg * perKg;
        return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
      } catch { return null; }
    };
  }

  const api = { CARD_PAGE, CARD_MAX, FLOW_PAGE, FLOW_MAX, STORE_KEY, METHODS, FLOW_FILTERS, readParams, rawParams, render, boardHtml, flowHtml, cardHtml, sectionInner, tubeHtml, rbMinutesOf, sendNotify, memory: mem };
  if (isNode) { module.exports = api; return; }
  root.MNP_FACTORY_BOARD = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
