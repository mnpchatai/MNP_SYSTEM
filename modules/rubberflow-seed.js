// RubberFlow MES (แผนก RB โหมดทดสอบ) — ข้อมูลตั้งต้นสมมติ (ผู้ใช้สาธิต วัตถุดิบ สูตร แม่พิมพ์) และประวัติการผลิตจำลอง 2 สัปดาห์
// ยกมาจาก prototypes/rubber-mes/src/data/seed.js ทั้งไฟล์ ประวัติสร้างโดยเรียก action จริงของ modules/rubberflow-actions.js
// ทุกรายการจึงสอดคล้องกันเอง (ตัวเลขสุ่มด้วย seed คงที่ ผลเหมือนกันทุกครั้งเมื่อ now เท่ากัน)
// ข้อมูลทั้งหมดเป็นข้อมูลสมมติ ไม่ใช่ข้อมูลจริงหรือข้อมูลลูกค้า ไม่มี DOM/Supabase เทสต์ด้วย node --test
(function (root) {
  // โหลดหลัง modules/rubberflow-rules.js และ rubberflow-actions.js (ใน Node เทสต์ตั้ง globalThis.MNP_RUBBERFLOW_RULES/_ACTIONS ก่อน require ไฟล์นี้)
  const isNode = typeof module !== "undefined" && module.exports;
  const rules = () => root.MNP_RUBBERFLOW_RULES;
  const actions = () => root.MNP_RUBBERFLOW_ACTIONS;

  // บทบาทสาธิต 9 คน (ชื่อสมมติ) — ใช้เลือก "ทำหน้าที่เป็น" ในโมดูล ไม่ใช่บัญชีผู้ใช้ของระบบ
  const USERS = Object.freeze([
    { id: "U01", username: "admin", name: "ปกรณ์ ศรีวัฒนา", role: "admin" },
    { id: "U02", username: "manager", name: "อรุณี ทองประเสริฐ", role: "manager" },
    { id: "U03", username: "planner", name: "ณัฐพล บุญมา", role: "planner" },
    { id: "U04", username: "store", name: "สมศักดิ์ แก้วใส", role: "store" },
    { id: "U05", username: "mixer", name: "วีระ คงดี", role: "mixer" },
    { id: "U06", username: "extruder", name: "สุนทร ใจงาม", role: "extruder" },
    { id: "U07", username: "curer", name: "มานพ ศักดิ์ดี", role: "curer" },
    { id: "U08", username: "finisher", name: "จันทร์เพ็ญ ดวงแก้ว", role: "finisher" },
    { id: "U09", username: "qc", name: "พิมพ์ชนก อินทร์แก้ว", role: "qc" },
  ].map((user) => Object.freeze(user)));

  const MATERIALS = Object.freeze([
    { code: "EPDM-55", name: "ยาง EPDM (ENB 5%, ML 55)", category: "โพลิเมอร์", storage: "โกดัง A-1 (แห้ง ≤ 35°C)" },
    { code: "NBR-33", name: "ยาง NBR (ACN 33%)", category: "โพลิเมอร์", storage: "โกดัง A-1 (แห้ง ≤ 35°C)" },
    { code: "NR-SVR10", name: "ยางธรรมชาติ SVR 10", category: "โพลิเมอร์", storage: "โกดัง A-2" },
    { code: "CB-N550", name: "เขม่าดำ N550", category: "สารตัวเติม", storage: "โกดัง B-1" },
    { code: "CB-N330", name: "เขม่าดำ N330", category: "สารตัวเติม", storage: "โกดัง B-1" },
    { code: "CACO3", name: "แคลเซียมคาร์บอเนต", category: "สารตัวเติม", storage: "โกดัง B-2" },
    { code: "OIL-PAR", name: "น้ำมันพาราฟินิก", category: "น้ำมัน", storage: "ห้องเก็บของเหลว C-1" },
    { code: "ZNO", name: "ซิงค์ออกไซด์", category: "สารกระตุ้น", storage: "ห้องเคมี D-1" },
    { code: "STA", name: "กรดสเตียริก", category: "สารกระตุ้น", storage: "ห้องเคมี D-1" },
    { code: "S-80", name: "กำมะถัน 80% มาสเตอร์แบตช์", category: "สารคงรูป", storage: "ห้องเคมีควบคุมความชื้น D-2" },
    { code: "CBS", name: "สารเร่ง CBS", category: "สารเร่ง", storage: "ห้องเคมีควบคุมความชื้น D-2" },
    { code: "TMTD", name: "สารเร่ง TMTD", category: "สารเร่ง", storage: "ห้องเคมีควบคุมความชื้น D-2" },
    { code: "AO-6PPD", name: "สารกันเสื่อม 6PPD", category: "สารกันเสื่อม", storage: "ห้องเคมี D-1" },
    // วัตถุดิบของสูตรสาธิตแบบน้ำหนัก DEMO-W01 (ข้อมูลสมมติทั้งหมด): ขั้นเตรียมวัตถุดิบ (kg) และเคมีขั้น 1–3 (g) · ต่อท้ายรายการเดิมเพื่อไม่ให้ประวัติสาธิตเดิมเปลี่ยน
    { code: "DM-RUB-A", name: "ยางสาธิต A", category: "โพลิเมอร์", storage: "โกดัง B-1" },
    { code: "DM-RUB-B", name: "ยางสาธิต B", category: "โพลิเมอร์", storage: "โกดัง B-1" },
    { code: "DM-FIL-A", name: "สารตัวเติมสาธิต A", category: "สารตัวเติม", storage: "โกดัง B-2" },
    { code: "DM-FIL-B", name: "สารตัวเติมสาธิต B", category: "สารตัวเติม", storage: "โกดัง B-2" },
    { code: "DM-PLS-A", name: "พลาสติกสาธิต A", category: "โพลิเมอร์", storage: "โกดัง B-1" },
    { code: "DM-OIL-A", name: "น้ำมันสาธิต A", category: "น้ำมัน", storage: "ห้องเก็บของเหลว C-1" },
    { code: "DM-FIL-C", name: "สารตัวเติมสาธิต C", category: "สารตัวเติม", storage: "โกดัง B-2" },
    { code: "DM-CH-01", name: "เคมีสาธิต 01", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-02", name: "เคมีสาธิต 02", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-03", name: "เคมีสาธิต 03", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-04", name: "เคมีสาธิต 04", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-05", name: "เคมีสาธิต 05", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-06", name: "เคมีสาธิต 06", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-07", name: "เคมีสาธิต 07", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-08", name: "เคมีสาธิต 08", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-09", name: "เคมีสาธิต 09", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-10", name: "เคมีสาธิต 10", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-11", name: "เคมีสาธิต 11", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-12", name: "เคมีสาธิต 12", category: "สารเคมี", storage: "ห้องเคมี D-1" },
    { code: "DM-CH-13", name: "เคมีสาธิต 13", category: "สารเคมี", storage: "ห้องเคมี D-1" },
  ].map((material) => Object.freeze(material)));

  // สูตรแบบน้ำหนัก: บรรทัด { materialCode, stage 0..3, kg, unit, phr = kg } · amount ตามหน่วยที่กรอก (g → kg ÷ 1000)
  const wLine = (materialCode, stage, amount, unit = "kg") => {
    const kg = Math.round(amount * (unit === "g" ? 1e-3 : 1) * 1e9) / 1e9;
    return { materialCode, stage, kg, unit, phr: kg };
  };

  const RECIPES = [
    {
      id: "RC-EPDM-DS01", productCode: "DS-1825",
      uom: "m", batchKg: 60, dumpTol: 6, restHours: 4, yieldPerKg: 6.1, revision: 3,
      stages: [{ stage: 1, mixerTemp: 80, dumpTemp: 115, mixMin: 3 }, { stage: 2, mixerTemp: 90, dumpTemp: 140, mixMin: 2 }],
      items: [
        { materialCode: "EPDM-55", phr: 100, stage: 1 }, { materialCode: "CB-N550", phr: 90, stage: 1 }, { materialCode: "OIL-PAR", phr: 50, stage: 1 },
        { materialCode: "CACO3", phr: 30, stage: 1 }, { materialCode: "ZNO", phr: 5, stage: 1 }, { materialCode: "STA", phr: 1, stage: 1 },
        { materialCode: "S-80", phr: 1.5, stage: 2 }, { materialCode: "TMTD", phr: 1, stage: 2 }, { materialCode: "CBS", phr: 1.5, stage: 2 },
      ],
    },
    {
      id: "RC-NBR-OR02", productCode: "OR-4030",
      uom: "pcs", batchKg: 40, dumpTol: 5, restHours: 4, yieldPerKg: 240, revision: 2,
      stages: [{ stage: 1, mixerTemp: 75, dumpTemp: 100, mixMin: 2 }, { stage: 2, mixerTemp: 85, dumpTemp: 120, mixMin: 2 }],
      items: [
        { materialCode: "NBR-33", phr: 100, stage: 1 }, { materialCode: "CB-N330", phr: 60, stage: 1 }, { materialCode: "ZNO", phr: 5, stage: 1 },
        { materialCode: "STA", phr: 1, stage: 1 }, { materialCode: "S-80", phr: 1.8, stage: 2 }, { materialCode: "CBS", phr: 1.2, stage: 2 },
        { materialCode: "AO-6PPD", phr: 2, stage: 1 },
      ],
    },
    {
      id: "RC-NR-AM01", productCode: "AM-6040",
      uom: "pcs", batchKg: 50, dumpTol: 6, restHours: 6, yieldPerKg: 7.5, revision: 1,
      stages: [{ stage: 1, mixerTemp: 70, dumpTemp: 105, mixMin: 3 }, { stage: 2, mixerTemp: 80, dumpTemp: 130, mixMin: 2 }],
      items: [
        { materialCode: "NR-SVR10", phr: 100, stage: 1 }, { materialCode: "CB-N330", phr: 45, stage: 1 }, { materialCode: "ZNO", phr: 5, stage: 1 },
        { materialCode: "STA", phr: 2, stage: 1 }, { materialCode: "S-80", phr: 2.5, stage: 2 }, { materialCode: "CBS", phr: 1.2, stage: 2 },
        { materialCode: "AO-6PPD", phr: 1.5, stage: 1 },
      ],
    },
    {
      // สูตรสาธิตแบบน้ำหนัก (ข้อมูลสมมติ): ขั้นเตรียมวัตถุดิบ 71 kg + ขั้น 1 1.51 kg + ขั้น 2 2.68 kg + ขั้น 3 0.41 kg = 75.6 kg ต่อชุดผสม (บรรทัด kg = 0 คือ "ไม่ใส่")
      id: "DEMO-W01", productCode: "DEMO-P01",
      uom: "m", batchKg: 75.6, dumpTol: 6, restHours: 4, yieldPerKg: 6, revision: 1,
      stages: [{ stage: 1, mixerTemp: 80, dumpTemp: 115, mixMin: 3 }, { stage: 2, mixerTemp: 90, dumpTemp: 140, mixMin: 2 }],
      items: [
        wLine("DM-RUB-A", 0, 11), wLine("DM-RUB-B", 0, 4), wLine("DM-FIL-A", 0, 9), wLine("DM-FIL-B", 0, 14), wLine("DM-PLS-A", 0, 12), wLine("DM-OIL-A", 0, 6), wLine("DM-FIL-C", 0, 15),
        wLine("DM-CH-01", 1, 350, "g"), wLine("DM-CH-02", 1, 150, "g"), wLine("DM-CH-03", 1, 800, "g"), wLine("DM-CH-04", 1, 120, "g"), wLine("DM-CH-05", 1, 90, "g"), wLine("DM-CH-06", 1, 0, "g"), wLine("DM-CH-07", 1, 0, "g"),
        wLine("DM-CH-08", 2, 900, "g"), wLine("DM-CH-09", 2, 1600, "g"), wLine("DM-CH-10", 2, 180, "g"),
        wLine("DM-CH-11", 3, 310, "g"), wLine("DM-CH-12", 3, 75, "g"), wLine("DM-CH-13", 3, 25, "g"),
      ],
    },
  ];

  const MOLDS = [
    { id: "DIE-DS-01", name: "หัวดาย Door Seal 18×2.5", kind: "die", unit: "m", perCycle: 1, cleanEvery: 6000, pmLimit: 250000, totalUsage: 182400 },
    { id: "DIE-OR-03", name: "หัวดายเส้นกลม Ø3.2", kind: "die", unit: "pcs", perCycle: 1, cleanEvery: 60000, pmLimit: 2000000, totalUsage: 640000 },
    { id: "CL-UHF-01", name: "สายอบไมโครเวฟ UHF ไลน์ 1", kind: "line", unit: "m", perCycle: 1, cleanEvery: 7000, pmLimit: 400000, totalUsage: 301200 },
    { id: "MD-OR-24", name: "แม่พิมพ์โอริง 24 cavity", kind: "mold", unit: "shot", perCycle: 24, cleanEvery: 1200, pmLimit: 60000, totalUsage: 41800 },
    { id: "MD-OR-16", name: "แม่พิมพ์โอริง 16 cavity", kind: "mold", unit: "shot", perCycle: 16, cleanEvery: 1200, pmLimit: 60000, totalUsage: 58600 },
  ];

  // ตัวสุ่มแบบกำหนด seed ได้ (mulberry32) ชุดข้อมูลจึงเหมือนกันทุกครั้ง
  function mulberry32(seed) {
    let a = seed;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function emptyState() {
    return {
      version: 2, // ตรงกับ STATE_VERSION ของ rubberflow-store.js
      counters: {},
      users: USERS.map((user) => ({ ...user })),
      materials: MATERIALS.map((material) => ({ ...material })),
      materialLots: [],
      purchaseOrders: [],
      chemDocs: [],
      recipes: [],
      orders: [],
      requisitions: [],
      lots: [],
      transfers: [],
      fgBoxes: [],
      qcRecords: [],
      ncrs: [],
      molds: [],
      cureSpecs: [],
      standards: [],
      standardTols: [],
      audit: [],
    };
  }

  // ใบมาตรฐานสาธิต (ค่าและรหัสสมมติทั้งหมด ไม่ได้มาจากใบจริง): เส้นขอบประตูอบ Oven ต่อด้วย HCM มี Rev. เก่า · รหัสยางของชุด BOM สาธิต มีใบเฉพาะลูกค้า ใบ Oven อย่างเดียว ใบรออนุมัติ และใบที่ต้องแก้
  // เส้นโอริงของชุดสาธิตไม่มีใบ (หน้างานกรอกเอง ไม่กัก)
  const DOOR_SEAL = "RB-DM04-05-BK01-2000-2.5-18";
  function demoStandards(now) {
    const day = 24 * 3600000;
    const planner = USERS.find((row) => row.role === "planner").name;
    const head = USERS.find((row) => row.role === "manager").name;
    const cabinets = (temps, speeds) => temps.map((temp, index) => ({ temp: { target: temp }, speed: speeds[index] }));
    const base = (over) => ({
      mix: { notes: ["ใส่เคมีที่ 80 °C", "กลับยาง 2 ครั้ง แล้วแบ่งยาง"] },
      step3: { method: "Auto เล็ก", temp: "60", min: "5" },
      ...over,
      extrusion: { screen: "0.8", chiller: "24", water: ["26", "29", "31"], head: "#2", ...over.extrusion },
    });
    const door = base({
      mix: { notes: ["ใส่เคมีที่ 80 °C", "กลับยางที่ 95 และ 108 °C"], stages: [{ stage: 1, mixerTemp: 80, dumpTemp: 115, mixMin: 3 }, { stage: 2, mixerMax: 95, mixMin: 2 }] },
      extrusion: { plate: "19.4", rpm: [540, 600] },
      raw: { th: { target: 2.5, tol: 0.12 }, w: { target: 18, tol: 0.25 } },
      oven: { temp: { target: 92, tol: 5 }, min: { target: 50, tol: 5 }, tray: "ถาดเล็ก ไม่เกิน 6 เส้น" },
      hcm: { cabinets: cabinets([88, 88, 140, 146], [4.2, 4.4, 4.6, 4.7]), strands: "5", exitSize: "2.6 × 18.4" },
    });
    const tube = base({
      extrusion: { plate: "66", shaft: "17", rpm: [480] }, raw: { id: { target: 17.2 }, od: { target: 66.5 } },
      oven: { temp: { target: 92, tol: 5 }, min: { target: 95 }, tray: "ถาดใหญ่ ไม่เกิน 3 เส้น" },
      hcm: { cabinets: cabinets([88, 94, 144, 148], [3.2, 3.4, 3.6, 3.7]), strands: "3" },
    });
    const rows = [
      [DOOR_SEAL, "BK01", "", 2, "approved", door, 20],
      [DOOR_SEAL, "BK01", "", 1, "retired", { ...door, oven: { ...door.oven, min: { target: 65, tol: 5 } } }, 90],
      ["RB-DM01-02-OR01-202-18-70", "OR01", "", 1, "approved", tube, 60],
      ["RB-DM01-02-OR01-202-18-70", "OR01", "ลูกค้าสาธิต ระยอง", 1, "approved", { ...tube, oven: { ...tube.oven, min: { target: 110 } } }, 45],
      ["RB-DM02-02-YE03-204-19-34", "YE03", "", 1, "approved", base({ extrusion: { plate: "32", shaft: "18", rpm: [620] }, raw: { id: { target: 18.1 }, od: { target: 32.4 } }, oven: { temp: { target: 92, tol: 5 }, min: { target: 65 }, tray: "ถาดเล็ก ไม่เกิน 6 เส้น" } }), 40],
      ["RB-DM01-01-OR01-200-0-72", "OR01", "", 1, "draft", base({ extrusion: { plate: "68", rpm: [450] }, raw: { od: { target: 68.2 } }, oven: { temp: { min: 90, max: 95 }, min: { target: 95 }, tray: "ถาดใหญ่ ไม่เกิน 3 เส้น" } }), 6],
      ["RB-DM03-03-YE03-3000-3-130", "YE03", "", 1, "draft", base({ extrusion: { plate: "125", head: "#8", rpm: [430] }, raw: { th: { target: 2.8 }, w: { target: 126 } }, oven: { temp: { target: 92, tol: 5 }, min: { target: 50 }, tray: "ม้วนละถาด" } }), 5],
      ["RB-DM02-02-BK01-225-3-20", "BK01", "", 1, "draft", base({ extrusion: { shaft: "2.8", rpm: [700] }, raw: { id: { target: 2.8 }, od: { target: 18.9 } }, oven: { temp: { target: 92, tol: 5 }, min: { target: 50 }, tray: "ถาดเล็ก ไม่เกิน 6 เส้น" } }), 4],
    ];
    const count = {};
    return rows.map(([itemCode, color, customer, rev, status, values, daysAgo]) => {
      const at = now - daysAgo * day;
      const key = `STD-${rules().ymd(at)}`;
      count[key] = (count[key] ?? 0) + 1;
      return {
        id: `${key}-${String(count[key]).padStart(2, "0")}`, itemCode: rules().stdCode(itemCode).code, color, customer, rev, status, values: JSON.parse(JSON.stringify(values)), issues: [], source: "",
        createdAt: at, createdBy: planner, updatedAt: at, updatedBy: planner,
        ...(status === "draft" ? {} : { approvedAt: at + 3600000, approvedBy: head }), ...(status === "retired" ? { retiredAt: now - 20 * day + 3600000 } : {}),
      };
    });
  }

  function buildSeed(now = Date.now()) {
    const { DAY, HOUR, recipeLines, MACHINES, MIX_MACHINE, mixSpec, standardFor, step3Due, step3Number } = rules();
    const A = actions();
    const rnd = mulberry32(20261028);
    const gauss = (mean, sd) => {
      const u = 1 - rnd();
      const v = rnd();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    const r1 = (x, digits = 1) => +x.toFixed(digits);
    const d = emptyState();
    const user = (role) => USERS.find((row) => row.role === role);
    const at = (t, role) => ({ now: Math.round(t), user: user(role) });

    d.molds = MOLDS.map((mold) => ({ ...mold, usageSinceClean: Math.round(mold.cleanEvery * (0.2 + rnd() * 0.4)), lastCleanAt: now - 9 * DAY }));
    d.recipes = RECIPES.map((recipe) => ({
      ...recipe, items: recipe.items.map((item) => ({ ...item })),
      status: recipe.id === "RC-NR-AM01" ? "draft" : "approved", createdAt: now - 120 * DAY, createdBy: user("qc").name,
      approvedBy: recipe.id === "RC-NR-AM01" ? undefined : user("manager").name, approvedAt: now - 110 * DAY,
    }));

    // ใบมาตรฐานและค่าเผื่อกลาง: อุณหภูมิ HCM ตั้งแล้ว · เวลาตู้อบและขนาดยางดิบยังไม่ตั้ง (ใบที่ไม่ให้ค่าเผื่อเองจึงยังไม่กัก)
    d.standards = demoStandards(now);
    d.standardTols = [["hcmLow", 5], ["hcmHigh", 6]].map(([id, tol]) => ({ id, tol, history: [{ tol, by: user("manager").name, at: now - 100 * DAY }], updatedAt: now - 100 * DAY, updatedBy: user("manager").name }));

    // ล็อตวัตถุดิบ: หมดอายุแล้วหนึ่ง ใกล้หมดอายุหนึ่ง ที่เหลือปกติ
    const suppliers = ["บจก. โพลีเคม ไทย", "บจก. สยามคาร์บอน", "บจก. เคมีภัณฑ์ตะวันออก"];
    const t0 = now - 20 * DAY;
    MATERIALS.forEach((material, i) => {
      const big = material.category === "โพลิเมอร์" || material.category === "สารตัวเติม" || material.category === "น้ำมัน";
      const plan = [
        { daysToExpiry: 25 + i, qty: big ? 260 : 18 },
        { daysToExpiry: 150 + i * 3, qty: big ? 900 : 60 },
        { daysToExpiry: 300 + i * 2, qty: big ? 700 : 45 },
      ];
      if (material.code === "NR-SVR10") plan.unshift({ daysToExpiry: -4, qty: 85 });
      plan.forEach((p, k) => {
        const ctx = at(t0 - (3 - k) * 7 * DAY, "store");
        A.receiveMaterial(d, {
          materialCode: material.code, qtyKg: p.qty, expiry: now + p.daysToExpiry * DAY, supplier: suppliers[(i + k) % 3], coa: true,
        }, { ...ctx, now: Math.min(ctx.now, now + p.daysToExpiry * DAY - DAY) });
      });
    });
    d.materialLots.find((lot) => lot.materialCode === "CBS" && lot.initialKg === 45).status = "hold";

    // คลังเคมีของ RB (20261220010000): RB ขอเบิกจาก ST แล้ว ST จ่ายครบ (FEFO ย้ายยอดเข้าคลัง RB) ก่อนเริ่มเบิกผสม · ใบเบิกผสมตัดคลัง RB
    // ขอเฉพาะเคมีของสูตรที่อนุมัติแล้ว (ล็อตที่หมดอายุแล้วของเคมีที่ไม่มีสูตรอนุมัติใช้จึงยังอยู่คลัง ST ให้หน้าคลังแสดงล็อตหมดอายุ)
    const used = new Set(d.recipes.filter((recipe) => recipe.status === "approved").flatMap((recipe) => recipe.items.map((item) => item.materialCode)));
    const stocked = A.requestChemicals(d, {
      note: "เติมคลังเคมี RB (ข้อมูลสาธิต)",
      lines: MATERIALS.filter((material) => used.has(material.code)).map((material) => ({ materialCode: material.code, qtyKg: ["โพลิเมอร์", "สารตัวเติม", "น้ำมัน"].includes(material.category) ? 400 : 30 })),
    }, at(t0, "mixer"));
    A.issueChemicals(d, { id: stocked, kgs: d.chemDocs.find((doc) => doc.id === stocked).lines.map((line) => line.qtyKg) }, at(t0 + HOUR, "store"));

    // ค่าที่วัดตอนฉีด: เส้นขอบประตู = รอบเครื่อง ความหนา ความกว้าง น้ำหนักต่อเมตร · โอริง (ไม่มีใบมาตรฐาน) = วงนอกอย่างเดียว
    const rawSize = (thickness, width, weightPerM, isM) => (isM ? { rpm: 540, thickness, width, weightPerM } : { outerDia: r1(thickness * 1.6, 2) });
    // ขั้นที่ 3 ที่กรอกพร้อมการฉีดตามใบ (ไม่ต้องบันทึก = ไม่มี)
    const step3Of = (order, mixLotId) => {
      const { sheet } = standardFor(d, order);
      const want = sheet?.values.step3;
      return step3Due(d, mixLotId, sheet) ? { added: true, method: want?.method ?? "2 ลูกกลิ้ง", temp: step3Number(want?.temp) ?? undefined, min: step3Number(want?.min) ?? undefined } : undefined;
    };
    // เดินหนึ่ง batch ผ่านสายผลิต หยุดหลังขั้น `until`
    const chain = (orderId, start, until = "finishing", opts = {}) => {
      const order = d.orders.find((row) => row.id === orderId);
      const recipe = d.recipes.find((row) => row.id === order.recipeId);
      const isM = order.uom === "m";
      // ล็อตที่บันทึกก่อนเลิกถามหัวดายและแม่พิมพ์ (ประวัติเกิน 5 วัน) ยังมีค่าเดิม
      const tool = (key, line, round) => (start < now - 5 * DAY ? { [key]: isM ? line : round } : {});
      const reqId = A.createRequisition(d, { orderId, batches: 1 }, { ...at(start, "store"), history: true });
      if (until === "request") return { reqId };
      const kg = recipeLines(recipe).reduce((sum, line) => sum + line.kgPerBatch, 0);
      const mx = A.recordMixing(d, {
        reqId, batchNo: 1, machine: MIX_MACHINE[1], shift: "D",
        stages: recipe.stages.map((row) => ({
          stage: row.stage, mixerTemp: r1(gauss(row.mixerTemp, 1.5)),
          dumpTemp: r1(gauss(row.dumpTemp, recipe.dumpTol / 3.2)), mixMin: r1(gauss(row.mixMin, 0.1)), color: mixSpec(recipe, standardFor(d, order).sheet).color,
        })),
        outputKg: r1(kg * (0.985 + rnd() * 0.008), 2), scrapKg: r1(kg * 0.004, 2), scrapReason: "เศษติดใบโรเตอร์",
      }, at(start + HOUR, "mixer"));
      const mxLot = d.lots.find((lot) => lot.id === mx);
      if (mxLot.qc === "hold") A.addQcRecord(d, { lotId: mx, values: { t90: 3.3, hardness: 65 }, result: "pass", note: "ตรวจซ้ำ MDR ผ่าน ปล่อยใช้งาน" }, at(start + 3 * HOUR, "qc"));
      if (until === "mixing") return { mx };
      const tr1 = A.createTransfer(d, { lotId: mx, qty: mxLot.goodQty }, at(start + 6 * HOUR, "mixer"));
      A.receiveTransfer(d, { id: tr1, qtyReceived: mxLot.goodQty, condition: "ok" }, at(start + 6.3 * HOUR, "extruder"));
      const useKg = mxLot.goodQty;
      const yieldQty = Math.floor(useKg * recipe.yieldPerKg * (isM ? 0.97 : 0.96));
      const ex = A.recordExtrusion(d, {
        transferId: tr1, useKg, reworkKg: r1(useKg * 0.05, 2), machine: MACHINES.extrusion[0], shift: "D",
        ...tool("dieId", "DIE-DS-01", "DIE-OR-03"), step3: step3Of(order, mx),
        ...rawSize(opts.badThickness ? 2.68 : r1(gauss(2.5, 0.032), 3), r1(gauss(18, 0.06), 2), r1(gauss(160, 1.6), 1), isM),
        goodQty: yieldQty, scrapQty: Math.round(yieldQty * 0.02), scrapReason: "เศษช่วงเริ่มเดินเครื่อง",
      }, at(start + 7 * HOUR, "extruder"));
      if (until === "extrusion") return { ex };
      const exLot = d.lots.find((lot) => lot.id === ex);
      const tr2 = A.createTransfer(d, { lotId: ex, qty: exLot.goodQty }, at(start + 9 * HOUR, "extruder"));
      A.receiveTransfer(d, { id: tr2, qtyReceived: exLot.goodQty, condition: "ok" }, at(start + 9.4 * HOUR, "curer"));
      const scrapC = Math.round(exLot.goodQty * (0.01 + rnd() * 0.015));
      const oven = { temp: r1(gauss(92, 0.9)), time: Math.round(gauss(50, 1.1)) };
      const shiftT = r1(gauss(0, 1.1));
      const done = { goodQty: exLot.goodQty - scrapC, scrapQty: scrapC, scrapReason: "ฟองอากาศที่ผิว" };
      const cu = A.recordCuring(d, { transferId: tr2, useQty: exLot.goodQty, ...tool("moldId", "CL-UHF-01", "MD-OR-24"), shift: "E", ...oven, ...(isM ? {} : { route: "oven", ...done }) }, at(start + 9.6 * HOUR, "curer"));
      if (isM) {
        const cabinets = [[88, 4.2], [88, 4.4], [140, 4.6], [146, 4.7]].map(([temp, speed]) => ({ temp: r1(temp + shiftT), speed }));
        A.recordCuring(d, { openLot: cu, ...tool("moldId", "CL-UHF-01", ""), shift: "E", cabinets, ...done }, at(start + 10.6 * HOUR, "curer"));
      }
      const cuLot = d.lots.find((lot) => lot.id === cu);
      if (cuLot.qc === "hold") A.addQcRecord(d, { lotId: cu, values: { hardness: 66 }, result: "pass", note: "ตรวจ 100% ผ่าน" }, at(start + 11 * HOUR, "qc"));
      A.addQcRecord(d, {
        lotId: cu,
        values: { hardness: Math.round(gauss(65, 1.2)), tensile: r1(gauss(12.4, 0.5)), elongation: Math.round(gauss(380, 15)), sg: r1(gauss(1.18, 0.006), 3), t90: r1(gauss(3.2, 0.12), 2) },
        note: "สุ่มตรวจตามแผน Control Plan",
      }, at(start + 11.5 * HOUR, "qc"));
      if (until === "curing") return { cu };
      const tr3 = A.createTransfer(d, { lotId: cu, qty: cuLot.goodQty }, at(start + 12 * HOUR, "curer"));
      if (until === "to-finishing") return { tr3 };
      A.receiveTransfer(d, { id: tr3, qtyReceived: cuLot.goodQty, condition: "ok" }, at(start + 12.5 * HOUR, "finisher"));
      const scrapF = Math.round(cuLot.goodQty * 0.008);
      const fn = A.recordFinishing(d, {
        transferId: tr3, useQty: cuLot.goodQty, passedQty: cuLot.goodQty - scrapF, scrapQty: scrapF,
        perBox: isM ? 100 : 2000, grade: "A", qcResult: "pass", shift: "E", scrapReason: "ครีบเกิน/รอยตัด",
      }, at(start + 13 * HOUR, "finisher"));
      return { fn };
    };

    // ล็อตเล็กของ WO ที่ผูกงาน BOM เลือก "ส่งมอบให้ลูกค้า ผ่านคลังสินค้าสำเร็จรูป (WH)" (20261207010000): ฉีด → อบ → ตกแต่ง 6 ชิ้น กล่องละ 3 รอ WH รับเข้า
    const toCustomer = (exId, start) => {
      const exLot = d.lots.find((lot) => lot.id === exId);
      const qty = Math.min(6, Math.floor(exLot?.goodQty ?? 0));
      if (!(qty > 0) || exLot.qc !== "pass") return null;
      const t1 = A.createTransfer(d, { lotId: exId, qty }, at(start, "extruder"));
      A.receiveTransfer(d, { id: t1, qtyReceived: qty, condition: "ok" }, at(start + 0.3 * HOUR, "curer"));
      const cu = A.recordCuring(d, { transferId: t1, useQty: qty, shift: "D", route: "oven", temp: 92, time: 95, goodQty: qty, scrapQty: 0 }, at(start + HOUR, "curer"));
      const t2 = A.createTransfer(d, { lotId: cu, qty }, at(start + 2 * HOUR, "curer"));
      A.receiveTransfer(d, { id: t2, qtyReceived: qty, condition: "ok" }, at(start + 2.3 * HOUR, "finisher"));
      return A.recordFinishing(d, { transferId: t2, useQty: qty, passedQty: qty, scrapQty: 0, perBox: 3, grade: "A", qcResult: "pass", destination: "customer", shift: "D" }, at(start + 3 * HOUR, "finisher"));
    };

    // รหัสยางของใบสั่งผลิตสาธิต: ฐานข้อมูลอ่านจากงานของ BOM เอง (โหมดสาธิตและตัวรัน localhost ใช้ค่านี้)
    const mkOrder = (p, t) => {
      const id = A.createOrder(d, p, at(t, "planner"));
      if (p.recipeId === "RC-EPDM-DS01" && !p.sourceJobId) Object.assign(d.orders.find((row) => row.id === id), { itemCode: DOOR_SEAL, demoItemCode: DOOR_SEAL });
      return id;
    };
    const release = (id, t) => A.setOrderStatus(d, { id, status: "released" }, at(t, "planner"));

    // ใบสั่งผลิต 1: เสร็จไปเมื่อสองสัปดาห์ก่อน
    const o1 = mkOrder({ customer: "บจก. ไทยออโต้พาร์ท", customerPo: "TAP-PO-55102", recipeId: "RC-EPDM-DS01", targetQty: 1600, color: "ดำ", startDate: now - 15 * DAY, dueDate: now - 6 * DAY, note: "ตัดยาวม้วนละ 100 m" }, now - 16 * DAY);
    release(o1, now - 15.5 * DAY);
    const o1Lots = [];
    for (let i = 0; i < 5; i += 1) o1Lots.push(chain(o1, now - (15 - i * 1.6) * DAY).fn);
    // คลังสินค้าสำเร็จรูป (WH) สาธิต (20261207010000): กล่องของล็อตที่ผ่านรอ WH รับเข้า (pending_wh) · ใบที่ 1 WH รับเข้าครบทุกล็อต
    // สองล็อตแรกส่งมอบลูกค้าครบ ล็อตที่สามส่งมอบไปสองกล่อง (ที่เหลืออยู่ในคลัง) · ใบที่ 2 / 3 และ WO ของงาน BOM ยังรอ WH รับเข้า
    o1Lots.forEach((lotId, i) => {
      const t = now - (14 - i * 1.6) * DAY;
      A.receiveBoxes(d, { lotId }, at(t, "store"));
      const boxes = d.fgBoxes.filter((box) => box.lotId === lotId).map((box) => box.id).sort();
      const ship = i < 2 ? boxes : i === 2 ? boxes.slice(0, 2) : [];
      if (ship.length) A.shipBoxes(d, { ids: ship }, at(t + 2 * HOUR, "store"));
    });

    // ใบสั่งผลิต 2: กำลังเดินอยู่ มี WIP ทุกสถานี
    const o2 = mkOrder({ customer: "Siam Motor Components", customerPo: "SMC-24-0871", recipeId: "RC-EPDM-DS01", targetQty: 2400, color: "ดำ", startDate: now - 6 * DAY, dueDate: now + 2 * DAY, priority: "urgent", note: "ลูกค้าขอ CoA ทุกล็อต" }, now - 7 * DAY);
    release(o2, now - 6.5 * DAY);
    chain(o2, now - 6 * DAY);
    chain(o2, now - 4.5 * DAY);
    chain(o2, now - 3 * DAY);
    chain(o2, now - 1.2 * DAY, "to-finishing");
    const held = chain(o2, now - 20 * HOUR, "extrusion", { badThickness: true });
    chain(o2, now - 13 * HOUR, "curing");
    chain(o2, now - 1.5 * HOUR, "mixing");

    // ใบสั่งผลิต 3: โอริง NBR มีประวัติ และใบเบิกหนึ่งใบจ่ายแล้วรอผสม
    const o3 = mkOrder({ customer: "บจก. อีสเทิร์นไฮดรอลิก", customerPo: "EH-7720", recipeId: "RC-NBR-OR02", targetQty: 40000, color: "ดำ", startDate: now - 5 * DAY, dueDate: now + 6 * DAY }, now - 6 * DAY);
    release(o3, now - 5.5 * DAY);
    chain(o3, now - 5 * DAY);
    chain(o3, now - 2.5 * DAY);
    chain(o3, now - 40 * 60000, "request");

    // ใบสั่งผลิต 4 และ 5: วางแผนไว้เท่านั้น
    const o4 = mkOrder({ customer: "บจก. ไทยออโต้พาร์ท", customerPo: "TAP-PO-55377", recipeId: "RC-EPDM-DS01", targetQty: 3000, color: "ดำ", startDate: now + 3 * DAY, dueDate: now + 12 * DAY }, now - 2 * DAY);
    mkOrder({ customer: "บจก. อีสเทิร์นไฮดรอลิก", customerPo: "EH-7781", recipeId: "RC-NBR-OR02", targetQty: 25000, color: "ดำ", startDate: now + 5 * DAY, dueDate: now + 15 * DAY }, now - DAY);
    release(o4, now - 1.5 * DAY);

    // WO ของงาน RB ในใบ BOM สาธิต (modules/bom-seed.js demoRfLinks · เลข WO ตรงกับที่งาน BOM ผูกไว้ เมื่อโหลดชุด BOM คู่กัน ไม่มีชุด BOM = ข้าม)
    // running: ปล่อยผลิต เบิก ผสม ส่งมอบ และฉีดแล้ว (WO กำลังผลิต) · issued: ปล่อยผลิตแล้ว เบิกเคมีแล้วรอผสม · ใช้ลองยกเลิกใบหลังเริ่มผลิต และ ST รับเคมีคืน
    const links = (() => { try { return root.MNP_BOM_SEED?.demoRfLinks?.(now) ?? []; } catch { return []; } })();
    for (const link of links) {
      const opened = now - 3 * DAY;
      const id = mkOrder({
        customer: link.customer, customerPo: link.orderId, recipeId: link.recipeId, targetQty: link.qty, color: link.color, startDate: opened,
        dueDate: Math.max(Number(link.dueAt) || now, opened), note: `จาก BOM งาน ${link.jobId} · PI ${link.orderId}`, sourceJobId: link.jobId, uom: link.uom, targetKg: link.kg,
      }, opened);
      if (id !== link.woId) continue;
      release(id, opened + HOUR);
      if (link.mode === "running") toCustomer(chain(id, now - 2 * DAY, "extrusion").ex, now - DAY);
      else chain(id, now - 2 * HOUR, "request");
    }

    // ใบสั่งซื้อเคมีที่รอรับ (ลองรับไม่ครบแล้วรับเพิ่ม หรือปิดยอดที่เหลือ): สั่ง EPDM 500 kg กับ CBS 30 kg · EPDM มาแล้ว 300 kg ค้างรับ 200 kg · CBS ยังไม่มา
    const demoPo = A.createPurchaseOrder(d, { note: "สั่งเติมสต็อก (ข้อมูลสาธิต)", lines: [
      { materialCode: "EPDM-55", needKg: 500, availableKg: 0, shortageKg: 500, qtyKg: 500 },
      { materialCode: "CBS", needKg: 30, availableKg: 0, shortageKg: 30, qtyKg: 30 },
    ] }, at(now - DAY, "store"));
    A.receivePurchaseLine(d, { id: demoPo, materialCode: "EPDM-55", qtyKg: 300, expiry: now + 180 * DAY, supplier: "บจก. โพลีเคม ไทย" }, at(now - 4 * HOUR, "store"));

    // งานคลังเคมีที่ค้าง: ใบขอเบิกที่ ST จ่ายไปบางส่วน · ใบขอเบิกที่ยังไม่จ่าย · ใบคืนที่รอ ST รับ
    const partial = A.requestChemicals(d, { note: "ใช้กับ WO ที่จะปล่อยสัปดาห์หน้า", lines: [{ materialCode: "CB-N550", qtyKg: 150 }, { materialCode: "ZNO", qtyKg: 10 }] }, at(now - 6 * HOUR, "mixer"));
    A.issueChemicals(d, { id: partial, kgs: [100, 0] }, at(now - 5 * HOUR, "store"));
    A.requestChemicals(d, { lines: [{ materialCode: "S-80", qtyKg: 8 }, { materialCode: "TMTD", qtyKg: 4 }] }, at(now - 2 * HOUR, "mixer"));
    const leftover = rules().rbStockLots(d, now).find((row) => row.lot.materialCode === "STA" && row.state === "available");
    if (leftover) A.returnChemicals(d, { note: "เหลือจากการผสม (ข้อมูลสาธิต)", lines: [{ lotNo: leftover.lot.lotNo, kg: Math.min(2, leftover.rbKg) }] }, at(now - HOUR, "mixer"));

    // กรณีคุณภาพ
    A.createNcr(d, {
      title: "ความหนาโปรไฟล์เกินสเปก (2.68 mm)", stage: "extrusion", lotId: held.ex, severity: "major", defectQty: 120,
      whys: ["ความหนาเกินสเปก", "แรงดึงสายพานลากช้ากว่าค่าตั้ง", "เซนเซอร์ความเร็วสายพานอ่านค่าคลาดเคลื่อน", "ไม่มีรอบสอบเทียบเซนเซอร์ในแผน PM", ""],
      containment: "กักกันล็อตทั้งหมด ติดป้ายแดง และวัดความหนา 100%",
      corrective: "สอบเทียบเซนเซอร์และตั้งค่าความเร็วสายพานใหม่", preventive: "เพิ่มการสอบเทียบเซนเซอร์ใน PM รายเดือน", owner: user("qc").name,
    }, at(now - 18 * HOUR, "qc"));
    const n2 = A.createNcr(d, {
      title: "ฟองอากาศบนผิวหลังอบ", stage: "curing", lotId: d.lots.filter((lot) => lot.stage === "curing").at(-1).id, severity: "minor", defectQty: 35,
      whys: ["มีฟองอากาศ", "ความชื้นในคอมปาวด์สูง", "CaCO3 ถูกเก็บในพื้นที่ชื้น", "", ""],
      containment: "คัดแยกชิ้นงานที่มีฟองออก", corrective: "ย้าย CaCO3 ไปห้องควบคุมความชื้น", preventive: "เพิ่มการตรวจความชื้นตอนรับเข้า", owner: user("qc").name,
    }, at(now - 13 * DAY, "qc"));
    A.closeNcr(d, { id: n2, verification: "ติดตาม 5 ล็อตถัดไปไม่พบฟองอากาศ" }, at(now - 10 * DAY, "qc"));
    // ล็อตของ NCR ที่ปิดแล้วถูกปล่อยไปแล้ว จึงคืนสถานะ
    const closedLot = d.lots.find((lot) => lot.id === d.ncrs.find((ncr) => ncr.id === n2).lotId);
    closedLot.qc = "pass";
    closedLot.holdReasons = [];

    return d;
  }

  // โหมดฐานข้อมูล: ฐานข้อมูลเริ่มว่างทุกชุด (ไม่มีชุดสาธิต ไม่มีแม่พิมพ์ตั้งต้น) แม่พิมพ์เพิ่มจากหน้า "แม่พิมพ์และหัวดาย" · ชุดนี้ใช้เฉพาะโหมดสาธิตในเครื่อง
  const api = { USERS, MATERIALS, MOLDS, emptyState, buildSeed };
  if (isNode) module.exports = api;
  else root.MNP_RUBBERFLOW_SEED = api;
})(typeof window !== "undefined" ? window : globalThis);
