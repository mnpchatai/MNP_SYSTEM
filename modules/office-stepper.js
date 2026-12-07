// แถบขั้นตอนแบบจุด ("ใบนี้ไปถึงขั้นไหนแล้ว") ของงานระบบสำนักงาน บนหน้าแรก "งานของคุณวันนี้" (ออกแบบเองของเรา ไม่ใช่ progressTracker ของระบบเพื่อน)
// ไฟล์นี้เป็นกติกา + ตัววาด HTML ล้วน ไม่มี DOM/Supabase (เทสต์ที่ scripts/tests/office-stepper.test.mjs) · ใช้ร่วมกันทั้งใบสั่งงาน IT / ใบแจ้งซ่อม IT / ใบขอสิทธิ์ IT
//
// ===== การใช้งาน =====
//   const step = MNP_OFFICE_STEPPER.compute({ stages, status, needInfo, reworkRound, flags, requesterWord })
//   const html = MNP_OFFICE_STEPPER.html(step, escapeHtml)      // ว่าง ("") ถ้า compute คืน null
//   stages = [{ statuses: [...], label, short }] (ลำดับขั้นของโมดูล · ขั้นสุดท้ายคือ "จบ")
//   status = สถานะที่ใช้ชี้ขั้น (ใบรอผู้แจ้งตอบให้ส่งสถานะที่ใบจะกลับไป ไม่ใช่ need_info)
//   flags  = { dept, itMgr } จริง/เท็จ = ผู้อนุมัติขั้นนั้นกดแล้วหรือยัง (ไม่ส่ง/undefined = ไม่รู้ ถือว่าเรียงตามลำดับปกติ)
//            ใช้กับงานด่วนที่ IT เริ่มทำก่อนอนุมัติครบ: จุดอนุมัติที่ยังไม่ได้กดแสดงเป็นจุดโปร่งทั้งที่ขั้นปัจจุบันเลยไปแล้ว + ป้าย "อนุมัติตามหลัง"
(function (root) {
  "use strict";

  // ชนิดป้ายเล็กใต้จุดปัจจุบัน (ค่า data-kind ของ .otrack-badge ใน styles.css)
  const BADGE_KINDS = Object.freeze({ info: "info", rework: "rework", idle: "idle", after: "after" });

  const stageIndexOf = (stages, status) => stages.findIndex((stage) => stage.statuses.includes(status));

  // คำนวณสถานะของแต่ละจุด · คืน null ถ้าสถานะนี้ไม่อยู่ในลำดับขั้น (ใบที่จบแบบ ยกเลิก/ไม่อนุมัติ ไม่แสดงแถบ)
  function compute({ stages, status, needInfo = false, reworkRound = 0, flags = {}, requesterWord = "ผู้แจ้ง" } = {}) {
    if (!Array.isArray(stages) || !stages.length) return null;
    const index = stageIndexOf(stages, status);
    if (index < 0) return null;
    const total = stages.length;
    const final = index === total - 1;
    const deptIndex = stageIndexOf(stages, "pending_dept");
    const itMgrIndex = stageIndexOf(stages, "pending_it_mgr");
    // จุดอนุมัติที่ขั้นปัจจุบันเลยมาแล้วแต่ยังไม่มีใครกด (งานด่วนที่ IT เริ่มก่อน) = จุดโปร่งเหมือนยังไม่ถึง
    const owed = (position) => (position === deptIndex && flags?.dept === false) || (position === itMgrIndex && flags?.itMgr === false);
    let anyOwed = false;
    const steps = stages.map((stage, position) => {
      let state;
      if (position < index) state = "done";
      else if (position === index) state = final ? "done" : "current";
      else state = "todo";
      if (state === "done" && position < index && owed(position)) {
        state = "todo";
        anyOwed = true;
      }
      return { label: stage.label, short: stage.short ?? stage.label, state };
    });
    const badges = [];
    if (needInfo) badges.push({ kind: BADGE_KINDS.info, text: `รอ${requesterWord}ตอบ` });
    if (!final && status === "in_progress" && Number(reworkRound) > 0) badges.push({ kind: BADGE_KINDS.rework, text: `ขอแก้ไขงาน ครั้งที่ ${Number(reworkRound)}` });
    if (status === "approved") badges.push({ kind: BADGE_KINDS.idle, text: "รอเริ่มงาน" });
    if (anyOwed && !final) badges.push({ kind: BADGE_KINDS.after, text: "อนุมัติตามหลัง" });
    const currentLabel = stages[index].short ?? stages[index].label;
    const summary = final
      ? `ครบทั้ง ${total} ขั้นแล้ว: ${currentLabel}`
      : `ขั้น ${index + 1} จาก ${total}: ${currentLabel}${badges.length ? ` (${badges.map((badge) => badge.text).join(", ")})` : ""}`;
    return { index, total, final, steps, badges, summary };
  }

  // flags (ผู้อนุมัติขั้นไหนกดแล้ว) ของแถวที่มาจากรายการของ RPC · แถวไหนไม่มีข้อมูล = ไม่รู้ (undefined) ไม่เดา
  //   has_dept_approved / has_it_mgr_approved มีใน list_it · list_pending_approvals ไม่มี แต่บอก pending_step (dept / it_mgr) = ขั้นที่ผู้ดูรอตัวเองกด จึงรู้ว่าขั้นนั้นยังไม่ได้กด (false)
  //   ใช้กับแถว "ต้องจัดการ" บนหน้าแรกให้งานด่วนที่ IT เริ่มก่อนอนุมัติแสดงจุดอนุมัติที่ค้างเป็นจุดโปร่ง
  const asFlag = (value) => (typeof value === "boolean" ? value : undefined);
  function flagsOf(row) {
    let dept = asFlag(row?.has_dept_approved);
    let itMgr = asFlag(row?.has_it_mgr_approved);
    if (row?.pending_step === "dept" && dept === undefined) dept = false;
    if (row?.pending_step === "it_mgr" && itMgr === undefined) itMgr = false;
    return { dept, itMgr };
  }

  const STATE_TEXT = Object.freeze({ done: "เสร็จแล้ว", current: "ขั้นปัจจุบัน", todo: "ยังไม่ถึง" });

  // HTML ของแถบ · ทุกข้อความที่มาจากข้างนอก (ชื่อขั้น/ป้าย) escape ด้วยตัวที่ผู้เรียกส่งมา
  //   ผู้อ่านหน้าจอ: ข้อความสรุป "ขั้น 4 จาก 6: กำลังทำ" + รายการ (role=list) ที่ขั้นปัจจุบันมี aria-current="step" และทุกขั้นบอกสถานะเป็นข้อความ
  //   มือถือซ่อนชื่อขั้นที่ไม่ใช่ขั้นปัจจุบันด้วยเทคนิค sr-only (ยังอ่านออกเสียงได้) ที่ styles.css
  function html(step, escapeHtml) {
    if (!step) return "";
    const items = step.steps.map((item, position) => {
      const current = position === step.index && !step.final;
      const badges = current && step.badges.length
        ? `<span class="otrack-badges">${step.badges.map((badge) => `<span class="otrack-badge" data-kind="${escapeHtml(badge.kind)}">${escapeHtml(badge.text)}</span>`).join("")}</span>`
        : "";
      return `<li class="otrack-step is-${escapeHtml(item.state)}"${current ? ' aria-current="step"' : ""}><span class="otrack-dot" aria-hidden="true"></span><span class="otrack-name">${escapeHtml(item.short)}<span class="sr-only"> (${escapeHtml(STATE_TEXT[item.state] ?? "")})</span></span>${badges}</li>`;
    }).join("");
    return `<div class="otrack"${step.final ? ' data-final="true"' : ""}><p class="sr-only">${escapeHtml(step.summary)}</p><ol class="otrack-list" role="list">${items}</ol></div>`;
  }

  root.MNP_OFFICE_STEPPER = Object.freeze({ BADGE_KINDS, compute, flagsOf, html });
})(typeof window !== "undefined" ? window : globalThis);
