// โมดูลใบคำร้องถึงฝ่ายบริหาร (MANAGEMENT, ฟอร์ม PP01-FM08) ของ Pilot Web
//
// แยกจาก app.js เฉพาะส่วนที่เป็นของ MG: ชื่อ/สีการ์ด, ไม่มีช่องความสำคัญ, ส่วน "สำเนาถึงแผนก",
// เลขที่เอกสารหลังสร้าง และการซิงก์สำเนาสำรองไป Apps Script ส่วนการสร้างคำร้อง (app_create_request),
// สายอนุมัติ และสิทธิ์ทั้งหมดยังอยู่ที่ฐานข้อมูลเหมือนเดิม (20260922010000_management_request_pp01_fm08.sql)
// ไฟล์นี้โหลดก่อน app.js (ดู index.html) จึงห้ามเรียก helper ของ app.js ตอนโหลดไฟล์ — app.js ส่ง
// helper ที่ต้องใช้มาให้ตอนเรียก hook แต่ละตัว
//
// คู่กับฝั่ง Next.js: src/lib/request-modules/module-mg.ts — แก้ที่หนึ่งให้แก้อีกที่ให้ตรงกัน
(function registerManagementModule() {
  // สำรองข้อมูลใบคำร้องถึงฝ่ายบริหารไปชีต "ใบคำร้องถึงฝ่ายบริหาร" แยกจากชีตใบแจ้งซ่อม (คนละสเปรดชีต)
  // — deploy Apps Script ตาม apps-script/management-backup/Code.gs แล้วใส่ URL ของ Web App ที่ได้ตรงนี้
  // ปล่อยว่างไว้ = ยังไม่ sync
  const APPS_SCRIPT_MANAGEMENT_SYNC_URL = "https://script.google.com/macros/s/AKfycbw_FQUWk6tM8l-CvOdPu7zHxJdKj6Dcq7hBZRIiEotNRGs5sstLj7GnHMK5xixjuS5m/exec";

  // ส่วนที่ 3 ของฟอร์ม PP01-FM08 "สำเนาถึงแผนก" — ตาราง 6 คอลัมน์ 4 แถว เรียงตามฟอร์มต้นฉบับ
  // ช่องสุดท้าย (null) คือ "อื่นๆ" ซึ่งเป็นช่องข้อความอิสระ ไม่ใช่แผนกในระบบ (ดู module-mg.ts)
  const CC_DEPARTMENT_GRID = [
    ["PP", "BD", "QA", "RB", "GR", "PK"],
    ["PT", "BG", "SR", "SE", "ST", "WH"],
    ["MS", "MT", "FT", "IT", "EX", "SA"],
    ["PC", "HR", "AD", "AC", "SP", null],
  ];

  // ccDepartments คือ Map<code, {id,code}> จาก prepareForm เช็คบ็อกซ์ผูก name="cc_department_ids"
  // (เก็บ id ของแผนก) ซึ่งฟังก์ชันส่งคำร้องกลางเก็บส่งเป็น p_cc_department_ids ส่วนช่อง "อื่นๆ"
  // ใช้ class detail-field จึงถูกเก็บลง details.cc_other_note อัตโนมัติ
  // checkedIds/note (ไม่บังคับ) ใช้ตอนแก้ไขสำเนาหลังส่งใบ: ติ๊กแผนกเดิมไว้ก่อนและใส่ข้อความช่อง "อื่นๆ" เดิม
  // ไม่ส่ง = กริดว่างเหมือนตอนสร้างใบ
  function ccDepartmentGridHtml(ccDepartments, escapeHtml, { checkedIds = new Set(), note = "" } = {}) {
    const cells = CC_DEPARTMENT_GRID.flat().map((code) => {
      if (code === null) {
        return `<label class="cc-department-other"><span>อื่นๆ</span><input class="input detail-field" name="cc_other_note" placeholder="ระบุ" maxlength="200" value="${escapeHtml(note)}"></label>`;
      }
      const department = ccDepartments.get(code);
      if (!department) return "<span></span>";
      return `<label class="cc-department-option"><input type="checkbox" class="cc-department-checkbox" name="cc_department_ids" value="${escapeHtml(department.id)}"${checkedIds.has(department.id) ? " checked" : ""}><span>${escapeHtml(code)}</span></label>`;
    }).join("");
    return `<div class="field full cc-department-field"><label>สำเนาถึงแผนก</label><div class="cc-department-grid">${cells}</div></div>`;
  }

  // สถานะของใบคำร้องถึงฝ่ายบริหารตามฟอร์ม PP01-FM08: มติ 3 ทาง (approved/rejected/acknowledged)
  // เป็น terminal เสมอ ไม่มีขั้นดำเนินงานแบบใบแจ้งซ่อม จึงสั้นกว่า mapRepairAppsScriptStatus มาก
  function mapManagementAppsScriptStatus(request) {
    if (request.status === "pending_approval") return request.current_step >= 2 ? "PENDING_GM" : "PENDING_FM";
    const direct = {
      more_info: "NEEDS_INFO",
      approved: "APPROVED",
      in_progress: "IN_PROGRESS",
      completed: "DONE",
      rejected: "REJECTED",
      acknowledged: "ACKNOWLEDGED",
    };
    return direct[request.status] ?? request.status.toUpperCase();
  }

  // โครงสร้างเดียวกับ buildAppsScriptOrder ของใบแจ้งซ่อม (fm/gm ผูกกับ step_order 1/2 เหมือนกัน
  // เพราะ MANAGEMENT ใช้สายอนุมัติคงที่ ผู้จัดการโรงงาน -> ผู้จัดการทั่วไป แบบเดียวกันแล้ว — ดู
  // 20260922010000_management_request_pp01_fm08.sql) เพื่อให้ผู้ดูแลที่คุ้นชีตใบแจ้งซ่อมอ่านชีตนี้ได้ทันที
  function buildAppsScriptManagementOrder(request, steps, directory, ccDepartmentCodes, { relation, personName, appsScriptApprovalStage }) {
    const fmStep = steps.find((step) => step.step_order === 1);
    const gmStep = steps.find((step) => step.step_order === 2);
    const details = request.details ?? {};
    const decidedStep = [fmStep, gmStep].find((step) => step && step.status !== "pending");
    return {
      id: request.id,
      docNumber: request.request_no,
      department: relation(request.department)?.code ?? "",
      subject: request.title ?? "",
      attachmentNote: details.attachment_note ?? "",
      description: request.description ?? "",
      requestedBy: personName(directory, request.requester_id),
      position: directory.get(request.requester_id)?.job_title ?? "",
      submittedAt: request.submitted_at,
      status: mapManagementAppsScriptStatus(request),
      decision: decidedStep ? decidedStep.status : "",
      comment: decidedStep?.comment ?? "",
      approvals: {
        fm: appsScriptApprovalStage(fmStep, directory),
        gm: appsScriptApprovalStage(gmStep, directory),
      },
      ccDepartments: ccDepartmentCodes ?? [],
      ccOther: details.cc_other_note ?? "",
    };
  }

  function syncManagementOrderToAppsScript(order) {
    if (!APPS_SCRIPT_MANAGEMENT_SYNC_URL) return;
    // no-cors: อ่านผลลัพธ์กลับไม่ได้ (opaque response) — ยอมรับได้เพราะนี่คือสำเนาสำรอง ไม่ใช่ทางเดิน
    // ข้อมูลจริง ถ้ายิงไม่สำเร็จ (โควตา/เครือข่าย/ฯลฯ) ก็แค่ log ไว้ ไม่กระทบผู้ใช้งานเลย
    fetch(APPS_SCRIPT_MANAGEMENT_SYNC_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ batch: [{ key: `mgmt:${order.id}`, value: JSON.stringify(order) }] }),
    }).catch((syncError) => console.warn("ซิงก์ใบคำร้องถึงฝ่ายบริหารไปชีตสำรองไม่สำเร็จ", syncError));
  }

  // ข้อมูลฟอร์ม PP01-FM08 ของใบที่เปิดอยู่ ตั้งใน loadDetail ใช้ตอนกด "ดาวน์โหลด Excel" ใน bindDetail
  // (Web App ของสเปรดชีตบริหารเอง MG_EXPORT_URL ดู modules/mt-form-export.js และ apps-script/management-backup/Export.gs)
  let formExportPayload = null;

  // ใบที่เปิดอยู่ถ้าผู้ใช้แก้สำเนาถึงแผนกได้ ({ request }) ตั้งใน loadDetail ใช้ตอนกดการ์ด "สำเนาถึงแผนก"
  let ccEditState = null;

  // กดการ์ด "สำเนาถึงแผนก" → กล่องแก้ไข: กริดแผนกเดิม (ติ๊กค่าปัจจุบัน) + ช่อง "อื่นๆ" บันทึกด้วย app_edit_request_cc
  // กติกา/ข้อความอยู่ใน modules/request-edit.js (ccConfirm, ccSavedMessage, ccErrorMessage ฯลฯ) ฐานข้อมูลตรวจสิทธิ์/สถานะซ้ำทุกครั้ง
  // เรียก helper ของ app.js (sb, escapeHtml, confirmDialog, setFormBusy, triggerNotificationEmails, renderRequestDetail) ได้เพราะเรียกหลัง app.js โหลดแล้ว
  async function openCcEditDialog({ id, params, helpers }) {
    const edit = window.MNP_REQUEST_EDIT;
    if (!ccEditState || !edit || document.querySelector(".cc-edit-dialog")) return;
    const { request } = ccEditState;
    let ccDepartments;
    try {
      ({ ccDepartments } = await modules.MANAGEMENT.prepareForm({ sb }));
    } catch (loadError) {
      return helpers.showToast(helpers.friendlyError(loadError), "error");
    }
    const currentIds = request.cc_department_ids ?? [];
    const currentNote = String(request.details?.cc_other_note ?? "");
    // แผนกที่แสดงในกริดจริง (แผนกเดิมที่ไม่อยู่ในกริด เช่น ถูกปิดภายหลัง คงไว้ตามเดิม ไม่หลุดไปเอง)
    const shown = CC_DEPARTMENT_GRID.flat().map((code) => (code ? ccDepartments.get(code) : null)).filter(Boolean);
    const codeById = new Map(shown.map((department) => [department.id, department.code]));
    const dialog = document.createElement("dialog");
    dialog.className = "confirm-dialog cc-edit-dialog";
    dialog.setAttribute("aria-labelledby", "cc-edit-title");
    dialog.innerHTML = `<form method="dialog" novalidate>
      <h2 id="cc-edit-title">แก้ไขสำเนาถึงแผนก</h2>
      ${ccDepartmentGridHtml(ccDepartments, escapeHtml, { checkedIds: new Set(currentIds), note: currentNote })}
      <p class="cc-edit-hint">${escapeHtml(edit.ccHint(request))}</p>
      <p class="field-error" role="alert" hidden></p>
      <div class="confirm-dialog-actions"><button class="btn secondary" type="button" data-cc-cancel>ยกเลิก</button><button class="btn" type="submit" value="confirm">บันทึก</button></div>
    </form>`;
    if (typeof dialog.showModal !== "function") return helpers.showToast("เบราว์เซอร์นี้ไม่รองรับหน้าต่างแก้ไข กรุณาอัปเดตเบราว์เซอร์", "error");
    document.body.append(dialog);
    const form = dialog.querySelector("form");
    const errorNode = dialog.querySelector(".field-error");
    const showError = (message) => { errorNode.textContent = message; errorNode.hidden = false; };
    form.addEventListener("input", () => { errorNode.hidden = true; });
    form.addEventListener("change", () => { errorNode.hidden = true; });
    const close = () => {
      window.removeEventListener("hashchange", close);
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    window.addEventListener("hashchange", close);
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    // ปุ่มยกเลิกเป็น type="button" เพื่อไม่ให้ Enter ในช่องข้อความไปกดยกเลิกแทนบันทึก
    dialog.querySelector("[data-cc-cancel]").addEventListener("click", close);

    form.addEventListener("submit", async (event) => {
      event.preventDefault(); // submit ทุกทางรวม Enter = บันทึก
      // อ่านค่าก่อน setFormBusy เสมอ — ช่องที่ถูก disable จะไม่ถูกอ่านเป็นค่าที่ผู้ใช้เห็น
      const checkedIds = [...form.querySelectorAll(".cc-department-checkbox:checked")].map((input) => input.value);
      const nextNote = form.elements.cc_other_note?.value ?? "";
      const nextIds = edit.ccSelection({ currentIds, shownIds: shown.map((department) => department.id), checkedIds });
      const noteError = edit.ccNoteError(nextNote);
      if (noteError) return showError(noteError);
      if (edit.ccUnchanged({ currentIds, nextIds, currentNote, nextNote })) return showError("ยังไม่ได้แก้ไขข้อมูล");
      const { added, removed } = edit.ccDiff({ before: currentIds, after: nextIds });
      const addedCodes = added.map((deptId) => codeById.get(deptId)).filter(Boolean);
      const removedCodes = removed.map((deptId) => codeById.get(deptId)).filter(Boolean);
      // เอาแผนกออกหลังอนุมัติ = แผนกนั้นอ่านใบไม่ได้อีก ถามยืนยันก่อน
      const confirmation = edit.ccConfirm({ request, removedCodes });
      if (confirmation && !(await confirmDialog({ ...confirmation, confirmLabel: "เอาออก", danger: true }))) return;
      setFormBusy(form, true);
      try {
        const { error } = await sb.rpc("app_edit_request_cc", {
          p_request_id: id,
          p_cc_department_ids: nextIds,
          p_cc_other_note: nextNote.trim() || null,
        });
        if (error) throw error;
        close();
        triggerNotificationEmails(id);
        helpers.showToast(edit.ccSavedMessage({ request, addedCodes }));
        await renderRequestDetail(params);
      } catch (saveError) {
        setFormBusy(form, false);
        showError(edit.ccErrorMessage(saveError, helpers.friendlyError));
        // ใบเปลี่ยนสถานะระหว่างที่เปิดกล่อง (เช่น ปิดไปแล้ว): โหลดหน้าใหม่ ปุ่มแก้ไขจะหายไปเอง
        if (String(saveError?.message ?? "").includes("REQUEST_NOT_EDITABLE")) {
          close();
          helpers.showToast(edit.ccErrorMessage(saveError, helpers.friendlyError), "error");
          await renderRequestDetail(params);
        }
      }
    });
    dialog.showModal();
    form.querySelector(".cc-department-checkbox")?.focus();
  }

  const modules = (window.MNP_REQUEST_MODULES ??= {});
  modules.MANAGEMENT = {
    code: "MANAGEMENT",
    enabled: true,
    label: "ใบคำร้องถึงฝ่ายบริหาร",
    palette: "mg",
    // ฟอร์ม PP01-FM08 ไม่มีช่องความสำคัญ — ฟังก์ชันส่งคำร้องกลางใช้ค่า normal
    hidePriority: true,
    // ชื่อขั้นที่ 2 ของฟอร์มทีละขั้น (ไฟล์แนบ + สำเนาถึงแผนก) — เลขที่เอกสารแสดงในใบเสร็จหลังส่งแล้ว
    stepTitles: { 2: "ไฟล์แนบและสำเนา" },
    // มติที่ 3 ของฟอร์ม PP01-FM08 นอกจากอนุมัติ/ไม่อนุมัติ — แสดงปุ่มเพิ่มในกล่องพิจารณาคำร้อง
    // ขั้นที่ยังมีขั้นถัดไปรออยู่ (ผจก.โรงงาน) จะส่งต่อขั้นถัดไป ใบปิดเป็นรับทราบข้อมูลเฉพาะมติของขั้นสุดท้าย
    extraDecisions: [{ decision: "acknowledged", label: "รับทราบข้อมูล" }],
    // จบที่มติของฝ่ายบริหาร ไม่มีขั้น "รับงาน/เสร็จแล้ว" แบบคำร้องทั่วไป — ฐานข้อมูลบังคับเหมือนกัน
    // (app_update_request_status ใน 20261014040000_management_request_flow_completion.sql)
    endsAtDecision: true,
    // ผู้ยื่นตอบกลับความเห็นของผู้อนุมัติได้ทุกมติ (app_reply_to_step_comment ใน
    // 20261014100000_management_acknowledge_forwards_and_requester_replies.sql)
    requesterReplies: true,
    // แถบ "ไปถึงไหนแล้ว": รออนุมัติ → มีมติ (อนุมัติ หรือ รับทราบข้อมูล) ส่วนไม่อนุมัติแสดงเป็นสถานะหลุดเส้นทาง
    progressStages: [
      { status: "pending_approval", label: "รออนุมัติ" },
      { status: "approved", statuses: ["approved", "acknowledged"] },
    ],

    // โหลดข้อมูลที่ฟอร์มต้องใช้ก่อนวาด ผลลัพธ์ถูกส่งกลับมาที่ renderFormSections
    async prepareForm({ sb }) {
      const { data, error } = await sb.from("departments").select("id,code").eq("is_active", true);
      if (error) throw error;
      return { ccDepartments: new Map((data ?? []).map((item) => [item.code, item])) };
    },

    renderFormSections(formContext, { escapeHtml }) {
      return ccDepartmentGridHtml(formContext.ccDepartments, escapeHtml);
    },

    // หน้ารายละเอียด: เตรียมข้อมูลสำเนาถึงแผนกและซิงก์สำเนาสำรอง คืนรายการข้อมูลที่จะแสดงเพิ่ม
    // employee/type ใช้ตัดสินว่าแสดงปุ่ม "แก้ไขสำเนาถึงแผนก" ไหม (ผู้ยื่นเท่านั้น ฐานข้อมูลตรวจซ้ำใน app_edit_request_cc)
    async loadDetail({ sb, request, steps, directory, helpers, employee, type }) {
      let ccDepartmentCodes = [];
      formExportPayload = null;
      // โหมดทดสอบเขียนตาราง request_edits ไม่ได้ (sandbox guard) จึงไม่แสดงปุ่ม
      const inSandbox = typeof isSandboxMode === "function" && isSandboxMode();
      const canEditCc = !inSandbox && Boolean(window.MNP_REQUEST_EDIT?.canEditCc({ request, type, employee }));
      ccEditState = canEditCc ? { request } : null;
      // อย่าให้การเตรียมข้อมูลสำรอง (แค่บันทึก/รายงาน) พังหน้ารายละเอียดจริง — ผิดพลาดแค่ log ไว้
      try {
        const ccIds = request.cc_department_ids ?? [];
        if (ccIds.length) {
          const { data: ccData, error: ccError } = await sb.from("departments").select("code").in("id", ccIds);
          if (ccError) throw ccError;
          ccDepartmentCodes = (ccData ?? []).map((row) => row.code);
        }
        const order = buildAppsScriptManagementOrder(request, steps, directory, ccDepartmentCodes, helpers);
        syncManagementOrderToAppsScript(order);
        const formExport = window.MNP_MT_FORM_EXPORT;
        // ทุกคนที่เปิดใบได้ดาวน์โหลดได้ ข้อมูลชุดเดียวกับที่ผู้ดูเห็นในหน้านี้
        if (formExport?.MG_EXPORT_URL) formExportPayload = formExport.buildManagementFormRecord(order);
      } catch (ccError) {
        console.warn("เตรียมข้อมูลสำเนาถึงแผนก/สำรองใบคำร้องถึงฝ่ายบริหารไม่สำเร็จ", ccError);
      }
      return {
        headerActionsHtml: formExportPayload ? window.MNP_MT_FORM_EXPORT.downloadButtonHtml("PP01-FM08") : "",
        // ผู้ยื่นที่แก้สำเนาได้เห็นการ์ดนี้เสมอ (แม้ยังไม่มีแผนก) และกดเพื่อแก้ไข · คนอื่นเห็นเมื่อมีแผนกเท่านั้น
        facts: canEditCc
          ? [{
            label: "สำเนาถึงแผนก",
            value: ccDepartmentCodes.join(", ") || "ไม่มี",
            options: { icon: "building", tone: "violet", wide: true, action: "edit-cc", actionLabel: "แก้ไขสำเนาถึงแผนก" },
          }]
          : ccDepartmentCodes.length
            ? [{ label: "สำเนาถึงแผนก", value: ccDepartmentCodes.join(", "), options: { icon: "building", tone: "violet", wide: true } }]
            : [],
      };
    },

    bindDetail({ id, params, helpers }) {
      document.querySelector("#form-export")?.addEventListener("click", (event) => {
        if (formExportPayload) window.MNP_MT_FORM_EXPORT.downloadXlsx(event.currentTarget, formExportPayload, helpers);
      });
      document.querySelector('[data-fact-action="edit-cc"]')?.addEventListener("click", () => openCcEditDialog({ id, params, helpers }));
    },
  };
})();
