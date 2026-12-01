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
// โหลดหลัง modules/production-schedule.js (ใช้ตอนวาด)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeEngine = isNode ? require("./production-schedule.js") : null;
  const engine = () => nodeEngine ?? root.MNP_PRODUCTION_SCHEDULE;
  // ข้อความของรหัสผิดพลาด (modules/gantt-data.js เป็นที่เดียว) · หน้านี้ใช้ก่อนส่งให้ฐานข้อมูลด้วย (ตรวจล็อก / เหตุผล) ข้อความจึงตรงกัน
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeData = isNode ? require("./gantt-data.js") : null;
  const messageOf = (code) => (nodeData ?? root.MNP_GANTT_DATA)?.errorText?.(code) ?? "ทำรายการนี้ไม่ได้";

  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  const BANGKOK_OFFSET = 7 * HOUR;
  const MAX_RANGE_DAYS = 370; // ช่วงที่วาดไม่เกินนี้นับจากวันเริ่มช่วง (ที่เกินถูกตัดที่ขอบ)
  const PAD_DAYS = 2; // เผื่อก่อนวันนี้และหลังงานสุดท้าย
  const MIN_BAR_PX = 6; // งานสั้นต้องยังแตะได้
  const OPEN_ALL_LIMIT = 150; // แถวลูกรวมเกินนี้ = กลุ่มที่ไม่ใช่กลุ่มแรกเริ่มต้นพับ
  const ZOOMS = Object.freeze({ day: Object.freeze({ id: "day", label: "วัน", dayPx: 36 }), week: Object.freeze({ id: "week", label: "สัปดาห์", dayPx: 11 }) });
  const VIEWS = Object.freeze([{ id: "dept", label: "ตามแผนก" }, { id: "order", label: "ตามใบสั่งผลิต" }, { id: "history", label: "ประวัติการแก้" }]);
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
  const isNoAccess = (stage) => stage?.source === "fallback" && stage.reason === "no-access";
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
    return { left, width: Math.max(MIN_BAR_PX, right - left) };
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

  // ---------- ตัวกรอง (อ่านจาก URL) ----------
  const canonicalStates = (set) => STATES.filter((id) => set.has(id));
  const sameList = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
  // get(name) = ค่าพารามิเตอร์ของ URL (URLSearchParams.get) · options.dept = แผนกตั้งต้น (โมดูลแผนก) · raw = ค่าที่อยู่ใน URL จริง (ใช้สร้างลิงก์ที่คงตัวกรองอื่นไว้)
  function readFilters(get, options = {}) {
    const depts = engine().STAGE_DEPTS;
    const view = get("gv") === "order" ? "order" : get("gv") === "history" ? "history" : "dept";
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
    return { view, zoom, dept, defaultDept, states, q, shown, raw: { gv: view === "dept" ? null : view, gz: zoom === "week" ? "week" : null, gd: gd === "all" || depts.includes(gd) ? gd : null, st: sameList(canonicalStates(states), DEFAULT_STATES) ? null : st, q: q || null, gn: shown > HISTORY_PAGE ? String(shown) : null } };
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
  // ที่มาของเวลา (บรรทัดเดียว)
  function sourceText(stage, fallbackDays) {
    if (stage.source === "standard") return "คำนวณจากเวลามาตรฐาน";
    if (stage.source === "fallback") {
      const days = fallbackDays?.[stage.dept] ?? FALLBACK_DAYS_DEFAULT;
      if (isNoAccess(stage)) return `${ESTIMATE_NOTE} ${days} วันทำการ — ${REASON_TEXT["no-access"]} ${NO_ACCESS_TAIL}`;
      return `${FALLBACK_NOTE} — ใช้ ${days} วันทำการตามค่าตั้งต้น${REASON_TEXT[stage.reason] ? ` (${REASON_TEXT[stage.reason]})` : ""}`;
    }
    return "กำหนดเป็นจำนวนวันคงที่ของแผนก";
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
      restStart: rest?.restStart ?? null, restEnd: rest?.restEnd ?? null, dueAt: null,
    };
  }
  const stageRow = (stage) => ({
    kind: "stage", id: stage.id, orderId: stage.orderId, dept: stage.dept, stages: [stage], count: 1, start: stage.plannedStart, finish: stage.plannedFinish,
    state: stage.state, progress: num(stage.progress), source: stage.source, hold: stage.hold, actualStart: stage.actualStart, actualFinish: stage.actualFinish,
    restStart: stage.restStart ?? null, restEnd: stage.restEnd ?? null, dueAt: stage.dueAt,
  });

  // ค้นหา: เลขใบ ลูกค้า รหัสสินค้า ชื่อสินค้า (ตัวพิมพ์เล็กใหญ่ไม่ต่างกัน · includes ธรรมดา ไม่ตัดคำไทย)
  const searchText = (stage, order, itemName) => [order?.no, order?.customer, stage.itemCode, itemName].filter(Boolean).join(" ").toLowerCase();
  const matchesQuery = (stage, order, itemName, q) => !q || searchText(stage, order, itemName).includes(String(q).toLowerCase());

  // สร้างโมเดลของมุมมอง: คืน { view, groups, counts, rows }
  //   groups[] = { id, kind: "dept" | "order", label, rows[], count, order? (มุมมองใบ) }
  //   counts = จำนวนแถวลูกต่อสถานะ (หลังค้นหา + แผนก ก่อนกรองสถานะ) · rows = จำนวนแถวลูกที่แสดงทั้งหมด
  function buildModel({ result, items = [], labels = {}, filters }) {
    const itemNames = new Map(arrayOf(items).filter((item) => item?.code).map((item) => [item.code, String(item.name ?? "")]));
    const orderById = new Map(arrayOf(result?.orders).map((order) => [order.id, order]));
    const stageById = new Map(arrayOf(result?.stages).map((stage) => [stage.id, stage]));
    const depts = stageDepts();
    const base = arrayOf(result?.stages).filter((stage) => (!filters.dept || stage.dept === filters.dept) && matchesQuery(stage, orderById.get(stage.orderId), itemNames.get(stage.itemCode) ?? "", filters.q));
    const baseIds = new Set(base.map((stage) => stage.id));
    const counts = Object.fromEntries(STATES.map((id) => [id, 0]));
    const groups = [];
    const wanted = (row) => filters.states.has(row.state);
    if (filters.view === "order") {
      for (const order of arrayOf(result?.orders)) {
        const mine = arrayOf(order.stageIds).map((id) => stageById.get(id)).filter((stage) => stage && baseIds.has(stage.id));
        const rows = depts.map((dept) => [dept, mine.filter((stage) => stage.dept === dept)]).filter(([, list]) => list.length).map(([dept, list]) => aggregateStages(list, dept, order));
        for (const row of rows) counts[row.state] += 1;
        const shown = rows.filter(wanted);
        if (!shown.length) continue;
        const own = arrayOf(order.stageIds).map((id) => stageById.get(id)).filter(Boolean);
        groups.push({ id: `order:${order.id}`, kind: "order", label: [order.no, order.customer].filter(Boolean).join(" · "), rows: shown, count: shown.length, order, state: worstState(own.map((stage) => stage.state)) });
      }
    } else {
      for (const dept of depts) {
        const ids = arrayOf(result?.byDept?.[dept]);
        const rows = ids.filter((id) => baseIds.has(id)).map((id) => stageRow(stageById.get(id)));
        for (const row of rows) counts[row.state] += 1;
        const shown = rows.filter(wanted);
        if (!shown.length) continue;
        groups.push({ id: `dept:${dept}`, kind: "dept", label: labels.dept?.[dept] ?? dept, rows: shown, count: shown.length, dept });
      }
    }
    // จำนวนงานที่รอทำของแต่ละแผนก (ไม่รวมงานที่เริ่มแล้ว) ให้รายละเอียดบอก "ลำดับที่รอทำ n จาก N"
    const queueSize = {};
    for (const [dept, ids] of Object.entries(result?.queues ?? {})) if (Array.isArray(ids)) queueSize[dept] = ids.length;
    return { view: filters.view, groups, counts, rows: groups.reduce((sum, group) => sum + group.rows.length, 0), orderById, itemNames, stageById, queueSize };
  }

  // กลุ่มที่เปิดตั้งต้น (Set ของ id): แถวลูกรวมไม่เกิน OPEN_ALL_LIMIT = เปิดทุกกลุ่ม · เกินนั้น = กลุ่มแรก (โมดูลแผนก: กลุ่มของแผนกตัวเองก่อน)
  function defaultOpen(model, options = {}) {
    if (model.rows <= OPEN_ALL_LIMIT) return new Set(model.groups.map((group) => group.id));
    const own = options.dept ? model.groups.find((group) => group.dept === options.dept) : null;
    const first = own ?? model.groups[0];
    return new Set(first ? [first.id] : []);
  }

  // ---------- ชื่อแถวและข้อความรายละเอียด ----------
  // main = บรรทัดบน (รหัสสินค้า · แถวรวมของแผนก = ชื่อแผนก) · sub = บรรทัดล่างของแถวงาน (เลขใบ · ลูกค้า) · จอแคบตัดบรรทัดล่างก่อน รหัสสินค้ายังอ่านได้
  // ช่วงสังเคราะห์ (SR / QA / WH ไม่มีรหัสสินค้า): บรรทัดบน = เลขใบ · บรรทัดล่าง = ชื่อช่วง · ลูกค้า (หัวกลุ่มบอกแผนกอยู่แล้ว)
  function rowLabelParts(row, model, labels) {
    if (row.kind === "agg") return { main: `${labels.dept?.[row.dept] ?? row.dept}${row.count > 1 ? ` (${row.count})` : ""}`, sub: "" };
    const order = model.orderById.get(row.orderId);
    const stage = row.stages[0];
    if (stage.synthetic) return { main: String(order?.no ?? row.orderId ?? ""), sub: [stage.name, order?.customer].filter(Boolean).join(" · ") };
    return { main: String(stage.itemCode || stage.name || ""), sub: [order?.no, order?.customer].filter(Boolean).join(" · ") };
  }
  function rowLabel(row, model, labels) {
    const { main, sub } = rowLabelParts(row, model, labels);
    return (row.stages?.[0]?.synthetic ? [main, sub] : [sub, main]).filter(Boolean).join(" · ");
  }
  function rowTitle(row, model, labels) {
    const order = model.orderById.get(row.orderId);
    if (row.kind === "agg") return `${labels.dept?.[row.dept] ?? row.dept} · ${row.count} งาน`;
    const stage = row.stages[0];
    const name = model.itemNames.get(stage.itemCode) ?? "";
    return [order?.no, order?.customer, [stage.itemCode, name].filter(Boolean).join(" ") || stage.name].filter(Boolean).join(" · ");
  }
  // ชื่อที่ screen reader อ่านของแท่ง: ใบ สินค้า แผนก วันที่ สถานะ
  function barName(row, model, labels) {
    const order = model.orderById.get(row.orderId);
    const stage = row.stages[0];
    const what = row.kind === "agg" ? `${labels.dept?.[row.dept] ?? row.dept}` : [stage.itemCode || stage.name, labels.dept?.[row.dept] ?? row.dept].join(" ");
    const state = row.kind === "agg" ? stateWords({ state: row.state, progress: row.progress, hold: row.hold }, order) : stateWords(stage, order);
    const note = estimateNote(row);
    return `${order?.no ?? ""} ${what} ${fmtShort(row.start)} ถึง ${fmtShort(row.finish)} ${state}${note ? ` ${note}` : ""}`.replace(/\s+/g, " ").trim();
  }
  function barTitle(row, model, labels) {
    const note = estimateNote(row);
    return `${rowTitle(row, model, labels)} · ${fmtDate(row.start)} – ${fmtDate(row.finish)}${note ? ` · ${note}` : ""}`;
  }
  // หมายเหตุสั้นของแท่งที่ใช้ค่าตั้งต้น: "ยังไม่มีเวลามาตรฐาน" · ถ้าทุกงานที่ใช้ค่าตั้งต้นเป็นเพราะอ่านเวลามาตรฐานไม่ได้ (no-access) = "ประมาณจากค่าตั้งต้น" · ไม่ใช้ค่าตั้งต้น = ""
  function estimateNote(row) {
    if (row.source !== "fallback") return "";
    const fallbacks = arrayOf(row.stages).filter((stage) => stage?.source === "fallback");
    return fallbacks.length && fallbacks.every(isNoAccess) ? ESTIMATE_NOTE : FALLBACK_NOTE;
  }

  // รายละเอียดที่แสดงใน popup: { title, subtitle, lines: [[ป้าย, ข้อความ]], tone }
  // extra = { editing } (เฟส 2: ผู้ที่แก้คิวของแผนกนี้ได้)
  function popupModel(row, model, labels, uoms, fallbackDays, extra = {}) {
    const order = model.orderById.get(row.orderId) ?? {};
    const deptLabel = labels.dept?.[row.dept] ?? row.dept ?? "";
    const title = [order.no, order.customer].filter(Boolean).join(" · ");
    if (row.kind === "order") {
      const lines = [
        ["แผน", `${fmtDateTime(row.start)} – ${fmtDateTime(row.finish)}`],
        ["กำหนดส่งเข้าคลัง", fmtDate(order.whDue)],
        ["สถานะ", order.late ? `ช้ากว่ากำหนดส่งเข้าคลัง ${Math.max(0, num(order.daysLate))} วัน` : order.status === "completed" ? "ปิดใบแล้ว" : `ทันกำหนด · ทำแล้ว ${Math.round(num(order.progress) * 100)}%`],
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
    if (row.kind === "agg") {
      lines.push(["งานในแผนก", `${row.count} งาน`]);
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
    if (row.actualStart !== null || row.actualFinish !== null) lines.push(["ทำจริง", `เริ่ม ${fmtDateTime(row.actualStart)}${row.actualFinish !== null ? ` · เสร็จ ${fmtDateTime(row.actualFinish)}` : ""}`]);
    if (Number.isFinite(row.restStart)) lines.push(["พักยาง", `${Math.max(1, Math.round((row.restEnd - row.restStart) / DAY))} วัน`]);
    if (row.kind === "stage" && Number.isFinite(row.dueAt)) lines.push(["กำหนดเสร็จของแผนก", fmtDate(row.dueAt)]);
    lines.push(["กำหนดส่งเข้าคลัง", fmtDate(order.whDue)]);
    const state = row.kind === "agg" ? stateWords({ state: row.state, progress: row.progress, hold: row.hold }, order) : stateWords(stage, order);
    lines.push(["สถานะ", state]);
    if (row.kind === "agg") {
      const fallbacks = row.stages.filter((item) => item.source === "fallback");
      const unreadable = fallbacks.filter(isNoAccess).length;
      const missing = fallbacks.length - unreadable;
      const parts = [];
      if (missing > 0) parts.push(`${missing} งานจาก ${row.count} ${FALLBACK_NOTE} — ใช้ค่าตั้งต้น`);
      if (unreadable > 0) parts.push(`${unreadable} งานจาก ${row.count} ${ESTIMATE_NOTE} — ${REASON_TEXT["no-access"]} ${NO_ACCESS_TAIL}`);
      lines.push(["เวลาแผน", parts.length ? parts.join(" · ") : sourceText(stage, fallbackDays)]);
    } else {
      lines.push(["เวลาแผน", sourceText(stage, fallbackDays)]);
    }
    if (row.kind === "stage" && !stage.synthetic) lines.push(...queueLines(stage, model, extra));
    const name = row.kind === "stage" ? (stage.synthetic ? stage.name : [stage.itemCode, model.itemNames.get(stage.itemCode)].filter(Boolean).join(" ")) : "";
    return { title, subtitle: name, lines, tone: row.state };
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
  // actionsHtml = ส่วนแก้แผน (editPanelHtml · สร้างจากค่าที่ผ่าน esc แล้ว) ต่อท้ายรายละเอียด
  const popupHtml = (view, actionsHtml = "") => `<div class="gantt-popup-head"><div><strong>${esc(view.title)}</strong>${view.subtitle ? `<span class="gantt-popup-sub">${esc(view.subtitle)}</span>` : ""}</div><button type="button" class="gantt-popup-close" data-gantt-close aria-label="ปิดรายละเอียด">×</button></div><dl class="gantt-popup-list">${view.lines.map(([label, text]) => `<div><dt>${esc(label)}</dt><dd>${esc(text)}</dd></div>`).join("")}</dl>${actionsHtml}`;

  // ---------- ข้อมูลเข้าเครื่องคำนวณ ----------
  // plan = { plans, queues } ของ app_gantt_plan (หรือแค่ plans) · rbRates = app_gantt_rb_rates() (เฟส 2 · null = แบบเฟส 1)
  function engineInput({ data, rules, now, holidays, recipes = null, standards = null, plan = null, rbRates = null }) {
    const stepDepts = rules?.STEP_DEPTS ?? STEP_DEPTS_DEFAULT;
    const configs = stepDepts.map((dept) => (typeof rules?.grConfig === "function" ? rules.grConfig(data, dept) : { dept, steps: [], targets: [] }));
    return {
      now, orders: arrayOf(data?.orders), jobs: arrayOf(data?.jobs), holidays, grConfig: configs, grPlans: arrayOf(data?.grPlans), grRecords: arrayOf(data?.grRecords),
      grHandovers: arrayOf(data?.grHandovers), items: arrayOf(data?.items), boms: arrayOf(data?.boms), compounds: arrayOf(data?.compounds), recipes, standards, plan, rbRates,
    };
  }

  // ---------- เฟส 2: สิทธิ์แก้ · คิว · แผนที่เสนอ · ผลกระทบ · ประวัติ (ส่วนล้าง ไม่แตะ DOM) ----------
  // แผนกที่บัญชีนี้แก้คิวได้: ฐานข้อมูลบอก (rights) และกติกาฝั่งหน้าเว็บต้องตรงกัน (ฝ่ายวางแผน = canPlanOrders · ผู้จัดการแผนก = isDeptHead ของแผนกนั้น) · ไม่ตรง = ไม่แสดงปุ่ม
  //   และฐานข้อมูลต้องส่งคิวที่รอทำของแผนกนั้น (queues) มาด้วย: p_order สร้างจากคิวนั้นเท่านั้น
  function editRights(planData, user, helpers) {
    if (!planData?.rights || !user || !helpers) return { pp: false, depts: [] };
    const pp = planData.rights.pp === true && typeof helpers.canPlanOrders === "function" && helpers.canPlanOrders(user) === true;
    const granted = arrayOf(planData.rights.depts);
    const depts = queueDepts().filter((dept) => granted.includes(dept) && Array.isArray(planData.queues?.[dept]) && (pp || (typeof helpers.isDeptHead === "function" && helpers.isDeptHead(user, dept) === true)));
    return { pp, depts };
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
  // ปุ่มเลื่อนของแถว: show = แสดงปุ่ม (งานที่ยังไม่เริ่มในแผนกที่แก้ได้ · ผู้จัดการแผนกไม่ได้ปุ่มของงานที่ฝ่ายวางแผนล็อก) · up / down = กดได้
  function moveState(edit, stage) {
    const none = { show: false, up: false, down: false };
    if (!edit || !stage || stage.synthetic || !stage.movable || !edit.depts.includes(stage.dept)) return none;
    if (stage.locked && !edit.pp) return none;
    const queue = edit.queue(stage.dept);
    const index = queue.order.indexOf(stage.jobId);
    if (index < 0) return none;
    const range = groupRange(queue, stage.jobId);
    const allowed = (to) => edit.pp || !lockViolation(queue, moveOrder(queue.order, stage.jobId, to));
    return { show: true, up: index > range.first && allowed(index - 1), down: index < range.last && allowed(index + 1) };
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
    if (kind === "move") {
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
    const rows = proposePlan(plans, dept, order, jobId, patch);
    const base = input?.plan;
    const queues = base && typeof base === "object" && !Array.isArray(base) && base.queues ? { ...base.queues, [dept]: order } : null;
    const after = engine().buildSchedule({ ...input, plan: queues ? { plans: rows, queues } : rows });
    return { dept, jobId, kind, value, order, patch, after, impact: engine().compareSchedules(result, after), from: from + 1, to: order.indexOf(jobId) + 1 };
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
    else title = proposal.value ? `ล็อกตำแหน่งของ ${job} ในคิว ${dept}` : `ปลดล็อกตำแหน่งของ ${job} ในคิว ${dept}`;
    const lines = proposal.impact.slice(0, max).map((row) => {
      const target = model.orderById.get(row.orderId);
      const name = [target?.no ?? row.orderId, target?.customer].filter(Boolean).join(" · ");
      const later = row.daysLater > 0 ? `เสร็จช้าลง ${row.daysLater} วัน` : "เสร็จช้าลง";
      return `${name}: ${later}${row.becomesLate ? ` · เลยกำหนดส่งเข้าคลัง ${row.lateDays} วัน` : ""}`;
    });
    if (proposal.impact.length > max) lines.push(`และอีก ${proposal.impact.length - max} ใบ`);
    return { title, impact: lines.length ? lines : ["ไม่มีใบไหนเสร็จช้าลง"], worse: proposal.impact.length > 0 };
  }

  // ประวัติการแก้: รวมแถวของการบันทึกครั้งเดียวกัน (เวลา ผู้แก้ แผนก เหตุผลเดียวกัน) เป็นรายการเดียว · ล่าสุดก่อน · กรองแผนก + ค้นหา (ใบ งาน รหัสสินค้า ผู้แก้ เหตุผล)
  function changeText(change) {
    if (change.field === "order") return `${QUEUE_LABEL} ${change.from ?? "ยังไม่จัด"} → ${change.to ?? "-"}`;
    if (change.field === "start_not_before") return `เริ่มได้ไม่ก่อน ${dateText(change.from)} → ${dateText(change.to)}`;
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
    const hits = entries.filter((entry) => !query || [entry.by, entry.reason, ...entry.changes.flatMap((row) => [row.orderId, row.jobId, row.itemCode])].join(" ").toLowerCase().includes(query))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    return { entries: hits.slice(0, shown), total: hits.length, more: hits.length > shown };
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
  // ส่วนแก้แผนในรายละเอียดของงาน (ผู้ที่แก้คิวของแผนกนี้ได้ · งานที่ยังไม่เริ่ม): ย้ายไปลำดับที่ · เริ่มได้ไม่ก่อน · งานด่วน / ล็อกตำแหน่ง (ฝ่ายวางแผนเท่านั้น)
  // ไม่ใช้ id (popup ของหลายแท่งอยู่ใน DOM พร้อมกัน): label ครอบช่องเอง · ทุกค่าผ่าน esc
  function editPanelHtml(stage, edit, now) {
    if (!edit || !stage || stage.synthetic || !stage.movable || !edit.depts.includes(stage.dept)) return "";
    const id = esc(stage.jobId);
    if (stage.locked && !edit.pp) return `<div class="gantt-edit"><p class="gantt-edit-note">${icon("lock")} ฝ่ายวางแผนล็อกตำแหน่งงานนี้ไว้ ผู้จัดการแผนกย้ายหรือเปลี่ยนวันเริ่มไม่ได้</p></div>`;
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
    if (edit.pp) {
      const toggle = (act, label, on, glyph) => `<button type="button" class="btn rf-btn secondary gantt-toggle-btn" data-gantt-act="${act}" data-id="${id}" aria-pressed="${on ? "true" : "false"}">${glyph}${esc(label)}</button>`;
      rows.push(`<div class="gantt-edit-row">${toggle("urgent", "งานด่วน", stage.urgent, icon("flag"))}${toggle("locked", "ล็อกตำแหน่ง", stage.locked, icon("lock"))}</div>`);
    }
    return `<div class="gantt-edit" role="group" aria-label="แก้แผนของงานนี้">${rows.join("")}</div>`;
  }
  // หน้าต่างยืนยัน (data-popup เต็มจอ · จอแคบ = แผ่นล่าง): สิ่งที่จะเปลี่ยน · ผลกระทบ · เหตุผล (จำเป็น) · ยืนยัน / ยกเลิก · ไม่มี name ในช่อง (ไม่นับเป็นฟอร์มที่ค้างของหน้า BOM)
  function confirmHtml(text) {
    return `<div class="gantt-confirm-panel"><h2 class="gantt-confirm-title" data-gantt-confirm-title>${esc(text.title)}</h2>
      <div class="gantt-impact${text.worse ? " is-worse" : ""}"><p class="gantt-impact-head">ผลต่อใบสั่งผลิต</p><ul>${text.impact.map((line) => `<li>${esc(line)}</li>`).join("")}</ul></div>
      <label class="gantt-edit-field gantt-reason"><span>เหตุผล (จำเป็น)</span><textarea class="input" rows="2" maxlength="500" data-gantt-reason aria-describedby="gantt-confirm-error"></textarea></label>
      <p class="gantt-confirm-error" id="gantt-confirm-error" role="alert" hidden></p>
      <div class="gantt-confirm-actions"><button type="button" class="btn rf-btn secondary" data-gantt-cancel>ยกเลิก</button><button type="button" class="btn rf-btn" data-gantt-confirm>ยืนยัน</button></div></div>`;
  }
  // มุมมองประวัติการแก้
  function historyHtml(history, labels, filters, urlFor) {
    if (!history.total) return `<p class="gantt-empty" role="status">${filters.q || filters.dept ? "ไม่มีการแก้แผนที่ตรงกับตัวกรอง" : "ยังไม่มีการแก้แผน"}</p>`;
    const item = (entry) => {
      const lines = entry.changes.slice(0, 6).map((row) => `<li><span class="gantt-hist-job">${esc([row.orderId, row.itemCode || row.jobId].filter(Boolean).join(" · "))}</span> ${esc(changeText(row))}</li>`);
      if (entry.changes.length > 6) lines.push(`<li class="gantt-hist-more">และอีก ${entry.changes.length - 6} งาน</li>`);
      const meta = [fmtDateTime(entry.at), entry.by, filters.dept ? "" : labels.dept?.[entry.dept] ?? entry.dept].filter(Boolean).join(" · ");
      return `<li class="gantt-hist-item"><ul class="gantt-hist-changes">${lines.join("")}</ul><p class="gantt-hist-reason">${esc(entry.reason)}</p><p class="gantt-hist-meta">${esc(meta)}</p></li>`;
    };
    const more = history.more ? `<button type="button" class="btn rf-btn secondary gantt-hist-next" data-gantt-go="${esc(urlFor({ gn: String(Math.min(HISTORY_MAX, filters.shown + HISTORY_PAGE)) }))}">แสดงเพิ่ม (${history.total - history.entries.length})</button>` : "";
    return `<ol class="gantt-history" aria-label="ประวัติการแก้แผน ล่าสุดก่อน">${history.entries.map(item).join("")}</ol>${more}`;
  }
  const stateClass = (row) => `is-${row.state}${row.source === "fallback" ? " is-fallback" : ""}${row.hold ? " is-hold" : ""}`;
  const barItem = (row, geometry, model, labels, kind) => {
    const fill = row.progress > 0 && row.state !== "todo" && kind !== "order" ? `<span class="gantt-fill" style="width:${Math.round(Math.min(1, row.progress) * 100)}%"></span>` : "";
    const name = kind === "order" ? `${model.orderById.get(row.orderId)?.no ?? ""} ทั้งใบ ${fmtShort(row.start)} ถึง ${fmtShort(row.finish)}` : barName(row, model, labels);
    const title = kind === "order" ? `${rowTitle({ ...row, kind: "stage", stages: [row.stages[0]] }, model, labels)} · ${fmtDate(row.start)} – ${fmtDate(row.finish)}` : barTitle(row, model, labels);
    const dataAttrs = kind === "order" ? `data-gantt-bar="order" data-id="${esc(row.orderId)}"` : kind === "agg" ? `data-gantt-bar="agg" data-id="${esc(row.orderId)}" data-dept="${esc(row.dept)}"` : `data-gantt-bar="stage" data-id="${esc(row.id)}"`;
    return `<span class="gantt-bar-wrap" style="left:${px(geometry.left)};width:${px(geometry.width)}"><button type="button" class="gantt-bar ${kind === "order" ? `is-span ${stateClass({ ...row, source: "standard", hold: false })}` : stateClass(row)}" ${dataAttrs} aria-expanded="false" aria-haspopup="dialog" aria-label="${esc(name)}" title="${esc(title)}">${fill}</button></span>`;
  };
  function trackHtml(row, layout, model, labels) {
    const { range, dayPx } = layout;
    const geometry = barGeometry(row.start, row.finish, range, dayPx);
    if (!geometry) return "";
    let html = "";
    if (Number.isFinite(row.restStart) && Number.isFinite(row.restEnd)) {
      const rest = barGeometry(row.restStart, row.restEnd, range, dayPx);
      if (rest) html += `<span class="gantt-rest" style="left:${px(rest.left)};width:${px(rest.width)}" title="พักยาง ${Math.max(1, Math.round((row.restEnd - row.restStart) / DAY))} วัน"></span>`;
    }
    if (row.actualStart !== null && Number.isFinite(row.actualStart)) {
      const actual = barGeometry(row.actualStart, row.actualFinish ?? layout.now, range, dayPx);
      if (actual) html += `<span class="gantt-actual" style="left:${px(actual.left)};width:${px(actual.width)}" title="ทำจริง ${esc(fmtDate(row.actualStart))}${row.actualFinish !== null ? ` – ${esc(fmtDate(row.actualFinish))}` : ""}"></span>`;
    }
    if (row.kind === "stage" && Number.isFinite(row.dueAt)) {
      const due = xOf(engine().endOfBangkokDay(row.dueAt), range, dayPx);
      if (due >= 0 && due <= chartWidth(range, dayPx)) html += `<span class="gantt-due" style="left:${px(due)}" title="กำหนดเสร็จของแผนก ${esc(fmtDate(row.dueAt))}"></span>`;
    }
    return html + barItem(row, geometry, model, labels, row.kind);
  }
  // edit (เฟส 2 · มุมมองตามแผนก): { pp, depts, plans, queue(dept) } ของผู้ที่แก้คิวได้ · null = อ่านอย่างเดียว
  function rowsHtml(model, layout, labels, isOpen, edit = null) {
    const out = [];
    for (const group of model.groups) {
      const open = isOpen(group.id);
      let head = "";
      if (group.kind === "order") {
        const order = group.order;
        const geometry = barGeometry(order.start, order.finish, layout.range, layout.dayPx);
        const orderRow = { orderId: order.id, start: order.start, finish: order.finish, state: group.state, progress: order.progress, source: "standard", hold: false, stages: [{ itemCode: "", name: "" }] };
        let marks = "";
        if (Number.isFinite(order.whDue)) {
          const x = xOf(engine().endOfBangkokDay(order.whDue), layout.range, layout.dayPx);
          if (x >= 0 && x <= chartWidth(layout.range, layout.dayPx)) marks = `<span class="gantt-whdue" style="left:${px(x)}" role="img" aria-label="กำหนดส่งเข้าคลัง ${esc(fmtDate(order.whDue))}" title="กำหนดส่งเข้าคลัง ${esc(fmtDate(order.whDue))}">◆</span>`;
        }
        head = `${geometry ? barItem(orderRow, geometry, model, labels, "order") : ""}${marks}`;
      }
      out.push(`<div class="gantt-row is-group"><div class="gantt-label"><button type="button" class="gantt-toggle" data-gantt-group="${esc(group.id)}" aria-expanded="${open ? "true" : "false"}" title="${esc(group.label)}"><span class="gantt-caret" aria-hidden="true"></span><span class="gantt-label-text">${esc(group.label)}</span><span class="gantt-n">${group.count}</span></button></div><div class="gantt-track">${head}</div></div>`);
      if (!open) continue;
      for (const row of group.rows) {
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
        out.push(`<div class="gantt-row${two ? " is-two" : ""}${moves.show ? " has-move" : ""}"${dragAttrs}><div class="gantt-label${two ? " is-two" : ""}${side ? " has-side" : ""}" title="${esc(rowTitle(row, model, labels))}">${text}</div><div class="gantt-track">${trackHtml(row, layout, model, labels)}</div></div>`);
      }
    }
    return out.join("");
  }
  function headHtml(layout) {
    const { months, cells } = headerCells(layout.range, layout.zoom, layout.holidays);
    return `<div class="gantt-head" aria-hidden="true"><div class="gantt-corner"></div><div class="gantt-axis"><div class="gantt-months">${months.map((cell) => `<span class="gantt-month" style="left:${px(cell.left)};width:${px(cell.width)}">${esc(cell.label)}</span>`).join("")}</div><div class="gantt-days">${cells.map((cell) => `<span class="gantt-day${cell.off ? ` is-${cell.off}` : ""}" style="left:${px(cell.left)};width:${px(cell.width)}">${esc(cell.label)}</span>`).join("")}</div></div></div>`;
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
  function toolbarHtml(filters, counts, urlFor, labels, options = {}) {
    const group = (name, items) => `<div class="gantt-group" role="group" aria-label="${esc(name)}">${items.join("")}</div>`;
    const seg = (label, active, href) => `<button type="button" class="filter${active ? " active" : ""}" aria-pressed="${active}" data-gantt-go="${esc(href)}">${esc(label)}</button>`;
    const history = filters.view === "history";
    const shownViews = VIEWS.filter((view) => view.id !== "history" || options.history || history);
    const views = group("มุมมอง", shownViews.map((view) => seg(view.label, filters.view === view.id, urlFor({ gv: view.id === "dept" ? null : view.id, gn: null }))));
    const zooms = group("ซูม", Object.values(ZOOMS).map((zoom) => seg(zoom.label, filters.zoom === zoom.id, urlFor({ gz: zoom.id === "week" ? "week" : null }))));
    const depts = history ? queueDepts() : engine().STAGE_DEPTS;
    const deptSelect = `<label class="gantt-field"><span class="sr-only">แผนก</span><select class="select" data-gantt-dept aria-label="แผนก"><option value=""${filters.dept === "" ? " selected" : ""}>ทุกแผนก</option>${depts.map((dept) => `<option value="${esc(dept)}"${filters.dept === dept ? " selected" : ""}>${esc(labels.dept?.[dept] ?? dept)}</option>`).join("")}</select></label>`;
    const what = history ? "ค้นหาใบ งาน ผู้แก้ หรือเหตุผล" : "ค้นหาใบสั่งผลิต ลูกค้า หรือสินค้า";
    const search = `<form class="gantt-search" data-gantt-search role="search" novalidate><label class="sr-only" for="gantt-q">${what}</label><input class="input" id="gantt-q" type="search" value="${esc(filters.q)}" placeholder="${history ? "ค้นหาใบ งาน ผู้แก้ เหตุผล" : "ค้นหาใบ ลูกค้า สินค้า"}" autocomplete="off" /><button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;
    if (history) return `<div class="gantt-toolbar">${views}${search}${deptSelect}</div>`;
    const chips = group("สถานะ", STATES.map((id) => `<button type="button" class="filter gantt-chip is-${id}${filters.states.has(id) ? " active" : ""}" aria-pressed="${filters.states.has(id)}" data-gantt-go="${esc(urlFor({ st: toggleStateParam(filters.states, id) }))}"><i class="gantt-dot" aria-hidden="true"></i>${esc(STATE_LABEL[id])} <span class="gantt-count">${counts[id]}</span></button>`));
    return `<div class="gantt-toolbar">${views}${zooms}<button type="button" class="btn rf-btn secondary" data-gantt-today title="เลื่อนไปที่วันนี้">วันนี้</button>${search}${deptSelect}${chips}</div>`;
  }

  // ---------- สถานะของหน้า (อยู่ได้ข้ามการวาดใหม่ของเส้นทางเดียวกัน) ----------
  const memory = { key: "", at: 0, anchorMs: null, top: 0, groups: new Map() };
  const MEMORY_TTL = 30 * 60000;
  function recall(key, now) {
    if (memory.key !== key || now - memory.at > MEMORY_TTL) { memory.key = key; memory.anchorMs = null; memory.top = 0; memory.groups = new Map(); }
    memory.at = now;
    return memory;
  }

  // ---------- ข้อมูลที่โหลดทีหลัง (วันหยุด · เวลามาตรฐานของ RB) ----------
  function routeKeyNow() { try { return typeof currentRoute === "function" ? currentRoute().path : ""; } catch { return ""; } }
  function repaintIfStill(key) {
    try {
      if (typeof renderRoute !== "function" || routeKeyNow() !== key) return;
      if (typeof document !== "undefined" && document.querySelector?.("[data-gantt-ui] [data-popup]:not([hidden])")) return; // กำลังดูรายละเอียดอยู่ ไม่วาดทับ
      renderRoute();
    } catch { /* ออกจากหน้าแล้ว */ }
  }
  // วันหยุด: โหลดครั้งเดียว (ตัวโหลดจำไว้) · วาดใหม่เมื่อโหลดแล้วได้วันหยุดที่ต่างจากที่ใช้ตอนวาด
  function holidaysNow(routeKey) {
    const W = root.MNP_WORKING_TIME;
    if (!W?.holidays) return new Set();
    const used = W.holidays();
    const usedSize = used.size;
    if (typeof W.loadHolidays === "function") {
      const client = typeof sb !== "undefined" ? sb : null;
      Promise.resolve(W.loadHolidays(client)).then((set) => { if ((set?.size ?? 0) !== usedSize) repaintIfStill(routeKey); }, () => {});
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

  // ---------- หน้า ----------
  // ctx = { data, rules, now, params, ui?, pageUrl, user?, helpers? } · options = { dept?, pageUrl? } · คืน { html, bind(node) }
  // user / helpers (ctx ของ BOM) ใช้ตัดสินว่าแสดงปุ่มแก้หรือไม่ · ไม่มี = อ่านอย่างเดียว
  function render(ctx, options = {}) {
    const data = ctx.data ?? {};
    const rules = ctx.rules ?? root.MNP_BOM_RULES ?? {};
    const params = ctx.params ?? new URLSearchParams();
    const now = Number.isFinite(ctx.now) ? ctx.now : Date.now();
    const routeKey = routeKeyNow();
    const pageUrl = options.pageUrl ?? ctx.pageUrl ?? ((extra) => `#/${routeKey}?${new URLSearchParams(Object.entries(extra).filter(([, value]) => value)).toString()}`);
    const filters = readFilters((name) => params.get(name), options);
    const holidays = holidaysNow(routeKey);
    const planInfo = planInputs(routeKey);
    // เวลามาตรฐาน RB: นาทีต่อ kg จากฐานข้อมูล (ทุกคน) · RPC ยังไม่มี / อ่านไม่ได้ = ทางเดิมของเฟส 1 (สูตร + เวลามาตรฐาน ของผู้ที่อ่านได้) · ระหว่างโหลดครั้งแรกไม่โหลดทางเดิมซ้ำ
    const needRb = arrayOf(data.jobs).some((job) => job?.dept === "RB") && !planInfo.rates && !["idle", "loading"].includes(planInfo.ratesStatus);
    const { recipes, standards } = costInputs(needRb, routeKey);
    const plans = planInfo.data?.plans ?? null;
    const helpers = ctx.helpers ?? root.MNP_BOM_ACTIONS?.helpers ?? null;
    // คิวที่รอทำมาจากฐานข้อมูล (queues): งานไหนรอทำ / เริ่มแล้ว (รวมงาน RB ที่ผูก WO) ตัดสินที่ฐานข้อมูล หน้าไม่ต้องโหลด WO ของ RubberFlow
    const rights = editRights(planInfo.data, ctx.user ?? null, helpers);
    const planInput = planInfo.data ? { plans: planInfo.data.plans, queues: planInfo.data.queues } : null;
    const input = engineInput({ data, rules, now, holidays, recipes, standards, plan: planInput, rbRates: planInfo.rates });
    const result = engine().buildSchedule(input);
    // แผนที่โหลดไว้ไม่รู้จักงานใหม่ในหน้า: โหลดแผนใหม่ครั้งเดียวต่อชุดที่โหลด (กันวนซ้ำ) แล้ววาดใหม่
    if (result.planBehind && planInfo.at && planInfo.at !== lastBehindReload) {
      lastBehindReload = planInfo.at;
      try { root.MNP_GANTT_DATA.loadPlan({ force: true }).then(() => repaintIfStill(routeKey), () => {}); } catch { /* ไม่มีที่โหลด */ }
    }
    const labels = { dept: rules.DEPT_LABEL ?? {} };
    const model = buildModel({ result, items: data.items, labels, filters });
    const urlFor = (over = {}) => pageUrl({ ...filters.raw, ...over });
    // ผู้แก้: เฉพาะมุมมองตามแผนก · queue(dept) คำนวณครั้งเดียวต่อแผนกต่อการวาด
    const queues = new Map();
    const edit = filters.view === "dept" && rights.depts.length ? { pp: rights.pp, depts: rights.depts, plans: plans ?? [], queue: (dept) => { if (!queues.has(dept)) queues.set(dept, queueOf(result, dept, plans ?? [])); return queues.get(dept); } } : null;
    // โหลดแผนที่จัดไว้ไม่สำเร็จ (ไม่ใช่ "ยังไม่มี RPC"): บอกเบา ๆ ว่าลำดับที่เห็นเป็นลำดับตั้งต้น
    const note = planInfo.status === "error" ? `<p class="gantt-note" role="status">โหลดลำดับคิวที่จัดไว้ไม่สำเร็จ แสดงลำดับตามกำหนดส่งเข้าคลังแทน</p>` : "";

    const toolbar = toolbarHtml(filters, model.counts, urlFor, labels, { history: Boolean(planInfo.data) });
    if (filters.view === "history") {
      const body = planInfo.data
        ? historyHtml(historyModel(planInfo.data.changes, { dept: filters.dept, q: filters.q, shown: filters.shown, jobs: data.jobs }), labels, filters, urlFor)
        : `<p class="gantt-empty" role="status">${["idle", "loading"].includes(planInfo.status) ? "กำลังโหลดประวัติการแก้แผน…" : "ประวัติการแก้แผนยังไม่พร้อมใช้งาน"}</p>`;
      return { html: `<section class="gantt is-history" data-gantt-ui>${toolbar}${body}</section>`, bind: (node) => bindControls(node?.querySelector?.("[data-gantt-ui]") ?? node, urlFor, filters) };
    }
    if (!result.stages.length || !model.groups.length) {
      const text = result.stages.length ? "ไม่มีงานที่ตรงกับตัวกรอง" : "ยังไม่มีใบสั่งผลิตที่ปล่อยผลิตหรือกำลังผลิต";
      return { html: `<section class="gantt" data-gantt-ui>${toolbar}${note}<p class="gantt-empty" role="status">${esc(text)}</p></section>`, bind: (node) => bindControls(node?.querySelector?.("[data-gantt-ui]") ?? node, urlFor, filters) };
    }

    const zoom = ZOOMS[filters.zoom];
    const range = rangeOf(result.horizon, now);
    const layout = { range, dayPx: zoom.dayPx, zoom: filters.zoom, holidays, now };
    const memoryKey = `${routeKey}|${options.dept ?? ""}`;
    const remembered = recall(memoryKey, now);
    const defaults = defaultOpen(model, options);
    const isOpen = (id) => (remembered.groups.has(`${filters.view}:${id}`) ? remembered.groups.get(`${filters.view}:${id}`) : defaults.has(id));
    const width = chartWidth(range, zoom.dayPx);
    // ผู้แก้: คอลัมน์ชื่อกว้างขึ้นบนจอแคบ (ปุ่ม 44 px) + ที่วางหน้าต่างยืนยัน (data-popup อยู่ในกรอบของ section)
    const html = `<section class="gantt${edit ? " is-edit" : ""}" data-gantt-ui data-gantt-zoom="${esc(filters.zoom)}">${toolbar}${note}<div class="gantt-scroll" data-gantt-scroll tabindex="0" role="region" aria-label="แผนผังการผลิต เลื่อนซ้ายขวาเพื่อดูวันที่" style="--gantt-day:${zoom.dayPx}px;--gantt-w:${width}px">
      <div class="gantt-inner">${headHtml(layout)}<div class="gantt-body">${gridHtml(layout)}<div class="gantt-rows" data-gantt-rows>${rowsHtml(model, layout, labels, isOpen, edit)}</div></div></div></div>${edit ? `<div class="gantt-confirm-host" data-gantt-confirm-host></div>` : ""}</section>`;

    const bind = (node) => {
      const section = node?.querySelector?.("[data-gantt-ui]") ?? node;
      const scroller = section?.querySelector?.("[data-gantt-scroll]");
      bindControls(section, urlFor, filters);
      if (!scroller) return;
      const rowsNode = scroller.querySelector("[data-gantt-rows]");
      const todayX = xOf(now, range, zoom.dayPx);
      // เปิดครั้งแรก: วันนี้อยู่ชิดซ้ายหลังคอลัมน์ชื่อ · วาดใหม่ (กรอง / ซูม): คงวันที่ที่อยู่ขอบซ้าย
      scroller.scrollLeft = remembered.anchorMs === null ? Math.max(0, todayX - 24) : Math.max(0, xOf(remembered.anchorMs, range, zoom.dayPx));
      scroller.scrollTop = remembered.top;
      const lookup = (button) => {
        const id = button.getAttribute("data-id");
        const kind = button.getAttribute("data-gantt-bar");
        for (const group of model.groups) {
          if (kind === "order") { if (group.order?.id === id) return { kind: "order", orderId: id, start: group.order.start, finish: group.order.finish, state: group.state, stages: [], hold: false }; continue; }
          const hit = group.rows.find((row) => (kind === "agg" ? row.kind === "agg" && row.orderId === id && row.dept === button.getAttribute("data-dept") : row.kind === "stage" && row.id === id));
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
        // เฟส 2: ปุ่มเลื่อนของแถว · ปุ่มแก้ในรายละเอียด (หน้าต่างยืนยันจัดการปุ่มของตัวเอง)
        if (edit && !target.closest("[data-gantt-confirm-host]")) {
          const move = target.closest("[data-gantt-move]");
          if (move) { if (!move.disabled) step(move.getAttribute("data-id"), move.getAttribute("data-gantt-move") === "up" ? -1 : 1); return; }
          const act = target.closest("[data-gantt-act]");
          if (act) { panelAction(act); return; }
        }
        if (target.closest("[data-popup]")) return;
        const bar = target.closest("[data-gantt-bar]");
        if (bar) togglePopup(bar);
      });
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
        popup.innerHTML = popupHtml(popupModel(row, model, labels, rules.UOMS, engine().FALLBACK_DAYS, { editing }), editing ? editPanelHtml(stage, edit, now) : "");
        popup.hidden = false;
        bar.setAttribute("aria-expanded", "true");
        placePopup(popup, bar);
      }

      // ---------- เฟส 2: แก้แผน ----------
      if (!edit) return;
      const host = section.querySelector("[data-gantt-confirm-host]");
      // ปุ่มเลื่อนขึ้น / ลงหนึ่งลำดับ
      function step(jobId, delta) {
        const stage = model.stageById.get(jobId);
        if (!stage) return;
        const queue = edit.queue(stage.dept);
        propose(stage, "move", queue.order.indexOf(jobId) + delta);
      }
      // ปุ่มในรายละเอียด: ย้ายไปลำดับที่ · ตั้ง / ล้างวันเริ่มได้ไม่ก่อน · งานด่วน · ล็อกตำแหน่ง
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
      }
      // ตรวจก่อนเปิดหน้าต่างยืนยัน (ตรงกับ app_gantt_save): ย้ายได้เฉพาะในกลุ่มของตัวเอง (GANTT_INVALID) · ผู้จัดการแผนกแก้งานที่ล็อกไม่ได้
      //   และย้ายงานข้ามงานที่ล็อกจนมันเลื่อนไม่ได้ (GANTT_LOCKED)
      function propose(stage, kind, value) {
        if (!edit.depts.includes(stage.dept) || !stage.movable) return;
        const queue = edit.queue(stage.dept);
        if (queue.locked(stage.jobId) && !edit.pp) { toast(messageOf("GANTT_LOCKED"), "error"); return; }
        if (kind === "move") {
          const range = groupRange(queue, stage.jobId);
          if (value < range.first || value > range.last) { toast(queue.urgent(stage.jobId) ? "งานด่วนอยู่หน้าคิวเสมอ ย้ายได้เฉพาะในกลุ่มงานด่วน" : "งานด่วนอยู่หน้าคิวเสมอ ย้ายงานปกติขึ้นไปก่อนงานด่วนไม่ได้", "error"); return; }
          if (!edit.pp && lockViolation(queue, moveOrder(queue.order, stage.jobId, value))) { toast(messageOf("GANTT_LOCKED"), "error"); return; }
        }
        const proposal = buildProposal({ input, result, plans: edit.plans, dept: stage.dept, jobId: stage.jobId, kind, value });
        if (!proposal) { toast(messageOf("GANTT_NO_CHANGE"), "error"); return; }
        scroller.querySelectorAll("[data-popup]:not([hidden])").forEach(closeOne);
        openConfirm(proposal);
      }
      function closeConfirm() {
        const open = host?.querySelector("[data-popup]");
        if (!open) return false;
        host.innerHTML = "";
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
          showError(saved.message);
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
    };
    return { html, bind };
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
    popup.style.top = `${Math.round(below + height > viewH - 8 ? Math.max(8, rect.top - height - 6) : below)}px`;
  }
  // ปุ่ม / ช่องค้นหา / ตัวเลือกแผนก: เปลี่ยน URL (ย้อนกลับได้) · ไม่ผูก blur
  function bindControls(section, urlFor, filters) {
    if (!section?.addEventListener) return;
    const go = (href) => { if (typeof location !== "undefined") location.hash = href; };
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
    // ผู้ใช้ของ store ของ BOM (บัญชีทดสอบที่เลือก) ให้หน้าแสดงปุ่มแก้คิวแก่ผู้จัดการแผนก RB / ฝ่ายวางแผน
    const user = typeof store.user === "function" ? store.user() : null;
    const built = render({ data: store.data(), rules: root.MNP_BOM_RULES, now: rfCtx.now, params: rfCtx.params, pageUrl: rfCtx.pageUrl, user, helpers: root.MNP_BOM_ACTIONS?.helpers }, { dept: "RB", pageUrl: rfCtx.pageUrl });
    return { html: `${head}${built.html}`, bind: built.bind };
  }

  const api = {
    ZOOMS, VIEWS, STATES, STATE_LABEL, DEFAULT_STATES, REASON_TEXT, FALLBACK_NOTE, ESTIMATE_NOTE, MIN_BAR_PX, MAX_RANGE_DAYS, OPEN_ALL_LIMIT, PAGE_TITLE,
    dayStart, fmtDate, fmtDateTime, rangeOf, xOf, chartWidth, barGeometry, offRuns, headerCells, readFilters, deptParam, toggleStateParam, worstState, stateWords, sourceText,
    aggregateStages, buildModel, defaultOpen, rowLabel, rowLabelParts, rowTitle, popupModel, popupHtml, engineInput, rowsHtml, render, ppPage, rubberflowPage,
    HISTORY_PAGE, HISTORY_MAX, editRights, queueOf, groupRange, moveOrder, lockViolation, moveState, proposePlan, buildProposal, proposalText, changeText, historyModel,
    marksHtml, movesHtml, editPanelHtml, confirmHtml, historyHtml, toolbarHtml, catchUpStores,
  };
  if (isNode) { module.exports = api; return; }
  root.MNP_GANTT_PAGES = Object.freeze(api);
  // PP และ RubberFlow ลงทะเบียนหน้าที่นี่ (โหลดก่อนหรือหลัง bom-pages.js / module-rubberflow.js ก็ได้ ทั้งสองใช้ ??= ตัวเดียวกัน)
  (root.MNP_BOM_PAGES ??= {}).gantt = ppPage;
  (root.MNP_RUBBERFLOW_PAGES ??= {}).gantt = rubberflowPage;
})(typeof window !== "undefined" ? window : globalThis);
