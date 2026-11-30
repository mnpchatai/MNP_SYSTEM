// ตารางเวลาผลิต (Gantt เฟส 1) — เครื่องคำนวณล้วน ไม่มี DOM / เครือข่าย: วางแผนวันเริ่ม–เสร็จของแต่ละงานผลิตจากข้อมูลที่มีอยู่ (ปริมาณงาน · เป้าชิ้น/ชม. · เวลามาตรฐานของ RB · งานที่ทำไปแล้ว)
// เวลาทั้งหมดเป็น ms · นับเป็น "เวลาทำงาน" ตาม modules/working-time.js (08–12 + 13–17 จันทร์–เสาร์ ไม่นับวันอาทิตย์/วันหยุดบริษัท) 1 วันทำงาน = 8 ชม.
// กติกา (สรุป):
// - แผนก RB / GR / PT / BG / PK เป็นคิวเดียวต่อแผนก (งานหนึ่งทำเสร็จก่อนงานถัดไป) · ST ไม่เข้าคิว (1 วันทำงานต่อรายการ)
// - ลำดับ: ST / PT / BG ป้อน PK คู่ขนาน · RB → SR → พักยาง (วันปฏิทิน) → QA → GR → PK → WH (SR / QA / WH ไม่มีแถวใน jobs จึงเป็น "ช่วงสังเคราะห์" ต่อใบ)
// - งานที่ยังไม่มีเวลามาตรฐาน (เป้า / สูตร) ใช้เวลาสำรอง FALLBACK_DAYS และเข้าคิวของแผนกเหมือนงานที่มีมาตรฐาน (กติกาเจ้าของ: แต่ละแผนกทำทีละงานต่อกัน เป็นคิวเดียว) · ค่าตั้งต้นทั้งหมดอยู่ในบล็อกค่าคงที่ข้างล่าง เฟสถัดไปจะให้เจ้าของแก้เองได้
// - เฟส 1 ยังไม่อ่านข้อมูลจริงของ SR / QA / WH (คลังมีข้อมูลล็อตและการเคลื่อนไหวของยางเส้นยาว rodLots / rodMoves แล้ว แต่เฟสนี้ยังไม่ใช้): ช่วงสังเคราะห์คำนวณจากเวลา RB เสร็จจริง และทำเครื่องหมายเสร็จจากเวลาที่ผ่านไป / สถานะของงาน GR (ดู buildSchedule)
// โหลดหลัง modules/working-time.js และ modules/cost-rules.js · เทสต์ด้วย node --test (scripts/tests/production-schedule.test.mjs)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const workingTime = isNode ? require("./working-time.js") : root.MNP_WORKING_TIME;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const costRules = isNode ? require("./cost-rules.js") : root.MNP_COST_RULES;
  const { HOUR_MS, HOURS_PER_DAY, holidaySetOf, nextWorkingInstant, addWorkingHours } = workingTime;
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
  // สิ้นวัน (23:59:59.999 เวลากรุงเทพ) ของวันที่ ms ตกอยู่ · ไม่ใช่ตัวเลข = NaN
  function endOfBangkokDay(ms) {
    const value = msOf(ms);
    if (value === null) return NaN;
    return (Math.floor((value + BANGKOK_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - 1 - BANGKOK_OFFSET_MS;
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
    const itemOf = (code) => items.get(code) ?? null;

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
      let hours = (FALLBACK_DAYS[job?.dept] ?? 2) * HOURS_PER_DAY;
      if (!done && planned > 0 && numOf(job?.qtyDone) > 0) hours *= Math.max(0, planned - numOf(job?.qtyDone)) / planned; // งานที่เริ่มแล้ว: เหลือตามสัดส่วน
      if (!done) hours = Math.max(1, hours);
      return { hours, source: "fallback", reason };
    };

    // หน้าที่เดียว: jobHours ของงานหนึ่ง
    return function jobHours(job) {
      const dept = String(job?.dept ?? "");
      if (dept === "ST") return { hours: FIXED_STAGE_DAYS.ST * HOURS_PER_DAY, source: "fixed", reason: "" };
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

  // เวลาที่ใช้ของงานหนึ่ง { hours, source: "standard" | "fallback" | "fixed", reason } · reason ว่างยกเว้นเมื่อใช้เวลาสำรอง ("no-target" | "no-standard" | "no-recipe" | "no-weight" | "no-access")
  // input = { now, grConfig, grPlans, items, boms, compounds, recipes, standards } (รูปแบบเดียวกับ buildSchedule)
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
  function actualsFrom(job, first) {
    const planned = numOf(job?.qtyPlanned);
    const done = job?.status === "done";
    let start = first.get(job?.id) ?? null;
    for (const report of arrayOf(job?.reports)) if (report && report.kind !== "hold") start = minOf(start, msOf(report.at)); // รายงานพักงานไม่ใช่การเริ่มทำ
    const progress = done ? 1 : planned > 0 ? Math.min(1, Math.max(0, numOf(job?.qtyDone) / planned)) : 0;
    return { start, finish: done ? msOf(job?.doneAt) : null, progress };
  }
  // { start, finish, progress } ของงานหนึ่ง: start = เร็วสุดของรายงาน / ผลรายวัน / การส่งงาน (null = ยังไม่เริ่ม) · finish = doneAt เมื่อเสร็จ · progress = qtyDone ÷ qtyPlanned (0–1)
  function actualsOf(job, input) {
    return actualsFrom(job, firstRecordTimes(input));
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
  const orderCompare = (a, b) => {
    const dueA = msOf(a.whDue);
    const dueB = msOf(b.whDue);
    if (dueA !== dueB) return dueA === null ? 1 : dueB === null ? -1 : dueA - dueB;
    return (msOf(a.orderedAt) ?? 0) - (msOf(b.orderedAt) ?? 0) || compareText(String(a.id), String(b.id));
  };

  // input = { now, orders, jobs, holidays, grConfig, grPlans, grRecords, grHandovers, items, boms, compounds, recipes, standards, includeCompleted }
  //   orders / jobs = รูปแบบ store ของ BOM (camelCase) · grConfig = [{ dept, steps, targets }] (grConfig(data, dept) ของแต่ละแผนก) · boms = BOM ทั้งหมด (ใช้เฉพาะที่ approved)
  //   compounds = [{ code, recipeId }] · recipes / standards เป็น null ได้ (บัญชีที่อ่านไม่ได้ → งาน RB ใช้เวลาสำรอง "no-access")
  function buildSchedule(rawInput) {
    const input = rawInput ?? {};
    const now = msOf(input.now) ?? Date.now();
    const holidays = holidaySetOf(input.holidays);
    const hoursOf = hoursContext(input, now);
    const firstTimes = firstRecordTimes(input);
    const includeCompleted = input.includeCompleted === true;
    const workFrom = (ms) => nextWorkingInstant(ms, holidays);
    const addHours = (start, hours) => {
      const end = addWorkingHours(start, hours, holidays);
      if (Number.isFinite(end)) return end;
      return Number.isFinite(start) ? start + BEYOND_SCAN_DAYS * DAY_MS : start; // ไกลเกินสแกน = ไกลมาก ไม่ใช่ศูนย์
    };
    const addDays = (start, days) => addHours(start, days * HOURS_PER_DAY);

    // ใบที่จัดตาราง: ปล่อยผลิต / กำลังผลิต (+ ปิดแล้วเมื่อขอ) เรียงตามวันส่งมอบคลัง (ไม่มี = ท้ายสุด) · ใบร่าง / ยกเลิก / ข้อมูลผิดข้าม
    const orders = arrayOf(input.orders).filter((order) => order && typeof order === "object" && order.id
      && (SCHEDULED_ORDER_STATUS.includes(order.status) || (includeCompleted && order.status === "completed"))).sort(orderCompare);
    const rank = new Map(orders.map((order, index) => [order.id, index]));
    const orderById = new Map(orders.map((order) => [order.id, order]));

    // งานจริงของใบที่จัดตาราง (แถวที่ไม่มี id / แผนกที่ไม่มีตาราง / ยกเลิก ข้าม) · ผูกข้อมูลที่คำนวณครั้งเดียว
    const entriesByOrder = new Map();
    for (const job of arrayOf(input.jobs)) {
      if (!job || typeof job !== "object" || !job.id || !orderById.has(job.orderId) || !JOB_DEPTS.includes(job.dept) || job.status === "cancelled") continue;
      const order = orderById.get(job.orderId);
      const actual = actualsFrom(job, firstTimes);
      const done = job.status === "done" || order.status === "completed"; // งานของใบที่ปิดแล้วนับว่าจบ (ไม่นับเป็นงานค้าง)
      const entry = { job, order, actual, hours: hoursOf(job), done, started: !done && (actual.start !== null || job.status === "in_progress"), created: msOf(job.createdAt) ?? 0 };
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

    const jobStage = (entry, plannedStart, plannedFinish) => {
      const { job, actual, hours } = entry;
      const dueAt = msOf(job.dueAt);
      return {
        id: String(job.id), orderId: entry.order.id, dept: job.dept, itemCode: String(job.itemCode ?? ""), name: String(job.name ?? ""), kind: String(job.kind ?? ""), uom: String(job.uom ?? ""),
        synthetic: false, jobId: String(job.id), status: String(job.status ?? ""), hold: job.status === "hold", done: entry.done,
        qtyPlanned: numOf(job.qtyPlanned), qtyDone: numOf(job.qtyDone), qtyReject: numOf(job.qtyReject), dueAt,
        plannedStart, plannedFinish, hours: hours.hours, source: hours.source, reason: hours.reason,
        actualStart: actual.start, actualFinish: actual.finish, progress: entry.done ? 1 : actual.progress,
        lateDept: false, state: "todo",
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

    function placeDept(dept) {
      const queued = QUEUE_DEPTS.includes(dept); // กติกาเจ้าของ: แต่ละแผนกทำทีละงานต่อกัน (คิวเดียว) ทั้งงานที่มีและไม่มีเวลามาตรฐาน
      const list = pending.get(dept);
      // คิว: งานที่เริ่มแล้วก่อน (ตามเวลาเริ่ม) แล้วตามวันส่งมอบคลังของใบ → เวลาสร้างงาน → id · งานพักคงที่เดิมตามลำดับ (ติดธง hold)
      list.sort((a, b) => (b.started - a.started)
        || (a.started ? (a.actual.start ?? now) - (b.actual.start ?? now) : 0)
        || rank.get(a.order.id) - rank.get(b.order.id) || a.created - b.created || compareText(String(a.job.id), String(b.job.id)));
      let free = workFrom(now); // เวลาที่คิวของแผนกว่าง
      for (const entry of list) {
        const { order, actual, hours } = entry;
        let start;
        let finish;
        if (entry.started) {
          start = actual.start ?? now;
          finish = addHours(queued ? Math.max(now, free) : now, hours.hours);
        } else {
          start = workFrom(Math.max(queued ? free : now, readyOf(order.id, dept)));
          if (!Number.isFinite(start)) start = now;
          finish = addHours(start, hours.hours);
        }
        if (queued) free = Math.max(free, finish);
        addStage(order, jobStage(entry, start, Math.max(start, finish)));
      }
    }

    // ช่วงสังเคราะห์ของใบ (ไม่มีแถวใน jobs)
    const syntheticStage = (order, dept, plannedStart, plannedFinish, done, extra = {}) => ({
      id: `${dept}:${order.id}`, orderId: order.id, dept, itemCode: "", name: SYNTHETIC_NAME[dept], kind: "", uom: "", synthetic: true, jobId: null,
      status: done ? "done" : "todo", hold: false, done, qtyPlanned: 0, qtyDone: 0, qtyReject: 0, dueAt: null,
      plannedStart, plannedFinish, hours: HOURS_PER_DAY * FIXED_STAGE_DAYS[dept], source: "fixed", reason: "",
      actualStart: null, actualFinish: null, progress: done ? 1 : 0, lateDept: false, state: "todo", ...extra,
    });

    placeDept("ST");
    placeDept("RB");
    // SR + QA: เฉพาะใบที่มีงาน RB · SR เริ่มเมื่อ RB เสร็จ · QA ปล่อยหลังพักยาง RUBBER_REST_DAYS วันปฏิทิน (นับเวลา 24 ชม. ไม่ใช่เวลาทำงาน) และหลัง SR
    // เฟส 1 ยังไม่อ่านข้อมูลจริงของ SR / QA: คำนวณจากเวลา RB เสร็จจริง (ไม่ถูกเลื่อนมาที่ "ตอนนี้" เมื่อ RB เสร็จนานแล้ว) · แต่ละช่วงเสร็จเมื่อเวลาที่คำนวณผ่านไปแล้ว หรือเมื่อมีงาน GR ของใบเริ่ม / เสร็จแล้ว (SR และ QA เสร็จทั้งคู่)
    // ช่วงที่เริ่มแล้วแต่ยังไม่เสร็จ = "progress" · RB ยังไม่เสร็จทุกงาน = ตามเวลา RB ที่วางแผน (ซึ่งไม่ก่อนตอนนี้อยู่แล้ว)
    for (const order of orders) {
      const rb = stagesByOrder.get(order.id).filter((stage) => stage.dept === "RB");
      if (!rb.length) continue;
      const rbFinish = Math.max(...rb.map((stage) => stage.plannedFinish));
      const allRbDone = rb.every((stage) => stage.done);
      const grStarted = (entriesByOrder.get(order.id) ?? []).some((entry) => entry.job.dept === "GR" && (entry.done || entry.started));
      const restEnd = rbFinish + RUBBER_REST_DAYS * DAY_MS;
      let srStart = workFrom(rbFinish);
      if (!Number.isFinite(srStart)) srStart = now;
      const srFinish = addDays(srStart, FIXED_STAGE_DAYS.SR);
      let qaStart = workFrom(Math.max(srFinish, restEnd));
      if (!Number.isFinite(qaStart)) qaStart = now;
      const qaFinish = addDays(qaStart, FIXED_STAGE_DAYS.QA);
      const srDone = allRbDone && (grStarted || srFinish <= now);
      const qaDone = allRbDone && (grStarted || qaFinish <= now);
      addStage(order, syntheticStage(order, "SR", srStart, srFinish, srDone));
      addStage(order, syntheticStage(order, "QA", qaStart, qaFinish, qaDone, { restStart: rbFinish, restEnd }));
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
      let finish = addDays(start, FIXED_STAGE_DAYS.WH);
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
        // SR / QA ไม่มีข้อมูลจริง: ถือว่าเริ่มแล้วเมื่อเวลาที่คำนวณจากการเสร็จของ RB ผ่านจุดเริ่มไปแล้ว (WH เริ่มเมื่อ PK เสร็จจริง ไม่นับ)
        const started = stage.synthetic ? (stage.dept === "SR" || stage.dept === "QA") && stage.plannedStart < now : stage.actualStart !== null || stage.status === "in_progress";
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

    const byDept = Object.fromEntries(STAGE_DEPTS.map((dept) => [dept, []]));
    for (const stage of [...stages].sort((a, b) => a.plannedStart - b.plannedStart || compareText(a.id, b.id))) byDept[stage.dept].push(stage.id);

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
      stages, orders: orderRows, byDept,
      counts: {
        stages: stages.length,
        standard: stages.filter((stage) => stage.source === "standard").length,
        fallback: stages.filter((stage) => stage.source === "fallback").length,
        fixed: stages.filter((stage) => stage.source === "fixed").length,
        lateOrders: orderRows.filter((row) => row.late).length,
        riskStages: stages.filter((stage) => stage.state === "risk").length,
      },
    };
  }

  const api = {
    QUEUE_DEPTS, PREDECESSORS, FIXED_STAGE_DAYS, RUBBER_REST_DAYS, FALLBACK_DAYS, STAGE_DEPTS,
    endOfBangkokDay, jobHours, actualsOf, stageState, buildSchedule,
  };
  if (isNode) module.exports = api;
  else root.MNP_PRODUCTION_SCHEDULE = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
