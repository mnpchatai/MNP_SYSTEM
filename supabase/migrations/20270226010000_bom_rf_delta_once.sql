-- ส่วนต่างของ BOM / RubberFlow ประกอบข้อมูลรอบเดียวต่อการเรียก (บันทึกเร็วขึ้น ผลลัพธ์เหมือนเดิมทุกค่า)
--
-- ปัญหา: private.bom_delta / private.rf_delta อ่านระเบียนจาก "cross join (select private.bom_records(p_since) as records) r"
--   ตัววางแผนของ Postgres ยุบ subquery นี้ (ฟังก์ชันเป็น stable) แล้ววางการเรียกลงในแถวของรายการแทน จึงเรียก bom_records 23 รอบ (rf_records 13 รอบ)
--   ต่อการบันทึกหรือดึงส่วนต่างหนึ่งครั้ง · วัดบนฐานข้อมูลจริงตอนว่าง (2026-12-19): BOM ราว 220 ms เทียบกับรอบเดียวราว 17 ms · RF ราว 75 ms เทียบกับราว 9 ms
--
-- สิ่งที่แก้: ย้ายการเรียกไปไว้ใน CTE แบบ materialized (คำนวณครั้งเดียวเสมอ) ส่วนอื่นของสองฟังก์ชันคงเดิมทุกบรรทัด
--   migration รุ่นหลังที่แก้สองฟังก์ชันนี้ต้องคง "as materialized" ไว้ (supabase/tests/database/bom_rf_delta_once.test.sql นับจำนวนรอบ)
--
-- สิทธิ์: เหมือนเดิม (security definer · search_path ว่าง · client เรียกตรงไม่ได้) · ไม่มีการเปลี่ยนตารางหรือข้อมูล · หน้าเว็บไม่ต้องเปลี่ยน
-- นิยามเดิมบน prod ก่อนแก้ (md5 ของ pg_get_functiondef):
--   private.bom_delta(bigint) cdc07aeba86588d5e7613a1e607245f4 = 20261226010000_bom_sales_orders.sql
--   private.rf_delta(bigint)  617e2ebef4d5dfd124ec144ed93377f6 = 20261220010000_st_rb_chemical_store.sql
-- ย้อนกลับ: สร้างสองฟังก์ชันใหม่ด้วยนิยามจากสองไฟล์ข้างต้น

-- 1. private.bom_delta(bigint) ------------------------------------------------------------------------------------------------
create or replace function private.bom_delta(p_since bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as materialized (select private.bom_records(p_since) as records)
  select jsonb_build_object(
    'version', coalesce((select s.version from public.bom_master_state s where s.is_test = (select private.bom_test_mode())), 0),
    'epoch', (select s.epoch from public.bom_master_state s where s.is_test = (select private.bom_test_mode())),
    'changes', (
      select jsonb_object_agg(l.list, jsonb_build_object(
        'upsert', r.records -> l.list,
        'delete', case
          when l.list in ('colorSets', 'packages') then coalesce((
            select jsonb_agg(jsonb_build_object('base', k.base, 'code', k.code) order by k.base collate "C", k.code collate "C")
            from public.bom_deleted_keys k where k.is_test = (select private.bom_test_mode()) and k.list = l.list and k.changed_version > p_since), '[]'::jsonb)
          when l.list = 'jobs' then coalesce((
            select jsonb_agg(jsonb_build_object('id', k.code, 'code', k.code) order by k.code collate "C")
            from public.bom_deleted_keys k where k.is_test = (select private.bom_test_mode()) and k.list = 'jobs' and k.changed_version > p_since), '[]'::jsonb)
          else '[]'::jsonb end))
      from (values ('items'), ('compounds'), ('colors'), ('colorSets'), ('packages'), ('boms'), ('processes'), ('routings'),
                   ('customers'), ('orders'), ('jobs'), ('stock'), ('stockMoves'), ('fgMoves'), ('rodLots'), ('rodMoves'),
                   ('grConfig'), ('grPlans'), ('grRecords'), ('rodRequests'), ('grHandovers'), ('grWorkers'), ('orderRequests')) as l(list)
      cross join r))
$$;
revoke all on function private.bom_delta(bigint) from public, anon, authenticated;

-- 2. private.rf_delta(bigint) -------------------------------------------------------------------------------------------------
create or replace function private.rf_delta(p_since bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with r as materialized (select private.rf_records(p_since) as records)
  select jsonb_build_object(
    'version', coalesce((select s.version from public.rf_master_state s where s.is_test = (select private.bom_test_mode())), 0),
    'epoch', (select s.epoch from public.rf_master_state s where s.is_test = (select private.bom_test_mode())),
    'changes', (
      select jsonb_object_agg(l.list, jsonb_build_object('upsert', r.records -> l.list, 'delete', '[]'::jsonb))
      from (values ('materials'), ('recipes'), ('orders'), ('molds'), ('materialLots'), ('requisitions'), ('lots'),
                   ('transfers'), ('fgBoxes'), ('qcRecords'), ('ncrs'), ('purchaseOrders'), ('chemDocs')) as l(list)
      cross join r))
$$;
revoke all on function private.rf_delta(bigint) from public, anon, authenticated;
