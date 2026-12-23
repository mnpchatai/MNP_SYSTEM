// BOM รายแผนก (โหมดทดสอบ) — กฎล้วน ไม่มี DOM/Supabase: รหัสชิ้นงาน หน่วยนับ อ่านตาราง BOM จาก Excel (วางเป็น TSV)
// ประกอบต้นไม้หลายชั้นจากชีตแบน (DATA ของ DATA BOM.xlsx / ไฟล์ Material_*.xlsm) ระเบิด BOM ของใบสั่งผลิต และสร้าง CSV
// ที่มาของกติกา: docs/BOM_SYSTEM_PLAN.md §1.2 (สูตรปริมาณของ BOMSHEET) เทสต์ด้วย node --test (scripts/tests/bom-rules.test.mjs)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const DAY = 86400000;

  // ---------- ชนิดชิ้นงานและแผนกเจ้าของ ----------
  // KINDS: FG สินค้าสำเร็จรูป (PK) · SE ชิ้นยางย่อยที่เจียร์แปรรูปแล้ว (GR) · RB เส้นยาง (RB) · PT ชิ้นพลาสติก (PT) · BG กระเป๋า/เย็บ (BG) ·
  // PURCHASED ของซื้อ/คลัง (ST) · SUBPART ชิ้นที่แผนกทำเองโดยยังไม่มีรหัส (เจ้าของตามคู่ผู้ผลิต) ·
  // CP สูตรยาง/คอมปาวด์ (RB ผสม สูตร PHR อยู่ที่ RubberFlow) เป็นบรรทัดใต้เส้นยาง หน่วยกิโลกรัม ไม่มี BOM และไม่เป็นงานของแผนกในระบบนี้
  const KINDS = Object.freeze({
    FG: { label: "สินค้าสำเร็จรูป", dept: "PK" },
    SE: { label: "ชิ้นยาง (เจียร์แปรรูป)", dept: "GR" },
    RB: { label: "เส้นยาง", dept: "RB" },
    PT: { label: "ชิ้นพลาสติก", dept: "PT" },
    BG: { label: "กระเป๋า/งานเย็บ", dept: "BG" },
    PURCHASED: { label: "ของซื้อ/คลัง", dept: "ST" },
    SUBPART: { label: "ชิ้นทำเอง (ยังไม่มีรหัส)", dept: "PK" },
    CP: { label: "สูตรยาง (คอมปาวด์)", dept: "RB" },
  });
  const MANUFACTURED = Object.freeze(["FG", "SE", "RB", "PT", "BG", "SUBPART"]);
  // ชิ้นที่ต้องมี BOM ก่อนปล่อยผลิต (ระเบิดแล้วไม่มี BOM = ปล่อยไม่ได้): ชิ้นที่ผลิตเอง ยกเว้นเส้นยาง (มีได้แค่สูตรยางจาก RubberFlow) และชิ้นทำเอง
  const NEEDS_BOM_KINDS = Object.freeze(MANUFACTURED.filter((kind) => !["SUBPART", "RB"].includes(kind)));
  // หมวดที่ผู้ใช้เลือกตอนสร้าง BOM (กลุ่มของชนิด): สินค้า · WIP · วัตถุดิบ · สูตรยาง
  // ชนิดเป็นตัวกำหนดพฤติกรรม (แผนก งาน ต้องมี BOM ไหม) หมวดจึงคำนวณจากชนิด ไม่เก็บแยก จะได้ไม่ขัดกัน
  const CATEGORIES = Object.freeze([
    { id: "PRODUCT", label: "สินค้า", long: "สินค้า", kinds: ["FG"] },
    { id: "WIP", label: "WIP", long: "WIP (งานระหว่างผลิต)", kinds: ["SE", "RB", "PT", "BG", "SUBPART"] },
    { id: "RAW", label: "วัตถุดิบ", long: "วัตถุดิบ", kinds: ["PURCHASED"] },
    { id: "COMPOUND", label: "สูตรยาง", long: "สูตรยาง", kinds: ["CP"] },
  ].map((entry) => Object.freeze({ ...entry, kinds: Object.freeze(entry.kinds) })));
  const categoryOf = (kind) => CATEGORIES.find((entry) => entry.kinds.includes(kind)) ?? null;
  // ชนิดที่ไม่มีส่วนประกอบ: ของซื้อ และสูตรยาง (สูตร PHR อยู่ที่ RubberFlow)
  const LEAF_KINDS = Object.freeze(["PURCHASED", "CP"]);
  // ชิ้นชนิด childKind อยู่ใต้ parentKind ได้ไหม: "" = ได้ · ข้อความ = เหตุผลที่ไม่ได้
  // สินค้าสำเร็จรูป (FG) เป็นส่วนประกอบของชิ้นอื่นไม่ได้ · เส้นยางมีลูกได้เฉพาะสูตรยาง และสูตรยางอยู่ได้เฉพาะใต้เส้นยาง (เส้นยางหนึ่งเส้นใช้สูตรเดียว ตรวจที่ saveBom)
  function childKindError(parentKind, childKind) {
    if (LEAF_KINDS.includes(parentKind)) return `${KINDS[parentKind]?.label ?? parentKind}ไม่มีส่วนประกอบ`;
    if (childKind === "FG") return "สินค้าสำเร็จรูปใช้เป็นส่วนประกอบไม่ได้";
    if (parentKind === "RB" && childKind !== "CP") return "เส้นยางมีส่วนประกอบได้เฉพาะสูตรยาง (สูตร PHR อยู่ที่ RubberFlow)";
    if (childKind === "CP" && parentKind !== "RB") return "สูตรยางใส่ได้เฉพาะใต้เส้นยาง (RB)";
    return "";
  }
  // รหัสแรกใน targets ที่อยู่ในโครงสร้างใต้ startCode (รวม startCode เอง) ตาม BOM อนุมัติ · "" = ไม่เจอ
  // ตัวเดียวกันใช้ตรวจวงจรทั้งตอนบันทึก (normalizeLines) และตัวอย่างของ "วางจาก Excel" (pastePlan) · approvedBomOf(code) → { lines } หรือ null
  function reachedFrom(startCode, targets, approvedBomOf) {
    const stack = [startCode];
    const visited = new Set();
    while (stack.length) {
      const code = stack.pop();
      if (targets.has(code)) return code;
      if (visited.has(code)) continue;
      visited.add(code);
      approvedBomOf(code)?.lines.forEach((line) => stack.push(line.childCode));
    }
    return "";
  }
  const DEPTS = Object.freeze(["PK", "GR", "RB", "PT", "BG", "ST"]);
  const DEPT_LABEL = Object.freeze({ PK: "PK · บรรจุ/ประกอบ", GR: "GR · เจียร์แปรรูปยาง", RB: "RB · รีดเส้นยาง", PT: "PT · ฉีดพลาสติก", BG: "BG · กระเป๋า/เย็บ", ST: "ST · คลังวัตถุดิบ", SR: "SR · รับและวัดยางเส้นยาว", QA: "QA · ปล่อยยาง", WH: "WH · คลังสินค้าสำเร็จรูป", SA: "ฝ่ายขาย", PP: "ฝ่ายวางแผน" });
  // ลำดับกำหนดเสร็จรายแผนกในหัวใบสั่งผลิต (MAIN ของไฟล์ Excel)
  const DUE_DEPTS = Object.freeze(["RB", "GR", "PT", "BG", "ST", "PK"]);
  // ข้อความที่บันทึกการใช้งานเขียนเมื่อฝ่ายวางแผนตั้งยอดสินค้าสำเร็จรูปที่ใช้จากสต็อก (action เดิม setStockCount) · หน้าบันทึกการใช้งานใช้ข้อความนี้แยกจากการนับคงคลังของชิ้นอื่น
  const FG_STOCK_AUDIT_TEXT = "ใช้จากสต็อกสินค้าสำเร็จรูป";
  // ข้อความเดียวกันสำหรับเส้นยางที่ฝ่ายวางแผนตั้งใช้จากคลังแท่งยาว (SR) ที่ขั้นตรวจของ (action เดิม setStockCount)
  const ROD_STOCK_AUDIT_TEXT = "ใช้จากคลังยางเส้นยาว SR";
  // ข้อความเดิมก่อนเปลี่ยนคำเรียก (แถวบันทึกการใช้งานที่เขียนไว้แล้วในฐานข้อมูลยังเป็นข้อความนี้ ไม่แก้แถวเก่า): หน้าบันทึกการใช้งานต้องรู้จักทั้งสองข้อความ
  const ROD_STOCK_AUDIT_TEXT_LEGACY = "ใช้จากคลังแท่งยาว SR";
  // ผังงานของบริษัท 11 ลำดับ (ใบสั่งผลิต → BOM/ใบสั่งงาน → วัตถุดิบ → ผลิต → คลัง) "ลำดับ" ของทุกหน้าโครงสร้างคือเลขนี้:
  // ชิ้นงานได้ลำดับตามแผนกเจ้าของ เลขน้อยทำก่อน เลขเดียวกันคือแผนกเดียวกัน (ลำดับภายในแผนกดูจากรายการ "ใช้")
  const PROCESS_FLOW = Object.freeze([
    { no: 1, dept: "SA", title: "ออกใบสั่งผลิตให้แผนกวางแผน" },
    { no: 2, dept: "PP", title: "ออก BOM และใบสั่งงานให้ฝ่ายผลิต", detail: "สำรวจยางคงคลังก่อนสั่งผลิต" },
    { no: 3, dept: "ST", title: "สั่งวัตถุดิบที่เกี่ยวข้องกับการผลิต" },
    { no: 4, dept: "RB", title: "ขึ้นรูปยาง", detail: "13 ขั้น: ชั่งเคมี → ตียาง/ใส่เคมี → พักยาง → … → ฉีด → อบ Oven/HCM → ตัดยางเส้นยาว" },
    { no: 5, dept: "SR", title: "รับยางเส้นยาวเข้าคลัง" },
    { no: 6, dept: "QA", title: "ตรวจเช็คขนาดยางขณะรับเข้าคลัง" },
    { no: 7, dept: "GR", title: "แปรรูปยาง", detail: "9 ขั้น: รีด → ปั๊ม → เปเปอร์ → ตัดยาง → ทากาว → เจียร์ (หยาบ/ละเอียด เฉพาะบางไซส์) → เจาะ" },
    { no: 8, dept: "PT", title: "ขึ้นรูปพลาสติก" },
    { no: 9, dept: "BG", title: "เย็บกระเป๋าใส่สินค้า" },
    { no: 10, dept: "PK", title: "ประกอบบรรจุภัณฑ์", detail: "ประกอบชิ้นจาก GR/PT → ใส่กระเป๋าจาก BG → บรรจุลงกล่อง" },
    { no: 11, dept: "WH", title: "รับสินค้าจาก PK เข้าคลังสินค้าสำเร็จรูป" },
  ].map((entry) => Object.freeze(entry)));
  const flowStepOf = (dept) => PROCESS_FLOW.find((entry) => entry.dept === dept)?.no ?? 10;
  // บรรทัด BOM เรียงตามลำดับแผนกผู้ผลิตของลูกในผังงาน (ของซื้อ ST 3 → เส้นยาง RB 4 → ชิ้นยาง GR 7 → พลาสติก PT 8 → กระเป๋า BG 9 → ชิ้นทำเอง PK 10)
  // ลำดับเท่ากันคงลำดับเดิม · เป็นลำดับตั้งต้นตอนนำเข้า Excel และตอนอัปเกรดข้อมูลเก่า (bom-store v5) เท่านั้น · BOM ที่ผู้ใช้บันทึกเก็บลำดับตามที่ผู้ใช้จัด (ข้ามแผนกได้)
  const lineDept = (line, itemOf) => { const item = itemOf?.(line.childCode); return item?.ownerDept ?? line.producerDept ?? KINDS[item?.kind]?.dept ?? "ST"; };
  const sortLinesByFlow = (lines, itemOf) => lines.map((line, index) => ({ line, index, rank: flowStepOf(lineDept(line, itemOf)) })).sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ line }) => line);
  // ลำดับการไหลของงานรายแผนก (ลำดับ 3 → 11 ของผังงาน) ใช้เรียงการ์ดในหน้า "สินค้า 1 ตัว → งานทุกแผนก" และตารางเวลาผลิต
  const FLOW_DEPTS = Object.freeze(PROCESS_FLOW.filter((entry) => entry.no >= 3).map((entry) => entry.dept));

  // ---------- เลขที่ PI และกำหนดเสร็จเริ่มต้น ----------
  // เลข PI ตามไฟล์ Excel: YYMMDD-YYnnn (วันที่สั่งผลิต ค.ศ. 2 หลัก + ลำดับในปี 3 หลัก) เช่น 251003-25041 = สั่ง 3 ต.ค. 2025 ใบที่ 41 ของปี 2025
  function piNumber(orderedAt, seq) {
    const date = new Date(orderedAt);
    const yy = String(date.getFullYear()).slice(-2);
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    return `${yy}${mm}${dd}-${yy}${String(seq).padStart(3, "0")}`;
  }
  const piYear = (orderedAt) => String(new Date(orderedAt).getFullYear()).slice(-2);
  // ระยะเวลาเผื่อ (วัน) ถอยหลังจากวันส่งมอบคลัง ตามใบ 25041: PK = WH − 1 · GR/PT/BG/ST = PK − 6 · RB = GR − 4 (ผู้ใช้แก้ทับได้ทุกช่อง)
  const LEAD_DAYS = Object.freeze({ PK: 1, GR: 6, PT: 6, BG: 6, ST: 6, RB: 4 });
  // ถอยเป็น "วันปฏิทิน" (setDate) ไม่ใช่ลบมิลลิวินาที จึงไม่คลาดในโซนเวลาที่มี DST
  function defaultDueDates(whDue) {
    const base = new Date(Number(whDue));
    if (Number.isNaN(base.getTime())) return {};
    const minus = (ms, days) => { const date = new Date(ms); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - days); return date.getTime(); };
    const pk = minus(base.getTime(), LEAD_DAYS.PK);
    const gr = minus(pk, LEAD_DAYS.GR);
    return { RB: minus(gr, LEAD_DAYS.RB), GR: gr, PT: minus(pk, LEAD_DAYS.PT), BG: minus(pk, LEAD_DAYS.BG), ST: minus(pk, LEAD_DAYS.ST), PK: pk };
  }

  // ---------- ใบพิมพ์รายสถานี (แทนธง P/O 8 คอลัมน์ + มาโคร Print_* ของ BOMSHEET และชีต BOMASKSHEET / WIP-RBGR / WIP-PTBG) ----------
  // "คู่ผู้ผลิต" ของบรรทัดแบบคอลัมน์ AF ของชีต: PK (ตัว FG) · RB · SE · BG · <ผู้ใช้>-PT (ชิ้นพลาสติก) · <ผู้ใช้>-ST (ของซื้อ) · <ผู้ใช้>-PK (ชิ้นทำเอง)
  function producerPair(line, consumerDept = "PK") {
    if (line.level === 0) return "PK";
    const consumer = consumerDept || "PK";
    switch (line.kind) {
      case "RB": return "RB";
      case "SE": return "SE";
      case "BG": return "BG";
      case "PT": return `${consumer}-PT`;
      case "PURCHASED": return `${consumer}-ST`;
      case "SUBPART": return `${consumer}-PK`;
      case "CP": return "CP"; // สูตรยางใต้เส้นยาง: อยู่ในใบงาน RB เท่านั้น
      default: return String(line.kind);
    }
  }
  // ตารางกฎสถานี: ใบไหนต้องเห็นคู่ผู้ผลิตใด (แปลงจากสูตร IF ในคอลัมน์ AM–AT และตัวกรองของมาโคร) · layout = ชุดคอลัมน์ของใบ
  const SHEETS = Object.freeze([
    { id: "RB", title: "RB", name: "ใบงานแผนกรีดเส้นยาง", pairs: ["PK", "RB", "CP"], layout: "bom" },
    { id: "GR", title: "GR-SR-RB", name: "ใบงานคลังเส้นยาว / ตัด (GR)", pairs: ["PK", "RB", "SE"], layout: "bom" },
    { id: "SE", title: "GR คัดแยก - SE", name: "ใบงานคัดแยกชิ้นยาง (SE)", pairs: ["PK", "SE"], layout: "bom" },
    { id: "PT", title: "PT - คลังท่อ", name: "ใบงานแผนกฉีดพลาสติก (PT)", pairs: ["PK", "PK-PT"], layout: "bom" },
    { id: "ST01", title: "ST", name: "ใบเบิกคลังวัตถุดิบ (ST)", pairs: ["PK", "PK-ST", "BG"], layout: "bom" },
    { id: "ST02", title: "PP", name: "ใบรวมทุกชิ้นที่ส่งเข้า PK (PP)", pairs: ["PK", "PK-PT", "PK-ST", "SE", "BG", "RB"], layout: "bom" },
    { id: "BG", title: "BG", name: "ใบงานแผนกกระเป๋า/เย็บ (BG)", pairs: ["PK", "BG"], layout: "bom" },
    { id: "PK", title: "PK", name: "ใบประกอบ/บรรจุ (PK)", pairs: ["PK", "PK-PT", "PK-ST", "SE", "BG"], layout: "bom" },
    { id: "ASK", title: "ใบตรวจสอบชิ้นงานคงคลัง", name: "ใบตรวจสอบชิ้นงานคงคลัง (ให้คลังนับ)", pairs: ["PK", "RB", "SE"], layout: "ask" },
    { id: "WIP-RBGR", title: "WIP Stock RB/GR", name: "ใบงาน RB + GR พร้อมข้อมูลการตัด", pairs: ["RB", "SE"], layout: "wip-rbgr" },
    { id: "WIP-PTBG", title: "WIP Stock PT/BG", name: "ใบงาน PT + BG + คลัง + PK", pairs: ["PK", "PK-PT", "PT-ST", "PK-ST", "BG-PT", "BG-ST", "PK-BG", "PK-PK", "BG", "GR-ST", "ST"], layout: "wip-ptbg" },
  ].map((sheet) => Object.freeze({ ...sheet, pairs: Object.freeze(sheet.pairs) })));
  const sheetOf = (id) => SHEETS.find((sheet) => sheet.id === String(id ?? "").toUpperCase()) ?? null;
  // บรรทัดของใบหนึ่งจากผลระเบิดทั้งใบ: คู่ผู้ผลิตของแต่ละบรรทัดคิดจากแผนกของพ่อ (บรรทัดก่อนหน้าใน path)
  function sheetLines(sheet, explodedLines) {
    const deptOf = new Map(explodedLines.map((line) => [`${line.fgCode}|${line.itemCode}`, line.producerDept]));
    return explodedLines
      .map((line) => ({ ...line, pair: producerPair(line, line.parentCode ? deptOf.get(`${line.fgCode}|${line.parentCode}`) ?? "PK" : "PK") }))
      .filter((line) => sheet.pairs.includes(line.pair));
  }

  // ---------- รหัส ----------
  // รหัส canonical: ตัดช่องว่าง ยุบขีดซ้ำ ตัวพิมพ์ใหญ่ ("RB-B0005-02- -132-9-25" และ "RB-B0005-02--132-9-25" เป็นตัวเดียวกัน)
  const canonicalCode = (raw) => String(raw ?? "").replace(/\s+/g, "").replace(/-{2,}/g, "-").toUpperCase();
  const isBlankCode = (raw) => {
    const text = String(raw ?? "").trim();
    return text === "" || text === "-" || text === "0";
  };
  // ชนิดจากรหัส/แผนก: ใช้ตอนนำเข้า
  function kindOf({ code, deptKind, pair }) {
    const c = canonicalCode(code);
    const p = String(pair ?? "").trim().toUpperCase();
    if (c.startsWith("RB-") || deptKind === "RB") return "RB";
    if (c.startsWith("SE-") || deptKind === "SE" || p === "SE") return "SE";
    if (c.startsWith("PT-")) return "PT";
    if (p === "PK-BG" || deptKind === "BG") return "BG";
    if (deptKind === "PK" && !p.includes("-")) return "FG";
    if (isBlankCode(code)) return "SUBPART";
    return "PURCHASED";
  }
  // แผนกเจ้าของ: ตามชนิด ยกเว้นชิ้นทำเองใช้แผนกผู้ใช้ของคู่ (PK-PK → PK)
  const ownerDeptOf = (kind, pair = "") => (kind === "SUBPART" ? (String(pair).split("-")[0] || "PK").toUpperCase() : KINDS[kind]?.dept ?? "ST");

  // แยกส่วนของรหัส FG: MEGA-ST-01(P)-Y → ฐาน MEGA-ST-01 แพ็กเกจ P ชุดสี Y (รายการแพ็กเกจ/ชุดสีตามชีต ;}o ของไฟล์ MRP)
  const PACKAGES = Object.freeze(["B", "C", "P", "X", "K", "N", "B-N"]);
  const COLOR_SETS = Object.freeze(["A", "B", "C", "D", "E", "O", "S", "Y"]);
  function parseFgCode(code) {
    const text = String(code ?? "").trim();
    const match = text.match(/^(.*?)(?:\(([^)]*)\))?(?:-([A-Z]))?$/);
    return { base: match?.[1] ?? text, pkg: match?.[2] ?? "", colorSet: match?.[3] ?? "" };
  }
  // ประกอบรหัส FG จาก 3 ช่องแบบชีต ;}o: ฐาน + (แพ็กเกจ) + -ชุดสี (ช่องว่าง = ไม่ใส่ส่วนนั้น)
  const buildFgCode = (base, pkg = "", colorSet = "") => `${canonicalCode(base)}${String(pkg ?? "").trim() ? `(${String(pkg).trim().toUpperCase()})` : ""}${String(colorSet ?? "").trim() ? `-${String(colorSet).trim().toUpperCase()}` : ""}`;
  // รหัส RB: RB-<สูตรยาง>-<ประเภท>-<สี>-<ความยาว>-<รู/หนา>-<วงนอก>
  function parseRbCode(code) {
    const parts = canonicalCode(code).split("-");
    if (parts[0] !== "RB" || parts.length < 6) return null;
    const [, compound, type, ...rest] = parts;
    const nums = rest.slice(-3).map(Number);
    const color = rest.length > 3 ? rest.slice(0, rest.length - 3).join("-") : "";
    return { compound, type, color, lengthMm: nums[0], holeMm: nums[1], odMm: nums[2] };
  }
  // รหัส SE: SE-<สินค้า>-<สี>-<ความยาว>-<รู/หนา>-<วงนอก>
  function parseSeCode(code) {
    const parts = canonicalCode(code).split("-");
    if (parts[0] !== "SE" || parts.length < 5) return null;
    const [, product, ...rest] = parts;
    const nums = rest.slice(-3).map(Number);
    const color = rest.length > 3 ? rest.slice(0, rest.length - 3).join("-") : "";
    return { product, color, lengthMm: nums[0], holeMm: nums[1], odMm: nums[2] };
  }
  const buildRbCode = (r) => `RB-${r.compound}-${r.type}${r.color ? `-${r.color}` : ""}-${r.lengthMm}-${r.holeMm}-${r.odMm}`;
  const buildSeCode = (s) => `SE-${s.product}${s.color ? `-${s.color}` : ""}-${s.lengthMm}-${s.holeMm}-${s.odMm}`;

  // ---------- สี ชุดสี แพ็กเกจ ----------
  // สี = แม่สี 2 ตัวอักษร + เฉด 2 หลัก (OR01) ตามคอลัมน์ แม่สี/เฉดที่ ของ BOMSHEET · รายชื่อแม่สีที่พบในชีต
  const COLOR_MASTERS = Object.freeze({ RD: "แดง", OR: "ส้ม", YE: "เหลือง", GN: "เขียว", BL: "ฟ้า", NB: "น้ำเงิน", PU: "ม่วง", PK: "ชมพู", BK: "ดำ", WH: "ขาว", GY: "เทา", BR: "น้ำตาล", XX: "ไม่ระบุ" });
  const parseColorCode = (raw) => {
    const match = String(raw ?? "").trim().toUpperCase().match(/^([A-Z]{2})(\d{2})$/);
    return match ? { code: match[0], master: match[1], shade: match[2] } : null;
  };
  const colorName = (code, colors = []) => {
    const known = colors.find((entry) => entry.code === String(code ?? "").toUpperCase());
    if (known?.name) return known.name;
    const parsed = parseColorCode(code);
    return parsed ? `${COLOR_MASTERS[parsed.master] ?? parsed.master} ${parsed.shade}` : String(code ?? "");
  };
  // แยกรหัส SE/RB เป็นส่วนคงที่ (SE-<สินค้า> หรือ RB-<สูตร>-<ประเภท>) + สี + ตัวเลข 3 ช่วงท้าย โดยคงสตริงเดิม (065 ไม่กลายเป็น 65)
  // null = ไม่ใช่ SE/RB หรือสามช่วงท้ายไม่ใช่ตัวเลข (รหัสแบบนั้นไม่ถือว่ามีสีในรหัส)
  function splitColorCode(code) {
    const parts = canonicalCode(code).split("-");
    const fixed = parts[0] === "SE" ? 2 : parts[0] === "RB" ? 3 : 0;
    if (!fixed || parts.length < fixed + 3) return null;
    const tail = parts.slice(-3);
    if (!tail.every((part) => /^\d+(\.\d+)?$/.test(part))) return null;
    return { prefix: parts.slice(0, fixed).join("-"), color: parts.slice(fixed, -3).join("-"), tail: tail.join("-") };
  }
  // สีในรหัส SE/RB (ช่วงระหว่างส่วนคงที่กับตัวเลข 3 ช่วงท้าย) ว่าง = ชิ้นไม่ระบุสีในรหัส — นิยามเดียวกับ colorSlotKey/recolorCode
  const colorOfCode = (code) => splitColorCode(code)?.color ?? "";
  // กุญแจ "ช่องสี" = รหัส SE/RB ที่ถอดสีออก (SE-TP01-*-100-18-65) ใช้จับคู่ช่องเดียวกันข้ามชุดสี · null = ชิ้นที่ไม่มีสีในรหัส
  function colorSlotKey(code) {
    const split = splitColorCode(code);
    return split ? `${split.prefix}-*-${split.tail}` : null;
  }
  // รหัสเดิมแต่เปลี่ยนสี (SE-TP01-OR01-100-18-65 + RD01 → SE-TP01-RD01-100-18-65) รหัสที่ไม่ใช่ SE/RB หรือแยกส่วนไม่ได้คืนเดิม
  function recolorCode(code, color) {
    const c = String(color ?? "").trim().toUpperCase();
    const split = splitColorCode(code);
    if (!split) return canonicalCode(code);
    return `${split.prefix}${c ? `-${c}` : ""}-${split.tail}`;
  }
  // ชื่อชิ้นเมื่อเปลี่ยนสี: แทนรหัสสีเดิมและชื่อสีไทยในชื่อ (ลองทั้งชื่อที่ลงทะเบียนและชื่อแม่สีมาตรฐาน ยาวก่อน) ถ้าไม่พบต่อท้ายด้วยสีใหม่
  function renameColor(name, fromColor, toColor, colors = []) {
    let text = String(name ?? "");
    const from = String(fromColor ?? "").toUpperCase();
    const to = String(toColor ?? "").toUpperCase();
    if (!to || from === to) return text;
    let touched = false;
    if (from && text.includes(from)) { text = text.split(from).join(to); touched = true; }
    const stem = (code) => colorName(code, colors).replace(/\s*\d+$/, "");
    const masterName = (code) => COLOR_MASTERS[parseColorCode(code)?.master] ?? "";
    const toName = stem(to);
    const fromNames = from ? [...new Set([stem(from), masterName(from)].filter(Boolean))].sort((a, b) => b.length - a.length) : [];
    for (const fromName of fromNames) {
      if (!text.includes(fromName)) continue;
      if (fromName !== toName) text = text.split(fromName).join(toName);
      touched = true; // เฉดใหม่ของแม่สีเดิม (RD02 → RD01): ชื่อสีไทยถูกอยู่แล้ว ไม่ต่อท้ายซ้ำ
      break;
    }
    if (touched) return text.includes(to) ? text : `${text} ${to}`.trim();
    return `${text} ${toName} ${to}`.trim();
  }
  // ช่องสีของสินค้า: บรรทัดชั้นแรกที่เป็น SE หรือ RB เรียงตามลำดับบรรทัด ซ้ำกุญแจได้ (ลูกบอลสามสีคือ SE เดียวกันสามช่อง)
  // RB ที่อยู่ใต้ SE ไม่เป็นช่องของตัวเอง (ตาม BOMSHEET สี RB ตามแถว SE เหนือมัน)
  function colorSlotsOf(fgCode, { itemOf, approvedBomOf }) {
    const bom = approvedBomOf(fgCode);
    if (!bom) return [];
    const slots = [];
    bom.lines.forEach((line, lineIndex) => {
      const item = itemOf(line.childCode);
      if (!item || !["SE", "RB"].includes(item.kind)) return;
      const key = colorSlotKey(line.childCode);
      if (!key) return;
      slots.push({ key, color: String(item.rubber?.color || colorOfCode(line.childCode) || "").toUpperCase(), itemCode: line.childCode, lineIndex });
    });
    return slots;
  }
  // แผนเปลี่ยนสีจากต้นแบบไปชุดสีเป้าหมาย: จับคู่ตามกุญแจและลำดับที่พบ → plan [{ lineIndex, from, to, color }] และช่องที่ชุดสีไม่ได้กำหนด
  function colorChangePlan(sourceSlots, targetSlots) {
    const pools = new Map();
    for (const slot of targetSlots) (pools.get(slot.key) ?? pools.set(slot.key, []).get(slot.key)).push(String(slot.color ?? "").toUpperCase());
    const plan = [];
    const unmatched = [];
    for (const slot of sourceSlots) {
      const pool = pools.get(slot.key);
      const color = pool?.length ? pool.shift() : "";
      if (!color) { unmatched.push(slot); continue; }
      if (color === slot.color) continue;
      plan.push({ lineIndex: slot.lineIndex, from: slot.itemCode, to: recolorCode(slot.itemCode, color), color, fromColor: slot.color });
    }
    return { plan, unmatched };
  }

  // ---------- หน่วยนับ ----------
  // หน่วยในชีตมี 356 แบบสะกด (ชิ้น/pcs · ชิ้น/pcs. · ชิ้น(20g) · กก.(112pcs) · ม้วน(50M) · ม้วน (50M) …) → หน่วยมาตรฐาน + ขนาดแพ็ก/น้ำหนักต่อชิ้น
  const UOMS = Object.freeze({
    pcs: { label: "ชิ้น", kind: "count" }, set: { label: "ชุด", kind: "count" }, box: { label: "กล่อง", kind: "count" }, roll: { label: "ม้วน", kind: "pack" },
    rod: { label: "เส้น", kind: "count" }, ball: { label: "ลูก", kind: "count" }, pack: { label: "แพ็ก", kind: "pack" }, bucket: { label: "ถัง", kind: "pack" }, sheet: { label: "แผ่น", kind: "count" },
    kg: { label: "กก.", kind: "weight" }, g: { label: "กรัม", kind: "weight" }, m: { label: "เมตร", kind: "length" }, yd: { label: "หลา", kind: "length" }, cm: { label: "ซม.", kind: "length" },
    other: { label: "หน่วยอื่น", kind: "count" },
  });
  function normalizeUom(raw) {
    const text = String(raw ?? "").trim();
    const lower = text.toLowerCase();
    const paren = lower.match(/\(([^)]*)\)/)?.[1] ?? "";
    const base = lower.replace(/\([^)]*\)/g, "").replace(/\s+/g, "").replace(/\.$/, "");
    let code = "other";
    if (/^(ชิ้น|pcs|ชิ้น\/pcs|ชิ้น\/pcs\.|pc|ใบ)$/.test(base) || base.startsWith("ชิ้น")) code = "pcs"; // ใบ = คู่มือ/ใบแทรก นับเป็นชิ้น
    else if (base.startsWith("ชุด") || base.includes("set")) code = "set";
    else if (base.startsWith("กล่อง")) code = "box";
    else if (base.startsWith("ม้วน")) code = "roll";
    else if (base === "ถัง") code = "bucket"; // ถัง(18 kg) สีสกรีน
    else if (base === "เส้น") code = "rod";
    else if (base === "ลูก") code = "ball";
    else if (base.startsWith("แผ่น")) code = "sheet";
    else if (base.startsWith("แพ็ก") || base.startsWith("แพค") || base === "pack") code = "pack";
    else if (/^(กก|กิโลกรัม|kg|kgs)$/.test(base)) code = "kg";
    else if (/^(กรัม|g)$/.test(base)) code = "g";
    else if (/^(เมตร|m)$/.test(base)) code = "m";
    else if (base === "หลา" || base === "yd") code = "yd";
    else if (/^(ซม|cm)$/.test(base)) code = "cm";
    const result = { code, raw: text };
    const packMatch = paren.match(/^([\d.,]+)\s*(m|เมตร|y|yd|หลา|kg|kgs|กก|ชิ้น|pcs)\.?$/);
    if (packMatch) {
      const unit = packMatch[2];
      result.pack = { qty: Number(packMatch[1].replace(/,/g, "")), unit: /^(m|เมตร)$/.test(unit) ? "m" : /^(y|yd|หลา)$/.test(unit) ? "yd" : /^(kg|kgs|กก)$/.test(unit) ? "kg" : "pcs" };
    }
    const weightMatch = paren.match(/^([\d.]+)\s*g$/);
    if (weightMatch && code === "pcs") result.weightG = Number(weightMatch[1]);
    return result;
  }
  const uomLabel = (code) => UOMS[code]?.label ?? String(code ?? "");
  // จำนวนที่แนะนำให้สั่งซื้อ: หน่วยนับ (ชิ้น กล่อง ม้วน แพ็ก ...) ปัดขึ้นเป็นจำนวนเต็ม เพราะสั่งเป็นเศษไม่ได้ · หน่วยน้ำหนัก/ความยาว/ที่ไม่รู้จักคงเดิม (1e-6 กันเศษทศนิยมของการคำนวณ)
  // ใช้กับค่าตั้งต้นของจำนวนสั่งเท่านั้น ยอดต้องใช้ ยอดขาด การจอง และการเบิกจ่ายยังเป็นยอดจริง
  const ceilCountQty = (qty, uom) => {
    const n = Number(qty);
    if (!(n > 0)) return 0;
    return uom !== "other" && ["count", "pack"].includes(UOMS[uom]?.kind) ? Math.ceil(n - 1e-6) : n;
  };
  // วันตามเวลาไทย (Asia/Bangkok = UTC+7 ไม่มีเวลาออมแสง) เป็นเลขวันนับจาก epoch · ใช้เทียบ "วันเดียวกัน" ให้ตรงกับฐานข้อมูล
  const bangkokDay = (ms) => Math.floor((Number(ms) + 7 * 3600000) / 86400000);
  // ฉบับ BOM ที่ใบสั่งผลิตที่ไม่ใช่ร่าง (ปล่อยแล้ว กำลังผลิต ปิด หรือยกเลิก) ใช้อยู่: explosion ของใบอ้าง id ของฉบับ → แก้ในฉบับเดิมไม่ได้ (20261129010000)
  const bomRevisionLocked = (orders, bomId) => (orders ?? []).some((order) => order.status !== "draft" && Array.isArray(order.explosion) && order.explosion.some((line) => line?.bomId === bomId));
  // ค่าตั้งต้นของช่อง "เบิกครั้งนี้" (ผู้ใช้ตัดสิน 2026-11-18 · W10): หน่วยนับ / แพ็กปัดขึ้นเป็นจำนวนเต็ม (1.75 กล่อง → 2) แต่ไม่เกินของที่มีในสต็อก
  // ส่วนที่ยังต้องเบิกเกินสต็อกอยู่แล้ว (ของขาด) คงค่าเดิม = ส่วนที่ยังต้องเบิก · หน่วยน้ำหนัก / ความยาวไม่ปัด · ผู้ใช้แก้ตัวเลขในช่องได้เสมอ
  const issueDefaultQty = (remaining, onHand, uom) => {
    const need = Math.max(0, Number(remaining) || 0);
    const up = ceilCountQty(need, uom);
    return up > need ? Math.max(need, Math.min(up, Number(onHand) || 0)) : need;
  };

  // ---------- ปริมาณ RB ต่อ SE (สูตร O ของ BOMSHEET) ----------
  // นับเป็นเส้น/ม้วน: 1 / (จำนวนชิ้น GR ที่ตัดได้ต่อเส้น × จำนวน SE ที่ได้ต่อ 1 GR) · นับเป็นกิโลกรัม: น้ำหนักชิ้นงาน (กรัม) / 1000
  function rbPerSe({ pcsPerRoll, sePerGr = 1, uom = "pcs", weightG = 0 }) {
    if (uom === "kg") return Number(weightG) > 0 ? Number(weightG) / 1000 : 0;
    const pcs = Number(pcsPerRoll) || 0;
    const per = Number(sePerGr) || 1;
    return pcs > 0 ? 1 / (pcs * per) : 0;
  }
  // ปริมาณที่ข้อมูลการตัดของเส้นยางบอกต่อ 1 ชิ้นยาง SE (0 = ไม่มีข้อมูลการตัดให้เทียบ) · เส้นยางที่นับเป็นกิโลกรัมใช้น้ำหนัก ไม่ใช่การตัด จึงไม่เทียบ
  // ส่ง parent มา = เทียบเฉพาะเมื่อชิ้นแม่เป็น SE (สูตร rbPerSe คิดต่อ 1 SE · ใต้ชิ้นแม่ชนิดอื่นปริมาณอาจรวมหลายชิ้น จึงไม่เทียบ)
  function rbCutQty(item, parent) {
    if (parent && parent.kind !== "SE") return 0;
    if (item?.kind !== "RB" || item.uom === "kg" || !(Number(item.rubber?.pcsPerRoll) > 0)) return 0;
    return rbPerSe({ pcsPerRoll: item.rubber.pcsPerRoll, sePerGr: item.rubber.sePerGr, uom: item.uom, weightG: item.weightG });
  }
  // ปริมาณในบรรทัด BOM ต่างจากข้อมูลการตัดเกิน 1% = true (ไม่มีข้อมูลการตัด = false)
  const RB_CUT_TOLERANCE = 0.01;
  const rbCutDiffers = (qty, item, parent) => {
    const expected = rbCutQty(item, parent);
    return expected > 0 && Math.abs((Number(qty) || 0) - expected) > expected * RB_CUT_TOLERANCE;
  };

  // ---------- อ่านตาราง TSV/CSV ที่วางมาจาก Excel ----------
  function parseDelimited(text) {
    const raw = String(text ?? "").replace(/^﻿/, "");
    const delimiter = raw.includes("\t") ? "\t" : ",";
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if (quoted) {
        if (ch === '"' && raw[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === delimiter) { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && raw[i + 1] === "\n") i += 1;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((cells) => cells.some((value) => String(value).trim() !== ""));
  }

  // คอลัมน์ที่รู้จักของชีต DATA (หัวคอลัมน์ต่างกันเล็กน้อยระหว่าง master กับไฟล์ต่อ PI จึงจับด้วยคำสำคัญ)
  // รองรับ 3 แบบ: master DATA BOM.xlsx · ชีต DATA ของไฟล์ต่อ PI · ชีต BOMSHEET / BOMSHEET (S) ของใบที่ออกแล้ว (หัวคอลัมน์ต่างคำ จึงมีหลายคำต่อช่อง)
  const COLUMNS = Object.freeze([
    ["item", /^ITEM/i], ["code", /^CODE|^รหัส FG\/RB/i], ["deptKind", /^รหัสแผนก/], ["compound", /สูตรยาง/], ["c1", /^สี ?SE|ยางกลมมีรู|ประเภทยาง/],
    ["c2", /^ความยาว ?SE/], ["c3", /^รู/], ["c4", /^วงนอก ?SE/], ["c5", /^วงนอก ?RB/], ["name", /^NAME|^ชื่อสินค้า|^ชื่อวัตถุดิบ/i],
    ["pair", /^แผนกผู้ผลิต/], ["qty", /^จำนวนที่ใช้ต่อชุด|^จำนวน ?SE\/ST/], ["cutLen", /^ความยาว ?(GR )?ตัด/], ["pcsPerRoll", /^จำนวนชิ้น.*ต่อเส้น|^จำนวน ?GR ?ตัดได้/],
    // น้ำหนัก (กรัม) ต่อเส้น/ม้วน RB อยู่คอลัมน์ "น้ำหนัก…ท่อนยาว" / "น.น ต่อเส้น RB" (BOMSHEET: "นน.ชิ้นงาน(กรัม)") — ไม่ใช่คอลัมน์ B ("น.น RB/g") ซึ่งเป็นเลขลำดับแถว
    ["sePerGr", /^จำนวนที่ได้.*1 ?GR|^จำนวน ?SE ?ที่ได้/], ["uom", /^หน่วยนับ|^หน่วยวัสดุ/], ["weight", /ท่อนยาว|^น\.น ต่อเส้น|^นน\.ชิ้นงาน/],
  ]);
  function detectHeader(rows) {
    for (let r = 0; r < Math.min(rows.length, 10); r += 1) {
      const cells = rows[r].map((cell) => String(cell).trim());
      if (!cells.some((cell) => /^ITEM/i.test(cell)) || !cells.some((cell) => /^CODE|^รหัส FG\/RB/i.test(cell))) continue;
      const map = {};
      for (const [key, pattern] of COLUMNS) {
        const index = cells.findIndex((cell, i) => pattern.test(cell) && !Object.values(map).includes(i));
        if (index >= 0) map[key] = index;
      }
      // คอลัมน์สีของ BOMSHEET (R–W): แม่สี/เฉดที่ 3 คู่ เรียงซ้ายไปขวา จับคู่ตามลำดับ
      const masters = cells.map((cell, i) => (/^แม่สี/.test(cell) ? i : -1)).filter((i) => i >= 0);
      const shades = cells.map((cell, i) => (/^เฉด/.test(cell) ? i : -1)).filter((i) => i >= 0);
      const colors = masters.slice(0, 3).map((master, k) => [master, shades[k]]).filter(([, shade]) => shade !== undefined);
      if (map.item !== undefined && map.code !== undefined && map.name !== undefined) return { rowIndex: r, map, colors };
    }
    return null;
  }
  // สีของแถวจากคอลัมน์ แม่สี/เฉดที่: คู่ที่เป็นรหัสสีจริง (XX99) ต่อกันด้วย "-" ("XX"/ว่าง = ไม่มี) เช่น RD+01 → RD01 · YE+03, BK+01 → YE03-BK01
  function rowColor(row, colors = []) {
    return colors.filter(([master, shade]) => String(row[master] ?? "").trim() && String(row[shade] ?? "").trim()).map(([master, shade]) => parseColorCode(`${String(row[master] ?? "").trim()}${String(row[shade] ?? "").trim().padStart(2, "0")}`)).filter((parsed) => parsed && parsed.master !== "XX").map((parsed) => parsed.code).join("-");
  }
  const cellText = (row, index) => (index === undefined ? "" : String(row[index] ?? "").trim());

  // แปลงแถวของชีต DATA เป็นออบเจ็กต์กลาง (ยังไม่ประกอบต้นไม้)
  function readFlatRows(text) {
    const rows = parseDelimited(text);
    const header = detectHeader(rows);
    if (!header) throw new Error("ไม่พบแถวหัวคอลัมน์ (ต้องมี ITEM, CODE และ NAME/ชื่อสินค้า) — วางทั้งแถวหัวตารางมาด้วย");
    const { map, colors } = header;
    const out = [];
    for (const row of rows.slice(header.rowIndex + 1)) {
      const item = cellText(row, map.item);
      if (!item || item === "ITEM" || item === ".") continue; // "." = แถวเว้นของ BOMSHEET
      const name = cellText(row, map.name);
      const code = cellText(row, map.code);
      if (isBlankCode(name) && isBlankCode(code)) continue; // แถวว่างหรือแถวเลขศูนย์ของชีต (ชื่อและรหัสเป็น "", "-" หรือ "0") ไม่ใช่ข้อมูล
      const decimalComma = [map.qty, map.cutLen, map.pcsPerRoll, map.sePerGr, map.weight].some((index) => index !== undefined && sheetNumber(row[index]).decimalComma);
      out.push({
        item, code, deptKind: cellText(row, map.deptKind).toUpperCase(), pair: cellText(row, map.pair).toUpperCase(), name,
        compound: cellText(row, map.compound), c1: cellText(row, map.c1), c2: cellText(row, map.c2), c3: cellText(row, map.c3), c4: cellText(row, map.c4), c5: cellText(row, map.c5),
        qty: num(row[map.qty]), cutLen: num(row[map.cutLen]), pcsPerRoll: num(row[map.pcsPerRoll]), sePerGr: num(row[map.sePerGr]) || 1,
        uom: cellText(row, map.uom), weightG: num(row[map.weight]), color: rowColor(row, colors), decimalComma,
      });
    }
    return out;
  }

  // ---------- วางหลายบรรทัดจาก Excel ลงตารางสร้าง BOM ----------
  // อ่านข้อความที่ copy จากชีต (TSV หรือ CSV): คอลัมน์ รหัส · ปริมาณ · หน่วย · % เผื่อเสีย · หมายเหตุ (· ชื่อ เฉพาะเมื่อมีแถวหัว)
  // มีแถวหัว (ชื่อคอลัมน์ไทย/อังกฤษที่รู้จัก) = จับคอลัมน์ตามชื่อ · ไม่มี = ตามลำดับข้างบน · แถวแรกที่ช่องปริมาณไม่ใช่ตัวเลขแต่แถวถัดไปเป็นตัวเลข และช่องรหัสไม่ใช่ชิ้นงานที่มีอยู่ (isKnownCode) ถือเป็นแถวหัวที่ไม่รู้จัก ข้ามไป
  // คืน { header, truncated, rows: [{ line, code, qty, uom, scrapPct, note, name, error }] } error ว่าง = อ่านได้ (ยังไม่ตรวจกับ item master)
  const PASTE_MAX_ROWS = 500;
  const PASTE_HEADS = Object.freeze([["code", /^(code|part|รหัส)/i], ["qty", /^(qty|quantity|จำนวน|ปริมาณ)/i], ["uom", /^(uom|unit|หน่วย)/i], ["scrap", /^(scrap|%|เผื่อ)/i], ["note", /^(note|remark|หมายเหตุ)/i], ["name", /^(name|description|ชื่อ)/i]]);
  // ตัวเลขจากชีต: . กับ , อยู่ด้วยกัน = ตัวท้ายเป็นทศนิยม อีกตัวเป็นหลักพัน (ต้องจัดกลุ่ม 3 หลักให้ถูก) · มี , อย่างเดียว: ตามด้วย 3 หลักพอดีและส่วนหน้าเป็นหลักพันที่ถูกต้อง (1,500) = หลักพัน นอกนั้น (0,5 · 1,5 · 12,25) = ทศนิยม ·
  // มี . อย่างเดียวเป็นทศนิยมตามปกติ · รูปแบบอื่นที่กำกวมหรือผิด (0,500 · 1.000.000 · 1,2,3 · 1e3) = NaN ให้ผู้ใช้แก้เอง ไม่เดาเงียบๆ
  const pasteNumber = (value) => {
    const match = /^([+-]?)([\d.,]+)$/.exec(String(value ?? "").replace(/[\s%]/g, ""));
    if (!match) return NaN;
    const [, sign, body] = match;
    const grouped = (part, separator) => (separator === "," ? /^[1-9]\d{0,2}(,\d{3})+$/ : /^[1-9]\d{0,2}(\.\d{3})+$/).test(part);
    const dot = body.lastIndexOf(".");
    const comma = body.lastIndexOf(",");
    let canonical = "";
    if (dot >= 0 && comma >= 0) {
      const at = Math.max(dot, comma);
      const groupSep = at === dot ? "," : ".";
      const integer = body.slice(0, at);
      const fraction = body.slice(at + 1);
      if (!grouped(integer, groupSep) || !/^\d+$/.test(fraction)) return NaN;
      canonical = `${integer.replaceAll(groupSep, "")}.${fraction}`;
    } else if (comma >= 0) {
      if (grouped(body, ",")) canonical = body.replaceAll(",", "");
      else if (/^\d+,\d+$/.test(body) && !/,\d{3}$/.test(body)) canonical = body.replace(",", ".");
      else return NaN; // 0,500 · 1234,567 · 1,2,3 · ,5 · 5,
    } else if (/^(\d+(\.\d+)?|\.\d+)$/.test(body)) canonical = body;
    else return NaN;
    return Number(`${sign}${canonical}`);
  };
  // ตัวเลขของหน้านำเข้า Excel ใช้กติกาเดียวกับ pasteNumber (จุลภาคเป็นทศนิยมได้: 0,02 · 1,5 · 1.234,5) · 0,500 (ขึ้นต้นด้วย 0, หลักพันไม่ขึ้นต้นด้วย 0) = ทศนิยม ·
  // รูปแบบอื่นที่อ่านไม่ได้เป็นเหมือนเดิม (ตัดจุลภาคทิ้งแล้วอ่าน ไม่ได้ = 0) · decimalComma = อ่านจุลภาคเป็นจุดทศนิยม (ต่างจากการตัดจุลภาคทิ้ง) ให้หน้าตัวอย่างเตือน
  const sheetNumber = (value) => {
    const text = String(value ?? "").trim();
    if (text === "" || text === "-") return { value: 0, decimalComma: false };
    const stripped = Number(text.replace(/,/g, ""));
    // ช่องว่างหรือ % ในเซลล์: คงผลเดิม (ตัดจุลภาคแล้วอ่าน) ไม่เดาตัวเลขแบบหน้าต่างวาง ("1 000" "50%" ไม่กลายเป็น 1000 / 50 เงียบ ๆ)
    if (/[\s%]/.test(text)) return { value: Number.isFinite(stripped) ? stripped : 0, decimalComma: false };
    let n = pasteNumber(text);
    if (Number.isNaN(n) && /^[+-]?0,\d+$/.test(text)) n = Number(text.replace(",", "."));
    if (Number.isNaN(n)) return { value: Number.isFinite(stripped) ? stripped : 0, decimalComma: false };
    return { value: n, decimalComma: Number.isFinite(stripped) && stripped !== n };
  };
  const num = (value) => sheetNumber(value).value;
  function parseBomPaste(text, { isKnownCode = () => false } = {}) {
    const cells = parseDelimited(text);
    let map = { code: 0, qty: 1, uom: 2, scrap: 3, note: 4 };
    let start = 0;
    let header = false;
    if (cells.length) {
      const named = {};
      cells[0].forEach((cell, index) => { const found = PASTE_HEADS.find(([key, pattern]) => named[key] === undefined && pattern.test(String(cell).trim())); if (found) named[found[0]] = index; });
      if (named.code !== undefined && named.qty !== undefined && named.code !== named.qty) { map = named; start = 1; header = true; }
      // หัวที่ไม่รู้จัก: ช่องปริมาณของบรรทัดแรกอ่านเป็นตัวเลขไม่ได้ + บรรทัดถัดไปอ่านได้ + ช่องรหัสของบรรทัดแรกไม่ใช่รหัสชิ้นงานที่มีอยู่ (ไม่งั้นเป็นบรรทัดข้อมูลที่พิมพ์ปริมาณผิด ไม่ข้าม)
      else if (cells.length > 1 && Number.isNaN(pasteNumber(cells[0][1])) && !Number.isNaN(pasteNumber(cells[1][1])) && !isKnownCode(canonicalCode(String(cells[0][0] ?? "").trim()))) { start = 1; header = true; }
    }
    const body = cells.slice(start);
    const seen = new Set();
    const rows = body.slice(0, PASTE_MAX_ROWS).map((row, index) => {
      const at = (key) => (map[key] === undefined ? "" : String(row[map[key]] ?? "").trim());
      const code = canonicalCode(at("code"));
      const qty = pasteNumber(at("qty"));
      const scrapText = at("scrap");
      const scrapPct = scrapText === "" ? 0 : pasteNumber(scrapText);
      const uomText = at("uom");
      const uom = uomText && UOMS[uomText.toLowerCase()] ? uomText.toLowerCase() : uomText ? (normalizeUom(uomText).code !== "other" ? normalizeUom(uomText).code : "") : "";
      let error = "";
      if (!code || isBlankCode(code)) error = "ไม่มีรหัสชิ้นงาน";
      else if (!Number.isFinite(qty) || qty <= 0) error = at("qty") && !Number.isFinite(qty) ? "อ่านปริมาณไม่ได้หรือกำกวม ใช้จุดเป็นทศนิยม เช่น 0.5 และ 1,500 = หนึ่งพันห้าร้อย" : "ปริมาณต้องเป็นตัวเลขมากกว่า 0";
      else if (!Number.isFinite(scrapPct) || scrapPct < 0) error = "% เผื่อเสียต้องเป็นตัวเลขไม่ติดลบ";
      else if (seen.has(code)) error = "รหัสซ้ำกับบรรทัดก่อนหน้า (รวมปริมาณเป็นบรรทัดเดียว)";
      if (code) seen.add(code);
      return { line: start + index + 1, code, qty: Number.isFinite(qty) ? qty : 0, uom, scrapPct: Number.isFinite(scrapPct) ? scrapPct : 0, note: at("note").slice(0, 200), name: at("name").slice(0, 160), error };
    });
    return { header, truncated: body.length > PASTE_MAX_ROWS, rows };
  }

  // ---------- ตรวจข้อมูลก่อนปล่อยผลิต (หน้า "ตรวจข้อมูล") ----------
  // คำนวณจากข้อมูลในหน้า ด้วยกฎเดียวกับ action: ชิ้นต้องผลิตที่ถูกใช้ใน BOM แล้วแต่ไม่มี BOM (ระเบิดแล้วเป็น noBom ปล่อยผลิตไม่ได้) ·
  // เส้นยางไม่มีสูตรยาง (ช่องสูตร และ/หรือ บรรทัด CP) · สินค้าไม่มี BOM · หน่วย "หน่วยอื่น" · รหัสที่ระบบสร้างให้ (XP-)
  // ชิ้นที่เลิกใช้ไม่ถูกนับ ยกเว้นกลุ่มแรกเพราะ BOM ที่ใช้อยู่ยังอ้างถึงมัน · อัตราส่วน RB ของ SE ที่ใช้ร่วมกันตรวจไม่ได้ (ไม่ได้เก็บหลังนำเข้า)
  function auditMaster({ items = [], boms = [] }) {
    const byCode = new Map(items.map((item) => [item.code, item]));
    const approved = new Map();
    for (const bom of boms) if (bom.status === "approved") approved.set(bom.itemCode, bom);
    const usedIn = new Map();
    for (const bom of approved.values()) for (const line of bom.lines) usedIn.set(line.childCode, [...(usedIn.get(line.childCode) ?? []), bom.itemCode]);
    const out = { noBom: [], rbCompound: [], rbCut: [], fgNoBom: [], uomOther: [], generated: [] };
    for (const item of items) {
      const bom = approved.get(item.code);
      const parents = usedIn.get(item.code) ?? [];
      if (item.kind !== "FG" && NEEDS_BOM_KINDS.includes(item.kind) && !bom && parents.length) out.noBom.push({ item, usedIn: parents });
      if (item.active === false) continue;
      if (item.kind === "FG" && !bom) out.fgNoBom.push({ item });
      // เส้นยางที่ไม่รู้สูตรเลย (ไม่มีทั้งช่องสูตรและบรรทัด CP) · ช่องสูตรอย่างเดียวพอ: ข้อมูลที่นำเข้าจาก Excel ไม่มีบรรทัด CP และการปล่อยผลิตไม่ต้องใช้
      if (item.kind === "RB" && !item.rubber?.compound && !bom?.lines.some((line) => byCode.get(line.childCode)?.kind === "CP")) {
        out.rbCompound.push({ item, reasons: ["noCompound"] });
      }
      if (item.uom === "other") out.uomOther.push({ item });
      if (/^XP-\d+/.test(item.code)) out.generated.push({ item });
    }
    // ปริมาณเส้นยางในบรรทัดต่างจากข้อมูลการตัดของเส้นนั้นเกิน 1% (เช่น 1 เส้น ได้ 10 ชิ้น แต่บรรทัดใช้ 1 เส้นต่อชิ้น) · แถวคือชิ้นแม่ที่มีบรรทัดนั้น เปิด BOM ของมันเพื่อแก้
    for (const bom of approved.values()) {
      const parent = byCode.get(bom.itemCode);
      if (!parent || parent.active === false) continue;
      for (const line of bom.lines) {
        const child = byCode.get(line.childCode);
        if (child && child.active !== false && rbCutDiffers(line.qty, child, parent)) out.rbCut.push({ item: parent, child, qty: Number(line.qty), expected: rbCutQty(child, parent) });
      }
    }
    for (const list of Object.values(out)) list.sort((a, b) => a.item.code.localeCompare(b.item.code) || (a.child?.code ?? "").localeCompare(b.child?.code ?? ""));
    return out;
  }

  // ตัวเลือกเลข XP- ของชิ้นที่ไม่มีรหัสตอนนำเข้า · ในเครื่อง = นับชิ้น SUBPART + 1 (เหมือนเดิม)
  // โหมดฐานข้อมูล (ส่งรหัสสุ่ม suffix มา) = เลขสูงสุดของ XP- ที่มีอยู่ + 1 และต่อ -suffix: ผู้วางแผนสองคนที่นำเข้าจากเวอร์ชันเดียวกันจึงไม่ได้รหัสซ้ำกัน (ซ้ำ = BOM_STALE ทั้งชุดถูกย้อนกลับ)
  function subpartOptions(items, suffix = "") {
    const numbers = items.map((item) => /^XP-(\d+)/.exec(String(item.code ?? ""))).filter(Boolean).map((match) => Number(match[1]));
    // โหมดในเครื่อง: ต่อจากเลขสูงสุดที่มีอยู่ (หรือจำนวนชิ้น SUBPART ถ้ามากกว่า) ไม่ใช่แค่จำนวน + 1 ซึ่งชนรหัสเดิมเมื่อเลขไม่ต่อเนื่อง
    if (!suffix) return { subpartStart: Math.max(items.filter((item) => item.kind === "SUBPART").length, ...numbers) + 1 };
    return { subpartStart: Math.max(0, ...numbers) + 1, subpartSuffix: suffix };
  }

  // ชิ้นไม่มีรหัส (SUBPART) ที่ "เหมือนกัน" = ชื่อ (ตัดช่องว่างหัวท้าย ยุบช่องว่างกลาง ไม่สนตัวพิมพ์) + หน่วย + แผนกเจ้าของ ตรงกันทั้งสามอย่าง
  // นำเข้าชีตเดิมซ้ำจึงได้รหัส XP- เดิม ไม่ออกรหัสใหม่ทุกครั้ง · ชื่อตัดที่ 160 ตัวอักษรเหมือนตอนบันทึกชิ้นงาน (importFlat)
  // แผนกที่ไม่อยู่ในรายการแผนกใช้แผนกเริ่มต้นของ SUBPART เหมือนตอนบันทึก (importFlat) ไม่งั้นคีย์ของแถวในชีตไม่ตรงกับชิ้นที่บันทึกไว้แล้วจะออกรหัสใหม่ทุกรอบ
  const subpartDept = (dept) => (DEPTS.includes(dept) ? dept : KINDS.SUBPART.dept);
  const subpartKey = (name, uom, dept) => `${String(name ?? "").slice(0, 160).trim().replace(/\s+/g, " ").toLowerCase()}|${uom ?? ""}|${subpartDept(dept)}`;
  const xpNumber = (code) => { const match = /^XP-(\d+)/i.exec(String(code ?? "")); return match ? Number(match[1]) : Infinity; };
  const smallerCode = (a, b) => (xpNumber(a) - xpNumber(b) || (a < b ? -1 : a > b ? 1 : 0)) <= 0 ? a : b;
  // ดัชนีชิ้น SUBPART ที่มีอยู่ → รหัส (ถ้าซ้ำกันหลายชิ้นใช้รหัสที่น้อยที่สุด ผลคงที่ ไม่ควบรวมหรือลบของเดิม) ส่งเข้า buildFromFlat เป็น existingSubparts
  // ชิ้นที่เลิกใช้ (active = false) ไม่ถูกนำกลับมาใช้ (เหมือน saveBom ที่ไม่รับลูกที่เลิกใช้) ถ้าไม่มีชิ้นที่ยังใช้งานตรงกันจึงออกรหัสใหม่
  function subpartIndex(items) {
    const index = new Map();
    for (const item of items ?? []) {
      if (item?.kind !== "SUBPART" || !item.code || item.active === false) continue;
      const key = subpartKey(item.name, item.uom, item.ownerDept);
      index.set(key, index.has(key) ? smallerCode(index.get(key), item.code) : item.code);
    }
    return index;
  }

  // ---------- ประกอบต้นไม้จากชีตแบน ----------
  // แต่ละ ITEM: แถว PK ที่รหัส = ฐานของ ITEM คือ FG · SE เป็นลูกของ FG · RB เป็นลูกของ SE ล่าสุด (ปริมาณจากสูตร rbPerSe ไม่ใช่ตัวเลขในชีตที่ซ้ำกับ SE) ·
  // คู่ PT-ST/BG-ST/BG-PT เป็นลูกของชิ้น PT/BG ล่าสุด · GR-ST ลูกของ SE ล่าสุด · คู่ PK-* ลูกของ FG · บรรทัดซ้ำ (ลูกเดียวกันใต้พ่อเดียวกัน) รวมปริมาณ
  // คืน { items: Map(code → item), boms: Map(parentCode → lines[]), report }
  const MADE_FROM_PURCHASED = Object.freeze(["BG", "PT", "SE", "RB"]); // ชนิดที่แถวหลังยกระดับของซื้อให้ได้ (แผนกผลิตเอง)
  function buildFromFlat(flatRows, { group = "TOY", subpartStart = 1, subpartSuffix = "", existingSubparts = null } = {}) {
    const items = new Map();
    const boms = new Map();
    const report = { fgCount: 0, lineCount: 0, merged: 0, subparts: 0, subpartsReused: 0, variants: 0, colored: 0, conflicts: [], unknownUom: new Set(), compounds: new Set() };
    let subpartSeq = subpartStart;
    const subpartByName = new Map();

    const ensureItem = (code, props, legacyRaw = code) => {
      const canonical = canonicalCode(code);
      let item = items.get(canonical);
      if (!item) {
        item = { code: canonical, kind: props.kind, name: props.name || canonical, ownerDept: ownerDeptOf(props.kind, props.pair), uom: props.uom, weightG: props.weightG || 0, group, legacyCodes: [], rubber: props.rubber ?? null, active: true };
        items.set(canonical, item);
      } else if (item.kind === "PURCHASED" && MADE_FROM_PURCHASED.includes(props.kind)) {
        // รหัสเดียวกันเป็นของซื้อในสินค้าหนึ่ง (คู่ PK-ST) แต่อีกสินค้าบอกว่าแผนกผลิตเอง (คู่ PK-BG / รหัสแผนก): ใช้ชนิดที่ผลิตเอง
        // ไม่งั้นชิ้นนั้นมีส่วนประกอบ (ผ้า เทป) ทั้งที่เป็นของซื้อ ซึ่งฐานข้อมูลไม่รับ (BOM_INVALID_PARENT_KIND) และทั้งชุดถูกปฏิเสธ
        if (report.conflicts.length < 200) report.conflicts.push(`${canonical}: เป็นของซื้อในสินค้าหนึ่งแต่เป็น${KINDS[props.kind].label}ในอีกสินค้า ใช้${KINDS[props.kind].label}`);
        item.kind = props.kind;
        item.ownerDept = ownerDeptOf(props.kind, props.pair);
        if (props.rubber && !item.rubber) item.rubber = props.rubber; // ของซื้อไม่มีข้อมูลยาง: ยกเป็น RB/SE ต้องได้สูตร/ขนาดจากแถวนี้
      }
      const raw = String(legacyRaw).trim();
      if (raw && raw !== canonical && !item.legacyCodes.includes(raw)) { item.legacyCodes.push(raw); if (canonicalCode(raw) === canonical) report.variants += 1; } // รหัสไม่มีสีของชิ้นที่ได้สีจากคอลัมน์ ไม่นับเป็นสะกดต่าง
      if (!item.name && props.name) item.name = props.name;
      if (!item.weightG && props.weightG) item.weightG = props.weightG;
      if (props.rubber && item.rubber) {
        for (const key of ["cutLengthCm", "pcsPerRoll", "sePerGr"]) if (!item.rubber[key] && props.rubber[key]) item.rubber[key] = props.rubber[key];
      }
      return item;
    };
    const subpartFor = (row) => {
      const key = subpartKey(row.name, normalizeUom(row.uom).code, ownerDeptOf("SUBPART", row.pair));
      if (!subpartByName.has(key)) {
        const reused = existingSubparts?.get(key);
        if (reused) {
          subpartByName.set(key, reused);
          report.subpartsReused += 1;
          return reused;
        }
        subpartByName.set(key, `XP-${String(subpartSeq).padStart(5, "0")}${subpartSuffix ? `-${subpartSuffix}` : ""}`.toUpperCase());
        subpartSeq += 1;
        report.subparts += 1;
      }
      return subpartByName.get(key);
    };
    // บรรทัดซ้ำ: ใต้ FG เดียวกันรวมปริมาณ (สินค้าใช้ชิ้นเดิมสองตำแหน่ง) · ใต้พ่ออื่น (SE/PT/BG) ปริมาณเป็นอัตราส่วนต่อพ่อ จึงใช้ค่าแรกและรายงานถ้าต่างกัน
    const addLine = (parentCode, line, context) => {
      const lines = boms.get(parentCode) ?? [];
      const existing = lines.find((entry) => entry.childCode === line.childCode);
      if (existing) {
        // บรรทัดซ้ำที่ปริมาณ 0 เป็นแถวอธิบาย (MAM-03: แผ่นพลาสติกใส 4 แถว แถวแรกเก็บพื้นที่รวม แถวอื่นเป็น 0) จึงไม่นับเป็นข้อขัดแย้ง
        if (line.qty === 0) return;
        if (existing.qty === 0) { existing.qty = line.qty; return; }
        if (context.sameFg && context.parentIsFg) { existing.qty += line.qty; report.merged += 1; } else if (Math.abs(existing.qty - line.qty) > 1e-9 && report.conflicts.length < 200) {
          report.conflicts.push(`${parentCode} → ${line.childCode}: ปริมาณ ${existing.qty} (ครั้งแรก) กับ ${line.qty} (${context.item}) ไม่เท่ากัน ใช้ค่าแรก`);
        }
        return;
      }
      if (boms.has(parentCode) && !context.sameFg && context.parentSeen) {
        if (report.conflicts.length < 200) report.conflicts.push(`${parentCode}: มีลูก ${line.childCode} เฉพาะใน ${context.item} (ใช้ชุดแรกเป็นหลัก เพิ่มลูกใหม่ให้)`);
      }
      lines.push(line);
      boms.set(parentCode, lines);
    };

    const byItem = new Map();
    for (const row of flatRows) (byItem.get(row.item) ?? byItem.set(row.item, []).get(row.item)).push(row);
    const parentsSeenBefore = new Set();
    for (const [itemName, rows] of byItem) {
      report.fgCount += 1;
      const fgParsed = parseFgCode(itemName);
      // แถวหัวสินค้า = แถว PK (คู่ผู้ผลิตไม่มี "-") ที่รหัสตรงกับ ITEM หรือถ้าไม่มี ใช้แถวแรกของสินค้าเมื่อเป็นแถวแบบนั้น
      // (ใบ 25047: MEGA-BBL-06(P)-Y มีแถวหัวรหัส MEGA-BBL-06(P) และ MEGA-ENC-3(P)-Y ใช้รหัสลูกค้า SPORTIME-ENC-3) รหัสในแถวหัวเก็บเป็นรหัสเดิมของ FG
      const isHeaderRow = (row) => row?.deptKind === "PK" && !String(row.pair ?? "").includes("-");
      const matchedRow = rows.find((row) => isHeaderRow(row) && (canonicalCode(row.code) === canonicalCode(fgParsed.base) || canonicalCode(row.code) === canonicalCode(itemName)));
      const fallbackRow = !matchedRow && isHeaderRow(rows[0]) ? rows[0] : undefined;
      const fgRow = matchedRow ?? fallbackRow;
      const fgCode = canonicalCode(itemName);
      const fgUom = normalizeUom(fgRow?.uom || "ชุด");
      ensureItem(fgCode, { kind: "FG", name: fgRow?.name || `สินค้า ${itemName}`, uom: fgUom.code, pair: "PK" }, fallbackRow?.code || fgCode); // รหัสฐาน (MEGA-ST-01) ไม่เก็บเป็นรหัสเดิม
      const seenInThisFg = new Set([fgCode]);
      // พ่อล่าสุดของแต่ละชนิด พร้อม "จำนวนที่ใช้ต่อชุด" ของพ่อในสินค้านี้ — คอลัมน์นั้นเป็นปริมาณต่อ 1 FG ทั้งชีต
      // ลูกของ PT/BG/SE (เม็ดพลาสติก ผ้า ซิป ของสิ้นเปลือง) จึงต้องหารด้วยจำนวนพ่อต่อชุดให้เป็น "ต่อ 1 ชิ้นพ่อ" (เช่น เม็ด 0.006 กก./ชุด ÷ แกน 0.3 ชิ้น/ชุด = 0.02 กก./ชิ้น)
      let lastSe = null;
      let lastPt = null;
      let lastBg = null;
      const parentQty = {};
      const perParent = (parentCode, qty) => {
        const divisor = Number(parentQty[parentCode]) || 0;
        return divisor > 0 ? Math.round((qty / divisor) * 1e12) / 1e12 : qty;
      };
      for (const row of rows) {
        if (row === fgRow) continue;
        report.lineCount += 1;
        const kind = kindOf(row);
        const uom = normalizeUom(row.uom);
        if (uom.code === "other" && row.uom) report.unknownUom.add(row.uom);
        const rawCode = kind === "SUBPART" ? subpartFor(row) : row.code;
        // BOMSHEET: SE/RB ที่รหัสไม่มีสี (SE-SL01B--68-0-68) แต่คอลัมน์ แม่สี/เฉดที่ ระบุสี → รหัสมีสี (SE-SL01B-RD01-68-0-68)
        // บอลสามสีในใบเดียวจึงเป็นสามชิ้น ไม่ถูกรวมเป็นชิ้นเดียว · รหัสที่มีสีอยู่แล้วใช้สีในรหัส
        const colorFromColumns = (kind === "SE" || kind === "RB") && row.color && !colorOfCode(rawCode) && colorSlotKey(rawCode) ? row.color : "";
        const code = colorFromColumns ? recolorCode(rawCode, colorFromColumns) : canonicalCode(rawCode);
        if (colorFromColumns) report.colored += 1;
        const weightG = row.weightG || uom.weightG || 0;
        let rubber = null;
        if (kind === "RB") {
          const parsed = parseRbCode(code) ?? {};
          rubber = { compound: row.compound || parsed.compound || "", type: parsed.type ?? row.c1, color: parsed.color ?? row.c2, lengthMm: parsed.lengthMm ?? num(row.c3), holeMm: parsed.holeMm ?? num(row.c4), odMm: parsed.odMm ?? num(row.c5), cutLengthCm: row.cutLen, pcsPerRoll: row.pcsPerRoll, sePerGr: row.sePerGr || 1, kgPerRoll: uom.code === "kg" ? 0 : weightG / 1000 };
          if (rubber.compound) report.compounds.add(rubber.compound);
        } else if (kind === "SE") {
          const parsed = parseSeCode(code) ?? {};
          rubber = { product: parsed.product ?? row.compound, color: parsed.color ?? row.c1, lengthMm: parsed.lengthMm ?? num(row.c2), holeMm: parsed.holeMm ?? num(row.c3), odMm: parsed.odMm ?? num(row.c4) };
        }
        // ชื่อของชิ้นที่ได้สีจากคอลัมน์: ถ้าชื่อยังไม่มีรหัสสี ต่อท้ายด้วยชื่อสี (RB ชื่อเดียวกันสามสีจะได้ชื่อต่างกัน)
        const firstColor = colorFromColumns.split("-")[0];
        const thaiNames = colorFromColumns.split("-").map((c) => COLOR_MASTERS[parseColorCode(c)?.master] ?? "").filter(Boolean);
        const name = !colorFromColumns || !row.name || row.name.toUpperCase().includes(firstColor) ? row.name
          : thaiNames.length && thaiNames.every((thai) => row.name.includes(thai)) ? `${row.name} ${colorFromColumns}` // ชื่อมีสีไทยอยู่แล้ว ต่อเฉพาะรหัส
          : `${row.name} ${thaiNames.join("-")} ${colorFromColumns}`.replace(/\s+/g, " ").trim();
        const item = ensureItem(code, { kind, name, uom: uom.code, weightG, pair: row.pair, rubber }, rawCode); // ส่งรหัสตามชีตเพื่อเก็บสะกดเดิมเป็น legacy code
        // พ่อของบรรทัดนี้
        let parentCode = fgCode;
        let qty = row.qty;
        if (kind === "RB") {
          parentCode = lastSe ?? fgCode;
          qty = lastSe ? rbPerSe({ pcsPerRoll: row.pcsPerRoll, sePerGr: row.sePerGr || 1, uom: uom.code, weightG }) : row.qty;
          if (lastSe && qty === 0) { qty = row.qty; if (report.conflicts.length < 200) report.conflicts.push(`${code}: ไม่มีจำนวนชิ้นที่ตัดได้ต่อเส้น ใช้ปริมาณตามชีต (${row.qty}) ใต้ ${lastSe}`); }
        } else if (row.pair === "PT-ST") parentCode = lastPt ?? fgCode;
        else if (row.pair === "BG-ST" || row.pair === "BG-PT") parentCode = lastBg ?? fgCode;
        else if (row.pair === "GR-ST") parentCode = lastSe ?? fgCode;
        if (kind !== "RB" && parentCode !== fgCode) qty = perParent(parentCode, row.qty);
        if (kind === "SE") { lastSe = code; parentQty[code] = row.qty; }
        if (kind === "PT") { lastPt = code; parentQty[code] = row.qty; }
        if (kind === "BG") { lastBg = code; parentQty[code] = row.qty; }
        const consumerDept = parentCode === fgCode ? "PK" : items.get(parentCode)?.ownerDept ?? "PK";
        const line = { childCode: code, qty: Number(qty) || 0, uom: uom.code, consumerDept, producerDept: item.ownerDept, scrapPct: 0, flags: [], note: "" };
        const sameFg = seenInThisFg.has(parentCode);
        addLine(parentCode, line, { sameFg, item: itemName, parentSeen: parentsSeenBefore.has(parentCode), parentIsFg: parentCode === fgCode });
        seenInThisFg.add(parentCode);
      }
      for (const parent of seenInThisFg) parentsSeenBefore.add(parent);
    }
    report.unknownUom = [...report.unknownUom];
    report.compounds = [...report.compounds].sort();
    report.itemCount = items.size;
    report.bomCount = boms.size;
    return { items, boms, report };
  }

  // ---------- ระเบิด BOM ----------
  // approvedBomOf(code) → { id, revision, lines } หรือ null · itemOf(code) → item
  // คืนบรรทัดแบนเรียงแบบ BOMSHEET: แถว FG ก่อน แล้วลูกตามลำดับ (depth-first) พร้อม qtyPerFg และ required
  function explode(fgCode, fgQty, { itemOf, approvedBomOf, maxDepth = 8 }) {
    const lines = [];
    const missing = [];
    const walk = (code, qtyPerFg, level, path, parentCode, qtyPerParent) => {
      const item = itemOf(code);
      if (!item) { missing.push(code); return; }
      lines.push({ fgCode, level, path: [...path, code], itemCode: code, name: item.name, kind: item.kind, uom: item.uom, producerDept: item.ownerDept, parentCode, qtyPerParent, qtyPerFg, required: qtyPerFg * fgQty, bomId: null, revision: null });
      const row = lines.at(-1);
      if (level >= maxDepth) return;
      const bom = approvedBomOf(code);
      // RB ไม่บังคับมี BOM (มีได้เฉพาะบรรทัดสูตรยาง สูตร PHR อยู่ที่ RubberFlow) และชิ้นทำเองไม่บังคับมี BOM
      if (!bom) { if (NEEDS_BOM_KINDS.includes(item.kind)) row.noBom = true; return; }
      row.bomId = bom.id;
      row.revision = bom.revision;
      for (const line of bom.lines) {
        if (path.includes(line.childCode)) { missing.push(`${line.childCode} (วงจร)`); continue; }
        const factor = Number(line.qty) * (1 + (Number(line.scrapPct) || 0) / 100);
        walk(line.childCode, qtyPerFg * factor, level + 1, [...path, code], code, factor);
      }
    };
    walk(fgCode, 1, 0, [], null, 1);
    return { lines, missing: [...new Set(missing)] };
  }

  // ---------- โครงสร้างสินค้า: ขั้นตอนผลิต (routing) และเวลา (จำลอง) ----------
  // แนวคิดจากเมนู "โครงสร้าง" ของ ERP เดิม (Utech): ต้นไม้สินค้ามีสองกิ่ง Bom = ส่วนประกอบ และ Build = WIP → Process (เวลา นาที/ชิ้น)
  // ที่นี่ BOM เดิมคือส่วนประกอบ ส่วนขั้นตอนผลิตเป็น routing ต่อชิ้นงาน (เก็บเป็น revision เหมือน BOM) แทนการแทรกแถว WIP/Process ลงในต้นไม้
  // ไม่มีตัวเลขเงินที่นี่ (ต้นทุนเฟส 3 · เจ้าของสั่ง 2026-11-27): ต้นทุนต่อชิ้นอยู่ที่โมดูลต้นทุนการผลิตเท่านั้น (modules/cost-rules.js itemCost)
  const DEFAULT_PROCESSES = Object.freeze([
    // RB ตามผังงาน RB-01 ถึง RB-13 · ขั้นพักยางเป็นเวลารอ ไม่ใช่ค่าแรง (ใส่ 0 นาที/ชิ้น)
    { code: "RB-01", name: "ชั่งเคมี", dept: "RB" },
    { code: "RB-02", name: "ตียางเครื่อง Auto + ใส่เคมีขั้นที่ 1", dept: "RB" },
    { code: "RB-03", name: "ตียางเครื่อง 2 ลูกกลิ้ง ขั้นที่ 1", dept: "RB" },
    { code: "RB-04", name: "พักยาง 4 ชั่วโมง", dept: "RB" },
    { code: "RB-05", name: "ตียางเครื่อง Auto + ใส่เคมีขั้นที่ 2", dept: "RB" },
    { code: "RB-06", name: "ตียางเครื่อง 2 ลูกกลิ้ง ขั้นที่ 2", dept: "RB" },
    { code: "RB-07", name: "พักยาง 4 ชั่วโมง", dept: "RB" },
    { code: "RB-08", name: "แบ่งยาง 4 กก. ใส่เคมีขั้นที่ 3 (Auto เล็ก)", dept: "RB" },
    { code: "RB-09", name: "ผสมยางเคมีกับยางที่เหลือ (2 ลูกกลิ้ง)", dept: "RB" },
    { code: "RB-10", name: "ฉีดยาง", dept: "RB" },
    { code: "RB-11", name: "อบยางด้วย Oven", dept: "RB" },
    { code: "RB-12", name: "อบยางด้วย HCM", dept: "RB" },
    { code: "RB-13", name: "ตัดยางเส้นยาว", dept: "RB" },
    // GR ตาม STEP_ORDER ของแอป Grinding-GR (ยืนยันจากหน้างาน ส.ค. 2026) · เจียร์(หยาบ)/(ละเอียด) ทำเฉพาะบอลบางไซส์
    // PT/BG/PK ตามผังงานข้อ 8–10 (ขั้นที่ผังไม่แยกย่อยให้ตั้งเพิ่มเองได้)
    { code: "GR-01", name: "รีด", dept: "GR" },
    { code: "GR-02", name: "ปั๊ม", dept: "GR" },
    { code: "GR-03", name: "เปเปอร์", dept: "GR" },
    { code: "GR-04", name: "ตัดยาง", dept: "GR" },
    { code: "GR-05", name: "ทากาว", dept: "GR" },
    { code: "GR-06", name: "เจียร์", dept: "GR" },
    { code: "GR-07", name: "เจียร์(หยาบ)", dept: "GR" },
    { code: "GR-08", name: "เจียร์(ละเอียด)", dept: "GR" },
    { code: "GR-09", name: "เจาะ", dept: "GR" },
    { code: "PT-01", name: "ขึ้นรูปพลาสติก", dept: "PT" },
    { code: "PT-02", name: "ตัดท่อ/แกน", dept: "PT" },
    { code: "BG-01", name: "ตัดผ้า", dept: "BG" },
    { code: "BG-02", name: "เย็บกระเป๋าใส่สินค้า", dept: "BG" },
    { code: "PK-01", name: "ประกอบสินค้า (ชิ้นจาก GR/PT)", dept: "PK" },
    { code: "PK-02", name: "ใส่สินค้าในกระเป๋า (จาก BG)", dept: "PK" },
    { code: "PK-03", name: "บรรจุลงกล่อง", dept: "PK" },
  ].map((entry) => Object.freeze(entry)));
  const round = (n, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits;

  // ชิ้นที่ต้องผลิตก่อน (สายป้อนในมุมมองลำดับผลิต): ชิ้นที่แผนกเราทำเอง (ไม่ใช่ของซื้อ) แม้ยังไม่มี BOM/ขั้นตอน
  // เช่น เส้นยาง RB ที่มีได้แค่คอมปาวด์จาก RubberFlow · ของซื้อที่มี BOM หรือขั้นตอนก็นับด้วย
  // สูตรยาง (CP) เป็นวัตถุดิบที่เส้นยางรับจาก RubberFlow ไม่ใช่สายป้อนของตัวเอง เว้นแต่ผู้ใช้ให้ขั้นตอนผลิตกับมัน
  const isFeed = (child) => !LEAF_KINDS.includes(child.kind) || child.children.length > 0 || child.steps.length > 0;
  // เส้นยางที่ป้อนชิ้นอื่นต้องผ่าน SR รับเข้าคลัง (ลำดับ 5) และ QA ตรวจขนาด (ลำดับ 6) ก่อน · ชิ้นอื่นพร้อมเมื่อแผนกเจ้าของทำเสร็จ
  const receiveOrder = (node) => (node.kind === "RB" && node.level > 0 ? flowStepOf("SR") : null);
  const inspectOrder = (node) => (receiveOrder(node) === null ? null : flowStepOf("QA"));
  const readyOrder = (node) => inspectOrder(node) ?? node.order;
  // คืน { root, rows (เรียงแบบต้นไม้ ลึกก่อน), minutesByDept (ต่อ 1 หน่วยราก), totalMinutes, missing (รหัสที่ไม่พบในทะเบียน / วงจร) }
  // routingOf(code) → { revision, steps: [{ processCode, minutesPerPc }] } | null · processOf(code) → { code, name, dept } | null
  function structureTree(rootCode, { itemOf, approvedBomOf, routingOf, processOf, maxDepth = 8 }) {
    const rows = [];
    const missing = [];
    const minutesByDept = {};
    const build = (code, level, path, line, qtyPerRoot) => {
      const item = itemOf(code);
      if (!item) { missing.push(code); return null; }
      const bom = level < maxDepth ? approvedBomOf(code) : null;
      const routing = routingOf(code);
      const steps = (routing?.steps ?? []).map((step) => {
        const process = processOf(step.processCode);
        const dept = process?.dept ?? item.ownerDept;
        const minutesPerPc = Number(step.minutesPerPc) || 0;
        minutesByDept[dept] = round((minutesByDept[dept] ?? 0) + minutesPerPc * qtyPerRoot);
        return { processCode: step.processCode, name: process?.name ?? step.processCode, dept, minutesPerPc, inputs: Array.isArray(step.inputs) ? [...step.inputs] : [] };
      });
      const node = {
        itemCode: item.code, name: item.name, kind: item.kind, uom: item.uom, dept: item.ownerDept ?? KINDS[item.kind]?.dept ?? "ST", image: item.image ?? null, level, qtyPerParent: line?.qty ?? 1, scrapPct: Number(line?.scrapPct) || 0, step: Number.isInteger(Number(line?.step)) && line.step >= 1 && line.step <= 20 ? Number(line.step) : null, qtyPerRoot,
        bomRevision: bom?.revision ?? null, routingRevision: routing?.revision ?? null, steps, children: [],
      };
      rows.push(node);
      if (bom) {
        for (const childLine of bom.lines) {
          if (path.includes(childLine.childCode)) { missing.push(`${childLine.childCode} (วงจร)`); continue; }
          const factor = Number(childLine.qty) * (1 + (Number(childLine.scrapPct) || 0) / 100);
          const child = build(childLine.childCode, level + 1, [...path, childLine.childCode], childLine, qtyPerRoot * factor);
          if (child) node.children.push(child);
        }
      }
      // ลำดับการผลิต = ลำดับของแผนกเจ้าของในผังงานบริษัท (PROCESS_FLOW: RB 4 → SR 5 → QA 6 → GR 7 → PT 8 → BG 9 → PK 10)
      node.order = flowStepOf(node.dept);
      return node;
    };
    const root = build(rootCode, 0, [rootCode], null, 1);
    return { root, rows, minutesByDept, totalMinutes: round(Object.values(minutesByDept).reduce((sum, value) => sum + value, 0)), missing: [...new Set(missing)] };
  }

  // มุมมองลำดับผลิต (ขั้นแรกอยู่บน) ของโหนดหนึ่งใน structureTree: ลูกที่มี BOM หรือขั้นตอนผลิตของตัวเองเป็น "สายป้อน" (feeds) วางเหนือพ่อ
  // แล้วไล่ขั้นตอนของพ่อทีละขั้น ลูกเข้าที่ขั้นที่ routing ระบุใน step.inputs ก่อน ถ้าไม่ได้ระบุใช้ "ขั้นที่" ของบรรทัด BOM (child.step 1–20)
  // ไม่มีทั้งสองอย่าง = ขั้นแรก · จำนวนขั้น = มากสุดของขั้นตอนผลิตและเลขขั้นที่ของบรรทัด ขั้นที่ไม่มีขั้นตอนผลิตมี step เป็น null
  // stage.no = เลขขั้น (1 ขึ้นไป) ใช้แสดงเทียบกับช่อง "ขั้นที่" ของหน้าสร้าง BOM
  // สายป้อนเรียงตามลำดับผังงานของแผนกที่ทำ (RB/GR ก่อน PT ก่อน BG) ลำดับเท่ากันคงลำดับบรรทัด BOM
  function flowOf(node) {
    const feeds = node.children.filter(isFeed).map((child, index) => ({ child, index })).sort((a, b) => a.child.order - b.child.order || a.index - b.index).map(({ child }) => child);
    const stepIndex = new Map();
    node.steps.forEach((step, index) => (step.inputs ?? []).forEach((code) => { if (!stepIndex.has(code)) stepIndex.set(code, index); }));
    const indexOf = (child) => stepIndex.get(child.itemCode) ?? (child.step ? child.step - 1 : 0);
    const count = Math.max(node.steps.length, 1, ...node.children.map((child) => indexOf(child) + 1));
    const stages = Array.from({ length: count }, (_, index) => ({ no: index + 1, step: node.steps[index] ?? null, inputs: [] }));
    for (const child of node.children) stages[indexOf(child)].inputs.push(child);
    return { feeds, stages };
  }

  // รายการขั้นตอนเรียงตามลำดับ (มุมมอง "ขั้นตอนตามลำดับ") ตามผังงานของบริษัท 11 ลำดับ (PROCESS_FLOW):
  //   type "sales" (1) ฝ่ายขายออกใบสั่งผลิต · "plan" (2) ฝ่ายวางแผนออก BOM/ใบสั่งงาน · "purchase" (3) ST สั่งของซื้อทั้งหมด ยอดต่อสินค้า 1 หน่วย
  //   type "make" = ชิ้นที่ต้องผลิต (ลำดับของแผนกเจ้าของ) ใช้อะไรเท่าไร · "receive" (5) SR รับยางเส้นยาวเข้าคลัง · "inspect" (6) QA ตรวจขนาดขณะรับเข้า
  //   type "store" (11) = WH รับสินค้าสำเร็จรูปจาก PK เข้าคลัง (เฉพาะเมื่อรากเป็น FG)
  // รหัสเดียวกันที่อยู่หลายกิ่งรวมเป็นแถวเดียว (จำนวนต่อสินค้ารวมกัน) · input.from = ลำดับที่ชิ้นนั้นพร้อมใช้ (null = ของซื้อ)
  // แถวที่ไม่มีรายการ "ใช้" (receive/inspect/store) บอก fromOrder = ลำดับที่ส่งของมา · เรียงลำดับ → รหัส
  function productionSteps(tree) {
    const made = new Map();
    const bought = new Map();
    const add = (map, key, node, entry) => {
      const found = map.get(key);
      if (found) { found.order = Math.max(found.order, entry.order); found.level = Math.max(found.level, node.level); found.qtyPerRoot = round(found.qtyPerRoot + node.qtyPerRoot); }
      else map.set(key, { ...entry, itemCode: node.itemCode, name: node.name, uom: node.uom, level: node.level, qtyPerRoot: round(node.qtyPerRoot) });
    };
    for (const node of tree.rows) {
      // สูตรยางไม่ได้ซื้อผ่าน ST: แสดงเป็นวัตถุดิบของเส้นยาง (input.from = null) ไม่อยู่ในแถว "สั่ง/เบิกวัตถุดิบ"
      if (node.level > 0 && !isFeed(node)) { if (node.kind !== "CP") add(bought, node.itemCode, node, { type: "purchase", order: flowStepOf("ST"), dept: "ST" }); continue; }
      const inputs = node.children.map((child) => ({ itemCode: child.itemCode, name: child.name, kind: child.kind, uom: child.uom, qtyPerParent: child.qtyPerParent, scrapPct: child.scrapPct, from: isFeed(child) ? readyOrder(child) : null }));
      add(made, `make|${node.itemCode}`, node, { type: "make", order: node.order, dept: node.dept, steps: node.steps, inputs });
      if (receiveOrder(node) !== null) {
        add(made, `receive|${node.itemCode}`, node, { type: "receive", order: receiveOrder(node), fromOrder: node.order, dept: "SR", steps: [], inputs: [] });
        add(made, `inspect|${node.itemCode}`, node, { type: "inspect", order: inspectOrder(node), fromOrder: receiveOrder(node), dept: "QA", steps: [], inputs: [] });
      }
    }
    // ลำดับเท่ากัน (แผนกเดียวกัน): ชิ้นที่อยู่ลึกกว่าในต้นไม้มาก่อน (ชิ้นทำเองของ PK ก่อนตัวสินค้า) แล้วตามรหัส
    const rows = [...made.values()].sort((a, b) => a.order - b.order || b.level - a.level || a.itemCode.localeCompare(b.itemCode));
    const root = tree.root;
    const head = (no, extra = {}) => ({ type: extra.type, order: no, dept: PROCESS_FLOW[no - 1].dept, itemCode: "", name: PROCESS_FLOW[no - 1].title, detail: PROCESS_FLOW[no - 1].detail ?? "", uom: "", qtyPerRoot: 0, steps: [], inputs: [], ...extra });
    const purchase = head(3, { type: "purchase", inputs: [...bought.values()].sort((a, b) => a.itemCode.localeCompare(b.itemCode)).map((entry) => ({ itemCode: entry.itemCode, name: entry.name, uom: entry.uom, qtyPerRoot: entry.qtyPerRoot, from: null })) });
    const store = { type: "store", order: flowStepOf("WH"), fromOrder: root.order, dept: "WH", itemCode: root.itemCode, name: root.name, uom: root.uom, qtyPerRoot: 1, steps: [], inputs: [] };
    // ฝ่ายขาย/วางแผน/ST อยู่หัวรายการเสมอ (ST ว่างเมื่อไม่มีของซื้อ เพื่อให้เลขตรงกับมุมมองลำดับผลิต) · WH รับเฉพาะสินค้าสำเร็จรูป: เปิดโครงสร้างของชิ้นย่อย (PT, SE ฯลฯ) จบที่ชิ้นนั้น
    return [head(1, { type: "sales" }), head(2, { type: "plan" }), purchase, ...rows, ...(root.kind === "FG" ? [store] : [])];
  }

  // ---------- ความต้องการสุทธิ (สูตร AK ของ BOMSHEET ยกมาคิดทั้งใบ) ----------
  // คิดต่อรหัสชิ้นงาน (รวมทุกบรรทัดของรหัสเดียวกันในใบ) ไล่จากชั้นบนลงล่าง:
  //   ขาด = ความต้องการ − คงคลังที่นับ · ต้องผลิต/สั่งซื้อ = ขาด (ไม่ติดลบ) · ของเกิน = คงคลังที่เหลือจากความต้องการ
  //   ความต้องการของชิ้นลูก = ปริมาณต่อพ่อ × ส่วนที่พ่อยังต้องผลิต (ไม่ใช่ความต้องการเต็มของพ่อ)
  // ตรงกับ Excel: RB ต้องรีด = O × (SE ต้องเบิก − สต๊อก SE) − สต๊อก RB · ต่างจาก Excel สองจุดโดยตั้งใจ:
  //   ของเกินของพ่อไม่ถูกส่งต่อเป็นค่าติดลบของลูก และคงคลังนับต่อรหัสครั้งเดียวทั้งใบ ไม่ใช่ต่อบรรทัด (ชีตคีย์ซ้ำทุกบรรทัด)
  // รหัสที่ไม่ได้นับ (undefined) ถือว่าไม่มีของ · ตัว FG (ชั้น 0) ใช้ยอดที่ตั้งใช้จากสต็อกสินค้าสำเร็จรูป (stockCounts[รหัสสินค้า], ฝ่ายวางแผนตั้ง ไม่เกินจำนวนสั่ง) ลดงานของทุกแผนกลงตามชั้น
  // รหัสที่เป็น FG ในใบและเป็นส่วนประกอบลึกกว่าในใบเดียวกันด้วย (entry.level = ชั้นลึกสุด) หักยอดเดียวต่อรหัสจากความต้องการรวมของทั้งสองทาง เหมือนรหัสอื่น
  // ของซื้อ (PURCHASED) ไม่ใช้ยอดนับตามใบ: สต็อกของซื้อเป็นยอดเดียวต่อรหัสที่หน้า "คลังของซื้อ" (partNeeds) จึงต้องการสุทธิ = ต้องการเต็ม และ ST เบิกจ่ายตามงานของซื้อที่ปล่อยผลิตสร้างไว้
  // คืนรายการเรียงตามชั้นลึกสุดแล้วตามรหัส
  function netRequirements(explodedLines, stockCounts = {}) {
    const entries = new Map();
    const edges = new Map(); // "พ่อ|ลูก" → ปริมาณลูกต่อ 1 พ่อ (รวมเศษ)
    for (const line of explodedLines) {
      const entry = entries.get(line.itemCode) ?? { itemCode: line.itemCode, name: line.name, kind: line.kind, uom: line.uom, dept: line.producerDept, level: 0, lines: 0, required: 0, fgCodes: new Set(), parents: new Set(), children: new Set() };
      entry.level = Math.max(entry.level, line.level);
      entry.lines += 1;
      entry.fgCodes.add(line.fgCode);
      if (line.level === 0) entry.required += line.required; // ความต้องการตั้งต้น = จำนวนสั่ง FG
      if (line.parentCode) {
        entry.parents.add(line.parentCode);
        entries.get(line.parentCode)?.children.add(line.itemCode);
        edges.set(`${line.parentCode}|${line.itemCode}`, Number(line.qtyPerParent) || 0);
      }
      entries.set(line.itemCode, entry);
    }
    // พ่อทุกตัวมีชั้นลึกสุดน้อยกว่าลูก (การระเบิดเดินทั้งต้นไม้ทุกครั้งที่พบพ่อ) จึงไล่ตามชั้นได้
    const ordered = [...entries.values()].sort((a, b) => a.level - b.level || a.itemCode.localeCompare(b.itemCode));
    const round = (n) => Math.round(n * 1e4) / 1e4;
    for (const entry of ordered) {
      const counted = entry.kind !== "PURCHASED" && stockCounts[entry.itemCode] !== undefined && stockCounts[entry.itemCode] !== null && stockCounts[entry.itemCode] !== "";
      entry.stock = counted ? Number(stockCounts[entry.itemCode]) || 0 : undefined;
      entry.net = entry.required - (entry.stock ?? 0);
      entry.toMake = round(Math.max(entry.net, 0));
      entry.surplus = round(Math.max(-entry.net, 0));
      for (const child of entry.children) {
        const childEntry = entries.get(child);
        if (childEntry) childEntry.required += (edges.get(`${entry.itemCode}|${child}`) ?? 0) * entry.toMake;
      }
    }
    return ordered.map((entry) => ({
      ...entry, required: round(entry.required), net: round(entry.net), fgCodes: [...entry.fgCodes],
      parents: [...entry.parents].map((code) => ({ code, qtyPerParent: edges.get(`${code}|${entry.itemCode}`) ?? 0 })),
      children: [...entry.children].map((code) => ({ code, qtyPerParent: edges.get(`${entry.itemCode}|${code}`) ?? 0 })),
    }));
  }
  // จัดกลุ่มผล netRequirements ตามแผนกผู้ผลิต เรียงต้นน้ำ → ปลายน้ำ (แผนกที่ไม่อยู่ในรายการต่อท้าย) ข้ามแผนกที่ไม่มีงาน
  function groupByDept(entries) {
    const depts = [...FLOW_DEPTS, ...new Set(entries.map((entry) => entry.dept).filter((dept) => !FLOW_DEPTS.includes(dept)))];
    return depts.map((dept) => ({ dept, entries: entries.filter((entry) => entry.dept === dept) })).filter((group) => group.entries.length);
  }

  // รวมความต้องการต่อ (แผนกผู้ผลิต, ชิ้น) ของทั้งใบ → งานรายแผนก / รายการเบิก-สั่งซื้อ (ST)
  function aggregateRequirements(explodedLines) {
    const map = new Map();
    for (const line of explodedLines) {
      if (line.level === 0) continue; // ตัว FG เอง นับเป็นงาน PK ต่างหากจากรายการสินค้า
      const key = `${line.producerDept}|${line.itemCode}`;
      const entry = map.get(key) ?? { dept: line.producerDept, itemCode: line.itemCode, name: line.name, kind: line.kind, uom: line.uom, required: 0, fgCodes: new Set() };
      entry.required += line.required;
      entry.fgCodes.add(line.fgCode);
      map.set(key, entry);
    }
    return [...map.values()].map((entry) => ({ ...entry, fgCodes: [...entry.fgCodes] }));
  }
  const toMake = (required, stock) => Math.round((Number(required) - (Number(stock) || 0)) * 1e4) / 1e4;

  // ---------- ของซื้อ: ความต้องการเทียบสต็อก (หน้าต่างสั่งซื้อ) ----------
  // งานของซื้อ = งาน dept ST ชนิด PURCHASED ที่ตอนปล่อยผลิตสร้างต่อรายการของซื้อของใบ (ยอด = ความต้องการเต็ม) · ST เบิกจ่ายได้หลายครั้ง เลือกรายการและจำนวนเอง (qtyDone = ยอดเบิกสะสม)
  // งานยังเปิดจนยอดสะสมถึงแผน (เบิกเกินได้ไม่เกินสต็อก) ทุกครั้งหักสต็อกเท่าที่เบิก
  // data = { jobs, orders, stock, purchaseOrders } (BOM: jobs orders stock · RubberFlow: purchaseOrders) · orderId = ใบ PI ที่ถามถึง
  // แต่ละรหัสที่ใบนี้ยังไม่ได้เบิกจ่าย: needQty ต้องใช้ (ส่วนที่เหลือของงาน) · onHandQty คงเหลือ · reservedQty จองแล้ว = ที่ใบ PI อื่นที่ปล่อยผลิตแล้วยังไม่ได้เบิกจ่ายต้องใช้
  // · onOrderQty สั่งค้างรับ (บรรทัดของซื้อของใบสั่งซื้อ ordered ที่ยังไม่รับ) · shortage = max(0, needQty − (onHandQty − reservedQty + onOrderQty)) · orderQty = ค่าตั้งต้นจำนวนสั่ง (ขาด + สต็อกขั้นต่ำ ไม่ขาด = 0 · หน่วยนับปัดขึ้นเป็นจำนวนเต็ม ceilCountQty)
  // needQty และ shortage ปัดขึ้นที่ 3 ตำแหน่ง (partUp3) ส่วนยอดคงเหลือ/จองแล้ว/สั่งค้างรับปัดใกล้สุดไว้แสดง
  // ชื่อ/หน่วยมาจากงาน (ชื่อและหน่วยของชิ้น ณ ตอนปล่อยผลิต) · รูปเดียวกับ chemicalNeeds ของ RubberFlow: { rows, anyShort }
  const PART_OPEN_ORDER = Object.freeze(["released", "in_progress"]);
  const partRound3 = (n) => Math.round(n * 1e3) / 1e3;
  // ยอดที่ต้องซื้อ (ต้องใช้ / ขาด) ปัดขึ้นที่ 3 ตำแหน่ง: งานของซื้อเก็บ 4 ตำแหน่งและเบิกจ่ายได้เมื่อสต็อกพอทุกรายการ
  // ถ้าปัดใกล้สุด ยอดสั่ง 1.333 จะไม่พอเบิก 1.3333 (ขาด 0.0003 แล้วเบิกจ่ายทั้งใบไม่ได้) · ปัดใกล้สุดที่ 4 ตำแหน่งก่อน (กันเศษทศนิยมของเครื่อง) แล้วปัดขึ้นที่ 3 ตำแหน่ง
  // กฎเดียวกับ up3 ใน rubberflow-rules.js (ยอดเคมีในหน้าต่างสั่งซื้อเดียวกัน)
  const partUp3 = (n) => Math.ceil(Math.round(n * 1e4) / 10 - 1e-9) / 1e3 || 0;
  // งานของซื้อที่ยังเบิกจ่ายไม่ครบของใบที่ปล่อยผลิตอยู่ (released / in_progress) · ส่วนที่เหลือของงาน = แผน - ที่เบิกจ่ายแล้ว (ไม่ติดลบ: งานที่เบิกเกินเป็น done แล้ว)
  const openPartJobs = (jobs, orders) => {
    const statusOf = new Map((orders ?? []).map((order) => [order.id, order.status]));
    return (jobs ?? []).filter((job) => job.dept === "ST" && job.kind === "PURCHASED" && job.status !== "done" && PART_OPEN_ORDER.includes(statusOf.get(job.orderId)));
  };
  const partLeft = (job) => Math.max(0, Number(job.qtyPlanned) - Number(job.qtyDone || 0));
  // จองแล้วต่อรหัส = ที่ใบ PI ที่ปล่อยผลิตแล้วยังไม่ได้เบิกจ่ายต้องใช้ (exceptOrderId = ข้ามใบนี้ ใช้ตอนคิดความต้องการของใบนั้นเอง)
  function partReserved(jobs, orders, exceptOrderId = null) {
    const reserved = new Map();
    for (const job of openPartJobs(jobs, orders)) if (job.orderId !== exceptOrderId) reserved.set(job.itemCode, (reserved.get(job.itemCode) || 0) + partLeft(job));
    return reserved;
  }
  // กฎของบรรทัดใบสั่งซื้อเป็นของ RubberFlow (modules/rubberflow-rules.js poLine* โหลดก่อนไฟล์นี้ · ใน Node require ไฟล์ข้างกัน)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const poRules = () => (isNode ? require("./rubberflow-rules.js") : root.MNP_RUBBERFLOW_RULES);
  // สั่งค้างรับต่อรหัส = ยอดที่ยังค้างรับ (poLineOpen) ของบรรทัดของซื้อ (source bom) ในใบสั่งซื้อสถานะ ordered
  // รับไม่ครบยังค้างส่วนที่เหลือ จนกว่าจะรับครบหรือ ST ปิดยอดที่เหลือ (20261128020000)
  function partOnOrder(purchaseOrders) {
    const onOrder = new Map();
    const { poLineOpen } = poRules();
    for (const po of purchaseOrders ?? []) {
      if (po.status !== "ordered") continue;
      for (const line of po.lines ?? []) {
        const open = line.source === "bom" ? poLineOpen(line) : 0;
        if (open > 0) onOrder.set(line.materialCode, (onOrder.get(line.materialCode) || 0) + open);
      }
    }
    return onOrder;
  }
  // คืนของซื้อ: ยอดที่คืนไปแล้วของ (เลข PI, รหัส) = ผลรวมประวัติ 'return' ตั้งแต่ประวัติ 'issue' ล่าสุดของคู่นี้ (ตรงกับ private.bom_part_returned: หลังยกเลิกการเบิกจ่ายแล้วเบิกจ่ายใหม่ ของเหลือรอบก่อนไม่นับ)
  // stockMoves ต้องเรียงตามลำดับเกิดเหตุการณ์ (เก่า → ใหม่) เหมือน snapshot ของฐานข้อมูล
  function partReturned(stockMoves, piNo, itemCode) {
    let total = 0;
    for (const move of stockMoves ?? []) {
      if (move.ref !== piNo || move.itemCode !== itemCode) continue;
      if (move.kind === "issue") total = 0;
      else if (move.kind === "return") total += Number(move.qty) || 0;
    }
    return Math.round(total * 1e4) / 1e4;
  }
  // แผนกที่รับของซื้อของใบ = แผนกเจ้าของชิ้นพ่อที่ใช้ของซื้อนั้นในการระเบิด BOM ของใบ (พ่อเป็นตัวสินค้า FG = PK) · คืน Map(รหัสของซื้อ → แผนกเรียงตามผังงาน) · ใบไม่มี explosion = Map ว่าง
  // งานของซื้อมีหนึ่งงานต่อรหัสต่อใบ (เบิกจ่ายทั้งใบรวมกัน) ของซื้อที่หลายแผนกใช้จึงได้หลายแผนกในรายการเดียว
  function partReceivers(order) {
    const lines = Array.isArray(order?.explosion) ? order.explosion : [];
    const producerOf = new Map(lines.map((line) => [`${line.fgCode}|${line.itemCode}`, line.producerDept]));
    const sets = new Map();
    for (const line of lines) {
      if (line.kind !== "PURCHASED" || !line.parentCode) continue;
      const dept = line.level <= 1 ? "PK" : producerOf.get(`${line.fgCode}|${line.parentCode}`) || "PK";
      (sets.get(line.itemCode) ?? sets.set(line.itemCode, new Set()).get(line.itemCode)).add(dept);
    }
    return new Map([...sets].map(([code, depts]) => [code, [...depts].sort((a, b) => flowStepOf(a) - flowStepOf(b) || a.localeCompare(b))]));
  }
  // จัดบรรทัดของซื้อ (มี itemCode) ตามแผนกที่รับ: หนึ่งกลุ่มต่อชุดแผนกเดียวกัน เรียงตามลำดับในผังงาน · ไม่รู้แผนก (depts ว่าง) ไว้ท้าย · ลำดับบรรทัดในกลุ่มคงเดิม
  function partReceiverGroups(order, lines) {
    const receivers = partReceivers(order);
    const groups = new Map();
    for (const line of lines) {
      const depts = receivers.get(line.itemCode) ?? [];
      const key = depts.join("+");
      (groups.get(key) ?? groups.set(key, { depts, lines: [] }).get(key)).lines.push(line);
    }
    const rank = (group) => (group.depts.length ? flowStepOf(group.depts[0]) : 99);
    return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.depts.join("+").localeCompare(b.depts.join("+")));
  }
  // รายการของซื้อที่เบิกจ่ายแล้วของใบ (งาน ST / PURCHASED ที่ done หรือเบิกไปบางส่วน รวมต่อรหัส) พร้อมยอดที่คืนไปแล้วและที่ยังคืนได้ · เรียงตามรหัส
  // partial = บรรทัดยังเบิกไม่ครบ (งานยังไม่ done) ของใบที่ยังไม่ปิด: ยกเลิกการเบิกจ่ายคืนยอดนี้ได้ แต่คืนของเหลือไม่ได้
  // ใบที่ปิดแล้ว (completed) หรือยกเลิกแล้ว (cancelled) เบิกส่วนที่เหลือ / ยกเลิกการเบิกจ่ายไม่ได้แล้ว บรรทัดที่เบิกไม่ครบจึงไม่ใช่ partial (คืนของเหลือได้เหมือนบรรทัดที่ done) · ตรงกับ private.bom_return_parts ของ 20261123020000
  // ยอดเบิก (issued) = qtyDone รวมยอดที่เบิกเกินแผน · data.orders ใช้ดูสถานะใบ (ไม่ส่ง = ถือว่ายังไม่ปิด)
  function partReturnLines(data, orderId) {
    const { jobs = [], stockMoves = [], orders = [] } = data ?? {};
    // ใบที่ยกเลิกแล้ว (20261128010000) คืนของเหลือได้เหมือนใบที่ปิดแล้ว (งานของใบยังอยู่ เบิกต่อ / ยกเลิกการเบิกจ่ายไม่ได้)
    const closed = ["completed", "cancelled"].includes((orders ?? []).find((order) => order.id === orderId)?.status);
    const byItem = new Map();
    for (const job of jobs) {
      if (job.orderId !== orderId || job.dept !== "ST" || job.kind !== "PURCHASED" || !(job.status === "done" || Number(job.qtyDone) > 0)) continue;
      const line = byItem.get(job.itemCode) ?? { itemCode: job.itemCode, name: job.name, uom: job.uom, issued: 0, partial: false };
      line.issued += Number(job.qtyDone) || 0;
      if (job.status !== "done" && !closed) line.partial = true;
      byItem.set(job.itemCode, line);
    }
    return [...byItem.values()].sort((a, b) => (a.itemCode < b.itemCode ? -1 : a.itemCode > b.itemCode ? 1 : 0)).map((line) => {
      const issued = Math.round(line.issued * 1e4) / 1e4;
      const returned = partReturned(stockMoves, orderId, line.itemCode);
      return { ...line, issued, returned, returnable: Math.max(0, Math.round((issued - returned) * 1e4) / 1e4) };
    });
  }
  // ---------- สินค้าสำเร็จรูป (FG) ของใบ PI: คลังสินค้า (WH) รับเข้า ส่งมอบลูกค้า และสต็อกสินค้าสำเร็จรูปที่ใบร่างอื่นใช้ได้ ----------
  // fgMoves = { id, orderId, fgCode, kind: receive | deliver | close | transfer | untransfer | unreceive | undeliver, qty, note, at, by, fromOrderId?, reversesId? } เพิ่มต่ออย่างเดียว (โหมดฐานข้อมูล: เซิร์ฟเวอร์เขียนเอง)
  // unreceive / undeliver = ย้อนรับเข้า / ย้อนส่งมอบทั้งแถว (reversesId = id ของแถวเดิม note = เหตุผล) โดยผู้จัดการแผนก WH หรือ admin (20261128020000) · ยอดทุกตัวหักแถวย้อนแล้ว
  // close = ปิดใบเมื่อรับไม่ครบ (qty 0, note = เหตุผล) · transfer / untransfer = ใบ orderId รับสินค้าจากสต็อกของใบ fromOrderId ตอนปล่อยผลิต / คืนกลับตอนยกเลิกหรือเปิดใบกลับมาแก้
  // ต่อใบ O รหัส X: own = Σ receive − Σ unreceive (รับจากงาน PK ของใบนี้) · in = Σ transfer − Σ untransfer ของใบนี้ (ได้จากสต็อก) · out = Σ transfer − Σ untransfer ที่ fromOrderId = O (ให้ใบอื่นไปแล้ว) · delivered = Σ deliver − Σ undeliver · have = own + in
  // รับ ≤ ยอดที่ PK รายงานของสินค้านั้น (เทียบกับ own) · ส่งมอบ ≤ have − out · have ≥ ที่สั่งทุกสินค้าและทุกงานผลิตเสร็จ = ใบปิดเอง (งานผลิตยังเปิด = WH ปิดใบเองเมื่องานเสร็จครบ)
  // สต็อกสินค้าสำเร็จรูป (free) = max(0, have − out − max(ที่สั่ง, ส่งมอบแล้ว)) ของใบที่ปล่อยผลิตแล้ว (released / in_progress / completed): ของที่ใบนั้นยังติดค้างลูกค้าของตัวเองไม่นับ
  const fgRound = (n) => Math.round(Number(n) * 1e4) / 1e4;
  const FG_EPS = 1e-9;
  const FG_STOCK_STATUS = Object.freeze(["released", "in_progress", "completed"]);
  // ใบที่ยกเลิกแล้ว (20261128010000): ของที่ใบรับเข้าคลังเองอยู่ในคลังต่อเป็นสต็อก นับเป็นใบที่ถือของโดยจำนวนสั่ง = 0 (ตรงกับ private.bom_fg_free) · ใบที่ยกเลิกรับเข้า / ส่งมอบเองไม่ได้
  const fgHolds = (order) => FG_STOCK_STATUS.includes(order?.status) || order?.status === "cancelled";
  // ใบที่ฝ่ายขายยกเลิกกลางทางแล้วฝ่ายวางแผนเลือกผลิตต่อจนจบส่ง WH (salesCancelChoice continue · 20261226010000): นับสั่ง = 0 เหมือนใบที่ยกเลิก
  // ของที่ใบมีและรับเข้าต่อจากนี้จึงเป็นสต็อกสินค้าสำเร็จรูปที่ใบอื่นใช้ได้ (ตรงกับ private.bom_fg_free)
  const fgOrderedFor = (order, qty) => (order?.status === "cancelled" || order?.salesCancelChoice === "continue" ? 0 : qty);
  const fgKey = (orderId, code) => `${orderId}\u0000${code}`;
  const FG_ZERO = Object.freeze({ own: 0, inn: 0, out: 0, delivered: 0 });
  // ยอดรวมของประวัติต่อ (ใบ, รหัส) → ฟังก์ชันอ่านค่า { own, inn, out, delivered }
  function fgLedger(fgMoves) {
    const rows = new Map();
    const row = (orderId, code) => { const key = fgKey(orderId, code); if (!rows.has(key)) rows.set(key, { own: 0, inn: 0, out: 0, delivered: 0 }); return rows.get(key); };
    for (const move of fgMoves ?? []) {
      const qty = Number(move.qty) || 0;
      if (move.kind === "receive") row(move.orderId, move.fgCode).own += qty;
      else if (move.kind === "unreceive") row(move.orderId, move.fgCode).own -= qty;
      else if (move.kind === "deliver") row(move.orderId, move.fgCode).delivered += qty;
      else if (move.kind === "undeliver") row(move.orderId, move.fgCode).delivered -= qty;
      else if (move.kind === "transfer" || move.kind === "untransfer") {
        const sign = move.kind === "transfer" ? 1 : -1;
        row(move.orderId, move.fgCode).inn += sign * qty;
        if (move.fromOrderId) row(move.fromOrderId, move.fgCode).out += sign * qty;
      }
    }
    const read = (orderId, code) => {
      const found = rows.get(fgKey(orderId, code));
      return found ? { own: fgRound(found.own), inn: fgRound(found.inn), out: fgRound(found.out), delivered: fgRound(found.delivered) } : FG_ZERO;
    };
    read.keys = () => [...rows.keys()].map((key) => key.split("\u0000"));
    return read;
  }
  const orderedByCode = (order) => {
    const ordered = new Map();
    for (const item of order?.items ?? []) ordered.set(item.fgCode, fgRound((ordered.get(item.fgCode) ?? 0) + (Number(item.qty) || 0)));
    return ordered;
  };
  const fgFreeOf = (ordered, f) => Math.max(0, fgRound(f.own + f.inn - f.out - Math.max(ordered, f.delivered)));
  // รหัสที่ใบนับคงคลังไว้ที่ไม่ใช่สินค้าของใบเอง (ยอดชิ้นงานค้างในไลน์) · ยอดของตัวสินค้า (ใช้จากสต็อกสินค้าสำเร็จรูป) แยกต่างหาก
  const countedCodes = (order) => Object.keys(order?.stockCounts ?? {}).filter((code) => !(order.items ?? []).some((item) => item.fgCode === code));
  // ลำดับแผนกตามผังงาน (แผนกที่ไม่อยู่ในผังไปท้าย)
  const flowIndex = (dept) => { const at = FLOW_DEPTS.indexOf(dept); return at === -1 ? FLOW_DEPTS.length : at; };
  function fgPosition(data, order) {
    const { jobs = [], fgMoves = [] } = data ?? {};
    const figures = fgLedger(fgMoves);
    const moves = fgMoves.filter((move) => move.orderId === order.id);
    const pkJobs = jobs.filter((job) => job.orderId === order.id && job.dept === "PK");
    // PK → WH (20261224010000): WH รับได้ไม่เกินที่ PK ส่งให้ WH แล้ว (ไม่นับยกเลิก) · เพดาน = min(ยอดที่ PK ทำ, ที่ PK ส่ง) − ที่รับแล้ว (ตรงกับ private.bom_fg_move)
    const sends = (data?.grHandovers ?? []).filter((row) => row.orderId === order.id && (row.toDept ?? "PK") === "WH" && row.status !== "cancelled");
    // ใบที่ฝ่ายขายยกเลิกกลางทาง (salesCancelAt · รอตัดสิน / ผลิตต่อ): ส่งมอบให้ลูกค้าของใบไม่ได้ (ตรงกับ app_bom_save_master) ไม่มีของค้างส่งลูกค้า
    const forCustomer = order.salesCancelAt === undefined || order.salesCancelAt === null;
    const products = [...orderedByCode(order)].map(([fgCode, qty]) => {
      const f = figures(order.id, fgCode);
      const pkDone = fgRound(pkJobs.filter((job) => job.kind === "FG" && job.itemCode === fgCode).reduce((sum, job) => sum + (Number(job.qtyDone) || 0), 0));
      const pkSent = fgRound(sends.filter((row) => row.itemCode === fgCode).reduce((sum, row) => sum + (Number(row.qty) || 0), 0));
      const have = fgRound(f.own + f.inn);
      const deliverable = forCustomer ? Math.max(0, fgRound(have - f.out - f.delivered)) : 0;
      return {
        fgCode, ordered: qty, pkDone, pkSent,
        received: f.own, own: f.own, fromStock: f.inn, givenAway: f.out, have, delivered: f.delivered,
        free: fgHolds(order) ? fgFreeOf(fgOrderedFor(order, qty), f) : 0,
        receivable: Math.max(0, fgRound(Math.min(pkDone, pkSent) - f.own)),
        deliverable,
        // ส่วนที่ลูกค้าของใบนี้ยังรอ (ส่งมอบได้และยังไม่ครบตามที่สั่ง) · ส่วนที่ส่งมอบได้เกินนี้คือสต็อกสินค้าสำเร็จรูปของใบ (ส่งให้ลูกค้าได้หรือเก็บไว้ให้ใบอื่น)
        owed: Math.min(deliverable, Math.max(0, fgRound(qty - f.delivered))),
      };
    });
    const open = order.status === "released" || order.status === "in_progress";
    const pkAllDone = pkJobs.every((job) => job.status === "done");
    // ใบที่ไม่มีงาน PK เลย pkAllDone เป็นจริงแบบว่างเปล่า: ปิดแบบรับไม่ครบต้องมีงาน PK อย่างน้อยหนึ่งงาน (ฐานข้อมูลยอมให้ปิดได้ จึงฝั่งหน้าจอเข้มกว่า)
    const hasPkJobs = pkJobs.length > 0;
    // งานผลิต = ทุกงานของใบยกเว้นการเบิกของซื้อ (ST / PURCHASED) · ใบปิดได้ (รับครบ ปิดใบ ปิดรับไม่ครบ) เมื่อทุกงานผลิตเสร็จเท่านั้น (20261125010000)
    // openDepts = แผนกที่ยังมีงานผลิตไม่เสร็จ เรียงตามผังงาน · ใบที่ไม่มีงานผลิตเลยถือว่าเสร็จครบ
    const openDepts = [...new Set(jobs.filter((job) => job.orderId === order.id && !(job.dept === "ST" && job.kind === "PURCHASED") && job.status !== "done").map((job) => job.dept))]
      .sort((a, b) => flowIndex(a) - flowIndex(b) || (a < b ? -1 : a > b ? 1 : 0));
    const productionDone = openDepts.length === 0;
    const anyHave = products.some((product) => product.have > 0);
    const allReceived = products.length > 0 && products.every((product) => product.have + FG_EPS >= product.ordered);
    // แถว close ของใบที่มีของครบ = ปิดใบเมื่อรับครบ (closeOrder ข้อความของเซิร์ฟเวอร์) · ของไม่ครบ = ปิดรับไม่ครบ (เหตุผลของ WH) · ใบที่ปิดแล้วมีของเพิ่มได้แต่ไม่ลด จึงแยกได้เสมอ
    // ใบที่เปิดกลับเพราะย้อนรับเข้า (20261128020000) ยังมีแถว close เดิมในประวัติ: นับเฉพาะใบที่ปิดอยู่จริง
    const closeMove = order.status === "completed" ? moves.filter((move) => move.kind === "close").sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0)).at(-1) ?? null : null;
    const closeInfo = closeMove ? { reason: closeMove.note, at: closeMove.at, by: closeMove.by } : null;
    return {
      products,
      pkAllDone,
      hasPkJobs,
      anyReceived: products.some((product) => product.own > 0),
      anyHave,
      anyFromStock: products.some((product) => product.fromStock > 0),
      anyReceivable: products.some((product) => product.receivable > 0),
      anyDeliverable: products.some((product) => product.deliverable > 0),
      anyOwed: products.some((product) => product.owed > FG_EPS),
      anyFree: products.some((product) => product.free > FG_EPS),
      // มีของครบทุกสินค้าตามที่สั่ง (รับเอง + ได้จากสต็อก) · ใบปิดเองเมื่อรับครั้งนั้น (ถ้าทุกงานผลิตเสร็จแล้ว) หรือตอนปล่อยผลิต
      allReceived,
      openDepts,
      productionDone,
      // รับครบแล้วแต่ยังมีงานผลิตเปิด: ใบยังไม่ปิด รอแผนกใน openDepts ปิดงาน (รายงานให้เสร็จ หรือฝ่ายวางแผนปิดงานพร้อมเหตุผล)
      waitingProduction: open && allReceived && !productionDone,
      // ปิดใบได้ (closeOrder โดยคลังสินค้า WH): รับครบและทุกงานผลิตเสร็จ แต่ใบยังเปิด (รับครบก่อนงานสุดท้ายเสร็จ ใบจึงไม่ได้ปิดเองตอนรับ)
      canClose: open && allReceived && productionDone,
      // ปิดใบรับไม่ครบได้: ทุกงานผลิตเสร็จ (งาน PK อย่างน้อยหนึ่งงาน) PK ทำเท่าไรรับเข้าครบเท่านั้น และยังมีสินค้าที่ยังมีของน้อยกว่าที่สั่ง
      canCloseShort: open && hasPkJobs && pkAllDone && productionDone && products.every((product) => Math.abs(product.own - product.pkDone) <= FG_EPS) && products.some((product) => product.have + FG_EPS < product.ordered),
      // รับเข้าคลังครบตามที่ PK ทำแล้วแต่ยังน้อยกว่าที่สั่ง และปิดใบ (รับไม่ครบ) ยังไม่ได้เพราะยังมีงานผลิตเปิด (PK ยังรายงานเพิ่มได้ หรือแผนกอื่นยังไม่ปิดงาน) · ใช้บอกฝ่ายวางแผนว่าคลังสินค้า (WH) รออะไรอยู่
      waitingShort: open && hasPkJobs && !productionDone && products.some((product) => product.own > 0) && products.every((product) => Math.abs(product.own - product.pkDone) <= FG_EPS) && products.some((product) => product.have + FG_EPS < product.ordered),
      // ส่งมอบแล้ว (คำนวณ ไม่มีช่องเก็บ): ใบปิดแล้ว มีของอย่างน้อยหนึ่งสินค้า และลูกค้าไม่เหลือส่วนที่รอ
      fullyDelivered: order.status === "completed" && anyHave && products.every((product) => product.owed <= FG_EPS),
      waitingDelivery: order.status === "completed" && products.some((product) => product.owed > FG_EPS),
      // ใบที่ได้สินค้าจากสต็อกครบทุกสินค้าจึงไม่มีงานผลิตเลย (ปล่อยผลิตแล้วปิดทันที ไปที่ส่งมอบ)
      coveredByStock: order.status === "completed" && !jobs.some((job) => job.orderId === order.id) && products.length > 0 && products.every((product) => product.fromStock + FG_EPS >= product.ordered),
      shortClose: closeInfo && !allReceived ? closeInfo : null,
      fullClose: closeInfo && allReceived ? closeInfo : null,
      // ประวัติของใบนี้: แถวของใบเอง และแถวที่ใบนี้เป็นต้นทางของสต็อก (ให้ใบอื่น / ใบอื่นคืนกลับ)
      moves: fgMoves.filter((move) => move.orderId === order.id || (move.fromOrderId && move.fromOrderId === order.id)).sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)),
      // id ของแถวรับเข้า / ส่งมอบที่ถูกย้อนแล้ว (แสดงจางพร้อม "ถูกย้อน" และย้อนซ้ำไม่ได้)
      reversedIds: moves.filter((move) => move.reversesId).map((move) => move.reversesId),
    };
  }
  // ย้อนรับเข้าคลัง / ย้อนส่งมอบหนึ่งแถวทั้งแถว (ตรงกับ private.bom_fg_reverse ของ 20261128020000 และ mock ของ harness): คืน null เมื่อย้อนได้ ไม่เช่นนั้นข้อความไทยที่บอกเหตุผล
  // ย้อนได้เฉพาะแถว receive / deliver ของใบนี้ที่ยังไม่ถูกย้อน ของใบที่ปล่อยผลิตแล้ว (ใบที่ยกเลิกไม่ได้) · ย้อนรับเข้า: ที่เหลือ (have − แถวนี้ − out) ต้องไม่น้อยกว่าที่ส่งมอบแล้ว
  // และถ้าใบอื่นหยิบสต็อกของใบนี้ไปแล้ว (out > 0) ต้องไม่น้อยกว่าจำนวนสั่ง · ย้อนส่งมอบไม่มีด่านยอด
  function fgReverseBlock(data, order, move) {
    if (!order || !move || move.orderId !== order.id || !["receive", "deliver"].includes(move.kind)) return "ย้อนได้เฉพาะรายการรับเข้าคลังหรือส่งมอบของใบนี้";
    if ((data?.fgMoves ?? []).some((row) => row.reversesId && row.reversesId === move.id)) return "รายการนี้ถูกย้อนไปแล้ว";
    if (!FG_STOCK_STATUS.includes(order.status)) return order.status === "cancelled" ? "ใบที่ยกเลิกแล้วย้อนรายการไม่ได้" : "ใบนี้ยังไม่ได้ปล่อยผลิต";
    if (move.kind === "receive") {
      const f = fgLedger(data?.fgMoves)(order.id, move.fgCode);
      const ordered = orderedByCode(order).get(move.fgCode) ?? 0;
      const left = fgRound(f.own + f.inn - f.out - (Number(move.qty) || 0));
      // เหตุผลที่ปฏิเสธ (เงื่อนไขเท่ากับ SQL): ข้อความส่งมอบใช้เมื่อยอดส่งมอบเป็นสาเหตุจริง (ส่งมอบแล้วและที่เหลือน้อยกว่า) ไม่งั้นถ้าใบอื่นใช้สต็อกไปใช้ข้อความของใบอื่น
      if (f.delivered > FG_EPS && left + FG_EPS < f.delivered) return `ส่งมอบ ${move.fgCode} ไปแล้ว ${fmtQty(f.delivered)} ย้อนรับเข้านี้แล้วจะเหลือ ${fmtQty(left)} ให้ย้อนการส่งมอบก่อน`;
      if (f.out > FG_EPS && left + FG_EPS < ordered) return `ใบอื่นใช้สต็อก ${move.fgCode} ของใบนี้ไปแล้ว ${fmtQty(f.out)} ย้อนรับเข้านี้แล้วของไม่พอจำนวนสั่ง ให้ใบที่ใช้สต็อกยกเลิกหรือเปิดกลับมาแก้ก่อน`;
      if (left + FG_EPS < f.delivered) return `ย้อนรับเข้านี้แล้วจะเหลือ ${fmtQty(left)} ${move.fgCode} น้อยกว่าที่ส่งมอบแล้ว`;
    }
    return null;
  }
  // ย้อนรับเข้าแถวนี้แล้วใบที่ปิดอยู่จะเปิดกลับเป็นกำลังผลิตหรือไม่ (มีสินค้าที่ของไม่ครบจำนวนสั่งหลังย้อน)
  function fgReverseReopens(data, order, move) {
    if (order?.status !== "completed" || move?.kind !== "receive") return false;
    const figures = fgLedger(data?.fgMoves);
    return [...orderedByCode(order)].some(([code, qty]) => {
      const f = figures(order.id, code);
      return fgRound(f.own + f.inn - (code === move.fgCode ? Number(move.qty) || 0 : 0)) + FG_EPS < qty;
    });
  }
  // สต็อกสินค้าสำเร็จรูปที่ใช้ได้ต่อรหัส → Map รหัส → [{ orderId, free, releasedAt }] เรียงใบที่ปล่อยผลิตก่อนมาก่อน (releasedAt แล้วเลข PI) · ใช้ตอนปล่อยผลิตเพื่อรับของจากต้นทางเรียงลำดับนี้
  function fgFreeList(data) {
    const figures = fgLedger(data?.fgMoves);
    const byCode = new Map();
    for (const order of data?.orders ?? []) {
      if (!fgHolds(order)) continue;
      for (const [code, qty] of orderedByCode(order)) {
        const free = fgFreeOf(fgOrderedFor(order, qty), figures(order.id, code));
        if (free <= FG_EPS) continue;
        if (!byCode.has(code)) byCode.set(code, []);
        byCode.get(code).push({ orderId: order.id, free, releasedAt: Number(order.releasedAt) || 0 });
      }
    }
    for (const list of byCode.values()) list.sort((a, b) => a.releasedAt - b.releasedAt || (a.orderId < b.orderId ? -1 : a.orderId > b.orderId ? 1 : 0));
    return byCode;
  }
  // สินค้าสำเร็จรูปคงคลังต่อรหัส (ทุกใบ): { fgCode, onHand, free, orders, freeOrders }
  // onHand = Σ รับ − Σ ส่งมอบ (ของที่อยู่ในคลังจริง · การโอนระหว่างใบไม่เปลี่ยนยอด) · free = สต็อกสินค้าสำเร็จรูปที่ใบอื่นใช้ได้ (Σ free ของใบที่ปล่อยผลิตแล้ว)
  // orders = ใบที่ถือของอยู่ { orderId, qty } (qty = have − out − ส่งมอบแล้ว) · freeOrders = ส่วนที่ว่างของแต่ละใบ · เรียงตามรหัส
  function fgOnHand(data) {
    const figures = fgLedger(data?.fgMoves);
    const free = fgFreeList(data);
    const byCode = new Map();
    const row = (code) => { if (!byCode.has(code)) byCode.set(code, { fgCode: code, onHand: 0, orders: [] }); return byCode.get(code); };
    for (const [orderId, code] of figures.keys()) {
      const f = figures(orderId, code);
      const target = row(code);
      target.onHand += f.own - f.delivered;
      const held = fgRound(f.own + f.inn - f.out - f.delivered);
      if (held !== 0 && !target.orders.some((entry) => entry.orderId === orderId)) target.orders.push({ orderId, qty: held });
    }
    for (const code of free.keys()) row(code);
    const byId = (a, b) => (a.orderId < b.orderId ? -1 : a.orderId > b.orderId ? 1 : 0);
    return [...byCode.values()].sort((a, b) => (a.fgCode < b.fgCode ? -1 : a.fgCode > b.fgCode ? 1 : 0)).map((entry) => ({
      fgCode: entry.fgCode, onHand: fgRound(entry.onHand),
      free: fgRound((free.get(entry.fgCode) ?? []).reduce((sum, source) => sum + source.free, 0)),
      orders: entry.orders.sort(byId),
      freeOrders: (free.get(entry.fgCode) ?? []).map((source) => ({ orderId: source.orderId, qty: fgRound(source.free) })).sort(byId),
    }));
  }
  // ชิ้นที่ยังไม่มี BOM ของใบ (จากผลระเบิด BOM) พร้อมสินค้าที่ใช้ชิ้นนั้น เรียงตามลำดับรายการในใบ · ชิ้นที่เป็นสินค้าเองไม่มีสินค้าแม่ (fgs ว่าง)
  // ใช้ทั้งปุ่มในขั้นปล่อยผลิต (เปิด BOM ของสินค้าตัวแรก) และหน้าสร้าง BOM (บอกว่าชิ้นนี้อยู่ในสินค้าไหนบ้างของใบ)
  function noBomInOrder(order) {
    const fgOrder = [...new Set((order?.items ?? []).map((item) => item.fgCode))];
    const at = (fgCode) => { const index = fgOrder.indexOf(fgCode); return index < 0 ? fgOrder.length : index; };
    const byCode = new Map();
    for (const line of order?.explosion ?? []) {
      if (!line.noBom) continue;
      if (!byCode.has(line.itemCode)) byCode.set(line.itemCode, new Set());
      if (line.fgCode && line.fgCode !== line.itemCode) byCode.get(line.itemCode).add(line.fgCode);
    }
    const rows = [...byCode].map(([code, fgs]) => ({ code, fgs: [...fgs].sort((a, b) => at(a) - at(b) || a.localeCompare(b)).map((fgCode) => ({ fgCode, itemNo: at(fgCode) + 1 })) }));
    const first = (row) => (row.fgs.length ? at(row.fgs[0].fgCode) : at(row.code));
    return rows.sort((a, b) => first(a) - first(b) || a.code.localeCompare(b.code));
  }
  // สต็อกสินค้าสำเร็จรูปสำหรับใบร่างที่ถาม ต่อสินค้าของใบ: stock = สต็อกของรหัสนี้ทั้งระบบ · taken = ที่ใบร่างอื่นที่คำนวณของก่อนใบนี้ (draftBefore) ตั้งใช้ไว้แล้ว (ใบที่ปล่อยผลิตก่อนได้ของก่อน)
  // available = stock − taken · max = ยอดสูงสุดที่ตั้งได้ (ไม่เกินจำนวนสั่ง) · planned = ยอดที่ฝ่ายวางแผนบันทึกไว้ในใบนี้ (null = ยังไม่ได้บันทึก) · ใบร่างที่ยังไม่ได้ระเบิด BOM ไม่มีใบไหนมาก่อน
  function fgStockForDraft(data, order) {
    const free = new Map(fgOnHand(data).map((entry) => [entry.fgCode, entry.free]));
    const anchored = order?.status === "draft" && order.explosion?.length ? order : null;
    const earlier = anchored ? (data?.orders ?? []).filter((other) => other.status === "draft" && other.id !== order.id && other.explosion?.length && draftBefore(other, anchored)) : [];
    return [...orderedByCode(order)].map(([fgCode, ordered]) => {
      const stock = free.get(fgCode) ?? 0;
      const taken = fgRound(earlier.reduce((sum, other) => sum + Math.min(Math.max(0, Number(other.stockCounts?.[fgCode]) || 0), orderedByCode(other).get(fgCode) ?? 0), 0));
      const available = Math.max(0, fgRound(stock - taken));
      const saved = order.stockCounts?.[fgCode];
      return { fgCode, ordered, stock, taken, available, planned: saved === undefined || saved === null || saved === "" ? null : Number(saved) || 0, max: fgRound(Math.min(ordered, available)) };
    });
  }
  // ใบที่ได้สินค้าจากสต็อกแล้ว: ยกเลิก/เปิดกลับมาแก้ได้เมื่อยังไม่ส่งมอบและยังไม่ได้ให้ใบอื่น (คืนสต็อกให้ใบต้นทางเอง)
  // took = [{ fgCode, fromOrderId, qty }] ที่ได้สุทธิจากแต่ละใบต้นทาง (ยอดที่ต้องคืน) · givenAway = [{ fgCode, orderId, qty }] ที่ใบนี้ให้ใบอื่นไปสุทธิ · blocked = ยกเลิก/เปิดกลับมาแก้ไม่ได้
  function fgStockLock(data, order) {
    const moves = data?.fgMoves ?? [];
    const net = (filter, keyOf) => {
      const sums = new Map();
      for (const move of moves) {
        if ((move.kind !== "transfer" && move.kind !== "untransfer") || !filter(move)) continue;
        const key = keyOf(move);
        sums.set(key, (sums.get(key) ?? 0) + (move.kind === "transfer" ? 1 : -1) * (Number(move.qty) || 0));
      }
      return sums;
    };
    const took = [...net((move) => move.orderId === order.id, (move) => `${move.fromOrderId}\u0000${move.fgCode}`)]
      .map(([key, qty]) => ({ fromOrderId: key.split("\u0000")[0], fgCode: key.split("\u0000")[1], qty: fgRound(qty) })).filter((entry) => entry.qty > FG_EPS)
      .sort((a, b) => (a.fromOrderId < b.fromOrderId ? -1 : a.fromOrderId > b.fromOrderId ? 1 : 0) || (a.fgCode < b.fgCode ? -1 : a.fgCode > b.fgCode ? 1 : 0));
    const givenAway = [...net((move) => move.fromOrderId === order.id, (move) => `${move.orderId}\u0000${move.fgCode}`)]
      .map(([key, qty]) => ({ orderId: key.split("\u0000")[0], fgCode: key.split("\u0000")[1], qty: fgRound(qty) })).filter((entry) => entry.qty > FG_EPS);
    const delivered = moves.some((move) => move.orderId === order.id && move.kind === "deliver");
    return { took, givenAway, delivered, blocked: delivered || givenAway.length > 0 };
  }
  // เส้นยาง (RB) ที่นับเป็นเส้นหรือม้วน ผลิตได้ทีละเส้น/ม้วนเต็ม: ปัดขึ้น (เผื่อเศษทศนิยมจากการคูณ 1e-6) · ชนิด/หน่วยอื่นคงเดิม
  const wholeRods = (kind, uom, qty) => (kind === "RB" && (uom === "rod" || uom === "roll") ? Math.ceil(Number(qty) - 1e-6) : qty);

  // ของซื้อที่ใบร่างอื่น (ระเบิด BOM แล้ว ยังไม่ปล่อยผลิต) ต้องใช้ ต่อรหัส → { qty, orders: [เลขใบ] } · ข้อมูลให้ดูที่ขั้นตรวจของเท่านั้น ใบร่างไม่จองของ (ของถูกจองเมื่อปล่อยผลิต = partReserved)
  // ลำดับการจองของใบร่าง: ใบที่คำนวณของ (explodedAt) ก่อนได้ก่อน เวลาเท่ากันเรียงตามเลขใบ · กด "คำนวณใหม่" แล้วได้ผลเท่าเดิมคงลำดับ แก้ใบหรือผลเปลี่ยนแล้วคำนวณใหม่ = ไปต่อท้าย
  const draftBefore = (a, b) => ((Number(a.explodedAt) || 0) !== (Number(b.explodedAt) || 0) ? (Number(a.explodedAt) || 0) < (Number(b.explodedAt) || 0) : String(a.id) < String(b.id));
  // side: "all" = ใบร่างอื่นทุกใบ · "earlier" / "later" = เฉพาะใบที่คำนวณก่อน / หลัง relativeTo (ใบร่างที่คำนวณแล้ว) · relativeTo ไม่ใช่ใบร่างที่คำนวณแล้ว: ไม่มีใบไหนมาก่อน
  function draftPartDemand(orders, exceptOrderId = null, { relativeTo = null, side = "all" } = {}) {
    const demand = new Map();
    const anchored = relativeTo?.status === "draft" && relativeTo.explosion?.length ? relativeTo : null;
    for (const order of orders ?? []) {
      if (order.status !== "draft" || order.id === exceptOrderId || !order.explosion?.length) continue;
      if (side !== "all" && (side === "earlier") !== Boolean(anchored && draftBefore(order, anchored))) continue;
      for (const entry of netRequirements(order.explosion, order.stockCounts)) {
        if (entry.kind !== "PURCHASED" || !(entry.required > 0)) continue;
        const row = demand.get(entry.itemCode) ?? { qty: 0, orders: [] };
        row.qty += entry.required;
        row.orders.push(order.id);
        demand.set(entry.itemCode, row);
      }
    }
    return demand;
  }
  // งาน RB ที่ใบร่างจะได้เมื่อปล่อยผลิต: กฎเดียวกับ releaseOrder ใน bom-actions.js (ยอดสุทธิหลังหักยอดนับ เส้น/ม้วนปัดขึ้นเต็ม) · ใช้ประเมินเคมีก่อนปล่อย
  function draftRubberJobs(order) {
    if (order?.status !== "draft" || !order.explosion?.length) return [];
    return netRequirements(order.explosion, order.stockCounts)
      .filter((entry) => MANUFACTURED.includes(entry.kind) && entry.kind !== "FG" && entry.dept === "RB" && entry.toMake > 0)
      .map((entry) => ({ itemCode: entry.itemCode, name: entry.name, uom: entry.uom, qtyPlanned: wholeRods(entry.kind, entry.uom, entry.toMake), qtyDone: 0 }));
  }

  function partNeeds(data, orderId) {
    const { jobs = [], orders = [], stock = [], purchaseOrders = [] } = data ?? {};
    const need = new Map();
    const meta = new Map();
    for (const job of openPartJobs(jobs, orders).filter((entry) => entry.orderId === orderId)) {
      need.set(job.itemCode, (need.get(job.itemCode) || 0) + partLeft(job));
      meta.set(job.itemCode, { name: job.name, uom: job.uom });
    }
    // ใบร่างที่ระเบิด BOM แล้ว (ยังไม่มีงาน): ความต้องการของซื้อ = ยอดที่ระเบิดได้ เท่ากับงานของซื้อที่จะถูกสร้างตอนปล่อยผลิต จึงตรวจและสั่งซื้อส่วนที่ขาดได้ก่อนปล่อย
    const draft = orders.find((order) => order.id === orderId && order.status === "draft");
    if (!need.size && draft?.explosion?.length) {
      for (const entry of netRequirements(draft.explosion, draft.stockCounts)) {
        if (entry.kind !== "PURCHASED" || !(entry.required > 0)) continue;
        need.set(entry.itemCode, entry.required);
        meta.set(entry.itemCode, { name: entry.name, uom: entry.uom });
      }
    }
    const reserved = partReserved(jobs, orders, orderId);
    // ใบร่างที่ถาม: ใบร่างอื่นที่คำนวณของก่อนใบนี้นับเป็นจองแล้วด้วย (คำนวณก่อน จองก่อน) · ใบที่ปล่อยผลิตแล้วไม่ถูกใบร่างจองตัดหน้า
    if (draft?.explosion?.length) {
      for (const [code, row] of draftPartDemand(orders, orderId, { relativeTo: draft, side: "earlier" })) reserved.set(code, (reserved.get(code) || 0) + row.qty);
    }
    const onOrder = partOnOrder(purchaseOrders);
    const rows = [...need.keys()].filter((code) => partUp3(need.get(code)) > 0).sort().map((code) => {
      const row = stock.find((entry) => entry.itemCode === code);
      const exactNeed = need.get(code);
      const needQty = partUp3(exactNeed);
      const onHandQty = partRound3(Number(row?.qty) || 0);
      const reservedQty = partRound3(reserved.get(code) || 0);
      const onOrderQty = partRound3(onOrder.get(code) || 0);
      // ขาดคิดจากยอดจริง (ไม่ใช่ยอดที่ปัดไว้แสดง) แล้วปัดขึ้น จำนวนสั่งตั้งต้นจึงไม่น้อยกว่าที่จะเบิกจ่าย
      const shortage = partUp3(Math.max(0, exactNeed - ((Number(row?.qty) || 0) - (reserved.get(code) || 0) + (onOrder.get(code) || 0))));
      // ใบนี้ขาด = ใบนี้ใบเดียวเทียบของที่มี + สั่งแล้ว (ไม่หักที่ใบอื่นจองไว้) · shortage = ที่ต้องสั่งซื้อจริงรวมทุกใบ (รวมที่ใบอื่นจองไว้ก่อน) ซึ่งไม่น้อยกว่า ownShort เสมอ
      const ownShort = partUp3(Math.max(0, exactNeed - ((Number(row?.qty) || 0) + (onOrder.get(code) || 0))));
      const safetyQty = Math.max(0, Number(row?.safetyQty) || 0);
      return { itemCode: code, name: meta.get(code)?.name ?? "", uom: meta.get(code)?.uom ?? "", needQty, onHandQty, reservedQty, onOrderQty, shortage, ownShort, safetyQty, orderQty: shortage > 0 ? ceilCountQty(partRound3(shortage + safetyQty), meta.get(code)?.uom) : 0 };
    });
    return { rows, anyShort: rows.some((row) => row.shortage > 0) };
  }
  // ของซื้อของใบที่ขาดเมื่อรวมทุกใบ (ขั้น 3 ของใบร่างนับแบบนี้): partNeeds + ความต้องการของใบร่างอื่นที่ยังไม่อยู่ในยอดจอง (ใบนี้ร่าง = ใบร่างที่คำนวณทีหลัง · ใบนี้ปล่อยผลิตแล้ว = ใบร่างทุกใบ)
  // ใช้บอกหลังปล่อยผลิตว่าของพอสำหรับใบนี้แต่ไม่พอเมื่อรวมใบร่างอื่น · คืนรายการที่ขาด [{ itemCode, short }]
  function partShortAllOrders(data, orderId) {
    const { orders = [] } = data ?? {};
    const draft = orders.find((order) => order.id === orderId && order.status === "draft");
    const other = draft?.explosion?.length ? draftPartDemand(orders, orderId, { relativeTo: draft, side: "later" }) : draftPartDemand(orders, orderId);
    return partNeeds(data, orderId).rows
      .map((row) => ({ itemCode: row.itemCode, short: partUp3(Math.max(0, row.needQty + (other.get(row.itemCode)?.qty || 0) - (row.onHandQty - row.reservedQty + row.onOrderQty))) }))
      .filter((row) => row.short > 0);
  }

  // ยอดสูงสุดที่แผนกก่อนหน้าส่งมาพอสำหรับงานนี้ (ใช้เตือนตอนรายงานผล ไม่ใช่กฎห้าม) · null = ไม่รู้
  // ต่อชิ้นลูกตรงของงาน: (ยอดนับของใบ + ยอดดีที่งานของชิ้นลูกในใบรายงานแล้ว) / ปริมาณลูกต่อ 1 ชิ้นแม่ · ยอดสูงสุด = ค่าน้อยสุดของทุกชิ้นลูก
  // ข้ามของซื้อ (PURCHASED) และสูตรยาง (CP) · null เมื่อใบไม่มีผลระเบิด BOM (แก้ใบแล้วผลถูกล้าง) ไม่มีชิ้นลูกที่นับได้ ชิ้นลูกถูกใช้ร่วมกับชิ้นแม่หลายตัว หรือชิ้นลูกไม่มีทั้งงานและยอดนับ
  function jobSupplyLimit(data, job) {
    const { orders = [], jobs = [] } = data ?? {};
    if (!job || job.kind === "PURCHASED") return null;
    const order = orders.find((entry) => entry.id === job.orderId);
    if (!order?.explosion?.length) return null;
    const entries = netRequirements(order.explosion, order.stockCounts);
    const self = entries.find((entry) => entry.itemCode === job.itemCode);
    if (!self) return null;
    let limit = Infinity;
    for (const child of self.children) {
      const entry = entries.find((candidate) => candidate.itemCode === child.code);
      if (!entry || entry.kind === "PURCHASED" || entry.kind === "CP" || !(child.qtyPerParent > 0)) continue;
      if (entry.parents.length > 1) return null;
      const made = jobs.filter((other) => other.orderId === order.id && other.itemCode === child.code && other.id !== job.id);
      if (!made.length && entry.stock === undefined) return null;
      // งานลูกนับไม่เกินแผนของมัน (min(ยอดดี, แผน)): ส่วนที่ทำเกินแผน เช่น แท่งที่รับเข้าคลัง SR เกินความต้องการของใบ ไปเป็นสต็อกกลาง ไม่ใช่ของใบนี้ (กันนับซ้ำ)
      limit = Math.min(limit, ((entry.stock ?? 0) + made.reduce((sum, other) => sum + Math.min(Number(other.qtyDone) || 0, Number(other.qtyPlanned) || 0), 0)) / child.qtyPerParent);
    }
    if (!Number.isFinite(limit)) return null;
    return ["count", "pack"].includes(UOMS[job.uom]?.kind) ? Math.floor(limit + 1e-6) : Math.round(limit * 1e4) / 1e4;
  }

  // ชื่อสินค้าที่ cloneFg ตั้งให้รุ่นใหม่ (ฐาน + แพ็กเกจ + ชุดสี): ป้ายของรุ่นเดิมที่ท้ายชื่อต้นแบบ " (แพ็กเกจ K)" ถูกตัดก่อนต่อป้ายใหม่ · ชื่อต้นแบบที่ไม่มีป้ายของตัวเอง (บรรยายแพ็กและสีของมันเองอยู่แล้ว) ไม่ถูกใช้ต่อ ใช้ "ฐานรหัส (ป้าย)" แทน
  const fgLabel = (pkg, colorSet) => [pkg ? `แพ็กเกจ ${pkg}` : "", colorSet ? `ชุดสี ${colorSet}` : ""].filter(Boolean).join(" ");
  // keepName = ชื่อต้นแบบที่ไม่มีป้ายของตัวเองยังใช้ต่อ (ใช้เมื่อผู้ใช้ไม่มีช่องแก้ชื่อ เช่น หน้าชุดสี/แพ็กเกจ ชื่อสินค้าจึงไม่หายเหลือแค่ฐานรหัส)
  function suggestFgName(source, pkg = "", colorSet = "", { keepName = false } = {}) {
    const name = String(source?.name ?? "").trim();
    const own = parseFgCode(source?.code);
    const ownTail = fgLabel(own.pkg, own.colorSet) ? ` (${fgLabel(own.pkg, own.colorSet)})` : "";
    const label = fgLabel(pkg, colorSet);
    const stripped = ownTail && name.endsWith(ownTail) ? name.slice(0, -ownTail.length).trim() : "";
    if (!label) {
      if (stripped) return stripped;
      // ต้นแบบมีแพ็กหรือชุดสีของตัวเองกลางชื่อ ("… แพ็กถุง ชุดสี Y (3 ชิ้น/ชุด)") แต่รหัสใหม่ไม่มี: ตัดคำบอกแพ็กและสีออก ไม่งั้นชื่อบอกแพ็ก/สีที่รหัสใหม่ไม่มี · ตัดแล้วว่างใช้ฐานรหัส
      if (!own.pkg && !own.colorSet) return name;
      const bare = name.replace(/\s*แพ็ก(?:เกจ\s+)?[^\s()]+/g, "").replace(/\s*ชุดสี\s+[^\s()]+/g, "").replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ").trim();
      return bare || own.base;
    }
    return stripped ? `${stripped} (${label})` : `${keepName && name ? name : own.base} (${label})`;
  }

  // ---------- CSV (เปิดใน Excel) ----------
  // ค่าที่ขึ้นต้นด้วย = + - @ ถูกนำหน้าด้วย ' กัน Excel ตีความเป็นสูตร (ชื่อจากชีต/ชื่อลูกค้าเป็นข้อความที่ผู้ใช้กรอก) ตัวเลขไม่ถูกแตะ
  const csvCell = (value) => {
    const text = typeof value === "number" ? String(value) : /^[=+\-@]/.test(String(value ?? "")) ? `'${value}` : String(value ?? "");
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const toCsv = (rows) => `﻿${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;

  // ---------- คลังแท่งยาว SR (ขั้น 05–06 ของผังงาน · 20261202010000_bom_sr_rod_store.sql) ----------
  // rodLots = หนึ่งแถวต่อล็อตตกแต่งของ RubberFlow ที่ WO ผูกงาน RB ของ BOM: pending (รอ SR รับ) → stored (รับผ่าน หรือ QA ให้ใช้) · held (รับแล้วไม่ผ่าน รอ QA) → returned / scrapped
  // rodMoves = ประวัติของแท่งที่ใช้ได้เท่านั้น (เพิ่มต่อท้าย เซิร์ฟเวอร์เขียน): ยอดของ "ถัง" (ล็อต, ใบเจ้าของ) = Σ qty ของแถวที่ lotId และ ownerOrderId ตรงกัน (null = สต็อกกลาง)
  // ถังของใบที่ปิด (completed) หรือยกเลิก (cancelled) เป็นสต็อกกลางโดยไม่ต้องมีแถวย้าย · แท่งที่กัก คืน RB หรือทิ้ง ไม่มีแถวเลย
  const ROD_EPS = 1e-9;
  const rodRound = (n) => Math.round(Number(n) * 1e4) / 1e4;
  const ROD_FREE_ORDER = Object.freeze(["completed", "cancelled"]);
  const ROD_SPEC_KEYS = Object.freeze(["thickness", "width", "weightPerM"]);
  const ROD_SPEC_LABEL = Object.freeze({ thickness: { label: "ความหนา", unit: "mm" }, width: { label: "ความกว้าง", unit: "mm" }, weightPerM: { label: "น้ำหนักต่อเมตร", unit: "g/m" } });
  const ROD_STATUS_LABEL = Object.freeze({ pending: "รอรับเข้าคลัง", held: "กักรอ QA ตัดสิน", stored: "อยู่ในคลัง", returned: "คืน RB แก้ไข", scrapped: "ทิ้ง", cancelled: "RB ยกเลิกล็อต" });
  const ROD_DECISION_LABEL = Object.freeze({ accept: "ใช้ได้ตามสภาพ", return: "คืน RB แก้ไข", scrap: "ทิ้ง" });
  const ownerKey = (owner) => (owner === undefined || owner === null || owner === "" ? null : String(owner));
  // ยอดของถัง (ล็อต, ใบเจ้าของ) · owner null = สต็อกกลาง
  function rodBalance(rodMoves, lotId, owner = null) {
    const key = ownerKey(owner);
    return rodRound((rodMoves ?? []).reduce((sum, move) => (move.lotId === lotId && ownerKey(move.ownerOrderId) === key ? sum + (Number(move.qty) || 0) : sum), 0));
  }
  // ถังเป็นสต็อกกลางหรือไม่: ไม่มีเจ้าของ หรือใบเจ้าของปิด / ยกเลิกแล้ว
  const rodOwnerFree = (orders, owner) => {
    const key = ownerKey(owner);
    if (key === null) return true;
    return ROD_FREE_ORDER.includes((orders ?? []).find((order) => order.id === key)?.status);
  };
  // ช่องจัดเก็บ (20270301010000 · bom_rod_moves.slot): ข้อความที่ SR พิมพ์เอง ตัดช่องว่างหัวท้ายและเป็นตัวพิมพ์ใหญ่ (ตรงกับ upper(btrim(x)) ของฐานข้อมูล) · 1-40 ตัวอักษรเมื่อเขียนใหม่
  // ยอดของช่อง = Σ qty ของแถวประวัติที่ถัง (ล็อต, ใบเจ้าของ) และช่องตรงกัน · แถวของฐานข้อมูลเก่าที่ยังไม่มี slot ใช้ตำแหน่งของล็อตแทน (แสดงผลเหมือนเดิมช่วงที่ยังไม่ได้ใช้ migration)
  const SLOT_NONE_ZONE = "ไม่ระบุ";
  const slotNorm = (value) => String(value ?? "").trim().toUpperCase();
  // โซน = ส่วนหน้าเครื่องหมาย - ตัวแรก (A-01 → A) · ไม่มี - = ตัวอักษรนำหน้า (A12 → A) · ไม่มีทั้งสองอย่าง (เช่น "12") = โซนของตัวมันเองชื่อตามข้อความช่อง · เฉพาะช่องว่าง = ไม่ระบุ
  function slotZone(slot) {
    const text = slotNorm(slot);
    if (!text) return SLOT_NONE_ZONE;
    const dash = text.indexOf("-");
    const head = dash > 0 ? text.slice(0, dash).trim() : text.match(/^[\p{L}\p{M}]+/u)?.[0] ?? "";
    return head || text;
  }
  // ชื่อช่องที่แสดง: ช่องว่าง (ล็อตเดิมที่ไม่เคยระบุช่อง) = "ไม่ระบุช่อง"
  const slotLabel = (slot) => slotNorm(slot) || "ไม่ระบุช่อง";
  // เรียงเลขช่องแบบธรรมชาติ (A-2 มาก่อน A-10): ชุดตัวเลขเทียบเป็นตัวเลข (เติมศูนย์หน้าให้ครบ 10 หลัก ตรงกับ private.bom_slot_sort_key)
  const slotSortKey = (slot) => slotNorm(slot).replace(/\d+/g, (digits) => digits.padStart(10, "0"));
  function slotCompare(a, b) {
    const x = slotSortKey(a);
    const y = slotSortKey(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  const rodMoveSlot = (move, lot) => slotNorm(move.slot ?? lot?.location);
  // ทุกถังที่มียอด > 0 ของล็อตที่อยู่ในคลัง ต่อช่อง: [{ lot, lotId, itemCode, owner, slot, qty, free }]
  function rodBuckets(data) {
    const { rodLots = [], rodMoves = [], orders = [] } = data ?? {};
    const lots = new Map(rodLots.map((lot) => [lot.id, lot]));
    const sums = new Map();
    for (const move of rodMoves) {
      const key = `${move.lotId}\u0000${ownerKey(move.ownerOrderId) ?? ""}\u0000${rodMoveSlot(move, lots.get(move.lotId))}`;
      sums.set(key, (sums.get(key) ?? 0) + (Number(move.qty) || 0));
    }
    const out = [];
    for (const [key, sum] of sums) {
      const qty = rodRound(sum);
      if (qty <= ROD_EPS) continue;
      const [lotId, ownerText, slot] = key.split("\u0000");
      const lot = lots.get(lotId);
      if (!lot) continue;
      const owner = ownerText || null;
      out.push({ lot, lotId, itemCode: lot.itemCode, owner, slot, qty, free: rodOwnerFree(orders, owner) });
    }
    return out;
  }
  // ยอดของล็อตในแต่ละช่อง (รวมทุกถัง) เรียงตามเลขช่อง: [{ slot, qty }] · ช่องที่ยอด 0 ไม่แสดง
  function rodLotSlots(data, lotId) {
    const slots = new Map();
    for (const bucket of rodBuckets(data)) if (bucket.lotId === lotId) slots.set(bucket.slot, rodRound((slots.get(bucket.slot) ?? 0) + bucket.qty));
    return [...slots].map(([slot, qty]) => ({ slot, qty })).sort((a, b) => slotCompare(a.slot, b.slot));
  }
  // ยอดของถัง (ล็อต, ใบเจ้าของ) ในช่องเดียว · owner undefined = ทุกถังของล็อต
  function rodSlotBalance(data, lotId, slot, owner = undefined) {
    const lot = (data?.rodLots ?? []).find((entry) => entry.id === lotId);
    const want = slotNorm(slot);
    const key = owner === undefined ? undefined : ownerKey(owner);
    return rodRound((data?.rodMoves ?? []).reduce((sum, move) => (move.lotId === lotId && rodMoveSlot(move, lot) === want && (key === undefined || ownerKey(move.ownerOrderId) === key) ? sum + (Number(move.qty) || 0) : sum), 0));
  }
  // สต็อกกลางของรหัสเส้นยาง (ถังที่ไม่มีเจ้าของ + ถังของใบที่ปิด/ยกเลิก)
  const rodFree = (data, itemCode) => rodRound(rodBuckets(data).filter((bucket) => bucket.itemCode === itemCode && bucket.free).reduce((sum, bucket) => sum + bucket.qty, 0));
  // แท่งที่ใบนี้ถืออยู่ (ถังของใบ) ของรหัสนี้ · ใบที่ปิดแล้วถือว่าไม่มี (ถังกลายเป็นสต็อกกลาง)
  const rodOwned = (data, orderId, itemCode) => rodRound(rodBuckets(data).filter((bucket) => bucket.itemCode === itemCode && bucket.owner === orderId && !bucket.free).reduce((sum, bucket) => sum + bucket.qty, 0));
  // ลำดับ FIFO ของถัง: ล็อตที่รับเข้าคลังก่อน (receivedAt แล้วเลขล็อต) · ในล็อตเดียวกัน ถังไม่มีเจ้าของก่อน แล้วใบที่ปิดเรียงตามเวลาปล่อยผลิต (เลข PI)
  function rodBucketOrder(orders) {
    const releasedAt = (owner) => Number((orders ?? []).find((order) => order.id === owner)?.releasedAt) || 0;
    return (a, b) => (Number(a.lot.receivedAt) || 0) - (Number(b.lot.receivedAt) || 0) || String(a.lot.lotNo ?? "").localeCompare(String(b.lot.lotNo ?? ""))
      || (a.owner === null ? 0 : 1) - (b.owner === null ? 0 : 1) || releasedAt(a.owner) - releasedAt(b.owner) || String(a.owner ?? "").localeCompare(String(b.owner ?? "")) || slotCompare(a.slot, b.slot);
  }
  // แผนหยิบแท่ง qty ตาม FIFO: own = ถังของใบนี้ก่อน (จ่ายให้ GR) แล้วสต็อกกลาง · own = null = สต็อกกลางอย่างเดียว (หักตอนปล่อยผลิต)
  // คืน { rows: [{ lotId, lotNo, owner, slot, qty }], taken, short } · short > 0 = ของไม่พอ · ล็อตเก่าก่อนเหมือนเดิม ในล็อตเดียวกันหยิบทีละช่องตามเลขช่อง (A-2 ก่อน A-10)
  function rodFifo(data, itemCode, qty, { own = null } = {}) {
    const order = rodBucketOrder(data?.orders);
    const buckets = rodBuckets(data).filter((bucket) => bucket.itemCode === itemCode && bucket.lot.status === "stored");
    const mine = own ? buckets.filter((bucket) => bucket.owner === own && !bucket.free).sort(order) : [];
    const free = buckets.filter((bucket) => bucket.free).sort(order);
    const rows = [];
    let left = rodRound(Math.max(0, Number(qty) || 0));
    for (const bucket of [...mine, ...free]) {
      if (left <= ROD_EPS) break;
      const take = rodRound(Math.min(bucket.qty, left));
      if (take <= ROD_EPS) continue;
      rows.push({ lotId: bucket.lotId, lotNo: bucket.lot.lotNo, owner: bucket.owner, slot: bucket.slot, qty: take });
      left = rodRound(left - take);
    }
    return { rows, taken: rodRound(rows.reduce((sum, row) => sum + row.qty, 0)), short: rodRound(left) };
  }
  // ผลตรวจขนาดตอนรับเข้า: สเปกของล็อต (copy ของสูตรตอนสร้างล็อต) { key: { target, tol } } เทียบค่าที่วัด
  // คืน { rows: [{ key, label, unit, target, tol, value, pass }], missing: [key], result } · result = "pass" / "fail" เมื่อสเปกมีและกรอกครบ · null = ไม่มีสเปก (SR ตัดสินเอง) หรือยังกรอกไม่ครบ
  function qcVerdict(spec, values = {}) {
    const rows = ROD_SPEC_KEYS.filter((key) => spec && typeof spec === "object" && spec[key] && Number.isFinite(Number(spec[key].target))).map((key) => {
      const raw = values?.[key];
      const value = raw === undefined || raw === null || String(raw).trim() === "" ? null : Number(raw);
      const target = Number(spec[key].target);
      const tol = Number(spec[key].tol) || 0;
      return { key, ...ROD_SPEC_LABEL[key], target, tol, value, pass: value !== null && Number.isFinite(value) && Math.abs(value - target) <= tol + ROD_EPS };
    });
    const missing = rows.filter((row) => row.value === null || !Number.isFinite(row.value)).map((row) => row.key);
    return { rows, missing, result: !rows.length || missing.length ? null : rows.every((row) => row.pass) ? "pass" : "fail" };
  }
  // รหัสเส้นยาง (RB) ในผลระเบิด BOM ของใบ
  const rodCodesOf = (order) => new Set((order?.explosion ?? []).filter((line) => line.kind === "RB").map((line) => line.itemCode));
  // ใช้จากคลัง SR ของใบร่าง ต่อรหัสเส้นยางของใบ (แบบเดียวกับ fgStockForDraft): stock = สต็อกกลางของรหัส · taken = ที่ใบร่างที่คำนวณก่อนใบนี้ (draftBefore) ตั้งใช้ไว้
  // available = stock − taken · required = แท่งที่ใบต้องใช้ (ก่อนหักยอดของรหัสนี้เอง) · max = min(ปัดขึ้นเป็นเส้นเต็มของ required, available) · planned = ยอดที่ตั้งไว้ (null = ยังไม่ได้ตั้ง)
  function rodStockForDraft(data, order) {
    if (!order?.explosion?.length) return [];
    const anchored = order.status === "draft" ? order : null;
    const earlier = anchored ? (data?.orders ?? []).filter((other) => other.status === "draft" && other.id !== order.id && other.explosion?.length && draftBefore(other, anchored)) : [];
    return netRequirements(order.explosion, order.stockCounts).filter((entry) => entry.kind === "RB").map((entry) => {
      const stock = rodFree(data, entry.itemCode);
      const taken = rodRound(earlier.reduce((sum, other) => sum + (rodCodesOf(other).has(entry.itemCode) ? Math.max(0, Number(other.stockCounts?.[entry.itemCode]) || 0) : 0), 0));
      const available = Math.max(0, rodRound(stock - taken));
      const saved = order.stockCounts?.[entry.itemCode];
      const need = wholeRods(entry.kind, entry.uom, entry.required);
      return { itemCode: entry.itemCode, name: entry.name, uom: entry.uom, required: entry.required, stock, taken, available, planned: saved === undefined || saved === null || saved === "" ? null : Number(saved) || 0, max: rodRound(Math.min(need, available)) };
    });
  }
  // แท่งที่ใบนี้ได้จากสต็อกกลางตอนปล่อยผลิตสุทธิต่อล็อต (แถว transfer ที่เจ้าของและใบที่ใช้เป็นใบนี้ หักแถวคืนตอนเปิดใบกลับมาแก้) ไม่เกินยอดที่ใบถืออยู่
  // ใช้ตอนเปิดใบกลับมาแก้ (คืนเข้าสต็อกกลาง) · คืน [{ lotId, itemCode, slot, qty }] ต่อล็อตและช่อง (แท่งไม่ได้ย้ายที่ทางกายภาพ จึงคืนที่ช่องเดิม)
  function rodTaken(data, orderId) {
    const { rodMoves = [], rodLots = [] } = data ?? {};
    const lots = new Map(rodLots.map((lot) => [lot.id, lot]));
    const nets = new Map();
    const owned = new Map();
    for (const move of rodMoves) {
      const qty = Number(move.qty) || 0;
      if (ownerKey(move.ownerOrderId) === orderId) {
        const entry = owned.get(move.lotId) ?? { total: 0, slots: new Map() };
        entry.total += qty;
        const slot = rodMoveSlot(move, lots.get(move.lotId));
        entry.slots.set(slot, (entry.slots.get(slot) ?? 0) + qty);
        owned.set(move.lotId, entry);
      }
      if (move.kind === "transfer" && move.forOrderId === orderId && ownerKey(move.ownerOrderId) === orderId) {
        nets.set(move.lotId, { itemCode: move.itemCode, qty: (nets.get(move.lotId)?.qty ?? 0) + qty });
      }
    }
    // ตรงกับ private.bom_rod_return: ต่อล็อต k = min(transfer สุทธิเข้าถังของใบ, ยอดถังของใบในล็อตนั้น) แล้วกระจาย k ตามช่องที่ถังของใบมียอด ตามเลขช่อง
    const out = [];
    for (const [lotId, net] of [...nets].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
      let left = rodRound(Math.min(net.qty, owned.get(lotId)?.total ?? 0));
      const places = [...(owned.get(lotId)?.slots ?? [])].map(([slot, qty]) => ({ slot, qty: rodRound(qty) })).filter((place) => place.qty > ROD_EPS).sort((a, b) => slotCompare(a.slot, b.slot));
      for (const place of places) {
        if (left <= ROD_EPS) break;
        const part = rodRound(Math.min(left, place.qty));
        out.push({ lotId, itemCode: net.itemCode, slot: place.slot, qty: part });
        left = rodRound(left - part);
      }
    }
    return out;
  }
  // แท่งที่จ่ายให้ใบนี้แล้ว (สุทธิ: จ่าย − ย้อนการจ่าย) ของรหัสนี้
  const rodIssued = (data, orderId, itemCode) => rodRound(-(data?.rodMoves ?? []).filter((move) => (move.kind === "issue" || move.kind === "unissue") && move.forOrderId === orderId && (!itemCode || move.itemCode === itemCode)).reduce((sum, move) => sum + (Number(move.qty) || 0), 0)) || 0;
  // แถวจ่ายที่ถูกย้อนแล้ว (id ของแถว issue)
  const rodReversedIds = (rodMoves) => new Set((rodMoves ?? []).filter((move) => move.kind === "unissue" && move.reversesId).map((move) => move.reversesId));
  // งานจ่ายแท่งให้ GR ของใบที่ปล่อยผลิตอยู่ (released / in_progress): ต่อรหัสเส้นยางที่งาน GR ของใบยังเปิดอยู่
  // need = แท่งที่ชิ้นแม่ (งาน GR) ต้องใช้ ปัดขึ้นเป็นเส้นเต็ม · issued = จ่ายแล้วสุทธิ · remaining = need − issued · owned = ที่ใบถือในคลัง · free = สต็อกกลาง
  function rodIssueNeeds(data, orderId = null) {
    const { orders = [], jobs = [] } = data ?? {};
    const out = [];
    for (const order of orders) {
      if (!["released", "in_progress"].includes(order.status) || !order.explosion?.length || (orderId && order.id !== orderId)) continue;
      const entries = netRequirements(order.explosion, order.stockCounts);
      for (const entry of entries) {
        if (entry.kind !== "RB" || !(entry.required > 0)) continue;
        const grJobs = jobs.filter((job) => job.orderId === order.id && job.dept === "GR" && entry.parents.some((parent) => parent.code === job.itemCode));
        if (!grJobs.length || grJobs.every((job) => job.status === "done")) continue;
        const need = wholeRods(entry.kind, entry.uom, entry.required);
        const issued = rodIssued(data, order.id, entry.itemCode);
        out.push({ order, itemCode: entry.itemCode, name: entry.name, uom: entry.uom, need, issued, remaining: Math.max(0, rodRound(need - issued)), owned: rodOwned(data, order.id, entry.itemCode), free: rodFree(data, entry.itemCode), grJobs });
      }
    }
    return out;
  }
  // ยอดในคลังแท่งยาวต่อรหัส (หน้า "คลังแท่งยาว"): free = สต็อกกลาง · owned = ใบที่ปล่อยผลิตถืออยู่ · held = กักรอ QA (ยอดที่รับ) · pending = รอ SR รับ (ยอดที่ส่ง)
  function rodSummary(data) {
    const byCode = new Map();
    const row = (code, lot) => { if (!byCode.has(code)) byCode.set(code, { itemCode: code, uom: lot?.uom ?? "", free: 0, owned: 0, held: 0, pending: 0, lots: [] }); return byCode.get(code); };
    for (const lot of data?.rodLots ?? []) {
      const target = row(lot.itemCode, lot);
      target.lots.push(lot);
      if (lot.status === "held") target.held += Number(lot.qtyReceived) || 0;
      if (lot.status === "pending") target.pending += Number(lot.qtySent) || 0;
    }
    for (const bucket of rodBuckets(data)) {
      const target = row(bucket.itemCode, bucket.lot);
      if (bucket.free) target.free += bucket.qty; else target.owned += bucket.qty;
    }
    return [...byCode.values()].map((entry) => ({ ...entry, free: rodRound(entry.free), owned: rodRound(entry.owned), held: rodRound(entry.held), pending: rodRound(entry.pending) }))
      .sort((a, b) => (a.itemCode < b.itemCode ? -1 : a.itemCode > b.itemCode ? 1 : 0));
  }
  // โมดูลคลังยางเส้นยาว SR (20261204010000_bom_sr_store_module.sql): ตำแหน่งจัดเก็บที่ SR พิมพ์เอง (1-40 ตัวอักษร) · ที่มาของล็อต order = ล็อตตกแต่งของ WO ที่ผูกงาน BOM
  // opening = SR หรือฝ่ายวางแผนรับเข้าเองนอกใบสั่ง (สต็อกกลาง ไม่มีใบ งาน WO สเปก หรือผลตรวจ) · เลขล็อตนอกใบสั่งห้ามขึ้นต้นด้วย FN- (เลขของล็อตตกแต่ง RubberFlow)
  const ROD_LOCATION_MAX = 40;
  const ROD_LOT_NO_MAX = 40;
  const ROD_RESERVED_LOT_PREFIX = "FN-";
  const ROD_SOURCE_LABEL = Object.freeze({ order: "จากใบสั่งผลิต", opening: "รับนอกใบสั่ง" });
  // หน่วยความยาวของเส้นยาง/ชิ้นยางที่เก็บคู่กับตัวเลข (rubber.lengthUnit · 20270301010000): มม. ซม. ม. · ข้อมูลเดิมที่ยังไม่มีหน่วย: RB = ซม. (216 = 216CM) · SE = มม. · รู/หนา และวงนอกเป็น มม. เสมอ
  const LENGTH_UNITS = Object.freeze({ mm: "มม.", cm: "ซม.", m: "ม." });
  function lengthUnitOf(item) {
    const own = String(item?.rubber?.lengthUnit ?? "");
    if (Object.hasOwn(LENGTH_UNITS, own)) return own;
    const kind = item?.kind ?? String(item?.code ?? "").split("-")[0];
    return kind === "SE" ? "mm" : "cm";
  }
  // ความยาวพร้อมหน่วย: "204 ซม." · ไม่มีความยาว = ""
  const lengthText = (value, unit) => (Number(value) > 0 ? `${fmtNum(Number(value))} ${LENGTH_UNITS[unit] ?? LENGTH_UNITS.cm}` : "");
  // คุณสมบัติยางของรหัสเส้นยาง (RB) ที่หน้าคลังยางเส้นยาว หน้าล็อต และป้ายใช้ร่วมกัน: ชื่อ สูตรยาง สี ขนาด จากทะเบียนชิ้น (item.rubber) ช่องที่ทะเบียนไม่มีอ่านจากรหัส (parseRbCode)
  // คืน { code, name, compound, color, colorName, size, text, odMm, lengthText, holeText, odText } · size = "ยาว 204 ซม. × รู 19 มม. × วงนอก 34 มม." เฉพาะมิติที่มากกว่า 0 (ความยาวใช้หน่วยของชิ้น รู/วงนอกเป็น มม.) · text = สูตร / สี / ขนาด ที่มีคั่นด้วย " · " ('' = ไม่มีข้อมูล)
  function rodAttrs(items, itemCode, colors = []) {
    const code = canonicalCode(itemCode);
    const item = (items ?? []).find((entry) => entry.code === code) ?? null;
    const rubber = item?.rubber && typeof item.rubber === "object" ? item.rubber : {};
    const parsed = parseRbCode(code) ?? {};
    const pick = (key) => (rubber[key] === undefined || rubber[key] === null || String(rubber[key]).trim() === "" ? parsed[key] : rubber[key]);
    const compound = String(pick("compound") ?? "").trim().toUpperCase();
    const color = String(pick("color") ?? "").trim().toUpperCase();
    const unit = lengthUnitOf(item ?? { code });
    const length = lengthText(pick("lengthMm"), unit);
    const hole = Number(pick("holeMm")) > 0 ? `${fmtNum(Number(pick("holeMm")))} มม.` : "";
    const od = Number(pick("odMm")) > 0 ? `${fmtNum(Number(pick("odMm")))} มม.` : "";
    const size = [length && `ยาว ${length}`, hole && `รู ${hole}`, od && `วงนอก ${od}`].filter(Boolean).join(" × ");
    const named = color ? colorName(color, colors) : "";
    const text = [compound ? `สูตร ${compound}` : "", named ? `สี ${named}` : "", size].filter(Boolean).join(" · ");
    const odMm = Number(pick("odMm")) > 0 ? Number(pick("odMm")) : 0;
    return { code, name: String(item?.name ?? ""), compound, color, colorName: named, size, text, odMm, lengthText: length, holeText: hole, odText: odMm ? `Ø ${fmtNum(odMm)}` : "" };
  }
  // ยอดรวมแยกตามหน่วย (ล็อตคนละหน่วย เช่น เส้น กับ ม้วน ห้ามบวกกันเป็นเส้น): [{ uom, qty }] เรียง "เส้น" ก่อน แล้วตามรหัสหน่วย
  function unitTotals(parts) {
    const sums = new Map();
    for (const part of parts) sums.set(part.uom || "rod", (sums.get(part.uom || "rod") ?? 0) + (Number(part.qty) || 0));
    return [...sums].map(([uom, qty]) => ({ uom, qty: rodRound(qty) })).sort((a, b) => (a.uom === "rod" ? 0 : 1) - (b.uom === "rod" ? 0 : 1) || (a.uom < b.uom ? -1 : a.uom > b.uom ? 1 : 0));
  }
  // "24 เส้น · 4 ม้วน" (หน่วยเดียว = "24 เส้น")
  const unitsText = (units) => (units ?? []).map((entry) => `${fmtQty(entry.qty)} ${uomLabel(entry.uom)}`).join(" · ");
  // หน้าการ์ดช่อง (โมดูล SR "ในคลัง" และมุมมองอ่านอย่างเดียวของ GR): ช่องที่มีของเท่านั้น จัดเป็นโซน · ของที่ใช้ได้มาจากประวัติ (ยอดต่อล็อตต่อช่อง) ล็อตที่กักรอ QA วางตามตำแหน่งของล็อต (ยอดที่รับ) และติดป้ายกัก
  // คืน [{ zone, lots, qty, slots: [{ slot, qty, held, lots: [{ lot, lotId, qty, held, otherSlots: [{ slot, qty }], itemCode, color, colorName, od }], sizes: [{ color, colorName, od, text }] }] }] เรียงโซนและช่องตามเลขช่อง
  // lots = จำนวนล็อตไม่ซ้ำของโซน · qty = จำนวนเส้นรวม · คำนวณทีเดียวต่อครั้ง (ไม่วนซ้อนกับประวัติ) หลายร้อยล็อตก็ไม่ช้า
  function rodSlots(data, { items = data?.items, colors = data?.colors } = {}) {
    const attrsCache = new Map();
    const attrsOf = (code) => { if (!attrsCache.has(code)) attrsCache.set(code, rodAttrs(items, code, colors ?? [])); return attrsCache.get(code); };
    const perLot = new Map(); // lotId → Map(slot → qty)
    const ownedBy = new Map(); // lotId\0slot → [{ owner, qty }] เฉพาะส่วนที่ถือไว้ให้ใบสั่ง (ที่เหลือคือสต็อกกลาง)
    for (const bucket of rodBuckets(data)) {
      if (bucket.lot.status !== "stored") continue;
      if (!perLot.has(bucket.lotId)) perLot.set(bucket.lotId, new Map());
      const slots = perLot.get(bucket.lotId);
      slots.set(bucket.slot, rodRound((slots.get(bucket.slot) ?? 0) + bucket.qty));
      if (bucket.owner) {
        const key = `${bucket.lotId}\u0000${bucket.slot}`;
        if (!ownedBy.has(key)) ownedBy.set(key, []);
        ownedBy.get(key).push({ owner: bucket.owner, qty: bucket.qty });
      }
    }
    for (const lot of data?.rodLots ?? []) if (lot.status === "held" && Number(lot.qtyReceived) > 0) perLot.set(lot.id, new Map([[slotNorm(lot.location), rodRound(Number(lot.qtyReceived))]]));
    const lotById = new Map((data?.rodLots ?? []).map((lot) => [lot.id, lot]));
    const slotMap = new Map();
    for (const [lotId, slots] of perLot) {
      const lot = lotById.get(lotId);
      if (!lot) continue;
      const attrs = attrsOf(lot.itemCode);
      const held = lot.status === "held";
      for (const [slot, qty] of slots) {
        if (!slotMap.has(slot)) slotMap.set(slot, { slot, qty: 0, held: false, lots: [], sizes: [] });
        const entry = slotMap.get(slot);
        const otherSlots = [...slots].filter(([other]) => other !== slot).map(([other, otherQty]) => ({ slot: other, qty: otherQty })).sort((a, b) => slotCompare(a.slot, b.slot));
        entry.lots.push({ lot, lotId, qty, uom: lot.uom, held, otherSlots, owned: ownedBy.get(`${lotId}\u0000${slot}`) ?? [], itemCode: lot.itemCode, color: attrs.color, colorName: attrs.colorName, od: attrs.odMm });
        entry.qty = rodRound(entry.qty + qty);
        if (held) entry.held = true;
      }
    }
    const zones = new Map();
    for (const entry of slotMap.values()) {
      entry.units = unitTotals(entry.lots);
      entry.lots.sort((a, b) => (Number(a.lot.receivedAt) || 0) - (Number(b.lot.receivedAt) || 0) || String(a.lot.lotNo ?? "").localeCompare(String(b.lot.lotNo ?? "")));
      const seen = new Set();
      for (const lot of entry.lots) {
        const key = `${lot.color}\u0000${lot.od}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entry.sizes.push({ color: lot.color, colorName: lot.colorName, od: lot.od, text: lot.od ? `Ø ${fmtNum(lot.od)}` : "" });
      }
      entry.sizes.sort((a, b) => String(a.colorName).localeCompare(String(b.colorName), "th") || a.od - b.od);
      const name = slotZone(entry.slot);
      if (!zones.has(name)) zones.set(name, { zone: name, lots: 0, qty: 0, slots: [] });
      zones.get(name).slots.push(entry);
    }
    const out = [...zones.values()];
    for (const zone of out) {
      zone.slots.sort((a, b) => slotCompare(a.slot, b.slot));
      zone.lots = new Set(zone.slots.flatMap((slot) => slot.lots.map((lot) => lot.lotId))).size;
      zone.qty = rodRound(zone.slots.reduce((sum, slot) => sum + slot.qty, 0));
      zone.units = unitTotals(zone.slots.flatMap((slot) => slot.lots));
    }
    return out.sort((a, b) => (a.zone === SLOT_NONE_ZONE) - (b.zone === SLOT_NONE_ZONE) || slotCompare(a.zone, b.zone));
  }
  // ค้นหาเดียวบนหน้าการ์ดช่อง: เลขช่อง เลขล็อต สี (รหัสหรือชื่อไทย) หรือขนาด (Ø34 หรือ 34) · ผล = เฉพาะช่องที่ตรงพร้อมจำนวนล็อตที่พบ
  // ช่องที่เลขช่องตรง = ทุกล็อตในช่องนั้นนับว่าพบ · การ์ดที่เหลือยังแสดงยอดเต็มของช่อง (ไม่ตัดล็อตที่ไม่ตรงออกจากยอด) · คืน { zones, lots, slots }
  function rodSlotSearch(zones, query) {
    const q = String(query ?? "").trim().toLowerCase();
    if (!q) return { zones, lots: new Set(zones.flatMap((zone) => zone.slots.flatMap((slot) => slot.lots.map((lot) => lot.lotId)))).size, slots: zones.reduce((sum, zone) => sum + zone.slots.length, 0), filtered: false };
    const size = q.replace(/[øØ\s]/g, "");
    const lotMatches = (lot) => [lot.lot.lotNo, lot.itemCode, lot.color, lot.colorName].some((text) => String(text ?? "").toLowerCase().includes(q))
      || (/^\d+(\.\d+)?$/.test(size) && lot.od > 0 && String(lot.od).startsWith(size));
    const found = new Set();
    let slotCount = 0;
    const out = [];
    for (const zone of zones) {
      const kept = [];
      for (const slot of zone.slots) {
        const byName = slot.slot.toLowerCase().includes(q);
        const matched = byName ? slot.lots : slot.lots.filter(lotMatches);
        if (!matched.length) continue;
        for (const lot of matched) found.add(lot.lotId);
        kept.push(slot);
      }
      if (!kept.length) continue;
      slotCount += kept.length;
      out.push({ ...zone, slots: kept, lots: new Set(kept.flatMap((slot) => slot.lots.map((lot) => lot.lotId))).size, qty: rodRound(kept.reduce((sum, slot) => sum + slot.qty, 0)), units: unitTotals(kept.flatMap((slot) => slot.lots)) });
    }
    return { zones: out, lots: found.size, slots: slotCount, filtered: true };
  }

  // ---------- แปรรูปยาง GR (โรงงาน ขั้น 2 · 20261216010000_bom_gr_module.sql) ----------
  // ตั้งค่าเริ่มต้น (ตรงกับ private.bom_gr_default_config): รหัสสายหลักใช้ขั้นตอนผลิตเดิม GR-01..GR-09 routing ของสินค้าจึงตรงกับขั้นของงาน · ขั้นเสริม ใส่ท่อ GR-11 คัดแยก GR-10 ตัดยาง(เข้ามุม) GR-12
  // ชุด grConfig ว่าง (ยังไม่เคยตั้ง) = ใช้ค่านี้ · เป้า = ชิ้น/ชม. ที่ 100% ต่อรหัสชิ้น × ขั้น (เริ่มต้นไม่มี) · ไม่มีจำนวนเงิน
  const GR_DEFAULT_CONFIG = Object.freeze({
    steps: Object.freeze([
      ["GR-01", "รีด", "main"], ["GR-02", "ปั๊ม", "main"], ["GR-03", "เปเปอร์", "main"], ["GR-04", "ตัดยาง", "main"], ["GR-05", "ทากาว", "main"],
      ["GR-06", "เจียร์", "main"], ["GR-07", "เจียร์(หยาบ)", "main"], ["GR-08", "เจียร์(ละเอียด)", "main"], ["GR-09", "เจาะ", "main"],
      ["GR-11", "ใส่ท่อ", "side"], ["GR-10", "คัดแยก", "side"], ["GR-12", "ตัดยาง(เข้ามุม)", "side"],
    ].map(([code, name, kind], index) => Object.freeze({ code, name, kind, seq: index + 1, active: true }))),
    reasons: Object.freeze(["ขนาดไม่ได้", "ผิวไม่สวย/มีรอย", "กาวไม่ติด", "เจียร์เกิน", "เจาะผิดตำแหน่ง", "ยางมีตำหนิจากต้นทาง", "อื่นๆ"]),
    targets: Object.freeze([]),
  });
  // ขีดจำกัดเดียวกับฐานข้อมูล
  const GR_LIMITS = Object.freeze({ steps: 40, reasons: 30, targets: 2000, name: 60, perHour: 100000, hours: 24, planHours: 1000, people: 50, qty: 10000000, note: 200, reasonMin: 3, reasonMax: 200, edits: 100, requestQty: 100000 });
  const GR_STEP_CODE = /^GR-[A-Z0-9]{1,10}$/;
  const GR_STEP_KIND_LABEL = Object.freeze({ main: "สายหลัก", side: "ขั้นเสริม" });
  // ต้องทำ = ชั่วโมง × เป้า (ชิ้น/ชม. ที่ 100%) · % สำเร็จ = ดี ÷ ต้องทำ · ถึง 100% = ผ่านเป้า (สีเขียว)
  // เจ้าของสั่ง 2026-12-21: เป้า 100% ทั้งระบบ (เดิม × 0.95) จึงไม่มีตัวคูณลดอีก
  const GR_TARGET_FACTOR = 1;
  const GR_RECORD_STATUS_LABEL = Object.freeze({ active: "ใช้อยู่", void: "ยกเลิกแล้ว" });
  const GR_HANDOVER_STATUS_LABEL = Object.freeze({ sent: "รอ PK รับ", received: "PK รับแล้ว", cancelled: "ยกเลิกแล้ว" });
  const GR_REQUEST_STATUS_LABEL = Object.freeze({ open: "รอ SR จ่าย", covered: "SR จ่ายครบแล้ว", cancelled: "ยกเลิกแล้ว" });
  const grRound = (n) => Math.round((Number(n) || 0) * 1e4) / 1e4;
  // จำนวนคนของเป้า (ต้นทุนเฟส 3 · 20270111010000): จำนวนเต็ม 1–50 · ไม่มี (เป้าที่ตั้งก่อนมีช่องนี้) หรือค่าผิด = 1
  // ไม่ใช้กับ "ต้องทำ" (grRequired คงเดิม) ใช้คิดค่าแรงต่อชิ้นที่โมดูลต้นทุนเท่านั้น
  const grPeople = (value) => { const n = Number(value); return Number.isInteger(n) && n >= 1 && n <= GR_LIMITS.people ? n : 1; };

  // ---------- ขั้นตอนรายแผนก PT / BG / PK แบบเดียวกับ GR (โรงงาน ขั้น 7 · 20261224010000_bom_dept_steps.sql) ----------
  // ชุดเดียวกับ GR: grConfig (หนึ่งแถวต่อแผนก มี dept · แถวที่ไม่มี dept = GR) · grPlans / grRecords (แผนกดูจากงาน) · grHandovers (fromDept / toDept ไม่มี = GR → PK) · grWorkers (dept ไม่มี = GR)
  // ค่าเริ่มต้น (ตรงกับ private.bom_dept_default_config): รหัสขั้นใช้รหัสขั้นตอนผลิตเดิม (DEFAULT_PROCESSES) · PT ขึ้นรูป · BG เย็บ (BG-02) · PK ประกอบ → ใส่กระเป๋า → บรรจุกล่อง
  const STEP_DEPTS = Object.freeze(["GR", "PT", "BG", "PK"]);
  const deptConfigOf = (steps, reasons) => Object.freeze({
    steps: Object.freeze(steps.map(([code, name, kind], index) => Object.freeze({ code, name, kind, seq: index + 1, active: true }))),
    reasons: Object.freeze(reasons), targets: Object.freeze([]),
  });
  const DEPT_DEFAULT_CONFIG = Object.freeze({
    GR: GR_DEFAULT_CONFIG,
    PT: deptConfigOf([["PT-01", "ขึ้นรูป", "main"]], ["ขึ้นรูปไม่เต็ม", "ขนาดไม่ได้", "ผิวไม่สวย/มีรอย", "สีไม่ตรง", "วัตถุดิบมีตำหนิ", "อื่นๆ"]),
    BG: deptConfigOf([["BG-02", "เย็บ", "main"]], ["ฝีเข็มไม่สวย/หลุด", "เย็บผิดตำแหน่ง", "ขนาดไม่ได้", "ผ้า/ซิปมีตำหนิ", "อื่นๆ"]),
    PK: deptConfigOf([["PK-01", "ประกอบ", "main"], ["PK-02", "ใส่กระเป๋า", "main"], ["PK-03", "บรรจุกล่อง", "main"]], ["ประกอบไม่ได้", "ชิ้นส่วนมีตำหนิ", "ชิ้นส่วนไม่ครบ", "กระเป๋า/กล่องเสียหาย", "อื่นๆ"]),
  });
  // รูปรหัสขั้นของแผนก (<แผนก>-<ตัวอักษร/ตัวเลข 1-10>) · ตรงกับ private.bom_gr_save_config
  const deptStepCode = (dept) => new RegExp(`^${String(dept ?? "GR")}-[A-Z0-9]{1,10}$`);
  const isStepDept = (dept) => STEP_DEPTS.includes(dept);
  // แผนกของแถวตั้งค่า / ผู้ทำ / การส่ง (แถวรุ่นก่อนที่ไม่มีช่องแผนก = GR → PK)
  const configDept = (row) => row?.dept ?? (row?.key && row.key !== "gr" ? String(row.key).toUpperCase() : "GR");
  const handoverFrom = (row) => row?.fromDept ?? "GR";
  const handoverTo = (row) => row?.toDept ?? "PK";
  // แผนกของผลรายวัน = แผนกของงาน (ผลไม่มีช่องแผนก) · งานที่ไม่พบ = GR (ข้อมูลรุ่นก่อน)
  const recordDept = (data, record) => record?.dept ?? (data?.jobs ?? []).find((job) => job.id === record?.jobId)?.dept ?? "GR";
  // พนักงานของแผนก (ชุด grWorkers ของ snapshot · ไม่มี dept = GR) ให้หัวหน้าเลือกผู้ทำ
  const stepWorkers = (data, dept = "GR") => (data?.grWorkers ?? []).filter((worker) => (worker.dept ?? "GR") === dept);
  // ตั้งค่าที่ใช้อยู่ของแผนก { steps (เรียงตาม seq), reasons, targets, stored, dept } · stored = มีแถวตั้งค่าในฐานข้อมูลแล้ว · ไม่ระบุแผนก = GR
  function grConfig(data, dept = "GR") {
    const fallback = DEPT_DEFAULT_CONFIG[dept] ?? GR_DEFAULT_CONFIG;
    const row = (data?.grConfig ?? []).find((entry) => configDept(entry) === dept) ?? null;
    const source = row && Array.isArray(row.steps) && row.steps.length ? row : fallback;
    const steps = [...source.steps].map((step) => ({ ...step })).sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0) || String(a.code).localeCompare(String(b.code)));
    return { steps, reasons: [...(source.reasons ?? fallback.reasons)], targets: [...(source.targets ?? [])].map((target) => ({ ...target, people: grPeople(target?.people) })), stored: Boolean(row), dept };
  }
  const grStepOf = (config, code) => (config?.steps ?? []).find((step) => step.code === code) ?? null;
  const grStepName = (config, code) => grStepOf(config, code)?.name ?? String(code ?? "");
  // เป้าชิ้น/ชม. ที่ 100% ของรหัสชิ้น × ขั้น (null = ยังไม่ได้ตั้ง)
  const grTarget = (config, itemCode, stepCode) => {
    const hit = (config?.targets ?? []).find((target) => target.itemCode === canonicalCode(itemCode) && target.stepCode === stepCode);
    return hit && Number(hit.perHour) > 0 ? Number(hit.perHour) : null;
  };
  // ต้องทำของชั่วโมงที่ทำ (null = ไม่มีเป้า) และ % สำเร็จ (null = ไม่มีต้องทำ)
  const grRequired = (hours, perHour) => (Number(perHour) > 0 && Number(hours) > 0 ? grRound(Number(hours) * Number(perHour) * GR_TARGET_FACTOR) : null);
  const grPercent = (good, required) => (Number(required) > 0 ? Math.round((Number(good) || 0) / Number(required) * 1000) / 10 : null);
  // แผนขั้นตอนของงาน (ชุด grPlans) หรือ null
  const grPlanOf = (data, jobId) => (data?.grPlans ?? []).find((plan) => plan.jobId === jobId) ?? null;
  // ขั้นตอนเริ่มต้นของงานตอนตั้งครั้งแรก (เจ้าของสั่ง 2026-11-23 "เริ่มครบ 9 ขั้นทุกงาน"): ทุกขั้นสายหลักที่ใช้อยู่ในตั้งค่า ตามลำดับในตั้งค่า
  // หัวหน้า GR เอาขั้นที่งานนี้ไม่ทำออก หรือเพิ่มขั้นแยกเองในหน้าต่างตั้งขั้นตอน · ต้องทำของแต่ละขั้น = จำนวนแผนของงาน (ปัดขึ้นเป็นจำนวนเต็ม อย่างน้อย 1)
  // ขั้นตอนรายแผนก (20261224010000): ตั้งค่าของแผนกของงาน (PT / BG / PK เริ่มด้วยทุกขั้นสายหลักของแผนกนั้นเหมือนกัน)
  function grDefaultSteps(data, job, config = grConfig(data, isStepDept(job?.dept) ? job.dept : "GR")) {
    const qtyTarget = Math.max(1, Math.ceil(Number(job?.qtyPlanned) || 0));
    return (config?.steps ?? []).filter((step) => step.kind === "main" && step.active !== false).map((step) => ({ code: step.code, qtyTarget }));
  }
  // ผลรายวันที่ใช้อยู่ (active) ของงาน
  const grActiveRecords = (data, jobId) => (data?.grRecords ?? []).filter((record) => record.jobId === jobId && record.status === "active");
  // ยอดของงานจากผลรายวัน (สูตรเดียวกับ private.bom_gr_recompute): ดี = ขั้นสุดท้ายของแผน · เสีย = ทุกขั้นในแผน · ไม่มีแผน = null
  function grJobTotals(data, jobId, steps = grPlanOf(data, jobId)?.steps) {
    if (!Array.isArray(steps) || !steps.length) return null;
    const codes = new Set(steps.map((step) => step.code));
    const last = steps.at(-1).code;
    let good = 0;
    let reject = 0;
    for (const record of grActiveRecords(data, jobId)) {
      if (!codes.has(record.stepCode)) continue;
      if (record.stepCode === last) good += Number(record.good) || 0;
      reject += Number(record.reject) || 0;
    }
    return { good: grRound(good), reject: grRound(reject), lastCode: last };
  }
  // ส่งให้ PK ของงาน: sent = Σ ที่ส่งแล้ว (รอ PK รับ + รับแล้ว ไม่นับยกเลิก) · received = PK รับแล้ว · pendingAtPk = ส่งแล้วรอ PK รับ
  // waitingAtGr = ยอดดีของงานที่ยังไม่ได้ส่ง (ส่งได้อีกเท่านี้: เพดานเดียวกับ sendGrToPk) · ไม่ติดลบ: ยอดดีลดต่ำกว่าที่ส่งแล้วไม่ได้ (แก้ / ยกเลิกผล ตั้งขั้นตอน = BOM_GR_EXCEEDS)
  // และยอดของงานที่ไม่มีขั้นตอนเพิ่มได้อย่างเดียว (รายการรายงานยอด >= 0)
  function grHandoverSummary(data, job) {
    const rows = (data?.grHandovers ?? []).filter((row) => row.jobId === job?.id);
    const sum = (status) => grRound(rows.filter((row) => status.includes(row.status)).reduce((total, row) => total + (Number(row.qty) || 0), 0));
    const sent = sum(["sent", "received"]);
    return { rows, sent, received: sum(["received"]), pendingAtPk: sum(["sent"]), waitingAtGr: grRound((Number(job?.qtyDone) || 0) - sent) };
  }
  // การส่งงานของงานแผนกใดก็ได้ (20261224010000): { dept, to (PK | WH), rows, sent, received, pending, waiting } · waiting = ยอดดีที่ยังไม่ได้ส่ง (รอที่แผนก · ส่งได้อีกเท่านี้)
  // งาน PK ส่งให้ WH: received = ส่วนที่ WH รับเข้าคลังแล้วของใบ × สินค้า (ไม่เกินที่ส่ง · WH รับรวมต่อใบ จึงนับรวมทุกงาน PK ของสินค้าเดียวกัน) pending = ส่งแล้ว WH ยังไม่รับ
  function deptHandoverSummary(data, job) {
    const base = grHandoverSummary(data, job);
    const to = job?.dept === "PK" ? "WH" : "PK";
    if (to === "PK") return { dept: job?.dept ?? "GR", to, rows: base.rows, sent: base.sent, received: base.received, pending: base.pendingAtPk, waiting: base.waitingAtGr };
    const wh = pkToWhPosition(data, job?.orderId, job?.itemCode);
    const received = Math.min(base.sent, wh.received);
    return { dept: "PK", to, rows: base.rows, sent: base.sent, received, pending: grRound(Math.max(0, base.sent - received)), waiting: base.waitingAtGr };
  }
  // PK → WH ของใบ × สินค้า: { pkDone (Σ ยอดของงาน PK / FG), sent (Σ ที่ PK ส่งให้ WH ไม่นับยกเลิก), received (WH รับสุทธิ), waitingAtWh (ส่งแล้วยังไม่รับ), waitingAtPk (ทำแล้วยังไม่ส่ง) }
  // เพดานรับของ WH = min(pkDone, sent) − received (ตรงกับ private.bom_fg_move ของ 20261224010000)
  function pkToWhPosition(data, orderId, fgCode) {
    const pkDone = grRound((data?.jobs ?? []).filter((job) => job.orderId === orderId && job.dept === "PK" && job.kind === "FG" && job.itemCode === fgCode)
      .reduce((total, job) => total + (Number(job.qtyDone) || 0), 0));
    const sent = grRound((data?.grHandovers ?? []).filter((row) => row.orderId === orderId && row.itemCode === fgCode && handoverTo(row) === "WH" && row.status !== "cancelled")
      .reduce((total, row) => total + (Number(row.qty) || 0), 0));
    let received = 0;
    for (const move of data?.fgMoves ?? []) {
      if (move.orderId !== orderId || move.fgCode !== fgCode) continue;
      if (move.kind === "receive") received += Number(move.qty) || 0;
      else if (move.kind === "unreceive") received -= Number(move.qty) || 0;
    }
    received = grRound(received);
    return { pkDone, sent, received, waitingAtWh: grRound(Math.max(0, sent - received)), waitingAtPk: grRound(Math.max(0, pkDone - sent)) };
  }
  // ความพร้อมของ PK ต่อใบ (เจ้าของสั่ง 2026-11-25 "แสดงสถานะให้เห็น"): ต่อแหล่ง = งาน GR / PT / BG ของใบ { job, dept, needed, sent, received (PK รับแล้ว), ready }
  // needed = แผนของงาน · งานที่เสร็จแล้ว (รวมฝ่ายวางแผนปิดงานไม่ครบ) = ยอดดีที่ทำได้จริง (qtyDone) เพราะจะไม่มีของมาเพิ่มอีก
  // และของซื้อที่ ST จ่ายให้ PK (rules.partReceivers มี PK) { itemCode, name, uom, needed (แผนของงานของซื้อ), issued (ที่ ST จ่ายแล้วทั้งใบ), ready }
  // ready = ทุกแหล่งได้ครบ (ไม่มีแหล่งเลย = พร้อม) · PK บันทึกผลได้เสมอแม้ยังไม่พร้อม · งาน PK ทำชิ้นย่อยเองไม่นับเป็นแหล่ง
  function pkReadiness(data, order) {
    const jobs = (data?.jobs ?? []).filter((job) => job.orderId === order?.id);
    const sources = jobs.filter((job) => ["GR", "PT", "BG"].includes(job.dept)).map((job) => {
      const summary = grHandoverSummary(data, job);
      const needed = grRound(Number(job.status === "done" ? Math.min(Number(job.qtyDone) || 0, Number(job.qtyPlanned) || 0) : job.qtyPlanned) || 0);
      return { job, dept: job.dept, itemCode: job.itemCode, needed, sent: summary.sent, received: summary.received, ready: summary.received + 1e-9 >= needed };
    }).sort((a, b) => flowStepOf(a.dept) - flowStepOf(b.dept) || String(a.itemCode).localeCompare(String(b.itemCode)));
    const receivers = partReceivers(order);
    const parts = jobs.filter((job) => job.dept === "ST" && job.kind === "PURCHASED" && (receivers.get(job.itemCode) ?? []).includes("PK")).map((job) => {
      const needed = grRound(Number(job.qtyPlanned) || 0);
      const issued = grRound(Number(job.qtyDone) || 0);
      return { job, itemCode: job.itemCode, name: job.name, uom: job.uom, needed, issued, ready: job.status === "done" || issued + 1e-9 >= needed };
    }).sort((a, b) => String(a.itemCode).localeCompare(String(b.itemCode)));
    const all = [...sources, ...parts];
    return { sources, parts, ready: all.every((entry) => entry.ready), total: all.length, readyCount: all.filter((entry) => entry.ready).length };
  }
  // วัตถุดิบที่ ST จ่ายให้งาน PT / BG (ใช้แสดงอย่างเดียว ไม่มีข้อมูลรายงาน): งานของซื้อ (ST / PURCHASED) ของใบเดียวกันที่ rules.partReceivers มีแผนกของงานนี้
  // [{ itemCode, name, uom, planned, issued, returned, shared (หลายแผนกใช้รหัสนี้: ยอดเป็นของทั้งใบ), moves: [{ kind: issue | return, qty, at, by }] เก่าก่อน, lastAt, lastBy }]
  // การเบิกจ่ายเป็นรายใบ (หนึ่งงานต่อรหัสต่อใบ) ไม่แยกตามแผนก จึงเป็นยอดของทั้งใบ
  function deptMaterials(data, job) {
    const order = (data?.orders ?? []).find((entry) => entry.id === job?.orderId) ?? null;
    if (!order) return [];
    const receivers = partReceivers(order);
    return (data?.jobs ?? []).filter((entry) => entry.orderId === order.id && entry.dept === "ST" && entry.kind === "PURCHASED" && (receivers.get(entry.itemCode) ?? []).includes(job.dept))
      .map((entry) => {
        const moves = (data?.stockMoves ?? []).filter((move) => move.ref === order.id && move.itemCode === entry.itemCode && (move.kind === "issue" || move.kind === "return"))
          .map((move) => ({ kind: move.kind, qty: grRound(Math.abs(Number(move.qty) || 0)), at: move.at ?? null, by: move.by ?? "" }))
          .sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
        const last = moves.filter((move) => move.kind === "issue").at(-1) ?? null;
        return { itemCode: entry.itemCode, name: entry.name, uom: entry.uom, planned: grRound(Number(entry.qtyPlanned) || 0), issued: grRound(Number(entry.qtyDone) || 0),
          returned: partReturned(data?.stockMoves, order.id, entry.itemCode), shared: (receivers.get(entry.itemCode) ?? []).length > 1, moves, lastAt: last?.at ?? null, lastBy: last?.by ?? "" };
      })
      .sort((a, b) => String(a.itemCode).localeCompare(String(b.itemCode)));
  }
  // ความคืบหน้ารายขั้นของงาน: [{ code, name, kind, qtyTarget, good, reject, hours, done }] ตามลำดับแผน + ยอดรวม (ไม่มีแผน = steps [] planned false)
  function grJobProgress(data, job, config = grConfig(data, isStepDept(job?.dept) ? job.dept : "GR")) {
    const plan = grPlanOf(data, job?.id);
    const records = grActiveRecords(data, job?.id);
    const steps = (plan?.steps ?? []).map((step) => {
      const mine = records.filter((record) => record.stepCode === step.code);
      const good = grRound(mine.reduce((total, record) => total + (Number(record.good) || 0), 0));
      const found = grStepOf(config, step.code);
      return {
        code: step.code, name: found?.name ?? step.code, kind: found?.kind ?? "main", active: found ? found.active !== false : false, qtyTarget: Number(step.qtyTarget) || 0,
        good, reject: grRound(mine.reduce((total, record) => total + (Number(record.reject) || 0), 0)),
        hours: grRound(mine.reduce((total, record) => total + (Number(record.hours) || 0), 0)), done: good + 1e-9 >= (Number(step.qtyTarget) || 0),
      };
    });
    const totals = grJobTotals(data, job?.id, plan?.steps);
    return { planned: Boolean(plan), plan, steps, good: totals?.good ?? 0, reject: totals?.reject ?? 0, lastCode: totals?.lastCode ?? null, ...grHandoverSummary(data, job) };
  }
  // ยางเส้นยาวที่ SR จ่ายให้ใบ × รหัสตั้งแต่เวลา since (แถว issue ที่ยังไม่ถูกย้อน: ย้อนแล้ว = ไม่นับทั้งแถว)
  function grIssuedSince(data, orderId, itemCode, since) {
    const reversed = rodReversedIds(data?.rodMoves);
    return rodRound(-(data?.rodMoves ?? []).filter((move) => move.kind === "issue" && move.forOrderId === orderId && move.itemCode === itemCode
      && (Number(move.at) || 0) >= (Number(since) || 0) && !reversed.has(move.id)).reduce((sum, move) => sum + (Number(move.qty) || 0), 0)) || 0;
  }
  // สถานะคำขอเบิกยางเส้นยาว (ไม่เก็บในฐานข้อมูล): คำขอ open ของใบ × รหัสเดียวกันเรียงตามเวลาขอ ได้ครบเมื่อยอดที่ SR จ่ายตั้งแต่คำขอแรก >= ยอดขอสะสมถึงคำขอนั้น
  // คืน { status: open | covered | cancelled, issued (ส่วนที่นับให้คำขอนี้), remaining }
  function grRequestState(data, request) {
    if (!request || request.status === "cancelled") return { status: "cancelled", issued: 0, remaining: 0 };
    const queue = (data?.rodRequests ?? []).filter((row) => row.status === "open" && row.orderId === request.orderId && row.itemCode === request.itemCode)
      .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a.id).localeCompare(String(b.id)));
    const first = queue[0];
    let pool = first ? grIssuedSince(data, request.orderId, request.itemCode, first.createdAt) : 0;
    for (const row of queue) {
      const take = Math.min(pool, Number(row.qty) || 0);
      pool = rodRound(pool - take);
      if (row.id === request.id) {
        const remaining = Math.max(0, rodRound((Number(row.qty) || 0) - take));
        return { status: remaining <= 1e-9 ? "covered" : "open", issued: rodRound(take), remaining };
      }
    }
    return { status: "open", issued: 0, remaining: Number(request.qty) || 0 };
  }
  // คำขอที่ SR ยังต้องจ่าย (งานของ SR): คำขอ open ที่ยังไม่ครบ ของใบที่ปล่อยผลิตอยู่ เรียงเก่าก่อน [{ request, issued, remaining, order }]
  function grOpenRequests(data, { orderId = null, jobId = null } = {}) {
    const orders = new Map((data?.orders ?? []).map((order) => [order.id, order]));
    return (data?.rodRequests ?? []).filter((row) => row.status === "open" && (!orderId || row.orderId === orderId) && (!jobId || row.jobId === jobId))
      .map((request) => ({ request, order: orders.get(request.orderId) ?? null, ...grRequestState(data, request) }))
      .filter((entry) => entry.status === "open" && ["released", "in_progress"].includes(entry.order?.status))
      .sort((a, b) => (Number(a.request.createdAt) || 0) - (Number(b.request.createdAt) || 0));
  }
  // รหัสเส้นยาง (RB) ที่งาน GR นี้ตัด: บรรทัด RB ของผลระเบิดของใบที่ชิ้นแม่คือชิ้นของงาน (กฎเดียวกับ requestRods ของฐานข้อมูล)
  const grRodCodesOf = (order, job) => [...new Set((order?.explosion ?? []).filter((line) => line.kind === "RB" && line.parentCode === job?.itemCode).map((line) => line.itemCode))].sort();
  // ล็อตที่ SR จ่ายให้ใบ × รหัส (GR เห็นล็อตที่ได้): [{ lotId, lotNo, qty, at, by, moveId }] แถว issue ที่ยังไม่ถูกย้อน เก่าก่อน
  function grLotsIssued(data, orderId, itemCode = null) {
    const reversed = rodReversedIds(data?.rodMoves);
    const lots = new Map((data?.rodLots ?? []).map((lot) => [lot.id, lot]));
    return (data?.rodMoves ?? []).filter((move) => move.kind === "issue" && move.forOrderId === orderId && (!itemCode || move.itemCode === itemCode) && !reversed.has(move.id))
      .map((move) => ({ moveId: move.id, lotId: move.lotId, lotNo: lots.get(move.lotId)?.lotNo ?? "", itemCode: move.itemCode, qty: rodRound(-Number(move.qty) || 0), at: move.at, by: move.by }))
      .sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
  }
  // วันที่ทำงานตามเวลาไทย (YYYY-MM-DD) ของเวลา ms · offset = เลื่อนกี่วัน (−1 = เมื่อวาน)
  const grDay = (ms, offset = 0) => {
    const day = new Date((bangkokDay(ms) + offset) * 86400000);
    return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
  };
  // สรุปผลรายวัน (หน้า "สรุปผล"): กรองตาม { month: "YYYY-MM", workerId, stepCode, itemCode, customer, orderId, status = "active" } · คืน { records, byDay, byStep, byWorker, byReason }
  // แต่ละกลุ่ม { key, label, hours, good, reject, required (เฉพาะผลที่มีเป้า), percent } · required / percent = null เมื่อไม่มีผลใดที่มีเป้า
  // filters.dept (ค่าเริ่มต้น GR · 20261224010000) = เฉพาะผลของงานแผนกนั้น
  function grSummary(data, filters = {}, config = grConfig(data, filters.dept ?? "GR")) {
    const orders = new Map((data?.orders ?? []).map((order) => [order.id, order]));
    const dept = filters.dept ?? "GR";
    const records = (data?.grRecords ?? []).filter((record) => recordDept(data, record) === dept && (filters.status === "all" || record.status === (filters.status ?? "active"))
      && (!filters.month || String(record.workDate ?? "").startsWith(filters.month)) && (!filters.workerId || record.workerId === filters.workerId)
      && (!filters.stepCode || record.stepCode === filters.stepCode) && (!filters.itemCode || record.itemCode === filters.itemCode)
      && (!filters.orderId || record.orderId === filters.orderId) && (!filters.customer || orders.get(record.orderId)?.customer === filters.customer))
      .sort((a, b) => String(b.workDate).localeCompare(String(a.workDate)) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    const group = (keyOf, labelOf) => {
      const map = new Map();
      for (const record of records) {
        const key = keyOf(record);
        if (key === null || key === undefined || key === "") continue;
        const entry = map.get(key) ?? { key, label: labelOf(record), hours: 0, good: 0, reject: 0, required: null, targetGood: 0 };
        entry.hours = grRound(entry.hours + (Number(record.hours) || 0));
        entry.good = grRound(entry.good + (Number(record.good) || 0));
        entry.reject = grRound(entry.reject + (Number(record.reject) || 0));
        const need = grRequired(record.hours, grTarget(config, record.itemCode, record.stepCode));
        if (need !== null) { entry.required = grRound((entry.required ?? 0) + need); entry.targetGood = grRound(entry.targetGood + (Number(record.good) || 0)); }
        map.set(key, entry);
      }
      return [...map.values()].map(({ targetGood, ...entry }) => ({ ...entry, percent: entry.required === null ? null : grPercent(targetGood, entry.required) }));
    };
    const byDay = group((record) => record.workDate, (record) => record.workDate).sort((a, b) => String(b.key).localeCompare(String(a.key)));
    const byStep = group((record) => record.stepCode, (record) => grStepName(config, record.stepCode))
      .sort((a, b) => (Number(grStepOf(config, a.key)?.seq) || 999) - (Number(grStepOf(config, b.key)?.seq) || 999));
    const byWorker = group((record) => record.workerId, (record) => record.workerName || record.workerId).sort((a, b) => String(a.label).localeCompare(String(b.label), "th"));
    const reasons = new Map();
    for (const record of records) {
      if (!(Number(record.reject) > 0)) continue;
      const key = record.reason || "ไม่ระบุ";
      reasons.set(key, grRound((reasons.get(key) ?? 0) + Number(record.reject)));
    }
    const byReason = [...reasons].map(([reason, reject]) => ({ key: reason, label: reason, reject })).sort((a, b) => b.reject - a.reject);
    return { records, byDay, byStep, byWorker, byReason };
  }

  // ---------- มอบหมายงาน GR / PT / BG / PK (20270302010000_bom_gr_assignments.sql · 20270304010000_bom_dept_assignments.sql) ----------
  // แถวไม่เก็บแผนก: แผนก = แผนกของงาน (grAssignmentDept) · รหัสขั้นขึ้นต้นด้วยแผนก จึงไม่ปนกันข้ามแผนก
  // ชุด grAssignments: { id, jobId, orderId, itemCode, stepCode, workerId, workerName, assignedDate (YYYY-MM-DD ตามเวลาไทย · เซิร์ฟเวอร์กำหนด), hours, qty, status (open | cancelled), cancelReason, createdBy, createdAt, ... }
  // "เสร็จ" ไม่เก็บ คิดจากผลรายวัน ตรงกับ private.bom_gr_assigned_done: ผู้ทำคนเดียวกัน x งาน x ขั้นเดียวกัน
  //  - นับ ดี + เสีย ของผลที่ยังใช้อยู่ ซึ่งวันที่ทำงาน >= วันที่มอบ และบันทึกหลังมอบ (เวลาบันทึก >= เวลามอบ) ของแถวมอบที่เก่าที่สุด (ผลที่หัวหน้าลงไว้ก่อนมอบไม่นับ)
  //  - แจกให้แถวมอบที่เปิดอยู่เรียง (วันที่มอบ, เวลามอบ, id): แถวแรกได้ก่อนจนเต็มยอด ส่วนที่เหลือไปแถวถัดไป ยอดที่เกินแถวสุดท้ายไม่นับ · แถวที่ยกเลิกไม่เข้าลำดับ
  // มอบหมายที่เปิดอยู่ = status open และผู้ทำยังรายงานไม่ถึงยอดที่มอบ · ยอดที่ยังไม่ถึงของวันนี้ยกไปวันถัดไปกับผู้ทำคนเดิม (ไม่มีวันหมดอายุ จนครบยอดหรือหัวหน้ายกเลิก)
  const GR_DAY_HOURS = 8;
  const grAsgOrder = (a, b) => String(a.assignedDate).localeCompare(String(b.assignedDate)) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a.id).localeCompare(String(b.id));
  // ดัชนีครั้งเดียวต่อข้อมูลหนึ่งชุด (สร้างหนึ่งครั้งต่อการวาดหน้า แล้วส่งให้ทุกฟังก์ชันด้านล่าง): อ่านผลรายวันรอบเดียว ไม่สแกนซ้ำต่อแถวมอบ
  function grAssignmentIndex(data) {
    const groups = new Map();
    const byId = new Map();
    const assigned = new Set();
    const held = new Set();
    for (const assignment of data?.grAssignments ?? []) {
      // ปิดแล้ว (closed · หัวหน้ายืนยันปิดเมื่อส่งครบ 20270303010000) ยังอยู่ในลำดับแจกยอด ไม่งั้นผลที่นับให้แถวนั้นไหลไปแถวถัดไป
      if (assignment?.status !== "open" && assignment?.status !== "closed") continue;
      const key = `${assignment.jobId}|${assignment.stepCode}|${assignment.workerId}`;
      if (!groups.has(key)) groups.set(key, { list: [], records: [] });
      groups.get(key).list.push(assignment);
      assigned.add(`${assignment.jobId}|${assignment.stepCode}`);
      if (assignment.status === "open") held.add(`${assignment.jobId}|${assignment.stepCode}`);
    }
    const recorded = new Map();
    for (const record of data?.grRecords ?? []) {
      if (record.status !== "active") continue;
      const units = (Number(record.good) || 0) + (Number(record.reject) || 0);
      const stepKey = `${record.jobId}|${record.stepCode}`;
      recorded.set(stepKey, (recorded.get(stepKey) ?? 0) + units);
      groups.get(`${stepKey}|${record.workerId}`)?.records.push(record);
    }
    const stepLeft = new Map();
    const workerOpen = new Map();
    const waiting = [];
    for (const group of groups.values()) {
      group.list.sort(grAsgOrder);
      const first = group.list[0];
      const counted = group.records.filter((record) => String(record.workDate) >= String(first.assignedDate) && (Number(record.createdAt) || 0) >= (Number(first.createdAt) || 0))
        .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a.id).localeCompare(String(b.id)));
      // เติมทีละชิ้น: ของดีก่อนของเสียในผลเดียวกัน แถวมอบถัดไปรับต่อเมื่อแถวก่อนเต็ม
      let at = 0;
      const fill = group.list.map((assignment) => ({ assignment, qty: Math.max(0, Number(assignment.qty) || 0), good: 0, done: 0 }));
      for (const record of counted) {
        for (const [kind, count] of [["good", Number(record.good) || 0], ["reject", Number(record.reject) || 0]]) {
          let rest = count;
          while (rest > 0 && at < fill.length) {
            const slot = fill[at];
            const take = Math.min(rest, slot.qty - slot.done);
            if (take > 0) { slot.done += take; if (kind === "good") slot.good += take; rest -= take; }
            if (slot.done >= slot.qty) at += 1;
          }
        }
      }
      for (const slot of fill) {
        const { assignment } = slot;
        const left = Math.max(0, grRound(slot.qty - slot.done));
        byId.set(assignment.id, { done: grRound(slot.done), good: grRound(slot.good), left });
        if (assignment.status === "open" && left <= 0) waiting.push(assignment);
        if (assignment.status === "open" && left > 0) {
          const stepKey = `${assignment.jobId}|${assignment.stepCode}`;
          stepLeft.set(stepKey, (stepLeft.get(stepKey) ?? 0) + left);
          if (!workerOpen.has(assignment.workerId)) workerOpen.set(assignment.workerId, []);
          workerOpen.get(assignment.workerId).push(assignment);
        }
      }
    }
    for (const list of workerOpen.values()) list.sort(grAsgOrder);
    waiting.sort(grAsgOrder);
    const info = (assignment) => byId.get(assignment?.id) ?? { done: 0, good: 0, left: assignment?.status === "open" ? Math.max(0, Number(assignment?.qty) || 0) : 0 };
    return {
      doneOf: (assignment) => info(assignment).done,
      goodOf: (assignment) => info(assignment).good,
      leftOf: (assignment) => info(assignment).left,
      isOpen: (assignment) => assignment?.status === "open" && info(assignment).left > 0,
      openOf: (workerId) => workerOpen.get(workerId) ?? [],
      // ส่งครบยอดแล้ว รอหัวหน้ายืนยันปิด (status open · ยอดที่เหลือ 0) · ไม่ระบุผู้ทำ = ทุกคน
      waitingOf: (workerId = null) => (workerId ? waiting.filter((assignment) => assignment.workerId === workerId) : [...waiting]),
      isWaiting: (assignment) => assignment?.status === "open" && byId.has(assignment.id) && info(assignment).left <= 0,
      recordedOf: (jobId, stepCode) => recorded.get(`${jobId}|${stepCode}`) ?? 0,
      assignedLeftOf: (jobId, stepCode) => stepLeft.get(`${jobId}|${stepCode}`) ?? 0,
      // ขั้นนี้เคยมอบแล้ว (เปิดอยู่หรือปิดแล้ว ไม่นับที่ยกเลิก)
      isAssigned: (jobId, stepCode) => assigned.has(`${jobId}|${stepCode}`),
      // มีการมอบที่ยังไม่ปิดและไม่ถูกยกเลิก = เอาขั้นนี้ออกจากงานไม่ได้ (ตรงกับฐานข้อมูล 20270305010000)
      isHeld: (jobId, stepCode) => held.has(`${jobId}|${stepCode}`),
      groupOf: (jobId, stepCode, workerId) => groups.get(`${jobId}|${stepCode}|${workerId}`)?.list ?? [],
    };
  }
  const grAssignmentDone = (data, assignment, ix = grAssignmentIndex(data)) => ix.doneOf(assignment);
  // ของดีที่ผู้ทำรายงานให้แถวมอบนี้ (ไว้แสดงแถบ ดี/ยอดที่มอบ · การนับว่าครบยอดใช้ ดี + เสีย ตามด้านบน)
  const grAssignmentGood = (data, assignment, ix = grAssignmentIndex(data)) => ix.goodOf(assignment);
  const grAssignmentLeft = (data, assignment, ix = grAssignmentIndex(data)) => ix.leftOf(assignment);
  const grAssignmentOpen = (data, assignment, ix = grAssignmentIndex(data)) => ix.isOpen(assignment);
  // ยกมาจากวันก่อน: เปิดอยู่และวันที่มอบก่อนวันนี้
  const grAssignmentCarried = (data, assignment, today, ix = grAssignmentIndex(data)) => ix.isOpen(assignment) && String(assignment.assignedDate) < String(today);
  // ยังยกเลิกได้ = เปิดอยู่และยังไม่มีผลถูกนับให้แถวนี้ (ตรงกับฐานข้อมูล)
  const grAssignmentCancelable = (data, assignment, ix = grAssignmentIndex(data)) => assignment?.status === "open" && ix.doneOf(assignment) === 0;
  // แผนกของแถวมอบ = แผนกของงาน (งานที่ไม่พบ = null)
  const grAssignmentDept = (data, assignment) => (data?.jobs ?? []).find((job) => job.id === assignment?.jobId)?.dept ?? null;
  const grAssignmentsOf = (data, filter = {}) => (data?.grAssignments ?? []).filter((assignment) => (!filter.workerId || assignment.workerId === filter.workerId)
    && (!filter.jobId || assignment.jobId === filter.jobId) && (!filter.stepCode || assignment.stepCode === filter.stepCode));
  // งานที่ผู้ทำมีเปิดอยู่ เรียงเก่าก่อน (งานที่ยกมาขึ้นก่อน) แล้วตามเวลาที่มอบ
  const grOpenAssignments = (data, workerId, ix = grAssignmentIndex(data)) => (workerId ? [...ix.openOf(workerId)] : []);
  // พนักงานบันทึกผลของงาน x ขั้นนี้ได้ไหม (กติกาเดียวกับ bom_gr_save_record): มีมอบหมายเปิดอยู่และวันที่มอบ <= วันที่ทำงาน
  const grStaffAssigned = (data, workerId, jobId, stepCode, workDate, ix = grAssignmentIndex(data)) => Boolean(workerId)
    && ix.groupOf(jobId, stepCode, workerId).some((assignment) => ix.isOpen(assignment) && String(assignment.assignedDate) <= String(workDate));
  // ยอดของขั้นที่ยังไม่ได้มอบ = ต้องทำของขั้น (qtyTarget ในแผนของงาน) - (ดี + เสีย) ที่บันทึกแล้วของทุกคน - ส่วนที่มอบไว้ยังไม่ทำ · null = งานนี้ไม่มีขั้นนี้
  function grStepRemaining(data, jobId, stepCode, ix = grAssignmentIndex(data)) {
    const step = (grPlanOf(data, jobId)?.steps ?? []).find((entry) => entry.code === stepCode);
    if (!step) return null;
    return Math.max(0, grRound((Number(step.qtyTarget) || 0) - ix.recordedOf(jobId, stepCode) - ix.assignedLeftOf(jobId, stepCode)));
  }
  // มอบหมายเสร็จสิ้น (เจ้าของสั่ง 2026-12-22): แบ่งขั้นของงานเป็น keep = เคยมอบหรือมีผลแล้ว (คงลำดับและต้องทำเดิม) · drop = ไม่เคยมอบและไม่มีผล (เอาออกจากงาน)
  // short = ขั้นใน keep ที่มอบยังไม่ครบ [{ code, left }] (หัวหน้ามอบส่วนที่ขาดเพิ่มทีหลังได้) · completes = เหลือแค่ keep แล้วยอดดีของงานถึงแผน (งานเสร็จทันที) · null = งานยังไม่ตั้งขั้นตอน
  function grFinishPlan(data, job, ix = grAssignmentIndex(data)) {
    const steps = grPlanOf(data, job?.id)?.steps;
    if (!steps?.length) return null;
    const recorded = new Set(grActiveRecords(data, job.id).map((record) => record.stepCode));
    const used = (step) => recorded.has(step.code) || ix.isAssigned(job.id, step.code);
    const keep = steps.filter(used);
    const short = keep.map((step) => ({ code: step.code, left: grStepRemaining(data, job.id, step.code, ix) })).filter((row) => row.left >= 1);
    const good = grJobTotals(data, job.id, keep)?.good ?? 0;
    return { keep, drop: steps.filter((step) => !used(step)), short, completes: recorded.size > 0 && good + 1e-9 >= (Number(job.qtyPlanned) || 0) };
  }
  // ชั่วโมงที่ผู้ทำมีเหลืออยู่ของงานที่เปิด = ชั่วโมงที่มอบ x ส่วนที่ยังไม่ทำ ÷ ยอดที่มอบ (มอบวันนี้ยังไม่ทำ = เต็มจำนวน) · ใช้เทียบกับวันละ 8 ชม.
  const grWorkerHours = (data, workerId, ix = grAssignmentIndex(data)) => grRound(ix.openOf(workerId)
    .reduce((total, assignment) => total + (Number(assignment.hours) || 0) * ix.leftOf(assignment) / Math.max(1, Number(assignment.qty) || 1), 0) * 100) / 100;
  // ---------- เริ่มงาน / พักงาน / ส่งงาน (20270303010000_bom_gr_work_sessions.sql) ----------
  // แถวมอบหมายเก็บเวลาทำงานเอง: runSince (ms · กำลังทำตั้งแต่ · null = พักอยู่) · billFrom (ms · ช่วงที่กำลังทำซึ่งยังไม่ได้คิดเป็นชั่วโมงของผลที่ส่ง)
  //   workedSec (วินาทีที่ทำแล้วของช่วงที่พักไปแล้วทั้งหมด) · unbilledSec (วินาทีของช่วงที่พักแล้วซึ่งยังไม่ได้คิดเป็นชั่วโมง) · startedAt (เริ่มครั้งแรก · null = ยังไม่เคยเริ่ม)
  // ส่งงาน = ผลรายวันหนึ่งแถว ชั่วโมง = เวลาที่ยังไม่ได้คิด (unbilledSec + ช่วงที่กำลังทำ) ปัดเป็นทศนิยม 2 ตำแหน่ง อย่างน้อย 0.01 ไม่เกิน 24 (ตรงกับ private.bom_gr_bill_hours)
  const msOf = (value) => (value === null || value === undefined || value === "" ? null : Number(value));
  const grWorkRunning = (assignment) => msOf(assignment?.runSince) !== null;
  const grWorkStarted = (assignment) => msOf(assignment?.startedAt) !== null;
  // กติกาเวลา (เจ้าของสั่ง 2026-12-23 · ตรงกับ private.bom_work_split ของ 20270306010000 · เวลาไทย):
  //   หักพักเที่ยง 12:00–13:00 · หลัง 17:00 = OT ทั้งหมด · ไม่ได้กด ทำ OT (runOt) = หยุดเองที่ 17:00 · OT หยุดเองตอนเที่ยงคืน
  //   otDays = [{ date, sec, on (กด ทำ OT ของวันนั้น = มีผลทุกงานของคนนั้นทั้งวัน), confirmedBy, confirmedAt }] OT ที่ปิดช่วงแล้วและการยืนยันของหัวหน้ารายวัน (sec 0 = ยืนยันไว้ก่อนทำ)
  const WORK_HOUR = 3600000;
  const dayStart = (ms) => bangkokDay(ms) * 86400000 - 7 * WORK_HOUR;
  const grWorkEnd = (since, ot = false) => dayStart(since) + (ot ? 24 : 17) * WORK_HOUR;
  // วินาทีของช่วงที่กำลังทำ นับตั้งแต่ from: { normal, ot } · พักอยู่ = 0
  function grWorkSpan(assignment, now, from = assignment?.runSince) {
    if (!grWorkRunning(assignment)) return { normal: 0, ot: 0 };
    const since = msOf(assignment.runSince);
    const five = grWorkEnd(since);
    const start = Math.max(since, msOf(from) ?? since);
    const end = Math.min(Number(now), grWorkEnd(since, assignment.runOt));
    const overlap = (a, b) => Math.max(0, Math.min(end, b) - Math.max(start, a));
    return { normal: (overlap(-Infinity, five) - overlap(five - 5 * WORK_HOUR, five - 4 * WORK_HOUR)) / 1000, ot: assignment.runOt ? overlap(five, Infinity) / 1000 : 0 };
  }
  // กำลังนับอยู่จริง (ช่วงที่เริ่มไว้ยังไม่หยุดเอง)
  const grWorkLive = (assignment, now) => grWorkRunning(assignment) && Number(now) < grWorkEnd(msOf(assignment.runSince), assignment.runOt);
  const grWorkSeconds = (assignment, now) => { const span = grWorkSpan(assignment, now); return Math.max(0, Number(assignment?.workedSec) || 0) + span.normal + span.ot; };
  const grBillSeconds = (assignment, now) => { const span = grWorkSpan(assignment, now, assignment?.billFrom); return Math.max(0, Number(assignment?.unbilledSec) || 0) + span.normal + span.ot; };
  // OT รายวันของแถวมอบ รวมช่วงที่กำลังทำ · เรียงวันเก่าก่อน
  function grOtDays(assignment, now) {
    const days = (assignment?.otDays ?? []).map((day) => ({ ...day, sec: Number(day.sec) || 0 }));
    const { ot } = grWorkSpan(assignment, now);
    if (ot > 0) {
      const date = grDay(msOf(assignment.runSince));
      const found = days.find((day) => day.date === date);
      if (found) found.sec += ot; else days.push({ date, sec: ot, on: false, confirmedBy: null, confirmedAt: null });
    }
    return days.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }
  const grBillHours = (seconds) => Math.min(GR_LIMITS.hours, Math.max(0.01, Math.round((Number(seconds) || 0) / 36) / 100));
  // เวลาทำงานที่แสดง: 5905 → "0 วัน 1 ชม. 38 นาที 25 วินาที" · 1 วัน = 8 ชม.ทำงาน (กติกาบริษัท)
  const grClockParts = (seconds) => {
    const total = Math.floor(Math.max(0, Number(seconds) || 0));
    return [[Math.floor(total / (GR_DAY_HOURS * 3600)), "วัน"], [Math.floor(total / 3600) % GR_DAY_HOURS, "ชม."], [Math.floor(total / 60) % 60, "นาที"], [total % 60, "วินาที"]];
  };
  const grClock = (seconds) => grClockParts(seconds).map(([value, unit]) => `${value} ${unit}`).join(" ");

  // ---------- ฟอร์มมอบหมายงาน (เจ้าของสั่ง 2026-12-22) ----------
  // หัวหน้ากรอก เป้า/ชม. หนึ่งค่าของขั้น (ชิ้นต่อชั่วโมงที่ 100% · เป้าที่ใช้ = เป้ามาตรฐานใหม่ของรหัสชิ้น × ขั้น) และจำนวนชิ้นของแต่ละคน
  // จำนวนเกินยอดของใบได้ (ทำเผื่อสต็อก) ไม่เกิน GR_LIMITS.qty รวมทั้งครั้ง · ชั่วโมงตามแผนรายคน = จำนวน ÷ เป้า (ระบบคิด ปัด 2 ตำแหน่ง อย่างน้อย 0.01 ไม่เกิน GR_LIMITS.planHours)
  // ชั่วโมงที่ทำจริงมาจากนาฬิกาเริ่ม / พัก / ส่งงาน · ตรงกับ private.bom_gr_save_assignment (20270303010000)
  const grPlanHours = (qty, perHour) => (Number(perHour) > 0 && Number(qty) > 0 ? Math.max(0.01, Math.round(Number(qty) / Number(perHour) * 100) / 100) : null);
  // เป้าตั้งต้นของฟอร์ม: เป้าในตั้งค่าของแผนก ของรหัสชิ้น × ขั้น · ไม่มี = เป้าของการมอบครั้งล่าสุดของรหัสชิ้น × ขั้นนี้ (จำนวน ÷ ชั่วโมงตามแผน) · ไม่เคยมี = null (หัวหน้าต้องตั้ง)
  function grAssignTarget(data, config, itemCode, stepCode) {
    const set = grTarget(config, itemCode, stepCode);
    if (set) return set;
    const code = canonicalCode(itemCode);
    let last = null;
    for (const row of data?.grAssignments ?? []) {
      if (row.status === "cancelled" || canonicalCode(row.itemCode) !== code || row.stepCode !== stepCode || !(Number(row.hours) > 0) || !(Number(row.qty) > 0)) continue;
      if (!last || (Number(row.createdAt) || 0) >= (Number(last.createdAt) || 0)) last = row;
    }
    return last ? Math.round(Number(last.qty) / Number(last.hours) * 100) / 100 : null;
  }
  // ตรวจฟอร์มมอบหมาย: entries = [{ qty }] (ค่าที่หัวหน้ากรอก) · perHour = เป้า/ชม. · remaining = ยอดของขั้นที่ยังไม่ได้มอบ
  // คืน { qtys, hours (รายคน), total, remaining, over (ส่วนที่เกินยอดของใบ = ทำเผื่อสต็อก), error }
  // error: "" | "none" (ไม่มีคน) | "none_left" (ขั้นนี้มอบครบแล้ว) | "no_target" | "bad_target" | "bad_qty" | "too_many" (รวมเกิน GR_LIMITS.qty) | "too_long" (ชั่วโมงของคนใดเกิน GR_LIMITS.planHours)
  function grAssignCheck(entries, perHour, remaining) {
    const left = Math.max(0, Math.floor(Number(remaining) || 0));
    const raw = (entries ?? []).map((entry) => (entry?.qty === undefined || entry?.qty === null || String(entry.qty).trim() === "" ? NaN : Number(entry.qty)));
    const qtys = raw.map((qty) => (Number.isFinite(qty) ? qty : 0));
    const total = qtys.reduce((sum, qty) => sum + qty, 0);
    const per = perHour === undefined || perHour === null || String(perHour).trim() === "" ? NaN : Number(perHour);
    const perOk = Number.isFinite(per) && per > 0 && per <= GR_LIMITS.perHour;
    const hours = qtys.map((qty) => (perOk && Number.isInteger(qty) && qty >= 1 ? grPlanHours(qty, per) : null));
    const out = { qtys, hours, total, remaining: left, over: Math.max(0, total - left), error: "" };
    if (!raw.length) return { ...out, error: "none" };
    if (left < 1) return { ...out, error: "none_left" };
    if (!Number.isFinite(per) || per <= 0) return { ...out, error: "no_target" };
    if (!perOk) return { ...out, error: "bad_target" };
    if (raw.some((qty) => !Number.isInteger(qty) || qty < 1 || qty > GR_LIMITS.qty)) return { ...out, error: "bad_qty" };
    if (total > GR_LIMITS.qty) return { ...out, error: "too_many" };
    if (hours.some((value) => value > GR_LIMITS.planHours)) return { ...out, error: "too_long" };
    return out;
  }

  // ---------- จัดรูปแบบ ----------
  // วันที่แบบเดียวกับ formatDate ของระบบหลัก: วัน เดือนย่อ ปี พ.ศ. 4 หลัก (เช่น 6 พ.ย. 2569)
  const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const fmtDate = (ms) => {
    if (!ms || !Number.isFinite(Number(ms))) return "-";
    const d = new Date(Number(ms));
    return `${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`;
  };
  const fmtDateTime = (ms) => {
    if (!ms) return "-";
    const d = new Date(Number(ms));
    return `${fmtDate(ms)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  // ตัวเลขปริมาณ: จำนวนเต็มไม่มีทศนิยม เศษแสดงถึง 4 ตำแหน่ง (อัตราส่วน RB ต่อ SE เช่น 0.0323)
  const fmtQty = (n, digits = null) => {
    const value = Number(n);
    if (n === null || n === undefined || Number.isNaN(value)) return "-";
    const d = digits ?? (Number.isInteger(value) ? 0 : Math.abs(value) < 1 ? 4 : 2);
    return value.toLocaleString("th-TH", { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  // เวลา (นาที) และเงิน (บาท) ของโครงสร้างสินค้า: ไม่เติมศูนย์ท้าย
  const fmtNum = (n, maxDigits = 2) => {
    const value = Number(n);
    if (n === null || n === undefined || Number.isNaN(value)) return "-";
    return value.toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: maxDigits });
  };
  const toInputDate = (ms) => {
    if (!ms || !Number.isFinite(Number(ms))) return "";
    const d = new Date(Number(ms));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const fromInputDate = (text) => {
    const [y, m, d] = String(text ?? "").split("-").map(Number);
    if (!y || !m || !d) return NaN;
    return new Date(y, m - 1, d).getTime();
  };
  const orderTypeOf = (country) => (/^(thailand|ไทย|th)$/i.test(String(country ?? "").trim()) ? "SA" : "EX");

  const api = {
    DAY, KINDS, MANUFACTURED, NEEDS_BOM_KINDS, CATEGORIES, categoryOf, LEAF_KINDS, childKindError, reachedFrom, DEPTS, DEPT_LABEL, DUE_DEPTS, FG_STOCK_AUDIT_TEXT, ROD_STOCK_AUDIT_TEXT, ROD_STOCK_AUDIT_TEXT_LEGACY, PROCESS_FLOW, flowStepOf, sortLinesByFlow, FLOW_DEPTS, UOMS, PACKAGES, COLOR_SETS, COLOR_MASTERS,
    piNumber, piYear, LEAD_DAYS, defaultDueDates, producerPair, SHEETS, sheetOf, sheetLines,
    canonicalCode, isBlankCode, kindOf, ownerDeptOf, parseFgCode, buildFgCode, parseRbCode, parseSeCode, buildRbCode, buildSeCode,
    parseColorCode, colorName, colorOfCode, colorSlotKey, recolorCode, renameColor, colorSlotsOf, colorChangePlan,
    normalizeUom, uomLabel, ceilCountQty, issueDefaultQty, bangkokDay, bomRevisionLocked, rbPerSe, rbCutQty, rbCutDiffers, parseDelimited, detectHeader, readFlatRows, sheetNumber, parseBomPaste, auditMaster, buildFromFlat, subpartOptions, subpartIndex, explode, aggregateRequirements, netRequirements, groupByDept, toMake, wholeRods, partNeeds, partShortAllOrders, jobSupplyLimit, fgLabel, suggestFgName, draftBefore, draftPartDemand, draftRubberJobs, partReserved, partOnOrder, partReturned, partReturnLines, partReceivers, partReceiverGroups, fgPosition, fgReverseBlock, fgReverseReopens, fgOnHand, fgFreeList, fgStockForDraft, fgStockLock, noBomInOrder, countedCodes,
    ROD_SPEC_KEYS, ROD_SPEC_LABEL, ROD_STATUS_LABEL, ROD_DECISION_LABEL, ROD_FREE_ORDER, rodBalance, rodOwnerFree, rodBuckets, rodFree, rodOwned, rodBucketOrder, rodFifo, qcVerdict, rodCodesOf, rodStockForDraft, rodTaken, rodIssued, rodReversedIds, rodIssueNeeds, rodSummary,
    ROD_LOCATION_MAX, ROD_LOT_NO_MAX, ROD_RESERVED_LOT_PREFIX, ROD_SOURCE_LABEL, rodAttrs, LENGTH_UNITS, lengthUnitOf, lengthText, SLOT_NONE_ZONE, slotNorm, slotLabel, slotZone, unitTotals, unitsText, slotSortKey, slotCompare, rodLotSlots, rodSlotBalance, rodSlots, rodSlotSearch,
    GR_DEFAULT_CONFIG, GR_LIMITS, GR_STEP_CODE, GR_STEP_KIND_LABEL, GR_TARGET_FACTOR, GR_RECORD_STATUS_LABEL, GR_HANDOVER_STATUS_LABEL, GR_REQUEST_STATUS_LABEL,
    STEP_DEPTS, DEPT_DEFAULT_CONFIG, deptStepCode, isStepDept, configDept, handoverFrom, handoverTo, recordDept, stepWorkers,
    deptHandoverSummary, pkToWhPosition, pkReadiness, deptMaterials,
    grConfig, grPeople, grStepOf, grStepName, grTarget, grRequired, grPercent, grPlanOf, grDefaultSteps, grActiveRecords, grJobTotals, grHandoverSummary, grJobProgress,
    grIssuedSince, grRequestState, grOpenRequests, grRodCodesOf, grLotsIssued, grDay, grSummary,
    GR_DAY_HOURS, grFinishPlan, grAssignmentIndex, grAssignmentDone, grAssignmentGood, grAssignmentLeft, grAssignmentOpen, grAssignmentCarried, grAssignmentCancelable, grAssignmentDept, grAssignmentsOf, grOpenAssignments, grStaffAssigned, grStepRemaining, grWorkerHours, grPlanHours, grAssignTarget, grAssignCheck,
    grWorkRunning, grWorkStarted, grWorkLive, grWorkEnd, grWorkSpan, grWorkSeconds, grBillSeconds, grBillHours, grOtDays, grClock, grClockParts,
    DEFAULT_PROCESSES, structureTree, flowOf, productionSteps,
    toCsv, fmtDate, fmtDateTime, fmtQty, fmtNum, toInputDate, fromInputDate, orderTypeOf,
  };
  if (isNode) module.exports = api;
  else root.MNP_BOM_RULES = api;
})(typeof window !== "undefined" ? window : globalThis);
