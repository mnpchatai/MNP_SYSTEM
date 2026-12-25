// RubberFlow MES (แผนก RB โหมดทดสอบ) — หน้าจอหน้าเครื่อง: "งานของฉัน" (คิวงาน + ฟอร์มทีละขั้น) และตารางบันทึกหลายล็อตบนหน้าสถานี
// spec: docs/specs/rubberflow-floor.md · รายการงาน ช่อง การตรวจ และคำสั่งบันทึกมาจาก modules/rubberflow-floor.js (ไม่มีกติกาซ้ำที่นี่)
// ค่าที่กรอกค้าง (drafts) อยู่ในหน่วยความจำต่อ งาน+ขั้น: หน้าวาดใหม่ บันทึกไม่สำเร็จ หรือสลับงานไปมาแล้วค่าไม่หาย · หายเมื่อบันทึกสำเร็จหรือรีเฟรชเบราว์เซอร์
// งานที่เปิดและสถานีที่กรองอยู่ใน URL (?job= ?station=) ปุ่มย้อนกลับของมือถือจึงปิดฟอร์มเต็มจอ
(function (root) {
  const pages = (root.MNP_RUBBERFLOW_PAGES ??= {});
  const F = () => root.MNP_RUBBERFLOW_FLOOR;
  const R = () => root.MNP_RUBBERFLOW_RULES;
  const esc = (value) => root.escapeHtml(value);
  const uiIcon = (name) => root.MNP_UI_ICONS.icon(name);
  const STATION_ICON = Object.freeze({ mixing: "mix", extrusion: "ruler", curing: "flame", finishing: "box" });
  const GROUP_CAP = 8;
  const DAY = 86400000;
  const DEVICE_KEY = "mnp_rf_floor_device";
  // บันทึกชนกับคนอื่น: store โหลดข้อมูลล่าสุดให้แล้ว
  const CONFLICT = Object.freeze(["RF_STEP_TAKEN", "RF_CONFLICT", "RF_STALE", "RF_RESTING", "RF_LOT_UNAVAILABLE", "RF_TRANSFER_UNAVAILABLE"]);
  const TAKEN_TEXT = "ขั้นนี้มีคนบันทึกแล้ว";
  const GONE_TEXT = "งานนี้ไม่อยู่ในคิวแล้ว";
  const goneText = (jobs, key) => (F().movedOn(jobs, key) ? TAKEN_TEXT : GONE_TEXT);

  // ---------- สถานะของหน้า (อยู่ข้ามการวาดใหม่) ----------
  const ui = { drafts: new Map(), picked: new Set(), more: new Set(), opened: new Set(), cabs: new Map(), shift: null, saving: null, error: null, done: null };
  const draftOf = (job) => {
    if (!ui.drafts.has(job.key)) ui.drafts.set(job.key, F().emptyDraft());
    return ui.drafts.get(job.key);
  };
  const device = (() => {
    let memory = {};
    try { memory = JSON.parse(root.localStorage?.getItem(DEVICE_KEY) ?? "{}") ?? {}; } catch { memory = {}; }
    return {
      get: (key) => (typeof memory[key] === "string" ? memory[key] : ""),
      set(key, value) { if (!value) return; memory[key] = String(value); try { root.localStorage?.setItem(DEVICE_KEY, JSON.stringify(memory)); } catch { /* ไม่มีที่เก็บ = จำได้ถึงปิดหน้า */ } },
    };
  })();
  const envOf = (ctx) => ({ shift: ui.shift ?? F().shiftAt(ctx.now), machine: (key) => device.get(key) });
  const busy = () => {
    if (ui.saving) return true;
    const active = root.document?.activeElement;
    return Boolean(active?.closest?.("[data-rf-floor]")) && ["INPUT", "SELECT", "TEXTAREA"].includes(active.tagName) && !["checkbox", "radio"].includes(active.type);
  };

  // ---------- ข้อมูล ----------
  let nameCache = { items: null, map: new Map() };
  const itemName = (ctx, code) => {
    const items = ctx.bomItems?.() ?? null;
    if (items !== nameCache.items) nameCache = { items, map: new Map((items ?? []).map((item) => [item.code, item.name])) };
    return nameCache.map.get(code) || "";
  };
  const jobsOf = (ctx) => F().jobsOf(ctx.data, ctx.now, { itemName: (code) => itemName(ctx, code), linked: (order) => ctx.bomLinked(order), salesStopped: (order) => ctx.bomSalesStopped(order) });
  const isStaff = (ctx) => root.MNP_RUBBERFLOW_STORE.homeOf(ctx.user) === "work";
  const unitOf = (code) => (R().unitText ? R().unitText(code) : code);
  const num = (value) => Number(value).toLocaleString("th-TH", { maximumFractionDigits: 2 });
  const qtyText = (job) => `${num(job.qty)} ${unitOf(job.uom)}`;
  const spanText = (ms) => (ms >= DAY ? `${Math.floor(ms / DAY)} วัน` : R().fmtDuration(ms));
  const waitText = (job, now) => (job.status === "rest" ? `ตากอีก ${R().fmtDuration(job.readyAt - now)}` : job.since ? (now - job.since < 60000 ? "เพิ่งมาถึง" : `รอมาแล้ว ${spanText(now - job.since)}`) : "");
  const refText = (job) => [job.lot || job.transferId ? job.ref : "", job.batchNo ? (job.batches ? `ชุดที่ ${job.batchNo}/${job.batches}` : `ชุดที่ ${job.batchNo}`) : "", job.lot || job.transferId ? "" : job.requisition?.id ?? "", job.note ?? ""].filter(Boolean).join(" · ");
  const holdText = (job) => (job.holdReasons?.length ? job.holdReasons.join(", ") : "รอผลตัดสินของ QC");

  // ---------- ขั้นที่บันทึกไปแล้วของล็อต (ใช้ในฟอร์ม รายการล็อตของสถานี และหน้าต่างของ QA) ----------
  const cap = (text) => String(text ?? "");
  // หนึ่งขั้น = { title, values, meta, auto, sheet } · auto = ชื่อค่าที่ระบบเติมให้และไม่มีใครแก้ · sheet = ใบมาตรฐานที่ใช้ตอนบันทึกและค่าที่ต่างจากใบ
  function lotSteps(data, lot) {
    if (!lot) return [];
    const rules = R();
    // ขั้นที่มีเครื่องเดียว (ฉีด ตู้อบ HCM) ชื่อขั้นบอกเครื่องแล้ว
    const only = new Set(["extrusion", "oven", "hcm"].map((id) => rules.MACHINES[id][0]));
    const meta = (row) => [Number(row.at) ? rules.fmtDateTime(row.at) : "", row.by, only.has(row.machine ?? row.moldId) ? "" : row.machine ?? row.moldId, row.shift ? `กะ ${row.shift}` : ""].filter(Boolean).join(" · ");
    const autoText = (row, label) => (Array.isArray(row.auto) ? row.auto : []).map(label).filter(Boolean).join(", ");
    const rest = (skip) => (skip ? `ข้ามเวลาตากโดย ${skip.by || "-"}: ${skip.reason ?? ""}` : "");
    const sheet = (row) => (!rules.hasStd(row) ? "" : row.std ? [`ใบมาตรฐาน Rev.${row.std.rev}`, ...rules.standardDiffs(row, row.std)].join(" · ") : "บันทึกตอนยังไม่มีใบมาตรฐาน");
    if (lot.stage === "mixing") {
      const std = lot.params?.std;
      const label = { mixerTemp: "เครื่องผสม", dumpTemp: "ปล่อยยาง", mixMin: "เวลา" };
      const unit = { mixerTemp: "°C", dumpTemp: "°C", mixMin: "นาที" };
      return (lot.params?.stages ?? []).map((row, index) => ({
        title: Number(row.stage) === 0 ? "เตรียมวัตถุดิบ" : `ผสมขั้น ${row.stage}`,
        values: rules.mixKeys(Number(row.stage)).filter((key) => row[key] !== undefined && row[key] !== null).map((key) => `${label[key]} ${row[key]} ${unit[key]}`).concat(row.color ? `ใส่สี ${row.color}` : []).join(" · "),
        meta: meta({ ...row, at: row.at ?? lot.createdAt, by: row.by ?? lot.operator, machine: row.machine ?? lot.machine, shift: row.shift ?? lot.shift }), auto: autoText(row, (key) => label[key]), skip: rest(row.skipRest),
        sheet: std ? [index === 0 ? `ใบมาตรฐาน Rev.${std.rev}` : "", ...rules.standardDiffs({ stages: [row] }, std).map((text) => text.replace(/^ขั้น \d /, ""))].filter(Boolean).join(" · ") : "",
      }));
    }
    if (lot.stage === "extrusion") {
      const values = rules.extrusionText(lot.params);
      const step3 = lot.params?.step3;
      return [...(step3 ? [{ title: "ขั้นที่ 3 ก่อนฉีด", values: rules.step3Text(step3), meta: "", auto: "", skip: "" }] : []), { title: "ฉีดขึ้นรูป", values, sheet: sheet(lot.params), meta: meta({ at: lot.createdAt, by: lot.operator, machine: lot.machine, shift: lot.shift }), auto: "", skip: "" }];
    }
    if (lot.stage === "curing") {
      const steps = rules.cureStepsOf(lot).length ? rules.cureStepsOf(lot) : [{ ...lot.params, at: lot.createdAt, by: lot.operator, moldId: lot.machine ?? lot.params?.moldId, shift: lot.shift }];
      return steps.map((row) => ({ title: rules.cureMethodOf(row.method) ? `อบ ${rules.cureMethodOf(row.method).label}` : "อบยาง", values: rules.cureMethodOf(row.method) ? rules.cureText(row).split(" · ").slice(1).join(" · ") : rules.cureText(row), meta: meta(row), auto: autoText(row, (key) => rules.cureField(row.method, key)?.label), skip: "", sheet: sheet(row) }));
    }
    return [];
  }
  function historyOf(ctx, job) {
    const derive = ctx.derive;
    const start = job.lot ?? (job.transferId ? ctx.data.lots.find((row) => row.id === job.ref) : null);
    const chain = [];
    const walk = (lot, depth) => { if (!lot || depth > 4 || chain.includes(lot)) return; for (const id of derive.parentLotIds(ctx.data, lot)) walk(ctx.data.lots.find((row) => row.id === id), depth + 1); chain.push(lot); };
    walk(start, 0);
    return chain.flatMap((lot) => lotSteps(ctx.data, lot));
  }
  const seesAuto = (ctx) => ctx.can("fixRecord") || ctx.can("qcDecision");
  const stepsHtml = (ctx, steps) => `<ol class="rff-log">${steps.map((step) => `<li><strong>${esc(step.title)}</strong> ${esc(step.values)}${step.meta ? `<small>${esc(step.meta)}</small>` : ""}${step.sheet ? `<small>${esc(step.sheet)}</small>` : ""}${step.auto && seesAuto(ctx) ? `<small>${esc(`ค่าที่ระบบเติมและไม่ได้แก้: ${step.auto}`)}</small>` : ""}${step.skip ? `<small>${esc(step.skip)}</small>` : ""}</li>`).join("")}</ol>`;

  // ---------- ช่องกรอก ----------
  const REQUIRED = '<span class="field-required">(จำเป็น)</span>';
  const mustType = (field) => !field.optional && field.std === undefined && !field.fill;
  const stateClass = (draft, field, error) => { const state = F().fieldState(draft, field); return `${state ? ` is-${state}` : ""}${error ? " is-error" : ""}`; };
  // ค่ามาตรฐานที่ไม่มีช่วงและยังไม่ถูกแก้อยู่ในช่องแล้ว ไม่บอกซ้ำ
  const outText = (field) => (field.pair?.max !== undefined && field.pair.min === undefined ? `เกิน ${field.pair.max}` : `นอกช่วง ${F().rangeOf(field)}`);
  const hintText = (draft, field) => (F().fieldState(draft, field) === "out" ? `${outText(field)} ล็อตจะถูกกักรอ QC` : (F().fieldState(draft, field) === "std" && field.tol === undefined && !field.pair ? "" : F().rangeOf(field)) || (field.max !== undefined ? `มี ${num(field.max)}` : ""));
  const fieldId = (job, field) => `rff-${job.key}-${field.k}`.replace(/[^\w-]/g, "_");
  const errorFor = (job, field) => (ui.error && ui.error.key === job.key && ui.error.k === field.k ? ui.error.text : "");
  const isReason = (field) => field.k === "scrapReason" || field.k === "scrapOther";

  const inputHtml = (job, field, value, { label = "", disabled = false } = {}) => {
    const id = fieldId(job, field);
    return `<input class="rff-num" id="${id}" data-job="${esc(job.key)}" data-k="${field.k}" type="text" inputmode="${field.kind === "text" ? "text" : "decimal"}" autocomplete="off" enterkeyhint="next" value="${esc(cap(value))}"${label ? ` aria-label="${esc(label)}"` : ""}${field.maxLength ? ` maxlength="${field.maxLength}"` : ""} aria-describedby="${id}-hint"${errorFor(job, field) ? ' aria-invalid="true"' : ""}${disabled ? " disabled" : ""}>`;
  };
  const selectHtml = (job, field, value, { label = "", disabled = false } = {}) => `<select class="rff-select" id="${fieldId(job, field)}" data-native-select data-job="${esc(job.key)}" data-k="${field.k}"${label ? ` aria-label="${esc(label)}"` : ""}${errorFor(job, field) ? ' aria-invalid="true"' : ""}${disabled ? " disabled" : ""}><option value="">เลือก…</option>${field.options.map((option) => `<option value="${esc(option.value)}"${option.value === value ? " selected" : ""}>${esc(option.label)}</option>`).join("")}</select>`;
  const errorHtml = (job, field) => { const text = errorFor(job, field); return text ? `<p class="rff-error" role="alert">${esc(text)}</p>` : ""; };

  // ปุ่มยืนยัน (ใส่สี / ใส่เคมีขั้นที่ 3): ติ๊กแล้ว = ค่าของช่อง · รหัสสีมีจุดสีให้เทียบกับถุงสี · ในตาราง (มี label) หัวคอลัมน์บอกแล้วว่าใส่อะไร
  const confirmText = (field, inTable) => {
    const swatch = field.k === "color" && root.MNP_RUBBERFLOW_COLOR ? root.MNP_RUBBERFLOW_COLOR(field.value) : "";
    return `<span>${inTable ? (swatch ? `ใส่ ${swatch} แล้ว` : "ใส่แล้ว") : `${swatch ? `ใส่สี ${swatch} แล้ว` : esc(field.label)} ${REQUIRED}`}</span>`;
  };
  const checkHtml = (job, field, value, { label = "", disabled = false } = {}) => `<label class="rff-check"><input type="checkbox" id="${fieldId(job, field)}" data-job="${esc(job.key)}" data-k="${field.k}" value="${esc(field.value)}"${value === field.value ? " checked" : ""}${label ? ` aria-label="${esc(label)}"` : ""}${errorFor(job, field) ? ' aria-invalid="true"' : ""}${disabled ? " disabled" : ""}>${confirmText(field, Boolean(label))}</label>`;

  function fieldHtml(job, draft, field, disabled) {
    const value = F().valueOf(draft, field);
    const id = fieldId(job, field);
    if (field.kind === "confirm") return `<div class="rff-field is-wide${errorFor(job, field) ? " is-error" : ""}" data-field="${field.k}">${checkHtml(job, field, value, { disabled })}${errorHtml(job, field)}</div>`;
    // ช่องของตู้ HCM อยู่ใต้หัวข้อ "ตู้ n" แล้ว ป้ายจึงไม่ต้องบอกเลขตู้ซ้ำ
    const label = `${esc(field.cab ? field.label.replace(/ตู้ \d$/, "") : field.label)}${mustType(field) ? ` ${REQUIRED}` : ""}`;
    if (field.kind === "choice") {
      const chips = field.options.length <= 6;
      const control = chips
        ? `<div class="rff-chips" role="radiogroup" aria-labelledby="${id}-label">${field.options.map((option, index) => `<label><input type="radio" name="${id}" data-job="${esc(job.key)}" data-k="${field.k}" value="${esc(option.value)}"${index === 0 ? ` id="${id}"` : ""}${option.value === value ? " checked" : ""}${disabled ? " disabled" : ""}><span>${esc(option.label)}</span></label>`).join("")}</div>`
        : selectHtml(job, field, value, { disabled });
      return `<div class="rff-field is-wide${errorFor(job, field) ? " is-error" : ""}" data-field="${field.k}">${chips ? `<span class="rff-label" id="${id}-label">${label}</span>` : `<label class="rff-label" for="${id}">${label}</label>`}${control}${errorHtml(job, field)}</div>`;
    }
    const step = (dir, text) => `<button class="rff-step" type="button" data-rff-step="${dir * field.by}" data-job="${esc(job.key)}" data-k="${field.k}" aria-label="${esc(`${text}${field.label}`)}"${disabled ? " disabled" : ""}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14${dir > 0 ? "M12 5v14" : ""}"/></svg></button>`;
    return `<div class="rff-field${field.kind === "text" ? " is-wide is-text" : ""}${stateClass(draft, field, errorFor(job, field))}" data-field="${field.k}"><label class="rff-label" for="${id}">${label}</label><small class="rff-hint" id="${id}-hint">${esc(hintText(draft, field))}</small>
      <div class="rff-control">${field.kind === "text" ? "" : step(-1, "ลด")}<div class="rff-box">${inputHtml(job, field, value, { disabled })}${field.unit ? `<span class="rff-unit">${esc(field.unit)}</span>` : ""}</div>${field.kind === "text" ? "" : step(1, "เพิ่ม")}</div>${field.picks ? `<div class="rff-picks">${field.picks.map((pick) => `<button type="button" data-rff-set="${pick}" data-job="${esc(job.key)}" data-k="${field.k}" aria-pressed="${F().numberOf(value) === pick}"${disabled ? " disabled" : ""}>${pick}</button>`).join("")}</div>` : ""}${errorHtml(job, field)}</div>`;
  }

  // ---------- มาตรฐานของขั้นนี้ ----------
  const settingsHtml = (title, rows) => (rows.length ? `<div class="rff-set">${title ? `<h3>${esc(title)}</h3>` : ""}<dl>${rows.map((row) => `<div><dt>${esc(row.label)}</dt><dd>${esc(row.text)}</dd></div>`).join("")}</dl></div>` : "");
  function standardHtml(ctx, job, standard) {
    if (!standard || standard.needColor) return "";
    // ผสม: ไม่มีใบ = ใช้ค่าของสูตรยาง (ชุดที่เริ่มแล้วใช้กติกาเดิมจนจบชุด)
    if (!standard.sheet && job.station === "mixing") return standard.std ? "" : `<p class="rff-muted">${job.lot ? "ชุดนี้ใช้ค่าของสูตรยาง" : "ยังไม่มีใบมาตรฐาน ใช้ค่าของสูตรยาง"}</p>`;
    if (!standard.sheet) return '<div class="rff-alert is-wait">ยังไม่มีใบมาตรฐาน กรอกค่าจริงจากหน้าเครื่อง ระบบจะไม่กักล็อตจากค่าเหล่านี้</div>';
    const notes = standard.notes.length ? `<div class="rff-set"><h3>คำแนะนำในใบมาตรฐาน</h3><ul>${standard.notes.map((note) => `<li>${esc(note)}</li>`).join("")}</ul></div>` : "";
    const body = notes || settingsHtml(job.station === "extrusion" ? "ตั้งเครื่องฉีด" : "", standard.settings);
    return `<div class="rff-setup">${body}${ctx.ui.openButton("ดูใบมาตรฐาน", "standardSheet", { id: standard.sheet.id }, { className: "secondary small" })}</div>`;
  }

  // ---------- แผงเครื่อง HCM 4 ตู้ ----------
  const CAB_WORD = Object.freeze({ out: "นอกช่วง", edited: "ต่างจากใบ", ok: "ตรงตามใบ", wait: "ยังไม่ตรวจ" });
  const cabNow = (job) => ui.cabs.get(job.key) ?? 1;
  const cabTiles = (ctx, job, draft, fields, saving) => R().HCM_CABINETS.map((cab) => {
    const state = F().cabinetState(job, draft, ctx.data, fields, cab);
    const text = (k) => esc(cap(F().valueOf(draft, fields.find((field) => field.k === `${k}${cab}`))) || "–");
    const word = state === "ok" && !F().canConfirmAll(fields) ? "ตรวจแล้ว" : CAB_WORD[state];
    return `<li><button type="button" class="is-${state}" data-rff-cab="${cab}" data-job="${esc(job.key)}" aria-pressed="${cabNow(job) === cab}"${saving ? " disabled" : ""}><span>ตู้ ${cab}</span><b>${text("t")}<i>°C</i></b><small>สายพาน ${text("s")}</small><em>${word}</em></button></li>`;
  }).join("");
  function confirmHtml(ctx, job, draft, fields, saving) {
    if (!F().canConfirmAll(fields)) return "";
    const left = R().HCM_CABINETS.filter((cab) => F().cabinetState(job, draft, ctx.data, fields, cab) === "wait").length;
    return left ? `<button class="btn rf-btn rff-confirm" type="button" data-rff-confirm data-job="${esc(job.key)}"${saving ? " disabled" : ""}>หน้าจอเครื่องตรงตามนี้ทั้ง 4 ตู้</button>` : '<p class="rff-checked" role="status" tabindex="-1" data-rff-checked>ตรวจครบ 4 ตู้แล้ว</p>';
  }
  function machineHtml(ctx, job, draft, fields, saving) {
    const cab = cabNow(job);
    const error = errorFor(job, { k: "cabinets" });
    return `<div class="rff-machine${error ? " is-error" : ""}" data-rff-machine="${esc(job.key)}"><ol data-rff-cabs>${cabTiles(ctx, job, draft, fields, saving)}</ol><div data-rff-confirmbox>${confirmHtml(ctx, job, draft, fields, saving)}</div>
      ${error ? `<p class="rff-error" role="alert" tabindex="-1" data-job="${esc(job.key)}" data-k="cabinets">${esc(error)}</p>` : ""}
      <fieldset><legend>ตู้ ${cab}</legend>${fields.filter((field) => field.cab === cab).map((field) => fieldHtml(job, draft, field, saving)).join("")}</fieldset></div>`;
  }
  const shiftHtml = (ctx, disabled) => `<label class="rff-shift"><span>กะ</span><select class="rff-select" data-native-select data-rff-shift${disabled ? " disabled" : ""}><option value="">เลือก…</option>${R().SHIFTS.map((shift) => `<option value="${shift.id}"${shift.id === envOf(ctx).shift ? " selected" : ""}>${esc(shift.label)}</option>`).join("")}</select></label>`;

  // ---------- ฟอร์มหนึ่งขั้น ----------
  const messageHtml = (job) => (ui.error && ui.error.key === job.key && !ui.error.k ? `<div class="rff-alert" role="alert">${esc(ui.error.text)}</div>` : "");
  const detailsHtml = (id, summary, body) => `<details class="rff-more" data-rff-details="${esc(id)}"${ui.opened.has(id) ? " open" : ""}><summary>${esc(summary)}</summary>${body}</details>`;
  function sheetHtml(ctx, job) {
    const saving = Boolean(ui.saving);
    const draft = draftOf(job);
    const history = historyOf(ctx, job);
    const past = history.length ? detailsHtml(`past:${job.key}`, `ขั้นที่ทำแล้ว (${history.length})`, stepsHtml(ctx, history)) : "";
    const track = job.track?.length > 1 ? `<ol class="rff-track">${job.track.map((label, index) => `<li class="${index < job.at ? "is-done" : index === job.at ? "is-now" : ""}"${index === job.at ? ' aria-current="step"' : ""}>${esc(label)}</li>`).join("")}</ol>` : "";
    const head = `<header><button class="rff-back" type="button" data-rff-back aria-label="กลับไปรายการงาน"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><div><h2 tabindex="-1">${esc(job.label)}</h2><p>${esc(job.name)}</p><p class="rff-ref">${esc([refText(job), job.order.id].filter(Boolean).join(" · "))}</p></div></header>`;
    if (!F().canStart(job)) {
      const skip = job.status === "rest" && job.lot && ctx.can("skipRest") ? ctx.ui.openButton("ข้ามเวลาตาก", "skipRest", { lotId: job.lot.id }, { ariaLabel: `ข้ามเวลาตาก ${job.lot.id}` }) : "";
      const text = job.status === "rest" ? `เริ่มได้ ${R().fmtDateTime(job.readyAt)} (${waitText(job, ctx.now)})` : `กักรอ QC: ${holdText(job)}`;
      return `<div class="rff-sheet">${head}<div class="rff-body">${track}<div class="rff-alert is-wait">${esc(text)}</div>${skip}${past}</div></div>`;
    }
    if (!ctx.can("station")) return `<div class="rff-sheet">${head}<div class="rff-body">${track}<p class="rff-muted">บัญชีนี้ดูคิวได้ แต่บันทึกงานไม่ได้</p>${past}</div></div>`;
    const fields = F().fieldsOf(job, draft, ctx.data, envOf(ctx)).filter((field) => field.k !== "shift");
    const standard = F().standardOf(job, draft, ctx.data);
    draft.shown = F().stdTag(job, draft, ctx.data);
    const cabs = fields.filter((field) => field.cab);
    // สีของยางเลือกก่อน (มาตรฐานทุกช่องขึ้นกับสี) · ขั้นที่ 3 ทำก่อนฉีด จึงอยู่เหนือค่าตั้งเครื่องฉีด
    const color = fields.filter((field) => field.k === "std");
    const step3 = fields.filter((field) => field.step3);
    const main = fields.filter((field) => !field.extra && !field.cab && !field.step3 && field.k !== "std");
    // แผงเครื่องอยู่ก่อนยอดงาน: ช่องที่เลือกก่อน (วิธีอบ จำนวนที่เข้าอบ) อยู่เหนือแผง
    const at = cabs.length ? main.findIndex((field) => field.k === "goodQty") : -1;
    const [before, after] = at > 0 ? [main.slice(0, at), main.slice(at)] : at === 0 ? [[], main] : [main, []];
    const group = (list) => (list.length ? `<div class="rff-fields">${list.map((field) => fieldHtml(job, draft, field, saving)).join("")}</div>` : "");
    const extra = fields.filter((field) => field.extra);
    const extraOpen = extra.some((field) => errorFor(job, field) || draft.touched[field.k]);
    if (extraOpen) ui.opened.add(`extra:${job.key}`);
    return `<form class="rff-sheet" data-rff-form="${esc(job.key)}" novalidate>${head}<div class="rff-body">${track}${messageHtml(job)}${group(color)}${step3.length ? `<fieldset class="rff-part"><legend>ขั้นที่ 3 ก่อนฉีด</legend>${settingsHtml("", standard.before)}${group(step3)}</fieldset>` : ""}${standardHtml(ctx, job, standard)}
        ${group(before)}${cabs.length ? machineHtml(ctx, job, draft, cabs, saving) : ""}${group(after)}
        ${extra.length ? detailsHtml(`extra:${job.key}`, "ค่าอื่น (ไม่บังคับ)", `<div class="rff-fields">${extra.map((field) => fieldHtml(job, draft, field, saving)).join("")}</div>`) : ""}${past}</div>
      <footer>${shiftHtml(ctx, saving)}<button class="btn rf-btn" type="submit"${saving ? " disabled" : ""}>${saving ? "กำลังบันทึก…" : "บันทึก"}</button></footer></form>`;
  }

  // ---------- งานของฉัน ----------
  const flagHtml = (job, now) => (job.status === "hold" ? '<span class="rff-flag is-hold">กักรอ QC</span>' : `<span class="rff-flag is-${job.status}">${esc(waitText(job, now))}</span>`);
  const rowHtml = (ctx, job, open) => `<li><button class="rff-row is-${job.status}${open ? " is-open" : ""}" type="button" data-rff-open="${esc(job.key)}"${open ? ' aria-current="true"' : ""}><span class="rff-ico">${uiIcon(STATION_ICON[job.station])}</span>
      <span class="rff-main"><strong>${esc(job.label)}</strong><span>${esc(job.name)}</span><small>${esc(refText(job))}</small></span><span class="rff-side">${job.urgent ? '<span class="rff-flag is-urgent">ด่วน</span>' : ""}${flagHtml(job, ctx.now)}<b>${esc(qtyText(job))}</b></span></button></li>`;
  const doneHtml = (ctx) => (ui.done ? `<div class="rff-done" role="status" tabindex="-1" data-rff-done><span aria-hidden="true">${uiIcon("approve")}</span><p>${esc(ui.done.text)}</p>${ui.done.lots.length === 1 ? ctx.ui.openButton("พิมพ์ป้าย", "tag", { kind: "lot", id: ui.done.lots[0] }, { className: "secondary small", ariaLabel: `พิมพ์ป้าย ${ui.done.lots[0]}` }) : ""}</div>` : "");
  function workHtml(ctx) {
    const all = jobsOf(ctx);
    const station = R().STAGES.includes(ctx.params.get("station")) ? ctx.params.get("station") : null;
    const jobs = station ? all.filter((job) => job.station === station) : all;
    const asked = ctx.params.get("job");
    // ระหว่างรอผลบันทึก: ฟอร์มค้างที่งานเดิม (ข้อมูลในหน้าขยับไปขั้นถัดไปแล้ว)
    const chosen = ui.saving?.single ?? jobs.find((job) => job.key === asked) ?? null;
    // งานที่เปิดไว้หายไป: ไม่เปิดงานอื่นแทนเอง (ฟอร์มขั้นถัดไปที่เติมค่าไว้แล้วจะถูกกดบันทึกต่อโดยไม่ทันสังเกต)
    const shown = chosen ?? (asked ? null : jobs.find(F().canStart)) ?? null;
    const filters = [{ id: null, label: "ทุกสถานี" }, ...R().STAGES.map((id) => ({ id, label: R().STAGE_LABEL[id] }))];
    const filterHtml = `<div class="rff-filter" role="group" aria-label="กรองตามสถานี">${filters.map((row) => { const count = F().readyCount(all, row.id); return `<button type="button" data-rff-station="${row.id ?? ""}" aria-pressed="${station === row.id}">${esc(row.label)} <b>${count}</b></button>`; }).join("")}</div>`;
    const groups = F().groupsOf(jobs).map((group) => {
      const all = ui.more.has(`work:${group.id}`);
      const at = group.jobs.findIndex((job) => job.key === asked);
      const list = all || at >= GROUP_CAP ? group.jobs : group.jobs.slice(0, GROUP_CAP);
      const more = group.jobs.length - list.length;
      return `<section class="rff-group"><h2>${esc(group.label)} <span>${group.jobs.length}</span></h2><ul>${list.map((job) => rowHtml(ctx, job, job.key === shown?.key)).join("")}</ul>${more > 0 ? `<button class="btn rf-btn secondary" type="button" data-rff-more="work:${group.id}">ดูอีก ${more} งาน</button>` : ""}</section>`;
    }).join("");
    // งานที่เปิดไว้หายจากคิวตอนข้อมูลใหม่เข้ามา: ฟอร์มปิดเอง จึงต้องบอกเหตุผล
    const gone = asked && !chosen && !ui.done?.keys.includes(asked) ? `<div class="rff-alert" role="alert">${esc(goneText(all, asked))}</div>` : "";
    const empty = `<div class="card rf-card">${ctx.ui.empty("ไม่มีงานค้าง", station ? '<button class="btn rf-btn secondary" type="button" data-rff-station="">ดูทุกสถานี</button>' : "")}</div>`;
    return `<div class="rff-work${chosen ? " has-open" : ""}"><div class="rff-list">${filterHtml}${doneHtml(ctx)}${gone}${groups || empty}</div>${shown ? `<div class="rff-panel">${sheetHtml(ctx, shown)}</div>` : ""}</div>`;
  }

  // ---------- ตารางบันทึกหลายล็อต (หัวหน้า RB) ----------
  const pickable = (ctx, station) => jobsOf(ctx).filter((job) => job.station === station && F().canStart(job));
  // แถวที่ติ๊กไว้ทำต่อไม่ได้แล้ว (คนอื่นบันทึกไปก่อน / ถูกกัก): เอาออกพร้อมบอกเสมอ ทั้งตอนวาดหน้าใหม่และตอนกดบันทึก
  // เฉพาะแถวของสถานีนี้ (ขั้นอยู่ในคีย์) แถวที่ติ๊กไว้ที่สถานีอื่นรอแจ้งที่หน้าของมันเอง
  const STEP_STATION = Object.freeze({ mix: "mixing", ext: "extrusion", cur: "curing", fin: "finishing" });
  const stationOfKey = (key) => STEP_STATION[String(key).split("|")[1]?.slice(0, 3)];
  function dropLost(jobs, station) {
    const lost = [...ui.picked].filter((key) => { if (stationOfKey(key) !== station) return false; const job = jobs.find((row) => row.key === key); return !job || !F().canStart(job); });
    if (!lost.length) return false;
    for (const key of lost) { ui.picked.delete(key); if (!jobs.some((job) => job.key === key)) ui.drafts.delete(key); }
    // เหตุผลที่ฐานข้อมูลเพิ่งปฏิเสธ (เช่น ตากไม่ครบ) ต้องยังอ่านได้
    const before = ui.error?.table === station && !ui.error.k ? `${ui.error.text} · ` : "";
    ui.error = { key: null, table: station, text: `${before}${lost.length} ล็อตที่ติ๊กไว้มีคนบันทึกแล้วหรือทำต่อไม่ได้ เอาออกจากรายการที่จะบันทึกแล้ว ตรวจก่อนกดบันทึก` };
    return true;
  }
  function tableHtml(ctx, station, jobs, title) {
    const env = envOf(ctx);
    const rows = jobs.map((job) => { const draft = draftOf(job); draft.shown = F().stdTag(job, draft, ctx.data); return { job, draft, fields: F().fieldsOf(job, draft, ctx.data, env).filter((field) => field.k !== "shift" && !(field.extra && !draft.touched[field.k])) }; });
    const columns = [];
    for (const row of rows) for (const field of row.fields) if (!isReason(field) && !columns.some((column) => column.k === field.k)) columns.push(field);
    // คอลัมน์ที่มีเฉพาะบางแถวไม่เลื่อนไปต่อท้าย: เรียงตามแถวที่มีช่องมากที่สุด ช่องที่แถวนั้นไม่มีแทรกต่อจากช่องก่อนหน้าของแถวตัวเอง
    const order = [];
    for (const row of [...rows].sort((a, b) => b.fields.length - a.fields.length)) row.fields.forEach((field, index) => { if (!order.includes(field.k)) order.splice(index ? order.indexOf(row.fields[index - 1].k) + 1 : 0, 0, field.k); });
    const place = (column) => (column.k === "std" ? -1 : order.indexOf(column.k)); // สีของยางมาก่อน: ค่ามาตรฐานของช่องอื่นขึ้นกับสีที่เลือก
    columns.sort((a, b) => place(a) - place(b));
    const ranges = Object.fromEntries(columns.map((column) => [column.k, [...new Set(rows.map((row) => row.fields.find((field) => field.k === column.k)).filter(Boolean).map((field) => F().rangeOf(field)))]]));
    const saving = Boolean(ui.saving);
    const noSheet = (job, draft) => { const standard = station === "finishing" || (station === "mixing" && job.lot) ? null : F().standardOf(job, draft, ctx.data); return Boolean(standard) && !standard.sheet && !standard.needColor; };
    // หัวคอลัมน์ใช้ร่วมกันทุกแถว: ปุ่มยืนยันบอกรหัสสีของแถวในช่อง · ช่องของขั้นที่ 3 บอกขั้น
    const nameOf = (field) => (field.kind === "confirm" ? (field.k === "color" ? "สี" : "เคมีขั้นที่ 3") : field.step3 ? `ขั้นที่ 3 ${field.label}` : field.label);
    // ช่องของตู้ HCM รวมใต้หัว "ตู้ n" ตารางจึงแคบพอให้เห็นครบทั้งแถว
    const cabs = columns.some((column) => column.cab);
    const headCell = (column) => `<th scope="col"${cabs && !column.cab ? ' rowspan="2"' : ""}${column.cab && column.k.startsWith("t") ? ' class="is-first"' : ""}>${esc(column.cab ? column.label.replace(/ตู้ \d$/, "") : nameOf(column))}${column.unit ? ` <small>${esc(column.unit)}</small>` : ""}${ranges[column.k].length === 1 && ranges[column.k][0] ? `<small class="rff-range">${esc(ranges[column.k][0])}</small>` : ""}</th>`;
    const both = cabs ? ' rowspan="2"' : "";
    const top = columns.map((column) => (!column.cab ? headCell(column) : column.k.startsWith("t") ? `<th scope="colgroup" colspan="2" class="is-first">ตู้ ${column.cab}</th>` : "")).join("");
    const head = `<tr><th class="rff-pick"${both}><span class="sr-only">เลือก</span></th><th scope="col"${both}>ยาง / ล็อต</th>${top}</tr>${cabs ? `<tr>${columns.filter((column) => column.cab).map(headCell).join("")}</tr>` : ""}`;
    const id = `table:${jobs[0].step}`;
    const wrong = rows.findIndex((row) => ui.error?.key === row.job.key);
    const list = ui.more.has(id) || wrong >= GROUP_CAP ? rows : rows.slice(0, GROUP_CAP);
    const body = list.map(({ job, draft, fields }) => {
      const picked = ui.picked.has(job.key);
      const cells = columns.map((column) => {
        const field = fields.find((row) => row.k === column.k);
        if (!field) return '<td class="is-none"></td>';
        const label = `${field.kind === "confirm" ? field.label : nameOf(field)} ${job.ref}${job.batchNo ? ` ชุดที่ ${job.batchNo}` : ""}`;
        const value = F().valueOf(draft, field);
        const control = field.kind === "confirm" ? checkHtml(job, field, value, { label, disabled: saving }) : field.kind === "choice" ? selectHtml(job, field, value, { label, disabled: saving }) : `<div class="rff-box">${inputHtml(job, field, value, { label, disabled: saving })}</div>`;
        const reasons = field.k === "scrapQty" ? fields.filter(isReason).map((reason) => { const text = F().valueOf(draft, reason); return `<div data-field="${reason.k}" class="rff-reason${errorFor(job, reason) ? " is-error" : ""}">${reason.kind === "choice" ? selectHtml(job, reason, text, { label: `${reason.label} ${job.ref}`, disabled: saving }) : `<div class="rff-box">${inputHtml(job, reason, text, { label: `${reason.label} ${job.ref}`, disabled: saving })}</div>`}${errorHtml(job, reason)}</div>`; }).join("") : "";
        const mixed = ranges[column.k].length > 1;
        return `<td class="${field.kind === "number" ? "" : "is-choice"}${stateClass(draft, field, errorFor(job, field))}${mixed ? " has-range" : ""}" data-field="${field.k}" data-label="${esc(`${nameOf(field)}${field.unit ? ` (${field.unit})` : ""}`)}">${control}<small class="rff-hint" id="${fieldId(job, field)}-hint">${esc(hintText(draft, field))}</small>${errorHtml(job, field)}${reasons}</td>`;
      }).join("");
      const flag = `${job.urgent ? '<span class="rff-flag is-urgent">ด่วน</span> ' : ""}${job.status === "rush" ? '<span class="rff-flag is-rush">ทำต่อทันที</span>' : ""}`;
      return `<tr class="${picked ? "is-picked" : ""}" data-row="${esc(job.key)}"><td class="rff-pick"><label><input type="checkbox" data-rff-pick="${esc(job.key)}"${picked ? " checked" : ""}${saving ? " disabled" : ""} aria-label="${esc(`เลือก ${job.ref}${job.batchNo ? ` ชุดที่ ${job.batchNo}` : ""}`)}"></label></td>
        <th scope="row"><a href="${esc(ctx.url("work", { job: job.key }))}">${esc(job.name)}</a><small>${esc(refText(job))}</small>${noSheet(job, draft) ? "<small>ยังไม่มีใบมาตรฐาน</small>" : ""}${flag ? `<span>${flag}</span>` : ""}${ui.error?.key === job.key && !ui.error.k ? `<p class="rff-error" role="alert">${esc(ui.error.text)}</p>` : ""}</th>${cells}</tr>`;
    }).join("");
    const more = rows.length - list.length;
    return `<section class="card rff-table${cabs ? " is-cabs" : ""}" data-rf-mod="${station}"><h2>${esc(title)} <span>${jobs.length}</span></h2><div class="rff-scroll"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>${more > 0 ? `<button class="btn rf-btn secondary" type="button" data-rff-more="${id}">ดูอีก ${more} งาน</button>` : ""}</section>`;
  }
  function stationHtml(ctx, station) {
    const all = jobsOf(ctx);
    const tabs = `<nav class="rff-tabs" aria-label="สถานี">${R().STAGES.filter((id) => ctx.canSee(id)).map((id) => `<a href="${esc(ctx.url(id))}"${id === station ? ' aria-current="page"' : ""}>${esc(R().STAGE_LABEL[id])} <b>${F().readyCount(all, id)}</b></a>`).join("")}</nav>`;
    const jobs = all.filter((job) => job.station === station);
    const ready = jobs.filter(F().canStart);
    if (isStaff(ctx) || !ctx.can("station")) {
      return `${tabs}${doneHtml(ctx)}<div class="card rf-card rff-goto"><span class="rff-ico">${uiIcon(STATION_ICON[station])}</span><p>${ready.length ? `พร้อมทำ ${ready.length} งาน` : "ไม่มีงานค้าง"}</p>${ctx.ui.link(isStaff(ctx) && ctx.can("station") ? "บันทึกที่งานของฉัน" : "ดูคิวงาน", ctx.url("work", { station }), "btn rf-btn")}</div>`;
    }
    if (!ui.saving) dropLost(all, station);
    const steps = [...new Set(ready.map((job) => job.step))].sort();
    const tables = steps.map((step) => { const list = ready.filter((job) => job.step === step); return tableHtml(ctx, station, list, list[0].label); }).join("");
    const waiting = jobs.filter((job) => !F().canStart(job));
    const waitAll = ui.more.has("wait");
    const waitList = waitAll ? waiting : waiting.slice(0, GROUP_CAP);
    const wait = waiting.length ? `<section class="card rf-card rff-wait"><h2>ยังทำไม่ได้ <span>${waiting.length}</span></h2><ul>${waitList.map((job) => `<li><div><strong>${esc(job.label)}</strong> ${esc(job.name)}<small>${esc(refText(job))}</small></div><div class="rff-why"><span>${esc(job.status === "rest" ? `${waitText(job, ctx.now)} (${R().fmtDateTime(job.readyAt)})` : `กักรอ QC: ${holdText(job)}`)}</span>${job.status === "rest" && job.lot && ctx.can("skipRest") ? ctx.ui.openButton("ข้ามเวลาตาก", "skipRest", { lotId: job.lot.id }, { className: "secondary small", ariaLabel: `ข้ามเวลาตาก ${job.lot.id}` }) : ""}</div></li>`).join("")}</ul>${waiting.length > waitList.length ? `<button class="btn rf-btn secondary" type="button" data-rff-more="wait">ดูอีก ${waiting.length - waitList.length} งาน</button>` : ""}</section>` : "";
    const count = ready.filter((job) => ui.picked.has(job.key)).length;
    const bar = ready.length ? `<div class="rff-bar${count ? " is-on" : ""}" data-rff-bar>${shiftHtml(ctx, Boolean(ui.saving))}<p role="status">${count ? "" : "ติ๊กล็อตที่ทำแล้ว"}</p><button class="btn rf-btn" type="button" data-rff-save${count && !ui.saving ? "" : " disabled"}>${ui.saving ? "กำลังบันทึก…" : count ? `บันทึก ${count} ล็อต` : "บันทึก"}</button></div>` : "";
    const problem = ui.error?.table === station ? `<div class="rff-alert" role="alert" tabindex="-1" data-rff-problem>${esc(ui.error.table && ui.error.k ? `ยังไม่มีล็อตไหนถูกบันทึก แก้ช่องที่ผิดแล้วกดบันทึกอีกครั้ง` : ui.error.text)}</div>` : "";
    return `${tabs}${doneHtml(ctx)}${problem}${tables || `<div class="card rf-card">${ctx.ui.empty("ไม่มีงานพร้อมทำที่สถานีนี้", station === "mixing" && !wait && ctx.canSee("requisition") ? ctx.ui.link("ไปหน้าเบิกเคมี", ctx.url("requisition"), "btn rf-btn secondary") : "")}</div>`}${bar}${wait}`;
  }

  // ---------- บันทึก ----------
  const newIdOf = (job, ctx) => {
    // เลขล็อตจองครั้งเดียวต่อฟอร์ม: กดซ้ำหลังคำตอบหายใช้เลขเดิม จึงไม่เกิดล็อตที่สอง
    if ((job.station === "mixing" && job.lot) || job.openLot) return undefined;
    const draft = draftOf(job);
    if (!draft.newId) {
      const taken = new Set([...ui.drafts.values()].map((row) => row.newId).filter(Boolean));
      draft.newId = ctx.actions.nextLotId(ctx.allData, job.station, ctx.now, taken);
    }
    return draft.newId;
  };
  const errorText = (error) => { try { return typeof root.friendlyError === "function" ? root.friendlyError(error) : error?.message; } catch { return error?.message; } };
  // จำเครื่องที่ใช้ล่าสุดของแต่ละขั้น (เฉพาะงานผสม ขั้นอื่นมีเครื่องเดียว)
  const remember = (job, row) => { if (job.station === "mixing") device.set(job.step, row.machine); };

  async function save(host, jobs, table) {
    const ctx = host.fresh();
    const env = { ...envOf(ctx), confirmCabinets: !table }; // ตารางของหัวหน้า: ติ๊กแถวแล้วกดบันทึก = ตรวจแล้ว
    ui.error = null;
    ui.done = null;
    // ใบมาตรฐานเปลี่ยนหลังวาดฟอร์ม (หน้าไม่วาดใหม่ระหว่างพิมพ์): ค่าที่เติมให้เปลี่ยนตาม ต้องให้เห็นค่าใหม่ก่อนบันทึก
    const changed = jobs.find((job) => draftOf(job).shown !== undefined && draftOf(job).shown !== F().stdTag(job, draftOf(job), ctx.data));
    if (changed) { ui.error = { key: changed.key, table, text: `ใบมาตรฐานเพิ่งเปลี่ยน ตรวจค่าในฟอร์มอีกครั้งแล้วกดบันทึก${table ? ` (${changed.ref})` : ""}` }; host.paint({ error: true }); return; }
    for (const job of jobs) {
      const wrong = F().check(job, draftOf(job), ctx.data, env);
      if (wrong) { if (wrong.cab) ui.cabs.set(job.key, wrong.cab); ui.error = { key: job.key, table, ...wrong }; host.paint({ error: true }); return; }
    }
    const sent = jobs.map((job) => ({ job, ...F().payloadOf(job, draftOf(job), ctx.data, env, newIdOf(job, ctx)) }));
    const { action } = sent[0];
    const feedback = root.MNP_RUBBERFLOW;
    const bomJobs = sent.map(({ row }) => feedback?.bomJobOfAction?.(action, row)).filter(Boolean);
    ui.saving = { single: table ? null : jobs[0] };
    const result = ctx.store.run(action, sent.length > 1 ? { rows: sent.map(({ row }) => row) } : sent[0].row);
    if (!result.ok) { ui.saving = null; failed(host, result.error, sent, table); return; }
    host.paint();
    const outcome = result.saving ? await result.saving : { ok: true };
    ui.saving = null;
    if (!outcome.ok) { failed(host, outcome.error, sent, table); return; }
    succeeded(host, sent, table, [].concat(result.result ?? []));
    for (const bomJob of new Map(bomJobs.map((row) => [JSON.stringify(row), row])).values()) feedback.showBomFeedback?.(bomJob);
  }
  function succeeded(host, sent, table) {
    const ctx = host.fresh();
    const ids = sent.map(({ job, row }) => row.newId ?? job.lot?.id).filter(Boolean);
    for (const { job, row } of sent) { remember(job, row); ui.drafts.delete(job.key); ui.picked.delete(job.key); ui.cabs.delete(job.key); }
    const texts = sent.map(({ job }, index) => F().resultText(job, ctx.data, ids[index], ctx.now));
    const held = sent.length - texts.filter((text) => !text.includes("กักรอ QC")).length;
    ui.done = { lots: ids, keys: sent.map(({ job }) => job.key), text: sent.length === 1 ? texts[0] : `บันทึกแล้ว ${sent.length} ล็อต${held ? ` ถูกกักรอ QC ${held} ล็อต` : ""}` };
    if (!table) host.setParams({ job: null });
    host.paint({ focus: "[data-rff-done]" });
  }
  function failed(host, error, sent, table) {
    const ctx = host.fresh();
    // คำตอบหายแต่ฐานข้อมูลรับไปแล้ว: ข้อมูลล่าสุดมีของที่เพิ่งส่งครบ = สำเร็จ
    if (sent.every(({ job, row }) => F().alreadySaved(job, row, ctx.data, ctx.user?.name))) { succeeded(host, sent, table); return; }
    const now = new Map(jobsOf(ctx).map((job) => [job.key, job]));
    // เลขที่จองไว้ถูกล็อตอื่นใช้ไปแล้ว (อีกเครื่องบันทึกพร้อมกัน): จองใหม่ตอนกดครั้งถัดไป
    for (const { job, row } of sent) if (row.newId && ctx.allData.lots.some((lot) => lot.id === row.newId)) delete draftOf(job).newId;
    const conflict = CONFLICT.includes(error?.code);
    const gone = conflict ? sent.find(({ job }) => { const next = now.get(job.key); return !next || !F().canStart(next); }) : null;
    const index = Number.isInteger(error?.row) ? error.row : gone ? sent.indexOf(gone) : -1;
    const job = sent[index]?.job ?? sent[0].job;
    const text = gone && error.code !== "RF_RESTING" ? TAKEN_TEXT : conflict && error.code !== "RF_RESTING" ? "ข้อมูลเพิ่งเปลี่ยน โหลดล่าสุดให้แล้ว ค่าที่กรอกยังอยู่ กดบันทึกอีกครั้ง" : errorText(error) || "บันทึกไม่สำเร็จ ค่าที่กรอกยังอยู่ กดบันทึกอีกครั้ง";
    for (const row of sent) if (conflict && !now.has(row.job.key)) { ui.drafts.delete(row.job.key); ui.picked.delete(row.job.key); }
    ui.error = { key: job.key, table, text: table && sent.length > 1 ? `${text} (${job.ref}) ยังไม่มีล็อตไหนถูกบันทึก` : text };
    // งานหายไปจากคิวแล้ว (คนอื่นทำไปแล้ว): ปิดฟอร์ม บอกเหตุผลที่รายการ
    if (!table && !now.has(job.key)) { host.setParams({ job: job.key }); ui.error = null; ui.done = null; host.paint({ error: true }); root.showToast?.(text, "error"); return; }
    host.paint({ error: true });
  }

  // ---------- ผูก event (ครั้งเดียวต่อช่องของหน้า วาดเนื้อในใหม่เองได้) ----------
  const cssId = (value) => (root.CSS?.escape ? root.CSS.escape(value) : String(value).replace(/["\\]/g, "\\$&"));
  let current = null; // ช่องของหน้าที่แสดงอยู่ (หน้าอาจถูกวาดใหม่ระหว่างรอผลบันทึก)
  function mount(node, ctx, viewOf, table) {
    const host = {
      node, table,
      fresh: () => (typeof ctx.fresh === "function" ? ctx.fresh() : ctx),
      // เปลี่ยน ?job= ?station= โดยไม่โหลดหน้าใหม่ · push = มีรายการในประวัติ (ปุ่มย้อนกลับปิดฟอร์ม)
      setParams(extra, { push = false } = {}) {
        const href = host.fresh().pageUrl(extra);
        if (!node.isConnected || root.location.hash === href.slice(href.indexOf("#"))) return;
        root.history[push ? "pushState" : "replaceState"](null, "", href);
      },
      paint({ focus = "", error = false, stay = false } = {}) {
        if (!node.isConnected) {
          if (current !== host && current?.node.isConnected && current.table === table) current.paint({ focus, error });
          else if (error && ui.error) root.showToast?.(ui.error.text, "error");
          else if (ui.done) root.showToast?.(ui.done.text);
          return;
        }
        const active = root.document.activeElement;
        const keep = active && node.contains(active) && active.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;
        const top = node.querySelector(".rff-body")?.scrollTop ?? 0;
        const sides = [...node.querySelectorAll(".rff-scroll")].map((box) => box.scrollLeft);
        const now = host.fresh();
        node.innerHTML = viewOf(now);
        root.MNP_RUBBERFLOW_BIND?.(node, now);
        const body = node.querySelector(".rff-body");
        if (body && (stay || !focus)) body.scrollTop = top;
        node.querySelectorAll(".rff-scroll").forEach((box, index) => { box.scrollLeft = sides[index] ?? 0; });
        if (error) {
          const wrong = ui.error?.k ? node.querySelector(`[data-job="${cssId(ui.error.key)}"][data-k="${ui.error.k}"]:not(button)`) : node.querySelector('[role="alert"]');
          wrong?.closest("details")?.setAttribute("open", "");
          wrong?.scrollIntoView({ block: "center", inline: "center" });
          if (ui.error?.k) wrong?.focus({ preventScroll: true });
        } else if (focus) {
          const target = node.querySelector(focus);
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: "nearest" });
        } else if (keep) {
          const same = root.document.getElementById(keep.id);
          same?.focus({ preventScroll: true });
          try { if (Number.isInteger(keep.start)) same?.setSelectionRange(keep.start, keep.end); } catch { /* ช่องที่ไม่มีตำแหน่งเคอร์เซอร์ */ }
        }
      },
    };
    current = host;
    const jobBy = (key) => jobsOf(host.fresh()).find((job) => job.key === key) ?? null;
    const setPicked = (key, on) => {
      if (on === ui.picked.has(key)) return;
      if (on) ui.picked.add(key); else ui.picked.delete(key);
      const row = node.querySelector(`[data-row="${cssId(key)}"]`);
      row?.classList.toggle("is-picked", on);
      const box = row?.querySelector("[data-rff-pick]");
      if (box) box.checked = on;
      const bar = node.querySelector("[data-rff-bar]");
      if (!bar) return;
      const count = pickable(host.fresh(), table).filter((job) => ui.picked.has(job.key)).length;
      bar.classList.toggle("is-on", count > 0);
      bar.querySelector("p").textContent = count ? "" : "ติ๊กล็อตที่ทำแล้ว";
      const button = bar.querySelector("[data-rff-save]");
      button.disabled = !count;
      button.textContent = count ? `บันทึก ${count} ล็อต` : "บันทึก";
    };
    // ค่าของช่องเปลี่ยน: อัปเดตสีและคำเตือนของช่องนั้นในที่เดิม (ไม่วาดทั้งหน้า) · ช่องที่ทำให้ช่องอื่นโผล่/หายจึงวาดใหม่
    const update = (input, value) => {
      const job = jobBy(input.dataset.job);
      if (!job) {
        if (table) { ui.error = { key: null, table, text: goneText(jobsOf(host.fresh()), input.dataset.job) }; host.paint({ error: true }); }
        return;
      }
      const ctxNow = host.fresh();
      const draft = draftOf(job);
      const shape = () => F().fieldsOf(job, draft, ctxNow.data, envOf(ctxNow)).map((field) => `${field.k}${field.std ?? ""}`).join();
      const before = shape();
      F().setValue(draft, input.dataset.k, value);
      if (table) setPicked(job.key, true);
      const machine = input.closest("[data-rff-machine]");
      if (machine) F().markCabinets(job, draft, ctxNow.data, [cabNow(job)]);
      if (ui.error?.key === job.key && ui.error.k === input.dataset.k) {
        ui.error = null;
        node.querySelectorAll(".rff-error, [data-rff-problem]").forEach((item) => item.remove());
        input.removeAttribute("aria-invalid");
      }
      if (shape() !== before || ["std", "route"].includes(input.dataset.k)) { host.paint(); return; }
      if (machine) refreshMachine(machine, ctxNow, job, draft);
      const field = F().fieldsOf(job, draft, ctxNow.data, envOf(ctxNow)).find((row) => row.k === input.dataset.k);
      const box = input.closest("[data-field]");
      if (!field || !box) return;
      for (const name of ["std", "edited", "out"]) box.classList.toggle(`is-${name}`, F().fieldState(draft, field) === name);
      box.classList.remove("is-error");
      const hint = box.querySelector(".rff-hint");
      if (hint) hint.textContent = hintText(draft, field);
      box.querySelectorAll("[data-rff-set]").forEach((pick) => pick.setAttribute("aria-pressed", String(Number(pick.dataset.rffSet) === F().numberOf(value))));
    };
    // ป้ายสถานะของตู้และปุ่มยืนยันรวม (ช่องที่กำลังพิมพ์ไม่ถูกวาดใหม่)
    const refreshMachine = (machine, now, job, draft) => {
      const cabs = F().fieldsOf(job, draft, now.data, envOf(now)).filter((field) => field.cab);
      machine.querySelector("[data-rff-cabs]").innerHTML = cabTiles(now, job, draft, cabs, false);
      machine.querySelector("[data-rff-confirmbox]").innerHTML = confirmHtml(now, job, draft, cabs, false);
    };
    node.addEventListener("input", (event) => { const input = event.target.closest?.(".rff-num[data-k]"); if (input) update(input, input.value); });
    node.addEventListener("change", (event) => {
      const target = event.target;
      if (target.matches("[data-rff-pick]")) { setPicked(target.dataset.rffPick, target.checked); return; }
      if (target.matches("[data-rff-shift]")) { ui.shift = target.value || null; return; }
      if (target.matches("select[data-k], input[type=radio][data-k]")) update(target, target.value);
      if (target.matches("input[type=checkbox][data-k]")) update(target, target.checked ? target.value : "");
    });
    node.addEventListener("focusin", (event) => { if (event.target.matches?.(".rff-num")) event.target.select(); });
    node.addEventListener("toggle", (event) => { const id = event.target.dataset?.rffDetails; if (!id) return; if (event.target.open) ui.opened.add(id); else ui.opened.delete(id); }, true);
    // Enter ในตาราง = ช่องเดียวกันของแถวถัดไป เหมือนโปรแกรมตาราง
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !table || !event.target.matches?.(".rff-num, .rff-select")) return;
      event.preventDefault();
      for (let row = event.target.closest("tr")?.nextElementSibling; row; row = row.nextElementSibling) {
        const next = row.querySelector(`[data-k="${event.target.dataset.k}"]`);
        if (next) { next.focus(); return; }
      }
    });
    node.addEventListener("click", (event) => {
      const at = (selector) => event.target.closest?.(selector);
      const step = at("[data-rff-step]");
      if (step) {
        const input = step.parentElement.querySelector(".rff-num");
        input.value = String(Math.max(0, +((F().numberOf(input.value) || 0) + Number(step.dataset.rffStep)).toFixed(3)));
        update(input, input.value);
        return;
      }
      const pick = at("[data-rff-set]");
      if (pick) {
        const input = pick.closest("[data-field]").querySelector(".rff-num");
        input.value = pick.dataset.rffSet;
        update(input, input.value);
        return;
      }
      const cabinet = ui.saving ? null : at("[data-rff-cab], [data-rff-confirm]");
      if (cabinet) {
        const job = jobBy(cabinet.dataset.job);
        if (!job) { host.paint(); return; }
        const cab = Number(cabinet.dataset.rffCab);
        if (cab) ui.cabs.set(job.key, cab);
        F().markCabinets(job, draftOf(job), host.fresh().data, cab ? [cab] : undefined);
        if (ui.error?.key === job.key && ui.error.k === "cabinets") ui.error = null;
        host.paint({ focus: cab ? `[data-rff-cab="${cab}"]` : "[data-rff-checked]", stay: true });
        return;
      }
      const more = at("[data-rff-more]");
      if (more) { ui.more.add(more.dataset.rffMore); host.paint(); return; }
      if (ui.saving) return;
      const station = at("[data-rff-station]");
      if (station) { ui.done = null; host.setParams({ station: station.dataset.rffStation || null, job: null }); host.paint({ focus: `[data-rff-station="${station.dataset.rffStation}"]` }); return; }
      const open = at("[data-rff-open]");
      if (open) {
        const isOpen = Boolean(host.fresh().params.get("job"));
        ui.done = null;
        if (ui.error?.key !== open.dataset.rffOpen) ui.error = null;
        host.setParams({ job: open.dataset.rffOpen }, { push: !isOpen });
        host.paint({ focus: ".rff-sheet h2" });
        return;
      }
      if (at("[data-rff-back]")) {
        const key = host.fresh().params.get("job");
        host.setParams({ job: null });
        host.paint({ focus: key ? `[data-rff-open="${cssId(key)}"]` : "" });
        return;
      }
      if (at("[data-rff-save]")) {
        const all = jobsOf(host.fresh());
        // ไม่บันทึกแถวที่เหลือไปเงียบ ๆ ให้ตรวจก่อน
        ui.error = null;
        if (dropLost(all, table)) { ui.done = null; host.paint({ error: true }); return; }
        const jobs = all.filter((job) => job.station === table && F().canStart(job) && ui.picked.has(job.key));
        if (jobs.length) save(host, jobs, table);
      }
    });
    node.addEventListener("submit", (event) => {
      event.preventDefault();
      if (ui.saving) return;
      const key = event.target.dataset.rffForm;
      const job = jobBy(key);
      if (job) { save(host, [job], null); return; }
      // ขั้นของฟอร์มนี้ไม่อยู่ในคิวแล้ว: ไม่บันทึก ปิดฟอร์มและบอกเหตุผล (ห้ามเปลี่ยนไปบันทึกขั้นถัดไปแทน)
      const text = goneText(jobsOf(host.fresh()), key);
      ui.drafts.delete(key);
      ui.error = null;
      ui.done = null;
      host.setParams({ job: key }); // คงงานที่หายไว้ใน URL: รายการบอกเหตุผล และไม่เปิดงานอื่นแทน
      host.paint({ error: true });
      root.showToast?.(`${text} ค่าที่กรอกไม่ได้ถูกบันทึก`, "error");
    });
  }

  // ---------- หน้า ----------
  const wrap = (ctx, html) => `<div class="rff" data-rf-floor>${html}</div>`;
  pages.work = (ctx) => ({
    html: `${ctx.ui.pageHead("งานของฉัน")}${wrap(ctx, workHtml(ctx))}`,
    bind: (rootNode, context) => { const node = rootNode.querySelector("[data-rf-floor]"); if (node) mount(node, context, workHtml, null); },
  });
  // ส่วนบนของหน้าสถานี (modules/rubberflow-pages-line.js)
  const stationTop = (ctx, station) => ({
    html: wrap(ctx, stationHtml(ctx, station)),
    bind: (rootNode, context) => { const node = rootNode.querySelector("[data-rf-floor]"); if (node) mount(node, context, (now) => stationHtml(now, station), station); },
  });
  // ระหว่างโหลดข้อมูลครั้งแรก: โครงแถวว่าง (ไม่บอกว่าไม่มีงานก่อนรู้จริง)
  const skeleton = (page) => (page === "work" || STATION_ICON[page] ? `<div class="rff rff-skeleton" role="status" aria-label="กำลังโหลดงาน">${"<i></i>".repeat(6)}</div>` : "");

  root.MNP_RUBBERFLOW_FLOOR_UI = { busy, stationTop, skeleton, lotSteps, stepsHtml, state: ui };
})(window);
