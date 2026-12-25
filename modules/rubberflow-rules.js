// RubberFlow MES (แผนก RB โหมดทดสอบ) — ค่าคงที่ สเปกกระบวนการ สูตรคำนวณ และการจัดรูปแบบ ยกมาจากต้นแบบ
// prototypes/rubber-mes/src/lib/rules.js + lib/format.js ทั้งไฟล์ (เปลี่ยนเฉพาะรูปแบบโมดูล: script ธรรมดา + CommonJS)
// ไม่มี DOM/Supabase เทสต์ด้วย node --test (scripts/tests/rubberflow-rules.test.mjs)
//
// สายผลิต 4 สถานี: ผสม (mixing) → ฉีด (extrusion) → อบ (curing) → ตกแต่ง/บรรจุ (finishing)
// SPECS คือช่วงที่ยอมรับของแต่ละค่า ค่าที่หลุดช่วงทำให้ล็อตถูก QC Hold อัตโนมัติใน modules/rubberflow-actions.js
(function (root) {
  const DAY = 86400000;
  const HOUR = 3600000;

  const STAGES = Object.freeze(["mixing", "extrusion", "curing", "finishing"]);
  const STAGE_LABEL = Object.freeze({
    warehouse: "คลังวัตถุดิบ",
    mixing: "ผสมยาง",
    extrusion: "ฉีดขึ้นรูป",
    curing: "อบยาง",
    finishing: "ส่งมอบและบรรจุ",
    fg: "คลังสินค้าสำเร็จรูป",
  });
  const NEXT_STAGE = Object.freeze({ mixing: "extrusion", extrusion: "curing", curing: "finishing" });
  const PREV_STAGE = Object.freeze({ extrusion: "mixing", curing: "extrusion", finishing: "curing" });

  const SHIFTS = Object.freeze([
    { id: "D", label: "กะ D (07:00–15:00)" },
    { id: "E", label: "กะ E (15:00–23:00)" },
    { id: "N", label: "กะ N (23:00–07:00)" },
  ].map((shift) => Object.freeze(shift)));

  // ชื่อเครื่องตามใบมาตรฐานการผลิต (เจ้าของ 2026-12-25) · ฉีดและอบมีเครื่องเดียวต่อขั้น ระบบบันทึกให้ ไม่ถาม · ชื่อเครื่องอบตรงกับที่ฐานข้อมูลตั้งให้ล็อตที่ไม่ระบุแม่พิมพ์
  const MACHINES = Object.freeze({
    mixing: Object.freeze(["เครื่องตียาง Auto", "Auto เล็ก", "2 ลูกกลิ้ง"]),
    extrusion: Object.freeze(["เครื่องฉีด"]), oven: Object.freeze(["ตู้อบ"]), hcm: Object.freeze(["HCM"]),
  });
  // เครื่องที่เติมให้ต่อขั้นผสม (ใบไม่ได้บอกเครื่องของขั้นเตรียมวัตถุดิบ = เลือกเอง)
  const MIX_MACHINE = Object.freeze({ 1: "เครื่องตียาง Auto", 2: "เครื่องตียาง Auto", 3: "2 ลูกกลิ้ง" });

  // ช่วงกระบวนการที่ใช้ตัดสิน QC Hold อัตโนมัติ (target ± tol หรือ min/max)
  // มิติการฉีดไม่มีค่ากลาง: target / tol มาจากสูตรยาง (recipe.extrusionSpec · extrusionSpecOf) ที่นี่เก็บเฉพาะชื่อ หน่วย และเพดานยางหมุนเวียน
  // การอบไม่มีค่ากลางเช่นกัน: สเปกอยู่ต่อรหัสยางต่อวิธีอบ (cureSpecs · cureSpecOf)
  const SPECS = Object.freeze({
    extrusion: Object.freeze({
      thickness: Object.freeze({ label: "ความหนา", unit: "mm" }),
      width: Object.freeze({ label: "ความกว้าง", unit: "mm" }),
      weightPerM: Object.freeze({ label: "น้ำหนักต่อเมตร", unit: "g/m" }),
      reworkMaxPct: 10,
    }),
    lab: Object.freeze({
      hardness: Object.freeze({ label: "ความแข็ง", unit: "Shore A", target: 65, tol: 5, method: "ASTM D2240" }),
      tensile: Object.freeze({ label: "ความต้านแรงดึง", unit: "MPa", min: 10, method: "ASTM D412" }),
      elongation: Object.freeze({ label: "การยืดตัว ณ จุดขาด", unit: "%", min: 300, method: "ASTM D412" }),
      sg: Object.freeze({ label: "ความถ่วงจำเพาะ", unit: "-", target: 1.18, tol: 0.03, method: "ASTM D297" }),
      t90: Object.freeze({ label: "เวลาสุก MDR t90", unit: "min", target: 3.2, tol: 0.5, method: "ASTM D5289" }),
    }),
  });

  const WEIGH_TOL_PCT = 1.5; // ค่าเบี่ยงเบนที่ยอมรับต่อวัตถุดิบหนึ่งรายการ
  const WEIGH_TOL_MIN_KG = 0.02;

  const isBlank = (value) => value === "" || value === null || value === undefined || Number.isNaN(Number(value));

  function inSpec(value, spec) {
    if (isBlank(value)) return false;
    const v = Number(value);
    if (spec.min !== undefined && v < spec.min) return false;
    if (spec.max !== undefined && v > spec.max) return false;
    if (spec.target !== undefined && Math.abs(v - spec.target) > spec.tol + 1e-9) return false;
    return true;
  }

  function specText(spec) {
    if (spec.target !== undefined) return `${spec.target} ± ${spec.tol} ${spec.unit}`;
    if (spec.min !== undefined && spec.max !== undefined) return `${spec.min}–${spec.max} ${spec.unit}`;
    if (spec.min !== undefined) return `≥ ${spec.min} ${spec.unit}`;
    return `≤ ${spec.max} ${spec.unit}`;
  }

  function specLimits(spec) {
    if (spec.target !== undefined) return { lsl: spec.target - spec.tol, usl: spec.target + spec.tol };
    return { lsl: spec.min, usl: spec.max };
  }

  // สเปกมิติการฉีดของสูตร (20261129010000 · ตรงกับ private.rf_save_lots): recipe.extrusionSpec = { thickness?: {target, tol}, width?: ..., weightPerM?: ... }
  // คืนเฉพาะค่าที่สูตรกำหนด พร้อมชื่อและหน่วย { key: { label, unit, target, tol } } · สูตรไม่มีสเปก = {} (ล็อตไม่ถูกกักตามมิติ ไม่มีมาตรฐานให้แสดง ไม่เข้ากราฟ SPC)
  const EXTRUSION_KEYS = Object.freeze(["thickness", "width", "weightPerM"]);
  function extrusionSpecOf(recipe) {
    const raw = recipe?.extrusionSpec;
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const key of EXTRUSION_KEYS) {
      const row = raw[key];
      const target = Number(row?.target);
      const tol = Number(row?.tol);
      if (row && typeof row === "object" && Number.isFinite(target) && target > 0 && Number.isFinite(tol) && tol >= 0) out[key] = { ...SPECS.extrusion[key], target, tol };
    }
    return out;
  }
  // สเปกที่ใช้ตัดสินล็อตฉีดของ WO = สเปกของ revision ที่ WO ผูก (ร่าง revision ใหม่ไม่มีผลกับ WO ที่เปิดไปแล้ว)
  const orderExtrusionSpec = (recipes, order) => (order ? extrusionSpecOf(recipeOf(recipes, order.recipeId, order.recipeRevision)) : {});
  // ช่วงที่ยอมรับในข้อความกัก "2.5±0.1" (ตัวเดียวกับฐานข้อมูล 20270309010000)
  const rangeText = (spec) => `${spec.target}±${spec.tol}`;
  // เหตุผลที่ล็อตฉีดถูกกัก: ค่าที่สูตรกำหนดแต่วัดได้นอกช่วง (ข้อความเดียวกับฐานข้อมูล "ความหนา 2.68 mm นอกสเปก 2.5±0.1")
  const extrusionHoldReasons = (params, spec) => EXTRUSION_KEYS.filter((key) => spec[key] && !inSpec(params?.[key], spec[key]))
    .map((key) => `${spec[key].label} ${params[key]} ${spec[key].unit} นอกสเปก ${rangeText(spec[key])}`);

  // ---------- การอบ ----------
  // สเปกการอบต่อรหัสยาง (public.rf_cure_specs) เลิกใช้กับล็อตใหม่แล้ว เหลือไว้ตัดสินตอนแก้ล็อตที่บันทึกก่อนมีใบมาตรฐาน (params ไม่มี std)
  // "ยาง" = รหัสยางใน BOM ของงาน (order.itemCode) ไม่ใช่รหัสสูตร · แยกตามวิธีอบ: Oven เวลาเป็นนาที ไม่มีความดัน · HCM เวลาเป็นวินาที
  // data.cureSpecs = [{ id: รหัสยาง, cure: { oven?: { temp?: {target, tol}, time? }, hcm?: { temp?, time?, pressure? }, route? }, updatedAt, updatedBy }]
  // ไม่มีสเปกของวิธีที่เลือก = บันทึกได้ ไม่กักอัตโนมัติ
  const CURE_METHODS = Object.freeze([
    Object.freeze({ id: "oven", label: "Oven", timeUnit: "นาที", reasonUnit: "นาที", keys: Object.freeze(["temp", "time"]) }),
    Object.freeze({ id: "hcm", label: "HCM", timeUnit: "วินาที", reasonUnit: "s", keys: Object.freeze(["temp", "time", "pressure"]) }),
  ]);
  const cureMethodOf = (id) => CURE_METHODS.find((method) => method.id === id) ?? null;
  const cureKeys = (method) => cureMethodOf(method)?.keys ?? [];
  const CURE_FIELD = Object.freeze({ temp: Object.freeze({ label: "อุณหภูมิอบ", unit: "°C" }), time: Object.freeze({ label: "เวลาอบ", unit: "" }), pressure: Object.freeze({ label: "ความดัน", unit: "bar" }) });
  // ชื่อ หน่วย ของค่าหนึ่งในวิธีอบหนึ่ง (หน่วยของเวลาตามวิธี · ยังไม่เลือกวิธี = ไม่มีหน่วย)
  const cureField = (method, key) => ({ label: CURE_FIELD[key].label, unit: key === "time" ? cureMethodOf(method)?.timeUnit ?? "" : CURE_FIELD[key].unit });
  // ค่ากลางเดิม: ใช้กับล็อตเก่าที่บันทึกก่อนมีวิธีอบ (params ไม่มี method) เท่านั้น
  const OLD_CURE_SPEC = Object.freeze({
    temp: Object.freeze({ label: "อุณหภูมิอบ", unit: "°C", target: 200, tol: 6 }),
    time: Object.freeze({ label: "เวลาอบ", unit: "s", target: 150, tol: 10 }),
    pressure: Object.freeze({ label: "ความดัน", unit: "bar", target: 150, tol: 15 }),
  });
  const orderItemCode = (order) => order?.itemCode ?? order?.productCode ?? "";
  // สเปกของวิธีอบหนึ่งของรหัสยาง { key: {target, tol} } · ไม่มีรหัส / แถว / วิธี = {}
  function cureSpecFor(data, itemCode, method) {
    const row = itemCode ? (data?.cureSpecs ?? []).find((item) => item.id === itemCode) : null;
    return row?.cure?.[method] ?? {};
  }
  const cureSpecOf = (data, order, method) => cureSpecFor(data, orderItemCode(order), method);
  // เส้นทางอบ: ลำดับวิธีอบที่ต้องบันทึก มาจากใบมาตรฐาน (มี HCM = Oven ต่อด้วย HCM · ไม่มี = Oven) · ยังไม่มีใบ = ผู้บันทึกเลือกเอง (null)
  const CURE_ROUTES = Object.freeze([
    Object.freeze({ id: "oven", label: "Oven", steps: Object.freeze(["oven"]) }),
    Object.freeze({ id: "hcm", label: "HCM", steps: Object.freeze(["hcm"]) }),
    Object.freeze({ id: "oven_hcm", label: "Oven ต่อด้วย HCM", steps: Object.freeze(["oven", "hcm"]) }),
  ]);
  const cureRouteOf = (id) => CURE_ROUTES.find((route) => route.id === id) ?? null;
  const cureRouteFor = (data, order, pickId) => {
    const { sheet } = standardFor(data, order, pickId);
    return sheet ? cureRouteOf(sheet.values?.hcm ? "oven_hcm" : "oven") : null;
  };
  // ล็อตหรือขั้นที่บันทึกหลังมีใบมาตรฐาน: มีคีย์ std เสมอ ({ id, rev, spec } หรือ null = ตอนนั้นยังไม่มีใบ)
  const hasStd = (row) => Boolean(row) && typeof row === "object" && row.std !== undefined;
  // ขั้นที่บันทึกแล้วของล็อตอบ Oven ต่อด้วย HCM (params.steps) · ล็อตวิธีเดียว = []
  const cureStepsOf = (lot) => (Array.isArray(lot?.params?.steps) ? lot.params.steps : []);
  // เหตุผลที่ล็อตอบถูกกัก (ข้อความเดียวกับฐานข้อมูล) · มี std: ใบมาตรฐานที่เก็บไว้กับล็อต · ล็อตที่มีวิธีอบแต่ไม่มี std: ค่าที่สเปกเดิมกำหนด · ล็อตเก่าสุด: ค่ากลางเดิม
  function cureHoldReasons(params, spec) {
    if (hasStd(params)) return standardHoldReasons(params.method, params, params.std?.spec);
    const method = cureMethodOf(params?.method);
    if (!method) {
      return Object.entries(OLD_CURE_SPEC).filter(([key, row]) => !inSpec(params?.[key], row)).map(([key, row]) => `${row.label} ${params?.[key]} ${row.unit} นอกสเปก`);
    }
    return method.keys.filter((key) => spec?.[key] && !inSpec(params[key], spec[key]))
      .map((key) => `${CURE_FIELD[key].label} ${params[key]} ${key === "time" ? method.reasonUnit : CURE_FIELD[key].unit} นอกสเปก ${rangeText(spec[key])}`);
  }
  // ล็อต Oven ต่อด้วย HCM: เหตุผลของทุกขั้น ขึ้นต้นด้วยชื่อขั้น ("Oven อุณหภูมิอบ 175 °C นอกสเปก 160±5")
  const cureStepReasons = (steps, specOf) => steps.flatMap((step) => (hasStd(step) ? standardHoldReasons(step.method, step, step.std?.spec, "Oven ")
    : cureHoldReasons(step, specOf(step.method)).map((text) => `${cureMethodOf(step.method).label} ${text}`)));
  // ค่าที่บันทึกของล็อตอบ เช่น "HCM · 200 °C · 150 วินาที · 150 bar" · ล็อตเก่าไม่มีวิธีอบ แสดงแต่ค่า · Oven ต่อด้วย HCM = สองขั้นคั่นด้วย →
  function cureText(params) {
    if (Array.isArray(params?.steps)) return params.steps.map(cureText).join(" → ");
    const method = cureMethodOf(params?.method);
    if (Array.isArray(params?.cabinets)) return `${method.label} · ${params.cabinets.map((row) => row.temp).join(" / ")} °C · สายพาน ${params.cabinets.map((row) => row.speed).join(" / ")}`;
    const keys = method ? method.keys : ["temp", "time", "pressure"];
    const timeUnit = method?.timeUnit ?? "วินาที";
    const values = keys.filter((key) => !isBlank(params?.[key])).map((key) => `${params[key]} ${key === "time" ? timeUnit : CURE_FIELD[key].unit}`);
    return [...(method ? [method.label] : []), ...values].join(" · ");
  }
  const CURE_METHOD_REQUIRED_TEXT = "ต้องเลือกวิธีอบ (Oven, HCM หรือ Oven ต่อด้วย HCM)";
  const STD_COLOR_TEXT = "รหัสยางนี้มีใบมาตรฐานหลายสี กรุณาเลือกสีของยาง";
  // ---------- ใบมาตรฐานการผลิตต่อรหัสยาง + สี (ตรงกับ public.rf_standards / rf_standard_tols · docs/specs/rubberflow-standards.md) ----------
  // data.standards = [{ id, itemCode (ไม่รวมสี), color, customer ("" = ทั่วไป), rev, status draft|approved|retired, values, issues: [{ path, text }], source, … }]
  // values = { mix: { notes[], stages[]: { stage 1|2, mixerTemp?, dumpTemp?, mixMin? } }, step3: { method, temp, min, note }, extrusion: { screen, chiller, water[3], plate, shaft, head, rpm[] },
  //            raw: { id?, od?, th?, w? }, oven: { temp, min, tray }, hcm?: { cabinets[4]: { temp, speed }, strands, exitSize } }
  // ค่าที่กักได้เป็นคู่ { target, tol? } หรือช่วง { min, max } · ช่องว่าง = ไม่มีคีย์ · ค่าที่แสดงอย่างเดียวเป็นข้อความ
  const STD_RAW = Object.freeze([
    Object.freeze({ id: "id", param: "innerDia", label: "ID", name: "เส้นผ่านศูนย์กลางใน (ID)", unit: "mm" }),
    Object.freeze({ id: "od", param: "outerDia", label: "OD", name: "เส้นผ่านศูนย์กลางนอก (OD)", unit: "mm" }),
    Object.freeze({ id: "th", param: "thickness", label: "ความหนา", name: "ความหนา", unit: "mm" }),
    Object.freeze({ id: "w", param: "width", label: "ความกว้าง", name: "ความกว้าง", unit: "mm" }),
  ]);
  // รูปทรงจากรหัสยาง (ช่วงที่ 3 ของรหัส) → ขนาดยางดิบที่ต้องมี · โปรไฟล์ = ตามช่องที่ใบมี
  const STD_SHAPES = Object.freeze({
    "01": Object.freeze({ label: "กลมตัน", raw: Object.freeze(["od"]) }),
    "02": Object.freeze({ label: "ท่อ", raw: Object.freeze(["id", "od"]) }),
    "03": Object.freeze({ label: "แผ่น", raw: Object.freeze(["th", "w"]) }),
    "04": Object.freeze({ label: "สี่เหลี่ยม", raw: Object.freeze(["th", "w"]) }),
    "05": Object.freeze({ label: "โปรไฟล์", raw: Object.freeze([]) }),
  });
  const HCM_CABINETS = Object.freeze([1, 2, 3, 4]);
  // ค่าเผื่อกลางของแผนก RB (data.standardTols = [{ id, tol, history }]) ใช้เมื่อใบไม่ได้ให้ค่าเผื่อเอง · ยังไม่ตั้ง = บันทึกได้ ไม่กัก
  const STD_TOLS = Object.freeze([
    Object.freeze({ id: "ovenMin", label: "เวลาตู้อบ", unit: "นาที" }),
    Object.freeze({ id: "hcmLow", label: "อุณหภูมิ HCM ตู้ 1–2", unit: "°C" }),
    Object.freeze({ id: "hcmHigh", label: "อุณหภูมิ HCM ตู้ 3–4", unit: "°C" }),
    Object.freeze({ id: "raw", label: "ขนาดยางดิบ", unit: "mm" }),
  ]);
  const cabinetTolKey = (cabinet) => (Number(cabinet) <= 2 ? "hcmLow" : "hcmHigh");
  // ชื่อสีและชื่อลูกค้าเทียบแบบไม่สนตัวพิมพ์และช่องว่างซ้ำ (ตรงกับ private.rf_std_key)
  const nameKey = (value) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  // RB-<สูตรยาง>-<รูปทรง>[-<สี>]-<ยาว>-<รู/หนา>-<วงนอก> → รหัสไม่รวมสี + สี (ตรงกับ private.rf_std_code) · รหัสรูปอื่นคืนทั้งรหัส ไม่มีสี valid = false
  const codeText = (raw) => String(raw ?? "").replace(/\s+/g, "").replace(/-{2,}/g, "-").toUpperCase();
  function stdCode(raw) {
    const full = codeText(raw);
    const parts = full.split("-");
    const tail = parts.slice(-3);
    if (parts[0] !== "RB" || parts.length < 6 || !tail.every((part) => /^\d+(\.\d+)?$/.test(part))) return { code: full, color: "", compound: "", type: "", valid: false };
    return { code: [...parts.slice(0, 3), ...tail].join("-"), color: parts.slice(3, -3).join("-"), compound: parts[1], type: parts[2], valid: true };
  }
  // ใบของสถานะหนึ่งที่ตรงกับใบสั่งผลิต: รหัสเดียวกัน (รหัสระบุสี = ต้องตรงสี) · ใบของลูกค้ารายนั้นมาก่อนใบทั่วไป
  function standardChoices(data, order, status = "approved") {
    const item = stdCode(orderItemCode(order));
    const color = nameKey(item.color);
    const usable = item.code ? (data?.standards ?? []).filter((row) => row.status === status && row.itemCode === item.code && (!color || nameKey(row.color) === color)) : [];
    const customer = nameKey(order?.customer);
    const own = customer ? usable.filter((row) => nameKey(row.customer) === customer) : [];
    return (own.length ? own : usable.filter((row) => !nameKey(row.customer))).sort((a, b) => (nameKey(a.color) < nameKey(b.color) ? -1 : 1));
  }
  // ใบที่ใช้กับใบสั่งผลิต: ใบที่อนุมัติแล้ว · เหลือหลายสี = ต้องเลือกสี (จำไว้ที่ order.stdColor)
  function standardFor(data, order, pickId) {
    const choices = standardChoices(data, order);
    const sheet = choices.length < 2 ? choices[0] ?? null
      : choices.find((row) => row.id === pickId) ?? choices.find((row) => nameKey(row.color) === nameKey(order?.stdColor)) ?? null;
    return { sheet, choices, needColor: choices.length > 1 && !sheet };
  }
  // รหัสยางของใบสั่งผลิตที่ยังเปิดอยู่ซึ่งไม่มีใบใช้งาน: หนึ่งแถวต่อรหัส เรียงตามกำหนดส่งที่ใกล้สุด · ต้องเลือกสี (needColor) = มีใบแล้ว จึงไม่อยู่ในนี้
  // color มาจากรหัสเท่านั้น (สีของใบสั่งผลิตเชื่อไม่ได้ ระบบใส่ "ดำ" ให้เมื่อ BOM ไม่ระบุ) · drafts = ร่างที่ใบสั่งผลิตเหล่านี้จะใช้เมื่ออนุมัติ · needsNew = มีใบสั่งผลิตที่ไม่มีแม้แต่ร่าง
  function standardMissing(data) {
    const rows = new Map();
    for (const order of data?.orders ?? []) {
      const code = codeText(orderItemCode(order));
      if (!code || !OPEN_ORDER.includes(order.status) || standardFor(data, order).choices.length) continue;
      if (!rows.has(code)) { const item = stdCode(code); rows.set(code, { code, itemCode: item.code, color: item.color, valid: item.valid, dueDate: Infinity, orders: [], drafts: [], needsNew: false }); }
      const row = rows.get(code);
      const drafts = standardChoices(data, order, "draft");
      row.orders.push(order);
      row.dueDate = Math.min(row.dueDate, Number(order.dueDate) || Infinity);
      row.needsNew ||= !drafts.length;
      row.drafts.push(...drafts.filter((sheet) => !row.drafts.includes(sheet)));
    }
    const due = (order) => Number(order.dueDate) || Infinity;
    const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    for (const row of rows.values()) row.orders.sort((a, b) => compare(due(a), due(b)) || compare(a.id, b.id));
    return [...rows.values()].sort((a, b) => compare(a.dueDate, b.dueDate) || compare(a.code, b.code));
  }
  const standardTols = (data) => Object.fromEntries(STD_TOLS.map(({ id }) => {
    const tol = (data?.standardTols ?? []).find((row) => row.id === id)?.tol;
    return [id, tol === null || tol === undefined ? null : Number(tol)];
  }));
  // ค่าเผื่อที่ใช้จริง: ของใบเอง → ค่ากลาง → ไม่มี (คู่ที่ไม่มี tol ไม่กัก) · ค่าที่ใบให้เป็นช่วงใช้ช่วงนั้น
  const withTol = (pair, tol) => (!pair || pair.target === undefined || pair.tol !== undefined || tol === null || tol === undefined ? pair : { ...pair, tol });
  // มาตรฐานของหนึ่งขั้นที่เก็บคู่กับล็อต (params.std.spec): ค่าเผื่อถูกตัดสินตอนบันทึก แก้ใบหรือค่ากลางภายหลังไม่เปลี่ยนล็อต (ตรงกับ private.rf_std_spec)
  function standardSpec(values, tols, part) {
    const v = values ?? {};
    const compact = (row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
    if (part === "extrusion") return compact({ rpm: v.extrusion?.rpm, ...Object.fromEntries(STD_RAW.map((field) => [field.param, withTol(v.raw?.[field.id], tols?.raw)])), step3: v.step3 });
    if (part === "oven") return compact({ temp: v.oven?.temp, time: withTol(v.oven?.min, tols?.ovenMin) });
    return { cabinets: HCM_CABINETS.map((n) => compact({ temp: withTol(v.hcm?.cabinets?.[n - 1]?.temp, tols?.[cabinetTolKey(n)]), speed: v.hcm?.cabinets?.[n - 1]?.speed })) };
  }
  // { id, rev, spec } ของขั้นหนึ่งของใบสั่งผลิต · ไม่มีใบ = null (กรอกเอง ไม่กัก) · ใบที่ไม่มีค่าของ HCM = ช่วงว่างทุกตู้ (ไม่กักเช่นกัน แต่ล็อตยังบอกได้ว่าใช้ใบไหน)
  function standardRef(data, order, part, pickId) {
    const { sheet } = standardFor(data, order, pickId);
    if (!sheet) return null;
    return { id: sheet.id, rev: sheet.rev, spec: standardSpec(sheet.values, standardTols(data), part) };
  }
  // ช่วงในข้อความกัก "146±5" / "140–150" / "ไม่เกิน 92" · ยังไม่มีค่าเผื่อ = ค่าเป้าหมายอย่างเดียว
  const pairText = (pair) => (!pair ? "" : pair.min !== undefined ? `${pair.min}–${pair.max}` : pair.max !== undefined ? `ไม่เกิน ${pair.max}` : pair.tol === undefined ? `${pair.target}` : `${pair.target}±${pair.tol}`);
  const pairHolds = (pair) => Boolean(pair) && (pair.min !== undefined || pair.max !== undefined || pair.tol !== undefined);
  const pairOut = (value, pair) => pairHolds(pair) && !inSpec(value, pair);
  const holdText = (label, value, unit, pair) => `${label} ${value} ${unit} นอกสเปก ${pairText(pair)}`;
  // เหตุผลกักของล็อตที่บันทึกตามใบมาตรฐาน (ข้อความเดียวกับฐานข้อมูล) · รอบเครื่องและความเร็วสายพานไม่กักเสมอ
  function standardHoldReasons(part, params, spec, prefix = "") {
    if (part === "extrusion") return STD_RAW.filter((field) => pairOut(params?.[field.param], spec?.[field.param])).map((field) => holdText(field.label, params[field.param], field.unit, spec[field.param]));
    if (part === "oven") {
      return [["temp", "อุณหภูมิอบ", "°C"], ["time", "เวลาอบ", "นาที"]].filter(([key]) => pairOut(params?.[key], spec?.[key])).map(([key, label, unit]) => holdText(`${prefix}${label}`, params[key], unit, spec[key]));
    }
    return HCM_CABINETS.filter((n) => pairOut(params?.cabinets?.[n - 1]?.temp, spec?.cabinets?.[n - 1]?.temp))
      .map((n) => holdText(`HCM ตู้ ${n}`, params.cabinets[n - 1].temp, "°C", spec.cabinets[n - 1].temp));
  }
  // ขั้นที่ 3 ในใบเป็นข้อความ: ตัวเลขเดียว ("60" / "60 °C") = เติมให้และเทียบได้ · มีตัวเลขแต่ไม่ใช่ค่าเดียว ("55-60") = ให้กรอกเอง · ไม่มีตัวเลข = แสดงให้ดู
  const step3Number = (text) => { const match = /^(\d+(?:\.\d+)?)\s*(?:°\s*C|นาที)?$/.exec(String(text ?? "").trim()); return match ? Number(match[1]) : null; };
  const step3Asks = (text) => /\d/.test(String(text ?? ""));
  const step3Text = (step) => [step?.method, isBlank(step?.temp) ? "" : `${step.temp} °C`, isBlank(step?.min) ? "" : `${step.min} นาที`].filter(Boolean).join(" · ");
  function step3Diffs(step, want) {
    if (!step || !want) return [];
    const numbers = [["temp", "อุณหภูมิ", "°C"], ["min", "เวลา", "นาที"]].filter(([key]) => step3Number(want[key]) !== null && !isBlank(step[key]) && Math.abs(step3Number(want[key]) - Number(step[key])) >= 1e-9)
      .map(([key, label, unit]) => `ขั้นที่ 3 ${label} ${step[key]} ${unit} ใบกำหนด ${step3Number(want[key])}`);
    return [...(want.method && nameKey(want.method) !== nameKey(step.method) ? [`ขั้นที่ 3 ${step.method} ใบกำหนด ${want.method}`] : []), ...numbers];
  }
  // ค่าที่ไม่กักแต่ต่างจากใบ ให้เห็นย้อนหลัง: ขั้นที่ 3 รอบเครื่อง (ใบมีได้หลายค่า ตรงค่าใดค่าหนึ่งก็พอ) และความเร็วสายพาน
  // ค่าผสมที่ไม่กัก (อุณหภูมิเครื่อง เวลา) แต่ต่างจากใบ
  const mixDiffs = (stages, spec) => (spec.stages ? stages ?? [] : []).flatMap((row) => {
    const want = mixRow(spec, row.stage) ?? {};
    return [["mixerTemp", "เครื่องผสม", "°C"], ["mixMin", "เวลา", "นาที"]].filter(([key]) => want[key]?.target !== undefined && !isBlank(row[key]) && Math.abs(want[key].target - Number(row[key])) >= 1e-9)
      .map(([key, label, unit]) => `ขั้น ${row.stage} ${label} ${row[key]} ${unit} ใบกำหนด ${want[key].target}`);
  });
  function standardDiffs(params, std) {
    const spec = std?.spec;
    if (!spec) return [];
    const step3 = step3Diffs(params?.step3, spec.step3);
    const rpm = spec.rpm?.length && !isBlank(params?.rpm) && !spec.rpm.some((value) => Math.abs(value - Number(params.rpm)) < 1e-9)
      ? [`รอบเครื่อง ${params.rpm} RPM ใบกำหนด ${spec.rpm.join(" หรือ ")}`] : [];
    return [...step3, ...mixDiffs(params?.stages, spec), ...rpm, ...HCM_CABINETS.filter((n) => {
      const target = spec.cabinets?.[n - 1]?.speed;
      const speed = params?.cabinets?.[n - 1]?.speed;
      return target !== undefined && !isBlank(speed) && Math.abs(target - Number(speed)) >= 1e-9;
    }).map((n) => `สายพานตู้ ${n} ${params.cabinets[n - 1].speed} ใบกำหนด ${spec.cabinets[n - 1].speed}`)];
  }
  // การบันทึกหนึ่งครั้งของล็อตที่มีใบมาตรฐาน (ล็อตขั้นเดียว = params · Oven ต่อด้วย HCM = แต่ละขั้น) → [{ std, diffs }]
  const standardEntries = (lot) => (cureStepsOf(lot).length ? cureStepsOf(lot) : [lot?.params ?? {}]).filter((row) => row.std).map((row) => ({ std: row.std, method: row.method ?? "", diffs: standardDiffs(row, row.std) }));

  // ค่าที่ใบให้ไว้ดูอย่างเดียว (ตั้งเครื่อง / วิธีวาง) ต่อสถานี: [ช่อง, ชื่อ, หน่วย]
  const STD_SETTINGS = Object.freeze({
    step3: Object.freeze([["method", "วิธี", ""], ["temp", "อุณหภูมิ", "°C"], ["min", "เวลา", "นาที"], ["note", "หมายเหตุ", ""]]),
    extrusion: Object.freeze([["plate", "หน้าแปลน", "mm"], ["shaft", "เพลา", "mm"], ["head", "หัวโมลด์", ""], ["screen", "ตะแกรง", "mm"], ["chiller", "น้ำ Chiller", "°C"], ["water", "น้ำเครื่องฉีด", "°C"]]),
    oven: Object.freeze([["tray", "วางถาด", ""]]),
    hcm: Object.freeze([["strands", "จำนวนเส้น", "เส้น"], ["exitSize", "ขนาดที่ออกจากเครื่อง", "mm"]]),
  });
  // ข้อความของค่าที่เป็นตัวเลขล้วนต่อท้ายด้วยหน่วย (ค่าที่พิมพ์หน่วยหรือคำอธิบายมาแล้วแสดงตามที่พิมพ์)
  const withUnit = (text, unit) => (unit && /^[\d\s.,/×x*→–-]+$/.test(text) ? `${text} ${unit}` : text);
  // ค่าที่วัดของล็อตฉีดเป็นข้อความเดียว (ล็อตเก่าไม่มีรอบเครื่องและ ID / OD)
  const extrusionText = (params) => [["rpm", "รอบเครื่อง", "RPM"], ...STD_RAW.map((field) => [field.param, field.label, field.unit]), ["weightPerM", SPECS.extrusion.weightPerM.label, SPECS.extrusion.weightPerM.unit]]
    .filter(([key]) => !isBlank(params?.[key])).map(([key, label, unit]) => `${label} ${params[key]} ${unit}`).join(" · ");
  const standardSettings = (values, station) => (STD_SETTINGS[station] ?? []).map(([key, label, unit]) => {
    const raw = values?.[station]?.[key];
    const text = Array.isArray(raw) ? raw.filter(Boolean).join(" → ") : String(raw ?? "");
    return { key, label, text: text && withUnit(text, unit) };
  }).filter((row) => row.text);

  // ทุกช่องของใบ เรียงตามลำดับผลิต ใช้วาดใบ ฟอร์ม และเทียบสอง Rev. · kind: text | pair (ค่า ± ค่าเผื่อ หรือช่วง) | rpm | number (zero = ใส่ 0 ได้) | notes | flag (มี = จริง)
  // use: hold = หลุดช่วงแล้วกักล็อต · record = บันทึกค่าจริงแต่ไม่กัก · ไม่มี = แสดงให้พนักงานดู
  const STD_STATIONS = Object.freeze([
    Object.freeze({ id: "mix", label: "ผสมขั้น 1–2" }), Object.freeze({ id: "step3", label: "ขั้นที่ 3 ก่อนฉีด" }), Object.freeze({ id: "extrusion", label: "ฉีดยาง" }),
    Object.freeze({ id: "oven", label: "ตู้อบ (Oven)" }), Object.freeze({ id: "hcm", label: "HCM" }),
  ]);
  const STD_FIELDS = Object.freeze([
    { station: "mix", path: "mix.notes", label: "คำแนะนำ", kind: "notes" },
    ...[1, 2].flatMap((stage) => [["mixerTemp", "อุณหภูมิเครื่องผสม", "°C", { use: "record" }], ...(stage === 2 ? [["mixerMax", "อุณหภูมิเครื่องผสม ไม่เกิน", "°C", { use: "hold" }]] : []),
      ["dumpTemp", "อุณหภูมิปล่อยยาง", "°C", { use: "hold" }], ["mixMin", "เวลาผสม", "นาที", { use: "record" }], ["restHours", "เวลาตาก", "ชม.", { zero: true }]]
      .map(([key, label, unit, more]) => ({ station: "mix", path: `mix.${stage}.${key}`, label: `ขั้น ${stage} ${label}`, unit, kind: "number", stage, key, ...more }))),
    { station: "mix", path: "mix.noColor", label: "ไม่ผสมสี", kind: "flag" },
    ...STD_SETTINGS.step3.map(([key, label, unit]) => ({ station: "step3", path: `step3.${key}`, label, unit, kind: "text", ...(key === "note" ? {} : { use: "record" }) })),
    ...STD_SETTINGS.extrusion.flatMap(([key, label, unit]) => (key === "water" ? [0, 1, 2].map((index) => ({ station: "extrusion", path: `extrusion.water.${index}`, label: `${label} จุด ${index + 1}`, unit, kind: "text" }))
      : [{ station: "extrusion", path: `extrusion.${key}`, label, unit, kind: "text" }])),
    { station: "extrusion", path: "extrusion.rpm", label: "รอบเครื่อง", unit: "RPM", kind: "rpm", use: "record" },
    ...STD_RAW.map((field) => ({ station: "extrusion", path: `raw.${field.id}`, label: `ยางดิบ ${field.label}`, unit: field.unit, kind: "pair", use: "hold", tolKey: "raw", raw: field.id })),
    { station: "oven", path: "oven.temp", label: "อุณหภูมิ", unit: "°C", kind: "pair", use: "hold", tolKey: null },
    { station: "oven", path: "oven.min", label: "เวลา", unit: "นาที", kind: "pair", use: "hold", tolKey: "ovenMin" },
    ...STD_SETTINGS.oven.map(([key, label, unit]) => ({ station: "oven", path: `oven.${key}`, label, unit, kind: "text" })),
    ...HCM_CABINETS.flatMap((cab) => [
      { station: "hcm", path: `hcm.${cab}.temp`, label: `อุณหภูมิตู้ ${cab}`, unit: "°C", kind: "pair", use: "hold", tolKey: cabinetTolKey(cab), cab },
      { station: "hcm", path: `hcm.${cab}.speed`, label: `สายพานตู้ ${cab}`, unit: "", kind: "number", use: "record", cab },
    ]),
    ...STD_SETTINGS.hcm.map(([key, label, unit]) => ({ station: "hcm", path: `hcm.${key}`, label, unit, kind: "text" })),
  ].map((field) => Object.freeze(field)));
  const stdFieldOf = (path) => STD_FIELDS.find((field) => field.path === path) ?? null;
  // ชื่อช่องเมื่ออยู่นอกหัวข้อของสถานี เช่น "Oven อุณหภูมิ" · ช่องค่าเผื่อ = "ค่าเผื่อ…"
  function stdFieldName(path) {
    if (path === "hcm.on") return "ขั้น HCM";
    const field = stdFieldOf(path.replace(/\.tol$/, ""));
    const name = `${{ oven: "Oven ", step3: "ขั้นที่ 3 " }[field.station] ?? ""}${field.label}`;
    return path.endsWith(".tol") ? `ค่าเผื่อ ${name}` : name;
  }
  // ค่าดิบของหนึ่งช่องในใบ
  function stdValueAt(values, field) {
    const [station, part, key] = field.path.split(".");
    if (field.stage) return (values?.mix?.stages ?? []).find((row) => Number(row.stage) === field.stage)?.[key];
    if (field.cab) return values?.hcm?.cabinets?.[field.cab - 1]?.[key];
    return key === undefined ? values?.[station]?.[part] : values?.[station]?.[part]?.[key];
  }
  // ใบ → ค่าในฟอร์ม { ช่อง: ข้อความ } (ค่าเผื่อของช่องอยู่ที่ "<ช่อง>.tol" · มีขั้น HCM = "hcm.on")
  function standardForm(sheet) {
    const form = { itemCode: sheet?.itemCode ?? "", color: sheet?.color ?? "", customer: sheet?.customer ?? "", "hcm.on": sheet?.values?.hcm ? "1" : "" };
    for (const field of STD_FIELDS) {
      const value = stdValueAt(sheet?.values, field);
      form[field.path] = field.kind === "flag" ? (value ? "1" : "") : field.kind === "pair" ? (value?.min !== undefined ? `${value.min}-${value.max}` : String(value?.target ?? "")) : field.kind === "notes" ? (value ?? []).join("\n") : field.kind === "rpm" ? (value ?? []).join(" / ") : String(value ?? "");
      if (field.kind === "pair") form[`${field.path}.tol`] = String(value?.tol ?? "");
    }
    return form;
  }
  // ค่าในฟอร์ม → payload ของ saveStandard (ตรวจและแปลงเป็นตัวเลขที่ standardValues) · จุลภาคบนแป้นตัวเลขมือถือ = จุดทศนิยม ยกเว้นรอบเครื่องที่ใช้คั่นหลายค่า
  function standardPayload(form) {
    const values = {};
    const number = (path) => String(form[path] ?? "").trim().replace(/(\d),(?=\d)/g, "$1.");
    for (const field of STD_FIELDS) {
      if (field.station === "hcm" && !form["hcm.on"]) continue;
      const [station, part, key] = field.path.split(".");
      const value = field.kind === "flag" ? Boolean(form[field.path]) : field.kind === "pair" ? { target: number(field.path), tol: number(`${field.path}.tol`) } : field.kind === "number" ? number(field.path) : form[field.path] ?? "";
      const home = (values[station] ??= {});
      if (field.stage) { const row = ((home.stages ??= [{ stage: 1 }, { stage: 2 }]))[field.stage - 1]; row[key] = value; }
      else if (field.cab) ((home.cabinets ??= [{}, {}, {}, {}])[field.cab - 1])[key] = value;
      else if (key === undefined) home[part] = value;
      else (home[part] ??= [])[Number(key)] = value;
    }
    return { itemCode: form.itemCode ?? "", color: form.color ?? "", customer: form.customer ?? "", values };
  }
  // ค่าที่ต่างกันของสองใบ [{ label, from, to }] (ให้ผู้อนุมัติเห็นว่า Rev. ใหม่เปลี่ยนอะไร)
  function standardChanges(before, after) {
    const [a, b] = [standardForm(before), standardForm(after)];
    const show = (form, field) => {
      if (field.kind === "flag") return form[field.path] ? "ใช่" : "ไม่ใช่";
      const tol = field.kind === "pair" ? form[`${field.path}.tol`] : "";
      const text = field.kind === "notes" ? form[field.path].split("\n").join(" / ") : form[field.path];
      return text ? `${withUnit(text, tol ? "" : field.unit)}${tol ? `±${tol} ${field.unit}` : ""}` : "ไม่มี";
    };
    const route = a["hcm.on"] !== b["hcm.on"];
    return [...(route ? [{ label: stdFieldName("hcm.on"), from: a["hcm.on"] ? "มี" : "ไม่มี", to: b["hcm.on"] ? "มี" : "ไม่มี" }] : []),
      ...STD_FIELDS.filter((field) => !(route && field.station === "hcm")).map((field) => ({ label: stdFieldName(field.path), from: show(a, field), to: show(b, field) })).filter((row) => row.from !== row.to)];
  }

  // ช่องที่ยังขาดหรือขัดกัน อนุมัติไม่ได้จนกว่าจะแก้ (ตรงกับ private.rf_std_gaps) · ค่าเผื่อที่ยังไม่ตั้งไม่นับว่าขาด
  function standardGaps(row) {
    const v = row?.values ?? {};
    const item = stdCode(row?.itemCode);
    const gaps = [];
    const need = (ok, path, text) => { if (!ok) gaps.push({ path, text }); };
    need(item.valid && !item.color, "itemCode", "รหัสยางไม่ถูกรูปแบบ");
    if (item.valid && row?.unknownCode) gaps.push({ path: "itemCode", text: "ยังไม่มีรหัสนี้ใน BOM" });
    need(nameKey(row?.color), "color", "ไม่มีสี");
    need(v.extrusion?.plate, "extrusion.plate", "ไม่มีขนาดหน้าแปลน");
    need(v.extrusion?.rpm?.length, "extrusion.rpm", "ไม่มีรอบเครื่อง");
    const raw = STD_SHAPES[item.type]?.raw ?? [];
    for (const field of STD_RAW) if (raw.includes(field.id)) need(v.raw?.[field.id], `raw.${field.id}`, `ไม่มีขนาดยางดิบ ${field.label}`);
    if (!raw.length) need(STD_RAW.some((field) => v.raw?.[field.id]), "raw", "ไม่มีขนาดยางดิบ");
    need(v.oven?.temp, "oven.temp", "ไม่มีอุณหภูมิตู้อบ");
    need(v.oven?.min, "oven.min", "ไม่มีเวลาตู้อบ");
    if (v.hcm) {
      for (const n of HCM_CABINETS) {
        need(v.hcm.cabinets?.[n - 1]?.temp, `hcm.${n}.temp`, `ไม่มีอุณหภูมิ HCM ตู้ ${n}`);
        need(v.hcm.cabinets?.[n - 1]?.speed !== undefined, `hcm.${n}.speed`, `ไม่มีความเร็วสายพาน HCM ตู้ ${n}`);
      }
    }
    return [...gaps, ...(row?.issues ?? []).map((issue) => ({ path: issue.path ?? "", text: issue.text, issue: true }))];
  }
  // เรื่องที่ต้องแก้ ใช้กรองรายการ "ต้องแก้": รหัสยาง (ไม่ถูกรูปแบบหรือไม่มีใน BOM) · ค่าที่ขาด · ปัญหาที่จดไว้ตอนนำเข้าใบเดิม
  const STD_CAUSES = Object.freeze([
    Object.freeze({ id: "code", label: "รหัสยาง" }), Object.freeze({ id: "value", label: "ขาดค่า" }), Object.freeze({ id: "note", label: "ปัญหาจากใบเดิม" }),
  ]);
  const gapCause = (gap) => (gap.issue ? "note" : gap.path === "itemCode" ? "code" : "value");
  // ป้ายสถานะบนหน้าจอ: ต้องแก้ (ร่างที่ยังขาด) · รออนุมัติ (ร่างครบ) · ใช้งาน · เลิกใช้
  const STD_STATES = Object.freeze([
    Object.freeze({ id: "fix", label: "ต้องแก้" }), Object.freeze({ id: "ready", label: "รออนุมัติ" }),
    Object.freeze({ id: "approved", label: "ใช้งาน" }), Object.freeze({ id: "retired", label: "เลิกใช้" }),
  ]);
  const standardState = (row) => (row.status === "draft" ? (standardGaps(row).length ? "fix" : "ready") : row.status);
  // Rev. ทั้งหมดของรหัสยาง + สี + ลูกค้าเดียวกัน ใหม่สุดก่อน
  const standardKey = (row) => `${row.itemCode}|${nameKey(row.color)}|${nameKey(row.customer)}`;
  const standardRevs = (data, sheet) => (data?.standards ?? []).filter((row) => standardKey(row) === standardKey(sheet)).sort((a, b) => b.rev - a.rev);
  // ร่างอื่นของรหัส + สี + ลูกค้าเดียวกัน (มีได้จากการนำเข้าใบเดิมเท่านั้น): อนุมัติได้ใบเดียว ที่เหลือเป็นเลิกใช้ จึงเลือกพร้อมกันหลายใบไม่ได้
  const standardTwins = (data, sheet) => standardRevs(data, sheet).filter((row) => row.status === "draft" && row.id !== sheet.id);
  // คู่ค่าที่กักได้ทุกตัวของใบ [{ path, pair, tolKey }] · tolKey = ค่าเผื่อกลางที่ใช้เมื่อใบไม่ได้ให้ (อุณหภูมิตู้อบไม่มีค่ากลาง · ตรงกับ private.rf_std_pairs)
  const standardPairs = (values) => [
    ...STD_RAW.map((field) => ({ path: `raw.${field.id}`, pair: values?.raw?.[field.id], tolKey: "raw" })),
    { path: "oven.temp", pair: values?.oven?.temp, tolKey: null },
    { path: "oven.min", pair: values?.oven?.min, tolKey: "ovenMin" },
    ...HCM_CABINETS.map((n) => ({ path: `hcm.${n}.temp`, pair: values?.hcm?.cabinets?.[n - 1]?.temp, tolKey: cabinetTolKey(n) })),
  ].filter((row) => row.pair);
  // ค่าที่ยังไม่มีค่าเผื่อทั้งในใบและค่ากลาง จึงยังไม่กัก
  const standardOpenTols = (values, tols) => standardPairs(values).filter(({ pair, tolKey }) => !pairHolds(withTol(pair, tolKey ? tols[tolKey] : null))).map((row) => row.path);

  const STD_TEXT_MAX = 200;
  const STD_NOTES_MAX = 12;
  const STD_RPM_MAX = 4;
  const STD_VALUE_TEXT = "ค่าต้องเป็นตัวเลขมากกว่า 0";
  const STD_TOL_TEXT = "ค่าเผื่อต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป";
  // เวลาตากมากสุดของหนึ่งขั้น (เท่ากับที่สูตรยางรับได้)
  const STD_REST_MAX = 1000;
  const STD_REST_TEXT = "เวลาตากต้องเป็นตัวเลข 0–1,000 ชม.";
  // ค่าที่กรอกในฟอร์ม (สตริงหรือตัวเลข) → values ที่เก็บ (ตรงกับ private.rf_parse_standard) · คืน { values, errors: [{ path, text }] }
  // คู่ค่า: { target, tol } หรือช่วงในช่องเดียว "140-150" · รอบเครื่องหลายค่าคั่นด้วย / หรือ ,
  function standardValues(raw) {
    const errors = [];
    const bad = (path, text) => { errors.push({ path, text }); return undefined; };
    const blank = (value) => String(value ?? "").trim() === "";
    const text = (value, path) => {
      const out = String(value ?? "").trim().replace(/[ \t]+/g, " ");
      return out.length > STD_TEXT_MAX ? bad(path, `ยาวเกิน ${STD_TEXT_MAX} ตัวอักษร`) : out || undefined;
    };
    const number = (value, path, message = STD_VALUE_TEXT, min = 0) => {
      if (blank(value)) return undefined;
      const out = Number(value);
      return Number.isFinite(out) && (min === null ? out >= 0 : out > min) && out <= 1e6 ? out : bad(path, message);
    };
    const pair = (value, path) => {
      if (!value || typeof value !== "object") return undefined;
      const range = /^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/.exec(String(value.target ?? "").trim());
      const [min, max] = range ? [range[1], range[2]] : [value.min, value.max];
      if (!blank(min) || !blank(max)) {
        const low = number(min, path);
        const high = number(max, path);
        return low !== undefined && high !== undefined && low < high ? { min: low, max: high } : errors.some((row) => row.path === path) ? undefined : bad(path, "ช่วงต้องมีค่าต่ำสุดน้อยกว่าค่าสูงสุด");
      }
      const target = number(value.target, path);
      const tol = number(value.tol, `${path}.tol`, STD_TOL_TEXT, null);
      if (target === undefined) return tol === undefined || errors.some((row) => row.path === path) ? undefined : bad(path, "มีค่าเผื่อแต่ไม่มีค่ามาตรฐาน");
      return tol === undefined ? { target } : { target, tol };
    };
    const pack = (row) => {
      const out = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
      return Object.keys(out).length ? out : undefined;
    };
    const v = raw ?? {};
    const notes = (Array.isArray(v.mix?.notes) ? v.mix.notes : String(v.mix?.notes ?? "").split("\n")).map((note, index) => text(note, `mix.notes.${index}`)).filter(Boolean);
    if (notes.length > STD_NOTES_MAX) bad("mix.notes", `ใส่ได้ไม่เกิน ${STD_NOTES_MAX} ข้อ`);
    const stages = MIX_STAGES.map((stage) => {
      const row = (v.mix?.stages ?? []).find((item) => Number(item?.stage) === stage);
      const rest = number(row?.restHours, `mix.${stage}.restHours`, STD_REST_TEXT, null);
      const values = pack({
        ...Object.fromEntries([...mixKeys(stage), ...(stage === 2 ? ["mixerMax"] : [])].map((key) => [key, number(row?.[key], `mix.${stage}.${key}`)])),
        restHours: rest > STD_REST_MAX ? bad(`mix.${stage}.restHours`, STD_REST_TEXT) : rest,
      });
      if (values?.mixerMax !== undefined && values.mixerTemp > values.mixerMax) bad(`mix.${stage}.mixerTemp`, "ต้องไม่เกินค่าสูงสุดที่ใบกำหนด");
      return values ? { stage, ...values } : undefined;
    }).filter(Boolean);
    const water = [0, 1, 2].map((index) => text(v.extrusion?.water?.[index], `extrusion.water.${index}`) ?? "");
    const rpm = (Array.isArray(v.extrusion?.rpm) ? v.extrusion.rpm : String(v.extrusion?.rpm ?? "").split(/[/,]/)).filter((value) => !blank(value)).map((value) => number(value, "extrusion.rpm")).filter((value) => value !== undefined);
    if (rpm.length > STD_RPM_MAX) bad("extrusion.rpm", `ใส่ได้ไม่เกิน ${STD_RPM_MAX} ค่า`);
    const values = pack({
      mix: pack({ notes: notes.length ? notes : undefined, stages: stages.length ? stages : undefined, noColor: v.mix?.noColor === true ? true : undefined }),
      step3: pack(Object.fromEntries(["method", "temp", "min", "note"].map((key) => [key, text(v.step3?.[key], `step3.${key}`)]))),
      extrusion: pack({
        ...Object.fromEntries(["screen", "chiller", "plate", "shaft", "head"].map((key) => [key, text(v.extrusion?.[key], `extrusion.${key}`)])),
        water: water.some(Boolean) ? water : undefined, rpm: rpm.length ? rpm : undefined,
      }),
      raw: pack(Object.fromEntries(STD_RAW.map((field) => [field.id, pair(v.raw?.[field.id], `raw.${field.id}`)]))),
      oven: pack({ temp: pair(v.oven?.temp, "oven.temp"), min: pair(v.oven?.min, "oven.min"), tray: text(v.oven?.tray, "oven.tray") }),
      hcm: v.hcm ? {
        cabinets: HCM_CABINETS.map((n) => pack({ temp: pair(v.hcm.cabinets?.[n - 1]?.temp, `hcm.${n}.temp`), speed: number(v.hcm.cabinets?.[n - 1]?.speed, `hcm.${n}.speed`) }) ?? {}),
        ...pack({ strands: text(v.hcm.strands, "hcm.strands"), exitSize: text(v.hcm.exitSize, "hcm.exitSize") }),
      } : undefined,
    }) ?? {};
    return { values, errors };
  }
  // ค่าเผื่อของใบ (ช่อง → ค่า) และตัวใบที่ถอดค่าเผื่อออก: ตั้งค่าเผื่อกับแก้ค่าอื่นใช้คนละสิทธิ์
  const standardTolMap = (values) => Object.fromEntries(standardPairs(values).filter(({ pair }) => pair.tol !== undefined).map(({ path, pair }) => [path, pair.tol]));
  // ค่าเผื่อที่ต่างจากฉบับก่อน (ค่าที่เอาออกจากใบหรือให้เป็นช่วงไม่นับ · ตรงกับ private.rf_save_standard)
  function standardTolsChanged(before, after) {
    const old = standardTolMap(before);
    return standardPairs(after).some(({ path, pair }) => pair.target !== undefined && pair.tol !== old[path]);
  }
  // ค่าอื่นนอกจากค่าเผื่อเหมือนกันหรือไม่ (จัดลำดับช่องใหม่ก่อนเทียบ ฐานข้อมูลคืนลำดับช่องไม่เหมือนฟอร์ม)
  const standardSame = (a, b, keepTols = false) => {
    const text = (values) => { const clean = standardValues(values).values; return JSON.stringify(keepTols ? clean : withoutTols(clean)); };
    return text(a) === text(b);
  };
  const withoutTols = (value) => (Array.isArray(value) ? value.map(withoutTols) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "tol").map(([key, item]) => [key, withoutTols(item)])) : value);
  // ค่าผสมที่ใบไม่ได้ให้ ตอนผสมจึงใช้ของสูตรยาง (mixSpec) → ชื่อช่อง · ขั้น 2 ที่ใบไม่มีอุณหภูมิปล่อยยาง = ไม่ต้องกรอก จึงไม่อยู่ในนี้
  function standardMixGaps(values) {
    return STD_FIELDS.filter((field) => {
      if (!field.stage || field.key === "mixerMax") return false;
      const row = (values?.mix?.stages ?? []).find((item) => Number(item.stage) === field.stage);
      return row?.[field.key] === undefined && !(field.stage === 2 && ((field.key === "mixerTemp" && row?.mixerMax !== undefined) || (field.key === "dumpTemp" && row)));
    }).map((field) => field.label);
  }
  // สูตรของรหัสยาง: จากใบสั่งผลิตล่าสุดของรหัสนั้น หรือสูตรที่ BOM ผูกกับสูตรยาง (compounds) · ไม่รู้ = null (ไม่เทียบ)
  function standardRecipe(data, sheet, compounds = []) {
    const item = stdCode(sheet?.itemCode);
    const order = (data?.orders ?? []).filter((row) => stdCode(orderItemCode(row)).code === item.code && row.recipeId).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
    const recipeId = order?.recipeId ?? compounds.find((row) => row.code === item.compound)?.recipeId;
    return recipeId ? currentRecipe(data?.recipes ?? [], recipeId) ?? null : null;
  }

  const weighTolerance = (targetKg) => Math.max(WEIGH_TOL_MIN_KG, (targetKg * WEIGH_TOL_PCT) / 100);

  // สูตรผสมสองขั้น: แต่ละบรรทัดวัตถุดิบมี stage 1|2 (ไม่ระบุ = 1) · ค่าของแต่ละขั้น { stage, mixerTemp (°C), dumpTemp (°C), mixMin (นาที) }
  const MIX_STAGES = Object.freeze([1, 2]);
  // สูตรตามใบสูตรจริงของโรงงาน (สูตรแบบน้ำหนัก): หนึ่งชุดผสมมี 4 ส่วน = ขั้นเตรียมวัตถุดิบ (0) + ผสมขั้น 1 2 3 · แต่ละบรรทัดใส่เป็นน้ำหนักต่อชุดผสม { materialCode, stage 0..3, kg, unit "kg"|"g", phr = kg }
  // kg เป็นกิโลกรัมเสมอ (ไม่เกิน 4 ตำแหน่ง) unit คือหน่วยที่ผู้ใช้กรอก/แสดง · phr เขียนเท่า kg เพื่อให้ตัวคำนวณเดิมที่แบ่งตาม phr ÷ รวม phr × batchKg ได้ kg เดิมเป๊ะ · batchKg = ผลรวม kg (คำนวณ ไม่ได้กรอก)
  // ค่ามาตรฐานและค่าที่บันทึกตอนผสม (20270307010000): ขั้น 1 และ 2 (MIX_STAGES) บังคับ · ขั้น 3 มีค่ามาตรฐานได้ (ไม่บังคับ) · ขั้นเตรียมวัตถุดิบมีแค่เวลา (mixMin) · สูตรเดิมแบบ PHR (stage 1|2) ใช้ได้เหมือนเดิม
  const PARTS = Object.freeze([0, 1, 2, 3]);
  const partLabel = (stage) => (Number(stage) === 0 ? "ขั้นเตรียมวัตถุดิบ" : `ขั้น ${Number(stage)}`);
  const MIX_PARTS = PARTS;
  const mixKeys = (stage) => (Number(stage) === 0 ? ["mixMin"] : ["mixerTemp", "dumpTemp", "mixMin"]);
  // ส่วนที่ต้องบันทึกตอนผสมของสูตร: ขั้น 1 2 เสมอ · ส่วนอื่นเมื่อสูตร (revision ของใบเบิก) มีค่ามาตรฐานของส่วนนั้น
  const mixPartRequired = (recipe, stage) => MIX_STAGES.includes(stage) || Boolean(recipeStage(recipe, stage));
  const isWeightItem = (item) => typeof item?.kg === "number" && Number.isFinite(item.kg);
  const isWeightRecipe = (recipe) => Array.isArray(recipe?.items) && recipe.items.length > 0 && recipe.items.every(isWeightItem);
  const round4 = (value) => Math.round(Number(value) * 1e4) / 1e4;
  const weightBatchKg = (items) => round4((items ?? []).reduce((sum, item) => sum + (Number(item?.kg) || 0), 0));
  // จำนวนที่กรอกตามหน่วย → กิโลกรัม (g ÷ 1000) ปัดเศษทศนิยมของเครื่องที่ 9 ตำแหน่ง ไม่ตัดทิ้งเงียบ ๆ ที่ 4 ตำแหน่ง (action ตรวจเอง) · ว่าง = "" ให้ action แจ้งให้กรอก
  const amountToKg = (amount, unit) => (amount === undefined || amount === null || String(amount).trim() === "" ? "" : Math.round(Number(amount) * (unit === "g" ? 1e-3 : 1) * 1e9) / 1e9);
  function itemStage(item) {
    const raw = item?.stage;
    const n = raw === undefined || raw === null || raw === "" ? NaN : Number(raw);
    if (isWeightItem(item)) return PARTS.includes(n) ? n : 1;
    return n === 2 ? 2 : 1;
  }
  const recipeStage = (recipe, stage) => (recipe?.stages ?? []).find((row) => Number(row.stage) === stage) ?? null;
  // เวลาตากหลังแต่ละขั้น (stages[].restHours · 20270309010000): มีทุกขั้นหรือไม่มีเลย · สูตรเดิม (ค่าเดียว restHours) = ตากหลังขั้นสุดท้าย ระหว่างขั้น 0
  const recipeSteps = (recipe) => MIX_PARTS.filter((stage) => mixPartRequired(recipe, stage));
  const hasStageRest = (recipe) => (recipe?.stages ?? []).some((row) => !isBlank(row?.restHours));
  function stageRest(recipe, stage) {
    const total = Number(recipe?.restHours) || 0;
    if (hasStageRest(recipe)) { const row = recipeStage(recipe, stage); return isBlank(row?.restHours) ? total : Number(row.restHours) || 0; }
    return stage === recipeSteps(recipe).at(-1) ? total : 0;
  }
  // ---------- กติกาของหนึ่งชุดผสม (ตรงกับ private.rf_mix_spec) ----------
  // ใบมาตรฐานก่อน ค่าที่ใบไม่ให้และชุดที่ไม่มีใบใช้ของสูตรยาง (เจ้าของ 2026-12-25) → { stages: [{ stage, mixerTemp?, dumpTemp?, mixMin?, restHours }], color?, step3? }
  //   ค่าของขั้น = { target, tol? } หรือ { max } · ไม่มีคีย์ = ขั้นนั้นไม่ต้องกรอกค่านี้ (ขั้น 2 ของใบไม่มีอุณหภูมิปล่อยยาง) · อุณหภูมิปล่อยยางใช้ค่าเผื่อ dumpTol ของสูตร
  //   color = สีที่ต้องใส่ตอนขั้น 2 · step3 = ขั้นที่ 3 บันทึกตอนฉีด จึงไม่อยู่ในขั้นผสม
  function mixSpec(recipe, sheet = null) {
    const v = sheet?.values ?? {};
    const steps = recipeSteps(recipe).filter((stage) => !(stage === 3 && v.step3));
    const stages = steps.map((stage) => {
      const base = recipeStage(recipe, stage) ?? {};
      const row = (v.mix?.stages ?? []).find((item) => Number(item.stage) === stage);
      const pair = (key) => { const value = row?.[key] ?? (isBlank(base[key]) ? undefined : Number(base[key])); return value === undefined ? undefined : { target: value }; };
      const pairs = {
        mixerTemp: stage === 0 ? undefined : row?.mixerMax === undefined ? pair("mixerTemp") : { ...(row.mixerTemp === undefined ? {} : { target: row.mixerTemp }), max: row.mixerMax },
        dumpTemp: stage === 0 || (stage === 2 && row && row.dumpTemp === undefined) ? undefined : withTol(pair("dumpTemp"), Number(recipe?.dumpTol) || 0),
        mixMin: pair("mixMin"),
      };
      const rest = hasStageRest(recipe) ? stageRest(recipe, stage) : stage === steps.at(-1) ? Number(recipe?.restHours) || 0 : 0;
      return { stage, ...Object.fromEntries(Object.entries(pairs).filter(([, value]) => value)), restHours: row?.restHours ?? rest };
    });
    return { stages, ...(sheet?.color && !v.mix?.noColor ? { color: sheet.color } : {}), ...(v.step3 ? { step3: true } : {}) };
  }
  // ใบของชุดผสมใหม่ที่เก็บคู่กับล็อต { id, rev, spec } · ไม่มีใบ = null
  const mixRef = (recipe, sheet) => (sheet ? { id: sheet.id, rev: sheet.rev, spec: mixSpec(recipe, sheet) } : null);
  // กติกาของล็อตผสมที่มีอยู่: ชุดที่เริ่มแล้วใช้ใบที่เก็บไว้กับล็อต (ใบใหม่ไม่มีผล) · ชุดที่เริ่มโดยไม่มีใบใช้สูตรจนจบ
  const mixSpecOf = (recipe, lot) => lot?.params?.std?.spec ?? mixSpec(recipe);
  const mixRow = (spec, stage) => spec.stages.find((row) => row.stage === Number(stage)) ?? null;
  const mixSteps = (spec) => spec.stages.map((row) => row.stage);
  const mixAsks = (row) => mixKeys(row.stage).filter((key) => row[key]);
  const mixRest = (spec, stage) => Number(mixRow(spec, stage)?.restHours) || 0;
  // เหตุผลกักของล็อตผสม: อุณหภูมิเครื่องเกินที่ใบกำหนด (ต่ำกว่าไม่กัก) และอุณหภูมิปล่อยยางนอกค่าเผื่อ · ค่าอื่นและขั้นที่ไม่มีในกติกาไม่กัก
  const mixHoldReasons = (spec, stages) => stages.flatMap((row) => {
    const want = mixRow(spec, row.stage) ?? {};
    return [
      ...(pairOut(row.mixerTemp, want.mixerTemp) ? [`เครื่องผสมขั้น ${row.stage} ${row.mixerTemp}°C เกินที่กำหนด (${pairText(want.mixerTemp)})`] : []),
      ...(pairOut(row.dumpTemp, want.dumpTemp) ? [`Dump temp ขั้น ${row.stage} ${row.dumpTemp}°C นอกช่วง ${pairText(want.dumpTemp)}`] : []),
    ];
  });
  // สีที่ต้องใส่ตอนผสมขั้น 2 ของใบสั่งผลิต: รหัสสีเดียว = รู้แล้ว · หลายรหัส = เลือกตอนผสม · ไม่มีใบหรือใบบอกไม่ผสมสี = []
  const mixColors = (data, order) => {
    const { sheet, choices, needColor } = order ? standardFor(data, order) : {};
    return (needColor ? choices : sheet ? [sheet] : []).filter((row) => row.color && !row.values?.mix?.noColor).map((row) => row.color);
  };
  // ขั้นที่ 3 ต้องบันทึกตอนฉีดหรือไม่ (ตรงกับ private.rf_step3_due): ล็อตผสมบันทึกไปแล้ว = ไม่ถามซ้ำ · ใบ (ตอนนี้หรือตอนผสม) มีขั้นที่ 3 หรือใบเบิกจ่ายเคมีขั้น 3 = บันทึก
  function step3Due(data, mixLotId, sheet) {
    const lot = (data?.lots ?? []).find((row) => row.id === mixLotId);
    if ((lot?.params?.stages ?? []).some((row) => Number(row?.stage) === 3)) return false;
    if (sheet?.values?.step3 || lot?.params?.std?.spec?.step3) return true;
    const reqId = (lot?.sources ?? []).find((source) => source?.type === "requisition")?.id;
    return ((data?.requisitions ?? []).find((row) => row.id === reqId)?.lines ?? []).some((line) => Number(line?.stage) === 3);
  }
  // ขั้นถัดไปที่ต้องบันทึกของล็อตผสม (ยังไม่มีล็อต = ขั้นแรก) · ครบแล้ว = null
  const nextMixStage = (spec, lot) => { const done = (lot?.params?.stages ?? []).map((row) => Number(row?.stage)); return mixSteps(spec).find((stage) => !done.includes(stage)) ?? null; };
  // ค่ามาตรฐานการผสมของสูตร (ฐานข้อมูลบังคับทุกค่า การผสมเทียบอุณหภูมิปล่อยยางกับค่านี้): ฟอร์มสูตรแบบน้ำหนักกรอกแค่รหัสสูตรกับวัตถุดิบ
  // สูตรใหม่ได้ค่าเริ่มต้นด้านล่าง · ฉบับแก้ไขใหม่รับค่าต่อจากฉบับที่แก้ · แก้ค่าได้ที่ปุ่ม "ค่ามาตรฐานการผสม" ของร่างสูตร
  const RECIPE_DEFAULTS = Object.freeze({
    productCode: "", uom: "m", yieldPerKg: 6, restHours: 4, dumpTol: 5,
    stages: Object.freeze([{ stage: 1, mixerTemp: 80, dumpTemp: 110, mixMin: 3 }, { stage: 2, mixerTemp: 90, dumpTemp: 130, mixMin: 2 }]),
  });
  function recipeStandards(recipe) {
    // ขั้นเตรียมวัตถุดิบ (เวลาอย่างเดียว) และขั้น 3 ที่สูตรมี ถูกเก็บต่อไปด้วย · สูตรที่ไม่มี = ไม่เติมค่าให้
    const stages = MIX_PARTS.flatMap((stage) => {
      const row = recipeStage(recipe, stage) ?? RECIPE_DEFAULTS.stages.find((fallback) => fallback.stage === stage);
      // เวลาตากหลังขั้น: สูตรเดิมที่มีค่าเดียวอ่านเป็นหลังขั้นสุดท้าย (stageRest)
      return row ? [{ ...Object.fromEntries([["stage", stage], ...mixKeys(stage).map((key) => [key, row[key]])]), restHours: stageRest(recipe ?? RECIPE_DEFAULTS, stage) }] : [];
    });
    return {
      productCode: recipe?.productCode ?? RECIPE_DEFAULTS.productCode,
      uom: recipe?.uom ?? RECIPE_DEFAULTS.uom,
      yieldPerKg: recipe?.yieldPerKg ?? RECIPE_DEFAULTS.yieldPerKg,
      restHours: recipe?.restHours ?? RECIPE_DEFAULTS.restHours,
      dumpTol: recipe?.dumpTol ?? RECIPE_DEFAULTS.dumpTol,
      stages,
      ...(recipe?.extrusionSpec ? { extrusionSpec: recipe.extrusionSpec } : {}),
    };
  }

  // สูตรเดิมแบบ PHR → บรรทัดแบบน้ำหนัก (ค่าตั้งต้นเมื่อออกฉบับแก้ไขใหม่ของสูตร PHR เป็นแบบน้ำหนัก ผู้ใช้แก้ต่อแทนพิมพ์ใหม่)
  // kg = phr ÷ รวม phr × น้ำหนักต่อชุดผสม (กฎเดียวกับ recipeLines) ปัด 4 ตำแหน่ง · ขั้นเดิม (1 | 2) · หน่วย kg · ลำดับเดิม · แปลงกลับเป็น PHR ไม่มี
  function phrAsWeight(items, batchKg) {
    const rows = (Array.isArray(items) ? items : []).filter((item) => item && typeof item === "object");
    const phrOf = (item) => (Number(item.phr) > 0 ? Number(item.phr) : 0);
    const total = rows.reduce((sum, item) => sum + phrOf(item), 0);
    const batch = Number(batchKg) > 0 ? Number(batchKg) : 0;
    return rows.map((item) => ({ materialCode: String(item.materialCode ?? ""), stage: Number(item.stage) === 2 ? 2 : 1, kg: total > 0 ? round4((phrOf(item) / total) * batch) : 0, unit: "kg" }));
  }

  // น้ำหนักวัตถุดิบต่อ batch จาก PHR (ส่วนต่อยาง 100 ส่วน) · เรียงตามขั้น (ขั้น 1 ก่อน ขั้น 2) ลำดับเดิมในขั้นเดียวกัน
  // สูตรแบบน้ำหนัก: kgPerBatch = kg ของบรรทัดตรง ๆ · เรียงตามส่วน (ขั้นเตรียม → ขั้น 1 → 2 → 3) ลำดับเดิมในส่วนเดียวกัน
  function recipeLines(recipe) {
    const weight = isWeightRecipe(recipe);
    const total = recipe.items.reduce((sum, item) => sum + Number(item.phr), 0);
    return recipe.items
      .map((item) => ({ ...item, stage: itemStage(item), kgPerBatch: weight ? Number(item.kg) : total ? (Number(item.phr) / total) * recipe.batchKg : 0 }))
      .sort((a, b) => a.stage - b.stage);
  }

  // น้ำหนักของบรรทัดในหน่วยที่กรอก ("13 kg" · "500 g" · ศูนย์ = "ไม่ใส่") · รับบรรทัดของสูตร (kg) หรือผลของ recipeLines (kgPerBatch)
  const plainNum = (value, digits) => Number(value).toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: digits });
  function lineWeightText(line) {
    const kg = Number(line?.kg ?? line?.kgPerBatch);
    if (!(kg > 0)) return "ไม่ใส่";
    return line?.unit === "g" ? `${plainNum(kg * 1000, 1)} g` : `${plainNum(kg, 4)} kg`;
  }
  // ผลรวมต่อส่วนของสูตรแบบน้ำหนัก (เฉพาะส่วนที่มีบรรทัด): { stage, kg, unit, lines } · unit = "g" เมื่อทุกบรรทัดที่ใส่ของส่วนนั้นกรอกเป็น g (แสดงผลรวมเป็น g ต่อท้าย)
  function partTotals(recipe) {
    const lines = recipeLines(recipe);
    return PARTS.filter((stage) => lines.some((line) => line.stage === stage)).map((stage) => {
      const rows = lines.filter((line) => line.stage === stage);
      const used = rows.filter((line) => line.kgPerBatch > 0);
      return { stage, kg: round4(rows.reduce((sum, line) => sum + line.kgPerBatch, 0)), unit: used.length && used.every((line) => line.unit === "g") ? "g" : "kg", lines: rows };
    });
  }
  const partTotalText = (total) => (total.unit === "g" ? `${plainNum(total.kg, 4)} kg (${plainNum(total.kg * 1000, 1)} g)` : `${plainNum(total.kg, 4)} kg`);

  // สูตร/สินค้าที่แสดงบนจอ: สูตรไม่มีชื่อ ใช้รหัสสูตร (+ รหัสสินค้าถ้ามี) · ใบสั่งผลิตและกล่อง FG เก็บ recipeId + productCode ของสูตร
  const recipeLabel = (recipe) => (recipe ? (recipe.productCode ? `${recipe.id} · ${recipe.productCode}` : String(recipe.id)) : "-");
  // หน่วยของ WO/ล็อต/กล่องที่แสดงให้ผู้ใช้: หน่วยของ RubberFlow เอง (m pcs kg) คงเดิม · รหัสหน่วยของ BOM (rod roll set ...) ใช้ป้ายไทยเดียวกับ BOM (เส้น ม้วน ชุด ...) · ไม่รู้จัก = แสดงรหัสเดิม
  const RF_NATIVE_UOMS = new Set(["m", "pcs", "kg"]);
  const unitText = (code) => {
    const text = String(code ?? "");
    if (!text || RF_NATIVE_UOMS.has(text)) return text;
    try { const label = root.MNP_BOM_RULES?.uomLabel?.(text); return label && label !== "หน่วยอื่น" ? label : text; } catch { return text; }
  };
  const orderLabel = (row) => (row ? (row.productCode ? `${row.recipeId} · ${row.productCode}` : String(row.recipeId ?? "-")) : "-");

  const totalPhr = (recipe) => recipe.items.reduce((sum, item) => sum + Number(item.phr), 0);

  // สูตรหนึ่งรหัสมีได้หลาย revision (ฐานข้อมูลเก็บทุก revision): revision ที่อนุมัติแล้วมีได้ไม่เกินหนึ่ง ร่างมีได้ไม่เกินหนึ่ง ที่เหลือถูกแทนที่แล้ว
  // currentRecipe = revision ที่ใช้งาน (อนุมัติแล้ว ไม่มีก็ร่างล่าสุด ไม่มีก็ revision ล่าสุดที่ถูกแทนที่) · recipeOf ระบุ revision ได้ (ใบสั่งผลิตผูก revision ที่เปิดไว้)
  const sortRevisions = (rows) => [...rows].sort((a, b) => Number(b.revision) - Number(a.revision));
  const revisionsOf = (recipes, id) => sortRevisions((recipes ?? []).filter((recipe) => recipe.id === id));
  const pickCurrent = (rows) => rows.find((recipe) => recipe.status === "approved") ?? rows.find((recipe) => recipe.status === "draft") ?? rows[0] ?? null;
  const currentRecipe = (recipes, id) => pickCurrent(revisionsOf(recipes, id));
  const recipeOf = (recipes, id, revision) => {
    const rows = revisionsOf(recipes, id);
    const exact = revision === undefined || revision === null ? null : rows.find((recipe) => Number(recipe.revision) === Number(revision));
    return exact ?? pickCurrent(rows);
  };
  // หนึ่งรหัสสูตรหนึ่งแถว (revision ที่ใช้งาน) เรียงตามรหัส · approvedRecipes = เฉพาะรหัสที่มี revision อนุมัติแล้ว (ใช้เปิดใบสั่งผลิต / ผูกกับ BOM)
  const currentRecipes = (recipes) => {
    const ids = [...new Set((recipes ?? []).map((recipe) => recipe.id))];
    return ids.map((id) => currentRecipe(recipes, id)).filter(Boolean);
  };
  const approvedRecipes = (recipes) => currentRecipes(recipes).filter((recipe) => recipe.status === "approved");

  // คลังเคมี (20261220010000): ล็อตเดียวมียอดสองคลัง qtyKg = คลังวัตถุดิบกลาง (ST) · rbKg = คลังเคมีของ RB · ไม่ระบุคลัง = ST (ความหมายเดิม)
  // สถานะกักกันมีผลทั้งล็อตทั้งสองคลัง · ล็อตก่อนแยกคลังไม่มี rbKg = 0
  const STORES = Object.freeze(["ST", "RB"]);
  const lotKg = (lot, store = "ST") => Number(store === "RB" ? lot?.rbKg : lot?.qtyKg) || 0;
  function lotState(lot, now, store = "ST") {
    if (lot.status === "hold") return "hold";
    if (lotKg(lot, store) <= 0.0001) return "empty";
    if (lot.expiry <= now) return "expired";
    return "available";
  }

  // จัดสรรล็อตแบบหมดอายุก่อนจ่ายก่อน (FEFO) จากล็อตที่ใช้ได้ของคลังที่ระบุ หักที่จองไว้แล้ว (reserved[lotNo] = kg)
  // store "ST" = จ่ายตามใบขอเบิกของ RB (issueChemicals) และใบเบิกเดิม · "RB" = ใบเบิกผสมของ RB (createRequisition) · ตรงกับ FEFO ของฐานข้อมูล (หมดอายุ → รับเข้า → เลขล็อต)
  function allocateFefo(materialLots, materialCode, kgNeeded, now, reserved = {}, store = "ST") {
    const candidates = materialLots
      .filter((lot) => lot.materialCode === materialCode && lotState(lot, now, store) === "available")
      .map((lot) => ({ lot, free: lotKg(lot, store) - (reserved[lot.lotNo] || 0) }))
      .filter((candidate) => candidate.free > 0.0001)
      .sort((a, b) => a.lot.expiry - b.lot.expiry || a.lot.receivedAt - b.lot.receivedAt);
    const picks = [];
    let remaining = kgNeeded;
    for (const candidate of candidates) {
      if (remaining <= 0.0001) break;
      const take = Math.min(candidate.free, remaining);
      picks.push({ lotNo: candidate.lot.lotNo, kg: take });
      remaining -= take;
    }
    return { picks, shortage: Math.max(0, remaining) };
  }

  // ---------- ความต้องการเคมีของ WO เทียบสต็อก (ใบสั่งซื้อ) ----------
  // ใช้ร่วมกันทุกจุดที่เสนอสั่งซื้อ (หลังปล่อยผลิต PI · ปุ่ม "ตรวจวัตถุดิบ" ของ PI) · ไม่มี DOM/Supabase
  const OPEN_ORDER = Object.freeze(["planned", "released", "in_progress", "on_hold"]);
  const round3 = (value) => Math.round(Number(value) * 1000) / 1000;
  // ยอดที่ต้องซื้อปัดขึ้น ไม่ให้สั่งน้อยกว่าที่ใบเบิกจะจ่ายจริง (ใบเบิกปัดยอดต่อวัตถุดิบที่ 4 ตำแหน่ง)
  // up4: ปัดขึ้นที่ 4 ตำแหน่ง (ยอมเศษทศนิยมของเครื่อง) · up3: ปัดที่ 4 ตำแหน่งก่อน แล้วปัดขึ้นที่ 3 ตำแหน่ง (ยอดแสดง ต้องใช้ / ขาด / จำนวนสั่ง) กฎเดียวกับ partUp3 ใน bom-rules.js
  // up4 ปัดขึ้นทุกใบเบิก (ฐานข้อมูลปัดใกล้สุด) จึงอาจขาดเกินจริงได้ใบละไม่เกิน 0.0001 kg ต่อวัตถุดิบ ตั้งใจ: โหมดสาธิตจ่ายยอดไม่ปัด และสั่งเกินเล็กน้อยดีกว่าขาด
  const up4 = (value) => Math.ceil(Number(value) * 1e4 - 1e-6) / 1e4 || 0;
  const up3 = (value) => Math.ceil(Math.round(Number(value) * 1e4) / 10 - 1e-9) / 1e3 || 0;

  // กิโลกรัมคอมปาวด์ที่ WO ยังต้องใช้ = เป้าหมาย (targetKg ถ้ามี ไม่เช่นนั้น targetQty ÷ ผลผลิตต่อ kg ของสูตร) − ที่ใบเบิกของ WO นี้ครอบคลุมแล้ว (batch × น้ำหนักต่อ batch)
  function orderRemainingKg(order, recipe, requisitions) {
    let total = Number(order.targetKg);
    if (!(total > 0)) total = Number(order.targetQty) / Number(recipe.yieldPerKg);
    if (!Number.isFinite(total) || total <= 0) return 0;
    // ใบเบิกที่หัวหน้า RB ยกเลิก (เคมีคืนเข้าล็อตเดิมแล้ว) ไม่นับเป็นยอดที่ WO เบิกไป (ตรงกับ rf_save_requisitions หลัง batch 1)
    // ใบเบิกเกินใบสั่งผลิต (row.extra) ไม่นับเช่นกัน: ไม่ลดยอดที่ WO ยังต้องเบิกตามปกติ (เคมีที่ออกจากคลังจริงยังนับในสต็อก ต้นทุน และรายงานการใช้)
    const covered = (requisitions ?? []).filter((row) => row.orderId === order.id && !isCancelled(row) && !row.extra).reduce((sum, row) => {
      const kg = Number.isFinite(Number(row.batches)) && Number(row.batches) > 0 ? Number(row.batches) * Number(recipe.batchKg) : Number(row.totalKg);
      return sum + (Number.isFinite(kg) ? kg : 0);
    }, 0);
    return Math.max(0, total - covered);
  }

  // จำนวน batch ที่ใบเบิกใบหนึ่งเบิกได้สูงสุด (ตรงกับ check ของตาราง rf_requisitions)
  const MAX_REQ_BATCHES = 10;
  // ใบเบิกเกินใบสั่งผลิต (หัวหน้า RB พร้อมเหตุผล): row.extra = { reason }
  const EXTRA_LABEL = "เกินใบสั่งผลิต";
  const EXTRA_ACTION_TEXT = "เบิกเกินใบสั่งผลิต";
  const EXTRA_REASON_TEXT = "ต้องระบุเหตุผลที่เบิกเกินใบสั่งผลิต 3-300 ตัวอักษร";
  // batch ที่ WO ยังไม่ได้เบิก = ปัดขึ้น((กิโลที่ WO ต้องใช้ − กิโลที่ใบเบิกทุกใบของ WO นี้เบิกไปแล้ว (batch × น้ำหนักต่อ batch)) ÷ น้ำหนักต่อ batch) · 0 = เบิกครบแล้ว
  // กฎเดียวกับเซิร์ฟเวอร์ (rf_save_requisitions) และโหมดสาธิต · ใบเบิกไม่มีสถานะยกเลิก จึงนับทุกใบ
  function remainingBatches(order, recipe, requisitions) {
    const batchKg = Number(recipe?.batchKg);
    if (!order || !(batchKg > 0)) return 0;
    const left = orderRemainingKg(order, recipe, requisitions);
    return left > 0 ? Math.max(0, Math.ceil(left / batchKg - 1e-9)) : 0;
  }
  // batch ของใบเบิกใบถัดไป = ที่ยังไม่ได้เบิก แต่ไม่เกิน MAX_REQ_BATCHES ต่อใบ (เหลือมากกว่านั้นเบิกต่อได้อีกใบ)
  const nextRequisitionBatches = (order, recipe, requisitions) => Math.min(MAX_REQ_BATCHES, remainingBatches(order, recipe, requisitions));

  // กิโลคอมปาวด์ที่ WO ยังต้องเบิก ตามที่ใบเบิกจะจ่ายจริง = batch ที่ยังไม่ได้เบิกทั้งหมด (ปัดขึ้น ไม่จำกัด 10 ต่อใบ) × น้ำหนักต่อ batch · สูตรไม่มีน้ำหนักต่อ batch ใช้กิโลตรง ๆ
  const remainingNeedKg = (order, recipe, requisitions) => (Number(recipe?.batchKg) > 0 ? remainingBatches(order, recipe, requisitions) * Number(recipe.batchKg) : orderRemainingKg(order, recipe, requisitions));

  // ค่าตั้งต้นของจำนวนสั่ง: ขาด = ส่วนที่ขาด + สต็อกขั้นต่ำ · ไม่ขาด = 0 (ผู้วางแผนใส่เองได้)
  const suggestOrderKg = (shortageKg, safetyKg) => (Number(shortageKg) > 0 ? round3(Number(shortageKg) + Math.max(0, Number(safetyKg) || 0)) : 0);

  // data = { orders, recipes, requisitions, materialLots, purchaseOrders, materials } · woIds = WO ที่ถามถึง (เช่น ที่เปิดให้ PI นี้)
  // แต่ละวัตถุดิบคืนตัวแยก: onHandKg คงเหลือในคลัง (ล็อต available ไม่หมดอายุ) · reservedKg จองแล้ว = ใบเบิกเก่าที่ค้างจ่ายจองไว้ (requisitionKg) + ความต้องการของ WO อื่นที่ยังเปิดอยู่และยังไม่ได้เบิก (otherNeedKg)
  // · onOrderKg สั่งค้างรับ (บรรทัดของใบสั่งซื้อสถานะ ordered ที่ยังไม่รับ) · availableKg พร้อมใช้ = onHandKg − reservedKg + onOrderKg (เก็บในบรรทัดใบสั่งซื้อ ไม่แสดงเป็นคอลัมน์)
  // พร้อมใช้ติดลบได้ (WO อื่น/ใบเบิกใช้สต็อกไปแล้วเกินที่มี) เก็บตามจริง · ขาด = max(0, ต้องใช้ − พร้อมใช้) · WO ที่ไม่มีสูตรไม่นับ (คืนใน skipped) · WO ที่ปิด/ยกเลิกแล้วไม่ใช่ความต้องการ
  // ใบเบิกใหม่จ่ายทันทีและหักสต็อกแล้ว จึงไม่จองอะไร · options.remote = false (โหมดสาธิต): ใบเก่าหักสต็อกตอนจ่ายครบ จึงจองทุกรายการของใบที่ยังจ่ายไม่ครบ
  // ความต้องการของ WO ที่ยังไม่ได้เบิก (ทั้งที่ถามและ WO อื่น) = batch ที่เหลือ × น้ำหนักต่อ batch (remainingNeedKg) เท่ากับที่ใบเบิกจะจ่ายจริง
  // options.needKg = { [รหัส WO]: kg } ใช้ kg นี้เป็นความต้องการของ WO ที่ถาม แทนส่วนที่ยังไม่ได้เบิก (ใบเบิกที่กำลังสร้างเบิกอยู่แล้ว)
  function chemicalNeeds(data, woIds, now = Date.now(), options = {}) {
    const { orders = [], recipes = [], requisitions = [], materialLots = [], purchaseOrders = [], materials = [] } = data ?? {};
    const remote = options.remote !== false;
    const asked = [...new Set((woIds ?? []).map(String))];
    const askedSet = new Set(asked);
    const need = new Map();
    const other = new Map();
    const add = (map, code, kg) => map.set(code, (map.get(code) || 0) + kg);
    const skipped = [];
    const counted = [];
    const share = (order, recipe, map, ownKg) => {
      const kg = Number.isFinite(ownKg) ? ownKg : remainingNeedKg(order, recipe, requisitions);
      const total = totalPhr(recipe);
      if (!(kg > 0) || !(total > 0)) return;
      // แบ่งเป็นใบเบิกละไม่เกิน MAX_REQ_BATCHES batch เหมือนที่ RB จะเบิกจริง แล้วปัดขึ้นที่ 4 ตำแหน่งต่อใบ (ฐานข้อมูลปัดใกล้สุดต่อใบ) ผลรวมจึงไม่น้อยกว่าที่จะจ่าย
      // ใบเบิกเต็ม (10 batch) ซ้ำกันทุกใบ จึงคิดครั้งเดียวแล้วคูณจำนวนใบ ไม่วนทีละใบ (WO ใหญ่มากไม่ทำให้หน้าค้าง)
      const batchKg = Number(recipe.batchKg);
      const parts = []; // [กิโลคอมปาวด์ต่อใบเบิก, จำนวนใบ]
      if (batchKg > 0 && !Number.isFinite(ownKg)) {
        const batches = Math.round(kg / batchKg);
        const full = Math.floor(batches / MAX_REQ_BATCHES);
        const rest = batches % MAX_REQ_BATCHES;
        if (full) parts.push([MAX_REQ_BATCHES * batchKg, full]);
        if (rest) parts.push([rest * batchKg, 1]);
      }
      if (!parts.length) parts.push([kg, 1]);
      for (const item of recipe.items) for (const [part, count] of parts) add(map, item.materialCode, up4((part * Number(item.phr)) / total) * count);
    };
    for (const id of asked) {
      const order = orders.find((row) => row.id === id);
      if (!order) { skipped.push({ woId: id, reason: "ไม่พบ WO" }); continue; }
      if (!OPEN_ORDER.includes(order.status)) continue;
      const recipe = recipeOf(recipes, order.recipeId, order.recipeRevision);
      if (!recipe || !Array.isArray(recipe.items) || !recipe.items.length) { skipped.push({ woId: id, reason: "ไม่พบสูตร" }); continue; }
      counted.push(id);
      share(order, recipe, need, options.needKg?.[id]);
    }
    for (const order of orders) {
      if (askedSet.has(order.id) || !OPEN_ORDER.includes(order.status)) continue;
      const recipe = recipeOf(recipes, order.recipeId, order.recipeRevision);
      if (recipe && Array.isArray(recipe.items) && recipe.items.length) share(order, recipe, other);
    }
    // คงเหลือสำหรับคิดสั่งซื้อ = คลัง ST + คลัง RB ของล็อตที่ใช้ได้ (ไม่กักกัน ไม่หมดอายุ · 20261220010000 ข้อเสนอที่ระบุใน PR)
    const onHand = new Map();
    for (const lot of materialLots) if (lot.status !== "hold" && lot.expiry > now) add(onHand, lot.materialCode, lotKg(lot, "ST") + lotKg(lot, "RB"));
    const reserved = new Map();
    for (const requisition of requisitions) {
      if (requisition.status !== "weighing") continue;
      for (const line of requisition.lines ?? []) if (!remote || line.actualKg === null || line.actualKg === undefined) add(reserved, line.materialCode, Number(line.targetKg) || 0);
    }
    // สั่งแล้วรอรับ = ยอดที่ยังค้างรับของบรรทัด (poLineOpen: รับไม่ครบยังค้างส่วนที่เหลือ จนกว่าจะรับครบหรือ ST ปิดยอดที่เหลือ · 20261128020000)
    const onOrder = new Map();
    for (const po of purchaseOrders) {
      if (po.status !== "ordered") continue;
      for (const line of po.lines ?? []) { const open = poLineOpen(line); if (open > 0) add(onOrder, line.materialCode, open); }
    }
    const rows = [...need.keys()].filter((code) => up3(need.get(code)) > 0).sort().map((code) => {
      const material = materials.find((row) => row.code === code);
      const exactNeed = need.get(code);
      const needKg = up3(exactNeed);
      const heldKg = (reserved.get(code) || 0) + (other.get(code) || 0);
      const free = (onHand.get(code) || 0) - heldKg + (onOrder.get(code) || 0);
      // ขาดคิดจากยอดจริงแล้วปัดขึ้น (ไม่ใช่ต้องใช้ที่ปัดไว้แสดง) จำนวนสั่งตั้งต้นจึงพอสำหรับใบเบิก
      const shortageKg = up3(Math.max(0, exactNeed - free));
      const safetyKg = Math.max(0, Number(material?.safetyKg) || 0);
      return {
        materialCode: code, name: material?.name ?? "", needKg, onHandKg: round3(onHand.get(code) || 0), reservedKg: round3(heldKg), requisitionKg: round3(reserved.get(code) || 0), otherNeedKg: round3(other.get(code) || 0),
        onOrderKg: round3(onOrder.get(code) || 0), availableKg: round3(free), shortageKg, safetyKg, orderKg: suggestOrderKg(shortageKg, safetyKg),
      };
    });
    return { rows, skipped, counted, anyShort: rows.some((row) => row.shortageKg > 0) };
  }

  // สถิติ I-MR: เส้นควบคุมและ Cp/Cpk ใช้ σ ภายในกลุ่ม (MR̄ / d2, d2 = 1.128) Ppk ใช้ SD รวม
  function stats(values, lsl, usl) {
    const n = values.length;
    if (n < 2) return null;
    const mean = values.reduce((sum, value) => sum + value, 0) / n;
    const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1));
    const mrBar = values.slice(1).reduce((sum, value, index) => sum + Math.abs(value - values[index]), 0) / (n - 1);
    const sdWithin = mrBar / 1.128;
    const out = { n, mean, sd, sdWithin, min: Math.min(...values), max: Math.max(...values), ucl: mean + 3 * sdWithin, lcl: mean - 3 * sdWithin };
    const index = (sigma) => {
      if (!(sigma > 0)) return {};
      if (lsl !== undefined && usl !== undefined) return { p: (usl - lsl) / (6 * sigma), pk: Math.min(usl - mean, mean - lsl) / (3 * sigma) };
      if (lsl !== undefined) return { pk: (mean - lsl) / (3 * sigma) };
      if (usl !== undefined) return { pk: (usl - mean) / (3 * sigma) };
      return {};
    };
    const within = index(sdWithin);
    out.cp = within.p;
    out.cpk = within.pk;
    out.ppk = index(sd).pk;
    return out;
  }

  function cpkVerdict(cpk) {
    if (cpk === undefined || cpk === null) return { tone: "muted", text: "ข้อมูลไม่พอ" };
    if (cpk >= 1.67) return { tone: "good", text: "ดีมาก (≥ 1.67)" };
    if (cpk >= 1.33) return { tone: "good", text: "ผ่านเกณฑ์ (≥ 1.33)" };
    if (cpk >= 1.0) return { tone: "warn", text: "ควรเฝ้าระวัง (1.00–1.33)" };
    return { tone: "bad", text: "ไม่ผ่าน (< 1.00)" };
  }

  // ---------- การจัดรูปแบบ (lib/format.js ของต้นแบบ) ----------
  const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

  // วันที่แบบเดียวกับ formatDate ของระบบหลัก: วัน เดือนย่อ ปี พ.ศ. 4 หลัก (เช่น 4 พ.ย. 2569)
  function fmtDate(ms) {
    if (!ms) return "-";
    const d = new Date(ms);
    return `${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`;
  }

  function fmtDateTime(ms) {
    if (!ms) return "-";
    const d = new Date(ms);
    return `${fmtDate(ms)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function fmtNum(n, digits = 0) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "-";
    return Number(n).toLocaleString("th-TH", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function fmtDuration(ms) {
    if (ms <= 0) return "ครบแล้ว";
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    return h ? `${h} ชม. ${m} นาที` : `${m} นาที`;
  }

  function ymd(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  }

  function toInputDate(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function fromInputDate(text) {
    const [y, m, d] = String(text ?? "").split("-").map(Number);
    if (!y || !m || !d) return NaN;
    return new Date(y, m - 1, d).getTime();
  }

  // แกนกราฟแบบตัวเลขกลม ๆ (ใช้กับกราฟ SVG ของหน้าภาพรวมและ SPC)
  function niceScale(min, max, tickCount = 4) {
    let low = Number.isFinite(min) ? min : 0;
    let high = Number.isFinite(max) ? max : low + 1;
    if (high < low) [low, high] = [high, low];
    if (high === low) {
      const pad = Math.abs(low) * 0.05 || 1;
      low -= pad;
      high += pad;
    }
    const rough = (high - low) / Math.max(1, tickCount);
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const residual = rough / magnitude;
    const step = (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10) * magnitude;
    const start = Math.floor(low / step + 1e-9);
    const end = Math.ceil(high / step - 1e-9);
    const clean = (value) => Number(value.toPrecision(12));
    const ticks = [];
    for (let index = start; index <= end; index += 1) ticks.push(clean(index * step));
    return { min: ticks[0], max: ticks[ticks.length - 1], step: clean(step), ticks };
  }

  // ---------- บรรทัดใบสั่งซื้อ (ตรงกับ private.rf_po_line_received / rf_po_line_done ของ 20261128020000 และ mock ของ harness) ----------
  // receivedKg = ยอดรับสะสม · receipts = [{ kg, lotNo, expiry, at, by }] ทีละครั้ง (เซิร์ฟเวอร์สร้าง) · closedRemainder = { kg, reason, at, by } เมื่อ ST ปิดยอดที่เหลือ
  // บรรทัดรุ่นเก่า (รับครั้งเดียวก่อน 20261128020000: มี receivedKg แต่ไม่มี receipts) ถือว่าปิดแล้ว ตัวเลขเดิมไม่กลับมาค้างรับ
  const hasValue = (value) => value !== null && value !== undefined;
  // ปัด 9 ตำแหน่ง (ตัดเศษทศนิยมของเลขทศนิยมฐานสอง) เทียบกับ numeric ของฐานข้อมูลได้ตรง
  const round9 = (value) => Math.round(Number(value) * 1e9) / 1e9;
  const poLineReceived = (line) => (Array.isArray(line?.receipts) && line.receipts.length
    ? round9(line.receipts.reduce((sum, receipt) => sum + (Number(receipt?.kg) || 0), 0))
    : Number(line?.receivedKg) || 0);
  // รายการรับของบรรทัด (บรรทัดรุ่นเก่า = หนึ่งรายการจากช่องของบรรทัด) ใช้แสดงประวัติ
  const poLineReceipts = (line) => (Array.isArray(line?.receipts) ? line.receipts
    : hasValue(line?.receivedKg) ? [{ kg: Number(line.receivedKg) || 0, lotNo: line.lotNo ?? null, expiry: line.expiry ?? null, at: line.receivedAt ?? null, by: line.receivedBy ?? null }] : []);
  const poLineClosed = (line) => Boolean(line?.closedRemainder && typeof line.closedRemainder === "object") || (hasValue(line?.receivedKg) && !Array.isArray(line?.receipts));
  // ค้างรับ (สั่งแล้วรอรับ) ของบรรทัด · รับเกินยอดสั่ง = 0
  const poLineOpen = (line) => (poLineClosed(line) ? 0 : Math.max(0, round9((Number(line?.qtyKg) || 0) - poLineReceived(line))));
  // ครบ (ไม่ค้างรับ): ปิดแล้ว หรือรับสะสมถึงยอดสั่ง · ใบเป็น received เมื่อทุกบรรทัดครบ
  const poLineDone = (line) => poLineClosed(line) || poLineReceived(line) >= (Number(line?.qtyKg) || 0); // เทียบตรงแบบเดียวกับ private.rf_po_line_done และ mock
  // ใบมีการรับหรือปิดยอดแล้วอย่างน้อยหนึ่งบรรทัด (ยกเลิกใบไม่ได้แล้ว)
  const poTouched = (po) => (po?.lines ?? []).some((line) => poLineReceived(line) > 0 || Boolean(line?.closedRemainder));

  // ใบเบิกที่หักสต็อกแล้ว (issued · weighing ที่จ่ายไปบางบรรทัด) และ WO ผสมต่อไม่ได้แล้ว = รอรับเคมีคืน (ตรงกับ private.rf_return_requisitions)
  // WO ยกเลิก = ทุกใบ · WO ปิดแล้ว (completed) = เฉพาะใบของคลัง RB (20270307010000)
  // "pending" = รอรับคืน · "returned" = รับคืนแล้ว (ครั้งเดียวต่อใบ: ทุกบรรทัดมี returnedAt) · null = ไม่เกี่ยว (WO ยังเปิด ผสมครบแล้ว หรือยังไม่ได้จ่ายบรรทัดไหน)
  const issuedKgOf = (requisition) => (requisition?.lines ?? []).reduce((sum, line) => sum + (typeof line?.actualKg === "number" ? line.actualKg : 0), 0);
  function requisitionReturnState(data, requisition) {
    const wo = (data?.orders ?? []).find((order) => order.id === requisition?.orderId);
    const closed = wo?.status === "cancelled" || (wo?.status === "completed" && requisitionStore(requisition) === "RB");
    if (!closed || !["issued", "weighing"].includes(requisition?.status) || !(issuedKgOf(requisition) > 0)) return null;
    return (requisition.lines ?? []).some((line) => line && Object.hasOwn(line, "returnedAt")) ? "returned" : "pending";
  }
  // คลังของใบเบิก (20261220010000): "RB" = ใบเบิกผสมที่ตัดคลัง RB (รับคืนเข้าคลัง RB โดยกลุ่มวางแผน / RB) · อื่น = ใบเดิมของคลัง ST (รับคืนโดย ST)
  const requisitionStore = (requisition) => (requisition?.store === "RB" ? "RB" : "ST");
  // store (ไม่บังคับ) = เฉพาะใบของคลังนั้น · ไม่ส่ง = ทุกใบ (เหมือนเดิม)
  const returnableRequisitions = (data, store) => (data?.requisitions ?? []).filter((requisition) => requisitionReturnState(data, requisition) === "pending" && (!store || requisitionStore(requisition) === store));
  // ใบเบิกที่หน้าผสมยางเลือกได้: จ่ายครบแล้ว (issued) และ WO อยู่ในสถานะที่ฐานข้อมูลรับล็อตผสม (private.rf_save_lots: released / in_progress / on_hold)
  const LOT_ORDER = Object.freeze(["released", "in_progress", "on_hold"]);
  const mixableRequisitions = (data) => (data?.requisitions ?? []).filter((requisition) => requisition.status === "issued" && LOT_ORDER.includes((data?.orders ?? []).find((order) => order.id === requisition.orderId)?.status));

  // ---------- หนึ่งล็อตผสมต่อหนึ่งชุดผสม (20270307010000) ----------
  // ล็อตผสมใหม่มี params.batchNo (ชุดที่ 1..batches ของใบเบิก) · ล็อตเดิม (ไม่มี batchNo) คือทั้งใบ จึงถือครองทุกชุด · ล็อตที่ยกเลิกไม่นับ
  const BATCH_TAKEN_TEXT = "ชุดผสมนี้บันทึกแล้ว เลือกชุดผสมที่ยังรอผสม";
  const partIncompleteText = (stage) => `ต้องกรอกค่าของ ${partLabel(stage)} ให้ครบ`;
  const isBatchLot = (lot) => lot?.params?.batchNo !== undefined && lot.params.batchNo !== null;
  // ล็อตผสม (ยังไม่ยกเลิก) ของใบเบิก เรียงตามเลขล็อต
  const mixingLotsOf = (requisition, lots) => activeRows(lots)
    .filter((lot) => lot.stage === "mixing" && (lot.sources ?? []).some((source) => source?.type === "requisition" && source.id === requisition?.id))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  function requisitionBatches(requisition, lots) {
    const mine = mixingLotsOf(requisition, lots);
    const whole = mine.find((lot) => !isBatchLot(lot));
    return Array.from({ length: Math.max(0, Math.floor(Number(requisition?.batches) || 0)) }, (_, index) => ({
      batchNo: index + 1,
      lot: whole ?? mine.find((lot) => Number(lot.params.batchNo) === index + 1) ?? null,
    }));
  }
  const waitingBatches = (requisition, lots) => requisitionBatches(requisition, lots).filter((row) => !row.lot).map((row) => row.batchNo);
  const mixedBatchCount = (requisition, lots) => requisitionBatches(requisition, lots).filter((row) => row.lot && !inProgress(row.lot)).length;
  // ข้อความ "ผสมแล้ว 1/3 ชุด" ของใบที่มีหลายชุด · ใบชุดเดียว = "" (สถานะบอกอยู่แล้ว)
  const mixedText = (requisition, lots) => (Number(requisition?.batches) > 1 ? `ผสมแล้ว ${mixedBatchCount(requisition, lots)}/${requisition.batches} ชุด` : "");
  const issuedPerBatchKg = (requisition) => issuedKgOf(requisition) / (Number(requisition?.batches) || 1);
  // kg × parts ÷ batches ปัด 4 ตำแหน่งครั้งเดียว ครึ่งปัดขึ้น = round(numeric, 4) ของฐานข้อมูล แม้ยอดมีทศนิยมเกิน 4 ตำแหน่ง (ใบเก่าที่ชั่งมือ)
  // คิดด้วยจำนวนเต็ม (BigInt ของยอดในหน่วยหนึ่งในพันล้านกิโลกรัม) ไม่ให้เลขทศนิยมฐานสองทำครึ่งพอดีเพี้ยน
  function shareKg(kg, parts, batches) {
    const top = BigInt(Math.round(kg * 1e9)) * BigInt(parts);
    const unit = BigInt(batches) * BigInt(100000);
    return Number((top * BigInt(2) + unit) / (unit * BigInt(2))) / 1e4;
  }
  // เคมีของบรรทัดที่ยังคืนได้ = ส่วนของชุดที่ยังไม่ผสม (ตรงกับ private.rf_return_requisitions: นับล็อตผสมที่ใช้งาน) · ยังไม่ผสมเลย = ยอดที่จ่ายเป๊ะ ไม่ปัด
  function returnableKgOf(requisition, line, lots) {
    const actual = typeof line?.actualKg === "number" ? line.actualKg : 0;
    const batches = Number(requisition?.batches) || 0;
    const mixed = mixingLotsOf(requisition, lots).length;
    return mixed && batches ? shareKg(actual, Math.max(0, batches - mixed), batches) : actual;
  }

  // ---------- เอกสารคลังเคมี ST / RB (chemDocs · ตรงกับ private.rf_save_chem_docs ของ 20261220010000 และ mock ของ harness) ----------
  // { id: CR- | CT- | CC- -yyyymmdd-nn, kind: request | return | count, status, lines, note, reason, createdAt, createdBy, doneAt?, doneBy? }
  // request: open → partial → done | closed (ST ปิดยอดพร้อมเหตุผล) | cancelled (RB ยกเลิกก่อนจ่าย) · lines [{ materialCode, qtyKg, issuedKg, issues: [{ lotNo, kg, at, by }] }]
  // return: pending → received (ST รับทั้งใบ) | rejected (กลับคลัง RB) · lines [{ lotNo, materialCode, kg, receivedKg }] · count: done · lines [{ lotNo, materialCode, beforeKg, countedKg }]
  const CHEM_REASON_MIN = 3;
  const CHEM_REASON_MAX = 300;
  const chemDocsOf = (data) => (Array.isArray(data?.chemDocs) ? data.chemDocs : []);
  const chemLineOpenKg = (line) => Math.max(0, round9((Number(line?.qtyKg) || 0) - (Number(line?.issuedKg) || 0)));
  const chemRequestOpen = (doc) => doc?.kind === "request" && ["open", "partial"].includes(doc.status);
  // ใบขอเบิกที่ ST ต้องจ่าย (open / partial) · ใบคืนที่ ST ต้องรับ (pending) เรียงเก่าสุดก่อน
  const byCreated = (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a.id).localeCompare(String(b.id));
  const chemRequestsToIssue = (data) => chemDocsOf(data).filter(chemRequestOpen).sort(byCreated);
  // กิโลที่ใบเบิกค้างชั่ง (weighing) ของคลังนั้นจองไว้ต่อล็อต { lotNo: kg } · remote (ฐานข้อมูล) = เฉพาะบรรทัดที่ยังไม่ชั่ง · โหมดสาธิตหักตอนชั่งครบ จึงจองทุกบรรทัด
  // ใบ weighing เดิมเป็นของคลัง ST: ST จ่ายส่วนที่จองให้ RB ไม่ได้ (FEFO ของ issueChemicals หักส่วนนี้ ตรงกับฐานข้อมูล)
  function weighingReservedKg(requisitions, store = "ST", { remote = true } = {}) {
    const reserved = {};
    for (const requisition of requisitions ?? []) {
      if (requisition?.status !== "weighing" || requisitionStore(requisition) !== store) continue;
      for (const line of requisition.lines ?? []) if (!remote || line.actualKg === null || line.actualKg === undefined) reserved[line.lotNo] = (reserved[line.lotNo] || 0) + (Number(line.targetKg) || 0);
    }
    return reserved;
  }
  const chemReturnsPending = (data) => chemDocsOf(data).filter((doc) => doc?.kind === "return" && doc.status === "pending").sort(byCreated);
  // ยอดที่คืนระหว่างทาง (ใบคืนที่รอ ST รับ) ของล็อต
  const lotInTransitKg = (data, lotNo) => round9(chemReturnsPending(data).reduce((sum, doc) => sum + (doc.lines ?? []).filter((line) => line?.lotNo === lotNo).reduce((kg, line) => kg + (Number(line.kg) || 0), 0), 0));
  // ยอดนับสูงสุดของล็อตในคลัง RB = ยอดรับเข้า − คลัง ST − ที่คืนระหว่างทาง
  const rbCountCapKg = (data, lot) => Math.max(0, round9((Number(lot?.initialKg) || 0) - lotKg(lot, "ST") - lotInTransitKg(data, lot?.lotNo)));
  // เคมีกองเดียวกันถูกบวกสองครั้งได้: กองที่เหลือของใบเบิกรอคืนยังอยู่บนชั้น RB · นับคลังรวมกองนั้น แล้วคืนใบเบิกอีก (ฐานข้อมูลกันแค่ยอดรับเข้าของล็อต) หน้าจอจึงเตือนทั้งสองทาง
  const returnableLotNos = (data, requisition) => [...new Set((requisition?.lines ?? []).filter((line) => returnableKgOf(requisition, line, startedLots(data)) > 0).map((line) => line.lotNo))];
  // ก่อนนับ: ใบเบิกคลัง RB ที่รอคืนและมีเคมีอยู่ในล็อตที่จะนับ → [{ requisition, lotNos }]
  const returnsBeforeCount = (data, lotNos) => returnableRequisitions(data, "RB")
    .map((requisition) => ({ requisition, lotNos: returnableLotNos(data, requisition).filter((lotNo) => lotNos.includes(lotNo)) }))
    .filter((row) => row.lotNos.length);
  // ก่อนคืน: ล็อตของใบเบิกคลัง RB ที่ถูกนับหลังจ่ายใบนี้ → Map ล็อต → เวลาที่นับล่าสุด (ยอดนับอาจรวมกองที่จะคืนแล้ว)
  function countedSinceIssue(data, requisition) {
    const counted = new Map();
    if (requisitionStore(requisition) !== "RB") return counted;
    const lotNos = returnableLotNos(data, requisition);
    const issuedAt = Number(requisition?.issuedAt ?? requisition?.createdAt) || 0;
    for (const doc of chemDocsOf(data)) {
      if (doc?.kind !== "count" || !(Number(doc.createdAt) >= issuedAt)) continue;
      for (const line of doc.lines ?? []) if (lotNos.includes(line?.lotNo)) counted.set(line.lotNo, Math.max(counted.get(line.lotNo) ?? 0, Number(doc.createdAt)));
    }
    return counted;
  }

  // ST เห็นล็อตก่อนยืนยันการจ่าย: FEFO จากคลัง ST ต่อบรรทัด · kgs = ยอดจ่ายครั้งนี้ตามลำดับบรรทัด (ไม่ส่ง / ว่าง = ยอดคงค้างทั้งหมด · 0 = ไม่จ่ายบรรทัดนี้)
  // คืน [{ materialCode, openKg, kg, picks: [{ lotNo, kg, expiry }], shortageKg }] · ฐานข้อมูลจัดสรรเองอีกครั้งตอนบันทึก (ผลเดียวกันถ้าข้อมูลไม่เปลี่ยน)
  // options.remote = false (โหมดสาธิต): ใบค้างชั่งจองทุกบรรทัด
  function chemIssuePreview(data, doc, kgs, now = Date.now(), options = {}) {
    const lots = data?.materialLots ?? [];
    const reserved = weighingReservedKg(data?.requisitions, "ST", { remote: options.remote !== false });
    return (doc?.lines ?? []).map((line, index) => {
      const openKg = chemLineOpenKg(line);
      const raw = Array.isArray(kgs) ? kgs[index] : undefined;
      const kg = raw === undefined || raw === null || String(raw).trim() === "" ? openKg : Math.max(0, Math.min(openKg, Number(raw) || 0));
      const { picks, shortage } = kg > 0 ? allocateFefo(lots, line.materialCode, kg, now, reserved, "ST") : { picks: [], shortage: 0 };
      return {
        materialCode: line.materialCode, openKg, kg,
        picks: picks.map((pick) => ({ lotNo: pick.lotNo, kg: round9(pick.kg), expiry: lots.find((lot) => lot.lotNo === pick.lotNo)?.expiry ?? null })),
        shortageKg: round9(shortage),
      };
    });
  }

  // ล็อตที่อยู่คลัง RB (rbKg > 0) พร้อมสถานะในคลัง RB (available / hold / expired) เรียงตามวัตถุดิบแล้วหมดอายุก่อน
  const rbStockLots = (data, now = Date.now()) => (data?.materialLots ?? [])
    .filter((lot) => lotKg(lot, "RB") > 0.0001)
    .map((lot) => ({ lot, rbKg: lotKg(lot, "RB"), state: lotState(lot, now, "RB") }))
    .sort((a, b) => String(a.lot.materialCode).localeCompare(String(b.lot.materialCode)) || a.lot.expiry - b.lot.expiry || String(a.lot.lotNo).localeCompare(String(b.lot.lotNo)));

  // ใช้จริงเทียบสูตรของคลัง RB ต่อวัตถุดิบ (มุมมอง RB): ไม่ชั่งเพิ่ม คิดจากเอกสารที่มีอยู่
  //   receivedKg = รับจาก ST (issues ของใบขอเบิก) · recipeKg = ใช้ตามสูตร (targetKg ของใบเบิกคลัง RB − ที่คืนเข้าคลัง RB ของใบนั้น)
  //   returnedKg = คืนให้ ST (ใบคืนที่ไม่ถูกปฏิเสธ) · expectedKg = รับ − ใช้ตามสูตร − คืน (ยอดที่ควรเพิ่มขึ้นในคลัง RB ตามสูตร)
  //   countAdjustKg = ผลรวมการปรับยอดจากการนับ (นับได้ − ยอดก่อนนับ · ติดลบ = ใช้จริงมากกว่าสูตรหรือสูญหาย) · onHandKg = ยอดคลัง RB ตอนนี้ (ไม่ตามช่วงเวลา)
  // options.since / options.until (ms ไม่บังคับ) = นับเฉพาะรายการในช่วงเวลานั้น · คืน { rows (เรียงตามรหัส), totals }
  function rbUsage(data, { since = null, until = null } = {}) {
    const inWindow = (at) => (since === null || Number(at) >= since) && (until === null || Number(at) <= until);
    const rows = new Map();
    const row = (code) => {
      if (!rows.has(code)) rows.set(code, { materialCode: code, receivedKg: 0, recipeKg: 0, returnedKg: 0, expectedKg: 0, countAdjustKg: 0, onHandKg: 0 });
      return rows.get(code);
    };
    for (const doc of chemDocsOf(data)) {
      for (const line of doc.lines ?? []) {
        if (!line?.materialCode) continue;
        if (doc.kind === "request") for (const issue of line.issues ?? []) { if (inWindow(issue?.at)) row(line.materialCode).receivedKg += Number(issue?.kg) || 0; }
        else if (doc.kind === "return" && doc.status !== "rejected" && inWindow(doc.createdAt)) row(line.materialCode).returnedKg += Number(line.kg) || 0;
        else if (doc.kind === "count" && inWindow(doc.createdAt)) row(line.materialCode).countAdjustKg += (Number(line.countedKg) || 0) - (Number(line.beforeKg) || 0);
      }
    }
    for (const requisition of data?.requisitions ?? []) {
      // ใบเบิกที่ถูกยกเลิก: เคมีกลับเข้าคลัง RB ล็อตเดิมทั้งหมด จึงไม่ใช่การใช้ตามสูตร
      if (requisitionStore(requisition) !== "RB" || isCancelled(requisition)) continue;
      for (const line of requisition.lines ?? []) {
        if (!line?.materialCode) continue;
        if (inWindow(requisition.createdAt)) row(line.materialCode).recipeKg += Number(line.targetKg) || 0;
        if (typeof line.returnedKg === "number" && inWindow(line.returnedAt)) row(line.materialCode).recipeKg -= line.returnedKg;
      }
    }
    for (const lot of data?.materialLots ?? []) if (lotKg(lot, "RB") > 0 || rows.has(lot.materialCode)) row(lot.materialCode).onHandKg += lotKg(lot, "RB");
    const keys = ["receivedKg", "recipeKg", "returnedKg", "expectedKg", "countAdjustKg", "onHandKg"];
    const list = [...rows.values()].map((item) => {
      item.expectedKg = item.receivedKg - item.recipeKg - item.returnedKg;
      for (const key of keys) item[key] = round3(item[key]) || 0;
      return item;
    }).filter((item) => keys.some((key) => item[key] !== 0)).sort((a, b) => String(a.materialCode).localeCompare(String(b.materialCode)));
    const totals = Object.fromEntries(keys.map((key) => [key, round3(list.reduce((sum, item) => sum + item[key], 0)) || 0]));
    return { rows: list, totals };
  }

  // ปล่อยของที่ QA กัก = หัวหน้า QA เท่านั้น (เจ้าของสั่ง 2026-11-24 · ฐานข้อมูล RF_QA_HEAD_ONLY / BOM_QA_HEAD_ONLY): ผู้จัดการแผนกหรือผู้ช่วยผู้จัดการแผนก (department_manager / assistant_department_manager) ของแผนก QA หรือ admin / ผู้จัดการทั่วไป / ผู้จัดการโรงงาน
  // ไม่ใช่ฝ่ายวางแผน (PP) พนักงาน QA หัวหน้า RB หรือผู้ช่วยผู้จัดการโรงงาน · ใช้กับ: ผลตรวจผ่าน/ไม่ผ่านของล็อตที่กัก · ตัดสินยางเส้นยาวที่ SR กัก (ปลดกักกันวัตถุดิบ = canReleaseMaterial ข้างล่าง)
  // นิยามเดียวของฝั่งหน้าจอ (RubberFlow ใช้ผ่าน can("qaRelease") · BOM ผ่าน canDecideRods) · รับผู้ใช้ทั้งรูปของ RubberFlow และของ BOM (role / roleCode / dept) · บัญชีสาธิตในเครื่องไม่มี roleCode: ใช้บทบาท manager แทน (แบบเดียวกับ canReverseFg)
  const QA_RELEASE_ROLE_CODES = Object.freeze(["admin", "general_manager", "factory_manager"]);
  const QA_RELEASE_TEXT = "เฉพาะหัวหน้า QA หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ";
  function canQaRelease(user) {
    if (!user) return false;
    const roleCode = String(user.roleCode ?? "");
    if (user.role === "admin" || QA_RELEASE_ROLE_CODES.includes(roleCode)) return true;
    if (!roleCode) return user.role === "manager";
    return String(user.dept ?? "").toUpperCase() === "QA" && ["department_manager", "assistant_department_manager"].includes(roleCode);
  }
  // ตั้งค่าเผื่อของใบมาตรฐาน = หัวหน้า RB (rbHead) หรือหัวหน้า QA (ฐานข้อมูล private.rf_is_rb_head or private.qa_head)
  const canSetTolerance = (user) => Boolean(user?.rbHead) || canQaRelease(user);
  // ปลดกักกันวัตถุดิบ (ล็อตเคมี hold → available) = หัวหน้า QA (canQaRelease) หรือหัวหน้า ST (ผู้จัดการ / ผู้ช่วยผู้จัดการแผนก ST) · เจ้าของสั่ง 2026-11-24 "วัตถุดิบที่กักให้มี 2 ที่ คือ QA และ ST และให้หัวหน้า ST ปลดได้ด้วย"
  // ฐานข้อมูล private.material_release_ok · RF_MATERIAL_RELEASE_HEAD_ONLY · นิยามเดียวของฝั่งหน้าจอ (RubberFlow can("releaseMaterial") · หน้าวัตถุดิบที่กักของ #/qa และ #/st) · พนักงาน ST / QA กักกันได้แต่ปลดไม่ได้
  const MATERIAL_RELEASE_TEXT = "ปลดกักกันวัตถุดิบได้เฉพาะหัวหน้า QA หัวหน้า ST หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ";
  function canReleaseMaterial(user) {
    if (canQaRelease(user)) return true;
    const roleCode = String(user?.roleCode ?? "");
    return Boolean(roleCode) && String(user.dept ?? "").toUpperCase() === "ST" && ["department_manager", "assistant_department_manager"].includes(roleCode);
  }

  // ---------- แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (RubberFlow batch 1 · ตรงกับ app_rf_save และ mock ของ harness) ----------
  // ล็อต: cancelled = { at, by, reason } (ไม่มีสถานะ) · ใบส่งมอบ / ใบเบิก / กล่อง: status "cancelled" (ใบส่งมอบและใบเบิกมี cancelled ด้วย)
  // ระเบียนที่ถูกยกเลิกไม่นับในยอดรวม อัตราได้ของดี ภาพรวม ตัวเลือก เอกสารพิมพ์ และต้นทุน: ผู้อ่านใช้ activeRows / activeData ตัวเดียวนี้
  const isCancelled = (row) => Boolean(row) && (Boolean(row.cancelled) || row.status === "cancelled");
  const activeRows = (rows) => (Array.isArray(rows) ? rows.filter((row) => !isCancelled(row)) : []);
  // ล็อตที่ยังทำไม่ครบขั้น (20270309010000 · inProgress มีเฉพาะตอนเป็นจริง): ยังไม่มียอดและผล QC ผู้อ่านยอด ต้นทุน คิว QC และสถานีถัดไปใช้ doneRows
  const inProgress = (lot) => lot?.inProgress === true;
  // ขั้นที่บันทึกแล้วของล็อตที่ยังไม่ครบ เช่น "ขั้น 1, ขั้น 2" / "Oven"
  const stepsDoneText = (lot) => (lot?.stage === "mixing" ? (lot.params?.stages ?? []).map((row) => partLabel(row.stage)) : cureStepsOf(lot).map((step) => cureMethodOf(step.method)?.label ?? "")).filter(Boolean).join(", ");
  const doneRows = (lots) => activeRows(lots).filter((lot) => !inProgress(lot));
  // เวลาที่ล็อตเสร็จจริง = เวลาของขั้นสุดท้าย (ล็อตบันทึกครั้งเดียว / ล็อตเดิม = เวลาที่สร้าง)
  const lotDoneAt = (lot) => {
    const steps = lot?.stage === "mixing" ? lot.params?.stages : cureStepsOf(lot);
    return Math.max(Number(lot?.createdAt) || 0, ...(Array.isArray(steps) ? steps : []).map((row) => Number(row?.at) || 0));
  };
  const FIX_LISTS = Object.freeze(["lots", "transfers", "requisitions", "fgBoxes"]);
  // สำเนาตื้นของข้อมูลที่ไม่มีระเบียนที่ถูกยกเลิกในสี่ชุดนี้ (ชุดอื่นเป็นอาร์เรย์เดิม) · หน้าที่แสดงรายการพร้อมระเบียนที่ยกเลิก (ขีดฆ่า) อ่านข้อมูลเต็มเอง
  function activeData(data) {
    if (!data || typeof data !== "object") return data;
    const out = { ...data };
    for (const list of FIX_LISTS) if (Array.isArray(data[list])) out[list] = activeRows(data[list]);
    // ล็อตที่ยังไม่ครบขั้นแยกไว้ที่ openLots: หน้าที่นับยอดจากข้อมูลชุดนี้จึงไม่เห็น · ชุดผสมที่ถูกถือครองแล้วดูที่ startedLots
    if (Array.isArray(out.lots)) { out.openLots = out.lots.filter(inProgress); out.lots = out.lots.filter((lot) => !inProgress(lot)); }
    return out;
  }
  // ล็อตที่เริ่มแล้วทั้งหมด (ครบขั้น + ยังไม่ครบ) ของข้อมูลเต็มหรือของ activeData
  const startedLots = (data) => [...activeRows(data?.lots), ...activeRows(data?.openLots)];
  const FIX_REASON_MIN = 3;
  const FIX_REASON_MAX = 300;
  // ข้อความของคำปฏิเสธที่หน้าจอบอกก่อนส่ง (ตรงกับสัญญา batch 1)
  const FIX_FORBIDDEN_TEXT = "แก้ไขหรือยกเลิกรายการที่บันทึกแล้วได้เฉพาะผู้จัดการแผนก RB ผู้ช่วยผู้จัดการแผนก RB ผู้บริหารโรงงาน หรือผู้ดูแลระบบ";
  const FIX_INVALID_TEXT = "ข้อมูลการแก้ไขไม่ถูกต้อง (ต้องมีเหตุผล 3-300 ตัวอักษร และต้องมีค่าที่เปลี่ยนจริง)";
  const FIX_BELOW_USED_TEXT = "ปริมาณใหม่ต่ำกว่าที่ส่งต่อหรือใช้ไปแล้ว ให้ยกเลิกรายการปลายทางก่อน";
  const DOWNSTREAM_TEXT = Object.freeze({
    transfer: (doc) => `ทำรายการไม่ได้ เพราะใบส่งมอบ ${doc} ใช้ล็อตนี้อยู่ ให้ยกเลิกใบส่งมอบ ${doc} ก่อน`,
    lot: (doc) => `ทำรายการไม่ได้ เพราะล็อต ${doc} ใช้รายการนี้อยู่ ให้ยกเลิกล็อต ${doc} ก่อน`,
    sr: (doc) => `ทำรายการไม่ได้ เพราะคลังยางเส้นยาว (SR) รับล็อต ${doc} เข้าคลังแล้ว ให้คลังยางเส้นยาว (SR) ย้อนการรับเข้าก่อน`,
    wh: (doc) => `ทำรายการไม่ได้ เพราะคลังสินค้าสำเร็จรูป (WH) รับหรือส่งมอบกล่องของล็อต ${doc} แล้ว ให้คลังสินค้าสำเร็จรูป (WH) ย้อนการรับเข้าก่อน`,
    returned: (doc) => `ใบเบิก ${doc} คืนเคมีเข้าคลังแล้ว ยกเลิกล็อตผสมไม่ได้`,
  });
  const downstreamText = (kind, doc) => (DOWNSTREAM_TEXT[kind] ? DOWNSTREAM_TEXT[kind](doc) : FIX_INVALID_TEXT);
  // ค่าที่หัวหน้า RB แก้ได้ต่อสถานี (นอกจากงานดี ของเสีย สาเหตุของเสีย และปริมาณที่ใช้จากต้นทาง) · ผสม = ทุกส่วนที่บันทึก (stage<N>.<ค่า>)
  const FIX_PARAMS = Object.freeze({
    mixing: Object.freeze(["mixerTemp", "dumpTemp", "mixMin"]),
    extrusion: Object.freeze(["rpm", "innerDia", "outerDia", "thickness", "width", "weightPerM", "reworkKg"]),
    curing: Object.freeze(["temp", "time", "pressure"]),
    finishing: Object.freeze(["perBox"]),
  });
  // กล่องที่ WH แตะแล้ว (รับเข้า / ส่งมอบ) ของล็อต
  const boxTouched = (box) => !isCancelled(box) && (box.status === "in_stock" || box.status === "shipped" || Boolean(box.receivedAt));
  // ล็อตของสถานีถัดไปที่หยิบล็อตนี้ไปใช้โดยตรง (sources type 'lot') เรียงตามเลข
  const lotUsers = (data, lotId) => startedLots(data).filter((row) => (row.sources ?? []).some((source) => source?.type === "lot" && source.id === lotId)).sort((a, b) => (a.id < b.id ? -1 : 1));
  // ปลายทางที่ใช้ระเบียนอยู่ (ยกเลิกก่อนไม่ได้) → { kind, doc } หรือ null · rodStatus(lotId) = สถานะล็อตแท่งใน SR (ไม่รู้ = null ให้เซิร์ฟเวอร์ตัดสิน)
  function lotBlocker(data, lot, { rodStatus = null, forCancel = true } = {}) {
    if (!lot) return null;
    if (forCancel) {
      const transfer = (data?.transfers ?? []).find((row) => row.lotId === lot.id && !isCancelled(row));
      if (transfer) return { kind: "transfer", doc: transfer.id };
      const user = lotUsers(data, lot.id)[0];
      if (user) return { kind: "lot", doc: user.id };
      // ใบเบิกคืนเคมีไปแล้ว (คืนได้ครั้งเดียว): เคมีของชุดที่ยกเลิกจะไม่มีทางกลับเข้าคลัง · ห้ามเฉพาะยกเลิก แก้ไขล็อตยังได้
      if (lot.stage === "mixing") {
        const reqId = lot.sources?.find((source) => source?.type === "requisition")?.id;
        const requisition = (data?.requisitions ?? []).find((row) => row.id === reqId);
        if ((requisition?.lines ?? []).some((line) => line && Object.hasOwn(line, "returnedAt"))) return { kind: "returned", doc: requisition.id };
      }
    }
    if (lot.stage !== "finishing") return null;
    if (!forCancel && !lot.countedToOrder) return null;
    const rod = typeof rodStatus === "function" ? rodStatus(lot.id) : null;
    if (rod && rod !== "pending" && rod !== "cancelled") return { kind: "sr", doc: lot.id }; // cancelled = RB ยกเลิก/แก้ยอดเป็น 0 เอง ยังไม่ถึง SR (เหมือน private.rf_finishing_used)
    if ((data?.fgBoxes ?? []).some((box) => box.lotId === lot.id && boxTouched(box))) return { kind: "wh", doc: lot.id };
    return null;
  }
  // ใบส่งมอบที่รับแล้วถูกใช้ต่อ: ล็อตที่ยังไม่ถูกยกเลิกที่ใช้ใบนี้เป็นต้นทาง
  const transferUser = (data, transfer) => startedLots(data).find((lot) => (lot.sources ?? []).some((source) => source?.type === "transfer" && source.id === transfer?.id)) ?? null;
  function transferBlocker(data, transfer) {
    if (!transfer || transfer.status !== "received") return null;
    const user = transferUser(data, transfer);
    if (user) return { kind: "lot", doc: user.id };
    return Number(transfer.remaining) < Number(transfer.qtyReceived) - 1e-9 ? { kind: "lot", doc: transfer.id } : null;
  }
  // ใบเบิกที่มีล็อตผสมที่ยังไม่ยกเลิก (ผสมบางชุดหรือครบ) ยกเลิกไม่ได้ · บอกล็อตแรกตามเลขล็อต
  function requisitionBlocker(requisition, lots) {
    const lot = mixingLotsOf(requisition, lots)[0];
    if (lot) return { kind: "lot", doc: lot.id };
    return requisition?.status === "consumed" ? { kind: "lot", doc: requisition.consumedBy ?? requisition.id } : null;
  }
  // ชื่อค่าในประวัติการแก้ไข (changes ของ corrections) → ข้อความไทย
  const FIX_FIELD_LABEL = Object.freeze({
    goodQty: "งานดี", scrapQty: "ของเสีย", scrapReason: "สาเหตุของเสีย", useQty: "ปริมาณที่ใช้จากต้นทาง", qtySent: "จำนวนที่ส่ง", qtyReceived: "จำนวนที่รับจริง",
    thickness: "ความหนา", width: "ความกว้าง", weightPerM: "น้ำหนักต่อเมตร", reworkKg: "ยางหมุนเวียน", temp: "อุณหภูมิอบ", time: "เวลาอบ", pressure: "ความดัน", perBox: "จำนวนต่อกล่อง",
    rpm: "รอบเครื่อง", innerDia: "ขนาดยางดิบ ID", outerDia: "ขนาดยางดิบ OD", mixerTemp: "อุณหภูมิเครื่องผสม", dumpTemp: "อุณหภูมิปล่อยยาง", mixMin: "เวลาผสม",
  });
  function fixFieldLabel(key) {
    const cabinet = /^hcm\.c(\d)\.(temp|speed)$/.exec(String(key));
    if (cabinet) return `${cabinet[2] === "temp" ? "อุณหภูมิ" : "สายพาน"} HCM ตู้ ${cabinet[1]}`;
    const step3 = /^step3\.(\w+)$/.exec(String(key));
    if (step3) return `${{ method: "วิธี", temp: "อุณหภูมิ", min: "เวลา" }[step3[1]] ?? step3[1]} ขั้นที่ 3`;
    const step = /^(oven|hcm)\.(\w+)$/.exec(String(key));
    if (step) return `${FIX_FIELD_LABEL[step[2]] ?? step[2]} (${cureMethodOf(step[1]).label})`;
    const match = /^stage(\d+)\.(\w+)$/.exec(String(key));
    return match ? `${FIX_FIELD_LABEL[match[2]] ?? match[2]} ${partLabel(match[1])}` : FIX_FIELD_LABEL[key] ?? String(key);
  }

  // ผลผลิตสำเร็จรูปรายวันแยกหน่วย (ล็อตตกแต่งที่ไม่ถูกยกเลิก): starts = เวลาเริ่มของแต่ละวัน · คืน { units (มากสุดก่อน), byUnit: { หน่วย: [ยอดต่อวัน] } }
  function dailyOutputByUnit(lots, starts, day = DAY) {
    const byUnit = {};
    const totals = {};
    for (const lot of doneRows(lots)) {
      if (lot.stage !== "finishing") continue;
      const index = starts.findIndex((start) => lot.createdAt >= start && lot.createdAt < start + day);
      if (index === -1) continue;
      const unit = String(lot.uom ?? "") || "-";
      byUnit[unit] ??= starts.map(() => 0);
      byUnit[unit][index] += Number(lot.goodQty) || 0;
      totals[unit] = (totals[unit] ?? 0) + (Number(lot.goodQty) || 0);
    }
    for (const unit of Object.keys(byUnit)) byUnit[unit] = byUnit[unit].map((value) => Math.round(value * 100) / 100);
    const units = Object.keys(byUnit).sort((a, b) => totals[b] - totals[a] || a.localeCompare(b));
    return { units, byUnit };
  }

  const api = {
    isCancelled, activeRows, stepsDoneText, doneRows, inProgress, startedLots, lotUsers, lotDoneAt, activeData, recipeSteps, hasStageRest, stageRest, nextMixStage, mixSpec, mixRef, mixSpecOf, mixRow, mixSteps, mixAsks, mixRest, mixHoldReasons, mixColors, step3Due, step3Number, step3Asks, step3Text, CURE_ROUTES, cureRouteOf, cureRouteFor, cureStepsOf, cureStepReasons, rangeText, FIX_REASON_MIN, FIX_REASON_MAX, FIX_FORBIDDEN_TEXT, FIX_INVALID_TEXT, FIX_BELOW_USED_TEXT, downstreamText, FIX_PARAMS, boxTouched, lotBlocker, transferUser, transferBlocker, requisitionBlocker, fixFieldLabel, dailyOutputByUnit,
    QA_RELEASE_TEXT, canQaRelease, MATERIAL_RELEASE_TEXT, canReleaseMaterial,
    CURE_METHODS, cureMethodOf, cureKeys, cureField, OLD_CURE_SPEC, orderItemCode, cureSpecFor, cureSpecOf, cureHoldReasons, cureText, hasStd, canSetTolerance, CURE_METHOD_REQUIRED_TEXT, STD_COLOR_TEXT,
    STD_RAW, STD_SHAPES, HCM_CABINETS, STD_TOLS, STD_STATES, STD_RPM_MAX, cabinetTolKey, nameKey, stdCode, standardChoices, standardFor, standardMissing, standardTols, withTol, standardSpec, standardRef, pairText, pairHolds, pairOut, standardHoldReasons, standardDiffs, standardEntries, STD_SETTINGS, STD_STATIONS, STD_FIELDS, stdFieldOf, stdFieldName, stdValueAt, standardForm, standardPayload, standardChanges, standardSettings, extrusionText,
    standardGaps, STD_CAUSES, gapCause, standardState, standardKey, standardRevs, standardTwins, standardPairs, standardOpenTols, standardValues, standardTolMap, standardTolsChanged, standardSame, withoutTols, standardMixGaps, standardRecipe, EXTRA_LABEL, EXTRA_ACTION_TEXT, EXTRA_REASON_TEXT,
    DAY, HOUR, STAGES, STAGE_LABEL, NEXT_STAGE, PREV_STAGE, SHIFTS, MACHINES, MIX_MACHINE, SPECS, WEIGH_TOL_PCT, WEIGH_TOL_MIN_KG,
    MIX_STAGES, MIX_PARTS, mixKeys, mixPartRequired, BATCH_TAKEN_TEXT, partIncompleteText, isBatchLot, mixingLotsOf, requisitionBatches, waitingBatches, mixedBatchCount, mixedText, issuedPerBatchKg, shareKg, returnableKgOf, PARTS, partLabel, isWeightRecipe, weightBatchKg, phrAsWeight, amountToKg, plainNum, lineWeightText, partTotals, partTotalText, itemStage, recipeStage, RECIPE_DEFAULTS, recipeStandards, recipeLabel, orderLabel, unitText, inSpec, specText, specLimits, EXTRUSION_KEYS, extrusionSpecOf, orderExtrusionSpec, extrusionHoldReasons, weighTolerance, recipeLines, totalPhr, revisionsOf, currentRecipe, recipeOf, currentRecipes, approvedRecipes, lotState, allocateFefo, OPEN_ORDER, orderRemainingKg, MAX_REQ_BATCHES, remainingBatches, nextRequisitionBatches, suggestOrderKg, chemicalNeeds, stats, cpkVerdict,
    fmtDate, fmtDateTime, fmtNum, fmtDuration, ymd, toInputDate, fromInputDate, niceScale,
    issuedKgOf, requisitionReturnState, returnableRequisitions, mixableRequisitions, requisitionStore,
    poLineReceived, poLineReceipts, poLineClosed, poLineOpen, poLineDone, poTouched,
    STORES, lotKg, CHEM_REASON_MIN, CHEM_REASON_MAX, chemDocsOf, chemLineOpenKg, chemRequestOpen, chemRequestsToIssue, chemReturnsPending, lotInTransitKg, rbCountCapKg, returnsBeforeCount, countedSinceIssue, weighingReservedKg,
    chemIssuePreview, rbStockLots, rbUsage,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_RUBBERFLOW_RULES = api;
})(typeof window !== "undefined" ? window : globalThis);
