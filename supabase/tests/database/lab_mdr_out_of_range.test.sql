-- ทดสอบ app_lab_mdr_out_of_range (20270207010000_lab_mdr_out_of_range.sql): คอลัมน์ "นอกช่วง (30 วัน)" ของรายการสูตร
--   ผลต้องตรงกับกติกาของหน้าเว็บ (views.outOfRangeRuns) บนข้อมูลชุดเดียวกับ scripts/tests/lab-mdr-out-of-range.test.mjs
--   สิทธิ์: anon เรียกไม่ได้ · ผู้ไม่มีสิทธิ์ LAB ถูกปฏิเสธ · บัญชีดูอย่างเดียว (GODGAZ) อ่านได้ · security definer, search_path ว่าง, stable
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ของฟังก์ชัน -----------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_out_of_range(text)', 'execute'), 'anon cannot call the out-of-range summary');
select ok(not has_function_privilege('public', 'public.app_lab_mdr_out_of_range(text)', 'execute'), 'PUBLIC has no execute grant');
select ok(has_function_privilege('authenticated', 'public.app_lab_mdr_out_of_range(text)', 'execute'),
  'signed-in users reach the RPC (it checks LAB access itself)');
select ok((select prosecdef from pg_proc where oid = 'public.app_lab_mdr_out_of_range(text)'::regprocedure), 'the summary is security definer');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.app_lab_mdr_out_of_range(text)'::regprocedure),
  'the summary pins an empty search_path');
select ok((select provolatile = 's' from pg_proc where oid = 'public.app_lab_mdr_out_of_range(text)'::regprocedure), 'the summary is stable (read only)');

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('88000000-0000-0000-0000-000000000001', 'lab-oor-admin@mnp.local', '{}'::jsonb),
  ('88000000-0000-0000-0000-000000000002', 'lab-oor-staff@mnp.local', '{}'::jsonb),
  ('88000000-0000-0000-0000-000000000003', 'lab-oor-godgaz@pilot.mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '88000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '88000000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000003';
-- GODGAZ = staff ที่อยู่ในรายชื่อดูอย่างเดียวของ LAB (private.lab_access_employee_nos)
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('88000000-0000-0000-0000-000000000011', 'GODGAZ', 'ก็อด', 'แก๊ส', 'lab-oor-godgaz@pilot.mnp.local', 'QA',
   '10000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', '88000000-0000-0000-0000-000000000003');

-- 3. ข้อมูล (ใส่ตรงผ่านผู้ใช้ฐานข้อมูล) · F1 เวลาทดสอบ 5 นาที 155 °C · F2 30 นาที 155 °C · ทุกสูตรขึ้นต้นด้วย OOR
-- OORA1: MH−ML 5 ×11 + 9 ×1 (12 วัน) → 9 นอกช่วง = 1
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA1F1', 'OORA1', 'F1', g::text, date '2026-11-01' + g, '08:00', 155, 5, 1, case when g = 12 then 10 else 6 end, array_fill(1::real, array[10])
from generate_series(1, 12) g;
-- OORA2: 31 วัน วันละครั้ง MH−ML 5 ×29 + 9 ในวันเก่าสุดและวันล่าสุด → ทั้งสองนอกช่วง แต่วันเก่าสุดอยู่นอก 30 วันล่าสุด = 1
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA2F1', 'OORA2', 'F1', g::text, date '2026-10-01' + (g - 1), '08:00', 155, 5, 1, case when g in (1, 31) then 10 else 6 end, array_fill(1::real, array[10])
from generate_series(1, 31) g;
-- OORA3: 9 ครั้ง (น้อยกว่า 10) → ยังไม่มีช่วงปกติ = null
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA3F1', 'OORA3', 'F1', g::text, date '2026-11-01' + g, '08:00', 155, 5, 1, 5 + g, array_fill(1::real, array[10])
from generate_series(1, 9) g;
-- OORA4: 10 ครั้ง ค่าเท่ากันหมด (SD = 0) → null
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA4F1', 'OORA4', 'F1', g::text, date '2026-11-01' + g, '08:00', 155, 5, 1, 6, array_fill(1::real, array[10])
from generate_series(1, 10) g;
-- OORA5: ช่วงปกติแยกตามเงื่อนไข · 155 °C MH−ML 5 ×9 + 6 · 165 °C MH−ML 8 ×9 + 8.5 → นอกช่วงเงื่อนไขละครั้ง = 2 (รวมเงื่อนไขจะไม่มีครั้งไหนนอกช่วง)
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA5F1', 'OORA5', 'F1', g::text, date '2026-11-01' + g, '08:00', 155, 5, 1, case when g = 10 then 7 else 6 end, array_fill(1::real, array[10])
from generate_series(1, 10) g;
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA5F1', 'OORA5', 'F1', 'H' || g, date '2026-11-01' + g, '08:00', 165, 5, 1, case when g = 10 then 9.5 else 9 end, array_fill(1::real, array[10])
from generate_series(1, 10) g;
-- OORA6: ครั้งที่ 1 นอกช่วงทั้ง MH−ML และ t90 (นับครั้งเดียว) · ครั้งที่ 2 นอกช่วงเฉพาะ ts2 → 2
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, ts2_s, t90_s, curve)
select 'OORA6F1', 'OORA6', 'F1', g::text, date '2026-11-01' + g, '08:00', 155, 5, 1, case when g = 1 then 10 else 6 end,
       case when g = 2 then 80 else 50 end, case when g = 1 then 200 else 100 end, array_fill(1::real, array[10])
from generate_series(1, 10) g;
-- OORA7: ML 1.23 MH 15.65 ทุกครั้ง (MH−ML 14.42 ×12) ค่าทศนิยมเท่ากันหมด → null (stddev_samp อาจเป็นเศษเล็ก ๆ ไม่ใช่ 0 ต้องไม่นับทุกครั้งว่านอกช่วง)
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA7F1', 'OORA7', 'F1', g::text, date '2026-11-01' + g, '08:00', 155, 5, 1.23, 15.65, array_fill(1::real, array[10])
from generate_series(1, 12) g;
-- OORA8: ML ต่างกันทุกครั้งแต่ MH−ML = 15.99 ทุกครั้ง (ML 1.01–1.12) ×12 → null (ลบแบบ double จะต่างกันในหลักท้ายและเกิดช่วงปลอม)
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
select 'OORA8F1', 'OORA8', 'F1', g::text, date '2026-11-01' + g, '08:00', 155, 5, 1 + g / 100.0, 16.99 + g / 100.0, array_fill(1::real, array[10])
from generate_series(1, 12) g;
-- OORB1 (F2): MH−ML เท่ากันหมด · t90 600 ×10 + 900 + ยางไม่พองตัว 2 ครั้ง (t90 1795 ≥ 30 × 60 − 10) ไม่นับ t90 → 900 นอกช่วง = 1
--   (ถ้านับ t90 ของสองครั้งนั้น จะได้ 2: 1795 สองครั้งนอกช่วง แต่ 900 อยู่ในช่วง)
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s)
select 'OORB1F2', 'OORB1', 'F2', g::text, date '2026-11-01' + g, '08:00', 155, 30, 1000, 2000,
       case when g = 11 then 900 when g in (12, 13) then 1795 else 600 end
from generate_series(1, 13) g;
-- OORB2 (F2): ยางไม่พองตัวแบบ MH − ML < 1% ของ ML สองครั้ง (MH 1005, t90 1500): t90 ไม่นับ แต่ MH−ML ยังนับและอยู่นอกช่วง
--   t90 600 ×10 + 900 → 900 นอกช่วง · รวม 3 (ถ้านับ t90 ของสองครั้งนั้น 900 จะอยู่ในช่วง ได้ 2)
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s)
select 'OORB2F2', 'OORB2', 'F2', g::text, date '2026-11-01' + g, '08:00', 155, 30, 1000,
       case when g in (12, 13) then 1005 else 2000 end,
       case when g = 11 then 900 when g in (12, 13) then 1500 else 600 end
from generate_series(1, 13) g;

-- 4. ผู้มีสิทธิ์ LAB ได้ผลตามกติกา ---------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is((select jsonb_agg(item order by item->>'formula') from jsonb_array_elements(public.app_lab_mdr_out_of_range('F1')) item where item->>'formula' like 'OOR%'),
  '[{"formula":"OORA1","count":1},{"formula":"OORA2","count":1},{"formula":"OORA3","count":null},{"formula":"OORA4","count":null},{"formula":"OORA5","count":2},{"formula":"OORA6","count":2},{"formula":"OORA7","count":null},{"formula":"OORA8","count":null}]'::jsonb,
  'F1 counts match the page rule: 30 latest days, per condition, one count per run, null without a band');
select is((select jsonb_agg(item order by item->>'formula') from jsonb_array_elements(public.app_lab_mdr_out_of_range('F2')) item where item->>'formula' like 'OOR%'),
  '[{"formula":"OORB1","count":1},{"formula":"OORB2","count":3}]'::jsonb,
  'F2 counts leave out t90 of no-swell runs (both rules) but keep their MH−ML');
select is(jsonb_typeof(public.app_lab_mdr_out_of_range('F1')), 'array', 'the result is a JSON array');
select ok(not exists (select 1 from jsonb_array_elements(public.app_lab_mdr_out_of_range('F2')) item where item->>'formula' like 'OORA%'),
  'one part never returns the formulas of the other part');
-- (ผู้ใช้ authenticated อ่านตารางตรงไม่ได้ จึงเทียบรายการกับตัวมันเองแบบไม่ซ้ำและเรียงแล้ว)
select is((select array_agg(item->>'formula') from jsonb_array_elements(public.app_lab_mdr_out_of_range('F1')) item),
  (select array_agg(distinct item->>'formula' order by item->>'formula') from jsonb_array_elements(public.app_lab_mdr_out_of_range('F1')) item),
  'every F1 formula is listed once, sorted');
select throws_ok($$ select public.app_lab_mdr_out_of_range('F3') $$, 'LAB_MDR_INVALID_PART', 'an unknown part is refused');
select throws_ok($$ select public.app_lab_mdr_out_of_range(null) $$, 'LAB_MDR_INVALID_PART', 'a missing part is refused');

-- บัญชีดูอย่างเดียวอ่านได้เหมือนฟีด
select set_config('request.jwt.claims', '{"sub":"88000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select lives_ok($$ select public.app_lab_mdr_out_of_range('F1') $$, 'the view-only LAB account (GODGAZ) can read the summary');

-- 5. ผู้ไม่มีสิทธิ์ถูกปฏิเสธ -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"88000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_out_of_range('F1') $$, 'NOT_AUTHORIZED', 'staff without LAB access cannot read');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_out_of_range('F1') $$, 'AUTH_REQUIRED', 'a call without a subject is refused');
reset role;

set local role anon;
select throws_ok($$ select public.app_lab_mdr_out_of_range('F1') $$, '42501', null, 'anon is refused by the grant');
reset role;

-- 6. admin ที่ปิดใช้งานแล้วเสียสิทธิ์ทันที ------------------------------------------------------
update public.employees set is_active = false where id = '50000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_out_of_range('F1') $$, 'NOT_AUTHORIZED', 'an inactive admin immediately loses the right to read');
reset role;

select * from finish();
rollback;
