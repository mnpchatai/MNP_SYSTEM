// Shared navigation for the Pilot request center. Filters never grant data access.
(function () {
  const FILTER_KEYS = ["type", "scope", "status", "view", "q", "ncrStatus", "dept"];
  function url(params, changes = {}) {
    const next = new URLSearchParams();
    // The department filter belongs to one module's list; switching module must not carry it over.
    const typeChanged = Object.prototype.hasOwnProperty.call(changes, "type") && changes.type !== params.get("type");
    for (const key of FILTER_KEYS) {
      if (key === "dept" && typeChanged && !Object.prototype.hasOwnProperty.call(changes, "dept")) continue;
      const value = Object.prototype.hasOwnProperty.call(changes, key) ? changes[key] : params.get(key);
      if (value && (value !== "all" || key === "type" || key === "ncrStatus")) next.set(key, value);
    }
    if (changes.mode === "create") {
      next.set("mode", "create");
      // The list filter and the type being created are separate choices.
      const createType = Object.prototype.hasOwnProperty.call(changes, "createType") ? changes.createType : params.get("createType");
      if (createType) next.set("createType", createType);
    }
    return `#/requests${hasParams(next) ? `?${next}` : ""}`;
  }
  // URLSearchParams.size is missing before Safari 17 / Chrome 113, so test the serialized query.
  function hasParams(params) {
    return params.toString() !== "";
  }
  function statusList(params, known) {
    return (params.get("status") ?? "all").split(",").filter((value) => value !== "all" && known.includes(value));
  }
  function pendingStatuses(code) {
    if (code === "NCR_CAR") return ["awaiting_disposition", "awaiting_response", "awaiting_followup", "awaiting_signoff", "awaiting_info"];
    const common = ["pending_approval", "more_info"];
    // ใบคำร้องถึงฝ่ายบริหารจบที่มติ in_progress มีได้เฉพาะใบเก่าที่เคยถูกรับงานไปก่อนปิดขั้นนั้น ยังต้องนับว่าค้าง
    return code === "MANAGEMENT" ? [...common, "in_progress"] : [...common, "approved", "pending_assign", "assigned", "in_progress", "pending_verify"];
  }
  // The main menu always opens the module overview: an explicit type=all skips the module
  // remembered for bare #/requests links, and survives the page's own URL rewrite unchanged.
  function overviewUrl() {
    return url(new URLSearchParams(), { type: "all" });
  }
  function createUrl(params) {
    const type = params.get("type");
    return type && type !== "all" ? url(params, { mode: "create", createType: type }) : null;
  }
  // การ์ดบนหน้าภาพรวมคำร้อง: ซ่อนประเภทที่โมดูลประกาศ hideFromOverview (ใบแจ้งซ่อม IT ย้ายไปอยู่ใต้ ระบบสำนักงาน > IT SUPPORT)
  // ซ่อนเฉพาะการ์ดบนภาพรวมเท่านั้น: หน้ารายการ ฟอร์ม แจ้งเตือน และลิงก์เก่าของประเภทนั้นยังทำงานเหมือนเดิม จึงอย่ากรอง types ตัวอื่นด้วยฟังก์ชันนี้
  // moduleOf(code) คืนข้อมูลโมดูลที่ลงทะเบียนไว้ (หรือ null)
  function overviewTypes(types, moduleOf) {
    return (types ?? []).filter((type) => moduleOf(type?.code)?.hideFromOverview !== true);
  }
  // ปลดระวางการ "สร้างใบใหม่" ของประเภทที่โมดูลประกาศ retired: true และ retiredTo: "<hash ปลายทาง>" (ใช้กับใบแจ้งซ่อม IT เดิม → ใบแจ้งซ่อมคอมพิวเตอร์ของระบบสำนักงาน)
  // เจาะจงเฉพาะประเภทที่ประกาศ: ไม่มีธง = พฤติกรรมเดิมทุกอย่าง · ใบเดิมของประเภทนั้นยังเปิดดู อนุมัติ ติดตาม ยกเลิกได้ตามเดิม (ไม่แตะรายการ/รายละเอียด/แจ้งเตือน)
  const isRetired = (type, moduleOf) => moduleOf(type?.code)?.retired === true;
  // รายการประเภทที่เลือกสร้างใบใหม่ได้ (หน้า "สร้างคำร้อง") ตัดประเภทที่ปลดระวางออก
  function creatableTypes(types, moduleOf) {
    return (types ?? []).filter((type) => !isRetired(type, moduleOf));
  }
  // ถ้า createType ชี้ประเภทที่ปลดระวางและมี retiredTo ให้คืนปลายทางที่ต้องพาไปแทน ไม่งั้นคืน null
  function retiredCreateTarget(types, createType, moduleOf) {
    const type = createType ? (types ?? []).find((item) => item.id === createType) : null;
    const target = type && isRetired(type, moduleOf) ? moduleOf(type.code)?.retiredTo : null;
    return typeof target === "string" && target.startsWith("#/") ? target : null;
  }
  const api = { url, hasParams, statusList, pendingStatuses, createUrl, overviewUrl, overviewTypes, isRetired, creatableTypes, retiredCreateTarget };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.MNP_REQUEST_CENTER = api;
})();
