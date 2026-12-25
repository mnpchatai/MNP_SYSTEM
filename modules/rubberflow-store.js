// RubberFlow MES (แผนก RB โหมดทดสอบ) — สิทธิ์ของบทบาทสาธิต (rbac.js ของต้นแบบ) และที่เก็บ state ในเบราว์เซอร์ (store.jsx ของต้นแบบ)
// ไม่มี DOM/Supabase: storage ส่งเข้ามาได้ (localStorage ในเบราว์เซอร์ / Map ในเทสต์) เทสต์ด้วย node --test (scripts/tests/rubberflow-store.test.mjs)
//
// สองโหมด: (1) ไม่ส่ง remote = ข้อมูลทั้งชุดอยู่ใน localStorage ของเบราว์เซอร์นี้ (ข้อมูลสมมติ + บทบาทสาธิต 9 คน ใช้ใน Node เทสต์) เหมือนต้นแบบ
// (2) ส่ง remote = ข้อมูลทั้ง 16 ชุด (วัตถุดิบ สูตรยางทุก revision ใบสั่งผลิต WO ล็อตวัตถุดิบ ใบเบิก ล็อตผลิต ส่งมอบ กล่อง QC NCR แม่พิมพ์ ใบสั่งซื้อ เอกสารคลังเคมี สเปกการอบ) อยู่ใน Supabase ผ่าน app_rf_master (โหลดครั้งแรก)
// app_rf_save (บันทึก คืนส่วนต่างตั้งแต่เวอร์ชันฐาน) และ app_rf_master_since (ตามทัน) ชนกันรายระเบียน · บันทึกการใช้งานอ่านจาก app_rf_audit · ไม่มีข้อมูลธุรกิจเหลืออยู่ในเบราว์เซอร์
// (คีย์ mnp-rubberflow-local-v1 ของรุ่นก่อนไม่ถูกอ่านและไม่ถูกแตะ) · ผู้ใช้คือบัญชีทดสอบ (persona) ของ admin (personaUser)
// บทบาทเป็นแค่ตัวซ่อน/แสดงเมนูและปุ่ม สิทธิ์จริงทุกชุดตัดสินที่ฐานข้อมูล (ดูข้อจำกัดในหัวข้อ "RubberFlow MES" ของ README)
// ทุก action เดินผ่าน run() ที่ clone state ก่อน แล้วบันทึกเฉพาะเมื่อกฎผ่าน · โครงโหมดฐานข้อมูลเดียวกับ modules/bom-store.js
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const STATE_KEY = "mnp-rubberflow-v1";
  const USER_KEY = "mnp-rubberflow-user";
  const LOCAL_KEY = "mnp-rubberflow-local-v1"; // รุ่นก่อนหน้าเก็บล็อตวัตถุดิบ ใบเบิก ล็อตผลิต ฯลฯ ไว้ที่นี่ · ตอนนี้โหมดฐานข้อมูลไม่อ่านและไม่แตะคีย์นี้
  const STATE_VERSION = 2; // 2: สูตรผสมสองขั้น (stages) ไม่มีชื่อสูตร/ชื่อสินค้า · state เดิมของเบราว์เซอร์ถูกสร้างใหม่จากชุดสาธิต

  // เมนูของโมดูล (id = ค่า p= ใน URL) เรียงตามกลุ่มที่แสดงในแถบข้าง
  const MODULES = Object.freeze([
    { id: "dashboard", label: "ภาพรวม RB", group: "ภาพรวม" },
    { id: "work", label: "งานของฉัน", group: "ภาพรวม" },
    { id: "orders", label: "ใบสั่งผลิต", group: "ใบสั่งผลิตและสูตร" },
    { id: "recipes", label: "สูตรยาง", group: "ใบสั่งผลิตและสูตร" },
    { id: "gantt", label: "แผนผลิต", group: "ใบสั่งผลิตและสูตร" },
    { id: "requisition", label: "เบิกเคมี", group: "สายการผลิต" },
    { id: "mixing", label: "1 · ผสมยาง", group: "สายการผลิต" },
    { id: "extrusion", label: "2 · ฉีดขึ้นรูป", group: "สายการผลิต" },
    { id: "curing", label: "3 · อบยาง", group: "สายการผลิต" },
    { id: "finishing", label: "4 · ส่งมอบและบรรจุ", group: "สายการผลิต" },
    { id: "wip", label: "ใบส่งมอบเดิม", group: "สายการผลิต" },
    { id: "ncr", label: "NCR ที่ RB ต้องตอบ", group: "คุณภาพ" },
    { id: "warehouse", label: "คลังเคมี RB", group: "คลังเคมีและเครื่องมือ" },
    { id: "molds", label: "แม่พิมพ์และหัวดาย", group: "คลังเคมีและเครื่องมือ" },
    { id: "audit", label: "บันทึกการใช้งาน", group: "คลังเคมีและเครื่องมือ" },
  ].map((entry) => Object.freeze(entry)));
  const MODULE_IDS = Object.freeze(MODULES.map((entry) => entry.id));
  const GROUPS = Object.freeze([...new Set(MODULES.map((entry) => entry.group))]);
  const findModule = (id) => MODULES.find((entry) => entry.id === String(id ?? "")) ?? null;

  // คลังเคมีของ RB (20261220010000) เป็นแท็บแรกของหน้า p=warehouse (ไม่มีเมนูของตัวเอง): ยอดเคมีที่ RB รับจาก ST ต่อล็อต · ขอเบิก / คืนให้ ST · นับยอด · ใช้จริงเทียบสูตร
  // เห็นแท็บนี้ = บทบาทที่เคยเห็นหน้า rbstore (ผู้ดูแล ผู้จัดการ ฝ่ายวางแผน พนักงานผสมยาง แผนก RB) · บทบาทอื่นเห็นหน้าคลังที่รายการวัตถุดิบ
  const RB_STORE_ROLES = Object.freeze(["admin", "manager", "planner", "mixer", "rb"]);

  const ROLES = Object.freeze({
    admin: { label: "ผู้ดูแลระบบ", modules: MODULE_IDS },
    manager: { label: "ผู้จัดการโรงงาน", modules: Object.freeze(MODULE_IDS.filter((id) => id !== "audit")) },
    planner: { label: "ฝ่ายวางแผนการผลิต", modules: Object.freeze(["dashboard", "work", "orders", "recipes", "wip", "ncr", "warehouse"]) },
    store: { label: "เจ้าหน้าที่คลัง", modules: Object.freeze(["dashboard", "requisition", "warehouse", "wip"]) },
    mixer: { label: "พนักงานผสมยาง", modules: Object.freeze(["dashboard", "requisition", "mixing", "wip", "warehouse"]) },
    extruder: { label: "พนักงานฉีดยาง", modules: Object.freeze(["dashboard", "extrusion", "wip", "molds"]) },
    curer: { label: "พนักงานอบยาง", modules: Object.freeze(["dashboard", "curing", "wip", "molds"]) },
    finisher: { label: "พนักงานตกแต่ง/บรรจุ", modules: Object.freeze(["dashboard", "finishing", "wip", "warehouse"]) },
    qc: { label: "วิศวกรควบคุมคุณภาพ", modules: Object.freeze(["dashboard", "recipes", "warehouse", "molds", "wip"]) },
    // บัญชีทดสอบของโหมดฐานข้อมูล (personaUser): พนักงานแผนก RB ทำงานสายผลิตทั้งสาย รวมรับมอบ WIP ระหว่างสถานี (20261204010000) · แผนกอื่นดูได้อย่างเดียว
    // แผนก SR / WH เปิดหน้า RubberFlow ไม่ได้ในโหมดฐานข้อมูล (canOpenRubberFlowPage = RB · PP · ผู้จัดการ) จึงไม่มีบทบาทเมนูของตัวเองแล้ว (เดิม sr / warehouse) · ทำงานที่โมดูล SR / WH
    rb: { label: "พนักงานแผนก RB", modules: Object.freeze(["dashboard", "work", "orders", "recipes", "requisition", "mixing", "extrusion", "curing", "finishing", "wip", "ncr", "warehouse", "molds"]) },
    viewer: { label: "ดูข้อมูลอย่างเดียว", modules: Object.freeze(["dashboard", "work", "orders", "recipes", "wip", "warehouse"]) },
  });

  // กล่องสินค้าของคลังสินค้าสำเร็จรูป (ตรงกับ private.rf_save_boxes ของ 20261207010000) รับผู้ใช้ทั้งรูปของ RubberFlow (personaUser: role / dept / roleCode / whHead)
  // และของ BOM (modules/bom-store.js personaUser: role / dept / roleCode) · admin = รหัสบทบาท admin · ฐานข้อมูลตัดสินจริงอีกครั้ง
  const isAdminUser = (user) => user?.role === "admin" || user?.roleCode === "admin";
  const isWhUser = (user) => String(user?.dept ?? "").toUpperCase() === "WH";
  // รับกล่องเข้าคลัง / ส่งมอบให้ลูกค้า: แผนก WH ทุกบทบาท หรือ admin
  const canReceiveBoxes = (user) => Boolean(user) && (isAdminUser(user) || isWhUser(user));
  // ย้อนการรับเข้า (ทั้งล็อต) / ย้อนการส่งมอบ (รายกล่อง) พร้อมเหตุผล: ผู้จัดการแผนก (department_manager) ของแผนก WH หรือ admin
  const canReverseBoxes = (user) => Boolean(user) && (isAdminUser(user) || (isWhUser(user) && (user.whHead === true || user.roleCode === "department_manager")));

  // ฝ่ายวางแผนคลังเคมี (ตรงกับ private.rf_chem_planner ของ 20261220010000): แผนก PP ทุกบทบาท หรือ admin / ผู้ช่วยผู้จัดการโรงงานขึ้นไป
  // ไม่ใช่ user.planner (bom_can_edit รวมผู้จัดการแผนกทุกแผนกในสายผลิต) · นับคลัง RB = กลุ่มนี้ หรือผู้จัดการแผนก (department_manager) ของแผนก RB
  const CHEM_PLAN_ROLE_CODES = Object.freeze(["admin", "assistant_factory_manager", "factory_manager", "general_manager"]);
  const isChemPlanner = (user) => Boolean(user) && (user.role === "admin" || CHEM_PLAN_ROLE_CODES.includes(user.roleCode) || String(user.dept ?? "").toUpperCase() === "PP");
  const isRbCountHead = (user) => Boolean(user?.rb) && user.roleCode === "department_manager";

  // สิทธิ์ย่อยของปุ่มในหน้า (ซ่อน/แสดงเท่านั้น) · โหมดสาธิตตามบทบาท · ผู้ใช้โหมดฐานข้อมูล (db) ตามตัวกำกับ planner / rb / rbHead ที่ตรงกับกฎของฐานข้อมูล
  const PLAN_ROLES = Object.freeze(["admin", "manager", "planner"]);
  const qaRelease = (user) => Boolean(root.MNP_RUBBERFLOW_RULES?.canQaRelease?.(user));
  const canSetTolerance = (user) => Boolean(root.MNP_RUBBERFLOW_RULES?.canSetTolerance?.(user));
  const CAN = Object.freeze({
    approveRecipe: Object.freeze(["admin", "manager", "qc"]),
    releaseOrder: PLAN_ROLES, // ปล่อยผลิต (ที่โมดูล BOM · โรงงานขั้น 6)
    createOrder: PLAN_ROLES, // เปิดใบสั่งผลิต (ที่โมดูล BOM · โรงงานขั้น 6)
    workOrder: PLAN_ROLES, // พัก/ผลิตต่อ/ปิดงาน/ยกเลิกใบสั่งผลิต
    editMaster: Object.freeze(["admin", "manager", "planner", "qc"]), // วัตถุดิบ / ร่างสูตร
    qcDecision: Object.freeze(["admin", "manager", "qc"]),
    qaRelease: Object.freeze(["admin", "manager", "qc"]), // ปล่อยล็อตที่กัก (โหมดสาธิต: ผู้จัดการ / QC แทนหัวหน้า QA)
    releaseMaterial: Object.freeze(["admin", "manager", "qc"]), // ปลดกักกันวัตถุดิบ (โหมดสาธิต: ผู้จัดการ / QC แทนหัวหน้า QA / หัวหน้า ST)
    holdMaterial: Object.freeze(["admin", "manager", "qc"]), // กักกันล็อตวัตถุดิบ
    skipRest: Object.freeze(["admin", "manager", "qc"]), // ข้ามเวลาตาก (พร้อมเหตุผล): ผู้จัดการ / QC แทนหัวหน้า RB และ QA ของโหมดฐานข้อมูล
    returnRequisition: Object.freeze(["admin", "manager", "store"]), // รับเคมีที่เบิกไปแล้วคืนเข้าล็อตเดิม (WO ถูกยกเลิก): เจ้าหน้าที่คลัง
    fixRecord: Object.freeze(["admin", "manager"]), // แก้ไข / ยกเลิกล็อต ใบส่งมอบ ใบเบิกที่บันทึกแล้ว (โหมดสาธิต: ผู้จัดการแทนหัวหน้า RB)
    extraRequisition: Object.freeze(["admin", "manager"]), // เบิกเกินใบสั่งผลิต (โหมดสาธิต: ผู้จัดการแทนหัวหน้า RB)
    // ใบมาตรฐานการผลิต (โหมดสาธิต: ผู้จัดการแทนหัวหน้า RB · QC แทนหัวหน้า QA)
    draftStandard: Object.freeze(["admin", "manager", "planner", "mixer", "extruder", "curer"]),
    setTolerance: Object.freeze(["admin", "manager", "qc"]),
    saveStandard: Object.freeze(["admin", "manager", "planner", "mixer", "extruder", "curer", "qc"]),
    approveStandard: Object.freeze(["admin", "manager"]),
  });
  const DB_CAN = Object.freeze({
    approveRecipe: (user) => Boolean(user.rbHead),
    // เปิดใบสั่งผลิตใหม่และปล่อยผลิต (planned → released) = กลุ่มวางแผนเท่านั้น (โรงงานขั้น 6) · แผนก RB และหัวหน้า RB เริ่มงาน พัก ผลิตต่อ ปิดงานได้ตามเดิม
    releaseOrder: (user) => Boolean(user.planner),
    createOrder: (user) => Boolean(user.planner),
    workOrder: (user) => Boolean(user.planner || user.rb),
    editMaster: (user) => Boolean(user.planner || user.rb),
    qcDecision: (user) => Boolean(user.planner || user.qa), // บันทึกผลตรวจ / เปิด-ปิด NCR / ตัดสินล็อต
    qaRelease: (user) => qaRelease(user), // ผลตรวจผ่าน/ไม่ผ่านของล็อตที่กัก: หัวหน้า QA หรือผู้จัดการโรงงานขึ้นไปเท่านั้น (นิยามเดียว rules.canQaRelease) · พนักงาน QA บันทึก "กักต่อ" ได้
    releaseMaterial: (user) => Boolean(root.MNP_RUBBERFLOW_RULES?.canReleaseMaterial?.(user)), // ปลดกักกันวัตถุดิบ: หัวหน้า QA หรือหัวหน้า ST หรือผู้จัดการโรงงานขึ้นไป (นิยามเดียว rules.canReleaseMaterial)
    holdMaterial: (user) => Boolean(user.planner || user.st || user.qa),
    skipRest: (user) => Boolean(user.rbHead || user.qa), // ข้ามเวลาตากพร้อมเหตุผล: หัวหน้า RB (รวมผู้ช่วยผู้จัดการโรงงานขึ้นไปและ admin) หรือแผนก QA (20261128010000) · ฐานข้อมูลประทับเวลาและผู้ข้ามเอง
    returnRequisition: (user) => Boolean(user.st || user.role === "admin"), // รับเคมีที่เบิกไปแล้วคืนเข้าล็อตเดิมเมื่อ WO ถูกยกเลิก: แผนก ST (admin ไว้แก้ปัญหา)
    // ชุดที่ย้ายขึ้นฐานข้อมูลในขั้นที่ 2: โหมดสาธิตไม่จำกัดสิทธิ์ของปุ่มเหล่านี้ (ไม่อยู่ใน CAN)
    receiveMaterial: (user) => Boolean(user.st || user.role === "admin"), // รับวัตถุดิบเข้าคลัง (รวมรับเข้าตามใบสั่งซื้อ): แผนก ST เท่านั้น (admin ไว้แก้ปัญหา) ตาม 20261119010000_rf_purchase_by_st.sql
    requisition: (user) => Boolean(user.planner || user.rb), // เบิกเคมี (สร้างใบเบิกและจ่ายทันที) · จ่ายใบเก่าที่ค้างชั่ง
    station: (user) => Boolean(user.planner || user.rb), // บันทึกผสม/ฉีด/อบ/ตกแต่ง ทำความสะอาดแม่พิมพ์
    sendTransfer: (user) => Boolean(user.planner || user.rb), // สร้างใบส่งมอบ WIP
    receiveTransfer: (user) => Boolean(user.planner || user.rb), // รับมอบ WIP ระหว่างสถานี: แผนก RB (20261204010000 · เดิมแผนก SR)
    // กล่องสินค้า (20261207010000): รับเข้าคลัง / ส่งมอบให้ลูกค้า = แผนก WH ทุกบทบาท หรือ admin (กลุ่มวางแผนดูอย่างเดียว) · ย้อน = ผู้จัดการแผนก WH หรือ admin
    receiveBoxes: (user) => canReceiveBoxes(user),
    shipBoxes: (user) => canReceiveBoxes(user),
    reverseBoxes: (user) => canReverseBoxes(user),
    fillNcr: (user) => Boolean(user.planner || user.qa || user.rb), // กรอกการแก้ไข/ป้องกันของ NCR ที่เปิดอยู่
    editMold: (user) => Boolean(user.planner || user.rb),
    purchase: (user) => Boolean(user.st || user.role === "admin"), // สั่งซื้อวัตถุดิบ (สร้างใบสั่งซื้อ): แผนก ST เท่านั้น (admin ไว้แก้ปัญหา)
    cancelPurchase: (user) => Boolean(user.st || user.role === "admin"), // ยกเลิกใบสั่งซื้อ
    viewPurchase: (user) => Boolean(user.planner || user.rb || user.st), // เปิดหน้าต่างดูว่าขาดอะไร (กลุ่มวางแผนและ RB ดูได้ สั่งไม่ได้)
    // คลังเคมี ST / RB (20261220010000 · ตรงกับ private.rf_save_chem_docs): โหมดสาธิตไม่จำกัดสิทธิ์ของปุ่มเหล่านี้
    requestChem: (user) => Boolean(isChemPlanner(user) || user.rb), // ขอเบิกเคมีจาก ST · ยกเลิกใบที่ยังไม่จ่าย · คืนเคมีให้ ST · คืนใบเบิกคลัง RB ของ WO ที่ยกเลิกหรือปิดแล้ว: แผนก RB หรือฝ่ายวางแผนคลังเคมี
    issueChem: (user) => Boolean(user.st || user.role === "admin"), // จ่ายเคมีตามใบขอเบิก · ปิดยอดที่เหลือ · รับคืนทั้งใบ · ปฏิเสธใบคืน
    countRb: (user) => Boolean(isChemPlanner(user) || isRbCountHead(user)), // นับ / ปรับยอดคลัง RB: ผู้จัดการแผนก RB หรือฝ่ายวางแผนคลังเคมี (พนักงาน RB และผู้จัดการแผนกอื่นนับไม่ได้)
    // แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (batch 1): หัวหน้า RB เท่านั้น (rbHead = private.rf_is_rb_head ตัวเดียวกับอนุมัติสูตรและข้ามเวลาตาก) · ไม่ใช่ "ของตัวเองวันเดียวกัน"
    fixRecord: (user) => Boolean(user.rbHead),
    extraRequisition: (user) => Boolean(user.rbHead), // เบิกเกินใบสั่งผลิต: หัวหน้า RB เท่านั้น
    // ใบมาตรฐานการผลิต (20270310010000): ร่าง = RB / ฝ่ายวางแผน · ค่าเผื่อ = หัวหน้า RB หรือหัวหน้า QA (นิยามเดียว rules.canSetTolerance) · อนุมัติ = หัวหน้า RB
    draftStandard: (user) => Boolean(user.planner || user.rb),
    setTolerance: (user) => canSetTolerance(user),
    saveStandard: (user) => Boolean(user.planner || user.rb) || canSetTolerance(user), // เปิดฟอร์มแก้ร่างได้ (ช่องที่แก้ได้ตามสองสิทธิ์ข้างบน)
    approveStandard: (user) => Boolean(user.rbHead),
  });

  // ปุ่ม/ฟอร์มของคำสั่งแต่ละตัวต้องมีสิทธิ์ข้อใด (module-rubberflow.js ซ่อนปุ่ม/ปิดฟอร์มที่ไม่ใช่สิทธิ์ของบัญชี · ฐานข้อมูลตัดสินจริงอีกครั้ง) · คำสั่งที่ไม่อยู่ในตารางนี้ไม่ถูกจำกัดที่หน้าจอ
  const ACTION_RIGHT = Object.freeze({
    receiveMaterial: "receiveMaterial", setMaterialLotStatus: "holdMaterial", createRequisition: "requisition", issueRequisition: "requisition",
    recordMixing: "station", endRest: "skipRest", returnRequisition: "returnRequisition", recordExtrusion: "station", recordCuring: "station", recordFinishing: "station", cleanMold: "station",
    createTransfer: "sendTransfer", receiveTransfer: "receiveTransfer", shipBoxes: "shipBoxes", addQcRecord: "qcDecision", createNcr: "qcDecision", closeNcr: "qcDecision",
    receiveBoxes: "receiveBoxes", reverseBoxReceipt: "reverseBoxes", reverseBoxShip: "reverseBoxes",
    updateNcr: "fillNcr", saveMold: "editMold",
    createPurchaseOrder: "purchase", receivePurchaseLine: "receiveMaterial", closePurchaseLine: "receiveMaterial", cancelPurchaseOrder: "cancelPurchase",
    saveMaterial: "editMaster", createRecipe: "editMaster", saveRecipe: "editMaster", approveRecipe: "approveRecipe", createOrder: "createOrder",
    requestChemicals: "requestChem", cancelChemicalRequest: "requestChem", returnChemicals: "requestChem",
    issueChemicals: "issueChem", closeChemicalRequest: "issueChem", receiveChemicalReturn: "issueChem", rejectChemicalReturn: "issueChem", countRbStock: "countRb",
    correctLot: "fixRecord", cancelLot: "fixRecord", correctTransfer: "fixRecord", cancelTransfer: "fixRecord", cancelRequisition: "fixRecord",
    saveStandard: "saveStandard", approveStandards: "approveStandard", saveStandardTol: "setTolerance",
  });
  // dialog ที่เปิดจากปุ่ม → คำสั่งที่ dialog นั้นส่ง
  const DIALOG_ACTION = Object.freeze({
    receiveMaterial: "receiveMaterial", createRequisition: "createRequisition", transfer: "createTransfer", receive: "receiveTransfer", qcRecord: "addQcRecord", ncr: "createNcr",
    purchase: "createPurchaseOrder", receivePurchase: "receivePurchaseLine", closePurchase: "closePurchaseLine", skipRest: "endRest", returnRequisition: "returnRequisition",
    moldEdit: "saveMold", materialEdit: "saveMaterial", createOrder: "createOrder", recipeEdit: "saveRecipe", recipeStandards: "saveRecipe",
    // คลังเคมี ST / RB (20261220010000): ขอเบิก คืน นับ (หน้าคลังเคมี RB) · จ่าย ปิดยอด ไม่รับคืน (โมดูล ST #/st)
    chemRequest: "requestChemicals", chemReturn: "returnChemicals", rbCount: "countRbStock", chemIssue: "issueChemicals", chemClose: "closeChemicalRequest", chemReject: "rejectChemicalReturn",
    // แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (หัวหน้า RB · batch 1)
    lotFix: "correctLot", lotCancel: "cancelLot", transferFix: "correctTransfer", transferCancel: "cancelTransfer", requisitionCancel: "cancelRequisition",
    standardApprove: "approveStandards", standardTols: "saveStandardTol", extraRequisition: "createRequisition",
  });
  const rightForAction = (name) => ACTION_RIGHT[name] ?? null;
  // คืนใบเบิกของ WO ที่ยกเลิก (ใบคลัง RB: หรือปิดแล้ว): สิทธิ์ขึ้นกับคลังของใบ (20261220010000) · ใบคลัง RB = ฝ่ายวางแผนคลังเคมี / RB (requestChem) · ใบเดิมคลัง ST = ST / admin (returnRequisition)
  const rightForRequisitionReturn = (requisition) => (requisition?.store === "RB" ? "requestChem" : "returnRequisition");
  const rightForDialog = (name) => (DIALOG_ACTION[name] ? ACTION_RIGHT[DIALOG_ACTION[name]] ?? null : null);

  const can = (user, permission) => {
    if (!user) return false;
    if (user.db && DB_CAN[permission]) return Boolean(DB_CAN[permission](user));
    if (!(permission in CAN) && permission in DB_CAN) return true; // โหมดสาธิตไม่จำกัดสิทธิ์ของปุ่มที่มีเฉพาะโหมดฐานข้อมูล
    return (CAN[permission] ?? []).includes(user.role);
  };
  // โหมดฐานข้อมูล: บันทึกการใช้งานอ่านได้ทุกบัญชีทดสอบ (ข้อมูลหลักอยู่ในฐานข้อมูลที่ทุกคนเห็นร่วมกัน เหมือนหน้าบันทึกการใช้งานของ BOM)
  // กลุ่มวางแผน (role planner) ทำได้ทุกอย่างในฐานข้อมูล จึงเห็นทุกหน้าเหมือนผู้จัดการ · เซิร์ฟเวอร์ยังเป็นด่านตัดสินสิทธิ์ · โหมดสาธิตเมนูเดิม
  // แผนผลิต (gantt · modules/gantt-pages.js) อ่านอย่างเดียวและอยู่หลังประตูของหน้า RubberFlow อยู่แล้ว (canOpenRubberFlowPage) จึงเปิดได้ทุกบทบาทที่เปิดโมดูลนี้ได้
  const ALL_ROLE_PAGES = Object.freeze(["gantt"]);
  const canSee = (user, moduleId) => Boolean(user) && Boolean(ROLES[user.role]) && (ALL_ROLE_PAGES.includes(moduleId) || ROLES[user.role].modules.includes(moduleId) || (Boolean(user.db) && (moduleId === "audit" || user.role === "planner")));
  const canSeeRbStore = (user) => Boolean(user) && Boolean(ROLES[user.role]) && RB_STORE_ROLES.includes(user.role);
  // พนักงาน RB (ไม่ใช่หัวหน้า) เปิดมาเจอ "งานของฉัน" · หัวหน้า RB ฝ่ายวางแผน และผู้จัดการเจอภาพรวมเหมือนเดิม
  const isRbStaff = (user) => user?.role === "rb" && !user.rbHead;
  const homeOf = (user) => (isRbStaff(user) ? "work" : user && ROLES[user.role] ? ROLES[user.role].modules[0] : "dashboard");

  // state ที่อ่านจาก storage ต้องมีโครงครบ ไม่เช่นนั้นถือว่าเสีย (สร้างชุดสาธิตใหม่)
  const LISTS = ["users", "materials", "materialLots", "recipes", "orders", "requisitions", "lots", "transfers", "fgBoxes", "qcRecords", "ncrs", "molds", "audit"];
  const isValidState = (value) => Boolean(value) && typeof value === "object" && value.version === STATE_VERSION
    && typeof value.counters === "object" && value.counters !== null && LISTS.every((key) => Array.isArray(value[key]));

  function readJson(storage, key) {
    try {
      const raw = storage?.getItem?.(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function writeJson(storage, key, value) {
    try {
      if (value === null) storage?.removeItem?.(key);
      else storage?.setItem?.(key, JSON.stringify(value));
      return true;
    } catch {
      return false; // storage เต็ม/ปิดอยู่: หน้ายังทำงานต่อได้ในหน่วยความจำ
    }
  }

  const clone = (value) => (typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value)));

  // ---------- โหมดฐานข้อมูล (remote): ข้อมูลทั้ง 16 ชุดอยู่ใน Supabase ----------
  // วัตถุดิบ (materials) · สูตรยางทุก revision (recipes) · ใบสั่งผลิต WO (orders) · ล็อตวัตถุดิบ (materialLots) · ใบเบิก (requisitions) · ล็อตผลิต MX/EX/CU/FN (lots) ·
  // ใบส่งมอบ WIP (transfers) · กล่องสินค้า (fgBoxes) · ผลตรวจ QC (qcRecords) · NCR (ncrs) · แม่พิมพ์/หัวดาย (molds) · ใบสั่งซื้อ (purchaseOrders) ·
  // เอกสารคลังเคมี ST / RB (chemDocs: ใบขอเบิก CR ใบคืน CT ใบนับคลัง RB CC · 20261220010000) · สเปกการอบต่อรหัสยาง (cureSpecs · ฐานข้อมูลรุ่นก่อนไม่ส่ง = ว่าง) — ไม่มีชุดไหนเหลืออยู่ในเครื่อง
  // ชนกันรายระเบียน ไม่ใช่ทั้งชุด · เลขเอกสาร WO/REQ/MX/EX/CU/FN/TR/QC/NCR/RM ออกจากข้อมูลที่มีในฐานข้อมูล (เลขสูงสุดของวันนั้น + 1 · action ส่ง ctx.remote) ซ้ำ = ฐานข้อมูลตอบ RF_STALE
  // ตัวเลขที่ฐานข้อมูลคำนวณเอง (สต็อกล็อตหลังชั่ง ยอดส่งต่อ/คงเหลือของใบส่งมอบ ยอดผลิตของใบสั่งผลิต การใช้แม่พิมพ์) action ยังคำนวณสำเนาของตัวเองให้หน้าจอเห็นทันที — ส่วนต่างที่ตอบกลับแก้ให้ตรงของจริง
  const REMOTE_LISTS = Object.freeze(["materials", "recipes", "orders", "materialLots", "requisitions", "lots", "transfers", "fgBoxes", "qcRecords", "ncrs", "molds", "purchaseOrders", "chemDocs", "cureSpecs", "standards", "standardTols"]);
  // ชุดที่ส่งขึ้นฐานข้อมูลเฉพาะบางช่อง (ที่เหลือเป็นของเซิร์ฟเวอร์: Rev. ผู้แก้ เวลา ประวัติค่าเผื่อ) · cureSpecs อ่านอย่างเดียวตั้งแต่ 20270310010000
  const MASTER_PAYLOAD = Object.freeze({
    standards: ({ id, itemCode, color, customer, status, values, issues }) => ({ id, itemCode, color, customer, status, values, issues }),
    standardTols: ({ id, tol }) => ({ id, tol }),
  });
  const compareKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // กุญแจของระเบียน: วัตถุดิบ = code · สูตร = รหัส + revision · ล็อตวัตถุดิบ = lotNo · ที่เหลือ = id
  const byId = (record) => record.id;
  const MASTER_KEY = Object.freeze({
    materials: (record) => record.code,
    recipes: (record) => `${record.id}\u0000${String(Number(record.revision) || 0).padStart(6, "0")}`,
    orders: byId,
    materialLots: (record) => record.lotNo,
    requisitions: byId,
    lots: byId,
    transfers: byId,
    fgBoxes: byId,
    qcRecords: byId,
    ncrs: byId,
    molds: byId,
    purchaseOrders: byId,
    chemDocs: byId,
    cureSpecs: byId,
    standards: byId,
    standardTols: byId,
  });
  const deleteKey = (list, target) => (list === "recipes" ? MASTER_KEY.recipes(target ?? {}) : String(target?.code ?? target?.lotNo ?? target?.id ?? ""));

  function sameValue(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) return a.length === b.length && a.every((value, index) => sameValue(value, b[index]));
    const keys = Object.keys(a).filter((key) => a[key] !== undefined);
    const otherKeys = Object.keys(b).filter((key) => b[key] !== undefined);
    return keys.length === otherKeys.length && keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
  }
  // ส่วนต่างของข้อมูลหลักก่อน/หลังรัน action → p_changes ของ app_rf_save (ระเบียนที่เพิ่ม/เปลี่ยน ส่งทั้งระเบียน · ขั้นนี้ไม่มีการลบ)
  function diffMaster(before, after) {
    const changes = {};
    for (const list of REMOTE_LISTS) {
      const key = MASTER_KEY[list];
      const old = new Map((before[list] ?? []).map((record) => [key(record), record]));
      const upsert = [];
      const sent = MASTER_PAYLOAD[list] ?? ((record) => record);
      for (const record of after[list] ?? []) if (!old.has(key(record)) || !sameValue(old.get(key(record)), record)) upsert.push(clone(sent(record)));
      if (upsert.length) changes[list] = { upsert };
    }
    return changes;
  }
  const hasChanges = (changes) => Object.keys(changes).length > 0;

  function normalizeDelta(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || !Number.isFinite(Number(value.version)) || !value.changes || typeof value.changes !== "object") {
      throw new Error("ข้อมูลส่วนต่าง RubberFlow จากฐานข้อมูลอยู่ในรูปแบบที่ไม่รู้จัก");
    }
    const changes = {};
    for (const list of REMOTE_LISTS) {
      const entry = value.changes[list];
      changes[list] = { upsert: Array.isArray(entry?.upsert) ? entry.upsert : [], delete: Array.isArray(entry?.delete) ? entry.delete : [] };
    }
    return { version: Number(value.version), epoch: typeof value.epoch === "string" ? value.epoch : null, changes };
  }
  // รวมส่วนต่างของชุดเดียวเข้ากับระเบียนปัจจุบันตามกุญแจ (ลบก่อน แล้วระเบียนใหม่ทับ) · changed = เนื้อหาต่างจากที่มีอยู่จริง · ชุดที่ไม่มีส่วนต่าง = คืนอาร์เรย์เดิม
  function applyEntry(list, current, entry, copy) {
    if (!entry.upsert.length && !entry.delete.length) return { records: current, changed: false };
    const key = MASTER_KEY[list];
    const byKey = new Map(current.map((record) => [key(record), record]));
    let changed = false;
    for (const target of entry.delete) if (byKey.delete(deleteKey(list, target))) changed = true;
    for (const record of entry.upsert) {
      const id = key(record);
      if (!byKey.has(id) || !sameValue(byKey.get(id), record)) changed = true;
      byKey.set(id, copy ? clone(record) : record);
    }
    return { records: [...byKey.entries()].sort((a, b) => compareKey(a[0], b[0])).map(([, record]) => record), changed };
  }

  // RF_USED_DOWNSTREAM <kind>:<เลขที่> (batch 1) → ข้อความที่บอกว่ารายการใดใช้อยู่และต้องยกเลิกอะไรก่อน (ข้อความชุดเดียวกับ rules.downstreamText)
  const DOWNSTREAM = /RF_USED_DOWNSTREAM\s+(transfer|lot|sr|wh):([A-Za-z0-9._-]+)/;
  function downstreamMessage(haystack) {
    const match = DOWNSTREAM.exec(haystack);
    const text = match ? root.MNP_RUBBERFLOW_RULES?.downstreamText?.(match[1], match[2]) : null;
    return text || "ทำรายการไม่ได้ เพราะมีรายการปลายทางใช้รายการนี้อยู่ ให้ยกเลิกรายการปลายทางก่อน";
  }
  // ข้อผิดพลาดของ RPC RubberFlow → ข้อความไทยสั้นๆ (ไม่แสดงข้อความดิบของฐานข้อมูล) · code ของ Error คือรหัสที่ฐานข้อมูลส่งมา
  function mapRemoteError(error, fallback = "บันทึกข้อมูล RubberFlow ไม่สำเร็จ ลองใหม่อีกครั้ง") {
    const haystack = `${error?.code ?? ""} ${error?.message ?? ""} ${error?.details ?? ""} ${typeof error === "string" ? error : ""}`;
    const code = /RF_[A-Z0-9_]+/.exec(haystack)?.[0] ?? (/BOM_[A-Z0-9_]+/.exec(haystack)?.[0]) ?? (/NOT_AUTHORIZED|SANDBOX_NOT_ACTIVE/.exec(haystack)?.[0]) ?? (/PGRST202|42883/.test(haystack) ? "RF_NOT_DEPLOYED" : "RF_REMOTE_FAILED");
    const message = {
      RF_TEST_MODE_ONLY: "ข้อมูล RubberFlow ใช้ได้เฉพาะผู้ดูแลระบบในโหมดทดสอบ",
      RF_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ใน RubberFlow (สั่งซื้อ รับวัตถุดิบ ตรวจสอบรับเข้าและยกเลิกใบสั่งซื้อ: คลังวัตถุดิบ (ST) เท่านั้น · เบิกเคมี ผลิต ส่งมอบและรับมอบ WIP: แผนก RB · รับกล่องเข้าคลังและส่งมอบให้ลูกค้า: คลังสินค้าสำเร็จรูป (WH) หรือผู้ดูแลระบบ · ย้อนการรับเข้าหรือการส่งมอบกล่อง: ผู้จัดการแผนก WH หรือผู้ดูแลระบบ · ขอเบิกและคืนเคมี: แผนก RB · จ่ายเคมีและรับคืน: ST · นับคลังเคมี RB: ผู้จัดการแผนก RB หรือฝ่ายวางแผน · ผลตรวจและ NCR: QA · อนุมัติสูตร: ผู้จัดการแผนก RB ขึ้นไป · เปิดใบสั่งผลิตและปล่อยผลิต: ฝ่ายวางแผน (ที่โมดูล BOM) · งานอื่นฝ่ายวางแผนและผู้จัดการทำได้)",
      RF_STALE: "มีผู้อื่นบันทึกข้อมูล RubberFlow ไปก่อน (หรือเลขที่ซ้ำ) ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาลองทำรายการอีกครั้ง",
      RF_CONFLICT: "รายการนี้ซ้ำกับที่มีอยู่แล้ว ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาลองทำรายการอีกครั้ง",
      RF_QA_HEAD_ONLY: "เฉพาะหัวหน้า QA หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ ปล่อยล็อตที่กักหรือตัดสินผ่าน/ไม่ผ่านได้ (พนักงาน QA บันทึกกักต่อ/ตรวจซ้ำได้)",
      BOM_QA_HEAD_ONLY: "เฉพาะหัวหน้า QA หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ ตัดสินล็อตยางเส้นยาวที่กักได้",
      RF_MATERIAL_RELEASE_HEAD_ONLY: "ปลดกักกันวัตถุดิบได้เฉพาะหัวหน้า QA หัวหน้า ST หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ",
      RF_INVALID_TRANSITION: "รายการอยู่ในสถานะที่ทำรายการนี้ไม่ได้ (อาจมีผู้อื่นเปลี่ยนสถานะไปก่อน) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      RF_RESTING: "ยางยังตากไม่ครบเวลา ระบบโหลดเวลาล่าสุดให้แล้ว",
      RF_TRANSFER_CLOSED: "ไม่ต้องสร้างใบส่งมอบระหว่างสถานีแล้ว สถานีถัดไปหยิบล็อตที่ผ่านได้เลย",
      RF_RESET: "ข้อมูล RubberFlow ทดสอบถูกล้างและเริ่มใหม่แล้ว ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาลองทำรายการอีกครั้ง",
      RF_NOT_DEPLOYED: "ฐานข้อมูลยังไม่มีระบบ RubberFlow (ยังไม่ได้ติดตั้ง migration) ติดต่อผู้ดูแลระบบ",
      RF_REVISION_IMMUTABLE: "ฉบับที่อนุมัติหรือเลิกใช้แล้วแก้ไม่ได้ ให้ออกฉบับแก้ไขใหม่",
      RF_INVALID_SOURCE_JOB: "งาน BOM ที่ใช้สร้างใบสั่งผลิตนี้ใช้ไม่ได้แล้ว (อาจผูกกับ WO อื่นไปแล้ว หรือใบ PI ไม่อยู่ในสถานะผลิต) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      RF_INSUFFICIENT_STOCK: "สต็อกเคมีพร้อมใช้ไม่พอตามหลัก FEFO (ใบเบิกผสมใช้คลังเคมี RB ให้ขอเบิกจาก ST ก่อน · การจ่ายตามใบขอเบิกใช้คลัง ST · ไม่นับล็อตหมดอายุ กักกัน หรือที่ใบเบิกอื่นจองไว้) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      RF_OUT_OF_TOLERANCE: "น้ำหนักที่ชั่งอยู่นอกเกณฑ์ ฐานข้อมูลไม่รับ",
      RF_LOT_UNAVAILABLE: "ล็อตวัตถุดิบใช้ไม่ได้แล้ว (หมดอายุ กักกัน หรือคงเหลือไม่พอ) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      RF_INVALID_MATERIAL_LOT: "ข้อมูลล็อตวัตถุดิบไม่ถูกต้อง",
      RF_INVALID_CHEM: "ข้อมูลเอกสารคลังเคมีไม่ถูกต้อง (จำนวนต้องมากกว่า 0 ไม่เกินยอดคงค้างหรือยอดในคลัง RB รายการไม่ซ้ำ การปิดยอด ปฏิเสธใบคืน และการนับต้องมีเหตุผล 3-300 ตัวอักษร)",
      RF_INVALID_REQUISITION: "ข้อมูลใบเบิกไม่ถูกต้อง",
      RF_INVALID_STANDARD: "ใบมาตรฐานยังไม่ครบหรือมีค่าที่ใช้ไม่ได้ (ค่ามาตรฐานต้องมากกว่า 0 ค่าเผื่อต้องไม่ติดลบ และรหัสยางต้องมีใน BOM ก่อนอนุมัติ) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      RF_STD_COLOR_REQUIRED: "รหัสยางนี้มีใบมาตรฐานหลายสี กรุณาเลือกสีของยาง ระบบโหลดใบล่าสุดให้แล้ว",
      // ฐานข้อมูลไม่รับแถวที่ไม่มีคีย์ของรุ่นใหม่ (20270312010000) · ข้อความอยู่ในหน้าเว็บ หน้าที่เปิดค้างจากก่อนรุ่นนี้จึงยังแสดงข้อความเดิมของมัน
      RF_INVALID_LOT: "ข้อมูลล็อตผลิตไม่ถูกต้อง หรือหน้านี้เปิดค้างไว้ก่อนระบบอัปเดต กรุณาโหลดหน้าใหม่แล้วบันทึกอีกครั้ง",
      RF_INVALID_TRANSFER: "ข้อมูลใบส่งมอบไม่ถูกต้อง (ล็อตต้องผ่าน QC ครบเวลาตาก และปริมาณไม่เกินที่ส่งต่อได้)",
      RF_INVALID_BOX: "ข้อมูลกล่องสินค้าไม่ถูกต้อง (รับเข้าและย้อนรับเข้าต้องครบทุกกล่องของล็อต การย้อนต้องมีเหตุผล 3-300 ตัวอักษร)",
      RF_INVALID_ORDER: "ข้อมูลใบสั่งผลิตไม่ถูกต้อง หรือใบสั่งผลิตอยู่ในสถานะที่รับยอดผลิตไม่ได้",
      RF_INVALID_QC: "ข้อมูลผลตรวจ QC ไม่ถูกต้อง",
      RF_INVALID_NCR: "ข้อมูล NCR ไม่ถูกต้อง (การปิดเคสต้องมีทั้งการแก้ไขและการป้องกัน)",
      RF_INVALID_MOLD: "ข้อมูลแม่พิมพ์ไม่ถูกต้อง",
      RF_INVALID_PURCHASE: "ข้อมูลใบสั่งซื้อไม่ถูกต้อง (รายการต้องไม่ซ้ำและจำนวนมากกว่า 0 การรับเข้าต้องมีล็อตที่ตรงกับยอดที่รับครั้งนี้ การปิดยอดที่เหลือต้องมีเหตุผล 3-300 ตัวอักษร)",
      RF_INVALID_MATERIAL: "ข้อมูลวัตถุดิบไม่ถูกต้อง รหัสใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง และขีดล่าง (ไม่เกิน 40 ตัวอักษร) และต้องมีชื่อ",
      RF_REVISION_ORDER: "มีฉบับที่ใหม่กว่านี้แล้ว ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาออกฉบับแก้ไขใหม่อีกครั้ง",
      NOT_AUTHORIZED: "ล้างข้อมูล RubberFlow ทดสอบได้เฉพาะผู้ดูแลระบบในโหมดทดสอบ",
      SANDBOX_NOT_ACTIVE: "ต้องเข้าโหมดทดสอบ (เลือกบัญชีทดสอบ) ก่อนจึงล้างข้อมูล RubberFlow ทดสอบได้",
      RF_INVALID_CORRECTION: "ข้อมูลการแก้ไขไม่ถูกต้อง (ต้องมีเหตุผล 3-300 ตัวอักษร และต้องมีค่าที่เปลี่ยนจริง)",
      RF_BELOW_USED: "ปริมาณใหม่ต่ำกว่าที่ส่งต่อหรือใช้ไปแล้ว ให้ยกเลิกรายการปลายทางก่อน",
      RF_USED_DOWNSTREAM: downstreamMessage(haystack),
    }[code] ?? (code.startsWith("RF_INVALID") || code.startsWith("BOM_") ? `ข้อมูลไม่ผ่านการตรวจของฐานข้อมูล (${code})` : fallback);
    return Object.assign(new Error(message), { code });
  }
  // การชน: ระเบียนที่แตะถูกผู้อื่นแก้ไปก่อน · เวอร์ชันฐานไม่ตรงฐานข้อมูล · เลขซ้ำ · สถานะเปลี่ยนไปแล้ว · งาน BOM ที่ผูกเปลี่ยนไป → ตามทันฐานข้อมูลก่อนให้ผู้ใช้ทำรายการใหม่
  // RF_USED_DOWNSTREAM / RF_BELOW_USED (batch 1): ปลายทางที่หน้าจอยังไม่เห็นอาจเพิ่งถูกผู้อื่นบันทึก จึงตามทันเหมือนการชน · RF_INVALID_CORRECTION = ข้อมูลที่ส่งผิดเอง ไม่ใช่การชน
  const CONFLICT_CODES = Object.freeze(["RF_STALE", "RF_INVALID_PAYLOAD", "RF_CONFLICT", "RF_INVALID_TRANSITION", "RF_INVALID_SOURCE_JOB", "RF_REVISION_ORDER", "RF_RESET", "RF_INSUFFICIENT_STOCK", "RF_LOT_UNAVAILABLE", "RF_USED_DOWNSTREAM", "RF_BELOW_USED", "RF_RESTING", "RF_INVALID_STANDARD", "RF_STD_COLOR_REQUIRED"]);

  // พนักงานที่ล็อกอิน (state.employee ของ app.js: บัญชีทดสอบในโหมดทดสอบ หรือพนักงานจริง) → ผู้ใช้ของ RubberFlow
  // planner = กลุ่มวางแผน (admin · ผู้ช่วยผู้จัดการโรงงานขึ้นไป · ผู้จัดการแผนกในสายผลิต · แผนก PP ตรงกับ private.bom_can_edit) ทำได้ทุกอย่างของข้อมูลหลัก · rb = สมาชิกแผนก RB ทุกตำแหน่ง · rbHead = หัวหน้า RB ขึ้นไป (อนุมัติสูตร ปล่อยผลิต)
  // role ใช้เลือกเมนูเท่านั้น: admin → admin · กลุ่มวางแผนตามตำแหน่ง → manager · PP → planner · RB → rb · ST → store · QA → qc · SR → sr (ดูอย่างเดียว) · WH → warehouse · อื่นๆ → ดูอย่างเดียว
  // st / sr / wh / qa = สมาชิกแผนกนั้น (ทุกตำแหน่ง) ใช้ซ่อน/แสดงปุ่ม · สิทธิ์จริงอยู่ที่ฐานข้อมูล
  const PLANNER_ROLE_CODES = Object.freeze(["assistant_factory_manager", "factory_manager", "general_manager"]);
  // ผู้จัดการแผนก (department_manager) อยู่ในกลุ่มวางแผนเฉพาะแผนกในสายผลิต (private.bom_production_depts ของ 20261130010000)
  const PRODUCTION_DEPTS = Object.freeze(["RB", "GR", "PT", "BG", "PK", "ST", "WH", "QA", "SR"]);
  const RB_HEAD_DEPT_ROLE_CODES = Object.freeze(["department_manager", "assistant_department_manager"]);
  const RB_HEAD_ANY_ROLE_CODES = Object.freeze(["assistant_factory_manager", "factory_manager", "general_manager", "admin"]);
  const DEPT_ROLES = Object.freeze({ PP: "planner", RB: "rb", ST: "store", QA: "qc" });
  function personaUser(employee) {
    if (!employee) return null;
    const roleCode = String(employee.role?.code ?? employee.role_code ?? "");
    const dept = String(employee.department?.code ?? employee.department_code ?? "").toUpperCase();
    const plannerRole = PLANNER_ROLE_CODES.includes(roleCode) || (roleCode === "department_manager" && PRODUCTION_DEPTS.includes(dept));
    const planner = roleCode === "admin" || plannerRole || dept === "PP";
    const rb = dept === "RB";
    const rbHead = (rb && RB_HEAD_DEPT_ROLE_CODES.includes(roleCode)) || RB_HEAD_ANY_ROLE_CODES.includes(roleCode);
    const role = roleCode === "admin" ? "admin" : plannerRole ? "manager" : DEPT_ROLES[dept] ?? "viewer";
    const name = `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() || employee.display_name || employee.employee_no || "ผู้ใช้ทดสอบ";
    // roleCode / whHead (20261207010000): ผู้จัดการแผนก WH ย้อนการรับเข้า / ส่งมอบกล่องได้ (canReverseBoxes)
    return { id: String(employee.id ?? employee.employee_no ?? name), role, roleCode, dept, name, planner, rb, rbHead, st: dept === "ST", sr: dept === "SR", wh: dept === "WH", whHead: dept === "WH" && roleCode === "department_manager", qa: dept === "QA", qaHead: qaRelease({ role, roleCode, dept }), db: true };
  }
  // ใครเห็นเมนูและหน้า RubberFlow (UX ล้วน สิทธิ์จริงตัดสินที่ฐานข้อมูล 20261130010000): โหมดทดสอบ = ทุกบัญชีทดสอบเหมือนเดิม ·
  // ใช้งานจริง = กลุ่มวางแผน หรือพนักงานแผนก RB ST QA SR WH (ตรงกับ private.rf_can_read ที่ RPC ของ RubberFlow ใช้ปฏิเสธข้อมูลจริง: คนอื่นได้ RF_FORBIDDEN)
  const STATION_DEPTS = Object.freeze(["RB", "ST", "QA", "SR", "WH"]);
  // ผู้ใช้สั่ง 2026-11-18: ใช้ได้เฉพาะในโหมดทดสอบ (sandbox) จนกว่าผู้ใช้สั่งใช้จริงสำหรับฝ่ายโรงงานทั้งหมด · นอกโหมดทดสอบไม่มีใครเห็น รวม admin (เปลี่ยน REAL_STAFF_OPEN เป็น true ที่นี่และใน bom-store.js)
  const REAL_STAFF_OPEN = false;
  function usesRubberFlow(employee) {
    if (!employee) return false;
    if (employee.isSandbox === true) return true;
    const user = personaUser(employee);
    if (!REAL_STAFF_OPEN) return false;
    return user.planner || STATION_DEPTS.includes(user.dept);
  }

  // ใครเห็นเมนูและหน้า RubberFlow (โรงงานขั้น 6 · เจ้าของสั่ง 2026-11-24): แผนก RB ทุกตำแหน่ง + แผนก PP + ผู้จัดการ (admin · ผู้จัดการทั่วไป · ผู้จัดการโรงงาน · ผู้ช่วยผู้จัดการโรงงาน)
  // กติกาเดียวกับโมดูลแผนกอื่น (MNP_FACTORY.canSeeDept ใน modules/factory-kit.js — เทสต์ factory-menu เทียบสองฝั่งให้ตรงกัน) · แผนก ST SR WH QA และหัวหน้าของแผนกเหล่านั้นไม่เห็น · แผนก ID ไม่เห็นเลย
  // ซ้อนบนประตูข้อมูล usesRubberFlow (ข้อมูลของ RubberFlow ที่โมดูล ST SR WH QA และ BOM อ่านผ่าน store นี้ไม่ขึ้นกับตัวนี้) · เป็นการซ่อนเมนู/หน้าเท่านั้น (UX) สิทธิ์จริงอยู่ที่ฐานข้อมูล
  const RB_PAGE_ALL_ROLE_CODES = Object.freeze(["admin", "general_manager", "factory_manager", "assistant_factory_manager"]);
  function canOpenRubberFlowPage(employee) {
    if (!usesRubberFlow(employee)) return false;
    // กติกาเดียวกับโมดูลแผนกอื่น: ใช้ MNP_FACTORY.canSeeDept ตัวเดียว (โหลดทุกครั้งในเบราว์เซอร์) · สำเนาข้างล่างใช้เฉพาะเทสต์ที่โหลด store โดยไม่โหลด factory-kit
    if (typeof root.MNP_FACTORY?.canSeeDept === "function") return Boolean(root.MNP_FACTORY.canSeeDept(employee, "RB", "FACTORY_RB"));
    const access = root.MNP_DEPARTMENT_ACCESS;
    if (access?.isRestricted?.(employee) && !access.moduleAllowed(employee, "FACTORY_RB")) return false;
    const dept = String(employee.department?.code ?? employee.department_code ?? "").toUpperCase();
    return RB_PAGE_ALL_ROLE_CODES.includes(String(employee.role?.code ?? employee.role_code ?? "")) || dept === "PP" || dept === "RB";
  }

  function normalizeSnapshot(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ข้อมูล RubberFlow จากฐานข้อมูลอยู่ในรูปแบบที่ไม่รู้จัก");
    const snapshot = { version: value.version ?? 0, epoch: typeof value.epoch === "string" ? value.epoch : null };
    for (const list of REMOTE_LISTS) snapshot[list] = Array.isArray(value[list]) ? value[list] : [];
    return snapshot;
  }
  // บันทึกการใช้งานจาก app_rf_audit: [{at, user, action, detail, entries}] ใหม่สุดก่อน · at เป็นเวลา ISO หรือมิลลิวินาที
  function normalizeAudit(rows) {
    if (!Array.isArray(rows)) throw new Error("บันทึกการใช้งานจากฐานข้อมูลอยู่ในรูปแบบที่ไม่รู้จัก");
    return rows.map((row) => {
      const at = typeof row?.at === "number" ? row.at : Date.parse(String(row?.at ?? ""));
      const entries = (Array.isArray(row?.entries) ? row.entries : []).map((entry) => ({ action: String(entry?.action ?? ""), detail: String(entry?.detail ?? "") }));
      return { at: Number.isFinite(at) ? at : 0, user: String(row?.user ?? ""), action: String(row?.action ?? ""), detail: String(row?.detail ?? ""), entries };
    });
  }
  // รายการบันทึกการใช้งานของคำสั่งหนึ่ง (เก่าสุดก่อน): ฐานข้อมูลรับไม่เกิน 20 รายการ ชื่อการกระทำไม่เกิน 80 ตัวอักษร รายละเอียดไม่เกิน 300
  const AUDIT_MAX = 20;
  function auditPayload(entries) {
    const list = [...entries].reverse().map((entry) => ({ action: String(entry.action ?? "").slice(0, 80), detail: String(entry.detail ?? "").slice(0, 300) }));
    if (list.length <= AUDIT_MAX) return list;
    return [...list.slice(0, AUDIT_MAX - 1), { action: "รายการเพิ่มเติม", detail: `อีก ${list.length - (AUDIT_MAX - 1)} รายการในคำสั่งเดียวกัน` }];
  }
  const AUDIT_FRESH_MS = 3000;

  // shouldHold() = หน้ามีฟอร์มที่แก้ค้าง/เปิด dialog อยู่ (หน้าส่งมา): ระหว่างนั้นข้อมูลของผู้อื่นที่มากับ catchUp หรือคำตอบของการบันทึกห้ามรวมเข้า data และห้ามขยับเวอร์ชันฐาน
  // เครื่องหมายคำสั่งแก้ไข / ยกเลิก (batch 1) ส่งไปกับแถวหลักครั้งเดียว: หลังคิดส่วนต่างแล้วลบออกจากข้อมูลบนจอ ไม่ให้ติดไปกับคำสั่งถัดไป (ฐานข้อมูลปฏิเสธเครื่องหมายของคำสั่งอื่น)
  const FIX_MARKERS = Object.freeze(["correction", "cancel"]);
  function stripMarkers(data) {
    for (const list of ["lots", "transfers", "requisitions"]) for (const row of data?.[list] ?? []) for (const key of FIX_MARKERS) if (row && Object.hasOwn(row, key)) delete row[key];
  }
  function createRemoteStore({ actions, now, remote, persona, idSuffix, shouldHold: pageHolds = () => false, salesStopped = () => false, rodLotStatus = () => null }) {
    const shouldHold = () => { try { return Boolean(pageHolds()); } catch { return false; } };
    let snapshot = null; // ข้อมูลชุดล่าสุดจากฐานข้อมูล (null = ยังไม่โหลด)
    let data = null; // ข้อมูลที่หน้าใช้: ตามฐานข้อมูล + ที่เพิ่งแก้และรอบบันทึก · users / audit ว่างเสมอ · counters ว่าง (เลขเอกสารออกจากข้อมูลที่มี)
    let status = "idle"; // idle · loading · ready · error
    let loadError = null;
    let busy = false;
    let loading = null;
    let catching = null;
    let newerPending = false; // ฐานข้อมูลมีข้อมูลใหม่ของผู้อื่นที่ยังไม่รวม เพราะผู้ใช้มีฟอร์มที่แก้ค้างอยู่ (เวอร์ชันฐานของฟอร์มต้องไม่ขยับ)
    let auditView = { status: "idle", entries: [], error: null };
    let auditAt = 0;
    let auditStale = true;
    let auditLoading = null;
    const listeners = new Set();
    const emit = (event) => { for (const listener of [...listeners]) { try { listener(event); } catch { /* ผู้ฟังพังไม่ทำให้ store พัง */ } } };

    function assemble() {
      const lists = Object.fromEntries(REMOTE_LISTS.map((list) => [list, clone(snapshot?.[list] ?? [])]));
      data = { version: STATE_VERSION, users: [], audit: [], counters: {}, ...lists };
    }
    function init() {
      if (!data) assemble();
    }
    function fetchSnapshot() {
      return Promise.resolve().then(() => remote.load());
    }
    function snapshotWith(base, delta) {
      const next = { ...base, version: Math.max(base.version ?? 0, delta.version), epoch: base.epoch ?? delta.epoch ?? null };
      for (const list of REMOTE_LISTS) next[list] = applyEntry(list, base[list], delta.changes[list], false).records;
      return next;
    }
    function mergeDelta(delta, intoData) {
      const nextSnapshot = snapshotWith(snapshot, delta);
      const nextData = intoData ? { ...data } : null;
      let changed = false;
      if (nextData) {
        for (const list of REMOTE_LISTS) {
          const result = applyEntry(list, data[list], delta.changes[list], true);
          nextData[list] = result.records;
          if (result.changed) changed = true;
        }
      }
      snapshot = nextSnapshot;
      if (nextData) data = nextData;
      if (changed) auditStale = true;
      return changed;
    }
    // ฐานข้อมูลเริ่มรอบข้อมูลใหม่ (ล้างข้อมูลทดสอบ) ตั้งแต่ที่เราโหลดมา: ส่วนต่างบอกไม่ได้ว่าระเบียนไหนถูกลบ ต้องโหลดทั้งชุด
    const epochChanged = (delta) => Boolean(snapshot?.epoch) && Boolean(delta.epoch) && delta.epoch !== snapshot.epoch;
    async function fetchSnapshotAfterConflict() {
      try {
        const delta = normalizeDelta(await remote.since(snapshot.version));
        if (epochChanged(delta)) throw new Error("epoch changed");
        return snapshotWith(snapshot, delta);
      } catch {
        try { return normalizeSnapshot(await fetchSnapshot()); } catch { return null; }
      }
    }
    const deltaHasRecords = (delta) => REMOTE_LISTS.some((list) => delta.changes[list].upsert.length || delta.changes[list].delete.length);
    // ส่วนต่างมีระเบียนที่ไม่ได้อยู่ในสิ่งที่เราเพิ่งส่ง (ของผู้อื่น หรือที่ฐานข้อมูลแก้เอง) · ระเบียนของเราที่ฐานข้อมูลประทับเวลา/ผู้บันทึกใหม่ไม่นับ
    function hasForeignRecords(delta, sent) {
      return REMOTE_LISTS.some((list) => {
        const key = MASTER_KEY[list];
        const mine = new Set((sent[list]?.upsert ?? []).map(key));
        return delta.changes[list].upsert.some((record) => !mine.has(key(record))) || delta.changes[list].delete.length > 0;
      });
    }
    // ส่วนของคำตอบที่เป็นระเบียนที่เราส่งเอง (กุญแจตรงกับที่ส่ง) · version = เวอร์ชันฐานเดิม (ไม่ขยับ)
    function ownRecordsOf(delta, sent, version) {
      const changes = {};
      for (const list of REMOTE_LISTS) {
        const key = MASTER_KEY[list];
        const mine = new Set((sent[list]?.upsert ?? []).map(key));
        changes[list] = { upsert: delta.changes[list].upsert.filter((record) => mine.has(key(record))), delete: [] };
      }
      return { version, changes };
    }
    // หน้ากลับมาโฟกัส: ดึงส่วนต่างของผู้อื่นเข้ามาเงียบๆ วาดหน้าใหม่ (event synced) เฉพาะเมื่อเนื้อหาที่แสดงเปลี่ยนจริง
    // มีฟอร์มค้าง (shouldHold) = ห้ามรวมเข้า data และห้ามขยับเวอร์ชันฐาน ไม่งั้นการบันทึกถัดไปจากฟอร์มเก่าจะส่งพร้อมเวอร์ชันใหม่แล้วฐานข้อมูลมองไม่เห็นว่าชน (ทับงานของผู้อื่นเงียบๆ)
    // ไม่ทำขณะบันทึกอยู่ และทิ้งผลถ้ามี action เริ่มระหว่างรอ · ผิดพลาด = เงียบ รอบโฟกัสถัดไปลองใหม่ · เวอร์ชันล้ำหน้าฐานข้อมูล (RF_INVALID_PAYLOAD) = โหลดทั้งชุด
    function catchUp(extraHold = () => false) {
      const holding = () => shouldHold() || Boolean(extraHold());
      if (status !== "ready" || busy) return Promise.resolve(false);
      if (catching) return catching;
      const base = snapshot.version;
      const fullReload = async () => {
        let full;
        try { full = normalizeSnapshot(await fetchSnapshot()); } catch { return false; }
        if (busy || snapshot.version !== base || holding()) return false;
        snapshot = full;
        newerPending = false;
        auditStale = true;
        assemble();
        emit({ type: "synced", changed: true });
        return true;
      };
      catching = Promise.resolve().then(() => remote.since(base)).then(normalizeDelta).then(
        (delta) => {
          if (busy || snapshot.version !== base) return false;
          if (holding()) {
            if ((deltaHasRecords(delta) || epochChanged(delta)) && !newerPending) { newerPending = true; emit({ type: "pending" }); }
            return false;
          }
          if (epochChanged(delta)) return fullReload();
          newerPending = false;
          const changed = mergeDelta(delta, true);
          if (changed) emit({ type: "synced", changed });
          return changed;
        },
        async (error) => {
          if (busy || snapshot.version !== base || holding() || mapRemoteError(error).code !== "RF_INVALID_PAYLOAD") return false;
          return fullReload();
        },
      ).finally(() => { catching = null; });
      return catching;
    }
    function reload() {
      init();
      status = "loading";
      loadError = null;
      emit({ type: "status" });
      loading = fetchSnapshot().then(normalizeSnapshot).then(
        (value) => { snapshot = value; newerPending = false; auditStale = true; assemble(); status = "ready"; emit({ type: "loaded" }); },
        (error) => { loadError = mapRemoteError(error, "โหลดข้อมูล RubberFlow ไม่สำเร็จ"); status = "error"; emit({ type: "load-failed", error: loadError }); },
      );
      return loading;
    }
    // โหลดครั้งแรกเท่านั้น: หลังโหลดไม่สำเร็จไม่โหลดซ้ำเองทุกครั้งที่วาดหน้า (วนไม่จบ) ผู้ใช้กดลองอีกครั้ง = reload()
    function ensureLoaded() {
      init();
      if (status === "idle") return reload();
      return status === "loading" ? loading : Promise.resolve();
    }

    const blocked = (text, extra = {}) => ({ ok: false, error: new Error(text), ...extra });
    function run(name, payload) {
      init();
      const action = actions[name];
      if (typeof action !== "function") return { ok: false, error: new Error(`ไม่รู้จักคำสั่ง ${name}`) };
      // ทีละรายการ: ระหว่างบันทึกรายการก่อนหน้า (รอผลจากฐานข้อมูลเพื่อรู้เลขรุ่นใหม่) รายการถัดไปถูกปฏิเสธ ไม่เข้าคิว
      if (status !== "ready") return blocked(status === "loading" ? "กำลังโหลดข้อมูล RubberFlow รอสักครู่แล้วลองอีกครั้ง" : "ยังโหลดข้อมูล RubberFlow ไม่ได้ โหลดหน้าใหม่แล้วลองอีกครั้ง");
      if (busy) return blocked("กำลังบันทึกรายการก่อนหน้า รอสักครู่แล้วลองอีกครั้ง", { busy: true });
      const before = data;
      const user = persona();
      const draft = clone(data);
      draft.audit = []; // action เขียนบันทึกการใช้งานลงร่างนี้ แล้วส่งไปกับการบันทึก (ฐานข้อมูลเก็บ)
      let result;
      try {
        result = action(draft, payload ?? {}, { now: now(), user, idSuffix, remote: true, salesStopped, rodLotStatus });
      } catch (error) {
        return { ok: false, error };
      }
      const changes = diffMaster(before, draft);
      stripMarkers(draft);
      const auditEntries = auditPayload(draft.audit);
      draft.audit = [];
      draft.counters = {};
      data = draft;
      if (!hasChanges(changes)) return { ok: true, result: result ?? true, saving: Promise.resolve({ ok: true }) };
      busy = true;
      emit({ type: "saving" });
      const baseVersion = snapshot.version;
      const baseEpoch = snapshot.epoch ?? null; // รอบข้อมูลที่ถือ: ฐานข้อมูลปฏิเสธ (RF_RESET) ถ้าถูกล้างข้อมูลทดสอบไปแล้ว
      // ชน หรือเวอร์ชันฐานไม่ตรงฐานข้อมูล: ตามทันด้วยส่วนต่าง (ไม่ได้ก็โหลดทั้งชุด) ก่อนแสดงข้อมูลล่าสุดให้ผู้ใช้ทำรายการใหม่ · ย้อนกลับทั้งคำสั่ง
      // ถ้าผู้ใช้มีฟอร์มค้างอยู่ (ก่อนหรือระหว่างรอตามทัน) ไม่ดึงข้อมูลผู้อื่นเข้ามา แค่จำว่ามีใหม่
      const onSaveFailed = async (error) => {
        const mapped = mapRemoteError(error);
        const conflict = CONFLICT_CODES.includes(mapped.code);
        let held = shouldHold();
        if (conflict && !held) {
          const fresh = await fetchSnapshotAfterConflict();
          held = shouldHold();
          if (fresh && !held) { snapshot = fresh; newerPending = false; auditStale = true; }
        }
        if (conflict && held && !newerPending) { newerPending = true; emit({ type: "pending" }); }
        assemble();
        busy = false;
        emit({ type: "reverted", error: mapped, held });
        return { ok: false, error: mapped };
      };
      const saving = Promise.resolve().then(() => remote.save(changes, baseVersion, name, auditEntries, baseEpoch)).then(normalizeDelta).then(
        (delta) => {
          // ฐานข้อมูลตอบรอบข้อมูลใหม่ (ปกติถูกปฏิเสธ RF_RESET ก่อนแล้ว): ถือว่าการบันทึกไม่ผ่าน ตามทันด้วยการโหลดทั้งชุด
          if (epochChanged(delta)) return onSaveFailed(Object.assign(new Error("RF_RESET"), { code: "RF_RESET" }));
          // changed = เนื้อหาต่างจากที่แสดง (รวมที่ฐานข้อมูลประทับเวลา/ผู้บันทึกให้ระเบียนของเราเอง) · others = มีระเบียนที่เราไม่ได้ส่ง (ผู้อื่นบันทึกระหว่างนั้น) ใช้แจ้งผู้ใช้
          const others = hasForeignRecords(delta, changes);
          auditStale = true;
          if (others && shouldHold()) {
            // ระหว่างรอคำตอบ ผู้ใช้เริ่มแก้ฟอร์มอื่น/เปิด dialog: ห้ามรวมระเบียนของผู้อื่นเข้า data และห้ามขยับเวอร์ชันฐานของการบันทึกถัดไป
            // รวมเฉพาะระเบียนของเราเองเข้า snapshot (data มีอยู่แล้วแบบ optimistic) แต่ไม่ขยับเวอร์ชัน · ที่เหลือมากับ catchUp/การวาดหน้าครั้งถัดไป
            snapshot = snapshotWith(snapshot, ownRecordsOf(delta, changes, snapshot.version));
            busy = false;
            emit({ type: "saved", changed: false, others: true, held: true });
            if (!newerPending) { newerPending = true; emit({ type: "pending" }); }
            return { ok: true };
          }
          const changed = mergeDelta(delta, true);
          newerPending = false;
          busy = false;
          emit({ type: "saved", changed, others });
          return { ok: true };
        },
        onSaveFailed,
      );
      return { ok: true, result: result ?? true, saving };
    }

    // บันทึกการใช้งาน: อ่านจาก app_rf_audit (ใหม่สุดก่อน) ทุกครั้งที่หน้านี้วาดและข้อมูลเก่ากว่าที่บันทึกล่าสุดหรือเกิน AUDIT_FRESH_MS · force = โหลดใหม่ทันที
    // โหลดไม่สำเร็จ = ไม่ลองใหม่เอง (event audit วาดหน้าใหม่ซึ่งเรียกฟังก์ชันนี้อีก): ค้างที่สถานะ error ให้ผู้ใช้กด "โหลดใหม่" (force) หรือรอจนมีการบันทึก
    function loadAudit(force = false) {
      init();
      if (auditLoading) return auditLoading;
      if (!force && !auditStale && (auditView.status === "error" || now() - auditAt < AUDIT_FRESH_MS)) return Promise.resolve();
      if (typeof remote.audit !== "function") {
        auditView = { status: "error", entries: [], error: mapRemoteError({ code: "PGRST202" }) };
        return Promise.resolve();
      }
      auditView = { ...auditView, status: auditView.entries.length ? "ready" : "loading" };
      auditLoading = Promise.resolve().then(() => remote.audit(200)).then(normalizeAudit).then(
        (entries) => { auditView = { status: "ready", entries, error: null }; auditStale = false; },
        (error) => { auditView = { status: "error", entries: auditView.entries, error: mapRemoteError(error, "โหลดบันทึกการใช้งานไม่สำเร็จ") }; auditStale = false; },
      ).then(() => { auditAt = now(); auditLoading = null; emit({ type: "audit" }); });
      return auditLoading;
    }
    // ล้างข้อมูล RubberFlow ทดสอบในฐานข้อมูล (เฉพาะผู้ดูแลระบบในโหมดทดสอบ ฐานข้อมูลตรวจเอง) แล้วโหลดใหม่จากศูนย์ (ไม่ทำขณะบันทึกอยู่)
    async function purge() {
      init();
      if (busy) return blocked("กำลังบันทึกรายการก่อนหน้า รอสักครู่แล้วลองอีกครั้ง", { busy: true });
      if (typeof remote.purge !== "function") return blocked("เบราว์เซอร์นี้ล้างข้อมูล RubberFlow ทดสอบไม่ได้");
      busy = true;
      emit({ type: "saving" });
      let reply;
      try {
        reply = await remote.purge();
      } catch (error) {
        busy = false;
        const mapped = mapRemoteError(error, "ล้างข้อมูล RubberFlow ทดสอบไม่สำเร็จ");
        emit({ type: "purge-failed", error: mapped });
        return { ok: false, error: ["RF_FORBIDDEN", "BOM_FORBIDDEN", "NOT_AUTHORIZED"].includes(mapped.code) ? Object.assign(new Error("ล้างข้อมูล RubberFlow ทดสอบได้เฉพาะผู้ดูแลระบบในโหมดทดสอบ"), { code: mapped.code }) : mapped };
      }
      busy = false;
      auditView = { status: "idle", entries: [], error: null };
      auditStale = true;
      snapshot = null;
      status = "idle";
      await reload();
      return { ok: status === "ready", deleted: Number(reply?.deleted) || 0, error: status === "ready" ? null : loadError };
    }

    const reset = () => { init(); return data; }; // โหมดฐานข้อมูลไม่มีการรีเซ็ตในเครื่อง (ล้างข้อมูลทดสอบ = purge)
    return {
      load: () => { init(); return data; }, data: () => { init(); return data; }, user: () => persona(), setUser: () => persona(), run, reset, isPersisted: () => true, now,
      isRemote: () => true, status: () => status, error: () => loadError, isSaving: () => busy, hasNewer: () => newerPending, version: () => snapshot?.version ?? null,
      ensureLoaded, reload, catchUp, idSuffix, audit: () => auditView, loadAudit, purge, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    };
  }

  // remote = { load(): Promise<snapshot>, save(changes, baseVersion, action, audit, epoch): Promise<delta>, since(version): Promise<delta>, audit(limit): Promise<[{at, user, action, detail}]>, purge(): Promise<{deleted}> }
  // snapshot = { version, epoch, <ทั้ง 16 ชุด> } · delta = { version, epoch, changes: { <ชุด>: { upsert: [...], delete: [...] } } }
  // ไม่ส่ง remote = ทั้งชุดอยู่ใน localStorage เหมือนเดิม (ชุดสาธิต + บทบาทสาธิต) · persona() = ผู้ใช้ปัจจุบันของโหมดฐานข้อมูล
  // storage: { getItem, setItem, removeItem } · seed: buildSeed() · actions: ตาราง action · now: () => ms
  // salesStopped(wo) = WO ที่ยกเลิกพร้อมใบที่ฝ่ายวางแผนเลือกหยุดหลังฝ่ายขายยกเลิกกลางทาง (ตรวจจากข้อมูล BOM ที่โหลดอยู่ · 20261227010000): ยังบันทึกล็อตตกแต่งได้
  // rodLotStatus(เลขล็อตตกแต่ง) = สถานะล็อตแท่งในคลังยางเส้นยาว (SR) จากข้อมูล BOM ที่โหลดอยู่ (null = ไม่รู้ ให้ฐานข้อมูลตัดสิน) ใช้ตรวจก่อนแก้ / ยกเลิกล็อตตกแต่ง
  function createStore({ storage = null, seed, actions, now = () => Date.now(), remote = null, persona = () => null, idSuffix, shouldHold, salesStopped, rodLotStatus } = {}) {
    if (remote) return createRemoteStore({ actions, now, remote, persona, idSuffix, shouldHold, salesStopped, rodLotStatus });
    let data = null;
    let userId = null;
    let loaded = false;
    let persisted = true;

    function load() {
      if (loaded) return data;
      const saved = readJson(storage, STATE_KEY);
      data = isValidState(saved) ? saved : seed();
      if (!isValidState(saved)) persisted = writeJson(storage, STATE_KEY, data);
      const savedUser = readJson(storage, USER_KEY);
      userId = typeof savedUser === "string" && data.users.some((user) => user.id === savedUser) ? savedUser : null;
      loaded = true;
      return data;
    }

    const getData = () => load();
    const getUser = () => {
      load();
      return data.users.find((user) => user.id === userId) ?? null;
    };

    function setUser(id) {
      load();
      const user = data.users.find((row) => row.id === id) ?? null;
      userId = user?.id ?? null;
      writeJson(storage, USER_KEY, userId);
      if (user) {
        data.audit.unshift({ at: now(), user: user.name, action: "เข้าสู่ระบบ", detail: user.username });
        if (data.audit.length > 400) data.audit.length = 400;
        persisted = writeJson(storage, STATE_KEY, data);
      }
      return user;
    }

    // เรียก action บนร่างที่ clone ไว้ คืน { ok, result } เมื่อกฎผ่าน (บันทึกร่างแทน state เดิม) หรือ { ok: false, error } เมื่อกฎไม่ผ่าน
    function run(name, payload) {
      load();
      const action = actions[name];
      if (typeof action !== "function") return { ok: false, error: new Error(`ไม่รู้จักคำสั่ง ${name}`) };
      const draft = clone(data);
      try {
        const result = action(draft, payload ?? {}, { now: now(), user: getUser() });
        data = draft;
        persisted = writeJson(storage, STATE_KEY, data);
        return { ok: true, result: result ?? true };
      } catch (error) {
        return { ok: false, error };
      }
    }

    function reset() {
      data = seed();
      loaded = true;
      persisted = writeJson(storage, STATE_KEY, data);
      return data;
    }

    // ส่วนเดียวกับ store โหมดฐานข้อมูล เพื่อให้ module-rubberflow ใช้โค้ดชุดเดียว: ไม่มีการโหลด/บันทึกระยะไกล
    return { load, data: getData, user: getUser, setUser, run, reset, isPersisted: () => persisted, now, isRemote: () => false, status: () => "ready", error: () => null, isSaving: () => false, hasNewer: () => false, version: () => null, ensureLoaded: () => Promise.resolve(), reload: () => Promise.resolve(), catchUp: () => Promise.resolve(false), audit: () => ({ status: "ready", entries: getData().audit, error: null }), loadAudit: () => Promise.resolve(), purge: () => Promise.resolve({ ok: false, error: new Error("ล้างข้อมูล RubberFlow ทดสอบได้เฉพาะโหมดฐานข้อมูล") }), subscribe: () => () => {} };
  }

  const api = { STATE_KEY, USER_KEY, LOCAL_KEY, STATE_VERSION, MODULES, MODULE_IDS, GROUPS, ROLES, CAN, findModule, can, canSee, canSeeRbStore, homeOf, isValidState, createStore, REMOTE_LISTS, diffMaster, mapRemoteError, personaUser, usesRubberFlow, canOpenRubberFlowPage, rightForAction, rightForDialog, rightForRequisitionReturn, canReceiveBoxes, canReverseBoxes };
  if (isNode) module.exports = api;
  else root.MNP_RUBBERFLOW_STORE = api;
})(typeof window !== "undefined" ? window : globalThis);
