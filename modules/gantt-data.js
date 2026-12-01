// แผนผลิต (Gantt เฟส 2) — ตัวโหลดแผนที่จัดไว้และตัวบันทึกการแก้ (RPC app_gantt_plan · app_gantt_rb_rates · app_gantt_save ของ 20270114010000) ไว้ในหน่วยความจำของหน้าเท่านั้น
// plan() = { status, data: { versions, queues, plans, changes, rights } } · rates() = { status, data: { rates, missing } } · status: idle / loading / ready / unavailable / forbidden / error
//   unavailable = ฐานข้อมูลยังไม่มี RPC (production ก่อน apply migration): หน้าแผนผลิตเป็นแบบเฟส 1 อ่านอย่างเดียว ไม่มีปุ่มแก้ ไม่มีข้อความเตือน
//   forbidden = BOM_FORBIDDEN / BOM_TEST_MODE_ONLY · error = อื่น ๆ (หน้าบอกเบา ๆ ว่าใช้ลำดับตามกำหนดส่งแทน)
// เปลี่ยนผู้ใช้ / บัญชีทดสอบ (state.employee.id) = ทิ้งข้อมูลที่ถือไว้ · สิทธิ์จริงตัดสินที่ฐานข้อมูล (rights ที่ RPC ส่งมาใช้แค่ซ่อน / แสดงปุ่ม)
// ไฟล์นี้ไม่แตะ DOM: modules/gantt-pages.js เรียกตอนวาด · เทสต์ด้วย node --test (scripts/tests/gantt-pages.test.mjs ใช้ createGanttData กับ rpc จำลอง)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const QUEUE_DEPTS = Object.freeze(["RB", "GR", "PT", "BG", "PK"]);
  const MAX_AGE_MS = 60000; // เปิดหน้าอีกครั้งหลังเกินนี้ = โหลดใหม่ (คนอื่นแก้ได้)
  const REASON_MIN = 3;
  const REASON_MAX = 500;
  const FIELDS = Object.freeze(["order", "start_not_before", "urgent", "locked"]);

  // ---------- รหัสผิดพลาด → ข้อความสั้นภาษาไทย ----------
  const MESSAGES = Object.freeze({
    BOM_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์แก้แผนของแผนกนี้",
    BOM_TEST_MODE_ONLY: "แผนผลิตยังแก้ได้เฉพาะในโหมดทดสอบ",
    GANTT_STALE: "มีคนเปลี่ยนแผนของแผนกนี้ระหว่างนี้ โหลดแผนล่าสุดแล้ว ตรวจแล้วลองอีกครั้ง",
    GANTT_LOCKED: "ติดงานที่ฝ่ายวางแผนล็อกตำแหน่งไว้ ย้ายข้ามหรือเปลี่ยนวันเริ่มของงานนั้นไม่ได้",
    GANTT_STARTED: "งานนี้เริ่มแล้ว พักไว้ หรือเสร็จแล้ว จึงแก้แผนไม่ได้",
    GANTT_REASON_REQUIRED: `กรุณาระบุเหตุผล ${REASON_MIN}–${REASON_MAX} ตัวอักษร`,
    GANTT_NO_CHANGE: "ไม่มีอะไรเปลี่ยนจากแผนเดิม",
    GANTT_INVALID: "ข้อมูลการแก้ไม่ถูกต้อง โหลดหน้าใหม่แล้วลองอีกครั้ง",
  });
  const CODES = Object.keys(MESSAGES);
  const textOf = (error) => [error?.message, error?.details, error?.hint, error?.code].map((part) => String(part ?? "")).join(" ");
  // รหัสของฐานข้อมูลอยู่ใน error.message (หรือ details / hint) · ไม่รู้จัก = ""
  const errorCode = (error) => CODES.find((code) => textOf(error).includes(code)) ?? "";
  const errorText = (code) => MESSAGES[code] ?? "ติดต่อฐานข้อมูลไม่สำเร็จ ลองอีกครั้ง";
  // RPC ยังไม่มีในฐานข้อมูล (PostgREST PGRST202 / Postgres 42883 / ไม่พบฟังก์ชัน)
  const isMissing = (error) => {
    const text = textOf(error);
    return text.includes("PGRST202") || text.includes("42883") || /could not find the function|function .* does not exist/i.test(text);
  };
  const statusOf = (error) => (isMissing(error) ? "unavailable" : ["BOM_FORBIDDEN", "BOM_TEST_MODE_ONLY"].includes(errorCode(error)) ? "forbidden" : "error");

  // ---------- รูปของข้อมูลที่ RPC ตอบ (ตรวจทุกช่อง ไม่เชื่อรูป) ----------
  const arrayOf = (value) => (Array.isArray(value) ? value : []);
  const textOr = (value) => (value === null || value === undefined ? null : String(value));
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function normalizePlan(data) {
    const versions = Object.fromEntries(QUEUE_DEPTS.map((dept) => {
      const value = Number(data?.versions?.[dept] ?? 0);
      return [dept, Number.isSafeInteger(value) && value >= 0 ? value : 0];
    }));
    const plans = arrayOf(data?.plans).filter((row) => row && typeof row === "object" && row.jobId !== null && row.jobId !== undefined && row.jobId !== "").map((row) => {
      const rank = Number(row.rank);
      return {
        jobId: String(row.jobId), dept: String(row.dept ?? ""), rank: row.rank !== null && Number.isInteger(rank) && rank > 0 ? rank : null,
        startNotBefore: DATE_RE.test(String(row.startNotBefore ?? "")) ? String(row.startNotBefore) : null, urgent: row.urgent === true, locked: row.locked === true,
      };
    });
    const changes = arrayOf(data?.changes).filter((row) => row && typeof row === "object" && FIELDS.includes(row.field)).map((row) => ({
      at: Number.isFinite(Date.parse(String(row.at ?? ""))) ? Date.parse(String(row.at)) : null, by: String(row.by ?? ""), dept: String(row.dept ?? ""),
      jobId: String(row.jobId ?? ""), orderId: String(row.orderId ?? ""), field: row.field, from: textOr(row.from), to: textOr(row.to), reason: String(row.reason ?? ""),
    }));
    const pp = data?.rights?.pp === true;
    const depts = pp ? [...QUEUE_DEPTS] : arrayOf(data?.rights?.depts).map(String).filter((dept) => QUEUE_DEPTS.includes(dept));
    // คิวที่รอทำของแต่ละแผนก (private.gantt_queue) ตามลำดับ · ฐานข้อมูลไม่ส่ง = null (หน้าไม่เปิดให้แก้ เพราะสร้าง p_order ที่ตรงกับฐานข้อมูลไม่ได้)
    const raw = data?.queues && typeof data.queues === "object" && !Array.isArray(data.queues) ? data.queues : null;
    const queues = raw ? Object.fromEntries(QUEUE_DEPTS.map((dept) => [dept, [...new Set(arrayOf(raw[dept]).filter((id) => id !== null && id !== undefined && id !== "").map(String))]])) : null;
    return { versions, queues, plans, changes, rights: { pp, depts } };
  }
  function normalizeRates(data) {
    const rates = arrayOf(data?.rates).filter((row) => row?.compound && Number.isFinite(Number(row.minutesPerKg))).map((row) => ({ compound: String(row.compound), minutesPerKg: Number(row.minutesPerKg) }));
    const missing = arrayOf(data?.missing).filter((row) => row?.compound).map((row) => ({ compound: String(row.compound), reason: String(row.reason ?? "") }));
    return { rates, missing };
  }
  // เหตุผลที่ส่ง: ตัดช่องว่างหัวท้าย 3–500 ตัวอักษร (ตรงกับ app_gantt_save) · ไม่ผ่าน = ""
  const cleanReason = (value) => {
    const text = String(value ?? "").trim();
    return text.length >= REASON_MIN && text.length <= REASON_MAX ? text : "";
  };

  // ---------- ตัวโหลด ----------
  // rpc(name, args) คืน { data, error } แบบ supabase-js · owner() = รหัสผู้ใช้ปัจจุบัน (เปลี่ยน = ทิ้งข้อมูล) · now() = เวลาปัจจุบัน (ms)
  function createGanttData({ rpc, owner = () => "", now = () => Date.now() } = {}) {
    const blank = () => ({ status: "idle", error: null, at: 0, data: null, version: 0 });
    let who = null;
    let planState = blank();
    let rateState = blank();
    const inflight = { plan: null, rates: null };
    function checkOwner() {
      let current = "";
      try { current = String(owner() ?? ""); } catch { current = ""; }
      if (current === who) return;
      who = current;
      planState = { ...blank(), version: planState.version + 1 };
      rateState = { ...blank(), version: rateState.version + 1 };
      inflight.plan = null;
      inflight.rates = null;
    }
    async function call(name, args) {
      const result = await rpc(name, args);
      if (result?.error) throw result.error;
      return result?.data ?? null;
    }
    const stale = (state) => state.status === "idle" || (state.status === "ready" && now() - state.at >= MAX_AGE_MS);
    // โหลดหนึ่งชุด: idle / เก่าเกิน = โหลด · unavailable / forbidden / error ไม่โหลดซ้ำเอง (จนกว่าจะสั่ง force หรือเปลี่ยนผู้ใช้)
    function loader(key, name, normalize, get, set) {
      return function load({ force = false } = {}) {
        checkOwner();
        if (inflight[key]) return inflight[key];
        const current = get();
        if (!force && current.status === "ready" && now() - current.at < MAX_AGE_MS) return Promise.resolve(current);
        const version = current.version;
        set({ ...current, status: current.status === "ready" ? "ready" : "loading" });
        inflight[key] = call(name, {}).then((data) => {
          if (get().version === version) set({ ...get(), status: "ready", error: null, at: now(), data: normalize(data) });
        }, (error) => {
          if (get().version === version) set({ ...get(), status: statusOf(error), error, data: null });
        }).then(() => { inflight[key] = null; return get(); });
        return inflight[key];
      };
    }
    const loadPlan = loader("plan", "app_gantt_plan", normalizePlan, () => planState, (next) => { planState = next; });
    const loadRates = loader("rates", "app_gantt_rb_rates", normalizeRates, () => rateState, (next) => { rateState = next; });

    // บันทึกการแก้หนึ่งครั้ง (คิวที่รอทำของแผนกจาก plan().data.queues ที่ย้ายงานหนึ่งแล้ว + ช่องที่เปลี่ยนของงานนั้น + เหตุผล) · คืน { ok: true, version } หรือ { ok: false, code, message }
    // สำเร็จหรือ GANTT_STALE (แผน / งานเปลี่ยนระหว่างนี้) = โหลดแผนใหม่ (รวมคิวใหม่) ก่อนคืน ผู้เรียกจึงวาดหน้าใหม่และสร้าง p_order จากคิวล่าสุดได้ทันที
    async function save({ dept, expectedVersion, order, jobId = null, patch = null, reason }) {
      checkOwner();
      const text = cleanReason(reason);
      if (!text) return { ok: false, code: "GANTT_REASON_REQUIRED", message: errorText("GANTT_REASON_REQUIRED") };
      if (!QUEUE_DEPTS.includes(dept) || !Array.isArray(order)) return { ok: false, code: "GANTT_INVALID", message: errorText("GANTT_INVALID") };
      try {
        const data = await call("app_gantt_save", {
          p_dept: dept, p_expected_version: Number(expectedVersion) || 0, p_order: order.map(String), p_job_id: jobId === null ? null : String(jobId),
          p_patch: patch && Object.keys(patch).length ? patch : null, p_reason: text,
        });
        await loadPlan({ force: true });
        return { ok: true, version: Number(data?.version) || 0 };
      } catch (error) {
        const code = errorCode(error);
        if (code === "GANTT_STALE") await loadPlan({ force: true });
        return { ok: false, code, message: errorText(code) };
      }
    }
    return {
      plan: () => { checkOwner(); return planState; },
      rates: () => { checkOwner(); return rateState; },
      needsPlan: () => { checkOwner(); return !inflight.plan && stale(planState); },
      needsRates: () => { checkOwner(); return !inflight.rates && stale(rateState); },
      loadPlan, loadRates, save,
      reset: () => { who = "\u0000"; checkOwner(); },
    };
  }

  const api = { QUEUE_DEPTS, MESSAGES, REASON_MIN, REASON_MAX, errorCode, errorText, isMissing, statusOf, normalizePlan, normalizeRates, cleanReason, createGanttData };
  if (isNode) { module.exports = api; return; }
  // ตัวที่หน้าใช้: sb / state เป็น global ของ app.js (อ้างตอนเรียกเท่านั้น)
  const shared = createGanttData({
    rpc: (name, args) => sb.rpc(name, args),
    owner: () => { try { return String(state?.employee?.id ?? ""); } catch { return ""; } },
  });
  root.MNP_GANTT_DATA = Object.freeze({ ...api, ...shared });
})(typeof window !== "undefined" ? window : globalThis);
