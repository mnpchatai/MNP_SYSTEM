// โมดูล "อบรมการทำงาน" ของ Pilot Web (#/training) — เมนูซ้ายของตัวเอง (standalone เหมือน MNP LAB / ระบบสำนักงาน)
// หัวข้อแรก: การตอบ NCR (บทเรียน + ฝึกตอบใบจำลอง + ตรวจคำตอบเบื้องต้น + คำตอบตัวอย่าง)
// เนื้อหา/ตัวตรวจอยู่ที่ training-ncr.js และ HTML ที่ training-pages.js ไฟล์นี้ดูแลเฉพาะการเชื่อมต่อ: ลงทะเบียนเมนูและผูกเหตุการณ์ของหน้า
//
// ไม่บันทึกอะไรเลย (เจ้าของระบบกำหนด 2026-12-02): ไม่มี RPC ไม่มีตาราง ไม่มี migration ไม่ใช้เลข NCR จริงหรือเลขทดสอบ
// คำตอบที่พิมพ์ค้างอยู่ในหน่วยความจำของแท็บนี้เท่านั้น (สลับไปบทเรียนแล้วกลับมาได้) รีโหลดหน้า = หายหมด · ผู้ใช้คนอื่นล็อกอินในแท็บเดียวกัน = ล้าง
//
// ใครเห็น: พนักงานทุกคนที่ล็อกอิน รวมบัญชี lab-only (modules/lab-only-access.js มีรหัส TRAINING และหน้า training)
// และแผนกที่จำกัดโมดูล เช่น ID (modules/department-access.js มี TRAINING ในรายการอนุญาต)
// โหมดทดสอบ (sandbox: true): ยังเห็นเมนูนี้ เพราะไม่มีข้อมูลให้แยกระหว่างจริง/ทดสอบ (ไม่เรียกฐานข้อมูลเลย)
//
// ไฟล์นี้โหลดก่อน app.js (ดู index.html) — เรียก helper ของ app.js (app, shell, bindShell, renderNotFound, confirmDialog) เฉพาะตอนเปิดหน้า/ตอนผู้ใช้กด
(function registerTrainingModule() {
  const content = window.MNP_TRAINING_NCR;
  const pages = window.MNP_TRAINING_PAGES;
  if (!content || !pages) return;

  const PATH = pages.PATH;
  const TITLE = "อบรมการทำงาน";
  const NAV_ICON = window.MNP_UI_ICONS?.icon("flag") ?? "";

  // คำตอบที่กำลังฝึก ต่อใบจำลอง: { answer, review, ticks } — หน่วยความจำของหน้าเท่านั้น
  const sessions = new Map();
  const sessionOf = (id) => {
    if (!sessions.has(id)) sessions.set(id, { answer: {}, review: null, ticks: new Set() });
    return sessions.get(id);
  };
  // ผู้ใช้คนอื่นล็อกอินในแท็บเดียวกัน (เครื่องร่วมในห้องอบรม) ไม่เห็นคำตอบของคนก่อน: ล้างเมื่อ id พนักงานเปลี่ยน
  let sessionsOwner = null;
  const forgetOtherUser = () => {
    const owner = typeof state === "object" ? state?.employee?.id ?? null : null;
    if (owner !== sessionsOwner) sessions.clear();
    sessionsOwner = owner;
  };
  const doneIds = () => new Set([...sessions].filter(([, value]) => value.review).map(([id]) => id));

  const readForm = (form) => ({
    causes: [...form.querySelectorAll('input[name="causes"]:checked')].map((input) => input.value),
    root_cause: form.elements.root_cause.value,
    correction: form.elements.correction.value,
    prevention: form.elements.prevention.value,
  });
  const hasText = (answer) => Boolean(answer.causes?.length || [answer.root_cause, answer.correction, answer.prevention].some((value) => String(value ?? "").trim()));

  function paint(html, title) {
    app.innerHTML = shell(html, PATH, title);
    bindShell();
  }

  function bindCase(caseItem) {
    const form = document.querySelector(".training-answer");
    const aside = document.querySelector("[data-training-aside]");
    if (!form || !aside) return;
    const session = sessionOf(caseItem.id);
    const paintAside = () => {
      aside.innerHTML = pages.resultAsideHtml(caseItem, session);
    };
    // จำคำตอบระหว่างพิมพ์ (ไม่บันทึกที่ไหน แค่ไม่หายตอนสลับหน้าในแท็บเดียวกัน)
    // แก้คำตอบหลังกดตรวจ: ผลตรวจเดิมไม่ตรงกับข้อความแล้ว จึงซ่อนผลและคำตอบตัวอย่างจนกว่าจะกดตรวจใหม่
    form.addEventListener("input", () => {
      session.answer = readForm(form);
      if (session.review) {
        session.review = null;
        session.ticks = new Set();
        paintAside();
      }
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      session.answer = readForm(form);
      session.review = content.reviewAnswer(caseItem, session.answer);
      paintAside();
      const panel = aside.querySelector("[data-training-review]");
      panel?.focus({ preventScroll: true });
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      panel?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    });
    form.querySelector("[data-training-clear]")?.addEventListener("click", async () => {
      // กล่องยืนยันกลางของ app.js (confirmDialog) ไม่ใช้ window.confirm
      if (hasText(readForm(form)) && !(await confirmDialog({ title: "ล้างคำตอบของใบนี้?", message: "คำตอบที่พิมพ์ไว้ในใบนี้จะหายทั้งหมด", confirmLabel: "ล้างคำตอบ", danger: true }))) return;
      // ไม่ใช้ reset ของฟอร์ม: ฟอร์มที่วาดจากคำตอบเดิมมีค่านั้นเป็นค่าเริ่มต้น reset จะคืนคำตอบเดิมกลับมา
      form.querySelectorAll("textarea").forEach((field) => { field.value = ""; });
      form.querySelectorAll('input[name="causes"]').forEach((box) => { box.checked = false; });
      Object.assign(session, { answer: {}, review: null, ticks: new Set() });
      paintAside();
      form.querySelector("input, textarea")?.focus();
    });
    form.querySelector("[data-training-print]")?.addEventListener("click", () => window.print());
    // ติ๊กตรวจเอง (ไม่บันทึก)
    aside.addEventListener("change", (event) => {
      const id = event.target?.dataset?.trainingTick;
      if (!id) return;
      if (event.target.checked) session.ticks.add(id);
      else session.ticks.delete(id);
    });
  }

  // แท็บแผนกเริ่มที่แผนกของผู้ใช้ ถ้าเป็นหนึ่งใน 5 แผนกที่มีใบจำลอง (RB GR PT BG PK) · แผนกอื่นเริ่มที่แผนกแรก
  function ownDept() {
    const code = (typeof state === "object" ? state?.employee?.department?.code : "") ?? "";
    return content.findDept(code) ? code : content.DEPARTMENTS[0].code;
  }

  function renderTraining(params) {
    forgetOtherUser();
    const route = pages.readRoute(params);
    if (!route) return renderNotFound();
    if (!route.topic) return paint(pages.chooserPage(), TITLE);
    if (!route.caseId) return paint(pages.ncrTopicPage({ done: doneIds(), dept: route.dept ?? ownDept() }), "การตอบ NCR");
    const caseItem = content.findCase(route.caseId);
    paint(pages.casePage(caseItem, sessionOf(caseItem.id)), `${caseItem.no} · ฝึกตอบ NCR`);
    bindCase(caseItem);
  }

  const modules = (window.MNP_REQUEST_MODULES ??= {});
  modules.TRAINING = {
    code: "TRAINING",
    enabled: true,
    standalone: true,
    label: TITLE,
    palette: "ncr",
    // ไม่มีข้อมูลในฐานข้อมูล จึงเปิดได้ทั้งโหมดใช้งานจริงและโหมดทดสอบ
    sandbox: true,
    navAllowed: (employee) => Boolean(employee),
    nav: [{ path: PATH, label: TITLE, icon: NAV_ICON }],
    pages: { [PATH]: renderTraining },
  };
})();
