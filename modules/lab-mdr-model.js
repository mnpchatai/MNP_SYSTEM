// รายงานทดสอบ MDR ของ MNP LAB — อ่านไฟล์ .ini ของเครื่อง MDR คำนวณผลจากกราฟ และสรุป AVG/SD ต่อวัน ข้อมูลล้วน ไม่มี DOM/Supabase
// เทสต์ที่ scripts/tests/lab-mdr-model.test.mjs
//
// ไฟล์ .ini หนึ่งไฟล์ = การทดสอบหนึ่งครั้ง: หัวไฟล์ "key value" (ID, Name, Testdate, Testtime, Testtemperature, Settime, MH, ML, T5…, TS1, TS2,
// VC1, VC2, Result) ตามด้วยบรรทัด "T,s F,M T,s F,M T1 T2" แล้วหนึ่งแถวต่อวินาที: ลำดับ แรงบิดก่อนหน้า วินาที แรงบิด อุณหภูมิแม่พิมพ์บน/ล่าง
// ชื่อ (Name ตัดช่องว่างหัวท้าย) ลงท้าย F1 = ทดสอบการสุกของยาง, F2 = ทดสอบการพองตัวของยาง, ชื่ออื่นข้ามและบอกเหตุผล
// สูตร = ชื่อที่ตัด F1/F2 ออก (A2004F1 → A2004) ซ้ำกันเมื่อชื่อ + วันที่ + เวลา + ID ตรงกัน (ฐานข้อมูลใช้คีย์เดียวกัน)
//
// F1: หัวไฟล์บางไฟล์ใส่ชื่อ T ผิดตำแหน่ง (T10 T30 T50 T90 ไม่มี T100 ทั้งที่ค่าจริงคือ T30 T50 T90 T100) จึงคำนวณจากกราฟ:
//   ML = แรงบิดต่ำสุด (ครั้งแรกที่พบ) · MH = แรงบิดสูงสุดตั้งแต่จุดนั้น (ไม่นับยอดตอนปิดแม่พิมพ์ช่วงต้นกราฟ เหมือนเครื่อง), ts1/ts2 = วินาทีแรกหลังจุดต่ำสุดที่แรงบิด ≥ ML+1/ML+2 dNm, tx = วินาทีแรกหลังจุดต่ำสุดที่ ≥ ML + x%·(MH−ML)
//   ตรวจกับไฟล์จริง 141 ไฟล์ (ส.ค.–พ.ย. 2569) ตรงกับค่าที่เครื่องแสดงทุกไฟล์ ยกเว้น 2 ค่าที่ต่างกัน 1 วินาที
// F2: ไฟล์ผลมีเฉพาะหัวไฟล์ (ไม่มีกราฟ ไม่มี TS) จึงใช้ค่าจากหัวไฟล์ เวลา 0:00 = ไม่ได้วัด และแก้ชื่อ T ที่เลื่อนแบบเดียวกัน
// กราฟของ F2 อยู่อีกไฟล์ `<ชื่อ>$<ID>.ini` ในโฟลเดอร์ชื่อวันที่ (YYYY-MM-DD): ไม่มีหัวไฟล์ มีแต่แถว "วินาทีก่อน แรงบิดก่อน วินาที แรงบิด" ทุกวินาที
//   ชื่อและ ID มาจากชื่อไฟล์ วันที่จากชื่อโฟลเดอร์ (ไม่มีโฟลเดอร์วันที่ = วันที่แก้ไขไฟล์) แรงบิด = คอลัมน์ที่ 4 · ค่าเป็น 1 ใน 10 ของหัวไฟล์
//   classifyFiles คืนเป็น curves แยกจาก accepted แล้วหน้าเว็บส่งเข้า app_lab_mdr_attach_curves ซึ่งแนบกับแถวผล F2 ที่มีอยู่
//
// ล็อตผลิต (Batch lot) = ddmmyy-<สูตร>-<โม่>-<เส้น> มาจากไฟล์ "MDR test report" ของผู้ทดสอบ (xlsx แม้นามสกุล .xls) ชื่อ "<ชื่อ> d-m-yy[ n].xls":
//   วันผลิต = วันที่ในชื่อไฟล์ (พนักงานพิมพ์เอง) · แต่ละแถวในชีตแรกที่หัวตารางเริ่มด้วย ID, Name, TestDate, Time = หนึ่งครั้งทดสอบ
//   ID 3 หลัก (1–9 ทุกหลัก) หลักแรก = โม่ หลักสอง = เส้น หลักสาม = ชิ้นที่ (สมมติฐานที่ยังไม่ได้ยืนยัน) · แถวเชื่อมกับผลที่เก็บไว้ด้วย ชื่อ + วันที่ + เวลา (HH:MM)
//   ส่งเข้า app_lab_mdr_set_lots หลังไฟล์ผลและไฟล์กราฟของการเลือกเดียวกัน (ล็อตแนบกับผลที่มีอยู่) · ไม่แก้ machine_id ของผล
(function (root) {
  const MAX_FILE_BYTES = 1024 * 1024;
  const MAX_POINTS = 7201; // 120 นาที ทุก 1 วินาที (ตรงกับข้อจำกัดของฐานข้อมูล)
  const UPLOAD_BATCH = 20; // ต่อคำขอ (ฐานข้อมูลรับไม่เกิน 25) ไฟล์ละ ~13–50 KB เมื่อเป็น JSON
  const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}F[12]$/;
  const CURVE_SLACK_S = 5; // กราฟสั้นกว่าเวลาทดสอบได้ไม่เกินเท่านี้
  // F2 ที่ยางไม่พองตัว (ค่าตั้งต้นที่เสนอเจ้าของงาน 2026-11-23): MH−ML น้อยกว่า 1% ของ ML หรือ t90 ถึงเวลาทดสอบ − 10 วินาที = เครื่องเขียน t50/t90 เป็นเวลาจบการทดสอบ
  const NO_SWELL_RISE = 0.01;
  const NO_SWELL_END_S = 10;
  // F1 ที่ยางไม่สุก (เจ้าของงานยืนยัน 2026-12-08): MH − ML น้อยกว่า 1 dNm = แรงบิดแทบไม่ขึ้น t50/t90 ที่คิดได้จากช่วงแคบนั้นไม่ใช่ผลวัด
  const NOT_CURED_RISE = 1;
  const MIN_BAND_TESTS = 10; // ช่วงอ้างอิง (AVG ± 2SD ของผลช่วงอ้างอิง) ต้องมีผลอย่างน้อยเท่านี้ในเงื่อนไขเดียวกัน
  const MIN_REF_DAYS = 2; // และอย่างน้อยเท่านี้วันทดสอบ (วันเดียวให้ช่วงแคบจนดูเหมือนสเปก)
  const CURVE_BATCH = 25; // ไฟล์กราฟ F2 ต่อคำขอ (ฐานข้อมูลรับไม่เกิน 25)
  const CURVE_BATCH_POINTS = 40000; // และจำนวนจุดรวมต่อคำขอ: กราฟ 30 นาที 1,801 จุดราว 13 KB ชุดละไม่เกิน ~300 KB
  const CURVE_MIN_VALUE = -100; // ช่วงค่าแรงบิดที่ฐานข้อมูลรับ (app_lab_mdr_attach_curves)
  const CURVE_MAX_VALUE = 100000;
  const FIRST_TEST_DATE = "2000-01-01";
  const REPORT_MAX_BYTES = 2 * 1024 * 1024; // ไฟล์รายงานจริง 9–11 KB
  const REPORT_MAX_ROWS = 5000; // แถวผลต่อไฟล์รายงาน
  const REPORT_MAX_SHEETS = 10; // หาชีตรายงานจากกี่ชีตแรก
  const REPORT_MAX_PART_BYTES = 8 * 1024 * 1024; // XML ของชีตหลังแตก (เพดานของ bom-xlsx คือ 128 MB สำหรับ BOM)
  const LOT_BATCH = 25; // ต่อคำขอ app_lab_mdr_set_lots (ฐานข้อมูลรับไม่เกิน 25)
  const LOT_OLD_DAYS = 60; // วันผลิตก่อนวันทดสอบเกินนี้ = เตือน
  const DAY_MS = 24 * 3600 * 1000;

  // ชุดทดสอบ: ลำดับนี้ = ลำดับแท็บในหน้า · unit = หน่วยของ ML/MH/MH−ML ในตาราง (F2 = N.m ตามที่เจ้าของงานยืนยัน 2026-12-04)
  // hasCurve = หน้าสูตรมีกราฟแรงบิด · curveInFile = กราฟมาในไฟล์ผล (F1 บังคับ) · F2 ไฟล์ผลไม่มีกราฟ กราฟมาทีหลังจากไฟล์กราฟแยก (แนบกับผลที่มีอยู่)
  // curveUnit = หน่วยแกนแรงบิดของกราฟ · curveUnitNote = คำอธิบายหน่วยของกราฟ (ไม่ว่าง = แสดงเป็น title ที่หัวกราฟ/ป้ายหน่วย)
  // กราฟ F2 วาดตามค่าในไฟล์กราฟ (N.m ตรงกับหน้าจอเครื่อง) ส่วน ML/MH ในตารางเป็นค่าหัวไฟล์ผล ซึ่งเป็น 10 เท่าของกราฟ จึงบอกความต่างไว้ครั้งเดียว
  // ค่าในฐานข้อมูลและที่วาดตรงตามไฟล์ ไม่แปลงค่า
  const PARTS = Object.freeze([
    Object.freeze({ key: "F1", label: "ทดสอบการสุกของยาง", unit: "dNm", hasCurve: true, curveInFile: true, curveUnit: "dNm", curveUnitNote: "" }),
    Object.freeze({
      key: "F2", label: "ทดสอบการพองตัวของยาง", unit: "N.m", hasCurve: true, curveInFile: false, curveUnit: "N.m",
      curveUnitNote: "กราฟแสดงแรงบิดเป็น N.m ตามไฟล์กราฟ ส่วน ML/MH ในตารางเป็นค่าจากไฟล์ผล ซึ่งเป็น 10 เท่าของกราฟ",
    }),
  ]);
  const findPart = (key) => PARTS.find((part) => part.key === key) ?? null;

  // ค่าที่สรุป AVG/SD ต่อวัน (ตามที่ห้อง LAB ใช้) kind: torque = ตัวเลข, time = วินาที (แสดง m:ss)
  // start_torque = แรงบิดที่วินาทีที่ 0 ของกราฟ (feed ส่งมาจากสมาชิกตัวแรกของ curve) ค่าเป็นหน่วยของกราฟ (PARTS.curveUnit) ไม่ใช่ของ ML/MH
  // ไม่มีค่าเลยในครั้งที่แสดง = ไม่แสดงคอลัมน์ (เหมือนคอลัมน์อื่น) · fine = F2 แสดงทศนิยมหนึ่งตำแหน่งเหมือนกราฟ (ML/MH ของ F2 เป็นจำนวนเต็ม)
  const METRICS = Object.freeze([
    Object.freeze({ key: "start_torque", label: "แรงบิดเริ่มต้น", kind: "torque", fine: true }),
    Object.freeze({ key: "ml", label: "ML", kind: "torque" }),
    Object.freeze({ key: "mh", label: "MH", kind: "torque" }),
    Object.freeze({ key: "delta", label: "MH−ML", kind: "torque" }),
    Object.freeze({ key: "ts2_s", label: "ts2", kind: "time" }),
    Object.freeze({ key: "t90_s", label: "t90", kind: "time" }),
    // t100 (เจ้าของงานขอ 2026-12-08): ตารางผลรายครั้ง AVG/SD และป้ายกราฟแรงบิดเท่านั้น ไม่อยู่ในกราฟแนวโน้ม ช่วงอ้างอิง สัญญาณแนวโน้ม
    //   นอกช่วงอ้างอิง หรือเวลาทดสอบแนะนำ (ชุดเหล่านั้นเลือกค่าเองด้วย TREND_METRICS และ TREND_MODES ของ lab-mdr-views.js ไม่ได้วนจาก METRICS)
    Object.freeze({ key: "t100_s", label: "t100", kind: "time" }),
  ]);

  const SKIP = Object.freeze({
    notIni: "ไม่ใช่ไฟล์ .ini",
    tooBig: "ไฟล์ใหญ่เกิน 1 MB",
    noSuffix: "ชื่อสูตรไม่ลงท้ายด้วย F1 หรือ F2 (หรือ F1/F2 ตามด้วยอุณหภูมิทดสอบที่ตรงกับในไฟล์)",
    badName: "ชื่อสูตรมีอักขระที่ระบบไม่รองรับ",
    unreadable: "อ่านหัวไฟล์ไม่ได้ (ไม่มี ID, Name, Testdate หรือ Testtime)",
    badCurve: "ข้อมูลกราฟไม่ครบหรือผิดรูปแบบ",
    noCurve: "ไม่มีข้อมูลกราฟ",
    badValues: "ผลไม่สมบูรณ์ (MH ต่ำกว่า ML หรือไม่มีค่า)",
    curveTooLong: "กราฟยาวเกิน 120 นาที",
    curveTooShort: "กราฟสั้นกว่าเวลาทดสอบ (เครื่องหยุดก่อนครบเวลา)",
    sameInBatch: "ไฟล์ซ้ำกันในชุดที่เลือก",
    curveNoId: "ชื่อไฟล์กราฟไม่มี $ID (ต้องเป็น ชื่อ$ID.ini)",
    curveNotF2: "ไฟล์กราฟรับเฉพาะชื่อที่ลงท้ายด้วย F2",
    curveIsF1: "กราฟของ F1 อยู่ในไฟล์ผลอยู่แล้ว ไม่ต้องอัปโหลดแยก",
    curveFewRows: "ไฟล์กราฟมีน้อยกว่า 10 แถว",
    curveNoDate: "ไม่พบวันที่ของไฟล์กราฟ (วางไฟล์ในโฟลเดอร์ที่ชื่อเป็นวันที่ เช่น 2026-11-20)",
    notMdr: "ไม่ใช่ไฟล์ MDR (.ini) หรือไฟล์รายงานทดสอบ (.xlsx)",
    oldXls: "ไฟล์ .xls แบบเก่าอ่านไม่ได้ ให้เปิดใน Excel แล้วบันทึกเป็น .xlsx",
    reportTooBig: "ไฟล์รายงานใหญ่เกิน 2 MB",
    reportUnreadable: "อ่านไฟล์รายงานไม่ได้ (ไฟล์เสียหาย ตั้งรหัสผ่าน หรือไม่ใช่ไฟล์ Excel)",
    reportNoInflate: "เบราว์เซอร์นี้แตกไฟล์ Excel ไม่ได้ ให้ใช้เบราว์เซอร์รุ่นใหม่",
    reportNoSheet: "ไม่พบชีตรายงานทดสอบ (แถวแรกต้องขึ้นต้นด้วย ID, Name, TestDate, Time)",
    reportNoRows: "ชีตรายงานไม่มีแถวผลทดสอบ",
    reportTooMany: "รายงานมีเกิน 5,000 แถว",
    futureDate: "วันทดสอบในไฟล์อยู่ในอนาคต (เกินพรุ่งนี้) ตรวจวันที่ของเครื่อง MDR",
    reportBadName: "ชื่อไฟล์ต้องเป็น “ชื่อสูตร วัน-เดือน-ปี” เช่น B0005F1 5-11-26 และเป็นวันที่ที่มีจริง (ไม่เกินพรุ่งนี้)",
  });

  const num = (value) => {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const parsed = Number(String(value).trim());
    return Number.isFinite(parsed) ? parsed : null;
  };
  // "m:ss" → วินาที (รวม 0) · อ่านไม่ได้ = null
  function clockSeconds(value) {
    const match = /^(\d{1,3}):([0-5]\d)$/.exec(String(value ?? "").trim());
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }
  // "m:ss" → วินาที · "0:00" = ไม่ได้วัด (null)
  function parseClock(value) {
    const seconds = clockSeconds(value);
    return seconds !== null && seconds > 0 ? seconds : null;
  }

  function splitName(rawName) {
    const name = String(rawName ?? "").trim();
    const suffix = /F([12])$/.exec(name);
    if (!suffix || name.length <= 2) return { name, error: SKIP.noSuffix };
    if (!NAME_PATTERN.test(name)) return { name, error: SKIP.badName };
    return { name, formula: name.slice(0, -2), part: `F${suffix[1]}` };
  }

  // ชื่อที่ต่อท้ายด้วยอุณหภูมิทดสอบ (หน้างาน SCR 2026-12-16: SCR001F1160, SCR001F2150, SCR001F150) ชื่อมีไว้ให้คนค้นหา อุณหภูมิที่ใช้คือค่าในไฟล์เสมอ
  // (Testtemperature ของ .ini / คอลัมน์ Temp ของรายงาน · เจ้าของงานยืนยัน 2026-12-17) จึงตัดเลขท้ายออกเฉพาะเมื่อเท่ากับอุณหภูมิในไฟล์พอดี:
  //   <สูตร>F1<อุณหภูมิ> / <สูตร>F2<อุณหภูมิ> → <สูตร>F1 / <สูตร>F2 (ชื่อที่เก็บ ไม่มีเลขอุณหภูมิ สูตรเดียวกันจึงรวมทุกอุณหภูมิ แยกด้วย temperature_c)
  //   <สูตร>F<อุณหภูมิ> (ไม่มี 1/2) → part = null ให้ผู้เรียกตัดสินจากเนื้อไฟล์ (parseIni: มีกราฟ = F1 ไม่มี = F2)
  //   ชื่อลงท้าย F1/F2 อยู่แล้ว = ใช้ตามเดิม (splitName) · temperature = ตัวเลข °C จากไฟล์ ไม่มี/ไม่ใช่จำนวนเต็ม = ไม่ตัด
  // → splitName ของชื่อที่เก็บ (มี raw = ชื่อในไฟล์) | { name: ชื่อในไฟล์, formula, part: null, raw } | { name, error }
  function readName(rawName, temperature) {
    const raw = String(rawName ?? "").trim();
    const heat = Number.isInteger(temperature) && temperature > 0 ? String(temperature) : "";
    if (!/F[12]$/.test(raw) && heat && raw.length > heat.length && raw.endsWith(heat)) {
      const stem = raw.slice(0, -heat.length);
      if (/F[12]$/.test(stem)) return { ...splitName(stem), raw };
      if (/F$/.test(stem) && stem.length > 1) {
        const formula = stem.slice(0, -1);
        // ชื่อที่จะเก็บ (สูตร + F1/F2) ต้องผ่านรูปแบบเดียวกับฐานข้อมูลทั้งสองแบบ
        if (!NAME_PATTERN.test(`${formula}F1`)) return { name: raw, error: SKIP.badName };
        return { name: raw, formula, part: null, raw };
      }
    }
    return { ...splitName(raw), raw };
  }
  // ชื่อที่เก็บของผลที่ readName ยังไม่รู้ part: part มาจากเนื้อไฟล์
  const withPart = (named, part) => (named.part ? named : { ...named, name: `${named.formula}${part}`, part });

  // ผลการสุกจากกราฟ (แรงบิดทุก 1 วินาที เริ่มวินาที 0) เวลาที่ไม่ถึงเกณฑ์ภายในการทดสอบ = null
  // ML = จุดต่ำสุดครั้งแรก · MH = สูงสุดตั้งแต่จุดนั้น (เจ้าของงานยืนยัน 2026-12-08: บางกราฟเริ่มสูงที่วินาที 0 ตอนปิดแม่พิมพ์แล้วแรงบิดลดลง
  //   MH จากทั้งกราฟจึงสูงเกินจริงและ t50/t90 ไม่มีค่า) กติกาเดียวกับ plateauOf และ app_lab_mdr_upload / private.lab_mdr_f1_recompute_mh
  //   ใน 20270215010000_lab_mdr_f1_mh_after_min.sql
  // t100 = วินาทีแรกตั้งแต่จุดต่ำสุดที่แรงบิดถึง MH (ตรงกับ T100 ในหัวไฟล์ของเครื่องทุกแถวที่เครื่องเขียนค่าไว้ · private.lab_mdr_t100 ใน 20270217010000_lab_mdr_t100.sql)
  function cureFromCurve(curve) {
    let low = 0;
    for (let index = 1; index < curve.length; index += 1) if (curve[index] < curve[low]) low = index;
    let high = low;
    for (let index = low + 1; index < curve.length; index += 1) if (curve[index] > curve[high]) high = index;
    const ml = curve[low];
    const mh = curve[high];
    const reach = (threshold) => {
      for (let index = low; index < curve.length; index += 1) if (curve[index] >= threshold) return index;
      return null;
    };
    const at = (percent) => reach(ml + (percent / 100) * (mh - ml));
    return { ml, mh, ts1_s: reach(ml + 1), ts2_s: reach(ml + 2), t50_s: at(50), t90_s: at(90), t100_s: reach(mh) };
  }

  // หัวไฟล์ที่ชื่อ T เลื่อน (มี T10 ไม่มี T100) → ชื่อจริงของแต่ละค่า (ชื่อ T10 T30 T50 T90 = ค่าจริง T30 T50 T90 T100)
  const shiftedHeader = (header) => !("T100" in header) && "T10" in header;
  function headerTimes(header) {
    const shifted = shiftedHeader(header);
    const pick = (label) => parseClock(header[label]);
    return shifted
      ? { t50_s: pick("T30"), t90_s: pick("T50"), t100_s: pick("T90") }
      : { t50_s: pick("T50"), t90_s: pick("T90"), t100_s: pick("T100") };
  }
  // เครื่องเขียน T100 (หัวไฟล์ชื่อเลื่อน: T90) เป็น 0:00 → ฐานข้อมูลเก็บ t100_s = 0 ทั้ง F1 และ F2 (เจ้าของงาน 2026-12-09)
  //   กติกาเดียวกับ private.lab_mdr_t100 ใน 20270218010000_lab_mdr_t100_zero.sql · ค่าที่หน้าเว็บส่งตอนอัปโหลด (parseIni) ไม่เปลี่ยน
  function headerT100IsZero(header) {
    if (!header || typeof header !== "object" || Array.isArray(header)) return false;
    return clockSeconds(header[shiftedHeader(header) ? "T90" : "T100"]) === 0;
  }

  // อ่านไฟล์หนึ่งไฟล์ → { ok: true, test } หรือ { ok: false, reason, name }
  // test = รูปแบบเดียวกับที่ app_lab_mdr_upload รับ + formula/part/key สำหรับหน้าเว็บ
  // วันทดสอบ (Testdate ในหัวไฟล์) ต้องไม่เกินพรุ่งนี้ตามวันที่ของเครื่องผู้ใช้ ข้ามก่อนส่งพร้อมเหตุผลที่อ่านเข้าใจ · app_lab_mdr_upload ใช้ current_date + 1 ของฐานข้อมูล (UTC)
  // ช่วง 00:00–07:00 เวลาไทย ไฟล์ที่ลงวันพรุ่งนี้ตามเวลาไทยผ่านหน้าเว็บแต่ฐานข้อมูลปฏิเสธ ซึ่งหน้าอัปโหลดข้ามเป็นรายไฟล์อยู่แล้ว (INVALID_TEST)
  function parseIni(text, now = Date.now()) {
    const lines = String(text ?? "").split(/\r?\n/);
    const header = {};
    let row = 0;
    for (; row < lines.length; row += 1) {
      const line = lines[row];
      if (/^T,s\b/.test(line)) break;
      const match = /^([A-Za-z][A-Za-z0-9]*)[ \t]?(.*)$/.exec(line);
      if (match && Object.keys(header).length < 40) header[match[1]] = match[2].slice(0, 80);
    }
    const id = String(header.ID ?? "").trim();
    const date = String(header.Testdate ?? "").trim();
    const time = String(header.Testtime ?? "").trim();
    if (!("Name" in header) || !/^[A-Za-z0-9]{1,12}$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(time)
      || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      return { ok: false, reason: SKIP.unreadable, name: String(header.Name ?? "").trim() };
    }
    const temperature = num(header.Testtemperature);
    const setMinutes = num(header.Settime);
    let named = readName(header.Name, temperature);
    if (named.error) return { ok: false, reason: named.error, name: named.name };
    if (date > localDate(now + DAY_MS)) return { ok: false, reason: SKIP.futureDate, name: named.name };

    const curve = [];
    for (row += 1; row < lines.length; row += 1) {
      const line = lines[row].trim();
      if (!line) continue;
      const cells = line.split(/\s+/);
      const second = Number(cells[2]);
      const torque = Number(cells[3]);
      if (cells.length < 4 || second !== curve.length || !Number.isFinite(torque) || torque < -100 || torque > 1000) {
        return { ok: false, reason: SKIP.badCurve, name: named.name };
      }
      if (curve.length >= MAX_POINTS) return { ok: false, reason: SKIP.curveTooLong, name: named.name };
      curve.push(torque);
    }
    // ชื่อไม่บอก F1/F2 (<สูตร>F<อุณหภูมิ>): ไฟล์ผลที่มีกราฟแรงบิด = F1 (ทดสอบการสุก) · มีแต่หัวไฟล์ = F2 (ทดสอบการพองตัว) ตามรูปแบบไฟล์ของเครื่อง
    named = withPart(named, curve.length > 0 ? "F1" : "F2");
    const part = findPart(named.part);
    let values;
    if (curve.length > 0) {
      if (curve.length < 10) return { ok: false, reason: SKIP.badCurve, name: named.name };
      values = cureFromCurve(curve);
    } else {
      if (part.curveInFile) return { ok: false, reason: SKIP.noCurve, name: named.name };
      const ml = num(header.ML);
      const mh = num(header.MH);
      if (ml === null || mh === null || ml < 0 || mh < ml) return { ok: false, reason: SKIP.badValues, name: named.name };
      values = { ml, mh, ts1_s: parseClock(header.TS1), ts2_s: parseClock(header.TS2), ...headerTimes(header) };
    }
    if (temperature === null || setMinutes === null || temperature < 0 || temperature > 300 || setMinutes < 0 || setMinutes > 600) {
      return { ok: false, reason: SKIP.unreadable, name: named.name };
    }
    // กราฟ n จุด = n − 1 วินาที · ไฟล์จริงทุกไฟล์ยาวเท่าเวลาทดสอบพอดี กราฟที่สั้นกว่าเวลาทดสอบเกิน 5 วินาที = เครื่องหยุดกลางคัน ผลจากกราฟเชื่อไม่ได้
    if (curve.length > 0 && curve.length - 1 < setMinutes * 60 - CURVE_SLACK_S) return { ok: false, reason: SKIP.curveTooShort, name: named.name };
    const test = {
      name: named.name,
      machine_id: id,
      test_date: date,
      test_time: time,
      temperature_c: temperature,
      set_minutes: setMinutes,
      ...values,
      vc1: num(header.VC1),
      vc2: num(header.VC2),
      result: String(header.Result ?? "").trim().slice(0, 20) || null,
      curve: curve.length > 0 ? curve : null,
      header,
    };
    return { ok: true, test, formula: named.formula, part: named.part, key: testKey(test), ...(named.raw !== named.name ? { source_name: named.raw } : {}) };
  }

  const testKey = (test) => [test.name, test.test_date, test.test_time, test.machine_id].join("|");

  /* ---------- ไฟล์กราฟของ F2 (ไม่มีหัวไฟล์) ---------- */

  const CURVE_ROW = /^(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+)\s+(-?\d+(?:\.\d+)?)$/;
  const withoutBom = (text) => String(text ?? "").replace(/^﻿/, "");
  // ไฟล์กราฟ = บรรทัดแรกที่ไม่ว่างเป็นตัวเลขสี่ตัว (ไฟล์ผลขึ้นต้นด้วย "ID …" จึงไม่เข้าข่าย)
  function looksLikeCurveFile(text) {
    const first = withoutBom(text).split(/\r?\n/).find((line) => line.trim() !== "");
    return first !== undefined && CURVE_ROW.test(first.trim());
  }
  const validDate = (date) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  };
  const localDate = (ms) => {
    const day = new Date(ms);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  };
  // วันที่ของไฟล์กราฟ: ชื่อโฟลเดอร์ที่เป็นวันที่ใกล้ไฟล์ที่สุด · ไม่มีโฟลเดอร์แบบนั้น = วันที่แก้ไขไฟล์ (เวลาท้องถิ่น) · ไม่ได้ทั้งคู่ = null
  // วันที่ต้องอยู่ในช่วงที่ฐานข้อมูลรับ (2000-01-01 ถึงพรุ่งนี้)
  function curveDate(path, modified, now = Date.now()) {
    const inRange = (date) => validDate(date) && date >= FIRST_TEST_DATE && date <= localDate(now + 24 * 3600 * 1000);
    const folders = String(path ?? "").split(/[\\/]/).slice(0, -1).reverse();
    const hasDateFolder = folders.some((folder) => /^\d{4}-\d{2}-\d{2}$/.test(folder));
    const fromFolder = folders.find((folder) => inRange(folder));
    if (fromFolder) return fromFolder;
    if (hasDateFolder) return null;
    const fallback = Number.isFinite(modified) && modified > 0 ? localDate(modified) : "";
    return inRange(fallback) ? fallback : null;
  }

  // ไฟล์กราฟไม่มีหัวไฟล์ จึงไม่มีอุณหภูมิให้เทียบเหมือน readName: ชื่อในชื่อไฟล์ที่ต่อท้ายด้วยอุณหภูมิสามหลัก (100–299 °C) → ชื่อที่เก็บของผล F2
  //   <สูตร>F2<อุณหภูมิ> → <สูตร>F2 · <สูตร>F<อุณหภูมิ> → <สูตร>F2 (ไฟล์กราฟแยกมีเฉพาะ F2) · <สูตร>F1<อุณหภูมิ> → <สูตร>F1 (ข้ามด้วยเหตุผล curveIsF1)
  //   ชื่อแบบอื่นใช้ตามเดิม · ผล F2 ที่กราฟจะแนบต้องอัปโหลดจากไฟล์ผลที่ชื่อเดียวกันก่อน (ชื่อ + วันที่ + ID)
  function curveName(fileName) {
    const heated = /^(.+F)([12]?)([12]\d{2})$/.exec(fileName);
    if (!heated || /F[12]$/.test(fileName)) return fileName;
    return `${heated[1]}${heated[2] || "2"}`;
  }
  // ไฟล์กราฟหนึ่งไฟล์ → { ok: true, item: { name, machine_id, test_date, curve } } หรือ { ok: false, reason, name }
  function parseCurveFile(path, text, modified = null, now = Date.now()) {
    const base = String(path ?? "").split(/[\\/]/).at(-1) ?? "";
    const named = /^(.*)\$([^$]*)\.ini$/i.exec(base);
    const fileName = named ? named[1].trim() : "";
    const id = named ? named[2].trim() : "";
    if (!named || !/^[A-Za-z0-9]{1,12}$/.test(id) || !fileName) return { ok: false, reason: SKIP.curveNoId, name: fileName };
    const name = curveName(fileName);
    if (/F1$/.test(name)) return { ok: false, reason: SKIP.curveIsF1, name };
    if (!/F2$/.test(name) || name.length <= 2) return { ok: false, reason: SKIP.curveNotF2, name };
    if (!NAME_PATTERN.test(name)) return { ok: false, reason: SKIP.badName, name };
    const curve = [];
    for (const raw of withoutBom(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const cells = CURVE_ROW.exec(line);
      // แถวที่ 3 = วินาที ต้องวิ่ง 0,1,2,… ไม่ข้ามไม่ซ้ำ (ไฟล์จริงทุกไฟล์เป็นแบบนี้) แถวที่ 4 = แรงบิด
      if (!cells || Number(cells[3]) !== curve.length) return { ok: false, reason: SKIP.badCurve, name };
      const torque = Number(cells[4]);
      if (torque < CURVE_MIN_VALUE || torque > CURVE_MAX_VALUE) return { ok: false, reason: SKIP.badCurve, name };
      if (curve.length >= MAX_POINTS) return { ok: false, reason: SKIP.curveTooLong, name };
      curve.push(torque);
    }
    if (curve.length < 10) return { ok: false, reason: SKIP.curveFewRows, name };
    const date = curveDate(path, modified, now);
    if (!date) return { ok: false, reason: SKIP.curveNoDate, name };
    return { ok: true, item: { name, machine_id: id, test_date: date, curve } };
  }

  // ไฟล์ที่ผู้ใช้เลือก [{ name, size, text, modified? }] → ไฟล์ผลที่ส่งได้ (accepted) + ไฟล์กราฟ F2 ที่ส่งได้ (curves) + ไฟล์ที่ข้ามพร้อมเหตุผล (ไม่มีไฟล์ใดหายเงียบ)
  // text = null สำหรับไฟล์ที่ไม่ได้อ่าน (ไม่ใช่ .ini หรือใหญ่เกิน) · name = ชื่อไฟล์พร้อมโฟลเดอร์ (webkitRelativePath) · modified = เวลาแก้ไขไฟล์ (ms)
  // curves = [{ file, name, machine_id, test_date, curve }] ส่งเป็นรายการของ app_lab_mdr_attach_curves ด้วย curvePayload
  function classifyFiles(files, now = Date.now()) {
    const accepted = [];
    const curves = [];
    const skipped = [];
    const seen = new Set();
    const seenCurves = new Set();
    for (const file of files) {
      const fileName = String(file.name ?? "");
      if (!/\.ini$/i.test(fileName)) { skipped.push({ file: fileName, reason: SKIP.notIni }); continue; }
      if (file.size > MAX_FILE_BYTES || file.text === null) { skipped.push({ file: fileName, reason: SKIP.tooBig }); continue; }
      if (looksLikeCurveFile(file.text)) {
        const curve = parseCurveFile(fileName, file.text, file.modified, now);
        if (!curve.ok) { skipped.push({ file: fileName, name: curve.name, reason: curve.reason }); continue; }
        const curveKey = [curve.item.name, curve.item.test_date, curve.item.machine_id].join("|");
        if (seenCurves.has(curveKey)) { skipped.push({ file: fileName, name: curve.item.name, reason: SKIP.sameInBatch }); continue; }
        seenCurves.add(curveKey);
        curves.push({ file: fileName, ...curve.item });
        continue;
      }
      const parsed = parseIni(file.text, now);
      if (!parsed.ok) { skipped.push({ file: fileName, name: parsed.name, reason: parsed.reason }); continue; }
      if (seen.has(parsed.key)) { skipped.push({ file: fileName, name: parsed.test.name, reason: SKIP.sameInBatch }); continue; }
      seen.add(parsed.key);
      accepted.push({ file: fileName, ...parsed });
    }
    return { accepted, skipped, curves };
  }

  // ชื่อสูตรสั้นผิดปกติ (เช่น "A" จากไฟล์ AF2): รับไว้ตามปกติ (อาจเป็นสูตรทดลองจริง) แต่เตือนในสรุปหลังอัปโหลดให้ LAB ตรวจ (เจ้าของงาน 2026-12-04)
  // accepted = classifyFiles().accepted → [{ formula, files }] เรียงตามชื่อสูตร
  const SHORT_FORMULA_CHARS = 3;
  function shortFormulaWarnings(accepted) {
    const found = new Map();
    for (const item of Array.isArray(accepted) ? accepted : []) {
      const formula = String(item?.formula ?? "");
      if (!formula || formula.length >= SHORT_FORMULA_CHARS) continue;
      if (!found.has(formula)) found.set(formula, []);
      found.get(formula).push(String(item.file ?? ""));
    }
    return [...found].sort((a, b) => a[0].localeCompare(b[0])).map(([formula, files]) => ({ formula, files }));
  }

  // รายการที่ส่งเข้า app_lab_mdr_attach_curves (เฉพาะที่ฐานข้อมูลรู้จัก ไม่ส่งชื่อไฟล์)
  const curvePayload = (item) => ({ name: item.name, test_date: item.test_date, machine_id: item.machine_id, curve: item.curve });

  // แบ่งไฟล์กราฟเป็นชุด: ไม่เกิน CURVE_BATCH ไฟล์ และจำนวนจุดรวมไม่เกิน CURVE_BATCH_POINTS (ไฟล์เดียวเกินก็ส่งได้ชุดเดียว)
  function chunkCurves(items) {
    const out = [];
    let batch = [];
    let points = 0;
    for (const item of items) {
      if (batch.length && (batch.length >= CURVE_BATCH || points + item.curve.length > CURVE_BATCH_POINTS)) { out.push(batch); batch = []; points = 0; }
      batch.push(item);
      points += item.curve.length;
    }
    if (batch.length) out.push(batch);
    return out;
  }

  // ผลต่อไฟล์ของ app_lab_mdr_attach_curves: attached = แนบแล้ว · already = มีกราฟอยู่แล้ว · no_result = ยังไม่มีผลทดสอบของไฟล์นี้
  // ambiguous/short/mismatch = ไม่แนบเพราะกราฟไม่เข้ากับผล (หลายแถวตรงกัน, สั้นกว่าเวลาทดสอบ, MH ไม่ตรง)
  const CURVE_OUTCOMES = Object.freeze(["attached", "already", "no_result", "ambiguous", "short", "mismatch"]);
  const newCurveTally = () => Object.fromEntries(CURVE_OUTCOMES.map((key) => [key, []]));
  // เพิ่มผลของหนึ่งชุด (batch = ไฟล์กราฟที่ส่ง, response = คำตอบของฐานข้อมูล) ลงใน tally: { outcome: [ชื่อไฟล์] } · คำตอบที่ไม่ตรงกับชุด = error
  function tallyCurveOutcomes(tally, batch, response) {
    const items = Array.isArray(response?.items) ? response.items : [];
    if (items.length !== batch.length) throw new Error("LAB_MDR_CURVE_RESPONSE");
    batch.forEach((entry, index) => {
      const outcome = items[index]?.outcome;
      if (!CURVE_OUTCOMES.includes(outcome)) throw new Error("LAB_MDR_CURVE_RESPONSE");
      tally[outcome].push(entry.file);
    });
    return tally;
  }

  // เหตุผลที่ข้าม → [{ reason, files: [...] }] เรียงตามจำนวนมากไปน้อย
  function groupSkipped(skipped) {
    const groups = new Map();
    for (const item of skipped) {
      if (!groups.has(item.reason)) groups.set(item.reason, []);
      groups.get(item.reason).push(item.file);
    }
    return [...groups].map(([reason, files]) => ({ reason, files })).sort((a, b) => b.files.length - a.files.length);
  }

  /* ---------- ไฟล์รายงานทดสอบ (ล็อตผลิต) ---------- */

  const pad2 = (value) => String(value).padStart(2, "0");
  const dayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
  // ไฟล์ดูจากไบต์แรก ไม่ดูนามสกุล: PK\x03\x04 = zip (.xlsx แม้ตั้งชื่อ .xls) · D0 CF 11 E0 = .xls แบบเก่า (OLE2) อ่านไม่ได้ · อย่างอื่น = ไม่ใช่รายงาน
  const toBytes = (value) => (ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value ?? 0));
  function fileKind(head) {
    const bytes = toBytes(head);
    const starts = (...signature) => bytes.length >= signature.length && signature.every((byte, index) => bytes[index] === byte);
    if (starts(0x50, 0x4b, 0x03, 0x04)) return "zip";
    if (starts(0xd0, 0xcf, 0x11, 0xe0)) return "ole2";
    return "other";
  }

  // ชื่อไฟล์ "<ชื่อ> d-m-yy[ n].xls" หรือ "<ชื่อ>_d-m-yy.xls" (ตัดโฟลเดอร์และนามสกุลสุดท้าย) → ชื่อ + วันผลิต (ค.ศ. 20yy) · วันที่ต้องมีจริงและอยู่ในช่วง 2000-01-01 ถึงพรุ่งนี้
  const baseName = (path) => String(path ?? "").split(/[\\/]/).at(-1) ?? "";
  function parseReportFileName(path, now = Date.now()) {
    const base = baseName(path);
    const stem = base.replace(/\.[A-Za-z0-9]{1,5}$/, "").trim();
    const match = /^(.+?)[\s_]+(\d{1,2})-(\d{1,2})-(\d{2})(?:[\s_]+\d{1,3})?$/.exec(stem);
    if (!match) return { ok: false, reason: SKIP.reportBadName };
    const date = `${2000 + Number(match[4])}-${pad2(match[3])}-${pad2(match[2])}`;
    if (!validDate(date) || date < FIRST_TEST_DATE || date > localDate(now + DAY_MS)) return { ok: false, reason: SKIP.reportBadName };
    return { ok: true, name: match[1].trim(), production_date: date, file: base };
  }

  // แถวแรกของชีตรายงานขึ้นต้นด้วย ID, Name, TestDate, Time (ตัดช่องว่าง ไม่สนตัวพิมพ์) → ตำแหน่งคอลัมน์ทั้งสี่ตามชื่อหัว · ไม่ใช่ = null
  // temp = คอลัมน์ Temp (อุณหภูมิทดสอบ °C) ถ้ามี (-1 = ไม่มี) ใช้ตัดเลขอุณหภูมิท้ายชื่อด้วย readName
  function reportColumns(row) {
    const cells = (Array.isArray(row) ? row : []).map((cell) => String(cell ?? "").trim().toLowerCase());
    if (["id", "name", "testdate", "time"].some((key, index) => cells[index] !== key)) return null;
    return { id: cells.indexOf("id"), name: cells.indexOf("name"), date: cells.indexOf("testdate"), time: cells.indexOf("time"), temp: cells.indexOf("temp") };
  }
  // วันที่ในเซลล์ = เลขวันของ Excel (วันนับจาก 1899-12-30 เศษส่วนวันทิ้ง) หรือข้อความ YYYY-MM-DD · ไม่อยู่ในช่วงที่ฐานข้อมูลรับ = null
  function reportDate(text, now) {
    const value = String(text ?? "").trim();
    let date = "";
    if (/^\d+(?:\.\d+)?$/.test(value)) {
      const serial = Math.floor(Number(value));
      if (serial < 1 || serial > 109574) return null; // ถึงปี 2199
      date = new Date(Date.UTC(1899, 11, 30) + serial * DAY_MS).toISOString().slice(0, 10);
    } else {
      const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$/.exec(value);
      if (iso) date = iso[1];
    }
    return validDate(date) && date >= FIRST_TEST_DATE && date <= localDate(now + DAY_MS) ? date : null;
  }
  // เวลาในเซลล์ = เศษส่วนของวัน (ปัดเป็นวินาทีก่อน แล้วตัดวินาที) หรือข้อความ H:MM[:SS] → HH:MM · อ่านไม่ได้ = null
  function reportTime(text) {
    const value = String(text ?? "").trim();
    if (/^\d+(?:\.\d+)?$/.test(value)) {
      const fraction = Number(value);
      if (fraction >= 1) return null;
      const seconds = Math.round(fraction * 86400);
      return seconds >= 86400 ? null : `${pad2(Math.floor(seconds / 3600))}:${pad2(Math.floor((seconds % 3600) / 60))}`;
    }
    const clock = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/.exec(value);
    return clock && Number(clock[1]) <= 23 ? `${pad2(clock[1])}:${clock[2]}` : null;
  }
  // แถวของชีตรายงาน (array ของข้อความ แถวแรกคือหัวตาราง) → { rows: [{ report_id, name, test_date, test_time, temperature_c }], bad } · แถวว่างทั้งสี่ช่องข้าม ·
  // แถวที่ ID วันที่ เวลา หรือชื่ออ่านไม่ได้นับใน bad (ไม่ส่ง) · tooMany = เกิน REPORT_MAX_ROWS แถว
  function parseReportRows(sheet, now = Date.now()) {
    const columns = reportColumns(sheet?.[0]);
    const out = { rows: [], bad: 0, tooMany: false };
    if (!columns) return out;
    for (const cells of sheet.slice(1)) {
      const cell = (index) => String(cells?.[index] ?? "").trim();
      const id = cell(columns.id);
      const name = cell(columns.name);
      if (!id && !name && !cell(columns.date) && !cell(columns.time)) continue;
      if (out.rows.length + out.bad >= REPORT_MAX_ROWS) { out.tooMany = true; break; }
      const date = reportDate(cell(columns.date), now);
      const time = reportTime(cell(columns.time));
      if (!/^[A-Za-z0-9]{1,12}$/.test(id) || !name || !date || !time) { out.bad += 1; continue; }
      out.rows.push({ report_id: id, name, test_date: date, test_time: time, temperature_c: columns.temp >= 0 ? num(cell(columns.temp)) : null });
    }
    return out;
  }

  // ไฟล์รายงานหนึ่งไฟล์ (ไบต์ของ zip + ตัวอ่าน xlsx ของ bom-xlsx.js) → { ok: true, report } | { ok: false, reason }
  // report = { file, name (จากชื่อไฟล์), production_date, rows, bad } · ความผิดพลาดของตัวอ่านเป็นข้อความคงที่ ไม่ใส่เนื้อหาไฟล์
  async function readReportFile(path, buffer, xlsx, now = Date.now()) {
    if (!xlsx || typeof xlsx.openWorkbook !== "function") return { ok: false, reason: SKIP.reportUnreadable };
    let sheet = null;
    try {
      const workbook = await xlsx.openWorkbook(buffer, { maxPartBytes: REPORT_MAX_PART_BYTES });
      for (const entry of workbook.sheets.slice(0, REPORT_MAX_SHEETS)) {
        const rows = await workbook.rows(entry.name);
        if (reportColumns(rows[0])) { sheet = rows; break; }
      }
    } catch (error) {
      return { ok: false, reason: /เบราว์เซอร์นี้แตกไฟล์/.test(String(error?.message ?? "")) ? SKIP.reportNoInflate : SKIP.reportUnreadable };
    }
    if (!sheet) return { ok: false, reason: SKIP.reportNoSheet };
    const named = parseReportFileName(path, now);
    if (!named.ok) return named;
    const parsed = parseReportRows(sheet, now);
    if (parsed.tooMany) return { ok: false, reason: SKIP.reportTooMany };
    if (!parsed.rows.length && !parsed.bad) return { ok: false, reason: SKIP.reportNoRows };
    return { ok: true, report: { file: String(path ?? ""), name: named.name, production_date: named.production_date, rows: parsed.rows, bad: parsed.bad } };
  }

  // ไฟล์ที่ไม่ใช่ .ini [{ name, size, kind, buffer }] (kind จาก fileKind ของไบต์แรก · buffer = ทั้งไฟล์เมื่อเป็น zip ไม่เกิน REPORT_MAX_BYTES ไม่งั้น null)
  // → { reports, skipped } ทุกไฟล์เป็นรายงานหรือถูกข้ามพร้อมเหตุผล (ไม่หายเงียบ)
  async function classifyReportFiles(files, xlsx, now = Date.now()) {
    const reports = [];
    const skipped = [];
    for (const file of files) {
      const fileName = String(file.name ?? "");
      if (file.kind === "ole2" && /\.xls$/i.test(fileName)) { skipped.push({ file: fileName, reason: SKIP.oldXls }); continue; }
      if (file.kind !== "zip") { skipped.push({ file: fileName, reason: SKIP.notMdr }); continue; }
      if (file.size > REPORT_MAX_BYTES || !file.buffer) { skipped.push({ file: fileName, reason: SKIP.reportTooBig }); continue; }
      const read = await readReportFile(fileName, file.buffer, xlsx, now);
      if (read.ok) reports.push(read.report); else skipped.push({ file: fileName, reason: read.reason });
    }
    return { reports, skipped };
  }

  // ชื่อในไฟล์เทียบกับชื่อในชื่อไฟล์ (ไม่สนตัวพิมพ์): same = เท่ากัน · suffix = สูตรเดียวกันแต่ F1/F2 ต่างกันหรือขาดข้างหนึ่ง · other = คนละสูตร
  // สูตร = ชื่อที่ตัดเลขอุณหภูมิของแถว (readName) แล้วตัด F1/F2 / F ท้าย
  const formulaOf = (name, temperature) => {
    const named = readName(name, temperature);
    if (named.formula !== undefined) return named.formula.toLowerCase();
    return (/f[12]$/i.test(name) && name.length > 2 ? name.slice(0, -2) : name).toLowerCase();
  };
  function compareNames(fileName, rowName, temperature = null) {
    if (fileName.toLowerCase() === rowName.toLowerCase()) return "same";
    return formulaOf(fileName, temperature) === formulaOf(rowName, temperature) ? "suffix" : "other";
  }
  const cleanSource = (path) => baseName(path).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200) || "report";

  // รายงานที่อ่านได้ → แผนส่ง: items = แถวที่ส่ง (เหมือนกันทุกช่องที่ส่ง = ส่งครั้งเดียว) · แถวที่ชื่อในไฟล์เป็นคนละสูตรกับชื่อไฟล์ไม่ส่ง (วันผลิตน่าจะเป็นของอีกล็อต)
  // ชื่อสูตรเดียวกันแต่ F1/F2 ต่างกัน = เตือนแล้วส่งเมื่อชื่อในแถวเป็นชื่อ F1/F2 ที่ใช้ได้ ไม่ใช่ = นับเป็น "ไม่มีผลทดสอบ" (ชื่อแบบนี้ไม่เคยถูกเก็บ)
  // names = [{ file, expected, names, count, notSent }] · noTest = [{ file }] · bad = [{ file, count }] · rows = แถวที่อ่านได้ทั้งหมด
  function planLots(reports) {
    const plan = { items: [], names: [], noTest: [], bad: [], rows: 0 };
    const seen = new Set();
    for (const report of reports) {
      if (report.bad > 0) plan.bad.push({ file: report.file, count: report.bad });
      const differs = { file: report.file, expected: report.name, names: [], count: 0, notSent: 0 };
      for (const row of report.rows) {
        plan.rows += 1;
        const rule = compareNames(report.name, row.name, row.temperature_c);
        // ชื่อที่เก็บของแถว: ตัดเลขอุณหภูมิตามคอลัมน์ Temp (readName) · ชื่อที่ไม่บอก F1/F2 (<สูตร>F<อุณหภูมิ>) ส่งทั้ง F1 และ F2
        //   ผลที่เก็บมีได้ชื่อเดียวในเวลานั้น (ชุดทดสอบเดียว) อีกชื่อตอบ no_result ซึ่ง lotReport ไม่นับเมื่อคู่ของมันพบผล (twin)
        const named = readName(row.name, row.temperature_c);
        const names = named.error ? [] : named.part ? [named.name] : [`${named.formula}F1`, `${named.formula}F2`];
        const usable = names.length > 0 && names.every((name) => NAME_PATTERN.test(name));
        if (rule !== "same") {
          differs.count += 1;
          if (differs.names.length < 3 && !differs.names.includes(row.name.slice(0, 40))) differs.names.push(row.name.slice(0, 40));
        }
        if (rule === "other") { differs.notSent += 1; continue; }
        if (!usable) {
          plan.noTest.push({ file: report.file });
          if (rule !== "same") differs.notSent += 1;
          continue;
        }
        const twin = names.length > 1 ? [named.formula, row.test_date, row.test_time, row.report_id, report.production_date].join("|") : null;
        for (const name of names) {
          const key = [name, row.test_date, row.test_time, row.report_id, report.production_date].join("|");
          if (seen.has(key)) continue;
          seen.add(key);
          plan.items.push({
            file: report.file,
            ...(twin ? { twin } : {}),
            payload: { name, test_date: row.test_date, test_time: row.test_time, report_id: row.report_id, production_date: report.production_date, source_file: cleanSource(report.file) },
          });
        }
      }
      if (differs.count > 0) plan.names.push(differs);
    }
    return plan;
  }
  // รายการที่ส่งเข้า app_lab_mdr_set_lots (ชื่อไฟล์ที่เลือกไม่ถูกส่ง นอกจากชื่อไฟล์ท้ายสุดใน source_file)
  const lotPayload = (item) => ({ ...item.payload });

  // ผลต่อรายการของ app_lab_mdr_set_lots: set = ตั้งล็อตแล้ว · unchanged = มีล็อตเดียวกันอยู่แล้ว · no_result = ยังไม่มีผลทดสอบของแถวนี้
  // ambiguous = มีผลหลายครั้งที่ชื่อ วันที่ เวลาเดียวกันและไม่มี ID ตรงกับรายงาน · conflict = มีวันผลิตอื่นเก็บไว้แล้ว (ไม่เขียนทับจนกว่าจะสั่งแทนที่)
  const LOT_OUTCOMES = Object.freeze(["set", "unchanged", "no_result", "ambiguous", "conflict"]);
  const newLotTally = () => Object.fromEntries(LOT_OUTCOMES.map((key) => [key, []]));
  // เพิ่มผลของหนึ่งชุด (batch = รายการที่ส่ง, response = คำตอบของฐานข้อมูล) ลงใน tally: { outcome: [{ item, machine_id, id_differs, stored }] }
  // คำตอบที่ไม่ตรงกับชุดเป็น error และไม่แก้ tally เลย (ตรวจครบก่อนเพิ่ม)
  function tallyLotOutcomes(tally, batch, response) {
    const items = Array.isArray(response?.items) ? response.items : [];
    if (items.length !== batch.length || (response?.received !== undefined && Number(response.received) !== batch.length)) throw new Error("LAB_MDR_LOT_RESPONSE");
    const entries = batch.map((item, index) => {
      const result = items[index];
      if (!LOT_OUTCOMES.includes(result?.outcome) || (result.index !== undefined && Number(result.index) !== index + 1)) throw new Error("LAB_MDR_LOT_RESPONSE");
      const stored = typeof result.stored_production_date === "string" && validDate(result.stored_production_date.slice(0, 10)) ? result.stored_production_date.slice(0, 10) : null;
      return {
        outcome: result.outcome, item, stored,
        machine_id: result.machine_id === null || result.machine_id === undefined ? null : String(result.machine_id),
        id_differs: result.id_differs === true,
      };
    });
    for (const { outcome, ...entry } of entries) tally[outcome].push(entry);
    return tally;
  }

  // สิ่งที่สรุปหลังอัปโหลดต้องแสดง (ข้อความล้วน ไม่มี HTML): lots = { plan, tally } → { sent, set, unchanged, noTest, ambiguous, conflicts, problems, warnings, conflictLines }
  // problems/warnings = [{ key, entries: [ข้อความต่อไฟล์/แถว] }] (ชื่อไฟล์ที่กระทบ + จำนวนแถว) · warning ของวันที่/ID ดูรายการที่มีล็อตนี้แล้ว (set และ unchanged) อัปโหลดไฟล์เดิมซ้ำจึงยังเตือนเหมือนเดิม
  const counted = (lines) => {
    const counts = new Map();
    for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
    return [...counts].map(([line, count]) => (count > 1 ? `${line} · ${count} แถว` : line));
  };
  function lotReport(lots) {
    const { plan, tally } = lots;
    const set = tally.set;
    const dated = (entry) => dayNumber(entry.item.payload.test_date) - dayNumber(entry.item.payload.production_date);
    const filesOf = (entries) => counted(entries.map((entry) => entry.item.file));
    // แถวที่ส่งทั้ง F1 และ F2 (twin): no_result ของชื่อหนึ่งไม่นับเมื่ออีกชื่อพบผล · ไม่พบทั้งคู่ = นับครั้งเดียว
    const found = new Set(Object.entries(tally).filter(([outcome]) => outcome !== "no_result").flatMap(([, entries]) => entries.map((entry) => entry.item.twin)).filter(Boolean));
    const twinsSeen = new Set();
    const missing = tally.no_result.filter((entry) => {
      const twin = entry.item.twin;
      if (!twin) return true;
      if (found.has(twin) || twinsSeen.has(twin)) return false;
      twinsSeen.add(twin);
      return true;
    });
    const noTest = [...missing.map((entry) => entry.item.file), ...plan.noTest.map((entry) => entry.file)];
    const known = [...set, ...tally.unchanged];
    const after = known.filter((entry) => dated(entry) < 0);
    const old = known.filter((entry) => dated(entry) > LOT_OLD_DAYS);
    const differing = known.filter((entry) => entry.id_differs);
    const sum = (list) => list.reduce((total, entry) => total + entry.count, 0);
    const problems = [
      { key: "no_result", count: noTest.length, entries: counted(noTest) },
      { key: "ambiguous", count: tally.ambiguous.length, entries: filesOf(tally.ambiguous) },
    ].filter((group) => group.count > 0);
    const warnings = [
      { key: "after", count: after.length, entries: filesOf(after) },
      { key: "old", count: old.length, entries: filesOf(old) },
      { key: "id", count: differing.length, entries: counted(differing.map((entry) => `${entry.item.file} (รายงาน ${entry.item.payload.report_id} · เครื่อง ${entry.machine_id})`)) },
      { key: "name", count: sum(plan.names), entries: plan.names.map((entry) => `${entry.file} (ชื่อไฟล์ ${entry.expected} · ในไฟล์ ${entry.names.join(", ")}${entry.notSent > 0 ? ` · ไม่ได้ส่ง ${entry.notSent} แถว` : ""})`) },
      { key: "bad", count: sum(plan.bad), entries: plan.bad.map((entry) => `${entry.file} · ${entry.count} แถว`) },
    ].filter((group) => group.count > 0);
    const conflictLines = tally.conflict.map((entry) => `${entry.item.file} · ${entry.item.payload.name} ${formatDate(entry.item.payload.test_date)} ${entry.item.payload.test_time} · วันผลิตเดิม ${formatDate(entry.stored)} · ใหม่ ${formatDate(entry.item.payload.production_date)}`);
    return { sent: lots.sent, set: set.length, unchanged: tally.unchanged.length, noTest: noTest.length, ambiguous: tally.ambiguous.length, conflicts: tally.conflict.length, problems, warnings, conflictLines };
  }

  /* ---------- ล็อตของผลที่เก็บไว้ ---------- */

  const ddmmyy = (iso) => { const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? "")); return match ? `${match[3]}${match[2]}${match[1].slice(2)}` : ""; };
  const hasDigits = (test) => [test?.lot_mill, test?.lot_strand, test?.lot_specimen].every((value) => Number.isInteger(value) && value >= 1 && value <= 9);
  // ล็อต = ddmmyy-<สูตร>-<โม่>-<เส้น> (ไม่มีหลักจาก ID = ddmmyy-<สูตร>) · ไม่มีวันผลิต = ""
  function formatLot(test, formula = test?.formula) {
    if (!test?.production_date) return "";
    return [ddmmyy(test.production_date), String(formula ?? "").trim()].filter(Boolean).join("-") + (hasDigits(test) ? `-${test.lot_mill}-${test.lot_strand}` : "");
  }
  // ป้ายของครั้งทดสอบแทน "ID <machine_id>": kind = lot (มีล็อตและหลักจาก ID: "051126-B0005-1-1 · ชิ้นที่ 3") · date (มีวันผลิตแต่ ID ในรายงานไม่ใช่ 3 หลัก 1–9: "051126-B0005 · ID 112")
  // · none ("ID 112") · main/sub แยกไว้ให้ตาราง (บรรทัดบน/ล่าง) text = ต่อกันด้วย " · "
  function lotLabel(test, formula = test?.formula) {
    const id = `ID ${test?.machine_id ?? ""}`;
    const lot = formatLot(test, formula);
    if (!lot) return { kind: "none", lot: "", main: id, sub: "", text: id };
    if (hasDigits(test)) { const sub = `ชิ้นที่ ${test.lot_specimen}`; return { kind: "lot", lot, main: lot, sub, text: `${lot} · ${sub}` }; }
    return { kind: "date", lot, main: lot, sub: id, text: `${lot} · ${id}` };
  }
  // ID ในรายงานต่างจาก ID ของไฟล์เครื่อง (ตารางมีเครื่องหมายเล็ก ๆ)
  const idDiffers = (test) => Boolean(test?.lot_report_id) && test.lot_report_id !== test.machine_id;

  /* ---------- ค้นหาล็อต ---------- */
  // ข้อความ ddmmyy-<สูตร>[-<โม่>[-<เส้น>]] เทียบกับสูตรที่มี (สูตรอาจมี "-" เอง: เลือกการอ่านที่สูตรนั้นมีอยู่ ถ้ามีหลายแบบเอาสูตรที่ยาวกว่า)
  // → { ok: true, lot: "051126-B0005-1", formula, date, mill, strand } หรือ { ok: false, error: "format" | "date" | "formula", formula? } (ข้อความไทยที่ lotError)
  function parseLotQuery(text, formulas) {
    const value = String(text ?? "").trim().replace(/[‐‑–—−]/g, "-").replace(/\s+/g, "");
    const head = /^(\d{2})(\d{2})(\d{2})-(.+)$/.exec(value);
    if (!head || value.length > 80) return { ok: false, error: "format" };
    const date = `${2000 + Number(head[3])}-${head[2]}-${head[1]}`;
    if (!validDate(date)) return { ok: false, error: "date" };
    const known = (Array.isArray(formulas) ? formulas : []).map((item) => String(item?.formula ?? item ?? "")).filter(Boolean);
    const rest = head[4];
    const readings = [{ formula: rest, mill: null, strand: null }];
    const one = /^(.+)-([1-9])$/.exec(rest);
    if (one) readings.push({ formula: one[1], mill: Number(one[2]), strand: null });
    const two = /^(.+)-([1-9])-([1-9])$/.exec(rest);
    if (two) readings.push({ formula: two[1], mill: Number(two[2]), strand: Number(two[3]) });
    const found = readings
      .map((reading) => ({ ...reading, formula: known.find((name) => name === reading.formula) ?? known.find((name) => name.toLowerCase() === reading.formula.toLowerCase()) }))
      .filter((reading) => reading.formula)
      .sort((a, b) => b.formula.length - a.formula.length)[0];
    if (!found) return { ok: false, error: "formula", formula: rest.slice(0, 40) };
    const lot = [head[1] + head[2] + head[3], found.formula, found.mill, found.strand].filter((part) => part !== null).join("-");
    return { ok: true, lot, formula: found.formula, date, mill: found.mill, strand: found.strand };
  }
  function lotError(result, partLabel = "") {
    if (result?.error === "date") return "วันผลิตในล็อตไม่ใช่วันที่ที่มีจริง";
    if (result?.error === "formula") return `ไม่พบสูตร “${result.formula}” ในผล${partLabel}`;
    return "อ่านล็อตไม่ได้ ใช้รูปแบบ ddmmyy-สูตร-โม่-เส้น เช่น 051126-B0005-1-1 (โม่และเส้นไม่ต้องใส่ก็ได้)";
  }
  // ล็อตใน URL (route.lot) + สูตรของหน้า → ตัวกรอง { lot, date, mill, strand } หรือ null เมื่อไม่ใช่ล็อตของสูตรนี้ (สูตรของหน้ารู้อยู่แล้ว จึงไม่กำกวม)
  function lotFilter(lot, formula) {
    const value = String(lot ?? "");
    const name = String(formula ?? "");
    const head = /^(\d{2})(\d{2})(\d{2})-/.exec(value);
    if (!head || !name) return null;
    const date = `${2000 + Number(head[3])}-${head[2]}-${head[1]}`;
    const rest = value.slice(7);
    if (!validDate(date) || rest.slice(0, name.length).toLowerCase() !== name.toLowerCase()) return null;
    const tail = /^(?:-([1-9])(?:-([1-9]))?)?$/.exec(rest.slice(name.length));
    return tail ? { lot: value, date, mill: tail[1] ? Number(tail[1]) : null, strand: tail[2] ? Number(tail[2]) : null } : null;
  }
  // ครั้งทดสอบอยู่ในล็อตนี้: วันผลิตเดียวกัน และโม่/เส้นตรงเมื่อระบุ (ครั้งที่ไม่มีหลักจาก ID ไม่ตรงเมื่อระบุโม่)
  const inLot = (test, filter) => Boolean(filter) && test?.production_date === filter.date
    && (filter.mill === null || test.lot_mill === filter.mill) && (filter.strand === null || test.lot_strand === filter.strand);

  function chunk(items, size = UPLOAD_BATCH) {
    const out = [];
    for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
    return out;
  }

  // แบ่งชุดอัปโหลดโดยไม่ผ่ากลุ่ม (สูตร + วันทดสอบ): ฐานข้อมูลคิดแนวโน้มใหม่ต่อคำขอ ถ้าผลของวันเดียวกันไปคนละคำขอ
  // ค่าเฉลี่ยรายวันที่ยังไม่ครบอาจเตือนผิดชั่วคราว · กลุ่มที่ใหญ่กว่า size ถูกแบ่งตามเดิม
  function chunkGroups(items, keyOf, size = UPLOAD_BATCH) {
    const groups = new Map();
    for (const item of items) {
      const key = keyOf(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const out = [];
    let open = [];
    for (const key of [...groups.keys()].sort()) {
      const group = groups.get(key);
      if (open.length && open.length + group.length > size) { out.push(open); open = []; }
      if (group.length > size) out.push(...chunk(group, size));
      else open.push(...group);
    }
    if (open.length) out.push(open);
    return out;
  }

  /* ---------- สถิติ ---------- */

  const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  // ส่วนเบี่ยงเบนมาตรฐานของตัวอย่าง (n−1) เหมือน STDEV ของ Excel · น้อยกว่า 2 ค่า = null
  function sampleSd(values) {
    if (values.length < 2) return null;
    const average = mean(values);
    return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
  }

  // คณิตของช่วง AVG ± 2SD ของชุดค่า (ไม่รู้ว่าค่ามาจากวันไหน): referenceBand ข้างล่างเลือกค่าของช่วงอ้างอิงแล้วเรียกฟังก์ชันนี้
  // ต้องมีอย่างน้อย MIN_BAND_TESTS ค่า และค่าไม่เท่ากันทุกค่า (เทียบตรงทุกหลัก) และ SD > 0 · ทุกค่าที่แสดง (MH−ML, ts2, t90) ติดลบไม่ได้ ขอบล่างจึงไม่ต่ำกว่า 0
  // "ไม่เท่ากันทุกค่า" ไม่ใช้ SD > 0 อย่างเดียว เพราะค่าทศนิยมที่เท่ากันหมด (MH−ML 14.42 ทุกครั้ง) ให้ SD เศษเล็ก ๆ ตามการปัดเศษ (ตรงกับ app_lab_mdr_out_of_range)
  // ไม่มีช่วง (hasBand = false) = isOut เป็น false เสมอ
  function normalBand(values) {
    const average = mean(values);
    const spread = sampleSd(values) ?? 0;
    const enough = values.length >= MIN_BAND_TESTS;
    const hasBand = enough && values.some((value) => value !== values[0]) && spread > 0;
    const low = hasBand ? Math.max(0, average - 2 * spread) : average;
    const high = hasBand ? average + 2 * spread : average;
    return { n: values.length, average, spread, enough, hasBand, low, high, isOut: (value) => hasBand && (value < low || value > high) };
  }

  /* ---------- ช่วงอ้างอิง (Reference range) ---------- */
  // เจ้าของงานยืนยัน 2026-12-07: ช่วงอ้างอิงคิดจากผลของช่วงอ้างอิง (ไม่ใช่ทุกผล ไม่ใช่สเปก) กติกาเดียวกันสี่ที่: กราฟแนวโน้ม · ▲▼ ในตาราง
  //   · คอลัมน์ "นอกช่วงอ้างอิง (30 วัน)" (views.outOfRangeRuns) · app_lab_mdr_out_of_range ใน 20270212010000_lab_mdr_reference_periods.sql (และ Supabase จำลอง)
  // กลุ่ม = สูตร × ชุด × เงื่อนไข (เวลาทดสอบ, อุณหภูมิ) × ค่า · "วัน" = วันทดสอบที่มีค่าของค่านั้นอย่างน้อยหนึ่งค่า
  //   ตั้งเอง (setting ที่ใช้อยู่ของเงื่อนไขนั้น จาก app_lab_mdr_reference) = ค่าของวันทดสอบในช่วง ref_from–ref_to (รวมสองวันนั้น) ใช้กับทุกค่าของเงื่อนไข
  //   อัตโนมัติ = วันทดสอบแรก ๆ ทั้งวัน: วันที่ i (เริ่ม 1) อยู่ในช่วงเมื่อ i ≤ 2 หรือจำนวนค่าของวันก่อนหน้ายังไม่ถึง 10 (= วันแรก ๆ จนครบ 2 วันและ 10 ผล)
  // มีช่วง = ผลช่วงอ้างอิง ≥ MIN_BAND_TESTS และ ≥ MIN_REF_DAYS วัน และค่าไม่เท่ากันทุกค่า และ SD > 0 · ทุกผลของกลุ่ม (รวมวันในช่วงอ้างอิง) เทียบกับช่วงนี้
  // items = [{ date: "YYYY-MM-DD", value }] ของหนึ่งกลุ่ม (ลำดับใดก็ได้ ค่าที่ไม่ใช่ตัวเลข = ไม่นับ) · setting = { ref_from, ref_to } หรือ null
  // คืน normalBand ของผลช่วงอ้างอิง + { hasBand, enough (ผลและวันพอ), centre (ค่าอ้างอิง = AVG ของผลช่วงอ้างอิง, null เมื่อไม่มีผล), days, dates, from, to, manual }
  function referenceBand(items, setting = null) {
    const byDate = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      const value = item?.value;
      if (typeof value !== "number" || !Number.isFinite(value) || !validDate(item.date)) continue;
      if (!byDate.has(item.date)) byDate.set(item.date, []);
      byDate.get(item.date).push(value);
    }
    const all = [...byDate.keys()].sort();
    const manual = Boolean(setting) && validDate(setting.ref_from) && validDate(setting.ref_to);
    let dates;
    if (manual) dates = all.filter((date) => date >= setting.ref_from && date <= setting.ref_to);
    else {
      dates = [];
      let before = 0;
      for (const date of all) {
        if (dates.length >= MIN_REF_DAYS && before >= MIN_BAND_TESTS) break;
        dates.push(date);
        before += byDate.get(date).length;
      }
    }
    const values = dates.flatMap((date) => byDate.get(date));
    const band = normalBand(values);
    const enough = band.enough && dates.length >= MIN_REF_DAYS;
    const hasBand = band.hasBand && enough;
    const low = hasBand ? band.low : band.average;
    const high = hasBand ? band.high : band.average;
    return {
      ...band, enough, hasBand, low, high, centre: band.average, days: dates.length, dates, from: dates[0] ?? null, to: dates.at(-1) ?? null, manual, totalDays: all.length,
      isOut: (value) => hasBand && (value < low || value > high),
    };
  }
  // setting ที่ใช้อยู่ของเงื่อนไข (conditionKey) จากรายการของ app_lab_mdr_reference (active) · ไม่มี = null (อัตโนมัติ)
  const referenceKey = (setting) => conditionKey({ set_minutes: num(setting?.set_minutes), temperature_c: num(setting?.temperature_c) });
  function referenceFor(settings, condition) {
    return (Array.isArray(settings) ? settings : []).find((setting) => setting && referenceKey(setting) === condition && validDate(setting.ref_from) && validDate(setting.ref_to)) ?? null;
  }
  // ช่วงอ้างอิงของค่า key ในเงื่อนไข condition จากผลทุกครั้งของสูตร (tests เรียงอย่างไรก็ได้) · settings = รายการ active ของ app_lab_mdr_reference
  function referenceOf(tests, key, condition, settings = []) {
    const items = (Array.isArray(tests) ? tests : []).filter((test) => conditionKey(test) === condition).map((test) => ({ date: test.test_date, value: metricValue(test, key) }));
    return referenceBand(items, referenceFor(settings, condition));
  }

  const metricValue = (test, key) => {
    // MH−ML ปัดที่ทศนิยม 6 ตำแหน่ง (ค่าในไฟล์มีไม่เกินนี้): 15.65−1.23 กับ 15.66−1.24 ต้องได้ค่าเดียวกันทุกบิต เหมือน (mh − ml)::double precision ใน app_lab_mdr_out_of_range
    if (key === "delta") return Number.isFinite(test.mh) && Number.isFinite(test.ml) ? Math.round((test.mh - test.ml) * 1e6) / 1e6 : null;
    const value = test[key];
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
    // t100_s = 0: เครื่องเขียน T100 เป็น 0:00 ไม่ใช่ค่าที่วัดได้ → ไม่นับใน AVG/SD (ตารางแสดง "0:00" สีเทา · 20270218010000)
    if (key === "t100_s" && Number(value) === 0) return null;
    return Number(value);
  };
  // ครั้งที่เครื่องเขียน T100 เป็น 0:00 (ฐานข้อมูลเก็บ 0 · ก่อน 20270218010000 ไม่มีแถวแบบนี้)
  const machineNoT100 = (test) => test?.t100_s === 0;

  function summarize(tests) {
    const out = {};
    for (const metric of METRICS) {
      const values = tests.map((test) => metricValue(test, metric.key)).filter((value) => value !== null);
      out[metric.key] = { avg: mean(values), sd: sampleSd(values), n: values.length };
    }
    return out;
  }

  /* ---------- เงื่อนไขการทดสอบ (เวลาทดสอบ + อุณหภูมิ) ---------- */
  // ผลต่างเงื่อนไขกันเทียบกันไม่ได้ (เช่น SEP003 วันที่ 12 พ.ย. 30 นาที MH 15.65 / 40 นาที MH 16.65–17.03) จึงเฉลี่ย ทำกราฟแนวโน้ม และช่วงปกติแยกตามเงื่อนไข
  const conditionKey = (test) => `${test.set_minutes ?? "-"}|${test.temperature_c ?? "-"}`;
  function formatCondition(condition) {
    const time = Number.isFinite(condition?.set_minutes) ? `${condition.set_minutes} นาที` : "ไม่ระบุเวลาทดสอบ";
    const heat = Number.isFinite(condition?.temperature_c) ? ` · ${condition.temperature_c} °C` : "";
    return `${time}${heat}`;
  }
  // เงื่อนไขทั้งหมดของผล [{ key, set_minutes, temperature_c, n }] มากครั้งก่อน (เท่ากัน = เวลาทดสอบสั้นก่อน)
  function conditionsOf(tests) {
    const found = new Map();
    for (const test of tests) {
      const key = conditionKey(test);
      if (!found.has(key)) found.set(key, { key, set_minutes: test.set_minutes ?? null, temperature_c: test.temperature_c ?? null, n: 0 });
      found.get(key).n += 1;
    }
    return [...found.values()].sort((a, b) => b.n - a.n || (a.set_minutes ?? 0) - (b.set_minutes ?? 0) || (a.temperature_c ?? 0) - (b.temperature_c ?? 0));
  }

  // ผลจากฟีด → [{ date, tests, groups: [{ key, set_minutes, temperature_c, tests, stats }] }] วันล่าสุดก่อน ในวันเรียงตามเวลา (ลำดับเดียวกับเครื่อง)
  // AVG/SD ต่อ (วัน, เงื่อนไข) ไม่ใช่ต่อวัน กลุ่มในวันเรียงตามครั้งแรกของกลุ่ม
  function groupByDate(tests) {
    const days = new Map();
    for (const test of tests) {
      if (!days.has(test.test_date)) days.set(test.test_date, []);
      days.get(test.test_date).push(test);
    }
    return [...days]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, items]) => {
        const sorted = [...items].sort((a, b) => a.test_time.localeCompare(b.test_time) || a.machine_id.localeCompare(b.machine_id, "en", { numeric: true }));
        const groups = new Map();
        for (const test of sorted) {
          const key = conditionKey(test);
          if (!groups.has(key)) groups.set(key, { key, set_minutes: test.set_minutes ?? null, temperature_c: test.temperature_c ?? null, tests: [] });
          groups.get(key).tests.push(test);
        }
        return { date, tests: sorted, groups: [...groups.values()].map((group) => ({ ...group, stats: summarize(group.tests) })) };
      });
  }
  // มีค่า key ในผลอย่างน้อยหนึ่งครั้ง (คอลัมน์/ปุ่มที่ว่างทั้งหมดไม่แสดง)
  const hasMetric = (days, key) => days.some((day) => day.tests.some((test) => metricValue(test, key) !== null));

  /* ---------- F2: ยางไม่พองตัว ---------- */
  // เครื่องเขียน t50/t90 = เวลาจบการทดสอบ เมื่อแรงบิดแทบไม่ขึ้น (A2401 F2 14 พ.ย.: ML 6092 / MH 6097 t90 29:57) ค่านั้นไม่ใช่ผลวัด
  // ใช้ตอนแสดงผลกับแถวที่เก็บไว้ ไม่แก้ข้อมูลในฐานข้อมูล: t50/t90 = null (แสดง "–" ไม่นับใน AVG/SD กราฟ และช่วงอ้างอิง) ML/MH คงไว้
  function noSwell(test) {
    const { ml, mh } = test;
    const flat = Number.isFinite(ml) && Number.isFinite(mh) && ml > 0 && mh - ml < NO_SWELL_RISE * ml;
    const end = Number.isFinite(test.set_minutes) ? test.set_minutes * 60 - NO_SWELL_END_S : null;
    const atEnd = end !== null && Number.isFinite(test.t90_s) && test.t90_s >= end;
    return flat || atEnd;
  }
  /* ---------- F1: ยางไม่สุก ---------- */
  // MH − ML น้อยกว่า NOT_CURED_RISE dNm (กติกาเดียวกับ F2 ยางไม่พองตัว: ใช้ตอนแสดงผล ไม่แก้ข้อมูล ML/MH คงไว้ t50/t90 = null)
  // MH − ML ปัดที่ทศนิยม 6 ตำแหน่งก่อนเทียบ (เหมือน metricValue · ค่าจากไฟล์มีทศนิยมไม่เกินนั้น) จึงตรงกับ mh − ml < 1 แบบ numeric ในฐานข้อมูล
  //   เช่น 8.001 − 7.001 ได้ 0.9999999999999991 ใน double แต่เป็น 1 พอดี = สุก
  //   (app_lab_mdr_out_of_range · private.lab_mdr_trend_days · app_lab_mdr_cure_times ใน 20270215010000_lab_mdr_f1_mh_after_min.sql)
  function notCured(test) {
    const ml = test?.ml;
    const mh = test?.mh;
    return Number.isFinite(ml) && Number.isFinite(mh) && Math.round((mh - ml) * 1e6) / 1e6 < NOT_CURED_RISE;
  }
  // ผลที่แสดง: F2 ยางไม่พองตัว (no_swell) · F1 ยางไม่สุก (not_cured) = t50/t90/t100 เป็น null (ไม่นับใน AVG/SD กราฟ และช่วงอ้างอิง)
  //   ค่าเดิมของ t90 / t100 อยู่ที่ t90_raw / t100_raw · ชุดที่ไม่มีครั้งไหนเข้ากติกา = อาร์เรย์เดิม (ไม่คัดลอก)
  const notMeasured = (test, flag) => ({ ...test, t50_s: null, t90_s: null, t100_s: null, [flag]: true, t90_raw: test.t90_s, t100_raw: test.t100_s ?? null });
  function applyDisplayRules(tests, partKey) {
    if (partKey === "F2") return tests.map((test) => (noSwell(test) ? notMeasured(test, "no_swell") : test));
    if (partKey === "F1" && tests.some(notCured)) return tests.map((test) => (notCured(test) ? notMeasured(test, "not_cured") : test));
    return tests;
  }

  /* ---------- นาทีที่กราฟนิ่ง และ t90 ต่อเงื่อนไข (รายการสูตร) ---------- */
  // เจ้าของงานยืนยัน 2026-12-07 (ตรวจกับกราฟจริง 382 เส้น: ส่วนใหญ่ขึ้นถึงสูงสุดแล้วค่อย ๆ ลดลง ไม่ได้นิ่งจริง):
  //   นาทีที่กราฟนิ่งของหนึ่งครั้ง = วินาทีแรก นับจากจุด ML ที่แรงบิด ≥ ML + 99% ของ (MH − ML)
  //   ML = แรงบิดต่ำสุดของกราฟ (ครั้งแรกที่พบ) · MH = แรงบิดสูงสุดตั้งแต่จุดนั้น (เหมือน cureFromCurve: ไม่นับยอดตอนปิดแม่พิมพ์ที่วินาที 0)
  //   จุดนั้นอยู่ใน 5 นาทีสุดท้ายของการทดสอบ (เกิน วินาทีสุดท้าย − 300) = ยังไม่นิ่งภายในเวลาทดสอบ ไม่ให้ตัวเลข (flat = false)
  //   กราฟที่ลดลงหลังจุดสูงสุด (reversion) ได้จุดก่อนถึงยอด · MH ไม่สูงกว่า ML หรือกราฟว่าง = ไม่มีค่า (null)
  // กติกาเดียวกันสองที่: ที่นี่ (หน้าเว็บและ Supabase จำลอง) และ private.lab_mdr_plateau_s ใน 20270214010000_lab_mdr_cure_times.sql
  //   ฐานข้อมูลเก็บกราฟเป็น real (float32) แล้วเทียบ 100 × (v − ML) ≥ 99 × (MH − ML) แบบ double precision
  //   ที่นี่ปัดค่าเป็น float32 ก่อน (Math.fround = ค่าที่ฐานข้อมูลเก็บ) แล้วคิดเลข double แบบเดียวกัน ผลจึงตรงกันทุกบิต แม้ค่าที่อยู่บนเส้น 99% พอดี
  const PLATEAU_PERCENT = 99;
  const PLATEAU_HOLD_S = 300;
  function plateauOf(curve) {
    if (!Array.isArray(curve)) return null;
    const values = curve.map((value) => { const stored = typeof value === "number" ? Math.fround(value) : NaN; return Number.isFinite(stored) ? stored : null; });
    let low = -1;
    for (let index = 0; index < values.length; index += 1) if (values[index] !== null && (low < 0 || values[index] < values[low])) low = index;
    if (low < 0) return null;
    let high = values[low];
    for (let index = low; index < values.length; index += 1) if (values[index] !== null && values[index] > high) high = values[index];
    if (!(high > values[low])) return null;
    const need = PLATEAU_PERCENT * (high - values[low]);
    for (let index = low; index < values.length; index += 1) {
      if (values[index] !== null && 100 * (values[index] - values[low]) >= need) return { second: index, flat: index <= curve.length - 1 - PLATEAU_HOLD_S };
    }
    return null;
  }

  // สรุปต่อ สูตร × เงื่อนไข (เวลาทดสอบ, อุณหภูมิ) ของหนึ่งชุดทดสอบ = คำตอบของ app_lab_mdr_cure_times (Supabase จำลองเรียกฟังก์ชันนี้)
  // rows = แถวดิบของชุดนั้น { formula, set_minutes, temperature_c, test_date, ml, mh, t90_s, curve }
  //   F2 ยางไม่พองตัว (noSwell) = ไม่นับทั้ง t90 และกราฟนิ่ง (no_swell) · F1 ยางไม่สุก (notCured) = เช่นเดียวกัน (not_cured) · t90 ว่าง = ไม่นับ t90 · ไม่มีกราฟ = no_curve
  //   t90_avg / plateau_avg = ค่าเฉลี่ยปัดเป็นวินาทีเต็ม · plateau_* นับเฉพาะครั้งที่นิ่ง (flat) · not_flat = ครั้งที่ยังไม่นิ่งภายในเวลาทดสอบ
  // เรียงตามสูตร แล้วเงื่อนไขที่ทดสอบล่าสุดก่อน (วันเดียวกัน = ผลมากกว่าก่อน แล้วเวลาทดสอบสั้นก่อน)
  const cureOrder = (a, b) => (a.formula < b.formula ? -1 : a.formula > b.formula ? 1 : 0)
    || (a.last_date < b.last_date ? 1 : a.last_date > b.last_date ? -1 : 0) || b.tests - a.tests
    || (a.set_minutes ?? Infinity) - (b.set_minutes ?? Infinity) || (a.temperature_c ?? Infinity) - (b.temperature_c ?? Infinity);
  function cureTimes(rows, partKey) {
    const groups = new Map();
    const stat = (values) => ({ n: values.length, avg: values.length ? Math.round(mean(values)) : null, max: values.length ? Math.max(...values) : null });
    for (const row of Array.isArray(rows) ? rows : []) {
      const test = { set_minutes: num(row.set_minutes), temperature_c: num(row.temperature_c), ml: num(row.ml), mh: num(row.mh), t90_s: num(row.t90_s) };
      const key = `${row.formula}|${conditionKey(test)}`;
      if (!groups.has(key)) groups.set(key, { formula: String(row.formula), set_minutes: test.set_minutes, temperature_c: test.temperature_c, tests: 0, last_date: "", t90: [], flat: [], not_flat: 0, no_swell: 0, not_cured: 0, no_curve: 0 });
      const group = groups.get(key);
      group.tests += 1;
      if (String(row.test_date) > group.last_date) group.last_date = String(row.test_date);
      if (partKey === "F2" && noSwell(test)) { group.no_swell += 1; continue; }
      if (partKey === "F1" && notCured(test)) { group.not_cured += 1; continue; }
      if (test.t90_s !== null) group.t90.push(test.t90_s);
      if (!Array.isArray(row.curve)) { group.no_curve += 1; continue; }
      const plateau = plateauOf(row.curve);
      if (plateau?.flat) group.flat.push(plateau.second);
      else if (plateau) group.not_flat += 1;
    }
    return [...groups.values()].map((group) => {
      const t90 = stat(group.t90);
      const flat = stat(group.flat);
      return {
        formula: group.formula, set_minutes: group.set_minutes, temperature_c: group.temperature_c, tests: group.tests, last_date: group.last_date,
        t90_n: t90.n, t90_avg: t90.avg, t90_max: t90.max, plateau_n: flat.n, plateau_avg: flat.avg, plateau_max: flat.max,
        not_flat: group.not_flat, no_swell: group.no_swell, not_cured: group.not_cured, no_curve: group.no_curve,
      };
    }).sort(cureOrder);
  }

  // เวลาทดสอบแนะนำของหนึ่งแถวของ cureTimes (สูตร × เงื่อนไข) — คำแนะนำเท่านั้น ไม่เปลี่ยนค่าที่เครื่องหรือข้อมูล (เจ้าของงานยืนยัน 2026-12-07)
  // ตรวจตามลำดับ: ไม่ทราบเวลาทดสอบที่ตั้ง → มีครั้งที่ยังไม่นิ่ง (ยังไม่ควรลด ไม่ให้ตัวเลขไม่ว่ามีกี่ครั้ง) → ยางไม่พองตัว / ยางไม่สุกทุกครั้ง → ผลที่กราฟนิ่งน้อยกว่า 10 ครั้ง
  //   แล้ว วินาที = มากกว่าระหว่าง t90 สูงสุด × 2 (ไม่มี t90 = 0) กับ นาทีที่กราฟนิ่งช้าสุด + 300 วินาที → นาที = ปัดขึ้นทีละ 5 นาที ไม่ต่ำกว่า 10
  //   นาทีนั้นไม่สั้นกว่าเวลาที่ตั้ง = คงเดิม (ไม่แนะนำให้ยาวขึ้น) · สั้นกว่า = shorten
  // คืน { kind: "none" | "not_flat" | "keep" | "shorten", minutes (เฉพาะ shorten), set_minutes, t90_s, plateau_s (สองค่าที่เทียบ · null เมื่อไม่ได้คิด), measured, not_flat, cause, reason }
  //   cause ของ "none": no_set = ไม่ทราบเวลาที่ตั้ง · no_swell = ยางไม่พองตัวทุกครั้ง · not_cured = ยางไม่สุกทุกครั้ง (แถวจากฐานข้อมูลเก่าไม่มี not_cured = 0) · few = ผลที่กราฟนิ่งน้อยกว่าเกณฑ์ ("" เมื่อไม่ใช่ none)
  const REC_T90_MULTIPLIER = 2;
  const REC_MARGIN_S = 300;
  const REC_STEP_MIN = 5;
  const REC_FLOOR_MIN = 10;
  const REC_MIN_TESTS = 10;
  function recommendedTestTime(row) {
    const set = num(row?.set_minutes);
    const count = (key) => { const value = num(row?.[key]); return value !== null && value > 0 ? value : 0; };
    const measured = count("plateau_n");
    const notFlat = count("not_flat");
    const noCurve = count("no_curve");
    const base = { kind: "none", minutes: null, set_minutes: set, t90_s: null, plateau_s: null, measured, not_flat: notFlat, cause: "", reason: "" };
    if (set === null || !(set > 0)) return { ...base, cause: "no_set", reason: "ไม่ทราบเวลาทดสอบที่ตั้ง" };
    if (notFlat > 0) return { ...base, kind: "not_flat" };
    if (count("tests") > 0 && count("no_swell") === count("tests")) return { ...base, cause: "no_swell", reason: "ยางไม่พองตัวทุกครั้ง" };
    if (count("tests") > 0 && count("not_cured") === count("tests")) return { ...base, cause: "not_cured", reason: "ยางไม่สุกทุกครั้ง" };
    const plateauMax = num(row?.plateau_max);
    if (measured < REC_MIN_TESTS || plateauMax === null) {
      const reason = noCurve > 0
        ? `มีผลที่กราฟนิ่ง ${measured} ครั้ง ยังไม่มีไฟล์กราฟ ${noCurve} ครั้ง ต้องมีอย่างน้อย ${REC_MIN_TESTS} ครั้ง`
        : `มีผลที่กราฟนิ่ง ${measured} ครั้ง ต้องมีอย่างน้อย ${REC_MIN_TESTS} ครั้ง`;
      return { ...base, cause: "few", reason };
    }
    const t90Max = num(row?.t90_max);
    const t90 = count("t90_n") > 0 && t90Max !== null ? REC_T90_MULTIPLIER * t90Max : 0;
    const plateau = plateauMax + REC_MARGIN_S;
    const step = REC_STEP_MIN * 60;
    const minutes = Math.max(REC_FLOOR_MIN, Math.ceil(Math.max(t90, plateau) / step) * REC_STEP_MIN);
    const figures = { ...base, t90_s: t90, plateau_s: plateau };
    return minutes >= set ? { ...figures, kind: "keep" } : { ...figures, kind: "shorten", minutes };
  }

  // ฟีดจากฐานข้อมูล → ตัวเลขเป็น number (numeric ของ Postgres อาจมาเป็นข้อความ)
  // formula = สูตรของฟีด (ฟีดไม่ส่งชื่อสูตรต่อครั้ง) ใช้ประกอบล็อต · production_date / lot_* : feed รุ่นเก่า (ก่อน 20270205010000) ไม่มีคีย์เหล่านี้ = ไม่มีล็อต (null)
  function normalizeTests(rows, formula = "") {
    // start_torque: feed รุ่นเก่า (ก่อน 20270122010000) ไม่มีคีย์นี้ = ไม่มีค่า · t100_s เช่นกัน (ก่อน 20270217010000)
    const numeric = ["temperature_c", "set_minutes", "ml", "mh", "ts1_s", "ts2_s", "t50_s", "t90_s", "t100_s", "vc1", "vc2", "start_torque"];
    const digit = (value) => { const parsed = num(value); return Number.isInteger(parsed) && parsed >= 1 && parsed <= 9 ? parsed : null; };
    return (Array.isArray(rows) ? rows : []).map((row) => {
      const test = { ...row, machine_id: String(row.machine_id ?? ""), test_date: String(row.test_date ?? ""), test_time: String(row.test_time ?? "").slice(0, 5) };
      for (const key of numeric) test[key] = num(row[key]);
      const produced = String(row.production_date ?? "").slice(0, 10);
      test.production_date = validDate(produced) ? produced : null;
      test.lot_mill = digit(row.lot_mill);
      test.lot_strand = digit(row.lot_strand);
      test.lot_specimen = digit(row.lot_specimen);
      test.lot_report_id = row.lot_report_id === null || row.lot_report_id === undefined || String(row.lot_report_id) === "" ? null : String(row.lot_report_id);
      test.formula = String(formula ?? "");
      return test;
    });
  }

  /* ---------- สัญญาณแนวโน้ม (SPC run rules) ---------- */
  // กติกาเดียวกันสามที่: ที่นี่ (หน้าเว็บและ Supabase จำลอง) · SQL ใน 20270211010000_lab_mdr_trend_alerts.sql (private.lab_mdr_trend_days / lab_mdr_trend_signals)
  // เจ้าของงานยืนยัน 2026-12-04: หนึ่งจุด = ค่าเฉลี่ยของหนึ่งวันทดสอบ ต่อ สูตร × ชุดทดสอบ × เงื่อนไข (เวลาทดสอบ, อุณหภูมิ) × ค่า (ML, MH, ts2, t90)
  //   ค่าต่อครั้งเหมือน app_lab_mdr_out_of_range: ค่าที่ไม่มี = ไม่นับ · F2 ยางไม่พองตัว / F1 ยางไม่สุก = ไม่นับ t90 · วันที่ไม่มีค่าของค่านั้น = ไม่มีจุด
  //   ตัดสินที่จุดล่าสุดเท่านั้น (เตือนเรื่องตอนนี้ ไม่ใช่ช่วงในอดีต) · ต้องมีจุดอ้างอิงอย่างน้อย 6 วันก่อนช่วงที่ตรวจ
  //   shift = 7 จุดล่าสุดอยู่เหนือ (หรือใต้) ค่าเฉลี่ยของจุดก่อนหน้าทั้งหมด (เท่ากับค่าเฉลี่ย = ไม่นับ) · ต้องมี ≥ 13 จุด
  //   trend = 5 จุดล่าสุดสูงขึ้น (หรือต่ำลง) ทุกจุด · ต้องมี ≥ 11 จุด
  //   edge = 2 ใน 3 จุดล่าสุดเกิน AVG + 2SD (หรือต่ำกว่า AVG − 2SD) ของจุดก่อนหน้าทั้งหมด (SD ของตัวอย่าง n−1 ต้อง > 0) · ต้องมี ≥ 9 จุด
  // ตัวเลขตรงทุกหลักทั้งสองฝั่ง: ค่าต่อครั้งปัดเป็นหน่วยล้านส่วน (×1,000,000 ปัดครึ่งขึ้น) ค่าเฉลี่ยรายวันปัดแบบเดียวกันเป็นจำนวนเต็ม (BigInt)
  //   แล้วเทียบด้วยจำนวนเต็มล้วน (ไม่หาร ไม่ถอดราก) — ฐานข้อมูลใช้ numeric ซึ่งตรงทุกหลักเหมือนกัน ผลจึงไม่ต่างกันที่ค่าบนเส้นพอดี
  const TREND_METRICS = Object.freeze(["ml", "mh", "ts2_s", "t90_s"]);
  const TREND_RULES = Object.freeze(["shift", "trend", "edge"]);
  const TREND_REF_DAYS = 6;
  const TREND_RUN = Object.freeze({ shift: 7, trend: 5, edge: 3 });
  const TREND_MIN_DAYS = TREND_REF_DAYS + TREND_RUN.edge; // ค่าที่มีจุดถึงเท่านี้ = ตรวจได้อย่างน้อยหนึ่งกติกา ("ข้อมูลพอ")
  const TREND_QUIET_MS = 12 * 3600 * 1000; // กุญแจที่หายไปไม่ถึง 12 ชม. แล้วกลับมา = เปิดแถวเดิมเงียบ ๆ (LAB อัปโหลดวันเดียวกันหลายไฟล์)
  const TREND_METRIC_LABELS = Object.freeze({ ml: "ML", mh: "MH", ts2_s: "ts2", t90_s: "t90" });

  // ค่าของหนึ่งครั้งสำหรับสัญญาณแนวโน้ม (null = ไม่นับ) · partKey = F1/F2
  function trendValue(test, metric, partKey) {
    if (metric === "t90_s" && ((partKey === "F2" && noSwell(test)) || (partKey === "F1" && notCured(test)))) return null;
    const value = test?.[metric];
    return value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  }
  // ค่า (ไม่ติดลบ) → จำนวนเต็มหน่วยล้านส่วน (round ของ numeric ใน SQL = ครึ่งปัดออกจากศูนย์ ซึ่งเท่ากับปัดครึ่งขึ้นเมื่อไม่ติดลบ)
  const trendMicro = (value) => BigInt(Math.round(value * 1e6));

  // ผลทดสอบ (normalizeTests) → [{ key, set_minutes, temperature_c, metric, points: [{ date, k }] }] จุดเรียงตามวัน · k = ค่าเฉลี่ยของวันเป็นหน่วยล้านส่วน (BigInt)
  // ค่าเฉลี่ยของวัน = floor((2·ผลรวม + n) / 2n) = ผลรวม/n ปัดครึ่งขึ้น (div ของ numeric ใน SQL) · กลุ่มเรียงตาม เวลาทดสอบ อุณหภูมิ ค่า
  function trendDays(tests, partKey) {
    const groups = new Map();
    for (const test of Array.isArray(tests) ? tests : []) {
      for (const metric of TREND_METRICS) {
        const value = trendValue(test, metric, partKey);
        if (value === null || value < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(test.test_date ?? ""))) continue;
        const key = `${conditionKey(test)}|${metric}`;
        if (!groups.has(key)) groups.set(key, { key, set_minutes: test.set_minutes ?? null, temperature_c: test.temperature_c ?? null, metric, days: new Map() });
        const days = groups.get(key).days;
        const day = days.get(test.test_date) ?? { sum: 0n, n: 0n };
        day.sum += trendMicro(value);
        day.n += 1n;
        days.set(test.test_date, day);
      }
    }
    return [...groups.values()]
      .sort((a, b) => (a.set_minutes ?? 0) - (b.set_minutes ?? 0) || (a.temperature_c ?? 0) - (b.temperature_c ?? 0) || TREND_METRICS.indexOf(a.metric) - TREND_METRICS.indexOf(b.metric))
      .map(({ days, ...group }) => ({
        ...group,
        points: [...days].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([date, day]) => ({ date, k: (2n * day.sum + day.n) / (2n * day.n) })),
      }));
  }

  // ค่าอ้างอิงสำหรับแสดง (ไม่ใช้ตัดสิน): ค่าเฉลี่ยและ SD ของจุดอ้างอิงในหน่วยของค่า ปัดทศนิยม 6 ตำแหน่ง (SD = null เมื่อมีจุดเดียว)
  function trendReference(ks) {
    const r = BigInt(ks.length);
    const sum = ks.reduce((total, k) => total + k, 0n);
    const squares = ks.reduce((total, k) => total + k * k, 0n);
    const mean = Math.round(Number(sum) / ks.length) / 1e6;
    const spread = ks.length > 1 ? Math.round(Math.sqrt(Math.max(0, Number(r * squares - sum * sum)) / (ks.length * (ks.length - 1)))) / 1e6 : null;
    return { mean, sd: spread, days: ks.length };
  }

  // จุดของหนึ่งกลุ่ม (เรียงตามวัน) → สัญญาณ ณ จุดล่าสุด [{ rule, direction: up|down, first_date, last_date, points, ref_mean, ref_sd, ref_days }] ลำดับ shift trend edge
  // first_date = วันของจุดแรกของช่วง (จุดแรกของ 7 / 5 / 3) · points = จำนวนจุดของช่วง
  function trendSignals(points) {
    const ks = (Array.isArray(points) ? points : []).map((point) => point.k);
    const dates = (Array.isArray(points) ? points : []).map((point) => point.date);
    const n = ks.length;
    const out = [];
    const signal = (rule, direction, run, refCount) => {
      const ref = trendReference(ks.slice(0, refCount));
      out.push({ rule, direction, first_date: dates[n - run], last_date: dates[n - 1], points: run, ref_mean: ref.mean, ref_sd: ref.sd, ref_days: ref.days });
    };
    if (n >= TREND_REF_DAYS + TREND_RUN.shift) {
      const r = n - TREND_RUN.shift;
      const sum = ks.slice(0, r).reduce((total, k) => total + k, 0n);
      const run = ks.slice(r);
      // k > ค่าเฉลี่ย ⟺ k·r > ผลรวม (จำนวนเต็มล้วน) · เท่ากับค่าเฉลี่ย = ไม่ใช่ทั้งสูงและต่ำ
      if (run.every((k) => k * BigInt(r) > sum)) signal("shift", "up", TREND_RUN.shift, r);
      else if (run.every((k) => k * BigInt(r) < sum)) signal("shift", "down", TREND_RUN.shift, r);
    }
    if (n >= TREND_REF_DAYS + TREND_RUN.trend) {
      const run = ks.slice(n - TREND_RUN.trend);
      if (run.every((k, index) => index === 0 || k > run[index - 1])) signal("trend", "up", TREND_RUN.trend, n - TREND_RUN.trend);
      else if (run.every((k, index) => index === 0 || k < run[index - 1])) signal("trend", "down", TREND_RUN.trend, n - TREND_RUN.trend);
    }
    if (n >= TREND_REF_DAYS + TREND_RUN.edge) {
      const r = BigInt(n - TREND_RUN.edge);
      const ref = ks.slice(0, n - TREND_RUN.edge);
      const sum = ref.reduce((total, k) => total + k, 0n);
      const spread = r * ref.reduce((total, k) => total + k * k, 0n) - sum * sum; // = r(r−1)·SD² · > 0 ⟺ SD > 0
      if (spread > 0n) {
        // k − AVG > 2SD ⟺ d > 0 และ d²(r−1) > 4r(rΣk² − (Σk)²) โดย d = r·k − Σk (จำนวนเต็มล้วน)
        const beyond = (k) => { const d = r * k - sum; return d * d * (r - 1n) > 4n * r * spread ? (d > 0n ? 1 : -1) : 0; };
        const marks = ks.slice(n - TREND_RUN.edge).map(beyond);
        if (marks.filter((mark) => mark === 1).length >= 2) signal("edge", "up", TREND_RUN.edge, n - TREND_RUN.edge);
        else if (marks.filter((mark) => mark === -1).length >= 2) signal("edge", "down", TREND_RUN.edge, n - TREND_RUN.edge);
      }
    }
    return out;
  }

  // ผลของหนึ่งสูตร (ชุดเดียว) → { days: จำนวนจุดมากที่สุดของกลุ่มใด ๆ, enough: days ≥ TREND_MIN_DAYS, signals: [{ set_minutes, temperature_c, metric, ...สัญญาณ }] }
  function trendEvaluate(tests, partKey) {
    const groups = trendDays(tests, partKey);
    const signals = groups.flatMap((group) => trendSignals(group.points).map((item) => ({ set_minutes: group.set_minutes, temperature_c: group.temperature_c, metric: group.metric, ...item })));
    const days = groups.reduce((best, group) => Math.max(best, group.points.length), 0);
    return { days, enough: days >= TREND_MIN_DAYS, signals, groups };
  }

  // วงจรของแถวสัญญาณ (เหมือน private.lab_mdr_trend_refresh ทุกข้อ) ใช้กับ Supabase จำลองและเทสต์ · rows = แถวของทุกสูตร (ถูกแก้ในที่)
  // ยังเป็นอยู่ทางเดิม = ขยายช่วง (last_date, points, ค่าอ้างอิง) · กลับทิศ = ปิดแถวเดิม เปิดแถวใหม่ · หายไป = ปิด (active false, resolved_at)
  // แถวที่ปิดไม่ถึง 12 ชม. ทางเดียวกัน = เปิดแถวเดิมเงียบ ๆ (คงการรับทราบ ไม่แจ้งซ้ำ) · คืน แถวที่เปิดใหม่ (ผู้เรียกแจ้งเตือนเฉพาะแถวเหล่านี้)
  function trendApply(rows, { formula, part, evaluation, now = Date.now(), nextId }) {
    const sameKey = (row, signal) => row.formula === formula && row.part === part && Number(row.set_minutes) === Number(signal.set_minutes)
      && Number(row.temperature_c) === Number(signal.temperature_c) && row.metric === signal.metric && row.rule === signal.rule;
    const iso = new Date(now).toISOString();
    const opened = [];
    const seen = new Set();
    const dates = new Map(evaluation.groups.map((group) => [`${group.set_minutes}|${group.temperature_c}|${group.metric}`, group.points.map((point) => point.date)]));
    const countIn = (signal, from) => (dates.get(`${signal.set_minutes}|${signal.temperature_c}|${signal.metric}`) ?? []).filter((date) => date >= from && date <= signal.last_date).length;
    const refresh = (row, signal, first) => Object.assign(row, {
      first_date: first, last_date: signal.last_date, points: countIn(signal, first), ref_mean: signal.ref_mean, ref_sd: signal.ref_sd, ref_days: signal.ref_days, updated_at: iso,
    });
    for (const signal of evaluation.signals) {
      const active = rows.find((row) => row.active && sameKey(row, signal));
      if (active && active.direction === signal.direction) {
        refresh(active, signal, active.first_date < signal.first_date ? active.first_date : signal.first_date);
        seen.add(active);
        continue;
      }
      if (active) Object.assign(active, { active: false, resolved_at: iso, updated_at: iso });
      const quiet = rows.filter((row) => !row.active && sameKey(row, signal) && row.direction === signal.direction && row.resolved_at && now - Date.parse(row.resolved_at) < TREND_QUIET_MS)
        .sort((a, b) => Date.parse(b.resolved_at) - Date.parse(a.resolved_at) || b.id - a.id)[0];
      if (quiet) {
        Object.assign(quiet, { active: true, resolved_at: null });
        refresh(quiet, signal, quiet.first_date < signal.first_date ? quiet.first_date : signal.first_date);
        seen.add(quiet);
        continue;
      }
      const row = {
        id: nextId(), formula, part, set_minutes: signal.set_minutes, temperature_c: signal.temperature_c, metric: signal.metric, rule: signal.rule, direction: signal.direction,
        first_date: signal.first_date, last_date: signal.last_date, points: signal.points, ref_mean: signal.ref_mean, ref_sd: signal.ref_sd, ref_days: signal.ref_days,
        active: true, detected_at: iso, resolved_at: null, notified_at: null, acknowledged_by: null, acknowledged_by_name: null, acknowledged_at: null, ack_note: null, updated_at: iso,
      };
      rows.push(row);
      seen.add(row);
      opened.push(row);
    }
    for (const row of rows) {
      if (row.active && row.formula === formula && row.part === part && !seen.has(row)) Object.assign(row, { active: false, resolved_at: iso, updated_at: iso });
    }
    return opened;
  }

  // ข้อความของหนึ่งสัญญาณ (ตรงกับข้อความแจ้งเตือนที่ private.lab_mdr_trend_message ประกอบ) · alert = { metric, rule, direction, points }
  function trendAlertText(alert) {
    const label = TREND_METRIC_LABELS[alert?.metric] ?? String(alert?.metric ?? "");
    const up = alert?.direction === "up";
    if (alert?.rule === "shift") return `${label} ${up ? "สูงกว่า" : "ต่ำกว่า"}ค่าอ้างอิง ${alert.points} วันทดสอบติดกัน`;
    if (alert?.rule === "trend") return `${label} ${up ? "สูงขึ้น" : "ต่ำลง"}ต่อเนื่อง ${alert.points} วันทดสอบ`;
    return `${label} ${up ? "เกินขอบบน" : "ต่ำกว่าขอบล่าง"} 2 ใน 3 วันทดสอบล่าสุด`;
  }
  // ช่วงวันแบบสั้น: 12–28 พ.ย. 2569 · 28 ต.ค.–3 พ.ย. 2569 · 28 ธ.ค. 2568–3 ม.ค. 2569 · วันเดียว = 12 พ.ย. 2569
  function formatDateRange(from, to) {
    const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(from ?? ""));
    const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(to ?? ""));
    if (!a || !b) return formatDate(from || to);
    if (from === to) return formatDate(from);
    const year = (match) => Number(match[1]) + 543;
    const month = (match) => THAI_MONTHS[Number(match[2]) - 1];
    if (a[1] !== b[1]) return `${formatDate(from)}–${formatDate(to)}`;
    if (a[2] !== b[2]) return `${Number(a[3])} ${month(a)}–${Number(b[3])} ${month(b)} ${year(b)}`;
    return `${Number(a[3])}–${Number(b[3])} ${month(b)} ${year(b)}`;
  }

  /* ---------- รูปแบบตัวเลข ---------- */

  function formatClock(seconds) {
    if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "–";
    const rounded = Math.round(seconds);
    return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
  }
  // F1 (dNm) 2 ตำแหน่งเหมือนหน้าจอเครื่อง · F2 ค่าเป็นหลักพัน ไม่มีทศนิยม
  function formatTorque(value, partKey, extra = 0) {
    if (value === null || value === undefined || !Number.isFinite(value)) return "–";
    const digits = (partKey === "F2" ? 0 : 2) + extra;
    return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  // ค่าที่ fine (แรงบิดเริ่มต้น): F2 เพิ่มทศนิยมหนึ่งตำแหน่งให้เท่ากราฟ (F1 2 ตำแหน่งอยู่แล้ว)
  const extraDigits = (metric, partKey) => (metric.fine && partKey === "F2" ? 1 : 0);
  function formatMetric(metric, value, partKey) {
    return metric.kind === "time" ? formatClock(value) : formatTorque(value, partKey, extraDigits(metric, partKey));
  }
  // SD ของเวลาเป็นวินาที (ทศนิยม 1 ตำแหน่ง) เพราะ m:ss ปัดจนเห็นแต่ 0:00–0:05
  function formatSd(metric, value, partKey) {
    if (value === null || value === undefined || !Number.isFinite(value)) return "–";
    return metric.kind === "time" ? `${value.toFixed(1)} วิ` : formatTorque(value, partKey, 1 + extraDigits(metric, partKey));
  }
  // แรงบิดเริ่มต้นของกราฟ (ป้ายตอนชี้เส้น): รูปแบบเดียวกับคอลัมน์ในตาราง = F1 2 ตำแหน่ง · F2 1 ตำแหน่งมีจุลภาคหลักพัน
  const formatStartTorque = (value, partKey) => formatMetric(METRICS[0], value, partKey);

  const THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  // วันที่ไทยแบบย่อ (พ.ศ.) เหมือนหน้าอื่นของ LAB: 2026-11-02 → 2 พ.ย. 2569
  function formatDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
    if (!match) return String(iso ?? "");
    return `${Number(match[3])} ${THAI_MONTHS[Number(match[2]) - 1]} ${Number(match[1]) + 543}`;
  }

  /* ---------- URL ---------- */

  // #/lab?module=mdr&part=F1&formula=A2004&date=2026-11-02&lot=051126-A2004-1 — part ไม่ระบุ = F1 · lot ใช้ได้เมื่อมีสูตร (หน้าสูตรแสดงเฉพาะครั้งของล็อตนั้น)
  function readRoute(params) {
    const part = findPart(params?.get?.("part"))?.key ?? "F1";
    const formula = String(params?.get?.("formula") ?? "").trim();
    const date = String(params?.get?.("date") ?? "").trim();
    const lot = String(params?.get?.("lot") ?? "").trim();
    const formulaOk = /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}$/.test(formula);
    return {
      part,
      formula: formulaOk ? formula : "",
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "",
      lot: formulaOk && /^\d{6}-[A-Za-z0-9][A-Za-z0-9._-]{0,42}$/.test(lot) ? lot : "",
    };
  }
  function routeUrl({ part = "F1", formula = "", date = "", lot = "" } = {}) {
    const query = new URLSearchParams({ module: "mdr", part });
    if (formula) query.set("formula", formula);
    if (formula && date) query.set("date", date);
    if (formula && lot) query.set("lot", lot);
    return `#/lab?${query.toString()}`;
  }

  const api = {
    MAX_FILE_BYTES, MAX_POINTS, UPLOAD_BATCH, CURVE_BATCH, CURVE_BATCH_POINTS, CURVE_OUTCOMES, CURVE_SLACK_S, NO_SWELL_RISE, NO_SWELL_END_S, NOT_CURED_RISE, MIN_BAND_TESTS, PARTS, METRICS, SKIP, findPart,
    parseClock, splitName, readName, cureFromCurve, headerTimes, headerT100IsZero, parseIni, testKey, classifyFiles, groupSkipped, chunk, chunkGroups, SHORT_FORMULA_CHARS, shortFormulaWarnings,
    looksLikeCurveFile, parseCurveFile, curveDate, curvePayload, chunkCurves, newCurveTally, tallyCurveOutcomes,
    mean, sampleSd, normalBand, MIN_REF_DAYS, referenceBand, referenceKey, referenceFor, referenceOf, metricValue, machineNoT100, summarize, groupByDate, hasMetric, normalizeTests, noSwell, notCured, applyDisplayRules,
    TREND_METRICS, TREND_RULES, TREND_REF_DAYS, TREND_RUN, TREND_MIN_DAYS, TREND_QUIET_MS, TREND_METRIC_LABELS, trendValue, trendDays, trendSignals, trendEvaluate, trendApply, trendAlertText, formatDateRange,
    conditionKey, conditionsOf, formatCondition, PLATEAU_PERCENT, PLATEAU_HOLD_S, plateauOf, cureOrder, cureTimes,
    REC_T90_MULTIPLIER, REC_MARGIN_S, REC_STEP_MIN, REC_FLOOR_MIN, REC_MIN_TESTS, recommendedTestTime,
    formatClock, formatTorque, formatMetric, formatSd, formatStartTorque, formatDate, readRoute, routeUrl,
    REPORT_MAX_BYTES, REPORT_MAX_ROWS, LOT_BATCH, LOT_OLD_DAYS, LOT_OUTCOMES, fileKind, parseReportFileName, reportColumns, reportDate, reportTime, parseReportRows, readReportFile, classifyReportFiles,
    compareNames, planLots, lotPayload, newLotTally, tallyLotOutcomes, lotReport, ddmmyy, formatLot, lotLabel, idDiffers, parseLotQuery, lotError, lotFilter, inLot,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MNP_LAB_MDR = api;
})(typeof window !== "undefined" ? window : globalThis);
