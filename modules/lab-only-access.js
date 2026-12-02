// นโยบายฝั่งหน้าเว็บของบัญชีที่เห็นเฉพาะ MNP LAB (MNPLAB001, MNPLAB002)
// รายชื่อ ID ที่ตัดสินจริงอยู่ที่ฐานข้อมูลที่เดียว (private.lab_only_employee_nos) บัญชีที่ล็อกอินถามผ่าน RPC app_lab_only
// แล้วเก็บเป็น employee.labOnly ไฟล์นี้ตัดสินแค่ว่าหน้าไหน/เมนูไหนยังแสดงให้บัญชีนั้น ซึ่งเป็น UX ล้วน
// ข้อยกเว้นเดียว: EMPLOYEE_NOS ใช้ซ่อนบัญชีเหล่านี้จากรายชื่อ "ผู้รับผิดชอบ/ผู้ตอบ" ของหน้า NCR ให้ตรงกับที่ฐานข้อมูลไม่ส่งแจ้งเตือนให้
// (หน้าเว็บถามรายชื่อของคนอื่นจากฐานข้อมูลไม่ได้) scripts/tests/lab-only-access.test.mjs ตรวจว่ารายชื่อนี้ตรงกับ migration เสมอ
// ตัวบังคับจริงคือฐานข้อมูล (supabase/migrations/20261019005000_lab_only_accounts.sql: RPC ทุกตัวและทุกตารางปฏิเสธบัญชีนี้)
(function () {
  const HOME = "lab";
  // หน้าที่เปิดได้: MNP LAB ข้อมูลส่วนตัวของตนเอง และอบรมการทำงาน (#/training ทุกคนเห็น เจ้าของระบบกำหนด 2026-12-02 · ฐานข้อมูลอนุญาต app_training_* ให้บัญชีนี้ใน private.lab_only_allowed_functions()) (ลิงก์ตั้งรหัสผ่านทำงานก่อนล็อกอิน จึงไม่ผ่านด่านนี้)
  const ROUTES = new Set(["lab", "profile", "training"]);
  // โมดูลที่เมนูข้างยังแสดง (ตรงกับ code ที่โมดูลลงทะเบียนใน window.MNP_REQUEST_MODULES)
  const MODULE_CODES = new Set(["MNP_LAB", "TRAINING"]);

  // ต้องตรงกับ private.lab_only_employee_nos() (employee_no เก็บเป็นตัวพิมพ์ใหญ่)
  const EMPLOYEE_NOS = Object.freeze(["MNPLAB001", "MNPLAB002"]);

  const isLabOnly = (employee) => employee?.labOnly === true;
  const isLabOnlyEmployeeNo = (employeeNo) => EMPLOYEE_NOS.includes(String(employeeNo ?? "").toUpperCase());
  const routeAllowed = (path) => ROUTES.has(path);
  const moduleAllowed = (code) => MODULE_CODES.has(code);

  const api = { HOME, EMPLOYEE_NOS, isLabOnly, isLabOnlyEmployeeNo, routeAllowed, moduleAllowed };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.MNP_LAB_ONLY = api;
})();
