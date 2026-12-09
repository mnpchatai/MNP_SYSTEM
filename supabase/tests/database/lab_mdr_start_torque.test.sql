-- ทดสอบแรงบิดเริ่มต้นใน app_lab_mdr_feed (20270122010000_lab_mdr_start_torque.sql)
--   ค่า start_torque = สมาชิกตัวแรกของกราฟ (วินาทีที่ 0) · แถวที่ไม่มีกราฟได้ null · คีย์เดิมของรายการยังอยู่ครบ
--   สิทธิ์เดิมไม่เปลี่ยน: anon เรียกไม่ได้ ผู้ไม่มีสิทธิ์ LAB ถูกปฏิเสธ ฟังก์ชันยังเป็น security definer และ search_path ว่าง
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ของฟังก์ชัน -----------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_feed(text,text,date)', 'execute'), 'anon still cannot read the feed');
select ok(has_function_privilege('authenticated', 'public.app_lab_mdr_feed(text,text,date)', 'execute'),
  'signed-in users still reach the feed RPC (it checks LAB access)');
select ok((select prosecdef from pg_proc where oid = 'public.app_lab_mdr_feed(text,text,date)'::regprocedure), 'the feed is still security definer');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.app_lab_mdr_feed(text,text,date)'::regprocedure),
  'the feed still pins an empty search_path');
select ok((select provolatile = 's' from pg_proc where oid = 'public.app_lab_mdr_feed(text,text,date)'::regprocedure), 'the feed is still stable');
select ok(not has_table_privilege('authenticated', 'public.lab_mdr_tests', 'select'), 'users still cannot read the table directly');

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('87000000-0000-0000-0000-000000000001', 'lab-start-admin@mnp.local', '{}'::jsonb),
  ('87000000-0000-0000-0000-000000000002', 'lab-start-staff@mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '87000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '87000000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000003';

-- 3. ข้อมูล (ใส่ตรง ๆ ผ่านผู้ใช้ฐานข้อมูล ไม่ผ่านการตรวจของ RPC อัปโหลด)
--   F1: กราฟ 12 จุด วินาทีที่ 0 = 0.25 · F2 สามแถว: ไม่มีกราฟ / มีกราฟเริ่มที่ 775.5 / มีกราฟเริ่มที่ 0
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve) values
  ('SA1F1', 'SA1', 'F1', '201', '2026-11-05', '08:00', 155, 1, 0.25, 9, array[0.25, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 8.5, 9]::real[]);
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve) values
  ('SA1F2', 'SA1', 'F2', '301', '2026-11-05', '08:10', 155, 30, 8444, 34131, null),
  ('SA1F2', 'SA1', 'F2', '302', '2026-11-05', '08:20', 155, 30, 8444, 34131, array[775.5, 700, 650, 600, 650, 700, 800, 900, 1000, 1100]::real[]),
  ('SA1F2', 'SA1', 'F2', '303', '2026-11-05', '08:30', 155, 30, 8444, 34131, array[0, 100, 200, 300, 400, 500, 600, 700, 800, 900]::real[]);

-- 4. ผู้มีสิทธิ์ LAB ------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"87000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is(public.app_lab_mdr_feed('F1', 'SA1')->'tests'->0->'start_torque', '0.25'::jsonb,
  'an F1 row returns the first value of its curve');
select is((select jsonb_agg(t->'start_torque' order by t->>'machine_id') from jsonb_array_elements(public.app_lab_mdr_feed('F2', 'SA1')->'tests') t),
  '[null, 775.5, 0]'::jsonb,
  'F2 rows: no curve gives null, an attached curve gives its first value (0 stays 0, not null)');
select ok(public.app_lab_mdr_feed('F2', 'SA1')->'tests'->0 ? 'start_torque',
  'a row without a curve still carries the start_torque key (as null)');
select is(jsonb_typeof((select t->'start_torque' from jsonb_array_elements(public.app_lab_mdr_feed('F2', 'SA1')->'tests') t where t->>'machine_id' = '301')),
  'null', 'the value for a row without a curve is a JSON null');

-- คีย์เดิมของแต่ละรายการยังอยู่ครบ (15 เดิม + start_torque + ห้าคีย์ล็อตของ 20270205010000_lab_mdr_batch_lot.sql + t100_s ของ 20270217010000_lab_mdr_t100.sql)
select ok(public.app_lab_mdr_feed('F1', 'SA1')->'tests'->0 ?& array[
  'id', 'machine_id', 'test_date', 'test_time', 'temperature_c', 'set_minutes', 'ml', 'mh',
  'ts1_s', 'ts2_s', 't50_s', 't90_s', 'vc1', 'vc2', 'result'],
  'all the existing keys of a test are still present');
select is((select count(*)::integer from jsonb_object_keys(public.app_lab_mdr_feed('F1', 'SA1')->'tests'->0)), 22,
  'a test carries the 15 existing keys plus start_torque, the five lot keys (20270205010000) and t100_s (20270217010000) and nothing else');
select ok(public.app_lab_mdr_feed('F1', 'SA1') ?& array['formulas', 'tests', 'curve_date', 'curves'], 'the top-level keys are unchanged');
select is(public.app_lab_mdr_feed('F1', 'SA1')->'tests'->0->>'machine_id', '201', 'the other values of the row are unchanged');
select is(jsonb_array_length(public.app_lab_mdr_feed('F1', 'SA1')->'curves'->0->'curve'), 12, 'the day curves still carry every point');
select is(public.app_lab_mdr_feed('F1', 'SA1')->'curves'->0->'curve'->0, '0.25'::jsonb, 'the first curve point equals start_torque');
select is(public.app_lab_mdr_feed('F1')->'tests', '[]'::jsonb, 'the overview still sends no tests');

-- 5. ผู้ไม่มีสิทธิ์ถูกปฏิเสธ -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"87000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_feed('F1', 'SA1') $$, 'NOT_AUTHORIZED', 'staff without LAB access still cannot read');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_feed('F1', 'SA1') $$, 'AUTH_REQUIRED', 'a call without a subject is still refused');
reset role;

set local role anon;
select throws_ok($$ select public.app_lab_mdr_feed('F1', 'SA1') $$, '42501', null, 'anon is refused by the grant');
reset role;

-- 6. admin ที่ปิดใช้งานแล้วเสียสิทธิ์ทันที ------------------------------------------------------
update public.employees set is_active = false where id = '50000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"87000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_feed('F1', 'SA1') $$, 'NOT_AUTHORIZED', 'an inactive admin immediately loses the right to read');
reset role;

select * from finish();
rollback;
