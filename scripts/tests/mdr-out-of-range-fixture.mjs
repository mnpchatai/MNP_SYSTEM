// ข้อมูลชุดเดียวกับ supabase/tests/database/lab_mdr_out_of_range.test.sql (แก้ที่หนึ่ง ต้องแก้อีกที่ให้ตรงกัน)
// ใช้พิสูจน์ว่า app_lab_mdr_out_of_range (SQL), ตัวจำลองของ harness และกติกาของหน้าเว็บ (views.outOfRangeRuns) ได้จำนวนเท่ากัน
// ช่วงอ้างอิง (20270212010000): อัตโนมัติ = วันทดสอบแรก ๆ จนครบ 2 วันและ 10 ผล · ตั้งเอง = OOR_REFERENCES (active เท่านั้นที่ใช้)
const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const curve = Array.from({ length: 10 }, () => 1);
const day = (g) => addDays("2026-11-01", g);

// g = วันที่ (2026-11-01 + g) · k = ครั้งที่ในวันเดียวกัน (เวลาและเครื่องต่างกัน)
function row(name, g, fields, k = 0) {
  const part = name.slice(-2);
  return {
    name, formula: name.slice(0, -2), part, machine_id: k ? `${g}k${k}` : String(g), test_date: day(g), test_time: `08:${String(k).padStart(2, "0")}`,
    temperature_c: 155, set_minutes: part === "F1" ? 5 : 30, ml: 1, mh: 6, ts1_s: null, ts2_s: null, t50_s: null, t90_s: null,
    vc1: null, vc2: null, result: null, curve: part === "F1" ? curve : null, ...fields,
  };
}
// MH 6 / 6.2 สลับกัน (MH−ML 5 / 5.2): ช่วงอ้างอิงที่มี SD > 0
const alt = (g, low, high) => (g % 2 ? low : high);

export const OOR_ROWS = [
  // ช่วงอ้างอิงอัตโนมัติ = วันที่ 1–10 (5.0 / 5.2) · วันที่ 12 (9) นอกช่วง
  ...range(1, 12).map((g) => row("OORA1F1", g, { mh: g === 12 ? 10 : alt(g, 6, 6.2) })),
  // 30 วันล่าสุด = วันที่ 2–31 (วันที่ 1 ที่นอกช่วงอยู่นอก 30 วัน)
  ...range(1, 31).map((g) => row("OORA2F1", g, { test_date: addDays("2026-10-01", g - 1), mh: g === 1 || g === 31 ? 10 : 6 })),
  ...range(1, 9).map((g) => row("OORA3F1", g, { mh: 5 + g })),
  ...range(1, 10).map((g) => row("OORA4F1", g, {})),
  ...range(1, 10).map((g) => row("OORA5F1", g, { mh: g === 10 ? 7 : 6 })),
  ...range(1, 10).map((g) => row("OORA5F1", g, { machine_id: `H${g}`, temperature_c: 165, mh: g === 10 ? 9.5 : 9 })),
  ...range(1, 10).map((g) => row("OORA6F1", g, { mh: g === 1 ? 10 : 6, ts2_s: g === 2 ? 80 : 50, t90_s: g === 1 ? 200 : 100 })),
  ...range(1, 12).map((g) => row("OORA7F1", g, { ml: 1.23, mh: 15.65 })),
  // ค่าแบบเดียวกับ SQL (1 + g / 100.0 เป็น numeric ตรงทุกหลัก): ข้อความทศนิยมแล้วแปลงเป็น Number เหมือนฟีด
  ...range(1, 12).map((g) => row("OORA8F1", g, { ml: Number((1 + g / 100).toFixed(2)), mh: Number((16.99 + g / 100).toFixed(2)) })),
  // ขอบของกติกาอัตโนมัติ: วันที่ 1 มี 10 ผล (5.0 / 5.2) แต่ยังต้องมีวันที่ 2 (5.6 สองผล) จึงไม่นอกช่วง · ถ้าใช้วันที่ 1 วันเดียว ทั้ง 3 ผลของ 5.6 จะนอกช่วง
  ...range(1, 10).map((k) => row("OORA9F1", 1, { mh: alt(k, 6, 6.2) }, k)),
  ...range(1, 2).map((k) => row("OORA9F1", 2, { mh: 6.6 }, k)),
  row("OORA9F1", 3, { mh: 6.6 }),
  // ตั้งเอง: วันที่ 11–20 (7.0 / 7.2) · วันที่ 1–10 (5.0 / 5.2) จึงนอกช่วง 10 ผล (อัตโนมัติ = วันที่ 11–22 นอกช่วง 12 ผล)
  ...range(1, 22).map((g) => row("OORA10F1", g, { mh: g <= 10 ? alt(g, 6, 6.2) : alt(g, 8, 8.2) })),
  // F2: t90 600 / 620 วันที่ 1–10 · วันที่ 11 (900) นอกช่วง · วันที่ 12–13 ยางไม่พองตัว (t90 ≥ 1790) = ไม่นับ t90
  ...range(1, 13).map((g) => row("OORB1F2", g, { ml: 1000, mh: 2000, t90_s: g === 11 ? 900 : g >= 12 ? 1795 : alt(g, 600, 620) })),
  // F2: วันที่ 1–2 ยางไม่พองตัว (MH−ML 5 < 1% ของ ML) = วันของ t90 เริ่มที่วันที่ 3 → ช่วงอ้างอิงของ t90 = วันที่ 3–12 · วันที่ 13 (900) นอกช่วง
  //   ถ้านับ t90 ของยางไม่พองตัว (1500) ช่วงจะกว้างจน 900 ไม่นอกช่วง
  ...range(1, 14).map((g) => row("OORB2F2", g, { ml: 1000, mh: g <= 2 ? 1005 : alt(g, 2000, 2010), t90_s: g <= 2 ? 1500 : g === 13 ? 900 : alt(g, 600, 620) })),
];

// ช่วงอ้างอิงที่ตั้งไว้ (lab_mdr_reference_periods) · active = false (เลิกใช้แล้ว) ต้องไม่มีผล
export const OOR_REFERENCES = [
  { part: "F1", formula: "OORA10", set_minutes: 5, temperature_c: 155, ref_from: day(11), ref_to: day(20), active: true },
  { part: "F1", formula: "OORA10", set_minutes: 5, temperature_c: 165, ref_from: day(1), ref_to: day(5), active: true },
  { part: "F1", formula: "OORA9", set_minutes: 5, temperature_c: 155, ref_from: day(1), ref_to: day(1), active: false },
];

// formula → count (null = ยังไม่มีช่วงอ้างอิง) ตามที่คิดไว้ใน lab_mdr_out_of_range.test.sql
export const OOR_EXPECTED = {
  F1: { OORA1: 1, OORA10: 10, OORA2: 1, OORA3: null, OORA4: null, OORA5: 2, OORA6: 2, OORA7: null, OORA8: null, OORA9: 0 },
  F2: { OORB1: 1, OORB2: 1 },
};
