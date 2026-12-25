// RubberFlow MES (แผนก RB โหมดทดสอบ) — กฎธุรกิจทั้งหมดของสายผลิตยาง 4 สถานี ยกมาจาก prototypes/rubber-mes/src/data/actions.js ทั้งไฟล์
// ไม่มี DOM/Supabase เทสต์ด้วย node --test (scripts/tests/rubberflow-actions.test.mjs)
//
// ทุก action แก้ไข "ร่าง" ของ state ที่ clone มาแล้ว: action(draft, payload, ctx) โดย ctx = { now, user, remote?, idSuffix? }
// ถ้ากฎใดไม่ผ่านจะ throw Error ข้อความภาษาไทย (modules/rubberflow-store.js จับไปแสดง toast และไม่บันทึกร่างนั้น)
// ในเบราว์เซอร์จริงข้อมูลทุกชุดอยู่ในฐานข้อมูล (ctx.remote) ซึ่งตัดสินสิทธิ์ สถานะ และตัวเลขที่คำนวณเอง (สต็อกล็อตหลังชั่ง ยอดส่งต่อ/คงเหลือของใบส่งมอบ ยอดผลิตของใบ การใช้แม่พิมพ์) อีกครั้ง
// ตรงนี้คำนวณสำเนาของตัวเองให้หน้าจอเห็นทันที (ส่วนต่างที่ฐานข้อมูลตอบกลับแก้ให้ตรง) · โหมดสาธิตอยู่ใน localStorage (ข้อมูลสมมติ) กฎส่วนนั้นเป็นกฎของเดโม ไม่ใช่การควบคุมสิทธิ์ของระบบจริง — ดูหัวข้อ "RubberFlow MES" ใน README
// โหลดหลัง modules/rubberflow-rules.js (ใน Node เทสต์ตั้ง globalThis.MNP_RUBBERFLOW_RULES ก่อน require ไฟล์นี้)
(function (root) {
  const rules = () => root.MNP_RUBBERFLOW_RULES;

  // เลขเอกสาร <prefix>-<yyyymmdd>-<nn>: โหมดฐานข้อมูลออกจากเลขสูงสุดของวันนั้นในรายการที่มี + 1 (เครื่องอื่นออกซ้ำ = ฐานข้อมูลตอบ RF_STALE แล้วบันทึกอีกครั้งได้) · โหมดสาธิตใช้ตัวนับในเครื่อง
  function nextId(d, prefix, now, ctx, rows, idOf) {
    const key = `${prefix}-${rules().ymd(now)}`;
    if (ctx?.remote) {
      const top = (rows ?? []).reduce((max, row) => {
        const id = String(idOf(row));
        const tail = id.startsWith(`${key}-`) ? id.slice(key.length + 1) : "";
        return /^\d+$/.test(tail) ? Math.max(max, Number(tail)) : max;
      }, 0);
      return `${key}-${String(top + 1).padStart(2, "0")}`;
    }
    d.counters[key] = (d.counters[key] || 0) + 1;
    return `${key}-${String(d.counters[key]).padStart(2, "0")}`;
  }
  const rowId = (row) => row.id;

  function audit(d, ctx, action, detail) {
    d.audit.unshift({ at: ctx.now, user: ctx.user?.name || "ระบบ", action, detail });
    if (d.audit.length > 400) d.audit.length = 400;
  }

  function fail(message) {
    throw new Error(message);
  }

  // ค่าที่ขาด (undefined / null / ว่าง) ไม่พิมพ์เป็นคำว่า undefined ในข้อความ: ใช้คำกลางแทน · คืนมีช่องว่างนำหน้าเมื่อมีค่า (ต่อท้ายชื่อสิ่งที่หาไม่พบ)
  const ref = (value, fallback = "ที่เลือก") => (value === undefined || value === null || String(value).trim() === "" ? fallback : ` ${String(value).trim()}`);

  function num(value, label) {
    const n = Number(value);
    if (value === "" || value === null || value === undefined || Number.isNaN(n)) fail(`กรุณาระบุ${label}`);
    return n;
  }

  const STD_APPROVE_MAX = 500; // ตรงกับ private.rf_approve_standards
  // รหัสวัตถุดิบ / รหัสสูตร ใช้รูปแบบเดียวกับฐานข้อมูล (rf_materials.code, rf_recipes.recipe_code) เพื่อบอกผู้ใช้ก่อนส่ง
  const MATERIAL_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
  const RECIPE_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;

  const find = (rows, id, label) => rows.find((row) => row.id === id) || fail(`ไม่พบ${label}${ref(id)}`);

  function startOrderIfReleased(d, orderId, ctx) {
    const order = d.orders.find((row) => row.id === orderId);
    if (order && order.status === "released") {
      order.status = "in_progress";
      audit(d, ctx, "เริ่มผลิต", order.id);
    }
  }

  // ---------- ใบสั่งผลิต ----------

  // โหมดฐานข้อมูล (ctx.remote): ผู้ใช้คือบัญชีทดสอบที่มี flags planner / rb / rbHead (modules/rubberflow-store.js personaUser) · ฐานข้อมูลตัดสินสิทธิ์จริงอีกครั้ง
  // ตรงนี้ปฏิเสธก่อนส่งเพื่อให้ได้ข้อความไทย · โหมดสาธิต (localStorage) ไม่ตรวจสิทธิ์ในคำสั่ง เหมือนเดิม
  // ฝ่ายวางแผนคลังเคมี (ตรงกับ private.rf_chem_planner ของ 20261220010000 และ modules/rubberflow-store.js): แผนก PP หรือ admin / ผู้ช่วยผู้จัดการโรงงานขึ้นไป
  // ไม่ใช่ user.planner (รวมผู้จัดการแผนกทุกแผนกในสายผลิต) · นับคลัง RB = กลุ่มนี้ หรือผู้จัดการแผนก (department_manager) ของแผนก RB
  const CHEM_PLAN_ROLE_CODES = Object.freeze(["admin", "assistant_factory_manager", "factory_manager", "general_manager"]);
  const isChemPlanner = (user) => Boolean(user) && (user.role === "admin" || CHEM_PLAN_ROLE_CODES.includes(user.roleCode) || String(user.dept ?? "").toUpperCase() === "PP");
  const isRbCountHead = (user) => Boolean(user?.rb) && user.roleCode === "department_manager";
  const MAY = Object.freeze({
    master: (user) => Boolean(user.planner || user.rb), // วัตถุดิบ / สูตร (ร่าง) / เปิดใบสั่งผลิต: ฝ่ายวางแผนขึ้นไป หรือพนักงานแผนก RB
    approve: (user) => Boolean(user.rbHead), // อนุมัติสูตร: หัวหน้า RB ขึ้นไป
    // เปิดใบสั่งผลิตใหม่ และปล่อยผลิต (planned → released) = กลุ่มวางแผนเท่านั้น (โรงงานขั้น 6 · ทำที่โมดูล BOM) · แผนก RB และหัวหน้า RB เริ่มงาน พัก ผลิตต่อ ปิดงานได้ตามเดิม (work)
    openOrder: (user) => Boolean(user.planner),
    release: (user) => Boolean(user.planner), // ปล่อยผลิต
    work: (user) => Boolean(user.planner || user.rb), // สถานะอื่นของใบสั่งผลิต
    closePurchaseLine: (user) => Boolean(user.st || user.role === "admin"), // ปิดยอดที่เหลือของใบสั่งซื้อ: สิทธิ์เดียวกับรับเข้า (ST) ข้อความปฏิเสธของตัวเอง
    receiveMaterial: (user) => Boolean(user.st || user.role === "admin"), // รับวัตถุดิบเข้าคลัง (รวมรับเข้าตามใบสั่งซื้อ): แผนก ST เท่านั้น (admin ไว้แก้ปัญหา)
    holdMaterial: (user) => Boolean(user.planner || user.st || user.qa), // กักกันล็อตวัตถุดิบ: ST หรือ QA (ปลดกักกัน = releaseMaterial)
    requisition: (user) => Boolean(user.planner || user.rb), // เบิกเคมี (สร้างใบเบิกและจ่ายทันที) / จ่ายใบเก่าที่ค้างชั่ง: แผนก RB
    extraRequisition: (user) => Boolean(user.rbHead), // เบิกเกินใบสั่งผลิต: หัวหน้า RB ขึ้นไปเท่านั้น
    // ใบมาตรฐานการผลิต (20270310010000): ร่าง = พนักงาน RB หรือฝ่ายวางแผน · ค่าเผื่อของใบและค่ากลาง = หัวหน้า RB หรือหัวหน้า QA (นิยามเดียว rules.canSetTolerance) · อนุมัติ = หัวหน้า RB
    draftStandard: (user) => Boolean(user.planner || user.rb),
    setTolerance: (user) => rules().canSetTolerance(user),
    saveStandard: (user) => Boolean(user.planner || user.rb) || rules().canSetTolerance(user),
    approveStandard: (user) => Boolean(user.rbHead),
    station: (user) => Boolean(user.planner || user.rb), // ผสม ฉีด อบ ตกแต่ง ข้ามเวลาตาก ทำความสะอาดแม่พิมพ์: แผนก RB
    sendTransfer: (user) => Boolean(user.planner || user.rb), // สร้างใบส่งมอบ WIP: แผนก RB
    receiveTransfer: (user) => Boolean(user.planner || user.rb), // รับมอบ WIP ระหว่างสถานี: แผนก RB (20261204010000 · เดิมแผนก SR)
    // กล่องสินค้า (20261207010000): รับเข้าคลัง / ส่งมอบให้ลูกค้า = แผนก WH ทุกบทบาท หรือ admin (กลุ่มวางแผนดูอย่างเดียว) · ย้อน = ผู้จัดการแผนก WH หรือ admin
    receiveBoxes: (user) => Boolean(user.wh || user.role === "admin"),
    shipBoxes: (user) => Boolean(user.wh || user.role === "admin"),
    reverseBoxes: (user) => Boolean(user.whHead || user.role === "admin"),
    qc: (user) => Boolean(user.planner || user.qa), // ผลตรวจ เปิด/ปิด NCR: แผนก QA
    qaRelease: (user) => Boolean(rules().canQaRelease?.(user)), // ผลตรวจผ่าน/ไม่ผ่านของล็อตที่กัก: หัวหน้า QA หรือผู้จัดการโรงงานขึ้นไป (นิยามเดียว rules.canQaRelease · ฐานข้อมูล RF_QA_HEAD_ONLY)
    releaseMaterial: (user) => Boolean(rules().canReleaseMaterial?.(user)), // ปลดกักกันวัตถุดิบ: หัวหน้า QA หรือหัวหน้า ST หรือผู้จัดการโรงงานขึ้นไป (นิยามเดียว rules.canReleaseMaterial · ฐานข้อมูล RF_MATERIAL_RELEASE_HEAD_ONLY)
    fillNcr: (user) => Boolean(user.planner || user.qa || user.rb), // กรอกการแก้ไข/ป้องกันของ NCR ที่เปิดอยู่: QA หรือ RB
    editMold: (user) => Boolean(user.planner || user.rb), // เพิ่ม/แก้แม่พิมพ์: แผนก RB
    purchase: (user) => Boolean(user.st || user.role === "admin"), // สั่งซื้อวัตถุดิบ (สร้างใบสั่งซื้อ): แผนก ST เท่านั้น (admin ไว้แก้ปัญหา)
    cancelPurchase: (user) => Boolean(user.st || user.role === "admin"), // ยกเลิกใบสั่งซื้อ: แผนก ST
    skipRest: (user) => Boolean(user.rbHead || user.qa), // ข้ามเวลาตาก: หัวหน้า RB (รวมผู้ช่วยผู้จัดการโรงงานขึ้นไปและ admin) หรือแผนก QA พร้อมเหตุผล (20261128010000)
    returnRequisition: (user) => Boolean(user.st || user.role === "admin"), // รับเคมีที่เบิกไปแล้วคืนเข้าล็อตเดิม (WO ถูกยกเลิก): แผนก ST (admin ไว้แก้ปัญหา)
    // คลังเคมี ST / RB (20261220010000 · ตรงกับ private.rf_save_chem_docs)
    requestChem: (user) => Boolean(isChemPlanner(user) || user.rb), // ขอเบิกเคมีจาก ST / ยกเลิกใบที่ยังไม่จ่าย / คืนเคมีให้ ST / คืนใบเบิกคลัง RB ของ WO ที่ยกเลิกหรือปิดแล้ว: แผนก RB หรือฝ่ายวางแผนคลังเคมี
    issueChem: (user) => Boolean(user.st || user.role === "admin"), // จ่ายเคมีตามใบขอเบิก / ปิดยอดที่เหลือ / รับคืน / ปฏิเสธใบคืน
    countRb: (user) => Boolean(isChemPlanner(user) || isRbCountHead(user)), // นับ / ปรับยอดคลัง RB: ผู้จัดการแผนก RB หรือฝ่ายวางแผนคลังเคมี
  });
  const MAY_TEXT = Object.freeze({
    master: "แก้ข้อมูลหลักของ RubberFlow ได้โดยฝ่ายวางแผน ผู้จัดการ ผู้ดูแลระบบ หรือพนักงานแผนก RB",
    approve: "อนุมัติสูตรได้โดยผู้จัดการแผนก RB หรือผู้ช่วยผู้จัดการแผนก RB ผู้จัดการโรงงานขึ้นไป หรือผู้ดูแลระบบ",
    openOrder: "เปิดใบสั่งผลิตได้โดยฝ่ายวางแผนหรือผู้จัดการ (ที่โมดูล BOM)",
    release: "ปล่อยผลิตได้โดยฝ่ายวางแผนหรือผู้จัดการ (ที่โมดูล BOM)",
    work: "เปลี่ยนสถานะใบสั่งผลิตได้โดยฝ่ายวางแผน ผู้จัดการ หรือพนักงานแผนก RB",
    receiveMaterial: "รับวัตถุดิบเข้าคลังได้โดยแผนกคลังวัตถุดิบ (ST) เท่านั้น",
    closePurchaseLine: "ปิดยอดที่เหลือของใบสั่งซื้อได้โดยแผนกคลังวัตถุดิบ (ST) เท่านั้น",
    holdMaterial: "กักกันล็อตวัตถุดิบได้โดยแผนกคลังวัตถุดิบ (ST) หรือ QA",
    requisition: "เบิกเคมีได้โดยพนักงานแผนก RB หรือฝ่ายวางแผน",
    extraRequisition: "เบิกเกินใบสั่งผลิตได้เฉพาะผู้จัดการแผนก RB ผู้ช่วยผู้จัดการแผนก RB ผู้บริหารโรงงาน หรือผู้ดูแลระบบ",
    draftStandard: "แก้ค่าในใบมาตรฐานได้โดยพนักงานแผนก RB หรือฝ่ายวางแผน",
    setTolerance: "กำหนดค่าเผื่อได้เฉพาะผู้จัดการแผนกหรือผู้ช่วยผู้จัดการแผนกของ RB และ QA ผู้บริหารโรงงาน หรือผู้ดูแลระบบ",
    saveStandard: "แก้ใบมาตรฐานได้โดยพนักงานแผนก RB ฝ่ายวางแผน หรือหัวหน้า QA",
    approveStandard: "อนุมัติใบมาตรฐานได้เฉพาะผู้จัดการแผนกหรือผู้ช่วยผู้จัดการแผนกของ RB ผู้บริหารโรงงาน หรือผู้ดูแลระบบ",
    station: "บันทึกการผลิตของสถานีได้โดยพนักงานแผนก RB หรือฝ่ายวางแผน",
    sendTransfer: "สร้างใบส่งมอบ WIP ได้โดยพนักงานแผนก RB หรือฝ่ายวางแผน",
    receiveTransfer: "รับมอบ WIP ได้โดยพนักงานแผนก RB หรือฝ่ายวางแผน",
    receiveBoxes: "รับกล่องเข้าคลังได้โดยแผนกคลังสินค้าสำเร็จรูป (WH) หรือผู้ดูแลระบบเท่านั้น",
    shipBoxes: "ส่งมอบกล่องสินค้าได้โดยแผนกคลังสินค้าสำเร็จรูป (WH) หรือผู้ดูแลระบบเท่านั้น",
    reverseBoxes: "ย้อนการรับเข้าหรือการส่งมอบกล่องได้โดยผู้จัดการแผนกคลังสินค้าสำเร็จรูป (WH) หรือผู้ดูแลระบบเท่านั้น",
    qc: "บันทึกผลตรวจและเปิด/ปิด NCR ได้โดยแผนก QA หรือฝ่ายวางแผน",
    qaRelease: "ปล่อยล็อตที่กักหรือตัดสินผ่าน/ไม่ผ่านได้เฉพาะหัวหน้า QA หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ · พนักงาน QA บันทึกกักต่อ/ตรวจซ้ำได้",
    releaseMaterial: "ปลดกักกันวัตถุดิบได้เฉพาะหัวหน้า QA หัวหน้า ST หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ",
    fillNcr: "กรอกการแก้ไขและป้องกันของ NCR ได้โดยแผนก QA พนักงานแผนก RB หรือฝ่ายวางแผน",
    editMold: "เพิ่ม/แก้แม่พิมพ์ได้โดยพนักงานแผนก RB หรือฝ่ายวางแผน",
    purchase: "สั่งซื้อวัตถุดิบได้โดยแผนกคลังวัตถุดิบ (ST) เท่านั้น",
    cancelPurchase: "ยกเลิกใบสั่งซื้อได้โดยแผนกคลังวัตถุดิบ (ST) เท่านั้น",
    skipRest: "ข้ามเวลาตากได้โดยผู้จัดการแผนก RB หรือผู้ช่วยผู้จัดการแผนก RB ผู้ช่วยผู้จัดการโรงงานขึ้นไป หรือแผนก QA เท่านั้น",
    returnRequisition: "รับเคมีคืนเข้าคลังได้โดยแผนกคลังวัตถุดิบ (ST) เท่านั้น",
    requestChem: "ขอเบิกเคมีจากคลัง ST และคืนเคมีให้ ST ได้โดยพนักงานแผนก RB ฝ่ายวางแผน (PP) หรือผู้ช่วยผู้จัดการโรงงานขึ้นไป",
    issueChem: "จ่ายเคมี ปิดยอดใบขอเบิก และรับเคมีคืนได้โดยแผนกคลังวัตถุดิบ (ST) เท่านั้น",
    countRb: "นับและปรับยอดคลังเคมี RB ได้โดยผู้จัดการแผนก RB ฝ่ายวางแผน (PP) หรือผู้ช่วยผู้จัดการโรงงานขึ้นไปเท่านั้น",
  });
  function needRight(ctx, right) {
    if (!ctx.remote) return;
    if (!ctx.user) fail("ไม่พบบัญชีผู้ใช้ทดสอบ");
    if (!MAY[right](ctx.user)) fail(`บัญชีนี้ไม่มีสิทธิ์: ${MAY_TEXT[right]}`);
  }

  // เลขใบสั่งผลิต: โหมดฐานข้อมูลออกจากเลขสูงสุดของวันนั้นในข้อมูลที่มี + 1 (เครื่องอื่นออกซ้ำ = ฐานข้อมูลตอบ RF_STALE แล้วบันทึกอีกครั้งได้) · โหมดสาธิตใช้ตัวนับในเครื่อง
  function nextOrderId(d, ctx) {
    if (!ctx.remote) return nextId(d, "WO", ctx.now);
    const key = `WO-${rules().ymd(ctx.now)}`;
    const top = d.orders.reduce((max, order) => {
      const match = /^WO-(\d{8})-(\d+)$/.exec(String(order.id));
      return match && `WO-${match[1]}` === key ? Math.max(max, Number(match[2])) : max;
    }, 0);
    return `${key}-${String(top + 1).padStart(2, "0")}`;
  }

  // ---------- ใบสั่งผลิต ----------

  function createOrder(d, p, ctx) {
    needRight(ctx, "openOrder");
    const { currentRecipe, approvedRecipes } = rules();
    if (!String(p.recipeId ?? "").trim()) fail(approvedRecipes(d.recipes).length ? "กรุณาเลือกสินค้า / สูตร" : "ยังไม่มีสูตรที่อนุมัติ ต้องอนุมัติสูตรก่อนจึงเปิดใบสั่งผลิตได้");
    const recipe = currentRecipe(d.recipes, p.recipeId) || fail(`ไม่พบสูตร${ref(p.recipeId)}`);
    // สูตรที่ใช้เปิดใบ = revision ที่อนุมัติแล้วของรหัสนั้น (ใบผูก revision ที่เปิดไว้)
    if (recipe.status !== "approved") fail("สูตรนี้ยังไม่ได้รับอนุมัติ ใช้เปิดใบสั่งผลิตไม่ได้");
    if (!p.customer?.trim()) fail("กรุณาระบุชื่อลูกค้า");
    const targetQty = num(p.targetQty, "จำนวนเป้าหมาย");
    if (targetQty <= 0) fail("จำนวนเป้าหมายต้องมากกว่า 0");
    if (!Number.isFinite(p.startDate) || !Number.isFinite(p.dueDate)) fail("กรุณาระบุวันเริ่มผลิตและวันกำหนดส่ง");
    if (p.dueDate < p.startDate) fail("วันส่งมอบต้องไม่ก่อนวันเริ่มผลิต");
    const id = nextOrderId(d, ctx);
    const order = {
      id,
      customer: p.customer.trim(),
      customerPo: p.customerPo?.trim() || "",
      recipeId: recipe.id,
      recipeRevision: recipe.revision,
      productCode: recipe.productCode || "",
      uom: recipe.uom,
      color: p.color || "ดำ",
      targetQty,
      producedQty: 0,
      startDate: p.startDate,
      dueDate: p.dueDate,
      priority: p.priority || "normal",
      note: p.note || "",
      status: "planned",
      createdAt: ctx.now,
      createdBy: ctx.user?.name,
    };
    // ใบที่สร้างจากงาน RB ของ BOM: หน่วยของงาน (เส้น/ชิ้น) พร้อมกิโลกรัมคอมปาวด์ · ฐานข้อมูลตรวจงานและผูกงานให้ในคำสั่งเดียวกัน
    if (p.sourceJobId) {
      const kg = Number(p.targetKg);
      order.sourceJobId = String(p.sourceJobId).trim();
      order.uom = String(p.uom || recipe.uom);
      if (Number.isFinite(kg) && kg > 0) {
        order.targetKg = kg;
        order.kgPerUnit = Number(p.kgPerUnit) > 0 ? Number(p.kgPerUnit) : kg / targetQty;
      }
    }
    d.orders.unshift(order);
    audit(d, ctx, "เปิดใบสั่งผลิต", `${id} ${rules().recipeLabel(recipe)} ${targetQty} ${order.uom}`);
    return id;
  }

  const ORDER_FLOW = Object.freeze({
    planned: ["released", "cancelled"],
    released: ["in_progress", "on_hold", "cancelled"],
    in_progress: ["on_hold", "completed"],
    on_hold: ["in_progress"],
  });

  // producedQty: ปริมาณผลิตจริงตอนปิดใบ (หน่วยของใบ) ใช้เฉพาะโหมดสาธิต · โหมดฐานข้อมูลยอดผลิตมาจากล็อตตกแต่งที่นับแล้ว ฐานข้อมูลคำนวณเองและไม่รับค่าจากหน้าจอ
  // (ยอดดีของล็อตตกแต่งที่ผ่าน QC ส่งกลับงาน BOM ทีละล็อตตอนที่ล็อตผ่าน ไม่ใช่ตอนปิดใบ จึงปิดใบที่ผูกงาน BOM ได้โดยไม่ต้องมียอดผลิต)
  function setOrderStatus(d, { id, status, producedQty }, ctx) {
    const order = find(d.orders, id, "ใบสั่งผลิต");
    if (!(ORDER_FLOW[order.status] || []).includes(status)) fail(`เปลี่ยนสถานะจาก ${order.status} เป็น ${status} ไม่ได้`);
    needRight(ctx, status === "released" ? "release" : "work");
    if (status === "completed") {
      if (!ctx.remote) {
        if (producedQty !== undefined && producedQty !== null && producedQty !== "") {
          const produced = Number(producedQty);
          if (!Number.isFinite(produced) || produced < 0) fail("ปริมาณผลิตจริงต้องเป็นตัวเลขไม่ติดลบ");
          order.producedQty = produced;
        }
        if (order.sourceJobId && !(Number(order.producedQty) > 0)) fail("ใบสั่งผลิตนี้มาจากงาน BOM กรุณาระบุปริมาณผลิตจริง (มากกว่า 0) ก่อนปิดใบ");
      }
      order.completedAt = ctx.now;
    } else if (status === "released") {
      order.releasedAt = ctx.now;
      order.releasedBy = ctx.user?.name;
    } else if (status === "cancelled") order.cancelledAt = ctx.now;
    order.status = status;
    audit(d, ctx, "เปลี่ยนสถานะใบสั่งผลิต", `${id} → ${status}`);
  }

  // ---------- วัตถุดิบ (ข้อมูลหลัก) ----------

  // เพิ่มหรือแก้วัตถุดิบ (รหัสแก้ไม่ได้) · ลบไม่ได้ ใช้ active=false แทน · ระเบียนที่ไม่มี active (ชุดสาธิต) ถือว่าใช้งานอยู่
  function saveMaterial(d, p, ctx) {
    needRight(ctx, "master");
    const code = String(p.code ?? "").trim();
    if (!code) fail("กรุณาระบุรหัสวัตถุดิบ");
    if (!MATERIAL_CODE.test(code)) fail("รหัสวัตถุดิบใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง และขีดล่าง (ไม่มีช่องว่าง) ขึ้นต้นด้วยตัวอักษรหรือตัวเลข ยาวไม่เกิน 40 ตัวอักษร");
    const name = String(p.name ?? "").trim();
    if (!name) fail("กรุณาระบุชื่อวัตถุดิบ");
    const existing = d.materials.find((row) => row.code === code);
    // สต็อกขั้นต่ำ (kg, 0–1e9) และอายุการเก็บ (วัน, จำนวนเต็ม 1–3650) · ไม่ส่ง/เว้นว่าง = คงค่าเดิม (วัตถุดิบใหม่ 0 และ 180)
    const blank = (value) => value === undefined || value === null || String(value).trim() === "";
    const safetyKg = blank(p.safetyKg) ? existing?.safetyKg ?? 0 : Number(p.safetyKg);
    if (!Number.isFinite(safetyKg) || safetyKg < 0 || safetyKg > 1e9) fail("สต็อกขั้นต่ำต้องเป็นตัวเลข 0 ขึ้นไป");
    const shelfLifeDays = blank(p.shelfLifeDays) ? existing?.shelfLifeDays ?? 180 : Number(p.shelfLifeDays);
    if (!Number.isInteger(shelfLifeDays) || shelfLifeDays < 1 || shelfLifeDays > 3650) fail("อายุการเก็บ (วัน) ต้องเป็นจำนวนเต็ม 1–3650");
    const fields = {
      name: name.slice(0, 120),
      category: String(p.category ?? "").trim().slice(0, 60),
      storage: String(p.storage ?? "").trim().slice(0, 120),
      uom: String(p.uom ?? "").trim().slice(0, 12) || "kg",
      active: p.active === undefined ? true : !(p.active === false || p.active === "0" || p.active === "false"),
      safetyKg,
      shelfLifeDays,
    };
    if (existing) {
      Object.assign(existing, fields);
      audit(d, ctx, "แก้ข้อมูลวัตถุดิบ", `${code}${fields.active ? "" : " (เลิกใช้)"}`);
    } else {
      d.materials.push({ code, ...fields, createdAt: ctx.now, createdBy: ctx.user?.name });
      audit(d, ctx, "เพิ่มวัตถุดิบ", code);
    }
    return code;
  }

  // ---------- สูตรยาง ----------

  // ค่าที่ฟอร์มสูตรกรอก (ใช้ทั้งสร้างและออก revision ใหม่) · รหัสสูตรไม่อยู่ในนี้
  // อุณหภูมิ 0–1000 °C เวลา (นาที) มากกว่า 0 ถึง 1440 · ใช้ทั้งค่าตามสูตรและค่าที่บันทึกที่สถานีผสม · ขั้นเตรียมวัตถุดิบ (0) มีแค่เวลา
  // keys = ค่าที่ต้องกรอกของขั้นนั้น (ชุดผสมที่ใช้ใบมาตรฐานอาจไม่มีอุณหภูมิปล่อยยาง)
  function stageValues(row, stage, keys) {
    const part = rules().partLabel(stage);
    const temp = (value, label) => {
      const n = num(value, `${label} ${part}`);
      if (n < 0 || n > 1000) fail(`${label} ${part} ต้องอยู่ระหว่าง 0–1000 °C`);
      return n;
    };
    const minutes = (value) => {
      const n = num(value, `เวลาผสม ${part}`);
      if (n <= 0 || n > 1440) fail(`เวลาผสม ${part} ต้องมากกว่า 0 และไม่เกิน 1,440 นาที`);
      return n;
    };
    const read = { mixerTemp: (value) => temp(value, "อุณหภูมิเครื่องผสม"), dumpTemp: (value) => temp(value, "อุณหภูมิปล่อยยาง"), mixMin: minutes };
    return { stage, ...Object.fromEntries(keys.map((key) => [key, read[key](row?.[key])])) };
  }

  // แถวค่าการผสมที่กรอก → แถวที่เก็บ เรียงตามส่วน · required(stage) = ส่วนที่ต้องมี · ส่วนไม่บังคับที่เว้นว่างทั้งชุด = ไม่เก็บ · กรอกบางช่อง = ต้องกรอกให้ครบ
  // fieldMessages(stage) = ส่วนที่แจ้งช่องที่ขาดทีละช่อง (ฟอร์มสูตร ขั้น 1 และ 2) แทนข้อความของทั้งส่วน
  function mixRows(given, required, fieldMessages = () => false, keysOf = rules().mixKeys) {
    const R = rules();
    const rows = Array.isArray(given) ? given : [];
    const stages = rows.map((row) => Number(row?.stage));
    if (stages.some((stage, index) => !R.MIX_PARTS.includes(stage) || stages.indexOf(stage) !== index)) fail("ขั้นผสมไม่ถูกต้อง");
    return R.MIX_PARTS.flatMap((stage) => {
      const row = rows.find((item) => Number(item.stage) === stage);
      const keys = keysOf(stage);
      if (!required(stage) && keys.every((key) => blankInput(row?.[key]))) return [];
      if (!fieldMessages(stage) && keys.some((key) => blankInput(row?.[key]))) fail(R.partIncompleteText(stage));
      return [stageValues(row, stage, keys)];
    });
  }

  // สเปกมิติการฉีดของสูตร (20261129010000 · ตรงกับ private.rf_parse_extrusion_spec): ต่อค่า (ความหนา ความกว้าง น้ำหนักต่อเมตร) ไม่กรอกทั้งคู่ = ไม่มีสเปกของค่านั้น
  // กรอกต้องครบทั้งค่ามาตรฐาน (> 0) และค่าเผื่อ (>= 0) ไม่เกิน 1,000,000 · ไม่มีค่าใดเลย = undefined (สูตรไม่มีสเปก ล็อตฉีดไม่ถูกกักตามมิติ)
  const SPEC_MAX = 1000000;
  function extrusionSpecField(raw) {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== "object" || Array.isArray(raw)) fail("สเปกการฉีดไม่ถูกต้อง");
    const { EXTRUSION_KEYS, SPECS } = rules();
    const blank = (value) => value === undefined || value === null || String(value).trim() === "";
    const out = {};
    for (const key of EXTRUSION_KEYS) {
      const row = raw[key] ?? {};
      if (blank(row.target) && blank(row.tol)) continue;
      const label = SPECS.extrusion[key].label;
      if (blank(row.target) || blank(row.tol)) fail(`สเปกการฉีด: กรอก${label}ทั้งค่ามาตรฐานและค่าเผื่อ หรือเว้นว่างทั้งคู่`);
      const target = Number(row.target);
      const tol = Number(row.tol);
      if (!Number.isFinite(target) || target <= 0 || target > SPEC_MAX) fail(`สเปกการฉีด: ค่ามาตรฐานของ${label}ต้องมากกว่า 0 และไม่เกิน 1,000,000`);
      if (!Number.isFinite(tol) || tol < 0 || tol > SPEC_MAX) fail(`สเปกการฉีด: ค่าเผื่อของ${label}ต้องไม่ติดลบและไม่เกิน 1,000,000`);
      out[key] = { target, tol };
    }
    return Object.keys(out).length ? out : undefined;
  }

  // รายการวัตถุดิบของสูตร (ตรงกับ private.rf_parse_items): สูตรแบบน้ำหนัก (ทุกบรรทัดใส่ kg) หรือสูตรเดิมแบบ PHR · ปนกันไม่ได้ · รหัสวัตถุดิบซ้ำไม่ได้ · ไม่เกิน 100 รายการ
  // แบบน้ำหนัก: บรรทัดคือ { materialCode, stage 0..3, kg (กิโลกรัม: 0 หรือ 0.001–10000 ไม่เกิน 4 ตำแหน่ง), unit kg|g (หน่วยที่กรอก), phr = kg } · kg = 0 เก็บไว้เป็นบรรทัด "ไม่ใส่" (ไม่เบิก ไม่ชั่ง) · ต้องมีอย่างน้อยหนึ่งบรรทัดที่ kg > 0
  const blankValue = (value) => value === undefined || value === null || String(value).trim() === "";
  const MAX_RECIPE_ITEMS = 100;
  function recipeItems(p) {
    const { PARTS, weightBatchKg } = rules();
    const raw = (Array.isArray(p.items) ? p.items : []).filter((item) => item && typeof item === "object");
    const weight = raw.some((item) => item.kg !== undefined);
    const items = [];
    for (const item of raw) {
      const code = String(item.materialCode ?? "").trim();
      if (!weight) {
        if (code && Number(item.phr) > 0) items.push({ materialCode: code, phr: Number(item.phr), stage: Number(item.stage) === 2 ? 2 : 1 });
        continue;
      }
      if (!code && blankValue(item.kg)) continue;
      if (!code) fail("มีปริมาณที่ยังไม่ได้เลือกวัตถุดิบ");
      if (item.kg === undefined) fail("สูตรต้องใส่เป็นน้ำหนักทุกรายการ ผสมกับ PHR ไม่ได้");
      if (blankValue(item.kg)) fail(`กรุณาระบุปริมาณของ ${code} (ไม่ใส่ให้กรอก 0)`);
      const kg = Number(item.kg);
      if (!Number.isFinite(kg) || kg < 0 || kg > 10000) fail(`ปริมาณของ ${code} ต้องเป็นตัวเลข 0 ขึ้นไปและไม่เกิน 10,000 kg`);
      if (Math.abs(kg * 1e4 - Math.round(kg * 1e4)) > 1e-6) fail(`ปริมาณของ ${code} ใส่ได้ไม่เกิน 4 ตำแหน่งทศนิยมของกิโลกรัม`);
      if (kg > 0 && kg < 0.001) fail(`ปริมาณของ ${code} ถ้าใส่ต้องไม่น้อยกว่า 0.001 kg (1 g) ไม่ใส่ให้กรอก 0`);
      const unit = blankValue(item.unit) ? "kg" : String(item.unit);
      if (unit !== "kg" && unit !== "g") fail(`หน่วยของ ${code} ต้องเป็น kg หรือ g`);
      const stage = blankValue(item.stage) ? 1 : Number(item.stage);
      if (!PARTS.includes(stage)) fail(`ขั้นของ ${code} ต้องเป็นขั้นเตรียมวัตถุดิบ หรือขั้น 1–3`);
      const rounded = Math.round(kg * 1e4) / 1e4;
      items.push({ materialCode: code, stage, kg: rounded, unit, phr: rounded });
    }
    if (!items.length) fail("สูตรต้องมีวัตถุดิบอย่างน้อย 1 รายการ");
    if (items.length > MAX_RECIPE_ITEMS) fail(`สูตรมีวัตถุดิบได้ไม่เกิน ${MAX_RECIPE_ITEMS} รายการ`);
    const seen = new Set();
    for (const item of items) {
      if (seen.has(item.materialCode)) fail(`วัตถุดิบ ${item.materialCode} ซ้ำในสูตร`);
      seen.add(item.materialCode);
    }
    if (weight && !items.some((item) => item.kg > 0)) fail("สูตรต้องมีวัตถุดิบที่ใส่ปริมาณมากกว่า 0 อย่างน้อย 1 รายการ");
    return { items, batchKg: weight ? weightBatchKg(items) : null };
  }

  // ค่าที่เป็น 0 ได้ (ค่าเผื่ออุณหภูมิปล่อยยาง · เวลาตากขั้นต่ำ): ว่าง / ไม่ส่ง = ค่าเริ่มต้น · 0 = 0 จริง (เดิม 0 ถูกแทนด้วยค่าเริ่มต้น) · ช่วงเดียวกับฐานข้อมูล (private.rf_save_recipes)
  function zeroOk(value, fallback, max, label) {
    if (value === undefined || value === null || String(value).trim() === "") return fallback;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0 || number > max) fail(`${label}ต้องเป็นตัวเลข 0 ถึง ${max}`);
    return number;
  }

  // เวลาตากหลังแต่ละขั้น (20270309010000): กรอกแล้วต้องครบทุกขั้นที่สูตรมี (0 = ทำขั้นถัดไปได้ทันที) · ไม่กรอกเลย = ค่าเดียวแบบเดิม
  function stageRests(stages, given) {
    const raw = (stage) => (Array.isArray(given) ? given : []).find((row) => Number(row?.stage) === stage)?.restHours;
    if (!stages.some((row) => !blankInput(raw(row.stage)))) return stages;
    return stages.map((row) => {
      const label = `เวลาตากหลัง${rules().partLabel(row.stage)}`;
      if (blankInput(raw(row.stage))) fail(`กรุณาระบุ${label} (0 = ทำขั้นถัดไปได้ทันที)`);
      return { ...row, restHours: zeroOk(raw(row.stage), 0, 1000, label) };
    });
  }

  function recipeFields(p) {
    const { items, batchKg } = recipeItems(p);
    const productCode = String(p.productCode ?? "").trim();
    if (productCode.length > 60) fail("รหัสสินค้ายาวเกิน 60 ตัวอักษร");
    const extrusionSpec = extrusionSpecField(p.extrusionSpec);
    const stages = stageRests(mixRows(p.stages, (stage) => rules().MIX_STAGES.includes(stage), (stage) => rules().MIX_STAGES.includes(stage)), p.stages);
    return {
      ...(extrusionSpec ? { extrusionSpec } : {}),
      productCode,
      uom: p.uom || "m",
      batchKg: batchKg ?? num(p.batchKg, "น้ำหนักต่อชุดผสม"),
      // ขั้น 1 และ 2 บังคับ · ขั้น 3 และขั้นเตรียมวัตถุดิบไม่บังคับ (ไม่กรอก = ไม่มีค่ามาตรฐาน)
      stages,
      dumpTol: zeroOk(p.dumpTol, 5, 100, "ค่าเผื่ออุณหภูมิปล่อยยาง"),
      restHours: stages.at(-1).restHours ?? zeroOk(p.restHours, 4, 1000, "เวลาตากขั้นต่ำ"),
      yieldPerKg: num(p.yieldPerKg, "ผลผลิตต่อกิโลกรัม"),
      items,
    };
  }

  function createRecipe(d, p, ctx) {
    needRight(ctx, "master");
    if (!p.id?.trim()) fail("กรุณากรอกรหัสสูตร");
    if (!RECIPE_CODE.test(p.id.trim())) fail("รหัสสูตรใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง และขีดล่าง (ไม่มีช่องว่าง) ขึ้นต้นด้วยตัวอักษรหรือตัวเลข ยาวไม่เกิน 60 ตัวอักษร");
    if (d.recipes.some((recipe) => recipe.id === p.id.trim())) fail("รหัสสูตรนี้มีอยู่แล้ว");
    d.recipes.push({
      id: p.id.trim(),
      ...recipeFields(p),
      revision: 1,
      status: "draft",
      createdAt: ctx.now,
      createdBy: ctx.user?.name,
    });
    audit(d, ctx, "สร้างสูตรใหม่", p.id);
  }

  // แก้สูตร: revision ที่อนุมัติแล้วแก้ตรงๆ ไม่ได้ → ออก revision ใหม่ (revision + 1) เป็นร่างของรหัสเดิม · มีร่างค้างอยู่แล้ว = แก้ร่างนั้น
  // คืนเลข revision ที่ถูกแก้/ออกใหม่
  function saveRecipe(d, p, ctx) {
    needRight(ctx, "master");
    const { revisionsOf } = rules();
    const id = String(p.id ?? "").trim();
    const history = revisionsOf(d.recipes, id);
    if (!history.length) fail(`ไม่พบสูตร${ref(id)}`);
    const fields = recipeFields({ ...p, id });
    const draft = history.find((recipe) => recipe.status === "draft");
    if (draft) {
      Object.assign(draft, fields);
      if (!fields.extrusionSpec) delete draft.extrusionSpec; // ล้างสเปกในฟอร์ม = ร่างไม่มีสเปก
      audit(d, ctx, "แก้ร่างสูตร", `${id} Rev.${draft.revision}`);
      return draft.revision;
    }
    const revision = history[0].revision + 1;
    d.recipes.push({ id, ...fields, revision, status: "draft", createdAt: ctx.now, createdBy: ctx.user?.name });
    audit(d, ctx, "ออกสูตร revision ใหม่", `${id} Rev.${revision}`);
    return revision;
  }

  // อนุมัติร่าง (revision ที่ระบุ ไม่ระบุ = ร่างล่าสุด) · revision ที่อนุมัติอยู่เดิมของรหัสเดียวกันถูกแทนที่ (superseded) ในคำสั่งเดียวกัน
  function approveRecipe(d, { id, revision }, ctx) {
    needRight(ctx, "approve");
    const { revisionsOf } = rules();
    const history = revisionsOf(d.recipes, id);
    if (!history.length) fail(`ไม่พบสูตร${ref(id)}`);
    const recipe = revision === undefined || revision === null || revision === "" ? history.find((row) => row.status === "draft") : history.find((row) => Number(row.revision) === Number(revision));
    if (!recipe) fail(history.some((row) => row.status === "approved") ? "สูตรนี้อนุมัติแล้ว" : "ไม่มีร่างสูตรที่รออนุมัติ");
    if (recipe.status === "approved") fail("สูตรนี้อนุมัติแล้ว");
    if (recipe.status !== "draft") fail("สูตรฉบับแก้ไขนี้ถูกแทนที่แล้ว อนุมัติไม่ได้");
    for (const previous of history) {
      if (previous.status === "approved") {
        previous.status = "superseded";
        previous.supersededAt = ctx.now;
      }
    }
    recipe.status = "approved";
    recipe.approvedBy = ctx.user?.name;
    recipe.approvedAt = ctx.now;
    audit(d, ctx, "อนุมัติสูตร", `${id} Rev.${recipe.revision}`);
  }

  // ---------- เบิกเคมี ----------

  // ใบเบิกที่ยังค้างสถานะ weighing (ข้อมูลเก่าก่อนมีการจ่ายทันที) จองสต็อกของบรรทัดที่ยังไม่จ่าย · โหมดสาธิตหักสต็อกตอนจ่ายครบ จึงจองทุกบรรทัดของใบที่ยังไม่จ่ายครบ
  // store = คลังที่ถาม (20261220010000): ใบ weighing เดิมเป็นของคลัง ST จึงจองยอดคลัง ST เท่านั้น
  const reservedByOpenRequisitions = (d, ctx, store = "ST") => rules().weighingReservedKg(d.requisitions, store, { remote: Boolean(ctx.remote) });

  // ล็อตของบรรทัดต้องใช้ได้และมีพอในคลังของใบ แล้วหักสต็อกตามกิโลที่จ่าย (ฐานข้อมูลทำเองเช่นกัน) · store "ST" = qtyKg · "RB" = rbKg
  function takeFromLot(d, line, kg, ctx, store = "ST") {
    const { lotState, lotKg } = rules();
    const lot = d.materialLots.find((row) => row.lotNo === line.lotNo);
    if (!lot || lotState(lot, ctx.now, store) !== "available") fail(`ล็อต ${line.lotNo} ใช้ไม่ได้แล้ว (หมดอายุ/กักกัน/หมด)`);
    if (lotKg(lot, store) < kg) fail(`ล็อต ${line.lotNo} คงเหลือไม่พอ`);
    return lot;
  }
  // หักแล้วติดลบ = หยุด ไม่ปัดเป็น 0 เงียบ ๆ (|| 0 กัน -0)
  const STORE_FIELD = Object.freeze({ ST: "qtyKg", RB: "rbKg" });
  const deduct = (lot, kg, store = "ST") => {
    const field = STORE_FIELD[store];
    const have = Number(lot[field]) || 0;
    if (kg > have + 1e-9) fail(`ล็อต ${lot.lotNo} คงเหลือไม่พอ`);
    lot[field] = +(have - kg).toFixed(6) || 0;
  };
  const addKg = (lot, kg, store) => {
    const field = STORE_FIELD[store];
    lot[field] = +((Number(lot[field]) || 0) + kg).toFixed(6) || 0;
  };

  // เบิก = สร้างใบเบิกและจ่ายทันที: ระเบิดสูตร จัดสรร FEFO หักสต็อกล็อตตามบรรทัด จ่ายตามสูตร (actualKg = targetKg) สถานะ issued พร้อมผสม · ไม่มีขั้นตอนชั่งรายบรรทัด
  // คลังเคมีของ RB (20261220010000): ใบใหม่จัดสรร FEFO และตัดยอดคลัง RB (rbKg) ของล็อต store "RB" · คลัง RB ไม่พอ = ขอเบิกจาก ST ก่อน (requestChemicals)
  // จำนวน batch ไม่ได้กรอก: คำนวณจาก WO (ที่ WO ต้องใช้ − ที่ใบเบิกก่อนหน้าเบิกไปแล้ว ปัดขึ้นเป็น batch · ใบละไม่เกิน 10) ค่า batches ที่ส่งมาเมิน · WO ที่เบิกครบแล้วเบิกอีกไม่ได้
  // ctx.history (เฉพาะตัวสร้างข้อมูลสาธิต modules/rubberflow-seed.js ที่จำลองประวัติเบิกทีละ batch) ใช้ batches ที่ส่งมาโดยไม่ตรวจยอดที่เบิกแล้ว
  function createRequisition(d, { orderId, batches, note, extra }, ctx) {
    needRight(ctx, "requisition");
    const R = rules();
    const { recipeLines, allocateFefo } = R;
    // เบิกเกินใบสั่งผลิต = มีช่อง extra: หัวหน้า RB พร้อมเหตุผล จำนวนชุดตามที่กรอก (ไม่เทียบยอดที่ WO ยังต้องใช้)
    const over = extra !== undefined;
    let reason = "";
    if (over) {
      needRight(ctx, "extraRequisition");
      reason = typeof extra?.reason === "string" ? extra.reason.trim() : "";
      if (reason.length < R.FIX_REASON_MIN || reason.length > R.FIX_REASON_MAX) fail(R.EXTRA_REASON_TEXT);
    }
    const order = find(d.orders, orderId, "ใบสั่งผลิต");
    if (!["released", "in_progress"].includes(order.status)) fail('ใบสั่งผลิตต้องอยู่ในสถานะ "ปล่อยผลิต" หรือ "กำลังผลิต"');
    const recipe = rules().recipeOf(d.recipes, order.recipeId, order.recipeRevision) || fail(`ไม่พบสูตร${ref(order.recipeId)}`);
    const asEntered = over || ctx.history;
    const n = asEntered ? num(batches, "จำนวนชุดผสม") : rules().nextRequisitionBatches(order, recipe, d.requisitions);
    if (asEntered && (!Number.isInteger(n) || n < 1 || n > 10)) fail("จำนวนชุดผสมต้องเป็นจำนวนเต็ม 1–10");
    if (n < 1) fail(`${order.id} เบิกเคมีครบตามที่ใบสั่งผลิตต้องใช้แล้ว`);
    // จองสต็อกที่ใบเบิกเก่าที่ค้างอยู่สัญญาไว้แล้ว ใบเบิกสองใบจึงไม่หยิบกิโลเดียวกัน
    const reserved = reservedByOpenRequisitions(d, ctx, "RB");
    const lines = [];
    const shortages = [];
    for (const item of recipeLines(recipe)) {
      if (!(item.kgPerBatch > 0)) continue; // บรรทัด "ไม่ใส่" (kg = 0) ไม่เบิกและไม่ชั่ง
      const need = item.kgPerBatch * n;
      const { picks, shortage } = allocateFefo(d.materialLots, item.materialCode, need, ctx.now, reserved, "RB");
      if (shortage > 0.0001) shortages.push(`${item.materialCode} ขาด ${shortage.toFixed(2)} kg`);
      picks.forEach((pick) => {
        reserved[pick.lotNo] = (reserved[pick.lotNo] || 0) + pick.kg;
        lines.push({ materialCode: item.materialCode, stage: item.stage, lotNo: pick.lotNo, targetKg: pick.kg, actualKg: pick.kg, weighedAt: ctx.now, weighedBy: ctx.user?.name });
      });
    }
    if (shortages.length) fail(`สต็อกไม่พอตามหลัก FEFO: ${shortages.join(", ")} (คลังเคมี RB · ขอเบิกจาก ST ก่อน)`);
    for (const line of lines) deduct(d.materialLots.find((row) => row.lotNo === line.lotNo), line.targetKg, "RB");
    const id = nextId(d, "REQ", ctx.now, ctx, d.requisitions, rowId);
    d.requisitions.unshift({
      id, orderId, recipeId: recipe.id, recipeRevision: recipe.revision, batches: n, totalKg: recipe.batchKg * n, lines,
      status: "issued", note: note || "", requestedBy: ctx.user?.name, createdAt: ctx.now, issuedAt: ctx.now, issuedBy: ctx.user?.name, store: "RB",
      ...(over ? { extra: { reason } } : {}),
    });
    audit(d, ctx, over ? R.EXTRA_ACTION_TEXT : "เบิกเคมีและจ่ายวัตถุดิบ", `${id} (${order.id}, ${n} batch)${over ? ` — ${reason}` : ""}`.slice(0, 300));
    return id;
  }

  // ใบเก่าที่ค้างชั่ง (ข้อมูลก่อนมีการจ่ายทันที) จ่ายทั้งใบด้วยปุ่ม "เบิกทั้งใบ" เท่านั้น: การชั่งทีละบรรทัด (weighLine) ไม่มีปุ่มเรียกแล้วจึงถูกเอาออกจากหน้าจอ
  // (ฐานข้อมูลยังรับคำสั่ง weighLine และบันทึกการใช้งานเก่ายังแสดงชื่อคำสั่งนี้)

  // จ่ายทั้งใบที่ค้างสถานะ weighing: ทุกบรรทัดที่ยังไม่ชั่งจ่ายตามสูตร (actualKg = targetKg) หักสต็อกเท่ากัน แล้วใบเป็น issued ในคราวเดียว
  function issueRequisition(d, { id }, ctx) {
    needRight(ctx, "requisition");
    const requisition = find(d.requisitions, id, "ใบเบิก");
    if (requisition.status !== "weighing") fail("ใบเบิกนี้จ่ายวัตถุดิบครบแล้ว");
    const store = rules().requisitionStore(requisition);
    const open = requisition.lines.filter((line) => line.actualKg === null);
    // ตรวจทุกบรรทัดก่อนแก้อะไร (ล็อตเดียวกันอาจอยู่หลายบรรทัด จึงรวมกิโลต่อล็อต)
    const need = {};
    for (const line of open) takeFromLot(d, line, 0, ctx, store);
    for (const line of ctx.remote ? open : requisition.lines) need[line.lotNo] = (need[line.lotNo] || 0) + line.targetKg;
    for (const [lotNo, kg] of Object.entries(need)) {
      if (rules().lotKg(d.materialLots.find((row) => row.lotNo === lotNo), store) < kg - 1e-9) fail(`ล็อต ${lotNo} คงเหลือไม่พอ`);
    }
    for (const line of open) {
      line.actualKg = line.targetKg;
      line.weighedAt = ctx.now;
      line.weighedBy = ctx.user?.name;
      if (ctx.remote) deduct(d.materialLots.find((row) => row.lotNo === line.lotNo), line.targetKg, store);
    }
    finishWeighing(d, requisition, ctx);
  }

  // ทุกบรรทัดจ่ายแล้ว: โหมดสาธิตหักสต็อกทั้งใบตอนนี้ (โหมดฐานข้อมูลหักไปแล้วรายบรรทัด) แล้วใบเป็น issued
  function finishWeighing(d, requisition, ctx) {
    if (!ctx.remote) {
      const store = rules().requisitionStore(requisition);
      requisition.lines.forEach((row) => deduct(d.materialLots.find((item) => item.lotNo === row.lotNo), row.actualKg, store));
    }
    requisition.status = "issued";
    requisition.issuedAt = ctx.now;
    requisition.issuedBy = ctx.user?.name;
    audit(d, ctx, "จ่ายวัตถุดิบครบ", requisition.id);
  }

  function receiveMaterial(d, p, ctx) {
    needRight(ctx, "receiveMaterial");
    const material = d.materials.find((row) => row.code === p.materialCode) || fail("กรุณาเลือกวัตถุดิบ");
    if (material.active === false) fail("วัตถุดิบนี้เลิกใช้แล้ว รับเข้าคลังไม่ได้");
    const qty = num(p.qtyKg, "ปริมาณรับเข้า");
    if (qty <= 0) fail("ปริมาณต้องมากกว่า 0");
    if (!p.expiry || p.expiry <= ctx.now) fail("วันหมดอายุต้องเป็นวันในอนาคต");
    const lotNo = nextId(d, `RM-${material.code}`, ctx.now, ctx, d.materialLots, (row) => row.lotNo);
    d.materialLots.push({
      lotNo, materialCode: material.code, qtyKg: qty, rbKg: 0, initialKg: qty, expiry: p.expiry, receivedAt: ctx.now,
      supplier: p.supplier || "-", location: p.location || material.storage, status: "available", coa: Boolean(p.coa),
    });
    audit(d, ctx, "รับวัตถุดิบเข้าคลัง", `${lotNo} ${qty} kg`);
    return lotNo;
  }

  // ---------- ใบสั่งซื้อวัตถุดิบ ----------
  // ใบสั่งซื้อ { id: PO-yyyymmdd-nn, status: ordered|received|cancelled, sourcePi, sourceRequisition, note, lines, createdAt, createdBy, cancelledAt }
  // บรรทัด { materialCode, source: rf|bom, uom: null|หน่วยของชิ้น, needKg, availableKg, shortageKg, safetyKg, qtyKg, receivedKg|null, lotNo|null, expiry|null, receivedAt|null, receivedBy|null, receipts?, closedRemainder? }
  // รับได้หลายครั้งต่อบรรทัด (20261128020000): receivedKg = ยอดรับสะสม · receipts = [{ kg, lotNo, expiry, at, by }] ทีละครั้ง · lotNo / expiry / receivedAt / receivedBy = ของครั้งล่าสุด
  // closedRemainder = { kg, reason, at, by } เมื่อ ST ปิดยอดที่เหลือ · ฐานข้อมูลคำนวณยอดครั้งนี้จากส่วนต่างของยอดสะสมเอง และสร้าง receipts / closedRemainder เอง (ค่าของ client เมิน)
  // กฎค้างรับ / ครบ อยู่ที่ modules/rubberflow-rules.js (poLineReceived / poLineOpen / poLineDone)
  // source "rf" = เคมี (kg สร้างล็อต + วันหมดอายุตอนรับ) · "bom" = ของซื้อจาก BOM (ชื่อช่อง ...Kg ใช้ต่อกันแต่หน่วยเป็น uom ของชิ้น รับเข้าเพิ่มยอดคงเหลือของ BOM ไม่มีล็อต ไม่มีวันหมดอายุ)
  // ฐานข้อมูลตรวจรหัสของซื้อกับ item master และตั้งหน่วยเอง · โหมดในเครื่อง RubberFlow และ BOM แยกที่เก็บ จึงรับของซื้อแล้วยอดคงเหลือของ BOM ไม่เปลี่ยน (เปลี่ยนเฉพาะโหมดฐานข้อมูล)
  // ฐานข้อมูลตรวจซ้ำทุกข้อและประทับเวลา/ผู้บันทึกเอง · สร้างได้เฉพาะ ordered ที่ยังไม่มีข้อมูลการรับ
  const PO_MAX_LINES = 100;
  const kgOf = (value, label, { positive = false, digits = 3 } = {}) => {
    const n = Number(value);
    if (value === "" || value === null || value === undefined || !Number.isFinite(n) || n < 0 || n > 1e9 || (positive && n <= 0)) fail(`${label}ต้องเป็นตัวเลข${positive ? "มากกว่า 0" : "0 ขึ้นไป"}`);
    const scale = 10 ** digits;
    return Math.round(n * scale) / scale;
  };
  // สต็อกขั้นต่ำของซื้อ: ความละเอียดเดียวกับหน้าคลังของซื้อของ BOM (4 ตำแหน่ง) ค่าที่เก็บจึงเทียบกับฐานข้อมูลได้ตรงตัว
  const partSafetyOf = (value, code) => kgOf(value, `สต็อกขั้นต่ำของ ${code}`, { digits: 4 });
  // พร้อมใช้ติดลบได้ (ฐานข้อมูลรับ ±1e9)
  const signedKgOf = (value, label) => {
    const n = Number(value);
    if (value === "" || value === null || value === undefined || !Number.isFinite(n) || Math.abs(n) > 1e9) fail(`${label}ต้องเป็นตัวเลข`);
    return Math.round(n * 1000) / 1000;
  };
  const round9 = (value) => Math.round(Number(value) * 1e9) / 1e9;
  // ต่อท้ายการรับหนึ่งครั้ง: ยอดสะสมใหม่ = ยอดสะสมที่เก็บ + ครั้งนี้ (ฐานข้อมูลคิดยอดครั้งนี้จากส่วนต่างนี้) · ช่องของบรรทัด = ของครั้งล่าสุด
  function appendReceipt(line, kg, lotNo, expiry, ctx) {
    const by = ctx.user?.name ?? null;
    line.receipts = [...(Array.isArray(line.receipts) ? line.receipts : []), { kg, lotNo, expiry, at: ctx.now, by }];
    line.receivedKg = round9((Number(line.receivedKg) || 0) + kg);
    line.lotNo = lotNo;
    line.expiry = expiry;
    line.receivedAt = ctx.now;
    line.receivedBy = by;
  }
  const lineDoneText = (order, line) => `${line.materialCode} ในใบสั่งซื้อ ${order.id} ${line.closedRemainder ? "ปิดยอดที่เหลือแล้ว" : "รับครบแล้ว"}`;

  // lines: [{ materialCode, needKg, availableKg, shortageKg, safetyKg?, qtyKg }] (บรรทัดที่จำนวนสั่งเป็น 0 ถูกข้าม) · safety: { รหัสวัตถุดิบ: kg } = สต็อกขั้นต่ำที่แก้ในหน้าสั่งซื้อ บันทึกเข้าวัตถุดิบในคำสั่งเดียวกัน
  function createPurchaseOrder(d, p, ctx) {
    needRight(ctx, "purchase");
    d.purchaseOrders ??= [];
    const safety = p.safety && typeof p.safety === "object" ? p.safety : {};
    // สต็อกขั้นต่ำของเคมีแก้ได้โดยผู้ที่แก้วัตถุดิบได้ (กลุ่มวางแผน / RB) และแผนก ST ที่เป็นผู้สั่งซื้อ (ตามประตูของ app_rf_save ใน 20261120010000) · ผู้สั่งที่ไม่มีสิทธิ์นั้น (ST) สั่งด้วยค่าที่เก็บอยู่ ไม่แตะวัตถุดิบ
    const maySafety = !ctx.remote || MAY.master(ctx.user) || Boolean(ctx.user?.st);
    const given = (Array.isArray(p.lines) ? p.lines : []).filter((line) => Number(line?.qtyKg) > 0);
    if (!given.length) fail("กรุณาระบุจำนวนสั่งอย่างน้อย 1 รายการ");
    if (given.length > PO_MAX_LINES) fail(`ใบสั่งซื้อมีได้ไม่เกิน ${PO_MAX_LINES} รายการ`);
    const seen = new Set();
    const lines = given.map((line) => {
      const code = String(line.materialCode ?? "").trim();
      if (line.source === "bom") {
        // ของซื้อ: สต็อกขั้นต่ำเก็บที่คลังของซื้อของ BOM (ฐานข้อมูลบันทึกให้ในคำสั่งเดียวกัน) ไม่ใช่ที่วัตถุดิบ
        if (!code) fail("ไม่พบรหัสของซื้อ");
        if (seen.has(code)) fail(`${code} ซ้ำในใบสั่งซื้อ`);
        seen.add(code);
        const uom = String(line.uom ?? "").trim().slice(0, 20);
        if (!uom) fail(`ไม่ทราบหน่วยของ ${code}`);
        // สต็อกขั้นต่ำของซื้อ (เก็บที่คลังของซื้อ) แก้ได้โดยกลุ่มวางแผนและแผนก ST: สมาชิก RB สั่งซื้อได้ต่อเมื่อค่าเท่าที่เก็บ (storedSafetyKg ที่หน้าต่างสั่งซื้อส่งมา) · ฐานข้อมูลตรวจซ้ำ (RF_FORBIDDEN)
        if (ctx.remote && !(ctx.user?.planner || ctx.user?.st)) {
          const wanted = partSafetyOf(Object.hasOwn(safety, code) ? safety[code] : line.safetyKg ?? 0, code);
          if (wanted !== partSafetyOf(line.storedSafetyKg ?? 0, code)) fail(`แก้สต็อกขั้นต่ำของของซื้อ ${code} ได้โดยฝ่ายวางแผนหรือคลังวัตถุดิบ (ST)`);
        }
        return {
          materialCode: code, source: "bom", uom, needKg: kgOf(line.needKg ?? 0, `ความต้องการของ ${code}`), availableKg: signedKgOf(line.availableKg ?? 0, `พร้อมใช้ของ ${code}`), shortageKg: kgOf(line.shortageKg ?? 0, `ส่วนที่ขาดของ ${code}`),
          safetyKg: partSafetyOf(Object.hasOwn(safety, code) ? safety[code] : line.safetyKg ?? 0, code), qtyKg: kgOf(line.qtyKg, `จำนวนสั่งของ ${code}`, { positive: true }),
          receivedKg: null, lotNo: null, expiry: null, receivedAt: null, receivedBy: null,
          // ค่าที่หน้าต่างแสดงตอนเปิด: ฐานข้อมูลใช้ตัดสินว่าผู้สั่งแก้ช่องสต็อกขั้นต่ำจริงหรือไม่ (ไม่แก้ = ไม่เขียนทับค่าที่ผู้อื่นเพิ่งตั้ง) แล้วไม่เก็บช่องนี้
          ...(ctx.remote && line.storedSafetyKg !== undefined && String(line.storedSafetyKg).trim() !== "" ? { storedSafetyKg: partSafetyOf(line.storedSafetyKg, code) } : {}),
        };
      }
      const material = d.materials.find((row) => row.code === code) || fail(`ไม่พบวัตถุดิบ${ref(code)}`);
      if (material.active === false) fail(`วัตถุดิบ ${code} เลิกใช้แล้ว สั่งซื้อไม่ได้`);
      if (seen.has(code)) fail(`${code} ซ้ำในใบสั่งซื้อ`);
      seen.add(code);
      const safetyKg = maySafety ? kgOf(Object.hasOwn(safety, code) ? safety[code] : material.safetyKg ?? 0, `สต็อกขั้นต่ำของ ${code}`) : kgOf(material.safetyKg ?? 0, `สต็อกขั้นต่ำของ ${code}`);
      if (maySafety && safetyKg !== (Number(material.safetyKg) || 0)) {
        material.safetyKg = safetyKg;
        audit(d, ctx, "แก้สต็อกขั้นต่ำ", `${code} = ${safetyKg} kg`);
      }
      return {
        materialCode: code, source: "rf", uom: null, needKg: kgOf(line.needKg ?? 0, `ความต้องการของ ${code}`), availableKg: signedKgOf(line.availableKg ?? 0, `พร้อมใช้ของ ${code}`), shortageKg: kgOf(line.shortageKg ?? 0, `ส่วนที่ขาดของ ${code}`),
        safetyKg, qtyKg: kgOf(line.qtyKg, `จำนวนสั่งของ ${code}`, { positive: true }),
        receivedKg: null, lotNo: null, expiry: null, receivedAt: null, receivedBy: null,
      };
    });
    // สต็อกขั้นต่ำที่แก้ไว้ของวัตถุดิบที่ไม่ได้สั่งครั้งนี้ก็บันทึกเข้าวัตถุดิบด้วย
    for (const [code, value] of Object.entries(safety)) {
      if (!maySafety) break;
      const material = seen.has(code) ? null : d.materials.find((row) => row.code === code);
      if (!material || material.active === false) continue;
      const safetyKg = kgOf(value, `สต็อกขั้นต่ำของ ${code}`);
      if (safetyKg === (Number(material.safetyKg) || 0)) continue;
      material.safetyKg = safetyKg;
      audit(d, ctx, "แก้สต็อกขั้นต่ำ", `${code} = ${safetyKg} kg`);
    }
    const id = nextId(d, "PO", ctx.now, ctx, d.purchaseOrders, rowId);
    d.purchaseOrders.unshift({
      id, status: "ordered", sourcePi: String(p.sourcePi ?? "").trim().slice(0, 40) || null, sourceRequisition: String(p.sourceRequisition ?? "").trim().slice(0, 40) || null,
      note: String(p.note ?? "").trim().slice(0, 300), lines, createdAt: ctx.now, createdBy: ctx.user?.name, cancelledAt: null,
    });
    audit(d, ctx, "สั่งซื้อวัตถุดิบ", `${id} ${lines.length} รายการ`);
    return id;
  }

  // ตรวจสอบรับเข้า: รับได้หลายครั้งต่อบรรทัดจนกว่าจะครบหรือปิดยอดที่เหลือ (20261128020000 · ส่งมาไม่ครบ = รับเท่าที่มา ที่เหลือยังค้างรับ)
  // เคมี: สร้างล็อตวัตถุดิบใหม่หนึ่งล็อตต่อครั้ง (พร้อมใช้ ผู้ขาย = เลขใบสั่งซื้อถ้าไม่กรอก ที่เก็บ = ที่จัดเก็บของวัตถุดิบ) · ทุกบรรทัดครบ = ใบเป็น received · รับเกินยอดสั่งได้
  // รับเกินยอดที่ค้างรับ (ผู้ใช้ตัดสิน 2026-11-18 · N9): รับได้แต่ต้องติ๊กยืนยัน (overConfirm) ในหน้าต่างรับเข้า · ฐานข้อมูลไม่มีเพดาน ด่านนี้อยู่ที่หน้าจอ
  const confirmedOver = (value) => value === true || ["1", "on", "true"].includes(String(value ?? ""));
  function receivePurchaseLine(d, { id, materialCode, qtyKg, expiry, supplier, overConfirm }, ctx) {
    needRight(ctx, "receiveMaterial");
    const R = rules();
    const order = find(d.purchaseOrders ?? [], id, "ใบสั่งซื้อ");
    if (order.status !== "ordered") fail(`ใบสั่งซื้อ ${order.id} ${order.status === "received" ? "รับครบแล้ว" : "ถูกยกเลิกแล้ว"} รับเข้าไม่ได้`);
    const line = order.lines.find((row) => row.materialCode === materialCode) || fail(`ไม่พบวัตถุดิบ${ref(materialCode)} ในใบสั่งซื้อ ${order.id}`);
    if (R.poLineDone(line)) fail(`${lineDoneText(order, line)} รับเข้าอีกไม่ได้`);
    const over = Number(qtyKg) - R.poLineOpen(line);
    if (Number.isFinite(over) && over > 1e-9 && !confirmedOver(overConfirm)) {
      const unit = line.source === "bom" ? R.unitText(line.uom) : "kg";
      fail(`จำนวนที่รับเกินยอดค้างรับ ${+over.toFixed(4)}${unit ? ` ${unit}` : ""} ติ๊กยืนยันการรับเกินก่อน`);
    }
    // ข้อความบันทึกการใช้งานหลังรับ: ยอดสะสมและยอดที่ยังค้าง
    const total = () => `รับแล้ว ${R.poLineReceived(line)} จาก ${line.qtyKg}${R.poLineOpen(line) > 0 ? ` ค้างรับ ${R.poLineOpen(line)}` : ""}`;
    if (line.source === "bom") {
      // ของซื้อ: รับเฉพาะปริมาณจริง (ไม่มีล็อต/วันหมดอายุ) ยอดคงเหลือของ BOM เพิ่มเฉพาะครั้งนี้ที่ฐานข้อมูลในคำสั่งเดียวกัน
      const qty = kgOf(qtyKg, "ปริมาณที่รับ", { positive: true });
      appendReceipt(line, qty, null, null, ctx);
      if (order.lines.every(R.poLineDone)) order.status = "received";
      audit(d, ctx, "ตรวจสอบรับเข้าตามใบสั่งซื้อ", `${order.id} ${materialCode} ${qty} ${line.uom ?? ""} · ${total()}`);
      return materialCode;
    }
    const lotNo = receiveMaterial(d, { materialCode, qtyKg, expiry, supplier: String(supplier ?? "").trim() || order.id }, ctx);
    const lot = d.materialLots.find((row) => row.lotNo === lotNo);
    appendReceipt(line, lot.qtyKg, lotNo, lot.expiry, ctx);
    if (order.lines.every(R.poLineDone)) order.status = "received";
    audit(d, ctx, "ตรวจสอบรับเข้าตามใบสั่งซื้อ", `${order.id} ${materialCode} ${lot.qtyKg} kg → ${lotNo} · ${total()}`);
    return lotNo;
  }

  // ปิดยอดที่เหลือ (20261128020000): แผนก ST (admin ไว้แก้ปัญหา) ปิดบรรทัดที่ยังไม่ครบเมื่อผู้ขายจะไม่ส่งส่วนที่เหลือ · ต้องมีเหตุผล 3-300 ตัวอักษร
  // ไม่เปลี่ยนสต็อกหรือล็อต · ส่วนที่เหลือเลิกนับเป็นสั่งแล้วรอรับ · ทุกบรรทัดครบหรือปิดแล้ว = ใบเป็น received
  const PO_REASON_MIN = 3;
  const PO_REASON_MAX = 300;
  function closePurchaseLine(d, { id, materialCode, reason }, ctx) {
    needRight(ctx, "closePurchaseLine");
    const R = rules();
    const order = find(d.purchaseOrders ?? [], id, "ใบสั่งซื้อ");
    if (order.status !== "ordered") fail(`ใบสั่งซื้อ ${order.id} ${order.status === "received" ? "รับครบแล้ว" : "ถูกยกเลิกแล้ว"} ปิดยอดไม่ได้`);
    const line = order.lines.find((row) => row.materialCode === materialCode) || fail(`ไม่พบวัตถุดิบ${ref(materialCode)} ในใบสั่งซื้อ ${order.id}`);
    if (R.poLineDone(line)) fail(`${lineDoneText(order, line)} ไม่มียอดที่เหลือให้ปิด`);
    const text = typeof reason === "string" ? reason.trim() : "";
    if (text.length < PO_REASON_MIN) fail(`กรุณาระบุเหตุผลที่ปิดยอดที่เหลือ (อย่างน้อย ${PO_REASON_MIN} ตัวอักษร)`);
    if (text.length > PO_REASON_MAX) fail(`เหตุผลยาวเกิน ${PO_REASON_MAX} ตัวอักษร`);
    const kg = R.poLineOpen(line);
    line.closedRemainder = { kg, reason: text, at: ctx.now, by: ctx.user?.name ?? null };
    if (order.lines.every(R.poLineDone)) order.status = "received";
    audit(d, ctx, "ปิดยอดที่เหลือของใบสั่งซื้อ", `${order.id} ${materialCode} ไม่รับอีก ${kg} ${line.source === "bom" ? line.uom ?? "" : "kg"} — ${text}`);
    return materialCode;
  }

  // ยกเลิกได้เฉพาะใบ ordered ที่ยังไม่มีบรรทัดไหนรับเข้าหรือปิดยอด (แผนก ST) · ใบสั่งซื้อไม่มีการแก้ไขหลังสร้าง
  function cancelPurchaseOrder(d, { id }, ctx) {
    needRight(ctx, "cancelPurchase");
    const order = find(d.purchaseOrders ?? [], id, "ใบสั่งซื้อ");
    if (order.status !== "ordered") fail(`ใบสั่งซื้อ ${order.id} ${order.status === "received" ? "รับครบแล้ว" : "ถูกยกเลิกไปแล้ว"} ยกเลิกไม่ได้`);
    if (rules().poTouched(order)) fail(`ใบสั่งซื้อ ${order.id} มีรายการที่รับเข้าหรือปิดยอดแล้ว ยกเลิกไม่ได้ ปิดยอดที่เหลือของบรรทัดที่ยังค้างแทน`);
    order.status = "cancelled";
    order.cancelledAt = ctx.now;
    audit(d, ctx, "ยกเลิกใบสั่งซื้อ", order.id);
    return order.id;
  }

  function setMaterialLotStatus(d, { lotNo, status }, ctx) {
    needRight(ctx, "holdMaterial");
    if (!["hold", "available"].includes(status)) fail("สถานะล็อตไม่ถูกต้อง");
    const lot = d.materialLots.find((row) => row.lotNo === lotNo) || fail("ไม่พบล็อต");
    // ปลดกักกัน (hold → available) = หัวหน้า QA หรือหัวหน้า ST เท่านั้น · กักกันยังเป็นของ ST / QA / ฝ่ายวางแผนตามเดิม
    if (lot.status === "hold" && status === "available") needRight(ctx, "releaseMaterial");
    lot.status = status;
    audit(d, ctx, status === "hold" ? "กักกันล็อตวัตถุดิบ" : "ปลดกักกันล็อตวัตถุดิบ", lotNo);
  }

  // ---------- บันทึกของแต่ละสถานี ----------

  const RESTING_TEXT = "ยางยังตากไม่ครบเวลา";
  const STEP_TAKEN_TEXT = "ขั้นนี้มีคนบันทึกแล้ว";
  const TRANSFER_CLOSED_TEXT = "ไม่ต้องสร้างใบส่งมอบระหว่างสถานีแล้ว สถานีถัดไปหยิบล็อตที่ผ่านได้เลย";
  const stepTaken = () => { throw Object.assign(new Error(STEP_TAKEN_TEXT), { code: "RF_STEP_TAKEN" }); };
  // ตารางของหัวหน้า RB ส่ง rows[] (หลายล็อตในคำสั่งเดียว): ผิดแถวเดียว = โยนข้อผิดพลาดพร้อม row (ลำดับแถว) ไม่มีแถวไหนถูกบันทึก (ร่างถูกทิ้ง)
  const eachRow = (one) => (d, p, ctx) => {
    if (!Array.isArray(p.rows)) return one(d, p, ctx);
    if (!p.rows.length) fail("ยังไม่ได้เลือกล็อต");
    return p.rows.map((row, index) => {
      try { return one(d, row, ctx); } catch (error) { throw Object.assign(error, { row: index }); }
    });
  };
  // ช่องที่ระบบเติมให้และผู้บันทึกไม่ได้แก้ (ค่ายังเท่าค่ามาตรฐานจริง · ตรงกับ private.rf_auto_keys)
  const autoKeys = (auto, values, standard, keys) => {
    const kept = Array.isArray(auto) ? keys.filter((key) => auto.includes(key) && standard?.[key] !== undefined && Number(standard[key]) === Number(values[key])) : [];
    return kept.length ? { auto: kept } : {};
  };
  const openNcrReasons = (d, lot) => (d.ncrs ?? []).filter((ncr) => ncr.lotId === lot.id && ncr.status !== "closed").map((ncr) => `เปิด ${ncr.id}`);
  // ผลของล็อตเมื่อครบขั้น: มีเหตุผลกักของขั้นใดก็ตาม หรือมี NCR ที่ยังไม่ปิด = กักรอ QC
  function finishLot(d, lot, reasons) {
    const all = [...reasons, ...openNcrReasons(d, lot).filter((text) => !reasons.includes(text))];
    delete lot.inProgress;
    lot.qc = all.length ? "hold" : "pass";
    lot.holdReasons = all;
  }

  // p.newId = เลขที่ฟอร์มถือไว้ตั้งแต่กดบันทึกครั้งแรก: บันทึกซ้ำหลังคำตอบหายไม่เกิดล็อตที่สอง
  function newLot(d, stage, prefix, base, ctx, newId) {
    if (newId && d.lots.some((row) => row.id === newId)) stepTaken();
    const id = newId || nextId(d, prefix, ctx.now, ctx, d.lots, rowId);
    const lot = { id, stage, transferredQty: 0, createdAt: ctx.now, operator: ctx.user?.name, ...base };
    d.lots.unshift(lot);
    return lot;
  }

  // เลขที่ฟอร์มหน้างานจองก่อนส่ง (taken = เลขที่ฟอร์มอื่นในเครื่องนี้จองแล้ว) · รูปแบบเดียวกับ nextId
  const LOT_PREFIX = Object.freeze({ mixing: "MX", extrusion: "EX", curing: "CU", finishing: "FN" });
  function nextLotId(d, stage, now, taken = new Set()) {
    const rows = [...(d.lots ?? []), ...[...taken].map((id) => ({ id }))];
    return nextId(d, LOT_PREFIX[stage], now, { remote: true }, rows, rowId);
  }

  // โหมดฐานข้อมูล: บันทึกล็อตของสถานีไหนก็ได้เฉพาะใบสั่งผลิตที่ปล่อยผลิต กำลังผลิต หรือพักงาน (ฐานข้อมูลปฏิเสธนอกนี้ด้วย RF_INVALID_TRANSITION)
  // 20261227010000: ล็อตตกแต่งของ WO ที่ยกเลิกพร้อมใบที่ฝ่ายวางแผนเลือกหยุด (ctx.salesStopped) บันทึกได้ · สถานีอื่นและ WO ที่ยกเลิกทางอื่นยังไม่ได้
  // ctx.salesStopped(order): true = หยุด · false = ไม่ใช่ · null = ยังไม่รู้ (BOM ยังไม่โหลด) → หน้าไม่ห้ามเอง เซิร์ฟเวอร์ตัดสิน (rf_save_lots)
  const maySalesStopped = (ctx, order) => {
    if (order.status !== "cancelled" || !order.sourceJobId || typeof ctx.salesStopped !== "function") return false;
    const stopped = ctx.salesStopped(order);
    return stopped === true || stopped === null;
  };
  function needOrderOpen(d, orderId, ctx, stage = "") {
    const order = d.orders.find((row) => row.id === orderId);
    if (!ctx.remote || !order || ["released", "in_progress", "on_hold"].includes(order.status)) return;
    if (stage === "finishing" && maySalesStopped(ctx, order)) return;
    const why = { planned: "ยังไม่ได้ปล่อยผลิต", completed: "ปิดแล้ว", cancelled: "ถูกยกเลิกแล้ว" }[order.status] ?? "ไม่อยู่ในสถานะที่ผลิตได้";
    fail(`ใบสั่งผลิต ${order.id} ${why} บันทึกการผลิตไม่ได้`);
  }

  // แหล่งของล็อตฉีด อบ ตกแต่ง: ล็อตที่ผ่านของสถานีก่อนหน้าโดยตรง (p.sourceLot · 20270309010000) หรือใบส่งมอบเดิมที่ยังเหลือ (p.transferId)
  function takeSource(d, p, stage, qty, ctx) {
    if (!p.sourceLot) {
      const transfer = takeFromTransfer(d, p.transferId, stage, qty, ctx);
      return { orderId: transfer.orderId, source: { type: "transfer", id: transfer.id, lotId: transfer.lotId, qty } };
    }
    const R = rules();
    const lot = find(d.lots, p.sourceLot, "ล็อต");
    if (R.NEXT_STAGE[lot.stage] !== stage) fail(`ล็อต ${lot.id} ไม่ใช่ล็อตของสถานีก่อนหน้า`);
    needOrderOpen(d, lot.orderId, ctx, stage);
    if (R.isCancelled(lot)) fail(`ล็อต ${lot.id} ถูกยกเลิกแล้ว`);
    if (R.inProgress(lot)) fail(`ล็อต ${lot.id} ยังทำไม่ครบขั้น`);
    if (lot.qc !== "pass") fail(`ล็อต ${lot.id} ยังไม่ผ่าน QC`);
    if (lot.readyAt > ctx.now) fail(`${RESTING_TEXT} เหลืออีก ${R.fmtDuration(lot.readyAt - ctx.now)}`);
    if (!(qty > 0)) fail("ปริมาณที่ใช้ต้องมากกว่า 0");
    const free = transferableQty(lot, ctx.now);
    if (qty > free + 1e-9) fail(`ปริมาณเกินที่มี (คงเหลือ ${free})`);
    lot.transferredQty = +((Number(lot.transferredQty) || 0) + qty).toFixed(3);
    return { orderId: lot.orderId, source: { type: "lot", id: lot.id, lotId: lot.id, qty } };
  }

  function takeFromTransfer(d, transferId, stage, qty, ctx) {
    const transfer = find(d.transfers, transferId, "ใบส่งมอบ");
    if (transfer.to !== stage) fail("ใบส่งมอบนี้ไม่ได้ส่งมาที่สถานีนี้");
    needOrderOpen(d, transfer.orderId, ctx, stage);
    if (transfer.status !== "received") fail("ด่านรับมอบ: ต้องกดรับมอบงานก่อนจึงจะเริ่มผลิตได้");
    if (qty <= 0) fail("ปริมาณที่ใช้ต้องมากกว่า 0");
    if (qty > transfer.remaining + 1e-9) fail(`ปริมาณเกินที่รับมา (คงเหลือ ${transfer.remaining})`);
    transfer.remaining = +(transfer.remaining - qty).toFixed(3);
    return transfer;
  }

  // ค่าที่ต้องกรอกของขั้น: ตามกติกาของชุด (ใบมาตรฐานก่อน ไม่มีใบ = สูตร) · ขั้นที่กติกาไม่มี (สูตรไม่กำหนดค่ามาตรฐาน) = ครบทุกค่าถ้ากรอก
  const mixKeysOf = (spec) => (stage) => { const row = rules().mixRow(spec, stage); return row ? rules().mixAsks(row) : rules().mixKeys(stage); };

  // หนึ่งล็อตผสมต่อหนึ่งชุดผสม (20270307010000) บันทึกทีละขั้น (20270309010000): p.batchNo = ชุดที่ของใบเบิก · p.stages = ค่าของขั้นที่ทำเสร็จรอบนี้
  // ขั้นแรกสร้างล็อต (inProgress) ขั้นถัดไปเติมในล็อตเดิม · น้ำหนักที่ได้และของเสียถามเฉพาะขั้นสุดท้าย · หลายขั้นในครั้งเดียวได้เมื่อระหว่างขั้นไม่ต้องตาก
  // ใบเบิกเป็น consumed เมื่อทุกชุดผสมครบทุกขั้น
  function mixOne(d, p, ctx) {
    const R = rules();
    const { HOUR } = R;
    const requisition = find(d.requisitions, p.reqId, "ใบเบิก");
    const batchNo = num(p.batchNo, "ชุดผสมที่");
    const batch = R.requisitionBatches(requisition, d.lots).find((row) => row.batchNo === batchNo);
    const open = batch?.lot && R.inProgress(batch.lot) ? batch.lot : null;
    if (!open && (!batch || batch.lot)) fail(R.BATCH_TAKEN_TEXT);
    if (requisition.status !== "issued") fail("ใบเบิกยังจ่ายวัตถุดิบไม่ครบ หรือถูกใช้ไปแล้ว");
    needOrderOpen(d, requisition.orderId, ctx);
    const recipe = R.recipeOf(d.recipes, requisition.recipeId, requisition.recipeRevision) || fail(`ไม่พบสูตร${ref(requisition.recipeId)}`);
    // สูตรที่ไม่มีค่ามาตรฐานของขั้น 1 / 2 (ข้อมูลรูปเก่า) บันทึกไม่ได้ แทนที่จะปล่อยผ่านโดยไม่เทียบ
    for (const stage of R.MIX_STAGES) if (!R.recipeStage(recipe, stage)) fail(`สูตร ${recipe.id} ไม่มีค่ามาตรฐานขั้น ${stage} กรุณาออกฉบับแก้ไขใหม่ของสูตรก่อน`);
    if (open?.readyAt > ctx.now) fail(`${RESTING_TEXT} เหลืออีก ${R.fmtDuration(open.readyAt - ctx.now)}`);
    // กติกาของชุด: ชุดใหม่ใช้ใบมาตรฐานของใบสั่งผลิต (ไม่มีใบ = สูตร) เก็บคู่กับล็อต ขั้นถัดไปของชุดเดิมใช้ชุดเดิมจนจบ (rules.mixSpec)
    const order = d.orders.find((row) => row.id === requisition.orderId);
    const std = open ? open.params?.std ?? null : R.mixRef(recipe, takeSheet(d, order, p.stdId, ctx));
    const spec = std?.spec ?? R.mixSpec(recipe);
    // ชุดที่มีใบ: ทำเฉพาะขั้นที่กติกามี · ไม่มีใบ: ส่วนที่สูตรไม่กำหนดกรอกเพิ่มได้เหมือนเดิม
    const required = (stage) => Boolean(R.mixRow(spec, stage));
    const stored = open?.params?.stages ?? [];
    const done = stored.map((row) => Number(row.stage));
    const rows = Array.isArray(p.stages) ? p.stages : [];
    if (rows.some((row) => done.includes(Number(row?.stage)))) stepTaken();
    // แถวของขั้นที่สูตรต้องมีแต่เว้นว่าง = กรอกไม่ครบ · ขั้นที่ไม่ได้ส่งมา = ยังไม่ได้ทำ
    const sent = rows.map((row) => Number(row?.stage));
    const values = mixRows(std ? rows.filter((row) => required(Number(row?.stage))) : rows, (stage) => sent.includes(stage) && required(stage), undefined, mixKeysOf(spec));
    const left = R.mixSteps(spec).filter((stage) => !done.includes(stage));
    if (!values.length) fail(R.partIncompleteText(left[0]));
    values.forEach((row, index) => {
      if (required(row.stage) && row.stage !== left[index]) fail(R.partIncompleteText(left[index]));
      if (index < values.length - 1 && R.mixRest(spec, row.stage) > 0) fail(`ต้องตากยางหลัง${R.partLabel(row.stage)} ${R.mixRest(spec, row.stage)} ชม. ก่อนบันทึกขั้นถัดไป`);
    });
    const added = values.map((row) => {
      const raw = rows.find((item) => Number(item.stage) === row.stage);
      // ใบกำหนดสี: ผู้บันทึกยืนยันว่าใส่สีแล้วตอนขั้น 2
      const color = row.stage === 2 ? spec.color : undefined;
      if (color && String(raw?.color ?? "") !== color) fail(`กรุณายืนยันว่าใส่สี ${color} แล้ว`);
      const want = R.mixRow(spec, row.stage) ?? {};
      return {
        ...row, ...(color ? { color } : {}), at: ctx.now, by: ctx.user?.name ?? "", machine: p.machine ?? "", shift: p.shift ?? "",
        ...autoKeys(raw?.auto, row, Object.fromEntries(R.mixAsks({ ...want, stage: row.stage }).map((key) => [key, want[key].target])), R.mixKeys(row.stage)),
      };
    });
    const stages = [...stored, ...added];
    const last = values.at(-1).stage;
    const complete = R.mixSteps(spec).every((stage) => stages.some((row) => Number(row.stage) === stage));
    const outputKg = complete ? num(p.outputKg, "น้ำหนักยางที่ได้") : 0;
    const scrapKg = complete ? Number(p.scrapKg) || 0 : 0;
    const issued = R.issuedPerBatchKg(requisition);
    if (outputKg + scrapKg > issued + 0.5 + 1e-9) fail(`น้ำหนักยางรวมเกินวัตถุดิบที่จ่าย${requisition.batches > 1 ? "ต่อชุดผสม" : ""} (${issued.toFixed(2)} kg)`);
    const reasons = R.mixHoldReasons(spec, stages);
    const fields = {
      machine: p.machine, shift: p.shift, params: { ...(open?.params ?? { batchNo, batches: 1, std }), stages },
      goodQty: outputKg, scrapQty: scrapKg, scrapReason: complete ? p.scrapReason || "" : "",
      qc: null, holdReasons: reasons, readyAt: ctx.now + R.mixRest(spec, last) * HOUR,
    };
    const lot = open ? Object.assign(open, fields) : newLot(d, "mixing", "MX", {
      orderId: requisition.orderId, recipeId: recipe.id, uom: "kg", sources: [{ type: "requisition", id: requisition.id }], inProgress: true, ...fields,
    }, ctx, p.newId);
    if (complete) finishLot(d, lot, reasons);
    if (R.requisitionBatches(requisition, d.lots).every((row) => row.lot && !R.inProgress(row.lot))) {
      requisition.status = "consumed";
      requisition.consumedBy = lot.id;
    }
    startOrderIfReleased(d, requisition.orderId, ctx);
    audit(d, ctx, "บันทึกการผสม", complete ? `${lot.id} ${outputKg} kg${lot.qc === "hold" ? " (QC Hold อัตโนมัติ)" : ""}` : `${lot.id} ${values.map((row) => R.partLabel(row.stage)).join(" ")}`);
    return lot.id;
  }
  const mixRowsOf = eachRow(mixOne);
  function recordMixing(d, p, ctx) { needRight(ctx, "station"); return mixRowsOf(d, p, ctx); }

  // ข้ามเวลาตาก (ตรงกับ rf_save_lots ของ 20261128010000): หัวหน้า RB หรือแผนก QA พร้อมเหตุผล 3-300 ตัวอักษร · ล็อตเก็บ { by, reason, at } ไว้ที่ params.skipRest
  // โหมดฐานข้อมูล: เซิร์ฟเวอร์ตั้งเวลาครบตากเป็นเวลาของเซิร์ฟเวอร์และประทับผู้ข้าม/เวลาเอง (ส่งได้แค่เหตุผล) · โหมดสาธิตเขียนเองในเครื่อง
  const SKIP_REASON_MIN = 3;
  const SKIP_REASON_MAX = 300;
  function endRest(d, { lotId, reason }, ctx) {
    needRight(ctx, "skipRest");
    const lot = find(d.lots, lotId, "ล็อต");
    if (ctx.remote && !(lot.readyAt > ctx.now)) fail("ล็อตนี้ตากครบเวลาแล้ว");
    const why = typeof reason === "string" ? reason.trim() : "";
    if (why.length < SKIP_REASON_MIN) fail(`กรุณาระบุเหตุผลที่ข้ามเวลาตาก (อย่างน้อย ${SKIP_REASON_MIN} ตัวอักษร)`);
    if (why.length > SKIP_REASON_MAX) fail(`เหตุผลยาวเกิน ${SKIP_REASON_MAX} ตัวอักษร`);
    lot.readyAt = ctx.now;
    const skip = { by: ctx.user?.name ?? "", reason: why, at: ctx.now };
    // ล็อตที่บันทึกทีละขั้น (ขั้นมี at): เก็บที่ขั้นล่าสุด แยกทุกครั้งที่ข้าม · ล็อตเดิมเก็บที่ล็อตตามเดิม
    const stages = lot.params?.stages ?? [];
    lot.params = stages.at(-1)?.at === undefined ? { ...(lot.params ?? {}), skipRest: skip }
      : { ...lot.params, stages: stages.map((row, index) => (index === stages.length - 1 ? { ...row, skipRest: skip } : row)) };
    audit(d, ctx, ctx.remote ? "ข้ามเวลาตาก" : "ข้ามเวลาตาก (โหมดสาธิต)", `${lotId} — ${why}`);
  }

  // รับเคมีที่เบิกไปแล้วคืนเข้าล็อตเดิม (ตรงกับ private.rf_return_requisitions ของ 20261128010000): ใบเบิกที่จ่ายแล้วและยังไม่ได้ผสมของ WO ที่ถูกยกเลิก · แผนก ST
  // kgs = ยอดที่คืนจริงตามลำดับบรรทัด (บรรทัดที่จ่ายไปต้องกรอก ไม่มีคืนใส่ 0) 0..ที่จ่าย · คืนไม่ครบต้องมีเหตุผล 3-300 · รับคืนได้ครั้งเดียวต่อใบ
  // ยอดคืนบวกเข้าล็อตเดิมของบรรทัด (ไม่เกินยอดรับเข้าของล็อต) ล็อตคงวันหมดอายุและสถานะเดิม (ล็อตที่หมดอายุแล้วยังหมดอายุ FEFO ข้ามเหมือนเดิม)
  // ใบคลัง RB ของ WO ที่ปิดแล้ว (completed) คืนได้เหมือน WO ที่ยกเลิก (20270307010000 · rules.requisitionReturnState)
  // คลังของใบ (20261220010000): ใบเดิมของคลัง ST = กติกาเดิม (ST รับคืนเข้า qtyKg) · ใบเบิกคลัง RB = กลุ่มวางแผน / RB คืนเข้า rbKg ของล็อตเดิม
  // เพดานของล็อต: คลัง ST + คลัง RB + ที่คืนระหว่างทาง + ที่คืนครั้งนี้ ไม่เกินยอดรับเข้า
  function returnRequisition(d, { id, kgs, note }, ctx) {
    const requisition = find(d.requisitions, id, "ใบเบิก");
    const store = rules().requisitionStore(requisition);
    needRight(ctx, store === "RB" ? "requestChem" : "returnRequisition");
    const state = rules().requisitionReturnState(d, requisition);
    if (state === "returned") fail(`ใบเบิก ${requisition.id} รับคืนแล้ว (รับคืนได้ครั้งเดียว)`);
    if (state !== "pending") fail(`รับคืนได้เฉพาะใบเบิกที่จ่ายแล้วและยังไม่ได้ผสม ของใบสั่งผลิตที่${store === "RB" ? "ถูกยกเลิกหรือปิดแล้ว" : "ถูกยกเลิก"}`);
    const list = Array.isArray(kgs) ? kgs : [];
    let short = false;
    // ใบที่ผสมไปบางชุดแล้ว คืนได้เฉพาะส่วนของชุดที่ยังไม่ผสม (20270307010000 · rules.returnableKgOf)
    const partly = rules().mixedBatchCount(requisition, d.lots) > 0;
    const amounts = requisition.lines.map((line, index) => {
      const issued = typeof line.actualKg === "number" ? line.actualKg : 0;
      if (!(issued > 0)) return 0;
      const most = rules().returnableKgOf(requisition, line, d.lots);
      const raw = list[index];
      if (raw === undefined || raw === null || String(raw).trim() === "") fail(`กรุณาระบุจำนวนที่คืนของ ${line.materialCode} (ล็อต ${line.lotNo}) ไม่มีของคืนใส่ 0`);
      const kg = Number(raw);
      if (!Number.isFinite(kg) || kg < 0) fail(`จำนวนที่คืนของ ${line.materialCode} ต้องเป็นตัวเลขไม่ติดลบ`);
      // ไม่ปัดทศนิยม: ใบเบิกเก่าที่ชั่งเองอาจจ่ายเกิน 4 ตำแหน่ง ช่องกรอกตั้งต้นที่ยอดจ่ายจริงจึงคืนเต็มยอดได้ (ตรงกับฐานข้อมูล)
      if (kg > most + 1e-9) fail(`${line.materialCode} คืนได้ไม่เกิน${partly ? "ส่วนที่ยังไม่ผสม" : "ที่จ่ายไป"} ${most} kg`);
      if (kg < most - 1e-9) short = true;
      return kg;
    });
    const why = typeof note === "string" ? note.trim() : "";
    if (short && why.length < 3) fail(`คืนไม่ครบตาม${partly ? "ส่วนที่ยังไม่ผสม" : "ที่จ่ายไป"} กรุณาระบุเหตุผล (อย่างน้อย 3 ตัวอักษร)`);
    if (why.length > 300) fail("เหตุผลยาวเกิน 300 ตัวอักษร");
    const R = rules();
    const added = new Map();
    requisition.lines.forEach((line, index) => {
      if (!(amounts[index] > 0)) return;
      const lot = d.materialLots.find((row) => row.lotNo === line.lotNo) || fail(`ไม่พบล็อต ${line.lotNo}`);
      const more = (added.get(lot.lotNo) ?? 0) + amounts[index];
      if (R.lotKg(lot, "ST") + R.lotKg(lot, "RB") + R.lotInTransitKg(d, lot.lotNo) + more > Number(lot.initialKg) + 1e-6) fail(`ล็อต ${lot.lotNo} รับคืนเกินยอดที่รับเข้าคลัง (${lot.initialKg} kg) ไม่ได้`);
      added.set(lot.lotNo, more);
    });
    for (const [lotNo, kg] of added) addKg(d.materialLots.find((row) => row.lotNo === lotNo), kg, store);
    requisition.lines = requisition.lines.map((line, index) => ({ ...line, returnedKg: amounts[index], returnedAt: ctx.now, returnedBy: ctx.user?.name ?? "", returnNote: why }));
    requisition.returnNote = why;
    const total = amounts.reduce((sum, kg) => sum + kg, 0);
    audit(d, ctx, store === "RB" ? "คืนเคมีของใบเบิกเข้าคลัง RB" : "รับเคมีคืนเข้าล็อตเดิม", `${requisition.id} (${requisition.orderId}) คืน ${+total.toFixed(4)} kg${why ? ` — ${why}` : ""}`);
    return requisition.id;
  }

  // ---------- คลังเคมี ST (กลาง) / คลังเคมีของ RB (20261220010000 · ตรงกับ private.rf_save_chem_docs และ mock ของ harness) ----------
  // เอกสาร chemDocs: ใบขอเบิก CR (RB ขอ → ST จ่าย FEFO ย้าย qtyKg → rbKg) · ใบคืน CT (rbKg → รอ ST รับทั้งใบเข้า qtyKg หรือปฏิเสธกลับ rbKg) · ใบนับคลัง RB CC
  // รูปเอกสารและกฎสถานะอยู่ที่ modules/rubberflow-rules.js (chemDocsOf …) · ฐานข้อมูลจัดสรรล็อตและคำนวณยอดเองอีกครั้ง (ค่าที่นี่เป็นสำเนาให้หน้าจอเห็นทันที)
  const CHEM_MAX_LINES = 100;
  const round6 = (value) => Math.round(Number(value) * 1e6) / 1e6;
  const blankKg = (value) => value === undefined || value === null || String(value).trim() === "";
  const chemList = (d) => (d.chemDocs ??= []);
  const CHEM_KIND_TEXT = Object.freeze({ request: "ใบขอเบิกเคมี", return: "ใบคืนเคมี", count: "ใบนับคลังเคมี RB" });
  function findChem(d, id, kind) {
    const doc = chemList(d).find((row) => row.id === id) || fail(`ไม่พบ${CHEM_KIND_TEXT[kind]}${ref(id)}`);
    if (doc.kind !== kind) fail(`${doc.id} ไม่ใช่${CHEM_KIND_TEXT[kind]}`);
    return doc;
  }
  function chemText(value, label, min) {
    const text = typeof value === "string" ? value.trim() : "";
    if (text.length < min) fail(`กรุณาระบุ${label} (อย่างน้อย ${min} ตัวอักษร)`);
    if (text.length > rules().CHEM_REASON_MAX) fail(`${label}ยาวเกิน ${rules().CHEM_REASON_MAX} ตัวอักษร`);
    return text;
  }
  const chemLinesOf = (lines, label) => {
    const list = Array.isArray(lines) ? lines : [];
    if (list.length > CHEM_MAX_LINES) fail(`${label}มีได้ไม่เกิน ${CHEM_MAX_LINES} รายการ`);
    return list;
  };
  const doneBy = (doc, ctx) => { doc.doneAt = ctx.now; doc.doneBy = ctx.user?.name ?? ""; };
  const requestStatusText = (doc) => ({ done: "จ่ายครบแล้ว", closed: "ปิดยอดแล้ว", cancelled: "ถูกยกเลิกแล้ว" }[doc.status] ?? "อยู่ในสถานะที่ทำรายการนี้ไม่ได้");

  // RB ขอเบิกเคมีจาก ST (ไม่ผูก WO): lines [{ materialCode, qtyKg }] (จำนวนว่าง / 0 ถูกข้าม) รหัสไม่ซ้ำ วัตถุดิบต้องใช้งานอยู่ · note ไม่บังคับ · คืนเลข CR-
  function requestChemicals(d, { lines, note }, ctx) {
    needRight(ctx, "requestChem");
    const given = chemLinesOf(lines, "ใบขอเบิก").filter((line) => !blankKg(line?.qtyKg) && Number(line.qtyKg) !== 0);
    if (!given.length) fail("กรุณาระบุเคมีและจำนวนที่ขอเบิกอย่างน้อย 1 รายการ");
    const seen = new Set();
    const rows = given.map((line) => {
      const code = String(line.materialCode ?? "").trim();
      const material = d.materials.find((row) => row.code === code) || fail(`ไม่พบวัตถุดิบ${ref(code)}`);
      if (material.active === false) fail(`วัตถุดิบ ${code} เลิกใช้แล้ว ขอเบิกไม่ได้`);
      if (seen.has(code)) fail(`${code} ซ้ำในใบขอเบิก`);
      seen.add(code);
      return { materialCode: code, qtyKg: kgOf(line.qtyKg, `จำนวนที่ขอเบิกของ ${code}`, { positive: true }), issuedKg: 0, issues: [] };
    });
    const id = nextId(d, "CR", ctx.now, ctx, chemList(d), rowId);
    chemList(d).unshift({ id, kind: "request", status: "open", lines: rows, note: chemText(note ?? "", "หมายเหตุ", 0), reason: "", createdAt: ctx.now, createdBy: ctx.user?.name ?? "" });
    audit(d, ctx, "ขอเบิกเคมีจาก ST", `${id} ${rows.map((row) => `${row.materialCode} ${row.qtyKg} kg`).join(", ")}`.slice(0, 300));
    return id;
  }

  // ยกเลิกใบขอเบิกที่ยังไม่ได้จ่ายเลย (open): กลุ่มวางแผน / RB · reason ไม่บังคับ · จ่ายไปบางส่วนแล้ว = ให้ ST ปิดยอดที่เหลือแทน
  function cancelChemicalRequest(d, { id, reason }, ctx) {
    needRight(ctx, "requestChem");
    const doc = findChem(d, id, "request");
    if (doc.status === "partial" || (doc.lines ?? []).some((line) => Number(line.issuedKg) > 0)) fail(`${doc.id} จ่ายไปแล้วบางส่วน ยกเลิกไม่ได้ ให้ ST ปิดยอดที่เหลือแทน`);
    if (doc.status !== "open") fail(`${doc.id} ${requestStatusText(doc)} ยกเลิกไม่ได้`);
    doc.status = "cancelled";
    doc.reason = chemText(reason ?? "", "เหตุผลที่ยกเลิก", 0);
    doneBy(doc, ctx);
    audit(d, ctx, "ยกเลิกใบขอเบิกเคมี", `${doc.id}${doc.reason ? ` — ${doc.reason}` : ""}`);
    return doc.id;
  }

  // ST จ่ายตามใบขอเบิก: kgs = จำนวนจ่ายครั้งนี้ตามลำดับบรรทัด (ว่าง / 0 = ไม่จ่ายบรรทัดนี้) ไม่เกินยอดคงค้าง อย่างน้อยหนึ่งบรรทัด
  // จัดสรร FEFO จากคลัง ST (ข้ามล็อตกักกัน / หมดอายุ · rules.chemIssuePreview ให้หน้าจอแสดงก่อนยืนยัน) แล้วย้าย qtyKg → rbKg ทันที · ครบทุกบรรทัด = done ไม่ครบ = partial
  function issueChemicals(d, { id, kgs }, ctx) {
    needRight(ctx, "issueChem");
    const R = rules();
    const doc = findChem(d, id, "request");
    if (!R.chemRequestOpen(doc)) fail(`${doc.id} ${requestStatusText(doc)} จ่ายไม่ได้`);
    const list = Array.isArray(kgs) ? kgs : [];
    // ใบเบิกเดิมของคลัง ST ที่ค้างชั่งจองยอดของล็อตไว้ (จ่ายส่วนนั้นให้ RB ไม่ได้)
    const reserved = reservedByOpenRequisitions(d, ctx, "ST");
    const plan = doc.lines.map((line, index) => {
      const raw = list[index];
      if (blankKg(raw)) return null;
      const kg = kgOf(raw, `จำนวนจ่ายของ ${line.materialCode}`);
      if (kg === 0) return null;
      const open = R.chemLineOpenKg(line);
      if (kg > open + 1e-9) fail(`${line.materialCode} จ่ายได้ไม่เกินที่ค้าง ${+open.toFixed(4)} kg`);
      const { picks, shortage } = R.allocateFefo(d.materialLots, line.materialCode, Math.min(kg, open), ctx.now, reserved, "ST");
      if (shortage > 1e-9) fail(`คลัง ST มี ${line.materialCode} พร้อมจ่ายไม่พอ (ขาด ${+shortage.toFixed(4)} kg ไม่นับล็อตกักกันหรือหมดอายุ)`);
      return { line, kg: Math.min(kg, open), picks };
    });
    if (!plan.some(Boolean)) fail("กรุณาระบุจำนวนที่จ่ายอย่างน้อย 1 รายการ");
    const by = ctx.user?.name ?? "";
    for (const item of plan.filter(Boolean)) {
      for (const pick of item.picks) {
        const lot = d.materialLots.find((row) => row.lotNo === pick.lotNo);
        const kg = round6(pick.kg);
        deduct(lot, kg, "ST");
        addKg(lot, kg, "RB");
        item.line.issues = [...(Array.isArray(item.line.issues) ? item.line.issues : []), { lotNo: pick.lotNo, kg, at: ctx.now, by }];
      }
      item.line.issuedKg = round6((Number(item.line.issuedKg) || 0) + item.kg);
    }
    const done = doc.lines.every((line) => (Number(line.issuedKg) || 0) >= (Number(line.qtyKg) || 0));
    doc.status = done ? "done" : "partial";
    if (done) doneBy(doc, ctx);
    audit(d, ctx, "จ่ายเคมีให้ RB", `${doc.id} ${plan.filter(Boolean).map((item) => `${item.line.materialCode} ${+item.kg.toFixed(4)} kg`).join(", ")}${done ? " (ครบ)" : ""}`.slice(0, 300));
    return doc.id;
  }

  // ST ปิดยอดที่เหลือของใบขอเบิก (open / partial) พร้อมเหตุผล 3-300 ตัวอักษร · ไม่ย้ายเคมี
  function closeChemicalRequest(d, { id, reason }, ctx) {
    needRight(ctx, "issueChem");
    const doc = findChem(d, id, "request");
    if (!rules().chemRequestOpen(doc)) fail(`${doc.id} ${requestStatusText(doc)} ปิดยอดไม่ได้`);
    doc.reason = chemText(reason, "เหตุผลที่ปิดยอดที่เหลือ", rules().CHEM_REASON_MIN);
    doc.status = "closed";
    doneBy(doc, ctx);
    audit(d, ctx, "ปิดยอดใบขอเบิกเคมี", `${doc.id} — ${doc.reason}`);
    return doc.id;
  }

  // นับ / ปรับยอดคลัง RB รายล็อต (กลุ่มวางแผนเท่านั้น รวมผู้จัดการแผนก RB): lines [{ lotNo, countedKg }] (ว่างถูกข้าม) ล็อตไม่ซ้ำ · reason 3-300 · note ไม่บังคับ
  // ยอดนับไม่เกินยอดรับเข้า − คลัง ST − ที่คืนระหว่างทาง (rules.rbCountCapKg) · ตั้ง rbKg = ยอดนับ · ใบ CC เสร็จทันที
  function countRbStock(d, { lines, reason, note }, ctx) {
    needRight(ctx, "countRb");
    const R = rules();
    const given = chemLinesOf(lines, "ใบนับ").filter((line) => !blankKg(line?.countedKg));
    if (!given.length) fail("กรุณาระบุยอดนับอย่างน้อย 1 ล็อต");
    const why = chemText(reason, "เหตุผลของการนับ / ปรับยอด", R.CHEM_REASON_MIN);
    const seen = new Set();
    const rows = given.map((line) => {
      const lot = d.materialLots.find((row) => row.lotNo === line.lotNo) || fail(`ไม่พบล็อต${ref(line.lotNo)}`);
      if (seen.has(lot.lotNo)) fail(`ล็อต ${lot.lotNo} ซ้ำในใบนับ`);
      seen.add(lot.lotNo);
      const counted = kgOf(line.countedKg, `ยอดนับของล็อต ${lot.lotNo}`, { digits: 4 });
      const cap = R.rbCountCapKg(d, lot);
      if (counted > cap + 1e-6) fail(`ยอดนับของล็อต ${lot.lotNo} เกินที่ล็อตอยู่นอกคลัง ST ได้ (${+cap.toFixed(4)} kg)`);
      return { lot, counted };
    });
    const id = nextId(d, "CC", ctx.now, ctx, chemList(d), rowId);
    const docLines = rows.map(({ lot, counted }) => {
      const beforeKg = R.lotKg(lot, "RB");
      lot.rbKg = counted;
      return { lotNo: lot.lotNo, materialCode: lot.materialCode, beforeKg, countedKg: counted };
    });
    const doc = { id, kind: "count", status: "done", lines: docLines, note: chemText(note ?? "", "หมายเหตุ", 0), reason: why, createdAt: ctx.now, createdBy: ctx.user?.name ?? "" };
    doneBy(doc, ctx);
    chemList(d).unshift(doc);
    audit(d, ctx, "นับคลังเคมี RB", `${id} ${docLines.length} ล็อต — ${why}`.slice(0, 300));
    return id;
  }

  // RB คืนเคมีที่ไม่ใช้ให้ ST รายล็อต: lines [{ lotNo, kg }] (ว่าง / 0 ถูกข้าม) ไม่เกินยอดคลัง RB ของล็อต · หัก rbKg ทันที ใบ CT รอ ST รับ · note ไม่บังคับ
  function returnChemicals(d, { lines, note }, ctx) {
    needRight(ctx, "requestChem");
    const R = rules();
    const given = chemLinesOf(lines, "ใบคืน").filter((line) => !blankKg(line?.kg) && Number(line.kg) !== 0);
    if (!given.length) fail("กรุณาระบุล็อตและจำนวนที่คืนอย่างน้อย 1 รายการ");
    const seen = new Set();
    const rows = given.map((line) => {
      const lot = d.materialLots.find((row) => row.lotNo === line.lotNo) || fail(`ไม่พบล็อต${ref(line.lotNo)}`);
      if (seen.has(lot.lotNo)) fail(`ล็อต ${lot.lotNo} ซ้ำในใบคืน`);
      seen.add(lot.lotNo);
      const have = R.lotKg(lot, "RB");
      // คืนทั้งหมดของล็อต: ค่าที่กรอกห่างจากยอดคลัง RB ไม่ถึง 0.0001 ส่งเป็นยอดเต็ม (ไม่เหลือเศษทศนิยม)
      const kg = Math.abs(Number(line.kg) - have) < 1e-4 ? have : kgOf(line.kg, `จำนวนคืนของล็อต ${lot.lotNo}`, { positive: true, digits: 4 });
      if (kg > have + 1e-9) fail(`ล็อต ${lot.lotNo} คืนได้ไม่เกินยอดในคลัง RB ${+have.toFixed(4)} kg`);
      return { lot, kg };
    });
    const id = nextId(d, "CT", ctx.now, ctx, chemList(d), rowId);
    for (const { lot, kg } of rows) deduct(lot, kg, "RB");
    chemList(d).unshift({
      id, kind: "return", status: "pending", lines: rows.map(({ lot, kg }) => ({ lotNo: lot.lotNo, materialCode: lot.materialCode, kg, receivedKg: null })),
      note: chemText(note ?? "", "หมายเหตุ", 0), reason: "", createdAt: ctx.now, createdBy: ctx.user?.name ?? "",
    });
    audit(d, ctx, "คืนเคมีให้ ST", `${id} ${rows.map(({ lot, kg }) => `${lot.lotNo} ${+kg.toFixed(4)} kg`).join(", ")}`.slice(0, 300));
    return id;
  }

  // ST รับเคมีคืนทั้งใบตามยอดที่ RB ส่ง (ไม่มีรับบางส่วน) เข้าคลัง ST ของล็อตเดิม
  function receiveChemicalReturn(d, { id }, ctx) {
    needRight(ctx, "issueChem");
    const doc = findChem(d, id, "return");
    if (doc.status !== "pending") fail(`${doc.id} ${doc.status === "received" ? "รับคืนแล้ว" : "ถูกปฏิเสธแล้ว"} รับคืนไม่ได้`);
    for (const line of doc.lines) {
      addKg(d.materialLots.find((row) => row.lotNo === line.lotNo) || fail(`ไม่พบล็อต ${line.lotNo}`), Number(line.kg) || 0, "ST");
      line.receivedKg = line.kg;
    }
    doc.status = "received";
    doneBy(doc, ctx);
    audit(d, ctx, "รับเคมีคืนจาก RB", doc.id);
    return doc.id;
  }

  // ST ปฏิเสธใบคืนพร้อมเหตุผล 3-300 ตัวอักษร: ยอดกลับเข้าคลัง RB ของล็อตเดิม
  function rejectChemicalReturn(d, { id, reason }, ctx) {
    needRight(ctx, "issueChem");
    const doc = findChem(d, id, "return");
    if (doc.status !== "pending") fail(`${doc.id} ${doc.status === "received" ? "รับคืนแล้ว" : "ถูกปฏิเสธแล้ว"} ปฏิเสธไม่ได้`);
    doc.reason = chemText(reason, "เหตุผลที่ไม่รับคืน", rules().CHEM_REASON_MIN);
    for (const line of doc.lines) addKg(d.materialLots.find((row) => row.lotNo === line.lotNo) || fail(`ไม่พบล็อต ${line.lotNo}`), Number(line.kg) || 0, "RB");
    doc.status = "rejected";
    doneBy(doc, ctx);
    audit(d, ctx, "ไม่รับเคมีคืน (กลับคลัง RB)", `${doc.id} — ${doc.reason}`);
    return doc.id;
  }

  const blankInput = (value) => value === undefined || value === null || String(value).trim() === "";
  // ใบมาตรฐานของล็อตใหม่หนึ่งขั้น ({ id, rev, spec } หรือ null = ยังไม่มีใบ) · เหลือหลายสีต้องเลือกสีก่อน (จำไว้กับใบสั่งผลิต: โหมดฐานข้อมูลเซิร์ฟเวอร์เป็นคนจำ)
  // used = std ที่ยางนี้ใช้มาแล้ว (ฉีด = ชุดผสมต้นทาง · Oven = ล็อตฉีดต้นทาง · HCM = ขั้น Oven ในล็อตเดียวกัน): ใช้สีเดิม = ไม่ทับสีที่ล็อตอื่นแก้ไว้แล้ว
  function takeSheet(d, order, pickId, ctx, used) {
    const R = rules();
    const { sheet, choices, needColor } = R.standardFor(d, order, pickId);
    if (needColor) fail(R.STD_COLOR_TEXT);
    const before = (d.standards ?? []).find((row) => row.id === used?.id);
    if (!ctx.remote && choices.length > 1 && !(order.stdColor && before && R.nameKey(before.color) === R.nameKey(sheet.color))) order.stdColor = sheet.color;
    return sheet;
  }
  const takeStandard = (d, order, part, pickId, ctx, used) => rules().standardRef(d, order, part, takeSheet(d, order, pickId, ctx, used)?.id);
  const lotStd = (d, lotId) => d.lots.find((row) => row.id === lotId)?.params?.std;
  // ขั้นที่ 3 (ใส่เคมีขั้น 3 ก่อนฉีด) บันทึกพร้อมการฉีด: ต้องบันทึก = rules.step3Due · ค่าที่ใบมีตัวเลขต้องกรอก · บันทึกไว้ ไม่กักล็อต (ตรงกับ private.rf_step3_values)
  const STEP3_METHOD_MAX = 60;
  function step3Fields(raw, want) {
    const { step3Asks } = rules();
    const method = String(raw?.method ?? "").trim().slice(0, STEP3_METHOD_MAX);
    if (!method) fail("กรุณาเลือกวิธีใส่เคมีขั้นที่ 3");
    const out = { added: true, method };
    for (const [key, label, max] of [["temp", "อุณหภูมิ", 1000], ["min", "เวลา", 1440]]) {
      if (blankInput(raw?.[key])) { if (step3Asks(want?.[key])) fail(`กรุณาระบุ${label}ขั้นที่ 3`); continue; }
      out[key] = num(raw[key], `${label}ขั้นที่ 3`);
      if (out[key] < 0 || out[key] > max || (key === "min" && out[key] === 0)) fail(`${label}ขั้นที่ 3 ต้อง${key === "min" ? "มากกว่า 0 และ" : ""}ไม่เกิน ${max.toLocaleString("en-US")}`);
    }
    return out;
  }
  function takeStep3(d, p, lotId, std) {
    const sheet = std ? (d.standards ?? []).find((row) => row.id === std.id) : null;
    if (!rules().step3Due(d, lotId, sheet)) return null;
    if (p.step3?.added !== true) fail("กรุณายืนยันว่าใส่เคมีขั้นที่ 3 แล้ว");
    return step3Fields(p.step3, std?.spec?.step3);
  }
  // ค่าที่วัดของล็อตฉีด: ค่าที่ใบมาตรฐานมีต้องกรอก · ค่าอื่นกรอกหรือเว้นก็ได้ (เว้น = ไม่มีช่องนั้นใน params)
  function extrusionMeasures(p, spec) {
    const { STD_RAW, SPECS } = rules();
    const out = {};
    for (const [key, label] of [["rpm", "รอบเครื่อง"], ...STD_RAW.map((field) => [field.param, field.name]), ["weightPerM", SPECS.extrusion.weightPerM.label]]) {
      if (blankInput(p[key])) {
        if (spec?.[key]) fail(`กรุณาระบุ${label} (ใบมาตรฐานกำหนดค่านี้)`);
        continue;
      }
      out[key] = num(p[key], label);
      if (out[key] < 0) fail(`${label}ต้องไม่ติดลบ`);
    }
    return out;
  }
  // มิติของล็อตฉีดที่บันทึกก่อนมีใบมาตรฐาน (แก้ไขเท่านั้น): สูตรกำหนดสเปกค่าใด ค่านั้นต้องกรอก · ไม่กำหนด = กรอกหรือเว้นก็ได้
  function extrusionDims(p, spec, order) {
    const { EXTRUSION_KEYS, SPECS } = rules();
    const out = {};
    for (const key of EXTRUSION_KEYS) {
      if (blankInput(p[key])) {
        if (spec[key]) fail(`กรุณาระบุ${SPECS.extrusion[key].label} (สูตร ${order?.recipeId ?? ""} กำหนดสเปกค่านี้)`);
        continue;
      }
      out[key] = num(p[key], SPECS.extrusion[key].label);
    }
    return out;
  }

  function extrudeOne(d, p, ctx) {
    const { SPECS, standardHoldReasons } = rules();
    const useKg = num(p.useKg, "น้ำหนักยางที่ใช้");
    const reworkKg = Number(p.reworkKg) || 0;
    const pct = (reworkKg / (useKg + reworkKg)) * 100;
    if (pct > SPECS.extrusion.reworkMaxPct) fail(`สัดส่วนยางหมุนเวียน ${pct.toFixed(1)}% เกิน ${SPECS.extrusion.reworkMaxPct}%`);
    const { orderId, source } = takeSource(d, p, "extrusion", useKg, ctx);
    // หัวดายไม่ถามแล้ว (เจ้าของ 2026-12-25) · ส่งมาก็ยังรับและนับรอบ
    const die = p.dieId ? find(d.molds, p.dieId, "หัวดาย") : null;
    const order = d.orders.find((row) => row.id === orderId);
    // รอบเครื่องและขนาดยางดิบตามใบมาตรฐาน: บังคับเฉพาะค่าที่ใบมี · กักเฉพาะขนาดที่มีค่าเผื่อ รอบเครื่องไม่กัก · ไม่มีใบ = กรอกได้ ไม่บังคับ ไม่กัก (ตรงกับ private.rf_lot_values)
    const std = takeStandard(d, order, "extrusion", p.stdId, ctx, lotStd(d, source.lotId));
    const step3 = takeStep3(d, p, source.lotId, std);
    const params = { ...extrusionMeasures(p, std?.spec), step3, reworkKg, reworkPct: +pct.toFixed(2), useKg, std };
    const good = num(p.goodQty, "ปริมาณงานดี");
    const reasons = standardHoldReasons("extrusion", params, std?.spec);
    const lot = newLot(d, "extrusion", "EX", {
      orderId, uom: order?.uom || "m", machine: p.machine || rules().MACHINES.extrusion[0], shift: p.shift, ...(die ? { dieId: die.id } : {}),
      sources: [source],
      params, goodQty: good, scrapQty: Number(p.scrapQty) || 0, scrapReason: p.scrapReason || "",
      qc: reasons.length ? "hold" : "pass", holdReasons: reasons,
    }, ctx, p.newId);
    if (die) addShots(die, good);
    audit(d, ctx, "บันทึกการฉีด", `${lot.id} ${good} ${lot.uom}${reasons.length ? " (QC Hold อัตโนมัติ)" : ""}`);
    return lot.id;
  }

  const recordExtrusionRows = eachRow(extrudeOne);
  function recordExtrusion(d, p, ctx) { needRight(ctx, "station"); return recordExtrusionRows(d, p, ctx); }

  const addShots = (mold, shots) => { mold.usageSinceClean += shots; mold.totalUsage += shots; };
  // แม่พิมพ์ / สายอบไม่ถามแล้ว (เจ้าของ 2026-12-25): ไม่ระบุ = ชื่อเครื่องของขั้นอบ ไม่นับรอบ · ส่งมาก็ยังรับและนับรอบ
  const cureTool = (d, id, method) => { const mold = id ? find(d.molds, id, "แม่พิมพ์/สายอบ") : null; return { mold, at: mold ? { moldId: mold.id } : {}, machine: mold?.name ?? rules().MACHINES[method][0] }; };
  // ค่า 4 ตู้ของ HCM: อุณหภูมิและความเร็วสายพานครบทุกตู้
  const cabinetValues = (rows) => rules().HCM_CABINETS.map((n) => ({
    temp: num(rows?.[n - 1]?.temp, `อุณหภูมิ HCM ตู้ ${n}`), speed: num(rows?.[n - 1]?.speed, `ความเร็วสายพาน HCM ตู้ ${n}`),
  }));
  // ขั้นอบหนึ่งขั้นที่เก็บกับล็อต: Oven = อุณหภูมิ + เวลา (auto = ช่องที่ระบบเติมจากใบและไม่ได้แก้) · HCM = 4 ตู้
  function cureStep(d, order, method, p, ctx, used) {
    const R = rules();
    const std = takeStandard(d, order, method, p.stdId, ctx, used);
    if (method === "hcm") return { method, cabinets: cabinetValues(p.cabinets), std };
    const values = Object.fromEntries(R.cureKeys(method).map((key) => [key, num(p[key], R.cureField(method, key).label)]));
    const targets = Object.fromEntries(Object.entries(std?.spec ?? {}).map(([key, pair]) => [key, pair.target]));
    return { method, ...values, ...autoKeys(p.auto, values, targets, R.cureKeys(method)), std };
  }
  // เส้นทางอบมาจากใบมาตรฐาน (ใบมี HCM = Oven ต่อด้วย HCM · ไม่มี = Oven) · ยังไม่มีใบ = ผู้บันทึกเลือก Oven, HCM หรือ Oven ต่อด้วย HCM (p.route)
  // Oven ต่อด้วย HCM: Oven สร้างล็อต (inProgress ยังไม่มียอด นำเข้าทั้งยอด) → HCM (p.openLot) บันทึกในล็อตเดิม งานดีและของเสียครั้งเดียว
  function cureOne(d, p, ctx) {
    const R = rules();
    if (p.openLot) {
      const lot = find(d.lots, p.openLot, "ล็อต");
      if (!R.inProgress(lot) || R.isCancelled(lot) || R.cureStepsOf(lot).length !== 1) stepTaken();
      needOrderOpen(d, lot.orderId, ctx);
      const order = d.orders.find((row) => row.id === lot.orderId);
      const { mold, at, machine } = cureTool(d, p.moldId, "hcm");
      const values = cureStep(d, order, "hcm", p, ctx, R.cureStepsOf(lot)[0].std);
      const good = num(p.goodQty, "ปริมาณงานดี");
      const scrap = Number(p.scrapQty) || 0;
      if (good + scrap > (Number(lot.sources?.[0]?.qty) || 0) + 1e-9) fail("งานดี + ของเสีย ต้องไม่เกินปริมาณที่นำเข้าอบ");
      const step = { ...values, ...at, at: ctx.now, by: ctx.user?.name ?? "", shift: p.shift ?? "" };
      const reasons = [...(lot.holdReasons ?? []).filter((text) => !String(text).startsWith("เปิด ")), ...R.cureStepReasons([step])];
      Object.assign(lot, { params: { ...lot.params, steps: [...lot.params.steps, step] }, ...at, machine, shift: p.shift, goodQty: good, scrapQty: scrap, scrapReason: p.scrapReason || "" });
      finishLot(d, lot, reasons);
      if (mold) addShots(mold, Math.ceil((good + scrap) / (mold.perCycle || 1)));
      audit(d, ctx, "บันทึกการอบ", `${lot.id} HCM ${good} ${lot.uom}${lot.qc === "hold" ? " (QC Hold อัตโนมัติ)" : ""}`);
      return lot.id;
    }
    const useQty = num(p.useQty, "ปริมาณที่นำเข้าอบ");
    const { orderId, source } = takeSource(d, p, "curing", useQty, ctx);
    const order = d.orders.find((row) => row.id === orderId);
    if (R.standardFor(d, order, p.stdId).needColor) fail(R.STD_COLOR_TEXT);
    const sheetRoute = R.cureRouteFor(d, order, p.stdId);
    const route = sheetRoute ?? R.cureRouteOf(p.route || p.method) ?? fail(R.CURE_METHOD_REQUIRED_TEXT);
    if (sheetRoute && p.route && p.route !== route.id) fail(`ใบมาตรฐานของยางนี้กำหนดให้อบ ${route.label}`);
    const { mold, at, machine } = cureTool(d, p.moldId, route.steps[0]);
    const params = cureStep(d, order, route.steps[0], p, ctx, lotStd(d, source.lotId));
    const base = { orderId, uom: order?.uom || "m", shift: p.shift, ...at, machine, sources: [source] };
    if (route.steps.length > 1) {
      const step = { ...params, ...at, at: ctx.now, by: ctx.user?.name ?? "", shift: p.shift ?? "" };
      const lot = newLot(d, "curing", "CU", {
        ...base, params: { route: route.id, steps: [step] }, goodQty: 0, scrapQty: 0, scrapReason: "", qc: null, inProgress: true, holdReasons: R.cureStepReasons([step]),
      }, ctx, p.newId);
      if (mold) addShots(mold, Math.ceil(useQty / (mold.perCycle || 1)));
      audit(d, ctx, "บันทึกการอบ", `${lot.id} Oven ${useQty} ${lot.uom}`);
      return lot.id;
    }
    const good = num(p.goodQty, "ปริมาณงานดี");
    const scrap = Number(p.scrapQty) || 0;
    if (good + scrap > useQty + 1e-9) fail("งานดี + ของเสีย ต้องไม่เกินปริมาณที่นำเข้าอบ");
    // ไม่มีใบมาตรฐาน หรือใบยังไม่มีค่าเผื่อ = ไม่กักอัตโนมัติ
    const reasons = R.cureHoldReasons(params);
    const lot = newLot(d, "curing", "CU", {
      ...base, params, goodQty: good, scrapQty: scrap, scrapReason: p.scrapReason || "", qc: reasons.length ? "hold" : "pass", holdReasons: reasons,
    }, ctx, p.newId);
    if (mold) addShots(mold, Math.ceil((good + scrap) / (mold.perCycle || 1)));
    audit(d, ctx, "บันทึกการอบ", `${lot.id} ${good} ${lot.uom}${reasons.length ? " (QC Hold อัตโนมัติ)" : ""}`);
    return lot.id;
  }
  const recordCuringRows = eachRow(cureOne);
  function recordCuring(d, p, ctx) { needRight(ctx, "station"); return recordCuringRows(d, p, ctx); }

  // ปลายทางของล็อตตกแต่งที่ผ่าน (rf_lots.destination ของ 20261207010000)
  const FINISH_DESTINATIONS = Object.freeze(["sr", "customer"]);

  function finishOne(d, p, ctx) {
    const useQty = num(p.useQty, "ปริมาณที่รับเข้าตกแต่ง");
    const { orderId, source } = takeSource(d, p, "finishing", useQty, ctx);
    const passed = num(p.passedQty, "จำนวนผ่าน QC");
    const scrap = Number(p.scrapQty) || 0;
    const order = find(d.orders, orderId, "ใบสั่งผลิต");
    const result = p.qcResult || "pass";
    // ปลายทางของงานที่ผ่าน (ตรงกับ rf_save_lots ของ 20261207010000): sr = คลังยางเส้นยาว (เฉพาะ WO ที่มาจากงาน RB ของ BOM) · customer = ส่งมอบให้ลูกค้าผ่านคลังสินค้าสำเร็จรูป (WH)
    // ไม่ระบุ = WO ที่ผูกงานไป sr · WO ที่ไม่ผูกงานไป customer เสมอ (หน้าฟอร์มให้ WO ที่ผูกงานเลือกเอง) · งานที่กักรอ QC ยังไม่มีปลายทาง
    const linked = Boolean(order.sourceJobId);
    let destination = String(p.destination ?? "").trim() || null;
    // WO ที่ยกเลิกพร้อมใบ (ฝ่ายวางแผนเลือกหยุด): ผลที่ผ่านไปคลังยางเส้นยาว (SR) เท่านั้น เป็นสต็อกกลาง · ส่งมอบให้ลูกค้าไม่ได้ (ตรงกับ rf_save_lots: RF_INVALID_LOT)
    if (order.status === "cancelled" && destination && destination !== "sr") fail("ใบสั่งผลิตนี้ถูกยกเลิกแล้ว ส่งมอบให้ลูกค้าไม่ได้ ยางเส้นยาวเข้าคลังยางเส้นยาว (SR) เป็นสต็อกกลางเท่านั้น");
    if (result === "pass") {
      destination = destination ?? (linked ? "sr" : "customer");
      if (!FINISH_DESTINATIONS.includes(destination)) fail("ปลายทางของงานที่ผ่านไม่ถูกต้อง");
      if (destination === "sr" && !linked) fail("ใบสั่งผลิตนี้ไม่ได้มาจากงาน BOM ส่งเข้าคลังยางเส้นยาว (SR) ไม่ได้ ให้ส่งมอบให้ลูกค้าผ่านคลังสินค้าสำเร็จรูป (WH)");
    } else if (destination) {
      fail("งานที่กักรอ QC ยังไม่มีปลายทาง");
    }
    // กล่องเกิดเมื่อของไปหาลูกค้า (WO ที่ไม่ผูกงานทุกผล หรือ WO ที่ผูกงานที่เลือกส่งมอบให้ลูกค้า): จำนวนต่อกล่องบังคับ · ยางเส้นยาวที่ไป SR และล็อตกักของ WO ที่ผูกงานไม่มีกล่อง
    const boxed = !linked || destination === "customer";
    const perBox = !boxed && String(p.perBox ?? "").trim() === "" ? null : num(p.perBox, "จำนวนต่อกล่อง");
    if (perBox !== null && perBox <= 0) fail("จำนวนต่อกล่องต้องมากกว่า 0");
    if (passed + scrap > useQty + 1e-9) fail("งานผ่าน + ของเสีย ต้องไม่เกินปริมาณที่รับเข้า");
    const lot = newLot(d, "finishing", "FN", {
      orderId, uom: order.uom, shift: p.shift, grade: p.grade || "A",
      sources: [source],
      params: perBox === null ? {} : { perBox }, goodQty: passed, scrapQty: scrap, scrapReason: p.scrapReason || "",
      qc: result, holdReasons: result === "pass" ? [] : ["ผลตรวจตกแต่งไม่ผ่าน/รอตัดสิน"], destination, whCredit: null,
    }, ctx, p.newId);
    // กล่อง: ผ่าน = รอคลังสินค้าสำเร็จรูป (WH) รับเข้า (pending_wh) · กัก = hold · ติดลูกค้าและเลข PO / PI ของใบสั่งผลิตไว้กับกล่อง (WH ส่งมอบให้ลูกค้ารายนั้น)
    let left = boxed ? passed : 0;
    let i = 0;
    while (left > 1e-9) {
      const qty = Math.min(perBox, left);
      i += 1;
      d.fgBoxes.unshift({
        id: `${lot.id.replace("FN", "BOX")}-${String(i).padStart(3, "0")}`, lotId: lot.id, orderId: order.id,
        recipeId: order.recipeId, productCode: order.productCode, qty: +qty.toFixed(3), uom: order.uom, grade: lot.grade,
        status: result === "pass" ? "pending_wh" : "hold", createdAt: ctx.now, customer: order.customer ?? "", customerPo: order.customerPo ?? "", moves: [],
      });
      left -= qty;
    }
    lot.boxes = i;
    lot.countedToOrder = result === "pass";
    if (result === "pass") addProduced(d, order.id, passed, ctx);
    const where = destination === "sr" ? `คลังยางเส้นยาว (SR) ของงาน ${order.sourceJobId}`
      : destination === "customer" ? `${i} กล่อง รอคลังสินค้าสำเร็จรูป (WH) รับเข้า` : `${i} กล่อง กักรอ QC`;
    audit(d, ctx, "บันทึกการตกแต่ง/บรรจุ", `${lot.id} ${passed} ${order.uom} → ${where}`);
    return lot.id;
  }

  const recordFinishingRows = eachRow(finishOne);
  function recordFinishing(d, p, ctx) { needRight(ctx, "station"); return recordFinishingRows(d, p, ctx); }

  // ยอดผลิตเข้าใบ: เพิ่มได้อย่างเดียว (ใบที่ปิดแล้วก็เพิ่มได้ ผลิตเกิน / ปล่อยของช้า) ฐานข้อมูลปฏิเสธการลดยอด และการเพิ่มยอดของใบที่ยังไม่ปล่อยผลิตหรือถูกยกเลิก
  // โหมดฐานข้อมูล: QA เพิ่มยอดผ่านการบันทึกผลตรวจ (addQcRecord) ได้อย่างเดียว ปิดใบเองไม่ได้ (เปลี่ยนสถานะเป็นสิทธิ์ของฝ่ายวางแผนและพนักงาน RB)
  function addProduced(d, orderId, qty, ctx) {
    const order = d.orders.find((row) => row.id === orderId);
    if (!order) return;
    const add = Number(qty);
    if (!(add > 0)) return;
    // ฐานข้อมูลรับยอดเฉพาะใบ in_progress / on_hold / completed (ใบ released ต้องเริ่มงานก่อน)
    if (ctx.remote && (["planned", "released"].includes(order.status) || (order.status === "cancelled" && !maySalesStopped(ctx, order)))) fail(`ใบสั่งผลิต ${order.id} ${order.status === "planned" ? "ยังไม่ได้ปล่อยผลิต" : order.status === "released" ? "ยังไม่ได้เริ่มงาน" : "ถูกยกเลิกแล้ว"} บันทึกยอดผลิตเข้าใบไม่ได้`);
    order.producedQty = +(order.producedQty + add).toFixed(3);
    const mayClose = !ctx.remote || Boolean(ctx.user?.planner || ctx.user?.rb);
    if (mayClose && order.producedQty >= order.targetQty && order.status === "in_progress") {
      order.status = "completed";
      audit(d, ctx, "ปิดใบสั่งผลิต (ครบจำนวน)", order.id);
    }
  }

  // ---------- กล่องสินค้า: คลังสินค้าสำเร็จรูป (WH) รับเข้า ส่งมอบให้ลูกค้า และย้อน (20261207010000) ----------
  // ทาง: pending_wh (รอ WH รับ) → in_stock (รับเข้า ทั้งล็อต) → shipped (ส่งมอบ รายกล่อง) · ย้อนรับเข้า in_stock → pending_wh (ทั้งล็อต ไม่มีกล่องที่ส่งแล้ว / กัก)
  // ย้อนส่งมอบ shipped → in_stock (รายกล่อง) · ย้อนต้องมีเหตุผล 3-300 ตัวอักษร (ฐานข้อมูลอ่านจากรายการท้ายของ moves ที่ส่งไป) · ทุกการเปลี่ยนต่อท้าย moves
  // ฐานข้อมูลนับยอดเข้างาน RB ของใบเมื่อรับล็อต customer ของ WO ที่ผูกงาน และถอนยอดเมื่อย้อนรับเข้า (หน้าจอไม่แตะงาน BOM: ส่วนต่างของ BOM มาเอง)
  const BOX_REASON_MIN = 3;
  const BOX_REASON_MAX = 300;
  const boxMove = (kind, note, ctx) => ({ kind, at: ctx.now, by: ctx.user?.name ?? "", note });
  function boxReason(value) {
    const note = String(value ?? "").trim();
    if (note.length < BOX_REASON_MIN) fail(`กรุณาระบุเหตุผลอย่างน้อย ${BOX_REASON_MIN} ตัวอักษร`);
    if (note.length > BOX_REASON_MAX) fail(`เหตุผลยาวได้ไม่เกิน ${BOX_REASON_MAX} ตัวอักษร`);
    return note;
  }

  // รับกล่องของล็อตเข้าคลังสินค้าสำเร็จรูปทีเดียวทั้งล็อต (ทุกกล่องที่รอ WH รับ) ไม่มีตำแหน่งจัดเก็บ
  function receiveBoxes(d, { lotId }, ctx) {
    needRight(ctx, "receiveBoxes");
    const lot = find(d.lots, lotId, "ล็อต");
    const boxes = d.fgBoxes.filter((box) => box.lotId === lot.id && box.status === "pending_wh");
    if (!boxes.length) fail(`ล็อต ${lot.id} ไม่มีกล่องที่รอคลังสินค้าสำเร็จรูป (WH) รับเข้า`);
    boxes.forEach((box) => {
      box.status = "in_stock";
      box.receivedAt = ctx.now;
      box.receivedBy = ctx.user?.name ?? "";
      box.moves = [...(box.moves ?? []), boxMove("receive", "", ctx)];
    });
    audit(d, ctx, "รับกล่องเข้าคลังสินค้าสำเร็จรูป (WH)", `${lot.id} ${boxes.length} กล่อง`);
    return lot.id;
  }

  function shipBoxes(d, { ids }, ctx) {
    needRight(ctx, "shipBoxes");
    if (!Array.isArray(ids) || !ids.length) fail("กรุณาเลือกกล่องที่จะส่งมอบ");
    ids.forEach((id) => {
      const box = find(d.fgBoxes, id, "กล่อง");
      if (box.status !== "in_stock") fail(`กล่อง ${id} ไม่พร้อมส่ง${box.status === "pending_wh" ? " (รอคลังสินค้าสำเร็จรูปรับเข้าก่อน)" : ""}`);
      box.status = "shipped";
      box.shippedAt = ctx.now;
      box.shippedBy = ctx.user?.name;
      box.moves = [...(box.moves ?? []), boxMove("ship", "", ctx)];
    });
    audit(d, ctx, "ส่งมอบสินค้า", `${ids.length} กล่อง`);
  }

  // ย้อนการรับเข้าทั้งล็อต (รับผิดล็อต): กล่องกลับไปรอ WH รับ · ล็อตที่มีกล่องส่งมอบแล้วหรือถูกกักย้อนไม่ได้ (ย้อนส่งมอบ / รอ QA ก่อน)
  function reverseBoxReceipt(d, { lotId, note }, ctx) {
    needRight(ctx, "reverseBoxes");
    const reason = boxReason(note);
    const lot = find(d.lots, lotId, "ล็อต");
    const boxes = d.fgBoxes.filter((box) => box.lotId === lot.id);
    if (boxes.some((box) => box.status === "shipped" || box.status === "hold")) {
      fail(`ล็อต ${lot.id} มีกล่องที่ส่งมอบแล้วหรือถูกกักรอ QC ย้อนการรับเข้าไม่ได้ (ย้อนการส่งมอบกล่องนั้นก่อน)`);
    }
    const inStock = boxes.filter((box) => box.status === "in_stock");
    if (!inStock.length) fail(`ล็อต ${lot.id} ไม่มีกล่องที่รับเข้าคลังแล้ว`);
    inStock.forEach((box) => {
      box.status = "pending_wh";
      delete box.receivedAt;
      delete box.receivedBy;
      box.moves = [...(box.moves ?? []), boxMove("unreceive", reason, ctx)];
    });
    audit(d, ctx, "ย้อนการรับกล่องเข้าคลังสินค้าสำเร็จรูป (WH)", `${lot.id} ${inStock.length} กล่อง: ${reason}`);
    return lot.id;
  }

  // ย้อนการส่งมอบรายกล่อง (ส่งผิด / ลูกค้าคืน): กล่องกลับเข้าคลัง
  function reverseBoxShip(d, { ids, note }, ctx) {
    needRight(ctx, "reverseBoxes");
    const reason = boxReason(note);
    if (!Array.isArray(ids) || !ids.length) fail("กรุณาเลือกกล่องที่จะย้อนการส่งมอบ");
    ids.forEach((id) => {
      const box = find(d.fgBoxes, id, "กล่อง");
      if (box.status !== "shipped") fail(`กล่อง ${id} ยังไม่ได้ส่งมอบ`);
      box.status = "in_stock";
      delete box.shippedAt;
      delete box.shippedBy;
      box.moves = [...(box.moves ?? []), boxMove("unship", reason, ctx)];
    });
    audit(d, ctx, "ย้อนการส่งมอบสินค้า", `${ids.length} กล่อง: ${reason}`);
  }

  // ---------- ส่งมอบ WIP (Gatekeeper) ----------

  function transferableQty(lot, now) {
    const { NEXT_STAGE } = rules();
    if (lot.qc !== "pass" || rules().isCancelled(lot) || rules().inProgress(lot)) return 0;
    if (lot.stage === "mixing" && lot.readyAt > now) return 0;
    if (!NEXT_STAGE[lot.stage]) return 0;
    return Math.max(0, +(lot.goodQty - lot.transferredQty).toFixed(3));
  }

  function createTransfer(d, { lotId, qty, note }, ctx) {
    needRight(ctx, "sendTransfer");
    // 20270309010000: ฐานข้อมูลปฏิเสธใบใหม่ (RF_TRANSFER_CLOSED) · โหมดสาธิตยังสร้างได้เพื่อเป็นข้อมูลเก่าของชุดสาธิต
    if (ctx.remote) fail(TRANSFER_CLOSED_TEXT);
    const { NEXT_STAGE } = rules();
    const lot = find(d.lots, lotId, "ล็อต");
    if (rules().isCancelled(lot)) fail(`ล็อต ${lot.id} ถูกยกเลิกแล้ว ส่งต่อไม่ได้`);
    if (!NEXT_STAGE[lot.stage]) fail("ล็อตนี้เป็นขั้นตอนสุดท้ายแล้ว");
    if (lot.qc !== "pass") fail("ด่านรับมอบ: ล็อตยังไม่ผ่าน QC ส่งต่อไม่ได้");
    if (lot.stage === "mixing" && lot.readyAt > ctx.now) fail("ด่านรับมอบ: ยางยังตากไม่ครบเวลา");
    const q = num(qty, "ปริมาณส่งมอบ");
    const available = transferableQty(lot, ctx.now);
    if (q <= 0 || q > available + 1e-9) fail(`ปริมาณส่งมอบต้องอยู่ระหว่าง 0–${available}`);
    lot.transferredQty = +(lot.transferredQty + q).toFixed(3);
    const id = nextId(d, "TR", ctx.now, ctx, d.transfers, rowId);
    d.transfers.unshift({
      id, lotId, orderId: lot.orderId, from: lot.stage, to: NEXT_STAGE[lot.stage], uom: lot.uom,
      qtySent: q, qtyReceived: null, remaining: 0, condition: null, note: note || "",
      status: "in_transit", createdAt: ctx.now, createdBy: ctx.user?.name,
    });
    audit(d, ctx, "ส่งมอบ WIP", `${id} ${lotId} ${q} ${lot.uom}`);
    return id;
  }

  // รับมอบ WIP ระหว่างสถานีไม่แตะงาน BOM (ฐานข้อมูลป้อนผลผลิตกลับงาน BOM เฉพาะเมื่อล็อตตกแต่งที่ QC ผ่านนับเข้าใบสั่งผลิต) หน้าจอไม่แตะงาน BOM
  function receiveTransfer(d, { id, qtyReceived, condition }, ctx) {
    needRight(ctx, "receiveTransfer");
    const transfer = find(d.transfers, id, "ใบส่งมอบ");
    if (transfer.status !== "in_transit") fail("ใบส่งมอบนี้รับไปแล้ว");
    const q = num(qtyReceived, "จำนวนที่รับจริง");
    if (q < 0 || q > transfer.qtySent * 1.02) fail("จำนวนรับจริงต้องไม่เกินจำนวนที่ส่ง (+2%)");
    transfer.qtyReceived = q;
    transfer.remaining = q;
    transfer.condition = condition || "ok";
    transfer.status = "received";
    transfer.receivedAt = ctx.now;
    transfer.receivedBy = ctx.user?.name;
    audit(d, ctx, "รับมอบ WIP", `${id} รับ ${q}/${transfer.qtySent} ${transfer.uom}`);
  }

  // ---------- แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (RubberFlow batch 1 · เจ้าของสั่ง 2026-11-30) ----------
  // เฉพาะหัวหน้า RB (user.rbHead = private.rf_is_rb_head: ผู้จัดการ / ผู้ช่วยผู้จัดการแผนก RB ผู้บริหารโรงงาน admin) · เหตุผล 3-300 ตัวอักษร · ระเบียนที่ปลายทางใช้อยู่ยกเลิกไม่ได้ (ยกเลิกปลายทางก่อน ไม่ลามต่อ)
  // แก้ตัวเลขในระเบียนเดิม (ประวัติการแก้ต่อท้าย corrections) · ยกเลิก = cancelled { at, by, reason } (ใบส่งมอบ / ใบเบิก status cancelled ด้วย)
  // โหมดฐานข้อมูล: แถวหลักของคำสั่งมีเครื่องหมาย correction / cancel { reason } หนึ่งแถว (store ลบเครื่องหมายออกจากข้อมูลบนจอหลังส่ง) · ฐานข้อมูลคำนวณผลข้างเคียงทุกอย่างเองอีกครั้ง
  // ตัวเลขที่ตรงนี้คำนวณ (คงเหลือของใบส่งมอบ ยอดส่งต่อของล็อต ใบเบิกกลับเป็น issued เคมีคืนล็อตเดิม ยอดผลิตของ WO กล่อง ตัวนับแม่พิมพ์) ให้หน้าจอเห็นทันที
  function needFix(ctx) {
    if (!ctx.remote) return;
    if (!ctx.user) fail("ไม่พบบัญชีผู้ใช้ทดสอบ");
    if (!ctx.user.rbHead) fail(rules().FIX_FORBIDDEN_TEXT);
  }
  function fixReason(value) {
    const { FIX_REASON_MIN, FIX_REASON_MAX } = rules();
    const text = typeof value === "string" ? value.trim() : "";
    if (text.length < FIX_REASON_MIN) fail(`กรุณาระบุเหตุผล (อย่างน้อย ${FIX_REASON_MIN} ตัวอักษร)`);
    if (text.length > FIX_REASON_MAX) fail(`เหตุผลยาวเกิน ${FIX_REASON_MAX} ตัวอักษร`);
    return text;
  }
  const differs = (a, b) => !(a === b || ((a ?? null) === null && (b ?? null) === null) || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9));
  const round3x = (value) => Math.round(Number(value) * 1000) / 1000;
  const clonePlain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const failDownstream = (blocker) => fail(rules().downstreamText(blocker.kind, blocker.doc));
  const fixer = (ctx) => ctx.user?.name ?? "";
  // เหตุผลกักอัตโนมัติของการสร้างล็อต (ผสม: Dump temp · ฉีด / อบ: "… นอกสเปก") · เหตุผลอื่น (เช่น เปิด NCR) ไม่ใช่ของอัตโนมัติ
  function moveUsage(mold, delta) {
    if (!mold || !delta) return;
    mold.usageSinceClean = Math.max(0, round3x((Number(mold.usageSinceClean) || 0) + delta));
    mold.totalUsage = Math.max(0, round3x((Number(mold.totalUsage) || 0) + delta));
  }
  const shotsOf = (mold, good, scrap) => Math.ceil(((Number(good) || 0) + (Number(scrap) || 0)) / (mold?.perCycle || 1));
  // การใช้แม่พิมพ์/สายอบของล็อตอบต่อแม่พิมพ์ (ตรงกับ private.rf_cure_usage): Oven ต่อด้วย HCM นับแยกขั้น (Oven = ยอดที่นำเข้า · HCM = งานดี + ของเสีย)
  function cureUsage(d, lot) {
    const steps = rules().cureStepsOf(lot);
    const rows = steps.length ? steps.map((step) => ({ moldId: step.moldId, qty: step.method === "oven" ? Number(lot.sources?.[0]?.qty) || 0 : (Number(lot.goodQty) || 0) + (Number(lot.scrapQty) || 0) }))
      : [{ moldId: lot.moldId, qty: (Number(lot.goodQty) || 0) + (Number(lot.scrapQty) || 0) }];
    return rows.map((row) => { const mold = d.molds.find((item) => item.id === row.moldId); return { mold, shots: mold ? shotsOf(mold, row.qty, 0) : 0 }; }).filter((row) => row.mold);
  }
  const moveCureUsage = (d, lot, sign) => cureUsage(d, lot).forEach((row) => moveUsage(row.mold, sign * row.shots));
  // ค่าใหม่ของขั้นที่แก้ คงผู้บันทึก เวลา เครื่อง กะ และการข้ามเวลาตาก · ช่องที่ค่าเปลี่ยนไม่นับเป็นค่าที่ระบบเติมแล้ว (private.rf_merge_step)
  function mergeStep(old, next) {
    const out = { ...(old ?? {}), ...next };
    const auto = (old?.auto ?? []).filter((key) => !differs(old[key], next[key]));
    if (auto.length) out.auto = auto; else delete out.auto;
    return out;
  }
  // ค่า 4 ตู้ที่แก้ (ฟอร์มส่ง { c1: { temp, speed }, … }) · ช่องที่ไม่ส่ง = คงเดิม · จดการเปลี่ยนเป็น hcm.c<ตู้>.temp|speed (ตรงกับ private.rf_cabinet_changes)
  const fixCabinets = (cabinets, raw, note) => cabinets.map((row, index) => Object.fromEntries(["temp", "speed"].map((key) => {
    const field = `hcm.c${index + 1}.${key}`;
    const value = raw?.[`c${index + 1}`]?.[key];
    const next = value === undefined ? row[key] : num(value, rules().fixFieldLabel(field));
    note(field, row[key], next);
    return [key, next];
  })));
  // กล่องของล็อตตกแต่งตามยอดดีใหม่: เลขกล่องเดิมคงเลข กล่องที่ขาดเพิ่มต่อท้าย กล่องที่เกินเป็น cancelled (ไม่มีการลบ)
  function recutBoxes(d, lot, order, good, perBox, ctx) {
    const prefix = lot.id.replace("FN", "BOX");
    const status = lot.qc === "pass" ? "pending_wh" : "hold";
    const count = good > 1e-9 && perBox > 0 ? Math.ceil(good / perBox - 1e-9) : 0;
    const numberOf = (box) => Number(String(box.id).slice(prefix.length + 1));
    for (let n = 1; n <= count; n += 1) {
      const id = `${prefix}-${String(n).padStart(3, "0")}`;
      const qty = round3x(Math.min(perBox, good - (n - 1) * perBox));
      const box = d.fgBoxes.find((row) => row.id === id);
      if (box) { box.qty = qty; box.status = status; continue; }
      d.fgBoxes.unshift({
        id, lotId: lot.id, orderId: lot.orderId, recipeId: order?.recipeId, productCode: order?.productCode, qty, uom: lot.uom, grade: lot.grade,
        status, createdAt: ctx.now, customer: order?.customer ?? "", customerPo: order?.customerPo ?? "", moves: [],
      });
    }
    d.fgBoxes.filter((box) => box.lotId === lot.id && numberOf(box) > count && box.status !== "cancelled").forEach((box) => { box.status = "cancelled"; });
    lot.boxes = count;
  }
  const changeText = (changes) => Object.entries(changes).map(([key, [from, to]]) => `${rules().fixFieldLabel(key)} ${from ?? "-"} → ${to ?? "-"}`).join(", ");
  const pushCorrection = (row, reason, changes, ctx) => {
    if ((row.corrections ?? []).length >= 50) fail("รายการนี้ถูกแก้ไขครบ 50 ครั้งแล้ว แก้ไขเพิ่มไม่ได้");
    row.corrections = [...(Array.isArray(row.corrections) ? row.corrections : []), { at: ctx.now, by: fixer(ctx), reason, changes }].slice(-50);
    if (ctx.remote) row.correction = { reason };
  };
  const markCancelled = (row, reason, ctx) => {
    row.cancelled = { at: ctx.now, by: fixer(ctx), reason };
    if (ctx.remote) row.cancel = { reason };
  };

  // แก้ตัวเลขของล็อต: งานดี ของเสีย สาเหตุของเสีย ปริมาณที่ใช้จากใบส่งมอบ (ไม่ใช่ล็อตผสม) และค่าที่วัด (rules.FIX_PARAMS) · ค่าที่ไม่ส่ง (undefined) = คงเดิม
  // p = { lotId, reason, goodQty?, scrapQty?, scrapReason?, useQty?, params?: { thickness, …, stage0: { mixMin }, stage1: { mixerTemp, dumpTemp, mixMin }, stage2: {…}, stage3: {…} } }
  // ล็อตผสมต่อชุด: ส่วนไม่บังคับเพิ่ม / แก้ / ลบได้ (ว่างทั้งชุด = ลบ) · ล็อตเดิมทั้งใบ: สองขั้นเท่านั้น และเทียบน้ำหนักทั้งใบ
  function correctLot(d, p, ctx) {
    needFix(ctx);
    const R = rules();
    const lot = find(d.lots, p.lotId, "ล็อต");
    if (R.isCancelled(lot)) fail(`ล็อต ${lot.id} ถูกยกเลิกแล้ว แก้ไขไม่ได้`);
    const reason = fixReason(p.reason);
    const changes = {};
    const note = (key, before, after) => { if (differs(before, after)) changes[key] = [before ?? null, after ?? null]; };
    const given = p.params && typeof p.params === "object" ? p.params : {};
    // ล็อตที่ยังไม่ครบขั้น: ยังไม่มียอด แก้ได้เฉพาะค่าของขั้นที่บันทึกแล้วและปริมาณที่ใช้
    const open = R.inProgress(lot);
    const good = open ? 0 : p.goodQty === undefined ? Number(lot.goodQty) || 0 : num(p.goodQty, "ปริมาณงานดี");
    const scrap = open ? 0 : p.scrapQty === undefined ? Number(lot.scrapQty) || 0 : blankInput(p.scrapQty) ? 0 : num(p.scrapQty, "ของเสีย");
    if (good < 0 || scrap < 0) fail("ปริมาณงานดีและของเสียต้องไม่ติดลบ");
    const scrapReason = open || p.scrapReason === undefined ? lot.scrapReason ?? "" : String(p.scrapReason).trim().slice(0, 200);
    note("goodQty", lot.goodQty, good);
    note("scrapQty", lot.scrapQty, scrap);
    note("scrapReason", lot.scrapReason ?? "", scrapReason);
    const source = lot.sources?.[0] ?? null;
    const oldUse = lot.stage === "mixing" ? null : Number(source?.qty) || 0;
    let use = oldUse;
    const direct = source?.type === "lot" ? d.lots.find((row) => row.id === source.id) ?? null : null;
    const transfer = lot.stage === "mixing" || direct ? null : d.transfers.find((row) => row.id === source?.id) ?? null;
    if (lot.stage !== "mixing" && p.useQty !== undefined) {
      use = num(p.useQty, "ปริมาณที่ใช้จากต้นทาง");
      if (differs(use, oldUse)) {
        if (!(use > 0)) fail("ปริมาณที่ใช้ต้องมากกว่า 0");
        if (!transfer && !direct) fail(`ไม่พบต้นทาง${ref(source?.id)}`);
        const most = round3x((direct ? (Number(direct.goodQty) || 0) - (Number(direct.transferredQty) || 0) : Number(transfer.remaining)) + oldUse);
        if (use > most + 1e-9) fail(`ปริมาณเกินที่รับมา (ใช้ได้ไม่เกิน ${most})`);
        if (direct && use > oldUse && direct.qc !== "pass") fail(`ล็อต ${direct.id} ยังไม่ผ่าน QC เพิ่มปริมาณที่ใช้ไม่ได้`);
        note("useQty", oldUse, use);
      }
    }
    const params = clonePlain(lot.params ?? {});
    let reasons = null;
    if (lot.stage === "mixing") {
      const requisition = d.requisitions.find((row) => row.id === source?.id) ?? null;
      const recipe = R.recipeOf(d.recipes, lot.recipeId ?? requisition?.recipeId, requisition?.recipeRevision) || fail(`ไม่พบสูตร${ref(lot.recipeId)}`);
      const batch = R.isBatchLot(lot);
      for (const stage of R.MIX_STAGES) if (!R.recipeStage(recipe, stage)) fail(`สูตร ${recipe.id} ไม่มีค่ามาตรฐานขั้น ${stage}`);
      // ชุดที่มีใบมาตรฐานตัดสินด้วยใบที่เก็บกับล็อต แก้ได้เฉพาะขั้นและค่าที่ใบกำหนด · นอกนั้นใช้สูตรเหมือนเดิม
      const std = lot.params?.std ?? null;
      const spec = R.mixSpecOf(recipe, lot);
      const keysOf = mixKeysOf(spec);
      const oldRow = (stage) => (lot.params?.stages ?? []).find((row) => Number(row?.stage) === stage);
      // ค่าที่ไม่ส่ง (undefined) = คงเดิม · ล็อตเดิมทั้งใบมีแค่สองขั้น
      const parts = open ? R.MIX_PARTS.filter(oldRow) : std ? R.mixSteps(spec) : batch ? R.MIX_PARTS : R.MIX_STAGES;
      const merged = parts.map((stage) => {
        const raw = given[`stage${stage}`] && typeof given[`stage${stage}`] === "object" ? given[`stage${stage}`] : {};
        return { stage, ...Object.fromEntries(keysOf(stage).map((key) => [key, raw[key] ?? oldRow(stage)?.[key]])) };
      });
      params.stages = mixRows(merged, (stage) => (open ? true : batch ? Boolean(R.mixRow(spec, stage)) : R.MIX_STAGES.includes(stage)), undefined, keysOf).map((row) => mergeStep(oldRow(row.stage), row));
      for (const stage of R.MIX_PARTS) {
        const next = params.stages.find((row) => row.stage === stage);
        for (const key of R.mixKeys(stage)) note(`stage${stage}.${key}`, oldRow(stage)?.[key], next?.[key]);
      }
      const issued = !requisition ? Infinity : batch ? R.issuedPerBatchKg(requisition) : R.issuedKgOf(requisition);
      if (good + scrap > issued + 0.5 + 1e-9) fail(`น้ำหนักยางรวมเกินวัตถุดิบที่จ่าย${batch && requisition.batches > 1 ? "ต่อชุดผสม" : ""} (${issued.toFixed(2)} kg)`);
      reasons = R.mixHoldReasons(spec, params.stages);
    } else if (lot.stage === "extrusion") {
      const rework = given.reworkKg === undefined ? Number(params.reworkKg) || 0 : blankInput(given.reworkKg) ? 0 : num(given.reworkKg, "ยางหมุนเวียน");
      const pct = (rework / (use + rework)) * 100;
      if (rework < 0 || pct > R.SPECS.extrusion.reworkMaxPct) fail(`สัดส่วนยางหมุนเวียน ${pct.toFixed(1)}% เกิน ${R.SPECS.extrusion.reworkMaxPct}%`);
      note("reworkKg", Number(lot.params?.reworkKg) || 0, rework);
      const order = d.orders.find((row) => row.id === lot.orderId);
      // ล็อตที่มีคีย์ std ตัดสินด้วยใบมาตรฐานที่เก็บไว้กับล็อต (แก้ใบภายหลังไม่มีผล) · ล็อตก่อนหน้านั้นตัดสินด้วยสเปกของสูตรเหมือนเดิม
      const std = R.hasStd(params);
      const spec = std ? params.std?.spec : R.orderExtrusionSpec(d.recipes, order);
      const keys = std ? ["rpm", ...R.STD_RAW.map((field) => field.param), "weightPerM"] : R.EXTRUSION_KEYS;
      const values = Object.fromEntries(keys.map((key) => [key, given[key] === undefined ? params[key] : given[key]]));
      const dims = std ? extrusionMeasures(values, spec) : extrusionDims(values, spec, order);
      for (const key of keys) {
        note(key, lot.params?.[key], dims[key]);
        if (dims[key] === undefined) delete params[key]; else params[key] = dims[key];
      }
      // ขั้นที่ 3 ที่บันทึกพร้อมการฉีด: แก้วิธี อุณหภูมิ เวลาได้ ลบการยืนยันไม่ได้
      if (params.step3 && given.step3 && typeof given.step3 === "object") {
        const before = params.step3;
        params.step3 = step3Fields(Object.fromEntries(["method", "temp", "min"].map((key) => [key, given.step3[key] === undefined ? before[key] : given.step3[key]])), std ? params.std?.spec?.step3 : null);
        for (const key of ["method", "temp", "min"]) note(`step3.${key}`, before[key], params.step3[key]);
      }
      Object.assign(params, { reworkKg: rework, reworkPct: +pct.toFixed(2), useKg: use });
      reasons = std ? R.standardHoldReasons("extrusion", params, spec) : R.extrusionHoldReasons(params, spec);
    } else if (lot.stage === "curing" && R.cureStepsOf(lot).length) {
      // Oven ต่อด้วย HCM: ฟอร์มส่ง params.oven / params.hcm · แก้เฉพาะขั้นที่บันทึกแล้ว
      const order = d.orders.find((row) => row.id === lot.orderId);
      params.steps = R.cureStepsOf(lot).map((step) => {
        const raw = given[step.method] && typeof given[step.method] === "object" ? given[step.method] : {};
        if (step.cabinets) return mergeStep(step, { cabinets: fixCabinets(step.cabinets, raw, note) });
        const next = Object.fromEntries(R.cureKeys(step.method).map((key) => [key, raw[key] === undefined ? step[key] : num(raw[key], R.cureField(step.method, key).label)]));
        for (const key of Object.keys(next)) note(`${step.method}.${key}`, step[key], next[key]);
        return mergeStep(step, next);
      });
      if (good + scrap > use + 1e-9) fail("งานดี + ของเสีย ต้องไม่เกินปริมาณที่นำเข้าอบ");
      reasons = Object.keys(changes).some((key) => /\.(temp|time|pressure)$/.test(key)) ? R.cureStepReasons(params.steps, (method) => R.cureSpecOf(d, order, method)) : null;
    } else if (lot.stage === "curing") {
      // วิธีอบและใบมาตรฐานมาจากล็อตที่เก็บเสมอ (แก้ไม่ได้ ค่าที่ส่งมาเมิน) · ล็อตเก่าไม่มีวิธีอบ = ค่ากลางเดิม · ล็อตที่มีวิธีอบแต่ไม่มี std = สเปกการอบเดิม
      const method = R.cureMethodOf(lot.params?.method);
      if (params.cabinets) params.cabinets = fixCabinets(params.cabinets, given.hcm, note);
      for (const key of params.cabinets ? [] : method ? method.keys : R.FIX_PARAMS.curing) {
        if (given[key] === undefined) continue;
        params[key] = num(given[key], R.cureField(method?.id, key).label);
        note(key, lot.params?.[key], params[key]);
      }
      if (params.auto) { params.auto = params.auto.filter((key) => !(key in changes)); if (!params.auto.length) delete params.auto; }
      if (good + scrap > use + 1e-9) fail("งานดี + ของเสีย ต้องไม่เกินปริมาณที่นำเข้าอบ");
      // ค่าอบไม่เปลี่ยน = ผลเดิมคงอยู่ แม้สเปกเปลี่ยนไปแล้ว (ปลดล็อตที่กักได้เฉพาะ QA)
      const sameCure = method && !Object.keys(changes).some((key) => method.keys.includes(key) || /^hcm\..+\.temp$/.test(key));
      reasons = sameCure ? null : R.cureHoldReasons(params, method ? R.cureSpecOf(d, d.orders.find((row) => row.id === lot.orderId), method.id) : null);
    } else {
      // ตกแต่ง: จำนวนต่อกล่องแก้ได้เฉพาะล็อตที่มีกล่อง (ล็อตที่ไปคลังยางเส้นยาว SR ไม่มีกล่อง)
      const boxed = Number(lot.params?.perBox) > 0;
      if (boxed && given.perBox !== undefined) {
        const perBox = num(given.perBox, "จำนวนต่อกล่อง");
        if (!(perBox > 0)) fail("จำนวนต่อกล่องต้องมากกว่า 0");
        params.perBox = perBox;
        note("perBox", lot.params.perBox, perBox);
      }
      if (good + scrap > use + 1e-9) fail("งานผ่าน + ของเสีย ต้องไม่เกินปริมาณที่รับเข้า");
    }
    if (!Object.keys(changes).length) fail("ไม่มีค่าที่เปลี่ยน กรุณาแก้อย่างน้อยหนึ่งค่า");
    if (good < (Number(lot.transferredQty) || 0) - 1e-9) fail(R.FIX_BELOW_USED_TEXT);
    // ล็อตตกแต่งที่นับเข้าใบแล้ว: SR รับล็อตแท่ง / WH รับหรือส่งมอบกล่องแล้ว = แก้ไม่ได้ (ปลายทางย้อนก่อน)
    const blocker = R.lotBlocker(d, lot, { rodStatus: ctx.rodLotStatus, forCancel: false });
    if (blocker) failDownstream(blocker);

    const oldGood = Number(lot.goodQty) || 0;
    if (lot.stage === "curing") moveCureUsage(d, lot, -1);
    if (transfer && differs(use, oldUse)) transfer.remaining = round3x(Number(transfer.remaining) - (use - oldUse));
    if (direct && differs(use, oldUse)) direct.transferredQty = Math.max(0, round3x((Number(direct.transferredQty) || 0) + use - oldUse));
    if (source && lot.stage !== "mixing") source.qty = use;
    lot.goodQty = good;
    lot.scrapQty = scrap;
    lot.scrapReason = scrapReason;
    lot.params = params;
    if (open) {
      if (reasons) lot.holdReasons = reasons; // ยังไม่ครบขั้น = ยังไม่มีผล กักเมื่อครบขั้น
    } else if (reasons) {
      // กักอัตโนมัติคิดใหม่จากค่าใหม่ (เหมือนตอนสร้าง) · ไม่มีเหตุผลแล้ว: ล็อตที่ QA ยังไม่เคยบันทึกผล = ผ่าน · QA ตัดสินแล้ว = คงผลของ QA เปลี่ยนเฉพาะเหตุผลอัตโนมัติ
      // เหมือน private.rf_correct_lot: ไม่ผ่าน (fail) คงเดิมเสมอ · มีเหตุผลกักอัตโนมัติ = hold · ไม่มี และ QA ยังไม่เคยบันทึกผล และไม่มี NCR ที่ยังไม่ปิด = pass · นอกนั้นคงผลเดิม
      const extra = (lot.holdReasons ?? []).filter((text) => String(text).startsWith("เปิด "));
      const judged = (d.qcRecords ?? []).some((record) => record.lotId === lot.id) || (d.ncrs ?? []).some((ncr) => ncr.lotId === lot.id && ncr.status !== "closed");
      lot.qc = lot.qc === "fail" ? "fail" : reasons.length ? "hold" : judged ? lot.qc : "pass";
      lot.holdReasons = lot.qc === "pass" ? [] : [...reasons, ...extra];
    }
    if (lot.stage === "extrusion") moveUsage(d.molds.find((row) => row.id === lot.dieId), good - oldGood);
    if (lot.stage === "curing") moveCureUsage(d, lot, 1);
    if (lot.stage === "finishing") {
      const order = d.orders.find((row) => row.id === lot.orderId);
      // ยอดผลิตของ WO ตามส่วนต่างของงานดี (ลดได้เฉพาะทางนี้ ไม่ต่ำกว่า 0) · สถานะ WO ไม่เปลี่ยนจากการแก้
      if (lot.countedToOrder && order) order.producedQty = Math.max(0, round3x((Number(order.producedQty) || 0) + good - oldGood));
      if (Number(params.perBox) > 0) recutBoxes(d, lot, order, good, Number(params.perBox), ctx);
    }
    pushCorrection(lot, reason, changes, ctx);
    audit(d, ctx, "แก้ไขล็อต", `${lot.id} ${changeText(changes)} — ${reason}`.slice(0, 300));
    return lot.id;
  }

  // ยกเลิกล็อต: ใบส่งมอบของล็อตที่ยังไม่ยกเลิก / SR รับล็อตแท่ง / WH รับหรือส่งมอบกล่อง = ยกเลิกไม่ได้ · NCR / ผลตรวจที่เปิดอยู่ไม่ห้าม
  // ใบเบิกคืนเคมีไปแล้ว = ยกเลิกล็อตผสมไม่ได้ (rules.lotBlocker)
  // ผล: ล็อตผสม → ใบเบิกกลับเป็น issued · สถานีอื่น → ใบส่งมอบต้นทางได้คงเหลือคืน · ตัวนับแม่พิมพ์ลด · ล็อตตกแต่งที่นับแล้ว → ยอดผลิตของ WO ลด กล่องที่ยังไม่ถึง WH เป็น cancelled
  function cancelLot(d, p, ctx) {
    needFix(ctx);
    const R = rules();
    const lot = find(d.lots, p.lotId, "ล็อต");
    if (R.isCancelled(lot)) fail(`ล็อต ${lot.id} ถูกยกเลิกไปแล้ว`);
    const reason = fixReason(p.reason);
    const blocker = R.lotBlocker(d, lot, { rodStatus: ctx.rodLotStatus, forCancel: true });
    if (blocker) failDownstream(blocker);
    const source = lot.sources?.[0] ?? null;
    if (lot.stage === "mixing") {
      const requisition = d.requisitions.find((row) => row.id === source?.id);
      if (requisition && requisition.status === "consumed") {
        requisition.status = "issued";
        delete requisition.consumedBy;
      }
    } else if (source?.type === "lot") {
      const direct = d.lots.find((row) => row.id === source.id);
      if (direct) direct.transferredQty = Math.max(0, round3x((Number(direct.transferredQty) || 0) - (Number(source.qty) || 0)));
    } else {
      const transfer = d.transfers.find((row) => row.id === source?.id);
      if (transfer && !R.isCancelled(transfer)) transfer.remaining = round3x((Number(transfer.remaining) || 0) + (Number(source.qty) || 0));
    }
    if (lot.stage === "extrusion") moveUsage(d.molds.find((row) => row.id === lot.dieId), -(Number(lot.goodQty) || 0));
    if (lot.stage === "curing") moveCureUsage(d, lot, -1);
    if (lot.stage === "finishing") {
      const order = d.orders.find((row) => row.id === lot.orderId);
      if (lot.countedToOrder && order) order.producedQty = Math.max(0, round3x((Number(order.producedQty) || 0) - (Number(lot.goodQty) || 0)));
      lot.countedToOrder = false;
      d.fgBoxes.filter((box) => box.lotId === lot.id && ["pending_wh", "hold"].includes(box.status)).forEach((box) => { box.status = "cancelled"; });
    }
    markCancelled(lot, reason, ctx);
    audit(d, ctx, "ยกเลิกล็อต", `${lot.id} — ${reason}`.slice(0, 300));
    return lot.id;
  }

  // แก้ใบส่งมอบ: รอรับมอบ = จำนวนที่ส่ง (ไม่เกินที่ล็อตยังส่งได้) · รับแล้ว = จำนวนที่รับจริง (ไม่เกินที่ส่ง +2% และไม่ต่ำกว่าที่ล็อตปลายทางใช้ไปแล้ว)
  function correctTransfer(d, p, ctx) {
    needFix(ctx);
    const R = rules();
    const transfer = find(d.transfers, p.id, "ใบส่งมอบ");
    if (R.isCancelled(transfer)) fail(`ใบส่งมอบ ${transfer.id} ถูกยกเลิกแล้ว แก้ไขไม่ได้`);
    const reason = fixReason(p.reason);
    const changes = {};
    if (transfer.status === "in_transit") {
      if (p.qtySent === undefined) fail("ไม่มีค่าที่เปลี่ยน กรุณาแก้อย่างน้อยหนึ่งค่า");
      const q = num(p.qtySent, "จำนวนที่ส่ง");
      const lot = find(d.lots, transfer.lotId, "ล็อต");
      const most = round3x((Number(lot.goodQty) || 0) - (Number(lot.transferredQty) || 0) + (Number(transfer.qtySent) || 0));
      if (q <= 0 || q > most + 1e-9) fail(`จำนวนส่งมอบต้องอยู่ระหว่าง 0–${most}`);
      if (q > transfer.qtySent && (lot.qc !== "pass" || (lot.readyAt && lot.readyAt > ctx.now))) fail(`เพิ่มจำนวนส่งไม่ได้ เพราะล็อต ${lot.id} ยังไม่ผ่าน QC หรือยังไม่ครบเวลาตาก`);
      if (!differs(q, transfer.qtySent)) fail("ไม่มีค่าที่เปลี่ยน กรุณาแก้อย่างน้อยหนึ่งค่า");
      changes.qtySent = [transfer.qtySent, q];
      lot.transferredQty = Math.max(0, round3x((Number(lot.transferredQty) || 0) + q - transfer.qtySent));
      transfer.qtySent = q;
    } else if (transfer.status === "received") {
      if (p.qtyReceived === undefined) fail("ไม่มีค่าที่เปลี่ยน กรุณาแก้อย่างน้อยหนึ่งค่า");
      const q = num(p.qtyReceived, "จำนวนที่รับจริง");
      if (q < 0 || q > transfer.qtySent * 1.02) fail("จำนวนรับจริงต้องไม่เกินจำนวนที่ส่ง (+2%)");
      if (!differs(q, transfer.qtyReceived)) fail("ไม่มีค่าที่เปลี่ยน กรุณาแก้อย่างน้อยหนึ่งค่า");
      const used = round3x((Number(transfer.qtyReceived) || 0) - (Number(transfer.remaining) || 0));
      if (q < used - 1e-9) fail(R.FIX_BELOW_USED_TEXT);
      changes.qtyReceived = [transfer.qtyReceived, q];
      transfer.remaining = round3x((Number(transfer.remaining) || 0) + q - transfer.qtyReceived);
      transfer.qtyReceived = q;
    } else fail(`ใบส่งมอบ ${transfer.id} อยู่ในสถานะที่แก้ไขไม่ได้`);
    pushCorrection(transfer, reason, changes, ctx);
    audit(d, ctx, "แก้ไขใบส่งมอบ WIP", `${transfer.id} ${changeText(changes)} — ${reason}`.slice(0, 300));
    return transfer.id;
  }

  // ยกเลิกใบส่งมอบ: รอรับมอบ หรือรับแล้วแต่ยังไม่มีล็อตใดใช้ · ยอดส่งต่อของล็อตต้นทางคืน
  function cancelTransfer(d, p, ctx) {
    needFix(ctx);
    const R = rules();
    const transfer = find(d.transfers, p.id, "ใบส่งมอบ");
    if (R.isCancelled(transfer)) fail(`ใบส่งมอบ ${transfer.id} ถูกยกเลิกไปแล้ว`);
    if (!["in_transit", "received"].includes(transfer.status)) fail(`ใบส่งมอบ ${transfer.id} อยู่ในสถานะที่ยกเลิกไม่ได้`);
    const reason = fixReason(p.reason);
    const blocker = R.transferBlocker(d, transfer);
    if (blocker) failDownstream(blocker);
    const lot = d.lots.find((row) => row.id === transfer.lotId);
    if (lot) lot.transferredQty = Math.max(0, round3x((Number(lot.transferredQty) || 0) - (Number(transfer.qtySent) || 0)));
    transfer.status = "cancelled";
    transfer.remaining = 0;
    markCancelled(transfer, reason, ctx);
    audit(d, ctx, "ยกเลิกใบส่งมอบ WIP", `${transfer.id} — ${reason}`.slice(0, 300));
    return transfer.id;
  }

  // ยกเลิกใบเบิกที่จ่ายแล้วแต่ยังไม่ได้ผสม: เคมีทุกบรรทัดกลับเข้าล็อตเดิมในคลังที่ใบตัด (เพดานเดียวกับการรับคืน) · ใบที่ผสมแล้ว = ยกเลิกล็อตผสมก่อน
  function cancelRequisition(d, p, ctx) {
    needFix(ctx);
    const R = rules();
    const requisition = find(d.requisitions, p.id, "ใบเบิก");
    if (R.isCancelled(requisition)) fail(`ใบเบิก ${requisition.id} ถูกยกเลิกไปแล้ว`);
    const blocker = R.requisitionBlocker(requisition, d.lots);
    if (blocker) failDownstream(blocker);
    if (requisition.status !== "issued") fail("ยกเลิกได้เฉพาะใบเบิกที่จ่ายแล้วและยังไม่ได้ผสม");
    if ((requisition.lines ?? []).some((line) => line && Object.hasOwn(line, "returnedAt"))) fail(`ใบเบิก ${requisition.id} รับเคมีคืนแล้ว ยกเลิกไม่ได้`);
    const reason = fixReason(p.reason);
    const store = R.requisitionStore(requisition);
    const added = new Map();
    for (const line of requisition.lines ?? []) {
      const kg = typeof line.actualKg === "number" ? line.actualKg : 0;
      if (!(kg > 0)) continue;
      const lot = d.materialLots.find((row) => row.lotNo === line.lotNo) || fail(`ไม่พบล็อต ${line.lotNo}`);
      const more = (added.get(lot.lotNo) ?? 0) + kg;
      if (R.lotKg(lot, "ST") + R.lotKg(lot, "RB") + R.lotInTransitKg(d, lot.lotNo) + more > Number(lot.initialKg) + 1e-6) fail(`ล็อต ${lot.lotNo} รับคืนเกินยอดที่รับเข้าคลัง (${lot.initialKg} kg) ไม่ได้`);
      added.set(lot.lotNo, more);
    }
    for (const [lotNo, kg] of added) addKg(d.materialLots.find((row) => row.lotNo === lotNo), kg, store);
    requisition.status = "cancelled";
    markCancelled(requisition, reason, ctx);
    const total = [...added.values()].reduce((sum, kg) => sum + kg, 0);
    audit(d, ctx, "ยกเลิกใบเบิก", `${requisition.id} (${requisition.orderId}) คืนเคมี ${+total.toFixed(4)} kg เข้าคลัง ${store} — ${reason}`.slice(0, 300));
    return requisition.id;
  }

  // ---------- คุณภาพ ----------

  function addQcRecord(d, p, ctx) {
    needRight(ctx, "qc");
    const { SPECS, inSpec } = rules();
    const lot = find(d.lots, p.lotId, "ล็อต");
    if (rules().isCancelled(lot)) fail(`ล็อต ${lot.id} ถูกยกเลิกแล้ว บันทึกผลตรวจไม่ได้`);
    if (rules().inProgress(lot)) fail(`ล็อต ${lot.id} ยังทำไม่ครบขั้น บันทึกผลตรวจไม่ได้`);
    const values = p.values ?? {};
    const tests = Object.entries(SPECS.lab)
      .filter(([key]) => values[key] !== "" && values[key] !== undefined && values[key] !== null)
      .map(([key, spec]) => ({ key, value: Number(values[key]), pass: inSpec(values[key], spec) }));
    if (!tests.length) fail("กรุณากรอกผลทดสอบอย่างน้อย 1 รายการ");
    const allPass = tests.every((test) => test.pass);
    const result = p.result || (allPass ? "pass" : "hold");
    if (!["pass", "hold", "fail"].includes(result)) fail("ผลตัดสินไม่ถูกต้อง");
    if (result === "pass" && !allPass) fail('มีค่าทดสอบนอกสเปก ตัดสินเป็น "ผ่าน" ไม่ได้');
    // ล็อตที่กักอยู่ตัดสินเป็นผ่านหรือไม่ผ่าน = ปล่อยล็อต: หัวหน้า QA เท่านั้น · กักต่อ/ตรวจซ้ำ และผลของล็อตที่ไม่ได้กัก ยังเป็นของ QA ทุกคน
    if (lot.qc === "hold" && result !== "hold") needRight(ctx, "qaRelease");
    const id = nextId(d, "QC", ctx.now, ctx, d.qcRecords, rowId);
    d.qcRecords.unshift({ id, lotId: lot.id, orderId: lot.orderId, stage: lot.stage, tests, result, note: p.note || "", inspector: ctx.user?.name, at: ctx.now });
    lot.qc = result;
    if (result === "pass") lot.holdReasons = [];
    // กล่อง (ตรงกับ rf_save_qc ของ 20261207010000): ผ่าน = เฉพาะกล่องที่กักไว้กลับที่เดิม (WH รับเข้าแล้ว = in_stock · ยังไม่รับ = pending_wh) · อื่น = กล่องที่ยังไม่ส่งมอบเป็น hold
    // ล็อต fail ที่นับยอดเข้างาน RB ไว้: ฐานข้อมูลถอนยอดนั้นและล้าง whCredit (งาน BOM มาเองทางส่วนต่างของ BOM) · QA บันทึก fail ได้เสมอ
    // ใบ BOM ที่ปิดแล้ว (หน้านี้ไม่รู้สถานะใบ) ฐานข้อมูลไม่ถอนและคง whCredit ไว้ แถวล็อตจากส่วนต่างหลังบันทึกแทนค่านี้
    d.fgBoxes.filter((box) => box.lotId === lot.id && (result === "pass" ? box.status === "hold" : box.status !== "shipped")).forEach((box) => {
      box.status = result !== "pass" ? "hold" : box.receivedAt ? "in_stock" : "pending_wh";
    });
    if (result === "fail" && lot.whCredit) lot.whCredit = null;
    if (lot.stage === "finishing" && result === "pass" && !lot.countedToOrder) {
      // ล็อตตกแต่งที่เคยถูกกักกันนับเข้าใบสั่งผลิตเมื่อผ่านเท่านั้น · ปลายทางที่ยังว่าง: WO ที่ผูกงาน BOM ไปคลังยางเส้นยาว (SR) · ที่ไม่ผูกงานส่งมอบให้ลูกค้าผ่าน WH
      lot.countedToOrder = true;
      if (!lot.destination) lot.destination = d.orders.find((row) => row.id === lot.orderId)?.sourceJobId ? "sr" : "customer";
      addProduced(d, lot.orderId, lot.goodQty, ctx);
    }
    audit(d, ctx, "บันทึกผล QC", `${id} ${lot.id} → ${result}`);
    return id;
  }

  function createNcr(d, p, ctx) {
    needRight(ctx, "qc");
    if (!p.title?.trim()) fail("กรุณาระบุหัวข้อปัญหา");
    if (!p.lotId?.trim()) fail("กรุณาระบุล็อตที่พบปัญหา");
    const id = nextId(d, "NCR", ctx.now, ctx, d.ncrs, rowId);
    const lot = d.lots.find((row) => row.id === p.lotId.trim());
    if (lot && rules().isCancelled(lot)) fail(`ล็อต ${lot.id} ถูกยกเลิกแล้ว เปิด NCR ไม่ได้`);
    if (lot && lot.qc === "pass") {
      lot.qc = "hold";
      lot.holdReasons = [...(lot.holdReasons || []), `เปิด ${id}`];
    }
    d.ncrs.unshift({
      id, title: p.title.trim(), stage: p.stage, lotId: p.lotId.trim(), severity: p.severity || "major",
      defectQty: Number(p.defectQty) || 0, whys: (p.whys || []).filter(Boolean), containment: p.containment || "",
      corrective: p.corrective || "", preventive: p.preventive || "", owner: p.owner || ctx.user?.name,
      status: "open", createdAt: ctx.now, createdBy: ctx.user?.name,
    });
    audit(d, ctx, "เปิด NCR", `${id} ${p.title}`);
    return id;
  }

  // แผนก RB (และ QA) กรอกการแก้ไข/ป้องกันของ NCR ที่เปิดอยู่ได้ ไม่ต้องมีสิทธิ์ปิดเคส · ช่องที่ไม่ส่งมาไม่ถูกแตะ
  function updateNcr(d, { id, corrective, preventive }, ctx) {
    needRight(ctx, "fillNcr");
    const ncr = find(d.ncrs, id, "NCR");
    if (ncr.status === "closed") fail("NCR นี้ปิดแล้ว แก้ไขไม่ได้");
    const next = { corrective: corrective === undefined ? undefined : String(corrective).trim(), preventive: preventive === undefined ? undefined : String(preventive).trim() };
    if (next.corrective === undefined && next.preventive === undefined) fail("กรุณากรอกการแก้ไข (Corrective) หรือการป้องกัน (Preventive)");
    if (!next.corrective && !next.preventive && !(ncr.corrective || ncr.preventive)) fail("กรุณากรอกการแก้ไข (Corrective) หรือการป้องกัน (Preventive)");
    if (next.corrective !== undefined) ncr.corrective = next.corrective;
    if (next.preventive !== undefined) ncr.preventive = next.preventive;
    audit(d, ctx, "บันทึกการแก้ไข/ป้องกัน NCR", id);
  }

  function closeNcr(d, { id, verification }, ctx) {
    needRight(ctx, "qc");
    const ncr = find(d.ncrs, id, "NCR");
    if (ncr.status === "closed") fail("NCR นี้ปิดแล้ว");
    if (!ncr.corrective?.trim()) fail("ต้องมีการแก้ไข (Corrective action) ก่อนปิดเคส");
    // ฐานข้อมูลปิดเคสได้เมื่อมีทั้งการแก้ไขและการป้องกัน (โหมดสาธิตตรวจแค่การแก้ไขเหมือนเดิม)
    if (ctx.remote && !ncr.preventive?.trim()) fail("ต้องมีการป้องกัน (Preventive action) ก่อนปิดเคส");
    ncr.status = "closed";
    ncr.closedAt = ctx.now;
    ncr.closedBy = ctx.user?.name;
    ncr.verification = verification || "";
    audit(d, ctx, "ปิด NCR", id);
  }

  // ---------- แม่พิมพ์และหัวดาย ----------

  const MOLD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
  const MOLD_KINDS = Object.freeze(["die", "mold", "line"]);
  const MOLD_UNITS = Object.freeze(["m", "pcs", "shot"]);
  // เพิ่มหรือแก้แม่พิมพ์/หัวดาย/สายอบ (รหัสแก้ไม่ได้) · ยอดใช้งานสะสมนับจากการบันทึกผลิตเท่านั้น แก้ด้วยมือไม่ได้
  function saveMold(d, p, ctx) {
    needRight(ctx, "editMold");
    const id = String(p.id ?? "").trim();
    if (!id) fail("กรุณาระบุรหัสแม่พิมพ์");
    if (!MOLD_ID.test(id)) fail("รหัสแม่พิมพ์ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง และขีดล่าง (ไม่มีช่องว่าง) ยาวไม่เกิน 40 ตัวอักษร");
    const name = String(p.name ?? "").trim();
    if (!name) fail("กรุณาระบุชื่อ");
    const kind = String(p.kind ?? "");
    const unit = String(p.unit ?? "");
    if (!MOLD_KINDS.includes(kind)) fail("ชนิดไม่ถูกต้อง");
    if (!MOLD_UNITS.includes(unit)) fail("หน่วยนับไม่ถูกต้อง");
    const perCycle = num(p.perCycle, "จำนวนช่องแม่พิมพ์ต่อรอบ");
    const cleanEvery = num(p.cleanEvery, "รอบทำความสะอาด");
    const pmLimit = num(p.pmLimit, "อายุสะสมก่อน PM ใหญ่");
    if (!Number.isInteger(perCycle) || perCycle < 1) fail("จำนวนช่องแม่พิมพ์ต่อรอบต้องเป็นจำนวนเต็มตั้งแต่ 1");
    if (!(cleanEvery > 0) || !(pmLimit > 0)) fail("รอบทำความสะอาดและอายุสะสมก่อน PM ใหญ่ต้องมากกว่า 0");
    const fields = { name: name.slice(0, 120), kind, unit, perCycle, cleanEvery, pmLimit };
    const existing = d.molds.find((row) => row.id === id);
    if (existing) {
      Object.assign(existing, fields);
      audit(d, ctx, "แก้แม่พิมพ์/หัวดาย", id);
    } else {
      d.molds.push({ id, ...fields, usageSinceClean: 0, totalUsage: 0, lastCleanAt: ctx.now });
      audit(d, ctx, "เพิ่มแม่พิมพ์/หัวดาย", id);
    }
    return id;
  }

  function cleanMold(d, { id }, ctx) {
    needRight(ctx, "station");
    const mold = find(d.molds, id, "แม่พิมพ์");
    mold.usageSinceClean = 0;
    mold.lastCleanAt = ctx.now;
    audit(d, ctx, "บันทึกทำความสะอาดแม่พิมพ์/หัวดาย", id);
  }

  // ---------- ใบมาตรฐานการผลิต (20270310010000 · กติกาใน rubberflow-rules.js) ----------

  const oneSpace = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
  const sheetName = (row) => [row.itemCode, row.color, row.customer].filter(Boolean).join(" · ") + ` Rev.${row.rev}`;
  // ร่างหนึ่งใบ: ไม่มี id = ใบใหม่หรือ Rev. ใหม่ (ใบที่ใช้งานยังใช้ต่อจนกว่าร่างจะอนุมัติ) · มี id = แก้ร่าง · Rev. ฐานข้อมูลเป็นคนให้
  // ค่าเผื่อที่ต่างจากฉบับก่อนใช้สิทธิ์ setTolerance ช่องอื่นใช้ draftStandard (ตรงกับ private.rf_save_standard) · เหมือนที่เก็บอยู่ = ไม่เขียน
  function saveStandard(d, p, ctx) {
    needRight(ctx, "saveStandard");
    const R = rules();
    d.standards ??= [];
    const old = p.id ? find(d.standards, p.id, "ใบมาตรฐาน") : null;
    if (old && old.status !== "draft") fail("ใบนี้อนุมัติหรือเลิกใช้แล้ว แก้ไม่ได้ ให้ออก Rev. ใหม่");
    const item = R.stdCode(p.itemCode);
    if (!item.code) fail("กรุณาระบุรหัสยาง");
    const next = { itemCode: item.code, color: oneSpace(p.color) || item.color, customer: oneSpace(p.customer) };
    if (item.color && R.nameKey(item.color) !== R.nameKey(next.color)) fail(`สีในรหัสยาง (${item.color}) ไม่ตรงกับสีของใบ (${next.color})`);
    const parsed = R.standardValues(p.values);
    if (parsed.errors.length) throw Object.assign(new Error(parsed.errors[0].text), { fields: parsed.errors });
    const issues = (old?.issues ?? []).filter((issue) => !Array.isArray(p.issues) || p.issues.some((row) => row?.path === issue.path && row?.text === issue.text));
    const sameKey = Boolean(old) && R.standardKey(old) === R.standardKey(next);
    const revs = R.standardRevs(d, next).filter((row) => row.id !== old?.id);
    const draft = sameKey ? null : revs.find((row) => row.status === "draft");
    if (draft) fail(`มีร่างของรหัส สี และลูกค้านี้อยู่แล้ว (Rev.${draft.rev}) ให้แก้ในร่างนั้น`);
    const before = old ?? revs.find((row) => row.status === "approved") ?? null;
    const sameHead = Boolean(before) && ["itemCode", "color", "customer"].every((key) => before[key] === next[key]) && issues.length === (old?.issues ?? []).length;
    const samePlain = sameHead && R.standardSame(before.values, parsed.values);
    if (old && samePlain && R.standardSame(old.values, parsed.values, true)) return old.id;
    if (!samePlain) needRight(ctx, "draftStandard");
    if (R.standardTolsChanged(before?.values, parsed.values)) needRight(ctx, "setTolerance");
    const rev = sameKey ? old.rev : Math.max(0, ...revs.map((row) => row.rev)) + 1;
    const stamp = { updatedAt: ctx.now, updatedBy: ctx.user?.name ?? "" };
    const row = old ? Object.assign(old, next, { rev, values: parsed.values, issues }, stamp)
      : { id: nextId(d, "STD", ctx.now, ctx, d.standards, rowId), ...next, rev, status: "draft", values: parsed.values, issues, source: "", createdAt: ctx.now, createdBy: ctx.user?.name ?? "", ...stamp };
    if (!old) d.standards.push(row);
    audit(d, ctx, old ? "แก้ร่างใบมาตรฐาน" : rev > 1 ? "ออก Rev. ใหม่ของใบมาตรฐาน" : "สร้างใบมาตรฐาน", sheetName(row));
    return row.id;
  }

  // อนุมัติหนึ่งใบหรือหลายใบ: ใบไหนมีปัญหา = ไม่อนุมัติทั้งชุด · ใบเดิมของรหัส + สี + ลูกค้าเดียวกัน (และร่างซ้ำจากการนำเข้า) เป็นเลิกใช้ในคำสั่งเดียวกัน
  function approveStandards(d, { ids }, ctx) {
    needRight(ctx, "approveStandard");
    const R = rules();
    const picked = [...new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean))].map((id) => find(d.standards ?? [], id, "ใบมาตรฐาน"));
    if (!picked.length) fail("ยังไม่ได้เลือกใบมาตรฐาน");
    if (picked.length > STD_APPROVE_MAX) fail(`อนุมัติได้ครั้งละไม่เกิน ${STD_APPROVE_MAX} ใบ`);
    for (const row of picked) {
      if (row.status !== "draft") fail(`${sheetName(row)} ไม่ได้อยู่ในสถานะร่างแล้ว`);
      const gap = R.standardGaps(row)[0];
      if (gap) fail(`${sheetName(row)} ยังอนุมัติไม่ได้: ${gap.text}`);
      if (R.standardTwins(d, row).some((other) => picked.includes(other))) fail(`${row.itemCode} ${row.color} มีร่างซ้ำกันในชุดที่เลือก อนุมัติได้ใบเดียว`);
      const used = R.standardRevs(d, row).find((other) => other.status === "approved");
      if (used && used.rev > row.rev) fail(`${sheetName(row)} เก่ากว่าใบที่ใช้งานอยู่ (Rev.${used.rev})`);
    }
    for (const row of picked) {
      for (const other of R.standardRevs(d, row)) if (other.id !== row.id && other.status !== "retired") Object.assign(other, { status: "retired", retiredAt: ctx.now });
      Object.assign(row, { status: "approved", approvedAt: ctx.now, approvedBy: ctx.user?.name ?? "" });
    }
    audit(d, ctx, "อนุมัติใบมาตรฐาน", picked.length === 1 ? sheetName(picked[0]) : `${picked.length} ใบ`);
    return picked.map((row) => row.id);
  }

  // ค่าเผื่อกลางของแผนก RB (ว่าง = ยังไม่ตั้ง) · มีผลกับล็อตที่บันทึกหลังจากนี้เท่านั้น
  // tols = { ชื่อค่า: ค่าเผื่อ } หลายค่าในคำสั่งเดียว (หน้าต่างค่าเผื่อกลาง) หรือ id + tol ค่าเดียว · ค่าที่ไม่เปลี่ยนไม่เขียน
  function saveStandardTol(d, { id, tol, tols }, ctx) {
    needRight(ctx, "setTolerance");
    const edits = Object.entries(tols ?? { [id]: tol }).map(([key, raw]) => {
      const meta = rules().STD_TOLS.find((row) => row.id === key) ?? fail("ไม่พบค่าเผื่อที่เลือก");
      const value = blankInput(raw) ? null : num(raw, `ค่าเผื่อ${meta.label}`);
      if (value !== null && !(value >= 0 && value <= 1e6)) fail(`ค่าเผื่อ${meta.label}ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
      return { ...meta, value };
    });
    d.standardTols ??= [];
    const changed = edits.filter((edit) => (d.standardTols.find((row) => row.id === edit.id)?.tol ?? null) !== edit.value);
    const texts = changed.map(({ id: key, label, unit, value }) => {
      const old = d.standardTols.find((row) => row.id === key);
      const text = `${label} ${old?.tol ?? "ยังไม่ตั้ง"} → ${value ?? "ยังไม่ตั้ง"} ${unit}`;
      const next = { id: key, tol: value, history: [...(old?.history ?? []), { tol: value, by: ctx.user?.name ?? "", at: ctx.now }].slice(-50), updatedAt: ctx.now, updatedBy: ctx.user?.name ?? "" };
      if (old) Object.assign(old, next); else d.standardTols.push(next);
      return text;
    });
    if (texts.length) audit(d, ctx, "ตั้งค่าเผื่อกลาง", texts.join(" · "));
    return changed.map((edit) => edit.id);
  }

  const api = {
    ORDER_FLOW, createOrder, setOrderStatus, saveMaterial, createRecipe, saveRecipe, approveRecipe, createRequisition, issueRequisition, receiveMaterial, createPurchaseOrder, receivePurchaseLine, closePurchaseLine, cancelPurchaseOrder, setMaterialLotStatus,
    nextLotId, recordMixing, endRest, returnRequisition, recordExtrusion, recordCuring, recordFinishing, shipBoxes, transferableQty, createTransfer, receiveTransfer,
    receiveBoxes, reverseBoxReceipt, reverseBoxShip, FINISH_DESTINATIONS,
    correctLot, cancelLot, correctTransfer, cancelTransfer, cancelRequisition,
    addQcRecord, createNcr, updateNcr, closeNcr, saveMold, cleanMold, saveStandard, approveStandards, saveStandardTol,
    requestChemicals, cancelChemicalRequest, issueChemicals, closeChemicalRequest, countRbStock, returnChemicals, receiveChemicalReturn, rejectChemicalReturn,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_RUBBERFLOW_ACTIONS = api;
})(typeof window !== "undefined" ? window : globalThis);
