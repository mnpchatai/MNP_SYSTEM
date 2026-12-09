// ต้นทุนการผลิต (โหมดทดสอบ) — กฎล้วน ไม่มี DOM/Supabase: ใครเห็นราคา/ต้นทุน · ราคาเคมีต่อ kg ที่มีผลในวันหนึ่ง · ต้นทุนสูตรผสม (ต่อ batch / ต่อ kg) · ต้นทุนจริงของล็อตผสมเทียบสูตร
// โหลดก่อน modules/cost-data.js และ modules/st-pages.js (ดู index.html) · เทสต์ด้วย node --test (scripts/tests/cost-rules.test.mjs)
// ราคา: ทุกแถวที่เคยบันทึก { id, kind: "chem"|"part", materialCode, unitPrice, effectiveFrom: "YYYY-MM-DD", note, supplier, createdAt: ms, createdBy } ไม่มีการแก้/ลบ — แก้ราคา = เพิ่มแถวใหม่
//   supplier = ร้าน / ผู้ขายที่ซื้อ (ข้อความอิสระ 0-80 ตัวอักษร · "" = ไม่ได้ระบุ รวมแถวก่อนมีช่องนี้) ไว้เทียบราคาระหว่างร้านเท่านั้น ไม่มีผลกับราคาที่ใช้
//   chem = เคมี RubberFlow ราคาต่อ kg · part = ของซื้อ (ชิ้นงาน BOM ชนิด PURCHASED) ราคาต่อหน่วยของชิ้นนั้น · รหัสของซื้ออาจซ้ำรหัสเคมีได้ จึงแยกตาม kind เสมอ (ต้นทุนสูตรใช้เฉพาะ chem)
//   ราคาที่ใช้ในวัน D = แถวที่ effectiveFrom ล่าสุดที่ไม่เกิน D · วันเดียวกันหลายแถว = แถวที่ createdAt ใหม่สุด (ราคาที่ตั้งล่วงหน้ายังไม่ถูกใช้จนถึงวันนั้น)
// สูตร: โหมดน้ำหนัก { materialCode, stage 0|1|2|3, kg (ต่อ batch), unit "kg"|"g" (หน่วยที่กรอก ไม่เปลี่ยนค่า kg), phr } · โหมดเดิม { materialCode, phr, stage 1|2 } (kg ต่อ batch = phr ÷ Σphr × batchKg)
// ค่าแรง (เฟส 2): อัตราบาท/ชม. ต่อแผนก + เวลามาตรฐานของ RB ต่อรหัสสินค้า (นาทีต่อชุดผสม + จำนวนคน 7 ขั้น) → ค่าแรงต่อชุดผสม / ต่อ kg ของสูตร (labourCost)
// ต้นทุนต่อชิ้น (เฟส 3): itemCost = ค่าแรงแผนก GR / PT / BG / PK จากเป้าชิ้น/ชม. × จำนวนคน + ของซื้อในบรรทัด BOM ของชิ้นนั้น (ชิ้นที่ผลิตเองข้างใต้ยังไม่รวม)
// ตัวเลขเก็บเต็มความละเอียด ปัดเฉพาะตอนแสดง (fmtBaht / fmtKg) · การซ่อนเมนู/หน้าเป็นแค่ UX สิทธิ์จริงตัดสินที่ฐานข้อมูล (RF_FORBIDDEN)
(function (root) {
  const COST_ROLES = Object.freeze(["general_manager", "factory_manager", "admin"]);
  const COST_DEPTS = Object.freeze(["PP"]);
  const PRICE_DEPTS = Object.freeze(["ST"]);
  const WRITE_ROLES = Object.freeze(["admin"]);
  const roleCodeOf = (employee) => String(employee?.role?.code ?? employee?.role_code ?? "");
  const deptCodeOf = (employee) => String(employee?.department?.code ?? employee?.department_code ?? "").toUpperCase();

  // ใครเห็นอะไร (เจ้าของสั่ง): ต้นทุน + ราคา = ผู้จัดการทั่วไป ผู้จัดการโรงงาน admin และแผนก PP · ราคาอย่างเดียว = แผนก ST เพิ่มจากกลุ่มข้างบน · บันทึกราคา = แผนก ST และ admin
  const canSeeCost = (employee) => Boolean(employee) && (COST_ROLES.includes(roleCodeOf(employee)) || COST_DEPTS.includes(deptCodeOf(employee)));
  const canSeePrices = (employee) => canSeeCost(employee) || (Boolean(employee) && PRICE_DEPTS.includes(deptCodeOf(employee)));
  const canEditPrices = (employee) => Boolean(employee) && (PRICE_DEPTS.includes(deptCodeOf(employee)) || WRITE_ROLES.includes(roleCodeOf(employee)));

  // ---------- วันที่ (ตามเวลาไทย UTC+7 ไม่มีเวลาออมแสง) ----------
  const BANGKOK_MS = 7 * 3600000;
  const pad = (value) => String(value).padStart(2, "0");
  const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  const bangkokDay = (ms) => {
    const date = new Date(Number(ms) + BANGKOK_MS);
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  };
  // ms (เวลา epoch) หรือ "YYYY-MM-DD" (ข้อความที่ยาวกว่านั้นเอาแค่ส่วนวัน) → "YYYY-MM-DD" · ไม่ใช่วันที่ = ""
  function dayKey(value) {
    if (typeof value === "number") return Number.isFinite(value) ? bangkokDay(value) : "";
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? bangkokDay(value.getTime()) : "";
    const text = String(value ?? "").slice(0, 10);
    return ISO_DAY.test(text) ? text : "";
  }
  const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  // "2026-11-27" → "27 พ.ย. 2569" (พ.ศ. เหมือนวันที่อื่นในระบบ)
  function fmtDay(value) {
    const key = dayKey(value);
    if (!key) return "-";
    const [year, month, day] = key.split("-").map(Number);
    return `${day} ${TH_MONTHS[month - 1]} ${year + 543}`;
  }

  // ---------- ตัวเลข ----------
  const finite = (value) => (value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null);
  const round = (value, digits) => { const f = 10 ** digits; return Math.round((Number(value) + Number.EPSILON) * f) / f; };
  const fmt = (value, digits) => {
    const number = finite(value);
    return number === null ? "-" : number.toLocaleString("th-TH", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  };
  const fmtBaht = (value, digits = 2) => fmt(value, digits);
  // ราคาต่อ kg: อย่างน้อย 2 ทศนิยม สูงสุด 4 (ตรงกับที่ฐานข้อมูลรับ)
  const fmtPrice = (value) => { const number = finite(value); return number === null ? "-" : number.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 4 }); };
  // น้ำหนักตามหน่วยที่กรอก: g = kg × 1000 · ตัดเลข 0 ท้ายเมื่อหน่วยเป็น kg (13 / 0.5)
  function fmtWeight(kg, unit = "kg") {
    const number = finite(kg);
    if (number === null) return "-";
    if (unit === "g") return `${(number * 1000).toLocaleString("th-TH", { maximumFractionDigits: 3 })} g`;
    return `${number.toLocaleString("th-TH", { maximumFractionDigits: 4 })} kg`;
  }

  // ---------- ราคา ----------
  const PRICE_KINDS = Object.freeze(["chem", "part"]);
  const kindOf = (row) => (row?.kind === "part" ? "part" : "chem");
  const validPrice = (row) => row && finite(row.unitPrice) !== null && Number(row.unitPrice) > 0 && dayKey(row.effectiveFrom) !== "";
  // ราคาที่มีผลของเคมี (kind "chem") หรือของซื้อ (kind "part") ในวัน date (ms หรือ "YYYY-MM-DD") · คืนแถวราคา หรือ null (ไม่มีราคา / ราคาแรกยังไม่ถึงวันมีผล)
  // แถว row มาแทน best ได้ไหม: วันมีผลใหม่กว่า หรือวันเดียวกันที่ createdAt ไม่เก่ากว่า (แถวหลังในรายการชนะเมื่อเท่ากัน)
  const newerPrice = (row, best) => {
    if (!best) return true;
    const from = dayKey(row.effectiveFrom);
    const bestFrom = dayKey(best.effectiveFrom);
    return from > bestFrom || (from === bestFrom && (Number(row.createdAt) || 0) >= (Number(best.createdAt) || 0));
  };
  function priceAt(prices, materialCode, date, kind = "chem") {
    const day = dayKey(date);
    if (!day) return null;
    let best = null;
    for (const row of prices ?? []) {
      if (row.materialCode !== materialCode || kindOf(row) !== kind || !validPrice(row)) continue;
      if (dayKey(row.effectiveFrom) > day) continue;
      if (newerPrice(row, best)) best = row;
    }
    return best;
  }
  // ราคาที่มีผลของทุกรหัสของ kind นั้นในวัน date: Map รหัส → แถวราคา (ไม่มีราคา = ไม่มีใน Map) · ผ่านแถวราคารอบเดียว (กติกาเดียวกับ priceAt)
  function pricesAt(prices, date, kind = "chem") {
    const out = new Map();
    const day = dayKey(date);
    if (!day) return out;
    for (const row of prices ?? []) {
      if (!validPrice(row) || kindOf(row) !== kind || dayKey(row.effectiveFrom) > day) continue;
      if (newerPrice(row, out.get(row.materialCode) ?? null)) out.set(row.materialCode, row);
    }
    return out;
  }
  // ประวัติราคาของรหัสหนึ่งตัว (kind) ใหม่ก่อน (วันมีผลใหม่สุดก่อน แล้วตามเวลาที่บันทึก)
  const priceHistory = (prices, materialCode, kind = "chem") => (prices ?? []).filter((row) => row.materialCode === materialCode && kindOf(row) === kind)
    .sort((a, b) => (dayKey(b.effectiveFrom) < dayKey(a.effectiveFrom) ? -1 : dayKey(b.effectiveFrom) > dayKey(a.effectiveFrom) ? 1 : (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)));
  // ร้าน / ผู้ขายของแถวราคา (ตัดช่องว่างหัวท้าย · ไม่มี = "")
  const supplierOf = (row) => String(row?.supplier ?? "").trim();
  // ราคาล่าสุดของแต่ละร้านของรหัสหนึ่งตัว (kind) ไว้เทียบ: แถวที่วันมีผลใหม่สุด (ซ้ำวันใช้ createdAt ใหม่สุด) ของแต่ละร้านที่ระบุชื่อ
  //   แถวที่ไม่ระบุร้านไม่นับ · เรียงถูกสุดก่อน (เท่ากัน = วันมีผลใหม่กว่าก่อน แล้วตามชื่อร้าน) · คืน [{ supplier, row }]
  //   ไม่เกี่ยวกับราคาที่ใช้ (priceAt ไม่ดูร้าน)
  function latestBySupplier(prices, materialCode, kind = "chem") {
    const out = new Map();
    for (const row of priceHistory(prices, materialCode, kind)) {
      const supplier = supplierOf(row);
      if (supplier && validPrice(row) && !out.has(supplier)) out.set(supplier, row);
    }
    return [...out].map(([supplier, row]) => ({ supplier, row })).sort((a, b) => Number(a.row.unitPrice) - Number(b.row.unitPrice)
      || (dayKey(b.row.effectiveFrom) < dayKey(a.row.effectiveFrom) ? -1 : dayKey(b.row.effectiveFrom) > dayKey(a.row.effectiveFrom) ? 1 : 0)
      || a.supplier.localeCompare(b.supplier, "th"));
  }
  // ชื่อร้านที่เคยใช้ในทุกแถวราคา (ทุกชนิด ไม่ซ้ำ เรียงตามชื่อ) ไว้เป็นตัวเลือกของช่องร้าน
  const supplierNames = (prices) => [...new Set((prices ?? []).map(supplierOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));

  // ---------- น้ำหนักตามสูตร ----------
  const PREP_LABEL = "ขั้นเตรียมวัตถุดิบ";
  const stageLabel = (stage) => (Number(stage) === 0 ? PREP_LABEL : `ขั้น ${Number(stage)}`);
  const isWeightMode = (recipe) => (recipe?.items ?? []).length > 0 && recipe.items.every((item) => finite(item?.kg) !== null);
  // น้ำหนักต่อ batch ของทุกบรรทัด (ทั้งสองรูปแบบ) · คืน [{ materialCode, stage, kg, unit }] ตามลำดับในสูตร
  function recipeWeights(recipe) {
    const items = (recipe?.items ?? []).filter((item) => item && typeof item === "object");
    if (isWeightMode(recipe)) {
      return items.map((item) => ({ materialCode: item.materialCode, stage: finite(item.stage) ?? 1, kg: Math.max(0, finite(item.kg) ?? 0), unit: item.unit === "g" ? "g" : "kg" }));
    }
    const total = items.reduce((sum, item) => sum + (finite(item.phr) ?? 0), 0);
    const batchKg = finite(recipe?.batchKg) ?? 0;
    return items.map((item) => ({ materialCode: item.materialCode, stage: Number(item.stage) === 2 ? 2 : 1, kg: total > 0 ? ((finite(item.phr) ?? 0) / total) * batchKg : 0, unit: "kg" }));
  }

  // ---------- ต้นทุนสูตร ----------
  // คืน { batchKg, cost, costPerKg, complete, missing, parts, lines } · ทุกบรรทัดคิดราคาที่มีผลในวัน date · บรรทัดน้ำหนัก 0 = ต้นทุน 0 ไม่นับเป็น "ไม่มีราคา"
  // ราคาขาด (มีน้ำหนักแต่ไม่มีราคา) → ยอดรวมเป็นยอดบางส่วน complete = false · lines เรียงต้นทุนมากไปน้อย (ไม่มีราคาไว้ท้าย) · share = สัดส่วน 0–1 ของต้นทุนรวม (null = ไม่มีราคา)
  //   priced = Map ราคาเคมีของวันนั้นที่คิดไว้แล้ว (pricesAt ของ date) ไม่ใส่ = คิดจาก prices
  function formulaCost(recipe, prices, date, priced = null) {
    if (!(priced instanceof Map)) priced = pricesAt(prices, date, "chem");
    const weights = recipeWeights(recipe);
    const lines = weights.map((line) => {
      const row = priced.get(line.materialCode) ?? null;
      const pricePerKg = row ? Number(row.unitPrice) : null;
      const cost = line.kg > 0 ? (pricePerKg === null ? null : line.kg * pricePerKg) : 0;
      return { ...line, pricePerKg, cost, share: null };
    });
    const missing = [...new Set(lines.filter((line) => line.kg > 0 && line.cost === null).map((line) => line.materialCode))];
    const cost = lines.reduce((sum, line) => sum + (line.cost ?? 0), 0);
    const batchKg = round(isWeightMode(recipe) ? lines.reduce((sum, line) => sum + line.kg, 0) : finite(recipe?.batchKg) ?? 0, 9);
    for (const line of lines) line.share = line.cost !== null && cost > 0 ? line.cost / cost : null;
    const byCost = (a, b) => (a.cost === null) - (b.cost === null) || (b.cost ?? 0) - (a.cost ?? 0) || String(a.materialCode).localeCompare(String(b.materialCode));
    lines.sort(byCost);
    const stages = [...new Set(lines.map((line) => line.stage))].sort((a, b) => a - b);
    const parts = stages.map((stage) => {
      const own = lines.filter((line) => line.stage === stage);
      return { stage, label: stageLabel(stage), kg: round(own.reduce((sum, line) => sum + line.kg, 0), 9), cost: own.reduce((sum, line) => sum + (line.cost ?? 0), 0), lines: own };
    });
    return { batchKg, cost, costPerKg: batchKg > 0 ? cost / batchKg : null, complete: missing.length === 0, missing, parts, lines };
  }

  // ---------- ต้นทุนจริงของล็อตผสม ----------
  // lot = { lotNo, orderId, recipeId, recipeRevision, batches, createdAt, requisitions: [{ id, issuedAt, lines: [{ materialCode, stage, targetKg, actualKg, weighedAt }] }] }
  // จริง = Σ actualKg × ราคาที่มีผลในวันที่ชั่งของบรรทัด (ไม่มีวันชั่ง = วันที่จ่ายของใบเบิก แล้วเป็นวันที่สร้างล็อต) · บรรทัดที่ actualKg ไม่เป็นตัวเลขข้าม
  // สูตร = ต้นทุนสูตรในวันอ้างอิงของล็อต (วันที่ชั่งบรรทัดแรกสุด) × จำนวน batch · recipe = null (หาสูตรไม่เจอ) → formula / diff / diffPct เป็น null
  function lotCost(lot, recipe, prices) {
    let actual = 0;
    let actualKg = 0;
    const missing = new Set();
    let first = null;
    for (const requisition of lot?.requisitions ?? []) {
      for (const line of requisition?.lines ?? []) {
        const kg = finite(line?.actualKg);
        if (kg === null) continue;
        const at = finite(line.weighedAt) ?? finite(requisition.issuedAt) ?? finite(lot.createdAt);
        if (at !== null && (first === null || at < first)) first = at;
        actualKg += kg;
        if (!(kg > 0)) continue;
        const row = at === null ? null : priceAt(prices, line.materialCode, at);
        if (row) actual += kg * Number(row.unitPrice);
        else missing.add(line.materialCode);
      }
    }
    const batches = finite(lot?.batches) ?? 0;
    let formula = null;
    let formulaKg = null;
    let formulaMissing = [];
    if (recipe) {
      const refAt = first ?? finite(lot?.createdAt);
      const planned = formulaCost(recipe, prices, refAt === null ? "" : refAt);
      formula = planned.cost * batches;
      formulaKg = planned.batchKg * batches;
      formulaMissing = planned.missing;
    }
    const all = [...new Set([...missing, ...formulaMissing])];
    const diff = formula === null ? null : actual - formula;
    return { actual, formula, diff, diffPct: diff !== null && formula > 0 ? (diff / formula) * 100 : null, actualKg, formulaKg, complete: all.length === 0, missing: all };
  }

  // ---------- ค่าแรง (เฟส 2): อัตราบาท/ชม. ต่อแผนก + เวลามาตรฐานของ RB ต่อรหัสสินค้า ----------
  // อัตรา: { id, departmentCode, ratePerHour, effectiveFrom, note, createdAt, createdBy } · เวลามาตรฐาน: { id, productCode, effectiveFrom, steps: [{ step, minutes, workers }], note, createdAt, createdBy }
  //   ทั้งสองเพิ่มอย่างเดียว (แก้ = แถวใหม่) · ค่าที่ใช้ในวัน D = แถวที่ effectiveFrom ล่าสุดที่ไม่เกิน D ซ้ำวันใช้ createdAt ใหม่สุด (กติกาเดียวกับราคา)
  //   minutes = นาทีต่อ 1 ชุดผสม (โม่) ของขั้นนั้น · workers = จำนวนคนของขั้นนั้น · ค่าแรงของขั้น = minutes ÷ 60 × workers × อัตราของแผนก RB
  // ใครทำอะไร (ฐานข้อมูลบังคับ RF_FORBIDDEN): อัตราค่าแรง อ่าน + แก้ = ผู้เห็นต้นทุน · เวลามาตรฐาน อ่าน = ผู้เห็นต้นทุน + แผนก RB ทุกบทบาท · แก้ = ผู้เห็นต้นทุน + หัวหน้าแผนก RB
  const RB_DEPT = "RB";
  const LABOUR_DEPTS = Object.freeze(["RB", "GR", "PT", "BG", "PK"]);
  const RB_HEAD_ROLES = Object.freeze(["department_manager", "assistant_department_manager"]);
  const canEditRates = (employee) => canSeeCost(employee);
  const canSeeStandards = (employee) => canSeeCost(employee) || (Boolean(employee) && deptCodeOf(employee) === RB_DEPT);
  const canEditStandards = (employee) => canSeeCost(employee) || (Boolean(employee) && deptCodeOf(employee) === RB_DEPT && RB_HEAD_ROLES.includes(roleCodeOf(employee)));
  // 7 ขั้นตามลำดับงาน (ตรงกับ private.rf_standard_steps): สถานีผสมแยก 4 ส่วน แล้วฉีดขึ้นรูป อบ ส่งมอบและบรรจุ
  const STATIONS = Object.freeze([
    Object.freeze({ id: "mixing", label: "ผสมยาง" }), Object.freeze({ id: "extrusion", label: "ฉีดขึ้นรูป" }),
    Object.freeze({ id: "curing", label: "อบ HCM" }), Object.freeze({ id: "finishing", label: "ส่งมอบและบรรจุ" }),
  ]);
  const STEPS = Object.freeze([
    { id: "prep", label: "ผสม · ขั้นเตรียมวัตถุดิบ", station: "mixing" }, { id: "mix1", label: "ผสม · ขั้น 1", station: "mixing" },
    { id: "mix2", label: "ผสม · ขั้น 2", station: "mixing" }, { id: "mix3", label: "ผสม · ขั้น 3", station: "mixing" },
    { id: "extrusion", label: "ฉีดขึ้นรูป", station: "extrusion" }, { id: "curing", label: "อบ HCM", station: "curing" },
    { id: "finishing", label: "ส่งมอบและบรรจุ", station: "finishing" },
  ].map((step) => Object.freeze(step)));
  const stepLabel = (id) => STEPS.find((step) => step.id === id)?.label ?? String(id);
  // นาที: ตัดเลข 0 ท้าย ไม่เกิน 2 ทศนิยม
  const fmtMinutes = (value) => { const number = finite(value); return number === null ? "-" : number.toLocaleString("th-TH", { maximumFractionDigits: 2 }); };
  // แถวที่มีผลในวัน date จากแถวที่ผ่าน match (กติกา effectiveFrom / createdAt เดียวกับ priceAt)
  function effectiveRow(rows, date, match) {
    const day = dayKey(date);
    if (!day) return null;
    let best = null;
    for (const row of rows ?? []) {
      if (!row || !match(row)) continue;
      const from = dayKey(row.effectiveFrom);
      if (!from || from > day) continue;
      const bestFrom = best ? dayKey(best.effectiveFrom) : "";
      if (!best || from > bestFrom || (from === bestFrom && (Number(row.createdAt) || 0) >= (Number(best.createdAt) || 0))) best = row;
    }
    return best;
  }
  const newestFirst = (a, b) => (dayKey(b.effectiveFrom) < dayKey(a.effectiveFrom) ? -1 : dayKey(b.effectiveFrom) > dayKey(a.effectiveFrom) ? 1 : (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  const validRate = (row) => finite(row.ratePerHour) !== null && Number(row.ratePerHour) > 0;
  const rateAt = (rates, departmentCode, date) => effectiveRow(rates, date, (row) => row.departmentCode === departmentCode && validRate(row));
  const rateHistory = (rates, departmentCode) => (rates ?? []).filter((row) => row.departmentCode === departmentCode).sort(newestFirst);
  const standardAt = (standards, productCode, date) => (productCode ? effectiveRow(standards, date, (row) => row.productCode === productCode && Array.isArray(row.steps)) : null);
  const standardHistory = (standards, productCode) => (standards ?? []).filter((row) => row.productCode === productCode).sort(newestFirst);
  // ค่าของแต่ละขั้นจากแถวเวลามาตรฐาน (ขั้นที่ไม่มีในแถว = 0 นาที 0 คน) ตามลำดับ STEPS
  const standardSteps = (standard) => STEPS.map((step) => {
    const row = (standard?.steps ?? []).find((entry) => entry?.step === step.id);
    return { step: step.id, label: step.label, station: step.station, minutes: Math.max(0, finite(row?.minutes) ?? 0), workers: Math.max(0, finite(row?.workers) ?? 0) };
  });
  const standardMinutes = (standard) => round(standardSteps(standard).reduce((sum, step) => sum + step.minutes, 0), 6);
  // ค่าแรงต่อชุดผสมของสูตรในวัน date · batchKg = น้ำหนักต่อชุดผสม (จาก formulaCost) ใช้หาค่าแรงต่อ kg
  // คืน { productCode, standard, rate, ratePerHour, steps, stations, minutes, manHours, cost, costPerKg, complete, reason }
  //   reason: "" (ครบ) · "noProduct" (สูตรไม่มีรหัสสินค้า) · "noStandard" (สินค้ายังไม่มีเวลามาตรฐานที่มีผลในวันนั้น) · "noRate" (ยังไม่มีอัตราค่าแรงของ RB ที่มีผล)
  //   ไม่ครบ = cost / costPerKg เป็น null (ไม่เดาเป็น 0) · เวลาและชั่วโมงคนยังคำนวณได้เมื่อมีเวลามาตรฐาน (แผนก RB เห็นเวลาโดยไม่มีอัตรา)
  function labourCost(recipe, standards, rates, date, batchKg) {
    const productCode = String(recipe?.productCode ?? "").trim();
    const standard = standardAt(standards, productCode, date);
    const rate = rateAt(rates, RB_DEPT, date);
    const ratePerHour = rate ? Number(rate.ratePerHour) : null;
    const steps = standardSteps(standard).map((step) => {
      const manHours = (step.minutes / 60) * step.workers;
      return { ...step, manHours, cost: standard && ratePerHour !== null ? manHours * ratePerHour : null };
    });
    const stations = STATIONS.map((station) => {
      const own = steps.filter((step) => step.station === station.id);
      return { station: station.id, label: station.label, minutes: round(own.reduce((sum, step) => sum + step.minutes, 0), 6), manHours: own.reduce((sum, step) => sum + step.manHours, 0), cost: standard && ratePerHour !== null ? own.reduce((sum, step) => sum + (step.cost ?? 0), 0) : null };
    });
    const reason = !productCode ? "noProduct" : !standard ? "noStandard" : ratePerHour === null ? "noRate" : "";
    const cost = reason ? null : steps.reduce((sum, step) => sum + (step.cost ?? 0), 0);
    const kg = finite(batchKg);
    return {
      productCode, standard, rate, ratePerHour, steps, stations,
      minutes: round(steps.reduce((sum, step) => sum + step.minutes, 0), 6), manHours: steps.reduce((sum, step) => sum + step.manHours, 0),
      cost, costPerKg: cost !== null && kg !== null && kg > 0 ? cost / kg : null, complete: reason === "", reason,
    };
  }

  // ---------- ต้นทุนต่อชิ้น (เฟส 3): ค่าแรงแผนก GR / PT / BG / PK + ของซื้อในบรรทัด BOM ของชิ้นนั้นเอง (ยังไม่รวมชิ้นที่ผลิตเองข้างใต้และคอมปาวด์ยาง) ----------
  // เวลามาตรฐาน = เป้าชิ้น/ชม. ที่หัวหน้าแผนกตั้งใน "ตั้งค่าขั้นตอนและเป้า" (bom_gr_config.targets { itemCode, stepCode, perHour, people })
  // ค่าแรงของขั้นต่อชิ้น = อัตราของแผนก (บาท/ชม. ที่มีผลในวันนั้น) × จำนวนคน ÷ เป้าชิ้น/ชม. · นาทีต่อชิ้น = 60 ÷ เป้า · ชั่วโมงคนต่อชิ้น = จำนวนคน ÷ เป้า
  // ของซื้อ = ราคา kind "part" ที่มีผลในวันนั้น × ปริมาณต่อชิ้น (lineFactor: qty ของบรรทัด BOM · เผื่อเสียนับเฉพาะเมื่อ COUNT_SCRAP_ALLOWANCE)
  // เจ้าของสั่ง (เฟส 4): ของเสีย/เศษไม่เป็นต้นทุนของชิ้นดี จึงไม่บวก % เผื่อเสีย (scrapPct) ของบรรทัด BOM · ตั้ง true = กลับไปคิด qty × (1 + scrapPct ÷ 100) ทั้งต้นทุนต่อชิ้นและต้นทุนรวม
  const COUNT_SCRAP_ALLOWANCE = false;
  const lineFactor = (line) => (finite(line?.qty) ?? 0) * (COUNT_SCRAP_ALLOWANCE ? 1 + (finite(line?.scrapPct) ?? 0) / 100 : 1);
  const STEP_DEPTS = Object.freeze(["GR", "PT", "BG", "PK"]);
  const MADE_SKIP_KINDS = Object.freeze(["PURCHASED", "CP", "RB"]);
  // ชิ้นที่มีหน้าต้นทุนต่อชิ้น: ชิ้นที่ผลิตเองในแผนกที่มีเป้า (ไม่ใช่ของซื้อ สูตรยาง หรือเส้นยางที่คิดค่าแรงต่อชุดผสมที่ต้นทุนสูตร)
  const hasItemCost = (item) => Boolean(item) && !MADE_SKIP_KINDS.includes(item.kind);
  // จำนวนคนของเป้า: จำนวนเต็ม 1–50 · ไม่มี/ผิด = 1 (ตรงกับ bom-rules grPeople และฐานข้อมูล)
  const peopleOf = (value) => { const n = Number(value); return Number.isInteger(n) && n >= 1 && n <= 50 ? n : 1; };
  const configDeptOf = (config) => String(config?.dept ?? "GR").toUpperCase();
  // เป้าของชิ้นหนึ่งจากตั้งค่าของทุกแผนก (configs = [{ dept, steps, targets }] หรือ { GR: config, ... }) เรียงตามแผนก GR → PT → BG → PK แล้วตามลำดับขั้นในตั้งค่า
  // คืน [{ dept, stepCode, stepName, seq, perHour, people }] · เป้าที่ไม่ใช่ตัวเลขบวกข้าม · ขั้นที่ไม่ใช้แล้ว (active false) ยังนับถ้ายังมีเป้า (หัวหน้าลบเป้าเพื่อหยุด)
  // เป้าทุกชิ้นที่ผ่าน match(itemCode): Map รหัสชิ้น → เป้าเรียงแล้ว (ผ่านตั้งค่ารอบเดียว · roll-up ทั้งทะเบียนใช้ตัวนี้แทนการเรียก deptTargetsOf ทีละชิ้น)
  function deptTargetIndex(configs, match = () => true) {
    const list = Array.isArray(configs) ? configs : Object.entries(configs ?? {}).map(([dept, config]) => ({ ...config, dept: config?.dept ?? dept }));
    const out = new Map();
    for (const config of list) {
      const dept = configDeptOf(config);
      const steps = Array.isArray(config?.steps) ? config.steps : [];
      for (const target of Array.isArray(config?.targets) ? config.targets : []) {
        if (!target || !match(target.itemCode)) continue;
        const perHour = finite(target.perHour);
        if (perHour === null || perHour <= 0) continue;
        const index = steps.findIndex((step) => step?.code === target.stepCode);
        const step = index >= 0 ? steps[index] : null;
        if (!out.has(target.itemCode)) out.set(target.itemCode, []);
        out.get(target.itemCode).push({ dept, stepCode: String(target.stepCode ?? ""), stepName: String(step?.name ?? target.stepCode ?? ""), seq: finite(step?.seq) ?? (index >= 0 ? index + 1 : 1000), perHour, people: peopleOf(target.people) });
      }
    }
    const deptRank = (dept) => (STEP_DEPTS.includes(dept) ? STEP_DEPTS.indexOf(dept) : STEP_DEPTS.length);
    for (const rows of out.values()) rows.sort((a, b) => deptRank(a.dept) - deptRank(b.dept) || a.seq - b.seq || a.stepCode.localeCompare(b.stepCode));
    return out;
  }
  const deptTargetsOf = (configs, itemCode) => deptTargetIndex(configs, (code) => code === itemCode).get(itemCode) ?? [];
  // ต้นทุนที่เพิ่มที่ชิ้นนี้ ต่อ 1 หน่วยของชิ้น ณ วัน date (ไม่ roll-up ลูกที่ผลิตเอง: เฟส 4)
  // item = ชิ้นงาน BOM { code, name, kind, ownerDept, uom } · bom = BOM ที่อนุมัติของชิ้นนี้ (หรือ null) · itemOf(code) → ชิ้นงาน | null
  // configs = ตั้งค่าขั้นตอนและเป้าของ GR / PT / BG / PK · prices = แถวราคา (ใช้เฉพาะ kind part) · rates = อัตราค่าแรงต่อแผนก
  // ค่าที่ไม่รู้ = null ไม่เดาเป็น 0 · ยอดรวมนับเฉพาะส่วนที่รู้ partial = มีส่วนที่ยังคิดไม่ได้ (หน้าแสดง "≥")
  // targets = เป้าของชิ้นนี้ที่หาไว้แล้ว (deptTargetIndex) · partPrices = Map ราคาของซื้อของวันนั้นที่คิดไว้แล้ว (pricesAt) · ไม่ใส่ = คิดจาก configs / prices
  function itemCost(item, { bom = null, itemOf = () => null, configs = [], prices = [], rates = [], date, targets = null, partPrices = null } = {}) {
    const itemCode = String(item?.code ?? "");
    const day = dayKey(date);
    const steps = (Array.isArray(targets) ? targets : deptTargetsOf(configs, itemCode)).map((target) => {
      const rate = rateAt(rates, target.dept, day);
      const ratePerHour = rate ? Number(rate.ratePerHour) : null;
      return {
        dept: target.dept, stepCode: target.stepCode, stepName: target.stepName, perHour: target.perHour, people: target.people,
        minutes: 60 / target.perHour, manHours: target.people / target.perHour, ratePerHour, cost: ratePerHour === null ? null : (ratePerHour * target.people) / target.perHour,
      };
    });
    const deptCodes = [...new Set(steps.map((step) => step.dept))];
    const depts = deptCodes.map((dept) => {
      const own = steps.filter((step) => step.dept === dept);
      const ratePerHour = own[0].ratePerHour;
      return { dept, minutes: own.reduce((sum, step) => sum + step.minutes, 0), manHours: own.reduce((sum, step) => sum + step.manHours, 0), ratePerHour, cost: ratePerHour === null ? null : own.reduce((sum, step) => sum + step.cost, 0) };
    });
    const reasons = [];
    const owner = String(item?.ownerDept ?? "").toUpperCase();
    if (STEP_DEPTS.includes(owner) && !deptCodes.includes(owner)) reasons.push({ dept: owner, reason: "noTarget" });
    for (const row of depts) if (row.ratePerHour === null) reasons.push({ dept: row.dept, reason: "noRate" });
    const labour = {
      steps, depts,
      minutes: steps.reduce((sum, step) => sum + step.minutes, 0), manHours: steps.reduce((sum, step) => sum + step.manHours, 0),
      cost: steps.reduce((sum, step) => sum + (step.cost ?? 0), 0), complete: reasons.length === 0, reasons,
    };
    const priced = partPrices instanceof Map ? partPrices : pricesAt(prices, day, "part");
    const lines = [];
    const made = [];
    for (const line of Array.isArray(bom?.lines) ? bom.lines : []) {
      const childCode = String(line?.childCode ?? "");
      const child = itemOf(childCode) ?? null;
      const scrapPct = finite(line?.scrapPct) ?? 0;
      const factor = lineFactor(line);
      if (child?.kind === "PURCHASED") {
        const row = priced.get(childCode) ?? null;
        const unitPrice = row ? Number(row.unitPrice) : null;
        lines.push({ childCode, name: String(child.name ?? ""), uom: String(line?.uom ?? child.uom ?? ""), qty: finite(line?.qty) ?? 0, scrapPct, factor, unitPrice, cost: unitPrice === null ? null : factor * unitPrice });
      } else {
        made.push({ childCode, name: String(child?.name ?? ""), kind: child?.kind ?? null, factor });
      }
    }
    const missing = [...new Set(lines.filter((line) => line.cost === null && line.factor > 0).map((line) => line.childCode))];
    const materials = { lines, cost: lines.reduce((sum, line) => sum + (line.cost ?? 0), 0), complete: missing.length === 0, missing };
    return { itemCode, labour, materials, made, own: labour.cost + materials.cost, partial: !labour.complete || !materials.complete };
  }
  // เป้าชิ้น/ชม. และปริมาณต่อชิ้น: ตัดเลข 0 ท้าย · ปริมาณเล็กมาก (เช่น 0.0036 kg) ต้องเห็นได้ จึงถึง 6 ทศนิยม
  const fmtPerHour = (value) => { const number = finite(value); return number === null ? "-" : number.toLocaleString("th-TH", { maximumFractionDigits: 2 }); };
  const fmtQtyPer = (value) => { const number = finite(value); return number === null ? "-" : number.toLocaleString("th-TH", { maximumFractionDigits: 6 }); };

  // ---------- ต้นทุนรวมต่อชิ้น (เฟส 4): roll-up ทั้งโครงสร้าง RB → GR → PT → BG → PK แยกวัตถุดิบ / ค่าแรงต่อแผนก + มาตรฐานเทียบจริงรายใบสั่งผลิต ----------
  // เจ้าของสั่ง: ไม่รวมของเสีย/เศษ (ไม่กระจายต้นทุนของเสียให้ชิ้นดี) · ไม่มีราคาขาย/กำไร · ไม่มีค่าโสหุ้ย (ไฟ ค่าเสื่อม แม่พิมพ์) · บรรจุภัณฑ์ = ของซื้อของชิ้นที่ PK เป็นเจ้าของ (วัตถุดิบของแถว PK)
  // ชิ้นที่มีต้นทุนรวม: ทุกชิ้นที่ผลิตเอง รวมเส้นยาง RB (ไม่ใช่ของซื้อหรือสูตรยาง)
  const ROLLUP_SKIP_KINDS = Object.freeze(["PURCHASED", "CP"]);
  const hasRollup = (item) => Boolean(item) && !ROLLUP_SKIP_KINDS.includes(item.kind);
  // ชนิดที่ต้องมี BOM (ตรงกับ NEEDS_BOM_KINDS ของ bom-rules: ผลิตเองยกเว้น SUBPART และ RB) · คัดลอกไว้เพราะไฟล์นี้ไม่พึ่งโมดูลอื่น เทสต์เทียบสองรายการให้ตรงกัน
  const NEEDS_BOM_KINDS = Object.freeze(["FG", "SE", "PT", "BG"]);
  // ใบสั่งผลิตที่ต้นทุนจริงสูงกว่ามาตรฐานเกินกี่ % จึงขึ้นป้ายเตือน
  const ORDER_FLAG_PCT = 10;
  const deptRankOf = (dept) => (LABOUR_DEPTS.includes(dept) ? LABOUR_DEPTS.indexOf(dept) : LABOUR_DEPTS.length);
  const byRoute = (a, b) => deptRankOf(a) - deptRankOf(b) || String(a).localeCompare(String(b));
  const upper = (value) => String(value ?? "").trim().toUpperCase();

  // เส้นยาง (RB) ต่อ 1 หน่วย (เส้น / ม้วน): kg ต่อหน่วย = บรรทัดแรกของ BOM ที่อนุมัติที่หน่วยเป็น kg หรือ g (g ÷ 1000) → หน่วยของเส้นยางเป็น kg = 1 → rubber.kgPerRoll → weightG ÷ 1000
  //   (ไม่บวกเผื่อเสีย · ต่างจาก rbJobKg ของ bom-actions ที่ดูเฉพาะบรรทัดแรกของ BOM) · ไม่รู้ = null
  function rbKgPerUnit(item, bom = null) {
    for (const line of Array.isArray(bom?.lines) ? bom.lines : []) {
      const per = { kg: 1, g: 0.001 }[line?.uom];
      const qty = lineFactor(line);
      if (per && qty > 0) return qty * per;
    }
    if (item?.uom === "kg") return 1;
    const roll = finite(item?.rubber?.kgPerRoll);
    if (roll !== null && roll > 0) return roll;
    const grams = finite(item?.weightG);
    return grams !== null && grams > 0 ? grams / 1000 : null;
  }
  // สูตรยาง (คอมปาวด์) ของเส้นยาง: rubber.compound หรือรหัสของบรรทัด CP ใน BOM ที่อนุมัติ · ไม่มี = ""
  function rbCompoundOf(item, bom = null, itemOf = () => null) {
    const own = String(item?.rubber?.compound ?? "").trim();
    if (own) return own;
    const line = (Array.isArray(bom?.lines) ? bom.lines : []).find((row) => itemOf(String(row?.childCode ?? ""))?.kind === "CP");
    return line ? String(line.childCode) : "";
  }
  // ต้นทุนของคอมปาวด์ต่อ 1 หน่วยของเส้นยาง ณ วัน date: วัตถุดิบ = kg × ต้นทุนสูตรต่อ kg (formulaCost) · ค่าแรง = kg × ค่าแรงต่อ kg ของสูตร (labourCost · เวลามาตรฐานของ RB) ทั้งคู่เป็นของแผนก RB
  // สูตร = revision ที่ใช้งาน (currentRevision) ของสูตรที่คอมปาวด์ผูกไว้ (compounds[].recipeId) · ไม่รู้ = null ไม่เดาเป็น 0 · missing บอกสิ่งที่ขาดพร้อมที่แก้
  // chemPrices = Map ราคาเคมีของวันนั้นที่คิดไว้แล้ว (pricesAt) ไม่ใส่ = คิดจาก prices
  // คืน { itemCode, compound, recipeId, recipe, kgPerUnit, formula, labourDetail, material, labour, partial, missing }
  function rbUnitCost(item, { bom = null, itemOf = () => null, compounds = [], recipes = [], prices = [], standards = [], rates = [], date, chemPrices = null } = {}) {
    const itemCode = String(item?.code ?? "");
    const day = dayKey(date);
    const missing = [];
    const compound = rbCompoundOf(item, bom, itemOf);
    let recipeId = "";
    let recipe = null;
    if (!compound) missing.push({ type: "noCompound", code: itemCode });
    else {
      recipeId = String((compounds ?? []).find((row) => row?.code === compound)?.recipeId ?? "").trim();
      if (!recipeId) missing.push({ type: "noRecipeLink", code: itemCode, compound });
      else {
        recipe = currentRevision(recipes, recipeId);
        if (!recipe) missing.push({ type: "recipeNotFound", code: itemCode, compound, recipeId });
      }
    }
    const kgPerUnit = rbKgPerUnit(item, bom);
    if (kgPerUnit === null) missing.push({ type: "noKg", code: itemCode });
    let formula = null;
    let labourDetail = null;
    let material = null;
    let labour = null;
    if (recipe) {
      formula = formulaCost(recipe, prices, day, chemPrices);
      for (const code of formula.missing) missing.push({ type: "chemPrice", code, recipeId });
      if (formula.costPerKg === null) missing.push({ type: "recipeEmpty", recipeId });
      labourDetail = labourCost(recipe, standards, rates, day, formula.batchKg);
      if (labourDetail.reason === "noProduct") missing.push({ type: "noProduct", recipeId });
      else if (labourDetail.reason === "noStandard") missing.push({ type: "noStandard", recipeId, productCode: labourDetail.productCode });
      else if (labourDetail.reason === "noRate") missing.push({ type: "noRate", dept: RB_DEPT });
      if (kgPerUnit !== null) {
        material = formula.costPerKg === null ? null : kgPerUnit * formula.costPerKg;
        labour = labourDetail.costPerKg === null ? null : kgPerUnit * labourDetail.costPerKg;
      }
    }
    return { itemCode, compound, recipeId, recipe, kgPerUnit, formula, labourDetail, material, labour, partial: missing.length > 0, missing };
  }

  // รายการที่ขาดไม่ซ้ำกัน (ชนิด + ตัวที่ต้องแก้)
  const MISSING_KEY = Object.freeze({
    chemPrice: (row) => row.code, partPrice: (row) => row.code, noRate: (row) => row.dept, noTarget: (row) => `${row.code}|${row.dept}`, noBom: (row) => row.code,
    noCompound: (row) => row.code, noRecipeLink: (row) => row.compound, recipeNotFound: (row) => row.recipeId, noKg: (row) => row.code, recipeEmpty: (row) => row.recipeId,
    noProduct: (row) => row.recipeId, noStandard: (row) => row.productCode, cycle: (row) => row.code, unknownItem: (row) => row.code,
  });
  function uniqueMissing(rows) {
    const seen = new Set();
    return rows.filter((row) => {
      const key = `${row.type}|${(MISSING_KEY[row.type] ?? ((entry) => JSON.stringify(entry)))(row)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  const MISSING_TYPES = Object.freeze(Object.keys(MISSING_KEY));

  // ต้นทุนรวมของชิ้นหนึ่งต่อ 1 หน่วย ณ วัน date: ต้นทุนที่ชิ้นนี้ (itemCost: ค่าแรงแผนกจากเป้า + ของซื้อในบรรทัด BOM · เส้นยางเพิ่มคอมปาวด์ด้วย rbUnitCost)
  //   + Σ ต้นทุนรวมของลูกที่ผลิตเอง × ปริมาณในบรรทัด (ซ้อนลงไปตาม BOM ที่อนุมัติ) · สูตรยาง (CP) ใต้เส้นยางคิดในคอมปาวด์ ไม่เป็นลูก · ของซื้อเป็นปลายทางที่คิดในชิ้นที่ใช้
  // inputs = { itemOf(code), bomOf(code) → BOM ที่อนุมัติ | null, configs, prices, rates, standards, compounds, recipes, date, memo (Map ใช้ร่วมระหว่างหลายชิ้น: จำผลต่อรหัส + วัน
  //   และราคาต่อวัน / เป้าทุกชิ้นที่คิดครั้งเดียว · ใช้ร่วมได้เฉพาะชุด configs / prices เดียวกัน) }
  // แผนก: ค่าแรงเป็นของแผนกของขั้น · วัตถุดิบ (ของซื้อ) เป็นของแผนกเจ้าของชิ้นที่ใช้ (ไม่มี = แผนกแรกที่มีค่าแรงของชิ้นนั้น) · เส้นยางทั้งหมดเป็นของ RB
  // คืน { itemCode, item, total, material, labour, partial, depts, nodes, missing, own, rb }
  //   depts = [{ dept, material, labour, total, partial, materialPartial, labourPartial }] เรียง RB GR PT BG PK แล้วแผนกอื่น
  //   nodes = ชิ้นที่ผลิตเองทั้งโครงสร้าง (ลำดับตาม BOM ชิ้นนี้ก่อน) [{ code, name, kind, uom, dept, depth, qty (ต่อ 1 หน่วยของชิ้นนี้), labour, material (ส่วนของชิ้นนั้นต่อ 1 หน่วยของชิ้นนี้ · ของซื้อรวมอยู่ใน material ของชิ้นที่ใช้), partial, kgPerUnit, compoundMaterial,
  //     steps: [{ dept, stepCode, cost }] ค่าแรงมาตรฐานของแต่ละขั้นที่มีเป้า ต่อ 1 หน่วยของชิ้นนั้นเอง (ไม่คูณ qty · cost null = ไม่มีอัตรา) }] · Σ (labour + material) ของ nodes = total
  //   ยอดนับเฉพาะส่วนที่รู้ · partial = มีรายการใน missing (หน้าแสดง "≥") · โครงสร้างวนกลับ = ตัดที่ลูกนั้น (missing cycle)
  function itemRollup(code, inputs = {}) {
    const { itemOf = () => null, bomOf = () => null, configs = [], prices = [], rates = [], standards = [], compounds = [], recipes = [], date } = inputs;
    const day = dayKey(date);
    const memo = inputs.memo instanceof Map ? inputs.memo : new Map();
    const blankDept = () => ({ material: 0, labour: 0, materialPartial: false, labourPartial: false });
    // คิดครั้งเดียวต่อ memo (ทะเบียนใหญ่มีหลายพันชิ้น): ราคาของซื้อ / เคมีของวันนั้น · เป้าของทุกชิ้น · คีย์ขึ้นต้น \u0000 ไม่ชนรหัสชิ้น
    const shared = (key, make) => { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); };
    const partPrices = shared(`\u0000part|${day}`, () => pricesAt(prices, day, "part"));
    const chemPrices = shared(`\u0000chem|${day}`, () => pricesAt(prices, day, "chem"));
    const targetIndex = shared("\u0000targets", () => deptTargetIndex(configs));
    function visit(itemCode, stack) {
      const key = `${itemCode}|${day}`;
      if (memo.has(key)) return memo.get(key);
      const item = itemOf(itemCode) ?? null;
      const depts = new Map();
      const deptOf = (dept) => { if (!depts.has(dept)) depts.set(dept, blankDept()); return depts.get(dept); };
      const missing = [];
      const nodes = [];
      let own = null;
      let rb = null;
      if (!item) {
        missing.push({ type: "unknownItem", code: itemCode });
        nodes.push({ code: itemCode, name: "", kind: null, uom: "", dept: "", depth: 0, qty: 1, labour: 0, material: 0, partial: true, kgPerUnit: null, compoundMaterial: null, steps: [] });
      } else if (hasRollup(item)) {
        const bom = bomOf(itemCode) ?? null;
        own = itemCost(item, { bom, itemOf, configs, prices, rates, date: day, targets: targetIndex.get(itemCode) ?? [], partPrices });
        for (const row of own.labour.reasons) missing.push(row.reason === "noTarget" ? { type: "noTarget", code: itemCode, dept: row.dept } : { type: "noRate", dept: row.dept });
        for (const child of own.materials.missing) missing.push({ type: "partPrice", code: child, consumer: itemCode });
        if (!bom && NEEDS_BOM_KINDS.includes(item.kind)) missing.push({ type: "noBom", code: itemCode });
        for (const row of own.labour.depts) {
          const entry = deptOf(row.dept);
          entry.labour += row.cost ?? 0;
          if (row.cost === null) entry.labourPartial = true;
        }
        for (const row of own.labour.reasons.filter((reason) => reason.reason === "noTarget")) deptOf(row.dept).labourPartial = true;
        const isRb = item.kind === "RB";
        const materialDept = isRb ? RB_DEPT : upper(item.ownerDept) || own.labour.depts[0]?.dept || "";
        let material = own.materials.cost;
        let labour = own.labour.cost;
        if (own.materials.lines.length || !own.materials.complete) {
          const entry = deptOf(materialDept);
          entry.material += own.materials.cost;
          if (!own.materials.complete) entry.materialPartial = true;
        }
        if (isRb) {
          rb = rbUnitCost(item, { bom, itemOf, compounds, recipes, prices, standards, rates, date: day, chemPrices });
          missing.push(...rb.missing);
          const entry = deptOf(RB_DEPT);
          entry.material += rb.material ?? 0;
          entry.labour += rb.labour ?? 0;
          if (rb.material === null || rb.missing.some((row) => row.type === "chemPrice")) entry.materialPartial = true;
          if (rb.labour === null) entry.labourPartial = true;
          material += rb.material ?? 0;
          labour += rb.labour ?? 0;
        }
        if (missing.some((row) => row.type === "noBom")) deptOf(materialDept).materialPartial = true;
        const self = { code: itemCode, name: String(item.name ?? ""), kind: item.kind ?? null, uom: String(item.uom ?? ""), dept: materialDept, depth: 0, qty: 1, labour, material, partial: missing.length > 0, kgPerUnit: rb ? rb.kgPerUnit : null, compoundMaterial: rb ? rb.material : null,
          steps: own.labour.steps.map((step) => ({ dept: step.dept, stepCode: step.stepCode, cost: step.cost })) };
        nodes.push(self);
        const inner = new Set([...stack, itemCode]);
        for (const child of own.made) {
          if (child.kind === "CP") continue; // สูตรยางคิดในคอมปาวด์ของเส้นยาง
          if (inner.has(child.childCode)) { missing.push({ type: "cycle", code: child.childCode }); continue; }
          const sub = visit(child.childCode, inner);
          const f = child.factor;
          for (const [dept, row] of sub.deptRows) {
            const entry = deptOf(dept);
            entry.material += row.material * f;
            entry.labour += row.labour * f;
            entry.materialPartial ||= row.materialPartial;
            entry.labourPartial ||= row.labourPartial;
          }
          for (const node of sub.nodes) nodes.push({ ...node, depth: node.depth + 1, qty: node.qty * f, labour: node.labour * f, material: node.material * f, compoundMaterial: node.compoundMaterial === null ? null : node.compoundMaterial * f });
          missing.push(...sub.missing);
        }
      }
      const result = { deptRows: depts, nodes, missing: uniqueMissing(missing), own, rb, item };
      if (!stack.size || !result.missing.some((row) => row.type === "cycle")) memo.set(key, result);
      return result;
    }
    const out = visit(String(code ?? ""), new Set());
    const depts = [...out.deptRows].sort(([a], [b]) => byRoute(a, b)).map(([dept, row]) => ({
      dept, material: row.material, labour: row.labour, total: row.material + row.labour, partial: row.materialPartial || row.labourPartial, materialPartial: row.materialPartial, labourPartial: row.labourPartial,
    }));
    const material = depts.reduce((sum, row) => sum + row.material, 0);
    const labour = depts.reduce((sum, row) => sum + row.labour, 0);
    return { itemCode: String(code ?? ""), item: out.item, total: material + labour, material, labour, partial: out.missing.length > 0, depts, nodes: out.nodes, missing: out.missing, own: out.own, rb: out.rb };
  }

  // ใบสั่งผลิตของชิ้นหนึ่ง (ไม่นับใบร่าง): สินค้าสำเร็จรูป = ใบที่มีรหัสนี้ในรายการสินค้า · ชิ้นอื่น = ใบที่มีงานของรหัสนี้ · คืน [{ order, qty }] ใหม่ก่อน
  //   qty = จำนวนสั่งของรหัสนี้ในใบ (ชิ้นอื่น = Σ จำนวนแผนของงานรหัสนี้)
  function ordersOfItem(item, orders = [], jobs = []) {
    const code = String(item?.code ?? "");
    const isFg = item?.kind === "FG";
    const out = [];
    for (const order of orders ?? []) {
      if (!order || order.status === "draft") continue;
      let qty = 0;
      let has = false;
      if (isFg) {
        for (const line of order.items ?? []) if (line?.fgCode === code) { has = true; qty += finite(line.qty) ?? 0; }
      } else {
        for (const job of jobs ?? []) if (job?.orderId === order.id && job.itemCode === code) { has = true; qty += finite(job.qtyPlanned) ?? 0; }
      }
      if (has) out.push({ order, qty });
    }
    return out.sort((a, b) => (Number(b.order.orderedAt) || 0) - (Number(a.order.orderedAt) || 0) || String(b.order.id).localeCompare(String(a.order.id)));
  }

  // มาตรฐานเทียบจริงรายใบสั่งผลิต ต่อ 1 หน่วยของชิ้น (rollup = itemRollup ของชิ้นนั้น · มาตรฐาน = ยอดของ rollup ทุกใบ)
  // จริงต่อแผนก:
  //   GR / PT / BG / PK = ผลรายวันที่ใช้อยู่ (status active) ของงานในใบนั้นของชิ้นในโครงสร้าง: ต่อรหัสชิ้น × ขั้น Σ (ชั่วโมง × จำนวนคน × อัตราของแผนกที่มีผลในวันทำงาน) ÷ Σ (ดี + เสีย)
  //     (ชิ้นที่ทำทั้งหมด ไม่ใช่ชิ้นดีอย่างเดียว · ไม่กระจายของเสีย) × ปริมาณต่อหน่วยของรหัสนั้น รวมทุกขั้น + วัตถุดิบตามมาตรฐาน
  //     คิดตามขั้นที่มีเป้าในโครงสร้าง (nodes[].steps): ขั้นที่ไม่มีผลที่ใช้ได้ (ไม่มีผล / ไม่มีชิ้น / ไม่มีอัตราในวันทำงาน) = ค่าแรงมาตรฐานของขั้นนั้น และแผนกเป็น estimated (ไม่เดาเป็น 0)
  //     ขั้นที่มีผลแต่ไม่มีเป้า = คิดจากผลเมื่อใช้ได้ ข้ามเมื่อไม่มีชิ้นหรือไม่มีอัตรา · ไม่มีผลที่ใช้ได้เลย = null (ใช้มาตรฐานแทนในยอดรวม · นับใน estimatedDepts)
  //     มาตรฐานของขั้นที่ไม่มีอัตรา (cost null) และไม่มีผล = partial (มาตรฐานก็ยังไม่รวมขั้นนั้น)
  //   RB = วัตถุดิบยางจากล็อตผสมของ WO ที่งาน RB ของใบนั้นผูกไว้ (lot.orderId = externalRef.woId): Σ (kg ที่ชั่ง × ราคาที่มีผลวันที่ชั่ง) ÷ Σ kg ที่ชั่ง = บาท/kg จริง × kg ต่อหน่วยตามมาตรฐาน
  //     ค่าแรง RB ไม่มีบันทึกจริง = ใช้มาตรฐาน (labourFromStandard) · ไม่มีล็อตที่ชั่งแล้ว = null
  //     เคมีที่ชั่งแล้วแต่ไม่มีราคา = บาท/kg ต่ำกว่าจริง จึงเป็น estimated + partial พร้อม missing = รหัสเคมีนั้น
  //   แผนกอื่น / ของซื้อ = มาตรฐาน (ไม่มีแหล่งข้อมูลจริง)
  // คืน [{ orderId, orderedAt, status, qty, depts: [{ dept, standard, actual, diff, source: "records"|"lots"|"standard", estimated, labourFromStandard, partial, missing }],
  //        standard, actual, diff, diffPct, estimatedDepts, worstDept, flagged, hasActual }] ใหม่ก่อน · flagged = จริงสูงกว่ามาตรฐานเกิน ORDER_FLAG_PCT %
  function orderCosts(rollup, { orders = [], jobs = [], records = [], lots = [], prices = [], rates = [] } = {}) {
    const qtyByCode = new Map();
    const rbByCode = new Map();
    const stepsByCode = new Map();
    for (const node of rollup?.nodes ?? []) {
      qtyByCode.set(node.code, (qtyByCode.get(node.code) ?? 0) + node.qty);
      if (!stepsByCode.has(node.code)) stepsByCode.set(node.code, Array.isArray(node.steps) ? node.steps : []);
      if (node.kind === "RB") {
        const row = rbByCode.get(node.code) ?? { kgPerUnit: node.kgPerUnit, qty: 0, compound: 0 };
        row.qty += node.qty;
        row.compound += node.compoundMaterial ?? 0;
        rbByCode.set(node.code, row);
      }
    }
    const standardOf = new Map((rollup?.depts ?? []).map((row) => [row.dept, row]));
    // จัดกลุ่มครั้งเดียว: งานของรหัสในโครงสร้างตามใบ · ผลที่ใช้อยู่ตามงาน
    const jobsByOrder = new Map();
    for (const job of jobs ?? []) {
      if (!job || !qtyByCode.has(job.itemCode)) continue;
      if (!jobsByOrder.has(job.orderId)) jobsByOrder.set(job.orderId, []);
      jobsByOrder.get(job.orderId).push(job);
    }
    const recordsByJob = new Map();
    for (const record of records ?? []) {
      if (record?.status !== "active") continue;
      if (!recordsByJob.has(record.jobId)) recordsByJob.set(record.jobId, []);
      recordsByJob.get(record.jobId).push(record);
    }
    return ordersOfItem(rollup?.item, orders, jobs).map(({ order, qty }) => {
      const mine = jobsByOrder.get(order.id) ?? [];
      // ค่าแรงจริงต่อแผนก: แผนก → รหัสชิ้น|ขั้น → { code, cost, pieces, noRate }
      const groups = new Map();
      for (const job of mine) {
        const dept = upper(job.dept);
        if (!STEP_DEPTS.includes(dept)) continue;
        for (const record of recordsByJob.get(job.id) ?? []) {
          if (!groups.has(dept)) groups.set(dept, new Map());
          const key = `${job.itemCode}|${record.stepCode}`;
          const group = groups.get(dept).get(key) ?? { code: job.itemCode, cost: 0, pieces: 0, noRate: false };
          const manHours = Math.max(0, finite(record.hours) ?? 0) * Math.max(1, finite(record.people) ?? 1);
          const rate = rateAt(rates, dept, record.workDate);
          if (rate) group.cost += manHours * Number(rate.ratePerHour);
          else if (manHours > 0) group.noRate = true;
          group.pieces += Math.max(0, finite(record.good) ?? 0) + Math.max(0, finite(record.reject) ?? 0);
          groups.get(dept).set(key, group);
        }
      }
      // ค่าแรงจริงของแผนก ต่อ 1 หน่วย: { cost, estimated, partial } · ไม่มีผลที่ใช้ได้เลย = null
      const labourActual = (dept) => {
        const recorded = groups.get(dept) ?? new Map();
        const usable = (group) => Boolean(group) && group.pieces > 0 && !group.noRate;
        const fromRecords = (group) => (group.cost / group.pieces) * (qtyByCode.get(group.code) ?? 0);
        let cost = 0;
        let used = false;
        let estimated = false;
        let partial = false;
        const planned = new Set();
        for (const [code, steps] of stepsByCode) {
          for (const step of steps) {
            if (step.dept !== dept) continue;
            const key = `${code}|${step.stepCode}`;
            planned.add(key);
            const group = recorded.get(key);
            if (usable(group)) { cost += fromRecords(group); used = true; continue; }
            estimated = true;
            if (step.cost === null) partial = true;
            else cost += step.cost * (qtyByCode.get(code) ?? 0);
          }
        }
        for (const [key, group] of recorded) if (!planned.has(key) && usable(group)) { cost += fromRecords(group); used = true; }
        return used ? { cost, estimated, partial } : null;
      };
      // วัตถุดิบยางจริง: ต่อรหัสเส้นยาง ล็อตผสมของ WO ที่งาน RB ของใบนี้ผูกไว้ (lotCost: ราคาที่มีผล ณ วันที่ชั่ง) · missing = เคมีที่ชั่งแล้วแต่ไม่มีราคา
      const rbActual = () => {
        let delta = null;
        const missing = new Set();
        for (const [code, row] of rbByCode) {
          const woIds = new Set(mine.filter((job) => job.itemCode === code && upper(job.dept) === RB_DEPT && job.externalRef?.woId).map((job) => String(job.externalRef.woId)));
          if (!woIds.size || row.kgPerUnit === null) continue;
          let baht = 0;
          let kg = 0;
          for (const lot of lots ?? []) {
            if (!woIds.has(String(lot?.orderId ?? ""))) continue;
            const result = lotCost(lot, null, prices);
            baht += result.actual;
            kg += result.actualKg;
            for (const chem of result.missing) missing.add(chem);
          }
          if (!(kg > 0)) continue;
          delta = (delta ?? 0) + (baht / kg) * row.kgPerUnit * row.qty - row.compound;
        }
        return { delta, missing: [...missing] };
      };
      const deptCodes = [...new Set([...standardOf.keys(), ...groups.keys()])].sort(byRoute);
      const depts = deptCodes.map((dept) => {
        const std = standardOf.get(dept) ?? { material: 0, labour: 0, total: 0, labourPartial: false };
        let actual = std.total;
        let source = "standard";
        let estimated = false;
        let labourFromStandard = false;
        let partial = false;
        let missing = [];
        if (STEP_DEPTS.includes(dept)) {
          const labour = labourActual(dept);
          if (labour !== null) { actual = std.material + labour.cost; source = "records"; estimated = labour.estimated; partial = labour.partial; }
          else if (std.labour > 0 || std.labourPartial) { actual = null; estimated = true; }
        } else if (dept === RB_DEPT && rbByCode.size) {
          const rb = rbActual();
          labourFromStandard = true;
          missing = rb.missing;
          partial = missing.length > 0;
          if (rb.delta !== null) { actual = std.total + rb.delta; source = "lots"; estimated = partial; }
          else { actual = null; estimated = true; }
        }
        return { dept, standard: std.total, actual, diff: actual === null ? null : actual - std.total, source, estimated, labourFromStandard, partial, missing };
      });
      const standard = depts.reduce((sum, row) => sum + row.standard, 0);
      const actual = depts.reduce((sum, row) => sum + (row.actual ?? row.standard), 0);
      const diff = actual - standard;
      const diffPct = standard > 0 ? (diff / standard) * 100 : null;
      const hasActual = depts.some((row) => row.source !== "standard" && row.actual !== null);
      const worst = depts.filter((row) => row.diff !== null && row.diff > 1e-9).sort((a, b) => b.diff - a.diff)[0] ?? null;
      return {
        orderId: String(order.id ?? ""), orderedAt: order.orderedAt ?? null, status: order.status ?? "", qty, depts, standard, actual, diff, diffPct,
        estimatedDepts: depts.filter((row) => row.estimated).map((row) => row.dept), worstDept: worst?.dept ?? null,
        flagged: hasActual && diffPct !== null && diffPct > ORDER_FLAG_PCT, hasActual,
      };
    });
  }

  // revision ที่ใช้งานของสูตรหนึ่งรหัส: อนุมัติแล้ว ไม่มีก็ร่างล่าสุด ไม่มีก็ revision ล่าสุด (กติกาเดียวกับ RubberFlow ไม่ต้องพึ่ง export ของมัน)
  const revisionsOf = (recipes, id) => (recipes ?? []).filter((recipe) => recipe.id === id).sort((a, b) => Number(b.revision) - Number(a.revision));
  const currentRevision = (recipes, id) => { const rows = revisionsOf(recipes, id); return rows.find((r) => r.status === "approved") ?? rows.find((r) => r.status === "draft") ?? rows[0] ?? null; };
  const recipeOfLot = (recipes, lot) => {
    const rows = revisionsOf(recipes, lot?.recipeId);
    return rows.find((recipe) => Number(recipe.revision) === Number(lot?.recipeRevision)) ?? currentRevision(recipes, lot?.recipeId);
  };

  const api = {
    canSeeCost, canSeePrices, canEditPrices, roleCodeOf, deptCodeOf,
    PRICE_KINDS, bangkokDay, dayKey, fmtDay, fmtBaht, fmtPrice, fmtWeight, round,
    priceAt, pricesAt, priceHistory, supplierOf, latestBySupplier, supplierNames, recipeWeights, formulaCost, lotCost, PREP_LABEL, stageLabel, isWeightMode, revisionsOf, currentRevision, recipeOfLot,
    canSeeStandards, canEditStandards, canEditRates, LABOUR_DEPTS, RB_DEPT, STEPS, STATIONS, stepLabel, fmtMinutes, rateAt, rateHistory, standardAt, standardHistory, standardSteps, standardMinutes, labourCost,
    STEP_DEPTS, hasItemCost, deptTargetsOf, deptTargetIndex, itemCost, fmtPerHour, fmtQtyPer,
    COUNT_SCRAP_ALLOWANCE, lineFactor, ORDER_FLAG_PCT, MISSING_TYPES, NEEDS_BOM_KINDS, hasRollup, rbKgPerUnit, rbCompoundOf, rbUnitCost, itemRollup, ordersOfItem, orderCosts,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_COST_RULES = api;
})(typeof window !== "undefined" ? window : globalThis);
