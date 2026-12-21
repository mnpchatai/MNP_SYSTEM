// แผนผลิต (Gantt เฟส 2–3) — ตัวโหลดแผนที่จัดไว้และตัวบันทึกการแก้ (RPC app_gantt_plan · app_gantt_rb_rates · app_gantt_save ของ 20270114010000) ไว้ในหน่วยความจำของหน้าเท่านั้น
// plan() = { status, data: { versions, queues, plans, changes, rights } } · rates() = { status, data: { rates, missing } } · status: idle / loading / ready / unavailable / forbidden / error
// เฟส 3 (20270115010000): capacity() = { status, data: { groups, items, overtime, machines, rights } } ของ app_gantt_capacity · saveCapacity(kind, payload, reason) = app_gantt_capacity_save
//   ฐานข้อมูลยังไม่มี RPC = unavailable: หน้าไม่มีมุมมองกำลังการผลิตและการตั้งค่า เครื่องคำนวณได้ capacity = null (แบบเฟส 2) · save ส่งคีย์ machineGroup ใน patch ได้
// เฟส 3.1 (20270126010000): เรื่องเครื่องจักร (กลุ่มเครื่อง ค่าตั้งต้นของชิ้น OT กลุ่มเครื่องของงาน) เป็นของผู้จัดการแผนก (แผนกตัวเอง) และผู้จัดการโรงงาน / ผู้ช่วย / admin
//   plan().data.rights.machineDepts = แผนกที่เปลี่ยนกลุ่มเครื่องของงานได้ · capacity().data.rights = { pp, all, depts } (depts ตามที่ฐานข้อมูลส่ง ไม่ขยายจาก pp)
//   unavailable = ฐานข้อมูลยังไม่มี RPC (production ก่อน apply migration): หน้าแผนผลิตเป็นแบบเฟส 1 อ่านอย่างเดียว ไม่มีปุ่มแก้ ไม่มีข้อความเตือน
//   forbidden = BOM_FORBIDDEN / BOM_TEST_MODE_ONLY · error = อื่น ๆ (หน้าบอกเบา ๆ ว่าใช้ลำดับตามกำหนดส่งแทน)
// เฟส 4 M2 (20270129010000): plan().data.baselines = แผนตั้งต้นที่เก็บไว้ [{ jobId, start, finish, savedAt }] (ms) · ฐานเก่าไม่ส่งคีย์ = null (หน้าไม่มีปุ่ม / ชิป / บรรทัดแผนตั้งต้น)
//   rights.baseline = เก็บแผนตั้งต้นได้ (ฝ่ายวางแผน) · saveBaseline({ jobs, reason }) = app_gantt_baseline_save (เก็บทับงานที่มีแล้วต้องมีเหตุผล)
// เฟส 4 M3 (20270130010000): alerts() = { status, data: { test, alerts: [{ at, kind, title, body, url }] } } ของ app_gantt_alerts (โหมดทดสอบ = รายการของบัญชีทดสอบที่สวมอยู่ · โหมดจริง = [])
//   syncAlerts(state) = ส่งสถานะปัจจุบัน (engine.alertState) ให้ app_gantt_alerts_sync · ส่งเมื่อชุดเปลี่ยน หรือชุดเดิมเกิน SYNC_REPEAT_MS · ห่างกันอย่างน้อย SYNC_GAP_MS
//     (ชุดที่มาเร็วกว่ารอส่งชุดล่าสุดเมื่อครบเวลา) · ฐานข้อมูลยังไม่มี RPC / ไม่มีสิทธิ์ = หยุดส่งจนเปลี่ยนผู้ใช้ · ส่งสำเร็จ = รายการแจ้งเตือนของผู้เรียกที่ RPC คืนมา
// งานค้าง (20270220010000): settings() = app_gantt_settings (ค่าตั้งต้นของแผนผลิต · วันพักยางต่อชิ้น · ประวัติ · rights { settings, restDays })
//   actuals() = app_gantt_actuals (ล็อตแรกของ RubberFlow ต่องาน RB · ผลรวมของล็อตยางเส้นยาวต่องาน RB) · forecastInputs() = app_gantt_forecast_inputs (ฝ่ายขายที่อ่าน BOM ไม่ได้)
//   saveSettings / saveRestDays = app_gantt_settings_save / app_gantt_rest_days_save (เหตุผล 3–500 · สำเร็จ = ใช้ค่าที่คืนมาทันที) · ไม่มี RPC = unavailable (หน้าใช้ค่าคงที่)
// เปลี่ยนผู้ใช้ / บัญชีทดสอบ (state.employee.id) = ทิ้งข้อมูลที่ถือไว้ · สิทธิ์จริงตัดสินที่ฐานข้อมูล (rights ที่ RPC ส่งมาใช้แค่ซ่อน / แสดงปุ่ม)
// ไฟล์นี้ไม่แตะ DOM: modules/gantt-pages.js เรียกตอนวาด · เทสต์ด้วย node --test (scripts/tests/gantt-pages.test.mjs ใช้ createGanttData กับ rpc จำลอง)
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const QUEUE_DEPTS = Object.freeze(["RB", "GR", "PT", "BG", "PK"]);
  const MAX_AGE_MS = 60000; // เปิดหน้าอีกครั้งหลังเกินนี้ = โหลดใหม่ (คนอื่นแก้ได้)
  const REASON_MIN = 3;
  const REASON_MAX = 500;
  const FIELDS = Object.freeze(["order", "start_not_before", "urgent", "locked", "machine_group", "group", "item_group", "overtime", "baseline", "days"]);
  const CAPACITY_KINDS = Object.freeze(["group", "item_group", "overtime"]);
  const ALERT_KINDS = Object.freeze(["late", "on_time", "shortage", "overload", "queue", "urgent", "summary"]);
  const SYNC_GAP_MS = 15000;
  const SYNC_REPEAT_MS = 10 * 60000;

  // ---------- รหัสผิดพลาด → ข้อความสั้นภาษาไทย ----------
  const MESSAGES = Object.freeze({
    BOM_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์แก้แผนของแผนกนี้",
    BOM_TEST_MODE_ONLY: "แผนผลิตยังแก้ได้เฉพาะในโหมดทดสอบ",
    GANTT_STALE: "มีคนเปลี่ยนแผนของแผนกนี้ระหว่างนี้ โหลดแผนล่าสุดแล้ว ตรวจแล้วลองอีกครั้ง",
    GANTT_LOCKED: "ติดงานที่ฝ่ายวางแผนล็อกตำแหน่งไว้ ย้ายข้าม เปลี่ยนวันเริ่ม หรือจำนวนวันของงานนั้นไม่ได้",
    GANTT_STARTED: "งานนี้เริ่มแล้ว พักไว้ หรือเสร็จแล้ว จึงแก้แผนไม่ได้",
    GANTT_REASON_REQUIRED: `กรุณาระบุเหตุผล ${REASON_MIN}–${REASON_MAX} ตัวอักษร`,
    GANTT_NO_CHANGE: "ไม่มีอะไรเปลี่ยนจากแผนเดิม",
    GANTT_INVALID: "ข้อมูลการแก้ไม่ถูกต้อง โหลดหน้าใหม่แล้วลองอีกครั้ง",
  });
  // ข้อความของกำลังการผลิต (รหัสเดียวกัน ความหมายต่างบริบท): สิทธิ์ของกลุ่มเครื่อง / OT · ข้อมูลผิด = ชื่อซ้ำ กลุ่มที่ปิดใช้ เครื่องของแผนกอื่น
  const CAPACITY_MESSAGES = Object.freeze({
    BOM_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์ตั้งค่ากลุ่มเครื่องของแผนกนี้",
    GANTT_INVALID: "ข้อมูลไม่ถูกต้อง (ชื่อกลุ่มซ้ำ กลุ่มถูกปิดใช้ หรือเครื่องไม่ใช่ของแผนกนี้) โหลดหน้าใหม่แล้วลองอีกครั้ง",
    GANTT_NO_CHANGE: "ไม่มีอะไรเปลี่ยนจากค่าเดิม",
  });
  // ข้อความของแผนตั้งต้น (app_gantt_baseline_save)
  const BASELINE_MESSAGES = Object.freeze({
    BOM_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์เก็บแผนตั้งต้น",
    GANTT_STALE: "บางงานเปลี่ยนไประหว่างนี้ (ใบถูกยกเลิกหรือยังไม่ปล่อย) โหลดแผนล่าสุดแล้ว ลองอีกครั้ง",
    GANTT_REASON_REQUIRED: `บางงานมีแผนตั้งต้นแล้ว เก็บทับต้องระบุเหตุผล ${REASON_MIN}–${REASON_MAX} ตัวอักษร`,
    GANTT_NO_CHANGE: "แผนตั้งต้นเท่าเดิม ไม่มีอะไรต้องเก็บ",
    GANTT_INVALID: "ข้อมูลแผนตั้งต้นไม่ถูกต้อง โหลดหน้าใหม่แล้วลองอีกครั้ง",
  });
  // ข้อความของค่าตั้งต้นของแผนผลิตและวันพักยาง (app_gantt_settings_save / app_gantt_rest_days_save · 20270220010000)
  const SETTINGS_MESSAGES = Object.freeze({
    BOM_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์แก้ค่านี้",
    GANTT_STALE: "มีคนบันทึกค่านี้พร้อมกัน โหลดค่าล่าสุดแล้ว ตรวจแล้วลองอีกครั้ง",
    GANTT_INVALID: "ค่าไม่ถูกต้อง (จำนวนวัน 0–30 · ค่าตั้งต้นทีละครึ่งวัน · วันพักยางเป็นจำนวนเต็ม) โหลดหน้าใหม่แล้วลองอีกครั้ง",
    GANTT_NO_CHANGE: "ไม่มีอะไรเปลี่ยนจากค่าเดิม",
  });
  // ข้อความของปุ่ม "แจ้งผู้รับผิดชอบ" (app_gantt_notify_dept): รหัสไม่รู้จัก = ข้อความกลาง
  const FACTORY_DEPTS = Object.freeze(["ST", "RB", "SR", "QA", "GR", "PT", "BG", "PK", "WH"]);
  const NOTIFY_MESSAGES = Object.freeze({
    INVALID: "ข้อมูลที่จะแจ้งไม่ถูกต้อง โหลดหน้าใหม่แล้วลองอีกครั้ง",
    UNAVAILABLE: "ยังแจ้งผู้รับผิดชอบไม่ได้ ระบบยังไม่พร้อม",
    BOM_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์แจ้งผู้รับผิดชอบ",
    BOM_TEST_MODE_ONLY: "แจ้งผู้รับผิดชอบได้เฉพาะในโหมดทดสอบ",
    ERROR: "แจ้งไม่สำเร็จ ลองอีกครั้ง",
  });
  const CODES = Object.keys(MESSAGES);
  const textOf = (error) => [error?.message, error?.details, error?.hint, error?.code].map((part) => String(part ?? "")).join(" ");
  // รหัสของฐานข้อมูลอยู่ใน error.message (หรือ details / hint) · ไม่รู้จัก = ""
  const errorCode = (error) => CODES.find((code) => textOf(error).includes(code)) ?? "";
  const errorText = (code) => MESSAGES[code] ?? "ติดต่อฐานข้อมูลไม่สำเร็จ ลองอีกครั้ง";
  const capacityErrorText = (code) => CAPACITY_MESSAGES[code] ?? errorText(code);
  const baselineErrorText = (code) => BASELINE_MESSAGES[code] ?? errorText(code);
  const settingsErrorText = (code) => SETTINGS_MESSAGES[code] ?? errorText(code);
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
  // รหัส (uuid ของกลุ่ม / เครื่อง) เป็นข้อความที่ไม่ว่าง · อื่น ๆ = null
  const idOr = (value) => (typeof value === "string" && value.trim() ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : null);
  const deptsOf = (value) => arrayOf(value).map(String).filter((dept) => QUEUE_DEPTS.includes(dept));
  // สิทธิ์ของแผน (app_gantt_plan): pp = จัดคิว ตั้งด่วน ล็อกได้ทุกแผนก · depts = แผนกที่จัดคิวได้ (pp = ทุกแผนก)
  //   machineDepts (20270126010000) = แผนกที่เปลี่ยนกลุ่มเครื่องของงานได้ · ฐานเก่าไม่ส่ง = [] (ไม่มีช่องเลือกกลุ่มเครื่อง)
  //   baseline (20270129010000) = เก็บแผนตั้งต้นได้ · ฐานเก่าไม่ส่ง = false
  const rightsOf = (data) => {
    const pp = data?.rights?.pp === true;
    return { pp, depts: pp ? [...QUEUE_DEPTS] : deptsOf(data?.rights?.depts), machineDepts: deptsOf(data?.rights?.machineDepts), baseline: data?.rights?.baseline === true };
  };
  // เวลา ISO หรือมิลลิวินาที (app_gantt_forecast_inputs ส่งเป็นมิลลิวินาทีแบบ app_bom_master)
  const msOrNull = (value) => {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const ms = Date.parse(String(value ?? ""));
    return Number.isFinite(ms) ? ms : null;
  };
  // แผนตั้งต้น (app_gantt_plan().baselines): ฐานเก่าไม่มีคีย์ = null · แถวที่ผิดรูป (ไม่มีรหัส / เวลาอ่านไม่ได้ / เสร็จก่อนเริ่ม / รหัสซ้ำ) ทิ้ง
  const baselinesOf = (data) => {
    if (!Array.isArray(data?.baselines)) return null;
    const seen = new Set();
    return data.baselines.filter((row) => row && typeof row === "object").map((row) => {
      const jobId = idOr(row.jobId);
      const start = msOrNull(row.plannedStart);
      const finish = msOrNull(row.plannedFinish);
      if (!jobId || seen.has(jobId) || start === null || finish === null || finish < start) return null;
      seen.add(jobId);
      return { jobId, start, finish, savedAt: msOrNull(row.savedAt) };
    }).filter(Boolean);
  };
  // สิทธิ์ของกำลังการผลิต (app_gantt_capacity): depts = แผนกที่ตั้งค่ากลุ่มเครื่อง ค่าตั้งต้นของชิ้น และ OT ได้ตามที่ฐานข้อมูลส่ง (ไม่ขยายจาก pp:
  //   ฝ่ายวางแผนไม่แก้เรื่องเครื่องจักรตั้งแต่ 20270126010000) · all = ทุกแผนก (ผู้จัดการโรงงาน / ผู้ช่วย / admin) · pp = สิทธิ์จัดคิว (บอกไว้เฉย ๆ)
  const capacityRightsOf = (data) => {
    const all = data?.rights?.all === true;
    return { pp: data?.rights?.pp === true, all, depts: all ? [...QUEUE_DEPTS] : deptsOf(data?.rights?.depts) };
  };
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
        machineGroupId: idOr(row.machineGroupId),
        // จำนวนวันทำงานที่กำหนดเอง (20270221010000): จำนวนเต็ม 1–120 · ไม่มี / ผิดรูป = null (ตามคำนวณ)
        manualDays: typeof row.manualDays === "number" && Number.isInteger(row.manualDays) && row.manualDays >= 1 && row.manualDays <= 120 ? row.manualDays : null,
      };
    });
    const changes = arrayOf(data?.changes).filter((row) => row && typeof row === "object" && FIELDS.includes(row.field)).map((row) => ({
      at: Number.isFinite(Date.parse(String(row.at ?? ""))) ? Date.parse(String(row.at)) : null, by: String(row.by ?? ""), dept: String(row.dept ?? ""),
      jobId: String(row.jobId ?? ""), orderId: String(row.orderId ?? ""), field: row.field, from: textOr(row.from), to: textOr(row.to), reason: String(row.reason ?? ""),
      subject: row.subject === null || row.subject === undefined || row.subject === "" ? null : String(row.subject),
    }));
    const rights = rightsOf(data);
    // คิวที่รอทำของแต่ละแผนก (private.gantt_queue) ตามลำดับ · ฐานข้อมูลไม่ส่ง = null (หน้าไม่เปิดให้แก้ เพราะสร้าง p_order ที่ตรงกับฐานข้อมูลไม่ได้)
    const raw = data?.queues && typeof data.queues === "object" && !Array.isArray(data.queues) ? data.queues : null;
    const queues = raw ? Object.fromEntries(QUEUE_DEPTS.map((dept) => [dept, [...new Set(arrayOf(raw[dept]).filter((id) => id !== null && id !== undefined && id !== "").map(String))]])) : null;
    // manualDays = ฐานข้อมูลรับการกำหนดจำนวนวันเองแล้ว (20270221010000 ส่ง true) · ฐานข้อมูลเดิม = false (หน้าไม่เปิดให้ลาก / ไม่มีช่องจำนวนวัน)
    return { versions, queues, plans, changes, rights, baselines: baselinesOf(data), manualDays: data?.manualDays === true };
  }
  // กำลังการผลิต (app_gantt_capacity): กลุ่มเครื่อง (รวมที่ปิดใช้) · ค่าตั้งต้นของชิ้น · OT · เครื่องที่เลือกได้ (เฉพาะแผนกที่แก้ได้) · สิทธิ์
  //   ทุกช่องตรวจรูป: แผนกต้องเป็นแผนกที่มีคิว · จำนวนเครื่องจำนวนเต็ม 1–200 · OT ทีละ 0.5 ชม. 0.5–8 · แถวที่ผิดรูปทิ้ง
  function normalizeCapacity(data) {
    const queueDept = (value) => (QUEUE_DEPTS.includes(String(value ?? "")) ? String(value) : null);
    const seen = new Set();
    const groups = arrayOf(data?.groups).filter((row) => row && typeof row === "object").map((row) => {
      const id = idOr(row.id);
      const dept = queueDept(row.dept);
      const units = Number(row.units);
      const sort = Number(row.sort);
      const name = String(row.name ?? "").trim();
      if (!id || !dept || !name || seen.has(id) || !Number.isInteger(units) || units < 1 || units > 200) return null;
      seen.add(id);
      return {
        id, dept, name, units, machineIds: [...new Set(arrayOf(row.machineIds).map(idOr).filter(Boolean))], active: row.active !== false,
        sort: row.sort !== null && row.sort !== undefined && Number.isInteger(sort) ? sort : null,
      };
    }).filter(Boolean);
    const items = arrayOf(data?.items).filter((row) => row && queueDept(row.dept) && String(row.itemCode ?? "").trim() && idOr(row.groupId))
      .map((row) => ({ dept: String(row.dept), itemCode: String(row.itemCode).trim(), groupId: idOr(row.groupId) }));
    const overtime = arrayOf(data?.overtime).filter((row) => row && idOr(row.groupId) && DATE_RE.test(String(row.date ?? "")))
      .map((row) => ({ groupId: idOr(row.groupId), date: String(row.date), hours: Number(row.hours), reason: String(row.reason ?? "") }))
      .filter((row) => row.hours > 0 && row.hours <= 8 && Number.isInteger(row.hours * 2));
    const machines = arrayOf(data?.machines).filter((row) => row && idOr(row.id) && queueDept(row.dept))
      .map((row) => ({ id: idOr(row.id), code: String(row.code ?? ""), name: String(row.name ?? ""), dept: String(row.dept) }));
    return { groups, items, overtime, machines, rights: capacityRightsOf(data) };
  }
  // รายการแจ้งเตือน (app_gantt_alerts / app_gantt_alerts_sync): แถวที่ไม่มีหัวข้อทิ้ง · ไม่เกิน 30 แถว · ชนิดที่ไม่รู้จัก = "event"
  //   url (M3.1 · 20270131010000) = ลิงก์ของแจ้งเตือน (/pp/gantt · /sa/order/<เลขใบ> · /sa/orders) · ฐานเก่า / ไม่ใช่ข้อความ / ยาวเกิน 300 = null
  function normalizeAlerts(data) {
    const alerts = arrayOf(data?.alerts).filter((row) => row && typeof row === "object" && String(row.title ?? "").trim()).slice(0, 30).map((row) => ({
      at: msOrNull(row.at), kind: ALERT_KINDS.includes(row.kind) ? row.kind : "event", title: String(row.title).trim().slice(0, 200), body: String(row.body ?? "").slice(0, 2000),
      url: typeof row.url === "string" && row.url.length > 0 && row.url.length <= 300 ? row.url : null,
    }));
    return { test: data?.test === true, alerts };
  }
  // ลายเซ็นของชุดสถานะสำหรับตัดสินว่า "ชุดเปลี่ยน" (ส่งทันที) · เฉพาะกุญแจและค่าที่เปลี่ยนเป็นขั้น (วันที่ช้า แผนก จำนวนรหัส สัปดาห์)
  //   ไม่รวมค่าที่ไหลตามเวลา (เวลาเริ่มตามแผนของงานที่เริ่มได้ทันที = ตอนนี้ · ภาระ %) → ค่าล่าสุดของสองช่องนี้ไปถึงฐานข้อมูลในรอบส่งซ้ำทุก SYNC_REPEAT_MS
  function alertsKey(state) {
    const late = state.late == null ? null : arrayOf(state.late).map((row) => [row?.order, row?.daysLate, arrayOf(row?.depts)]);
    const shortage = state.shortage == null ? null : [arrayOf(state.shortage.sources), arrayOf(state.shortage.items).map((row) => [row?.job, row?.source, row?.codes])];
    const overload = state.overload == null ? null : arrayOf(state.overload).map((row) => [row?.group, row?.week, row?.weeks]);
    return JSON.stringify([late, shortage, overload]);
  }
  function normalizeRates(data) {
    const rates = arrayOf(data?.rates).filter((row) => row?.compound && Number.isFinite(Number(row.minutesPerKg))).map((row) => ({ compound: String(row.compound), minutesPerKg: Number(row.minutesPerKg) }));
    const missing = arrayOf(data?.missing).filter((row) => row?.compound).map((row) => ({ compound: String(row.compound), reason: String(row.reason ?? "") }));
    return { rates, missing };
  }
  // ---------- งานค้างของแผนผลิต (20270220010000) ----------
  // ค่าตั้งต้นของแผนผลิต: วันคงที่ของ ST / SR / QA / WH และวันสำรองของ RB / GR / PT / BG / PK (0–30 ทีละ 0.5) · วันพักยางต่อชิ้น (จำนวนเต็ม 0–30 · ไม่ตั้ง = 4)
  const FIXED_DEFAULT = Object.freeze({ ST: 1, SR: 1, QA: 1, WH: 1 });
  const FALLBACK_DEFAULT = Object.freeze({ RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 });
  const DEFAULT_REST_DAYS = 4;
  const MAX_SETTING_DAYS = 30;
  const SETTING_KINDS = Object.freeze(["rest_days", "settings"]);
  const HISTORY_MAX = 100;
  const numberOr = (value) => (value === null || value === undefined || value === "" || typeof value === "boolean" ? NaN : Number(value));
  // วันทีละครึ่งวัน 0–30 · ไม่ใช่ = null
  const halfDay = (value) => { const n = numberOr(value); return Number.isFinite(n) && n >= 0 && n <= MAX_SETTING_DAYS && Number.isInteger(n * 2) ? n : null; };
  // วันเต็ม 0–30 · ไม่ใช่ = null
  const wholeDay = (value) => { const n = numberOr(value); return Number.isInteger(n) && n >= 0 && n <= MAX_SETTING_DAYS ? n : null; };
  const daysOf = (given, defaults) => Object.fromEntries(Object.keys(defaults).map((key) => [key, halfDay(given?.[key]) ?? defaults[key]]));
  // ค่าเก่า / ใหม่ในประวัติ: วันพักยาง = ตัวเลขหรือ null (กลับเป็นค่าตั้งต้น) · ค่าตั้งต้น = { fixedDays, fallbackDays } เฉพาะช่องที่อ่านได้
  function historyValue(kind, value) {
    if (kind === "rest_days") return wholeDay(value);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const part = (given, keys) => Object.fromEntries(keys.map((key) => [key, halfDay(given?.[key])]).filter(([, days]) => days !== null));
    return { fixedDays: part(value.fixedDays, Object.keys(FIXED_DEFAULT)), fallbackDays: part(value.fallbackDays, Object.keys(FALLBACK_DEFAULT)) };
  }
  // app_gantt_settings() → { fixedDays, fallbackDays, restDays: { รหัส: วัน }, defaultRestDays, history (ใหม่สุดก่อน ไม่เกิน 100), rights: { settings, restDays } }
  //   ช่องที่ผิดรูปใช้ค่าตั้งต้น · แถวประวัติที่ชนิดไม่รู้จักทิ้ง
  function normalizeSettings(data) {
    const restDays = {};
    const raw = data?.restDays && typeof data.restDays === "object" && !Array.isArray(data.restDays) ? data.restDays : {};
    for (const [code, days] of Object.entries(raw)) {
      const value = wholeDay(days);
      if (String(code).trim() && value !== null) restDays[String(code)] = value;
    }
    const history = arrayOf(data?.history).filter((row) => row && typeof row === "object" && SETTING_KINDS.includes(row.kind)).slice(0, HISTORY_MAX).map((row) => ({
      at: msOrNull(row.at), actorName: String(row.actorName ?? ""), kind: row.kind, itemCode: row.itemCode === null || row.itemCode === undefined || row.itemCode === "" ? null : String(row.itemCode),
      oldValue: historyValue(row.kind, row.oldValue), newValue: historyValue(row.kind, row.newValue), reason: String(row.reason ?? ""),
    }));
    return {
      fixedDays: daysOf(data?.fixedDays, FIXED_DEFAULT), fallbackDays: daysOf(data?.fallbackDays, FALLBACK_DEFAULT), restDays,
      defaultRestDays: wholeDay(data?.defaultRestDays) ?? DEFAULT_REST_DAYS, history,
      rights: { settings: data?.rights?.settings === true, restDays: data?.rights?.restDays === true },
    };
  }
  // app_gantt_actuals() → { rbLotStarts: { jobId: ms }, rod: { jobId: { srFirstAt, srLastAt, srPending, qaReleaseAt, qaBlocked } } } (เวลาเป็น ms)
  //   rod = ผลรวมต่องาน RB ที่ฐานข้อมูลคำนวณ (ไม่มีผลวัด สถานะ คำตัดสิน เลขล็อต หรือจำนวนล็อต) · คีย์อื่นที่ส่งมาทิ้ง
  function normalizeActuals(data) {
    const rbLotStarts = {};
    const raw = data?.rbLotStarts && typeof data.rbLotStarts === "object" && !Array.isArray(data.rbLotStarts) ? data.rbLotStarts : {};
    for (const [jobId, at] of Object.entries(raw)) {
      const ms = msOrNull(at);
      if (String(jobId).trim() && ms !== null) rbLotStarts[String(jobId)] = ms;
    }
    const rod = {};
    const rawRod = data?.rod && typeof data.rod === "object" && !Array.isArray(data.rod) ? data.rod : {};
    for (const [jobId, row] of Object.entries(rawRod)) {
      if (!String(jobId).trim() || !row || typeof row !== "object" || Array.isArray(row)) continue;
      rod[String(jobId)] = {
        srFirstAt: msOrNull(row.srFirstAt), srLastAt: msOrNull(row.srLastAt), srPending: row.srPending === true,
        qaReleaseAt: msOrNull(row.qaReleaseAt), qaBlocked: row.qaBlocked === true,
      };
    }
    return { rbLotStarts, rod };
  }
  // app_gantt_forecast_inputs() (ฝ่ายขายที่อ่าน BOM ไม่ได้) → ใบ งาน เป้า แผน ผลรายวัน การส่งงาน รูปเดียวกับ store ของ BOM (เวลาเป็น ms) · ไม่มีชื่อสูตร น้ำหนัก ราคา หรือชื่อคน
  //   งานมี rbMinutes (นาทีมาตรฐานของทั้ง qtyPlanned · null = ไม่มีมาตรฐาน · เครื่องคำนวณคิดตามจำนวนที่เหลือ) แทนสูตร / น้ำหนักที่ฝ่ายขายไม่เห็น
  //   linked = งานผูก WO ของ RubberFlow แล้ว → externalRef { woId: null } (เครื่องคำนวณดูแค่ว่ามี · ไม่รู้สถานะ WO = ไม่นับว่าเริ่ม)
  //   grConfig = แถวที่บันทึกไว้เท่านั้น (แผนกที่ไม่มีแถว = ค่าตั้งต้นของ rules.grConfig ตอนวาด)
  function normalizeForecastInputs(data) {
    const text = (value) => (value === null || value === undefined ? "" : String(value));
    const num = (value) => { const n = numberOr(value); return Number.isFinite(n) ? n : 0; };
    const orders = arrayOf(data?.orders).filter((row) => row && idOr(row.id)).map((row) => ({
      id: idOr(row.id), status: text(row.status), whDue: msOrNull(row.whDue), orderedAt: msOrNull(row.orderedAt), completedAt: msOrNull(row.completedAt), customer: text(row.customer),
    }));
    const jobs = arrayOf(data?.jobs).filter((row) => row && idOr(row.id)).map((row) => {
      const minutes = numberOr(row.rbMinutes);
      return {
        id: idOr(row.id), orderId: idOr(row.orderId), dept: text(row.dept), itemCode: text(row.itemCode), name: text(row.itemCode), kind: "", uom: "",
        qtyPlanned: num(row.qtyPlanned), qtyDone: num(row.qtyDone), qtyReject: num(row.qtyReject), status: text(row.status) || "queued", externalRef: row.linked === true ? { woId: null } : null,
        doneAt: msOrNull(row.doneAt), dueAt: msOrNull(row.dueAt), createdAt: msOrNull(row.createdAt),
        reports: arrayOf(row.reports).filter((report) => report && typeof report === "object").map((report) => ({ at: msOrNull(report.at), kind: report.kind === null || report.kind === undefined ? null : String(report.kind) })),
        rbMinutes: Number.isFinite(minutes) && minutes >= 0 ? minutes : null,
      };
    });
    const grConfig = arrayOf(data?.grConfig).filter((row) => row && typeof row === "object" && text(row.dept)).map((row) => ({
      dept: text(row.dept), steps: arrayOf(row.steps).filter((step) => step && typeof step === "object"),
      targets: arrayOf(row.targets).filter((target) => target && text(target.itemCode) && text(target.stepCode) && numberOr(target.perHour) > 0)
        .map((target) => ({ itemCode: text(target.itemCode), stepCode: text(target.stepCode), perHour: Number(target.perHour), people: 1 })),
    }));
    const grPlans = arrayOf(data?.grPlans).filter((row) => row && idOr(row.jobId)).map((row) => ({ jobId: idOr(row.jobId), steps: arrayOf(row.steps).filter((step) => step && typeof step === "object") }));
    const grRecords = arrayOf(data?.grRecords).filter((row) => row && idOr(row.jobId)).map((row) => ({ jobId: idOr(row.jobId), workDate: text(row.workDate), createdAt: msOrNull(row.createdAt), status: text(row.status) }));
    const grHandovers = arrayOf(data?.grHandovers).filter((row) => row && idOr(row.jobId)).map((row) => ({ jobId: idOr(row.jobId), sentAt: msOrNull(row.sentAt), status: text(row.status) }));
    return { orders, jobs, grConfig, grPlans, grRecords, grHandovers };
  }
  // ค่าที่จะส่งให้ app_gantt_settings_save: ครบทุกช่อง เป็นวันทีละครึ่งวัน 0–30 · ไม่ครบ / ผิด = null
  function settingsPayload(fixedDays, fallbackDays) {
    const exact = (given, defaults) => {
      if (!given || typeof given !== "object" || Array.isArray(given)) return null;
      const keys = Object.keys(defaults);
      if (Object.keys(given).length !== keys.length || !keys.every((key) => halfDay(given[key]) !== null)) return null;
      return Object.fromEntries(keys.map((key) => [key, halfDay(given[key])]));
    };
    const fixed = exact(fixedDays, FIXED_DEFAULT);
    const fallback = exact(fallbackDays, FALLBACK_DEFAULT);
    return fixed && fallback ? { fixedDays: fixed, fallbackDays: fallback } : null;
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
    let capState = blank();
    let alertsState = blank();
    let settingsState = blank();
    let actualsState = blank();
    let forecastState = blank();
    const inflight = { plan: null, rates: null, capacity: null, alerts: null, settings: null, actuals: null, forecast: null };
    // การส่งสถานะแจ้งเตือน: ลายเซ็น / เวลาของครั้งล่าสุดที่สำเร็จ · ชุดที่รอส่ง · หยุดส่ง (ไม่มี RPC / ไม่มีสิทธิ์) · ผู้ฟังเมื่อส่งชุดที่รอสำเร็จ
    const blankSync = () => ({ signature: "", sending: "", at: 0, busy: false, pending: null, timer: null, off: false, listener: null });
    let sync = blankSync();
    function checkOwner() {
      let current = "";
      try { current = String(owner() ?? ""); } catch { current = ""; }
      if (current === who) return;
      who = current;
      planState = { ...blank(), version: planState.version + 1 };
      rateState = { ...blank(), version: rateState.version + 1 };
      capState = { ...blank(), version: capState.version + 1 };
      alertsState = { ...blank(), version: alertsState.version + 1 };
      settingsState = { ...blank(), version: settingsState.version + 1 };
      actualsState = { ...blank(), version: actualsState.version + 1 };
      forecastState = { ...blank(), version: forecastState.version + 1 };
      inflight.settings = null;
      inflight.actuals = null;
      inflight.forecast = null;
      inflight.plan = null;
      inflight.rates = null;
      inflight.capacity = null;
      inflight.alerts = null;
      if (sync.timer && typeof clearTimeout === "function") clearTimeout(sync.timer);
      sync = blankSync();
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
    const loadCapacity = loader("capacity", "app_gantt_capacity", normalizeCapacity, () => capState, (next) => { capState = next; });
    const loadAlerts = loader("alerts", "app_gantt_alerts", normalizeAlerts, () => alertsState, (next) => { alertsState = next; });
    // งานค้าง (20270220010000): ค่าตั้งต้น + วันพักยาง · เวลาจริงของ RB / SR / QA · ข้อมูลคาดการณ์ของฝ่ายขาย · ไม่มี RPC = unavailable (หน้าใช้ค่าคงที่ / ทางเดิม)
    const loadSettings = loader("settings", "app_gantt_settings", normalizeSettings, () => settingsState, (next) => { settingsState = next; });
    const loadActuals = loader("actuals", "app_gantt_actuals", normalizeActuals, () => actualsState, (next) => { actualsState = next; });
    const loadForecastInputs = loader("forecast", "app_gantt_forecast_inputs", normalizeForecastInputs, () => forecastState, (next) => { forecastState = next; });

    // บันทึกค่าตั้งต้นของแผนผลิต / วันพักยางของชิ้น · คืน { ok: true } หรือ { ok: false, code, message } · สำเร็จ = ใช้ค่าที่ RPC คืน (รวมประวัติล่าสุด) ทันที
    async function saveSettingsCall(name, args) {
      const version = settingsState.version;
      try {
        const data = await call(name, args);
        if (settingsState.version === version) settingsState = { ...settingsState, status: "ready", error: null, at: now(), data: normalizeSettings(data) };
        return { ok: true };
      } catch (error) {
        const code = errorCode(error);
        if (code === "GANTT_STALE") await loadSettings({ force: true }); // มีคนบันทึกพร้อมกัน: ใช้ค่าล่าสุดก่อนให้ลองใหม่
        return { ok: false, code, message: settingsErrorText(code) };
      }
    }
    // fixedDays = { ST, SR, QA, WH } · fallbackDays = { RB, GR, PT, BG, PK } (ครบทุกช่อง 0–30 ทีละ 0.5) · reason 3–500
    async function saveSettings({ fixedDays, fallbackDays, reason } = {}) {
      checkOwner();
      const text = cleanReason(reason);
      if (!text) return { ok: false, code: "GANTT_REASON_REQUIRED", message: settingsErrorText("GANTT_REASON_REQUIRED") };
      const payload = settingsPayload(fixedDays, fallbackDays);
      if (!payload) return { ok: false, code: "GANTT_INVALID", message: settingsErrorText("GANTT_INVALID") };
      return saveSettingsCall("app_gantt_settings_save", { p_fixed_days: payload.fixedDays, p_fallback_days: payload.fallbackDays, p_reason: text });
    }
    // restDays = จำนวนเต็ม 0–30 หรือ null (กลับเป็นค่าตั้งต้น 4 วัน) · reason 3–500
    async function saveRestDays({ itemCode, restDays, reason } = {}) {
      checkOwner();
      const text = cleanReason(reason);
      if (!text) return { ok: false, code: "GANTT_REASON_REQUIRED", message: settingsErrorText("GANTT_REASON_REQUIRED") };
      const code = String(itemCode ?? "").trim();
      const days = restDays === null ? null : wholeDay(restDays);
      if (!code || (restDays !== null && days === null)) return { ok: false, code: "GANTT_INVALID", message: settingsErrorText("GANTT_INVALID") };
      return saveSettingsCall("app_gantt_rest_days_save", { p_item_code: code, p_rest_days: days, p_reason: text });
    }

    // ส่งสถานะแจ้งเตือน · คืน { ok, sent, changed?, deferred?, code? } · changed = รายการแจ้งเตือนของผู้เรียกเปลี่ยน (หน้าวาดใหม่เฉพาะตอนนี้)
    // listener = เรียกเมื่อชุดที่รอส่งภายหลังสำเร็จ "และ" รายการเปลี่ยน (ไม่เช่นนั้นการวาดใหม่ → ส่งใหม่ → วาดใหม่ วนไม่จบ)
    // เทียบชุดด้วย alertsKey (ไม่รวมค่าที่ไหลตามเวลา) · ชุดเดียวกับที่กำลังส่ง / ส่งแล้วภายใน SYNC_REPEAT_MS = ไม่ส่ง
    function syncAlerts(state, { listener = null } = {}) {
      checkOwner();
      if (listener) sync.listener = listener;
      if (sync.off || !state || typeof state !== "object" || Array.isArray(state)) return Promise.resolve({ ok: false, sent: false });
      let signature = "";
      try { signature = alertsKey(state); } catch { return Promise.resolve({ ok: false, sent: false }); }
      const at = now();
      // ชุดล่าสุดเท่ากับที่ส่งแล้ว / กำลังส่ง = ทิ้งชุดที่รอ (A → B → A ภายในช่วงรอ ต้องไม่ส่ง B ที่เก่าแล้ว)
      if (signature === sync.signature && at - sync.at < SYNC_REPEAT_MS) { sync.pending = null; return Promise.resolve({ ok: true, sent: false }); }
      if (sync.busy && signature === sync.sending) { sync.pending = null; return Promise.resolve({ ok: true, sent: false }); }
      if (sync.busy || (sync.at && at - sync.at < SYNC_GAP_MS)) {
        sync.pending = state;
        if (!sync.timer && typeof setTimeout === "function") {
          const owner = sync;
          owner.timer = setTimeout(() => {
            owner.timer = null;
            if (sync !== owner || !owner.pending) return;
            const next = owner.pending;
            owner.pending = null;
            syncAlerts(next).then((done) => { if (done.changed && sync === owner) owner.listener?.(); }, () => {});
          }, Math.max(1000, (sync.at || at) + SYNC_GAP_MS - at));
          owner.timer?.unref?.();
        }
        return Promise.resolve({ ok: true, sent: false, deferred: true });
      }
      const owner = sync;
      owner.busy = true;
      owner.sending = signature;
      owner.pending = null;
      return call("app_gantt_alerts_sync", { p_state: state }).then((data) => {
        if (sync !== owner) return { ok: false, sent: false };
        owner.signature = signature;
        owner.at = now();
        const list = normalizeAlerts(data);
        const before = JSON.stringify(alertsState.data?.alerts ?? null);
        const test = alertsState.data?.test === true || list.alerts.length > 0;
        alertsState = { ...alertsState, status: "ready", error: null, at: now(), data: { test, alerts: list.alerts } };
        return { ok: true, sent: true, changed: JSON.stringify(list.alerts) !== before };
      }, (error) => {
        if (sync !== owner) return { ok: false, sent: false };
        owner.at = now();
        const status = statusOf(error);
        if (status !== "error") owner.off = true; // ไม่มี RPC / ไม่มีสิทธิ์ (เช่น ฝ่ายขาย) = หยุดส่ง
        return { ok: false, sent: false, code: errorCode(error) || status };
      }).finally(() => { owner.busy = false; owner.sending = ""; });
    }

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
    // บันทึกกำลังการผลิตหนึ่งครั้ง (kind = group / item_group / overtime · payload ตาม app_gantt_capacity_save · เหตุผล 3–500) · คืน { ok: true } หรือ { ok: false, code, message }
    //   สำเร็จ = ใช้กำลังการผลิตที่ RPC คืน (ล่าสุดหลังบันทึก) ทันที แล้วโหลดแผนใหม่ (ประวัติการแก้มีแถวใหม่) ก่อนคืน
    async function saveCapacity(kind, payload, reason) {
      checkOwner();
      const text = cleanReason(reason);
      if (!text) return { ok: false, code: "GANTT_REASON_REQUIRED", message: capacityErrorText("GANTT_REASON_REQUIRED") };
      if (!CAPACITY_KINDS.includes(kind) || !payload || typeof payload !== "object" || Array.isArray(payload)) return { ok: false, code: "GANTT_INVALID", message: capacityErrorText("GANTT_INVALID") };
      const version = capState.version;
      try {
        const data = await call("app_gantt_capacity_save", { p_kind: kind, p_payload: payload, p_reason: text });
        if (capState.version === version) capState = { ...capState, status: "ready", error: null, at: now(), data: normalizeCapacity(data) };
        await loadPlan({ force: true });
        return { ok: true };
      } catch (error) {
        const code = errorCode(error);
        return { ok: false, code, message: capacityErrorText(code) };
      }
    }
    // เก็บแผนตั้งต้น: jobs = [{ jobId, plannedStart, plannedFinish }] (ms ของแผนวันนี้) · reason = เหตุผลเมื่อเก็บทับ (ว่าง = เก็บเฉพาะงานที่ยังไม่มี)
    //   คืน { ok: true, saved, replaced } หรือ { ok: false, code, message } · สำเร็จหรือ GANTT_STALE = โหลดแผนใหม่ก่อนคืน
    async function saveBaseline({ jobs, reason = "" } = {}) {
      checkOwner();
      const raw = String(reason ?? "").trim();
      const text = raw ? cleanReason(raw) : "";
      if (raw && !text) return { ok: false, code: "GANTT_REASON_REQUIRED", message: baselineErrorText("GANTT_REASON_REQUIRED") };
      const rows = arrayOf(jobs).map((row) => ({ jobId: idOr(row?.jobId), start: Number(row?.plannedStart), finish: Number(row?.plannedFinish) }));
      if (!rows.length || rows.length > 5000 || rows.some((row) => !row.jobId || !Number.isFinite(row.start) || !Number.isFinite(row.finish) || row.finish < row.start)) {
        return { ok: false, code: "GANTT_INVALID", message: baselineErrorText("GANTT_INVALID") };
      }
      try {
        const data = await call("app_gantt_baseline_save", {
          p_jobs: rows.map((row) => ({ jobId: row.jobId, plannedStart: new Date(row.start).toISOString(), plannedFinish: new Date(row.finish).toISOString() })),
          p_reason: text || null,
        });
        await loadPlan({ force: true });
        return { ok: true, saved: Number(data?.saved) || 0, replaced: Number(data?.replaced) || 0 };
      } catch (error) {
        const code = errorCode(error);
        if (code === "GANTT_STALE" || (code === "GANTT_REASON_REQUIRED" && !text)) await loadPlan({ force: true });
        return { ok: false, code, message: baselineErrorText(code) };
      }
    }
    // แจ้งผู้รับผิดชอบของจุดที่ติดปัญหา / รอจัดการในผังสายการผลิต (app_gantt_notify_dept ของฐานข้อมูล · สิทธิ์และกันแจ้งซ้ำในวันเดียวตัดสินที่ฐานข้อมูล)
    //   คืน { ok: true, duplicate } หรือ { ok: false, code, unavailable, message } · ฐานข้อมูลยังไม่มี RPC = unavailable (ข้อความบอกว่ายังใช้ไม่ได้)
    async function notifyFactory({ orderId, dept } = {}) {
      checkOwner();
      const id = idOr(orderId);
      if (!id || !FACTORY_DEPTS.includes(dept)) return { ok: false, code: "INVALID", unavailable: false, message: NOTIFY_MESSAGES.INVALID };
      try {
        const data = await call("app_gantt_notify_dept", { p_order: id, p_dept: dept });
        return { ok: true, duplicate: data?.duplicate === true };
      } catch (error) {
        const unavailable = isMissing(error);
        const code = unavailable ? "UNAVAILABLE" : errorCode(error) || (/FACTORY_NOTIFY_[A-Z_]+/.exec(textOf(error))?.[0] ?? "");
        return { ok: false, code, unavailable, message: NOTIFY_MESSAGES[code] ?? NOTIFY_MESSAGES.ERROR };
      }
    }
    return {
      plan: () => { checkOwner(); return planState; },
      rates: () => { checkOwner(); return rateState; },
      capacity: () => { checkOwner(); return capState; },
      alerts: () => { checkOwner(); return alertsState; },
      needsPlan: () => { checkOwner(); return !inflight.plan && stale(planState); },
      needsRates: () => { checkOwner(); return !inflight.rates && stale(rateState); },
      needsCapacity: () => { checkOwner(); return !inflight.capacity && stale(capState); },
      needsAlerts: () => { checkOwner(); return !inflight.alerts && stale(alertsState); },
      settings: () => { checkOwner(); return settingsState; },
      actuals: () => { checkOwner(); return actualsState; },
      forecastInputs: () => { checkOwner(); return forecastState; },
      needsSettings: () => { checkOwner(); return !inflight.settings && stale(settingsState); },
      needsActuals: () => { checkOwner(); return !inflight.actuals && stale(actualsState); },
      needsForecastInputs: () => { checkOwner(); return !inflight.forecast && stale(forecastState); },
      loadPlan, loadRates, loadCapacity, loadAlerts, loadSettings, loadActuals, loadForecastInputs, notifyFactory, save, saveCapacity, saveBaseline, saveSettings, saveRestDays, syncAlerts,
      reset: () => { who = "\u0000"; checkOwner(); },
    };
  }

  const api = {
    QUEUE_DEPTS, FACTORY_DEPTS, NOTIFY_MESSAGES, MESSAGES, CAPACITY_MESSAGES, BASELINE_MESSAGES, SETTINGS_MESSAGES, CAPACITY_KINDS, ALERT_KINDS, SYNC_GAP_MS, SYNC_REPEAT_MS, REASON_MIN, REASON_MAX, errorCode, errorText, capacityErrorText, baselineErrorText, settingsErrorText, isMissing, statusOf,
    FIXED_DEFAULT, FALLBACK_DEFAULT, DEFAULT_REST_DAYS, MAX_SETTING_DAYS, halfDay, wholeDay,
    normalizePlan, normalizeRates, normalizeCapacity, normalizeAlerts, normalizeSettings, normalizeActuals, normalizeForecastInputs, settingsPayload, alertsKey, cleanReason, createGanttData,
  };
  if (isNode) { module.exports = api; return; }
  // ตัวที่หน้าใช้: sb / state เป็น global ของ app.js (อ้างตอนเรียกเท่านั้น)
  const shared = createGanttData({
    rpc: (name, args) => sb.rpc(name, args),
    owner: () => { try { return String(state?.employee?.id ?? ""); } catch { return ""; } },
  });
  root.MNP_GANTT_DATA = Object.freeze({ ...api, ...shared });
})(typeof window !== "undefined" ? window : globalThis);
