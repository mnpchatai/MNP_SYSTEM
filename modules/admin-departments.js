// จัดการแผนก (แท็บ "แผนก" ในหน้าผู้ดูแลระบบ #/admin?tab=departments): เพิ่ม / แก้ไข / ปิด-เปิดใช้งาน / ลบ
// ฐานข้อมูล: RPC app_admin_list_departments / app_admin_save_department / app_admin_set_department_active /
// app_admin_delete_department (migration 20270121010000) — สิทธิ์และกฎ "แก้ชื่อย่อ/ปิด/ลบได้ไหม" ตัดสินที่ฐานข้อมูลทั้งหมด
// ฝั่งหน้าเว็บแค่แสดงธง can_* + เหตุผลภาษาไทยที่ฐานข้อมูลส่งมา และกรอกฟอร์มให้ถูกรูปแบบก่อนส่ง (UX ล้วน)
// RPC ยังไม่มีบนฐานข้อมูล (migration ยังไม่ apply) = ซ่อนส่วนนี้เงียบ ๆ ผ่าน isUnavailable()
// app.js เรียก mount(ที่วาง, ctx) ตัวเดียว: ctx = { sb, showToast, confirmDialog, friendlyError, onChanged }
// (ทดสอบใน scripts/tests/admin-departments.test.mjs)
(function (root) {
  "use strict";

  // 2–6 ตัว A-Z/0-9 ขึ้นต้นด้วยตัวอักษร (ตรงกับ app_admin_save_department)
  const CODE_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;
  const NAME_MAX = 120;
  // PostgREST: ไม่พบฟังก์ชันใน schema cache / Postgres: undefined_function
  const RPC_MISSING_CODES = new Set(["PGRST202", "42883"]);
  const THAI_PATTERN = /[฀-๿]/;

  let unavailable = false;

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
  ));

  const normalizeCode = (value) => String(value ?? "").trim().toUpperCase();

  // ข้อความผิดพลาดสำหรับช่องกรอก (ไทย) หรือ null ถ้าผ่าน
  function validateInput({ code, nameTh, nameEn }) {
    if (!CODE_PATTERN.test(normalizeCode(code))) {
      return "ชื่อย่อแผนกต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์ใหญ่หรือตัวเลข 2–6 ตัว และขึ้นต้นด้วยตัวอักษร";
    }
    const thai = String(nameTh ?? "").trim();
    if (thai.length < 1 || thai.length > NAME_MAX) return `ชื่อแผนก (ไทย) ต้องมี 1–${NAME_MAX} ตัวอักษร`;
    if (String(nameEn ?? "").trim().length > NAME_MAX) return `ชื่อแผนก (อังกฤษ) ต้องไม่เกิน ${NAME_MAX} ตัวอักษร`;
    return null;
  }

  const isRpcMissing = (error) => Boolean(error) && RPC_MISSING_CODES.has(String(error.code ?? ""));

  // ข้อความภาษาไทยจากฐานข้อมูล (เหตุผลที่ลบ/ปิดไม่ได้ ชื่อย่อซ้ำ ฯลฯ) แสดงตามที่ได้รับ ไม่ส่งเข้า log ข้อผิดพลาดเพราะเป็นกติกา ไม่ใช่บั๊ก
  // ข้อความอื่น (AUTH_REQUIRED, NOT_AUTHORIZED, เครือข่าย) ให้ friendlyError ของแอปแปลง
  function errorText(error, friendlyError) {
    const message = String(error?.message ?? "");
    if (THAI_PATTERN.test(message)) return message;
    return typeof friendlyError === "function" ? friendlyError(error) : "เกิดข้อผิดพลาด ลองอีกครั้ง";
  }

  const norm = (value) => String(value ?? "").toLocaleLowerCase("th");

  // ค้นหาจากชื่อย่อ/ชื่อไทย/ชื่ออังกฤษ + กรองสถานะ ("all" | "active" | "inactive")
  function filterRows(rows, { query = "", status = "all" } = {}) {
    const needle = norm(query).trim();
    return (rows ?? []).filter((row) => {
      if (status === "active" && !row.is_active) return false;
      if (status === "inactive" && row.is_active) return false;
      if (!needle) return true;
      return [row.code, row.name_th, row.name_en].some((text) => norm(text).includes(needle));
    });
  }

  function rowHtml(row) {
    const id = escapeHtml(row.id);
    const actions = [
      `<button class="btn secondary small" type="button" data-dept-edit="${id}">แก้ไข</button>`,
      row.is_active
        ? `<button class="btn secondary small" type="button" data-dept-deactivate="${id}">ปิดใช้งาน</button>`
        : `<button class="btn secondary small" type="button" data-dept-activate="${id}">เปิดใช้งาน</button>`,
      row.can_delete ? `<button class="btn danger small" type="button" data-dept-delete="${id}">ลบ</button>` : "",
    ].filter(Boolean).join(" ");
    return `<tr${row.is_active ? "" : ' class="muted"'}>
      <td><span class="request-no">${escapeHtml(row.code)}</span></td>
      <td>${escapeHtml(row.name_th)}</td>
      <td>${escapeHtml(row.name_en)}</td>
      <td class="center">${Number(row.active_employee_count ?? 0)}</td>
      <td>${row.is_active ? '<span class="badge approved">ใช้งาน</span>' : '<span class="badge rejected">ปิดใช้งาน</span>'}</td>
      <td class="center">${row.is_repair_site ? "ใช่" : "—"}</td>
      <td>${actions}</td>
    </tr>`;
  }

  function tableRowsHtml(rows) {
    return rows.length
      ? rows.map(rowHtml).join("")
      : '<tr><td colspan="7" class="muted small">ไม่พบแผนกที่ตรงกับที่ค้นหา</td></tr>';
  }

  // ฟอร์มเพิ่ม (row = null) หรือแก้ไข (row = แถวจากรายการ) · ช่องชื่อย่อล็อกพร้อมเหตุผลเมื่อฐานข้อมูลบอกว่าแก้ไม่ได้
  function formHtml(row) {
    const editing = Boolean(row);
    const locked = editing && !row.can_change_code;
    return `<section class="card" id="dept-form-card">
      <div class="card-head"><div><h2>${editing ? `แก้ไขแผนก ${escapeHtml(row.code)}` : "เพิ่มแผนกใหม่"}</h2></div>
        <button class="btn secondary small" type="button" data-dept-cancel>ปิด</button></div>
      <form id="dept-form" novalidate>
        <div class="field-row">
          <div class="field"><label for="dept-code">ชื่อย่อ (2–6 ตัว A–Z หรือตัวเลข) <span class="field-required">(จำเป็น)</span></label>
            <input class="input" id="dept-code" name="code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="เช่น HR" value="${escapeHtml(row?.code ?? "")}"${locked ? " disabled" : ""}>
            ${locked ? `<small>${escapeHtml(row.code_locked_reason ?? "แก้ชื่อย่อไม่ได้")}</small>` : "<small>ใช้เป็นตัวนำหน้า ID/เลขที่เอกสารบางประเภท ตั้งแล้วแก้ได้เฉพาะตอนที่ยังไม่มีข้อมูลใดใช้แผนกนี้</small>"}</div>
          <div class="field"><label for="dept-name-th">ชื่อแผนก (ไทย) <span class="field-required">(จำเป็น)</span></label>
            <input class="input" id="dept-name-th" name="name_th" maxlength="${NAME_MAX}" autocomplete="off" value="${escapeHtml(row?.name_th ?? "")}"></div>
        </div>
        <div class="field"><label for="dept-name-en">ชื่อแผนก (อังกฤษ)</label>
          <input class="input" id="dept-name-en" name="name_en" maxlength="${NAME_MAX}" autocomplete="off" value="${escapeHtml(row && row.name_en !== row.name_th ? row.name_en : "")}">
          <small>เว้นว่างไว้ = ใช้ชื่อไทย</small></div>
        <div class="field"><label><input type="checkbox" name="is_repair_site"${row?.is_repair_site ? " checked" : ""}> รับแจ้งซ่อม MT</label>
          <small>แผนกที่แจ้งซ่อมเครื่องจักรได้: เลขที่ใบแจ้งซ่อมขึ้นต้นด้วยชื่อย่อแผนก (เช่น ID001/26) และระบบเพิ่มตัวเลือกเครื่องจักร "สร้างใหม่" กับ "ไม่มี" ให้ · ฟอร์มแจ้งซ่อม MT จะแสดงปุ่มของแผนกนี้เองเมื่อบันทึก (เปิดฟอร์มใหม่อีกครั้ง) ปิดการใช้งานแผนกหรือเอาติ๊กออกแล้วปุ่มจะหายไป (ใบเก่ายังอยู่ครบ)</small></div>
        <div class="form-actions"><button class="btn" type="submit">${editing ? "บันทึกการแก้ไข" : "เพิ่มแผนก"}</button></div>
      </form>
    </section>`;
  }

  function sectionHtml(state) {
    const adding = state.editing === "new";
    const editingRow = adding ? null : state.rows.find((row) => row.id === state.editing) ?? null;
    return `
      ${state.editing && (adding || editingRow) ? formHtml(editingRow) : ""}
      <section class="card">
        <div class="card-head"><div><h2>แผนกทั้งหมด</h2><p class="muted small" id="dept-count"></p></div>
          ${state.editing ? "" : '<button class="btn small" type="button" data-dept-add><span class="plus-icon" aria-hidden="true"></span> เพิ่มแผนก</button>'}</div>
        <div class="field-row">
          <div class="field"><label for="dept-search">ค้นหา</label><input class="input" id="dept-search" type="search" autocomplete="off" placeholder="ชื่อย่อ หรือชื่อแผนก" value="${escapeHtml(state.query)}"></div>
          <div class="field"><label for="dept-status">สถานะ</label><select class="input" id="dept-status">
            <option value="all"${state.status === "all" ? " selected" : ""}>ทั้งหมด</option>
            <option value="active"${state.status === "active" ? " selected" : ""}>ใช้งาน</option>
            <option value="inactive"${state.status === "inactive" ? " selected" : ""}>ปิดใช้งาน</option></select></div>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>ชื่อย่อ</th><th>ชื่อแผนก (ไทย)</th><th>ชื่อแผนก (อังกฤษ)</th><th>พนักงาน</th><th>สถานะ</th><th>รับแจ้งซ่อม MT</th><th></th></tr></thead>
          <tbody id="dept-rows"></tbody>
        </table></div>
        <p class="muted small">ปิดใช้งาน = ซ่อนแผนกจากช่องเลือก (ข้อมูลเดิมยังอยู่ เปิดกลับได้) · ลบได้เฉพาะแผนกที่ยังไม่มีข้อมูลใดใช้ · ทุกการเปลี่ยนแปลงถูกบันทึกในประวัติการใช้งานระบบ</p>
      </section>`;
  }

  // วางส่วนจัดการแผนกลงใน host แล้วผูกปุ่ม · คืน false ถ้า RPC ยังไม่มี (ซ่อนส่วนนี้)
  async function mount(host, ctx) {
    if (!host) return false;
    const { sb, showToast, confirmDialog, friendlyError, onChanged } = ctx;
    const state = { rows: [], editing: null, query: "", status: "all" };

    async function load() {
      const { data, error } = await sb.rpc("app_admin_list_departments");
      if (error) {
        if (isRpcMissing(error)) return { missing: true };
        throw error;
      }
      return { rows: data ?? [] };
    }

    function renderRows() {
      const visible = filterRows(state.rows, state);
      const body = host.querySelector("#dept-rows");
      if (body) body.innerHTML = tableRowsHtml(visible);
      const count = host.querySelector("#dept-count");
      if (count) {
        const active = state.rows.filter((row) => row.is_active).length;
        count.textContent = `${state.rows.length} แผนก · ใช้งาน ${active} · ปิดใช้งาน ${state.rows.length - active}`;
      }
    }

    function render() {
      host.innerHTML = sectionHtml(state);
      renderRows();
      bind();
    }

    async function refresh() {
      const result = await load();
      if (result.missing) {
        unavailable = true;
        host.innerHTML = '<section class="card"><p class="muted">ยังไม่เปิดใช้ส่วนจัดการแผนก (รอการอัปเดตระบบ)</p></section>';
        return;
      }
      state.rows = result.rows;
      render();
    }

    // เรียก RPC แล้วรีเฟรชรายการ · ปุ่มถูกปิดระหว่างทำงานกันกดซ้ำ
    async function run(button, action, successMessage) {
      if (button) button.disabled = true;
      const { error } = await action();
      if (error) {
        if (button) button.disabled = false;
        showToast(errorText(error, friendlyError), "error");
        return false;
      }
      onChanged?.();
      showToast(successMessage);
      state.editing = null;
      try {
        await refresh();
      } catch (loadError) {
        showToast(errorText(loadError, friendlyError), "error");
      }
      return true;
    }

    const findRow = (id) => state.rows.find((row) => row.id === id);

    function bind() {
      host.querySelector("#dept-search")?.addEventListener("input", (event) => {
        state.query = event.currentTarget.value;
        renderRows();
      });
      host.querySelector("#dept-status")?.addEventListener("change", (event) => {
        state.status = event.currentTarget.value;
        renderRows();
      });
      host.querySelector("[data-dept-add]")?.addEventListener("click", () => {
        state.editing = "new";
        render();
        host.querySelector("#dept-code")?.focus();
      });
      host.querySelector("[data-dept-cancel]")?.addEventListener("click", () => {
        state.editing = null;
        render();
      });
      // ชื่อย่อพิมพ์ตัวใหญ่ให้เองระหว่างพิมพ์
      host.querySelector("#dept-code")?.addEventListener("input", (event) => {
        const input = event.currentTarget;
        const upper = input.value.toUpperCase();
        if (input.value !== upper) input.value = upper;
      });

      host.querySelector("#dept-form")?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const row = state.editing === "new" ? null : findRow(state.editing);
        const values = new FormData(form);
        const input = {
          code: row && !row.can_change_code ? row.code : values.get("code"),
          nameTh: values.get("name_th"),
          nameEn: values.get("name_en"),
        };
        const problem = validateInput(input);
        if (problem) return showToast(problem, "error");
        const button = form.querySelector('button[type="submit"]');
        await run(button, () => sb.rpc("app_admin_save_department", {
          p_id: row?.id ?? null,
          p_code: normalizeCode(input.code),
          p_name_th: String(input.nameTh ?? "").trim(),
          p_name_en: String(input.nameEn ?? "").trim(),
          p_is_repair_site: values.get("is_repair_site") === "on",
        }), row ? "บันทึกการแก้ไขแผนกแล้ว" : "เพิ่มแผนกแล้ว");
      });

      // ปุ่มในตารางผูกที่ tbody ตัวเดียว (แถวถูกวาดใหม่ทุกครั้งที่ค้นหา)
      host.querySelector("#dept-rows")?.addEventListener("click", async (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        const editId = button.dataset.deptEdit;
        const deactivateId = button.dataset.deptDeactivate;
        const activateId = button.dataset.deptActivate;
        const deleteId = button.dataset.deptDelete;

        if (editId) {
          state.editing = editId;
          render();
          host.querySelector("#dept-form-card")?.scrollIntoView({ block: "start" });
          return;
        }
        const row = findRow(deactivateId || activateId || deleteId);
        if (!row) return;
        const label = `${row.code} · ${row.name_th}`;

        if (deactivateId) {
          // เหตุผลที่ปิดไม่ได้มากับรายการแล้ว บอกทันทีโดยไม่ต้องเรียกฐานข้อมูล (บนมือถือไม่มี tooltip)
          if (!row.can_deactivate) return showToast(row.deactivate_blocked_reason || "ปิดใช้งานแผนกนี้ไม่ได้", "error");
          const ok = await confirmDialog({
            title: `ปิดใช้งานแผนก ${label}?`,
            message: "แผนกจะหายจากช่องเลือกแผนกทุกหน้า ข้อมูลเดิมยังอยู่ครบ และเปิดกลับได้ทุกเมื่อ (เอกสารเก่าบางหน้าอาจไม่แสดงชื่อแผนกที่ปิดแล้ว)",
            confirmLabel: "ปิดใช้งาน",
            danger: true,
          });
          if (ok) await run(button, () => sb.rpc("app_admin_set_department_active", { p_id: row.id, p_active: false }), `ปิดใช้งานแผนก ${row.code} แล้ว`);
        } else if (activateId) {
          await run(button, () => sb.rpc("app_admin_set_department_active", { p_id: row.id, p_active: true }), `เปิดใช้งานแผนก ${row.code} แล้ว`);
        } else if (deleteId) {
          const ok = await confirmDialog({
            title: `ลบแผนก ${label}?`,
            message: "ลบถาวร กู้คืนไม่ได้ (ระบบบันทึกประวัติการลบไว้) ลบได้เพราะยังไม่มีข้อมูลใดใช้แผนกนี้",
            confirmLabel: "ลบแผนก",
            danger: true,
          });
          if (ok) await run(button, () => sb.rpc("app_admin_delete_department", { p_id: row.id }), `ลบแผนก ${row.code} แล้ว`);
        }
      });
    }

    host.innerHTML = '<section class="card"><p class="muted">กำลังโหลดรายการแผนก…</p></section>';
    try {
      await refresh();
    } catch (error) {
      host.innerHTML = `<section class="card"><p class="muted">${escapeHtml(errorText(error, friendlyError))}</p></section>`;
    }
    return !unavailable;
  }

  const api = {
    CODE_PATTERN, normalizeCode, validateInput, isRpcMissing, errorText, filterRows,
    rowHtml, tableRowsHtml, formHtml, sectionHtml, mount,
    isUnavailable: () => unavailable,
    resetAvailabilityForTest: () => { unavailable = false; },
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_ADMIN_DEPARTMENTS = api;
})(typeof window !== "undefined" ? window : globalThis);
