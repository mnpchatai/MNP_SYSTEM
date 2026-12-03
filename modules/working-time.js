// เวลาทำงานของบริษัท (กติกาเจ้าของ 2026-11-26): ทุกตัวเลขที่แสดงเป็น "ชั่วโมง" หรือ "X วัน Y ชม." นับเฉพาะเวลาทำงาน
// - เวลาทำงาน = 08:00–12:00 และ 13:00–17:00 ตามเวลา Asia/Bangkok (พักเที่ยง 12:00–13:00 ไม่นับ) = 8 ชม. ต่อวัน
// - จันทร์–เสาร์ · วันอาทิตย์ไม่นับ · วันในตาราง company_holidays (ผู้ดูแลระบบตั้งที่ #/admin?tab=holidays) ไม่นับ
// - งานที่ทำนอกเวลาเหล่านี้นับ 0 · "1 วัน" ในรูปแบบ "X วัน Y ชม." = 8 ชั่วโมงทำงาน
// - ตัวนับ "วัน" ทั้งวัน (ค้าง N วัน, เลยกำหนด N วัน, กำหนดตอบ NCR) ยังเป็นวันตามปฏิทิน ไม่ใช้ไฟล์นี้
// - เวลาของกระบวนการ (บ่ม/พักยาง, นาทีทดสอบ Mooney, นาที/ชิ้นของ BOM, ชั่วโมงที่พนักงานกรอกเอง) ไม่ใช้ไฟล์นี้
// Edge Function notify-email มีสำเนาตรรกะเดียวกันเป็น TypeScript (workingMs ใน supabase/functions/notify-email/index.ts) แก้ที่หนึ่งต้องแก้อีกที่
// nextWorkingInstant / addWorkingHours / workingHoursBetween (ตารางเวลาผลิต · รับ OT ของกลุ่มเครื่องได้) ไม่มีสำเนาใน Edge Function เพราะอีเมลแจ้งเตือนแค่นับเวลาที่ผ่านไป (workingMs) ไม่ได้วางแผนล่วงหน้า
//
// ไม่มี DOM · เบราว์เซอร์: window.MNP_WORKING_TIME (+ loadHolidays/holidays ที่โหลดวันหยุดครั้งเดียวต่อการเปิดหน้า) · Node: module.exports ให้เทสต์
(function (root) {
  const HOUR_MS = 3600000;
  const DAY_MS = 24 * HOUR_MS;
  const BANGKOK_OFFSET_MS = 7 * HOUR_MS; // Asia/Bangkok ไม่มีเวลาออมแสง
  const WORK_BLOCKS = [[8, 12], [13, 17]]; // ชั่วโมงเริ่ม–จบของแต่ละช่วงในวันทำงาน
  const HOURS_PER_DAY = 8;
  const SUNDAY = 0;

  const toMs = (value) => {
    if (value === null || value === undefined || value === "") return NaN;
    if (typeof value === "number") return value;
    if (value instanceof Date) return value.getTime();
    return Date.parse(String(value));
  };

  // รับ Set / Array ของ "YYYY-MM-DD" (หรือแถว { holiday_date }) คืน Set ของวันที่
  function holidaySetOf(holidays) {
    if (holidays instanceof Set) return holidays;
    const set = new Set();
    for (const item of holidays ?? []) {
      const date = String(item && typeof item === "object" ? item.holiday_date ?? "" : item ?? "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) set.add(date);
    }
    return set;
  }

  // มิลลิวินาทีของเวลาทำงานระหว่าง start ถึง end (ISO / ms / Date) · ข้อมูลไม่ครบหรือ end ก่อน start = 0
  function workingMs(start, end, holidays) {
    const startMs = toMs(start);
    const endMs = toMs(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
    const days = holidaySetOf(holidays);
    // ทำงานบนแกนเวลาที่เลื่อนเป็นเวลากรุงเทพ: เที่ยงคืนของแต่ละวันจึงเป็นผลคูณของ DAY_MS
    const from = startMs + BANGKOK_OFFSET_MS;
    const to = endMs + BANGKOK_OFFSET_MS;
    let total = 0;
    for (let midnight = Math.floor(from / DAY_MS) * DAY_MS; midnight < to; midnight += DAY_MS) {
      const date = new Date(midnight);
      if (date.getUTCDay() === SUNDAY || days.has(date.toISOString().slice(0, 10))) continue;
      for (const [open, close] of WORK_BLOCKS) {
        const overlap = Math.min(to, midnight + close * HOUR_MS) - Math.max(from, midnight + open * HOUR_MS);
        if (overlap > 0) total += overlap;
      }
    }
    return total;
  }

  const workingHours = (start, end, holidays) => workingMs(start, end, holidays) / HOUR_MS;

  const MAX_SCAN_DAYS = 3700; // กันวนไม่รู้จบ (ประมาณ 10 ปี) เมื่อชั่วโมงมากเกินไปหรือวันหยุดครอบทุกวัน

  // ---------- ล่วงเวลา (OT) ของกลุ่มเครื่อง (แผนผลิต เฟส 3 · กติกาเจ้าของ 2026-12-01) ----------
  // extra = Map / วัตถุ "YYYY-MM-DD" → ชั่วโมง OT ของวันนั้น (ทุกเครื่องในกลุ่มได้เท่ากัน) · ไม่ส่ง / ว่าง = ผลเท่าเดิมทุกประการ
  // - วันทำงาน: 17:00 → 17:00 + ชม. (ไม่เกิน OT_MAX_WORKDAY_HOURS) ต่อจากช่วงบ่ายพอดี
  // - วันอาทิตย์ / วันหยุดบริษัท: 08:00–12:00 ก่อน แล้ว 13:00 เป็นต้นไป (ไม่เกิน OT_MAX_OFFDAY_HOURS)
  // ชั่วโมงเกินเพดานตัดที่เพดาน (ฐานข้อมูลตรวจเพดานอยู่แล้ว) · 0 / ติดลบ / ไม่ใช่ตัวเลข = ไม่มี OT
  // ใช้กับ nextWorkingInstant / addWorkingHours / workingHoursBetween เท่านั้น · workingMs (นับเวลาที่ผ่านไปของอีเมลแจ้งเตือน) ไม่นับ OT
  const OT_MAX_WORKDAY_HOURS = 6;
  const OT_MAX_OFFDAY_HOURS = 8;
  const OT_WORKDAY_START = 17;
  const NO_BLOCKS = Object.freeze([]);
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  // extra → Map วันที่ → ชั่วโมง (Map ใช้ตามที่ส่งมา · วัตถุแปลงทุกครั้ง จึงควรส่ง Map เมื่อเรียกซ้ำหลายครั้ง) · ไม่มี OT = null
  function overtimeMapOf(extra) {
    if (extra instanceof Map) return extra.size ? extra : null;
    if (!extra || typeof extra !== "object") return null;
    const map = new Map();
    for (const [date, hours] of Object.entries(extra)) if (DATE_RE.test(date) && Number(hours) > 0) map.set(date, Number(hours));
    return map.size ? map : null;
  }
  // ช่วง OT (ชั่วโมงของวัน [เริ่ม, จบ]) ของวันหนึ่ง
  function overtimeBlocks(offDay, hours) {
    const amount = Number(hours);
    if (!Number.isFinite(amount) || amount <= 0) return NO_BLOCKS;
    if (!offDay) return [[OT_WORKDAY_START, OT_WORKDAY_START + Math.min(amount, OT_MAX_WORKDAY_HOURS)]];
    const total = Math.min(amount, OT_MAX_OFFDAY_HOURS);
    const [[morningOpen, morningClose], [afternoonOpen]] = WORK_BLOCKS;
    const morning = Math.min(total, morningClose - morningOpen);
    return total > morning ? [[morningOpen, morningClose], [afternoonOpen, afternoonOpen + total - morning]] : [[morningOpen, morningOpen + morning]];
  }
  // ช่วงเวลาทำงาน (รวม OT) ของวันที่ midnight (แกนเวลากรุงเทพ) · วันหยุดไม่มี OT = ไม่มีช่วง
  function dayBlocks(midnight, days, ot) {
    const date = new Date(midnight);
    const key = date.toISOString().slice(0, 10);
    const offDay = date.getUTCDay() === SUNDAY || days.has(key);
    const extra = ot ? overtimeBlocks(offDay, ot.get(key)) : NO_BLOCKS;
    if (!extra.length) return offDay ? NO_BLOCKS : WORK_BLOCKS;
    return offDay ? extra : [...WORK_BLOCKS, ...extra];
  }

  // เวลาทำงานถัดไปบนแกนที่เลื่อนเป็นเวลากรุงเทพ: from อยู่ในช่วงทำงานก็คืน from · ไม่อยู่ก็คืนต้นช่วงถัดไป (จุดสิ้นสุดช่วงพอดีนับว่าพ้นช่วง) · หาไม่เจอใน MAX_SCAN_DAYS = NaN
  function nextOnAxis(from, days, ot) {
    let midnight = Math.floor(from / DAY_MS) * DAY_MS;
    for (let scanned = 0; scanned < MAX_SCAN_DAYS; scanned += 1, midnight += DAY_MS) {
      for (const [open, close] of dayBlocks(midnight, days, ot)) {
        if (from < midnight + close * HOUR_MS) return Math.max(from, midnight + open * HOUR_MS);
      }
    }
    return NaN;
  }

  // เวลา (ms) ที่เป็นเวลาทำงานตั้งแต่ at เป็นต้นไป: at อยู่ในช่วงทำงาน (08–12, 13–17 จันทร์–เสาร์ ไม่ใช่วันหยุด) = at · นอกช่วง = ต้นช่วงถัดไป · พอดี 12:00 / 17:00 ไปต้นช่วงถัดไป · ข้อมูลผิด = NaN
  // extra = OT ของกลุ่มเครื่อง (ดูข้างบน): 17:00 ของวันที่มี OT อยู่ในช่วง OT จึงคืน 17:00
  function nextWorkingInstant(at, holidays, extra) {
    const atMs = toMs(at);
    if (!Number.isFinite(atMs)) return NaN;
    const next = nextOnAxis(atMs + BANGKOK_OFFSET_MS, holidaySetOf(holidays), overtimeMapOf(extra));
    return next - BANGKOK_OFFSET_MS;
  }

  // เวลา (ms) ที่ผ่านเวลาทำงานครบ hours ชั่วโมงนับจาก start (เริ่มนับที่ nextWorkingInstant(start)) · hours <= 0 = nextWorkingInstant(start)
  // ครบพอดีปลายช่วง (12:00 / 17:00) คืนปลายช่วงนั้น ไม่ข้ามไปช่วงถัดไป · ข้อมูลผิดหรือไกลเกิน MAX_SCAN_DAYS = NaN · workingHours(start, addWorkingHours(start, h)) = h
  // extra = OT ของกลุ่มเครื่อง: นับช่วง OT เป็นเวลาทำงานด้วย · workingHoursBetween(start, addWorkingHours(start, h, holidays, extra), holidays, extra) = h
  function addWorkingHours(start, hours, holidays, extra) {
    const startMs = toMs(start);
    const amount = Number(hours);
    if (!Number.isFinite(startMs) || !Number.isFinite(amount)) return NaN;
    const days = holidaySetOf(holidays);
    const ot = overtimeMapOf(extra);
    const from = nextOnAxis(startMs + BANGKOK_OFFSET_MS, days, ot);
    if (!Number.isFinite(from)) return NaN;
    if (amount <= 0) return from - BANGKOK_OFFSET_MS;
    let remaining = Math.round(amount * HOUR_MS);
    let midnight = Math.floor(from / DAY_MS) * DAY_MS;
    for (let scanned = 0; scanned < MAX_SCAN_DAYS; scanned += 1, midnight += DAY_MS) {
      for (const [open, close] of dayBlocks(midnight, days, ot)) {
        const end = midnight + close * HOUR_MS;
        if (from >= end) continue;
        const begin = Math.max(from, midnight + open * HOUR_MS);
        if (remaining <= end - begin) return begin + remaining - BANGKOK_OFFSET_MS;
        remaining -= end - begin;
      }
    }
    return NaN;
  }

  // ชั่วโมงทำงานระหว่าง start ถึง end รวม OT ของ extra (ใช้แบ่งภาระงานลงสัปดาห์) · ไม่มี extra = workingHours · ข้อมูลไม่ครบหรือ end ก่อน start = 0
  function workingHoursBetween(start, end, holidays, extra) {
    const startMs = toMs(start);
    const endMs = toMs(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
    const days = holidaySetOf(holidays);
    const ot = overtimeMapOf(extra);
    const from = startMs + BANGKOK_OFFSET_MS;
    const to = endMs + BANGKOK_OFFSET_MS;
    let total = 0;
    for (let midnight = Math.floor(from / DAY_MS) * DAY_MS; midnight < to; midnight += DAY_MS) {
      for (const [open, close] of dayBlocks(midnight, days, ot)) {
        const overlap = Math.min(to, midnight + close * HOUR_MS) - Math.max(from, midnight + open * HOUR_MS);
        if (overlap > 0) total += overlap;
      }
    }
    return total / HOUR_MS;
  }

  // ช่วง OT จริงของวันหนึ่ง: date = "YYYY-MM-DD" · hours = ชั่วโมง OT → [{ start, end }] (ms) ตามกติกาข้างบน · วันที่ผิด / ไม่มีชั่วโมง = []
  function overtimeWindows(date, hours, holidays) {
    const key = String(date ?? "");
    if (!DATE_RE.test(key)) return [];
    const midnight = Date.parse(`${key}T00:00:00Z`); // เที่ยงคืนบนแกนเวลากรุงเทพ
    if (!Number.isFinite(midnight)) return [];
    const offDay = new Date(midnight).getUTCDay() === SUNDAY || holidaySetOf(holidays).has(key);
    return overtimeBlocks(offDay, hours).map(([open, close]) => ({ start: midnight + open * HOUR_MS - BANGKOK_OFFSET_MS, end: midnight + close * HOUR_MS - BANGKOK_OFFSET_MS }));
  }

  // ชั่วโมงทำงานเต็ม (ปัดลง) แยกเป็นวันทำงาน (8 ชม.) กับชั่วโมงที่เหลือ
  function splitWorkingHours(ms) {
    const totalHours = Math.floor(Math.max(0, Number(ms) || 0) / HOUR_MS);
    return { totalHours, days: Math.floor(totalHours / HOURS_PER_DAY), hours: totalHours % HOURS_PER_DAY };
  }

  // โหลดวันหยุดบริษัทครั้งเดียวต่อการเปิดหน้า (ทุกบัญชีอ่านได้ผ่าน RLS) · โหลดไม่สำเร็จ = นับเฉพาะวันอาทิตย์ แล้วลองใหม่ครั้งหน้า
  function createHolidayLoader() {
    let set = new Set();
    let pending = null;
    let loaded = false;
    return {
      holidays: () => set,
      // โหลดสำเร็จแล้วอย่างน้อยหนึ่งครั้ง (ตารางว่างก็นับ) · แผนผลิตส่งสถานะแจ้งเตือนหลังจากนี้เท่านั้น
      loaded: () => loaded,
      load(client) {
        if (typeof client?.from !== "function") return Promise.resolve(set);
        if (!pending) {
          // ห่อใน then: error ที่โยนทันทีจาก client ก็ไปเข้า catch เดียวกัน ไม่ทำให้หน้าที่รออยู่พัง
          pending = Promise.resolve().then(() => client.from("company_holidays").select("holiday_date"))
            .then(({ data, error }) => {
              if (error) throw error;
              set = holidaySetOf(data ?? []);
              loaded = true;
              return set;
            })
            .catch((error) => {
              pending = null;
              console.warn("โหลดวันหยุดบริษัทไม่สำเร็จ นับเวลาทำงานโดยไม่หักวันหยุด", error);
              return set;
            });
        }
        return pending;
      },
    };
  }

  const api = {
    HOUR_MS, HOURS_PER_DAY, WORK_BLOCKS, OT_MAX_WORKDAY_HOURS, OT_MAX_OFFDAY_HOURS, holidaySetOf, workingMs, workingHours, splitWorkingHours,
    nextWorkingInstant, addWorkingHours, workingHoursBetween, overtimeWindows, createHolidayLoader,
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }
  const loader = createHolidayLoader();
  root.MNP_WORKING_TIME = Object.freeze({ ...api, loadHolidays: loader.load, holidays: loader.holidays, holidaysLoaded: loader.loaded });
})(typeof window !== "undefined" ? window : globalThis);
