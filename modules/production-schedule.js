// ตารางเวลาผลิต (Gantt เฟส 1) — เครื่องคำนวณล้วน ไม่มี DOM / เครือข่าย: วางแผนวันเริ่ม–เสร็จของแต่ละงานผลิตจากข้อมูลที่มีอยู่ (ปริมาณงาน · เป้าชิ้น/ชม. · เวลามาตรฐานของ RB · งานที่ทำไปแล้ว)
// เวลาทั้งหมดเป็น ms · นับเป็น "เวลาทำงาน" ตาม modules/working-time.js (08–12 + 13–17 จันทร์–เสาร์ ไม่นับวันอาทิตย์/วันหยุดบริษัท) 1 วันทำงาน = 8 ชม.
// กติกา (สรุป):
// - แผนก RB / GR / PT / BG / PK เป็นคิวเดียวต่อแผนก (งานหนึ่งทำเสร็จก่อนงานถัดไป) · ST ไม่เข้าคิว (1 วันทำงานต่อรายการ)
// - ลำดับ: ST / PT / BG ป้อน PK คู่ขนาน · RB → SR → พักยาง (วันปฏิทิน) → QA → GR → PK → WH (SR / QA / WH ไม่มีแถวใน jobs จึงเป็น "ช่วงสังเคราะห์" ต่อใบ)
// - งานที่ยังไม่มีเวลามาตรฐาน (เป้า / สูตร) ใช้เวลาสำรอง FALLBACK_DAYS และเข้าคิวของแผนกเหมือนงานที่มีมาตรฐาน (กติกาเจ้าของ: แต่ละแผนกทำทีละงานต่อกัน เป็นคิวเดียว) · ค่าคงที่ในไฟล์นี้เป็นค่าตั้งต้น
// - ไม่มีข้อมูลจริงของ SR / QA: ช่วงสังเคราะห์คำนวณจากเวลา RB เสร็จจริง และทำเครื่องหมายเสร็จจากเวลาที่ผ่านไป / สถานะของงาน GR (ดู buildSchedule) · WH เสร็จเมื่อใบปิด
// งานค้างของแผนผลิต (กติกาเจ้าของ 2026-12-09 · RPC ของ 20270220010000):
//   input.settings = app_gantt_settings() { fixedDays, fallbackDays, restDays, defaultRestDays } หรือ null (= ค่าคงที่) · วันพักยางต่อชิ้นใช้กับช่วง QA ของใบ (settingsOf)
//   input.rbLotStarts / input.rod = app_gantt_actuals(): เวลาจริงของ RB (ล็อตแรกใน RubberFlow) · SR / QA (ผลรวมต่องาน RB ของล็อตยางเส้นยาว) · ไม่มี = ทางเดิมของเฟส 1
//   ช่วงมี actualSource ("rf_lot" | "rod_receive" | "qa_release" | null) บอกว่าเวลาจริงมาจากข้อมูลไหน · งานอาจมี rbMinutes (ข้อมูลคาดการณ์ของฝ่ายขาย: ไม่มีชิ้น / สูตร / น้ำหนัก)
// เฟส 2 (แก้แผน · RPC app_gantt_plan / app_gantt_rb_rates ของ 20270114010000): input.plan = { plans, queues } ของ app_gantt_plan (หรือแค่ plans) · input.rbRates = นาทีต่อ kg ของสูตรยาง (ทุกคนที่อ่าน BOM ได้)
//   plans = ลำดับที่จัดไว้ งานด่วน ล็อกตำแหน่ง และ "เริ่มได้ไม่ก่อน" ต่องาน · queues = งานที่ยังไม่เริ่มของแต่ละแผนกตามลำดับที่ใช้จริง (private.gantt_queue): ฐานข้อมูลเป็นที่เดียวที่ตัดสินคิวที่รอทำ
//   ทั้งสองเป็น null ได้ (ฐานข้อมูลก่อน migration / ยังโหลดไม่เสร็จ) = ลำดับตามกำหนดส่งแบบเฟส 1 · เครื่องนี้ไม่เก็บอะไร คำนวณใหม่ทุกครั้งที่วาด
//   งานที่พักไว้ (hold) ไม่อยู่ในคิวตั้งแต่เฟส 2 (กติกาเจ้าของ 2026-12-01): วาดตามเวลาที่พร้อม ไม่ดันงานข้างหลัง
// เฟส 3 (กลุ่มเครื่อง · RPC app_gantt_capacity ของ 20270115010000 · กติกาเจ้าของ 2026-12-01): input.capacity = app_gantt_capacity() หรือ null
//   แผนกที่มีกลุ่มเครื่องที่เปิดใช้: แต่ละกลุ่มเป็น "ช่องทาง" (lane) ที่มีเครื่องเหมือนกัน N ตัว ทำได้พร้อมกัน N งาน (งานหนึ่งอยู่บนเครื่องเดียวตั้งแต่เริ่มจนเสร็จ ไม่แบ่ง)
//   งาน → กลุ่ม: กลุ่มที่ตั้งให้งานนี้ (plans[].machineGroupId) → กลุ่มตั้งต้นของชิ้น (capacity.items) → ไม่มี = ช่องทาง "ยังไม่ระบุกลุ่มเครื่อง" 1 เครื่อง
//   OT ของกลุ่ม (capacity.overtime) เพิ่มเวลาทำงานให้ทุกเครื่องในกลุ่ม (ดู modules/working-time.js) · ลำดับความสำคัญยังเป็นคิวของแผนก (queues / ทางสำรอง) เหมือนเฟส 2
//   แผนกที่ไม่มีกลุ่มที่เปิดใช้ (หรือ capacity เป็น null) = ช่องทางเสมือน "ทั้งแผนก" 1 เครื่อง ไม่มี OT = ผลเท่าเฟส 2 ทุกประการ (มีเทสต์เทียบ)
//   capacityLoad(result, input) = ภาระเทียบกำลังการผลิตต่อช่องทางต่อสัปดาห์ + คอขวด (มุมมอง "กำลังการผลิต")
// เฟส 4 M1 (กติกาเจ้าของ 2026-12-02): วัตถุดิบไม่พอเป็นคำเตือนเท่านั้น ไม่เลื่อนวัน · materialShortages(result, sources) จัดสรรของในมือ (ไม่นับของที่สั่งไว้)
//   ให้งานตามเวลาเริ่มตามแผนทุกงานที่ใช้รหัสเดียวกัน แล้วบอกงานที่ยังไม่เริ่มที่ได้ไม่ครบ · ข้อมูลที่ใช้:
//   ชิ้นส่วนซื้อ = partNeeds(result) (งาน ST kind PURCHASED: qtyPlanned − qtyDone) เทียบ data.stock[].qty ของ BOM
//   สารเคมีของงาน RB = ความต้องการที่เหลือของ WO (chemicalNeeds ของ rubberflow-rules: ชั่งแล้วไม่นับ) เทียบล็อตที่ไม่พัก / ไม่หมดอายุของคลัง ST + RB
//     หักที่ใบเบิกกำลังชั่งจองไว้ (หน้าแผนผลิตเป็นผู้สร้างแหล่งนี้ · ไม่มีสิทธิ์อ่าน / ไม่มีข้อมูล = ไม่มีเครื่องหมายของแหล่งนั้น)
// เฟส 4 M2 (กติกาเจ้าของ 2026-12-03): whatIf(input, trials) = ลองจัดแผนหลายการแก้ซ้อนกัน (ย้ายคิว งานด่วน เริ่มได้ไม่ก่อน กลุ่มเครื่อง OT ใบสมมติ) บนสำเนาข้อมูล
//   เทียบกับแผนวันนี้ด้วย compareSchedules · ไม่เก็บ ไม่ส่งอะไรออก · แถวรายงาน (planReportRows ฯลฯ) และงานที่ยังไม่มีแผนตั้งต้น (baselineCandidates) เป็นค่าดิบ
// โหลดหลัง modules/working-time.js และ modules/cost-rules.js · เทสต์ด้วย node --test (scripts/tests/production-schedule.test.mjs)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const workingTime = isNode ? require("./working-time.js") : root.MNP_WORKING_TIME;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const costRules = isNode ? require("./cost-rules.js") : root.MNP_COST_RULES;
  const { HOUR_MS, HOURS_PER_DAY, holidaySetOf, nextWorkingInstant, addWorkingHours, workingHoursBetween } = workingTime;
  const DAY_MS = 24 * HOUR_MS;
  const BANGKOK_OFFSET_MS = 7 * HOUR_MS;

  // ---------- ค่าคงที่ (เฟสถัดไปจะย้ายเป็นค่าที่เจ้าของแก้เองได้) ----------
  // แผนกที่จัดเป็นคิวเดียว (งานหนึ่งตามหลังอีกงาน)
  const QUEUE_DEPTS = Object.freeze(["RB", "GR", "PT", "BG", "PK"]);
  // แผนกก่อนหน้าของแต่ละแผนก (จาก LEAD_DAYS ของ bom-rules): ST / GR / PT / BG ป้อน PK คู่ขนาน · RB ป้อน GR ผ่าน SR + QA
  const PREDECESSORS = Object.freeze({
    ST: Object.freeze([]), RB: Object.freeze([]), SR: Object.freeze(["RB"]), QA: Object.freeze(["SR"]), GR: Object.freeze(["QA"]),
    PT: Object.freeze([]), BG: Object.freeze([]), PK: Object.freeze(["ST", "GR", "PT", "BG"]), WH: Object.freeze(["PK"]),
  });
  // แผนกที่ไม่มีเวลามาตรฐาน: วันทำงานต่อรายการ
  const FIXED_STAGE_DAYS = Object.freeze({ ST: 1, SR: 1, QA: 1, WH: 1 });
  // พักยางหลัง RB เสร็จก่อน QA ปล่อย: วันตามปฏิทิน (24 ชม. × 4) ไม่ใช่วันทำงาน
  const RUBBER_REST_DAYS = 4;
  // งานที่ชิ้นนั้นยังไม่มีเวลามาตรฐาน: วันทำงาน
  const FALLBACK_DAYS = Object.freeze({ RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 });
  // ลำดับแสดงผล (ตรงกับ FLOW_DEPTS ของ bom-rules · มีเทสต์เทียบ)
  const STAGE_DEPTS = Object.freeze(["ST", "RB", "SR", "QA", "GR", "PT", "BG", "PK", "WH"]);
  const JOB_DEPTS = Object.freeze(["ST", "RB", "GR", "PT", "BG", "PK"]); // แผนกที่มีแถวใน jobs
  const STEP_DEPTS = Object.freeze(["GR", "PT", "BG", "PK"]); // แผนกที่คิดเวลาจากเป้าชิ้น/ชม.
  // SR วัดขนาดและรับเส้นยางเข้าคลัง · QA ปล่อยล็อตหลังพักยาง
  const SYNTHETIC_NAME = Object.freeze({ SR: "รับยางเส้นยาวเข้าคลัง", QA: "พักยางและปล่อยล็อต", WH: "รับสินค้าสำเร็จรูปเข้าคลัง" });
  // งานยาวเกินที่ addWorkingHours สแกนได้ (NaN): ถือว่าเสร็จอีกไกลมาก (วันตามปฏิทิน) จึงเลยกำหนดทุกใบ แต่ยังเป็นตัวเลขจำกัด
  const BEYOND_SCAN_DAYS = 3650;
  const SCHEDULED_ORDER_STATUS = Object.freeze(["released", "in_progress"]);
  // ค่าที่เจ้าของแก้ได้ (app_gantt_settings · 20270220010000): วันคงที่ / วันสำรอง 0–30 ทีละ 0.5 · วันพักยางต่อชิ้น จำนวนเต็ม 0–30 · ค่าผิดรูป = ค่าคงที่ข้างบน
  const SETTING_MAX_DAYS = 30;
  // ที่มาของเวลาจริงของช่วง (stage.actualSource): ล็อตแรกของ RubberFlow (RB) · การรับยางเส้นยาวเข้าคลัง (SR) · การปล่อยล็อต (QA)
  const ACTUAL_SOURCES = Object.freeze(["rf_lot", "rod_receive", "qa_release"]);

  // ---------- ตัวช่วย ----------
  const arrayOf = (value) => (Array.isArray(value) ? value : []);
  // ms ที่เป็นตัวเลขจริง (ข้อความ ISO / Date / ms) · ไม่ใช่ = null
  const msOf = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const ms = typeof value === "number" ? value : value instanceof Date ? value.getTime() : Date.parse(String(value));
    return Number.isFinite(ms) ? ms : null;
  };
  const numOf = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : 0);
  const minOf = (a, b) => (a === null ? b : b === null ? a : Math.min(a, b));
  const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // ตัวเลขน้อยก่อน · null ท้ายสุด (เหมือน order by ... asc ของ Postgres)
  const nullsLast = (a, b) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);
  // สิ้นวัน (23:59:59.999 เวลากรุงเทพ) ของวันที่ ms ตกอยู่ · ไม่ใช่ตัวเลข = NaN
  function endOfBangkokDay(ms) {
    const value = msOf(ms);
    if (value === null) return NaN;
    return (Math.floor((value + BANGKOK_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - 1 - BANGKOK_OFFSET_MS;
  }

  // ---------- ค่าที่เจ้าของแก้ได้ (input.settings = app_gantt_settings() หรือ null) ----------
  // { fixedDays: { ST, SR, QA, WH }, fallbackDays: { RB, GR, PT, BG, PK }, restDays: Map รหัสชิ้น → วัน, defaultRestDays, restOf(รหัส) }
  //   แต่ละช่องที่ไม่ใช่ตัวเลข 0–30 ทีละ 0.5 (วันพักยาง = จำนวนเต็ม 0–30) ใช้ค่าคงที่ของไฟล์นี้ · restDays รับวัตถุ { รหัส: วัน } หรือ Map
  const halfDays = (value) => {
    const n = value === null || value === undefined || value === "" ? NaN : Number(value);
    return Number.isFinite(n) && n >= 0 && n <= SETTING_MAX_DAYS && Number.isInteger(n * 2) ? n : null;
  };
  const wholeDays = (value) => {
    const n = value === null || value === undefined || value === "" ? NaN : Number(value);
    return Number.isInteger(n) && n >= 0 && n <= SETTING_MAX_DAYS ? n : null;
  };
  function settingsOf(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const pick = (defaults, given) => Object.freeze(Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, halfDays(given?.[key]) ?? value])));
    const fixedDays = pick(FIXED_STAGE_DAYS, source.fixedDays);
    const fallbackDays = pick(FALLBACK_DAYS, source.fallbackDays);
    const defaultRestDays = wholeDays(source.defaultRestDays) ?? RUBBER_REST_DAYS;
    const restDays = new Map();
    const entries = source.restDays instanceof Map ? [...source.restDays] : source.restDays && typeof source.restDays === "object" ? Object.entries(source.restDays) : [];
    for (const [code, days] of entries) {
      const value = wholeDays(days);
      if (code && value !== null) restDays.set(String(code), value);
    }
    const restOf = (code) => restDays.get(String(code ?? "")) ?? defaultRestDays;
    return { fixedDays, fallbackDays, restDays, defaultRestDays, restOf };
  }

  // ---------- ข้อมูลจริงของ RB / SR / QA (input.rbLotStarts · input.rod = app_gantt_actuals()) ----------
  // rbLotStarts = { jobId: เวลาสร้างล็อตแรกของ RubberFlow } (หรือ Map) → Map jobId → ms
  function lotStartIndex(value) {
    const out = new Map();
    const entries = value instanceof Map ? [...value] : value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value) : [];
    for (const [jobId, at] of entries) {
      const ms = msOf(at);
      if (jobId && ms !== null) out.set(String(jobId), ms);
    }
    return out;
  }
  // rod = { jobId: { srFirstAt, srLastAt, srPending, qaReleaseAt, qaBlocked } } (หรือ Map) ผลรวมต่องาน RB ที่ฐานข้อมูลคำนวณ (ไม่มีข้อมูลรายล็อต) → Map jobId → { ... } (เวลาเป็น ms)
  //   srFirstAt / srLastAt = รับล็อตแรก / ล่าสุด · srPending = ยังมีล็อตที่ SR ยังไม่รับ
  //   qaReleaseAt = เวลาที่ล็อตสุดท้ายที่ยังใช้ได้ปล่อย (อาจเป็นอนาคตระหว่างพักยาง · null = ยังไม่มี / ยังปล่อยไม่ได้) · qaBlocked = มีล็อตที่รอหัวหน้า QA ตัดสิน หรือทุกล็อตที่รับถูกคืน / ทิ้ง
  function rodIndex(value) {
    const out = new Map();
    const entries = value instanceof Map ? [...value] : value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value) : [];
    for (const [jobId, row] of entries) {
      if (!jobId || !row || typeof row !== "object") continue;
      out.set(String(jobId), {
        srFirstAt: msOf(row.srFirstAt), srLastAt: msOf(row.srLastAt), srPending: row.srPending === true,
        qaReleaseAt: msOf(row.qaReleaseAt), qaBlocked: row.qaBlocked === true,
      });
    }
    return out;
  }

  // ---------- งานเริ่มแล้ว (กติกาเดียวกับฐานข้อมูล) ----------
  // เงื่อนไขเดียวกับ private.gantt_job_started (20270114010000 · ฐานจาก private.bom_started_jobs และ startedJobs / woStarted ของ bom-actions.js): สถานะไม่ใช่ queued หรือมียอดดี / เสีย
  //   หรือมีรายงานที่ไม่ใช่การพักงาน (kind ว่าง / ไม่ใช่ "hold" · คำตัดสิน 2026-12-01: งานที่พักก่อนลงมือแล้วกลับมารอคิว คืนที่เดิมและย้ายได้ · bom_started_jobs ยังนับทุกรายงาน)
  //   หรือผูก WO ของ RubberFlow ที่เลย released ไปแล้ว / หา WO ไม่พบ (WO planned / released / cancelled ที่ชี้กลับมางานนี้ = ยังไม่เริ่ม)
  //   rfOrders = รายการ WO ที่โหลดอยู่ · null = ไม่รู้: unknownWoStarted (ค่าตั้งต้น true เหมือน bom-actions) ตัดสินว่างานที่ผูก WO นับว่าเริ่มหรือไม่
  //   buildSchedule ส่ง false (ทางสำรองเมื่อไม่มีคิวจากฐานข้อมูล = แบบเฟส 1: ไม่รู้สถานะ WO ก็ไม่นับการผูกว่าเริ่ม) · คิวจริงมาจาก app_gantt_plan().queues ซึ่งฐานข้อมูลตัดสินด้วย WO จริง
  // งานที่เริ่มแล้วอยู่หน้าคิวและย้ายไม่ได้ · งานที่ยังไม่เริ่ม (ไม่พัก ไม่เสร็จ) ของใบที่ปล่อยผลิต = งานที่จัดลำดับได้
  const WO_NOT_STARTED = Object.freeze(["planned", "released", "cancelled"]);
  function isJobStarted(job, rfOrders = null, unknownWoStarted = true) {
    if (!job || typeof job !== "object") return false;
    if (String(job.status ?? "queued") !== "queued" || numOf(job.qtyDone) > 0 || numOf(job.qtyReject) > 0) return true;
    if (arrayOf(job.reports).some((report) => report?.kind !== "hold")) return true; // ไม่มี kind ก็นับ (เหมือน ->> 'kind' is null ของ SQL)
    const ref = job.externalRef;
    if (ref === null || ref === undefined) return false;
    if (!Array.isArray(rfOrders)) return unknownWoStarted !== false;
    const wo = rfOrders.find((row) => row && row.id === ref?.woId && row.sourceJobId === job.id);
    return !wo || !WO_NOT_STARTED.includes(wo.status);
  }
  const RB_MISSING = Object.freeze(["no-recipe", "no-standard", "no-weight"]);
  // app_gantt_rb_rates() → { rates: Map compound → นาทีต่อ kg, missing: Map compound → เหตุผล } · ไม่ใช่วัตถุที่มี rates = null
  function rbRateIndex(value) {
    if (!value || typeof value !== "object" || !Array.isArray(value.rates)) return null;
    const rates = new Map();
    const missing = new Map();
    for (const row of value.rates) if (row?.compound) rates.set(String(row.compound), Number(row.minutesPerKg));
    for (const row of arrayOf(value.missing)) if (row?.compound && !rates.has(String(row.compound))) missing.set(String(row.compound), RB_MISSING.includes(row.reason) ? row.reason : "no-recipe");
    return { rates, missing };
  }
  // วันที่ "เริ่มได้ไม่ก่อน" (YYYY-MM-DD) → 08:00 เวลากรุงเทพของวันนั้น (ms) · ไม่ใช่วันที่ = null
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const startNotBeforeMs = (value) => (DATE_RE.test(String(value ?? "")) ? msOf(`${value}T08:00:00+07:00`) : null);
  // input.plan = { plans, queues } ของ app_gantt_plan หรือแค่ plans (อาร์เรย์) → แถวแผน
  const planRowsOf = (plan) => (Array.isArray(plan) ? plan : arrayOf(plan?.plans));
  // คิวที่รอทำจากฐานข้อมูล (app_gantt_plan().queues) → Map แผนก → [jobId ตามลำดับ] เฉพาะแผนกที่ส่งมาเป็นอาร์เรย์ (ตัดค่าว่าง / ซ้ำ) · ไม่มี = Map ว่าง (ใช้ทางสำรอง)
  function serverQueuesOf(plan) {
    const out = new Map();
    const queues = plan && typeof plan === "object" && !Array.isArray(plan) ? plan.queues : null;
    if (!queues || typeof queues !== "object") return out;
    for (const dept of QUEUE_DEPTS) {
      if (!Array.isArray(queues[dept])) continue;
      const ids = [];
      const seen = new Set();
      for (const value of queues[dept]) {
        if (value === null || value === undefined || value === "" || seen.has(String(value))) continue;
        seen.add(String(value));
        ids.push(String(value));
      }
      out.set(dept, ids);
    }
    return out;
  }
  // จำนวนวันทำงานที่กำหนดเอง (app_gantt_plan().plans[].manualDays): จำนวนเต็ม 1–120 · อื่น ๆ = ไม่กำหนด (null)
  const MANUAL_DAYS_MAX = 120;
  function manualDaysOf(value) {
    return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MANUAL_DAYS_MAX ? value : null;
  }
  // แผนที่จัดไว้ (app_gantt_plan().plans) → Map jobId → { rank, urgent, locked, startNotBefore (ms), manualDays }
  function planIndex(plan) {
    const out = new Map();
    for (const row of planRowsOf(plan)) {
      if (!row || typeof row !== "object" || row.jobId === null || row.jobId === undefined || row.jobId === "") continue;
      const rank = Number(row.rank);
      out.set(String(row.jobId), { rank: row.rank !== null && Number.isInteger(rank) && rank > 0 ? rank : null, urgent: row.urgent === true, locked: row.locked === true, startNotBefore: startNotBeforeMs(row.startNotBefore), manualDays: manualDaysOf(row.manualDays) });
    }
    return out;
  }
  const NO_PLAN = Object.freeze({ rank: null, urgent: false, locked: false, startNotBefore: null, manualDays: null });
  // งานที่กำหนดจำนวนวันเอง (N): N วันทำงาน (ไม่ใช่ประมาณการ) แทนเวลาที่คำนวณ · งานที่เริ่มแล้วเหลือตามสัดส่วนเหมือนเวลาสำรอง (อย่างน้อย 1 ชม.)
  //   computed = เวลาที่คำนวณได้ (เวลามาตรฐาน / ประมาณการ) เก็บไว้ให้หน้าบอกคู่กัน
  function manualHours(job, days, computed) {
    const planned = Math.max(0, numOf(job?.qtyPlanned));
    let hours = days * HOURS_PER_DAY;
    if (planned > 0 && numOf(job?.qtyDone) > 0) hours *= Math.max(0, planned - numOf(job?.qtyDone)) / planned;
    return { hours: Math.max(1, hours), source: "manual", reason: "", computed };
  }

  // ---------- เฟส 3: กลุ่มเครื่อง (app_gantt_capacity) ----------
  const LANE_ALL_NAME = "ทั้งแผนก"; // แผนกที่ไม่มีกลุ่มเครื่อง: คิวเดียวแบบเฟส 2
  const LANE_NONE_NAME = "ยังไม่ระบุกลุ่มเครื่อง"; // งานที่ไม่มีกลุ่มในแผนกที่มีกลุ่มแล้ว: 1 เครื่อง
  const MAX_GROUP_UNITS = 200;
  // capacity = app_gantt_capacity() { groups, items, overtime } · plan = แถวแผน (machineGroupId ของงาน) → ตารางค้นหา
  //   groups: เฉพาะที่เปิดใช้ (active ไม่ใช่ false) ของแผนกที่มีคิว · units = จำนวนเต็ม 1–200 (ผิด = 1) · เรียง sort (ไม่มี = ท้าย) → ชื่อ → id
  //   items / overtime / machineGroupId ที่ชี้กลุ่มที่ปิดใช้ / ไม่รู้จัก / คนละแผนก ถูกข้าม (งานนั้นไปตามลำดับถัดไป)
  function capacityIndex(capacity, plan) {
    const groupsByDept = new Map();
    const groupById = new Map();
    const itemGroups = new Map(); // "แผนก\nรหัสชิ้น" → groupId
    const overtime = new Map(); // groupId → Map วันที่ → ชั่วโมง
    const overrides = new Map(); // jobId → groupId
    // กลุ่มที่เปิดใช้ของแผนกนั้น · ไม่ใช่ = null
    const groupOf = (dept, id) => {
      const group = id === null || id === undefined ? null : groupById.get(String(id)) ?? null;
      return group && group.dept === dept ? group : null;
    };
    const out = { groupsByDept, groupById, itemGroups, overtime, overrides, groupOf };
    if (!capacity || typeof capacity !== "object") return out;
    for (const row of arrayOf(capacity.groups)) {
      if (!row || typeof row !== "object" || row.active === false || !QUEUE_DEPTS.includes(row.dept)) continue;
      const id = row.id === null || row.id === undefined ? "" : String(row.id);
      if (!id || groupById.has(id)) continue;
      const units = Math.floor(Number(row.units));
      const sort = row.sort === null || row.sort === undefined || row.sort === "" || !Number.isFinite(Number(row.sort)) ? null : Number(row.sort);
      const group = { id, dept: row.dept, name: String(row.name ?? ""), units: units >= 1 ? Math.min(units, MAX_GROUP_UNITS) : 1, sort };
      groupById.set(id, group);
      if (!groupsByDept.has(group.dept)) groupsByDept.set(group.dept, []);
      groupsByDept.get(group.dept).push(group);
    }
    for (const list of groupsByDept.values()) list.sort((a, b) => nullsLast(a.sort, b.sort) || compareText(a.name, b.name) || compareText(a.id, b.id));
    for (const row of arrayOf(capacity.items)) {
      const code = String(row?.itemCode ?? "");
      if (code && groupOf(row.dept, row.groupId)) itemGroups.set(`${row.dept}\n${code}`, String(row.groupId));
    }
    for (const row of arrayOf(capacity.overtime)) {
      const id = row?.groupId === null || row?.groupId === undefined ? "" : String(row.groupId);
      const hours = Number(row?.hours);
      if (!groupById.has(id) || !DATE_RE.test(String(row.date ?? "")) || !(hours > 0)) continue;
      if (!overtime.has(id)) overtime.set(id, new Map());
      overtime.get(id).set(String(row.date), hours);
    }
    if (groupById.size) {
      for (const row of planRowsOf(plan)) {
        if (!row || typeof row !== "object" || row.jobId === null || row.jobId === undefined || row.jobId === "") continue;
        if (row.machineGroupId !== null && row.machineGroupId !== undefined && row.machineGroupId !== "") overrides.set(String(row.jobId), String(row.machineGroupId));
      }
    }
    return out;
  }

  // ---------- เวลาของงาน (ชั่วโมงทำงาน) ----------
  // ชุดตารางค้นหาที่สร้างครั้งเดียวต่อข้อมูล (หลายพันงานต้องไม่ไล่ทั้งรายการทุกงาน)
  function hoursContext(input, now) {
    const targetIndex = costRules.deptTargetIndex(input?.grConfig ?? []);
    const plans = new Map();
    for (const plan of arrayOf(input?.grPlans)) if (plan?.jobId && Array.isArray(plan.steps) && plan.steps.length) plans.set(plan.jobId, plan);
    const items = new Map(arrayOf(input?.items).filter((item) => item?.code).map((item) => [item.code, item]));
    const boms = new Map(arrayOf(input?.boms).filter((bom) => bom?.status === "approved").map((bom) => [bom.itemCode, bom]));
    const recipeIds = new Map(arrayOf(input?.compounds).filter((row) => row?.code).map((row) => [row.code, String(row.recipeId ?? "").trim()]));
    const hasAccess = Array.isArray(input?.recipes) && Array.isArray(input?.standards); // null = บัญชีนี้อ่านสูตร / เวลามาตรฐานไม่ได้
    const recipeCache = new Map(); // recipeId → { recipe, batchKg, minutes } (หนึ่งสูตรคำนวณครั้งเดียว)
    const rates = rbRateIndex(input?.rbRates); // null = ไม่มีนาทีต่อ kg จากฐานข้อมูล (ใช้ทางเดิม: สูตร + เวลามาตรฐาน)
    const itemOf = (code) => items.get(code) ?? null;
    const { fixedDays, fallbackDays } = settingsOf(input?.settings);

    // สูตรยาง → น้ำหนักต่อชุดผสม (batchKg ไม่ขึ้นกับราคา จึงส่งราคาว่าง) + นาทีมาตรฐานรวมทุกขั้นของรหัสสินค้าของสูตร ณ วันนี้
    function recipeFacts(recipeId) {
      if (recipeCache.has(recipeId)) return recipeCache.get(recipeId);
      const recipe = costRules.currentRevision(input.recipes, recipeId);
      let facts = null;
      if (recipe) {
        const standard = costRules.standardAt(input.standards, recipe.productCode, now);
        facts = { batchKg: costRules.formulaCost(recipe, [], now).batchKg, minutes: standard ? costRules.standardMinutes(standard) : null };
      }
      recipeCache.set(recipeId, facts);
      return facts;
    }

    const fallback = (job, reason) => {
      const planned = Math.max(0, numOf(job?.qtyPlanned));
      const done = job?.status === "done";
      let hours = (fallbackDays[job?.dept] ?? 2) * HOURS_PER_DAY;
      if (!done && planned > 0 && numOf(job?.qtyDone) > 0) hours *= Math.max(0, planned - numOf(job?.qtyDone)) / planned; // งานที่เริ่มแล้ว: เหลือตามสัดส่วน
      if (!done) hours = Math.max(1, hours);
      return { hours, source: "fallback", reason };
    };

    // หน้าที่เดียว: jobHours ของงานหนึ่ง
    return function jobHours(job) {
      const dept = String(job?.dept ?? "");
      if (dept === "ST") return { hours: fixedDays.ST * HOURS_PER_DAY, source: "fixed", reason: "" };
      const planned = Math.max(0, numOf(job?.qtyPlanned));
      const qty = job?.status === "done" ? planned : Math.max(0, planned - numOf(job?.qtyDone));

      if (STEP_DEPTS.includes(dept)) {
        const all = (targetIndex.get(job?.itemCode) ?? []).filter((target) => target.dept === dept);
        const plan = plans.get(job.id);
        let steps = all;
        if (plan) {
          steps = [];
          for (const step of plan.steps) {
            const target = all.find((row) => row.stepCode === step?.code);
            if (!target) return fallback(job, "no-target"); // ขั้นในแผนที่ไม่มีเป้า = ไม่รู้เวลาของงานนี้
            steps.push(target);
          }
        }
        if (!steps.length) return fallback(job, "no-target");
        // perHour = ผลผลิตของทั้งทีมในขั้นนั้น (people คือจำนวนคนที่ต้องใช้ถึงจะได้อัตรานี้) จึงไม่หารด้วย people · ขั้นทำต่อกัน = บวก
        return { hours: steps.reduce((sum, target) => sum + qty / target.perHour, 0), source: "standard", reason: "" };
      }

      if (dept === "RB") {
        // ข้อมูลคาดการณ์ของฝ่ายขาย (app_gantt_forecast_inputs): ไม่มีทะเบียนชิ้น / สูตร / น้ำหนัก แต่งานมี rbMinutes = นาทีมาตรฐานของทั้ง qtyPlanned ที่ฐานข้อมูลคิดให้ (null = ไม่มีมาตรฐาน)
        //   ชั่วโมง = rbMinutes × ส่วนที่เหลือ ÷ qtyPlanned ÷ 60 · ใช้เมื่อหน้าไม่รู้จักชิ้นนี้เท่านั้น (ผู้อ่าน BOM ใช้ทางเดิม)
        if (job && Object.hasOwn(job, "rbMinutes") && !itemOf(job.itemCode)) {
          const minutes = job.rbMinutes === null || job.rbMinutes === "" ? NaN : Number(job.rbMinutes);
          if (!(minutes > 0) || !(planned > 0)) return fallback(job, "no-standard");
          return { hours: ((minutes / 60) * qty) / planned, source: "standard", reason: "" };
        }
        if (rates) {
          // นาทีต่อ kg จาก app_gantt_rb_rates (ไม่มีสูตร น้ำหนัก ราคา) · ชั่วโมง = จำนวน × kg ต่อหน่วย × นาทีต่อ kg ÷ 60 (= ชุดผสม × นาทีต่อชุด ÷ 60)
          const item = itemOf(job?.itemCode);
          const bom = boms.get(job?.itemCode) ?? null;
          const compound = item ? costRules.rbCompoundOf(item, bom, itemOf) : "";
          if (!compound) return fallback(job, "no-recipe");
          if (!rates.rates.has(compound)) return fallback(job, rates.missing.get(compound) ?? "no-recipe");
          const perKg = rates.rates.get(compound);
          if (!(perKg > 0)) return fallback(job, "no-standard");
          const kgPerUnit = costRules.rbKgPerUnit(item, bom);
          if (kgPerUnit === null || !(kgPerUnit > 0)) return fallback(job, "no-weight");
          return { hours: (qty * kgPerUnit * perKg) / 60, source: "standard", reason: "" };
        }
        if (!hasAccess) return fallback(job, "no-access");
        const item = itemOf(job?.itemCode);
        const bom = boms.get(job?.itemCode) ?? null;
        const compound = item ? costRules.rbCompoundOf(item, bom, itemOf) : "";
        const recipeId = compound ? recipeIds.get(compound) ?? "" : "";
        const facts = recipeId ? recipeFacts(recipeId) : null;
        if (!facts) return fallback(job, "no-recipe");
        if (!(facts.minutes > 0)) return fallback(job, "no-standard");
        const kgPerUnit = costRules.rbKgPerUnit(item, bom);
        if (kgPerUnit === null || !(kgPerUnit > 0) || !(facts.batchKg > 0)) return fallback(job, "no-weight");
        const batches = (qty * kgPerUnit) / facts.batchKg; // ไม่ปัดขึ้น: เศษชุดผสมนับตามสัดส่วน
        return { hours: (batches * facts.minutes) / 60, source: "standard", reason: "" };
      }
      return fallback(job, "no-target");
    };
  }

  // เวลาที่ใช้ของงานหนึ่ง { hours, source: "standard" | "fallback" | "fixed", reason } (กำหนดจำนวนวันเอง = source "manual" ใน buildSchedule) · reason ว่างยกเว้นเมื่อใช้เวลาสำรอง ("no-target" | "no-standard" | "no-recipe" | "no-weight" | "no-access")
  // input = { now, grConfig, grPlans, items, boms, compounds, recipes, standards, rbRates } (รูปแบบเดียวกับ buildSchedule) · มี rbRates = งาน RB ใช้นาทีต่อ kg จากฐานข้อมูลแทนสูตร + เวลามาตรฐาน
  function jobHours(job, input) {
    return hoursContext(input, msOf(input?.now) ?? Date.now())(job);
  }

  // ---------- งานที่ทำไปแล้ว ----------
  // เวลาเริ่มทำจริงเร็วสุดต่องานจากผลรายวัน (ที่ไม่ยกเลิก: วันที่ทำงาน 08:00 หรือเวลาบันทึก) และการส่งงาน (ที่ไม่ยกเลิก: sentAt) → Map jobId → ms
  function firstRecordTimes(input) {
    const first = new Map();
    const note = (jobId, ms) => { if (jobId && ms !== null) first.set(jobId, minOf(first.get(jobId) ?? null, ms)); };
    for (const record of arrayOf(input?.grRecords)) {
      if (!record || record.status === "void") continue;
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(record.workDate ?? "")) ? msOf(`${record.workDate}T08:00:00+07:00`) : null;
      note(record.jobId, minOf(day, msOf(record.createdAt)));
    }
    for (const row of arrayOf(input?.grHandovers)) if (row && row.status !== "cancelled") note(row.jobId, msOf(row.sentAt));
    return first;
  }
  // lotStarts = Map jobId → เวลาสร้างล็อตแรกของ RubberFlow (lotStartIndex) · ใช้กับงาน RB เท่านั้น
  function actualsFrom(job, first, lotStarts = null) {
    const planned = numOf(job?.qtyPlanned);
    const done = job?.status === "done";
    let start = first.get(job?.id) ?? null;
    for (const report of arrayOf(job?.reports)) if (report && report.kind !== "hold") start = minOf(start, msOf(report.at)); // รายงานพักงานไม่ใช่การเริ่มทำ
    // RB: เริ่มจริง = เร็วสุดของล็อตแรกใน RubberFlow กับรายงาน (กติกาเจ้าของ 2026-12-09) · ล็อตเป็นตัวตัดสิน = source "rf_lot"
    const lotStart = job?.dept === "RB" && lotStarts instanceof Map ? lotStarts.get(String(job?.id)) ?? null : null;
    let source = null;
    if (lotStart !== null && (start === null || lotStart <= start)) { start = lotStart; source = "rf_lot"; }
    const progress = done ? 1 : planned > 0 ? Math.min(1, Math.max(0, numOf(job?.qtyDone) / planned)) : 0;
    return { start, finish: done ? msOf(job?.doneAt) : null, progress, source };
  }
  // { start, finish, progress, source } ของงานหนึ่ง: start = เร็วสุดของรายงาน / ผลรายวัน / การส่งงาน / ล็อตแรกของ RubberFlow (งาน RB · input.rbLotStarts) (null = ยังไม่เริ่ม)
  //   finish = doneAt เมื่อเสร็จ · progress = qtyDone ÷ qtyPlanned (0–1) · source = "rf_lot" เมื่อเวลาเริ่มมาจากล็อตของ RubberFlow ไม่เช่นนั้น null
  function actualsOf(job, input) {
    return actualsFrom(job, firstRecordTimes(input), lotStartIndex(input?.rbLotStarts));
  }

  // ---------- สถานะของช่วง ----------
  // ตัดสินตามลำดับบนลงล่าง (ข้อแรกที่ตรงชนะ):
  //   เงื่อนไข                                              สถานะ
  //   done                                                  "done"
  //   ใบเลยกำหนด และช่วงนี้เองเสร็จหลังกำหนด (stageLate)       "late"
  //   ใบเลยกำหนด แต่ช่วงนี้ทันกำหนดของมัน                      "risk"
  //   ใบยังทันกำหนด แต่แผนกนี้เลยกำหนดของแผนก (lateDept)       "risk"
  //   เริ่มแล้ว (started)                                     "progress"
  //   อื่น ๆ                                                  "todo"
  // stageLate = เสร็จหลังกำหนดของงานเอง (dueAt) หรือหลังวันส่งมอบคลัง (whDue) เมื่อไม่มี dueAt / เป็นช่วงสังเคราะห์
  function stageState({ done = false, started = false, orderLate = false, stageLate = false, lateDept = false } = {}) {
    if (done) return "done";
    if (orderLate) return stageLate ? "late" : "risk";
    if (lateDept) return "risk";
    return started ? "progress" : "todo";
  }

  // ---------- ตารางเวลา ----------
  // ลำดับของใบ: วันส่งมอบคลัง → วันที่สั่ง (ไม่มี = ท้าย) → เลขใบ (เทียบรหัสอักขระ = collate "C")
  const orderCompare = (a, b) => nullsLast(msOf(a.whDue), msOf(b.whDue)) || nullsLast(msOf(a.orderedAt), msOf(b.orderedAt)) || compareText(String(a.id), String(b.id));

  // input = { now, orders, jobs, holidays, grConfig, grPlans, grRecords, grHandovers, items, boms, compounds, recipes, standards, includeCompleted }
  //   orders / jobs = รูปแบบ store ของ BOM (camelCase) · grConfig = [{ dept, steps, targets }] (grConfig(data, dept) ของแต่ละแผนก) · boms = BOM ทั้งหมด (ใช้เฉพาะที่ approved)
  //   compounds = [{ code, recipeId }] · recipes / standards เป็น null ได้ (บัญชีที่อ่านไม่ได้ → งาน RB ใช้เวลาสำรอง "no-access")
  //   plan = app_gantt_plan() ({ plans, queues }) หรือแค่ plans หรือ null · rbRates = app_gantt_rb_rates() หรือ null (ดูหัวไฟล์) · rfOrders = WO ของ RubberFlow ที่โหลดอยู่ หรือ null (ดู isJobStarted)
  // คิวของแผนก RB / GR / PT / BG / PK: (ก) งานที่เริ่มแล้ว ตามเวลาเริ่มจริง (ข) งานที่รอทำ (ยังไม่เริ่ม)
  //   มี plan.queues[แผนก] (ฐานข้อมูล · private.gantt_queue): งานที่รอทำ = id ในรายการนั้นตามลำดับพอดี · งานของแผนกที่ไม่เสร็จ ไม่พัก และไม่อยู่ในรายการ = เริ่มแล้ว
  //     id ในรายการที่ข้อมูลในหน้านี้ไม่รู้จัก (ยังไม่ตามทัน) ไม่วาด แต่ยังนับลำดับ (pendingIndex = ตำแหน่งในรายการ เลขเดียวกับประวัติ)
  //   ไม่มี (ทางสำรอง): งานด่วนก่อน แล้วงานอื่น · ในแต่ละกลุ่ม งานที่จัดลำดับไว้ (rank แล้วลำดับตั้งต้น) แทรกกับงานที่ยังไม่ถูกจัด (ลำดับตั้งต้น) แบบรวมสองรายการที่เรียงแล้ว
  //     ลำดับตั้งต้น = กำหนดส่งเข้าคลังของใบ → วันที่สั่ง → เลขใบ → เวลาสร้างงาน → id (ต้องตรงกับ private.gantt_queue ทุกข้อ รวมการตัดสินเมื่อเท่ากัน)
  //   วางทีละงาน: งานแรกตามลำดับที่ "เริ่มได้ไม่ก่อน" ไม่เกินเวลาที่คิวว่าง · ไม่มีเลย = งานที่วันเริ่มได้เร็วสุด (เท่ากัน = ตามลำดับ) · เริ่ม = ช้าสุดของ คิวว่าง / แผนกก่อนหน้าเสร็จ / 08:00 ของวันนั้น
  //   งานที่พักไว้ไม่อยู่ในคิว: เริ่มเมื่อพร้อม (ไม่ก่อนตอนนี้) และไม่ดันงานข้างหลัง · result.queues[แผนก] = งานที่รอทำตามลำดับ (= p_order ของ app_gantt_save)
  // เฟส 3: capacity = app_gantt_capacity() หรือ null · คิวของแผนกยังเป็นลำดับความสำคัญ แต่เวลาวางแยกตามช่องทาง (กลุ่มเครื่อง) ดูหัวไฟล์
  //   result.lanes = [{ id, dept, name, units, assigned, virtual }] · ช่วงของงานมี groupId / laneId / unit / workStart / readyAt (ดู jobStage)
  function buildSchedule(rawInput) {
    const input = rawInput ?? {};
    const now = msOf(input.now) ?? Date.now();
    const holidays = holidaySetOf(input.holidays);
    const hoursOf = hoursContext(input, now);
    const firstTimes = firstRecordTimes(input);
    const settings = settingsOf(input.settings);
    const lotStarts = lotStartIndex(input.rbLotStarts);
    const rod = rodIndex(input.rod);
    const plans = planIndex(input.plan);
    const serverQueues = serverQueuesOf(input.plan);
    const listed = new Map([...serverQueues].map(([dept, ids]) => [dept, new Set(ids)]));
    const rfOrders = Array.isArray(input.rfOrders) ? input.rfOrders : null; // WO ของ RubberFlow (ทางสำรอง: ตัดสินงาน RB ที่ผูก WO)
    const includeCompleted = input.includeCompleted === true;
    // ot = OT ของช่องทาง (Map วันที่ → ชั่วโมง) · null = เวลาทำงานปกติ
    const workFrom = (ms, ot = null) => nextWorkingInstant(ms, holidays, ot);
    const addHours = (start, hours, ot = null) => {
      const end = addWorkingHours(start, hours, holidays, ot);
      if (Number.isFinite(end)) return end;
      return Number.isFinite(start) ? start + BEYOND_SCAN_DAYS * DAY_MS : start; // ไกลเกินสแกน = ไกลมาก ไม่ใช่ศูนย์
    };
    const addDays = (start, days) => addHours(start, days * HOURS_PER_DAY);

    // ช่องทาง (lane) ของแผนกที่มีคิว: กลุ่มเครื่องที่เปิดใช้ (units เครื่อง + OT) · แผนกไม่มีกลุ่ม = "ทั้งแผนก" · งานที่ไม่มีกลุ่มในแผนกที่มีกลุ่ม = "ยังไม่ระบุกลุ่มเครื่อง" (สร้างเมื่อมีงานใช้)
    //   virtual = ไม่ใช่กลุ่มเครื่องจริง (1 เครื่อง ไม่มี OT) · assigned = false เฉพาะช่องทาง "ยังไม่ระบุกลุ่มเครื่อง"
    const capacity = capacityIndex(input.capacity, input.plan);
    const deptLanes = new Map(); // แผนก → ช่องทางของกลุ่ม (ตามลำดับ) หรือ [ทั้งแผนก]
    const laneById = new Map();
    const unassignedLanes = new Map(); // แผนก → ช่องทาง "ยังไม่ระบุกลุ่มเครื่อง" ที่มีงานใช้
    for (const dept of QUEUE_DEPTS) {
      const groups = capacity.groupsByDept.get(dept) ?? [];
      const lanes = groups.length
        ? groups.map((group) => ({ id: group.id, dept, name: group.name, units: group.units, assigned: true, virtual: false, groupId: group.id, ot: capacity.overtime.get(group.id) ?? null }))
        : [{ id: `${dept}:all`, dept, name: LANE_ALL_NAME, units: 1, assigned: true, virtual: true, groupId: null, ot: null }];
      deptLanes.set(dept, lanes);
      for (const lane of lanes) laneById.set(lane.id, lane);
    }
    // ช่องทางของงานหนึ่ง (กติกาเจ้าของข้อ 3): กลุ่มที่ตั้งให้งาน → กลุ่มตั้งต้นของชิ้น → ยังไม่ระบุ · แผนกที่ไม่มีคิว = null
    const laneOf = (job) => {
      const dept = job.dept;
      if (!QUEUE_DEPTS.includes(dept)) return null;
      if (!capacity.groupsByDept.has(dept)) return deptLanes.get(dept)[0];
      const group = capacity.groupOf(dept, capacity.overrides.get(String(job.id))) ?? capacity.groupOf(dept, capacity.itemGroups.get(`${dept}\n${String(job.itemCode ?? "")}`));
      if (group) return laneById.get(group.id);
      if (!unassignedLanes.has(dept)) unassignedLanes.set(dept, { id: `${dept}:none`, dept, name: LANE_NONE_NAME, units: 1, assigned: false, virtual: true, groupId: null, ot: null });
      return unassignedLanes.get(dept);
    };

    // ใบที่จัดตาราง: ปล่อยผลิต / กำลังผลิต (+ ปิดแล้วเมื่อขอ) เรียงตามวันส่งมอบคลัง (ไม่มี = ท้ายสุด) · ใบร่าง / ยกเลิก / ข้อมูลผิดข้าม
    const orders = arrayOf(input.orders).filter((order) => order && typeof order === "object" && order.id
      && (SCHEDULED_ORDER_STATUS.includes(order.status) || (includeCompleted && order.status === "completed"))).sort(orderCompare);
    const rank = new Map(orders.map((order, index) => [order.id, index]));
    const orderById = new Map(orders.map((order) => [order.id, order]));

    // งานจริงของใบที่จัดตาราง (แถวที่ไม่มี id / แผนกที่ไม่มีตาราง / ยกเลิก ข้าม) · ผูกข้อมูลที่คำนวณครั้งเดียว
    const entriesByOrder = new Map();
    const openUnassigned = new Set();
    let planBehind = false;
    for (const job of arrayOf(input.jobs)) {
      if (!job || typeof job !== "object" || !job.id || !orderById.has(job.orderId) || !JOB_DEPTS.includes(job.dept) || job.status === "cancelled") continue;
      const order = orderById.get(job.orderId);
      const actual = actualsFrom(job, firstTimes, lotStarts);
      const done = job.status === "done" || order.status === "completed"; // งานของใบที่ปิดแล้วนับว่าจบ (ไม่นับเป็นงานค้าง)
      // มีคิวจากฐานข้อมูล: อยู่ในรายการ = รอทำ · ไม่อยู่ (ไม่เสร็จ ไม่พัก) = เริ่มแล้ว · ไม่มี: เริ่มแล้วตาม isJobStarted (ไม่รู้สถานะ WO = ไม่นับการผูก) · งานพักแยกออก (ไม่อยู่ในคิว)
      const queue = listed.get(job.dept) ?? null;
      const inQueue = !done && queue !== null && queue.has(String(job.id));
      const hold = !done && !inQueue && job.status === "hold";
      // ทางสำรอง: งาน RB ที่มีล็อตใน RubberFlow แล้ว = เริ่มแล้ว (ล็อตเกิดหลังเริ่มผสม) แม้หน้าไม่รู้สถานะ WO
      const started = !done && !hold && !inQueue && (queue !== null || isJobStarted(job, rfOrders, false) || (job.dept === "RB" && lotStarts.has(String(job.id))));
      // คิวที่โหลดไว้ยังไม่รู้จักงานนี้ ทั้งที่ในหน้าไม่มีร่องรอยว่าเริ่ม (เช่น ใบเพิ่งปล่อยหลังโหลดแผน) = แผนที่โหลดไว้ตามไม่ทัน · งานที่ผูก WO ไม่นับ (หน้าไม่รู้สถานะ WO)
      if (started && queue !== null && job.externalRef == null && !isJobStarted(job, null, false)) planBehind = true;
      const plan = done ? NO_PLAN : plans.get(String(job.id)) ?? NO_PLAN;
      const computed = hoursOf(job);
      const hours = plan.manualDays !== null ? manualHours(job, plan.manualDays, computed) : computed;
      const entry = { job, order, actual, hours, done, hold, inQueue, started, created: msOf(job.createdAt), plan, lane: laneOf(job) };
      if (!done && entry.lane && !entry.lane.assigned) openUnassigned.add(entry.lane.id); // ช่อง "ยังไม่ระบุ" แสดงเฉพาะเมื่อมีงานที่ยังไม่เสร็จ
      if (!entriesByOrder.has(order.id)) entriesByOrder.set(order.id, []);
      entriesByOrder.get(order.id).push(entry);
    }

    const stages = [];
    const stagesByOrder = new Map(orders.map((order) => [order.id, []]));
    const finishes = new Map(orders.map((order) => [order.id, new Map()])); // ใบ → แผนก → เวลาเสร็จล่าสุดของช่วงในแผนกนั้น
    const addStage = (order, stage) => {
      stages.push(stage);
      stagesByOrder.get(order.id).push(stage);
      const byDept = finishes.get(order.id);
      byDept.set(stage.dept, Math.max(byDept.get(stage.dept) ?? -Infinity, stage.plannedFinish));
    };
    // เวลาเสร็จล่าสุดของแผนกก่อนหน้า (เฉพาะที่ใบนี้มีช่วงอยู่) · ไม่มีเลย = ปัจจุบัน
    const readyOf = (orderId, dept) => {
      let ready = now;
      for (const before of PREDECESSORS[dept] ?? []) ready = Math.max(ready, finishes.get(orderId).get(before) ?? -Infinity);
      return ready;
    };

    // queueIndex = ลำดับแถวในคิวของแผนก (1 = หัวคิว รวมงานที่เริ่มแล้ว · ใช้เรียงแถว) · null = ไม่อยู่ในคิว (เสร็จ / พัก / แผนกที่ไม่มีคิว)
    // pendingIndex = ลำดับที่รอทำ (ตำแหน่งในบรรดางานที่ยังไม่เริ่ม 1..n · เลขเดียวกับประวัติการแก้และหน้าต่างแก้) · null = เริ่มแล้ว / ไม่อยู่ในคิว
    // rank / urgent / locked / startNotBefore = แผนที่จัดไว้ของงานที่ยังไม่เสร็จ · movable = งานที่ยังไม่เริ่มในคิว (ย้ายลำดับได้)
    // manualDays = จำนวนวันทำงานที่กำหนดเอง (null = ตามคำนวณ) · computedHours / computedSource / computedReason = เวลาที่คำนวณได้ (เท่ากับ hours / source / reason เมื่อไม่ได้กำหนดเอง)
    // เฟส 3: laneId = ช่องทาง (result.lanes · null = แผนกที่ไม่มีคิว / ช่วงสังเคราะห์) · groupId = กลุ่มเครื่อง (null = ช่องทางเสมือน) · unit = เครื่องที่ 1..N ของกลุ่ม (null = ช่องทางเสมือน / เสร็จ / พัก)
    //   workStart = เวลาที่เริ่มลงมือตามแผน (งานที่เริ่มแล้ว = เมื่อเครื่องรับงานต่อจากตอนนี้ · อื่น ๆ = plannedStart) · readyAt = เวลาที่เริ่มได้เร็วสุดถ้ามีเครื่องว่าง (แผนกก่อนหน้า / เริ่มได้ไม่ก่อน · null = เสร็จแล้ว)
    //   workStart / readyAt ใช้แบ่งภาระงานลงสัปดาห์ใน capacityLoad
    const jobStage = (entry, plannedStart, plannedFinish, queueIndex = null, pendingIndex = null, slot = {}) => {
      const { job, actual, hours, plan, lane } = entry;
      const dueAt = msOf(job.dueAt);
      return {
        id: String(job.id), orderId: entry.order.id, dept: job.dept, itemCode: String(job.itemCode ?? ""), name: String(job.name ?? ""), kind: String(job.kind ?? ""), uom: String(job.uom ?? ""),
        synthetic: false, jobId: String(job.id), status: String(job.status ?? ""), hold: !entry.inQueue && job.status === "hold", done: entry.done,
        qtyPlanned: numOf(job.qtyPlanned), qtyDone: numOf(job.qtyDone), qtyReject: numOf(job.qtyReject), dueAt,
        plannedStart, plannedFinish, hours: hours.hours, source: hours.source, reason: hours.reason,
        manualDays: plan.manualDays ?? null, computedHours: (hours.computed ?? hours).hours, computedSource: (hours.computed ?? hours).source, computedReason: (hours.computed ?? hours).reason,
        actualStart: actual.start, actualFinish: actual.finish, progress: entry.done ? 1 : actual.progress, actualSource: actual.source ?? null,
        lateDept: false, state: "todo",
        queueIndex, pendingIndex, rank: plan.rank, urgent: plan.urgent, locked: plan.locked, startNotBefore: plan.startNotBefore,
        movable: queueIndex !== null && !entry.done && !entry.hold && !entry.started,
        groupId: lane?.groupId ?? null, laneId: lane?.id ?? null, unit: slot.unit ?? null,
        workStart: slot.workStart ?? plannedStart, readyAt: entry.done ? null : slot.readyAt ?? plannedStart,
      };
    };

    // 1) งานที่เสร็จแล้ว: วันที่จริง ไม่กินคิว (ใบที่ปิดแล้วที่งานไม่มี doneAt ใช้รายงานล่าสุด หรือเวลาปิดใบ)
    for (const entries of entriesByOrder.values()) {
      for (const entry of entries) {
        if (!entry.done) continue;
        const { job, actual, order } = entry;
        const lastReport = arrayOf(job.reports).reduce((latest, report) => Math.max(latest, msOf(report?.at) ?? -Infinity), -Infinity);
        const finish = actual.finish ?? (Number.isFinite(lastReport) ? lastReport : null) ?? actual.start ?? msOf(order.completedAt) ?? now;
        const start = Math.min(actual.start ?? finish, finish);
        addStage(order, jobStage(entry, start, finish));
      }
    }

    // 2) งานที่ยังไม่เสร็จ: ตามแผนก ตามลำดับพึ่งพา (ST, RB, [SR, QA], GR, PT, BG, PK, [WH]) — แผนกถัดไปอ่านเวลาเสร็จของแผนกก่อนหน้า
    const pending = new Map(STAGE_DEPTS.map((dept) => [dept, []]));
    for (const entries of entriesByOrder.values()) for (const entry of entries) if (!entry.done) pending.get(entry.job.dept).push(entry);
    const queueLists = {}; // แผนก → id ของงานที่รอทำตามลำดับ (result.queues)

    // ลำดับตั้งต้น: ใบ (วันส่งมอบคลัง → วันที่สั่ง → เลขใบ ตาม orderCompare) → เวลาสร้างงาน (ไม่มี = ท้าย) → id
    //   ต้องเท่ากับคีย์ตั้งต้นของ private.gantt_queue (wh_due, ordered_at, pi_no collate "C", bom_ms(created_at), job_no collate "C") และ ganttQueue ของ harness mock ทุกข้อ
    const defaultCompare = (a, b) => rank.get(a.order.id) - rank.get(b.order.id) || nullsLast(a.created, b.created) || compareText(String(a.job.id), String(b.job.id));
    // รวมงานที่จัดลำดับไว้ (ตาม rank แล้วลำดับตั้งต้น) กับงานที่ยังไม่ถูกจัด (ตามลำดับตั้งต้น): หยิบงานที่ยังไม่ถูกจัดเมื่อลำดับตั้งต้นของมันมาก่อนงานที่จัดไว้ตัวถัดไปเท่านั้น
    //   (เหมือนการรวมของ private.gantt_queue · ใช้เฉพาะเมื่อไม่มีคิวจากฐานข้อมูล)
    function mergeRanked(list) {
      const ranked = list.filter((entry) => entry.plan.rank !== null).sort((a, b) => a.plan.rank - b.plan.rank || defaultCompare(a, b));
      const loose = list.filter((entry) => entry.plan.rank === null).sort(defaultCompare);
      const out = [];
      let i = 0;
      let j = 0;
      while (i < ranked.length || j < loose.length) {
        if (j >= loose.length) out.push(ranked[i++]);
        else if (i >= ranked.length || defaultCompare(loose[j], ranked[i]) < 0) out.push(loose[j++]);
        else out.push(ranked[i++]);
      }
      return out;
    }
    // ชุดเดิมของเฟส 1 สำหรับแผนกที่ไม่มีคิว (ST): เริ่มแล้ว = ตอนนี้ · ไม่เริ่ม = เมื่อแผนกก่อนหน้าพร้อม
    function placeFree(list, dept) {
      list.sort((a, b) => (b.started - a.started) || (a.started ? (a.actual.start ?? now) - (b.actual.start ?? now) : 0) || defaultCompare(a, b));
      for (const entry of list) {
        const { order, actual, hours } = entry;
        let start = entry.started ? actual.start ?? now : workFrom(Math.max(now, readyOf(order.id, dept)));
        if (!Number.isFinite(start)) start = now;
        const finish = addHours(entry.started ? now : start, hours.hours);
        let workStart = entry.started ? workFrom(now) : start;
        if (!Number.isFinite(workStart)) workStart = start;
        addStage(order, jobStage(entry, start, Math.max(start, finish), null, null, { workStart, readyAt: workStart }));
      }
    }
    function placeDept(dept) {
      const list = pending.get(dept);
      if (!QUEUE_DEPTS.includes(dept)) { placeFree(list, dept); return; }
      // กติกาเจ้าของ: แต่ละแผนกทำทีละงานต่อกัน (คิวเดียว) ทั้งงานที่มีและไม่มีเวลามาตรฐาน
      const started = list.filter((entry) => entry.started).sort((a, b) => (a.actual.start ?? now) - (b.actual.start ?? now) || defaultCompare(a, b));
      // งานที่รอทำ: ตามรายการของฐานข้อมูล (ข้าม id ที่ไม่รู้จัก แต่นับตำแหน่ง) · ไม่มีรายการ = งานด่วนก่อน แล้วรวมลำดับที่จัดกับลำดับตั้งต้น
      const pendingIndex = new Map();
      let waiting;
      if (serverQueues.has(dept)) {
        const byId = new Map(list.filter((entry) => entry.inQueue).map((entry) => [String(entry.job.id), entry]));
        waiting = [];
        serverQueues.get(dept).forEach((id, index) => {
          const entry = byId.get(id);
          if (!entry) return;
          waiting.push(entry);
          pendingIndex.set(entry, index + 1);
        });
        queueLists[dept] = [...serverQueues.get(dept)];
      } else {
        const free = list.filter((entry) => !entry.started && !entry.hold);
        waiting = [...mergeRanked(free.filter((entry) => entry.plan.urgent)), ...mergeRanked(free.filter((entry) => !entry.plan.urgent))];
        waiting.forEach((entry, index) => pendingIndex.set(entry, index + 1));
        queueLists[dept] = waiting.map((entry) => String(entry.job.id));
      }
      const order = [...started, ...waiting];
      const indexOf = new Map(order.map((entry, index) => [entry, index + 1]));
      // ลำดับของคิว (queueIndex / pendingIndex) เป็นของทั้งแผนก · เวลาวางแยกตามช่องทาง: แต่ละช่องทางมีเครื่อง units ตัว แต่ละตัวมีเวลาที่ว่างของตัวเอง
      //   ช่องทางเสมือน (ทั้งแผนก / ยังไม่ระบุกลุ่มเครื่อง) = 1 เครื่อง ไม่มี OT = คิวเดียวแบบเฟส 2 ทุกประการ
      const freeTimes = new Map(); // laneId → [เวลาที่เครื่องแต่ละตัวว่าง]
      const unitsOf = (lane) => {
        if (!freeTimes.has(lane.id)) freeTimes.set(lane.id, new Array(lane.units).fill(workFrom(now, lane.ot)));
        return freeTimes.get(lane.id);
      };
      // เครื่องที่ว่างเร็วสุด (เท่ากัน = เครื่องเลขน้อย)
      const earliestUnit = (frees) => {
        let best = 0;
        for (let index = 1; index < frees.length; index += 1) if (frees[index] < frees[best]) best = index;
        return best;
      };
      const unitNo = (lane, index) => (lane.virtual ? null : index + 1);
      // งานที่เริ่มแล้ว (ตามเวลาเริ่มจริง): ได้เครื่องที่ว่างเร็วสุดของช่องทาง · เกินจำนวนเครื่อง = ต่อท้ายเครื่องที่ว่างเร็วสุด
      for (const entry of started) {
        const { lane } = entry;
        const frees = unitsOf(lane);
        const unit = earliestUnit(frees);
        const start = entry.actual.start ?? now;
        const from = Math.max(now, frees[unit]);
        const finish = addHours(from, entry.hours.hours, lane.ot);
        frees[unit] = Math.max(frees[unit], finish);
        let workStart = workFrom(from, lane.ot);
        if (!Number.isFinite(workStart)) workStart = start;
        let readyAt = workFrom(now, lane.ot);
        if (!Number.isFinite(readyAt)) readyAt = workStart;
        addStage(entry.order, jobStage(entry, start, Math.max(start, finish), indexOf.get(entry), null, { unit: unitNo(lane, unit), workStart, readyAt }));
      }
      // งานที่ยังไม่เริ่ม แยกตามช่องทาง (คงลำดับของคิว): ณ เวลาที่เครื่องตัวแรกของช่องทางว่าง เลือกงานแรกตามลำดับที่ "เริ่มได้ไม่ก่อน" ถึงแล้ว · ไม่มี = งานที่วันเริ่มได้เร็วสุด
      const byLane = new Map();
      for (const entry of order.slice(started.length)) {
        if (!byLane.has(entry.lane.id)) byLane.set(entry.lane.id, []);
        byLane.get(entry.lane.id).push(entry);
      }
      for (const remaining of byLane.values()) {
        const { lane } = remaining[0];
        const frees = unitsOf(lane);
        while (remaining.length) {
          const unit = earliestUnit(frees);
          const free = frees[unit];
          let pick = remaining.findIndex((entry) => entry.plan.startNotBefore === null || entry.plan.startNotBefore <= free);
          if (pick < 0) {
            pick = 0;
            for (let index = 1; index < remaining.length; index += 1) if (remaining[index].plan.startNotBefore < remaining[pick].plan.startNotBefore) pick = index;
          }
          const [entry] = remaining.splice(pick, 1);
          const ready = Math.max(readyOf(entry.order.id, dept), entry.plan.startNotBefore ?? -Infinity);
          let start = workFrom(Math.max(free, ready), lane.ot);
          if (!Number.isFinite(start)) start = now;
          const finish = addHours(start, entry.hours.hours, lane.ot);
          frees[unit] = Math.max(free, finish);
          let readyAt = workFrom(ready, lane.ot);
          if (!Number.isFinite(readyAt)) readyAt = start;
          addStage(entry.order, jobStage(entry, start, Math.max(start, finish), indexOf.get(entry), pendingIndex.get(entry) ?? null, { unit: unitNo(lane, unit), workStart: start, readyAt }));
        }
      }
      // งานที่พักไว้: ไม่อยู่ในคิว เริ่มเมื่อพร้อม (ตามเวลาทำงาน + OT ของช่องทางของมัน) และไม่ขยับเวลาที่เครื่องว่าง
      for (const entry of list.filter((item) => item.hold).sort(defaultCompare)) {
        let start = workFrom(Math.max(now, readyOf(entry.order.id, dept)), entry.lane.ot);
        if (!Number.isFinite(start)) start = now;
        const finish = addHours(start, entry.hours.hours, entry.lane.ot);
        addStage(entry.order, jobStage(entry, start, Math.max(start, finish)));
      }
    }

    // ช่วงสังเคราะห์ของใบ (ไม่มีแถวใน jobs)
    const syntheticStage = (order, dept, plannedStart, plannedFinish, done, extra = {}) => ({
      id: `${dept}:${order.id}`, orderId: order.id, dept, itemCode: "", name: SYNTHETIC_NAME[dept], kind: "", uom: "", synthetic: true, jobId: null,
      status: done ? "done" : "todo", hold: false, done, qtyPlanned: 0, qtyDone: 0, qtyReject: 0, dueAt: null,
      plannedStart, plannedFinish, hours: HOURS_PER_DAY * settings.fixedDays[dept], source: "fixed", reason: "",
      manualDays: null, computedHours: HOURS_PER_DAY * settings.fixedDays[dept], computedSource: "fixed", computedReason: "",
      actualStart: null, actualFinish: null, progress: done ? 1 : 0, actualSource: null, lateDept: false, state: "todo",
      queueIndex: null, pendingIndex: null, rank: null, urgent: false, locked: false, startNotBefore: null, movable: false,
      groupId: null, laneId: null, unit: null, workStart: plannedStart, readyAt: null, ...extra,
    });

    placeDept("ST");
    placeDept("RB");
    // SR + QA: เฉพาะใบที่มีงาน RB · SR เริ่มเมื่อ RB เสร็จ · QA ปล่อยหลังพักยาง (วันปฏิทิน นับเวลา 24 ชม. ไม่ใช่เวลาทำงาน) และหลัง SR
    //   วันพักยางต่อชิ้น (settings.restOf · ไม่ตั้ง = defaultRestDays 4): แต่ละงาน RB พักนับจากเวลาเสร็จของงานนั้น · QA ของใบรอการพักที่จบช้าสุด · restDays ของช่วง QA = วันพักที่นานสุดของใบ
    // ไม่มีข้อมูลจริง (ทางเดิมของเฟส 1): คำนวณจากเวลา RB เสร็จจริง (ไม่ถูกเลื่อนมาที่ "ตอนนี้" เมื่อ RB เสร็จนานแล้ว) · แต่ละช่วงเสร็จเมื่อเวลาที่คำนวณผ่านไปแล้ว หรือเมื่อมีงาน GR ของใบเริ่ม / เสร็จแล้ว (SR และ QA เสร็จทั้งคู่)
    // ข้อมูลจริง (input.rod ของ app_gantt_actuals · ผลรวมต่องาน RB ที่ฐานข้อมูลคำนวณ · กติกาเจ้าของ 2026-12-09) ของงาน RB ในใบนี้:
    //   SR เริ่ม = รับล็อตแรก (srFirstAt) · SR เสร็จ = รับล็อตล่าสุด (srLastAt) เมื่องาน RB ของใบเสร็จทุกงาน ทุกงานมีล็อตที่รับแล้ว และไม่มีล็อตที่ยังไม่รับ (actualSource "rod_receive")
    //   มีล็อตที่ยังไม่รับ (srPending) = SR ยังไม่เสร็จ แม้เวลาที่คำนวณผ่านไปแล้ว (แผนเสร็จไม่ก่อนตอนนี้)
    //   QA เสร็จ = qaReleaseAt ล่าสุด เมื่อ SR เสร็จ และทุกงาน RB ของใบมี qaReleaseAt ที่ไม่ใช่อนาคตและไม่ติด qaBlocked (actualSource "qa_release") · QA เริ่ม = งานแรกที่ปล่อยแล้ว
    //   งานที่มีข้อมูลจริงแต่ยังปล่อยไม่ได้ (รอหัวหน้า QA ตัดสิน · ทุกล็อตถูกคืน / ทิ้ง · ยังพักไม่ครบ · ยังไม่รับ) = QA ยังไม่เสร็จ ไม่ใช้การเดาจากเวลา
    //     แผนเสร็จของ QA ไม่ก่อน max(ตอนนี้, qaReleaseAt) จึงดัน GR ออกไปด้วย
    //   ทุกงานที่มีข้อมูลจริงปล่อยแล้วแต่บางงานไม่มีข้อมูลจริง = เสร็จตามทางเดิม (เวลาที่คำนวณผ่านไปแล้ว หรืองาน GR เริ่มแล้ว)
    // ช่วงที่เริ่มแล้วแต่ยังไม่เสร็จ = "progress" · RB ยังไม่เสร็จทุกงาน = ตามเวลา RB ที่วางแผน (ซึ่งไม่ก่อนตอนนี้อยู่แล้ว)
    for (const order of orders) {
      const rb = stagesByOrder.get(order.id).filter((stage) => stage.dept === "RB");
      if (!rb.length) continue;
      const rbFinish = Math.max(...rb.map((stage) => stage.plannedFinish));
      const allRbDone = rb.every((stage) => stage.done);
      const grStarted = (entriesByOrder.get(order.id) ?? []).some((entry) => entry.job.dept === "GR" && (entry.done || entry.started));
      const restDays = Math.max(...rb.map((stage) => settings.restOf(stage.itemCode)));
      const restEnd = Math.max(...rb.map((stage) => stage.plannedFinish + settings.restOf(stage.itemCode) * DAY_MS));
      let srStart = workFrom(rbFinish);
      if (!Number.isFinite(srStart)) srStart = now;
      let srFinish = addDays(srStart, settings.fixedDays.SR);
      let srDone = allRbDone && (grStarted || srFinish <= now);
      // ข้อมูลจริงต่องาน RB ของใบ (null = งานนั้นไม่มีข้อมูล)
      const rodOf = rb.map((stage) => rod.get(stage.jobId) ?? null);
      const withRod = rodOf.filter((row) => row !== null);
      const sr = { actualStart: null, actualFinish: null, actualSource: null };
      const qa = { actualStart: null, actualFinish: null, actualSource: null };
      if (withRod.length) {
        const firsts = withRod.map((row) => row.srFirstAt).filter((ms) => ms !== null);
        if (firsts.length) {
          sr.actualStart = Math.min(...firsts);
          sr.actualSource = "rod_receive";
          srStart = sr.actualStart;
        }
        if (withRod.some((row) => row.srPending)) srDone = false;
        else if (allRbDone && rodOf.every((row) => row !== null && row.srLastAt !== null)) {
          sr.actualFinish = Math.max(...rodOf.map((row) => row.srLastAt));
          srDone = true;
        }
        srFinish = Math.max(sr.actualFinish ?? srFinish, srStart);
        if (!srDone) srFinish = Math.max(srFinish, now);
      }
      let qaStart = workFrom(Math.max(srFinish, restEnd));
      if (!Number.isFinite(qaStart)) qaStart = now;
      let qaFinish = addDays(qaStart, settings.fixedDays.QA);
      let qaDone = allRbDone && (grStarted || qaFinish <= now);
      if (withRod.length) {
        const releasedOf = (row) => row !== null && !row.qaBlocked && row.qaReleaseAt !== null && row.qaReleaseAt <= now;
        const released = withRod.filter(releasedOf).map((row) => row.qaReleaseAt);
        if (released.length) {
          qa.actualStart = Math.min(...released);
          qa.actualSource = "qa_release";
          qaStart = qa.actualStart;
        }
        if (srDone && rodOf.every(releasedOf)) {
          qa.actualFinish = Math.max(...released);
          qaDone = true;
          qaFinish = Math.max(qa.actualFinish, qaStart);
        } else if (!srDone || withRod.some((row) => !releasedOf(row))) {
          // ข้อมูลจริงบอกว่ายังปล่อยไม่ได้: ไม่เดาจากเวลา · เสร็จไม่ก่อนตอนนี้และไม่ก่อนเวลาปล่อยที่รู้แล้ว (เช่น ล็อตที่ยังพักอยู่)
          qaDone = false;
          const known = withRod.map((row) => row.qaReleaseAt).filter((ms) => ms !== null);
          qaFinish = Math.max(qaFinish, qaStart, now, ...known);
        } else {
          qaFinish = Math.max(qaFinish, qaStart);
        }
      }
      const srStage = syntheticStage(order, "SR", srStart, srFinish, srDone, sr);
      const qaStage = syntheticStage(order, "QA", qaStart, qaFinish, qaDone, { ...qa, restStart: rbFinish, restEnd: qa.actualFinish !== null ? Math.max(rbFinish, Math.min(restEnd, qa.actualFinish)) : restEnd, restDays });
      addStage(order, srStage);
      addStage(order, qaStage);
    }
    placeDept("GR");
    placeDept("PT");
    placeDept("BG");
    placeDept("PK");
    // WH: เริ่มเมื่อ PK เสร็จ (ใบที่ไม่มีงาน PK ใช้ช่วงที่เสร็จช้าสุดของใบ) · เสร็จเมื่อใบปิด (completed)
    for (const order of orders) {
      const own = stagesByOrder.get(order.id);
      const pk = own.filter((stage) => stage.dept === "PK");
      const latestFinish = (pk.length ? pk : own).reduce((latest, stage) => Math.max(latest, stage.plannedFinish), -Infinity);
      const done = order.status === "completed";
      const completedAt = msOf(order.completedAt);
      const after = Number.isFinite(latestFinish) ? latestFinish : now;
      let start = workFrom(done ? after : Math.max(now, after));
      if (!Number.isFinite(start)) start = now;
      let finish = addDays(start, settings.fixedDays.WH);
      if (done && completedAt !== null) { finish = completedAt; start = Math.min(start, finish); }
      const stage = syntheticStage(order, "WH", start, finish, done);
      if (done && completedAt !== null) stage.actualFinish = completedAt;
      addStage(order, stage);
    }

    // 3) กำหนดเสร็จ / สถานะ
    const orderRows = [];
    const stageById = new Map(stages.map((stage) => [stage.id, stage]));
    for (const order of orders) {
      const own = stagesByOrder.get(order.id);
      const whDue = msOf(order.whDue);
      const dueEnd = whDue === null ? NaN : endOfBangkokDay(whDue);
      const warehouse = stageById.get(`WH:${order.id}`);
      const finish = warehouse.plannedFinish;
      const late = whDue !== null && finish > dueEnd;
      for (const stage of own) {
        const jobDue = stage.dueAt === null ? NaN : endOfBangkokDay(stage.dueAt);
        stage.lateDept = !stage.synthetic && Number.isFinite(jobDue) && stage.plannedFinish > jobDue;
        const limit = !stage.synthetic && Number.isFinite(jobDue) ? jobDue : dueEnd;
        const stageLate = Number.isFinite(limit) && stage.plannedFinish > limit;
        // SR / QA: มีข้อมูลจริง (รับล็อต / ปล่อยล็อตแล้ว) หรือเวลาที่คำนวณจากการเสร็จของ RB ผ่านจุดเริ่มไปแล้ว = เริ่มแล้ว (WH เริ่มเมื่อ PK เสร็จจริง ไม่นับ)
        const started = stage.synthetic ? (stage.dept === "SR" || stage.dept === "QA") && (stage.actualStart !== null || stage.plannedStart < now) : stage.actualStart !== null || stage.status === "in_progress";
        stage.state = stageState({ done: stage.done, started, orderLate: late, stageLate, lateDept: stage.lateDept });
      }
      const real = own.filter((stage) => !stage.synthetic);
      const planned = real.reduce((sum, stage) => sum + stage.qtyPlanned, 0);
      const doneQty = real.reduce((sum, stage) => sum + stage.qtyDone, 0);
      orderRows.push({
        id: order.id, no: String(order.id), customer: String(order.customer ?? ""), whDue, status: order.status,
        start: Math.min(...own.map((stage) => stage.plannedStart)), finish, late,
        daysLate: late ? Math.ceil((finish - dueEnd) / DAY_MS) : 0,
        progress: planned > 0 ? Math.min(1, Math.max(0, doneQty / planned)) : 0,
        hasFallback: real.some((stage) => stage.source === "fallback"), stageIds: own.map((stage) => stage.id),
      });
    }

    // ลำดับแถวต่อแผนก: ตามเวลาเริ่มตามแผน · แผนกที่มีคิว = งานที่เสร็จแล้ว (ตามเวลา) → คิว (ตาม queueIndex) → งานที่พักไว้ (นอกคิว ตามเวลา)
    const byDept = Object.fromEntries(STAGE_DEPTS.map((dept) => [dept, []]));
    const band = (stage) => (stage.queueIndex !== null ? 1 : stage.hold && !stage.done && QUEUE_DEPTS.includes(stage.dept) ? 2 : 0);
    for (const stage of [...stages].sort((a, b) => band(a) - band(b) || (band(a) === 1 ? a.queueIndex - b.queueIndex : 0) || a.plannedStart - b.plannedStart || compareText(a.id, b.id))) byDept[stage.dept].push(stage.id);

    let start = null;
    let end = null;
    const widen = (ms, isStart) => {
      if (!Number.isFinite(ms)) return;
      if (isStart) start = minOf(start, ms); else end = end === null ? ms : Math.max(end, ms);
    };
    for (const stage of stages) {
      widen(stage.plannedStart, true); widen(stage.actualStart, true);
      widen(stage.plannedFinish, false); widen(stage.actualFinish, false);
    }
    for (const order of orders) widen(msOf(order.whDue), false);

    return {
      now, horizon: { start: start ?? now, end: end ?? now },
      stages, orders: orderRows, byDept, queues: Object.fromEntries(QUEUE_DEPTS.map((dept) => [dept, queueLists[dept] ?? []])), planBehind,
      // ค่าที่ใช้คำนวณรอบนี้ (ค่าที่เจ้าของตั้ง หรือค่าคงที่) · หน้าใช้บอกจำนวนวันในรายละเอียด
      settings: { fixedDays: settings.fixedDays, fallbackDays: settings.fallbackDays, defaultRestDays: settings.defaultRestDays },
      // ช่องทางทุกช่องของแผนกที่มีคิว ตามลำดับแผนก (QUEUE_DEPTS) → กลุ่มตามลำดับที่ตั้ง → "ยังไม่ระบุกลุ่มเครื่อง" (เมื่อมีงาน)
      lanes: QUEUE_DEPTS.flatMap((dept) => [...deptLanes.get(dept), ...(unassignedLanes.has(dept) && openUnassigned.has(`${dept}:none`) ? [unassignedLanes.get(dept)] : [])])
        .map((lane) => ({ id: lane.id, dept: lane.dept, name: lane.name, units: lane.units, assigned: lane.assigned, virtual: lane.virtual })),
      counts: {
        stages: stages.length,
        standard: stages.filter((stage) => stage.source === "standard").length,
        fallback: stages.filter((stage) => stage.source === "fallback").length,
        fixed: stages.filter((stage) => stage.source === "fixed").length,
        manual: stages.filter((stage) => stage.source === "manual").length, // กำหนดจำนวนวันเอง (standard + fallback + fixed + manual = stages)
        lateOrders: orderRows.filter((row) => row.late).length,
        riskStages: stages.filter((stage) => stage.state === "risk").length,
      },
    };
  }

  // ---------- เฟส 2: ลำดับคิวที่ส่งให้ฐานข้อมูล และผลของการแก้ ----------
  // งานที่ยังไม่เริ่มของแผนกหนึ่งตามลำดับคิวปัจจุบัน (id ของงาน) = p_order ของ app_gantt_save
  //   มีคิวจากฐานข้อมูล = รายการนั้นทั้งรายการ (รวม id ที่หน้านี้ยังไม่รู้จัก) ไม่ใช่รายการที่สร้างจากงานในหน้า
  function queueOrder(schedule, dept) {
    if (Array.isArray(schedule?.queues?.[dept])) return [...schedule.queues[dept]];
    return arrayOf(schedule?.stages).filter((stage) => stage?.dept === dept && stage.movable && stage.queueIndex !== null)
      .sort((a, b) => a.queueIndex - b.queueIndex).map((stage) => stage.jobId);
  }
  const bangkokDayIndex = (ms) => Math.floor((ms + BANGKOK_OFFSET_MS) / DAY_MS);
  // เทียบแผนก่อน / หลังแก้: ใบที่เสร็จช้าลง (นับเป็นวันตามปฏิทินเวลากรุงเทพ) หรือกลายเป็นเลยกำหนดส่งเข้าคลัง → [{ orderId, daysLater, becomesLate, lateDays }] ช้าลงมากสุดก่อน
  function compareSchedules(before, after) {
    const old = new Map(arrayOf(before?.orders).map((row) => [row.id, row]));
    const out = [];
    for (const row of arrayOf(after?.orders)) {
      const prev = old.get(row.id);
      if (!prev || !Number.isFinite(row.finish) || !Number.isFinite(prev.finish)) continue;
      const daysLater = row.finish > prev.finish ? Math.max(0, bangkokDayIndex(row.finish) - bangkokDayIndex(prev.finish)) : 0;
      const becomesLate = row.late === true && prev.late !== true;
      if (daysLater > 0 || becomesLate) out.push({ orderId: row.id, daysLater, becomesLate, lateDays: Math.max(0, numOf(row.daysLate)) });
    }
    return out.sort((a, b) => b.daysLater - a.daysLater || Number(b.becomesLate) - Number(a.becomesLate) || compareText(String(a.orderId), String(b.orderId)));
  }

  // ---------- เฟส 4 M1: วัตถุดิบไม่พอ (เตือนอย่างเดียว ไม่เลื่อนวัน) ----------
  const round3 = (value) => Math.round(value * 1000) / 1000;
  // งานที่ยังไม่เริ่ม (เป้าหมายของเครื่องหมาย): งานจริง ไม่เสร็จ สถานะ queued ไม่มีเวลาเริ่มจริง ไม่มียอดดี / เสีย
  //   งานที่พัก (hold) ไม่ทำเครื่องหมาย (ไม่อยู่ในคิว ยังไม่รู้ว่าจะทำเมื่อไร) แต่ความต้องการของมันยังนับตามเวลาที่วาด (ไม่ตัดของให้ใคร)
  const notStartedStage = (stage) => !stage.synthetic && !stage.done && stage.status === "queued" && stage.actualStart === null
    && numOf(stage.qtyDone) === 0 && numOf(stage.qtyReject) === 0;
  // งานที่ลงมือแล้ว (เวลาเริ่มจริง ยอดดี / เสีย หรือสถานะอื่นนอกจากรอคิว / พัก) = รับของก่อนงานที่ยังไม่เริ่มทุกงาน · งานที่พักโดยยังไม่ลงมือ = ตามเวลาที่วาดเหมือนงานที่ยังไม่เริ่ม
  const startedStage = (stage) => stage.actualStart !== null || numOf(stage.qtyDone) > 0 || numOf(stage.qtyReject) > 0
    || !["queued", "hold"].includes(stage.status);
  // ความต้องการชิ้นส่วนซื้อ (ST · kind PURCHASED) ของทุกงานที่ยังไม่เสร็จในตาราง: เหลือ = qtyPlanned − qtyDone (กติกาเดียวกับ partLeft ของ bom-rules:
  //   qtyDone ของงาน ST = ยอดที่เบิกจ่ายไปแล้ว ซึ่งตัดออกจากสต็อกแล้ว จึงไม่นับซ้ำ) · ใบในตาราง = ใบที่ปล่อยผลิต / กำลังผลิต (เท่า PART_OPEN_ORDER)
  function partNeeds(result) {
    return arrayOf(result?.stages)
      .filter((stage) => stage && !stage.synthetic && !stage.done && stage.dept === "ST" && stage.kind === "PURCHASED" && stage.itemCode)
      .map((stage) => ({ jobId: stage.jobId, code: stage.itemCode, name: stage.name, uom: stage.uom, qty: Math.max(0, numOf(stage.qtyPlanned) - numOf(stage.qtyDone)) }))
      .filter((need) => need.qty > 0);
  }
  // จัดสรรของที่มีอยู่ให้งานตามเวลาเริ่มตามแผน แล้วบอกงานที่ยังไม่เริ่มที่ได้ไม่ครบ
  //   sources = [{ kind ("part" | "chemical" | ...), onHand: [{code, qty}] | null, needs: [{jobId, code, name, uom, qty}] }]
  //     onHand = ของในมือตอนนี้ (ไม่นับของที่สั่งซื้อไว้ / ยังไม่รับ) · null หรือ [] = ไม่มีข้อมูล (อ่านไม่ได้ / ยังโหลดไม่เสร็จ) → แหล่งนั้นไม่ทำเครื่องหมายเลย
  //       มีรายการแต่ไม่มีรหัสนั้น = 0 (เหมือน partNeeds / chemicalNeeds) · needs = ที่ยังต้องใช้ (ส่วนที่เบิก / ชั่งไปแล้วต้องหักออกก่อนส่งมา)
  //   ลำดับรับของต่อ (kind, code): ความต้องการที่ไม่มีงานในตาราง (เช่น WO ที่ไม่ผูกงาน) ก่อน → งานที่ลงมือแล้ว → งานที่ยังไม่ลงมือ (รอคิวหรือพัก) ตาม plannedStart แล้ว id
  //     (งานที่เริ่มเร็วกว่าได้ของก่อน · ความต้องการหลายบรรทัดของงานเดียวรหัสเดียวรวมกัน)
  //   คืน { [stage.id]: [{kind, code, name, uom, need, available, short}] } เฉพาะงานที่ยังไม่เริ่มที่ short > 0 · available = ที่เหลือให้งานนี้หลังงานก่อนหน้า (ไม่ติดลบ)
  //   ปัด 3 ตำแหน่ง · ไม่เลื่อนวันของงานใด
  function materialShortages(result, sources) {
    const stageById = new Map(arrayOf(result?.stages).filter((stage) => stage && !stage.synthetic).map((stage) => [String(stage.jobId ?? stage.id), stage]));
    const out = {};
    for (const source of arrayOf(sources)) {
      const onHandRows = arrayOf(source?.onHand);
      if (!onHandRows.length) continue;
      const kind = String(source?.kind ?? "");
      const left = new Map();
      for (const row of onHandRows) {
        const code = String(row?.code ?? "");
        if (code) left.set(code, (left.get(code) ?? 0) + Math.max(0, numOf(row?.qty)));
      }
      // รวมต่อ (code, jobId)
      const byCode = new Map();
      for (const need of arrayOf(source?.needs)) {
        const code = String(need?.code ?? "");
        const qty = numOf(need?.qty);
        if (!code || !(qty > 0)) continue;
        const jobId = need?.jobId === null || need?.jobId === undefined ? "" : String(need.jobId);
        if (!byCode.has(code)) byCode.set(code, new Map());
        const rows = byCode.get(code);
        const key = jobId || `__unlinked:${rows.size}`;
        const prev = rows.get(key);
        if (prev) prev.qty += qty;
        else rows.set(key, { jobId, code, name: String(need?.name ?? ""), uom: String(need?.uom ?? ""), qty, stage: jobId ? stageById.get(jobId) ?? null : null });
      }
      for (const [code, rows] of byCode) {
        const tier = (row) => (!row.stage ? 0 : startedStage(row.stage) ? 1 : 2);
        const ordered = [...rows.values()].sort((a, b) => tier(a) - tier(b)
          || nullsLast(Number.isFinite(a.stage?.plannedStart) ? a.stage.plannedStart : null, Number.isFinite(b.stage?.plannedStart) ? b.stage.plannedStart : null)
          || compareText(a.jobId, b.jobId));
        let available = left.get(code) ?? 0;
        for (const row of ordered) {
          const short = row.qty - available;
          if (row.stage && notStartedStage(row.stage) && round3(short) > 0) {
            (out[row.stage.id] ??= []).push({ kind, code, name: row.name, uom: row.uom, need: round3(row.qty), available: round3(Math.max(0, available)), short: round3(short) });
          }
          available = Math.max(0, available - row.qty);
        }
      }
    }
    for (const list of Object.values(out)) list.sort((a, b) => compareText(a.kind, b.kind) || compareText(a.code, b.code));
    return out;
  }

  // ---------- เฟส 3: ภาระเทียบกำลังการผลิต (มุมมอง "กำลังการผลิต") ----------
  const WEEK_MS = 7 * DAY_MS;
  const BOTTLENECK_WEEKS = 4; // คอขวด = 4 สัปดาห์นับจากสัปดาห์นี้
  const MAX_LOAD_WEEKS = 53;
  const THAI_MONTHS = Object.freeze(["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]);
  const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
  // จันทร์ 00:00 เวลากรุงเทพของสัปดาห์ (จันทร์–อาทิตย์) ที่ ms อยู่ · 1970-01-01 เป็นวันพฤหัส จึง (วัน + 3) % 7 = 0 คือวันจันทร์
  function weekStartOf(ms) {
    const day = Math.floor((ms + BANGKOK_OFFSET_MS) / DAY_MS);
    return (day - (((day + 3) % 7) + 7) % 7) * DAY_MS - BANGKOK_OFFSET_MS;
  }
  // "30 พ.ย.–6 ธ.ค." / "1–7 ธ.ค."
  function weekLabel(start) {
    const first = new Date(start + BANGKOK_OFFSET_MS);
    const last = new Date(start + 6 * DAY_MS + BANGKOK_OFFSET_MS);
    const sameMonth = first.getUTCMonth() === last.getUTCMonth();
    return `${first.getUTCDate()}${sameMonth ? "" : ` ${THAI_MONTHS[first.getUTCMonth()]}`}–${last.getUTCDate()} ${THAI_MONTHS[last.getUTCMonth()]}`;
  }

  // ตารางภาระ (ค่าดิบ ไม่ปัด) ของทุกช่องทาง count สัปดาห์นับจาก first (จันทร์ 00:00)
  //   กำลัง (availableHours) = เครื่อง × (เวลาทำงานปกติ + OT) ของสัปดาห์ นับเฉพาะเวลาตั้งแต่ตอนนี้ (เวลาที่ผ่านไปแล้วทำงานไม่ได้อีก)
  //   ภาระ (loadHours) ของงานที่ยังไม่เสร็จ ไม่พัก ในช่องทาง แบ่งตามชั่วโมงทำงาน (+ OT ของช่องทาง):
  //     ส่วนที่แผนทำทันกำหนด = ในสัปดาห์ที่วางแผนไว้ · ส่วนที่แผนเลื่อนไปหลังกำหนด = นับในสัปดาห์ของกำหนด (งานที่ต้องเสร็จในสัปดาห์นั้น) จึงเกิน 100% ได้
  //     กำหนด = กำหนดของงาน → วันส่งมอบคลังของใบ (สิ้นวัน เดียวกับสถานะ "late") แต่ไม่ก่อน readyAt (งานที่พร้อมหลังกำหนดเพราะแผนกก่อนหน้า = ต้องทำทันทีที่พร้อม ไม่ใช่ภาระย้อนหลัง)
  function loadGrid(result, input, first, count) {
    const now = msOf(result?.now) ?? Date.now();
    const holidays = holidaySetOf(input?.holidays);
    const overtime = capacityIndex(input?.capacity, null).overtime;
    const end = first + count * WEEK_MS;
    const rows = [];
    const byLane = new Map();
    for (const lane of arrayOf(result?.lanes)) {
      if (!lane || lane.id === null || lane.id === undefined) continue;
      const ot = lane.virtual ? null : overtime.get(String(lane.id)) ?? null;
      const units = Math.max(1, Math.floor(numOf(lane.units)) || 1);
      const cells = [];
      for (let index = 0; index < count; index += 1) {
        const weekEnd = first + (index + 1) * WEEK_MS;
        const open = Math.max(first + index * WEEK_MS, now);
        const normal = open < weekEnd ? workingHoursBetween(open, weekEnd, holidays) : 0;
        const withOt = open < weekEnd && ot ? workingHoursBetween(open, weekEnd, holidays, ot) : normal;
        cells.push({ loadHours: 0, availableHours: units * withOt, otHours: withOt - normal, stageIds: [] });
      }
      const row = { laneId: String(lane.id), dept: String(lane.dept ?? ""), name: String(lane.name ?? ""), units, cells, ot };
      rows.push(row);
      byLane.set(row.laneId, row);
    }
    const whDue = new Map(arrayOf(result?.orders).map((row) => [row?.id, row?.whDue ?? null]));
    const add = (row, index, hours, id) => {
      if (index < 0 || index >= count || !(hours > 0)) return;
      const cell = row.cells[index];
      cell.loadHours += hours;
      if (!cell.stageIds.includes(id)) cell.stageIds.push(id);
    };
    for (const stage of arrayOf(result?.stages)) {
      if (!stage || stage.synthetic || stage.done || stage.hold || stage.laneId === null || stage.laneId === undefined) continue;
      const row = byLane.get(String(stage.laneId));
      const hours = numOf(stage.hours);
      const workStart = msOf(stage.workStart) ?? msOf(stage.plannedStart);
      const finish = msOf(stage.plannedFinish);
      if (!row || !(hours > 0) || workStart === null || finish === null || finish <= workStart) continue;
      const limit = stage.dueAt !== null && stage.dueAt !== undefined ? endOfBangkokDay(stage.dueAt) : endOfBangkokDay(whDue.get(stage.orderId) ?? null);
      const due = Number.isFinite(limit) ? Math.max(limit, msOf(stage.readyAt) ?? workStart) : Infinity;
      // ส่วนที่ทันกำหนด: ตามสัปดาห์ที่วางแผน
      const cut = Math.min(finish, due);
      if (cut > workStart && workStart < end && cut > first) {
        const last = Math.min(count - 1, Math.floor((cut - first) / WEEK_MS));
        for (let index = Math.max(0, Math.floor((workStart - first) / WEEK_MS)); index <= last; index += 1) {
          const weekStart = first + index * WEEK_MS;
          add(row, index, workingHoursBetween(Math.max(weekStart, workStart), Math.min(weekStart + WEEK_MS, cut), holidays, row.ot), stage.id);
        }
      }
      // ส่วนที่แผนเลื่อนไปหลังกำหนด: ชั่วโมงที่ยังไม่ได้ทำ ณ กำหนด นับในสัปดาห์ของกำหนด (กำหนดก่อนสัปดาห์แรก = สัปดาห์แรก)
      if (finish > due) {
        const late = Math.max(0, hours - workingHoursBetween(workStart, due, holidays, row.ot));
        add(row, Math.max(0, Math.floor((due - first) / WEEK_MS)), late, stage.id);
      }
    }
    return rows;
  }

  // ภาระเทียบกำลังการผลิตต่อช่องทางต่อสัปดาห์ (กติกาเจ้าของข้อ 6) · result = buildSchedule(input) · input = ข้อมูลเดียวกัน (ใช้ holidays + capacity.overtime)
  //   options.weeks = จำนวนสัปดาห์ (ค่าตั้งต้น 8, 1–53) · options.from = เวลาในสัปดาห์แรก (ค่าตั้งต้น = result.now)
  // → { weeks: [{ start, end, label }], rows: [{ laneId, dept, name, units, cells: [{ loadHours, availableHours, otHours, pct, stageIds }] }], bottleneck }
  //   start / end = จันทร์ 00:00 เวลากรุงเทพ (end ไม่รวม) · otHours = ชั่วโมง OT ของกลุ่มในสัปดาห์ (ต่อเครื่อง ไม่คูณจำนวนเครื่อง) · pct = ภาระ ÷ กำลัง × 100 (null = สัปดาห์นี้ไม่มีกำลังเหลือ)
  //   stageIds = ช่วงที่มีภาระในช่องนั้น · ชั่วโมงปัด 2 ตำแหน่ง · pct ปัด 1 ตำแหน่ง
  //   bottleneck = ช่องทางที่ภาระรวม ÷ กำลังรวม 4 สัปดาห์นับจากสัปดาห์นี้ (ของ result.now) สูงสุด (เท่ากัน = ชั่วโมงเกินกำลังมากกว่า) · ไม่มีภาระเลย = null
  //     { laneId, pct, overloadHours = ผลรวมของชั่วโมงที่เกินกำลังในแต่ละสัปดาห์, otNeeded = overloadHours ÷ เครื่อง ปัดขึ้นทีละ 0.5 ชม. }
  function capacityLoad(result, input, options = {}) {
    const now = msOf(result?.now) ?? Date.now();
    const from = msOf(options?.from) ?? now;
    const wanted = Math.floor(Number(options?.weeks ?? 8));
    const count = Number.isFinite(wanted) ? Math.min(MAX_LOAD_WEEKS, Math.max(1, wanted)) : 8;
    const first = weekStartOf(from);
    const grid = loadGrid(result, input, first, count);
    const thisWeek = weekStartOf(now);
    const recent = thisWeek === first && count >= BOTTLENECK_WEEKS ? grid : loadGrid(result, input, thisWeek, BOTTLENECK_WEEKS);

    let bottleneck = null;
    for (const row of recent) {
      let load = 0;
      let available = 0;
      let over = 0;
      for (const cell of row.cells.slice(0, BOTTLENECK_WEEKS)) {
        load += cell.loadHours;
        available += cell.availableHours;
        over += Math.max(0, cell.loadHours - cell.availableHours);
      }
      if (!(load > 0) || !(available > 0)) continue;
      const pct = (load / available) * 100;
      if (bottleneck === null || pct > bottleneck.pct + 1e-9 || (Math.abs(pct - bottleneck.pct) <= 1e-9 && over > bottleneck.over)) bottleneck = { row, pct, over };
    }

    return {
      weeks: Array.from({ length: count }, (_, index) => {
        const start = first + index * WEEK_MS;
        return { start, end: start + WEEK_MS, label: weekLabel(start) };
      }),
      rows: grid.map((row) => ({
        laneId: row.laneId, dept: row.dept, name: row.name, units: row.units,
        cells: row.cells.map((cell) => ({
          loadHours: round(cell.loadHours, 2), availableHours: round(cell.availableHours, 2), otHours: round(cell.otHours, 2),
          pct: cell.availableHours > 0 ? round((cell.loadHours / cell.availableHours) * 100, 1) : null, stageIds: cell.stageIds,
        })),
      })),
      bottleneck: bottleneck && {
        laneId: bottleneck.row.laneId, pct: round(bottleneck.pct, 1), overloadHours: round(bottleneck.over, 2),
        otNeeded: Math.ceil(round(bottleneck.over / bottleneck.row.units, 2) * 2) / 2,
      },
    };
  }

  // ---------- เหตุที่ใบเลยกำหนดส่งเข้าคลัง (อ่านอย่างเดียว · ไม่เปลี่ยนวันใด) ----------
  // เทียบแผนจริงกับการคำนวณซ้ำด้วยเครื่องคำนวณเดียวกันบนข้อมูลเดียวกันที่เหลือแค่งานของใบนี้:
  //   ใบอยู่ตัวเดียว (ไม่มีใบอื่นในคิว) และใบอยู่ตัวเดียวโดยไม่มี "เริ่มได้ไม่ก่อน" → ความช้าแยกเป็นสามส่วนที่บวกกันได้พอดี
  //     queue = เวลาเสร็จที่เลื่อนเพราะงานของใบอื่น · start = ที่เลื่อนเพราะ "เริ่มได้ไม่ก่อน" · work = งานที่เหลือของใบเองเทียบกำหนด (ติดลบ = ยังมีเวลาเหลือ)
  //   ส่วนที่มากสุดเป็นเหตุ · queue: คำนวณแผนซ้ำทีละแผนก โดยให้งานของใบอื่นในแผนกนั้นเสร็จตามเวลาเดิมแต่ไม่กินเครื่อง (ใส่เป็นงานที่เสร็จแล้ว ณ เวลานั้น)
  //     = ใบนี้ไม่ต้องรอเครื่องของแผนกนั้น โดยแผนของใบอื่นในแผนกถัดไปไม่ขยับตาม · แผนกที่ทำให้ใบนี้เสร็จเร็วขึ้นมากสุดคือแผนกที่รอ · เท่ากัน = แผนกท้ายสุดของสาย
  //     (ไม่ต้องรอที่นี่แล้วไปรอที่แผนกถัดไปแทน = วันเสร็จไม่ขยับ = ไม่ใช่เหตุ)
  //     days = วันเสร็จที่เร็วขึ้น (วันปฏิทิน) · ไม่มีแผนกเดียวที่อธิบายได้อย่างน้อยครึ่งหนึ่งของส่วน queue (เช่น สองสายเสร็จพร้อมกัน) = ไม่ระบุแผนก
  // → null (ไม่มีใบนี้ / ไม่ช้า) | { daysLate, cause: "queue", dept, days } | { daysLate, cause: "start", dept, date } | { daysLate, cause: "work" }
  //   | { daysLate, cause: "" } = ไม่รู้เหตุ (ใบเลยกำหนดไปแล้วก่อนตอนนี้ เหตุอยู่ในอดีตที่แผนไม่รู้ · หรือไม่มีแผนกเดียวที่เป็นเหตุ) ผู้แสดงต้องบอกแค่จำนวนวัน
  const CAUSE_MIN_MS = HOUR_MS; // ส่วนที่น้อยกว่านี้ไม่นับเป็นเหตุ
  function delayCause(result, input, orderId) {
    const order = arrayOf(result?.orders).find((row) => row?.id === orderId);
    const dueEnd = order && Number.isFinite(order.whDue) ? endOfBangkokDay(order.whDue) : NaN;
    if (!order?.late || !Number.isFinite(dueEnd) || !Number.isFinite(order.finish)) return null;
    const daysLate = order.daysLate;
    const unknown = { daysLate, cause: "" };
    const now = msOf(result.now) ?? msOf(input?.now);
    if (now === null || dueEnd < now) return unknown;
    const own = arrayOf(input?.jobs).filter((job) => job?.orderId === orderId);
    const alone = (plan) => buildSchedule({ ...input, now, jobs: own, orders: arrayOf(input?.orders).filter((row) => row?.id === orderId), plan });
    const finishOf = (run) => run.orders[0]?.finish;
    const freeRows = planRowsOf(input?.plan).map((row) => (row && typeof row === "object" ? { ...row, startNotBefore: null } : row));
    const single = alone(input?.plan ?? null);
    const free = alone(Array.isArray(input?.plan) || !input?.plan ? freeRows : { ...input.plan, plans: freeRows });
    if (!Number.isFinite(finishOf(single)) || !Number.isFinite(finishOf(free))) return unknown;
    const queue = order.finish - finishOf(single);
    const start = finishOf(single) - finishOf(free);
    const work = finishOf(free) - dueEnd;
    const most = Math.max(queue, start, work);
    if (most < CAUSE_MIN_MS) return unknown;

    if (most === queue) {
      const others = new Map(arrayOf(result.stages).filter((stage) => stage.orderId !== orderId && !stage.done && !stage.synthetic).map((stage) => [stage.id, stage]));
      const waitsAt = (dept) => arrayOf(result.stages).some((stage) => stage.orderId === orderId && stage.dept === dept && !stage.done && Number.isFinite(stage.readyAt) && stage.workStart - stage.readyAt >= CAUSE_MIN_MS);
      // งาน RB ของใบอื่นที่ใส่เป็นเสร็จ: คง "ยังมีล็อตที่ SR ไม่รับ" ไว้ ไม่ให้ SR / QA ของใบนั้นย้อนไปเสร็จตามล็อตที่รับไปแล้ว
      const rodRows = input?.rod instanceof Map ? [...input.rod] : Object.entries(input?.rod && typeof input.rod === "object" ? input.rod : {});
      const rodOpen = Object.fromEntries(rodRows.map(([id, row]) => [id, row && others.has(String(id)) ? { ...row, srPending: true } : row]));
      let best = null;
      for (const dept of [...QUEUE_DEPTS].reverse()) {
        if (!waitsAt(dept)) continue;
        const jobs = arrayOf(input?.jobs).map((job) => {
          const stage = job?.dept === dept ? others.get(String(job.id)) : null;
          return stage ? { ...job, status: "done", doneAt: new Date(stage.plannedFinish).toISOString() } : job;
        });
        const without = buildSchedule({ ...input, now, jobs, ...(dept === "RB" ? { rod: rodOpen } : {}) }).orders.find((row) => row.id === orderId)?.finish;
        const gain = Number.isFinite(without) ? order.finish - without : 0;
        if (gain > (best?.gain ?? 0)) best = { dept, gain, days: daysBetween(without, order.finish) };
      }
      return best && best.days >= 1 && best.gain * 2 >= queue ? { daysLate, cause: "queue", dept: best.dept, days: best.days } : unknown;
    }
    if (most === start) {
      const before = new Map(free.stages.map((stage) => [stage.id, stage]));
      const held = single.stages.filter((stage) => !stage.done && Number.isFinite(stage.startNotBefore))
        .map((stage) => ({ stage, moved: stage.plannedStart - (before.get(stage.id)?.plannedStart ?? stage.plannedStart) }))
        .sort((a, b) => b.moved - a.moved)[0];
      return held && held.moved > 0 ? { daysLate, cause: "start", dept: held.stage.dept, date: held.stage.startNotBefore } : unknown;
    }
    return { daysLate, cause: "work" };
  }

  // ---------- เฟส 4 M2: ลองจัดแผน (what-if) · ไม่เก็บ ไม่ส่งอะไรออก (กติกาเจ้าของ 2026-12-03) ----------
  // วันตามปฏิทินเวลากรุงเทพที่ต่างกันของสองเวลา (ms): + = to ช้ากว่า from · ไม่ใช่ตัวเลข = null
  function daysBetween(from, to) {
    const a = msOf(from);
    const b = msOf(to);
    return a === null || b === null ? null : bangkokDayIndex(b) - bangkokDayIndex(a);
  }
  const TRIAL_ORDER_PREFIX = "ใบสมมติ";
  const TRIAL_MAX_QTY = 1000000;
  // วันส่งมอบคลัง: ms หรือ "YYYY-MM-DD" (เที่ยงคืนเวลากรุงเทพ เหมือนช่องวันที่ของใบสั่งผลิต) · อื่น ๆ = null
  const whDueOf = (value) => (DATE_RE.test(String(value ?? "")) ? msOf(`${value}T00:00:00+07:00`) : typeof value === "number" && Number.isFinite(value) ? value : null);
  // ใบสมมติของโหมดลองจัดแผน: งานต่อแผนกสร้างด้วยกติกาเดียวกับ releaseOrder ของ bom-actions.js (ระเบิด BOM ที่อนุมัติ · netRequirements ไม่มียอดนับ ·
  //   ชิ้นผลิต = หนึ่งงานต่อรหัสที่ต้องทำ (เส้นยางปัดเป็นเส้นเต็ม) · ตัว FG = งาน PK เท่าจำนวนสั่ง · ของซื้อ = งาน ST เท่าความต้องการเต็ม · กำหนดเสร็จรายแผนก = defaultDueDates)
  //   ไม่ใช้สต็อกสินค้าสำเร็จรูป / ยางเส้นยาว (ใบสมมติไม่จองของจริง) · ทุกแถวมี trial: true และไม่ถูกส่งไปที่ใด
  // spec = { id, itemCode, qty, whDue (ms | "YYYY-MM-DD"), now } · data = { items, boms } · rules = modules/bom-rules.js
  // → { order, jobs, problem } · problem: "" | "no-rules" | "invalid" | "no-item" | "missing" (ชิ้นใน BOM ที่ไม่มีในทะเบียน)
  function trialOrder(spec, data, rules) {
    const fail = (problem) => ({ order: null, jobs: [], problem });
    if (!rules || typeof rules.explode !== "function" || typeof rules.netRequirements !== "function") return fail("no-rules");
    const code = String(spec?.itemCode ?? "").trim();
    const qty = Number(spec?.qty);
    const whDue = whDueOf(spec?.whDue);
    const now = msOf(spec?.now) ?? Date.now();
    const id = String(spec?.id ?? "").trim();
    if (!id || !code || !(qty > 0) || qty > TRIAL_MAX_QTY || whDue === null) return fail("invalid");
    const items = new Map(arrayOf(data?.items).filter((item) => item?.code).map((item) => [item.code, item]));
    const fg = items.get(code);
    if (!fg) return fail("no-item");
    const approvedBomOf = (value) => arrayOf(data?.boms).find((bom) => bom?.itemCode === value && bom.status === "approved") ?? null;
    const exploded = rules.explode(code, qty, { itemOf: (value) => items.get(value) ?? null, approvedBomOf });
    if (arrayOf(exploded?.missing).length) return fail("missing");
    const lines = arrayOf(exploded?.lines).map((line) => ({ ...line, fgQty: qty }));
    const due = typeof rules.defaultDueDates === "function" ? rules.defaultDueDates(whDue) : {};
    const manufactured = arrayOf(rules.MANUFACTURED).length ? rules.MANUFACTURED : ["FG", "SE", "RB", "PT", "BG", "SUBPART"];
    const whole = typeof rules.wholeRods === "function" ? rules.wholeRods : (kind, uom, value) => value;
    const order = { id, customer: "ใบสมมติ (ลองจัดแผน)", status: "released", whDue, orderedAt: now, trial: true };
    const jobs = [];
    const add = (dept, entry, qtyPlanned, kind = entry.kind) => jobs.push({
      id: `${id}:${jobs.length + 1}`, orderId: id, dept, itemCode: entry.itemCode ?? entry.code, name: entry.name, kind, uom: entry.uom, qtyPlanned,
      qtyDone: 0, qtyReject: 0, dueAt: due?.[dept] ?? whDue, status: "queued", externalRef: null, createdAt: now, reports: [], trial: true,
    });
    const net = rules.netRequirements(lines, {});
    for (const entry of net) if (manufactured.includes(entry.kind) && entry.kind !== "FG" && entry.toMake > 0) add(entry.dept, entry, whole(entry.kind, entry.uom, entry.toMake));
    add("PK", { itemCode: fg.code, name: fg.name, uom: fg.uom }, qty, "FG");
    for (const entry of net) if (entry.kind === "PURCHASED" && entry.required > 0) add("ST", entry, entry.required);
    return { order, jobs, problem: "" };
  }

  // ชุดการลองแก้ (ตามลำดับ) → ข้อมูลเข้าเครื่องคำนวณชุดใหม่ (ไม่แตะของเดิม) · กติกาเดียวกับการแก้จริง (buildProposal / app_gantt_save / app_gantt_capacity_save) แต่ไม่ตรวจสิทธิ์
  //   trials[] = { kind: "move", dept, jobId, to (ดัชนีใหม่ในคิวที่รอทำ · ย้ายได้ในกลุ่มงานด่วน / ปกติของตัวเอง) }
  //            | { kind: "urgent", dept, jobId, value: boolean } (งานด่วนขึ้นหน้าคิวแบบคงลำดับเดิม)
  //            | { kind: "date", dept, jobId, value: "YYYY-MM-DD" | null } (เริ่มได้ไม่ก่อน) | { kind: "group", dept, jobId, value: groupId | null }
  //            | { kind: "overtime", groupId, date: "YYYY-MM-DD", hours (0 = ลบ) } | { kind: "order", itemCode, qty, whDue }
  //            | { kind: "days", dept, jobId, days: 1–120 | null } (จำนวนวันทำงานที่กำหนดเอง · null = ตามคำนวณ)
  //   คิวที่รอทำ = base.queues (ของฐานข้อมูลเมื่อมี · ทางสำรองเมื่อไม่มี) ใส่เป็น plan.queues ทุกแผนก ผลจึงเท่าเดิมเมื่อไม่มีการแก้
  //   งานของใบสมมติเข้าคิวตามลำดับตั้งต้น (ก่อนงานไม่ด่วนตัวแรกที่คีย์ตั้งต้นมากกว่า = ตำแหน่งที่ private.gantt_queue จะให้งานที่ยังไม่ถูกจัด)
  // options = { base (buildSchedule ของ input · ไม่ส่ง = คำนวณใหม่), rules (bom-rules ของใบสมมติ) }
  // → { input, orderIds (ใบสมมติ), problems: [{ index, code }] } · การแก้ที่ใช้ไม่ได้ (งานไม่อยู่ในคิว / ค่าผิด) ถูกข้ามและบอกใน problems
  function applyTrials(rawInput, trials, options = {}) {
    const input = rawInput ?? {};
    const base = options.base ?? buildSchedule(input);
    const now = msOf(input.now) ?? Date.now();
    const queues = Object.fromEntries(QUEUE_DEPTS.map((dept) => [dept, arrayOf(base?.queues?.[dept]).map(String)]));
    const rows = new Map();
    for (const row of planRowsOf(input.plan)) if (row && typeof row === "object" && row.jobId !== null && row.jobId !== undefined && row.jobId !== "") rows.set(String(row.jobId), { ...row });
    const rowOf = (id, dept) => rows.get(id) ?? { jobId: id, dept, rank: null, startNotBefore: null, urgent: false, locked: false, machineGroupId: null, manualDays: null };
    const setRow = (id, dept, patch) => rows.set(id, { ...rowOf(id, dept), ...patch });
    const urgentOf = (id) => rows.get(id)?.urgent === true;
    const capacity = input.capacity && typeof input.capacity === "object" ? { ...input.capacity, overtime: arrayOf(input.capacity.overtime).map((row) => ({ ...row })) } : null;
    const orders = [...arrayOf(input.orders)];
    const jobs = [...arrayOf(input.jobs)];
    const orderById = new Map(orders.filter((order) => order?.id).map((order) => [order.id, order]));
    const jobById = new Map(jobs.filter((job) => job?.id).map((job) => [String(job.id), job]));
    // คีย์ตั้งต้น (เท่ากับ defaultCompare ของ buildSchedule): ใบ (วันส่งมอบคลัง → วันที่สั่ง → เลขใบ) → เวลาสร้างงาน → id
    const keyCompare = (a, b) => {
      const x = orderById.get(a.orderId) ?? {};
      const y = orderById.get(b.orderId) ?? {};
      return nullsLast(msOf(x.whDue), msOf(y.whDue)) || nullsLast(msOf(x.orderedAt), msOf(y.orderedAt)) || compareText(String(x.id ?? ""), String(y.id ?? ""))
        || nullsLast(msOf(a.createdAt), msOf(b.createdAt)) || compareText(String(a.id), String(b.id));
    };
    const orderIds = [];
    const problems = [];
    arrayOf(trials).forEach((trial, index) => {
      const fail = (code) => { problems.push({ index, code }); };
      const kind = trial?.kind;
      const dept = String(trial?.dept ?? "");
      const id = String(trial?.jobId ?? "");
      const queue = queues[dept] ?? null;
      if (["move", "urgent", "date", "group", "days"].includes(kind) && (!queue || !queue.includes(id))) { fail("not-waiting"); return; }
      if (kind === "move") {
        const from = queue.indexOf(id);
        const urgent = urgentOf(id);
        let first = -1;
        let last = -1;
        queue.forEach((other, at) => { if (urgentOf(other) === urgent) { if (first < 0) first = at; last = at; } });
        const wanted = Math.floor(Number(trial.to));
        if (!Number.isFinite(wanted)) { fail("invalid"); return; }
        const to = Math.max(first, Math.min(last, wanted));
        queue.splice(from, 1);
        queue.splice(to, 0, id);
      } else if (kind === "urgent") {
        setRow(id, dept, { urgent: trial.value === true });
        queues[dept] = [...queue.filter(urgentOf), ...queue.filter((other) => !urgentOf(other))];
      } else if (kind === "date") {
        const value = trial.value === null || trial.value === undefined || trial.value === "" ? null : String(trial.value);
        if (value !== null && !DATE_RE.test(value)) { fail("invalid"); return; }
        setRow(id, dept, { startNotBefore: value });
      } else if (kind === "group") {
        setRow(id, dept, { machineGroupId: trial.value ? String(trial.value) : null });
      } else if (kind === "days") {
        const clear = trial.days === null || trial.days === undefined;
        const days = clear ? null : manualDaysOf(trial.days);
        if (!clear && days === null) { fail("invalid"); return; }
        setRow(id, dept, { manualDays: days });
      } else if (kind === "overtime") {
        if (!capacity) { fail("no-capacity"); return; }
        const group = arrayOf(capacity.groups).find((row) => row && String(row.id) === String(trial.groupId ?? "") && row.active !== false);
        const hours = Number(trial.hours);
        if (!group || !DATE_RE.test(String(trial.date ?? "")) || !Number.isFinite(hours) || hours < 0 || hours > 8) { fail("invalid"); return; }
        capacity.overtime = capacity.overtime.filter((row) => !(String(row.groupId) === String(group.id) && row.date === trial.date));
        if (hours > 0) capacity.overtime.push({ groupId: group.id, date: String(trial.date), hours, reason: "" });
      } else if (kind === "order") {
        const made = trialOrder({ id: `${TRIAL_ORDER_PREFIX} ${orderIds.length + 1}`, itemCode: trial.itemCode, qty: trial.qty, whDue: trial.whDue, now }, input, options.rules);
        if (!made.order) { fail(made.problem); return; }
        orders.push(made.order);
        orderById.set(made.order.id, made.order);
        orderIds.push(made.order.id);
        for (const job of made.jobs) {
          jobs.push(job);
          jobById.set(String(job.id), job);
          const list = queues[job.dept];
          if (!list) continue;
          let at = list.length;
          for (let index2 = 0; index2 < list.length; index2 += 1) {
            if (urgentOf(list[index2])) continue;
            const other = jobById.get(list[index2]);
            if (other && keyCompare(other, job) > 0) { at = index2; break; }
          }
          list.splice(at, 0, String(job.id));
        }
      } else fail("invalid");
    });
    return { input: { ...input, orders, jobs, capacity, plan: { plans: [...rows.values()], queues } }, orderIds, problems };
  }
  // ลองจัดแผน: before = แผนวันนี้ · after = แผนหลังการลองแก้ทั้งชุด · impact = compareSchedules(before, after) (ใบสมมติไม่อยู่ใน before จึงไม่นับ)
  //   trialOrders = แถวใบของใบสมมติใน after (วันเสร็จ / เลยกำหนด) · problems = การแก้ที่ถูกข้าม (applyTrials)
  function whatIf(input, trials, options = {}) {
    const before = options.base ?? buildSchedule(input);
    const applied = applyTrials(input, trials, { ...options, base: before });
    const after = buildSchedule(applied.input);
    const ids = new Set(applied.orderIds);
    return { before, after, input: applied.input, impact: compareSchedules(before, after), trialOrders: after.orders.filter((row) => ids.has(row.id)), orderIds: applied.orderIds, problems: applied.problems };
  }

  // ---------- เฟส 4 M2: แถวของรายงาน (ส่งออก CSV · ค่าดิบ ms / รหัส · หน้าเป็นผู้จัดรูปแบบและหัวคอลัมน์ภาษาไทย) ----------
  // แผนผลิต: ทุกช่วงของตาราง (งานจริง + SR / QA / WH ของใบ) เรียงตามใบ (ลำดับของ result.orders) → แผนกตามลำดับไหล → เวลาเริ่มตามแผน
  function planReportRows(result) {
    const orders = arrayOf(result?.orders);
    const rank = new Map(orders.map((row, index) => [row.id, index]));
    const byId = new Map(orders.map((row) => [row.id, row]));
    return arrayOf(result?.stages).filter((stage) => stage && rank.has(stage.orderId))
      .sort((a, b) => rank.get(a.orderId) - rank.get(b.orderId) || STAGE_DEPTS.indexOf(a.dept) - STAGE_DEPTS.indexOf(b.dept) || a.plannedStart - b.plannedStart || compareText(a.id, b.id))
      .map((stage) => {
        const order = byId.get(stage.orderId);
        return {
          orderId: stage.orderId, customer: order.customer, whDue: order.whDue, dept: stage.dept, jobId: stage.jobId, itemCode: stage.itemCode, name: stage.name, synthetic: stage.synthetic,
          qtyPlanned: stage.qtyPlanned, qtyDone: stage.qtyDone, uom: stage.uom, plannedStart: stage.plannedStart, plannedFinish: stage.plannedFinish, dueAt: stage.dueAt,
          state: stage.state, hold: stage.hold, source: stage.source, reason: stage.reason,
        };
      });
  }
  // ใบช้า / เสี่ยง: ใบที่เลยกำหนดส่งเข้าคลัง หรือมีช่วงที่เสี่ยง / ช้า · ช้ามากสุดก่อน แล้วตามวันส่งมอบคลัง
  function lateReportRows(result) {
    const stages = arrayOf(result?.stages);
    return arrayOf(result?.orders).map((order) => {
      const own = stages.filter((stage) => stage.orderId === order.id);
      const risky = own.filter((stage) => stage.state === "risk" || stage.state === "late");
      return { orderId: order.id, customer: order.customer, whDue: order.whDue, finish: order.finish, late: order.late === true, daysLate: Math.max(0, numOf(order.daysLate)),
        riskDepts: [...new Set(risky.map((stage) => stage.dept))].sort((a, b) => STAGE_DEPTS.indexOf(a) - STAGE_DEPTS.indexOf(b)), progress: order.progress };
    }).filter((row) => row.late || row.riskDepts.length)
      .sort((a, b) => b.daysLate - a.daysLate || Number(b.late) - Number(a.late) || nullsLast(a.whDue, b.whDue) || compareText(String(a.orderId), String(b.orderId)));
  }
  // ภาระต่อกลุ่มเครื่องต่อสัปดาห์ (capacityLoad) เป็นแถวเดียวต่อช่อง · bottleneck = ช่องทางที่เป็นคอขวดของ 4 สัปดาห์นี้
  function loadReportRows(load) {
    const weeks = arrayOf(load?.weeks);
    const neck = load?.bottleneck?.laneId ?? null;
    return arrayOf(load?.rows).flatMap((row) => arrayOf(row.cells).map((cell, index) => ({
      dept: row.dept, laneId: row.laneId, lane: row.name, units: row.units, weekStart: weeks[index]?.start ?? null, weekLabel: weeks[index]?.label ?? "",
      loadHours: cell.loadHours, availableHours: cell.availableHours, otHours: cell.otHours, pct: cell.pct, bottleneck: neck !== null && row.laneId === neck,
    })));
  }
  // แผนตั้งต้นที่หน้าใช้: [{ jobId, plannedStart | start, plannedFinish | finish, savedAt }] (ms หรือข้อความ ISO) → Map jobId → { start, finish, savedAt } (ms) · แถวผิดรูปข้าม
  //   ส่ง Map ที่ทำแล้วมา = ใช้ตามนั้น
  function baselineIndex(baselines) {
    if (baselines instanceof Map) return baselines;
    const out = new Map();
    for (const row of arrayOf(baselines)) {
      const start = msOf(row?.plannedStart ?? row?.start);
      const finish = msOf(row?.plannedFinish ?? row?.finish);
      if (!row?.jobId || start === null || finish === null) continue;
      out.set(String(row.jobId), { start, finish, savedAt: msOf(row.savedAt) });
    }
    return out;
  }
  // ทำจริงเทียบกำหนด / แผนตั้งต้น: หนึ่งแถวต่องานจริง (ไม่รวม SR / QA / WH) ตามลำดับของ planReportRows
  //   finish = เสร็จจริง (งานเสร็จแล้ว) หรือเสร็จตามแผน · vsDue = วันปฏิทินของ finish เทียบกำหนดของงาน (ไม่มี = วันส่งมอบคลัง) · vsBaseline = finish เทียบเสร็จตามแผนตั้งต้น (+ = ช้ากว่า)
  function baselineReportRows(result, baselines) {
    const index = baselineIndex(baselines);
    const stageById = new Map(arrayOf(result?.stages).map((stage) => [stage.id, stage]));
    return planReportRows(result).filter((row) => !row.synthetic).map((row) => {
      const stage = stageById.get(row.jobId) ?? {};
      const base = index.get(String(row.jobId)) ?? null;
      const finish = stage.done && Number.isFinite(stage.actualFinish) ? stage.actualFinish : row.plannedFinish;
      const due = row.dueAt ?? row.whDue ?? null;
      return {
        ...row, done: stage.done === true, actualStart: stage.actualStart ?? null, actualFinish: stage.actualFinish ?? null,
        baselineStart: base?.start ?? null, baselineFinish: base?.finish ?? null, finish,
        vsDue: due === null ? null : daysBetween(due, finish), vsBaseline: base ? daysBetween(base.finish, finish) : null,
      };
    });
  }
  // ประวัติการแก้ (app_gantt_plan().changes ที่ normalize แล้ว): ใหม่สุดก่อน · รหัสสินค้าของงานจาก jobs
  function historyReportRows(changes, jobs) {
    const items = new Map(arrayOf(jobs).filter((job) => job?.id).map((job) => [String(job.id), String(job.itemCode ?? "")]));
    return arrayOf(changes).filter((row) => row && typeof row === "object")
      .map((row) => ({ at: msOf(row.at), by: String(row.by ?? ""), dept: String(row.dept ?? ""), orderId: String(row.orderId ?? ""), jobId: String(row.jobId ?? ""),
        itemCode: items.get(String(row.jobId ?? "")) ?? "", field: row.field, from: row.from ?? null, to: row.to ?? null, reason: String(row.reason ?? ""), subject: row.subject ?? null }))
      .sort((a, b) => nullsLast(b.at, a.at));
  }
  // งานที่ยังไม่มีแผนตั้งต้น (ปุ่ม "เก็บแผนตั้งต้น" · ชิปเตือน): งานจริงที่ยังไม่เสร็จของแผนกที่มีคิว (ส่งแผนวันนี้ ไม่ใช่แผนที่ลองจัด) วันที่อยู่ในช่วงที่ฐานข้อมูลรับ (3 ปีก่อน – 5 ปีหลัง)
  //   options.orderId = เฉพาะใบนั้น · options.all = รวมงานที่มีแผนตั้งต้นแล้ว (เก็บทับทั้งใบ) · → [{ jobId, plannedStart, plannedFinish }] (ms) ตามลำดับของตาราง
  const BASELINE_PAST_MS = 3 * 365 * DAY_MS;
  const BASELINE_AHEAD_MS = 5 * 365 * DAY_MS;
  function baselineCandidates(result, baselines, options = {}) {
    const index = baselineIndex(baselines);
    const now = msOf(result?.now) ?? Date.now();
    return arrayOf(result?.stages).filter((stage) => stage && !stage.synthetic && !stage.done && stage.jobId && QUEUE_DEPTS.includes(stage.dept)
      && (!options.orderId || stage.orderId === options.orderId) && (options.all === true || !index.has(String(stage.jobId)))
      && Number.isFinite(stage.plannedStart) && Number.isFinite(stage.plannedFinish) && stage.plannedFinish >= stage.plannedStart
      && stage.plannedStart > now - BASELINE_PAST_MS && stage.plannedFinish < now + BASELINE_AHEAD_MS)
      .map((stage) => ({ jobId: String(stage.jobId), orderId: stage.orderId, dept: stage.dept, plannedStart: stage.plannedStart, plannedFinish: stage.plannedFinish }));
  }

  // ---------- เฟส 4 M3: สถานะแจ้งเตือน (ส่งให้ app_gantt_alerts_sync ของ 20270130010000 · กติกาเจ้าของ 2026-12-03) ----------
  // ใบเลยกำหนด: ใบในตาราง (ปล่อยผลิต / กำลังผลิต) ที่ late · daysLate ≥ 1 · depts = แผนกของงานจริงที่ยังไม่เสร็จที่สถานะ "late" (เสร็จหลังกำหนดของตัวเอง)
  //   ไม่มีงานแบบนั้น (ช้าเพราะช่วง WH หลัง PK) = แผนกของงานจริงที่ยังไม่เสร็จที่เสร็จช้าสุด · ไม่มีงานค้างเลย = [] (แจ้งเฉพาะฝ่ายวางแผน + ฝ่ายขาย)
  // วัตถุดิบไม่พอ: shortages = materialShortages(result, sources) · shortageKinds = ชนิดของแหล่งที่คำนวณได้ครบ (ส่งเฉพาะ part / chemical)
  //   เฉพาะงานที่ยังไม่เริ่มที่เริ่มตามแผนภายใน 3 วันทำงาน (เลยเวลาเริ่มแล้วก็นับ) · หนึ่งแถวต่องานต่อแหล่ง · codes = จำนวนรหัสที่ขาด · ไม่มีชนิดใดเลย = null
  // เกินกำลัง: load = capacityLoad(result, input, { weeks: 4 }) (สัปดาห์แรก = สัปดาห์นี้) · เฉพาะกลุ่มเครื่องจริง (ไม่ใช่ "ทั้งแผนก" / "ยังไม่ระบุกลุ่มเครื่อง")
  //   ที่ภาระเกิน 100% ในสัปดาห์ใดของ 4 สัปดาห์ · week = จันทร์ (YYYY-MM-DD เวลาไทย) ของสัปดาห์ที่ภาระสูงสุด · pct = ภาระสูงสุด · weeks = จำนวนสัปดาห์ที่เกิน · ไม่มี load = null
  // → { late: [...], shortage: { sources, items } | null, overload: [...] | null } เรียงคงที่ (เทียบลายเซ็นได้) · ไม่เกินขนาดที่ฐานข้อมูลรับ
  const ALERT_SHORT_HOURS = 3 * HOURS_PER_DAY;
  const ALERT_PAST_MS = 29 * 24 * 3600000; // ฐานข้อมูลรับเวลาเริ่มย้อนหลังไม่เกิน 30 วัน · เก่ากว่านั้นไม่ส่ง (แถวเดียวผิดทำให้ทั้งชุดถูกปฏิเสธ)
  const ALERT_FUTURE_MS = 9 * 24 * 3600000; // และล่วงหน้าไม่เกิน 10 วัน (3 วันทำงานข้ามวันหยุดยาวอาจเกิน) · เผื่อนาฬิกาเครื่องต่างกันหนึ่งวัน
  const ALERT_SOURCES = Object.freeze(["part", "chemical"]);
  const ALERT_WEEKS = 4;
  const bangkokDate = (ms) => new Date(ms + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
  function alertState(result, options = {}) {
    const now = msOf(options.now) ?? msOf(result?.now) ?? Date.now();
    const holidays = holidaySetOf(options.holidays);
    const stages = arrayOf(result?.stages).filter((stage) => stage && typeof stage === "object");
    const real = stages.filter((stage) => !stage.synthetic && JOB_DEPTS.includes(stage.dept));
    const byOrder = new Map();
    for (const stage of real) {
      if (!byOrder.has(stage.orderId)) byOrder.set(stage.orderId, []);
      byOrder.get(stage.orderId).push(stage);
    }
    const deptOrder = (a, b) => STAGE_DEPTS.indexOf(a) - STAGE_DEPTS.indexOf(b);
    const late = arrayOf(result?.orders).filter((row) => row && row.late === true && SCHEDULED_ORDER_STATUS.includes(row.status)).map((row) => {
      const open = (byOrder.get(row.id) ?? []).filter((stage) => !stage.done);
      let depts = [...new Set(open.filter((stage) => stage.state === "late").map((stage) => stage.dept))];
      if (!depts.length && open.length) {
        const last = open.reduce((latest, stage) => (Number.isFinite(stage.plannedFinish) && (!latest || stage.plannedFinish > latest.plannedFinish) ? stage : latest), null);
        if (last) depts = [last.dept];
      }
      return { order: String(row.id), daysLate: Math.min(3650, Math.max(1, Math.round(numOf(row.daysLate)))), depts: depts.sort(deptOrder).slice(0, 6) };
    }).sort((a, b) => compareText(a.order, b.order)).slice(0, 2000);

    let shortage = null;
    const kinds = [...new Set(arrayOf(options.shortageKinds).map(String))].filter((kind) => ALERT_SOURCES.includes(kind)).sort();
    if (kinds.length && options.shortages && typeof options.shortages === "object") {
      const stageById = new Map(real.map((stage) => [String(stage.id), stage]));
      const items = [];
      for (const [stageId, list] of Object.entries(options.shortages)) {
        const stage = stageById.get(String(stageId));
        if (!stage || stage.done || !Number.isFinite(stage.plannedStart) || stage.plannedStart < now - ALERT_PAST_MS || stage.plannedStart > now + ALERT_FUTURE_MS) continue;
        const soon = stage.plannedStart <= now || workingHoursBetween(now, stage.plannedStart, holidays) <= ALERT_SHORT_HOURS;
        if (!soon) continue;
        for (const kind of kinds) {
          const codes = new Set(arrayOf(list).filter((row) => row?.kind === kind && row.code).map((row) => String(row.code)));
          if (codes.size) items.push({ job: String(stage.jobId ?? stage.id), source: kind, plannedStart: new Date(stage.plannedStart).toISOString(), codes: Math.min(500, codes.size) });
        }
      }
      items.sort((a, b) => compareText(a.job, b.job) || compareText(a.source, b.source));
      shortage = { sources: kinds, items: items.slice(0, 5000) };
    }

    let overload = null;
    if (options.load && typeof options.load === "object") {
      const groups = new Set(arrayOf(result?.lanes).filter((lane) => lane && !lane.virtual && lane.assigned !== false).map((lane) => String(lane.id)));
      const weeks = arrayOf(options.load.weeks).slice(0, ALERT_WEEKS);
      overload = [];
      for (const row of arrayOf(options.load.rows)) {
        if (!row || !groups.has(String(row.laneId))) continue;
        let worst = null;
        let over = 0;
        arrayOf(row.cells).slice(0, weeks.length).forEach((cell, index) => {
          const pct = cell?.pct;
          if (typeof pct !== "number" || !Number.isFinite(pct) || !(pct > 100)) return;
          over += 1;
          if (!worst || pct > worst.pct) worst = { pct, index };
        });
        if (worst) overload.push({ group: String(row.laneId), week: bangkokDate(weeks[worst.index].start), pct: Math.min(100000, Math.round(worst.pct * 10) / 10), weeks: over });
      }
      overload.sort((a, b) => compareText(a.group, b.group));
      overload = overload.slice(0, 500);
    }
    return { late, shortage, overload };
  }

  const api = {
    QUEUE_DEPTS, PREDECESSORS, FIXED_STAGE_DAYS, RUBBER_REST_DAYS, FALLBACK_DAYS, STAGE_DEPTS, SETTING_MAX_DAYS, ACTUAL_SOURCES,
    settingsOf, rodIndex, endOfBangkokDay, jobHours, actualsOf, stageState, buildSchedule, isJobStarted, queueOrder, compareSchedules, capacityLoad, delayCause,
    partNeeds, materialShortages,
    TRIAL_ORDER_PREFIX, daysBetween, trialOrder, applyTrials, whatIf, planReportRows, lateReportRows, loadReportRows, baselineIndex, baselineReportRows, historyReportRows, baselineCandidates,
    alertState,
  };
  if (isNode) module.exports = api;
  else root.MNP_PRODUCTION_SCHEDULE = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
