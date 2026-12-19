// โมดูลสต็อกสินค้า #/stock — เมนูกลุ่ม "โรงงาน" ในโหมดทดสอบเท่านั้น (ลงทะเบียนใน window.MNP_REQUEST_MODULES เหมือน ต้นทุนการผลิต: ไม่ใช่แผนก จึงไม่มีรหัสแผนก)
// เมนูเห็นเฉพาะแผนก WH (ทุกตำแหน่ง) ผู้ดูแลระบบ และผู้จัดการทั่วไป/ผู้จัดการโรงงาน/ผู้ช่วยผู้จัดการโรงงาน (ทุกคนที่เห็นบันทึกได้ ตาม 20270225010000) — modules/stock-rules.js canSee · แผนกอื่นไม่เห็น
// หน้าทั้งหมดอยู่ใน modules/stock-pages.js และไฟล์ stock-goods / stock-docs / stock-reports / stock-admin (โหลดก่อนไฟล์นี้) · การซ่อนเมนูเป็นแค่ UX สิทธิ์จริงตัดสินที่ฐานข้อมูล (STK_FORBIDDEN)
(function registerStockModule() {
  const F = window.MNP_FACTORY;
  const pages = window.MNP_STOCK_PAGES;
  const rules = window.MNP_STOCK_RULES;
  const code = rules.MODULE_CODE;
  const modules = (window.MNP_REQUEST_MODULES ??= {});
  if (modules[code]) throw new Error(`โมดูล ${code} ลงทะเบียนแล้ว`);
  modules[code] = {
    code, enabled: true, standalone: true, sandbox: true, label: pages.LABEL, palette: "stock",
    navAllowed: (employee) => employee?.isSandbox === true && rules.canSee(employee),
    nav: [{ path: pages.ROUTE, label: pages.LABEL, icon: window.MNP_UI_ICONS?.icon?.(pages.ICON) ?? "", sandboxOnly: true, group: F.FACTORY_GROUP, subnav: pages.subnav }],
    pages: { [pages.ROUTE]: (params) => pages.render(params) },
    // ข้อความผิดพลาดของฐานข้อมูลที่ friendlyError ของ app.js ใช้เมื่อหน้าอื่นเรียกใช้โดยตรง (ส่วนใหญ่ stock-data.js แปลงเองแล้ว)
    errorMessages: {
      STK_FORBIDDEN: rules.errorText({ message: "STK_FORBIDDEN" }), STK_STALE: rules.errorText({ message: "STK_STALE" }), STK_CANCELLED: rules.errorText({ message: "STK_CANCELLED" }),
      STK_NOT_DRAFT: rules.errorText({ message: "STK_NOT_DRAFT" }), STK_TEST_MODE_ONLY: rules.errorText({ message: "STK_TEST_MODE_ONLY" }), STK_GOODS_HAS_STOCK: rules.errorText({ message: "STK_GOODS_HAS_STOCK" }),
    },
  };
})();
