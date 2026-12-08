// ชุดข้อมูลร่วมของ "เงื่อนไขทดสอบ · t90 · นาทีที่กราฟนิ่ง" (20270214010000_lab_mdr_cure_times.sql)
// กราฟชุดเดียวกันสร้างด้วยสูตรเดียวกันใน supabase/tests/database/lab_mdr_cure_times.test.sql (pg_temp.cure_curve) — แก้ที่หนึ่งต้องแก้อีกที่
// ค่าเป็นจำนวนเต็ม (ยกเว้น tenth = ทศนิยมหนึ่งตำแหน่ง ทดสอบการปัดของ real) จึงเท่ากันทุกบิตทั้งสองฝั่ง
// s = วินาที (ตำแหน่งในอาร์เรย์) · 20 วินาทีแรกแรงบิดลดจาก 30 ลงสู่จุดต่ำสุด 5 ที่วินาทีที่ 20 แล้วขึ้นวินาทีละ 1 จนถึง top + 5
export function cureCurve(kind, points, top = 400) {
  return Array.from({ length: points }, (_, s) => {
    if (kind === "flat") return 7;
    if (kind === "spike" && s === 0) return 9999;
    if (s < 20) return 30 - s;
    if (kind === "creep") return s - 15;
    if (kind === "tenth") return Math.fround(Math.min(50 + (s - 20), 450) / 10);
    if (kind === "revert" && s > top + 20) return top + 5 - Math.floor((s - top - 20) / 10);
    return Math.min(s - 15, top + 5);
  });
}

// [kind, points, top, ผลของ plateauOf] · second = วินาทีแรกที่ถึง 99% ของช่วงต่ำสุด–สูงสุด · flat = จุดนั้นอยู่ก่อน 5 นาทีสุดท้าย
export const CURE_VECTORS = [
  ["plateau", 1801, 400, { second: 416, flat: true }],
  ["plateau", 1801, 300, { second: 317, flat: true }],
  ["plateau", 1801, 600, { second: 614, flat: true }],
  ["revert", 1801, 400, { second: 416, flat: true }],
  ["spike", 1801, 400, { second: 416, flat: true }],
  ["creep", 1801, 0, { second: 1783, flat: false }],
  ["plateau", 241, 100, { second: 119, flat: false }],
  ["plateau", 1801, 1494, { second: 1500, flat: true }],
  ["plateau", 1801, 1495, { second: 1501, flat: false }],
  ["tenth", 1801, 0, { second: 417, flat: true }],
  ["flat", 1801, 0, null],
];

const row = (formula, part, machine, date, minutes, temperature, t90, curve, extra = {}) => ({
  name: `${formula}${part}`, formula, part, machine_id: machine, test_date: date, test_time: "08:00", temperature_c: temperature, set_minutes: minutes,
  ml: 1, mh: 6, ts1_s: null, ts2_s: null, t50_s: null, t90_s: t90, vc1: null, vc2: null, result: "OK", curve, ...extra,
});
export const CURE_ROWS = [
  // CURE1: สามเงื่อนไข · 30 นาที 155 °C (3 ครั้ง ล่าสุด) · 30 นาที 165 °C (วันเดียวกัน 1 ครั้ง) · 20 นาที 155 °C (เก่ากว่า)
  row("CURE1", "F1", "1", "2026-11-10", 30, 155, 200, cureCurve("plateau", 1801, 400)),
  row("CURE1", "F1", "2", "2026-11-10", 30, 155, 211, cureCurve("revert", 1801, 300)),
  row("CURE1", "F1", "3", "2026-11-09", 30, 155, null, cureCurve("spike", 1801, 600)),
  row("CURE1", "F1", "4", "2026-11-10", 30, 165, 180, cureCurve("plateau", 1801, 300)),
  row("CURE1", "F1", "5", "2026-11-05", 20, 155, 150, cureCurve("plateau", 1201, 400)),
  // CURE2: ยังไม่นิ่ง 2 ครั้ง นิ่ง 1 ครั้ง
  row("CURE2", "F1", "1", "2026-11-10", 30, 155, 1200, cureCurve("creep", 1801)),
  row("CURE2", "F1", "2", "2026-11-10", 30, 155, 1210, cureCurve("creep", 1801)),
  row("CURE2", "F1", "3", "2026-11-10", 30, 155, 300, cureCurve("plateau", 1801, 400)),
  // CURE3: ไม่มีไฟล์กราฟ (t90 ยังนับ) — เฉพาะฝั่งหน้าเว็บ: ตารางจริงบังคับให้ F1 มีกราฟ (lab_mdr_tests_curve_f1) การทดสอบ SQL จึงไม่มีสูตรนี้ · CURE4: แรงบิดไม่ขึ้น ไม่มี t90 · CURE5: ทดสอบ 4 นาที (สั้นกว่า 5 นาที = ยังไม่นิ่งเสมอ)
  row("CURE3", "F1", "1", "2026-11-10", 30, 155, 100, null),
  row("CURE3", "F1", "2", "2026-11-10", 30, 155, 120, null),
  row("CURE4", "F1", "1", "2026-11-10", 30, 155, null, cureCurve("flat", 1801)),
  row("CURE5", "F1", "1", "2026-11-10", 4, 155, 90, cureCurve("plateau", 241, 100)),
  // CURE6: ยางไม่สุก (MH − ML 0.5 < 1 dNm) ไม่นับทั้ง t90 และกราฟนิ่ง · MH − ML 1 พอดี = สุก นับตามปกติ (20270215010000_lab_mdr_f1_mh_after_min.sql)
  row("CURE6", "F1", "1", "2026-11-10", 30, 155, 250, cureCurve("plateau", 1801, 400), { ml: 1, mh: 1.5 }),
  row("CURE6", "F1", "2", "2026-11-10", 30, 155, 300, cureCurve("plateau", 1801, 400), { ml: 1, mh: 2 }),
  // CUREB1 (F2 · 30 นาที): ปกติมีกราฟ · ยางไม่พองตัวแบบ t90 ≥ 30 × 60 − 10 (มีกราฟ ไม่นับ) · ไม่พองตัวแบบ MH − ML < 1% ของ ML · ปกติไม่มีกราฟ
  row("CUREB1", "F2", "1", "2026-11-10", 30, 155, 600, cureCurve("plateau", 1801, 400), { ml: 1000, mh: 2000 }),
  row("CUREB1", "F2", "2", "2026-11-10", 30, 155, 1790, cureCurve("plateau", 1801, 300), { ml: 1000, mh: 2000 }),
  row("CUREB1", "F2", "3", "2026-11-10", 30, 155, 500, null, { ml: 1000, mh: 1005 }),
  row("CUREB1", "F2", "4", "2026-11-10", 30, 155, 640, null, { ml: 1000, mh: 2000 }),
];

const out = (formula, minutes, temperature, tests, last, t90, plateau, notFlat, noSwell, noCurve, notCured = 0) => ({
  formula, set_minutes: minutes, temperature_c: temperature, tests, last_date: last,
  t90_n: t90[0], t90_avg: t90[1] ?? null, t90_max: t90[2] ?? null, plateau_n: plateau[0], plateau_avg: plateau[1] ?? null, plateau_max: plateau[2] ?? null,
  not_flat: notFlat, no_swell: noSwell, not_cured: notCured, no_curve: noCurve,
});
// คำตอบของ app_lab_mdr_cure_times ตามลำดับ: สูตร · วันล่าสุดใหม่ก่อน · ผลมากก่อน · เวลาทดสอบ · อุณหภูมิ (t90 เฉลี่ย 205.5 ปัดเป็น 206)
export const CURE_EXPECTED = {
  F1: [
    out("CURE1", 30, 155, 3, "2026-11-10", [2, 206, 211], [3, 449, 614], 0, 0, 0),
    out("CURE1", 30, 165, 1, "2026-11-10", [1, 180, 180], [1, 317, 317], 0, 0, 0),
    out("CURE1", 20, 155, 1, "2026-11-05", [1, 150, 150], [1, 416, 416], 0, 0, 0),
    out("CURE2", 30, 155, 3, "2026-11-10", [3, 903, 1210], [1, 416, 416], 2, 0, 0),
    out("CURE3", 30, 155, 2, "2026-11-10", [2, 110, 120], [0], 0, 0, 2),
    out("CURE4", 30, 155, 1, "2026-11-10", [0], [0], 0, 0, 0),
    out("CURE5", 4, 155, 1, "2026-11-10", [1, 90, 90], [0], 1, 0, 0),
    out("CURE6", 30, 155, 2, "2026-11-10", [1, 300, 300], [1, 416, 416], 0, 0, 0, 1),
  ],
  F2: [out("CUREB1", 30, 155, 4, "2026-11-10", [2, 620, 640], [1, 416, 416], 0, 2, 1)],
};
