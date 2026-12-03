// ทะเบียนอุปกรณ์ IT (itas) ของ Pilot Web — หน้าอยู่ใต้ #/office?module=assets (ระบบสำนักงาน › IT SUPPORT › ทะเบียนอุปกรณ์ IT)
//
// หน้าเดียว: ช่องค้นหาข้ามทุกชนิด + ชิปกรองชนิด → ตารางรวมทุกชนิด (เรียง/กรองสถานะ) → ฟอร์มเพิ่ม/แก้ (เลือกชนิดในฟอร์ม) + ประวัติการแก้ไข/การย้าย · แถบสถานะตู้เซฟ (ตั้ง/ปลดล็อก/ล็อก/เปลี่ยนรหัส/รหัสกู้คืน)
// ฐานข้อมูล: supabase/migrations/20261222010000_itas_asset_register.sql ทุกอย่างเรียกผ่าน RPC app_itas_* · สัญญา: docs/itas-contract.md
// สิทธิ์: เฉพาะผู้อยู่ใน allowlist ของโมดูล (app_itas_my_access) · การ์ดและหน้านี้ซ่อน/พากลับเมื่อไม่มีสิทธิ์ เป็น UX ล้วน สิทธิ์จริงตัดสินที่ RPC ทุกตัว
// ข้อมูลล้วนอยู่ที่ itas-model.js · HTML อยู่ที่ itas-pages.js · เข้ารหัส/ตู้เซฟอยู่ที่ itas-vault.js (กุญแจอยู่ในตัวแปรปิดของไฟล์นั้นเท่านั้น) · ไฟล์นี้ดูแลเฉพาะการเรียก RPC และผูกเหตุการณ์
//
// กฎความปลอดภัยของไฟล์นี้:
//  - ค่าลับที่ถอดรหัสแล้วใส่ DOM ด้วย textContent เท่านั้น (ไม่ผ่าน innerHTML) และซ่อนคืนเองใน 30 วินาที · ไม่เก็บลงตัวแปร global/data-* / localStorage / URL
//  - ไม่ใช้ระบบร่างอัตโนมัติ (MNP_FORM_DRAFT) กับฟอร์มนี้เลย: ช่องลับและรหัสตู้เซฟจึงไม่เคยถูกเก็บลงเครื่อง
//  - ที่เก็บในเครื่องมีอย่างเดียว: จำ "ยี่ห้อ/รุ่น + สถานที่" ของรายการที่เพิ่งเพิ่มล่าสุดต่อชนิด (ต่อบัญชีต่อโหมด) ไว้เติมฟอร์มครั้งหน้า · ผ่าน model.parseMemory/serializeMemory ที่รับเฉพาะ 2 คีย์นี้ ช่องอื่นและช่องลับเก็บไม่ได้
//  - ไม่มี console.* กับค่าใด ๆ ที่เกี่ยวกับตู้เซฟ · error ของตู้เซฟเป็นข้อความคงที่ (VaultError) · error ของ crypto ไม่ถูกส่งเข้า log (MNP_ERROR_LOG)
//  - ตู้เซฟล็อกเมื่อ: ไม่ใช้งาน 10 นาที (นับจากนาฬิกาจริง ตรวจเป็นระยะและตอนกลับมาที่แท็บ) · ออกจากหน้านี้ (hashchange) · ปิด/ซ่อนหน้า (pagehide) · ออกจากระบบ · เปลี่ยนผู้ใช้/โหมดทดสอบ/persona · กดล็อก
//  - รหัสกู้คืนไม่มีปุ่มคัดลอก (ต้องจด/พิมพ์เก็บ ไม่ผ่านคลิปบอร์ด) · ช่องรหัสและช่องค่าลับถูกกันไม่ให้ตัวจัดการรหัสผ่านเติม/เสนอเก็บ (ดู hardenSecretInputs) และกัน copy/cut/ลากออก (dragstart) จากช่องที่ปิดบังอยู่
// ไฟล์นี้โหลดก่อน app.js (ดู index.html) เรียก helper ของ app.js (state, sb, app, shell, bindShell, loadingShell, renderNotFound, showToast, confirmDialog,
// setFormBusy, setButtonBusy, renderRoute, go) ได้เพราะถูกเรียกหลัง app.js โหลดเสร็จ
(function registerItasModule() {
  const model = window.MNP_ITAS_MODEL;
  const pages = window.MNP_ITAS_PAGES;
  const vaultApi = window.MNP_ITAS_VAULT;
  if (!model || !pages || !vaultApi) return;

  const PATH = "office"; // หน้าของโมดูลนี้ใช้เส้นทางของระบบสำนักงาน (เมนูข้างไฮไลต์ "ระบบสำนักงาน")
  const TITLE = "ทะเบียนอุปกรณ์ IT";
  const PURGE_TEXT = "ล้างข้อมูลทะเบียนอุปกรณ์ทดสอบ";
  const ACCESS_TTL_MS = 10 * 60 * 1000; // ผลสิทธิ์ที่ "มีสิทธิ์" เก็บไว้นานเท่านี้ (ไม่ต้องยิง RPC ซ้ำทุกครั้งที่เปิดเมนู) · สิทธิ์จริงตัดสินที่ RPC ทุกตัวอยู่แล้ว ค่านี้ใช้แค่ซ่อน/แสดงการ์ด
  const DENIED_TTL_MS = 60 * 1000; // "ไม่มีสิทธิ์" เก็บสั้นกว่า เพื่อให้คนที่เพิ่งได้สิทธิ์เห็นการ์ดเร็ว
  const ACCESS_CHECK_FAILED = "ตรวจสิทธิ์ไม่ได้ กรุณาลองใหม่อีกครั้ง";
  const REVEAL_MS = 30 * 1000; // ค่าลับที่กด "แสดง" ซ่อนคืนเองเมื่อครบเวลา
  const ACTIVITY_THROTTLE_MS = 1000;
  const CONTEXT_CHECK_MS = 5000;
  // เหตุผลของการล็อกที่ต้องปิดแผงตู้เซฟทิ้ง (แผงอาจถือรหัสกู้คืน/ช่องรหัสอยู่)
  const LOCK_REASONS = new Set(["idle", "context", "leave", "pagehide", "signout", "reset", "manual"]);
  // ล็อกเองโดยระบบ (ไม่ใช่ผู้ใช้กดล็อก/ออกจากหน้าเอง): ถ้าฟอร์มเปิดอยู่ต้องบอกว่าช่องลับถูกล้าง
  const AUTO_LOCK_REASONS = new Set(["idle", "context", "signout", "reset"]);
  const SECRETS_CLEARED_MESSAGE = "ตู้เซฟถูกล็อก ช่องลับที่พิมพ์ค้างและเครื่องหมายลบค่าถูกล้าง ปลดล็อกแล้วกรอกใหม่";
  const LOCK_TOASTS = Object.freeze({
    idle: "ตู้เซฟถูกล็อกเพราะไม่ได้ใช้งานนาน 10 นาที", context: "ตู้เซฟถูกล็อกเพราะเปลี่ยนผู้ใช้หรือโหมด", leave: "ตู้เซฟถูกล็อกเพราะออกจากหน้าทะเบียน",
    pagehide: "ตู้เซฟถูกล็อก", signout: "ตู้เซฟถูกล็อกเพราะออกจากระบบ", reset: "ตู้เซฟถูกล็อก", manual: "ล็อกตู้เซฟแล้ว",
  });

  let pageVersion = 0; // หน้าเก่าที่โหลดช้ากว่าหน้าใหม่ต้องไม่วาดทับ
  let pageHash = ""; // location.hash ตอนเริ่มวาดหน้าล่าสุด
  let access = null; // { key, allowed (เข้าดูได้), canEdit, readOnly, isTest, at } ผลของ app_itas_my_access ต่อบริบท (ผู้ใช้ + โหมดทดสอบ + persona) · ล้างเมื่อออกจากระบบ
  let accessFlight = null; // { key, promise } คำขอสิทธิ์ที่กำลังรอ (เรียกพร้อมกันหลายที่ใช้ RPC เดียว)
  let accessFailedKey = null; // บริบทที่ตรวจสิทธิ์ล่าสุดแล้วล้ม (เน็ต/เซิร์ฟเวอร์) · ไม่เก็บเป็นผลสิทธิ์
  let ui = null; // สถานะหน้าจอ (ไม่มีความลับ) · รีเซ็ตเมื่อบริบทเปลี่ยน
  let watching = false;
  let authWatching = false;
  let activityAt = 0;
  let contextTimer = null;
  const revealTimers = new Map(); // ค่าลับที่กำลังแสดง: key → timer id

  const isSandbox = () => Boolean(state.sandbox?.active);
  // บริบท = ใคร + โหมดไหน (state.employee ถูกแทนด้วย persona ตอนอยู่ในโหมดทดสอบ) · เปลี่ยนเมื่อไรตู้เซฟล็อกเอง
  const contextKey = () => [state.session?.user?.id ?? "", state.employee?.id ?? "", isSandbox() ? "test" : "real"].join("|");

  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw error;
    return data;
  }
  // error ของ RPC: ข้อความไทยของฐานข้อมูลส่งต่อตรง ๆ · ที่เหลือส่งเข้า log ของ master (ยกเว้น error ของตู้เซฟ ซึ่งเป็นข้อความคงที่และไม่ต้องรายงาน)
  function failure(error, { write = false } = {}) {
    const info = model.describeError(error, { write });
    if (!info.forwarded && info.kind !== "vault" && info.kind !== "conflict") window.MNP_ERROR_LOG?.report(error);
    return info;
  }

  /* ---------- สิทธิ์ของโมดูล (ใช้ตัดสินว่าจะแสดงการ์ด/เปิดหน้า) ---------- */
  // ผลเก็บต่อบริบท (ผู้ใช้ + persona + โหมดทดสอบ) นาน 10 นาที (ไม่มีสิทธิ์ 1 นาที) · ล้างเมื่อออกจากระบบ · คำขอที่ซ้อนกันใช้ RPC เดียว
  // สถานะ: allowed / denied / error (ตรวจไม่ได้ เช่นเน็ตหลุด — ไม่เก็บเป็นผลสิทธิ์ ให้ผู้เรียกลองใหม่ได้)
  function accessFresh() {
    if (!access || access.key !== contextKey()) return null;
    return Date.now() - access.at < (access.allowed ? ACCESS_TTL_MS : DENIED_TTL_MS) ? access : null;
  }
  async function checkAccess() {
    const key = contextKey();
    const cached = accessFresh();
    if (cached) return { status: cached.allowed ? "allowed" : "denied" };
    if (accessFlight?.key === key) return accessFlight.promise;
    watchAuth();
    const promise = (async () => {
      try {
        const data = await rpc("app_itas_my_access");
        if (contextKey() !== key) return checkAccess(); // สลับผู้ใช้/โหมดระหว่างรอ: ผลนี้ไม่ใช่ของบริบทปัจจุบัน ถามใหม่
        // ผู้ใช้ทะเบียนแบบเต็ม (allowed) หรือผู้จัดการทั่วไปที่ดูอย่างเดียว (can_view) · can_edit ไม่มาในคำตอบ (ฐานข้อมูลยังไม่อัปเดต) = ถือว่าผู้มีสิทธิ์เดิมแก้ได้เหมือนเดิม
        const canEdit = data?.can_edit === undefined ? data?.allowed === true : data?.can_edit === true;
        const canView = data?.allowed === true || data?.can_view === true || canEdit;
        access = { key, allowed: canView, canEdit, readOnly: canView && !canEdit, isTest: data?.is_test === true, at: Date.now() };
        accessFailedKey = null;
        return { status: access.allowed ? "allowed" : "denied" };
      } catch (error) {
        accessFailedKey = key;
        return { status: "error", error };
      } finally {
        if (accessFlight?.key === key) accessFlight = null;
      }
    })();
    accessFlight = { key, promise };
    return promise;
  }
  // รุ่นที่คืน true/false (ใช้โดย module-office.js ก่อนวาดการ์ด) · ล้ม = false
  async function resolveAccess() { return (await checkAccess()).status === "allowed"; }
  // เคารพอายุของผล: หมดอายุ = "ยังไม่รู้" (false จนกว่าจะตรวจใหม่สำเร็จ) · ตรวจใหม่ล้ม = ไม่หยิบผลเก่าที่หมดอายุมาใช้
  const hasAccess = () => accessFresh()?.allowed === true;
  // สถานะที่รู้อยู่ตอนนี้โดยไม่ยิง RPC: unknown (ยังไม่เคยตรวจ/หมดอายุ) · allowed · denied · error (ตรวจล่าสุดแล้วล้ม)
  function accessStatus() {
    const cached = accessFresh();
    if (cached) return cached.allowed ? "allowed" : "denied";
    return accessFailedKey === contextKey() ? "error" : "unknown";
  }

  /* ---------- ตู้เซฟ (ตัวเดียวของแท็บนี้) ---------- */
  // ค่าที่ห้ามใช้เป็นรหัสตู้เซฟ: รหัสพนักงาน/ชื่อผู้ใช้ที่ล็อกอิน (และของ persona ตอนทดสอบ)
  const forbiddenValues = () => [state.employee?.employee_no, state.employee?.username, String(state.session?.user?.email ?? "").split("@")[0]];
  const vault = vaultApi.createVault({
    server: {
      get: () => rpc("app_itas_vault_get"),
      init: (params) => rpc("app_itas_vault_init", params),
      rotate: (params) => rpc("app_itas_vault_rotate", params),
    },
    getContext: contextKey,
    getForbidden: forbiddenValues,
  });
  const onAssetsPage = () => {
    const hash = location.hash;
    if (!hash.startsWith("#/office")) return false;
    return new URLSearchParams(hash.split("?")[1] ?? "").get("module") === "assets";
  };

  // typeCode "" = มุมมอง "ทั้งหมด" (ค่าเริ่มต้น) · loadedFor = ขอบเขตที่โหลดมาจากฐานข้อมูลล่าสุด ("" = ทุกชนิด) · showEmptyTypes = ขยายชิป "ชนิดอื่นๆ" (ชนิดที่ยังไม่มีของ)
  function resetUi() {
    ui = { context: contextKey(), types: [], typeCode: "", loadedFor: "", showEmptyTypes: false, rows: [], total: 0, query: "", status: "", sort: defaultSort(""), form: null, host: null, isTest: false, readOnly: false, busy: false };
  }
  const currentType = () => ui.types.find((type) => type.code === ui.typeCode) ?? null;
  const typeByCode = (code) => ui.types.find((type) => type.code === code) ?? null;
  // เรียงตั้งต้น: มุมมองทั้งหมด = จัดกลุ่มตามชนิด · ชนิดเดียว = ตามเลขทะเบียน
  const defaultSort = (typeCode) => ({ key: typeCode ? "reg_no" : "type", direction: "ascending" });
  const typeNameMap = () => Object.fromEntries(ui.types.map((type) => [type.code, type.name]));

  /* ---------- วาดหน้า ---------- */
  function paint(html, title, version) {
    if (version !== pageVersion || location.hash !== pageHash) return false;
    app.innerHTML = shell(html, PATH, title);
    bindShell();
    return true;
  }
  function errorPage(error, version) {
    const info = failure(error);
    if (!paint(pages.page(`${pages.head({ title: TITLE })}${pages.errorCard(info.message, { retry: info.kind === "unknown" })}`), TITLE, version)) return;
    document.querySelector("#itas-retry")?.addEventListener("click", () => renderRoute());
  }
  // ตรวจสิทธิ์ไม่ได้ (ไม่ใช่ไม่มีสิทธิ์): เซสชันหมด/ฐานข้อมูลยังไม่อัปเดต = ข้อความเฉพาะ · อื่น ๆ (เน็ต เซิร์ฟเวอร์) = "ตรวจสิทธิ์ไม่ได้ กรุณาลองใหม่" พร้อมปุ่มลองอีกครั้ง
  function accessErrorPage(error, version) {
    const info = failure(error);
    const message = info.kind === "session" || info.kind === "missing" ? info.message : ACCESS_CHECK_FAILED;
    if (!paint(pages.page(`${pages.head({ title: TITLE })}${pages.errorCard(message, { retry: true })}`), TITLE, version)) return;
    document.querySelector("#itas-retry")?.addEventListener("click", () => renderRoute());
  }
  const root = () => document.querySelector(".itas-page");
  const byId = (id) => document.getElementById(id);

  async function render(params) {
    pageVersion += 1;
    const version = pageVersion;
    pageHash = location.hash;
    if (!model.readView(params)) return renderNotFound();
    loadingShell(PATH, TITLE);
    ensureWatchers();
    vault.ensureContext();
    if (!ui || ui.context !== contextKey()) resetUi();
    ui.form = null; // วาดหน้าใหม่ = ฟอร์มที่เปิดค้างไม่เกี่ยวแล้ว (ผู้ใช้ยืนยันทิ้งไปแล้วหรือไม่มีอะไรค้าง)
    ui.host = null; // วาดหน้าใหม่ = กลับมาที่รายการทะเบียน (หน้ารายละเอียดเครื่องอยู่ในหน้านี้ ไม่มีเส้นทางของตัวเอง)
    // สิทธิ์ตรวจซ้ำอีกชั้น (module-office.js ตรวจแล้ว ใช้ผลที่เก็บไว้) · ไม่มีสิทธิ์จริง = พากลับหน้าหลักโดยไม่เรียก RPC อื่น
    // ตรวจไม่ได้ชั่วคราว (เน็ตหลุด) = แจ้งให้ลองใหม่ ไม่เด้งกลับเงียบ ๆ · ผู้ใช้ออกจากหน้านี้ไปแล้วระหว่างรอ = ไม่ทำอะไรต่อ (ไม่ไปทับหน้าที่เขาอยู่)
    const outcome = await checkAccess();
    if (version !== pageVersion || location.hash !== pageHash) return;
    if (outcome.status === "denied") { go("dashboard"); return; }
    if (outcome.status === "error") return accessErrorPage(outcome.error, version);
    ui.isTest = Boolean(accessFresh()?.isTest);
    // ดูอย่างเดียว (ผู้จัดการทั่วไป): ไม่อ่านสถานะตู้เซฟเลย (RPC ตู้เซฟเป็นของผู้ดูแลทะเบียนเท่านั้น) และไม่มีแถบตู้เซฟในหน้า
    ui.readOnly = Boolean(accessFresh()?.readOnly);
    try {
      const [types] = await Promise.all([rpc("app_itas_list_types"), ui.readOnly ? null : vault.load().catch((error) => { ui.vaultError = error; })]);
      ui.types = Array.isArray(types) ? types : [];
      if (ui.typeCode && !typeByCode(ui.typeCode)) { ui.typeCode = ""; ui.sort = defaultSort(""); }
      await loadAssets(ui.typeCode);
    } catch (error) {
      return errorPage(error, version);
    }
    const html = pages.mainPage({ isTest: ui.isTest, vault: vault.snapshot(), readOnly: ui.readOnly, content: pages.layout({ main: mainPanelHtml() }) });
    if (!paint(html, TITLE, version)) return;
    bindPage();
    if (ui.vaultError) { showVaultMessage(ui.vaultError); ui.vaultError = null; }
  }

  // โหลดจากฐานข้อมูล: typeCode "" = ทุกชนิด (ค่าเริ่มต้น กรองชนิดในเบราว์เซอร์ทันที) · ระบุชนิด = โหลดเฉพาะชนิดนั้น (ใช้ตอนทั้งหมดเกินเพดาน 2,000 แถว)
  async function loadAssets(typeCode = ui.loadedFor) {
    const args = { p_limit: model.MAX_LISTED, p_offset: 0 };
    if (typeCode) args.p_type_code = typeCode;
    const data = await rpc("app_itas_list_assets", args);
    ui.loadedFor = typeCode;
    ui.rows = Array.isArray(data?.items) ? data.items : [];
    ui.total = Number.isFinite(data?.total) ? data.total : ui.rows.length;
  }
  // ดัชนีเครื่อง ↔ ชิ้นส่วน (ใช้นับ "8 ชิ้น · 3 ต่อพ่วง" ในตาราง) · ใช้ได้เมื่อโหลดทะเบียนมาครบเท่านั้น: โหลดแยกชนิด/ถูกตัดที่เพดานจะนับผิดจึงไม่แสดงคอลัมน์
  const listIndex = () => (ui.loadedFor === "" && ui.total <= ui.rows.length ? model.buildHostIndex(ui.rows) : null);
  const visibleRows = () => {
    const type = currentType();
    const index = listIndex();
    const columns = type ? model.tableColumns(type, index) : model.allColumns(ui.types, index);
    const filtered = model.filterAssets(ui.rows, { query: ui.query, status: ui.status, typeCode: ui.typeCode, typeNames: typeNameMap() });
    const column = columns.find((item) => item.key === ui.sort.key) ?? columns[0];
    return { columns, rows: model.sortAssets(filtered, column, ui.sort.direction) };
  };
  const grandTotal = () => ui.types.reduce((sum, type) => sum + (Number(type.asset_count) || 0), 0);
  const truncatedNotice = () => (ui.total > ui.rows.length ? `มี ${ui.total} รายการ แต่โหลดมาแสดงได้ ${ui.rows.length} รายการแรก ใช้คำค้นหาหรือเลือกชนิดเพื่อให้ตรงมากขึ้น` : "");
  // ชนิดที่เลือกอยู่แต่ว่าง ต้องไม่ถูกพับซ่อนไว้ใต้ "ชนิดอื่นๆ"
  const chipsHtml = () => {
    const selected = currentType();
    const showEmpty = ui.showEmptyTypes || Boolean(selected && !(Number(selected.asset_count) > 0));
    return pages.typeChips({ types: ui.types, selectedCode: ui.typeCode, total: grandTotal(), showEmpty });
  };
  const canAddAny = () => ui.types.some((type) => type.is_active !== false);
  function mainPanelHtml() {
    const type = currentType();
    const { columns, rows } = visibleRows();
    return pages.mainPanel({
      type,
      toolbarHtml: pages.toolbar({ query: ui.query, status: ui.status, canAdd: canAddAny() && !ui.readOnly, hasRows: rows.length > 0 }),
      chipsHtml: chipsHtml(),
      countText: model.countText(rows.length, ui.total, ui.rows.length),
      tableHtml: pages.assetTable({ rows, columns, sort: ui.sort, typeName: type?.name ?? "" }),
      notice: truncatedNotice(),
    });
  }
  function updateTable() {
    const { columns, rows } = visibleRows();
    const host = byId("itas-table-host");
    if (!host) return;
    host.innerHTML = pages.assetTable({ rows, columns, sort: ui.sort, typeName: currentType()?.name ?? "" });
    // ไม่มีรายการตามตัวกรอง = ปิดปุ่มพิมพ์/ส่งออก (ไม่มีอะไรให้พิมพ์)
    for (const id of ["itas-print", "itas-export"]) { const button = byId(id); if (button) button.disabled = rows.length === 0; }
    const count = byId("itas-count");
    if (count) count.textContent = model.countText(rows.length, ui.total, ui.rows.length);
  }
  function updateChips() {
    const host = byId("itas-types-host");
    if (host) host.innerHTML = chipsHtml();
    const title = byId("itas-list-title");
    if (title) title.innerHTML = pages.listTitle(currentType());
  }
  async function refreshData() {
    const types = await rpc("app_itas_list_types");
    ui.types = Array.isArray(types) ? types : ui.types;
    await loadAssets();
    updateChips();
    updateTable();
    if (ui.host) await refreshHost(); // อยู่ในหน้าเครื่อง: ชิ้นส่วนที่เพิ่งบันทึกต้องเห็นทันที
  }

  /* ---------- ตู้เซฟ: แถบสถานะ แผง และเหตุการณ์ ---------- */
  function refreshVaultBar() {
    const host = byId("itas-vault-bar-host");
    if (host) host.innerHTML = pages.vaultBar(vault.snapshot());
  }
  function closeVaultPanel() {
    const host = byId("itas-vault-panel");
    if (host) host.innerHTML = ""; // ทิ้งช่องรหัสและรหัสกู้คืนที่แสดงอยู่ออกจากหน้า
    if (ui) ui.vaultPanel = null;
  }
  // ช่องรหัส/ค่าลับ (มี data-mask) ตั้งต้นเป็น type=password · ถ้าเบราว์เซอร์ปิดบังด้วย CSS ได้ (-webkit-text-security) เปลี่ยนเป็น type=text + .itas-mask
  // เหตุผล: type=password ถูกตัวจัดการรหัสผ่านของเบราว์เซอร์ (Chrome/Edge/Safari/Firefox) เสนอ "บันทึกรหัสผ่าน"/เติมรหัสเข้าสู่ระบบให้ แม้ใส่ autocomplete=off (Chrome ไม่เชื่อ) ส่วน type=text + CSS ไม่ถูกตรวจจับเป็นช่องรหัสผ่าน
  // เบราว์เซอร์ที่ไม่รองรับ CSS นี้ (ตรวจด้วย CSS.supports) คงเป็น password เพื่อให้ปิดบังแน่นอน (ยอมให้ถูกเสนอบันทึกได้ ดีกว่าแสดงรหัสเป็นข้อความชัด)
  const canMaskWithCss = () => typeof CSS !== "undefined" && typeof CSS.supports === "function" && (CSS.supports("-webkit-text-security", "disc") || CSS.supports("text-security", "disc"));
  // ตรวจว่า CSS ปิดบังจริงบนช่องนี้ (styles.css อาจเป็นรุ่นเก่าที่ค้างแคชและยังไม่มีคลาส .itas-mask) · ตรวจไม่ได้ = ถือว่าไม่ปิดบัง
  function isMaskedByCss(input) {
    if (typeof getComputedStyle !== "function") return false;
    try {
      const style = getComputedStyle(input);
      return (style?.webkitTextSecurity ?? style?.textSecurity) === "disc";
    } catch {
      return false;
    }
  }
  function hardenSecretInputs(host) {
    if (!host || !canMaskWithCss()) return;
    host.querySelectorAll?.("input[data-mask]").forEach((input) => {
      input.type = "text";
      input.classList?.add("itas-mask");
      // ปิดบังไม่จริง (CSS ไม่มา) = คืนเป็น password ทันที ห้ามแสดงรหัสเป็นข้อความชัด
      if (!isMaskedByCss(input)) { input.type = "password"; input.classList?.remove("itas-mask"); }
    });
  }
  function showVaultPanel(kind, html) {
    const host = byId("itas-vault-panel");
    if (!host) return;
    host.innerHTML = html;
    hardenSecretInputs(host);
    ui.vaultPanel = kind;
    host.querySelector("input")?.focus();
    host.scrollIntoView?.({ block: "nearest" });
  }
  function showVaultMessage(error) {
    const info = failure(error, { write: true });
    const target = byId("itas-vault-message");
    if (target) target.innerHTML = pages.messageBox(info.message); // ผ่าน esc ใน pages ทุกครั้ง
    else showToast(info.message, "error");
  }
  function setVaultBusy(form, busy) {
    setFormBusy(form, busy);
    const line = byId("itas-vault-busy");
    if (line) line.hidden = !busy;
  }
  // ล้างค่าในช่องรหัสทั้งแผงทันทีหลังใช้ (ไม่ให้รหัสค้างในช่องที่ถูกซ่อน/ปิดไป)
  const wipeInputs = (host) => host?.querySelectorAll("[data-vault-input]").forEach((input) => { input.value = ""; });

  function onVaultChange(event) {
    refreshVaultBar();
    if (event.status !== "unlocked") clearReveals();
    if (LOCK_REASONS.has(event.reason)) {
      wipeInputs(byId("itas-vault-panel"));
      closeVaultPanel();
      if (event.reason !== "pagehide") showToast(LOCK_TOASTS[event.reason] ?? "ตู้เซฟถูกล็อก", event.reason === "manual" ? "success" : "error");
    }
    if (ui?.form && (event.status !== "unlocked" || event.reason === "unlock" || event.reason === "setup")) {
      // ล็อกอัตโนมัติขณะฟอร์มเปิด: ช่องลับที่พิมพ์ค้าง/เครื่องหมายลบค่าจะถูกล้าง ต้องบอกผู้ใช้ ไม่ให้หายเงียบ ๆ (ช่องไม่ลับคงอยู่)
      const lostSecrets = event.status !== "unlocked" && AUTO_LOCK_REASONS.has(event.reason) && hasSecretWork();
      refreshSecrets();
      if (lostSecrets) formMessage(SECRETS_CLEARED_MESSAGE);
    }
    // ตรวจบริบททุก 5 วินาทีขณะปลดล็อก (สลับ persona/ผู้ใช้โดยไม่ผ่านการวาดหน้าใหม่)
    if (event.status === "unlocked" && contextTimer === null) contextTimer = setInterval(() => vault.ensureContext(), CONTEXT_CHECK_MS);
    if (event.status !== "unlocked" && contextTimer !== null) { clearInterval(contextTimer); contextTimer = null; }
  }

  // ผู้ใช้กดในหน้าโมดูลนี้ = ยังใช้งานอยู่ (เริ่มนับ 10 นาทีใหม่)
  function noteActivity() {
    if (!onAssetsPage()) return;
    const now = Date.now();
    if (now - activityAt < ACTIVITY_THROTTLE_MS) return;
    activityAt = now;
    vault.touch();
  }
  // ออกจากระบบ: ล้างผลสิทธิ์ + ล็อกตู้เซฟ (ลงทะเบียนครั้งเดียว เรียกจากทั้งการตรวจสิทธิ์และการวาดหน้า เพราะการ์ดตรวจสิทธิ์ก่อนที่จะเปิดหน้านี้)
  function watchAuth() {
    if (authWatching) return;
    authWatching = true;
    sb.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") { access = null; accessFailedKey = null; vault.lock("signout"); } });
  }
  // เวลาไม่ใช้งานนับจากนาฬิกาจริง: กลับมาที่แท็บ/หน้าถูกกู้คืน/โฟกัสหน้าต่าง แล้วเกิน 10 นาทีนับจากกิจกรรมล่าสุด = ล็อกทันที (ไม่รอตัวจับเวลาที่เบราว์เซอร์อาจหน่วงตอนแท็บถูกซ่อน)
  const checkIdleNow = () => vault.checkIdle();
  function ensureWatchers() {
    if (watching) return;
    watching = true;
    watchAuth();
    vault.subscribe(onVaultChange);
    window.addEventListener("hashchange", () => { if (onAssetsPage()) return; vault.lock("leave"); if (ui) ui.form = null; });
    window.addEventListener("pagehide", () => vault.lock("pagehide"));
    window.addEventListener("pageshow", checkIdleNow);
    window.addEventListener("focus", checkIdleNow);
    document.addEventListener("visibilitychange", checkIdleNow);
    for (const name of ["pointerdown", "keydown", "input", "touchstart"]) document.addEventListener(name, noteActivity, { passive: true });
  }

  /* ---------- ผูกเหตุการณ์ของหน้า (delegation: เนื้อหาถูกวาดทับเป็นส่วน ๆ) ---------- */
  function bindPage() {
    const host = root();
    if (!host) return;
    host.addEventListener("click", onClick);
    host.addEventListener("input", onInput);
    host.addEventListener("change", onChange);
    host.addEventListener("submit", onSubmit);
    // ช่องที่ปิดบังด้วย CSS (type=text) คัดลอก/ตัดออกมาได้ต่างจาก type=password → กันเองให้เหมือนกัน
    // dragstart: ลากข้อความที่เลือกในช่องที่ปิดบังออกไปวางที่อื่น (ได้ข้อความจริง) ก็กันด้วย
    for (const name of ["copy", "cut", "dragstart"]) host.addEventListener(name, (event) => { if (event.target?.closest?.("input[data-mask]")) event.preventDefault(); });
    host.addEventListener("keydown", (event) => {
      const row = event.target.closest?.("[data-itas-row]");
      if (row && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openRow(row.dataset.itasRow); }
    });
    host.addEventListener("focusout", (event) => {
      const input = event.target.closest?.("[data-date-text]");
      if (!input) return;
      const iso = model.parseDateInput(input.value);
      if (iso) input.value = model.dateInputText(iso); // เติมรูปแบบ พ.ศ. ให้เห็นว่าตีความเป็นปีไหน (พิมพ์ผิดปล่อยไว้ รอตรวจตอนบันทึก)
    });
  }
  const BUTTONS = {
    "itas-types-more": () => { ui.showEmptyTypes = !ui.showEmptyTypes; updateChips(); },
    "itas-vault-setup": () => startSetup(),
    "itas-vault-unlock": () => showVaultPanel("unlock", pages.unlockForm({ isTest: vault.isTest === true })),
    "itas-vault-lock": () => vault.lock("manual"),
    "itas-vault-change": () => showVaultPanel("change", pages.changeForm()),
    "itas-vault-recovery": () => showVaultPanel("new-recovery", pages.newRecoveryForm()),
    "itas-vault-forgot": () => showVaultPanel("forgot", pages.forgotForm()),
    "itas-vault-cancel": () => { vault.cancelPending(); wipeInputs(byId("itas-vault-panel")); closeVaultPanel(); refreshVaultBar(); },
    "itas-add": () => openForm("add"),
    "itas-form-cancel": () => closeForm(),
    // ปุ่มย้อนกลับบนหัวฟอร์ม = ปุ่มยกเลิกล่างฟอร์ม (ฟอร์มเปิดทับหน้าเดิม ปิดแล้วกลับหน้าเครื่อง/รายการเดิมเอง · ถามก่อนทิ้งข้อมูลที่ยังไม่บันทึก) ไม่ทำงานขณะกำลังส่ง
    "itas-form-back": () => (ui?.form?.submitting ? undefined : closeForm()),
    "itas-copy-asset": () => copyAsset(),
    "itas-clear-remembered": () => clearRemembered(),
    "itas-history-load": () => loadHistory(),
    "itas-purge": (button) => purge(button),
    "itas-reload-asset": () => reloadAfterConflict(),
    "itas-host-back": () => backToList(),
    "itas-host-retry": () => (ui.host ? loadHost(ui.host.id) : undefined),
    "itas-host-edit": () => (ui.host ? openForm("edit", ui.host.id) : undefined),
    "itas-host-moves-load": () => loadHostMoves(),
    "itas-print": () => printList(),
    "itas-export": () => exportCsv(),
    "itas-host-print": () => printHost(),
  };
  // ปุ่มที่เขียนข้อมูล/แตะตู้เซฟ: ผู้จัดการทั่วไป (ดูอย่างเดียว) ไม่มีปุ่มเหล่านี้ในหน้าอยู่แล้ว · ตรงนี้กันซ้ำอีกชั้นกันเหตุ DOM ค้างจากหน้าเดิม (สิทธิ์จริงตัดสินที่ RPC)
  const WRITE_BUTTONS = new Set(["itas-add", "itas-copy-asset", "itas-purge", "itas-host-edit", "itas-clear-remembered", "itas-reload-asset", "itas-vault-setup", "itas-vault-unlock", "itas-vault-lock", "itas-vault-change", "itas-vault-recovery", "itas-vault-forgot"]);
  function onClick(event) {
    const target = event.target;
    const button = target.closest?.("button, [data-itas-row]");
    if (!button) return;
    if (ui?.readOnly && (WRITE_BUTTONS.has(button.id) || button.dataset.secretAct !== undefined)) return;
    // คืน promise ของงานที่เริ่ม (ไม่มีใครรอในหน้าจริง แต่ทำให้ทดสอบรอจนจบได้)
    if (button.id && BUTTONS[button.id]) return BUTTONS[button.id](button);
    if (button.dataset.itasType !== undefined) return switchType(button.dataset.itasType);
    if (button.dataset.itasSort !== undefined) return toggleSort(button.dataset.itasSort);
    if (button.dataset.secretAct !== undefined) return secretAction(button);
    if (button.dataset.itasPart !== undefined) return openForm("edit", button.dataset.itasPart); // ชิ้นส่วนในหน้าเครื่อง → ฟอร์มของชิ้นนั้น
    if (button.dataset.itasHost !== undefined) return openHost(button.dataset.itasHost); // "ติดตั้งอยู่ที่ COMxx" → หน้าเครื่องนั้น
    if (button.dataset.itasRow !== undefined && target.closest("[data-itas-row]")) return openRow(button.dataset.itasRow);
    return undefined;
  }
  function onInput(event) {
    const target = event.target;
    if (target.id === "itas-search") { ui.query = target.value; updateTable(); }
    if (target.id === "itas-vault-pass" && byId("itas-vault-strength")) {
      // กฎที่บล็อกจริง (ตัวอักษรซ้ำ/เรียงกัน/เท่ากับรหัสพนักงาน) แจ้งทันทีที่พิมพ์ · ที่เหลือเป็นตัววัดความแข็งแรงคร่าว ๆ
      const reason = target.value ? vaultApi.passwordProblem(target.value, forbiddenValues()) : null;
      byId("itas-vault-strength").textContent = reason && reason !== "WEAK_PASSWORD" ? vaultApi.MESSAGES[reason] : pages.strengthText(model.passwordStrength(target.value));
    }
  }
  function onChange(event) {
    if (event.target.id === "itas-status") { ui.status = event.target.value; updateTable(); }
    if (event.target.name === "type_code") return changeFormType(event.target);
    if (event.target.id === "itas-batch-toggle") return toggleBatch(event.target);
    if (event.target.name === "batch_columns") return changeBatchColumns(event.target);
    return undefined;
  }
  function onSubmit(event) {
    const form = event.target;
    if (!form.id) return;
    event.preventDefault();
    if (ui?.readOnly) return; // ดูอย่างเดียว: ไม่มีฟอร์มที่ส่งได้
    const handler = { "itas-vault-setup-form": submitSetup, "itas-recovery-form": submitRecovery, "itas-vault-unlock-form": submitUnlock, "itas-vault-forgot-form": submitForgot, "itas-vault-change-form": submitChange, "itas-vault-recovery-form": submitNewRecovery, "itas-form": submitAsset }[form.id];
    return handler?.(form);
  }

  /* ---------- พิมพ์ทะเบียน A4 / ส่งออก CSV (รุ่น 1.06) ---------- */
  // ทั้งใบพิมพ์และไฟล์ส่งออกใช้เฉพาะช่องที่ไม่ลับ (model.printList / hostPrint / buildCsv ไม่แตะ secrets) · ตามตัวกรองและการเรียงที่เห็นบนหน้าจอ
  // ใบพิมพ์แทรกเป็นลูกของ .itas-page ชั่วคราว (หน้าจอซ่อนไว้ ตอนพิมพ์ CSS ซ่อนส่วนอื่นทั้งหมด) แล้วเอาออกเมื่อพิมพ์/ปิดหน้าต่างพิมพ์เสร็จ (afterprint)
  // afterprint ไม่ยิงเสมอไปในทุกเบราว์เซอร์ (มือถือ/Safari บางรุ่น) จึงมีทางลบสำรอง: matchMedia("print") กลับเป็น false,
  // หรือผู้ใช้แตะ/กดคีย์/สลับกลับมาที่หน้านี้หลังพิมพ์ · ทุกทางเรียก finish ตัวเดียวกัน ลบได้ครั้งเดียว ไม่ error ถ้าลบไปแล้ว
  const removePrintSheets = () => document.querySelectorAll(".itas-sheet").forEach((node) => node.remove());
  let finishActivePrint = null; // ตัวเก็บกวาดของใบพิมพ์ที่ยังค้างอยู่ (มีได้ใบเดียว ใบใหม่แทนใบเก่าเสมอ)
  function printSheet(html) {
    const host = root();
    if (!host) return;
    finishActivePrint?.();
    removePrintSheets();
    host.insertAdjacentHTML("beforeend", html);
    let finished = false;
    let armed = false;
    let printMedia = null;
    const interactionEvents = ["pointerdown", "keydown"];
    const onPrintMediaChange = (event) => { if (!event.matches) finish(); };
    const onVisible = () => { if (document.visibilityState !== "hidden") finish(); };
    function finish() {
      if (finished) return;
      finished = true;
      if (finishActivePrint === finish) finishActivePrint = null;
      window.removeEventListener?.("afterprint", finish);
      printMedia?.removeEventListener?.("change", onPrintMediaChange);
      printMedia?.removeListener?.(onPrintMediaChange);
      for (const type of interactionEvents) document.removeEventListener?.(type, finish, true);
      document.removeEventListener?.("visibilitychange", onVisible);
      removePrintSheets();
    }
    // ทางสำรองเริ่มทำงานหลังสั่งพิมพ์แล้วเท่านั้น (ระหว่างหน้าต่างพิมพ์เปิดอยู่ห้ามเก็บใบทิ้ง ไม่งั้นตัวอย่างพิมพ์ว่าง)
    function armFallbacks() {
      if (finished || armed) return;
      armed = true;
      try {
        printMedia = window.matchMedia?.("print") ?? null;
        printMedia?.addEventListener?.("change", onPrintMediaChange);
        if (printMedia && !printMedia.addEventListener) printMedia.addListener?.(onPrintMediaChange);
      } catch { printMedia = null; }
      for (const type of interactionEvents) document.addEventListener?.(type, finish, true);
      document.addEventListener?.("visibilitychange", onVisible);
    }
    finishActivePrint = finish;
    window.addEventListener("afterprint", finish);
    try {
      window.print();
    } catch (error) {
      finish(); // สั่งพิมพ์ไม่ได้ = ไม่มีอะไรต้องรอ เก็บกวาดทันที
      throw error;
    } finally {
      armFallbacks();
    }
  }
  function printList() {
    const { rows } = visibleRows();
    if (!rows.length) { showToast("ไม่มีรายการให้พิมพ์ตามตัวกรองนี้", "error"); return; }
    printSheet(pages.printListSheet({
      view: model.printList({ rows, types: ui.types, typeCode: ui.typeCode }),
      filters: model.printFilterItems({ typeName: currentType()?.name ?? "", status: ui.status, query: ui.query }),
      countText: `${rows.length} รายการ`,
      printedAt: model.dateTimeText(new Date()),
      notice: truncatedNotice() ? "รายการที่โหลดมาไม่ครบทั้งหมด ใบนี้แสดงเฉพาะส่วนที่โหลดมา" : "",
      isTest: ui.isTest,
    }));
  }
  function printHost() {
    const state0 = ui?.host;
    if (!state0 || state0.status !== "ready") return;
    printSheet(pages.printHostSheet({
      view: model.hostPrint({ host: state0.host, type: typeByCode(state0.host.type_code), parts: state0.parts, types: ui.types }),
      printedAt: model.dateTimeText(new Date()),
      isTest: ui.isTest,
    }));
  }
  function downloadText(fileName, text, mime) {
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportCsv() {
    const { rows } = visibleRows();
    if (!rows.length) { showToast("ไม่มีรายการให้ส่งออกตามตัวกรองนี้", "error"); return; }
    downloadText(model.csvFileName({ isTest: ui.isTest }), model.buildCsv({ rows, types: ui.types }), "text/csv;charset=utf-8");
    showToast(`ส่งออก ${rows.length} รายการแล้ว (ไม่รวมช่องลับ)`);
  }

  /* ---------- ตู้เซฟ: ขั้นตอนต่าง ๆ ---------- */
  function startSetup() {
    showVaultPanel("setup", pages.vaultSetupForm({ isTest: vault.isTest === true }));
  }
  const field = (form, name) => form.elements[name]?.value ?? "";
  const formError = (form, message) => {
    window.MNP_FORM_STEPS?.clearFieldErrors?.(form);
    const target = byId("itas-vault-message");
    if (target) target.innerHTML = pages.messageBox(message);
    else showToast(message, "error"); // แผงถูกปิดไปแล้ว (เช่น ตู้เซฟถูกล็อกระหว่างทำ) ข้อความต้องไม่หาย
  };
  // ตรวจรหัสใหม่ + พิมพ์ซ้ำ (ใช้ร่วมกันในหน้าตั้งตู้เซฟ/ลืมรหัส/เปลี่ยนรหัส) · คืนข้อความผิดพลาดหรือ "" · กฎเดียวกับที่ตู้เซฟบังคับ (itas-vault.js passwordProblem)
  function newPasswordProblem(password, again) {
    const reason = vaultApi.passwordProblem(password, forbiddenValues());
    if (reason) return vaultApi.MESSAGES[reason];
    if (password !== again) return "รหัสที่พิมพ์ยืนยันไม่ตรงกัน";
    return "";
  }
  async function guarded(form, work) {
    setVaultBusy(form, true);
    try {
      await work();
    } catch (error) {
      setVaultBusy(form, false);
      if (error?.reason === "AUTH_TOKEN_INVALID") vault.lock("manual"); // กุญแจไม่ผ่านการยืนยัน: ให้ปลดล็อกใหม่ตามสัญญา
      const info = failure(error, { write: true });
      formError(form, info.message);
      if (info.kind === "conflict") vault.load().catch(() => {}); // ตู้เซฟถูกแก้จากที่อื่น: อ่านสถานะล่าสุด
      refreshVaultBar(); // สถานะอาจเปลี่ยนไประหว่างทำ (เช่น ตั้งสำเร็จแต่ถูกล็อกกลางคัน)
      return false;
    }
    return true;
  }
  async function submitSetup(form) {
    const password = field(form, "password");
    const problem = newPasswordProblem(password, field(form, "password2"));
    if (problem) return formError(form, problem);
    let recoveryCode = "";
    const ok = await guarded(form, async () => { ({ recoveryCode } = await vault.prepareSetup(password)); });
    wipeInputs(form);
    if (ok) showVaultPanel("recovery-show", pages.recoveryShow({ code: recoveryCode, mode: "setup" }));
  }
  async function submitRecovery(form) {
    const typed = field(form, "typed");
    const mode = vault.pendingType === "recovery" ? "recovery" : "setup";
    const ok = await guarded(form, async () => { await (mode === "setup" ? vault.commitSetup(typed) : vault.commitNewRecovery(typed)); });
    wipeInputs(form);
    if (!ok) return;
    closeVaultPanel();
    showToast(mode === "setup" ? "ตั้งตู้เซฟแล้ว ปลดล็อกอยู่" : "เปลี่ยนรหัสกู้คืนแล้ว รหัสเดิมใช้ไม่ได้อีก");
    refreshVaultBar();
    if (mode === "setup" && ui?.form) refreshSecrets();
  }
  async function submitUnlock(form) {
    const password = field(form, "password");
    const ok = await guarded(form, () => vault.unlock("pass", password));
    wipeInputs(form);
    if (ok) { closeVaultPanel(); showToast("ปลดล็อกตู้เซฟแล้ว"); }
  }
  async function submitForgot(form) {
    const recovery = field(form, "recovery");
    const password = field(form, "password");
    const problem = newPasswordProblem(password, field(form, "password2"));
    if (problem) return formError(form, problem);
    const ok = await guarded(form, async () => {
      await vault.changePassword({ kind: "recovery", secret: recovery, newPassword: password });
      await vault.unlock("pass", password);
    });
    wipeInputs(form);
    if (ok) { closeVaultPanel(); showToast("ตั้งรหัสตู้เซฟใหม่แล้ว ปลดล็อกอยู่"); }
  }
  async function submitChange(form) {
    const current = field(form, "current");
    const password = field(form, "password");
    const problem = newPasswordProblem(password, field(form, "password2"));
    if (problem) return formError(form, problem);
    const ok = await guarded(form, () => vault.changePassword({ kind: "pass", secret: current, newPassword: password }));
    wipeInputs(form);
    if (ok) { closeVaultPanel(); showToast("เปลี่ยนรหัสตู้เซฟแล้ว"); }
  }
  async function submitNewRecovery(form) {
    const current = field(form, "current");
    let recoveryCode = "";
    const ok = await guarded(form, async () => { ({ recoveryCode } = await vault.prepareNewRecovery({ kind: "pass", secret: current })); });
    wipeInputs(form);
    if (ok) showVaultPanel("recovery-show", pages.recoveryShow({ code: recoveryCode, mode: "recovery" }));
  }
  /* ---------- รายการ: เปลี่ยนชนิด / เรียง ---------- */
  async function confirmDiscard() {
    if (!isDirty()) return true;
    return confirmDialog({ title: "ยังไม่ได้บันทึกสิ่งที่กรอก", message: "ถ้าไปต่อ ข้อมูลที่พิมพ์ในฟอร์มจะหาย", confirmLabel: "ทิ้งและไปต่อ", cancelLabel: "อยู่ต่อ", danger: true });
  }
  // ชิปกรองชนิดเปลี่ยนแค่รายการ ไม่แตะฟอร์มที่เปิดค้างอยู่ (ฟอร์มมีตัวเลือกชนิดของตัวเอง) · คำค้นหาและสถานะคงเดิม
  // โหลดครบทุกชนิดแล้ว = กรองในเบราว์เซอร์ทันที · ถ้ารายการถูกตัดที่เพดาน 2,000 แถว (หรือเคยโหลดแยกชนิด) โหลดใหม่เฉพาะชนิดที่เลือก
  async function switchType(code) {
    if (code === ui.typeCode || ui.busy) return;
    ui.busy = true;
    const before = { typeCode: ui.typeCode, sort: ui.sort };
    try {
      const localFilter = ui.loadedFor === "" && ui.total <= ui.rows.length;
      ui.typeCode = code;
      ui.sort = defaultSort(code);
      if (!localFilter) await loadAssets(code);
      updateChips();
      updateTable();
      const notice = byId("itas-notice");
      if (notice) notice.textContent = truncatedNotice();
    } catch (error) {
      ui.typeCode = before.typeCode;
      ui.sort = before.sort;
      showToast(failure(error).message, "error");
    } finally {
      ui.busy = false;
    }
  }
  function toggleSort(key) {
    ui.sort = ui.sort.key === key ? { key, direction: ui.sort.direction === "ascending" ? "descending" : "ascending" } : { key, direction: "ascending" };
    updateTable();
  }

  /* ---------- หน้ารายละเอียดเครื่องคอมพิวเตอร์ ---------- */
  // แถวเครื่องคอมพิวเตอร์ (Computer/Laptop) เปิดหน้าเครื่อง (ชิ้นส่วน + ต่อพ่วง) · แถวอื่นเปิดฟอร์มแก้ไขเหมือนเดิม
  function openRow(id) {
    const row = ui.rows.find((item) => item.id === id);
    return row && model.isHostTypeCode(row.type_code) ? openHost(id) : openForm("edit", id);
  }
  const MOVE_HISTORY_CHUNK = 6; // ขอประวัติรายชิ้นทีละกลุ่ม ไม่ยิงพร้อมกันทั้งหมด
  const MOVE_HISTORY_MAX_PARTS = 100;
  function hostBodyHtml() {
    const state0 = ui.host;
    if (!state0 || state0.status === "loading") return pages.hostLoading();
    if (state0.status === "error") return pages.hostError(state0.message);
    return pages.hostBody({ host: state0.host, type: typeByCode(state0.host.type_code), parts: state0.parts, types: ui.types, moves: state0.moves, partsNotice: state0.notice, readOnly: ui.readOnly });
  }
  // วาดเฉพาะส่วนเนื้อหา (ไม่แตะช่องฟอร์มที่อาจเปิดค้างอยู่)
  function repaintHost() {
    const target = byId("itas-host-host");
    if (target) target.innerHTML = hostBodyHtml();
  }
  async function openHost(id) {
    if (ui.busy || !model.isUuid(id)) return;
    if (!(await confirmDiscard())) return;
    clearReveals();
    ui.form = null;
    ui.host = { id, status: "loading", host: null, parts: [], moves: null, notice: "", token: {} };
    const main = byId("itas-main-host");
    if (!main) return;
    main.innerHTML = pages.hostShell(hostBodyHtml());
    main.scrollIntoView?.({ block: "start" });
    await loadHost(id);
  }
  // โหลดเครื่อง + ชิ้นส่วนที่ผูกอยู่ (ถามฐานข้อมูลด้วย "ติดตั้งที่" = รหัสเครื่อง ไม่พึ่งรายการที่โหลดไว้ในตาราง) · quiet = โหลดซ้ำหลังบันทึก (คงหน้าเดิมไว้ ไม่กลับไปแสดงกำลังโหลด)
  async function loadHost(id, { quiet = false } = {}) {
    const state0 = ui.host;
    if (!state0 || state0.id !== id) return;
    const token = {};
    state0.token = token;
    if (!quiet) { state0.status = "loading"; repaintHost(); }
    const stale = () => ui?.host !== state0 || state0.token !== token;
    try {
      const host = await rpc("app_itas_get_asset", { p_id: id });
      if (stale()) return;
      if (!host || !model.isHostTypeCode(host.type_code)) throw Object.assign(new Error("ไม่พบเครื่องคอมพิวเตอร์นี้"), { code: "", message: "ไม่พบเครื่องคอมพิวเตอร์นี้" });
      const key = model.hostKeyOf(host);
      let parts = [];
      let notice = "";
      if (key) {
        const data = await rpc("app_itas_list_assets", { p_host_code: key, p_limit: model.MAX_LISTED, p_offset: 0 });
        if (stale()) return;
        const items = Array.isArray(data?.items) ? data.items : [];
        parts = items.filter((row) => !model.isHostTypeCode(row.type_code));
        const total = Number.isFinite(data?.total) ? data.total : items.length;
        if (total > items.length) notice = `มี ${total} รายการ แต่โหลดมาแสดงได้ ${items.length} รายการแรก`;
      }
      Object.assign(state0, { status: "ready", host, parts, notice, moves: null });
    } catch (error) {
      if (stale()) return;
      const info = failure(error);
      if (quiet && state0.status === "ready") { showToast(info.message, "error"); return; }
      Object.assign(state0, { status: "error", message: info.message });
    }
    repaintHost();
  }
  const refreshHost = () => (ui.host ? loadHost(ui.host.id, { quiet: true }) : undefined);
  async function backToList() {
    if (!ui.host) return;
    if (!(await confirmDiscard())) return;
    clearReveals();
    ui.form = null;
    ui.host = null;
    const main = byId("itas-main-host");
    if (main) { main.innerHTML = mainPanelHtml(); main.scrollIntoView?.({ block: "start" }); }
  }
  // ประวัติการย้ายชิ้นส่วนของเครื่องนี้: รวมจากประวัติรายชิ้นที่ติดตั้งอยู่ (ไม่มี RPC ที่ถามตามเครื่อง) ทีละกลุ่มเล็ก ๆ
  async function loadHostMoves() {
    const state0 = ui?.host;
    if (!state0 || state0.status !== "ready" || state0.moves?.status === "loading") return;
    const token = state0.token;
    const key = model.hostKeyOf(state0.host);
    const targets = state0.parts.slice(0, MOVE_HISTORY_MAX_PARTS);
    state0.moves = { status: "loading" };
    repaintHost();
    const stale = () => ui?.host !== state0 || state0.token !== token;
    try {
      const entries = [];
      for (let start = 0; start < targets.length; start += MOVE_HISTORY_CHUNK) {
        const chunk = targets.slice(start, start + MOVE_HISTORY_CHUNK);
        entries.push(...await Promise.all(chunk.map(async (asset) => {
          const data = await rpc("app_itas_asset_history", { p_id: asset.id, p_limit: 100 });
          return { asset, moves: Array.isArray(data?.moves) ? data.moves : [] };
        })));
        if (stale()) return;
      }
      state0.moves = { status: "ready", items: model.hostMoveHistory(entries, key, ui.types) };
    } catch (error) {
      if (stale()) return;
      state0.moves = { status: "error", message: failure(error).message };
    }
    repaintHost();
  }

  /* ---------- ฟอร์มเพิ่ม/แก้ ---------- */
  const formEl = () => byId("itas-form");
  function readFormValues(form, type) {
    const core = {};
    for (const item of model.coreFieldsOf(type)) core[item.key] = form.elements[item.key]?.value ?? "";
    const attrs = {};
    for (const item of model.plainFields(type)) attrs[item.key] = form.elements[`attrs.${item.key}`]?.value ?? "";
    return { core, attrs };
  }
  // มีสิ่งที่พิมพ์ค้างหรือไม่: ค่าในฟอร์มต่างจากตอนเปิด หรือมีช่องลับที่พิมพ์/สั่งลบไว้
  function isDirty() {
    const form = ui?.form && formEl();
    if (!form || !onAssetsPage()) return false;
    if (JSON.stringify(readFormValues(form, ui.form.type)) !== ui.form.initial) return true;
    if (batchLinesText(form) !== "") return true; // รายการเพิ่มหลายเครื่องที่พิมพ์ค้าง
    return hasSecretWork();
  }
  const batchLinesText = (form) => String(form?.elements?.batch_lines?.value ?? "").trim();
  // สถานะ "เพิ่มหลายเครื่อง" ของฟอร์มที่เปิดอยู่ (ยกไปให้ฟอร์มใหม่ตอนเปลี่ยนชนิด)
  const readBatchState = (form) => ({ on: Boolean(ui?.form?.batch), columns: form?.elements?.batch_columns?.value ?? "", lines: String(form?.elements?.batch_lines?.value ?? "") });
  // ช่องลับที่ผู้ใช้พิมพ์ค้างหรือสั่งลบไว้ (ล็อกตู้เซฟแล้วส่วนนี้ถูกล้าง)
  function hasSecretWork() {
    const form = ui?.form && formEl();
    if (!form) return false;
    return [...form.querySelectorAll("[data-secret]")].some((row) => row.dataset.clear === "1" || (row.querySelector("[data-secret-input]")?.value ?? "") !== "");
  }
  function unsavedCount() {
    if (!ui?.form) return 0;
    if (location.hash !== pageHash || !onAssetsPage()) { ui.form = null; return 0; }
    return isDirty() ? 1 : 0;
  }
  /* ---------- จำค่าล่าสุดต่อชนิด ---------- */
  // เก็บในเครื่องผู้ใช้ ต่อบัญชีต่อโหมด (จริง/ทดสอบ) · เฉพาะ ยี่ห้อ/รุ่น + สถานที่ ของรายการที่เพิ่งเพิ่ม + ชนิดล่าสุด (model.REMEMBER_KEYS) · ห้ามเก็บช่องลับเด็ดขาด
  // ที่เก็บใช้ไม่ได้/เต็ม/ยังไม่ล็อกอิน = ข้ามเงียบ ๆ (ฟีเจอร์นี้แค่ช่วยกรอก ไม่กระทบการบันทึก)
  const memoryKey = () => (state.session?.user?.id ? `mnp.itas.last.v1:${state.session.user.id}:${isSandbox() ? "test" : "real"}` : "");
  function readMemory() {
    try {
      const key = memoryKey();
      return model.parseMemory(key ? window.localStorage?.getItem(key) : "");
    } catch {
      return model.parseMemory("");
    }
  }
  function writeMemory(memory) {
    try {
      const key = memoryKey();
      if (key) window.localStorage?.setItem(key, model.serializeMemory(memory));
    } catch {
      // ไม่มีที่เก็บหรือเต็ม: ข้าม
    }
  }
  // ฟอร์มเพิ่มใหม่ของชนิดนี้ พร้อมค่าที่จำไว้ (ยี่ห้อ/รุ่น สถานที่) · applied = ช่องที่เติมให้ (ไว้แสดงข้อความ + ปุ่มล้าง)
  const freshAddValues = (type) => model.applyRemembered(type, model.emptyFormValues(type), readMemory());
  // ชนิดตั้งต้นของฟอร์มเพิ่ม: ชนิดที่กรองอยู่ (ถ้าเปิดใช้งาน) → ชนิดที่เพิ่มล่าสุด → ชนิดแรกที่มีของ (ไม่มีก็ชนิดเปิดใช้งานชนิดแรก)
  function defaultAddType() {
    const active = ui.types.filter((type) => type.is_active !== false);
    const filtered = currentType();
    if (filtered && filtered.is_active !== false) return filtered;
    const last = active.find((type) => type.code === readMemory().lastType);
    return last ?? active.find((type) => Number(type.asset_count) > 0) ?? active[0] ?? null;
  }
  // ล้างค่าที่ระบบเติมให้: เฉพาะช่องที่ยังเป็นค่านั้นอยู่ (ที่ผู้ใช้พิมพ์ทับไว้แล้วไม่แตะ) + ลืมค่าที่จำของชนิดนี้
  function clearRemembered() {
    const state0 = ui?.form;
    const form = formEl();
    if (!state0 || state0.mode !== "add" || !form) return;
    const wasDirty = isDirty();
    for (const item of state0.remembered ?? []) { const input = form.elements?.[item.key]; if (input && input.value === item.value) input.value = ""; }
    writeMemory(model.forgetType(readMemory(), state0.type.code));
    state0.remembered = [];
    byId("itas-remembered")?.remove?.();
    if (!wasDirty) state0.initial = JSON.stringify(readFormValues(form, state0.type)); // ที่ล้างไปไม่นับเป็น "พิมพ์ค้าง"
  }
  async function openForm(mode, id = null) {
    if (ui.busy || (mode === "add" && (!canAddAny() || ui.readOnly))) return; // ดูอย่างเดียว: เปิดได้เฉพาะฟอร์มดูรายละเอียด (mode edit)
    if (!(await confirmDiscard())) return;
    if (mode === "edit") {
      let original;
      try {
        original = await rpc("app_itas_get_asset", { p_id: id }); // โหลดแถวล่าสุด (updated_at ใช้กันแก้ชนกัน)
      } catch (error) {
        showToast(failure(error).message, "error");
        return;
      }
      const type = typeByCode(original?.type_code); // ชนิดมาจากตัวอุปกรณ์เอง (มุมมอง "ทั้งหมด" ไม่มีชนิดที่เลือก)
      if (!type) { showToast("ไม่พบชนิดของอุปกรณ์นี้ กรุณาโหลดหน้าใหม่", "error"); return; }
      mountForm("edit", type, original, model.formValuesFromAsset(original, type), { hostLink: hostLinkFor(original) });
      return;
    }
    const type = defaultAddType();
    if (!type) return;
    const { values, applied } = freshAddValues(type);
    mountForm("add", type, null, values, { remembered: applied });
  }
  // เปลี่ยนชนิดในฟอร์มเพิ่ม: วาดช่องใหม่ตามชนิด ยกค่าที่พิมพ์แล้วที่ชื่อช่องตรงกันไปให้ (ช่องลับล้าง ต้องถามก่อนถ้าพิมพ์ค้างอยู่) · uuid ร่างเดิมคงไว้
  async function changeFormType(select) {
    const state0 = ui?.form;
    if (!state0 || state0.mode !== "add") return;
    const next = typeByCode(select.value);
    if (!next || next.code === state0.type.code) return;
    if (hasSecretWork() && !(await confirmDialog({ title: "เปลี่ยนชนิดอุปกรณ์?", message: "ช่องลับที่พิมพ์ไว้จะถูกล้าง (ช่องอื่นที่ชื่อตรงกันยังอยู่)", confirmLabel: "เปลี่ยนชนิด", cancelLabel: "อยู่ต่อ", danger: true }))) {
      select.value = state0.type.code;
      return;
    }
    // ยกเฉพาะที่ผู้ใช้พิมพ์เอง (ค่าที่ระบบเติมให้จากชนิดเดิมไม่ยกไป) · ชนิดใหม่เติมค่าที่จำของมันเองให้ ยกเว้นช่องที่ผู้ใช้พิมพ์ทับ
    const typed = model.typedSince(readFormValues(formEl(), state0.type), JSON.parse(state0.initial));
    const { values, applied } = freshAddValues(next);
    // ช่องที่ผู้ใช้แตะแล้ว (key อยู่ใน typed.core) ไม่เติมค่าที่จำไว้ให้ รวมถึงช่องที่ผู้ใช้ล้างเองเป็นค่าว่าง (ต้องคงว่าง) ไม่ใช่แค่ช่องที่มีค่า
    const touched = (key) => Object.prototype.hasOwnProperty.call(typed.core, key);
    for (const item of applied) if (touched(item.key)) values.core[item.key] = "";
    const shown = applied.filter((item) => !touched(item.key));
    mountForm("add", next, null, values, { carry: typed, draftId: state0.draftId, remembered: shown, batch: readBatchState(formEl()) });
  }
  // ติ๊ก/เลิกติ๊ก "เพิ่มหลายเครื่องรุ่นเดียวกัน": เปิดกล่องรายการ ซ่อนช่องลับ (โหมดนี้ไม่รองรับช่องลับ · ช่องลับที่พิมพ์ไว้ต้องยืนยันก่อนล้าง)
  async function toggleBatch(box) {
    const state0 = ui?.form;
    if (!state0 || state0.mode !== "add") return;
    const on = Boolean(box.checked);
    if (on && hasSecretWork()) {
      if (!(await confirmDialog({ title: "เพิ่มหลายเครื่อง?", message: "โหมดนี้ไม่รองรับช่องลับ ช่องลับที่พิมพ์ไว้จะถูกล้าง", confirmLabel: "ล้างช่องลับและต่อไป", cancelLabel: "อยู่ต่อ", danger: true }))) { box.checked = false; return; }
      clearSecretInputs(formEl());
    }
    state0.batch = on;
    const panel = byId("itas-batch-panel");
    if (panel) panel.hidden = !on;
    const secrets = byId("itas-secrets-host");
    if (secrets) secrets.hidden = on;
  }
  // เปลี่ยนรูปแบบบรรทัด: ตัวอย่างในกล่อง (placeholder) เปลี่ยนตาม
  function changeBatchColumns(select) {
    const state0 = ui?.form;
    const box = formEl()?.elements?.batch_lines;
    if (!state0 || !box) return;
    box.placeholder = model.batchOptionOf(state0.type, select.value).example;
  }
  // คัดลอกเป็นเครื่องใหม่: เปิดฟอร์มเพิ่มชนิดเดียวกัน เติมช่องไม่ลับจากรายการที่บันทึกไว้ (ไม่ใช่ที่แก้ค้างอยู่) · เลขทะเบียน/รหัส/Serial เว้นว่าง · ช่องลับไม่คัดลอก
  async function copyAsset() {
    const state0 = ui?.form;
    if (!state0 || state0.mode !== "edit" || !state0.original || ui.busy) return;
    if (!(await confirmDiscard())) return; // ถ้าแก้ค้างอยู่ การคัดลอกใช้ค่าที่บันทึกไว้ ไม่ใช่ที่พิมพ์ค้าง จึงถามก่อนทิ้ง
    const { original, type } = state0;
    const { values, skipped } = model.copyValuesFromAsset(original, type);
    const source = original.reg_no || original.device_code || original.name || "อุปกรณ์เดิม";
    const blanked = skipped.length ? `${skipped.join(", ")} เว้นว่างไว้ให้กรอกใหม่ (ต้องไม่ซ้ำกับเครื่องอื่น)` : "ตรวจเลขทะเบียน/รหัส/Serial ของเครื่องใหม่ให้ครบ (ต้องไม่ซ้ำกับเครื่องอื่น)";
    mountForm("add", type, null, values, { notice: `คัดลอกจาก ${source}: ${blanked} · ช่องลับ (รหัสผ่าน/License/IP) ไม่ถูกคัดลอก`, openMore: model.extraFieldsHaveValues(type, values) });
  }
  // วางค่าที่ยกมาลงช่องของฟอร์มที่เพิ่งวาด (หลังเก็บค่าตั้งต้นไว้เทียบแล้ว ค่าเหล่านี้จึงนับเป็น "พิมพ์ค้าง")
  function applyValues(form, type, values) {
    for (const [key, value] of Object.entries(values.core ?? {})) if (form.elements?.[key]) form.elements[key].value = value;
    for (const [key, value] of Object.entries(values.attrs ?? {})) if (form.elements?.[`attrs.${key}`]) form.elements[`attrs.${key}`].value = value;
  }
  // ชิ้นส่วน/ต่อพ่วงที่ติดตั้งกับเครื่องคอมที่อยู่ในรายการที่โหลดไว้ → ลิงก์ไปหน้าเครื่อง (ไม่พบ = ไม่แสดง)
  function hostLinkFor(asset) {
    const hostRow = model.buildHostIndex(ui.rows).hostOf(asset);
    if (!hostRow) return null;
    return { id: hostRow.id, label: [model.labelOfAsset(hostRow), hostRow.name].filter(Boolean).join(" · ") };
  }
  function mountForm(mode, type, original, values, { carry = null, draftId: keepDraftId = null, openMore = null, notice = "", remembered = [], batch = null, hostLink = null } = {}) {
    const host = byId("itas-form-area");
    if (!host) return;
    clearReveals();
    // สร้างใหม่: uuid สร้างที่หน้าเว็บ (เป็น AAD ของช่องลับ) · คงเดิมตลอดที่ฟอร์มเปิดอยู่ เพื่อลองบันทึกซ้ำหลังเน็ตหลุดได้ปลอดภัย · เบราว์เซอร์ที่ไม่มี randomUUID สร้างเองจาก getRandomValues
    let draftId = original?.id;
    if (mode === "add") {
      try {
        draftId = keepDraftId ?? vaultApi.newUuid(window.crypto);
      } catch (error) {
        showToast(failure(error).message, "error");
        return;
      }
    }
    // batch = เพิ่มหลายเครื่องอยู่หรือไม่ · batchIds = รายการ (ข้อความบรรทัด) → uuid ที่ใช้ไปแล้ว ลองซ้ำหลังเน็ตหลุดจะไม่เพิ่มซ้ำ
    ui.form = { mode, type, original, draftId, initial: "", submitting: false, remembered, batch: mode === "add" && Boolean(batch?.on), batchIds: new Map() };
    // "รายละเอียดเพิ่มเติม" เปิดให้เองเมื่อมีค่าอยู่ในช่องที่พับไว้ (แก้ไขอุปกรณ์ที่กรอกไว้แล้ว · ค่าที่ยกมาตอนเปลี่ยนชนิด) · เพิ่มใหม่เริ่มแบบพับ
    const extrasFilled = model.extraFieldsHaveValues(type, carry ? model.carryOver(type, carry) : mode === "edit" ? values : null);
    host.innerHTML = pages.assetForm({ mode, type, values, asset: original, vaultStatus: vault.status(), types: mode === "add" ? ui.types : null, openMore: openMore ?? extrasFilled, notice, remembered, batch, hostLink, suggestions: model.suggestionsFor(ui.rows, type), readOnly: ui.readOnly && mode === "edit" });
    hardenSecretInputs(host);
    const form = formEl();
    ui.form.initial = JSON.stringify(readFormValues(form, type));
    if (carry) {
      applyValues(form, type, model.carryOver(type, carry));
      form?.querySelector?.("#itas-f-type_code")?.focus?.(); // เปลี่ยนชนิดในฟอร์มที่เปิดอยู่: ไม่เลื่อนหน้า โฟกัสกลับที่ตัวเลือกชนิด
      return;
    }
    host.scrollIntoView?.({ block: "start" });
    form?.querySelector("input, select, textarea")?.focus();
  }
  function closeForm({ force = false } = {}) {
    if (!force && isDirty()) { confirmDiscard().then((ok) => { if (ok) closeForm({ force: true }); }); return; }
    clearReveals();
    const host = byId("itas-form-area");
    if (host) host.innerHTML = ""; // ทิ้งช่องที่ถอดแล้วและช่องรหัสออกจากหน้า
    if (ui) ui.form = null;
  }
  // วาดส่วนช่องลับใหม่ตามสถานะตู้เซฟ (ล็อก = ค่าและช่องกรอกลับหายไปจากหน้าทันที)
  function refreshSecrets() {
    const host = byId("itas-secrets-host");
    if (!host || !ui?.form) return;
    clearReveals();
    host.innerHTML = pages.secretsSection({ fields: model.secretFields(ui.form.type), asset: ui.form.original, vaultStatus: vault.status() });
    hardenSecretInputs(host);
  }
  function clearReveals() {
    for (const timer of revealTimers.values()) clearTimeout(timer);
    revealTimers.clear();
    document.querySelectorAll("[data-secret-shown]").forEach((node) => { node.textContent = node.closest("[data-has-value]")?.dataset.hasValue === "1" ? pages.MASK : "—"; });
  }
  function hideReveal(row) {
    const key = row.dataset.secret;
    clearTimeout(revealTimers.get(key));
    revealTimers.delete(key);
    const shown = row.querySelector("[data-secret-shown]");
    if (shown) shown.textContent = pages.MASK;
    const button = row.querySelector('[data-secret-act="show"]');
    if (button) button.textContent = "แสดง";
  }
  // ปุ่มของช่องลับ: แสดง (ถอดเฉพาะเมื่อกด ซ่อนคืนเองใน 30 วินาที) · ตั้งค่าใหม่ · ลบค่า (กดซ้ำเพื่อยกเลิก)
  async function secretAction(button) {
    const row = button.closest("[data-secret]");
    const form = ui?.form;
    if (!row || !form) return;
    const key = row.dataset.secret;
    const act = button.dataset.secretAct;
    const input = row.querySelector("[data-secret-input]");
    const note = row.querySelector("[data-secret-note]");
    if (act === "show") {
      if (revealTimers.has(key)) { hideReveal(row); return; }
      const shown = row.querySelector("[data-secret-shown]");
      try {
        shown.textContent = await vault.decryptField(form.original.id, key, form.original.secrets?.[key]); // textContent: ค่าที่ถอดแล้วไม่ผ่าน innerHTML
        button.textContent = "ซ่อน";
        revealTimers.set(key, setTimeout(() => hideReveal(row), REVEAL_MS));
      } catch (error) {
        shown.textContent = error?.reason === "LOCKED" ? "ตู้เซฟถูกล็อก" : "ถอดรหัสไม่ได้"; // ถอดช่องเดียวไม่ได้ต้องไม่พังทั้งหน้า
      }
    } else if (act === "edit") {
      hideReveal(row);
      row.dataset.clear = "";
      input.hidden = false;
      input.value = "";
      input.focus();
      if (note) note.textContent = "พิมพ์ค่าใหม่ แล้วกดบันทึก (เว้นว่างไว้ = ไม่เปลี่ยน)";
    } else if (act === "clear") {
      const clearing = row.dataset.clear !== "1";
      row.dataset.clear = clearing ? "1" : "";
      hideReveal(row);
      input.value = "";
      input.hidden = true;
      button.textContent = clearing ? "ยกเลิกการลบ" : "ลบค่า";
      if (note) note.textContent = clearing ? "จะลบค่านี้เมื่อกดบันทึก" : "มีค่าอยู่";
    }
  }

  // อ่านช่องลับที่ผู้ใช้แก้ แล้วเข้ารหัสทีละช่อง (ตู้เซฟล็อก = ไม่มีช่องกรอกให้แก้อยู่แล้ว จึงไม่ส่ง key ลับไปเลย)
  async function collectSecrets(form, formState) {
    const envelopes = {};
    for (const row of form.querySelectorAll("[data-secret]")) {
      const key = row.dataset.secret;
      const input = row.querySelector("[data-secret-input]");
      if (row.dataset.clear === "1") { envelopes[key] = null; continue; }
      if (input && !input.hidden && input.value.trim()) envelopes[key] = await vault.encryptField(formState.draftId, key, input.value);
    }
    return envelopes;
  }
  const clearSecretInputs = (form) => form.querySelectorAll("[data-secret-input]").forEach((input) => { input.value = ""; });
  function formMessage(message, { reload = false } = {}) {
    const target = byId("itas-form-message");
    if (!target) return;
    target.innerHTML = pages.messageBox(message, { reload });
    // ปุ่มบันทึกอยู่ที่หัวฟอร์มแบบติดขอบบน: ผู้ใช้อาจเลื่อนลงไปไกลจากกล่องข้อความ → เลื่อนให้เห็น + แจ้งซ้ำเป็น toast กันพลาด
    target.scrollIntoView?.({ block: "nearest" });
    showToast(message, "error");
  }
  async function submitAsset(form) {
    const state0 = ui?.form;
    if (!state0 || state0.submitting || ui.readOnly) return;
    const { type, original } = state0;
    window.MNP_FORM_STEPS?.clearFieldErrors?.(form);
    byId("itas-form-message").innerHTML = "";
    if (state0.mode === "add" && state0.batch) return submitBatch(form, state0);
    const values = readFormValues(form, type);
    const errors = model.validateAsset({ type, values });
    if (errors.length) {
      // ช่องที่ผิดอยู่ในส่วนที่พับ: เปิด "รายละเอียดเพิ่มเติม" ก่อน ไม่งั้นกรอบแดงกับโฟกัสไปอยู่ในที่ที่มองไม่เห็น
      if (model.errorsInExtraFields(type, errors)) { const more = form.querySelector?.("#itas-more"); if (more) more.open = true; }
      const focus = window.MNP_FORM_STEPS?.showFieldErrors?.(form, errors.map((item) => ({ name: item.field, message: item.message })));
      focus?.focus?.();
      return;
    }
    state0.submitting = true;
    setFormBusy(form, true);
    try {
      const secretEnvelopes = await collectSecrets(form, state0);
      const payload = model.buildSavePayload({ type, original, values, secretEnvelopes, assetId: state0.draftId });
      if (original && model.payloadIsEmpty(payload)) { showToast("ไม่มีการเปลี่ยนแปลง"); setFormBusy(form, false); state0.submitting = false; return; }
      let result;
      try {
        result = await rpc("app_itas_save_asset", payload);
      } catch (error) {
        // ลองบันทึกซ้ำหลังเน็ตหลุด แต่ครั้งแรกสำเร็จไปแล้ว → โหลดแถวมาแสดงว่าบันทึกแล้ว (สัญญาข้อ retry)
        if (!original && model.isAlreadyExists(error)) result = { asset: await rpc("app_itas_get_asset", { p_id: state0.draftId }), created: true, changed: true };
        else throw error;
      }
      clearSecretInputs(form);
      if (!original) writeMemory(model.rememberAdded(readMemory(), type.code, values)); // จำ ยี่ห้อ/รุ่น + สถานที่ ไว้เติมให้ครั้งหน้า (ไม่มีช่องลับ)
      showToast(result?.created ? "เพิ่มอุปกรณ์แล้ว" : result?.changed === false ? "ไม่มีการเปลี่ยนแปลง" : "บันทึกแล้ว");
      closeForm({ force: true });
      await refreshData();
    } catch (error) {
      setFormBusy(form, false);
      state0.submitting = false;
      const info = failure(error, { write: true });
      formMessage(info.message, { reload: info.kind === "conflict" });
    }
  }
  // เพิ่มหลายเครื่องรุ่นเดียวกัน (เฉพาะช่องไม่ลับ): ตรวจทั้งชุดก่อน (ผิดข้อเดียว = ไม่ส่งอะไรเลย) → ถามยืนยันจำนวน → บันทึกทีละเครื่องต่อกัน
  // เครื่องที่ไม่สำเร็จคงไว้ในกล่องรายการ (ที่สำเร็จแล้วถูกเอาออก) แก้แล้วกดซ้ำได้ · ส่งแล้วไม่แน่ใจผล (เน็ตหลุด) ใช้ uuid เดิมของบรรทัดนั้นเสมอ ลองซ้ำไม่เพิ่มซ้ำ
  // เซสชันหมด/ไม่มีสิทธิ์/เน็ตหลุด = หยุดทันที ไม่ยิงบรรทัดที่เหลือต่อ (บรรทัดที่เหลือคงไว้ในกล่อง)
  const STOP_KINDS = new Set(["session", "missing", "access", "unknown"]);
  async function submitBatch(form, state0) {
    const { type } = state0;
    const resultHost = byId("itas-batch-result");
    if (resultHost) resultHost.innerHTML = "";
    const base = readFormValues(form, type);
    const plan = model.buildBatchPlan({ type, base, columns: form.elements?.batch_columns?.value, text: form.elements?.batch_lines?.value });
    if (!plan.ok) {
      if (resultHost && plan.lineErrors.length) resultHost.innerHTML = pages.batchProblems(plan.lineErrors);
      if (plan.fieldErrors.length) {
        if (model.errorsInExtraFields(type, plan.fieldErrors)) { const more = form.querySelector?.("#itas-more"); if (more) more.open = true; }
        const focus = window.MNP_FORM_STEPS?.showFieldErrors?.(form, plan.fieldErrors.map((item) => ({ name: item.field, message: item.message })));
        focus?.focus?.();
      }
      return;
    }
    const count = plan.items.length;
    if (!(await confirmDialog({ title: `เพิ่มอุปกรณ์ ${count} รายการ?`, message: `ชนิด ${type.name} · ${count} เครื่อง ใช้ข้อมูลช่องอื่นร่วมกัน ต่างกันที่ ${plan.option.label} · ถ้าบางรายการไม่สำเร็จ ที่เหลือจะถูกเก็บไว้ในกล่องรายการ`, confirmLabel: `เพิ่ม ${count} รายการ`, cancelLabel: "กลับไปแก้" }))) return;
    state0.submitting = true;
    setFormBusy(form, true);
    try {
      await sendBatch(form, state0, plan, base);
    } finally {
      // ไม่ว่าจบแบบไหน (รวมถึงมี exception) ต้องปลดสถานะกำลังส่งเสมอ ไม่งั้นฟอร์มกดส่งซ้ำไม่ได้อีก
      state0.submitting = false;
      if (ui?.form === state0) setFormBusy(form, false);
    }
  }
  async function sendBatch(form, state0, plan, base) {
    const { type } = state0;
    const context0 = contextKey();
    // ผู้ใช้ออกจากหน้า/ปิดหรือเปิดฟอร์มอื่น/สลับโหมดจริง-ทดสอบ/สลับผู้ใช้ระหว่างส่ง = หยุดทันที ไม่ส่งบรรทัดที่เหลือต่อโดยไม่มีผลให้เห็น
    const stillHere = () => ui?.form === state0 && contextKey() === context0;
    const done = [];
    const failed = [];
    const notTried = [];
    let stopped = false;
    for (const item of plan.items) {
      if (!stopped && !stillHere()) stopped = true;
      if (stopped) { notTried.push(item); continue; }
      let id = state0.batchIds.get(item.raw);
      if (!id) {
        try { id = vaultApi.newUuid(window.crypto); } catch (error) { failed.push({ item, message: failure(error).message }); stopped = true; continue; }
        state0.batchIds.set(item.raw, id);
      }
      try {
        await rpc("app_itas_save_asset", model.buildSavePayload({ type, values: item.values, assetId: id }));
        done.push(item);
      } catch (error) {
        if (model.isAlreadyExists(error)) { done.push(item); continue; } // ครั้งก่อนบันทึกไปแล้ว (ผลไม่แน่ชัด) = นับว่าสำเร็จ
        const info = failure(error, { write: true });
        failed.push({ item, message: info.message });
        if (STOP_KINDS.has(info.kind)) stopped = true;
      }
    }
    if (contextKey() !== context0) return; // สลับผู้ใช้/โหมดไปแล้ว: ไม่เขียนความจำหรือโหลดรายการของบริบทอื่น (เครื่องที่เพิ่มไปแล้วอยู่ในฐานข้อมูลแล้ว)
    if (done.length) writeMemory(model.rememberAdded(readMemory(), type.code, base));
    if (done.length) { try { await refreshData(); } catch { /* รายการในตารางจะอัปเดตเมื่อโหลดหน้าใหม่ · เครื่องที่เพิ่มไปแล้วไม่ได้หาย */ } }
    if (!stillHere()) return; // ผู้ใช้ออกจากหน้า/เปิดฟอร์มอื่นระหว่างรอ: ไม่วาดทับ
    if (!failed.length && !notTried.length) {
      showToast(`เพิ่มอุปกรณ์ ${done.length} รายการแล้ว`);
      closeForm({ force: true });
      return;
    }
    // เหลือรายการที่ยังไม่สำเร็จ: เก็บเฉพาะบรรทัดเหล่านั้นไว้ในกล่อง (เรียงตามบรรทัดเดิม) พร้อมแสดงสาเหตุรายบรรทัด
    const remaining = [...failed.map((entry) => entry.item), ...notTried].sort((a, b) => a.line - b.line);
    if (form.elements?.batch_lines) form.elements.batch_lines.value = remaining.map((item) => item.raw).join("\n");
    const target = byId("itas-batch-result");
    if (target) target.innerHTML = pages.batchResult({ added: done.length, failed: failed.map((entry) => ({ line: entry.item.line, label: entry.item.label, message: entry.message })), notTried: notTried.map((item) => ({ line: item.line, label: item.label })) });
    if (done.length) showToast(`เพิ่มอุปกรณ์แล้ว ${done.length} รายการ · ยังไม่สำเร็จ ${failed.length + notTried.length} รายการ`, "error");
  }
  // แก้ชนกัน: ผู้ใช้เลือกโหลดข้อมูลล่าสุดเอง (ทิ้งสิ่งที่พิมพ์ หลังถามก่อน) ไม่ทิ้งเงียบ ๆ
  async function reloadAfterConflict() {
    const state0 = ui?.form;
    if (!state0?.original) return;
    if (!(await confirmDialog({ title: "โหลดข้อมูลล่าสุด?", message: "ข้อมูลที่คุณพิมพ์ไว้ในฟอร์มนี้จะหาย แล้วแสดงข้อมูลล่าสุดที่คนอื่นบันทึกไว้", confirmLabel: "โหลดข้อมูลล่าสุด", cancelLabel: "อยู่ต่อ", danger: true }))) return;
    try {
      const fresh = await rpc("app_itas_get_asset", { p_id: state0.original.id });
      mountForm("edit", state0.type, fresh, model.formValuesFromAsset(fresh, state0.type), { hostLink: hostLinkFor(fresh) });
      await refreshData();
    } catch (error) {
      formMessage(failure(error).message);
    }
  }
  async function loadHistory() {
    const host = byId("itas-history");
    const state0 = ui?.form;
    if (!host || !state0?.original) return;
    try {
      const data = await rpc("app_itas_asset_history", { p_id: state0.original.id, p_limit: 200 });
      host.innerHTML = pages.historyPanel(model.historyView(data, state0.type));
    } catch (error) {
      host.textContent = failure(error).message;
    }
  }

  /* ---------- ล้างข้อมูลทดสอบ ---------- */
  async function purge(button) {
    if (!(await confirmDialog({ title: `${PURGE_TEXT}?`, message: "ล้างเฉพาะอุปกรณ์ ประวัติ และตู้เซฟทดสอบ (ตู้เซฟทดสอบต้องตั้งใหม่) ข้อมูลจริงไม่ถูกแตะ", confirmLabel: PURGE_TEXT, danger: true }))) return;
    setButtonBusy(button, true);
    try {
      const data = await rpc("app_sandbox_purge_itas");
      vault.lock("reset"); // ตู้เซฟทดสอบถูกลบแล้ว: ล็อกและให้อ่านสถานะใหม่
      resetUi();
      showToast(model.purgeSummary({ deleted: Number(data?.deleted ?? 0) }).message);
      await renderRoute();
    } catch (error) {
      setButtonBusy(button, false);
      showToast(failure(error, { write: true }).message, "error");
    }
  }

  // isVaultUnlocked: ตู้เซฟปลดล็อกอยู่หรือไม่ — app.js ใช้ตัดสินว่าอย่ารีโหลดเงียบเพื่ออัปเดต (รีโหลด = ล็อกตู้เซฟกลางคัน)
  const isVaultUnlocked = () => vault.status() === "unlocked";
  // isReadOnly: ผู้ใช้ปัจจุบันเข้าได้แบบดูอย่างเดียว (ผู้จัดการทั่วไป) · โมดูล itua ใช้ผลชุดเดียวกัน · ผลหมดอายุ/ยังไม่ตรวจ = false
  const isReadOnly = () => accessFresh()?.readOnly === true;
  const api = Object.freeze({ render, resolveAccess, hasAccess, accessStatus, isReadOnly, unsavedCount, isVaultUnlocked, version: model.MODULE_VERSION, inDevelopment: model.IN_DEVELOPMENT });
  window.MNP_ITAS = api;
  // ประกาศตัวเองให้การ์ดในเมนู "ระบบสำนักงาน" (วิธีเพิ่มโมดูลใหม่ดูที่หัวไฟล์ modules/office-sections.js) key = รหัสโมดูลของการ์ด · ไม่มีตัวเลขงานค้าง
  (window.MNP_OFFICE_CARDS ??= {})[model.ASSET_CODE] = { version: model.MODULE_VERSION, inDevelopment: model.IN_DEVELOPMENT };
})();
