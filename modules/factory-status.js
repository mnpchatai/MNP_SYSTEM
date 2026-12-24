// สถานะรายแผนกของใบสั่งผลิตสำหรับ "กระดานสถานะ" (B) และ "ผังสายการผลิต" (C) ในหน้าแผนผลิต — ตัวคำนวณชุดเดียวใช้ทั้งสองมุมมอง (modules/factory-board-pages.js)
// ส่วนล้าง ไม่แตะ DOM / ฐานข้อมูล: อ่านข้อมูล BOM ที่โหลดไว้แล้ว (store.data()) และข้อมูล RubberFlow (ถ้ามี) เท่านั้น · เทสต์ด้วย node --test (scripts/tests/factory-status.test.mjs)
// ต่อใบสั่งผลิต × แผนก (ST RB SR QA GR PT BG PK WH ตามผังงาน) ได้ node = { status, pctEqual, pctWeighted, pct, steps[], groups[], now, problem, who, noData, approx }
//   สถานะ (เจ้าของสั่ง 2026-12-21): da ติดปัญหา = งานพัก · ล็อตถูกกัก · GR รอยางที่คลังไม่มีให้ · wa ต้องจัดการ = รอคนกดต่อ (SR ต้องจ่ายยาง · งานทำครบรอส่ง · ปลายทางต้องรับของที่ส่งมา)
//   in กำลังทำ = ทำไปแล้วบางส่วน · ne รอ = ยังไม่เริ่ม · ok เสร็จ = ครบทุกขั้น · แผนกที่ใบนั้นไม่เกี่ยวข้อง = involved false (ไม่แสดง / "ไม่มีงาน")
//   % สองวิธีให้เทียบกัน: pctEqual = ทุกขั้นย่อยน้ำหนักเท่ากัน · pctWeighted = ถ่วงด้วยเวลามาตรฐาน (GR PT BG PK: ชิ้น/ชม. ของเป้า · RB: นาทีต่อ kg ถ้ามี) ขั้นที่ไม่มีเวลามาตรฐานใช้น้ำหนักเฉลี่ย + approx: true
//   ไม่ใช่ข้อมูลจริงก็ไม่แต่ง: RB ที่ไม่มีข้อมูล RubberFlow = noData: true (หน้าแสดง "ไม่มีข้อมูล" สีกลาง)
// สิทธิ์ดู B / C: access(employee) (UX ล้วน สิทธิ์จริงของข้อมูลตัดสินที่ฐานข้อมูลเหมือนหน้าอื่นของแผนผลิต)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeRules = isNode ? require("./bom-rules.js") : null;
  const bomRules = () => nodeRules ?? root.MNP_BOM_RULES;

  const DAY = 86400000;
  const BANGKOK_OFFSET = 7 * 3600000;
  const EPS = 1e-9;
  const URGENT_DAYS = 3; // งานด่วน = เลยกำหนดส่งเข้าคลัง (WH) หรือเหลือไม่เกินเท่านี้
  const LIVE_ORDERS = Object.freeze(["released", "in_progress"]);
  const DEPT_ORDER = Object.freeze(["ST", "RB", "SR", "QA", "GR", "PT", "BG", "PK", "WH"]);
  const DEPT_NAME = Object.freeze({ ST: "คลังวัตถุดิบ", RB: "ขึ้นรูปยาง", SR: "คลังยางเส้นยาว", QA: "ตรวจคุณภาพ", GR: "แปรรูปยาง", PT: "ขึ้นรูปพลาสติก", BG: "เย็บจักร", PK: "ประกอบและบรรจุ", WH: "คลังสินค้าสำเร็จรูป" });
  const STATUS_ORDER = Object.freeze(["da", "wa", "in", "ne", "ok"]);
  const STATUS = Object.freeze({
    da: Object.freeze({ id: "da", label: "ติดปัญหา", hint: "มีเหตุให้ทำต่อไม่ได้" }),
    wa: Object.freeze({ id: "wa", label: "ต้องจัดการ", hint: "รอคนกดต่อ" }),
    in: Object.freeze({ id: "in", label: "กำลังทำ", hint: "เดินงานอยู่" }),
    ne: Object.freeze({ id: "ne", label: "รอ", hint: "ยังไม่ถึงคิว" }),
    ok: Object.freeze({ id: "ok", label: "เสร็จ", hint: "แผนกนี้ทำครบ" }),
  });
  // RB = 4 สถานีของ RubberFlow (rubberflow-rules.js STAGES) · ชื่อเดียวกับที่ RubberFlow แสดง
  const RB_STAGES = Object.freeze([["mixing", "ผสมยาง"], ["extrusion", "ฉีดขึ้นรูป"], ["curing", "อบยาง"], ["finishing", "ส่งมอบและบรรจุ"]]);
  const STEP_DEPTS = Object.freeze(["GR", "PT", "BG", "PK"]);
  const HAND_NAME = Object.freeze({ GR: "ส่งให้ PK", PT: "ส่งให้ PK", BG: "ส่งให้ PK", PK: "ส่งให้ WH" });
  const WORK_NAME = Object.freeze({ GR: "แปรรูป", PT: "ขึ้นรูป", BG: "เย็บ", PK: "ประกอบ" });

  // ---------- สิทธิ์ดู ----------
  // ดู B / C: แผนก PP · admin · ผู้จัดการทั่วไป / โรงงาน / ผู้ช่วยโรงงาน · ผู้จัดการและผู้ช่วยผู้จัดการแผนกของทุกแผนก · พนักงานฝ่ายขาย SA / EX
  // ฝ่ายขาย (ที่ไม่ใช่ผู้จัดการระดับโรงงาน) เห็นเฉพาะ B และ C (boardOnly: ไม่เห็น Gantt) · พนักงานแผนกทั่วไปไม่เห็น B / C (เห็น Gantt ตามเดิม)
  const SEE_ALL_ROLES = Object.freeze(["admin", "general_manager", "factory_manager", "assistant_factory_manager"]);
  const HEAD_ROLES = Object.freeze(["department_manager", "assistant_department_manager"]);
  const SALES_DEPTS = Object.freeze(["SA", "EX"]);
  const roleCodeOf = (employee) => String(employee?.role?.code ?? employee?.role_code ?? "");
  const deptCodeOf = (employee) => String(employee?.department?.code ?? employee?.department_code ?? "").toUpperCase();
  function access(employee) {
    if (!employee) return { board: false, gantt: false, boardOnly: false, kind: "none" };
    const role = roleCodeOf(employee);
    const dept = deptCodeOf(employee);
    if (SEE_ALL_ROLES.includes(role) || dept === "PP") return { board: true, gantt: true, boardOnly: false, kind: "planner" };
    if (SALES_DEPTS.includes(dept)) return { board: true, gantt: false, boardOnly: true, kind: "sales" };
    if (HEAD_ROLES.includes(role)) return { board: true, gantt: true, boardOnly: false, kind: "head" };
    return { board: false, gantt: true, boardOnly: false, kind: "staff" };
  }
  const canViewBoard = (employee) => access(employee).board;

  // ---------- ตัวช่วย ----------
  const num = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : 0);
  const round2 = (value) => Math.round(value * 100) / 100;
  const clamp01 = (value) => Math.min(1, Math.max(0, value));
  const arr = (value) => (Array.isArray(value) ? value : []);
  const dayStart = (ms) => Math.floor((ms + BANGKOK_OFFSET) / DAY) * DAY - BANGKOK_OFFSET;
  const hasMs = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));

  // กำหนดส่งเข้าคลัง (order.whDue) เทียบวันนี้ตามเวลาไทย · urgent = เลยกำหนดหรือไม่เกิน URGENT_DAYS วัน
  function dueTag(whDue, now) {
    if (!hasMs(whDue)) return { days: null, tone: "ne", text: "ไม่ได้กำหนดส่ง", urgent: false };
    const days = Math.round((dayStart(Number(whDue)) - dayStart(now)) / DAY);
    const urgent = days <= URGENT_DAYS;
    if (days < 0) return { days, tone: "da", text: `เลยกำหนด ${-days} วัน`, urgent };
    if (days === 0) return { days, tone: "da", text: "ส่งวันนี้", urgent };
    if (days === 1) return { days, tone: "da", text: "ส่งพรุ่งนี้", urgent };
    return { days, tone: days <= URGENT_DAYS ? "wa" : "ne", text: `อีก ${days} วัน`, urgent };
  }

  // กลุ่มข้อมูลของใบเดียว (ทุกคำนวณต่อใบ ไม่กวาดทั้งชุด) → ใช้กับ rules.* ที่รับ data
  function indexData(data) {
    const by = (list, key) => {
      const map = new Map();
      for (const row of arr(list)) {
        const k = key(row);
        if (k === undefined || k === null || k === "") continue;
        const rows = map.get(k);
        if (rows) rows.push(row); else map.set(k, [row]);
      }
      return map;
    };
    const rodMoves = new Map();
    for (const move of arr(data.rodMoves)) {
      for (const id of new Set([move.forOrderId, move.ownerOrderId])) {
        if (!id) continue;
        const rows = rodMoves.get(id);
        if (rows) rows.push(move); else rodMoves.set(id, [move]);
      }
    }
    return {
      jobs: by(data.jobs, (row) => row.orderId), handovers: by(data.grHandovers, (row) => row.orderId), fgMoves: by(data.fgMoves, (row) => row.orderId),
      rodLots: by(data.rodLots, (row) => row.orderId), rodRequests: by(data.rodRequests, (row) => row.orderId), rodMoves,
      plans: new Map(arr(data.grPlans).map((plan) => [plan.jobId, plan])), records: by(data.grRecords, (row) => row.jobId),
    };
  }

  // ---------- ขั้นย่อย / รวมเป็น node ----------
  // done / total ของขั้น · ratio = ส่วนที่ทำแล้ว 0–1 (null = ไม่รู้เป้า ไม่นับใน %) · weight = นาทีมาตรฐาน (null = ไม่มี · 0 = ขั้นส่งต่อ ไม่นับเวลา)
  function makeStep(name, done, total, unit, extra = {}) {
    const d = round2(num(done));
    const t = round2(num(total));
    const reject = round2(num(extra.reject));
    const known = extra.ratio === undefined;
    const ratio = known ? (t > 0 ? clamp01(d / t) : 0) : extra.ratio;
    const status = extra.status ?? (t > 0 && d + EPS >= t ? "ok" : d > 0 || reject > 0 ? "in" : "ne");
    return { name, done: d, total: t, unit, reject, status, ratio, weight: extra.weight === undefined ? null : extra.weight, kind: extra.kind ?? "work", note: extra.note ?? "", problem: extra.problem ?? "", who: extra.who ?? "" };
  }
  const nowStep = (steps) => steps.find((step) => step.status === "da") ?? steps.find((step) => step.status === "wa") ?? steps.find((step) => step.status === "in") ?? steps.find((step) => step.status !== "ok") ?? null;
  const statusOf = (steps) => {
    if (steps.some((step) => step.status === "da")) return "da";
    if (steps.some((step) => step.status === "wa")) return "wa";
    if (steps.length && steps.every((step) => step.status === "ok")) return "ok";
    if (steps.some((step) => step.status === "in" || step.status === "ok" || (step.ratio ?? 0) > 0)) return "in";
    return "ne";
  };
  const meanRatio = (steps) => {
    const rows = steps.filter((step) => step.ratio !== null);
    return rows.length ? rows.reduce((sum, step) => sum + step.ratio, 0) / rows.length : 0;
  };
  // ถ่วงเวลา: น้ำหนัก = นาทีมาตรฐานของขั้น · ขั้นที่ไม่มีเวลา (null) ใช้น้ำหนักเฉลี่ยของขั้นที่มี (ไม่มีเลย = เท่ากันหมด) และบอก approx · ขั้นส่งต่อ (0) ไม่มีน้ำหนัก
  function weightedRatio(steps) {
    const rows = steps.filter((step) => step.ratio !== null && step.weight !== 0);
    if (!rows.length) return { ratio: meanRatio(steps), approx: false, missing: [] };
    const known = rows.filter((step) => step.weight > 0);
    const mean = known.length ? known.reduce((sum, step) => sum + step.weight, 0) / known.length : 1;
    const missing = rows.filter((step) => !(step.weight > 0));
    const weights = rows.map((step) => (step.weight > 0 ? step.weight : mean));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const ratio = total > 0 ? rows.reduce((sum, step, index) => sum + step.ratio * weights[index], 0) / total : 0;
    return { ratio, approx: missing.length > 0, missing: missing.map((step) => step.name) };
  }
  const pctOf = (ratio, status) => (status === "ok" ? 100 : Math.min(99, Math.round(ratio * 100)));

  // รวมขั้นเป็น node/กลุ่ม: สถานะ % ขั้นปัจจุบัน
  function summarize(steps, extra = {}) {
    const status = extra.status ?? statusOf(steps);
    const equal = extra.ratioEqual ?? meanRatio(steps);
    const weighted = extra.weighted ?? weightedRatio(steps);
    const problemStep = steps.find((step) => step.status === "da" && step.problem) ?? steps.find((step) => step.status === "wa" && step.problem) ?? null;
    return {
      status, steps, now: nowStep(steps), done: steps.filter((step) => step.status === "ok").length, count: steps.length,
      pctEqual: pctOf(equal, status), pctWeighted: pctOf(weighted.ratio, status), approx: weighted.approx, missing: weighted.missing,
      problem: extra.problem ?? problemStep?.problem ?? "", who: extra.who ?? problemStep?.who ?? "",
    };
  }
  const chosen = (node, method) => (method === "wt" ? node.pctWeighted : node.pctEqual);

  // ---------- คำนวณทั้งชุด ----------
  // data = ข้อมูล BOM (store.data()) · opts = { rules, now, rf: ข้อมูล RubberFlow (store.data()) | null, rfRules, rbMinutes(job) → นาที | null }
  // คืน { orders: [{ order, due, urgent, depts: { ST: node, … } }], now } · ใบที่ใช้ = released / in_progress เรียงตามกำหนดส่งเข้าคลัง
  function build(data, opts = {}) {
    const rules = opts.rules ?? bomRules();
    const now = Number.isFinite(opts.now) ? opts.now : Date.now();
    const d = data ?? {};
    const idx = indexData(d);
    const rfRules = opts.rfRules ?? (isNode ? null : root.MNP_RUBBERFLOW_RULES) ?? null;
    const rf = opts.rf ?? null;
    const rfIdx = rf ? { orders: new Map(arr(rf.orders).map((wo) => [wo.id, wo])), lots: new Map() } : null;
    if (rfIdx) for (const lot of arr(rf.lots).filter((row) => row.inProgress !== true)) { const rows = rfIdx.lots.get(lot.orderId); if (rows) rows.push(lot); else rfIdx.lots.set(lot.orderId, [lot]); }
    const unit = (code) => rules.uomLabel?.(code) ?? String(code ?? "");
    const configs = {};
    for (const dept of STEP_DEPTS) configs[dept] = rules.grConfig(d, dept);
    // GR / PT / BG / PK: งานที่พนักงานส่งครบยอดที่มอบแล้วรอหัวหน้ายืนยันปิด (20270303010000) ต่อ งาน|ขั้น · ดัชนีมอบหมายสร้างครั้งเดียวต่อการคำนวณ
    const closeWait = new Map();
    // มอบไว้บางส่วนและส่วนนั้นทำครบแล้ว = ขั้นยังขาดยอดและไม่มีใครถืองานอยู่ รอหัวหน้ามอบเพิ่ม (เจ้าของสั่ง 2026-12-22)
    const grIx = typeof rules.grAssignmentIndex === "function" && arr(d.grAssignments).length ? rules.grAssignmentIndex(d) : null;
    const shortOf = (job, step) => (!grIx || job.dept !== "GR" || job.status === "done" || step.done || !grIx.isAssigned(job.id, step.code) || grIx.assignedLeftOf(job.id, step.code) > 0 ? 0
      : Math.max(0, round2(num(step.qtyTarget) - grIx.recordedOf(job.id, step.code))));
    if (grIx) {
      for (const row of grIx.waitingOf()) closeWait.set(`${row.jobId}|${row.stepCode}`, (closeWait.get(`${row.jobId}|${row.stepCode}`) ?? 0) + 1);
    }
    const rbLabel = (stage) => rfRules?.STAGE_LABEL?.[stage] ?? RB_STAGES.find(([id]) => id === stage)?.[1] ?? stage;
    let freeMap = null;
    const freeRods = (code) => {
      if (!freeMap) {
        freeMap = new Map();
        for (const bucket of rules.rodBuckets?.(d) ?? []) if (bucket.free) freeMap.set(bucket.itemCode, (freeMap.get(bucket.itemCode) ?? 0) + bucket.qty);
      }
      return freeMap.get(code) ?? 0;
    };
    const orders = arr(d.orders).filter((order) => LIVE_ORDERS.includes(order.status))
      .sort((a, b) => (hasMs(a.whDue) ? Number(a.whDue) : Infinity) - (hasMs(b.whDue) ? Number(b.whDue) : Infinity) || String(a.id).localeCompare(String(b.id)));

    function orderModel(order) {
      const jobs = idx.jobs.get(order.id) ?? [];
      const mini = {
        orders: [order], jobs, grConfig: d.grConfig, items: d.items, grHandovers: idx.handovers.get(order.id) ?? [], fgMoves: idx.fgMoves.get(order.id) ?? [], rodLots: idx.rodLots.get(order.id) ?? [],
        rodMoves: idx.rodMoves.get(order.id) ?? [], rodRequests: idx.rodRequests.get(order.id) ?? [],
        grPlans: jobs.map((job) => idx.plans.get(job.id)).filter(Boolean), grRecords: jobs.flatMap((job) => idx.records.get(job.id) ?? []),
      };
      const byDept = (dept) => jobs.filter((job) => job.dept === dept && job.kind !== "PURCHASED");
      const depts = {};
      const needs = (() => { try { return rules.rodIssueNeeds(mini, order.id) ?? []; } catch { return []; } })();
      const lackOf = (entry) => entry.remaining > EPS && entry.remaining > entry.owned + freeRods(entry.itemCode) + EPS;

      // --- ST: จ่ายของให้แผนกผลิต ---
      function stNode() {
        const rows = jobs.filter((job) => job.dept === "ST" && job.kind === "PURCHASED");
        if (!rows.length) return null;
        const ratios = rows.map((job) => (job.status === "done" ? 1 : num(job.qtyPlanned) > 0 ? clamp01(num(job.qtyDone) / num(job.qtyPlanned)) : 0));
        const complete = ratios.filter((ratio) => ratio + EPS >= 1).length;
        const step = makeStep("จ่ายของให้แผนกผลิต", complete, rows.length, "รายการ", { ratio: ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length, status: complete === rows.length ? "ok" : ratios.some((ratio) => ratio > 0) ? "in" : "ne" });
        return summarize([step]);
      }

      // --- RB: 4 สถานีของ RubberFlow ---
      function rbNode() {
        const rbJobs = jobs.filter((job) => job.dept === "RB");
        if (!rbJobs.length) return null;
        if (!rfIdx) return { ...summarize([]), noData: true, status: "ne", pctEqual: 0, pctWeighted: 0 };
        const linked = rbJobs.map((job) => ({ job, wo: rfIdx.orders.get(job.externalRef?.woId) ?? null })).filter((row) => row.wo);
        const perJob = linked.map(({ job, wo }) => {
          const lots = rfIdx.lots.get(wo.id) ?? [];
          return RB_STAGES.map(([stage], index) => {
            const mine = lots.filter((lot) => lot.stage === stage);
            const good = mine.filter((lot) => lot.qc !== "fail").reduce((sum, lot) => sum + num(lot.goodQty), 0);
            const held = mine.filter((lot) => lot.qc === "hold");
            const next = lots.filter((lot) => lot.stage === RB_STAGES[index + 1]?.[0]).reduce((sum, lot) => sum + num(lot.goodQty), 0);
            const total = stage === "mixing" ? num(wo.targetKg) : num(wo.targetQty);
            return { stage, job, wo, good, held, next, total, uom: stage === "mixing" ? "kg" : wo.uom };
          });
        });
        // ขั้นรวมทุกงาน RB ของใบ (ผสม ฉีด อบ ตกแต่ง): ไม่มีงานที่ผูก WO = ยอดทำแล้ว 0 เป้า = จำนวนของงาน
        const steps = RB_STAGES.map(([stage], index) => {
          const rows = perJob.map((stages) => stages[index]);
          const good = rows.reduce((sum, row) => sum + row.good, 0);
          const held = rows.flatMap((row) => row.held);
          const total = linked.length ? rows.reduce((sum, row) => sum + row.total, 0) : stage === "mixing" ? 0 : rbJobs.reduce((sum, job) => sum + num(job.qtyPlanned), 0);
          const flowedOn = rows.some((row) => row.next > 0);
          const cause = held.length && stage !== "finishing";
          const status = cause ? "da" : total > 0 ? (good + EPS >= total ? "ok" : good > 0 ? "in" : "ne") : flowedOn ? "ok" : good > 0 ? "in" : "ne";
          const ratio = total > 0 ? clamp01(good / total) : flowedOn ? 1 : null;
          const uomText = stage === "mixing" ? "kg" : unit(rows[0]?.uom ?? rbJobs[0]?.uom);
          return makeStep(rbLabel(stage), good, total, uomText, {
            status, ratio, weight: null, kind: "rb", note: linked.length ? (total > 0 ? "" : "ไม่มีเป้าในใบ RubberFlow") : "ยังไม่มีใบผลิตใน RubberFlow",
            ...(cause ? { problem: `ล็อต ${held.map((lot) => lot.id).slice(0, 3).join(", ")}${held.length > 3 ? ` และอีก ${held.length - 3} ล็อต` : ""} ถูกกัก (QC Hold) ที่${rbLabel(stage)}`, who: "ผู้ตรวจ QA / หัวหน้าแผนก RB" } : {}),
          });
        });
        // % ถ่วง: ถ่วงด้วยนาทีของแต่ละงาน RB (ถ้ามี) · ไม่มี = เท่ากันทุกงาน (approx)
        const jobMeans = perJob.map((stages, index) => {
          const ratios = stages.map((row) => (row.total > 0 ? clamp01(row.good / row.total) : row.next > 0 ? 1 : null)).filter((ratio) => ratio !== null);
          return { ratio: ratios.length ? ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length : 0, minutes: opts.rbMinutes?.(linked[index].job) ?? null };
        });
        const equal = jobMeans.length ? jobMeans.reduce((sum, row) => sum + row.ratio, 0) / jobMeans.length : 0;
        const have = jobMeans.filter((row) => row.minutes > 0);
        const mean = have.length ? have.reduce((sum, row) => sum + row.minutes, 0) / have.length : 1;
        const weights = jobMeans.map((row) => (row.minutes > 0 ? row.minutes : mean));
        const sum = weights.reduce((total, weight) => total + weight, 0);
        const weighted = { ratio: sum > 0 ? jobMeans.reduce((total, row, index) => total + row.ratio * weights[index], 0) / sum : 0, approx: have.length < jobMeans.length, missing: have.length < jobMeans.length ? ["เวลามาตรฐาน RB (นาทีต่อ kg)"] : [] };
        return summarize(steps, { ratioEqual: equal, weighted });
      }

      // --- SR: รับยางเข้าคลัง → จ่ายให้ GR ---
      function srNode() {
        const lots = (mini.rodLots ?? []).filter((lot) => lot.status !== "cancelled");
        if (!lots.length && !needs.length) return null;
        const steps = [];
        const rbJobs = jobs.filter((job) => job.dept === "RB");
        if (lots.length || rbJobs.length) {
          const sent = lots.reduce((sum, lot) => sum + num(lot.qtySent), 0);
          const total = lots.length ? sent : rbJobs.reduce((sum, job) => sum + num(job.qtyPlanned), 0);
          const got = lots.filter((lot) => lot.status !== "pending").reduce((sum, lot) => sum + (num(lot.qtyReceived) || num(lot.qtySent)), 0);
          const waiting = lots.filter((lot) => lot.status === "pending");
          steps.push(makeStep("รับยางเข้าคลัง", got, total, "เส้น", waiting.length ? { status: "wa", problem: `มียางรอ SR รับเข้าคลัง ${waiting.length} ล็อต`, who: "พนักงานคลัง SR", kind: "sr" } : { kind: "sr" }));
        }
        if (needs.length) {
          const need = needs.reduce((sum, entry) => sum + entry.need, 0);
          const issued = needs.reduce((sum, entry) => sum + entry.issued, 0);
          const remaining = needs.reduce((sum, entry) => sum + entry.remaining, 0);
          const lack = needs.filter(lackOf);
          const asked = (mini.rodRequests ?? []).some((row) => row.status === "open");
          const step = makeStep("จ่ายให้ GR", issued, need, "เส้น", lack.length
            ? { status: "da", problem: `ยางในคลังไม่พอจ่ายให้ GR ขาดอีก ${round2(lack.reduce((sum, entry) => sum + entry.remaining - entry.owned - freeRods(entry.itemCode), 0))} เส้น`, who: "พนักงานคลัง SR / ฝ่ายวางแผน", kind: "sr" }
            : remaining > EPS && asked ? { status: "wa", problem: `มีใบขอเบิกจาก GR ค้างจ่าย ${round2(remaining)} เส้น`, who: "พนักงานคลัง SR", kind: "sr" } : { kind: "sr" });
          steps.push(step);
        }
        return summarize(steps);
      }

      // --- QA: ตรวจยาง ---
      function qaNode() {
        const lots = (mini.rodLots ?? []).filter((lot) => lot.status !== "cancelled");
        const rfHeld = rfIdx ? jobs.filter((job) => job.dept === "RB" && job.externalRef?.woId).flatMap((job) => (rfIdx.lots.get(job.externalRef.woId) ?? []).filter((lot) => lot.stage === "finishing" && lot.qc === "hold")) : [];
        if (!lots.length && !rfHeld.length && !jobs.some((job) => job.dept === "RB")) return null;
        const held = lots.filter((lot) => lot.status === "held");
        const decided = lots.filter((lot) => ["stored", "returned", "scrapped"].includes(lot.status)).length;
        const bad = held.length + rfHeld.length;
        const names = [...held.map((lot) => lot.lotNo ?? lot.id), ...rfHeld.map((lot) => lot.id)];
        const step = makeStep("ตรวจยาง", decided, lots.length, "ล็อต", bad
          ? { status: "da", problem: `ล็อต ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` และอีก ${names.length - 3} ล็อต` : ""} ถูกกัก รอหัวหน้า QA ตัดสิน`, who: "หัวหน้า QA", kind: "qa" }
          : { kind: "qa", note: lots.length ? "" : "ยังไม่มีล็อตส่งมาตรวจ" });
        return summarize([step]);
      }

      // --- GR PT BG PK: ขั้นตอนต่องาน ---
      function stepNode(dept) {
        const rows = byDept(dept);
        if (!rows.length) return null;
        const config = configs[dept];
        const groups = rows.map((job) => {
          const progress = rules.grJobProgress(mini, job, config);
          const handover = rules.deptHandoverSummary(mini, job);
          const hold = job.status === "hold";
          const holdWhy = hold ? String([...arr(job.reports)].reverse().find((report) => report.kind === "hold")?.note ?? "").trim() : "";
          const target = Math.max(1, num(job.qtyPlanned));
          let steps;
          if (progress.planned && progress.steps.length) {
            steps = progress.steps.map((step) => {
              const perHour = rules.grTarget(config, job.itemCode, step.code);
              const waitClose = closeWait.get(`${job.id}|${step.code}`) ?? 0;
              const short = waitClose ? 0 : shortOf(job, step);
              return makeStep(step.name, step.good, step.qtyTarget, unit(job.uom), { reject: step.reject, status: step.done ? "ok" : waitClose || short >= 1 ? "wa" : undefined, weight: perHour > 0 ? (step.qtyTarget / perHour) * 60 : null,
                ...(waitClose && !step.done ? { problem: `พนักงานส่ง${step.name}ครบยอดที่มอบแล้ว รอหัวหน้ายืนยันปิด ${waitClose} งาน`, who: `หัวหน้าแผนก ${dept}` }
                  : short >= 1 ? { problem: `${step.name}ยังขาด ${short} ${unit(job.uom)} รอหัวหน้ามอบหมายเพิ่ม`, who: `หัวหน้าแผนก ${dept}` } : {}) });
            });
          } else {
            steps = [makeStep(WORK_NAME[dept] ?? "ทำงาน", job.status === "done" ? Math.min(num(job.qtyDone), target) : num(job.qtyDone), target, unit(job.uom), { reject: job.qtyReject, status: job.status === "done" ? "ok" : undefined, weight: null })];
          }
          const worked = steps.every((step) => step.status === "ok");
          // ขั้นส่งต่อ: ยอดดีที่ส่งให้แผนกถัดไป (PK → WH) เทียบแผนของงาน · ยังมียอดดีค้างอยู่ที่แผนกเมื่อทำครบทุกขั้น = รอส่ง (ต้องจัดการ)
          const sent = round2(num(handover.sent));
          const waiting = round2(num(handover.waiting));
          const handoverStep = makeStep(HAND_NAME[dept], sent, target, unit(job.uom), {
            kind: "handover", weight: 0,
            status: sent + EPS >= target || (job.status === "done" && waiting <= EPS && sent > 0) ? "ok" : worked && waiting > EPS ? "wa" : sent > 0 ? "in" : "ne",
            ...(worked && waiting > EPS ? { problem: `ทำครบทุกขั้นแล้ว รอ${HAND_NAME[dept]} ${round2(waiting)} ${unit(job.uom)}`, who: `หัวหน้าแผนก ${dept}` } : {}),
          });
          steps.push(handoverStep);
          // งานพัก: ขั้นปัจจุบันติดปัญหา · GR รอยางที่คลังไม่มีให้: ขั้นแรกติดปัญหา
          const lacking = dept === "GR" ? needs.filter((entry) => entry.grJobs.some((entry2) => entry2.id === job.id) && lackOf(entry)) : [];
          const first = steps.find((step) => step.status !== "ok");
          if (first && hold) { first.status = "da"; first.problem = holdWhy ? `พักงาน: ${holdWhy}` : "พักงาน"; first.who = `หัวหน้าแผนก ${dept}`; }
          else if (first && lacking.length) { first.status = "da"; first.problem = `รอยางเส้นยาวจากคลัง SR อีก ${round2(lacking.reduce((sum, entry) => sum + entry.remaining - entry.owned - freeRods(entry.itemCode), 0))} เส้น (ในคลังไม่พอ)`; first.who = "พนักงานคลัง SR / ฝ่ายวางแผน"; }
          const summary = summarize(steps);
          return { id: job.id, jobId: job.id, itemCode: job.itemCode, name: job.name || job.itemCode, planned: target, uom: unit(job.uom), handover: { sent, received: round2(num(handover.received)), pending: round2(num(handover.pending)), waiting }, ...summary };
        });
        const flat = groups.flatMap((group) => group.steps);
        // PK: ของที่ GR / PT / BG ส่งมาแล้วรอ PK รับ = PK ต้องกดรับ
        let node = summarize(flat);
        if (dept === "PK") {
          const upstream = rows.length ? STEP_DEPTS.slice(0, 3).flatMap((from) => byDept(from)).map((job) => rules.grHandoverSummary(mini, job)) : [];
          const pending = round2(upstream.reduce((sum, row) => sum + num(row.pendingAtPk), 0));
          if (pending > EPS && node.status !== "da") node = { ...node, status: "wa", problem: `มีงานจาก GR / PT / BG ส่งมารอ PK รับ ${pending} หน่วย`, who: "หัวหน้าแผนก PK", pctEqual: Math.min(99, node.pctEqual), pctWeighted: Math.min(99, node.pctWeighted) };
        }
        return { ...node, groups };
      }

      // --- WH: รับจาก PK → ส่งมอบลูกค้า ---
      function whNode() {
        const pk = jobs.filter((job) => job.dept === "PK" && job.kind === "FG");
        if (!pk.length && !mini.fgMoves.length) return null;
        let position = [];
        try { position = rules.fgPosition(mini, order)?.products ?? []; } catch { position = []; }
        const ordered = position.reduce((sum, row) => sum + num(row.ordered), 0) || pk.reduce((sum, job) => sum + num(job.qtyPlanned), 0);
        const received = position.reduce((sum, row) => sum + num(row.received), 0);
        const delivered = position.reduce((sum, row) => sum + num(row.delivered), 0);
        const receivable = position.reduce((sum, row) => sum + num(row.receivable), 0);
        const owed = position.reduce((sum, row) => sum + num(row.owed), 0);
        const fgUnit = unit(pk[0]?.uom ?? "set");
        const recv = makeStep("รับจาก PK", received, ordered, fgUnit, receivable > EPS ? { status: "wa", problem: `PK ส่งมาแล้ว รอ WH รับเข้าคลัง ${round2(receivable)} ${fgUnit}`, who: "พนักงานคลังสินค้า WH", kind: "wh" } : { kind: "wh" });
        const give = makeStep("ส่งมอบลูกค้า", delivered, ordered, fgUnit, owed > EPS && !(receivable > EPS) ? { status: "wa", problem: `สินค้าพร้อมส่งมอบลูกค้า ${round2(owed)} ${fgUnit}`, who: "พนักงานคลังสินค้า WH", kind: "wh" } : { kind: "wh" });
        return summarize([recv, give]);
      }

      const builders = { ST: stNode, RB: rbNode, SR: srNode, QA: qaNode, GR: () => stepNode("GR"), PT: () => stepNode("PT"), BG: () => stepNode("BG"), PK: () => stepNode("PK"), WH: whNode };
      for (const dept of DEPT_ORDER) {
        let node = null;
        try { node = builders[dept](); } catch { node = null; }
        // ST SR QA WH ไม่มีเวลามาตรฐานเลย: % ถ่วง = % เท่ากัน ไม่ติดป้าย approx (ป้ายมีเฉพาะแผนกที่มีเวลามาตรฐานบางขั้น)
        if (node && (dept === "ST" || dept === "SR" || dept === "QA" || dept === "WH")) node = { ...node, pctWeighted: node.pctEqual, approx: false, missing: [] };
        depts[dept] = node ? { dept, name: DEPT_NAME[dept], involved: true, noData: false, groups: [], ...node } : { dept, name: DEPT_NAME[dept], involved: false, noData: false, status: "ne", steps: [], groups: [], now: null, pctEqual: 0, pctWeighted: 0, approx: false, missing: [], problem: "", who: "", done: 0, count: 0 };
      }
      const due = dueTag(order.whDue, now);
      return { order, id: order.id, customer: String(order.customer ?? ""), due, urgent: due.urgent, depts };
    }
    return { orders: orders.map(orderModel), now };
  }

  // ---------- การ์ดของกระดาน (B) ----------
  // หนึ่งการ์ดต่อใบ × แผนก · GR แยกการ์ดต่องาน (group) · ข้ามแผนกที่ไม่เกี่ยวข้อง และ RB ที่ไม่มีข้อมูล
  function boardCards(model, method = "eq") {
    const cards = [];
    for (const row of model.orders) {
      for (const dept of DEPT_ORDER) {
        const node = row.depts[dept];
        if (!node.involved || node.noData) continue;
        const base = { orderId: row.id, customer: row.customer, due: row.due, urgent: row.urgent, dept, deptName: DEPT_NAME[dept] };
        if (dept === "GR" && node.groups.length) {
          for (const group of node.groups) cards.push({ ...base, key: `${row.id}|GR|${group.id}`, groupId: group.id, title: group.name, status: group.status, pct: chosen(group, method), steps: group.steps, now: group.now, problem: group.problem, who: group.who, approx: method === "wt" && group.approx });
        } else {
          const only = node.groups.length === 1 ? node.groups[0] : null;
          cards.push({ ...base, key: `${row.id}|${dept}`, groupId: "", title: only ? only.name : node.groups.length > 1 ? `${node.groups.length} งาน` : node.now?.name ?? node.name, status: node.status, pct: chosen(node, method), steps: node.steps, now: node.now, problem: node.problem, who: node.who, approx: method === "wt" && node.approx });
        }
      }
    }
    return cards;
  }
  // ตัวกรองสถานะ + แผนก + งานด่วน + ค้นหา (ข้อความ) · counts: นับสถานะภายใต้ตัวกรองแผนก/ด่วน/ค้นหา และนับแผนกภายใต้ตัวกรองสถานะ/ด่วน/ค้นหา (ซ้อนกัน)
  function filterCards(cards, { status = "all", dept = "all", urgent = false, q = "" } = {}) {
    const needle = String(q ?? "").trim().toLowerCase();
    const textOf = (card) => `${card.orderId} ${card.customer} ${card.title}`.toLowerCase();
    return cards.filter((card) => (status === "all" || card.status === status) && (dept === "all" || card.dept === dept) && (!urgent || card.urgent) && (!needle || textOf(card).includes(needle)));
  }
  function cardCounts(cards, { status = "all", dept = "all", urgent = false, q = "" } = {}) {
    const byStatus = { all: 0 };
    for (const id of STATUS_ORDER) byStatus[id] = 0;
    const byDept = { all: 0 };
    for (const id of DEPT_ORDER) byDept[id] = 0;
    for (const card of filterCards(cards, { status: "all", dept, urgent, q })) { byStatus.all += 1; byStatus[card.status] += 1; }
    for (const card of filterCards(cards, { status, dept: "all", urgent, q })) { byDept.all += 1; byDept[card.dept] += 1; }
    return { status: byStatus, dept: byDept };
  }

  // ---------- ผัง (C) ----------
  // จุดที่ติดปัญหาของทุกใบ (หัวเรื่อง "ติดปัญหา N จุด ที่แผนก …") · จุด = ใบ × แผนกที่ status da
  function problemPoints(model) {
    const points = [];
    for (const row of model.orders) for (const dept of DEPT_ORDER) if (row.depts[dept].involved && !row.depts[dept].noData && row.depts[dept].status === "da") points.push({ orderId: row.id, dept });
    return { count: points.length, depts: DEPT_ORDER.filter((dept) => points.some((point) => point.dept === dept)), points };
  }
  // ตัวกรองใบของผัง: f = all | da | wa | urgent · q = เลขใบ / ลูกค้า
  function filterFlow(model, { f = "all", q = "" } = {}) {
    const needle = String(q ?? "").trim().toLowerCase();
    return model.orders.filter((row) => {
      if (needle && !`${row.id} ${row.customer}`.toLowerCase().includes(needle)) return false;
      if (f === "urgent") return row.urgent;
      if (f === "da" || f === "wa") return DEPT_ORDER.some((dept) => row.depts[dept].involved && !row.depts[dept].noData && row.depts[dept].status === f);
      return true;
    });
  }

  const api = {
    DAY, URGENT_DAYS, LIVE_ORDERS, DEPT_ORDER, DEPT_NAME, STATUS_ORDER, STATUS, RB_STAGES, STEP_DEPTS,
    access, canViewBoard, dueTag, build, boardCards, filterCards, cardCounts, problemPoints, filterFlow, chosen, weightedRatio, meanRatio, makeStep,
  };
  if (isNode) { module.exports = api; return; }
  root.MNP_FACTORY_STATUS = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
