// RubberFlow MES (แผนก RB โหมดทดสอบ) — ใบมาตรฐานการผลิตต่อรหัสยาง + สี (docs/specs/rubberflow-standards.md)
// วาดที่เดียว ใช้สองหน้า: แท็บ "มาตรฐานการผลิต" ของหน้าสูตรยาง (#/rubberflow?p=recipes&view=std) และของหน้า SPC ในโมดูล QA (#/qa?tab=spc&view=std)
// เพราะ QA เปิดเมนู RubberFlow ไม่ได้ · รายการอยู่ซ้าย ใบเดียวเรียงตามลำดับผลิตอยู่ขวา · มือถือเห็นรายการก่อน แตะแล้วเปิดใบเต็มหน้า
// กติกาทั้งหมด (ช่องที่ขาด ค่าเผื่อ ใบที่ใช้) อยู่ที่ modules/rubberflow-rules.js · สิทธิ์ที่นี่ใช้ซ่อนปุ่มเท่านั้น ฐานข้อมูลตัดสินจริง
//
// ที่เลือกอยู่ (ค้นหา สถานะ ใบ) อยู่ใน URL · ค่าที่กรอกค้างอยู่ใน ui.edits ต่อใบ จึงไม่หายเมื่อหน้าวาดใหม่หรือบันทึกไม่ผ่าน
// loaded หลัง modules/rubberflow-ui.js
(function (root) {
  const dialogs = (root.MNP_RUBBERFLOW_DIALOGS ??= {});
  const esc = (value) => root.escapeHtml(value);
  const R = () => root.MNP_RUBBERFLOW_RULES;
  const icon = (name) => root.MNP_UI_ICONS?.icon?.(name) ?? "";
  const PAGE_ROWS = 100;
  const NEW = "new";
  // ฟอร์มใบใหม่จากรายการ "ยังไม่มีใบ" = "new:<รหัสยาง>" กรอกค้างไว้ได้ทีละรหัส ไม่ทับกัน
  const isNew = (key) => key === NEW || String(key).startsWith(`${NEW}:`);
  const NONE = "none";
  const STATION_ICON = Object.freeze({ mix: "mix", step3: "cycle", extrusion: "ruler", oven: "flame", hcm: "layers" });
  const STATE_TONE = Object.freeze({ fix: "bad", ready: "warn", approved: "good", retired: "" });
  // สีของยางจากตัวอักษรนำของรหัสสี (BK01 → ดำ) · รหัสที่ไม่รู้จักไม่มีจุดสี
  const SWATCH = Object.freeze({ BK: "#1f2937", WH: "#ffffff", GY: "#94a3b8", RD: "#dc2626", OR: "#f97316", YE: "#facc15", GN: "#16a34a", BL: "#2563eb", BN: "#92400e", PK: "#ec4899", VT: "#7c3aed" });

  // edits: กุญแจ (id ของร่าง · "new" · "rev:<id ใบที่อนุมัติ>") → { form, tag, issues, errors, message } · tag = ใบที่ฟอร์มเปิดมา
  const ui = { edits: new Map(), picked: new Set(), pickedIn: null, saving: false, done: null, wrong: null, focus: "" };

  // ---------- สถานะของหน้า ----------
  // st = สถานะ หรือ "none" (ใบสั่งผลิตที่ยังไม่มีใบ) · why = เรื่องที่ต้องแก้ เก็บต่อท้ายสถานะ (st=fix.code) หน้าที่เรียกจึงล้างพร้อมกันได้
  const stateOf = (ctx) => {
    const [st, why] = String(ctx.params.get("st") ?? "").split(".");
    return { ...filterOf(st, why), q: ctx.q ?? "", ...pageOf(ctx) };
  };
  const filterOf = (st, why) => ({ st: [NONE, "fix", "ready", "approved"].includes(st) ? st : "", why: st === "fix" && R().STD_CAUSES.some((cause) => cause.id === why) ? why : "" });
  const pageOf = (ctx) => ({
    sel: ctx.params.get("sel") ?? "", n: Math.max(PAGE_ROWS, Math.min(5000, Number(ctx.params.get("n")) || PAGE_ROWS)),
  });
  const urlOf = (ctx, extra = {}) => { const now = { ...stateOf(ctx), ...extra }; return ctx.pageUrl({ view: "std", rev: null, ch: null, q: now.q || null, st: [now.st, now.why].filter(Boolean).join(".") || null, sel: now.sel || null, n: now.n > PAGE_ROWS ? now.n : null }); };
  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // ใบที่แสดงในรายการ: ทุกใบที่ยังไม่เลิกใช้ (ใบเก่าอยู่ในประวัติ Rev.)
  const sheetsOf = (ctx) => (ctx.data.standards ?? []).filter((row) => row.status !== "retired").map((sheet) => ({ sheet, state: R().standardState(sheet) }))
    .sort((a, b) => compare(a.sheet.itemCode, b.sheet.itemCode) || compare(a.sheet.color, b.sheet.color) || compare(a.sheet.customer, b.sheet.customer) || b.sheet.rev - a.sheet.rev);
  const matches = (sheet, q) => { const text = R().nameKey(`${sheet.itemCode} ${sheet.color} ${sheet.customer}`); return R().nameKey(q).split(" ").every((word) => text.includes(word)); };
  const causesOf = (sheet) => new Set(R().standardGaps(sheet).map(R().gapCause));
  const filtered = (all, now) => all.filter(({ sheet, state }) => (!now.st || state === now.st) && (!now.why || causesOf(sheet).has(now.why)) && matches(sheet, now.q));
  const byId = (ctx, id) => (ctx.data.standards ?? []).find((row) => row.id === id) ?? null;
  const nameOf = (sheet) => [sheet.itemCode, sheet.color, sheet.customer].filter(Boolean).join(" · ");
  const revText = (sheet) => `Rev.${sheet.rev}`;
  const tagOf = (sheet) => (sheet ? `${sheet.id}|${sheet.rev}|${sheet.status}|${sheet.updatedAt ?? ""}` : "");
  const rightsOf = (ctx) => ({ draft: ctx.can("draftStandard"), tol: ctx.can("setTolerance"), approve: ctx.can("approveStandard") });
  const draftOf = (ctx, sheet) => R().standardRevs(ctx.data, sheet).find((row) => row.status === "draft") ?? null;
  const recipeOf = (ctx, sheet) => R().standardRecipe(ctx.data, sheet, ctx.bomCompounds?.() ?? []);
  const openTols = (ctx, sheet) => R().standardOpenTols(sheet.values, R().standardTols(ctx.data));
  const fieldName = (path) => { const field = R().stdFieldOf(path); return field ? `${field.station === "oven" ? "Oven " : field.station === "hcm" ? "HCM " : ""}${field.label}` : path; };

  // ---------- ชิ้นเล็ก ----------
  const colorHtml = (color) => (color ? `<span class="rfs-color">${SWATCH[color.slice(0, 2).toUpperCase()] ? `<i style="background:${SWATCH[color.slice(0, 2).toUpperCase()]}" aria-hidden="true"></i>` : ""}${esc(color)}</span>` : "");
  const customerHtml = (sheet) => (sheet.customer ? `<em>${esc(sheet.customer)}</em>` : "");
  const badgeHtml = (ctx, state) => ctx.ui.badge(STATE_TONE[state], R().STD_STATES.find((row) => row.id === state)?.label ?? state);
  // ใส่เป็นช่วง (140-150) = ช่วงนั้นคือช่วงกัก ไม่ใช้ค่าเผื่อ
  const isRange = (text) => /\d\s*[-–]\s*\d/.test(String(text ?? ""));
  const inputId = (path) => `rfs-${path.replace(/\W/g, "-")}`;

  // ---------- รายการ ----------
  function rowHtml(ctx, { sheet, state }, now, openId) {
    // กรองตามเรื่องอยู่: บอกข้อของเรื่องนั้นก่อน
    const gaps = state === "fix" ? R().standardGaps(sheet).sort((a, b) => (R().gapCause(b) === now.why) - (R().gapCause(a) === now.why)) : [];
    const open = state === "fix" ? 0 : openTols(ctx, sheet).length;
    const note = gaps.length ? `<small class="is-fix">${esc(gaps[0].text)}${gaps.length > 1 ? ` และอีก ${gaps.length - 1}` : ""}</small>` : open ? `<small class="is-tol">ยังไม่มีค่าเผื่อ ${open} ค่า</small>` : "";
    const picking = now.st === "ready" && ctx.can("approveStandard");
    const twins = picking && R().standardTwins(ctx.data, sheet).length > 0;
    const twinId = `rfs-twin-${sheet.id}`;
    const tick = picking ? `<label class="rfs-tick"><input type="checkbox" data-rfs-pick="${esc(sheet.id)}"${ui.picked.has(sheet.id) ? " checked" : ""}${twins ? ` disabled aria-describedby="${esc(twinId)}"` : ""} aria-label="เลือก ${esc(nameOf(sheet))}"></label>` : "";
    const twinNote = twins ? `<small id="${esc(twinId)}">มีร่างซ้ำ เปิดใบแล้วอนุมัติทีละใบ</small>` : "";
    return `<li${picking ? ' class="is-pick"' : ""}>${tick}<button type="button" data-rfs-open="${esc(sheet.id)}"${sheet.id === openId ? ' class="is-open" aria-current="true"' : ""}>
      <span class="rfs-main"><strong>${esc(sheet.itemCode)}</strong><span>${colorHtml(sheet.color)}${customerHtml(sheet)}<span>${esc(revText(sheet))}</span></span>${twinNote}${note}</span>${editsOf(sheet.id).length ? ctx.ui.badge("info", "แก้ค้างไว้") : now.st ? "" : badgeHtml(ctx, state)}</button></li>`;
  }
  const pickable = (ctx, rows) => rows.filter(({ sheet }) => !R().standardTwins(ctx.data, sheet).length);
  const moreHtml = (list, shown) => (list.length > shown.length ? `<button class="btn rf-btn secondary rfs-more" type="button" data-rfs-more>แสดงเพิ่ม (อีก ${list.length - shown.length})</button>` : "");
  const notFoundHtml = (now, text) => `<div class="rfs-none"><p>${esc(now.q ? `ไม่พบใบที่ตรงกับ “${now.q}”` : text)}</p>${now.q ? '<button class="btn rf-btn secondary" type="button" data-rfs-clear>ล้างคำค้น</button>' : ""}</div>`;
  // ยังไม่มีใบ: หนึ่งแถวต่อรหัสยางของใบสั่งผลิตที่เปิดอยู่ (rules.standardMissing) · มีร่างแล้ว = ไปที่ร่าง ไม่ให้สร้างซ้ำ
  function needHtml(ctx, row, openId) {
    const { itemCode, color, orders, drafts } = row;
    const key = `${NEW}:${row.code}`;
    const dated = Number.isFinite(row.dueDate);
    const late = dated && R().ymd(row.dueDate) < R().ymd(ctx.now); // ส่งวันนี้ยังไม่เลยกำหนด
    const due = dated ? `<span${late ? ' class="is-late"' : ""}>${late ? "เลยกำหนดส่ง" : "กำหนดส่ง"} ${esc(R().fmtDate(row.dueDate))}</span>` : "";
    const note = !row.valid ? '<small class="is-fix">รหัสไม่ใช่รูปแบบ RB- ออกใบมาตรฐานไม่ได้</small>'
      : drafts.length ? `<small class="is-tol">${drafts.length > 1 ? `มีร่าง ${drafts.length} ใบ` : `มีร่างแล้ว ${esc(R().STD_STATES.find((state) => state.id === R().standardState(drafts[0])).label)}`}${row.needsNew ? " ใช้ได้เฉพาะลูกค้าบางราย" : ""}</small>` : "";
    const name = esc([itemCode, color].filter(Boolean).join(" "));
    const go = !drafts.length ? "" : drafts.length > 1 ? `<button class="btn rf-btn" type="button" data-rfs-drafts="${esc(itemCode)}" aria-label="ดูร่างของ ${name}">ดูร่าง</button>`
      : `<button class="btn rf-btn" type="button" data-rfs-open="${esc(drafts[0].id)}" aria-label="เปิดร่างของ ${name}">เปิดร่าง</button>`;
    const make = row.valid && row.needsNew && ctx.can("draftStandard") ? `<button class="btn rf-btn secondary" type="button" data-rfs-new="${esc(row.code)}" aria-label="สร้างใบของ ${name}">${touched(key) ? "กรอกต่อ" : "สร้างใบ"}</button>` : "";
    const open = drafts.some((sheet) => sheet.id === openId) || (openId && openId === key);
    return `<li class="rfs-need${open ? " is-open" : ""}"><span class="rfs-main"><strong>${esc(itemCode)}</strong><span>${colorHtml(color)}${due}</span><span>${esc(orders[0].id)}${orders.length > 1 ? ` และอีก ${orders.length - 1} ใบสั่งผลิต` : ""}</span>${note}</span><span class="rfs-acts">${go}${make}</span></li>`;
  }
  const needMatches = (row, q) => matches({ itemCode: row.code, color: row.itemCode, customer: row.orders.map((order) => `${order.customer ?? ""} ${order.id}`).join(" ") }, q);
  function needsHtml(ctx, now, openId) {
    const all = R().standardMissing(ctx.data);
    const list = all.filter((row) => needMatches(row, now.q));
    const shown = list.slice(0, now.n);
    if (!all.length) return '<div class="rfs-none"><p>ใบสั่งผลิตที่เปิดอยู่มีใบมาตรฐานใช้งานครบแล้ว</p></div>';
    return list.length ? `<ul>${shown.map((row) => needHtml(ctx, row, openId)).join("")}</ul>${moreHtml(list, shown)}` : notFoundHtml(now, "");
  }
  function rowsHtml(ctx, all, now, openId) {
    if (now.st === NONE) return needsHtml(ctx, now, openId);
    const list = filtered(all, now);
    const shown = list.slice(0, now.n);
    if (!all.length) return `<div class="rfs-none"><p>ยังไม่มีใบมาตรฐาน</p>${ctx.can("draftStandard") ? '<button class="btn rf-btn" type="button" data-rfs-new>สร้างใบแรก</button>' : ""}</div>`;
    if (!list.length) return notFoundHtml(now, `ไม่มีใบที่${R().STD_STATES.find((row) => row.id === now.st)?.label ?? "ตรงเงื่อนไข"}${now.why ? `เรื่อง${R().STD_CAUSES.find((cause) => cause.id === now.why).label}` : ""}`);
    const picking = now.st === "ready" && ctx.can("approveStandard");
    const can = picking ? pickable(ctx, shown) : [];
    const ids = can.map(({ sheet }) => sheet.id).filter((id) => ui.picked.has(id));
    const bar = can.length ? `<div class="rfs-all"><label><input type="checkbox" data-rfs-all${ids.length === can.length ? " checked" : ""}><span>เลือกทั้งหมดที่แสดง</span></label>${ids.length ? ctx.ui.openButton(`อนุมัติ ${ids.length} ใบ`, "standardApprove", { ids }, { className: "" }) : ""}</div>` : "";
    return `${bar}<ul>${shown.map((row) => rowHtml(ctx, row, now, openId)).join("")}</ul>${moreHtml(list, shown)}`;
  }
  function listHtml(ctx, all, now, openId) {
    const count = (state) => all.filter((row) => row.state === state).length;
    const chip = (id, label, n) => `<button type="button" data-rfs-st="${id}" aria-pressed="${now.st === id}">${esc(label)} <b>${n}</b></button>`;
    const chips = R().STD_STATES.filter((row) => row.id !== "retired").map((row) => chip(row.id, row.label, count(row.id))).join("");
    // รหัสที่สั่งผลิตแล้วแต่ยังไม่มีใบ ไม่ใช่สถานะของใบ จึงเป็นแถบแยก · ไม่มีเลยไม่แสดง
    const missing = R().standardMissing(ctx.data).length;
    const need = missing || now.st === NONE ? `<button type="button" class="rfs-needbar" data-rfs-st="${NONE}" aria-pressed="${now.st === NONE}">${icon("flag")}<span>สั่งผลิตแล้ว ยังไม่มีใบ</span><b>${missing}</b></button>` : "";
    // เรื่องที่ต้องแก้: กดซ้ำ = ทุกเรื่อง · ใบหนึ่งมีได้หลายเรื่อง
    const fixes = now.st === "fix" ? all.filter((row) => row.state === "fix").map(({ sheet }) => causesOf(sheet)) : [];
    const causes = R().STD_CAUSES.map((cause) => ({ ...cause, n: fixes.filter((set) => set.has(cause.id)).length })).filter((cause) => cause.n || cause.id === now.why);
    const whys = causes.length > 1 || now.why ? `<div class="rfs-whys" role="group" aria-label="เรื่องที่ต้องแก้">${causes.map((cause) => `<button type="button" data-rfs-why="${cause.id}" aria-pressed="${now.why === cause.id}">${esc(cause.label)} <b>${cause.n}</b></button>`).join("")}</div>` : "";
    return `<section class="card rfs-list" data-rfs-list aria-label="รายการใบมาตรฐาน"><div class="rfs-top">
        <label class="rfs-search">${icon("search")}<input type="search" id="rfs-q" data-rfs-q value="${esc(now.q)}" placeholder="รหัสยาง สี หรือลูกค้า" aria-label="ค้นหาใบมาตรฐาน" autocomplete="off" maxlength="100"></label>
        <div class="rfs-chips" role="group" aria-label="สถานะ">${chip("", "ทั้งหมด", all.length)}${chips}</div>${whys}${need}</div>
      <div class="rfs-rows" data-rfs-rows>${rowsHtml(ctx, all, now, openId)}</div></section>`;
  }

  // ---------- ใบ (อ่าน) ----------
  const MARK = Object.freeze({ hold: '<span class="rfs-mark is-hold" title="ค่าที่บันทึกหลุดช่วงนี้ = กักล็อต">กักล็อต</span>', record: '<span class="rfs-mark" title="บันทึกค่าจริง ไม่กักล็อต">บันทึก</span>', off: '<span class="rfs-mark is-off" title="บันทึกได้ แต่ยังไม่กักล็อตจนกว่าจะตั้งค่าเผื่อ">ยังไม่มีค่าเผื่อ</span>' });
  const withUnit = (text, unit) => `<b>${esc(text)}</b>${unit ? ` ${esc(unit)}` : ""}`;
  function readerOf(ctx, sheet, fillable) {
    const rules = R();
    const tols = rules.standardTols(ctx.data);
    const gaps = new Map((sheet.status === "draft" ? rules.standardGaps(sheet) : []).filter((gap) => rules.stdFieldOf(gap.path)).map((gap) => [gap.path, gap]));
    const fill = (field) => {
      const wrong = ui.wrong?.id === sheet.id && ui.wrong.path === field.path ? ui.wrong : null;
      if (!fillable) return `<span class="rfs-lack">${esc(gaps.get(field.path).text)}</span>`;
      return `<span class="rfs-fill"><input type="text" inputmode="${field.kind === "text" ? "text" : "decimal"}" id="${inputId(`fill.${field.path}`)}" data-rfs-fill="${esc(field.path)}" value="${esc(wrong?.value ?? "")}" aria-label="${esc(fieldName(field.path))}" placeholder="กรอก" autocomplete="off"${wrong ? ' aria-invalid="true"' : ""}><button type="button" data-rfs-fill-ok="${esc(field.path)}"${ui.saving ? " disabled" : ""}>ใส่ค่า</button></span>${wrong ? `<p class="rfs-error" role="alert">${esc(wrong.text)}</p>` : ""}`;
    };
    // { text, mark, missing } ของหนึ่งช่อง · ไม่มีค่าและไม่ได้ขาด = null (ไม่แสดง)
    return (field) => {
      if (gaps.has(field.path)) return { missing: true, html: fill(field), mark: "" };
      const value = rules.stdValueAt(sheet.values, field);
      if (value === undefined || value === "" || value === null) return null;
      if (field.kind === "pair") {
        const pair = rules.withTol(value, field.tolKey ? tols[field.tolKey] : null);
        return { html: withUnit(rules.pairText(pair).replace("±", " ± "), field.unit), mark: rules.pairHolds(pair) ? MARK.hold : MARK.off };
      }
      const text = field.kind === "rpm" ? value.join(" หรือ ") : String(value);
      return { html: withUnit(text, field.kind === "text" && !/^[\d\s.,/×x*–-]+$/.test(text) ? "" : field.unit), mark: MARK[field.use] ?? "" };
    };
  }
  function flowHtml(ctx, sheet, { fillable = false } = {}) {
    const rules = R();
    const read = readerOf(ctx, sheet, fillable);
    const cell = (field, label = field.label) => { const got = read(field); return got ? `<div${got.missing ? ' class="is-missing"' : ""}><dt>${esc(label)}</dt><dd>${got.html}${got.mark}</dd></div>` : ""; };
    const fields = (station) => rules.STD_FIELDS.filter((field) => field.station === station);
    const body = {
      mix() {
        const notes = sheet.values.mix?.notes ?? [];
        const stages = [1, 2].map((stage) => {
          const cells = fields("mix").filter((field) => field.stage === stage).map((field) => cell(field, field.label.replace(/^ขั้น \d /, ""))).join("");
          return cells ? `<h4>ขั้น ${stage}</h4><dl>${cells}</dl>` : "";
        }).join("");
        // ค่าที่ใบไม่ให้ ตอนผสมใช้ของสูตรยาง
        const recipe = recipeOf(ctx, sheet);
        const gaps = recipe ? rules.standardMixGaps(sheet.values) : [];
        const from = gaps.length ? `<p class="rfs-muted">${esc(stages ? `ใช้ของสูตร ${recipe.id} Rev.${recipe.revision}: ${gaps.join(" · ")}` : `ตัวเลขการผสมใช้ของสูตร ${recipe.id} Rev.${recipe.revision}`)}</p>` : "";
        return `${notes.length ? `<ul class="rfs-notes">${notes.map((note) => `<li>${esc(note)}</li>`).join("")}</ul>` : ""}${stages}${from}${sheet.values.mix?.noColor ? '<p class="rfs-muted">ไม่ผสมสี</p>' : ""}`;
      },
      hcm() {
        if (!sheet.values.hcm) return '<p class="rfs-muted">สินค้านี้อบ Oven อย่างเดียว</p>';
        const cabinets = rules.HCM_CABINETS.map((cab) => {
          const [temp, speed] = fields("hcm").filter((field) => field.cab === cab).map(read);
          return `<li${temp?.missing || speed?.missing ? ' class="is-missing"' : ""}><span>ตู้ ${cab}</span><div>${temp ? `${temp.html}${temp.mark}` : ""}</div><div class="rfs-belt"><small>สายพาน</small> ${speed?.html ?? ""}</div></li>`;
        }).join("");
        const rest = fields("hcm").filter((field) => !field.cab).map((field) => cell(field)).join("");
        return `<ol class="rfs-line">${cabinets}</ol>${rest ? `<dl>${rest}</dl>` : ""}`;
      },
    };
    return `<ol class="rfs-flow">${rules.STD_STATIONS.map((station) => {
      let html = body[station.id] ? body[station.id]() : fields(station.id).map((field) => cell(field)).join("");
      if (html && !body[station.id]) html = `<dl>${html}</dl>`;
      if (station.id === "extrusion" && sheet.status === "draft" && rules.standardGaps(sheet).some((gap) => gap.path === "raw")) html += '<p class="rfs-lack">ไม่มีขนาดยางดิบ</p>';
      return html ? `<li><span class="rfs-node" aria-hidden="true">${icon(STATION_ICON[station.id])}</span><div><h3>${esc(station.label)}</h3>${html}</div></li>` : "";
    }).join("")}</ol>`;
  }
  // หัวใบ: รหัส รูปทรง สี ลูกค้า Rev.
  function headHtml(ctx, sheet, { back = true, title = "" } = {}) {
    const shape = R().STD_SHAPES[R().stdCode(sheet.itemCode).type]?.label;
    return `<header>${back ? `<button type="button" class="rfs-back" data-rfs-back aria-label="กลับไปรายการ"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>` : ""}<div><h2 tabindex="-1">${esc(title || sheet.itemCode)}</h2><p>${title && sheet.itemCode ? `<span>${esc(sheet.itemCode)}</span>` : ""}${shape ? `<span>ยาง${esc(shape)}</span>` : ""}${colorHtml(sheet.color)}${sheet.customer ? `<span>เฉพาะ ${esc(sheet.customer)}</span>` : ""}</p></div>${sheet.rev ? `<p class="rfs-rev">${esc(revText(sheet))}</p>` : ""}</header>`;
  }
  // ข้อที่แก้ในช่องของใบไม่ได้: รหัส สี และปัญหาที่ติดมาจากใบเดิม (นำเข้า) · "แก้แล้ว" = เอาข้อนั้นออก
  function issuesHtml(sheet, may) {
    if (sheet.status !== "draft") return "";
    const list = R().standardGaps(sheet).filter((gap) => gap.issue || ["itemCode", "color"].includes(gap.path));
    if (!list.length) return "";
    return `<ul class="rfs-issues">${list.map((gap) => `<li><span>${esc(gap.text)}</span>${gap.issue && may.draft ? `<button type="button" class="btn rf-btn secondary small" data-rfs-issue="${esc(JSON.stringify({ path: gap.path, text: gap.text }))}"${ui.saving ? " disabled" : ""}>แก้แล้ว</button>` : ""}</li>`).join("")}</ul>`;
  }
  function historyHtml(ctx, sheet) {
    const revs = R().standardRevs(ctx.data, sheet);
    if (revs.length < 2) return "";
    return `<section class="rfs-revs"><h3>ประวัติ Rev.</h3><ol>${revs.map((row) => `<li><button type="button" data-rfs-open="${esc(row.id)}"${row.id === sheet.id ? ' aria-current="true"' : ""}><strong>${esc(revText(row))}</strong><span>${esc(stampText(row))}</span>${badgeHtml(ctx, R().standardState(row))}</button></li>`).join("")}</ol></section>`;
  }
  const stampText = (sheet) => (sheet.approvedAt ? `อนุมัติโดย ${sheet.approvedBy || "-"} · ${R().fmtDate(sheet.approvedAt)}` : `แก้ล่าสุดโดย ${sheet.updatedBy || sheet.createdBy || "-"} · ${R().fmtDate(sheet.updatedAt ?? sheet.createdAt)}`);
  function footerHtml(ctx, sheet, may) {
    const state = R().standardState(sheet);
    const off = ui.saving ? " disabled" : "";
    const edit = (label, key, tone = "secondary") => `<button class="btn rf-btn ${tone}" type="button" data-rfs-edit="${esc(key)}"${off}>${label}</button>`;
    const buttons = [];
    if (sheet.status === "draft") {
      if (may.draft || may.tol) buttons.push(edit("แก้ร่าง", sheet.id, state === "fix" ? "" : "secondary"));
      if (state === "ready" && may.approve) buttons.push(ctx.ui.openButton("อนุมัติใบนี้", "standardApprove", { ids: [sheet.id] }, { className: "" }));
    } else if (sheet.status === "approved") {
      const draft = draftOf(ctx, sheet);
      if (may.draft && !sheet.customer) buttons.push(edit("ทำใบเฉพาะลูกค้า", `for:${sheet.id}`));
      if (draft) buttons.push(`<button class="btn rf-btn" type="button" data-rfs-open="${esc(draft.id)}">เปิดร่าง ${esc(revText(draft))}</button>`);
      else if (may.draft || may.tol) buttons.push(edit("ออก Rev. ใหม่", `rev:${sheet.id}`, ""));
    }
    return `<footer><p>${esc(stampText(sheet))}</p>${buttons.length ? `<div>${buttons.join("")}</div>` : ""}</footer>`;
  }
  function sheetHtml(ctx, sheet) {
    const may = rightsOf(ctx);
    return `<article class="card rfs-sheet">${headHtml(ctx, sheet)}<div class="rfs-body">${doneHtml()}${issuesHtml(sheet, may)}${flowHtml(ctx, sheet, { fillable: may.draft })}${historyHtml(ctx, sheet)}</div>${footerHtml(ctx, sheet, may)}</article>`;
  }
  const doneHtml = () => (ui.done ? `<p class="rfs-done" role="status" tabindex="-1" data-rfs-done>${icon("approve")}<span>${esc(ui.done)}</span></p>` : "");

  // ---------- ฟอร์ม (สร้าง แก้ร่าง ออก Rev. ใหม่ ใบเฉพาะลูกค้า) ----------
  // ค่าตั้งต้นของฟอร์ม · ใบเฉพาะลูกค้าเป็นใบใหม่: คนที่กำหนดค่าเผื่อไม่ได้เริ่มโดยไม่มีค่าเผื่อของใบเดิม (คัดลอกมาจะบันทึกไม่ผ่านสิทธิ์)
  function formOf(ctx, edit) {
    const form = R().standardForm(edit.sheet);
    // รหัสจากใบสั่งผลิต: เติมสีให้เฉพาะเมื่ออยู่ในรหัส
    if (edit.code) { const { code, color } = R().stdCode(edit.code); Object.assign(form, { itemCode: code, color }); }
    if (edit.key.startsWith("for:") && !ctx.can("setTolerance")) for (const path of Object.keys(form)) if (path.endsWith(".tol")) form[path] = "";
    return form;
  }
  // กุญแจของฟอร์ม → { key, sheet (ใบที่ตั้งต้น), id (ร่างที่แก้), lockHead } · null = เปิดไม่ได้แล้ว
  function editOf(ctx, key) {
    if (isNew(key)) return { key, sheet: null, id: null, lockHead: false, title: "สร้างใบมาตรฐาน", code: key.slice(NEW.length + 1) };
    const [kind, ref] = /^(rev|for):/.test(key) ? [key.slice(0, 3), key.slice(4)] : ["", key];
    const sheet = byId(ctx, ref);
    if (!sheet) return null;
    if (kind === "rev") return sheet.status === "approved" ? { key, sheet, id: null, lockHead: true, title: `ออก Rev.${sheet.rev + 1}` } : null;
    if (kind === "for") return sheet.status === "approved" ? { key, sheet, id: null, lockHead: false, title: "ใบเฉพาะลูกค้า" } : null;
    return sheet.status === "draft" ? { key, sheet, id: sheet.id, lockHead: R().standardRevs(ctx.data, sheet).length > 1, title: "แก้ร่าง" } : null;
  }
  function startEdit(ctx, key) {
    const edit = editOf(ctx, key);
    if (!edit) return false;
    if (!ui.edits.has(key)) openForm(ctx, edit);
    return true;
  }
  // opened = ค่าตอนเปิดฟอร์ม (ใช้ดูว่าแก้ช่องไหนแล้วบ้าง) · from / moves / notes = ใบที่ค่าในฟอร์มถูกย้ายมา และข้อความของการย้าย (settle)
  function openForm(ctx, edit) {
    const form = formOf(ctx, edit);
    ui.edits.set(edit.key, { form, opened: { ...form }, tag: tagOf(edit.sheet), errors: {}, message: "", from: [], moves: [], notes: [] });
  }
  const editedPaths = ({ form, opened }) => Object.keys(form).filter((path) => (form[path] ?? "") !== (opened[path] ?? ""));
  const HEAD_NAMES = { itemCode: "รหัสยาง", color: "สี", customer: "ลูกค้า" };
  // ใบที่ฟอร์มเปิดมาถูกอนุมัติหรือถูกแทนระหว่างกรอก: ย้ายเฉพาะช่องที่ผู้ใช้แก้ไปต่อบนใบที่ใช้งานอยู่ ช่องอื่นเป็นค่าของใบนั้น (ไม่ย้อนค่าที่คนอื่นเพิ่งอนุมัติ)
  // ช่องที่แก้ทั้งสองฝ่าย หรือค่าที่ย้ายมาใช้ไม่ได้ บอกไว้ใน notes ซึ่งตามฟอร์มไปจนกว่าจะบันทึกหรือทิ้ง · คืนกุญแจที่ใช้ต่อ หรือ "" = ไม่มีอะไรต้องเก็บ
  function settle(ctx, key) {
    if (!ui.edits.has(key) || editOf(ctx, key)) return key;
    const from = byId(ctx, key.replace(/^(rev|for):/, ""));
    const live = from ? R().standardRevs(ctx.data, from).find((row) => row.status === "approved") : null;
    const old = ui.edits.get(key);
    const mine = editedPaths(old);
    ui.edits.delete(key);
    if (!live || !(mine.length || old.notes.length)) return "";
    const edit = editOf(ctx, `${key.startsWith("for:") ? "for" : "rev"}:${live.id}`);
    if (!ui.edits.has(edit.key)) openForm(ctx, edit);
    const draft = ui.edits.get(edit.key);
    const before = new Set(editedPaths(draft));
    const rev = revText(live);
    const nameOfPath = (path) => HEAD_NAMES[path] ?? R().stdFieldName(path);
    const shown = (path, value) => (path === "hcm.on" ? (value ? "มี" : "ไม่มี") : R().stdFieldOf(path)?.kind === "flag" ? (value ? "ใช่" : "ไม่ใช่") : String(value ?? "").split("\n").join(" / ") || "ว่าง");
    const changed = (path) => (draft.opened[path] ?? "") !== (old.opened[path] ?? "");
    // หัวใบของ Rev. ใหม่แก้ไม่ได้ · ที่แก้แล้วตรงกับใบที่ใช้งานอยู่ไม่ต้องบอก
    const locked = (path) => edit.lockHead && Boolean(HEAD_NAMES[path]);
    const sameHead = (path) => (path === "itemCode" ? R().stdCode(old.form[path]).code === live.itemCode : R().nameKey(old.form[path]) === R().nameKey(live[path]));
    const head = mine.filter((path) => locked(path) && !sameHead(path));
    const taken = mine.filter((path) => !locked(path) && before.has(path) && draft.form[path] !== old.form[path]);
    let moved = mine.filter((path) => !locked(path) && !taken.includes(path));
    for (const path of moved) draft.form[path] = old.form[path];
    // ค่าเผื่อของค่าที่ใบให้เป็นช่วงแล้ว ใช้ไม่ได้
    const ranged = moved.filter((path) => path.endsWith(".tol") && draft.form[path] && isRange(draft.form[path.slice(0, -4)]));
    for (const path of ranged) draft.form[path] = draft.opened[path];
    moved = moved.filter((path) => !ranged.includes(path));
    // ฟอร์มไม่มีขั้น HCM: ค่าของตู้ไม่แสดงและไม่ถูกบันทึก
    const cabinet = (path) => /^hcm\.(?!on$)/.test(path);
    const noHcm = !draft.form["hcm.on"];
    const closed = noHcm && moved.includes("hcm.on");
    const both = moved.filter((path) => !(noHcm && cabinet(path)) && changed(path) && draft.opened[path] !== draft.form[path]);
    draft.notes.push(...old.notes, ...[
      both.length ? `${rev} แก้ช่องเดียวกับคุณ ฟอร์มนี้ใช้ค่าที่คุณกรอก: ${both.map((path) => `${nameOfPath(path)} (${rev} ใช้ ${shown(path, draft.opened[path])})`).join(", ")}` : "",
      ranged.length ? `ค่าที่คุณกรอกไม่ได้ใช้ เพราะ ${rev} ให้ค่านั้นเป็นช่วงแล้ว: ${ranged.map((path) => `${nameOfPath(path)} ${shown(path, old.form[path])}`).join(", ")}` : "",
      closed && draft.opened["hcm.on"] && Object.keys(draft.opened).some((path) => cabinet(path) && changed(path)) ? `${rev} แก้ค่า HCM ด้วย แต่ฟอร์มนี้ไม่มีขั้น HCM ตามที่คุณเลือก` : "",
      noHcm && !closed && moved.some(cabinet) ? `ค่า HCM ที่คุณกรอกไม่ได้ใช้ เพราะ${draft.opened["hcm.on"] ? "ฟอร์มนี้ปิดขั้น HCM ไว้" : ` ${rev} ไม่มีขั้น HCM`}` : "",
      taken.length ? `ฟอร์มนี้แก้ช่องเดียวกันค้างไว้ก่อนแล้ว จึงไม่ได้ย้ายค่าเหล่านี้มา: ${taken.map((path) => `${nameOfPath(path)} ${shown(path, old.form[path])}`).join(", ")}` : "",
      head.length ? `ไม่ได้ย้าย${head.map((path) => `${nameOfPath(path)}ที่แก้เป็น ${shown(path, old.form[path])}`).join(" ")} เพราะ Rev. ใหม่ใช้รหัสยาง สี และลูกค้าเดิม ถ้าต้องเปลี่ยนให้สร้างใบใหม่` : "",
    ].filter(Boolean));
    const edited = editedPaths(draft).length > 0;
    // ใบที่ใช้งานอยู่มีค่าที่กรอกครบแล้ว
    if (!edited && !draft.notes.length) { ui.edits.delete(edit.key); return ""; }
    draft.from.push(...old.from, from.id);
    draft.moves.push(`${nameOf(from)} ${revText(from)} ${live.id === from.id ? "เพิ่งถูกอนุมัติ" : `ถูกแทนด้วย ${rev} `}โดย ${live.approvedBy || "ผู้อื่น"}${edited ? ` ช่องที่คุณแก้ย้ายมาแล้วแต่ยังไม่ได้บันทึก ตรวจแล้วกดบันทึกเป็นร่าง${edit.lockHead ? ` Rev.${live.rev + 1}` : "ใหม่"}` : ""}`);
    draft.message = [...draft.moves, ...draft.notes].join("\n");
    return edit.key;
  }
  const touched = (key) => ui.edits.has(key) && editedPaths(ui.edits.get(key)).length > 0;
  // ฟอร์มของใบนี้ที่กรอกค้างไว้จริง หรือมีข้อความที่ยังไม่ได้จัดการ (เปิดฟอร์มแล้วไม่ได้แก้ไม่นับ)
  const editsOf = (id) => [id, `rev:${id}`, `for:${id}`].filter((key) => touched(key) || ui.edits.get(key)?.notes.length > 0);
  // URL อาจยังชี้ใบที่ค่าถูกย้ายออกมา (from)
  const keyOfSel = (sel) => (sel ? [...ui.edits].find(([key, draft]) => key === sel || key === `rev:${sel}` || key === `for:${sel}` || draft.from.includes(sel))?.[0] ?? "" : "");
  function formHtml(ctx, edit) {
    const rules = R();
    const draft = ui.edits.get(edit.key);
    const { form } = draft;
    const may = rightsOf(ctx);
    const tols = rules.standardTols(ctx.data);
    const off = (right) => (ui.saving || !right ? " disabled" : "");
    const errorHtml = (path) => (draft.errors[path] ? `<p class="rfs-error" role="alert">${esc(draft.errors[path])}</p>` : "");
    const input = (path, { label, mode = "text", right = may.draft, list = "", placeholder = "", title = "", max = 200 } = {}) => `<input type="text" id="${inputId(path)}" data-rfs-f="${esc(path)}" value="${esc(form[path] ?? "")}" inputmode="${mode}" maxlength="${max}" autocomplete="off"${label ? ` aria-label="${esc(label)}"` : ""}${list ? ` list="${list}"` : ""}${placeholder ? ` placeholder="${esc(placeholder)}"` : ""}${title ? ` title="${esc(title)}"` : ""}${draft.errors[path] ? ' aria-invalid="true"' : ""}${off(right)}>`;
    const need = new Set(rules.standardGaps({ ...rules.standardPayload(form), values: rules.standardValues(rules.standardPayload(form).values).values }).map((gap) => gap.path));
    const shape = rules.STD_SHAPES[rules.stdCode(form.itemCode).type];
    const always = new Set(["extrusion.plate", "extrusion.rpm", "oven.temp", "oven.min", ...(shape?.raw ?? []).map((id) => `raw.${id}`)]);
    const required = (field) => always.has(field.path) || Boolean(field.cab);
    const control = (field, label = field.label) => {
      const mark = required(field) ? ' <span class="field-required">(จำเป็น)</span>' : "";
      const wide = field.kind === "notes" || field.path === "step3.note" ? " is-wide" : "";
      const body = field.kind === "notes" ? `<textarea id="${inputId(field.path)}" data-rfs-f="${esc(field.path)}" rows="4" placeholder="หนึ่งข้อต่อหนึ่งบรรทัด"${off(may.draft)}>${esc(form[field.path])}</textarea>`
        : field.kind === "pair" ? `<span class="rfs-pair${isRange(form[field.path]) ? " is-range" : ""}"><span class="rfs-box">${input(field.path, { mode: "decimal", title: "ใส่เป็นช่วงได้ เช่น 140-150" })}</span><span class="rfs-box is-tol"><span aria-hidden="true">±</span>${input(`${field.path}.tol`, { label: `ค่าเผื่อ${label}`, mode: "decimal", right: may.tol, placeholder: field.tolKey && tols[field.tolKey] !== null ? String(tols[field.tolKey]) : "ไม่กัก", title: field.tolKey && tols[field.tolKey] !== null ? "เว้นว่าง = ใช้ค่าเผื่อกลาง" : "เว้นว่าง = บันทึกได้ แต่ไม่กักล็อต" })}</span><span>${esc(field.unit)}</span></span>`
          : `<span class="rfs-box">${input(field.path, { mode: field.kind === "number" ? "decimal" : "text", title: field.kind === "rpm" ? "ใส่ได้หลายค่า คั่นด้วย / เช่น 40 / 45" : field.path === "mix.2.dumpTemp" ? "เว้นว่าง = ไม่ต้องกรอกตอนผสม" : field.stage && field.key !== "mixerMax" ? "เว้นว่าง = ใช้ของสูตรยาง" : "" })}${field.unit ? `<span>${esc(field.unit)}</span>` : ""}</span>`;
      return `<div class="rfs-field${wide}${draft.errors[field.path] || draft.errors[`${field.path}.tol`] ? " is-error" : need.has(field.path) && required(field) ? " is-need" : ""}"><label for="${inputId(field.path)}">${esc(label)}${mark}</label>${body}${errorHtml(field.path)}${field.kind === "pair" ? errorHtml(`${field.path}.tol`) : ""}</div>`;
    };
    const of = (station) => rules.STD_FIELDS.filter((field) => field.station === station);
    const group = (html) => `<div class="rfs-fields">${html}</div>`;
    const body = {
      mix: () => `${group(control(of("mix")[0]))}${[1, 2].map((stage) => `<h4>ขั้น ${stage}</h4>${group(of("mix").filter((field) => field.stage === stage).map((field) => control(field, field.label.replace(/^ขั้น \d /, ""))).join(""))}`).join("")}${of("mix").filter((field) => field.kind === "flag").map((field) => `<label class="rfs-switch"><input type="checkbox" id="${inputId(field.path)}" data-rfs-flag="${esc(field.path)}"${form[field.path] ? " checked" : ""}${off(may.draft)}><span>${esc(field.label)}</span></label>`).join("")}`,
      extrusion: () => group(of("extrusion").filter((field) => !field.raw || !shape?.raw.length || shape.raw.includes(field.raw) || form[field.path]).map((field) => control(field)).join("")),
      hcm: () => `<label class="rfs-switch"><input type="checkbox" data-rfs-hcm${form["hcm.on"] ? " checked" : ""}${off(may.draft)}><span>อบ HCM ต่อจาก Oven</span></label>${form["hcm.on"] ? `<ol class="rfs-line is-form">${rules.HCM_CABINETS.map((cab) => `<li><span>ตู้ ${cab}</span>${of("hcm").filter((field) => field.cab === cab).map((field) => control(field, field.path.endsWith("temp") ? "อุณหภูมิ" : "สายพาน")).join("")}</li>`).join("")}</ol>${group(of("hcm").filter((field) => !field.cab).map((field) => control(field)).join(""))}` : ""}`,
    };
    const headField = (path, label, extra) => `<div class="rfs-field${draft.errors[path] ? " is-error" : ""}"><label for="${inputId(path)}">${label}</label><span class="rfs-box">${input(path, extra)}</span>${errorHtml(path)}</div>`;
    const head = edit.lockHead ? "" : `<section class="rfs-headform"><div class="rfs-fields">
        ${headField("itemCode", 'รหัสยาง <span class="field-required">(จำเป็น)</span>', { list: "rfs-codes", placeholder: "RB-สูตรยาง-รูปทรง-ยาว-รู/หนา-วงนอก", max: 80 })}
        ${headField("color", 'สี <span class="field-required">(จำเป็น)</span>', { list: "rfs-colors", max: 40 })}
        ${headField("customer", edit.key.startsWith("for:") ? 'ลูกค้า <span class="field-required">(จำเป็น)</span>' : "ลูกค้า", { list: "rfs-customers", placeholder: edit.key.startsWith("for:") ? "" : "เว้นว่าง = ใช้กับทุกลูกค้า", max: 120 })}</div>${datalistsHtml(ctx)}</section>`;
    const shown = { itemCode: edit.lockHead ? edit.sheet.itemCode : rules.stdCode(form.itemCode).code, color: edit.lockHead ? edit.sheet.color : form.color, customer: edit.lockHead ? edit.sheet.customer : form.customer };
    const note = !may.draft && may.tol ? '<p class="rfs-muted">บัญชีนี้แก้ได้เฉพาะค่าเผื่อ</p>' : may.draft && !may.tol ? `<p class="rfs-muted">ค่าเผื่อแก้ได้เฉพาะหัวหน้า RB หรือหัวหน้า QA${edit.key.startsWith("for:") ? " ใบนี้จึงเริ่มโดยไม่มีค่าเผื่อของใบเดิม" : ""}</p>` : "";
    return `<form class="card rfs-sheet is-form" novalidate data-rfs-form="${esc(edit.key)}">${headHtml(ctx, shown, { title: edit.title })}<div class="rfs-body">
        ${draft.message ? `<div class="rfs-alert" role="alert" tabindex="-1">${draft.message.split("\n").map((line) => `<p>${esc(line)}</p>`).join("")}${draft.stale ? '<button class="btn rf-btn secondary small" type="button" data-rfs-refresh>ทิ้งค่าที่กรอก แล้วเปิดค่าล่าสุด</button>' : ""}</div>` : ""}${note}${head}
        <ol class="rfs-flow">${rules.STD_STATIONS.map((station) => `<li><span class="rfs-node" aria-hidden="true">${icon(STATION_ICON[station.id])}</span><div><h3>${esc(station.label)}</h3>${body[station.id] ? body[station.id]() : group(of(station.id).map((field) => control(field)).join(""))}</div></li>`).join("")}</ol></div>
      <footer><button class="btn rf-btn secondary" type="button" data-rfs-cancel${ui.saving ? " disabled" : ""}>ทิ้งที่แก้</button><button class="btn rf-btn" type="submit"${ui.saving ? " disabled" : ""}>${ui.saving ? "กำลังบันทึก…" : "บันทึกร่าง"}</button></footer></form>`;
  }
  // ตัวเลือกช่วยพิมพ์: รหัสยางจาก BOM (โหลดแล้ว) สีและลูกค้าที่เคยใช้
  function datalistsHtml(ctx) {
    const uniq = (list) => [...new Set(list.filter(Boolean))].sort();
    const items = (ctx.bomItems?.() ?? []).map((item) => item.code).filter((code) => /^RB-/i.test(code ?? ""));
    const codes = uniq([...items, ...(ctx.data.orders ?? []).map((order) => R().orderItemCode(order)).filter((code) => /^RB-/i.test(code))]);
    const list = (id, values) => `<datalist id="${id}">${values.map((value) => `<option value="${esc(value)}"></option>`).join("")}</datalist>`;
    return list("rfs-codes", codes) + list("rfs-colors", uniq([...codes.map((code) => R().stdCode(code).color), ...(ctx.data.standards ?? []).map((row) => row.color)])) + list("rfs-customers", uniq([...(ctx.data.orders ?? []).map((order) => order.customer), ...(ctx.data.standards ?? []).map((row) => row.customer)]));
  }

  // ---------- หน้า ----------
  function pageHtml(ctx) {
    const now = stateOf(ctx);
    const all = sheetsOf(ctx);
    if (ui.pickedIn !== now.st) { ui.picked.clear(); ui.pickedIn = now.st; }
    if (isNew(now.sel) && ctx.can("draftStandard")) startEdit(ctx, now.sel);
    for (const key of [...ui.edits.keys()]) settle(ctx, key);
    const key = isNew(now.sel) ? now.sel : keyOfSel(now.sel);
    const edit = key && ui.edits.has(key) ? editOf(ctx, key) : null;
    if (key && !edit) ui.edits.delete(key);
    const list = filtered(all, now);
    const sheet = byId(ctx, now.sel) ?? (isNew(now.sel) ? null : list[0]?.sheet ?? null);
    const side = edit ? formHtml(ctx, edit) : sheet ? sheetHtml(ctx, sheet) : "";
    return `<div class="rfs-page${now.sel && side ? " has-open" : ""}${side ? "" : " is-alone"}">${side ? "" : doneHtml()}${listHtml(ctx, all, now, edit ? edit.sheet?.id ?? key : sheet?.id)}${side}</div>`;
  }

  // ---------- บันทึก ----------
  const errorText = (error) => { try { return typeof root.friendlyError === "function" ? root.friendlyError(error) : error?.message; } catch { return error?.message; } };
  async function send(host, payload, { fail, done }) {
    const ctx = host.now();
    const result = ctx.store.run("saveStandard", payload);
    if (!result.ok) { fail(result.error); return; }
    ui.saving = true;
    host.paint();
    const outcome = result.saving ? await result.saving : { ok: true };
    ui.saving = false;
    if (!outcome.ok) { fail(outcome.error); return; }
    const after = host.now();
    const saved = byId(after, result.result) ?? R().standardRevs(after.data, headOf(payload)).find((row) => row.status === "draft");
    done(saved, after);
  }
  const savedText = (sheet) => `บันทึก ${nameOf(sheet)} ${revText(sheet)} แล้ว สถานะ${R().STD_STATES.find((row) => row.id === R().standardState(sheet)).label}`;
  const headOf = (payload) => { const item = R().stdCode(payload.itemCode); return { ...payload, itemCode: item.code, color: payload.color || item.color }; };
  function saveForm(host, key) {
    const ctx = host.now();
    if (ui.saving) return;
    // ฟอร์มถูกย้ายไปใบอื่นแล้ว (settle): วาดใหม่ให้ตรวจก่อน ไม่บันทึกทันที
    const at = settle(ctx, key);
    if (!at) ui.done = "ไม่มีค่าที่ต่างจากใบที่ใช้งานอยู่ จึงไม่ได้บันทึก";
    if (at !== key || !ui.edits.has(key)) { host.paint(at ? { error: true } : { focus: "[data-rfs-done]" }); return; }
    const edit = editOf(ctx, key);
    const draft = ui.edits.get(key);
    if (!edit) return;
    Object.assign(draft, { errors: {}, message: "", moves: [], notes: [], stale: false });
    const fail = (error) => {
      const known = (error?.fields ?? []).map((row) => [row.path, row.text]);
      Object.assign(draft, { errors: Object.fromEntries(known.reverse()), message: known.length ? "" : errorText(error) });
      // ช่องที่ผิดอยู่ในรายการของฟอร์มไม่ได้ทุกช่อง (เช่น คำแนะนำข้อที่ n): บอกบนหัวฟอร์มด้วย
      if (known.length && !known.some(([path]) => ["itemCode", "color", "customer"].includes(path) || R().stdFieldOf(path.replace(/\.tol$/, "")))) draft.message = known[0][1];
      host.paint({ error: true });
    };
    // ใบที่ฟอร์มเปิดมาถูกแก้โดยคนอื่นระหว่างนั้น: ไม่เขียนทับ
    if (draft.tag !== tagOf(edit.sheet)) { draft.stale = true; draft.message = `${edit.sheet ? nameOf(edit.sheet) : "ใบนี้"} เพิ่งถูกแก้โดย ${edit.sheet?.updatedBy || "ผู้อื่น"} ค่าที่กรอกยังไม่ได้บันทึก`; host.paint({ error: true }); return; }
    const payload = { ...R().standardPayload(draft.form), ...(edit.id ? { id: edit.id } : {}) };
    if (edit.lockHead) Object.assign(payload, { itemCode: edit.sheet.itemCode, color: edit.sheet.color, customer: edit.sheet.customer });
    if (!String(payload.itemCode).trim()) { fail({ fields: [{ path: "itemCode", text: "กรุณากรอกรหัสยาง" }] }); return; }
    if (key.startsWith("for:") && !String(payload.customer).trim()) { fail({ fields: [{ path: "customer", text: "กรุณากรอกชื่อลูกค้า" }] }); return; }
    // รหัส สี และลูกค้านี้มีใบใช้งานอยู่แล้ว: คนที่กำหนดค่าเผื่อไม่ได้ต้องเริ่มจากใบนั้น (ฐานข้อมูลเทียบค่าเผื่อกับใบนั้นและไม่รับใบที่เริ่มเปล่า)
    if (!edit.id && !edit.lockHead && !ctx.can("setTolerance")) {
      const used = R().standardRevs(ctx.data, headOf(payload)).find((row) => row.status === "approved");
      if (used && R().standardTolsChanged(used.values, R().standardValues(payload.values).values)) {
        fail({ fields: [{ path: String(payload.customer).trim() ? "customer" : "itemCode", text: `มีใบ ${nameOf(used)} ${revText(used)} ใช้งานอยู่แล้ว ให้เปิดใบนั้นแล้วกดออก Rev. ใหม่` }] });
        return;
      }
    }
    if (key.startsWith("rev:") && !R().standardChanges(edit.sheet, { ...payload, values: R().standardValues(payload.values).values }).length && !R().standardValues(payload.values).errors.length) { draft.message = "ยังไม่ได้แก้ค่าไหนจาก Rev. ที่ใช้งานอยู่"; host.paint({ error: true }); return; }
    send(host, payload, { fail, done: (saved) => { ui.edits.delete(key); finish(host, saved); } });
  }
  // แก้ใบจากหน้าอ่าน: กรอกช่องที่ขาด หรือกด "แก้แล้ว"
  function patchSheet(host, id, change, wrongAt) {
    const sheet = byId(host.now(), id);
    if (!sheet || ui.saving) return;
    ui.wrong = null;
    ui.done = null;
    const payload = change({ ...R().standardPayload(R().standardForm(sheet)), id });
    send(host, payload, {
      fail: (error) => { ui.wrong = wrongAt ? { id, ...wrongAt, text: errorText(error) } : null; if (!wrongAt) root.showToast?.(errorText(error), "error"); host.paint({ focus: wrongAt ? `[data-rfs-fill="${wrongAt.path}"]` : "" }); },
      done: (saved) => finish(host, saved),
    });
  }
  function finish(host, saved) {
    ui.done = saved ? savedText(saved) : "บันทึกแล้ว";
    ui.focus = "[data-rfs-done]";
    if (saved) host.setParams({ sel: saved.id });
    // วาดทั้งหน้าใหม่ผ่านแอป: ล้างสถานะ "กำลังแก้" ให้ข้อมูลของผู้อื่นรวมเข้ามาได้
    if (typeof root.renderRoute === "function") root.renderRoute(); else host.paint();
  }

  // ---------- ผูก event ----------
  function mount(node, ctx) {
    const host = {
      // ข้อมูลล่าสุดของหน้าเดิม · pageUrl ของหน้าที่เรียก (RubberFlow หรือ QA)
      now: () => { const fresh = ctx.fresh?.() ?? ctx; const params = new URLSearchParams(String(root.location?.hash ?? "").split("?")[1] ?? ""); return { ...fresh, params, q: String(params.get("q") ?? "").trim().slice(0, 100), pageUrl: ctx.pageUrl }; },
      setParams(extra, { push = false } = {}) {
        const href = urlOf(host.now(), extra);
        const hash = href.slice(href.indexOf("#"));
        if (root.location.hash !== hash) root.history[push ? "pushState" : "replaceState"](null, "", hash);
      },
      paint({ focus = "", error = false } = {}) {
        // แอปวาดหน้าใหม่ระหว่างรอผลบันทึก: วาดผ่านแอป (เฉพาะเมื่อยังเปิดหน้านี้อยู่)
        if (!node.isConnected) { if (root.document.querySelector("[data-rfs]")) root.renderRoute?.(); return; }
        const active = root.document.activeElement;
        const keep = active && node.contains(active) && active.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;
        const tops = [".rfs-rows", ".rfs-body"].map((selector) => node.querySelector(selector)?.scrollTop ?? 0);
        const now = host.now();
        node.innerHTML = pageHtml(now);
        root.MNP_RUBBERFLOW_BIND?.(node, now);
        [".rfs-rows", ".rfs-body"].forEach((selector, index) => { const box = node.querySelector(selector); if (box && !(index && focus)) box.scrollTop = tops[index]; });
        const target = error ? node.querySelector('[aria-invalid="true"]') ?? node.querySelector(".rfs-alert") : focus ? node.querySelector(focus) : keep ? root.document.getElementById(keep.id) : null;
        target?.focus?.({ preventScroll: true });
        if (error || focus) target?.scrollIntoView?.({ block: error ? "center" : "nearest" });
        if (keep && !focus && !error) { try { target?.setSelectionRange?.(keep.start, keep.end); } catch { /* ช่องที่ไม่มีตำแหน่งเคอร์เซอร์ */ } }
      },
      paintRows() {
        const now = host.now();
        const state = stateOf(now);
        const box = node.querySelector("[data-rfs-rows]");
        const all = sheetsOf(now);
        if (!box) return;
        box.innerHTML = rowsHtml(now, all, state, node.querySelector(".rfs-rows .is-open")?.dataset.rfsOpen ?? state.sel);
        root.MNP_RUBBERFLOW_BIND?.(box, now);
      },
    };
    const open = (sel, focus = ".rfs-sheet h2") => {
      ui.done = null;
      ui.wrong = null;
      host.setParams({ sel }, { push: !stateOf(host.now()).sel });
      host.paint({ focus });
    };
    const selected = () => { const now = host.now(); const state = stateOf(now); return byId(now, state.sel) ?? filtered(sheetsOf(now), state)[0]?.sheet ?? null; };
    node.addEventListener("input", (event) => {
      const target = event.target;
      if (target.matches("[data-rfs-q]")) { host.setParams({ q: target.value.trim(), n: PAGE_ROWS }); host.paintRows(); return; }
      if (!target.matches("[data-rfs-f]")) return;
      const draft = ui.edits.get(target.closest("[data-rfs-form]").dataset.rfsForm);
      if (!draft) return;
      draft.form[target.dataset.rfsF] = target.value;
      if (!target.dataset.rfsF.endsWith(".tol")) target.closest(".rfs-pair")?.classList.toggle("is-range", isRange(target.value));
      if (draft.errors[target.dataset.rfsF]) {
        delete draft.errors[target.dataset.rfsF];
        target.removeAttribute("aria-invalid");
        const box = target.closest(".rfs-field");
        box?.classList.remove("is-error");
        box?.querySelector(".rfs-error")?.remove();
      }
    });
    node.addEventListener("change", (event) => {
      const target = event.target;
      if (target.matches("[data-rfs-pick]")) { if (target.checked) ui.picked.add(target.dataset.rfsPick); else ui.picked.delete(target.dataset.rfsPick); refocus(target, `[data-rfs-pick="${target.dataset.rfsPick}"]`); return; }
      if (target.matches("[data-rfs-all]")) {
        const now = host.now();
        const state = stateOf(now);
        for (const { sheet } of pickable(now, filtered(sheetsOf(now), state).slice(0, state.n))) if (target.checked) ui.picked.add(sheet.id); else ui.picked.delete(sheet.id);
        refocus(target, "[data-rfs-all]");
        return;
      }
      const draft = ui.edits.get(target.closest("[data-rfs-form]")?.dataset.rfsForm);
      if (!draft) return;
      if (target.matches("[data-rfs-flag]")) { draft.form[target.dataset.rfsFlag] = target.checked ? "1" : ""; return; }
      if (target.matches("[data-rfs-hcm]")) { draft.form["hcm.on"] = target.checked ? "1" : ""; host.paint({ focus: "[data-rfs-hcm]" }); return; }
      // รหัสที่พิมพ์พร้อมสี: แยกสีให้ และช่องขนาดยางดิบเปลี่ยนตามรูปทรง
      if (target.dataset.rfsF === "itemCode") { const { color } = R().stdCode(target.value); if (color && !draft.form.color.trim()) draft.form.color = color; }
      if (["itemCode", "color", "customer"].includes(target.dataset.rfsF)) host.paint();
    });
    const refocus = (target, selector) => { host.paintRows(); node.querySelector(selector)?.focus({ preventScroll: true }); };
    node.addEventListener("submit", (event) => { const key = event.target.dataset.rfsForm; if (key) { event.preventDefault(); saveForm(host, key); } });
    node.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.matches?.("[data-rfs-fill]")) { event.preventDefault(); event.target.parentElement.querySelector("[data-rfs-fill-ok]").click(); } });
    node.addEventListener("click", async (event) => {
      const at = (selector) => event.target.closest?.(selector);
      const row = at("[data-rfs-open]");
      if (row) { open(row.dataset.rfsOpen); return; }
      const chip = at("[data-rfs-st]");
      const why = at("[data-rfs-why]");
      if (why) { const id = why.dataset.rfsWhy; host.setParams({ why: stateOf(host.now()).why === id ? "" : id, n: PAGE_ROWS }); ui.done = null; host.paint({ focus: `[data-rfs-why="${id}"]` }); return; }
      const drafts = at("[data-rfs-drafts]");
      if (drafts) { host.setParams({ st: "", why: "", q: drafts.dataset.rfsDrafts, sel: "", n: PAGE_ROWS }, { push: true }); host.paint({ focus: "[data-rfs-rows] [data-rfs-open]" }); return; }
      if (chip) { host.setParams({ st: chip.dataset.rfsSt, why: "", n: PAGE_ROWS, ...(chip.dataset.rfsSt === NONE ? { sel: "" } : {}) }); ui.done = null; host.paint({ focus: `[data-rfs-st="${chip.dataset.rfsSt}"]` }); return; }
      if (at("[data-rfs-more]")) { host.setParams({ n: stateOf(host.now()).n + PAGE_ROWS }); host.paintRows(); return; }
      if (at("[data-rfs-clear]")) { host.setParams({ q: "" }); host.paint({ focus: "[data-rfs-q]" }); return; }
      const make = at("[data-rfs-new]");
      if (make) { const code = make.dataset.rfsNew; open(code ? `${NEW}:${code}` : NEW, code ? "[data-rfs-f=color]" : "[data-rfs-f=itemCode]"); return; }
      if (at("[data-rfs-back]")) { const { sel } = stateOf(host.now()); ui.done = null; host.setParams({ sel: "" }); host.paint({ focus: isNew(sel) ? `[data-rfs-new=${JSON.stringify(sel.slice(NEW.length + 1))}]` : `[data-rfs-open=${JSON.stringify(sel)}]` }); return; }
      if (ui.saving) return;
      const edit = at("[data-rfs-edit]");
      if (edit) { const key = edit.dataset.rfsEdit; const sheet = selected(); if (sheet && startEdit(host.now(), key)) open(sheet.id, "[data-rfs-form] :is(input, textarea):not(:disabled)"); return; }
      const form = at("[data-rfs-form]")?.dataset.rfsForm;
      if (at("[data-rfs-refresh]")) { ui.edits.delete(form); startEdit(host.now(), form); host.paint({ focus: ".rfs-sheet h2" }); return; }
      if (at("[data-rfs-cancel]")) {
        if (touched(form) && root.confirmDialog && !(await root.confirmDialog({ title: "ทิ้งค่าที่แก้ไว้?", message: "ค่าที่กรอกในฟอร์มนี้ยังไม่ได้บันทึก", confirmLabel: "ทิ้งที่แก้", cancelLabel: "แก้ต่อ" }))) return;
        ui.edits.delete(form);
        if (isNew(form)) host.setParams({ sel: "" });
        // รายการ "ยังไม่มีใบ" ไม่มีใบอยู่ข้างๆ: กลับไปที่ปุ่มของรหัสนั้น
        ui.focus = `${isNew(form) && form !== NEW ? `[data-rfs-new=${JSON.stringify(form.slice(NEW.length + 1))}], ` : ""}.rfs-sheet h2`;
        if (typeof root.renderRoute === "function") root.renderRoute(); else host.paint();
        return;
      }
      const fill = at("[data-rfs-fill-ok]");
      if (fill) {
        const path = fill.dataset.rfsFillOk;
        const value = fill.parentElement.querySelector("[data-rfs-fill]").value;
        const sheet = selected();
        if (!sheet) return;
        if (!value.trim()) { ui.wrong = { id: sheet.id, path, value: "", text: "กรุณากรอกค่าก่อน" }; host.paint({ focus: `[data-rfs-fill="${path}"]` }); return; }
        patchSheet(host, sheet.id, (payload) => ({ ...payload, ...R().standardPayload({ ...R().standardForm(sheet), [path]: value }) }), { path, value });
        return;
      }
      const issue = at("[data-rfs-issue]");
      if (issue) {
        const sheet = selected();
        const gone = JSON.parse(issue.dataset.rfsIssue);
        if (sheet) patchSheet(host, sheet.id, (payload) => ({ ...payload, issues: (sheet.issues ?? []).filter((item) => !(item.path === gone.path && item.text === gone.text)) }), null);
      }
    });
    if (ui.focus) { const target = node.querySelector(ui.focus); ui.focus = ""; target?.focus?.({ preventScroll: true }); target?.scrollIntoView?.({ block: "nearest" }); }
  }

  // ---------- หน้าต่าง ----------
  // ดูใบทั้งใบจากฟอร์มหน้างาน (อ่านอย่างเดียว)
  dialogs.standardSheet = (ctx, { id }) => {
    const sheet = byId(ctx, id);
    return sheet ? { html: ctx.ui.dialog("standardSheet", `ใบมาตรฐาน ${nameOf(sheet)} ${revText(sheet)}`, `<div class="rfs" data-module="rf"><div class="rfs-sheet is-dialog">${flowHtml(ctx, sheet)}</div></div>`, { wide: true, footer: ctx.ui.closeButton("ปิด") }) } : null;
  };
  // ตารางของหน้าต่างอนุมัติหลายใบ: ค่าที่กักได้ของแต่ละใบพร้อมค่าเผื่อที่จะใช้จริง (ของใบ หรือค่ากลาง) · ค่าที่ยังไม่กักอยู่ในกรอบ
  const BULK_COLUMNS = Object.freeze([
    ["ผสม (°C)", (path) => path.startsWith("mix.")], ["ยางดิบ (mm)", (path) => path.startsWith("raw.")], ["Oven (°C)", (path) => path === "oven.temp"], ["Oven (นาที)", (path) => path === "oven.min"], ["HCM ตู้ 1–4 (°C)", (path) => path.startsWith("hcm.")],
  ]);
  function bulkHtml(ctx, sheets, title, usedOf, note = "") {
    if (!sheets.length) return "";
    const rules = R();
    const tols = rules.standardTols(ctx.data);
    const valueHtml = ({ path, pair, tolKey }) => {
      const used = rules.withTol(pair, tolKey ? tols[tolKey] : null);
      if (path.startsWith("mix.")) return `<span>${esc(R().stdFieldOf(path).label.replace(/อุณหภูมิ(เครื่องผสม )?/, ""))} <b>${esc(pair.target)}</b></span>`;
      const label = path.startsWith("raw.") ? `${rules.STD_RAW.find((field) => `raw.${field.id}` === path).label} ` : "";
      return `<span>${esc(label)}<b${rules.pairHolds(used) ? "" : ' class="is-off"'}>${esc(rules.pairText(used))}</b></span>`;
    };
    const rows = sheets.map((sheet) => {
      // ค่าผสมที่กักล็อตได้: ปล่อยยางใช้ค่าเผื่อของสูตร · เครื่องผสมขั้น 2 เกินค่าสูงสุด
      const mix = rules.STD_FIELDS.filter((field) => field.stage && field.use === "hold").map((field) => ({ path: field.path, pair: { target: rules.stdValueAt(sheet.values, field) } })).filter((row) => row.pair.target !== undefined);
      const pairs = [...mix, ...rules.standardPairs(sheet.values)];
      const used = usedOf(sheet);
      return `<tr><th scope="row"><strong>${esc(sheet.itemCode)}</strong><span>${colorHtml(sheet.color)}${customerHtml(sheet)}<span>${esc(revText(sheet))}${used ? ` แทน ${esc(revText(used))}` : ""}</span></span></th>${BULK_COLUMNS.map(([label, has]) => {
        const cells = pairs.filter((row) => has(row.path)).map(valueHtml).join("");
        return `<td data-label="${esc(label)}"${cells ? "" : ' class="is-none"'}>${cells || "–"}</td>`;
      }).join("")}</tr>`;
    }).join("");
    return `<section class="rfs-bulk"><h4>${esc(title)} <b>${sheets.length} ใบ</b></h4>${note ? `<p>${esc(note)}</p>` : ""}<table><thead><tr><th scope="col">ใบ</th>${BULK_COLUMNS.map(([label]) => `<th scope="col">${esc(label)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></section>`;
  }
  // ยืนยันอนุมัติ: บอกสิ่งที่เปลี่ยน ใบที่ถูกแทนที่ และค่าที่ยังไม่กักล็อต
  dialogs.standardApprove = (ctx, { ids = [] }) => {
    const { ui: kit } = ctx;
    const rules = R();
    const sheets = ids.map((id) => byId(ctx, id)).filter((sheet) => sheet?.status === "draft");
    if (!sheets.length || !ctx.can("approveStandard")) return null;
    const one = sheets.length === 1 ? sheets[0] : null;
    const usedOf = (sheet) => rules.standardRevs(ctx.data, sheet).find((row) => row.status === "approved") ?? null;
    let body = "";
    if (one) {
      const used = usedOf(one);
      const twins = rules.standardTwins(ctx.data, one);
      const changes = used ? rules.standardChanges(used, one) : [];
      const open = openTols(ctx, one);
      body = [
        used ? `<p>แทนที่ ${esc(revText(used))} ที่ใช้งานอยู่ มีผลกับล็อตที่บันทึกหลังจากนี้</p>` : "<p>ใบแรกของรหัสนี้ มีผลกับล็อตที่บันทึกหลังจากนี้</p>",
        used ? (changes.length ? kit.table(["ค่า", revText(used), revText(one)], changes.map((row) => `<tr><td>${esc(row.label)}</td><td>${esc(row.from)}</td><td><strong>${esc(row.to)}</strong></td></tr>`)) : `<p class="muted">ค่าทุกช่องเหมือน ${esc(revText(used))}</p>`) : "",
        twins.length ? kit.callout("warn", esc(`ร่างอื่นของรหัสนี้จะเป็นเลิกใช้ด้วย: ${twins.map((row) => `${revText(row)}${row.source ? ` (${row.source})` : ""}`).join(", ")}`)) : "",
        open.length ? kit.callout("warn", esc(`ยังไม่มีค่าเผื่อ จึงบันทึกได้แต่ไม่กักล็อต: ${open.map(fieldName).join(", ")}`)) : "",
      ].join("");
    } else {
      const replaced = sheets.filter(usedOf).length;
      const open = sheets.filter((sheet) => openTols(ctx, sheet).length);
      const full = sheets.filter((sheet) => !open.includes(sheet));
      body = `<div class="rfs rfs-bulks" data-module="rf"><p>${replaced ? `แทนที่ใบที่ใช้งานอยู่ ${replaced} ใบ ` : ""}มีผลกับล็อตที่บันทึกหลังจากนี้</p>${bulkHtml(ctx, open, "ยังมีค่าที่ไม่กักล็อต", usedOf, "ค่าในกรอบยังไม่มีค่าเผื่อ จึงบันทึกได้แต่ไม่กักล็อต")}${bulkHtml(ctx, full, "กักล็อตได้ทุกค่า", usedOf)}</div>`;
    }
    const success = one ? `อนุมัติ ${nameOf(one)} ${revText(one)} แล้ว ใช้งานได้ทันที` : `อนุมัติแล้ว ${sheets.length} ใบ ใช้งานได้ทันที`;
    return { html: kit.dialog("standardApprove", one ? `อนุมัติ ${nameOf(one)} ${revText(one)}` : `อนุมัติใบมาตรฐาน ${sheets.length} ใบ`, `<form novalidate class="rf-stack" data-rf-form="approveStandards" data-rf-args='${esc(JSON.stringify({ ids: sheets.map((sheet) => sheet.id) }))}' data-rf-success="${esc(success)}" id="rfs-approve">${body}</form>`, { footer: `${kit.closeButton()}<button class="btn rf-btn" type="submit" form="rfs-approve">อนุมัติ${one ? "" : ` ${sheets.length} ใบ`}</button>`, wide: !one }),
      // หน้าถูกวาดใหม่หลังอนุมัติ: ล้างข้อความบันทึกเดิม และพาโฟกัสกลับมาที่ใบหรือที่ตัวกรอง
      bind: (dialog) => dialog.addEventListener("submit", () => { ui.done = null; ui.focus = one ? ".rfs-sheet h2" : '[data-rfs-st][aria-pressed="true"]'; }) };
  };
  // ค่าเผื่อกลางของแผนก RB
  dialogs.standardTols = (ctx) => {
    if (!ctx.can("setTolerance")) return null;
    const { ui: kit } = ctx;
    const rows = R().STD_TOLS.map(({ id, label, unit }) => {
      const row = (ctx.data.standardTols ?? []).find((item) => item.id === id);
      return kit.field(`${label} ± (${unit})`, kit.input(`tols.${id}`, { id: `rfs-tol-${id}`, type: "number", step: "any", min: 0, value: row?.tol ?? "", placeholder: "ไม่กักล็อต" }), { id: `rfs-tol-${id}`, hint: row?.updatedAt ? esc(`ตั้งโดย ${row.updatedBy || row.history?.at(-1)?.by || "-"} · ${R().fmtDate(row.updatedAt)}`) : "" });
    }).join("");
    return { html: kit.dialog("standardTols", "ค่าเผื่อกลางของแผนก RB", `<form novalidate class="rf-stack" data-rf-form="saveStandardTol" data-rf-success="ตั้งค่าเผื่อกลางแล้ว มีผลกับล็อตที่บันทึกหลังจากนี้" id="rfs-tols"><p>ใช้กับทุกใบที่ไม่ได้ตั้งค่าเผื่อของตัวเอง เว้นว่างไว้ = บันทึกค่าได้แต่ไม่กักล็อต</p><div class="rf-grid rf-g2 rfs-tols">${rows}</div></form>`, { footer: `${kit.closeButton()}<button class="btn rf-btn" type="submit" form="rfs-tols">บันทึกค่าเผื่อ</button>` }) };
  };

  // ---------- ให้หน้าที่เรียก ----------
  // actions = ปุ่มหัวหน้า (HTML) · html = เนื้อหา · bind(node ของหน้า)
  const view = (ctx) => ({
    actions: `${ctx.can("setTolerance") ? ctx.ui.openButton("ค่าเผื่อกลาง", "standardTols", {}, { className: "secondary" }) : ""}${ctx.can("draftStandard") ? `<a class="btn rf-btn" href="${esc(urlOf(ctx, { sel: NEW }))}">สร้างใบมาตรฐาน</a>` : ""}`,
    html: `<div class="rfs" data-rfs>${pageHtml(ctx)}</div>`,
    bind: (rootNode) => { const node = rootNode.querySelector("[data-rfs]"); if (node) mount(node, ctx); },
  });
  root.MNP_RUBBERFLOW_STANDARDS = { view, state: ui };
  root.MNP_RUBBERFLOW_COLOR = colorHtml; // รหัสสีพร้อมจุดสี (หน้าเบิกเคมีและฟอร์มผสม)
})(window);
