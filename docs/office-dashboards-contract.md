# สัญญาฐานข้อมูล: แดชบอร์ดสรุปของระบบสำนักงาน (ใบสั่งงาน IT `itwo` / ใบแจ้งซ่อม `itrp`)

migration `20270204010000_office_dashboards_repair_cost.sql` · ทดสอบ `supabase/tests/database/office_dashboards.test.sql`
เอกสารนี้ใช้ร่วมกันของ itwo และ itrp (ไม่มีสัญญา itwo แยก — โครง RPC `app_itwo_*` เหมือน `app_itrp_*` ใน `docs/itrp-contract.md`)
หน้าเว็บ (ส่วน B) ต้องเรียกตามนี้เท่านั้น ห้ามอ่านตารางตรง

## สิทธิ์ผู้ดู (ตัดสินที่ฐานข้อมูล)
- ผู้ดูแดชบอร์ดได้ = **ทุกคนที่มีแถวใน `itwo_staff`** (ผู้ดูแลงาน IT / ผู้อนุมัติขั้น IT / หัวหน้า IT ดูอย่างเดียว) **+ ผู้จัดการทั่วไป** (`private.office_has_role(emp, 'general_manager')` = รวมการทำหน้าที่แทนที่ admin ตั้งในหน้า Admin ของระบบเพื่อน)
- **admin ทั่วไป (ที่ไม่อยู่ใน itwo_staff และไม่ใช่ผู้จัดการทั่วไป) ดูไม่ได้** แม้จะเห็นทุกใบ — สิทธิ์ `can_view_all` กับ `can_view_dashboard` แยกกัน
- พนักงาน ผู้จัดการแผนก ผู้อนุมัติขั้นแผนก → ถูกปฏิเสธ `42501` ข้อความ `เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้`
- anon เรียกไม่ได้ (`permission denied`)
- helper กลาง (ให้ระบบสำนักงานตัวอื่นใช้ต่อได้): `private.office_is_dashboard_viewer(employee_id)` · `private.office_dashboard_check_range(from,to,bucket)` · `private.office_dashboard_buckets(from,to,bucket)`
- `app_itwo_my_role()` / `app_itrp_my_role()` เพิ่มคีย์ **`can_view_dashboard`** (boolean) — ใช้ซ่อน/แสดงแท็บแดชบอร์ด · คีย์เดิมไม่เปลี่ยน
- โหมดทดสอบ: ทุก RPC ผ่าน `lab_only_block()` · ผู้ใช้ในโหมดทดสอบเห็นเฉพาะข้อมูล `is_test = true` (`range.is_test` บอกว่าโลกไหน) · สิทธิ์ผู้ดูในโหมดทดสอบคิดจาก persona (เช่น SBX-IT-ADMIN ดูได้, persona ผู้แจ้งดูไม่ได้)

## พารามิเตอร์ร่วม
| พารามิเตอร์ | ความหมาย |
|---|---|
| `p_from`, `p_to` (date) | ช่วงวันที่ **รวมทั้งสองวัน** ตามปฏิทินเวลาไทย (Asia/Bangkok) · ห้าม null |
| `p_bucket` (text) | `day` / `week` (เริ่มวันจันทร์) / `month` / `quarter` (ม.ค./เม.ย./ก.ค./ต.ค.) / `year` |
| `p_device_code` (text, เฉพาะ itrp, default null) | กรองเครื่องเดียว · trim + ตัวพิมพ์ใหญ่ให้เอง |

ข้อจำกัด (error `23514` ข้อความไทย):
| เงื่อนไข | ข้อความ |
|---|---|
| from/to เป็น null | `กรุณาระบุช่วงวันที่ (วันเริ่มและวันสิ้นสุด)` |
| bucket ไม่อยู่ในรายการ/null | `หน่วยเวลาไม่ถูกต้อง (ใช้ได้เฉพาะ วัน สัปดาห์ เดือน ไตรมาส ปี)` |
| from > to | `วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด` |
| ก่อน 1990 หรือหลัง 2100 | `ช่วงวันที่ไม่ถูกต้อง` |
| ยาวเกิน 15 ปี (5,480 วัน) | `ช่วงวันที่ยาวเกินไป (ดูได้ไม่เกิน 15 ปีต่อครั้ง)` |
| bucket `day` เกิน 400 วัน | `ช่วงวันที่ยาวเกินไปสำหรับการแสดงรายวัน (ไม่เกิน 400 วัน) กรุณาเลือกหน่วยสัปดาห์หรือเดือน` |
| รหัสเครื่องมีอักขระควบคุม (itrp) | `รหัสเครื่องมีอักขระที่ใช้ไม่ได้` |

`series` มีครบทุก bucket ที่ครอบช่วง (ไม่ข้าม bucket ว่าง) · bucket ที่ชนขอบช่วงเป็น bucket เต็ม (เช่น เลือก 10–20 มี.ค. แบบ month ได้จุด `2026-03-01..2026-03-31`) แต่ **ตัวเลขนับเฉพาะรายการที่อยู่ในช่วงที่เลือก**

## `app_itwo_dashboard(p_from date, p_to date, p_bucket text)` → jsonb
```jsonc
{
  "range":  { "from": "2026-03-01", "to": "2026-03-31", "bucket": "month", "is_test": false },
  "totals": {
    "created": 6,                       // ใบที่สร้างในช่วง (created_at ตามเวลาไทย)
    "urgent": 1,
    "by_status": {                      // สถานะปัจจุบันของใบที่สร้างในช่วง · ครบ 9 คีย์เสมอ
      "pending_dept": 2, "pending_it_mgr": 0, "approved": 1, "in_progress": 0, "need_info": 0,
      "it_closed": 1, "received": 1, "rejected": 1, "cancelled": 0 },
    "waiting_approval": 2,              // pending_dept + pending_it_mgr
    "open": 4,                          // ยังไม่จบ = ไม่ใช่ received/rejected/cancelled
    "delivered_in_range": 3,            // ใบที่ IT "ส่งงาน" ครั้งแรกในช่วง (สร้างเมื่อไรก็ได้)
    "received_in_range": 2              // ใบที่ผู้แจ้งยืนยันรับ (received) ในช่วง
  },
  "by_type": [ { "key": "design", "count": 5, "finished": 1 }, { "key": "system_access", "count": 0, "finished": 0 }, { "key": "misc", "count": 1, "finished": 0 } ],   // ครบ 3 ประเภทลำดับคงที่
  "by_department": [ { "department_id": "uuid", "code": "ZDA", "name_th": "…", "count": 5, "finished": 1 } ],   // เรียงจำนวนมาก→น้อย แล้วรหัส
  "series": [ { "bucket_start": "2026-03-01", "bucket_end": "2026-03-31", "created": 6, "delivered": 3, "received": 2 } ],
  "performance": {
    "delivered": 3,                     // = delivered_in_range
    "with_work_minutes": 3,             // ใบที่คำนวณเวลาทำงานได้
    "avg_work_minutes": 283,            // null ถ้าไม่มี
    "median_work_minutes": 100,
    "on_time": 2, "late": 1,            // ตรงเวลา = วันที่ส่งงานครั้งแรก (เวลาไทย) <= กำหนดปัจจุบันหลังขยายเวลา (รุ่น 1.20)
    "extended": 1                        // (คีย์ใหม่ 1.20) ใบที่ส่งงานในช่วง และผู้แจ้งเคยขยายวันที่ต้องการงานของใบเดิม
  },
  "rework":    { "rounds": 1, "orders": 1 },                  // event rework_requested ในช่วง (จำนวนรอบ / จำนวนใบ)
  "questions": { "asked": 1, "answered": 1, "orders": 1 },    // event info_requested / info_provided ในช่วง
  "extensions": { "count": 2, "orders": 1 }                   // (คีย์ใหม่ 1.20) event deadline_extended ในช่วง (จำนวนครั้ง / จำนวนใบ) · ค่าเริ่มต้น {count:0, orders:0}
}
```
`finished` = status `received`. "ใบที่สร้างในช่วง" ใช้กับ `totals` (ยกเว้น `delivered_in_range`/`received_in_range`), `by_type`, `by_department`, `urgent`; ส่วน `performance`/`rework`/`questions` อิงเวลาของ event ในช่วง.

## `app_itrp_dashboard(p_from date, p_to date, p_bucket text, p_device_code text default null)` → jsonb
```jsonc
{
  "range":  { "from": "…", "to": "…", "bucket": "month", "is_test": false, "device_code": null },   // device_code เป็นรหัสที่ normalize แล้ว
  "device": null,                       // มีค่าเมื่อส่ง p_device_code:
  // { "code": "DASH-PC1",
  //   "itas": { "type_code": "COMPUTER", "type_name": "…", "name": "…", "model": "…", "vendor": "…", "purchase_date": "2024-05-01", "price": 25000.00, "status": "in_use", "place": "…" } | null,
  //   "register": { "kind": "computer|monitor|printer|ups|laptop", "user_name": "…", "division": "…", "cpu_name": "…", "started_on": "…", "status": "…" } | null }   // จากทะเบียนอย่างย่อ itrp_devices
  //   ไม่มี secrets / attrs / serial / รหัสผ่านใดๆ ทุกกรณี
  "requests": {                         // ใบแจ้งซ่อมที่สร้างในช่วง (รวมเครื่องที่อยู่ในรายงานส่งงาน)
    "created": 5, "urgent": 0,
    "by_status": { "pending_dept": 1, "pending_it_mgr": 0, "approved": 0, "in_progress": 0, "need_info": 0, "it_closed": 2, "received": 1, "rejected": 0, "cancelled": 1 },
    "waiting_approval": 1, "open": 3,
    "by_kind":   { "repair": 3, "replace_part": 1, "inspect": 1, "install": 0, "other": 0 },
    "by_target": { "computer": 3, "device": 2, "other": 0 },
    "by_department": [ { "department_id": "uuid", "code": "ZDA", "name_th": "…", "count": 4, "finished": 1 } ]
  },
  "repairs": {                          // "ครั้งซ่อม" = ส่งงานครั้งแรกของใบ (ใบแจ้งซ่อม) + บันทึกประวัติย้อนหลัง/นำเข้า
    "count": 6, "from_requests": 3, "from_history": 3,       // count = from_requests + from_history (ไม่นับซ้ำ)
    "by_cause_kind":     { "usage": 1, "part_expired": 1, "other": 1 },                 // เฉพาะจากใบ
    "by_repair_method":  { "internal": 1, "external_onsite": 1, "sent_out": 1 },        // เฉพาะจากใบ
    "avg_work_minutes": 160, "median_work_minutes": 60,       // เฉพาะจากใบ (null ถ้าไม่มี)
    "without_device": 0,                                       // ครั้งซ่อมจากใบที่ไม่มีเครื่องผูก
    "history_undated": 1                                       // ประวัติที่ไม่มีวันที่เลยสักช่อง → ไม่ตกช่วงใด แจ้งแยกให้รู้
  },
  "cost": {                             // หน่วยบาท ทศนิยม 2 ตำแหน่ง
    "parts": 5100.50, "service": 600.00, "history": 750.25,
    "requests_total": 5700.50,          // parts + service
    "total": 6450.75,                   // requests_total + history
    "avg_per_repair": 1075.13           // total / repairs.count (null ถ้า 0)
  },
  "series": [ { "bucket_start": "…", "bucket_end": "…", "requests_created": 5, "repairs": 6, "repairs_from_requests": 3, "repairs_from_history": 3,
                "cost_parts": 5100.50, "cost_service": 600.00, "cost_history": 750.25, "cost_total": 6450.75 } ],
  "top_devices": [ { "device_code": "DASH-PC1", "repairs": 5, "cost": 5450.75, "type_code": "…", "type_name": "…", "name": "…", "model": "…" } ],   // ≤ 10 เครื่อง เรียงครั้งซ่อม → ต้นทุน → รหัส
  "lifetime": null                      // มีเมื่อส่ง p_device_code (ไม่ขึ้นกับช่วงวันที่): { "repairs": 5, "cost": 5450.75, "first_done_on": "2026-03-03", "last_done_on": "2026-03-26" }
}
```

## กติกานับ (ต้องตรงกันทั้งหน้าเว็บและเอกสาร ISO)
1. **ช่วงเวลา** ทั้งหมดตัดวันตามเวลาไทย (`Asia/Bangkok`): ใบสร้าง 23:30 ของ 31 มี.ค. = มี.ค. · สร้าง 00:30 ของ 1 เม.ย. = เม.ย. (แม้ตาม UTC จะเป็น 31 มี.ค.)
2. **ใบที่สร้างในช่วง** ใช้กับยอดสถานะ/ประเภท/แผนก/ด่วน · **ครั้งซ่อม/ต้นทุน/ผลงาน** ใช้วันที่ "ส่งงาน" ไม่ใช่วันที่สร้าง (ใบสร้าง ก.พ. ส่งงาน มี.ค. นับเป็นงาน มี.ค.)
3. **ครั้งซ่อมจากใบ** = event `completed` ครั้งแรกของใบ · รอบแก้ไขงาน (rework) ไม่ทำให้ "จำนวนครั้งซ่อม" เพิ่ม แต่ **ต้นทุน** นับตามวันที่ส่งงานของแต่ละรายงาน (รอบแก้ไขที่ส่งงานซ้ำ = มีต้นทุนรอบนั้นด้วย)
4. **ไม่นับซ้ำใบกับประวัติ:** ครั้งซ่อมจากใบ (`itrp_requests` + `itrp_repair_reports`) กับจากประวัติ (`itrp_history_entries` ที่ไม่ยกเลิก) เป็นคนละแถวกันอยู่แล้ว — ใบแจ้งซ่อมที่ส่งงานแล้ว "ลงประวัติ" ให้เองในแท็บประวัติแต่ไม่ได้สร้างแถวใน `itrp_history_entries` (ใช้ `private.itrp_history_rows` ตัวเดียวกับแท็บประวัติ) → ไม่มีการนับสองรอบ · ประวัติที่ถูกยกเลิก (void) ไม่นับ
5. **วันที่ของประวัติ** = `coalesce(finished_on, reported_on)` · ไม่มีทั้งสองช่อง = `history_undated` (ไม่ตกช่วงใด)
6. **ต้นทุนใบ** = Σ(จำนวน × ราคาต่อหน่วย; ราคา null = 0) ปัดเป็น 2 ตำแหน่งต่อรายงาน + **ค่าบริการปัจจุบัน** (null = 0) · **ค่าบริการปัจจุบัน** = `new_cost` ของรอยแก้ล่าสุดใน `itrp_report_cost_revisions` ถ้าเคยแก้ ไม่งั้นค่าตอนส่งงาน (`itrp_repair_reports.service_cost`) — ตัดสินที่ `private.itrp_report_service_cost(report_id)` ที่เดียว · การแก้ค่าบริการ **ไม่ย้ายวันที่** ของต้นทุน (ยังนับที่วันส่งงานของรายงานนั้น) · **ต้นทุนประวัติ** = `cost` (null = 0)
7. **งานหลายเครื่อง** (ใบเดียวส่งงานหลายเครื่อง): ต้นทุนของใบแบ่ง **เท่ากันต่อเครื่อง** ในมุม `top_devices` / ตัวกรองเครื่อง / `lifetime` (ผลรวมของเครื่องทั้งหมด = ต้นทุนรวมเสมอ) · `cost_devices` ใน `app_itrp_device_history` บอกจำนวนเครื่องที่หารกัน
8. **ตรงเวลา (itwo)** = วันส่งงานครั้งแรก (เวลาไทย) ไม่เกิน **กำหนดปัจจุบัน** (`private.itwo_current_deadline` = วันที่ผู้แจ้งขยายล่าสุดของใบเดิม ไม่เคยขยาย = `needed_date`) · เกิน = `late` · การขยายหลังส่งงานครั้งแรกทำได้เฉพาะรอบแก้ไขงาน จึงไม่กระทบผลของใบที่ส่งงานไปแล้ว
9. **เวลาทำงาน** ใช้ `private.itwo_work_minutes` / `itrp_work_minutes` เดิม (จ.–ส. 8 ชม. หักพักเที่ยง หักวันหยุด `company_holidays` หักช่วงรอผู้แจ้งตอบ รวมทุกรอบแก้ไข) — ไม่มีการคำนวณใหม่
10. **ตัวกรองเครื่อง:** ใบเข้าเครื่องผ่านเครื่องในรายงานส่งงานล่าสุด ไม่งั้นผ่าน `asset_code` ของใบ (กติกาเดียวกับ `itrp_history_rows`) · ใบที่ยังไม่ส่งงานนับใน `requests.*` ได้ถ้า `asset_code` ตรง

## แก้ค่าบริการหลังส่งงาน `app_itrp_set_service_cost(p_report_id uuid, p_cost numeric, p_reason text)` → jsonb
- สิทธิ์: ผู้ดูแลงาน IT (`is_it_admin` ใน `itwo_staff`) เท่านั้น เหมือนสิทธิ์ส่งงาน · ผู้อนุมัติขั้น IT / หัวหน้า IT / ผู้จัดการทั่วไป / ผู้แจ้ง → `42501` `เฉพาะผู้ดูแลงาน IT เท่านั้นที่แก้ค่าบริการได้` · anon เรียกไม่ได้
- `p_report_id` = `repair_report.id` (หรือ `repair_reports[].id`) จาก `app_itrp_get_detail` · `p_cost` null = ล้างค่าบริการ · `p_reason` บังคับ ≤ 500 ตัวอักษร
- ข้อความ error (`23514`): `ไม่พบบันทึกการส่งงานนี้` (ไม่มี/คนละโหมดทดสอบ) · `ใบนี้ถูกยกเลิกหรือไม่อนุมัติแล้ว แก้ค่าบริการไม่ได้` · `ค่าซ่อมภายนอก/ค่าบริการต้องเป็นตัวเลขไม่ติดลบ …` · `กรุณาระบุเหตุผลที่แก้ค่าบริการ` · `เหตุผลต้องไม่เกิน 500 ตัวอักษรและห้ามมีอักขระควบคุม` · `ค่าบริการเท่าเดิม ไม่มีการเปลี่ยนแปลง`
- คืน `{ "revision_id": 12, "report": <รายงานฉบับใหม่ รูปเดียวกับ repair_report> }`
- เก็บลงตาราง `itrp_report_cost_revisions` (เพิ่มได้อย่างเดียว ไม่มีแจ้งเตือน) · `itrp_repair_reports` ยังแก้ไม่ได้ · โหมดทดสอบเขียน/ล้างแถวทดสอบเอง (ปุ่มล้างข้อมูลทดสอบลบรอยแก้ด้วย)
- `repair_report` (และ `repair_reports[]`) ได้คีย์ `service_cost_revisions`: `[ { "id": 12, "old_cost": 500.00, "new_cost": 800.00, "reason": "ใบเสร็จจริงเป็น 800", "created_at": "…", "changed_by_employee_no": "IT3462", "changed_by_full_name": "…" } ]` เรียงเก่า→ใหม่ · แถวแรกมี `old_cost` = ค่าตอนส่งงาน · ไม่เคยแก้ = `[]` · `service_cost` / `total_cost` ที่เห็นคือค่าปัจจุบัน (หลังรอยแก้ล่าสุด)

## แก้ที่กระทบหน้าเว็บเดิม (ซิกเนเจอร์/คีย์ — เรียกแบบเดิมได้ทุกตัว)
รายละเอียดฝั่ง itrp อยู่ใน `docs/itrp-contract.md` หัวข้อ "ค่าใช้จ่ายของใบแจ้งซ่อม" · สรุป:
- `app_itrp_complete(...)` เพิ่ม `p_service_cost numeric default null` เป็นตัวที่ 11 · ซิกเนเจอร์เดียว
- `app_itrp_history_add(...)` เพิ่ม `p_cost numeric default null` · `app_itrp_history_update(...)` เพิ่ม `p_cost default null`, `p_clear_cost boolean default false`
- jsonb คีย์ใหม่: `repair_report.service_cost/parts_cost/total_cost` (get_detail และ `repair_reports[]`), `entry.cost` (history_get), `rows[].cost` + `rows[].cost_devices` (device_history), `can_view_dashboard` (my_role)
