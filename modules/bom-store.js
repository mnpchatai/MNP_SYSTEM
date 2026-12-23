// BOM รายแผนก (โหมดทดสอบ) — เมนู บทบาท และที่เก็บ state (แบบเดียวกับ modules/rubberflow-store.js)
// สองโหมด: (1) ไม่ส่ง remote = ทั้งชุดอยู่ใน localStorage ของเบราว์เซอร์นี้ (ข้อมูลสาธิต + บทบาทสาธิต 8 คน ใช้ใน Node เทสต์)
// (2) ส่ง remote = ข้อมูลทั้งหมด (ชิ้นงาน BOM สี ชุดสี แพ็กเกจ สูตรยาง ขั้นตอนผลิต routing ลูกค้า ใบสั่งผลิต PI และงานรายแผนก) อยู่ใน Supabase ผ่าน app_bom_master (โหลดครั้งแรก)
// app_bom_save_master (บันทึก คืนส่วนต่างที่เปลี่ยนตั้งแต่เวอร์ชันฐาน) และ app_bom_master_since (ตามทัน) · ชนกันรายระเบียน ไม่ใช่ทั้งชุด
// บันทึกการใช้งานอ่านจาก app_bom_audit (store ส่งรายการของแต่ละคำสั่งไปกับการบันทึก) · ไม่มีอะไรของ BOM เก็บใน localStorage อีก ผู้ใช้คือบัญชีทดสอบ (persona) ของ admin (personaUser)
// บทบาทเป็นแค่ตัวซ่อน/แสดงเมนูและปุ่ม สิทธิ์จริงตัดสินที่ฐานข้อมูล · ทุก action เดินผ่าน run() ที่ clone state ก่อน แล้วบันทึกเฉพาะเมื่อกฎผ่าน
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const STATE_KEY = "mnp-bom-v1";
  const USER_KEY = "mnp-bom-user";
  // v1 = รุ่นที่มีขั้นอนุมัติ (PR #246) · v2 = จุดสร้างจุดเดียว ไม่มีอนุมัติ: ร่าง/รออนุมัติค้างถูกตัดทิ้งตอน migrate
  // v3 = สี ชุดสี และแพ็กเกจเป็นข้อมูล (colors / colorSets / packages)
  // v4 = โครงสร้างสินค้า (จำลอง): ขั้นตอนผลิตมาตรฐาน (processes) และขั้นตอนผลิตต่อชิ้นงาน (routings)
  // v5 = บรรทัด BOM ทุก revision เรียงตามผังงานบริษัท (rules.sortLinesByFlow) ข้อมูลที่นำเข้าจาก Excel ก่อนหน้านี้จึงไม่ค้างลำดับของชีต
  // v6 = ขั้นตอน GR ตาม Grinding-GR 9 ขั้น: รหัส GR เดิม (GR-01..04, GR-CUT ฯลฯ) ย้ายเลขใน processes และ routings
  const STATE_VERSION = 6;
  // รหัส GR เดิม → รุ่น 6 (ทั้งชุด #268 GR-01..04 และชุดก่อนนั้น GR-CUT ฯลฯ ที่ยังค้างในเบราว์เซอร์)
  // คัดแยกไม่อยู่ในลำดับของ Grinding-GR จึงเป็นขั้นของผู้ใช้ GR-10 ต่อท้ายเจาะ
  const GR_V6_CODES = Object.freeze({ "GR-01": "GR-04", "GR-02": "GR-05", "GR-03": "GR-06", "GR-04": "GR-10", "GR-CUT": "GR-04", "GR-GLUE": "GR-05", "GR-GRIND": "GR-06", "GR-DRL": "GR-09", "GR-SORT": "GR-10" });
  const GR_V5_NAMES = Object.freeze({ "GR-01": "ตัดยาง", "GR-02": "ทากาว", "GR-03": "เจียร์แปรรูป", "GR-CUT": "ตัดชิ้นยาง", "GR-GLUE": "ทากาว", "GR-GRIND": "เจียร", "GR-DRL": "เจาะรู" });

  const MODULES = Object.freeze([
    { id: "dashboard", label: "ภาพรวม BOM", group: "ภาพรวม" },
    { id: "build", label: "สร้าง BOM", group: "BOM" },
    { id: "items", label: "ค้นหาชิ้นงาน / ประวัติ BOM", group: "BOM" },
    { id: "product", label: "สินค้า 1 ตัว → งานทุกแผนก", group: "BOM" },
    { id: "structure", label: "โครงสร้างสินค้า (ลำดับผลิต/เวลา)", group: "BOM" },
    { id: "variants", label: "ชุดสี / แพ็กเกจ", group: "BOM" },
    { id: "compounds", label: "สูตรยาง ↔ RubberFlow", group: "BOM" },
    { id: "import", label: "นำเข้าจาก Excel", group: "BOM" },
    { id: "check", label: "ตรวจข้อมูล", group: "BOM" },
    { id: "orders", label: "ใบสั่งผลิต (PI)", group: "ผลิต" },
    { id: "customers", label: "ลูกค้า", group: "ผลิต" },
    { id: "count", label: "นับคงคลังตามใบ", group: "ผลิต" },
    { id: "jobs", label: "งานของแผนก", group: "ผลิต" },
    { id: "gantt", label: "แผนผลิต", group: "ผลิต" },
    { id: "audit", label: "บันทึกการใช้งาน", group: "ผลิต" },
    // หน้าโครงใหม่ (modules/bom-hub.js): เมนูหลัก 4 อัน · หน้าเดิมข้างบนยังเปิดได้จากลิงก์ในหน้าเหล่านี้ แต่ไม่อยู่ในเมนูแล้ว
    { id: "find", label: "สินค้า", group: "งานหลัก" },
    { id: "setup", label: "ข้อมูลตั้งต้น", group: "งานหลัก" },
  ].map((entry) => Object.freeze(entry)));
  const MODULE_IDS = Object.freeze(MODULES.map((entry) => entry.id));
  const GROUPS = Object.freeze([...new Set(MODULES.map((entry) => entry.group))]);
  // เมนูที่แสดง (เรียงตามนี้) และหน้าที่อยู่ใต้แต่ละเมนู: หน้าที่ไม่อยู่ในเมนูทำให้เมนูแม่ของมันเป็นตัวที่เลือกอยู่
  const NAV = Object.freeze(["find", "orders", "gantt", "setup"]);
  // คลังของซื้อ (นับ สต็อกขั้นต่ำ ประวัติ) อยู่ที่โมดูลคลังวัตถุดิบ (ST) #/st ที่เดียว (โรงงานขั้น 3) · ลิงก์เก่า p=stock เปลี่ยนที่อยู่ไปที่นั่น (module-bom.js)
  const SETUP_PAGES = Object.freeze(["import", "variants", "compounds", "customers", "count", "check", "audit"]);
  const NAV_PARENT = Object.freeze({ find: "find", dashboard: "find", build: "find", items: "find", product: "find", structure: "find", orders: "orders", count: "orders", jobs: "orders", setup: "setup", ...Object.fromEntries(SETUP_PAGES.map((id) => [id, "setup"])) });
  const navLabel = (id) => (id === "orders" ? "ใบสั่งผลิต" : MODULES.find((entry) => entry.id === id)?.label ?? id);
  const findModule = (id) => MODULES.find((entry) => entry.id === String(id ?? "")) ?? null;

  // บทบาทสาธิต: สร้าง/แก้ BOM (เมนู สร้าง BOM, นำเข้า) = ฝ่ายวางแผนกับผู้จัดการ · dept = แผนกที่รายงานงานของตนได้
  const ROLES = Object.freeze({
    admin: { label: "ผู้ดูแลระบบ", modules: MODULE_IDS },
    manager: { label: "ผู้จัดการโรงงาน", modules: MODULE_IDS },
    planner: { label: "ฝ่ายวางแผน (PP)", modules: Object.freeze(["dashboard", "build", "items", "product", "structure", "variants", "compounds", "import", "orders", "customers", "count", "jobs", "check"]) },
    rb: { label: "แผนก RB (รีดเส้นยาง)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "compounds", "jobs", "orders", "check"]) },
    gr: { label: "แผนก GR (เจียร์แปรรูปยาง)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "jobs", "orders", "check"]) },
    // คลังแท่งยาว (SR) และตรวจคุณภาพ (QA) ขั้น 05–06 ของผังงาน: ไม่มีงานรายแผนกของตัวเอง งานอยู่ที่การ์ดของงานของฉัน (รับเข้า/จ่ายให้ GR · ตัดสินล็อตที่กัก) และหน้าคลังแท่งยาว
    sr: { label: "คลังยางเส้นยาว (SR)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "orders", "check"]) },
    qa: { label: "ตรวจคุณภาพ (QA)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "orders", "check"]) },
    pt: { label: "แผนก PT (ฉีดพลาสติก)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "jobs", "orders", "check"]) },
    bg: { label: "แผนก BG (กระเป๋า/เย็บ)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "jobs", "orders", "check"]) },
    pk: { label: "แผนก PK (บรรจุ)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "jobs", "orders", "check"]) },
    st: { label: "หัวหน้าคลังวัตถุดิบ (ST)", modules: Object.freeze(["count", "dashboard", "items", "product", "structure", "variants", "orders", "jobs", "check"]) },
    wh: { label: "คลังสินค้า (WH)", modules: Object.freeze(["count", "dashboard", "items", "product", "structure", "variants", "orders", "jobs", "check"]) },
    // ฝ่ายขาย (SA · โรงงาน ขั้น 8 · 20261226010000): เปิด / แก้ / ส่ง / ยกเลิกใบสั่งผลิตของฝ่ายขาย (หลังเริ่มงานแก้ตรงและยกเลิกกลางทางได้ ฝ่ายวางแผนได้รับแจ้ง) และทะเบียนลูกค้า (หน้าจออยู่ที่โมดูลฝ่ายขาย)
    sa: { label: "ฝ่ายขาย (SA)", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "orders", "customers", "check"]) },
    // บัญชีทดสอบที่ไม่ใช่แผนกด้านบน (โหมดฐานข้อมูล): ดูข้อมูลได้อย่างเดียว
    viewer: { label: "ดูข้อมูลอย่างเดียว", modules: Object.freeze(["dashboard", "items", "product", "structure", "variants", "orders", "jobs", "check"]) },
  });
  // หน้าโครงใหม่ทั้งสอง (สินค้า ข้อมูลตั้งต้น) เปิดได้ทุกบทบาท: แต่ละหน้าแสดงเฉพาะสิ่งที่บทบาทนั้นเห็นได้อยู่แล้ว
  // แผนผลิต (gantt · modules/gantt-pages.js) อ่านอย่างเดียวจากใบสั่งผลิตและงานที่ทุกบทบาทที่ใช้ BOM อ่านได้อยู่แล้ว จึงเปิดได้ทุกบทบาทเหมือนกัน (ไม่เปิดหน้าอื่นเพิ่ม)
  //   ยกเว้นฝ่ายขาย (กติกาเจ้าของ 2026-12-02 · เฟส 4 M1): ฝ่ายขายเห็นวันเสร็จคาดการณ์ในหน้าใบของตัวเอง ไม่ได้หน้าแผนผลิต
  const HUB_PAGES = Object.freeze(["find", "setup", "gantt"]);
  const NO_HUB_PAGES = Object.freeze({ sa: Object.freeze(["gantt"]) });
  const canSee = (user, moduleId) => Boolean(user) && Boolean(ROLES[user.role]) && !(Object.hasOwn(NO_HUB_PAGES, user.role) && NO_HUB_PAGES[user.role].includes(moduleId))
    && (HUB_PAGES.includes(moduleId) || ROLES[user.role].modules.includes(moduleId));
  // หน้าแรก: ผู้ที่ดูแลข้อมูล (ผู้ดูแล ผู้จัดการ ฝ่ายวางแผน ผู้ดูอย่างเดียว) เริ่มที่สินค้า · แผนกอื่นเริ่มที่ใบสั่งผลิต (งานของแต่ละแผนกอยู่ที่โมดูลของแผนกนั้น ไม่อยู่ใน BOM แล้ว)
  const homeOf = (user) => (user && ROLES[user.role] ? (["admin", "manager", "planner", "viewer"].includes(user.role) ? "find" : "orders") : "dashboard");
  // งานของแต่ละแผนกอยู่ที่โมดูลของแผนกนั้น (โมดูลรายแผนกของกลุ่มโรงงาน · RB = RubberFlow) · แผนกที่ไม่มีโมดูล (เช่น MT PP) = null
  const DEPT_ROUTES = Object.freeze({ GR: "gr", PT: "pt", BG: "bg", PK: "pk", SR: "sr", ST: "st", WH: "wh", QA: "qa", RB: "rubberflow", SA: "sa" });
  const deptRoute = (dept) => (Object.hasOwn(DEPT_ROUTES, dept) ? `#/${DEPT_ROUTES[dept]}` : null);

  const BASE_LISTS = ["users", "compounds", "items", "boms", "orders", "jobs", "audit"];
  const V3_LISTS = ["colors", "colorSets", "packages"];
  const V4_LISTS = ["processes", "routings"];
  const LISTS = [...BASE_LISTS, ...V3_LISTS, ...V4_LISTS];
  const hasShape = (value, lists = LISTS) => Boolean(value) && typeof value === "object" && typeof value.counters === "object" && value.counters !== null && lists.every((key) => Array.isArray(value[key]));
  const isValidState = (value) => hasShape(value) && value.version === STATE_VERSION;
  // state รุ่นเก่าในเบราว์เซอร์ → รุ่นปัจจุบัน (คืน null ถ้าแปลงไม่ได้ จะสร้างชุดสาธิตใหม่)
  function migrate(value) {
    if (!hasShape(value, BASE_LISTS)) return null;
    if (value.version === STATE_VERSION && hasShape(value)) return value;
    // processes ที่เพิ่งเติมจากค่าเริ่มต้นปัจจุบันตอนอัปเกรดรุ่น 3 → 4 ใช้รหัสรุ่นล่าสุดอยู่แล้ว ไม่ต้องย้ายรหัสตอนรุ่น 5 → 6
    let currentProcesses = false;
    if (value.version === 1) {
      // รุ่นเก่ามีร่าง/รออนุมัติ ซึ่งรุ่นนี้ไม่มีคำสั่งจัดการแล้ว ตัดทิ้ง เหลือ BOM ที่ใช้งาน/ถูกแทน
      value.boms = value.boms.filter((bom) => bom.status === "approved" || bom.status === "superseded");
      value.version = 2;
      value.audit.unshift({ at: Date.now(), user: "ระบบ", action: "อัปเกรดข้อมูล", detail: "รุ่น 1 → 2: ตัดร่าง/รออนุมัติที่ค้าง (รุ่นนี้บันทึก BOM แล้วใช้ได้ทันที)" });
    }
    if (value.version === 2) {
      // รุ่น 3 เพิ่มตารางสี ชุดสี แพ็กเกจ (ว่างไว้ ผู้ใช้นิยามหรือกด "บันทึกชุดสีจากสินค้า" ได้)
      for (const key of V3_LISTS) if (!Array.isArray(value[key])) value[key] = [];
      value.version = 3;
      value.audit.unshift({ at: Date.now(), user: "ระบบ", action: "อัปเกรดข้อมูล", detail: "รุ่น 2 → 3: เพิ่มสี ชุดสี และแพ็กเกจเป็นข้อมูล" });
    }
    if (value.version === 3) {
      // รุ่น 4 เพิ่มขั้นตอนผลิตมาตรฐาน (ชุดเริ่มต้นจาก bom-rules.js) และขั้นตอนผลิตต่อชิ้นงาน (ว่างไว้)
      if (!Array.isArray(value.processes)) {
        value.processes = (root.MNP_BOM_RULES?.DEFAULT_PROCESSES ?? []).map((entry) => ({ ...entry }));
        currentProcesses = true;
      }
      if (!Array.isArray(value.routings)) value.routings = [];
      value.version = 4;
      value.audit.unshift({ at: Date.now(), user: "ระบบ", action: "อัปเกรดข้อมูล", detail: "รุ่น 3 → 4: เพิ่มขั้นตอนผลิตและโครงสร้างสินค้า (จำลอง)" });
    }
    if (value.version === 4) {
      // รุ่น 5 เรียงบรรทัด BOM ของทุกสินค้า/ชิ้นย่อย (ทุก revision) ตามผังงาน ST → RB → GR → PT → BG → PK · ไม่มีกฎ = คงเดิม
      const sort = root.MNP_BOM_RULES?.sortLinesByFlow;
      const byCode = new Map(value.items.map((item) => [item.code, item]));
      const itemOf = (code) => byCode.get(code) ?? null;
      let changed = 0;
      for (const bom of value.boms) {
        if (!sort || !Array.isArray(bom.lines)) continue;
        const sorted = sort(bom.lines, itemOf);
        if (sorted.some((line, index) => line !== bom.lines[index])) changed += 1;
        bom.lines = sorted;
      }
      value.version = 5;
      value.audit.unshift({ at: Date.now(), user: "ระบบ", action: "อัปเกรดข้อมูล", detail: `รุ่น 4 → 5: เรียงบรรทัด BOM ตามผังงาน ST → RB → GR → PT → BG → PK (${changed} BOM เปลี่ยนลำดับ)` });
    }
    if (value.version === 5 && Array.isArray(value.processes) && Array.isArray(value.routings)) {
      // รุ่น 6 ย้ายรหัสขั้นตอน GR เดิมไปเลขใหม่ (ทุก revision ของ routing) แล้ววางขั้นตอน GR ทั้งชุดเรียงตาม Grinding-GR ที่ตำแหน่งของ GR เดิม
      // ชื่อเริ่มต้นเดิมเปลี่ยนเป็นชื่อเริ่มต้นใหม่ (เจียร์แปรรูป → เจียร์) ชื่อที่ผู้ใช้แก้เองคงไว้
      const defaults = (root.MNP_BOM_RULES?.DEFAULT_PROCESSES ?? []).filter((entry) => entry.dept === "GR");
      const processes = value.processes.map((process) => {
        const code = GR_V6_CODES[process.code];
        if (!code) return process;
        const name = process.name === GR_V5_NAMES[process.code] ? defaults.find((entry) => entry.code === code)?.name ?? process.name : process.name;
        return { ...process, code, name };
      });
      const first = currentProcesses ? -1 : value.processes.findIndex((process) => GR_V6_CODES[process.code]);
      if (first !== -1) {
        const stored = new Map(processes.map((process) => [process.code, process]));
        const group = [...defaults.map((entry) => stored.get(entry.code) ?? { ...entry }), ...(stored.has("GR-10") ? [stored.get("GR-10")] : [])];
        const codes = new Set(group.map((process) => process.code));
        const rest = processes.filter((process) => !codes.has(process.code));
        const at = processes.slice(0, first).filter((process) => !codes.has(process.code)).length;
        value.processes = [...rest.slice(0, at), ...group, ...rest.slice(at)];
      }
      let moved = 0;
      for (const routing of value.routings) {
        for (const step of Array.isArray(routing.steps) ? routing.steps : []) {
          const code = GR_V6_CODES[step.processCode];
          if (code) { step.processCode = code; moved += 1; }
        }
      }
      // คัดแยกที่ routing อ้างแต่ไม่เคยเก็บใน processes (เลือกจากค่าเริ่มต้นรุ่นก่อน) ไม่มีค่าเริ่มต้นให้แล้ว ต้องเก็บไว้ ไม่งั้นขั้นนั้นหายตอนแก้ routing
      const usesSort = value.routings.some((routing) => (Array.isArray(routing.steps) ? routing.steps : []).some((step) => step.processCode === "GR-10"));
      if (usesSort && !value.processes.some((process) => process.code === "GR-10")) {
        const lastGr = value.processes.findLastIndex((process) => process.dept === "GR");
        const sort = { code: "GR-10", name: "คัดแยก", dept: "GR" };
        value.processes = lastGr === -1 ? [...value.processes, sort] : [...value.processes.slice(0, lastGr + 1), sort, ...value.processes.slice(lastGr + 1)];
      }
      value.version = 6;
      value.audit.unshift({ at: Date.now(), user: "ระบบ", action: "อัปเกรดข้อมูล", detail: `รุ่น 5 → 6: ขั้นตอน GR ตาม Grinding-GR (รีด → ปั๊ม → เปเปอร์ → ตัดยาง → ทากาว → เจียร์ → เจาะ) · ตัดยาง GR-04 ทากาว GR-05 เจียร์ GR-06 คัดแยก GR-10 (${moved} ขั้นใน routing เปลี่ยนรหัส)` });
    }
    return value.version === STATE_VERSION && hasShape(value) ? value : null;
  }

  function readJson(storage, key) {
    try {
      const raw = storage?.getItem?.(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  function writeJson(storage, key, value) {
    try {
      if (value === null) storage?.removeItem?.(key);
      else storage?.setItem?.(key, JSON.stringify(value));
      return true;
    } catch {
      return false; // storage เต็ม (เช่น นำเข้า master ทั้งก้อน) หรือปิดอยู่: หน้ายังทำงานต่อได้ในหน่วยความจำ
    }
  }
  const clone = (value) => (typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value)));

  function readRaw(storage, key) {
    try {
      return storage?.getItem?.(key) ?? null;
    } catch {
      return null;
    }
  }

  // ---------- โหมดฐานข้อมูล (remote): ข้อมูลทั้งหมดอยู่ใน Supabase ----------
  // ข้อมูลหลัก (master): ชิ้นงาน สูตรยาง สี ชุดสี แพ็กเกจ BOM ขั้นตอนผลิต และ routing · ข้อมูลที่ใช้ทำงาน: ลูกค้า ใบสั่งผลิต (PI) และงานรายแผนก
  // ทั้งหมดอยู่ในฐานข้อมูลผ่าน RPC ชุดเดียวกัน (ชนกันรายระเบียน คืนส่วนต่าง) · บันทึกการใช้งานอ่านจาก app_bom_audit · ตัวนับเลข BOM/RT/JOB อยู่ในหน่วยความจำของหน้าและตั้งต้นจากเลขสูงสุดที่ฐานข้อมูลมี
  const MASTER_LISTS = Object.freeze(["items", "compounds", "colors", "colorSets", "packages", "boms", "processes", "routings"]);
  // stock = ยอดคงเหลือของซื้อ (นับด้วย countPartStock) · stockMoves = ประวัติ (เซิร์ฟเวอร์เขียนเอง client อ่านอย่างเดียว ไม่ส่งกลับ)
  // fgMoves = ประวัติรับเข้าคลัง/ส่งมอบ/ปิดใบรับไม่ครบของสินค้าสำเร็จรูป (เซิร์ฟเวอร์เขียนเอง เพิ่มต่อท้ายอย่างเดียว · client ส่งเป็นคำขอ ไม่ส่งเป็นระเบียน)
  // rodLots / rodMoves = คลังแท่งยาว SR (20261202010000): ล็อตแท่งจากล็อตตกแต่งของ RubberFlow และประวัติของแท่งที่ใช้ได้ · เซิร์ฟเวอร์เขียนเอง client ส่งเฉพาะแถวคำขอของคำสั่งคลังแท่ง (ROD_ACTIONS)
  // grConfig / grPlans / grRecords / rodRequests / grHandovers = แปรรูปยาง GR (20261216010000): ตั้งค่า ขั้นตอนของงาน ผลรายวัน คำขอเบิกยางเส้นยาว ส่งงานให้ PK · เซิร์ฟเวอร์เขียนเอง
  // client ส่งเฉพาะแถวคำขอของคำสั่ง GR (GR_ACTIONS) · grWorkers = พนักงาน active ของแผนก GR (มากับ snapshot เท่านั้น ส่วนต่างว่างเสมอ) อ่านอย่างเดียว
  // 20261224010000: ชุดเดียวกันใช้กับ PT / BG / PK ด้วย (grConfig + dept · grHandovers + fromDept / toDept รวม PK → WH · grWorkers + dept) · action ส่งงานใหม่ใน DEPT_ACTIONS
  // orderRequests = การแจ้งฝ่ายวางแผนของฝ่ายขาย (20261226010000_bom_sales_orders.sql รอบ 2): ตัวเขียนใบของเซิร์ฟเวอร์เขียนเองตอนฝ่ายขายแก้ใบที่เริ่มงานแล้ว / ยกเลิกใบ
  //   client ส่งเฉพาะแถวตัดสินของ REQUEST_ACTIONS · [{ id, orderId, kind: cancel | change, reason, status: open | done, decision: ack | continue | stop | null,
  //   requestedBy, requestedById, requestedAt, decidedBy, decidedAt }]
  //   ใบสั่งผลิตมี source ('PP' | 'SA' · ไม่มี = 'PP' ของฐานข้อมูลรุ่นก่อน) และ sentAt / sentBy เมื่อฝ่ายขายส่งให้ฝ่ายวางแผนแล้ว · salesCancelAt / By / Reason / Choice
  //   เมื่อฝ่ายขายยกเลิกใบที่เริ่มงานแล้ว (ขอยกเลิกกลางทาง = แถวใบที่สถานะเท่าเดิมพร้อม salesCancelReason · เวลา ผู้ ทางเลือกเซิร์ฟเวอร์ตั้งเอง)
  const WORK_LISTS = Object.freeze(["customers", "orders", "jobs", "stock", "stockMoves", "fgMoves", "rodLots", "rodMoves", "grConfig", "grPlans", "grRecords", "grAssignments", "rodRequests", "grHandovers", "orderRequests", "grWorkers"]);
  const REMOTE_LISTS = Object.freeze([...MASTER_LISTS, ...WORK_LISTS]);
  const LOCAL_KEY = "mnp-bom-local-v1"; // รุ่นก่อนหน้าเก็บใบสั่งผลิต/งาน/บันทึกการใช้งานไว้ที่นี่ · ตอนนี้ไม่อ่านไม่เขียน (ข้อมูลทดสอบเก่าไม่ย้ายเข้าฐานข้อมูล)
  const compareKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // ชื่อลูกค้า: ช่องว่างซ้ำรวมเป็นช่องเดียวและตัดหัวท้าย (กฎเดียวกับฐานข้อมูล ทั้งตารางลูกค้าและชื่อบนใบ) · กุญแจ = ชื่อนี้แบบไม่สนตัวพิมพ์
  const customerName = (name) => String(name ?? "").replace(/\s+/g, " ").trim();
  const customerKey = (name) => customerName(name).toLowerCase();
  // กุญแจของระเบียนในแต่ละชุด: code · id · base+code (ชุดสี/แพ็กเกจรหัสซ้ำข้ามฐานรหัสได้) · ชื่อลูกค้าตัดช่องว่างและไม่สนตัวพิมพ์
  const MASTER_KEY = Object.freeze({
    items: (record) => record.code, compounds: (record) => record.code, colors: (record) => record.code, processes: (record) => record.code,
    boms: (record) => record.id, routings: (record) => record.id,
    colorSets: (record) => `${record.base}\u0000${record.code}`, packages: (record) => `${record.base}\u0000${record.code}`,
    customers: (record) => customerKey(record.name), orders: (record) => record.id, jobs: (record) => record.id,
    stock: (record) => record.itemCode, stockMoves: (record) => record.id, fgMoves: (record) => record.id, rodLots: (record) => record.id, rodMoves: (record) => record.id,
    grConfig: (record) => record.key ?? "gr", grPlans: (record) => record.jobId, grRecords: (record) => record.id, rodRequests: (record) => record.id, grHandovers: (record) => record.id, grWorkers: (record) => record.id,
    orderRequests: (record) => record.id, grAssignments: (record) => record.id,
  });
  const MASTER_DELETABLE = Object.freeze(["colorSets", "packages", "jobs"]);
  // ลำดับของชุดตามฐานข้อมูล: ใบสั่งผลิตใหม่สุดก่อน (วันที่สั่งผลิต แล้วเลขที่) · งานเรียงตามใบ แผนก ชิ้นงาน เลขงาน · ชุดอื่นเรียงตามกุญแจ
  const LIST_ORDER = Object.freeze({
    orders: (a, b) => (Number(b.orderedAt) || 0) - (Number(a.orderedAt) || 0) || compareKey(a.id, b.id),
    jobs: (a, b) => compareKey(a.orderId, b.orderId) || compareKey(a.dept, b.dept) || compareKey(a.itemCode, b.itemCode) || compareKey(a.id, b.id),
    stockMoves: (a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || compareKey(a.id, b.id),
    fgMoves: (a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || compareKey(a.id, b.id),
    rodLots: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || compareKey(a.id, b.id),
    rodMoves: (a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || compareKey(a.id, b.id),
    grRecords: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || compareKey(a.id, b.id),
    rodRequests: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || compareKey(a.id, b.id),
    grHandovers: (a, b) => (Number(a.sentAt) || 0) - (Number(b.sentAt) || 0) || compareKey(a.id, b.id),
    orderRequests: (a, b) => (Number(a.requestedAt) || 0) - (Number(b.requestedAt) || 0) || compareKey(a.id, b.id),
    grAssignments: (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || compareKey(a.id, b.id),
    grWorkers: (a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "th") || compareKey(a.id, b.id),
  });
  // เป้าหมายการลบ: ชุดสี/แพ็กเกจ = {base, code} · งาน = {id}
  const deleteTarget = (list, record) => (list === "jobs" ? { id: record.id } : { base: record.base, code: record.code });
  const deleteKey = (list, target) => (list === "jobs" ? String(target?.id ?? target?.code ?? "") : `${target?.base}\u0000${target?.code}`);

  // เทียบค่าทั้งก้อน: ออบเจ็กต์ไม่สนลำดับกุญแจ (jsonb ของฐานข้อมูลเรียงกุญแจใหม่) อาร์เรย์สนลำดับ
  function sameValue(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) return a.length === b.length && a.every((value, index) => sameValue(value, b[index]));
    const keys = Object.keys(a).filter((key) => a[key] !== undefined);
    const otherKeys = Object.keys(b).filter((key) => b[key] !== undefined);
    return keys.length === otherKeys.length && keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
  }
  // ชุดข้อมูลหลักสองชุดเหมือนกันไหม (ไม่สนลำดับระเบียนในชุด)
  function sameMaster(a, b) {
    return MASTER_LISTS.every((list) => {
      const left = a[list] ?? [];
      const right = b[list] ?? [];
      if (left.length !== right.length) return false;
      const key = MASTER_KEY[list];
      const byKey = new Map(right.map((record) => [key(record), record]));
      return left.every((record) => byKey.has(key(record)) && sameValue(record, byKey.get(key(record))));
    });
  }
  // ส่วนต่างของข้อมูลก่อน/หลังรัน action → p_changes ของ app_bom_save_master (ระเบียนที่เพิ่ม/เปลี่ยน ส่งทั้งระเบียน · ชุดสี/แพ็กเกจ/งานลบได้)
  // stockMoves เซิร์ฟเวอร์เขียนเองเสมอ · stock ส่งเฉพาะ action countPartStock (การเบิกจ่ายหักสต็อกที่เซิร์ฟเวอร์ ค่าที่คำนวณในเครื่องใช้แสดงจนกว่าคำตอบมาถึง)
  const SERVER_WRITTEN = Object.freeze(["stockMoves", "fgMoves", "rodLots", "rodMoves", "grConfig", "grPlans", "grRecords", "grAssignments", "rodRequests", "grHandovers", "orderRequests", "grWorkers"]);
  // คืนของซื้อ (undoOrderParts / returnOrderParts): ผลทั้งหมด (งานกลับไปรอเบิกจ่าย สต็อก ประวัติ) เซิร์ฟเวอร์คำนวณเอง จึงส่งเฉพาะแถวคำขอ { orderId, mode, reason, lines? } ในส่วน partReturns (action คืนแถวนี้ใน result.request)
  // สำเนาที่ action คำนวณในเครื่อง (งาน สต็อก) ใช้แสดงจนกว่าคำตอบมาถึง และยังใช้เทียบว่าระเบียนไหนเป็นของเรา
  const RETURN_ACTIONS = Object.freeze(["undoOrderParts", "returnOrderParts"]);
  // สินค้าสำเร็จรูป (receiveFg / deliverFg / closeOrderShort / closeOrder / reverseFg): เซิร์ฟเวอร์เขียนประวัติ ปิดใบ และเปิดใบกลับเอง จึงส่งเฉพาะแถวคำขอ { orderId, kind, lines?, note?, moveId? } ในส่วน fgMoves (action คืนแถวนี้ใน result.request)
  const FG_ACTIONS = Object.freeze(["receiveFg", "deliverFg", "closeOrderShort", "closeOrder", "reverseFg"]);
  // คลังแท่งยาว SR: action → ส่วนที่ส่งแถวคำขอ (action คืน result.request เป็นอาร์เรย์ของแถว) · ผลทั้งหมด (สถานะล็อต ประวัติแท่ง ยอดงาน RB) เซิร์ฟเวอร์คำนวณเอง
  // receiveRodsOpening (รับนอกใบสั่ง) / setRodLocation (ย้ายตำแหน่ง) ส่งในส่วน rodLots (20261204010000_bom_sr_store_module.sql)
  const ROD_ACTIONS = Object.freeze({ receiveRods: "rodLots", decideRods: "rodLots", receiveRodsOpening: "rodLots", setRodLocation: "rodLots", issueRods: "rodMoves", reverseRodIssue: "rodMoves", adjustRods: "rodMoves" });
  // แปรรูปยาง GR (20261216010000_bom_gr_module.sql): action → ส่วนที่ส่งแถวคำขอเดียว (action คืน result.request เป็นอาร์เรย์หนึ่งแถว) · ยอดของงาน GR เซิร์ฟเวอร์คำนวณเองในธุรกรรมเดียวกัน
  const GR_ACTIONS = Object.freeze({ saveGrConfig: "grConfig", setGrJobSteps: "grPlans", addGrRecord: "grRecords", editGrRecord: "grRecords", voidGrRecord: "grRecords",
    requestRods: "rodRequests", cancelRodRequest: "rodRequests", sendGrToPk: "grHandovers", receiveGrAtPk: "grHandovers", cancelGrHandover: "grHandovers",
    assignGrWork: "grAssignments", cancelGrAssignment: "grAssignments",
    // เริ่ม / พัก / ส่งงาน / ยืนยันปิด (20270303010000): ส่งงานเขียนผลรายวันด้วย (เซิร์ฟเวอร์เขียนทั้งสองชุดในธุรกรรมเดียว)
    startGrWork: "grAssignments", pauseGrWork: "grAssignments", submitGrWork: "grAssignments", closeGrAssignment: "grAssignments",
    startGrOt: "grAssignments", confirmGrOt: "grAssignments" });
  // ขั้นตอนรายแผนก PT / BG / PK (20261224010000_bom_dept_steps.sql): ส่งงาน GR / PT / BG → PK · PK รับ · ยกเลิก / ย้อนรับ · PK → WH · ยกเลิกการส่งให้ WH = ส่วน grHandovers (แถวคำขอเดียว)
  // ตั้งค่า ขั้นตอนของงาน และผลรายวันของ PT / BG / PK ใช้ action เดิมของ GR (แผนกมาจากงาน หรือ dept ของแถวตั้งค่า)
  const DEPT_ACTIONS = Object.freeze({ sendToPk: "grHandovers", receiveAtPk: "grHandovers", cancelHandover: "grHandovers", sendPkToWh: "grHandovers", cancelPkToWh: "grHandovers" });
  const SECTION_ACTIONS = Object.freeze({ ...GR_ACTIONS, ...DEPT_ACTIONS });
  // การแจ้งของฝ่ายขาย (20261226010000_bom_sales_orders.sql รอบ 2): ฝ่ายวางแผนตัดสิน (รับทราบ / ผลิตต่อ / หยุด) = ส่วน orderRequests (แถวเดียว)
  // หยุด ส่งแถวยกเลิกใบ · ผลิตต่อ ส่งแถวใบ (ส่วน orders แถวเดียว) ไปพร้อมกันในคำสั่งเดียว
  const REQUEST_ACTIONS = Object.freeze({ decideOrderRequest: "orderRequests" });
  function diffMaster(before, after, action = "") {
    const changes = {};
    for (const list of REMOTE_LISTS) {
      if (SERVER_WRITTEN.includes(list) || (list === "stock" && action !== "countPartStock")) continue;
      const key = MASTER_KEY[list];
      const old = new Map((before[list] ?? []).map((record) => [key(record), record]));
      const upsert = [];
      const kept = new Set();
      for (const record of after[list] ?? []) {
        kept.add(key(record));
        if (!old.has(key(record)) || !sameValue(old.get(key(record)), record)) upsert.push(clone(record));
      }
      const entry = {};
      if (upsert.length) entry.upsert = upsert;
      if (MASTER_DELETABLE.includes(list)) {
        const removed = (before[list] ?? []).filter((record) => !kept.has(key(record))).map((record) => deleteTarget(list, record));
        if (removed.length) entry.delete = removed;
      }
      if (Object.keys(entry).length) changes[list] = entry;
    }
    return changes;
  }
  const hasChanges = (changes) => Object.keys(changes).length > 0;
  const withoutKeys = (record, keys) => Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));
  // ผู้ใช้ที่ไม่ใช่ฝ่ายวางแผน/ผู้จัดการ/admin: ฐานข้อมูลรับเฉพาะส่วนที่แผนกของตนแก้ได้ (รายงาน/สถานะงานของแผนกตน, ยอดนับคงคลังของใบร่างสำหรับ ST/WH)
  // ใบที่เปลี่ยน released → in_progress เพราะงานเริ่ม = ฐานข้อมูลทำเองในคำสั่งเดียวกัน จึงไม่ส่งเป็นการแก้ใบ · เวลา/ชื่อผู้นับคงคลังฐานข้อมูลประทับเอง จึงไม่ส่งค่าที่เพิ่งเปลี่ยน
  // changes ที่ใช้เทียบผลตอบกลับ (ว่าระเบียนไหนเป็นของเรา) ยังเป็นชุดเต็ม ส่วนที่ส่งจริงคือชุดนี้
  function shapeForActor(changes, before) {
    const upserts = changes.orders?.upsert;
    if (!upserts) return changes;
    const old = new Map((before.orders ?? []).map((record) => [record.id, record]));
    const kept = [];
    for (const record of upserts) {
      const prev = old.get(record.id);
      if (prev && prev.status === "released" && record.status === "in_progress" && sameValue(withoutKeys(prev, ["status"]), withoutKeys(record, ["status"]))) continue;
      const counted = ["stockCounts", "stockCountedAt", "stockCountedBy"];
      if (prev && prev.status === "draft" && record.status === "draft" && sameValue(withoutKeys(prev, counted), withoutKeys(record, counted))) {
        const copy = withoutKeys(clone(record), ["stockCountedAt", "stockCountedBy"]);
        if (prev.stockCountedAt !== undefined) copy.stockCountedAt = prev.stockCountedAt;
        if (prev.stockCountedBy !== undefined) copy.stockCountedBy = prev.stockCountedBy;
        kept.push(copy);
        continue;
      }
      kept.push(record);
    }
    const next = { ...changes };
    const entry = { ...changes.orders, upsert: kept };
    if (!kept.length) delete entry.upsert;
    if (Object.keys(entry).length) next.orders = entry;
    else delete next.orders;
    // ใบที่เปิดกลับเป็นร่างในคำสั่งนี้ (released / in_progress → draft เช่น ฝ่ายขายแก้ใบที่ยังไม่มีงานเริ่ม): ฐานข้อมูลลบงานของใบเอง (private.bom_delete_order_jobs)
    // แล้วส่งหลุมฝังศพกลับมาในคำตอบ · ตัวลบงานตรงๆ (private.bom_delete_jobs) รับเฉพาะกลุ่มวางแผน จึงไม่ส่งการลบงานของใบเหล่านี้ (ส่งไป = BOM_FORBIDDEN ทั้งคำสั่ง)
    const reopened = new Set(upserts.filter((record) => ["released", "in_progress"].includes(old.get(record.id)?.status) && record.status === "draft").map((record) => record.id));
    const removed = changes.jobs?.delete;
    if (reopened.size && removed?.length) {
      const orderOfJob = new Map((before.jobs ?? []).map((job) => [job.id, job.orderId]));
      const left = removed.filter((target) => !reopened.has(orderOfJob.get(target.id)));
      const jobs = { ...changes.jobs, delete: left };
      if (!left.length) delete jobs.delete;
      if (Object.keys(jobs).length) next.jobs = jobs;
      else delete next.jobs;
    }
    return next;
  }

  // ส่วนต่าง (delta) จากฐานข้อมูล { version, changes: { <ชุด>: { upsert: [เรคอร์ดเต็ม], delete: [{base, code}] | [{id}] } } } → รูปที่ครบทุกชุด (ชุดที่ฐานข้อมูลรุ่นเก่าไม่ส่งมา = ว่าง)
  function normalizeDelta(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || !Number.isFinite(Number(value.version)) || !value.changes || typeof value.changes !== "object") {
      throw new Error("ข้อมูลส่วนต่าง BOM จากฐานข้อมูลอยู่ในรูปแบบที่ไม่รู้จัก");
    }
    const changes = {};
    for (const list of REMOTE_LISTS) {
      const entry = value.changes[list];
      changes[list] = { upsert: Array.isArray(entry?.upsert) ? entry.upsert : [], delete: Array.isArray(entry?.delete) ? entry.delete : [] };
    }
    const out = { version: Number(value.version), epoch: typeof value.epoch === "string" ? value.epoch : null, changes };
    // ผลที่ฐานข้อมูลเปิด/ยกเลิก WO ของ RubberFlow ให้ตอนปล่อยผลิต/ยกเลิก/เปิดใบกลับมาแก้ (มีเฉพาะเมื่อมีอะไรเกิดขึ้น)
    if (value.rubberflow && typeof value.rubberflow === "object" && !Array.isArray(value.rubberflow)) out.rubberflow = value.rubberflow;
    return out;
  }
  // รวมส่วนต่างของชุดเดียวเข้ากับระเบียนปัจจุบันตามกุญแจ (ลบก่อน แล้วระเบียนใหม่ทับ) · changed = เนื้อหาต่างจากที่มีอยู่จริง ไม่นับแค่ลำดับกุญแจในระเบียน
  // ชุดที่ไม่มีส่วนต่าง = คืนอาร์เรย์เดิม · ที่มี = อาร์เรย์ใหม่เรียงเหมือนฐานข้อมูล (กุญแจ collate "C" · ใบสั่งผลิต/งานตาม LIST_ORDER) · copy = ทำสำเนาระเบียนที่รับเข้ามา
  function applyEntry(list, current, entry, copy) {
    if (!entry.upsert.length && !entry.delete.length) return { records: current, changed: false };
    const key = MASTER_KEY[list];
    const byKey = new Map(current.map((record) => [key(record), record]));
    let changed = false;
    for (const target of entry.delete) if (byKey.delete(deleteKey(list, target))) changed = true;
    for (const record of entry.upsert) {
      const id = key(record);
      if (!byKey.has(id) || !sameValue(byKey.get(id), record)) changed = true;
      byKey.set(id, copy ? clone(record) : record);
    }
    // ลำดับตามฐานข้อมูลเสมอเมื่อชุดนี้มีส่วนต่าง (แม้เนื้อหาเท่ากับที่แสดงอยู่ · changed บอกแค่ว่าต้องวาดหน้าใหม่หรือไม่)
    const order = LIST_ORDER[list];
    const records = order ? [...byKey.values()].sort(order) : [...byKey.entries()].sort((a, b) => compareKey(a[0], b[0])).map(([, record]) => record);
    return { records, changed };
  }

  // เลขที่ BOM-yy-nnnn / RT-yy-nnnn / JOB-yy-nnnn ออกจากตัวนับในเครื่อง: ตั้งตัวนับให้ไม่ต่ำกว่าเลขสูงสุดที่ฐานข้อมูลมี เครื่องอื่นจึงไม่ออกเลขชนกัน
  // ส่วน nnnn เท่ากันได้ระหว่างผู้ใช้สองคนที่เริ่มจากเวอร์ชันเดียวกัน จึงต่อรหัสสุ่ม base36 6 ตัวท้ายรหัส (ซ้ำ = ฐานข้อมูลตอบ BOM_STALE) · ยาวไม่เกิน 40 ตามที่ฐานข้อมูลรับ
  function randomSuffix() {
    let n;
    try {
      const bytes = root.crypto?.getRandomValues?.(new Uint32Array(1));
      n = bytes ? bytes[0] : Math.floor(Math.random() * 4294967296);
    } catch {
      n = Math.floor(Math.random() * 4294967296);
    }
    return (n % 2176782336).toString(36).padStart(6, "0"); // 36^6
  }
  function seedCounters(d) {
    for (const record of [...(d.boms ?? []), ...(d.routings ?? []), ...(d.jobs ?? [])]) {
      const match = /^(BOM|RT|JOB)-(\d{2})-(\d+)(?:-[0-9a-z]{6})?$/.exec(String(record.id ?? ""));
      if (!match) continue;
      const key = `${match[1]}-${match[2]}`;
      d.counters[key] = Math.max(d.counters[key] ?? 0, Number(match[3]));
    }
  }
  // routing ที่อ้างขั้นตอนมาตรฐานซึ่งยังไม่มีในฐานข้อมูล (ค่าเริ่มต้นใน bom-rules ที่ action เลือกได้แต่ไม่ได้เก็บ): เก็บลง processes พร้อมกัน ฐานข้อมูลจึงมีขั้นตอนที่ routing อ้างครบ
  function materializeProcesses(d, before) {
    const defaults = root.MNP_BOM_RULES?.DEFAULT_PROCESSES ?? [];
    const known = new Set(d.processes.map((process) => process.code));
    const sent = new Map((before.routings ?? []).map((routing) => [routing.id, routing]));
    for (const routing of d.routings) {
      if (sent.has(routing.id) && sameValue(sent.get(routing.id), routing)) continue;
      for (const step of Array.isArray(routing.steps) ? routing.steps : []) {
        const entry = !known.has(step.processCode) ? defaults.find((process) => process.code === step.processCode) : null;
        if (entry) { d.processes.push({ ...entry }); known.add(entry.code); }
      }
    }
  }

  // ข้อผิดพลาดของ RPC ข้อมูล BOM → ข้อความไทยสั้นๆ (ไม่แสดงข้อความดิบของฐานข้อมูล) · code ของ Error คือรหัสที่ฐานข้อมูลส่งมา
  function mapRemoteError(error, fallback = "บันทึกข้อมูล BOM ไม่สำเร็จ ลองใหม่อีกครั้ง") {
    const haystack = `${error?.code ?? ""} ${error?.message ?? ""} ${error?.details ?? ""} ${typeof error === "string" ? error : ""}`;
    const code = /BOM_[A-Z0-9_]+/.exec(haystack)?.[0] ?? (/PGRST202|42883/.test(haystack) ? "BOM_NOT_DEPLOYED" : /57014|statement timeout/i.test(haystack) ? "BOM_TIMEOUT" : "BOM_REMOTE_FAILED");
    const message = {
      BOM_TEST_MODE_ONLY: "ข้อมูล BOM ใช้ได้เฉพาะผู้ดูแลระบบในโหมดทดสอบ",
      BOM_FORBIDDEN: "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ (ใบสั่งผลิตและทะเบียนลูกค้า: ฝ่ายขาย ฝ่ายวางแผน และผู้จัดการ · ฝ่ายขายแก้ได้เฉพาะใบที่ฝ่ายขายเปิด · โครงสร้างสินค้า: ฝ่ายวางแผนและผู้จัดการ · แผนกอื่นบันทึกได้เฉพาะงานของแผนกตน)",
      BOM_QA_HEAD_ONLY: "เฉพาะหัวหน้า QA หรือผู้จัดการโรงงาน/ผู้ดูแลระบบ ตัดสินล็อตยางเส้นยาวที่กักได้",
      BOM_STALE: "มีผู้อื่นบันทึกข้อมูล BOM ไปก่อน ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาลองทำรายการอีกครั้ง",
      BOM_CONFLICT: "รายการนี้ซ้ำกับที่มีอยู่แล้ว (เช่น เลขที่ PI) ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาลองทำรายการอีกครั้ง",
      BOM_INVALID_TRANSITION: "ใบสั่งผลิตอยู่ในสถานะที่ทำรายการนี้ไม่ได้ (อาจมีผู้อื่นเปลี่ยนสถานะไปก่อน หรือมีงานที่เริ่มแล้ว) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      // ฐานข้อมูลตั้งแต่ 20261128010000 ไม่ส่งรหัสนี้จากการยกเลิกใบแล้ว (หยุด WO ให้เอง) · ข้อความสำหรับฐานข้อมูลรุ่นก่อน: บอกทางที่ทำได้จริง
      BOM_RF_ORDER_STARTED: "ยกเลิกใบไม่ได้เพราะฐานข้อมูลยังเป็นรุ่นเก่า (WO ใน RubberFlow ที่ผูกงานของใบนี้เริ่มผลิตแล้ว) ให้ฝ่ายวางแผนปิดงานที่เหลือพร้อมเหตุผล แล้วให้คลังสินค้า (WH) กด “ปิดใบ (รับไม่ครบ)” แทน",
      BOM_INSUFFICIENT_STOCK: "สต็อกของซื้อไม่พอ จึงไม่ได้เบิกจ่ายอะไรเลย ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      BOM_INVALID_STOCK: "รหัสที่นับไม่ใช่ของซื้อ หรือตัวเลขไม่ถูกต้อง (ต้อง 0 ขึ้นไป)",
      BOM_INVALID_RETURN: "คืนของซื้อไม่ได้: จำนวนเกินที่คืนได้ ไม่มีของที่เบิกจ่ายแล้ว หรือไม่ได้ระบุเหตุผล (อาจมีผู้อื่นคืนไปก่อน) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      BOM_INVALID_FG: "รับเข้าคลัง ส่งมอบ หรือปิดใบไม่ได้: ข้อมูลไม่ถูกต้อง (จำนวนต้องมากกว่า 0 สินค้าต้องอยู่ในใบ เหตุผลที่ปิดใบอย่างน้อย 3 ตัวอักษร)",
      BOM_FG_EXCEEDS: "ตัวเลขเปลี่ยนไปแล้ว: จำนวนที่รับเข้าคลังเกินที่ PK ส่งให้ WH จำนวนที่ส่งมอบเกินที่มีในใบ สต็อกสินค้าสำเร็จรูปที่ใบนี้ตั้งใช้ไม่พอ หรือยกเลิกการส่งให้ WH ในส่วนที่ WH รับเข้าคลังแล้ว (ให้ผู้จัดการ WH ย้อนรับเข้าก่อน) หรือฝ่ายขายลดจำนวนสั่งต่ำกว่าที่ส่งมอบลูกค้าแล้ว ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาตรวจตัวเลขแล้วทำรายการอีกครั้ง",
      BOM_INVALID_ROD: "ทำรายการคลังยางเส้นยาวไม่ได้: ข้อมูลไม่ถูกต้อง (จำนวนรับต้องมากกว่า 0 และไม่เกินที่ส่งมา ค่าที่วัดครบตามสเปกและผลตรงกับค่าที่วัด ตำแหน่งจัดเก็บ 1-40 ตัวอักษร เหตุผลอย่างน้อย 3 ตัวอักษร เลขล็อตซ้ำ รหัสที่ไม่ใช่เส้นยาง (RB) หรือหยิบยางเส้นยาวจากถังของใบอื่น)",
      BOM_INVALID_GR: "ทำรายการขั้นตอนหรือการส่งงานของแผนกไม่ได้: ข้อมูลไม่ถูกต้อง (ขั้นต้องอยู่ในขั้นตอนของงาน ดี + เสียมากกว่า 0 ของเสียต้องมีเหตุผลจากรายการของแผนก ผู้ทำต้องเป็นพนักงานของแผนกงาน วันที่ไม่เกินวันนี้ ขั้นที่มีผลแล้วลบไม่ได้ งานหรือการส่งไม่ตรงกับแผนก หรือรายการนี้ถูกบันทึกไปแล้ว)",
      BOM_GR_NOT_ASSIGNED: "บันทึกผลไม่ได้: งานและขั้นนี้ยังไม่ได้มอบหมายให้คุณ (หรือคุณรายงานครบยอดที่ได้รับมอบแล้ว) ให้หัวหน้าแผนกมอบหมายก่อน",
      BOM_GR_ASSIGN_EXCEEDS: "ขั้นนี้มอบครบแล้ว ไม่เหลือยอดที่ยังไม่ได้มอบ (อาจมีผู้อื่นมอบหรือบันทึกผลไปก่อน) ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      BOM_GR_ASSIGN_STARTED: "ยกเลิกการมอบหมายไม่ได้: ผู้ทำเริ่มบันทึกผลของงานและขั้นนี้แล้ว ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      BOM_GR_START_FIRST: "ลงจำนวนไม่ได้: พนักงานต้องกด เริ่มงาน ในงานที่ได้รับมอบ แล้วลงจำนวนด้วยปุ่ม ส่งงาน ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      BOM_GR_HOURS_LOCKED: "แก้ไม่ได้: ชั่วโมงทำงานระบบนับจากเวลาเริ่มถึงพัก พนักงานแก้เองไม่ได้ ให้หัวหน้าแผนกแก้แทน",
      BOM_GR_EXCEEDS: "ตัวเลขเปลี่ยนไปแล้ว: ของดีของงานต้องไม่น้อยกว่าที่ส่งต่อไปแล้ว (ส่งให้ PK หรือ WH เกินของดีที่ยังไม่ได้ส่ง หรือแก้ / ยกเลิกผล / เปลี่ยนขั้นตอนจนของดีต่ำกว่าที่ส่งแล้ว ให้ยกเลิกการส่งหรือให้หัวหน้าแผนก PK ย้อนการรับก่อน) ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาตรวจตัวเลขแล้วทำรายการอีกครั้ง",
      BOM_ROD_EXCEEDS: "ตัวเลขเปลี่ยนไปแล้ว: ยางเส้นยาวในคลังยางเส้นยาว (SR) ไม่พอที่จะจ่าย ปรับ หรือใช้ตอนปล่อยผลิต (อาจมีผู้อื่นจ่ายหรือปล่อยผลิตใบอื่นไปก่อน) ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาตรวจตัวเลขแล้วทำรายการอีกครั้ง",
      BOM_ROD_SLOT_SHORT: "ตัวเลขเปลี่ยนไปแล้ว: ยางเส้นยาวในช่องนี้ไม่พอ (อาจมีผู้อื่นจ่ายหรือย้ายช่องไปก่อน) ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาตรวจยอดของช่องแล้วลองอีกครั้ง",
      BOM_ROD_SLOT_REQUIRED: "กรุณาเลือกช่องจัดเก็บ (ล็อตนี้มียางสต็อกกลางมากกว่าหนึ่งช่อง)",
      BOM_ROD_SLOT_INVALID: "ช่องจัดเก็บไม่ถูกต้อง: ช่องละ 1-40 ตัวอักษร ไม่เกิน 20 ช่องต่อครั้ง ห้ามซ้ำกัน และจำนวนรวมของทุกช่องต้องเท่ากับจำนวนที่รับ",
      BOM_INVALID_REQUEST: "การตัดสินการแจ้งของฝ่ายขายไม่ผ่านการตรวจของฐานข้อมูล (แจ้งแก้ใบและใบที่ยกเลิกทันทีรับทราบได้อย่างเดียว ใบที่ยกเลิกกลางทางต้องเลือกผลิตต่อหรือหยุด หรือไม่พบการแจ้งนี้)",
      BOM_INVALID_ORDER: "ใบสั่งผลิตไม่ผ่านการตรวจของฐานข้อมูล (เช่น ยกเลิกใบโดยไม่มีเหตุผล 3–200 ตัวอักษร หรือยอดที่ใช้จากสต็อกสินค้าสำเร็จรูปเกินจำนวนสั่ง) ตรวจแล้วทำรายการอีกครั้ง",
      BOM_INVALID_JOB: "บันทึกงานไม่ได้: ยอดหรือรายงานไม่ถูกต้อง (พักงานต้องมีเหตุผล 3–200 ตัวอักษร · งานที่ผูก WO ของ RubberFlow รับยอดจาก RubberFlow เท่านั้น รายงานผลที่นี่ไม่ได้)",
      BOM_RESET: "ข้อมูล BOM ทดสอบถูกล้างและเริ่มใหม่แล้ว ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาลองทำรายการอีกครั้ง",
      BOM_NOT_DEPLOYED: "ฐานข้อมูลยังไม่มีระบบ BOM (ยังไม่ได้ติดตั้ง migration) ติดต่อผู้ดูแลระบบ",
      BOM_TOO_MANY: "ข้อมูลชุดนี้มากเกินกว่าจะบันทึกในครั้งเดียว (เกิน 5,000 รายการต่อประเภท) แบ่งนำเข้าทีละส่วน",
      BOM_TIMEOUT: "ฐานข้อมูลบันทึกไม่ทันเวลาที่กำหนด ลองใหม่อีกครั้ง",
      BOM_TOO_LARGE: "รูปชิ้นงานรวมกันใหญ่เกินกว่าจะบันทึกในครั้งเดียว",
      BOM_TOO_DEEP: "BOM ซ้อนกันลึกเกิน 30 ชั้น ตรวจว่ามีชิ้นงานใช้ตัวเองเป็นส่วนประกอบหรือไม่",
      BOM_CHILD_NOT_FOUND: "มีส่วนประกอบที่ยังไม่มีในรายการชิ้นงาน",
      BOM_ITEM_NOT_FOUND: "ไม่พบชิ้นงานนี้ในฐานข้อมูล ระบบโหลดข้อมูลล่าสุดให้แล้ว",
      BOM_NOT_FOUND: "ไม่พบรายการนี้ในฐานข้อมูล (อาจถูกลบไปแล้ว)",
      BOM_RB_ONE_COMPOUND: "เส้นยาง (RB) มีสูตรยางได้สูตรเดียว",
      BOM_RB_COMPOUND_MISMATCH: "สูตรยางใน BOM ของเส้นยางต้องตรงกับสูตรในข้อมูลเส้นยาง",
      BOM_REVISION_IMMUTABLE: "BOM revision ที่บันทึกแล้วแก้ไม่ได้ ให้บันทึกเป็น revision ใหม่",
      BOM_REVISION_ORDER: "มี BOM revision ใหม่กว่าในฐานข้อมูลแล้ว โหลดหน้าใหม่แล้วลองอีกครั้ง",
      BOM_ITEM_KIND_LOCKED: "เปลี่ยนชนิดของชิ้นงานที่มี BOM แล้วไม่ได้",
      BOM_CYCLE: "BOM วนกลับมาใช้ชิ้นงานตัวเองเป็นส่วนประกอบ",
    }[code] ?? (code.startsWith("BOM_INVALID") ? `ข้อมูลไม่ผ่านการตรวจของฐานข้อมูล (${code})` : fallback);
    return Object.assign(new Error(message), { code });
  }
  // การชน: ระเบียนที่แตะถูกผู้อื่นแก้ไปก่อน · เวอร์ชันฐานไม่ตรงฐานข้อมูล · เลขซ้ำ · สถานะใบเปลี่ยนไปแล้ว → ตามทันฐานข้อมูลก่อนให้ผู้ใช้ทำรายการใหม่
  const CONFLICT_CODES = Object.freeze(["BOM_STALE", "BOM_INVALID_PAYLOAD", "BOM_CONFLICT", "BOM_INVALID_TRANSITION", "BOM_RESET", "BOM_INSUFFICIENT_STOCK", "BOM_INVALID_RETURN", "BOM_FG_EXCEEDS", "BOM_ROD_EXCEEDS", "BOM_ROD_SLOT_SHORT", "BOM_GR_EXCEEDS", "BOM_GR_ASSIGN_EXCEEDS", "BOM_GR_ASSIGN_STARTED", "BOM_GR_NOT_ASSIGNED", "BOM_GR_START_FIRST", "BOM_REVISION_IMMUTABLE"]);

  // พนักงานที่ล็อกอิน (state.employee ของ app.js: บัญชีทดสอบในโหมดทดสอบ หรือพนักงานจริง) → ผู้ใช้ของ BOM
  // admin → admin · ผู้ช่วยผู้จัดการโรงงานขึ้นไป และผู้จัดการแผนกในสายผลิต → manager · แผนกวางแผน PP → planner · RB/GR/PT/BG/ST/WH → บทบาทของแผนกนั้น · อื่นๆ → ดูอย่างเดียว
  // กลุ่มวางแผน (admin / manager / planner) ตรงกับ private.bom_can_edit ของ 20261130010000: ผู้จัดการแผนกนอกสายผลิต (HR IT MT ฯลฯ) ไม่อยู่ในกลุ่ม
  // สิทธิ์จริงตัดสินที่ฐานข้อมูล (app_bom_save_master) ตรงนี้ใช้ซ่อน/แสดงเมนูและปุ่มเท่านั้น
  const MANAGER_ROLE_CODES = Object.freeze(["assistant_factory_manager", "factory_manager", "general_manager"]);
  // แผนกในสายผลิต (private.bom_production_depts): ผู้จัดการแผนก (department_manager) ของแผนกเหล่านี้อยู่ในกลุ่มวางแผน
  const PRODUCTION_DEPTS = Object.freeze(["RB", "GR", "PT", "BG", "PK", "ST", "WH", "QA", "SR"]);
  // กฎผู้เห็นต้นทุน (modules/cost-rules.js โหลดหลังไฟล์นี้ในเบราว์เซอร์ จึงอ้างตอนเรียกเท่านั้น · ใน Node require ตรง)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const costRules = () => (isNode ? require("./cost-rules.js") : root.MNP_COST_RULES ?? null);
  const DEPT_ROLES = Object.freeze({ PP: "planner", RB: "rb", GR: "gr", PT: "pt", BG: "bg", PK: "pk", ST: "st", WH: "wh", SR: "sr", QA: "qa", SA: "sa" });
  function roleOfEmployee(employee) {
    if (!employee) return "viewer";
    const roleCode = employee.role?.code ?? employee.role_code ?? "";
    const deptCode = String(employee.department?.code ?? employee.department_code ?? "").toUpperCase();
    if (roleCode === "admin") return "admin";
    if (MANAGER_ROLE_CODES.includes(roleCode) || (roleCode === "department_manager" && PRODUCTION_DEPTS.includes(deptCode))) return "manager";
    return DEPT_ROLES[deptCode] ?? "viewer";
  }
  function personaUser(employee) {
    if (!employee) return null;
    const role = roleOfEmployee(employee);
    const deptCode = String(employee.department?.code ?? employee.department_code ?? "").toUpperCase();
    const depts = root.MNP_BOM_RULES?.DEPTS ?? [];
    // dept ใช้แยกงานรายแผนก (DEPTS ของ bom-rules): ฝ่ายวางแผนทำงานบรรจุแทนในงาน PK · แผนกอื่นที่ไม่อยู่ในรายการเก็บรหัสจริงไว้ (ไม่ตรงกับงานใดๆ)
    const dept = depts.includes(deptCode) ? deptCode : role === "planner" ? "PK" : role === "admin" ? "AD" : deptCode;
    const name = `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() || employee.display_name || employee.employee_no || "ผู้ใช้ทดสอบ";
    // roleCode = รหัสบทบาทจริงของบัญชีทดสอบ (เช่น department_manager): สิทธิ์ที่ผูกกับตำแหน่งเฉพาะ เช่น ย้อนรับเข้าคลัง (ผู้จัดการแผนก WH เท่านั้น) ใช้ค่านี้
    // costViewer = ผู้เห็นต้นทุน (MNP_COST_RULES.canSeeCost = private.rf_cost_viewer) ใช้ผ่าน helpers.canSeeCost ของ bom-actions · โหลดกฎต้นทุนไม่ได้ = ไม่ใช่ผู้เห็นต้นทุน (ปิดไว้ก่อน: ไม่มีลิงก์ไปหน้าต้นทุน · ฐานข้อมูลตัดสินเองอยู่แล้ว)
    const cost = costRules();
    return { id: String(employee.id ?? employee.employee_no ?? name), role, dept, name, roleCode: String(employee.role?.code ?? employee.role_code ?? ""), costViewer: cost ? Boolean(cost.canSeeCost(employee)) : false };
  }
  // ใครเห็นเมนูและหน้า BOM (UX ล้วน สิทธิ์จริงตัดสินที่ฐานข้อมูล 20261130010000): โหมดทดสอบ = ทุกบัญชีทดสอบเหมือนเดิม ·
  // ใช้งานจริง = กลุ่มวางแผน (admin · ผู้ช่วยผู้จัดการโรงงานขึ้นไป · ผู้จัดการแผนกในสายผลิต · แผนก PP) และพนักงานแผนก RB GR PT BG PK ST WH SR QA
  // (ตรงกับ private.bom_can_read ที่ RPC ของ BOM ใช้ปฏิเสธข้อมูลจริง: คนอื่นได้ BOM_FORBIDDEN · SR และ QA ตั้งแต่ 20261202010000 คลังแท่งยาว)
  const FLOW_DEPTS = Object.freeze(["PP", "RB", "GR", "PT", "BG", "PK", "ST", "WH", "SR", "QA"]);
  const isPlanner = (employee) => ["admin", "manager", "planner"].includes(roleOfEmployee(employee));
  // ผู้เขียนใบสั่งผลิตและลูกค้า (20261226010000 · คำตอบเจ้าของข้อ 7): ฝ่ายขาย (แผนก SA ทุกบทบาท = private.bom_can_sell) และกลุ่มวางแผนของใบสั่งผลิต
  // (แผนก PP · ผู้ช่วยผู้จัดการโรงงานขึ้นไป · admin = private.bom_can_plan_orders) · ผู้จัดการแผนกในสายผลิตยังเป็น isPlanner สำหรับส่วนอื่น แต่ไม่ใช่ผู้เขียนใบ
  const deptOfEmployee = (employee) => String(employee?.department?.code ?? employee?.department_code ?? "").toUpperCase();
  const roleCodeOf = (employee) => employee?.role?.code ?? employee?.role_code ?? "";
  const canSell = (employee) => Boolean(employee) && deptOfEmployee(employee) === "SA";
  const canPlanOrders = (employee) => Boolean(employee) && (deptOfEmployee(employee) === "PP" || roleCodeOf(employee) === "admin" || MANAGER_ROLE_CODES.includes(roleCodeOf(employee)));
  const canOrder = (employee) => canSell(employee) || canPlanOrders(employee);
  // ผู้ใช้สั่ง 2026-11-18: ใช้ได้เฉพาะในโหมดทดสอบ (sandbox) จนกว่าผู้ใช้สั่งใช้จริงสำหรับฝ่ายโรงงานทั้งหมด · นอกโหมดทดสอบไม่มีใครเห็น รวม admin (เปลี่ยน REAL_STAFF_OPEN เป็น true ที่นี่และใน rubberflow-store.js)
  const REAL_STAFF_OPEN = false;
  function usesBom(employee) {
    if (!employee) return false;
    if (employee.isSandbox === true) return true;
    if (!REAL_STAFF_OPEN) return false;
    return isPlanner(employee) || FLOW_DEPTS.includes(String(employee.department?.code ?? employee.department_code ?? "").toUpperCase());
  }

  // รูปตารางของ app_bom_master_slim / app_bom_lines (20270222010000): { cols: [ชื่อช่อง], opt: [ช่องที่ไม่มีในระเบียนเมื่อเป็น null], rows: [[ค่าตามลำดับ cols]] }
  // → ระเบียนรูปเดียวกับ app_bom_master (ลำดับคีย์ตาม cols ซึ่งเรียงแบบ jsonb แล้ว) · รูปอื่น = null
  const isTable = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value) && Array.isArray(value.cols) && Array.isArray(value.rows ?? []);
  function decodeRows(cols, opt, rows) {
    const names = cols.map((col) => String(col));
    const optional = new Set((Array.isArray(opt) ? opt : []).map((col) => String(col)));
    return (Array.isArray(rows) ? rows : []).filter(Array.isArray).map((row) => {
      const record = {};
      names.forEach((name, index) => {
        const value = row[index] === undefined ? null : row[index];
        if (value === null && optional.has(name)) return;
        record[name] = value;
      });
      return record;
    });
  }
  // snapshot แบบกระชับ (slim = true): items / boms เป็นรูปตาราง และ BOM ไม่มี lines (โหลดทีหลังด้วย app_bom_lines) · รูปเดิม (app_bom_master) ใช้ได้เหมือนเดิม
  function normalizeSnapshot(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("ข้อมูล BOM จากฐานข้อมูลอยู่ในรูปแบบที่ไม่รู้จัก");
    const snapshot = { version: value.version ?? 0, epoch: typeof value.epoch === "string" ? value.epoch : null };
    for (const list of REMOTE_LISTS) {
      const entry = value[list];
      snapshot[list] = isTable(entry) ? decodeRows(entry.cols, entry.opt, entry.rows) : Array.isArray(entry) ? entry : [];
    }
    return snapshot;
  }
  // บรรทัดสูตรจาก app_bom_lines: { version, epoch, cols, opt, boms: { <เลข BOM>: rows } } → { epoch, map: Map(เลข BOM → บรรทัด) }
  function normalizeLines(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || !Array.isArray(value.cols) || !value.boms || typeof value.boms !== "object" || Array.isArray(value.boms)) {
      throw new Error("ข้อมูลบรรทัดสูตร BOM จากฐานข้อมูลอยู่ในรูปแบบที่ไม่รู้จัก");
    }
    const map = new Map();
    for (const [id, rows] of Object.entries(value.boms)) map.set(id, decodeRows(value.cols, value.opt, rows));
    return { epoch: typeof value.epoch === "string" ? value.epoch : null, version: Number.isFinite(value.version) ? value.version : 0, map };
  }
  // บันทึกการใช้งานจาก app_bom_audit: [{at, user, action, detail}] ใหม่สุดก่อน · at เป็นเวลา ISO หรือมิลลิวินาที
  function normalizeAudit(rows) {
    if (!Array.isArray(rows)) throw new Error("บันทึกการใช้งานจากฐานข้อมูลอยู่ในรูปแบบที่ไม่รู้จัก");
    return rows.map((row) => {
      const at = typeof row?.at === "number" ? row.at : Date.parse(String(row?.at ?? ""));
      // entries = ข้อความที่ผู้บันทึกเขียนเอง (หมายเหตุรอง) · action / detail ที่เซิร์ฟเวอร์บันทึกเองเป็นบรรทัดหลัก
      const entries = (Array.isArray(row?.entries) ? row.entries : []).map((entry) => ({ action: String(entry?.action ?? ""), detail: String(entry?.detail ?? "") }));
      return { at: Number.isFinite(at) ? at : 0, user: String(row?.user ?? ""), action: String(row?.action ?? ""), detail: String(row?.detail ?? ""), entries };
    });
  }
  // รายการบันทึกการใช้งานของคำสั่งหนึ่ง (เก่าสุดก่อน): ฐานข้อมูลรับไม่เกิน 20 รายการ ชื่อการกระทำไม่เกิน 80 ตัวอักษร รายละเอียดไม่เกิน 300 · เกินกว่านั้นรวมท้ายเป็นรายการเดียว
  const AUDIT_MAX = 20;
  function auditPayload(entries) {
    const list = [...entries].reverse().map((entry) => ({ action: String(entry.action ?? "").slice(0, 80), detail: String(entry.detail ?? "").slice(0, 300) }));
    if (list.length <= AUDIT_MAX) return list;
    return [...list.slice(0, AUDIT_MAX - 1), { action: "รายการเพิ่มเติม", detail: `อีก ${list.length - (AUDIT_MAX - 1)} รายการในคำสั่งเดียวกัน` }];
  }
  const AUDIT_FRESH_MS = 3000; // หน้าบันทึกการใช้งานวาดซ้ำภายในช่วงนี้ไม่ดึงใหม่ (ดึงใหม่เมื่อมีการบันทึกหรือกดโหลดใหม่)

  // คำสั่งที่ใหญ่เกินจะบันทึกครั้งเดียว (นำเข้าชีต DATA ทั้งไฟล์ ราว 5 MB): ฐานข้อมูลตัดคำสั่งของบัญชีผู้ใช้ที่นานเกิน 8 วินาที (statement_timeout ของ authenticated)
  // จึงแบ่งส่งหลายครั้ง ครั้งละไม่เกิน SAVE_BATCH_RECORDS ระเบียน / SAVE_BATCH_BYTES ตัวอักษร ตามลำดับที่ฐานข้อมูลเขียน (สูตรยาง สี ขั้นตอน → ชิ้นงาน → ชุดสี แพ็กเกจ → BOM → routing)
  // ระเบียนที่ถูกอ้างจึงถึงฐานข้อมูลก่อนระเบียนที่อ้าง · แบ่งเฉพาะข้อมูลหลักที่ไม่มีการลบ (ใบสั่งผลิต งาน ลูกค้า และการลบ ส่งครั้งเดียวทั้งคำสั่งเหมือนเดิม)
  const SAVE_BATCH_RECORDS = 300;
  const SAVE_BATCH_BYTES = 250_000;
  const SAVE_ORDER = Object.freeze(["compounds", "colors", "processes", "items", "colorSets", "packages", "boms", "routings"]);
  function splitForSave(changes) {
    const lists = Object.keys(changes);
    if (lists.some((list) => !SAVE_ORDER.includes(list) || changes[list].delete?.length)) return [changes];
    const sized = SAVE_ORDER.flatMap((list) => (changes[list]?.upsert ?? []).map((record) => ({ list, record, bytes: JSON.stringify(record).length })));
    const totalBytes = sized.reduce((sum, entry) => sum + entry.bytes, 0);
    if (sized.length <= SAVE_BATCH_RECORDS && totalBytes <= SAVE_BATCH_BYTES) return [changes];
    const batches = [];
    let batch = {};
    let count = 0;
    let bytes = 0;
    for (const { list, record, bytes: size } of sized) {
      if (count && (count + 1 > SAVE_BATCH_RECORDS || bytes + size > SAVE_BATCH_BYTES)) {
        batches.push(batch);
        batch = {};
        count = 0;
        bytes = 0;
      }
      (batch[list] ??= { upsert: [] }).upsert.push(record);
      count += 1;
      bytes += size;
    }
    if (count) batches.push(batch);
    return batches;
  }
  // ส่วนต่างของการบันทึกหลายครั้งต่อกัน → ส่วนต่างเดียวตั้งแต่เวอร์ชันฐานของครั้งแรก (เหมือนบันทึกครั้งเดียว) · ระเบียนเดียวกันใช้ค่าจากครั้งหลังสุด (ลบแล้วเพิ่ม หรือเพิ่มแล้วลบ)
  function combineDeltas(deltas) {
    const last = deltas[deltas.length - 1];
    if (deltas.length === 1) return last;
    const changes = {};
    for (const list of REMOTE_LISTS) {
      const latest = new Map();
      for (const delta of deltas) {
        for (const target of delta.changes[list].delete) latest.set(deleteKey(list, target), { target });
        for (const record of delta.changes[list].upsert) latest.set(MASTER_KEY[list](record), { record });
      }
      const values = [...latest.values()];
      changes[list] = { upsert: values.filter((entry) => entry.record).map((entry) => entry.record), delete: values.filter((entry) => entry.target).map((entry) => entry.target) };
    }
    const out = { version: last.version, epoch: last.epoch, changes };
    const rubberflow = deltas.map((delta) => delta.rubberflow).filter(Boolean);
    if (rubberflow.length) out.rubberflow = rubberflow[rubberflow.length - 1];
    return out;
  }

  // shouldHold() = หน้ามีฟอร์มที่แก้ค้าง/เปิด dialog อยู่ (หน้าส่งมา): ระหว่างนั้นข้อมูลของผู้อื่นที่มากับ catchUp หรือคำตอบของการบันทึกห้ามรวมเข้า data และห้ามขยับเวอร์ชันฐาน
  function createRemoteStore({ actions, now, remote, persona, idSuffix = randomSuffix, shouldHold: pageHolds = () => false, rfOrders = () => null }) {
    const shouldHold = () => { try { return Boolean(pageHolds()); } catch { return false; } };
    const canPlan = (user) => (typeof actions.helpers?.canPlan === "function" ? actions.helpers.canPlan(user) : true);
    let snapshot = null; // ข้อมูลชุดล่าสุดจากฐานข้อมูล (null = ยังไม่โหลด)
    let data = null; // ข้อมูลที่หน้าใช้: ตามฐานข้อมูล + ที่เพิ่งแก้และรอบันทึก · audit ว่างเสมอ (ดูจาก audit())
    let counters = {}; // ตัวนับเลข BOM/RT/JOB ในหน่วยความจำ (ตั้งต้นจากเลขสูงสุดที่มี ทุกครั้งที่รันคำสั่ง)
    let status = "idle"; // idle · loading · ready · error
    let loadError = null;
    let busy = false;
    let progress = null; // คำสั่งที่แบ่งส่งหลายครั้ง: { done, total } ระหว่างส่ง · ครั้งเดียว = null
    let loading = null;
    let catching = null;
    let newerPending = false; // ฐานข้อมูลมีข้อมูลใหม่ของผู้อื่นที่ยังไม่รวม เพราะผู้ใช้มีฟอร์มที่แก้ค้างอยู่ (เวอร์ชันฐานของฟอร์มต้องไม่ขยับ)
    let auditView = { status: "idle", entries: [], error: null };
    let auditAt = 0;
    let auditStale = true;
    let auditLoading = null;
    const listeners = new Set();
    const emit = (event) => { for (const listener of [...listeners]) { try { listener(event); } catch { /* ผู้ฟังพังไม่ทำให้ store พัง */ } } };
    // ชุดข้อมูลเป็นของบัญชีที่ทำหน้าที่ตอนโหลด: ฐานข้อมูลส่งราคาต้นทุนของชิ้นงาน (unitCost) และรายละเอียดการตั้งราคาในบันทึกการใช้งานเฉพาะผู้เห็นต้นทุน (20270110010000)
    // เปลี่ยนบัญชีทดสอบแล้ว (persona().id ไม่ตรง snapshotFor) = ทิ้งชุดเดิมและบันทึกการใช้งานแล้วโหลดใหม่ทั้งชุด ไม่งั้นระเบียนที่โหลดมาในนามผู้ไม่เห็นต้นทุน (ไม่มี unitCost)
    // ถูกส่งทั้งระเบียนในนามผู้เห็นต้นทุนแล้วฐานข้อมูลล้างราคาที่เก็บไว้ หรือผู้ไม่เห็นต้นทุนยังมีราคาค้างในหน่วยความจำ · ระหว่างบันทึกไม่ทิ้ง (คำตอบรวมเข้าชุดเดิม ครั้งถัดไปจึงโหลดใหม่)
    // run() ปฏิเสธคำสั่งของชุดที่ไม่ใช่ของบัญชีปัจจุบันเสมอ (ฟอร์มที่กรอกค้างจากก่อนเปลี่ยนบัญชีจึงไม่ถูกส่งไปกับชุดเก่า)
    const personaKey = () => { try { return persona()?.id ?? null; } catch { return null; } };
    let snapshotFor = null; // personaKey() ตอนเริ่มโหลดชุดที่ถืออยู่ (หรือกำลังโหลด)
    let loadToken = 0; // การโหลดทั้งชุดครั้งล่าสุด: ผลของครั้งก่อนที่มาถึงทีหลังถูกทิ้ง
    const PERSONA_RELOAD_TEXT = "เปลี่ยนบัญชีที่ทำหน้าที่แล้ว ระบบกำลังโหลดข้อมูล BOM ของบัญชีนี้ใหม่ ทำรายการอีกครั้งเมื่อโหลดเสร็จ";
    function syncPersona() {
      if (status === "idle" || busy || snapshotFor === personaKey()) return false;
      snapshot = null;
      data = null;
      newerPending = false;
      auditView = { status: "idle", entries: [], error: null };
      auditStale = true;
      reload();
      return true;
    }

    // บรรทัดสูตร BOM (20270222010000): snapshot แบบกระชับไม่มี lines · โหลดทั้งหมดครั้งเดียวด้วย ensureLines() เมื่อหน้าที่ใช้บรรทัดเปิด หรือคำสั่งต้องอ่านบรรทัด
    // บรรทัดของ BOM เลขเดิมแก้ได้ (saveBom แก้ฉบับที่ยังไม่ปล่อย · bom_save_boms ลบแล้วใส่ใหม่ใต้เลขเดิม) จึงจำไว้ตามเลข BOM พร้อมรุ่นข้อมูลที่แคชถูกต้องถึง (version)
    // ส่วนต่างและคำตอบของการบันทึกส่ง BOM ที่เปลี่ยนพร้อม lines: รวมเข้าแคชและเลื่อนรุ่นของแคชเมื่อแคชตามทันจุดเริ่มของส่วนต่างนั้น
    // snapshot ที่โหลดทั้งชุดใหม่เติมจากแคชได้เฉพาะเมื่อแคชใหม่เท่าหรือกว่า snapshot (รอบข้อมูลเดียวกัน) · ไม่งั้นดึงบรรทัดใหม่
    // ระเบียน BOM ใน data ที่ยังไม่มีบรรทัดมี lines เป็นตัวอ่าน (ไม่นับเป็นช่องของระเบียน): หน้าอ่าน = ได้ [] และสั่งโหลด (วาดใหม่เมื่อเสร็จ ด้วย event lines)
    // ระหว่างรันคำสั่ง (strictLines) = โยน BOM_LINES_LOADING: run() ไม่บันทึกอะไร สั่งโหลด และคืนข้อผิดพลาดนี้ (หน้า BOM โหลดเสร็จแล้วทำคำสั่งเดิมให้อีกครั้ง)
    let linesCache = null; // { epoch, version, map: Map(เลข BOM → บรรทัด) } · version = รุ่นข้อมูลที่บรรทัดทุกใบในแคชถูกต้องถึง
    let linesLoading = null;
    let linesError = null;
    let linesRetries = 0;
    let strictLines = false;
    const LINES_LOADING_TEXT = "กำลังโหลดบรรทัดสูตร BOM รอสักครู่แล้วลองอีกครั้ง";
    const linesLoadingError = () => Object.assign(new Error(LINES_LOADING_TEXT), { code: "BOM_LINES_LOADING" });
    const EMPTY_LINES = Object.freeze([]);
    const hasLines = (bom) => Array.isArray(Object.getOwnPropertyDescriptor(bom ?? {}, "lines")?.value);
    const setLines = (bom, lines) => Object.defineProperty(bom, "lines", { value: lines, writable: true, enumerable: true, configurable: true });
    function linesNeeded() {
      if (strictLines) throw linesLoadingError();
      ensureLines();
      return EMPTY_LINES;
    }
    function armLines(records) {
      for (const bom of records ?? []) {
        if (!bom || typeof bom !== "object" || Object.hasOwn(bom, "lines")) continue;
        Object.defineProperty(bom, "lines", { configurable: true, enumerable: false, get: linesNeeded, set(value) { setLines(this, value); } });
      }
    }
    const sameEpoch = (cache, base) => Boolean(cache) && Boolean(base) && (cache.epoch ?? null) === (base.epoch ?? null);
    const cacheCovers = (base) => sameEpoch(linesCache, base) && (linesCache.version ?? -1) >= (base.version ?? 0);
    function fillLines(records, base, copy) {
      if (!cacheCovers(base)) return;
      for (const bom of records ?? []) if (bom && !hasLines(bom) && linesCache.map.has(bom.id)) setLines(bom, copy ? clone(linesCache.map.get(bom.id)) : linesCache.map.get(bom.id));
    }
    // ส่วนต่างจาก base.version ถึง toVersion: ถ้าแคชถูกต้องถึง base.version แล้ว เมื่อรวม BOM ที่เปลี่ยนเข้าไปแคชก็ถูกต้องถึง toVersion
    function rememberLines(base, records, toVersion) {
      if (!base || !sameEpoch(linesCache, base)) return;
      for (const bom of records ?? []) if (bom?.id && hasLines(bom)) linesCache.map.set(bom.id, bom.lines);
      if ((linesCache.version ?? -1) >= (base.version ?? 0) && Number.isFinite(toVersion)) linesCache.version = Math.max(linesCache.version, toVersion);
    }
    function linesReady() {
      return status === "ready" && Boolean(snapshot) && (snapshot.boms ?? []).every(hasLines);
    }
    // โหลดบรรทัดสูตรทั้งหมด (ครั้งเดียวจนกว่าจะได้) · คืน Promise<boolean> = พร้อมแล้วหรือไม่ · ไม่สำเร็จ = event lines-failed (หน้าบอกและให้ลองอีกครั้ง)
    function ensureLines() {
      if (status === "loading" && loading) return loading.then(() => ensureLines());
      if (status !== "ready" || !snapshot) return Promise.resolve(false);
      if (linesReady()) return Promise.resolve(true);
      if (linesLoading) return linesLoading;
      if (typeof remote.lines !== "function") {
        linesError = mapRemoteError({ code: "PGRST202" });
        return Promise.resolve(false);
      }
      linesError = null;
      const forKey = personaKey();
      let again = false;
      const attempt = Promise.resolve().then(() => remote.lines()).then(normalizeLines).then(
        (fetched) => {
          if (!snapshot || forKey !== personaKey()) return false;
          // ล้างข้อมูลทดสอบระหว่างนั้น (รอบข้อมูลไม่ตรงชุดที่ถือ): เลข BOM เดิมอาจเป็นคนละใบแล้ว ไม่ใช้ผลนี้ ตามทันก่อน (โหลดทั้งชุดใหม่) แล้วหน้าเรียกอีกครั้ง
          if ((fetched.epoch ?? null) !== (snapshot.epoch ?? null)) { catchUp(); return false; }
          // ผลเก่ากว่าชุดที่ถือ (โหลดทั้งชุดใหม่ระหว่างดึง): BOM ที่เปลี่ยนหรือเพิ่มหลังผลนี้ไม่ถูกต้อง ดึงใหม่ (ไม่ตั้งเป็นไม่มีบรรทัด)
          if (fetched.version < (snapshot.version ?? 0)) {
            if (linesRetries < 3) { linesRetries += 1; again = true; return false; }
            // ดึงแล้วยังไม่ทันหลายครั้ง (ข้อมูลเปลี่ยนเร็วมาก): แจ้งไม่สำเร็จ หน้ามีปุ่มลองอีกครั้ง
            linesRetries = 0;
            linesError = mapRemoteError(new Error("บรรทัดสูตร BOM ไม่ทันข้อมูลล่าสุด ลองอีกครั้ง"), "โหลดบรรทัดสูตร BOM ไม่สำเร็จ");
            emit({ type: "lines-failed", error: linesError });
            return false;
          }
          linesRetries = 0;
          // ผลที่เพิ่งดึงชนะแคช (แคชอาจเก่า) · ผลใหม่กว่าชุดที่ถือได้: ระเบียนที่เปลี่ยนระหว่างนั้นมากับส่วนต่างถัดไปพร้อมบรรทัด
          linesCache = { epoch: snapshot.epoch ?? null, version: fetched.version, map: new Map(fetched.map) };
          for (const bom of snapshot.boms ?? []) if (bom && hasLines(bom) && !linesCache.map.has(bom.id)) linesCache.map.set(bom.id, bom.lines);
          for (const bom of snapshot.boms ?? []) if (bom && linesCache.map.has(bom.id)) setLines(bom, linesCache.map.get(bom.id));
          // BOM ที่ไม่อยู่ในผล (ไม่ควรมี: เลข BOM ไม่ถูกลบ) = ไม่มีบรรทัด ไม่งั้นหน้าสั่งโหลดวนไม่จบ
          for (const bom of snapshot.boms ?? []) if (!hasLines(bom)) setLines(bom, []);
          for (const bom of data?.boms ?? []) if (bom && linesCache.map.has(bom.id) && !hasLines(bom)) setLines(bom, clone(linesCache.map.get(bom.id)));
          for (const bom of data?.boms ?? []) if (!hasLines(bom)) setLines(bom, []);
          emit({ type: "lines" });
          return true;
        },
        (error) => {
          linesRetries = 0;
          linesError = mapRemoteError(error, "โหลดบรรทัดสูตร BOM ไม่สำเร็จ");
          emit({ type: "lines-failed", error: linesError });
          return false;
        },
      );
      // ผู้เรียกพร้อมกันได้ผลสุดท้าย (รวมการดึงอีกครั้ง) · ไม่ reject (หน้าและ getter ไม่ต้อง catch)
      const settle = (ready) => { if (linesLoading === chain) linesLoading = null; return again ? ensureLines() : ready; };
      const chain = attempt.then(settle, () => { if (linesLoading === chain) linesLoading = null; linesRetries = 0; return false; });
      linesLoading = chain;
      return chain;
    }

    function assemble() {
      fillLines(snapshot?.boms, snapshot, false);
      const lists = Object.fromEntries(REMOTE_LISTS.map((list) => [list, clone(snapshot?.[list] ?? [])]));
      data = { version: STATE_VERSION, users: [], counters, audit: [], ...lists };
      armLines(data.boms);
    }
    function init() {
      if (!data) assemble();
    }
    function fetchSnapshot() {
      return Promise.resolve().then(() => remote.load());
    }
    // รวมส่วนต่างเข้าชุดข้อมูลของฐานข้อมูล (snapshot) และเข้า data ที่หน้าใช้ถ้า intoData · คืน true ถ้าเนื้อหาใน data ต่างไปจากเดิม (ต้องวาดหน้าใหม่)
    function snapshotWith(base, delta) {
      rememberLines(base, delta.changes.boms?.upsert, delta.version);
      const next = { ...base, version: Math.max(base.version ?? 0, delta.version), epoch: base.epoch ?? delta.epoch ?? null };
      for (const list of REMOTE_LISTS) next[list] = applyEntry(list, base[list], delta.changes[list], false).records;
      return next;
    }
    function mergeDelta(delta, intoData) {
      const nextSnapshot = snapshotWith(snapshot, delta);
      const nextData = intoData ? { ...data } : null;
      let changed = false;
      for (const list of REMOTE_LISTS) {
        if (nextData) {
          const result = applyEntry(list, data[list], delta.changes[list], true);
          nextData[list] = result.records;
          if (result.changed) changed = true;
        }
      }
      snapshot = nextSnapshot;
      if (nextData) data = nextData;
      if (changed) auditStale = true;
      return changed;
    }
    // ฐานข้อมูลเริ่มรอบข้อมูลใหม่ (ล้างข้อมูลทดสอบ) ตั้งแต่ที่เราโหลดมา: ส่วนต่างตั้งแต่เวอร์ชันเดิมบอกไม่ได้ว่าระเบียนไหนถูกลบ ต้องโหลดทั้งชุด
    const epochChanged = (delta) => Boolean(snapshot?.epoch) && Boolean(delta.epoch) && delta.epoch !== snapshot.epoch;
    // ตามทันฐานข้อมูลหลังชน: ส่วนต่างตั้งแต่เวอร์ชันที่มี · ไม่ได้ (เครือข่าย เวอร์ชันไม่ตรงฐานข้อมูล หรือเปลี่ยนรอบข้อมูล) ก็โหลดทั้งชุด · ไม่ได้อีกก็ใช้ชุดเดิม ลองใหม่ได้ภายหลัง
    // คืนชุดข้อมูลใหม่โดยยังไม่ตั้งเป็น snapshot (ผู้เรียกตรวจว่าผู้ใช้ไม่ได้เริ่มแก้ฟอร์มระหว่างรอก่อน) · null = ใช้ชุดเดิม
    async function fetchSnapshotAfterConflict() {
      try {
        const delta = normalizeDelta(await remote.since(snapshot.version));
        if (epochChanged(delta)) throw new Error("epoch changed");
        return snapshotWith(snapshot, delta);
      } catch {
        try { return normalizeSnapshot(await fetchSnapshot()); } catch { return null; }
      }
    }
    const deltaHasRecords = (delta) => REMOTE_LISTS.some((list) => delta.changes[list].upsert.length || delta.changes[list].delete.length);
    // ส่วนต่างมีระเบียนที่ไม่ได้อยู่ในสิ่งที่เราเพิ่งส่ง (ของผู้อื่น หรือที่ฐานข้อมูลแก้เอง) · ระเบียนของเราที่ฐานข้อมูลประทับเวลา/ผู้บันทึกใหม่ไม่นับ
    // ใบที่ฐานข้อมูลเปลี่ยน released → in_progress เองเพราะงานของคำสั่งนี้เริ่ม (เนื้อหาใบเหมือนเดิมทุกช่อง) นับเป็นของเรา ไม่ใช่การบันทึกของผู้อื่น
    const isOwnStartFlip = (record, sent, before) => {
      const prev = (before?.orders ?? []).find((order) => order.id === record.id);
      return Boolean(prev) && prev.status === "released" && record.status === "in_progress" && sameValue(withoutKeys(prev, ["status"]), withoutKeys(record, ["status"]))
        && (sent.jobs?.upsert ?? []).some((job) => job.orderId === record.id);
    };
    function hasForeignRecords(delta, sent, before) {
      return REMOTE_LISTS.some((list) => {
        if (list === "stock" || SERVER_WRITTEN.includes(list)) return false;
        const key = MASTER_KEY[list];
        const mine = new Set((sent[list]?.upsert ?? []).map(key));
        const removed = new Set((sent[list]?.delete ?? []).map((target) => deleteKey(list, target)));
        return delta.changes[list].upsert.some((record) => !mine.has(key(record)) && !(list === "orders" && isOwnStartFlip(record, sent, before)))
          || delta.changes[list].delete.some((target) => !removed.has(deleteKey(list, target)));
      });
    }
    // ส่วนของคำตอบที่เป็นระเบียนที่เราส่งเอง (กุญแจตรงกับที่ส่ง) · version = เวอร์ชันฐานเดิม (ไม่ขยับ)
    function ownRecordsOf(delta, sent, version) {
      const changes = {};
      for (const list of REMOTE_LISTS) {
        const key = MASTER_KEY[list];
        const mine = new Set((sent[list]?.upsert ?? []).map(key));
        const removed = new Set((sent[list]?.delete ?? []).map((target) => deleteKey(list, target)));
        changes[list] = { upsert: delta.changes[list].upsert.filter((record) => mine.has(key(record))), delete: delta.changes[list].delete.filter((target) => removed.has(deleteKey(list, target))) };
      }
      return { version, changes };
    }
    // หน้ากลับมาโฟกัส: ดึงส่วนต่างของผู้อื่นเข้ามาเงียบๆ วาดหน้าใหม่ (event synced) เฉพาะเมื่อเนื้อหาที่แสดงเปลี่ยนจริง
    // shouldHold ของ store (หรือที่ส่งมาตรงนี้ · เรียกตอนส่วนต่างมาถึง) เป็นจริง = ผู้ใช้มีฟอร์มที่แก้ค้าง: ห้ามรวมเข้า data และห้ามขยับเวอร์ชันฐาน ไม่งั้นการบันทึกถัดไปที่คำนวณจากฟอร์มเก่าจะส่งไปพร้อมเวอร์ชันใหม่
    // แล้วฐานข้อมูลมองไม่เห็นว่าชน (ทับงานของผู้อื่นเงียบๆ) · จำแค่ว่ามีข้อมูลใหม่ (event pending ครั้งเดียว) ตอนบันทึกฐานข้อมูลตรวจชนจากเวอร์ชันฐานเดิมและตอบส่วนต่างทั้งหมดตั้งแต่นั้นกลับมา
    // ไม่ทำขณะบันทึกอยู่ และทิ้งผลถ้ามี action เริ่มระหว่างรอ (ข้อมูลที่แสดงมีส่วนที่ผู้ใช้เพิ่งแก้) · ผิดพลาด = เงียบ รอบโฟกัสถัดไปลองใหม่
    // เวอร์ชันของเราล้ำหน้าฐานข้อมูล (BOM_INVALID_PAYLOAD เช่น ล้างข้อมูลทดสอบ) = โหลดทั้งชุดแทนส่วนต่าง (เงียบ ไม่เปลี่ยนสถานะเป็นกำลังโหลด · ไม่ทำถ้ามีฟอร์มค้าง)
    function catchUp(extraHold = () => false) {
      const holding = () => shouldHold() || Boolean(extraHold());
      if (syncPersona()) return loading.then(() => false);
      if (status !== "ready" || busy) return Promise.resolve(false);
      if (catching) return catching;
      const base = snapshot.version;
      // เปลี่ยนบัญชีระหว่างรอ: ส่วนต่างที่ได้เป็นมุมมองของบัญชีใหม่ ไม่รวมเข้าชุดของบัญชีเดิม (syncPersona โหลดทั้งชุดใหม่)
      const moved = () => !snapshot || snapshot.version !== base || snapshotFor !== personaKey();
      // โหลดทั้งชุดแทนส่วนต่าง (เวอร์ชันล้ำหน้าฐานข้อมูล หรือเปลี่ยนรอบข้อมูล) เงียบ ไม่เปลี่ยนสถานะเป็นกำลังโหลด
      const fullReload = async () => {
        let full;
        try { full = normalizeSnapshot(await fetchSnapshot()); } catch { return false; }
        // ระหว่างรอโหลดทั้งชุด ผู้ใช้อาจเริ่มบันทึก/แก้ฟอร์ม หรือมีคนขยับเวอร์ชันฐาน: ทิ้งผล (รอบโฟกัสถัดไปลองใหม่)
        if (busy || moved() || holding()) return false;
        snapshot = full;
        newerPending = false;
        auditStale = true;
        assemble();
        emit({ type: "synced", changed: true });
        return true;
      };
      catching = Promise.resolve().then(() => remote.since(base)).then(normalizeDelta).then(
        (delta) => {
          if (busy || moved()) return false;
          if (holding()) {
            if ((deltaHasRecords(delta) || epochChanged(delta)) && !newerPending) { newerPending = true; emit({ type: "pending" }); }
            return false;
          }
          if (epochChanged(delta)) return fullReload();
          newerPending = false;
          const changed = mergeDelta(delta, true);
          if (changed) emit({ type: "synced", changed });
          return changed;
        },
        async (error) => {
          if (busy || moved() || holding() || mapRemoteError(error).code !== "BOM_INVALID_PAYLOAD") return false;
          return fullReload();
        },
      ).finally(() => { catching = null; });
      return catching;
    }
    function reload() {
      init();
      status = "loading";
      loadError = null;
      snapshotFor = personaKey();
      const token = ++loadToken;
      emit({ type: "status" });
      loading = fetchSnapshot().then(normalizeSnapshot).then(
        (value) => { if (token !== loadToken) return; snapshot = value; newerPending = false; auditStale = true; assemble(); status = "ready"; emit({ type: "loaded" }); },
        (error) => { if (token !== loadToken) return; loadError = mapRemoteError(error, "โหลดข้อมูล BOM ไม่สำเร็จ"); status = "error"; emit({ type: "load-failed", error: loadError }); },
      );
      return loading;
    }
    // โหลดครั้งแรกเท่านั้น: หลังโหลดไม่สำเร็จไม่โหลดซ้ำเองทุกครั้งที่วาดหน้า (วนไม่จบ) ผู้ใช้กดลองอีกครั้ง = reload() · เปลี่ยนบัญชีที่ทำหน้าที่ = โหลดใหม่ (syncPersona)
    function ensureLoaded() {
      init();
      if (syncPersona()) return loading;
      if (status === "idle") return reload();
      return status === "loading" ? loading : Promise.resolve();
    }

    const blocked = (text, extra = {}) => ({ ok: false, error: new Error(text), ...extra });
    function run(name, payload) {
      init();
      const action = actions[name];
      if (typeof action !== "function") return { ok: false, error: new Error(`ไม่รู้จักคำสั่ง ${name}`) };
      if (syncPersona()) return blocked(PERSONA_RELOAD_TEXT);
      // ทีละรายการ: ระหว่างบันทึกรายการก่อนหน้า (รอผลจากฐานข้อมูลเพื่อรู้เลขรุ่นใหม่) รายการถัดไปถูกปฏิเสธ ไม่เข้าคิว
      if (status !== "ready") return blocked(status === "loading" ? "กำลังโหลดข้อมูล BOM รอสักครู่แล้วลองอีกครั้ง" : "ยังโหลดข้อมูล BOM ไม่ได้ โหลดหน้าใหม่แล้วลองอีกครั้ง");
      if (busy) return blocked("กำลังบันทึกรายการก่อนหน้า รอสักครู่แล้วลองอีกครั้ง", { busy: true });
      if (snapshotFor !== personaKey()) return blocked(PERSONA_RELOAD_TEXT);
      const before = data;
      const user = persona();
      const draft = clone(data);
      armLines(draft.boms); // BOM ที่ยังไม่มีบรรทัด: คำสั่งที่อ่านบรรทัด = BOM_LINES_LOADING (ไม่บันทึก สั่งโหลด) แทนการคำนวณจากบรรทัดว่าง
      draft.audit = []; // action เขียนบันทึกการใช้งานลงร่างนี้ แล้วส่งไปกับการบันทึก (ฐานข้อมูลเก็บ ไม่เก็บในเครื่อง)
      seedCounters(draft);
      let result;
      strictLines = true;
      try {
        result = action(draft, payload ?? {}, { now: now(), user, idSuffix, remote: true, rfOrders: rfOrders() });
        materializeProcesses(draft, before);
      } catch (error) {
        if (error?.code === "BOM_LINES_LOADING") { strictLines = false; ensureLines(); return { ok: false, error: linesLoadingError(), linesLoading: true }; }
        return { ok: false, error };
      } finally {
        strictLines = false;
      }
      const changes = diffMaster(before, draft, name);
      // กันไว้อีกชั้น: ระเบียน BOM ที่จะส่งต้องมีบรรทัดครบเสมอ (ส่ง BOM ที่ไม่มี lines = ฐานข้อมูลอ่านเป็นบรรทัดว่าง)
      if ((changes.boms?.upsert ?? []).some((bom) => !Array.isArray(bom?.lines))) { ensureLines(); return { ok: false, error: linesLoadingError(), linesLoading: true }; }
      const auditEntries = auditPayload(draft.audit);
      draft.audit = [];
      data = draft;
      const previousCounters = counters; // คำสั่งที่ฐานข้อมูลไม่รับ: เลขที่นับไปแล้วย้อนกลับด้วย
      counters = draft.counters;
      const sent = RETURN_ACTIONS.includes(name) && result?.request ? { partReturns: { upsert: [clone(result.request)] } }
        : FG_ACTIONS.includes(name) && result?.request ? { fgMoves: { upsert: [clone(result.request)] } }
        : Object.hasOwn(ROD_ACTIONS, name) && Array.isArray(result?.request) ? { [ROD_ACTIONS[name]]: { upsert: clone(result.request) } }
        : Object.hasOwn(SECTION_ACTIONS, name) && Array.isArray(result?.request) ? { [SECTION_ACTIONS[name]]: { upsert: clone(result.request) } }
        // การแจ้งของฝ่ายขาย: แถวตัดสินเดียว + แถวใบ (หยุด = ยกเลิกใบ · ผลิตต่อ = ใบที่ตั้งทางเลือก) · ส่วนอื่นไม่ไปด้วย (ฐานข้อมูลปฏิเสธ BOM_INVALID_REQUEST)
        : Object.hasOwn(REQUEST_ACTIONS, name) && Array.isArray(result?.request) ? { ...(changes.orders?.upsert?.length ? { orders: { upsert: changes.orders.upsert } } : {}), [REQUEST_ACTIONS[name]]: { upsert: clone(result.request) } }
        : canPlan(user) ? changes : shapeForActor(changes, before);
      if (!hasChanges(sent)) return { ok: true, result: result ?? true, saving: Promise.resolve({ ok: true }) };
      // แบ่งเฉพาะการนำเข้าจาก Excel: ทำซ้ำได้ปลอดภัย (ชิ้นงานที่มีแล้วรวม BOM ที่มีแล้วข้าม) · คำสั่งอื่นที่ทำซ้ำอาจสร้าง revision ซ้ำ จึงส่งครั้งเดียวเสมอ
      const batches = name === "importFlat" ? splitForSave(sent) : [sent];
      progress = batches.length > 1 ? { done: 0, total: batches.length } : null;
      busy = true;
      emit({ type: "saving" });
      const baseVersion = snapshot.version;
      const baseEpoch = snapshot.epoch ?? null; // รอบข้อมูลที่ถือ: ฐานข้อมูลปฏิเสธ (BOM_RESET) ถ้าถูกล้างข้อมูลทดสอบไปแล้ว
      // ชน หรือเวอร์ชันฐานไม่ตรงฐานข้อมูล: ตามทันด้วยส่วนต่าง (ไม่ได้ก็โหลดทั้งชุด) ก่อนแสดงข้อมูลล่าสุดให้ผู้ใช้ทำรายการใหม่
      // ย้อนกลับทั้งคำสั่ง: ฐานย้อนกลับ = snapshot ปัจจุบัน (เวอร์ชันฐานเดิม + ระเบียนของเราที่บันทึกสำเร็จไปแล้วแต่ยังถูกกันไว้) · ถ้าผู้ใช้มีฟอร์มค้างอยู่ (ก่อนหรือระหว่างรอตามทัน) ไม่ดึงข้อมูลผู้อื่นเข้ามา แค่จำว่ามีใหม่
      // committed = ส่วนต่างของส่วนที่บันทึกสำเร็จไปแล้วก่อนส่วนที่ล้ม (คำสั่งที่แบ่งส่งหลายครั้ง): อยู่ในฐานข้อมูลแล้ว ฐานย้อนกลับจึงรวมส่วนเหล่านั้นด้วย
      // (มีฟอร์มค้าง = รวมเฉพาะระเบียนของเราเหมือนคำตอบที่ถูกกันไว้ ไม่ขยับเวอร์ชันฐาน) · ข้อความบอกว่าบันทึกไปแล้วกี่ส่วน นำเข้าซ้ำได้ (ชิ้นงานที่มีแล้วรวม BOM ที่มีแล้วข้าม)
      const onSaveFailed = async (error, committed = [], total = 1) => {
        let mapped = mapRemoteError(error);
        // ข้อมูลทดสอบถูกล้างระหว่างส่ง: ส่วนที่บันทึกไปแล้วไม่มีอยู่แล้ว ไม่รวมและไม่บอกว่าบันทึกไปกี่ส่วน (ตามทันด้วยการโหลดทั้งชุด)
        if (committed.length && mapped.code !== "BOM_RESET") {
          const done = combineDeltas(committed);
          snapshot = shouldHold() ? snapshotWith(snapshot, ownRecordsOf(done, changes, snapshot.version)) : snapshotWith(snapshot, done);
          auditStale = true;
          mapped = Object.assign(new Error(`${mapped.message} (บันทึกไปแล้ว ${committed.length} จาก ${total} ส่วน ส่วนที่เหลือยังไม่ได้บันทึก ทำรายการเดิมอีกครั้งได้ ข้อมูลที่บันทึกแล้วจะถูกข้าม)`), { code: mapped.code });
        }
        const conflict = CONFLICT_CODES.includes(mapped.code);
        let held = shouldHold();
        if (conflict && !held) {
          const fresh = await fetchSnapshotAfterConflict();
          held = shouldHold();
          if (fresh && !held) { snapshot = fresh; newerPending = false; auditStale = true; }
        }
        if (conflict && held && !newerPending) { newerPending = true; emit({ type: "pending" }); }
        counters = previousCounters;
        assemble();
        busy = false;
        progress = null;
        emit({ type: "reverted", error: mapped, held });
        return { ok: false, error: mapped };
      };
      // ส่งทีละส่วน: ส่วนถัดไปใช้เวอร์ชันที่ส่วนก่อนได้เป็นฐาน · บันทึกการใช้งานของผู้ใช้ไปกับส่วนแรก ส่วนถัดไปบอกแค่ลำดับส่วน
      // ไม่แตะ snapshot/data ระหว่างส่ง (เหมือนรอคำตอบเดียว) แล้วรวมส่วนต่างทุกส่วนเป็นคำตอบเดียวตั้งแต่เวอร์ชันฐานเดิม
      // ผลของส่วนที่ล้ม: ข้อผิดพลาดเดิม (ไม่แก้ออบเจ็กต์ของมัน) + ส่วนต่างของส่วนที่บันทึกสำเร็จก่อนหน้า
      const failedAfter = (cause, committed) => ({ batchFailure: true, cause, committed: [...committed] });
      const sendAll = async () => {
        const deltas = [];
        let version = baseVersion;
        for (const [index, batch] of batches.entries()) {
          // ส่วนแรกบอกด้วยว่าเป็นส่วนที่ 1 (ยอดในข้อความของผู้ใช้เป็นของทั้งคำสั่ง ส่วนหลังอาจล้ม) · รวมไม่เกิน AUDIT_MAX
          const part = { action: "บันทึกต่อเนื่อง", detail: `ส่วนที่ ${index + 1} จาก ${batches.length} ของคำสั่งเดียวกัน` };
          const audit = batches.length === 1 ? auditEntries : index === 0 ? [...auditEntries.slice(0, AUDIT_MAX - 1), part] : [part];
          let delta;
          try {
            delta = normalizeDelta(await remote.save(batch, version, name, audit, baseEpoch));
          } catch (error) {
            throw failedAfter(error, deltas);
          }
          // ฐานข้อมูลตอบรอบข้อมูลใหม่ (ปกติถูกปฏิเสธ BOM_RESET ก่อนแล้ว): ถือว่าการบันทึกไม่ผ่าน ตามทันด้วยการโหลดทั้งชุด
          if (epochChanged(delta)) throw failedAfter(Object.assign(new Error("BOM_RESET"), { code: "BOM_RESET" }), deltas);
          deltas.push(delta);
          version = delta.version;
          if (progress && index + 1 < batches.length) { progress = { done: index + 1, total: batches.length }; emit({ type: "saving" }); }
        }
        return combineDeltas(deltas);
      };
      const saving = Promise.resolve().then(sendAll).then(
        (delta) => {
          progress = null;
          // ฐานข้อมูลตอบส่วนต่างตั้งแต่เวอร์ชันฐาน: ของเราที่ตรวจแล้ว + ที่ผู้อื่นบันทึกระหว่างนั้น · รวมเข้าชุดข้อมูลตามกุญแจ ลำดับและรูปแบบตามฐานข้อมูลเป็นหลัก
          // เนื้อหาเท่ากับที่แสดงอยู่แล้ว (เช่น มีแต่ของเรา) ไม่ต้องวาดหน้าใหม่
          // changed = เนื้อหาต่างจากที่แสดง (รวมที่ฐานข้อมูลประทับเวลา/ผู้บันทึกให้ระเบียนของเราเอง) · others = มีระเบียนที่เราไม่ได้ส่ง (ผู้อื่นบันทึกระหว่างนั้น) ใช้แจ้งผู้ใช้
          const others = hasForeignRecords(delta, changes, before);
          auditStale = true;
          if (others && shouldHold()) {
            // ระหว่างรอคำตอบ ผู้ใช้เริ่มแก้ฟอร์มอื่น/เปิด dialog (สร้างจากข้อมูลก่อนที่ผู้อื่นบันทึก): ห้ามรวมระเบียนของผู้อื่นเข้า data และห้ามขยับเวอร์ชันฐานของการบันทึกถัดไป
            // ไม่งั้นการบันทึกถัดไปจากฟอร์มนั้นจะส่งพร้อมเวอร์ชันใหม่แล้วฐานข้อมูลมองไม่เห็นว่าชน (ทับงานของผู้อื่นเงียบๆ)
            // รวมเฉพาะระเบียนของเราเองเข้า snapshot (data มีอยู่แล้วแบบ optimistic) แต่ไม่ขยับเวอร์ชัน · ฐานย้อนกลับ (ถ้าบันทึกถัดไปล้ม) = snapshot นี้ · การบันทึกถัดไปที่แตะระเบียนเดิมของเราอาจได้ BOM_STALE เทียม (ปลอดภัย)
            // ที่เหลือ (ของผู้อื่น + ตัวที่ฐานข้อมูลประทับใหม่) มากับ catchUp/การวาดหน้าครั้งถัดไป ซึ่งดึงส่วนต่างตั้งแต่เวอร์ชันฐานเดิม
            snapshot = snapshotWith(snapshot, ownRecordsOf(delta, changes, snapshot.version));
            busy = false;
            emit({ type: "saved", changed: false, others: true, held: true });
            if (!newerPending) { newerPending = true; emit({ type: "pending" }); }
            return delta.rubberflow ? { ok: true, rubberflow: delta.rubberflow } : { ok: true };
          }
          const changed = mergeDelta(delta, true);
          newerPending = false; // ส่วนต่างตั้งแต่เวอร์ชันฐานรวมทุกอย่างของผู้อื่นแล้ว
          busy = false;
          emit({ type: "saved", changed, others });
          return delta.rubberflow ? { ok: true, rubberflow: delta.rubberflow } : { ok: true };
        },
        (failure) => (failure?.batchFailure ? onSaveFailed(failure.cause, failure.committed, batches.length) : onSaveFailed(failure)),
      );
      return { ok: true, result: result ?? true, saving };
    }

    // บันทึกการใช้งาน: อ่านจาก app_bom_audit (ใหม่สุดก่อน) ทุกครั้งที่หน้านี้วาดและข้อมูลเก่ากว่าที่บันทึกล่าสุดหรือเกิน AUDIT_FRESH_MS · force = โหลดใหม่ทันที
    // โหลดไม่สำเร็จ = ไม่ลองใหม่เอง (event audit วาดหน้าใหม่ซึ่งเรียกฟังก์ชันนี้อีก ถ้าลองซ้ำเองจะเรียก RPC วนไม่จบ): ค้างที่สถานะ error ให้ผู้ใช้กด "โหลดใหม่" (force)
    // หรือรอจนมีการบันทึกที่ทำให้บันทึกที่แสดงเก่า (auditStale) · ไม่เปลี่ยน error เป็น loading ก่อนที่หน้าจะอ่านข้อความผิดพลาด
    function loadAudit(force = false) {
      init();
      if (auditLoading) return auditLoading;
      if (!force && !auditStale && (auditView.status === "error" || now() - auditAt < AUDIT_FRESH_MS)) return Promise.resolve();
      if (typeof remote.audit !== "function") {
        auditView = { status: "error", entries: [], error: mapRemoteError({ code: "PGRST202" }) };
        return Promise.resolve();
      }
      auditView = { ...auditView, status: auditView.entries.length ? "ready" : "loading" };
      // รายละเอียดการตั้งราคาขึ้นกับบัญชีที่อ่าน: คำตอบที่มาถึงหลังเปลี่ยนบัญชีถูกทิ้ง (ครั้งถัดไปอ่านใหม่ในนามบัญชีปัจจุบัน)
      const forKey = personaKey();
      const samePersona = () => forKey === personaKey();
      auditLoading = Promise.resolve().then(() => remote.audit(200)).then(normalizeAudit).then(
        (entries) => { if (!samePersona()) { auditStale = true; return; } auditView = { status: "ready", entries, error: null }; auditStale = false; },
        (error) => { if (!samePersona()) { auditStale = true; return; } auditView = { status: "error", entries: auditView.entries, error: mapRemoteError(error, "โหลดบันทึกการใช้งานไม่สำเร็จ") }; auditStale = false; },
      ).then(() => { auditAt = now(); auditLoading = null; emit({ type: "audit" }); });
      return auditLoading;
    }
    // ล้างข้อมูล BOM ทดสอบทั้งหมดในฐานข้อมูล (เฉพาะผู้ดูแลระบบในโหมดทดสอบ ฐานข้อมูลตรวจเอง) แล้วโหลดใหม่จากศูนย์ · ไม่ทำขณะบันทึกอยู่
    async function purge() {
      init();
      if (busy) return blocked("กำลังบันทึกรายการก่อนหน้า รอสักครู่แล้วลองอีกครั้ง", { busy: true });
      if (typeof remote.purge !== "function") return blocked("เบราว์เซอร์นี้ล้างข้อมูล BOM ทดสอบไม่ได้");
      busy = true;
      emit({ type: "saving" });
      let reply;
      try {
        reply = await remote.purge();
      } catch (error) {
        busy = false;
        const mapped = mapRemoteError(error, "ล้างข้อมูล BOM ทดสอบไม่สำเร็จ");
        emit({ type: "purge-failed", error: mapped });
        return { ok: false, error: mapped.code === "BOM_FORBIDDEN" ? Object.assign(new Error("ล้างข้อมูล BOM ทดสอบได้เฉพาะผู้ดูแลระบบในโหมดทดสอบ"), { code: mapped.code }) : mapped };
      }
      busy = false;
      counters = {};
      auditView = { status: "idle", entries: [], error: null };
      auditStale = true;
      snapshot = null;
      status = "idle";
      await reload();
      return { ok: status === "ready", deleted: Number(reply?.deleted) || 0, error: status === "ready" ? null : loadError };
    }

    const reset = () => { init(); return data; }; // โหมดฐานข้อมูลไม่มีการรีเซ็ตในเครื่อง (ล้างข้อมูลทดสอบ = purge)
    // อ่านข้อมูล / สถานะ = ตรวจบัญชีที่ทำหน้าที่ก่อนเสมอ (หน้าที่อ่าน status() === "ready" ก่อนใช้ data() จึงไม่ได้ชุดของบัญชีก่อน)
    const current = () => { syncPersona(); init(); return data; };
    return {
      load: current, data: current, user: () => persona(), setUser: () => persona(), run, reset, isPersisted: () => true, size: () => 0, now,
      isRemote: () => true, status: () => { syncPersona(); return status; }, error: () => loadError, isSaving: () => busy, saveProgress: () => (busy && progress ? { ...progress } : null), hasNewer: () => newerPending, version: () => snapshot?.version ?? null,
      ensureLoaded, reload, catchUp, idSuffix, audit: () => auditView, loadAudit, purge, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
      ensureLines, linesReady: () => { syncPersona(); return linesReady(); }, linesError: () => linesError, linesLoading: () => Boolean(linesLoading),
    };
  }

  // remote = { load(): Promise<snapshot>, save(changes, baseVersion, action, audit, epoch): Promise<delta>, since(version): Promise<delta>, audit(limit): Promise<[{at, user, action, detail}]>, purge(): Promise<{deleted}> } → ข้อมูลทั้งหมดอยู่ในฐานข้อมูล (createRemoteStore)
  // snapshot = { version, epoch, <ชุดข้อมูล>: [...] } · delta = { version, epoch, changes: { <ชุด>: { upsert: [...], delete: [{base, code}] | [{id}] } } }
  // ไม่ส่ง remote = ทั้งชุดอยู่ใน localStorage เหมือนเดิม (ชุดสาธิต + บทบาทสาธิต) · persona() = ผู้ใช้ปัจจุบันของโหมดฐานข้อมูล
  function createStore({ storage = null, seed, actions, now = () => Date.now(), remote = null, persona = () => null, idSuffix, shouldHold, rfOrders } = {}) {
    // rfOrders() = รายการ WO ของ RubberFlow ที่โหลดอยู่ (หรือ null) ให้ action ตัดสินว่างานที่ผูก WO เริ่มแล้วหรือยัง · เฉพาะโหมดฐานข้อมูล
    if (remote) return createRemoteStore({ actions, now, remote, persona, idSuffix, shouldHold, rfOrders });
    let data = null;
    let userId = null;
    let loaded = false;
    let persisted = true;
    // ข้อความ state ที่อ่าน/เขียนล่าสุด: ถ้าแท็บอื่นของเบราว์เซอร์เดียวกันบันทึกทับ (ค่าใน storage ไม่ตรง) อ่านใหม่ก่อนใช้
    // เพื่อไม่ให้แท็บที่เปิดค้างไว้เขียนข้อมูลเก่าในหน่วยความจำทับของใหม่ตอนเปลี่ยนบทบาทหรือกดบันทึก
    let lastRaw = null;
    let newer = false;
    function save() {
      if (newer) return;
      const text = JSON.stringify(data);
      try {
        storage?.setItem?.(STATE_KEY, text);
        if (storage?.setItem) lastRaw = text;
        persisted = true;
      } catch {
        persisted = false; // storage เต็มหรือปิดอยู่: หน้ายังทำงานต่อได้ในหน่วยความจำ
      }
    }

    function load() {
      const raw = readRaw(storage, STATE_KEY);
      if (loaded && raw === lastRaw) return data;
      lastRaw = raw;
      const saved = readJson(storage, STATE_KEY);
      const valid = isValidState(saved);
      // state รุ่นใหม่กว่าโค้ดนี้ (แท็บเก่าที่เปิดค้างไว้ตอนมีรุ่นใหม่ หรือย้อน deploy): ห้ามเขียนทับด้วยชุดสาธิต
      // ใช้ชุดสาธิตในหน่วยความจำเท่านั้นและไม่บันทึก จนกว่าจะโหลดหน้าใหม่ด้วยโค้ดรุ่นที่อ่านได้
      newer = Boolean(saved) && Number(saved.version) > STATE_VERSION;
      if (newer) { data = seed(); persisted = false; }
      else data = valid ? saved : migrate(saved) ?? seed();
      if (!valid && !newer) save(); // เขียน state ที่อัปเกรดหรือชุดสาธิตใหม่กลับทันที
      const savedUser = readJson(storage, USER_KEY);
      userId = typeof savedUser === "string" && data.users.some((user) => user.id === savedUser) ? savedUser : null;
      loaded = true;
      return data;
    }
    const getData = () => load();
    const getUser = () => {
      load();
      return data.users.find((user) => user.id === userId) ?? null;
    };
    function setUser(id) {
      load();
      const user = data.users.find((row) => row.id === id) ?? null;
      userId = user?.id ?? null;
      writeJson(storage, USER_KEY, userId);
      if (user) {
        data.audit.unshift({ at: now(), user: user.name, action: "เลือกบทบาทสาธิต", detail: user.role });
        if (data.audit.length > 500) data.audit.length = 500;
        save();
      }
      return user;
    }
    function run(name, payload) {
      load();
      const action = actions[name];
      if (typeof action !== "function") return { ok: false, error: new Error(`ไม่รู้จักคำสั่ง ${name}`) };
      const draft = clone(data);
      try {
        const result = action(draft, payload ?? {}, { now: now(), user: getUser() });
        data = draft;
        save();
        return { ok: true, result: result ?? true };
      } catch (error) {
        return { ok: false, error };
      }
    }
    function reset() {
      data = seed();
      loaded = true;
      save();
      return data;
    }
    // ขนาดข้อมูลที่เก็บ (ตัวอักษร JSON) ให้หน้า "นำเข้า" เตือนเมื่อใกล้เพดานของ localStorage (~5 ล้านตัวอักษร)
    const size = () => { load(); return JSON.stringify(data).length; };
    // ส่วนเดียวกับ store โหมดฐานข้อมูล เพื่อให้ module-bom ใช้โค้ดชุดเดียว: ไม่มีการโหลด/บันทึกระยะไกล
    return { load, data: getData, user: getUser, setUser, run, reset, isPersisted: () => persisted, size, now, isRemote: () => false, status: () => "ready", error: () => null, isSaving: () => false, hasNewer: () => false, version: () => null, ensureLoaded: () => Promise.resolve(), reload: () => Promise.resolve(), catchUp: () => Promise.resolve(false), ensureLines: () => Promise.resolve(true), linesReady: () => true, linesError: () => null, linesLoading: () => false, audit: () => ({ status: "ready", entries: getData().audit, error: null }), loadAudit: () => Promise.resolve(), purge: () => Promise.resolve({ ok: false, error: new Error("ล้างข้อมูล BOM ทดสอบได้เฉพาะโหมดฐานข้อมูล") }), subscribe: () => () => {} };
  }

  const api = { STATE_KEY, USER_KEY, LOCAL_KEY, STATE_VERSION, MODULES, MODULE_IDS, GROUPS, ROLES, NAV, SETUP_PAGES, NAV_PARENT, navLabel, findModule, canSee, homeOf, DEPT_ROUTES, deptRoute, isValidState, migrate, createStore, MASTER_LISTS, WORK_LISTS, REMOTE_LISTS, diffMaster, splitForSave, combineDeltas, SAVE_BATCH_RECORDS, SAVE_BATCH_BYTES, sameMaster, customerName, customerKey, mapRemoteError, roleOfEmployee, personaUser, usesBom, isPlanner, canSell, canPlanOrders, canOrder, PRODUCTION_DEPTS, ROD_ACTIONS, GR_ACTIONS, DEPT_ACTIONS, REQUEST_ACTIONS };
  if (isNode) module.exports = api;
  else root.MNP_BOM_STORE = api;
})(typeof window !== "undefined" ? window : globalThis);
