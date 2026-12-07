// งานของระบบสำนักงาน (ใบสั่งงาน IT, ใบแจ้งซ่อม IT, โมดูลถัด ๆ ไป) บนหน้าแรก "งานของคุณวันนี้" (app.js renderDashboard)
// ไฟล์นี้เป็นกติกาล้วน ไม่มี DOM/Supabase (เทสต์ที่ scripts/tests/office-home.test.mjs)
//
// ===== สัญญาของโมดูลที่อยากให้งานขึ้นหน้าแรก (ไม่ต้องแตะ app.js อีก) =====
//   (window.MNP_OFFICE_HOME ??= {})[<รหัสโมดูลของการ์ด เช่น IT_WORK_ORDER>] = { label: "ชื่อไทยของโมดูล", load: async (employee) => ({ tasks, mine }) }
//   - รหัสโมดูลต้องตรงกับรหัสใน modules/department-access.js (แผนกที่จำกัดโมดูล เช่นแผนก ID ไม่เห็นโมดูลที่ไม่อยู่ในรายการ · app.js กรองให้ก่อนเรียก load)
//   - load ไม่ต้องกันข้อผิดพลาดเอง: ล้ม/ช้าเกิน LOAD_TIMEOUT_MS = ซ่อนเฉพาะโมดูลนั้นและแจ้งผู้ใช้ หน้าแรกของส่วนอื่นขึ้นตามปกติ
//   - tasks = งานที่ "ต้องกดทำ" ขึ้นคิว "ต้องจัดการ" เป็นลิงก์ไปหน้าของใบ (ไม่มีปุ่มตัดสินใจบนหน้าแรก)
//       { id, docNo, typeCode, typeName, title, task, href, urgent, createdAt, stageSince?, meta, step? }
//       stageSince = เวลาที่ใบมาถึงขั้นที่รอผู้ใช้ (ใช้นับ "ค้าง N วัน") · ไม่ส่ง = นับจาก createdAt
//       step? = (ไม่บังคับ) แถบขั้นตอนแบบจุดใต้แถว สร้างด้วย taskStepOf (MNP_OFFICE_STEPPER.compute) · ไม่ส่ง = แถวไม่มีแถบ
//   - mine = ใบที่ผู้ใช้แจ้งเองและยังไม่จบ (ไม่ซ้ำกับ tasks) ขึ้น "ใบของฉันที่ยังไม่จบ" พร้อมแถบขั้นตอน
//       { id, at, docNo, typeCode, typeName, title, href, urgent, progressStatus, stages, label, actions? }
//       actions? = (ไม่บังคับ) ปุ่มลัดต่อท้ายแถว [{ key, label, href, icon? }] · model.homeActionsOf(row) ของโมดูลเป็นคนสร้าง (ไม่มี = ไม่มีปุ่ม) · href ต้องเป็นหน้าในแอป (#/…) · วาดเป็นลิงก์แยกจากลิงก์ของแถว (ไม่ซ้อน <a>)
//   - track = (เฉพาะผู้ดูแลงาน IT) ใบที่ยังไม่จบในมือ IT แต่ไม่อยู่ใน tasks แล้ว (รอผู้แจ้งตอบ รอผู้แจ้งยืนยัน รออนุมัติ …) ขึ้น "งานที่กำลังติดตาม" ให้เห็นว่ารอใครอยู่ + แถบขั้นตอน
//       { id, docNo, typeCode, typeName, title, href, urgent, createdAt, stageSince, meta, waiting, step }  (สร้างด้วย buildTrack · ไม่ส่ง = ไม่มีส่วนนี้)
//   - โมดูลที่ลำดับขั้นเหมือนใบสั่งงาน IT เรียก MNP_OFFICE_HOME_RULES.build(...) ได้เลย (ใช้ model ของตัวเองเลือกงาน ไม่ต้องเขียนกติกาซ้ำ)
// ข้อความทุกช่องมาจากฐานข้อมูล: ตอนวาด HTML (mineRowHtml ใน app.js ผ่าน deps.escapeHtml, queue ผ่าน homeQueueItemHtml) ต้อง escape เสมอ
(function (root) {
  "use strict";

  // โมดูลที่ตอบช้ากว่านี้ถือว่าล้ม (ไม่ให้หน้าแรกของส่วนอื่นรอไม่จบ)
  const LOAD_TIMEOUT_MS = 3000;
  // ใบที่จบแล้ว (ไม่ใช่งานค้าง) ตรงกับ CLOSED_STATUSES ของ itwo-model.js / itrp-model.js
  const CLOSED_STATUSES = Object.freeze(["received", "rejected", "cancelled"]);

  // ขั้นของแถบ "ไปถึงไหนแล้ว" (รูปแบบเดียวกับ progressTracker ของ app.js: { statuses, label }) · แจ้งงาน → ผู้จัดการแผนก → ผู้อนุมัติ IT → IT ดำเนินการ → รอยืนยัน → จบ
  // "submitted" ไม่ใช่สถานะจริง (ขั้นแรกผ่านแล้วเสมอเมื่อมีใบ) ใช้เป็นชื่อกันไม่ให้ขั้นนี้ไปตรงกับสถานะใด
  // label = ชื่อเต็มที่ progressTracker ของระบบเพื่อนใช้ · short = ชื่อสั้นใต้จุดของแถบขั้นตอนของเรา (modules/office-stepper.js)
  const PROGRESS_STAGES = Object.freeze([
    Object.freeze({ statuses: Object.freeze(["submitted"]), label: "แจ้งงาน", short: "แจ้งงาน" }),
    Object.freeze({ statuses: Object.freeze(["pending_dept"]), label: "ผู้จัดการแผนก", short: "อนุมัติแผนก" }),
    Object.freeze({ statuses: Object.freeze(["pending_it_mgr"]), label: "ผู้อนุมัติ IT", short: "อนุมัติ IT" }),
    Object.freeze({ statuses: Object.freeze(["approved", "in_progress"]), label: "IT ดำเนินการ", short: "กำลังทำ" }),
    Object.freeze({ statuses: Object.freeze(["it_closed"]), label: "รอยืนยัน", short: "ส่งงาน" }),
    Object.freeze({ statuses: Object.freeze(["received"]), label: "จบงาน", short: "จบงาน" }),
  ]);
  // ใบที่รอผู้แจ้งตอบ (need_info) ค้างอยู่ที่ขั้นที่ถามมา: ดูจากสถานะที่ใบจะกลับไป ไม่มี = ดูจากขั้นของผู้ถาม
  const INFO_STAGE_STATUS = Object.freeze({ dept: "pending_dept", it_mgr: "pending_it_mgr", it: "in_progress" });

  const list = (value) => (Array.isArray(value) ? value : []);
  const joinMeta = (...parts) => parts.map((part) => String(part ?? "").trim()).filter(Boolean).join(" · ");

  // สถานะที่ใช้ชี้ขั้นบนแถบ (ใบรอผู้แจ้งตอบอยู่ที่ขั้นที่ถาม ไม่ใช่ขั้นแยก)
  function progressStatusOf(row) {
    if (row?.status !== "need_info") return row?.status ?? "";
    return row.info_return_status || INFO_STAGE_STATUS[row.info_stage] || row.status;
  }

  // แถบขั้นตอนของแถวใน "ต้องจัดการ" (modules/office-stepper.js) · ใช้ลำดับขั้น/ป้ายเดียวกับ "ใบของฉัน" และ "งานที่กำลังติดตาม"
  // ข้อมูลที่แถวมีไม่ครบ (เช่น list_mine ไม่มีว่าอนุมัติครบหรือยัง) = ใช้เท่าที่มี ไม่เดา · stepper ไม่โหลด/สถานะไม่อยู่ในลำดับขั้น = null (แถวไม่มีแถบ)
  //   statusOf = ตัวหาสถานะที่ชี้ขั้น (ใบรอผู้แจ้งตอบชี้ขั้นที่ใบจะกลับไป) · requesterWord = คำเรียกผู้แจ้งในป้าย "รอ…ตอบ"
  function taskStepOf(row, { stages = PROGRESS_STAGES, statusOf = progressStatusOf, requesterWord = "ผู้แจ้ง" } = {}) {
    const stepper = root.MNP_OFFICE_STEPPER;
    if (typeof stepper?.compute !== "function") return null;
    return stepper.compute({
      stages,
      status: statusOf(row),
      needInfo: row?.status === "need_info",
      reworkRound: row?.rework_round,
      flags: stepper.flagsOf?.(row) ?? {},
      requesterWord,
    });
  }

  // งานที่ IT (ผู้ดูแลงาน) ต้องกดทำของแถวในรายการงาน IT · คืน null = ไม่ใช่งานที่ต้องกด (รออนุมัติปกติ / รอผู้แจ้ง / จบแล้ว) ใช้กลุ่มเดียวกับตัวเลขบนแท็บ/การ์ด (model.itGroupOf)
  function itTaskLabel(model, row) {
    const group = model.itGroupOf(row);
    if (group === "to_start") return row.status === "approved" ? "เริ่มงาน" : "เริ่มงานก่อนอนุมัติ";
    if (group === "in_progress") return Number(row.rework_round) > 0 ? `แก้ไขงานครั้งที่ ${Number(row.rework_round)}` : "ส่งงาน";
    return null;
  }

  // ใบที่จบแล้วของทุกโมดูล (ใบขอสิทธิ์จบที่ done) ไม่ขึ้น "งานที่กำลังติดตาม"
  const FINISHED_STATUSES = Object.freeze([...CLOSED_STATUSES, "done"]);
  // คำว่า "ตอนนี้รอใคร" ของใบสั่งงาน IT / ใบแจ้งซ่อม IT (โมดูลที่คำเรียกต่างกันส่ง waitingOf ของตัวเองมา)
  const ASKED_BY = Object.freeze({ dept: "ผู้จัดการแผนกถาม", it_mgr: "ผู้อนุมัติขั้น IT ถาม", it: "IT ถาม" });
  const WAITING_TEXT = Object.freeze({
    pending_dept: "ผู้จัดการแผนกอนุมัติ",
    pending_it_mgr: "ผู้อนุมัติขั้น IT อนุมัติ",
    approved: "IT เริ่มงาน (อนุมัติครบแล้ว)",
    in_progress: "IT ดำเนินการ",
    it_closed: "ผู้แจ้งยืนยันรับงาน (IT ส่งงานแล้ว)",
  });
  // ข้อความต่อจากป้าย "รอ" เช่น "ผู้แจ้งตอบคำถามของ IT"
  function defaultWaiting(row) {
    if (row?.status === "need_info") {
      const asker = ASKED_BY[row.info_stage];
      return asker ? `ผู้แจ้งตอบคำถาม (${asker})` : "ผู้แจ้งตอบคำถาม";
    }
    return WAITING_TEXT[row?.status] ?? "";
  }

  // "งานที่กำลังติดตาม" ของผู้ดูแลงาน IT: ใบที่ยังไม่จบในรายการงาน IT แต่ไม่ได้อยู่ในคิว "ต้องจัดการ" (หรือ "ใบของฉัน") แล้ว
  //   เช่น รอผู้แจ้งตอบ · ส่งงานแล้วรอผู้แจ้งยืนยัน · งานปกติที่ยังรออนุมัติ · (ใบขอสิทธิ์) รอผู้รับสิทธิ์รับทราบ
  // เฉพาะ is_it_admin (หัวหน้า IT ที่ดูอย่างเดียวไม่มีส่วนนี้ · ผู้แจ้งมี "ใบของฉัน" อยู่แล้ว) · takenIds = id ที่ถูกแสดงที่อื่นแล้ว (กันซ้ำ)
  //   waitingOf(row) = ข้อความที่ต่อจากป้าย "รอ" · requesterWord = คำเรียกผู้แจ้งในป้าย "รอ…ตอบ" · metaOf(row) = บรรทัดย่อยใต้ชื่อเรื่อง
  // เรียง: งานด่วนก่อน แล้วใบที่ค้างอยู่ที่ขั้นนี้นานที่สุดก่อน (เหมือนคิวต้องจัดการ)
  function buildTrack({ role, it, takenIds = new Set(), source, stages = PROGRESS_STAGES, waitingOf = defaultWaiting, requesterWord = "ผู้แจ้ง", metaOf }) {
    if (!role?.is_it_admin) return [];
    const compute = root.MNP_OFFICE_STEPPER?.compute;
    const rows = [];
    for (const row of list(it)) {
      if (row?.id === null || row?.id === undefined || FINISHED_STATUSES.includes(row.status) || takenIds.has(String(row.id))) continue;
      rows.push({
        id: row.id,
        docNo: row.doc_no,
        typeCode: source.code,
        typeName: source.typeName,
        title: source.titleOf(row),
        href: source.urlOf(row.id),
        urgent: Boolean(row.is_urgent),
        createdAt: row.created_at,
        stageSince: row.stage_since ?? null,
        meta: metaOf ? metaOf(row) : joinMeta(row.requester_full_name ?? row.requester_name, row.department_name),
        waiting: waitingOf(row) ?? "",
        step: typeof compute === "function"
          ? compute({
            stages,
            status: progressStatusOf(row),
            needInfo: row.status === "need_info",
            reworkRound: row.rework_round,
            flags: { dept: row.has_dept_approved, itMgr: row.has_it_mgr_approved },
            requesterWord,
          })
          : null,
      });
    }
    return sortTrack(rows);
  }

  // งานด่วนก่อน แล้วค้างที่ขั้นนี้นานก่อน (stageSince ไม่มี = วันที่แจ้ง)
  function sortTrack(rows) {
    const since = (row) => {
      const ms = Date.parse(row.stageSince ?? row.createdAt ?? "");
      return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
    };
    return [...rows].sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)) || since(a) - since(b));
  }

  // เลือกงานของผู้ใช้จากรายการที่ RPC ส่งมา
  //   model   = MNP_ITWO_MODEL / MNP_ITRP_MODEL (กติกานับเดียวกับแท็บและการ์ด: canApprove, itGroupOf, myStatusLabel, reworkTag …)
  //   role    = ผลของ app_*_my_role · approvals/it/mine = ผลของ app_*_list_pending_approvals / list_it / list_mine (ไม่ได้เรียก = [])
  //   source  = { code, typeName, urlOf(id), titleOf(row) } ของโมดูลนั้น
  // งานที่ต้องกด (ไม่ซ้ำกันด้วย id): 1) รออนุมัติของฉัน (ตัดใบที่ถามผู้แจ้งไปแล้ว) 2) งาน IT (เฉพาะผู้ดูแลงาน IT) 3) ใบของฉันที่รอฉันตอบ/รอฉันยืนยันรับ
  // หัวหน้า IT ที่ดูอย่างเดียวไม่มีงาน IT (ฐานข้อมูลคืนรายการรออนุมัติให้เฉพาะใบที่กดได้จริง)
  function build({ model, role, approvals, it, mine, source }) {
    const tasks = [];
    const taken = new Set();
    const addTask = (row, task, meta, requesterWord) => {
      const id = String(row.id);
      if (taken.has(id)) return;
      taken.add(id);
      tasks.push({
        id: row.id,
        docNo: row.doc_no,
        typeCode: source.code,
        typeName: source.typeName,
        title: source.titleOf(row),
        task,
        href: source.urlOf(row.id),
        urgent: Boolean(row.is_urgent),
        createdAt: row.created_at,
        // เวลาที่ใบมาถึงขั้นปัจจุบัน (ฐานข้อมูลคำนวณจาก event ล่าสุด) · ยังไม่มีคอลัมน์นี้ (ก่อน apply migration) = ไม่มี → ใช้ createdAt
        stageSince: row.stage_since ?? null,
        meta,
        step: taskStepOf(row, { requesterWord }),
      });
    };
    if (model.canApprove(role)) {
      for (const row of list(approvals)) {
        if (row.status === "need_info") continue; // ถามผู้แจ้งไปแล้ว: รอคำตอบ ไม่ใช่งานที่ต้องกดอนุมัติ (ตรงกับ waitingForMeCount)
        addTask(row, "รออนุมัติ", joinMeta(row.requester_name, row.department_name));
      }
    }
    if (role?.is_it_admin) {
      for (const row of list(it)) {
        const task = itTaskLabel(model, row);
        if (task) addTask(row, task, joinMeta(row.requester_full_name, row.department_name));
      }
    }
    const mineRows = list(mine);
    for (const row of mineRows) {
      if (row.status === "need_info" || row.status === "it_closed") addTask(row, model.myStatusLabel(row.status), "", "คุณ");
    }
    // ใบของฉันที่ยังไม่จบ: ตัดใบที่อยู่ในคิว "ต้องจัดการ" แล้ว (กันซ้ำ)
    const mineOpen = mineRows
      .filter((row) => row.id !== null && row.id !== undefined && !CLOSED_STATUSES.includes(row.status) && !taken.has(String(row.id)))
      .map((row) => ({
        id: row.id,
        at: row.created_at,
        docNo: row.doc_no,
        typeCode: source.code,
        typeName: source.typeName,
        title: source.titleOf(row),
        href: source.urlOf(row.id),
        urgent: Boolean(row.is_urgent),
        progressStatus: progressStatusOf(row),
        stages: PROGRESS_STAGES,
        // แถบขั้นตอนของเรา (modules/office-stepper.js) · โหลดไม่ขึ้น = null → mineRowHtml ใช้แถบเดิมของระบบเพื่อนแทน
        step: root.MNP_OFFICE_STEPPER?.compute?.({ stages: PROGRESS_STAGES, status: progressStatusOf(row), needInfo: row.status === "need_info", reworkRound: row.rework_round, requesterWord: "คุณ" }) ?? null,
        // ป้ายสถานะภาษาไทยจาก model (รอคุณตอบ ฯลฯ) + งานแก้ไข "แก้ไขครั้งที่ N · กำหนด …" ถ้ามี
        label: [model.myStatusLabel(row.status), model.reworkTag(row.rework_round, row.rework_due_date)].filter(Boolean).join(" · "),
        // ปุ่มลัดของแถว (เช่น "ขยายเวลา" ของใบสั่งงาน IT) · โมดูลที่ไม่มี homeActionsOf = ไม่มีปุ่ม
        actions: typeof model.homeActionsOf === "function" ? model.homeActionsOf(row) : [],
      }));
    const track = buildTrack({ role, it, takenIds: new Set([...taken, ...mineOpen.map((row) => String(row.id))]), source });
    return { tasks, mine: mineOpen, track };
  }

  // งานของหน้าแรกจากทุกโมดูลที่ลงทะเบียนไว้ (แผนกที่ไม่ได้สิทธิ์โมดูลนั้นไม่ถูกเรียก) · ไม่ throw เสมอ
  // โมดูลที่ล้มหรือเกินเวลา = ข้ามโมดูลนั้น (เก็บชื่อไว้ใน failed ให้ผู้เรียกแจ้งผู้ใช้) ส่วนของโมดูลอื่นยังได้ครบ
  async function collect(registry, employee, { isAllowed = () => true, timeoutMs = LOAD_TIMEOUT_MS } = {}) {
    const entries = Object.entries(registry ?? {}).filter(([code, entry]) => typeof entry?.load === "function" && isAllowed(code));
    const settled = await Promise.all(entries.map(async ([code, entry]) => {
      let timer;
      try {
        const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("OFFICE_HOME_TIMEOUT")), timeoutMs); });
        const value = await Promise.race([Promise.resolve().then(() => entry.load(employee)), timeout]);
        return { code, value };
      } catch (error) {
        return { code, label: entry.label ?? code, error };
      } finally {
        clearTimeout(timer);
      }
    }));
    const tasks = [];
    const mine = [];
    const track = [];
    const failed = [];
    for (const result of settled) {
      if (result.error) {
        failed.push({ code: result.code, label: result.label });
        continue;
      }
      // ลิงก์ต้องเป็นหน้าในแอป (#/…) เท่านั้น · แถวที่ไม่มี id/ลิงก์ที่ผิดรูปไม่ขึ้นหน้าแรก
      tasks.push(...list(result.value?.tasks).filter((task) => task?.id && typeof task.href === "string" && task.href.startsWith("#/")));
      mine.push(...list(result.value?.mine).filter((row) => row?.id && typeof row.href === "string" && row.href.startsWith("#/")));
      track.push(...list(result.value?.track).filter((row) => row?.id && typeof row.href === "string" && row.href.startsWith("#/")));
    }
    return { tasks, mine, track: sortTrack(track), failed };
  }

  // ---- "ค้าง N วัน" ของแถวงานสำนักงาน: นับเฉพาะวันทำงาน (ตามเวลาไทย) ----
  // กติกาเจ้าของ 2026-11-30: ไม่นับวันอาทิตย์และวันหยุดบริษัท (company_holidays) · วันเสาร์เป็นวันทำงาน (ตรงกับ modules/working-time.js)
  // ใบที่เข้ามาในวันหยุด ถือว่ามาถึงวันทำงานถัดไป (เข้าวันอาทิตย์ → วันจันทร์เห็น "ถึงวันนี้") · ใบที่เข้ามาวันเสาร์ → วันจันทร์ = ค้าง 1 วัน
  // คำร้องของระบบเพื่อน (app.js) ยังนับตามปฏิทินด้วย MNP_HOME_QUEUE.waitingDays ไม่ใช้ตัวนี้
  const DAY_MS = 86400000;
  const BANGKOK_OFFSET_MS = 7 * 3600000; // Asia/Bangkok ไม่มีเวลาออมแสง
  const HOLIDAY_LOAD_TIMEOUT_MS = 1500; // วันหยุดโหลดช้า = นับเฉพาะวันอาทิตย์ไปก่อน ไม่ให้หน้าแรกรอ
  const bangkokDayIndex = (ms) => Math.floor((ms + BANGKOK_OFFSET_MS) / DAY_MS); // เลขวันนับจาก 1970-01-01 ตามเวลาไทย
  const dayText = (dayIndex) => new Date(dayIndex * DAY_MS).toISOString().slice(0, 10);

  // รับ Set / Array ของ "YYYY-MM-DD" (หรือแถว { holiday_date }) คืน Set · ค่าที่ผิดรูปข้ามเงียบ ๆ
  function holidayDates(holidays) {
    const set = new Set();
    for (const item of holidays ?? []) {
      const text = String(item && typeof item === "object" ? item.holiday_date ?? "" : item ?? "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(text)) set.add(text);
    }
    return set;
  }

  // จำนวนวันทำงานที่ผ่านไปตั้งแต่ createdAt ถึง now · ไม่มีเวลา/เวลาอนาคต = 0
  function workingDaysWaited(createdAt, now = Date.now(), holidays = []) {
    const createdMs = createdAt ? Date.parse(createdAt) : NaN;
    if (!Number.isFinite(createdMs) || !Number.isFinite(now)) return 0;
    const off = holidayDates(holidays);
    const isOffDay = (dayIndex) => (dayIndex + 4) % 7 === 0 || off.has(dayText(dayIndex)); // (ดัชนีวัน + 4) % 7 = วันในสัปดาห์ (0 = อาทิตย์) เพราะ 1970-01-01 เป็นวันพฤหัส
    const today = bangkokDayIndex(now);
    let from = bangkokDayIndex(createdMs);
    while (from < today && isOffDay(from)) from += 1; // เข้ามาในวันหยุด → นับจากวันทำงานถัดไป
    let count = 0;
    for (let day = from + 1; day <= today; day += 1) if (!isOffDay(day)) count += 1;
    return count;
  }

  // โหลดวันหยุดบริษัทครั้งเดียวต่อการเปิดหน้า (loader ของ modules/working-time.js เก็บผลไว้ให้ workingTime.holidays()) · ไม่ throw · เกินเวลา = ไปต่อโดยไม่หักวันหยุด
  async function preloadHolidays(workingTime, client, timeoutMs = HOLIDAY_LOAD_TIMEOUT_MS) {
    if (typeof workingTime?.loadHolidays !== "function") return;
    let timer;
    try {
      const timeout = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); });
      await Promise.race([Promise.resolve().then(() => workingTime.loadHolidays(client)).catch(() => {}), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  // จานสีของแถวงานสำนักงานบนหน้าแรก (ค่า data-module ใน styles.css เดียวกับการ์ดของโมดูลนั้น): ใบสั่งงาน = น้ำเงิน · ใบแจ้งซ่อม = ส้ม · ใบขอสิทธิ์ = ม่วง · ใบลา (HR) = ชมพู
  // ไม่ใช้ requestPalette ของ app.js เพราะรหัสโมดูลสำนักงานไม่อยู่ในตารางนั้น (ตกกลับเป็นน้ำเงินของ "it" ทุกแถว) · รหัสที่ไม่รู้จัก = null ให้ผู้เรียกใช้ค่าเดิมของตัวเอง
  const OFFICE_PALETTES = Object.freeze({ IT_WORK_ORDER: "itwo", IT_COMPUTER_REPAIR: "itrp", IT_ACCESS_REQUEST: "itar", HR_LEAVE: "pk" });
  const paletteOf = (typeCode) => OFFICE_PALETTES[typeCode] ?? null;

  // งานของคิว "ต้องจัดการ" ในรูปเดียวกับแถว NCR ของ homeQueueItems (kind "office" = ลิงก์ไปหน้าของใบอย่างเดียว ไม่มีแถบตัดสินใจ/คีย์ลัด A/R)
  function queueItem(task) {
    return {
      kind: "office",
      id: task.id,
      href: task.href,
      task: task.task,
      flag: task.urgent ? "ด่วน" : null,
      meta: task.meta ?? "",
      request: { request_no: task.docNo, title: task.title, request_type: { code: task.typeCode, name_th: task.typeName } },
      priority: task.urgent ? "urgent" : null,
      palette: paletteOf(task.typeCode),
      createdAt: task.createdAt,
      // แถบขั้นตอนแบบจุดใต้แถว (ไม่ใช้ชื่อ step เพราะ item.step ของแถวอนุมัติคำร้องเพื่อนหมายถึงขั้นอนุมัติ) · ไม่มี = ไม่แสดง
      officeStep: task.step ?? null,
      // ค้างกี่วันนับเฉพาะวันทำงาน (ไม่รวมอาทิตย์/วันหยุดบริษัท) · app.js ใช้ค่านี้แทนการนับตามปฏิทิน
      // นับจากเวลาที่ใบมาถึงขั้นนี้ (stageSince) ไม่ใช่วันที่แจ้ง · ไม่มี/อ่านไม่ได้ = วันที่แจ้ง (createdAt)
      waitingDays: workingDaysWaited(task.stageSince ?? task.createdAt, Date.now(), root.MNP_WORKING_TIME?.holidays?.()),
    };
  }

  // แถวใน "ใบของฉันที่ยังไม่จบ" หน้าตาเดียวกับแถวคำร้อง (home-mine-row) · deps ส่งมาจาก app.js: escapeHtml, requestTypeIcon, requestPalette, progressTracker
  // แถบขั้นตอนของเรา (จุด) แทนแถบของระบบเพื่อน · ไม่มี step (office-stepper.js โหลดไม่ขึ้น/สถานะไม่อยู่ในลำดับขั้น) = ใช้ progressTracker เดิม
  function mineRowHtml(row, deps) {
    const { escapeHtml, requestTypeIcon, requestPalette, progressTracker } = deps;
    const urgent = row.urgent ? '<span class="badge urgent-flag">ด่วน</span>' : "";
    const palette = paletteOf(row.typeCode) ?? requestPalette(row.typeCode);
    const stepper = row.step ? root.MNP_OFFICE_STEPPER?.html?.(row.step, escapeHtml) ?? "" : "";
    const progress = stepper
      ? `${stepper}${row.label ? `<span class="home-mine-state">${escapeHtml(row.label)}</span>` : ""}`
      : progressTracker(row.progressStatus, false, { stages: row.stages, label: row.label });
    // ปุ่มลัดต่อท้ายแถว: ลิงก์ในแอปเท่านั้น (#/…) วาดเป็นพี่น้องของลิงก์แถว ไม่ซ้อนอยู่ในนั้น
    const actions = list(row.actions).filter((action) => action?.label && typeof action.href === "string" && action.href.startsWith("#/"))
      .map((action) => `<a class="home-mine-action" data-module="${escapeHtml(palette)}" data-action="${escapeHtml(action.key ?? "")}" href="${escapeHtml(action.href)}"><span class="home-mine-action-icon" aria-hidden="true">${action.icon ? root.MNP_UI_ICONS?.icon?.(action.icon) ?? "" : ""}</span>${escapeHtml(action.label)}</a>`).join("");
    return `<li><a class="home-mine-row" data-module="${escapeHtml(palette)}" href="${escapeHtml(row.href)}"><span class="home-mine-head"><span class="queue-item-icon" data-module="${escapeHtml(palette)}" title="${escapeHtml(row.typeName)}" aria-hidden="true">${requestTypeIcon(row.typeCode)}</span><span class="request-no">${escapeHtml(row.docNo)}</span>${urgent}</span><strong>${escapeHtml(row.title)}</strong>${progress}</a>${actions}</li>`;
  }

  // แถวใน "งานที่กำลังติดตาม": หัวแถว (เลขที่ ด่วน ค้าง N วันทำงาน) · ชื่อเรื่อง · ผู้แจ้ง/แผนก · "รอใคร" · แถบขั้นตอน
  // deps จาก app.js: escapeHtml, requestTypeIcon, requestPalette, waitingLabel, waitingTier (MNP_HOME_QUEUE) · ค้างกี่วันนับวันทำงานจากเวลาที่ใบมาถึงขั้นนี้ เหมือนแถวใน "ต้องจัดการ"
  function trackRowHtml(row, deps) {
    const { escapeHtml, requestTypeIcon, requestPalette, waitingLabel, waitingTier } = deps;
    const urgent = row.urgent ? '<span class="badge urgent-flag">ด่วน</span>' : "";
    const palette = paletteOf(row.typeCode) ?? requestPalette(row.typeCode);
    const days = workingDaysWaited(row.stageSince ?? row.createdAt, Date.now(), root.MNP_WORKING_TIME?.holidays?.());
    const stepper = row.step ? root.MNP_OFFICE_STEPPER?.html?.(row.step, escapeHtml) ?? "" : "";
    return `<li><a class="home-track-row" data-module="${escapeHtml(palette)}" href="${escapeHtml(row.href)}"><span class="home-track-head"><span class="queue-item-icon" data-module="${escapeHtml(palette)}" title="${escapeHtml(row.typeName)}" aria-hidden="true">${requestTypeIcon(row.typeCode)}</span><span class="request-no">${escapeHtml(row.docNo)}</span>${urgent}<span class="home-track-age" data-age="${escapeHtml(waitingTier(days))}">${escapeHtml(waitingLabel(days))}</span></span><strong>${escapeHtml(row.title)}</strong>${row.meta ? `<span class="home-track-meta">${escapeHtml(row.meta)}</span>` : ""}${row.waiting ? `<span class="home-track-wait"><span class="home-track-wait-tag">รอ</span>${escapeHtml(row.waiting)}</span>` : ""}${stepper}</a></li>`;
  }

  root.MNP_OFFICE_HOME_RULES = Object.freeze({ LOAD_TIMEOUT_MS, OFFICE_PALETTES, paletteOf, PROGRESS_STAGES, progressStatusOf, taskStepOf, itTaskLabel, build, buildTrack, sortTrack, defaultWaiting, collect, queueItem, mineRowHtml, trackRowHtml, workingDaysWaited, preloadHolidays });
})(typeof window !== "undefined" ? window : globalThis);
