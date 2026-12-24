// แผนผลิต (Gantt เฟส 1 · อ่านอย่างเดียว) — หน้าแสดงตารางเวลาผลิตจากเครื่องคำนวณ modules/production-schedule.js ไม่มีการแก้ ลาก เรียง ล็อก หรือเก็บวันที่แผนไว้
// ส่วนล้าง (ไม่แตะ DOM · เทสต์ด้วย node --test scripts/tests/gantt-pages.test.mjs): เวลา → พิกเซล · ช่วงที่แสดง · โมเดลแถวของสองมุมมอง · ตัวกรอง · ข้อความรายละเอียด
// ส่วนวาด: render(ctx, options) คืน { html, bind } แบบเดียวกับหน้า BOM · options = { dept, pageUrl } (dept = แผนกตั้งต้นของตัวกรองเมื่อเปิดจากโมดูลแผนก · ไม่ใส่ = ทุกแผนก)
// ที่เปิดหน้านี้: #/pp?p=gantt (pages.gantt) · เมนู "แผนผลิต" ท้ายเมนูข้างของทุกโมดูลแผนก (modules/factory-kit.js registerDeptModule) · เมนู RubberFlow (pages.gantt ของ RubberFlow · แผนก RB)
// ประตูเข้าหน้าอยู่ที่โมดูลที่โฮสต์หน้านี้ (โหมดทดสอบ + สิทธิ์เปิดโมดูล) ไฟล์นี้ไม่เพิ่มทางเข้าใหม่ · สิทธิ์จริงของข้อมูลตัดสินที่ฐานข้อมูลเหมือนเดิม
// สถานะของมุมมองอยู่ใน URL (gv มุมมอง · gz ซูม · gd แผนก · st สถานะที่แสดง · q ค้นหา · gn จำนวนแถวประวัติ) ลิงก์และปุ่มย้อนกลับจึงใช้ได้ · ปิด popup ด้วยกฎกลาง closePopup ของ app.js ไม่ใช้ blur
// เฟส 2 (แก้แผน · modules/gantt-data.js → RPC app_gantt_plan / app_gantt_rb_rates / app_gantt_save ของ 20270114010000):
//   ฝ่ายวางแผน (PP) แก้คิวทุกแผนก · ผู้จัดการแผนกแก้คิวของแผนกตัวเอง · คนอื่นอ่านอย่างเดียว (rights จากฐานข้อมูล ตรวจซ้ำด้วย canPlanOrders / isDeptHead ของ bom-actions ก่อนแสดงปุ่ม)
//   มุมมองตามแผนก: ปุ่มเลื่อนขึ้น / ลง ต่อแถว (ทางหลัก ใช้ได้บนโทรศัพท์) + ลากบนจอที่ใช้เมาส์ · รายละเอียดงาน: เริ่มได้ไม่ก่อน · ย้ายไปลำดับที่ · งานด่วน / ล็อกตำแหน่ง (PP เท่านั้น)
//   ทุกการแก้เปิดหน้าต่างยืนยันหนึ่งหน้าต่าง (data-popup): เหตุผล (จำเป็น) + ผลกระทบที่คำนวณจากแผนใหม่เทียบแผนเดิม แล้วบันทึกทั้งลำดับพร้อมเวอร์ชันที่คาดไว้
//   คิวที่รอทำมาจากฐานข้อมูล (app_gantt_plan().queues): หน้าวาดตามคิวนั้น สร้าง p_order จากคิวนั้น (ย้ายเฉพาะงานที่แก้) และนับ "ลำดับที่รอทำ" เลขเดียวกับประวัติ
//   ฐานข้อมูลไม่ส่งคิวของแผนกใด = ไม่เปิดให้แก้แผนกนั้น · ไม่ต้องโหลด WO ของ RubberFlow เพื่อรู้ว่างาน RB ไหนรอทำ
//   มุมมองที่สาม "ประวัติการแก้" (gv=history) ทุกคนที่อ่านแผนได้เห็น · ฐานข้อมูลยังไม่มี RPC = หน้าเหมือนเฟส 1 ทุกประการ (ไม่มีปุ่มแก้ ไม่มีมุมมองประวัติ)
// เฟส 3 (กลุ่มเครื่อง · modules/gantt-data.js → app_gantt_capacity / app_gantt_capacity_save ของ 20270115010000):
//   มุมมองที่สี่ "กำลังการผลิต" (gv=capacity) ทุกคนที่อ่านแผนได้เห็น: บรรทัดคอขวด (เฉพาะเมื่อเกิน 100%) + ตารางกลุ่มเครื่อง × สัปดาห์ (แตะช่อง = งานและ OT ของสัปดาห์นั้น)
//   ผู้จัดการแผนก (แผนกตัวเอง) และผู้จัดการโรงงาน / ผู้ช่วยผู้จัดการโรงงาน / admin (ทุกแผนก) ตั้งค่ากลุ่มเครื่อง ค่าตั้งต้นของชิ้น และ OT ในหน้าต่างเดียว (data-popup)
//     ทุกการบันทึกถามเหตุผลและแสดงผลกระทบแบบเดียวกับเฟส 2 · ฝ่ายวางแผนเห็นมุมมองนี้อย่างเดียว (เฟส 3.1 · 20270126010000: เรื่องเครื่องจักรเป็นของผู้จัดการแผนก)
//   รายละเอียดงาน: เลือกกลุ่มเครื่องของงาน ("ตามค่าตั้งต้นของชิ้น" = null) เฉพาะผู้แก้กลุ่มเครื่องของแผนกนั้น (rights.machineDepts + canEditMachines)
//     งานที่ฝ่ายวางแผนล็อก: ผู้จัดการแผนกยังเปลี่ยนกลุ่มเครื่องได้ (ล็อกคุมตำแหน่งในคิวเท่านั้น)
//   มุมมองตามแผนก: แผนกที่มีกลุ่มเครื่องแยกแถวตามกลุ่ม (ในกลุ่มคงลำดับคิวของเฟส 2)
//     ปุ่มเลื่อนของแผนกนั้นข้ามไปก่อน / หลังงานที่ติดกันในกลุ่มเดียวกัน (ลำดับคิวยังเป็นของทั้งแผนก)
//   ฐานข้อมูลยังไม่มี RPC = ไม่มีมุมมองกำลังการผลิตและการตั้งค่า เครื่องคำนวณได้ capacity = null (แบบเฟส 2)
// เฟส 4 M1 (กติกาเจ้าของ 2026-12-02 · 20270127010000_gantt_phase4_m1.sql):
//   วัตถุดิบไม่พอ = คำเตือนเท่านั้น ไม่เลื่อนวัน: เครื่องหมายบนแท่งของงานที่ยังไม่เริ่มที่ของในมือไม่พอ (จัดให้งานที่เริ่มก่อนตามแผนก่อน · ไม่นับของที่สั่งซื้อไว้)
//     ชิป "วัตถุดิบไม่พอ" (gs=1 กรองเฉพาะงานเหล่านั้น) · รายละเอียดงานบอกรหัส ต้องใช้ · มีให้งานนี้ · ขาด
//     ชิ้นส่วนซื้อจาก data.stock ของ BOM · สารเคมีของงาน RB จากข้อมูล RubberFlow ที่บัญชีนี้อ่านได้ (ไม่มีข้อมูล / ไม่มีสิทธิ์ = ไม่มีเครื่องหมายของวัตถุดิบนั้น)
//   orderForecast(ctx) = วันเสร็จคาดการณ์ของใบสำหรับหน้าฝ่ายขาย (modules/sa-pages.js) · ฝ่ายขายไม่ได้หน้าแผนผลิต (factory-kit: gantt: false)
//   ผู้จัดการทั่วไปเป็นผู้แก้เรื่องเครื่องจักรทุกแผนก (rights จากฐานข้อมูล + canEditMachines)
// เฟส 4 M2 (กติกาเจ้าของ 2026-12-03 · 20270129010000_gantt_phase4_m2_baseline.sql):
//   ลองจัดแผน (ทุกคนที่อ่านแผนได้): ปุ่มในแถบเครื่องมือเปิดโหมด · ลองย้ายคิว งานด่วน เริ่มได้ไม่ก่อน กลุ่มเครื่อง OT ใบสมมติ ซ้อนกันได้หลายรายการ (engine.whatIf)
//     แท่งจาง = แผนก่อนลองจัด · กล่องลองจัดแผนบอกรายการที่ลอง (เอาออกทีละรายการได้) และใบที่เสร็จช้าลง / เลยกำหนด · ไม่บันทึกอะไร ไม่ตรวจสิทธิ์
//     เก็บในหน่วยความจำของหน้าเท่านั้น: เลิกลอง / โหลดหน้าใหม่ / เปลี่ยนผู้ใช้ = ทิ้งทั้งหมด · ระหว่างลอง ไม่มีปุ่มแก้จริง ตั้งค่ากลุ่มเครื่อง หรือเก็บแผนตั้งต้น
//   ส่งออก (popup data-popup): CSV แผนผลิต · ใบช้า / เสี่ยง · ภาระต่อกลุ่มเครื่อง · ทำจริงเทียบกำหนด / แผนตั้งต้น · ประวัติการแก้ (ผู้อ่านประวัติ) · พิมพ์มุมมองนี้ (A4 แนวนอน)
//     CSV = UTF-8 มี BOM หัวคอลัมน์ภาษาไทย วันเวลาเป็นเวลากรุงเทพ · ตามแผนกที่เลือก · ระหว่างลองจัดแผน = แผนที่ลอง (ชื่อไฟล์บอก)
//   แผนตั้งต้น: ฝ่ายวางแผนเก็บแผนวันนี้ของงานที่ยังไม่มี (ปุ่มพร้อมจำนวน → ยืนยัน) · เก็บใหม่ทั้งใบจากรายละเอียดของใบ (มุมมองตามใบ · ทับของเดิมต้องมีเหตุผล)
//     รายละเอียดงานบอกแผนตั้งต้นและวันที่เลื่อนไป (บรรทัดเดียว) · ฐานข้อมูลเก่าไม่ส่ง baselines = ไม่มีปุ่ม / บรรทัดเหล่านี้
// เฟส 4 M3 (กติกาเจ้าของ 2026-12-03 · 20270130010000_gantt_phase4_m3_alerts.sql): แจ้งเตือนของแผนผลิต
//   ทุกครั้งที่วาด (เปิด / บันทึกแล้วโหลดแผนใหม่) หน้าส่งสถานะของแผนวันนี้ (engine.alertState: ใบเลยกำหนด · วัตถุดิบไม่พอภายใน 3 วันทำงาน · กลุ่มเครื่องเกิน 100% ใน 4 สัปดาห์)
//     ให้ app_gantt_alerts_sync ผ่าน MNP_GANTT_DATA.syncAlerts (ส่งเมื่อชุดเปลี่ยน · เว้นระยะ) · ฐานข้อมูลตัดสินว่าแจ้งใคร เมื่อไร (เฉพาะเมื่อสถานะเปลี่ยน)
//     ส่งเฉพาะเมื่อเห็นข้อมูลครบเท่าคนอื่น (alertSyncState): คิวจากฐานข้อมูล + กำลังการผลิต + นาทีต่อ kg พร้อม · แผนตามทันงาน · ไม่มีงานที่อ่านเวลามาตรฐานไม่ได้
//     วัตถุดิบไม่พอส่งเฉพาะแหล่งที่คำนวณได้ในการวาดนี้ (มุมมองตามแผนก / ตามใบ ไม่ลองจัดแผน) · ไม่ส่งแผนที่ลองจัด
//   โหมดทดสอบ: กล่องพับ "การแจ้งเตือนแผนผลิต (โหมดทดสอบ)" ใต้แถบเครื่องมือ = สิ่งที่บัญชีทดสอบนี้จะได้รับ (app_gantt_alerts · ไม่มีรายการ = ไม่แสดง)
//     โหมดจริงแจ้งเตือนอยู่ในกระดิ่งของระบบ (ลิงก์ /pp/gantt → #/pp?p=gantt) จึงไม่มีกล่องนี้ · ฐานข้อมูลยังไม่มี RPC = ไม่ส่ง ไม่มีกล่อง
// เฟส 4 M3.1 (กติกาเจ้าของ 2026-12-03 · 20270131010000_gantt_phase4_m3_1_sa_links.sql): ฝ่ายขายเห็นแจ้งเตือนบนหน้าของฝ่ายขาย (ไม่ได้หน้าแผนผลิต)
//   ลิงก์ต่อผู้รับจากฐานข้อมูล (url): ฝ่ายขาย '/sa/order/<เลขใบ>' → #/sa?order= · '/sa/orders' → #/sa?tab=orders · คนอื่น '/pp/gantt'
//   orderAlerts() / alertChipHtml / alertsBoxHtml = ชิปต่อใบและกล่องรายการที่ modules/sa-pages.js ใช้ (สีและป้ายเดียวกับกล่องของหน้านี้)
// งานค้างของแผนผลิต (กติกาเจ้าของ 2026-12-09 · 20270220010000 · modules/gantt-data.js):
//   ค่าตั้งต้นของแผน (app_gantt_settings): ปุ่ม "ค่าตั้งต้นของแผน" ในแถบเครื่องมือเฉพาะ rights.settings (ฝ่ายวางแผน · ผู้จัดการโรงงาน · admin) → หน้าต่างเดียว 9 ช่อง + เหตุผล + ประวัติ
//   วันพักยางต่อชิ้น: แก้ที่หน้าชิ้นงาน (bom-pages restDaysEdit) และจากรายละเอียดของ QA ในแผนนี้ (rights.restDays · ผู้จัดการแผนก QA / RB ไม่มีเมนูของฝ่ายวางแผน)
//   เวลาจริงของ RB / SR / QA (app_gantt_actuals) → เครื่องคำนวณ · รายละเอียดบอกที่มาของเวลาจริงหนึ่งบรรทัด (เฉพาะเมื่อใช้ข้อมูลจริง)
//   ฐานข้อมูลยังไม่มี RPC = ค่าคงที่และทางเดิม ไม่มีปุ่ม ไม่มีข้อความเตือน
// ภาพรวม (กติกาเจ้าของ 2026-12-10 · หน้าเว็บเท่านั้น ไม่มี migration): มุมมองแรกเมื่อไม่มี gv (gv=dept = ตามแผนก) แบบ Google Sheet ของเจ้าของ
//   แถบละแผนก (ตามลำดับ STAGE_DEPTS) · ในแถบ = แท่งละใบ (รวมงานของใบในแผนกนั้นด้วย aggregateStages) ซ้อนเป็นช่องให้น้อยที่สุดโดยไม่ทับกัน (packLanes)
//   ป้ายบนแท่ง = ลูกค้า · เลขใบ · % · ไม่พอ = วางข้างแท่ง (placeLabel) แล้วสั้นลงตามลำดับ · ความกว้างประมาณจากตัวอักษร (textWidth) ไม่วัด DOM · อ่านอย่างเดียว
//   รายละเอียดของแท่งมีลิงก์ไปใบนี้ใน "ตามใบสั่งผลิต" และคิวของแผนกใน "ตามแผนก"
// กำหนดจำนวนวันเอง (กติกาเจ้าของ 2026-12-10 · 20270221010000_gantt_manual_days.sql): ลากปลายแท่งของงานที่ยังไม่เริ่ม (มุมมองตามแผนกเท่านั้น) = จำนวนวันทำงาน N ของงานนั้น
//   แทนเวลามาตรฐาน / ประมาณการ (ไม่ใช่ประมาณการ ขอบไม่เป็นเส้นประ) จนกว่าจะล้าง · ปัดเป็นวันทำงานเต็มนับจากวันเริ่มตามแผน (working-time.js: วันอาทิตย์ / วันหยุดไม่นับ) 1–120 วัน
//   ปล่อย = หน้าต่างยืนยันเดิม (ผลต่อใบสั่งผลิต · เหตุผล) → app_gantt_save patch { days: N | null } · ยกเลิก / Esc = แท่งกลับที่เดิม · ลองจัดแผน = เพิ่มรายการที่ลอง ไม่บันทึก
//   สิทธิ์เดียวกับการแก้คิว (rights.depts) · ผู้จัดการแผนกแก้งานที่ฝ่ายวางแผนล็อกไม่ได้ · ฐานข้อมูลเก่า (app_gantt_plan ไม่ส่ง manualDays: true) = ไม่มีที่จับ ไม่มีช่องจำนวนวัน
//   ที่จับ (data-gantt-days) เห็นเมื่อชี้ / โฟกัสในแท่ง / แท่งที่แตะเลือกไว้ (.is-picked อยู่ข้ามการวาดใหม่ จนแตะแท่งอื่น / ที่ว่าง / เปลี่ยนมุมมองหรือแผนก) · แตะที่จับโดยไม่ลาก = แตะแท่ง · ช่องจำนวนวัน + "ล้าง" ในรายละเอียดงานเป็นทางของแป้นพิมพ์
//   แท่งที่กำหนดเองมีวงเล็บท้ายแท่ง (.gantt-manual) · รายละเอียดบอกทั้งจำนวนวันที่กำหนดและเวลาที่คำนวณได้
// โหลดหลัง modules/production-schedule.js และ modules/working-time.js (ใช้ตอนวาด)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeEngine = isNode ? require("./production-schedule.js") : null;
  const engine = () => nodeEngine ?? root.MNP_PRODUCTION_SCHEDULE;
  // ข้อความของรหัสผิดพลาด (modules/gantt-data.js เป็นที่เดียว) · หน้านี้ใช้ก่อนส่งให้ฐานข้อมูลด้วย (ตรวจล็อก / เหตุผล) ข้อความจึงตรงกัน
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeData = isNode ? require("./gantt-data.js") : null;
  const messageOf = (code) => (nodeData ?? root.MNP_GANTT_DATA)?.errorText?.(code) ?? "ทำรายการนี้ไม่ได้";
  // เวลาทำงานของบริษัท (ปัดจำนวนวันของการลากปลายแท่ง)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeWorkingTime = isNode ? require("./working-time.js") : null;
  const workTime = () => nodeWorkingTime ?? root.MNP_WORKING_TIME;

  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  const BANGKOK_OFFSET = 7 * HOUR;
  const MAX_RANGE_DAYS = 370; // ช่วงที่วาดไม่เกินนี้นับจากวันเริ่มช่วง (ที่เกินถูกตัดที่ขอบ)
  const PAD_DAYS = 2; // เผื่อก่อนวันนี้และหลังงานสุดท้าย
  const MIN_BAR_PX = 6; // งานสั้นต้องยังแตะได้
  const OPEN_ALL_LIMIT = 150; // แถวลูกรวมเกินนี้ = กลุ่มที่ไม่ใช่กลุ่มแรกเริ่มต้นพับ
  const ZOOMS = Object.freeze({ day: Object.freeze({ id: "day", label: "วัน", dayPx: 36 }), week: Object.freeze({ id: "week", label: "สัปดาห์", dayPx: 11 }) });
  // มุมมองแรก (ไม่มี gv) = ภาพรวม · gv ที่ไม่รู้จัก = ภาพรวม
  const VIEWS = Object.freeze([{ id: "overview", label: "ภาพรวม" }, { id: "dept", label: "ตามแผนก" }, { id: "order", label: "ตามใบสั่งผลิต" }, { id: "history", label: "ประวัติการแก้" }, { id: "capacity", label: "กำลังการผลิต" }]);
  const DEFAULT_VIEW = "overview";
  // กระดานสถานะ (B) และผังสายการผลิต (C): มุมมองของผู้ดูภาพรวมทุกแผนก (modules/factory-board-pages.js · สิทธิ์ดู factory-status.js access) · ฝ่ายขายเปิดได้เฉพาะสองมุมมองนี้ (options.boardOnly)
  const BOARD_VIEWS = Object.freeze([{ id: "board", label: "กระดานสถานะ" }, { id: "flow", label: "ผังสายการผลิต" }]);
  const isBoardView = (view) => BOARD_VIEWS.some((item) => item.id === view);
  // มุมมองที่วาดเป็นแผนผังเวลา (แท่ง · วันนี้ · ซูม · ชิปสถานะ · วัตถุดิบไม่พอ · เก็บแผนตั้งต้น)
  const TIMELINE_VIEWS = Object.freeze(["overview", "dept", "order"]);
  const HISTORY_PAGE = 50; // แถวประวัติต่อครั้ง ("แสดงเพิ่ม" ทีละเท่านี้) · ฐานข้อมูลส่งล่าสุดไม่เกิน 500 แถว
  const HISTORY_MAX = 500;
  const QUEUE_DEPTS_DEFAULT = Object.freeze(["RB", "GR", "PT", "BG", "PK"]);
  const queueDepts = () => engine().QUEUE_DEPTS ?? QUEUE_DEPTS_DEFAULT;
  // เรียงจากแย่สุด: ใช้ทั้งลำดับชิปและการรวมสถานะของแผนก (ช้า > เสี่ยง > กำลังทำ > ยังไม่เริ่ม > เสร็จ)
  const STATES = Object.freeze(["late", "risk", "progress", "todo", "done"]);
  const STATE_LABEL = Object.freeze({ late: "ช้ากว่ากำหนด", risk: "เสี่ยง", progress: "กำลังทำ", todo: "ยังไม่เริ่ม", done: "เสร็จแล้ว" });
  const DEFAULT_STATES = Object.freeze(["late", "risk", "progress", "todo"]); // ค่าตั้งต้น: ซ่อนงานที่เสร็จแล้ว (งานเปิดไม่ถูกกลบ)
  const TH_MONTHS = Object.freeze(["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]);
  const REASON_TEXT = Object.freeze({
    "no-target": "ยังไม่ได้ตั้งเป้าชิ้น/ชม.",
    "no-standard": "ยังไม่ได้ตั้งเวลามาตรฐานของสูตรยาง",
    "no-recipe": "ยังไม่ได้ผูกสูตรยาง",
    "no-weight": "ยังไม่รู้น้ำหนักต่อหน่วย",
    "no-access": "บัญชีนี้อ่านสูตรยางและเวลามาตรฐานของ RB ไม่ได้",
  });
  const FALLBACK_NOTE = "ยังไม่มีเวลามาตรฐาน";
  // no-access: งานนั้นอาจมีเวลามาตรฐานอยู่จริง แต่บัญชีนี้อ่านไม่ได้ จึงเป็นการประมาณ ไม่ใช่ "ยังไม่มี"
  const ESTIMATE_NOTE = "ประมาณจากค่าตั้งต้น";
  const NO_ACCESS_TAIL = "แผนของ RB และแผนกถัดไปอาจต่างจากที่ฝ่ายวางแผนเห็น";
  // เฟส 4 M1: วัตถุดิบไม่พอ (เตือนเท่านั้น ไม่เลื่อนวัน)
  const SHORT_LABEL = "วัตถุดิบไม่พอ";
  const SHORT_HELP = "ของในมือ (ไม่นับของที่สั่งซื้อไว้) ไม่พอเมื่อจัดให้งานที่เริ่มก่อนตามแผน · เตือนเท่านั้น วันในแผนไม่เลื่อน";
  const SHORT_LINES_MAX = 8;
  const isNoAccess = (stage) => stage?.source === "fallback" && stage.reason === "no-access";
  // กำหนดจำนวนวันเอง (20270221010000): 1–120 วันทำงาน · 8 ชม. ต่อวัน (working-time.js)
  const MANUAL_NOTE = "กำหนดจำนวนวันเอง";
  const DAYS_MIN = 1;
  const DAYS_MAX = 120;
  const HOURS_PER_DAY_DEFAULT = 8;
  const hoursPerDay = () => workTime()?.HOURS_PER_DAY ?? HOURS_PER_DAY_DEFAULT;
  const FALLBACK_DAYS_DEFAULT = 2;
  const STEP_DEPTS_DEFAULT = Object.freeze(["GR", "PT", "BG", "PK"]);

  // ---------- ตัวช่วยทั่วไป ----------
  const fallbackEsc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const esc = (value) => (typeof root.escapeHtml === "function" ? root.escapeHtml(value) : fallbackEsc(value));
  const arrayOf = (value) => (Array.isArray(value) ? value : []);
  const num = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : 0);
  const px = (value) => `${Math.round(value * 100) / 100}px`;
  const stageDepts = () => engine().STAGE_DEPTS;

  // ---------- เวลาและวันที่ (เวลาไทย Asia/Bangkok · ปี พ.ศ.) ----------
  const bangkokParts = (ms) => { const date = new Date(ms + BANGKOK_OFFSET); return { y: date.getUTCFullYear(), m: date.getUTCMonth(), d: date.getUTCDate(), h: date.getUTCHours(), min: date.getUTCMinutes(), wd: date.getUTCDay() }; };
  const dayStart = (ms) => Math.floor((ms + BANGKOK_OFFSET) / DAY) * DAY - BANGKOK_OFFSET;
  const dayKey = (ms) => new Date(ms + BANGKOK_OFFSET).toISOString().slice(0, 10);
  function fmtDate(ms) {
    if (!Number.isFinite(ms)) return "-";
    const p = bangkokParts(ms);
    return `${p.d} ${TH_MONTHS[p.m]} ${p.y + 543}`;
  }
  const fmtTime = (ms) => { const p = bangkokParts(ms); return `${String(p.h).padStart(2, "0")}:${String(p.min).padStart(2, "0")}`; };
  const fmtDateTime = (ms) => (Number.isFinite(ms) ? `${fmtDate(ms)} ${fmtTime(ms)}` : "-");
  const fmtShort = (ms) => { const p = bangkokParts(ms); return `${p.d} ${TH_MONTHS[p.m]}`; };
  function fmtQty(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "0";
    return n.toLocaleString("th-TH", { maximumFractionDigits: Number.isInteger(n) ? 0 : 2 });
  }

  // ---------- สเกลเวลา → พิกเซล ----------
  // ช่วงที่แสดง: เริ่มต้นวัน (เวลาไทย) ของ min(เริ่มของแผนทั้งหมด, วันนี้ − 2 วัน) ถึงสิ้นวันหลังงานสุดท้าย + 2 วัน · ไม่เกิน MAX_RANGE_DAYS วันนับจากวันเริ่ม
  function rangeOf(horizon, now) {
    const nowMs = Number.isFinite(now) ? now : Date.now();
    const first = Math.min(Number.isFinite(horizon?.start) ? horizon.start : nowMs, nowMs - PAD_DAYS * DAY);
    const last = Math.max(Number.isFinite(horizon?.end) ? horizon.end : nowMs, nowMs);
    const start = dayStart(first);
    const end = Math.min(dayStart(last) + (PAD_DAYS + 1) * DAY, start + MAX_RANGE_DAYS * DAY);
    return { start, end, days: Math.max(1, Math.round((end - start) / DAY)) };
  }
  const xOf = (ms, range, dayPx) => ((ms - range.start) / DAY) * dayPx;
  const chartWidth = (range, dayPx) => range.days * dayPx;
  // แท่งหนึ่ง: คืน { left, width } ตัดที่ขอบช่วง · อยู่นอกช่วงทั้งหมด = null · กว้างอย่างน้อย MIN_BAR_PX
  function barGeometry(startMs, finishMs, range, dayPx) {
    if (!Number.isFinite(startMs) || !Number.isFinite(finishMs)) return null;
    const total = chartWidth(range, dayPx);
    const from = xOf(Math.min(startMs, finishMs), range, dayPx);
    const to = xOf(Math.max(startMs, finishMs), range, dayPx);
    if (to < 0 || from > total) return null;
    const left = Math.min(Math.max(from, 0), Math.max(0, total - MIN_BAR_PX));
    const right = Math.min(Math.max(to, 0), total);
    // เริ่มก่อน / ต่อหลังช่วงที่วาด = ขอบนั้นเหลี่ยมพร้อมรอยตัด (ชื่อที่อ่านออกเสียงและ title มีวันจริงอยู่แล้ว)
    return { left, width: Math.max(MIN_BAR_PX, right - left), ...(from < 0 ? { cutStart: true } : {}), ...(to > total ? { cutEnd: true } : {}) };
  }
  // วันอาทิตย์ / วันหยุดบริษัท เป็นช่วงต่อเนื่อง (แถบเงาเดียวต่อช่วง ไม่ใช่ต่อวัน) → [{ from: ดัชนีวัน, count, kind: "sun" | "hol" }]
  function offRuns(range, holidays) {
    const set = holidays instanceof Set ? holidays : new Set(arrayOf(holidays).map((item) => String(typeof item === "object" && item ? item.holiday_date ?? "" : item).slice(0, 10)));
    const runs = [];
    for (let index = 0; index < range.days; index += 1) {
      const midnight = range.start + index * DAY;
      const kind = set.has(dayKey(midnight)) ? "hol" : bangkokParts(midnight).wd === 0 ? "sun" : "";
      if (!kind) continue;
      const last = runs[runs.length - 1];
      if (last && last.kind === kind && last.from + last.count === index) last.count += 1;
      else runs.push({ from: index, count: 1, kind });
    }
    return runs;
  }
  // หัวแกนเวลา: เดือน (แถวบน) และวัน / สัปดาห์ (แถวล่าง) · สัปดาห์เริ่มวันจันทร์ · off = วันอาทิตย์ / วันหยุดของวันที่เซลล์เริ่ม (เฉพาะซูมวัน)
  function headerCells(range, zoom, holidays) {
    const dayPx = (ZOOMS[zoom] ?? ZOOMS.day).dayPx;
    const set = holidays instanceof Set ? holidays : new Set();
    const months = [];
    const cells = [];
    let weekFrom = null;
    const closeWeek = (endIndex) => {
      if (weekFrom === null) return;
      cells.push({ label: fmtShort(range.start + weekFrom * DAY), left: weekFrom * dayPx, width: (endIndex - weekFrom) * dayPx, off: "" });
      weekFrom = null;
    };
    for (let index = 0; index < range.days; index += 1) {
      const midnight = range.start + index * DAY;
      const p = bangkokParts(midnight);
      const monthLabel = `${TH_MONTHS[p.m]} ${p.y + 543}`;
      const last = months[months.length - 1];
      if (last && last.label === monthLabel) last.width += dayPx;
      else months.push({ label: monthLabel, left: index * dayPx, width: dayPx });
      if (zoom === "week") {
        if (p.wd === 1) { closeWeek(index); }
        if (weekFrom === null) weekFrom = index;
      } else {
        cells.push({ label: String(p.d), left: index * dayPx, width: dayPx, off: set.has(dayKey(midnight)) ? "hol" : p.wd === 0 ? "sun" : "" });
      }
    }
    if (zoom === "week") closeWeek(range.days);
    return { months, cells };
  }

  // ---------- ป้ายบนแท่ง · การซ้อนช่องของภาพรวม (ส่วนล้าง ไม่วัด DOM) ----------
  // ความกว้างของข้อความโดยประมาณเป็น px ที่ตัวอักษร 12.5 px น้ำหนัก 600 (Anuphan · .gantt-bar-text / .gantt-bar-out) · ค่าคงที่ต่อตัวอักษร เทสต์ใน Node ได้
  //   สระบน / ล่างและวรรณยุกต์ไทยไม่กินที่ (0 px) · ค่าต่อตัวอักษรวัดจาก Chrome (2026-12-10 · ส่วนที่ไม่หนากินที่น้อยกว่านี้) แล้วเผื่ออีก LABEL_SLACK ป้ายจึงไม่ล้นที่ที่จองไว้
  const LABEL_PX = Object.freeze({ thai: 8, thaiWide: 7.6, thaiVowel: 6.2, thaiNarrow: 4.5, digit: 7.4, upper: 8.4, upperWide: 11.2, lower: 6.6, lowerWide: 10, space: 3, percent: 11.8, dash: 5, narrow: 4.3, other: 8.2 });
  const LABEL_SLACK = 1.03;
  const isThaiMark = (code) => code === 0x0e31 || (code >= 0x0e34 && code <= 0x0e3a) || (code >= 0x0e47 && code <= 0x0e4e);
  const THAI_NARROW = new Set([0x0e40, 0x0e42, 0x0e43, 0x0e44]); // เ โ ใ ไ
  function charWidth(char) {
    const code = char.codePointAt(0);
    if (isThaiMark(code)) return 0;
    if (code >= 0x0e01 && code <= 0x0e2e) return LABEL_PX.thai; // พยัญชนะ
    if (THAI_NARROW.has(code)) return LABEL_PX.thaiNarrow;
    if (code === 0x0e41) return LABEL_PX.thaiWide; // แ
    if (code >= 0x0e50 && code <= 0x0e59) return LABEL_PX.digit; // เลขไทย
    if (code >= 0x0e00 && code <= 0x0e7f) return LABEL_PX.thaiVowel; // ะ า ำ ๆ ฯ
    if (code === 0x20 || code === 0xa0) return LABEL_PX.space;
    if (code >= 0x30 && code <= 0x39) return LABEL_PX.digit;
    if (char === "M" || char === "W") return LABEL_PX.upperWide;
    if (char === "m" || char === "w") return LABEL_PX.lowerWide;
    if (code >= 0x41 && code <= 0x5a) return LABEL_PX.upper;
    if (code >= 0x61 && code <= 0x7a) return LABEL_PX.lower;
    if (char === "%") return LABEL_PX.percent;
    if (char === "-" || char === "–") return LABEL_PX.dash;
    if (".,:;'|!()[]/·".includes(char)) return LABEL_PX.narrow;
    return LABEL_PX.other;
  }
  function textWidth(text) {
    let width = 0;
    for (const char of String(text ?? "")) width += charWidth(char);
    return Math.ceil(width * LABEL_SLACK);
  }
  const LABEL_INSET = 18; // ที่ในแท่งที่ป้ายใช้ไม่ได้: ขอบ 2 + 2 (ทุกแท่งกว้างเท่ากัน) · ระยะ 4 + 4 (max-width: 100% − 8 px) · padding 3 + 3 (.gantt-bar-text)
  const CLIP_MIN = 40; // ที่ในแท่งน้อยกว่านี้ไม่ใส่ป้ายที่ตัดท้าย (เหลือไม่ถึงสองสามตัวอักษร อ่านไม่ได้)
  const LABEL_GAP = 4; // ระยะจากแท่งถึงป้ายที่วางข้างแท่ง
  const SIDE_MAX = Object.freeze({ day: 280, week: 150 }); // ป้ายข้างแท่งกว้างไม่เกินนี้ (ซูมสัปดาห์สั้นกว่า ไม่ให้ช่องซ้อนบานจนอ่านไม่ออก)
  // เปิดครั้งแรก / ปุ่มวันนี้: เห็นงานก่อนวันนี้กี่วัน (แท่งที่กำลังทำจึงเห็นเป็นแท่ง ไม่ใช่เศษปลายแท่งที่โผล่จากใต้คอลัมน์ชื่อ)
  const LEAD_DAYS = Object.freeze({ day: 2, week: 7 });
  const SHORT_MARK_PX = 18; // ป้าย "!" วัตถุดิบไม่พอ 14 px + ระยะ 4 px (ต้นป้ายในแท่ง และ .gantt-short.is-lead ต้นป้ายข้างแท่ง)
  const AFTER_MARK_PX = 17; // ป้าย "!" ถัดจากแท่งแคบที่ไม่มีป้าย (.gantt-short.is-after: ห่าง 3 px + 14 px)
  // วางป้ายหนึ่งแท่ง: texts = ข้อความจากยาวไปสั้น · ไม่มีที่ = ไม่มีป้าย (ข้อความเต็มอยู่ใน title / aria-label)
  //   รอบแรก ทีละข้อความ: ในแท่ง → ติดแท่งข้างขวา → ติดแท่งข้างซ้าย (ไม่ทับสิ่งที่ต้องหลบ ไม่เกินขอบแผนผัง)
  //   รอบสอง (เมื่อไม่มีข้อความไหนติดแท่งได้เลย): ข้ามสิ่งที่ต้องหลบไปวางถัดจากมัน
  //   geometry = { left, width } ของแท่ง · total = ความกว้างแผนผัง · reserve = ที่ของป้าย "!" (ต้นป้ายในแท่ง หรือต้นป้ายข้างแท่ง)
  //   avoid = { from, to } ช่วงที่ป้ายข้างแท่งต้องไม่ทับ (เครื่องหมายกำหนดส่งเข้าคลัง) · null = ไม่มี
  //   free = { from, to } ที่ว่างข้างแท่งในช่องเดียวกัน (ภาพรวม: ถึงแท่งข้างเคียง · ไม่ส่ง = ทั้งแผนผัง) · clip = ไม่มีที่เลย = ป้ายยาวสุดตัดท้ายในแท่ง (…)
  //   คืน { text, place: "in" | "right" | "left" | "none", x (ซ้ายของป้ายข้างแท่ง), width, from, to (ช่วงที่แท่งกับป้ายใช้จริง) }
  const SIDE_CLIP_MIN = 64; // ชื่อที่ตัดท้ายข้างแท่งต้องเหลืออย่างน้อยเท่านี้จึงยังอ่านออก
  function placeLabel(texts, geometry, total, { zoom = "day", reserve = 0, avoid = null, free = null, clip = false } = {}) {
    const left = geometry.left;
    const right = geometry.left + geometry.width;
    const inner = geometry.width - LABEL_INSET - reserve;
    const cap = SIDE_MAX[zoom] ?? SIDE_MAX.day;
    const minX = Math.max(0, free?.from ?? 0);
    const maxX = Math.min(total, free?.to ?? total);
    const clear = (x, width) => !avoid || x + width <= avoid.from || x >= avoid.to;
    const list = arrayOf(texts).filter(Boolean).map((text) => ({ text, width: textWidth(text) }));
    const onRight = (text, width, x) => ({ text, place: "right", x, width, from: left, to: x + width });
    const onLeft = (text, width, x) => ({ text, place: "left", x, width, from: x, to: right });
    for (const { text, width: own } of list) {
      if (own <= inner) return { text, place: "in", x: left, width: own, from: left, to: right };
      const width = own + reserve;
      if (own > cap) continue; // เพดานนับเฉพาะข้อความ (ป้าย "!" ข้างหน้าไม่ทำให้ชื่อหาย)
      const rightX = right + LABEL_GAP;
      if (rightX + width <= maxX && clear(rightX, width)) return onRight(text, width, rightX);
      const leftX = left - LABEL_GAP - width;
      if (leftX >= minX && clear(leftX, width)) return onLeft(text, width, leftX);
    }
    if (avoid) {
      for (const { text, width: own } of list) {
        const width = own + reserve;
        if (own > cap) continue; // เพดานนับเฉพาะข้อความ (ป้าย "!" ข้างหน้าไม่ทำให้ชื่อหาย)
        // ◆ ที่ยื่นเลยปลายแท่ง (รวมกรณีคร่อมปลายแท่ง) = ข้ามไปวางหลัง ◆ · ฝั่งซ้ายกลับกัน
        if (avoid.to > right && avoid.to + width <= maxX) return onRight(text, width, avoid.to);
        if (avoid.from < left && avoid.from - width >= minX) return onLeft(text, width, avoid.from - width);
      }
    }
    // ตัดท้ายชื่อ (ชื่อเต็มอยู่ใน title): ที่ที่กว้างกว่าระหว่างในแท่งกับข้างแท่ง
    if (clip && list.length) {
      const { text, width: own } = list[list.length - 1];
      // ที่ว่างข้างแท่งแต่ละช่วง [จาก, ถึง] · มี ◆ ข้างแท่ง = ก่อนถึง ◆ หรือเลย ◆ ไป
      const roomIn = ([from, to]) => Math.min(own, cap, to - from - reserve);
      const widest = (spans) => spans.reduce((best, span) => (roomIn(span) > roomIn(best) ? span : best));
      const rightSpan = widest(avoid && avoid.to > right ? [[right + LABEL_GAP, Math.min(maxX, avoid.from)], [Math.max(right + LABEL_GAP, avoid.to), maxX]] : [[right + LABEL_GAP, maxX]]);
      const leftSpan = widest(avoid && avoid.from < left ? [[Math.max(minX, avoid.to), left - LABEL_GAP], [minX, Math.min(left - LABEL_GAP, avoid.from)]] : [[minX, left - LABEL_GAP]]);
      const roomRight = roomIn(rightSpan);
      const roomLeft = roomIn(leftSpan);
      if (inner >= CLIP_MIN && inner >= Math.max(roomRight, roomLeft)) return { text: list[0].text, place: "in", x: left, width: inner, from: left, to: right };
      if (roomRight >= SIDE_CLIP_MIN) return onRight(text, roomRight + reserve, rightSpan[0]);
      if (roomLeft >= SIDE_CLIP_MIN) return onLeft(text, roomLeft + reserve, leftSpan[1] - roomLeft - reserve);
      if (inner >= CLIP_MIN) return { text: list[0].text, place: "in", x: left, width: inner, from: left, to: right };
    }
    return { text: "", place: "none", x: left, width: 0, from: left, to: right };
  }
  const pctOf = (row) => `${Math.round(Math.min(1, Math.max(0, num(row?.progress))) * 100)}%`;
  // % บนป้าย: เฉพาะงานที่ทำไปแล้ว (0% = ยังไม่เริ่ม สีของแท่งบอกอยู่แล้ว) · งานเสร็จแสดง 100% เสมอ
  //   นับจากค่าที่ปัดแล้ว (0 < progress < 0.005 = "0%" จึงไม่แสดง)
  const shownPct = (row) => (row?.state === "done" ? "100%" : pctOf(row) !== "0%" ? pctOf(row) : "");
  // ชื่อลูกค้าบนแท่ง (สั้น): ตัด "บริษัท / บจก. / หจก. / ห้างหุ้นส่วนจำกัด" ข้างหน้า และ "จำกัด (มหาชน) / Co., Ltd. / PCL …" ข้างท้าย
  //   ไม่เหลือข้อความ = ชื่อเต็ม · ชื่อเต็มยังอยู่ใน title / aria-label / popup / ชื่อแถว / ค้นหา / ส่งออก
  //   ตัดแต่ละส่วนครั้งเดียว · คำท้ายต้องเป็นคำแยก: ไทยมีช่องว่างข้างหน้า ("ไร้ขีดจำกัด" ไม่ถูกตัด) อังกฤษมีช่องว่าง / จุลภาคข้างหน้า ("Zinc" "Unlimited" ไม่ถูกตัด)
  const NAME_HEAD = /^(?:บริษัทฯ|บริษัท|บจก\.|บจก|หจก\.|หจก|ห้างหุ้นส่วนจำกัด|ห้างหุ้นส่วนสามัญ)\s*/u;
  const NAME_TAIL_TH = /\s+(?:จำกัด\s*\(มหาชน\)|\(มหาชน\)|จำกัด)$/u;
  const NAME_TAIL_EN = /[\s,]+(?:public\s+company\s+limited|company\s+limited|co\.?\s*,?\s*ltd\.?|ltd\.?|limited|pcl\.?|plc\.?|inc\.?)$/iu;
  function shortCustomer(name) {
    const full = String(name ?? "").replace(/\s+/g, " ").trim();
    // ท้ายก่อนหัว: "บริษัท จำกัด" ไม่เหลือแค่ "จำกัด" (ว่าง = ชื่อเต็ม)
    const short = full.replace(NAME_TAIL_TH, "").replace(NAME_TAIL_EN, "").replace(/[\s,]+$/u, "").replace(NAME_HEAD, "").trim();
    return short || full;
  }
  // สีพื้นของแท่ง = ลูกค้า (สีขอบ = สถานะ): จานสี CUSTOMER_TONES สีใน styles.css (.gantt-bar.is-cust-N) ให้ตามลำดับลูกค้า (ไม่ใช่ hash: hash ชนกันแม้มีลูกค้าไม่กี่ราย)
  //   คีย์ = ชื่อสั้นตัวพิมพ์เล็ก (ชื่อเดียวกับป้ายบนแท่ง: "บจก. ก" กับ "ก จำกัด" สีเดียวกัน) · ใบสั่งผลิตเก็บลูกค้าเป็นชื่อ (bom_orders.customer เป็นข้อความ ไม่มีรหัสลูกค้า)
  //   จึงไม่มีรหัสให้ใช้: เปลี่ยนชื่อลูกค้า = เป็นอีกคีย์หนึ่ง สีอาจเปลี่ยน (ใบเก่ายังใช้ชื่อเดิมก็เป็นอีกสี) · ป้ายบนแท่งเปลี่ยนตามชื่ออยู่แล้ว
  //   customerTones(orders) = ลูกค้าทุกรายของแผนที่โหลด (ก่อนกรอง / มุมมอง / ซูม) เรียงด้วย localeCompare ภาษาไทย → สีที่ (ลำดับ mod จำนวนสี)
  //   ลูกค้าไม่เกินจำนวนสี = ไม่มีสีซ้ำ · สีเดิมทุกมุมมองและหลังกรอง · สีเลื่อนเมื่อชุดลูกค้าในแผนเปลี่ยนเท่านั้น (มีใบของลูกค้ารายใหม่ / ใบสุดท้ายของลูกค้ารายหนึ่งหมดจากแผน) ซึ่งยอมรับได้
  //   extra = ใบที่ไม่อยู่ในแผนจริง (ใบสมมติของการลองจัดแผน): ต่อท้ายลำดับ สีของลูกค้าจริงจึงไม่เลื่อนระหว่างลอง · ไม่มีลูกค้า = สีกลาง (is-cust-none)
  const CUSTOMER_TONES = 10;
  function customerKey(order) {
    const name = shortCustomer(order?.customer).toLowerCase();
    return name ? `name:${name}` : "";
  }
  function customerTones(orders, extra = []) {
    const keysOf = (list) => [...new Set(arrayOf(list).map(customerKey).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));
    const keys = keysOf(orders);
    const known = new Set(keys);
    for (const key of keysOf(extra)) if (!known.has(key)) keys.push(key);
    return new Map(keys.map((key, index) => [key, index % CUSTOMER_TONES]));
  }
  function customerTone(order, tones) {
    const key = customerKey(order);
    return key && tones instanceof Map && tones.has(key) ? tones.get(key) : null;
  }
  const customerClass = (order, tones) => { const tone = customerTone(order, tones); return tone === null ? "is-cust-none" : `is-cust-${tone}`; };
  // ข้อความของแท่งในภาพรวม: ลูกค้า (ชื่อสั้น) · เลขใบ · % → ลูกค้า · % → ลูกค้า (ใบไม่มีลูกค้า = เลขใบแทน · ไม่มี % เมื่อยังไม่เริ่ม)
  function overviewTexts(row, order) {
    const who = order?.customer ? shortCustomer(order.customer) : String(order?.no || row?.orderId || "");
    const no = order?.customer ? String(order?.no ?? "") : "";
    const pct = shownPct(row);
    return [...new Set([[who, no, pct].filter(Boolean).join(" · "), [who, pct].filter(Boolean).join(" · "), who])];
  }
  // ข้อความของแท่งแผนกในมุมมองใบ: แค่ % (ชื่อแผนกอยู่ในชื่อแถวแล้ว) · ยังไม่เริ่ม = ไม่มีป้าย
  const deptBarTexts = (row) => (shownPct(row) ? [shownPct(row)] : []);
  // ช่องของแท่ง (interval partitioning): เรียงตามจุดเริ่ม แล้วใช้ช่องที่ว่างเร็วสุดจาก min-heap ของจุดจบ · O(n log n) · ช่องน้อยที่สุดที่ไม่ทับกัน
  //   spans = [{ from, to }] เป็น px (รวมป้ายข้างแท่งและเครื่องหมาย) · gap = ระยะห่างอย่างน้อยระหว่างแท่งในช่องเดียวกัน · คืน { lanes: ช่องของแต่ละ span (ดัชนีเดิม), count }
  const LANE_GAP = 6;
  function packLanes(spans, gap = LANE_GAP) {
    const list = arrayOf(spans);
    const order = list.map((_, index) => index).sort((a, b) => list[a].from - list[b].from || list[a].to - list[b].to || a - b);
    const heap = []; // [จุดจบ, ช่อง] · น้อยสุดอยู่บน (จุดจบ แล้วช่อง)
    const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
    const push = (item) => {
      heap.push(item);
      for (let at = heap.length - 1; at > 0;) {
        const up = (at - 1) >> 1;
        if (!less(heap[at], heap[up])) break;
        [heap[at], heap[up]] = [heap[up], heap[at]];
        at = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let at = 0; ;) {
          const l = 2 * at + 1;
          const r = l + 1;
          let min = at;
          if (l < heap.length && less(heap[l], heap[min])) min = l;
          if (r < heap.length && less(heap[r], heap[min])) min = r;
          if (min === at) break;
          [heap[at], heap[min]] = [heap[min], heap[at]];
          at = min;
        }
      }
      return top;
    };
    const lanes = new Array(list.length);
    let count = 0;
    for (const index of order) {
      const span = list[index];
      lanes[index] = heap.length && heap[0][0] + gap <= span.from ? pop()[1] : count++;
      push([span.to, lanes[index]]);
    }
    return { lanes, count };
  }

  // ---------- ตัวกรอง (อ่านจาก URL) ----------
  const canonicalStates = (set) => STATES.filter((id) => set.has(id));
  const sameList = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
  // get(name) = ค่าพารามิเตอร์ของ URL (URLSearchParams.get) · options.dept = แผนกตั้งต้น (โมดูลแผนก) · raw = ค่าที่อยู่ใน URL จริง (ใช้สร้างลิงก์ที่คงตัวกรองอื่นไว้)
  function readFilters(get, options = {}) {
    const depts = engine().STAGE_DEPTS;
    const gv = get("gv");
    // options.boards = มุมมองกระดาน / ผังเปิดให้บัญชีนี้ · options.boardOnly = เปิดได้เฉพาะสองมุมมองนั้น (ฝ่ายขาย) ค่าตั้งต้น = กระดาน
    const fallbackView = options.boardOnly ? BOARD_VIEWS[0].id : DEFAULT_VIEW;
    const viewIds = [...(options.boardOnly ? [] : VIEWS.map((item) => item.id)), ...(options.boards || options.boardOnly ? BOARD_VIEWS.map((item) => item.id) : [])];
    const view = viewIds.includes(gv) ? gv : fallbackView;
    const zoom = get("gz") === "week" ? "week" : "day";
    const gd = String(get("gd") ?? "");
    const defaultDept = depts.includes(options.dept) ? options.dept : "";
    const dept = gd === "all" ? "" : depts.includes(gd) ? gd : defaultDept;
    const stRaw = get("st");
    let states = new Set(DEFAULT_STATES);
    let st = null;
    if (stRaw === "none") { states = new Set(); st = "none"; }
    else if (typeof stRaw === "string" && stRaw) {
      const picked = new Set(stRaw.split(",").filter((id) => STATES.includes(id)));
      if (picked.size) { states = picked; st = canonicalStates(picked).join(","); }
    }
    const q = String(get("q") ?? "").trim().slice(0, 100);
    // gn = จำนวนแถวประวัติที่แสดง (ทีละ HISTORY_PAGE ไม่เกิน HISTORY_MAX)
    const gnRaw = Number(get("gn"));
    const shown = Number.isInteger(gnRaw) && gnRaw > HISTORY_PAGE ? Math.min(HISTORY_MAX, gnRaw) : HISTORY_PAGE;
    // gs=1 (เฟส 4 M1) = แสดงเฉพาะงานที่วัตถุดิบไม่พอ
    const short = get("gs") === "1";
    // gx=1 = ภาพรวมแสดงแผนกที่ไม่มีคิวด้วย (AUX_DEPTS)
    const aux = get("gx") === "1";
    return { view, zoom, dept, defaultDept, states, q, shown, short, aux, raw: { gv: view === fallbackView ? null : view, gz: zoom === "week" ? "week" : null, gd: gd === "all" || depts.includes(gd) ? gd : null, st: sameList(canonicalStates(states), DEFAULT_STATES) ? null : st, q: q || null, gn: shown > HISTORY_PAGE ? String(shown) : null, gs: short ? "1" : null, gx: aux ? "1" : null } };
  }
  // ค่า gd ของแผนกที่เลือก: ตรงกับแผนกตั้งต้น = ไม่ใส่ · ทุกแผนกในโมดูลที่มีแผนกตั้งต้น = "all"
  const deptParam = (value, defaultDept) => (value === defaultDept ? null : value === "" ? "all" : value);
  // ค่า st หลังสลับสถานะหนึ่ง: เท่าค่าตั้งต้น = ไม่ใส่ · ว่าง = "none"
  function toggleStateParam(states, id) {
    const next = new Set(states);
    if (next.has(id)) next.delete(id); else next.add(id);
    const list = canonicalStates(next);
    if (!list.length) return "none";
    return sameList(list, DEFAULT_STATES) ? null : list.join(",");
  }

  // แผนกที่ไม่มีคิวของตัวเอง (งานตามใบ ไม่แย่งเครื่องกัน): ภาพรวมซ่อนไว้ตั้งต้น ให้แผนกผลิตเห็นครบในจอเดียว · ปุ่มในแถบเครื่องมือเปิด / ปิด
  //   เลือกแผนกนั้นเอง หรือกรองเฉพาะวัตถุดิบไม่พอ (งานเบิกอยู่ที่ ST) = แสดงเสมอ
  const auxDepts = () => engine().STAGE_DEPTS.filter((dept) => !queueDepts().includes(dept));
  const auxHidden = (filters) => filters.view === "overview" && !filters.dept && !filters.short && !filters.aux;

  // ---------- สถานะรวมและข้อความ ----------
  const stateRank = (state) => STATES.length - STATES.indexOf(state);
  const worstState = (states) => states.reduce((worst, state) => (stateRank(state) > stateRank(worst) ? state : worst), "done");
  const uomText = (uom, uoms) => uoms?.[uom]?.label ?? uom ?? "";
  // สถานะเป็นคำ: order = แถวของใบ (ใช้ daysLate) · note ต่อท้ายบอกพักงาน
  function stateWords(stage, order) {
    const late = Math.max(0, num(order?.daysLate));
    let text;
    if (stage.state === "done") text = "เสร็จแล้ว";
    else if (stage.state === "late") text = late > 0 ? `ช้ากว่ากำหนดส่งเข้าคลัง ${late} วัน` : "ช้ากว่ากำหนด";
    else if (stage.state === "risk") text = order?.late ? `เสี่ยง · ใบนี้ช้ากว่ากำหนดส่งเข้าคลัง ${late} วัน` : "เสี่ยง · เลยกำหนดเสร็จของแผนก";
    else if (stage.state === "progress") text = `กำลังทำ ${Math.round(num(stage.progress) * 100)}%`;
    else text = "ยังไม่เริ่ม";
    return stage.hold ? `${text} · พักงานไว้` : text;
  }
  // ที่มาของเวลา (บรรทัดเดียว) · กำหนดจำนวนวันเอง = จำนวนวันที่กำหนด + เวลาที่คำนวณได้ (เวลามาตรฐาน / ประมาณการ)
  function sourceText(stage, fallbackDays) {
    if (stage.source === "manual") {
      const computed = { ...stage, source: stage.computedSource, reason: stage.computedReason ?? "" };
      const hours = Number(stage.computedHours);
      let calc = "";
      if (computed.source === "standard" && Number.isFinite(hours)) calc = `ตามเวลามาตรฐาน ${hoursWords(hours)}`;
      else if (computed.source === "fallback" || computed.source === "fixed") calc = `ตามคำนวณ: ${sourceText(computed, fallbackDays)}`;
      return `${MANUAL_NOTE} ${stage.manualDays} วันทำงาน${calc ? ` · ${calc}` : ""}`;
    }
    if (stage.source === "standard") return "คำนวณจากเวลามาตรฐาน";
    if (stage.source === "fallback") {
      const days = fallbackDays?.[stage.dept] ?? FALLBACK_DAYS_DEFAULT;
      if (isNoAccess(stage)) return `${ESTIMATE_NOTE} ${days} วันทำการ — ${REASON_TEXT["no-access"]} ${NO_ACCESS_TAIL}`;
      return `${FALLBACK_NOTE} — ใช้ ${days} วันทำการตามค่าตั้งต้น${REASON_TEXT[stage.reason] ? ` (${REASON_TEXT[stage.reason]})` : ""}`;
    }
    return "กำหนดเป็นจำนวนวันคงที่ของแผนก";
  }

  // ชั่วโมงงาน → คำ: ไม่ถึงวัน = ชม. · อื่น ๆ = วันทำงาน (ทศนิยม 1 ตำแหน่ง)
  function hoursWords(hours) {
    const per = hoursPerDay();
    return hours < per ? `${fmtQty(Math.round(hours * 10) / 10)} ชม.` : `${fmtQty(Math.round((hours / per) * 10) / 10)} วันทำงาน`;
  }

  // ---------- โมเดลแถว ----------
  // รวมงานของใบหนึ่งในแผนกหนึ่งเป็นแถวเดียว: เริ่ม = เร็วสุด · เสร็จ = ช้าสุด · ความคืบหน้าถ่วงตามจำนวน · สถานะ = แย่สุด
  function aggregateStages(stages, dept, order) {
    const planned = stages.reduce((sum, stage) => sum + num(stage.qtyPlanned), 0);
    const progress = planned > 0
      ? stages.reduce((sum, stage) => sum + num(stage.progress) * num(stage.qtyPlanned), 0) / planned
      : stages.reduce((sum, stage) => sum + num(stage.progress), 0) / Math.max(1, stages.length);
    const starts = stages.map((stage) => stage.actualStart).filter(Number.isFinite);
    const finishes = stages.map((stage) => stage.actualFinish);
    const rest = stages.find((stage) => Number.isFinite(stage.restStart));
    return {
      kind: "agg", id: `${order.id}|${dept}`, orderId: order.id, dept, stages, count: stages.length,
      start: Math.min(...stages.map((stage) => stage.plannedStart)), finish: Math.max(...stages.map((stage) => stage.plannedFinish)),
      state: worstState(stages.map((stage) => stage.state)), progress: Math.min(1, Math.max(0, progress)),
      source: stages.some((stage) => stage.source === "fallback") ? "fallback" : stages.every((stage) => stage.source === "fixed") ? "fixed" : "standard",
      hold: stages.some((stage) => stage.hold),
      actualStart: starts.length ? Math.min(...starts) : null, actualFinish: finishes.every(Number.isFinite) ? Math.max(...finishes) : null,
      restStart: rest?.restStart ?? null, restEnd: rest?.restEnd ?? null, restDays: rest?.restDays ?? null, dueAt: null,
    };
  }
  const stageRow = (stage) => ({
    kind: "stage", id: stage.id, orderId: stage.orderId, dept: stage.dept, stages: [stage], count: 1, start: stage.plannedStart, finish: stage.plannedFinish,
    state: stage.state, progress: num(stage.progress), source: stage.source, hold: stage.hold, actualStart: stage.actualStart, actualFinish: stage.actualFinish,
    restStart: stage.restStart ?? null, restEnd: stage.restEnd ?? null, restDays: stage.restDays ?? null, dueAt: stage.dueAt,
  });
  // วันพักยางของแถว: ค่าของใบจากเครื่องคำนวณ (วันพักยางต่อชิ้น · 20270220010000) · เครื่องคำนวณเก่าไม่ส่ง = นับจากช่วงพัก
  const restDaysOf = (row) => (Number.isFinite(row?.restDays) ? row.restDays : Math.max(1, Math.round((row.restEnd - row.restStart) / DAY)));
  // ที่มาของเวลาจริง (stage.actualSource) → ข้อความสั้น · แถวรวมที่ทุกงานใช้ที่มาเดียวกันเท่านั้น
  const ACTUAL_SOURCE_TEXT = Object.freeze({ rf_lot: "ล็อตแรกใน RubberFlow", rod_receive: "การรับยางเส้นยาวเข้าคลัง (SR)", qa_release: "การปล่อยล็อตหลังพักยาง / QA ตัดสิน" });
  function actualSourceText(row) {
    const sources = [...new Set(arrayOf(row?.stages).map((stage) => stage?.actualSource ?? null))];
    return sources.length === 1 && sources[0] && ACTUAL_SOURCE_TEXT[sources[0]] ? ACTUAL_SOURCE_TEXT[sources[0]] : "";
  }

  // ค้นหา: เลขใบ ลูกค้า รหัสสินค้า ชื่อสินค้า (ตัวพิมพ์เล็กใหญ่ไม่ต่างกัน · includes ธรรมดา ไม่ตัดคำไทย)
  const searchText = (stage, order, itemName) => [order?.no, order?.customer, stage.itemCode, itemName].filter(Boolean).join(" ").toLowerCase();
  const matchesQuery = (stage, order, itemName, q) => !q || searchText(stage, order, itemName).includes(String(q).toLowerCase());

  // สร้างโมเดลของมุมมอง: คืน { view, groups, counts, rows }
  //   groups[] = { id, kind: "dept" | "order", label, rows[], count, order? (มุมมองใบ) }
  //   counts = จำนวนแถวลูกต่อสถานะ (หลังค้นหา + แผนก ก่อนกรองสถานะ) · rows = จำนวนแถวลูกที่แสดงทั้งหมด
  //     counts.late = จำนวนใบ (ไม่ใช่แถว): ใบที่จะเสร็จหลังกำหนดส่งเข้าคลังและยังมีงานไม่เสร็จในแผนกที่กรอง (รวมแผนกที่ซ่อน)
  //     ชิปช้ากว่ากำหนดแสดงทุกแถวที่ยังไม่เสร็จของใบเหล่านั้น (row.orderLate = ขอบแดง) · ชิปอื่นกรองตามสถานะของแถวเหมือนเดิม
  //   hidden = แผนกที่ซ่อนในภาพรวม { depts, rows (แถวที่ผ่านตัวกรองสถานะ), late (ใบช้าที่แถวที่เหลืออยู่ในแผนกที่ซ่อนเท่านั้น) }
  //   เฟส 4 M1: shortages = materialShortages ของเครื่องคำนวณ ({ [stage.id]: [...] } · null = ไม่มีข้อมูล) · แถวได้ short = รายการที่ขาดของงานในแถว
  //     shortCount = จำนวนงานที่วัตถุดิบไม่พอ (หลังค้นหา + แผนก ก่อนกรองสถานะ) · filters.short = แสดงเฉพาะงานเหล่านั้น
  // tones = สีลูกค้า (customerTones) จากแผนจริงทั้งแผน · ไม่ส่ง = จากใบของ result ทั้งหมด (ก่อนกรอง)
  function buildModel({ result, items = [], labels = {}, filters, shortages = null, tones = null }) {
    const itemNames = new Map(arrayOf(items).filter((item) => item?.code).map((item) => [item.code, String(item.name ?? "")]));
    const orderById = new Map(arrayOf(result?.orders).map((order) => [order.id, order]));
    const stageById = new Map(arrayOf(result?.stages).map((stage) => [stage.id, stage]));
    const depts = stageDepts();
    const shortOf = (stage) => arrayOf(shortages?.[stage?.id]);
    const found = arrayOf(result?.stages).filter((stage) => (!filters.dept || stage.dept === filters.dept) && matchesQuery(stage, orderById.get(stage.orderId), itemNames.get(stage.itemCode) ?? "", filters.q));
    const shortCount = found.filter((stage) => shortOf(stage).length).length;
    const base = filters.short ? found.filter((stage) => shortOf(stage).length) : found;
    const baseIds = new Set(base.map((stage) => stage.id));
    const counts = Object.fromEntries(STATES.map((id) => [id, 0]));
    // short = รายการที่ขาดของทุกงานในแถว · shortJobs = จำนวนงานในแถวที่ขาด (แถวรวมของมุมมองใบ)
    const withShort = (row) => {
      const lists = row.stages.map(shortOf).filter((list) => list.length);
      const own = orderById.get(row.orderId)?.late === true && row.state !== "done" ? { ...row, orderLate: true } : row;
      return lists.length ? { ...own, short: lists.flat(), shortJobs: lists.length } : own;
    };
    const groups = [];
    const wanted = (row) => filters.states.has(row.state) || (row.orderLate === true && filters.states.has("late"));
    const lateOrders = new Set();
    const tally = (rows) => { for (const row of rows) { if (row.orderLate) lateOrders.add(row.orderId); if (row.state !== "late") counts[row.state] += 1; } };
    const hiddenDepts = auxHidden(filters) ? auxDepts() : [];
    let hiddenRows = 0;
    const lateShown = new Set();
    // เฟส 3: ช่องทาง (กลุ่มเครื่อง) ของเครื่องคำนวณ · laned = แผนกที่มีกลุ่มเครื่องจริง (มุมมองตามแผนกแยกแถวตามกลุ่ม · รายละเอียดบอกกลุ่ม)
    const laneById = new Map(arrayOf(result?.lanes).filter((lane) => lane && lane.id !== null && lane.id !== undefined).map((lane) => [String(lane.id), lane]));
    const laned = new Set([...laneById.values()].filter((lane) => lane.virtual === false).map((lane) => lane.dept));
    if (filters.view === "order") {
      for (const order of arrayOf(result?.orders)) {
        const mine = arrayOf(order.stageIds).map((id) => stageById.get(id)).filter((stage) => stage && baseIds.has(stage.id));
        const rows = depts.map((dept) => [dept, mine.filter((stage) => stage.dept === dept)]).filter(([, list]) => list.length).map(([dept, list]) => withShort(aggregateStages(list, dept, order)));
        tally(rows);
        const shown = rows.filter(wanted);
        if (!shown.length) continue;
        const own = arrayOf(order.stageIds).map((id) => stageById.get(id)).filter(Boolean);
        // หัวกลุ่ม: ลูกค้าก่อน แล้วเลขใบ (ตาม Sheet ของเจ้าของ)
        groups.push({ id: `order:${order.id}`, kind: "order", label: [order.customer, order.no].filter(Boolean).join(" · "), rows: shown, count: shown.length, order, state: worstState(own.map((stage) => stage.state)) });
      }
    } else if (filters.view === "overview") {
      // ภาพรวม: แถบละแผนก · แท่งละใบ (งานของใบในแผนกนั้นรวมเป็นแถวเดียวแบบมุมมองใบ) เรียงตามวันเริ่ม · ตัวนับชิปนับต่อแท่ง
      //   แผนกที่มีกลุ่มเครื่อง: บรรทัดละเครื่อง (machineLines) · แท่ง = งานติดกันของใบเดียวกันบนเครื่องนั้น · group.lines = [{ laneId, name, rows }]
      const byKey = new Map();
      for (const stage of base) {
        const key = `${stage.dept}\u0001${stage.orderId}`;
        const list = byKey.get(key);
        if (list) list.push(stage); else byKey.set(key, [stage]);
      }
      const orders = arrayOf(result?.orders);
      for (const dept of depts) {
        const byStart = (a, b) => a.start - b.start || a.finish - b.finish;
        let lines;
        if (laned.has(dept)) {
          lines = machineLines(arrayOf(result?.stages).filter((stage) => stage.dept === dept), [...laneById.values()].filter((lane) => lane.dept === dept))
            .map((line) => ({ ...line, rows: line.runs.map((run, index) => {
              const mine = run.filter((stage) => baseIds.has(stage.id));
              return mine.length ? withShort({ ...aggregateStages(mine, dept, orderById.get(mine[0].orderId) ?? { id: mine[0].orderId }), key: `${line.id}|${index}` }) : null;
            }).filter(Boolean) }));
        } else {
          const rows = [];
          for (const order of orders) {
            const list = byKey.get(`${dept}\u0001${order.id}`);
            if (list) rows.push(withShort(aggregateStages(list, dept, order)));
          }
          lines = [{ id: dept, laneId: queueDepts().includes(dept) ? `${dept}:all` : null, name: "", rows }];
        }
        const hide = hiddenDepts.includes(dept);
        const all = lines.flatMap((line) => line.rows);
        if (hide) { for (const row of all) if (row.orderLate) lateOrders.add(row.orderId); hiddenRows += all.filter(wanted).length; continue; }
        tally(all);
        for (const row of all) if (row.orderLate) lateShown.add(row.orderId);
        const drawn = lines.map((line) => ({ ...line, runs: undefined, rows: line.rows.filter(wanted).sort(byStart) })).filter((line) => line.rows.length);
        if (!drawn.length) continue;
        const shown = drawn.flatMap((line) => line.rows).sort(byStart);
        groups.push({ id: `band:${dept}`, kind: "band", label: labels.dept?.[dept] ?? dept, rows: shown, count: new Set(shown.map((row) => row.orderId)).size, dept, lines: drawn, laned: laned.has(dept) });
      }
    } else {
      for (const dept of depts) {
        const ids = arrayOf(result?.byDept?.[dept]);
        const rows = ids.filter((id) => baseIds.has(id)).map((id) => withShort(stageRow(stageById.get(id))));
        tally(rows);
        const shown = rows.filter(wanted);
        if (!shown.length) continue;
        const group = { id: `dept:${dept}`, kind: "dept", label: labels.dept?.[dept] ?? dept, rows: shown, count: shown.length, dept };
        if (laned.has(dept)) group.lanes = laneSections(shown, [...laneById.values()].filter((lane) => lane.dept === dept));
        groups.push(group);
      }
    }
    counts.late = lateOrders.size;
    const hidden = { depts: hiddenDepts, rows: hiddenRows, late: hiddenDepts.length ? [...lateOrders].filter((id) => !lateShown.has(id)).length : 0 };
    // จำนวนงานที่รอทำของแต่ละแผนก (ไม่รวมงานที่เริ่มแล้ว) ให้รายละเอียดบอก "ลำดับที่รอทำ n จาก N"
    const queueSize = {};
    for (const [dept, ids] of Object.entries(result?.queues ?? {})) if (Array.isArray(ids)) queueSize[dept] = ids.length;
    return { view: filters.view, customerTones: tones instanceof Map ? tones : customerTones(result?.orders), groups, counts, hidden, shortCount, rows: groups.reduce((sum, group) => sum + group.rows.length, 0), orderById, itemNames, stageById, queueSize, laneById, laned };
  }
  // ภาพรวมของแผนกที่มีกลุ่มเครื่อง: งานทั้งแผนก → [{ id, laneId, name, runs: [[stage]] }] บรรทัดละเครื่อง ตามลำดับช่องทาง แล้วเลขเครื่อง
  //   runs = งานติดกันของใบเดียวกันบนเครื่องเดียวกัน (มีใบอื่นคั่น หรือเว้นเกิน RUN_GAP_DAYS = คนละช่วง) · คิดจากทุกงานก่อนกรอง การค้นหาจึงไม่ทำให้สองช่วงที่มีใบอื่นคั่นกลายเป็นแท่งยาว
  //   งานที่ไม่ได้อยู่บนเครื่องใด (พักไว้ / เสร็จแล้ว) = บรรทัดท้ายของแผนก บอกว่าเป็นอะไร · ช่องทาง "ยังไม่ระบุกลุ่มเครื่อง" (คิวเดียว) = บรรทัดเดียว
  const RUN_GAP_DAYS = 3;
  function machineLines(stages, lanes) {
    const lines = [];
    const known = new Set(lanes.map((lane) => String(lane.id)));
    const parked = (stage) => stage.done || stage.hold || !known.has(String(stage.laneId));
    for (const lane of lanes) {
      const units = new Map();
      for (const stage of stages) {
        if (parked(stage) || String(stage.laneId) !== String(lane.id)) continue;
        const unit = Number.isInteger(stage.unit) ? stage.unit : 0;
        if (units.has(unit)) units.get(unit).push(stage); else units.set(unit, [stage]);
      }
      for (const [unit, list] of [...units].sort((a, b) => a[0] - b[0])) {
        const runs = [];
        let last = null;
        for (const stage of list.sort((a, b) => a.workStart - b.workStart || a.plannedFinish - b.plannedFinish)) {
          if (last && last.orderId === stage.orderId && stage.workStart - last.plannedFinish <= RUN_GAP_DAYS * DAY) runs[runs.length - 1].push(stage); else runs.push([stage]);
          last = stage;
        }
        const name = String(lane.name ?? "");
        lines.push({ id: `${lane.id}|${unit}`, laneId: String(lane.id), name: lane.units > 1 && unit ? `${name} ${unit}` : name, ...(lane.units > 1 && unit ? { group: name, no: unit } : {}), runs });
      }
    }
    for (const [id, name, own] of [["hold", "พักงาน", (stage) => !stage.done && stage.hold], ["none", "ไม่อยู่ในคิว", (stage) => !stage.done && !stage.hold], ["done", "เสร็จแล้ว", (stage) => stage.done]]) {
      const byOrder = new Map();
      for (const stage of stages) if (parked(stage) && own(stage)) { if (byOrder.has(stage.orderId)) byOrder.get(stage.orderId).push(stage); else byOrder.set(stage.orderId, [stage]); }
      if (byOrder.size) lines.push({ id, laneId: null, name, runs: [...byOrder.values()] });
    }
    return lines;
  }
  // สัปดาห์ที่งานเกินกำลังต่อช่องทาง (ตัวเลขชุดเดียวกับมุมมองกำลังการผลิต · 8 สัปดาห์นับจากสัปดาห์นี้): Map laneId → [{ start, end, over (% ที่เกิน · null = สัปดาห์นี้ไม่มีกำลังเลย), hours (ชม. ที่เกิน), load, available, estimate }]
  //   estimate = ภาระมีงานที่ใช้เวลาประมาณ (ยังไม่มีเวลามาตรฐาน) ตัวเลขจึงเป็นค่าประมาณ
  function overloadWeeks(load, result) {
    const out = new Map();
    const guessed = new Set(arrayOf(result?.stages).filter((stage) => stage?.source === "fallback").map((stage) => stage.id));
    for (const row of arrayOf(load?.rows)) {
      const list = [];
      arrayOf(row.cells).forEach((cell, index) => {
        const week = load.weeks[index];
        const over = cell.pct === null || cell.pct === undefined ? null : Math.round(cell.pct - 100);
        if (!week || !(num(cell.loadHours) > num(cell.availableHours)) || (over !== null && over < 1)) return;
        list.push({ start: week.start, end: week.end, over, hours: num(cell.loadHours) - num(cell.availableHours), load: num(cell.loadHours), available: num(cell.availableHours), estimate: arrayOf(cell.stageIds).some((id) => guessed.has(id)) });
      });
      if (list.length) out.set(String(row.laneId), list);
    }
    return out;
  }
  // เหตุที่ใบช้าเป็นประโยคเดียว จาก delayCause ของเครื่องคำนวณ · ไม่รู้เหตุ = บอกแค่จำนวนวัน
  function delaySentence(cause) {
    if (!cause) return "";
    const late = `ช้า ${Math.max(0, num(cause.daysLate))} วัน`;
    if (cause.cause === "queue") return `${late} เพราะรอคิว ${cause.dept} ${cause.days} วัน`;
    if (cause.cause === "start") return `${late} เพราะตั้งให้ ${cause.dept} เริ่มได้ไม่ก่อน ${fmtDate(cause.date)}`;
    if (cause.cause === "work") return `${late} เพราะงานที่เหลือใช้เวลาเกินกำหนด แม้ไม่ต้องรอคิว`;
    return late;
  }
  // แถวของแผนกที่มีกลุ่มเครื่อง → [{ lane, rows }] ตามลำดับช่องทางของเครื่องคำนวณ (ในช่องทางคงลำดับเดิม) · ช่องทางที่ไม่มีแถวที่แสดงไม่วาด
  function laneSections(rows, lanes) {
    const known = new Set(lanes.map((lane) => String(lane.id)));
    const sections = lanes.map((lane) => ({ lane, rows: rows.filter((row) => String(row.stages[0]?.laneId) === String(lane.id)) })).filter((section) => section.rows.length);
    const rest = rows.filter((row) => !known.has(String(row.stages[0]?.laneId)));
    if (rest.length) sections.push({ lane: null, rows: rest });
    return sections;
  }
  // ชื่อกลุ่มเครื่องของงาน (+ เครื่องที่ เมื่อกลุ่มมีหลายเครื่อง) · แผนกที่ไม่มีกลุ่มเครื่อง = ""
  function laneText(stage, model) {
    if (!stage || stage.synthetic || !model.laned?.has(stage.dept)) return "";
    const lane = model.laneById?.get(String(stage.laneId));
    if (!lane) return "";
    return Number.isInteger(stage.unit) && lane.units > 1 ? `${lane.name} · เครื่องที่ ${stage.unit}` : String(lane.name ?? "");
  }

  // กลุ่มที่เปิดตั้งต้น (Set ของ id): แถวลูกรวมไม่เกิน OPEN_ALL_LIMIT = เปิดทุกกลุ่ม · เกินนั้น = กลุ่มแรก (โมดูลแผนก: กลุ่มของแผนกตัวเองก่อน)
  function defaultOpen(model, options = {}) {
    if (model.rows <= OPEN_ALL_LIMIT) return new Set(model.groups.map((group) => group.id));
    const own = options.dept ? model.groups.find((group) => group.dept === options.dept) : null;
    const first = own ?? model.groups[0];
    return new Set(first ? [first.id] : []);
  }

  // ---------- ชื่อแถวและข้อความรายละเอียด ----------
  // main = บรรทัดบน (ลูกค้า · แถวรวมของแผนก = ชื่อแผนก) · sub = บรรทัดล่างของแถวงาน (รหัสสินค้า · เลขใบ) · จอแคบตัดบรรทัดล่างก่อน ชื่อลูกค้ายังอ่านได้ (ตาม Sheet ของเจ้าของ 2026-12-10)
  // ช่วงสังเคราะห์ (SR / QA / WH ไม่มีรหัสสินค้า): บรรทัดล่าง = เลขใบ · ชื่อช่วง (หัวกลุ่มบอกแผนกอยู่แล้ว) · ใบไม่มีลูกค้า = เลขใบขึ้นบรรทัดบนแทน (ไม่ซ้ำในบรรทัดล่าง)
  function rowLabelParts(row, model, labels) {
    if (row.kind === "agg") return { main: `${labels.dept?.[row.dept] ?? row.dept}${row.count > 1 ? ` (${row.count})` : ""}`, sub: "" };
    const order = model.orderById.get(row.orderId);
    const stage = row.stages[0];
    const no = String(order?.no ?? row.orderId ?? "");
    const customer = String(order?.customer ?? "");
    const main = customer || no;
    const tail = customer ? no : "";
    if (stage.synthetic) return { main, sub: [tail, stage.name].filter(Boolean).join(" · ") };
    return { main, sub: [stage.itemCode || stage.name, tail].filter(Boolean).join(" · ") };
  }
  // ข้อความบรรทัดเดียว (ลูกค้า · รหัสสินค้า · เลขใบ) ลำดับเดียวกับสองบรรทัด
  function rowLabel(row, model, labels) {
    const { main, sub } = rowLabelParts(row, model, labels);
    return [main, sub].filter(Boolean).join(" · ");
  }
  function rowTitle(row, model, labels) {
    const order = model.orderById.get(row.orderId);
    if (row.kind === "agg") return `${labels.dept?.[row.dept] ?? row.dept}${row.count > 1 ? ` · ${row.count} งาน` : ""}`;
    const stage = row.stages[0];
    const name = model.itemNames.get(stage.itemCode) ?? "";
    return [order?.customer, order?.no, [stage.itemCode, name].filter(Boolean).join(" ") || stage.name].filter(Boolean).join(" · ");
  }
  // ชื่อที่ screen reader อ่านของแท่ง: ลูกค้า ใบ สินค้า แผนก วันที่ สถานะ (สถานะเป็นคำ ไม่พึ่งสี)
  // สถานะเป็นคำของแท่ง (ชื่อที่อ่านออกเสียงและ title ใช้ตัวเดียวกัน · สีขอบไม่ใช่ที่เดียวที่บอกสถานะ)
  const barState = (row, order) => (row.kind === "agg" ? stateWords({ state: row.state, progress: row.progress, hold: row.hold }, order) : stateWords(row.stages[0], order));
  function barName(row, model, labels) {
    const order = model.orderById.get(row.orderId);
    const stage = row.stages[0];
    const what = row.kind === "agg" ? `${labels.dept?.[row.dept] ?? row.dept}` : [stage.itemCode || stage.name, labels.dept?.[row.dept] ?? row.dept].join(" ");
    const state = barState(row, order);
    const note = estimateNote(row);
    return `${order?.customer ?? ""} ${order?.no ?? ""} ${what} ${fmtShort(row.start)} ถึง ${fmtShort(row.finish)} ${state}${note ? ` ${note}` : ""}`.replace(/\s+/g, " ").trim();
  }
  // title ของแท่ง: แถวรวมของแผนก (มุมมองใบ / ภาพรวม) ขึ้นต้นด้วยลูกค้า · เลขใบ (แถวในภาพรวมไม่มีชื่อแถวบอกใบ) · ตามด้วยสถานะเป็นคำ
  function barTitle(row, model, labels) {
    const note = estimateNote(row);
    const order = row.kind === "agg" ? model.orderById.get(row.orderId) : null;
    const head = order ? `${[order.customer, order.no].filter(Boolean).join(" · ")} · ` : "";
    return `${head}${rowTitle(row, model, labels)} · ${fmtDate(row.start)} – ${fmtDate(row.finish)} · ${barState(row, model.orderById.get(row.orderId))}${note ? ` · ${note}` : ""}`;
  }
  // หมายเหตุสั้นของแท่งที่ใช้ค่าตั้งต้น: "ยังไม่มีเวลามาตรฐาน" · ถ้าทุกงานที่ใช้ค่าตั้งต้นเป็นเพราะอ่านเวลามาตรฐานไม่ได้ (no-access) = "ประมาณจากค่าตั้งต้น" · ไม่ใช้ค่าตั้งต้น = ""
  function estimateNote(row) {
    if (row.kind === "stage" && row.source === "manual") return `${MANUAL_NOTE} ${row.stages?.[0]?.manualDays} วันทำงาน`;
    if (row.source !== "fallback") return "";
    const fallbacks = arrayOf(row.stages).filter((stage) => stage?.source === "fallback");
    return fallbacks.length && fallbacks.every(isNoAccess) ? ESTIMATE_NOTE : FALLBACK_NOTE;
  }

  // รายละเอียดที่แสดงใน popup: { title, subtitle, lines: [[ป้าย, ข้อความ]], tone }
  // extra = { editing (เฟส 2: ผู้ที่แก้คิวของแผนกนี้ได้), baselines, delay (ประโยคเหตุที่ใบช้า · แทนบรรทัดสถานะของงานที่ยังไม่เสร็จในใบที่ช้า) }
  function popupModel(row, model, labels, uoms, fallbackDays, extra = {}) {
    const order = model.orderById.get(row.orderId) ?? {};
    const deptLabel = labels.dept?.[row.dept] ?? row.dept ?? "";
    const title = [order.customer, order.no].filter(Boolean).join(" · "); // ลูกค้าก่อน แล้วเลขใบ (เหมือนป้ายอื่นของหน้า)
    if (row.kind === "order") {
      const lines = [
        ["แผน", `${fmtDateTime(row.start)} – ${fmtDateTime(row.finish)}`],
        ["กำหนดส่งเข้าคลัง", fmtDate(order.whDue)],
        ["สถานะ", order.late ? extra.delay || `ช้ากว่ากำหนดส่งเข้าคลัง ${Math.max(0, num(order.daysLate))} วัน` : order.status === "completed" ? "ปิดใบแล้ว" : `ทันกำหนด · ทำแล้ว ${Math.round(num(order.progress) * 100)}%`],
      ];
      if (order.hasFallback) {
        const mine = arrayOf(order.stageIds).map((id) => model.stageById?.get(id)).filter((item) => item?.source === "fallback");
        const unreadable = mine.filter(isNoAccess).length;
        const missing = mine.length ? mine.length - unreadable : 1; // ไม่รู้รายช่วง (ไม่มีข้อมูลช่วง) = ข้อความเดิม
        const parts = [];
        if (missing > 0) parts.push(`บางงานยังไม่มีเวลามาตรฐาน — ใช้ค่าตั้งต้น`);
        if (unreadable > 0) parts.push(`บางงานของ RB ${ESTIMATE_NOTE} — ${REASON_TEXT["no-access"]}`);
        lines.push(["เวลาแผน", parts.join(" · ")]);
      }
      return { title, subtitle: "", lines, tone: row.state };
    }
    const stage = row.stages[0];
    const lines = [["แผนก", deptLabel]];
    const lane = row.kind === "stage" ? laneText(stage, model) : "";
    if (lane) lines.push(["กลุ่มเครื่อง", lane]);
    if (row.kind === "agg") {
      if (row.count > 1) lines.push([row.key ? "งานในแท่ง" : "งานในแผนก", `${row.count} งาน`]);
      const machine = row.key ? laneText(stage, model) : "";
      if (machine) lines.push(["กลุ่มเครื่อง", machine]);
    } else if (!stage.synthetic) {
      const unit = uomText(stage.uom, uoms);
      lines.push(["จำนวน", `แผน ${fmtQty(stage.qtyPlanned)} · ทำแล้ว ${fmtQty(stage.qtyDone)} · ของเสีย ${fmtQty(stage.qtyReject)}${unit ? ` ${unit}` : ""}`]);
    }
    if (row.kind === "agg") {
      const planned = row.stages.reduce((sum, item) => sum + num(item.qtyPlanned), 0);
      const done = row.stages.reduce((sum, item) => sum + num(item.qtyDone), 0);
      const reject = row.stages.reduce((sum, item) => sum + num(item.qtyReject), 0);
      if (planned > 0 || done > 0) lines.push(["จำนวนรวม", `แผน ${fmtQty(planned)} · ทำแล้ว ${fmtQty(done)} · ของเสีย ${fmtQty(reject)}`]);
    }
    lines.push(["แผน", `${fmtDateTime(row.start)} – ${fmtDateTime(row.finish)}`]);
    const base = baselineLine(row, extra.baselines);
    if (base) lines.push(base);
    if (row.actualStart !== null || row.actualFinish !== null) {
      lines.push(["ทำจริง", `เริ่ม ${fmtDateTime(row.actualStart)}${row.actualFinish !== null ? ` · เสร็จ ${fmtDateTime(row.actualFinish)}` : ""}`]);
      const from = actualSourceText(row);
      if (from) lines.push(["เวลาจริงจาก", from]);
    }
    if (Number.isFinite(row.restStart)) lines.push(["พักยาง", `${restDaysOf(row)} วัน`]);
    if (row.kind === "stage" && Number.isFinite(row.dueAt)) lines.push(["กำหนดเสร็จของแผนก", fmtDate(row.dueAt)]);
    lines.push(["กำหนดส่งเข้าคลัง", fmtDate(order.whDue)]);
    const state = row.kind === "agg" ? stateWords({ state: row.state, progress: row.progress, hold: row.hold }, order) : stateWords(stage, order);
    lines.push(["สถานะ", extra.delay && row.orderLate ? `${extra.delay}${row.hold ? " · พักงานไว้" : ""}` : state]);
    if (row.kind === "agg") {
      const fallbacks = row.stages.filter((item) => item.source === "fallback");
      const unreadable = fallbacks.filter(isNoAccess).length;
      const missing = fallbacks.length - unreadable;
      const parts = [];
      if (missing > 0) parts.push(`${missing} งานจาก ${row.count} ${FALLBACK_NOTE} — ใช้ค่าตั้งต้น`);
      if (unreadable > 0) parts.push(`${unreadable} งานจาก ${row.count} ${ESTIMATE_NOTE} — ${REASON_TEXT["no-access"]} ${NO_ACCESS_TAIL}`);
      const manual = row.stages.filter((item) => item.source === "manual").length;
      if (manual > 0 && row.count > 1) parts.push(`${manual} งานจาก ${row.count} ${MANUAL_NOTE}`);
      lines.push(["เวลาแผน", parts.length ? parts.join(" · ") : sourceText(stage, fallbackDays)]);
    } else {
      lines.push(["เวลาแผน", sourceText(stage, fallbackDays)]);
    }
    if (row.kind === "stage" && !stage.synthetic) lines.push(...queueLines(stage, model, extra));
    lines.push(...shortLines(row, uoms));
    const name = row.kind === "stage" ? (stage.synthetic ? stage.name : [stage.itemCode, model.itemNames.get(stage.itemCode)].filter(Boolean).join(" ")) : "";
    return { title, subtitle: name, lines, tone: row.state };
  }
  // เฟส 4 M2: แผนตั้งต้นของแถว (baselines = Map jobId → { start, finish } ของ engine.baselineIndex) · แถวงาน = งานนั้น · แถวรวม = ทุกงานในแถวต้องมี (เริ่มเร็วสุด – เสร็จช้าสุด)
  //   เทียบวันเสร็จ (เสร็จจริงเมื่องานเสร็จแล้ว) กับเสร็จตามแผนตั้งต้นเป็นวันตามปฏิทิน · ไม่มี = null
  function baselineLine(row, baselines) {
    if (!(baselines instanceof Map) || !baselines.size || !arrayOf(row?.stages).length) return null;
    const stages = row.stages.filter((stage) => stage && !stage.synthetic);
    if (!stages.length || stages.length !== row.stages.length) return null;
    const own = stages.map((stage) => baselines.get(String(stage.jobId)));
    if (own.some((item) => !item)) return null;
    const start = Math.min(...own.map((item) => item.start));
    const finish = Math.max(...own.map((item) => item.finish));
    const ends = Math.max(...stages.map((stage) => (stage.done && Number.isFinite(stage.actualFinish) ? stage.actualFinish : stage.plannedFinish)));
    const days = engine().daysBetween(finish, ends);
    const moved = days > 0 ? `เสร็จช้ากว่า ${days} วัน` : days < 0 ? `เสร็จเร็วกว่า ${-days} วัน` : "เสร็จตามแผนตั้งต้น";
    return ["แผนตั้งต้น", `${fmtDateTime(start)} – ${fmtDateTime(finish)} · ${moved}`];
  }
  const fmtAmount = (value) => (Number.isFinite(Number(value)) ? Number(value).toLocaleString("th-TH", { maximumFractionDigits: 3 }) : "0");
  // เฟส 4 M1: วัตถุดิบไม่พอ · แถวงาน = หนึ่งบรรทัดต่อรหัส (รหัส ชื่อ: ต้องใช้ · มีให้งานนี้ · ขาด) ไม่เกิน SHORT_LINES_MAX · แถวรวมของมุมมองใบ = จำนวนงานที่ขาด
  function shortLines(row, uoms) {
    const list = arrayOf(row?.short);
    if (!list.length) return [];
    if (row.kind === "agg") return [[SHORT_LABEL, `${row.shortJobs ?? 1} งานจาก ${row.count} · ${SHORT_HELP}`]];
    const lines = [[SHORT_LABEL, SHORT_HELP]];
    for (const item of list.slice(0, SHORT_LINES_MAX)) {
      const unit = item.kind === "part" ? uomText(item.uom, uoms) : String(item.uom ?? "");
      const tail = unit ? ` ${unit}` : "";
      lines.push([[item.code, item.name].filter(Boolean).join(" "), `ต้องใช้ ${fmtAmount(item.need)}${tail} · มีให้งานนี้ ${fmtAmount(item.available)}${tail} · ขาด ${fmtAmount(item.short)}${tail}`]);
    }
    if (list.length > SHORT_LINES_MAX) lines.push(["", `และอีก ${list.length - SHORT_LINES_MAX} รายการ`]);
    return lines;
  }
  // เฟส 2: ลำดับที่รอทำ (ตำแหน่งในบรรดางานที่ยังไม่เริ่ม · เลขเดียวกับประวัติการแก้) ของงานในแผนกที่มีคิว · งานที่เริ่มแล้วไม่มีเลข
  //   แผนที่จัดไว้ (งานด่วน / ล็อก / เริ่มได้ไม่ก่อน) แสดงเป็นบรรทัดเฉพาะผู้อ่าน (ผู้แก้เห็นค่าในปุ่มของตัวเอง)
  const QUEUE_LABEL = "ลำดับที่รอทำ";
  function queueLines(stage, model, extra = {}) {
    if (!queueDepts().includes(stage.dept) || stage.done) return [];
    const lines = [];
    if (stage.hold) lines.push([QUEUE_LABEL, "พักงาน อยู่นอกคิวจนกว่าจะกลับมาทำต่อ"]);
    else if (Number.isInteger(stage.pendingIndex)) {
      const size = model.queueSize?.[stage.dept];
      lines.push([QUEUE_LABEL, `${stage.pendingIndex}${size ? ` จาก ${size}` : ""}`]);
    } else if (extra.editing && Number.isInteger(stage.queueIndex)) lines.push([QUEUE_LABEL, "เริ่มแล้ว ย้ายไม่ได้"]); // ผู้อ่านเห็นสถานะในบรรทัด "สถานะ" แล้ว · ผู้แก้ได้เหตุผลที่ไม่มีปุ่มย้าย
    if (!extra.editing) {
      const marks = [stage.urgent ? "งานด่วน" : "", stage.locked ? "ฝ่ายวางแผนล็อกตำแหน่ง" : "", Number.isFinite(stage.startNotBefore) ? `เริ่มได้ไม่ก่อน ${fmtDate(stage.startNotBefore)}` : ""].filter(Boolean);
      if (marks.length) lines.push(["แผนที่จัด", marks.join(" · ")]);
    }
    return lines;
  }
  // งานค้าง (20270220010000): รายละเอียดของ QA (พักยางและปล่อยล็อต) สำหรับผู้แก้วันพักยางได้ (rights.restDays: ผู้จัดการแผนก QA / RB · ฝ่ายวางแผน · ผู้จัดการโรงงาน · ผู้ช่วย · admin)
  //   ปุ่มต่อเส้นยางของใบนี้ (ไม่เกิน 6) เปิดหน้าต่างเดียวกับหน้าชิ้นงาน (dialogs.restDaysEdit ของ bom-pages) เพราะผู้จัดการแผนก QA / RB ไม่มีเมนูของฝ่ายวางแผน
  //   จำนวนวันอยู่ในบรรทัด "พักยาง" แล้ว ปุ่มจึงบอกแค่รหัส
  const REST_BUTTONS_MAX = 6;
  function restActionsHtml(row, model, settings) {
    if (!settings?.rights?.restDays || row?.dept !== "QA" || !Number.isFinite(row.restStart)) return "";
    const order = model?.orderById?.get(row.orderId);
    const codes = [...new Set(arrayOf(order?.stageIds).map((id) => model.stageById?.get(id)).filter((stage) => stage?.dept === "RB" && stage.itemCode).map((stage) => String(stage.itemCode)))].slice(0, REST_BUTTONS_MAX);
    if (!codes.length) return "";
    return `<div class="gantt-edit" role="group" aria-label="วันพักยางของเส้นยางในใบนี้">${codes.map((code) => `<button type="button" class="btn rf-btn secondary" data-gantt-rest="${esc(code)}" aria-haspopup="dialog">แก้วันพักยาง ${esc(code)}</button>`).join("")}</div>`;
  }
  function openRestDays(code) {
    const B = root.MNP_BOM;
    try {
      if (typeof B?.openDialog !== "function" || typeof B?.context !== "function") throw new Error("no BOM");
      B.openDialog("restDaysEdit", { code }, B.context(new URLSearchParams()));
    } catch { toast("เปิดหน้าต่างแก้วันพักยางไม่ได้ในหน้านี้", "error"); }
  }
  // ภาพรวม: ลิงก์ของแท่ง (ใบหนึ่งในแผนกหนึ่ง) → [{ label, href }]
  //   ใบนี้ในมุมมองตามใบสั่งผลิต (ค้นหาเลขใบ · ทุกแผนก) · คิวของแผนกในมุมมองตามแผนก (gd = แผนกนั้น · ไม่ค้นหา) · ตัวกรองอื่นใน URL คงเดิม
  function overviewLinks(row, model, labels, urlFor, filters) {
    const order = model.orderById.get(row.orderId);
    const no = String(order?.no ?? row.orderId ?? "");
    const dept = labels.dept?.[row.dept] ?? row.dept ?? "";
    return [
      { label: `ดูใบ ${no} ตามใบสั่งผลิต`, href: urlFor({ gv: "order", q: no || null, gd: deptParam("", filters.defaultDept), gn: null }) },
      { label: `ดูคิวของ ${dept} ตามแผนก`, href: urlFor({ gv: "dept", gd: deptParam(row.dept, filters.defaultDept), q: null, gn: null }) },
    ];
  }
  const overviewLinksHtml = (links) => `<div class="gantt-edit gantt-popup-links">${links.map((link) => `<a class="btn rf-btn secondary" href="${esc(link.href)}">${esc(link.label)}</a>`).join("")}</div>`;
  // actionsHtml = ส่วนแก้แผน (editPanelHtml · สร้างจากค่าที่ผ่าน esc แล้ว) ต่อท้ายรายละเอียด
  const popupHtml = (view, actionsHtml = "") => `<div class="gantt-popup-head"><div><strong>${esc(view.title)}</strong>${view.subtitle ? `<span class="gantt-popup-sub">${esc(view.subtitle)}</span>` : ""}</div><button type="button" class="gantt-popup-close" data-gantt-close aria-label="ปิดรายละเอียด">×</button></div><dl class="gantt-popup-list">${view.lines.map(([label, text]) => `<div><dt>${esc(label)}</dt><dd>${esc(text)}</dd></div>`).join("")}</dl>${actionsHtml}`;

  // ---------- ข้อมูลเข้าเครื่องคำนวณ ----------
  // plan = { plans, queues } ของ app_gantt_plan (หรือแค่ plans) · rbRates = app_gantt_rb_rates() (เฟส 2 · null = แบบเฟส 1) · capacity = app_gantt_capacity() (เฟส 3 · null = แบบเฟส 2)
  // งานค้าง (20270220010000): settings = app_gantt_settings() (null = ค่าคงที่) · actuals = app_gantt_actuals() { rbLotStarts, rod } (null = ทางเดิม)
  //   grConfig = [{ dept, steps, targets }] ที่เตรียมแล้ว (ข้อมูลคาดการณ์ของฝ่ายขาย app_gantt_forecast_inputs) · null = rules.grConfig(data, dept) ของแต่ละแผนก
  function engineInput({ data, rules, now, holidays, recipes = null, standards = null, plan = null, rbRates = null, capacity = null, settings = null, actuals = null }) {
    const stepDepts = rules?.STEP_DEPTS ?? STEP_DEPTS_DEFAULT;
    const configs = stepDepts.map((dept) => (typeof rules?.grConfig === "function" ? rules.grConfig(data, dept) : { dept, steps: [], targets: [] }));
    return {
      now, orders: arrayOf(data?.orders), jobs: arrayOf(data?.jobs), holidays, grConfig: configs, grPlans: arrayOf(data?.grPlans), grRecords: arrayOf(data?.grRecords),
      grHandovers: arrayOf(data?.grHandovers), items: arrayOf(data?.items), boms: arrayOf(data?.boms), compounds: arrayOf(data?.compounds), recipes, standards, plan, rbRates, capacity,
      settings, rbLotStarts: actuals?.rbLotStarts ?? null, rod: actuals?.rod ?? null,
    };
  }

  // ---------- เฟส 2: สิทธิ์แก้ · คิว · แผนที่เสนอ · ผลกระทบ · ประวัติ (ส่วนล้าง ไม่แตะ DOM) ----------
  // แผนกที่บัญชีนี้แก้คิวได้: ฐานข้อมูลบอก (rights) และกติกาฝั่งหน้าเว็บต้องตรงกัน (ฝ่ายวางแผน = canPlanOrders · ผู้จัดการแผนก = isDeptHead ของแผนกนั้น) · ไม่ตรง = ไม่แสดงปุ่ม
  //   และฐานข้อมูลต้องส่งคิวที่รอทำของแผนกนั้น (queues) มาด้วย: p_order สร้างจากคิวนั้นเท่านั้น
  //   machineDepts (เฟส 3.1) = แผนกที่เปลี่ยนกลุ่มเครื่องของงานได้: ในบรรดา depts ที่ฐานข้อมูลบอก (rights.machineDepts) และ canEditMachines ตรงกัน
  //     ฐานข้อมูลเก่าไม่ส่ง machineDepts = ไม่มีแผนก (ไม่มีช่องเลือกกลุ่มเครื่อง)
  function editRights(planData, user, helpers) {
    if (!planData?.rights || !user || !helpers) return { pp: false, depts: [], machineDepts: [] };
    const pp = planData.rights.pp === true && typeof helpers.canPlanOrders === "function" && helpers.canPlanOrders(user) === true;
    const granted = arrayOf(planData.rights.depts);
    const depts = queueDepts().filter((dept) => granted.includes(dept) && Array.isArray(planData.queues?.[dept]) && (pp || (typeof helpers.isDeptHead === "function" && helpers.isDeptHead(user, dept) === true)));
    const machine = arrayOf(planData.rights.machineDepts);
    const machineDepts = depts.filter((dept) => machine.includes(dept) && typeof helpers.canEditMachines === "function" && helpers.canEditMachines(user, dept) === true);
    return { pp, depts, machineDepts };
  }
  // คิวของแผนกหนึ่ง: order = งานที่รอทำตามลำดับ (คิวของฐานข้อมูลเมื่อมี = p_order) · stages = jobId → ช่วงของงาน
  //   urgent(id) / locked(id) = ธงจากแผนที่จัดไว้ (plans · งานที่หน้านี้ยังไม่รู้จักก็รู้ธง) · ไม่ส่ง plans = อ่านจากช่วงของงาน
  function queueOf(result, dept, plans = null) {
    const own = arrayOf(result?.stages).filter((stage) => stage.dept === dept && !stage.synthetic);
    const stages = new Map(own.map((stage) => [stage.jobId, stage]));
    const rows = Array.isArray(plans) ? new Map(plans.map((row) => [String(row.jobId), row])) : null;
    const flag = (name) => (id) => (rows ? rows.get(id)?.[name] === true : stages.get(id)?.[name] === true);
    return { dept, order: engine().queueOrder(result, dept), stages, urgent: flag("urgent"), locked: flag("locked") };
  }
  // ช่วงของกลุ่มเดียวกัน (งานด่วน / งานปกติ) ในลำดับ: ย้ายได้เฉพาะในกลุ่มของตัวเอง (งานด่วนอยู่หน้าคิวเสมอ)
  function groupRange(queue, jobId) {
    const urgent = queue.urgent(jobId);
    let first = -1;
    let last = -1;
    queue.order.forEach((id, index) => { if (queue.urgent(id) === urgent) { if (first < 0) first = index; last = index; } });
    return { first, last };
  }
  const moveOrder = (order, jobId, toIndex) => {
    if (!order.includes(jobId)) return null;
    const next = order.filter((id) => id !== jobId);
    next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, jobId);
    return next;
  };
  // กติกาของฐานข้อมูลสำหรับผู้จัดการแผนก (GANTT_LOCKED): งานที่ฝ่ายวางแผนล็อกทุกงานต้องอยู่ตำแหน่งเดิมในลำดับใหม่
  //   (ย้ายงานที่ล็อกไม่ได้ และย้ายงานอื่นข้ามจนงานที่ล็อกเลื่อนไม่ได้ · รวมงานใหม่ที่ยังไม่มีลำดับ) · true = ผิดกติกา
  function lockViolation(queue, nextOrder) {
    const next = arrayOf(nextOrder);
    return queue.order.some((id, index) => queue.locked(id) && next[index] !== id);
  }
  // ดัชนีปลายทางของปุ่มเลื่อนขึ้น / ลง (null = ไปต่อไม่ได้) ในกลุ่มงานด่วน / ปกติของตัวเอง
  //   แผนกที่มีกลุ่มเครื่อง (edit.laned): ข้ามไปก่อน / หลังงานที่ติดกันในกลุ่มเครื่องเดียวกัน (แถวที่เห็นติดกัน) · งานที่หน้านี้ไม่รู้จักไม่นับเป็นเพื่อนบ้าน
  function moveTargets(edit, stage) {
    const queue = edit.queue(stage.dept);
    const index = queue.order.indexOf(stage.jobId);
    const range = groupRange(queue, stage.jobId);
    if (index < 0) return { queue, index, up: null, down: null };
    if (!edit.laned?.has?.(stage.dept)) return { queue, index, up: index > range.first ? index - 1 : null, down: index < range.last ? index + 1 : null };
    const sameLane = (at) => String(queue.stages.get(queue.order[at])?.laneId) === String(stage.laneId);
    let up = null;
    let down = null;
    for (let at = index - 1; at >= range.first && up === null; at -= 1) if (sameLane(at)) up = at;
    for (let at = index + 1; at <= range.last && down === null; at += 1) if (sameLane(at)) down = at;
    return { queue, index, up, down };
  }
  // ปุ่มเลื่อนของแถว: show = แสดงปุ่ม (งานที่ยังไม่เริ่มในแผนกที่แก้ได้ · ผู้จัดการแผนกไม่ได้ปุ่มของงานที่ฝ่ายวางแผนล็อก) · up / down = กดได้
  function moveState(edit, stage) {
    const none = { show: false, up: false, down: false };
    if (!edit || !stage || stage.synthetic || !stage.movable || !edit.depts.includes(stage.dept)) return none;
    if (stage.locked && !edit.pp) return none;
    const { queue, index, up, down } = moveTargets(edit, stage);
    if (index < 0) return none;
    const allowed = (to) => to !== null && (edit.pp || !lockViolation(queue, moveOrder(queue.order, stage.jobId, to)));
    return { show: true, up: allowed(up), down: allowed(down) };
  }
  // แผนที่เสนอ: ลำดับใหม่ (order · ทุกงานได้ลำดับ 1..n ตามที่ฐานข้อมูลจะเขียน) + ช่องที่เปลี่ยนของงานหนึ่ง (patch)
  function proposePlan(plans, dept, order, jobId, patch) {
    const rows = new Map(arrayOf(plans).map((row) => [String(row.jobId), { ...row }]));
    const rowOf = (id) => rows.get(id) ?? { jobId: id, dept, rank: null, startNotBefore: null, urgent: false, locked: false };
    if (order) order.forEach((id, index) => rows.set(id, { ...rowOf(id), rank: index + 1 }));
    if (jobId !== null && patch) rows.set(jobId, { ...rowOf(jobId), ...patch });
    return [...rows.values()];
  }
  const PATCH_KEY = Object.freeze({ date: "startNotBefore", urgent: "urgent", locked: "locked" });
  // ---------- กำหนดจำนวนวันเอง (20270221010000): ส่วนล้าง ไม่แตะ DOM ----------
  const validDays = (value) => Number.isInteger(value) && value >= DAYS_MIN && value <= DAYS_MAX;
  const clampDays = (value) => Math.max(DAYS_MIN, Math.min(DAYS_MAX, value));
  // N วัน = N × 8 ชม. ทำงาน (HOURS_PER_DAY ของ working-time.js) ทั้งที่นี่และในเครื่องคำนวณ (manualHours)
  //   OT ของกลุ่มเครื่องเพิ่มชั่วโมงในวันนั้น แท่งที่คำนวณหลังยืนยันจึงอาจจบก่อนภาพตัวอย่างระหว่างลาก (ยังไม่ปรับ: รอเจ้าของตัดสิน)
  // จำนวนวันทำงานจากวันเริ่มตามแผนถึงจุดที่ลาก: ปัดเป็นวันเต็มที่ใกล้สุด (วันอาทิตย์ / วันหยุดบริษัทไม่นับ) 1–120
  function snapDays(startMs, atMs, holidays) {
    const W = workTime();
    if (!W || !Number.isFinite(startMs) || !Number.isFinite(atMs)) return DAYS_MIN;
    return clampDays(Math.round(W.workingHoursBetween(startMs, atMs, holidays) / hoursPerDay()));
  }
  // เวลาเสร็จของงานที่ใช้ days วันทำงานนับจากวันเริ่มตามแผน (ภาพตัวอย่างระหว่างลาก · เครื่องคำนวณยังเป็นผู้ตัดสินหลังยืนยัน)
  function daysFinish(startMs, days, holidays) {
    const W = workTime();
    return W && Number.isFinite(startMs) ? W.addWorkingHours(startMs, clampDays(days) * hoursPerDay(), holidays) : startMs;
  }
  // จำนวนวันของแท่งตอนนี้: ที่กำหนดเอง · ไม่มี = วันทำงานของช่วงแผน (ปัดเป็นวันเต็ม อย่างน้อย 1)
  const currentDays = (stage, holidays) => (validDays(stage?.manualDays) ? stage.manualDays : snapDays(stage?.plannedStart, stage?.plannedFinish, holidays));
  // ปล่อยที่จับหลังลาก: เสนอการแก้หรือไม่ · มีค่าที่กำหนดเอง = จำนวนวันต่างจากเดิม
  //   ไม่มี = ปลายที่ปัดเป็นวันเต็มห่างจากปลายที่วาดอยู่ (ไม่ปัด) เกิน RESIZE_SNAP_PX: ลากไปที่จำนวนวันเท่าค่าปัดของแท่งเดิมก็กำหนดได้
  const RESIZE_SNAP_PX = 3;
  function resizeChanged(stage, days, holidays, dayPx) {
    if (!validDays(days) || !stage) return false;
    if (validDays(stage.manualDays)) return days !== stage.manualDays;
    const end = daysFinish(stage.plannedStart, days, holidays);
    if (!Number.isFinite(end) || !Number.isFinite(stage.plannedFinish) || !(dayPx > 0)) return true;
    return (Math.abs(end - stage.plannedFinish) / DAY) * dayPx > RESIZE_SNAP_PX;
  }
  // ระยะที่ตัวชี้ขยับได้โดยยังนับเป็นการแตะ (ไม่ใช่การลาก) ของที่จับ
  const TAP_SLOP_PX = 4;
  const TOUCH_SLOP_PX = 10; // นิ้วขยับระหว่างแตะมากกว่าเมาส์ (เบราว์เซอร์ใช้ราว 10 px)
  // ลาก / แก้จำนวนวันได้: ฐานข้อมูลรับแล้ว (edit.days) · แผนกที่แก้ได้ · งานที่ยังไม่เริ่มในคิว · ผู้จัดการแผนกไม่ได้งานที่ฝ่ายวางแผนล็อก (ลองจัดแผน: pp = true)
  function daysEditable(edit, stage) {
    if (!edit?.days || !stage || stage.synthetic || !stage.movable || !arrayOf(edit.depts).includes(stage.dept)) return false;
    return !(stage.locked && !edit.pp);
  }
  // การแก้หนึ่งครั้ง → { dept, jobId, kind, value, order (p_order), patch, after (ตารางใหม่), impact, from, to } · ไม่เปลี่ยนอะไร / ข้อมูลผิด = null
  //   kind: "move" (value = ดัชนีใหม่ใน order) · "date" (value = "YYYY-MM-DD" หรือ null) · "urgent" / "locked" (value = true / false)
  //   p_order = คิวที่รอทำ (ของฐานข้อมูล) ที่ย้ายเฉพาะงานนี้: ย้าย = ไปที่ดัชนีใหม่ · ตั้ง / ยกเลิกงานด่วน = แยกงานด่วนขึ้นหน้าแบบคงลำดับเดิม (งานนี้ไปท้ายกลุ่มงานด่วน / หัวกลุ่มงานปกติ) · อื่น ๆ = เท่าเดิม
  //   from / to = ลำดับที่รอทำ (1..n) ก่อน / หลัง เลขเดียวกับประวัติ · ผลกระทบ = compareSchedules(แผนเดิม, แผนใหม่)
  function buildProposal({ input, result, plans, dept, jobId, kind, value }) {
    const queue = queueOf(result, dept, plans);
    const from = queue.order.indexOf(jobId);
    const stage = queue.stages.get(jobId);
    if (from < 0 || !stage) return null;
    let order;
    let patch = null;
    let rowPatch = null;
    let groupName = "";
    if (kind === "group") {
      // เฟส 3: กลุ่มเครื่องของงาน (patch ของฐานข้อมูล = machineGroup · แถวแผน = machineGroupId) · ลำดับคิวไม่เปลี่ยน
      const current = arrayOf(plans).find((row) => String(row.jobId) === jobId)?.machineGroupId ?? null;
      const next = value ? String(value) : null;
      if (current === next) return null;
      patch = { machineGroup: next };
      rowPatch = { machineGroupId: next };
      groupName = next ? String(arrayOf(input?.capacity?.groups).find((group) => group.id === next)?.name ?? "") : "";
      order = [...queue.order];
    } else if (kind === "days") {
      // กำหนดจำนวนวันเอง (patch ของฐานข้อมูล = days · แถวแผน = manualDays) · null = ล้าง (ตามคำนวณ) · ลำดับคิวไม่เปลี่ยน
      const row = arrayOf(plans).find((item) => String(item.jobId) === jobId);
      const current = row ? (Number.isInteger(row.manualDays) ? row.manualDays : null) : (Number.isInteger(stage.manualDays) ? stage.manualDays : null);
      if (value !== null && !validDays(value)) return null;
      if (current === value) return null;
      patch = { days: value };
      rowPatch = { manualDays: value };
      order = [...queue.order];
    } else if (kind === "move") {
      const range = groupRange(queue, jobId);
      if (!Number.isInteger(value) || value === from || value < range.first || value > range.last) return null;
      order = moveOrder(queue.order, jobId, value);
    } else if (PATCH_KEY[kind]) {
      const current = kind === "date" ? (Number.isFinite(stage.startNotBefore) ? dayKey(stage.startNotBefore) : null) : queue[kind](jobId);
      const next = kind === "date" ? (value ? String(value) : null) : value === true;
      if (current === next) return null;
      patch = { [PATCH_KEY[kind]]: next };
      const urgentOf = (id) => (kind === "urgent" && id === jobId ? next : queue.urgent(id));
      order = kind === "urgent" ? [...queue.order.filter(urgentOf), ...queue.order.filter((id) => !urgentOf(id))] : [...queue.order];
    } else return null;
    const rows = proposePlan(plans, dept, order, jobId, rowPatch ?? patch);
    const base = input?.plan;
    const queues = base && typeof base === "object" && !Array.isArray(base) && base.queues ? { ...base.queues, [dept]: order } : null;
    const after = engine().buildSchedule({ ...input, plan: queues ? { plans: rows, queues } : rows });
    return { dept, jobId, kind, value, order, patch, after, impact: engine().compareSchedules(result, after), from: from + 1, to: order.indexOf(jobId) + 1, groupName };
  }
  const dateMs = (text) => (/^\d{4}-\d{2}-\d{2}$/.test(String(text ?? "")) ? Date.parse(`${text}T08:00:00+07:00`) : NaN);
  const dateText = (text) => (Number.isFinite(dateMs(text)) ? fmtDate(dateMs(text)) : "ไม่กำหนด");
  // ข้อความของหน้าต่างยืนยัน: title = สิ่งที่จะเปลี่ยน · impact = บรรทัดผลกระทบ (ไม่เกิน max บรรทัด + "และอีก n ใบ")
  function proposalText(proposal, model, labels, max = 8) {
    const stage = model.stageById.get(proposal.jobId);
    const order = model.orderById.get(stage?.orderId);
    const job = `${stage?.itemCode || proposal.jobId}${order?.no ? ` (${order.no})` : ""}`;
    const dept = labels.dept?.[proposal.dept] ?? proposal.dept;
    const moved = proposal.to !== proposal.from ? ` · ${QUEUE_LABEL} ${proposal.from} → ${proposal.to}` : "";
    let title;
    if (proposal.kind === "move") title = `ย้าย ${job} ในคิว ${dept} จาก${QUEUE_LABEL} ${proposal.from} เป็น ${proposal.to}`;
    else if (proposal.kind === "date") title = proposal.value ? `ตั้งเริ่มได้ไม่ก่อน ${dateText(proposal.value)} ให้ ${job}${moved}` : `ล้างวันเริ่มได้ไม่ก่อนของ ${job}${moved}`;
    else if (proposal.kind === "urgent") title = proposal.value ? `ตั้ง ${job} เป็นงานด่วน${moved}` : `ยกเลิกงานด่วนของ ${job}${moved}`;
    else if (proposal.kind === "group") title = proposal.value ? `ให้ ${job} ใช้กลุ่มเครื่อง ${proposal.groupName || "ที่เลือก"}` : `ให้ ${job} ใช้กลุ่มเครื่อง${DEFAULT_GROUP_TEXT}`;
    else if (proposal.kind === "days") title = proposal.value ? `กำหนดให้ ${job} ใช้ ${proposal.value} วันทำงาน` : `ล้างจำนวนวันที่กำหนดเองของ ${job} (กลับไปตามคำนวณ)`;
    else title = proposal.value ? `ล็อกตำแหน่งของ ${job} ในคิว ${dept}` : `ปลดล็อกตำแหน่งของ ${job} ในคิว ${dept}`;
    return { title, ...impactText(proposal.impact, model, max) };
  }
  // บรรทัดผลกระทบ (compareSchedules) ของหน้าต่างยืนยัน: ไม่เกิน max บรรทัด + "และอีก n ใบ" · ไม่มี = "ไม่มีใบไหนเสร็จช้าลง"
  function impactText(impact, model, max = 8) {
    const list = arrayOf(impact);
    const lines = list.slice(0, max).map((row) => {
      const target = model.orderById.get(row.orderId);
      const name = [target?.no ?? row.orderId, target?.customer].filter(Boolean).join(" · ");
      const later = row.daysLater > 0 ? `เสร็จช้าลง ${row.daysLater} วัน` : "เสร็จช้าลง";
      return `${name}: ${later}${row.becomesLate ? ` · เลยกำหนดส่งเข้าคลัง ${row.lateDays} วัน` : ""}`;
    });
    if (list.length > max) lines.push(`และอีก ${list.length - max} ใบ`);
    return { impact: lines.length ? lines : ["ไม่มีใบไหนเสร็จช้าลง"], worse: list.length > 0 };
  }

  // ประวัติการแก้: รวมแถวของการบันทึกครั้งเดียวกัน (เวลา ผู้แก้ แผนก เหตุผลเดียวกัน) เป็นรายการเดียว · ล่าสุดก่อน · กรองแผนก + ค้นหา (ใบ งาน รหัสสินค้า ผู้แก้ เหตุผล)
  const DEFAULT_GROUP_TEXT = "ตามค่าตั้งต้นของชิ้น";
  // กำหนดจำนวนวันเอง ในประวัติ: "3" → "3 วัน" · ไม่มี = "ตามคำนวณ"
  const DAYS_LABEL = "จำนวนวันทำงาน";
  const daysValueText = (value) => (value === null || value === undefined || value === "" ? "ตามคำนวณ" : `${value} วัน`);
  // แผนตั้งต้นในประวัติ (เฟส 4 M2): "YYYY-MM-DD HH:MI/YYYY-MM-DD HH:MI" (เวลากรุงเทพ) → "3 ธ.ค. 2569 08:00 – 4 ธ.ค. 2569 17:00"
  const baselineRangeText = (value) => String(value ?? "").split("/").map((part) => {
    const [date, time] = part.trim().split(" ");
    return `${dateText(date)}${time ? ` ${time}` : ""}`;
  }).join(" – ");
  function changeText(change) {
    if (change.field === "baseline") return `แผนตั้งต้น ${baselineRangeText(change.from)} → ${baselineRangeText(change.to)}`;
    if (change.field === "machine_group") return `กลุ่มเครื่องของงาน ${change.from ?? DEFAULT_GROUP_TEXT} → ${change.to ?? DEFAULT_GROUP_TEXT}`;
    if (change.field === "group") return change.from === null ? `เพิ่มกลุ่มเครื่อง ${change.to ?? ""}`.trim() : `กลุ่มเครื่อง ${change.from} → ${change.to ?? "-"}`;
    if (change.field === "item_group") return `ค่าตั้งต้นกลุ่มเครื่อง ${change.from ?? "ไม่ระบุ"} → ${change.to ?? "ไม่ระบุ"}`;
    if (change.field === "overtime") return change.to === null ? `ลบ OT ${change.from ?? "0"} ชม.` : change.from === null ? `ตั้ง OT ${change.to} ชม.` : `OT ${change.from} → ${change.to} ชม.`;
    if (change.field === "order") return `${QUEUE_LABEL} ${change.from ?? "ยังไม่จัด"} → ${change.to ?? "-"}`;
    if (change.field === "start_not_before") return `เริ่มได้ไม่ก่อน ${dateText(change.from)} → ${dateText(change.to)}`;
    if (change.field === "days") return `${DAYS_LABEL} ${daysValueText(change.from)} → ${daysValueText(change.to)}`;
    if (change.field === "urgent") return change.to === "true" ? "ตั้งเป็นงานด่วน" : "ยกเลิกงานด่วน";
    return change.to === "true" ? "ล็อกตำแหน่ง" : "ปลดล็อกตำแหน่ง";
  }
  function historyModel(changes, { dept = "", q = "", shown = HISTORY_PAGE, jobs = [] } = {}) {
    const items = new Map(arrayOf(jobs).filter((job) => job?.id).map((job) => [String(job.id), String(job.itemCode ?? "")]));
    const query = String(q ?? "").toLowerCase();
    const entries = [];
    const byKey = new Map();
    for (const change of arrayOf(changes)) {
      if (dept && change.dept !== dept) continue;
      const row = { ...change, itemCode: items.get(change.jobId) ?? "" };
      const key = [change.at, change.by, change.dept, change.reason].join("\u0001");
      let entry = byKey.get(key);
      if (!entry) { entry = { key, at: change.at, by: change.by, dept: change.dept, reason: change.reason, changes: [] }; byKey.set(key, entry); entries.push(entry); }
      entry.changes.push(row);
    }
    const hits = entries.filter((entry) => !query || [entry.by, entry.reason, ...entry.changes.flatMap((row) => [row.orderId, row.jobId, row.itemCode, row.subject])].join(" ").toLowerCase().includes(query))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    return { entries: hits.slice(0, shown), total: hits.length, more: hits.length > shown };
  }

  // ---------- เฟส 3: กำลังการผลิต (ส่วนล้าง ไม่แตะ DOM) ----------
  const CAP_WEEKS = 8; // สัปดาห์ในตาราง (สัปดาห์นี้ + 7)
  const CAP_WARN_PCT = 85; // 85–99% = ใกล้เต็ม · 100% ขึ้นไป = เกินกำลัง
  const BOTTLENECK_WEEKS = 4; // คอขวดดู 4 สัปดาห์นับจากสัปดาห์นี้ (เท่ากับ capacityLoad)
  const CAP_JOBS_MAX = 30; // งานใน popup ของช่องหนึ่ง (ที่เกินบอกเป็นจำนวน)
  const CAP_ITEMS_MAX = 60; // ชิ้นในรายการค่าตั้งต้นต่อครั้ง (ที่เกินให้ค้นหา)
  const NO_CHANGE_TEXT = "ไม่มีอะไรเปลี่ยนจากค่าเดิม";
  const NO_OVERLOAD_TEXT = "ไม่มีกลุ่มเครื่องที่งานเกินกำลังใน 4 สัปดาห์นี้";
  // ความหมายของภาระ (tooltip ไม่ใช่ข้อความถาวร): งานที่วางแผนเลยกำหนดนับในสัปดาห์ของกำหนด จึงเกิน 100% ได้แม้แผนวางงานไม่ซ้อนกัน
  const LOAD_HELP = "ภาระ = ชั่วโมงงานที่ต้องเสร็จในสัปดาห์นั้น เทียบกับชั่วโมงเครื่องที่มี (จำนวนเครื่อง × เวลาทำงาน + OT) · งานส่วนที่แผนเลยกำหนดนับในสัปดาห์ของกำหนด · เกิน 100% = งานที่ต้องเสร็จสัปดาห์นั้นทำไม่ทัน";
  const OT_NEEDED_HELP = "OT ที่ต้องเพิ่ม = ชั่วโมงที่เกินกำลังใน 4 สัปดาห์นี้หารด้วยจำนวนเครื่องของกลุ่ม (ชั่วโมงต่อเครื่อง ปัดขึ้นทีละครึ่งชั่วโมง)";
  const OT_RULE_HELP = "วันทำงาน: OT ต่อจาก 17:00 ไม่เกิน 6 ชม. · วันอาทิตย์ / วันหยุดบริษัท: 08:00–12:00 แล้ว 13:00 เป็นต้นไป ไม่เกิน 8 ชม. · ทีละ 0.5 ชม. · 0 = ลบ";
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const capText = (code) => (nodeData ?? root.MNP_GANTT_DATA)?.capacityErrorText?.(code) ?? messageOf(code);

  // แผนกที่บัญชีนี้ตั้งค่ากลุ่มเครื่องได้: ฐานข้อมูลบอก (app_gantt_capacity().rights.depts) และกติกาฝั่งหน้าเว็บต้องตรงกัน
  //   (canEditMachines: ผู้จัดการแผนกของแผนกนั้น หรือผู้จัดการโรงงาน / ผู้ช่วย / ผู้จัดการทั่วไป / admin · ฝ่ายวางแผนไม่ได้แม้ฐานข้อมูลเก่ายังให้)
  function capacityRights(capData, user, helpers) {
    if (!capData?.rights || !user || typeof helpers?.canEditMachines !== "function") return { depts: [] };
    const granted = arrayOf(capData.rights.depts);
    return { depts: queueDepts().filter((dept) => granted.includes(dept) && helpers.canEditMachines(user, dept) === true) };
  }
  // กลุ่มเครื่องของแผนก เรียงแบบเดียวกับเครื่องคำนวณ (sort → ชื่อ → id) · all = รวมที่ปิดใช้
  const textCompare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const sortCompare = (a, b) => (a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : a - b);
  function groupsOfDept(cap, dept, { all = false } = {}) {
    return arrayOf(cap?.groups).filter((group) => group?.dept === dept && (all || group.active !== false))
      .sort((a, b) => sortCompare(a.sort, b.sort) || textCompare(String(a.name), String(b.name)) || textCompare(String(a.id), String(b.id)));
  }
  // คอขวดของแถวที่กรองแล้ว (สูตรเดียวกับ capacityLoad: ภาระรวม ÷ กำลังรวม 4 สัปดาห์แรก · เท่ากัน = ชั่วโมงเกินมากกว่า) ใช้เมื่อคอขวดของทั้งโรงงานอยู่นอกตัวกรอง
  function bottleneckOf(rows) {
    let best = null;
    for (const row of arrayOf(rows)) {
      let load = 0;
      let available = 0;
      let over = 0;
      for (const cell of row.cells.slice(0, BOTTLENECK_WEEKS)) {
        load += num(cell.loadHours);
        available += num(cell.availableHours);
        over += Math.max(0, num(cell.loadHours) - num(cell.availableHours));
      }
      if (!(load > 0) || !(available > 0)) continue;
      const pct = (load / available) * 100;
      if (!best || pct > best.pct + 1e-9 || (Math.abs(pct - best.pct) <= 1e-9 && over > best.over)) best = { row, pct, over };
    }
    if (!best) return null;
    return { laneId: best.row.laneId, pct: Math.round(best.pct * 10) / 10, overloadHours: Math.round(best.over * 100) / 100, otNeeded: Math.ceil((Math.round((best.over / Math.max(1, best.row.units)) * 100) / 100) * 2) / 2 };
  }
  // โมเดลของมุมมองกำลังการผลิต: { weeks, rows (ตามแผนกที่กรอง), depts [{ dept, rows }], dept, bottleneck { laneId, pct, overloadHours, otNeeded, row } | null }
  //   แผนกที่กรองต้องเป็นแผนกที่มีคิว (อื่น ๆ = ทุกแผนก) · แถวมี virtual / assigned ของช่องทาง (ทั้งแผนก / ยังไม่ระบุกลุ่มเครื่อง)
  function capacityModel({ result, input, filters, weeks = CAP_WEEKS }) {
    const load = engine().capacityLoad(result, input, { weeks });
    const dept = queueDepts().includes(filters?.dept) ? filters.dept : "";
    const lanes = new Map(arrayOf(result?.lanes).map((lane) => [String(lane.id), lane]));
    const rows = arrayOf(load.rows).filter((row) => !dept || row.dept === dept)
      .map((row) => ({ ...row, virtual: lanes.get(row.laneId)?.virtual === true, assigned: lanes.get(row.laneId)?.assigned !== false }));
    const depts = queueDepts().map((code) => ({ dept: code, rows: rows.filter((row) => row.dept === code) })).filter((group) => group.rows.length);
    const found = load.bottleneck && rows.some((row) => row.laneId === load.bottleneck.laneId) ? load.bottleneck : bottleneckOf(rows);
    const row = found ? rows.find((item) => item.laneId === found.laneId) ?? null : null;
    return { weeks: load.weeks, rows, depts, dept, bottleneck: found && row ? { ...found, row } : null };
  }
  // สีของช่อง: over (≥ 100% หรือมีงานแต่ไม่มีกำลังเหลือ) · warn (85–99%) · ok · none (ไม่มีงาน)
  function capacityTone(cell) {
    if (cell.pct === null || cell.pct === undefined) return num(cell.loadHours) > 0 ? "over" : "none";
    if (!(num(cell.loadHours) > 0)) return "none";
    return cell.pct >= 100 ? "over" : cell.pct >= CAP_WARN_PCT ? "warn" : "ok";
  }
  const pctText = (pct) => `${Math.round(pct)}%`;
  // บรรทัดคอขวด: เฉพาะเมื่อเกิน 100% · ไม่เกิน = ""
  function bottleneckText(model) {
    const found = model?.bottleneck;
    if (!found || !(found.pct >= 100)) return "";
    return `คอขวด: ${found.row.dept} · ${found.row.name} — ${pctText(found.pct)} ใน ${BOTTLENECK_WEEKS} สัปดาห์${found.otNeeded > 0 ? ` · ต้องเพิ่ม OT ≈ ${fmtQty(found.otNeeded)} ชม.` : ""}`;
  }
  // รายละเอียดของช่องหนึ่ง (popup): ภาระเป็นชั่วโมง · OT ของกลุ่มในสัปดาห์นั้น · งานที่มีภาระในช่องนั้น (เริ่มก่อนก่อน ไม่เกิน CAP_JOBS_MAX)
  function capCellView(row, index, capModel, model, capData, labels) {
    const cell = row.cells[index];
    const week = capModel.weeks[index];
    const lines = [["ภาระ", `${fmtQty(cell.loadHours)} ชม. จากกำลัง ${fmtQty(cell.availableHours)} ชม.${cell.pct !== null && cell.pct !== undefined ? ` (${pctText(cell.pct)})` : ""}`]];
    const overtime = arrayOf(capData?.overtime).filter((ot) => ot.groupId === row.laneId && dateMs(ot.date) >= week.start && dateMs(ot.date) < week.end)
      .sort((a, b) => textCompare(a.date, b.date));
    for (const ot of overtime) lines.push(["OT", `${fmtDate(dateMs(ot.date))} · ${fmtQty(ot.hours)} ชม. ต่อเครื่อง${ot.reason ? ` · ${ot.reason}` : ""}`]);
    const stages = arrayOf(cell.stageIds).map((id) => model.stageById.get(id)).filter(Boolean).sort((a, b) => a.plannedStart - b.plannedStart);
    const jobs = stages.slice(0, CAP_JOBS_MAX).map((stage) => {
      const order = model.orderById.get(stage.orderId);
      const flag = stage.state === "late" ? " · ช้ากว่ากำหนด" : stage.state === "risk" ? " · เสี่ยง" : "";
      return { main: [order?.no ?? stage.orderId, stage.itemCode || stage.name].filter(Boolean).join(" · "), sub: `${fmtShort(stage.plannedStart)} – ${fmtShort(stage.plannedFinish)}${flag}` };
    });
    return { title: String(row.name ?? ""), subtitle: `${labels.dept?.[row.dept] ?? row.dept} · สัปดาห์ ${week.label}`, lines, jobs, more: Math.max(0, stages.length - CAP_JOBS_MAX) };
  }

  // ชิ้นงานของแผนก (ค่าตั้งต้นของชิ้น): รหัสของงานในหน้า + เป้าของแผนก + ที่ตั้งไว้แล้ว · เรียงตามรหัส
  function deptItemCodes(data, rules, cap, dept) {
    const codes = new Set();
    for (const job of arrayOf(data?.jobs)) if (job?.dept === dept && job.itemCode) codes.add(String(job.itemCode));
    if (dept !== "RB" && typeof rules?.grConfig === "function") {
      try { for (const target of arrayOf(rules.grConfig(data, dept)?.targets)) if (target?.itemCode) codes.add(String(target.itemCode)); } catch { /* ไม่มีเป้า */ }
    }
    for (const row of arrayOf(cap?.items)) if (row.dept === dept) codes.add(row.itemCode);
    return [...codes].sort(textCompare);
  }
  // กำลังการผลิตหลังการแก้หนึ่งครั้ง (ใช้คำนวณผลกระทบก่อนบันทึก · ไม่แตะของเดิม) ตามกติกาของ app_gantt_capacity_save
  function applyCapacityChange(cap, kind, payload) {
    const groups = arrayOf(cap?.groups).map((group) => ({ ...group }));
    const items = arrayOf(cap?.items).map((row) => ({ ...row }));
    const overtime = arrayOf(cap?.overtime).map((row) => ({ ...row }));
    const next = { ...(cap ?? {}), groups, items, overtime };
    if (kind === "group") {
      const machineIds = arrayOf(payload?.machineIds).map(String);
      const fields = { name: String(payload?.name ?? "").trim(), machineIds, units: machineIds.length || Number(payload?.units) };
      if (payload?.id) next.groups = groups.map((group) => (group.id === payload.id ? { ...group, ...fields, ...(typeof payload.active === "boolean" ? { active: payload.active } : {}) } : group));
      else {
        const last = Math.max(0, ...groups.filter((group) => group.dept === payload?.dept).map((group) => num(group.sort)));
        next.groups = [...groups, { id: `new:${payload?.dept}`, dept: payload?.dept, ...fields, active: true, sort: last + 1 }];
      }
    } else if (kind === "item_group") {
      next.items = items.filter((row) => !(row.dept === payload?.dept && row.itemCode === payload?.itemCode));
      if (payload?.groupId) next.items.push({ dept: payload.dept, itemCode: payload.itemCode, groupId: payload.groupId });
    } else if (kind === "overtime") {
      next.overtime = overtime.filter((row) => !(row.groupId === payload?.groupId && row.date === payload?.date));
      if (Number(payload?.hours) > 0) next.overtime.push({ groupId: payload.groupId, date: payload.date, hours: Number(payload.hours), reason: "" });
    }
    return next;
  }
  // วันอาทิตย์ / วันหยุดบริษัท (OT ได้ถึง 8 ชม.) ของวันที่ "YYYY-MM-DD"
  const isOffDay = (date, holidays) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0 || (holidays instanceof Set ? holidays.has(date) : arrayOf(holidays).includes(date));
  // ตรวจก่อนถามเหตุผล (ค่าเดียวกับที่ฐานข้อมูลตรวจ · ข้อความบอกสิ่งที่ต้องแก้) · ผ่าน = ""
  function capacityChangeProblem(kind, payload, cap, { now = Date.now(), holidays = new Set() } = {}) {
    if (kind === "group") {
      const name = String(payload?.name ?? "").trim();
      if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return "ตั้งชื่อกลุ่มเครื่อง 1–80 ตัวอักษร";
      const machineIds = arrayOf(payload?.machineIds).map(String);
      const units = Number(payload?.units);
      if (!machineIds.length && !(Number.isInteger(units) && units >= 1 && units <= 200)) return "จำนวนเครื่องต้องเป็นจำนวนเต็ม 1–200";
      const old = payload?.id ? arrayOf(cap?.groups).find((group) => group.id === payload.id) ?? null : null;
      if (payload?.id && !old) return capText("GANTT_INVALID");
      const dept = old?.dept ?? payload?.dept;
      // เครื่องที่ทะเบียนเครื่องจักรปลดแล้ว (ไม่อยู่ใน machines ของแผนกนี้) ฐานข้อมูลไม่รับ: บอกก่อนถามเหตุผล
      if (Array.isArray(cap?.machines) && machineIds.some((id) => !cap.machines.some((machine) => machine.id === id && machine.dept === dept))) return "เอาเครื่องที่ไม่อยู่ในทะเบียนแล้วออกจากกลุ่มก่อนบันทึก";
      const active = typeof payload?.active === "boolean" ? payload.active : old ? old.active !== false : true;
      if (active && arrayOf(cap?.groups).some((group) => group.dept === dept && group.active !== false && group.id !== payload?.id && String(group.name).toLowerCase() === name.toLowerCase())) return "แผนกนี้มีกลุ่มเครื่องชื่อนี้ที่เปิดใช้อยู่แล้ว";
      if (old) {
        const same = old.name === name && old.units === (machineIds.length || units) && (old.active !== false) === active
          && [...arrayOf(old.machineIds)].map(String).sort().join("\n") === [...machineIds].sort().join("\n");
        if (same) return NO_CHANGE_TEXT;
      }
      return "";
    }
    if (kind === "item_group") {
      const current = arrayOf(cap?.items).find((row) => row.dept === payload?.dept && row.itemCode === payload?.itemCode)?.groupId ?? null;
      return (payload?.groupId || null) === current ? NO_CHANGE_TEXT : "";
    }
    if (kind === "overtime") {
      const group = arrayOf(cap?.groups).find((item) => item.id === payload?.groupId);
      if (!group) return "เลือกกลุ่มเครื่อง";
      const date = String(payload?.date ?? "");
      if (!DATE_RE.test(date) || !Number.isFinite(dateMs(date)) || dayKey(dateMs(date)) !== date || date < dayKey(now - 7 * DAY) || date > dayKey(now + 366 * DAY)) return "เลือกวันที่ตั้งแต่ 7 วันก่อนถึง 1 ปีหลังวันนี้";
      const hours = Number(payload?.hours);
      const off = isOffDay(date, holidays);
      if (!Number.isFinite(hours) || hours < 0 || hours > (off ? 8 : 6) || !Number.isInteger(hours * 2)) return off ? "วันอาทิตย์ / วันหยุดบริษัทตั้ง OT ได้ 0–8 ชม. ทีละ 0.5 ชม." : "วันทำงานตั้ง OT ได้ 0–6 ชม. (ต่อจาก 17:00) ทีละ 0.5 ชม.";
      const current = arrayOf(cap?.overtime).find((row) => row.groupId === group.id && row.date === date)?.hours ?? 0;
      if (hours === current) return NO_CHANGE_TEXT;
      if (hours > 0 && group.active === false) return "กลุ่มเครื่องที่ปิดใช้ตั้ง OT ไม่ได้";
      return "";
    }
    return capText("GANTT_INVALID");
  }
  // หัวข้อของหน้าต่างยืนยัน (สิ่งที่จะเปลี่ยน)
  function capacityChangeTitle(kind, payload, cap, labels) {
    const groupName = (id) => String(arrayOf(cap?.groups).find((group) => group.id === id)?.name ?? "");
    if (kind === "group") {
      const name = String(payload?.name ?? "").trim();
      const machineIds = arrayOf(payload?.machineIds).map(String);
      const units = machineIds.length || Number(payload?.units);
      const old = payload?.id ? arrayOf(cap?.groups).find((group) => group.id === payload.id) ?? null : null;
      if (!old) return `เพิ่มกลุ่มเครื่อง ${name} (${units} เครื่อง) ใน ${labels.dept?.[payload?.dept] ?? payload?.dept ?? ""}`.trim();
      const parts = [];
      if (old.name !== name) parts.push(`ชื่อเป็น ${name}`);
      if (old.units !== units) parts.push(`${old.units} → ${units} เครื่อง`);
      else if ([...arrayOf(old.machineIds)].map(String).sort().join("\n") !== [...machineIds].sort().join("\n")) parts.push("เปลี่ยนเครื่องในกลุ่ม");
      const active = typeof payload?.active === "boolean" ? payload.active : old.active !== false;
      if ((old.active !== false) !== active) parts.push(active ? "เปิดใช้" : "ปิดใช้");
      return `แก้กลุ่มเครื่อง ${old.name}: ${parts.join(" · ")}`;
    }
    if (kind === "item_group") return payload?.groupId ? `ตั้งค่าตั้งต้นของ ${payload.itemCode} เป็นกลุ่มเครื่อง ${groupName(payload.groupId)}` : `ล้างค่าตั้งต้นกลุ่มเครื่องของ ${payload?.itemCode ?? ""}`;
    const current = arrayOf(cap?.overtime).find((row) => row.groupId === payload?.groupId && row.date === payload?.date)?.hours ?? 0;
    if (!(Number(payload?.hours) > 0)) return `ลบ OT ของ ${groupName(payload?.groupId)} วันที่ ${dateText(payload?.date)} (${fmtQty(current)} ชม.)`;
    return `OT ${groupName(payload.groupId)} วันที่ ${dateText(payload.date)} ${current ? `${fmtQty(current)} → ` : ""}${fmtQty(payload.hours)} ชม. ต่อเครื่อง`;
  }

  // ---------- เฟส 3: วาดมุมมองกำลังการผลิต ----------
  function capCellHtml(row, cell, index, week) {
    const tone = capacityTone(cell);
    const ot = num(cell.otHours) > 0;
    if (tone === "none" && !ot) return `<td class="gantt-cap-td"><span class="gantt-cap-empty" aria-label="ไม่มีงาน">–</span></td>`;
    const text = cell.pct === null || cell.pct === undefined ? "เกิน" : num(cell.loadHours) > 0 ? pctText(cell.pct) : "–";
    const label = `${row.name} สัปดาห์ ${week.label} ภาระ ${text === "–" ? "ไม่มีงาน" : text}${ot ? " มี OT" : ""}`;
    const title = `ภาระ ${fmtQty(cell.loadHours)} จากกำลัง ${fmtQty(cell.availableHours)} ชม.${ot ? ` · OT ${fmtQty(cell.otHours)} ชม. ต่อเครื่อง` : ""}`;
    return `<td class="gantt-cap-td"><span class="gantt-cap-wrap"><button type="button" class="gantt-cap-cell is-${tone}" data-gantt-cap-cell data-lane="${esc(row.laneId)}" data-week="${index}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(label)}" title="${esc(title)}">${esc(text)}${ot ? `<i class="gantt-cap-ot" aria-hidden="true">OT</i>` : ""}</button></span></td>`;
  }
  function capRowHtml(row, model) {
    const units = row.units > 1 ? `<span class="gantt-cap-units">${esc(`${row.units} เครื่อง`)}</span>` : "";
    const hint = row.virtual ? (row.assigned ? "แผนกนี้ยังไม่มีกลุ่มเครื่อง ทำทีละงาน" : "งานที่ยังไม่ระบุกลุ่มเครื่อง ทำทีละงาน") : "";
    const worst = model.bottleneck && model.bottleneck.laneId === row.laneId && model.bottleneck.pct >= 100;
    return `<tr${worst ? ` class="is-bottleneck"` : ""}><th scope="row" class="gantt-cap-lane"${hint ? ` title="${esc(hint)}"` : ""}><span class="gantt-cap-name">${esc(row.name)}</span>${units}</th>${row.cells.map((cell, index) => capCellHtml(row, cell, index, model.weeks[index])).join("")}</tr>`;
  }
  // บรรทัดคอขวด (หรือบรรทัดสั้นว่าไม่มีงานเกินกำลัง) + ตารางกลุ่มเครื่อง × สัปดาห์ในกล่องเลื่อนของตัวเอง (ชื่อกลุ่มติดซ้าย)
  function capacityBodyHtml(model, labels) {
    const line = bottleneckText(model);
    const head = line
      ? `<p class="gantt-cap-bottleneck" role="status" title="${esc(OT_NEEDED_HELP)}">${icon("alert")}<span>${esc(line)}</span></p>`
      : `<p class="gantt-note" role="status">${esc(NO_OVERLOAD_TEXT)}</p>`;
    const weeks = model.weeks.map((week, index) => `<th scope="col"${index === 0 ? ` class="is-now" title="สัปดาห์นี้"` : ""}>${esc(week.label)}</th>`).join("");
    const body = model.depts.map(({ dept, rows }) => `${model.dept ? "" : `<tr class="gantt-cap-dept"><th scope="rowgroup" colspan="${model.weeks.length + 1}">${esc(labels.dept?.[dept] ?? dept)}</th></tr>`}${rows.map((row) => capRowHtml(row, model)).join("")}`).join("");
    return `${head}<div class="gantt-cap-scroll" data-gantt-cap-scroll tabindex="0" role="region" aria-label="ภาระงานเทียบกำลังการผลิตรายสัปดาห์ เลื่อนซ้ายขวาเพื่อดูสัปดาห์ถัดไป"><table class="gantt-cap-table"><thead><tr><th scope="col" class="gantt-cap-lane"><span title="${esc(LOAD_HELP)}" aria-label="${esc(`กลุ่มเครื่อง — ${LOAD_HELP}`)}">กลุ่มเครื่อง <i class="gantt-cap-help" aria-hidden="true">?</i></span></th>${weeks}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  const capCellPopupHtml = (view) => `${popupHtml(view)}${view.jobs.length ? `<p class="gantt-cap-jobs-head">งานที่มีภาระในสัปดาห์นี้</p><ul class="gantt-cap-jobs">${view.jobs.map((job) => `<li><span>${esc(job.main)}</span><span class="gantt-label-sub">${esc(job.sub)}</span></li>`).join("")}${view.more ? `<li class="gantt-hist-more">และอีก ${view.more} งาน</li>` : ""}</ul>` : ""}`;

  // ---------- เฟส 3: หน้าต่างตั้งค่ากลุ่มเครื่อง (ส่วนวาด · ค่าทุกค่าผ่าน esc) ----------
  // s = { cap, dept, depts, labels, form: { id, draft } | null, itemQuery, itemCodes, itemNames (Map), now, error, otDraft }
  function capGroupFormHtml(s, group) {
    const draft = s.form?.draft ?? null;
    const machines = arrayOf(s.cap?.machines).filter((machine) => machine.dept === s.dept);
    const picked = new Set(arrayOf(draft ? draft.machineIds : group?.machineIds).map(String));
    const gone = [...picked].filter((id) => !machines.some((machine) => machine.id === id)); // เครื่องที่ไม่อยู่ในทะเบียนแล้ว: เอาออกได้
    const box = (id, code, name) => `<label class="gantt-cap-machine" data-gantt-cap-mrow="${esc(`${code} ${name}`.toLowerCase())}"><input type="checkbox" value="${esc(id)}" data-gantt-cap-machine${picked.has(id) ? " checked" : ""} /><span class="gantt-cap-code">${esc(code)}</span><span class="gantt-label-sub">${esc(name)}</span></label>`;
    const list = machines.length || gone.length
      ? `<label class="gantt-edit-field"><span>เครื่องในกลุ่ม (ทะเบียนเครื่องจักร)</span><input class="input" type="search" placeholder="ค้นหารหัสหรือชื่อเครื่อง" data-gantt-cap-msearch autocomplete="off" /></label><div class="gantt-cap-machines" role="group" aria-label="เครื่องในกลุ่ม">${machines.map((machine) => box(machine.id, machine.code, machine.name)).join("")}${gone.map((id) => box(id, "—", "ไม่อยู่ในทะเบียนแล้ว")).join("")}</div>`
      : "";
    const count = picked.size;
    const units = count || (draft ? draft.units : group?.units) || 1;
    const name = draft ? draft.name : group?.name ?? "";
    const active = draft && typeof draft.active === "boolean" ? draft.active : group?.active !== false;
    return `<li class="gantt-cap-form" data-gantt-cap-form="${esc(group?.id ?? "")}"><label class="gantt-edit-field"><span>ชื่อกลุ่ม (จำเป็น)</span><input class="input" maxlength="80" value="${esc(name)}" data-gantt-cap-name autocomplete="off" /></label>${list}`
      + `<label class="gantt-edit-field"><span>จำนวนเครื่อง</span><input class="input" type="number" inputmode="numeric" min="1" max="200" step="1" value="${esc(units)}" data-gantt-cap-units${count ? " disabled" : ""} title="เลือกเครื่องแล้ว = นับจากเครื่องที่เลือก" /></label>`
      + `${group ? `<label class="gantt-cap-check"><input type="checkbox" data-gantt-cap-active${active ? " checked" : ""} /> เปิดใช้กลุ่มนี้</label>` : ""}`
      + `<div class="gantt-confirm-actions"><button type="button" class="btn rf-btn secondary" data-gantt-cap-cancel>ยกเลิก</button><button type="button" class="btn rf-btn" data-gantt-cap-save="group">บันทึกกลุ่ม</button></div></li>`;
  }
  function capItemsHtml(s) {
    const active = groupsOfDept(s.cap, s.dept);
    const all = groupsOfDept(s.cap, s.dept, { all: true });
    const current = new Map(arrayOf(s.cap?.items).filter((row) => row.dept === s.dept).map((row) => [row.itemCode, row.groupId]));
    const query = String(s.itemQuery ?? "").trim().toLowerCase();
    const hits = arrayOf(s.itemCodes).filter((code) => !query || code.toLowerCase().includes(query) || String(s.itemNames?.get?.(code) ?? "").toLowerCase().includes(query));
    if (!hits.length) return `<li class="gantt-note">${query ? "ไม่พบชิ้นที่ตรงกับคำค้น" : "ยังไม่มีชิ้นงานของแผนกนี้"}</li>`;
    const rows = hits.slice(0, CAP_ITEMS_MAX).map((code) => {
      const value = current.get(code) ?? "";
      const options = [`<option value=""${value ? "" : " selected"}>ไม่ระบุ</option>`, ...active.map((group) => `<option value="${esc(group.id)}"${group.id === value ? " selected" : ""}>${esc(group.name)}</option>`)];
      if (value && !active.some((group) => group.id === value)) options.push(`<option value="${esc(value)}" selected>${esc(all.find((group) => group.id === value)?.name ?? "กลุ่มเดิม")} (ปิดใช้)</option>`);
      const name = s.itemNames?.get?.(code) ?? "";
      return `<li class="gantt-cap-row is-item"><span class="gantt-cap-gname"><span class="gantt-cap-code">${esc(code)}</span>${name ? `<span class="gantt-label-sub">${esc(name)}</span>` : ""}</span><select class="select" data-gantt-cap-item="${esc(code)}" aria-label="${esc(`กลุ่มเครื่องตั้งต้นของ ${code}`)}">${options.join("")}</select></li>`;
    });
    if (hits.length > CAP_ITEMS_MAX) rows.push(`<li class="gantt-note">แสดง ${CAP_ITEMS_MAX} จาก ${hits.length} รายการ พิมพ์รหัสเพื่อค้นหา</li>`);
    return rows.join("");
  }
  function capOvertimeHtml(s, active, all) {
    const nowMs = Number.isFinite(s.now) ? s.now : Date.now();
    const min = dayKey(nowMs - 7 * DAY);
    const max = dayKey(nowMs + 366 * DAY);
    const draft = s.otDraft ?? {};
    const options = active.map((group) => `<option value="${esc(group.id)}"${group.id === draft.groupId ? " selected" : ""}>${esc(group.name)}</option>`).join("");
    const byId = new Map(all.map((group) => [group.id, group]));
    const rows = arrayOf(s.cap?.overtime).filter((row) => byId.has(row.groupId) && row.date >= min)
      .sort((a, b) => textCompare(a.date, b.date) || textCompare(String(byId.get(a.groupId)?.name), String(byId.get(b.groupId)?.name)));
    const list = rows.map((row) => {
      const name = byId.get(row.groupId)?.name ?? "";
      return `<li class="gantt-cap-row"><span class="gantt-cap-gname"><span>${esc(`${dateText(row.date)} · ${name}`)}</span>${row.reason ? `<span class="gantt-label-sub">${esc(row.reason)}</span>` : ""}</span><span class="gantt-cap-meta">${esc(`${fmtQty(row.hours)} ชม.`)}</span><button type="button" class="btn rf-btn secondary" data-gantt-cap-ot-del="${esc(row.groupId)}" data-date="${esc(row.date)}" aria-label="${esc(`ลบ OT ${name} วันที่ ${dateText(row.date)}`)}">ลบ</button></li>`;
    }).join("");
    return `<section class="gantt-cap-sec" aria-labelledby="gantt-cap-ot-title"><h3 id="gantt-cap-ot-title">OT</h3><div class="gantt-edit-row">`
      + `<label class="gantt-edit-field"><span>กลุ่มเครื่อง</span><select class="select" data-gantt-cap-ot-group>${options}</select></label>`
      + `<label class="gantt-edit-field"><span>วันที่</span><input class="input" type="date" min="${min}" max="${max}" value="${esc(draft.date ?? dayKey(nowMs))}" data-gantt-cap-ot-date /></label>`
      + `<label class="gantt-edit-field" title="${esc(OT_RULE_HELP)}"><span>ชั่วโมงต่อเครื่อง</span><input class="input" type="number" inputmode="decimal" min="0" max="8" step="0.5" value="${esc(draft.hours ?? "")}" data-gantt-cap-ot-hours /></label>`
      + `<button type="button" class="btn rf-btn secondary" data-gantt-cap-save="overtime">บันทึก OT</button></div>${list ? `<ul class="gantt-cap-list">${list}</ul>` : ""}</section>`;
  }
  function capSettingsHtml(s) {
    const all = groupsOfDept(s.cap, s.dept, { all: true });
    const active = all.filter((group) => group.active !== false);
    const deptName = (code) => s.labels?.dept?.[code] ?? code;
    const tabs = s.depts.length > 1
      ? `<div class="gantt-group" role="group" aria-label="แผนก">${s.depts.map((code) => `<button type="button" class="filter${code === s.dept ? " active" : ""}" aria-pressed="${code === s.dept}" data-gantt-cap-dept="${esc(code)}">${esc(deptName(code))}</button>`).join("")}</div>`
      : "";
    const title = s.depts.length > 1 ? "ตั้งค่ากลุ่มเครื่อง" : `ตั้งค่ากลุ่มเครื่อง · ${deptName(s.dept)}`;
    const rows = all.map((group) => (s.form && s.form.id === group.id ? capGroupFormHtml(s, group)
      : `<li class="gantt-cap-row"><span class="gantt-cap-gname">${esc(group.name)}</span><span class="gantt-cap-meta">${esc(group.active === false ? "ปิดใช้" : `${group.units} เครื่อง`)}</span><button type="button" class="btn rf-btn secondary" data-gantt-cap-edit="${esc(group.id)}" aria-label="${esc(`แก้กลุ่มเครื่อง ${group.name}`)}">แก้</button></li>`));
    const adding = s.form && s.form.id === null ? capGroupFormHtml(s, null) : "";
    const empty = !all.length && !adding ? `<li class="gantt-note">ยังไม่มีกลุ่มเครื่อง แผนกนี้ทำทีละงาน</li>` : "";
    const groups = `<section class="gantt-cap-sec" aria-labelledby="gantt-cap-groups-title"><h3 id="gantt-cap-groups-title">กลุ่มเครื่อง</h3><ul class="gantt-cap-list">${rows.join("")}${empty}${adding}</ul>${s.form ? "" : `<button type="button" class="btn rf-btn secondary gantt-cap-add" data-gantt-cap-edit="">เพิ่มกลุ่มเครื่อง</button>`}</section>`;
    const items = active.length
      ? `<section class="gantt-cap-sec" aria-labelledby="gantt-cap-items-title"><h3 id="gantt-cap-items-title">ค่าตั้งต้นของชิ้น</h3><label class="gantt-edit-field"><span class="sr-only">ค้นหารหัสชิ้น</span><input class="input" type="search" placeholder="ค้นหารหัสชิ้น" value="${esc(s.itemQuery ?? "")}" data-gantt-cap-q autocomplete="off" /></label><ul class="gantt-cap-list" data-gantt-cap-items>${capItemsHtml(s)}</ul></section>`
      : "";
    const overtime = active.length ? capOvertimeHtml(s, active, all) : "";
    return `<div class="gantt-confirm-panel gantt-cap-panel"><div class="gantt-cap-head"><h2 class="gantt-confirm-title">${esc(title)}</h2><button type="button" class="gantt-popup-close" data-gantt-cap-close aria-label="ปิดการตั้งค่ากลุ่มเครื่อง">×</button></div>${tabs}<p class="gantt-confirm-error" role="alert"${s.error ? "" : " hidden"}>${esc(s.error ?? "")}</p>${groups}${items}${overtime}</div>`;
  }

  // ---------- วาด ----------
  const SHEET_QUERY = "(max-width: 700px)";
  // ไอคอนเส้นชุดเดียวของ Pilot (modules/ui-icons.js) · ไม่มี (เทสต์) = ว่าง · ลูกศร / จุดลากวาดที่นี่ (ชุดกลางไม่มี)
  const icon = (name) => root.MNP_UI_ICONS?.icon?.(name) ?? "";
  const svg = (path) => `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  const ARROW_UP = svg('<path d="m6 15 6-6 6 6"/>');
  const ARROW_DOWN = svg('<path d="m6 9 6 6 6-6"/>');
  const GRIP = svg('<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>');
  // เครื่องหมายสั้นท้ายชื่อแถว (ไอคอน + title / aria-label ไม่ใช่ข้อความซ้ำ): งานด่วน · ล็อกตำแหน่ง · เริ่มได้ไม่ก่อน · พักงาน (นอกคิว) · เริ่มแล้ว (เฉพาะผู้แก้ อธิบายว่าทำไมไม่มีปุ่ม)
  function marksHtml(stage, editing) {
    if (!stage || stage.synthetic || stage.done || !queueDepts().includes(stage.dept)) return "";
    const mark = (cls, label, body) => `<span class="gantt-mark ${cls}" role="img" aria-label="${esc(label)}" title="${esc(label)}">${body}</span>`;
    let html = "";
    if (stage.hold) return `<span class="gantt-mark is-hold" title="พักงาน อยู่นอกคิวจนกว่าจะกลับมาทำต่อ">พักงาน</span>`;
    if (stage.urgent) html += mark("is-urgent", "งานด่วน", icon("flag") || "!");
    if (stage.locked) html += mark("is-locked", "ฝ่ายวางแผนล็อกตำแหน่ง", icon("lock") || "L");
    if (Number.isFinite(stage.startNotBefore)) html += mark("is-snb", `เริ่มได้ไม่ก่อน ${fmtDate(stage.startNotBefore)}`, icon("clock") || "T");
    if (editing && Number.isInteger(stage.queueIndex) && !stage.movable) html += mark("is-started", "เริ่มแล้ว ย้ายไม่ได้", icon("cycle") || "&gt;");
    return html;
  }
  // ปุ่มเลื่อนของแถว (ทางหลัก ใช้ได้ทั้งแป้นพิมพ์และนิ้ว) + จุดลาก (เมาส์เท่านั้น ซ่อนบนจอสัมผัส)
  function movesHtml(stage, state, name) {
    if (!state.show) return "";
    const button = (dir, label, glyph, ok) => `<button type="button" class="gantt-move" data-gantt-move="${dir}" data-id="${esc(stage.jobId)}" aria-label="${esc(`${label} ${name}`)}" title="${esc(label)}"${ok ? "" : " disabled"}>${glyph}</button>`;
    return `<span class="gantt-moves"><span class="gantt-grip" data-gantt-drag title="ลากเพื่อย้ายลำดับ" aria-hidden="true">${GRIP}</span>${button("up", "เลื่อนขึ้นหนึ่งลำดับ", ARROW_UP, state.up)}${button("down", "เลื่อนลงหนึ่งลำดับ", ARROW_DOWN, state.down)}</span>`;
  }
  // ส่วนแก้แผนในรายละเอียดของงาน (ผู้ที่แก้คิวของแผนกนี้ได้ · งานที่ยังไม่เริ่ม): ย้ายไปลำดับที่ · เริ่มได้ไม่ก่อน · กลุ่มเครื่อง (ผู้แก้กลุ่มเครื่องของแผนก)
  //   · งานด่วน / ล็อกตำแหน่ง (ฝ่ายวางแผนเท่านั้น) · งานที่ฝ่ายวางแผนล็อก: ผู้จัดการแผนกได้ข้อความล็อก + กลุ่มเครื่อง (ไม่มีช่องย้าย / วันเริ่ม)
  // ไม่ใช้ id (popup ของหลายแท่งอยู่ใน DOM พร้อมกัน): label ครอบช่องเอง · ทุกค่าผ่าน esc
  function editPanelHtml(stage, edit, now) {
    if (!edit || !stage || stage.synthetic || !stage.movable || !edit.depts.includes(stage.dept)) return "";
    const id = esc(stage.jobId);
    // เฟส 3: กลุ่มเครื่องของงาน (แผนกที่มีกลุ่มที่เปิดใช้ · เฟส 3.1: ผู้แก้กลุ่มเครื่องของแผนกนี้เท่านั้น) · ค่าที่ชี้กลุ่มที่ปิดใช้แล้วแสดงเป็นตัวเลือกที่เลือกอยู่พร้อม "(ปิดใช้)"
    const groups = arrayOf(edit.machineDepts).includes(stage.dept) && typeof edit.groupsOf === "function" ? edit.groupsOf(stage.dept) : [];
    let groupRow = "";
    if (groups.length) {
      const current = typeof edit.groupOf === "function" ? edit.groupOf(stage.jobId) : null;
      const options = [`<option value=""${current ? "" : " selected"}>${DEFAULT_GROUP_TEXT}</option>`, ...groups.map((group) => `<option value="${esc(group.id)}"${group.id === current ? " selected" : ""}>${esc(group.name)}</option>`)];
      if (current && !groups.some((group) => group.id === current)) options.push(`<option value="${esc(current)}" selected>${esc(edit.groupName?.(current) || "กลุ่มเดิม")} (ปิดใช้)</option>`);
      groupRow = `<div class="gantt-edit-row"><label class="gantt-edit-field"><span>กลุ่มเครื่อง</span><select class="select" data-gantt-mg>${options.join("")}</select></label><button type="button" class="btn rf-btn secondary" data-gantt-act="group" data-id="${id}">ตั้งกลุ่ม</button></div>`;
    }
    if (stage.locked && !edit.pp) {
      const note = `<p class="gantt-edit-note">${icon("lock")} ฝ่ายวางแผนล็อกตำแหน่งงานนี้ไว้ ผู้จัดการแผนก${edit.days ? "ย้าย เปลี่ยนวันเริ่ม หรือจำนวนวันไม่ได้" : "ย้ายหรือเปลี่ยนวันเริ่มไม่ได้"}</p>`;
      return groupRow ? `<div class="gantt-edit" role="group" aria-label="แก้แผนของงานนี้">${note}${groupRow}</div>` : `<div class="gantt-edit">${note}</div>`;
    }
    const queue = edit.queue(stage.dept);
    const range = groupRange(queue, stage.jobId);
    const rows = [];
    if (range.last > range.first) {
      // ลำดับที่รอทำ (1..n ในบรรดางานที่ยังไม่เริ่ม) เลขเดียวกับประวัติ · ย้ายได้เฉพาะในกลุ่มของตัวเอง (งานด่วน / งานปกติ)
      const min = range.first + 1;
      const max = range.last + 1;
      rows.push(`<div class="gantt-edit-row"><label class="gantt-edit-field"><span>ย้ายไป${QUEUE_LABEL} (${min}–${max})</span><input class="input" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${esc(queue.order.indexOf(stage.jobId) + 1)}" data-gantt-pos /></label><button type="button" class="btn rf-btn secondary" data-gantt-act="move" data-id="${id}">ย้าย</button></div>`);
    }
    const date = Number.isFinite(stage.startNotBefore) ? dayKey(stage.startNotBefore) : "";
    const nowMs = Number.isFinite(now) ? now : Date.now();
    rows.push(`<div class="gantt-edit-row"><label class="gantt-edit-field"><span>เริ่มได้ไม่ก่อน</span><input class="input" type="date" min="${dayKey(nowMs - 365 * DAY)}" max="${dayKey(nowMs + 730 * DAY)}" value="${esc(date)}" data-gantt-snb /></label><button type="button" class="btn rf-btn secondary" data-gantt-act="date" data-id="${id}">ตั้งวันที่</button>${date ? `<button type="button" class="btn rf-btn secondary" data-gantt-act="date-clear" data-id="${id}">ล้างวันที่</button>` : ""}</div>`);
    // กำหนดจำนวนวันเอง (ทางของแป้นพิมพ์ของการลากปลายแท่ง): ค่าที่กำหนดอยู่ · ไม่มี = ช่องว่าง (placeholder = จำนวนวันของแท่งตอนนี้) · ล้าง = กลับไปตามคำนวณ
    if (daysEditable(edit, stage)) {
      const manual = validDays(stage.manualDays);
      const shown = currentDays(stage, edit.holidays);
      rows.push(`<div class="gantt-edit-row"><label class="gantt-edit-field"><span>${DAYS_LABEL} (${DAYS_MIN}–${DAYS_MAX})</span><input class="input" type="number" inputmode="numeric" min="${DAYS_MIN}" max="${DAYS_MAX}" step="1" value="${manual ? esc(stage.manualDays) : ""}" placeholder="${esc(shown)}" data-gantt-days-input /></label><button type="button" class="btn rf-btn secondary" data-gantt-act="days" data-id="${id}">ตั้งจำนวนวัน</button>${manual ? `<button type="button" class="btn rf-btn secondary" data-gantt-act="days-clear" data-id="${id}" title="ล้างจำนวนวันที่กำหนดเอง กลับไปตามคำนวณ">ล้าง</button>` : ""}</div>`);
    }
    if (groupRow) rows.push(groupRow);
    if (edit.pp) {
      const toggle = (act, label, on, glyph) => `<button type="button" class="btn rf-btn secondary gantt-toggle-btn" data-gantt-act="${act}" data-id="${id}" aria-pressed="${on ? "true" : "false"}">${glyph}${esc(label)}</button>`;
      rows.push(`<div class="gantt-edit-row">${toggle("urgent", "งานด่วน", stage.urgent, icon("flag"))}${edit.trial ? "" : toggle("locked", "ล็อกตำแหน่ง", stage.locked, icon("lock"))}</div>`);
    }
    return `<div class="gantt-edit gantt-edit-job${edit.trial ? " is-trial" : ""}" role="group" aria-label="${edit.trial ? "ลองแก้แผนของงานนี้ (ไม่บันทึก)" : "แก้แผนของงานนี้"}">${rows.join("")}</div>`;
  }
  // หน้าต่างยืนยัน (data-popup เต็มจอ · จอแคบ = แผ่นล่าง): สิ่งที่จะเปลี่ยน · ผลกระทบ · เหตุผล (จำเป็น) · ยืนยัน / ยกเลิก · ไม่มี name ในช่อง (ไม่นับเป็นฟอร์มที่ค้างของหน้า BOM)
  function confirmHtml(text) {
    return `<div class="gantt-confirm-panel"><h2 class="gantt-confirm-title" data-gantt-confirm-title>${esc(text.title)}</h2>
      <div class="gantt-impact${text.worse ? " is-worse" : ""}"><p class="gantt-impact-head">ผลต่อใบสั่งผลิต</p><ul>${text.impact.map((line) => `<li>${esc(line)}</li>`).join("")}</ul></div>
      <label class="gantt-edit-field gantt-reason"><span>เหตุผล (จำเป็น)</span><textarea class="input" rows="2" maxlength="500" data-gantt-reason aria-describedby="gantt-confirm-error"></textarea></label>
      <p class="gantt-confirm-error" id="gantt-confirm-error" role="alert" hidden></p>
      <div class="gantt-confirm-actions"><button type="button" class="btn rf-btn secondary" data-gantt-cancel>ยกเลิก</button><button type="button" class="btn rf-btn" data-gantt-confirm>ยืนยัน</button></div></div>`;
  }
  // เรื่องของแถวที่ไม่ใช่งาน (กลุ่มเครื่อง / รหัสชิ้น / "กลุ่ม · YYYY-MM-DD"): วันที่ท้ายข้อความเป็นวันที่ไทย
  const subjectText = (subject) => String(subject ?? "").replace(/(\d{4}-\d{2}-\d{2})$/, (date) => dateText(date));
  // มุมมองประวัติการแก้
  function historyHtml(history, labels, filters, urlFor) {
    if (!history.total) return `<p class="gantt-empty" role="status">${filters.q || filters.dept ? "ไม่มีการแก้แผนที่ตรงกับตัวกรอง" : "ยังไม่มีการแก้แผน"}</p>`;
    const item = (entry) => {
      const lines = entry.changes.slice(0, 6).map((row) => `<li><span class="gantt-hist-job">${esc(row.jobId ? [row.orderId, row.itemCode || row.jobId].filter(Boolean).join(" · ") : subjectText(row.subject))}</span> ${esc(changeText(row))}</li>`);
      if (entry.changes.length > 6) lines.push(`<li class="gantt-hist-more">และอีก ${entry.changes.length - 6} งาน</li>`);
      const meta = [fmtDateTime(entry.at), entry.by, filters.dept ? "" : labels.dept?.[entry.dept] ?? entry.dept].filter(Boolean).join(" · ");
      return `<li class="gantt-hist-item"><ul class="gantt-hist-changes">${lines.join("")}</ul><p class="gantt-hist-reason">${esc(entry.reason)}</p><p class="gantt-hist-meta">${esc(meta)}</p></li>`;
    };
    const more = history.more ? `<button type="button" class="btn rf-btn secondary gantt-hist-next" data-gantt-go="${esc(urlFor({ gn: String(Math.min(HISTORY_MAX, filters.shown + HISTORY_PAGE)) }))}">แสดงเพิ่ม (${history.total - history.entries.length})</button>` : "";
    return `<ol class="gantt-history" aria-label="ประวัติการแก้แผน ล่าสุดก่อน">${history.entries.map(item).join("")}</ol>${more}`;
  }
  // ข้อความป้าย: ส่วนแรกก่อน " · " (ลูกค้า หรือ "GR 40%") หนา · ที่เหลือบางและจางกว่า
  const labelTextHtml = (text) => {
    const at = String(text).indexOf(" · ");
    return at < 0 ? `<b>${esc(text)}</b>` : `<b>${esc(String(text).slice(0, at))}</b><span class="gantt-lt-rest">${esc(String(text).slice(at))}</span>`;
  };
  // แท่งแคบกว่า THIN_BAR_PX (.is-thin): ไม่มีขอบในแท่ง สถานะเป็นวงนอก สีลูกค้าเต็มแท่ง (ขอบ 3 + วง 1 ทั้งสองข้างกินแท่ง 6–10 px จนไม่เหลือสีพื้น)
  //   คิดจากความกว้างที่วาดจริง (geometry) · ป้ายไม่อยู่ในแท่งแคบอยู่แล้ว (ที่ในแท่ง = กว้าง − LABEL_INSET 20 < 0) LABEL_INSET จึงไม่ต้องมีค่าของแท่งแคบ
  const THIN_BAR_PX = 18;
  const SHORT_IN_MIN = 24; // แท่งแคบกว่านี้ไม่ใส่ป้าย "!" ในแท่ง (ไปอยู่ต้นป้ายข้างแท่ง หรือถัดจากแท่ง)
  // ปลายจางที่ขอบซ้ายของส่วนที่เห็น: ติดขอบคอลัมน์ชื่อ (sticky) เมื่อต้นแท่งเลื่อนเข้าไปใต้คอลัมน์ · ต้นแท่งยังเห็นอยู่ = ซ่อนนอกแท่ง (CSS)
  const EDGE = '<span class="gantt-edge" aria-hidden="true"></span>';
  const stateClass = (row) => `is-${row.state}${row.orderLate ? " is-order-late" : ""}${row.source === "fallback" ? " is-fallback" : ""}${row.hold ? " is-hold" : ""}${row.short?.length ? " is-short" : ""}`;
  // สีพื้น = ลูกค้าของใบ (customerClass · ทุกมุมมอง) · ขอบ = สีลูกค้าเดียวกันเข้มขึ้น (ประมาณการ = เส้นประ) · ขอบแดงทึบ = ใบที่จะช้ากว่ากำหนดส่งเข้าคลังเท่านั้น (.is-order-late)
  //   สถานะอื่นไม่มีสีบนแท่ง (เป็นคำใน title / รายละเอียด และกรองด้วยชิป) · ส่วนที่ทำแล้วสีเข้มเฉพาะแท่งงาน (มุมมองตามแผนก) เพราะแท่งรวมมี % เป็นตัวเลขอยู่แล้ว
  // label = ผลของ placeLabel (ไม่มี = แท่งไม่มีป้าย) · ป้ายในแท่งอยู่ในปุ่ม · ป้ายข้างแท่งอยู่ข้างปุ่มในกรอบเดียวกัน (aria-hidden: ชื่อเต็มอยู่ใน aria-label ของปุ่มแล้ว · ไม่มี aria-expanded ตัวที่สอง)
  //   lane = ช่องในแถบของภาพรวม (null = แถวปกติ)
  //   resize = ลากปลายแท่งเพื่อกำหนดจำนวนวันได้ (daysEditable) · ที่จับอยู่ในกรอบเดียวกับแท่งหลังป้าย (ไม่มี aria-expanded · aria-hidden: แป้นพิมพ์ใช้ช่องในรายละเอียด)
  //   แท่งที่กำหนดจำนวนวันเอง (แถวงาน) = วงเล็บท้ายแท่ง (.gantt-manual) นอกขอบ: ไม่แตะสีพื้น (ลูกค้า) และสีขอบ (สถานะ)
  //   picked = แท่งที่แตะเลือกไว้ (.is-picked · ที่จับเห็นค้างหลังปิดรายละเอียด: ทางของนิ้วบนจอสัมผัส)
  const barItem = (row, geometry, model, labels, kind, label = null, lane = null, resize = false, picked = false) => {
    const fill = row.progress > 0 && row.state !== "todo" && kind === "stage" ? `<span class="gantt-fill" style="width:${Math.round(Math.min(1, row.progress) * 100)}%"></span>` : "";
    // เฟส 4 M1: งานที่วัตถุดิบไม่พอ = เครื่องหมายบนแท่ง + คำต่อท้ายชื่อที่อ่านออกเสียง / title (สีพื้นและสีขอบของแท่งไม่เปลี่ยน)
    const short = kind !== "order" && row.short?.length ? SHORT_LABEL : "";
    const order = model.orderById.get(row.orderId);
    // แถบทั้งใบ: สีขอบ = สถานะที่แย่สุดของใบ · ชื่อและ title บอกเป็นคำเดียวกับชิปสถานะ
    const name = kind === "order" ? `${order?.no ?? ""} ทั้งใบ ${fmtShort(row.start)} ถึง ${fmtShort(row.finish)} ${STATE_LABEL[row.state] ?? ""}`.trim() : `${barName(row, model, labels)}${short ? ` ${short}` : ""}`;
    const title = kind === "order" ? `${rowTitle({ ...row, kind: "stage", stages: [row.stages[0]] }, model, labels)} · ${fmtDate(row.start)} – ${fmtDate(row.finish)} · ${STATE_LABEL[row.state] ?? ""}` : `${barTitle(row, model, labels)}${short ? ` · ${short}` : ""}`;
    const dataAttrs = kind === "order" ? `data-gantt-bar="order" data-id="${esc(row.orderId)}"` : kind === "agg" ? `data-gantt-bar="agg" data-id="${esc(row.orderId)}" data-dept="${esc(row.dept)}"${row.key ? ` data-key="${esc(row.key)}"` : ""}` : `data-gantt-bar="stage" data-id="${esc(row.id)}"`;
    const side = label && (label.place === "right" || label.place === "left");
    const markSpan = (where) => `<span class="gantt-short${where}" aria-hidden="true">!</span>`;
    const mark = short && !side && (label?.place === "in" || geometry.width >= SHORT_IN_MIN) ? markSpan("") : "";
    const after = short && !side && !mark ? markSpan(" is-after") : "";
    const inner = label?.place === "in" ? `<span class="gantt-bar-text" aria-hidden="true">${labelTextHtml(label.text)}</span>` : "";
    const outer = side ? `<span class="gantt-bar-out is-${label.place}" style="left:${px(label.x - geometry.left)};width:${px(label.width)}" aria-hidden="true">${short ? markSpan(" is-lead") : ""}${labelTextHtml(label.text)}</span>` : "";
    const laneStyle = Number.isInteger(lane) ? `;--lane:${lane}` : "";
    const shape = `${geometry.width < THIN_BAR_PX ? " is-thin" : ""}${geometry.cutStart ? " is-cut-start" : ""}${geometry.cutEnd ? " is-cut-end" : ""}`;
    const manual = kind === "stage" && row.source === "manual" && !geometry.cutEnd ? '<span class="gantt-manual" aria-hidden="true"></span>' : "";
    const handle = resize && kind === "stage" && !geometry.cutEnd ? `<span class="gantt-days-handle" data-gantt-days data-id="${esc(row.id)}" title="ลากปลายแท่งเพื่อกำหนดจำนวนวันทำงาน" aria-hidden="true"><span class="gantt-days-badge"></span></span>` : "";
    return `<span class="gantt-bar-wrap${picked ? " is-picked" : ""}" style="left:${px(geometry.left)};width:${px(geometry.width)}${laneStyle}"><button type="button" class="gantt-bar ${kind === "order" ? `is-span ${stateClass({ ...row, source: "standard", hold: false, short: null })}` : stateClass(row)} ${customerClass(order, model.customerTones)}${shape}" ${dataAttrs} aria-expanded="false" aria-haspopup="dialog" aria-label="${esc(name)}" title="${esc(title)}">${EDGE}${fill}${mark}${inner}</button>${outer}${manual}${after}${handle}</span>`;
  };
  // เฟส 4 M2: แท่งจางของแผนก่อนลองจัด (layout.ghostOf(row) = { start, finish } เมื่อวันต่างจากแผนที่ลอง · อื่น ๆ = null)
  // lane = ช่องในแถบของภาพรวม (null = แถวปกติ) · ตำแหน่งแนวตั้งของช่องมาจาก --lane ใน CSS
  const laneOf = (lane) => (Number.isInteger(lane) ? `;--lane:${lane}` : "");
  function ghostOf(row, layout) {
    const ghost = typeof layout.ghostOf === "function" ? layout.ghostOf(row) : null;
    const geometry = ghost ? barGeometry(ghost.start, ghost.finish, layout.range, layout.dayPx) : null;
    return geometry ? { ghost, geometry } : null;
  }
  function ghostHtml(row, layout, lane = null) {
    const { ghost, geometry } = ghostOf(row, layout) ?? {};
    return geometry ? `<span class="gantt-ghost" style="left:${px(geometry.left)};width:${px(geometry.width)}${laneOf(lane)}" title="${esc(`ก่อนลองจัด ${fmtDate(ghost.start)} – ${fmtDate(ghost.finish)}`)}"></span>` : "";
  }
  // พักยาง / ทำจริงของแถว → [{ cls, geometry, title }] (ใช้ทั้งวาดและกันที่ในช่องของภาพรวม)
  function extrasOf(row, layout) {
    const { range, dayPx } = layout;
    const out = [];
    if (Number.isFinite(row.restStart) && Number.isFinite(row.restEnd)) {
      const rest = barGeometry(row.restStart, row.restEnd, range, dayPx);
      if (rest) out.push({ cls: "gantt-rest", geometry: rest, title: `พักยาง ${restDaysOf(row)} วัน` });
    }
    if (row.actualStart !== null && Number.isFinite(row.actualStart)) {
      const actual = barGeometry(row.actualStart, row.actualFinish ?? layout.now, range, dayPx);
      if (actual) out.push({ cls: "gantt-actual", geometry: actual, title: `ทำจริง ${fmtDate(row.actualStart)}${row.actualFinish !== null ? ` – ${fmtDate(row.actualFinish)}` : ""}` });
    }
    return out;
  }
  const extrasHtml = (extras, lane = null) => extras.map((item) => `<span class="${item.cls}" style="left:${px(item.geometry.left)};width:${px(item.geometry.width)}${laneOf(lane)}" title="${esc(item.title)}"></span>`).join("");
  // edit = ผู้แก้ของมุมมองตามแผนก (ที่จับปลายแท่งของงานที่กำหนดจำนวนวันได้ · daysEditable) · ไม่ส่ง = อ่านอย่างเดียว
  function trackHtml(row, layout, model, labels, edit = null) {
    const { range, dayPx } = layout;
    const geometry = barGeometry(row.start, row.finish, range, dayPx);
    let html = ghostHtml(row, layout);
    if (!geometry) return html;
    html += extrasHtml(extrasOf(row, layout));
    if (row.kind === "stage" && Number.isFinite(row.dueAt)) {
      const due = xOf(engine().endOfBangkokDay(row.dueAt), range, dayPx);
      if (due >= 0 && due <= chartWidth(range, dayPx)) html += `<span class="gantt-due" style="left:${px(due)}" title="กำหนดเสร็จของแผนก ${esc(fmtDate(row.dueAt))}"></span>`;
    }
    // มุมมองใบ: แท่งแผนกมีป้ายสั้น "GR 40%" (ในแท่ง หรือข้างแท่งเมื่อแท่งแคบ)
    const label = row.kind === "agg" ? placeLabel(deptBarTexts(row), geometry, chartWidth(range, dayPx), { zoom: layout.zoom, reserve: row.short?.length ? SHORT_MARK_PX : 0 }) : null;
    const resize = row.kind === "stage" && daysEditable(edit, row.stages[0]);
    // layout.picked = id ของแท่งงานที่แตะเลือกไว้ (อยู่ข้ามการวาดใหม่ · memory.picked)
    const picked = row.kind === "stage" && layout.picked != null && row.id === layout.picked;
    return html + barItem(row, geometry, model, labels, row.kind, label, null, resize, picked);
  }
  // จุดกำหนดส่งเข้าคลัง (x ในแผนผัง · อยู่นอกช่วง = null)
  function whDueX(order, layout) {
    if (!Number.isFinite(order?.whDue)) return null;
    const x = xOf(engine().endOfBangkokDay(order.whDue), layout.range, layout.dayPx);
    return x >= 0 && x <= chartWidth(layout.range, layout.dayPx) ? x : null;
  }
  const whDueHtml = (order, x, lane = null) => `<span class="gantt-whdue" style="left:${px(x)}${laneOf(lane)}" role="img" aria-label="กำหนดส่งเข้าคลัง ${esc(fmtDate(order.whDue))}" title="กำหนดส่งเข้าคลัง ${esc(fmtDate(order.whDue))}">◆</span>`;
  const WHDUE_HALF = 7; // ครึ่งความกว้างของเครื่องหมาย ◆ (กันที่ในช่อง)
  // ภาพรวม: วางแท่งของบรรทัดหนึ่ง (แผนก หรือเครื่องหนึ่งเครื่อง) เป็นช่อง → { items: [{ row, geometry, label, due, extras, lane, from, to }], count }
  //   ช่วงที่กันในช่อง = แท่ง ∪ พักยาง / ทำจริง ∪ แท่งจางของการลองจัด ∪ ◆ กำหนดส่งเข้าคลัง (เฉพาะแถบ WH: วันรับเข้าคลังเทียบกำหนดส่งเข้าคลังของใบ)
  //   บรรทัดของเครื่อง: แท่งในคิวต่อกันพอดีอยู่ช่องเดียวกัน (ไม่มีระยะห่าง)
  //   แผนกที่ไม่แยกเครื่อง: กันที่ให้ชื่อลูกค้าของทุกแท่ง เริ่มจากชื่อเต็ม แล้วลดเหลือชื่อตัดท้ายเมื่อช่องเกิน NAME_LANES (คิวยาวต่อกันจึงยังอ่านได้ทุกแท่ง)
  //   แล้ววางป้ายในที่ว่างของช่อง: ในแท่ง → ข้างแท่งถึงแท่งข้างเคียง → ตัดท้ายในแท่ง · ชื่อเต็มอยู่ใน title / aria-label
  const NAME_ROOMS = Object.freeze([120, 90, SIDE_CLIP_MIN]);
  const NAME_LANES = 4;
  function bandLayout(group, model, layout, { machine = false } = {}) {
    const total = chartWidth(layout.range, layout.dayPx);
    const items = [];
    for (const row of group.rows) {
      const geometry = barGeometry(row.start, row.finish, layout.range, layout.dayPx);
      if (!geometry) continue;
      const order = model.orderById.get(row.orderId);
      const due = group.dept === "WH" ? whDueX(order, layout) : null;
      const extras = extrasOf(row, layout);
      const ghost = ghostOf(row, layout);
      let from = geometry.left;
      let to = geometry.left + geometry.width;
      for (const item of [...extras, ...(ghost ? [ghost] : [])]) { from = Math.min(from, item.geometry.left); to = Math.max(to, item.geometry.left + item.geometry.width); }
      if (due !== null) { from = Math.min(from, due - WHDUE_HALF); to = Math.max(to, due + WHDUE_HALF); }
      if (row.short?.length && geometry.width < SHORT_IN_MIN) to = Math.max(to, geometry.left + geometry.width + AFTER_MARK_PX);
      items.push({ row, order, geometry, due, extras, from, to, reserve: row.short?.length ? SHORT_MARK_PX : 0, texts: overviewTexts(row, order) });
    }
    // แท่งแคบของใบที่ช้ามีวงแดงนอกแท่ง: เว้นป้ายออกไปอีก 2 px ไม่ให้ชิดวง
    const ringOf = (item) => (item.row.orderLate && item.geometry.width < THIN_BAR_PX ? 2 : 0);
    let boxes = items;
    let packed = packLanes(boxes, 0);
    if (!machine) {
      for (const room of NAME_ROOMS) {
        boxes = items.map((item) => {
          const name = Math.min(room, textWidth(item.texts[item.texts.length - 1])) + item.reserve;
          const left = item.geometry.left - ringOf(item);
          const width = item.geometry.width + ringOf(item) * 2;
          if (name + LABEL_INSET <= item.geometry.width) return item;
          const right = item.due !== null && item.due > left + width ? item.due + WHDUE_HALF : left + width;
          if (right + LABEL_GAP + name > total) return { from: Math.min(item.from, left - LABEL_GAP * 2 - name), to: item.to };
          return { from: item.from, to: Math.max(item.to, right + LABEL_GAP * 2 + name) };
        });
        packed = packLanes(boxes, 0);
        if (packed.count <= NAME_LANES) break;
      }
    }
    // hold = ขอบซ้ายที่กันไว้ (รวมชื่อที่ต้องอยู่ซ้ายแท่งเมื่อชิดขอบขวาของแผนผัง): ป้ายของแท่งก่อนหน้าห้ามล้ำ
    items.forEach((item, index) => { item.lane = packed.lanes[index]; item.hold = boxes[index].from; });
    const lanes = Array.from({ length: packed.count }, () => []);
    for (const item of items) lanes[item.lane].push(item);
    for (const lane of lanes) {
      lane.sort((a, b) => a.from - b.from || a.to - b.to);
      let used = 0;
      lane.forEach((item, index) => {
        const avoid = item.due === null ? null : { from: item.due - WHDUE_HALF - 2, to: item.due + WHDUE_HALF + 2 };
        const next = lane[index + 1];
        const ring = ringOf(item);
        item.label = placeLabel(item.texts, { left: item.geometry.left - ring, width: item.geometry.width + ring * 2 }, total, { zoom: layout.zoom, reserve: item.reserve, avoid, free: { from: used, to: next ? Math.min(next.from, next.hold) - LABEL_GAP : total }, clip: true });
        item.from = Math.min(item.from, item.label.from);
        item.to = Math.max(item.to, item.label.to);
        used = item.to + LABEL_GAP;
      });
    }
    return { items, count: packed.count };
  }
  // แถบสัปดาห์ที่งานเกินกำลังของช่องทางหนึ่ง (layout.over = overloadWeeks · ภาพรวม: ใต้บรรทัดเครื่อง · ตามแผนก: ในหัวกลุ่ม) · ไม่มีสัปดาห์ที่เกิน = "" (ไม่กินที่)
  //   กด = มุมมองกำลังการผลิตของแผนกนั้น (layout.overHref) · ตัวเลขบนแถบคือส่วนที่เกิน ไม่ใช่ภาระทั้งหมด
  function overHtml(laneId, dept, layout) {
    const weeks = laneId === null || laneId === undefined ? [] : layout.over?.get?.(String(laneId)) ?? [];
    return weeks.map((week) => {
      const geometry = barGeometry(week.start, week.end, layout.range, layout.dayPx);
      if (!geometry) return "";
      const amount = week.over === null ? `${fmtQty(Math.round(week.hours))} ชม.` : `${week.over}%`;
      const text = layout.zoom === "week" ? `เกิน ${week.estimate ? "~" : ""}${amount}` : `งานเกินกำลัง${week.estimate ? "ประมาณ" : ""} ${amount}`;
      const full = `${dept} สัปดาห์ ${fmtShort(week.start)} – ${fmtShort(week.end - DAY)} งานเกินกำลัง${week.estimate ? "ประมาณ" : ""} ${amount} (งาน ${fmtQty(Math.round(week.load))} ชม. กำลัง ${fmtQty(Math.round(week.available))} ชม.) · กดดูกำลังการผลิต`;
      return `<button type="button" class="gantt-over-wk" style="left:${px(geometry.left)};width:${px(geometry.width)}" data-gantt-go="${esc(typeof layout.overHref === "function" ? layout.overHref(dept) : "")}" aria-label="${esc(full)}" title="${esc(full)}"><span>${esc(text)}</span></button>`;
    }).join("");
  }
  // แถบของแผนกหนึ่ง: รหัสและชื่อแผนกครั้งเดียวในคอลัมน์ซ้าย · แผนกที่มีกลุ่มเครื่อง = ชื่อเครื่องต่อบรรทัดข้างรหัส · แท่งละใบ ไม่มีปุ่มแก้คิว
  //   เลขเครื่องแยกจากชื่อกลุ่ม: คอลัมน์แคบ (โทรศัพท์) ตัดท้ายชื่อได้แต่ยังเห็นเลขเครื่อง
  //   ความสูงของบรรทัดในคอลัมน์ซ้ายและในแผนผังมาจาก --lanes ตัวเดียวกัน (CSS) จึงตรงกันเสมอ
  function bandHtml(group, model, layout, labels) {
    const lines = group.lines ?? [{ laneId: null, name: "", rows: group.rows }];
    const names = [];
    const tracks = [];
    const shownOver = new Set();
    lines.forEach((line, at) => {
      const { items, count } = bandLayout({ dept: group.dept, rows: line.rows }, model, layout, { machine: group.laned === true });
      const bars = items.map((item) => `${ghostHtml(item.row, layout, item.lane)}${extrasHtml(item.extras, item.lane)}${barItem(item.row, item.geometry, model, labels, "agg", item.label, item.lane)}${item.due !== null ? whDueHtml(item.order, item.due, item.lane) : ""}`).join("");
      // กลุ่มที่มีหลายเครื่อง: แถบเกินกำลังครั้งเดียวใต้เครื่องสุดท้ายของกลุ่ม
      const last = line.laneId !== null && !lines.slice(at + 1).some((other) => other.laneId === line.laneId);
      const over = last && !shownOver.has(line.laneId) ? overHtml(line.laneId, group.dept, layout) : "";
      if (over) shownOver.add(line.laneId);
      const size = `style="--lanes:${Math.max(1, count)}"`;
      names.push(`<span class="gantt-line-name" ${size} title="${esc(line.name)}"><span>${esc(line.no ? line.group : line.name)}</span>${line.no ? `<b>${esc(line.no)}</b>` : ""}</span>${over ? '<span class="gantt-over" aria-hidden="true"></span>' : ""}`);
      tracks.push(`<div class="gantt-line" ${size}>${bars}</div>${over ? `<div class="gantt-over">${over}</div>` : ""}`);
    });
    const name = String(group.label).includes(" · ") ? String(group.label).split(" · ").slice(1).join(" · ") : String(group.label);
    const head = `<div class="gantt-band-head"><span class="gantt-band-code">${esc(group.dept)}</span><span class="gantt-band-name${group.laned ? " sr-only" : ""}">${esc(name)}</span></div>`;
    return `<div class="gantt-row is-band${group.laned ? " is-laned" : ""}" data-gantt-band="${esc(group.dept)}"><div class="gantt-label is-band" title="${esc(`${group.label} · ${group.count} ใบ`)}">${head}${group.laned ? `<div class="gantt-line-names">${names.join("")}</div>` : ""}</div><div class="gantt-track">${tracks.join("")}</div></div>`;
  }
  // edit (เฟส 2 · มุมมองตามแผนก): { pp, depts, plans, queue(dept) } ของผู้ที่แก้คิวได้ · null = อ่านอย่างเดียว
  function rowsHtml(model, layout, labels, isOpen, edit = null) {
    const out = [];
    for (const group of model.groups) {
      // ภาพรวม: แถบไม่พับ (ช่องซ้อนทำให้แถบสั้นอยู่แล้ว)
      if (group.kind === "band") { out.push(bandHtml(group, model, layout, labels)); continue; }
      const open = isOpen(group.id);
      let head = "";
      if (group.kind === "order") {
        const order = group.order;
        const geometry = barGeometry(order.start, order.finish, layout.range, layout.dayPx);
        const orderRow = { orderId: order.id, start: order.start, finish: order.finish, state: group.state, orderLate: order.late === true && group.state !== "done", progress: order.progress, source: "standard", hold: false, stages: [{ itemCode: "", name: "" }] };
        const dueX = whDueX(order, layout);
        const marks = dueX === null ? "" : whDueHtml(order, dueX);
        head = `${ghostHtml({ kind: "order", orderId: order.id, start: order.start, finish: order.finish }, layout)}${geometry ? barItem(orderRow, geometry, model, labels, "order") : ""}${marks}`;
      }
      out.push(`<div class="gantt-row is-group"><div class="gantt-label"><button type="button" class="gantt-toggle" data-gantt-group="${esc(group.id)}" aria-expanded="${open ? "true" : "false"}" title="${esc(group.label)}"><span class="gantt-caret" aria-hidden="true"></span><span class="gantt-label-text">${esc(group.label)}</span><span class="gantt-n">${group.count}</span></button></div><div class="gantt-track">${head}${group.kind === "dept" && !group.lanes ? overHtml(`${group.dept}:all`, group.dept, layout) : ""}</div></div>`);
      if (!open) continue;
      const sections = group.lanes ?? [{ lane: null, rows: group.rows, plain: true }];
      for (const section of sections) {
        if (!section.plain) out.push(laneHeadHtml(section.lane, layout));
        for (const row of section.rows) out.push(rowHtml(row, model, layout, labels, edit));
      }
    }
    return out.join("");
  }
  // หัวแถวของกลุ่มเครื่อง (มุมมองตามแผนก · แผนกที่มีกลุ่มเครื่อง): ชื่อกลุ่ม + จำนวนเครื่อง · ไม่มีแท่ง มีแค่แถบสัปดาห์ที่งานเกินกำลัง
  function laneHeadHtml(lane, layout) {
    const name = lane ? String(lane.name ?? "") : "อื่น ๆ";
    const units = lane && lane.units > 1 ? `${lane.units} เครื่อง` : "";
    const hint = lane && lane.assigned === false ? "งานที่ยังไม่ระบุกลุ่มเครื่อง ทำทีละงาน" : [name, units].filter(Boolean).join(" · ");
    return `<div class="gantt-row is-lane"><div class="gantt-label is-lane" title="${esc(hint)}"><span class="gantt-label-text">${esc(name)}</span>${units ? `<span class="gantt-n">${esc(units)}</span>` : ""}</div><div class="gantt-track">${lane ? overHtml(lane.id, lane.dept, layout) : ""}</div></div>`;
  }
  function rowHtml(row, model, layout, labels, edit) {
    const { main, sub } = rowLabelParts(row, model, labels);
    const two = row.kind !== "agg"; // แถวงาน: รหัสสินค้า (บน) + ใบ · ลูกค้า (ล่าง) · แถวแผนกในมุมมองใบอยู่บรรทัดเดียว
    let text = `<span class="gantt-label-text">${esc(main)}</span>${two && sub ? `<span class="gantt-label-sub">${esc(sub)}</span>` : ""}`;
    // เฟส 2: เครื่องหมาย (ทุกคน) + ปุ่มเลื่อน (ผู้แก้) อยู่ท้ายชื่อแถวของงาน
    const stage = row.kind === "stage" ? row.stages[0] : null;
    const editing = Boolean(edit && stage && edit.depts.includes(stage.dept));
    const moves = editing ? moveState(edit, stage) : { show: false };
    const side = stage ? `${marksHtml(stage, editing)}${movesHtml(stage, moves, [main, sub].filter(Boolean).join(" "))}` : "";
    if (side) text = `<span class="gantt-label-body">${text}</span><span class="gantt-side">${side}</span>`;
    const dragAttrs = moves.show ? ` data-gantt-job="${esc(stage.jobId)}" data-gantt-dept="${esc(stage.dept)}"` : "";
    return `<div class="gantt-row${two ? " is-two" : ""}${moves.show ? " has-move" : ""}"${dragAttrs}><div class="gantt-label${two ? " is-two" : ""}${side ? " has-side" : ""}" title="${esc(rowTitle(row, model, labels))}">${text}</div><div class="gantt-track">${trackHtml(row, layout, model, labels, edit)}</div></div>`;
  }
  const MONTH_LABEL_MIN = 64; // ช่องเดือนแคบกว่านี้ (เศษเดือนต้นช่วง) ไม่ใส่ชื่อ ไม่ให้ชื่อถูกตัดครึ่ง
  const CORNER = Object.freeze({ overview: "แผนก", order: "ใบสั่งผลิต · แผนก", dept: "ลูกค้า · สินค้า" });
  function headHtml(layout) {
    const { months, cells } = headerCells(layout.range, layout.zoom, layout.holidays);
    const corner = CORNER[layout.view] ?? "";
    return `<div class="gantt-head" aria-hidden="true"><div class="gantt-corner">${corner ? `<span class="gantt-corner-text">${esc(corner)}</span>` : ""}</div><div class="gantt-axis"><div class="gantt-months">${months.map((cell) => `<span class="gantt-month" style="left:${px(cell.left)};width:${px(cell.width)}">${cell.width >= MONTH_LABEL_MIN ? `<span class="gantt-month-text">${esc(cell.label)}</span>` : ""}</span>`).join("")}</div><div class="gantt-days">${cells.map((cell) => `<span class="gantt-day${cell.off ? ` is-${cell.off}` : ""}" style="left:${px(cell.left)};width:${px(cell.width)}">${esc(cell.label)}</span>`).join("")}</div></div></div>`;
  }
  function gridHtml(layout) {
    const runs = offRuns(layout.range, layout.holidays).map((run) => `<i class="gantt-off is-${run.kind}" style="left:${px(run.from * layout.dayPx)};width:${px(run.count * layout.dayPx)}"></i>`).join("");
    let weeks = "";
    if (layout.zoom === "week") {
      for (let index = 0; index < layout.range.days; index += 1) if (bangkokParts(layout.range.start + index * DAY).wd === 1) weeks += `<i class="gantt-wk" style="left:${px(index * layout.dayPx)}"></i>`;
    }
    const today = layout.now >= layout.range.start && layout.now <= layout.range.end ? `<i class="gantt-today" style="left:${px(xOf(layout.now, layout.range, layout.dayPx))}" title="วันนี้ ${esc(fmtDate(layout.now))}"></i>` : "";
    return `<div class="gantt-grid" aria-hidden="true">${runs}${weeks}</div>${today ? `<div class="gantt-grid is-top" aria-hidden="true">${today}</div>` : ""}`;
  }
  // options.history = แสดงปุ่มมุมมองประวัติ (มีแผนจากฐานข้อมูลแล้ว) · มุมมองประวัติไม่มีซูม / วันนี้ / ชิปสถานะ และเลือกได้เฉพาะแผนกที่มีคิว
  // options.capacity / capEdit (เฟส 3) = มุมมองกำลังการผลิต / ปุ่มตั้งค่ากลุ่มเครื่อง · มุมมองกำลังการผลิตมีแค่มุมมอง แผนก และปุ่มตั้งค่า
  // options.tools (เฟส 4 M2) = HTML ที่ผ่าน esc แล้วต่อท้ายแถบ (ลองจัดแผน · เก็บแผนตั้งต้น · ส่งออก)
  //   options.lead = ปุ่มที่ต้องเห็นตลอด (เลิกลองจัดแผน ระหว่างลอง) · ไม่ใส่ในเมนูเพิ่มเติม
  // สองแถว: แถวนำทาง (มุมมอง · ซูม · วันนี้ · ค้นหา · เพิ่มเติม) + แถวตัวกรอง (แผนก · ชิปสถานะเลื่อนข้างได้) ให้แผนผังขึ้นในจอแรก
  //   คำสั่งรอง (options.tools) อยู่ในเมนู "เพิ่มเติม" (data-popup ในกรอบเดียวกับปุ่ม · ปิดด้วยกฎกลาง closePopup) · ทุกความกว้าง (เนื้อหากว้างไม่เกิน 1420 px คำสั่งรองไม่พอในแถว)
  const MORE_GLYPH = svg('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>');
  function moreMenuHtml(tools) {
    if (!tools) return "";
    return `<div class="gantt-more"><button type="button" class="btn rf-btn secondary gantt-more-btn" data-gantt-more aria-expanded="false" title="ลองจัดแผน ส่งออก และคำสั่งอื่น">${MORE_GLYPH}<span class="gantt-more-label">เพิ่มเติม</span></button><div class="gantt-tools" data-popup role="group" aria-label="คำสั่งเพิ่มเติม" hidden>${tools}</div></div>`;
  }
  function toolbarHtml(filters, counts, urlFor, labels, options = {}) {
    const tools = `${options.lead ?? ""}${moreMenuHtml(options.tools)}`;
    const group = (name, items, cls = "") => `<div class="gantt-group${cls}" role="group" aria-label="${esc(name)}">${items.join("")}</div>`;
    const seg = (label, active, href) => `<button type="button" class="filter${active ? " active" : ""}" aria-pressed="${active}" data-gantt-go="${esc(href)}">${esc(label)}</button>`;
    const history = filters.view === "history";
    const capacity = filters.view === "capacity";
    // เฟส 3: มุมมองกำลังการผลิตเมื่อโหลดกำลังการผลิตได้ (options.capacity) · ปุ่มตั้งค่าเฉพาะผู้ที่ตั้งค่าได้ (options.capEdit)
    const shownViews = [...(options.boardOnly ? [] : VIEWS.filter((view) => (view.id !== "history" || options.history || history) && (view.id !== "capacity" || options.capacity || capacity))), ...(options.boards || options.boardOnly ? BOARD_VIEWS : [])];
    const defaultView = options.boardOnly ? BOARD_VIEWS[0].id : DEFAULT_VIEW;
    const views = group("มุมมอง", shownViews.map((view) => seg(view.label, filters.view === view.id, urlFor({ gv: view.id === defaultView ? null : view.id, gn: null }))), " gantt-seg gantt-views");
    const zooms = group("ซูม", Object.values(ZOOMS).map((zoom) => seg(zoom.label, filters.zoom === zoom.id, urlFor({ gz: zoom.id === "week" ? "week" : null }))), " gantt-seg gantt-zoom");
    const depts = history || capacity ? queueDepts() : engine().STAGE_DEPTS;
    const deptSelect = `<label class="gantt-field"><span class="sr-only">แผนก</span><select class="select" data-gantt-dept aria-label="แผนก"><option value=""${filters.dept === "" ? " selected" : ""}>ทุกแผนก</option>${depts.map((dept) => `<option value="${esc(dept)}"${filters.dept === dept ? " selected" : ""}>${esc(labels.dept?.[dept] ?? dept)}</option>`).join("")}</select></label>`;
    const what = history ? "ค้นหาใบ งาน ผู้แก้ หรือเหตุผล" : "ค้นหาใบสั่งผลิต ลูกค้า หรือสินค้า";
    const search = `<form class="gantt-search" data-gantt-search role="search" novalidate><label class="sr-only" for="gantt-q">${what}</label><span class="gantt-search-field">${icon("search")}<input class="input" id="gantt-q" type="search" value="${esc(filters.q)}" placeholder="${history ? "ค้นหาใบ งาน ผู้แก้ เหตุผล" : "ลูกค้า เลขใบ สินค้า"}" autocomplete="off" /></span><button class="btn rf-btn secondary" type="submit">${icon("search")}<span class="gantt-search-label">ค้นหา</span></button></form>`;
    const rows = (nav, filter) => `<div class="gantt-toolbar"><div class="gantt-toolbar-row is-nav">${nav}</div><div class="gantt-toolbar-row is-filter">${filter}</div></div>`;
    const alerts = options.alerts ?? "";
    // กระดานสถานะ / ผังสายการผลิต: แถวมุมมอง + ค้นหา (ตัวกรองของมุมมองอยู่ในเนื้อหา modules/factory-board-pages.js)
    if (isBoardView(filters.view)) return rows(`${views}${search}`, "");
    if (history) return rows(`${views}${search}${tools}`, `${deptSelect}${alerts}`);
    if (capacity) return rows(`${views}${tools}`, `${deptSelect}${options.capEdit ? `<button type="button" class="btn rf-btn secondary gantt-cap-open" data-gantt-cap-open aria-haspopup="dialog">${icon("settings")}ตั้งค่ากลุ่มเครื่อง</button>` : ""}${alerts}`);
    // ตัวเลขบนชิปเฉพาะสองเรื่องที่ต้องตาม: ช้า = จำนวนใบ · เสี่ยง = จำนวนแท่ง (คำหน่วยกำกับ ไม่ให้อ่านปนกัน) · ที่เหลืออยู่ใน title · ตัวอย่างขอบแดงเฉพาะชิปช้า (แท่งมีสีขอบแค่ความหมายเดียว)
    const unitOf = (id) => (id === "late" ? "ใบ" : "แท่ง");
    const chipHelp = { late: "ใบที่จะเสร็จหลังกำหนดส่งเข้าคลัง (ขอบแดงบนแผนผัง)", risk: "งานที่เลยกำหนดของแผนก หรืออยู่ในใบที่ช้าแต่ตัวงานเองยังทัน" };
    const chips = STATES.map((id) => `<button type="button" class="filter gantt-chip is-${id}${filters.states.has(id) ? " active" : ""}" aria-pressed="${filters.states.has(id)}" data-gantt-go="${esc(urlFor({ st: toggleStateParam(filters.states, id) }))}" title="${esc(chipHelp[id] ?? `${STATE_LABEL[id]} ${counts[id]} ${unitOf(id)}`)}">${id === "late" ? '<i class="gantt-dot" aria-hidden="true"></i>' : ""}${esc(STATE_LABEL[id])}${id === "late" || id === "risk" ? ` <span class="gantt-count">${counts[id]} ${unitOf(id)}</span>` : ""}</button>`);
    // ภาพรวม: แผนกที่ไม่มีคิวซ่อนไว้ตั้งต้น · ใบช้าที่เหลืองานเฉพาะในแผนกที่ซ่อน (ไม่มีแท่งขอบแดงให้เห็น) บอกบนปุ่ม
    const aux = auxDepts().join(" ");
    const auxLate = Number(options.hidden?.late) || 0;
    const auxButton = filters.view === "overview" && !filters.dept && !filters.short ? `<button type="button" class="btn rf-btn secondary gantt-aux" data-gantt-aux data-gantt-go="${esc(urlFor({ gx: filters.aux ? null : "1" }))}" title="${esc(`${filters.aux ? "ซ่อน" : "แสดง"}แผนกที่ไม่มีคิวเครื่องของตัวเอง`)}" aria-label="${esc(`${filters.aux ? "ซ่อน" : "แสดง"}แผนก ${aux}${auxLate ? ` มีใบช้า ${auxLate} ใบ` : ""}`)}"><span class="gantt-aux-word">${filters.aux ? "ซ่อน" : "แสดง"}</span><span class="gantt-aux-sign">${filters.aux ? "−" : "+"}</span> ${esc(aux)}${auxLate ? ` <span class="gantt-aux-late">มีใบช้า ${auxLate} ใบ</span>` : ""}</button>` : "";
    // เฟส 4 M1: ชิปวัตถุดิบไม่พอ (มีงานที่ขาด หรือกรองอยู่) · กด = แสดงเฉพาะงานเหล่านั้น / กลับมาทุกงาน
    const shortCount = Number(counts.short) || 0;
    const shortChip = shortCount > 0 || filters.short ? `<button type="button" class="filter gantt-chip is-short${filters.short ? " active" : ""}" aria-pressed="${filters.short ? "true" : "false"}" data-gantt-go="${esc(urlFor({ gs: filters.short ? null : "1" }))}" title="${esc(SHORT_HELP)}"><span class="gantt-short-dot" aria-hidden="true">!</span>${esc(SHORT_LABEL)} <span class="gantt-count">${shortCount}<span class="gantt-unit"> งาน</span></span></button>` : "";
    return rows(`${views}${zooms}<button type="button" class="btn rf-btn secondary gantt-today-btn" data-gantt-today title="เลื่อนไปที่วันนี้">วันนี้</button>${search}${tools}`, `${deptSelect}${group("สถานะ", [...chips, shortChip], " gantt-chips")}${auxButton}${options.legend ?? ""}${alerts}`);
  }

  // ---------- สถานะของหน้า (อยู่ได้ข้ามการวาดใหม่ของเส้นทางเดียวกัน) ----------
  // picked = แท่งงานที่แตะเลือกไว้ { view: "มุมมอง|แผนก", id } (เปลี่ยนมุมมอง / แผนก = เลิกเลือก) · null = ไม่มี
  const memory = { key: "", at: 0, anchorMs: null, top: 0, groups: new Map(), picked: null };
  const MEMORY_TTL = 30 * 60000;
  function recall(key, now) {
    if (memory.key !== key || now - memory.at > MEMORY_TTL) { memory.key = key; memory.anchorMs = null; memory.top = 0; memory.groups = new Map(); memory.picked = null; }
    memory.at = now;
    return memory;
  }

  // ---------- ข้อมูลที่โหลดทีหลัง (วันหยุด · เวลามาตรฐานของ RB) ----------
  function routeKeyNow() { try { return typeof currentRoute === "function" ? currentRoute().path : ""; } catch { return ""; } }
  function repaintIfStill(key) {
    try {
      if (typeof renderRoute !== "function" || routeKeyNow() !== key) return;
      if (typeof document !== "undefined" && document.querySelector?.("[data-gantt-ui] [data-popup]:not([hidden])")) return; // กำลังดูรายละเอียดอยู่ ไม่วาดทับ
      // เฟส 4 M1: หน้าฝ่ายขายก็มาถึงที่นี่ (orderForecast) · ฟอร์มที่พิมพ์ค้างหรือ dialog ที่เปิดอยู่ไม่ถูกวาดทับ (กติกาเดียวกับ repaint ของ factory-kit) วันคาดการณ์ใหม่แสดงเมื่อหน้าวาดครั้งถัดไป
      if (root.MNP_BOM?.isEditing?.()) return;
      if (typeof document !== "undefined" && document.querySelector?.("dialog[open]")) return;
      renderRoute();
    } catch { /* ออกจากหน้าแล้ว */ }
  }
  // วันหยุด: โหลดครั้งเดียว (ตัวโหลดจำไว้) · วาดใหม่เมื่อโหลดแล้วได้วันหยุดที่ต่างจากที่ใช้ตอนวาด
  const HOLIDAY_RETRY_MS = 60000;
  let holidayRetry = null;
  function holidaysNow(routeKey) {
    const W = root.MNP_WORKING_TIME;
    if (!W?.holidays) return new Set();
    const used = W.holidays();
    const usedSize = used.size;
    const wasLoaded = holidaysReadyNow();
    if (typeof W.loadHolidays === "function") {
      const client = typeof sb !== "undefined" ? sb : null;
      // วาดใหม่เมื่อชุดวันหยุดเปลี่ยน หรือเพิ่งโหลดเสร็จครั้งแรก (ตารางว่างก็ต้องวาดใหม่ให้ส่งสถานะแจ้งเตือนได้)
      // โหลดไม่สำเร็จ = ลองใหม่หนึ่งครั้งหลัง HOLIDAY_RETRY_MS แล้ววาดใหม่ถ้าสำเร็จ (ไม่เช่นนั้นหน้าที่ไม่มีใครแตะจะไม่ส่งสถานะแจ้งเตือนเลย)
      Promise.resolve(W.loadHolidays(client)).then((set) => {
        if ((set?.size ?? 0) !== usedSize || (!wasLoaded && holidaysReadyNow())) repaintIfStill(routeKey);
        else if (!holidaysReadyNow() && !holidayRetry && typeof setTimeout === "function") {
          holidayRetry = setTimeout(() => {
            holidayRetry = null;
            Promise.resolve(W.loadHolidays(client)).then(() => { if (holidaysReadyNow()) repaintIfStill(routeKey); }, () => {});
          }, HOLIDAY_RETRY_MS);
        }
      }, () => {});
    }
    return used;
  }
  // เวลามาตรฐานของ RB: สูตรยาง (ผู้เห็นต้นทุน) + เวลามาตรฐาน (ผู้เห็นต้นทุนและแผนก RB) · ต้องได้ทั้งสองถึงจะคำนวณ RB ได้ · อ่านไม่ได้ / ยังไม่โหลด = null (งาน RB ใช้เวลาสำรอง)
  function costInputs(needRb, routeKey) {
    const D = root.MNP_COST_DATA;
    if (!D || !needRb) return { recipes: null, standards: null };
    try {
      if (D.needsLabour()) D.loadLabour().then(() => repaintIfStill(routeKey), () => {});
      if (D.needsCost()) D.loadCost().then(() => repaintIfStill(routeKey), () => {});
      const labour = D.labour();
      const cost = D.cost();
      if (labour.status === "ready" && cost.status === "ready" && cost.data) return { recipes: cost.data.recipes, standards: labour.standards };
    } catch { /* ไม่มีสิทธิ์ / ยังไม่พร้อม */ }
    return { recipes: null, standards: null };
  }

  // เฟส 2: แผนที่จัดไว้ + นาทีต่อ kg ของ RB จาก modules/gantt-data.js (โหลดครั้งแรกแล้ววาดใหม่) · ไม่มีไฟล์ / ฐานข้อมูลยังไม่มี RPC = status ไม่ใช่ ready (แบบเฟส 1)
  function planInputs(routeKey) {
    const D = root.MNP_GANTT_DATA;
    const none = { status: "none", data: null, rates: null, ratesStatus: "none" };
    if (!D?.plan) return none;
    try {
      if (D.needsPlan()) D.loadPlan().then(() => repaintIfStill(routeKey), () => {});
      if (D.needsRates()) D.loadRates().then(() => repaintIfStill(routeKey), () => {});
      const plan = D.plan();
      const rates = D.rates();
      return { status: plan.status, at: plan.status === "ready" ? plan.at : 0, data: plan.status === "ready" ? plan.data : null, rates: rates.status === "ready" ? rates.data : null, ratesStatus: rates.status };
    } catch { return none; }
  }
  // เฟส 3: กำลังการผลิต (app_gantt_capacity) จาก modules/gantt-data.js (โหลดครั้งแรกแล้ววาดใหม่) · ไม่มีไฟล์ / ฐานข้อมูลยังไม่มี RPC = data null (แบบเฟส 2)
  function capacityInputs(routeKey) {
    const D = root.MNP_GANTT_DATA;
    const none = { status: "none", data: null };
    if (typeof D?.capacity !== "function") return none;
    try {
      if (D.needsCapacity()) D.loadCapacity().then(() => repaintIfStill(routeKey), () => {});
      const state = D.capacity();
      return { status: state.status, data: state.status === "ready" ? state.data : null };
    } catch { return none; }
  }
  // งานค้าง (20270220010000): ค่าตั้งต้น + วันพักยาง (app_gantt_settings) · เวลาจริงของ RB / SR / QA (app_gantt_actuals) · ข้อมูลคาดการณ์ของฝ่ายขาย (app_gantt_forecast_inputs)
  //   โหลดครั้งแรกแล้ววาดใหม่ · ไม่มีไฟล์ / ฐานข้อมูลยังไม่มี RPC / ไม่มีสิทธิ์ = data null (เครื่องคำนวณใช้ค่าคงที่และทางเดิม ไม่มีข้อความเตือน)
  function leftoverInputs(routeKey, key) {
    const D = root.MNP_GANTT_DATA;
    const names = { settings: ["settings", "needsSettings", "loadSettings"], actuals: ["actuals", "needsActuals", "loadActuals"], forecast: ["forecastInputs", "needsForecastInputs", "loadForecastInputs"] }[key];
    const none = { status: "none", data: null };
    if (!names || typeof D?.[names[0]] !== "function") return none;
    try {
      if (D[names[1]]()) D[names[2]]().then(() => repaintIfStill(routeKey), () => {});
      const state = D[names[0]]();
      return { status: state.status, data: state.status === "ready" ? state.data : null };
    } catch { return none; }
  }
  let lastBehindReload = 0;
  // แผนเปลี่ยนระหว่างนี้ (GANTT_STALE): ให้ store ของ BOM (และ RubberFlow ถ้าโหลดอยู่) ดึงส่วนต่างล่าสุด แล้ววาดใหม่ · ข้อมูลงานในหน้าตามทันคิวใหม่ที่โหลดมา
  function catchUpStores(routeKey) {
    const stores = [root.MNP_BOM?.store, root.MNP_RUBBERFLOW?.store].filter((store) => {
      try { return Boolean(store?.isRemote?.()) && store.status?.() === "ready" && typeof store.catchUp === "function"; } catch { return false; }
    });
    if (!stores.length) return;
    Promise.allSettled(stores.map((store) => Promise.resolve().then(() => store.catchUp()))).then(() => repaintIfStill(routeKey));
  }
  const toast = (message, kind) => { try { if (typeof showToast === "function") showToast(message, kind); } catch { /* ไม่มีที่แสดง */ } };

  // ---------- เฟส 4 M1: แหล่งของวัตถุดิบ (คำเตือนวัตถุดิบไม่พอ · ไม่เลื่อนวัน) ----------
  // ชิ้นส่วนซื้อ: ความต้องการ = engine.partNeeds (งาน ST kind PURCHASED: qtyPlanned − qtyDone) · ของในมือ = data.stock[].qty ของ BOM (ไม่นับใบสั่งซื้อ)
  //   ไม่มีรายการสต็อกเลย (อ่านไม่ได้ / ยังไม่มีข้อมูล) = ไม่มีแหล่งนี้
  function partSource(result, data) {
    const stock = arrayOf(data?.stock);
    if (!stock.length) return null;
    return { kind: "part", onHand: stock.map((row) => ({ code: String(row?.itemCode ?? ""), qty: num(row?.qty) })), needs: engine().partNeeds(result) };
  }
  // สารเคมีของงาน RB (rf = ข้อมูลของ RubberFlow ที่โหลดแล้ว { data, remote } · rfRules = modules/rubberflow-rules.js) · ไม่มีข้อมูล / ไม่มีล็อต = ไม่มีแหล่งนี้
  //   ของในมือ = ล็อตที่ไม่กักกัน ไม่หมดอายุ ของคลัง ST + คลัง RB − ที่ใบเบิกกำลังชั่งจองไว้ (กติกาเดียวกับ chemicalNeeds · ไม่นับใบสั่งซื้อ)
  //   ความต้องการต่องาน = ส่วนที่ยังไม่ได้เบิกของ WO ที่ผูกงานนั้น (chemicalNeeds ของ WO เดียว: ชั่ง / เบิกแล้วไม่นับซ้ำ)
  //     งานที่ยังไม่มี WO = WO ชั่วคราวจากสูตรที่อนุมัติของสูตรยางบนเส้นยาง × helpers.rbJobKg เผื่อ 5% (เหมือนหน้าเคมีของใบร่าง) · คำนวณไม่ได้ = ไม่นับ
  //     งานที่ผูก WO ที่หาไม่พบ = ไม่เดา · WO อื่นที่ยังเปิดและไม่ผูกงานในตาราง = ความต้องการที่ได้ของก่อน (materialShortages)
  function chemicalSource({ result, data, helpers, rf, rfRules, now }) {
    const rfData = rf?.data;
    if (!rfData || typeof rfRules?.chemicalNeeds !== "function" || !arrayOf(rfData.materialLots).length) return null;
    const remote = rf.remote !== false;
    const lotKg = typeof rfRules.lotKg === "function" ? rfRules.lotKg : (lot, store) => num(store === "RB" ? lot?.rbKg : lot?.qtyKg);
    const onHand = new Map();
    const add = (code, kg) => { if (code) onHand.set(code, (onHand.get(code) ?? 0) + kg); };
    for (const lot of arrayOf(rfData.materialLots)) add(String(lot?.materialCode ?? ""), lot?.status !== "hold" && lot?.expiry > now ? lotKg(lot, "ST") + lotKg(lot, "RB") : 0);
    for (const requisition of arrayOf(rfData.requisitions)) {
      if (requisition?.status !== "weighing") continue;
      for (const line of arrayOf(requisition.lines)) if (!remote || line?.actualKg === null || line?.actualKg === undefined) add(String(line?.materialCode ?? ""), -num(line?.targetKg));
    }
    const names = new Map(arrayOf(rfData.materials).map((row) => [String(row?.code ?? ""), String(row?.name ?? "")]));
    const recipes = arrayOf(rfData.recipes);
    const requisitionsOf = new Map();
    for (const requisition of arrayOf(rfData.requisitions)) {
      const key = String(requisition?.orderId ?? "");
      if (!requisitionsOf.has(key)) requisitionsOf.set(key, []);
      requisitionsOf.get(key).push(requisition);
    }
    const needsOf = (wo, jobId) => {
      try {
        const out = rfRules.chemicalNeeds({ orders: [wo], recipes, requisitions: requisitionsOf.get(String(wo.id)) ?? [], materialLots: [], purchaseOrders: [], materials: [] }, [wo.id], now, { remote });
        return arrayOf(out?.rows).map((row) => ({ jobId, code: String(row.materialCode ?? ""), name: names.get(String(row.materialCode ?? "")) ?? "", uom: "kg", qty: num(row.needKg) }));
      } catch { return []; }
    };
    const wos = arrayOf(rfData.orders);
    const jobsById = new Map(arrayOf(data?.jobs).map((job) => [String(job?.id), job]));
    const itemsByCode = new Map(arrayOf(data?.items).map((item) => [item?.code, item]));
    const compounds = new Map(arrayOf(data?.compounds).map((row) => [row?.code, row]));
    const needs = [];
    const used = new Set();
    for (const stage of arrayOf(result?.stages)) {
      if (!stage || stage.synthetic || stage.done || stage.dept !== "RB") continue;
      const job = jobsById.get(String(stage.jobId));
      if (!job) continue;
      const woId = job.externalRef?.woId;
      if (woId) {
        const wo = wos.find((row) => row?.id === woId && row?.sourceJobId === job.id);
        if (wo) { used.add(wo.id); needs.push(...needsOf(wo, stage.jobId)); }
        continue;
      }
      const item = itemsByCode.get(job.itemCode);
      const compound = item?.rubber?.compound ? compounds.get(item.rubber.compound) : null;
      const recipe = compound?.recipeId && typeof rfRules.currentRecipe === "function" ? rfRules.currentRecipe(recipes, compound.recipeId) : null;
      const qty = Math.max(0, num(job.qtyPlanned) - num(job.qtyDone));
      if (!recipe || recipe.status !== "approved" || !(qty > 0) || typeof helpers?.rbJobKg !== "function") continue;
      let kg = 0;
      // rbJobKg คิดจากจำนวนที่ยังเหลือ (qtyPlanned − qtyDone) เอง
      try { kg = num(helpers.rbJobKg(job, item, { scrapPct: 5, bom: helpers.approvedBomOf?.(data, item.code) ?? null })); } catch { kg = 0; }
      if (kg > 0) needs.push(...needsOf({ id: `GANTT:${job.id}`, status: "planned", recipeId: recipe.id, recipeRevision: recipe.revision, targetQty: qty, targetKg: kg, uom: job.uom }, stage.jobId));
    }
    const open = Array.isArray(rfRules.OPEN_ORDER) ? rfRules.OPEN_ORDER : ["planned", "released", "in_progress", "on_hold"];
    for (const wo of wos) if (wo && !used.has(wo.id) && open.includes(wo.status)) needs.push(...needsOf(wo, null));
    return { kind: "chemical", onHand: [...onHand].map(([code, qty]) => ({ code, qty })), needs };
  }
  // แหล่งทั้งหมดของหน้า → { [stage.id]: [...] } (engine.materialShortages) · แหล่งที่ไม่มีข้อมูลถูกข้าม
  function shortageSources({ result, data, helpers = null, rf = null, rfRules = null, now = Date.now() }) {
    return [partSource(result, data), chemicalSource({ result, data, helpers, rf, rfRules, now })].filter(Boolean);
  }
  // ข้อมูลของ RubberFlow สำหรับเคมี: ผ่าน ctx.rubberflow() ของ BOM (ผู้ที่ใช้ RubberFlow ได้เท่านั้น) หรือโมดูล RubberFlow เอง · ยังไม่โหลด = สั่งโหลดครั้งเดียวแล้ววาดใหม่
  //   wanted = มีงาน RB ที่ยังไม่เสร็จ · ไม่มีสิทธิ์ / โหลดไม่สำเร็จ = null (ไม่มีเครื่องหมายเคมี)
  let rfWaking = false;
  function rubberflowInputs(ctx, routeKey, wanted) {
    if (!wanted) return null;
    let rf = null;
    try { rf = typeof ctx?.rubberflow === "function" ? ctx.rubberflow() : root.MNP_RUBBERFLOW ?? null; } catch { rf = null; }
    const store = rf?.store;
    if (!store || typeof store.data !== "function") return null;
    try {
      const remote = Boolean(store.isRemote?.());
      if (remote && store.status?.() !== "ready") {
        if (store.status?.() === "idle" && !rfWaking && typeof store.ensureLoaded === "function") {
          rfWaking = true;
          const done = () => { rfWaking = false; repaintIfStill(routeKey); };
          Promise.resolve(store.ensureLoaded()).then(done, done);
        }
        return null;
      }
      return { data: store.data(), remote };
    } catch { return null; }
  }

  // ---------- เฟส 4 M3: แจ้งเตือนของแผนผลิต ----------
  const ALERT_WEEKS = 4; // เกินกำลัง = 4 สัปดาห์นับจากสัปดาห์นี้ (เท่าคอขวดของมุมมองกำลังการผลิต)
  // ชุดสถานะที่ส่งได้ หรือ null (ข้อมูลไม่ครบเท่าที่คนอื่นเห็น = แผนต่างจากคนอื่น ส่งไปจะทำให้สถานะกระพริบ)
  //   แผน (คิวจากฐานข้อมูล) + กำลังการผลิต พร้อม · แผนตามทันงานในหน้า · มีงาน RB ค้างต้องมีนาทีต่อ kg · ไม่มีงานค้างที่อ่านเวลามาตรฐานไม่ได้ (no-access)
  //   shortages / shortageKinds = ผลและชนิดของแหล่งที่คำนวณในการวาดนี้ (null = ไม่ส่งวัตถุดิบไม่พอ)
  //   holidaysReady = วันหยุดบริษัทโหลดแล้ว (ก่อนโหลด "3 วันทำงาน" และวันเสร็จนับวันหยุดเป็นวันทำงาน = สถานะต่างจากรอบถัดไป → เลยกำหนด / ทันกำหนดสลับไปมา)
  function alertSyncState({ result, input, planInfo, capInfo, shortages = null, shortageKinds = [], holidays = new Set(), holidaysReady = true, now = Date.now() }) {
    if (!holidaysReady) return null;
    if (planInfo?.status !== "ready" || !planInfo.data?.queues || capInfo?.status !== "ready" || !capInfo.data || !result || result.planBehind) return null;
    const open = arrayOf(result.stages).filter((stage) => stage && !stage.synthetic && !stage.done);
    if (open.some((stage) => stage.dept === "RB") && !planInfo.rates) return null;
    if (open.some((stage) => stage.source === "fallback" && stage.reason === "no-access")) return null;
    let load = null;
    try { load = engine().capacityLoad(result, input, { weeks: ALERT_WEEKS }); } catch { load = null; }
    return engine().alertState(result, { now, holidays, shortages, shortageKinds: shortages ? shortageKinds : [], load });
  }
  // วันหยุดบริษัทโหลดแล้วหรือยัง (working-time.js ไม่มีตัวบอก = ถือว่าพร้อม)
  function holidaysReadyNow() {
    const W = root.MNP_WORKING_TIME;
    return typeof W?.holidaysLoaded === "function" ? W.holidaysLoaded() === true : true;
  }
  // ส่งสถานะ (ไม่รอผล) · วาดใหม่เฉพาะเมื่อรายการแจ้งเตือนของผู้ใช้เปลี่ยน (changed) ไม่เช่นนั้นวาด → ส่ง → วาด วนไม่จบ
  function syncAlertState(args, routeKey) {
    const D = root.MNP_GANTT_DATA;
    if (typeof D?.syncAlerts !== "function") return;
    let state = null;
    try { state = alertSyncState({ ...args, holidaysReady: holidaysReadyNow() }); } catch { state = null; }
    if (!state) return;
    const listener = () => repaintIfStill(routeKey);
    D.syncAlerts(state, { listener }).then((done) => { if (done?.changed) repaintIfStill(routeKey); }, () => {});
  }
  // รายการแจ้งเตือนของผู้ใช้ (app_gantt_alerts · โหลดครั้งแรกแล้ววาดใหม่) · ไม่มีไฟล์ / ฐานข้อมูลยังไม่มี RPC = null
  function alertsInputs(routeKey) {
    const D = root.MNP_GANTT_DATA;
    if (typeof D?.alerts !== "function") return null;
    try {
      if (D.needsAlerts()) D.loadAlerts().then(() => repaintIfStill(routeKey), () => {});
      const state = D.alerts();
      return state.status === "ready" ? state.data : null;
    } catch { return null; }
  }
  // ป้ายและสีของชนิด (สีเดียวกับชิปสถานะของแผนผลิต: ช้า = danger · ทัน = success · เสี่ยง = warning · ขาดวัตถุดิบ = danger-strong · อื่น ๆ = primary)
  const ALERT_LABEL = Object.freeze({ late: "เลยกำหนด", on_time: "ทันกำหนด", shortage: "วัตถุดิบไม่พอ", overload: "เกินกำลัง", queue: "ย้ายคิว", urgent: "งานด่วน", summary: "สรุป 08:30" });
  const ALERT_TONE = Object.freeze({ late: "late", on_time: "done", shortage: "short", overload: "risk", queue: "progress", urgent: "late", summary: "progress" });
  const ALERTS_HELP = "สิ่งที่บัญชีทดสอบนี้จะได้รับเมื่อเปิดใช้จริง (กระดิ่งและ push ทันที · อีเมลเฉพาะสรุป 08:30) · โหมดทดสอบไม่ส่งถึงพนักงานจริง";
  // กล่องพับของโหมดทดสอบ (<details> ไม่ใช่ popup) · ไม่ใช่โหมดทดสอบ / ไม่มีรายการ = "" · เปิดค้างไว้ข้ามการวาดใหม่ (alertsOpen · bindControls จำค่า)
  let alertsOpen = false;
  function alertsPanelHtml(data) {
    const alerts = arrayOf(data?.alerts).filter((alert) => alert && alert.title);
    if (data?.test !== true || !alerts.length) return "";
    return alertsBoxHtml(alerts, { open: alertsOpen, compact: true });
  }
  // ---------- สัญลักษณ์ของแผนผัง (ปุ่ม + data-popup · ปิดด้วยกฎกลาง closePopup) ----------
  // แต่ละเครื่องหมายอธิบายครั้งเดียว · แสดงเฉพาะที่มีโอกาสเห็นในมุมมอง / ข้อมูลตอนนี้ · ภาพย่อใช้ CSS เดียวกับเครื่องหมายจริง
  //   ภาพย่อชัดในตัว (◆ ! วันนี้ วันหยุด) = บอกแค่ความหมาย · ภาพย่อเป็นแท่งทั้งแท่ง = บอกว่าส่วนไหนของแท่ง แล้วตามด้วยความหมาย
  //   สีแดงบนแผนผัง = ใบที่จะช้ากว่ากำหนดส่งเข้าคลังเท่านั้น (รอคิว งานเกินกำลัง เส้นกำหนด วันหยุด ใช้สีอื่น) · ไม่มีรายชื่อลูกค้า (ชื่ออยู่บนแท่ง / ชื่อแถว)
  //   ภาพย่อของเครื่องหมายบนแท่งใช้สีพื้นลูกค้าสีเดียว (KEY_CUST) ให้เห็นว่าเครื่องหมายอยู่บนสีลูกค้าใดก็ได้
  const KEY_BAR = (cls, inner = "") => `<span class="gantt-bar ${cls}">${inner}</span>`;
  const KEY_CUST = "is-cust-6"; // ม่วงกล้วยไม้: ไม่ใกล้สีสถานะใด (ขอบกับพื้นแยกกันชัดในภาพย่อ)
  const KEY_CUSTOMERS = ["is-cust-1", "is-cust-2", "is-cust-0"]; // เขียวมะนาวอ่อน ฟ้า ชมพู: สามสีที่ต่างกันมาก
  const LEGEND_ITEMS = Object.freeze([
    { id: "customer", text: "สีพื้น = ลูกค้า (ชื่ออยู่บนแท่งหรือข้างแท่ง)", draw: () => KEY_CUSTOMERS.map((cls) => `<span class="gantt-key-mini">${KEY_BAR(`is-todo ${cls}`)}</span>`).join("") },
    { id: "customer-side", text: "สีพื้น = ลูกค้า (ชื่ออยู่ในคอลัมน์ซ้าย)", draw: () => KEY_CUSTOMERS.map((cls) => `<span class="gantt-key-mini">${KEY_BAR(`is-todo ${cls}`)}</span>`).join("") },
    { id: "nocust", text: "สีเทา = ใบไม่ระบุลูกค้า", draw: () => KEY_BAR("is-todo is-cust-none") },
    { id: "late", text: "ขอบแดง = ใบที่จะช้ากว่ากำหนดส่งเข้าคลัง", draw: () => KEY_BAR(`is-todo is-order-late ${KEY_CUST}`) },
    { id: "estimate", text: "ขอบเส้นประ = ประมาณจากค่าตั้งต้น", draw: () => KEY_BAR(`is-progress is-fallback ${KEY_CUST}`) },
    { id: "done", text: "ต้นแท่งสีเข้ม = ทำไปแล้ว", draw: () => KEY_BAR(`is-progress ${KEY_CUST}`, '<span class="gantt-fill" style="width:45%"></span>') },
    { id: "over", text: "แถบน้ำตาล = สัปดาห์ที่งานเกินกำลัง (8 สัปดาห์ข้างหน้า)", draw: () => '<span class="gantt-over-wk"></span>' },
    { id: "span", text: "แถบบางบนหัวใบ = ช่วงของทั้งใบ", draw: () => KEY_BAR(`is-span is-todo ${KEY_CUST}`) },
    { id: "whdue", text: "กำหนดส่งเข้าคลัง", draw: () => '<span class="gantt-whdue">◆</span>' },
    { id: "deptdue", text: "กำหนดเสร็จของแผนก", draw: () => '<span class="gantt-due"></span>' },
    { id: "short", text: "วัตถุดิบไม่พอ", draw: () => '<span class="gantt-short">!</span>' },
    { id: "rest", text: "พักยาง", draw: () => '<span class="gantt-rest"></span>' },
    { id: "actual", text: "เส้นใต้แท่ง = ทำจริง", draw: () => `${KEY_BAR(`is-progress ${KEY_CUST}`)}<span class="gantt-actual"></span>` },
    { id: "hold", text: "เส้นจุดนอกขอบ = พักงาน", draw: () => KEY_BAR(`is-todo is-hold ${KEY_CUST}`) },
    { id: "manual", text: `วงเล็บท้ายแท่ง = ${MANUAL_NOTE} (แทนเวลาที่คำนวณ)`, draw: () => `${KEY_BAR(`is-todo ${KEY_CUST}`)}<span class="gantt-manual"></span>` },
    { id: "ghost", text: "กรอบจาง = แผนก่อนลองจัด", draw: () => '<span class="gantt-ghost"></span>' },
    { id: "cut", text: "ปลายแท่งจาง ไม่มีขอบ = เริ่มก่อน / ต่อหลังส่วนที่เห็น", draw: () => KEY_BAR(`is-progress is-cut-start ${KEY_CUST}`) },
    { id: "today", text: "วันนี้", draw: () => '<i class="gantt-today"></i>' },
    // เครื่องหมายท้ายชื่อแถวของงาน (มุมมองตามแผนก · marksHtml)
    { id: "urgent", text: "งานด่วน", draw: () => `<span class="gantt-mark is-urgent">${icon("flag") || "!"}</span>` },
    { id: "locked", text: "ฝ่ายวางแผนล็อกตำแหน่ง", draw: () => `<span class="gantt-mark is-locked">${icon("lock") || "L"}</span>` },
    { id: "snb", text: "เริ่มได้ไม่ก่อนวันที่กำหนด", draw: () => `<span class="gantt-mark is-snb">${icon("clock") || "T"}</span>` },
    { id: "started", text: "เริ่มแล้ว ย้ายไม่ได้", draw: () => `<span class="gantt-mark is-started">${icon("cycle") || "&gt;"}</span>` },
    { id: "off", text: "วันอาทิตย์", draw: () => '<span class="gantt-off is-sun"></span>' },
    { id: "hol", text: "วันหยุดบริษัท", draw: () => '<span class="gantt-off is-hol"></span>' },
  ]);
  // เครื่องหมายที่มีโอกาสเห็นในมุมมองนี้ (จากแถวของโมเดล ไม่วัด DOM)
  //   visibleFrom = วันแรกที่เห็นตอนเปิด (แท่งที่เริ่มก่อนหน้านั้นมีรอยตัดที่ขอบคอลัมน์ชื่อ)
  //   edit = สิทธิ์แก้ของมุมมองตามแผนก (เครื่องหมาย "เริ่มแล้ว ย้ายไม่ได้" มีเฉพาะผู้แก้) · เครื่องหมายท้ายชื่อแถวมาจาก marksHtml ตัวเดียวกับแถว
  function legendMarks(model, { view, range, holidays, trial = false, now = Date.now(), visibleFrom = null, edit = null, over = null } = {}) {
    const rows = arrayOf(model?.groups).flatMap((group) => arrayOf(group.rows));
    // สีพื้น = ลูกค้า: ภาพรวมมีชื่อบน / ข้างแท่ง · มุมมองใบและแผนกมีชื่อในคอลัมน์ซ้าย (แท่งไม่มีชื่อลูกค้า)
    const marks = new Set([view === "overview" ? "customer" : "customer-side"]);
    const any = (test) => rows.some(test);
    if (any((row) => customerTone(model.orderById?.get(row.orderId), model.customerTones) === null)) marks.add("nocust");
    if (any((row) => row.orderLate)) marks.add("late");
    if (over instanceof Map && over.size && view !== "order") marks.add("over");
    if (any((row) => row.kind === "stage" && num(row.progress) > 0 && row.state !== "todo")) marks.add("done");
    if (any((row) => row.source === "fallback")) marks.add("estimate");
    if (view === "order") marks.add("span");
    if (view === "order" ? arrayOf(model?.groups).some((group) => Number.isFinite(group.order?.whDue)) : view === "overview" && arrayOf(model?.groups).some((group) => group.dept === "WH" && group.rows.some((row) => Number.isFinite(model.orderById?.get(row.orderId)?.whDue)))) marks.add("whdue");
    if (view === "dept" && any((row) => row.kind === "stage" && Number.isFinite(row.dueAt))) marks.add("deptdue");
    if (any((row) => row.short?.length)) marks.add("short");
    if (any((row) => Number.isFinite(row.restStart) && Number.isFinite(row.restEnd))) marks.add("rest");
    if (any((row) => Number.isFinite(row.actualStart))) marks.add("actual");
    if (any((row) => row.hold)) marks.add("hold");
    if (any((row) => row.kind === "stage" && row.source === "manual")) marks.add("manual");
    if (trial) marks.add("ghost");
    for (const row of rows) {
      const stage = row.kind === "stage" ? row.stages?.[0] : null;
      const html = stage ? marksHtml(stage, Boolean(edit && edit.depts?.includes(stage.dept))) : "";
      for (const id of ["urgent", "locked", "snb", "started"]) if (html.includes(`gantt-mark is-${id}"`)) marks.add(id);
    }
    const from = Number.isFinite(visibleFrom) ? Math.max(visibleFrom, range?.start ?? visibleFrom) : range?.start;
    if (range && any((row) => row.start < from || row.finish > range.end)) marks.add("cut");
    if (range && now >= range.start && now <= range.end) marks.add("today");
    if (range) {
      const runs = offRuns(range, holidays instanceof Set ? holidays : new Set(arrayOf(holidays)));
      if (runs.some((run) => run.kind === "sun")) marks.add("off");
      if (runs.some((run) => run.kind === "hol")) marks.add("hol");
    }
    return LEGEND_ITEMS.filter((item) => marks.has(item.id)).map((item) => item.id);
  }
  const INFO = svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.5h.01"/>');
  function legendHtml(ids) {
    const items = LEGEND_ITEMS.filter((item) => arrayOf(ids).includes(item.id));
    if (!items.length) return "";
    const list = items.map((item) => `<li class="gantt-legend-item" data-key="${esc(item.id)}"><span class="gantt-key is-${esc(item.id)}" aria-hidden="true">${item.draw()}</span><span class="gantt-legend-text">${esc(item.text)}</span></li>`).join("");
    return `<div class="gantt-legend-wrap"><button type="button" class="btn rf-btn secondary gantt-legend-btn" data-gantt-legend aria-expanded="false" aria-label="สัญลักษณ์บนแผนผัง" title="ความหมายของสีและเครื่องหมายบนแผนผัง">${INFO}<span class="gantt-legend-label">สัญลักษณ์</span></button><div class="gantt-legend" data-popup role="group" aria-label="สัญลักษณ์บนแผนผัง" hidden><ul class="gantt-legend-list">${list}</ul></div></div>`;
  }
  const BELL = svg('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>');
  // กล่องพับของรายการ (ใช้ร่วมกับหน้าฝ่ายขาย) · hook = แอตทริบิวต์ที่ผู้ผูกใช้หา (ค่าคงที่ในโค้ด ไม่ใช่ข้อมูล) · hrefOf(alert) = ลิงก์ของหัวข้อ (null = ไม่มีลิงก์)
  function alertsBoxHtml(alerts, { open = false, hook = "data-gantt-alerts", hrefOf = null, compact = false } = {}) {
    const items = alerts.map((alert) => {
      const when = Number.isFinite(alert.at) ? `<time class="gantt-alert-at" datetime="${esc(new Date(alert.at).toISOString())}">${esc(fmtDateTime(alert.at))}</time>` : "";
      const body = alert.body && alert.body !== alert.title ? `<span>${esc(alert.body)}</span>` : "";
      const href = typeof hrefOf === "function" ? hrefOf(alert) : null;
      const title = href ? `<a href="${esc(href)}">${esc(alert.title)}</a>` : esc(alert.title);
      return `<li class="gantt-alert"><span class="gantt-alert-kind is-${esc(ALERT_TONE[alert.kind] ?? "todo")}"><span class="gantt-dot" aria-hidden="true"></span>${esc(ALERT_LABEL[alert.kind] ?? "แจ้งเตือน")}</span><div class="gantt-alert-text"><strong>${title}</strong>${body}</div>${when}</li>`;
    }).join("");
    const summary = compact
      ? `<summary title="${esc(ALERTS_HELP)}" aria-label="${esc(`แจ้งเตือน ${alerts.length} รายการ · การแจ้งเตือนแผนผลิต (โหมดทดสอบ)`)}">${BELL}<span class="gantt-alerts-word">แจ้งเตือน</span> <span class="gantt-count">${esc(alerts.length)}</span></summary>`
      : `<summary title="${esc(ALERTS_HELP)}">การแจ้งเตือนแผนผลิต (โหมดทดสอบ) <span class="gantt-count">${esc(alerts.length)}</span></summary>`;
    return `<details class="gantt-alerts${compact ? " is-compact" : ""}" ${hook}${open ? " open" : ""}>${summary}<ol class="gantt-alerts-list">${items}</ol></details>`;
  }

  // ---------- เฟส 4 M3.1: แจ้งเตือนของแผนผลิตบนหน้าฝ่ายขาย (modules/sa-pages.js · 20270131010000) ----------
  // ฝ่ายขายเปิดหน้าแผนผลิตไม่ได้: ฐานข้อมูลตั้งลิงก์ (url) ต่อผู้รับ · ฝ่ายขาย = '/sa/order/<เลขใบ>' (ใบเลยกำหนด / กลับมาทันกำหนด) หรือ '/sa/orders' (สรุป 08:30) · คนอื่น = '/pp/gantt'
  //   โหมดจริง: app_gantt_alerts คืน [] (แจ้งเตือนจริงอยู่ในกระดิ่ง ลิงก์เดียวกัน) จึงไม่มีชิปและกล่อง · ฐานเก่าไม่มี url = ไม่มีชิป
  const SA_ORDER_PATH = "/sa/order/";
  const SA_ORDERS_PATH = "/sa/orders";
  const alertOrderOf = (url) => (typeof url === "string" && url.startsWith(SA_ORDER_PATH) && url.length > SA_ORDER_PATH.length ? url.slice(SA_ORDER_PATH.length) : null);
  const isSaAlert = (alert) => Boolean(alertOrderOf(alert?.url)) || alert?.url === SA_ORDERS_PATH;
  // { test, alerts: รายการที่ลิงก์ไปหน้าฝ่ายขาย (ใหม่สุดก่อนตามที่ฐานข้อมูลส่ง), byOrder: Map(เลขใบ → แจ้งเตือนล่าสุดของใบนั้น) } · ไม่ใช่โหมดทดสอบ = ว่าง
  function orderAlertsOf(data) {
    const test = data?.test === true;
    const alerts = test ? arrayOf(data?.alerts).filter((alert) => alert && alert.title && isSaAlert(alert)) : [];
    const atOf = (alert) => (Number.isFinite(alert.at) ? alert.at : -Infinity);
    const byOrder = new Map();
    for (const alert of alerts) {
      const pi = alertOrderOf(alert.url);
      if (pi && (!byOrder.has(pi) || atOf(alert) > atOf(byOrder.get(pi)))) byOrder.set(pi, alert);
    }
    return { test, alerts, byOrder };
  }
  // รายการของผู้ใช้ตอนนี้ (โหลดครั้งแรกแล้ววาดหน้าที่เปิดอยู่ใหม่ · ตัวโหลดเดียวกับหน้าแผนผลิต) · ไม่มีไฟล์ / ฐานเก่า = ว่าง
  function orderAlerts() {
    try { return orderAlertsOf(alertsInputs(routeKeyNow())); } catch { return orderAlertsOf(null); }
  }
  // ชิปต่อใบ: แสดงแค่เวลาที่แจ้ง (วันคาดการณ์ / กำหนดส่งที่อยู่ข้าง ๆ บอกว่าช้าแล้ว ไม่บอกซ้ำ) · สีตามชนิด · ชนิดและหัวข้ออยู่ใน title และข้อความสำหรับโปรแกรมอ่านหน้าจอ
  // ป้ายสั้นบนชิป: ชนิดอ่านได้โดยไม่พึ่งสีหรือ title (iPhone ไม่แสดง title)
  const ALERT_CHIP_LABEL = Object.freeze({ late: "แจ้งช้า", on_time: "แจ้งทัน" });
  function alertChipHtml(alert) {
    if (!alert?.title) return "";
    const full = `${ALERT_LABEL[alert.kind] ?? "แจ้งเตือน"}: ${alert.title}`;
    const when = Number.isFinite(alert.at) ? ` <time datetime="${esc(new Date(alert.at).toISOString())}">${esc(`${fmtShort(alert.at)} ${fmtTime(alert.at)}`)}</time>` : "";
    return `<span class="gantt-alert-kind is-${esc(ALERT_TONE[alert.kind] ?? "todo")}" title="${esc(full)}"><span class="gantt-dot" aria-hidden="true"></span>${esc(ALERT_CHIP_LABEL[alert.kind] ?? "แจ้ง")}${when}<span class="sr-only"> · ${esc(full)}</span></span>`;
  }

  // ---------- เฟส 4 M1: วันเสร็จคาดการณ์ของใบ (หน้าฝ่ายขาย) ----------
  // orderForecast(ctx) = Map(order.id → { finish, late, daysLate }) จากเครื่องคำนวณตัวเดียวกับหน้าแผนผลิต (คิว / กลุ่มเครื่อง / นาทีต่อ kg จาก RPC ที่ฝ่ายขายอ่านได้ตั้งแต่ 20270127010000)
  //   ฐานข้อมูลยังไม่ให้ฝ่ายขายอ่าน (BOM_FORBIDDEN) หรือยังโหลดไม่เสร็จ = ลำดับตามกำหนดส่งแบบเฟส 1 (ยังคาดการณ์ได้ แต่อาจต่างจากที่ฝ่ายวางแผนเห็น)
  //   ไม่อ่านสูตร / เวลามาตรฐาน / ต้นทุน (ฝ่ายขายไม่มีสิทธิ์) · ใบที่ไม่อยู่ในตาราง (ร่าง ยกเลิก ปิดแล้ว) ไม่มีค่า · จำผลไว้จนข้อมูลเปลี่ยนหรือผ่านไป 1 นาที
  //   งานค้าง (20270220010000): ค่าตั้งต้น / วันพักยาง (app_gantt_settings) และเวลาจริงของ RB / SR / QA (app_gantt_actuals) ชุดเดียวกับฝ่ายวางแผน
  //   ฝ่ายขายล้วน (helpers.salesOnly · อ่าน app_bom_master ไม่ได้นอกโหมดทดสอบ) ใช้ app_gantt_forecast_inputs แทนใบ / งานของ BOM เมื่อโหลดได้ (งาน RB คิดจาก rbMinutes)
  //   ฐานข้อมูลยังไม่มี RPC / ยังโหลดไม่เสร็จ = ข้อมูลของหน้า (ctx.data) แบบเดิม
  const forecastMemo = { key: null, value: new Map() };
  function forecastSource(ctx, routeKey) {
    const helpers = ctx?.helpers ?? root.MNP_BOM_ACTIONS?.helpers ?? null;
    const salesOnly = typeof helpers?.salesOnly === "function" && helpers.salesOnly(ctx?.user ?? null) === true;
    const inputs = salesOnly ? leftoverInputs(routeKey, "forecast").data : null;
    return inputs ?? ctx?.data ?? {}; // grConfig ของข้อมูลคาดการณ์ = แถวที่บันทึกไว้ (rules.grConfig เติมค่าตั้งต้นของแผนกที่ไม่มีแถว)
  }
  function orderForecast(ctx) {
    // วันคาดการณ์คำนวณจากบรรทัดสูตร BOM: ยังไม่พร้อม = ไม่มีคาดการณ์ (สั่งโหลด แล้ววาดใหม่เมื่อเสร็จ)
    if (linesWait()) return null;
    const rules = ctx?.rules ?? root.MNP_BOM_RULES ?? {};
    const now = Number.isFinite(ctx?.now) ? ctx.now : Date.now();
    const routeKey = routeKeyNow();
    const data = forecastSource(ctx, routeKey);
    const holidays = holidaysNow(routeKey);
    const planInfo = planInputs(routeKey);
    const capInfo = capacityInputs(routeKey);
    const settings = leftoverInputs(routeKey, "settings").data;
    const actuals = leftoverInputs(routeKey, "actuals").data;
    const minute = Math.floor(now / 60000);
    const key = [data, planInfo.data, planInfo.rates, capInfo.data, settings, actuals, holidays.size, minute];
    if (forecastMemo.key && forecastMemo.key.every((value, index) => value === key[index])) return forecastMemo.value;
    const out = new Map();
    try {
      const planInput = planInfo.data ? { plans: planInfo.data.plans, queues: planInfo.data.queues } : null;
      const result = engine().buildSchedule(engineInput({ data, rules, now, holidays, plan: planInput, rbRates: planInfo.rates, capacity: capInfo.data, settings, actuals }));
      for (const row of arrayOf(result?.orders)) {
        if (Number.isFinite(row?.finish)) out.set(row.id, { finish: row.finish, late: row.late === true, daysLate: Math.max(0, num(row.daysLate)) });
      }
    } catch { /* ข้อมูลไม่ครบ: ไม่มีวันคาดการณ์ */ }
    forecastMemo.key = key;
    forecastMemo.value = out;
    return out;
  }

  // ---------- หน้า ----------
  // ctx = { data, rules, now, params, ui?, pageUrl, user?, helpers? } · options = { dept?, pageUrl? } · คืน { html, bind(node) }
  // user / helpers (ctx ของ BOM) ใช้ตัดสินว่าแสดงปุ่มแก้หรือไม่ · ไม่มี = อ่านอย่างเดียว
  // กระดานสถานะ (B) / ผังสายการผลิต (C): ประกอบแถบมุมมอง + เนื้อหาของ modules/factory-board-pages.js (อ่านข้อมูล BOM ที่โหลดไว้ + RubberFlow ถ้ามี ไม่เรียกฐานข้อมูลเพิ่มนอกจากปุ่มแจ้ง)
  function renderBoards({ ctx, data, rules, params, now, routeKey, pageUrl, filters, boardOnly, employee }) {
    const urlFor = (over = {}) => pageUrl({ ...filters.raw, ...over });
    const toolbar = toolbarHtml(filters, {}, urlFor, { dept: {} }, { boards: true, boardOnly });
    const board = root.MNP_FACTORY_BOARD;
    const shell = (inner) => `<section class="gantt fb-view is-${esc(filters.view)}" data-gantt-ui data-fb-view="${esc(filters.view)}">${toolbar}${inner}</section>`;
    if (!board?.render) return { html: shell('<p class="gantt-empty" role="status">หน้านี้ยังไม่พร้อม</p>'), bind: (node) => bindControls(node?.querySelector?.("[data-gantt-ui]") ?? node, urlFor, filters) };
    // ข้อมูล RubberFlow (ช่อง RB): ยังไม่โหลด / อ่านไม่ได้ = null → ช่อง RB แสดง "ไม่มีข้อมูล" · นาทีต่อ kg ของ RB ใช้ถ่วง % (ไม่มี = ประมาณ)
    const rf = rubberflowInputs(ctx, routeKey, true)?.data ?? null;
    const rates = planInputs(routeKey).rates;
    const built = board.render({
      view: filters.view, filters, urlFor, get: (name) => params.get(name), data, rules, now, rf, rfRules: root.MNP_RUBBERFLOW_RULES ?? null,
      rbMinutes: board.rbMinutesOf?.(data, rates) ?? null, deptHref: (dept) => root.MNP_FACTORY?.deptLink?.(employee, dept) ?? null,
    });
    return { html: shell(built.html), bind: (node) => { const section = node?.querySelector?.("[data-gantt-ui]") ?? node; bindControls(section, urlFor, filters); built.bind(section); } };
  }
  const employeeNow = () => { try { return typeof state !== "undefined" ? state.employee ?? null : null; } catch { return null; } };

  function render(ctx, options = {}) {
    const data = ctx.data ?? {};
    const rules = ctx.rules ?? root.MNP_BOM_RULES ?? {};
    const params = ctx.params ?? new URLSearchParams();
    const now = Number.isFinite(ctx.now) ? ctx.now : Date.now();
    const routeKey = routeKeyNow();
    const pageUrl = options.pageUrl ?? ctx.pageUrl ?? ((extra) => `#/${routeKey}?${new URLSearchParams(Object.entries(extra).filter(([, value]) => value)).toString()}`);
    // สิทธิ์ดูกระดาน / ผัง (factory-status.js access · UX ล้วน): ฝ่ายขายเห็นเฉพาะสองมุมมองนั้น ไม่เห็น Gantt
    const employee = employeeNow();
    const seen = root.MNP_FACTORY_STATUS?.access?.(employee) ?? { board: false, boardOnly: false };
    const boardOnly = options.boardOnly === true || seen.boardOnly === true;
    if (boardOnly && !seen.board) return { html: `<section class="gantt" data-gantt-ui><p class="gantt-empty" role="status">บัญชีนี้ดูกระดานสถานะไม่ได้</p></section>`, bind: () => {} };
    const filters = readFilters((name) => params.get(name), { ...options, boards: seen.board, boardOnly });
    if (isBoardView(filters.view)) return renderBoards({ ctx, data, rules, params, now, routeKey, pageUrl, filters, boardOnly, employee });
    const holidays = holidaysNow(routeKey);
    const planInfo = planInputs(routeKey);
    const capInfo = capacityInputs(routeKey);
    // เวลามาตรฐาน RB: นาทีต่อ kg จากฐานข้อมูล (ทุกคน) · RPC ยังไม่มี / อ่านไม่ได้ = ทางเดิมของเฟส 1 (สูตร + เวลามาตรฐาน ของผู้ที่อ่านได้) · ระหว่างโหลดครั้งแรกไม่โหลดทางเดิมซ้ำ
    const needRb = arrayOf(data.jobs).some((job) => job?.dept === "RB") && !planInfo.rates && !["idle", "loading"].includes(planInfo.ratesStatus);
    const { recipes, standards } = costInputs(needRb, routeKey);
    const plans = planInfo.data?.plans ?? null;
    const helpers = ctx.helpers ?? root.MNP_BOM_ACTIONS?.helpers ?? null;
    // คิวที่รอทำมาจากฐานข้อมูล (queues): งานไหนรอทำ / เริ่มแล้ว (รวมงาน RB ที่ผูก WO) ตัดสินที่ฐานข้อมูล หน้าไม่ต้องโหลด WO ของ RubberFlow
    const rights = editRights(planInfo.data, ctx.user ?? null, helpers);
    const planInput = planInfo.data ? { plans: planInfo.data.plans, queues: planInfo.data.queues } : null;
    // งานค้าง: ค่าตั้งต้น + วันพักยาง · เวลาจริงของ RB / SR / QA (ไม่มี = ค่าคงที่ / ทางเดิม)
    const settingsData = leftoverInputs(routeKey, "settings").data;
    const actualsData = leftoverInputs(routeKey, "actuals").data;
    const input = engineInput({ data, rules, now, holidays, recipes, standards, plan: planInput, rbRates: planInfo.rates, capacity: capInfo.data, settings: settingsData, actuals: actualsData });
    const result = engine().buildSchedule(input);
    // แผนที่โหลดไว้ไม่รู้จักงานใหม่ในหน้า: โหลดแผนใหม่ครั้งเดียวต่อชุดที่โหลด (กันวนซ้ำ) แล้ววาดใหม่
    if (result.planBehind && planInfo.at && planInfo.at !== lastBehindReload) {
      lastBehindReload = planInfo.at;
      try { root.MNP_GANTT_DATA.loadPlan({ force: true }).then(() => repaintIfStill(routeKey), () => {}); } catch { /* ไม่มีที่โหลด */ }
    }
    const labels = { dept: rules.DEPT_LABEL ?? {} };
    // เฟส 4 M2: ลองจัดแผน (หน่วยความจำของหน้า · ไม่ใช่มุมมองประวัติ) → shown / shownInput = แผนที่ลอง · ไม่ลอง = แผนวันนี้
    const trialMem = trialSession(trialKey(routeKey, options.dept, ctx.user));
    let run = null;
    if (trialMem.on && filters.view !== "history") {
      try { run = engine().whatIf(input, trialMem.trials, { base: result, rules }); } catch { run = null; }
    }
    const shown = run ? run.after : result;
    const shownInput = run ? run.input : input;
    // แผนตั้งต้น: ทุกคนที่อ่านแผนเห็นบรรทัดในรายละเอียด · ปุ่มเก็บเฉพาะฝ่ายวางแผน (ไม่แสดงระหว่างลองจัดแผน)
    const baseIndex = Array.isArray(planInfo.data?.baselines) ? engine().baselineIndex(planInfo.data.baselines) : null;
    const canBaseline = !run && baselineRights(planInfo.data, ctx.user ?? null, helpers);
    const baselineJobs = canBaseline ? engine().baselineCandidates(result, planInfo.data.baselines) : [];
    // เฟส 4 M1: วัตถุดิบไม่พอ (ภาพรวม / ตามแผนก / ตามใบ) · เคมีต้องมีข้อมูล RubberFlow ที่บัญชีนี้อ่านได้
    let shortages = null;
    let shortageKinds = [];
    if (TIMELINE_VIEWS.includes(filters.view)) {
      try {
        const rf = rubberflowInputs(ctx, routeKey, shown.stages.some((stage) => stage.dept === "RB" && !stage.done && !stage.synthetic));
        const sources = shortageSources({ result: shown, data, helpers, rf, rfRules: root.MNP_RUBBERFLOW_RULES ?? null, now });
        shortageKinds = sources.map((source) => source.kind);
        shortages = engine().materialShortages(shown, sources);
      } catch { shortages = null; shortageKinds = []; }
    }
    // เฟส 4 M3: ส่งสถานะแจ้งเตือนของแผนวันนี้ (ระหว่างลองจัดแผน = ไม่ส่งวัตถุดิบไม่พอ เพราะคำนวณจากแผนที่ลอง) · กล่องรายการของโหมดทดสอบ
    syncAlertState({ result, input, planInfo, capInfo, shortages: run ? null : shortages, shortageKinds, holidays, now }, routeKey);
    const alertsPanel = alertsPanelHtml(alertsInputs(routeKey));
    // สีลูกค้าจากแผนจริง (ก่อนลองจัด) ใบสมมติต่อท้าย: สีของลูกค้าจริงไม่เลื่อนระหว่างลอง
    const model = buildModel({ result: shown, items: data.items, labels, filters, shortages, tones: customerTones(result?.orders, shown?.orders) });
    const urlFor = (over = {}) => pageUrl({ ...filters.raw, ...over });
    // ผู้แก้: เฉพาะมุมมองตามแผนก · queue(dept) คำนวณครั้งเดียวต่อแผนกต่อการวาด
    const queues = new Map();
    // เฟส 3: laned = แผนกที่แยกแถวตามกลุ่มเครื่อง (ปุ่มเลื่อนข้ามไปงานในกลุ่มเดียวกัน) · groupsOf / groupOf = ตัวเลือกกลุ่มเครื่องในรายละเอียดงาน (มีกำลังการผลิตแล้วเท่านั้น)
    const capData = capInfo.data;
    const planRows = new Map(arrayOf(plans).map((row) => [String(row.jobId), row]));
    // ลองจัดแผน: ทุกคนลองแก้ได้ทุกแผนก (กติกาเครื่องคำนวณเดียวกัน ไม่ตรวจสิทธิ์ · ไม่มีล็อกตำแหน่ง) · กลุ่มเครื่อง = แผนกที่มีกลุ่มที่เปิดใช้
    const trialPlans = run ? arrayOf(run.input.plan?.plans) : [];
    const trialRows = new Map(trialPlans.map((row) => [String(row.jobId), row]));
    const trialCap = run ? shownInput.capacity : null;
    // days = ลาก / แก้จำนวนวันได้ (ลองจัดแผน: เสมอ · แก้จริง: ฐานข้อมูลส่ง manualDays: true) · holidays = วันหยุดบริษัท (ปัดจำนวนวัน)
    const trialEdit = run && filters.view === "dept" ? {
      pp: true, trial: true, days: true, holidays, depts: queueDepts().filter((dept) => Array.isArray(shown.queues?.[dept])), machineDepts: trialCap ? queueDepts().filter((dept) => groupsOfDept(trialCap, dept).length) : [],
      plans: trialPlans, queue: (dept) => { if (!queues.has(dept)) queues.set(dept, queueOf(shown, dept, trialPlans)); return queues.get(dept); },
      laned: model.laned, groupsOf: trialCap ? (dept) => groupsOfDept(trialCap, dept) : null, groupOf: (jobId) => trialRows.get(String(jobId))?.machineGroupId ?? null,
      groupName: (id) => String(arrayOf(trialCap?.groups).find((group) => group.id === id)?.name ?? ""),
    } : null;
    const edit = run ? trialEdit : filters.view === "dept" && rights.depts.length ? {
      pp: rights.pp, days: planInfo.data?.manualDays === true, holidays, depts: rights.depts, machineDepts: rights.machineDepts, plans: plans ?? [], queue: (dept) => { if (!queues.has(dept)) queues.set(dept, queueOf(result, dept, plans ?? [])); return queues.get(dept); },
      laned: model.laned, groupsOf: capData ? (dept) => groupsOfDept(capData, dept) : null, groupOf: (jobId) => planRows.get(String(jobId))?.machineGroupId ?? null,
      groupName: (id) => String(arrayOf(capData?.groups).find((group) => group.id === id)?.name ?? ""),
    } : null;
    // โหลดแผนที่จัดไว้ไม่สำเร็จ (ไม่ใช่ "ยังไม่มี RPC"): บอกเบา ๆ ว่าลำดับที่เห็นเป็นลำดับตั้งต้น
    const note = planInfo.status === "error" ? `<p class="gantt-note" role="status">โหลดลำดับคิวที่จัดไว้ไม่สำเร็จ แสดงลำดับตามกำหนดส่งเข้าคลังแทน</p>` : "";

    const capRights = capacityRights(capData, ctx.user ?? null, helpers);
    // เฟส 4 M2: ลองจัดแผน (ไม่ใช่มุมมองประวัติ) · เก็บแผนตั้งต้น (มุมมองตามแผนก / ตามใบ) · ส่งออก (ทุกมุมมอง)
    const report = { result: shown, input: shownInput, model, labels, uoms: rules.UOMS, baselines: planInfo.data && Array.isArray(planInfo.data.baselines) ? planInfo.data.baselines : null, changes: planInfo.data ? planInfo.data.changes : null, jobs: data.jobs, dept: filters.dept, now, trial: Boolean(run) };
    const timeline = TIMELINE_VIEWS.includes(filters.view);
    // ลองจัดแผน: ปุ่มอยู่ในเมนูเพิ่มเติม · ระหว่างลอง = ปุ่มเลิกลองอยู่ในแถวให้เห็นตลอด
    const trialToggle = filters.view === "history" ? "" : `<button type="button" class="btn rf-btn secondary gantt-trial-toggle" data-gantt-trial-toggle aria-pressed="${run ? "true" : "false"}" title="${esc(run ? "เลิกลองจัดแผน ทิ้งการลองแก้ทั้งหมด" : "ลองแก้แผนโดยไม่บันทึก แล้วดูว่าใบไหนเสร็จช้าลง")}">${icon("layers")}${run ? "เลิกลองจัดแผน" : "ลองจัดแผน"}</button>`;
    const tools = [
      run ? "" : trialToggle,
      timeline && baselineJobs.length ? baselineButtonHtml(baselineJobs.length) : "",
      exportMenuHtml(exportItems(report)),
      // งานค้าง: ค่าตั้งต้นของแผน (ผู้มีสิทธิ์ตามฐานข้อมูลเท่านั้น · ไม่แสดงระหว่างลองจัดแผน)
      !run && settingsData?.rights?.settings === true ? settingsButtonHtml() : "",
    ].join("");
    const drawRange = timeline ? rangeOf(run ? { start: Math.min(run.before.horizon.start, shown.horizon.start), end: Math.max(run.before.horizon.end, shown.horizon.end) } : shown.horizon, now) : null;
    // สัปดาห์ที่งานเกินกำลัง: ตัวเลขชุดเดียวกับมุมมองกำลังการผลิต (มุมมองนั้นเปิดไม่ได้ = ไม่แสดง) · มุมมองใบไม่มีแถวของแผนก
    let over = null;
    if (capData && (filters.view === "overview" || filters.view === "dept")) {
      try { over = overloadWeeks(engine().capacityLoad(shown, shownInput, { weeks: CAP_WEEKS }), shown); } catch { over = null; }
    }
    // เหตุที่ใบช้า: คำนวณเมื่อเปิดรายละเอียด จำต่อใบจนวาดใหม่
    const delays = new Map();
    const delayOf = (orderId) => {
      if (!delays.has(orderId)) {
        let text = "";
        try { text = delaySentence(engine().delayCause(shown, shownInput, orderId)); } catch { text = ""; }
        delays.set(orderId, text);
      }
      return delays.get(orderId);
    };
    const legend = timeline && model.groups.length ? legendHtml(legendMarks(model, { over, view: filters.view, range: drawRange, holidays, trial: Boolean(run), now, edit, visibleFrom: now - (LEAD_DAYS[filters.zoom] ?? LEAD_DAYS.day) * DAY })) : "";
    const toolbar = toolbarHtml(filters, { ...model.counts, short: model.shortCount }, urlFor, labels, { legend, hidden: model.hidden, boards: seen.board, history: Boolean(planInfo.data), capacity: Boolean(capData), capEdit: !run && capRights.depts.length > 0, tools, lead: run ? trialToggle : "", alerts: alertsPanel });
    const trialGroups = trialCap ? queueDepts().flatMap((dept) => groupsOfDept(trialCap, dept).map((group) => ({ id: group.id, label: `${labels.dept?.[dept] ?? dept} · ${group.name}` }))) : [];
    const trialPanel = run ? trialPanelHtml({ view: trialPanelModel(run, trialMem.trials, model, labels, trialCap), items: trialOrderItems(data), groups: trialGroups, now, labels }) : "";
    const baselineHost = timeline && canBaseline ? `<div class="gantt-confirm-host" data-gantt-baseline-host></div>` : "";
    const toolsEnv = {
      routeKey, rules, report, input, now, holidays, trial: run ? { run, cap: trialCap } : null, settings: { data: settingsData, labels, routeKey },
      baseline: { can: canBaseline, jobs: baselineJobs, index: baseIndex ?? new Map(), result, orderNo: (id) => String(model.orderById.get(id)?.no ?? id ?? "") },
    };
    // เฟส 3: มุมมองกำลังการผลิต (ทุกคนที่อ่านแผนได้) · ตั้งค่าเฉพาะผู้มีสิทธิ์ (host ของหน้าต่างตั้งค่า)
    if (filters.view === "capacity") {
      const capModel = capData ? capacityModel({ result: shown, input: shownInput, filters }) : null;
      const body = capModel ? capacityBodyHtml(capModel, labels)
        : `<p class="gantt-empty" role="status">${["idle", "loading"].includes(capInfo.status) ? "กำลังโหลดกำลังการผลิต…" : "กำลังการผลิตยังไม่พร้อมใช้งาน"}</p>`;
      const host = capModel && capRights.depts.length && !run ? `<div class="gantt-confirm-host" data-gantt-cap-host></div>` : "";
      return {
        html: `<section class="gantt is-capacity${run ? " is-trial" : ""}" data-gantt-ui>${toolbar}${trialPanel}${body}${host}</section>`,
        bind: (node) => {
          const section = node?.querySelector?.("[data-gantt-ui]") ?? node;
          bindControls(section, urlFor, filters);
          bindTools(section, toolsEnv);
          if (capModel) bindCapacity(section, { capModel, model, capData: run ? trialCap : capData, rights: run ? { depts: [] } : capRights, labels, input: shownInput, data, rules, now, holidays, dept: capModel.dept, routeKey });
        },
      };
    }
    if (filters.view === "history") {
      const body = planInfo.data
        ? historyHtml(historyModel(planInfo.data.changes, { dept: filters.dept, q: filters.q, shown: filters.shown, jobs: data.jobs }), labels, filters, urlFor)
        : `<p class="gantt-empty" role="status">${["idle", "loading"].includes(planInfo.status) ? "กำลังโหลดประวัติการแก้แผน…" : "ประวัติการแก้แผนยังไม่พร้อมใช้งาน"}</p>`;
      return { html: `<section class="gantt is-history" data-gantt-ui>${toolbar}${body}</section>`, bind: (node) => { const section = node?.querySelector?.("[data-gantt-ui]") ?? node; bindControls(section, urlFor, filters); bindTools(section, toolsEnv); } };
    }
    if (!shown.stages.length || !model.groups.length) {
      const text = model.hidden.rows ? `งานที่ตรงกับตัวกรองอยู่ในแผนกที่ซ่อนไว้ (${model.hidden.depts.join(" ")})` : shown.stages.length ? "ไม่มีงานที่ตรงกับตัวกรอง" : "ยังไม่มีใบสั่งผลิตที่ปล่อยผลิตหรือกำลังผลิต";
      return { html: `<section class="gantt${run ? " is-trial" : ""}" data-gantt-ui>${toolbar}${trialPanel}${note}<p class="gantt-empty" role="status">${esc(text)}</p></section>`, bind: (node) => { const section = node?.querySelector?.("[data-gantt-ui]") ?? node; bindControls(section, urlFor, filters); bindTools(section, toolsEnv); } };
    }

    const zoom = ZOOMS[filters.zoom];
    // ลองจัดแผน: ช่วงที่วาดครอบทั้งแผนเดิมและแผนที่ลอง · แท่งจาง = แผนเดิม
    const range = drawRange;
    const memoryKey = `${routeKey}|${options.dept ?? ""}`;
    const remembered = recall(memoryKey, now);
    // แท่งที่แตะเลือกไว้ (ที่จับปลายแท่งเห็นค้างบนจอสัมผัส): อยู่ข้ามการวาดใหม่ จนแตะแท่งอื่น / ที่ว่างในแผนผัง / เปลี่ยนมุมมองหรือแผนก
    const pickKey = `${filters.view}|${filters.dept}`;
    if (remembered.picked && remembered.picked.view !== pickKey) remembered.picked = null;
    const layout = { range, dayPx: zoom.dayPx, zoom: filters.zoom, view: filters.view, holidays, now, ghostOf: run ? ghostLookup(run.before) : null, over, overHref: (dept) => urlFor({ gv: "capacity", gd: deptParam(dept, filters.defaultDept), gn: null }), picked: remembered.picked?.id ?? null };
    const defaults = defaultOpen(model, options);
    const isOpen = (id) => (remembered.groups.has(`${filters.view}:${id}`) ? remembered.groups.get(`${filters.view}:${id}`) : defaults.has(id));
    const width = chartWidth(range, zoom.dayPx);
    // ผู้แก้: คอลัมน์ชื่อกว้างขึ้นบนจอแคบ (ปุ่ม 44 px) + ที่วางหน้าต่างยืนยัน (data-popup อยู่ในกรอบของ section)
    const html = `<section class="gantt${edit ? " is-edit" : ""}${run ? " is-trial" : ""}${filters.view === "overview" ? " is-overview" : ""}" data-gantt-ui data-gantt-zoom="${esc(filters.zoom)}">${toolbar}${trialPanel}${note}${model.hidden?.depts?.length ? `<p class="gantt-print-note">ภาพรวมนี้ไม่รวม ${esc(model.hidden.depts.join(" "))}</p>` : ""}<div class="gantt-scroll" data-gantt-scroll tabindex="0" role="region" aria-label="แผนผังการผลิต เลื่อนซ้ายขวาเพื่อดูวันที่" style="--gantt-day:${zoom.dayPx}px;--gantt-w:${width}px">
      <div class="gantt-inner">${headHtml(layout)}<div class="gantt-body">${gridHtml(layout)}<div class="gantt-rows" data-gantt-rows>${rowsHtml(model, layout, labels, isOpen, edit)}</div></div></div></div>${edit && !run ? `<div class="gantt-confirm-host" data-gantt-confirm-host></div>` : ""}${baselineHost}</section>`;

    const bind = (node) => {
      const section = node?.querySelector?.("[data-gantt-ui]") ?? node;
      const scroller = section?.querySelector?.("[data-gantt-scroll]");
      bindControls(section, urlFor, filters);
      bindTools(section, toolsEnv);
      if (!scroller) return;
      const rowsNode = scroller.querySelector("[data-gantt-rows]");
      const todayX = xOf(now, range, zoom.dayPx) - (LEAD_DAYS[filters.zoom] ?? LEAD_DAYS.day) * zoom.dayPx + 24;
      // เปิดครั้งแรก: เห็นก่อนวันนี้ LEAD_DAYS วันหลังคอลัมน์ชื่อ · วาดใหม่ (กรอง / ซูม): คงวันที่ที่อยู่ขอบซ้าย
      scroller.scrollLeft = remembered.anchorMs === null ? Math.max(0, todayX - 24) : Math.max(0, xOf(remembered.anchorMs, range, zoom.dayPx));
      scroller.scrollTop = remembered.top;
      const lookup = (button) => {
        const id = button.getAttribute("data-id");
        const kind = button.getAttribute("data-gantt-bar");
        for (const group of model.groups) {
          if (kind === "order") { if (group.order?.id === id) return { kind: "order", orderId: id, orderLate: group.order.late === true && group.state !== "done", start: group.order.start, finish: group.order.finish, state: group.state, stages: [], hold: false }; continue; }
          const hit = group.rows.find((row) => (kind === "agg" ? row.kind === "agg" && row.orderId === id && row.dept === button.getAttribute("data-dept") && (row.key ?? null) === button.getAttribute("data-key") : row.kind === "stage" && row.id === id));
          if (hit) return hit;
        }
        return null;
      };
      const repaintRows = () => { rowsNode.innerHTML = rowsHtml(model, layout, labels, isOpen, edit); };
      const noteScroll = () => {
        remembered.anchorMs = range.start + (scroller.scrollLeft / zoom.dayPx) * DAY;
        remembered.top = scroller.scrollTop;
        const open = scroller.querySelector("[data-popup]:not([hidden])");
        if (open && !open.classList.contains("is-sheet")) closeOne(open);
      };
      scroller.addEventListener("scroll", noteScroll, { passive: true });
      bindPageScrollClose();
      scroller.addEventListener("wheel", (event) => { forwardPopupWheel(scroller, event); }, { passive: false });
      section.addEventListener("click", (event) => {
        const target = event.target;
        if (!target?.closest) return;
        if (target.closest("[data-gantt-today]")) {
          const left = Math.max(0, todayX - 24);
          if (typeof scroller.scrollTo === "function") scroller.scrollTo({ left, behavior: "smooth" }); else scroller.scrollLeft = left;
          return;
        }
        const toggle = target.closest("[data-gantt-group]");
        if (toggle) {
          const id = toggle.getAttribute("data-gantt-group");
          remembered.groups.set(`${filters.view}:${id}`, !isOpen(id));
          repaintRows();
          [...scroller.querySelectorAll("[data-gantt-group]")].find((node) => node.getAttribute("data-gantt-group") === id)?.focus?.();
          return;
        }
        if (target.closest("[data-gantt-close]")) { const popup = target.closest("[data-popup]"); if (popup) closeOne(popup); return; }
        // งานค้าง: แก้วันพักยางของชิ้นจากรายละเอียดของ QA (หน้าต่างเดียวกับหน้าชิ้นงาน) · ปิดรายละเอียดก่อน หน้าจึงวาดแผนใหม่ได้หลังบันทึก
        const restButton = target.closest("[data-gantt-rest]");
        if (restButton) {
          const popup = restButton.closest("[data-popup]");
          if (popup) closeOne(popup);
          openRestDays(restButton.getAttribute("data-gantt-rest"));
          return;
        }
        // เฟส 2: ปุ่มเลื่อนของแถว · ปุ่มแก้ในรายละเอียด (หน้าต่างยืนยันจัดการปุ่มของตัวเอง)
        if (edit && !target.closest("[data-gantt-confirm-host]")) {
          const move = target.closest("[data-gantt-move]");
          if (move) { if (!move.disabled) step(move.getAttribute("data-id"), move.getAttribute("data-gantt-move") === "up" ? -1 : 1); return; }
          const act = target.closest("[data-gantt-act]");
          if (act) { panelAction(act); return; }
        }
        if (target.closest("[data-popup]")) return;
        const bar = target.closest("[data-gantt-bar]");
        if (bar) { barClick(bar); return; }
        // แตะที่ว่างในแผนผัง (ไม่ใช่ที่จับ / ปุ่ม) = เลิกเลือกแท่ง
        if (target.closest("[data-gantt-rows]") && !target.closest("[data-gantt-days], button, a, input, select")) pick(null);
      });
      // แท่งที่แตะเลือกไว้: จำในหน้า (memory) + วาดใหม่ตาม layout.picked · แท่งงานเท่านั้น (แท่งอื่น = เลิกเลือก) · เปลี่ยนคลาสของแท่งที่อยู่ในหน้าเลย ไม่วาดใหม่
      function pick(bar) {
        const id = bar && bar.getAttribute("data-gantt-bar") === "stage" ? bar.getAttribute("data-id") : null;
        remembered.picked = id === null ? null : { view: pickKey, id };
        layout.picked = id;
        for (const node of rowsNode.querySelectorAll("[data-gantt-bar]")) node.parentElement?.classList?.toggle("is-picked", id !== null && node.getAttribute("data-gantt-bar") === "stage" && node.getAttribute("data-id") === id);
      }
      // แตะแท่ง (และแตะที่จับโดยไม่ลาก): เลือกแท่งนี้ + เปิด / ปิดรายละเอียด
      function barClick(bar) {
        pick(bar);
        togglePopup(bar);
      }
      section.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        if (edit && closeConfirm()) return;
        const open = scroller.querySelector("[data-popup]:not([hidden])");
        if (!open) return;
        const owner = open.parentElement.querySelector("[aria-expanded]");
        closeOne(open);
        owner?.focus?.();
      });
      function closeOne(popup) {
        if (typeof closePopup === "function") closePopup(popup);
        else { popup.hidden = true; popup.parentElement.querySelector("[aria-expanded]")?.setAttribute("aria-expanded", "false"); }
      }
      function togglePopup(bar) {
        const wrap = bar.parentElement;
        let popup = [...wrap.children].find((child) => child.hasAttribute("data-popup")) ?? null;
        if (popup && !popup.hidden) { closeOne(popup); return; }
        scroller.querySelectorAll("[data-popup]:not([hidden])").forEach(closeOne);
        const row = lookup(bar);
        if (!row) return;
        if (!popup) {
          popup = document.createElement("div");
          popup.className = "gantt-popup";
          popup.setAttribute("data-popup", "");
          popup.setAttribute("role", "dialog");
          popup.setAttribute("aria-label", "รายละเอียดงาน");
          wrap.appendChild(popup);
        }
        const stage = row.kind === "stage" ? row.stages[0] : null;
        const editing = Boolean(edit && stage && edit.depts.includes(stage.dept));
        const orderJobs = row.kind === "order" && canBaseline ? engine().baselineCandidates(result, baseIndex, { orderId: row.orderId, all: true }) : [];
        const again = orderJobs.some((job) => baseIndex?.has(String(job.jobId)));
        const orderAction = orderJobs.length ? `<div class="gantt-edit"><button type="button" class="btn rf-btn secondary" data-gantt-baseline-order="${esc(row.orderId)}" aria-haspopup="dialog">${icon("calendar")}${again ? "เก็บแผนตั้งต้นของใบนี้ใหม่" : "เก็บแผนตั้งต้นของใบนี้"}</button></div>` : "";
        // ภาพรวม: ลิงก์ไปใบนี้ในมุมมองตามใบ และคิวของแผนกในมุมมองตามแผนก (ภาพรวมอ่านอย่างเดียว)
        const links = filters.view === "overview" && row.kind === "agg" ? overviewLinksHtml(overviewLinks(row, model, labels, urlFor, filters)) : "";
        popup.innerHTML = popupHtml(popupModel(row, model, labels, rules.UOMS, shown.settings?.fallbackDays ?? engine().FALLBACK_DAYS, { editing, baselines: baseIndex, delay: row.orderLate ? delayOf(row.orderId) : "" }), `${links}${editing ? editPanelHtml(stage, edit, now) : orderAction}${run ? "" : restActionsHtml(row, model, settingsData)}`);
        popup.hidden = false;
        bar.setAttribute("aria-expanded", "true");
        placePopup(popup, bar);
      }

      // ---------- เฟส 2: แก้แผน ----------
      if (!edit) return;
      const host = section.querySelector("[data-gantt-confirm-host]");
      // ปุ่มเลื่อนขึ้น / ลงหนึ่งลำดับ
      // แผนกที่มีกลุ่มเครื่อง: ข้ามไปก่อน / หลังงานที่ติดกันในกลุ่มเดียวกัน (moveTargets)
      function step(jobId, delta) {
        const stage = model.stageById.get(jobId);
        if (!stage) return;
        const target = moveTargets(edit, stage)[delta < 0 ? "up" : "down"];
        if (target !== null) propose(stage, "move", target);
      }
      // ปุ่มในรายละเอียด: ย้ายไปลำดับที่ · ตั้ง / ล้างวันเริ่มได้ไม่ก่อน · งานด่วน · ล็อกตำแหน่ง · กลุ่มเครื่อง (เฟส 3)
      function panelAction(button) {
        const stage = model.stageById.get(button.getAttribute("data-id"));
        const panel = button.closest(".gantt-edit");
        if (!stage || !panel) return;
        const act = button.getAttribute("data-gantt-act");
        if (act === "move") {
          const position = Number(panel.querySelector("[data-gantt-pos]")?.value);
          if (!Number.isInteger(position)) { toast("กรอกลำดับเป็นตัวเลข", "error"); return; }
          propose(stage, "move", position - 1); // ลำดับที่รอทำ 1..n → ดัชนีในคิวที่รอทำ
        } else if (act === "date") {
          const value = String(panel.querySelector("[data-gantt-snb]")?.value ?? "");
          if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < dayKey(now - 365 * DAY) || value > dayKey(now + 730 * DAY)) { toast("เลือกวันที่ภายใน 1 ปีก่อนถึง 2 ปีหลังวันนี้", "error"); return; }
          propose(stage, "date", value);
        } else if (act === "date-clear") propose(stage, "date", null);
        else if (act === "urgent" || act === "locked") propose(stage, act, stage[act] !== true);
        else if (act === "group") propose(stage, "group", String(panel.querySelector("[data-gantt-mg]")?.value ?? "") || null);
        else if (act === "days") {
          const days = Number(panel.querySelector("[data-gantt-days-input]")?.value);
          if (!validDays(days)) { toast(`กรอก${DAYS_LABEL}เป็นจำนวนเต็ม ${DAYS_MIN}–${DAYS_MAX}`, "error"); return; }
          propose(stage, "days", days);
        } else if (act === "days-clear") propose(stage, "days", null);
      }
      // ตรวจก่อนเปิดหน้าต่างยืนยัน (ตรงกับ app_gantt_save): ย้ายได้เฉพาะในกลุ่มของตัวเอง (GANTT_INVALID) · ผู้จัดการแผนกย้าย / แก้วันเริ่มของงานที่ล็อกไม่ได้
      //   และย้ายงานข้ามงานที่ล็อกจนมันเลื่อนไม่ได้ (GANTT_LOCKED) · กลุ่มเครื่องของงาน = ผู้แก้กลุ่มเครื่องของแผนกเท่านั้น (เปลี่ยนได้แม้งานถูกล็อก)
      function propose(stage, kind, value) {
        if (!edit.depts.includes(stage.dept) || !stage.movable) return;
        if (kind === "group" && !arrayOf(edit.machineDepts).includes(stage.dept)) return;
        if (edit.trial && kind === "locked") return;
        if (kind === "days" && !daysEditable(edit, stage)) return;
        const queue = edit.queue(stage.dept);
        if (kind !== "group" && queue.locked(stage.jobId) && !edit.pp) { toast(messageOf("GANTT_LOCKED"), "error"); return; }
        if (kind === "move") {
          const range = groupRange(queue, stage.jobId);
          if (value < range.first || value > range.last) { toast(queue.urgent(stage.jobId) ? "งานด่วนอยู่หน้าคิวเสมอ ย้ายได้เฉพาะในกลุ่มงานด่วน" : "งานด่วนอยู่หน้าคิวเสมอ ย้ายงานปกติขึ้นไปก่อนงานด่วนไม่ได้", "error"); return; }
          if (!edit.pp && lockViolation(queue, moveOrder(queue.order, stage.jobId, value))) { toast(messageOf("GANTT_LOCKED"), "error"); return; }
        }
        const proposal = buildProposal({ input: shownInput, result: shown, plans: edit.plans, dept: stage.dept, jobId: stage.jobId, kind, value });
        if (!proposal) { toast(messageOf("GANTT_NO_CHANGE"), "error"); return; }
        scroller.querySelectorAll("[data-popup]:not([hidden])").forEach(closeOne);
        // ลองจัดแผน: ไม่ถามเหตุผล ไม่บันทึก · เพิ่มเป็นรายการที่ลองแล้ววาดใหม่
        if (edit.trial) { addTrial(kind === "move" ? { kind, dept: stage.dept, jobId: stage.jobId, to: value } : kind === "days" ? { kind, dept: stage.dept, jobId: stage.jobId, days: value } : { kind, dept: stage.dept, jobId: stage.jobId, value }, routeKey); return; }
        openConfirm(proposal);
      }
      function closeConfirm() {
        const open = host?.querySelector("[data-popup]");
        if (!open) return false;
        host.innerHTML = "";
        // ปลายแท่งที่ลากค้างไว้ระหว่างรอยืนยัน: แท่งกลับที่เดิม (บันทึกแล้ว = หน้าวาดใหม่จากแผนใหม่ต่ออยู่แล้ว)
        if (resized) { resized = false; repaintRows(); }
        return true;
      }
      function openConfirm(proposal) {
        if (!host) return;
        const text = proposalText(proposal, model, labels);
        host.innerHTML = "";
        const popup = document.createElement("div");
        popup.className = "gantt-confirm";
        popup.setAttribute("data-popup", "");
        popup.setAttribute("role", "dialog");
        popup.setAttribute("aria-modal", "true");
        popup.setAttribute("aria-label", "ยืนยันการแก้แผน");
        popup.innerHTML = confirmHtml(text);
        host.appendChild(popup);
        const reason = popup.querySelector("[data-gantt-reason]");
        const error = popup.querySelector(".gantt-confirm-error");
        const buttons = [...popup.querySelectorAll("button")];
        const showError = (message) => { if (error) { error.textContent = message; error.hidden = false; } };
        // กฎกลางของ app.js ปิดให้ = ยกเลิกเหมือนกัน (ปลายแท่งที่ลากค้างกลับที่เดิม) · หน้าต่างนี้ยังอยู่ใน host เท่านั้น: ไม่ทำซ้ำหลังปิดไปแล้ว
        popup.addEventListener("popup-close", () => { if (popup.parentElement === host) closeConfirm(); });
        // แตะพื้นหลัง (นอกแผง) = ยกเลิก · ปุ่มของแผงจัดการเอง ไม่ปิดจาก blur
        popup.addEventListener("click", async (event) => {
          const target = event.target;
          if (target === popup || target?.closest?.("[data-gantt-cancel]")) { closeConfirm(); return; }
          if (!target?.closest?.("[data-gantt-confirm]")) return;
          const data = root.MNP_GANTT_DATA;
          const clean = data?.cleanReason ? data.cleanReason(reason?.value) : String(reason?.value ?? "").trim();
          if (!clean) { showError(messageOf("GANTT_REASON_REQUIRED")); reason?.focus?.(); return; }
          if (!data?.save) { showError("บันทึกไม่ได้ในหน้านี้"); return; }
          buttons.forEach((button) => { button.disabled = true; });
          const saved = await data.save({
            // order = คิวที่รอทำของฐานข้อมูลที่ย้ายเฉพาะงานนี้ (buildProposal) ไม่ใช่รายการงานในหน้า
            dept: proposal.dept, expectedVersion: planInfo.data?.versions?.[proposal.dept] ?? 0, order: proposal.order,
            // p_job_id = งานที่ผู้ใช้ย้าย / แก้เสมอ (ย้ายอย่างเดียวก็ส่ง patch ว่าง): ฐานข้อมูลเขียนประวัติ "order" แถวเดียวของงานนี้
            jobId: proposal.jobId, patch: proposal.patch, reason: clean,
          });
          if (saved.ok || saved.code === "GANTT_STALE") {
            closeConfirm();
            toast(saved.ok ? "บันทึกแผนแล้ว" : saved.message, saved.ok ? undefined : "error");
            repaintIfStill(routeKey);
            // แผนโหลดใหม่แล้ว (รวมคิวที่รอทำใหม่) · ข้อมูลงานในหน้าอาจเก่า: ให้ store ตามทันแล้ววาดอีกครั้ง
            if (!saved.ok) catchUpStores(routeKey);
            return;
          }
          buttons.forEach((button) => { button.disabled = false; });
          // กลุ่มเครื่องของงานที่ฐานข้อมูลปฏิเสธสิทธิ์ = ข้อความของสิทธิ์กลุ่มเครื่อง
          showError(proposal.kind === "group" && saved.code === "BOM_FORBIDDEN" ? capText(saved.code) : saved.message);
        });
        reason?.focus?.();
      }
      // ลากเพื่อย้ายลำดับ (เมาส์เท่านั้น · ปุ่มเลื่อนเป็นทางหลักของแป้นพิมพ์และนิ้ว): วางก่อน / หลังแถวในแผนกเดียวกัน แล้วเปิดหน้าต่างยืนยันแบบเดียวกัน
      let drag = null;
      const clearDrop = () => section.querySelectorAll(".is-drop-before, .is-drop-after").forEach((node) => node.classList.remove("is-drop-before", "is-drop-after"));
      const endDrag = () => { if (!drag) return; drag.row.classList.remove("is-dragging"); clearDrop(); drag = null; };
      section.addEventListener("pointerdown", (event) => {
        const grip = event.target?.closest?.("[data-gantt-drag]");
        if (!grip || event.pointerType !== "mouse" || event.button !== 0) return;
        const row = grip.closest("[data-gantt-job]");
        if (!row) return;
        event.preventDefault();
        drag = { id: row.getAttribute("data-gantt-job"), dept: row.getAttribute("data-gantt-dept"), row, over: null, after: false };
        row.classList.add("is-dragging");
        grip.setPointerCapture?.(event.pointerId);
      });
      section.addEventListener("pointermove", (event) => {
        if (!drag) return;
        clearDrop();
        const over = document.elementFromPoint?.(event.clientX, event.clientY)?.closest?.("[data-gantt-job]");
        if (!over || over === drag.row || over.getAttribute("data-gantt-dept") !== drag.dept) { drag.over = null; return; }
        const rect = over.getBoundingClientRect();
        drag.over = over;
        drag.after = event.clientY > rect.top + rect.height / 2;
        over.classList.add(drag.after ? "is-drop-after" : "is-drop-before");
      });
      section.addEventListener("pointerup", () => {
        if (!drag) return;
        const { id, dept, over, after } = drag;
        endDrag();
        if (!over) return;
        const order = edit.queue(dept).order;
        const from = order.indexOf(id);
        let to = order.indexOf(over.getAttribute("data-gantt-job")) + (after ? 1 : 0);
        if (from < to) to -= 1;
        const stage = model.stageById.get(id);
        if (stage && to !== from) propose(stage, "move", to);
      });
      section.addEventListener("pointercancel", endDrag);
      // กำหนดจำนวนวันเอง: ลากที่จับปลายแท่ง (เมาส์ นิ้ว ปากกา · pointer capture) · ปัดเป็นวันทำงานเต็มนับจากวันเริ่มตามแผน · ป้ายจำนวนวันเห็นเฉพาะระหว่างลาก
      //   ขยับไม่ถึง TAP_SLOP_PX = แตะแท่ง (เลือก + เปิด / ปิดรายละเอียดด้วย barClick เดียวกับการแตะแท่ง: ที่จับคลุมปลายแท่งไว้ 4 px)
      //   ปล่อยหลังลาก: resizeChanged = propose (หน้าต่างยืนยัน / ลองจัดแผน) · ไม่เปลี่ยน / ยกเลิก / Esc = วาดแถวใหม่ (แท่งกลับที่เดิม)
      //   Esc ผูกกับ document ระหว่างลากเท่านั้น (pointerdown กันโฟกัส โฟกัสจึงอาจอยู่นอก section)
      let resize = null;
      let resized = false;
      const onResizeKey = (event) => { if (event.key === "Escape" && resize) { event.preventDefault?.(); endResize(true); } };
      const endResize = (repaint) => {
        if (!resize) return null;
        const done = resize;
        resize = null;
        if (typeof document !== "undefined") document.removeEventListener?.("keydown", onResizeKey);
        done.wrap.classList.toggle("is-resizing", false);
        if (repaint) repaintRows();
        return done;
      };
      section.addEventListener("pointerdown", (event) => {
        const handle = event.target?.closest?.("[data-gantt-days]");
        if (!handle || (event.pointerType === "mouse" && event.button !== 0)) return;
        const stage = model.stageById.get(handle.getAttribute("data-id"));
        const wrap = handle.closest(".gantt-bar-wrap");
        const track = wrap?.parentElement;
        if (!stage || !wrap || !track || !daysEditable(edit, stage)) return;
        event.preventDefault();
        const bar = wrap.querySelector("[data-gantt-bar]");
        // แตะโดยไม่ลาก = สลับรายละเอียดเหมือนแตะแท่ง: จำไว้ว่าเปิดอยู่ก่อนปิดทุกอันตอนเริ่มลาก
        const wasOpen = bar?.getAttribute("aria-expanded") === "true";
        scroller.querySelectorAll("[data-popup]:not([hidden])").forEach(closeOne);
        const from = currentDays(stage, holidays);
        resize = { stage, handle, wrap, track, bar, wasOpen, from, days: null, moved: false, slop: event.pointerType === "mouse" ? TAP_SLOP_PX : TOUCH_SLOP_PX, x0: Number(event.clientX) || 0, y0: Number(event.clientY) || 0, left: Number.parseFloat(wrap.style.left) || 0 };
        const badge = handle.querySelector(".gantt-days-badge");
        if (badge) badge.textContent = `${from} วัน`;
        handle.setPointerCapture?.(event.pointerId);
        if (typeof document !== "undefined") document.addEventListener?.("keydown", onResizeKey);
      });
      section.addEventListener("pointermove", (event) => {
        if (!resize) return;
        if (!resize.moved) {
          if (Math.hypot((Number(event.clientX) || 0) - resize.x0, (Number(event.clientY) || 0) - resize.y0) < resize.slop) return;
          resize.moved = true;
          resize.wrap.classList.toggle("is-resizing", true);
        }
        const rect = resize.track.getBoundingClientRect();
        const days = snapDays(resize.stage.plannedStart, range.start + ((event.clientX - rect.left) / zoom.dayPx) * DAY, holidays);
        if (days === resize.days) return;
        resize.days = days;
        const right = Math.min(width, xOf(daysFinish(resize.stage.plannedStart, days, holidays), range, zoom.dayPx));
        const size = Math.max(MIN_BAR_PX, right - resize.left);
        resize.wrap.style.width = px(size);
        resize.bar?.classList.toggle("is-thin", size < THIN_BAR_PX);
        const badge = resize.handle.querySelector(".gantt-days-badge");
        if (badge) badge.textContent = `${days} วัน`;
      });
      section.addEventListener("pointerup", (event) => {
        if (!resize) return;
        const tap = !resize.moved && Math.hypot((Number(event?.clientX) || 0) - resize.x0, (Number(event?.clientY) || 0) - resize.y0) < resize.slop;
        const { stage, days, bar, wasOpen } = endResize(false);
        if (tap) {
          // ยังไม่ได้ลาก (แท่งไม่เปลี่ยน ไม่ต้องวาดใหม่): ผลเดียวกับการแตะแท่ง · เปิดอยู่ก่อน = ปิดไปแล้วตอนกด (สลับ) แต่ยังเลือกแท่งนี้
          if (bar) { if (wasOpen) pick(bar); else barClick(bar); }
          return;
        }
        if (!resizeChanged(stage, days, holidays, zoom.dayPx)) { repaintRows(); return; }
        resized = true;
        propose(stage, "days", days);
        // ไม่ได้เปิดหน้าต่างยืนยัน (ไม่เปลี่ยน / ไม่มีสิทธิ์ / ลองจัดแผนวาดใหม่แล้ว) = แท่งกลับที่เดิม
        if (!host?.querySelector("[data-popup]")) { resized = false; repaintRows(); }
      });
      section.addEventListener("pointercancel", () => { endResize(true); });
    };
    return { html, bind };
  }
  // ล้อเมาส์บน popup: popup เป็น position: fixed เบราว์เซอร์จึงส่งการเลื่อนไปที่ทั้งหน้า ไม่ใช่กล่องเลื่อนของแผนผัง
  // (หน้าเลื่อน แต่แผนผังไม่เลื่อน และ popup ค้างลอยอยู่) · popup ที่ยังเลื่อนในตัวเองได้ในทิศนั้น = เลื่อนตัวเอง
  // ไม่อย่างนั้นเลื่อนแผนผังแทน (การเลื่อนแผนผังปิด popup ตามกฎเดิม)
  function forwardPopupWheel(scroller, event) {
    const popup = event?.target?.closest?.(".gantt-popup");
    if (!popup || popup.classList.contains("is-sheet") || !scroller?.contains?.(popup)) return false;
    if (event.ctrlKey || event.metaKey) return false; // ซูมของเบราว์เซอร์ / pinch บนแทร็กแพด
    const dy = Number(event.deltaY) || 0;
    const dx = Number(event.deltaX) || 0;
    const canSelf = dy !== 0 && popup.scrollHeight > popup.clientHeight + 1
      && (dy < 0 ? popup.scrollTop > 0 : popup.scrollTop + popup.clientHeight < popup.scrollHeight - 1);
    if (canSelf) return false;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (scroller.clientHeight || 400) : 1;
    const sideways = event.shiftKey && !dx;
    const left = (sideways ? dy : dx) * unit;
    const top = (sideways ? 0 : dy) * unit;
    const room = (pos, size, view, d) => d < 0 ? (Number(pos) || 0) > 0 : d > 0 && (Number(pos) || 0) + (Number(view) || 0) < (Number(size) || 0) - 1;
    const chartMoves = room(scroller.scrollLeft, scroller.scrollWidth, scroller.clientWidth, left)
      || room(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight, top);
    if (!chartMoves) return false; // แผนผังเลื่อนต่อไม่ได้ในทิศนั้น = ปล่อยให้เบราว์เซอร์จัดการตามปกติ
    event.preventDefault?.();
    if (typeof scroller.scrollBy === "function") scroller.scrollBy({ left, top });
    else { scroller.scrollLeft += left; scroller.scrollTop += top; }
    return true;
  }
  // popup: จอแคบ = แผ่นล่างเต็มความกว้าง (position: fixed ไม่ถูกตัดด้วยกล่องเลื่อน) · จอกว้าง = ใต้แท่ง อยู่ในจอเสมอ
  function placePopup(popup, bar) {
    const sheet = Boolean(root.matchMedia?.(SHEET_QUERY)?.matches);
    popup.classList.toggle("is-sheet", sheet);
    popup.style.left = ""; popup.style.top = "";
    if (sheet) return;
    const rect = bar.getBoundingClientRect();
    const width = popup.offsetWidth || 340;
    const height = popup.offsetHeight || 0;
    const viewW = root.innerWidth || 1024;
    const viewH = root.innerHeight || 768;
    const left = Math.max(8, Math.min(rect.left, viewW - width - 8));
    const below = rect.bottom + 6;
    popup.style.left = `${Math.round(left)}px`;
    // ใต้แท่ง → เหนือแท่ง → ชิดล่างของจอ (popup สูงที่มีแผงแก้ต้องเห็นครบไม่ต้องเลื่อน)
    const above = rect.top - height - 6;
    popup.style.top = `${Math.round(below + height <= viewH - 8 ? below : above >= 8 ? above : Math.max(8, viewH - height - 8))}px`;
  }
  // ปุ่ม / ช่องค้นหา / ตัวเลือกแผนก: เปลี่ยน URL (ย้อนกลับได้) · ไม่ผูก blur
  function bindControls(section, urlFor, filters) {
    if (!section?.addEventListener) return;
    const go = (href) => { alertsOpen = false; if (typeof location !== "undefined") location.hash = href; };
    section.addEventListener("click", (event) => {
      const button = event.target?.closest?.("[data-gantt-go]");
      if (button) go(button.getAttribute("data-gantt-go"));
    });
    section.querySelector("[data-gantt-search]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = String(section.querySelector("#gantt-q")?.value ?? "").trim().slice(0, 100);
      go(urlFor({ q: value || null }));
    });
    section.querySelector("[data-gantt-dept]")?.addEventListener("change", (event) => go(urlFor({ gd: deptParam(event.target.value, filters.defaultDept) })));
    const alerts = section.querySelector("[data-gantt-alerts]");
    alerts?.addEventListener("toggle", () => { alertsOpen = alerts.open === true; });
    // แผงที่กางซ้อนบนแผนผัง (is-compact): แตะหรือย้ายโฟกัสออกนอกกล่อง = พับ (กฎเดียวกับ closePopup ของ app.js · ไม่ใช้ blur)
    //   ผูกกับ document ครั้งเดียวต่อกล่อง · กล่องที่ถูกวาดทับแล้ว (ไม่อยู่ในหน้า) ถอดตัวฟังออกเอง
    if (alerts?.classList?.contains("is-compact") && typeof document !== "undefined") {
      const outside = (event) => {
        if (!alerts.isConnected) { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("focusin", outside, true); return; }
        if (alerts.open && !alerts.contains(event.target)) { alerts.open = false; alertsOpen = false; }
      };
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("focusin", outside, true);
    }
  }

  // หน้า (หรือกล่องเลื่อนอื่นนอกแผนผัง) เลื่อน = ปิด popup ลอยของแผนผัง: popup เป็น position: fixed จะค้างลอยห่างจากแท่ง
  // (แผนผังข้อมูลจริงมักไม่มีแถวพอให้เลื่อนในตัว ล้อเมาส์จึงเลื่อนทั้งหน้า) · ไม่นับการเลื่อนในตัว popup เอง และแผ่นล่างบนมือถือ
  function closeFloatingOnScroll(event, doc) {
    const target = event?.target;
    if (target?.closest?.(".gantt-popup")) return 0;
    const open = [...(doc?.querySelectorAll?.(".gantt-popup[data-popup]:not([hidden])") ?? [])].filter((popup) => !popup.classList.contains("is-sheet"));
    open.forEach(closeOnePopup);
    return open.length;
  }
  let pageScrollBound = false;
  function bindPageScrollClose() {
    if (pageScrollBound || typeof document === "undefined" || !document.addEventListener) return;
    pageScrollBound = true;
    document.addEventListener("scroll", (event) => { closeFloatingOnScroll(event, document); }, { capture: true, passive: true });
  }
  // ปิด popup หนึ่งตัวด้วยกฎกลางของ app.js (ไม่มี = ซ่อนเองแล้วคืน aria-expanded ของปุ่มเจ้าของ)
  function closeOnePopup(popup) {
    if (typeof closePopup === "function") closePopup(popup);
    else { popup.hidden = true; popup.parentElement?.querySelector?.("[aria-expanded]")?.setAttribute("aria-expanded", "false"); }
  }
  // ---------- เฟส 3: ผูกมุมมองกำลังการผลิต (popup ของช่อง + หน้าต่างตั้งค่า) ----------
  // env = { capModel, model, capData, rights, labels, input, data, rules, now, holidays, dept, routeKey }
  function bindCapacity(section, env) {
    if (!section?.addEventListener) return;
    const scroller = section.querySelector("[data-gantt-cap-scroll]");
    const settings = capacitySettings(section.querySelector("[data-gantt-cap-host]"), env);
    const rowOf = (laneId) => arrayOf(env.capModel?.rows).find((row) => row.laneId === laneId) ?? null;
    function toggleCell(button) {
      const wrap = button.parentElement;
      let popup = [...wrap.children].find((child) => child.hasAttribute("data-popup")) ?? null;
      if (popup && !popup.hidden) { closeOnePopup(popup); return; }
      scroller?.querySelectorAll("[data-popup]:not([hidden])").forEach(closeOnePopup);
      const row = rowOf(button.getAttribute("data-lane"));
      const index = Number(button.getAttribute("data-week"));
      if (!row || !row.cells[index]) return;
      if (!popup) {
        popup = document.createElement("div");
        popup.className = "gantt-popup";
        popup.setAttribute("data-popup", "");
        popup.setAttribute("role", "dialog");
        popup.setAttribute("aria-label", "งานของกลุ่มเครื่องในสัปดาห์นี้");
        wrap.appendChild(popup);
      }
      popup.innerHTML = capCellPopupHtml(capCellView(row, index, env.capModel, env.model, env.capData, env.labels));
      popup.hidden = false;
      button.setAttribute("aria-expanded", "true");
      placePopup(popup, button);
    }
    scroller?.addEventListener("wheel", (event) => { forwardPopupWheel(scroller, event); }, { passive: false });
    bindPageScrollClose();
    scroller?.addEventListener("scroll", () => {
      const open = scroller.querySelector("[data-popup]:not([hidden])");
      if (open && !open.classList.contains("is-sheet")) closeOnePopup(open);
    }, { passive: true });
    section.addEventListener("click", (event) => {
      const target = event.target;
      if (!target?.closest || target.closest("[data-gantt-cap-host]")) return;
      if (target.closest("[data-gantt-cap-open]")) { settings.open(); return; }
      if (target.closest("[data-gantt-close]")) { const popup = target.closest("[data-popup]"); if (popup) closeOnePopup(popup); return; }
      if (target.closest("[data-popup]")) return;
      const cell = target.closest("[data-gantt-cap-cell]");
      if (cell) toggleCell(cell);
    });
    section.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || settings.escape()) return;
      const open = scroller?.querySelector("[data-popup]:not([hidden])");
      if (!open) return;
      const owner = open.parentElement.querySelector("[aria-expanded]");
      closeOnePopup(open);
      owner?.focus?.();
    });
  }
  // หน้าต่างตั้งค่ากลุ่มเครื่อง (data-popup เต็มจอในกรอบของ section · จอแคบ = แผ่นล่าง): กลุ่มเครื่อง · ค่าตั้งต้นของชิ้น · OT
  //   ทุกการบันทึก: ตรวจค่า → หน้าต่างยืนยันในกรอบเดียวกัน (ผลกระทบ + เหตุผล จำเป็น) → app_gantt_capacity_save → กลับมาที่การตั้งค่าด้วยข้อมูลล่าสุด
  //   ปิดหน้าต่างหลังบันทึกแล้ว = วาดหน้าใหม่ครั้งเดียว (ระหว่างเปิดอยู่หน้าไม่ถูกวาดทับ) · ไม่ปิดจาก blur
  function capacitySettings(host, env) {
    if (!host || !arrayOf(env.rights?.depts).length) return { open() {}, escape: () => false };
    const D = () => root.MNP_GANTT_DATA;
    const capNow = () => { try { const state = D()?.capacity?.(); return state?.status === "ready" && state.data ? state.data : env.capData; } catch { return env.capData; } };
    const st = { dept: env.rights.depts.includes(env.dept) ? env.dept : env.rights.depts[0], form: null, itemQuery: "", error: "", otDraft: null, pending: null, dirty: false };
    const itemNames = new Map(arrayOf(env.data?.items).filter((item) => item?.code).map((item) => [String(item.code), String(item.name ?? "")]));
    let popup = null;
    const view = () => {
      const cap = capNow();
      return { cap, dept: st.dept, depts: env.rights.depts, labels: env.labels, form: st.form, itemQuery: st.itemQuery, itemCodes: deptItemCodes(env.data, env.rules, cap, st.dept), itemNames, now: env.now, error: st.error, otDraft: st.otDraft };
    };
    const paint = () => { if (!popup) return; st.pending = null; popup.innerHTML = capSettingsHtml(view()); };
    const showError = (message) => {
      st.error = message;
      const node = popup?.querySelector(".gantt-confirm-error");
      if (!node) return;
      node.textContent = message;
      node.hidden = !message;
      node.scrollIntoView?.({ block: "nearest" });
    };
    function open() {
      host.innerHTML = "";
      popup = document.createElement("div");
      popup.className = "gantt-confirm gantt-cap-modal";
      popup.setAttribute("data-popup", "");
      popup.setAttribute("role", "dialog");
      popup.setAttribute("aria-modal", "true");
      popup.setAttribute("aria-label", "ตั้งค่ากลุ่มเครื่อง");
      host.appendChild(popup);
      Object.assign(st, { form: null, error: "", otDraft: null, pending: null });
      paint();
      popup.addEventListener("click", onClick);
      popup.addEventListener("change", onChange);
      popup.addEventListener("input", onInput);
      popup.addEventListener("popup-close", close); // กฎกลางของ app.js ปิดให้ (ไม่น่าเกิด: หน้าต่างคลุมทั้งจอ)
      popup.querySelector("[data-gantt-cap-close]")?.focus?.();
    }
    function close() {
      if (!popup) return;
      popup = null;
      host.innerHTML = "";
      if (st.dirty) { st.dirty = false; repaintIfStill(env.routeKey); }
    }
    function escape() {
      if (!popup) return false;
      if (st.pending) paint(); else close();
      return true;
    }
    function groupPayload() {
      const form = popup.querySelector("[data-gantt-cap-form]");
      const id = form?.getAttribute("data-gantt-cap-form") || null;
      const payload = {
        dept: st.dept, name: String(popup.querySelector("[data-gantt-cap-name]")?.value ?? "").trim(),
        machineIds: [...popup.querySelectorAll("[data-gantt-cap-machine]")].filter((box) => box.checked).map((box) => String(box.value)),
        units: Number(popup.querySelector("[data-gantt-cap-units]")?.value),
      };
      if (id) payload.id = id;
      const active = popup.querySelector("[data-gantt-cap-active]");
      if (active) payload.active = active.checked === true;
      return payload;
    }
    function overtimePayload() {
      const hours = String(popup.querySelector("[data-gantt-cap-ot-hours]")?.value ?? "").trim();
      return { groupId: String(popup.querySelector("[data-gantt-cap-ot-group]")?.value ?? ""), date: String(popup.querySelector("[data-gantt-cap-ot-date]")?.value ?? ""), hours: hours === "" ? NaN : Number(hours) };
    }
    // ตรวจค่า → หน้าต่างยืนยัน (ผลกระทบคำนวณจากกำลังการผลิตก่อน / หลังแก้ บนข้อมูลเดียวกับหน้า)
    function ask(kind, payload, keep) {
      const cap = capNow();
      if (keep === "group" && st.form) st.form = { ...st.form, draft: payload };
      if (keep === "overtime") st.otDraft = payload;
      const problem = capacityChangeProblem(kind, payload, cap, { now: env.now, holidays: env.holidays });
      if (problem) { showError(problem); return; }
      let impact = [];
      try {
        const before = engine().buildSchedule({ ...env.input, capacity: cap });
        const after = engine().buildSchedule({ ...env.input, capacity: applyCapacityChange(cap, kind, payload) });
        impact = engine().compareSchedules(before, after);
      } catch { impact = []; }
      st.error = "";
      popup.innerHTML = confirmHtml({ title: capacityChangeTitle(kind, payload, cap, env.labels), ...impactText(impact, env.model) });
      st.pending = { kind, payload };
      popup.querySelector("[data-gantt-reason]")?.focus?.();
    }
    async function confirm() {
      const pending = st.pending;
      const panel = popup;
      if (!pending || !panel) return;
      const reason = panel.querySelector("[data-gantt-reason]");
      const error = panel.querySelector(".gantt-confirm-error");
      const show = (message) => { if (error) { error.textContent = message; error.hidden = false; } };
      const data = D();
      const clean = data?.cleanReason ? data.cleanReason(reason?.value) : String(reason?.value ?? "").trim();
      if (!clean) { show(capText("GANTT_REASON_REQUIRED")); reason?.focus?.(); return; }
      if (!data?.saveCapacity) { show("บันทึกไม่ได้ในหน้านี้"); return; }
      const buttons = [...panel.querySelectorAll("button")];
      buttons.forEach((button) => { button.disabled = true; });
      const saved = await data.saveCapacity(pending.kind, pending.payload, clean);
      if (popup !== panel) return; // ปิดหน้าต่างไปแล้ว
      if (saved.ok) {
        st.dirty = true;
        if (pending.kind === "group") st.form = null;
        if (pending.kind === "overtime") st.otDraft = null;
        st.error = "";
        toast("บันทึกแล้ว");
        paint();
        return;
      }
      buttons.forEach((button) => { button.disabled = false; });
      show(saved.message);
    }
    async function onClick(event) {
      const target = event.target;
      if (!target?.closest) return;
      if (target === popup) { if (st.pending) paint(); else close(); return; } // แตะพื้นหลัง
      if (target.closest("[data-gantt-cap-close]")) { close(); return; }
      if (st.pending) {
        if (target.closest("[data-gantt-cancel]")) paint();
        else if (target.closest("[data-gantt-confirm]")) await confirm();
        return;
      }
      const tab = target.closest("[data-gantt-cap-dept]");
      if (tab) { Object.assign(st, { dept: tab.getAttribute("data-gantt-cap-dept"), form: null, error: "", itemQuery: "", otDraft: null }); paint(); return; }
      const edit = target.closest("[data-gantt-cap-edit]");
      if (edit) { st.form = { id: edit.getAttribute("data-gantt-cap-edit") || null, draft: null }; st.error = ""; paint(); popup.querySelector("[data-gantt-cap-name]")?.focus?.(); return; }
      if (target.closest("[data-gantt-cap-cancel]")) { st.form = null; st.error = ""; paint(); return; }
      const save = target.closest("[data-gantt-cap-save]");
      if (save) {
        const kind = save.getAttribute("data-gantt-cap-save");
        if (kind === "group") ask("group", groupPayload(), "group");
        else if (kind === "overtime") ask("overtime", overtimePayload(), "overtime");
        return;
      }
      const remove = target.closest("[data-gantt-cap-ot-del]");
      if (remove) ask("overtime", { groupId: remove.getAttribute("data-gantt-cap-ot-del"), date: remove.getAttribute("data-date"), hours: 0 });
    }
    function onChange(event) {
      const target = event.target;
      if (!target?.hasAttribute || st.pending) return;
      if (target.hasAttribute("data-gantt-cap-machine")) {
        const count = [...popup.querySelectorAll("[data-gantt-cap-machine]")].filter((box) => box.checked).length;
        const units = popup.querySelector("[data-gantt-cap-units]");
        if (units) { if (count) units.value = String(count); units.disabled = count > 0; }
        return;
      }
      if (target.hasAttribute("data-gantt-cap-item")) ask("item_group", { dept: st.dept, itemCode: target.getAttribute("data-gantt-cap-item"), groupId: target.value || null });
    }
    function onInput(event) {
      const target = event.target;
      if (!target?.hasAttribute) return;
      if (target.hasAttribute("data-gantt-cap-q")) {
        st.itemQuery = String(target.value ?? "").slice(0, 60);
        const list = popup.querySelector("[data-gantt-cap-items]");
        if (list) list.innerHTML = capItemsHtml(view());
        return;
      }
      if (target.hasAttribute("data-gantt-cap-msearch")) {
        const query = String(target.value ?? "").trim().toLowerCase();
        popup.querySelectorAll("[data-gantt-cap-mrow]").forEach((row) => { row.hidden = Boolean(query) && !String(row.getAttribute("data-gantt-cap-mrow")).includes(query); });
      }
    }
    return { open, escape };
  }

  // ---------- เฟส 4 M2: ลองจัดแผน · ส่งออก · แผนตั้งต้น (ส่วนล้าง ไม่แตะ DOM เว้นตัวผูกท้ายส่วน) ----------
  const TRIAL_MAX = 30; // รายการที่ลองซ้อนกันได้
  const TRIAL_ITEMS_MAX = 500; // ตัวเลือกสินค้าของใบสมมติ
  const TRIAL_PROBLEM_TEXT = Object.freeze({
    "not-waiting": "งานนี้ไม่อยู่ในคิวที่รอทำแล้ว จึงไม่ได้ใช้",
    invalid: "ค่าที่ลองไม่ถูกต้อง จึงไม่ได้ใช้",
    "no-item": "ไม่พบรหัสสินค้านี้",
    missing: "BOM ของสินค้านี้อ้างชิ้นที่ไม่มีในทะเบียน",
    "no-rules": "หน้านี้คำนวณใบสมมติไม่ได้",
    "no-capacity": "ยังไม่มีข้อมูลกลุ่มเครื่อง",
  });
  const TRIAL_HELP = "ไม่บันทึก · เลิกลอง โหลดหน้าใหม่ หรือเปลี่ยนผู้ใช้ = ทิ้งการลองแก้ทั้งหมด";
  // สินค้าที่ทำใบสมมติได้: สินค้าสำเร็จรูปที่มี BOM อนุมัติแล้ว เรียงตามรหัส
  function trialOrderItems(data) {
    const approved = new Set(arrayOf(data?.boms).filter((bom) => bom?.status === "approved").map((bom) => bom.itemCode));
    return arrayOf(data?.items).filter((item) => item?.code && item.kind === "FG" && approved.has(item.code))
      .sort((a, b) => textCompare(String(a.code), String(b.code))).slice(0, TRIAL_ITEMS_MAX);
  }
  // ชื่องานสั้น: รหัสสินค้า (เลขใบ)
  function jobText(jobId, model) {
    const stage = model.stageById.get(String(jobId ?? ""));
    const order = model.orderById.get(stage?.orderId);
    return `${stage?.itemCode || jobId || ""}${order?.no ? ` (${order.no})` : ""}`;
  }
  // รายการที่ลองหนึ่งรายการ → ข้อความ (คำเดียวกับหัวข้อของหน้าต่างยืนยันของการแก้จริง) · cap = กำลังการผลิตที่ใช้ลอง (ชื่อกลุ่มเครื่อง)
  function trialText(trial, model, labels, cap) {
    const dept = labels.dept?.[trial?.dept] ?? trial?.dept ?? "";
    const job = jobText(trial?.jobId, model);
    const groupName = (id) => String(arrayOf(cap?.groups).find((group) => String(group.id) === String(id))?.name ?? "");
    if (trial?.kind === "move") return `ย้าย ${job} ในคิว ${dept} ไป${QUEUE_LABEL} ${num(trial.to) + 1}`;
    if (trial?.kind === "urgent") return trial.value ? `ตั้ง ${job} เป็นงานด่วน` : `ยกเลิกงานด่วนของ ${job}`;
    if (trial?.kind === "date") return trial.value ? `ตั้งเริ่มได้ไม่ก่อน ${dateText(trial.value)} ให้ ${job}` : `ล้างวันเริ่มได้ไม่ก่อนของ ${job}`;
    if (trial?.kind === "group") return trial.value ? `ให้ ${job} ใช้กลุ่มเครื่อง ${groupName(trial.value) || "ที่เลือก"}` : `ให้ ${job} ใช้กลุ่มเครื่อง${DEFAULT_GROUP_TEXT}`;
    if (trial?.kind === "days") return trial.days === null || trial.days === undefined ? `ล้างจำนวนวันที่กำหนดเองของ ${job}` : `ให้ ${job} ใช้ ${trial.days} วันทำงาน`;
    if (trial?.kind === "overtime") return Number(trial.hours) > 0 ? `OT ${groupName(trial.groupId)} วันที่ ${dateText(trial.date)} ${fmtQty(trial.hours)} ชม. ต่อเครื่อง` : `ไม่มี OT ของ ${groupName(trial.groupId)} วันที่ ${dateText(trial.date)}`;
    if (trial?.kind === "order") return `${trial.orderId ?? engine().TRIAL_ORDER_PREFIX ?? "ใบสมมติ"}: ${trial.itemCode ?? ""} ${fmtQty(trial.qty)} · ส่งเข้าคลัง ${dateText(trial.whDue)}`;
    return "การลองแก้";
  }
  // กล่องลองจัดแผน: run = engine.whatIf · items = รายการที่ลอง (+ เหตุที่ใช้ไม่ได้) · impact = ใบที่เสร็จช้าลง / เลยกำหนด + วันเสร็จของใบสมมติ
  function trialPanelModel(run, trials, model, labels, cap, max = 8) {
    const problems = new Map(arrayOf(run?.problems).map((row) => [row.index, row.code]));
    const orderIds = arrayOf(run?.orderIds);
    let next = 0;
    const items = arrayOf(trials).map((trial, index) => {
      const orderId = trial?.kind === "order" && !problems.has(index) ? orderIds[next++] ?? null : null;
      const code = problems.get(index);
      return { index, text: trialText(orderId ? { ...trial, orderId } : trial, model, labels, cap), problem: code ? TRIAL_PROBLEM_TEXT[code] ?? TRIAL_PROBLEM_TEXT.invalid : "" };
    });
    const impact = impactText(run?.impact, model, max);
    const made = arrayOf(run?.trialOrders).map((row) => `${row.id}: เสร็จ ${fmtDate(row.finish)}${row.late ? ` · เลยกำหนดส่งเข้าคลัง ${Math.max(0, num(row.daysLate))} วัน` : " · ทันกำหนดส่งเข้าคลัง"}`);
    return { items, impact: [...impact.impact, ...made], worse: impact.worse || arrayOf(run?.trialOrders).some((row) => row.late) };
  }
  // s = { view (trialPanelModel), items (สินค้าของใบสมมติ), groups ([{ id, label }] กลุ่มเครื่องที่ลอง OT ได้), now, labels }
  function trialPanelHtml(s) {
    const view = s.view;
    const nowMs = Number.isFinite(s.now) ? s.now : Date.now();
    const list = view.items.length
      ? `<ol class="gantt-trial-list">${view.items.map((item) => `<li${item.problem ? ` class="is-skipped"` : ""}><span class="gantt-trial-text">${esc(item.text)}${item.problem ? `<span class="gantt-trial-skip">${esc(item.problem)}</span>` : ""}</span><button type="button" class="gantt-popup-close" data-gantt-trial-del="${esc(item.index)}" aria-label="${esc(`เอาออก: ${item.text}`)}" title="เอาออก">×</button></li>`).join("")}</ol>`
      : `<p class="gantt-note">ยังไม่ได้ลองแก้ · แตะแท่งงานในมุมมองตามแผนกเพื่อลองย้ายคิว ตั้งงานด่วน วันเริ่ม หรือกลุ่มเครื่อง</p>`;
    const impact = view.items.length ? `<div class="gantt-impact${view.worse ? " is-worse" : ""}"><p class="gantt-impact-head">ผลต่อใบสั่งผลิต</p><ul>${view.impact.map((line) => `<li>${esc(line)}</li>`).join("")}</ul></div>` : "";
    const forms = [];
    if (arrayOf(s.items).length) {
      const options = s.items.map((item) => `<option value="${esc(item.code)}">${esc([item.code, item.name].filter(Boolean).join(" · "))}</option>`).join("");
      forms.push(`<details class="gantt-trial-form"><summary>เพิ่มใบสมมติ</summary><div class="gantt-edit-row">`
        + `<label class="gantt-edit-field"><span>สินค้า (จำเป็น)</span><select class="select" data-gantt-trial-item>${options}</select></label>`
        + `<label class="gantt-edit-field"><span>จำนวน (จำเป็น)</span><input class="input" type="number" inputmode="decimal" min="1" step="1" data-gantt-trial-qty /></label>`
        + `<label class="gantt-edit-field"><span>กำหนดส่งเข้าคลัง (จำเป็น)</span><input class="input" type="date" min="${dayKey(nowMs)}" max="${dayKey(nowMs + 730 * DAY)}" value="${dayKey(nowMs + 14 * DAY)}" data-gantt-trial-due /></label>`
        + `<button type="button" class="btn rf-btn secondary" data-gantt-trial-add="order">เพิ่มใบสมมติ</button></div></details>`);
    }
    if (arrayOf(s.groups).length) {
      const options = s.groups.map((group) => `<option value="${esc(group.id)}">${esc(group.label)}</option>`).join("");
      forms.push(`<details class="gantt-trial-form"><summary>ลอง OT</summary><div class="gantt-edit-row">`
        + `<label class="gantt-edit-field"><span>กลุ่มเครื่อง</span><select class="select" data-gantt-trial-group>${options}</select></label>`
        + `<label class="gantt-edit-field"><span>วันที่</span><input class="input" type="date" min="${dayKey(nowMs - 7 * DAY)}" max="${dayKey(nowMs + 366 * DAY)}" value="${dayKey(nowMs)}" data-gantt-trial-date /></label>`
        + `<label class="gantt-edit-field" title="${esc(OT_RULE_HELP)}"><span>ชั่วโมงต่อเครื่อง</span><input class="input" type="number" inputmode="decimal" min="0" max="8" step="0.5" data-gantt-trial-hours /></label>`
        + `<button type="button" class="btn rf-btn secondary" data-gantt-trial-add="overtime">ลอง OT</button></div></details>`);
    }
    const clear = view.items.length ? `<button type="button" class="btn rf-btn secondary" data-gantt-trial-clear>ล้างทั้งหมด</button>` : "";
    return `<section class="gantt-trial" aria-labelledby="gantt-trial-title"><div class="gantt-trial-head"><h2 class="gantt-trial-title" id="gantt-trial-title">ลองจัดแผน <span class="gantt-trial-tag" title="${esc(TRIAL_HELP)}">ไม่บันทึก</span></h2>${clear}</div>${list}${impact}${forms.length ? `<div class="gantt-trial-forms">${forms.join("")}</div>` : ""}</section>`;
  }
  // แท่งจางของแผนก่อนลองจัด: แถวงาน / แถวรวม = ช่วงของงานเดียวกันในแผนเดิม · หัวกลุ่มของใบ = ช่วงของใบในแผนเดิม · วันเท่าเดิม / ไม่มีในแผนเดิม (ใบสมมติ) = null
  function ghostLookup(before) {
    const stages = new Map(arrayOf(before?.stages).map((stage) => [stage.id, stage]));
    const orders = new Map(arrayOf(before?.orders).map((row) => [row.id, row]));
    return (row) => {
      let start;
      let finish;
      if (row?.kind === "order") {
        const order = orders.get(row.orderId);
        if (!order) return null;
        start = order.start;
        finish = order.finish;
      } else {
        const list = arrayOf(row?.stages).map((stage) => stages.get(stage?.id)).filter(Boolean);
        if (!list.length || list.length !== arrayOf(row?.stages).length) return null;
        start = Math.min(...list.map((stage) => stage.plannedStart));
        finish = Math.max(...list.map((stage) => stage.plannedFinish));
      }
      if (!Number.isFinite(start) || !Number.isFinite(finish) || (start === row.start && finish === row.finish)) return null;
      return { start, finish };
    };
  }

  // ส่งออก CSV: วันเวลาเป็นเวลากรุงเทพ ("YYYY-MM-DD" / "YYYY-MM-DD HH:MM") · ตัวเลขดิบ (ไม่มีตัวคั่นหลักพัน) · rules.toCsv ใส่ BOM และกันสูตร
  const csvDay = (ms) => (Number.isFinite(ms) ? dayKey(ms) : "");
  const csvTime = (ms) => (Number.isFinite(ms) ? `${dayKey(ms)} ${fmtTime(ms)}` : "");
  const csvNum = (value) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? "" : Math.round(Number(value) * 100) / 100);
  const SOURCE_TEXT = Object.freeze({ standard: "เวลามาตรฐาน", fallback: "ค่าตั้งต้น", fixed: "วันคงที่ของแผนก", manual: MANUAL_NOTE });
  const EXPORT_NAMES = Object.freeze({ plan: "แผนผลิต", late: "ใบช้า-เสี่ยง", load: "ภาระกลุ่มเครื่อง", actual: "ทำจริงเทียบแผน", history: "ประวัติการแก้แผน" });
  // รายการในเมนูส่งออก: load เฉพาะเมื่อมีกำลังการผลิต · history เฉพาะผู้อ่านประวัติได้ · actual บอกแผนตั้งต้นเมื่อฐานข้อมูลส่งมา
  function exportItems(env) {
    const items = [{ id: "plan", label: "CSV แผนผลิต" }, { id: "late", label: "CSV ใบช้า / เสี่ยง" }];
    if (env.input?.capacity) items.push({ id: "load", label: "CSV ภาระต่อกลุ่มเครื่อง" });
    items.push({ id: "actual", label: Array.isArray(env.baselines) ? "CSV ทำจริงเทียบกำหนด / แผนตั้งต้น" : "CSV ทำจริงเทียบกำหนด" });
    if (Array.isArray(env.changes)) items.push({ id: "history", label: "CSV ประวัติการแก้" });
    return items;
  }
  // แถวของ CSV หนึ่งชุด (แถวแรก = หัวคอลัมน์) · env = { result, input, model, labels, uoms, baselines (null = ฐานข้อมูลเก่า), changes (null = อ่านไม่ได้), jobs, dept, now, trial }
  //   → { name (ชื่อไฟล์), rows } · ใช้ไม่ได้ (เช่นไม่มีกำลังการผลิต) = null
  function reportCsv(kind, env) {
    const E = engine();
    const labels = env.labels ?? {};
    const deptName = (dept) => labels.dept?.[dept] ?? dept ?? "";
    const orderNo = (id) => env.model?.orderById?.get(id)?.no ?? id ?? "";
    const itemName = (row) => (row.synthetic ? row.name : env.model?.itemNames?.get(row.itemCode) || row.name || "");
    const inDept = (dept) => !env.dept || dept === env.dept;
    const name = `${EXPORT_NAMES[kind] ?? "แผนผลิต"}${env.dept ? `-${env.dept}` : ""}${env.trial ? "-ลองจัดแผน" : ""}-${csvDay(Number.isFinite(env.now) ? env.now : Date.now())}.csv`;
    if (kind === "plan") {
      const rows = [["เลขใบสั่งผลิต", "ลูกค้า", "กำหนดส่งเข้าคลัง", "แผนก", "รหัสสินค้า", "ชื่อสินค้า / ช่วง", "จำนวนแผน", "ทำแล้ว", "หน่วย", "เริ่มตามแผน", "เสร็จตามแผน", "กำหนดเสร็จของแผนก", "สถานะ", "เวลาแผน"]];
      for (const row of E.planReportRows(env.result)) {
        if (!inDept(row.dept)) continue;
        rows.push([orderNo(row.orderId), row.customer, csvDay(row.whDue), deptName(row.dept), row.synthetic ? "" : row.itemCode ?? "", itemName(row),
          row.synthetic ? "" : csvNum(row.qtyPlanned), row.synthetic ? "" : csvNum(row.qtyDone), row.synthetic ? "" : uomText(row.uom, env.uoms),
          csvTime(row.plannedStart), csvTime(row.plannedFinish), row.synthetic ? "" : csvDay(row.dueAt), `${STATE_LABEL[row.state] ?? row.state ?? ""}${row.hold ? " · พักงาน" : ""}`, SOURCE_TEXT[row.source] ?? ""]);
      }
      return { name, rows };
    }
    if (kind === "late") {
      const rows = [["เลขใบสั่งผลิต", "ลูกค้า", "กำหนดส่งเข้าคลัง", "เสร็จตามแผน", "ช้ากว่ากำหนด (วัน)", "แผนกที่เสี่ยง / ช้า", "ทำแล้ว (%)"]];
      for (const row of E.lateReportRows(env.result)) {
        if (env.dept && !row.riskDepts.includes(env.dept)) continue;
        rows.push([orderNo(row.orderId), row.customer, csvDay(row.whDue), csvTime(row.finish), row.late ? row.daysLate : 0, row.riskDepts.map(deptName).join(" · "), Math.round(num(row.progress) * 100)]);
      }
      return { name, rows };
    }
    if (kind === "load") {
      if (!env.input?.capacity) return null;
      const rows = [["แผนก", "กลุ่มเครื่อง", "จำนวนเครื่อง", "สัปดาห์ (เริ่มวันจันทร์)", "ภาระ (ชม.)", "กำลัง (ชม.)", "OT (ชม. ต่อเครื่อง)", "ภาระ (%)", "คอขวด 4 สัปดาห์"]];
      for (const row of E.loadReportRows(E.capacityLoad(env.result, env.input, { weeks: CAP_WEEKS }))) {
        if (!inDept(row.dept)) continue;
        rows.push([deptName(row.dept), row.lane, row.units, csvDay(row.weekStart), csvNum(row.loadHours), csvNum(row.availableHours), csvNum(row.otHours), row.pct === null || row.pct === undefined ? "" : Math.round(row.pct), row.bottleneck ? "ใช่" : ""]);
      }
      return { name, rows };
    }
    if (kind === "actual") {
      const withBase = Array.isArray(env.baselines);
      const head = ["เลขใบสั่งผลิต", "ลูกค้า", "แผนก", "รหัสสินค้า", "จำนวนแผน", "ทำแล้ว", "หน่วย", "เริ่มจริง", "เสร็จจริง", "เริ่มตามแผน", "เสร็จตามแผน", "กำหนดเสร็จ", "เสร็จเทียบกำหนด (วัน · + = ช้า)"];
      const rows = [withBase ? [...head, "แผนตั้งต้น เริ่ม", "แผนตั้งต้น เสร็จ", "เสร็จเทียบแผนตั้งต้น (วัน · + = ช้า)"] : head];
      for (const row of E.baselineReportRows(env.result, withBase ? env.baselines : [])) {
        if (!inDept(row.dept)) continue;
        const line = [orderNo(row.orderId), row.customer, deptName(row.dept), row.itemCode ?? "", csvNum(row.qtyPlanned), csvNum(row.qtyDone), uomText(row.uom, env.uoms),
          csvTime(row.actualStart), csvTime(row.actualFinish), csvTime(row.plannedStart), csvTime(row.plannedFinish), csvDay(row.dueAt ?? row.whDue), row.vsDue ?? ""];
        rows.push(withBase ? [...line, csvTime(row.baselineStart), csvTime(row.baselineFinish), row.vsBaseline ?? ""] : line);
      }
      return { name, rows };
    }
    if (kind === "history") {
      if (!Array.isArray(env.changes)) return null;
      const rows = [["เวลา", "ผู้แก้", "แผนก", "เลขใบสั่งผลิต", "งาน / เรื่อง", "รหัสสินค้า", "การแก้", "เหตุผล"]];
      for (const row of E.historyReportRows(env.changes, env.jobs)) {
        if (!inDept(row.dept)) continue;
        rows.push([csvTime(row.at), row.by, deptName(row.dept), row.orderId, row.jobId || subjectText(row.subject), row.itemCode, changeText(row), row.reason]);
      }
      return { name, rows };
    }
    return null;
  }
  // ปุ่มส่งออก + เมนู (data-popup ในกรอบเดียวกับปุ่ม · ปิดด้วยกฎกลาง closePopup)
  function exportMenuHtml(items) {
    const entries = [...items.map((item) => `<button type="button" role="menuitem" data-gantt-export-item="${esc(item.id)}">${esc(item.label)}</button>`), `<button type="button" role="menuitem" data-gantt-print>พิมพ์มุมมองนี้</button>`];
    return `<div class="gantt-export"><button type="button" class="btn rf-btn secondary" data-gantt-export aria-haspopup="menu" aria-expanded="false">${icon("download")}ส่งออก</button><div class="gantt-export-menu" data-popup role="menu" aria-label="ส่งออก" hidden>${entries.join("")}</div></div>`;
  }

  // แผนตั้งต้น: ฝ่ายวางแผน (rights.baseline ของฐานข้อมูล + canPlanOrders ของหน้า) และฐานข้อมูลส่ง baselines มา (ฐานเก่า = ไม่มี)
  function baselineRights(planData, user, helpers) {
    return Array.isArray(planData?.baselines) && planData?.rights?.baseline === true && Boolean(user) && typeof helpers?.canPlanOrders === "function" && helpers.canPlanOrders(user) === true;
  }
  // ข้อความของหน้าต่างเก็บแผนตั้งต้น: jobs = engine.baselineCandidates · งานที่มีแผนตั้งต้นแล้ว = เก็บทับ (ต้องมีเหตุผล)
  function baselineAsk(jobs, baselines, { orderNo = "" } = {}) {
    const index = baselines instanceof Map ? baselines : engine().baselineIndex(baselines);
    const list = arrayOf(jobs);
    const replace = list.filter((job) => index.has(String(job.jobId))).length;
    const title = orderNo ? `เก็บแผนตั้งต้นของใบ ${orderNo} จากแผนวันนี้ (${list.length} งาน)` : `เก็บแผนตั้งต้นของ ${list.length} งานที่ยังไม่มี จากแผนวันนี้`;
    return { title, lines: replace ? [`${replace} งานมีแผนตั้งต้นแล้ว จะถูกแทนด้วยแผนวันนี้`] : [], needReason: replace > 0 };
  }
  function baselineConfirmHtml(ask) {
    const reason = ask.needReason ? `<label class="gantt-edit-field gantt-reason"><span>เหตุผลที่เก็บทับ (จำเป็น)</span><textarea class="input" rows="2" maxlength="500" data-gantt-reason aria-describedby="gantt-baseline-error"></textarea></label>` : "";
    return `<div class="gantt-confirm-panel"><h2 class="gantt-confirm-title">${esc(ask.title)}</h2>${ask.lines.length ? `<ul class="gantt-baseline-lines">${ask.lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : ""}${reason}`
      + `<p class="gantt-confirm-error" id="gantt-baseline-error" role="alert" hidden></p><div class="gantt-confirm-actions"><button type="button" class="btn rf-btn secondary" data-gantt-cancel>ยกเลิก</button><button type="button" class="btn rf-btn" data-gantt-confirm>เก็บแผนตั้งต้น</button></div></div>`;
  }
  const baselineButtonHtml = (count) => `<button type="button" class="btn rf-btn secondary gantt-baseline-btn" data-gantt-baseline aria-haspopup="dialog" title="เก็บวันเริ่ม / เสร็จตามแผนวันนี้ของงานที่ยังเปิดอยู่และยังไม่มีแผนตั้งต้น ไว้เทียบภายหลัง">${icon("calendar")}เก็บแผนตั้งต้น <span class="gantt-count">${esc(count)}</span></button>`;

  // ---------- เฟส 4 M2: ตัวผูก (DOM) ----------
  // ลองจัดแผนอยู่ในหน่วยความจำของหน้าเท่านั้น (ไม่ใช่ URL / storage): key = เส้นทาง + แผนกตั้งต้น + ผู้ใช้ · key เปลี่ยน = ทิ้งทั้งหมด
  const trialMemory = { key: null, on: false, trials: [] };
  const trialKey = (routeKey, dept, user) => [routeKey ?? "", dept ?? "", user?.id ?? "", user?.name ?? "", user?.role ?? "", user?.dept ?? ""].join("|");
  function trialSession(key) {
    if (trialMemory.key !== key) Object.assign(trialMemory, { key, on: false, trials: [] });
    return trialMemory;
  }
  // วาดหน้าใหม่ทันที (การกดของผู้ใช้ในโหมดลองจัด · ไม่ต้องรอข้อมูล)
  function repaintNow(routeKey) {
    try { if (typeof renderRoute === "function" && routeKeyNow() === routeKey) renderRoute(); } catch { /* ออกจากหน้าแล้ว */ }
  }
  function addTrial(trial, routeKey) {
    if (trialMemory.trials.length >= TRIAL_MAX) { toast(`ลองแก้ได้ไม่เกิน ${TRIAL_MAX} รายการ ล้างบางรายการก่อน`, "error"); return false; }
    trialMemory.trials = [...trialMemory.trials, trial];
    repaintNow(routeKey);
    return true;
  }
  function downloadCsv(name, csv) {
    if (typeof Blob === "undefined" || typeof URL?.createObjectURL !== "function" || typeof document?.createElement !== "function") return;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  // พิมพ์มุมมองนี้ (A4 แนวนอน): ซ่อนแถบเครื่องมือ / เมนูข้างในกฎ @media print ของ html.gantt-printing · ย่อแผนผังให้พอดีกว้างกระดาษ (ไม่ต่ำกว่า 30%)
  //   ชั้นนี้มีผลเฉพาะตอนพิมพ์ จึงเอาออกเมื่อ afterprint (ไม่มี afterprint = ค้างไว้ก็ไม่เปลี่ยนหน้าจอ)
  const PRINT_WIDTH_PX = 1060; // 297 มม. − ขอบ 16 มม. ที่ 96 dpi
  function printView(section) {
    if (typeof root.print !== "function" || typeof document === "undefined") return;
    const page = document.documentElement;
    const wide = section.querySelector(".gantt-inner, .gantt-cap-table");
    const width = wide?.scrollWidth || 0;
    section.style.setProperty("--gantt-print-zoom", String(width > PRINT_WIDTH_PX ? Math.max(0.3, Math.round((PRINT_WIDTH_PX / width) * 1000) / 1000) : 1));
    page.classList.add("gantt-printing");
    const done = () => { page.classList.remove("gantt-printing"); section.style.removeProperty("--gantt-print-zoom"); root.removeEventListener?.("afterprint", done); };
    root.addEventListener?.("afterprint", done);
    root.print();
  }
  // env = { routeKey, rules, report (env ของ reportCsv), trial: { run, cap, groups } | null, input (ข้อมูลจริง), now, holidays,
  //   baseline: { can, jobs, index, result, orderNo(id) } }
  // ---------- งานค้าง (20270220010000): ค่าตั้งต้นของแผนผลิต ----------
  // ฝ่ายวางแผน · ผู้จัดการโรงงาน · admin (rights.settings จากฐานข้อมูล) แก้วันคงที่ของ ST / SR / QA / WH และวันสำรองของ RB / GR / PT / BG / PK (0–30 ทีละครึ่งวัน)
  //   หน้าต่างเดียว (data-popup เต็มจอ · จอแคบ = แผ่นล่าง): ตัวเลข 9 ช่อง + เหตุผล (จำเป็น) + ประวัติการแก้ · บันทึกแล้ววาดแผนใหม่ทันที (แผนคำนวณใหม่ทุกครั้งที่วาด)
  const SETTING_FIXED = Object.freeze(["ST", "SR", "QA", "WH"]);
  const SETTING_FALLBACK = Object.freeze(["RB", "GR", "PT", "BG", "PK"]);
  const settingsButtonHtml = () => `<button type="button" class="btn rf-btn secondary" data-gantt-settings-open aria-haspopup="dialog">${icon("settings")}ค่าตั้งต้นของแผน</button>`;
  // ข้อความของค่าที่เปลี่ยนในแถวประวัติ (เฉพาะช่องที่ต่างกัน): "SR 1 → 0.5 วัน"
  function settingsChangeText(row) {
    const parts = [];
    for (const [group, keys] of [["fixedDays", SETTING_FIXED], ["fallbackDays", SETTING_FALLBACK]]) {
      for (const key of keys) {
        const before = row.oldValue?.[group]?.[key];
        const after = row.newValue?.[group]?.[key];
        if (before === after || after === undefined) continue;
        const name = group === "fallbackDays" ? `${key} (สำรอง)` : key;
        parts.push(`${name} ${before ?? "-"} → ${after} วัน`);
      }
    }
    return parts.join(" · ") || "แก้ค่าตั้งต้น";
  }
  function settingsDialogHtml(settings, labels, values = null, error = "") {
    const value = (group, key) => values?.[group]?.[key] ?? settings[group][key];
    const field = (group, key) => {
      const name = labels.dept?.[key] ?? key;
      return `<label class="gantt-edit-field gantt-set-field"><span>${esc(name)}</span><input class="input" type="number" inputmode="decimal" min="0" max="30" step="0.5" value="${esc(value(group, key))}" data-gantt-set="${esc(group)}" data-key="${esc(key)}" aria-label="${esc(`${name} (วันทำงาน)`)}" /></label>`;
    };
    const history = arrayOf(settings.history).filter((row) => row.kind === "settings");
    const historyHtml = history.length
      ? `<ol class="gantt-set-history">${history.map((row) => `<li><span class="gantt-hist-meta">${esc(`${fmtDateTime(row.at)} · ${row.actorName}`)}</span><span>${esc(settingsChangeText(row))}</span><p class="gantt-hist-reason">${esc(row.reason)}</p></li>`).join("")}</ol>`
      : `<p class="gantt-note">ยังไม่เคยแก้ · ใช้ค่าตั้งต้นของระบบ</p>`;
    return `<div class="gantt-confirm-panel gantt-cap-panel gantt-set-panel"><div class="gantt-cap-head"><h2 class="gantt-confirm-title">ค่าตั้งต้นของแผนผลิต</h2><button type="button" class="gantt-popup-close" data-gantt-settings-close aria-label="ปิดค่าตั้งต้นของแผนผลิต">×</button></div>
      <section class="gantt-cap-sec" aria-labelledby="gantt-set-fixed"><h3 id="gantt-set-fixed">วันทำงานต่อรายการ (แผนกที่ไม่มีเวลามาตรฐาน)</h3><div class="gantt-set-grid">${SETTING_FIXED.map((key) => field("fixedDays", key)).join("")}</div></section>
      <section class="gantt-cap-sec" aria-labelledby="gantt-set-fallback"><h3 id="gantt-set-fallback">วันทำงานสำรอง (งานที่ยังไม่มีเวลามาตรฐาน)</h3><div class="gantt-set-grid">${SETTING_FALLBACK.map((key) => field("fallbackDays", key)).join("")}</div></section>
      <label class="gantt-edit-field gantt-reason"><span>เหตุผล (จำเป็น)</span><textarea class="input" rows="2" maxlength="500" data-gantt-settings-reason></textarea></label>
      <p class="gantt-confirm-error" role="alert"${error ? "" : " hidden"}>${esc(error)}</p>
      <div class="gantt-confirm-actions"><button type="button" class="btn rf-btn secondary" data-gantt-settings-close>ยกเลิก</button><button type="button" class="btn rf-btn" data-gantt-settings-save>บันทึก</button></div>
      <section class="gantt-cap-sec" aria-labelledby="gantt-set-history"><h3 id="gantt-set-history">ประวัติการแก้</h3>${historyHtml}</section></div>`;
  }
  // ค่าในฟอร์ม → { values, problem } · problem = ข้อความเมื่อมีช่องที่ไม่ใช่ 0–30 ทีละ 0.5
  function readSettingsForm(panel, labels) {
    const values = { fixedDays: {}, fallbackDays: {} };
    let problem = "";
    for (const input of panel.querySelectorAll("[data-gantt-set]")) {
      const group = input.getAttribute("data-gantt-set");
      const key = input.getAttribute("data-key");
      const raw = String(input.value ?? "").trim();
      const n = raw === "" ? NaN : Number(raw);
      if (!(Number.isFinite(n) && n >= 0 && n <= 30 && Number.isInteger(n * 2))) { if (!problem) problem = `${labels.dept?.[key] ?? key}: กรอก 0–30 วัน ทีละครึ่งวัน`; continue; }
      if (values[group]) values[group][key] = n;
    }
    return { values, problem };
  }
  function bindSettings(section, env) {
    const settings = env?.data;
    const button = section.querySelector("[data-gantt-settings-open]");
    if (!button || !settings?.rights?.settings) return { escape: () => false };
    let popup = null;
    const close = (focus = true) => {
      if (!popup) return;
      popup.remove();
      popup = null;
      if (focus) button.focus?.();
    };
    async function save() {
      const panel = popup;
      if (!panel) return;
      const { values, problem } = readSettingsForm(panel, env.labels);
      const error = panel.querySelector(".gantt-confirm-error");
      const show = (message) => { if (error) { error.textContent = message; error.hidden = !message; } };
      if (problem) { show(problem); return; }
      const same = SETTING_FIXED.every((key) => values.fixedDays[key] === settings.fixedDays[key]) && SETTING_FALLBACK.every((key) => values.fallbackDays[key] === settings.fallbackDays[key]);
      if (same) { show(messageOfSettings("GANTT_NO_CHANGE")); return; }
      const D = root.MNP_GANTT_DATA;
      const reason = panel.querySelector("[data-gantt-settings-reason]");
      const clean = D?.cleanReason ? D.cleanReason(reason?.value) : String(reason?.value ?? "").trim();
      if (!clean) { show(messageOfSettings("GANTT_REASON_REQUIRED")); reason?.focus?.(); return; }
      if (typeof D?.saveSettings !== "function") { show("บันทึกไม่ได้ในหน้านี้"); return; }
      const buttons = [...panel.querySelectorAll("button")];
      buttons.forEach((node) => { node.disabled = true; });
      const saved = await D.saveSettings({ fixedDays: values.fixedDays, fallbackDays: values.fallbackDays, reason: clean });
      if (popup !== panel) return;
      buttons.forEach((node) => { node.disabled = false; });
      if (!saved.ok) { show(saved.message); return; }
      toast("บันทึกค่าตั้งต้นของแผนแล้ว");
      close(false);
      repaintNow(env.routeKey);
    }
    button.addEventListener("click", () => {
      if (popup) { close(); return; }
      popup = document.createElement("div");
      popup.className = "gantt-confirm gantt-cap-modal";
      popup.setAttribute("data-popup", "");
      popup.setAttribute("role", "dialog");
      popup.setAttribute("aria-modal", "true");
      popup.setAttribute("aria-label", "ค่าตั้งต้นของแผนผลิต");
      popup.innerHTML = settingsDialogHtml(settings, env.labels);
      section.appendChild(popup);
      popup.addEventListener("popup-close", () => close(false)); // กฎกลางของ app.js (ไม่น่าเกิด: หน้าต่างคลุมทั้งจอ)
      popup.addEventListener("click", (event) => {
        const target = event.target;
        if (target === popup || target?.closest?.("[data-gantt-settings-close]")) { close(); return; } // แตะพื้นหลัง / ปิด
        if (target?.closest?.("[data-gantt-settings-save]")) save();
      });
      popup.querySelector("[data-gantt-set]")?.focus?.();
    });
    section.addEventListener("keydown", (event) => { if (event.key === "Escape" && popup) { event.stopPropagation(); close(); } });
    return { escape: () => { if (!popup) return false; close(); return true; } };
  }
  const messageOfSettings = (code) => (nodeData ?? root.MNP_GANTT_DATA)?.settingsErrorText?.(code) ?? messageOf(code);

  function bindTools(section, env) {
    if (!section?.addEventListener) return;
    bindSettings(section, env.settings);
    const host = section.querySelector("[data-gantt-baseline-host]");
    const closeMenu = () => {
      const menu = section.querySelector(".gantt-export-menu:not([hidden])");
      if (!menu) return false;
      closeOnePopup(menu);
      section.querySelector("[data-gantt-export]")?.focus?.();
      return true;
    };
    const closeBaseline = () => { if (!host?.querySelector("[data-popup]")) return false; host.innerHTML = ""; return true; };
    // เมนูเพิ่มเติม (จอ / แถบแคบ): ปิดด้วยกฎกลาง · Escape หรือเลือกคำสั่งแล้ว = ปิดและคืน focus ให้ปุ่มเพิ่มเติม
    const closeMore = () => {
      const menu = section.querySelector(".gantt-more > [data-popup]:not([hidden])");
      if (!menu) return false;
      const owner = menu.parentElement.querySelector("[data-gantt-more]");
      const refocus = typeof document !== "undefined" && menu.contains(document.activeElement);
      closeOnePopup(menu);
      if (refocus) owner?.focus?.();
      return true;
    };
    const closeLegend = () => {
      const panel = section.querySelector(".gantt-legend-wrap > [data-popup]:not([hidden])");
      if (!panel) return false;
      const owner = panel.parentElement.querySelector("[data-gantt-legend]");
      const refocus = typeof document !== "undefined" && panel.contains(document.activeElement);
      closeOnePopup(panel);
      if (refocus) owner?.focus?.();
      return true;
    };
    section.addEventListener("click", (event) => {
      const target = event.target;
      if (!target?.closest || target.closest("[data-gantt-baseline-host]")) return;
      const legendButton = target.closest("[data-gantt-legend]");
      if (legendButton) {
        const panel = legendButton.parentElement.querySelector("[data-popup]");
        if (!panel) return;
        if (!panel.hidden) { closeOnePopup(panel); return; }
        panel.hidden = false;
        legendButton.setAttribute("aria-expanded", "true");
        return;
      }
      const moreButton = target.closest("[data-gantt-more]");
      if (moreButton) {
        const menu = moreButton.parentElement.querySelector("[data-popup]");
        if (!menu) return;
        if (!menu.hidden) { closeOnePopup(menu); return; }
        menu.querySelectorAll("[data-popup]:not([hidden])").forEach(closeOnePopup); // เมนูส่งออกที่ค้างจากครั้งก่อน
        menu.hidden = false;
        moreButton.setAttribute("aria-expanded", "true");
        menu.querySelector("button")?.focus?.();
        return;
      }
      const exportButton = target.closest("[data-gantt-export]");
      if (exportButton) {
        const menu = exportButton.parentElement.querySelector("[data-popup]");
        if (!menu) return;
        if (!menu.hidden) { closeOnePopup(menu); return; }
        menu.hidden = false;
        exportButton.setAttribute("aria-expanded", "true");
        menu.querySelector("button")?.focus?.();
        return;
      }
      const item = target.closest("[data-gantt-export-item]");
      if (item) {
        closeMenu();
        try {
          const out = reportCsv(item.getAttribute("data-gantt-export-item"), env.report);
          if (!out || typeof env.rules?.toCsv !== "function") { toast("ส่งออกรายงานนี้ไม่ได้ในหน้านี้", "error"); return; }
          downloadCsv(out.name, env.rules.toCsv(out.rows));
        } catch { toast("ส่งออกไม่สำเร็จ ลองอีกครั้ง", "error"); }
        return;
      }
      if (target.closest("[data-gantt-print]")) { closeMenu(); printView(section); return; }
      if (target.closest("[data-gantt-trial-toggle]")) {
        if (trialMemory.on) Object.assign(trialMemory, { on: false, trials: [] }); else trialMemory.on = true;
        repaintNow(env.routeKey);
        return;
      }
      const remove = target.closest("[data-gantt-trial-del]");
      if (remove) {
        const index = Number(remove.getAttribute("data-gantt-trial-del"));
        trialMemory.trials = trialMemory.trials.filter((_, at) => at !== index);
        repaintNow(env.routeKey);
        return;
      }
      if (target.closest("[data-gantt-trial-clear]")) { trialMemory.trials = []; repaintNow(env.routeKey); return; }
      const add = target.closest("[data-gantt-trial-add]");
      if (add && env.trial) { trialForm(add.getAttribute("data-gantt-trial-add"), add.closest(".gantt-trial-form")); return; }
      if (target.closest("[data-gantt-baseline]")) { openBaseline(env.baseline.jobs, ""); return; }
      const order = target.closest("[data-gantt-baseline-order]");
      if (order) {
        const id = order.getAttribute("data-gantt-baseline-order");
        const popup = order.closest("[data-popup]");
        if (popup) closeOnePopup(popup);
        openBaseline(engine().baselineCandidates(env.baseline.result, env.baseline.index, { orderId: id, all: true }), env.baseline.orderNo(id));
      }
    });
    // คำสั่งในเมนูเพิ่มเติมทำงานแล้ว (ตัวฟังข้างบน / bindSettings) = ปิดเมนู · ปุ่มส่งออกเปิดเมนูย่อยในเมนูเดียวกัน จึงไม่ปิด
    section.addEventListener("click", (event) => {
      const button = event.target?.closest?.(".gantt-more > [data-popup] button");
      if (button && !button.hasAttribute("data-gantt-export")) closeMore();
    });
    section.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (closeBaseline() || closeMenu() || closeMore() || closeLegend()) event.stopPropagation();
    }, true);
    // ฟอร์มใบสมมติ / OT ในกล่องลองจัดแผน: ตรวจค่าแบบเดียวกับการแก้จริงก่อนเพิ่มรายการ
    function trialForm(kind, form) {
      if (!form) return;
      if (kind === "order") {
        const itemCode = String(form.querySelector("[data-gantt-trial-item]")?.value ?? "");
        const qty = Number(form.querySelector("[data-gantt-trial-qty]")?.value);
        const whDue = String(form.querySelector("[data-gantt-trial-due]")?.value ?? "");
        if (!(qty > 0) || !Number.isFinite(dateMs(whDue))) { toast("เลือกสินค้า กรอกจำนวนมากกว่า 0 และกำหนดส่งเข้าคลัง", "error"); return; }
        const check = engine().trialOrder({ id: "x", itemCode, qty, whDue, now: env.now }, env.input, env.rules);
        if (check.problem) { toast(TRIAL_PROBLEM_TEXT[check.problem] ?? TRIAL_PROBLEM_TEXT.invalid, "error"); return; }
        addTrial({ kind: "order", itemCode, qty, whDue }, env.routeKey);
        return;
      }
      if (kind === "overtime") {
        const hoursText = String(form.querySelector("[data-gantt-trial-hours]")?.value ?? "").trim();
        const payload = { groupId: String(form.querySelector("[data-gantt-trial-group]")?.value ?? ""), date: String(form.querySelector("[data-gantt-trial-date]")?.value ?? ""), hours: hoursText === "" ? NaN : Number(hoursText) };
        const problem = capacityChangeProblem("overtime", payload, env.trial.cap, { now: env.now, holidays: env.holidays });
        if (problem) { toast(problem, "error"); return; }
        addTrial({ kind: "overtime", ...payload }, env.routeKey);
      }
    }
    // หน้าต่างเก็บแผนตั้งต้น (data-popup เต็มจอแบบหน้าต่างยืนยัน): จำนวนงาน · เก็บทับ = เหตุผล (จำเป็น) · app_gantt_baseline_save
    function openBaseline(jobs, orderNo) {
      if (!host || !env.baseline?.can) return;
      const list = arrayOf(jobs);
      if (!list.length) { toast("ไม่มีงานที่ต้องเก็บแผนตั้งต้น", "error"); return; }
      const ask = baselineAsk(list, env.baseline.index, { orderNo });
      host.innerHTML = "";
      const popup = document.createElement("div");
      popup.className = "gantt-confirm";
      popup.setAttribute("data-popup", "");
      popup.setAttribute("role", "dialog");
      popup.setAttribute("aria-modal", "true");
      popup.setAttribute("aria-label", "เก็บแผนตั้งต้น");
      popup.innerHTML = baselineConfirmHtml(ask);
      host.appendChild(popup);
      const reason = popup.querySelector("[data-gantt-reason]");
      const error = popup.querySelector(".gantt-confirm-error");
      const show = (message) => { if (error) { error.textContent = message; error.hidden = false; } };
      popup.addEventListener("click", async (event) => {
        const target = event.target;
        if (target === popup || target?.closest?.("[data-gantt-cancel]")) { closeBaseline(); return; }
        if (!target?.closest?.("[data-gantt-confirm]")) return;
        const data = root.MNP_GANTT_DATA;
        let text = "";
        if (ask.needReason) {
          text = data?.cleanReason ? data.cleanReason(reason?.value) : String(reason?.value ?? "").trim();
          if (!text) { show(messageOf("GANTT_REASON_REQUIRED")); reason?.focus?.(); return; }
        }
        if (typeof data?.saveBaseline !== "function") { show("บันทึกไม่ได้ในหน้านี้"); return; }
        const buttons = [...popup.querySelectorAll("button")];
        buttons.forEach((button) => { button.disabled = true; });
        const saved = await data.saveBaseline({ jobs: list, reason: text });
        // ไม่ได้ขอเหตุผลแต่ฐานข้อมูลตอบว่าต้องมี = มีคนเก็บงานเหล่านี้ไปก่อนแล้ว → ทำแบบแผนเปลี่ยนระหว่างนี้ (โหลดใหม่ ปิดหน้าต่าง)
        const raced = !ask.needReason && saved.code === "GANTT_REASON_REQUIRED";
        if (saved.ok || saved.code === "GANTT_STALE" || raced) {
          closeBaseline();
          toast(saved.ok ? `เก็บแผนตั้งต้นแล้ว ${saved.saved + saved.replaced} งาน` : raced ? "มีคนเก็บแผนตั้งต้นของงานเหล่านี้ไปแล้ว โหลดแผนล่าสุดแล้ว" : saved.message, saved.ok ? undefined : "error");
          repaintIfStill(env.routeKey);
          if (!saved.ok) catchUpStores(env.routeKey);
          return;
        }
        buttons.forEach((button) => { button.disabled = false; });
        show(saved.message);
      });
      (reason ?? popup.querySelector("[data-gantt-confirm]"))?.focus?.();
    }
  }

  // ---------- โฮสต์ ----------
  const PAGE_TITLE = "แผนผลิต";
  // PP (#/pp?p=gantt): หัวหน้าแบบหน้า BOM + แผนผัง
  function ppPage(ctx) {
    const built = render(ctx, { dept: null, pageUrl: ctx.pageUrl });
    const icon = root.MNP_BOM_PAGES?.icon?.("gantt") ?? "";
    return { html: `<header class="rf-pagehead"><div class="rf-pagehead-main">${icon ? `<span class="rf-mod-ico" aria-hidden="true">${icon}</span>` : ""}<div><h1>${PAGE_TITLE}</h1></div></div><span class="small muted" role="status" data-bom-sync>${esc(root.MNP_BOM?.syncText?.() ?? "")}</span></header>${built.html}`, bind: built.bind };
  }
  // RubberFlow (#/rubberflow?p=gantt · แผนก RB): ข้อมูลมาจาก store ของ BOM (ยังไม่โหลด = สั่งโหลดแล้ววาดใหม่เมื่อเสร็จ)
  let bomWaking = false;
  let linesFailedAt = 0; // เวลาที่โหลดบรรทัดสูตรไม่สำเร็จล่าสุด (0 = ไม่มี)
  // น้ำหนักยางของงาน RB ใบสมมติ และ กก. ของเคมีคำนวณจากบรรทัดสูตร BOM: ชุดแรกแบบกระชับไม่มีบรรทัด (20270222010000)
  // ทุกทางเข้าแผนผลิต (RubberFlow · ?tab=gantt ของโมดูลแผนก) ถามที่นี่ก่อนวาด: ข้อความที่ต้องแสดงแทน หรือ null = พร้อม
  // ห้ามวาดก่อนบรรทัดพร้อม (ตัวเลขผิดและ syncAlertState จะส่งสถานะแจ้งเตือนที่ผิดเข้าฐานข้อมูล)
  function linesWait(store = root.MNP_BOM?.store) {
    if (!store || typeof store.linesReady !== "function" || store.status?.() !== "ready" || store.linesReady()) return null;
    // กระดานสถานะ / ผังสายการผลิตอ่านเฉพาะใบ งาน และผลรายวัน ไม่ใช้บรรทัดสูตร (เฉพาะบัญชีที่เปิดมุมมองนั้นได้ · คนอื่นตกไปที่ภาพรวมซึ่งต้องรอบรรทัด)
    try { if (isBoardView(currentRoute().params?.get?.("gv")) && root.MNP_FACTORY_STATUS?.access?.(employeeNow())?.board) return null; } catch { /* ไม่มี route */ }
    const key = routeKeyNow();
    // ไม่สำเร็จ = ไม่โหลดซ้ำเองทันที (วนไม่จบ) · เปิดหน้านี้ใหม่หลังผ่านไป 10 วินาที = ลองอีกครั้ง
    if (store.linesError?.() && !store.linesLoading?.() && Date.now() - linesFailedAt < 10000) return "โหลดบรรทัดสูตร BOM ไม่สำเร็จ ลองเปิดหน้านี้ใหม่";
    if (!bomWaking) {
      bomWaking = true;
      const done = (ready) => { bomWaking = false; linesFailedAt = ready === true ? 0 : Date.now(); repaintIfStill(key); };
      Promise.resolve(store.ensureLines()).then(done, () => done(false));
    }
    return "กำลังโหลดบรรทัดสูตร BOM…";
  }
  function rubberflowPage(rfCtx) {
    const ui = rfCtx.ui;
    const head = ui?.pageHead ? ui.pageHead(PAGE_TITLE) : `<header class="rf-pagehead"><div class="rf-pagehead-main"><div><h1>${PAGE_TITLE}</h1></div></div></header>`;
    const note = (text) => ({ html: `${head}${ui?.card ? ui.card(ui.empty(text)) : `<p class="gantt-empty">${esc(text)}</p>`}` });
    const store = root.MNP_BOM?.store;
    if (!store || !root.MNP_BOM_STORE?.usesBom?.(typeof state !== "undefined" ? state.employee : null)) return note("หน้านี้ยังไม่พร้อมสำหรับบัญชีนี้");
    if (store.status() === "error") return note("โหลดข้อมูลใบสั่งผลิตไม่สำเร็จ ลองเปิดหน้านี้ใหม่");
    if (store.status() !== "ready") {
      const key = routeKeyNow();
      if (!bomWaking) {
        bomWaking = true;
        const done = () => { bomWaking = false; repaintIfStill(key); };
        Promise.resolve(store.ensureLoaded()).then(done, done);
      }
      return note("กำลังโหลดข้อมูลใบสั่งผลิต…");
    }
    const waiting = linesWait(store);
    if (waiting) return note(waiting);
    // ผู้ใช้ของ store ของ BOM (บัญชีทดสอบที่เลือก) ให้หน้าแสดงปุ่มแก้คิวแก่ผู้จัดการแผนก RB / ฝ่ายวางแผน
    const user = typeof store.user === "function" ? store.user() : null;
    const built = render({ data: store.data(), rules: root.MNP_BOM_RULES, now: rfCtx.now, params: rfCtx.params, pageUrl: rfCtx.pageUrl, user, helpers: root.MNP_BOM_ACTIONS?.helpers }, { dept: "RB", pageUrl: rfCtx.pageUrl });
    return { html: `${head}${built.html}`, bind: built.bind };
  }

  const api = {
    ZOOMS, VIEWS, STATES, STATE_LABEL, DEFAULT_STATES, REASON_TEXT, FALLBACK_NOTE, ESTIMATE_NOTE, MIN_BAR_PX, MAX_RANGE_DAYS, OPEN_ALL_LIMIT, PAGE_TITLE,
    dayStart, fmtDate, fmtDateTime, rangeOf, xOf, chartWidth, barGeometry, offRuns, headerCells, readFilters, deptParam, toggleStateParam, worstState, stateWords, sourceText,
    aggregateStages, buildModel, defaultOpen, rowLabel, rowLabelParts, rowTitle, popupModel, popupHtml, engineInput, rowsHtml, render, ppPage, rubberflowPage, linesWait,
    HISTORY_PAGE, HISTORY_MAX, editRights, queueOf, groupRange, moveOrder, lockViolation, moveState, proposePlan, buildProposal, proposalText, changeText, historyModel,
    marksHtml, movesHtml, editPanelHtml, confirmHtml, historyHtml, toolbarHtml, catchUpStores,
    SHORT_LABEL, SHORT_HELP, shortLines, partSource, chemicalSource, shortageSources, orderForecast,
    CAP_WEEKS, LOAD_HELP, NO_OVERLOAD_TEXT, laneText, laneSections, moveTargets, impactText, capacityRights, groupsOfDept, bottleneckOf, capacityModel, capacityTone, bottleneckText,
    capCellView, capacityBodyHtml, deptItemCodes, applyCapacityChange, capacityChangeProblem, capacityChangeTitle, capSettingsHtml, capItemsHtml, bindCapacity, capacitySettings,
    TRIAL_MAX, TRIAL_PROBLEM_TEXT, trialOrderItems, trialText, trialPanelModel, trialPanelHtml, ghostLookup, trialKey, trialSession, baselineLine,
    exportItems, reportCsv, exportMenuHtml, baselineRights, baselineAsk, baselineConfirmHtml, bindTools,
    ALERT_WEEKS, ALERT_LABEL, ALERTS_HELP, alertSyncState, alertsPanelHtml,
    SA_ORDER_PATH, SA_ORDERS_PATH, alertOrderOf, alertsBoxHtml, orderAlertsOf, orderAlerts, alertChipHtml,
    ACTUAL_SOURCE_TEXT, actualSourceText, restDaysOf, restActionsHtml, settingsButtonHtml, settingsDialogHtml, settingsChangeText, readSettingsForm, bindSettings, forecastSource,
    DEFAULT_VIEW, BOARD_VIEWS, isBoardView, TIMELINE_VIEWS, LABEL_PX, SIDE_MAX, LANE_GAP, textWidth, placeLabel, packLanes, overviewTexts, deptBarTexts, bandLayout, machineLines, overloadWeeks, delaySentence, auxDepts, overviewLinks, bindControls, shortCustomer, legendMarks, legendHtml, LEGEND_ITEMS,
    CUSTOMER_TONES, THIN_BAR_PX, customerKey, customerTones, customerTone, customerClass,
    MANUAL_NOTE, DAYS_MIN, DAYS_MAX, DAYS_LABEL, snapDays, daysFinish, currentDays, daysEditable, resizeChanged, TAP_SLOP_PX, forwardPopupWheel, closeFloatingOnScroll, hoursWords, trackHtml, barItem,
  };
  if (isNode) { module.exports = api; return; }
  root.MNP_GANTT_PAGES = Object.freeze(api);
  // PP และ RubberFlow ลงทะเบียนหน้าที่นี่ (โหลดก่อนหรือหลัง bom-pages.js / module-rubberflow.js ก็ได้ ทั้งสองใช้ ??= ตัวเดียวกัน)
  (root.MNP_BOM_PAGES ??= {}).gantt = ppPage;
  (root.MNP_RUBBERFLOW_PAGES ??= {}).gantt = rubberflowPage;
})(typeof window !== "undefined" ? window : globalThis);
