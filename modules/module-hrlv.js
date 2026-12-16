// ใบลาออนไลน์ (HR · แทนฟอร์มกระดาษ HR-FM17) ของ Pilot Web — หน้าอยู่ใต้ #/office?module=leave (ระบบสำนักงาน › ทรัพยากรบุคคล (HR) › ใบลาออนไลน์)
//
//   (ไม่มี view) / view=mine   ใบลาของฉัน: ยอดสิทธิ์ปีนี้ + รายการใบ + ปุ่ม "ยื่นใบลา" + พิมพ์ทะเบียนรายปีของตัวเอง
//   view=approvals             รออนุมัติ (ผู้จัดการแผนก · HR · ผู้จัดการทั่วไป/โรงงานตามขั้นที่ใบรออยู่)
//   view=hr&part=all|evidence|ledger   (HR) ทุกใบ + ตัวกรอง · ใบที่รอหลักฐาน/เลยกำหนด · ทะเบียนรายปีต่อพนักงาน + พิมพ์ · ปุ่ม "บันทึกใบลาแทนพนักงาน"
//   view=settings&part=profiles|types|rules|overrides|staff|form   (HR) ข้อมูลพนักงาน · ประเภทลา · กฎสิทธิ์ · ปรับสิทธิ์รายคน · รายชื่อ HR · รหัสฟอร์ม/เลขเอกสาร
//   view=new[&mode=behalf]     ฟอร์มยื่นใบลา (ลา+ / ลา− · ทั้งวัน/ครึ่งวัน/รายชั่วโมง · ตัวอย่างจำนวนวันจากฐานข้อมูล · แนบไฟล์ไม่บังคับ)
//   view=order&id=<uuid>       รายละเอียดใบ + สายอนุมัติ + ไทม์ไลน์ + ปุ่มตาม allowed_actions (อนุมัติ/ไม่อนุมัติ/ยกเลิก/แนบไฟล์เพิ่ม · HR: เปลี่ยนประเภทลา/ขอหลักฐาน)
//   view=print&group=plus|minus&year=<ค.ศ.>[&employee=<uuid>]   ใบพิมพ์ A4 แนวนอน ใบลาหยุดงาน (ลา+) / ใบบันทึกหยุดงาน (ลา−) ตามฟอร์ม HR-FM17
//
// การเปิดใช้: model.SANDBOX_ONLY = true → ใช้ได้เฉพาะในโหมดทดสอบ (เจ้าของสั่ง 04/12/2026) · โหมดปกติการ์ด HR ยังเป็น "ระบบกำลังพัฒนา" (ดู modeAllowed ใน module-office.js)
// ฐานข้อมูล: supabase/migrations/20270210010000_hrlv_leave_requests.sql · ทุกอย่างเรียกผ่าน RPC app_hrlv_* (สายอนุมัติ การนับวัน สิทธิ์วันลา เลขที่เอกสารตัดสินที่ฐานข้อมูลทั้งหมด) · สัญญาที่ docs/hrlv-contract.md
// หน้าเว็บแค่ซ่อน/แสดงแท็บและปุ่มตาม app_hrlv_my_role กับ allowed_actions เป็น UX ล้วน · ข้อมูลล้วนอยู่ที่ hrlv-model.js · HTML อยู่ที่ hrlv-pages.js / hrlv-print.js
// ไฟล์นี้ดูแลเฉพาะการเรียก RPC กล่องยืนยัน และผูกเหตุการณ์ · ยังไม่มีการแจ้งเตือน/ลิงก์ /office/leave/ (ใบทดสอบไม่ส่งแจ้งเตือน) · ลิงก์ตรงเปิดใบ: #/office?module=leave&view=order&id=<uuid>
// ไฟล์นี้โหลดก่อน app.js (ดู index.html) เรียก helper ของ app.js (state, sb, app, shell, bindShell, loadingShell, renderNotFound, showToast, friendlyError,
// confirmDialog, textPromptDialog, setFormBusy, setButtonBusy, renderRoute, escapeHtml) ได้เพราะถูกเรียกหลัง app.js โหลดเสร็จ
(function registerHrlvModule() {
  const model = window.MNP_HRLV_MODEL;
  const pages = window.MNP_HRLV_PAGES;
  const printer = window.MNP_HRLV_PRINT;
  const uploadPages = window.MNP_ITWO_PAGES; // แผงความคืบหน้าอัปโหลดไฟล์ของใบสั่งงาน IT (ใช้ร่วมกัน ไม่คัดลอก)
  if (!model || !pages || !printer || !uploadPages) return;

  const PATH = "office"; // หน้าของโมดูลนี้ใช้เส้นทางของระบบสำนักงาน (เมนูข้างไฮไลต์ "ระบบสำนักงาน")
  const TITLE = "ใบลาออนไลน์";
  const PURGE_TEXT = "ล้างข้อมูลใบลาทดสอบ";
  const REMOVE_CHUNK = 100; // ลบไฟล์ทดสอบใน Storage ครั้งละกี่ไฟล์
  const PREVIEW_DELAY_MS = 350; // รอผู้ใช้พิมพ์/เลือกค้างก่อนถามจำนวนวันจากฐานข้อมูล
  let pageVersion = 0; // หน้าเก่าที่โหลดช้ากว่าหน้าใหม่ต้องไม่วาดทับ
  let pageHash = ""; // location.hash ตอนเริ่มวาดหน้าล่าสุด: ผู้ใช้ออกไปหน้าอื่นระหว่างรอข้อมูล หน้านี้ต้องไม่วาดทับหน้านั้น
  let unsavedProbe = null; // นับสิ่งที่กรอกค้างยังไม่ส่ง (app.js เรียกผ่าน MNP_HRLV.unsavedCount ก่อนออกจากหน้า)

  const isSandbox = () => Boolean(state.sandbox?.active);
  // เปิดใช้ได้เมื่อ: ไม่ได้จำกัดเฉพาะโหมดทดสอบ หรืออยู่ในโหมดทดสอบ (ค่าเริ่มต้นตอนนี้ = เฉพาะโหมดทดสอบ)
  const enabled = () => !model.SANDBOX_ONLY || isSandbox();
  const navigate = (hash) => { location.hash = hash; };

  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }
  // อ่านแบบไม่ทำให้หน้าล้ม (ตัวเลขบนแท็บ/การ์ดเป็นส่วนเสริม) ไม่สำเร็จ = null
  const attempt = (promise) => promise.then((value) => ({ value }), () => null);
  const list = (value) => (Array.isArray(value) ? value : []);

  // ข้อความข้อผิดพลาดภาษาไทยจาก RPC: ข้อความไทยของฐานข้อมูลส่งต่อตรง ๆ · ไม่ได้คำตอบ (เน็ตหลุด) = "ผลไม่แน่ชัด กรุณาตรวจรายการก่อนกดซ้ำ"
  // ข้อผิดพลาดที่ไม่ใช่ข้อความไทยของฐานข้อมูลส่งเข้า log ของ master (เหมือน friendlyError ของ app.js)
  function failure(error, { write = false } = {}) {
    const info = model.describeError(error, { write });
    if (!info.forwarded) window.MNP_ERROR_LOG?.report(error);
    return info;
  }

  function paint(html, title, version, tabTitle = title) {
    // เทียบทั้งรุ่นของหน้า (มีหน้าของโมดูลนี้ใหม่กว่า) และ hash ปัจจุบัน (ผู้ใช้ไปหน้าอื่นนอกโมดูลนี้ ซึ่งไม่ทำให้รุ่นเปลี่ยน)
    if (version !== pageVersion || location.hash !== pageHash) return false;
    app.innerHTML = shell(html, PATH, title, tabTitle);
    bindShell();
    return true;
  }
  function errorPage(error, version) {
    console.error(error);
    const info = failure(error);
    if (!paint(pages.page(`${pages.head({ title: TITLE })}${pages.errorCard(info.message, { retry: info.kind === "unknown" })}`), TITLE, version)) return;
    document.querySelector("#hrlv-retry")?.addEventListener("click", () => renderRoute());
  }
  const showMessage = (host, html, kind = "error") => {
    host.innerHTML = `<div class="form-message ${kind}" role="${kind === "error" ? "alert" : "status"}">${html}</div>`;
    host.scrollIntoView?.({ block: "nearest" });
  };

  /* ---------- ตัวเลขบนการ์ด (หน้าทรัพยากรบุคคล) ---------- */
  // ป้ายหลัก openCount = ใบที่ผู้ใช้เห็นและยังไม่จบ (ใบของฉัน + ที่รอฉันอนุมัติ + (HR) ที่รอหลักฐาน แบบไม่นับซ้ำ) · อ่านแหล่งใดไม่ได้ = null (การ์ดแสดง "ดูสถานะ")
  // ป้ายรอง "N รอคุณ" = รออนุมัติ + (HR) หลักฐานเลยกำหนด + ใบของฉันที่ถูกขอหลักฐาน · ไม่อยู่ในโหมดที่เปิดใช้ = ไม่นับ (คืน null)
  async function loadCardSummary() {
    if (!enabled()) return null;
    let role;
    try {
      role = await rpc("app_hrlv_my_role");
    } catch {
      return null;
    }
    const [mine, pending, evidence] = await Promise.all([
      attempt(rpc("app_hrlv_list_mine")),
      role?.can_approve ? attempt(rpc("app_hrlv_list_pending")) : null,
      role?.is_hr ? attempt(rpc("app_hrlv_list_evidence")) : null,
    ]);
    const countable = Boolean(mine && (!role?.can_approve || pending) && (!role?.is_hr || evidence));
    const toProve = mine ? list(mine.value).filter((row) => row.evidence_status === "requested" || row.evidence_status === "overdue").length : null;
    return model.cardSummary({
      openCount: countable ? model.openLeaveCount(mine.value, pending?.value, evidence?.value) : null,
      approvals: pending ? list(pending.value).filter((row) => !model.CLOSED_STATUSES.includes(row.status)).length : null,
      overdue: evidence ? list(evidence.value).filter((row) => row.evidence_status === "overdue").length : null,
      toProve,
    });
  }

  /* ---------- งานบนหน้าแรก "งานของคุณวันนี้" ---------- */
  // ต้องจัดการ = ใบที่รอฉันอนุมัติ · (HR) หลักฐานเลยกำหนด · ใบของฉันที่ถูกขอหลักฐาน · ใบอื่นของฉันที่ยังไม่จบอยู่ใน "ใบของฉันที่ยังไม่จบ"
  // ไม่อยู่ในโหมดที่เปิดใช้ = ไม่มีงาน (ผลว่าง ไม่เรียกฐานข้อมูล) · ล้มแล้ว throw ให้หน้าแรกซ่อนเฉพาะโมดูลนี้
  async function loadHome() {
    if (!enabled()) return { tasks: [], mine: [] };
    const role = await rpc("app_hrlv_my_role");
    const [mine, pending, evidence] = await Promise.all([
      rpc("app_hrlv_list_mine"),
      role?.can_approve ? rpc("app_hrlv_list_pending") : [],
      role?.is_hr ? rpc("app_hrlv_list_evidence") : [],
    ]);
    return model.homeWork({ role, pending, evidence, mine });
  }

  /* ---------- เส้นทาง ---------- */
  async function render(params) {
    pageVersion += 1;
    const version = pageVersion;
    pageHash = location.hash;
    unsavedProbe = null; // หน้าใหม่ = ของค้างของหน้าเก่าไม่เกี่ยวแล้ว
    if (!enabled()) { navigate("#/office?module=hr"); return; } // โหมดปกติ: การ์ดยังเป็น "กำลังพัฒนา" ไม่เปิดหน้าของโมดูลนี้
    const view = model.readView(params);
    if (!view) return renderNotFound();
    loadingShell(PATH, TITLE);
    let role;
    try {
      role = await rpc("app_hrlv_my_role");
    } catch (error) {
      return errorPage(error, version);
    }
    // แท็บที่ไม่มีสิทธิ์เห็น (พิมพ์ URL เอง) พากลับ "ใบลาของฉัน" ก่อนเรียกข้อมูลใด ๆ
    if (!model.viewAllowed(view, role)) { navigate(model.leaveUrl("mine")); return; }
    try {
      if (view === "new") return await renderNew(role, version, params);
      if (view === "order") return await renderOrder(params.get("id"), role, version);
      if (view === "print") return await renderPrint(params, role, version);
      return await renderTab(view, role, version, params);
    } catch (error) {
      return errorPage(error, version);
    }
  }

  /* ---------- แท็บ ---------- */
  const currentYear = () => Number(model.todayBangkok().slice(0, 4));
  // รายชื่อพนักงานสำหรับกล่องเลือก (HR): ผลของ app_hrlv_list_profiles (ฐานข้อมูลส่งเฉพาะพนักงานในโหมดเดียวกับผู้เรียก)
  const loadProfiles = (onlyMissing = false) => rpc("app_hrlv_list_profiles", { p_only_missing: onlyMissing });

  async function renderTab(view, role, version, params) {
    const hrPart = model.readPart(params, model.HR_PARTS, "all");
    const settingsPart = model.readPart(params, model.SETTINGS_PARTS, "profiles");
    const year = model.readYear(params.get("year"), currentYear());
    // ตัวเลขบนแท็บอื่นอ่านขนานไปด้วย ไม่รอและไม่ทำให้หน้าล้ม
    const wantApprovalCount = role.can_approve && view !== "approvals";
    const wantEvidence = role.is_hr && (view !== "hr" || hrPart !== "evidence");
    const wantMine = view !== "mine";
    const side = Promise.all([
      wantApprovalCount ? attempt(rpc("app_hrlv_pending_count")) : null,
      wantEvidence ? attempt(rpc("app_hrlv_list_evidence")) : null,
      wantMine ? attempt(rpc("app_hrlv_list_mine")) : null,
    ]);
    const body = await tabBody(view, { role, params, hrPart, settingsPart, year });
    const [approvalsCount, evidenceRows, mineRows] = await side;
    const counts = {
      approvals: view === "approvals" ? list(body.rows).filter((row) => !model.CLOSED_STATUSES.includes(row.status)).length : approvalsCount?.value,
      hr: body.overdue ?? (evidenceRows ? list(evidenceRows.value).filter((row) => row.evidence_status === "overdue").length : undefined),
      mine: view === "mine" ? list(body.rows).filter((row) => row.evidence_status === "requested" || row.evidence_status === "overdue").length
        : mineRows ? list(mineRows.value).filter((row) => row.evidence_status === "requested" || row.evidence_status === "overdue").length : undefined,
    };
    const actions = view === "mine" ? pages.newButton() : view === "hr" ? pages.behalfButton() : "";
    const sub = view === "hr" ? pages.subNav("hr", model.HR_PARTS, hrPart, "ส่วนของ HR") : view === "settings" ? pages.subNav("settings", model.SETTINGS_PARTS, settingsPart, "หมวดตั้งค่า") : "";
    const html = pages.page(`${pages.head({ actions, isTest: Boolean(role.is_test) })}${pages.tabs(role, view, counts)}${sub}${body.html}${isSandbox() ? pages.purgeRow() : ""}`);
    if (!paint(html, TITLE, version)) return;
    bindPurge();
    body.bind?.();
  }

  // เนื้อหาของแต่ละแท็บ · คืน { html, rows?, overdue?, bind? } (rows ใช้นับตัวเลขบนแท็บ · bind ผูกเหตุการณ์หลังวาด)
  async function tabBody(view, ctx) {
    const { role, params, year } = ctx;
    if (view === "mine") {
      const [balance, rows] = await Promise.all([attempt(rpc("app_hrlv_my_balance", { p_year: year })), rpc("app_hrlv_list_mine")]);
      return { rows, html: `${role.has_profile === false ? `<section class="card"><div class="form-message warning" role="status">${escapeHtml(model.NO_PROFILE_MESSAGE)}</div></section>` : pages.balanceCard(balance?.value)}${pages.mineList(rows)}${role.has_profile === false ? "" : pages.ownPrintCard(year)}` };
    }
    if (view === "approvals") {
      const rows = await rpc("app_hrlv_list_pending");
      return { rows, html: pages.approvalsList(rows) };
    }
    if (view === "hr") return hrBody(ctx);
    return settingsBody(ctx, params);
  }

  /* ---------- HR: ทุกใบ / รอหลักฐาน / ทะเบียนรายปี ---------- */
  async function hrBody({ params, hrPart, year }) {
    if (hrPart === "evidence") {
      const onlyOpen = params.get("all") !== "1";
      const rows = await rpc("app_hrlv_list_evidence", { p_only_open: onlyOpen });
      return { html: pages.evidenceList(rows, { onlyOpen }), overdue: list(rows).filter((row) => row.evidence_status === "overdue").length };
    }
    if (hrPart === "ledger") {
      const employeeId = model.isUuid(params.get("employee")) ? params.get("employee") : "";
      const [profiles, types, ledger] = await Promise.all([
        loadProfiles(false),
        rpc("app_hrlv_list_leave_types", { p_include_inactive: false }),
        employeeId ? rpc("app_hrlv_ledger", { p_employee_id: employeeId, p_year: year }) : null,
      ]);
      return {
        html: pages.ledgerPart({ employees: model.employeeOptions(profiles, { onlyWithProfile: true }), employeeId, year, years: model.yearOptions(), ledger, balance: ledger?.balance ?? null, types }),
        bind: () => bindPicker("#hrlv-ledger-form", (data) => model.leaveUrl("hr", { part: "ledger", employee: data.get("employee"), year: data.get("year") })),
      };
    }
    const status = model.HR_STATUS_FILTERS.some((item) => item.value === (params.get("status") ?? "")) ? params.get("status") ?? "" : "";
    const department = params.get("department") ?? "";
    const query = params.get("query") ?? "";
    const all = await rpc("app_hrlv_list_hr", { p_status: status || null, p_year: year });
    const rows = model.filterRows(all, { department, query });
    return {
      html: `<section class="card">${pages.hrFilters({ status, year, years: model.yearOptions(), department, departments: model.departmentsOf(all), query })}</section>${pages.hrAllList(rows)}`,
      bind: () => bindPicker("#hrlv-hr-filter", (data) => model.leaveUrl("hr", { part: "all", status: data.get("status"), year: data.get("year"), department: data.get("department"), query: String(data.get("query") ?? "").trim() })),
    };
  }
  // ฟอร์มเลือก/กรองที่ส่งไปเป็น URL (ลิงก์ที่คัดลอกได้ ปุ่มย้อนกลับของเบราว์เซอร์ใช้ได้)
  function bindPicker(selector, urlOf) {
    const form = document.querySelector(selector);
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      if (selector === "#hrlv-ledger-form" && !data.get("employee")) { window.MNP_FORM_STEPS.showFieldErrors(form, [{ name: "employee", message: "กรุณาเลือกพนักงาน" }]); return; }
      navigate(urlOf(data));
    });
  }

  /* ---------- ตั้งค่า (HR) ---------- */
  async function settingsBody({ role, params, settingsPart, year }) {
    const fail = (error) => showToast(failure(error, { write: true }).message, "error");
    const confirmSave = (title, message, confirmLabel) => confirmDialog({ title, message, confirmLabel });
    const steps = window.MNP_FORM_STEPS;
    const check = (form, rules, values) => {
      const errors = steps.validate(rules, values);
      if (errors.length) { steps.showFieldErrors(form, errors); return false; }
      steps.clearFieldErrors(form);
      return true;
    };
    const done = async (message) => { showToast(message); await renderRoute(); };
    const fillSelect = (select, value) => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); };

    if (settingsPart === "types") {
      const types = await rpc("app_hrlv_list_leave_types", { p_include_inactive: true });
      return { html: pages.typesPart({ types }), bind: () => bindTypes({ types, check, confirmSave, done, fail, fillSelect }) };
    }
    if (settingsPart === "rules") {
      const [rules, types] = await Promise.all([rpc("app_hrlv_list_quota_rules"), rpc("app_hrlv_list_leave_types", { p_include_inactive: false })]);
      return { html: pages.rulesPart({ rules, types }), bind: () => bindRules({ rules, check, confirmSave, done, fail, fillSelect }) };
    }
    if (settingsPart === "overrides") {
      const employeeId = model.isUuid(params.get("employee")) ? params.get("employee") : "";
      const [profiles, types, overrides, balance] = await Promise.all([
        loadProfiles(false),
        rpc("app_hrlv_list_leave_types", { p_include_inactive: false }),
        employeeId ? rpc("app_hrlv_list_quota_overrides", { p_employee_id: employeeId, p_year: year }) : [],
        employeeId ? attempt(rpc("app_hrlv_employee_balance", { p_employee_id: employeeId, p_year: year })) : null,
      ]);
      return {
        html: pages.overridesPart({ employees: model.employeeOptions(profiles, { onlyWithProfile: true }), employeeId, year, years: model.yearOptions(), types, overrides, balance: balance?.value ?? null }),
        bind: () => {
          bindPicker("#hrlv-override-pick", (data) => model.leaveUrl("settings", { part: "overrides", employee: data.get("employee"), year: data.get("year") }));
          bindOverride({ check, confirmSave, done, fail });
        },
      };
    }
    if (settingsPart === "staff") {
      const [staff, profiles] = await Promise.all([rpc("app_hrlv_list_staff"), attempt(loadProfiles(false))]);
      const candidates = list(profiles?.value).filter((row) => row.employee_no && row.is_active !== false).map((row) => ({ value: row.employee_no, label: `${row.employee_no} ${row.full_name}${row.department_name ? ` · ${row.department_name}` : ""}` }));
      return { html: pages.staffPart({ staff, myEmployeeNo: role.employee_no, isTest: Boolean(role.is_test), candidates }), bind: () => bindStaff({ role, confirmSave, done, fail }) };
    }
    if (settingsPart === "form") {
      const [settings, counter] = await Promise.all([rpc("app_hrlv_get_settings"), rpc("app_hrlv_get_doc_counter")]);
      return { html: pages.formPart({ settings, counter }), bind: () => bindFormSettings({ counter, check, confirmSave, done, fail }) };
    }
    // ข้อมูลพนักงาน (ค่าเริ่มต้น)
    const filter = model.readProfileFilter(params.get("filter"));
    const query = params.get("query") ?? "";
    const profiles = await loadProfiles(false); // โหลดทั้งหมดเสมอ: ตัวนับ "ตั้งค่าแล้ว X / N คน" ต้องนับทุกคน กรองฝั่งหน้าเว็บ
    return { html: pages.profilesPart({ profiles, filter, query }), bind: () => bindProfiles({ profiles, filter, query, confirmSave }) };
  }

  // ข้อมูลพนักงาน: แก้ในแถวได้เลย (ไม่มีฟอร์มแยก) + วางจาก Excel ครั้งละหลายคน
  // profiles = รายชื่อทั้งหมด (สำเนาที่อัปเดตในหน้านี้หลังบันทึกแต่ละแถว ไม่ต้องโหลดทั้งหน้าใหม่) · การกรอง/ค้นหาเป็น URL (ลิงก์คัดลอกได้)
  function bindProfiles({ profiles, filter, query, confirmSave }) {
    const search = document.querySelector("#hrlv-profile-search");
    search?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(search);
      navigate(model.leaveUrl("settings", { part: "profiles", filter: String(data.get("filter") ?? ""), query: String(data.get("query") ?? "").trim() }));
    });
    const people = profiles.map((row) => ({ ...row }));
    const byId = new Map(people.map((row) => [row.employee_id, row]));
    const host = document.querySelector("#hrlv-profile-rows"); // ไม่มีเมื่อกรองแล้วไม่พบใคร
    const summaryHost = document.querySelector("#hrlv-profile-summary");
    const pasteCard = document.querySelector("#hrlv-paste-card");
    const pasteText = document.querySelector("#hrlv-paste-text");
    const pasteResult = document.querySelector("#hrlv-paste-result");
    const today = model.todayBangkok();
    let pasteBusy = false;

    const rowOf = (id) => host?.querySelector(`[data-profile-row="${id}"]`) ?? null;
    const enhanceDates = (scope) => scope?.querySelectorAll?.('[data-pf="start"]').forEach((input) => window.MNP_DATE_PICKER?.enhance(input));
    const refreshSummary = () => { if (summaryHost) summaryHost.innerHTML = pages.profileSummary(model.profileCounts(people), { filter, query }); };
    // วาดแถวใหม่ตามข้อมูลล่าสุด (แถวอื่นไม่ถูกแตะ ช่องที่กรอกค้างในแถวอื่นจึงไม่หาย)
    const repaintRow = (id, options = {}) => {
      const row = rowOf(id);
      const data = byId.get(id);
      if (!row || !data) return null;
      row.outerHTML = pages.profileRow(data, { today, ...options });
      const fresh = rowOf(id);
      enhanceDates(fresh);
      return fresh;
    };
    const showRowError = (row, message) => {
      const slot = row?.querySelector('[data-pf="error"]');
      if (!slot) return;
      slot.textContent = message;
      slot.hidden = !message;
    };
    const lockRow = (row, locked) => row?.querySelectorAll("input, select, button").forEach((control) => { control.disabled = locked; });
    const readRow = (row) => ({
      employee_id: row.dataset.profileRow,
      employment_type: row.querySelector('[data-pf="type"]')?.value ?? "",
      start_date: row.querySelector('[data-pf="start"]')?.value ?? "",
      reason: row.querySelector('[data-pf="reason"]')?.value ?? "",
    });
    // เลื่อนไปที่ช่องประเภทของแถวถัดไปที่ยังไม่ตั้งค่า (ตั้งค่าต่อเนื่องได้โดยไม่ต้องหาแถวเอง)
    const focusNextMissing = (row) => {
      let next = row?.nextElementSibling ?? null;
      while (next && !next.classList.contains("is-missing")) next = next.nextElementSibling;
      const target = next?.querySelector('[data-pf="type"]');
      target?.focus();
      target?.scrollIntoView?.({ block: "center" });
    };

    async function saveRow(id, button) {
      const row = rowOf(id);
      const data = byId.get(id);
      if (!row || !data || button.disabled) return;
      const values = readRow(row);
      const isEdit = Boolean(data.has_profile);
      // แก้ข้อมูลเดิมแต่ค่าเท่าเดิม = ไม่มีอะไรต้องบันทึก (ฐานข้อมูลก็ไม่ทำอะไร) กลับเป็นแถวอ่านอย่างเดียว
      if (isEdit && values.employment_type === data.employment_type && values.start_date === data.start_date) {
        repaintRow(id);
        showToast("ไม่มีการเปลี่ยนแปลง");
        return;
      }
      const errors = model.validateProfileRow(values, { isEdit });
      if (errors.length) {
        showRowError(row, errors.map((item) => item.message).join(" · "));
        const first = { employment_type: "type", start_date: "start", reason: "reason" }[errors[0].name];
        row.querySelector(`[data-pf="${first}"]`)?.focus();
        return;
      }
      showRowError(row, "");
      setButtonBusy(button, true);
      lockRow(row, true);
      try {
        await rpc("app_hrlv_set_profile", model.profileParams(values));
      } catch (error) {
        showRowError(row, failure(error, { write: true }).message);
        lockRow(row, false);
        setButtonBusy(button, false);
        return;
      }
      data.has_profile = true;
      data.employment_type = values.employment_type;
      data.start_date = values.start_date;
      const fresh = repaintRow(id);
      refreshSummary();
      showToast(`บันทึกแล้ว: ${data.full_name} · ${model.employmentLabel(values.employment_type)} · เริ่มงาน ${model.formatDate(values.start_date)}`);
      if (!isEdit) focusNextMissing(fresh);
    }

    host?.addEventListener("click", (event) => {
      const edit = event.target.closest("[data-profile-edit]");
      if (edit) {
        const fresh = repaintRow(edit.dataset.profileEdit, { editing: true });
        fresh?.querySelector('[data-pf="type"]')?.focus();
        return;
      }
      const cancel = event.target.closest("[data-profile-cancel]");
      if (cancel) { repaintRow(cancel.dataset.profileCancel); return; }
      const save = event.target.closest("[data-profile-save]");
      if (save) saveRow(save.dataset.profileSave, save);
    });
    host?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !event.target.matches?.('[data-pf="reason"]')) return;
      event.preventDefault();
      event.target.closest("[data-profile-row]")?.querySelector("[data-profile-save]")?.click();
    });
    // วันที่เริ่มงานเปลี่ยน → อายุงานในแถวเปลี่ยนตามทันที
    host?.addEventListener("change", (event) => {
      if (!event.target.matches?.('[data-pf="start"]')) return;
      const age = event.target.closest("[data-profile-row]")?.querySelector('[data-pf="age"]');
      if (age) age.textContent = model.serviceAgeText(event.target.value, today) || "—";
    });
    enhanceDates(host);

    /* ----- วางจาก Excel ----- */
    const setPasteOpen = (open) => {
      if (!pasteCard) return;
      pasteCard.hidden = !open;
      document.querySelector("#hrlv-paste-open")?.setAttribute("aria-expanded", String(open));
      if (open) { pasteCard.scrollIntoView?.({ block: "nearest" }); pasteText?.focus(); }
    };
    document.querySelector("#hrlv-paste-open")?.addEventListener("click", () => setPasteOpen(Boolean(pasteCard?.hidden)));
    document.querySelector("#hrlv-paste-close")?.addEventListener("click", () => { if (!pasteBusy) setPasteOpen(false); });
    let review = null;
    document.querySelector("#hrlv-paste-check")?.addEventListener("click", () => {
      if (pasteBusy) return;
      const result = model.parseProfilePaste(pasteText.value, people);
      if (result.error) { review = null; showMessage(pasteResult, escapeHtml(result.error)); return; }
      review = result;
      pasteResult.innerHTML = pages.pasteReview(review);
      pasteResult.scrollIntoView?.({ block: "nearest" });
    });
    pasteResult?.addEventListener("click", async (event) => {
      if (!event.target.closest("#hrlv-paste-save") || !review || pasteBusy) return;
      const saveButton = event.target.closest("#hrlv-paste-save");
      let reason = "";
      if (review.needsReason) {
        const input = pasteResult.querySelector("#hrlv-paste-reason");
        reason = String(input?.value ?? "").trim();
        const problem = model.validateProfileReason(reason, { required: true });
        if (problem) { window.MNP_FORM_STEPS?.showFieldErrors(pasteResult, [{ name: "reason", message: problem }]); input?.focus(); return; }
        window.MNP_FORM_STEPS?.clearFieldErrors(pasteResult);
      }
      const total = review.savable.length;
      if (!(await confirmSave(`บันทึกข้อมูลพนักงาน ${total} คน?`, `ตั้งค่าใหม่ ${review.counts.new} คน · เปลี่ยนจากค่าเดิม ${review.counts.change} คน · ระบบบันทึกทีละคนตามลำดับ และบันทึกก่อน→หลังในประวัติที่ลบไม่ได้`, "บันทึก"))) return;
      pasteBusy = true;
      setButtonBusy(saveButton, true);
      const progress = pasteResult.querySelector("#hrlv-paste-progress");
      const results = await model.runProfileBatch(review.savable, (params) => rpc("app_hrlv_set_profile", params), {
        reason,
        describe: (error) => failure(error, { write: true }).message,
        onProgress: ({ done, total: count }) => { if (progress) progress.textContent = done < count ? `กำลังบันทึก ${done + 1}/${count} …` : ""; },
      });
      for (const item of results.filter((entry) => entry.ok)) {
        const data = byId.get(item.row.employeeId);
        if (!data) continue;
        data.has_profile = true;
        data.employment_type = item.row.employmentType;
        data.start_date = item.row.startDate;
        repaintRow(data.employee_id);
      }
      refreshSummary();
      const summary = model.batchSummary(results);
      showToast(summary.message, summary.complete ? "success" : "error");
      pasteResult.innerHTML = pages.pasteResult(results);
      if (summary.complete && pasteText) pasteText.value = "";
      review = null;
      pasteBusy = false;
    });

    // ช่องที่กรอกค้างยังไม่บันทึก (app.js ถามก่อนออกจากหน้า): แถวที่ค่าไม่ตรงค่าเดิม/พิมพ์เหตุผลไว้ + ข้อความที่วางค้าง
    const dirtyRows = () => [...(host?.querySelectorAll("[data-profile-row]") ?? [])].filter((row) => {
      const type = row.querySelector('[data-pf="type"]');
      if (!type) return false; // แถวอ่านอย่างเดียว
      const start = row.querySelector('[data-pf="start"]')?.value ?? "";
      const reason = row.querySelector('[data-pf="reason"]')?.value ?? "";
      return type.value !== (row.dataset.origType ?? "") || start !== (row.dataset.origStart ?? "") || reason.trim() !== "";
    }).length;
    unsavedProbe = () => (pasteCard && !pasteCard.isConnected ? 0 : dirtyRows() + (pasteBusy || String(pasteText?.value ?? "").trim() !== "" ? 1 : 0));
  }

  function bindTypes({ check, confirmSave, done, fail }) {
    const form = document.querySelector("#hrlv-type-form");
    if (!form) return;
    const field = (name) => form.querySelector(`[name="${name}"]`);
    const title = document.querySelector("#hrlv-type-form-title");
    const reset = () => {
      field("id").value = "";
      form.reset();
      field("sort_order").value = "100";
      field("is_active").checked = true;
      if (title) title.textContent = "เพิ่มประเภทลา";
    };
    document.querySelector("#hrlv-type-reset")?.addEventListener("click", reset);
    document.querySelectorAll("[data-type-edit]").forEach((button) => button.addEventListener("click", () => {
      field("id").value = button.dataset.typeEdit;
      field("name_th").value = button.dataset.typeName ?? "";
      form.querySelectorAll('[name="pay_group"]').forEach((radio) => { radio.checked = radio.value === button.dataset.typeGroup; });
      field("sort_order").value = button.dataset.typeSort ?? "";
      field("attach_hint_days").value = button.dataset.typeHint ?? "";
      field("max_backdate_days").value = button.dataset.typeBackdate ?? "";
      field("is_active").checked = button.dataset.typeActive === "1";
      if (title) title.textContent = `แก้ไขประเภทลา: ${button.dataset.typeName}`;
      document.querySelector("#hrlv-type-card")?.scrollIntoView?.({ block: "center" });
    }));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = { id: field("id").value, name_th: field("name_th").value, pay_group: form.querySelector('[name="pay_group"]:checked')?.value ?? "", sort_order: field("sort_order").value, attach_hint_days: field("attach_hint_days").value, max_backdate_days: field("max_backdate_days").value, is_active: field("is_active").checked };
      if (!check(form, model.typeRules(), values)) return;
      if (!(await confirmSave(values.id ? "บันทึกการแก้ประเภทลา?" : "เพิ่มประเภทลานี้?", `${values.name_th.trim()} · ${model.payGroupLabel(values.pay_group)}${values.is_active ? "" : " · ปิดใช้งาน"} · ใบเดิมไม่กระทบเมื่อเปลี่ยนกลุ่ม · ลบประเภทไม่ได้ (ปิดใช้งานแทน)`, "บันทึก"))) return;
      setFormBusy(form, true);
      try {
        await rpc("app_hrlv_save_leave_type", model.typeParams(values));
        await done("บันทึกประเภทลาแล้ว");
      } catch (error) {
        fail(error);
        setFormBusy(form, false);
      }
    });
  }

  function bindRules({ rules, check, confirmSave, done, fail, fillSelect }) {
    const form = document.querySelector("#hrlv-rule-form");
    if (!form) return;
    const field = (name) => form.querySelector(`[name="${name}"]`);
    const warning = document.querySelector("#hrlv-rule-warning");
    // เตือนเมื่อเลือกประเภทลาที่ยังไม่มีกฎเลย: พอเพิ่มกฎแล้ว พนักงานที่ไม่ตรงกฎจะได้ 0 วัน
    const syncWarning = () => {
      const text = model.quotaRuleWarning(rules, field("leave_type_id").value, field("id").value || null);
      warning.hidden = !text;
      warning.textContent = text;
    };
    // ประโยคสรุปตามที่กรอกอยู่ เช่น "พนักงานรายเดือน ทำงานครบ 3 ปี → พักผ่อนประจำปี 8 วัน/ปี" (แสดงเมื่อกรอกครบ)
    const preview = document.querySelector("#hrlv-rule-preview");
    const syncPreview = () => {
      if (!preview) return;
      const typeSelect = field("leave_type_id");
      const days = String(field("days_per_year").value).trim();
      const months = model.serviceMonthsFromParts(field("service_years").value, field("service_months").value);
      const ready = typeSelect.value && /^\d{1,3}(\.\d{1,2})?$/.test(days) && Number.isFinite(months);
      preview.hidden = !ready;
      preview.textContent = ready ? model.quotaRuleSummary({ leave_type_name: typeSelect.selectedOptions?.[0]?.textContent ?? "", employment_type: field("employment_type").value, min_service_months: months, days_per_year: days }) : "";
    };
    form.addEventListener("input", syncPreview);
    form.addEventListener("change", syncPreview);
    field("leave_type_id").addEventListener("change", syncWarning);
    const reset = () => { field("id").value = ""; form.reset(); syncWarning(); syncPreview(); };
    document.querySelector("#hrlv-rule-reset")?.addEventListener("click", reset);
    document.querySelectorAll("[data-rule-edit]").forEach((button) => button.addEventListener("click", () => {
      field("id").value = button.dataset.ruleEdit;
      fillSelect(field("leave_type_id"), button.dataset.ruleType);
      fillSelect(field("employment_type"), button.dataset.ruleEmp ?? "");
      const span = model.splitServiceMonths(button.dataset.ruleMonths);
      field("service_years").value = String(span.years);
      field("service_months").value = String(span.months);
      field("days_per_year").value = button.dataset.ruleDays;
      syncWarning();
      syncPreview();
      document.querySelector("#hrlv-rule-card")?.scrollIntoView?.({ block: "center" });
    }));
    document.querySelectorAll("[data-rule-delete]").forEach((button) => button.addEventListener("click", async () => {
      if (!(await confirmDialog({ title: "ลบกฎสิทธิ์นี้?", message: `${button.dataset.ruleLabel} · ใบที่ยื่นแล้วไม่ถูกคำนวณย้อนหลัง · ถ้านี่คือกฎสุดท้ายของประเภทลา พนักงานจะไม่จำกัดสิทธิ์ประเภทนี้ · ระบบบันทึกการลบในประวัติที่ลบไม่ได้`, confirmLabel: "ลบกฎ", danger: true }))) return;
      setButtonBusy(button, true);
      try {
        await rpc("app_hrlv_delete_quota_rule", { p_id: Number(button.dataset.ruleDelete) });
        await done("ลบกฎสิทธิ์แล้ว");
      } catch (error) {
        fail(error);
        setButtonBusy(button, false);
      }
    }));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = { id: field("id").value, leave_type_id: field("leave_type_id").value, employment_type: field("employment_type").value, service_years: field("service_years").value, service_months: field("service_months").value, days_per_year: field("days_per_year").value };
      if (!check(form, model.quotaRuleRules(), values)) return;
      const extra = model.quotaRuleWarning(rules, values.leave_type_id, values.id || null);
      const params = model.quotaRuleParams(values);
      const typeName = field("leave_type_id").selectedOptions?.[0]?.textContent ?? "";
      const summary = model.quotaRuleSummary({ leave_type_name: typeName, employment_type: params.p_employment_type, min_service_months: params.p_min_service_months, days_per_year: params.p_days_per_year });
      if (!(await confirmSave(values.id ? "บันทึกการแก้กฎสิทธิ์?" : "เพิ่มกฎสิทธิ์นี้?", `${summary}${extra ? ` · ${extra}` : ""}`, "บันทึกกฎ"))) return;
      setFormBusy(form, true);
      try {
        await rpc("app_hrlv_save_quota_rule", params);
        await done("บันทึกกฎสิทธิ์แล้ว");
      } catch (error) {
        fail(error);
        setFormBusy(form, false);
      }
    });
  }

  function bindOverride({ check, confirmSave, done, fail }) {
    const form = document.querySelector("#hrlv-override-form");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const field = (name) => form.querySelector(`[name="${name}"]`);
      const values = { employee_id: field("employee_id").value, year: field("year").value, leave_type_id: field("leave_type_id").value, days: field("days").value, reason: field("reason").value };
      if (!check(form, model.overrideRules(), values)) return;
      if (!(await confirmSave("ปรับสิทธิ์วันลารายคน?", `สิทธิ์ใหม่ ${values.days} วัน สำหรับปี ${model.yearLabel(values.year)} · บันทึกในประวัติที่ลบไม่ได้ (เพิ่มได้อย่างเดียว ค่าล่าสุดชนะ)`, "ปรับสิทธิ์"))) return;
      setFormBusy(form, true);
      try {
        await rpc("app_hrlv_set_quota_override", model.overrideParams(values));
        await done("ปรับสิทธิ์แล้ว");
      } catch (error) {
        fail(error);
        setFormBusy(form, false);
      }
    });
  }

  function bindStaff({ role, confirmSave, done, fail }) {
    const form = document.querySelector("#hrlv-staff-form");
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const no = form.querySelector('[name="employee_no"]').value.trim().toUpperCase();
      const problem = model.validateStaffNo(no, role.employee_no);
      if (problem) { window.MNP_FORM_STEPS.showFieldErrors(form, [{ name: "employee_no", message: problem }]); return; }
      window.MNP_FORM_STEPS.clearFieldErrors(form);
      if (!(await confirmSave(`เพิ่ม ${no} เป็น HR?`, "HR เห็นทุกใบลา อนุมัติขั้น HR ตั้งค่าทั้งหมด และบันทึกใบลาแทนพนักงานได้ · การตั้งสิทธิ์บันทึกในประวัติที่ลบไม่ได้", "เพิ่มเป็น HR"))) return;
      setFormBusy(form, true);
      try {
        await rpc("app_hrlv_set_staff", { p_employee_no: no, p_is_hr: true });
        await done(`เพิ่ม ${no} เป็น HR แล้ว`);
      } catch (error) {
        fail(error);
        setFormBusy(form, false);
      }
    });
    document.querySelectorAll("[data-staff-remove]").forEach((button) => button.addEventListener("click", async () => {
      const no = button.dataset.staffRemove;
      if (!(await confirmDialog({ title: `ถอนสิทธิ์ HR ของ ${no}?`, message: "ต้องเหลือ HR ที่ใช้งานอยู่อย่างน้อย 1 คน การถอนสิทธิ์บันทึกในประวัติที่ลบไม่ได้", confirmLabel: "ถอนสิทธิ์", danger: true }))) return;
      setButtonBusy(button, true);
      try {
        await rpc("app_hrlv_set_staff", { p_employee_no: no, p_is_hr: false });
        await done(`ถอนสิทธิ์ HR ของ ${no} แล้ว`);
      } catch (error) {
        fail(error);
        setButtonBusy(button, false);
      }
    }));
  }

  function bindFormSettings({ counter, check, confirmSave, done, fail }) {
    const settingsForm = document.querySelector("#hrlv-settings-form");
    settingsForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = { form_code: settingsForm.querySelector('[name="form_code"]').value, form_rev: settingsForm.querySelector('[name="form_rev"]').value };
      if (!check(settingsForm, model.formSettingsRules(), values)) return;
      if (!(await confirmSave("บันทึกรหัสฟอร์มบนใบพิมพ์?", `${values.form_code.trim()} ${values.form_rev.trim()} · ใบพิมพ์ทุกใบจะใช้รหัสนี้ · บันทึกก่อน→หลังในประวัติ`, "บันทึก"))) return;
      setFormBusy(settingsForm, true);
      try {
        await rpc("app_hrlv_save_settings", model.formSettingsParams(values));
        await done("บันทึกรหัสฟอร์มแล้ว");
      } catch (error) {
        fail(error);
        setFormBusy(settingsForm, false);
      }
    });
    // เลขที่เอกสารถัดไป: เดินหน้าอย่างเดียว ยืนยันพร้อมบอกเลขที่จะได้ก่อนบันทึก (ฐานข้อมูลออกเลขจริงเอง)
    const counterForm = document.querySelector("#hrlv-counter-form");
    counterForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = counterForm.querySelector('[name="next_seq"]');
      const problem = model.validateNextSeq(input.value, counter.next_seq);
      if (problem) { window.MNP_FORM_STEPS.showFieldErrors(counterForm, [{ name: "next_seq", message: problem }]); input.focus(); return; }
      window.MNP_FORM_STEPS.clearFieldErrors(counterForm);
      const next = Number(input.value.trim());
      const docNo = model.formatDocNo(Boolean(counter.is_test), counter.year, next);
      if (!(await confirmSave(`ตั้งเลขที่เอกสารถัดไปเป็น ${docNo}?`, "ตั้งได้เฉพาะเดินหน้า ย้อนกลับไม่ได้ และมีบันทึกการตั้งเลขที่ลบไม่ได้", "ตั้งเลขถัดไป"))) return;
      setFormBusy(counterForm, true);
      try {
        await rpc("app_hrlv_set_next_doc_seq", { p_next: next, p_year: counter.year });
        await done(`ตั้งเลขถัดไปเป็น ${docNo} แล้ว`);
      } catch (error) {
        fail(error);
        setFormBusy(counterForm, false);
      }
    });
  }

  /* ---------- ล้างข้อมูลทดสอบ ---------- */
  // ลบไฟล์ในบัคเก็ตทดสอบเป็นชุด (ชุดละ REMOVE_CHUNK) คืนจำนวนไฟล์ที่ลบได้จริง · ชุดที่พลาดข้ามไปทำชุดต่อไป ไฟล์ที่เหลือลบได้ด้วยการกดล้างซ้ำ
  async function removeTestFiles(paths) {
    let removed = 0;
    const bucket = sb.storage.from(model.fileBucket(true));
    for (let index = 0; index < paths.length; index += REMOVE_CHUNK) {
      try {
        const { data, error } = await bucket.remove(paths.slice(index, index + REMOVE_CHUNK));
        if (!error) removed += Array.isArray(data) ? data.length : 0;
      } catch (error) {
        console.error(error);
      }
    }
    return removed;
  }
  // ล้างข้อมูลใบลาทดสอบ: เฉพาะ admin ที่อยู่ในโหมดทดสอบ (ฐานข้อมูลตรวจซ้ำ) · ลบเฉพาะแถวธุรกรรมทดสอบ + ไฟล์ทดสอบ · ไม่ลบค่าตั้งค่าฝั่งทดสอบ (ประเภทลา กฎ ข้อมูลพนักงาน)
  function bindPurge() {
    document.querySelector("#hrlv-purge")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      if (!(await confirmDialog({ title: `${PURGE_TEXT}?`, message: "ล้างเฉพาะใบลาทดสอบพร้อมประวัติ ไฟล์แนบ การปรับสิทธิ์ และตัวนับเลขที่ แล้วเริ่มนับเลข TEST- ใหม่ · ค่าตั้งค่าฝั่งทดสอบ (ประเภทลา กฎสิทธิ์ ข้อมูลพนักงาน) ไม่ถูกลบ · ข้อมูลจริงไม่ถูกแตะ", confirmLabel: PURGE_TEXT, danger: true }))) return;
      setButtonBusy(button, true);
      try {
        const data = await rpc("app_sandbox_purge_hrlv");
        const files = Array.isArray(data?.files) ? data.files : [];
        const removed = await removeTestFiles(files);
        const summary = model.purgeSummary({ deleted: data?.deleted ?? 0, total: files.length, removed });
        showToast(summary.message, summary.complete ? "success" : "error");
        if (!summary.complete) { setButtonBusy(button, false); return; } // ลบไฟล์ไม่ครบ: อยู่หน้าเดิมให้กดซ้ำ
        await renderRoute();
      } catch (error) {
        setButtonBusy(button, false);
        showToast(friendlyError(error), "error");
      }
    });
  }

  /* ---------- อัปโหลดไฟล์แนบ ---------- */
  // ลำดับ: ใบถูกสร้างก่อน → อัปโหลดขึ้น Storage ทีละไฟล์ → app_hrlv_add_attachment ลงทะเบียนทีละไฟล์ · ไฟล์ที่ล้มไม่ทำให้ใบหาย ลองซ้ำได้จากแผงความคืบหน้า
  // (ตัวไฟล์อยู่ในหน่วยความจำของหน้านี้ จึงลองซ้ำได้จนกว่าจะออกจากหน้า) · ลองซ้ำใช้ path เดิม ไม่เกิดไฟล์ซ้ำ และข้ามขั้นที่สำเร็จแล้ว
  // host = element ที่แผงวาดทับ · version = รุ่นหน้า: ผู้ใช้ออกไปหน้าอื่นระหว่างอัปโหลด งานเดินต่อเงียบ ๆ แต่ไม่วาดทับหน้าอื่น
  async function attachFiles({ host, version, requestId, files, isTest, heading, intro, continueLabel = "ไปที่ใบลา", onContinue }) {
    const bucket = sb.storage.from(model.fileBucket(isTest));
    const entries = model.makeUploadEntries(requestId, files, () => window.crypto.randomUUID());
    const stillHere = () => version === pageVersion && location.hash === pageHash;
    let current = null;
    let probe = null;
    const rows = () => entries.map((entry) => ({
      name: entry.file.name,
      size: entry.file.size,
      state: entry.registered ? "done" : entry === current ? "working" : entry.error ? "failed" : "waiting",
      message: entry.error ? model.describeUploadError(entry.error).message : "",
    }));
    const draw = (busy) => {
      if (!stillHere() || host.isConnected === false) return false;
      host.innerHTML = uploadPages.uploadPanel({ heading, intro, rows: rows(), busy, continueLabel });
      return true;
    };
    const release = () => { if (probe && unsavedProbe === probe) unsavedProbe = null; };
    const leave = () => { release(); if (stillHere()) onContinue(); };

    async function run() {
      release();
      const failed = await model.runUploads(entries, {
        // upsert: false = เขียนทับไม่ได้ · ห่อเป็น File ใหม่ที่ type ตามนามสกุล (Storage จดชนิดจาก file.type ของเบราว์เซอร์ ซึ่งมักไม่ตรงกับ CSV/Office บน Windows) เหมือนใบสั่งงาน IT
        upload: async (entry) => {
          const typed = new File([entry.file], entry.file.name, { type: model.fileMime(entry.file) });
          const { error } = await bucket.upload(entry.path, typed, { upsert: false });
          if (error) throw error;
        },
        register: (entry) => rpc("app_hrlv_add_attachment", {
          p_request_id: requestId, p_storage_path: entry.path,
          p_file_name: entry.file.name.slice(-200), p_mime_type: model.fileMime(entry.file), p_size_bytes: entry.file.size,
        }),
        onStart: (entry) => { current = entry; draw(true); },
        onProgress: () => { current = null; },
      });
      current = null;
      if (!failed.length) {
        showToast(`แนบไฟล์ครบ ${entries.length} ไฟล์`);
        leave();
        return;
      }
      for (const entry of failed) console.error(entry.error);
      if (!draw(false)) return;
      // ไฟล์ที่ยังไม่ขึ้นระบบจะหายถ้าออกจากหน้านี้ ให้ app.js ถามก่อนออก
      probe = () => entries.filter((entry) => !entry.registered).length;
      unsavedProbe = probe;
      document.querySelector("#itwo-upload-retry")?.addEventListener("click", () => run());
      document.querySelector("#itwo-upload-continue")?.addEventListener("click", () => leave());
    }
    await run();
  }

  /* ---------- ยื่นใบลา ---------- */
  async function renderNew(role, version, params) {
    const behalf = params.get("mode") === "behalf" && Boolean(role.is_hr);
    if (!behalf && role.has_profile === false) {
      const html = pages.page(`${pages.head({ title: "ยื่นใบลา", back: { href: model.leaveUrl("mine"), label: `‹ ${TITLE}` }, isTest: Boolean(role.is_test) })}<section class="card"><div class="form-message warning" role="status">${escapeHtml(model.NO_PROFILE_MESSAGE)}</div></section>`);
      paint(html, "ยื่นใบลา", version);
      return;
    }
    const [types, balance, profiles] = await Promise.all([
      rpc("app_hrlv_list_leave_types", { p_include_inactive: false }),
      behalf ? null : attempt(rpc("app_hrlv_my_balance", { p_year: currentYear() })),
      behalf ? loadProfiles(false) : null,
    ]);
    const employees = behalf ? model.employeeOptions(profiles, { onlyWithProfile: true }) : [];
    const requester = { name: role.full_name, department: role.department?.name_th };
    const html = pages.page(`${pages.head({ title: behalf ? "บันทึกใบลาแทนพนักงาน" : "ยื่นใบลา", back: { href: model.leaveUrl(behalf ? "hr" : "mine"), label: behalf ? "‹ HR" : `‹ ${TITLE}` }, isTest: Boolean(role.is_test) })}${pages.leaveForm({ types, balance: balance?.value ?? null, behalf, employees, requester })}`);
    if (paint(html, behalf ? "บันทึกใบลาแทนพนักงาน" : "ยื่นใบลา", version)) bindLeaveForm({ role, version, types, behalf });
  }

  function bindLeaveForm({ role, version, types, behalf }) {
    const form = document.querySelector("#hrlv-form");
    const card = document.querySelector("#hrlv-form-card");
    const message = document.querySelector("#hrlv-message");
    const preview = document.querySelector("#hrlv-preview");
    const typeNote = document.querySelector("#hrlv-type-note");
    const filesInput = form.querySelector("#hrlv-files");
    const startDate = form.querySelector("#hrlv-start-date");
    const endDate = form.querySelector("#hrlv-end-date");
    const checked = (name) => form.querySelector(`[name="${name}"]:checked`)?.value ?? "";
    const typeById = (id) => types.find((type) => String(type.id) === String(id)) ?? null;
    const steps = window.MNP_FORM_STEPS;
    let submitting = false;
    let submitted = false;
    let previewSeq = 0;
    let previewTimer = null;

    window.MNP_DATE_PICKER?.enhance(startDate);
    window.MNP_DATE_PICKER?.enhance(endDate);

    const values = () => ({
      leave_type_id: checked("leave_type_id"),
      unit: checked("unit") || "full_day",
      start_date: startDate.value,
      end_date: endDate.value,
      half: checked("half") || "am",
      start_time: form.querySelector("#hrlv-start-time").value,
      end_time: form.querySelector("#hrlv-end-time").value,
      reason: form.querySelector("#hrlv-reason").value,
      employee_id: behalf ? form.querySelector("#hrlv-employee").value : "",
      filed_reason: behalf ? form.querySelector("#hrlv-filed-reason").value : "",
    });
    const chosenFiles = () => Array.from(filesInput.files ?? []);

    // หน่วยการลาเปลี่ยนช่องที่ต้องกรอก: ทั้งวัน = วันเริ่ม-วันสุดท้าย · ครึ่งวัน = วันเดียว + เช้า/บ่าย · รายชั่วโมง = วันเดียว + เวลา
    const syncUnit = () => {
      const unit = checked("unit") || "full_day";
      form.querySelector("#hrlv-end-field").hidden = unit !== "full_day";
      form.querySelector("#hrlv-half-field").hidden = unit !== "half_day";
      form.querySelector("#hrlv-time-fields").hidden = unit !== "hours";
      form.querySelector("#hrlv-start-label").firstChild.textContent = unit === "full_day" ? "วันที่เริ่มลา " : "วันที่ลา ";
    };
    const syncType = () => {
      typeNote.textContent = model.backdateNote(typeById(checked("leave_type_id")));
    };

    // แผงตัวอย่างจำนวนวันจากฐานข้อมูล (ไม่เชื่อการคำนวณหน้าเว็บ): ถามเมื่อกรอกครบพอ · คำตอบเก่าที่มาช้ากว่าคำถามใหม่ไม่วาดทับ
    const refreshPreview = () => {
      clearTimeout(previewTimer);
      const current = values();
      if (!model.previewReady(current) || (behalf && !current.employee_id)) { previewSeq += 1; preview.innerHTML = ""; return; }
      const seq = ++previewSeq;
      preview.innerHTML = pages.previewPanel(null, { pending: true });
      previewTimer = setTimeout(async () => {
        try {
          const result = await rpc("app_hrlv_preview_minutes", model.previewParams(current, behalf ? current.employee_id : null));
          if (seq !== previewSeq || !preview.isConnected) return;
          const described = model.describePreview(result);
          const type = typeById(current.leave_type_id);
          // สิทธิ์ลา+ ไม่พอ: เสนอให้ผู้ลา "เปลี่ยนเป็นลาไม่ได้รับค่าจ้าง" (ไม่เปลี่ยนให้อัตโนมัติ)
          const minus = type?.pay_group === "plus" && (described?.overQuota || (described && !described.ok && model.isQuotaRefusal(described.error))) ? model.firstMinusType(types) : null;
          preview.innerHTML = pages.previewPanel(described, { offer: minus ? { id: minus.id, name: minus.name_th } : null, backdate: "" });
        } catch (error) {
          if (seq !== previewSeq || !preview.isConnected) return;
          preview.innerHTML = `<div class="form-message error" role="alert">${escapeHtml(failure(error).message)}</div>`;
        }
      }, PREVIEW_DELAY_MS);
    };

    // กดปุ่ม "เปลี่ยนเป็นลาไม่ได้รับค่าจ้าง": เลือกประเภทลา− ให้ แล้วคำนวณใหม่ (ผู้ลากดเอง)
    preview.addEventListener("click", (event) => {
      const button = event.target.closest("#hrlv-switch-minus");
      if (!button) return;
      const radio = form.querySelector(`[name="leave_type_id"][value="${button.dataset.minus}"]`);
      if (!radio) return;
      radio.checked = true;
      message.innerHTML = "";
      syncType();
      refreshPreview();
      radio.focus({ preventScroll: true });
    });

    form.addEventListener("change", (event) => {
      if (event.target === startDate && checked("unit") === "full_day" && endDate.value < startDate.value) {
        endDate.value = startDate.value;
        endDate.dispatchEvent(new Event("datepicker:refresh"));
      }
      syncUnit();
      syncType();
      refreshPreview();
    });
    form.addEventListener("input", (event) => { if (event.target.matches("#hrlv-start-time, #hrlv-end-time")) refreshPreview(); });
    syncUnit();
    syncType();

    // ของค้าง: พิมพ์เหตุผล/เลือกไฟล์ไว้แล้วยังไม่ส่ง (app.js ถามก่อนออกจากหน้า) · ส่งแล้ว (submitted) แผงอัปโหลดจัดการเอง
    unsavedProbe = () => (!submitted && card.isConnected && (values().reason.trim() !== "" || chosenFiles().length > 0 || values().filed_reason.trim() !== "") ? 1 : 0);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (submitting) return;
      message.innerHTML = "";
      const current = values();
      const errors = steps.validate(model.leaveRules({ unit: () => current.unit, behalf }), current);
      const span = model.validateSpan(current);
      if (span) errors.push(span);
      if (errors.length) { steps.showFieldErrors(form, errors); return; }
      steps.clearFieldErrors(form);
      const files = chosenFiles(); // อ่านก่อน setFormBusy (ช่องที่ถูก disable จะไม่ถูกอ่านค่า)
      // ฟอร์มเป็น novalidate: ระหว่างแปลงรูป (เช่น HEIC) attachment-image.js ตั้ง validationMessage ไว้ที่ช่องไฟล์ ส่งตอนนี้จะได้ไฟล์ที่ยังไม่แปลง
      if (files.length && filesInput.validationMessage) { showMessage(message, escapeHtml(model.FILES_PREPARING_MESSAGE)); return; }
      const fileProblem = model.validateFiles(files);
      if (fileProblem) { showMessage(message, escapeHtml(fileProblem)); return; }
      const type = typeById(current.leave_type_id);
      const described = preview.querySelector(".hrlv-preview-main") ? { ok: true, duration: preview.querySelector(".hrlv-preview-main strong")?.textContent ?? "", groupLabel: model.payGroupLabel(type?.pay_group) } : null;
      if (!(await confirmDialog({ title: behalf ? "บันทึกใบลาแทนพนักงานนี้?" : "ยื่นใบลานี้?", message: pages.confirmText(current, type?.name_th, described), confirmLabel: behalf ? "บันทึกใบลา" : "ยื่นใบลา" }))) return;
      submitting = true;
      setFormBusy(form, true);
      let created;
      try {
        const data = behalf
          ? await rpc("app_hrlv_create_for", model.createForParams(current))
          : await rpc("app_hrlv_create", model.createParams(current));
        created = Array.isArray(data) ? data[0] : data;
        if (!created?.id) throw Object.assign(new Error("ไม่ได้รับเลขที่เอกสารจากระบบ"), { code: "" });
      } catch (error) {
        const info = failure(error, { write: true });
        // ผลไม่แน่ชัด: ใบอาจถูกสร้างไปแล้ว ชวนไปตรวจที่ "ใบลาของฉัน" ก่อนกดส่งซ้ำ
        const check = info.kind === "unknown" ? ` <a href="${model.leaveUrl(behalf ? "hr" : "mine")}">ตรวจรายการใบลา</a>` : "";
        showMessage(message, `${escapeHtml(info.message)}${check}`);
        // สิทธิ์ลา+ ไม่พอ: เสนอเปลี่ยนเป็นลาไม่ได้รับค่าจ้างให้ผู้ลากดเอง
        const minus = type?.pay_group === "plus" && model.isQuotaRefusal(info.message) ? model.firstMinusType(types) : null;
        if (minus) preview.innerHTML = pages.offerBox({ id: minus.id, name: minus.name_th }, "สิทธิ์ลา+ ไม่พอสำหรับใบนี้ ถ้าต้องการลา สามารถเปลี่ยนเป็นลาไม่ได้รับค่าจ้างได้");
        submitting = false;
        setFormBusy(form, false);
        form.querySelector("#hrlv-submit")?.focus({ preventScroll: true });
        return;
      }
      // ใบถูกบันทึกแล้ว: ต่อจากนี้ห้ามเปิดฟอร์มให้ส่งซ้ำ (จะได้ใบใหม่ซ้ำ) ไฟล์ที่ล้มลองซ้ำที่แผงความคืบหน้า
      submitted = true;
      unsavedProbe = null;
      showToast(`${behalf ? "บันทึกใบลาแล้ว" : "ยื่นใบลาแล้ว"} · เลขที่ ${created.doc_no}`);
      const openOrder = () => navigate(model.leaveUrl("order", { id: created.id }));
      if (!files.length) { openOrder(); return; }
      await attachFiles({
        host: card, version, requestId: created.id, files, isTest: Boolean(role.is_test),
        heading: `${behalf ? "บันทึกใบลาแล้ว" : "ยื่นใบลาแล้ว"} · เลขที่ ${created.doc_no}`,
        intro: "ใบลาถูกบันทึกแล้ว ระบบกำลังแนบไฟล์ให้ ถ้าไฟล์ไหนแนบไม่สำเร็จลองใหม่ได้ในหน้านี้ หรือแนบเพิ่มภายหลังจากหน้ารายละเอียดใบลา",
        onContinue: openOrder,
      });
    });
  }

  /* ---------- รายละเอียดใบ ---------- */
  // ปุ่มกลับ: มาจากรออนุมัติ/HR กลับไปที่นั่น ไม่งั้นกลับ "ใบลาของฉัน"
  function backTarget() {
    const from = typeof previousPageHash === "string" ? previousPageHash : "";
    if (/^#\/office\?module=leave&view=approvals$/.test(from)) return { href: from, label: "‹ รออนุมัติ" };
    if (/^#\/office\?module=leave&view=hr(&|$)/.test(from)) return { href: from, label: "‹ HR" };
    if (/^#\/office\?module=leave&view=mine$/.test(from)) return { href: from, label: "‹ ใบลาของฉัน" };
    return { href: model.leaveUrl("mine"), label: `‹ ${TITLE}` };
  }
  // ไฟล์แนบในกล่องดูไฟล์เดิมของ app.js: ขอ signed URL แล้วเติมตัวอย่าง/ลิงก์ดาวน์โหลด · บัคเก็ตตามโหมดของใบ (ฐานข้อมูลส่งชื่อมากับแต่ละไฟล์)
  function hydrateFiles(detail) {
    const files = list(detail.attachments);
    if (!files.length || typeof hydrateAttachmentGallery !== "function") return;
    document.querySelector("#attachment-gallery")?.addEventListener("click", (event) => {
      const trigger = event.target.closest("[data-attachment-open]");
      if (trigger) openAttachmentLightbox(trigger.dataset.attachmentOpen);
    });
    hydrateAttachmentGallery(files.map(model.galleryFile), files[0].bucket ?? model.fileBucket(Boolean(detail.is_test))).catch((error) => showToast(failure(error).message, "error"));
  }

  async function renderOrder(id, role, version) {
    if (!model.isUuid(id)) return renderNotFound("ไม่พบรหัสใบลา");
    let detail;
    try {
      detail = await rpc("app_hrlv_get_detail", { p_request_id: id });
    } catch (error) {
      // ไม่มีสิทธิ์/ไม่พบใบ: ฐานข้อมูลตอบข้อความเดียวกันทั้งสองกรณี (ไม่บอกว่าใบมีอยู่หรือไม่)
      return errorPage(error, version);
    }
    const allowed = list(detail.allowed_actions);
    // ประเภทลาที่เปลี่ยนไปได้ (เฉพาะ HR ที่มีปุ่มเปลี่ยนประเภท) · โหลดไม่ได้ = ไม่มีฟอร์ม ไม่ทำให้ทั้งหน้าล้ม
    const types = allowed.includes("reclassify") ? list((await attempt(rpc("app_hrlv_list_leave_types", { p_include_inactive: false })))?.value) : [];
    const html = pages.detailPage(detail, { back: backTarget(), types });
    if (!paint(html, TITLE, version, detail.doc_no)) return;
    const isTest = Boolean(detail.is_test || role.is_test);
    hydrateFiles(detail);

    // ปุ่มเปลี่ยนสถานะ: ทุกปุ่มมีกล่องยืนยัน · เหตุผล (ไม่อนุมัติ/ยกเลิก) ถามในกล่องเดียวกัน · ปุ่มที่ opens เปิดฟอร์มของตัวเอง
    const openCard = (selector, focusSelector) => {
      const card = document.querySelector(selector);
      if (!card) return;
      card.hidden = false;
      card.scrollIntoView?.({ block: "start", behavior: "smooth" });
      document.querySelector(focusSelector)?.focus({ preventScroll: true });
    };
    async function runAction(button) {
      const action = button.dataset.hrlvAction;
      const spec = model.ACTION_BUTTONS[action];
      if (!spec) return;
      if (spec.opens === "reclassify") { openCard("#hrlv-reclassify-card", "#hrlv-reclassify-type"); return; }
      if (spec.opens === "evidence") { openCard("#hrlv-evidence-card", "#hrlv-evidence-due"); return; }
      if (spec.opens === "attach") { openCard("#hrlv-attach-card", "#hrlv-attach-files"); return; }
      const args = { p_request_id: detail.id };
      if (spec.reason) {
        const reasonSpec = action === "cancel" ? model.cancelReasonSpec(detail, role) : { ...spec.reason, maxLength: model.MAX_REASON };
        const reason = await textPromptDialog({ title: reasonSpec.title, label: reasonSpec.label, hint: reasonSpec.hint, minLength: 1, maxLength: reasonSpec.maxLength, confirmLabel: reasonSpec.confirmLabel, danger: true });
        if (reason === null) return;
        args.p_reason = reason;
      } else if (!(await confirmDialog({ title: spec.confirmTitle, message: spec.confirmMessage, confirmLabel: spec.label, danger: spec.tone === "danger" }))) {
        return;
      }
      document.querySelectorAll("[data-hrlv-action]").forEach((item) => { item.disabled = true; });
      setButtonBusy(button, true);
      try {
        await rpc(spec.rpc, args);
        showToast(spec.done);
      } catch (error) {
        showToast(failure(error, { write: true }).message, "error");
      }
      // สำเร็จหรือไม่ก็โหลดใบใหม่ ปุ่มจึงตรงกับสถานะจริง (ผลไม่แน่ชัด = เห็นว่าบันทึกไปแล้วหรือยัง)
      await renderRoute();
    }
    document.querySelectorAll("[data-hrlv-action]").forEach((button) => button.addEventListener("click", () => runAction(button)));

    // ของค้างที่ยังไม่ส่งของหน้านี้ (ฟอร์มเปลี่ยนประเภท/ขอหลักฐาน/แนบไฟล์) ให้ app.js ถามก่อนออกจากหน้า
    const unsavedProbes = [];
    const watchUnsaved = (probe) => {
      unsavedProbes.push(probe);
      unsavedProbe = () => (unsavedProbes.some((item) => item()) ? 1 : 0);
    };
    bindReclassify(detail, watchUnsaved);
    bindEvidence(detail, watchUnsaved);
    bindAttach(detail, version, isTest, watchUnsaved);
  }

  // ---- เปลี่ยนประเภทลา (HR) ----
  function bindReclassify(detail, watchUnsaved) {
    const card = document.querySelector("#hrlv-reclassify-card");
    const form = document.querySelector("#hrlv-reclassify-form");
    if (!card || !form) return;
    const message = document.querySelector("#hrlv-reclassify-message");
    const typeSelect = form.querySelector('[name="new_leave_type_id"]');
    const reasonInput = form.querySelector('[name="reason"]');
    let busy = false;
    watchUnsaved(() => (card.isConnected && !card.hidden && !busy && reasonInput.value.trim() !== "" ? 1 : 0));
    document.querySelector("#hrlv-reclassify-cancel")?.addEventListener("click", () => { card.hidden = true; message.innerHTML = ""; });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      message.innerHTML = "";
      const steps = window.MNP_FORM_STEPS;
      const values = { new_leave_type_id: typeSelect.value, reason: reasonInput.value };
      const errors = steps.validate(model.reclassifyRules(), values);
      if (errors.length) { steps.showFieldErrors(form, errors); return; }
      steps.clearFieldErrors(form);
      const target = typeSelect.selectedOptions?.[0]?.textContent ?? "ประเภทใหม่";
      if (!(await confirmDialog({ title: "เปลี่ยนประเภทลาของใบนี้?", message: `จาก ${detail.leave_type?.name_th ?? ""} เป็น ${target} · ระบบคำนวณสิทธิ์ใหม่ แจ้งผู้ลา และบันทึกประวัติ (จาก → เป็น) ที่แก้ไขย้อนหลังไม่ได้ · ถ้าเปลี่ยนเป็นลา+ ต้องผ่านเช็กสิทธิ์วันลา`, confirmLabel: "เปลี่ยนประเภทลา" }))) return;
      busy = true;
      setFormBusy(form, true);
      try {
        await rpc("app_hrlv_reclassify", model.reclassifyParams(detail.id, values));
      } catch (error) {
        showMessage(message, escapeHtml(failure(error, { write: true }).message));
        busy = false;
        setFormBusy(form, false);
        return;
      }
      showToast("เปลี่ยนประเภทลาแล้ว");
      await renderRoute();
    });
  }

  // ---- ขอหลักฐาน (HR) ----
  function bindEvidence(detail, watchUnsaved) {
    const card = document.querySelector("#hrlv-evidence-card");
    const form = document.querySelector("#hrlv-evidence-form");
    if (!card || !form) return;
    const message = document.querySelector("#hrlv-evidence-message");
    const dueInput = form.querySelector('[name="due_date"]');
    const noteInput = form.querySelector('[name="note"]');
    let busy = false;
    const range = model.evidenceDateRange();
    dueInput.min = range.min;
    dueInput.max = range.max;
    window.MNP_DATE_PICKER?.enhance(dueInput);
    watchUnsaved(() => (card.isConnected && !card.hidden && !busy && noteInput.value.trim() !== "" ? 1 : 0));
    document.querySelector("#hrlv-evidence-cancel")?.addEventListener("click", () => { card.hidden = true; message.innerHTML = ""; });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      message.innerHTML = "";
      const steps = window.MNP_FORM_STEPS;
      const values = { due_date: dueInput.value, note: noteInput.value };
      const errors = steps.validate(model.evidenceRules(), values);
      if (errors.length) { steps.showFieldErrors(form, errors); return; }
      steps.clearFieldErrors(form);
      if (!(await confirmDialog({ title: "ขอหลักฐานจากผู้ลา?", message: `กำหนดส่ง ${model.formatDate(values.due_date)} · ผู้ลาได้รับแจ้งและเห็นป้าย "รอหลักฐาน" · ไม่หยุดสายอนุมัติ · ระบบบันทึกชื่อ วันที่ และเวลาของคุณไว้ในประวัติเอกสาร`, confirmLabel: "ส่งคำขอหลักฐาน" }))) return;
      busy = true;
      setFormBusy(form, true);
      try {
        await rpc("app_hrlv_request_evidence", model.evidenceParams(detail.id, values));
      } catch (error) {
        showMessage(message, escapeHtml(failure(error, { write: true }).message));
        busy = false;
        setFormBusy(form, false);
        return;
      }
      showToast("ส่งคำขอหลักฐานแล้ว");
      await renderRoute();
    });
  }

  // ---- แนบไฟล์เพิ่ม (ผู้ลาถึง attach_until · HR) ----
  function bindAttach(detail, version, isTest, watchUnsaved) {
    const card = document.querySelector("#hrlv-attach-card");
    const form = document.querySelector("#hrlv-attach-form");
    if (!card || !form) return;
    const message = document.querySelector("#hrlv-attach-message");
    const filesInput = form.querySelector("#hrlv-attach-files");
    let busy = false;
    const chosenFiles = () => Array.from(filesInput.files ?? []);
    watchUnsaved(() => (card.isConnected && !card.hidden && !busy && chosenFiles().length > 0 ? 1 : 0));
    document.querySelector("#hrlv-attach-cancel")?.addEventListener("click", () => { card.hidden = true; message.innerHTML = ""; });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      message.innerHTML = "";
      const files = chosenFiles(); // อ่านก่อน setFormBusy
      if (!files.length) { showMessage(message, escapeHtml(model.EMPTY_ATTACH_FILES_MESSAGE)); return; }
      if (filesInput.validationMessage) { showMessage(message, escapeHtml(model.FILES_PREPARING_MESSAGE)); return; }
      const problem = model.validateFiles(files);
      if (problem) { showMessage(message, escapeHtml(problem)); return; }
      busy = true;
      setFormBusy(form, true);
      await attachFiles({
        host: card, version, requestId: detail.id, files, isTest,
        heading: "แนบไฟล์เพิ่ม",
        intro: "ระบบกำลังแนบไฟล์ให้ ถ้าไฟล์ไหนแนบไม่สำเร็จลองใหม่ได้ในหน้านี้ ระบบบันทึกประวัติและแจ้ง HR เมื่อแนบสำเร็จ",
        continueLabel: "กลับไปที่ใบลา",
        onContinue: () => renderRoute(),
      });
    });
  }

  /* ---------- หน้าพิมพ์ A4 แนวนอน (ทะเบียนรายปี) ---------- */
  async function renderPrint(params, role, version) {
    const group = params.get("group") === "minus" ? "minus" : "plus";
    const year = model.readYear(params.get("year"), currentYear());
    // HR ดูของพนักงานคนอื่นได้ (employee=<uuid>) · คนอื่นดูได้เฉพาะของตัวเอง (ไม่ส่ง employee) ฐานข้อมูลตรวจซ้ำ
    const employeeId = role.is_hr && model.isUuid(params.get("employee")) ? params.get("employee") : null;
    const [ledger, types] = await Promise.all([
      rpc("app_hrlv_ledger", { p_employee_id: employeeId, p_year: year }),
      rpc("app_hrlv_list_leave_types", { p_include_inactive: false }),
    ]);
    const backHref = employeeId ? model.leaveUrl("hr", { part: "ledger", employee: employeeId, year }) : model.leaveUrl("mine");
    const html = printer.printPage({ ledger, types, group, isTest: Boolean(role.is_test), backHref, pageWrap: pages.page });
    // ชื่อแท็บ = ชื่อใบ + ชื่อพนักงาน (เป็นชื่อไฟล์เริ่มต้นเมื่อบันทึกเป็น PDF)
    const head = model.ledgerHead(ledger);
    if (!paint(html, "พิมพ์ใบลา", version, `${model.LEDGER_DOCS[group].title} ${head.employeeName} ${head.year}`.trim())) return;
    document.querySelector("#hrlv-print-button")?.addEventListener("click", () => window.print());
  }

  // ผู้ใช้ยืนยัน "ออกโดยไม่ส่ง" ไปหน้านอกโมดูลนี้แล้ว หน้านี้ไม่ได้อยู่ในจอ (hash ไม่ตรงหน้าที่วาดล่าสุด) → ตัวตรวจต้องเลิกนับและถูกล้างทิ้ง
  const unsavedCount = () => {
    if (!unsavedProbe) return 0;
    if (location.hash !== pageHash) {
      unsavedProbe = null;
      return 0;
    }
    return unsavedProbe();
  };
  const api = Object.freeze({ render, loadCardSummary, unsavedCount, version: model.MODULE_VERSION, inDevelopment: model.SANDBOX_ONLY });
  window.MNP_HRLV = api;
  // ประกาศตัวเองให้การ์ดในเมนู "ระบบสำนักงาน" (วิธีเพิ่มโมดูลใหม่ดูที่หัวไฟล์ modules/office-sections.js) key = รหัสโมดูลของการ์ด
  // inDevelopment = ป้าย "กำลังพัฒนา" บนการ์ด (ยังกดเข้าได้) ตราบที่เปิดเฉพาะโหมดทดสอบ
  (window.MNP_OFFICE_CARDS ??= {}).HR_LEAVE = api;
  // ประกาศงานให้หน้าแรก (สัญญาอยู่ที่หัวไฟล์ modules/office-home.js) · โหมดปกติที่ยังจำกัดเฉพาะโหมดทดสอบ load คืนผลว่างโดยไม่เรียกฐานข้อมูล
  (window.MNP_OFFICE_HOME ??= {}).HR_LEAVE = { label: "ใบลาออนไลน์", load: loadHome };
})();
