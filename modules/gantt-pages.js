// แผนผลิต (Gantt เฟส 1 · อ่านอย่างเดียว) — หน้าแสดงตารางเวลาผลิตจากเครื่องคำนวณ modules/production-schedule.js ไม่มีการแก้ ลาก เรียง ล็อก หรือเก็บวันที่แผนไว้
// ส่วนล้าง (ไม่แตะ DOM · เทสต์ด้วย node --test scripts/tests/gantt-pages.test.mjs): เวลา → พิกเซล · ช่วงที่แสดง · โมเดลแถวของสองมุมมอง · ตัวกรอง · ข้อความรายละเอียด
// ส่วนวาด: render(ctx, options) คืน { html, bind } แบบเดียวกับหน้า BOM · options = { dept, pageUrl } (dept = แผนกตั้งต้นของตัวกรองเมื่อเปิดจากโมดูลแผนก · ไม่ใส่ = ทุกแผนก)
// ที่เปิดหน้านี้: #/pp?p=gantt (pages.gantt) · เมนู "แผนผลิต" ท้ายเมนูข้างของทุกโมดูลแผนก (modules/factory-kit.js registerDeptModule) · เมนู RubberFlow (pages.gantt ของ RubberFlow · แผนก RB)
// ประตูเข้าหน้าอยู่ที่โมดูลที่โฮสต์หน้านี้ (โหมดทดสอบ + สิทธิ์เปิดโมดูล) ไฟล์นี้ไม่เพิ่มทางเข้าใหม่ · สิทธิ์จริงของข้อมูลตัดสินที่ฐานข้อมูลเหมือนเดิม
// สถานะของมุมมองอยู่ใน URL (gv มุมมอง · gz ซูม · gd แผนก · st สถานะที่แสดง · q ค้นหา) ลิงก์และปุ่มย้อนกลับจึงใช้ได้ · ปิด popup ด้วยกฎกลาง closePopup ของ app.js ไม่ใช้ blur
// โหลดหลัง modules/production-schedule.js (ใช้ตอนวาด)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeEngine = isNode ? require("./production-schedule.js") : null;
  const engine = () => nodeEngine ?? root.MNP_PRODUCTION_SCHEDULE;

  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  const BANGKOK_OFFSET = 7 * HOUR;
  const MAX_RANGE_DAYS = 370; // ช่วงที่วาดไม่เกินนี้นับจากวันเริ่มช่วง (ที่เกินถูกตัดที่ขอบ)
  const PAD_DAYS = 2; // เผื่อก่อนวันนี้และหลังงานสุดท้าย
  const MIN_BAR_PX = 6; // งานสั้นต้องยังแตะได้
  const OPEN_ALL_LIMIT = 150; // แถวลูกรวมเกินนี้ = กลุ่มที่ไม่ใช่กลุ่มแรกเริ่มต้นพับ
  const ZOOMS = Object.freeze({ day: Object.freeze({ id: "day", label: "วัน", dayPx: 36 }), week: Object.freeze({ id: "week", label: "สัปดาห์", dayPx: 11 }) });
  const VIEWS = Object.freeze([{ id: "dept", label: "ตามแผนก" }, { id: "order", label: "ตามใบสั่งผลิต" }]);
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
    const view = get("gv") === "order" ? "order" : "dept";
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
    return { view, zoom, dept, defaultDept, states, q, raw: { gv: view === "order" ? "order" : null, gz: zoom === "week" ? "week" : null, gd: gd === "all" || depts.includes(gd) ? gd : null, st: sameList(canonicalStates(states), DEFAULT_STATES) ? null : st, q: q || null } };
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
    return { view: filters.view, groups, counts, rows: groups.reduce((sum, group) => sum + group.rows.length, 0), orderById, itemNames, stageById };
  }

  // กลุ่มที่เปิดตั้งต้น (Set ของ id): แถวลูกรวมไม่เกิน OPEN_ALL_LIMIT = เปิดทุกกลุ่ม · เกินนั้น = กลุ่มแรก (โมดูลแผนก: กลุ่มของแผนกตัวเองก่อน)
  function defaultOpen(model, options = {}) {
    if (model.rows <= OPEN_ALL_LIMIT) return new Set(model.groups.map((group) => group.id));
    const own = options.dept ? model.groups.find((group) => group.dept === options.dept) : null;
    const first = own ?? model.groups[0];
    return new Set(first ? [first.id] : []);
  }

  // ---------- ชื่อแถวและข้อความรายละเอียด ----------
  // main = บรรทัดบน (รหัสสินค้า / ชื่อช่วงสังเคราะห์ · แถวรวมของแผนก = ชื่อแผนก) · sub = บรรทัดล่างของแถวงาน (เลขใบ · ลูกค้า) · จอแคบตัดบรรทัดล่างก่อน รหัสสินค้ายังอ่านได้
  function rowLabelParts(row, model, labels) {
    if (row.kind === "agg") return { main: `${labels.dept?.[row.dept] ?? row.dept}${row.count > 1 ? ` (${row.count})` : ""}`, sub: "" };
    const order = model.orderById.get(row.orderId);
    const stage = row.stages[0];
    return { main: String(stage.itemCode || stage.name || ""), sub: [order?.no, order?.customer].filter(Boolean).join(" · ") };
  }
  function rowLabel(row, model, labels) {
    const { main, sub } = rowLabelParts(row, model, labels);
    return [sub, main].filter(Boolean).join(" · ");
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
  function popupModel(row, model, labels, uoms, fallbackDays) {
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
    const name = row.kind === "stage" ? (stage.synthetic ? stage.name : [stage.itemCode, model.itemNames.get(stage.itemCode)].filter(Boolean).join(" ")) : "";
    return { title, subtitle: name, lines, tone: row.state };
  }
  const popupHtml = (view) => `<div class="gantt-popup-head"><div><strong>${esc(view.title)}</strong>${view.subtitle ? `<span class="gantt-popup-sub">${esc(view.subtitle)}</span>` : ""}</div><button type="button" class="gantt-popup-close" data-gantt-close aria-label="ปิดรายละเอียด">×</button></div><dl class="gantt-popup-list">${view.lines.map(([label, text]) => `<div><dt>${esc(label)}</dt><dd>${esc(text)}</dd></div>`).join("")}</dl>`;

  // ---------- ข้อมูลเข้าเครื่องคำนวณ ----------
  function engineInput({ data, rules, now, holidays, recipes = null, standards = null }) {
    const stepDepts = rules?.STEP_DEPTS ?? STEP_DEPTS_DEFAULT;
    const configs = stepDepts.map((dept) => (typeof rules?.grConfig === "function" ? rules.grConfig(data, dept) : { dept, steps: [], targets: [] }));
    return {
      now, orders: arrayOf(data?.orders), jobs: arrayOf(data?.jobs), holidays, grConfig: configs, grPlans: arrayOf(data?.grPlans), grRecords: arrayOf(data?.grRecords),
      grHandovers: arrayOf(data?.grHandovers), items: arrayOf(data?.items), boms: arrayOf(data?.boms), compounds: arrayOf(data?.compounds), recipes, standards,
    };
  }

  // ---------- วาด ----------
  const SHEET_QUERY = "(max-width: 700px)";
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
  function rowsHtml(model, layout, labels, isOpen) {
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
        const text = `<span class="gantt-label-text">${esc(main)}</span>${two && sub ? `<span class="gantt-label-sub">${esc(sub)}</span>` : ""}`;
        out.push(`<div class="gantt-row${two ? " is-two" : ""}"><div class="gantt-label${two ? " is-two" : ""}" title="${esc(rowTitle(row, model, labels))}">${text}</div><div class="gantt-track">${trackHtml(row, layout, model, labels)}</div></div>`);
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
  function toolbarHtml(filters, counts, urlFor, labels) {
    const group = (name, items) => `<div class="gantt-group" role="group" aria-label="${esc(name)}">${items.join("")}</div>`;
    const seg = (label, active, href) => `<button type="button" class="filter${active ? " active" : ""}" aria-pressed="${active}" data-gantt-go="${esc(href)}">${esc(label)}</button>`;
    const views = group("มุมมอง", VIEWS.map((view) => seg(view.label, filters.view === view.id, urlFor({ gv: view.id === "order" ? "order" : null }))));
    const zooms = group("ซูม", Object.values(ZOOMS).map((zoom) => seg(zoom.label, filters.zoom === zoom.id, urlFor({ gz: zoom.id === "week" ? "week" : null }))));
    const depts = engine().STAGE_DEPTS;
    const deptSelect = `<label class="gantt-field"><span class="sr-only">แผนก</span><select class="select" data-gantt-dept aria-label="แผนก"><option value=""${filters.dept === "" ? " selected" : ""}>ทุกแผนก</option>${depts.map((dept) => `<option value="${esc(dept)}"${filters.dept === dept ? " selected" : ""}>${esc(labels.dept?.[dept] ?? dept)}</option>`).join("")}</select></label>`;
    const search = `<form class="gantt-search" data-gantt-search role="search" novalidate><label class="sr-only" for="gantt-q">ค้นหาใบสั่งผลิต ลูกค้า หรือสินค้า</label><input class="input" id="gantt-q" type="search" value="${esc(filters.q)}" placeholder="ค้นหาใบ ลูกค้า สินค้า" autocomplete="off" /><button class="btn rf-btn secondary" type="submit">ค้นหา</button></form>`;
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

  // ---------- หน้า ----------
  // ctx = { data, rules, now, params, ui?, pageUrl } · options = { dept?, pageUrl? } · คืน { html, bind(node) }
  function render(ctx, options = {}) {
    const data = ctx.data ?? {};
    const rules = ctx.rules ?? root.MNP_BOM_RULES ?? {};
    const params = ctx.params ?? new URLSearchParams();
    const now = Number.isFinite(ctx.now) ? ctx.now : Date.now();
    const routeKey = routeKeyNow();
    const pageUrl = options.pageUrl ?? ctx.pageUrl ?? ((extra) => `#/${routeKey}?${new URLSearchParams(Object.entries(extra).filter(([, value]) => value)).toString()}`);
    const filters = readFilters((name) => params.get(name), options);
    const holidays = holidaysNow(routeKey);
    const needRb = arrayOf(data.jobs).some((job) => job?.dept === "RB");
    const { recipes, standards } = costInputs(needRb, routeKey);
    const result = engine().buildSchedule(engineInput({ data, rules, now, holidays, recipes, standards }));
    const labels = { dept: rules.DEPT_LABEL ?? {} };
    const model = buildModel({ result, items: data.items, labels, filters });
    const urlFor = (over = {}) => pageUrl({ ...filters.raw, ...over });

    const toolbar = toolbarHtml(filters, model.counts, urlFor, labels);
    if (!result.stages.length || !model.groups.length) {
      const text = result.stages.length ? "ไม่มีงานที่ตรงกับตัวกรอง" : "ยังไม่มีใบสั่งผลิตที่ปล่อยผลิตหรือกำลังผลิต";
      return { html: `<section class="gantt" data-gantt-ui>${toolbar}<p class="gantt-empty" role="status">${esc(text)}</p></section>`, bind: (node) => bindControls(node?.querySelector?.("[data-gantt-ui]") ?? node, urlFor, filters) };
    }

    const zoom = ZOOMS[filters.zoom];
    const range = rangeOf(result.horizon, now);
    const layout = { range, dayPx: zoom.dayPx, zoom: filters.zoom, holidays, now };
    const memoryKey = `${routeKey}|${options.dept ?? ""}`;
    const remembered = recall(memoryKey, now);
    const defaults = defaultOpen(model, options);
    const isOpen = (id) => (remembered.groups.has(`${filters.view}:${id}`) ? remembered.groups.get(`${filters.view}:${id}`) : defaults.has(id));
    const width = chartWidth(range, zoom.dayPx);
    const html = `<section class="gantt" data-gantt-ui data-gantt-zoom="${esc(filters.zoom)}">${toolbar}<div class="gantt-scroll" data-gantt-scroll tabindex="0" role="region" aria-label="แผนผังการผลิต เลื่อนซ้ายขวาเพื่อดูวันที่" style="--gantt-day:${zoom.dayPx}px;--gantt-w:${width}px">
      <div class="gantt-inner">${headHtml(layout)}<div class="gantt-body">${gridHtml(layout)}<div class="gantt-rows" data-gantt-rows>${rowsHtml(model, layout, labels, isOpen)}</div></div></div></div></section>`;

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
      const repaintRows = () => { rowsNode.innerHTML = rowsHtml(model, layout, labels, isOpen); };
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
        if (target.closest("[data-popup]")) return;
        const bar = target.closest("[data-gantt-bar]");
        if (bar) togglePopup(bar);
      });
      section.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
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
        popup.innerHTML = popupHtml(popupModel(row, model, labels, rules.UOMS, engine().FALLBACK_DAYS));
        popup.hidden = false;
        bar.setAttribute("aria-expanded", "true");
        placePopup(popup, bar);
      }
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
    const built = render({ data: store.data(), rules: root.MNP_BOM_RULES, now: rfCtx.now, params: rfCtx.params, pageUrl: rfCtx.pageUrl }, { dept: "RB", pageUrl: rfCtx.pageUrl });
    return { html: `${head}${built.html}`, bind: built.bind };
  }

  const api = {
    ZOOMS, VIEWS, STATES, STATE_LABEL, DEFAULT_STATES, REASON_TEXT, FALLBACK_NOTE, ESTIMATE_NOTE, MIN_BAR_PX, MAX_RANGE_DAYS, OPEN_ALL_LIMIT, PAGE_TITLE,
    dayStart, fmtDate, fmtDateTime, rangeOf, xOf, chartWidth, barGeometry, offRuns, headerCells, readFilters, deptParam, toggleStateParam, worstState, stateWords, sourceText,
    aggregateStages, buildModel, defaultOpen, rowLabel, rowLabelParts, rowTitle, popupModel, popupHtml, engineInput, rowsHtml, render, ppPage, rubberflowPage,
  };
  if (isNode) { module.exports = api; return; }
  root.MNP_GANTT_PAGES = Object.freeze(api);
  // PP และ RubberFlow ลงทะเบียนหน้าที่นี่ (โหลดก่อนหรือหลัง bom-pages.js / module-rubberflow.js ก็ได้ ทั้งสองใช้ ??= ตัวเดียวกัน)
  (root.MNP_BOM_PAGES ??= {}).gantt = ppPage;
  (root.MNP_RUBBERFLOW_PAGES ??= {}).gantt = rubberflowPage;
})(typeof window !== "undefined" ? window : globalThis);
