// โมดูล "อบรมการทำงาน" ของ Pilot Web (#/training) — เมนูซ้ายของตัวเอง (standalone เหมือน MNP LAB / ระบบสำนักงาน)
// หัวข้อแรก: การตอบ NCR (บทเรียน + ฝึกตอบใบจำลองแล้วส่งให้ผู้ตรวจ + หน้าผู้ตรวจ)
// เนื้อหา/ตัวตรวจอยู่ที่ training-ncr.js และ HTML ที่ training-pages.js ไฟล์นี้ดูแลการเชื่อมต่อ: ลงทะเบียนเมนู ผูกเหตุการณ์ และเรียก RPC
//
// เจ้าของระบบกำหนด 2026-12-02 (หลัง PR #485) — ฐานข้อมูล 20270128010000_training_submissions.sql:
//   ผู้ฝึกกด "ส่งคำตอบ" → app_training_submit · เห็นแค่ "ส่งแล้ว" (ไม่เห็นคำตอบตัวอย่างและเกณฑ์ตรวจ) · ส่งใบเดิมซ้ำได้ทุกครั้งเก็บพร้อมเวลา
//   ผู้ฝึกเห็นคำตอบของตนเองและความเห็นของผู้ตรวจ → app_training_my_submissions
//   ผู้ตรวจ = admin / ผู้จัดการโรงงาน / ผู้ช่วยผู้จัดการโรงงาน / ผู้จัดการทั่วไป (บทบาทจริง ไม่ใช่บทบาทที่ admin เลือกทำงาน)
//     เห็นคำตอบทุกคนกรองตามผู้ส่ง/แผนก/ใบ (app_training_review_list) เปิดคู่คำตอบตัวอย่าง (app_training_review_detail) เขียนความเห็น (app_training_comment)
//   ปุ่มไปหน้าผู้ตรวจเป็น UX ล้วน ฐานข้อมูลตัดสินสิทธิ์เอง (NOT_AUTHORIZED)
// คำตอบที่พิมพ์แต่ยังไม่ส่งค้างอยู่ในหน่วยความจำของแท็บนี้เท่านั้น (สลับไปบทเรียนแล้วกลับมาได้) รีโหลดหน้า = หาย · ผู้ใช้คนอื่นล็อกอินในแท็บเดียวกัน = ล้าง
//
// ใครเห็น: พนักงานทุกคนที่ล็อกอิน รวมบัญชี lab-only (modules/lab-only-access.js มีรหัส TRAINING และหน้า training · ฐานข้อมูลอนุญาต app_training_*)
// และแผนกที่จำกัดโมดูล เช่น ID (modules/department-access.js มี TRAINING ในรายการอนุญาต)
// โหมดทดสอบ (sandbox: false): ซ่อนเมนู เพราะฐานข้อมูลไม่รับคำตอบจาก admin ที่อยู่ในโหมดทดสอบ (SANDBOX_MODULE_UNSUPPORTED)
//
// ไฟล์นี้โหลดก่อน app.js (ดู index.html) — เรียก helper ของ app.js (app, shell, bindShell, renderNotFound, confirmDialog, showToast, friendlyError, sb)
// เฉพาะตอนเปิดหน้า/ตอนผู้ใช้กด
(function registerTrainingModule() {
  const content = window.MNP_TRAINING_NCR;
  const pages = window.MNP_TRAINING_PAGES;
  if (!content || !pages) return;

  const PATH = pages.PATH;
  const TITLE = "อบรมการทำงาน";
  const TOPIC = "ncr";
  const NAV_ICON = window.MNP_UI_ICONS?.icon("flag") ?? "";
  // ต้องตรงกับ private.training_reviewer_id() (เทสต์ตรวจให้)
  const REVIEWER_ROLES = Object.freeze(["admin", "factory_manager", "assistant_factory_manager", "general_manager"]);

  // คำตอบที่พิมพ์ค้าง (ยังไม่ส่ง) ต่อใบ · คำตอบที่ส่งแล้วของฉัน (null = ยังไม่ได้โหลด) · ตัวกรองหน้าผู้ตรวจ
  const drafts = new Map();
  let mine = null;
  let reviewFilter = {};
  // ผู้ใช้คนอื่นล็อกอินในแท็บเดียวกัน (เครื่องร่วมในห้องอบรม) ไม่เห็นคำตอบ/ตัวกรองของคนก่อน
  let owner = null;
  const employeeOf = () => (typeof state === "object" ? state?.employee ?? null : null);
  const forgetOtherUser = () => {
    const id = employeeOf()?.id ?? null;
    if (id !== owner) {
      drafts.clear();
      mine = null;
      reviewFilter = {};
    }
    owner = id;
  };
  const isReviewer = (employee) => Boolean(employee) && REVIEWER_ROLES.includes(employee?.role?.code ?? "") && !window.MNP_LAB_ONLY?.isLabOnly?.(employee);

  // ทุกครั้งที่วาดหน้าใหม่เลข version เพิ่ม: คำตอบของ RPC ที่กลับมาหลังผู้ใช้เปลี่ยนหน้าหรือเปลี่ยนคน ไม่ถูกวาดทับ
  // pageHash = location.hash ตอนเริ่มวาดหน้า: ผู้ใช้ไปหน้าของโมดูลอื่นระหว่างรอ (version ไม่เปลี่ยน) ก็ไม่วาดทับ
  let version = 0;
  let pageHash = "";
  const stale = (ticket, who) => ticket !== version || location.hash !== pageHash || (employeeOf()?.id ?? null) !== who;

  async function rpc(name, args) {
    if (typeof sb === "undefined" || typeof sb?.rpc !== "function") throw new Error("AUTH_REQUIRED");
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }

  // โหลดคำตอบของฉันใหม่: "ok" | "error" | "stale" (ผลมาช้าเกินไป ไม่แตะอะไร)
  async function refreshMine(ticket) {
    const who = owner;
    try {
      const data = await rpc("app_training_my_submissions", { p_topic: TOPIC });
      if (!Array.isArray(data)) throw new Error("TRAINING_UNREADABLE");
      if ((employeeOf()?.id ?? null) !== who) return "stale";
      mine = data;
      return ticket === version ? "ok" : "stale";
    } catch (error) {
      if (stale(ticket, who)) return "stale";
      window.MNP_ERROR_LOG?.report?.(error);
      return "error";
    }
  }

  const readForm = (form) => ({
    causes: [...form.querySelectorAll('input[name="causes"]:checked')].map((input) => input.value),
    root_cause: form.elements.root_cause.value,
    correction: form.elements.correction.value,
    prevention: form.elements.prevention.value,
  });
  const hasText = (answer) => Boolean(answer.causes?.length || [answer.root_cause, answer.correction, answer.prevention].some((value) => String(value ?? "").trim()));
  const clearForm = (form) => {
    // ไม่ใช้ reset ของฟอร์ม: ฟอร์มที่วาดจากคำตอบเดิมมีค่านั้นเป็นค่าเริ่มต้น reset จะคืนคำตอบเดิมกลับมา
    form.querySelectorAll("textarea").forEach((field) => { field.value = ""; });
    form.querySelectorAll('input[name="causes"]').forEach((box) => { box.checked = false; });
    window.MNP_FORM_STEPS?.clearFieldErrors(form);
  };
  // ข้อผิดพลาดใต้ช่อง (ตัวช่วยกลางของฟอร์ม) แล้วโฟกัสช่องแรกที่ผิด
  const showErrors = (form, errors) => {
    const target = window.MNP_FORM_STEPS?.showFieldErrors(form, errors);
    target?.focus?.({ preventScroll: true });
    form.querySelector(`[data-field="${errors[0].name}"]`)?.scrollIntoView?.({ block: "center" });
  };
  const clearErrorOnEdit = (form) => form.addEventListener("input", (event) => {
    const name = event.target?.closest?.("[data-field]")?.dataset.field;
    if (name) window.MNP_FORM_STEPS?.clearFieldError(form, name);
  });
  const setBusy = (button, busy) => {
    if (!button) return;
    button.disabled = busy;
    button.setAttribute("aria-busy", String(busy));
  };

  function paint(html, title) {
    app.innerHTML = shell(html, PATH, title);
    bindShell();
  }

  // แท็บแผนกเริ่มที่แผนกของผู้ใช้ ถ้าเป็นหนึ่งใน 5 แผนกที่มีใบจำลอง (RB GR PT BG PK) · แผนกอื่นเริ่มที่แผนกแรก
  function ownDept() {
    const code = employeeOf()?.department?.code ?? "";
    return content.findDept(code) ? code : content.DEPARTMENTS[0].code;
  }

  // ---------- บทเรียน + รายการใบ ----------
  async function renderTopic(route, ticket) {
    const dept = route.dept ?? ownDept();
    paint(pages.ncrTopicPage({ mine: pages.mineByCase(mine ?? []), dept, reviewer: isReviewer(employeeOf()) }), "การตอบ NCR");
    const result = await refreshMine(ticket);
    if (result === "stale") return;
    const box = document.querySelector("[data-training-cases]");
    if (!box) return;
    const html = pages.caseListHtml({ mine: pages.mineByCase(mine ?? []), dept, mineError: result === "error" });
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  // ---------- ฝึกตอบ + ส่ง ----------
  async function renderCase(route, ticket) {
    const caseItem = content.findCase(route.caseId);
    const forCase = () => (mine ?? []).filter((row) => row.case_id === caseItem.id);
    paint(pages.casePage(caseItem, { answer: drafts.get(caseItem.id) ?? {}, mine: forCase(), status: mine ? "ready" : "loading" }), `${caseItem.no} · ฝึกตอบ NCR`);
    const paintAside = (status, justSent = null) => {
      const aside = document.querySelector("[data-training-aside]");
      if (aside) aside.innerHTML = pages.mySubmissionsHtml(forCase(), { status, justSent });
    };
    bindCase(caseItem, ticket, paintAside);
    const result = await refreshMine(ticket);
    if (result !== "stale") paintAside(result === "ok" ? "ready" : "error");
  }

  function bindCase(caseItem, ticket, paintAside) {
    const form = document.querySelector(".training-answer");
    if (!form) return;
    const submit = form.querySelector('button[type="submit"]');
    let sending = false;
    // จำคำตอบระหว่างพิมพ์ (ไม่หายตอนสลับหน้าในแท็บเดียวกัน)
    form.addEventListener("input", () => drafts.set(caseItem.id, readForm(form)));
    clearErrorOnEdit(form);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (sending) return;
      const answer = readForm(form);
      drafts.set(caseItem.id, answer);
      const errors = content.validateAnswer(answer);
      if (errors.length) return showErrors(form, errors);
      window.MNP_FORM_STEPS?.clearFieldErrors(form);
      const who = owner;
      const payload = content.answerPayload(answer);
      sending = true;
      setBusy(submit, true);
      try {
        const result = await rpc("app_training_submit", { p_topic: TOPIC, p_case_id: caseItem.id, p_answer: payload });
        if (!result?.id) throw new Error("TRAINING_NOT_SAVED");
        // คนอื่นล็อกอินระหว่างรอ: ไม่แตะข้อมูลของคนใหม่
        if ((employeeOf()?.id ?? null) !== who) return;
        drafts.delete(caseItem.id);
        if (Array.isArray(mine)) {
          mine = [{ id: result.id, case_id: caseItem.id, created_at: result.created_at, ...payload, comments: [] }, ...mine.filter((row) => row.id !== result.id)];
        }
        showToast("ส่งแล้ว");
        if (ticket !== version) return;
        clearForm(form);
        if (!Array.isArray(mine)) await refreshMine(ticket);
        if (ticket !== version) return;
        paintAside(Array.isArray(mine) ? "ready" : "error", result.id);
        document.querySelector("[data-training-sent]")?.focus({ preventScroll: true });
      } catch (error) {
        showToast(friendlyError(error), "error");
      } finally {
        sending = false;
        setBusy(submit, false);
      }
    });
    form.querySelector("[data-training-clear]")?.addEventListener("click", async () => {
      // กล่องยืนยันกลางของ app.js (confirmDialog) ไม่ใช้ window.confirm
      if (hasText(readForm(form)) && !(await confirmDialog({ title: "ล้างคำตอบของใบนี้?", message: "คำตอบที่พิมพ์ไว้ในใบนี้จะหายทั้งหมด (คำตอบที่ส่งแล้วยังอยู่)", confirmLabel: "ล้างคำตอบ", danger: true }))) return;
      clearForm(form);
      drafts.delete(caseItem.id);
      form.querySelector("input, textarea")?.focus();
    });
    form.querySelector("[data-training-print]")?.addEventListener("click", () => window.print());
  }

  // ---------- ผู้ตรวจ ----------
  async function renderReviewList(ticket) {
    const who = owner;
    paint(pages.reviewListPage({ status: "loading" }), "ตรวจคำตอบของพนักงาน");
    let rows;
    try {
      rows = await rpc("app_training_review_list", { p_topic: TOPIC });
      if (!Array.isArray(rows)) throw new Error("TRAINING_UNREADABLE");
    } catch (error) {
      if (stale(ticket, who)) return;
      paint(pages.reviewListPage({ status: "error" }), "ตรวจคำตอบของพนักงาน");
      showToast(friendlyError(error), "error");
      return;
    }
    if (stale(ticket, who)) return;
    // ตัวกรองที่จำไว้แต่ไม่มีในรายการใหม่แล้ว (เช่น คนนั้นไม่อยู่ใน 2,000 แถวล่าสุด) ถูกล้าง ตัวเลือกบนจอจึงตรงกับตารางเสมอ
    const options = pages.filterOptions(rows);
    reviewFilter = {
      person: options.people.some(([value]) => value === reviewFilter.person) ? reviewFilter.person : "",
      dept: options.depts.some(([value]) => value === reviewFilter.dept) ? reviewFilter.dept : "",
      caseId: content.findCase(reviewFilter.caseId ?? "") ? reviewFilter.caseId : "",
    };
    paint(pages.reviewListPage({ rows, filter: reviewFilter }), "ตรวจคำตอบของพนักงาน");
    const filters = document.querySelector("[data-training-filters]");
    const table = document.querySelector("[data-training-review-table]");
    filters?.addEventListener("submit", (event) => event.preventDefault());
    filters?.addEventListener("change", () => {
      reviewFilter = { person: filters.elements.person.value, dept: filters.elements.dept.value, caseId: filters.elements.caseId.value };
      if (table) table.innerHTML = pages.reviewTableHtml(rows, reviewFilter);
    });
  }

  async function renderReviewDetail(subId, ticket) {
    const who = owner;
    paint(pages.reviewListPage({ status: "loading" }), "ตรวจคำตอบของพนักงาน");
    let sub;
    try {
      sub = await rpc("app_training_review_detail", { p_submission_id: subId });
      if (!sub?.id) throw new Error("TRAINING_NOT_FOUND");
    } catch (error) {
      if (stale(ticket, who)) return;
      if (/TRAINING_NOT_FOUND/.test(String(error?.message))) return renderNotFound();
      paint(pages.reviewListPage({ status: "error" }), "ตรวจคำตอบของพนักงาน");
      showToast(friendlyError(error), "error");
      return;
    }
    if (stale(ticket, who)) return;
    paint(pages.reviewDetailPage(sub), `${content.findCase(sub.case_id)?.no ?? sub.case_id} · ตรวจคำตอบ`);
    bindComment(sub, ticket);
  }

  function bindComment(sub, ticket) {
    const form = document.querySelector("#training-comment");
    if (!form) return;
    const submit = form.querySelector('button[type="submit"]');
    let sending = false;
    clearErrorOnEdit(form);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (sending) return;
      const body = form.elements.body.value.trim();
      if (body.length < 2 || body.length > 2000) return showErrors(form, [{ name: "body", message: "เขียนความเห็น 2–2,000 ตัวอักษร" }]);
      const who = owner;
      sending = true;
      setBusy(submit, true);
      try {
        const comments = await rpc("app_training_comment", { p_submission_id: sub.id, p_body: body });
        if (!Array.isArray(comments)) throw new Error("TRAINING_UNREADABLE");
        showToast("ส่งความเห็นแล้ว");
        if (stale(ticket, who)) return;
        const box = document.querySelector("[data-training-comments]");
        if (!box) return;
        box.outerHTML = pages.reviewCommentsHtml(comments);
        bindComment({ ...sub, comments }, ticket);
        document.querySelector("#training-comments-title")?.setAttribute("tabindex", "-1");
        document.querySelector("#training-comments-title")?.focus({ preventScroll: true });
      } catch (error) {
        showToast(friendlyError(error), "error");
      } finally {
        sending = false;
        setBusy(submit, false);
      }
    });
  }

  function renderTraining(params) {
    forgetOtherUser();
    const ticket = ++version;
    pageHash = location.hash;
    const route = pages.readRoute(params);
    if (!route) return renderNotFound();
    if (!route.topic) return paint(pages.chooserPage(), TITLE);
    if (route.view === "review") {
      if (!isReviewer(employeeOf())) return renderNotFound();
      return route.sub ? renderReviewDetail(route.sub, ticket) : renderReviewList(ticket);
    }
    if (!route.caseId) return renderTopic(route, ticket);
    return renderCase(route, ticket);
  }

  const modules = (window.MNP_REQUEST_MODULES ??= {});
  modules.TRAINING = {
    code: "TRAINING",
    enabled: true,
    standalone: true,
    label: TITLE,
    palette: "ncr",
    // ฐานข้อมูลไม่รับคำตอบจาก admin ในโหมดทดสอบ จึงซ่อนเมนูในโหมดทดสอบ
    sandbox: false,
    navAllowed: (employee) => Boolean(employee),
    nav: [{ path: PATH, label: TITLE, icon: NAV_ICON }],
    pages: { [PATH]: renderTraining },
    reviewerRoles: REVIEWER_ROLES,
    errorMessages: {
      TRAINING_INVALID_CASE: "ไม่พบใบฝึกนี้ โหลดหน้าใหม่แล้วลองอีกครั้ง",
      TRAINING_INVALID_ANSWER: "ส่งคำตอบไม่ได้ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง",
      TRAINING_CAUSES_REQUIRED: "เลือกหมวดเกิดจาก (4M+E) อย่างน้อย 1 หมวด",
      TRAINING_ROOT_CAUSE_REQUIRED: "เขียนสาเหตุของปัญหา 5–5,000 ตัวอักษร",
      TRAINING_CORRECTION_REQUIRED: "เขียนแนวทางการแก้ไขปัญหา 5–5,000 ตัวอักษร",
      TRAINING_PREVENTION_INVALID: "ถ้าเขียนแนวทางการป้องกัน ต้องมี 5–5,000 ตัวอักษร (หรือเว้นว่าง)",
      TRAINING_COMMENT_INVALID: "เขียนความเห็น 2–2,000 ตัวอักษร",
      TRAINING_NOT_FOUND: "ไม่พบคำตอบนี้",
      TRAINING_NOT_SAVED: "ระบบไม่ได้บันทึกคำตอบ กรุณาส่งอีกครั้ง",
      TRAINING_UNREADABLE: "อ่านข้อมูลจากระบบไม่ได้ ลองเปิดหน้านี้ใหม่",
    },
  };
})();
