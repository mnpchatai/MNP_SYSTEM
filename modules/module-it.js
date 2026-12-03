// โมดูลใบแจ้งซ่อม IT (IT_REPAIR) ของ Pilot Web
//
// แยกไฟล์จาก app.js เพราะ flow งานของ IT ไม่เหมือนใบแจ้งซ่อม MT แต่ยังสร้างคำร้องผ่านหน้า
// "สร้างคำร้องใหม่" และฟังก์ชันส่งคำร้องกลางใน app.js เหมือนโมดูลอื่น ไฟล์นี้โหลดก่อน app.js
// (ดู index.html) แล้วลงทะเบียนตัวเองไว้ใน window.MNP_REQUEST_MODULES ให้ app.js อ่าน
//
// สถานะตอนนี้: เปิดใช้แล้วด้วย flow คำร้องทั่วไป (20261001050000_enable_it_repair_module.sql)
// - สร้างผ่าน app_create_request -> หัวหน้าแผนกผู้แจ้ง -> ผู้จัดการแผนก IT -> อนุมัติแล้ว
//   -> ผู้ปฏิบัติงานกดเริ่มดำเนินการ/เสร็จสิ้นเหมือนคำร้องทั่วไป
// - การ์ดจะแสดงเมื่อ enabled และ request_types.IT_REPAIR เป็น is_active ทั้งคู่ — ฐานข้อมูล
//   เป็นตัวตัดสินจริง RPC สร้างคำร้องปฏิเสธประเภทที่ไม่ active
// - ปลดระวางแล้ว 03/12/2026: ไม่รับใบใหม่จากหน้าเว็บ (retired/retiredTo ด้านล่าง) ใบเดิมยังทำงานต่อได้ · ใช้ใบแจ้งซ่อมคอมพิวเตอร์ (itrp) แทน
// - เมื่อกำหนด flow เฉพาะของ IT แล้ว ให้เพิ่ม RPC/สถานะใน migration ใหม่ + test ใน
//   supabase/tests/database/ แล้วค่อยเพิ่ม hook ของ flow ที่นี่
//
// คู่กับฝั่ง Next.js: src/lib/request-modules/module-it.ts — แก้ที่หนึ่งให้แก้อีกที่ให้ตรงกัน
// ยกเว้นเรื่องเดียวที่ต่างกันโดยตั้งใจ: การย้ายการ์ดไปอยู่ใต้เมนู "ระบบสำนักงาน › ไอทีซัพพอร์ต (IT)" (hideFromOverview/navPath/parentLink ด้านล่าง)
// ทำเฉพาะ Pilot Web ฝั่ง Next.js ยังแสดงการ์ดใบแจ้งซ่อม IT ในภาพรวมคำร้องเหมือนเดิม จนกว่าเจ้าของจะสั่งให้ตาม
(function registerItRepairModule() {
  const IT_REPAIR_FIELDS = [
    { name: "asset_code", label: "รหัสอุปกรณ์/ทรัพย์สิน IT", placeholder: "เช่น NB-0123" },
    { name: "location", label: "สถานที่", placeholder: "อาคาร / แผนก / โต๊ะ" },
    { name: "impact", label: "ผลกระทบ", placeholder: "กระทบงานหรือผู้ใช้กี่คน" },
  ];

  const modules = (window.MNP_REQUEST_MODULES ??= {});
  modules.IT_REPAIR = {
    code: "IT_REPAIR",
    enabled: true,
    label: "ใบแจ้งซ่อม IT",
    // จานสีของโมดูล (data-module ใน styles.css)
    palette: "it",
    // ซ่อนเฉพาะการ์ดบนหน้าภาพรวม "คำร้อง" (ทางเข้าย้ายไปที่ ระบบสำนักงาน > ไอทีซัพพอร์ต (IT) ดู modules/module-office.js)
    // ไม่ใช่ standalone: โมดูลยังอยู่ในเครื่องคำร้องกลาง รายการ/ฟอร์ม/แจ้งเตือน/ลิงก์เก่าทำงานเหมือนเดิม
    hideFromOverview: true,
    // ปลดระวางการสร้างใบใหม่ (เจ้าของสั่ง 03/12/2026): หน้า "สร้างคำร้อง" ไม่แสดงประเภทนี้ และลิงก์สร้างใบ IT_REPAIR พาไปใบแจ้งซ่อมคอมพิวเตอร์ของระบบสำนักงาน (itrp)
    // ใบ IT_REPAIR เดิมยังเปิดดู/อนุมัติ/ติดตาม/ยกเลิกได้ตามเดิม · ไม่ปิด request_types.is_active เพราะ RLS ของตาราง (is_active) จะทำให้ embed ประเภทของใบเดิมเป็น null
    retired: true,
    retiredTo: "#/office?module=repair",
    // หน้ารายการ/ฟอร์ม/รายละเอียดของประเภทนี้ไฮไลต์เมนู navPath และลิงก์ "ย้อนกลับ" ไปที่ parentLink แทนหน้าภาพรวมคำร้อง
    navPath: "office",
    parentLink: { href: "#/office?module=it-support", label: "ไอทีซัพพอร์ต (IT)" },
    // ฟิลด์เฉพาะของ IT — ใช้ class detail-field เพื่อให้ฟังก์ชันส่งคำร้องกลางเก็บลง details เอง
    renderFields({ escapeHtml }) {
      return IT_REPAIR_FIELDS.map((field) => `<div class="field"><label for="detail-${field.name}">${escapeHtml(field.label)}</label><input class="input detail-field" id="detail-${field.name}" name="${field.name}" placeholder="${escapeHtml(field.placeholder)}" maxlength="500"></div>`).join("");
    },
  };
})();
