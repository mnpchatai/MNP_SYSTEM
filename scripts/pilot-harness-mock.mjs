// Supabase จำลองของ /pilot-shell.html (scripts/pilot-harness.mjs): ข้อมูลตัวอย่างอยู่ในหน่วยความจำของหน้า เขียนแล้วอ่านกลับได้ทันที
// (อนุมัติ/ไม่อนุมัติ/ขอข้อมูลเพิ่ม ส่งข้อมูลกลับ เปลี่ยนสถานะ สร้างคำร้อง/ใบแจ้งซ่อม ขั้นตอนงานซ่อม) และหายเมื่อโหลดหน้าใหม่ ไม่เก็บลง localStorage
//
// createMockSupabase และ installMockSupabase ต้องไม่อ้างตัวแปรนอกฟังก์ชันของตัวเอง เพราะ mockSupabaseScript() ส่งซอร์สของทั้งสอง
// (Function#toString) ให้เบราว์เซอร์เป็น /harness-mock-supabase.js ส่วน scripts/tests/pilot-harness-mock.test.mjs import ไปทดสอบตรงๆ
// สิทธิ์ที่ตรวจในนี้เป็นแค่ส่วนที่หน้าจอต้องเห็น (ขั้นของฉัน ขั้นปัจจุบัน ความเห็นบังคับ ลำดับสถานะ) ใช้รหัส error เดียวกับ RPC จริงเพื่อให้ข้อความตรงกัน
// แต่หลวมกว่า RPC จริง เช่น การมอบหมายช่างครั้งแรกไม่บังคับแผนดำเนินงาน/วันที่ และลิงก์ "ดาวน์โหลด" ไฟล์แนบใช้ไม่ได้ (data:/blob: URL)

// sandbox = admin อยู่ในโหมดทดสอบ (?sandbox=1): ผู้ใช้จำลองเป็น admin และทำหน้าที่เป็นบัญชีทดสอบ จึงเห็นโมดูลทดสอบ (RubberFlow, BOM)
// storage = ที่เก็บข้อมูลหลัก BOM ของหน้า (localStorage) ไม่ส่ง = อยู่ในหน่วยความจำอย่างเดียว
// ncr = สถานการณ์ NCR อย่างเดียว (?ncr=1): ไม่มีคำร้องอื่น มี NCR ครบทุกขั้น และกดขั้นของ NCR ได้จริงในฐานข้อมูลจำลอง (เก็บลง storage
// ใบจึงเดินต่อเมื่อสลับผู้ใช้) · as = รหัสพนักงานจำลองที่ใช้เข้าระบบ (?as=e5) ใช้ได้เฉพาะสถานการณ์ NCR
// itwo = (ร่วมกับ sandbox) เพิ่ม persona SBX-IT-STAFF / ADMIN / APPROVER และฐานข้อมูลจำลองของใบสั่งงาน IT (scripts/pilot-harness-itwo-mock.mjs) → ?sandbox=1&itwo=1
// real = นอกโหมดทดสอบ ให้ผู้ใช้จำลองเป็นพนักงานจริงของแผนก/ตำแหน่งเดียวกับบัญชีทดสอบชื่อนั้น (?real=rb · pp rbh gr st sr wh whh qa pk pt bg) เพื่อลองเส้นทางใช้งานจริงของ BOM / RubberFlow
import { createItwoMock } from "./pilot-harness-itwo-mock.mjs";
import { addFlowDemo } from "./pilot-harness-flow-demo.mjs";

export function createMockSupabase({ empty = false, sandbox = false, itwo = false, ncr = false, ncrLab = false, master = false, as = null, real = null, rfDemo = false, rfFix = false, rfMix = false, rfFloor = null, rfCure = false, rfFlow = false, rfStd = null, bomDemo = false, ganttDemo = false, srScale = 0, flowScale = 0, mdrTrendDemo = false, mdrCureDemo = false, now = () => Date.now(), warn = () => {}, objectUrl = null, storage = null } = {}) {
  const YEAR = "2569";
  const DAY = 86400000;
  const startedAt = now();
  // ?rfstd=N: จำนวนใบมาตรฐานสมมติ (ว่างหรือ 1 = 136 · สูงสุด 1063) · null = ไม่ใส่
  const rfStdCount = rfStd === null || rfStd === undefined || rfStd === false ? null : Number(rfStd) > 1 ? Math.min(1063, Math.floor(Number(rfStd))) : 136;
  const iso = (ms) => new Date(ms).toISOString();
  const ago = (days) => iso(startedAt - days * DAY);
  let lastStamp = 0;
  // เวลาของการเขียนเพิ่มขึ้นเสมอ ลำดับเหตุการณ์ที่เรียงตามเวลาจึงไม่สลับกันเมื่อกดติดกันในมิลลิวินาทีเดียว
  const stamp = () => { lastStamp = Math.max(now(), lastStamp + 1); return iso(lastStamp); };
  let seq = 0;
  const newId = (table) => `${table}-${++seq}`;
  const clone = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const warned = new Set();
  const warnOnce = (key, message) => { if (!warned.has(key)) { warned.add(key); warn(message); } };

  // ?ncrlab=1 (NCR ↔ ผล Lab ตามล็อต): สถานการณ์ NCR + ผู้ดูแลระบบ e12 (ผู้ใช้เริ่มต้น) + NCR ที่ระบุล็อตยาง + ผล MDR ของล็อตนั้น
  const ME_ID = ncr && /^e([1-9]|1[01])$/.test(String(as ?? "")) ? as : ncrLab ? "e12" : "e1";
  const roles = [
    ["role-dm", "department_manager", "ผู้จัดการแผนก"], ["role-sup", "supervisor", "หัวหน้างาน"], ["role-tech", "technician", "ช่าง"],
    ["role-staff", "staff", "พนักงาน"], ["role-fm", "factory_manager", "ผู้จัดการโรงงาน"], ["role-gm", "general_manager", "ผู้จัดการทั่วไป"],
    // admin มีเฉพาะโหมดทดสอบ (?sandbox=1) โหมดปกติรายการบทบาทเหมือนเดิม
    ...(sandbox || master || ncrLab ? [["role-admin", "admin", "ผู้ดูแลระบบ"]] : []),
  ].map(([id, code, name_th], index) => ({ id, code, name_th, sort_order: index + 1 }));
  // แผนกที่เป็นจุดแจ้งซ่อมได้ต้องมีรหัสตรงกับ REPAIR_DEPARTMENT_OPTIONS ของ modules/module-mt.js ปุ่มเลือกแผนกจึงขึ้น
  const departments = [
    ["dep-rb", "RB", "ฝ่ายผลิต RB", true], ["dep-mt", "MT", "ซ่อมบำรุง", true], ["dep-qa", "QA", "ประกันคุณภาพ", true], ["dep-it", "IT", "เทคโนโลยีสารสนเทศ", false],
    // ฝ่ายขาย (โรงงาน ขั้น 8): แผนกของ persona-sa / persona-sah · ไม่ใช่จุดแจ้งซ่อม
    ["dep-sa", "SA", "ฝ่ายขาย", false],
  ].map(([id, code, name_th, is_repair_site]) => ({ id, code, name_th, is_active: true, is_repair_site }));
  const machines = [
    ["m-hcm03", "HCM-03", "เครื่องฉีดยาง HCM-03", "dep-rb"], ["m-cv02", "CV-02", "สายพานลำเลียง CV-02", "dep-rb"], ["m-mx01", "MX-01", "เครื่องผสมยาง Banbury MX-01", "dep-rb"],
    ["m-cmp01", "CMP-01", "ปั๊มลมห้องซ่อมบำรุง", "dep-mt"], ["m-ltb2", "LT-B2", "ระบบไฟส่องสว่างอาคาร 2", "dep-mt"],
    ["m-mdr01", "MDR-01", "เครื่องทดสอบ MDR", "dep-qa"], ["m-rht01", "RHT-01", "เครื่องวัดความแข็งยาง", "dep-qa"],
  ].map(([id, code, name, department_id], index) => ({ id, code, name, department_id, is_placeholder: false, is_active: true, sort_order: index + 1 }));
  // ผู้ใช้จำลอง (e1) เป็นผู้จัดการแผนกซ่อมบำรุง = แผนกเจ้าของประเภทแจ้งซ่อม จึงเห็นงาน "รอมอบหมายช่าง" ในคิว
  const employees = [
    ["e1", "E001", "ปกรณ์", "ศรีวัฒนา", "ผู้จัดการแผนกซ่อมบำรุง", "dep-mt", "role-dm"],
    ["e2", "E014", "สมชาย", "ช่างซ่อม", "ช่างซ่อมบำรุง", "dep-mt", "role-tech"],
    ["e3", "E022", "วิภา", "ใจดี", "เจ้าหน้าที่ QC", "dep-qa", "role-staff"],
    ["e4", "E031", "อนันต์", "ทองดี", "หัวหน้าแผนกขึ้นรูปยาง", "dep-rb", "role-sup"],
    ["e5", "E002", "ศิริพร", "วงศ์ใหญ่", "ผู้จัดการโรงงาน", "dep-rb", "role-fm"],
    ["e6", "E041", "ธนพล", "มีสุข", "ผู้จัดการแผนก IT", "dep-it", "role-dm"],
    ["e7", "E003", "กมล", "รัตนชัย", "ผู้จัดการทั่วไป", "dep-rb", "role-gm"],
    ["e8", "E017", "ประเสริฐ", "แสงทอง", "ช่างไฟฟ้า", "dep-mt", "role-tech"],
    // สถานการณ์ NCR: ผู้ตอบของแผนก RB (พนักงาน + ผจก.แผนก) และ ผจก.แผนก QA ผู้ลงนามลำดับแรก
    ...(ncr ? [
      ["e9", "E052", "มานพ", "ขึ้นรูปดี", "พนักงานแผนกขึ้นรูปยาง", "dep-rb", "role-staff"],
      ["e10", "E030", "สุภาพร", "ผลิตผล", "ผู้จัดการแผนกขึ้นรูปยาง", "dep-rb", "role-dm"],
      ["e11", "E020", "อรทัย", "มาตรฐาน", "ผู้จัดการแผนก QA", "dep-qa", "role-dm"],
    ] : []),
    ...(ncrLab ? [["e12", "E000", "ธิติ", "ผู้ดูแล", "ผู้ดูแลระบบ", "dep-it", "role-admin"]] : []),
  ].map(([id, employee_no, first_name, last_name, job_title, department_id, role_id], index) => ({
    id, employee_no, first_name, last_name, job_title, department_id, role_id, acting_role_id: null, manager_id: null,
    email: `${id}@example.test`, phone: "", is_active: true, is_master: false, auth_user_id: `u${index + 1}`,
  }));
  const ME = employees.find((row) => row.id === ME_ID) ?? employees[0];
  if (sandbox) ME.role_id = "role-admin";
  // ?master=1 = ผู้ใช้จำลองเป็นบัญชี master (admin ที่เห็นหน้า #/master) — migration 20261113010000_master_account.sql
  if (master) Object.assign(ME, { role_id: "role-admin", is_master: true });
  const personName = (id) => { const person = employees.find((row) => row.id === id); return person ? `${person.first_name} ${person.last_name}` : null; };
  // ชื่อเดียวกับ request_types.name_th บนฐานข้อมูลจริง (ตรวจ 2026-11-10) หน้าจอใน harness จึงเห็นชื่อเดียวกับผู้ใช้จริง
  const request_types = [
    ["t-mt", "MT_REPAIR", "MT", "ใบคำร้อง/แจ้งซ่อม MT", "งานซ่อมเครื่องจักรและอาคาร", true, "dep-mt"],
    ["t-mg", "MANAGEMENT", "MG", "ใบคำร้องถึงฝ่ายบริหาร", "หนังสือภายในถึงผู้บริหาร", false, null],
    ["t-ncr", "NCR_CAR", "NCR", "NCR/CAR", "รายงานสินค้าไม่เป็นไปตามข้อกำหนด", false, "dep-qa"],
    ["t-it", "IT_REPAIR", "IT", "ใบแจ้งซ่อม IT", "อุปกรณ์และสิทธิ์ระบบ", false, "dep-it"],
  ].map(([id, code, prefix, name_th, description, uses_repair_workflow, owning_department_id], index) => ({
    id, code, prefix, name_th, description, uses_repair_workflow, owning_department_id, form_schema: code === "MANAGEMENT" ? { fields: ["attachment_note"] } : null, is_active: true, sort_order: index + 1,
  }));
  // ขั้นอนุมัติของคำร้องที่สร้างใหม่: ขั้นแรกเป็นของผู้ใช้จำลองเสมอ ใบใหม่จึงเข้าคิวให้ลองกดต่อได้ทันที
  const NEW_REQUEST_STEPS = {
    // ใบแจ้งซ่อมใหม่ย่อเหลือขั้นสุดท้ายของระบบจริง (ผู้จัดการทั่วไป) อนุมัติแล้วเข้า "รอมอบหมายช่าง" ทันที ไม่มีขั้นรับงาน
    MT_REPAIR: [["ผู้จัดการทั่วไป", ME_ID]],
    MANAGEMENT: [["หัวหน้าแผนกต้นสังกัดพิจารณา", ME_ID], ["ผู้จัดการโรงงานพิจารณา", "e5"]],
    IT_REPAIR: [["หัวหน้าแผนกผู้แจ้งอนุมัติ", ME_ID], ["ผู้จัดการแผนก IT อนุมัติ", "e6"]],
  };

  const db = {
    roles, departments, machines, employees, request_types,
    requests: [], approval_steps: [], request_status_history: [], request_attachments: [], request_technicians: [],
    request_verifications: [], request_comments: [], request_progress_steps: [], request_expected_date_changes: [], request_edits: [], notifications: [],
    company_holidays: [], ncr_reports: [], ncr_edit_history: [], ncr_defect_types: [], ncr_losses: [], ncr_outcomes: [],
  };
  // รูปแนบตัวอย่างเป็น SVG ใน data: URL (CSP ของ index.html อนุญาต img-src data:) ไฟล์ที่อัปโหลดจริงในหน้าได้ blob: URL ของไฟล์นั้น
  const files = new Map();
  const svgImage = (label, color) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${color}"/><text x="320" y="250" font-family="sans-serif" font-size="34" text-anchor="middle" fill="#fff">${label}</text></svg>`)}`;

  function seedRequest(spec) {
    const type = request_types.find((row) => row.code === spec.type);
    const machine = machines.find((row) => row.id === spec.machine);
    const createdAt = ago(spec.created);
    const request = {
      id: spec.id, request_no: spec.no, request_type_id: type.id, title: spec.title, description: spec.description, status: spec.status,
      priority: spec.priority ?? "normal", created_at: createdAt, submitted_at: createdAt, updated_at: createdAt, needed_date: null,
      requester_id: spec.requester, requester_name: personName(spec.requester), assignee_id: spec.assignee ?? null,
      department_id: spec.department ?? employees.find((row) => row.id === spec.requester).department_id,
      current_step: spec.currentStep ?? 1, approved_at: spec.currentStep === 0 ? createdAt : null, details: spec.details ?? {}, cc_department_ids: spec.cc ?? [],
      machine_id: machine?.id ?? null, machine_code: machine?.code ?? null, machine_name: machine?.name ?? null,
      doc_type: type.uses_repair_workflow ? "repair" : null, is_urgent: Boolean(spec.urgent), ...(spec.extra ?? {}),
    };
    db.requests.push(request);
    spec.steps.forEach(([step_name, approver, status, actedDays, comment], index) => db.approval_steps.push({
      id: `${spec.id}-s${index + 1}`, request_id: spec.id, step_order: index + 1, step_name, approver_employee_id: approver,
      approver_role_id: null, approver_department_id: null, status, acted_by: status === "pending" ? null : approver,
      acted_at: actedDays === undefined ? null : ago(actedDays), comment: comment ?? null, created_at: createdAt,
    }));
    [[null, "pending_approval", spec.requester, spec.created], ...(spec.history ?? [])].forEach(([from_status, to_status, changed_by, days, note], index) => {
      db.request_status_history.push({ id: `${spec.id}-h${index + 1}`, request_id: spec.id, from_status, to_status, changed_by, note: note ?? null, created_at: ago(days) });
    });
    (spec.files ?? []).forEach(([file_name, color], index) => {
      const storage_path = `${spec.id}/${index + 1}-mock.svg`;
      files.set(storage_path, svgImage(file_name, color));
      db.request_attachments.push({ id: `${spec.id}-a${index + 1}`, request_id: spec.id, file_name: `${file_name}.svg`, storage_path, content_type: "image/svg+xml", size_bytes: 48213 + index * 1024, uploader_id: spec.requester, created_at: ago(spec.created - 0.01) });
    });
    (spec.techs ?? []).forEach((technician_id) => db.request_technicians.push({ id: newId("request_technicians"), request_id: spec.id, technician_id }));
  }

  if (!empty && !ncr) {
    seedRequest({
      id: "req-mt-0412", no: "MT-2569-0412", type: "MT_REPAIR", title: "แจ้งซ่อมเครื่องฉีดยาง HCM-03 น้ำมันไฮดรอลิกรั่ว", priority: "high", urgent: true,
      description: "น้ำมันไฮดรอลิกรั่วบริเวณกระบอกสูบด้านซ้าย หยดลงพื้นตลอดกะ ต้องหยุดเครื่องเติมน้ำมันทุก 2 ชั่วโมง",
      status: "pending_approval", requester: "e4", machine: "m-hcm03", created: 1, currentStep: 2,
      // ลำดับเดียวกับฐานข้อมูลจริง: ผู้จัดการโรงงาน → ผู้จัดการทั่วไป แล้วหัวหน้าซ่อมบำรุงมอบหมายช่าง (ไม่มีขั้นรับงาน)
      // ผู้ใช้จำลองถือขั้นผู้จัดการทั่วไปไว้ทดลองแถบตัดสินใจ (ในระบบจริงขั้นนี้เป็นของผู้จัดการทั่วไป)
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 0.8, "อนุมัติ ให้ซ่อมด่วนก่อนกะดึก"], ["ผู้จัดการทั่วไป", ME_ID, "pending"]],
      files: [["น้ำมันรั่วใต้กระบอกสูบ", "#9a3412"], ["ป้ายเครื่อง HCM-03", "#1e3a8a"]],
    });
    seedRequest({
      id: "req-ncr-0088", no: "NCR-2569-0088", type: "NCR_CAR", title: "NCR ยางขอบไม่เต็ม ล็อต RB-1103",
      description: "ตรวจพบชิ้นงานขอบไม่เต็ม 120 ชิ้นจาก 2,400 ชิ้น ในล็อต RB-1103 กะเช้า แม่พิมพ์เบอร์ 4",
      status: "pending_approval", requester: "e3", created: 2, currentStep: 2,
      steps: [["ผู้จัดการโรงงานตรวจสอบ", "e5", "approved", 1.5, "ส่งให้แผนกที่เกี่ยวข้องรับทราบและหาสาเหตุ"], ["ผู้จัดการแผนกที่รับผิดชอบรับทราบ", ME_ID, "pending"], ["ผู้จัดการทั่วไปปิด NCR", "e7", "pending"]],
      files: [["ชิ้นงานขอบไม่เต็ม", "#0f766e"]],
    });
    seedRequest({
      id: "req-it-0057", no: "IT-2569-0057", type: "IT_REPAIR", title: "คอมพิวเตอร์ห้องซ่อมบำรุงเปิดไม่ติด",
      description: "กดปุ่มเปิดแล้วไฟไม่ขึ้น ใช้บันทึกใบงานซ่อมไม่ได้", status: "pending_approval", requester: ME_ID, created: 3, currentStep: 2,
      details: { asset_code: "PC-MT-04", location: "อาคาร 1 ห้องซ่อมบำรุง", impact: "ช่าง 3 คนบันทึกใบงานไม่ได้" },
      steps: [["หัวหน้าแผนกผู้แจ้งอนุมัติ", ME_ID, "approved", 2.9], ["ผู้จัดการแผนก IT อนุมัติ", "e6", "pending"]],
    });
    seedRequest({
      id: "req-mg-0019", no: "MG-2569-0019", type: "MANAGEMENT", title: "ขออนุมัติปรับกะทำงานช่วงปีใหม่ 2570",
      description: "ขอปรับกะทำงานวันที่ 29–31 ธันวาคม เป็นกะเดียว 08:00–17:00 เพื่อให้พนักงานเดินทางกลับภูมิลำเนา",
      status: "approved", requester: ME_ID, created: 6, currentStep: 0, cc: ["dep-rb", "dep-qa"],
      steps: [["ผู้จัดการโรงงานพิจารณา", "e5", "approved", 5, "เห็นควรอนุมัติ"], ["ผู้จัดการทั่วไปพิจารณา", "e7", "approved", 4]],
      history: [["pending_approval", "approved", "e7", 4]],
      files: [["ตารางกะใหม่", "#6d28d9"]],
    });
    seedRequest({
      id: "req-mt-0405", no: "MT-2569-0405", type: "MT_REPAIR", title: "สายพานลำเลียง CV-02 ขาด",
      description: "สายพานขาดตรงรอยต่อ ต้องขนชิ้นงานด้วยมือ", status: "pending_assign", requester: "e4", machine: "m-cv02", created: 4, currentStep: 0,
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 3.8], ["ผู้จัดการทั่วไป", "e7", "approved", 3.5]],
      history: [["pending_approval", "pending_assign", "e7", 3.5]],
    });
    seedRequest({
      id: "req-mt-0401", no: "MT-2569-0401", type: "MT_REPAIR", title: "เครื่องผสมยาง MX-01 มอเตอร์ร้อนผิดปกติ",
      description: "อุณหภูมิมอเตอร์ขึ้นถึง 95 องศาหลังเดินเครื่อง 1 ชั่วโมง", status: "assigned", requester: "e4", machine: "m-mx01", created: 5, currentStep: 0,
      assignee: ME_ID, techs: [ME_ID, "e2"], extra: { work_expected_date: ago(-2).slice(0, 10), execution_plan: "use_existing", inspector_opinion: "self_repair" },
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 4.8], ["ผู้จัดการทั่วไป", "e7", "approved", 4.5]],
      history: [["pending_approval", "pending_assign", "e7", 4.5], ["pending_assign", "assigned", ME_ID, 4.4]],
    });
    seedRequest({
      id: "req-mt-0398", no: "MT-2569-0398", type: "MT_REPAIR", title: "ปั๊มลมห้องซ่อม CMP-01 แรงดันตก",
      description: "แรงดันลมตกเหลือ 4 บาร์ เครื่องมือลมใช้งานไม่ได้", status: "in_progress", requester: "e2", machine: "m-cmp01", created: 7, currentStep: 0,
      assignee: "e2", techs: ["e2", ME_ID], extra: { work_expected_date: ago(-1).slice(0, 10), execution_plan: "need_purchase", inspector_opinion: "buy_parts" },
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 6.8], ["ผู้จัดการทั่วไป", "e7", "approved", 6.5]],
      history: [["pending_approval", "pending_assign", "e7", 6.5], ["pending_assign", "assigned", ME_ID, 6.4], ["assigned", "in_progress", "e2", 6]],
    });
    seedRequest({
      id: "req-mt-0390", no: "MT-2569-0390", type: "MT_REPAIR", title: "ไฟส่องสว่างอาคาร 2 ดับครึ่งแถว",
      description: "โคมไฟแถว B ดับ 6 โคม", status: "pending_verify", requester: ME_ID, machine: "m-ltb2", created: 9, currentStep: 0,
      assignee: "e8", techs: ["e8"], extra: { execution_plan: "immediate", inspector_opinion: "self_repair", cause_analysis: "บัลลาสต์เสื่อมสภาพ", parts_used: "บัลลาสต์ 36W 6 ตัว" },
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 9.1], ["ผู้จัดการทั่วไป", "e7", "approved", 8.8]],
      history: [["pending_approval", "pending_assign", "e7", 8.8], ["pending_assign", "assigned", ME_ID, 8.7], ["assigned", "in_progress", "e8", 8], ["in_progress", "pending_verify", "e8", 0.5]],
    });
    // ใบที่ปิดงานแล้ว มีซ่อมซ้ำหลังตรวจไม่ผ่าน 1 รอบ: ท้ายประวัติเอกสารแสดงเวลาซ่อม (รวมทุกรอบ) และเวลารวมทั้งใบ
    seedRequest({
      id: "req-mt-0385", no: "MT-2569-0385", type: "MT_REPAIR", title: "สายพานเครื่องบดยาง GR-02 ขาด",
      description: "สายพานขาด", status: "completed", requester: ME_ID, machine: "m-cv02", created: 12, currentStep: 0,
      assignee: "e8", techs: ["e8"], extra: { completed_at: ago(9), execution_plan: "immediate", inspector_opinion: "self_repair", cause_analysis: "สายพานหมดอายุ", parts_used: "สายพาน B-62 1 เส้น" },
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 11.9], ["ผู้จัดการทั่วไป", "e7", "approved", 11.8]],
      history: [["pending_approval", "pending_assign", "e7", 11.8], ["pending_assign", "assigned", ME_ID, 11.7], ["assigned", "in_progress", "e8", 11.7], ["in_progress", "pending_verify", "e8", 11.65],
        ["pending_verify", "assigned", ME_ID, 11], ["assigned", "in_progress", "e8", 10.5], ["in_progress", "pending_verify", "e8", 10.48], ["pending_verify", "completed", ME_ID, 9]],
    });
    // ผู้แจ้งแก้ไขรายละเอียดใบที่ส่งแล้ว: (1) ใบแจ้งซ่อม MT ที่ยังไม่มีมติ (2) ใบถึงฝ่ายบริหารที่ขอข้อมูลเพิ่มหลังขั้นแรกอนุมัติ
    // (3) ใบที่มีขั้นอนุมัติแล้ว แก้ไม่ได้ (มีประวัติการแก้ไขจากก่อนอนุมัติ ให้เห็นป้าย "แก้ไขแล้ว")
    seedRequest({
      id: "req-mt-edit-1", no: "MT-2569-0410", type: "MT_REPAIR", title: `${machines.find((row) => row.id === "m-hcm03").name} — ลมรั่วที่ข้อต่อท่อด้านซ้าย`,
      description: "ลมรั่วที่ข้อต่อท่อด้านซ้าย ได้ยินเสียงฟู่ตลอดกะ", status: "pending_approval", requester: ME_ID, machine: "m-hcm03", created: 2.2, currentStep: 1,
      extra: { needed_date: ago(-5).slice(0, 10) },
      steps: [["ผู้จัดการโรงงาน", "e5", "pending"], ["ผู้จัดการทั่วไป", "e7", "pending"]],
    });
    seedRequest({
      id: "req-mg-edit-1", no: "MG-2569-0017", type: "MANAGEMENT", title: "ขออนุมัติจัดซื้อพัดลมระบายอากาศโรงงาน 2", requester: ME_ID, created: 2.4, currentStep: 2,
      description: "ขออนุมัติจัดซื้อพัดลมระบายอากาศ 4 ตัวสำหรับโรงงาน 2 เพื่อลดความร้อนในพื้นที่ผลิตช่วงบ่าย", status: "more_info",
      details: { attachment_note: "ใบเสนอราคา 2 ฉบับ" },
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 1.5, "อนุมัติ ขอให้แนบใบเสนอราคาครบ"], ["ผู้จัดการทั่วไป", "e7", "more_info", 0.5, "ขอรายละเอียดงบประมาณเพิ่ม"]],
      history: [["pending_approval", "more_info", "e7", 0.5, "ขอรายละเอียดงบประมาณเพิ่ม"]],
    });
    seedRequest({
      id: "req-mg-edit-2", no: "MG-2569-0018", type: "MANAGEMENT", title: "ขอใช้ห้องประชุมใหญ่จัดอบรมความปลอดภัย", requester: ME_ID, created: 3, currentStep: 2,
      description: "ขอใช้ห้องประชุมใหญ่วันศุกร์หน้า เวลา 13:00–16:00 สำหรับอบรมความปลอดภัยประจำปี", status: "pending_approval",
      details: { attachment_note: "กำหนดการอบรม" },
      steps: [["ผู้จัดการโรงงาน", "e5", "approved", 1.8, "อนุมัติ"], ["ผู้จัดการทั่วไป", "e7", "pending"]],
    });
    db.request_edits.push({
      id: "req-mg-edit-2-edit-1", request_id: "req-mg-edit-2", edited_by: ME_ID, status_at_edit: "pending_approval", after_step_name: null,
      old_values: { description: "ขอใช้ห้องประชุมใหญ่วันศุกร์ เวลา 13:00–16:00" },
      new_values: { description: "ขอใช้ห้องประชุมใหญ่วันศุกร์หน้า เวลา 13:00–16:00 สำหรับอบรมความปลอดภัยประจำปี" }, created_at: ago(2.5),
    });
    // วันหยุดบริษัทตัวอย่าง (วันธรรมดาวันแรกที่ไม่ใช่วันอาทิตย์ในช่วง 3–7 วันก่อน) ให้เห็นว่าเวลาทำงานไม่นับวันนี้
    const bangkokDay = (days) => new Date(Date.parse(ago(days)) + 7 * 3600000);
    // และอีกวันในช่วง 10–11 วันก่อน ซึ่งอยู่ระหว่างแจ้ง → ปิดงานของ MT-2569-0385 (เวลารวมทั้งใบท้ายประวัติเอกสาร)
    const holidayAgo = [3, 4, 5, 6, 7].find((days) => bangkokDay(days).getUTCDay() !== 0);
    const olderHolidayAgo = [10, 11].find((days) => bangkokDay(days).getUTCDay() !== 0);
    db.company_holidays.push(
      { id: "hol-mock-1", holiday_date: bangkokDay(holidayAgo).toISOString().slice(0, 10), name_th: "วันหยุดบริษัท (ตัวอย่าง)", created_by: ME_ID, created_at: ago(30) },
      { id: "hol-mock-2", holiday_date: bangkokDay(olderHolidayAgo).toISOString().slice(0, 10), name_th: "วันหยุดบริษัท (ตัวอย่าง 2)", created_by: ME_ID, created_at: ago(30) },
    );
    // ?ganttdemo=1 (แผนผลิต): วันหยุดบริษัทข้างหน้าอีก 3 วัน (ไม่ใช่วันอาทิตย์ ภายใน 3 สัปดาห์) ให้เห็นแถบวันหยุดในแผนผัง · ชุดเดิมด้านบนคงไว้
    if (ganttDemo) {
      const ahead = (days) => new Date(startedAt + days * DAY + 7 * 3600000);
      [5, 12, 17].forEach((days, index) => {
        let step = days;
        while (ahead(step).getUTCDay() === 0) step += 1;
        db.company_holidays.push({ id: `hol-mock-gantt-${index + 1}`, holiday_date: ahead(step).toISOString().slice(0, 10), name_th: `วันหยุดบริษัท (ตัวอย่างแผนผลิต ${index + 1})`, created_by: ME_ID, created_at: ago(30) });
      });
    }
    // NCR อยู่ตาราง ncr_reports แยกจากคำร้อง (modules/module-ncr.js) — หน้าหลักดึงใบที่ถึงขั้นของผู้ใช้และใบที่ผู้ใช้ออก
    // แถวเก็บ ncr_responsibilities ที่หน้าเว็บ embed ไว้ในตัว (expand ไม่ต้องต่อให้)
    const dateOnly = (days) => ago(days).slice(0, 10);
    // ช่องที่หน้ารายละเอียด NCR แสดงในส่วนที่ 1–2 (หน้าหลักใช้แค่เลขที่ ชื่อสินค้า สถานะ และผู้รับผิดชอบ)
    const ncrPart1 = (description, qtyTotal, qtyDefect) => ({ unit: "ชิ้น", source: "in_process", qty_total: qtyTotal, qty_defect: qtyDefect, description, dispositions: ["sort"], causes: [], defect_type: { name_th: "ขนาดผิด" }, reporter_department: { code: "QA" } });
    db.ncr_reports.push(
      // แผนก MT ของผู้ใช้จำลองต้องตอบ และเลยกำหนดตอบแล้ว → คิว "ต้องจัดการ"
      { id: "ncr-mock-1", ncr_no: "QA052/26", status: "awaiting_response", product_name: "ซีลยางปั๊มลม CMP-01", reporter_id: "e3", issue_date: dateOnly(7), response_due: dateOnly(2),
        ...ncrPart1("ซีลยางรั่วซึมหลังประกอบเข้าปั๊มลม วัดความหนาได้ 2.6 มม. สเปค 3.0±0.2 มม.", 200, 14),
        prevention: null, signoff_qa_at: null, signoff_factory_at: null, created_at: ago(7), updated_at: ago(3), ncr_responsibilities: [{ share: 1, department_id: "dep-mt", responder_id: null, department: { code: "MT" } }] },
      // ผู้ใช้จำลองออกเอง รอ QA ติดตามผล → "ใบของฉันที่ยังไม่จบ"
      { id: "ncr-mock-2", ncr_no: "QA049/26", status: "awaiting_followup", product_name: "ยางรองแท่นเครื่อง ล็อต RB-1098", reporter_id: ME_ID, issue_date: dateOnly(10), response_due: dateOnly(5),
        ...ncrPart1("ยางรองแท่นเครื่องมีฟองอากาศที่ผิว พบระหว่างประกอบแท่นเครื่องปั๊มลม", 120, 9),
        root_cause: "แม่พิมพ์ระบายอากาศอุดตัน", correction: "ล้างช่องระบายอากาศและคัดแยกชิ้นงาน", causes: ["machine"],
        prevention: "ตรวจแม่พิมพ์ทุกต้นกะ", signoff_qa_at: null, signoff_factory_at: null, created_at: ago(10), updated_at: ago(1), ncr_responsibilities: [{ share: 1, department_id: "dep-rb", responder_id: null, department: { code: "RB" } }] },
    );
    db.notifications.push(
      { id: "n1", recipient_id: ME_ID, request_id: "req-mt-0412", title: "MT-2569-0412 รอคุณอนุมัติ", body: "แจ้งซ่อมเครื่องฉีดยาง HCM-03 น้ำมันไฮดรอลิกรั่ว", kind: "approval", action_url: null, read_at: null, created_at: ago(0.8) },
      { id: "n2", recipient_id: ME_ID, request_id: "req-ncr-0088", title: "NCR-2569-0088 รอคุณรับทราบ", body: "NCR ยางขอบไม่เต็ม ล็อต RB-1103", kind: "approval", action_url: null, read_at: null, created_at: ago(1.5) },
    );
  }

  // ---- สถานการณ์ NCR (?ncr=1): NCR ครบทุกขั้นของ workflow และทุกบทบาท เก็บลง storage (คีย์ mnp-harness-ncr) ----
  // แถว ncr_reports เก็บความสัมพันธ์ที่หน้าเว็บ embed (ncr_responsibilities, defect_type, reporter_department) ไว้ในตัว
  const NCR_KEY = ncrLab ? "mnp-harness-ncrlab" : "mnp-harness-ncr";
  const NCR_TABLES = ["ncr_reports", "ncr_status_history", "ncr_info_requests", "ncr_edit_history"];
  const bangkokDate = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
  const addDays = (date, days) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };
  const deptCode = (id) => departments.find((row) => row.id === id)?.code ?? null;
  const responsibility = (departmentId, responderId = null, share = 1) => ({ share, department_id: departmentId, responder_id: responderId, department: { code: deptCode(departmentId), name_th: departments.find((row) => row.id === departmentId)?.name_th ?? "" } });
  const NCR_DEFECT_TYPES = [["dimension", "ขนาดผิด"], ["bubble", "ฟองอากาศ/ผิวไม่เรียบ"], ["short_fill", "ขอบไม่เต็ม"], ["other", "อื่นๆ"]]
    .map(([code, name_th], index) => ({ id: `dt-${code}`, code, name_th, is_active: true, sort_order: index + 1 }));
  let ncrSeq = 100;
  function ncrSeed() {
    const today = bangkokDate(startedAt);
    const report = (no, status, product, reporter, issuedDaysAgo, extra = {}) => {
      const issue_date = addDays(today, -issuedDaysAgo);
      const reporterRow = employees.find((row) => row.id === reporter);
      return {
        id: `ncr-${no.replace("/", "-")}`, ncr_no: no, form_code: "QA02-FM01", status, is_test: false, product_name: product, product_code: null, customer_name: null, po_no: null, lot_no: null,
        reporter_id: reporter, reporter_department_id: reporterRow.department_id, reporter_department: { code: deptCode(reporterRow.department_id) },
        issue_date, response_due: addDays(issue_date, 5), unit: "ชิ้น", source: "in_process", qty_total: 200, qty_sampled: 50, qty_defect: 12, qty_returned: 0,
        defect_type_id: "dt-dimension", defect_type: { code: "dimension", name_th: "ขนาดผิด" }, description: `${product} ไม่ได้ตามสเปค พบระหว่างตรวจในกระบวนการ`,
        dispositions: [], disposition_note: null, disposed_by: null, disposed_at: null, causes: [], root_cause: null, correction: null, correction_due: null,
        prevention: null, prevention_due: null, responded_by: null, responded_at: null, followup_note: null, followed_up_by: null, followed_up_at: null,
        signoff_qa_by: null, signoff_qa_at: null, signoff_factory_by: null, signoff_factory_at: null, signoff_gm_by: null, signoff_gm_at: null, closed_at: null,
        cancelled_by: null, cancelled_at: null, cancel_reason: null, created_at: ago(issuedDaysAgo), updated_at: ago(Math.max(0, issuedDaysAgo - 1)), ncr_responsibilities: [],
        ...extra,
      };
    };
    const disposed = (departments_, days) => ({ dispositions: ["sort"], disposed_by: "e5", disposed_at: ago(days), ncr_responsibilities: departments_ });
    const answered = (days, prevention) => ({ causes: ["machine"], root_cause: "แม่พิมพ์สึก ระยะเปิดปิดคลาดเคลื่อน", correction: "ปรับตั้งแม่พิมพ์และคัดแยกชิ้นงาน", responded_by: "e10", responded_at: ago(days), prevention });
    const rows = [
      report("QA060/26", "awaiting_disposition", "ปะเก็นยางฝาถัง TK-200", "e9", 1),
      report("QA058/26", "awaiting_response", "ซีลยางปั๊มลม CMP-01", "e3", 8, { ...disposed([responsibility("dep-rb")], 7) }),
      report("QA057/26", "awaiting_response", "ยางกันกระแทกประตู DR-15", "e3", 3, { ...disposed([responsibility("dep-rb", "e9", 0.5), responsibility("dep-mt", null, 0.5)], 2) }),
      report("QA055/26", "awaiting_followup", "ท่อยางน้ำมัน HS-08", "e1", 9, { ...disposed([responsibility("dep-rb")], 8), ...answered(5, null) }),
      report("QA053/26", "awaiting_followup", "โอริงยาง OR-32", "e9", 10, { ...disposed([responsibility("dep-rb")], 9), ...answered(6, "ตรวจแม่พิมพ์ทุกต้นกะ บันทึกในใบตรวจเครื่อง") }),
      report("QA050/26", "awaiting_signoff", "ยางรองแท่นเครื่อง ล็อต RB-1098", "e1", 14, { ...disposed([responsibility("dep-rb")], 13), ...answered(10, "เปลี่ยนรอบล้างช่องระบายอากาศเป็นทุกวัน"), followed_up_by: "e3", followed_up_at: ago(2) }),
      report("QA048/26", "awaiting_signoff", "บูชยางช่วงล่าง BS-21", "e3", 16, { ...disposed([responsibility("dep-rb")], 15), ...answered(12, "เพิ่มจุดตรวจขนาดหลังอบ"), followed_up_by: "e3", followed_up_at: ago(4), signoff_qa_by: "e11", signoff_qa_at: ago(3) }),
      report("QA046/26", "awaiting_signoff", "แผ่นยางรองพื้น MT-90", "e9", 18, { ...disposed([responsibility("dep-rb")], 17), ...answered(14, "อบรมพนักงานเรื่องการวางชิ้นงาน"), followed_up_by: "e3", followed_up_at: ago(6), signoff_qa_by: "e11", signoff_qa_at: ago(5), signoff_factory_by: "e5", signoff_factory_at: ago(4) }),
      report("QA045/26", "awaiting_info", "ยางขอบกระจก WS-40", "e3", 20, { ...disposed([responsibility("dep-rb")], 19), ...answered(15, "ตรวจความหนืดยางทุกล็อต"), followed_up_by: "e3", followed_up_at: ago(8), signoff_qa_by: "e11", signoff_qa_at: ago(7) }),
      report("QA040/26", "closed", "จุกยางขวด CP-05", "e9", 30, { ...disposed([responsibility("dep-rb")], 29), ...answered(25, "เปลี่ยนสูตรยาง"), followed_up_by: "e3", followed_up_at: ago(20), signoff_qa_by: "e11", signoff_qa_at: ago(19), signoff_factory_by: "e5", signoff_factory_at: ago(18), signoff_gm_by: "e7", signoff_gm_at: ago(17), closed_at: ago(17) }),
    ];
    // ?ncrlab=1: NCR ของยางที่พิมพ์ล็อตหลายแบบ (รูปแบบที่พบจริงใน lot_no) คู่กับผล MDR ของ ncrLabDemoTests
    //   QA066 มีผล Lab + ใกล้เคียง (ไม่มีโม่-เส้นนั้น) · QA065 ยังไม่มีผล Lab · QA064 สูตรพิมพ์ตก 0 (B005) · QA063 ล็อตอยู่ในรายละเอียด มียางไม่สุก · QA062 ไม่ใช่ล็อตยาง
    if (ncrLab) {
      rows.unshift(
        report("QA066/26", "awaiting_response", "ยางท่อน RB-50 แข็งกว่าสเปค", "e3", 2, { ...disposed([responsibility("dep-rb")], 1), lot_no: "B0005-19-11-26 1-2,3-1,2-1",
          description: "ความแข็ง 78 Shore A สเปค 70±5 พบจากการสุ่มตรวจก่อนเจียร 12 จาก 50 ท่อน" }),
        report("QA065/26", "awaiting_disposition", "ยางท่อน RB-65 ผิวเป็นคลื่น", "e9", 1, { lot_no: "B0007-27-11-26-1(1-1)" }),
        report("QA064/26", "awaiting_disposition", "ยางท่อน RB-50 มีฟองอากาศ", "e3", 1, { lot_no: "B005-19-11-26 1-2" }),
        report("QA063/26", "awaiting_response", "ยางแผ่นรองเครื่อง MT-90 เนื้อยางนิ่ม", "e3", 4, { ...disposed([responsibility("dep-rb")], 3), lot_no: null,
          description: "เนื้อยางนิ่มผิดปกติ กดแล้วไม่คืนตัว ใช้ยางล็อต B0009-20-11-26 2-2 พบ 12 จาก 200 ชิ้น" }),
        report("QA062/26", "awaiting_disposition", "ปลอกเหล็ก SL-12 ขนาดผิด", "e9", 1, { lot_no: "1297 ,1298" }),
      );
    }
    for (const row of rows) if (row.responded_at) Object.assign(row, { correction_due: row.response_due, prevention_due: addDays(row.response_due, 7) });
    // แก้ล่าสุด = การกระทำล่าสุดของใบ (หน้าหลักนับ "ค้างกี่วัน" จาก updated_at) · QA045/26 ถูกขอข้อมูลเพิ่ม 2 วันก่อน
    for (const row of rows) row.updated_at = [row.created_at, row.disposed_at, row.responded_at, row.followed_up_at, row.signoff_qa_at, row.signoff_factory_at, row.closed_at].filter(Boolean).sort().pop();
    rows.find((row) => row.ncr_no === "QA045/26").updated_at = ago(2);
    return {
      ncr_reports: rows,
      ncr_status_history: rows.map((row, index) => ({ id: index + 1, ncr_id: row.id, from_status: null, to_status: "awaiting_disposition", action: "issue", note: null, changed_by: row.reporter_id, changed_at: row.created_at })),
      ncr_edit_history: [],
      ncr_info_requests: [{ id: "info-1", ncr_id: "ncr-QA045-26", step: "factory", request_note: "ขอผลวัดความหนืดของล็อตที่ผลิตหลังปรับแก้", requested_by: "e5", requested_at: ago(2), answer_note: null, answered_by: null, answered_at: null }],
    };
  }
  function ncrPersist() {
    try { storage?.setItem?.(NCR_KEY, JSON.stringify({ seq: ncrSeq, ...Object.fromEntries(NCR_TABLES.map((table) => [table, db[table]])) })); } catch { warnOnce("ncr-storage", "[pilot harness] เก็บข้อมูล NCR ลง storage ไม่ได้ ข้อมูลอยู่ในหน่วยความจำของหน้านี้เท่านั้น"); }
  }
  if (ncr) {
    let saved = null;
    try { saved = JSON.parse(storage?.getItem?.(NCR_KEY) ?? "null"); } catch { saved = null; }
    const data = saved && NCR_TABLES.every((table) => Array.isArray(saved[table])) ? saved : ncrSeed();
    for (const table of NCR_TABLES) db[table] = data[table];
    ncrSeq = Number(data.seq) || ncrSeq;
    db.ncr_defect_types = NCR_DEFECT_TYPES;
    if (!saved) ncrPersist();
  }

  // ---- อ่าน: แถวที่ส่งกลับมีความสัมพันธ์ที่หน้าเว็บ embed ไว้ใน select ติดมาเสมอ (คอลัมน์เกินไม่มีผลกับหน้าเว็บ)
  const pick = (row, keys) => (row ? Object.fromEntries(keys.map((key) => [key, row[key]])) : null);
  function expand(table, row) {
    if (table === "employees") {
      return { ...row, role: pick(roles.find((item) => item.id === row.role_id), ["code", "name_th"]), department: pick(departments.find((item) => item.id === row.department_id), ["code", "name_th"]) };
    }
    if (table === "requests") {
      return {
        ...row,
        request_type: request_types.find((item) => item.id === row.request_type_id) ?? null,
        department: pick(departments.find((item) => item.id === row.department_id), ["code", "name_th"]),
        request_technicians: db.request_technicians.filter((item) => item.request_id === row.id).map((item) => ({ technician_id: item.technician_id })),
        approval_steps: db.approval_steps.filter((item) => item.request_id === row.id).map(({ step_order, step_name, status, acted_at }) => ({ step_order, step_name, status, acted_at: acted_at ?? null })),
        // ฐานข้อมูลจริงคืนประวัติสถานะซ้อนในแถวคำร้องได้ (แดชบอร์ด MT ใช้นับค้างในขั้น)
        request_status_history: db.request_status_history.filter((item) => item.request_id === row.id).map(({ to_status, created_at }) => ({ to_status, created_at })),
      };
    }
    if (table === "approval_steps") {
      const request = db.requests.find((item) => item.id === row.request_id);
      return { ...row, request: request ? expand("requests", request) : null };
    }
    return row;
  }

  const matchesIs = (value, expected) => (expected === null ? value === null || value === undefined : value === expected);
  const likeRegex = (pattern) => new RegExp(`^${String(pattern).replace(/\\([\\%_])|[.*+?^${}()|[\]\\]|%|_/g, (token, escaped) => (escaped ? `\\${escaped}` : token === "%" ? ".*" : token === "_" ? "." : `\\${token}`))}$`, "i");
  const FILTERS = {
    eq: (column, value) => (row) => row[column] === value,
    neq: (column, value) => (row) => row[column] !== value,
    gt: (column, value) => (row) => row[column] > value,
    gte: (column, value) => (row) => row[column] >= value,
    lt: (column, value) => (row) => row[column] < value,
    lte: (column, value) => (row) => row[column] <= value,
    in: (column, values) => (row) => (values ?? []).includes(row[column]),
    is: (column, value) => (row) => matchesIs(row[column], value),
    ilike: (column, pattern) => { const regex = likeRegex(pattern); return (row) => regex.test(String(row[column] ?? "")); },
    not: (column, operator, value) => { const inner = FILTERS[operator]?.(column, value); return inner ? (row) => !inner(row) : () => true; },
  };
  const ok = (data, count = null) => Promise.resolve({ data, error: null, count });
  const failed = (error) => Promise.resolve({ data: null, error: { message: error.code ?? error.message, code: error.code ?? "MOCK_ERROR", details: error.details ?? null }, count: null });

  function compare(left, right, ascending) {
    if (left === right) return 0;
    if (left === null || left === undefined) return 1;
    if (right === null || right === undefined) return -1;
    return (left < right ? -1 : 1) * (ascending ? 1 : -1);
  }

  function rowsOf(table) {
    if (!db[table]) {
      warnOnce(`table:${table}`, `[pilot harness] Supabase จำลองไม่มีตาราง "${table}" — คืนรายการว่าง`);
      db[table] = [];
    }
    return db[table];
  }

  function run(q) {
    const all = rowsOf(q.table);
    const matches = (row) => q.filters.every((test) => test(row));
    if (q.write === "insert") {
      const inserted = q.payload.map((row) => ({ id: newId(q.table), created_at: stamp(), ...row }));
      all.push(...inserted);
      return ok(q.returning ? clone(q.single ? inserted[0] : inserted) : null);
    }
    if (q.write === "update") {
      const updated = all.filter(matches);
      updated.forEach((row) => Object.assign(row, q.payload));
      return ok(q.returning ? clone(updated) : null);
    }
    if (q.write === "delete") {
      const removed = all.filter(matches);
      db[q.table] = all.filter((row) => !matches(row));
      return ok(q.returning ? clone(removed) : null);
    }
    let rows = all.filter(matches);
    for (const [column, ascending] of [...q.orders].reverse()) rows = [...rows].sort((left, right) => compare(left[column], right[column], ascending));
    const count = rows.length;
    if (q.limit !== null) rows = rows.slice(0, q.limit);
    if (q.head) return ok(null, count);
    const data = rows.map((row) => clone(expand(q.table, row)));
    if (q.single === "maybe") return ok(data[0] ?? null, q.count ? count : null);
    if (q.single === "one") return data.length === 1 ? ok(data[0]) : failed({ code: "PGRST116" });
    return ok(data, q.count ? count : null);
  }

  function query(table) {
    const q = { table, filters: [], orders: [], limit: null, head: false, count: false, single: null, write: null, payload: null, returning: false };
    const builder = {
      select(_columns, options = {}) {
        if (q.write) q.returning = true;
        if (options.head) q.head = true;
        if (options.count) q.count = true;
        return proxy;
      },
      order(column, { ascending = true } = {}) { q.orders.push([column, ascending]); return proxy; },
      limit(count) { q.limit = count; return proxy; },
      maybeSingle() { q.single = "maybe"; return proxy; },
      single() { q.single = "one"; return proxy; },
      insert(rows) { q.write = "insert"; q.payload = Array.isArray(rows) ? rows : [rows]; return proxy; },
      update(patch) { q.write = "update"; q.payload = patch; return proxy; },
      delete() { q.write = "delete"; return proxy; },
      then(resolve, reject) { return run(q).then(resolve, reject); },
    };
    const proxy = new Proxy(builder, {
      get(target, key) {
        if (key in target) return target[key];
        if (typeof key === "string" && FILTERS[key]) return (...args) => { q.filters.push(FILTERS[key](...args)); return proxy; };
        if (typeof key !== "string") return undefined;
        return () => { warnOnce(`method:${key}`, `[pilot harness] Supabase จำลองไม่รองรับ .${key}() — ไม่กรองตามเงื่อนไขนี้`); return proxy; };
      },
    });
    return proxy;
  }

  // ---- เขียน: RPC ที่หน้าเว็บใช้ในเส้นทางอนุมัติ สร้างคำร้อง และงานซ่อม
  const findRow = (table, id, code) => db[table].find((row) => row.id === id) ?? fail(code);
  const typeOf = (request) => request_types.find((row) => row.id === request.request_type_id);
  const stepsOf = (requestId) => db.approval_steps.filter((row) => row.request_id === requestId).sort((left, right) => left.step_order - right.step_order);
  function setStatus(request, to_status, note, at = stamp()) {
    db.request_status_history.push({ id: newId("request_status_history"), request_id: request.id, from_status: request.status, to_status, changed_by: ME_ID, note: note || null, created_at: at });
    Object.assign(request, { status: to_status, updated_at: at });
  }
  function nextRequestNo(prefix) {
    const head = `${prefix}-${YEAR}-`;
    const last = Math.max(0, ...db.requests.filter((row) => row.request_no.startsWith(head)).map((row) => Number(row.request_no.slice(head.length)) || 0));
    return `${head}${String(last + 1).padStart(4, "0")}`;
  }
  function textInRange(value, min, max, code) {
    const text = String(value ?? "").trim();
    if (text.length < min || text.length > max) fail(code);
    return text;
  }
  function createRequest(type, fields) {
    const at = stamp();
    const request = {
      id: newId("requests"), request_no: nextRequestNo(type.prefix), request_type_id: type.id, status: "pending_approval", priority: "normal",
      created_at: at, submitted_at: at, updated_at: at, needed_date: null, requester_id: ME_ID, requester_name: personName(ME_ID), assignee_id: null,
      department_id: ME.department_id, current_step: 1, details: {}, cc_department_ids: [], machine_id: null, machine_code: null, machine_name: null,
      doc_type: null, is_urgent: false, ...fields,
    };
    db.requests.push(request);
    NEW_REQUEST_STEPS[type.code].forEach(([step_name, approver], index) => db.approval_steps.push({
      id: newId("approval_steps"), request_id: request.id, step_order: index + 1, step_name, approver_employee_id: approver, approver_role_id: null,
      approver_department_id: null, status: "pending", acted_by: null, acted_at: null, comment: null, created_at: at,
    }));
    db.request_status_history.push({ id: newId("request_status_history"), request_id: request.id, from_status: null, to_status: "pending_approval", changed_by: ME_ID, note: null, created_at: at });
    return request.id;
  }
  const requireStatus = (request, statuses, code = "INVALID_TRANSITION") => { if (!statuses.includes(request.status)) fail(code); };

  // ---- ข้อมูลของ BOM (โมดูลทดสอบ #/bom): app_bom_master / app_bom_master_since / app_bom_save_master / app_bom_audit และ app_sandbox_purge_bom ----
  // อยู่ในหน่วยความจำและเก็บลง storage ของเครื่องที่เปิดหน้า (คีย์ mnp-harness-bom-master) รีเฟรชแล้วข้อมูลยังอยู่ · ไม่ได้เป็นฐานข้อมูลจริง
  // บังคับสัญญาเดียวกับ RPC จริง: ผู้ทำรายการ = บัญชีทดสอบที่เลือก (โหมดทดสอบ) หรือผู้ใช้จำลองเอง (นอกโหมดทดสอบ 20261130010000) · สิทธิ์ตามหมวดและตามช่องของผู้ทำรายการ:
  //   ฝ่ายวางแผน = admin ผู้จัดการแผนกขึ้นไป หรือแผนก PP ทำได้ทุกอย่าง · ST/WH นับคงคลังของใบร่าง · พนักงานแผนกของงานรายงานผล/เปลี่ยนสถานะงานของแผนกตน (RB ผูก WO) · ที่เหลืออ่านอย่างเดียว
  // ชนรายระเบียน: ทุกระเบียนจำเลขรุ่นที่แก้ล่าสุด (versions) · บันทึกชนเมื่อระเบียนที่แตะถูกผู้อื่นแก้/ลบหลัง p_base_version (BOM_STALE) ระเบียนอื่นไม่ขวาง
  // บันทึกคืนส่วนต่าง { version, changes: { <ชุด>: { upsert, delete } } } ตั้งแต่ p_base_version · ชุดสี/แพ็กเกจ/งานที่ลบจดเป็นหลุมฝังศพ (tombstones)
  // กฎของ BOM ใช้ bom-rules.js ที่หน้าโหลดไว้ (window.MNP_BOM_RULES) ถ้ามี
  // ข้อมูลจริงกับข้อมูลทดสอบแยกกันเหมือน is_test ของฐานข้อมูล: นอกโหมดทดสอบใช้คีย์ -real (โหมดทดสอบไม่เห็นข้อมูลจริง และกลับกัน)
  const BOM_KEY = sandbox ? "mnp-harness-bom-master" : "mnp-harness-bom-master-real";
  const PERSONA_KEY = "mnp-harness-persona";
  const BOM_LISTS = ["items", "compounds", "colors", "colorSets", "packages", "boms", "processes", "routings", "customers", "orders", "jobs", "stock", "stockMoves", "fgMoves", "rodLots", "rodMoves",
    "grConfig", "grPlans", "grRecords", "grAssignments", "rodRequests", "grHandovers", "orderRequests"];
  const BOM_ID = {
    items: (record) => record.code, compounds: (record) => record.code, colors: (record) => record.code, processes: (record) => record.code,
    boms: (record) => record.id, routings: (record) => record.id,
    colorSets: (record) => `${record.base}|${record.code}`, packages: (record) => `${record.base}|${record.code}`,
    customers: (record) => String(record.name ?? "").trim().toLowerCase(), orders: (record) => record.id, jobs: (record) => record.id,
    stock: (record) => record.itemCode, stockMoves: (record) => record.id, fgMoves: (record) => record.id, rodLots: (record) => record.id, rodMoves: (record) => record.id,
    grConfig: (record) => record.key ?? "gr", grPlans: (record) => record.jobId, grRecords: (record) => record.id, rodRequests: (record) => record.id, grHandovers: (record) => record.id,
    orderRequests: (record) => record.id, grAssignments: (record) => record.id,
  };
  // ลำดับของชุดที่หน้าเห็น (ตรงกับ app_bom_master): ใบสั่งผลิตใหม่สุดก่อน · งานเรียงตามใบ แผนก ชิ้นงาน เลขงาน · ชุดอื่นตามกุญแจ
  const bomCmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const BOM_ORDER = {
    orders: (a, b) => (Number(b.orderedAt) || 0) - (Number(a.orderedAt) || 0) || bomCmp(a.id, b.id),
    jobs: (a, b) => bomCmp(a.orderId, b.orderId) || bomCmp(a.dept, b.dept) || bomCmp(a.itemCode, b.itemCode) || bomCmp(a.id, b.id),
    stockMoves: (a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || bomCmp(a.id, b.id),
    fgMoves: (a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || bomCmp(a.id, b.id),
    rodLots: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || bomCmp(a.id, b.id),
    rodMoves: (a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || bomCmp(a.id, b.id),
    grRecords: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || bomCmp(a.id, b.id),
    rodRequests: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || bomCmp(a.id, b.id),
    grHandovers: (a, b) => (Number(a.sentAt) || 0) - (Number(b.sentAt) || 0) || bomCmp(a.id, b.id),
    orderRequests: (a, b) => (Number(a.requestedAt) || 0) - (Number(b.requestedAt) || 0) || bomCmp(a.id, b.id),
    grAssignments: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || bomCmp(a.id, b.id),
  };
  const bomSorter = (list) => BOM_ORDER[list] ?? ((a, b) => bomCmp(BOM_ID[list](a), BOM_ID[list](b)));
  const BOM_DELETABLE = ["colorSets", "packages", "jobs"];
  // หลุมฝังศพจำเป็นข้อมูล { list, base, code, version } · งานใช้ code เป็นเลขงาน (ส่งกลับเป็น { id })
  const graveKey = (row) => (row.list === "jobs" ? row.code : `${row.base}|${row.code}`);
  const targetKey = (list, target) => (list === "jobs" ? String(target?.id ?? "") : `${target?.base}|${target?.code}`);
  // กลุ่มวางแผน (private.bom_can_edit ของ 20261130010000): ผู้ช่วยผู้จัดการโรงงานขึ้นไปทุกแผนก · ผู้จัดการแผนกเฉพาะแผนกในสายผลิต
  const BOM_MANAGER_ROLES = ["assistant_factory_manager", "factory_manager", "general_manager"];
  const BOM_PRODUCTION_DEPTS = ["RB", "GR", "PT", "BG", "PK", "ST", "WH", "QA", "SR"];
  const ORDER_STATUSES = ["draft", "released", "in_progress", "completed", "cancelled"];
  const JOB_STATUSES = ["queued", "in_progress", "done", "hold"];
  const JOB_DEPTS = ["PK", "GR", "RB", "PT", "BG", "ST"];
  let bomMaster = null;
  // ?ganttdemo=1 (แผนผลิต · modules/gantt-pages.js) ใช้ชุดสาธิตเดียวกับ ?bomdemo=1 บวกใบสาธิตแผนผลิต (buildSeed { gantt: true }) และวันหยุดบริษัทข้างหน้า 3 วัน · ?bomdemo=1 อย่างเดียวได้ชุดเดิมทุกประการ
  //   เฟส 4 M1: บวกใบสาธิตของฝ่ายขาย (buildSeed { sales: true }) โดย DEMO-SA-03 กำหนดส่งคลังอีก 3 วัน (ใบที่เริ่มแล้ว จึงคาดว่าเสร็จหลังกำหนด = เห็นเครื่องหมายช้าที่วันเสร็จคาดการณ์ในหน้าฝ่ายขาย)
  //   และของซื้อ P-BOX-01 ในมือ 5 กล่องที่หลายใบต้องใช้ (งานของซื้อที่วัตถุดิบไม่พอบนแผนผัง) · สารเคมีที่ไม่พอ ดู rfGanttShortage
  const bomSeeded = bomDemo || ganttDemo || flowScale > 0; // ?flowscale=N (กระดานสถานะ / ผังสายการผลิต) ใช้ชุดสาธิตเดียวกัน + ใบสมมติ N ใบ (scripts/pilot-harness-flow-demo.mjs)
  let bomDemoDone = !bomSeeded; // ?bomdemo=1 / ?ganttdemo=1 ดู bomDemoSeed
  // รหัสรอบข้อมูล (bom_master_state.epoch): เปลี่ยนเฉพาะตอนล้างข้อมูลทดสอบ · ตัวนับ version ไม่ถูกตั้งกลับ
  const newEpoch = () => globalThis.crypto?.randomUUID?.() ?? `e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const freshBom = () => ({ version: 0, epoch: newEpoch(), ...Object.fromEntries(BOM_LISTS.map((list) => [list, []])), versions: Object.fromEntries(BOM_LISTS.map((list) => [list, {}])), tombstones: [], audit: [] });
  function bomLoad() {
    if (!bomMaster) {
      try { bomMaster = JSON.parse(storage?.getItem?.(BOM_KEY) ?? "null"); } catch { bomMaster = null; }
      if (!bomMaster || typeof bomMaster.version !== "number") bomMaster = freshBom();
      if (typeof bomMaster.epoch !== "string") bomMaster.epoch = newEpoch();
      for (const list of BOM_LISTS) if (!Array.isArray(bomMaster[list])) bomMaster[list] = [];
      bomMaster.versions = Object.fromEntries(BOM_LISTS.map((list) => [list, bomMaster.versions?.[list] ?? {}]));
      if (!Array.isArray(bomMaster.tombstones)) bomMaster.tombstones = [];
      if (!Array.isArray(bomMaster.audit)) bomMaster.audit = [];
    }
    bomDemoSeed();
    return bomMaster;
  }
  // ?bomdemo=1 (ต้นทุนเฟส 3): ฐานข้อมูล BOM จำลองที่ยังว่าง (ไม่มีชิ้นงาน) = ใส่ชุดสาธิตของ modules/bom-seed.js ครั้งเดียว (ตัวเลขสมมติทั้งหมด) ทุกระเบียนเป็นรุ่นเดียวกัน
  // ชุดสาธิตโหลดทีหลังสคริปต์นี้ จึงลองใหม่จนกว่าจะมี (แบบเดียวกับ ?rfdemo=1) · ใช้ดูหน้าต้นทุนต่อชิ้น หน้าตั้งค่าเป้า และโครงสร้างสินค้าบน localhost
  function bomDemoSeed() {
    if (bomDemoDone) return;
    // ?ganttdemo=1 บนเบราว์เซอร์ที่เคยเปิดชุดสาธิตอื่นไว้ (ยังไม่มีใบสาธิตแผนผลิต): เริ่มชุดสาธิตใหม่ให้ครบ (ฐานข้อมูลจำลองของ harness เท่านั้น)
    const reseed = (ganttDemo && bomMaster.items.length > 0 && !["DEMO-G01", "DEMO-SA-03"].every((id) => bomMaster.orders.some((order) => order.id === id)))
      // ชุดสาธิตที่ค้างจากก่อนมีใบสาธิตมอบหมายงานของ PT / BG / PK (DEMO-26009): เริ่มชุดสาธิตใหม่ (เฉพาะฐานข้อมูลที่เป็นชุดสาธิต)
      || (bomMaster.orders.some((order) => order.id === "DEMO-26008") && !bomMaster.orders.some((order) => order.id === "DEMO-26009"))
      // ?srscale=N (คลังยางเส้นยาว SR): ชุดสาธิตเพิ่มราว N ล็อตแยกหลายช่อง ดูหน้าการ์ดช่องเทียบปริมาณจริง · เริ่มใหม่ถ้าชุดเดิมมีล็อตน้อยกว่า
      || (srScale > 0 && bomMaster.items.length > 0 && (bomMaster.rodLots?.length ?? 0) < srScale)
      || (flowScale > 0 && bomMaster.items.length > 0 && bomMaster.orders.filter((order) => String(order.id).startsWith("FLOW-")).length < flowScale);
    // ชิ้นงานที่ชุดสาธิตของ RubberFlow ใส่ไว้ (rfDemo) ไม่นับ: ฐานยังถือว่าว่าง และคงชิ้นงานเหล่านั้นไว้
    const rfItems = bomMaster.items.filter((item) => item.rfDemo);
    if (bomMaster.items.length > rfItems.length && !reseed) { bomDemoDone = true; return; }
    const seedApi = globalThis.MNP_BOM_SEED;
    if (!seedApi?.buildSeed || !globalThis.MNP_BOM_RULES || !globalThis.MNP_BOM_ACTIONS) return;
    bomDemoDone = true;
    let demo = null;
    try { demo = seedApi.buildSeed(startedAt, { costTargets: true, assign: true, ...(srScale > 0 ? { srScale } : {}), ...(ganttDemo ? { gantt: true, sales: true } : {}) }); } catch { demo = null; }
    if (!demo) return;
    if (flowScale > 0) addFlowDemo(demo, startedAt, flowScale);
    if (ganttDemo) for (const order of demo.orders ?? []) if (order.id === "DEMO-SA-03") order.whDue = startedAt + 3 * DAY;
    if (reseed) bomMaster = freshBom();
    // มอบหมายงานสาธิต: พนักงานสาธิตของชุดสาธิต (B05 / GR-DEMO-2) ไม่ใช่บัญชีทดสอบ จึงโยงมอบหมายและผลรายวันของสองคนนี้ไปที่ persona-gr (พนักงาน) และ persona-grh (หัวหน้า) ให้เห็นงานของฉันทั้งสองบัญชี
    // PT / BG / PK โยงเฉพาะพนักงาน (persona-pt / bg / pk) · อีกคนคงชื่อสาธิตไว้เป็นงานที่รอหัวหน้ายืนยันปิด
    if (sandbox) {
      const personas = { B05: "persona-gr", "GR-DEMO-2": "persona-grh", B06: "persona-pt", B07: "persona-bg", "PK-DEMO-1": "persona-pk" };
      const nameOf = (id) => { const row = personaRows().find((entry) => entry.id === id); return row ? `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim() : ""; };
      for (const row of [...(demo.grAssignments ?? []), ...(demo.grRecords ?? [])]) if (personas[row.workerId]) { row.workerName = nameOf(personas[row.workerId]) || row.workerName; row.workerId = personas[row.workerId]; }
    }
    bomMaster.version += 1;
    for (const list of BOM_LISTS) {
      bomMaster[list] = clone(Array.isArray(demo[list]) ? demo[list] : []).sort(bomSorter(list));
      bomMaster.versions[list] = Object.fromEntries(bomMaster[list].map((record) => [BOM_ID[list](record), bomMaster.version]));
    }
    for (const item of rfItems) {
      if (bomMaster.items.some((row) => row.code === item.code)) continue;
      bomMaster.items.push(item);
      bomMaster.versions.items[item.code] = bomMaster.version;
    }
    if (rfItems.length) bomMaster.items.sort(bomSorter("items"));
    bomPersist();
  }
  function bomPersist() {
    try { storage?.setItem?.(BOM_KEY, JSON.stringify(bomMaster)); } catch { warnOnce("bom-storage", "[pilot harness] เก็บข้อมูล BOM ลง storage ไม่ได้ ข้อมูลอยู่ในหน่วยความจำของหน้านี้เท่านั้น"); }
  }
  // ที่หน้าเห็น (ตรงกับ app_bom_master): ไม่มีข้อมูลภายใน (versions / tombstones / audit)
  // grWorkers (แปรรูปยาง GR · 20261216010000): พนักงาน active ของแผนก GR ในโหมดนั้น มากับ snapshot เท่านั้น ส่วนต่างเป็นชุดว่างเสมอ
  const bomView = (current) => ({ version: current.version, epoch: current.epoch, ...Object.fromEntries(BOM_LISTS.map((list) => [list, bomOrdersOut(current, list, clone(current[list]).sort(bomSorter(list)))])), grWorkers: bomGrWorkers() });
  // snapshot แบบกระชับ (ตรงกับ app_bom_master_slim · 20270222010000): items / boms รูปตาราง { cols, opt, rows } และ BOM ไม่มี lines
  // ช่องตามลำดับคีย์ของ jsonb เหมือน SQL · ระเบียนของ harness เก็บตามที่ส่งมา (ไม่ครบทุกช่องเหมือนฐานข้อมูลจริง): ช่องที่บางระเบียนไม่มี และช่องที่มีเพิ่ม
  // (ต่อท้าย cols) เป็นช่องไม่บังคับ จึงแปลงกลับได้เท่ากับ app_bom_master ของ harness
  const BOM_SLIM_COLS = Object.freeze({
    items: { cols: ["uom", "code", "kind", "name", "group", "image", "active", "rubber", "weightG", "unitCost", "createdAt", "ownerDept", "updatedAt", "clonedFrom", "legacyCodes", "importedFrom"], opt: ["image", "unitCost", "clonedFrom", "importedFrom"] },
    boms: { cols: ["id", "note", "status", "itemCode", "revision", "changeLog", "createdAt", "createdBy", "ownerDept", "approvedAt", "approvedBy", "supersededAt"], opt: ["supersededAt"] },
  });
  const BOM_LINE_COLS = Object.freeze({ cols: ["qty", "uom", "note", "step", "flags", "scrapPct", "childCode", "consumerDept", "producerDept"], opt: ["step"] });
  function bomTable(records, { cols, opt }, skip = []) {
    const extra = [...new Set(records.flatMap((row) => Object.keys(row)))].filter((key) => !cols.includes(key) && !skip.includes(key));
    const all = [...cols, ...extra];
    const missing = cols.filter((key) => !opt.includes(key) && records.some((row) => row[key] === undefined));
    return { cols: all, opt: [...opt, ...missing, ...extra], rows: records.map((row) => all.map((key) => (row[key] === undefined ? null : row[key]))) };
  }
  function bomSlimView(current) {
    const view = bomView(current);
    return { ...view, slim: true, items: bomTable(view.items, BOM_SLIM_COLS.items), boms: bomTable(view.boms, BOM_SLIM_COLS.boms, ["lines"]) };
  }
  function bomLinesView(current, ids) {
    const view = bomView(current);
    const wanted = Array.isArray(ids) ? new Set(ids) : null;
    const picked = view.boms.filter((bom) => !wanted || wanted.has(bom.id)).map((bom) => [bom.id, Array.isArray(bom.lines) ? bom.lines : []]);
    const shape = bomTable(picked.flatMap(([, lines]) => lines), BOM_LINE_COLS); // ช่องชุดเดียวกันทุกใบ
    const boms = Object.fromEntries(picked.map(([id, lines]) => [id, lines.map((row) => shape.cols.map((key) => (row[key] === undefined ? null : row[key])))]));
    return { version: view.version, epoch: view.epoch, cols: shape.cols, opt: shape.opt, boms };
  }
  // ส่วนต่างตั้งแต่เวอร์ชัน since (ตรงกับ private.bom_delta): ครบทุกชุด delete มีเฉพาะชุดสี/แพ็กเกจ/งาน
  function bomDelta(current, since) {
    const changes = {};
    for (const list of BOM_LISTS) {
      const upsert = current[list].filter((row) => (current.versions[list][BOM_ID[list](row)] ?? 0) > since).sort(bomSorter(list));
      const deleted = current.tombstones.filter((row) => row.list === list && row.version > since).map((row) => (list === "jobs" ? { id: row.code } : { base: row.base, code: row.code }));
      changes[list] = { upsert: bomOrdersOut(current, list, clone(upsert)), delete: deleted };
    }
    changes.grWorkers = { upsert: [], delete: [] };
    return { version: current.version, epoch: current.epoch, changes };
  }

  // ---- บัญชีทดสอบ (persona) ของโหมดทดสอบ: เลือกที่แถบ "ทำหน้าที่เป็น" (app_sandbox_enter) แล้วสิทธิ์ของ BOM ตามแผนกของบัญชีนั้น ----
  // บัญชีแรกคือผู้ใช้จำลองเอง (admin) เหมือนเดิม · ที่เหลือเป็นพนักงานธรรมดา (role staff) ของแต่ละแผนก เพื่อลองสิทธิ์ว่าใครทำอะไรได้
  const PERSONA_SPECS = [
    ["persona-pp", "สมศรี", "วางแผน", "เจ้าหน้าที่วางแผน (PP)", "PP", "ฝ่ายวางแผน"],
    // ฝ่ายขาย (T-SA พนักงาน · T-SAH ผู้จัดการแผนก · โรงงาน ขั้น 8 · 20261226010000): เปิด / แก้ / ส่งใบสั่งผลิตของฝ่ายขาย ขอยกเลิก / แก้ใบหลังปล่อยผลิต ทะเบียนลูกค้า
    //   สิทธิ์เท่ากันทั้งสองบทบาท (private.bom_can_sell = แผนก SA ทุกบทบาท) · ไม่ใช่กลุ่มวางแผน (ปล่อยผลิต คำนวณ ตัดสินคำขอไม่ได้)
    ["persona-sa", "สุนิสา", "ขายดี", "พนักงานฝ่ายขาย (SA)", "SA", "ฝ่ายขาย"],
    ["persona-sah", "สมพร", "หัวหน้าฝ่ายขาย", "หัวหน้าฝ่ายขาย (SA)", "SA", "ฝ่ายขาย", "department_manager"],
    ["persona-rb", "ประยุทธ", "รีดยาง", "พนักงานแผนก RB", "RB", "ฝ่ายผลิต RB"],
    // หัวหน้าแผนก RB (ผู้จัดการแผนก): อนุมัติสูตร/ปล่อยผลิตของ RubberFlow ได้ · ตำแหน่งที่ 7 = รหัสบทบาท (ไม่ระบุ = พนักงาน staff)
    ["persona-rbh", "สุรีย์", "หัวหน้ารีด", "หัวหน้าแผนก RB", "RB", "ฝ่ายผลิต RB", "department_manager"],
    ["persona-gr", "มานี", "ตัดยาง", "พนักงานแผนก GR", "GR", "ฝ่ายผลิต GR"],
    // หัวหน้าแผนก GR (ผู้ช่วยผู้จัดการแผนก: ไม่อยู่ในกลุ่มวางแผน เหมือนบัญชีทดสอบ SBX-GR-AMGR): ตั้งค่าขั้นตอน / ตั้งขั้นตอนของงาน / บันทึกและแก้ผลของทุกคน / ส่งงานให้ PK (20261216010000)
    ["persona-grh", "วิไล", "หัวหน้าแปรรูป", "หัวหน้าแผนก GR (ผู้ช่วยผู้จัดการแผนก)", "GR", "ฝ่ายผลิต GR", "assistant_department_manager"],
    ["persona-st", "วิชัย", "คลังวัตถุดิบ", "พนักงานคลังวัตถุดิบ (ST)", "ST", "คลังวัตถุดิบ"],
    // หัวหน้าแผนก ST (ผู้จัดการแผนก): ปล่อยวัตถุดิบที่กักได้เหมือนหัวหน้า QA (private.material_release_ok · 20261221010000 · คำสั่งเจ้าของ 2026-11-24)
    //   แต่ไม่ได้ตัดสินล็อตที่กักของสายผลิตหรือยางเส้นยาวที่ SR กัก (หัวหน้า QA เท่านั้น)
    ["persona-sth", "ประสิทธิ์", "หัวหน้าคลังวัตถุดิบ", "หัวหน้าแผนกคลังวัตถุดิบ (ST)", "ST", "คลังวัตถุดิบ", "department_manager"],
    // SR = คลังยางเส้นยาวของ BOM (รับเข้าคลัง ตรวจขนาด รับนอกใบสั่ง ย้ายตำแหน่ง ปรับยอด จ่ายให้ GR · 20261202010000 / 20261204010000)
    // ใบส่งมอบ WIP ของ RubberFlow รับมอบโดยแผนก RB แล้ว (SR ดู RubberFlow ได้อย่างเดียว)
    ["persona-sr", "ศิริ", "รับมอบ", "พนักงานแผนก SR (คลังยางเส้นยาว)", "SR", "คลังยางเส้นยาว"],
    ["persona-wh", "สุดา", "คลังสินค้า", "พนักงานคลังสินค้า (WH)", "WH", "คลังสินค้า"],
    // หัวหน้าแผนก WH (ผู้จัดการแผนก): BOM นับเป็นบทบาท manager แต่แผนกคือ WH จึงรับเข้าคลัง/ส่งมอบสินค้าสำเร็จรูปได้เหมือนพนักงาน WH และย้อนรายการที่บันทึกผิดได้ (reverseFg · 20261128020000) ซึ่งพนักงาน WH ทำไม่ได้
    ["persona-whh", "ชัย", "หัวหน้าคลัง", "หัวหน้าแผนกคลังสินค้า (WH)", "WH", "คลังสินค้า", "department_manager"],
    // พนักงาน QA: บันทึกผลตรวจ กักล็อต / วัตถุดิบ · การตัดสินล็อตที่กักเป็นของหัวหน้า QA ตั้งแต่ 20261221010000 (persona-qah)
    ["persona-qa", "ธนา", "ตรวจสอบ", "เจ้าหน้าที่ QA (ตรวจคุณภาพ)", "QA", "ประกันคุณภาพ"],
    // หัวหน้าแผนก QA (ผู้จัดการแผนก เหมือน SBX-QA-MGR): ปล่อย / ตัดสินล็อตที่กักของสายผลิต ตัดสินยางเส้นยาวที่ SR กัก และปล่อยวัตถุดิบที่กัก (private.qa_head · 20261221010000)
    //   พนักงาน QA (persona-qa) ยังบันทึกผลตรวจ กัก และบันทึกผลบนล็อตที่ไม่ได้กักได้
    ["persona-qah", "อรุณี", "หัวหน้าตรวจสอบ", "หัวหน้าแผนก QA (ตรวจคุณภาพ)", "QA", "ประกันคุณภาพ", "department_manager"],
    // หัวหน้าแผนก PT / BG / PK (ผู้จัดการแผนก · T-PTH / T-BGH / T-PKH · โรงงาน ขั้น 7 · 20261224010000): ตั้งค่าขั้นตอนของแผนก ตั้งขั้นตอนของงาน บันทึก / แก้ผลของทุกคน
    //   ส่งงานให้ PK (PT / BG) · ย้อนการรับ / ส่งสินค้าให้ WH (PK) · ผู้จัดการแผนกในสายผลิตอยู่ในกลุ่มวางแผนของ BOM ด้วย (เหมือนฐานข้อมูล)
    ["persona-pth", "ประภา", "หัวหน้าฉีดพลาสติก", "หัวหน้าแผนก PT (ฉีดพลาสติก)", "PT", "ฝ่ายผลิต PT", "department_manager"],
    ["persona-bgh", "บุษบา", "หัวหน้าเย็บกระเป๋า", "หัวหน้าแผนก BG (เย็บกระเป๋า)", "BG", "ฝ่ายผลิต BG", "department_manager"],
    ["persona-pkh", "ปกรณ์", "หัวหน้าบรรจุ", "หัวหน้าแผนก PK (ประกอบและบรรจุ)", "PK", "ฝ่ายผลิต PK", "department_manager"],
    // ผู้จัดการโรงงาน / ผู้จัดการทั่วไป (ต้นทุนการผลิต): เห็นราคาและต้นทุนอ่านอย่างเดียว (บันทึกราคาไม่ได้) · บทบาท factory_manager / general_manager (ไม่ใช่ผู้จัดการแผนก) แผนกสมมติของโปรแกรมทดสอบ
    ["persona-fm", "ศิริพร", "วงศ์ใหญ่", "ผู้จัดการโรงงาน", "FM", "ผู้บริหารโรงงาน", "factory_manager"],
    ["persona-gm", "กมล", "รัตนชัย", "ผู้จัดการทั่วไป", "GM", "ผู้บริหาร", "general_manager"],
    // ผู้ช่วยผู้จัดการโรงงาน: เห็นโมดูลโรงงานทุกโมดูลแต่ไม่เห็นราคา/ต้นทุน (ใช้ลองกติกาซ่อนเมนู)
    ["persona-afm", "ธีรพงษ์", "ผู้ช่วยโรงงาน", "ผู้ช่วยผู้จัดการโรงงาน", "AF", "ผู้บริหารโรงงาน", "assistant_factory_manager"],
    // พนักงานแผนกผลิตที่เหลือ (PK บรรจุ · PT ฉีดพลาสติก · BG เย็บกระเป๋า): ลองรายงานผล / พักงานของแผนกตัวเอง และดูว่าแผนกอื่นทำแทนไม่ได้
    ["persona-pk", "ปรีชา", "บรรจุ", "พนักงานแผนก PK (บรรจุ)", "PK", "ฝ่ายผลิต PK"],
    ["persona-pt", "พิมพ์ใจ", "ฉีดพลาสติก", "พนักงานแผนก PT (ฉีดพลาสติก)", "PT", "ฝ่ายผลิต PT"],
    ["persona-bg", "บุญมา", "เย็บกระเป๋า", "พนักงานแผนก BG (เย็บกระเป๋า)", "BG", "ฝ่ายผลิต BG"],
  ];
  // ใบสั่งงาน IT (?itwo=1): ฐานข้อมูลจำลองเก็บในหน่วยความจำ ผู้ทำรายการ = persona ที่เลือกอยู่ (currentPersona) · createItwoMock ถูกฉีดมากับสคริปต์ของเบราว์เซอร์ (mockSupabaseScript)
  // objectKeys = ไฟล์ที่ "อัปโหลดแล้ว" ใน Storage จำลอง (คีย์ "<bucket>/<path>") ให้ app_itwo_add_attachment ตรวจว่าไฟล์อยู่จริง และ app_sandbox_purge_itwo คืนรายการไฟล์ทดสอบให้ลบ
  const objectKeys = new Set();
  const objectMimes = new Map(); // คีย์เดียวกับ objectKeys → mimetype ที่ Storage จดไว้ตอนอัปโหลด (ฐานข้อมูลจริงอ่านชนิดไฟล์จากค่านี้)
  const itwoMock = sandbox && itwo
    ? createItwoMock({
      stamp: () => stamp(), now: () => now(), persona: () => currentPersona(), personas: () => personaRows(),
      hasObject: (bucket, path) => objectKeys.has(`${bucket}/${path}`),
      objectMime: (bucket, path) => objectMimes.get(`${bucket}/${path}`) ?? null,
      listObjects: (bucket) => [...objectKeys].filter((key) => key.startsWith(`${bucket}/`)).map((key) => key.slice(bucket.length + 1)).sort(),
    })
    : null;
  const personaRows = () => [
    { ...expand("employees", ME), id: "persona-1", job_title: "บัญชีทดสอบ ผู้จัดการแผนก" },
    ...(itwoMock ? itwoMock.personaRows(expand("employees", ME)) : []),
    ...PERSONA_SPECS.map(([id, first_name, last_name, job_title, dept, deptName, roleCode]) => ({
      ...expand("employees", ME), id, employee_no: `T-${dept}${roleCode ? "H" : ""}`, first_name, last_name, job_title,
      role: roleCode ? { code: roleCode, name_th: "ผู้จัดการแผนก" } : { code: "staff", name_th: "พนักงาน" }, department: { code: dept, name_th: deptName },
    })),
  ];
  // ?rffix=1&as=persona-rbh (โหมดทดสอบ): เปิดเป็นบัญชีทดสอบนั้นทันที (สถานการณ์แก้ไข / ยกเลิกของ RubberFlow batch 1 · หัวหน้า RB เทียบกับพนักงาน RB)
  // ?rfmix=1&as=persona-rbh (โหมดทดสอบ): เหมือนกัน กับสถานการณ์ผสมทีละชุด (rfMixScenario)
  // ?rfcure=1&as=persona-rbh | persona-rb | persona-qah: การอบตามใบมาตรฐานของรหัสยาง (และล็อตเก่าก่อนมีใบ) กับใบเบิกเกินใบสั่งผลิต (rfCureScenario)
  // ?rffloor=15&as=persona-rb | persona-rbh | persona-qah: คิวหน้างานทุกสถานะ (rfFloorScenario · ตัวเลข = จำนวนงาน เช่น 0 / 15 / 50)
  // ?rfflow=1&as=persona-rb | persona-rbh | persona-qah: เดินงานตั้งแต่เบิกเคมีถึงส่งมอบตามใบมาตรฐาน (rfFlowScenario)
  // ?rfstd=136&as=persona-rbh | persona-rb | persona-qah: รายการใบมาตรฐานที่ปริมาณจริง (rfStdScenario · ใช้ร่วมกับ flag อื่นและ ?rffix=1 ได้)
  // ?ganttdemo=1&as=persona-pp / persona-grh / persona-gr (แผนผลิตเฟส 2): ฝ่ายวางแผนแก้ทุกคิว · หัวหน้า GR แก้คิวของ GR · พนักงาน GR อ่านอย่างเดียว
  //   เฟส 3.1 (20270126010000): as=persona-grh ตั้งค่ากลุ่มเครื่อง / OT ของ GR และเปลี่ยนกลุ่มเครื่องของงาน GR ที่ฝ่ายวางแผนล็อกได้ · as=persona-pp เห็นกำลังการผลิตอย่างเดียว
  //   as=persona-fm (ผู้จัดการโรงงาน) / persona-afm (ผู้ช่วย) แก้เรื่องเครื่องจักรทุกแผนกและจัดคิวทุกแผนก · as=persona-gm (ผู้จัดการทั่วไป) จัดคิวได้ แก้เรื่องเครื่องจักรไม่ได้
  let personaId = (rfFix || rfMix || rfCure || rfFlow || rfFloor !== null || rfStdCount !== null || ganttDemo) && sandbox && /^persona-[a-z0-9-]+$/.test(String(as ?? "")) ? String(as) : null;
  if (personaId) { try { storage?.setItem?.(PERSONA_KEY, personaId); } catch { /* storage ปิดอยู่ */ } }
  function currentPersona() {
    if (personaId === null) { try { personaId = storage?.getItem?.(PERSONA_KEY) ?? "persona-1"; } catch { personaId = "persona-1"; } }
    const rows = personaRows();
    return rows.find((row) => row.id === personaId) ?? rows[0];
  }
  // ---- พนักงานจริง (นอกโหมดทดสอบ ?real=<รหัส>): ผู้ใช้จำลองได้แผนก / ตำแหน่งของบัญชีทดสอบชื่อนั้น (ชื่อเดียวกัน) แผนกที่ยังไม่มีในรายการถูกเพิ่ม ----
  const REAL_SPEC = !sandbox && real ? PERSONA_SPECS.find(([id]) => id === `persona-${String(real).toLowerCase()}`) ?? null : null;
  if (REAL_SPEC) {
    const [, first_name, last_name, job_title, dept, deptName, roleCode] = REAL_SPEC;
    let department = departments.find((row) => row.code === dept);
    if (!department) {
      department = { id: `dep-${dept.toLowerCase()}`, code: dept, name_th: deptName, is_active: true, is_repair_site: false };
      departments.push(department);
    }
    Object.assign(ME, { first_name, last_name, job_title, department_id: department.id, role_id: roles.find((row) => row.code === (roleCode ?? "staff"))?.id ?? "role-staff" });
  }
  // ผู้ทำรายการของ BOM / RubberFlow (private.bom_actor / rf_actor): โหมดทดสอบ = บัญชีทดสอบที่เลือก · นอกโหมดทดสอบ = ผู้ใช้จำลองเอง
  // นอกโหมดทดสอบผู้ใช้จำลองต้อง active และอยู่ในกลุ่มที่ใช้ข้อมูลของโมดูลนั้นได้ ไม่เช่นนั้น code (BOM_FORBIDDEN / RF_FORBIDDEN) เหมือน private.bom_reader / rf_reader
  const requireActor = (code) => {
    if (!sandbox && ME.is_active === false) fail(code);
    const actor = bomActor();
    if (!sandbox && !(code === "RF_FORBIDDEN" ? rfCanRead(actor) : bomCanRead(actor))) fail(code);
    return actor;
  };
  const bomActor = () => {
    const persona = sandbox ? currentPersona() : expand("employees", ME);
    // id = รหัสพนักงานของผู้ทำรายการ (ผลรายวันของ GR: ผู้ทำ / ผู้ขอเบิก เทียบกับ id นี้)
    return { id: persona.id, name: `${persona.first_name ?? ""} ${persona.last_name ?? ""}`.trim(), role: persona.role?.code ?? "", dept: String(persona.department?.code ?? "").toUpperCase() };
  };
  const bomIsPlanner = (actor) => actor.role === "admin" || BOM_MANAGER_ROLES.includes(actor.role) || actor.dept === "PP"
    || (actor.role === "department_manager" && BOM_PRODUCTION_DEPTS.includes(actor.dept));
  // ผู้เขียนใบสั่งผลิตและลูกค้า (20261226010000): ฝ่ายขาย (private.bom_can_sell = แผนก SA ทุกบทบาท) และกลุ่มวางแผนของใบสั่งผลิต
  // (private.bom_can_plan_orders = แผนก PP · ผู้ช่วยผู้จัดการโรงงานขึ้นไป · admin) · ผู้จัดการแผนกในสายผลิตยังเป็น bomIsPlanner แต่ไม่ใช่ผู้เขียนใบ
  const bomCanSell = (actor) => actor.dept === "SA";
  const bomCanPlanOrders = (actor) => actor.role === "admin" || BOM_MANAGER_ROLES.includes(actor.role) || actor.dept === "PP";
  const bomCanOrder = (actor) => bomCanSell(actor) || bomCanPlanOrders(actor);
  // หัวหน้า QA (private.qa_head ของ 20261221010000): แผนก QA บทบาท department_manager / assistant_department_manager หรือ factory_manager / general_manager / admin
  //   (ไม่รวม assistant_factory_manager) · ผู้ตัดสินล็อตที่กักของสายผลิต (ผล pass / fail = RF_QA_HEAD_ONLY) ยางเส้นยาวที่กัก (decideRods = BOM_QA_HEAD_ONLY) และปล่อยวัตถุดิบที่กัก
  const qaHead = (actor) => (actor.dept === "QA" && ["department_manager", "assistant_department_manager"].includes(actor.role))
    || ["factory_manager", "general_manager", "admin"].includes(actor.role);
  // ผู้ปล่อยวัตถุดิบที่กัก (private.material_release_ok ของ 20261221010000): หัวหน้า QA หรือหัวหน้า ST (แผนก ST บทบาท department_manager / assistant_department_manager)
  //   ปฏิเสธ = RF_MATERIAL_RELEASE_HEAD_ONLY
  const materialReleaseOk = (actor) => qaHead(actor)
    || (actor.dept === "ST" && ["department_manager", "assistant_department_manager"].includes(actor.role));
  // ใครใช้ข้อมูลจริงได้ (private.bom_can_read / rf_can_read): กลุ่มวางแผน หรือพนักงานแผนกของโมดูล · โหมดทดสอบทุก persona อ่านได้เหมือนเดิม
  // SR และ QA อ่าน BOM ได้ตั้งแต่ 20261202010000 (คลังแท่งยาว: SR รับเข้า / จ่ายให้ GR · QA ตัดสินล็อตที่กัก)
  const bomCanRead = (actor) => bomIsPlanner(actor) || ["RB", "GR", "PT", "BG", "PK", "ST", "WH", "SR", "QA"].includes(actor.dept);
  const rfCanRead = (actor) => bomIsPlanner(actor) || ["RB", "ST", "QA", "SR", "WH"].includes(actor.dept);
  const bomCanon = (value) => (Array.isArray(value) ? `[${value.map(bomCanon).join(",")}]` : value && typeof value === "object" ? `{${Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => `${JSON.stringify(key)}:${bomCanon(value[key])}`).join(",")}}` : JSON.stringify(value) ?? "null");
  const bomWithout = (record, keys) => Object.fromEntries(Object.entries(record ?? {}).filter(([key]) => !keys.includes(key)));
  // ฟิลด์ที่ฐานข้อมูลจริงเป็นเจ้าของ (เวลาที่สร้าง/แก้/อนุมัติ/ถูกแทนที่ และชื่อผู้บันทึก): ประทับใหม่ทับค่าที่ client ส่งมา ไม่เก็บระเบียนของ client ตรงๆ
  // ระเบียนที่บันทึกจึงต่างจากที่ client เห็นก่อนบันทึกเหมือน RPC จริง (client ต้องไม่ถือว่า "เนื้อหาเปลี่ยน" คือมีผู้อื่นบันทึก)
  function bomStamp(list, record, old, actor, at) {
    const who = actor.name;
    const out = clone(record);
    if (list === "items") { out.createdAt = old?.createdAt ?? at; out.updatedAt = at; }
    else if (list === "compounds" || list === "colors") out.createdAt = old?.createdAt ?? at;
    else if (list === "colorSets" || list === "packages") {
      out.createdAt = old?.createdAt ?? at; out.createdBy = old?.createdBy ?? who;
      out.updatedAt = at; out.updatedBy = who;
    } else if (list === "boms" || list === "routings") {
      out.createdAt = old?.createdAt ?? at; out.createdBy = old?.createdBy ?? who;
      if (list === "boms") { out.approvedAt = old?.approvedAt ?? at; out.approvedBy = old?.approvedBy ?? who; }
      if (out.status === "superseded") out.supersededAt = old?.status === "superseded" ? old.supersededAt : at;
      else delete out.supersededAt;
    } else if (list === "orders") {
      out.createdAt = old?.createdAt ?? at; out.createdBy = old?.createdBy ?? who;
      // ที่มาของใบ (20261226010000): เซิร์ฟเวอร์ตั้งตอนเปิดใบจากแผนกของผู้เปิด (SA = 'SA' · อื่น ๆ = 'PP') ค่าของ client ถูกเมิน
      // ส่งให้ฝ่ายวางแผน: sentAt / sentBy ประทับครั้งเดียวเมื่อ client ขอส่ง (sentAt ไม่ใช่ null) · ส่งแล้วคงเดิม
      out.source = old ? old.source ?? "PP" : actor.dept === "SA" ? "SA" : "PP";
      if (bomIsSent(old)) { out.sentAt = old.sentAt; out.sentBy = old.sentBy; }
      else if (bomIsSent(record)) { out.sentAt = at; out.sentBy = who; }
      else { delete out.sentAt; delete out.sentBy; }
      // ฝ่ายขายยกเลิกกลางทาง (รอบ 2 · bom_save_orders): เวลา / ผู้ / เหตุผลตั้งครั้งเดียวเมื่อขอ (salesCancelReason ไม่ว่าง) · ทางเลือกเป็นของเซิร์ฟเวอร์
      // (ตัวตัดสินตั้ง continue · ใบที่รอตัดสินแล้วถูกยกเลิก = stop) ค่าของ client ถูกเมินเสมอ
      // 20261227010000: started / locked เซิร์ฟเวอร์คำนวณตอนอ่าน (ไม่เก็บ) · plannedItems เป็นของเซิร์ฟเวอร์ (ตั้งตอนปล่อยผลิต / เปิดงานเพิ่ม · เปิดกลับเป็นร่าง = ไม่มี) ค่าของ client ถูกเมิน
      delete out.started; delete out.locked; delete out.plannedItems;
      if (old?.plannedItems !== undefined && !(["released", "in_progress"].includes(old.status) && record.status === "draft")) out.plannedItems = old.plannedItems;
      // เวลายกเลิก: เซิร์ฟเวอร์ตั้งเมื่อใบเปลี่ยนเป็น cancelled (WO ที่ยกเลิกพร้อมใบได้เวลาเดียวกัน · rf_wo_sales_stopped)
      if (old && old.status !== "cancelled" && record.status === "cancelled") out.cancelledAt = at;
      for (const key of BOM_SALES_CANCEL_KEYS) delete out[key];
      if (bomSalesCancelled(old)) for (const key of BOM_SALES_CANCEL_KEYS) { if (old[key] !== undefined) out[key] = old[key]; }
      else if (bomSalesCancelRequested(old, record)) Object.assign(out, { salesCancelAt: at, salesCancelBy: who, salesCancelReason: String(record.salesCancelReason).trim(), salesCancelChoice: null });
      if (bomSalesCancelled(old) && !old.salesCancelChoice && old.status !== "cancelled" && record.status === "cancelled") out.salesCancelChoice = "stop";
      // เวลา/ชื่อผู้นับคงคลังฐานข้อมูลประทับเอง เมื่อยอดนับเปลี่ยน
      if (bomCanon(old?.stockCounts ?? {}) !== bomCanon(record.stockCounts ?? {})) { out.stockCountedAt = at; out.stockCountedBy = who; }
      else if (old) { out.stockCountedAt = old.stockCountedAt; out.stockCountedBy = old.stockCountedBy; if (out.stockCountedAt === undefined) delete out.stockCountedAt; if (out.stockCountedBy === undefined) delete out.stockCountedBy; }
      // เหตุผลที่ยกเลิกเก็บแบบตัดช่องว่างหัวท้าย (ตรงกับ bom_text ของ bom_save_orders)
      if (old && old.status !== "cancelled" && record.status === "cancelled") out.cancelReason = String(record.cancelReason ?? "").trim();
    } else if (list === "jobs") {
      out.createdAt = old?.createdAt ?? at;
      // รายงานผลเป็นแบบเพิ่มต่อท้ายเท่านั้น: รายการใหม่ฐานข้อมูลใส่ชื่อผู้รายงานและเวลาเอง · doneAt ตั้งเมื่องานเปลี่ยนเป็นเสร็จ
      const kept = Array.isArray(old?.reports) ? old.reports.length : 0;
      out.reports = (Array.isArray(record.reports) ? record.reports : []).map((entry, index) => (index < kept ? old.reports[index] : { ...entry, by: who, at }));
      // เหตุผลของการพักงาน (bomJobClosing ตรวจแล้ว): เซิร์ฟเวอร์เขียนรายการเองพร้อมเครื่องหมาย kind = hold (ตรงกับ bom_save_jobs ของ 20261128010000)
      const added = out.reports.length - kept;
      if (old && added === 1 && record.status === "hold" && old.status !== "hold" && bomZeroReport(out.reports.at(-1))) {
        out.reports[out.reports.length - 1] = { at, by: who, good: 0, reject: 0, note: String(out.reports.at(-1).note ?? "").trim(), kind: "hold" };
      }
      if (record.status === "done" && old?.status !== "done") out.doneAt = at;
      else if (old?.doneAt !== undefined) out.doneAt = old.doneAt;
    }
    return out;
  }
  // สิทธิ์ตามหมวดและตามช่อง (เทียบระเบียนเดิมกับระเบียนใหม่) · prev = null เมื่อเป็นระเบียนใหม่
  // งานของซื้อของ ST (PURCHASED / ST): ช่องผลงานเปลี่ยนได้ทางเดียวคือ issueOrderParts (ตรงกับด่านใน bom_save_jobs) · คืน "part" = ให้ bomApply ข้ามการเขียนแถวนี้ (bom_issue_parts เขียนเอง)
  const bomIsPartJob = (job) => job?.dept === "ST" && job?.kind === "PURCHASED";
  // ฝ่ายวางแผนปิดงานพร้อมเหตุผล (ตรงกับ bom_save_jobs ของ 20261125010000): setJobStatus งานที่ยังไม่ done → done พร้อมรายการรายงานใหม่หนึ่งรายการท้ายสุดที่ยอดดีและเสียเป็น 0
  // รายการยอด 0 แบบอื่น (พนักงานแผนก action อื่น ไม่ได้ปิดงาน) รับไม่ได้เหมือน private.bom_parse_reports · ตรวจก่อนสิทธิ์และสาขาของซื้อ (ลำดับเดียวกับ SQL)
  const bomZeroReport = (entry) => !(Number(entry?.good) || 0) && !(Number(entry?.reject) || 0);
  // พักงานพร้อมเหตุผล (ตรงกับ bom_save_jobs ของ 20261128010000): setJobStatus งานที่ยังไม่ hold → hold พร้อมรายการใหม่หนึ่งรายการยอด 0 ที่มีเหตุผล 3-200 (ทุกบทบาทที่เปลี่ยนสถานะงานได้)
  // คืน "close" (ปิดงานโดยฝ่ายวางแผน) · "hold" (เหตุผลของการพัก) · "" (ไม่ใช่ทั้งสอง)
  function bomJobClosing(prev, record, actor, action) {
    const kept = Array.isArray(prev.reports) ? prev.reports.length : 0;
    const added = (Array.isArray(record.reports) ? record.reports : []).slice(kept);
    const closing = bomIsPlanner(actor) && action === "setJobStatus" && record.status === "done" && prev.status !== "done" && added.length === 1 && bomZeroReport(added[0]);
    const holding = !closing && action === "setJobStatus" && record.status === "hold" && prev.status !== "hold" && added.length === 1 && bomZeroReport(added[0]);
    if (closing || holding) {
      const note = typeof added[0]?.note === "string" ? added[0].note.trim() : "";
      if (note.length < 3 || note.length > 200) fail("BOM_INVALID_JOB");
    } else if (added.some(bomZeroReport)) fail("BOM_INVALID_JOB");
    return closing ? "close" : holding ? "hold" : "";
  }
  function bomCheckRecord(list, prev, record, actor, action = "") {
    const planner = bomIsPlanner(actor);
    if (list === "jobs" && prev) bomJobClosing(prev, record, actor, action);
    if (list === "jobs" && prev && ["status", "qtyDone", "qtyReject", "reports"].some((key) => bomCanon(prev[key] ?? null) !== bomCanon(record[key] ?? null)) && (bomIsPartJob(prev) || bomIsPartJob(record))) {
      if (action !== "issueOrderParts") fail("BOM_INVALID_TRANSITION");
      return "part";
    }
    // ลูกค้า: ผู้เขียนใบสั่งผลิต (ฝ่ายขาย ฝ่ายวางแผน ผู้จัดการ admin · 20261226010000) · ผู้จัดการแผนกในสายผลิตไม่ได้แล้ว
    if (list === "customers") { if (!bomCanOrder(actor)) fail("BOM_FORBIDDEN"); return; }
    // ใบสั่งผลิต: กลุ่มวางแผนของใบสั่งผลิตแก้ได้ทุกอย่าง · ฝ่ายขายตามกติกาของ bomSalesOrder · ใบใหม่ของคนอื่น = BOM_FORBIDDEN
    if (list === "orders" && bomCanPlanOrders(actor)) return;
    if (list === "orders" && bomCanSell(actor)) { bomSalesOrder(prev, record); return; }
    if (list === "orders" && !prev) fail("BOM_FORBIDDEN");
    if (list === "orders" && prev) {
      // ผู้ที่ไม่ใช่ฝ่ายวางแผนของใบแก้ใบได้เฉพาะยอดนับคงคลังของใบร่าง (ST/WH · รวมผู้จัดการแผนก ST / WH) · ขอส่งให้ฝ่ายวางแผนไม่ได้
      const counted = ["stockCounts", "stockCountedAt", "stockCountedBy"];
      const ok = ["ST", "WH"].includes(actor.dept) && prev.status === "draft" && record.status === "draft" && !bomSendRequested(prev, record)
        && bomCanon(bomWithout(prev, [...counted, "sentAt", "sentBy"])) === bomCanon(bomWithout(record, [...counted, "sentAt", "sentBy"]));
      if (!ok) fail("BOM_FORBIDDEN");
      // ST / WH นับได้เฉพาะชิ้นในผลระเบิดของใบ (ตรงกับ bom_save_orders ของ 20261202010000): ทุกคีย์ที่เพิ่ม / แก้ / ลบ ต้องเป็นรหัสของบรรทัดผลระเบิดที่ไม่ใช่ RB และไม่ใช่สินค้าของใบ
      // (คีย์สินค้า = ใช้จากสต็อกสินค้าสำเร็จรูป · คีย์ RB = ใช้จากคลัง SR ตั้งได้เฉพาะกลุ่มวางแผน) · ใบที่ยังไม่มีผลระเบิด หรือรหัสนอกผลระเบิด = BOM_FORBIDDEN · คีย์จัดรูปแบบ private.bom_code
      const countsOf = (row) => Object.fromEntries(Object.entries(row.stockCounts && typeof row.stockCounts === "object" ? row.stockCounts : {}).map(([key, value]) => [bomCode(key), value]));
      const before = countsOf(prev);
      const after = countsOf(record);
      const products = new Set((prev.items ?? []).map((item) => item.fgCode));
      const countable = new Set((Array.isArray(prev.explosion) ? prev.explosion : []).filter((line) => line?.kind !== "RB" && !products.has(line?.itemCode)).map((line) => line.itemCode));
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (bomCanon(before[key] ?? null) !== bomCanon(after[key] ?? null) && !countable.has(key)) fail("BOM_FORBIDDEN");
      }
      return;
    }
    if (list === "jobs" && prev && !planner) {
      const own = ["status", "qtyDone", "qtyReject", "reports", "doneAt", ...(actor.dept === "RB" ? ["externalRef"] : [])];
      const workChanged = ["status", "qtyDone", "qtyReject", "reports"].some((key) => bomCanon(prev[key] ?? null) !== bomCanon(record[key] ?? null));
      // แผนกอื่นแก้ชื่อ จำนวนแผน วันครบกำหนด ฯลฯ ไม่ได้ · รายงาน/สถานะ/ยอดแก้ได้เฉพาะพนักงานแผนกเดียวกับงาน (ตรงกับ bom_save_jobs)
      if (bomCanon(bomWithout(prev, own)) !== bomCanon(bomWithout(record, own))) fail("BOM_FORBIDDEN");
      if (workChanged && actor.dept !== prev.dept) fail("BOM_FORBIDDEN");
      // ผูก WO: แผนก RB เฉพาะงานที่ยังไม่ผูก และห้ามถอด
      const extOf = (ref) => (ref ? bomCanon(bomWithout(ref, ["linkedAt", "by"])) : "null");
      if (extOf(prev.externalRef) !== extOf(record.externalRef) && (actor.dept !== "RB" || prev.externalRef || !record.externalRef)) fail("BOM_FORBIDDEN");
      return;
    }
    if (!planner) fail("BOM_FORBIDDEN");
  }
  // สถานะของใบ (ตรงกับ bom_save_orders): ใบใหม่ต้องเป็น draft · draft→released (ต้องมีสินค้า ระเบิดแล้ว และมีงานในคำสั่งเดียวกัน) · released→in_progress (มากับงาน) ·
  // → completed ทุกกรณี = BOM_FORBIDDEN สำหรับทุกคน (ใบปิดเองเมื่อคลังสินค้า WH รับเข้าครบ หรือปิดรับไม่ครบ: bomFgMoves · หรือตอนปล่อยผลิตที่ได้ครบทุกสินค้าจากสต็อกสินค้าสำเร็จรูป: bomReleaseFgStock) · ที่ยังไม่จบ→cancelled (ต้องมีเหตุผล 3-200 · งานของใบคงอยู่ · WO ที่ผูกถูกยกเลิก / หยุด ยกเว้น completed: 20261128010000) ·
  // released/in_progress→draft เฉพาะเปิดใบกลับมาแก้ (ห้ามถ้ามีงานเริ่ม; งานของใบถูกลบ) · ยกเลิก / เปิดกลับมาแก้ ห้ามถ้าส่งมอบแล้วหรือให้สินค้าใบอื่นไปแล้ว ไม่งั้นคืนสต็อกที่ได้มา (returnFgStock) · เนื้อหา/ยอดนับแก้ได้เฉพาะใบ draft
  const BOM_ORDER_CONTENT = ["customer", "country", "orderType", "orderedAt", "whDue", "due", "dueDefaults", "items", "explosion", "note"];
  const bomOrderContent = (row) => bomCanon(Object.fromEntries(BOM_ORDER_CONTENT.map((key) => [key, row[key] ?? null])));
  // ฝ่ายขาย (ตรงกับ bom_save_orders ของ 20261226010000): ขอส่ง = sentAt ไม่ใช่ null ในแถวที่ส่งมาขณะที่ใบยังไม่เคยส่ง · ชุดสีของบรรทัดใหม่ = ชุดสีในรหัส (private.bom_sa_items_ok)
  const bomIsSent = (row) => row?.sentAt !== undefined && row?.sentAt !== null;
  const bomSendRequested = (prev, record) => !bomIsSent(prev) && bomIsSent(record);
  // ฝ่ายขายยกเลิกกลางทาง (รอบ 2): salesCancelAt มีค่า = ยกเลิกแล้ว · ขอยกเลิก = แถวที่ salesCancelReason ไม่ว่างของใบที่ยังไม่เคยถูกยกเลิกแบบนี้
  const BOM_SALES_CANCEL_KEYS = ["salesCancelAt", "salesCancelBy", "salesCancelReason", "salesCancelChoice"];
  const bomSalesCancelled = (row) => row?.salesCancelAt !== undefined && row?.salesCancelAt !== null;
  const bomSalesCancelReason = (record) => {
    const value = record?.salesCancelReason;
    if (value === undefined || value === null) return "";
    if (typeof value !== "string" || value.trim().length > 200) fail("BOM_INVALID_ORDER");
    return value.trim();
  };
  const bomSalesCancelRequested = (prev, record) => Boolean(prev) && !bomSalesCancelled(prev) && bomSalesCancelReason(record) !== "";
  // ใบที่ "เริ่มงานแล้ว" สำหรับฝ่ายขาย (private.bom_order_locked): งานเริ่ม · SR จ่ายยางเส้นยาวให้ใบสุทธิ > 0 · ส่งมอบสุทธิ > 0 · ให้สต็อกใบอื่นสุทธิ > 0
  const bomCodeColorSet = (code) => /-([A-Z])$/.exec(String(code ?? ""))?.[1] ?? "";
  const bomSalesItemsOk = (oldItems, newItems) => (Array.isArray(newItems) ? newItems : []).every((item) => {
    const before = (Array.isArray(oldItems) ? oldItems : []).find((row) => row?.fgCode === item?.fgCode);
    return String(item?.colorSet ?? "") === String(before ? before.colorSet ?? "" : bomCodeColorSet(item?.fgCode));
  });
  // ฝ่ายขายเปิด / แก้ใบ: ใบใหม่ไม่มีกำหนดเสร็จรายแผนก ผลระเบิด ยอดจากสต็อก · ใบเดิมเฉพาะใบ 'SA' · ห้ามแก้วันที่สั่งผลิต กำหนดเสร็จ ผลระเบิด (ล้างได้) ชุดสี
  // ยอดจากสต็อกเปลี่ยนได้เฉพาะผลของการแก้สินค้า · สถานะได้เฉพาะยกเลิกร่าง / เปิดใบที่ปล่อยแล้วกลับเป็นร่าง · ผิด = BOM_FORBIDDEN (ใบใหม่ที่ไม่ใช่ร่าง = BOM_INVALID_TRANSITION ก่อน)
  function bomSalesOrder(prev, record) {
    const plain = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
    if (!prev) {
      if (record.status !== "draft") fail("BOM_INVALID_TRANSITION");
      if (Object.values(plain(record.due)).some((value) => value !== null && value !== undefined) || (Array.isArray(record.dueDefaults) && record.dueDefaults.length)
        || (record.explosion !== undefined && record.explosion !== null) || Object.keys(plain(record.stockCounts)).length || !bomSalesItemsOk([], record.items)) fail("BOM_FORBIDDEN");
      return;
    }
    if ((prev.source ?? "PP") !== "SA") fail("BOM_FORBIDDEN");
    if (Number(prev.orderedAt) !== Number(record.orderedAt) || bomCanon(plain(prev.due)) !== bomCanon(plain(record.due)) || bomCanon(prev.dueDefaults ?? []) !== bomCanon(record.dueDefaults ?? [])
      || (record.explosion !== undefined && record.explosion !== null && bomCanon(prev.explosion ?? null) !== bomCanon(record.explosion))
      || !bomSalesItemsOk(prev.items, record.items)) fail("BOM_FORBIDDEN");
    const before = plain(prev.stockCounts);
    const after = plain(record.stockCounts);
    const newItems = Array.isArray(record.items) ? record.items : [];
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (bomCanon(before[key] ?? null) === bomCanon(after[key] ?? null)) continue;
      const line = newItems.find((item) => item?.fgCode === key);
      const consequence = before[key] !== undefined && before[key] !== null && (prev.items ?? []).some((item) => item?.fgCode === key)
        && (((after[key] === undefined || after[key] === null) && !line) || (Number(after[key]) < Number(before[key]) && line && Number(after[key]) === Number(line.qty)));
      if (!consequence) fail("BOM_FORBIDDEN");
    }
    if (prev.status !== record.status && !((prev.status === "draft" && record.status === "cancelled") || (["released", "in_progress"].includes(prev.status) && ["draft", "cancelled"].includes(record.status)))) fail("BOM_FORBIDDEN");
  }
  function bomOrderPassThrough(prev, record, jobRows) {
    if (!ORDER_STATUSES.includes(record.status) || !Array.isArray(record.items)) return false;
    if (bomSendRequested(prev, record) || bomSalesCancelRequested(prev, record)) return false;
    if (bomOrderContent(prev) !== bomOrderContent(record)) return false;
    if (bomCanon(prev.stockCounts ?? {}) !== bomCanon(record.stockCounts ?? {})) return false;
    if (prev.status === record.status) return true;
    if (prev.status === "released" && record.status === "in_progress") {
      if (!jobRows.some((job) => String(job?.orderId ?? "").toUpperCase() === String(record.id).toUpperCase())) fail("BOM_INVALID_TRANSITION");
      return true;
    }
    return false;
  }
  // สรุปการแก้ใบของฝ่ายขาย (ตรงกับ private.bom_sa_change_summary ทุกตัวอักษร): หัวใบ แล้วสินค้าตามลำดับใหม่ แล้วสินค้าที่ลบ · วันที่ไทย DD/MM/YYYY · ตัด 300
  function bomSalesChangeSummary(before, after) {
    const date = (ms) => { const day = new Date(Number(ms) + 7 * 3600000); const pad = (n) => String(n).padStart(2, "0"); return `${pad(day.getUTCDate())}/${pad(day.getUTCMonth() + 1)}/${day.getUTCFullYear()}`; };
    const qty = (value) => String(Number(value));
    const customer = (name) => String(name ?? "").replace(/\s+/g, " ").trim();
    const parts = [];
    if (customer(before.customer) !== customer(after.customer)) parts.push(`ลูกค้า ${customer(before.customer)} → ${customer(after.customer)}`);
    if (String(before.country ?? "").trim() !== String(after.country ?? "").trim()) parts.push(`ประเทศ ${String(before.country ?? "").trim()} → ${String(after.country ?? "").trim()}`);
    if (String(before.orderType ?? "").toUpperCase() !== String(after.orderType ?? "").toUpperCase()) parts.push(`ประเภท ${String(before.orderType ?? "").toUpperCase()} → ${String(after.orderType ?? "").toUpperCase()}`);
    if (Number(before.whDue) !== Number(after.whDue)) parts.push(`กำหนดส่งคลัง ${date(before.whDue)} → ${date(after.whDue)}`);
    if (String(before.note ?? "").trim() !== String(after.note ?? "").trim()) parts.push("แก้หมายเหตุ");
    const oldItems = Array.isArray(before.items) ? before.items : [];
    const newItems = Array.isArray(after.items) ? after.items : [];
    for (const item of newItems) {
      const old = oldItems.find((row) => row?.fgCode === item?.fgCode);
      if (!old) parts.push(`เพิ่ม ${item.fgCode} × ${qty(item.qty)}`);
      else if (Number(old.qty) !== Number(item.qty)) parts.push(`${item.fgCode} ${qty(old.qty)} → ${qty(item.qty)}`);
      else if (String(old.note ?? "") !== String(item.note ?? "")) parts.push(`${item.fgCode} แก้หมายเหตุ`);
    }
    for (const old of oldItems) if (!newItems.some((item) => item?.fgCode === old.fgCode)) parts.push(`ลบ ${old.fgCode} × ${qty(old.qty)}`);
    const chars = [...parts.join(" · ")];
    if (!chars.length) return "แก้รายการสินค้า";
    return chars.length > 300 ? `${chars.slice(0, 299).join("")}…` : chars.join("");
  }
  function bomOrderTransition(prev, record, ctx) {
    if (!ORDER_STATUSES.includes(record.status) || !Array.isArray(record.items)) fail("BOM_INVALID_ORDER");
    // เหตุผลที่ยกเลิก: ข้อความไม่เกิน 200 ตัวอักษรหลังตัดช่องว่าง (bom_text ของ bom_save_orders)
    if (record.cancelReason !== undefined && record.cancelReason !== null && (typeof record.cancelReason !== "string" || record.cancelReason.trim().length > 200)) fail("BOM_INVALID_ORDER");
    const scReason = bomSalesCancelReason(record);
    if (!prev) {
      if (scReason) fail("BOM_INVALID_TRANSITION");
      if (record.status !== "draft") fail("BOM_INVALID_TRANSITION");
      // ขอส่งพร้อมเปิดใบ: เฉพาะใบของฝ่ายขายที่มีสินค้า (20261226010000)
      if (bomIsSent(record) && (ctx.actor?.dept !== "SA" || !record.items.length)) fail("BOM_INVALID_TRANSITION");
      return;
    }
    const from = prev.status;
    const to = record.status;
    if (to === "completed" && from !== "completed") fail("BOM_FORBIDDEN");
    const content = bomOrderContent(prev) !== bomOrderContent(record);
    const counts = bomCanon(prev.stockCounts ?? {}) !== bomCanon(record.stockCounts ?? {});
    const statusChanged = from !== to;
    const send = bomSendRequested(prev, record);
    const scReq = bomSalesCancelRequested(prev, record);
    if (!content && !counts && !statusChanged && !send && !scReq) return;
    // released → in_progress ที่มากับงานของใบนี้ (ฐานข้อมูลตั้งเองตอนงานเริ่ม) ไม่ถือเป็นการแก้ใบ
    if (statusChanged && from === "released" && to === "in_progress" && !content && !counts && !send && !scReq) {
      if (!ctx.jobRows.some((job) => String(job?.orderId ?? "").toUpperCase() === String(record.id).toUpperCase())) fail("BOM_INVALID_TRANSITION");
      return;
    }
    const seller = bomCanSell(ctx.actor) && !bomCanPlanOrders(ctx.actor);
    // ยกเลิกกลางทางเป็นของฝ่ายขายเท่านั้น (กลุ่มวางแผนยกเลิกตรง ๆ · ST / WH ถูกปฏิเสธที่ bomCheckRecord แล้ว)
    if (scReq && !seller) fail("BOM_FORBIDDEN");
    if (counts && from !== "draft") fail("BOM_INVALID_TRANSITION");
    // ฝ่ายขายแก้ใบที่เริ่มงานแล้ว (รอบ 2 ตรงกับ bom_save_orders): สถานะเท่าเดิม ผลระเบิดเท่าเดิม ใบไม่ถูกฝ่ายขายยกเลิกไว้ และเปิดกลับไม่ได้ (เริ่มงานแล้ว)
    // จำนวนสั่งต่ำกว่าที่ส่งมอบแล้ว = BOM_FG_EXCEEDS · แล้วแจ้งฝ่ายวางแผน kind change (สรุปค่าเดิม → ค่าใหม่)
    if (content && from !== "draft" && to !== "draft") {
      if (!seller || statusChanged || scReq || !["released", "in_progress"].includes(from) || bomSalesCancelled(prev)
        || bomCanon(prev.explosion ?? null) !== bomCanon(record.explosion ?? null) || !ctx.locked(prev.id)) fail("BOM_INVALID_TRANSITION");
      for (const item of prev.items ?? []) {
        const left = (record.items ?? []).filter((row) => row?.fgCode === item.fgCode).reduce((sum, row) => sum + (Number(row.qty) || 0), 0);
        if (ctx.delivered(prev.id, item.fgCode) > left + 1e-9) fail("BOM_FG_EXCEEDS");
      }
      ctx.notice(prev.id, "change", bomSalesChangeSummary(prev, record));
    }
    // ฝ่ายขายยกเลิกใบที่เริ่มงานแล้ว: แถวที่เนื้อหาและสถานะเท่าเดิม + เหตุผล 3-200 · ใบที่ยังไม่เริ่ม = ยกเลิกทันทีแทน
    if (scReq) {
      if (content || counts || statusChanged || send || !["released", "in_progress"].includes(from)) fail("BOM_INVALID_TRANSITION");
      if (scReason.length < 3) fail("BOM_INVALID_ORDER");
      if (!ctx.locked(prev.id)) fail("BOM_INVALID_TRANSITION");
      ctx.notice(prev.id, "cancel", scReason);
    }
    // ส่งให้ฝ่ายวางแผน: เฉพาะใบของฝ่ายขายที่เป็นร่างและมีสินค้า (20261226010000)
    if (send && ((prev.source ?? "PP") !== "SA" || from !== "draft" || to !== "draft" || !record.items.length)) fail("BOM_INVALID_TRANSITION");
    if (!statusChanged) return;
    const jobs = ctx.jobsOf(prev.id);
    // ยกเลิกต้องมีเหตุผล 3-200 ตัวอักษรหลังตัดช่องว่าง (ตรงกับ bom_save_orders ของ 20261128010000: BOM_INVALID_ORDER)
    const reasonOk = () => { const reason = String(record.cancelReason ?? "").trim(); if (reason.length < 3) fail("BOM_INVALID_ORDER"); };
    if (from === "draft" && to === "released") {
      if (!record.items.length || !record.explosion) fail("BOM_INVALID_TRANSITION");
      // ใบของฝ่ายขายที่ยังไม่ส่งให้ฝ่ายวางแผนปล่อยผลิตไม่ได้ (20261226010000)
      if ((prev.source ?? "PP") === "SA" && !bomIsSent(prev)) fail("BOM_INVALID_TRANSITION");
      ctx.released.push(prev.id);
    } else if (from === "draft" && to === "cancelled") {
      reasonOk();
      ctx.cancelled?.push(prev.id);
      // ฝ่ายขายยกเลิกร่างที่ส่งให้ฝ่ายวางแผนแล้ว: แจ้งฝ่ายวางแผน (ร่างที่ไม่เคยส่งไม่แจ้ง)
      if (seller && bomIsSent(prev)) ctx.notice(prev.id, "cancel", String(record.cancelReason ?? "").trim());
    } else if ((from === "released" || from === "in_progress") && to === "cancelled") {
      // งานที่มียอดไม่กันการยกเลิกแล้ว · งานของใบคงอยู่ (ไม่ลบ) · WO ที่ผูก: planned / released ยกเลิก in_progress / on_hold หยุด completed คงเดิม
      reasonOk();
      // ฝ่ายขายยกเลิกทันทีได้เฉพาะใบที่ยังไม่เริ่มงานและยังไม่ถูกยกเลิกกลางทาง (เริ่มแล้ว = ยกเลิกกลางทางด้วย salesCancelReason)
      if (seller && (bomSalesCancelled(prev) || ctx.locked(prev.id))) fail("BOM_INVALID_TRANSITION");
      ctx.cancelled?.push(prev.id);
      ctx.returnFgStock(prev.id);
      ctx.rfCancel.push(bomRfCancelOp("cancelOrder", jobs));
      if (seller) ctx.notice(prev.id, "cancel", String(record.cancelReason ?? "").trim());
    } else if ((from === "released" || from === "in_progress") && to === "draft") {
      if (jobs.some(bomJobStarted)) fail("BOM_INVALID_TRANSITION");
      // ใบที่ฝ่ายขายยกเลิกกลางทาง (รอตัดสิน / ผลิตต่อ) กลับเป็นร่างไม่ได้ (รอบ 2)
      if (bomSalesCancelled(prev)) fail("BOM_INVALID_TRANSITION");
      // คลังแท่งยาว: SR จ่ายแท่งให้ GR ตามใบนี้แล้ว (จ่ายสุทธิหลังย้อนจ่าย > 0) = งานเริ่มแล้ว เปิดกลับไม่ได้ (ตรงกับ bom_save_orders ของ 20261202010000)
      if ((ctx.rodIssued?.(prev.id) ?? 0) > 1e-9) fail("BOM_INVALID_TRANSITION");
      if (Number(record.revision) !== Number(prev.revision) + 1) fail("BOM_INVALID_TRANSITION");
      ctx.rfCancel.push(bomRfCancelOp("reopenOrder", jobs));
      ctx.returnFgStock(prev.id);
      // แท่งที่ใบหยิบจากคลังแท่งยาวตอนปล่อยผลิตกลับเข้าสต็อกกลาง (ยกเลิกใบไม่ต้อง: ถังของใบที่ยกเลิกเป็นสต็อกกลางเอง)
      ctx.returnRodStock?.(prev.id);
      ctx.dropJobs(prev.id);
    } else fail("BOM_INVALID_TRANSITION");
  }
  // WO ของ RubberFlow ที่เลย "ปล่อยผลิต" ไปแล้ว (กำลังผลิต พัก เสร็จ) = เริ่มแล้ว · WO ที่ยังเป็นแผนก/ปล่อยผลิต (รวมที่เปิดอัตโนมัติตอนปล่อยใบ) ยังไม่นับ
  const RF_WO_STARTED = ["in_progress", "on_hold", "completed"];
  // WO ที่ผูกงานต้องชี้กลับมาที่งานนี้ด้วย (sourceJobId) ไม่งั้นถือว่าไม่พบ (ตรงกับ bom_started_jobs / bom_cancel_rf_orders)
  const bomRfWoOf = (job) => (job.externalRef?.woId ? rfLoad().orders.find((row) => row.id === job.externalRef.woId && row.sourceJobId === job.id) : undefined);
  // งานที่เริ่มแล้ว (ตรงกับกฎ startedJobs ของหน้า): สถานะไม่ใช่รอคิว มีรายงาน ยอดดี/เสีย หรือผูก WO ของ RubberFlow ที่เริ่มแล้ว (หรือหา WO ไม่พบ)
  const bomJobStarted = (job) => job.status !== "queued" || Number(job.qtyDone) > 0 || Number(job.qtyReject) > 0 || (Array.isArray(job.reports) && job.reports.length > 0)
    || (Boolean(job.externalRef) && (!bomRfWoOf(job) || RF_WO_STARTED.includes(bomRfWoOf(job).status)));
  // 20261227010000: จำนวนสินค้าที่เปิดงานไว้แล้ว (private.bom_items_qty) · เริ่มงานแล้ว (private.bom_started_jobs) · เปิดกลับเป็นร่าง / ยกเลิกทันทีไม่ได้ (private.bom_order_locked)
  // ใบ released / in_progress เท่านั้นมีธง (สถานะอื่น = false ทั้งคู่) · ส่งในแถวใบทุกครั้งที่อ่าน (started / locked / plannedItems · bom_records) แต่ไม่เก็บลงใบ
  const bomItemsQty = (items) => {
    const out = {};
    for (const item of Array.isArray(items) ? items : []) if (item && typeof item.fgCode === "string" && typeof item.qty === "number") out[item.fgCode] = (out[item.fgCode] ?? 0) + item.qty;
    return out;
  };
  const bomOrderStarted = (master, orderId) => master.jobs.some((job) => job.orderId === orderId && bomJobStarted(job));
  const bomOrderLockedOf = (master, orderId) => bomOrderStarted(master, orderId) || bomRodIssued(master, orderId) > 1e-9
    || [...new Set(master.fgMoves.filter((move) => move.orderId === orderId || move.fromOrderId === orderId).map((move) => move.fgCode))]
      .some((code) => { const f = bomFgFigures(master.fgMoves, orderId, code); return f.delivered > 1e-9 || f.out > 1e-9; });
  const bomOrderFlags = (master, order) => (["released", "in_progress"].includes(order.status)
    ? { started: bomOrderStarted(master, order.id), locked: bomOrderLockedOf(master, order.id) } : { started: false, locked: false });
  // ต้นทุนต่อหน่วยของชิ้นงาน (items[].unitCost · 20270110010000): ออกเฉพาะผู้เห็นต้นทุน (costSeeCost = private.rf_cost_viewer)
  const bomOrdersOut = (master, list, rows) => {
    if (list === "orders") return rows.map((row) => ({ ...row, ...bomOrderFlags(master, row) }));
    if (list === "items" && !costSeeCost(bomActor())) return rows.map((row) => { const { unitCost, ...rest } = row; void unitCost; return rest; });
    if (list === "grAssignments") return rows.map((row) => ({ ...row, workerHead: bomGrWorkerHead(master, row) }));
    return rows;
  };
  // บันทึกชิ้นงานโดยผู้ที่ไม่เห็นต้นทุน: ต้นทุนที่เก็บไว้คงเดิม (ชิ้นใหม่ไม่มีต้นทุน) ไม่ว่าจะส่งค่าอะไรมา (ตรงกับ private.bom_save_items)
  function bomKeepCost(current, changes, actor) {
    const rows = changes?.items?.upsert;
    if (!Array.isArray(rows) || costSeeCost(actor)) return changes;
    const stored = new Map((current.items ?? []).map((item) => [item.code, item.unitCost]));
    return { ...changes, items: { ...changes.items, upsert: rows.map((row) => {
      if (!row || typeof row !== "object") return row;
      const { unitCost, ...rest } = row;
      void unitCost;
      const kept = stored.get(row.code);
      return kept === undefined || kept === null ? rest : { ...rest, unitCost: kept };
    }) } };
  }
  // ยกเลิกใบ / เปิดใบกลับมาแก้: WO ที่ผูกงานของใบ planned / released = ยกเลิก · in_progress / on_hold = หยุด (cancelled เหมือนกัน ยอดและล็อตคงอยู่) · completed / cancelled คงเดิม
  // ไม่ปฏิเสธด้วย BOM_RF_ORDER_STARTED อีก (ตรงกับ private.bom_cancel_rf_orders ของ 20261128010000) · เปิดใบกลับมาแก้ยังห้ามเมื่อ WO เลย released (bomJobStarted ด้านบน)
  const RF_WO_STOPPABLE = ["planned", "released", "in_progress", "on_hold"];
  function bomRfCancelOp(action, jobs) {
    const woIds = [];
    for (const job of [...jobs].sort((a, b) => bomCmp(a.id, b.id))) {
      const wo = bomRfWoOf(job);
      if (wo && RF_WO_STOPPABLE.includes(wo.status)) woIds.push(wo.id);
    }
    return { action, woIds };
  }
  // ช่องโครงสร้างของงาน (v_struct ของ bom_save_jobs) และ WO (ไม่นับเวลา/ผู้ผูก) ต่างจากแถวเดิมหรือไม่
  const BOM_JOB_SHAPE = ["dept", "itemCode", "name", "kind", "uom", "qtyPlanned", "qtyRequired", "stockCounted", "dueAt", "fgCodes"];
  const bomJobExt = (ref) => (ref ? bomCanon(bomWithout(ref, ["linkedAt", "by", "auto"])) : "null");
  const bomJobShapeChanged = (prev, record) => BOM_JOB_SHAPE.some((key) => bomCanon(prev[key] ?? null) !== bomCanon(record[key] ?? null)) || bomJobExt(prev.externalRef) !== bomJobExt(record.externalRef);
  // แก้บรรทัด / หมายเหตุของ BOM ในฉบับเดิม (ตรงกับ private.bom_save_boms ของ 20261129010000): ฉบับเดิมและที่ส่งมา approved และเป็น revision สูงสุดของชิ้น ·
  // ผู้อนุมัติฉบับนั้นคือผู้บันทึก · อนุมัติวันเดียวกัน (Asia/Bangkok = UTC+7 ไม่มีเวลาออมแสง) · ไม่มีใบที่ไม่ใช่ร่าง (รวม cancelled) ที่ explosion อ้าง id ของฉบับนี้
  // ผู้เรียกตรวจเพิ่มว่า changeLog ต่อท้ายอย่างน้อยหนึ่งรายการ
  const bomBangkokDay = (ms) => Math.floor((Number(ms) + 7 * 3600000) / 86400000);
  const bomEditInPlace = (next, old, record, actor, at) => old.status === "approved" && record.status === "approved" && old.approvedBy === actor.name
    && bomBangkokDay(old.approvedAt) === bomBangkokDay(at)
    && !next.boms.some((row) => row.itemCode === old.itemCode && Number(row.revision) > Number(old.revision))
    && !next.orders.some((order) => order.status !== "draft" && Array.isArray(order.explosion) && order.explosion.some((line) => line?.bomId === old.id));
  // กฎของงาน (ตรงกับ bom_save_jobs): งานใหม่เกิดตอนปล่อยผลิตเท่านั้น (queued ว่าง) · แก้งานได้เฉพาะใบที่ released / in_progress ·
  // รายงานต่อท้ายเท่านั้น (ทุกบทบาท) · ยอดดี / เสียที่เปลี่ยนเท่าผลรวมรายงานใหม่ทุกผู้เรียก · พนักงานแผนก: งาน done แล้วแก้ไม่ได้ ยอดลดไม่ได้ · ผูก WO ได้เฉพาะงานแผนก RB
  // rfCancel =คิว WO ที่ต้องยกเลิก / หยุดหลังบันทึกสำเร็จ (bomRfFollow): ฝ่ายวางแผนปิดงานที่ผูก WO ใส่ op "closeJob" (ตรงกับ private.bom_cancel_rf_job ของ 20261129010000)
  function bomJobRules(prev, record, actor, next, released, action = "", rfCancel = null) {
    if (!JOB_STATUSES.includes(record.status) || !JOB_DEPTS.includes(record.dept)) fail("BOM_INVALID_JOB");
    const order = next.orders.find((row) => row.id === record.orderId);
    const reports = Array.isArray(record.reports) ? record.reports : [];
    if (!prev) {
      if (!order) fail("BOM_INVALID_JOB");
      if (!released.includes(order.id)) fail("BOM_INVALID_TRANSITION");
      if (record.status !== "queued" || Number(record.qtyDone) > 0 || Number(record.qtyReject) > 0 || record.externalRef || reports.length) fail("BOM_INVALID_JOB");
      return;
    }
    const oldReports = Array.isArray(prev.reports) ? prev.reports : [];
    if (reports.length < oldReports.length || oldReports.some((entry, index) => bomCanon(entry) !== bomCanon(reports[index]))) fail("BOM_FORBIDDEN");
    if (!order || !["released", "in_progress"].includes(order.status)) fail("BOM_INVALID_TRANSITION");
    const mode = bomJobClosing(prev, record, actor, action);
    const sameOutput = (Number(record.qtyDone) || 0) === (Number(prev.qtyDone) || 0) && (Number(record.qtyReject) || 0) === (Number(prev.qtyReject) || 0);
    // พักงานต้องมีเหตุผล ทุกผู้เรียกทุก action · การพักไม่เปลี่ยนยอด (ตรงกับ bom_save_jobs ของ 20261128010000)
    if (record.status === "hold" && prev.status !== "hold" && mode !== "hold") fail("BOM_INVALID_JOB");
    if (mode === "hold" && !sameOutput) fail("BOM_INVALID_JOB");
    // งานที่ผูก WO (แถวเดิมหรือแถวที่ส่งมา): ยอดและรายงานมาจาก RubberFlow เท่านั้น · รายการใหม่ได้เฉพาะเหตุผลของการปิด / การพัก หนึ่งรายการ
    if ((prev.externalRef?.woId || record.externalRef?.woId) && (!sameOutput || reports.length - oldReports.length > (mode ? 1 : 0))) fail("BOM_INVALID_JOB");
    if (record.externalRef && prev.dept !== "RB") fail("BOM_INVALID_JOB");
    // ปิดงานโดยฝ่ายวางแผน: ยอดดี / เสียต้องเท่าเดิม (ปิดงานไม่เพิ่มหรือลดยอด)
    const closing = mode === "close";
    if (closing && (Number(record.qtyDone) !== Number(prev.qtyDone) || Number(record.qtyReject) !== Number(prev.qtyReject))) fail("BOM_INVALID_JOB");
    // งานที่เปลี่ยนเป็น done โดยไม่มีรายการเหตุผลของการปิดงาน ต้องถึงยอดแผนแล้ว ทุกผู้เรียกทุก action (ตรงกับ bom_save_jobs ของ 20261126010000: qtyDone + 1e-9 >= qtyPlanned)
    if (record.status === "done" && prev.status !== "done" && !closing && (Number(record.qtyDone) || 0) + 1e-9 < Math.max(Number(record.qtyPlanned) || 0, Number(prev.qtyPlanned) || 0)) fail("BOM_INVALID_JOB");
    // ลดยอดแผนของงานที่เริ่มแล้วไม่ได้ ทุกผู้เรียกทุก action รวมกลุ่มวางแผน (ตรงกับ bom_save_jobs ของ 20261127010000): แถวเดิมเริ่มแล้ว (bomJobStarted)
    // หรือแถวที่ส่งมาเริ่มงานในคำสั่งเดียวกัน (สถานะไม่ใช่รอคิว มียอดดี / เสีย หรือมีรายงาน) · เพิ่มยอดแผน และแก้ยอดแผนของงานที่ยังไม่เริ่มทำได้
    const startsNow = record.status !== "queued" || Number(record.qtyDone) > 0 || Number(record.qtyReject) > 0 || reports.length > 0;
    if (Number(record.qtyPlanned) < Number(prev.qtyPlanned) && (bomJobStarted(prev) || startsNow)) fail("BOM_INVALID_JOB");
    // งานของซื้อที่เบิกไปแล้ว (qtyDone > 0 หรือ done): แก้ช่องโครงสร้าง / WO ไม่ได้ ทุก action ทุกผู้เรียก (ตรงกับ bom_save_jobs ของ 20261124010000)
    // การแก้ช่องผลงานไปทาง bomCheckRecord ("part") ก่อนถึงตรงนี้ · แถวที่เท่าเดิมไม่ถูกปฏิเสธ (SQL ข้ามแถวที่ไม่เปลี่ยน)
    if (bomIsPartJob(prev) && (Number(prev.qtyDone) > 0 || prev.status === "done") && bomJobShapeChanged(prev, record)) fail("BOM_INVALID_JOB");
    // งาน PK / FG (ตัวตนจากแถวเดิม): ยอด PK รวมของสินค้านั้นในใบหลังแก้ต้องไม่ต่ำกว่ายอดที่ WH รับเข้าคลังแล้ว ไม่งั้นใบค้างปิดไม่ได้ (ตรงกับ bom_save_jobs ของ 20261122010000) · ลดยอดหรือย้ายไปสินค้า/ชนิด/แผนกอื่นเหมือนกัน
    if (prev.dept === "PK" && prev.kind === "FG") {
      const contrib = record.dept === "PK" && record.kind === "FG" && record.itemCode === prev.itemCode ? Number(record.qtyDone) || 0 : 0;
      const before = Number(prev.qtyDone) || 0;
      if (contrib < before) {
        const made = next.jobs.filter((job) => job.orderId === prev.orderId && job.dept === "PK" && job.kind === "FG" && job.itemCode === prev.itemCode).reduce((total, job) => total + (Number(job.qtyDone) || 0), 0);
        // รับเข้าสุทธิ (receive − unreceive · 20261128020000 private.bom_fg_total หักแถวย้อน)
        const received = bomFgFigures(next.fgMoves, prev.orderId, prev.itemCode).own;
        if (bomFgRound(made - before + contrib) + 1e-9 < bomFgRound(received)) fail("BOM_INVALID_JOB");
      }
    }
    const workChanged = ["status", "qtyDone", "qtyReject", "reports"].some((key) => bomCanon(prev[key] ?? null) !== bomCanon(record[key] ?? null));
    if (workChanged) {
      // พนักงานแผนก: งาน done แก้ไม่ได้ ยอดลดไม่ได้
      if (!bomIsPlanner(actor)) {
        if (prev.status === "done") fail("BOM_INVALID_TRANSITION");
        if (Number(record.qtyDone) < Number(prev.qtyDone) || Number(record.qtyReject) < Number(prev.qtyReject)) fail("BOM_INVALID_JOB");
      }
      // ทุกผู้เรียกรวมกลุ่มวางแผน (20261129010000): ยอดที่เปลี่ยนต้องเท่าผลรวมของรายการรายงานใหม่ในคำสั่งเดียวกัน (ยอดจึงลดไม่ได้)
      const sum = (key) => reports.slice(oldReports.length).reduce((total, entry) => total + (Number(entry?.[key]) || 0), 0);
      if (Math.abs(((Number(record.qtyDone) || 0) - (Number(prev.qtyDone) || 0)) - sum("good")) > 0.001 || Math.abs(((Number(record.qtyReject) || 0) - (Number(prev.qtyReject) || 0)) - sum("reject")) > 0.001) fail("BOM_INVALID_JOB");
    }
    // ฝ่ายวางแผนปิดงานที่ผูก WO พร้อมเหตุผล: WO planned / released ยกเลิก · in_progress / on_hold หยุด · completed / cancelled คงเดิม (bomRfCancelOp กรองสถานะเอง)
    // งาน GR ที่ตั้งขั้นตอนแล้ว: ยอดดี / เสียมาจากผลรายวันเท่านั้น (trigger bom_jobs_gr_guard ของ 20261216010000 · ทุกผู้เรียกทุก action)
    if ((next.grPlans ?? []).some((plan) => plan.jobId === prev.id) && !sameOutput) fail("BOM_INVALID_JOB");
    // งาน GR ที่มีผลรายวันแล้ว (ทุกสถานะของผล) คืนกลับเป็นรอคิวไม่ได้ (trigger bom_jobs_gr_guard ของ 20261216010000)
    if (record.status === "queued" && prev.status !== "queued" && (next.grRecords ?? []).some((entry) => entry.jobId === prev.id)) fail("BOM_INVALID_TRANSITION");
    if (closing && rfCancel && (record.externalRef?.woId ?? prev.externalRef?.woId)) rfCancel.push(bomRfCancelOp("closeJob", [{ ...prev, externalRef: record.externalRef ?? prev.externalRef }]));
  }
  // ---- สต็อกของซื้อ (ตรงกับ private.bom_save_stock / bom_issue_parts) ----
  // ตรงกับ private.bom_code: ตัดช่องว่างทุกตัว ยุบ "-" ที่ติดกันเหลือตัวเดียว แล้วเป็นตัวใหญ่
  const bomCode = (value) => String(value ?? "").replace(/\s+/g, "").replace(/-{2,}/g, "-").toUpperCase();
  const bomStockNum = (value) => { if (value === undefined || value === null) return null; if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1e9) fail("BOM_INVALID_STOCK"); return value; };
  // id ขึ้นต้นด้วยลำดับการเขียน: ประวัติที่เกิดในมิลลิวินาทีเดียวกันเรียงตามลำดับที่เขียนจริง (ฐานข้อมูลเรียงตาม created_at ระดับไมโครวินาที)
  const bomMoveId = (stockMoves) => `${String(stockMoves.length + 1).padStart(8, "0")}-${newEpoch()}`;
  const bomMove = (next, nextVersion, at, itemCode, kind, qty, balance, ref, who, note = null) => {
    const id = bomMoveId(next.stockMoves);
    next.stockMoves.push({ id, itemCode, kind, qty, balance, ref: ref ?? null, at, by: who, note });
    next.versions.stockMoves[id] = nextVersion;
  };
  // แถว { itemCode, qty?, safetyQty? }: รหัสต้องเป็นของซื้อ · ชนก่อนสิทธิ์ · เปลี่ยนยอดต้องเป็นกลุ่มวางแผนหรือ ST/WH · เปลี่ยนสต็อกขั้นต่ำต้องเป็นกลุ่มวางแผน · ยอดเปลี่ยน = ประวัติ count
  function bomSaveStock(next, rows, base, cur, nextVersion, actor, at) {
    const mayCount = bomIsPlanner(actor) || ["ST", "WH"].includes(actor.dept);
    const seen = new Set();
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) fail("BOM_INVALID_STOCK");
      const code = bomCode(row.itemCode);
      if (!code || code.length > 60 || seen.has(code)) fail("BOM_INVALID_STOCK");
      seen.add(code);
      const qty = bomStockNum(row.qty);
      const safety = bomStockNum(row.safetyQty);
      if (!next.items.some((item) => item.code === code && item.kind === "PURCHASED")) fail("BOM_INVALID_STOCK");
      const old = next.stock.find((entry) => entry.itemCode === code);
      const newQty = qty ?? old?.qty ?? 0;
      const newSafety = safety ?? old?.safetyQty ?? 0;
      if (newQty === (old?.qty ?? 0) && newSafety === (old?.safetyQty ?? 0)) continue;
      if (old && (next.versions.stock[code] ?? 0) > base && (next.versions.stock[code] ?? 0) <= cur) fail("BOM_STALE");
      if (newQty !== (old?.qty ?? 0) && !mayCount) fail("BOM_FORBIDDEN");
      if (newSafety !== (old?.safetyQty ?? 0) && !(bomIsPlanner(actor) || actor.dept === "ST")) fail("BOM_FORBIDDEN"); // สต็อกขั้นต่ำ: กลุ่มวางแผนหรือแผนก ST (20261120010000)
      const countedNow = newQty !== (old?.qty ?? 0);
      const out = { itemCode: code, qty: newQty, safetyQty: newSafety, countedAt: countedNow ? at : old?.countedAt ?? null, countedBy: countedNow ? actor.name : old?.countedBy ?? "", updatedAt: at };
      if (old) next.stock[next.stock.indexOf(old)] = out; else next.stock.push(out);
      next.versions.stock[code] = nextVersion;
      if (countedNow) bomMove(next, nextVersion, at, code, "count", Math.round((newQty - (old?.qty ?? 0)) * 1e9) / 1e9, newQty, null, actor.name);
    }
  }
  // เบิกจ่ายของซื้อรายใบ (ตรงกับ private.bom_issue_parts ของ 20261123020000): ผู้เรียกกลุ่มวางแผน/ST · แถวเป็นงานของซื้อที่ยังไม่ done ของใบเดียว อย่างน้อยหนึ่งแถว (ไม่ต้องครบทุกงาน)
  // แต่ละแถว qtyDone = ยอดเบิกสะสมใหม่ (ตัวเลข 0..1e9 มากกว่าที่เก็บ ทศนิยมไม่เกิน 4 ตำแหน่งหรือเท่าแผน) · qtyPlanned = ที่เก็บ · status = done เมื่อยอดสะสมใหม่ >= แผน ไม่เช่นนั้น in_progress (ผิดข้อใด = BOM_INVALID_JOB)
  // ยอดครั้งนี้ (ใหม่ - ที่เก็บ) เกินสต็อกแถวใด = ไม่จ่ายเลย (BOM_STALE ถ้าแถวสต็อกเหล่านั้นเปลี่ยนหลัง base ไม่เช่นนั้น BOM_INSUFFICIENT_STOCK) · ผ่าน = หักสต็อก เขียน issue ตั้งยอด/สถานะของงาน
  const bomIssueNum = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1e9 ? value : null);
  function bomIssueParts(next, rows, base, cur, nextVersion, actor, at) {
    if (!(bomIsPlanner(actor) || actor.dept === "ST")) fail("BOM_FORBIDDEN");
    if (!rows.length) fail("BOM_INVALID_JOB");
    const picks = [];
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) fail("BOM_INVALID_JOB");
      const job = next.jobs.find((entry) => entry.id === row.id);
      if (!job || !bomIsPartJob(job) || job.status === "done" || (picks.length && job.orderId !== picks[0].job.orderId) || picks.some((pick) => pick.job === job)) fail("BOM_INVALID_JOB");
      const total = bomIssueNum(row.qtyDone);
      const stored = Number(job.qtyDone) || 0;
      // ทศนิยมเกิน 4 ตำแหน่ง = ปฏิเสธ เว้นแต่เท่าแผนพอดี (ตรงกับ round(v_total, 4) ของฐานข้อมูล)
      if (total === null || total <= stored || (total !== Math.round(total * 1e4) / 1e4 && total !== Number(job.qtyPlanned))
          || bomIssueNum(row.qtyPlanned) !== Number(job.qtyPlanned)
          || row.status !== (total >= Number(job.qtyPlanned) ? "done" : "in_progress")) fail("BOM_INVALID_JOB");
      picks.push({ job, total, amount: Math.round((total - stored) * 1e9) / 1e9 });
    }
    const order = next.orders.find((entry) => entry.id === picks[0].job.orderId);
    if (!["released", "in_progress"].includes(order?.status)) fail("BOM_INVALID_TRANSITION");
    const lines = picks.slice().sort((a, b) => bomCmp(a.job.itemCode, b.job.itemCode)).map((pick) => ({ ...pick, row: next.stock.find((entry) => entry.itemCode === pick.job.itemCode) }));
    if (lines.some((line) => line.amount > (line.row?.qty ?? 0))) {
      if (lines.some((line) => line.row && (next.versions.stock[line.row.itemCode] ?? 0) > base && (next.versions.stock[line.row.itemCode] ?? 0) <= cur)) fail("BOM_STALE");
      fail("BOM_INSUFFICIENT_STOCK");
    }
    for (const { job, total, amount, row } of lines) {
      const balance = Math.round((row.qty - amount) * 1e9) / 1e9;
      next.stock[next.stock.indexOf(row)] = { ...row, qty: balance, updatedAt: at };
      next.versions.stock[row.itemCode] = nextVersion;
      bomMove(next, nextVersion, at, job.itemCode, "issue", -amount, balance, order.id, actor.name);
      const done = total >= Number(job.qtyPlanned);
      job.status = done ? "done" : "in_progress";
      job.qtyDone = total;
      if (done) job.doneAt = job.doneAt ?? at;
      else delete job.doneAt;
      next.versions.jobs[job.id] = nextVersion;
    }
    // งานเริ่มแล้ว: ใบ released -> in_progress (กติกางานเริ่มเดิม)
    if (order.status === "released") { order.status = "in_progress"; next.versions.orders[order.id] = nextVersion; }
    return picks.length;
  }
  // คืนของซื้อรายใบ PI (ตรงกับ private.bom_return_parts / bom_part_returned): แถวเดียว { orderId, mode, reason, lines? } ลำดับตรวจ: รูปแถว → ชน → สิทธิ์ → สถานะใบ → ยอด
  // ยอดที่คืนไปแล้ว = ผลรวม 'return' ของ (เลข PI, รายการ) ตั้งแต่ 'issue' ล่าสุดของคู่นั้น (ตามลำดับเขียนใน next.stockMoves) · คืนจำนวนประวัติที่เขียน
  const bomPartReturned = (next, piNo, code) => {
    let total = 0;
    for (const move of next.stockMoves) {
      if (move.ref !== piNo || move.itemCode !== code) continue;
      if (move.kind === "issue") total = 0; else if (move.kind === "return") total += move.qty;
    }
    return Math.round(total * 1e9) / 1e9;
  };
  function bomReturnParts(next, rows, base, cur, nextVersion, actor, at) {
    const bad = () => fail("BOM_INVALID_RETURN");
    const text = (value, max, min) => { if (value === undefined || value === null) value = ""; if (typeof value !== "string") bad(); const t = value.trim(); if (t.length < min || t.length > max) bad(); return t; };
    if (!Array.isArray(rows) || rows.length !== 1) bad();
    const row = rows[0];
    if (!row || typeof row !== "object" || Array.isArray(row)) bad();
    const mode = text(row.mode, 10, 1);
    if (mode !== "undo" && mode !== "leftover") bad();
    const reason = text(row.reason, 200, 1);
    const wanted = new Map();
    if (mode === "undo") {
      if (row.lines !== undefined && row.lines !== null && !(Array.isArray(row.lines) && row.lines.length === 0)) bad();
    } else {
      if (!Array.isArray(row.lines) || row.lines.length < 1 || row.lines.length > 100) bad();
      for (const entry of row.lines) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) bad();
        const code = bomCode(text(entry.itemCode, 60, 1));
        if (wanted.has(code) || typeof entry.qty !== "number" || !Number.isFinite(entry.qty) || entry.qty <= 0 || entry.qty > 1e9) bad();
        wanted.set(code, entry.qty);
      }
    }
    const order = next.orders.find((entry) => entry.id === text(row.orderId, 40, 1).toUpperCase()) ?? bad();
    const partJobs = next.jobs.filter((job) => job.orderId === order.id && bomIsPartJob(job));
    const items = new Set(partJobs.map((job) => job.itemCode));
    const newer = (version) => (version ?? 0) > base && (version ?? 0) <= cur;
    if (partJobs.some((job) => newer(next.versions.jobs[job.id])) || next.stock.some((entry) => items.has(entry.itemCode) && newer(next.versions.stock[entry.itemCode]))) fail("BOM_STALE");
    if (!(bomIsPlanner(actor) || actor.dept === "ST")) fail("BOM_FORBIDDEN");
    // งานที่นับว่าเบิกแล้ว (ตรงกับ private.bom_return_parts ของ 20261123020000): ยกเลิกการเบิกจ่าย = done หรือเบิกไปบางส่วน (qtyDone > 0)
    // คืนของเหลือ = done · หรือเบิกไปบางส่วนเมื่อใบปิดแล้ว (completed: เบิกส่วนที่เหลือ / ยกเลิกการเบิกจ่ายไม่ได้แล้ว)
    const issuedJob = (job) => job.status === "done" || Number(job.qtyDone) > 0;
    const issuedOf = (code, withPartial = false) => {
      const done = partJobs.filter((job) => (withPartial ? issuedJob(job) : job.status === "done") && job.itemCode === code);
      return done.length ? done.reduce((sum, job) => sum + Number(job.qtyDone), 0) : null;
    };
    const add = (code, qty) => {
      const old = next.stock.find((entry) => entry.itemCode === code);
      const balance = Math.round(((old?.qty ?? 0) + qty) * 1e9) / 1e9;
      const out = { itemCode: code, qty: balance, safetyQty: old?.safetyQty ?? 0, countedAt: old?.countedAt ?? null, countedBy: old?.countedBy ?? "", updatedAt: at };
      if (old) next.stock[next.stock.indexOf(old)] = out; else next.stock.push(out);
      next.versions.stock[code] = nextVersion;
      bomMove(next, nextVersion, at, code, "return", qty, balance, order.id, actor.name, reason);
    };
    let moves = 0;
    if (mode === "undo") {
      if (!["released", "in_progress"].includes(order.status)) fail("BOM_INVALID_TRANSITION");
      const codes = [...new Set(partJobs.filter(issuedJob).map((job) => job.itemCode))].sort(bomCmp);
      if (!codes.length) bad();
      for (const code of codes) {
        const left = Math.round((issuedOf(code, true) - bomPartReturned(next, order.id, code)) * 1e9) / 1e9;
        if (left > 0) { add(code, left); moves += 1; }
      }
      for (const job of partJobs.filter(issuedJob)) {
        job.status = "queued";
        job.qtyDone = 0;
        delete job.doneAt;
        next.versions.jobs[job.id] = nextVersion;
      }
    } else {
      // ใบที่ยกเลิกแล้วคืนของเหลือได้เหมือนใบที่ปิดแล้ว (ตรงกับ bom_return_parts ของ 20261128010000)
      if (!["released", "in_progress", "completed", "cancelled"].includes(order.status)) fail("BOM_INVALID_TRANSITION");
      for (const code of [...wanted.keys()].sort(bomCmp)) {
        const issued = issuedOf(code, ["completed", "cancelled"].includes(order.status));
        if (issued === null || wanted.get(code) > Math.round((issued - bomPartReturned(next, order.id, code)) * 1e9) / 1e9) bad();
        add(code, wanted.get(code));
        moves += 1;
      }
    }
    return moves;
  }
  const BOM_RETURN_ACTIONS = ["undoOrderParts", "returnOrderParts"];
  // การแจ้งของฝ่ายขาย (20261226010000 รอบ 2): ส่วน orderRequests ↔ decideOrderRequest (ส่งแถวใบได้หนึ่งแถว) · ผิด / ไม่ใช่หนึ่งแถว = BOM_INVALID_REQUEST
  const BOM_REQUEST_ACTIONS = ["decideOrderRequest"];
  // action ที่ฝ่ายขายเรียกได้ (private.bom_sales_actions · ด่านหยาบ)
  const BOM_SALES_ACTIONS = ["createOrder", "addOrderItem", "removeOrderItem", "updateOrderItem", "updateOrderHeader", "cancelOrder", "saveCustomer",
    "sendOrderToPlanning"];
  // รายการ action ที่ฐานข้อมูลรับ (ตรงกับ private.bom_client_actions() และ private.bom_staff_actions() ของ 20261125010000) · completeOrder ไม่อยู่ในรายการแล้ว
  const BOM_CLIENT_ACTIONS = ["saveItem", "saveBom", "saveBomTree", "linkCompound", "importFlat",
    "saveColor", "saveColorSet", "removeColorSet", "learnColorSet", "savePackage", "removePackage", "createVariant",
    "saveRouting", "saveProcess", "setItemCost", "setItemImage",
    "createOrder", "addOrderItem", "removeOrderItem", "updateOrderItem", "explodeOrder", "releaseOrder",
    "setStockCount", "setStockCounts", "cancelOrder",
    "reportJob", "setJobStatus", "linkJobToRubberFlow", "saveCustomer",
    "countPartStock", "issueOrderParts", "undoOrderParts", "returnOrderParts",
    "receiveFg", "deliverFg", "closeOrderShort", "closeOrder", "reverseFg",
    "receiveRods", "decideRods", "issueRods", "reverseRodIssue", "adjustRods", "receiveRodsOpening", "setRodLocation",
    "saveGrConfig", "setGrJobSteps", "addGrRecord", "editGrRecord", "voidGrRecord", "requestRods", "cancelRodRequest", "sendGrToPk", "receiveGrAtPk", "cancelGrHandover",
    "assignGrWork", "cancelGrAssignment", "startGrWork", "pauseGrWork", "submitGrWork", "closeGrAssignment", "startGrOt", "confirmGrOt",
    "sendToPk", "receiveAtPk", "cancelHandover", "sendPkToWh", "cancelPkToWh",
    "updateOrderHeader", "sendOrderToPlanning", "decideOrderRequest", "addJobsForChanges"];
  // reverseFg (20261128020000) ไม่อยู่ในรายการของพนักงาน: พนักงาน WH ได้ BOM_FORBIDDEN ที่ด่านหยาบ · ผู้จัดการแผนก WH อยู่ในกลุ่มวางแผนอยู่แล้ว
  // คลังยางเส้นยาว (20261202010000 · 20261204010000): adjustRods อยู่ในรายการของพนักงานแล้ว (SR ปรับยอดเองได้ สิทธิ์จริงตรวจในตัวเขียน) · receiveRodsOpening / setRodLocation ของ SR
  const BOM_STAFF_ACTIONS = ["setStockCount", "setStockCounts", "reportJob", "setJobStatus", "linkJobToRubberFlow", "countPartStock", "issueOrderParts", "undoOrderParts", "returnOrderParts",
    "receiveFg", "deliverFg", "closeOrderShort", "closeOrder", "receiveRods", "decideRods", "issueRods", "reverseRodIssue", "adjustRods", "receiveRodsOpening", "setRodLocation",
    "saveGrConfig", "setGrJobSteps", "addGrRecord", "editGrRecord", "voidGrRecord", "requestRods", "cancelRodRequest", "sendGrToPk", "receiveGrAtPk", "cancelGrHandover",
    "assignGrWork", "cancelGrAssignment", "startGrWork", "pauseGrWork", "submitGrWork", "closeGrAssignment", "startGrOt", "confirmGrOt",
    "sendToPk", "receiveAtPk", "cancelHandover", "sendPkToWh", "cancelPkToWh"];
  // สินค้าสำเร็จรูป (ตรงกับสัญญา bom-wh-fg และ bom-fg-stock): แถวเดียว { orderId, kind, lines?, note? } ลำดับตรวจ: รูปคำขอ (รวมใบที่ไม่รู้จัก/สินค้านอกใบ) → สิทธิ์ (แผนก WH หรือ admin) → สถานะใบ → ยอด
  // ต่อใบ O รหัส X: own = Σ receive · in = Σ transfer − Σ untransfer ของใบนี้ · out = Σ transfer − Σ untransfer ที่ fromOrderId = O · delivered = Σ deliver · have = own + in
  // งานผลิต = ทุกงานของใบยกเว้นการเบิกของซื้อ (ST / PURCHASED) · ปิดใบทุกทางต้องให้ทุกงานผลิตเสร็จก่อน (20261125010000)
  // receive: ใบ released/in_progress/completed · own + qty ≤ ยอดที่งาน PK (FG) รายงาน · หลังรับ ใบที่ยังไม่ปิด ทุกงานผลิตเสร็จ และมีของครบ (have ≥ สั่ง) ทุกสินค้า → completed
  // deliver: ใบ released/in_progress/completed · ส่งมอบรวม + qty ≤ have − out
  // close (closeOrderShort): ใบ released/in_progress · งาน PK ทุกงานเสร็จ · ทุกงานผลิตเสร็จ · ทุกสินค้า own = ที่ PK ทำ · มีสินค้าที่ have < สั่ง (ไม่ผ่าน = BOM_INVALID_TRANSITION) · ปิดแล้วใบเป็น completed
  // close (closeOrder): ไม่มี lines ไม่มี note · ใบ released/in_progress · ทุกงานผลิตเสร็จ · ทุกสินค้า have ≥ สั่ง · แถว close ใช้ข้อความคงที่ของเซิร์ฟเวอร์
  // reverse (reverseFg · 20261128020000): ย้อนรับเข้า / ย้อนส่งมอบหนึ่งแถว { orderId, kind: "reverse", moveId, note } ตัวเขียน bomFgReverse (ตรงกับ private.bom_fg_reverse)
  const BOM_FG_ACTIONS = { receiveFg: "receive", deliverFg: "deliver", closeOrderShort: "close", closeOrder: "close", reverseFg: "reverse" };
  const BOM_FULL_CLOSE_NOTE = "รับครบ ปิดใบโดยคลังสินค้า";
  const bomFgKind = (action) => (Object.hasOwn(BOM_FG_ACTIONS, action) ? BOM_FG_ACTIONS[action] : null);
  const bomFgRound = (n) => Math.round(n * 1e9) / 1e9;
  const BOM_FG_STOCK_STATUS = ["released", "in_progress", "completed"];
  const bomFgOrdered = (order, code) => bomFgRound((order.items ?? []).filter((item) => item.fgCode === code).reduce((total, item) => total + (Number(item.qty) || 0), 0));
  // own / in / out / delivered ของ (ใบ, รหัส) จากประวัติทั้งหมด · own และ delivered หักแถวย้อน (unreceive / undeliver) ตรงกับ private.bom_fg_total ของ 20261128020000
  function bomFgFigures(moves, orderId, code) {
    const f = { own: 0, inn: 0, out: 0, delivered: 0 };
    for (const move of moves) {
      if (move.fgCode !== code) continue;
      const sign = move.kind === "untransfer" ? -1 : 1;
      if (move.orderId === orderId) {
        if (move.kind === "receive") f.own += move.qty;
        else if (move.kind === "unreceive") f.own -= move.qty;
        else if (move.kind === "deliver") f.delivered += move.qty;
        else if (move.kind === "undeliver") f.delivered -= move.qty;
        else if (move.kind === "transfer" || move.kind === "untransfer") f.inn += sign * move.qty;
      }
      if (move.fromOrderId === orderId && (move.kind === "transfer" || move.kind === "untransfer")) f.out += sign * move.qty;
    }
    return { own: bomFgRound(f.own), inn: bomFgRound(f.inn), out: bomFgRound(f.out), delivered: bomFgRound(f.delivered) };
  }
  // สต็อกสินค้าสำเร็จรูปของใบ O รหัส X = max(0, have − out − max(สั่ง, ส่งมอบ)) เฉพาะใบ released / in_progress / completed
  // และใบที่ยกเลิกแล้ว (จำนวนสั่ง = 0: ของที่ใบนั้นรับเข้าเองอยู่ในคลังต่อเป็นสต็อก · ตรงกับ bom_fg_free ของ 20261128010000) · ใบที่ยกเลิกรับเข้า / ส่งมอบเองไม่ได้ (BOM_FG_STOCK_STATUS)
  const bomFgFree = (moves, order, code) => {
    if (!BOM_FG_STOCK_STATUS.includes(order.status) && order.status !== "cancelled") return 0;
    const f = bomFgFigures(moves, order.id, code);
    // ใบที่ฝ่ายขายยกเลิกกลางทางแล้วเลือกผลิตต่อ (salesCancelChoice continue · 20261226010000) นับสั่ง = 0 เหมือนใบที่ยกเลิก
    return Math.max(0, bomFgRound(f.own + f.inn - f.out - Math.max(order.status === "cancelled" || order.salesCancelChoice === "continue" ? 0 : bomFgOrdered(order, code), f.delivered)));
  };
  function bomFgMoves(next, rows, nextVersion, actor, at, action) {
    const bad = () => fail("BOM_INVALID_FG");
    const kind = bomFgKind(action) ?? bad();
    if (!Array.isArray(rows) || rows.length !== 1) bad();
    const row = rows[0];
    if (!row || typeof row !== "object" || Array.isArray(row) || row.kind !== kind) bad();
    if (typeof row.orderId !== "string" || !row.orderId.trim() || row.orderId.length > 40) bad();
    let note = row.note === undefined || row.note === null ? "" : typeof row.note === "string" ? row.note.trim() : bad();
    if (note.length > 300) bad();
    const wanted = [];
    const full = action === "closeOrder";
    if (kind === "close") {
      if (row.lines !== undefined && row.lines !== null && !(Array.isArray(row.lines) && row.lines.length === 0)) bad();
      // ปิดใบเมื่อรับครบ: client ไม่ส่งเหตุผล (ว่างหรือไม่ส่ง) แถว close ใช้ข้อความของเซิร์ฟเวอร์ · ปิดรับไม่ครบต้องมีเหตุผล 3-300
      if (full) { if (note.length) bad(); note = BOM_FULL_CLOSE_NOTE; } else if (note.length < 3) bad();
    } else {
      if (!Array.isArray(row.lines) || row.lines.length < 1 || row.lines.length > 500) bad();
      for (const line of row.lines) {
        if (!line || typeof line !== "object" || Array.isArray(line) || typeof line.fgCode !== "string") bad();
        const code = bomCode(line.fgCode);
        if (!code || wanted.some((entry) => entry.fgCode === code)) bad();
        if (typeof line.qty !== "number" || !Number.isFinite(line.qty) || line.qty <= 0 || line.qty > 1e9) bad();
        wanted.push({ fgCode: code, qty: line.qty });
      }
    }
    if (!(actor.role === "admin" || actor.dept === "WH")) fail("BOM_FORBIDDEN");
    // ใบที่ไม่รู้จักและสินค้านอกใบตรวจหลังสิทธิ์ (ต้องมีแถวใบก่อน) ตรงกับ private.bom_fg_move
    const order = next.orders.find((entry) => entry.id === row.orderId.trim().toUpperCase()) ?? bad();
    if (wanted.some((line) => !(order.items ?? []).some((item) => item.fgCode === line.fgCode))) bad();
    const pkJobs = next.jobs.filter((job) => job.orderId === order.id && job.dept === "PK");
    // ทุกงานผลิต (ไม่นับการเบิกของซื้อ ST / PURCHASED) เสร็จแล้ว · ใบที่ไม่มีงานผลิตถือว่าครบ (ตรงกับ v_prod_done ของ 20261125010000)
    const prodDone = next.jobs.every((job) => job.orderId !== order.id || bomIsPartJob(job) || job.status === "done");
    const made = (code) => bomFgRound(pkJobs.filter((job) => job.kind === "FG" && job.itemCode === code).reduce((total, job) => total + (Number(job.qtyDone) || 0), 0));
    const products = [...new Set(order.items.map((item) => item.fgCode))].map((code) => {
      const f = bomFgFigures(next.fgMoves, order.id, code);
      return { fgCode: code, ordered: bomFgOrdered(order, code), made: made(code), ...f, have: bomFgRound(f.own + f.inn) };
    });
    const productOf = (code) => products.find((product) => product.fgCode === code);
    const push = (fgCode, qty) => {
      const id = bomMoveId(next.fgMoves);
      next.fgMoves.push({ id, orderId: order.id, fgCode, kind, qty, note, at, by: actor.name });
      next.versions.fgMoves[id] = nextVersion;
    };
    let closed = false;
    const closeNow = () => { order.status = "completed"; order.completedAt = at; next.versions.orders[order.id] = nextVersion; closed = true; };
    if (kind === "receive") {
      if (!BOM_FG_STOCK_STATUS.includes(order.status)) fail("BOM_INVALID_TRANSITION");
      // 20261224010000: และไม่เกินที่ PK ส่งให้ WH แล้ว (private.bom_fg_pk_sent) · เพดาน = min(ยอดที่ PK ทำ, ที่ PK ส่ง)
      const shipped = (code) => bomFgRound((next.grHandovers ?? []).filter((row) => row.orderId === order.id && row.itemCode === code && (row.toDept ?? "PK") === "WH" && row.status !== "cancelled")
        .reduce((total, row) => total + (Number(row.qty) || 0), 0));
      for (const line of wanted) if (productOf(line.fgCode).own + line.qty > Math.min(productOf(line.fgCode).made, shipped(line.fgCode)) + 1e-9) fail("BOM_FG_EXCEEDS");
      for (const line of wanted) push(line.fgCode, line.qty);
      if (order.status !== "completed" && prodDone && products.every((product) => product.have + (wanted.find((line) => line.fgCode === product.fgCode)?.qty ?? 0) + 1e-9 >= product.ordered)) closeNow();
    } else if (kind === "deliver") {
      if (!BOM_FG_STOCK_STATUS.includes(order.status)) fail("BOM_INVALID_TRANSITION");
      for (const line of wanted) if (productOf(line.fgCode).delivered + line.qty > productOf(line.fgCode).have - productOf(line.fgCode).out + 1e-9) fail("BOM_FG_EXCEEDS");
      for (const line of wanted) push(line.fgCode, line.qty);
    } else if (full) {
      if (!["released", "in_progress"].includes(order.status)) fail("BOM_INVALID_TRANSITION");
      if (!prodDone || !products.length || products.some((product) => product.have + 1e-9 < product.ordered)) fail("BOM_INVALID_TRANSITION");
      push("", 0);
      closeNow();
    } else {
      if (!["released", "in_progress"].includes(order.status)) fail("BOM_INVALID_TRANSITION");
      if (!pkJobs.every((job) => job.status === "done") || !prodDone || !products.every((product) => Math.abs(product.own - product.made) <= 1e-9) || !products.some((product) => product.have + 1e-9 < product.ordered)) fail("BOM_INVALID_TRANSITION");
      push("", 0);
      closeNow();
    }
    // ตรงกับ private.bom_fg_move: จำนวนแถวประวัติที่เขียน (รับ/ส่งมอบ = จำนวนสินค้า ปิดใบ = 1) และใบถูกปิดหรือไม่ (audit นับ orders +1)
    return { moves: kind === "close" ? 1 : wanted.length, closed };
  }
  // ย้อนรับเข้า / ย้อนส่งมอบ (reverseFg · ตรงกับ private.bom_fg_reverse ของ 20261128020000) ลำดับตรวจ: รูปคำขอและเหตุผล 3-300 (BOM_INVALID_FG)
  // → สิทธิ์ admin หรือผู้จัดการแผนก WH (BOM_FORBIDDEN) → ใบ (ไม่พบ = BOM_INVALID_FG) → แถวเดิมของใบนี้ชนิด receive / deliver (ไม่ใช่ = BOM_INVALID_FG) → ย้อนแล้ว (BOM_INVALID_TRANSITION)
  // → ใบ released / in_progress / completed (BOM_INVALID_TRANSITION) → ย้อนรับเข้า: have หลังย้อน − out ≥ ส่งมอบสุทธิ และ (out > 0) ≥ จำนวนสั่ง (BOM_FG_EXCEEDS)
  // เขียนแถวย้อน qty = ของแถวเดิม reversesId = id แถวเดิม · ใบที่ปิดแล้วซึ่งมีสินค้าของไม่ครบหลังย้อนรับเข้า = เปิดกลับเป็น in_progress (completedAt หาย)
  function bomFgReverse(next, rows, nextVersion, actor, at) {
    const bad = () => fail("BOM_INVALID_FG");
    if (!Array.isArray(rows) || rows.length !== 1) bad();
    const row = rows[0];
    if (!row || typeof row !== "object" || Array.isArray(row) || row.kind !== "reverse") bad();
    if (typeof row.orderId !== "string" || !row.orderId.trim() || row.orderId.trim().length > 40) bad();
    if (typeof row.moveId !== "string" || !row.moveId.trim()) bad();
    if (row.lines !== undefined && row.lines !== null && !(Array.isArray(row.lines) && row.lines.length === 0)) bad();
    const note = typeof row.note === "string" ? row.note.trim() : bad();
    if (note.length < 3 || note.length > 300) bad();
    if (!(actor.role === "admin" || (actor.dept === "WH" && actor.role === "department_manager"))) fail("BOM_FORBIDDEN");
    const order = next.orders.find((entry) => entry.id === row.orderId.trim().toUpperCase()) ?? bad();
    const move = next.fgMoves.find((entry) => entry.id === row.moveId.trim());
    if (!move || move.orderId !== order.id || !["receive", "deliver"].includes(move.kind)) bad();
    if (next.fgMoves.some((entry) => entry.reversesId === move.id)) fail("BOM_INVALID_TRANSITION");
    if (!BOM_FG_STOCK_STATUS.includes(order.status)) fail("BOM_INVALID_TRANSITION");
    if (move.kind === "receive") {
      const f = bomFgFigures(next.fgMoves, order.id, move.fgCode);
      const left = bomFgRound(f.own + f.inn - move.qty - f.out);
      if (left + 1e-9 < f.delivered) fail("BOM_FG_EXCEEDS");
      if (f.out > 1e-9 && left + 1e-9 < bomFgOrdered(order, move.fgCode)) fail("BOM_FG_EXCEEDS");
    }
    const id = bomMoveId(next.fgMoves);
    next.fgMoves.push({ id, orderId: order.id, fgCode: move.fgCode, kind: move.kind === "receive" ? "unreceive" : "undeliver", qty: move.qty, note, at, by: actor.name, reversesId: move.id });
    next.versions.fgMoves[id] = nextVersion;
    let reopened = false;
    // เทียบรายบรรทัดของใบ (have ของรหัสนั้นกับจำนวนสั่งของบรรทัด) เหมือนเงื่อนไขปิดใบเองของ SQL
    if (move.kind === "receive" && order.status === "completed" && (order.items ?? []).some((item) => {
      const f = bomFgFigures(next.fgMoves, order.id, item.fgCode);
      return bomFgRound(f.own + f.inn) + 1e-9 < (Number(item.qty) || 0);
    })) {
      order.status = "in_progress";
      delete order.completedAt;
      next.versions.orders[order.id] = nextVersion;
      reopened = true;
    }
    return { moves: 1, closed: false, reopened };
  }
  // ปล่อยผลิต (draft → released): สินค้าของใบที่มี stockCounts[รหัส] = n > 0 ต้อง n ≤ จำนวนสั่ง (BOM_INVALID_ORDER) และสต็อกสินค้าสำเร็จรูปของรหัสนั้น ≥ n (BOM_FG_EXCEEDS) แล้วรับ n จากใบต้นทางเรียงใบที่ปล่อยผลิตก่อน
  // (released_at แล้วเลข PI) แถว transfer ต่อใบต้นทาง · ถ้าทุกสินค้ามี have ≥ สั่ง (ได้ครบจากสต็อก) ใบเป็น completed ในคำสั่งเดียวกัน (ตั้ง released_at / completed_at) และใบนี้ต้องไม่มีงาน (แทนกฎ "ต้องมีงานอย่างน้อยหนึ่งงาน")
  // เรียกทันทีหลังเขียนแถวใบที่ปล่อยผลิต ก่อนตรวจงาน (ลำดับเดียวกับ SQL: bom_save_orders ก่อน bom_save_jobs)
  function bomReleaseFgStock(next, order, nextVersion, actor, at) {
    const counts = order.stockCounts && typeof order.stockCounts === "object" && !Array.isArray(order.stockCounts) ? order.stockCounts : {};
    let moves = 0;
    for (const code of [...new Set((order.items ?? []).map((item) => item.fgCode))]) {
      const n = Number(counts[code]);
      if (!(n > 0)) continue;
      if (n > bomFgOrdered(order, code) + 1e-9) fail("BOM_INVALID_ORDER");
      const sources = next.orders.filter((other) => other.id !== order.id).map((other) => ({ order: other, free: bomFgFree(next.fgMoves, other, code) })).filter((entry) => entry.free > 1e-9)
        .sort((a, b) => (Number(a.order.releasedAt) || 0) - (Number(b.order.releasedAt) || 0) || bomCmp(a.order.id, b.order.id));
      if (sources.reduce((total, entry) => total + entry.free, 0) + 1e-9 < n) fail("BOM_FG_EXCEEDS");
      let left = n;
      for (const source of sources) {
        if (left <= 1e-9) break;
        const qty = bomFgRound(Math.min(source.free, left));
        const id = bomMoveId(next.fgMoves);
        next.fgMoves.push({ id, orderId: order.id, fgCode: code, kind: "transfer", qty, note: "", at, by: actor.name, fromOrderId: source.order.id });
        next.versions.fgMoves[id] = nextVersion;
        moves += 1;
        left = bomFgRound(left - qty);
      }
    }
    const products = [...new Set((order.items ?? []).map((item) => item.fgCode))];
    const completed = products.length > 0 && products.every((code) => {
      const f = bomFgFigures(next.fgMoves, order.id, code);
      return f.own + f.inn + 1e-9 >= bomFgOrdered(order, code);
    });
    if (completed) {
      order.status = "completed";
      order.completedAt = at;
      if (!order.releasedAt) order.releasedAt = at;
      next.versions.orders[order.id] = nextVersion;
    }
    return { moves, completed };
  }
  // ยกเลิก / เปิดใบกลับมาแก้ (released / in_progress): ห้ามถ้าใบมีแถว deliver หรือ out > 0 (BOM_INVALID_TRANSITION) ไม่งั้นทุกต้นทางที่ได้สุทธิ > 0 เขียนแถว untransfer (ใบเดียวกัน ต้นทางเดียวกัน ยอด = ที่ได้สุทธิ)
  function bomReturnFgStock(next, orderId, nextVersion, actor, at) {
    const moves = next.fgMoves;
    // ส่งมอบสุทธิ (deliver − undeliver) > 0 ของรหัสใดก็ตาม (20261128020000: การส่งมอบที่ย้อนแล้วไม่นับ)
    if ([...new Set(moves.filter((move) => move.orderId === orderId && move.kind === "deliver").map((move) => move.fgCode))].some((code) => bomFgFigures(moves, orderId, code).delivered > 1e-9)) fail("BOM_INVALID_TRANSITION");
    for (const code of new Set(moves.filter((move) => move.fromOrderId === orderId).map((move) => move.fgCode))) if (bomFgFigures(moves, orderId, code).out > 1e-9) fail("BOM_INVALID_TRANSITION");
    const nets = new Map();
    for (const move of moves) {
      if (move.orderId !== orderId || (move.kind !== "transfer" && move.kind !== "untransfer")) continue;
      const key = `${move.fromOrderId}\u0000${move.fgCode}`;
      nets.set(key, bomFgRound((nets.get(key) ?? 0) + (move.kind === "transfer" ? 1 : -1) * move.qty));
    }
    let written = 0;
    for (const [key, qty] of [...nets].sort((a, b) => bomCmp(a[0], b[0]))) {
      if (!(qty > 1e-9)) continue;
      const [fromOrderId, fgCode] = key.split("\u0000");
      const id = bomMoveId(next.fgMoves);
      next.fgMoves.push({ id, orderId, fgCode, kind: "untransfer", qty, note: "", at, by: actor.name, fromOrderId });
      next.versions.fgMoves[id] = nextVersion;
      written += 1;
    }
    return written;
  }
  // ---- แปรรูปยาง GR (ตรงกับ 20261216010000_bom_gr_module.sql) ----
  // ห้าชุดที่เซิร์ฟเวอร์เขียน (grConfig / grPlans / grRecords / rodRequests / grHandovers) · แถวคำขอเดียวต่อคำสั่ง ส่วนกับ action ต้องคู่กัน (ผิด / ว่าง = BOM_INVALID_GR)
  // ลำดับตรวจเหมือนตัวเขียน private.bom_gr_save_*: รูปแถว (BOM_INVALID_GR) → สิทธิ์ (BOM_FORBIDDEN) → แถวที่อ้าง (BOM_INVALID_GR) → ชนรุ่น (BOM_STALE) → สถานะ (BOM_INVALID_TRANSITION) → กติกา
  // ยอดของงาน GR ที่มีขั้นตอน = ดีของขั้นสุดท้าย / เสียของทุกขั้น (bomGrRecompute = private.bom_gr_recompute) · reportJob ของงานนั้น = BOM_INVALID_JOB (bomJobRules = trigger bom_jobs_gr_guard)
  const BOM_GR_SECTIONS = { saveGrConfig: "grConfig", setGrJobSteps: "grPlans", addGrRecord: "grRecords", editGrRecord: "grRecords", voidGrRecord: "grRecords",
    requestRods: "rodRequests", cancelRodRequest: "rodRequests", sendGrToPk: "grHandovers", receiveGrAtPk: "grHandovers", cancelGrHandover: "grHandovers",
    // ขั้นตอนรายแผนก (20261224010000): ส่งงาน GR / PT / BG → PK · PK รับ · ยกเลิก / ย้อนรับ · PK → WH · ยกเลิกการส่งให้ WH
    sendToPk: "grHandovers", receiveAtPk: "grHandovers", cancelHandover: "grHandovers", sendPkToWh: "grHandovers", cancelPkToWh: "grHandovers",
    // มอบหมายงาน GR (20270302010000): หัวหน้า GR / ฝ่ายวางแผนมอบ · ยกเลิกได้เมื่อผู้ทำยังไม่มีผล
    assignGrWork: "grAssignments", cancelGrAssignment: "grAssignments",
    // เริ่ม / พัก / ส่งงาน / ยืนยันปิด (20270303010000_bom_gr_work_sessions.sql)
    startGrWork: "grAssignments", pauseGrWork: "grAssignments", submitGrWork: "grAssignments", closeGrAssignment: "grAssignments",
    // OT (20270306010000_bom_work_overtime.sql)
    startGrOt: "grAssignments", confirmGrOt: "grAssignments" };
  const BOM_GR_LISTS = ["grConfig", "grPlans", "grRecords", "rodRequests", "grHandovers", "grAssignments"];
  const BOM_GR_DEFAULT = {
    steps: [["GR-01", "รีด", "main"], ["GR-02", "ปั๊ม", "main"], ["GR-03", "เปเปอร์", "main"], ["GR-04", "ตัดยาง", "main"], ["GR-05", "ทากาว", "main"], ["GR-06", "เจียร์", "main"],
      ["GR-07", "เจียร์(หยาบ)", "main"], ["GR-08", "เจียร์(ละเอียด)", "main"], ["GR-09", "เจาะ", "main"], ["GR-11", "ใส่ท่อ", "side"], ["GR-10", "คัดแยก", "side"], ["GR-12", "ตัดยาง(เข้ามุม)", "side"]]
      .map(([code, name, kind], index) => ({ code, name, kind, seq: index + 1, active: true })),
    reasons: ["ขนาดไม่ได้", "ผิวไม่สวย/มีรอย", "กาวไม่ติด", "เจียร์เกิน", "เจาะผิดตำแหน่ง", "ยางมีตำหนิจากต้นทาง", "อื่นๆ"],
    targets: [],
  };
  // ขั้นตอนรายแผนก PT / BG / PK (private.bom_dept_default_config ของ 20261224010000)
  const bomDeptDefault = (steps, reasons) => ({ steps: steps.map(([code, name, kind], index) => ({ code, name, kind, seq: index + 1, active: true })), reasons, targets: [] });
  const BOM_DEPT_DEFAULT = {
    GR: BOM_GR_DEFAULT,
    PT: bomDeptDefault([["PT-01", "ขึ้นรูป", "main"]], ["ขึ้นรูปไม่เต็ม", "ขนาดไม่ได้", "ผิวไม่สวย/มีรอย", "สีไม่ตรง", "วัตถุดิบมีตำหนิ", "อื่นๆ"]),
    BG: bomDeptDefault([["BG-02", "เย็บ", "main"]], ["ฝีเข็มไม่สวย/หลุด", "เย็บผิดตำแหน่ง", "ขนาดไม่ได้", "ผ้า/ซิปมีตำหนิ", "อื่นๆ"]),
    PK: bomDeptDefault([["PK-01", "ประกอบ", "main"], ["PK-02", "ใส่กระเป๋า", "main"], ["PK-03", "บรรจุกล่อง", "main"]], ["ประกอบไม่ได้", "ชิ้นส่วนมีตำหนิ", "ชิ้นส่วนไม่ครบ", "กระเป๋า/กล่องเสียหาย", "อื่นๆ"]),
  };
  const BOM_STEP_DEPTS = ["GR", "PT", "BG", "PK"];
  const bomConfigDept = (row) => row?.dept ?? (row?.key && row.key !== "gr" ? String(row.key).toUpperCase() : "GR");
  const bomJobDept = (next, jobId) => next.jobs.find((job) => job.id === jobId)?.dept ?? "GR";
  const bomGrSection = (action) => (Object.hasOwn(BOM_GR_SECTIONS, action) ? BOM_GR_SECTIONS[action] : null);
  const bomGrBad = () => fail("BOM_INVALID_GR");
  const bomGrText = (value, min, max) => { const text = typeof value === "string" ? value.trim() : value === undefined || value === null ? "" : bomGrBad(); if (text.length < min || text.length > max) bomGrBad(); return text; };
  const bomGrNum = (value, min, max) => (value === undefined || value === null ? null : typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : bomGrBad());
  const bomGrInt = (value, min, max) => { const n = bomGrNum(value, min, max); if (n === null || !Number.isInteger(n)) bomGrBad(); return n; };
  const bomGrUuid = (value) => { const text = bomGrText(value, 1, 40).toLowerCase(); if (!BOM_ROD_UUID.test(text)) bomGrBad(); return text; };
  const bomGrJobNo = (value) => { const no = bomGrText(value, 1, 40); if (!/^[A-Za-z0-9._-]{1,40}$/.test(no)) bomGrBad(); return no; };
  const bomGrReason = (value) => bomGrText(value, 3, 200);
  // หัวหน้าแผนก (private.bom_gr_is_head): ผู้จัดการแผนก / ผู้ช่วยผู้จัดการแผนกของแผนกนั้น
  const bomGrHead = (actor, dept) => actor.dept === dept && ["department_manager", "assistant_department_manager"].includes(actor.role);
  // วันที่ตามเวลาไทย YYYY-MM-DD (private.bom_gr_today)
  const bomGrDay = (ms, offset = 0) => {
    const day = new Date((Math.floor((Number(ms) + 7 * 3600000) / 86400000) + offset) * 86400000);
    return `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
  };
  const bomGrConfigNow = (next, dept = "GR") => next.grConfig.find((row) => bomConfigDept(row) === dept) ?? BOM_DEPT_DEFAULT[dept];
  const bomGrOrderOpen = (next, orderId) => ["released", "in_progress"].includes(next.orders.find((order) => order.id === orderId)?.status);
  const bomGrStale = (next, list, id, base, cur) => { const version = next.versions[list][id] ?? 0; if (version > base && version <= cur) fail("BOM_STALE"); };
  // พนักงาน active ของแผนก GR / PT / BG / PK ในโหมดเดียวกัน (ชุด grWorkers ของ snapshot + dept · GR ก่อน · 20261224010000) · dept = เฉพาะแผนกนั้น
  const bomGrWorkers = (dept = null) => (sandbox ? personaRows().filter((row) => BOM_STEP_DEPTS.includes(String(row.department?.code ?? "").toUpperCase()) && row.id !== "persona-1")
    : [expand("employees", ME)].filter((row) => BOM_STEP_DEPTS.includes(String(row.department?.code ?? "").toUpperCase())))
    .map((row) => ({ id: row.id, name: `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim(), dept: String(row.department?.code ?? "").toUpperCase() }))
    .filter((row) => !dept || row.dept === dept)
    .sort((a, b) => Number(a.dept !== "GR") - Number(b.dept !== "GR") || a.dept.localeCompare(b.dept));
  // ยอดของงานจากผลรายวัน (private.bom_gr_recompute) · คืน { jobs, orders }
  function bomGrRecompute(next, job, nextVersion, actor, at, label) {
    const plan = next.grPlans.find((row) => row.jobId === job.id) ?? bomGrBad();
    const codes = new Set(plan.steps.map((step) => step.code));
    const last = plan.steps.at(-1).code;
    const active = next.grRecords.filter((record) => record.jobId === job.id && record.status === "active" && codes.has(record.stepCode));
    const good = active.filter((record) => record.stepCode === last).reduce((sum, record) => sum + record.good, 0);
    const reject = active.reduce((sum, record) => sum + record.reject, 0);
    const any = next.grRecords.some((record) => record.jobId === job.id);
    // ยอดดีต้องไม่ต่ำกว่าที่ส่งให้ PK แล้ว (ไม่นับยกเลิก) = BOM_GR_EXCEEDS
    const sent = next.grHandovers.filter((entry) => entry.jobId === job.id && entry.status !== "cancelled").reduce((sum, entry) => sum + entry.qty, 0);
    if (good + 1e-9 < sent) fail("BOM_GR_EXCEEDS");
    const planned = Number(job.qtyPlanned) || 0;
    const oldDone = Number(job.qtyDone) || 0;
    const oldReject = Number(job.qtyReject) || 0;
    const status = job.status === "hold" ? "hold" : job.status === "done" && oldDone + 1e-9 < planned ? "done"
      : any && good + 1e-9 >= planned ? "done" : any || job.status !== "queued" ? "in_progress" : "queued";
    const dGood = good - oldDone;
    const dReject = reject - oldReject;
    if (dGood === 0 && dReject === 0 && status === job.status) return { jobs: 0, orders: 0 };
    const reports = Array.isArray(job.reports) ? job.reports : [];
    if ((dGood !== 0 || dReject !== 0) && reports.length < 1000) {
      job.reports = [...reports, { at, by: actor.name, good: Math.max(dGood, 0), reject: Math.max(dReject, 0),
        note: `${label} · ยอดดี ${oldDone} → ${good} เสีย ${oldReject} → ${reject}`.slice(0, 200), kind: "gr" }];
    }
    Object.assign(job, { qtyDone: good, qtyReject: reject, status });
    if (status === "done") job.doneAt = job.doneAt ?? at; else delete job.doneAt;
    next.versions.jobs[job.id] = nextVersion;
    const order = next.orders.find((row) => row.id === job.orderId);
    if (order?.status === "released" && (status !== "queued" || good > 0 || reject > 0)) {
      order.status = "in_progress";
      next.versions.orders[order.id] = nextVersion;
      return { jobs: 1, orders: 1 };
    }
    return { jobs: 1, orders: 0 };
  }
  // ---- มอบหมายงาน GR (ตรงกับ private.bom_gr_save_assignment / bom_gr_assigned_done / bom_gr_step_open_remaining ของ 20270302010000) ----
  // ดี + เสียที่ผู้ทำรายงานของงาน × ขั้นแจกให้แถวมอบที่เปิดอยู่เรียง (วันที่มอบ, เวลามอบ, id) · นับเฉพาะผลที่วันที่ทำงาน >= วันที่มอบและบันทึกหลังมอบของแถวแรก (ผลที่หัวหน้าลงไว้ก่อนมอบไม่นับ)
  // มอบหมายที่เปิดอยู่ = open และยังไม่ถึงยอด · ยอดที่ยังไม่ได้มอบ = ต้องทำของขั้น - ผลที่บันทึกแล้ว - ส่วนที่มอบไว้ยังไม่ทำ
  const bomGrAssignDone = (next, a) => {
    if (a.status === "cancelled") return 0;
    // ปิดแล้ว (closed · 20270303010000) ยังอยู่ในลำดับแจกยอด
    const same = (next.grAssignments ?? []).filter((x) => x.status !== "cancelled" && x.jobId === a.jobId && x.stepCode === a.stepCode && x.workerId === a.workerId)
      .sort((x, y) => String(x.assignedDate).localeCompare(String(y.assignedDate)) || (Number(x.createdAt) || 0) - (Number(y.createdAt) || 0) || String(x.id).localeCompare(String(y.id)));
    const first = same[0];
    const total = (next.grRecords ?? []).filter((record) => record.status === "active" && record.jobId === a.jobId && record.stepCode === a.stepCode && record.workerId === a.workerId
      && String(record.workDate) >= String(first.assignedDate) && (Number(record.createdAt) || 0) >= (Number(first.createdAt) || 0)).reduce((sum, record) => sum + record.good + record.reject, 0);
    let before = 0;
    for (const x of same) { if (x.id === a.id) break; before += x.qty; }
    return Math.min(a.qty, Math.max(0, total - before));
  };
  const bomGrAssignOpen = (next, a) => a.status === "open" && bomGrAssignDone(next, a) < a.qty;
  const bomGrStepRemaining = (next, jobId, stepCode, target) => Math.max(0, target
    - (next.grRecords ?? []).filter((record) => record.status === "active" && record.jobId === jobId && record.stepCode === stepCode).reduce((sum, record) => sum + record.good + record.reject, 0)
    - (next.grAssignments ?? []).filter((a) => a.jobId === jobId && a.stepCode === stepCode && a.status === "open").reduce((sum, a) => sum + Math.max(0, a.qty - bomGrAssignDone(next, a)), 0));
  // ---- เริ่มงาน / พักงาน / ส่งงาน / ยืนยันปิด (ตรงกับ private.bom_gr_save_work ของ 20270303010000) ----
  // แถวมอบเก็บ runSince / billFrom (ms) · workedSec / unbilledSec (วินาทีเต็ม) · startedAt · ส่งงาน = ผลรายวัน ชั่วโมง = เวลาที่ยังไม่ได้คิด (ปัด 2 ตำแหน่ง อย่างน้อย 0.01 ไม่เกิน 24)
  // กติกาเวลา (private.bom_work_end / bom_work_split ของ 20270306010000 · เวลาไทย): หักพักเที่ยง · หลัง 17:00 = OT · ไม่เปิด OT = หยุดเองที่ 17:00 · OT หยุดเองเที่ยงคืน
  const bomWorkEnd = (since, ot) => Date.parse(`${bomGrDay(Number(since))}T00:00:00+07:00`) + (ot ? 24 : 17) * 3600000;
  const bomWorkSplit = (a, from, at) => {
    const five = bomWorkEnd(a.runSince, false);
    const f = Math.max(Number(from), Number(a.runSince));
    const t = Math.min(at, bomWorkEnd(a.runSince, a.runOt));
    const lunch = Math.max(0, Math.min(t, five - 4 * 3600000) - Math.max(f, five - 5 * 3600000));
    return { normal: Math.round((Math.max(0, Math.min(t, five) - f) - lunch) / 1000), ot: a.runOt ? Math.max(0, Math.round((t - Math.max(f, five)) / 1000)) : 0 };
  };
  const bomGrAccrue = (a, at) => {
    if (a.runSince === null || a.runSince === undefined) return;
    const w = bomWorkSplit(a, a.runSince, at);
    const u = bomWorkSplit(a, a.billFrom ?? a.runSince, at);
    a.workedSec = (Number(a.workedSec) || 0) + w.normal + w.ot;
    a.unbilledSec = (Number(a.unbilledSec) || 0) + u.normal + u.ot;
    if (w.ot > 0) {
      const date = bomGrDay(Number(a.runSince));
      bomPutOtDay(a, date, { sec: ((a.otDays ?? []).find((day) => day.date === date)?.sec ?? 0) + w.ot });
    }
    a.runSince = null;
    a.billFrom = null;
    a.runOt = false;
  };
  const bomGrBillHours = (a, at) => {
    const u = a.runSince === null || a.runSince === undefined ? { normal: 0, ot: 0 } : bomWorkSplit(a, a.billFrom ?? a.runSince, at);
    return Math.min(24, Math.max(0.01, Math.round(((Number(a.unbilledSec) || 0) + u.normal + u.ot) / 36) / 100));
  };
  // ผู้ทำเป็นหัวหน้าของแผนกงาน (workerHead ของ snapshot): OT ยืนยันได้โดยผู้จัดการโรงงานเท่านั้น
  const bomGrWorkerHead = (master, a) => {
    const row = (sandbox ? personaRows() : [expand("employees", ME)]).find((entry) => entry.id === a.workerId);
    return Boolean(row) && bomGrHead({ dept: String(row.department?.code ?? "").toUpperCase(), role: row.role?.code }, bomJobDept(master, a.jobId));
  };
  const bomPutOtDay = (a, date, patch) => {
    const old = (a.otDays ?? []).find((entry) => entry.date === date) ?? { date, sec: 0, on: false, confirmedBy: null, confirmedAt: null };
    a.otDays = [...(a.otDays ?? []).filter((entry) => entry.date !== date), { ...old, ...patch }].sort((x, y) => x.date.localeCompare(y.date));
  };
  // ยืนยัน OT (private.bom_gr_confirm_ot): แถว { id, workDate } 1-50 แถว
  function bomGrConfirmOt(next, rows, base, cur, nextVersion, actor, at) {
    const seen = new Set();
    for (const row of rows) {
      const id = bomGrUuid(row.id);
      const date = String(row.workDate ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || seen.has(id + date)) bomGrBad();
      seen.add(id + date);
      const a = next.grAssignments.find((entry) => String(entry.id).toLowerCase() === id) ?? bomGrBad();
      if (bomGrWorkerHead(next, a) ? actor.role !== "factory_manager" : !bomDeptAssigner(actor, bomJobDept(next, a.jobId))) fail("BOM_FORBIDDEN");
      bomGrStale(next, "grAssignments", a.id, base, cur);
      if (a.runSince !== null && a.runSince !== undefined && at >= bomWorkEnd(a.runSince, a.runOt)) bomGrAccrue(a, at);
      const day = (a.otDays ?? []).find((entry) => entry.date === date);
      if (day?.confirmedAt) continue;
      if (!day?.sec && !(date === bomGrDay(at) && a.status === "open")) fail("BOM_INVALID_TRANSITION");
      bomPutOtDay(a, date, { confirmedBy: actor.name, confirmedAt: at });
      a.updatedBy = actor.name; a.updatedAt = at; next.versions.grAssignments[a.id] = nextVersion;
    }
    return { jobs: 0, orders: 0 };
  }
  // งานที่ฝ่ายวางแผนปิดก่อนครบแผน (เสร็จเพราะยอดถึงแผน = ยังเริ่ม / ส่งงานที่มอบเกินยอดของใบต่อได้)
  const bomGrClosedShort = (job) => job.status === "done" && (Number(job.qtyDone) || 0) + 1e-9 < (Number(job.qtyPlanned) || 0);
  // มอบ / ยกเลิก / ยืนยันปิด: หัวหน้าของแผนกของงาน หรือฝ่ายวางแผนของใบสั่งผลิต (20270304010000)
  const bomDeptAssigner = (actor, dept) => bomGrHead(actor, dept) || bomCanPlanOrders(actor);
  function bomGrWorkSave(next, rows, base, cur, nextVersion, actor, at, action) {
    if (rows.length !== 1) bomGrBad();
    const row = rows[0];
    const id = bomGrUuid(row.id);
    const a = next.grAssignments.find((entry) => String(entry.id).toLowerCase() === id) ?? bomGrBad();
    bomGrStale(next, "grAssignments", a.id, base, cur);
    const stamp = () => { a.updatedBy = actor.name; a.updatedAt = at; next.versions.grAssignments[a.id] = nextVersion; };
    if (action === "closeGrAssignment") {
      if (!bomDeptAssigner(actor, bomJobDept(next, a.jobId))) fail("BOM_FORBIDDEN");
      if (a.status !== "open" || bomGrAssignDone(next, a) < a.qty) fail("BOM_INVALID_TRANSITION");
      bomGrAccrue(a, at);
      Object.assign(a, { status: "closed", closedBy: actor.name, closedAt: at });
      stamp();
      return { jobs: 0, orders: 0 };
    }
    if (a.workerId !== actor.id) fail("BOM_FORBIDDEN");
    if (a.status !== "open") fail("BOM_INVALID_TRANSITION");
    if (action === "pauseGrWork") {
      if (a.runSince === null || a.runSince === undefined) fail("BOM_INVALID_TRANSITION");
      bomGrAccrue(a, at);
      stamp();
      return { jobs: 0, orders: 0 };
    }
    if (action === "startGrOt") {
      if (a.runSince === null || a.runSince === undefined || a.runOt || at >= bomWorkEnd(a.runSince, false)) fail("BOM_INVALID_TRANSITION");
      a.runOt = true;
      bomPutOtDay(a, bomGrDay(at), { on: true });
      stamp();
      return { jobs: 0, orders: 0 };
    }
    const job = next.jobs.find((entry) => entry.id === a.jobId) ?? bomGrBad();
    const orderRow = next.orders.find((order) => order.id === job.orderId);
    if (!bomGrOrderOpen(next, job.orderId) || bomGrClosedShort(job) || job.status === "hold" || (orderRow?.salesCancelAt && !orderRow.salesCancelChoice)) fail("BOM_INVALID_TRANSITION");
    if (bomGrAssignDone(next, a) >= a.qty) fail("BOM_INVALID_TRANSITION");
    if (action === "startGrWork") {
      if (a.runSince !== null && a.runSince !== undefined) {
        if (at < bomWorkEnd(a.runSince, a.runOt)) fail("BOM_INVALID_TRANSITION");
        bomGrAccrue(a, at);
      }
      for (const other of next.grAssignments) {
        if (other !== a && other.workerId === actor.id && other.runSince !== null && other.runSince !== undefined) {
          bomGrAccrue(other, at);
          other.updatedBy = actor.name; other.updatedAt = at; next.versions.grAssignments[other.id] = nextVersion;
        }
      }
      Object.assign(a, { runSince: at, billFrom: at, runOt: at >= bomWorkEnd(at, false) || next.grAssignments.some((entry) => entry.workerId === actor.id && (entry.otDays ?? []).some((day) => day.on && day.date === bomGrDay(at))), startedAt: a.startedAt ?? at });
      stamp();
      return { jobs: 0, orders: 0 };
    }
    // submitGrWork: { id, recordId, good, reject, reason, note } → ผลรายวันของวันนี้ (ตัวเขียนผลเดิม ด่านพนักงานผ่านด้วยธง __grSubmit)
    if (a.startedAt === null || a.startedAt === undefined) fail("BOM_GR_START_FIRST");
    const record = { id: row.recordId, jobId: job.id, stepCode: a.stepCode, workDate: bomGrDay(at), workerId: actor.id, hours: bomGrBillHours(a, at), people: 1,
      good: row.good, reject: row.reject, reason: row.reason, note: row.note ?? "" };
    next.__grSubmit = a.id;
    let out;
    try { out = bomGrSave(next, [record], base, cur, nextVersion, actor, at, "addGrRecord"); } finally { delete next.__grSubmit; }
    a.unbilledSec = 0;
    if (a.runSince !== null && a.runSince !== undefined) a.billFrom = at;
    if (bomGrAssignDone(next, a) >= a.qty) bomGrAccrue(a, at);
    stamp();
    return out;
  }
  // ตัวเขียนของส่วน grAssignments (assignGrWork 1-50 แถว · cancelGrAssignment แถวเดียว) · คืน { jobs: 0, orders: 0, config: 1 เมื่อเขียนเป้า }
  // assignGrWork (20270303010000 · เจ้าของสั่ง 2026-12-22): แถว { id, jobId, stepCode, workerId, qty, perHour } perHour เดียวกันทุกแถว · ชั่วโมง = qty ÷ perHour (ปัด 2 อย่างน้อย 0.01 ไม่เกิน 1000)
  //   รวมเกินยอดของใบได้ (ทำเผื่อสต็อก) ไม่เกิน 10,000,000 · ขั้นที่ไม่เหลือยอดให้มอบ = BOM_GR_ASSIGN_EXCEEDS · เป้า = เป้ามาตรฐานของรหัสชิ้น × ขั้นในตั้งค่า GR (เขียนเมื่อเปลี่ยน)
  function bomGrAssignSave(next, rows, base, cur, nextVersion, actor, at, action) {
    const none = { jobs: 0, orders: 0 };
    next.grAssignments ??= [];
    next.versions.grAssignments ??= {};
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50 || (action === "cancelGrAssignment" && rows.length !== 1)) bomGrBad();
    for (const row of rows) if (!row || typeof row !== "object" || Array.isArray(row)) bomGrBad();
    if (action === "confirmGrOt") return bomGrConfirmOt(next, rows, base, cur, nextVersion, actor, at);
    if (["startGrWork", "startGrOt", "pauseGrWork", "submitGrWork", "closeGrAssignment"].includes(action)) return bomGrWorkSave(next, rows, base, cur, nextVersion, actor, at, action);
    // ด่านหยาบก่อนอ่านงาน: หัวหน้าของแผนกที่มีขั้นตอน หรือฝ่ายวางแผน · ด่านจริง = แผนกของงาน
    if (!BOM_STEP_DEPTS.some((dept) => bomDeptAssigner(actor, dept))) fail("BOM_FORBIDDEN");
    if (action === "cancelGrAssignment") {
      const id = bomGrUuid(rows[0].id);
      const why = bomGrReason(rows[0].reason);
      const a = next.grAssignments.find((entry) => String(entry.id).toLowerCase() === id) ?? bomGrBad();
      bomGrStale(next, "grAssignments", a.id, base, cur);
      if (!bomDeptAssigner(actor, bomJobDept(next, a.jobId))) fail("BOM_FORBIDDEN");
      if (a.status !== "open") fail("BOM_INVALID_TRANSITION");
      if (bomGrAssignDone(next, a) > 0) fail("BOM_GR_ASSIGN_STARTED");
      bomGrAccrue(a, at);
      Object.assign(a, { status: "cancelled", cancelReason: why, updatedBy: actor.name, updatedAt: at });
      next.versions.grAssignments[a.id] = nextVersion;
      return none;
    }
    const ids = [];
    const workers = [];
    let no = null;
    let step = null;
    let total = 0;
    let per = null;
    const parsed = rows.map((row) => {
      const id = bomGrUuid(row.id);
      if (ids.includes(id)) bomGrBad();
      ids.push(id);
      const jobNo = bomGrJobNo(row.jobId);
      const stepCode = bomGrText(row.stepCode, 1, 20).toUpperCase();
      if (no === null) { no = jobNo; step = stepCode; } else if (jobNo !== no || stepCode !== step) bomGrBad();
      const workerId = bomGrText(row.workerId, 1, 40);
      if (workers.includes(workerId)) bomGrBad();
      workers.push(workerId);
      const perHour = bomGrNum(row.perHour, 0, 100000);
      if (perHour === null || perHour <= 0 || (per !== null && perHour !== per)) bomGrBad();
      per = perHour;
      const qty = bomGrInt(row.qty, 1, 10000000);
      total += qty;
      const hours = Math.max(0.01, Math.round(qty / perHour * 100) / 100);
      if (hours > 1000) bomGrBad();
      return { id, workerId, hours, qty };
    });
    if (total > 10000000) bomGrBad();
    const job = next.jobs.find((entry) => entry.id === no);
    if (!job || !BOM_STEP_DEPTS.includes(job.dept)) bomGrBad();
    if (!bomDeptAssigner(actor, job.dept)) fail("BOM_FORBIDDEN");
    if (!bomGrOrderOpen(next, job.orderId) || job.status === "done" || job.status === "hold") fail("BOM_INVALID_TRANSITION");
    const orderRow = next.orders.find((order) => order.id === job.orderId);
    if (orderRow?.salesCancelAt && !orderRow.salesCancelChoice) fail("BOM_INVALID_TRANSITION");
    const target = next.grPlans.find((plan) => plan.jobId === job.id)?.steps.find((entry) => entry.code === step)?.qtyTarget;
    if (target === undefined) bomGrBad();
    const roster = bomGrWorkers(job.dept);
    if (parsed.some((row) => !roster.some((worker) => worker.id === row.workerId))) bomGrBad();
    if (parsed.some((row) => next.grAssignments.some((a) => String(a.id).toLowerCase() === row.id))) bomGrBad();
    if (parsed.some((row) => next.grAssignments.some((a) => a.jobId === job.id && a.stepCode === step && a.workerId === row.workerId && bomGrAssignOpen(next, a)))) fail("BOM_INVALID_TRANSITION");
    if (bomGrStepRemaining(next, job.id, step, target) < 1) fail("BOM_GR_ASSIGN_EXCEEDS");
    if (!next.items.some((item) => item.code === job.itemCode)) bomGrBad();
    // เป้ามาตรฐาน: แก้ = แทนค่าเดิม (คงจำนวนคน) · ใหม่ = 1 คน · ไม่มีแถวตั้งค่า = สร้างจากค่าเริ่มต้นของแผนก · เท่าเดิม = ไม่แตะ (เวอร์ชันไม่ขยับ)
    // ตั้งค่าถูกแก้หลังหน้าจอโหลด และเป้าที่ส่งมาต่างจากค่าล่าสุด = BOM_STALE (เป้าที่ระบบใส่ให้ในฟอร์มเก่าไม่ทับเป้าที่คนอื่นเพิ่งตั้ง)
    const cfg = bomGrConfigNow(next, job.dept);
    const cfgKey = job.dept.toLowerCase();
    const hit = (cfg.targets ?? []).find((entry) => entry.itemCode === job.itemCode && entry.stepCode === step);
    const retarget = !hit || Number(hit.perHour) !== per;
    if (retarget) {
      next.versions.grConfig ??= {};
      bomGrStale(next, "grConfig", cfgKey, base, cur);
      if (!hit && (cfg.targets ?? []).length >= 2000) bomGrBad();
      const targets = hit ? cfg.targets.map((entry) => (entry === hit ? { ...entry, perHour: per } : entry)) : [...(cfg.targets ?? []), { itemCode: job.itemCode, stepCode: step, perHour: per, people: 1 }];
      next.grConfig = [{ key: cfgKey, dept: job.dept, steps: cfg.steps, reasons: cfg.reasons, targets, updatedBy: actor.name, updatedAt: at },
        ...next.grConfig.filter((entry) => bomConfigDept(entry) !== job.dept)].sort(bomSorter("grConfig"));
      next.versions.grConfig[cfgKey] = nextVersion;
    }
    for (const row of parsed) {
      next.grAssignments.push({ id: row.id, jobId: job.id, orderId: job.orderId, itemCode: job.itemCode, stepCode: step, workerId: row.workerId, workerName: roster.find((worker) => worker.id === row.workerId)?.name ?? "",
        assignedDate: bomGrDay(at), hours: row.hours, qty: row.qty, status: "open", cancelReason: null, createdBy: actor.name, createdById: actor.id, createdAt: at, updatedBy: null, updatedAt: null });
      next.versions.grAssignments[row.id] = nextVersion;
    }
    return retarget ? { ...none, config: 1 } : none;
  }
  // ตัวเขียนเดียวของห้าส่วน (private.bom_gr_save) · คืน { jobs, orders }
  function bomGrSave(next, rows, base, cur, nextVersion, actor, at, action) {
    const none = { jobs: 0, orders: 0 };
    const planner = bomIsPlanner(actor);
    const lead = planner || bomGrHead(actor, "GR");
    // ด่านหยาบของแผนกที่มีขั้นตอน (ก่อนอ่านงาน): หัวหน้าของ GR / PT / BG / PK
    const anyHead = planner || (BOM_STEP_DEPTS.includes(actor.dept) && bomGrHead(actor, actor.dept));
    if (bomGrSection(action) === "grAssignments") return bomGrAssignSave(next, rows, base, cur, nextVersion, actor, at, action);
    if (!Array.isArray(rows) || rows.length !== 1) bomGrBad();
    const row = rows[0];
    if (!row || typeof row !== "object" || Array.isArray(row)) bomGrBad();
    const jobOf = (no) => { const job = next.jobs.find((entry) => entry.id === no); if (!job || job.dept !== "GR") bomGrBad(); return job; };
    const stamp = (list, id) => { next.versions[list][id] = nextVersion; };
    if (action === "saveGrConfig") {
      const dept = (bomGrText(row.dept, 0, 2) || "GR").toUpperCase();
      if (!BOM_STEP_DEPTS.includes(dept)) bomGrBad();
      const rawSteps = row.steps;
      if (!Array.isArray(rawSteps) || rawSteps.length < 1 || rawSteps.length > 40) bomGrBad();
      const codes = [];
      const steps = rawSteps.map((step) => {
        if (!step || typeof step !== "object" || Array.isArray(step)) bomGrBad();
        const code = bomGrText(step.code, 1, 20).toUpperCase();
        if (!new RegExp(`^${dept}-[A-Z0-9]{1,10}$`).test(code) || codes.includes(code)) bomGrBad();
        codes.push(code);
        const name = bomGrText(step.name, 1, 60);
        const kind = bomGrText(step.kind, 1, 10);
        if (!["main", "side"].includes(kind)) bomGrBad();
        const seq = bomGrInt(step.seq, 1, 1000);
        if (typeof step.active !== "boolean") bomGrBad();
        return { code, name, kind, seq, active: step.active };
      });
      if (!Array.isArray(row.reasons) || row.reasons.length < 1 || row.reasons.length > 30) bomGrBad();
      const reasons = [];
      for (const value of row.reasons) {
        if (typeof value !== "string") bomGrBad();
        const reason = value.trim();
        if (reason.length < 1 || reason.length > 60 || reasons.includes(reason)) bomGrBad();
        reasons.push(reason);
      }
      const rawTargets = row.targets === undefined || row.targets === null ? [] : row.targets;
      if (!Array.isArray(rawTargets) || rawTargets.length > 2000) bomGrBad();
      const pairs = new Set();
      const targets = rawTargets.map((target) => {
        if (!target || typeof target !== "object" || Array.isArray(target)) bomGrBad();
        const itemCode = bomCode(bomGrText(target.itemCode, 1, 60));
        const stepCode = bomGrText(target.stepCode, 1, 20).toUpperCase();
        if (!itemCode || !codes.includes(stepCode) || pairs.has(`${itemCode}|${stepCode}`)) bomGrBad();
        pairs.add(`${itemCode}|${stepCode}`);
        const perHour = bomGrNum(target.perHour, 0, 100000);
        if (perHour === null || perHour <= 0) bomGrBad();
        // จำนวนคน (20270111010000): ไม่ส่ง = 1 · ส่งมาต้องเป็นจำนวนเต็ม 1–50 ไม่งั้น BOM_INVALID_GR
        const people = target.people === undefined || target.people === null ? 1 : target.people;
        if (typeof people !== "number" || !Number.isInteger(people) || people < 1 || people > 50) bomGrBad();
        return { itemCode, stepCode, perHour, people };
      });
      if (targets.some((target) => !next.items.some((item) => item.code === target.itemCode))) bomGrBad();
      if (!(planner || bomGrHead(actor, dept))) fail("BOM_FORBIDDEN");
      const key = dept.toLowerCase();
      if (next.grConfig.some((entry) => bomConfigDept(entry) === dept)) bomGrStale(next, "grConfig", key, base, cur);
      // ขั้นที่มีผลบันทึกแล้ว (ทุกสถานะ) หรืออยู่ในขั้นตอนของงานใดของแผนกนี้ ลบไม่ได้
      if (next.grRecords.some((record) => bomJobDept(next, record.jobId) === dept && !codes.includes(record.stepCode))
        || next.grPlans.some((plan) => bomJobDept(next, plan.jobId) === dept && plan.steps.some((step) => !codes.includes(step.code)))) bomGrBad();
      next.grConfig = [...next.grConfig.filter((entry) => bomConfigDept(entry) !== dept), { key, dept, steps, reasons, targets, updatedBy: actor.name, updatedAt: at }]
        .sort((a, b) => Number(bomConfigDept(a) !== "GR") - Number(bomConfigDept(b) !== "GR") || bomConfigDept(a).localeCompare(bomConfigDept(b)));
      stamp("grConfig", key);
      return none;
    }
    if (action === "setGrJobSteps") {
      const no = bomGrJobNo(row.jobId);
      if (!Array.isArray(row.steps) || row.steps.length < 1 || row.steps.length > 40) bomGrBad();
      const codes = [];
      const steps = row.steps.map((step) => {
        if (!step || typeof step !== "object" || Array.isArray(step)) bomGrBad();
        const code = bomGrText(step.code, 1, 20).toUpperCase();
        if (codes.includes(code)) bomGrBad();
        codes.push(code);
        return { code, qtyTarget: bomGrInt(step.qtyTarget, 1, 10000000) };
      });
      if (!anyHead) fail("BOM_FORBIDDEN");
      const job = next.jobs.find((entry) => entry.id === no) ?? bomGrBad();
      if (!BOM_STEP_DEPTS.includes(job.dept)) bomGrBad();
      if (!(planner || bomGrHead(actor, job.dept))) fail("BOM_FORBIDDEN");
      const old = next.grPlans.find((plan) => plan.jobId === job.id) ?? null;
      if (old) bomGrStale(next, "grPlans", job.id, base, cur);
      if (!bomGrOrderOpen(next, job.orderId) || job.status === "done") fail("BOM_INVALID_TRANSITION");
      if (!old && (Number(job.qtyDone) > 0 || Number(job.qtyReject) > 0)) fail("BOM_INVALID_TRANSITION");
      const oldCodes = (old?.steps ?? []).map((step) => step.code);
      const config = bomGrConfigNow(next, job.dept);
      for (const code of codes) {
        const found = config.steps.find((step) => step.code === code) ?? bomGrBad();
        if (!found.active && !oldCodes.includes(code)) bomGrBad();
      }
      if (next.grRecords.some((record) => record.jobId === job.id && record.status === "active" && !codes.includes(record.stepCode))) bomGrBad();
      // ขั้นของแผนเดิมที่มีการมอบเปิดอยู่เอาออกไม่ได้ (20270305010000)
      if ((next.grAssignments ?? []).some((entry) => entry.jobId === job.id && entry.status === "open" && oldCodes.includes(entry.stepCode) && !codes.includes(entry.stepCode))) fail("BOM_STALE");
      const plan = { jobId: job.id, orderId: job.orderId, steps, createdBy: old?.createdBy ?? actor.name, createdAt: old?.createdAt ?? at, updatedBy: actor.name, updatedAt: at };
      next.grPlans = [...next.grPlans.filter((entry) => entry.jobId !== job.id), plan];
      stamp("grPlans", job.id);
      return bomGrRecompute(next, job, nextVersion, actor, at, `${job.dept} ตั้งขั้นตอนของงาน`);
    }
    if (["addGrRecord", "editGrRecord", "voidGrRecord"].includes(action)) {
      const id = bomGrUuid(row.id);
      let no = null;
      let why = null;
      let fields = null;
      if (action === "voidGrRecord") why = bomGrReason(row.reason);
      else {
        if (action === "addGrRecord") no = bomGrJobNo(row.jobId);
        else why = bomGrReason(row.editReason);
        const stepCode = bomGrText(row.stepCode, 1, 20).toUpperCase();
        const workDate = bomGrText(row.workDate, 10, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate) || bomGrDay(Date.parse(`${workDate}T12:00:00+07:00`)) !== workDate) bomGrBad();
        const workerId = bomGrText(row.workerId, 1, 40);
        const hours = bomGrNum(row.hours, 0, 24);
        if (hours === null || hours <= 0 || Math.round(hours * 100) / 100 !== hours) bomGrBad();
        const people = bomGrInt(row.people, 1, 50);
        const good = bomGrNum(row.good, 0, 10000000) ?? 0;
        const reject = bomGrNum(row.reject, 0, 10000000) ?? 0;
        if (!Number.isInteger(good) || !Number.isInteger(reject) || good + reject <= 0) bomGrBad();
        let reason = bomGrText(row.reason, 0, 60) || null;
        if (reject === 0) reason = null; else if (reason === null) bomGrBad();
        const note = bomGrText(row.note, 0, 200);
        fields = { stepCode, workDate, workerId, hours, people, good, reject, reason, note };
      }
      if (!(planner || BOM_STEP_DEPTS.includes(actor.dept))) fail("BOM_FORBIDDEN");
      let record = null;
      let job;
      if (action === "addGrRecord") {
        if (next.grRecords.some((entry) => String(entry.id).toLowerCase() === id)) bomGrBad();
        job = next.jobs.find((entry) => entry.id === no) ?? bomGrBad();
        if (!BOM_STEP_DEPTS.includes(job.dept)) bomGrBad();
      } else {
        record = next.grRecords.find((entry) => String(entry.id).toLowerCase() === id) ?? bomGrBad();
        bomGrStale(next, "grRecords", record.id, base, cur);
        job = next.jobs.find((entry) => entry.id === record.jobId) ?? bomGrBad();
      }
      // สิทธิ์ของแผนกงาน: พนักงานแผนกนั้น หรือกลุ่มวางแผน · หัวหน้าแผนกนั้น = ผู้นำ
      if (!(planner || actor.dept === job.dept)) fail("BOM_FORBIDDEN");
      const recordLead = planner || bomGrHead(actor, job.dept);
      const today = bomGrDay(at);
      if (!recordLead) {
        if (record && (record.workerId !== actor.id || bomGrDay(record.createdAt) !== today)) fail("BOM_FORBIDDEN");
        if (fields && (fields.workerId !== actor.id || ![today, bomGrDay(at, -1)].includes(fields.workDate))) fail("BOM_FORBIDDEN");
      }
      if (!bomGrOrderOpen(next, job.orderId)) fail("BOM_INVALID_TRANSITION");
      // งานที่ฝ่ายวางแผนปิดพร้อมเหตุผล (done ยอดต่ำกว่าแผน) = กลุ่มวางแผนเท่านั้น · done เพราะยอดถึงแผน = กติกาปกติ
      if (job.status === "done" && (Number(job.qtyDone) || 0) + 1e-9 < (Number(job.qtyPlanned) || 0) && !planner) fail("BOM_INVALID_TRANSITION");
      if (action === "addGrRecord" && job.status === "hold") fail("BOM_INVALID_TRANSITION");
      if (record && record.status !== "active") fail("BOM_INVALID_TRANSITION");
      if (fields) {
        const plan = next.grPlans.find((entry) => entry.jobId === job.id);
        if (!plan || !plan.steps.some((step) => step.code === fields.stepCode)) bomGrBad();
        if ((action === "addGrRecord" || fields.workerId !== record.workerId) && !bomGrWorkers(job.dept).some((worker) => worker.id === fields.workerId)) bomGrBad();
        if (fields.workDate > today || fields.workDate < "2000-01-01") bomGrBad();
        if (fields.reason !== null && !bomGrConfigNow(next, job.dept).reasons.includes(fields.reason)) bomGrBad();
      }
      // งานมอบหมาย (20270302010000 · PT / BG / PK 20270304010000): พนักงานเพิ่มผลได้เฉพาะงาน × ขั้นที่ได้รับมอบ (เปิดอยู่ · วันที่มอบ <= วันที่ทำงาน) · หลังตรวจรูปแถวทั้งหมด
      if (action === "addGrRecord" && !recordLead
        && !(next.grAssignments ?? []).some((a) => a.jobId === job.id && a.stepCode === fields.stepCode && a.workerId === actor.id && a.assignedDate <= fields.workDate && bomGrAssignOpen(next, a))) fail("BOM_GR_NOT_ASSIGNED");
      // พนักงานแก้ผลเดิมได้เฉพาะตัวเลข: เปลี่ยนขั้นหรือวันที่ไม่ได้
      if (action === "editGrRecord" && !recordLead && (fields.stepCode !== record.stepCode || fields.workDate !== record.workDate)) fail("BOM_GR_NOT_ASSIGNED");
      // เริ่ม / พัก / ส่งงาน (20270303010000): พนักงานลงจำนวนผ่าน submitGrWork เท่านั้น · ชั่วโมงของผลแก้เองไม่ได้
      if (action === "addGrRecord" && !recordLead && !next.__grSubmit) fail("BOM_GR_START_FIRST");
      if (action === "editGrRecord" && !recordLead && fields.hours !== Number(record.hours)) fail("BOM_GR_HOURS_LOCKED");
      if (record && (record.edits ?? []).length >= 100) bomGrBad();
      const workerName = (workerId) => bomGrWorkers().find((worker) => worker.id === workerId)?.name ?? (workerId === actor.id ? actor.name : record?.workerName ?? "");
      let label;
      if (action === "addGrRecord") {
        next.grRecords.push({ id, jobId: job.id, orderId: job.orderId, itemCode: job.itemCode, ...fields, workerName: workerName(fields.workerId), status: "active", voidReason: null, edits: [],
          createdBy: actor.name, createdById: actor.id, createdAt: at, updatedBy: null, updatedAt: null });
        stamp("grRecords", id);
        label = `${job.dept} บันทึกผล ${fields.stepCode} ${fields.workDate}`;
      } else {
        const before = { stepCode: record.stepCode, workDate: record.workDate, workerId: record.workerId, hours: record.hours, people: record.people, good: record.good, reject: record.reject, reason: record.reason, note: record.note };
        const edits = [...(record.edits ?? []), { at, by: actor.name, kind: action === "voidGrRecord" ? "void" : "edit", reason: why, before }];
        if (action === "voidGrRecord") Object.assign(record, { status: "void", voidReason: why, edits, updatedBy: actor.name, updatedAt: at });
        else Object.assign(record, fields, { workerName: workerName(fields.workerId), edits, updatedBy: actor.name, updatedAt: at });
        stamp("grRecords", record.id);
        label = `${job.dept} ${action === "voidGrRecord" ? "ยกเลิกผล" : "แก้ไขผล"} ${before.stepCode} ${before.workDate}`;
      }
      return bomGrRecompute(next, job, nextVersion, actor, at, label);
    }
    if (action === "requestRods") {
      const id = bomGrUuid(row.id);
      const no = bomGrJobNo(row.jobId);
      const itemCode = bomCode(bomGrText(row.itemCode, 1, 60));
      if (!itemCode) bomGrBad();
      const qty = bomGrInt(row.qty, 1, 100000);
      const note = bomGrText(row.note, 0, 200);
      if (!(planner || actor.dept === "GR")) fail("BOM_FORBIDDEN");
      if (next.rodRequests.some((entry) => String(entry.id).toLowerCase() === id)) bomGrBad();
      const job = jobOf(no);
      const order = next.orders.find((entry) => entry.id === job.orderId);
      if (!bomGrOrderOpen(next, job.orderId) || job.status === "done") fail("BOM_INVALID_TRANSITION");
      if (!(order.explosion ?? []).some((line) => line.itemCode === itemCode && line.kind === "RB" && line.parentCode === job.itemCode)) bomGrBad();
      next.rodRequests.push({ id, orderId: order.id, jobId: job.id, itemCode, qty, note, status: "open", createdBy: actor.name, createdById: actor.id, createdAt: at, cancelledBy: null, cancelledAt: null, cancelReason: null });
      stamp("rodRequests", id);
      return none;
    }
    if (action === "cancelRodRequest") {
      const id = bomGrUuid(row.id);
      const why = bomGrReason(row.reason);
      const request = next.rodRequests.find((entry) => String(entry.id).toLowerCase() === id) ?? bomGrBad();
      if (!(lead || request.createdById === actor.id)) fail("BOM_FORBIDDEN");
      bomGrStale(next, "rodRequests", request.id, base, cur);
      if (request.status !== "open") fail("BOM_INVALID_TRANSITION");
      Object.assign(request, { status: "cancelled", cancelledBy: actor.name, cancelledAt: at, cancelReason: why });
      stamp("rodRequests", request.id);
      return none;
    }
    const id = bomGrUuid(row.id);
    // ส่งงานระหว่างแผนก (private.bom_gr_save_handover ของ 20261224010000): sendGrToPk (งาน GR) · sendToPk (งาน GR / PT / BG) · sendPkToWh (งาน PK / FG)
    const to = ["sendPkToWh", "cancelPkToWh"].includes(action) ? "WH" : "PK";
    if (["sendGrToPk", "sendToPk", "sendPkToWh"].includes(action)) {
      const no = bomGrJobNo(row.jobId);
      const qty = bomGrNum(row.qty, 0, 10000000);
      if (qty === null || qty <= 0 || Math.round(qty * 1e4) / 1e4 !== qty || (to === "PK" && !Number.isInteger(qty))) bomGrBad();
      const note = bomGrText(row.note, 0, 200);
      if (!(planner || (action === "sendGrToPk" && bomGrHead(actor, "GR")) || (action === "sendToPk" && ["GR", "PT", "BG"].includes(actor.dept) && bomGrHead(actor, actor.dept))
        || (action === "sendPkToWh" && bomGrHead(actor, "PK")))) fail("BOM_FORBIDDEN");
      if (next.grHandovers.some((entry) => String(entry.id).toLowerCase() === id)) bomGrBad();
      const job = next.jobs.find((entry) => entry.id === no) ?? bomGrBad();
      if ((action === "sendGrToPk" && job.dept !== "GR") || (action === "sendToPk" && !["GR", "PT", "BG"].includes(job.dept)) || (action === "sendPkToWh" && (job.dept !== "PK" || job.kind !== "FG"))) bomGrBad();
      if (action === "sendToPk" && !(planner || bomGrHead(actor, job.dept))) fail("BOM_FORBIDDEN");
      const status = next.orders.find((order) => order.id === job.orderId)?.status;
      if (!(["released", "in_progress"].includes(status) || (to === "WH" && status === "completed"))) fail("BOM_INVALID_TRANSITION");
      const sent = next.grHandovers.filter((entry) => entry.jobId === job.id && entry.status !== "cancelled").reduce((sum, entry) => sum + entry.qty, 0);
      if (sent + qty > (Number(job.qtyDone) || 0) + 1e-9) fail("BOM_GR_EXCEEDS");
      next.grHandovers.push({ id, jobId: job.id, orderId: job.orderId, itemCode: job.itemCode, qty, status: "sent", note, fromDept: job.dept, toDept: to, sentBy: actor.name, sentAt: at, receivedBy: null, receivedAt: null,
        cancelledBy: null, cancelledAt: null, cancelReason: null, moves: [{ kind: "send", at, by: actor.name, note }] });
      stamp("grHandovers", id);
      return none;
    }
    const receiving = ["receiveGrAtPk", "receiveAtPk"].includes(action);
    const why = ["cancelGrHandover", "cancelHandover", "cancelPkToWh"].includes(action) ? bomGrReason(row.reason) : null;
    const handover = next.grHandovers.find((entry) => String(entry.id).toLowerCase() === id) ?? bomGrBad();
    if ((handover.toDept ?? "PK") !== to) bomGrBad();
    if (receiving && !(planner || actor.dept === "PK")) fail("BOM_FORBIDDEN");
    if (["cancelGrHandover", "cancelHandover"].includes(action) && !(planner || bomGrHead(actor, handover.status === "received" ? "PK" : handover.fromDept ?? "GR"))) fail("BOM_FORBIDDEN");
    if (action === "cancelPkToWh" && !(planner || bomGrHead(actor, "PK"))) fail("BOM_FORBIDDEN");
    bomGrStale(next, "grHandovers", handover.id, base, cur);
    if (action === "cancelPkToWh") {
      // ยกเลิกได้เฉพาะส่วนที่ WH ยังไม่รับ: ที่ส่งที่เหลือของใบ × สินค้า (ไม่นับแถวนี้) ≥ ที่ WH รับสุทธิแล้ว
      const status = next.orders.find((order) => order.id === handover.orderId)?.status;
      if (!["released", "in_progress", "completed"].includes(status) || handover.status !== "sent") fail("BOM_INVALID_TRANSITION");
      const left = next.grHandovers.filter((entry) => entry.orderId === handover.orderId && entry.itemCode === handover.itemCode && (entry.toDept ?? "PK") === "WH" && entry.status !== "cancelled" && entry.id !== handover.id)
        .reduce((sum, entry) => sum + entry.qty, 0);
      if (bomFgFigures(next.fgMoves, handover.orderId, handover.itemCode).own > left + 1e-9) fail("BOM_FG_EXCEEDS");
      Object.assign(handover, { status: "cancelled", cancelledBy: actor.name, cancelledAt: at, cancelReason: why, moves: [...handover.moves, { kind: "cancel", at, by: actor.name, note: why }] });
      stamp("grHandovers", handover.id);
      return none;
    }
    if (!bomGrOrderOpen(next, handover.orderId)) fail("BOM_INVALID_TRANSITION");
    if (receiving) {
      if (handover.status !== "sent") fail("BOM_INVALID_TRANSITION");
      Object.assign(handover, { status: "received", receivedBy: actor.name, receivedAt: at, moves: [...handover.moves, { kind: "receive", at, by: actor.name, note: "" }] });
    } else if (handover.status === "sent") {
      Object.assign(handover, { status: "cancelled", cancelledBy: actor.name, cancelledAt: at, cancelReason: why, moves: [...handover.moves, { kind: "cancel", at, by: actor.name, note: why }] });
    } else if (handover.status === "received") {
      Object.assign(handover, { status: "sent", receivedBy: null, receivedAt: null, moves: [...handover.moves, { kind: "unreceive", at, by: actor.name, note: why }] });
    } else fail("BOM_INVALID_TRANSITION");
    stamp("grHandovers", handover.id);
    return none;
  }
  // ---- คลังแท่งยาว SR (ตรงกับ 20261202010000_bom_sr_rod_store.sql) ----
  // rodLots: หนึ่งแถวต่อล็อตตกแต่งของ WO ที่ผูกงาน RB (RubberFlow สร้างเป็น pending: rfApplyBomOps) · rodMoves: ประวัติของแท่งที่ใช้ได้ เพิ่มต่อท้าย เซิร์ฟเวอร์เขียน
  // ยอดของถัง (ล็อต, ใบเจ้าของ) = Σ qty ของแถวที่ lotId และ ownerOrderId ตรงกัน (null = สต็อกกลาง) ต้องไม่ติดลบ · ถังของใบ completed / cancelled = สต็อกกลาง
  // คำสั่ง (ส่วนเดียวต่อคำสั่ง): receiveRods / decideRods / receiveRodsOpening / setRodLocation ↔ rodLots · issueRods / reverseRodIssue / adjustRods ↔ rodMoves · ลำดับตรวจ: รูปคำขอ (BOM_INVALID_ROD) → สิทธิ์ (BOM_FORBIDDEN)
  // → ล็อต / แถวที่อ้าง (ไม่พบ = BOM_INVALID_ROD) → สถานะ (BOM_INVALID_TRANSITION) → ยอด (BOM_INVALID_ROD / BOM_ROD_EXCEEDS)
  const BOM_ROD_ACTIONS = { receiveRods: "rodLots", decideRods: "rodLots", receiveRodsOpening: "rodLots", setRodLocation: "rodLots", issueRods: "rodMoves", reverseRodIssue: "rodMoves", adjustRods: "rodMoves" };
  const BOM_ROD_SPEC_KEYS = ["thickness", "width", "weightPerM"];
  const BOM_ROD_FREE = ["completed", "cancelled"];
  const bomRodAction = (action) => (Object.hasOwn(BOM_ROD_ACTIONS, action) ? BOM_ROD_ACTIONS[action] : null);
  const bomRodRound = (n) => Math.round(Number(n) * 1e9) / 1e9;
  const bomRodOwner = (value) => (value === undefined || value === null || value === "" ? null : String(value));
  const bomRodBalance = (next, lotId, owner) => bomRodRound(next.rodMoves.reduce((sum, move) => (move.lotId === lotId && bomRodOwner(move.ownerOrderId) === bomRodOwner(owner) ? sum + Number(move.qty) : sum), 0));
  // ช่องจัดเก็บ (20270301010000): ถังของสต็อก = (ล็อต, ใบเจ้าของ, ช่อง) · แถวเก่าที่ไม่มี slot = '' · เรียงช่องแบบธรรมชาติ (ช่วงตัวเลขเติม 0 ซ้ายครบ 10 หลัก: A-2 ก่อน A-10) ตรงกับ private.bom_slot_sort_key
  const bomSlotOf = (move) => (typeof move.slot === "string" ? move.slot : "");
  const bomSlotKey = (slot) => String(slot ?? "").replace(/[0-9]+|[^0-9]+/g, (part) => (/^[0-9]/.test(part) ? part.padStart(10, "0") : part));
  const bomSlotCmp = (a, b) => bomCmp(bomSlotKey(a), bomSlotKey(b)) || bomCmp(a ?? "", b ?? "");
  // ข้อความช่องของคำขอ (bom_text + upper): ไม่มี / null = '' · ไม่ใช่ข้อความ หรือยาวนอก [min, 40] = BOM_ROD_SLOT_INVALID
  const bomSlotText = (value, min) => { const text = typeof value === "string" ? value.trim().toUpperCase() : value === undefined || value === null ? "" : fail("BOM_ROD_SLOT_INVALID"); if (text.length < min || text.length > 40) fail("BOM_ROD_SLOT_INVALID"); return text; };
  const bomSlotQty = (value, min, max) => (value === undefined || value === null ? null : typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fail("BOM_ROD_SLOT_INVALID"));
  // slots ของคำขอรับเข้า (private.bom_rod_slots): 1-20 แถว {slot, qty} ช่องไม่ซ้ำหลังปรับ qty > 0 ผลรวม = total (คลาด <= 1e-9) · ผิด = BOM_ROD_SLOT_INVALID
  const bomRodSlots = (value, total) => {
    if (!Array.isArray(value) || value.length < 1 || value.length > 20) fail("BOM_ROD_SLOT_INVALID");
    const seen = new Set();
    let sum = 0;
    const out = value.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) fail("BOM_ROD_SLOT_INVALID");
      const slot = bomSlotText(entry.slot, 1);
      const qty = bomSlotQty(entry.qty, 0, 1e9);
      if (qty === null || qty <= 0 || seen.has(slot)) fail("BOM_ROD_SLOT_INVALID");
      seen.add(slot);
      sum += qty;
      return { slot, qty: bomRodRound(qty) };
    });
    if (Math.abs(sum - total) > 1e-9) fail("BOM_ROD_SLOT_INVALID");
    return out;
  };
  // ยอดของถัง (ล็อต, เจ้าของ, ช่อง) · ถังของล็อต (เจ้าของ, ช่อง, ยอด) ที่ยอด > 0 ตามกรอง
  const bomRodSlotBalance = (next, lotId, owner, slot) => bomRodRound(next.rodMoves.reduce((sum, move) => (move.lotId === lotId && bomRodOwner(move.ownerOrderId) === bomRodOwner(owner) && bomSlotOf(move) === slot ? sum + Number(move.qty) : sum), 0));
  const bomRodSlotTotal = (next, lotId, slot) => bomRodRound(next.rodMoves.reduce((sum, move) => (move.lotId === lotId && bomSlotOf(move) === slot ? sum + Number(move.qty) : sum), 0));
  const bomRodLotBuckets = (next, lotId, keep) => {
    const sums = new Map();
    for (const move of next.rodMoves) {
      if (move.lotId !== lotId) continue;
      const owner = bomRodOwner(move.ownerOrderId);
      const slot = bomSlotOf(move);
      if (!keep({ owner, slot })) continue;
      const key = `${owner ?? ""}\u0000${slot}`;
      const entry = sums.get(key) ?? { owner, slot, qty: 0 };
      entry.qty = bomRodRound(entry.qty + Number(move.qty));
      sums.set(key, entry);
    }
    return [...sums.values()].filter((entry) => entry.qty > 1e-9);
  };
  // ลำดับถังของใบ: สต็อกกลางก่อน แล้วตามเวลาปล่อยผลิตของใบเจ้าของ (เลข PI)
  const bomRodOwnerCmp = (next, a, b) => (a === null ? 0 : 1) - (b === null ? 0 : 1) || (Number(next.orders.find((order) => order.id === a)?.releasedAt) || 0) - (Number(next.orders.find((order) => order.id === b)?.releasedAt) || 0) || bomCmp(a ?? "", b ?? "");
  const bomRodFreeOwner = (next, owner) => owner === null || BOM_ROD_FREE.includes(next.orders.find((order) => order.id === owner)?.status);
  const bomRodText = (value, min, max) => { const text = typeof value === "string" ? value.trim() : value === undefined || value === null ? "" : fail("BOM_INVALID_ROD"); if (text.length < min || text.length > max) fail("BOM_INVALID_ROD"); return text; };
  // ตัวเลขของคำขอ (private.bom_num): ไม่มี / null = null · ไม่ใช่ตัวเลข หรือนอกช่วง [min, max] = BOM_INVALID_ROD
  const bomRodNum = (value, min, max) => (value === undefined || value === null ? null : typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fail("BOM_INVALID_ROD"));
  // uuid ของคำขอ (bom_text 1-40 ตัวหลังตัดช่องว่าง แปลงเป็นตัวเล็ก ต้องเป็นรูป uuid) ผิด = BOM_INVALID_ROD
  const BOM_ROD_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const bomRodUuid = (value) => { const text = bomRodText(value, 1, 40).toLowerCase(); if (!BOM_ROD_UUID.test(text)) fail("BOM_INVALID_ROD"); return text; };
  const bomRodLotOf = (next, id) => next.rodLots.find((entry) => String(entry.id).toLowerCase() === id) ?? fail("BOM_INVALID_ROD");
  // แท่งที่ SR จ่ายให้ GR ตามใบนี้สุทธิ (issue + unissue ที่ forOrderId = ใบนี้ กลับเครื่องหมาย) · > 0 = เปิดใบกลับเป็นร่างไม่ได้
  const bomRodIssued = (next, orderId) => bomRodRound(-next.rodMoves.reduce((sum, move) => ((move.kind === "issue" || move.kind === "unissue") && move.forOrderId === orderId ? sum + Number(move.qty) : sum), 0));
  const bomRodRights = (actor, dept) => { if (!(bomIsPlanner(actor) || actor.dept === dept)) fail("BOM_FORBIDDEN"); };
  const bomRodPush = (next, nextVersion, at, actor, row) => {
    const id = row.id ?? newEpoch();
    next.rodMoves.push({ id, lotId: row.lotId, itemCode: row.itemCode, kind: row.kind, qty: bomRodRound(row.qty), ownerOrderId: bomRodOwner(row.ownerOrderId), forOrderId: bomRodOwner(row.forOrderId), reversesId: row.reversesId ?? null, note: row.note ?? "", slot: row.slot ?? "", at, by: actor.name });
    next.versions.rodMoves[id] = nextVersion;
    return 1;
  };
  // รับแท่งที่ผ่านเข้าคลัง (private CREDIT): ใบ released / in_progress และงาน RB ยังไม่เสร็จ = ส่วนที่งานยังขาดเป็นของใบ ที่เกินเป็นสต็อกกลาง · งานนับยอดทั้งหมดที่รับ (เหมือน rf_apply_feedback)
  // ใบปิด / ยกเลิก / ร่าง หรืองานเสร็จแล้ว = สต็อกกลางทั้งหมด งานไม่เปลี่ยน · คืน { moves, job }
  // slots = [{slot, qty}] ผลรวม = qty (ไม่ส่ง = ช่องเดียว = lot.location ทั้งจำนวน) · เขียนแถว receive หนึ่งแถวต่อช่อง ส่วนของใบไล่ตามลำดับช่องที่ส่ง (20270301010000)
  function bomRodCredit(next, lot, qty, nextVersion, actor, at, slots = [{ slot: lot.location ?? "", qty }]) {
    const order = next.orders.find((row) => row.id === lot.orderId);
    const job = next.jobs.find((row) => row.id === lot.jobNo && row.orderId === lot.orderId);
    const q = bomRodRound(qty);
    let moves = 0;
    if (order && ["released", "in_progress"].includes(order.status) && job && job.status !== "done") {
      const need = Math.max(bomRodRound(Number(job.qtyPlanned) - Number(job.qtyDone || 0)), 0);
      const owned = bomRodRound(Math.min(q, need));
      const extra = bomRodRound(q - owned);
      let left = owned;
      for (const entry of slots) {
        const part = bomRodRound(Math.min(left, entry.qty));
        if (part > 0) { moves += bomRodPush(next, nextVersion, at, actor, { lotId: lot.id, itemCode: lot.itemCode, kind: "receive", qty: part, ownerOrderId: order.id, slot: entry.slot }); left = bomRodRound(left - part); }
        if (bomRodRound(entry.qty - part) > 0) moves += bomRodPush(next, nextVersion, at, actor, { lotId: lot.id, itemCode: lot.itemCode, kind: "receive", qty: bomRodRound(entry.qty - part), ownerOrderId: null, slot: entry.slot });
      }
      job.reports = [...(job.reports ?? []), { at, by: actor.name, good: q, reject: 0, note: `รับเข้าคลัง SR ผ่านตรวจ ล็อต ${lot.lotNo}${extra > 0 ? ` · เกิน ${extra} เข้าสต็อกกลาง` : ""}` }];
      job.qtyDone = Math.round((Number(job.qtyDone) + q) * 1e4) / 1e4;
      job.status = job.qtyDone + 1e-9 >= Number(job.qtyPlanned) ? "done" : "in_progress";
      if (job.status === "done") job.doneAt = job.doneAt ?? at; else delete job.doneAt;
      next.versions.jobs[job.id] = nextVersion;
      if (order.status === "released") { order.status = "in_progress"; next.versions.orders[order.id] = nextVersion; }
      return { moves, job: true };
    }
    for (const entry of slots) moves += bomRodPush(next, nextVersion, at, actor, { lotId: lot.id, itemCode: lot.itemCode, kind: "receive", qty: entry.qty, ownerOrderId: null, slot: entry.slot });
    return { moves, job: false };
  }
  // receiveRods: แถวเดียว { id, qtyReceived, location, qc: { values, result, note } } · decideRods: แถวเดียว { id, decision, decisionNote }
  // receiveRodsOpening: แถวเดียว { id (ใหม่), lotNo, itemCode, qty, location, note } · setRodLocation: แถวเดียว { id, location } หรือ { id, from, to, moveId, qty?, note? } (ตรงกับ bom_rod_save_lots ของ 20261204010000)
  function bomRodLots(next, rows, nextVersion, actor, at, action) {
    if (!Array.isArray(rows) || rows.length !== 1) fail("BOM_INVALID_ROD");
    const row = rows[0];
    if (!row || typeof row !== "object" || Array.isArray(row)) fail("BOM_INVALID_ROD");
    const id = bomRodUuid(row.id);
    if (action === "receiveRodsOpening") {
      // รูปคำขอก่อนสิทธิ์: เลขล็อต 1-40 (ตัวพิมพ์ใหญ่ ห้ามขึ้นต้น FN- ของล็อตตกแต่ง RubberFlow) · รหัสตามกฎรหัส · 0 < qty <= 1e9 · ตำแหน่ง 1-40 · ที่มา 3-300
      const lotNo = bomRodText(row.lotNo, 1, 40).toUpperCase();
      if (lotNo.startsWith("FN-")) fail("BOM_INVALID_ROD");
      const code = bomCode(bomRodText(row.itemCode, 1, 60));
      if (!code) fail("BOM_INVALID_ROD");
      const qty = bomRodNum(row.qty, 0, 1e9);
      if (qty === null || qty <= 0) fail("BOM_INVALID_ROD");
      // ช่อง: slots [{slot, qty}] (ผลรวม = qty) หรือ location 1-40 = ช่องเดียวทั้งจำนวน · ตัวพิมพ์ใหญ่ (20270301010000)
      const hasSlots = row.slots !== undefined && row.slots !== null;
      const slots = hasSlots ? bomRodSlots(row.slots, qty) : null;
      const location = hasSlots ? slots[0].slot : bomRodText(row.location, 1, 40).toUpperCase();
      const note = bomRodText(row.note, 3, 300);
      bomRodRights(actor, "SR");
      // ชิ้นต้องเป็นเส้นยาง (RB) ในทะเบียน · id และเลขล็อตต้องใหม่ (ผิด = BOM_INVALID_ROD)
      const item = next.items.find((entry) => entry.code === code);
      if (!item || item.kind !== "RB") fail("BOM_INVALID_ROD");
      if (next.rodLots.some((lot) => String(lot.id).toLowerCase() === id) || next.rodLots.some((lot) => lot.lotNo === lotNo)) fail("BOM_INVALID_ROD");
      const q = bomRodRound(qty);
      next.rodLots.push({
        id, lotNo, itemCode: item.code, orderId: null, jobNo: null, woNo: null, recipeCode: null, uom: item.uom, qtySent: q, spec: null,
        status: "stored", qtyReceived: q, qc: null, receivedBy: actor.name, receivedAt: at, decision: null, decisionNote: null, decidedBy: null, decidedAt: null, createdAt: at,
        location, source: "opening", sourceNote: note,
      });
      next.versions.rodLots[id] = nextVersion;
      let moves = 0;
      for (const entry of slots ?? [{ slot: location, qty: q }]) moves += bomRodPush(next, nextVersion, at, actor, { lotId: id, itemCode: item.code, kind: "receive", qty: entry.qty, ownerOrderId: null, note, slot: entry.slot });
      return { lots: 1, moves, job: false };
    }
    if (action === "setRodLocation") {
      // รูปใหม่ { id, from, to, qty?, note? } (มี to) หรือรูปเก่า { id, location } (20270301010000)
      const isMove = row.to !== undefined && row.to !== null;
      let to = null;
      let from = "";
      let hasFrom = false;
      let moveQty = null;
      let moveId = null;
      let note = "";
      let location;
      if (isMove) {
        to = bomSlotText(row.to, 1);
        hasFrom = typeof row.from === "string";
        from = hasFrom ? bomSlotText(row.from, 0) : "";
        if (hasFrom && from === to) fail("BOM_ROD_SLOT_INVALID");
        moveQty = bomSlotQty(row.qty, 0, 1e9);
        if (moveQty !== null && moveQty <= 0) fail("BOM_ROD_SLOT_INVALID");
        note = bomRodText(row.note, 0, 300);
        // moveId = id ของแถว relocate แถวแรก (-n) · ส่งซ้ำ (id มีอยู่แล้ว) = BOM_INVALID_ROD เหมือน id ซ้ำของ issueRods
        moveId = bomRodUuid(row.moveId);
        if (next.rodMoves.some((move) => String(move.id).toLowerCase() === moveId)) fail("BOM_INVALID_ROD");
        location = to;
      } else location = bomRodText(row.location, 1, 40).toUpperCase();
      bomRodRights(actor, "SR");
      const lot = bomRodLotOf(next, id);
      // ล็อตที่อยู่ในคลัง (stored) หรือกักรอ QA (held) เท่านั้น
      if (!["held", "stored"].includes(lot.status)) fail("BOM_INVALID_TRANSITION");
      let moves = 0;
      const pair = (owner, slotFrom, slotTo, qty) => {
        moves += bomRodPush(next, nextVersion, at, actor, { id: moveId ?? undefined, lotId: lot.id, itemCode: lot.itemCode, kind: "relocate", qty: -qty, ownerOrderId: owner, slot: slotFrom, note });
        moveId = null;
        moves += bomRodPush(next, nextVersion, at, actor, { lotId: lot.id, itemCode: lot.itemCode, kind: "relocate", qty, ownerOrderId: owner, slot: slotTo, note });
      };
      if (lot.status === "held") {
        // ล็อตที่กักยังไม่มีสต็อก: แก้ที่ที่ล็อตรออยู่เท่านั้น
        lot.location = location;
        next.versions.rodLots[lot.id] = nextVersion;
      } else if (isMove) {
        // ย้าย moveQty (ไม่ใส่ = ทั้งหมด) จากช่อง from ไป to · หยิบจากถังของช่อง from: สต็อกกลางก่อน แล้วถังของใบตามลำดับเดิม
        if (!hasFrom) fail("BOM_ROD_SLOT_INVALID");
        const buckets = bomRodLotBuckets(next, lot.id, (bucket) => bucket.slot === from).sort((a, b) => bomRodOwnerCmp(next, a.owner, b.owner));
        const total = bomRodRound(buckets.reduce((sum, bucket) => sum + bucket.qty, 0));
        let left = moveQty ?? total;
        if (left <= 0 || left > total + 1e-9) fail("BOM_ROD_SLOT_SHORT");
        for (const bucket of buckets) {
          if (left <= 1e-9) break;
          const part = bomRodRound(Math.min(left, bucket.qty));
          pair(bucket.owner, from, to, part);
          left = bomRodRound(left - part);
        }
        // ช่องแรกของล็อตว่างแล้ว: ช่องแรกใหม่ = ช่องปลายทาง
        if (lot.location === from && Math.abs(bomRodSlotTotal(next, lot.id, from)) < 1e-9) { lot.location = to; next.versions.rodLots[lot.id] = nextVersion; }
      } else {
        // รูปเก่า: ย้ายทุกช่องมารวมที่ location (ความหมายเดิม: ล็อตมีที่เดียว)
        const buckets = bomRodLotBuckets(next, lot.id, (bucket) => bucket.slot !== location).sort((a, b) => bomSlotCmp(a.slot, b.slot) || bomRodOwnerCmp(next, a.owner, b.owner));
        for (const bucket of buckets) pair(bucket.owner, bucket.slot, location, bucket.qty);
        lot.location = location;
        next.versions.rodLots[lot.id] = nextVersion;
      }
      return { lots: 1, moves, job: false };
    }
    if (action === "receiveRods") {
      // รูปคำขอทั้งหมดก่อนสิทธิ์ (ลำดับเดียวกับ bom_rod_save_lots): จำนวน 0 < q <= 1e9 · qc เป็นวัตถุ · ค่าที่วัดเฉพาะสามมิติ 0 < ค่า <= 1e6 (null = ไม่ได้วัด ข้าม)
      // ผล pass | fail บังคับเสมอ (ไม่มีสเปก = SR ตัดสินด้วยตา) · หมายเหตุ <= 300 ตัวอักษร ไม่ผ่านต้อง >= 3
      const qty = bomRodNum(row.qtyReceived, 0, 1e9);
      if (qty === null || qty <= 0) fail("BOM_INVALID_ROD");
      const qc = row.qc;
      if (!qc || typeof qc !== "object" || Array.isArray(qc)) fail("BOM_INVALID_ROD");
      const raw = qc.values === undefined || qc.values === null ? {} : qc.values;
      if (typeof raw !== "object" || Array.isArray(raw)) fail("BOM_INVALID_ROD");
      const values = {};
      for (const [key, value] of Object.entries(raw)) {
        if (!BOM_ROD_SPEC_KEYS.includes(key)) fail("BOM_INVALID_ROD");
        const measured = bomRodNum(value, 0, 1e6);
        if (measured === null) continue;
        if (measured <= 0) fail("BOM_INVALID_ROD");
        values[key] = measured;
      }
      const result = bomRodText(qc.result, 0, 10);
      if (!["pass", "fail"].includes(result)) fail("BOM_INVALID_ROD");
      const note = bomRodText(qc.note, 0, 300);
      if (result === "fail" && note.length < 3) fail("BOM_INVALID_ROD");
      // ช่องจัดเก็บ: slots [{slot, qty}] (ผลรวม = qtyReceived · ล็อตที่กัก ช่องเดียว) หรือ location (จำเป็น 1-40 หลังตัดช่องว่าง · 20261204010000) = ช่องเดียวทั้งจำนวน · ตัวพิมพ์ใหญ่ (20270301010000)
      const hasSlots = row.slots !== undefined && row.slots !== null;
      let slots;
      let location;
      if (hasSlots) {
        slots = bomRodSlots(row.slots, qty);
        if (result === "fail" && slots.length > 1) fail("BOM_ROD_SLOT_INVALID");
        location = slots[0].slot;
      } else {
        location = bomRodText(row.location, 1, 40).toUpperCase();
        slots = [{ slot: location, qty: bomRodRound(qty) }];
      }
      bomRodRights(actor, "SR");
      const lot = bomRodLotOf(next, id);
      if (lot.status !== "pending") fail("BOM_INVALID_TRANSITION");
      if (qty > Number(lot.qtySent)) fail("BOM_INVALID_ROD");
      // มีสเปก: ทุกคีย์ของสเปกต้องมีค่า และผลที่ส่งมาต้องเท่ากับผลคำนวณ (private.rf_in_spec: |ค่า - target| <= tol เผื่อ 1e-9 · ไม่มี target = ผ่าน)
      if (lot.spec && typeof lot.spec === "object") {
        const keys = Object.keys(lot.spec);
        if (keys.some((key) => values[key] === undefined)) fail("BOM_INVALID_ROD");
        const inSpec = (key) => { const target = lot.spec[key]?.target; return target === undefined || target === null || Math.abs(values[key] - Number(target)) <= Number(lot.spec[key]?.tol) + 1e-9; };
        if (result !== (keys.every(inSpec) ? "pass" : "fail")) fail("BOM_INVALID_ROD");
      }
      Object.assign(lot, { qtyReceived: qty, qc: { values, result, note }, receivedBy: actor.name, receivedAt: at, location, status: result === "pass" ? "stored" : "held" });
      next.versions.rodLots[lot.id] = nextVersion;
      const credit = result === "pass" ? bomRodCredit(next, lot, qty, nextVersion, actor, at, slots) : { moves: 0, job: false };
      return { lots: 1, ...credit };
    }
    const decision = bomRodText(row.decision, 1, 10);
    if (!["accept", "return", "scrap"].includes(decision)) fail("BOM_INVALID_ROD");
    const note = bomRodText(row.decisionNote, 3, 300);
    // ตัดสินล็อตที่กัก = หัวหน้า QA เท่านั้น (20261221010000) · พนักงาน QA กลุ่มวางแผน และแผนกอื่น = BOM_QA_HEAD_ONLY
    if (!qaHead(actor)) fail("BOM_QA_HEAD_ONLY");
    const lot = bomRodLotOf(next, id);
    if (lot.status !== "held") fail("BOM_INVALID_TRANSITION");
    Object.assign(lot, { decision, decisionNote: note, decidedBy: actor.name, decidedAt: at, status: decision === "accept" ? "stored" : decision === "return" ? "returned" : "scrapped" });
    next.versions.rodLots[lot.id] = nextVersion;
    const credit = decision === "accept" ? bomRodCredit(next, lot, lot.qtyReceived, nextVersion, actor, at) : { moves: 0, job: false };
    return { lots: 1, ...credit };
  }
  // issueRods: 1-50 แถว { id, kind: "issue", lotId, ownerOrderId, forOrderId, itemCode, qty < 0 } ทั้งชุดผ่านหรือไม่ผ่าน · reverseRodIssue: แถวเดียว { id, kind: "unissue", reversesId, note }
  // adjustRods: แถวเดียว { id, kind: "adjust", lotId, qty ≠ 0, note } สต็อกกลางของล็อตเท่านั้น
  function bomRodMoves(next, rows, nextVersion, actor, at, action) {
    const bad = () => fail("BOM_INVALID_ROD");
    const kind = { issueRods: "issue", reverseRodIssue: "unissue", adjustRods: "adjust" }[action];
    if (!kind || !Array.isArray(rows) || rows.length < 1 || rows.length > (kind === "issue" ? 50 : 1)) bad();
    // รูปทุกแถวก่อนสิทธิ์ (ลำดับเดียวกับ bom_rod_save_moves): id เป็น uuid ไม่ซ้ำในคำสั่งและไม่มีอยู่แล้ว · kind ตรงกับ action · หมายเหตุ จ่าย <= 300 / ย้อนจ่าย ปรับยอด 3-300
    // ownerOrderId / forOrderId = เลข PI (ตัวใหญ่) · itemCode ตามกฎรหัส · จ่ายต้องมี forOrderId และ itemCode · ปรับยอดห้ามมี ownerOrderId / forOrderId (สต็อกกลางเท่านั้น)
    const seen = new Set();
    const parsed = rows.map((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) bad();
      const id = bomRodUuid(row.id);
      if (seen.has(id) || next.rodMoves.some((move) => String(move.id).toLowerCase() === id)) bad();
      seen.add(id);
      if (bomRodText(row.kind, 1, 10) !== kind) bad();
      const note = bomRodText(row.note, kind === "issue" ? 0 : 3, 300);
      if (kind === "unissue") return { id, reversesId: bomRodUuid(row.reversesId), note };
      const lotId = bomRodUuid(row.lotId);
      const qty = bomRodNum(row.qty, -1e9, 1e9);
      if (qty === null || qty === 0 || (kind === "issue" && qty > 0)) bad();
      const ownerPi = bomRodText(row.ownerOrderId, 0, 40).toUpperCase() || null;
      const code = bomCode(bomRodText(row.itemCode, 0, 60)) || null;
      // ช่อง (ไม่บังคับ): ข้อความ 0-40 หลังตัดช่องว่าง ตัวพิมพ์ใหญ่ · ไม่ใช่ข้อความ = BOM_ROD_SLOT_INVALID · ไม่ส่ง / null = ไม่ระบุ (20270301010000)
      const slot = row.slot === undefined || row.slot === null ? null : typeof row.slot === "string" ? bomSlotText(row.slot, 0) : fail("BOM_ROD_SLOT_INVALID");
      let forPi = null;
      if (kind === "issue") {
        forPi = bomRodText(row.forOrderId, 1, 40).toUpperCase();
        if (code === null) bad();
      } else if (ownerPi !== null || bomRodText(row.forOrderId, 0, 40)) bad();
      return { id, lotId, qty, ownerPi, forPi, code, note, slot };
    });
    // สิทธิ์: จ่าย / ย้อนจ่าย / ปรับยอด = แผนก SR หรือกลุ่มวางแผน (ปรับยอดของ SR ตั้งแต่ 20261204010000)
    bomRodRights(actor, "SR");
    let moves = 0;
    for (const row of parsed) {
      if (kind === "unissue") {
        // ย้อนได้เฉพาะแถว issue (อื่น = BOM_INVALID_ROD) ที่ยังไม่ถูกย้อน (ย้อนซ้ำ = BOM_INVALID_TRANSITION)
        const original = next.rodMoves.find((move) => String(move.id).toLowerCase() === row.reversesId) ?? bad();
        if (original.kind !== "issue") bad();
        if (next.rodMoves.some((move) => move.reversesId === original.id)) fail("BOM_INVALID_TRANSITION");
        moves += bomRodPush(next, nextVersion, at, actor, { id: row.id, lotId: original.lotId, itemCode: original.itemCode, kind, qty: -Number(original.qty), ownerOrderId: original.ownerOrderId, forOrderId: original.forOrderId, reversesId: original.id, note: row.note, slot: bomSlotOf(original) });
        continue;
      }
      // รายแถว: ล็อต (ไม่พบ = BOM_INVALID_ROD) → สถานะ stored (BOM_INVALID_TRANSITION) → รหัสตรงกับล็อต → ใบที่จ่ายให้ released / in_progress → ถังต้นทาง → ยอดถัง (BOM_ROD_EXCEEDS)
      const lot = next.rodLots.find((entry) => String(entry.id).toLowerCase() === row.lotId) ?? bad();
      if (lot.status !== "stored") fail("BOM_INVALID_TRANSITION");
      if (row.code !== null && row.code !== lot.itemCode) bad();
      let owner = null;
      let forId = null;
      if (kind === "issue") {
        const forOrder = next.orders.find((order) => order.id === row.forPi) ?? bad();
        if (!["released", "in_progress"].includes(forOrder.status)) fail("BOM_INVALID_TRANSITION");
        forId = forOrder.id;
        if (row.ownerPi !== null) {
          const ownerOrder = next.orders.find((order) => order.id === row.ownerPi) ?? bad();
          if (ownerOrder.id !== forOrder.id && !BOM_ROD_FREE.includes(ownerOrder.status)) bad();
          owner = ownerOrder.id;
        }
      }
      if (kind === "issue" && row.slot !== null) {
        // ระบุช่อง: ยอดถัง (ล็อต, เจ้าของ, ช่อง) ห้ามติดลบ (20270301010000)
        if (bomRodSlotBalance(next, lot.id, owner, row.slot) + row.qty < -1e-9) fail("BOM_ROD_SLOT_SHORT");
        moves += bomRodPush(next, nextVersion, at, actor, { id: row.id, lotId: lot.id, itemCode: lot.itemCode, kind, qty: row.qty, ownerOrderId: owner, forOrderId: forId, note: row.note, slot: row.slot });
        continue;
      }
      if (kind === "adjust" && row.slot !== null) {
        // ระบุช่อง: ลบได้ไม่เกินยอดสต็อกกลางของช่อง · บวกเข้าช่องใหม่ได้
        if (row.qty < 0 && bomRodSlotBalance(next, lot.id, null, row.slot) + row.qty < -1e-9) fail("BOM_ROD_SLOT_SHORT");
        moves += bomRodPush(next, nextVersion, at, actor, { id: row.id, lotId: lot.id, itemCode: lot.itemCode, kind, qty: row.qty, ownerOrderId: owner, forOrderId: forId, note: row.note, slot: row.slot });
        continue;
      }
      // ไม่ระบุช่อง: ยอดถังรวมห้ามติดลบก่อน (BOM_ROD_EXCEEDS)
      if (bomRodBalance(next, lot.id, owner) + row.qty < -1e-9) fail("BOM_ROD_EXCEEDS");
      if (kind === "issue") {
        // client เก่า: แบ่งแถวตามช่องของถังนั้นตามเลขช่อง · แถวแรกใช้ id ของ client แถวที่เหลือ id ใหม่
        let left = bomRodRound(-row.qty);
        let first = true;
        for (const bucket of bomRodLotBuckets(next, lot.id, (candidate) => candidate.owner === owner).sort((a, b) => bomSlotCmp(a.slot, b.slot))) {
          if (left <= 1e-9) break;
          const part = bomRodRound(Math.min(left, bucket.qty));
          moves += bomRodPush(next, nextVersion, at, actor, { id: first ? row.id : bomNewUuid(), lotId: lot.id, itemCode: lot.itemCode, kind, qty: -part, ownerOrderId: owner, forOrderId: forId, note: row.note, slot: bucket.slot });
          first = false;
          left = bomRodRound(left - part);
        }
        if (left > 1e-9) fail("BOM_ROD_EXCEEDS");
        continue;
      }
      // ปรับยอดไม่ระบุช่อง: สต็อกกลางของล็อตอยู่ช่องเดียว = ช่องนั้น · ไม่มียอดเลย = ช่องแรกของล็อต · มากกว่าหนึ่งช่อง = BOM_ROD_SLOT_REQUIRED
      const central = bomRodLotBuckets(next, lot.id, (candidate) => candidate.owner === null);
      if (central.length > 1) fail("BOM_ROD_SLOT_REQUIRED");
      moves += bomRodPush(next, nextVersion, at, actor, { id: row.id, lotId: lot.id, itemCode: lot.itemCode, kind, qty: row.qty, ownerOrderId: owner, forOrderId: forId, note: row.note, slot: central.length === 1 ? central[0].slot : lot.location ?? "" });
    }
    return { moves };
  }
  // ถังสต็อกกลางของรหัสเส้นยาง เรียง FIFO: ล็อตที่รับเข้าคลังก่อน (receivedAt แล้วเลขล็อต) · ในล็อตเดียวกัน ถังไม่มีเจ้าของก่อน แล้วใบที่ปิด / ยกเลิกเรียงตาม releasedAt (เลข PI)
  function bomRodFreeBuckets(next, itemCode) {
    const sums = new Map();
    for (const move of next.rodMoves) {
      if (move.itemCode !== itemCode) continue;
      const key = `${move.lotId}\u0000${bomRodOwner(move.ownerOrderId) ?? ""}\u0000${bomSlotOf(move)}`;
      sums.set(key, bomRodRound((sums.get(key) ?? 0) + Number(move.qty)));
    }
    const releasedAt = (owner) => Number(next.orders.find((order) => order.id === owner)?.releasedAt) || 0;
    return [...sums].map(([key, qty]) => { const [lotId, ownerText, slot] = key.split("\u0000"); return { lot: next.rodLots.find((lot) => lot.id === lotId), owner: ownerText || null, slot, qty }; })
      .filter((bucket) => bucket.lot && bucket.lot.status === "stored" && bucket.qty > 1e-9 && bomRodFreeOwner(next, bucket.owner))
      .sort((a, b) => (Number(a.lot.receivedAt) || 0) - (Number(b.lot.receivedAt) || 0) || bomCmp(a.lot.lotNo, b.lot.lotNo) || (a.owner === null ? 0 : 1) - (b.owner === null ? 0 : 1) || releasedAt(a.owner) - releasedAt(b.owner) || bomCmp(a.owner ?? "", b.owner ?? "") || bomSlotCmp(a.slot, b.slot));
  }
  // ปล่อยผลิต (draft → released): ทุกรหัสเส้นยางของผลระเบิด BOM ที่ stockCounts = n > 0 หยิบ n จากสต็อกกลาง FIFO แถว transfer คู่ (−k ถังต้นทาง +k ถังของใบ for = ใบนี้ ช่องเดิม) · ในล็อตเดียวกันไล่ช่องตามเลขช่อง · ไม่พอ = BOM_ROD_EXCEEDS
  function bomReleaseRodStock(next, order, nextVersion, actor, at) {
    const counts = order.stockCounts && typeof order.stockCounts === "object" && !Array.isArray(order.stockCounts) ? order.stockCounts : {};
    const codes = [...new Set((Array.isArray(order.explosion) ? order.explosion : []).filter((line) => line?.kind === "RB").map((line) => line.itemCode))].sort(bomCmp);
    let moves = 0;
    for (const code of codes) {
      const n = Number(counts[code]);
      if (!(n > 0)) continue;
      const buckets = bomRodFreeBuckets(next, code);
      if (buckets.reduce((sum, bucket) => sum + bucket.qty, 0) + 1e-9 < n) fail("BOM_ROD_EXCEEDS");
      let left = bomRodRound(n);
      for (const bucket of buckets) {
        if (left <= 1e-9) break;
        const k = bomRodRound(Math.min(bucket.qty, left));
        moves += bomRodPush(next, nextVersion, at, actor, { lotId: bucket.lot.id, itemCode: code, kind: "transfer", qty: -k, ownerOrderId: bucket.owner, forOrderId: order.id, slot: bucket.slot });
        moves += bomRodPush(next, nextVersion, at, actor, { lotId: bucket.lot.id, itemCode: code, kind: "transfer", qty: k, ownerOrderId: order.id, forOrderId: order.id, slot: bucket.slot });
        left = bomRodRound(left - k);
      }
    }
    return moves;
  }
  // เปิดใบกลับมาแก้ (released / in_progress → draft): คืนแท่งที่ใบนี้หยิบตอนปล่อยผลิตต่อล็อต t = min(Σ transfer ที่เจ้าของ = ใบนี้ และ for = ใบนี้, ยอดที่ใบถืออยู่) แล้วกระจาย t ตามช่องที่ถังของใบมียอด (ตามเลขช่อง) แถว transfer คู่กลับเข้าสต็อกกลางช่องเดิม
  function bomReturnRodStock(next, orderId, nextVersion, actor, at) {
    const nets = new Map();
    for (const move of next.rodMoves) if (move.kind === "transfer" && move.forOrderId === orderId && bomRodOwner(move.ownerOrderId) === orderId) nets.set(move.lotId, { itemCode: move.itemCode, qty: bomRodRound((nets.get(move.lotId)?.qty ?? 0) + Number(move.qty)) });
    let moves = 0;
    for (const [lotId, entry] of [...nets].sort((a, b) => bomCmp(a[0], b[0]))) {
      let left = bomRodRound(Math.min(entry.qty, bomRodBalance(next, lotId, orderId)));
      if (!(left > 1e-9)) continue;
      for (const bucket of bomRodLotBuckets(next, lotId, (candidate) => candidate.owner === orderId).sort((a, b) => bomSlotCmp(a.slot, b.slot))) {
        if (left <= 1e-9) break;
        const t = bomRodRound(Math.min(left, bucket.qty));
        moves += bomRodPush(next, nextVersion, at, actor, { lotId, itemCode: entry.itemCode, kind: "transfer", qty: -t, ownerOrderId: orderId, forOrderId: orderId, slot: bucket.slot });
        moves += bomRodPush(next, nextVersion, at, actor, { lotId, itemCode: entry.itemCode, kind: "transfer", qty: t, ownerOrderId: null, forOrderId: orderId, slot: bucket.slot });
        left = bomRodRound(left - t);
      }
    }
    return moves;
  }
  // รูปของ payload (ตรงกับวงตรวจรูปของ app_bom_save_master): ส่วนที่รู้จัก (stockMoves ส่งเองไม่ได้) · upsert / delete ต้องเป็นอาร์เรย์ (ไม่ใช่ = BOM_INVALID_PAYLOAD) · delete เฉพาะ colorSets / packages / jobs ·
  // ส่วนที่ส่งได้ต่อ action: fgMoves ↔ receiveFg / deliverFg / closeOrderShort (ผิด = BOM_INVALID_FG ตรวจก่อนกฎของส่วนอื่น) · partReturns ↔ undoOrderParts / returnOrderParts · stock ↔ countPartStock · issueOrderParts ส่งได้เฉพาะ jobs upsert (ผิด = BOM_INVALID_PAYLOAD)
  // สามการกระทำของสำเร็จรูปต้องมีคำขอใน fgMoves เสมอ (ไม่มีส่วนนี้ หรือ upsert ว่าง = BOM_INVALID_FG) · ทั้งหมดตรวจก่อนรอบข้อมูล (BOM_RESET) และเวอร์ชันฐานที่สูงเกิน (BOM_INVALID_PAYLOAD) เหมือนฐานข้อมูล (20261122010000)
  function bomCheckShape(changes, action) {
    for (const [list, entry] of Object.entries(changes)) {
      if ((list !== "partReturns" && !BOM_LISTS.includes(list)) || list === "stockMoves") fail("BOM_INVALID_PAYLOAD");
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        for (const sub of ["upsert", "delete"]) if (Object.hasOwn(entry, sub) && !Array.isArray(entry[sub])) fail("BOM_INVALID_PAYLOAD");
      }
      const count = (entry?.upsert?.length ?? 0) + (entry?.delete?.length ?? 0);
      if (entry && typeof entry === "object" && Object.hasOwn(entry, "delete") && !BOM_DELETABLE.includes(list)) fail("BOM_INVALID_PAYLOAD");
      if (count > 0 && ((list === "fgMoves" && !bomFgKind(action)) || (bomFgKind(action) && list !== "fgMoves"))) fail("BOM_INVALID_FG");
      // คลังแท่งยาว: rodLots ↔ receiveRods / decideRods · rodMoves ↔ issueRods / reverseRodIssue / adjustRods (ผิด = BOM_INVALID_ROD เหมือนส่วนของสำเร็จรูป)
      if (count > 0 && (((list === "rodLots" || list === "rodMoves") && bomRodAction(action) !== list) || (bomRodAction(action) && list !== bomRodAction(action)))) fail("BOM_INVALID_ROD");
      // แปรรูปยาง GR: ห้าส่วน ↔ action ของส่วนนั้นเท่านั้น (ผิด = BOM_INVALID_GR)
      if (count > 0 && ((BOM_GR_LISTS.includes(list) && bomGrSection(action) !== list) || (bomGrSection(action) && list !== bomGrSection(action)))) fail("BOM_INVALID_GR");
      if (count > 0 && ((list === "partReturns" && !BOM_RETURN_ACTIONS.includes(action)) || (BOM_RETURN_ACTIONS.includes(action) && list !== "partReturns"))) fail("BOM_INVALID_PAYLOAD");
      if (count > 0 && ((list === "orderRequests" && !BOM_REQUEST_ACTIONS.includes(action))
        || (action === "decideOrderRequest" && !(list === "orderRequests" || (list === "orders" && !entry?.delete?.length && entry?.upsert?.length === 1))))) fail("BOM_INVALID_REQUEST");
      if (count > 0 && ((list === "stock" && action !== "countPartStock") || (action === "countPartStock" && list !== "stock") || (action === "issueOrderParts" && !(list === "jobs" && !entry?.delete?.length)))) fail("BOM_INVALID_PAYLOAD");
      // เปิดงานเพิ่มจากฝ่ายขายแก้ใบ (20261226010000): แถวใบหนึ่งแถว + งาน (upsert · ไม่บังคับตั้งแต่ 20261227010000 ใช้สต็อกได้ครบ) เท่านั้น
      if (count > 0 && action === "addJobsForChanges" && !((list === "orders" || list === "jobs") && !entry?.delete?.length)) fail("BOM_INVALID_PAYLOAD");
    }
    if (action === "addJobsForChanges" && changes.orders?.upsert?.length !== 1) fail("BOM_INVALID_PAYLOAD");
    if (bomFgKind(action) && !(Array.isArray(changes.fgMoves?.upsert) && changes.fgMoves.upsert.length > 0)) fail("BOM_INVALID_FG");
    if (bomRodAction(action) && !(Array.isArray(changes[bomRodAction(action)]?.upsert) && changes[bomRodAction(action)].upsert.length > 0)) fail("BOM_INVALID_ROD");
    if (bomGrSection(action) && !(Array.isArray(changes[bomGrSection(action)]?.upsert) && changes[bomGrSection(action)].upsert.length > 0)) fail("BOM_INVALID_GR");
    if (BOM_REQUEST_ACTIONS.includes(action) && !(Array.isArray(changes.orderRequests?.upsert) && changes.orderRequests.upsert.length === 1)) fail("BOM_INVALID_REQUEST");
  }
  // การแจ้งของฝ่ายขาย (ตรงกับ private.bom_save_order_request ของ 20261226010000 รอบ 2) · decideOrderRequest แถวเดียว {id, decision ack | continue | stop}
  // ลำดับตรวจ: รูปแถว (BOM_INVALID_REQUEST) → สิทธิ์ (กลุ่มวางแผนของใบ · BOM_FORBIDDEN) → แถวที่อ้าง → ชนรุ่น (BOM_STALE) → สถานะ (BOM_INVALID_TRANSITION) → กติกา
  // แจ้งแก้ใบ / ใบที่ยกเลิกทันที = ack เท่านั้น · ใบที่ยกเลิกกลางทาง = continue (ตั้งทางเลือกของใบ) หรือ stop (ใบต้องถูกยกเลิกในคำสั่งนี้ด้วยเหตุผลของฝ่ายขาย)
  const BOM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  // uuid ของแถวที่เซิร์ฟเวอร์เขียนเอง (การแจ้ง): crypto ของเบราว์เซอร์ / Node · ไม่มี = สุ่มรูปเดียวกัน
  const bomNewUuid = () => globalThis.crypto?.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
  function bomOrderRequestSave(next, rows, base, cur, nextVersion, actor, at, action, cancelled) {
    const bad = () => fail("BOM_INVALID_REQUEST");
    if (action !== "decideOrderRequest") bad();
    if (!Array.isArray(rows) || rows.length !== 1) bad();
    const row = rows[0];
    if (!row || typeof row !== "object" || Array.isArray(row)) bad();
    const str = (key, max, min) => {
      const value = row[key];
      if (value === undefined || value === null) { if (min > 0) bad(); return ""; }
      if (typeof value !== "string") bad();
      const out = value.trim();
      if (out.length < min || out.length > max) bad();
      return out;
    };
    const id = str("id", 40, 1).toLowerCase();
    if (!BOM_UUID.test(id)) bad();
    const decision = str("decision", 10, 1);
    if (!["ack", "continue", "stop"].includes(decision)) bad();
    if (!bomCanPlanOrders(actor)) fail("BOM_FORBIDDEN");
    next.orderRequests ??= [];
    const request = next.orderRequests.find((entry) => String(entry.id).toLowerCase() === id) ?? bad();
    const version = next.versions.orderRequests[request.id] ?? 0;
    if (version > base && version <= cur) fail("BOM_STALE");
    if (request.status !== "open") fail("BOM_INVALID_TRANSITION");
    const order = next.orders.find((entry) => entry.id === request.orderId);
    if ((request.kind === "change" && decision !== "ack") || (request.kind === "cancel" && (decision === "ack") === bomSalesCancelled(order))) bad();
    let changed = 0;
    if (decision === "continue") {
      if (order.salesCancelChoice || !["released", "in_progress", "completed"].includes(order.status)) fail("BOM_INVALID_TRANSITION");
      order.salesCancelChoice = "continue";
      next.versions.orders[order.id] = nextVersion;
      changed = 1;
    } else if (decision === "stop") {
      if (!cancelled.includes(order.id) || order.status !== "cancelled" || order.salesCancelChoice !== "stop" || order.cancelReason !== order.salesCancelReason) fail("BOM_INVALID_TRANSITION");
    }
    Object.assign(request, { status: "done", decision, decidedBy: actor.name, decidedAt: at });
    next.versions.orderRequests[request.id] = nextVersion;
    return changed;
  }
  // ฝ่ายวางแผนเปิดงานเพิ่มจากฝ่ายขายแก้ใบ (ตรงกับ private.bom_add_change_jobs ของ 20261227010000 ที่ต่อจาก 20261226010000)
  // ลำดับตรวจ: สิทธิ์ (กลุ่มวางแผนของใบสั่งผลิต · BOM_FORBIDDEN) → แถวใบ (BOM_INVALID_ORDER) → ชนรุ่น (BOM_STALE) → ไม่มีงานและ stockCounts เท่าเดิม (BOM_INVALID_PAYLOAD)
  // → สถานะใบ / ฝ่ายขายยกเลิกไว้ (BOM_INVALID_TRANSITION) → ไม่มีสินค้าที่จำนวนสั่ง > plannedItems (BOM_INVALID_TRANSITION) → ช่องอื่นของใบเท่าเดิม (BOM_INVALID_ORDER)
  // → stockCounts (เพิ่มได้อย่างเดียว · สินค้า: ≤ จำนวนสั่งและส่วนที่เพิ่ม ≤ จำนวนสั่ง − plannedItems · รหัส RB ของผลระเบิดใหม่ · อื่น ๆ BOM_INVALID_ORDER) → งาน → หยิบสต็อก
  // งาน: ใหม่ = รอคิว ยอดแผน > 0 ไม่มียอด / รายงาน / WO และยังไม่มีงานคู่ (แผนก, ชิ้นงาน) เดียวกันในใบ · เดิม = เพิ่มยอดแผนอย่างเดียว (qtyRequired ไม่ลด · ส่งค่าเดิม = เซิร์ฟเวอร์เพิ่มเท่ายอดแผนที่เพิ่ม · stockCounted ตามที่ส่ง) ช่องอื่นเท่าเดิม ไม่ลด · BOM_INVALID_JOB
  // งานเดิมที่ปิดแล้ว (done) หรือผูก WO ที่ไม่ใช่ planned = BOM_INVALID_TRANSITION · WO planned เพิ่มยอดตามงาน (bomRfFollow) · WO ใหม่เฉพาะงาน RB ที่คำสั่งนี้สร้าง (rfOps.onlyJobs)
  // สต็อก: สินค้าสำเร็จรูปจากใบต้นทางที่ปล่อยก่อนก่อน (BOM_FG_EXCEEDS) · ยางเส้นยาวจากสต็อกกลาง SR (BOM_ROD_EXCEEDS) · plannedItems = รายการปัจจุบัน
  const BOM_CHANGE_JOB_KEYS = ["dept", "itemCode", "name", "kind", "uom", "dueAt", "fgCodes", "status", "qtyDone", "qtyReject", "reports", "externalRef"];
  const BOM_CHANGE_ORDER_KEYS = ["customer", "country", "orderType", "orderedAt", "whDue", "due", "dueDefaults", "items", "note", "status"];
  function bomAddChangeJobs(next, changes, base, cur, nextVersion, actor, at, rfOps, meta = {}) {
    if (!bomCanPlanOrders(actor)) fail("BOM_FORBIDDEN");
    const row = changes.orders.upsert[0];
    if (!row || typeof row !== "object") fail("BOM_INVALID_ORDER");
    const order = next.orders.find((entry) => entry.id === String(row.id ?? "").trim().toUpperCase()) ?? fail("BOM_INVALID_ORDER");
    const changedLater = (list, id) => (next.versions[list][id] ?? 0) > base && (next.versions[list][id] ?? 0) <= cur;
    if (changedLater("orders", order.id)) fail("BOM_STALE");
    const jobRows = changes.jobs?.upsert ?? [];
    const oldCounts = order.stockCounts && typeof order.stockCounts === "object" ? order.stockCounts : {};
    const rawCounts = row.stockCounts === undefined || row.stockCounts === null ? {} : row.stockCounts;
    if (typeof rawCounts !== "object" || Array.isArray(rawCounts) || Object.values(rawCounts).some((value) => typeof value !== "number" || !Number.isFinite(value) || value < 0)) fail("BOM_INVALID_ORDER");
    const newCounts = rawCounts;
    if (!jobRows.length && bomCanon(newCounts) === bomCanon(oldCounts)) fail("BOM_INVALID_PAYLOAD");
    if (!["released", "in_progress"].includes(order.status) || bomSalesCancelled(order)) fail("BOM_INVALID_TRANSITION");
    const current = bomItemsQty(order.items);
    const plan = order.plannedItems && typeof order.plannedItems === "object" ? order.plannedItems : current;
    if (!Object.entries(current).some(([code, qty]) => qty > (Number(plan[code]) || 0) + 1e-9)) fail("BOM_INVALID_TRANSITION");
    if (BOM_CHANGE_ORDER_KEYS.some((key) => bomCanon(order[key] ?? null) !== bomCanon(row[key] ?? null)) || !Array.isArray(row.explosion) || !row.explosion.length) fail("BOM_INVALID_ORDER");
    const fgTake = {};
    const rodTake = {};
    for (const key of [...new Set([...Object.keys(oldCounts), ...Object.keys(newCounts)])].sort(bomCmp)) {
      if (bomCanon(oldCounts[key] ?? null) === bomCanon(newCounts[key] ?? null)) continue;
      const was = Number(oldCounts[key]) || 0;
      const now = newCounts[key] === undefined ? null : Number(newCounts[key]);
      if (now === null || !(now > was)) fail("BOM_INVALID_ORDER");
      const delta = bomFgRound(now - was);
      if (Object.hasOwn(current, key)) {
        if (now > current[key] + 1e-9 || delta > Math.max(0, current[key] - (Number(plan[key]) || 0)) + 1e-9) fail("BOM_INVALID_ORDER");
        fgTake[key] = delta;
      } else if (row.explosion.some((line) => line?.itemCode === key && line?.kind === "RB")) rodTake[key] = delta;
      else fail("BOM_INVALID_ORDER");
    }
    const raise = [];
    const newRb = [];
    const seen = new Set();
    for (const record of jobRows) {
      if (!record || typeof record !== "object" || !/^[A-Za-z0-9._-]{1,40}$/.test(String(record.id ?? "")) || seen.has(record.id)) fail("BOM_INVALID_JOB");
      seen.add(record.id);
      if (String(record.orderId ?? "").trim().toUpperCase() !== order.id) fail("BOM_INVALID_JOB");
      const prev = next.jobs.find((job) => job.id === record.id);
      const required = Number(record.qtyRequired);
      if (record.qtyRequired === undefined || record.qtyRequired === null || !Number.isFinite(required) || required < 0 || required > 1e9) fail("BOM_INVALID_JOB");
      if (!prev) {
        if (next.tombstones.some((grave) => grave.list === "jobs" && grave.code === record.id && grave.version > base && grave.version <= cur)) fail("BOM_STALE");
        if (!JOB_DEPTS.includes(record.dept) || !JOB_STATUSES.includes(record.status)) fail("BOM_INVALID_JOB");
        if (record.status !== "queued" || Number(record.qtyDone) > 0 || Number(record.qtyReject) > 0 || record.externalRef || (Array.isArray(record.reports) && record.reports.length) || !(Number(record.qtyPlanned) > 0)) fail("BOM_INVALID_JOB");
        if (next.jobs.some((job) => job.orderId === order.id && job.dept === record.dept && job.itemCode === record.itemCode)) fail("BOM_INVALID_JOB");
        next.tombstones = next.tombstones.filter((grave) => !(grave.list === "jobs" && grave.code === record.id));
        next.jobs.push(bomStamp("jobs", record, undefined, actor, at));
        next.versions.jobs[record.id] = nextVersion;
        if (record.dept === "RB") newRb.push(record.id);
        continue;
      }
      if (changedLater("jobs", prev.id)) fail("BOM_STALE");
      if (prev.orderId !== order.id || BOM_CHANGE_JOB_KEYS.some((key) => bomCanon(prev[key] ?? null) !== bomCanon(record[key] ?? null)) || required < Number(prev.qtyRequired)) fail("BOM_INVALID_JOB");
      if (!(Number(record.qtyPlanned) > Number(prev.qtyPlanned)) || Number(record.qtyPlanned) > 1e9) fail("BOM_INVALID_JOB");
      if (prev.status === "done") fail("BOM_INVALID_TRANSITION");
      if (prev.externalRef?.woId) {
        const wo = rfLoad().orders.find((entry) => entry.id === prev.externalRef.woId && entry.sourceJobId === prev.id);
        if (!wo || wo.status !== "planned") fail("BOM_INVALID_TRANSITION");
        // กิโลกรัมของ WO ตามยอดใหม่ต้องคำนวณได้และไม่เกินเพดานของคอลัมน์ ไม่งั้นไม่เพิ่ม (ตรงกับ private.bom_add_change_jobs: BOM_INVALID_TRANSITION)
        const qty = Math.max(0, Number(record.qtyPlanned) - Number(prev.qtyDone || 0));
        const kg = bomRbJobKg(next, prev, next.items.find((item) => item.code === prev.itemCode), qty);
        if (!(qty > 0) || !(kg > 0) || kg > 1e9 || kg / qty > 1e9) fail("BOM_INVALID_TRANSITION");
        raise.push(prev.id);
      }
      const stock = record.stockCounted === undefined || record.stockCounted === null ? null : Number(record.stockCounted);
      if (stock !== null && (!Number.isFinite(stock) || stock < 0 || stock > 1e9)) fail("BOM_INVALID_JOB");
      prev.qtyRequired = required === Number(prev.qtyRequired) ? bomFgRound(Number(prev.qtyRequired) + (Number(record.qtyPlanned) - Number(prev.qtyPlanned))) : required;
      prev.qtyPlanned = Number(record.qtyPlanned);
      prev.stockCounted = stock;
      next.versions.jobs[prev.id] = nextVersion;
    }
    // สต็อกที่ใช้กับส่วนที่เพิ่ม: สินค้าสำเร็จรูปจากใบต้นทางที่ปล่อยก่อนก่อน (ข้ามใบนี้) · ยางเส้นยาวจากสต็อกกลาง (bomReleaseRodStock)
    let fgMoves = 0;
    for (const code of Object.keys(fgTake).sort(bomCmp)) {
      const sources = next.orders.filter((other) => other.id !== order.id).map((other) => ({ order: other, free: bomFgFree(next.fgMoves, other, code) })).filter((entry) => entry.free > 1e-9)
        .sort((x, y) => (Number(x.order.releasedAt) || 0) - (Number(y.order.releasedAt) || 0) || bomCmp(x.order.id, y.order.id));
      if (sources.reduce((total, entry) => total + entry.free, 0) + 1e-9 < fgTake[code]) fail("BOM_FG_EXCEEDS");
      let left = fgTake[code];
      for (const source of sources) {
        if (left <= 1e-9) break;
        const qty = bomFgRound(Math.min(source.free, left));
        const id = bomMoveId(next.fgMoves);
        next.fgMoves.push({ id, orderId: order.id, fgCode: code, kind: "transfer", qty, note: "", at, by: actor.name, fromOrderId: source.order.id });
        next.versions.fgMoves[id] = nextVersion;
        fgMoves += 1;
        left = bomFgRound(left - qty);
      }
    }
    const rodMoves = bomReleaseRodStock(next, { id: order.id, stockCounts: rodTake, explosion: row.explosion }, nextVersion, actor, at);
    if (fgMoves) meta.fgStockMoves = (meta.fgStockMoves ?? 0) + fgMoves;
    if (rodMoves) meta.rodMoves = (meta.rodMoves ?? 0) + rodMoves;
    order.explosion = clone(row.explosion);
    order.explodedAt = at;
    if (bomCanon(newCounts) !== bomCanon(oldCounts)) { order.stockCounts = clone(newCounts); order.stockCountedAt = at; order.stockCountedBy = actor.name; }
    order.plannedItems = current;
    next.versions.orders[order.id] = nextVersion;
    rfOps.release = [order.id];
    rfOps.onlyJobs = newRb;
    rfOps.raise = raise;
    rfOps.label = "bom:addJobsForChanges";
    return next;
  }
  function bomApply(current, changes, base, actor, at, rfOps = { release: [], cancel: [] }, action = "", meta = {}) {
    if (action === "addJobsForChanges") return bomAddChangeJobs(clone(current), changes, base, current.version, current.version + 1, actor, at, rfOps, meta);
    const next = clone(current);
    const nextVersion = current.version + 1;
    // แถวงานของซื้อที่ issueOrderParts ส่งมาตรวจโดย bomIssueParts ด้านล่าง
    // ระเบียนที่คำสั่งนี้แก้เอง (เวอร์ชัน nextVersion) ไม่นับว่าเป็นของผู้อื่น
    const mine = new Set();
    const changedByOthers = (list, id) => (next.versions[list][id] ?? 0) > base && !mine.has(`${list}|${id}`);
    const stamp = (list, id) => { next.versions[list][id] = nextVersion; mine.add(`${list}|${id}`); };
    const released = []; // ใบที่ปล่อยผลิตในคำสั่งนี้ (งานใหม่เกิดได้เฉพาะใบเหล่านี้ และต้องมีงานอย่างน้อยหนึ่งงาน)
    const cancelledOrders = []; // ใบที่ยกเลิกในคำสั่งนี้ (ฝ่ายวางแผนเลือกหยุด / ยกเลิกตรง · ฝ่ายขายยกเลิกทันที)
    const notices = []; // การแจ้งที่ตัวเขียนใบเขียนในคำสั่งนี้ (ไม่ถูกปิดเองตอนใบถูกยกเลิกในคำสั่งเดียวกัน)
    // การแจ้งฝ่ายวางแผนของฝ่ายขาย (ตัวเขียนใบของ bom_save_orders เขียนเอง · id ของเซิร์ฟเวอร์)
    const notice = (orderId, kind, reason) => {
      next.orderRequests ??= [];
      const id = bomNewUuid();
      next.orderRequests.push({ id, orderId, kind, reason, status: "open", decision: null, requestedBy: actor.name, requestedById: actor.id, requestedAt: at, decidedBy: null, decidedAt: null });
      next.versions.orderRequests[id] = nextVersion;
      notices.push(id);
    };
    // ใบที่ "เริ่มงานแล้ว" (private.bom_order_locked) · ส่งมอบสุทธิของรหัส
    const delivered = (orderId, code) => bomFgFigures(next.fgMoves, orderId, code).delivered;
    const locked = (orderId) => bomOrderLockedOf(next, orderId);
    const startedJobs = [];
    const jobsOf = (orderId) => next.jobs.filter((job) => job.orderId === orderId);
    // ลบงานทั้งหมดของใบ (ยกเลิก / เปิดกลับมาแก้) พร้อมหลุมฝังศพ เหมือนที่ฐานข้อมูลทำเอง
    const dropJobs = (orderId) => {
      for (const job of jobsOf(orderId)) {
        next.jobs = next.jobs.filter((row) => row !== job);
        delete next.versions.jobs[job.id];
        next.tombstones = next.tombstones.filter((row) => !(row.list === "jobs" && row.code === job.id));
        next.tombstones.push({ list: "jobs", base: null, code: job.id, version: nextVersion });
      }
    };
    // ใบที่ฝ่ายขายยกเลิกกลางทางรอตัดสิน: ไม่รับงานใหม่ (จ่ายยางเส้นยาว · เบิกของซื้อ · GR ขอเบิก) · ใบที่ฝ่ายขายยกเลิก: ส่งมอบไม่ได้ (ตรวจก่อนตัวเขียนทุกตัว เหมือน SQL ที่ตรวจก่อนตัวเขียนงาน / ของสำเร็จรูป / คลังแท่งยาว / GR · สี่ action นี้ไม่มีแถวใบ)
    const pendingOrder = (pi) => next.orders.find((row) => row.id === String(pi ?? "").trim().toUpperCase() && bomSalesCancelled(row) && !row.salesCancelChoice && ["released", "in_progress"].includes(row.status));
    const rowsOf = (list) => (Array.isArray(changes[list]?.upsert) ? changes[list].upsert : []);
    if ((action === "issueRods" && rowsOf("rodMoves").some((row) => pendingOrder(row?.forOrderId)))
      || (action === "issueOrderParts" && rowsOf("jobs").some((row) => pendingOrder(row?.orderId)))
      || (action === "requestRods" && rowsOf("rodRequests").some((row) => pendingOrder(next.jobs.find((job) => job.id === row?.jobId)?.orderId)))) fail("BOM_INVALID_TRANSITION");
    if (action === "deliverFg" && rowsOf("fgMoves").some((row) => bomSalesCancelled(next.orders.find((order) => order.id === String(row?.orderId ?? "").trim().toUpperCase())))) fail("BOM_INVALID_TRANSITION");
    for (const list of BOM_LISTS) {
      const entry = changes[list];
      if (entry === undefined || list === "stock" || list === "stockMoves" || list === "fgMoves" || list === "rodLots" || list === "rodMoves" || BOM_GR_LISTS.includes(list) || list === "orderRequests") continue; // สต็อกของซื้อ สำเร็จรูป คลังยางเส้นยาว และ GR เขียนโดยตัวเขียนเฉพาะด้านล่าง
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) fail("BOM_INVALID_CHANGES");
      const idOf = BOM_ID[list];
      // started / locked / plannedItems ของแถวใบที่ client ส่งกลับมาเป็นของเซิร์ฟเวอร์ (bom_records คำนวณตอนอ่าน) ถูกเมินก่อนตรวจทุกอย่าง
      for (const sent of entry.upsert ?? []) {
        const record = list === "orders" && sent && typeof sent === "object" && !Array.isArray(sent) ? bomWithout(sent, ["started", "locked", "plannedItems"]) : sent;
        const keyField = list === "boms" || list === "routings" || list === "orders" || list === "jobs" ? "id" : list === "customers" ? "name" : "code";
        const hasKey = list === "colorSets" || list === "packages" ? record?.base && record?.code : record?.[keyField] && String(record[keyField]).trim();
        if (!record || typeof record !== "object" || !hasKey) fail("BOM_INVALID_RECORD");
        // หน่วยความยาวของยางเส้นยาว (private.bom_save_items 20270301010000): rubber.lengthUnit = mm | cm | m · อื่น (ไม่ใช่ข้อความ ตัวใหญ่ ว่าง) = BOM_INVALID_RUBBER · null = ไม่ระบุ
        if (list === "items" && record.rubber && typeof record.rubber === "object" && record.rubber.lengthUnit !== undefined && record.rubber.lengthUnit !== null && !["mm", "cm", "m"].includes(record.rubber.lengthUnit)) fail("BOM_INVALID_RUBBER");
        const id = idOf(record);
        const index = next[list].findIndex((row) => idOf(row) === id);
        const prev = index === -1 ? null : next[list][index];
        // ใบที่ตรงกับแถวล่าสุด หรือมีแค่ released → in_progress ที่มากับงานของใบนี้: ไม่เขียนและไม่ตรวจชน (ตรงกับ bom_save_orders)
        if (list === "orders" && prev && bomOrderPassThrough(prev, record, changes.jobs?.upsert ?? [])) continue;
        // ชนก่อนสิทธิ์เสมอ (ใบสั่งผลิต/งาน): ระเบียนถูกผู้อื่นแก้ หรืองานถูกลบหลัง base = ฝั่ง client ถือสำเนาเก่า ต้องได้ BOM_STALE ไม่ใช่ BOM_FORBIDDEN
        if ((list === "orders" || list === "jobs") && (prev
          ? changedByOthers(list, id)
          : next.tombstones.some((row) => row.list === list && graveKey(row) === id && row.version > base && row.version <= current.version))) fail("BOM_STALE");
        if (bomCheckRecord(list, prev, record, actor, action) === "part") {
          // issueOrderParts: ช่องอื่นของงานต้องไม่เปลี่ยน และใบต้องอยู่ในสถานะผลิต แล้วข้ามไป (bom_issue_parts ตั้งยอดเบิกสะสม/สถานะของงาน หักสต็อก เขียนประวัติเอง)
          const workKeys = ["status", "qtyDone", "qtyReject", "reports", "doneAt"];
          if (bomCanon(bomWithout(prev, workKeys)) !== bomCanon(bomWithout(record, workKeys))) fail("BOM_INVALID_JOB");
          const owner = next.orders.find((row) => row.id === prev.orderId);
          if (!owner || !["released", "in_progress"].includes(owner.status)) fail("BOM_INVALID_TRANSITION");
          continue;
        }
        // สูตรยางผูกกับสูตร PHR ของ RubberFlow ได้เฉพาะรหัสสูตรที่มีอยู่ในฐานข้อมูล RubberFlow (revision ใดก็ได้ · ตรงกับ bom_save_compounds)
        if (list === "compounds" && record.recipeId !== undefined && record.recipeId !== null && !rfLoad().recipes.some((row) => row.id === record.recipeId)) fail("BOM_INVALID_COMPOUND");
        const releasedBefore = released.length;
        if (list === "orders") bomOrderTransition(prev, record, { actor, cancelled: cancelledOrders, notice, locked, delivered, jobRows: changes.jobs?.upsert ?? [], jobsOf, dropJobs, released, rfCancel: rfOps.cancel, returnFgStock: (orderId) => { meta.fgStockMoves = (meta.fgStockMoves ?? 0) + bomReturnFgStock(next, orderId, nextVersion, actor, at); }, returnRodStock: (orderId) => { meta.rodMoves = (meta.rodMoves ?? 0) + bomReturnRodStock(next, orderId, nextVersion, actor, at); }, rodIssued: (orderId) => bomRodIssued(next, orderId) });
        if (list === "jobs") bomJobRules(prev, record, actor, next, released, action, rfOps.cancel);
        if (index === -1) {
          if (list === "colorSets" || list === "packages" || list === "jobs") {
            // ผู้อื่นลบหลัง base = ชน · สร้างกุญแจเดิมใหม่ = ลบหลุมฝังศพ
            const grave = next.tombstones.findIndex((row) => row.list === list && graveKey(row) === id);
            if (grave !== -1) {
              if (next.tombstones[grave].version > base) fail("BOM_STALE");
              next.tombstones.splice(grave, 1);
            }
          }
          // BOM และ routing ใหม่ของชิ้นที่ผู้อื่นเพิ่ง/แก้ revision ไว้หลัง base = ชน (ผู้บันทึกคนที่สองของ revision เดียวกัน)
          if ((list === "boms" || list === "routings") && next[list].some((row) => row.itemCode === record.itemCode && changedByOthers(list, idOf(row)))) fail("BOM_STALE");
          next[list].push(bomStamp(list, record, undefined, actor, at));
        } else {
          if (changedByOthers(list, id)) fail("BOM_STALE");
          // BOM และ routing ที่บันทึกแล้วแก้ไม่ได้ (BOM_REVISION_IMMUTABLE) นอกจากถูกแทนที่ (approved → superseded) · BOM แก้แผนกเจ้าของได้และต่อท้าย changeLog ได้ (ตรงกับ app_bom_save_master)
          if (list === "boms" || list === "routings") {
            const old = next[list][index];
            const owned = { status: 0, supersededAt: 0, createdAt: 0, createdBy: 0, approvedAt: 0, approvedBy: 0, ...(list === "boms" ? { ownerDept: 0, changeLog: 0 } : {}) }; // ฟิลด์ที่ฐานข้อมูลเป็นเจ้าของหรือเปลี่ยนได้ ไม่นับเป็นการแก้เนื้อหา
            // บรรทัด / หมายเหตุของ BOM แก้ในฉบับเดิมได้ตามกติกาของ bomEditInPlace (20261129010000) จึงแยกตรวจข้างล่าง
            const content = list === "boms" ? { lines: 0, note: 0 } : {};
            const same = bomCanon({ ...old, ...owned, ...content }) === bomCanon({ ...record, ...owned, ...content });
            const logOf = (row) => (Array.isArray(row.changeLog) ? row.changeLog : []);
            const logKept = list !== "boms" || (logOf(record).length >= logOf(old).length && logOf(old).every((item, position) => bomCanon(item) === bomCanon(logOf(record)[position])));
            if (!same || !logKept || (old.status !== record.status && !(old.status === "approved" && record.status === "superseded"))) fail("BOM_REVISION_IMMUTABLE");
            const contentChanged = list === "boms" && (bomCanon(old.lines ?? null) !== bomCanon(record.lines ?? null) || String(old.note ?? "") !== String(record.note ?? ""));
            if (contentChanged && !(bomEditInPlace(next, old, record, actor, at) && logOf(record).length > logOf(old).length)) fail("BOM_REVISION_IMMUTABLE");
          }
          next[list][index] = bomStamp(list, record, next[list][index], actor, at);
        }
        if (list === "jobs" && record.status !== "queued") startedJobs.push(record);
        stamp(list, id);
        // ปล่อยผลิต: หักสต็อกสินค้าสำเร็จรูปของใบนี้ทันทีตามลำดับแถว ก่อนตรวจงานทุกแถว (ตรงกับ bom_save_orders ที่รันก่อน bom_save_jobs)
        // ใบที่ปล่อยก่อนในคำสั่งเดียวกันหยิบก่อน · ใบที่ได้ครบทุกสินค้าเป็น completed ในคำสั่งนี้
        if (list === "orders" && released.length > releasedBefore) {
          const releasedOrder = next.orders.find((row) => idOf(row) === id);
          releasedOrder.plannedItems = bomItemsQty(releasedOrder.items); // จำนวนสินค้าที่เปิดงานไว้แล้ว (bom_save_orders 20261227010000 · รวมใบที่ได้ครบจากสต็อก)
          const stock = bomReleaseFgStock(next, next.orders.find((row) => idOf(row) === id), nextVersion, actor, at);
          if (stock.moves) meta.fgStockMoves = (meta.fgStockMoves ?? 0) + stock.moves;
          // เส้นยางที่ตั้งใช้จากคลังแท่งยาว (SR): หักจากสต็อกกลางในคำสั่งเดียวกัน ต่อจากสต็อกสินค้าสำเร็จรูป (20261202010000)
          const rods = bomReleaseRodStock(next, next.orders.find((row) => idOf(row) === id), nextVersion, actor, at);
          if (rods) meta.rodMoves = (meta.rodMoves ?? 0) + rods;
        }
      }
      for (const target of entry.delete ?? []) {
        if (!BOM_DELETABLE.includes(list)) fail("BOM_INVALID_CHANGES");
        if (!bomIsPlanner(actor)) fail("BOM_FORBIDDEN");
        const id = targetKey(list, target);
        const index = next[list].findIndex((row) => idOf(row) === id);
        if (index === -1) {
          const grave = next.tombstones.find((row) => row.list === list && graveKey(row) === id);
          if (list === "jobs" && grave?.version === nextVersion) continue; // ถูกลบในคำสั่งเดียวกัน (ยกเลิก / เปิดใบกลับมาแก้) ข้าม
          fail(grave && grave.version > base ? "BOM_STALE" : "BOM_NOT_FOUND");
        }
        if (changedByOthers(list, id)) fail("BOM_STALE");
        if (list === "jobs" && bomJobStarted(next[list][index])) fail("BOM_INVALID_TRANSITION"); // งานที่เริ่มแล้วลบตรงๆ ไม่ได้
        next[list].splice(index, 1);
        delete next.versions[list][id];
        next.tombstones = next.tombstones.filter((row) => !(row.list === list && graveKey(row) === id));
        next.tombstones.push(list === "jobs" ? { list, base: null, code: id, version: nextVersion } : { list, base: target.base, code: target.code, version: nextVersion });
      }
    }
    meta.notices = notices.length;
    // ตัดสินการแจ้ง (private.bom_save_order_request) หลังตัวเขียนใบ: หยุดเห็นใบที่เพิ่งยกเลิกในคำสั่งนี้ · ผลิตต่อนับ orders
    if (BOM_REQUEST_ACTIONS.includes(action)) meta.requestOrders = bomOrderRequestSave(next, changes.orderRequests?.upsert ?? [], base, current.version, nextVersion, actor, at, action, cancelledOrders);
    // ใบที่ยกเลิกในคำสั่งนี้: การแจ้งอื่นของใบที่ยังเปิดปิดเอง (decision ack · แจ้งยกเลิกของใบที่เลือกหยุด = stop) ยกเว้นที่เพิ่งเขียนในคำสั่งนี้ · นับเป็น orderRequests
    for (const request of next.orderRequests ?? []) {
      if (request.status !== "open" || !cancelledOrders.includes(request.orderId) || notices.includes(request.id)) continue;
      const order = next.orders.find((row) => row.id === request.orderId);
      Object.assign(request, { status: "done", decision: request.kind === "cancel" && order?.salesCancelChoice === "stop" ? "stop" : "ack", decidedBy: actor.name, decidedAt: at });
      next.versions.orderRequests[request.id] = nextVersion;
      meta.requestsClosed = (meta.requestsClosed ?? 0) + 1;
    }
    // สต็อกของซื้อ: นับ (countPartStock) และเบิกจ่ายรายใบ (issueOrderParts) ในธุรกรรมเดียวกับงาน
    bomSaveStock(next, changes.stock?.upsert ?? [], base, current.version, nextVersion, actor, at);
    // ส่งทุกแถวของ jobs.upsert (เหมือน SQL): แถวที่ไม่ใช่งานของซื้อของใบเดียวกัน = BOM_INVALID_JOB
    if (action === "issueOrderParts") meta.issued = bomIssueParts(next, changes.jobs?.upsert ?? [], base, current.version, nextVersion, actor, at);
    if (bomFgKind(action)) meta.fg = action === "reverseFg" ? bomFgReverse(next, changes.fgMoves?.upsert ?? [], nextVersion, actor, at) : bomFgMoves(next, changes.fgMoves?.upsert ?? [], nextVersion, actor, at, action);
    if (BOM_RETURN_ACTIONS.includes(action)) meta.returned = bomReturnParts(next, changes.partReturns?.upsert ?? [], base, current.version, nextVersion, actor, at);
    if (bomRodAction(action) === "rodLots") meta.rod = bomRodLots(next, changes.rodLots?.upsert ?? [], nextVersion, actor, at, action);
    if (bomRodAction(action) === "rodMoves") meta.rod = bomRodMoves(next, changes.rodMoves?.upsert ?? [], nextVersion, actor, at, action);
    // แปรรูปยาง GR (private.bom_gr_save): ยอดของงาน / สถานะใบที่เปลี่ยนนับเป็น jobs / orders ของบันทึกการใช้งาน
    if (bomGrSection(action)) meta.gr = bomGrSave(next, changes[bomGrSection(action)]?.upsert ?? [], base, current.version, nextVersion, actor, at, action);
    // ใบที่ปิด (completed · 20261227010000): การแจ้งแก้ใบที่ยังเปิดปิดเอง (decision ack · ผู้ตัดสิน = ระบบ: decided_by null ซึ่ง app_bom_master ส่งเป็น decidedBy "") ยกเว้นที่เพิ่งเขียนในคำสั่งนี้ · นับเป็น orderRequests
    // ตรวจครั้งเดียวหลังตัวเขียนทั้งหมด · การแจ้งยกเลิกกลางทางที่รอตัดสินของใบที่ปิดแล้วไม่ถูกปิดเอง (ฝ่ายวางแผนยังเลือกผลิตต่อได้)
    for (const request of next.orderRequests ?? []) {
      if (request.status !== "open" || request.kind !== "change" || notices.includes(request.id)) continue;
      if (next.orders.find((row) => row.id === request.orderId)?.status !== "completed") continue;
      Object.assign(request, { status: "done", decision: "ack", decidedBy: "", decidedAt: at });
      next.versions.orderRequests[request.id] = nextVersion;
      meta.requestsClosed = (meta.requestsClosed ?? 0) + 1;
    }
    // ใบที่ปล่อยผลิตในคำสั่งนี้ (ตรงกับ app_bom_save_master ของ 20261124010000): ยังไม่ completed ต้องมีงาน (ปล่อยผลิตโดยไม่มีงานเลยไม่ได้)
    // completed (ได้ครบทุกสินค้าจากสต็อกตอนปล่อย ด้านบน) ต้องไม่มีงาน เพราะงานของใบที่ปิดแล้วทำต่อไม่ได้
    for (const orderId of released) {
      const completed = next.orders.find((row) => row.id === orderId)?.status === "completed";
      if (completed === next.jobs.some((job) => job.orderId === orderId)) fail("BOM_INVALID_TRANSITION");
    }
    rfOps.release = [...released];
    // งานเริ่ม (ออกจากรอคิว) ทำให้ใบที่ปล่อยผลิตแล้วเปลี่ยนเป็นกำลังผลิตเองในคำสั่งเดียวกัน (ผู้รายงานไม่ใช่ฝ่ายวางแผนก็ไม่ต้องส่งการแก้ใบ)
    for (const job of startedJobs) {
      const order = next.orders.find((row) => row.id === job.orderId);
      if (order && order.status === "released") { order.status = "in_progress"; stamp("orders", order.id); }
    }
    const R = globalThis.MNP_BOM_RULES;
    const itemOf = (code) => next.items.find((row) => row.code === code);
    for (const item of next.items) if (R && !Object.hasOwn(R.KINDS, item.kind)) fail("BOM_INVALID_ITEM_KIND");
    for (const bom of next.boms) {
      const parent = itemOf(bom.itemCode) ?? fail("BOM_INVALID_BOM_ITEM");
      if (!["approved", "superseded"].includes(bom.status)) fail("BOM_INVALID_BOM_STATUS");
      if (bom.status === "approved" && next.boms.some((row) => row !== bom && row.itemCode === bom.itemCode && row.status === "approved")) fail("BOM_INVALID_BOM_STATUS");
      if (!Array.isArray(bom.lines) || !bom.lines.length) fail("BOM_INVALID_BOM_LINE");
      for (const line of bom.lines) {
        const child = itemOf(line.childCode) ?? fail("BOM_INVALID_BOM_LINE");
        if (!(Number(line.qty) > 0)) fail("BOM_INVALID_BOM_LINE");
        if (R && R.childKindError(parent.kind, child.kind)) fail("BOM_INVALID_BOM_LINE");
      }
    }
    // วงจร: เดินจาก BOM ที่อนุมัติลงไปตามลูก ห้ามเจอพ่อเดิมในเส้นทาง (ตรงกับการตรวจ BOM_CYCLE ของฐานข้อมูล)
    const kids = new Map(next.boms.filter((bom) => bom.status === "approved").map((bom) => [bom.itemCode, bom.lines.map((line) => line.childCode)]));
    const state = new Map();
    const walk = (code) => {
      state.set(code, 1);
      for (const child of kids.get(code) ?? []) {
        if (state.get(child) === 1) fail("BOM_CYCLE");
        if (!state.has(child)) walk(child);
      }
      state.set(code, 2);
    };
    for (const code of kids.keys()) if (!state.has(code)) walk(code);
    for (const routing of next.routings) {
      if (!itemOf(routing.itemCode)) fail("BOM_INVALID_ROUTING");
      if (routing.status === "approved" && next.routings.some((row) => row !== routing && row.itemCode === routing.itemCode && row.status === "approved")) fail("BOM_INVALID_ROUTING");
    }
    for (const job of next.jobs) if (!next.orders.some((order) => order.id === job.orderId)) fail("BOM_INVALID_JOB");
    return next;
  }
  // ---- ราคาวัตถุดิบ (เคมี + ของซื้อ) และต้นทุนการผลิต (#/st?tab=stock · #/cost): app_rf_prices / app_rf_price_save / app_rf_cost_data ----
  // สิทธิ์ตรงกับฐานข้อมูล (ปฏิเสธ RF_FORBIDDEN): เห็นต้นทุนและราคา = ผู้จัดการทั่วไป / ผู้จัดการโรงงาน / admin / แผนก PP · เห็นราคาอย่างเดียว = แผนก ST (ทุกตำแหน่ง) · บันทึกราคา = แผนก ST / admin
  // ราคาเป็นแถวที่เพิ่มอย่างเดียว (ประวัติ แก้/ลบไม่ได้) เก็บใน storage ข้างข้อมูล RubberFlow · ว่างอยู่ = ใส่ราคาสาธิตให้วัตถุดิบสาธิต (ยกเว้น DM-CH-05 และ DM-FIL-C ไว้ให้เห็นสถานะ "ยังไม่มีราคา") · ZNO มีสองแถวให้เห็นประวัติ
  // ทุกแถวมีร้าน (ชื่อสมมติ COST_DEMO_SUPPLIERS) · ZNO / S-80 และของซื้อชิ้นแรก (เรียงตามรหัส) มีราคาจากสองร้าน · ชุดที่เก็บไว้ก่อนมีร้าน = ร้านว่าง
  // ข้อมูลสูตร / ใบเบิก / ล็อตผสมอ่านจากข้อมูล RubberFlow ของ mock (rfLoad) · ยังว่างอยู่ (ยังไม่ได้นำเข้า) = ใช้ชุดสาธิตของ RubberFlow (MNP_RUBBERFLOW_SEED) ถ้าหน้ามีไฟล์นั้น
  const COST_KEY = sandbox ? "mnp-harness-rf-prices" : "mnp-harness-rf-prices-real";
  const costSeeCost = (actor) => ["general_manager", "factory_manager", "admin"].includes(actor.role) || actor.dept === "PP";
  const costSeePrices = (actor) => costSeeCost(actor) || actor.dept === "ST";
  const costWrite = (actor) => actor.dept === "ST" || actor.role === "admin";
  const COST_DEMO_PRICES = [
    ["DM-RUB-A", 60], ["DM-RUB-B", 44.5], ["DM-FIL-A", 28], ["DM-FIL-B", 33.25], ["DM-PLS-A", 71], ["DM-OIL-A", 52.5],
    ["DM-CH-01", 290], ["DM-CH-02", 155], ["DM-CH-03", 85], ["DM-CH-04", 420], ["DM-CH-06", 110], ["DM-CH-07", 35.5], ["DM-CH-08", 64], ["DM-CH-09", 190], ["DM-CH-10", 720], ["DM-CH-11", 960], ["DM-CH-12", 1480], ["DM-CH-13", 2100],
    ["EPDM-55", 112], ["NBR-33", 98], ["NR-SVR10", 62], ["CB-N550", 41], ["CB-N330", 44], ["CACO3", 6.5], ["OIL-PAR", 38], ["ZNO", 68.5], ["STA", 52], ["S-80", 145], ["CBS", 210], ["TMTD", 230], ["AO-6PPD", 185],
  ];
  const COST_UNPRICED = ["DM-CH-05", "DM-FIL-C"];
  // ร้าน / ผู้ขายของราคาสาธิต (ชื่อสมมติ)
  const COST_DEMO_SUPPLIERS = ["ร้านสาธิต ก", "ร้านสาธิต ข"];
  // หมวดสาธิตของของซื้อ (ของซื้อของชุดสาธิต modules/bom-seed.js · ชื่อหมวดสมมติ)
  const COST_DEMO_CATEGORIES = [["P-BOX-01", "บรรจุภัณฑ์"], ["P-BAG-01", "บรรจุภัณฑ์"], ["P-STK-01", "บรรจุภัณฑ์"], ["P-FAB-BL", "ผ้าและซิป"], ["P-ZIP-05", "ผ้าและซิป"]];
  const costBangkokDay = (ms) => { const date = new Date(ms + 7 * 3600000); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`; };
  let costPrices = null;
  function costLoad() {
    if (!costPrices) {
      try { costPrices = JSON.parse(storage?.getItem?.(COST_KEY) ?? "null"); } catch { costPrices = null; }
      if (!costPrices || !Array.isArray(costPrices.rows)) {
        const by = "วิชัย คลังวัตถุดิบ";
        const rows = COST_DEMO_PRICES.map(([materialCode, unitPrice], index) => ({ id: `price-${index + 1}`, kind: "chem", materialCode, unitPrice, effectiveFrom: costBangkokDay(startedAt - 30 * DAY), note: "ราคาตั้งต้นของข้อมูลสาธิต", supplier: COST_DEMO_SUPPLIERS[0], createdAt: startedAt - 30 * DAY + index, createdBy: by }));
        const next = rows.length;
        // ZNO และ S-80 มีราคาจากสองร้าน (ให้เห็นรายการ "ราคาล่าสุดของแต่ละร้าน" ใน dialog ราคา)
        rows.push({ id: `price-${next + 1}`, kind: "chem", materialCode: "ZNO", unitPrice: 62, effectiveFrom: costBangkokDay(startedAt - 120 * DAY), note: "ราคาเดิมก่อนปรับ", supplier: COST_DEMO_SUPPLIERS[1], createdAt: startedAt - 120 * DAY, createdBy: by });
        rows.push({ id: `price-${next + 2}`, kind: "chem", materialCode: "S-80", unitPrice: 150, effectiveFrom: costBangkokDay(startedAt + 10 * DAY), note: "ราคาใหม่ตามใบเสนอราคา มีผลล่วงหน้า", supplier: COST_DEMO_SUPPLIERS[1], createdAt: startedAt - 2 * DAY, createdBy: by });
        costPrices = { rows };
      }
      // ข้อมูลเก่า (ก่อนมีราคาของซื้อ): pricePerKg → unitPrice และทุกแถวเป็นเคมี · ก่อนมีร้าน: supplier ว่าง
      for (const row of costPrices.rows) {
        if (row.unitPrice === undefined && row.pricePerKg !== undefined) { row.unitPrice = row.pricePerKg; delete row.pricePerKg; }
        if (row.kind !== "part") row.kind = "chem";
        if (typeof row.supplier !== "string") row.supplier = "";
      }
    }
    // ราคาสาธิตของของซื้อ (ชิ้นงาน BOM ชนิด PURCHASED): ใส่ครั้งเดียวเมื่อ BOM ของ mock มีของซื้อแล้ว · เว้นทุกชิ้นที่สามไว้ไม่มีราคา (ให้ลองตั้งราคา)
    if (!costPrices.partsSeeded) {
      const parts = (bomLoad().items ?? []).filter((item) => item.kind === "PURCHASED").map((item) => item.code).sort();
      if (parts.length) {
        const DEMO_PART_PRICES = [4.5, 12, 0.85, 36.5];
        const by = "วิชัย คลังวัตถุดิบ";
        // ?bomdemo=1 (ต้นทุนเฟส 4): เว้นราคาไว้ตัวเดียว (เม็ดพลาสติกของแกนตอปิโด) ให้ฮูล่า DEMO-HL-24(B)-A คิดต้นทุนรวมได้ครบ · BOM อื่นเว้นทุกชิ้นที่สามเหมือนเดิม
        const unpriced = (materialCode, index) => (bomSeeded ? materialCode === "P-PEL-BK" : index % 3 === 2);
        parts.forEach((materialCode, index) => {
          if (unpriced(materialCode, index)) return;
          const unitPrice = DEMO_PART_PRICES[index % DEMO_PART_PRICES.length];
          // ชิ้นแรกมีราคาจากร้านที่สองด้วย (ถูกกว่า แต่วันมีผลเก่ากว่า จึงไม่ใช่ราคาที่ใช้) ให้เห็นการเทียบร้าน
          if (index === 0) costPrices.rows.push({ id: `price-${costPrices.rows.length + 1}`, kind: "part", materialCode, unitPrice: Math.round(unitPrice * 0.9 * 100) / 100, effectiveFrom: costBangkokDay(startedAt - 60 * DAY), note: "ราคาจากร้านที่สอง", supplier: COST_DEMO_SUPPLIERS[1], createdAt: startedAt - 60 * DAY + 500, createdBy: by });
          costPrices.rows.push({ id: `price-${costPrices.rows.length + 1}`, kind: "part", materialCode, unitPrice, effectiveFrom: costBangkokDay(startedAt - 30 * DAY), note: "ราคาตั้งต้นของข้อมูลสาธิต", supplier: COST_DEMO_SUPPLIERS[0], createdAt: startedAt - 30 * DAY + 500 + index, createdBy: by });
        });
        costPrices.partsSeeded = true;
        costPersist();
      }
    }
    // หมวดของซื้อ (เฟส 3 · app_rf_part_categories): แถวเพิ่มอย่างเดียว เก็บคู่กับราคา · หมวดสาธิตสองหมวด (ชื่อสมมติ) ใส่ครั้งเดียวให้ของซื้อสาธิตที่มีอยู่ใน BOM ของ mock · ชิ้นอื่นอยู่ใต้ "ของซื้อ"
    if (!Array.isArray(costPrices.categories)) costPrices.categories = [];
    if (!costPrices.categoriesSeeded) {
      const parts = new Set((bomLoad().items ?? []).filter((item) => item.kind === "PURCHASED").map((item) => item.code));
      if (parts.size) {
        const by = "วิชัย คลังวัตถุดิบ";
        COST_DEMO_CATEGORIES.filter(([itemCode]) => parts.has(itemCode)).forEach(([itemCode, category], index) => {
          costPrices.categories.push({ id: `cat-${costPrices.categories.length + 1}`, itemCode, category, createdAt: startedAt - 30 * DAY + 900 + index, createdBy: by });
        });
        costPrices.categoriesSeeded = true;
        costPersist();
      }
    }
    return costPrices;
  }
  function costPersist() {
    try { storage?.setItem?.(COST_KEY, JSON.stringify(costPrices)); } catch { warnOnce("cost-storage", "[pilot harness] เก็บราคาเคมีลง storage ไม่ได้ ข้อมูลอยู่ในหน่วยความจำของหน้านี้เท่านั้น"); }
  }
  const costPricesOut = (actor) => ({ canWrite: costWrite(actor), prices: clone(costLoad().rows).sort((a, b) => a.createdAt - b.createdAt) });
  // หมวดล่าสุดของแต่ละรหัส (หมวดว่าง = ล้าง ไม่ส่ง) เรียงตามรหัส · เหมือน private.rf_part_category_out
  const costCategoriesOut = (actor) => {
    const latest = new Map();
    for (const row of [...costLoad().categories].sort((a, b) => a.createdAt - b.createdAt)) latest.set(row.itemCode, row.category);
    const categories = [...latest].filter(([, category]) => category !== "").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([itemCode, category]) => ({ itemCode, category }));
    return { categories, canWrite: costWrite(actor) };
  };
  // ข้อมูล RubberFlow สำหรับต้นทุน: ของ mock ก่อน ไม่มี = ชุดสาธิตของ RubberFlow (ถ้ามี)
  let costSeed = null;
  function costRfData() {
    const live = rfLoad();
    if (live.recipes.length || live.materials.length) return live;
    const seedApi = globalThis.MNP_RUBBERFLOW_SEED;
    if (!costSeed && seedApi?.buildSeed) { try { costSeed = seedApi.buildSeed(startedAt); } catch { costSeed = null; } }
    return costSeed ?? live;
  }
  let costLastAt = 0;
  // ---- ค่าแรง (เฟส 2 · 20270110010000): app_rf_labour / app_rf_labour_rate_save / app_rf_station_standard_save ----
  // อัตราค่าแรง บาท/ชม. ต่อแผนก: อ่าน + แก้ = ผู้เห็นต้นทุน · เวลามาตรฐานของ RB ต่อรหัสสินค้า (7 ขั้น นาทีต่อชุดผสม + จำนวนคน): อ่าน = ผู้เห็นต้นทุน + แผนก RB · แก้ = ผู้เห็นต้นทุน + หัวหน้าแผนก RB
  // แถวเพิ่มอย่างเดียว เก็บใน storage · ว่างอยู่ = ใส่ตัวเลขสาธิต (สมมติทั้งหมด): อัตรา RB สองแถว (ให้เห็นประวัติ) + GR · เวลามาตรฐานของ DEMO-P01 และ DS-1825 (สินค้าอื่นเว้นไว้ให้ลองตั้ง)
  const LABOUR_KEY = sandbox ? "mnp-harness-rf-labour" : "mnp-harness-rf-labour-real";
  const LABOUR_DEPTS = ["RB", "GR", "PT", "BG", "PK"];
  const LABOUR_STEPS = ["prep", "mix1", "mix2", "mix3", "extrusion", "curing", "finishing"];
  const labourReads = (actor) => costSeeCost(actor) || actor.dept === "RB";
  const labourWritesStandard = (actor) => costSeeCost(actor) || (actor.dept === "RB" && ["department_manager", "assistant_department_manager"].includes(actor.role));
  const labourStepsOf = (minutes, workers) => LABOUR_STEPS.map((step, index) => ({ step, minutes: minutes[index], workers: workers[index] }));
  let labourStore = null;
  function labourLoad() {
    if (!labourStore) {
      try { labourStore = JSON.parse(storage?.getItem?.(LABOUR_KEY) ?? "null"); } catch { labourStore = null; }
      if (!labourStore || !Array.isArray(labourStore.rates) || !Array.isArray(labourStore.standards)) {
        const by = "สมชาย วางแผน";
        labourStore = {
          rates: [
            { id: "rate-1", departmentCode: "RB", ratePerHour: 52, effectiveFrom: costBangkokDay(startedAt - 200 * DAY), note: "อัตราเดิมของข้อมูลสาธิต", createdAt: startedAt - 200 * DAY, createdBy: by },
            { id: "rate-2", departmentCode: "RB", ratePerHour: 56.5, effectiveFrom: costBangkokDay(startedAt - 30 * DAY), note: "ปรับอัตรา (ข้อมูลสาธิต)", createdAt: startedAt - 30 * DAY, createdBy: by },
            { id: "rate-3", departmentCode: "GR", ratePerHour: 50, effectiveFrom: costBangkokDay(startedAt - 30 * DAY), note: "ข้อมูลสาธิต", createdAt: startedAt - 30 * DAY + 1, createdBy: by },
          ],
          standards: [
            { id: "std-1", productCode: "DEMO-P01", effectiveFrom: costBangkokDay(startedAt - 30 * DAY), steps: labourStepsOf([12, 6, 4, 3, 35, 50, 25], [2, 2, 2, 2, 3, 1, 4]), note: "เวลาตั้งต้นของข้อมูลสาธิต", createdAt: startedAt - 30 * DAY, createdBy: by },
            { id: "std-2", productCode: "DS-1825", effectiveFrom: costBangkokDay(startedAt - 30 * DAY), steps: labourStepsOf([10, 5, 4, 0, 30, 45, 20], [2, 2, 2, 0, 2, 1, 3]), note: "เวลาตั้งต้นของข้อมูลสาธิต", createdAt: startedAt - 30 * DAY + 1, createdBy: by },
          ],
        };
      }
      // อัตราสาธิตของแผนก PT / BG / PK (ต้นทุนเฟส 3 · ตัวเลขสมมติ): ใส่ครั้งเดียว รวมถึงชุดที่เก็บไว้ก่อนเฟสนี้ (แผนกที่มีอัตราแล้วไม่ใส่ทับ)
      if (!labourStore.deptRatesSeeded) {
        const by = "สมชาย วางแผน";
        [["PT", 46], ["BG", 44], ["PK", 42]].forEach(([departmentCode, ratePerHour], index) => {
          if (labourStore.rates.some((row) => row.departmentCode === departmentCode)) return;
          labourStore.rates.push({ id: `rate-${labourStore.rates.length + 1}`, departmentCode, ratePerHour, effectiveFrom: costBangkokDay(startedAt - 30 * DAY), note: "ข้อมูลสาธิต", createdAt: startedAt - 30 * DAY + 2 + index, createdBy: by });
        });
        labourStore.deptRatesSeeded = true;
      }
      // เวลามาตรฐานสาธิตของ OR-4030 (รหัสสินค้าของสูตร RC-NBR-OR02 ที่สูตรยาง DM02 ของเส้นยางฮูล่าผูกไว้ · ต้นทุนเฟส 4 ตัวเลขสมมติ): ใส่ครั้งเดียว รวมชุดที่เก็บไว้ก่อน (มีแล้วไม่ใส่ทับ)
      if (!labourStore.rollupSeeded) {
        if (!labourStore.standards.some((row) => row.productCode === "OR-4030")) {
          labourStore.standards.push({ id: `std-${labourStore.standards.length + 1}`, productCode: "OR-4030", effectiveFrom: costBangkokDay(startedAt - 30 * DAY), steps: labourStepsOf([10, 5, 4, 0, 30, 40, 20], [2, 2, 2, 0, 2, 1, 3]), note: "เวลาตั้งต้นของข้อมูลสาธิต", createdAt: startedAt - 30 * DAY + 2, createdBy: "สมชาย วางแผน" });
        }
        labourStore.rollupSeeded = true;
      }
    }
    return labourStore;
  }
  function labourPersist() {
    try { storage?.setItem?.(LABOUR_KEY, JSON.stringify(labourStore)); } catch { warnOnce("labour-storage", "[pilot harness] เก็บข้อมูลค่าแรงลง storage ไม่ได้ ข้อมูลอยู่ในหน่วยความจำของหน้านี้เท่านั้น"); }
  }
  const labourOut = (actor) => {
    const data = labourLoad();
    const viewer = costSeeCost(actor);
    return clone({ canSeeRates: viewer, canWriteRates: viewer, canWriteStandards: labourWritesStandard(actor), rates: viewer ? data.rates : [], standards: data.standards });
  };
  const labourDayOk = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && costBangkokDay(Date.parse(value) + 7 * 3600000) === value && value >= "2000-01-01" && value <= costBangkokDay(now() + 366 * DAY);
  const labourDec2 = (value, max) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

  // ---- ข้อมูลของ RubberFlow (โมดูลทดสอบ #/rubberflow): app_rf_master / app_rf_master_since / app_rf_save / app_rf_audit และ app_sandbox_purge_rf ----
  // โครงเดียวกับข้อมูลหลักของ BOM ด้านบน (ทุกระเบียนจำเลขรุ่นที่แก้ล่าสุด ชนรายระเบียน RF_STALE ก่อนตรวจสิทธิ์ ส่วนต่าง {version, epoch, changes} รอบข้อมูล epoch) เก็บที่ storage คีย์ mnp-harness-rf-master
  // 11 ชุด: materials (code) · recipes (รหัสสูตร + revision ทุก revision) · orders (WO) · materialLots (lotNo) · requisitions · lots (MX/EX/CU/FN) · transfers · fgBoxes · qcRecords · ncrs · molds · ไม่มีการลบ
  // สิทธิ์: กลุ่มวางแผน (admin ผู้จัดการแผนกขึ้นไป แผนก PP) ทำได้ทุกอย่าง · สมาชิก RB แก้วัตถุดิบ/ร่างสูตร/เปิด WO เบิก-ชั่ง บันทึกผสม ฉีด อบ ตกแต่ง ส่งมอบ WIP แม่พิมพ์ และกรอกการแก้ไข/ป้องกันของ NCR
  // อนุมัติสูตรและปล่อยผลิต = หัวหน้า RB (ผู้จัดการ/ผู้ช่วยผู้จัดการแผนก RB หรือผู้ช่วยผู้จัดการโรงงานขึ้นไป) หรือกลุ่มวางแผน (ปล่อยผลิต) · ST รับวัตถุดิบเข้าคลัง · ST/QA กักกันล็อตวัตถุดิบ
  // สมาชิก RB รับมอบ WIP ด้วย (20261204010000 · เดิม SR) · WH ส่งมอบกล่อง · QA บันทึกผลตรวจและเปิด/ปิด NCR · ฐานข้อมูลคำนวณเอง: สต็อกล็อตหลังชั่ง คงเหลือ/ยอดส่งต่อของใบส่งมอบ ยอดผลิตของ WO สถานะกล่องตามผล QC การใช้แม่พิมพ์ (ไม่เชื่อค่าที่ client ส่ง)
  // หน้างานบันทึกทีละขั้น (20270309010000): ตากแยกขั้น · ล็อตที่ยังไม่ครบขั้น (inProgress) · สถานีถัดไปหยิบจากล็อตโดยตรง (sources type lot · ใบส่งมอบใหม่ปิด) · เส้นทางอบ Oven ต่อด้วย HCM
  // WO ที่มี sourceJobId ผูกงาน RB ของ BOM ในคำสั่งเดียวกัน (externalRef) ·ล็อตตกแต่งของ WO ที่ผูกงานผ่าน QC และนับเข้า WO (ตอนบันทึก หรือ QA ตัดสินเป็น pass) → ไม่สร้างกล่อง แต่สร้างล็อตแท่ง pending ในคลังแท่งยาวของ BOM (20261202010000 · งาน RB นับยอดเมื่อ SR รับเข้าผ่าน) (การรับมอบใบส่งมอบไม่เขียน BOM) ผ่านตัวนับเวอร์ชันของ BOM ด้วย
  const RF_KEY = sandbox ? "mnp-harness-rf-master" : "mnp-harness-rf-master-real";
  // chemDocs (20261220010000): เอกสารคลังเคมี ST / RB ใบขอเบิก CR ใบคืน CT ใบนับคลัง RB CC (ตรงกับ public.rf_chem_docs)
  const RF_LISTS = ["materials", "recipes", "orders", "materialLots", "requisitions", "lots", "transfers", "fgBoxes", "qcRecords", "ncrs", "molds", "purchaseOrders", "chemDocs",
    // สเปกการอบต่อรหัสยาง (20270308010000 · ตรงกับ public.rf_cure_specs): { id: itemCode, cure, createdAt, updatedAt, updatedBy } · อ่านอย่างเดียวตั้งแต่ 20270310010000 (ล็อตเดิมใช้ตอนแก้)
    "cureSpecs",
    // ใบมาตรฐานการผลิตและค่าเผื่อกลาง (20270310010000 · ตรงกับ public.rf_standards / rf_standard_tols)
    "standards", "standardTols"];
  const RF_ID = { materials: (record) => record.code, recipes: (record) => `${record.id}|${record.revision}`, orders: (record) => record.id, materialLots: (record) => record.lotNo };
  for (const list of RF_LISTS) RF_ID[list] ??= (record) => record.id;
  const rfSorter = (list) => (list === "recipes" ? (a, b) => bomCmp(a.id, b.id) || a.revision - b.revision : (a, b) => bomCmp(RF_ID[list](a), RF_ID[list](b)));
  const RF_ACTIONS = ["saveMaterial", "createRecipe", "saveRecipe", "approveRecipe", "createOrder", "setOrderStatus", "receiveMaterial", "setMaterialLotStatus", "createRequisition", "weighLine", "recordMixing", "endRest", "recordExtrusion", "recordCuring", "recordFinishing", "createTransfer", "receiveTransfer", "shipBoxes", "addQcRecord", "createNcr", "updateNcr", "closeNcr", "cleanMold", "saveMold", "createPurchaseOrder", "receivePurchaseLine", "cancelPurchaseOrder", "issueRequisition", "returnRequisition", "closePurchaseLine",
    // กล่องสินค้าของคลังสินค้าสำเร็จรูป (20261207010000)
    "receiveBoxes", "reverseBoxReceipt", "reverseBoxShip",
    // คลังเคมี ST / RB (20261220010000)
    "requestChemicals", "cancelChemicalRequest", "issueChemicals", "closeChemicalRequest", "countRbStock", "returnChemicals", "receiveChemicalReturn", "rejectChemicalReturn",
    // แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (RubberFlow batch 1 · หัวหน้า RB)
    "correctLot", "cancelLot", "correctTransfer", "cancelTransfer", "cancelRequisition",
    // ใบมาตรฐานการผลิต (20270310010000 · แทน saveCureSpec)
    "saveStandard", "approveStandards", "saveStandardTol"];
  // คำสั่งของคลังเคมี: ส่งได้เฉพาะชุด chemDocs กับสำเนาล็อตวัตถุดิบ · ชุด chemDocs ส่งได้เฉพาะคำสั่งเหล่านี้ (ผิด = RF_INVALID_CHEM ตรงกับ app_rf_save)
  const RF_CHEM_ACTIONS = ["requestChemicals", "cancelChemicalRequest", "issueChemicals", "closeChemicalRequest", "countRbStock", "returnChemicals", "receiveChemicalReturn", "rejectChemicalReturn"];
  // คำสั่งของกล่อง: ทาง [จาก, ไป, ชนิดประวัติ] (ตรงกับ private.rf_save_boxes ของ 20261207010000) · ส่งได้เฉพาะชุด fgBoxes
  const RF_BOX_STEPS = { receiveBoxes: ["pending_wh", "in_stock", "receive"], shipBoxes: ["in_stock", "shipped", "ship"], reverseBoxReceipt: ["in_stock", "pending_wh", "unreceive"], reverseBoxShip: ["shipped", "in_stock", "unship"] };
  const RF_FLOW = { planned: ["released", "cancelled"], released: ["in_progress", "on_hold", "cancelled"], in_progress: ["on_hold", "completed"], on_hold: ["in_progress"] };
  const RF_ORDER_STATUSES = ["planned", "released", "in_progress", "on_hold", "completed", "cancelled"];
  // ฟิลด์ที่เซิร์ฟเวอร์เป็นเจ้าของ (ตราผู้บันทึก/เวลา): ไม่นับเป็นการแก้เนื้อหา · RECIPE_OWNED / ORDER_OWNED รวมสถานะ (และยอดผลิต) ที่เปลี่ยนตามกฎของตัวเอง
  const RF_RECIPE_STAMPS = ["createdAt", "createdBy", "approvedAt", "approvedBy", "supersededAt"];
  const RF_RECIPE_OWNED = ["status", ...RF_RECIPE_STAMPS];
  // stdColor = สีใบมาตรฐานที่เซิร์ฟเวอร์จำไว้กับใบสั่งผลิต (rf_orders.std_color) ค่าที่ client ส่งเมิน
  const RF_ORDER_STAMPS = ["createdAt", "createdBy", "releasedAt", "releasedBy", "completedAt", "cancelledAt", "stdColor"];
  const RF_ORDER_OWNED = ["status", "producedQty", ...RF_ORDER_STAMPS];
  const RF_MATERIAL_STAMPS = ["createdAt", "createdBy", "updatedAt", "updatedBy"];
  // รหัสต้องตรงกับ check ของตาราง rf_* (rf_materials.code · rf_recipes.recipe_code · rf_orders.wo_no) ผิด = รหัสข้อผิดพลาดของชุดนั้น
  const RF_CODE = { materials: /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, recipes: /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/, orders: /^[A-Za-z0-9._-]{1,40}$/ };
  const RF_BAD = { materials: "RF_INVALID_MATERIAL", recipes: "RF_INVALID_RECIPE", orders: "RF_INVALID_ORDER", materialLots: "RF_INVALID_MATERIAL_LOT", requisitions: "RF_INVALID_REQUISITION", lots: "RF_INVALID_LOT", transfers: "RF_INVALID_TRANSFER", fgBoxes: "RF_INVALID_BOX", qcRecords: "RF_INVALID_QC", ncrs: "RF_INVALID_NCR", molds: "RF_INVALID_MOLD", purchaseOrders: "RF_INVALID_PURCHASE", chemDocs: "RF_INVALID_CHEM", cureSpecs: "RF_INVALID_PAYLOAD", standards: "RF_INVALID_STANDARD", standardTols: "RF_INVALID_STANDARD" };
  // ชุดหน้างาน: เลขที่/รหัสของเอกสาร (lotNo ของล็อตวัตถุดิบ, id ของที่เหลือ) · ใบสั่งซื้อ = PO-yyyymmdd-nn (po_no)
  for (const list of RF_LISTS.slice(3)) RF_CODE[list] = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
  RF_CODE.purchaseOrders = /^PO-[0-9]{8}-[0-9]{2,6}$/;
  RF_CODE.chemDocs = /^C[RTC]-[0-9]{8}-[0-9]{2,6}$/;
  // ช่องที่ฐานข้อมูลประทับ/คำนวณเอง ต่อชุด: ระเบียนที่ต่างจากของเดิมเฉพาะช่องเหล่านี้ถือว่าไม่มีอะไรเปลี่ยน (ไม่ตรวจชน ไม่ตรวจสิทธิ์ ไม่เพิ่มเวอร์ชัน)
  const RF_NOOP = {
    materials: RF_MATERIAL_STAMPS, recipes: RF_RECIPE_STAMPS, orders: [...RF_ORDER_STAMPS, "producedQty", "itemCode"],
    materialLots: ["qtyKg", "rbKg", "receivedAt", "receivedBy"], requisitions: ["requestedBy", "createdAt", "issuedAt", "issuedBy", "store", "extra"],
    lots: ["operator", "createdAt", "transferredQty", "countedToOrder", "destination", "whCredit"], transfers: ["remaining", "createdAt", "createdBy", "receivedAt", "receivedBy"],
    fgBoxes: ["createdAt", "shippedAt", "shippedBy", "receivedAt", "receivedBy", "moves", "customer", "customerPo"], qcRecords: ["inspector", "at"], ncrs: ["createdAt", "createdBy", "closedAt", "closedBy"], molds: ["totalUsage"],
    purchaseOrders: ["createdAt", "createdBy", "cancelledAt"],
  };
  // ใบเบิก: เวลา/ผู้ชั่งของแต่ละรายการเป็นตราของฐานข้อมูล · ใบสั่งซื้อ: เวลา/ผู้รับของแต่ละบรรทัดเป็นตราของฐานข้อมูล · วัตถุดิบที่ไม่ส่งสต็อกขั้นต่ำ/อายุการเก็บ = ค่าตั้งต้น (0 และ 180)
  const rfNorm = (list, record) => {
    // รับเคมีคืน (20261128010000): เวลา/ผู้รับคืน/เหตุผลของแต่ละบรรทัดเป็นตราของฐานข้อมูล · ยอด returnedKg เท่านั้นที่ client บอกได้
    if (list === "requisitions" && Array.isArray(record?.lines)) return { ...bomWithout(record, ["returnNote"]), lines: record.lines.map((line) => bomWithout(line, ["weighedAt", "weighedBy", "returnedAt", "returnedBy", "returnNote"])) };
    // บรรทัดของซื้อ (source bom) มี uom ที่เซิร์ฟเวอร์ตั้งจาก item master ของ BOM (ค่าของ client เมิน) · ไม่มี source = เคมี (ใบ/Pilot รุ่นเก่า)
    // รับหลายครั้ง (20261128020000): receipts เป็นของเซิร์ฟเวอร์ (ค่าของ client เมิน) · closedRemainder ของ client มีความหมายแค่ reason (คำขอปิด)
    if (list === "purchaseOrders" && Array.isArray(record?.lines)) {
      return { ...record, lines: record.lines.map((line) => ({ ...bomWithout(line, ["receivedAt", "receivedBy", "uom", "receipts", "closedRemainder"]), source: line?.source ?? "rf",
        ...(line?.closedRemainder && typeof line.closedRemainder === "object" ? { closedRemainder: { reason: typeof line.closedRemainder.reason === "string" ? line.closedRemainder.reason.trim() : line.closedRemainder.reason ?? "" } } : {}) })) };
    }
    if (list === "materials" && record && typeof record === "object") return { safetyKg: 0, shelfLifeDays: 180, ...record };
    return record;
  };
  let rfMaster = null;
  const freshRf = () => ({ version: 0, epoch: newEpoch(), ...Object.fromEntries(RF_LISTS.map((list) => [list, []])), versions: Object.fromEntries(RF_LISTS.map((list) => [list, {}])), audit: [] });
  function rfLoad() {
    if (!rfMaster) {
      try { rfMaster = JSON.parse(storage?.getItem?.(RF_KEY) ?? "null"); } catch { rfMaster = null; }
      if (!rfMaster || typeof rfMaster.version !== "number") rfMaster = freshRf();
      if (typeof rfMaster.epoch !== "string") rfMaster.epoch = newEpoch();
      for (const list of RF_LISTS) if (!Array.isArray(rfMaster[list])) rfMaster[list] = [];
      rfMaster.versions = Object.fromEntries(RF_LISTS.map((list) => [list, rfMaster.versions?.[list] ?? {}]));
      if (!Array.isArray(rfMaster.audit)) rfMaster.audit = [];
      // กล่องรุ่นก่อน 20261207010000 ที่อยู่ในคลัง / ส่งมอบแล้ว: รับเข้าเมื่อสร้าง (ตรงกับการเติม received_at ของ migration) แล้วเลื่อนตัวนับหนึ่งขั้น
      const legacy = rfMaster.fgBoxes.filter((box) => ["in_stock", "shipped"].includes(box?.status) && (box.receivedAt === undefined || box.receivedAt === null));
      if (legacy.length) {
        rfMaster.version += 1;
        for (const box of legacy) { box.receivedAt = box.createdAt; rfMaster.versions.fgBoxes[box.id] = rfMaster.version; }
      }
      // ข้อมูลก่อนแยกคลังเคมี (20261220010000): ล็อตเดิมอยู่คลัง ST ทั้งหมด (rbKg 0) · ใบเบิกเดิมเป็นของคลัง ST (ค่าเริ่มของคอลัมน์ ไม่เลื่อนตัวนับ)
      for (const lot of rfMaster.materialLots) if (lot && typeof lot.rbKg !== "number") lot.rbKg = 0;
      for (const requisition of rfMaster.requisitions) if (requisition && requisition.store !== "RB" && requisition.store !== "ST") requisition.store = "ST";
    }
    rfDemoSeed();
    return rfMaster;
  }
  // ?rfdemo=1: ฐานว่าง (ยังไม่มีวัตถุดิบและสูตร) = ใส่ชุดสาธิตของ RubberFlow ครั้งเดียว ทุกระเบียนเป็นรุ่น 1 · ชุดสาธิตโหลดทีหลังสคริปต์นี้ จึงลองใหม่จนกว่าจะมี
  // ?rffix=1 ใช้ชุดสาธิตเดียวกัน: มีล็อตที่แก้ / ยกเลิกได้ ล็อตที่ยกเลิกไม่ได้เพราะใบส่งมอบใช้อยู่ ใบส่งมอบที่รอรับมอบ และใบเบิกที่จ่ายแล้วรอผสม (rfFixScenario เติมถ้าขาด)
  // ?ganttdemo=1 ใช้ชุดสาธิตเดียวกัน (สารเคมีของงาน RB บนแผนผัง) แล้วทำให้สารเร่ง TMTD ในมือไม่พอ (rfGanttShortage)
  // ?rfmix=1 ใช้ชุดสาธิตเดียวกัน แล้วเติมสถานการณ์หนึ่งล็อตผสมต่อหนึ่งชุดผสม (rfMixScenario)
  // ?rfcure=1 ใช้ชุดสาธิตเดียวกัน แล้วเติมงานอบหลายรหัสยางและใบเบิกเกินใบสั่งผลิต (rfCureScenario)
  // ?rfflow=1 ใช้ชุดสาธิตเดียวกัน แล้วแทนงานทั้งหมดด้วยงานครบทุกขั้นตามใบมาตรฐาน (rfFlowScenario)
  // ?rfstd=N ใช้ชุดสาธิตเดียวกัน แล้วเติมใบมาตรฐาน N ใบ (rfStdScenario · ว่างหรือ 1 = 136 · สูงสุด 1063)
  let rfDemoDone = !(rfDemo || rfFix || rfMix || rfCure || rfFlow || rfFloor !== null || rfStdCount !== null || ganttDemo);
  function rfDemoSeed() {
    if (rfDemoDone) return;
    if (rfMaster.materials.length || rfMaster.recipes.length) {
      rfDemoDone = true;
      rfGanttShortage();
      rfMixScenario();
      rfFloorScenario(); // แทนใบสั่งผลิตและล็อตทั้งหมด จึงมาก่อน rfCureScenario ที่เติมต่อท้าย
      rfFlowScenario(); // แทนทั้งหมดเช่นกัน
      rfCureScenario();
      rfStdScenario();
      // ชุดสาธิตที่เก็บไว้ก่อนเฟส 2: สูตรสาธิต DEMO-W01 ยังไม่มีรหัสสินค้า (เวลามาตรฐานผูกกับรหัสสินค้า) → ใส่รหัสสินค้าสาธิตให้ครั้งเดียว
      const stale = rfMaster.recipes.filter((recipe) => recipe.id === "DEMO-W01" && !recipe.productCode);
      if (stale.length) { for (const recipe of stale) recipe.productCode = "DEMO-P01"; rfPersist(); }
      return;
    }
    const seedApi = globalThis.MNP_RUBBERFLOW_SEED;
    if (!seedApi?.buildSeed) return;
    rfDemoDone = true;
    let demo = null;
    try { demo = seedApi.buildSeed(startedAt); } catch { demo = null; }
    if (!demo) return;
    rfMaster.version += 1;
    for (const list of RF_LISTS) {
      rfMaster[list] = clone(Array.isArray(demo[list]) ? demo[list] : []).sort(rfSorter(list));
      rfMaster.versions[list] = Object.fromEntries(rfMaster[list].map((record) => [RF_ID[list](record), rfMaster.version]));
    }
    for (const lot of rfMaster.materialLots) if (lot && typeof lot.rbKg !== "number") lot.rbKg = 0;
    for (const requisition of rfMaster.requisitions) if (requisition && requisition.store !== "RB" && requisition.store !== "ST") requisition.store = "ST";
    rfPersist();
    rfGanttShortage();
    rfMixScenario();
    rfFloorScenario();
    rfFlowScenario();
    rfCureScenario();
    rfStdScenario();
  }
  // ---- ข้อมูลสมมติของใบมาตรฐานสำหรับชุดสาธิต (ค่า รหัสยาง และลูกค้าแต่งขึ้นทั้งหมด) ----
  const RF_DEMO_STD_BY = "สุรีย์ หัวหน้ารีด";
  const rfDemoSheet = ({ id, itemCode, color, customer = "", rev = 1, status = "approved", values, issues = [], source = "", days = 30 }) => {
    const at = startedAt - days * DAY;
    return { id, itemCode, color, customer, rev, status, values: rfParseStandard(values), issues, source, createdAt: at, createdBy: RF_DEMO_STD_BY, updatedAt: at, updatedBy: RF_DEMO_STD_BY,
      ...(status === "draft" ? {} : { approvedAt: at, approvedBy: RF_DEMO_STD_BY }), ...(status === "retired" ? { retiredAt: at + DAY } : {}) };
  };
  // cabinets = [[อุณหภูมิ, ความเร็วสายพาน] x 4] · ไม่ส่ง = ใบ Oven อย่างเดียว
  const rfDemoValues = ({ raw, rpm, plate, temp, min, cabinets }) => ({
    extrusion: { screen: "0.8", chiller: "24", water: ["26", "29", "31"], head: "#2", plate, rpm },
    raw, oven: { temp, min, tray: "ถาดเล็ก ไม่เกิน 6 เส้น" },
    ...(cabinets ? { hcm: { cabinets: cabinets.map(([target, speed]) => ({ temp: { target }, speed })), strands: "5" } } : {}),
  });
  const rfDemoAddSheets = (list, sheets) => { for (const sheet of sheets) if (!list.some((row) => row.id === sheet.id)) list.push(sheet); };
  // รหัสยางของใบสาธิตต้องมีใน BOM (อนุมัติได้เฉพาะรหัสที่มี · ชื่อชิ้นงานแสดงบนหน้างาน): ใส่ชิ้นงาน RB ที่ยังไม่มี [[รหัส, ชื่อ]]
  // ติดเครื่องหมาย rfDemo ให้ ?bomdemo=1 ยังเติมชุดสาธิตของตัวเองได้ (bomDemoSeed)
  function rfDemoBomItems(rows) {
    const master = bomLoad();
    const have = new Set(master.items.map((item) => item.code));
    const fresh = rows.filter(([code]) => !have.has(code));
    if (!fresh.length) return;
    master.version += 1;
    for (const [code, name] of fresh) {
      const parts = code.split("-");
      const [lengthMm, holeMm, odMm] = parts.slice(-3).map(Number);
      master.items.push({
        code, kind: "RB", name, uom: "rod", weightG: 200, active: true, ownerDept: "RB", createdAt: startedAt, updatedAt: startedAt, rfDemo: true,
        rubber: { compound: parts[1], type: parts[2], color: parts.slice(3, -3).join("-"), lengthMm, holeMm, odMm, kgPerRoll: 0.2, cutLengthCm: 10, pcsPerRoll: 10, sePerGr: 1 },
      });
      master.versions.items[code] = master.version;
    }
    master.items.sort(bomSorter("items"));
    bomPersist();
  }
  // ?rfcure=1 (ข้อมูลสมมติ · สร้างครั้งเดียวต่อชุดข้อมูล ด้วย action จริงของ modules/rubberflow-actions.js): WO สี่ใบของสูตร DEMO-W01 คนละรหัสยาง มีงานรับมอบแล้วรออบทุกใบ
  //   DM05 ใบมาตรฐานมี HCM = Oven ต่อด้วย HCM (+ ล็อตอบเก่าก่อนมีใบสองล็อต: ไม่มีวิธีอบ / HCM อุณหภูมิ เวลา ความดัน · เบิกครบแล้วและมีใบเบิกเกินหนึ่งใบ)
  //   DM06 ใบ Oven อย่างเดียว (+ ล็อต Oven ที่กักเพราะเวลา) · DM07 ยังไม่มีใบ · DM08 รหัสไม่ระบุสีมีใบอนุมัติสองสี (BK01 มี HCM · WH01 Oven อย่างเดียว) ต้องเลือกสีก่อน
  function rfCureScenario() {
    if (!rfCure || rfMaster.cureSeeded) return;
    const A = globalThis.MNP_RUBBERFLOW_ACTIONS;
    const R = globalThis.MNP_RUBBERFLOW_RULES;
    const base = rfMaster.recipes.find((row) => row.id === "DEMO-W01" && row.status === "approved");
    if (!A || !R || !base) return;
    const d = { ...clone(Object.fromEntries(RF_LISTS.map((list) => [list, rfMaster[list]]))), counters: {}, users: [], audit: [] };
    for (const row of [...d.orders, ...d.requisitions, ...d.lots, ...d.transfers]) {
      const match = /^(.+-\d{8})-(\d+)$/.exec(String(row.id));
      if (match) d.counters[match[1]] = Math.max(d.counters[match[1]] ?? 0, Number(match[2]));
    }
    const user = { name: RF_DEMO_STD_BY };
    const at = (hoursAgo) => ({ now: startedAt - hoursAgo * R.HOUR, user, history: true });
    const stages = [{ stage: 1, mixerTemp: 80, dumpTemp: 115, mixMin: 3 }, { stage: 2, mixerTemp: 90, dumpTemp: 140, mixMin: 2 }];
    const BOTH = "RB-DM05-04-BK01-2000-3-25";
    const OVEN = "RB-DM06-02-RD02-500-12-20";
    const NONE = "RB-DM07-01-GN03-300-0-10";
    const PICK = "RB-DM08-05-1000-3-22";
    const numbered = (prefix, hoursAgo) => {
      const key = `${prefix}-${R.ymd(at(hoursAgo).now)}`;
      d.counters[key] = (d.counters[key] ?? 0) + 1;
      return `${key}-${String(d.counters[key]).padStart(2, "0")}`;
    };
    // ใบส่งมอบรุ่นก่อน 20270309010000 (ส่งทั้งใบแล้วรอรับ)
    const oldTransfer = (lotId, qty, hoursAgo) => {
      const lot = d.lots.find((row) => row.id === lotId);
      const id = numbered("TR", hoursAgo);
      lot.transferredQty = qty;
      d.transfers.push({ id, lotId, orderId: lot.orderId, from: lot.stage, to: R.NEXT_STAGE[lot.stage], uom: lot.uom, qtySent: qty, qtyReceived: null, remaining: 0, condition: null, note: "", status: "in_transit", createdAt: at(hoursAgo).now, createdBy: user.name });
      return id;
    };
    // WO หนึ่งใบ: เบิกครบหนึ่งชุด ผสม ฉีด แล้วรับมอบเข้าสถานีอบ (คืนเลขใบสั่งผลิตและใบส่งมอบที่รออบ)
    const readyFor = (itemCode, customerPo, hoursAgo, measures = {}) => {
      const orderId = A.createOrder(d, { customer: "ลูกค้าตัวอย่าง ก", customerPo, recipeId: base.id, targetQty: 400, color: "ดำ", startDate: startedAt - 3 * DAY, dueDate: startedAt + 7 * DAY }, at(hoursAgo + 2));
      Object.assign(d.orders.find((row) => row.id === orderId), { demoItemCode: itemCode, itemCode });
      A.setOrderStatus(d, { id: orderId, status: "released" }, at(hoursAgo + 1.5));
      const reqId = A.createRequisition(d, { orderId, batches: 1 }, at(hoursAgo));
      const color = R.mixColors(d, d.orders.find((row) => row.id === orderId))[0];
      const mx = A.recordMixing(d, { reqId, batchNo: 1, machine: R.MIX_MACHINE[1], shift: "D", stages: stages.map((row) => ({ ...row, color })), outputKg: 74, scrapKg: 0.4, scrapReason: "เศษติดใบโรเตอร์" }, at(hoursAgo - 1));
      const toExtrusion = oldTransfer(mx, 74, hoursAgo - 7);
      A.receiveTransfer(d, { id: toExtrusion, qtyReceived: 74, condition: "ok" }, at(hoursAgo - 7.2));
      const ex = A.recordExtrusion(d, { transferId: toExtrusion, useKg: 74, reworkKg: 3, shift: "D", step3: { added: true, method: "2 ลูกกลิ้ง", temp: 55, min: 6 }, goodQty: 420, scrapQty: 6, scrapReason: "เศษช่วงเริ่มเดินเครื่อง", ...measures }, at(hoursAgo - 8));
      const toCuring = oldTransfer(ex, 420, hoursAgo - 9);
      A.receiveTransfer(d, { id: toCuring, qtyReceived: 420, condition: "ok" }, at(hoursAgo - 9.2));
      return { orderId, transferId: toCuring };
    };
    // ล็อตอบที่บันทึกก่อนมีใบมาตรฐาน (ใส่เป็นข้อมูลที่เก็บไว้ ไม่มีคีย์ std): ใช้ 100 จากใบส่งมอบ
    const oldLot = (source, hoursAgo, params, holdReasons = []) => {
      const transfer = d.transfers.find((row) => row.id === source.transferId);
      const mold = d.molds.find((row) => row.id === "CL-UHF-01");
      const shots = Math.ceil(100 / (mold.perCycle || 1));
      transfer.remaining -= 100;
      mold.usageSinceClean += shots;
      mold.totalUsage += shots;
      d.lots.push({
        id: numbered("CU", hoursAgo), stage: "curing", orderId: source.orderId, uom: transfer.uom, moldId: mold.id, machine: mold.name, shift: "D",
        sources: [{ type: "transfer", id: transfer.id, lotId: transfer.lotId, qty: 100 }], params, goodQty: 98, scrapQty: 2, scrapReason: "ฟองอากาศที่ผิว",
        qc: holdReasons.length ? "hold" : "pass", holdReasons, transferredQty: 0, createdAt: at(hoursAgo).now, operator: user.name,
      });
    };
    try {
      rfDemoAddSheets(d.standards, [
        rfDemoSheet({ id: "STD-CURE-01", itemCode: "RB-DM05-04-2000-3-25", color: "BK01", values: rfDemoValues({ plate: "26", rpm: [500, 560], raw: { th: { target: 3, tol: 0.2 }, w: { target: 25, tol: 0.5 } }, temp: { target: 160, tol: 5 }, min: { target: 240, tol: 10 }, cabinets: [[88, 4.2], [88, 4.4], [140, 4.6], [146, 4.7]] }) }),
        rfDemoSheet({ id: "STD-CURE-02", itemCode: "RB-DM06-02-500-12-20", color: "RD02", values: rfDemoValues({ plate: "22", rpm: [480], raw: { id: { target: 12, tol: 0.5 }, od: { target: 20, tol: 0.5 } }, temp: { target: 170, tol: 5 }, min: { target: 30, tol: 2 } }) }),
      ]);
      const both = readyFor(BOTH, "DEMO-CURE-BOTH", 40, { rpm: 500, thickness: 3, width: 25 });
      const oven = readyFor(OVEN, "DEMO-CURE-OVEN", 36, { rpm: 480, innerDia: 12, outerDia: 20 });
      readyFor(NONE, "DEMO-CURE-NOSPEC", 32);
      readyFor(PICK, "DEMO-CURE-PICK", 28);
      // ใบของรหัสหลายสีใส่หลังฉีด: สีจึงยังไม่ถูกจำไว้กับใบสั่งผลิต ผู้บันทึกการอบต้องเลือกเอง
      rfDemoAddSheets(d.standards, [
        rfDemoSheet({ id: "STD-CURE-03", itemCode: PICK, color: "BK01", values: rfDemoValues({ plate: "23", rpm: [520], raw: { th: { target: 3, tol: 0.3 } }, temp: { target: 160, tol: 5 }, min: { target: 60, tol: 5 }, cabinets: [[90, 4], [95, 4], [142, 4.2], [148, 4.2]] }), days: 10 }),
        rfDemoSheet({ id: "STD-CURE-04", itemCode: PICK, color: "WH01", values: rfDemoValues({ plate: "23", rpm: [520], raw: { th: { target: 3, tol: 0.3 } }, temp: { target: 150, tol: 5 }, min: { target: 45, tol: 5 } }), days: 9 }),
      ]);
      // สเปกการอบรุ่นเดิมของ DM05 (อ่านอย่างเดียว): ใช้ตัดสินตอนแก้ล็อตเก่าที่มีวิธีอบ
      if (!d.cureSpecs.some((row) => row.id === BOTH)) d.cureSpecs.push({ id: BOTH, cure: { hcm: { temp: { target: 200, tol: 6 }, time: { target: 150, tol: 10 }, pressure: { target: 150, tol: 15 } } }, createdAt: startedAt - 60 * DAY, updatedAt: startedAt - 60 * DAY, updatedBy: user.name });
      oldLot(both, 22, { temp: 200, time: 150, pressure: 150 });
      oldLot(both, 20, { method: "hcm", temp: 212, time: 150, pressure: 150 }, ["อุณหภูมิอบ 212 °C นอกสเปก 200±6"]);
      A.recordCuring(d, { transferId: oven.transferId, useQty: 100, shift: "D", goodQty: 98, scrapQty: 2, scrapReason: "ฟองอากาศที่ผิว", method: "oven", temp: 170, time: 36 }, at(18));
      A.createRequisition(d, { orderId: both.orderId, batches: 1, extra: { reason: "ยางชุดแรกเสียตอนตั้งเครื่อง ต้องผสมชดเชย" } }, at(4));
    } catch (error) {
      warnOnce("rf-cure", `[pilot harness] สร้างข้อมูล ?rfcure=1 ไม่ได้: ${error.message}`);
      return;
    }
    d.orders = d.orders.map((order) => bomWithout(order, ["itemCode"]));
    rfMaster.version += 1;
    for (const list of RF_LISTS) {
      const before = new Map(rfMaster[list].map((record) => [RF_ID[list](record), JSON.stringify(record)]));
      for (const record of d[list]) if (before.get(RF_ID[list](record)) !== JSON.stringify(record)) rfMaster.versions[list][RF_ID[list](record)] = rfMaster.version;
      rfMaster[list] = d[list].sort(rfSorter(list));
    }
    rfMaster.cureSeeded = true;
    rfPersist();
    rfDemoBomItems([[BOTH, "ยางสี่เหลี่ยมสาธิต DM05 ดำ 3 x 25"], [OVEN, "ท่อยางสาธิต DM06 แดง Ø20 รู 12"], [NONE, "ยางกลมตันสาธิต DM07 เขียว Ø10"], [PICK, "โปรไฟล์ยางสาธิต DM08 (หลายสี)"]]);
  }
  // ?rffloor=N (ข้อมูลสมมติ · สร้างครั้งเดียวต่อจำนวน ด้วย action จริงของ modules/rubberflow-actions.js): แทนใบสั่งผลิตและล็อตทั้งหมดด้วยคิวหน้างาน N งาน
  //   ชุดละ 10 งานของสูตรแบบ JBP-07 (ขั้น 1 ตาก 4 ชม. → ขั้น 2 ตาก 4 ชม. → ขั้น 3 ส่งฉีดทันที · Oven ต่อด้วย HCM) อยู่คนละขั้น แล้วเติมชุดรอผสมของ DEMO-W01 จนครบ N
  function rfFloorScenario() {
    if (rfFloor === null || rfMaster.floorSeeded === rfFloor) return;
    const A = globalThis.MNP_RUBBERFLOW_ACTIONS;
    const R = globalThis.MNP_RUBBERFLOW_RULES;
    const base = rfMaster.recipes.find((row) => row.id === "DEMO-W01" && row.status === "approved");
    if (!A || !R || !base) return;
    const work = ["orders", "requisitions", "lots", "transfers", "fgBoxes", "qcRecords", "ncrs"];
    const d = { ...clone(Object.fromEntries(RF_LISTS.map((list) => [list, work.includes(list) ? [] : rfMaster[list]]))), counters: {}, users: [], audit: [] };
    const user = { name: "สมชาย หน้างาน" };
    const at = (hoursAgo) => ({ now: startedAt - hoursAgo * R.HOUR, user, history: true });
    const stages = [{ stage: 1, mixerTemp: 80, dumpTemp: 115, mixMin: 3, restHours: 4 }, { stage: 2, mixerTemp: 90, dumpTemp: 140, mixMin: 2, restHours: 4 }, { stage: 3, mixerTemp: 60, dumpTemp: 95, mixMin: 2, restHours: 0 }];
    if (!d.recipes.some((row) => row.id === "DEMO-JBP07")) d.recipes.push({ ...clone(base), id: "DEMO-JBP07", productCode: "JBP-07", revision: 1, stages, restHours: 0 });
    // รหัสยางต้องเป็นรูปแบบ RB จึงมีใบมาตรฐานได้ · ชื่อยาวอยู่ที่ชื่อชิ้นงานของ BOM (ไว้ดูการตัดบรรทัด)
    const floorItem = (index) => `RB-DM09-05-BK01-${2000 + index}-3-25`;
    const floorName = (index) => (index ? `ยางเส้นกลวงกันกระแทกขอบประตูตู้คอนเทนเนอร์ สีดำ ความยาวพิเศษ ชุดที่ ${index} (สาธิต)` : "ยางขอบประตูสาธิต");
    const items = Array.from({ length: Math.max(1, Math.floor(rfFloor / 10)) }, (_, index) => [floorItem(index), floorName(index)]);
    rfDemoAddSheets(d.standards, items.map((_, index) => rfDemoSheet({
      id: `STD-FLOOR-${String(index + 1).padStart(2, "0")}`, itemCode: `RB-DM09-05-${2000 + index}-3-25`, color: "BK01",
      values: rfDemoValues({ plate: "19.4", rpm: [500], raw: { th: { target: 2.5, tol: 0.2 }, w: { target: 18, tol: 0.5 } }, temp: { target: 160, tol: 5 }, min: { target: 240, tol: 10 }, cabinets: [[200, 4], [200, 4], [200, 4], [200, 4]] }),
    })));
    for (const lot of d.materialLots) if (/^(DM-|TMTD)/.test(lot.materialCode)) { lot.qtyKg = (lot.qtyKg || 0) + 20000; lot.rbKg = 20000; }
    const requisition = (recipeId, itemCode, customerPo, batches, { hoursAgo, dueDays, priority = "normal" }) => {
      const orderId = A.createOrder(d, { customer: "ลูกค้าตัวอย่าง ข", customerPo, recipeId, targetQty: batches * 450, color: "ดำ", startDate: startedAt - 2 * DAY, dueDate: startedAt + dueDays * DAY, priority }, at(hoursAgo + 2));
      Object.assign(d.orders.find((row) => row.id === orderId), { demoItemCode: itemCode, itemCode });
      A.setOrderStatus(d, { id: orderId, status: "released" }, at(hoursAgo + 1.5));
      return A.createRequisition(d, { orderId, batches }, at(hoursAgo));
    };
    const mix = (reqId, batchNo, stage, hoursAgo, patch = {}) => A.recordMixing(d, { reqId, batchNo, machine: R.MIX_MACHINE[stage], shift: "D", stages: [{ ...stages[stage - 1], restHours: undefined, color: "BK01", ...patch }], ...(stage === 3 ? { outputKg: 74, scrapKg: 0.4, scrapReason: "เศษติดใบโรเตอร์" } : {}) }, at(hoursAgo));
    const mixTo = (reqId, batchNo, last, endHoursAgo, patch) => { for (let stage = 1; stage < last; stage += 1) mix(reqId, batchNo, stage, endHoursAgo + (last - stage) * 5); return mix(reqId, batchNo, last, endHoursAgo, patch); };
    const extrude = (sourceLot, hoursAgo) => A.recordExtrusion(d, { sourceLot, useKg: 74, reworkKg: 0, shift: "D", rpm: 500, thickness: 2.5, width: 18, goodQty: 420, scrapQty: 6, scrapReason: "เศษช่วงเริ่มเดินเครื่อง" }, at(hoursAgo));
    const oven = (sourceLot, hoursAgo) => A.recordCuring(d, { sourceLot, useQty: 420, method: "oven", shift: "D", temp: 160, time: 240 }, at(hoursAgo));
    // 10 งานของใบเบิกหนึ่งใบ ทุกงานอยู่คนละขั้น · names = รหัสยางของใบ (ชื่อยาวหนึ่งใบไว้ดูการตัดบรรทัด)
    const jbp = (index) => {
      const reqId = requisition("DEMO-JBP07", floorItem(index), `DEMO-FLOOR-${index + 1}`, 10, { hoursAgo: 60, dueDays: 2 + index });
      const cured = oven(extrude(mixTo(reqId, 1, 3, 20), 19.5), 14);
      A.recordCuring(d, { openLot: cured, method: "hcm", shift: "D", cabinets: Array.from({ length: 4 }, () => ({ temp: 200, speed: 4 })), goodQty: 412, scrapQty: 8, scrapReason: "ฟองอากาศที่ผิว" }, at(13.8));
      oven(extrude(mixTo(reqId, 2, 3, 12), 11.5), 0.3 + index / 10);
      extrude(mixTo(reqId, 3, 3, 9), 8.5);
      mixTo(reqId, 4, 3, 0.4 + index / 10);
      mixTo(reqId, 5, 2, 6);
      mixTo(reqId, 6, 2, 1.5);
      mixTo(reqId, 7, 1, 5);
      mixTo(reqId, 8, 1, 2);
      mixTo(reqId, 9, 3, 1, { dumpTemp: 108 });
    };
    try {
      const sets = Math.floor(rfFloor / 10);
      for (let index = 0; index < sets; index += 1) jbp(index);
      const left = rfFloor - sets * 10;
      if (left) requisition("DEMO-W01", "DEMO-P01", "DEMO-FLOOR-URGENT", left, { hoursAgo: 3, dueDays: -1, priority: "urgent" });
    } catch (error) {
      warnOnce("rf-floor", `[pilot harness] สร้างข้อมูล ?rffloor ไม่ได้: ${error.message}`);
      return;
    }
    d.orders = d.orders.map((order) => bomWithout(order, ["itemCode"]));
    rfMaster.version += 1;
    for (const list of RF_LISTS) {
      rfMaster[list] = d[list].sort(rfSorter(list));
      rfMaster.versions[list] = Object.fromEntries(rfMaster[list].map((record) => [RF_ID[list](record), rfMaster.version]));
    }
    rfMaster.floorSeeded = rfFloor;
    rfPersist();
    rfDemoBomItems(items);
  }
  // ?rfflow=1 (ข้อมูลสมมติ · สร้างครั้งเดียวต่อชุดข้อมูล ด้วย action จริงของ modules/rubberflow-actions.js): แทนใบสั่งผลิตและล็อตทั้งหมดด้วยงานที่เดินได้ครบตั้งแต่เบิกเคมีถึงส่งมอบ
  //   DM03 มีใบครบทุกขั้น (ตากหลังขั้น 1 และ 2 · ขั้น 2 เครื่องไม่เกินที่กำหนด · สี · ขั้นที่ 3 ก่อนฉีด · Oven ต่อด้วย HCM) ใบเบิกมีชุดค้างอยู่ทุกขั้น หนึ่งชุดถูกกักเพราะเครื่องร้อนเกิน และยังเบิกเพิ่มได้
  //   DM07 ไม่มีใบ (ใช้ค่าของสูตร ยืนยันเคมีขั้นที่ 3 ตอนฉีด) · DM08 มีใบสองสี เลือกสีตอนผสม · DM04 ใบบอกไม่ผสมสี
  function rfFlowScenario() {
    if (!rfFlow || rfMaster.flowSeeded) return;
    const A = globalThis.MNP_RUBBERFLOW_ACTIONS;
    const R = globalThis.MNP_RUBBERFLOW_RULES;
    const base = rfMaster.recipes.find((row) => row.id === "DEMO-W01" && row.status === "approved");
    if (!A || !R || !base) return;
    const work = ["orders", "requisitions", "lots", "transfers", "fgBoxes", "qcRecords", "ncrs"];
    const d = { ...clone(Object.fromEntries(RF_LISTS.map((list) => [list, work.includes(list) ? [] : rfMaster[list]]))), counters: {}, users: [], audit: [] };
    const user = { name: "สมชาย หน้างาน" };
    const at = (hoursAgo) => ({ now: startedAt - hoursAgo * R.HOUR, user, history: true });
    const FULL = "RB-DM03-05-BK01-1200-2-20";
    const NONE = "RB-DM07-01-GN03-300-0-10";
    const PICK = "RB-DM08-05-1000-3-22";
    const PLAIN = "RB-DM04-02-WH01-600-8-16";
    const cabinets = [[86, 4], [90, 4.2], [138, 4.4], [144, 4.4]];
    const mix = { notes: ["ใส่เคมีเมื่อเครื่องถึงอุณหภูมิ", "แบ่งยางก่อนเข้าขั้น 2"], stages: [{ stage: 1, mixerTemp: 78, dumpTemp: 112, mixMin: 4, restHours: 8 }, { stage: 2, mixerMax: 92, mixMin: 5, restHours: 6 }] };
    const step3 = { method: "2 ลูกกลิ้ง", temp: "55", min: "6" };
    const values = (more, extra) => ({ ...rfDemoValues({ plate: "21", rpm: [510, 570], temp: { target: 155, tol: 5 }, min: { target: 90, tol: 5 }, ...more }), ...extra });
    rfDemoAddSheets(d.standards, [
      rfDemoSheet({ id: "STD-FLOW-01", itemCode: "RB-DM03-05-1200-2-20", color: "BK01", values: values({ raw: { th: { target: 2, tol: 0.2 }, w: { target: 20, tol: 0.5 } }, cabinets }, { mix, step3 }) }),
      rfDemoSheet({ id: "STD-FLOW-02", itemCode: PICK, color: "BK01", values: values({ raw: { th: { target: 3, tol: 0.3 } }, cabinets }, { mix, step3 }) }),
      rfDemoSheet({ id: "STD-FLOW-03", itemCode: PICK, color: "WH01", values: values({ raw: { th: { target: 3, tol: 0.3 } } }, { mix, step3 }) }),
      rfDemoSheet({ id: "STD-FLOW-04", itemCode: "RB-DM04-02-600-8-16", color: "WH01", values: values({ raw: { id: { target: 8, tol: 0.4 }, od: { target: 16, tol: 0.4 } } }, { mix: { ...mix, noColor: true }, step3 }) }),
    ]);
    for (const lot of d.materialLots) if (/^(DM-|TMTD)/.test(lot.materialCode)) { lot.qtyKg = (lot.qtyKg || 0) + 20000; lot.rbKg = 20000; }
    // ใบเบิกหนึ่งใบของรหัสยาง · target = เป้าหมายเป็นจำนวนชุด (มากกว่าที่เบิก = ยังเบิกเพิ่มได้)
    const draw = (itemCode, customerPo, batches, dueDays, target = batches) => {
      const orderId = A.createOrder(d, { customer: "ลูกค้าตัวอย่าง ข", customerPo, recipeId: base.id, targetQty: target * 450, color: "ดำ", startDate: startedAt - 2 * DAY, dueDate: startedAt + dueDays * DAY }, at(74));
      Object.assign(d.orders.find((row) => row.id === orderId), { demoItemCode: itemCode, itemCode });
      A.setOrderStatus(d, { id: orderId, status: "released" }, at(73));
      return A.createRequisition(d, { orderId, batches }, at(72));
    };
    const MIXED = { outputKg: 74, scrapKg: 0.4, scrapReason: "เศษติดใบโรเตอร์" };
    const first = (reqId, batchNo, hoursAgo) => A.recordMixing(d, { reqId, batchNo, machine: R.MIX_MACHINE[1], shift: "D", stages: [{ stage: 1, mixerTemp: 78, dumpTemp: 112, mixMin: 4 }] }, at(hoursAgo));
    const second = (reqId, batchNo, hoursAgo, color, patch = {}) => { first(reqId, batchNo, hoursAgo + 9); return A.recordMixing(d, { reqId, batchNo, machine: R.MIX_MACHINE[2], shift: "D", stages: [{ stage: 2, mixerTemp: 88, mixMin: 3, color, ...patch }], ...MIXED }, at(hoursAgo)); };
    const extrude = (sourceLot, hoursAgo, patch) => A.recordExtrusion(d, { sourceLot, useKg: 74, reworkKg: 0, shift: "D", step3: { added: true, method: "2 ลูกกลิ้ง", temp: 55, min: 6 }, goodQty: 420, scrapQty: 6, scrapReason: "เศษช่วงเริ่มเดินเครื่อง", ...patch }, at(hoursAgo));
    const oven = (sourceLot, hoursAgo) => A.recordCuring(d, { sourceLot, useQty: 420, method: "oven", shift: "D", temp: 155, time: 90 }, at(hoursAgo));
    const hcm = (openLot, hoursAgo) => A.recordCuring(d, { openLot, shift: "D", cabinets: cabinets.map(([temp, speed]) => ({ temp, speed })), goodQty: 412, scrapQty: 8, scrapReason: "ฟองอากาศที่ผิว" }, at(hoursAgo));
    const size = { rpm: 510, thickness: 2, width: 20 };
    try {
      const full = draw(FULL, "DEMO-FLOW-SHEET", 8, 3, 11);
      hcm(oven(extrude(second(full, 1, 40, "BK01"), 30, size), 26), 24);
      oven(extrude(second(full, 2, 30, "BK01"), 20, size), 2);
      extrude(second(full, 3, 24, "BK01"), 3, size);
      second(full, 4, 10, "BK01");
      second(full, 5, 4, "BK01", { mixerTemp: 97 });
      first(full, 6, 9);
      first(full, 7, 3);
      const none = draw(NONE, "DEMO-FLOW-NOSHEET", 3, 5);
      A.recordMixing(d, { reqId: none, batchNo: 1, machine: R.MIX_MACHINE[1], shift: "D", stages: base.stages, ...MIXED }, at(8));
      draw(PICK, "DEMO-FLOW-COLORS", 2, 6);
      const plain = draw(PLAIN, "DEMO-FLOW-NOCOLOR", 2, 7);
      second(plain, 1, 12);
      first(plain, 2, 10);
    } catch (error) {
      warnOnce("rf-flow", `[pilot harness] สร้างข้อมูล ?rfflow=1 ไม่ได้: ${error.message}`);
      return;
    }
    d.orders = d.orders.map((order) => bomWithout(order, ["itemCode"]));
    rfMaster.version += 1;
    for (const list of RF_LISTS) {
      rfMaster[list] = d[list].sort(rfSorter(list));
      rfMaster.versions[list] = Object.fromEntries(rfMaster[list].map((record) => [RF_ID[list](record), rfMaster.version]));
    }
    rfMaster.flowSeeded = true;
    rfPersist();
    rfDemoBomItems([[FULL, "ยางขอบประตูสาธิต DM03 ดำ 2 x 20"], [NONE, "ยางกลมตันสาธิต DM07 เขียว Ø10"], [PICK, "โปรไฟล์ยางสาธิต DM08 (หลายสี)"], [PLAIN, "ท่อยางสาธิต DM04 ไม่ผสมสี Ø16 รู 8"]]);
  }
  // ?rfstd=N (ข้อมูลสมมติ · สร้างครั้งเดียวต่อจำนวน · สุ่มแบบกำหนดเมล็ด ได้ชุดเดิมทุกครั้ง): เติมใบมาตรฐาน N ใบไว้ลองรายการใบที่ปริมาณจริง
  //   ร่างครบ / ร่างขาดช่อง / ร่างมีปัญหาจากการนำเข้า / ใช้งาน / Rev. เก่าเลิกใช้ / ใบเฉพาะลูกค้า / ร่างซ้ำของรหัสเดียวกัน / รหัสที่ BOM ยังไม่มี
  function rfStdScenario() {
    if (rfStdCount === null || rfMaster.stdSeeded === rfStdCount) return;
    const R = globalThis.MNP_RUBBERFLOW_RULES;
    if (!R) return;
    let seed = 20270310;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min, max) => min + Math.floor(random() * (max - min + 1));
    const one = (list) => list[int(0, list.length - 1)];
    const colors = ["BK01", "RD02", "GN03", "WH01", "OR01", "YE03"];
    const rows = [];
    const items = [];
    const drafted = {};
    const valuesFor = (type) => {
      const size = (target) => (random() < 0.6 ? { target, tol: one([0.2, 0.3, 0.5]) } : { target });
      const profile = random() < 0.5 ? { od: size(int(20, 60)) } : { th: size(int(2, 9)) };
      const raw = type === "01" ? { od: size(int(10, 90)) } : type === "02" ? { id: size(int(3, 30)), od: size(int(31, 90)) }
        : type === "05" ? profile : { th: size(int(2, 9)), w: size(int(15, 130)) };
      const cabinets = random() < 0.6 ? [[88, 0], [92, 0], [142, 0], [148, 0]].map(([temp]) => [temp + int(-3, 3), int(30, 50) / 10]) : null;
      const temp = random() < 0.15 ? { min: 90, max: 95 } : { target: one([92, 150, 160, 170]), tol: 5 };
      const min = random() < 0.5 ? { target: one([45, 50, 65, 95]), tol: 5 } : { target: one([45, 50, 65, 95]) };
      return rfDemoValues({ plate: String(int(12, 125)), rpm: random() < 0.2 ? [540, 600] : [one([430, 480, 500, 620])], raw, temp, min, cabinets });
    };
    const add = (sheet) => {
      if (rows.length < rfStdCount) rows.push(rfDemoSheet({ ...sheet, id: `STD-GEN-${String(rows.length + 1).padStart(4, "0")}`, days: int(2, 200) }));
    };
    const KINDS = ["ready", "missing", "approved", "issue", "revised", "customer", "twin", "unknown", "ready", "missing", "approved", "ready", "approved", "ready", "missing", "issue", "ready", "approved", "ready", "missing"];
    for (let group = 0; rows.length < rfStdCount; group += 1) {
      const kind = KINDS[group % KINDS.length];
      const compound = `DM0${1 + (group % 9)}`;
      const type = `0${1 + (group % 5)}`;
      const color = colors[group % colors.length];
      // วงนอกเท่าลำดับกลุ่ม: รหัสจึงไม่ซ้ำกัน
      const size = `${100 + ((group * 7) % 29) * 50}-${type === "01" ? 0 : 2 + (group % 13)}-${100 + group}`;
      const itemCode = `RB-${compound}-${type}-${size}`;
      const fullCode = `RB-${compound}-${type}-${color}-${size}`;
      if (kind !== "unknown") items.push([fullCode, `ยางสาธิต ${compound} ${color} ลำดับ ${group + 1}`]);
      if (["ready", "missing", "twin"].includes(kind)) drafted[kind] ??= fullCode;
      const values = valuesFor(type);
      const head = { itemCode, color };
      if (kind === "missing") {
        const drop = one(["plate", "rpm", "min", "temp", "raw", values.hcm ? "speed" : "plate"]);
        if (drop === "plate" || drop === "rpm") delete values.extrusion[drop];
        else if (drop === "raw") values.raw = {};
        else if (drop === "speed") delete values.hcm.cabinets[int(0, 3)].speed;
        else delete values.oven[drop];
        add({ ...head, status: "draft", values });
      } else if (kind === "issue") add({ ...head, status: "draft", values, issues: [{ path: "oven.min", text: "เวลาตู้อบในใบเดิมอ่านได้สองค่า (ตัวอย่าง)" }], source: "นำเข้าตัวอย่าง" });
      else if (kind === "revised") {
        add({ ...head, rev: 1, status: "retired", values: valuesFor(type) });
        add({ ...head, rev: 2, values });
      } else if (kind === "customer") {
        add({ ...head, values });
        add({ ...head, customer: `ลูกค้าตัวอย่าง ${one(["ก", "ข", "ค"])}`, values: valuesFor(type) });
      } else if (kind === "twin") {
        add({ ...head, rev: 1, status: "draft", values, source: "นำเข้าตัวอย่าง" });
        add({ ...head, rev: 2, status: "draft", values: valuesFor(type), source: "นำเข้าตัวอย่าง" });
      } else add({ ...head, status: kind === "approved" ? "approved" : "draft", values });
    }
    rfMaster.version += 1;
    rfMaster.standards = [...rfMaster.standards.filter((row) => !row.id.startsWith("STD-GEN-")), ...rows].sort(rfSorter("standards"));
    for (const row of rows) rfMaster.versions.standards[row.id] = rfMaster.version;
    rfStdOrders(drafted, items);
    rfMaster.stdSeeded = rfStdCount;
    rfPersist();
    rfDemoBomItems(items);
  }
  // ใบสั่งผลิตที่ยังไม่มีใบมาตรฐานของชุด ?rfstd=N (รายการ "ยังไม่มีใบ"): สูงสุด 36 รหัส บางรหัสมีหลายใบสั่งผลิต ไม่ระบุสี หรือเลยกำหนดส่ง + รหัสที่มีแค่ร่าง (พร้อมอนุมัติ / ต้องแก้ / ร่างซ้ำ)
  function rfStdOrders(drafted, items) {
    const A = globalThis.MNP_RUBBERFLOW_ACTIONS;
    const R = globalThis.MNP_RUBBERFLOW_RULES;
    const base = rfMaster.recipes.find((row) => row.id === "DEMO-W01" && row.status === "approved");
    if (!A || !R || !base || rfMaster.orders.some((order) => String(order.customerPo).startsWith("DEMO-STD-"))) return;
    const d = { ...clone(Object.fromEntries(RF_LISTS.map((list) => [list, rfMaster[list]]))), counters: {}, users: [], audit: [] };
    for (const row of d.orders) {
      const match = /^(.+-\d{8})-(\d+)$/.exec(String(row.id));
      if (match) d.counters[match[1]] = Math.max(d.counters[match[1]] ?? 0, Number(match[2]));
    }
    const before = new Set(d.orders.map((order) => order.id));
    const user = { name: RF_DEMO_STD_BY };
    const order = (itemCode, dueDays, { customer = "ก", release = true } = {}) => {
      const now = startedAt - 5 * R.HOUR;
      const id = A.createOrder(d, { customer: `ลูกค้าตัวอย่าง ${customer}`, customerPo: `DEMO-STD-${d.orders.length - before.size + 1}`, recipeId: base.id, targetQty: 400, color: "ดำ", startDate: startedAt - 20 * DAY, dueDate: startedAt + dueDays * DAY }, { now, user, history: true });
      Object.assign(d.orders.find((row) => row.id === id), { demoItemCode: itemCode });
      if (release) A.setOrderStatus(d, { id, status: "released" }, { now: now + R.HOUR, user, history: true });
    };
    try {
      const colors = ["BK01", "RD02", "GN03", "", "WH01"];
      for (let index = 0; index < Math.min(36, Math.round(rfStdCount / 4)); index += 1) {
        const type = `0${1 + (index % 5)}`;
        const code = ["RB", `DM0${1 + (index % 9)}`, type, colors[index % colors.length], 200 + ((index * 11) % 17) * 100, type === "01" ? 0 : 2 + (index % 9), 2000 + index].filter((part) => part !== "").join("-");
        items.push([code, `ยางสาธิตที่ยังไม่มีใบ ลำดับ ${index + 1}`]);
        const dueDays = ((index * 7) % 41) - 2;
        for (let copy = 0; copy < (index % 6 === 0 ? 3 : 1); copy += 1) order(code, dueDays + copy * 4, { customer: ["ก", "ข", "ค"][(index + copy) % 3], release: index % 4 !== 3 });
      }
      [drafted.ready, drafted.missing, drafted.twin].filter(Boolean).forEach((code, index) => order(code, 3 + index * 2));
    } catch (error) {
      warnOnce("rf-std", `[pilot harness] สร้างใบสั่งผลิตของ ?rfstd ไม่ได้: ${error.message}`);
      return;
    }
    rfMaster.orders = d.orders.map((row) => bomWithout(row, ["itemCode"])).sort(rfSorter("orders"));
    for (const row of rfMaster.orders) if (!before.has(row.id)) rfMaster.versions.orders[row.id] = rfMaster.version;
  }
  // ?rfmix=1 (ข้อมูลสมมติ · สร้างครั้งเดียวต่อชุดข้อมูล ด้วย action จริงของ modules/rubberflow-actions.js):
  //   สูตร DEMO-MIX4 มีค่ามาตรฐานครบ 4 ส่วน + ใบเบิก 3 ชุดที่ผสมแล้วชุดที่ 1 · ใบเบิก 2 ชุดของ DEMO-W01 (มีค่าเฉพาะขั้น 1 และ 2)
  //   WO ที่ยกเลิกพร้อมใบเบิกที่ผสมไปแล้ว 1/3 ชุด (คืนได้เฉพาะส่วนที่ยังไม่ผสม) · ล็อตเดิมที่บันทึกทั้งใบ (2 ชุด) · WO ที่ปิดแล้วพร้อมใบเบิกที่ผสมไป 1/3 ชุด
  function rfMixScenario() {
    if (!rfMix || rfMaster.mixSeeded) return;
    const A = globalThis.MNP_RUBBERFLOW_ACTIONS;
    const R = globalThis.MNP_RUBBERFLOW_RULES;
    const base = rfMaster.recipes.find((row) => row.id === "DEMO-W01" && row.status === "approved");
    if (!A || !R || !base) return;
    const d = { ...clone(Object.fromEntries(RF_LISTS.map((list) => [list, rfMaster[list]]))), counters: {}, users: [], audit: [] };
    // เลขเอกสารของโหมดสาธิตนับจาก counters: ตั้งต้นที่เลขสูงสุดที่มีอยู่ ไม่ให้ซ้ำของเดิม
    for (const row of [...d.orders, ...d.requisitions, ...d.lots]) {
      const match = /^(.+-\d{8})-(\d+)$/.exec(String(row.id));
      if (match) d.counters[match[1]] = Math.max(d.counters[match[1]] ?? 0, Number(match[2]));
    }
    const user = { name: "สมชาย วางแผน" };
    const at = (hoursAgo) => ({ now: startedAt - hoursAgo * R.HOUR, user, history: true });
    const standards = [{ stage: 0, mixMin: 12 }, { stage: 1, mixerTemp: 80, dumpTemp: 115, mixMin: 3 }, { stage: 2, mixerTemp: 90, dumpTemp: 140, mixMin: 2 }, { stage: 3, mixerTemp: 60, dumpTemp: 95, mixMin: 2 }];
    if (!d.recipes.some((row) => row.id === "DEMO-MIX4")) d.recipes.push({ ...clone(base), id: "DEMO-MIX4", revision: 1, stages: standards });
    const requisitionFor = (recipeId, customerPo, batches, hoursAgo) => {
      const orderId = A.createOrder(d, { customer: "บจก. สาธิตผสมยาง", customerPo, recipeId, targetQty: batches * 450, color: "ดำ", startDate: startedAt - DAY, dueDate: startedAt + 7 * DAY }, at(hoursAgo + 2));
      A.setOrderStatus(d, { id: orderId, status: "released" }, at(hoursAgo + 1.5));
      return { orderId, reqId: A.createRequisition(d, { orderId, batches }, at(hoursAgo)) };
    };
    const mixFirst = (reqId, hoursAgo) => A.recordMixing(d, { reqId, batchNo: 1, machine: R.MIX_MACHINE[1], shift: "D", stages: standards, outputKg: 74, scrapKg: 0.4, scrapReason: "เศษติดใบโรเตอร์" }, at(hoursAgo));
    try {
      mixFirst(requisitionFor("DEMO-MIX4", "DEMO-MIX-3", 3, 6).reqId, 5);
      requisitionFor("DEMO-W01", "DEMO-MIX-12", 2, 4);
      const stopped = requisitionFor("DEMO-MIX4", "DEMO-MIX-CANCEL", 3, 30);
      mixFirst(stopped.reqId, 29);
      Object.assign(d.orders.find((row) => row.id === stopped.orderId), { status: "cancelled", cancelledAt: startedAt - 2 * R.HOUR });
      const old = requisitionFor("DEMO-W01", "DEMO-MIX-OLD", 2, 50);
      const key = `MX-${R.ymd(startedAt - 49 * R.HOUR)}`;
      const lotId = `${key}-${String((d.counters[key] ?? 0) + 1).padStart(2, "0")}`;
      d.lots.push({
        id: lotId, stage: "mixing", orderId: old.orderId, recipeId: "DEMO-W01", uom: "kg", machine: "BM-02 Banbury 110L", shift: "D",
        sources: [{ type: "requisition", id: old.reqId }], params: { stages: standards.slice(1, 3), batches: 2 }, goodQty: 149, scrapQty: 0.8, scrapReason: "เศษติดใบโรเตอร์",
        qc: "pass", holdReasons: [], transferredQty: 0, createdAt: startedAt - 49 * R.HOUR, operator: user.name, readyAt: startedAt - 45 * R.HOUR,
      });
      Object.assign(d.requisitions.find((row) => row.id === old.reqId), { status: "consumed", consumedBy: lotId });
      Object.assign(d.orders.find((row) => row.id === old.orderId), { status: "in_progress" });
      // WO ที่ปิดแล้วทั้งที่ยังเหลือ 2 ชุดไม่ได้ผสม: ใบคลัง RB คืนเข้าคลัง RB ได้
      const closed = requisitionFor("DEMO-MIX4", "DEMO-MIX-CLOSED", 3, 26);
      mixFirst(closed.reqId, 25);
      Object.assign(d.orders.find((row) => row.id === closed.orderId), { status: "completed", completedAt: startedAt - 3 * R.HOUR });
    } catch (error) {
      warnOnce("rf-mix", `[pilot harness] สร้างข้อมูล ?rfmix=1 ไม่ได้: ${error.message}`);
      return;
    }
    rfMaster.version += 1;
    for (const list of RF_LISTS) {
      const before = new Map(rfMaster[list].map((record) => [RF_ID[list](record), JSON.stringify(record)]));
      for (const record of d[list]) if (before.get(RF_ID[list](record)) !== JSON.stringify(record)) rfMaster.versions[list][RF_ID[list](record)] = rfMaster.version;
      rfMaster[list] = d[list].sort(rfSorter(list));
    }
    rfMaster.mixSeeded = true;
    rfPersist();
  }
  // ?ganttdemo=1 (แผนผลิต เฟส 4 M1): สารเร่ง TMTD ในมือเหลือ 2.8 kg (ล็อตแรก · ล็อตอื่นว่าง) = งาน RB ที่เริ่มทีหลังในแผนได้ไม่ครบ (เครื่องหมายวัตถุดิบไม่พอ) · ครั้งเดียวต่อชุดข้อมูล (ตัวเลขสมมติ)
  function rfGanttShortage() {
    if (!ganttDemo || rfMaster.ganttShortSeeded) return;
    const lots = rfMaster.materialLots.filter((lot) => lot?.materialCode === "TMTD").sort(rfSorter("materialLots"));
    if (!lots.length) return;
    rfMaster.version += 1;
    lots.forEach((lot, index) => {
      lot.qtyKg = index === 0 ? 2.8 : 0;
      lot.rbKg = 0;
      rfMaster.versions.materialLots[RF_ID.materialLots(lot)] = rfMaster.version;
    });
    rfMaster.ganttShortSeeded = true;
    rfPersist();
  }
  function rfPersist() {
    try { storage?.setItem?.(RF_KEY, JSON.stringify(rfMaster)); } catch { warnOnce("rf-storage", "[pilot harness] เก็บข้อมูล RubberFlow ลง storage ไม่ได้ ข้อมูลอยู่ในหน่วยความจำของหน้านี้เท่านั้น"); }
  }
  // itemCode ของ WO (private.rf_order_item_code · 20270308010000): รหัสยางของงาน BOM ที่ผูก · ไม่มีงาน = รหัสสินค้าของใบ · คิดตอนอ่าน ไม่เก็บ
  // demoItemCode = ของชุดสาธิตเท่านั้น (แทนงาน BOM ให้ WO สาธิตของสูตรเดียวกันเป็นคนละรหัสยาง)
  const rfItemCode = (order) => { const job = rfLinkedJob(order); return (job ? job.itemCode : order?.demoItemCode || order?.productCode) || null; };
  // รหัสยาง (ไม่รวมสี) ที่มีใน BOM: ใช้ตอนอนุมัติใบมาตรฐานและบอก unknownCode ตอนส่งให้หน้า
  const rfKnownStdCodes = () => {
    const R = globalThis.MNP_RUBBERFLOW_RULES;
    return new Set(R ? (bomLoad().items ?? []).filter((item) => item.kind === "RB").map((item) => R.stdCode(item.code).code) : []);
  };
  const rfOut = (list, rows) => {
    if (list === "orders") return rows.map((order) => { const itemCode = rfItemCode(order); return itemCode ? { ...order, itemCode } : order; });
    if (list !== "standards" || !rows.length) return rows;
    const known = rfKnownStdCodes();
    return rows.map((row) => { const out = bomWithout(row, ["unknownCode"]); return known.has(out.itemCode) ? out : { ...out, unknownCode: true }; });
  };
  const rfView = (current) => ({ version: current.version, epoch: current.epoch, ...Object.fromEntries(RF_LISTS.map((list) => [list, rfOut(list, clone(current[list]).sort(rfSorter(list)))])) });
  function rfDelta(current, since) {
    const changes = {};
    for (const list of RF_LISTS) {
      const upsert = current[list].filter((row) => (current.versions[list][RF_ID[list](row)] ?? 0) > since).sort(rfSorter(list));
      changes[list] = { upsert: rfOut(list, clone(upsert)), delete: [] };
    }
    return { version: current.version, epoch: current.epoch, changes };
  }
  const rfIsRb = (actor) => actor.dept === "RB";
  const rfIsHead = (actor) => (rfIsRb(actor) && ["department_manager", "assistant_department_manager"].includes(actor.role)) || ["assistant_factory_manager", "factory_manager", "general_manager", "admin"].includes(actor.role);
  const rfText = (value, max, code) => { const text = String(value ?? "").trim(); if (!text || text.length > max) fail(code); return text; };
  // สูตรผสมสองขั้น (ตรงกับ rf_save_recipes): แต่ละบรรทัดวัตถุดิบมี stage 1|2 (ไม่ระบุ = 1) และ stages = [{stage 1}, {stage 2}] (mixerTemp °C, dumpTemp °C, mixMin นาที)
  // rfCanonRecipe ทำให้สำเนาที่ client ส่งเทียบกับที่เก็บได้ (เติม stage ของบรรทัด เรียง stages ตามขั้น รหัสสินค้าว่าง = "")
  const rfCanonRecipe = (record) => {
    const out = clone(record);
    if (Array.isArray(out.items)) out.items = out.items.map((item) => (item && typeof item === "object" && !Array.isArray(item) ? { ...item, stage: item.stage ?? 1 } : item));
    // ขั้นเตรียมวัตถุดิบ (0) เก็บแค่เวลา (และเวลาตาก): ช่องอื่นในแถวนั้นเมิน · restHours ว่าง = ไม่ได้ตั้ง
    if (Array.isArray(out.stages)) {
      out.stages = out.stages.map((row) => {
        if (!rfPlain(row)) return row;
        const kept = row.stage === 0 ? { stage: 0, mixMin: row.mixMin, restHours: row.restHours } : { ...row };
        if (kept.restHours === undefined || kept.restHours === null) delete kept.restHours;
        return kept;
      }).sort((a, b) => Number(a?.stage) - Number(b?.stage));
      // ตั้งตากแยกขั้น (20270309010000): เวลาตากของสูตร = ของขั้นสุดท้าย (ค่าที่ client ส่งไม่ใช้)
      if (out.stages.length && out.stages.every((row) => row?.restHours !== undefined)) out.restHours = out.stages.at(-1).restHours;
    }
    if (out.productCode === undefined || out.productCode === null) out.productCode = "";
    else if (typeof out.productCode === "string") out.productCode = out.productCode.trim();
    // สเปกการฉีด (20261129010000): null / {} = ไม่มีสเปก ไม่เก็บช่องนี้ (ตรงกับ private.rf_parse_extrusion_spec ที่คืน null และ rf_records ที่ไม่ส่งช่องว่าง)
    if (out.extrusionSpec === null || (out.extrusionSpec && typeof out.extrusionSpec === "object" && !Array.isArray(out.extrusionSpec) && !Object.keys(out.extrusionSpec).length)) delete out.extrusionSpec;
    return out;
  };
  // รูปของสเปกการฉีด: object ที่มีเฉพาะ thickness / width / weightPerM แต่ละตัว { target > 0, tol >= 0 } ไม่เกิน 1,000,000 ไม่มีช่องอื่น (ผิด = RF_INVALID_RECIPE)
  const RF_EXTRUSION_KEYS = ["thickness", "width", "weightPerM"];
  const rfPlain = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  // การอบของล็อต / ขั้นที่ไม่มีคีย์ std (บันทึกก่อนใบมาตรฐาน · ใช้ตอนแก้ไขเท่านั้น): params มี method (oven|hcm) = ตัดสินด้วยสเปกเดิมของรหัสยาง (cureSpecs) ตามวิธี (ไม่มีสเปก = ไม่กัก)
  // ไม่มี method = ล็อตเก่า ตัดสินด้วยค่ากลางเดิม และต้องมีความดัน · Oven ไม่มีความดัน · เวลา Oven เป็นนาที HCM เป็นวินาที
  const RF_CURE_KEYS = { oven: ["temp", "time"], hcm: ["temp", "time", "pressure"] };
  const RF_OLD_CURE = { temp: { target: 200, tol: 6 }, time: { target: 150, tol: 10 }, pressure: { target: 150, tol: 15 } };
  const rfCureMethod = (value) => (typeof value === "string" && Object.hasOwn(RF_CURE_KEYS, value) ? value : null);
  // เหตุผลกักของค่าอบหนึ่งขั้น: ล็อตที่มีวิธีอบบอกช่วงที่ยอมรับด้วย (label = "Oven " / "HCM " ของล็อตสองขั้น) · ล็อตเก่าไม่มีวิธีอบ = ค่ากลางและข้อความเดิม
  const rfCureReasons = (params, methodSpec, label = "") => {
    const method = rfCureMethod(params.method);
    const spec = method ? methodSpec ?? {} : RF_OLD_CURE;
    const text = { temp: (v) => `อุณหภูมิอบ ${v} °C นอกสเปก`, time: (v) => `เวลาอบ ${v} ${method === "oven" ? "นาที" : "s"} นอกสเปก`, pressure: (v) => `ความดัน ${v} bar นอกสเปก` };
    return RF_CURE_KEYS[method ?? "hcm"].filter((key) => spec[key] && Math.abs(params[key] - spec[key].target) > spec[key].tol + 1e-9)
      .map((key) => `${label}${text[key](params[key])}${method ? ` ${spec[key].target}±${spec[key].tol}` : ""}`);
  };
  // ค่าอบหนึ่งขั้นตามวิธี (ตรงกับ private.rf_cure_step): เก็บเฉพาะค่าของวิธีนั้น (Oven ไม่มีความดัน) พร้อมเหตุผลกัก
  const rfCureStep = (method, sent, methodSpec, label = "") => {
    if (!rfCureMethod(method)) fail("RF_INVALID_LOT");
    const params = { method };
    for (const key of RF_CURE_KEYS[method]) {
      const value = sent[key];
      if (typeof value !== "number" || !(value >= 0 && value <= 1e6)) fail("RF_INVALID_LOT");
      params[key] = value;
    }
    return { params, reasons: rfCureReasons(params, methodSpec, label) };
  };
  // ช่องที่ระบบเติมและผู้บันทึกไม่ได้แก้ (ตรงกับ private.rf_auto_keys): เก็บเฉพาะช่องที่ค่ายังเท่าค่ามาตรฐานจริง · ไม่มี = ไม่มีคีย์ auto
  const rfAutoKeys = (auto, values, std, keys) => {
    const list = Array.isArray(auto) ? keys.filter((key) => auto.includes(key) && std?.[key] !== undefined && values[key] === std[key]) : [];
    return list.length ? { auto: list } : {};
  };
  // ขั้นที่ถูกแก้ไข (ตรงกับ private.rf_merge_step): ค่าใหม่ทับเดิม คง at by machine shift skipRest · ช่องที่ค่าเปลี่ยนออกจาก auto
  const rfMergeStep = (old, fresh) => {
    const auto = Array.isArray(old?.auto) ? old.auto.filter((key) => old[key] === fresh[key]) : [];
    return { ...bomWithout({ ...(old ?? {}), ...fresh }, ["auto"]), ...(auto.length ? { auto } : {}) };
  };
  // รอบแม่พิมพ์ / สายอบของล็อตอบ (ตรงกับ private.rf_cure_shots): ขั้นเดียว = ดี + เสีย · สองขั้น: Oven = ยอดที่เข้า HCM = ดี + เสีย
  const rfCureShots = (lot, molds) => {
    const out = new Map();
    if (lot?.stage !== "curing") return out;
    const done = (lot.goodQty || 0) + (lot.scrapQty || 0);
    const parts = Array.isArray(lot.params?.steps) ? lot.params.steps.map((step) => [step.moldId, step.method === "oven" ? Number(lot.sources?.[0]?.qty) || 0 : done]) : [[lot.moldId, done]];
    for (const [moldId, qty] of parts) {
      const mold = molds.find((item) => item.id === moldId);
      if (mold) out.set(moldId, (out.get(moldId) ?? 0) + Math.ceil(qty / (mold.perCycle || 1)));
    }
    return out;
  };
  // ปรับรอบใช้งานตามส่วนต่างของล็อตก่อนและหลัง (ก่อน null = ล็อตใหม่ · หลัง null = ยกเลิก) ไม่ต่ำกว่า 0
  const rfCureUsage = (molds, before, after, stampVersion) => {
    const diff = rfCureShots(after, molds);
    for (const [moldId, shots] of rfCureShots(before, molds)) diff.set(moldId, (diff.get(moldId) ?? 0) - shots);
    for (const [moldId, delta] of diff) {
      if (!delta) continue;
      const mold = molds.find((item) => item.id === moldId);
      mold.usageSinceClean = Math.max(0, Math.round((mold.usageSinceClean + delta) * 1000) / 1000);
      mold.totalUsage = Math.max(0, Math.round((mold.totalUsage + delta) * 1000) / 1000);
      stampVersion("molds", moldId);
    }
  };
  // ---- ใบมาตรฐานการผลิต (20270310010000 · ตรงกับ private.rf_parse_standard / rf_save_standard / rf_approve_standards / rf_save_standard_tols / rf_lot_std) ----
  // กติกาของใบ (รหัส สี ช่องที่ขาด สเปกที่เก็บกับล็อต ข้อความกัก) ใช้ modules/rubberflow-rules.js ตัวเดียวกับหน้า
  const RF_STD_TOL_KEYS = ["ovenMin", "hcmLow", "hcmHigh", "raw"];
  const RF_STD_LOT_KEYS = ["rpm", "innerDia", "outerDia", "thickness", "width", "weightPerM"];
  const rfStdBad = () => fail("RF_INVALID_STANDARD");
  // อ่านข้อความแบบ private.bom_text: ไม่มี / null = "" · ไม่ใช่ข้อความ = ผิด · ตัดเฉพาะช่องว่างหัวท้าย (btrim)
  const rfBomText = (value, max, min, code = "RF_INVALID_STANDARD") => {
    const text = value === undefined || value === null ? "" : typeof value === "string" ? value.replace(/^ +| +$/g, "") : fail(code);
    const length = [...text].length;
    if (length < min || length > max) fail(code);
    return text;
  };
  const rfSquash = (text) => text.replace(/\s+/g, " ").replace(/^ | $/g, "");
  const rfStdNode = (node, keys) => {
    if (node === undefined || node === null) return {};
    if (!rfPlain(node)) rfStdBad();
    const entries = Object.entries(node).filter(([, value]) => value !== undefined);
    if (entries.some(([key]) => !keys.includes(key))) rfStdBad();
    return Object.fromEntries(entries);
  };
  const rfStdList = (node, max) => {
    if (node === undefined || node === null) return [];
    if (!Array.isArray(node) || node.length > max) rfStdBad();
    return node;
  };
  // ค่ามาตรฐานต้องมากกว่า 0 (ค่าเผื่อเป็น 0 ได้) · ไม่ส่ง = null
  const rfStdNum = (value, zero = false) => {
    if (value === undefined || value === null) return null;
    if (typeof value !== "number" || !(value >= 0 && value <= 1e6) || (!zero && value === 0)) rfStdBad();
    return value;
  };
  const rfCompact = (row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== undefined));
  const rfFilled = (row) => (Object.keys(row).length ? row : null);
  const rfStdTexts = (node, keys) => Object.fromEntries(keys.map((key) => [key, rfBomText(node[key], 200, 0)]).filter(([, text]) => text));
  // {target, tol?} หรือ {min, max} (min < max) · ไม่ส่ง = null
  const rfStdPair = (node) => {
    const row = rfStdNode(node, ["target", "tol", "min", "max"]);
    const target = rfStdNum(row.target);
    const min = rfStdNum(row.min);
    const max = rfStdNum(row.max);
    const tol = rfStdNum(row.tol, true);
    if (!Object.keys(row).length) return null;
    if (target !== null && min === null && max === null) return rfCompact({ target, tol });
    if (target === null && tol === null && min !== null && max !== null && min < max) return { min, max };
    return rfStdBad();
  };
  const rfParseStandard = (values) => {
    const all = rfStdNode(values, ["mix", "step3", "extrusion", "raw", "oven", "hcm"]);
    const mix = rfStdNode(all.mix, ["notes", "stages", "noColor"]);
    if (![undefined, null, true, false].includes(mix.noColor)) rfStdBad();
    const step3 = rfStdNode(all.step3, ["method", "temp", "min", "note"]);
    const ext = rfStdNode(all.extrusion, ["screen", "chiller", "water", "plate", "shaft", "head", "rpm"]);
    const raw = rfStdNode(all.raw, ["id", "od", "th", "w"]);
    const oven = rfStdNode(all.oven, ["temp", "min", "tray"]);
    const hcm = rfStdNode(all.hcm, ["cabinets", "strands", "exitSize"]);
    const notes = rfStdList(mix.notes, 12).map((note) => rfBomText(note, 200, 0)).filter(Boolean);
    const stages = [];
    for (const item of [...rfStdList(mix.stages, 2)].sort((a, b) => String(a?.stage).localeCompare(String(b?.stage)))) {
      const row = rfStdNode(item, ["stage", "mixerTemp", "mixerMax", "dumpTemp", "mixMin", "restHours"]);
      if (![1, 2].includes(row.stage) || stages.some((entry) => entry.stage === row.stage)) rfStdBad();
      const one = rfCompact({ mixerTemp: rfStdNum(row.mixerTemp), mixerMax: rfStdNum(row.mixerMax), dumpTemp: rfStdNum(row.dumpTemp), mixMin: rfStdNum(row.mixMin), restHours: rfStdNum(row.restHours, true) });
      // อุณหภูมิเครื่องสูงสุดมีเฉพาะขั้น 2 · เวลาตากไม่เกิน 1,000 ชม.
      if ((one.mixerMax !== undefined && (row.stage !== 2 || one.mixerTemp > one.mixerMax)) || one.restHours > 1000) rfStdBad();
      if (Object.keys(one).length) stages.push({ ...one, stage: row.stage });
    }
    const water = rfStdList(ext.water, 3).map((text) => rfBomText(text, 200, 0));
    if (water.length !== 0 && water.length !== 3) rfStdBad();
    const rpm = rfStdList(ext.rpm, 4).map((value) => rfStdNum(value) ?? rfStdBad());
    let cabinets = null;
    if (Object.keys(hcm).length) {
      if (rfStdList(hcm.cabinets, 4).length !== 4) rfStdBad();
      cabinets = hcm.cabinets.map((item) => {
        const row = rfStdNode(item, ["temp", "speed"]);
        return rfCompact({ temp: rfStdPair(row.temp), speed: rfStdNum(row.speed) });
      });
    }
    return rfCompact({
      mix: rfFilled(rfCompact({ notes: notes.length ? notes : null, stages: stages.length ? stages : null, noColor: mix.noColor === true ? true : null })),
      step3: rfFilled(rfStdTexts(step3, ["method", "temp", "min", "note"])),
      extrusion: rfFilled({ ...rfStdTexts(ext, ["screen", "chiller", "plate", "shaft", "head"]), ...rfCompact({ water: water.some(Boolean) ? water : null, rpm: rpm.length ? rpm : null }) }),
      raw: rfFilled(rfCompact(Object.fromEntries(["id", "od", "th", "w"].map((key) => [key, rfStdPair(raw[key])])))),
      oven: rfFilled({ ...rfStdTexts(oven, ["tray"]), ...rfCompact({ temp: rfStdPair(oven.temp), min: rfStdPair(oven.min) }) }),
      hcm: cabinets ? { ...rfStdTexts(hcm, ["strands", "exitSize"]), cabinets } : null,
    });
  };
  // คำสั่งของใบมาตรฐาน (สิทธิ์ระดับคำสั่งตรวจใน app_rf_save ก่อนแล้ว) · เขียนลง next โดยตรง · meta = ข้อมูล audit ที่เซิร์ฟเวอร์เขียนจากค่าที่เก็บ
  function rfStandardCommand({ R, action, changes, next, actor, at, draft, setTol, stale, stampVersion, meta }) {
    const failFor = (list, id, code) => fail(stale(list, id) ? "RF_STALE" : code);
    const keyOf = (row) => `${row.itemCode}|${R.nameKey(row.color)}|${R.nameKey(row.customer)}`;
    if (action === "saveStandardTol") {
      const seen = [];
      for (const row of changes.standardTols?.upsert ?? []) {
        if (!rfPlain(row)) rfStdBad();
        const id = rfBomText(row.id, 20, 1);
        if (!RF_STD_TOL_KEYS.includes(id) || seen.includes(id)) rfStdBad();
        seen.push(id);
        const tol = rfStdNum(row.tol, true);
        const index = next.standardTols.findIndex((item) => item.id === id);
        const old = next.standardTols[index] ?? null;
        if ((old?.tol ?? null) === tol) continue;
        if (old && stale("standardTols", id)) fail("RF_STALE");
        const out = { id, tol, history: [...(old?.history ?? []), { tol, by: actor.name, at }].slice(-50), updatedAt: at, updatedBy: actor.name };
        if (old) next.standardTols[index] = out; else next.standardTols.push(out);
        (meta.standard_tols ??= []).push({ tolerance: id, before: old?.tol ?? null, after: tol });
        stampVersion("standardTols", id);
      }
      return;
    }
    const rows = changes.standards?.upsert ?? [];
    if (action === "approveStandards") {
      const ids = [];
      for (const row of rows) {
        if (!rfPlain(row)) rfStdBad();
        if (row.status !== "approved") continue;
        const id = rfBomText(row.id, 60, 1);
        if (ids.includes(id)) rfStdBad();
        ids.push(id);
      }
      if (!ids.length) rfStdBad();
      if (ids.length > 500) fail("RF_TOO_MANY");
      const known = rfKnownStdCodes();
      for (const id of ids) {
        const sheet = next.standards.find((item) => item.id === id) ?? rfStdBad();
        if (sheet.status !== "draft") failFor("standards", id, "RF_INVALID_TRANSITION");
        if (stale("standards", id)) fail("RF_STALE");
        if (R.standardGaps({ ...sheet, unknownCode: !known.has(sheet.itemCode) }).length) rfStdBad();
        const twins = next.standards.filter((item) => item.id !== id && ["approved", "draft"].includes(item.status) && keyOf(item) === keyOf(sheet));
        const live = twins.find((item) => item.status === "approved");
        if (live && live.rev > sheet.rev) failFor("standards", live.id, "RF_REVISION_ORDER");
        for (const item of twins) {
          Object.assign(item, { status: "retired", retiredAt: at, updatedAt: at });
          stampVersion("standards", item.id);
        }
        const retired = twins.map((item) => item.id).sort(bomCmp);
        if (retired.some((other) => ids.includes(other))) rfStdBad();
        Object.assign(sheet, { status: "approved", approvedAt: at, approvedBy: actor.name, updatedAt: at });
        stampVersion("standards", id);
        (meta.standards ??= []).push({ id, item: sheet.itemCode, color: sheet.color, customer: sheet.customer, rev: sheet.rev, approved: true, retired });
      }
      return;
    }
    // saveStandard: ร่างหนึ่งใบ · Rev. เซิร์ฟเวอร์ให้เอง
    if (rows.length !== 1 || !rfPlain(rows[0])) rfStdBad();
    const row = rows[0];
    const id = rfBomText(row.id, 60, 1);
    if (!/^STD-[A-Za-z0-9._-]{1,50}$/.test(id)) rfStdBad();
    const itemCode = rfBomText(row.itemCode, 60, 1);
    const parsed = R.stdCode(itemCode);
    if (parsed.code !== itemCode || parsed.color) rfStdBad();
    const color = rfSquash(rfBomText(row.color, 40, 0));
    const customer = rfSquash(rfBomText(row.customer, 120, 0));
    const values = rfParseStandard(row.values);
    const issues = rfStdList(row.issues, 50).map((item) => {
      const node = rfStdNode(item, ["path", "text"]);
      return { path: rfBomText(node.path, 60, 0), text: rfBomText(node.text, 300, 1) };
    });
    const index = next.standards.findIndex((item) => item.id === id);
    const old = next.standards[index] ?? null;
    const sameKey = (item) => keyOf(item) === keyOf({ itemCode, color, customer });
    let prev;
    if (old) {
      if (typeof row.createdAt === "number" && row.createdAt !== old.createdAt) failFor("standards", id, "RF_CONFLICT");
      if (old.status !== "draft") failFor("standards", id, "RF_REVISION_IMMUTABLE");
      if (old.itemCode === itemCode && old.color === color && old.customer === customer && bomCanon(old.values) === bomCanon(values) && bomCanon(old.issues) === bomCanon(issues)) return;
      if (stale("standards", id)) fail("RF_STALE");
      prev = old;
    } else prev = next.standards.find((item) => item.status === "approved" && sameKey(item)) ?? null;
    const oldIssues = old?.issues ?? [];
    if (issues.some((issue) => !oldIssues.some((item) => bomCanon(item) === bomCanon(issue)))) rfStdBad();
    const same = Boolean(old) && sameKey(old);
    const other = same ? null : next.standards.find((item) => item.status === "draft" && item.id !== id && sameKey(item));
    if (other) failFor("standards", other.id, "RF_CONFLICT");
    if (!draft && (!prev || prev.itemCode !== itemCode || prev.color !== color || prev.customer !== customer
      || bomCanon(R.withoutTols(prev.values)) !== bomCanon(R.withoutTols(values)) || bomCanon(oldIssues) !== bomCanon(issues))) fail("RF_FORBIDDEN");
    if (!setTol) {
      const before = new Map(R.standardPairs(prev?.values ?? {}).map((item) => [item.path, item.pair.tol]));
      if (R.standardPairs(values).some(({ path, pair }) => pair.target !== undefined && (pair.tol ?? null) !== (before.get(path) ?? null))) fail("RF_FORBIDDEN");
    }
    const rev = same ? old.rev : next.standards.filter((item) => item.id !== id && sameKey(item)).reduce((max, item) => Math.max(max, item.rev), 0) + 1;
    const fields = { itemCode, color, customer, rev, values, issues, updatedAt: at, updatedBy: actor.name };
    if (old) next.standards[index] = { ...old, ...fields };
    else next.standards.push({ id, status: "draft", source: "", createdAt: at, createdBy: actor.name, ...fields });
    meta.standards = [{ id, item: itemCode, color, customer, rev, before: prev ? clone(prev.values) : null, after: clone(values) }];
    stampVersion("standards", id);
  }
  // ใบของล็อตใหม่หนึ่งขั้น (ตรงกับ private.rf_lot_std): { id, rev, spec } หรือ null · client = { id, rev } ที่ผู้บันทึกเห็นบนจอ ไม่ตรงกับใบที่ใช้จริง = RF_STALE / RF_INVALID_LOT
  // สีที่เลือกเมื่อรหัสยางมีใบหลายสี จำไว้ที่ order.stdColor · used = std ที่ยางนี้ใช้มาแล้ว (ล็อตต้นทาง หรือขั้น Oven ในล็อตเดียวกัน): ใช้สีเดิม = ไม่ทับสีที่ล็อตอื่นแก้ไว้แล้ว
  // part "mixing" (ตรงกับ private.rf_mix_spec): spec = กติกาของชุดผสม ใบก่อน ค่าที่ใบไม่ให้ใช้ของสูตร
  function rfLotStd({ R, next, order, client, part, used, recipe, stale, stampVersion }) {
    let id = null;
    let rev = null;
    if (rfPlain(client)) {
      id = rfBomText(client.id, 60, 1, "RF_INVALID_LOT");
      rev = client.rev ?? null;
      if (rev !== null && (typeof rev !== "number" || !(rev >= 1 && rev <= 9999))) fail("RF_INVALID_LOT");
    } else if (client !== undefined && client !== null) fail("RF_INVALID_LOT");
    const found = R.standardFor(next, { ...order, itemCode: rfItemCode(order) ?? "" }, id);
    if (found.needColor) fail(stale("standards", id) ? "RF_STALE" : "RF_STD_COLOR_REQUIRED");
    const { sheet } = found;
    if ((sheet?.id ?? null) !== id || (sheet?.rev ?? null) !== rev) fail(stale("standards", id) || (sheet && stale("standards", sheet.id)) ? "RF_STALE" : "RF_INVALID_LOT");
    if (!sheet) return null;
    const before = next.standards.find((row) => row.id === used?.id);
    if (found.choices.length > 1 && R.nameKey(order.stdColor) !== R.nameKey(sheet.color) && !(order.stdColor && before && R.nameKey(before.color) === R.nameKey(sheet.color))) {
      order.stdColor = sheet.color;
      stampVersion("orders", order.id);
    }
    return { id: sheet.id, rev: sheet.rev, spec: clone(part === "mixing" ? R.mixSpec(recipe, sheet) : R.standardSpec(sheet.values, R.standardTols(next), part)) };
  }
  const rfMeasure = (value) => (typeof value === "number" && value >= 0 && value <= 1e6 ? value : fail("RF_INVALID_LOT"));
  // ค่าการฉีดของล็อตที่มี std (ตรงกับ private.rf_lot_values): ค่าที่ใบกำหนดบังคับ ที่เหลือไม่บังคับ · รอบเครื่องไม่กัก
  function rfStdExtrusionValues(R, sent, std, use) {
    const rework = sent.reworkKg ?? 0;
    if (typeof rework !== "number" || !(rework >= 0 && rework <= 1e9)) fail("RF_INVALID_LOT");
    const pct = (rework / (use + rework)) * 100;
    if (pct > R.SPECS.extrusion.reworkMaxPct) fail("RF_INVALID_LOT");
    const dims = {};
    for (const key of RF_STD_LOT_KEYS) {
      const value = sent[key];
      if (value === undefined || value === null) { if (std?.spec?.[key] !== undefined) fail("RF_INVALID_LOT"); continue; }
      dims[key] = rfMeasure(value);
    }
    return { params: { reworkKg: rework, reworkPct: +pct.toFixed(2), useKg: use, std, ...dims }, reasons: R.standardHoldReasons("extrusion", dims, std?.spec) };
  }
  // ขั้นที่ 3 ที่บันทึกพร้อมการฉีด (ตรงกับ private.rf_step3_values): ยืนยันว่าใส่เคมีแล้ว วิธี และค่าที่ใบมีตัวเลข · ไม่กักล็อต
  function rfStep3Values(R, sent, want) {
    if (!rfPlain(sent) || sent.added !== true) fail("RF_INVALID_LOT");
    const out = { added: true, method: rfBomText(sent.method, 60, 1, "RF_INVALID_LOT") };
    for (const [key, max] of [["temp", 1000], ["min", 1440]]) {
      const value = sent[key];
      if (value === undefined || value === null) { if (R.step3Asks(want?.[key])) fail("RF_INVALID_LOT"); continue; }
      if (typeof value !== "number" || !(value >= 0 && value <= max) || (key === "min" && value === 0)) fail("RF_INVALID_LOT");
      out[key] = value;
    }
    return out;
  }
  // ค่าอบหนึ่งขั้นของล็อตที่มี std (ตรงกับ private.rf_cure_step): Oven = อุณหภูมิ เวลา · HCM = 4 ตู้ อุณหภูมิ + ความเร็วสายพาน
  function rfStdCureStep(R, method, sent, std, label = "") {
    if (!rfCureMethod(method)) fail("RF_INVALID_LOT");
    let params;
    if (method === "hcm") {
      if (!Array.isArray(sent.cabinets) || sent.cabinets.length !== 4) fail("RF_INVALID_LOT");
      params = { method, cabinets: sent.cabinets.map((cabinet) => ({ temp: rfMeasure(cabinet?.temp), speed: rfMeasure(cabinet?.speed) })), std };
    } else params = { method, temp: rfMeasure(sent.temp), time: rfMeasure(sent.time), std };
    return { params, reasons: R.standardHoldReasons(method, params, std?.spec, label) };
  }
  // ค่า 4 ตู้ที่ถูกแก้ {"hcm.c<ตู้>.temp|speed": [เดิม, ใหม่]} (ล็อตที่ไม่มี cabinets = ไม่มี)
  const rfCabinetChanges = (old, fresh, note) => {
    if (!Array.isArray(old?.cabinets)) return;
    for (const n of [1, 2, 3, 4]) for (const key of ["temp", "speed"]) note(`hcm.c${n}.${key}`, old.cabinets[n - 1]?.[key], fresh?.cabinets?.[n - 1]?.[key]);
  };
  // ค่าอบที่เปลี่ยนแล้วต้องตัดสินใหม่ (ความเร็วสายพานอย่างเดียว = ผลเดิมคงอยู่)
  const RF_CURE_JUDGED = ["temp", "time", "pressure", "oven.temp", "oven.time", "hcm.temp", "hcm.time", "hcm.pressure", "hcm.c1.temp", "hcm.c2.temp", "hcm.c3.temp", "hcm.c4.temp"];
  const rfExtrusionSpecValid = (spec) => rfPlain(spec) && Object.entries(spec).every(([key, row]) => RF_EXTRUSION_KEYS.includes(key) && rfPlain(row)
    && Object.keys(row).every((name) => name === "target" || name === "tol")
    && typeof row.target === "number" && Number.isFinite(row.target) && row.target > 0 && row.target <= 1e6
    && typeof row.tol === "number" && Number.isFinite(row.tol) && row.tol >= 0 && row.tol <= 1e6);
  // ค่าการผสมหนึ่งแถว: ขั้นเตรียมวัตถุดิบ (0) มีแค่เวลา ขั้นอื่นมีอุณหภูมิสองค่าด้วย · keys = ค่าที่ใบมาตรฐานให้กรอก
  const rfStageRowValid = (row, keys = row.stage === 0 ? ["mixMin"] : ["mixerTemp", "dumpTemp", "mixMin"]) => keys.every((key) => {
    const value = row[key];
    return typeof value === "number" && (key === "mixMin" ? value > 0 && value <= 1440 : value >= 0 && value <= 1000);
  });
  // ค่ามาตรฐานของสูตร (20270307010000): 2-4 แถว ขั้น 1 2 บังคับ ขั้น 0 และ 3 ไม่บังคับ ไม่ซ้ำ
  const rfStagesValid = (stages) => {
    if (!Array.isArray(stages) || stages.length < 2 || stages.length > 4 || !stages.every(rfPlain)) return false;
    const numbers = stages.map((row) => row.stage);
    // เวลาตากต่อขั้น (20270309010000): 0-1000 ชม. มีทุกขั้นหรือไม่มีเลย
    const rests = stages.filter((row) => row.restHours !== undefined);
    return numbers.every((stage, index) => [0, 1, 2, 3].includes(stage) && numbers.indexOf(stage) === index)
      && numbers.includes(1) && numbers.includes(2) && stages.every((row) => rfStageRowValid(row))
      && (rests.length === 0 || rests.length === stages.length) && rests.every((row) => typeof row.restHours === "number" && row.restHours >= 0 && row.restHours <= 1000);
  };
  // เวลาตาก (ชม.) หลังขั้นหนึ่ง (ตรงกับ private.rf_stage_rest): สูตรตั้งแยกขั้น = ค่าของขั้น · สูตรเดิม = restHours หลังขั้นสุดท้าย ระหว่างขั้นไม่ตาก
  const rfStageRest = (recipe, stage, last) => {
    const whole = Number(recipe.restHours ?? 4);
    const rows = recipe.stages ?? [];
    if (rows.some((row) => row.restHours !== undefined && row.restHours !== null)) return Number(rows.find((row) => row.stage === stage)?.restHours ?? whole);
    return last ? whole : 0;
  };
  // ค่าที่บันทึกของล็อตผสม (ตรงกับ private.rf_lot_values): batch = ล็อตต่อชุดผสม (ส่วนที่สูตรมีค่ามาตรฐานบังคับ น้ำหนักเทียบต่อชุด) · ไม่ใช่ = ล็อตเดิมทั้งใบ สองขั้น
  // good null = ล็อตที่ยังไม่ครบขั้น: ขั้นท้าย ๆ ยังขาดได้ แต่ข้ามขั้นไม่ได้ · complete = ครบทุกขั้นที่สูตรบังคับ
  // spec = กติกาจากใบมาตรฐานที่เก็บกับล็อต (params.std.spec): มีเฉพาะขั้นและค่าที่ใบกำหนด · ไม่มี = สูตรเหมือนเดิม
  function rfMixValues({ R, recipe, requisition, spec = null, stages, batch, good, scrap }) {
    const standard = (stage) => (spec ? R.mixRow(spec, stage) : (recipe.stages ?? []).find((item) => item.stage === stage) ?? null);
    const allowed = spec ? R.mixSteps(spec) : batch ? R.MIX_PARTS : R.MIX_STAGES;
    const keysOf = (stage) => (spec ? R.mixAsks(standard(stage)) : R.mixKeys(stage));
    if (!Array.isArray(stages) || !stages.every(rfPlain) || (!batch && stages.length !== allowed.length)) fail("RF_INVALID_LOT");
    const numbers = stages.map((row) => row.stage);
    if (!numbers.every((stage, index) => allowed.includes(stage) && numbers.indexOf(stage) === index)) fail("RF_INVALID_LOT");
    const rows = [];
    const reasons = [];
    // ตรวจทีละส่วนตามลำดับ (เหมือนฐานข้อมูล): ข้ามส่วนที่บังคับ / ค่าผิด = RF_INVALID_LOT · ส่งขั้น 1 / 2 ของสูตรที่ไม่มีค่ามาตรฐาน = RF_INVALID_RECIPE
    let gap = false;
    for (const stage of allowed) {
      const row = stages[numbers.indexOf(stage)];
      const std = standard(stage);
      if (!row) {
        if (R.MIX_STAGES.includes(stage) || std) { if (!batch) fail("RF_INVALID_LOT"); gap = true; }
        continue;
      }
      if (gap || !rfStageRowValid(row, keysOf(stage))) fail("RF_INVALID_LOT");
      if (!std && R.MIX_STAGES.includes(stage)) fail("RF_INVALID_RECIPE");
      rows.push(Object.fromEntries([["stage", stage], ...keysOf(stage).map((key) => [key, row[key]])]));
      if (spec) reasons.push(...R.mixHoldReasons(spec, rows.slice(-1)));
      else if (std && stage > 0 && Math.abs(row.dumpTemp - std.dumpTemp) > recipe.dumpTol) reasons.push(`Dump temp ขั้น ${stage} ${row.dumpTemp}°C นอกช่วง ${std.dumpTemp}±${recipe.dumpTol}`);
    }
    if (!rows.length || (gap && good !== null)) fail("RF_INVALID_LOT");
    const issued = requisition.lines.reduce((sum, line) => sum + (line.actualKg ?? 0), 0) / (batch ? requisition.batches : 1);
    if (good !== null && good + scrap > issued + 0.5 + 1e-9) fail("RF_INVALID_LOT");
    return { stages: rows, reasons, complete: !gap };
  }
  // ขั้นผสมที่บันทึกแล้ว + ขั้นใหม่ที่ส่งมา (ตรงกับ private.rf_mix_steps): ขั้นที่เก็บแล้วใช้ค่าเดิมเสมอ · ขั้นใหม่ต้องอยู่หลังและไม่ข้ามขั้น
  // หลายขั้นในคำสั่งเดียวได้เฉพาะเมื่อระหว่างขั้นไม่ต้องตาก (RF_RESTING) · ยังไม่ครบ = ยอดต้องเป็น 0
  // spec = กติกาจากใบมาตรฐานของล็อต (null = สูตร) · ใบกำหนดสี = แถวใหม่ของขั้น 2 ต้องยืนยันสีนั้น
  function rfMixSteps({ R, recipe, requisition, spec = null, stored, sent, good, scrap, stamp }) {
    const restOf = (stage, last) => (spec ? R.mixRest(spec, stage) : rfStageRest(recipe, stage, last));
    const targetsOf = (row) => Object.fromEntries(R.mixAsks(row).map((key) => [key, row[key].target]));
    const old = Array.isArray(stored?.stages) ? stored.stages : [];
    if (!Array.isArray(sent?.stages) || !sent.stages.every((row) => rfPlain(row) && [0, 1, 2, 3].includes(row.stage))) fail("RF_INVALID_LOT");
    const fresh = sent.stages.filter((row) => !old.some((item) => item.stage === row.stage)).sort((a, b) => a.stage - b.stage);
    if (!fresh.length || fresh[0].stage <= Math.max(-1, ...old.map((item) => item.stage))) fail("RF_INVALID_LOT");
    const merged = [...old, ...fresh];
    let values = rfMixValues({ R, recipe, requisition, spec, stages: merged, batch: true, good: null, scrap: 0 });
    if (values.complete) {
      if (good === null) fail("RF_INVALID_LOT");
      values = rfMixValues({ R, recipe, requisition, spec, stages: merged, batch: true, good, scrap });
    } else if (good || scrap) fail("RF_INVALID_LOT");
    const last = fresh.at(-1).stage;
    const stages = values.stages.map((row) => {
      const kept = old.find((item) => item.stage === row.stage);
      if (kept) return kept;
      if (row.stage !== last && restOf(row.stage, false) > 0) fail("RF_RESTING");
      const std = spec ? targetsOf(R.mixRow(spec, row.stage)) : (recipe.stages ?? []).find((item) => item.stage === row.stage);
      const given = fresh.find((item) => item.stage === row.stage);
      const color = row.stage === 2 && spec?.color ? { color: given.color === spec.color ? spec.color : fail("RF_INVALID_LOT") } : {};
      return { ...row, ...color, ...stamp, ...rfAutoKeys(given.auto, row, std, ["mixerTemp", "dumpTemp", "mixMin"]) };
    });
    return { params: { batchNo: stored?.batchNo ?? sent.batchNo, batches: 1, stages }, reasons: values.reasons, complete: values.complete, rest: restOf(last, values.complete) };
  }
  // ค่าการฉีด (ตรงกับ private.rf_lot_values): rework ไม่เกิน 10% · มิติบังคับเฉพาะค่าที่สูตรกำหนดสเปก (ไม่ส่ง = ไม่เก็บ) · เหตุผลกักบอกช่วงที่ยอมรับ
  function rfExtrusionValues(R, sent, spec, use) {
    const rework = sent.reworkKg ?? 0;
    if (typeof rework !== "number" || !(rework >= 0 && rework <= 1e9)) fail("RF_INVALID_LOT");
    const pct = (rework / (use + rework)) * 100;
    if (pct > R.SPECS.extrusion.reworkMaxPct) fail("RF_INVALID_LOT");
    const dims = {};
    for (const key of RF_EXTRUSION_KEYS) {
      const value = sent[key];
      if (value === undefined || value === null) { if (spec[key]) fail("RF_INVALID_LOT"); continue; }
      if (typeof value !== "number" || !(value >= 0 && value <= 1e6)) fail("RF_INVALID_LOT");
      dims[key] = value;
    }
    const reasons = RF_EXTRUSION_KEYS.filter((key) => spec[key] && !R.inSpec(dims[key], { target: spec[key].target, tol: spec[key].tol }))
      .map((key) => `${R.SPECS.extrusion[key].label} ${dims[key]} ${R.SPECS.extrusion[key].unit} นอกสเปก ${spec[key].target}±${spec[key].tol}`);
    return { params: { ...dims, reworkKg: rework, reworkPct: +pct.toFixed(2), useKg: use }, reasons };
  }
  const rfSame = (a, b, owned) => bomCanon(bomWithout(a, owned)) === bomCanon(bomWithout(b, owned));

  // บันทึกการเปลี่ยนแปลงทั้งชุดในธุรกรรมเดียว (ตรงกับ app_rf_save): คืน { next, ops, wrote } โดย ops = งานของ BOM ที่ต้องเขียนต่อเมื่อบันทึกสำเร็จ (ผูกงาน / ป้อนยอดผลิตกลับ / ล้างการผูกตอนยกเลิก)
  // wrote = จำนวนระเบียนที่เขียนจริง (0 = ทุกเรคอร์ดตรงกับที่เก็บ ไม่ต้องเพิ่มเวอร์ชัน)
  // WO ที่ผูกงาน RB ของ BOM: sourceJobId ตรงกับเลขงานในข้อมูล BOM ของโหมดเดียวกัน (bom_jobs ที่ is_test เดียวกัน · mock แยกคีย์ตามโหมดอยู่แล้ว)
  const rfLinkedJob = (order) => (order?.sourceJobId ? bomLoad().jobs.find((job) => job.id === order.sourceJobId) ?? null : null);
  // WO ที่ยกเลิกพร้อมใบที่ฝ่ายวางแผนเลือกหยุด (private.rf_wo_sales_stopped · 20261227010000): WO cancelled ที่ผูกงานของใบ cancelled ทางเลือก stop และเวลายกเลิกตรงกัน
  // RB ยังบันทึกล็อตตกแต่งได้ (ผลผ่านไป sr เท่านั้น) และยอดผลิตของ WO นับเพิ่ม (สถานะคง cancelled) · WO ที่ยกเลิกทางอื่น / ก่อนหน้า = ไม่ใช่
  const rfWoSalesStopped = (wo) => {
    if (!wo || wo.status !== "cancelled" || !wo.sourceJobId || wo.cancelledAt === undefined || wo.cancelledAt === null) return false;
    const master = bomLoad();
    const job = master.jobs.find((row) => row.id === wo.sourceJobId && row.externalRef?.woId === wo.id);
    const owner = job ? master.orders.find((row) => row.id === job.orderId) : null;
    return Boolean(owner) && owner.status === "cancelled" && owner.salesCancelChoice === "stop" && owner.cancelledAt === wo.cancelledAt;
  };
  // แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (RubberFlow batch 1 · ตรงกับสัญญาของ app_rf_save): row = ระเบียนที่เก็บ (แก้ในที่) · sent = แถวที่ client ส่งพร้อมเครื่องหมาย
  // ปลายทางที่ใช้อยู่ = RF_USED_DOWNSTREAM <kind>:<เลขที่> · ยอดใหม่ต่ำกว่าที่ใช้ไปแล้ว = RF_BELOW_USED · ไม่มีค่าที่เปลี่ยน = RF_INVALID_CORRECTION · ตรวจค่าแบบเดียวกับตอนสร้าง (รหัสเดียวกับตอนสร้าง)
  function rfFix({ action, row, sent, reason, at, actor, next, stampVersion, stale, ops, R, round3, transitKg }) {
    const failFor = (list, id, code) => fail(stale(list, id) ? "RF_STALE" : code);
    const cureOf = (lot) => { const code = rfItemCode(next.orders.find((item) => item.id === lot.orderId)); return next.cureSpecs.find((item) => item.id === code)?.cure ?? {}; };
    // ล็อต / ขั้นที่บันทึกตั้งแต่มีใบมาตรฐาน = มีคีย์ std (ค่า null ได้) ตัดสินด้วยสเปกที่เก็บกับล็อต
    const hasStd = (record) => rfPlain(record) && Object.hasOwn(record, "std");
    const by = actor.name;
    const isNum = (value) => typeof value === "number" && Number.isFinite(value);
    const numOf = (value, code) => (isNum(value) ? value : fail(code));
    const same = (a, b) => a === b || ((a ?? null) === null && (b ?? null) === null) || (isNum(a) && isNum(b) && Math.abs(a - b) < 1e-9);
    const downstream = (kind, doc) => fail(`RF_USED_DOWNSTREAM ${kind}:${doc}`);
    const moveUsage = (moldId, delta) => {
      const mold = next.molds.find((item) => item.id === moldId);
      if (!mold || !delta) return;
      mold.usageSinceClean = Math.max(0, round3(mold.usageSinceClean + delta));
      mold.totalUsage = Math.max(0, round3(mold.totalUsage + delta));
      stampVersion("molds", mold.id);
    };
    const rodOf = (lotId) => bomLoad().rodLots.find((lot) => lot.lotNo === lotId) ?? null;
    const finishBlock = (lot) => {
      const rod = rodOf(lot.id);
      if (rod && rod.status !== "pending" && rod.status !== "cancelled") downstream("sr", lot.id);
      if (next.fgBoxes.some((box) => box.lotId === lot.id && box.status !== "cancelled" && (["in_stock", "shipped"].includes(box.status) || box.receivedAt))) downstream("wh", lot.id);
    };
    const setOrderProduced = (orderId, delta) => {
      const order = next.orders.find((item) => item.id === orderId);
      if (!order || !delta) return;
      order.producedQty = Math.max(0, round3(order.producedQty + delta));
      stampVersion("orders", order.id);
    };
    ops.rodFix ??= [];
    if (action === "cancelLot" || action === "correctLot") {
      const lot = row;
      // แหล่งที่เก็บของล็อต: ผสม = ใบเบิก · อื่น = ล็อตของสถานีก่อนหน้า หรือใบส่งมอบเดิม
      const source = (lot.sources ?? []).find((item) => (lot.stage === "mixing" ? item?.type === "requisition" : ["transfer", "lot"].includes(item?.type))) ?? null;
      const slot = source?.type === "lot" ? next.lots.find((item) => item.id === source.id) ?? null : null;
      if (action === "cancelLot") {
        const transfer = next.transfers.find((item) => item.lotId === lot.id && item.status !== "cancelled");
        if (transfer) downstream("transfer", transfer.id);
        // ล็อตของสถานีถัดไปที่หยิบไปใช้โดยตรง: ยกเลิกจากปลายทางก่อน
        const taker = next.lots.filter((item) => !item.cancelled && item.orderId === lot.orderId && (item.sources ?? []).some((src) => src?.type === "lot" && src.id === lot.id))
          .sort((a, b) => bomCmp(a.id, b.id))[0];
        if (taker) downstream("lot", taker.id);
        if (lot.stage === "finishing") finishBlock(lot);
        if (lot.stage === "mixing") {
          const requisition = next.requisitions.find((item) => item.id === source?.id);
          // ใบเบิกคืนเคมีไปแล้ว ยกเลิกล็อตผสมไม่ได้ (แก้ไขล็อตยังได้)
          if (requisition?.lines.some((line) => Object.hasOwn(line, "returnedAt"))) fail("RF_INVALID_TRANSITION");
          // ล็อตชุดไหนของใบก็ได้: ใบกลับเป็น issued (ชุดนั้นว่างอีกครั้ง) และเลขรุ่นของใบขยับเสมอ
          if (requisition) {
            if (requisition.status === "consumed") { requisition.status = "issued"; delete requisition.consumedBy; }
            stampVersion("requisitions", requisition.id);
          }
        } else if (slot) {
          slot.transferredQty = Math.max(0, round3((slot.transferredQty ?? 0) - (Number(source.qty) || 0)));
          stampVersion("lots", slot.id);
        } else {
          const transfer2 = next.transfers.find((item) => item.id === source?.id);
          if (transfer2 && transfer2.status !== "cancelled") { transfer2.remaining = round3(transfer2.remaining + (Number(source.qty) || 0)); stampVersion("transfers", transfer2.id); }
        }
        if (lot.stage === "extrusion") moveUsage(lot.dieId, -lot.goodQty);
        if (lot.stage === "curing") rfCureUsage(next.molds, lot, null, stampVersion);
        if (lot.stage === "finishing") {
          if (lot.countedToOrder) {
            setOrderProduced(lot.orderId, -lot.goodQty);
            if (rodOf(lot.id)?.status === "pending") ops.rodFix.push({ lotId: lot.id, cancel: true, reason });
          }
          lot.countedToOrder = false;
          for (const box of next.fgBoxes) if (box.lotId === lot.id && ["pending_wh", "hold"].includes(box.status)) { box.status = "cancelled"; stampVersion("fgBoxes", box.id); }
        }
        lot.cancelled = { at, by, reason };
        stampVersion("lots", lot.id);
        return;
      }
      // correctLot: แก้ได้ goodQty scrapQty scrapReason ปริมาณที่ใช้จากต้นทาง และค่าที่วัดใน params (ที่เหลือเมิน)
      // ล็อตที่ยังไม่ครบขั้น: แก้ได้เฉพาะค่าของขั้นที่บันทึกแล้วและปริมาณที่ใช้ ยังไม่มียอดงานดี / ของเสีย
      const open = Boolean(lot.inProgress);
      const before = clone(lot);
      const changes = {};
      const note = (key, was, is) => { if (!same(was, is)) changes[key] = [was ?? null, is ?? null]; };
      let good = open && (sent.goodQty ?? null) === null ? 0 : numOf(sent.goodQty, "RF_INVALID_LOT");
      const scrap = numOf(sent.scrapQty ?? 0, "RF_INVALID_LOT");
      if (good < 0 || scrap < 0 || (open && (good !== 0 || scrap !== 0))) fail("RF_INVALID_LOT");
      const scrapReason = !open && typeof sent.scrapReason === "string" ? sent.scrapReason.trim().slice(0, 200) : lot.scrapReason ?? "";
      note("goodQty", lot.goodQty, good);
      note("scrapQty", lot.scrapQty, scrap);
      note("scrapReason", lot.scrapReason ?? "", scrapReason);
      let use = null;
      let oldUse = null;
      let transfer = null;
      if (lot.stage !== "mixing") {
        oldUse = Number(source?.qty) || 0;
        const match = (Array.isArray(sent.sources) ? sent.sources : []).find((item) => (item?.type ?? item?.kind) === source?.type && item?.id === source?.id);
        use = numOf(match?.qty ?? oldUse, "RF_INVALID_LOT");
        transfer = slot ? null : next.transfers.find((item) => item.id === source?.id) ?? null;
        if (!same(use, oldUse)) {
          if (!(use > 0)) fail("RF_INVALID_LOT");
          if (slot) {
            // เพิ่มปริมาณจากล็อต = ด่านเดียวกับตอนหยิบ · ลดทำได้เสมอ
            if (use > oldUse && (slot.qc !== "pass" || use > round3(slot.goodQty - (slot.transferredQty ?? 0)) + oldUse + 1e-9)) failFor("lots", slot.id, "RF_INVALID_LOT");
          } else if (!transfer || use > transfer.remaining + oldUse + 1e-9) fail("RF_INVALID_LOT");
          note("useQty", oldUse, use);
        }
      }
      const given = rfPlain(sent.params) ? sent.params : {};
      const params = clone(lot.params ?? {});
      let reasons = null;
      if (lot.stage === "mixing") {
        const requisition = next.requisitions.find((item) => item.id === source?.id);
        const recipe = next.recipes.find((item) => item.id === (lot.recipeId ?? requisition?.recipeId) && item.revision === requisition?.recipeRevision) ?? fail("RF_INVALID_LOT");
        if (!requisition) fail("RF_INVALID_LOT");
        const stored = lot.params?.stages ?? [];
        const numbersOf = (rows) => (Array.isArray(rows) ? rows.map((item) => item?.stage).sort().join() : null);
        // ล็อตที่ยังไม่ครบขั้น: เพิ่มหรือตัดขั้นไม่ได้
        if (open && numbersOf(given.stages) !== numbersOf(stored)) fail("RF_INVALID_LOT");
        // ชุดที่ (params.batchNo) มาจากล็อตที่เก็บเท่านั้น · ค่าที่ client ส่งเมิน
        const values = rfMixValues({ R, recipe, requisition, spec: lot.params?.std?.spec ?? null, stages: Array.isArray(given.stages) ? given.stages : params.stages, batch: R.isBatchLot(lot), good: open ? null : good, scrap });
        for (const stage of R.MIX_PARTS) {
          const old = stored.find((item) => item.stage === stage);
          const fresh = values.stages.find((item) => item.stage === stage);
          for (const key of R.mixKeys(stage)) note(`stage${stage}.${key}`, old?.[key], fresh?.[key]);
        }
        params.stages = values.stages.map((item) => rfMergeStep(stored.find((old) => old.stage === item.stage) ?? item, item));
        reasons = values.reasons;
      } else if (lot.stage === "extrusion" && hasStd(lot.params)) {
        const values = rfStdExtrusionValues(R, given, lot.params.std, use);
        note("reworkKg", lot.params.reworkKg ?? 0, values.params.reworkKg);
        for (const key of RF_STD_LOT_KEYS) { delete params[key]; note(key, lot.params[key], values.params[key]); }
        Object.assign(params, values.params);
        // ขั้นที่ 3 ที่บันทึกพร้อมการฉีด: แก้วิธี อุณหภูมิ เวลาได้ · ล็อตที่ไม่ได้บันทึกไว้เพิ่มไม่ได้
        if (rfPlain(lot.params.step3) && given.step3 !== undefined) {
          params.step3 = rfStep3Values(R, given.step3, lot.params.std?.spec?.step3);
          for (const key of ["method", "temp", "min"]) note(`step3.${key}`, lot.params.step3[key], params.step3[key]);
        }
        reasons = values.reasons;
      } else if (lot.stage === "extrusion") {
        const order = next.orders.find((item) => item.id === lot.orderId);
        const spec = next.recipes.find((item) => item.id === order?.recipeId && item.revision === order?.recipeRevision)?.extrusionSpec ?? {};
        const values = rfExtrusionValues(R, given, spec, use);
        note("reworkKg", lot.params?.reworkKg ?? 0, values.params.reworkKg);
        for (const key of RF_EXTRUSION_KEYS) { delete params[key]; note(key, lot.params?.[key], values.params[key]); }
        Object.assign(params, values.params);
        reasons = values.reasons;
      } else if (lot.stage === "curing" && Array.isArray(lot.params?.steps)) {
        // Oven ต่อด้วย HCM: ขั้น วิธี และแม่พิมพ์ / สายอบตามที่เก็บ รับเฉพาะค่าอบของขั้นที่บันทึกแล้ว
        if (!open && good + scrap > use + 1e-9) fail("RF_INVALID_LOT");
        const cure = cureOf(lot);
        reasons = [];
        params.steps = lot.params.steps.map((old, index) => {
          const given1 = rfPlain(given.steps?.[index]) ? given.steps[index] : {};
          const prefix = old.method === "oven" ? "Oven " : "HCM ";
          const values = hasStd(old) ? rfStdCureStep(R, old.method, given1, old.std, prefix) : rfCureStep(old.method, given1, cure[old.method], prefix);
          reasons.push(...values.reasons);
          for (const key of RF_CURE_KEYS[old.method]) note(`${old.method}.${key}`, old[key], values.params[key]);
          rfCabinetChanges(old, values.params, note);
          return rfMergeStep(old, values.params);
        });
        // ค่าอบไม่เปลี่ยน = ผลเดิมคงอยู่ แม้สเปกเปลี่ยนไปแล้ว
        if (!RF_CURE_JUDGED.some((key) => key in changes)) reasons = null;
      } else if (lot.stage === "curing" && hasStd(lot.params)) {
        const values = rfStdCureStep(R, lot.params.method, given, lot.params.std);
        for (const key of ["temp", "time", "cabinets", "std", "auto"]) delete params[key];
        rfCabinetChanges(lot.params, values.params, note);
        for (const key of RF_CURE_KEYS.oven) note(key, lot.params[key], values.params[key]);
        Object.assign(params, values.params);
        if (good + scrap > use + 1e-9) fail("RF_INVALID_LOT");
        const auto = rfMergeStep(lot.params, values.params).auto;
        if (auto) params.auto = auto;
        reasons = RF_CURE_JUDGED.some((key) => key in changes) ? values.reasons : null;
      } else if (lot.stage === "curing") {
        // วิธีอบมาจากล็อตที่เก็บ (ค่าที่ client ส่งเมิน)
        const method = rfCureMethod(lot.params?.method);
        for (const key of RF_CURE_KEYS[method ?? "hcm"]) { params[key] = numOf(given[key] ?? params[key], "RF_INVALID_LOT"); note(key, lot.params?.[key], params[key]); }
        if (good + scrap > use + 1e-9) fail("RF_INVALID_LOT");
        const auto = rfMergeStep(lot.params, params).auto;
        if (auto) params.auto = auto; else delete params.auto;
        // ค่าอบไม่เปลี่ยน = ผลเดิมคงอยู่ แม้สเปกเปลี่ยนไปแล้ว (ปลดล็อตที่กักได้เฉพาะ QA)
        reasons = method && !RF_CURE_KEYS[method].some((key) => key in changes) ? null : rfCureReasons(params, cureOf(lot)[method]);
      } else {
        if (isNum(lot.params?.perBox)) {
          const perBox = numOf(given.perBox ?? lot.params.perBox, "RF_INVALID_LOT");
          if (!(perBox > 0) || perBox > 1e9) fail("RF_INVALID_LOT");
          params.perBox = perBox;
          note("perBox", lot.params.perBox, perBox);
        }
        if (good + scrap > use + 1e-9) fail("RF_INVALID_LOT");
      }
      if (!Object.keys(changes).length) fail("RF_INVALID_CORRECTION");
      if (good < (lot.transferredQty ?? 0) - 1e-9) fail("RF_BELOW_USED");
      if (lot.stage === "finishing" && lot.countedToOrder) finishBlock(lot);
      const oldGood = lot.goodQty;
      if (transfer && !same(use, oldUse)) { transfer.remaining = round3(transfer.remaining - (use - oldUse)); stampVersion("transfers", transfer.id); }
      if (slot && !same(use, oldUse)) { slot.transferredQty = Math.max(0, round3((slot.transferredQty ?? 0) + use - oldUse)); stampVersion("lots", slot.id); }
      if (lot.stage !== "mixing" && source) source.qty = use;
      Object.assign(lot, { goodQty: good, scrapQty: scrap, scrapReason, params });
      // ยังไม่ครบขั้น = ยังไม่มีผล เก็บเหตุผลไว้ กักเมื่อครบขั้น
      if (reasons && open) lot.holdReasons = reasons;
      else if (reasons) {
        const extra = (lot.holdReasons ?? []).filter((text) => String(text).startsWith("เปิด "));
        const judged = next.qcRecords.some((record) => record.lotId === lot.id) || (next.ncrs ?? []).some((ncr) => ncr.lotId === lot.id && ncr.status !== "closed");
        lot.qc = lot.qc === "fail" ? "fail" : reasons.length ? "hold" : judged ? lot.qc : "pass";
        lot.holdReasons = lot.qc === "pass" ? [] : [...reasons, ...extra];
      }
      if (lot.stage === "extrusion") moveUsage(lot.dieId, good - oldGood);
      if (lot.stage === "curing") rfCureUsage(next.molds, before, lot, stampVersion);
      if (lot.stage === "finishing") {
        if (lot.countedToOrder) {
          setOrderProduced(lot.orderId, good - oldGood);
          if (["pending", "cancelled"].includes(rodOf(lot.id)?.status)) ops.rodFix.push({ lotId: lot.id, qty: good });
        }
        // กล่องคิดใหม่จากยอดดีใหม่: เลขเดิมคงเลข ที่ขาดเพิ่มต่อท้าย ที่เกินเป็น cancelled
        if (isNum(params.perBox) && params.perBox > 0) {
          const order = next.orders.find((item) => item.id === lot.orderId);
          const prefix = lot.id.replace("FN", "BOX");
          const count = good > 0 ? Math.ceil(good / params.perBox - 1e-9) : 0;
          const status = lot.qc === "pass" ? "pending_wh" : "hold";
          for (let n = 1; n <= count; n += 1) {
            const id = `${prefix}-${String(n).padStart(3, "0")}`;
            const qty = round3(Math.min(params.perBox, good - (n - 1) * params.perBox));
            const box = next.fgBoxes.find((item) => item.id === id);
            if (box) Object.assign(box, { qty, status });
            else next.fgBoxes.push({ id, lotId: lot.id, orderId: lot.orderId, recipeId: order?.recipeId, productCode: order?.productCode ?? "", qty, uom: lot.uom, grade: lot.grade, status, createdAt: at, customer: order?.customer ?? "", customerPo: order?.customerPo ?? "", moves: [] });
            stampVersion("fgBoxes", id);
          }
          for (const box of next.fgBoxes) if (box.lotId === lot.id && Number(box.id.slice(prefix.length + 1)) > count && box.status !== "cancelled") { box.status = "cancelled"; stampVersion("fgBoxes", box.id); }
          lot.boxes = count;
        }
      }
      if ((lot.corrections ?? []).length >= 50) fail("RF_INVALID_CORRECTION");
      lot.corrections = [...(lot.corrections ?? []), { at, by, reason, changes }];
      stampVersion("lots", lot.id);
      return;
    }
    if (action === "correctTransfer" || action === "cancelTransfer") {
      const transfer = row;
      const lot = next.lots.find((item) => item.id === transfer.lotId);
      if (action === "cancelTransfer") {
        if (transfer.status === "received") {
          const user = next.lots.find((item) => !item.cancelled && (item.sources ?? []).some((src) => src?.type === "transfer" && src.id === transfer.id));
          if (user) downstream("lot", user.id);
          if (transfer.remaining < transfer.qtyReceived - 1e-9) downstream("lot", transfer.id);
        } else if (transfer.status !== "in_transit") fail("RF_INVALID_TRANSITION");
        if (lot) { lot.transferredQty = Math.max(0, round3(lot.transferredQty - transfer.qtySent)); stampVersion("lots", lot.id); }
        Object.assign(transfer, { status: "cancelled", remaining: 0, cancelled: { at, by, reason } });
        stampVersion("transfers", transfer.id);
        return;
      }
      let changes;
      if (transfer.status === "in_transit") {
        const qty = numOf(sent.qtySent, "RF_INVALID_TRANSFER");
        const most = lot ? lot.goodQty - lot.transferredQty + transfer.qtySent : 0;
        if (!(qty > 0) || qty > most + 1e-9) fail("RF_INVALID_TRANSFER");
        // เพิ่มจำนวนส่ง = ด่านเดียวกับตอนสร้างใบ: ล็อตต้องผ่าน QC และครบเวลาบ่ม
        if (qty > transfer.qtySent && (lot.qc !== "pass" || (lot.readyAt && lot.readyAt > at))) fail("RF_INVALID_TRANSFER");
        if (same(qty, transfer.qtySent)) fail("RF_INVALID_CORRECTION");
        changes = { qtySent: [transfer.qtySent, qty] };
        lot.transferredQty = Math.max(0, round3(lot.transferredQty + qty - transfer.qtySent));
        stampVersion("lots", lot.id);
        transfer.qtySent = qty;
      } else if (transfer.status === "received") {
        const qty = numOf(sent.qtyReceived, "RF_INVALID_TRANSFER");
        if (qty < 0 || qty > transfer.qtySent * 1.02) fail("RF_INVALID_TRANSFER");
        if (same(qty, transfer.qtyReceived)) fail("RF_INVALID_CORRECTION");
        if (qty < transfer.qtyReceived - transfer.remaining - 1e-9) fail("RF_BELOW_USED");
        changes = { qtyReceived: [transfer.qtyReceived, qty] };
        transfer.remaining = round3(transfer.remaining + qty - transfer.qtyReceived);
        transfer.qtyReceived = qty;
      } else fail("RF_INVALID_TRANSITION");
      if ((transfer.corrections ?? []).length >= 50) fail("RF_INVALID_CORRECTION");
      transfer.corrections = [...(transfer.corrections ?? []), { at, by, reason, changes }];
      stampVersion("transfers", transfer.id);
      return;
    }
    // cancelRequisition: เฉพาะ issued · มีล็อตผสมที่ยังไม่ยกเลิก (สถานะใดก็ตาม) = ล็อตแรกใช้อยู่ · เคมีกลับล็อตเดิมในคลังของใบ (เพดานเดียวกับ rf_return_requisitions)
    const requisition = row;
    const mixed = R.mixingLotsOf(requisition, next.lots)[0];
    if (mixed) downstream("lot", mixed.id);
    if (requisition.status === "consumed") downstream("lot", requisition.consumedBy ?? requisition.id);
    if (requisition.status !== "issued" || requisition.lines.some((line) => Object.hasOwn(line, "returnedAt"))) fail("RF_INVALID_TRANSITION");
    const store = requisition.store === "RB" ? "RB" : "ST";
    const added = new Map();
    for (const line of requisition.lines) if (line.actualKg > 0) added.set(line.lotNo, (added.get(line.lotNo) ?? 0) + line.actualKg);
    for (const [lotNo, kg] of added) {
      const lot = next.materialLots.find((item) => item.lotNo === lotNo) ?? fail("RF_INVALID_REQUISITION");
      if (lot.qtyKg + (lot.rbKg ?? 0) + transitKg(lotNo) + kg > lot.initialKg + 1e-6) fail("RF_INVALID_REQUISITION");
      if (store === "RB") lot.rbKg = Math.round(((lot.rbKg ?? 0) + kg) * 1e6) / 1e6; else lot.qtyKg = Math.round((lot.qtyKg + kg) * 1e6) / 1e6;
      stampVersion("materialLots", lotNo);
    }
    Object.assign(requisition, { status: "cancelled", cancelled: { at, by, reason } });
    stampVersion("requisitions", requisition.id);
  }
  function rfApply(current, changes, base, actor, at, action) {
    const next = clone(current);
    const nextVersion = current.version + 1;
    const mine = new Set();
    const stale = (list, id) => (next.versions[list][id] ?? 0) > base && !mine.has(`${list}|${id}`);
    const stampVersion = (list, id) => { next.versions[list][id] = nextVersion; mine.add(`${list}|${id}`); };
    const planner = bomIsPlanner(actor);
    const master = planner || rfIsRb(actor);
    const head = rfIsHead(actor);
    // คลังเคมี (ตรงกับ private.rf_chem_planner ของ 20261220010000): ฝ่ายวางแผนคลังเคมี = แผนก PP หรือ admin / ผู้ช่วยผู้จัดการโรงงานขึ้นไป (ไม่ใช่ planner ที่รวมผู้จัดการแผนกทุกแผนกในสายผลิต)
    //   ขอเบิก / ยกเลิก / คืน / คืนใบเบิกคลัง RB = chemSide · นับคลัง RB = chemCount (เพิ่มผู้จัดการแผนก RB)
    const chemPlan = actor.role === "admin" || BOM_MANAGER_ROLES.includes(actor.role) || actor.dept === "PP";
    const chemSide = chemPlan || rfIsRb(actor);
    const chemCount = chemPlan || (rfIsRb(actor) && actor.role === "department_manager");
    const approvedNow = [];
    const supersededSent = [];
    // stock = สต็อกของซื้อฝั่ง BOM ที่ใบสั่งซื้อเขียน (สต็อกขั้นต่ำตอนสร้างใบ / บวกยอดตอนรับบรรทัดของซื้อ) · rods = ล็อตตกแต่งที่ผ่าน QC ของ WO ที่ผูกงาน BOM → ล็อตแท่งรอ SR รับ (20261202010000)
    // credit = นับ / ถอนยอดงาน RB ตอน WH รับ / ย้อนรับล็อตที่ส่งมอบให้ลูกค้าของ WO ที่ผูกงาน (20261207010000)
    const ops = { link: [], rods: [], unlink: [], stock: [], credit: [] };
    // ข้อมูลประกอบของบรรทัด audit ที่เซิร์ฟเวอร์เขียนจากค่าที่เก็บ (standards / standard_tols / extra_requisition)
    const meta = {};
    // ใบสั่งซื้อ: ส่งชุดข้อมูลได้เฉพาะตามคำสั่ง · createPurchaseOrder = purchaseOrders + materials (ใช้แก้ safetyKg เท่านั้น) · receivePurchaseLine = purchaseOrders + materialLots · cancelPurchaseOrder = purchaseOrders · purchaseOrders ส่งได้เฉพาะสามคำสั่งนี้
    const PO_LISTS = { createPurchaseOrder: ["purchaseOrders", "materials"], receivePurchaseLine: ["purchaseOrders", "materialLots"], cancelPurchaseOrder: ["purchaseOrders"], closePurchaseLine: ["purchaseOrders"] };
    for (const list of Object.keys(changes)) {
      const sent = Array.isArray(changes[list]?.upsert) && changes[list].upsert.length > 0;
      // ใบมาตรฐานและค่าเผื่อกลาง: ส่งได้เฉพาะคำสั่งของตัวเอง และคำสั่งเหล่านั้นส่งได้เฉพาะชุดของตัวเอง
      if (sent && RF_LISTS.includes(list) && list !== "cureSpecs"
        && ((list === "standards") !== ["saveStandard", "approveStandards"].includes(action) || (list === "standardTols") !== (action === "saveStandardTol"))) fail("RF_INVALID_STANDARD");
      if (sent && (PO_LISTS[action] ? !PO_LISTS[action].includes(list) : list === "purchaseOrders")) fail("RF_INVALID_PURCHASE");
      if (sent && RF_BOX_STEPS[action] && list !== "fgBoxes") fail("RF_INVALID_BOX");
      if (sent && ((list === "chemDocs" && !RF_CHEM_ACTIONS.includes(action)) || (RF_CHEM_ACTIONS.includes(action) && !["chemDocs", "materialLots"].includes(list)))) fail("RF_INVALID_CHEM");
    }
    // รูปของ payload และสิทธิ์ระดับส่วน (ก่อนตรวจรายระเบียน)
    for (const list of Object.keys(changes)) {
      if (!RF_LISTS.includes(list) || list === "cureSpecs") fail("RF_INVALID_PAYLOAD");
      const entry = changes[list];
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || Object.keys(entry).some((key) => key !== "upsert")) fail("RF_INVALID_PAYLOAD");
      if (entry.upsert === undefined) continue;
      if (!Array.isArray(entry.upsert)) fail("RF_INVALID_PAYLOAD");
      if (entry.upsert.length > 5000) fail("RF_TOO_MANY");
      // ผู้ที่ไม่ใช่กลุ่มวางแผน/สมาชิก RB: วัตถุดิบและสูตรแก้ไม่ได้เลย · ใบสั่งผลิตมาได้เฉพาะระเบียนที่ต่างจากของเดิมแค่ยอดผลิต (ฐานข้อมูลคำนวณเอง เช่นสำเนาของ QA/ SR ที่แก้ยอดตามผล) ที่เหลือ = ไม่มีสิทธิ์ ตัดสินก่อนตรวจชน
      if (entry.upsert.length && !master) {
        // ใบส่งมอบ WIP ระหว่างสถานีของ RB: ส่งและรับมอบโดยแผนก RB หรือกลุ่มวางแผน (ตรงกับด่านหยาบของ app_rf_save 20261204010000 · เดิมแผนก SR รับมอบ)
        if (list === "transfers") fail("RF_FORBIDDEN");
        // แผนก ST ส่งชุดวัตถุดิบได้เฉพาะพ่วงมากับใบสั่งซื้อ (แก้ได้ช่อง safetyKg ช่องเดียว ตรวจข้างล่าง) ตรงกับประตูของ app_rf_save ใน 20261120010000
        if (list === "recipes" || (list === "materials" && !(actor.dept === "ST" && action === "createPurchaseOrder"))) fail("RF_FORBIDDEN");
        if (list === "orders" && entry.upsert.some((row) => { const old = current.orders.find((order) => order.id === row?.id); return !old || !rfSame(old, row, RF_NOOP.orders); })) fail("RF_FORBIDDEN");
      }
      // เอกสารคลังเคมี (20261220010000): กลุ่มวางแผน / RB / ST ส่งชุดได้ (สิทธิ์รายคำสั่งตรวจในตัวเขียน) · แผนกอื่น = RF_FORBIDDEN
      if (entry.upsert.length && list === "chemDocs" && !(master || actor.dept === "ST")) fail("RF_FORBIDDEN");
      // รับเคมีคืน (ตรงกับ app_rf_save ของ 20261128010000): ชุดใบเบิกส่งได้โดยกลุ่มวางแผน / RB / ST (สิทธิ์จริงตามคลังของใบ ตรวจรายใบ) · ชุดอื่นนอกจากล็อตวัตถุดิบ = RF_INVALID_REQUISITION
      if (entry.upsert.length && action === "returnRequisition") {
        if (list === "requisitions" && !(master || actor.dept === "ST")) fail("RF_FORBIDDEN");
        if (!["requisitions", "materialLots"].includes(list)) fail("RF_INVALID_REQUISITION");
      }
    }
    // กฎสเปก/FEFO/ความคลาดเคลื่อนการชั่ง/ใบมาตรฐานใช้ไฟล์ของหน้า (modules/rubberflow-rules.js โหลดก่อน) · เรียกตอนใช้จริงเท่านั้น
    const R = new Proxy({}, { get: (_, key) => (globalThis.MNP_RUBBERFLOW_RULES ?? fail("RF_RULES_MISSING"))[key] });
    // ---- ใบมาตรฐานการผลิตและค่าเผื่อกลาง (saveStandard / approveStandards / saveStandardTol · 20270310010000) ----
    if (["saveStandard", "approveStandards", "saveStandardTol"].includes(action)) {
      rfStandardCommand({ R, action, changes, next, actor, at, draft: planner || rfIsRb(actor), setTol: head || qaHead(actor), stale, stampVersion, meta });
      return { next, ops, wrote: mine.size, meta };
    }
    // ---- ชุดหน้างาน 8 ชุด (ล็อตวัตถุดิบ ใบเบิก ล็อตผลิต ใบส่งมอบ กล่อง ผลตรวจ NCR แม่พิมพ์) ----
    // สิทธิ์รายชุดและรายช่อง (เทียบระเบียนเดิมกับระเบียนใหม่) · ตัวเลขที่ฐานข้อมูลคำนวณเอง (สต็อกล็อตหลังชั่ง คงเหลือ/ยอดส่งต่อของใบส่งมอบ ยอดผลิตของใบสั่งผลิต การใช้แม่พิมพ์ สถานะกล่องตามผล QC)
    // ไม่เชื่อค่าที่ client ส่ง: ระเบียนที่ต่างจากของเดิมเฉพาะช่องเหล่านี้ถือว่าไม่มีอะไรเปลี่ยน (ข้าม) ค่าจริงมากับส่วนต่างที่ตอบกลับ · ตราผู้บันทึก/เวลาประทับใหม่ทับค่าที่ client ส่ง
    const stOrAdmin = actor.dept === "ST" || actor.role === "admin"; // สั่งซื้อ รับเข้า ยกเลิกใบสั่งซื้อ และรับล็อตใหม่: แผนก ST หรือ admin เท่านั้น (20261119010000_rf_purchase_by_st.sql)
    const inDept = (dept) => planner || actor.dept === dept; // สมาชิกแผนกนั้น หรือกลุ่มวางแผน (ทำได้ทุกอย่าง)
    const newLots = []; // ล็อตวัตถุดิบที่เพิ่มในคำสั่งนี้ · receipts = การตรวจสอบรับเข้าของใบสั่งซื้อ (ต้องมาคู่กับล็อตใหม่ที่ตรงกันล็อตเดียว)
    const receipts = [];
    const partReceipts = []; // รับบรรทัดของซื้อ (ไม่มีล็อต)
    const finishingNew = new Set(); // ล็อตตกแต่งที่เพิ่มในคำสั่งนี้ (ฐานข้อมูลสร้างกล่องให้เอง กล่องที่ client ส่งมาเมิน)
    const boxLots = new Map(); // ล็อตที่กล่องเปลี่ยนสถานะในคำสั่งของกล่องนี้ → เหตุผลของการย้อน (ตรวจทั้งล็อต / นับยอดหลังวนรายกล่อง)
    const qcFor = new Set((changes.qcRecords?.upsert ?? []).map((row) => row?.lotId));
    const ncrFor = new Set((changes.ncrs?.upsert ?? []).map((row) => row?.lotId));
    const qcNew = [];
    const touchedOrders = new Set();
    const round3 = (value) => Math.round(value * 1000) / 1000;
    const round6 = (value) => Math.round(value * 1e6) / 1e6;
    // ยอดที่คืนระหว่างทาง (ใบคืน CT ที่รอ ST รับ) ของล็อต ตรงกับ private.rf_lot_in_transit
    const transitKg = (lotNo) => next.chemDocs.filter((doc) => doc.kind === "return" && doc.status === "pending")
      .reduce((sum, doc) => sum + doc.lines.filter((line) => line.lotNo === lotNo).reduce((kg, line) => kg + line.kg, 0), 0);
    // ---- แก้ไข / ยกเลิกรายการที่บันทึกแล้ว (RubberFlow batch 1 · สัญญาเดียวกับ app_rf_save) ----
    // หัวหน้า RB เท่านั้น (RF_FORBIDDEN ก่อนตัวเขียนใด) · แถวหลักหนึ่งแถวในชุดของคำสั่งมีเครื่องหมาย correction / cancel { reason 3-300 } · เครื่องหมายในคำสั่งอื่น / สองแถว / ไม่มี = RF_INVALID_CORRECTION
    // สำเนาชุดอื่นที่ client ส่งมา (ผลข้างเคียงที่คำนวณเอง) เมินทั้งหมด: ฐานข้อมูลคำนวณใหม่จากของที่เก็บ
    const FIX = { correctLot: ["lots", "correction"], cancelLot: ["lots", "cancel"], correctTransfer: ["transfers", "correction"], cancelTransfer: ["transfers", "cancel"], cancelRequisition: ["requisitions", "cancel"] };
    const markedRows = [];
    for (const list of ["lots", "transfers", "requisitions"]) for (const row of changes[list]?.upsert ?? []) if (rfPlain(row) && (Object.hasOwn(row, "correction") || Object.hasOwn(row, "cancel"))) markedRows.push({ list, row });
    if (!FIX[action] && markedRows.length) fail("RF_INVALID_CORRECTION");
    if (FIX[action]) {
      if (!head) fail("RF_FORBIDDEN");
      const [section, kind] = FIX[action];
      const marked = markedRows[0]?.row;
      if (markedRows.length !== 1 || markedRows[0].list !== section || !rfPlain(marked[kind]) || Object.hasOwn(marked, kind === "cancel" ? "correction" : "cancel")) fail("RF_INVALID_CORRECTION");
      const reason = typeof marked[kind].reason === "string" ? marked[kind].reason.trim() : "";
      if (reason.length < 3 || reason.length > 300) fail("RF_INVALID_CORRECTION");
      const row = next[section].find((item) => item.id === marked.id) ?? fail(RF_BAD[section]);
      if (stale(section, row.id)) fail("RF_STALE");
      if (row.cancelled || row.status === "cancelled") fail("RF_INVALID_TRANSITION");
      rfFix({ action, row, sent: marked, reason, at, actor, next, stampVersion, stale, ops, R, round3, round6, transitKg });
      return { next, ops, wrote: mine.size };
    }
    const shop = (list, prev, record, index) => {
      const bad = RF_BAD[list];
      const rows = next[list];
      const put = (row) => { if (prev) rows[index] = row; else rows.push(row); };
      const num = (value) => (typeof value === "number" && Number.isFinite(value) ? value : fail(bad));
      const blank = (value) => String(value ?? "").trim() === "";
      if (list === "materialLots") {
        if (!["available", "hold"].includes(record.status)) fail(bad);
        if (!prev) {
          if (!stOrAdmin) fail("RF_FORBIDDEN");
          const material = next.materials.find((row) => row.code === record.materialCode);
          if (!material || material.active === false) fail(bad);
          if (!(num(record.qtyKg) > 0) || record.initialKg !== record.qtyKg || num(record.expiry) <= at) fail(bad);
          if (record.status !== "available") fail("RF_INVALID_TRANSITION");
          put({ ...clone(record), rbKg: 0, receivedAt: at, receivedBy: actor.name });
          newLots.push(record.lotNo);
          return null;
        }
        if (!(inDept("ST") || actor.dept === "QA")) fail("RF_FORBIDDEN");
        if (!rfSame(prev, record, ["status", ...RF_NOOP.materialLots])) fail(bad);
        // ปล่อยล็อตที่กัก (hold -> available) = หัวหน้า QA หรือหัวหน้า ST (20261221010000) · กักยังเป็นของกลุ่มวางแผน / ST / QA
        if (prev.status === "hold" && record.status === "available" && !materialReleaseOk(actor)) fail("RF_MATERIAL_RELEASE_HEAD_ONLY");
        put({ ...prev, status: record.status });
        return null;
      }
      if (list === "requisitions" && action === "returnRequisition") {
        // รับเคมีคืนเข้าล็อตเดิม (ตรงกับ private.rf_return_requisitions ของ 20261128010000): ลำดับตรวจ ไม่พบใบ → ไม่มีบรรทัดที่ returnedKg ต่างจากที่เก็บ = ข้าม →
        // สิทธิ์ ST / admin → ใบ issued / weighing ของ WO ที่ยกเลิกแล้ว (ใบคลัง RB: หรือปิดแล้ว · 20270307010000) และยังไม่เคยรับคืน (RF_INVALID_TRANSITION) → ยอดต่อบรรทัด 0..ที่จ่าย (ไม่บังคับทศนิยม) · คืนไม่ครบต้องมีเหตุผล 3-300 → ไม่เกินยอดรับเข้าของล็อต
        if (!prev) fail(bad);
        const lines = Array.isArray(record.lines) ? record.lines : [];
        const kgOf = (value) => (value === undefined || value === null ? null : value);
        if (!prev.lines.some((old, i) => bomCanon(kgOf(lines[i]?.returnedKg)) !== bomCanon(kgOf(old.returnedKg)))) return "skip";
        // ใบของคลัง RB (20261220010000): ฝ่ายวางแผนคลังเคมี / RB คืนเข้า rbKg · ใบเดิมของคลัง ST: ST / admin เข้า qtyKg
        const backStore = prev.store === "RB" ? "RB" : "ST";
        if (backStore === "RB" ? !chemSide : !stOrAdmin) fail("RF_FORBIDDEN");
        const wo = next.orders.find((row) => row.id === prev.orderId);
        if (!["issued", "weighing"].includes(prev.status) || !(wo?.status === "cancelled" || (wo?.status === "completed" && backStore === "RB")) || prev.lines.some((old) => Object.hasOwn(old, "returnedAt"))) fail("RF_INVALID_TRANSITION");
        if (lines.length !== prev.lines.length) fail(bad);
        const rawNote = record.returnNote;
        const note = rawNote === undefined || rawNote === null ? "" : typeof rawNote === "string" ? rawNote.trim() : fail(bad);
        if (note.length > 300) fail(bad);
        let short = false;
        const kgs = prev.lines.map((old, i) => {
          const line = lines[i];
          if (!line || typeof line !== "object" || Array.isArray(line)) fail(bad);
          const issued = typeof old.actualKg === "number" ? old.actualKg : 0;
          let kg = kgOf(line.returnedKg);
          if (kg === null) { if (issued > 0) fail(bad); kg = 0; }
          // ใบที่ผสมไปบางชุดแล้ว คืนได้เฉพาะส่วนของชุดที่ยังไม่ผสม (20270307010000)
          const most = R.returnableKgOf(prev, old, next.lots);
          if (typeof kg !== "number" || !Number.isFinite(kg) || kg < 0 || kg > 1e9 || kg > most + 1e-9) fail(bad);
          if (kg < most - 1e-9) short = true;
          return kg;
        });
        if (short && note.length < 3) fail(bad);
        prev.lines.forEach((old, i) => {
          if (!(kgs[i] > 0)) return;
          const lotIndex = next.materialLots.findIndex((row) => row.lotNo === old.lotNo);
          const lot = next.materialLots[lotIndex] ?? fail(bad);
          // เพดาน: คลัง ST + คลัง RB + ที่คืนระหว่างทาง + ที่คืนครั้งนี้ ไม่เกินยอดรับเข้า
          if (lot.qtyKg + (lot.rbKg ?? 0) + transitKg(lot.lotNo) + kgs[i] > lot.initialKg + 1e-6) fail(bad);
          next.materialLots[lotIndex] = backStore === "RB" ? { ...lot, rbKg: round6((lot.rbKg ?? 0) + kgs[i]) } : { ...lot, qtyKg: round6(lot.qtyKg + kgs[i]) };
          stampVersion("materialLots", lot.lotNo);
        });
        put({ ...prev, lines: prev.lines.map((old, i) => ({ ...old, returnedKg: kgs[i], returnedAt: at, returnedBy: actor.name, returnNote: note })) });
        return null;
      }
      if (list === "requisitions") {
        if (!master) fail("RF_FORBIDDEN");
        if (!prev) {
          // ใบใหม่จ่ายทันที (สถานะที่ client ส่งมาเมิน): ตรงกับ rf_save_requisitions
          // มีช่อง extra = เบิกเกินใบสั่งผลิต (20270308010000): หัวหน้า RB เท่านั้น พร้อมเหตุผล 3-300 จำนวนชุดตามที่ส่ง (ไม่เทียบยอดที่ WO ยังต้องใช้)
          const over = Object.hasOwn(record, "extra");
          let extraReason = "";
          if (over) {
            if (!head) fail("RF_FORBIDDEN");
            extraReason = rfPlain(record.extra) && typeof record.extra.reason === "string" ? record.extra.reason.trim() : "";
            if (extraReason.length < 3 || extraReason.length > 300) fail(bad);
            if (meta.extra_requisition) fail(bad); // คำสั่งละหนึ่งใบ
          }
          const order = next.orders.find((row) => row.id === record.orderId);
          if (!order || !["released", "in_progress"].includes(order.status)) fail(bad);
          if (!Number.isInteger(record.batches) || record.batches < 1 || record.batches > 10) fail(bad);
          const recipe = next.recipes.find((row) => row.id === order.recipeId && row.revision === order.recipeRevision);
          if (!recipe) fail(bad);
          // จำนวน batch ต้องเท่ากับที่ WO ยังไม่ได้เบิก (ไม่เกิน 10 ต่อใบ): เบิกครบแล้ว (0) หรือไม่ตรง = RF_INVALID_REQUISITION · ถ้าใบเบิกของ WO นี้เปลี่ยนหลัง base = client ถือสำเนาเก่า ได้ RF_STALE แทน (ตรงกับ SQL)
          // ใบเบิกเกินไม่นับเป็นยอดที่เบิกแล้วของ WO
          if (!over && record.batches !== R.nextRequisitionBatches(order, recipe, next.requisitions.filter((row) => !row.extra))) {
            if (next.requisitions.some((row) => row.orderId === order.id && stale("requisitions", row.id))) fail("RF_STALE");
            fail(bad);
          }
          // FEFO ในธุรกรรมเดียวกับการสร้างใบ: หักที่ใบเบิกเก่า (ยัง weighing) จองไว้ในรายการที่ยังไม่ชั่ง · ฐานข้อมูลจัดสรรเอง ไม่เชื่อรายการล็อตที่ client ส่ง · แล้วจ่ายทันที: actualKg = targetKg หักสต็อกล็อตตามบรรทัด
          // คลังเคมีของ RB (20261220010000): จัดสรรและตัดยอดคลัง RB (rbKg) · ใบ weighing เดิมเป็นของคลัง ST จึงไม่จองยอดคลัง RB
          const reserved = {};
          for (const open of next.requisitions) for (const line of open.status === "weighing" && open.store === "RB" ? open.lines : []) if (line.actualKg === null) reserved[line.lotNo] = (reserved[line.lotNo] || 0) + line.targetKg;
          const lines = [];
          for (const item of R.recipeLines(recipe)) {
            const { picks, shortage } = R.allocateFefo(next.materialLots, item.materialCode, item.kgPerBatch * record.batches, at, reserved, "RB");
            if (shortage > 0.0001) fail("RF_INSUFFICIENT_STOCK");
            for (const pick of picks) {
              reserved[pick.lotNo] = (reserved[pick.lotNo] || 0) + pick.kg;
              lines.push({ materialCode: item.materialCode, stage: item.stage, lotNo: pick.lotNo, targetKg: pick.kg, actualKg: pick.kg, weighedAt: at, weighedBy: actor.name });
            }
          }
          for (const line of lines) {
            const lotIndex = next.materialLots.findIndex((row) => row.lotNo === line.lotNo);
            // ตรงกับ SQL: หักแล้วติดลบ = หยุด ไม่ปัดเป็น 0 เงียบ ๆ
            const after = Math.round(((next.materialLots[lotIndex].rbKg ?? 0) - line.targetKg) * 1e6) / 1e6;
            if (after < 0) fail("RF_INSUFFICIENT_STOCK");
            next.materialLots[lotIndex] = { ...next.materialLots[lotIndex], rbKg: after };
            stampVersion("materialLots", line.lotNo);
          }
          if (over) meta.extra_requisition = { requisition: record.id, order: order.id, batches: record.batches, reason: extraReason };
          put({ ...bomWithout(clone(record), ["extra"]), ...(over ? { extra: { reason: extraReason } } : {}), recipeId: recipe.id, recipeRevision: recipe.revision, totalKg: recipe.batchKg * record.batches, lines, status: "issued", requestedBy: actor.name, createdAt: at, issuedAt: at, issuedBy: actor.name, store: "RB" });
          return null;
        }
        if (prev.status === "consumed") fail("RF_INVALID_TRANSITION");
        for (const key of ["orderId", "recipeId", "recipeRevision", "batches", "totalKg"]) if (record[key] !== prev[key]) fail(bad);
        if (!Array.isArray(record.lines) || record.lines.length !== prev.lines.length) fail(bad);
        const lines = prev.lines.map((line) => ({ ...line }));
        record.lines.forEach((line, i) => {
          const old = prev.lines[i];
          if (line.materialCode !== old.materialCode || line.lotNo !== old.lotNo || line.targetKg !== old.targetKg || (line.stage ?? 1) !== (old.stage ?? 1)) fail(bad);
          if (old.actualKg !== null) { if (line.actualKg !== old.actualKg) fail("RF_INVALID_TRANSITION"); return; }
          if (line.actualKg === null || line.actualKg === undefined) return;
          if (prev.status !== "weighing") fail("RF_INVALID_TRANSITION");
          const kg = num(line.actualKg);
          if (!(kg > 0)) fail(bad);
          // จ่ายทั้งใบ (issueRequisition) = ต้องเท่าเป้าหมายพอดี · ชั่งทีละบรรทัด (ใบเก่า) นอกเกณฑ์ไม่รับ · ล็อตต้องใช้ได้และพอ · สต็อกหักทันทีที่จ่ายรายการนั้น
          if (action === "issueRequisition") { if (Math.abs(kg - old.targetKg) > 1e-9) fail(bad); }
          else if (Math.abs(kg - old.targetKg) > R.weighTolerance(old.targetKg) + 1e-9) fail("RF_OUT_OF_TOLERANCE");
          const lotIndex = next.materialLots.findIndex((row) => row.lotNo === old.lotNo);
          const lot = next.materialLots[lotIndex];
          // คลังของใบ (20261220010000): ใบเดิม = คลัง ST (qtyKg) · ใบคลัง RB = rbKg
          const store = prev.store === "RB" ? "RB" : "ST";
          if (!lot || R.lotState(lot, at, store) !== "available" || R.lotKg(lot, store) + 1e-9 < kg) fail("RF_LOT_UNAVAILABLE");
          next.materialLots[lotIndex] = { ...lot, [store === "RB" ? "rbKg" : "qtyKg"]: Math.round((R.lotKg(lot, store) - kg) * 1e6) / 1e6 };
          stampVersion("materialLots", lot.lotNo);
          lines[i] = { ...old, actualKg: kg, weighedAt: at, weighedBy: actor.name };
        });
        const out = { ...prev, lines };
        const expected = lines.every((line) => line.actualKg !== null) ? "issued" : "weighing";
        if (action === "issueRequisition" && expected !== "issued") fail(bad);
        if (record.status !== expected) fail("RF_INVALID_TRANSITION");
        if (prev.status === "weighing" && expected === "issued") { out.issuedAt = at; out.issuedBy = actor.name; }
        out.status = expected;
        put(out);
        return null;
      }
      if (list === "lots") {
        if (!R.STAGES.includes(record.stage)) fail(bad);
        const prefix = { mixing: "MX", extrusion: "EX", curing: "CU", finishing: "FN" }[record.stage];
        if (!record.id.startsWith(`${prefix}-`)) fail(bad);
        const failFor = (name, id, code) => fail(stale(name, id) ? "RF_STALE" : code);
        const textOf = (value, max) => { const text = String(value ?? "").trim(); if (text.length > max) fail(bad); return text; };
        const targetsOf = (spec) => Object.fromEntries(Object.entries(spec ?? {}).map(([key, row]) => [key, row.target]));
        const stdOf = (order, client, part, { used, recipe } = {}) => rfLotStd({ R, next, order, client, part, used, recipe, stale, stampVersion });
        const usedStd = (sources) => next.lots.find((row) => row.id === sources[0].lotId)?.params?.std;
        // แม่พิมพ์ / สายอบ / หัวดายไม่ถามแล้ว (20270311010000): ไม่ส่ง = ไม่นับรอบ · ส่งมาต้องมีจริงและยังนับ (หน้าเว็บรุ่นก่อน)
        const toolOf = (id) => (id === undefined || id === null || id === "" ? null : next.molds.find((row) => row.id === id) ?? fail(bad));
        // ล็อตผสมที่ครบทุกขั้นของใบ = จำนวนชุด จึงใช้ใบเบิกหมด (ชุดที่ค้างขั้นไม่นับ)
        const allMixed = (requisition) => R.mixingLotsOf(requisition, next.lots).filter((row) => !row.inProgress).length >= requisition.batches;
        if (prev) {
          if (prev.stage !== record.stage) fail(bad);
          const skipping = action === "endRest" && prev.readyAt !== null && prev.readyAt !== undefined && typeof record.readyAt === "number" && record.readyAt !== prev.readyAt;
          // ขั้นถัดไปของล็อตที่ยังไม่ครบขั้น (ตรงกับ private.rf_add_step): ล็อตของสถานีเดียวกับคำสั่งบันทึก · ขั้นไม่มากกว่าที่เก็บ = สำเนา
          if (!skipping && ((action === "recordMixing" && prev.stage === "mixing") || (action === "recordCuring" && prev.stage === "curing"))) {
            const key = prev.stage === "mixing" ? "stages" : "steps";
            const sentSteps = record.params?.[key];
            if (!Array.isArray(sentSteps) || sentSteps.length <= (prev.params?.[key]?.length ?? 0)) return "skip";
            if (!master) fail("RF_FORBIDDEN");
            if (prev.cancelled || !prev.inProgress) failFor("lots", prev.id, "RF_INVALID_TRANSITION");
            if (prev.readyAt > at) fail("RF_RESTING");
            const order = next.orders.find((row) => row.id === prev.orderId) ?? fail(bad);
            if (!["released", "in_progress", "on_hold"].includes(order.status)) failFor("orders", order.id, "RF_INVALID_TRANSITION");
            let machine = textOf(record.machine, 120);
            const shift = textOf(record.shift, 10);
            const goodSent = record.goodQty === null || record.goodQty === undefined ? null : num(record.goodQty);
            const scrapSent = num(record.scrapQty ?? 0);
            if (goodSent < 0 || scrapSent < 0) fail(bad);
            const out = { ...prev, shift };
            let reasons;
            let done = true;
            let requisition = null;
            if (prev.stage === "mixing") {
              const from = (prev.sources ?? []).find((src) => src?.type === "requisition");
              requisition = next.requisitions.find((row) => row.id === from?.id) ?? fail(bad);
              if (requisition.status !== "issued") failFor("requisitions", requisition.id, "RF_INVALID_TRANSITION");
              const recipe = next.recipes.find((row) => row.id === requisition.recipeId && row.revision === requisition.recipeRevision) ?? fail(bad);
              const step = rfMixSteps({ R, recipe, requisition, spec: prev.params?.std?.spec ?? null, stored: prev.params, sent: record.params, good: goodSent, scrap: scrapSent, stamp: { at, by: actor.name, machine, shift } });
              out.params = { ...prev.params, ...step.params };
              reasons = step.reasons;
              done = step.complete;
              out.readyAt = at + step.rest * R.HOUR;
            } else {
              const old = prev.params?.steps ?? [];
              const one = sentSteps.at(-1);
              if (sentSteps.length !== old.length + 1 || !rfPlain(one) || one.method !== "hcm" || goodSent === null) fail(bad);
              const mold = toolOf(record.moldId);
              if (goodSent + scrapSent > (Number(prev.sources?.[0]?.qty) || 0) + 1e-9) fail(bad);
              const std = stdOf(order, one.std, "hcm", { used: old[0]?.std });
              const values = rfStdCureStep(R, "hcm", one, std);
              const step = { ...values.params, ...(mold ? { moldId: mold.id } : {}), at, by: actor.name, shift };
              out.params = { ...prev.params, steps: [...old, step] };
              reasons = [...(prev.holdReasons ?? []), ...values.reasons];
              machine = mold?.name ?? R.MACHINES.hcm[0];
              if (mold) out.moldId = mold.id;
            }
            // NCR ที่เปิดไว้ระหว่างที่ล็อตยังไม่ครบขั้น: ล็อตที่เสร็จต้องกัก ไม่ใช่ผ่าน
            if (done) reasons = [...reasons, ...(next.ncrs ?? []).filter((ncr) => ncr.lotId === prev.id && ncr.status !== "closed").map((ncr) => ncr.id).sort(bomCmp).map((id) => `เปิด ${id}`)];
            Object.assign(out, { machine, holdReasons: reasons, qc: done ? (reasons.length ? "hold" : "pass") : null, goodQty: done ? goodSent : 0, scrapQty: done ? scrapSent : 0 });
            if (done) { out.scrapReason = textOf(record.scrapReason, 200); delete out.inProgress; }
            put(out);
            if (prev.stage === "curing") rfCureUsage(next.molds, prev, out, stampVersion);
            else if (done && allMixed(requisition)) {
              Object.assign(requisition, { status: "consumed", consumedBy: prev.id });
              stampVersion("requisitions", requisition.id);
            }
            return null;
          }
          // ล็อตที่ยังไม่ครบขั้น: สำเนาอื่นไม่เขียนอะไร
          if (prev.inProgress && !skipping) return "skip";
          // params.skipRest (ของล็อตหรือของขั้น) เป็นของเซิร์ฟเวอร์ (client ส่งได้แค่เหตุผลตอน endRest) จึงไม่นับเป็นการแก้เนื้อหา
          const withoutSkip = (row) => {
            const params = bomWithout(row.params, ["skipRest"]);
            if (Array.isArray(params?.stages)) params.stages = params.stages.map((step) => bomWithout(step, ["skipRest"]));
            return { ...row, params };
          };
          if (!rfSame(withoutSkip(prev), withoutSkip(record), [...RF_NOOP.lots, "qc", "holdReasons", "readyAt"])) fail(bad);
          const out = { ...prev };
          let wrote = false;
          // ข้ามเวลาบ่ม (ตรงกับ rf_save_lots): เฉพาะ action endRest · หัวหน้า RB หรือแผนก QA เท่านั้น (อื่น = RF_FORBIDDEN)
          // เหตุผล 3-300 (ผิด = RF_INVALID_LOT) · ฐานข้อมูลตั้งเวลาครบบ่มเป็นเวลาของเซิร์ฟเวอร์ · ขั้นที่มี at เก็บ { by, reason, at } ที่ขั้นล่าสุด ล็อตเดิมเก็บที่ params.skipRest
          if (skipping) {
            if (!(rfIsHead(actor) || actor.dept === "QA")) fail("RF_FORBIDDEN");
            const skip = record.params?.skipRest ?? record.params?.stages?.at(-1)?.skipRest;
            const raw = rfPlain(skip) ? skip.reason : undefined;
            const reason = raw === undefined || raw === null ? "" : typeof raw === "string" ? raw.trim() : fail(bad);
            if (reason.length < 3 || reason.length > 300) fail(bad);
            if (prev.readyAt > at) {
              const entry = { by: actor.name, reason, at };
              const steps = prev.params?.stages;
              out.readyAt = at;
              out.params = steps?.at(-1)?.at === undefined
                ? { ...(prev.params ?? {}), skipRest: entry }
                : { ...prev.params, stages: steps.map((step, i) => (i === steps.length - 1 ? { ...step, skipRest: entry } : step)) };
              wrote = true;
            }
          }
          const reasonsChanged = bomCanon(record.holdReasons ?? []) !== bomCanon(prev.holdReasons ?? []);
          if (!prev.inProgress && (record.qc !== prev.qc || reasonsChanged)) {
            if (!inDept("QA")) fail("RF_FORBIDDEN");
            // ผลตัดสิน: ยังไม่มี → pass|hold|fail · hold → pass|fail · pass → hold (เปิด NCR) · ต้องมีผลตรวจหรือ NCR ของล็อตนี้มาในคำสั่งเดียวกัน
            const allowed = { null: ["pass", "hold", "fail"], hold: ["pass", "fail"], pass: ["hold"], fail: [] };
            if (record.qc === prev.qc || !(allowed[String(prev.qc)] ?? []).includes(record.qc)) fail("RF_INVALID_TRANSITION");
            if (!(qcFor.has(prev.id) || ncrFor.has(prev.id))) fail("RF_INVALID_TRANSITION");
            out.qc = record.qc;
            out.holdReasons = record.qc === "pass" ? [] : (Array.isArray(record.holdReasons) ? record.holdReasons.map((reason) => String(reason).slice(0, 200)).slice(0, 20) : []);
            // ล็อตตกแต่งที่ QA ปล่อยเป็นผ่านครั้งแรก (countedToOrder false → true ครั้งเดียว): นับเข้า WO · WO ที่ผูกงาน BOM สร้างล็อตแท่งรอ SR รับ
            if (prev.stage === "finishing" && record.qc === "pass" && !prev.countedToOrder) {
              out.countedToOrder = true;
              touchedOrders.add(prev.orderId);
              const linkedNow = Boolean(rfLinkedJob(next.orders.find((row) => row.id === prev.orderId)));
              // ปลายทางที่ยังว่าง (ล็อตที่กักไว้ · 20261207010000): WO ที่ผูกงานไปคลังยางเส้นยาว SR · ที่ไม่ผูกงานส่งมอบให้ลูกค้าผ่าน WH
              if (!out.destination) out.destination = linkedNow ? "sr" : "customer";
              if (linkedNow && out.destination === "sr") ops.rods.push({ woId: prev.orderId, lotId: prev.id, qty: prev.goodQty });
            }
            wrote = true;
          }
          // เวลาครบบ่มที่ต่างไปภายใต้ action อื่น หรือล็อตที่บ่มครบแล้ว: ฐานข้อมูลเมิน ไม่เขียนอะไร
          if (!wrote) return "skip";
          put(out);
          return null;
        }
        // ---- ล็อตใหม่ (ตรงกับ private.rf_save_lots) ----
        if (!master) fail("RF_FORBIDDEN");
        const good = num(record.goodQty);
        const scrap = num(record.scrapQty ?? 0);
        const sent = record.params ?? {};
        if (good < 0 || scrap < 0 || !Array.isArray(record.sources) || !rfPlain(sent)) fail(bad);
        // แหล่งเดียวต่อล็อต: ใบเบิก (ผสม) · ล็อตของสถานีก่อนหน้า หรือใบส่งมอบเดิมที่ยังเหลือ (สถานีอื่น)
        const kindOf = (src) => src?.type ?? src?.kind;
        const found = record.sources.filter((src) => rfPlain(src) && (record.stage === "mixing" ? ["requisition"] : ["lot", "transfer"]).includes(kindOf(src)));
        if (found.length !== 1) fail(bad);
        const source = found[0];
        const sourceType = kindOf(source);
        const machine = textOf(record.machine, 120);
        const shift = textOf(record.shift, 10);
        const out = { ...bomWithout(clone(record), ["inProgress", "readyAt", "cancelled", "destination", "whCredit", "dieId", "moldId"]), machine, shift, scrapReason: textOf(record.scrapReason, 200), operator: actor.name, createdAt: at, transferredQty: 0, countedToOrder: false };
        const reasons = [];
        let done = true;
        let order = null;
        let requisition = null;
        let slot = null;
        let from = null;
        let use = null;
        if (record.stage === "mixing") {
          requisition = next.requisitions.find((row) => row.id === source.id) ?? fail(bad);
          // ใบที่คนอื่นเพิ่งผสมครบ / ยกเลิก = RF_STALE (เลขรุ่นของใบขยับทุกล็อตผสม)
          if (requisition.status !== "issued") failFor("requisitions", requisition.id, "RF_INVALID_TRANSITION");
          const recipe = next.recipes.find((row) => row.id === requisition.recipeId && row.revision === requisition.recipeRevision) ?? fail(bad);
          const batchNo = sent.batchNo;
          if (!Number.isInteger(batchNo)) fail(bad);
          // ชุดนอกช่วง / มีล็อตแล้ว (ล็อตเดิมทั้งใบถือทุกชุด · ชุดที่ค้างขั้นก็ถือเลขชุด)
          if (!R.waitingBatches(requisition, next.lots).includes(batchNo)) failFor("requisitions", requisition.id, bad);
          order = next.orders.find((row) => row.id === requisition.orderId) ?? fail(bad);
          // ชุดใหม่ใช้ใบมาตรฐานของใบสั่งผลิต (ไม่มีใบ = null = สูตร) · ไม่มีคีย์ std = หน้าเว็บรุ่นก่อนที่เปิดค้าง ไม่รับ (20270312010000)
          if (!Object.hasOwn(sent, "std")) fail(bad);
          const std = stdOf(order, sent.std, "mixing", { recipe });
          const step = rfMixSteps({ R, recipe, requisition, spec: std?.spec ?? null, stored: {}, sent, good, scrap, stamp: { at, by: actor.name, machine, shift } });
          reasons.push(...step.reasons);
          done = step.complete;
          out.params = { ...step.params, std };
          out.recipeId = recipe.id;
          out.uom = "kg";
          out.readyAt = at + step.rest * R.HOUR;
          out.sources = [{ type: "requisition", id: requisition.id }];
        } else {
          use = num(source.qty);
          if (!(use > 0)) fail(bad);
          if (sourceType === "lot") {
            // หยิบจากล็อตของสถานีก่อนหน้าโดยตรง: ครบขั้น QC ผ่าน ตากครบ และเหลือพอ
            slot = next.lots.find((row) => row.id === source.id);
            if (!slot || slot.stage !== R.PREV_STAGE[record.stage]) fail(bad);
            if (slot.cancelled || slot.inProgress) failFor("lots", slot.id, "RF_INVALID_TRANSITION");
            if (slot.qc !== "pass" || use > round3(slot.goodQty - (slot.transferredQty ?? 0)) + 1e-9) failFor("lots", slot.id, bad);
            if (slot.readyAt > at) failFor("lots", slot.id, "RF_RESTING");
            order = next.orders.find((row) => row.id === slot.orderId) ?? fail(bad);
            out.sources = [{ type: "lot", id: slot.id, lotId: slot.id, qty: use }];
          } else {
            // ใบส่งมอบเดิมที่รับมอบแล้วและส่งมาสถานีนี้
            from = next.transfers.find((row) => row.id === source.id);
            if (!from || from.to !== record.stage) fail(bad);
            if (from.status !== "received") failFor("transfers", from.id, "RF_INVALID_TRANSITION");
            if (use > from.remaining + 1e-9) failFor("transfers", from.id, bad);
            order = next.orders.find((row) => row.id === from.orderId) ?? fail(bad);
            out.sources = [{ type: "transfer", id: from.id, lotId: from.lotId, qty: use }];
          }
          out.uom = order.uom;
          if (record.stage === "extrusion") {
            const die = toolOf(record.dieId);
            // รอบเครื่องและขนาดยางดิบตามใบมาตรฐาน (ไม่มีใบ = ไม่บังคับ ไม่กัก)
            const std = stdOf(order, sent.std, "extrusion", { used: usedStd(out.sources) });
            const values = rfStdExtrusionValues(R, sent, std, use);
            reasons.push(...values.reasons);
            out.params = values.params;
            // ขั้นที่ 3 บันทึกพร้อมการฉีด · ไม่ถึงคราว = null · ไม่มีคีย์ step3 = หน้าเว็บรุ่นก่อนที่เปิดค้าง ไม่รับ (20270312010000)
            if (!Object.hasOwn(sent, "step3")) fail(bad);
            const due = R.step3Due(next, out.sources[0].lotId, next.standards.find((row) => row.id === std?.id) ?? null);
            if (!due && sent.step3 !== null) fail(bad);
            out.params.step3 = due ? rfStep3Values(R, sent.step3, std?.spec?.step3) : null;
            out.machine = machine || R.MACHINES.extrusion[0];
            if (die) {
              out.dieId = die.id;
              Object.assign(die, { usageSinceClean: round3(die.usageSinceClean + good), totalUsage: round3(die.totalUsage + good) });
              stampVersion("molds", die.id);
            }
          } else if (record.stage === "curing") {
            const mold = toolOf(record.moldId);
            // เส้นทางอบมาจากใบมาตรฐาน: มีใบ = เริ่มที่ Oven เสมอ ใบที่มีค่า HCM = Oven ต่อด้วย HCM · ไม่มีใบ = ผู้บันทึกเลือกเอง
            // Oven ต่อด้วย HCM = บันทึก Oven ก่อน (ยอด 0 ยังไม่ครบขั้น) แล้วต่อ HCM ในล็อตเดียวกัน
            let one = sent;
            if (Object.hasOwn(sent, "steps")) {
              if (!Array.isArray(sent.steps) || sent.steps.length !== 1 || !rfPlain(sent.steps[0])) fail(bad);
              one = sent.steps[0];
            }
            if (!rfCureMethod(one.method)) fail(bad);
            const std = stdOf(order, one.std, "oven", { used: usedStd(out.sources) });
            done = !Object.hasOwn(sent, "steps");
            if (std && (one.method !== "oven" || done === Boolean(next.standards.find((row) => row.id === std.id)?.values.hcm))) fail(bad);
            if ((!done && (good > 0 || scrap > 0 || one.method !== "oven")) || (done && good + scrap > use + 1e-9)) fail(bad);
            const values = rfStdCureStep(R, one.method, one, std, done ? "" : "Oven ");
            const auto = rfAutoKeys(one.auto, values.params, targetsOf(std?.spec), RF_CURE_KEYS.oven);
            reasons.push(...values.reasons);
            out.params = done ? { ...values.params, ...auto } : { route: "oven_hcm", steps: [{ ...values.params, ...(mold ? { moldId: mold.id } : {}), at, by: actor.name, shift, ...auto }] };
            if (mold) out.moldId = mold.id;
            out.machine = mold?.name ?? R.MACHINES[one.method][0];
          } else {
            // WO ที่ผูกงาน RB ของ BOM (sourceJobId ตรงกับงานของ BOM โหมดเดียวกัน · 20261202010000): ไม่มีกล่อง แท่งไปคลังแท่งยาว (SR) เป็นล็อตแท่งรอรับเมื่อผ่าน QC (rfApplyBomOps)
            const linked = rfLinkedJob(order);
            if (!["pass", "hold", "fail"].includes(record.qc)) fail(bad);
            // ปลายทาง (ตรงกับ rf_save_lots ของ 20261207010000): ผ่าน + ไม่ส่ง = WO ที่ผูกงานไป sr · ที่ไม่ผูกงานไป customer · sr ของ WO ที่ไม่ผูกงาน / ปลายทางของผลกัก = ผิด
            const rawDestination = record.destination === undefined || record.destination === null ? "" : typeof record.destination === "string" ? record.destination.trim() : fail(bad);
            let destination = rawDestination || null;
            if (record.qc === "pass") {
              destination = destination ?? (linked ? "sr" : "customer");
              if (!["sr", "customer"].includes(destination) || (destination === "sr" && !linked)) fail(bad);
            } else if (destination) fail(bad);
            // กล่องเกิดเมื่อของไปหาลูกค้า (WO ที่ไม่ผูกงานทุกผล หรือ WO ที่ผูกงานที่เลือก customer) · จำนวนต่อกล่อง: ไม่ส่ง = ได้เฉพาะล็อตที่ไม่มีกล่อง · ส่งมาต้องเป็นตัวเลข 0 < ค่า <= 1e9
            const boxed = !linked || destination === "customer";
            const rawPerBox = sent.perBox;
            const perBox = rawPerBox === undefined || rawPerBox === null ? null : num(rawPerBox);
            if ((perBox === null ? boxed : !(perBox > 0) || perBox > 1e9) || good + scrap > use + 1e-9) fail(bad);
            out.params = perBox === null ? {} : { perBox };
            out.destination = destination;
            out.whCredit = null;
            if (record.qc !== "pass") reasons.push(...(Array.isArray(record.holdReasons) && record.holdReasons.length ? record.holdReasons.map((reason) => String(reason).slice(0, 200)).slice(0, 20) : ["ผลตรวจตกแต่งไม่ผ่าน/รอตัดสิน"]));
            out.qc = record.qc;
            out.countedToOrder = record.qc === "pass";
            // กล่อง: ฐานข้อมูลสร้างเองจากล็อต (ใบละไม่เกิน perBox ชิ้น กล่องสุดท้ายเศษ) id = เลขล็อต (FN → BOX) ต่อด้วยลำดับ 3 หลัก
            const count = good > 0 && boxed ? Math.ceil(good / perBox - 1e-9) : 0;
            if (count > 1000) fail(bad);
            out.grade = String(record.grade ?? "").trim().slice(0, 20) || "A";
            out.boxes = count;
            finishingNew.add(record.id);
            for (let n = 1; n <= count; n += 1) {
              const box = {
                id: `${record.id.replace("FN", "BOX")}-${String(n).padStart(3, "0")}`, lotId: record.id, orderId: order.id, recipeId: order.recipeId, productCode: order.productCode ?? "",
                qty: round3(Math.min(perBox, good - (n - 1) * perBox)), uom: order.uom, grade: out.grade, status: record.qc === "pass" ? "pending_wh" : "hold", createdAt: at,
                customer: order.customer ?? "", customerPo: order.customerPo ?? "", moves: [],
              };
              next.fgBoxes.push(box);
              stampVersion("fgBoxes", box.id);
            }
            // ชิ้นผ่านสถานีสุดท้าย: นับเข้า WO (rf_add_produced เหมือนเดิม) · WO ที่ผูกงาน BOM สร้างล็อตแท่งรอ SR รับ (ไม่ป้อนยอดเข้างาน BOM แล้ว: rf_apply_feedback ไม่ถูกเรียก)
            if (out.countedToOrder) { touchedOrders.add(order.id); if (linked && destination === "sr") ops.rods.push({ woId: order.id, lotId: record.id, qty: good }); }
          }
        }
        // ใบสั่งผลิตของล็อตคือของเอกสารต้นทาง ที่ client ระบุต่างออกไป = ผิด
        if (record.orderId && record.orderId !== order.id) fail(bad);
        out.orderId = order.id;
        // บันทึกล็อตของสถานีไหนก็ได้เฉพาะใบ WO ที่ released / in_progress / on_hold
        // (ข้อยกเว้นเดียว: ล็อตตกแต่งที่ client ปิดใบเป็น completed ในคำสั่งเดียวกัน)
        if (!["released", "in_progress", "on_hold"].includes(order.status) && !(record.stage === "finishing" && order.status === "completed" && mine.has(`orders|${order.id}`))
          && !(record.stage === "finishing" && rfWoSalesStopped(order))) failFor("orders", order.id, "RF_INVALID_TRANSITION");
        // WO ที่ยกเลิกพร้อมใบที่เลือกหยุด: ผลผ่านไป sr เท่านั้น (customer = RF_INVALID_LOT)
        if (order.status === "cancelled" && out.destination && out.destination !== "sr") fail(bad);
        // ยังไม่ครบขั้น = ยังไม่มีผล (เหตุผลเก็บไว้กับล็อต กักเมื่อครบขั้น)
        if (record.stage !== "finishing") out.qc = !done ? null : reasons.length ? "hold" : "pass";
        out.holdReasons = reasons;
        if (!done) out.inProgress = true;
        put(out);
        // หยิบจากต้นทาง: ล็อตก่อนหน้านับใน transferredQty · ใบส่งมอบเดิมหักคงเหลือ
        if (slot) {
          const si = next.lots.findIndex((row) => row.id === slot.id);
          next.lots[si] = { ...next.lots[si], transferredQty: round3((next.lots[si].transferredQty ?? 0) + use) };
          stampVersion("lots", slot.id);
        } else if (from) {
          next.transfers[next.transfers.findIndex((row) => row.id === from.id)] = { ...from, remaining: round3(from.remaining - use) };
          stampVersion("transfers", from.id);
        }
        if (record.stage === "curing") rfCureUsage(next.molds, null, out, stampVersion);
        // ใบเบิกของล็อตผสมขยับเลขรุ่นเสมอ · ครบทุกขั้นทุกชุด = consumed (consumedBy = ล็อตที่ครบ)
        if (record.stage === "mixing") {
          if (allMixed(requisition)) Object.assign(requisition, { status: "consumed", consumedBy: record.id });
          stampVersion("requisitions", requisition.id);
          // ผสมครั้งแรกของใบที่ปล่อยผลิตแล้ว = เริ่มผลิต (ใบ released → in_progress)
          if (order.status === "released") {
            const oi = next.orders.findIndex((row) => row.id === order.id);
            next.orders[oi] = { ...next.orders[oi], status: "in_progress" };
            stampVersion("orders", order.id);
          }
        }
        return null;
      }
      if (list === "transfers") {
        if (!prev) {
          // ใบใหม่ (20270309010000): สถานีถัดไปหยิบล็อตที่ผ่านได้โดยตรง จึงไม่มีใครสร้างใบส่งมอบได้อีก
          if (!["in_transit", "received", "cancelled"].includes(record.status)) fail(bad);
          fail("RF_TRANSFER_CLOSED");
        }
        // รับมอบ: แผนก RB หรือกลุ่มวางแผน (20261204010000 · เดิมแผนก SR)
        if (!master) fail("RF_FORBIDDEN");
        if (prev.status !== "in_transit" || record.status !== "received") fail("RF_INVALID_TRANSITION");
        if (!rfSame(prev, record, ["status", "qtyReceived", "condition", ...RF_NOOP.transfers])) fail(bad);
        const received = num(record.qtyReceived);
        if (received < 0 || received > prev.qtySent * 1.02) fail(bad);
        put({ ...prev, status: "received", qtyReceived: received, remaining: received, condition: record.condition || "ok", receivedAt: at, receivedBy: actor.name });
        // รับมอบใบส่งมอบไม่เขียนงาน BOM (ป้อนกลับเฉพาะตอนล็อตตกแต่งที่ QC ผ่านนับเข้า WO)
        return null;
      }
      if (list === "fgBoxes") {
        if (!prev) {
          if (!master) fail("RF_FORBIDDEN");
          // กล่องเกิดจากล็อตตกแต่งที่เพิ่งบันทึกในคำสั่งเดียวกันเท่านั้น (ฐานข้อมูลสร้างให้แล้ว) ไม่ใช่จาก client
          if (finishingNew.has(record.lotId)) return "skip";
          fail(bad);
        }
        // ทางเดียวของคำสั่ง (ตรงกับ rf_save_boxes ของ 20261207010000): สถานะอื่นที่ส่งมา (สำเนาผล QA ที่ client เปลี่ยนเอง) เมิน · ถึงปลายทางแล้ว = ส่งซ้ำ ไม่เขียน
        if (!["pending_wh", "in_stock", "hold", "shipped"].includes(record.status)) fail(bad);
        const step = RF_BOX_STEPS[action];
        if (!step || record.status !== step[1] || prev.status === step[1]) return "skip";
        // สิทธิ์: รับเข้า / ส่งมอบ = แผนก WH ทุกบทบาท หรือ admin · ย้อน = ผู้จัดการแผนก WH หรือ admin (กลุ่มวางแผนดูอย่างเดียว)
        const reversal = step[2] === "unreceive" || step[2] === "unship";
        const may = actor.role === "admin" || (actor.dept === "WH" && (!reversal || actor.role === "department_manager"));
        if (!may) fail("RF_FORBIDDEN");
        if (prev.status !== step[0]) fail("RF_INVALID_TRANSITION");
        // เหตุผลของการย้อน: รายการท้ายของ moves ที่ส่งมา (ชนิดตรงกับคำสั่ง) 3-300 ตัวอักษร
        let note = "";
        if (reversal) {
          const last = Array.isArray(record.moves) ? record.moves[record.moves.length - 1] : null;
          if (!last || typeof last !== "object" || last.kind !== step[2]) fail(bad);
          note = last.note === undefined || last.note === null ? "" : typeof last.note === "string" ? last.note.trim() : fail(bad);
          if (note.length < 3 || note.length > 300) fail(bad);
        }
        const out = { ...prev, status: step[1], moves: [...(prev.moves ?? []), { kind: step[2], at, by: actor.name, note }] };
        if (step[2] === "receive") { out.receivedAt = at; out.receivedBy = actor.name; }
        if (step[2] === "unreceive") { delete out.receivedAt; delete out.receivedBy; }
        if (step[2] === "ship") { out.shippedAt = at; out.shippedBy = actor.name; }
        if (step[2] === "unship") { delete out.shippedAt; delete out.shippedBy; }
        put(out);
        boxLots.set(prev.lotId, note);
        return null;
      }
      if (list === "qcRecords") {
        if (prev) fail("RF_INVALID_TRANSITION"); // ผลตรวจบันทึกแล้วแก้ไม่ได้
        if (!inDept("QA")) fail("RF_FORBIDDEN");
        const lot = next.lots.find((row) => row.id === record.lotId);
        if (!lot || lot.cancelled || !["pass", "hold", "fail"].includes(record.result) || !Array.isArray(record.tests) || !record.tests.length) fail(bad);
        if (lot.inProgress) fail(stale("lots", lot.id) ? "RF_STALE" : "RF_INVALID_TRANSITION");
        const keys = new Set();
        const tests = record.tests.map((test) => {
          const spec = R.SPECS.lab[test?.key];
          if (!spec || keys.has(test.key)) fail(bad);
          keys.add(test.key);
          return { key: test.key, value: num(test.value), pass: R.inSpec(test.value, spec) };
        });
        if (record.result === "pass" && !tests.every((test) => test.pass)) fail(bad);
        // ผล pass / fail บนล็อตที่กักอยู่ก่อนคำสั่งนี้ = หัวหน้า QA เท่านั้น (rf_save_qc ของ 20261221010000) · ล็อตเปลี่ยนหลัง base = RF_STALE ก่อน
        //   hold ซ้ำบนล็อตที่กัก และผลใดก็ได้บนล็อตที่ไม่ได้กัก = QA ทุกบทบาท / กลุ่มวางแผนเหมือนเดิม
        const before = current.lots.find((row) => row.id === lot.id);
        if (before?.qc === "hold" && ["pass", "fail"].includes(record.result) && !qaHead(actor)) fail(stale("lots", lot.id) ? "RF_STALE" : "RF_QA_HEAD_ONLY");
        qcNew.push({ id: record.id, lotId: lot.id, result: record.result });
        put({ ...clone(record), orderId: lot.orderId, stage: lot.stage, tests, inspector: actor.name, at });
        return null;
      }
      if (list === "ncrs") {
        if (!prev) {
          if (!inDept("QA")) fail("RF_FORBIDDEN");
          if (record.status !== "open") fail("RF_INVALID_TRANSITION");
          if (blank(record.title) || String(record.title).length > 200 || !next.lots.some((row) => row.id === record.lotId) || !Array.isArray(record.whys)) fail(bad);
          put({ ...clone(record), createdAt: at, createdBy: actor.name });
          return null;
        }
        if (prev.status === "closed") fail("RF_INVALID_TRANSITION");
        const filled = ["corrective", "preventive"].some((key) => String(record[key] ?? "") !== String(prev[key] ?? ""));
        if (filled && !(inDept("QA") || actor.dept === "RB")) fail("RF_FORBIDDEN");
        if (!rfSame(prev, record, ["status", "corrective", "preventive", "verification", ...RF_NOOP.ncrs])) fail(bad);
        const out = { ...prev, corrective: record.corrective ?? prev.corrective, preventive: record.preventive ?? prev.preventive };
        if (record.status === "closed") {
          if (!inDept("QA")) fail("RF_FORBIDDEN");
          if (blank(out.corrective) || blank(out.preventive)) fail(bad);
          Object.assign(out, { status: "closed", closedAt: at, closedBy: actor.name, verification: String(record.verification ?? "") });
        } else if (record.status !== "open" || String(record.verification ?? "") !== String(prev.verification ?? "")) fail(bad);
        put(out);
        return null;
      }
      // ใบสั่งซื้อ: สร้างใหม่ = กลุ่มวางแผนหรือสมาชิก RB (ordered ไม่มีข้อมูลการรับ) · หลังสร้างเปลี่ยนได้สองอย่างเท่านั้น: ตรวจสอบรับเข้า (ST หรือกลุ่มวางแผน: บรรทัดเดียวจากยังไม่รับเป็นรับแล้ว มากับล็อตวัตถุดิบใหม่ที่ตรงกันในคำสั่งเดียวกัน)
      // และยกเลิก (กลุ่มวางแผน: ใบ ordered ที่ไม่มีบรรทัดรับเข้า) · ที่เหลือ = RF_INVALID_TRANSITION · ใบที่ทุกบรรทัดรับครบเป็น received (ฐานข้อมูลตั้งเอง)
      if (list === "purchaseOrders") {
        const money = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1e9;
        const received = (line) => line.receivedKg !== null && line.receivedKg !== undefined;
        // รับสะสม / บรรทัดครบ (ตรงกับ private.rf_po_line_received / rf_po_line_done ของ 20261128020000)
        const round9 = (value) => Math.round(value * 1e9) / 1e9;
        const poReceived = (line) => (Array.isArray(line.receipts) && line.receipts.length ? round9(line.receipts.reduce((total, receipt) => total + (Number(receipt?.kg) || 0), 0)) : Number(line.receivedKg) || 0);
        const poClosed = (line) => Boolean(line.closedRemainder && typeof line.closedRemainder === "object") || (received(line) && !Array.isArray(line.receipts));
        const poDone = (line) => poClosed(line) || poReceived(line) >= line.qtyKg;
        const plain = (line) => ({ ...bomWithout(line, ["receivedKg", "lotNo", "expiry", "receivedAt", "receivedBy", "uom", "receipts", "closedRemainder"]), source: line.source ?? "rf" });
        const optText = (value, max) => value === undefined || value === null || (typeof value === "string" && value.length <= max);
        // บรรทัดของซื้อ (source bom): lotNo / expiry เป็น null เสมอ receivedKg เป็น null หรือ > 0 · รหัสยาวได้ 60 · source ที่ไม่รู้จักผิด
        const partShape = (line) => line.source !== "bom" || ((line.lotNo ?? null) === null && (line.expiry ?? null) === null && ((line.receivedKg ?? null) === null || (money(line.receivedKg) && line.receivedKg > 0)));
        // คำขอปิดยอดที่เหลือ: closedRemainder ไม่ส่ง / null หรือ object ที่ reason (ถ้ามี) เป็นข้อความไม่เกิน 300 ตัวอักษรหลังตัดช่องว่าง (ตรงกับ rf_po_parse_lines)
        const closeShape = (value) => value === undefined || value === null || (typeof value === "object" && !Array.isArray(value) && (value.reason === undefined || value.reason === null || (typeof value.reason === "string" && value.reason.trim().length <= 300)));
        // บรรทัดเคมี (ตรงกับ rf_po_parse_lines): receivedKg / lotNo / expiry มีครบทั้งสามหรือ null ทั้งสาม · receivedKg > 0 · เลขล็อตตามรูปแบบ · วันหมดอายุเป็นจำนวนเต็ม
        const chemShape = (line) => line.source === "bom" || ((line.receivedKg ?? null) === null
          ? (line.lotNo ?? null) === null && (line.expiry ?? null) === null
          : money(line.receivedKg) && line.receivedKg > 0 && typeof line.lotNo === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/.test(line.lotNo) && Number.isInteger(line.expiry));
        const shape = (line) => Boolean(line) && typeof line === "object" && !Array.isArray(line) && typeof line.materialCode === "string" && line.materialCode.length >= 1 && line.materialCode.length <= 60 && [undefined, "rf", "bom"].includes(line.source) && partShape(line) && chemShape(line) && closeShape(line.closedRemainder) && [line.needKg, line.shortageKg, line.safetyKg].every(money) && money(line.qtyKg) && typeof line.availableKg === "number" && Number.isFinite(line.availableKg) && Math.abs(line.availableKg) <= 1e9 && line.qtyKg > 0;
        if (!["ordered", "received", "cancelled"].includes(record.status) || !Array.isArray(record.lines) || !record.lines.length || record.lines.length > 100 || !record.lines.every(shape)) fail(bad);
        if (!optText(record.sourcePi, 60) || !optText(record.sourceRequisition, 60) || !optText(record.note, 300)) fail(bad);
        if (!prev) {
          if (!stOrAdmin) fail("RF_FORBIDDEN");
          if (action !== "createPurchaseOrder" || record.status !== "ordered") fail(bad); // ใบใหม่มากับคำสั่งสั่งซื้อและเป็น ordered เท่านั้น
          // รหัสไม่ซ้ำ (ไม่แยกตัวพิมพ์ ข้ามชนิด) · เคมี = วัตถุดิบที่มีอยู่และ active · ของซื้อ = ชิ้น PURCHASED ใน item master ของ BOM (รหัสตามที่เก็บ หน่วยจาก item master) แล้วสต็อกขั้นต่ำถูก upsert ที่ BOM
          const codes = new Set();
          const lines = record.lines.map((line) => {
            if (codes.has(line.materialCode.toUpperCase())) fail(bad);
            codes.add(line.materialCode.toUpperCase());
            if ([line.receivedKg, line.lotNo, line.expiry, line.receivedAt, line.receivedBy].some((value) => value !== null && value !== undefined)) fail(bad);
            if (line.closedRemainder && typeof line.closedRemainder === "object") fail(bad); // ใบใหม่มาพร้อมคำขอปิดยอดไม่ได้
            const common = { needKg: line.needKg, availableKg: line.availableKg, shortageKg: line.shortageKg, safetyKg: line.safetyKg, qtyKg: line.qtyKg, receivedKg: null, lotNo: null, expiry: null, receivedAt: null, receivedBy: null };
            if (line.source === "bom") {
              const item = bomLoad().items.find((row) => row.code === bomCode(line.materialCode) && row.kind === "PURCHASED") ?? fail(bad);
              // สต็อกขั้นต่ำของซื้อเปลี่ยนได้โดยกลุ่มวางแผนหรือแผนก ST (ไม่มีแถวสต็อก = 0) · ตรงกับ rf_save_purchase_orders
              // storedSafetyKg = ค่าที่หน้าต่างแสดงตอนเปิด: ส่งมาเท่ากัน = ผู้สั่งไม่ได้แก้ จึงไม่เขียนทับค่าที่ผู้อื่นเพิ่งตั้ง (ตรงกับ 20261120010000)
              const storedRow = bomLoad().stock.find((entry) => entry.itemCode === item.code);
              if (line.storedSafetyKg !== undefined && line.storedSafetyKg !== null && !money(line.storedSafetyKg)) fail(bad);
              if (storedRow && typeof line.storedSafetyKg === "number" && line.safetyKg === line.storedSafetyKg) return { materialCode: item.code, source: "bom", uom: item.uom, ...common, safetyKg: storedRow.safetyQty ?? 0 };
              // ST ที่ไม่ใช่กลุ่มวางแผนเปลี่ยนได้เฉพาะเมื่อส่ง storedSafetyKg มา (client รุ่นก่อนที่ไม่ส่งอาจถือค่าเก่า) ตรงกับ 20261122010000
              if (line.safetyKg !== (storedRow?.safetyQty ?? 0) && !(planner || (actor.dept === "ST" && typeof line.storedSafetyKg === "number"))) fail("RF_FORBIDDEN");
              ops.stock.push({ kind: "safety", code: item.code, qty: line.safetyKg });
              return { materialCode: item.code, source: "bom", uom: item.uom, ...common };
            }
            const material = next.materials.find((row) => row.code === line.materialCode);
            if (!material || material.active === false) fail(bad);
            return { materialCode: line.materialCode, source: "rf", uom: null, ...common };
          });
          put({
            id: record.id, status: "ordered", sourcePi: record.sourcePi ?? null, sourceRequisition: record.sourceRequisition ?? null, note: record.note ?? "",
            lines, createdAt: at, createdBy: actor.name, cancelledAt: null,
          });
          return null;
        }
        // ส่งมาเป็น "ใบใหม่" ด้วยเลขที่มีอยู่แล้ว (เวลาสร้างต่างจากที่เก็บ) = เลขเอกสารชนกัน (ชนเวอร์ชันถูกตัดสินก่อนหน้านี้เป็น RF_STALE) · สำเนาที่ตรงกับที่เก็บถูกข้ามไปแล้วตั้งแต่ก่อนถึงตรงนี้
        if (typeof record.createdAt === "number" && record.createdAt !== prev.createdAt) fail("RF_CONFLICT");
        // เทียบกับใบที่เก็บ: ช่องของใบ + ทุกบรรทัด (เวลา/ผู้รับ / รายการรับ / การปิดของ client ไม่นับ) · นับบรรทัดที่ client ขอรับเพิ่ม (ยอดสะสมมากกว่าที่เก็บ) และขอปิดยอดที่เหลือ
        // ตรงกับ rf_save_purchase_orders ของ 20261128020000: ยอดสะสมเท่าเดิม = ไม่เปลี่ยน (บรรทัดที่รับแล้ว ล็อต / วันหมดอายุต้องเท่าเดิม) · น้อยกว่าหรือลบออก = แก้ (ไม่ยอม)
        let other = record.lines.length !== prev.lines.length || ["sourcePi", "sourceRequisition", "note"].some((key) => (record[key] ?? "") !== (prev[key] ?? ""));
        const changed = [];
        const closes = [];
        if (!other) {
          record.lines.forEach((line, i) => {
            const old = prev.lines[i];
            if (bomCanon(plain(line)) !== bomCanon(plain(old))) { other = true; return; }
            const oldKg = old.receivedKg ?? null;
            const newKg = line.receivedKg ?? null;
            if (newKg === oldKg) {
              if (oldKg !== null && ((line.lotNo ?? null) !== (old.lotNo ?? null) || (line.expiry ?? null) !== (old.expiry ?? null))) other = true;
            } else if (newKg !== null && newKg > (oldKg ?? 0)) changed.push(i);
            else other = true;
            if (!(old.closedRemainder && typeof old.closedRemainder === "object") && line.closedRemainder && typeof line.closedRemainder === "object") closes.push(i);
          });
        }
        // ตรงกับที่เก็บทุกช่องที่ client บอกได้ = ไม่ทำอะไร (เช่น ส่งรายการรับปลอม หรือเอาการปิดออก: เป็นของเซิร์ฟเวอร์)
        if (!other && !changed.length && !closes.length && record.status === prev.status) return "skip";
        // ยกเลิก: สิทธิ์ก่อน (แผนก ST หรือ admin) แล้วค่อยตรวจสถานะ — เฉพาะใบ ordered ที่ไม่มีบรรทัดรับเข้าหรือปิดยอด
        if (record.status === "cancelled" && prev.status !== "cancelled") {
          if (!stOrAdmin) fail("RF_FORBIDDEN");
          if (action !== "cancelPurchaseOrder") fail(bad);
          if (prev.status !== "ordered" || other || changed.length || closes.length || prev.lines.some((old) => received(old) || Boolean(old.closedRemainder && typeof old.closedRemainder === "object"))) fail("RF_INVALID_TRANSITION");
          put({ ...prev, status: "cancelled", cancelledAt: at });
          return null;
        }
        // ปิดยอดที่เหลือ (closePurchaseLine): แผนก ST หรือ admin หนึ่งบรรทัดที่ยังไม่ครบ เหตุผล 3-300 · ไม่แตะสต็อก/ล็อต · closedRemainder = { kg, reason, at, by }
        if (closes.length) {
          if (!stOrAdmin) fail("RF_FORBIDDEN");
          if (action !== "closePurchaseLine") fail(bad);
          if (prev.status !== "ordered" || other) fail("RF_INVALID_TRANSITION");
          if (closes.length !== 1 || changed.length) fail(bad);
          const at2 = closes[0];
          const old = prev.lines[at2];
          if (poDone(old)) fail("RF_INVALID_TRANSITION");
          const reason = typeof record.lines[at2].closedRemainder.reason === "string" ? record.lines[at2].closedRemainder.reason.trim() : "";
          if (reason.length < 3) fail(bad);
          const closedLines = prev.lines.map((row, i) => (i === at2 ? { ...row, closedRemainder: { kg: Math.max(0, round9(row.qtyKg - poReceived(row))), reason, at, by: actor.name } } : row));
          put({ ...prev, lines: closedLines, status: closedLines.every(poDone) ? "received" : "ordered" });
          return null;
        }
        // ที่เหลือที่ยอมให้มีได้ทางเดียวคือรับเข้าหนึ่งบรรทัด (แผนก ST หรือ admin) ที่มาพร้อมล็อตใหม่ (เคมี) · รับซ้ำบรรทัดเดิมได้จนกว่าจะครบ
        if (!changed.length) fail("RF_INVALID_TRANSITION");
        if (!stOrAdmin) fail("RF_FORBIDDEN");
        if (action !== "receivePurchaseLine") fail(bad);
        if (prev.status !== "ordered" || other) fail("RF_INVALID_TRANSITION");
        if (changed.length !== 1 || receipts.length) fail(bad);
        const index2 = changed[0];
        const line = record.lines[index2];
        const prevLine = prev.lines[index2];
        // บรรทัดที่ครบแล้ว (รับถึงยอดสั่ง / ปิดยอด / บรรทัดรุ่นเก่าที่รับไปแล้ว) รับอีกไม่ได้ · ยอดครั้งนี้ = สะสมใหม่ − สะสมที่เก็บ (ไม่เชื่อส่วนต่างของ client)
        if (poDone(prevLine)) fail("RF_INVALID_TRANSITION");
        const kg = round9(line.receivedKg - (prevLine.receivedKg ?? 0));
        const stacked = (lotNo, expiry) => [...(Array.isArray(prevLine.receipts) ? prevLine.receipts : []), { kg, lotNo, expiry, at, by: actor.name }];
        if ((prevLine.source ?? "rf") === "bom") {
          // ของซื้อ: รับเฉพาะปริมาณ (ไม่มีล็อต/วันหมดอายุ) บวกยอดคงเหลือเฉพาะครั้งนี้และเขียนประวัติ receive ฝั่ง BOM · ห้ามมีล็อตวัตถุดิบมาด้วย (ตรวจท้ายคำสั่ง)
          if (!(money(line.receivedKg) && line.receivedKg > 0)) fail(bad);
          // ชิ้นต้องยังเป็นของซื้อใน item master (ตรงกับตรวจตอนรับใน rf_save_purchase_orders)
          if (!bomLoad().items.some((row) => row.code === prevLine.materialCode && row.kind === "PURCHASED")) fail(bad);
          partReceipts.push({ kind: "receive", code: prevLine.materialCode, qty: kg, ref: record.id });
          ops.stock.push(partReceipts.at(-1));
          const partLines = prev.lines.map((old, i) => (i === index2 ? { ...old, receivedKg: line.receivedKg, lotNo: null, expiry: null, receivedAt: at, receivedBy: actor.name, receipts: stacked(null, null) } : old));
          put({ ...prev, lines: partLines, status: partLines.every(poDone) ? "received" : "ordered" });
          return null;
        }
        if (!(money(line.receivedKg) && line.receivedKg > 0) || typeof line.expiry !== "number" || !(line.expiry > at) || typeof line.lotNo !== "string" || !line.lotNo) fail(bad);
        receipts.push({ materialCode: line.materialCode, kg, expiry: line.expiry, lotNo: line.lotNo });
        const lines = prev.lines.map((old, i) => (i === index2 ? { ...old, receivedKg: line.receivedKg, lotNo: line.lotNo, expiry: line.expiry, receivedAt: at, receivedBy: actor.name, receipts: stacked(line.lotNo, line.expiry) } : old));
        put({ ...prev, lines, status: lines.every(poDone) ? "received" : "ordered" });
        return null;
      }
      if (list === "chemDocs") return chemDoc(prev, record, put, bad);
      // molds: เพิ่ม/แก้นิยามและบันทึกล้าง = กลุ่มวางแผนหรือแผนก RB · ยอดใช้งานสะสมนับจากล็อตฉีด/อบเท่านั้น
      if (!master) fail("RF_FORBIDDEN");
      if (blank(record.name) || String(record.name).length > 120 || !["die", "mold", "line"].includes(record.kind) || !["m", "pcs", "shot"].includes(record.unit)) fail(bad);
      if (!Number.isInteger(record.perCycle) || record.perCycle < 1 || !(num(record.cleanEvery) > 0) || !(num(record.pmLimit) > 0)) fail(bad);
      const definition = { name: record.name, kind: record.kind, unit: record.unit, perCycle: record.perCycle, cleanEvery: record.cleanEvery, pmLimit: record.pmLimit };
      if (!prev) {
        put({ id: record.id, ...definition, usageSinceClean: 0, totalUsage: 0, lastCleanAt: at });
        return null;
      }
      const cleaning = record.usageSinceClean === 0 && prev.usageSinceClean > 0;
      // ต่างจากของเดิมแค่ยอดใช้งาน (ฐานข้อมูลนับเอง) และไม่ใช่การล้าง = ไม่มีอะไรเปลี่ยน
      if (!cleaning && rfSame(prev, record, ["usageSinceClean", "totalUsage", "lastCleanAt"])) return "skip";
      const out = { ...prev, ...definition };
      if (cleaning) { out.usageSinceClean = 0; out.lastCleanAt = at; }
      put(out);
      return null;
    };
    // เอกสารคลังเคมี ST / RB (ตรงกับ private.rf_save_chem_docs ของ 20261220010000) · ลำดับตรวจ: ชน → สิทธิ์ → ทาง → เนื้อหา (RF_INVALID_CHEM)
    // ระเบียนเดิม: client บอกได้แค่สถานะ (ยกเลิก ปิดยอด รับ ปฏิเสธ) และยอดจ่ายสะสม issuedKg ของใบขอเบิก · ใบนับแก้ไม่ได้ · ไม่มีอะไรเปลี่ยนตามความหมาย = ข้าม
    function chemDoc(prev, record, put, bad) {
      const plainText = (value, min, max = 300) => {
        if (value !== undefined && value !== null && typeof value !== "string") fail(bad);
        const out = String(value ?? "").trim();
        if (out.length < min || out.length > max) fail(bad);
        return out;
      };
      const kgIn = (value) => (value === undefined || value === null ? null : typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1e9 ? value : fail(bad));
      const status = plainText(record.status, 0, 20);
      const clines = Array.isArray(record.lines) ? record.lines : [];
      const lotAt = (lotNo) => next.materialLots.findIndex((row) => row.lotNo === lotNo);
      const setLot = (index, patch) => { next.materialLots[index] = { ...next.materialLots[index], ...patch }; stampVersion("materialLots", next.materialLots[index].lotNo); };
      const anyLotStale = () => next.materialLots.some((row) => stale("materialLots", row.lotNo));
      if (prev) {
        if (typeof record.createdAt === "number" && record.createdAt !== prev.createdAt) fail(stale("chemDocs", prev.id) ? "RF_STALE" : "RF_CONFLICT");
        let changed = status !== "" && status !== prev.status;
        if (prev.kind === "request" && !changed) prev.lines.forEach((old, i) => { const kg = clines[i]?.issuedKg; if (typeof kg === "number" && Math.abs(kg - old.issuedKg) > 0.0000005) changed = true; });
        if (prev.kind === "count" || !changed) return "skip";
        if (stale("chemDocs", prev.id)) fail("RF_STALE");
        if (action === "issueChemicals") {
          if (prev.kind !== "request") fail(bad);
          if (!stOrAdmin) fail("RF_FORBIDDEN");
          if (!["open", "partial"].includes(prev.status)) fail("RF_INVALID_TRANSITION");
          if (clines.length !== prev.lines.length) fail(bad);
          let any = false;
          const lines = prev.lines.map((old, i) => {
            const line = clines[i];
            if (!rfPlain(line) || line.materialCode !== old.materialCode) fail(bad);
            let kg = round6((kgIn(line.issuedKg) ?? old.issuedKg) - old.issuedKg);
            if (kg < 0) fail(bad);
            if (kg === 0) return old;
            const left = old.qtyKg - old.issuedKg;
            if (kg > left + 0.000001) fail(bad);
            kg = Math.min(kg, left);
            if (kg <= 0) return old;
            any = true;
            // FEFO จากคลัง ST: available ไม่หมดอายุ (ข้ามล็อตกักกัน) หักที่ใบเบิกเดิมของคลัง ST ที่ค้างชั่งจองไว้ · ย้าย qtyKg → rbKg ทันที
            const { picks, shortage } = R.allocateFefo(next.materialLots, old.materialCode, kg, at, R.weighingReservedKg(next.requisitions, "ST"), "ST");
            if (shortage > 1e-9) fail(anyLotStale() ? "RF_STALE" : "RF_INSUFFICIENT_STOCK");
            const issues = [...(Array.isArray(old.issues) ? old.issues : [])];
            for (const pick of picks) {
              const index = lotAt(pick.lotNo);
              const lot = next.materialLots[index];
              const take = round6(pick.kg);
              setLot(index, { qtyKg: round6(lot.qtyKg - take), rbKg: round6((lot.rbKg ?? 0) + take) });
              issues.push({ lotNo: pick.lotNo, kg: take, at, by: actor.name });
            }
            return { ...old, issuedKg: round6(old.issuedKg + kg), issues };
          });
          if (!any) fail(bad);
          const done = lines.every((line) => line.issuedKg >= line.qtyKg);
          put({ ...prev, lines, status: done ? "done" : "partial", ...(done ? { doneAt: at, doneBy: actor.name } : {}) });
          return null;
        }
        if (action === "cancelChemicalRequest") {
          if (prev.kind !== "request" || status !== "cancelled") fail(bad);
          if (!chemSide) fail("RF_FORBIDDEN");
          if (prev.status !== "open" || prev.lines.some((line) => line.issuedKg > 0)) fail("RF_INVALID_TRANSITION");
          put({ ...prev, status: "cancelled", reason: plainText(record.reason, 0), doneAt: at, doneBy: actor.name });
          return null;
        }
        if (action === "closeChemicalRequest") {
          if (prev.kind !== "request" || status !== "closed") fail(bad);
          if (!stOrAdmin) fail("RF_FORBIDDEN");
          if (!["open", "partial"].includes(prev.status)) fail("RF_INVALID_TRANSITION");
          put({ ...prev, status: "closed", reason: plainText(record.reason, 3), doneAt: at, doneBy: actor.name });
          return null;
        }
        if (action === "receiveChemicalReturn" || action === "rejectChemicalReturn") {
          const receive = action === "receiveChemicalReturn";
          if (prev.kind !== "return" || status !== (receive ? "received" : "rejected")) fail(bad);
          if (!stOrAdmin) fail("RF_FORBIDDEN");
          if (prev.status !== "pending") fail("RF_INVALID_TRANSITION");
          const reason = plainText(record.reason, receive ? 0 : 3);
          // รับทั้งใบตามยอดที่ส่ง (เข้าคลัง ST) หรือปฏิเสธ (กลับคลัง RB) ไม่มีรับบางส่วน
          for (const line of prev.lines) {
            const index = lotAt(line.lotNo);
            if (index === -1) fail(bad);
            const lot = next.materialLots[index];
            setLot(index, receive ? { qtyKg: round6(lot.qtyKg + line.kg) } : { rbKg: round6((lot.rbKg ?? 0) + line.kg) });
          }
          put({ ...prev, status: receive ? "received" : "rejected", reason, lines: receive ? prev.lines.map((line) => ({ ...line, receivedKg: line.kg })) : prev.lines, doneAt: at, doneBy: actor.name });
          return null;
        }
        fail(bad);
      }
      if (action === "requestChemicals") {
        if (!chemSide) fail("RF_FORBIDDEN");
        if (!record.id.startsWith("CR-")) fail(bad);
        const note = plainText(record.note, 0);
        if (clines.length < 1 || clines.length > 100) fail(bad);
        const codes = new Set();
        const lines = clines.map((line) => {
          if (!rfPlain(line)) fail(bad);
          const code = plainText(line.materialCode, 1, 40);
          if (codes.has(code)) fail(bad);
          codes.add(code);
          const material = next.materials.find((row) => row.code === code);
          if (!material || material.active === false) fail(bad);
          const kg = kgIn(line.qtyKg);
          if (kg === null || !(round6(kg) > 0)) fail(bad);
          return { materialCode: material.code, qtyKg: round6(kg), issuedKg: 0, issues: [] };
        });
        put({ id: record.id, kind: "request", status: "open", lines, note, reason: "", createdAt: at, createdBy: actor.name });
        return null;
      }
      if (action === "returnChemicals" || action === "countRbStock") {
        const back = action === "returnChemicals";
        // คืน = ฝ่ายวางแผนคลังเคมี / RB · นับคลัง RB = ฝ่ายวางแผนคลังเคมี หรือผู้จัดการแผนก RB (ผู้จัดการแผนกอื่นไม่ได้)
        if (back ? !chemSide : !chemCount) fail("RF_FORBIDDEN");
        if (!record.id.startsWith(back ? "CT-" : "CC-")) fail(bad);
        const note = plainText(record.note, 0);
        const reason = plainText(record.reason, back ? 0 : 3);
        if (clines.length < 1 || clines.length > 100) fail(bad);
        const lots = new Set();
        for (const line of clines) {
          if (!rfPlain(line)) fail(bad);
          const lotNo = plainText(line.lotNo, 1, 60);
          if (lots.has(lotNo)) fail(bad);
          lots.add(lotNo);
        }
        const lines = clines.map((line) => {
          const index = lotAt(String(line.lotNo).trim());
          if (index === -1) fail(bad);
          const lot = next.materialLots[index];
          if (back) {
            const kg = kgIn(line.kg);
            if (kg === null || !(round6(kg) > 0)) fail(bad);
            if (round6(kg) > (lot.rbKg ?? 0)) fail(stale("materialLots", lot.lotNo) ? "RF_STALE" : bad);
            setLot(index, { rbKg: round6((lot.rbKg ?? 0) - round6(kg)) });
            return { lotNo: lot.lotNo, materialCode: lot.materialCode, kg: round6(kg), receivedKg: null };
          }
          const counted = kgIn(line.countedKg);
          if (counted === null) fail(bad);
          // ยอดนับไม่เกินยอดรับเข้า − คลัง ST − ที่คืนระหว่างทาง
          if (round6(counted) > lot.initialKg - lot.qtyKg - transitKg(lot.lotNo) + 0.000001) fail(stale("materialLots", lot.lotNo) ? "RF_STALE" : bad);
          const beforeKg = lot.rbKg ?? 0;
          if (round6(counted) !== beforeKg) setLot(index, { rbKg: round6(counted) });
          return { lotNo: lot.lotNo, materialCode: lot.materialCode, beforeKg, countedKg: round6(counted) };
        });
        put({ id: record.id, kind: back ? "return" : "count", status: back ? "pending" : "done", lines, note, reason, createdAt: at, createdBy: actor.name, ...(back ? {} : { doneAt: at, doneBy: actor.name }) });
        return null;
      }
      fail(bad);
    }
    const seen = new Set();
    for (const list of RF_LISTS) {
      const bad = RF_BAD[list];
      for (const raw of changes[list]?.upsert ?? []) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(bad);
        const record = list === "recipes" ? rfCanonRecipe(raw) : list === "orders" ? bomWithout(raw, ["itemCode", "stdColor"]) : raw;
        const key = list === "materials" ? record.code : list === "materialLots" ? record.lotNo : record.id;
        if (typeof key !== "string" || !RF_CODE[list].test(key)) fail(bad);
        if (list === "recipes" && !(Number.isInteger(record.revision) && record.revision >= 1 && record.revision <= 9999)) fail(bad);
        const id = RF_ID[list](record);
        if (seen.has(`${list}|${id}`)) fail(bad);
        seen.add(`${list}|${id}`);
        const index = next[list].findIndex((row) => RF_ID[list](row) === id);
        const prev = index === -1 ? null : next[list][index];
        // สถานะใช้ผสมแล้วของใบเบิกเป็นของเซิร์ฟเวอร์ (คำนวณจากล็อตผสม): สำเนาที่ client เปลี่ยนแค่สถานะ โดยไม่ได้จ่ายบรรทัดใดเพิ่ม = เมิน
        if (list === "requisitions" && prev && record.status === "consumed" && action === "recordMixing"
          && bomCanon((prev.lines ?? []).map((line) => line?.actualKg ?? null)) === bomCanon((record.lines ?? []).map((line) => line?.actualKg ?? null))) continue;
        // เท่าของล่าสุดทุกช่อง (ไม่นับตราของเซิร์ฟเวอร์) = ไม่ทำอะไร ไม่ตรวจชน ไม่ตรวจสิทธิ์ (เหมือนตัวเขียนของฐานข้อมูล)
        // เอกสารคลังเคมีตัดสินว่า "เปลี่ยน" และ "ชน" ตามความหมายของคำสั่งในตัวเขียนของตัวเอง (chemDoc)
        if (prev && list !== "chemDocs" && !(list === "purchaseOrders" && typeof record.createdAt === "number" && record.createdAt !== prev.createdAt) && rfSame(rfNorm(list, prev), rfNorm(list, record), RF_NOOP[list])) continue;
        // คำสั่งคลังเคมี (ตรงกับ private.rf_check_chem_lot_copies): สำเนาล็อตต้องตรงกับที่เก็บทุกช่องยกเว้นยอด · ล็อตใหม่ / ต่างจากที่เก็บ = RF_INVALID_CHEM (ล็อตเปลี่ยนหลังเวอร์ชันฐาน = RF_STALE)
        if (list === "materialLots" && RF_CHEM_ACTIONS.includes(action)) fail(prev && stale(list, id) ? "RF_STALE" : "RF_INVALID_CHEM");
        // ชนก่อนสิทธิ์/เนื้อหาเสมอ: ระเบียนถูกผู้อื่นแก้/เพิ่มหลัง base (รวมเลข WO ซ้ำ) = ฝั่ง client ถือสำเนาเก่า ต้องได้ RF_STALE ไม่ใช่ RF_FORBIDDEN
        if (prev && list !== "chemDocs" && stale(list, id)) fail("RF_STALE");
        if (list === "materials") {
          // สั่งซื้อ: วัตถุดิบที่มากับใบสั่งซื้อแก้ได้เฉพาะ safetyKg ของวัตถุดิบที่มีอยู่ (ที่เหลือหรือวัตถุดิบใหม่ = RF_INVALID_MATERIAL)
          if (action === "createPurchaseOrder" && (!prev || !rfSame(rfNorm(list, prev), rfNorm(list, record), [...RF_MATERIAL_STAMPS, "safetyKg"]))) fail(bad);
          rfText(record.name, 160, bad);
          if (record.active !== undefined && record.active !== null && typeof record.active !== "boolean") fail(bad);
          // รหัสที่ต่างจากของเดิมแค่ตัวพิมพ์ = ซ้ำ
          if (!prev && next.materials.some((row) => row.code.toUpperCase() === record.code.toUpperCase())) fail("RF_CONFLICT");
          // สต็อกขั้นต่ำ 0–1e9 kg · อายุการเก็บ 1–3650 วัน (จำนวนเต็ม) · ไม่ส่ง = คงค่าเดิม (ใหม่ 0 และ 180)
          const safetyKg = record.safetyKg ?? prev?.safetyKg ?? 0;
          const shelfLifeDays = record.shelfLifeDays ?? prev?.shelfLifeDays ?? 180;
          if (typeof safetyKg !== "number" || !(safetyKg >= 0 && safetyKg <= 1e9) || !Number.isInteger(shelfLifeDays) || shelfLifeDays < 1 || shelfLifeDays > 3650) fail(bad);
          const out = { ...clone(record), safetyKg, shelfLifeDays, createdAt: prev?.createdAt ?? at, createdBy: prev?.createdBy ?? actor.name, updatedAt: at, updatedBy: actor.name };
          if (prev) next.materials[index] = out; else next.materials.push(out);
        } else if (list === "recipes") {
          if (!["draft", "approved", "superseded"].includes(record.status)) fail(bad);
          const siblings = next.recipes.filter((row) => row.id === record.id);
          if (typeof record.productCode !== "string" || record.productCode.length > 60) fail(bad);
          if (!rfStagesValid(record.stages)) fail(bad);
          if (!Array.isArray(record.items) || !record.items.length || record.items.length > 100) fail(bad);
          // วัตถุดิบในสูตรต้องมีอยู่ ไม่ซ้ำ phr > 0 · วัตถุดิบที่เลิกใช้แล้วใส่ได้เฉพาะที่ revision ก่อนหน้า/แถวเดิมใช้อยู่
          const before = prev ?? siblings.slice().sort((a, b) => b.revision - a.revision)[0];
          const codes = new Set();
          // สูตรแบบน้ำหนัก (ตรงกับ private.rf_parse_items): ทุกบรรทัดมี kg เป็นตัวเลข 0 หรือ 0.001–10000 ไม่เกิน 4 ตำแหน่ง unit kg|g stage 0..3 · ปนกับ PHR ไม่ได้ · ต้องมี kg > 0 อย่างน้อยหนึ่งบรรทัด
          // เซิร์ฟเวอร์เขียน phr = kg และ batchKg = ผลรวม kg (ปัด 4 ตำแหน่ง) เอง ไม่ใช้ค่าที่ client ส่งมา
          const weightItems = record.items.filter((item) => rfPlain(item) && item.kg !== undefined);
          const weightMode = weightItems.length > 0;
          if (weightMode && weightItems.length !== record.items.length) fail(bad);
          for (const item of record.items) {
            const material = next.materials.find((row) => row.code === item?.materialCode);
            if (!material || codes.has(item.materialCode)) fail(bad);
            if (weightMode) {
              if (typeof item.kg !== "number" || !Number.isFinite(item.kg) || item.kg < 0 || item.kg > 10000 || (item.kg > 0 && item.kg < 0.001) || Math.abs(item.kg * 1e4 - Math.round(item.kg * 1e4)) > 1e-6) fail(bad);
              if (!["kg", "g"].includes(item.unit ?? "kg") || !Number.isInteger(item.stage) || item.stage < 0 || item.stage > 3) fail(bad);
            } else if (!(Number(item?.phr) > 0) || ![1, 2].includes(item.stage)) fail(bad);
            codes.add(item.materialCode);
            if (material.active === false && !(before?.items ?? []).some((row) => row.materialCode === item.materialCode)) fail(bad);
          }
          if (weightMode) {
            if (!record.items.some((item) => item.kg > 0)) fail(bad);
            record.items = record.items.map((item) => ({ ...item, unit: item.unit ?? "kg", phr: item.kg }));
            record.batchKg = Math.round(record.items.reduce((sum, item) => sum + item.kg, 0) * 1e4) / 1e4;
          }
          if (!(Number(record.batchKg) > 0) || !(Number(record.yieldPerKg) > 0)) fail(bad);
          if (record.extrusionSpec !== undefined && !rfExtrusionSpecValid(record.extrusionSpec)) fail(bad);
          if (!prev) {
            // ระเบียนใหม่เริ่มเป็นร่างเสมอ · revision ต้องเป็นล่าสุด + 1 (สูตรใหม่ = 1) มีผู้อื่นแก้สูตรนี้หลัง base = ถือสำเนาเก่า
            if (record.status !== "draft") fail("RF_INVALID_TRANSITION");
            if (!siblings.length) {
              if (next.recipes.some((row) => row.id.toUpperCase() === record.id.toUpperCase())) fail("RF_CONFLICT");
              if (record.revision !== 1) fail("RF_REVISION_ORDER");
            } else {
              if (record.revision !== Math.max(...siblings.map((row) => row.revision)) + 1) {
                if (siblings.some((row) => stale("recipes", RF_ID.recipes(row)))) fail("RF_STALE");
                fail("RF_REVISION_ORDER");
              }
              if (siblings.some((row) => row.status === "draft")) fail("RF_INVALID_TRANSITION");
            }
          } else if (prev.status === "draft") {
            if (record.status === "draft") { /* แก้ร่าง: กลุ่มวางแผนหรือสมาชิก RB (ตรวจที่ส่วนแล้ว) */ }
            else if (record.status === "approved") {
              if (!head) fail("RF_FORBIDDEN");
              if (!rfSame(prev, record, RF_RECIPE_OWNED)) fail("RF_INVALID_TRANSITION");
              approvedNow.push(record);
            } else fail("RF_INVALID_TRANSITION");
          } else if (prev.status === "approved") {
            if (!rfSame(prev, record, RF_RECIPE_OWNED)) fail("RF_REVISION_IMMUTABLE");
            if (record.status !== "superseded") fail("RF_INVALID_TRANSITION");
            supersededSent.push(record);
          } else fail("RF_REVISION_IMMUTABLE");
          const out = clone(record);
          out.createdAt = prev?.createdAt ?? at;
          out.createdBy = prev?.createdBy ?? actor.name;
          if (out.status === "approved") { out.approvedAt = prev?.approvedAt ?? at; out.approvedBy = prev?.approvedBy ?? actor.name; } else { delete out.approvedAt; delete out.approvedBy; }
          if (out.status === "superseded") out.supersededAt = prev?.supersededAt ?? at; else delete out.supersededAt;
          if (prev) next.recipes[index] = out; else next.recipes.push(out);
        } else if (list === "orders") {
          if (!RF_ORDER_STATUSES.includes(record.status)) fail(bad);
          if (!(Number(record.targetQty) > 0) || !String(record.customer ?? "").trim() || !(Number(record.producedQty ?? 0) >= 0)) fail(bad);
          if (!prev) {
            // ใบสั่งผลิตใหม่ = กลุ่มวางแผนเท่านั้น (โรงงานขั้น 6) · แผนก RB และหัวหน้า RB ไม่เปิดเอง
            if (!planner) fail("RF_FORBIDDEN");
            if (record.status !== "planned") fail("RF_INVALID_TRANSITION");
            if (Number(record.producedQty ?? 0) !== 0) fail(bad);
            if (record.sourceJobId !== undefined && record.sourceJobId !== null && !RF_CODE.orders.test(String(record.sourceJobId))) fail(bad);
            const recipe = next.recipes.find((row) => row.id === record.recipeId && (record.recipeRevision === undefined || record.recipeRevision === null ? row.status === "approved" : row.revision === record.recipeRevision));
            if (!recipe || recipe.status !== "approved") {
              if (next.recipes.some((row) => row.id === record.recipeId && stale("recipes", RF_ID.recipes(row)))) fail("RF_STALE");
              fail("RF_INVALID_RECIPE");
            }
            let uom = recipe.uom;
            if (record.sourceJobId) {
              // งานต้องเป็นงาน RB ที่ยังไม่ done ของใบที่ปล่อยผลิตแล้ว และยังไม่ถูกผูก (หรือผูกกับ WO ที่ยกเลิกแล้ว) · ไม่บังคับกิโลกรัม (ผูกด้วย 0)
              const job = bomLoad().jobs.find((row) => row.id === record.sourceJobId);
              const jobOrder = job ? bomLoad().orders.find((row) => row.id === job.orderId) : null;
              const priorCancelled = job?.externalRef && next.orders.some((row) => row.id === job.externalRef.woId && row.status === "cancelled");
              if (!job || job.dept !== "RB" || job.status === "done" || !["released", "in_progress"].includes(jobOrder?.status) || (job.externalRef && !priorCancelled) || ops.link.some((item) => item.job === job.id)) fail("RF_INVALID_SOURCE_JOB");
              ops.link.push({ job: job.id, woId: record.id, kg: Number(record.targetKg) || 0 });
              uom = job.uom;
            }
            // สินค้า/หน่วย/revision ได้จากสูตรหรืองาน BOM ไม่เชื่อ client
            const created = { ...clone(record), productCode: recipe.productCode, uom, recipeRevision: recipe.revision, producedQty: 0, createdAt: at, createdBy: actor.name };
            delete created.productName; // สินค้าอ้างจากรหัสสูตร + รหัสสินค้า ไม่มีชื่อสินค้า
            next.orders.push(created);
          } else {
            const from = prev.status;
            const to = record.status;
            // ยอดผลิตมาจากล็อตตกแต่งที่นับแล้ว ฐานข้อมูลคำนวณเอง (ไม่รับค่าจาก client) · เปลี่ยนสถานะ = กลุ่มวางแผนหรือสมาชิก RB เท่านั้น (QA เพิ่มยอดผ่านผลตรวจ ซึ่งไม่ผ่านระเบียนใบสั่งผลิต)
            if (!master) fail("RF_FORBIDDEN");
            if (!rfSame(prev, record, RF_ORDER_OWNED)) fail("RF_INVALID_ORDER");
            // ปล่อยผลิต (planned → released) = กลุ่มวางแผนเท่านั้น (โรงงานขั้น 6) · RB และหัวหน้า RB เริ่มงาน พัก ผลิตต่อ ปิดงานได้ตามเดิม
            if (to === "released" && from !== to && !planner) fail("RF_FORBIDDEN");
            if (from !== to && !(RF_FLOW[from] ?? []).includes(to)) fail("RF_INVALID_TRANSITION");
            const out = { ...clone(record), createdAt: prev.createdAt, createdBy: prev.createdBy, producedQty: prev.producedQty };
            for (const stampKey of ["releasedAt", "releasedBy", "completedAt", "cancelledAt", "stdColor"]) if (prev[stampKey] !== undefined) out[stampKey] = prev[stampKey];
            if (from !== to) {
              if (to === "released") { out.releasedAt = at; out.releasedBy = actor.name; }
              if (to === "completed") out.completedAt = at;
              if (to === "cancelled") {
                out.cancelledAt = at;
                if (prev.sourceJobId) ops.unlink.push({ job: prev.sourceJobId, woId: prev.id });
              }
            }
            next.orders[index] = out;
          }
        } else if (shop(list, prev, record, index) === "skip") continue;
        stampVersion(list, id);
      }
    }
    // อนุมัติ revision ใหม่ = revision ที่อนุมัติอยู่เดิมของรหัสเดียวกันถูกแทนที่ในคำสั่งเดียวกัน (อนุมัติได้ครั้งละหนึ่ง revision ต่อรหัส)
    for (const recipe of approvedNow) {
      for (const row of next.recipes) {
        if (row.id === recipe.id && row.revision !== recipe.revision && row.status === "approved") {
          row.status = "superseded";
          row.supersededAt = at;
          stampVersion("recipes", RF_ID.recipes(row));
        }
      }
    }
    for (const recipe of supersededSent) if (!approvedNow.some((row) => row.id === recipe.id)) fail("RF_INVALID_TRANSITION"); // แทนที่ได้เฉพาะพร้อมการอนุมัติ revision ใหม่ของรหัสเดียวกัน
    for (const row of next.recipes) if (row.status === "approved" && next.recipes.some((other) => other !== row && other.id === row.id && other.status === "approved")) fail("RF_INVALID_RECIPE");
    // ---- กล่องทั้งล็อต (ตรงกับ rf_save_boxes ของ 20261207010000): รับเข้า = ไม่มีกล่อง pending_wh ของล็อตเหลือ แล้วนับยอดเข้างาน RB ----
    // ย้อนรับเข้า = ไม่มีกล่องที่ส่งมอบแล้ว / กัก (RF_INVALID_TRANSITION) และไม่มีกล่องที่ยังอยู่ในคลัง (RF_INVALID_BOX) แล้วถอนยอด · ใบ completed ถอนไม่ได้
    // ถอนยอดที่ล็อตนับเข้างาน RB ไว้ (ตรงกับ private.rf_box_uncredit): ใบ released / in_progress = ถอนยอดจากงาน
    // kind unreceive (WH ย้อนรับเข้า): ใบ completed = RF_INVALID_TRANSITION · อื่น / ไม่พบงาน = ล้างค่าที่จำไว้อย่างเดียว
    // kind qa_fail (QA ตัดสินไม่ผ่าน · บันทึกได้เสมอ): ใบที่ไม่ใช่ released / in_progress หรือไม่พบงาน = ไม่ถอนและคงค่าที่จำไว้
    const uncredit = (li, kind, note) => {
      const lot = next.lots[li];
      if (!lot.whCredit) return;
      const job = bomLoad().jobs.find((row) => row.id === lot.whCredit.jobNo);
      const bomOrder = job ? bomLoad().orders.find((row) => row.id === job.orderId) : null;
      const open = Boolean(job) && ["released", "in_progress"].includes(bomOrder?.status);
      if (kind === "qa_fail" && !open) return;
      if (kind === "unreceive" && bomOrder?.status === "completed") fail("RF_INVALID_TRANSITION");
      if (open) ops.credit.push({ kind, job: job.id, qty: lot.whCredit.qty, lotId: lot.id, note });
      next.lots[li] = { ...lot, whCredit: null };
      stampVersion("lots", lot.id);
    };
    for (const [lotId, note] of boxLots) {
      if (action !== "receiveBoxes" && action !== "reverseBoxReceipt") continue;
      const boxes = next.fgBoxes.filter((box) => box.lotId === lotId);
      const li = next.lots.findIndex((row) => row.id === lotId);
      if (li === -1) fail("RF_INVALID_BOX");
      const lot = next.lots[li];
      if (action === "receiveBoxes") {
        if (boxes.some((box) => box.status === "pending_wh")) fail("RF_INVALID_BOX");
        const qty = Math.round(Number(lot.goodQty) * 1e9) / 1e9;
        if (lot.destination !== "customer" || lot.whCredit || !(qty > 0)) continue;
        const wo = next.orders.find((row) => row.id === lot.orderId);
        const job = rfLinkedJob(wo);
        const bomOrder = job ? bomLoad().orders.find((row) => row.id === job.orderId) : null;
        if (!job || job.externalRef?.woId !== wo.id || job.status === "done" || !["released", "in_progress"].includes(bomOrder?.status)) continue;
        next.lots[li] = { ...lot, whCredit: { jobNo: job.id, qty } };
        stampVersion("lots", lotId);
        ops.credit.push({ kind: "credit", job: job.id, qty, lotId });
      } else {
        if (boxes.some((box) => box.status === "shipped" || box.status === "hold")) fail("RF_INVALID_TRANSITION");
        if (boxes.some((box) => box.status === "in_stock")) fail("RF_INVALID_BOX");
        uncredit(li, "unreceive", note);
      }
    }
    // ---- ตรวจความครบของคำสั่ง และคำนวณตัวเลขที่ฐานข้อมูลคำนวณเอง ----
    // รับบรรทัดของซื้อมาพร้อมล็อตวัตถุดิบไม่ได้ (ตรงกับตรวจใน app_rf_save)
    if (partReceipts.length && newLots.length) fail("RF_INVALID_PURCHASE");
    // ตรวจสอบรับเข้า: ล็อตวัตถุดิบใหม่ล็อตเดียวของคำสั่งนี้ ต้องตรงกับบรรทัดที่รับ (เลขล็อต วัตถุดิบ ปริมาณ วันหมดอายุ)
    for (const receipt of receipts) {
      const lot = newLots.length === 1 ? next.materialLots.find((row) => row.lotNo === newLots[0]) : null;
      if (!lot || lot.lotNo !== receipt.lotNo || lot.materialCode !== receipt.materialCode || lot.qtyKg !== receipt.kg || lot.initialKg !== receipt.kg || lot.expiry !== receipt.expiry) fail("RF_INVALID_PURCHASE");
    }
    // ผลตรวจ: ผลตัดสินต้องตรงกับสถานะ QC ของล็อตหลังบันทึก · กล่องที่ยังไม่ส่งตามผล QC (ผ่าน = พร้อมส่ง ไม่ผ่าน/รอตัดสิน = hold)
    for (const item of qcNew) {
      const lot = next.lots.find((row) => row.id === item.lotId);
      if (!lot || lot.qc !== item.result) fail("RF_INVALID_QC");
      next.fgBoxes.forEach((box, i) => {
        // ผ่าน = เฉพาะกล่องที่กักไว้กลับที่เดิม (WH รับแล้ว = in_stock · ยังไม่รับ = pending_wh) · อื่น = กล่องที่ยังไม่ส่งมอบและยังไม่กักเป็น hold (ตรงกับ rf_save_qc ของ 20261207010000)
        const moves = lot.qc === "pass" ? box.status === "hold" : box.status !== "shipped" && box.status !== "hold";
        const status = lot.qc !== "pass" ? "hold" : box.receivedAt ? "in_stock" : "pending_wh";
        if (box.lotId === lot.id && moves) { next.fgBoxes[i] = { ...box, status }; stampVersion("fgBoxes", box.id); }
      });
      // fail ของล็อตที่ WH รับเข้าและนับยอดเข้างาน RB แล้ว: ถอนยอดในคำสั่งเดียวกัน (อ้างเลขผลตรวจ) · ใบปิดแล้ว = บันทึก fail ได้ ไม่ถอน
      if (item.result === "fail") uncredit(next.lots.findIndex((row) => row.id === lot.id), "qa_fail", item.id);
    }
    // ยอดส่งต่อของล็อต = ผลรวมที่ส่งมอบไปแล้วทุกใบ + ที่ล็อตของสถานีถัดไปหยิบโดยตรง
    const taken = new Map();
    for (const lot of next.lots) {
      if (lot.cancelled) continue;
      for (const src of lot.sources ?? []) if (src?.type === "lot") taken.set(src.id, (taken.get(src.id) ?? 0) + (Number(src.qty) || 0));
    }
    next.lots.forEach((lot, i) => {
      const sent = round3(next.transfers.filter((row) => row.lotId === lot.id && row.status !== "cancelled").reduce((sum, row) => sum + row.qtySent, 0) + (taken.get(lot.id) ?? 0));
      if (Math.abs(sent - Number(lot.transferredQty ?? 0)) > 1e-9) { next.lots[i] = { ...lot, transferredQty: sent }; stampVersion("lots", lot.id); }
    });
    // ยอดผลิตของใบ = ผลรวมงานดีของล็อตตกแต่งที่นับแล้ว · ใบที่ยังไม่เริ่ม/ถูกยกเลิกรับยอดไม่ได้ · ครบจำนวนแล้วปิดใบให้เมื่อผู้บันทึกเป็นผู้วางแผนหรือแผนก RB (QA เพิ่มยอดได้แต่ปิดใบไม่ได้)
    for (const orderId of touchedOrders) {
      const oi = next.orders.findIndex((row) => row.id === orderId);
      if (oi === -1) continue;
      const order = next.orders[oi];
      const produced = round3(next.lots.filter((lot) => lot.stage === "finishing" && lot.countedToOrder && lot.orderId === orderId).reduce((sum, lot) => sum + lot.goodQty, 0));
      if (produced <= Number(order.producedQty)) continue;
      if (["planned", "released"].includes(order.status) || (order.status === "cancelled" && !rfWoSalesStopped(order))) fail("RF_INVALID_ORDER");
      const out = { ...order, producedQty: produced };
      if (order.status === "in_progress" && produced >= order.targetQty && master) { out.status = "completed"; out.completedAt = at; }
      next.orders[oi] = out;
      stampVersion("orders", order.id);
    }
    return { next, ops, wrote: mine.size, meta };
  }
  // งานของ BOM ที่ RubberFlow สั่ง (หลังบันทึกของ RubberFlow สำเร็จ ตรงกับ rf_link_job / rf_apply_feedback / rf_unlink_job): ผ่านตัวนับเวอร์ชันของ BOM ครั้งเดียวต่อการบันทึก
  // ให้ client ของ BOM ตามทันด้วยส่วนต่าง และเขียนบรรทัดบันทึกการใช้งานของ BOM (rubberflow:<action>) · ไม่มีอะไรเขียนจริง (ข้ามทุกอย่าง) = ตัวนับ BOM ไม่ขยับ
  function rfApplyBomOps(ops, actor, at, action) {
    if (!ops.link.length && !ops.rods.length && !ops.unlink.length && !ops.stock.length && !(ops.credit ?? []).length && !(ops.rodFix ?? []).length) return;
    const bom = bomLoad();
    const version = bom.version + 1;
    const jobs = new Set();
    const orders = new Set();
    const rodLots = new Set();
    const touchJob = (job) => { bom.versions.jobs[job.id] = version; jobs.add(job.id); };
    const startOrder = (job) => {
      const order = bom.orders.find((row) => row.id === job.orderId);
      if (order && order.status === "released") { order.status = "in_progress"; bom.versions.orders[order.id] = version; orders.add(order.id); }
    };
    // ผูกงาน: external_ref, งาน queued → in_progress, ใบ released → in_progress
    for (const item of ops.link) {
      const job = bom.jobs.find((row) => row.id === item.job);
      job.externalRef = { system: "rubberflow", woId: item.woId, kg: item.kg, linkedAt: at, by: actor.name };
      if (job.status === "queued") job.status = "in_progress";
      touchJob(job);
      startOrder(job);
    }
    // ล็อตตกแต่งที่ QC ผ่านและนับเข้า WO ของ WO ที่ผูกงาน RB (ตอนบันทึก หรือตอน QA ตัดสินเป็น pass ครั้งแรก): สร้างล็อตแท่ง pending ในคลังแท่งยาว (20261202010000)
    // qtySent = ยอดดีของล็อต · spec = สเปกมิติของสูตร revision ที่ WO ผูก (ไม่มี = null) · เลขล็อตซ้ำ / ยอด 0 = ข้าม · งาน RB ยังไม่นับยอดจนกว่า SR รับเข้าผ่าน (หรือ QA ให้ใช้)
    for (const item of ops.rods) {
      const wo = rfMaster.orders.find((row) => row.id === item.woId);
      const job = wo?.sourceJobId ? bom.jobs.find((row) => row.id === wo.sourceJobId) : null;
      const good = Math.round(Number(item.qty) * 1e9) / 1e9;
      // งานต้องผูก WO นี้อยู่ (externalRef.woId = เลข WO ตรงกับ bom_rod_lot_create) · งานที่ผูก WO อื่น = ไม่สร้างล็อตแท่ง
      if (!job || job.externalRef?.woId !== wo.id || !(good > 0) || bom.rodLots.some((lot) => lot.lotNo === item.lotId)) continue;
      const recipe = rfMaster.recipes.find((row) => row.id === wo.recipeId && row.revision === wo.recipeRevision);
      const raw = recipe?.extrusionSpec && typeof recipe.extrusionSpec === "object" ? recipe.extrusionSpec : null;
      const spec = raw && Object.keys(raw).length ? clone(raw) : null;
      const id = newEpoch();
      bom.rodLots.push({
        id, lotNo: item.lotId, itemCode: job.itemCode, orderId: job.orderId, jobNo: job.id, woNo: wo.id, recipeCode: wo.recipeId, uom: job.uom, qtySent: good, spec,
        status: "pending", qtyReceived: null, qc: null, receivedBy: null, receivedAt: null, decision: null, decisionNote: null, decidedBy: null, decidedAt: null, createdAt: at,
        location: "", source: "order", sourceNote: null,
      });
      bom.versions.rodLots[id] = version;
      rodLots.add(id);
    }
    // หัวหน้า RB แก้ / ยกเลิกล็อตตกแต่งที่นับแล้ว (batch 1): ล็อตแท่งที่ยังรอ SR รับ ปรับยอดตาม หรือเป็น scrapped (ส่วนต่างของ BOM ลบแถวล็อตแท่งไม่ได้ · สถานะที่หน้า SR ถือว่าไม่อยู่แล้ว)
    for (const item of ops.rodFix ?? []) {
      // เหมือน private.rf_rod_follow: ยกเลิกล็อต หรือยอดดีเหลือ 0 = cancelled (ไม่มีข้อมูลการรับ / การตัดสิน) · แก้กลับมามากกว่า 0 = pending
      const lot = bom.rodLots.find((row) => row.lotNo === item.lotId && (row.status === "pending" || (row.status === "cancelled" && !item.cancel)));
      if (!lot) continue;
      if (item.cancel || !(Number(item.qty) > 0)) lot.status = "cancelled";
      else Object.assign(lot, { qtySent: Math.round(Number(item.qty) * 1e9) / 1e9, status: "pending" });
      bom.versions.rodLots[lot.id] = version;
      rodLots.add(lot.id);
    }
    // WH รับล็อตที่ส่งมอบให้ลูกค้าของ WO ที่ผูกงาน (ตรงกับ private.rf_box_credit ของ 20261207010000): งานได้ยอดเต็ม + รายงาน · ใบ released → in_progress
    // ย้อนรับเข้า / QA ตัดสินไม่ผ่าน (private.rf_box_uncredit): ถอนยอด (ไม่ต่ำกว่า 0) · done → in_progress เมื่อต่ำกว่าแผน · รายงาน good 0 ตามที่มา
    for (const item of ops.credit ?? []) {
      const job = bom.jobs.find((row) => row.id === item.job);
      if (!job) continue;
      if (item.kind === "credit") {
        job.qtyDone = Math.round((Number(job.qtyDone || 0) + item.qty) * 1e4) / 1e4;
        job.reports = [...(job.reports ?? []), { at, by: actor.name, good: item.qty, reject: 0, note: `คลังสินค้าสำเร็จรูป (WH) รับเข้า ล็อต ${item.lotId} ส่งมอบให้ลูกค้า`.slice(0, 200) }];
        job.status = job.qtyDone >= Number(job.qtyPlanned) ? "done" : "in_progress";
        if (job.status === "done") job.doneAt = job.doneAt ?? at; else delete job.doneAt;
        touchJob(job);
        startOrder(job);
      } else {
        job.qtyDone = Math.max(Math.round((Number(job.qtyDone || 0) - item.qty) * 1e4) / 1e4, 0);
        const note = item.kind === "qa_fail" ? `QA ตัดสินไม่ผ่าน ล็อต ${item.lotId} ถอนยอด ${item.qty} (${item.note ?? ""})`
          : `ย้อนรับเข้าคลังสินค้าสำเร็จรูป (WH) ล็อต ${item.lotId} ถอน ${item.qty} · ${item.note ?? ""}`;
        job.reports = [...(job.reports ?? []), { at, by: actor.name, good: 0, reject: 0, note: note.slice(0, 200) }];
        if (job.status === "done" && job.qtyDone < Number(job.qtyPlanned)) job.status = "in_progress";
        if (job.status !== "done") delete job.doneAt;
        touchJob(job);
      }
    }
    // ยกเลิก WO: ล้างการผูกของงาน (คงยอดและรายงานเดิม) ต่อรายงานหมายเหตุของระบบ good = 0 · ข้ามเมื่อไม่พบงานหรืองานไม่ชี้มา WO นี้
    for (const item of ops.unlink) {
      const job = bom.jobs.find((row) => row.id === item.job);
      const order = job ? bom.orders.find((row) => row.id === job.orderId) : null;
      // ใบ PI ที่ปิด/ยกเลิกแล้ว หรืองานที่ done แล้ว ไม่ถูกแตะ (เงื่อนไขเดียวกับ rf_unlink_job)
      if (!job || job.externalRef?.woId !== item.woId || !["released", "in_progress"].includes(order?.status) || job.status === "done") continue;
      job.externalRef = null;
      job.reports = [...(job.reports ?? []), { at, by: actor.name, good: 0, reject: 0, note: `WO ${item.woId} ถูกยกเลิก` }];
      touchJob(job);
    }
    // สต็อกของซื้อ (ตรงกับ rf_save_purchase_orders): สร้างใบ = upsert สต็อกขั้นต่ำเมื่อต่างจากที่เก็บ (ไม่มีแถว = 0) · รับบรรทัดของซื้อ = บวกยอด + ประวัติ receive (ref = เลขใบ)
    const stocks = new Set();
    for (const item of ops.stock) {
      const row = bom.stock.find((entry) => entry.itemCode === item.code);
      if (item.kind === "safety") {
        if ((row?.safetyQty ?? 0) === item.qty) continue;
        if (row) { row.safetyQty = item.qty; row.updatedAt = at; } else bom.stock.push({ itemCode: item.code, qty: 0, safetyQty: item.qty, countedAt: null, countedBy: "", updatedAt: at });
      } else {
        const balance = Math.round(((row?.qty ?? 0) + item.qty) * 1e9) / 1e9;
        if (row) { row.qty = balance; row.updatedAt = at; } else bom.stock.push({ itemCode: item.code, qty: balance, safetyQty: 0, countedAt: null, countedBy: "", updatedAt: at });
        const id = bomMoveId(bom.stockMoves);
        bom.stockMoves.push({ id, itemCode: item.code, kind: "receive", qty: item.qty, balance, ref: item.ref, at, by: actor.name, note: null });
        bom.versions.stockMoves[id] = version;
      }
      bom.versions.stock[item.code] = version;
      stocks.add(item.code);
    }
    if (!jobs.size && !orders.size && !stocks.size && !rodLots.size) return;
    bom.version = version;
    const detail = [jobs.size ? `jobs +${jobs.size}` : "", orders.size ? `orders +${orders.size}` : "", rodLots.size ? `rodLots +${rodLots.size}` : "", stocks.size ? `stock +${stocks.size}` : ""].filter(Boolean).join(", ");
    bom.audit = [...bom.audit, { at: iso(at), user: actor.name, action: `rubberflow:${action}`, detail, entries: [] }].slice(-2000);
    bomPersist();
  }
  // ใบ PI ที่ปล่อยผลิต: เปิด WO (planned) ใน RubberFlow ให้งาน RB ที่ผูกสูตรอนุมัติแล้ว · ยกเลิก/เปิดใบกลับมาแก้: ยกเลิก WO แผนก/ปล่อยผลิตที่ผูกงานของใบ
  // ตรงกับ private.bom_open_rf_orders / bom_cancel_rf_orders (ธุรกรรมเดียวกับการบันทึก BOM) · เรียกหลังบันทึก BOM สำเร็จ แก้ next (งานได้ externalRef.auto) และข้อมูล RubberFlow (เวอร์ชัน +1 ครั้งเดียว บันทึกการใช้งาน bom:<action>)
  // คืน { opened: [{jobId, woId, kg}], skipped: [{jobId, itemCode, reason}], cancelled: [woId] }
  // kg = rbJobKg ของหน้า: บรรทัดแรกของ BOM ที่อนุมัติแล้วเป็น kg/g ใช้ปริมาณ + % เผื่อเสียของบรรทัดนั้น ไม่เช่นนั้น kg/เส้น หรือน้ำหนักต่อชิ้น เผื่อ 5% (private.bom_rb_job_kg)
  function bomRbJobKg(next, job, item, qty) {
    const line = next.boms.find((row) => row.itemCode === job.itemCode && row.status === "approved")?.lines?.[0];
    const perKg = { kg: 1, g: 0.001 }[line?.uom];
    if (line && perKg && Number(line.qty) > 0) return Math.round(qty * Number(line.qty) * perKg * (1 + (Number(line.scrapPct) || 0) / 100) * 100) / 100;
    let kg = 0;
    if (item?.uom === "kg") kg = qty;
    else if (item?.rubber?.kgPerRoll) kg = qty * Number(item.rubber.kgPerRoll);
    else if (item?.weightG) kg = qty * Number(item.weightG) / 1000;
    return Math.round(kg * 1.05 * 100) / 100;
  }
  function bomRfFollow(next, rfOps, actor, at) {
    const rf = rfLoad();
    const version = rf.version + 1;
    const out = { opened: [], skipped: [], cancelled: [] };
    const audits = [];
    for (const op of rfOps.cancel) {
      let count = 0;
      for (const woId of op.woIds) {
        const wo = rf.orders.find((row) => row.id === woId);
        if (!wo || !RF_WO_STOPPABLE.includes(wo.status)) continue;
        wo.status = "cancelled";
        wo.cancelledAt = at;
        rf.versions.orders[wo.id] = version;
        out.cancelled.push(wo.id);
        count += 1;
      }
      // หนึ่งแถวต่อชนิดต่อคำสั่ง (ตรงกับ app_bom_save_master: ยกเลิกใบ / เปิดใบกลับ / ปิดงาน นับรวมต่อชนิด)
      const same = audits.find((row) => row.action === `bom:${op.action}`);
      if (count && same) same.count += count;
      else if (count) audits.push({ action: `bom:${op.action}`, count });
    }
    const day = new Date(at);
    const key = `WO-${day.getFullYear()}${String(day.getMonth() + 1).padStart(2, "0")}${String(day.getDate()).padStart(2, "0")}`;
    const top = () => rf.orders.reduce((max, row) => { const match = /^WO-(\d{8})-(\d+)$/.exec(String(row.id)); return match && `WO-${match[1]}` === key ? Math.max(max, Number(match[2])) : max; }, 0);
    const start = new Date(at).setHours(0, 0, 0, 0);
    const jobKg = (job, item, qty) => bomRbJobKg(next, job, item, qty);
    // เปิดงานเพิ่มจากฝ่ายขายแก้ใบ: WO ที่ยังวางแผนอยู่ของงานที่เพิ่มยอด ได้ยอดและกิโลกรัมตามงาน (ตรงกับ private.bom_add_change_jobs) · bomAddChangeJobs ตรวจสถานะ WO แล้ว
    out.raised = [];
    for (const jobId of rfOps.raise ?? []) {
      const job = next.jobs.find((row) => row.id === jobId);
      const wo = job ? rf.orders.find((row) => row.id === job.externalRef?.woId && row.sourceJobId === job.id && row.status === "planned") : null;
      if (!wo) continue;
      const qty = Math.max(0, Number(job.qtyPlanned) - Number(job.qtyDone || 0));
      const kg = jobKg(job, next.items.find((row) => row.code === job.itemCode), qty);
      Object.assign(wo, { targetQty: qty, targetKg: kg, kgPerUnit: qty > 0 ? Number((kg / qty).toPrecision(12)) : 0 });
      rf.versions.orders[wo.id] = version;
      job.externalRef = { ...job.externalRef, kg };
      out.raised.push({ jobId: job.id, woId: wo.id, kg });
    }
    let openedCount = 0;
    for (const orderId of rfOps.release) {
      const pi = next.orders.find((row) => row.id === orderId);
      // เปิดงานเพิ่ม: เฉพาะงาน RB ที่คำสั่งนี้สร้าง (rfOps.onlyJobs · private.bom_open_rf_jobs) · ปล่อยผลิต: ทุกงาน RB ของใบที่ยังไม่มี WO
      const jobs = next.jobs.filter((row) => row.orderId === orderId && row.dept === "RB" && !row.externalRef && (!rfOps.onlyJobs || rfOps.onlyJobs.includes(row.id))).sort((a, b) => bomCmp(a.id, b.id));
      for (const job of jobs) {
        const item = next.items.find((row) => row.code === job.itemCode);
        const compoundCode = item?.rubber?.compound;
        const compound = compoundCode ? next.compounds.find((row) => row.code === compoundCode) : null;
        const recipe = compound?.recipeId ? rf.recipes.find((row) => row.id === compound.recipeId && row.status === "approved") : null;
        const qty = Math.max(0, Number(job.qtyPlanned) - Number(job.qtyDone || 0));
        const kg = jobKg(job, item, qty);
        // เพดานเท่าคอลัมน์ target_kg / kg_per_unit ของฐานข้อมูล: เกินแล้วข้ามเหมือน SQL
        const reason = !compoundCode ? "ไม่มีรหัสสูตรยาง" : !compound?.recipeId ? "ยังไม่ผูกสูตร RubberFlow" : !recipe ? `สูตร ${compound.recipeId} ยังไม่อนุมัติ` : !(qty > 0) ? "ไม่มียอดให้ผลิต" : !(kg > 0) || kg > 1e9 || kg / qty > 1e9 ? "คำนวณกิโลกรัมไม่ได้" : "";
        if (reason) { out.skipped.push({ jobId: job.id, itemCode: job.itemCode, reason }); continue; }
        const woId = `${key}-${String(top() + 1).padStart(2, "0")}`;
        rf.orders.push({
          id: woId, customer: pi.customer, customerPo: pi.id, recipeId: recipe.id, recipeRevision: recipe.revision, productCode: recipe.productCode ?? "", uom: job.uom,
          color: String(item.rubber?.color ?? "").slice(0, 40).trim() || "ดำ", targetQty: qty, producedQty: 0, startDate: start, dueDate: Math.max(job.dueAt, start), priority: job.dueAt < at ? "urgent" : "normal",
          note: `จาก BOM งาน ${job.id} · PI ${pi.id} · ${job.itemCode} ${qty} ${job.uom} ≈ ${kg} kg · เปิดอัตโนมัติตอน${rfOps.onlyJobs ? "เปิดงานเพิ่ม" : "ปล่อยใบ"}`.slice(0, 300),
          status: "planned", sourceJobId: job.id, targetKg: kg, kgPerUnit: Number((kg / qty).toPrecision(12)), createdAt: at, createdBy: actor.name,
        });
        rf.versions.orders[woId] = version;
        job.externalRef = { system: "rubberflow", woId, kg, linkedAt: at, by: actor.name, auto: true }; // งานยัง queued และใบยัง released (ผูกมือเท่านั้นที่ขยับสถานะ)
        out.opened.push({ jobId: job.id, woId, kg });
        openedCount += 1;
      }
    }
    // เปิดงานเพิ่ม: WO ที่เปิดใหม่และที่เพิ่มยอดนับรวมแถวเดียว (ตรงกับ app_bom_save_master)
    if (rfOps.label) { if (openedCount + out.raised.length) audits.push({ action: rfOps.label, count: openedCount + out.raised.length }); }
    else if (openedCount) audits.push({ action: "bom:releaseOrder", count: openedCount });
    if (audits.length) {
      rf.version = version;
      for (const row of audits) rf.audit.push({ at: iso(at), user: actor.name, action: row.action, detail: `orders +${row.count}`, entries: [] });
      rf.audit = rf.audit.slice(-2000);
      rfPersist();
    }
    return out;
  }
  // ---- ขั้นของ NCR (สถานการณ์ ?ncr=1): สถานะ กำหนด และสิทธิ์ตาม app_ncr_* ล่าสุดใน supabase/migrations (หลวมกว่าเรื่องการตรวจข้อความ) ----
  const roleOf = (person) => roles.find((row) => row.id === person.role_id)?.code ?? "";
  const ncrIsQa = (person) => deptCode(person.department_id) === "QA";
  const ncrIsManager = (person) => ["department_manager", "assistant_department_manager"].includes(roleOf(person));
  const ncrCanRespond = (row, person) => (roleOf(person) === "staff" || ncrIsManager(person))
    && row.ncr_responsibilities.some((item) => item.department_id === person.department_id && (!item.responder_id || item.responder_id === person.id));
  const ncrSigner = (row) => (!row.signoff_qa_at ? "qa" : !row.signoff_factory_at ? "factory" : "gm");
  const ncrCanSign = (row, person) => ({ qa: ncrIsQa(person) && ncrIsManager(person), factory: roleOf(person) === "factory_manager", gm: roleOf(person) === "general_manager" })[ncrSigner(row)];
  function ncrStep(id, { from, allowed, next, action, note = null, change = () => {} }) {
    if (!ncr) fail("NOT_AUTHORIZED");
    const row = db.ncr_reports.find((item) => item.id === id) ?? fail("NCR_NOT_FOUND");
    if (!from.includes(row.status)) fail("INVALID_TRANSITION");
    if (!allowed(row)) fail("NOT_AUTHORIZED");
    const previous = row.status;
    change(row);
    row.status = next ?? row.status;
    row.updated_at = stamp();
    if (next) db.ncr_status_history.push({ id: db.ncr_status_history.length + 1, ncr_id: row.id, from_status: previous, to_status: row.status, action, note: String(note ?? "").trim() || null, changed_by: ME_ID, changed_at: row.updated_at });
    ncrPersist();
    return row.id;
  }
  // ---- แก้ไขส่วนที่ 1–4 (app_ncr_edit_* ใน migration 20270123010000): กติกาเดียวกับฐานข้อมูล — เหตุผล เวอร์ชัน (updated_at) ไม่มีการเปลี่ยน ล้างลายเซ็น
  // (สถานะคงเดิม คำขอข้อมูลของ awaiting_info ยังเปิด) · รอข้อมูลเพิ่มเติมแก้ได้เฉพาะส่วนที่ 3 · เปลี่ยนแผนกหลังแผนกตอบ = ล้างส่วนที่ 3 ส่วนที่ 4 คงไว้
  const NCR_UNITS = ["ชุด", "ชิ้น", "เซต", "ม้วน", "เส้น", "กก.", "ท่อน", "เมตร", "ลูก", "ใบ", "รายการ"];
  const NCR_SOURCES = ["incoming", "in_process", "final_fg", "customer_reject", "other"];
  const NCR_DISPOSITIONS = ["return", "accept", "reproduce", "exchange", "repair", "sort", "scrap", "sell", "other"];
  const NCR_CAUSES = ["man", "machine", "material", "method", "measure", "environment", "other"];
  const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const sortedSet = (list) => [...new Set(list ?? [])].sort();
  const textOrNull = (value) => String(value ?? "").trim() || null;
  // fields = { ชื่อช่อง: [ค่าเดิม, ค่าใหม่] } ใส่เฉพาะช่องที่ต่างกัน · patch = ค่าที่จะเขียนลงใบ
  function ncrEdit(section, id, expected, reason, { allowed, available, build }) {
    if (!ncr) fail("NOT_AUTHORIZED");
    const row = db.ncr_reports.find((item) => item.id === id) ?? fail("NCR_NOT_FOUND");
    if (!allowed(row)) fail("NOT_AUTHORIZED");
    if (["closed", "cancelled"].includes(row.status)) fail("NCR_LOCKED");
    const why = String(reason ?? "").trim();
    if (why.length < 3 || why.length > 1000) fail("NCR_EDIT_REASON_REQUIRED");
    if (expected !== row.updated_at) fail("NCR_EDIT_CONFLICT");
    if (!available(row)) fail("NCR_EDIT_NOT_AVAILABLE");
    const { pairs, patch = {}, responsibilities = null } = build(row);
    const fields = pairs.filter(([, before, after]) => !sameJson(before, after));
    if (!fields.length) fail("NCR_EDIT_NO_CHANGE");
    const at = stamp();
    const previous = row.status;
    const log = (action, from, to, note = null) => db.ncr_status_history.push({ id: db.ncr_status_history.length + 1, ncr_id: row.id, from_status: from, to_status: to, action, note, changed_by: ME_ID, changed_at: at });
    const write = (sectionNo, [field, before, after]) => db.ncr_edit_history.push({ id: db.ncr_edit_history.length + 1, ncr_id: row.id, section: sectionNo, field, old_value: before ?? null, new_value: after ?? null, reason: why, edited_by: ME_ID, edited_at: at });
    fields.forEach((entry) => write(section, entry));
    // เปลี่ยนชุดแผนกหลังแผนกตอบแล้ว: ล้างคำตอบส่วนที่ 3 (เก็บค่าเดิมในประวัติ) ผลติดตามส่วนที่ 4 คงไว้
    const reopened = section === 2 && Boolean(responsibilities) && Boolean(row.responded_at)
      && !sameJson(sortedSet(row.ncr_responsibilities.map((item) => item.department_id)), sortedSet(responsibilities.map((item) => item.department_id)));
    Object.assign(row, patch);
    if (responsibilities && !sameJson(sortedSet(row.ncr_responsibilities.map((item) => item.department_id)), sortedSet(responsibilities.map((item) => item.department_id)))) {
      row.ncr_responsibilities = responsibilities;
    }
    if (reopened) {
      const cleared = { causes: [], root_cause: null, correction: null, correction_due: null, prevention: null, prevention_due: null };
      Object.entries(cleared).map(([field, after]) => [field, row[field], after]).filter(([, before, after]) => !sameJson(before, after)).forEach((entry) => write(3, entry));
      Object.assign(row, cleared, { responded_by: null, responded_at: null, status: "awaiting_response", response_due: addDays(bangkokDate(now()), 5) });
    }
    log(`edit_section${section}`, previous, previous, why);
    const signed = ["qa", "factory", "gm"].some((step) => row[`signoff_${step}_at`]);
    if (signed) {
      for (const step of ["qa", "factory", "gm"]) Object.assign(row, { [`signoff_${step}_by`]: null, [`signoff_${step}_at`]: null });
      log("signoff_reset", previous, previous);
    }
    if (reopened) log("edit_reopen_response", previous, "awaiting_response");
    row.updated_at = at;
    ncrPersist();
    return { id: row.id, changed: fields.length, signoff_reset: signed, reopened };
  }
  const ncrOutcomeFloor = (row) => {
    const outcome = (db.ncr_outcomes ?? []).find((item) => item.ncr_id === row.id);
    return outcome ? { sorted: Number(outcome.qty_sorted ?? 0), handled: ["qty_repaired", "qty_scrapped", "qty_returned", "qty_accepted"].reduce((sum, key) => sum + Number(outcome[key] ?? 0), 0) } : null;
  };
  // ผล MDR ของ ?ncrlab=1: B0005 ผลิต 19 พ.ย. 2026 โม่ 1 เส้น 2 (F1 3 ครั้ง + F2 2 ครั้ง) และโม่ 2 เส้น 1 (F1 2 ครั้ง) — ไม่มีโม่ 3 เส้น 1
  //   B0009 ผลิต 20 พ.ย. 2026 โม่ 2 เส้น 2 (F1 3 ครั้ง ยางไม่สุก 2 ครั้ง) · กราฟ F1 = ลดลงสู่ ML 25 วินาที แล้วขึ้นแบบ 1 − e^(−x/τ)
  function ncrLabDemoTests() {
    const round = (value) => Math.round(value * 1000) / 1000;
    const lot = (formula, part, id, productionDate, testDate, time, ml, mh, t90, tau = 75) => {
      const [mill, strand, specimen] = String(id).split("").map(Number);
      const curve = part === "F1" ? Array.from({ length: 1801 }, (_, second) => round(second < 25 ? ml + 0.3 * ml * (1 - second / 25) : ml + (mh - ml) * (1 - Math.exp(-(second - 25) / tau)))) : null;
      return {
        name: `${formula}${part}`, machine_id: String(id), test_date: testDate, test_time: time, temperature_c: 155, set_minutes: 30, ml, mh,
        ts1_s: null, ts2_s: Math.round(t90 * 0.35), t50_s: Math.round(t90 * 0.6), t90_s: t90, vc1: null, vc2: null, result: "OK", curve,
        production_date: productionDate, lot_mill: mill, lot_strand: strand, lot_specimen: specimen, lot_report_id: String(id),
        lot_source_file: `${formula}${part} ${productionDate.slice(8)}-${productionDate.slice(5, 7)}-${productionDate.slice(2, 4)}.xls`, lot_set_by: "harness", lot_set_at: ago(5), lot_history: [],
      };
    };
    return [
      lot("B0005", "F1", 121, "2026-11-19", "2026-11-20", "09:05", 1.82, 9.24, 196),
      lot("B0005", "F1", 122, "2026-11-19", "2026-11-20", "09:40", 1.86, 9.41, 203),
      lot("B0005", "F1", 123, "2026-11-19", "2026-11-20", "10:15", 1.79, 9.1, 189),
      lot("B0005", "F1", 211, "2026-11-19", "2026-11-20", "10:50", 1.9, 9.6, 210),
      lot("B0005", "F1", 212, "2026-11-19", "2026-11-20", "11:25", 1.88, 9.52, 207),
      lot("B0005", "F2", 121, "2026-11-19", "2026-11-20", "13:05", 2140, 5210, 612),
      lot("B0005", "F2", 122, "2026-11-19", "2026-11-20", "13:40", 2180, 5290, 630),
      lot("B0009", "F1", 221, "2026-11-20", "2026-11-21", "09:05", 1.6, 8.4, 240),
      lot("B0009", "F1", 222, "2026-11-20", "2026-11-21", "09:40", 8.9, 9.4, 1500, 400),
      lot("B0009", "F1", 223, "2026-11-20", "2026-11-21", "10:15", 9.1, 9.7, 1480, 400),
    ];
  }
  // public.app_ncr_lab_lots (20270216010000_ncr_lab_lots.sql): admin เท่านั้น · สูตรต้องอยู่ในข้อความของใบ · match / near / none ตามกติกาเดียวกับ SQL
  function ncrLabLots({ p_ncr_id, p_lots }) {
    if (roleOf(ME) !== "admin") fail("NOT_AUTHORIZED");
    if (sandbox) fail("SANDBOX_MODULE_UNSUPPORTED");
    const report = db.ncr_reports.find((item) => item.id === p_ncr_id && !item.is_test) ?? fail("NCR_NOT_FOUND");
    const text = `${report.lot_no ?? ""} ${report.description ?? ""}`.toUpperCase();
    if (!Array.isArray(p_lots) || p_lots.length > 30) fail("NCR_LAB_LOTS_INVALID");
    const digit = (value) => Number.isInteger(value) && value >= 1 && value <= 9;
    const zeroless = (formula) => formula.toUpperCase().replace(/^([A-Z]+)0+/, "$1");
    const average = (values, digits) => (values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10 ** digits) / 10 ** digits : null);
    return p_lots.map((item) => {
      const keys = item && typeof item === "object" && !Array.isArray(item) ? Object.keys(item).sort().join() : "";
      const { formula, production_date: date, mill, strand } = item ?? {};
      if (keys !== "formula,mill,production_date,strand" || typeof formula !== "string" || !/^[A-Z][A-Z0-9]{1,11}$/.test(formula)
        || !mdrRealDate(date, "2099-12-31") || !((mill === null && strand === null) || (digit(mill) && digit(strand))) || !text.includes(formula)) fail("NCR_LAB_LOTS_INVALID");
      const all = mdrTests();
      const day = all.filter((row) => row.formula.toUpperCase() === formula && row.production_date === date);
      const hit = day.filter((row) => mill === null || (row.lot_mill === mill && row.lot_strand === strand));
      const answer = { formula, production_date: date, mill, strand, level: "none", lab_formula: null, parts: [], near: null };
      if (hit.length) {
        const parts = ["F1", "F2"].map((part) => {
          const rows = hit.filter((row) => row.part === part).map((row) => ({
            ...row,
            not_cured: part === "F1" && row.mh - row.ml < 1,
            no_swell: part === "F2" && ((row.ml > 0 && row.mh - row.ml < 0.01 * row.ml) || (row.t90_s !== null && row.t90_s >= row.set_minutes * 60 - 10)),
          }));
          const counted = rows.filter((row) => !row.not_cured && !row.no_swell && row.t90_s !== null).map((row) => row.t90_s);
          return {
            part, tests: rows.length, ml: average(rows.map((row) => row.ml), 4), mh: average(rows.map((row) => row.mh), 4), t90_s: average(counted, 1), t90_n: counted.length,
            not_cured: rows.filter((row) => row.not_cured).length, no_swell: rows.filter((row) => row.no_swell).length,
          };
        }).filter((part) => part.tests > 0);
        return { ...answer, level: "match", lab_formula: hit[0].formula, parts };
      }
      if (day.length) {
        const lots = [...new Set(day.filter((row) => row.lot_mill !== null && row.lot_mill !== undefined).map((row) => `${row.lot_mill}-${row.lot_strand}`))].sort()
          .map((key) => ({ mill: Number(key[0]), strand: Number(key[2]) }));
        return { ...answer, level: "near", lab_formula: day[0].formula, near: { kind: "lots", tests: day.length, lots } };
      }
      if (!all.some((row) => row.formula.toUpperCase() === formula)) {
        const close = [...new Set(all.filter((row) => zeroless(row.formula) === zeroless(formula)).map((row) => row.formula))].sort()
          .map((name) => ({ formula: name, tests: all.filter((row) => row.formula === name && row.production_date === date).length }));
        if (close.length) return { ...answer, level: "near", near: { kind: "formula", formulas: close } };
      }
      return answer;
    });
  }
  const NCR_RPC = {
    app_ncr_lab_lots: ncrLabLots,
    app_ncr_issue(args) {
      if (!ncr) fail("NOT_AUTHORIZED");
      const defect = NCR_DEFECT_TYPES.find((row) => row.code === args.p_defect_type_code) ?? fail("INVALID_DEFECT_TYPE");
      const issue_date = bangkokDate(now());
      const id = `ncr-new-${++ncrSeq}`;
      const ncr_no = `QA${String(ncrSeq - 39).padStart(3, "0")}/26`;
      db.ncr_reports.push({
        ...ncrSeed().ncr_reports[0], id, ncr_no, status: "awaiting_disposition", reporter_id: ME_ID, reporter_department_id: ME.department_id, reporter_department: { code: deptCode(ME.department_id) },
        issue_date, response_due: addDays(issue_date, 5), product_name: args.p_product_name, product_code: args.p_product_code ?? null, customer_name: args.p_customer_name ?? null,
        po_no: args.p_po_no ?? null, lot_no: args.p_lot_no ?? null, unit: args.p_unit, source: args.p_source, qty_total: args.p_qty_total, qty_sampled: args.p_qty_sampled ?? null,
        qty_defect: args.p_qty_defect, qty_returned: args.p_qty_returned ?? null, defect_type_id: defect.id, defect_type: { code: defect.code, name_th: defect.name_th }, description: args.p_description,
        created_at: stamp(), updated_at: stamp(),
      });
      db.ncr_status_history.push({ id: db.ncr_status_history.length + 1, ncr_id: id, from_status: null, to_status: "awaiting_disposition", action: "issue", note: null, changed_by: ME_ID, changed_at: stamp() });
      ncrPersist();
      return { id, ncr_no };
    },
    app_ncr_dispose: ({ p_ncr_id, p_dispositions, p_department_ids, p_note, p_responder_ids = [] }) => ncrStep(p_ncr_id, {
      from: ["awaiting_disposition"], allowed: () => roleOf(ME) === "factory_manager", next: "awaiting_response", action: "dispose", note: p_note,
      change(row) {
        if (!(p_dispositions ?? []).length) fail("INVALID_DISPOSITION");
        const ids = [...new Set(p_department_ids ?? [])];
        if (!ids.length) fail("INVALID_RESPONSIBILITIES");
        const share = Math.round(10000 / ids.length) / 10000;
        row.ncr_responsibilities = ids.map((departmentId, index) => responsibility(departmentId,
          (p_responder_ids ?? []).find((responderId) => employees.find((person) => person.id === responderId)?.department_id === departmentId) ?? null,
          index === ids.length - 1 ? Math.round((1 - share * (ids.length - 1)) * 10000) / 10000 : share));
        Object.assign(row, { dispositions: p_dispositions, disposition_note: String(p_note ?? "").trim() || null, disposed_by: ME_ID, disposed_at: stamp() });
      },
    }),
    app_ncr_assign_responder: ({ p_ncr_id, p_department_id, p_responder_id }) => ncrStep(p_ncr_id, {
      from: ["awaiting_response", "awaiting_followup", "awaiting_info"], allowed: () => roleOf(ME) === "factory_manager",
      change(row) {
        const item = row.ncr_responsibilities.find((entry) => entry.department_id === p_department_id) ?? fail("INVALID_RESPONDER");
        item.responder_id = p_responder_id || null;
      },
    }),
    app_ncr_respond: ({ p_ncr_id, p_causes, p_root_cause, p_correction, p_prevention }) => ncrStep(p_ncr_id, {
      from: ["awaiting_response"], allowed: (row) => ncrCanRespond(row, ME), next: "awaiting_followup", action: "respond",
      change(row) {
        if (!(p_causes ?? []).length) fail("INVALID_CAUSES");
        if (!String(p_root_cause ?? "").trim()) fail("INVALID_ROOT_CAUSE");
        if (!String(p_correction ?? "").trim()) fail("INVALID_CORRECTION");
        const prevention = String(p_prevention ?? "").trim() || null;
        if (prevention && prevention.length < 5) fail("INVALID_PREVENTION");
        Object.assign(row, { causes: p_causes, root_cause: p_root_cause.trim(), correction: p_correction.trim(), correction_due: row.response_due, prevention: prevention ?? row.prevention,
          prevention_due: addDays(row.response_due, 7), responded_by: ME_ID, responded_at: stamp() });
      },
    }),
    app_ncr_submit_prevention: ({ p_ncr_id, p_prevention }) => ncrStep(p_ncr_id, {
      from: ["awaiting_followup"], allowed: (row) => ncrCanRespond(row, ME),
      change(row) {
        if (row.prevention) fail("NCR_PREVENTION_ALREADY_SUBMITTED");
        if (String(p_prevention ?? "").trim().length < 5) fail("INVALID_PREVENTION");
        row.prevention = p_prevention.trim();
      },
    }),
    app_ncr_followup: ({ p_ncr_id, p_result, p_note }) => ncrStep(p_ncr_id, {
      from: ["awaiting_followup"], allowed: () => ncrIsQa(ME), next: p_result === "close" ? "awaiting_signoff" : "awaiting_response", action: `followup_${p_result}`, note: p_note,
      change(row) {
        if (!["close", "return"].includes(p_result)) fail("INVALID_FOLLOWUP_RESULT");
        if (p_result === "return" && String(p_note ?? "").trim().length < 3) fail("NCR_RETURN_NOTE_REQUIRED");
        if (p_result === "close" && !row.prevention) fail("NCR_PREVENTION_REQUIRED");
        Object.assign(row, { followup_note: String(p_note ?? "").trim() || null, followed_up_by: ME_ID, followed_up_at: stamp() });
        if (p_result === "return") row.response_due = addDays(bangkokDate(now()), 5);
      },
    }),
    app_ncr_signoff: ({ p_ncr_id }) => {
      const row = db.ncr_reports.find((item) => item.id === p_ncr_id);
      const last = row && row.status === "awaiting_signoff" && ncrSigner(row) === "gm";
      return ncrStep(p_ncr_id, {
        from: ["awaiting_signoff"], allowed: (current) => ncrCanSign(current, ME), next: last ? "closed" : "awaiting_signoff", action: `signoff_${row ? ncrSigner(row) : "qa"}`,
        change(current) {
          const step = ncrSigner(current);
          Object.assign(current, { [`signoff_${step}_by`]: ME_ID, [`signoff_${step}_at`]: stamp() });
          if (step === "gm") current.closed_at = stamp();
        },
      });
    },
    app_ncr_request_info: ({ p_ncr_id, p_note }) => ncrStep(p_ncr_id, {
      from: ["awaiting_signoff"], allowed: (row) => ncrCanSign(row, ME), next: "awaiting_info", action: "request_info", note: p_note,
      change(row) {
        if (String(p_note ?? "").trim().length < 5) fail("INVALID_INFO_REQUEST");
        db.ncr_info_requests.push({ id: `info-${db.ncr_info_requests.length + 1}`, ncr_id: row.id, step: ncrSigner(row), request_note: p_note.trim(), requested_by: ME_ID, requested_at: stamp(), answer_note: null, answered_by: null, answered_at: null });
      },
    }),
    app_ncr_answer_info: ({ p_ncr_id, p_note }) => ncrStep(p_ncr_id, {
      from: ["awaiting_info"], allowed: (row) => ncrCanRespond(row, ME), next: "awaiting_signoff", action: "answer_info", note: p_note,
      change(row) {
        if (String(p_note ?? "").trim().length < 5) fail("INVALID_INFO_ANSWER");
        const open = db.ncr_info_requests.find((item) => item.ncr_id === row.id && !item.answered_at);
        if (open) Object.assign(open, { answer_note: p_note.trim(), answered_by: ME_ID, answered_at: stamp() });
      },
    }),
    app_ncr_edit_report: (args) => ncrEdit(1, args.p_ncr_id, args.p_expected_updated_at, args.p_reason, {
      allowed: (row) => row.reporter_id === ME_ID || (ncrIsQa(ME) && ncrIsManager(ME)),
      available: (row) => row.status !== "awaiting_info",
      build(row) {
        const name = String(args.p_product_name ?? "").trim();
        if (name.length < 2 || name.length > 300) fail("INVALID_PRODUCT_NAME");
        const description = String(args.p_description ?? "").trim();
        if (description.length < 10 || description.length > 5000) fail("INVALID_NCR_DESCRIPTION");
        const total = args.p_qty_total;
        const sampled = args.p_qty_sampled ?? null;
        const defect = args.p_qty_defect;
        const returned = args.p_qty_returned ?? null;
        if (!(total > 0) || !(defect > 0) || defect > total || (sampled !== null && (!(sampled > 0) || sampled > total)) || (returned !== null && (returned < 0 || returned > total))) fail("INVALID_QUANTITY");
        if (!NCR_UNITS.includes(args.p_unit)) fail("INVALID_UNIT");
        if (!NCR_SOURCES.includes(args.p_source)) fail("INVALID_SOURCE");
        const type = NCR_DEFECT_TYPES.find((item) => item.code === args.p_defect_type_code) ?? fail("INVALID_DEFECT_TYPE");
        const floor = ncrOutcomeFloor(row);
        if (floor && (floor.sorted > total || floor.handled > total)) fail("OUTCOME_EXCEEDS_LOT");
        const next = {
          product_code: textOrNull(args.p_product_code), product_name: name, customer_name: textOrNull(args.p_customer_name), customer_code: textOrNull(args.p_customer_code),
          po_no: textOrNull(args.p_po_no), lot_no: textOrNull(args.p_lot_no), qty_total: total, qty_sampled: sampled, qty_defect: defect, qty_returned: returned,
          unit: args.p_unit, source: args.p_source, description,
        };
        const pairs = Object.entries(next).map(([field, after]) => [field, row[field] ?? null, after]);
        // ประเภทข้อบกพร่องเทียบด้วยรหัส เก็บชื่อไว้แสดง
        pairs.push(["defect_type", row.defect_type?.code ? { code: row.defect_type.code, name: row.defect_type.name_th } : null, { code: type.code, name: type.name_th }]);
        return { pairs, patch: { ...next, defect_type_id: type.id, defect_type: { code: type.code, name_th: type.name_th } } };
      },
    }),
    app_ncr_edit_disposition: (args) => ncrEdit(2, args.p_ncr_id, args.p_expected_updated_at, args.p_reason, {
      allowed: () => roleOf(ME) === "factory_manager",
      available: (row) => !["awaiting_disposition", "awaiting_info"].includes(row.status) && Boolean(row.disposed_at),
      build(row) {
        const dispositions = sortedSet(args.p_dispositions);
        if (!dispositions.length || !dispositions.every((item) => NCR_DISPOSITIONS.includes(item))) fail("INVALID_DISPOSITION");
        const note = textOrNull(args.p_note);
        if (String(args.p_note ?? "").length > 1000) fail("INVALID_NOTE");
        const ids = args.p_department_ids ?? [];
        const current = row.ncr_responsibilities.map((item) => item.department_id);
        if (!ids.length || ids.length > 10 || new Set(ids).size !== ids.length || !ids.every((departmentId) => current.includes(departmentId) || departments.find((item) => item.id === departmentId && item.is_active !== false))) fail("INVALID_RESPONSIBILITIES");
        const share = Math.round(10000 / ids.length) / 10000;
        const next = ids.map((departmentId, index) => responsibility(departmentId, row.ncr_responsibilities.find((item) => item.department_id === departmentId)?.responder_id ?? null,
          index === ids.length - 1 ? Math.round((1 - share * (ids.length - 1)) * 10000) / 10000 : share));
        const codes = (list) => list.map((item) => deptCode(item.department_id ?? item)).sort();
        return {
          pairs: [["dispositions", sortedSet(row.dispositions), dispositions], ["disposition_note", row.disposition_note ?? null, note], ["departments", codes(row.ncr_responsibilities), codes(next)]],
          patch: { dispositions, disposition_note: note }, responsibilities: next,
        };
      },
    }),
    app_ncr_edit_response: (args) => ncrEdit(3, args.p_ncr_id, args.p_expected_updated_at, args.p_reason, {
      allowed: (row) => ncrCanRespond(row, ME),
      available: (row) => Boolean(row.responded_at) && ["awaiting_followup", "awaiting_signoff", "awaiting_info"].includes(row.status),
      build(row) {
        const causes = sortedSet(args.p_causes);
        if (!causes.length || !causes.every((item) => NCR_CAUSES.includes(item))) fail("INVALID_CAUSES");
        const root = String(args.p_root_cause ?? "").trim();
        if (root.length < 5 || root.length > 5000) fail("INVALID_ROOT_CAUSE");
        const correction = String(args.p_correction ?? "").trim();
        if (correction.length < 5 || correction.length > 5000) fail("INVALID_CORRECTION");
        const prevention = textOrNull(args.p_prevention);
        if (prevention !== null && (prevention.length < 5 || prevention.length > 5000)) fail("INVALID_PREVENTION");
        if (prevention === null && row.status !== "awaiting_followup") fail("NCR_EDIT_PREVENTION_REQUIRED");
        const dueOk = (value) => Boolean(value) && value >= row.issue_date && value <= addDays(bangkokDate(now()), 3650);
        if (!dueOk(args.p_correction_due) || !dueOk(args.p_prevention_due)) fail("INVALID_DUE_DATE");
        const next = { causes, root_cause: root, correction, correction_due: args.p_correction_due, prevention, prevention_due: args.p_prevention_due };
        return { pairs: Object.entries(next).map(([field, after]) => [field, field === "causes" ? sortedSet(row.causes) : row[field] ?? null, after]), patch: next };
      },
    }),
    app_ncr_edit_followup: (args) => ncrEdit(4, args.p_ncr_id, args.p_expected_updated_at, args.p_reason, {
      allowed: () => ncrIsQa(ME),
      available: (row) => Boolean(row.followed_up_at) && !["awaiting_followup", "awaiting_info"].includes(row.status),
      build(row) {
        if (String(args.p_note ?? "").length > 2000) fail("INVALID_NOTE");
        const note = textOrNull(args.p_note);
        // ใบรอแผนกตอบเพราะ QA ส่งกลับต้องมีบันทึก · เพราะ ผจก.โรงงานเปลี่ยนแผนก (edit_reopen_response ล่าสุด) ไม่บังคับ
        const lastReason = [...db.ncr_status_history].reverse().find((item) => item.ncr_id === row.id && ["followup_return", "edit_reopen_response"].includes(item.action));
        if (row.status === "awaiting_response" && lastReason?.action !== "edit_reopen_response" && (note ?? "").length < 3) fail("NCR_RETURN_NOTE_REQUIRED");
        return { pairs: [["followup_note", row.followup_note ?? null, note]], patch: { followup_note: note } };
      },
    }),
    app_ncr_cancel: ({ p_ncr_id, p_reason }) => ncrStep(p_ncr_id, {
      from: ["awaiting_disposition", "awaiting_response", "awaiting_followup", "awaiting_signoff", "awaiting_info"], allowed: () => ncrIsQa(ME) && ncrIsManager(ME), next: "cancelled", action: "cancel", note: p_reason,
      change(row) {
        if (String(p_reason ?? "").trim().length < 5) fail("INVALID_REASON");
        Object.assign(row, { cancelled_by: ME_ID, cancelled_at: stamp(), cancel_reason: p_reason.trim() });
      },
    }),
  };

  // บัญชี master: บันทึกข้อผิดพลาดที่หน้าเว็บส่งมา (เก็บในหน่วยความจำ) และบันทึกกิจกรรมตัวอย่าง
  // ฐานข้อมูลจริงซ่อนค่ารหัสผ่านก่อนส่ง (private.redact_secrets) ตัวอย่างจึงมีค่า "[ซ่อน]" แทน
  const clientErrors = [
    { kind: "rpc", code: "STEP_NOT_CURRENT", message: "STEP_NOT_CURRENT", page: "request", detail: null, employee: "e5", days: 0.2 },
    { kind: "network", code: "", message: "Failed to fetch", page: "dashboard", detail: null, employee: "e2", days: 0.5 },
    { kind: "js", code: "", message: "Cannot read properties of undefined (reading 'code')", page: "ncr", detail: "TypeError: Cannot read properties of undefined (reading 'code')\n    at renderNcrDetail (module-ncr.js:812:31)", employee: "e3", days: 1.2 },
    { kind: "rpc", code: "STEP_NOT_CURRENT", message: "STEP_NOT_CURRENT", page: "request", detail: null, employee: "e7", days: 2 },
  ].map((item, index) => ({
    id: index + 1, created_at: ago(item.days), employee_id: item.employee, kind: item.kind, code: item.code || null, message: item.message,
    page: item.page, detail: item.detail, app_version: "harness", user_agent: "Mozilla/5.0 (harness)", is_sandbox: false,
  }));
  const auditLogs = [
    { actor: "e5", action: "UPDATE", entity_type: "requests", entity_id: "r-1", label: `MT-${YEAR}-0012`, request: "r-1", days: 0.1, changes: { status: { old: "pending_approval", new: "approved" }, current_step: { old: 1, new: 0 } } },
    { actor: "e1", action: "SANDBOX_ENTER", entity_type: "sandbox_session", entity_id: null, label: "P-QA01", days: 0.3, changes: { persona_employee_no: "P-QA01" } },
    { actor: "e7", action: "REVEAL_CREDENTIAL", entity_type: "account_credentials", entity_id: "e3", label: "E022", days: 0.8, changes: { employee_no: "E022" } },
    { actor: "e7", action: "UPDATE", entity_type: "account_credentials", entity_id: "e3", label: null, days: 0.9, changes: { password: { old: "[ซ่อน]", new: "[ซ่อน]" }, username: { old: "E22", new: "E022" } } },
    { actor: "e3", action: "INSERT", entity_type: "ncr_reports", entity_id: "n-1", label: `NCR-${YEAR}-0003`, days: 1.5, changes: { ncr_no: `NCR-${YEAR}-0003`, status: "awaiting_disposition", part_no: "RB-2201" } },
  ].map((item, index, list) => ({
    id: list.length - index, created_at: ago(item.days), actor_id: item.actor, action: item.action, entity_type: item.entity_type,
    entity_id: item.entity_id, entity_label: item.label, request_id: item.request ?? null, changes: item.changes,
  }));
  const requireMaster = () => { if (!master) fail("NOT_AUTHORIZED"); };
  const personNo = (id) => employees.find((row) => row.id === id)?.employee_no ?? null;
  const inRange = (createdAt, from, to) => (!from || createdAt.slice(0, 10) >= from) && (!to || createdAt.slice(0, 10) <= to);
  const page = (rows, beforeId, limit) => rows
    .filter((row) => beforeId === null || beforeId === undefined || row.id < beforeId)
    .sort((a, b) => b.id - a.id)
    .slice(0, Math.min(Math.max(Number(limit) || 100, 1), 200));
  const MASTER_RPC = {
    app_am_i_master: () => master,
    app_log_client_error(args) {
      clientErrors.push({
        id: clientErrors.length + 1, created_at: stamp(), employee_id: ME_ID, kind: args.p_kind, code: args.p_code ?? null, message: args.p_message,
        page: args.p_page ?? null, detail: args.p_detail ?? null, app_version: args.p_app_version ?? null, user_agent: args.p_user_agent ?? null, is_sandbox: Boolean(args.p_is_sandbox),
      });
    },
    app_master_client_errors({ p_before_id = null, p_limit = 100, p_kind = null, p_employee_id = null } = {}) {
      requireMaster();
      return page(clientErrors.filter((row) => (!p_kind || row.kind === p_kind) && (!p_employee_id || row.employee_id === p_employee_id)), p_before_id, p_limit)
        .map((row) => ({ ...row, employee_no: personNo(row.employee_id), employee_name: personName(row.employee_id) }));
    },
    app_master_client_error_summary({ p_days = 7 } = {}) {
      requireMaster();
      const since = iso(now() - Number(p_days) * DAY);
      const groups = new Map();
      for (const row of clientErrors.filter((item) => item.created_at > since)) {
        const key = `${row.kind}|${row.code}|${row.message}`;
        const group = groups.get(key) ?? { kind: row.kind, code: row.code, message: row.message, occurrences: 0, people: new Set(), pages: new Set(), first_at: row.created_at, last_at: row.created_at };
        group.occurrences += 1;
        group.people.add(row.employee_id);
        if (row.page) group.pages.add(row.page);
        if (row.created_at < group.first_at) group.first_at = row.created_at;
        if (row.created_at > group.last_at) group.last_at = row.created_at;
        groups.set(key, group);
      }
      return [...groups.values()].sort((a, b) => b.occurrences - a.occurrences || b.last_at.localeCompare(a.last_at))
        .map((group) => ({ ...group, people: group.people.size, pages: [...group.pages].slice(0, 5) }));
    },
    app_master_activity_log({ p_before_id = null, p_limit = 100, p_actor_id = null, p_entity_type = null, p_from = null, p_to = null } = {}) {
      requireMaster();
      return page(auditLogs.filter((row) => (!p_actor_id || row.actor_id === p_actor_id) && (!p_entity_type || row.entity_type === p_entity_type)
        && inRange(row.created_at, p_from, p_to)), p_before_id, p_limit)
        .map((row) => ({ ...row, actor_no: personNo(row.actor_id), actor_name: personName(row.actor_id) }));
    },
    // งานค้างทั้งบริษัท: ประมาณจากคำร้องจำลอง (ผู้ทำตามสถานะ) กติกาจริงอยู่ที่ private.pending_work_items
    // ใบที่ผู้ทำไม่อยู่ในรายชื่อพนักงานจำลองได้ holders ว่าง (หน้าเว็บแสดง "ไม่มีผู้รับผิดชอบ") เหมือนฐานข้อมูลจริง
    app_master_pending_work() {
      requireMaster();
      const ACTIONS = { pending_approval: "พิจารณาอนุมัติ", more_info: "ส่งข้อมูลเพิ่มเติมที่ผู้อนุมัติขอ", pending_assign: "มอบหมายช่าง", assigned: "เริ่มงานซ่อม", pending_verify: "ตรวจรับผลการซ่อม" };
      const today = new Date(now()).toISOString().slice(0, 10);
      return db.requests.filter((request) => Object.hasOwn(ACTIONS, request.status)).map((request) => {
        const step = db.approval_steps.find((item) => item.request_id === request.id && item.step_order === request.current_step && item.status === "pending");
        const holderId = { pending_approval: step?.approver_employee_id, more_info: request.requester_id, pending_assign: "e1", assigned: request.assignee_id, pending_verify: request.requester_id }[request.status];
        const person = employees.find((row) => row.id === holderId && row.is_active);
        const type = request_types.find((row) => row.id === request.request_type_id);
        const since = request.updated_at ?? request.created_at;
        return {
          item_type: "request", item_id: request.id, doc_no: request.request_no, doc_label: type?.name_th ?? null, title: request.title, status: request.status,
          action: ACTIONS[request.status], waiting_since: since,
          days_waiting: Math.max(0, Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${since.slice(0, 10)}T00:00:00Z`)) / DAY)),
          due_date: request.status === "assigned" ? request.work_expected_date ?? null : null, is_urgent: Boolean(request.is_urgent),
          holders: person ? [{ id: person.id, employee_no: person.employee_no, name: personName(person.id), department: departments.find((row) => row.id === person.department_id)?.code ?? null }] : [],
        };
      }).sort((a, b) => a.waiting_since.localeCompare(b.waiting_since));
    },
    app_master_activity_facets() {
      requireMaster();
      const count = (key) => auditLogs.reduce((map, row) => map.set(row[key], (map.get(row[key]) ?? 0) + 1), new Map());
      return {
        entity_types: [...count("entity_type")].map(([entity_type, total]) => ({ entity_type, count: total })),
        actors: [...count("actor_id")].map(([id, total]) => ({ id, employee_no: personNo(id), name: personName(id), count: total })),
      };
    },
  };

  // MNP LAB · รายงานทดสอบ MDR (20261215010000_lab_mdr_tests.sql) — ผลอยู่ในหน่วยความจำของหน้า หายเมื่อโหลดใหม่
  // ผลตั้งต้น = globalThis.MNP_HARNESS_MDR_SEED ที่ scripts/pilot-harness.mjs อ่านจากโฟลเดอร์ .ini ใน MDR_SAMPLE_DIR (ไม่ตั้ง = ว่าง ลองอัปโหลดเองได้)
  // ตรวจเหมือนฐานข้อมูลเท่าที่หน้าจอต้องเห็น: ชื่อลงท้าย F1/F2, ไม่เกิน 25 รายการต่อครั้ง, ซ้ำ (ชื่อ + วันที่ + เวลา + ID) ไม่เขียนทับ
  let mdrRows = null;
  let mdrSeq = 0;
  const mdrKey = (test) => [String(test.name ?? "").trim(), test.test_date, test.test_time, test.machine_id].join("|");
  function mdrAdd(test) {
    const key = mdrKey(test);
    if (mdrRows.some((row) => row.key === key)) return false;
    const name = String(test.name).trim();
    mdrRows.push({ ...clone(test), key, id: ++mdrSeq, name, formula: name.slice(0, -2), part: name.slice(-2) });
    return true;
  }
  function mdrTests() {
    if (!mdrRows) {
      mdrRows = [];
      for (const test of globalThis.MNP_HARNESS_MDR_SEED ?? []) mdrAdd(test);
      // ?mdrtrend=1 = ชุดสาธิตของสัญญาณแนวโน้ม (สูตร DEMO-*) ต่อท้ายผลตั้งต้น
      if (mdrTrendDemo) for (const test of mdrTrendDemoTests()) mdrAdd(test);
      // ?mdrcure=1 = ชุดสาธิตของคอลัมน์ เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง (สูตร CURE-*) ต่อท้ายผลตั้งต้น
      if (mdrCureDemo) for (const test of mdrCureDemoTests()) mdrAdd(test);
      // ?ncrlab=1 = ผล MDR ที่มีล็อตผลิต ของ NCR สาธิต (สูตร B0005 / B0009)
      if (ncrLab) for (const test of ncrLabDemoTests()) mdrAdd(test);
      // ไฟล์กราฟ F2 ในโฟลเดอร์ตัวอย่าง: แนบกับผลที่ตรงกันด้วยกติกาเดียวกับ app_lab_mdr_attach_curves
      for (const item of globalThis.MNP_HARNESS_MDR_CURVES ?? []) mdrAttachOne(item);
      // รายงานทดสอบในโฟลเดอร์ตัวอย่าง (ล็อตผลิต): ตั้งล็อตด้วยกติกาเดียวกับ app_lab_mdr_set_lots (ไม่แทนที่)
      for (const item of globalThis.MNP_HARNESS_MDR_LOTS ?? []) mdrSetLotOne(item, false);
    }
    return mdrRows;
  }
  // แนบกราฟหนึ่งรายการ (ตรงกับ SQL: หาแถว F2 จากชื่อ + วันที่ + ID · มากกว่าหนึ่ง = ambiguous · มีกราฟแล้ว = already · สั้นกว่า Settime × 60 − 5 จุด = short
  // |10 × max(กราฟตั้งแต่จุดต่ำสุดครั้งแรก) − MH| > 0.5 = mismatch · ไม่เขียนทับกราฟเดิม) คืนผลของรายการ
  function mdrAttachOne(item) {
    const matches = mdrRows.filter((row) => row.part === "F2" && row.name === item.name.trim() && row.test_date === item.test_date && row.machine_id === item.machine_id);
    if (matches.length === 0) return "no_result";
    if (matches.length > 1) return "ambiguous";
    const [row] = matches;
    let first = 0;
    item.curve.forEach((value, at) => { if (value < item.curve[first]) first = at; });
    const peak = item.curve.slice(first).reduce((best, value) => Math.max(best, value), -Infinity);
    if (Array.isArray(row.curve)) return "already";
    if (item.curve.length < row.set_minutes * 60 - 5) return "short";
    if (Math.abs(10 * peak - row.mh) > 0.5) return "mismatch";
    row.curve = clone(item.curve);
    return "attached";
  }
  // ล็อตผลิต (20270205010000_lab_mdr_batch_lot.sql): หาแถวจาก ชื่อ + วันที่ + เวลา (HH:MM) · หลายแถว = แถวที่ machine_id ตรงกับ ID ในรายงาน ไม่มี = ambiguous
  // ID 3 หลัก 1–9 = โม่ เส้น ชิ้นที่ · ไม่มีวันผลิต = ตั้ง · วันและ ID เดียวกัน = unchanged · ID ต่าง = ตั้งใหม่ · วันต่าง = conflict (แทนที่เมื่อ replace) ค่าเดิมเก็บใน lot_history (ไม่เกิน 20)
  const mdrClock = (time) => { const [hour, minute] = String(time).split(":"); return `${hour.padStart(2, "0")}:${minute}`; };
  const mdrRealDate = (value, tomorrow) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value && value >= "2000-01-01" && value <= tomorrow;
  };
  function mdrSetLotOne(item, replace) {
    const name = String(item.name).trim();
    const time = mdrClock(item.test_time);
    const found = mdrRows.filter((row) => row.name === name && row.test_date === item.test_date && mdrClock(row.test_time) === time);
    const row = found.length > 1 ? found.find((entry) => entry.machine_id === item.report_id) : found[0];
    if (!row) return { outcome: found.length ? "ambiguous" : "no_result", test_id: null, machine_id: null, id_differs: false, stored_production_date: null };
    const base = { test_id: row.id, machine_id: row.machine_id, id_differs: item.report_id !== row.machine_id };
    const stored = row.production_date ?? null;
    if (stored === item.production_date && row.lot_report_id === item.report_id) return { outcome: "unchanged", ...base, stored_production_date: null };
    if (stored !== null && stored !== item.production_date && !replace) return { outcome: "conflict", ...base, stored_production_date: stored };
    const now = new Date().toISOString();
    if (stored !== null) {
      row.lot_history = [...(row.lot_history ?? []), { production_date: stored, report_id: row.lot_report_id, source_file: row.lot_source_file, set_by: row.lot_set_by, set_at: row.lot_set_at, replaced_by: "harness", replaced_at: now }].slice(-20);
    }
    const digits = /^[1-9]{3}$/.test(item.report_id) ? item.report_id.split("").map(Number) : [null, null, null];
    Object.assign(row, { production_date: item.production_date, lot_mill: digits[0], lot_strand: digits[1], lot_specimen: digits[2], lot_report_id: item.report_id, lot_source_file: String(item.source_file).trim(), lot_set_by: "harness", lot_set_at: now });
    return { outcome: "set", ...base, stored_production_date: null };
  }
  // สัญญาณแนวโน้ม (20270211010000_lab_mdr_trend_alerts.sql): กติกาและวงจรของแถวใช้ model ของหน้าเว็บ (globalThis.MNP_LAB_MDR.trendEvaluate / trendApply)
  // ซึ่ง SQL (private.lab_mdr_trend_signals / lab_mdr_trend_refresh) เขียนให้ตรงกันทุกข้อ · ไม่มี model (หน้าที่ไม่โหลด lab-mdr-model.js) = ไม่มีสัญญาณ
  // คำนวณใหม่หลังอัปโหลด (สูตรที่เพิ่มผล แทน trigger ของฐานข้อมูล) และตอนอ่าน (ย้อนหลังของผลตั้งต้น) · ไม่มีแจ้งเตือนในกระดิ่งของ harness
  // ช่วงอ้างอิงที่ตั้งไว้ (20270212010000_lab_mdr_reference_periods.sql) · ตั้งต้น = globalThis.MNP_HARNESS_MDR_REFERENCES (เทสต์) และช่วงสาธิตของ ?mdrtrend=1
  let mdrReferenceList = null;
  let mdrReferenceSeq = 0;
  function mdrReferenceRows() {
    if (!mdrReferenceList) {
      mdrReferenceList = [];
      const seed = [...(globalThis.MNP_HARNESS_MDR_REFERENCES ?? []), ...(mdrTrendDemo ? mdrTrendDemoReferences() : [])];
      for (const item of seed) {
        mdrReferenceList.push({
          id: ++mdrReferenceSeq, part: item.part, formula: item.formula, set_minutes: item.set_minutes, temperature_c: item.temperature_c, ref_from: item.ref_from, ref_to: item.ref_to,
          note: item.note ?? "ตั้งต้นของชุดจำลอง", set_by: "demo-lab", set_by_name: item.set_by_name ?? "แล็บ หนึ่ง", set_at: item.set_at ?? new Date(now() - 2 * 86400000).toISOString(),
          active: item.active !== false, ended_at: item.active === false ? new Date(now() - 86400000).toISOString() : null, ended_by: null, ended_by_name: item.active === false ? "แล็บ หนึ่ง" : null, end_note: null,
        });
      }
    }
    return mdrReferenceList;
  }
  const mdrTrendRows = [];
  let mdrTrendSeq = 0;
  let mdrTrendSeeded = false;
  function mdrTrendRefresh(part, formulas = null) {
    const kit = globalThis.MNP_LAB_MDR;
    if (typeof kit?.trendEvaluate !== "function" || typeof kit?.trendApply !== "function") return false;
    const byFormula = new Map();
    for (const row of mdrTests().filter((item) => item.part === part)) {
      if (!byFormula.has(row.formula)) byFormula.set(row.formula, []);
      byFormula.get(row.formula).push(row);
    }
    for (const [formula, rows] of byFormula) {
      if (formulas && !formulas.includes(formula)) continue;
      kit.trendApply(mdrTrendRows, { formula, part, evaluation: kit.trendEvaluate(rows, part), now: now(), nextId: () => ++mdrTrendSeq });
    }
    // ชุดสาธิต: สัญญาณ edge ของ DEMO-EDGE รับทราบไว้แล้ว (แสดงสถานะ "รับทราบแล้ว โดย …")
    if (mdrTrendDemo && !mdrTrendSeeded) {
      mdrTrendSeeded = true;
      for (const row of mdrTrendRows.filter((item) => item.formula === "DEMO-EDGE" && item.active)) {
        Object.assign(row, { acknowledged_by: "demo-lab", acknowledged_by_name: "แล็บ หนึ่ง", acknowledged_at: new Date(now() - 3 * 3600 * 1000).toISOString(), ack_note: "เปลี่ยนล็อตสารตัวเร่ง ตรวจสอบแล้ว" });
      }
    }
    return true;
  }
  // ชุดสาธิต ?mdrtrend=1 (F1 · 5 นาที · 160 °C · วันละ 3 ครั้ง ค่าเฉลี่ยของวัน = ค่าของวันพอดี) วันทดสอบเรียงถอยหลังจาก 3 ธ.ค. 2569
  //   DEMO-SHIFT: ML 7 วันล่าสุดสูงกว่าค่าอ้างอิง (ยังไม่รับทราบ) · DEMO-TREND: t90 5 วันล่าสุดสูงขึ้นต่อเนื่อง (ยังไม่รับทราบ)
  //   DEMO-EDGE: MH 2 ใน 3 วันล่าสุดเกินขอบบน (รับทราบแล้ว) · DEMO-OK: 14 วันไม่มีสัญญาณ (ปกติ) · DEMO-FEW: 5 วัน (ข้อมูลยังไม่พอ)
  //   ส่วนที่แกว่งเป็นรอบ 6 วัน [0, 3, −2, 1, −3, 2] ไม่เข้ากติกาใดเอง (ไม่มี 5 วันขึ้น/ลงติดกัน ไม่เกิน 2SD)
  // กราฟช่วงอ้างอิง (20270212010000):
  //   DEMO-DROP: แบบสูตร B0005 — MH−ML สองวันแรก (6 + 5 ครั้ง) = ช่วงอ้างอิงอัตโนมัติ แล้วหายไป 19 วัน (รอยตัด "เว้น 18 วัน") และต่ำกว่าค่าอ้างอิง 5 วันทดสอบติดกัน
  //   DEMO-OUTLIER: 14 วันปกติ ผลหนึ่งครั้ง MH 14.2 (ไกลเกินแกน = ลูกศรที่ขอบพร้อมค่าจริง) · DEMO-1DAY: วันเดียว (ยังไม่มีช่วงอ้างอิง)
  //   DEMO-SET: 6 วันแรกเป็นสูตรเดิม ช่วงอ้างอิงตั้งไว้ที่วันที่ 7–11 (mdrTrendDemoReferences มีประวัติช่วงก่อนหน้าหนึ่งครั้ง)
  const curveOf = (ml, mh) => Array.from({ length: 301 }, (_, second) => Math.round((ml + (mh - ml) * (1 - Math.exp(-second / 70))) * 100) / 100);
  const demoDay = (index, total) => new Date(Date.UTC(2026, 11, 3) - (total - 1 - index) * 86400000).toISOString().slice(0, 10);
  function mdrTrendDemoTests() {
    const WAVE = [0, 3, -2, 1, -3, 2];
    const series = (formula, total, value) => Array.from({ length: total }, (_, index) => {
      const { ml, mh, ts2, t90 } = value(index, WAVE[index % WAVE.length]);
      return [-1, 0, 1].map((offset, at) => {
        const testMl = Math.round((ml + offset * 0.01) * 100) / 100;
        const testMh = Math.round((mh + offset * 0.02) * 100) / 100;
        return {
          name: `${formula}F1`, machine_id: String(301 + at), test_date: demoDay(index, total), test_time: ["08:10", "10:20", "13:30"][at], temperature_c: 160, set_minutes: 5,
          ml: testMl, mh: testMh, ts1_s: ts2 - 10 + offset, ts2_s: ts2 + offset, t50_s: t90 - 60 + offset, t90_s: t90 + offset, vc1: null, vc2: null, result: "OK",
          curve: curveOf(testMl, testMh),
        };
      });
    }).flat();
    // วันที่และจำนวนครั้งต่อวันกำหนดเอง: MH−ML ของวัน = average (ครั้งในวันกระจาย ±0.08 สมมาตร ค่าเฉลี่ยตรงพอดี)
    const days = (formula, items) => items.flatMap(({ date, count, average }) => Array.from({ length: count }, (_, at) => {
      const mh = Math.round((1.5 + average + (at - (count - 1) / 2) * 0.08) * 100) / 100;
      return {
        name: `${formula}F1`, machine_id: String(301 + at), test_date: date, test_time: `${String(8 + at).padStart(2, "0")}:15`, temperature_c: 160, set_minutes: 5,
        ml: 1.5, mh, ts1_s: 30 + at, ts2_s: 40 + at, t50_s: 120 + at, t90_s: 180 + at, vc1: null, vc2: null, result: "OK", curve: curveOf(1.5, mh),
      };
    }));
    const base = (wave) => ({ ml: 2 + wave * 0.01, mh: 8.5 + wave * 0.03, ts2: 40 + wave, t90: 180 + wave * 2 });
    const outlierDate = demoDay(11, 14);
    return [
      ...series("DEMO-SHIFT", 20, (index, wave) => ({ ...base(wave), ml: index < 13 ? 2 + wave * 0.01 : 2.03 + [0, 1, -1, 0, 1, -1, 0][index - 13] * 0.005 })),
      ...series("DEMO-TREND", 16, (index, wave) => ({ ...base(wave), t90: index < 11 ? 180 + wave * 2 : 181 + (index - 11) })),
      ...series("DEMO-EDGE", 12, (index, wave) => ({ ...base(wave), mh: index < 9 ? 8.5 + wave * 0.03 : [8.7, 8.52, 8.72][index - 9] })),
      ...series("DEMO-OK", 14, (_, wave) => base(wave)),
      ...series("DEMO-FEW", 5, (_, wave) => base(wave)),
      ...days("DEMO-DROP", [
        { date: "2026-10-31", count: 6, average: 6.61 }, { date: "2026-11-01", count: 5, average: 6.37 }, { date: "2026-11-20", count: 3, average: 4.22 },
        { date: "2026-11-22", count: 3, average: 5.22 }, { date: "2026-11-25", count: 3, average: 4.73 }, { date: "2026-11-28", count: 3, average: 3.65 }, { date: "2026-12-03", count: 3, average: 4.63 },
      ]),
      ...series("DEMO-OUTLIER", 14, (_, wave) => base(wave)).map((test) => (test.test_date === outlierDate && test.machine_id === "302" ? { ...test, mh: 14.2, curve: curveOf(test.ml, 14.2) } : test)),
      ...series("DEMO-1DAY", 1, (_, wave) => base(wave)),
      ...series("DEMO-SET", 16, (index, wave) => (index < 6 ? { ...base(wave), mh: 7.9 + wave * 0.03, ts2: 52 + wave } : base(wave))),
    ];
  }
  // ชุดสาธิต ?mdrcure=1 (20270214010000_lab_mdr_cure_times.sql): กราฟสังเคราะห์วินาทีละจุด (Settime × 60 + 1 จุด) รูปร่างตามกราฟจริงของเครื่อง · ML, MH และ t90 อ่านจากกราฟเอง
  //   CURE-PLATEAU: ขึ้นแล้วนิ่ง · CURE-REVERT: ขึ้นถึงสูงสุดแล้วลดลง · CURE-SPIKE: แรงบิดกระชากที่วินาทีแรก (แม่พิมพ์ปิด) ไม่นับเป็นจุดสูงสุด
  //   CURE-MULTI: สามเงื่อนไข (30 นาทีล่าสุด · 20 และ 40 นาทีก่อนหน้า) · CURE-CREEP: ยังขึ้นอยู่จนจบการทดสอบ (ยังไม่นิ่ง) · CURE-MIXED: นิ่ง 2 ครั้ง ยังไม่นิ่ง 1 ครั้ง
  //   F2 CURE-NOCURVE: ยังไม่แนบไฟล์กราฟ (F1 มีกราฟเสมอ) · F2 CURE-NOSWELL: ยางไม่พองตัวทุกครั้ง · F2 CURE-PARTIAL: ไม่พองตัว 1 ใน 3 ครั้ง
  //   F1 CURE-NOTCURED: ยางไม่สุกทุกครั้ง (MH − ML ต่ำกว่า 1 dNm · 20270215010000_lab_mdr_f1_mh_after_min.sql)
  function mdrCureDemoTests() {
    const round = (value) => Math.round(value * 1000) / 1000;
    // shape(x) = สัดส่วนของช่วง ML–MH ที่วินาที x หลังจุดต่ำสุด (วินาทีที่ 25) · 25 วินาทีแรกแรงบิดลดลงสู่ ML
    const curve = (minutes, ml, mh, shape, spike = 0) => Array.from({ length: minutes * 60 + 1 }, (_, second) => {
      if (second === 0 && spike) return round(spike);
      if (second < 25) return round(ml + 0.3 * ml * (1 - second / 25));
      const x = second - 25;
      return round(ml + (mh - ml) * (shape(x, minutes * 60 - 25) + (x > 0 ? 0.0005 * Math.sin(second * 1.7) : 0)));
    });
    const shapes = {
      plateau: (tau) => (x) => 1 - Math.exp(-x / tau),
      revert: (tau, drop) => (x) => (1 - Math.exp(-x / tau)) * (1 - drop * (1 - Math.exp(-x / 900))),
      creep: () => (x, total) => 0.7 * (1 - Math.exp(-x / 120)) + 0.3 * (x / total),
      none: () => () => 0,
    };
    const test = (formula, part, date, at, minutes, ml, mh, shape, extra = {}) => {
      const points = curve(minutes, ml, mh, shape, extra.spike);
      let low = 0;
      points.forEach((value, index) => { if (value < points[low]) low = index; });
      const peak = points.slice(low).reduce((best, value) => Math.max(best, value), -Infinity);
      const reach = (share) => points.findIndex((value, index) => index >= low && value - points[low] >= share * (peak - points[low]));
      const flat = peak - points[low] < 0.01 * points[low];
      // F2: กราฟเก็บเป็นแรงบิดของเครื่อง (MH = 10 × จุดสูงสุด) เหมือนไฟล์กราฟจริง
      const scale = part === "F2" ? 10 : 1;
      return {
        name: `${formula}${part}`, machine_id: String(401 + at), test_date: date, test_time: `${String(9 + at).padStart(2, "0")}:05`, temperature_c: extra.temperature ?? 155, set_minutes: minutes,
        ml: round(points[low] * scale), mh: round(peak * scale), ts1_s: flat ? null : reach(0.1), ts2_s: flat ? null : reach(0.2), t50_s: flat ? minutes * 60 - 3 : reach(0.5), t90_s: flat ? minutes * 60 - 3 : reach(0.9),
        vc1: null, vc2: null, result: "OK", curve: extra.noCurve ? null : points,
      };
    };
    const run = (formula, part, date, count, minutes, ml, mh, shape, extra) => Array.from({ length: count }, (_, at) => test(formula, part, date, at, minutes, ml + at * 0.02, mh + at * 0.05, typeof shape === "function" ? shape : shape[at], extra));
    // count รูปร่าง "ขึ้นแล้วนิ่ง" ที่ tau เพิ่มทีละ step (กราฟนิ่งที่ราว 4.6 × tau + 25 วินาที)
    const plateaus = (count, tau, step) => Array.from({ length: count }, (_, at) => shapes.plateau(tau + at * step));
    return [
      ...run("CURE-PLATEAU", "F1", "2026-12-02", 3, 30, 1.8, 9.2, [shapes.plateau(70), shapes.plateau(76), shapes.plateau(82)]),
      ...run("CURE-PLATEAU", "F1", "2026-12-03", 3, 30, 1.8, 9.3, [shapes.plateau(72), shapes.plateau(78), shapes.plateau(90)]),
      ...run("CURE-REVERT", "F1", "2026-12-03", 3, 30, 1.6, 8.4, [shapes.revert(45, 0.25), shapes.revert(48, 0.3), shapes.revert(52, 0.2)]),
      ...run("CURE-SPIKE", "F1", "2026-12-03", 3, 30, 2.1, 7.6, shapes.plateau(60), { spike: 14 }),
      ...run("CURE-MULTI", "F1", "2026-11-20", 2, 40, 1.9, 10.4, [shapes.plateau(230), shapes.plateau(240)]),
      ...run("CURE-MULTI", "F1", "2026-11-26", 3, 20, 1.9, 9.6, [shapes.plateau(150), shapes.plateau(155), shapes.plateau(160)]),
      ...run("CURE-MULTI", "F1", "2026-12-03", 3, 30, 1.9, 10.1, [shapes.plateau(200), shapes.plateau(210), shapes.plateau(215)]),
      ...run("CURE-CREEP", "F1", "2026-12-03", 3, 30, 1.7, 8.8, shapes.creep()),
      ...run("CURE-MIXED", "F1", "2026-12-03", 3, 30, 1.7, 9.0, [shapes.plateau(140), shapes.plateau(170), shapes.creep()]),
      ...run("CURE-NOTCURED", "F1", "2026-12-03", 3, 30, 8.9, 9.5, shapes.plateau(90)),
      ...run("CURE-PLATEAU", "F2", "2026-12-03", 3, 30, 0.21, 0.52, [shapes.plateau(110), shapes.plateau(118), shapes.plateau(125)]),
      ...run("CURE-REVERT", "F2", "2026-12-03", 3, 30, 0.2, 0.47, [shapes.revert(90, 0.2), shapes.revert(95, 0.15), shapes.revert(100, 0.25)]),
      ...run("CURE-MULTI", "F2", "2026-11-26", 2, 40, 0.22, 0.55, [shapes.plateau(150), shapes.plateau(160)]),
      ...run("CURE-MULTI", "F2", "2026-12-03", 3, 30, 0.22, 0.54, [shapes.plateau(130), shapes.plateau(138), shapes.plateau(142)]),
      ...run("CURE-NOCURVE", "F2", "2026-12-03", 3, 30, 0.23, 0.51, shapes.plateau(115), { noCurve: true }),
      ...run("CURE-NOSWELL", "F2", "2026-12-03", 3, 30, 0.3, 0.3, shapes.none()),
      ...run("CURE-PARTIAL", "F2", "2026-12-03", 3, 30, 0.24, 0.5, [shapes.plateau(120), shapes.plateau(128), shapes.none()]),
      // เวลาทดสอบแนะนำ (ต้องมีผลที่มีกราฟนิ่งอย่างน้อย 10 ครั้ง): CURE-SHORT ลดได้ (15 นาที) · CURE-KEEP กราฟนิ่งช้า = คงเดิม (10 ครั้งพอดี)
      //   CURE-MULTI10: เงื่อนไขล่าสุด 30 นาที 10 ครั้ง (20 นาที) + เงื่อนไขเก่า 40 นาที 4 ครั้ง (ยังไม่แนะนำ) · F2 CURE-F2SHORT ลดได้ · F2 CURE-HALFCURVE มีกราฟ 6 ใน 12 ครั้ง
      ...run("CURE-SHORT", "F1", "2026-12-04", 6, 30, 1.8, 9.0, plateaus(6, 70, 4)),
      ...run("CURE-SHORT", "F1", "2026-12-05", 6, 30, 1.8, 9.1, plateaus(6, 72, 3)),
      ...run("CURE-KEEP", "F1", "2026-12-05", 10, 30, 1.7, 9.4, plateaus(10, 260, 4)),
      ...run("CURE-MULTI10", "F1", "2026-11-27", 4, 40, 1.9, 10.2, plateaus(4, 230, 5)),
      ...run("CURE-MULTI10", "F1", "2026-12-04", 5, 30, 1.9, 10.0, plateaus(5, 140, 4)),
      ...run("CURE-MULTI10", "F1", "2026-12-05", 5, 30, 1.9, 10.1, plateaus(5, 145, 3)),
      ...run("CURE-F2SHORT", "F2", "2026-12-05", 10, 30, 0.21, 0.5, plateaus(10, 100, 2)),
      ...run("CURE-HALFCURVE", "F2", "2026-12-04", 6, 30, 0.22, 0.51, plateaus(6, 110, 3)),
      ...run("CURE-HALFCURVE", "F2", "2026-12-05", 6, 30, 0.22, 0.51, shapes.plateau(115), { noCurve: true }),
    ];
  }
  // ช่วงอ้างอิงที่ตั้งไว้ของชุดสาธิต: DEMO-SET ใช้วันที่ 7–11 อยู่ (ช่วงก่อนหน้า วันที่ 1–5 เลิกใช้แล้ว)
  function mdrTrendDemoReferences() {
    const condition = { part: "F1", formula: "DEMO-SET", set_minutes: 5, temperature_c: 160 };
    return [
      { ...condition, ref_from: demoDay(0, 16), ref_to: demoDay(4, 16), note: "ช่วงแรกของสูตร", active: false, set_at: new Date(now() - 5 * 86400000).toISOString() },
      { ...condition, ref_from: demoDay(6, 16), ref_to: demoDay(10, 16), note: `เปลี่ยนสูตรตั้งแต่ ${demoDay(6, 16)}`, active: true },
    ];
  }
  const MDR_RPC = {
    app_lab_mdr_set_lots({ p_rows, p_replace = false }) {
      mdrTests();
      if (!Array.isArray(p_rows) || p_rows.length < 1 || p_rows.length > 25) fail("LAB_MDR_INVALID_PAYLOAD");
      const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
      p_rows.forEach((item, index) => {
        const text = (key) => (item !== null && typeof item === "object" && !Array.isArray(item) && typeof item[key] === "string" ? item[key] : null);
        const time = text("test_time") ?? "";
        const source = (text("source_file") ?? "").trim();
        const valid = text("name") !== null && /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}F[12]$/.test(text("name").trim())
          && mdrRealDate(text("test_date"), tomorrow)
          && /^\d{1,2}:\d{2}$/.test(time) && Number(time.split(":")[0]) <= 23 && Number(time.split(":")[1]) <= 59
          && /^[A-Za-z0-9]{1,12}$/.test(text("report_id") ?? "")
          && mdrRealDate(text("production_date"), tomorrow)
          && source.length >= 1 && source.length <= 200 && !/[\u0000-\u001f\u007f]/.test(source);
        if (!valid) throw Object.assign(new Error("LAB_MDR_INVALID_LOT"), { code: "LAB_MDR_INVALID_LOT", details: String(index + 1) });
      });
      const counts = { set: 0, unchanged: 0, no_result: 0, ambiguous: 0, conflict: 0 };
      const items = p_rows.map((item, index) => {
        const result = mdrSetLotOne(item, p_replace === true);
        counts[result.outcome] += 1;
        return { index: index + 1, ...result };
      });
      return { received: p_rows.length, ...counts, items };
    },
    app_lab_mdr_upload({ p_tests }) {
      mdrTests();
      if (!Array.isArray(p_tests) || p_tests.length < 1 || p_tests.length > 25) fail("LAB_MDR_INVALID_PAYLOAD");
      p_tests.forEach((test, index) => {
        const valid = /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}F[12]$/.test(String(test?.name ?? "").trim()) && Number.isFinite(test.ml) && Number.isFinite(test.mh) && test.mh >= test.ml
          && (String(test.name).trim().endsWith("F2") || (Array.isArray(test.curve) && test.curve.length >= 10 && test.curve.length <= 7201));
        if (!valid) throw Object.assign(new Error("LAB_MDR_INVALID_TEST"), { code: "LAB_MDR_INVALID_TEST", details: String(index + 1) });
      });
      // 20270218010000_lab_mdr_t100_zero.sql: หัวไฟล์ T100 (ชื่อเลื่อน: T90) เป็น 0:00 = เก็บ t100_s = 0 ไม่ว่าหน้าเว็บส่งค่าใด
      const zeroT100 = (test) => (globalThis.MNP_LAB_MDR?.headerT100IsZero(test.header) ? { ...test, t100_s: 0 } : test);
      const inserted = p_tests.filter((test) => mdrAdd(zeroT100(test))).length;
      // trigger ของฐานข้อมูล: คำนวณสัญญาณแนวโน้มใหม่ของสูตรที่เพิ่มผล
      for (const part of ["F1", "F2"]) {
        const touched = [...new Set(p_tests.map((test) => String(test.name).trim()).filter((name) => name.endsWith(part)).map((name) => name.slice(0, -2)))];
        if (touched.length) mdrTrendRefresh(part, touched);
      }
      return { received: p_tests.length, inserted, duplicates: p_tests.length - inserted };
    },
    app_lab_mdr_feed({ p_part, p_formula = null, p_date = null }) {
      if (!["F1", "F2"].includes(p_part)) fail("LAB_MDR_INVALID_PART");
      const rows = mdrTests().filter((row) => row.part === p_part);
      const byFormula = new Map();
      for (const row of rows) {
        if (!byFormula.has(row.formula)) byFormula.set(row.formula, []);
        byFormula.get(row.formula).push(row);
      }
      const formulas = [...byFormula].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([formula, items]) => {
        const dates = items.map((item) => item.test_date).sort();
        return { formula, tests: items.length, days: new Set(dates).size, first_date: dates[0], last_date: dates.at(-1) };
      });
      const mine = p_formula ? (byFormula.get(String(p_formula).trim()) ?? []) : [];
      const dates = mine.map((row) => row.test_date).sort();
      const curveDate = mine.length ? (dates.includes(p_date) ? p_date : dates.at(-1)) : null;
      const order = (a, b) => (a.test_time < b.test_time ? -1 : a.test_time > b.test_time ? 1 : a.machine_id < b.machine_id ? -1 : 1);
      const tests = [...mine].sort((a, b) => (a.test_date !== b.test_date ? (a.test_date < b.test_date ? 1 : -1) : order(a, b)))
        // start_torque = จุดแรกของกราฟ (วินาทีที่ 0) · แถวที่ไม่มีกราฟ = null (20270122010000_lab_mdr_start_torque.sql)
        // ล็อตผลิต: production_date, lot_mill, lot_strand, lot_specimen, lot_report_id = null เมื่อยังไม่ระบุ (20270205010000_lab_mdr_batch_lot.sql)
        // t100_s (20270217010000_lab_mdr_t100.sql): หัวไฟล์ T100 0:00 = 0 ทุกแถว (เหมือน backfill ของ 20270218010000) · อย่างอื่น = ค่าที่อัปโหลด
        //   ผลตั้งต้นที่ไม่มีค่า: F1 คิดจากกราฟแบบ private.lab_mdr_t100 · F2 = null
        .map(({ id, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, ts1_s, ts2_s, t50_s, t90_s, t100_s, vc1, vc2, result, curve, header, production_date, lot_mill, lot_strand, lot_specimen, lot_report_id }) => ({
          id, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, ts1_s, ts2_s, t50_s, t90_s,
          t100_s: globalThis.MNP_LAB_MDR?.headerT100IsZero(header) ? 0 : t100_s !== undefined ? t100_s : p_part === "F1" && Array.isArray(curve) && curve.length > 0 ? globalThis.MNP_LAB_MDR?.cureFromCurve(curve).t100_s ?? null : null,
          vc1, vc2, result, start_torque: Array.isArray(curve) && curve.length > 0 ? curve[0] : null,
          production_date: production_date ?? null, lot_mill: lot_mill ?? null, lot_strand: lot_strand ?? null, lot_specimen: lot_specimen ?? null, lot_report_id: lot_report_id ?? null,
        }));
      const curves = mine.filter((row) => row.test_date === curveDate && Array.isArray(row.curve)).sort(order).map((row) => ({ id: row.id, curve: row.curve }));
      return { formulas, tests, curve_date: curveDate, curves };
    },
    // คอลัมน์ เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง ของรายการสูตร (20270214010000_lab_mdr_cure_times.sql): หนึ่งแถวต่อ สูตร × (เวลาทดสอบ, อุณหภูมิ)
    // กติกาเดียวกับ SQL อยู่ที่ model ของหน้าเว็บ (globalThis.MNP_LAB_MDR.cureTimes · scripts/tests/lab-mdr-cure-times.test.mjs ยืนยันเวกเตอร์เดียวกับ pgTAP)
    app_lab_mdr_cure_times({ p_part }) {
      if (!["F1", "F2"].includes(p_part)) fail("LAB_MDR_INVALID_PART");
      return clone(globalThis.MNP_LAB_MDR.cureTimes(mdrTests().filter((item) => item.part === p_part), p_part));
    },
    // คอลัมน์ "นอกช่วงอ้างอิง (30 วัน)" ของรายการสูตร (20270212010000_lab_mdr_reference_periods.sql) — เขียนตาม SQL ไม่ใช้โค้ดของหน้าเว็บ
    // [{ formula, count }] ทุกสูตรของชุด เรียงตามสูตร · count = null เมื่อไม่มีครั้งใดใน 30 วันล่าสุดที่มีช่วงอ้างอิงให้เทียบ
    // ค่า MH−ML, ts2, t90 (F2 ยางไม่พองตัว · F1 ยางไม่สุก MH−ML < 1 = ไม่นับ t90 · 20270215010000) ต่อ สูตร × ค่า × (เวลาทดสอบ, อุณหภูมิ)
    // ช่วงอ้างอิง = ช่วงที่ตั้งไว้ (mdrRefRows ที่ active) หรืออัตโนมัติ: วันทดสอบที่ i อยู่ในช่วงเมื่อ i ≤ 2 หรือผลของวันก่อนหน้า < 10
    // มีช่วง = ผล ≥ 10, วัน ≥ 2, ค่าไม่เท่ากันทุกค่า และ SD > 0 · ช่วง = AVG ± 2SD ของผลช่วงอ้างอิง (ขอบล่างไม่ต่ำกว่า 0)
    app_lab_mdr_out_of_range({ p_part }) {
      if (!["F1", "F2"].includes(p_part)) fail("LAB_MDR_INVALID_PART");
      const byFormula = new Map();
      for (const row of mdrTests().filter((item) => item.part === p_part)) {
        if (!byFormula.has(row.formula)) byFormula.set(row.formula, []);
        byFormula.get(row.formula).push(row);
      }
      const noSwell = (row) => p_part === "F2" && ((row.ml > 0 && row.mh - row.ml < 0.01 * row.ml) || (Number.isFinite(row.t90_s) && row.t90_s >= row.set_minutes * 60 - 10));
      const notCured = (row) => p_part === "F1" && Math.round((row.mh - row.ml) * 1e6) / 1e6 < 1;
      const metrics = (row) => [["delta", Math.round((row.mh - row.ml) * 1e6) / 1e6], ["ts2", row.ts2_s], ["t90", noSwell(row) || notCured(row) ? null : row.t90_s]].filter(([, value]) => Number.isFinite(value));
      const band = (items, setting) => {
        const counts = new Map();
        for (const item of items) counts.set(item.date, (counts.get(item.date) ?? 0) + 1);
        const dates = [...counts.keys()].sort();
        const chosen = new Set();
        let before = 0;
        dates.forEach((date, index) => {
          const inside = setting ? date >= setting.ref_from && date <= setting.ref_to : index < 2 || before < 10;
          if (inside) chosen.add(date);
          before += counts.get(date);
        });
        const values = items.filter((item) => chosen.has(item.date)).map((item) => item.value);
        const n = values.length;
        const avg = values.reduce((sum, value) => sum + value, 0) / (n || 1);
        const sd = n > 1 ? Math.sqrt(values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (n - 1)) : 0;
        return n >= 10 && chosen.size >= 2 && values.some((value) => value !== values[0]) && sd > 0 ? { low: Math.max(0, avg - 2 * sd), high: avg + 2 * sd } : null;
      };
      const settingOf = (formula, row) => mdrReferenceRows().find((ref) => ref.active && ref.part === p_part && ref.formula === formula && Number(ref.set_minutes) === Number(row.set_minutes) && Number(ref.temperature_c) === Number(row.temperature_c)) ?? null;
      return [...byFormula].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([formula, rows]) => {
        const groups = new Map();
        for (const row of rows) for (const [metric, value] of metrics(row)) {
          const id = `${metric}|${row.set_minutes}|${row.temperature_c}`;
          if (!groups.has(id)) groups.set(id, { setting: settingOf(formula, row), items: [] });
          groups.get(id).items.push({ date: row.test_date, value });
        }
        const bands = new Map([...groups].map(([id, group]) => [id, band(group.items, group.setting)]));
        const recent = new Set([...new Set(rows.map((row) => row.test_date))].sort().reverse().slice(0, 30));
        let compared = false;
        let count = 0;
        for (const row of rows.filter((item) => recent.has(item.test_date))) {
          let out = false;
          for (const [metric, value] of metrics(row)) {
            const limits = bands.get(`${metric}|${row.set_minutes}|${row.temperature_c}`);
            if (!limits) continue;
            compared = true;
            if (value < limits.low || value > limits.high) out = true;
          }
          if (out) count += 1;
        }
        return { formula, count: compared ? count : null };
      });
    },
    // ช่วงอ้างอิงที่ตั้งไว้ (20270212010000): { active, history } · p_formula ว่าง = active ของทุกสูตรในชุด history ว่าง
    app_lab_mdr_reference({ p_part, p_formula = null }) {
      if (!["F1", "F2"].includes(p_part)) fail("LAB_MDR_INVALID_PART");
      const formula = p_formula === null || p_formula === undefined ? "" : String(p_formula).trim();
      if (formula.length > 40) fail("LAB_MDR_INVALID_FORMULA");
      const shape = (row) => ({
        id: row.id, formula: row.formula, set_minutes: row.set_minutes, temperature_c: row.temperature_c, ref_from: row.ref_from, ref_to: row.ref_to,
        note: row.note, set_by_name: row.set_by_name, set_at: row.set_at, active: row.active,
        ended_at: row.ended_at, ended_by_name: row.ended_by_name, end_note: row.end_note,
      });
      const rows = mdrReferenceRows().filter((row) => row.part === p_part && (!formula || row.formula === formula));
      const order = (a, b) => (a.formula < b.formula ? -1 : a.formula > b.formula ? 1 : a.set_minutes - b.set_minutes || a.temperature_c - b.temperature_c);
      return {
        active: clone(rows.filter((row) => row.active).sort(order).map(shape)),
        history: formula ? clone(rows.sort((a, b) => b.id - a.id).slice(0, 50).map(shape)) : [],
      };
    },
    // ตั้งช่วงอ้างอิง (p_from/p_to) หรือกลับไปใช้อัตโนมัติ (ทั้งสองว่าง) ของ สูตร × เงื่อนไข · เหตุผล 3–500 ตัวอักษร
    // ช่วงต้องมีผลของเงื่อนไขนั้น ≥ 10 ครั้งใน ≥ 2 วันทดสอบ · ช่วงเดิมที่ใช้อยู่ถูกเลิกใช้ (ฐานข้อมูลจริงตรวจ can_write_lab และโหมดทดสอบด้วย)
    app_lab_mdr_reference_set({ p_part, p_formula, p_set_minutes, p_temperature_c, p_from = null, p_to = null, p_note }) {
      if (!["F1", "F2"].includes(p_part)) fail("LAB_MDR_INVALID_PART");
      const formula = String(p_formula ?? "").trim();
      if (!formula || formula.length > 40) fail("LAB_MDR_INVALID_FORMULA");
      const note = String(p_note ?? "").trim();
      if ([...note].length < 3 || [...note].length > 500) fail("LAB_MDR_REF_INVALID_NOTE");
      const sameCondition = (row) => Number(row.set_minutes) === Number(p_set_minutes) && Number(row.temperature_c) === Number(p_temperature_c);
      const tests = mdrTests().filter((row) => row.part === p_part && row.formula === formula && sameCondition(row));
      if (!tests.length) fail("LAB_MDR_REF_NO_TESTS");
      const current = mdrReferenceRows().find((row) => row.active && row.part === p_part && row.formula === formula && sameCondition(row));
      const at = new Date(now()).toISOString();
      const me = { id: ME.id, name: personName(ME.id) ?? "ผู้ใช้จำลอง" };
      if ((p_from === null) !== (p_to === null)) fail("LAB_MDR_REF_INVALID_RANGE");
      if (p_from === null) {
        if (!current) fail("LAB_MDR_REF_NOT_ACTIVE");
        Object.assign(current, { active: false, ended_at: at, ended_by: me.id, ended_by_name: me.name, end_note: note });
        return { id: current.id, active: false };
      }
      const tomorrow = new Date(now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
      if (!mdrRealDate(p_from, tomorrow) || !mdrRealDate(p_to, tomorrow) || p_from > p_to) fail("LAB_MDR_REF_INVALID_RANGE");
      const inside = tests.filter((row) => row.test_date >= p_from && row.test_date <= p_to);
      if (inside.length < 10 || new Set(inside.map((row) => row.test_date)).size < 2) fail("LAB_MDR_REF_TOO_FEW");
      if (current) Object.assign(current, { active: false, ended_at: at, ended_by: me.id, ended_by_name: me.name, end_note: null });
      const row = {
        id: ++mdrReferenceSeq, part: p_part, formula, set_minutes: Number(p_set_minutes), temperature_c: Number(p_temperature_c), ref_from: p_from, ref_to: p_to,
        note, set_by: me.id, set_by_name: me.name, set_at: at, active: true, ended_at: null, ended_by: null, ended_by_name: null, end_note: null,
      };
      mdrReferenceRows().push(row);
      return { id: row.id, active: true };
    },
    // สัญญาณแนวโน้ม: { min_days, formulas: [{ formula, days }], alerts: [สัญญาณที่เปิดอยู่] } รูปแบบเดียวกับ app_lab_mdr_trend
    app_lab_mdr_trend({ p_part, p_formula = null }) {
      if (!["F1", "F2"].includes(p_part)) fail("LAB_MDR_INVALID_PART");
      const formula = p_formula === null || p_formula === undefined ? "" : String(p_formula).trim();
      if (formula.length > 40) fail("LAB_MDR_INVALID_FORMULA");
      const kit = globalThis.MNP_LAB_MDR;
      if (!mdrTrendRefresh(p_part)) return { min_days: 9, formulas: [], alerts: [] };
      const byFormula = new Map();
      for (const row of mdrTests().filter((item) => item.part === p_part && (!formula || item.formula === formula))) {
        if (!byFormula.has(row.formula)) byFormula.set(row.formula, []);
        byFormula.get(row.formula).push(row);
      }
      const formulas = [...byFormula].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([name, rows]) => ({ formula: name, days: kit.trendEvaluate(rows, p_part).days }));
      const order = (a, b) => (a.formula < b.formula ? -1 : a.formula > b.formula ? 1 : a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : a.id - b.id);
      const alerts = mdrTrendRows.filter((row) => row.active && row.part === p_part && (!formula || row.formula === formula)).sort(order)
        .map(({ id, formula: name, set_minutes, temperature_c, metric, rule, direction, first_date, last_date, points, ref_mean, ref_sd, ref_days, detected_at, acknowledged_at, acknowledged_by_name, ack_note }) => ({
          id, formula: name, set_minutes, temperature_c, metric, rule, direction, first_date, last_date, points, ref_mean, ref_sd, ref_days, detected_at,
          acknowledged: acknowledged_at !== null, acknowledged_at, acknowledged_by_name: acknowledged_at ? acknowledged_by_name : null, ack_note,
        }));
      return { min_days: 9, formulas, alerts: clone(alerts) };
    },
    // รับทราบ: สาเหตุ 3–500 ตัวอักษรหลังตัดช่องว่าง · สัญญาณต้องยังเปิดอยู่และยังไม่มีใครรับทราบ (ฐานข้อมูลจริงตรวจ can_write_lab และโหมดทดสอบด้วย)
    app_lab_mdr_trend_ack({ p_id, p_note }) {
      const note = String(p_note ?? "").trim();
      if ([...note].length < 3 || [...note].length > 500) fail("LAB_MDR_TREND_INVALID_NOTE");
      const row = mdrTrendRows.find((item) => item.id === Number(p_id));
      if (!row) fail("LAB_MDR_TREND_NOT_FOUND");
      if (!row.active) fail("LAB_MDR_TREND_NOT_ACTIVE");
      if (row.acknowledged_at) fail("LAB_MDR_TREND_ALREADY_ACKNOWLEDGED");
      const at = new Date(now()).toISOString();
      Object.assign(row, { acknowledged_by: ME.id, acknowledged_by_name: personName(ME.id) ?? "ผู้ใช้จำลอง", acknowledged_at: at, ack_note: note, updated_at: at });
      return { id: row.id, acknowledged_at: at };
    },
    // กราฟหลายวัน (20261217010000_lab_mdr_curves.sql): วันเดียว = ทุกวินาที หลายวัน = ทุก 5 วินาที ไม่เกิน 1,000 กราฟ (ตัดวันเก่าทั้งวัน)
    app_lab_mdr_curves({ p_part, p_formula, p_from, p_to }) {
      if (!["F1", "F2"].includes(p_part)) fail("LAB_MDR_INVALID_PART");
      const formula = String(p_formula ?? "").trim();
      if (!formula || formula.length > 40) fail("LAB_MDR_INVALID_FORMULA");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p_from)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(p_to)) || p_from > p_to) fail("LAB_MDR_INVALID_RANGE");
      const step = p_from === p_to ? 1 : 5;
      const rows = mdrTests().filter((row) => row.part === p_part && row.formula === formula && row.test_date >= p_from && row.test_date <= p_to && Array.isArray(row.curve));
      const dates = [...new Set(rows.map((row) => row.test_date))].sort().reverse();
      const kept = [];
      let total = 0;
      for (const date of dates) {
        const n = rows.filter((row) => row.test_date === date).length;
        if (kept.length && total + n > 1000) break;
        kept.unshift(date);
        total += n;
      }
      const order = (a, b) => (a.test_date !== b.test_date ? (a.test_date < b.test_date ? -1 : 1) : a.test_time < b.test_time ? -1 : a.test_time > b.test_time ? 1 : a.machine_id < b.machine_id ? -1 : 1);
      const curves = rows.filter((row) => kept.includes(row.test_date)).sort(order).slice(-1000)
        .map((row) => ({ id: row.id, test_date: row.test_date, curve: step === 1 ? row.curve : row.curve.filter((_, index) => index % step === 0) }));
      return { step, from: kept[0] ?? null, to: kept.at(-1) ?? null, truncated: kept.length < dates.length, curves };
    },
    // แนบกราฟของ F2 กับผลที่มีอยู่ (20270119010000_lab_mdr_attach_curves.sql): โครงสร้างผิด = ปฏิเสธทั้งชุด (details = ลำดับรายการ) นอกนั้นได้ผลต่อรายการ
    // ผลต่อรายการคำนวณที่ mdrAttachOne
    app_lab_mdr_attach_curves({ p_curves }) {
      mdrTests();
      if (!Array.isArray(p_curves) || p_curves.length < 1 || p_curves.length > 25) fail("LAB_MDR_INVALID_PAYLOAD");
      const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
      p_curves.forEach((item, index) => {
        const date = String(item?.test_date ?? "");
        const valid = item !== null && typeof item === "object" && !Array.isArray(item)
          && typeof item.name === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}F2$/.test(item.name.trim())
          && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && date >= "2000-01-01" && date <= tomorrow
          && typeof item.machine_id === "string" && /^[A-Za-z0-9]{1,12}$/.test(item.machine_id)
          && Array.isArray(item.curve) && item.curve.length >= 10 && item.curve.length <= 7201
          && item.curve.every((value) => typeof value === "number" && value >= -100 && value <= 100000);
        if (!valid) throw Object.assign(new Error("LAB_MDR_INVALID_CURVE"), { code: "LAB_MDR_INVALID_CURVE", details: String(index + 1) });
      });
      const counts = { attached: 0, already: 0, no_result: 0, ambiguous: 0, short: 0, mismatch: 0 };
      const items = p_curves.map((item, index) => {
        const outcome = mdrAttachOne(item);
        counts[outcome] += 1;
        return { index: index + 1, outcome };
      });
      return { received: p_curves.length, ...counts, items };
    },
  };

  // ---- แผนผลิต เฟส 2 (20270114010000): app_gantt_plan / app_gantt_rb_rates / app_gantt_save ----
  // ลำดับคิว · เริ่มได้ไม่ก่อน · งานด่วน · ล็อกตำแหน่ง ต่องาน (bom_job_plans) + เวอร์ชันต่อแผนก (bom_plan_queues) + ประวัติ (bom_plan_changes) เก็บใน storage คีย์ mnp-harness-gantt
  // กติกาเดียวกับสัญญา: อ่าน = ผู้อ่าน BOM · แก้ = ฝ่ายวางแผน (bomCanPlanOrders) ทุกคิว หรือผู้จัดการแผนก (department_manager / assistant_department_manager) ของแผนกนั้น
  //   คิวที่รอทำ = ganttQueue (เท่ากับ private.gantt_queue ทุกข้อ รวมการตัดสินเมื่อเท่ากัน) · app_gantt_plan ส่ง queues · app_gantt_save ตรวจกับคิวนี้ตามลำดับเดียวกับฐานข้อมูล:
  //   เวอร์ชัน / ชุดงานของ p_order = GANTT_STALE · ไม่มี p_job_id / patch ผิดรูป = GANTT_INVALID · ผู้จัดการแผนกตั้งด่วน / ล็อก = BOM_FORBIDDEN · งานที่แก้ไม่อยู่ในคิว = GANTT_STARTED / GANTT_INVALID
  //   งานอื่นถูกย้าย / ค่าใน patch ผิด / งานด่วนไม่อยู่หน้า = GANTT_INVALID · ผู้จัดการแผนก: งานที่ล็อกย้าย / แก้วันไม่ได้ และงานที่ล็อกอื่นต้องอยู่ตำแหน่งเดิม = GANTT_LOCKED
  //   ไม่มีอะไรเปลี่ยน (เลื่อนเลขอย่างเดียวไม่นับ) = GANTT_NO_CHANGE · เหตุผล 3–500 ตัวอักษร
  //   กำหนดจำนวนวันเอง (20270221010000): patch days = จำนวนเต็ม 1–120 หรือ null (ล้าง) · อื่น ๆ = GANTT_INVALID · ผู้จัดการแผนกแก้จำนวนวันของงานที่ล็อก = GANTT_LOCKED
  //     แถวแผนเก็บเป็น manualDays · app_gantt_plan ส่ง manualDays ต่องาน + manualDays: true (ธงว่าฐานข้อมูลรับแล้ว)
  // ?ganttdemo=1: แผนสาธิตครั้งเดียว (คิว GR จัดไว้แล้ว · งานด่วน · งานที่ฝ่ายวางแผนล็อก · เริ่มได้ไม่ก่อน · ประวัติสองสามแถว) และนาทีต่อ kg สมมติของสูตรยางที่ยังไม่มีเวลามาตรฐาน
  const GANTT_KEY = sandbox ? "mnp-harness-gantt" : "mnp-harness-gantt-real";
  const GANTT_DEPTS = ["RB", "GR", "PT", "BG", "PK"];
  const GANTT_FIELDS = ["startNotBefore", "urgent", "locked", "machineGroup", "days"]; // machineGroup = เฟส 3 (กลุ่มเครื่องของงาน · แถวแผนเก็บเป็น machineGroupId) · days = จำนวนวันทำงานที่กำหนดเอง (แถวแผนเก็บเป็น manualDays)
  const ganttDaysOk = (value) => value === null || (Number.isInteger(value) && value >= 1 && value <= 120);
  // นาทีต่อ kg สมมติของชุดสาธิต (เฉพาะสูตรที่คำนวณจากเวลามาตรฐานไม่ได้ · DM03 เว้นไว้ให้เห็นงาน RB ที่ใช้ค่าตั้งต้น)
  const GANTT_DEMO_RATES = { DM01: 2.4 };
  let ganttStore = null;
  function ganttPersist() {
    try { storage?.setItem?.(GANTT_KEY, JSON.stringify(ganttStore)); } catch { warnOnce("gantt-storage", "[pilot harness] เก็บแผนผลิตลง storage ไม่ได้ ข้อมูลอยู่ในหน่วยความจำของหน้านี้เท่านั้น"); }
  }
  // เริ่มแล้วของแผนผลิต (private.gantt_job_started): เหมือน bomJobStarted แต่รายงานพักงาน (kind "hold") อย่างเดียวไม่นับ (คำตัดสิน 2026-12-01) · bomJobStarted ที่ส่วนอื่นใช้ไม่เปลี่ยน
  const ganttStarted = (job) => job.status !== "queued" || Number(job.qtyDone) > 0 || Number(job.qtyReject) > 0 || (Array.isArray(job.reports) && job.reports.some((report) => report?.kind !== "hold"))
    || (Boolean(job.externalRef) && (!bomRfWoOf(job) || RF_WO_STARTED.includes(bomRfWoOf(job).status)));
  // งานที่ยังไม่เริ่มของแผนก (ชุดที่ p_order ต้องเท่ากันพอดี)
  const ganttPending = (master, dept) => {
    const live = new Set(master.orders.filter((order) => ["released", "in_progress"].includes(order.status)).map((order) => order.id));
    return master.jobs.filter((job) => job.dept === dept && live.has(job.orderId) && !["cancelled", "done", "hold"].includes(job.status) && !ganttStarted(job));
  };
  // คิวที่รอทำตามลำดับที่ใช้จริง (private.gantt_queue): งานด่วนก่อน · ในแต่ละกลุ่ม งานที่มีลำดับ (rank แล้วคีย์ตั้งต้น) รวมกับงานที่ไม่มีลำดับ (คีย์ตั้งต้น)
  //   หยิบงานที่ไม่มีลำดับเมื่อคีย์ตั้งต้นน้อยกว่าของงานที่มีลำดับตัวถัดไปเท่านั้น · คีย์ตั้งต้น = whDue ของใบ → orderedAt → เลขใบ → createdAt ของงาน (ms) → id (น้อยก่อน ไม่มี = ท้าย · ข้อความเทียบรหัสอักขระ)
  const ganttMs = (value) => { const ms = typeof value === "number" ? value : Date.parse(String(value ?? "")); return Number.isFinite(ms) ? ms : null; };
  const ganttNullsLast = (a, b) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);
  const ganttText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ganttPlanOf = (plans, id) => plans?.[id] ?? { rank: null, startNotBefore: null, urgent: false, locked: false, machineGroupId: null, manualDays: null };
  function ganttQueue(master, dept, plans) {
    const orderOf = new Map(master.orders.map((order) => [order.id, order]));
    const keyOf = (job) => { const order = orderOf.get(job.orderId) ?? {}; return [ganttMs(order.whDue), ganttMs(order.orderedAt), String(order.id ?? ""), ganttMs(job.createdAt), String(job.id)]; };
    const compare = (a, b) => {
      const x = keyOf(a);
      const y = keyOf(b);
      return ganttNullsLast(x[0], y[0]) || ganttNullsLast(x[1], y[1]) || ganttText(x[2], y[2]) || ganttNullsLast(x[3], y[3]) || ganttText(x[4], y[4]);
    };
    const rankOf = (job) => (Number.isInteger(ganttPlanOf(plans, job.id).rank) ? ganttPlanOf(plans, job.id).rank : null);
    const pending = ganttPending(master, dept).sort(compare);
    const out = [];
    for (const urgent of [true, false]) {
      const group = pending.filter((job) => (ganttPlanOf(plans, job.id).urgent === true) === urgent);
      const ranked = group.filter((job) => rankOf(job) !== null).sort((a, b) => rankOf(a) - rankOf(b) || compare(a, b));
      const loose = group.filter((job) => rankOf(job) === null);
      let i = 0;
      let j = 0;
      while (i < ranked.length || j < loose.length) {
        if (j >= loose.length) out.push(ranked[i++]);
        else if (i >= ranked.length || compare(loose[j], ranked[i]) < 0) out.push(loose[j++]);
        else out.push(ranked[i++]);
      }
    }
    return out;
  }
  const ganttIsHead = (actor, dept) => actor.dept === dept && ["department_manager", "assistant_department_manager"].includes(actor.role);
  // เฟส 3.1 (private.gantt_machine_writer): ผู้แก้กลุ่มเครื่อง ค่าตั้งต้นของชิ้น OT และกลุ่มเครื่องของงาน = หัวหน้าแผนกนั้น หรือ factory_manager / assistant_factory_manager / admin
  //   + general_manager ตั้งแต่เฟส 4 M1 (20270127010000) · ฝ่ายวางแผน (แผนก PP) ไม่ใช่ (ยังจัดคิว ตั้งด่วน ล็อกได้)
  const GANTT_MACHINE_ROLES = ["factory_manager", "assistant_factory_manager", "general_manager", "admin"];
  const ganttMachineWriter = (actor, dept) => GANTT_DEPTS.includes(dept) && (ganttIsHead(actor, dept) || GANTT_MACHINE_ROLES.includes(actor.role));
  // สิทธิ์ของ app_gantt_plan: pp / depts = จัดคิว · machineDepts = แผนกที่เปลี่ยนกลุ่มเครื่องของงานได้ · baseline (เฟส 4 M2) = เก็บแผนตั้งต้นได้ (= pp)
  const ganttRights = (actor) => {
    const pp = bomCanPlanOrders(actor);
    return { pp, depts: pp ? [...GANTT_DEPTS] : GANTT_DEPTS.filter((dept) => ganttIsHead(actor, dept)), machineDepts: GANTT_DEPTS.filter((dept) => ganttMachineWriter(actor, dept)), baseline: pp };
  };
  // สิทธิ์ของ app_gantt_capacity: depts = แผนกที่ตั้งค่ากลุ่มเครื่องได้ · all = ทุกแผนก · pp = สิทธิ์จัดคิว (บอกไว้เฉย ๆ)
  const ganttCapacityRights = (actor) => {
    const depts = GANTT_DEPTS.filter((dept) => ganttMachineWriter(actor, dept));
    return { pp: bomCanPlanOrders(actor), all: depts.length === GANTT_DEPTS.length, depts };
  };
  const ganttDayOk = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && costBangkokDay(Date.parse(value) + 7 * 3600000) === value
    && value >= costBangkokDay(now() - 365 * DAY) && value <= costBangkokDay(now() + 730 * DAY);
  function ganttLoad() {
    if (!ganttStore) {
      try { ganttStore = JSON.parse(storage?.getItem?.(GANTT_KEY) ?? "null"); } catch { ganttStore = null; }
      if (!ganttStore || typeof ganttStore.plans !== "object" || !ganttStore.plans || !Array.isArray(ganttStore.changes)) ganttStore = { plans: {}, versions: {}, changes: [] };
      if (!ganttStore.versions || typeof ganttStore.versions !== "object") ganttStore.versions = {};
      // เฟส 3: กลุ่มเครื่อง · ค่าตั้งต้นของชิ้น · OT (ชุดเก่าใน storage ไม่มี = ว่าง)
      for (const list of ["groups", "items", "overtime"]) if (!Array.isArray(ganttStore[list])) ganttStore[list] = [];
      // เฟส 4 M2: แผนตั้งต้นต่องาน (bom_plan_baselines) · ชุดเก่าไม่มี = ว่าง
      if (!ganttStore.baselines || typeof ganttStore.baselines !== "object" || Array.isArray(ganttStore.baselines)) ganttStore.baselines = {};
    }
    if (ganttDemo && !ganttStore.seeded) ganttDemoSeed();
    if (ganttDemo && ganttStore.seeded && !ganttStore.capSeeded) ganttCapacitySeed();
    if (ganttDemo && ganttStore.seeded && !ganttStore.baseSeeded) ganttBaselineSeed();
    if (ganttDemo && ganttStore.seeded && !ganttStore.daysSeeded) ganttDaysSeed();
    return ganttStore;
  }
  // ชุดสาธิตกำหนดจำนวนวันเอง (ครั้งเดียว · หนึ่งการบันทึกตามกติกาของ app_gantt_save): หัวหน้าแปรรูปกำหนดงาน GR ท้ายคิวที่ไม่ด่วน ไม่ล็อก ไม่มีวันเริ่ม ให้ใช้ 3 วันทำงาน
  function ganttDaysSeed() {
    const master = bomLoad();
    const target = ganttQueue(master, "GR", ganttStore.plans).filter((job) => {
      const plan = ganttPlanOf(ganttStore.plans, job.id);
      return !plan.urgent && !plan.locked && !plan.startNotBefore;
    }).at(-1);
    ganttStore.daysSeeded = true;
    if (!target) { ganttPersist(); return; }
    ganttStore.plans[target.id] = { ...ganttPlanOf(ganttStore.plans, target.id), dept: "GR", manualDays: 3 };
    ganttStore.changes = [{ at: iso(startedAt - 0.1 * DAY), by: "วิไล หัวหน้าแปรรูป", dept: "GR", jobId: target.id, orderId: target.orderId, field: "days", from: null, to: "3", reason: "เครื่องเจียร์ตัวหนึ่งรอซ่อม งานนี้ใช้เวลานานกว่าที่คำนวณ (ข้อมูลสาธิต)" }, ...ganttStore.changes]
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    ganttStore.versions.GR = Number(ganttStore.versions.GR ?? 0) + 1;
    ganttPersist();
  }
  // แผนสาธิต (ครั้งเดียว · หลังชุดสาธิตของ BOM มีใบ DEMO-G แล้ว) = สามการบันทึกตามกติกาของ app_gantt_save:
  //   (1) ฝ่ายวางแผนล็อกงาน GR ของ DEMO-G02 (ทุกงานได้ลำดับตามคิวตั้งต้น) (2) ตั้งงาน GR ของ DEMO-G04 เป็นงานด่วน (ขึ้นหัวคิว) (3) หัวหน้าแปรรูปตั้งเริ่มได้ไม่ก่อนของงานแรกของ DEMO-G06 อีก 6 วัน
  function ganttDemoSeed() {
    const master = bomLoad();
    if (!master.orders.some((order) => order.id === "DEMO-G01")) return;
    ganttStore.seeded = true;
    const gr = ganttQueue(master, "GR", {}); // คิวตั้งต้น (ยังไม่มีแผน)
    const find = (orderId) => gr.find((job) => job.orderId === orderId) ?? null;
    const urgent = find("DEMO-G04");
    const locked = find("DEMO-G02");
    const dated = find("DEMO-G06");
    const at = (days) => iso(startedAt - days * DAY);
    const planner = "สมศรี วางแผน";
    const head = "วิไล หัวหน้าแปรรูป";
    const row = (job, field, from, to, reason, when, by) => ({ at: when, by, dept: "GR", jobId: job.id, orderId: job.orderId, field, from, to, reason });
    // ลำดับที่เก็บตรงกับที่ฐานข้อมูลเขียนหลังการบันทึกที่ (2): งานด่วนขึ้นหัวคิว แล้วตามคิวตั้งต้น
    [...(urgent ? [urgent] : []), ...gr.filter((job) => job !== urgent)].forEach((job, index) => { ganttStore.plans[job.id] = { dept: "GR", rank: index + 1, startNotBefore: null, urgent: false, locked: false }; });
    const changes = [];
    let saves = 0;
    if (locked) { saves += 1; ganttStore.plans[locked.id].locked = true; changes.push(row(locked, "locked", "false", "true", "ลูกค้ายืนยันวันรับของแล้ว ห้ามเลื่อน (ข้อมูลสาธิต)", at(2), planner)); }
    if (urgent) {
      saves += 1;
      ganttStore.plans[urgent.id].urgent = true;
      const reason = "ลูกค้าขอเลื่อนรับของเร็วขึ้น (ข้อมูลสาธิต)";
      changes.push(row(urgent, "urgent", "false", "true", reason, at(1), planner));
      const from = gr.indexOf(urgent) + 1; // ลำดับที่รอทำเดิม → 1
      if (from !== 1) changes.push(row(urgent, "order", String(from), "1", reason, at(1), planner));
    }
    if (dated) {
      saves += 1;
      const date = costBangkokDay(startedAt + 6 * DAY);
      ganttStore.plans[dated.id].startNotBefore = date;
      changes.push(row(dated, "start_not_before", null, date, "รอผ้าตาข่ายเข้าคลังสัปดาห์หน้า (ข้อมูลสาธิต)", at(0.2), head));
    }
    ganttStore.changes = changes.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    ganttStore.versions.GR = saves;
    ganttPersist();
  }
  // เฟส 4 M1 (20270127010000): app_gantt_plan / app_gantt_capacity / app_gantt_rb_rates อ่านได้เมื่อเป็นผู้อ่าน BOM (private.bom_can_read) หรือฝ่ายขาย (private.bom_can_sell)
  //   ตรวจทั้งในโหมดทดสอบ (เหมือนฐานข้อมูล) · ฝ่ายขายอย่างเดียว = ไม่มีประวัติ (changes []) เหตุผลของ OT รายการเครื่อง และสิทธิ์แก้
  const ganttReadActor = () => {
    const actor = requireActor("BOM_FORBIDDEN");
    if (!bomCanRead(actor) && !bomCanSell(actor)) fail("BOM_FORBIDDEN");
    return actor;
  };
  // ผังสายการผลิต: แจ้งผู้รับผิดชอบ (app_gantt_notify_dept) ใบ × แผนกเดียวกันแจ้งซ้ำในวันเดียว = duplicate: true (ฐานข้อมูลจริงกันแจ้งซ้ำเอง · ที่นี่จำในหน่วยความจำ)
  const factoryNotified = new Set();
  const ganttPlanOut = (actor) => {
    const store = ganttLoad();
    const master = bomLoad();
    const exists = new Set(master.jobs.map((job) => job.id));
    const plans = Object.entries(store.plans).filter(([jobId]) => exists.has(jobId))
      .map(([jobId, row]) => ({ jobId, dept: row.dept, rank: Number.isInteger(row.rank) ? row.rank : null, startNotBefore: row.startNotBefore ?? null, urgent: row.urgent === true, locked: row.locked === true, machineGroupId: row.machineGroupId ?? null, manualDays: Number.isInteger(row.manualDays) ? row.manualDays : null }));
    const changes = [...store.changes].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 500).map((row) => ({ at: row.at, by: row.by, dept: row.dept, jobId: row.jobId, orderId: row.orderId, field: row.field, from: row.from, to: row.to, reason: row.reason, subject: row.subject ?? null }));
    const queues = Object.fromEntries(GANTT_DEPTS.map((dept) => [dept, ganttQueue(master, dept, store.plans).map((job) => job.id)]));
    const reader = bomCanRead(actor);
    // เฟส 4 M2: แผนตั้งต้น (เวลา ISO UTC เรียงตามรหัสงาน) · ฝ่ายขายอย่างเดียว = []
    const baselines = Object.entries(store.baselines).filter(([jobId]) => exists.has(jobId)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([jobId, row]) => ({ jobId, plannedStart: row.start, plannedFinish: row.finish, savedAt: row.savedAt }));
    return clone({ versions: Object.fromEntries(GANTT_DEPTS.map((dept) => [dept, Number(store.versions[dept] ?? 0)])), queues, plans, changes: reader ? changes : [], baselines: reader ? baselines : [], rights: reader ? ganttRights(actor) : { pp: false, depts: [], machineDepts: [], baseline: false }, manualDays: true });
  };
  // นาทีต่อ kg ต่อสูตรยางของ BOM (ไม่ส่งสูตร น้ำหนัก ราคา) · ใช้กฎต้นทุนของหน้า (MNP_COST_RULES) เลือก revision / เวลามาตรฐานแบบเดียวกับฐานข้อมูล · ไม่มีกฎ = ทุกสูตร no-recipe
  const ganttRates = () => {
    const cost = globalThis.MNP_COST_RULES;
    const at = now();
    const recipes = cost ? costRfData().recipes ?? [] : [];
    const standards = labourLoad().standards;
    const rates = [];
    const missing = [];
    for (const compound of bomLoad().compounds) {
      const recipeId = String(compound.recipeId ?? "").trim();
      if (!compound.code || !recipeId) continue;
      const recipe = cost ? cost.currentRevision(recipes, recipeId) : null;
      if (!recipe) { missing.push({ compound: compound.code, reason: "no-recipe" }); continue; }
      const batchKg = Number(cost.formulaCost(recipe, [], at).batchKg);
      const standard = cost.standardAt(standards, recipe.productCode, at);
      const minutes = standard ? Number(cost.standardMinutes(standard)) : 0;
      if (!(batchKg > 0)) missing.push({ compound: compound.code, reason: "no-weight" });
      else if (minutes > 0) rates.push({ compound: compound.code, minutesPerKg: Math.round((minutes / batchKg) * 10000) / 10000 });
      else if (ganttDemo && GANTT_DEMO_RATES[compound.code]) rates.push({ compound: compound.code, minutesPerKg: GANTT_DEMO_RATES[compound.code] });
      else missing.push({ compound: compound.code, reason: "no-standard" });
    }
    return { rates, missing };
  };
  function ganttSave({ p_dept, p_expected_version, p_order, p_job_id, p_patch, p_reason }) {
    const actor = requireActor("BOM_FORBIDDEN");
    // 1) แผนกและสิทธิ์
    if (!GANTT_DEPTS.includes(p_dept)) fail("GANTT_INVALID");
    const pp = bomCanPlanOrders(actor);
    if (!pp && !ganttIsHead(actor, p_dept)) fail("BOM_FORBIDDEN");
    // 2) เหตุผล
    const reason = typeof p_reason === "string" ? p_reason.trim() : "";
    if (reason.length < 3 || reason.length > 500) fail("GANTT_REASON_REQUIRED");
    // 3) เวอร์ชันของคิว
    const store = ganttLoad();
    const version = Number(store.versions[p_dept] ?? 0);
    if (!Number.isInteger(p_expected_version) || p_expected_version !== version) fail("GANTT_STALE");
    // 4) Q = คิวที่รอทำปัจจุบัน · p_order ต้องเป็นงานของ Q พอดี
    const master = bomLoad();
    const q = ganttQueue(master, p_dept, store.plans).map((job) => job.id);
    const order = p_order === null || p_order === undefined ? [] : p_order;
    if (!Array.isArray(order) || order.some((id) => typeof id !== "string") || new Set(order).size !== order.length || order.length !== q.length || q.some((id) => !order.includes(id))) fail("GANTT_STALE");
    // 5) รหัสงานบังคับ · รูปของ patch · ผู้จัดการแผนกตั้งด่วน / ล็อกไม่ได้
    const jobId = typeof p_job_id === "string" ? p_job_id.trim() : "";
    if (!jobId) fail("GANTT_INVALID");
    const patch = p_patch === null || p_patch === undefined ? {} : p_patch;
    if (typeof patch !== "object" || Array.isArray(patch)) fail("GANTT_INVALID");
    const keys = Object.keys(patch);
    if (!pp && (keys.includes("urgent") || keys.includes("locked"))) fail("BOM_FORBIDDEN");
    // เฟส 3.1: คีย์ machineGroup (แม้ค่าเท่าเดิม) = ผู้แก้กลุ่มเครื่องของแผนกนี้เท่านั้น
    if (keys.includes("machineGroup") && !ganttMachineWriter(actor, p_dept)) fail("BOM_FORBIDDEN");
    // 6) งานที่แก้ต้องอยู่ใน Q · ย้ายได้เฉพาะงานนี้
    const oldPos = q.indexOf(jobId);
    if (oldPos < 0) fail(master.jobs.some((job) => job.id === jobId && job.dept === p_dept) ? "GANTT_STARTED" : "GANTT_INVALID");
    const newPos = order.indexOf(jobId);
    const others = (list) => list.filter((id) => id !== jobId);
    const restOrder = others(order);
    if (others(q).some((id, index) => restOrder[index] !== id)) fail("GANTT_INVALID");
    // 7) ค่าใน patch · เปลี่ยนจริงเท่านั้นที่นับ (ลำดับเดียวกับประวัติของฐานข้อมูล: วันเริ่ม → ด่วน → ล็อก)
    const old = ganttPlanOf(store.plans, jobId);
    for (const key of keys) {
      if (!GANTT_FIELDS.includes(key)) fail("GANTT_INVALID");
      if (key === "startNotBefore" && patch[key] !== null && !ganttDayOk(patch[key])) fail("GANTT_INVALID");
      if ((key === "urgent" || key === "locked") && typeof patch[key] !== "boolean") fail("GANTT_INVALID");
      if (key === "machineGroup" && patch[key] !== null && (typeof patch[key] !== "string" || !patch[key])) fail("GANTT_INVALID");
      if (key === "days" && !ganttDaysOk(patch[key])) fail("GANTT_INVALID");
    }
    const oldValue = (key) => (key === "startNotBefore" ? old.startNotBefore ?? null : key === "machineGroup" ? old.machineGroupId ?? null : key === "days" ? (Number.isInteger(old.manualDays) ? old.manualDays : null) : old[key] === true);
    const changed = GANTT_FIELDS.filter((key) => keys.includes(key) && oldValue(key) !== patch[key]);
    // เฟส 3: กลุ่มเครื่องที่ตั้งใหม่ต้องเปิดใช้และเป็นของแผนกนี้ (ตรวจเมื่อค่าเปลี่ยน)
    if (changed.includes("machineGroup") && patch.machineGroup !== null && !store.groups.some((group) => group.id === patch.machineGroup && group.dept === p_dept && group.active)) fail("GANTT_INVALID");
    // 8) หลังแก้: งานด่วนทุกงานอยู่ก่อนงานไม่ด่วนทุกงาน
    const urgentOf = (id) => (id === jobId && changed.includes("urgent") ? patch.urgent : ganttPlanOf(store.plans, id).urgent === true);
    let seenNormal = false;
    for (const id of order) {
      if (!urgentOf(id)) seenNormal = true;
      else if (seenNormal) fail("GANTT_INVALID");
    }
    // 9) ผู้จัดการแผนก: งานที่ล็อกย้าย / แก้วันไม่ได้ (กลุ่มเครื่องเปลี่ยนได้ · เฟส 3.1) · งานที่ล็อกอื่นต้องอยู่ตำแหน่งเดิม
    if (!pp) {
      if (old.locked === true && (newPos !== oldPos || changed.includes("startNotBefore") || changed.includes("days"))) fail("GANTT_LOCKED");
      if (q.some((id, index) => id !== jobId && ganttPlanOf(store.plans, id).locked === true && order[index] !== id)) fail("GANTT_LOCKED");
    }
    // 10) ต้องมีการเปลี่ยนจริง (เลื่อนเลขของงานอื่นอย่างเดียวไม่นับ)
    if (newPos === oldPos && !changed.length) fail("GANTT_NO_CHANGE");
    // 11–12) ลำดับ 1..n ตาม p_order · ประวัติ: แถว "order" ของงานนี้ (ตำแหน่งใน Q → ตำแหน่งใน p_order) + หนึ่งแถวต่อค่าที่เปลี่ยน
    const job = master.jobs.find((row) => row.id === jobId);
    const when = stamp();
    const rows = [];
    const note = (field, from, to) => rows.push({ at: when, actor: actor.id, by: actor.name, dept: p_dept, jobId, orderId: job?.orderId ?? "", field, from, to, reason });
    const next = { ...store.plans };
    order.forEach((id, index) => { next[id] = { ...ganttPlanOf(store.plans, id), dept: p_dept, rank: index + 1 }; });
    if (newPos !== oldPos) note("order", String(oldPos + 1), String(newPos + 1));
    // ลำดับเดียวกับฐานข้อมูล: วันเริ่ม → ด่วน → ล็อก → กลุ่มเครื่อง (จาก / เป็น = ชื่อกลุ่ม ตัด 40 ตัวอักษร)
    const groupName = (id) => (id === null ? null : store.groups.find((group) => group.id === id)?.name.slice(0, 40) ?? null);
    for (const key of changed) {
      const before = oldValue(key);
      if (key === "machineGroup") {
        note("machine_group", groupName(before), groupName(patch[key]));
        next[jobId].machineGroupId = patch[key];
        continue;
      }
      if (key === "days") {
        note("days", before === null ? null : String(before), patch.days === null ? null : String(patch.days));
        next[jobId].manualDays = patch.days;
        continue;
      }
      note(key === "startNotBefore" ? "start_not_before" : key, before === null ? null : String(before), patch[key] === null ? null : String(patch[key]));
      next[jobId][key] = patch[key];
    }
    // 13) เวอร์ชัน + 1 · แถวของการบันทึกเดียวกันเรียงใหม่สุดก่อนแบบ seq desc ของฐานข้อมูล
    store.plans = next;
    store.changes = [...rows.reverse(), ...store.changes];
    store.versions[p_dept] = version + 1;
    // เฟส 4 M3: แจ้งหัวหน้าแผนกเมื่อย้ายคิว / ตั้งหรือยกเลิกงานด่วน (trigger bom_plan_changes_alert)
    ganttAlertOnChange(rows);
    ganttPersist();
    return { version: version + 1 };
  }

  // ---- งานค้างของแผนผลิต (20270220010000): app_gantt_settings / _settings_save / _rest_days_save / app_gantt_actuals / app_gantt_forecast_inputs ----
  // ผู้อ่าน (ทั้งห้า): ผู้อ่าน BOM หรือฝ่ายขาย (ganttReadActor) · ฝ่ายขายอย่างเดียว = history [] (ไม่มีชื่อและเหตุผล)
  //   ค่าตั้งต้นของแผน (private.gantt_settings_writer): แผนก PP · ผู้จัดการโรงงาน · admin (ไม่รวมผู้ช่วยผู้จัดการโรงงาน / ผู้จัดการทั่วไป)
  //   วันพักยางต่อชิ้น (private.gantt_rest_days_writer): หัวหน้าแผนก QA / RB (bom_gr_is_head) · แผนก PP · ผู้จัดการโรงงาน · ผู้ช่วยผู้จัดการโรงงาน · admin (ไม่รวมผู้จัดการทั่วไป)
  //   ผู้แก้ต้องเป็นผู้อ่าน BOM ด้วย
  // ลำดับการตรวจเท่ากับฐานข้อมูล: ค่าตั้งต้น = สิทธิ์ (BOM_FORBIDDEN) → ค่า (GANTT_INVALID) → เหตุผล 3–500 (GANTT_REASON_REQUIRED) → เท่าค่าที่ใช้อยู่ทั้งชุด (GANTT_NO_CHANGE)
  //   วันพักยาง = สิทธิ์ → รหัส 1–60 / วัน 0–30 (GANTT_INVALID) → เหตุผล → ชิ้นไม่พบ / ไม่ใช่ชนิด RB (GANTT_INVALID) → เท่าเดิม รวมลบค่าที่ไม่ได้ตั้ง (GANTT_NO_CHANGE) · คืนรูปเดียวกับ app_gantt_settings()
  // ?ganttdemo=1: ชุดสาธิตครั้งเดียว (seeded) = วันพักยางของเส้นยาง RB ของ DEMO-G01 3 วัน (หัวหน้า RB) · ฝ่ายวางแผนแก้ SR เป็นครึ่งวัน
  //   + เวลาจริงสาธิตของงาน RB ของ DEMO-G01 (ล็อตแรกใน RubberFlow 1.5 วันก่อน · ล็อตแท่งผ่าน 1 ล็อต + ล็อตที่กักแล้วหัวหน้า QA รับ 1 ล็อต)
  //   เวลาจริงอื่นมาจากข้อมูลของ mock เอง (bomLoad().rodLots ของใบ · rfLoad().lots ที่ไม่ยกเลิกของ WO ที่ผูกงานและไม่ยกเลิก) · ล็อตสาธิตเก็บรายล็อตไว้ในเครื่อง
  //   แต่ app_gantt_actuals ส่งแค่ผลรวมต่องาน (ganttRodOut) เหมือนฐานข้อมูล
  const GANTT_LEFT_KEY = sandbox ? "mnp-harness-gantt-left" : "mnp-harness-gantt-left-real";
  const GANTT_FIXED = { ST: 1, SR: 1, QA: 1, WH: 1 };
  const GANTT_FALLBACK = { RB: 4, GR: 2, PT: 2, BG: 2, PK: 2 };
  let ganttLeft = null;
  const ganttLeftPersist = () => { try { storage?.setItem?.(GANTT_LEFT_KEY, JSON.stringify(ganttLeft)); } catch { warnOnce("gantt-left-storage", "[pilot harness] เก็บค่าตั้งต้นของแผนผลิตลง storage ไม่ได้ ข้อมูลอยู่แค่ในหน่วยความจำ"); } };
  function ganttLeftLoad() {
    if (!ganttLeft) {
      try { ganttLeft = JSON.parse(storage?.getItem?.(GANTT_LEFT_KEY) ?? "null"); } catch { ganttLeft = null; }
      if (!ganttLeft || typeof ganttLeft !== "object") ganttLeft = {};
      if (!ganttLeft.restDays || typeof ganttLeft.restDays !== "object") ganttLeft.restDays = {};
      if (!Array.isArray(ganttLeft.history)) ganttLeft.history = [];
      if (!ganttLeft.demo || typeof ganttLeft.demo !== "object") ganttLeft.demo = { rbLotStarts: {}, rodLots: [] };
    }
    if (ganttDemo && !ganttLeft.seeded) ganttLeftSeed();
    return ganttLeft;
  }
  function ganttLeftSeed() {
    const master = bomLoad();
    const rb = master.jobs.find((job) => job.orderId === "DEMO-G01" && job.dept === "RB");
    if (!rb) return;
    ganttLeft.seeded = true;
    const at = (days) => iso(startedAt - days * DAY);
    ganttLeft.restDays[rb.itemCode] = 3;
    ganttLeft.settings = { fixedDays: { ...GANTT_FIXED, SR: 0.5 }, fallbackDays: { ...GANTT_FALLBACK } };
    ganttLeft.history = [
      { at: at(0.3), actorName: "สมศรี วางแผน", kind: "settings", itemCode: null, oldValue: { fixedDays: { ...GANTT_FIXED }, fallbackDays: { ...GANTT_FALLBACK } }, newValue: clone(ganttLeft.settings), reason: "SR รับและวัดเสร็จในครึ่งวัน (ข้อมูลสาธิต)" },
      { at: at(2), actorName: "หัวหน้า RB สาธิต", kind: "rest_days", itemCode: rb.itemCode, oldValue: null, newValue: 3, reason: "สูตรนี้คืนตัวเร็ว พัก 3 วันพอ (ข้อมูลสาธิต)" },
    ];
    ganttLeft.demo = {
      rbLotStarts: { [rb.id]: at(1.5) },
      rodLots: [
        { jobId: rb.id, orderId: rb.orderId, itemCode: rb.itemCode, receivedAt: at(0.6), qcResult: "pass", status: "stored", decision: null, decidedAt: null },
        { jobId: rb.id, orderId: rb.orderId, itemCode: rb.itemCode, receivedAt: at(0.5), qcResult: "fail", status: "stored", decision: "accept", decidedAt: at(0.2) },
      ],
    };
    ganttLeftPersist();
  }
  const ganttSettingsRight = (actor) => bomCanRead(actor) && (actor.dept === "PP" || ["factory_manager", "admin"].includes(actor.role));
  const ganttRestRight = (actor) => bomCanRead(actor) && (ganttIsHead(actor, "QA") || ganttIsHead(actor, "RB") || actor.dept === "PP" || ["factory_manager", "assistant_factory_manager", "admin"].includes(actor.role));
  const ganttSettingsNow = (store) => clone(store.settings ?? { fixedDays: GANTT_FIXED, fallbackDays: GANTT_FALLBACK });
  const ganttLeftOut = (actor) => {
    const store = ganttLeftLoad();
    const history = bomCanRead(actor) ? [...store.history].reverse().sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 100) : [];
    const current = ganttSettingsNow(store);
    return clone({
      fixedDays: current.fixedDays, fallbackDays: current.fallbackDays, restDays: store.restDays, defaultRestDays: 4, history,
      rights: { settings: ganttSettingsRight(actor), restDays: ganttRestRight(actor) },
    });
  };
  const ganttLeftReason = (value) => {
    const reason = typeof value === "string" ? value.trim() : "";
    if (reason.length < 3 || reason.length > 500) fail("GANTT_REASON_REQUIRED");
    return reason;
  };
  // ครบทุกคีย์ ไม่มีคีย์เกิน · ตัวเลข 0–30 ทีละครึ่งวัน (ข้อความตัวเลขไม่รับ เหมือน jsonb number) · ไม่ผ่าน = null
  const ganttLeftDays = (value, keys) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const given = Object.keys(value);
    if (given.length !== keys.length || !keys.every((key) => given.includes(key))) return null;
    for (const key of keys) {
      const n = value[key];
      if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 30 || !Number.isInteger(n * 2)) return null;
    }
    return Object.fromEntries(keys.map((key) => [key, value[key]]));
  };
  function ganttSettingsSave({ p_fixed_days, p_fallback_days, p_reason }) {
    const actor = ganttReadActor();
    if (!ganttSettingsRight(actor)) fail("BOM_FORBIDDEN");
    const fixedDays = ganttLeftDays(p_fixed_days, Object.keys(GANTT_FIXED));
    const fallbackDays = ganttLeftDays(p_fallback_days, Object.keys(GANTT_FALLBACK));
    if (!fixedDays || !fallbackDays) fail("GANTT_INVALID");
    const reason = ganttLeftReason(p_reason);
    const store = ganttLeftLoad();
    const oldValue = ganttSettingsNow(store);
    const newValue = { fixedDays, fallbackDays };
    if (bomCanon(oldValue) === bomCanon(newValue)) fail("GANTT_NO_CHANGE");
    store.settings = clone(newValue);
    store.history.push({ at: iso(now()), actorName: actor.name, kind: "settings", itemCode: null, oldValue, newValue: clone(newValue), reason });
    ganttLeftPersist();
    return ganttLeftOut(actor);
  }
  function ganttRestDaysSave({ p_item_code, p_rest_days, p_reason }) {
    const actor = ganttReadActor();
    if (!ganttRestRight(actor)) fail("BOM_FORBIDDEN");
    const code = typeof p_item_code === "string" ? p_item_code.trim() : "";
    if (code.length < 1 || code.length > 60 || /[\u0000-\u001f\u007f]/.test(code)) fail("GANTT_INVALID");
    if (p_rest_days !== null && p_rest_days !== undefined && !(Number.isInteger(p_rest_days) && p_rest_days >= 0 && p_rest_days <= 30)) fail("GANTT_INVALID");
    const reason = ganttLeftReason(p_reason);
    if (!bomLoad().items.some((item) => item.code === code && item.kind === "RB")) fail("GANTT_INVALID"); // เฉพาะเส้นยาง (kind RB) ที่ผ่านการพักยาง
    const days = p_rest_days ?? null;
    const store = ganttLeftLoad();
    const before = Object.hasOwn(store.restDays, code) ? store.restDays[code] : null;
    if (before === days) fail("GANTT_NO_CHANGE");
    if (days === null) delete store.restDays[code]; else store.restDays[code] = days;
    store.history.push({ at: iso(now()), actorName: actor.name, kind: "rest_days", itemCode: code, oldValue: before, newValue: days, reason });
    ganttLeftPersist();
    return ganttLeftOut(actor);
  }
  // rbLotStarts = ล็อตแรกที่ไม่ยกเลิกของ WO ที่ผูกงานและไม่ยกเลิก (rf_orders.source_job_no)
  // rod = ผลรวมต่องานของล็อตแท่งของใบ (source order · ล็อตของงานในใบเดียวกัน · ไม่นับล็อตที่ยกเลิก) กติกาเดียวกับ app_gantt_actuals:
  //   srFirstAt / srLastAt = รับแรก / ล่าสุด · srPending = มีล็อต pending · ล็อตที่ยังใช้ได้ = รับแล้วและไม่ returned / scrapped
  //   ปล่อย = QA รับ (accept) → decidedAt · stored ผ่าน ไม่มีคำตัดสิน → receivedAt + วันพักยางของชิ้นของงาน (ไม่ตั้ง = 4) · อื่น ๆ = ยังปล่อยไม่ได้
  //   qaBlocked = มีล็อตที่ยังใช้ได้ที่ยังปล่อยไม่ได้ หรือรับแล้วแต่ไม่มีล็อตที่ยังใช้ได้ · qaReleaseAt = ปล่อยช้าสุดเมื่อไม่ blocked และมีล็อตที่ยังใช้ได้
  //   ไม่มีรายล็อต ผลวัด สถานะ คำตัดสิน หรือจำนวน
  const ganttRodOut = (store, master) => {
    const jobOf = new Map(master.jobs.map((job) => [job.id, job]));
    const rows = [
      ...master.rodLots.filter((lot) => lot.source === "order" && lot.jobNo).map((lot) => ({
        jobId: lot.jobNo, orderId: lot.orderId ?? null, status: lot.status, receivedAt: ganttMs(lot.receivedAt), pass: lot.qc?.result === "pass", decision: lot.decision ?? null, decidedAt: ganttMs(lot.decidedAt),
      })),
      ...store.demo.rodLots.map((lot) => ({
        jobId: lot.jobId, orderId: lot.orderId ?? null, status: lot.status, receivedAt: ganttMs(lot.receivedAt), pass: lot.qcResult === "pass", decision: lot.decision ?? null, decidedAt: ganttMs(lot.decidedAt),
      })),
    ];
    const byJob = new Map();
    for (const row of rows) {
      const job = jobOf.get(row.jobId);
      if (!job || (row.orderId !== null && job.orderId !== row.orderId) || row.status === "cancelled") continue;
      if (!byJob.has(job.id)) byJob.set(job.id, { job, lots: [] });
      byJob.get(job.id).lots.push(row);
    }
    const out = {};
    for (const [jobId, { job, lots }] of [...byJob].sort((a, b) => bomCmp(a[0], b[0]))) {
      const rest = Object.hasOwn(store.restDays, job.itemCode) ? store.restDays[job.itemCode] : 4;
      const received = lots.filter((lot) => lot.receivedAt !== null);
      const live = received.filter((lot) => lot.status !== "returned" && lot.status !== "scrapped");
      const releaseOf = (lot) => (lot.decision === "accept" && lot.decidedAt !== null ? lot.decidedAt
        : lot.decision === null && lot.status === "stored" && lot.pass ? lot.receivedAt + rest * DAY : null);
      const releases = live.map(releaseOf);
      const blocked = releases.some((ms) => ms === null) || (received.length > 0 && live.length === 0);
      const times = received.map((lot) => lot.receivedAt);
      out[jobId] = {
        srFirstAt: times.length ? iso(Math.min(...times)) : null, srLastAt: times.length ? iso(Math.max(...times)) : null,
        srPending: lots.some((lot) => lot.status === "pending"),
        qaReleaseAt: !blocked && live.length ? iso(Math.max(...releases)) : null, qaBlocked: blocked,
      };
    }
    return out;
  };
  const ganttActualsOut = () => {
    const store = ganttLeftLoad();
    const master = bomLoad();
    const rf = rfLoad();
    const jobs = new Set(master.jobs.map((job) => job.id));
    const rbLotStarts = {};
    for (const wo of rf.orders) {
      if (!wo?.sourceJobId || !jobs.has(wo.sourceJobId) || wo.status === "cancelled") continue;
      const first = rf.lots.filter((lot) => lot?.orderId === wo.id && !lot.cancelled).map((lot) => Number(lot.createdAt)).filter(Number.isFinite).sort((a, b) => a - b)[0];
      if (first !== undefined && (rbLotStarts[wo.sourceJobId] === undefined || iso(first) < rbLotStarts[wo.sourceJobId])) rbLotStarts[wo.sourceJobId] = iso(first);
    }
    for (const [jobId, at] of Object.entries(store.demo.rbLotStarts)) if (jobs.has(jobId) && (rbLotStarts[jobId] === undefined || at < rbLotStarts[jobId])) rbLotStarts[jobId] = at;
    return clone({ rbLotStarts, rod: ganttRodOut(store, master) });
  };
  // เฉพาะที่เครื่องคำนวณใช้ (เวลาเป็นมิลลิวินาที): ใบที่ปล่อยผลิต / กำลังผลิต / ปิดภายใน 60 วัน และงานของใบเหล่านั้น · ไม่มีสูตร kg น้ำหนัก ราคา รูป ชื่อพนักงาน ล็อต / สต็อก
  //   rbMinutes = นาทีมาตรฐานของทั้ง qtyPlanned (qtyPlanned × kg ต่อหน่วย × นาทีต่อ kg ของ ganttRates · ไม่มี = null) · linked = งานผูก WO แล้ว
  //   grConfig = แถวที่บันทึกไว้เท่านั้น · grRecords = หนึ่งแถวต่อ งาน × วันที่ × สถานะ (เวลาบันทึกแรก) · grHandovers = หนึ่งแถวต่อ งาน × สถานะ (เวลาส่งแรก)
  const ganttForecastOut = () => {
    const master = bomLoad();
    const cost = globalThis.MNP_COST_RULES;
    const rates = new Map(ganttRates().rates.map((row) => [row.compound, row.minutesPerKg]));
    const itemOf = (code) => master.items.find((item) => item.code === code) ?? null;
    const bomOf = (code) => master.boms.filter((bom) => bom.itemCode === code && bom.status === "approved").sort((a, b) => (Number(b.revision) || 0) - (Number(a.revision) || 0))[0] ?? null;
    const rbMinutes = (job) => {
      if (job.dept !== "RB" || !cost) return null;
      const item = itemOf(job.itemCode);
      if (!item) return null;
      const compound = cost.rbCompoundOf(item, bomOf(job.itemCode), itemOf);
      const perKg = rates.get(compound);
      const kg = cost.rbKgPerUnit(item, bomOf(job.itemCode));
      return perKg > 0 && kg > 0 ? Math.round(Number(job.qtyPlanned) * kg * perKg * 1e6) / 1e6 : null;
    };
    // ใบที่ปล่อย / กำลังผลิต + ใบที่ปิดภายใน 60 วัน (completedAt) · ใบที่ปิดนานกว่านั้นไม่ส่ง (พร้อมงาน ผลรายวัน การส่งงาน)
    const recent = now() - 60 * DAY;
    const orders = master.orders.filter((order) => ["released", "in_progress"].includes(order.status) || (order.status === "completed" && (ganttMs(order.completedAt) ?? -Infinity) >= recent));
    const live = new Set(orders.map((order) => order.id));
    const jobs = master.jobs.filter((job) => live.has(job.orderId));
    const jobIds = new Set(jobs.map((job) => job.id));
    const deptOf = (row) => row?.dept ?? (row?.key && row.key !== "gr" ? String(row.key).toUpperCase() : "GR");
    const firstBy = (rows, keyOf, timeOf) => {
      const out = new Map();
      for (const row of rows) {
        const key = keyOf(row);
        const at = ganttMs(timeOf(row));
        const prev = out.get(key);
        if (!prev || (at !== null && (prev.at === null || at < prev.at))) out.set(key, { row, at });
      }
      return [...out.values()];
    };
    return clone({
      orders: orders.map((order) => ({ id: order.id, status: order.status, whDue: ganttMs(order.whDue), orderedAt: ganttMs(order.orderedAt), completedAt: ganttMs(order.completedAt), customer: order.customer ?? "" })),
      jobs: jobs.map((job) => ({
        id: job.id, orderId: job.orderId, dept: job.dept, itemCode: job.itemCode, qtyPlanned: Number(job.qtyPlanned) || 0, qtyDone: Number(job.qtyDone) || 0, qtyReject: Number(job.qtyReject) || 0,
        status: job.status, doneAt: ganttMs(job.doneAt), dueAt: ganttMs(job.dueAt), createdAt: ganttMs(job.createdAt), linked: job.externalRef !== null && job.externalRef !== undefined,
        reports: (job.reports ?? []).filter((report) => report && typeof report === "object").map((report) => ({ at: report.at ?? null, kind: report.kind ?? null })), rbMinutes: rbMinutes(job),
      })),
      grConfig: (master.grConfig ?? []).map((row) => ({
        dept: deptOf(row),
        steps: (row.steps ?? []).filter((step) => step && typeof step === "object").map((step) => ({ code: step.code ?? null, name: step.name ?? null, kind: step.kind ?? null, seq: step.seq ?? null, active: step.active ?? null })),
        targets: (row.targets ?? []).filter((target) => target && typeof target === "object").map((target) => ({ itemCode: target.itemCode ?? null, stepCode: target.stepCode ?? null, perHour: target.perHour ?? null })),
      })),
      grPlans: (master.grPlans ?? []).filter((plan) => jobIds.has(plan.jobId)).map((plan) => ({ jobId: plan.jobId, steps: (plan.steps ?? []).filter((step) => step && typeof step === "object").map((step) => ({ code: step.code ?? null, qtyTarget: step.qtyTarget ?? null })) })),
      grRecords: firstBy((master.grRecords ?? []).filter((row) => jobIds.has(row.jobId)), (row) => `${row.jobId}|${row.workDate}|${row.status ?? ""}`, (row) => row.createdAt)
        .map(({ row, at }) => ({ jobId: row.jobId, workDate: row.workDate, createdAt: at, status: row.status ?? "" })),
      grHandovers: firstBy((master.grHandovers ?? []).filter((row) => jobIds.has(row.jobId)), (row) => `${row.jobId}|${row.status ?? ""}`, (row) => row.sentAt)
        .map(({ row, at }) => ({ jobId: row.jobId, sentAt: at, status: row.status ?? "" })),
    });
  };

  // ---- แผนผลิต เฟส 4 M2 (20270129010000): app_gantt_baseline_save + baselines ของ app_gantt_plan ----
  // ลำดับการตรวจเท่ากับฐานข้อมูล: สิทธิ์ (ผู้อ่าน BOM ที่จัดคิวได้ทุกแผนก) = BOM_FORBIDDEN → อาร์เรย์ 1–5000 แถว = GANTT_INVALID → เหตุผลที่ส่งมา 3–500 = GANTT_REASON_REQUIRED
  //   → ทีละแถว: รูป / รหัสซ้ำ / เวลา ISO / วันที่ไม่มีจริง / เสร็จก่อนเริ่ม / นอกช่วง 3 ปีก่อน – 5 ปีหลัง = GANTT_INVALID · งานไม่มี / ยกเลิก / ใบไม่ใช่ released, in_progress = GANTT_STALE
  //   · แผนกไม่มีคิว = GANTT_INVALID → มีแผนตั้งต้นแล้วแต่ไม่มีเหตุผล = GANTT_REASON_REQUIRED (ทั้งชุดไม่เขียน) → ครั้งแรก = ไม่มีประวัติ · เปลี่ยน = ประวัติ field baseline
  //   ("YYYY-MM-DD HH:MI/YYYY-MM-DD HH:MI" เวลากรุงเทพ) · เท่าเดิม = ข้าม → ไม่มีอะไรเขียน = GANTT_NO_CHANGE · คืน { saved, replaced }
  const GANTT_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
  const ganttIsoMs = (text) => {
    const match = GANTT_ISO_RE.exec(String(text));
    if (!match) return NaN;
    const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const day = new Date(Date.UTC(y, m - 1, d));
    return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d ? Date.parse(text) : NaN;
  };
  const ganttLocalText = (ms) => { const text = new Date(ms + 7 * 3600000).toISOString(); return `${text.slice(0, 10)} ${text.slice(11, 16)}`; };
  function ganttBaselineSave({ p_jobs, p_reason }) {
    const actor = requireActor("BOM_FORBIDDEN");
    if (!bomCanRead(actor) || !bomCanPlanOrders(actor)) fail("BOM_FORBIDDEN");
    if (!Array.isArray(p_jobs) || p_jobs.length < 1 || p_jobs.length > 5000) fail("GANTT_INVALID");
    const reason = String(p_reason ?? "").trim();
    if (reason && (reason.length < 3 || reason.length > 500)) fail("GANTT_REASON_REQUIRED");
    const master = bomLoad();
    const store = ganttLoad();
    const jobs = new Map(master.jobs.map((job) => [job.id, job]));
    const orders = new Map(master.orders.map((order) => [order.id, order]));
    const at = now();
    const rows = [];
    const seen = new Set();
    for (const item of p_jobs) {
      if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.jobId !== "string" || typeof item.plannedStart !== "string" || typeof item.plannedFinish !== "string") fail("GANTT_INVALID");
      const id = item.jobId.trim();
      if (!id || seen.has(id)) fail("GANTT_INVALID");
      seen.add(id);
      const start = ganttIsoMs(item.plannedStart);
      const finish = ganttIsoMs(item.plannedFinish);
      if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start || start < at - 3 * 365 * DAY || finish > at + 5 * 365 * DAY) fail("GANTT_INVALID");
      const job = jobs.get(id);
      const order = job ? orders.get(job.orderId) : null;
      if (!job || job.status === "cancelled" || !order || !["released", "in_progress"].includes(order.status)) fail("GANTT_STALE");
      if (!GANTT_DEPTS.includes(job.dept)) fail("GANTT_INVALID");
      rows.push({ job, start, finish });
    }
    if (!reason && rows.some((row) => store.baselines[row.job.id])) fail("GANTT_REASON_REQUIRED");
    const when = stamp();
    const changes = [];
    let saved = 0;
    let replaced = 0;
    for (const { job, start, finish } of rows) {
      const old = store.baselines[job.id];
      const next = { start: iso(start), finish: iso(finish), savedAt: when, by: actor.name };
      if (!old) { store.baselines[job.id] = next; saved += 1; continue; }
      if (Date.parse(old.start) === start && Date.parse(old.finish) === finish) continue;
      changes.push({ at: when, actor: actor.id, by: actor.name, dept: job.dept, jobId: job.id, orderId: job.orderId, field: "baseline",
        from: `${ganttLocalText(Date.parse(old.start))}/${ganttLocalText(Date.parse(old.finish))}`, to: `${ganttLocalText(start)}/${ganttLocalText(finish)}`, reason });
      store.baselines[job.id] = next;
      replaced += 1;
    }
    if (!saved && !replaced) fail("GANTT_NO_CHANGE");
    store.changes = [...changes.reverse(), ...store.changes];
    ganttPersist();
    return { saved, replaced };
  }
  // ชุดสาธิตแผนตั้งต้น (ครั้งเดียว · หลังชุดสาธิตของ BOM มีใบ DEMO-G แล้ว): งานของใบ DEMO-G สามใบแรกมีแผนตั้งต้น (วันสมมติ ไม่ใช่ผลของเครื่องคำนวณ
  //   หน้าจึงเห็นทั้ง "เสร็จช้ากว่า" และ "เร็วกว่า") · ใบอื่นยังไม่มี (ปุ่มเก็บแผนตั้งต้นของฝ่ายวางแผนมีจำนวน) · งานหนึ่งถูกเก็บทับหนึ่งครั้ง (ประวัติ field baseline)
  function ganttBaselineSeed() {
    const master = bomLoad();
    if (!master.orders.some((order) => order.id === "DEMO-G01")) return;
    ganttStore.baseSeeded = true;
    const open = new Set(master.orders.filter((order) => ["DEMO-G01", "DEMO-G02", "DEMO-G03"].includes(order.id) && ["released", "in_progress"].includes(order.status)).map((order) => order.id));
    const jobs = master.jobs.filter((job) => open.has(job.orderId) && GANTT_DEPTS.includes(job.dept) && job.status !== "cancelled" && job.status !== "done")
      .sort((a, b) => (a.orderId < b.orderId ? -1 : a.orderId > b.orderId ? 1 : GANTT_DEPTS.indexOf(a.dept) - GANTT_DEPTS.indexOf(b.dept)));
    const planner = "สมศรี วางแผน";
    const day0 = Date.parse(`${costBangkokDay(startedAt)}T08:00:00+07:00`);
    jobs.forEach((job, index) => {
      const start = day0 + (index % 4) * DAY - 2 * DAY;
      ganttStore.baselines[job.id] = { start: iso(start), finish: iso(start + DAY + 9 * 3600000), savedAt: iso(startedAt - 3 * DAY), by: planner };
    });
    const first = jobs[0];
    if (first) {
      const old = ganttStore.baselines[first.id];
      const start = Date.parse(old.start) + DAY;
      const finish = Date.parse(old.finish) + DAY;
      ganttStore.changes = [{ at: iso(startedAt - DAY), by: planner, dept: first.dept, jobId: first.id, orderId: first.orderId, field: "baseline",
        from: `${ganttLocalText(Date.parse(old.start))}/${ganttLocalText(Date.parse(old.finish))}`, to: `${ganttLocalText(start)}/${ganttLocalText(finish)}`, reason: "ลูกค้าเลื่อนวันรับของ ตกลงแผนใหม่แล้ว (ข้อมูลสาธิต)" }, ...ganttStore.changes]
        .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
      ganttStore.baselines[first.id] = { ...old, start: iso(start), finish: iso(finish), savedAt: iso(startedAt - DAY) };
    }
    ganttPersist();
  }

  // ---- แผนผลิต เฟส 4 M3 (20270130010000): app_gantt_alerts_sync / app_gantt_alerts + แจ้งเตือนย้ายคิว / งานด่วนของ ganttSave ----
  // ตรงกับฐานข้อมูล: ตรวจทั้งชุดก่อนเขียน (ลำดับ late → shortage → overload) · กุญแจใหม่ = แจ้งผู้รับ (เว้นแจ้งไปแล้วภายใน 12 ชม.) · ยังเป็นอยู่ = แก้เงียบ ๆ
  //   หายไปจากชนิดที่ส่งมา = ล้าง (วัตถุดิบไม่พอ: เฉพาะแหล่งที่ส่งมา) · ใบเลยกำหนดที่แจ้งไปแล้วและยังเปิดอยู่ = แจ้ง "กลับมาทันกำหนด"
  //   ผู้รับ: PP + ฝ่ายขาย (ใบเลยกำหนด) + หัวหน้า ST (วัตถุดิบไม่พอ) + หัวหน้าแผนกใน depts · ย้ายคิว / งานด่วน = หัวหน้าแผนกของงาน ยกเว้นผู้ที่กดเอง
  //   รายการแจ้งเตือนของบัญชีทดสอบ (bom_plan_alerts) มีในโหมดทดสอบเท่านั้น · นอกโหมดทดสอบเก็บสถานะแต่ไม่ส่งอะไร (bom_real_open() = false) และ alerts = []
  // สรุป 08:30 (pg_cron) ไม่มีในตัวจำลอง
  const GANTT_ALERT_DEPTS = ["ST", "RB", "GR", "PT", "BG", "PK"];
  const GANTT_ALERT_HOLD_MS = 12 * 3600000;
  const GANTT_ALERT_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
  const GANTT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ganttAlertStore = () => {
    const store = ganttLoad();
    if (!store.alertStates || typeof store.alertStates !== "object" || Array.isArray(store.alertStates)) store.alertStates = {};
    if (!Array.isArray(store.alerts)) store.alerts = [];
    return store;
  };
  // private.gantt_alert_people: บัญชีทดสอบ (โหมดทดสอบ) · pp = แผนก PP · sa = แผนก SA · head = หัวหน้าแผนก p_dept
  const ganttAlertPeople = (group, dept = null) => (sandbox ? personaRows() : []).filter((row) => {
    const person = { role: row.role?.code ?? "", dept: String(row.department?.code ?? "").toUpperCase() };
    return group === "pp" ? person.dept === "PP" : group === "sa" ? bomCanSell(person) : group === "head" ? ganttIsHead(person, dept) : false;
  }).map((row) => row.id);
  const ganttAlertRecipients = (state) => [...new Set([
    ...ganttAlertPeople("pp"),
    ...(state.kind === "late" ? ganttAlertPeople("sa") : []),
    ...(state.kind === "shortage" ? ganttAlertPeople("head", "ST") : []),
    ...state.depts.flatMap((dept) => ganttAlertPeople("head", dept)),
  ])];
  const ganttAlertDate = (ms) => { const [y, m, d] = costBangkokDay(ms).split("-"); return `${d}/${m}/${Number(y) + 543}`; };
  // private.gantt_alert_message
  function ganttAlertMessage(state, event) {
    const master = bomLoad();
    const depts = state.depts.join(", ");
    if (event === "late" || event === "on_time") {
      const order = master.orders.find((row) => row.id === state.subject);
      const due = order && Number.isFinite(Number(order.whDue)) && order.whDue !== null ? ganttAlertDate(Number(order.whDue)) : "—";
      if (event === "late") return [`ใบสั่งผลิต ${state.subject} จะเสร็จช้ากว่ากำหนดส่งคลัง`, `คาดว่าเสร็จช้ากว่ากำหนดส่งคลัง (${due}) ${state.detail.daysLate} วัน${depts ? ` · แผนกที่ทำให้ช้า: ${depts}` : ""}`];
      return [`ใบสั่งผลิต ${state.subject} กลับมาทันกำหนดส่งคลัง`, `แผนล่าสุดคาดว่าเสร็จทันกำหนดส่งคลัง (${due})`];
    }
    if (event === "shortage") {
      const [jobId] = state.subject.split("|");
      const job = master.jobs.find((row) => row.id === jobId);
      const start = Date.parse(state.detail.plannedStart);
      return [`วัตถุดิบไม่พอสำหรับงาน ${jobId} (${job?.dept ?? depts})`,
        `${state.source === "part" ? "ชิ้นส่วนซื้อ" : "สารเคมี"} ไม่พอ ${state.detail.codes} รายการ · ใบสั่งผลิต ${job?.orderId ?? "—"} · เริ่มตามแผน ${ganttAlertDate(start)} ${new Date(start + 7 * 3600000).toISOString().slice(11, 16)} น.`];
    }
    const group = ganttAlertStore().groups.find((row) => row.id === state.subject);
    const [y, m, d] = state.detail.week.split("-");
    return [`กลุ่มเครื่อง ${group?.name ?? "—"} (${group?.dept ?? depts}) ภาระเกินกำลัง`,
      `ภาระสูงสุด ${state.detail.pct}% ในสัปดาห์ที่เริ่ม ${d}/${m}/${Number(y) + 543} · เกิน 100% ${state.detail.weeks} จาก 4 สัปดาห์ข้างหน้า`];
  }
  // ลิงก์ต่อผู้รับ (M3.1 · 20270131010000): ฝ่ายขาย = '/sa/order/<เลขใบ>' เมื่อมีเลขใบ ไม่เช่นนั้น '/sa/orders' · คนอื่น = '/pp/gantt'
  const ganttAlertIsSales = (id) => {
    const row = personaRows().find((person) => person.id === id);
    return Boolean(row) && bomCanSell({ role: row.role?.code ?? "", dept: String(row.department?.code ?? "").toUpperCase() });
  };
  const ganttAlertUrl = (id, orderPi) => {
    if (!ganttAlertIsSales(id)) return "/pp/gantt";
    const pi = String(orderPi ?? "").trim();
    return pi && pi.length <= 200 ? `/sa/order/${pi}` : "/sa/orders";
  };
  // private.gantt_alert_send (โหมดทดสอบเท่านั้น · นอกโหมดทดสอบ = 0) · at = p_at (ไม่ให้ = ตอนนี้) · orderPi = p_order_pi (ใบเลยกำหนด / กลับมาทันกำหนด)
  function ganttAlertSend(recipients, kind, title, body, exclude = null, at = null, orderPi = null) {
    if (!sandbox) return 0;
    const store = ganttAlertStore();
    const text = String(title ?? "").trim().slice(0, 200);
    if (!text) return 0;
    let sent = 0;
    for (const id of new Set(recipients)) {
      if (!id || id === exclude) continue;
      store.alerts.push({ at: at ?? stamp(), recipient: id, kind, title: text, body: String(body ?? "").trim().slice(0, 1500) || text, url: ganttAlertUrl(id, orderPi) });
      sent += 1;
    }
    if (store.alerts.length > 2000) store.alerts = store.alerts.slice(-2000);
    return sent;
  }
  // private.gantt_alert_feed: ของผู้เรียก ใหม่สุดก่อน 30 รายการ (เรียงตามเวลา · แถวก่อน M3.1 ไม่มีลิงก์ = null)
  const ganttAlertFeed = (actor) => (sandbox ? ganttAlertStore().alerts.filter((row) => row.recipient === actor.id)
    .map((row, index) => ({ row, index })).sort((a, b) => (a.row.at < b.row.at ? 1 : a.row.at > b.row.at ? -1 : b.index - a.index)).slice(0, 30)
    .map(({ row }) => ({ at: row.at, kind: row.kind, title: row.title, body: row.body, url: row.url ?? null })) : []);
  // public.app_gantt_notify_dept(p_order, p_dept) (20270302010000 · ผังสายการผลิตของโรงงาน): ผู้ดูผัง (admin / ผู้จัดการทั่วไป / ผู้จัดการโรงงาน / ผู้ช่วย · แผนก PP · หัวหน้าแผนกใดก็ได้ · แผนก SA / EX)
  //   แจ้งหัวหน้าแผนกที่เลือก + แผนก PP (ไม่ส่งถึงผู้กดเอง) ผ่านรายการแจ้งเตือนทดสอบเดียวกับแผนผลิต (kind factory_notify) · ใบ × แผนก × วัน (เวลาไทย) ซ้ำ = duplicate ไม่เขียนแถวใหม่
  const FACTORY_NOTIFY_DEPTS = ["ST", "RB", "SR", "QA", "GR", "PT", "BG", "PK", "WH"];
  function factoryNotify({ p_order, p_dept }) {
    const actor = requireActor("BOM_FORBIDDEN");
    if (!bomCanRead(actor) && !bomCanSell(actor)) fail("BOM_FORBIDDEN");
    const viewer = ["admin", "general_manager", "factory_manager", "assistant_factory_manager", "department_manager", "assistant_department_manager"].includes(actor.role) || ["PP", "SA", "EX"].includes(actor.dept);
    if (!viewer) fail("BOM_FORBIDDEN");
    const pi = String(p_order ?? "").trim().toUpperCase();
    if (typeof p_dept !== "string" || !FACTORY_NOTIFY_DEPTS.includes(p_dept) || !pi || pi.length > 40) fail("BOM_INVALID_PAYLOAD");
    const order = bomLoad().orders.find((row) => String(row.id).toUpperCase() === pi) ?? fail("BOM_NOT_FOUND");
    const store = ganttAlertStore();
    store.factoryNotifies ??= [];
    const day = bomGrDay(now());
    if (store.factoryNotifies.some((row) => row.order === order.id && row.dept === p_dept && row.day === day)) return { ok: true, duplicate: true };
    store.factoryNotifies.push({ order: order.id, dept: p_dept, day, by: actor.id });
    ganttAlertSend([...ganttAlertPeople("head", p_dept), ...ganttAlertPeople("pp")], "factory_notify", `ขอให้ติดตามงานแผนก ${p_dept} ของใบสั่งผลิต ${order.id}`,
      `${actor.name || "ผู้ใช้"} ขอให้ผู้รับผิดชอบแผนก ${p_dept} ตรวจงานของใบสั่งผลิต ${order.id}`, actor.id, null, order.id);
    ganttPersist();
    return { ok: true, duplicate: false };
  }
  // ?ganttdemo=1 (M3.1): ฝ่ายขายเปิดหน้าของตัวเองก่อนที่ใครเปิดแผนผลิต (ยังไม่มีสถานะแจ้งเตือนเลย) = ตัวอย่างครั้งเดียวต่อชุดข้อมูล
  //   ใบ DEMO-SA-03 (กำหนดส่งคลังอีก 3 วัน คาดว่าเสร็จหลังกำหนด) เลยกำหนด แจ้งเมื่อ 26 ชม.ก่อน (ฝ่ายวางแผน + ฝ่ายขาย ตามกติกา) + สรุป 08:30 ล่าสุดของฝ่ายขาย
  //   ข้อความจากตัวช่วยเดียวกับการแจ้งจริง · จำนวนวันเป็นตัวเลขสาธิต (หน้าแผนผลิตปรับสถานะเป็นค่าที่คำนวณได้เงียบ ๆ เมื่อเปิด) · มีสถานะแล้ว = ไม่ใส่
  function ganttAlertDemoSeed(actor) {
    if (!ganttDemo || !sandbox || !bomCanSell(actor)) return;
    const store = ganttAlertStore();
    if (store.alertDemoSeeded || Object.keys(store.alertStates).length) return;
    const order = bomLoad().orders.find((row) => row.id === "DEMO-SA-03" && ["released", "in_progress"].includes(row.status));
    if (!order) return;
    store.alertDemoSeeded = true;
    const at = now();
    const sentAt = iso(at - 26 * 3600000);
    const state = { kind: "late", subject: order.id, source: null, depts: [], detail: { daysLate: 2 }, active: true, notified: true, since: sentAt, lastNotifiedAt: sentAt };
    store.alertStates[`late|${order.id}`] = state;
    const [title, body] = ganttAlertMessage(state, "late");
    ganttAlertSend(ganttAlertRecipients(state), "late", title, body, null, sentAt, order.id);
    // สรุป 08:30 ล่าสุด (เวลาไทย · ไม่มีวันอาทิตย์) ของฝ่ายขาย = ใบเลยกำหนดเท่านั้น (ข้อความเดียวกับ private.gantt_alert_summary)
    let summaryAt = Date.parse(`${costBangkokDay(at)}T08:30:00+07:00`);
    if (summaryAt > at) summaryAt -= DAY;
    if (new Date(summaryAt + 7 * 3600000).getUTCDay() === 0) summaryAt -= DAY;
    ganttAlertSend(ganttAlertPeople("sa"), "summary", "สรุปแผนผลิตเช้านี้: ใบเลยกำหนด 1 ใบ", `• ใบ ${order.id} เลยกำหนดส่งคลัง ${state.detail.daysLate} วัน`, null, iso(summaryAt));
    ganttPersist();
  }
  const ganttAlertNumber = (value, min, max) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
  function ganttAlertsSync({ p_state }) {
    const actor = requireActor("BOM_FORBIDDEN");
    if (!bomCanRead(actor)) fail("BOM_FORBIDDEN");
    const state = p_state;
    if (!state || typeof state !== "object" || Array.isArray(state) || JSON.stringify(state).length > 1000000 || Object.keys(state).some((key) => !["late", "shortage", "overload"].includes(key))) fail("GANTT_INVALID");
    const master = bomLoad();
    const store = ganttAlertStore();
    const at = now();
    const kinds = [];
    let sources = [];
    const keys = new Set();
    const rows = [];
    const take = (key) => { if (keys.has(key)) fail("GANTT_INVALID"); keys.add(key); };
    const open = (order) => order && ["released", "in_progress"].includes(order.status);
    if (state.late !== undefined && state.late !== null) {
      if (!Array.isArray(state.late) || state.late.length > 2000) fail("GANTT_INVALID");
      kinds.push("late");
      for (const item of state.late) {
        if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.order !== "string" || typeof item.daysLate !== "number") fail("GANTT_INVALID");
        if (item.depts !== undefined && item.depts !== null && !Array.isArray(item.depts)) fail("GANTT_INVALID");
        const subject = item.order.trim();
        if (subject.length < 1 || subject.length > 40 || keys.has(`late|${subject}`) || !ganttAlertNumber(item.daysLate, 1, 3650)) fail("GANTT_INVALID");
        const depts = item.depts ?? [];
        if (depts.some((dept) => typeof dept !== "string") || depts.length > 6 || new Set(depts).size !== depts.length) fail("GANTT_INVALID");
        const order = master.orders.find((row) => row.id === subject);
        if (!open(order)) fail("GANTT_STALE");
        const allowed = new Set(master.jobs.filter((job) => job.orderId === subject && job.status !== "cancelled" && GANTT_ALERT_DEPTS.includes(job.dept)).map((job) => job.dept));
        if (depts.some((dept) => !allowed.has(dept))) fail("GANTT_INVALID");
        take(`late|${subject}`);
        rows.push({ kind: "late", subject, source: null, depts: [...depts], detail: { daysLate: item.daysLate } });
      }
    }
    if (state.shortage !== undefined && state.shortage !== null) {
      const part = state.shortage;
      if (typeof part !== "object" || Array.isArray(part) || !Array.isArray(part.sources) || !Array.isArray(part.items) || part.items.length > 5000
        || part.sources.length < 1 || part.sources.length > 2 || part.sources.some((source) => !["part", "chemical"].includes(source)) || new Set(part.sources).size !== part.sources.length) fail("GANTT_INVALID");
      sources = [...part.sources];
      kinds.push("shortage");
      for (const item of part.items) {
        if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.job !== "string" || typeof item.source !== "string" || typeof item.plannedStart !== "string" || typeof item.codes !== "number") fail("GANTT_INVALID");
        const subject = item.job.trim();
        if (!sources.includes(item.source) || subject.length < 1 || subject.length > 40 || keys.has(`shortage|${subject}|${item.source}`)
          || !ganttAlertNumber(item.codes, 1, 500) || !GANTT_ALERT_ISO.test(item.plannedStart)) fail("GANTT_INVALID");
        const start = Date.parse(item.plannedStart);
        if (!Number.isFinite(start) || start < at - 30 * DAY || start > at + 10 * DAY) fail("GANTT_INVALID");
        const job = master.jobs.find((row) => row.id === subject);
        if (!job || !open(master.orders.find((row) => row.id === job.orderId)) || job.status !== "queued") fail("GANTT_STALE");
        if (!GANTT_ALERT_DEPTS.includes(job.dept)) fail("GANTT_INVALID");
        take(`shortage|${subject}|${item.source}`);
        rows.push({ kind: "shortage", subject: `${subject}|${item.source}`, source: item.source, depts: [job.dept], detail: { plannedStart: iso(start), codes: item.codes } });
      }
    }
    if (state.overload !== undefined && state.overload !== null) {
      if (!Array.isArray(state.overload) || state.overload.length > 500) fail("GANTT_INVALID");
      kinds.push("overload");
      const today = costBangkokDay(at);
      const monday = Date.parse(`${today}T00:00:00Z`) - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) * DAY;
      for (const item of state.overload) {
        if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.week !== "string" || typeof item.pct !== "number" || typeof item.weeks !== "number") fail("GANTT_INVALID");
        const id = typeof item.group === "string" && GANTT_UUID.test(item.group) ? item.group.toLowerCase() : null;
        if (!id || keys.has(`overload|${id}`) || !/^\d{4}-\d{2}-\d{2}$/.test(item.week) || !(item.pct > 100 && item.pct <= 100000) || !ganttAlertNumber(item.weeks, 1, 4)) fail("GANTT_INVALID");
        const week = Date.parse(`${item.week}T00:00:00Z`);
        if (!Number.isFinite(week) || new Date(week).toISOString().slice(0, 10) !== item.week) fail("GANTT_INVALID");
        if (new Date(week).getUTCDay() !== 1 || week < monday || week > monday + 21 * DAY) fail("GANTT_INVALID");
        const group = store.groups.find((row) => String(row.id).toLowerCase() === id && row.active);
        if (!group) fail("GANTT_STALE");
        take(`overload|${id}`);
        rows.push({ kind: "overload", subject: id, source: null, depts: [group.dept], detail: { week: item.week, pct: Math.round(item.pct * 10) / 10, weeks: item.weeks } });
      }
    }
    // เขียน: สถานะต่อกุญแจ (ชนิด|ชื่อ)
    let notified = 0;
    let resolved = 0;
    for (const row of rows) {
      const key = `${row.kind}|${row.subject}`;
      const old = store.alertStates[key];
      if (old?.active) { store.alertStates[key] = { ...old, depts: row.depts, detail: row.detail }; continue; }
      const notify = !old || !old.lastNotifiedAt || Date.parse(old.lastNotifiedAt) < at - GANTT_ALERT_HOLD_MS;
      const next = { ...row, active: true, notified: notify, since: iso(at), lastNotifiedAt: notify ? iso(at) : old?.lastNotifiedAt ?? null };
      store.alertStates[key] = next;
      if (notify) { const [title, body] = ganttAlertMessage(next, next.kind); notified += ganttAlertSend(ganttAlertRecipients(next), next.kind, title, body, null, null, next.kind === "late" ? next.subject : null); }
    }
    for (const key of Object.keys(store.alertStates).sort()) {
      const old = store.alertStates[key];
      if (!old.active || !kinds.includes(old.kind) || (old.kind === "shortage" && !sources.includes(old.source)) || keys.has(key)) continue;
      store.alertStates[key] = { ...old, active: false, resolvedAt: iso(at) };
      resolved += 1;
      if (old.kind === "late" && old.notified && open(master.orders.find((order) => order.id === old.subject))) {
        const [title, body] = ganttAlertMessage(old, "on_time");
        notified += ganttAlertSend(ganttAlertRecipients(old), "on_time", title, body, null, null, old.subject);
        store.alertStates[key].lastNotifiedAt = iso(at); // เลยกำหนดอีกภายใน 12 ชม. = เงียบ
      }
    }
    ganttPersist();
    return clone({ notified, resolved, alerts: ganttAlertFeed(actor) });
  }
  // private.gantt_alert_on_change (หลัง app_gantt_save เขียนประวัติ): แถว order / urgent → หัวหน้าแผนกของงาน ยกเว้นผู้ที่กดเอง
  function ganttAlertOnChange(rows) {
    const clip = (text) => { const value = String(text ?? "").replace(/\s+/g, " ").trim(); return value.length > 120 ? `${value.slice(0, 119)}…` : value; };
    for (const row of rows) {
      if (row.field !== "order" && row.field !== "urgent") continue;
      const who = String(row.by ?? "").trim() || "ผู้วางแผน";
      let title;
      let body;
      if (row.field === "order") {
        title = `มีการย้ายคิวงาน ${row.jobId} (${row.dept})`;
        body = `${who} ย้ายจากลำดับที่ ${row.from ?? "—"} เป็นลำดับที่ ${row.to ?? "—"} ของงานที่รอทำ · ใบสั่งผลิต ${row.orderId || "—"}`;
      } else {
        title = `งาน ${row.jobId} (${row.dept}) ${row.to === "true" ? "ถูกตั้งเป็นงานด่วน" : "ถูกยกเลิกงานด่วน"}`;
        body = `โดย ${who} · ใบสั่งผลิต ${row.orderId || "—"}`;
      }
      if (clip(row.reason)) body += ` · เหตุผล: ${clip(row.reason)}`;
      ganttAlertSend(ganttAlertPeople("head", row.dept), row.field === "order" ? "queue" : "urgent", title, body, row.actor);
    }
  }

  // ---- แผนผลิต เฟส 3 (20270115010000): app_gantt_capacity / app_gantt_capacity_save + machineGroup ของ app_gantt_save ----
  // กลุ่มเครื่อง (bom_machine_groups) · ค่าตั้งต้นของชิ้น (bom_item_machine_groups) · OT (bom_group_overtime) เก็บใน storage เดียวกับแผน (mnp-harness-gantt)
  // ลำดับตรวจเท่ากับฐานข้อมูล: ไม่มีสิทธิ์แผนกใดเลย = BOM_FORBIDDEN → ชนิด / รูป / แผนก / กลุ่มที่อ้าง = GANTT_INVALID → สิทธิ์ของแผนกนั้น = BOM_FORBIDDEN
  //   → เหตุผล = GANTT_REASON_REQUIRED → ค่า = GANTT_INVALID → ไม่มีอะไรเปลี่ยน = GANTT_NO_CHANGE · คืน app_gantt_capacity() หลังบันทึก
  //   ต่างจากฐานข้อมูลที่หน้าเว็บมองไม่เห็น: รหัสกลุ่ม / เครื่องเป็นข้อความใดก็ได้ที่มีอยู่จริง (ฐานข้อมูลตรวจรูป uuid ก่อน = GANTT_INVALID เหมือนกัน)
  // เครื่องที่เลือกได้ = ทะเบียนเครื่องจักรของ mock (แผนก RB) + เครื่องสาธิตของ ?ganttdemo=1 (GR / RB / PK) · เฉพาะแผนกที่ผู้เรียกแก้ได้
  // ?ganttdemo=1: ชุดสาธิตครั้งเดียว (capSeeded) GR "เจียร์ออโต้ 1 แกน" 3 เครื่อง + "เจียร์บอล-ถ้วย" 2 เครื่อง · RB "ไลน์อบ Oven" + "ไลน์อบ HCM" เครื่องละ 1
  //   PK "ไลน์บรรจุ" 1 เครื่อง (โต๊ะที่สองยังไม่อยู่ในกลุ่ม) = คอขวดที่เกิน 100% ชัดใน 4 สัปดาห์ · ลองเลือกโต๊ะที่สองเข้ากลุ่มแล้วภาระลดครึ่งหนึ่ง
  //   ค่าตั้งต้นของชิ้นเกือบทุกชิ้นของใบ DEMO-G (ชิ้น GR หนึ่งชิ้นเว้นไว้ = แถว "ยังไม่ระบุกลุ่มเครื่อง") · OT หนึ่งแถว · ประวัติของการตั้งค่า
  const GANTT_KINDS = ["group", "item_group", "overtime"];
  const GANTT_DEMO_MACHINES = [
    ["m-gr-ag1", "GR-AG01", "เครื่องเจียร์ออโต้ 1 แกน #1", "GR"], ["m-gr-ag2", "GR-AG02", "เครื่องเจียร์ออโต้ 1 แกน #2", "GR"], ["m-gr-ag3", "GR-AG03", "เครื่องเจียร์ออโต้ 1 แกน #3", "GR"],
    ["m-gr-bc1", "GR-BC01", "เครื่องเจียร์บอล-ถ้วย #1", "GR"], ["m-gr-bc2", "GR-BC02", "เครื่องเจียร์บอล-ถ้วย #2", "GR"], ["m-gr-ct1", "GR-CT01", "เครื่องตัดชิ้นยาง", "GR"],
    ["m-rb-ov1", "RB-OV01", "เตาอบ Oven สาย 1", "RB"], ["m-pk-l1", "PK-L01", "โต๊ะบรรจุ 1", "PK"], ["m-pk-l2", "PK-L02", "โต๊ะบรรจุ 2", "PK"],
  ];
  const ganttUuid = () => globalThis.crypto?.randomUUID?.() ?? `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  // ทะเบียนเครื่องจักรที่เลือกเข้ากลุ่มได้ (public.machines: ใช้งานอยู่ ไม่ใช่ placeholder แผนกที่มีคิว)
  const ganttMachines = () => [
    ...db.machines.filter((row) => row.is_active && !row.is_placeholder).map((row) => ({ id: row.id, code: row.code, name: row.name, dept: departments.find((dep) => dep.id === row.department_id)?.code ?? "", sort: row.sort_order })),
    ...(ganttDemo ? GANTT_DEMO_MACHINES.map(([id, code, name, dept], index) => ({ id, code, name, dept, sort: 100 + index })) : []),
  ].filter((row) => GANTT_DEPTS.includes(row.dept));
  const ganttCodeCompare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ganttCapacityOut = (actor) => {
    const store = ganttLoad();
    const reader = bomCanRead(actor);
    const rights = reader ? ganttCapacityRights(actor) : { pp: false, all: false, depts: [] };
    const deptRank = (dept) => GANTT_DEPTS.indexOf(dept);
    const since = costBangkokDay(now() - 35 * DAY);
    const groups = [...store.groups].sort((a, b) => deptRank(a.dept) - deptRank(b.dept) || a.sort - b.sort || ganttCodeCompare(a.name, b.name) || ganttCodeCompare(a.id, b.id))
      .map((row) => ({ id: row.id, dept: row.dept, name: row.name, units: row.units, machineIds: [...row.machineIds], active: row.active, sort: row.sort }));
    const items = [...store.items].sort((a, b) => deptRank(a.dept) - deptRank(b.dept) || ganttCodeCompare(a.itemCode, b.itemCode)).map((row) => ({ dept: row.dept, itemCode: row.itemCode, groupId: row.groupId }));
    const overtime = store.overtime.filter((row) => row.date >= since).sort((a, b) => ganttCodeCompare(a.date, b.date) || ganttCodeCompare(a.groupId, b.groupId))
      .map((row) => ({ groupId: row.groupId, date: row.date, hours: row.hours, ...(reader ? { reason: row.reason } : {}) }));
    const machines = ganttMachines().filter((row) => rights.depts.includes(row.dept))
      .sort((a, b) => rights.depts.indexOf(a.dept) - rights.depts.indexOf(b.dept) || a.sort - b.sort || ganttCodeCompare(a.code, b.code))
      .map((row) => ({ id: row.id, code: row.code, name: row.name, dept: row.dept }));
    return clone({ groups, items, overtime, machines, rights });
  };
  const ganttControl = /[\u0000-\u001f\u007f]/;
  function ganttCapacitySave({ p_kind, p_payload, p_reason }) {
    const actor = requireActor("BOM_FORBIDDEN");
    // 1) ต้องแก้กลุ่มเครื่องได้อย่างน้อยหนึ่งแผนก (เฟส 3.1: ไม่ใช่ฝ่ายวางแผน)
    if (!GANTT_DEPTS.some((dept) => ganttMachineWriter(actor, dept))) fail("BOM_FORBIDDEN");
    const store = ganttLoad();
    // 2) ชนิด / รูปของ payload / แผนก / กลุ่มที่อ้าง
    const kind = typeof p_kind === "string" ? p_kind : "";
    const p = p_payload;
    if (!GANTT_KINDS.includes(kind) || !p || typeof p !== "object" || Array.isArray(p)) fail("GANTT_INVALID");
    const given = (value) => value !== null && value !== undefined;
    let dept = "";
    let group = null;
    if (kind === "group" && given(p.id)) {
      group = typeof p.id === "string" ? store.groups.find((row) => row.id === p.id) ?? null : null;
      if (!group) fail("GANTT_INVALID");
      dept = group.dept;
      if (given(p.dept) && p.dept !== dept) fail("GANTT_INVALID");
    } else if (kind === "group" || kind === "item_group") {
      if (typeof p.dept !== "string") fail("GANTT_INVALID");
      dept = p.dept;
    } else {
      group = typeof p.groupId === "string" ? store.groups.find((row) => row.id === p.groupId) ?? null : null;
      if (!group) fail("GANTT_INVALID");
      dept = group.dept;
    }
    if (!GANTT_DEPTS.includes(dept)) fail("GANTT_INVALID");
    // 3) สิทธิ์กลุ่มเครื่องของแผนกนั้น แล้วเหตุผล
    if (!ganttMachineWriter(actor, dept)) fail("BOM_FORBIDDEN");
    const reason = typeof p_reason === "string" ? p_reason.trim() : "";
    if (reason.length < 3 || reason.length > 500) fail("GANTT_REASON_REQUIRED");
    // 4) ค่าและการเขียน · ประวัติของแถวที่ไม่ใช่งาน: jobId / orderId = "" และมี subject
    const when = stamp();
    const note = (field, from, to, subject) => store.changes.unshift({ at: when, actor: actor.id, by: actor.name, dept, jobId: "", orderId: "", field, from, to, reason, subject });
    const groupLabel = (id) => (id === null ? null : store.groups.find((row) => row.id === id)?.name.slice(0, 40) ?? null);
    if (kind === "group") {
      if (typeof p.name !== "string") fail("GANTT_INVALID");
      const name = p.name.trim();
      if (name.length < 1 || name.length > 80 || ganttControl.test(name)) fail("GANTT_INVALID");
      let machineIds = [];
      if (given(p.machineIds)) {
        if (!Array.isArray(p.machineIds) || p.machineIds.length > 200 || p.machineIds.some((id) => typeof id !== "string" || !id)) fail("GANTT_INVALID");
        machineIds = [...p.machineIds].sort(ganttCodeCompare);
        if (new Set(machineIds).size !== machineIds.length) fail("GANTT_INVALID");
        const known = new Set(ganttMachines().filter((row) => row.dept === dept).map((row) => row.id));
        if (machineIds.some((id) => !known.has(id))) fail("GANTT_INVALID");
      }
      let units = machineIds.length;
      if (!units) {
        if (typeof p.units !== "number" || !Number.isInteger(p.units) || p.units < 1 || p.units > 200) fail("GANTT_INVALID");
        units = p.units;
      }
      let active = group ? group.active : true;
      if (given(p.active)) { if (typeof p.active !== "boolean") fail("GANTT_INVALID"); active = p.active; }
      let sort = group ? group.sort : Math.min(100000, Math.max(0, ...store.groups.filter((row) => row.dept === dept).map((row) => row.sort)) + 1);
      if (given(p.sort)) { if (typeof p.sort !== "number" || !Number.isInteger(p.sort) || p.sort < 0 || p.sort > 100000) fail("GANTT_INVALID"); sort = p.sort; }
      if (active && store.groups.some((row) => row.dept === dept && row.active && row.id !== group?.id && row.name.toLowerCase() === name.toLowerCase())) fail("GANTT_INVALID");
      const summary = (count, on) => (on ? `${count} เครื่อง` : "ปิดใช้");
      if (!group) {
        store.groups.push({ id: ganttUuid(), dept, name, units, machineIds, active, sort });
        note("group", null, summary(units, active), name);
      } else {
        if (group.name === name && group.units === units && group.active === active && group.sort === sort && [...group.machineIds].sort(ganttCodeCompare).join("\n") === machineIds.join("\n")) fail("GANTT_NO_CHANGE");
        const from = summary(group.units, group.active);
        const subject = group.name === name ? name : `${group.name.slice(0, 58)} → ${name.slice(0, 58)}`;
        Object.assign(group, { name, units, machineIds, active, sort });
        note("group", from, summary(units, active), subject);
      }
    } else if (kind === "item_group") {
      if (typeof p.itemCode !== "string") fail("GANTT_INVALID");
      const itemCode = p.itemCode.trim();
      if (itemCode.length < 1 || itemCode.length > 60 || ganttControl.test(itemCode)) fail("GANTT_INVALID");
      let groupId = null;
      if (given(p.groupId)) { if (typeof p.groupId !== "string" || !p.groupId) fail("GANTT_INVALID"); groupId = p.groupId; }
      const row = store.items.find((item) => item.dept === dept && item.itemCode === itemCode) ?? null;
      const old = row?.groupId ?? null;
      if (groupId === old) fail("GANTT_NO_CHANGE");
      if (groupId !== null && !store.groups.some((item) => item.id === groupId && item.dept === dept && item.active)) fail("GANTT_INVALID");
      if (groupId === null) store.items = store.items.filter((item) => item !== row);
      else if (row) row.groupId = groupId;
      else store.items.push({ dept, itemCode, groupId });
      note("item_group", groupLabel(old), groupLabel(groupId), itemCode);
    } else {
      const date = typeof p.date === "string" ? p.date : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || costBangkokDay(Date.parse(date) + 7 * 3600000) !== date) fail("GANTT_INVALID");
      if (date < costBangkokDay(now() - 7 * DAY) || date > costBangkokDay(now() + 366 * DAY)) fail("GANTT_INVALID");
      if (typeof p.hours !== "number" || !Number.isFinite(p.hours)) fail("GANTT_INVALID");
      const off = new Date(`${date}T00:00:00Z`).getUTCDay() === 0 || db.company_holidays.some((row) => row.holiday_date === date);
      if (p.hours < 0 || p.hours > (off ? 8 : 6) || !Number.isInteger(p.hours * 2)) fail("GANTT_INVALID");
      const row = store.overtime.find((item) => item.groupId === group.id && item.date === date) ?? null;
      const old = row ? row.hours : null;
      if (old === null && p.hours === 0) fail("GANTT_NO_CHANGE");
      if (old !== null && old === p.hours) fail("GANTT_NO_CHANGE");
      if (p.hours > 0 && !group.active) fail("GANTT_INVALID");
      if (p.hours === 0) store.overtime = store.overtime.filter((item) => item !== row);
      else if (row) Object.assign(row, { hours: p.hours, reason });
      else store.overtime.push({ groupId: group.id, date, hours: p.hours, reason });
      note("overtime", old === null ? null : String(old), p.hours === 0 ? null : String(p.hours), `${group.name.slice(0, 80)} · ${date}`);
    }
    ganttPersist();
    return ganttCapacityOut(actor);
  }
  // ชุดสาธิตกำลังการผลิต (ครั้งเดียว · หลังชุดสาธิตของ BOM มีใบ DEMO-G แล้ว) · ตรงกับสิ่งที่การบันทึกผ่าน app_gantt_capacity_save จะเขียน
  function ganttCapacitySeed() {
    const master = bomLoad();
    if (!master.orders.some((order) => order.id === "DEMO-G01")) return;
    ganttStore.capSeeded = true;
    const at = (days) => iso(startedAt - days * DAY);
    const planner = "สมศรี วางแผน";
    const changes = [];
    const note = (dept, field, from, to, subject, reason, when, by = planner) => changes.push({ at: when, by, dept, jobId: "", orderId: "", field, from, to, reason, subject });
    const group = (dept, name, machineIds, sort, when) => {
      const row = { id: ganttUuid(), dept, name, units: machineIds.length, machineIds: [...machineIds].sort(ganttCodeCompare), active: true, sort };
      ganttStore.groups.push(row);
      note(dept, "group", null, `${row.units} เครื่อง`, name, "ตั้งกลุ่มเครื่องตามเครื่องจริงในแผนก (ข้อมูลสาธิต)", when);
      return row;
    };
    const auto = group("GR", "เจียร์ออโต้ 1 แกน", ["m-gr-ag1", "m-gr-ag2", "m-gr-ag3"], 1, at(3));
    const ball = group("GR", "เจียร์บอล-ถ้วย", ["m-gr-bc1", "m-gr-bc2"], 2, at(3));
    const oven = group("RB", "ไลน์อบ Oven", ["m-rb-ov1"], 1, at(2.9));
    const hcm = group("RB", "ไลน์อบ HCM", ["m-hcm03"], 2, at(2.9));
    const pack = group("PK", "ไลน์บรรจุ", ["m-pk-l1"], 1, at(2.8));
    // ค่าตั้งต้นของชิ้นของใบ DEMO-G: ชิ้น GR ของฮูล่า (เจียร์บอล-ถ้วย) · ชิ้นอื่นของ GR (เจียร์ออโต้) ยกเว้นชิ้นหนึ่ง · RB สลับ Oven / HCM · PK ทุกชิ้นของทุกใบ (ไลน์บรรจุ)
    const demo = new Set(master.orders.filter((order) => order.id.startsWith("DEMO-G")).map((order) => order.id));
    const codes = (dept) => [...new Set(master.jobs.filter((job) => job.dept === dept && demo.has(job.orderId)).map((job) => String(job.itemCode)))].sort(ganttCodeCompare);
    const gr = codes("GR");
    const left = gr.includes("SE-TP01-OR01-75-3-30") ? "SE-TP01-OR01-75-3-30" : gr[gr.length - 1];
    for (const code of gr) if (code !== left) ganttStore.items.push({ dept: "GR", itemCode: code, groupId: code.startsWith("SE-HL") ? ball.id : auto.id });
    codes("RB").forEach((code, index) => ganttStore.items.push({ dept: "RB", itemCode: code, groupId: index % 2 ? hcm.id : oven.id }));
    for (const code of new Set(master.jobs.filter((job) => job.dept === "PK").map((job) => String(job.itemCode)))) ganttStore.items.push({ dept: "PK", itemCode: code, groupId: pack.id });
    const firstGr = ganttStore.items.find((row) => row.dept === "GR");
    if (firstGr) note("GR", "item_group", null, firstGr.groupId === ball.id ? ball.name : auto.name, firstGr.itemCode, "ชิ้นนี้ใช้เครื่องกลุ่มนี้เท่านั้น (ข้อมูลสาธิต)", at(2.5), "วิไล หัวหน้าแปรรูป");
    // OT: เจียร์บอล-ถ้วย วันทำงานถัดไป (จันทร์–เสาร์ ไม่ใช่วันหยุดบริษัท) 2 ชม.
    let day = startedAt + DAY;
    for (let guard = 0; guard < 14; guard += 1, day += DAY) {
      const key = costBangkokDay(day);
      if (new Date(`${key}T00:00:00Z`).getUTCDay() !== 0 && !db.company_holidays.some((row) => row.holiday_date === key)) break;
    }
    const date = costBangkokDay(day);
    const reason = "เร่งงานฮูล่าที่ใกล้กำหนดส่ง (ข้อมูลสาธิต)";
    ganttStore.overtime.push({ groupId: ball.id, date, hours: 2, reason });
    note("GR", "overtime", null, "2", `${ball.name} · ${date}`, reason, at(0.5), "วิไล หัวหน้าแปรรูป");
    ganttStore.changes = [...ganttStore.changes, ...changes].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    ganttPersist();
  }

  // ---- อบรมการทำงาน (20270128010000_training_submissions.sql): คำตอบฝึกตอบ NCR + ความเห็นของผู้ตรวจ ----
  // เก็บลง storage (คีย์เดียวทุกโหมด) เพื่อให้สลับผู้ใช้ด้วย ?real= แล้วเห็นข้อมูลเดียวกัน: ?real=rb = ผู้ฝึก RB · ?real=fm / gm = ผู้ตรวจ
  // ผู้ใช้จำลองทุก ?real= เป็นแถว e1 เดียวกัน ผู้ส่งจึงถูกแยกด้วย "e1:<real>" (ฐานข้อมูลจริงใช้ employees.id)
  // ผู้ตรวจ = admin / factory_manager / assistant_factory_manager / general_manager (private.training_reviewer_id) · โหมดทดสอบ = SANDBOX_MODULE_UNSUPPORTED
  const TRAINING_KEY = "mnp-harness-training";
  const TRAINING_CAUSES = ["man", "machine", "material", "method", "measure", "environment", "other"];
  const TRAINING_REVIEWERS = ["admin", "factory_manager", "assistant_factory_manager", "general_manager"];
  let trainingStore = null;
  // id เป็น uuid เหมือนฐานข้อมูล (หน้าเว็บรับ ?sub= เฉพาะ uuid) · สุ่มใหม่ทุกครั้ง เพราะ storage อยู่ข้ามการโหลดหน้าแต่ตัวนับ seq เริ่มใหม่
  const trainingId = () => (globalThis.crypto?.randomUUID?.() ?? `00000000-0000-4000-8000-${String(Date.now() % 1e12).padStart(12, "0")}`);
  const demoId = (n) => `7a1d0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  function trainingLoad() {
    if (!trainingStore) {
      try { trainingStore = JSON.parse(storage?.getItem?.(TRAINING_KEY) ?? "null"); } catch { trainingStore = null; }
      if (!trainingStore || !Array.isArray(trainingStore.submissions) || !Array.isArray(trainingStore.comments)) {
        // ชุดสาธิต: พนักงานจริงสมมติ 3 คนส่งคำตอบไว้แล้ว (คนแรกส่งใบเดิม 2 ครั้ง ครั้งแรกมีความเห็นของผู้จัดการโรงงาน)
        const people = [
          ["demo-gr", "วิไล", "แปรรูปดี", "GR", "ฝ่ายผลิต GR"], ["demo-rb", "สมศักดิ์", "ขึ้นรูปยาง", "RB", "ฝ่ายผลิต RB"], ["demo-pk", "อรุณ", "บรรจุดี", "PK", "ฝ่ายผลิต PK"],
        ];
        const at = (hours) => iso(startedAt - hours * 3600000);
        const row = (id, person, case_id, hours, causes, root_cause, correction, prevention) => {
          const [employee_id, first, last, code, name] = people.find(([key]) => key === person);
          return { id, employee_id, employee_no: employee_id.toUpperCase(), employee_name: `${first} ${last}`, department_code: code, department_name: name, case_id, created_at: at(hours), causes, root_cause, correction, prevention };
        };
        trainingStore = {
          submissions: [
            row(demoId(1), "demo-gr", "gr-cut-length", 30, ["man"], "พนักงานไม่ระวังตอนตัด", "จะระมัดระวังมากขึ้น", null),
            row(demoId(2), "demo-gr", "gr-cut-length", 5, ["machine", "method"], "ใบมีดตัดทื่อเพราะไม่มีรอบเปลี่ยนใบมีด จึงตัดเฉือนและยางยืดก่อนขาด", "กักล็อต วัดความยาว 100% แยกชิ้นสั้นให้ QA ตัดสิน เปลี่ยนใบมีด", "MT เปลี่ยนใบมีดทุก 8 ชั่วโมงการตัด หัวหน้า GR วัดชิ้นแรกทุกกะ"),
            row(demoId(3), "demo-rb", "rb-diameter", 3, ["machine"], "รูหัวดายสึกเพราะแผน PM นับเป็นเดือน", "กักล็อตและวัดขนาด 100%", "บันทึกชั่วโมงฉีดทุกหัวดาย"),
            row(demoId(4), "demo-pk", "pk-mixed-label", 1, ["method", "man"], "พิมพ์ป้ายล่วงหน้าหลายล็อตวางรวมกันบนโต๊ะ", "เปิดกล่องตรวจป้ายทุกกล่องของสองล็อต", "พิมพ์ป้ายทีละล็อตที่เครื่อง หัวหน้า PK สแกนเทียบใบสั่งทุกพาเลท"),
          ],
          comments: [
            { id: demoId(101), submission_id: demoId(1), author_name: "ศิริพร วงศ์ใหญ่", body: "สาเหตุยังจบที่ \"คนไม่ระวัง\" ลองถามทำไมต่อว่าทำไมใบมีดถึงตัดไม่ขาด\nการแก้ไขต้องบอกว่าทำอะไรกับของที่ตัดไปแล้ว", created_at: at(20) },
          ],
        };
      }
    }
    return trainingStore;
  }
  function trainingPersist() {
    try { storage?.setItem?.(TRAINING_KEY, JSON.stringify(trainingStore)); } catch { warnOnce("training-storage", "[pilot harness] เก็บคำตอบอบรมลง storage ไม่ได้ ข้อมูลอยู่ในหน่วยความจำของหน้านี้เท่านั้น"); }
  }
  const trainingActor = () => {
    if (sandbox) fail("SANDBOX_MODULE_UNSUPPORTED");
    if (ME.is_active === false) fail("NOT_AUTHORIZED");
    const me = expand("employees", ME);
    return {
      id: `${ME.id}:${String(real ?? "").toLowerCase()}`, name: `${me.first_name ?? ""} ${me.last_name ?? ""}`.trim(), no: ME.employee_no,
      role: me.role?.code ?? "", deptCode: me.department?.code ?? null, deptName: me.department?.name_th ?? null,
    };
  };
  const trainingReviewer = () => {
    const actor = trainingActor();
    if (!TRAINING_REVIEWERS.includes(actor.role)) fail("NOT_AUTHORIZED");
    return actor;
  };
  const trainingComments = (id) => trainingLoad().comments.filter((item) => item.submission_id === id)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0))
    .map(({ id: commentId, body, created_at, author_name }) => ({ id: commentId, body, created_at, author_name }));
  const trainingNewest = (rows) => [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const trainingText = (value) => (typeof value === "string" ? value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "") : null);
  const TRAINING_RPC = {
    app_training_submit({ p_topic, p_case_id, p_answer }) {
      const actor = trainingActor();
      if (p_topic !== "ncr" || !/^[a-z]{2}-[a-z0-9-]{1,40}$/.test(String(p_case_id ?? ""))) fail("TRAINING_INVALID_CASE");
      if (!p_answer || typeof p_answer !== "object" || Array.isArray(p_answer)) fail("TRAINING_INVALID_ANSWER");
      if (!Array.isArray(p_answer.causes) || p_answer.causes.some((code) => typeof code !== "string")) fail("TRAINING_CAUSES_REQUIRED");
      const causes = [...new Set(p_answer.causes)].sort();
      if (!causes.length || causes.some((code) => !TRAINING_CAUSES.includes(code))) fail("TRAINING_CAUSES_REQUIRED");
      const root = trainingText(p_answer.root_cause);
      if (root === null || root.length < 5 || root.length > 5000) fail("TRAINING_ROOT_CAUSE_REQUIRED");
      const correction = trainingText(p_answer.correction);
      if (correction === null || correction.length < 5 || correction.length > 5000) fail("TRAINING_CORRECTION_REQUIRED");
      if (p_answer.prevention !== undefined && p_answer.prevention !== null && typeof p_answer.prevention !== "string") fail("TRAINING_PREVENTION_INVALID");
      const prevention = trainingText(p_answer.prevention ?? "") || null;
      if (prevention && (prevention.length < 5 || prevention.length > 5000)) fail("TRAINING_PREVENTION_INVALID");
      const store = trainingLoad();
      const recent = store.submissions.find((row) => row.employee_id === actor.id && row.case_id === p_case_id && Date.parse(row.created_at) > now() - 30000
        && JSON.stringify([row.causes, row.root_cause, row.correction, row.prevention]) === JSON.stringify([causes, root, correction, prevention]));
      if (recent) return { id: recent.id, created_at: recent.created_at };
      const row = {
        id: trainingId(), employee_id: actor.id, employee_no: actor.no, employee_name: actor.name, department_code: actor.deptCode, department_name: actor.deptName,
        case_id: p_case_id, created_at: stamp(), causes, root_cause: root, correction, prevention,
      };
      store.submissions.push(row);
      trainingPersist();
      return { id: row.id, created_at: row.created_at };
    },
    app_training_my_submissions({ p_topic }) {
      const actor = trainingActor();
      if (p_topic !== "ncr") fail("TRAINING_INVALID_CASE");
      return trainingNewest(trainingLoad().submissions.filter((row) => row.employee_id === actor.id))
        .map(({ id, case_id, created_at, causes, root_cause, correction, prevention }) => ({ id, case_id, created_at, causes, root_cause, correction, prevention, comments: trainingComments(id) }));
    },
    app_training_review_list({ p_topic }) {
      trainingReviewer();
      if (p_topic !== "ncr") fail("TRAINING_INVALID_CASE");
      const store = trainingLoad();
      return trainingNewest(store.submissions).slice(0, 2000).map(({ id, case_id, created_at, employee_id, employee_no, employee_name, department_code, department_name }) => ({
        id, case_id, created_at, employee_id, employee_no, employee_name, department_code, department_name,
        comment_count: store.comments.filter((item) => item.submission_id === id).length,
      }));
    },
    app_training_review_detail({ p_submission_id }) {
      trainingReviewer();
      const store = trainingLoad();
      const row = store.submissions.find((item) => item.id === p_submission_id);
      if (!row) fail("TRAINING_NOT_FOUND");
      const same = store.submissions.filter((item) => item.employee_id === row.employee_id && item.case_id === row.case_id)
        .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
      return { ...row, topic: "ncr", attempt: same.findIndex((item) => item.id === row.id) + 1, attempts: same.length, comments: trainingComments(row.id) };
    },
    app_training_comment({ p_submission_id, p_body }) {
      const actor = trainingReviewer();
      const body = trainingText(p_body ?? "") ?? "";
      if (body.length < 2 || body.length > 2000) fail("TRAINING_COMMENT_INVALID");
      const store = trainingLoad();
      if (!store.submissions.some((item) => item.id === p_submission_id)) fail("TRAINING_NOT_FOUND");
      store.comments.push({ id: trainingId(), submission_id: p_submission_id, author_name: actor.name, body, created_at: stamp() });
      trainingPersist();
      return trainingComments(p_submission_id);
    },
  };

  const RPC = {
    ...(itwoMock ? itwoMock.handlers : {}),
    // แผนผลิต เฟส 2 (ดู ganttSave)
    app_gantt_plan() {
      const actor = ganttReadActor();
      return ganttPlanOut(actor);
    },
    app_gantt_rb_rates() {
      ganttReadActor();
      return ganttRates();
    },
    app_gantt_save: (args) => ganttSave(args ?? {}),
    app_gantt_notify_dept(args) {
      ganttReadActor();
      const order = String(args?.p_order ?? "");
      const dept = String(args?.p_dept ?? "");
      if (!["ST", "RB", "SR", "QA", "GR", "PT", "BG", "PK", "WH"].includes(dept) || !order || !bomLoad().orders.some((row) => row.id === order)) fail("FACTORY_NOTIFY_INVALID");
      const key = `${order}|${dept}|${costBangkokDay(now())}`;
      const duplicate = factoryNotified.has(key);
      factoryNotified.add(key);
      return { ok: true, duplicate };
    },
    // แผนผลิต เฟส 4 M2 (ดู ganttBaselineSave)
    app_gantt_baseline_save: (args) => ganttBaselineSave(args ?? {}),
    // แผนผลิต เฟส 3 (ดู ganttCapacitySave)
    app_gantt_capacity() {
      const actor = ganttReadActor();
      return ganttCapacityOut(actor);
    },
    app_gantt_capacity_save: (args) => ganttCapacitySave(args ?? {}),
    // แผนผลิต เฟส 4 M3 (ดู ganttAlertsSync) · ผู้อ่าน: ผู้อ่าน BOM หรือฝ่ายขาย
    app_gantt_alerts_sync: (args) => ganttAlertsSync(args ?? {}),
    app_gantt_notify_dept: (args) => factoryNotify(args ?? {}),
    app_gantt_alerts() {
      const actor = ganttReadActor();
      ganttAlertDemoSeed(actor);
      return clone({ test: sandbox, alerts: ganttAlertFeed(actor) });
    },
    // งานค้างของแผนผลิต (ดู ganttLeftOut)
    app_gantt_settings() {
      const actor = ganttReadActor();
      return ganttLeftOut(actor);
    },
    app_gantt_settings_save: (args) => ganttSettingsSave(args ?? {}),
    app_gantt_rest_days_save: (args) => ganttRestDaysSave(args ?? {}),
    app_gantt_actuals() {
      ganttReadActor();
      return ganttActualsOut();
    },
    app_gantt_forecast_inputs() {
      ganttReadActor();
      return ganttForecastOut();
    },
    ...MDR_RPC,
    ...TRAINING_RPC,
    ...NCR_RPC,
    app_my_approval_modules: () => request_types.map(({ code }) => ({ code })),
    // ?ncrlab=1: ผู้ดูแลระบบเข้า MNP LAB ได้ (ลิงก์ "เปิดกราฟใน Lab" ของการ์ดผล Lab ในใบ NCR)
    app_lab_access: () => ncrLab && ME.role_id === "role-admin",
    app_lab_only: () => false,
    ...MASTER_RPC,
    // ใช้ได้ทั้งโหมดทดสอบและใช้งานจริง (20261130010000) ข้อมูลของแต่ละโหมดแยกกัน (BOM_KEY)
    app_bom_master() {
      requireActor("BOM_FORBIDDEN");
      return bomView(bomLoad());
    },
    app_bom_master_slim() {
      requireActor("BOM_FORBIDDEN");
      return bomSlimView(bomLoad());
    },
    app_bom_lines({ p_bom_ids = null } = {}) {
      requireActor("BOM_FORBIDDEN");
      if (Array.isArray(p_bom_ids) && p_bom_ids.length > 5000) fail("BOM_INVALID_PAYLOAD");
      return bomLinesView(bomLoad(), p_bom_ids);
    },
    app_bom_master_since({ p_version }) {
      requireActor("BOM_FORBIDDEN");
      const current = bomLoad();
      if (!Number.isInteger(p_version) || p_version < 0 || p_version > current.version) fail("BOM_INVALID_PAYLOAD");
      return bomDelta(current, p_version);
    },
    app_bom_save_master({ p_changes, p_base_version, p_action, p_audit, p_epoch }) {
      const actor = requireActor("BOM_FORBIDDEN");
      // ด่านหยาบ (ลำดับเดียวกับ app_bom_save_master): คนนอกกลุ่มวางแผน (private.bom_can_edit = bomIsPlanner) กับ action ที่ไม่ใช่ของพนักงาน = BOM_FORBIDDEN
      // แล้ว action ที่ไม่อยู่ในรายการของ client = BOM_INVALID_ACTION (กลุ่มวางแผนส่ง completeOrder จึงได้ BOM_INVALID_ACTION)
      // ฝ่ายขาย (20261226010000): เรียกได้เพิ่มเฉพาะ action ของใบสั่งผลิต ลูกค้า และคำขอ (BOM_SALES_ACTIONS = private.bom_sales_actions)
      if (!bomIsPlanner(actor) && !BOM_STAFF_ACTIONS.includes(p_action) && !(bomCanOrder(actor) && BOM_SALES_ACTIONS.includes(p_action))) fail("BOM_FORBIDDEN");
      if (!BOM_CLIENT_ACTIONS.includes(p_action)) fail("BOM_INVALID_ACTION");
      const current = bomLoad();
      // ลำดับเดียวกับฐานข้อมูล (20261122010000): รูป payload ทั้งหมด (รวมคำขอสำเร็จรูปที่ว่าง) ก่อน แล้วรอบข้อมูล (BOM_RESET) แล้วเวอร์ชันฐานที่สูงเกิน
      // (เดิมตรวจรอบข้อมูลและเวอร์ชันฐานก่อนรูป: คำขอสำเร็จรูปว่างที่รอบเก่าหรือฐานสูงเกินได้ BOM_RESET / BOM_INVALID_PAYLOAD แทน BOM_INVALID_FG, upsert ที่ไม่ใช่อาร์เรย์ได้ BOM_INVALID_FG แทน BOM_INVALID_PAYLOAD)
      if (!p_changes || typeof p_changes !== "object" || Array.isArray(p_changes)) fail("BOM_INVALID_CHANGES");
      if (!Number.isInteger(p_base_version) || p_base_version < 0) fail("BOM_INVALID_PAYLOAD");
      bomCheckShape(p_changes, p_action);
      // client ถือข้อมูลของรอบก่อนล้างข้อมูลทดสอบ: ไม่เขียนอะไร (null / ไม่ส่ง = ไม่ตรวจ)
      if (p_epoch !== undefined && p_epoch !== null && p_epoch !== current.epoch) fail("BOM_RESET");
      if (p_base_version > current.version) fail("BOM_INVALID_PAYLOAD");
      // บันทึกการใช้งานของคำสั่งนี้ [{action, detail}] ไม่เกิน 20 รายการ ชื่อไม่เกิน 80 รายละเอียดไม่เกิน 300 ตัวอักษร
      const auditIn = p_audit === undefined || p_audit === null ? [] : p_audit;
      if (!Array.isArray(auditIn) || auditIn.length > 20 || auditIn.some((entry) => !entry || typeof entry.action !== "string" || !entry.action || entry.action.length > 80 || typeof entry.detail !== "string" || entry.detail.length > 300)) fail("BOM_INVALID_AUDIT");
      const at = now();
      const rfOps = { release: [], cancel: [] };
      const meta = {};
      const next = bomApply(current, bomKeepCost(current, p_changes, actor), p_base_version, actor, at, rfOps, p_action, meta);
      // ไม่มีการเปลี่ยนแปลงเลย = ไม่เพิ่มเวอร์ชัน (เหมือน RPC จริง) คืนส่วนต่างตั้งแต่ base
      const touched = [...BOM_LISTS, "partReturns"].some((list) => (p_changes[list]?.upsert?.length ?? 0) + (p_changes[list]?.delete?.length ?? 0) > 0);
      if (!touched) return bomDelta(current, p_base_version);
      next.version = current.version + 1;
      // บรรทัดหลัก = ชื่อ action และจำนวนระเบียนต่อส่วนที่เซิร์ฟเวอร์บันทึกเอง (เหมือน app_bom_audit) · entries = ข้อความของ client เป็นหมายเหตุรอง
      // issueOrderParts: จำนวนแถวสต็อกที่หักนับรวมใน stock (ตรงกับ v_counts ของ app_bom_save_master)
      // สำเร็จรูป: fgMoves = จำนวนแถวประวัติที่เขียน (รับ/ส่งมอบ = จำนวนสินค้า ปิดใบ = 1) และ orders +1 เมื่อใบถูกปิด (ปิดเองเมื่อรับครบ หรือปิดรับไม่ครบ)
      const counted = { ...Object.fromEntries(Object.keys(p_changes).map((key) => [key, [p_changes[key]?.upsert?.length ?? 0, p_changes[key]?.delete?.length ?? 0]])), ...(meta.issued || meta.returned ? { stock: [meta.issued || meta.returned, 0] } : {}),
        ...(meta.fg ? { fgMoves: [meta.fg.moves, 0], ...(meta.fg.closed || meta.fg.reopened ? { orders: [1, 0] } : {}) } : {}),
        // โอนสต็อกสินค้าสำเร็จรูปตอนปล่อยผลิต / คืนตอนยกเลิกหรือเปิดใบกลับมาแก้: นับเป็น fgMoves upsert (ไม่เพิ่ม orders เพราะใบอยู่ในคำสั่งอยู่แล้ว)
        ...(meta.fgStockMoves ? { fgMoves: [meta.fgStockMoves, 0] } : {}),
        // คลังแท่งยาว: rodMoves = จำนวนแถวประวัติที่เขียน (รับเข้า / จ่าย / ย้อน / ปรับ / ย้ายตอนปล่อยผลิตหรือเปิดใบกลับ) · jobs +1 เมื่อรับเข้านับเข้างาน RB
        ...(meta.rod ? { ...(meta.rod.lots ? { rodLots: [meta.rod.lots, 0] } : { rodLots: [0, 0] }), rodMoves: [meta.rod.moves, 0], ...(meta.rod.job ? { jobs: [1, 0] } : {}) } : {}),
        ...(meta.rodMoves ? { rodMoves: [meta.rodMoves, 0] } : {}),
        ...(meta.gr?.jobs ? { jobs: [meta.gr.jobs, 0] } : {}), ...(meta.gr?.orders ? { orders: [meta.gr.orders, 0] } : {}), ...(meta.gr?.config ? { grConfig: [meta.gr.config, 0] } : {}),
        // คำขอที่ปิดเองเพราะใบถูกยกเลิก (ตรงกับ v_counts ของ app_bom_save_master ใน 20261226010000)
        ...(meta.requestsClosed || meta.notices ? { orderRequests: [(p_changes.orderRequests?.upsert?.length ?? 0) + (meta.notices ?? 0) + (meta.requestsClosed ?? 0), 0] } : {}),
        ...(meta.requestOrders && !p_changes.orders?.upsert?.length ? { orders: [meta.requestOrders, 0] } : {}) };
      const counts = Object.keys(counted).sort().map((key) => {
        const [up, del] = counted[key];
        return up || del ? `${key}${up ? ` +${up}` : ""}${del ? ` -${del}` : ""}` : "";
      }).filter(Boolean).join(", ");
      const rubberflow = bomRfFollow(next, rfOps, actor, at);
      const row = { at: iso(at), user: actor.name, action: p_action, detail: counts, entries: auditIn.map((entry) => ({ action: entry.action, detail: entry.detail })) };
      const tally = { opened: rubberflow.opened.length, skipped: rubberflow.skipped.length, cancelled: rubberflow.cancelled.length, ...(rubberflow.raised.length ? { raised: rubberflow.raised.length } : {}) };
      if (!rubberflow.raised.length) delete rubberflow.raised; // คำตอบรูปเดิมเมื่อไม่มี WO ที่เพิ่มยอด
      const touchedRf = tally.opened + tally.skipped + tally.cancelled + (tally.raised ?? 0) > 0;
      if (touchedRf) row.rubberflow = tally;
      next.audit = [...next.audit, row].slice(-2000);
      bomMaster = next;
      bomPersist();
      const delta = bomDelta(bomMaster, p_base_version);
      // เฉพาะเมื่อมีอะไรเกิดขึ้นกับ WO (เปิด / ข้าม / ยกเลิก) · ไม่มี = รูปคำตอบเดิม
      return touchedRf ? { ...delta, rubberflow } : delta;
    },
    // บันทึกการใช้งาน: ใหม่สุดก่อน (ตรงกับ app_bom_audit) ทุกบัญชีทดสอบอ่านได้
    // รายการ "ตั้งราคาต้นทุน" ของผู้บันทึก (entries · แถวเก่ามีตัวเลขราคา): รายละเอียดว่างสำหรับผู้ที่ไม่เห็นต้นทุน (20270110010000)
    app_bom_audit({ p_limit } = {}) {
      const actor = requireActor("BOM_FORBIDDEN");
      const limit = p_limit === undefined || p_limit === null ? 200 : p_limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) fail("BOM_INVALID_PAYLOAD");
      const rows = [...bomLoad().audit].reverse().slice(0, limit);
      if (costSeeCost(actor)) return rows;
      return rows.map((row) => (Array.isArray(row.entries) && row.entries.some((entry) => entry?.action === "ตั้งราคาต้นทุน")
        ? { ...row, entries: row.entries.map((entry) => (entry?.action === "ตั้งราคาต้นทุน" ? { ...entry, detail: "" } : entry)) } : row));
    },
    // ล้างข้อมูล BOM ทดสอบทั้งหมด: เฉพาะ admin ตัวจริง (ผู้ใช้จำลอง ไม่ใช่บัญชีทดสอบที่ทำหน้าที่อยู่) ในโหมดทดสอบ · เวอร์ชันกลับเป็น 0 และมีบันทึกการล้างหนึ่งแถว
    // ลำดับเดียวกับ app_sandbox_purge_bom: ไม่ใช่ admin ตัวจริง = NOT_AUTHORIZED · admin ที่ไม่ได้อยู่ในโหมดทดสอบ = SANDBOX_NOT_ACTIVE (ข้อมูลจริงล้างไม่ได้)
    app_sandbox_purge_bom() {
      if (roles.find((row) => row.id === ME.role_id)?.code !== "admin") fail("NOT_AUTHORIZED");
      if (!sandbox) fail("SANDBOX_NOT_ACTIVE");
      const current = bomLoad();
      const deleted = BOM_LISTS.reduce((sum, list) => sum + current[list].length, 0);
      const { version, audit } = current;
      bomMaster = freshBom();
      bomMaster.version = version; // ตัวนับไม่ถูกตั้งกลับ · epoch ใหม่บอก client เก่าให้โหลดทั้งชุด
      bomMaster.audit = [...audit, { at: iso(now()), user: bomActor().name, action: "ล้างข้อมูล BOM ทดสอบ", detail: `ลบ ${deleted} แถว`, entries: [] }];
      bomPersist();
      // แผนผลิต (bom_job_plans / bom_plan_queues / bom_plan_changes · เฟส 4 M3: สถานะและรายการแจ้งเตือน) ล้างพร้อม BOM ทดสอบ
      ganttStore = { plans: {}, versions: {}, changes: [], seeded: true };
      ganttPersist();
      return { deleted };
    },
    app_rf_master() {
      requireActor("RF_FORBIDDEN");
      return rfView(rfLoad());
    },
    app_rf_master_since({ p_version }) {
      requireActor("RF_FORBIDDEN");
      const current = rfLoad();
      if (!Number.isInteger(p_version) || p_version < 0 || p_version > current.version) fail("RF_INVALID_PAYLOAD");
      return rfDelta(current, p_version);
    },
    app_rf_save({ p_changes, p_base_version, p_action, p_audit, p_epoch }) {
      const actor = requireActor("RF_FORBIDDEN");
      const current = rfLoad();
      // client ถือข้อมูลของรอบก่อนล้างข้อมูลทดสอบ: ไม่เขียนอะไร (null / ไม่ส่ง = ไม่ตรวจ)
      if (p_epoch !== undefined && p_epoch !== null && p_epoch !== current.epoch) fail("RF_RESET");
      if (typeof p_action !== "string" || !RF_ACTIONS.includes(p_action)) fail("RF_INVALID_ACTION");
      // ใบมาตรฐาน (20270310010000) ตรวจสิทธิ์ก่อนเนื้อหา: อนุมัติ = หัวหน้า RB · ค่าเผื่อกลาง = หัวหน้า RB หรือหัวหน้า QA · ร่าง = แผนก RB กลุ่มวางแผน และผู้ตั้งค่าเผื่อ
      if ((p_action === "approveStandards" && !rfIsHead(actor)) || (p_action === "saveStandardTol" && !(rfIsHead(actor) || qaHead(actor)))
        || (p_action === "saveStandard" && !(bomIsPlanner(actor) || rfIsRb(actor) || rfIsHead(actor) || qaHead(actor)))) fail("RF_FORBIDDEN");
      if (!p_changes || typeof p_changes !== "object" || Array.isArray(p_changes)) fail("RF_INVALID_PAYLOAD");
      if (!Number.isInteger(p_base_version) || p_base_version < 0 || p_base_version > current.version) fail("RF_INVALID_PAYLOAD");
      const auditIn = p_audit === undefined || p_audit === null ? [] : p_audit;
      if (!Array.isArray(auditIn) || auditIn.length > 20 || auditIn.some((entry) => !entry || typeof entry.action !== "string" || !entry.action || entry.action.length > 80 || typeof entry.detail !== "string" || entry.detail.length > 300)) fail("RF_INVALID_PAYLOAD");
      const at = now();
      const { next, ops, wrote, meta } = rfApply(current, p_changes, p_base_version, actor, at, p_action);
      // ไม่มีระเบียนไหนเปลี่ยนจริง (ทุกเรคอร์ดตรงกับที่เก็บ) = ไม่เพิ่มเวอร์ชัน ไม่เขียน audit คืนส่วนต่างตั้งแต่ base (เหมือน RPC จริง)
      if (!wrote) return rfDelta(current, p_base_version);
      next.version = current.version + 1;
      const counts = Object.keys(p_changes).sort().map((key) => { const up = p_changes[key]?.upsert?.length ?? 0; return up ? `${key} +${up}` : ""; }).filter(Boolean).join(", ");
      next.audit = [...next.audit, { at: iso(at), user: actor.name, action: p_action, detail: counts, entries: auditIn.map((entry) => ({ action: entry.action, detail: entry.detail })), ...(meta ?? {}) }].slice(-2000);
      rfMaster = next;
      rfPersist();
      rfApplyBomOps(ops, actor, at, p_action);
      return rfDelta(rfMaster, p_base_version);
    },
    // ราคาวัตถุดิบ: เคมี (kind chem ต่อ kg) และของซื้อ (kind part ต่อหน่วยของชิ้น) แถวที่เคยบันทึกทั้งหมด · ผู้เห็นราคาเท่านั้น (RF_FORBIDDEN)
    app_rf_prices() {
      const actor = bomActor();
      if (!costSeePrices(actor)) fail("RF_FORBIDDEN");
      return costPricesOut(actor);
    },
    // บันทึกราคาใหม่ (แถวใหม่ ไม่แก้แถวเดิม) · ผู้เขียนเท่านั้น (RF_FORBIDDEN) · ข้อมูลไม่ถูกต้อง = RF_INVALID_PRICE (ชนิดไม่ใช่ chem/part · chem ต้องเป็นวัตถุดิบ RubberFlow ที่มีอยู่ · part ต้องเป็นชิ้นงาน BOM ชนิด PURCHASED ที่มีอยู่)
    // ร้าน / ผู้ขาย p_supplier ไม่บังคับ (ไม่ส่ง / null = "") ตัดช่องว่าง ไม่เกิน 80 ตัวอักษร ไม่มีอักขระควบคุม · กันกดซ้ำเทียบร้านด้วย (20270111010000)
    app_rf_price_save({ p_kind, p_material_code, p_unit_price, p_effective_from, p_note, p_supplier } = {}) {
      const actor = bomActor();
      if (!costWrite(actor)) fail("RF_FORBIDDEN");
      if (p_kind !== "chem" && p_kind !== "part") fail("RF_INVALID_PRICE");
      const known = p_kind === "part"
        ? new Set((bomLoad().items ?? []).filter((item) => item.kind === "PURCHASED").map((item) => item.code))
        : new Set([...(costRfData().materials ?? []).map((row) => row.code), ...COST_DEMO_PRICES.map(([code]) => code), ...COST_UNPRICED]);
      const price = typeof p_unit_price === "number" ? p_unit_price : Number.NaN;
      const note = p_note === undefined || p_note === null ? "" : p_note;
      const horizon = costBangkokDay(now() + 366 * DAY);
      if (typeof p_material_code !== "string" || !known.has(p_material_code)) fail("RF_INVALID_PRICE");
      if (!Number.isFinite(price) || !(price > 0) || price > 10000000 || Math.abs(price * 10000 - Math.round(price * 10000)) > 1e-6) fail("RF_INVALID_PRICE");
      if (typeof p_effective_from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p_effective_from) || costBangkokDay(Date.parse(p_effective_from) + 7 * 3600000) !== p_effective_from || p_effective_from > horizon) fail("RF_INVALID_PRICE");
      if (typeof note !== "string" || note.length > 300) fail("RF_INVALID_PRICE");
      const supplier = p_supplier === undefined || p_supplier === null ? "" : typeof p_supplier === "string" ? p_supplier.trim() : null;
      if (supplier === null || [...supplier].length > 80 || [...supplier].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) fail("RF_INVALID_PRICE");
      const data = costLoad();
      // เหมือนฐานข้อมูล: แถวล่าสุด (ตาม createdAt) ของชนิด + รหัส + วันที่มีผลเดียวกัน ราคา หมายเหตุ และร้านเท่าเดิม = ไม่เพิ่มแถวซ้ำ
      const latest = data.rows.filter((row) => row.kind === p_kind && row.materialCode === p_material_code && row.effectiveFrom === p_effective_from).sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest && latest.unitPrice === price && latest.note === note.trim() && (latest.supplier ?? "") === supplier) return costPricesOut(actor);
      costLastAt = Math.max(now(), costLastAt + 1);
      data.rows.push({ id: `price-${data.rows.length + 1}`, kind: p_kind, materialCode: p_material_code, unitPrice: price, effectiveFrom: p_effective_from, note: note.trim(), supplier, createdAt: costLastAt, createdBy: actor.name });
      costPersist();
      return costPricesOut(actor);
    },
    // หมวดของของซื้อ: ผู้เห็นราคาอ่าน (RF_FORBIDDEN) · { categories: [{ itemCode, category }], canWrite }
    app_rf_part_categories() {
      const actor = bomActor();
      if (!costSeePrices(actor)) fail("RF_FORBIDDEN");
      return costCategoriesOut(actor);
    },
    // ตั้งหมวดของของซื้อหนึ่งรหัส (แถวใหม่ · หมวดว่าง = ล้าง · เหมือนเดิม = ไม่เพิ่มแถว) · ผู้บันทึกราคาเท่านั้น (RF_FORBIDDEN)
    // รหัสต้องเป็นชิ้นงาน BOM ชนิด PURCHASED · หมวดไม่เกิน 40 ตัวอักษร ไม่มีอักขระควบคุม (RF_INVALID_CATEGORY)
    app_rf_part_category_save({ p_item_code, p_category } = {}) {
      const actor = bomActor();
      if (!costWrite(actor)) fail("RF_FORBIDDEN");
      const code = typeof p_item_code === "string" ? p_item_code.trim() : "";
      const category = p_category === undefined || p_category === null ? "" : typeof p_category === "string" ? p_category.trim() : null;
      const parts = new Set((bomLoad().items ?? []).filter((item) => item.kind === "PURCHASED").map((item) => item.code));
      if (!code || code.length > 60 || !parts.has(code) || category === null || category.length > 40 || [...category].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) fail("RF_INVALID_CATEGORY");
      const data = costLoad();
      const last = data.categories.filter((row) => row.itemCode === code).sort((a, b) => b.createdAt - a.createdAt)[0];
      if (last ? last.category !== category : category !== "") {
        costLastAt = Math.max(now(), costLastAt + 1);
        data.categories.push({ id: `cat-${data.categories.length + 1}`, itemCode: code, category, createdAt: costLastAt, createdBy: actor.name });
        costPersist();
      }
      return costCategoriesOut(actor);
    },
    // ค่าแรง: อัตราต่อแผนก (เฉพาะผู้เห็นต้นทุน) + เวลามาตรฐานของ RB ต่อรหัสสินค้า · ผู้เห็นต้นทุนและแผนก RB เท่านั้น (RF_FORBIDDEN)
    app_rf_labour() {
      const actor = bomActor();
      if (!labourReads(actor)) fail("RF_FORBIDDEN");
      return labourOut(actor);
    },
    app_rf_labour_rate_save({ p_department_code, p_rate_per_hour, p_effective_from, p_note } = {}) {
      const actor = bomActor();
      if (!costSeeCost(actor)) fail("RF_FORBIDDEN");
      const note = p_note === undefined || p_note === null ? "" : p_note;
      if (!LABOUR_DEPTS.includes(p_department_code) || !labourDec2(p_rate_per_hour, 100000) || !(p_rate_per_hour > 0) || !labourDayOk(p_effective_from) || typeof note !== "string" || note.trim().length > 300) fail("RF_INVALID_LABOUR");
      const data = labourLoad();
      const latest = data.rates.filter((row) => row.departmentCode === p_department_code && row.effectiveFrom === p_effective_from).sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest && latest.ratePerHour === p_rate_per_hour && latest.note === note.trim()) return labourOut(actor);
      costLastAt = Math.max(now(), costLastAt + 1);
      data.rates.push({ id: `rate-${data.rates.length + 1}`, departmentCode: p_department_code, ratePerHour: p_rate_per_hour, effectiveFrom: p_effective_from, note: note.trim(), createdAt: costLastAt, createdBy: actor.name });
      labourPersist();
      return labourOut(actor);
    },
    app_rf_station_standard_save({ p_product_code, p_effective_from, p_steps, p_note } = {}) {
      const actor = bomActor();
      if (!labourWritesStandard(actor)) fail("RF_FORBIDDEN");
      const note = p_note === undefined || p_note === null ? "" : p_note;
      const code = typeof p_product_code === "string" ? p_product_code.trim() : "";
      const known = new Set((costRfData().recipes ?? []).map((row) => String(row.productCode ?? "")).filter(Boolean));
      if (!code || !known.has(code) || !labourDayOk(p_effective_from) || typeof note !== "string" || note.trim().length > 300) fail("RF_INVALID_STANDARD");
      if (!Array.isArray(p_steps) || p_steps.length !== LABOUR_STEPS.length || p_steps.some((row) => !row || typeof row !== "object" || typeof row.step !== "string")) fail("RF_INVALID_STANDARD");
      const steps = LABOUR_STEPS.map((step) => {
        const row = p_steps.find((entry) => entry.step === step);
        if (!row || !labourDec2(row.minutes, 100000) || !labourDec2(row.workers, 1000)) fail("RF_INVALID_STANDARD");
        return { step, minutes: row.minutes, workers: row.workers };
      });
      if (!steps.some((row) => row.minutes > 0)) fail("RF_INVALID_STANDARD");
      const data = labourLoad();
      const latest = data.standards.filter((row) => row.productCode === code && row.effectiveFrom === p_effective_from).sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest && JSON.stringify(latest.steps) === JSON.stringify(steps) && latest.note === note.trim()) return labourOut(actor);
      costLastAt = Math.max(now(), costLastAt + 1);
      data.standards.push({ id: `std-${data.standards.length + 1}`, productCode: code, effectiveFrom: p_effective_from, steps, note: note.trim(), createdAt: costLastAt, createdBy: actor.name });
      labourPersist();
      return labourOut(actor);
    },
    // ข้อมูลต้นทุน: ราคาทุกแถว + วัตถุดิบ + สูตรทุก revision + ล็อตผสมล่าสุด 200 ล็อตพร้อมใบเบิกที่ผสมจาก · ผู้เห็นต้นทุนเท่านั้น (RF_FORBIDDEN)
    app_rf_cost_data() {
      const actor = bomActor();
      if (!costSeeCost(actor)) fail("RF_FORBIDDEN");
      const rf = costRfData();
      const requisitions = new Map((rf.requisitions ?? []).map((row) => [row.id, row]));
      const lots = (rf.lots ?? []).filter((lot) => lot.stage === "mixing" && !lot.cancelled && !lot.inProgress).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)).slice(0, 200).map((lot) => {
        const mixed = (lot.sources ?? []).filter((source) => source?.type === "requisition").map((source) => requisitions.get(source.id)).filter(Boolean);
        // ล็อตต่อชุดผสม (20270307010000): นับหนึ่งชุด กิโลของใบเบิกหารด้วยจำนวนชุด (ปัด 4 ตำแหน่ง) · ล็อตเดิมทั้งใบตามเดิม
        const batchLot = lot.params?.batchNo !== undefined && lot.params.batchNo !== null;
        // ปัดครั้งเดียว ครึ่งปัดขึ้น (round(numeric, 4) ของฐานข้อมูล · คิดด้วยจำนวนเต็มเหมือน rules.shareKg ซึ่งหน้าต้นทุนของ harness อาจไม่ได้โหลด)
        const perBatch = (kg, batches) => { const unit = BigInt(batches) * BigInt(100000); return Number((BigInt(Math.round(kg * 1e9)) * BigInt(2) + unit) / (unit * BigInt(2))) / 1e4; };
        const share = (kg, row) => (kg === null || kg === undefined ? null : batchLot ? perBatch(kg, Number(row.batches) || 1) : kg);
        return {
          lotNo: lot.id, orderId: lot.orderId, recipeId: lot.recipeId, recipeRevision: mixed[0]?.recipeRevision ?? lot.recipeRevision ?? null, batches: Number(lot.params?.batches) || 0, createdAt: Number(lot.createdAt) || 0,
          requisitions: mixed.map((row) => ({ id: row.id, issuedAt: row.issuedAt ?? null, lines: (row.lines ?? []).map((line) => ({ materialCode: line.materialCode, stage: line.stage ?? 1, targetKg: share(line.targetKg, row), actualKg: share(line.actualKg, row), weighedAt: line.weighedAt ?? null })) })),
        };
      });
      return clone({
        prices: costPricesOut(actor).prices,
        materials: (rf.materials ?? []).map((row) => ({ code: row.code, name: row.name ?? "", category: row.category ?? "" })),
        recipes: (rf.recipes ?? []).map((row) => ({ id: row.id, revision: row.revision, status: row.status, productCode: row.productCode ?? null, batchKg: row.batchKg, items: row.items ?? [] })),
        lots,
      });
    },
    app_rf_audit({ p_limit } = {}) {
      requireActor("RF_FORBIDDEN");
      const limit = p_limit === undefined || p_limit === null ? 200 : p_limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) fail("RF_INVALID_PAYLOAD");
      return [...rfLoad().audit].reverse().slice(0, limit);
    },
    // ล้างข้อมูล RubberFlow ทดสอบ: เฉพาะ admin ตัวจริง · เวอร์ชันไม่ถูกตั้งกลับ epoch ใหม่ · งาน BOM ที่ผูก WO เดิมไว้ไม่ถูกแตะ
    app_sandbox_purge_rf() {
      // admin จริงเท่านั้น (NOT_AUTHORIZED) ที่อยู่ในโหมดทดสอบ (SANDBOX_NOT_ACTIVE) ตรงกับ app_sandbox_purge_rf
      if (roles.find((row) => row.id === ME.role_id)?.code !== "admin") fail("NOT_AUTHORIZED");
      if (!sandbox) fail("SANDBOX_NOT_ACTIVE");
      const current = rfLoad();
      const deleted = RF_LISTS.reduce((sum, list) => sum + current[list].length, 0);
      const { version, audit } = current;
      rfMaster = freshRf();
      rfMaster.version = version;
      rfMaster.audit = [...audit, { at: iso(now()), user: bomActor().name, action: "ล้างข้อมูล RubberFlow ทดสอบ", detail: `ลบ ${deleted} แถว`, entries: [] }];
      rfPersist();
      // ค่าแรง (อัตรา + เวลามาตรฐาน) ของโหมดทดสอบถูกลบด้วย เหมือนฐานข้อมูลลบ rf_labour_rates / rf_station_standards (ว่างแล้วไม่ใส่ตัวเลขสาธิตกลับ)
      labourStore = { rates: [], standards: [], deptRatesSeeded: true, rollupSeeded: true };
      labourPersist();
      // ราคาวัตถุดิบ (เคมี + ของซื้อ) และหมวดของซื้อของโหมดทดสอบถูกลบด้วย เหมือนฐานข้อมูลลบ rf_material_prices / rf_part_categories (ว่างแล้วไม่ใส่ราคาหรือหมวดสาธิตกลับ)
      costPrices = { rows: [], partsSeeded: true, categories: [], categoriesSeeded: true };
      costPersist();
      return { deleted };
    },
    // โหมดทดสอบ: ทำหน้าที่เป็นบัญชีทดสอบ — หน้าเว็บตั้ง state.employee เป็น persona ที่เลือก (ตัวแรกใช้แถวของผู้ใช้จำลองเอง ที่เหลือเป็นพนักงานของแต่ละแผนก)
    app_sandbox_status: () => {
      if (!sandbox) return null;
      return { active: true, persona: currentPersona(), personas: personaRows() };
    },
    app_sandbox_enter({ p_persona_id }) {
      if (!sandbox) fail("SANDBOX_NOT_AVAILABLE");
      const row = personaRows().find((item) => item.id === p_persona_id) ?? fail("PERSONA_NOT_FOUND");
      personaId = row.id;
      try { storage?.setItem?.(PERSONA_KEY, personaId); } catch { /* storage ปิดอยู่: เลือกได้ในหน้านี้เท่านั้น */ }
      return null;
    },
    // อนุมัติ/รับทราบขั้นกลางเลื่อน current_step อย่างเดียว ไม่มีแถวประวัติ (เหมือนฐานข้อมูลจริง ดู buildRequestTimeline ใน app.js)
    // ขั้นสุดท้าย ไม่อนุมัติ และขอข้อมูลเพิ่ม เปลี่ยนสถานะคำร้องและเพิ่มแถว request_status_history
    // หน้ารออนุมัติ (อนุมัติหลายรายการ) เรียก RPC นี้ทีละขั้นเช่นกัน
    app_approval_decision({ p_step_id, p_decision, p_comment }) {
      const step = findRow("approval_steps", p_step_id, "STEP_NOT_PENDING");
      const request = findRow("requests", step.request_id, "REQUEST_NOT_FOUND");
      const type = typeOf(request);
      if (step.status !== "pending") fail("STEP_NOT_PENDING");
      if (request.status !== "pending_approval" || step.step_order !== request.current_step) fail("STEP_NOT_CURRENT");
      if (step.approver_employee_id !== ME_ID) fail("NOT_AUTHORIZED");
      if (!["approved", "rejected", "more_info", "acknowledged"].includes(p_decision)) fail("INVALID_DECISION");
      if (p_decision === "acknowledged" && type.code !== "MANAGEMENT") fail("DECISION_NOT_ALLOWED");
      const comment = String(p_comment ?? "").trim();
      if (["rejected", "more_info"].includes(p_decision) && comment.length < 3) fail("COMMENT_REQUIRED");
      const at = stamp();
      Object.assign(step, { status: p_decision, acted_by: ME_ID, acted_at: at, comment: comment || null });
      if (["approved", "acknowledged"].includes(p_decision)) {
        const next = stepsOf(request.id).find((row) => row.step_order > step.step_order);
        if (next) { Object.assign(request, { current_step: next.step_order, updated_at: at }); return null; }
        Object.assign(request, { current_step: 0, approved_at: at });
        setStatus(request, type.uses_repair_workflow ? "pending_assign" : p_decision, comment, at);
        return null;
      }
      setStatus(request, p_decision, comment, at);
      return null;
    },
    app_resubmit_request({ p_request_id, p_comment }) {
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      if (request.status !== "more_info") fail("REQUEST_NOT_AWAITING_INFO");
      if (request.requester_id !== ME_ID) fail("NOT_AUTHORIZED");
      const step = stepsOf(request.id).find((row) => row.status === "more_info") ?? fail("STEP_NOT_FOUND");
      // ความเห็นเดิมของผู้อนุมัติอยู่จนกว่าจะตัดสินรอบใหม่ (ข้อความของรอบก่อนอยู่ใน note ของประวัติแล้ว)
      Object.assign(step, { status: "pending", acted_by: null, acted_at: null });
      request.current_step = step.step_order;
      setStatus(request, "pending_approval", String(p_comment ?? "").trim());
      return null;
    },
    app_edit_request({ p_request_id, p_changes }) {
      if (!p_changes || typeof p_changes !== "object" || Array.isArray(p_changes)) fail("INVALID_CHANGES");
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      if (request.requester_id !== ME_ID) fail("NOT_AUTHORIZED");
      const type = typeOf(request);
      if (type.code === "IT_REPAIR") fail("REQUEST_TYPE_NOT_EDITABLE");
      const steps = stepsOf(request.id);
      const repair = Boolean(type.uses_repair_workflow);
      if (request.status === "pending_approval") {
        if (steps.some((step) => step.status !== "pending" || step.acted_at)) fail("REQUEST_NOT_EDITABLE");
      } else if (request.status !== "more_info") fail("REQUEST_NOT_EDITABLE");
      if (repair && (request.assignee_id || db.request_technicians.some((row) => row.request_id === request.id))) fail("REQUEST_NOT_EDITABLE");
      const allowedTop = repair ? ["description", "needed_date", "is_urgent"] : ["title", "description", "details"];
      if (Object.keys(p_changes).some((key) => !allowedTop.includes(key))) fail("INVALID_CHANGES");

      let title = request.title, description = request.description, needed_date = request.needed_date, is_urgent = request.is_urgent, priority = request.priority;
      const details = { ...request.details };
      const old_values = {}, new_values = {}, oldDetails = {}, newDetails = {};
      if ("title" in p_changes) {
        if (typeof p_changes.title !== "string") fail("INVALID_TITLE");
        title = textInRange(p_changes.title, 3, 200, "INVALID_TITLE");
      }
      if ("description" in p_changes) {
        if (typeof p_changes.description !== "string") fail("INVALID_DESCRIPTION");
        description = textInRange(p_changes.description, 3, 5000, "INVALID_DESCRIPTION");
        if (repair) title = `${request.machine_name ?? ""} — ${description}`.trim().slice(0, 200);
      }
      if ("needed_date" in p_changes) {
        const value = p_changes.needed_date;
        if (value !== null && !(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)))) fail("INVALID_NEEDED_DATE");
        needed_date = value;
      }
      if ("is_urgent" in p_changes) {
        if (typeof p_changes.is_urgent !== "boolean") fail("INVALID_CHANGES");
        is_urgent = p_changes.is_urgent;
        priority = is_urgent ? "urgent" : "normal";
      }
      if ("details" in p_changes) {
        const patch = p_changes.details;
        if (!patch || typeof patch !== "object" || Array.isArray(patch)) fail("INVALID_DETAILS");
        const allowed = [...(Array.isArray(type.form_schema?.fields) ? type.form_schema.fields : []), ...Object.keys(request.details ?? {})].filter((key) => key !== "cc_other_note");
        for (const [key, raw] of Object.entries(patch)) {
          if (!allowed.includes(key) || typeof raw !== "string") fail("INVALID_DETAILS");
          const value = raw.trim();
          if (value.length > 2000) fail("INVALID_DETAILS");
          if ((value || null) !== ((request.details?.[key] ?? "") || null)) {
            oldDetails[key] = request.details?.[key] ?? null;
            newDetails[key] = value || null;
            if (value) details[key] = value; else delete details[key];
          }
        }
      }
      if (title !== request.title) { old_values.title = request.title; new_values.title = title; }
      if (description !== request.description) { old_values.description = request.description; new_values.description = description; }
      if ((needed_date ?? null) !== (request.needed_date ?? null)) { old_values.needed_date = request.needed_date ?? null; new_values.needed_date = needed_date ?? null; }
      if (Boolean(is_urgent) !== Boolean(request.is_urgent)) { old_values.is_urgent = Boolean(request.is_urgent); new_values.is_urgent = Boolean(is_urgent); }
      if (Object.keys(newDetails).length) { old_values.details = oldDetails; new_values.details = newDetails; }
      if (!Object.keys(new_values).length) fail("NO_CHANGES");

      const approved = steps.filter((step) => ["approved", "acknowledged"].includes(step.status));
      const after_step_name = request.status === "more_info" ? ([...approved].sort((left, right) => right.step_order - left.step_order)[0]?.step_name ?? null) : null;
      const at = stamp();
      Object.assign(request, { title, description, needed_date, is_urgent, priority, details, last_changed_by: ME_ID, updated_at: at });
      db.request_edits.push({ id: newId("request_edits"), request_id: request.id, edited_by: ME_ID, status_at_edit: request.status, after_step_name, old_values, new_values, created_at: at });
      const recipients = request.status === "pending_approval"
        ? steps.filter((step) => step.status === "pending").slice(0, 1).map((step) => step.approver_employee_id)
        : approved.map((step) => step.acted_by);
      [...new Set(recipients.filter((employeeId) => employeeId && employeeId !== ME_ID))].forEach((recipient_id) => db.notifications.push({
        id: newId("notifications"), recipient_id, request_id: request.id, title: `ผู้แจ้งแก้ไขรายละเอียดใบ ${request.request_no}`,
        body: `${request.request_no} · ${title}${request.status === "more_info" ? " · แก้ไขหลังที่ท่านอนุมัติแล้ว" : ""}`, action_url: `/requests/${request.id}`, read_at: null, created_at: at,
      }));
      return request.id;
    },
    // คำร้องทั่วไป (ไม่ใช่งานซ่อม): รับงาน approved → in_progress แล้วปิด in_progress → completed
    app_update_request_status({ p_request_id, p_status }) {
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      const type = typeOf(request);
      const allowed = { approved: "in_progress", in_progress: "completed" };
      if (type.uses_repair_workflow) fail("REPAIR_USES_OWN_WORKFLOW");
      if (type.code === "MANAGEMENT" && request.status === "approved") fail("REQUEST_ENDS_AT_DECISION");
      if (allowed[request.status] !== p_status) fail("INVALID_TRANSITION");
      if (p_status === "in_progress") request.assignee_id = ME_ID;
      if (p_status === "completed") request.completed_at = stamp();
      setStatus(request, p_status, null);
      return null;
    },
    app_reply_to_step_comment({ p_step_id, p_message }) {
      const step = findRow("approval_steps", p_step_id, "STEP_NOT_FOUND");
      db.request_comments.push({ id: newId("request_comments"), request_id: step.request_id, approval_step_id: step.id, author_id: ME_ID, body: textInRange(p_message, 1, 1000, "INVALID_MESSAGE"), created_at: stamp() });
      return null;
    },
    app_peek_request_number: ({ p_request_type_id }) => nextRequestNo(findRow("request_types", p_request_type_id, "INVALID_REQUEST_TYPE").prefix),
    app_create_request({ p_type_id, p_title, p_description, p_priority, p_details, p_cc_department_ids }) {
      const type = findRow("request_types", p_type_id, "INVALID_REQUEST_TYPE");
      if (!NEW_REQUEST_STEPS[type.code] || type.uses_repair_workflow) fail("INVALID_REQUEST_TYPE");
      return createRequest(type, {
        title: textInRange(p_title, 3, 200, "INVALID_TITLE"), description: textInRange(p_description, 3, 5000, "INVALID_DESCRIPTION"),
        priority: p_priority || "normal", details: p_details ?? {}, cc_department_ids: p_cc_department_ids ?? [],
      });
    },
    app_peek_repair_doc_number: () => nextRequestNo("MT"),
    app_create_repair_request({ p_department_id, p_machine_id, p_doc_type, p_description, p_is_urgent, p_needed_date, p_requester_name }) {
      const department = departments.find((row) => row.id === p_department_id && row.is_repair_site) ?? fail("DEPARTMENT_NOT_REPAIR_SITE");
      const machine = machines.find((row) => row.id === p_machine_id && row.department_id === department.id) ?? fail("MACHINE_NOT_FOUND");
      const description = textInRange(p_description, 3, 5000, "INVALID_DESCRIPTION");
      return createRequest(request_types.find((row) => row.code === "MT_REPAIR"), {
        title: `แจ้งซ่อม ${machine.code} ${description.slice(0, 60)}`, description, department_id: department.id,
        machine_id: machine.id, machine_code: machine.code, machine_name: machine.name, doc_type: p_doc_type || "repair",
        is_urgent: Boolean(p_is_urgent), priority: p_is_urgent ? "high" : "normal", needed_date: p_needed_date || null,
        requester_name: String(p_requester_name ?? "").trim() || personName(ME_ID),
      });
    },
    app_create_machine({ p_department_id, p_code, p_name }) {
      const code = textInRange(p_code, 2, 40, "INVALID_MACHINE_CODE");
      const existing = machines.find((row) => row.department_id === p_department_id && row.code.toLowerCase() === code.toLowerCase());
      if (existing) return { ...existing, existed: true };
      const machine = { id: newId("machines"), code, name: textInRange(p_name, 2, 120, "INVALID_MACHINE_NAME"), department_id: p_department_id, is_placeholder: false, is_active: true, sort_order: machines.length + 1 };
      machines.push(machine);
      return { ...machine, existed: false };
    },
    app_get_machine_repair_history: () => [],
    app_assign_repair_technician({ p_request_id, p_technician_ids, p_execution_plan, p_inspector_opinion, p_work_started_date, p_work_expected_date }) {
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      requireStatus(request, ["pending_assign", "assigned", "in_progress", "pending_verify", "completed"]);
      const ids = [...new Set(p_technician_ids ?? [])];
      if (!ids.length) fail("TECHNICIAN_REQUIRED");
      db.request_technicians = db.request_technicians.filter((row) => row.request_id !== request.id);
      ids.forEach((technician_id) => db.request_technicians.push({ id: newId("request_technicians"), request_id: request.id, technician_id }));
      Object.assign(request, {
        assignee_id: ids[0], execution_plan: p_execution_plan ?? request.execution_plan ?? null, inspector_opinion: p_inspector_opinion ?? request.inspector_opinion ?? null,
        work_started_date: p_work_started_date ?? null, work_expected_date: p_work_expected_date ?? null,
      });
      if (request.status === "pending_assign") setStatus(request, "assigned", null);
      return null;
    },
    app_start_repair_work({ p_request_id }) {
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      requireStatus(request, ["assigned"], "REQUEST_NOT_ASSIGNED");
      setStatus(request, "in_progress", null);
      return null;
    },
    app_save_repair_work_progress({ p_request_id, p_cause_analysis, p_parts_used_items }) {
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      requireStatus(request, ["in_progress"], "REQUEST_NOT_IN_PROGRESS");
      Object.assign(request, { cause_analysis: p_cause_analysis ?? null, parts_used_items: p_parts_used_items ?? [], updated_at: stamp() });
      return null;
    },
    app_finish_repair_work({ p_request_id, p_cause_analysis, p_parts_used_items }) {
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      requireStatus(request, ["in_progress"], "REQUEST_NOT_IN_PROGRESS");
      Object.assign(request, { cause_analysis: p_cause_analysis ?? null, parts_used_items: p_parts_used_items ?? [] });
      setStatus(request, "pending_verify", null);
      return null;
    },
    app_verify_repair({ p_request_id, p_result, p_note }) {
      const request = findRow("requests", p_request_id, "REQUEST_NOT_FOUND");
      requireStatus(request, ["pending_verify"], "REQUEST_NOT_PENDING_VERIFY");
      if (request.requester_id !== ME_ID) fail("NOT_AUTHORIZED");
      if (!["pass", "fail"].includes(p_result)) fail("INVALID_RESULT");
      if (p_result === "fail" && !String(p_note ?? "").trim()) fail("NOTE_REQUIRED");
      const at = stamp();
      if (p_result === "pass") request.completed_at = at;
      db.request_verifications.push({ id: newId("request_verifications"), request_id: request.id, result: p_result, note: p_note || null, verified_by: ME_ID, created_at: at });
      setStatus(request, p_result === "pass" ? "completed" : "assigned", p_note, at);
      return null;
    },
    // กระดานสถานะ (#/requests?view=board): ผู้ใช้จำลองเปิดได้ทุกใบ
    app_request_status_board({ p_status, p_search, p_limit }) {
      const search = String(p_search ?? "").trim().toLowerCase();
      return db.requests
        .filter((row) => !p_status || row.status === p_status)
        .filter((row) => !search || [row.request_no, row.title, row.machine_code, row.machine_name, row.requester_name].some((value) => String(value ?? "").toLowerCase().includes(search)))
        .sort((left, right) => compare(left.created_at, right.created_at, false))
        .slice(0, p_limit ?? 500)
        .map((row) => {
          const type = typeOf(row);
          const department = departments.find((item) => item.id === row.department_id);
          const waiting = row.status === "pending_approval" ? stepsOf(row.id).find((step) => step.step_order === row.current_step) : null;
          return {
            id: row.id, request_no: row.request_no, status: row.status, subject: row.title, type_code: type.code, type_name_th: type.name_th,
            uses_repair_workflow: type.uses_repair_workflow, department_code: department?.code ?? null, department_name: department?.name_th ?? null,
            is_urgent: row.is_urgent, requester_name: row.requester_name, submitted_at: row.submitted_at, last_changed_at: row.updated_at, work_expected_date: row.work_expected_date ?? null,
            waiting_on: waiting ? `${waiting.step_name} (${personName(waiting.approver_employee_id)})` : null, can_open: true,
          };
        });
    },
  };

  function rpc(name, args = {}) {
    const handler = RPC[name];
    if (!handler) {
      warnOnce(`rpc:${name}`, `[pilot harness] Supabase จำลองไม่มี RPC "${name}" — คืน null`);
      return ok(null);
    }
    try { return ok(clone(handler(args ?? {}))); } catch (error) { return failed(error); }
  }

  // ไฟล์แนบ: signed URL ของภาพย่อ (<path>.thumb…) ใช้ภาพเดียวกับไฟล์ต้นทาง
  function fileUrl(bucket, path) {
    const key = `${bucket}/${path}`;
    if (files.has(key)) return files.get(key);
    const seeded = [...files.keys()].find((stored) => path === stored || path.startsWith(stored));
    return seeded ? files.get(seeded) : null;
  }
  const storageBucket = (bucket) => ({
    upload(path, file) {
      // บัคเก็ตของใบสั่งงาน IT เขียนทับไม่ได้ (upsert: false) เหมือน Storage จริง: path ซ้ำ = 409
      if (bucket.startsWith("itwo-") && objectKeys.has(`${bucket}/${path}`)) return Promise.resolve({ data: null, error: Object.assign(new Error("The resource already exists"), { statusCode: "409" }) });
      objectKeys.add(`${bucket}/${path}`);
      objectMimes.set(`${bucket}/${path}`, file?.type || null); // Storage จริงจดชนิดจาก file.type ของไฟล์ที่ส่ง (ไม่ใช้ options.contentType เมื่อส่ง File/Blob)
      if (objectUrl && file) files.set(`${bucket}/${path}`, objectUrl(file));
      return ok({ path });
    },
    createSignedUrl: (path) => ok({ signedUrl: fileUrl(bucket, path) }),
    createSignedUrls: (paths) => ok((paths ?? []).map((path) => ({ path, signedUrl: fileUrl(bucket, path), error: fileUrl(bucket, path) ? null : "Object not found" }))),
    remove(paths) {
      for (const path of paths ?? []) { objectKeys.delete(`${bucket}/${path}`); objectMimes.delete(`${bucket}/${path}`); files.delete(`${bucket}/${path}`); }
      return ok((paths ?? []).map((path) => ({ name: path })));
    },
  });

  const session = { access_token: "mock", user: { id: ME.auth_user_id, email: ME.email } };
  const client = {
    from: query,
    rpc,
    auth: {
      getSession: () => ok({ session }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: () => ok(null), refreshSession: () => ok({ session }), setSession: () => ok({ session }),
    },
    storage: { from: storageBucket },
    functions: { invoke: () => ok(null) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel() {},
  };
  // rf.edit: ใช้ในเทสต์เท่านั้น แก้ข้อมูล RubberFlow ของฐานข้อมูลจำลองตรงๆ (ใช้สร้างข้อมูลเก่า เช่นใบเบิกที่ค้าง weighing ซึ่งคำสั่งปัจจุบันสร้างไม่ได้แล้ว) · ผู้แก้ต้องประทับเวอร์ชันเอง
  // bom.edit: แบบเดียวกันกับข้อมูล BOM (เช่นตั้งใบเป็น completed ตรงๆ เหมือน pgTAP)
  return { client, db, rf: { edit: (change) => { change(rfLoad()); rfPersist(); } }, bom: { edit: (change) => { change(bomLoad()); bomPersist(); } } };
}

// ติดตั้งในหน้า: ไม่ลงทะเบียน service worker, fetch ข้าม origin ทุกตัว (Supabase Edge Function, Google Apps Script ที่เขียนชีตสำรอง ฯลฯ)
// ได้คำตอบว่างแทน หน้าจำลองจึงไม่ส่งอะไรออกนอกเครื่อง แล้วแทน window.supabase ด้วย client จำลอง (?empty=1 = ไม่มีคำร้องเลย)
// options.sandbox = เปิดโหมดทดสอบโดยไม่ต้องมี ?sandbox=1 (หน้า /harness/ ที่ไม่มี URL ของ pilot-shell)
export function installMockSupabase(win, create, options = {}) {
  Object.defineProperty(win.navigator, "serviceWorker", { value: { register: () => Promise.resolve(), getRegistration: () => Promise.resolve(undefined), ready: new Promise(() => {}), addEventListener: () => {} } });
  const realFetch = win.fetch.bind(win);
  win.fetch = (input, init) => {
    let sameOrigin = false;
    try { sameOrigin = new win.URL(String((input && input.url) || input), win.location.href).origin === win.location.origin; } catch { sameOrigin = false; }
    return sameOrigin ? realFetch(input, init) : Promise.resolve(new win.Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
  };
  const params = new win.URLSearchParams(win.location.search);
  const { client } = create({
    empty: params.has("empty"),
    // ?ncr=1 = สถานการณ์ NCR อย่างเดียว · ?as=e5 = เข้าระบบเป็นพนักงานจำลองคนนั้น
    ncr: params.has("ncr") || params.has("ncrlab"),
    // ?ncrlab=1 = สถานการณ์ NCR + NCR ที่ระบุล็อตยาง + ผล MDR ของล็อตนั้น เข้าระบบเป็นผู้ดูแลระบบ (e12) · ?ncrlab=1&as=e5 = บทบาทอื่น (ไม่เห็นการ์ดผล Lab)
    ncrLab: params.has("ncrlab"),
    // ?master=1 = ผู้ใช้จำลองเป็นบัญชี master เห็นหน้า #/master
    master: params.has("master"),
    as: params.get("as"),
    // ?real=rb = นอกโหมดทดสอบ ผู้ใช้จำลองเป็นพนักงานจริงของแผนก RB (รหัสเดียวกับบัญชีทดสอบ: pp rbh gr st sr wh whh qa pk pt bg)
    real: params.get("real"),
    // ?rfdemo=1 = ฐานข้อมูลจำลองของ RubberFlow ที่ยังว่าง เริ่มด้วยชุดสาธิตของ modules/rubberflow-seed.js (สูตร DEMO-W01 ใบเบิก ล็อตผสม)
    rfDemo: params.has("rfdemo"),
    // ?rffix=1&as=persona-rbh (หรือ persona-rb) คู่กับ ?sandbox=1 = ชุดสาธิตของ RubberFlow + เปิดเป็นบัญชีทดสอบนั้น: ดูปุ่มแก้ไข / ยกเลิกของหัวหน้า RB (batch 1)
    rfFix: params.has("rffix"),
    // ?rfmix=1&as=persona-rbh (หรือ persona-rb) คู่กับ ?sandbox=1 = ชุดสาธิตของ RubberFlow + ใบเบิกหลายชุดที่ผสมทีละชุด (หนึ่งล็อตผสมต่อหนึ่งชุดผสม)
    rfMix: params.has("rfmix"),
    // ?rfcure=1&as=persona-rbh (หรือ persona-rb / persona-qah) คู่กับ ?sandbox=1 = ชุดสาธิตของ RubberFlow + งานรออบของรหัสยางที่ใบมาตรฐานมี HCM / Oven อย่างเดียว / ไม่มีใบ / หลายสี และใบเบิกเกินใบสั่งผลิต
    rfCure: params.has("rfcure"),
    // ?rfflow=1&as=persona-rb (หรือ persona-rbh / persona-qah) คู่กับ ?sandbox=1 = งานครบทุกขั้นตามใบมาตรฐาน: มีใบ ไม่มีใบ หลายสี ไม่ผสมสี
    rfFlow: params.has("rfflow"),
    // ?rffloor=15&as=persona-rb (หรือ persona-rbh / persona-qah) คู่กับ ?sandbox=1 = คิวหน้างานของ RubberFlow (ตัวเลข = จำนวนงาน · เปลี่ยนตัวเลข = สร้างใหม่ทั้งชุด)
    rfStd: params.has("rfstd") ? params.get("rfstd") : null,
    rfFloor: params.has("rffloor") ? Math.max(0, Math.min(200, Number(params.get("rffloor")) || 0)) : null,
    // ?bomdemo=1 = ฐานข้อมูลจำลองของ BOM ที่ยังว่าง เริ่มด้วยชุดสาธิตของ modules/bom-seed.js (ชิ้นงาน BOM ใบสั่งผลิต เป้าพร้อมจำนวนคน)
    bomDemo: params.has("bomdemo"),
    // ?ganttdemo=1 = ชุดสาธิตของ ?bomdemo=1 + ใบสาธิตแผนผลิต (ช้า / เสี่ยง / PT-BG คู่ขนาน) + วันหยุดบริษัทข้างหน้า · เปิดที่ #/pp?p=gantt
    ganttDemo: params.has("ganttdemo"),
    // ?srscale=300 = ชุดสาธิตของ BOM + ล็อตยางเส้นยาวเพิ่มราว 300 ล็อตในหลายช่อง (ดู #/sr?tab=stock ที่ปริมาณจริง) · ใช้คู่กับ ?bomdemo=1 หรือ ?ganttdemo=1
    srScale: Math.max(0, Math.min(2000, Number(params.get("srscale")) || 0)),
    // ?flowscale=300 = ชุดสาธิตของ BOM + ใบสั่งผลิตสมมติ 300 ใบทุกแผนก (กระดานสถานะ / ผังสายการผลิต ที่ปริมาณจริง: #/pp?p=gantt&gv=board) · ใช้ได้โดยไม่ต้องมี ?bomdemo=1
    flowScale: Math.max(0, Math.min(2000, Number(params.get("flowscale")) || 0)),
    // ?mdrtrend=1 = ชุดสาธิตของสัญญาณแนวโน้มใน MNP LAB · MDR (สูตร DEMO-SHIFT / TREND / EDGE / OK / FEW และกราฟช่วงอ้างอิง DEMO-DROP / OUTLIER / 1DAY / SET ของ F1) · เปิดที่ #/lab?module=mdr&part=F1
    mdrTrendDemo: params.has("mdrtrend"),
    // ?mdrcure=1 = ชุดสาธิตของคอลัมน์ เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง · เวลาทดสอบแนะนำ ของรายการสูตร (สูตร CURE-* ของ F1 และ F2) · เปิดที่ #/lab?module=mdr&part=F1
    mdrCureDemo: params.has("mdrcure"),
    sandbox: Boolean(options.sandbox) || new win.URLSearchParams(win.location.search).has("sandbox"),
    // ?itwo=1 (ใช้คู่กับ ?sandbox=1) = ฐานข้อมูลจำลองของใบสั่งงาน IT + persona SBX-IT-*
    itwo: params.has("itwo") || Boolean(options.itwo),
    storage: (() => { try { return win.localStorage; } catch { return null; } })(),
    warn: (message) => win.console.warn(message),
    objectUrl: (file) => win.URL.createObjectURL(file),
  });
  win.supabase = { createClient: () => client };
}

export function mockSupabaseScript({ sandbox = false, itwo = false } = {}) {
  // createItwoMock ฉีดเป็นซอร์สก่อน createMockSupabase (ในเบราว์เซอร์ไม่มี import) · Node ใช้ตัวที่ import ไว้ด้านบน
  return `(() => {\n${createItwoMock.toString()}\n${addFlowDemo.toString()}\n${createMockSupabase.toString()}\n(${installMockSupabase.toString()})(window, createMockSupabase, ${JSON.stringify({ sandbox, itwo })});\n})();\n`;
}
