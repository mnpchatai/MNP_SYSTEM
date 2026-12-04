// ข้อมูลชุดเดียวกับ supabase/tests/database/lab_mdr_out_of_range.test.sql (แก้ที่หนึ่ง ต้องแก้อีกที่ให้ตรงกัน)
// ใช้พิสูจน์ว่า app_lab_mdr_out_of_range (SQL), ตัวจำลองของ harness และกติกาของหน้าเว็บ (views.outOfRangeRuns) ได้จำนวนเท่ากัน
const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const curve = Array.from({ length: 10 }, () => 1);

function row(name, g, fields) {
  const part = name.slice(-2);
  return {
    name, formula: name.slice(0, -2), part, machine_id: String(g), test_date: addDays("2026-11-01", g), test_time: "08:00",
    temperature_c: 155, set_minutes: part === "F1" ? 5 : 30, ml: 1, mh: 6, ts1_s: null, ts2_s: null, t50_s: null, t90_s: null,
    vc1: null, vc2: null, result: null, curve: part === "F1" ? curve : null, ...fields,
  };
}

export const OOR_ROWS = [
  ...range(1, 12).map((g) => row("OORA1F1", g, { mh: g === 12 ? 10 : 6 })),
  ...range(1, 31).map((g) => row("OORA2F1", g, { test_date: addDays("2026-10-01", g - 1), mh: g === 1 || g === 31 ? 10 : 6 })),
  ...range(1, 9).map((g) => row("OORA3F1", g, { mh: 5 + g })),
  ...range(1, 10).map((g) => row("OORA4F1", g, {})),
  ...range(1, 10).map((g) => row("OORA5F1", g, { mh: g === 10 ? 7 : 6 })),
  ...range(1, 10).map((g) => row("OORA5F1", g, { machine_id: `H${g}`, temperature_c: 165, mh: g === 10 ? 9.5 : 9 })),
  ...range(1, 10).map((g) => row("OORA6F1", g, { mh: g === 1 ? 10 : 6, ts2_s: g === 2 ? 80 : 50, t90_s: g === 1 ? 200 : 100 })),
  ...range(1, 12).map((g) => row("OORA7F1", g, { ml: 1.23, mh: 15.65 })),
  // ค่าแบบเดียวกับ SQL (1 + g / 100.0 เป็น numeric ตรงทุกหลัก): ข้อความทศนิยมแล้วแปลงเป็น Number เหมือนฟีด
  ...range(1, 12).map((g) => row("OORA8F1", g, { ml: Number((1 + g / 100).toFixed(2)), mh: Number((16.99 + g / 100).toFixed(2)) })),
  ...range(1, 13).map((g) => row("OORB1F2", g, { ml: 1000, mh: 2000, t90_s: g === 11 ? 900 : g >= 12 ? 1795 : 600 })),
  ...range(1, 13).map((g) => row("OORB2F2", g, { ml: 1000, mh: g >= 12 ? 1005 : 2000, t90_s: g === 11 ? 900 : g >= 12 ? 1500 : 600 })),
];

// formula → count (null = ยังไม่มีช่วงปกติ) ตามที่คิดไว้ใน lab_mdr_out_of_range.test.sql
export const OOR_EXPECTED = {
  F1: { OORA1: 1, OORA2: 1, OORA3: null, OORA4: null, OORA5: 2, OORA6: 2, OORA7: null, OORA8: null },
  F2: { OORB1: 1, OORB2: 3 },
};
