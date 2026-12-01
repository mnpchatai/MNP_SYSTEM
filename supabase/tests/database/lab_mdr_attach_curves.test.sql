-- ทดสอบการแนบกราฟแรงบิดของ F2 (20270117010000_lab_mdr_attach_curves.sql)
--   สิทธิ์: anon เรียกไม่ได้ staff/ไม่มี subject/ดูอย่างเดียว/admin ที่ปิดใช้งาน/โหมดทดสอบ ถูกปฏิเสธ ผู้มีสิทธิ์เขียน LAB แนบได้
--   โครงสร้าง: จำนวนรายการ ชื่อ F1 ID วันที่ จำนวนจุด ค่าที่ไม่ใช่ตัวเลข ค่านอกช่วง ปฏิเสธทั้งชุด (detail = ลำดับรายการ)
--   ผล: attached / already / short / mismatch / ambiguous / no_result ครบ ไม่เขียนทับ ไม่แตะคอลัมน์อื่น กราฟที่ขึ้นต้นด้วยจุดพุ่งยังผ่าน
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ของฟังก์ชัน -----------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_attach_curves(jsonb)', 'execute'), 'anon cannot attach curves');
select ok(has_function_privilege('authenticated', 'public.app_lab_mdr_attach_curves(jsonb)', 'execute'),
  'signed-in users reach the attach RPC (it checks LAB write access)');
select ok((select prosecdef from pg_proc where oid = 'public.app_lab_mdr_attach_curves(jsonb)'::regprocedure), 'attach RPC is security definer');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.app_lab_mdr_attach_curves(jsonb)'::regprocedure),
  'attach RPC pins an empty search_path');
select ok(not has_table_privilege('authenticated', 'public.lab_mdr_tests', 'update'), 'users still cannot update the table directly');

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('86000000-0000-0000-0000-000000000001', 'lab-attach-admin@mnp.local', '{}'::jsonb),
  ('86000000-0000-0000-0000-000000000002', 'lab-attach-staff@mnp.local', '{}'::jsonb),
  ('86000000-0000-0000-0000-000000000003', 'godgaz@pilot.mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '86000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '86000000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000003';
-- ดูอย่างเดียว: ID ในรายชื่อ private.lab_access_employee_nos (ตัวพิมพ์เล็กพิสูจน์ว่าเทียบแบบไม่สนตัวพิมพ์)
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('86000000-0000-0000-0000-000000000011', 'godgaz', 'ก็อด', 'แก๊ส', 'godgaz@pilot.mnp.local', 'QA',
   '10000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', '86000000-0000-0000-0000-000000000003');
select set_config('test.sbx_persona', (select id::text from public.employees where employee_no = 'SBX-RB-STAFF'), true);

-- 3. ข้อมูล: กราฟทดสอบ 61 จุด (Settime 1 นาที) ----------------------------------------------
--   a = ยางพองตัวปกติ: ต้นกราฟพุ่ง 70 ลงต่ำสุด 40 ที่วินาที 5 แล้วขึ้นถึง 95 (10 × 95 = MH 950)
--   n = ยางไม่พองตัว: จุดแรก 90 พุ่งสูงกว่าทุกจุดหลังจากนั้น ต่ำสุดครั้งแรก 30 ที่วินาที 60 (10 × 30 = MH 300 ส่วน 10 × max ทั้งกราฟ = 900 ไม่ตรง)
create temporary table cv_fixture as
select
  (select jsonb_agg(case when s < 5 then 70 - 6 * s when s = 5 then 40 else 40 + (s - 5) end order by s) from generate_series(0, 60) s) as a,
  (select jsonb_agg(case when s = 0 then 90 else 60 - s / 2 end order by s) from generate_series(0, 60) s) as n;
grant select on cv_fixture to authenticated;
create temporary table cv_result (r jsonb);
grant select, insert on cv_result to authenticated;
create function pg_temp.item(p_name text, p_date text, p_id text, p_curve jsonb) returns jsonb language sql
as $$ select jsonb_build_object('name', p_name, 'test_date', p_date, 'machine_id', p_id, 'curve', p_curve) $$;
grant execute on function pg_temp.item(text, text, text, jsonb) to authenticated;
-- รหัสข้อผิดพลาดและ detail ที่หน้าเว็บอ่าน (ลำดับของรายการที่ผิด)
create function pg_temp.failure_detail(p_items jsonb) returns text language plpgsql as $f$
begin
  perform public.app_lab_mdr_attach_curves(p_items);
  return 'no error';
exception when others then
  declare v_detail text;
  begin
    get stacked diagnostics v_detail = pg_exception_detail;
    return v_detail;
  end;
end;
$f$;
grant execute on function pg_temp.failure_detail(jsonb) to authenticated;

insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh) values
  ('A2004F2', 'A2004', 'F2', '111', '2026-11-03', '08:00', 155, 1, 400, 950),   -- แนบได้
  ('A2004F2', 'A2004', 'F2', '112', '2026-11-03', '08:01', 155, 1, 400, 950),   -- มีกราฟอยู่แล้ว
  ('A2004F2', 'A2004', 'F2', '113', '2026-11-03', '08:02', 155, 5, 400, 950),   -- เวลาทดสอบ 5 นาที: กราฟ 61 จุดสั้นเกิน
  ('A2004F2', 'A2004', 'F2', '114', '2026-11-03', '08:03', 155, 1, 400, 999),   -- MH ไม่ตรงกราฟ
  ('A2004F2', 'A2004', 'F2', '115', '2026-11-03', '08:04', 155, 1, 300, 300),   -- ไม่พองตัว กราฟขึ้นต้นด้วยจุดพุ่ง
  ('A2004F2', 'A2004', 'F2', '116', '2026-11-03', '08:10', 155, 1, 400, 950),   -- ชื่อ+วันที่+ID เดียวกัน สองเวลา
  ('A2004F2', 'A2004', 'F2', '116', '2026-11-03', '09:10', 155, 1, 400, 950),
  ('A2004F2', 'A2004', 'F2', '117', '2026-11-03', '08:05', 155, 1, 400, 950),   -- ใช้ทดสอบผู้ไม่มีสิทธิ์ (ต้องไม่ได้กราฟ)
  ('A2004F2', 'A2004', 'F2', '111', '2026-11-04', '08:00', 155, 1, 400, 950),   -- ID เดียวกัน คนละวัน (ต้องไม่โดน)
  ('AF2', 'A', 'F2', '0000', '2026-11-03', '08:06', 155, 1, 400, 950);          -- ID ขึ้นต้นด้วย 0
update public.lab_mdr_tests set curve = array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]::real[] where part = 'F2' and machine_id = '112';
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve)
values ('A2004F1', 'A2004', 'F1', '111', '2026-11-03', '07:00', 155, 1, 0, 59, (select array_agg(s::real order by s) from generate_series(0, 59) s));

select set_config('test.id111', (select id::text from public.lab_mdr_tests where part = 'F2' and machine_id = '111' and test_date = '2026-11-03'), true);
select set_config('test.id115', (select id::text from public.lab_mdr_tests where part = 'F2' and machine_id = '115'), true);
select set_config('test.id0000', (select id::text from public.lab_mdr_tests where part = 'F2' and machine_id = '0000'), true);
create temporary table cv_before as select id, to_jsonb(t) - 'curve' as j from public.lab_mdr_tests t;

-- 4. ผู้ไม่มีสิทธิ์ถูกปฏิเสธ และไม่มีอะไรถูกเขียน ----------------------------------------------
set local role anon;
select throws_ok($$ select public.app_lab_mdr_attach_curves('[]'::jsonb) $$, '42501', null, 'anon is refused by the grant');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '117', (select a from cv_fixture)))) $$,
  'AUTH_REQUIRED', 'a call without a subject is refused');
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '117', (select a from cv_fixture)))) $$,
  'NOT_AUTHORIZED', 'staff without LAB access cannot attach');
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select is(public.app_lab_access(), true, 'the view-only user can open MNP LAB');
select is(public.app_lab_can_write(), false, 'the view-only user cannot write in MNP LAB');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '117', (select a from cv_fixture)))) $$,
  'NOT_AUTHORIZED', 'a view-only LAB user cannot attach');
reset role;

-- โหมดทดสอบของ admin: แนบกราฟของจริงไม่ได้
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.sbx_persona')::uuid) $$, 'an admin enters the sandbox');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '117', (select a from cv_fixture)))) $$,
  'P0001', 'SANDBOX_MODULE_UNSUPPORTED', 'an admin in test mode cannot attach curves');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the sandbox');
reset role;

select is((select count(*) from public.lab_mdr_tests where part = 'F2' and curve is not null), 1::bigint,
  'refused calls attached nothing (only the pre-filled curve exists)');

-- 5. รูปแบบของคำขอและโครงสร้างผิด: ปฏิเสธทั้งชุด -----------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_attach_curves('[]'::jsonb) $$, 'LAB_MDR_INVALID_PAYLOAD', 'an empty call is refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves('{}'::jsonb) $$, 'LAB_MDR_INVALID_PAYLOAD', 'a payload that is not an array is refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(null) $$, 'LAB_MDR_INVALID_PAYLOAD', 'a null payload is refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves((select jsonb_agg(pg_temp.item('A2004F2', '2026-11-03', '117', a)) from cv_fixture, generate_series(1, 26))) $$,
  'LAB_MDR_INVALID_PAYLOAD', 'more than 25 curves per call refused');
select lives_ok($$ select public.app_lab_mdr_attach_curves((select jsonb_agg(pg_temp.item('A2004F2', '2026-11-03', '999', a)) from cv_fixture, generate_series(1, 25))) $$,
  'exactly 25 curves per call is accepted');
select throws_ok($$ select public.app_lab_mdr_attach_curves('[1]'::jsonb) $$, 'LAB_MDR_INVALID_CURVE', 'an item that is not an object refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F1', '2026-11-03', '111', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'an F1 name is refused (F1 curves come with the result file)');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A$0003', '2026-11-03', '111', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a name that does not end in F2 is refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('F2', '2026-11-03', '111', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a bare F2 without a formula is refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '11 1', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a machine id with a space is refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '1234567890123', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a machine id longer than 12 refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'an empty machine id refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-13-40', '111', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'an impossible date refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026/11/03', '111', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a date that is not YYYY-MM-DD refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '1999-12-31', '111', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a date before 2000 refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', to_char(current_date + 3, 'YYYY-MM-DD'), '111', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a date in the future refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '111', (select jsonb_agg(v) from generate_series(1, 9) v)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a curve of 9 points refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '111', (select jsonb_agg(100) from generate_series(1, 7202))))) $$,
  'LAB_MDR_INVALID_CURVE', 'a curve longer than 7,201 points refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '111', (select jsonb_agg(case when v = 4 then '"x"'::jsonb else to_jsonb(v) end) from generate_series(1, 12) v)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a curve with a non-number refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '111', (select jsonb_agg(case when v = 4 then 'null'::jsonb else to_jsonb(v) end) from generate_series(1, 12) v)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a curve with a null refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '111', (select jsonb_agg(case when v = 4 then 100001 else v end) from generate_series(1, 12) v)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a value above 100,000 refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '111', (select jsonb_agg(case when v = 4 then -101 else v end) from generate_series(1, 12) v)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a value below -100 refused');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(jsonb_build_object('name', 'A2004F2', 'test_date', '2026-11-03', 'machine_id', 111, 'curve', (select a from cv_fixture)))) $$,
  'LAB_MDR_INVALID_CURVE', 'a machine id sent as a number refused (ids are text)');
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(jsonb_build_object('name', 'A2004F2', 'test_date', '2026-11-03', 'machine_id', '111'))) $$,
  'LAB_MDR_INVALID_CURVE', 'an item without a curve refused');
-- รายการที่ 1 ถูกต้อง รายการที่ 2 ผิด: ปฏิเสธทั้งชุด บอกลำดับ 2 และรายการที่ 1 ไม่ถูกแนบ
select is(pg_temp.failure_detail(jsonb_build_array(
    pg_temp.item('A2004F2', '2026-11-03', '111', (select a from cv_fixture)),
    pg_temp.item('A2004F1', '2026-11-03', '111', (select a from cv_fixture)))),
  '2', 'a rejected call reports the 1-based index of the bad item');
reset role;
select is((select curve from public.lab_mdr_tests where id = current_setting('test.id111')::bigint), null::real[],
  'a rejected call attached nothing, not even the valid item before the bad one');

-- 6. แนบกราฟ: ผลต่อรายการครบทุกแบบในการเรียกเดียว ---------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into cv_result
select public.app_lab_mdr_attach_curves(jsonb_build_array(
  pg_temp.item('A2004F2', '2026-11-03', '111', a),
  pg_temp.item('A2004F2', '2026-11-03', '112', a),
  pg_temp.item('A2004F2', '2026-11-03', '113', a),
  pg_temp.item('A2004F2', '2026-11-03', '114', a),
  pg_temp.item('A2004F2', '2026-11-03', '115', n),
  pg_temp.item('A2004F2', '2026-11-03', '116', a),
  pg_temp.item('A2004F2', '2026-11-03', '999', a)
)) from cv_fixture;
select is((select r - 'items' from cv_result),
  '{"received":7,"attached":2,"already":1,"no_result":1,"ambiguous":1,"short":1,"mismatch":1}'::jsonb,
  'one count per outcome');
select is((select r->'items' from cv_result),
  '[{"index":1,"outcome":"attached"},{"index":2,"outcome":"already"},{"index":3,"outcome":"short"},{"index":4,"outcome":"mismatch"},
    {"index":5,"outcome":"attached"},{"index":6,"outcome":"ambiguous"},{"index":7,"outcome":"no_result"}]'::jsonb,
  'each item reports its outcome in input order (1-based)');
reset role;

select is((select cardinality(curve) from public.lab_mdr_tests where id = current_setting('test.id111')::bigint), 61, 'the matching row got the whole curve');
select is((select curve[6] from public.lab_mdr_tests where id = current_setting('test.id111')::bigint), 40::real, 'values are stored as they are in the file (no scaling)');
select is((select cardinality(curve) from public.lab_mdr_tests where id = current_setting('test.id115')::bigint), 61,
  'a did-not-swell curve that starts with a spike above MH passes the rule');
select is((select curve[1] from public.lab_mdr_tests where id = current_setting('test.id115')::bigint), 90::real, 'the spike point is kept');
select is((select curve from public.lab_mdr_tests where part = 'F2' and machine_id = '112'), array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]::real[],
  'a row that already had a curve is left unchanged');
select is((select count(*) from public.lab_mdr_tests where part = 'F2' and machine_id = '113' and curve is null), 1::bigint, 'a curve shorter than the test time is not attached');
select is((select count(*) from public.lab_mdr_tests where part = 'F2' and machine_id = '114' and curve is null), 1::bigint, 'a curve that does not agree with MH is not attached');
select is((select count(*) from public.lab_mdr_tests where part = 'F2' and machine_id = '116' and curve is not null), 0::bigint, 'an ambiguous match writes to neither row');
select is((select count(*) from public.lab_mdr_tests where part = 'F2' and machine_id = '111' and test_date = '2026-11-04' and curve is null), 1::bigint,
  'the same name and ID on another day is not touched');
select is((select count(*) from public.lab_mdr_tests where part = 'F2' and machine_id = '117' and curve is null), 1::bigint, 'rows of refused calls stay without a curve');
select is((select count(*) from public.lab_mdr_tests t join cv_before b using (id) where (to_jsonb(t) - 'curve') is distinct from b.j), 0::bigint,
  'no column other than curve changed on any row');
select is((select count(*) from public.lab_mdr_tests), (select count(*) from cv_before), 'no row was added or removed');
select is((select count(*) from public.audit_logs where entity_type = 'lab_mdr_tests' and action = 'LAB_MDR_ATTACH_CURVES'), 1::bigint,
  'one audit row for the call that attached curves');
select is((select jsonb_array_length(metadata->'test_ids') from public.audit_logs where action = 'LAB_MDR_ATTACH_CURVES'), 2, 'the audit row lists the rows that got a curve');
select is((select metadata->>'attached' from public.audit_logs where action = 'LAB_MDR_ATTACH_CURVES'), '2', 'the audit row carries the counts');
select is((select actor_id from public.audit_logs where action = 'LAB_MDR_ATTACH_CURVES'), '50000000-0000-0000-0000-000000000001'::uuid, 'the audit row names the actor');

-- 7. ส่งซ้ำ: ไม่เขียนทับ ไม่มี audit เพิ่ม · ID ขึ้นต้นด้วย 0 · ผ่าน app_lab_mdr_curves ----------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(public.app_lab_mdr_attach_curves(jsonb_build_array(
    pg_temp.item('A2004F2', '2026-11-03', '111', (select n from cv_fixture)),
    pg_temp.item('A2004F2', '2026-11-03', '115', (select a from cv_fixture)))),
  '{"received":2,"attached":0,"already":2,"no_result":0,"ambiguous":0,"short":0,"mismatch":0,
    "items":[{"index":1,"outcome":"already"},{"index":2,"outcome":"already"}]}'::jsonb,
  'sending again (even different values) never overwrites a stored curve');
select is((public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('AF2', '2026-11-03', '0000', (select a from cv_fixture)))))->>'attached', '1',
  'an id with leading zeros matches as text');
select is(public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('AF2', '2026-11-03', '0', (select a from cv_fixture))))->'items'->0->>'outcome', 'no_result',
  'the id 0 is not the id 0000');
select is(public.app_lab_mdr_attach_curves(jsonb_build_array(
    pg_temp.item('A2004F2', '2026-11-03', '111', (select a from cv_fixture)),
    pg_temp.item('A2004F2', '2026-11-03', '111', (select a from cv_fixture))))->>'already', '2',
  'the same file twice in one call attaches nothing the second time');

select is(jsonb_array_length(public.app_lab_mdr_curves('F2', 'A2004', '2026-11-03', '2026-11-03')->'curves'), 3,
  'the F2 curves RPC returns the attached curves (111, 112, 115)');
select is(public.app_lab_mdr_curves('F2', 'A2004', '2026-11-03', '2026-11-03')->>'step', '1', 'one day keeps every second');
select is((select c->'curve'->>5 from jsonb_array_elements(public.app_lab_mdr_curves('F2', 'A2004', '2026-11-03', '2026-11-03')->'curves') c
           where (c->>'id')::bigint = current_setting('test.id111')::bigint), '40', 'the attached curve is readable through app_lab_mdr_curves');
select is((public.app_lab_mdr_feed('F2', 'A2004', '2026-11-03')->'curves'->0->'curve'->>0) is not null, true, 'the feed also sends curves of F2 rows that have one');
reset role;

select is((select count(*) from public.audit_logs where action = 'LAB_MDR_ATTACH_CURVES'), 2::bigint,
  'calls that attach nothing write no audit row (one more only for the AF2 attach)');

-- 7b. ขอบของความคลาดเคลื่อน 0.5 หน่วยของหัวไฟล์ (กราฟ a สูงสุด 95 = 950): ต่าง 0.4 และ 0.5 พอดีแนบ ต่าง 0.6 เป็น mismatch
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh) values
  ('BF2', 'B', 'F2', '120', '2026-11-03', '08:20', 155, 1, 400, 950.4),
  ('BF2', 'B', 'F2', '121', '2026-11-03', '08:21', 155, 1, 400, 950.5),
  ('BF2', 'B', 'F2', '122', '2026-11-03', '08:22', 155, 1, 400, 950.6);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select jsonb_agg(i->>'outcome' order by (i->>'index')::int)
           from jsonb_array_elements(public.app_lab_mdr_attach_curves(jsonb_build_array(
             pg_temp.item('BF2', '2026-11-03', '120', (select a from cv_fixture)),
             pg_temp.item('BF2', '2026-11-03', '121', (select a from cv_fixture)),
             pg_temp.item('BF2', '2026-11-03', '122', (select a from cv_fixture))))->'items') i),
  '["attached","attached","mismatch"]'::jsonb,
  'the MH tolerance is 0.5: a difference of 0.4 or exactly 0.5 attaches, 0.6 is a mismatch');
reset role;

-- 8. admin ที่ปิดใช้งานแล้วเสียสิทธิ์ทันที ------------------------------------------------------
update public.employees set is_active = false where id = '50000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"86000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_attach_curves(jsonb_build_array(pg_temp.item('A2004F2', '2026-11-03', '117', (select a from cv_fixture)))) $$,
  'NOT_AUTHORIZED', 'an inactive admin immediately loses the right to attach');
reset role;

select * from finish();
rollback;
