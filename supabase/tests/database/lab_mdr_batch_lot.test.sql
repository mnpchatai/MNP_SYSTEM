-- ทดสอบการบันทึกล็อตการผลิตของการทดสอบ MDR (20270205010000_lab_mdr_batch_lot.sql)
--   สิทธิ์: anon เรียกไม่ได้ ไม่มี subject/staff/ดูอย่างเดียว/โหมดทดสอบ ถูกปฏิเสธ ผู้มีสิทธิ์เขียน LAB บันทึกได้
--   โครงสร้าง: จำนวนรายการ ชนิดของแต่ละช่อง ชื่อ วันที่ไม่มีจริง วันที่ในอนาคต เวลา ID ชื่อไฟล์ ปฏิเสธทั้งชุด (detail = ลำดับรายการ)
--   ผล: set / unchanged / conflict / แทนที่ / no_result / ambiguous / เลือกแถวด้วย ID ของรายงาน / id_differs ประวัติไม่เกิน 20 รายการ
--   ตาราง: กติกาของคอลัมน์ล็อต · feed: ห้าคีย์ใหม่ คีย์เดิมครบ · machine_id และคอลัมน์ผลเดิมไม่ถูกแตะ
--   ข้อมูลทั้งหมดเป็นข้อมูลสมมติ (สูตร T000x) ไม่ใช่ค่าจริงของ LAB
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ของฟังก์ชัน -----------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_set_lots(jsonb,boolean)', 'execute'), 'anon cannot set lots');
select ok(has_function_privilege('authenticated', 'public.app_lab_mdr_set_lots(jsonb,boolean)', 'execute'),
  'signed-in users reach the set-lots RPC (it checks LAB write access)');
select ok((select prosecdef from pg_proc where oid = 'public.app_lab_mdr_set_lots(jsonb,boolean)'::regprocedure), 'set-lots RPC is security definer');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.app_lab_mdr_set_lots(jsonb,boolean)'::regprocedure),
  'set-lots RPC pins an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_feed(text,text,date)', 'execute'), 'anon still cannot read the feed');
select ok(has_function_privilege('authenticated', 'public.app_lab_mdr_feed(text,text,date)', 'execute'), 'signed-in users still reach the feed');
select ok((select prosecdef and provolatile = 's' and proconfig @> array['search_path=""']
           from pg_proc where oid = 'public.app_lab_mdr_feed(text,text,date)'::regprocedure),
  'the feed is still stable, security definer, with an empty search_path');
select ok(not has_table_privilege('authenticated', 'public.lab_mdr_tests', 'update'), 'users still cannot update the table directly');
select is((select count(*) from pg_constraint where conrelid = 'public.lab_mdr_tests'::regclass and convalidated
           and conname in ('lab_mdr_tests_lot_parts', 'lab_mdr_tests_lot_set', 'lab_mdr_tests_lot_parts_need_date', 'lab_mdr_tests_lot_history')),
  4::bigint, 'the four lot table checks exist and are validated');

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8b000000-0000-0000-0000-000000000001', 'lab-lot-admin@mnp.local', '{}'::jsonb),
  ('8b000000-0000-0000-0000-000000000002', 'lab-lot-staff@mnp.local', '{}'::jsonb),
  ('8b000000-0000-0000-0000-000000000003', 'godgaz@pilot.mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '8b000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '8b000000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000003';
-- ดูอย่างเดียว: ID ในรายชื่อ private.lab_access_employee_nos
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8b000000-0000-0000-0000-000000000011', 'godgaz', 'ก็อด', 'แก๊ส', 'godgaz@pilot.mnp.local', 'QA',
   '10000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', '8b000000-0000-0000-0000-000000000003');
select set_config('test.sbx_persona', (select id::text from public.employees where employee_no = 'SBX-RB-STAFF'), true);

-- 3. ข้อมูล (ใส่ตรงด้วยผู้ใช้ฐานข้อมูล) ---------------------------------------------------------
--   121 = แถวใหม่ (ID 3 หลัก) · 0000 และ 130 = ID ไม่ใช่ 3 หลัก 1–9 · 211 = ลำดับ unchanged/set/conflict/replace
--   311 + 312 = ชื่อ + วันที่ + เวลาเดียวกัน คนละ machine_id · 411 = ประวัติเกิน 20 รายการ
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, curve) values
  ('T0001F1', 'T0001', 'F1', '121', '2026-11-10', '08:00', 155, 1, 1, 10, array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]::real[]);
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh) values
  ('T0001F2', 'T0001', 'F2', '0000', '2026-11-10', '08:30', 155, 1, 100, 900),
  ('T0001F2', 'T0001', 'F2', '130', '2026-11-10', '09:00', 155, 1, 100, 900),
  ('T0003F2', 'T0003', 'F2', '211', '2026-11-10', '08:00', 155, 1, 100, 900),
  ('T0004F2', 'T0004', 'F2', '311', '2026-11-10', '10:00', 155, 1, 100, 900),
  ('T0004F2', 'T0004', 'F2', '312', '2026-11-10', '10:00', 155, 1, 100, 900),
  ('T0005F2', 'T0005', 'F2', '411', '2026-11-10', '08:00', 155, 1, 100, 900);
select set_config('test.r121', (select id::text from public.lab_mdr_tests where machine_id = '121'), true);
select set_config('test.r0000', (select id::text from public.lab_mdr_tests where machine_id = '0000'), true);
select set_config('test.r130', (select id::text from public.lab_mdr_tests where machine_id = '130'), true);
select set_config('test.r211', (select id::text from public.lab_mdr_tests where machine_id = '211'), true);
select set_config('test.r311', (select id::text from public.lab_mdr_tests where machine_id = '311'), true);
select set_config('test.r312', (select id::text from public.lab_mdr_tests where machine_id = '312'), true);
select set_config('test.r411', (select id::text from public.lab_mdr_tests where machine_id = '411'), true);
-- ทุกคอลัมน์ที่ไม่ใช่ของล็อต ก่อนเรียก RPC (ต้องเหมือนเดิมตอนจบ)
create temporary table lot_before as
select id, to_jsonb(t) - array['production_date', 'lot_mill', 'lot_strand', 'lot_specimen', 'lot_report_id',
                              'lot_source_file', 'lot_set_by', 'lot_set_at', 'lot_history'] as j
from public.lab_mdr_tests t;
select is((select count(*) from public.lab_mdr_tests where production_date is null and lot_history = '[]'::jsonb and lot_set_at is null),
  (select count(*) from public.lab_mdr_tests), 'rows without a lot have null lot columns and an empty history');

create temporary table lot_result (step text, r jsonb);
grant select, insert on lot_result to authenticated;
create function pg_temp.lot(p_name text, p_date text, p_time text, p_report text, p_prod text, p_src text default 'T0001 5-11-26.xls')
returns jsonb language sql
as $$ select jsonb_build_object('name', p_name, 'test_date', p_date, 'test_time', p_time, 'report_id', p_report,
                                'production_date', p_prod, 'source_file', p_src) $$;
grant execute on function pg_temp.lot(text, text, text, text, text, text) to authenticated;
-- รายการที่ถูกต้องและตรงกับแถว 121 (ถ้าถูกเขียน การทดสอบ "ไม่มีอะไรถูกเขียน" จะจับได้)
create function pg_temp.good() returns jsonb language sql
as $$ select pg_temp.lot('T0001F1', '2026-11-10', '08:00', '121', '2026-11-05') $$;
grant execute on function pg_temp.good() to authenticated;
-- รหัสข้อผิดพลาดและ detail ที่หน้าเว็บอ่าน
create function pg_temp.failure(p_rows jsonb) returns text language plpgsql as $f$
declare
  v_message text;
  v_detail text;
begin
  perform public.app_lab_mdr_set_lots(p_rows);
  return 'no error';
exception when others then
  get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
  return v_message || '|' || coalesce(v_detail, '');
end;
$f$;
grant execute on function pg_temp.failure(jsonb) to authenticated;
-- รายการถูกที่ลำดับ 1 รายการผิดที่ลำดับ 2
create function pg_temp.bad2(p_bad jsonb) returns text language sql
as $$ select pg_temp.failure(jsonb_build_array(pg_temp.good(), p_bad)) $$;
grant execute on function pg_temp.bad2(jsonb) to authenticated;

-- 4. ผู้ไม่มีสิทธิ์ถูกปฏิเสธ -----------------------------------------------------------------
set local role anon;
select throws_ok($$ select public.app_lab_mdr_set_lots('[]'::jsonb) $$, '42501', null, 'anon is refused by the grant');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.good())) $$, 'AUTH_REQUIRED', 'a call without a subject is refused');
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.good())) $$, 'NOT_AUTHORIZED', 'staff without LAB access cannot set lots');
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select is(public.app_lab_access(), true, 'the view-only user can open MNP LAB');
select is(public.app_lab_can_write(), false, 'the view-only user cannot write in MNP LAB');
select throws_ok($$ select public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.good())) $$, 'NOT_AUTHORIZED', 'a view-only LAB user cannot set lots');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.sbx_persona')::uuid) $$, 'an admin enters the sandbox');
select throws_ok($$ select public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.good())) $$,
  'P0001', 'SANDBOX_MODULE_UNSUPPORTED', 'an admin in test mode cannot set lots');
select throws_ok($$ select public.app_lab_mdr_set_lots('{}'::jsonb) $$,
  'P0001', 'SANDBOX_MODULE_UNSUPPORTED', 'the sandbox check comes before the payload check');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the sandbox');
reset role;

select is((select count(*) from public.lab_mdr_tests where production_date is not null), 0::bigint, 'refused calls wrote nothing');

-- 5. รูปแบบของคำขอและรายการผิด: ปฏิเสธทั้งชุด ---------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_set_lots('{}'::jsonb) $$, 'LAB_MDR_INVALID_PAYLOAD', 'a payload that is not an array is refused');
select throws_ok($$ select public.app_lab_mdr_set_lots('"x"'::jsonb) $$, 'LAB_MDR_INVALID_PAYLOAD', 'a string payload is refused');
select throws_ok($$ select public.app_lab_mdr_set_lots(null) $$, 'LAB_MDR_INVALID_PAYLOAD', 'a null payload is refused');
select throws_ok($$ select public.app_lab_mdr_set_lots('[]'::jsonb) $$, 'LAB_MDR_INVALID_PAYLOAD', 'an empty call is refused');
select throws_ok($$ select public.app_lab_mdr_set_lots((select jsonb_agg(pg_temp.lot('T0009F2', '2026-11-10', '11:00', '111', '2026-11-05')) from generate_series(1, 26))) $$,
  'LAB_MDR_INVALID_PAYLOAD', 'more than 25 rows per call refused');
select is(public.app_lab_mdr_set_lots((select jsonb_agg(pg_temp.lot('T0009F2', '2026-11-10', '11:00', '111', '2026-11-05')) from generate_series(1, 25)))->>'no_result',
  '25', 'exactly 25 rows per call is accepted');

select is(pg_temp.bad2('1'::jsonb), 'LAB_MDR_INVALID_LOT|2', 'an item that is not an object is refused with its index');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{name}', '5')), 'LAB_MDR_INVALID_LOT|2', 'a name sent as a number refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_date}', '20261110')), 'LAB_MDR_INVALID_LOT|2', 'a test date sent as a number refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_time}', '800')), 'LAB_MDR_INVALID_LOT|2', 'a test time sent as a number refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{report_id}', '121')), 'LAB_MDR_INVALID_LOT|2', 'a report id sent as a number refused (ids are text)');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{production_date}', 'null')), 'LAB_MDR_INVALID_LOT|2', 'a null production date refused');
select is(pg_temp.bad2(pg_temp.good() - 'source_file'), 'LAB_MDR_INVALID_LOT|2', 'an item without a source file refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{name}', '"T0001F3"')), 'LAB_MDR_INVALID_LOT|2', 'a name that does not end in F1/F2 refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{name}', '"T 0001F1"')), 'LAB_MDR_INVALID_LOT|2', 'a name with a space inside refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{name}', '"F1"')), 'LAB_MDR_INVALID_LOT|2', 'a bare F1 without a formula refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_date}', '"2026-02-30"')), 'LAB_MDR_INVALID_LOT|2', 'an impossible test date (30 February) refused, not a raw error');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{production_date}', '"2026-02-30"')), 'LAB_MDR_INVALID_LOT|2', 'an impossible production date refused, not a raw error');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{production_date}', '"2026-13-01"')), 'LAB_MDR_INVALID_LOT|2', 'a production date in month 13 refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_date}', '"2026/11/10"')), 'LAB_MDR_INVALID_LOT|2', 'a test date that is not YYYY-MM-DD refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{production_date}', '"5-11-26"')), 'LAB_MDR_INVALID_LOT|2', 'a production date that is not YYYY-MM-DD refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{production_date}', '"1999-12-31"')), 'LAB_MDR_INVALID_LOT|2', 'a production date before 2000 refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_date}', to_jsonb(to_char(current_date + 2, 'YYYY-MM-DD')))), 'LAB_MDR_INVALID_LOT|2',
  'a test date after tomorrow refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{production_date}', to_jsonb(to_char(current_date + 2, 'YYYY-MM-DD')))), 'LAB_MDR_INVALID_LOT|2',
  'a production date after tomorrow refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_time}', '"24:00"')), 'LAB_MDR_INVALID_LOT|2', 'the time 24:00 refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_time}', '"12:60"')), 'LAB_MDR_INVALID_LOT|2', 'minute 60 refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_time}', '"8:5"')), 'LAB_MDR_INVALID_LOT|2', 'a one-digit minute refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{test_time}', '"08:00:00"')), 'LAB_MDR_INVALID_LOT|2', 'a time with seconds refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{report_id}', '""')), 'LAB_MDR_INVALID_LOT|2', 'an empty report id refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{report_id}', '"12 1"')), 'LAB_MDR_INVALID_LOT|2', 'a report id with a space refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{report_id}', '"1234567890123"')), 'LAB_MDR_INVALID_LOT|2', 'a report id longer than 12 refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{report_id}', '"12-1"')), 'LAB_MDR_INVALID_LOT|2', 'a report id with a dash refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{source_file}', '""')), 'LAB_MDR_INVALID_LOT|2', 'an empty source file refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{source_file}', '"   "')), 'LAB_MDR_INVALID_LOT|2', 'a blank source file refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{source_file}', to_jsonb(repeat('x', 201)))), 'LAB_MDR_INVALID_LOT|2', 'a source file over 200 characters refused');
select is(pg_temp.bad2(jsonb_set(pg_temp.good(), '{source_file}', to_jsonb('a' || chr(9) || 'b.xls'))), 'LAB_MDR_INVALID_LOT|2',
  'a source file with a control character refused');
select is(pg_temp.failure(jsonb_build_array(jsonb_set(pg_temp.good(), '{test_time}', '"99:99"'))), 'LAB_MDR_INVALID_LOT|1',
  'the index is 1-based (a bad first item reports 1)');
-- ขอบที่ต้องผ่าน (ไม่มีแถวตรง จึงไม่เขียนอะไร)
select is(public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0009F2', to_char(current_date + 1, 'YYYY-MM-DD'), '23:59', 'A1',
    to_char(current_date + 1, 'YYYY-MM-DD'), '  ' || repeat('x', 200) || '  ')))->'items'->0->>'outcome',
  'no_result', 'tomorrow, 23:59, a letter id and a 200-character source file (after trimming) are accepted');
reset role;

select is((select count(*) from public.lab_mdr_tests where production_date is not null), 0::bigint,
  'rejected calls wrote nothing, not even the valid item before the bad one');
select is((select count(*) from public.audit_logs where action = 'LAB_MDR_SET_LOTS'), 0::bigint, 'calls that set nothing write no audit row');

-- 6. หนึ่งการเรียก: set / no_result / ambiguous / id_differs ------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into lot_result
select 'A', public.app_lab_mdr_set_lots(jsonb_build_array(
  pg_temp.lot('T0001F1', '2026-11-10', '08:00', '121', '2026-11-05'),
  pg_temp.lot('T0001F2', '2026-11-10', '08:30', '0000', '2026-11-05', '  T0001 5-11-26.xls  '),
  pg_temp.lot('T0001F2', '2026-11-10', '9:00', '120', '2026-11-05'),
  pg_temp.lot('T0009F2', '2026-11-10', '11:00', '111', '2026-11-05'),
  pg_temp.lot('T0004F2', '2026-11-10', '10:00', '313', '2026-11-05'),
  pg_temp.lot(' T0003F2 ', '2026-11-10', '08:00', '211', '2026-11-01', 'T0003 1-11-26.xls')));
select is((select r - 'items' from lot_result where step = 'A'),
  '{"received":6,"set":4,"unchanged":0,"no_result":1,"ambiguous":1,"conflict":0}'::jsonb, 'one count per outcome');
select is((select r->'items'->0 from lot_result where step = 'A'),
  jsonb_build_object('index', 1, 'outcome', 'set', 'test_id', current_setting('test.r121')::bigint, 'machine_id', '121',
                     'id_differs', false, 'stored_production_date', null::text),
  'a fresh row is set and the item names the row and its machine id');
select is((select r->'items'->1->>'outcome' || '/' || (r->'items'->1->>'id_differs') from lot_result where step = 'A'), 'set/false',
  'the id 0000 matches the machine id 0000 as text');
select is((select r->'items'->2 from lot_result where step = 'A'),
  jsonb_build_object('index', 3, 'outcome', 'set', 'test_id', current_setting('test.r130')::bigint, 'machine_id', '130',
                     'id_differs', true, 'stored_production_date', null::text),
  'a single match with another machine id is set and flagged id_differs (H:MM time accepted)');
select is((select r->'items'->3 from lot_result where step = 'A'),
  '{"index":4,"outcome":"no_result","test_id":null,"machine_id":null,"id_differs":false,"stored_production_date":null}'::jsonb,
  'a report row without a stored test is no_result');
select is((select r->'items'->4 from lot_result where step = 'A'),
  '{"index":5,"outcome":"ambiguous","test_id":null,"machine_id":null,"id_differs":false,"stored_production_date":null}'::jsonb,
  'two rows at the same name/date/time and a report id matching neither is ambiguous');
select is((select r->'items'->5->>'outcome' from lot_result where step = 'A'), 'set', 'the name is trimmed before matching');
reset role;

select is((select jsonb_build_object('d', production_date, 'm', lot_mill, 's', lot_strand, 'p', lot_specimen, 'id', lot_report_id,
                                     'src', lot_source_file, 'by', lot_set_by, 'h', lot_history)
           from public.lab_mdr_tests where id = current_setting('test.r121')::bigint),
  jsonb_build_object('d', '2026-11-05', 'm', 1, 's', 2, 'p', 1, 'id', '121', 'src', 'T0001 5-11-26.xls',
                     'by', '50000000-0000-0000-0000-000000000001', 'h', '[]'::jsonb),
  'the three digits of the report id become mill, strand and specimen; the setter is recorded; no history on a first set');
select ok((select lot_set_at is not null from public.lab_mdr_tests where id = current_setting('test.r121')::bigint), 'the time of setting is recorded');
select is((select jsonb_build_object('d', production_date, 'm', lot_mill, 's', lot_strand, 'p', lot_specimen, 'id', lot_report_id, 'src', lot_source_file)
           from public.lab_mdr_tests where id = current_setting('test.r0000')::bigint),
  '{"d":"2026-11-05","m":null,"s":null,"p":null,"id":"0000","src":"T0001 5-11-26.xls"}'::jsonb,
  'a report id 0000 stores the production date with no mill/strand/specimen; the source file is trimmed');
select is((select jsonb_build_object('machine', machine_id, 'd', production_date, 'm', lot_mill, 's', lot_strand, 'p', lot_specimen, 'id', lot_report_id)
           from public.lab_mdr_tests where id = current_setting('test.r130')::bigint),
  '{"machine":"130","d":"2026-11-05","m":null,"s":null,"p":null,"id":"120"}'::jsonb,
  'a report id 120 (contains 0) stores no digits, and machine_id keeps what the machine wrote');
select is((select count(*) from public.lab_mdr_tests where test_name = 'T0004F2' and production_date is null), 2::bigint,
  'an ambiguous match writes to neither row');
select is((select jsonb_build_object('m', lot_mill, 's', lot_strand, 'p', lot_specimen) from public.lab_mdr_tests where id = current_setting('test.r211')::bigint),
  '{"m":2,"s":1,"p":1}'::jsonb, 'the trimmed name found its row');
select is((select count(*) from public.audit_logs where action = 'LAB_MDR_SET_LOTS'), 1::bigint, 'one audit row for the call that set lots');
select is((select metadata - 'test_ids' from public.audit_logs where action = 'LAB_MDR_SET_LOTS'),
  '{"received":6,"set":4,"unchanged":0,"no_result":1,"ambiguous":1,"conflict":0,"replace":false}'::jsonb,
  'the audit row carries the counts and the replace flag');
select is((select array_agg(v::bigint order by v::bigint) from public.audit_logs a, jsonb_array_elements_text(a.metadata->'test_ids') v
           where a.action = 'LAB_MDR_SET_LOTS'),
  (select array_agg(id order by id) from public.lab_mdr_tests where machine_id in ('121', '0000', '130', '211')),
  'the audit row lists exactly the rows written');
select is((select actor_id::text || '/' || entity_type from public.audit_logs where action = 'LAB_MDR_SET_LOTS'),
  '50000000-0000-0000-0000-000000000001/lab_mdr_tests', 'the audit row names the actor and the table');

-- 7. ID ของรายงานเลือกแถวเมื่อมีหลายแถว ------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0004F2', '2026-11-10', '10:00', '312', '2026-11-05')))->'items'->0,
  jsonb_build_object('index', 1, 'outcome', 'set', 'test_id', current_setting('test.r312')::bigint, 'machine_id', '312',
                     'id_differs', false, 'stored_production_date', null::text),
  'with two rows at the same name/date/time the report id picks the row with that machine id');
reset role;
select is((select jsonb_build_object('m', lot_mill, 's', lot_strand, 'p', lot_specimen) from public.lab_mdr_tests where id = current_setting('test.r312')::bigint),
  '{"m":3,"s":1,"p":2}'::jsonb, 'the picked row got its lot');
select is((select production_date from public.lab_mdr_tests where id = current_setting('test.r311')::bigint), null::date, 'the other row is untouched');

-- 8. unchanged / ID ต่างในวันผลิตเดิม / conflict / replace บนแถว 211 ------------------------------
update public.lab_mdr_tests set lot_set_at = '2026-11-01 08:00:00+07' where id = current_setting('test.r211')::bigint;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0003F2', '2026-11-10', '08:00', '211', '2026-11-01', 'T0003 other.xls'))),
  jsonb_build_object('received', 1, 'set', 0, 'unchanged', 1, 'no_result', 0, 'ambiguous', 0, 'conflict', 0,
    'items', jsonb_build_array(jsonb_build_object('index', 1, 'outcome', 'unchanged', 'test_id', current_setting('test.r211')::bigint,
                                                  'machine_id', '211', 'id_differs', false, 'stored_production_date', null::text))),
  'the same production date and report id again is unchanged');
reset role;
select is((select jsonb_build_object('src', lot_source_file, 'at', lot_set_at = '2026-11-01 08:00:00+07'::timestamptz, 'h', lot_history)
           from public.lab_mdr_tests where id = current_setting('test.r211')::bigint),
  '{"src":"T0003 1-11-26.xls","at":true,"h":[]}'::jsonb, 'unchanged writes nothing: source file, time of setting and history stay');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0003F2', '2026-11-10', '08:00', '212', '2026-11-01', 'T0003 1-11-26 2.xls')))->'items'->0,
  jsonb_build_object('index', 1, 'outcome', 'set', 'test_id', current_setting('test.r211')::bigint, 'machine_id', '211',
                     'id_differs', true, 'stored_production_date', null::text),
  'the same production date with another report id is set');
reset role;
select is((select jsonb_build_object('machine', machine_id, 'd', production_date, 'id', lot_report_id, 'm', lot_mill, 's', lot_strand, 'p', lot_specimen,
                                     'src', lot_source_file, 'new_at', lot_set_at <> '2026-11-01 08:00:00+07'::timestamptz, 'n', jsonb_array_length(lot_history))
           from public.lab_mdr_tests where id = current_setting('test.r211')::bigint),
  '{"machine":"211","d":"2026-11-01","id":"212","m":2,"s":1,"p":2,"src":"T0003 1-11-26 2.xls","new_at":true,"n":1}'::jsonb,
  'the new report id and source file are stored, machine_id stays, and one history entry is added');
select is((select (lot_history->0) - 'set_at' - 'replaced_at' from public.lab_mdr_tests where id = current_setting('test.r211')::bigint),
  '{"production_date":"2026-11-01","report_id":"211","source_file":"T0003 1-11-26.xls",
    "set_by":"50000000-0000-0000-0000-000000000001","replaced_by":"50000000-0000-0000-0000-000000000001"}'::jsonb,
  'the history entry keeps the old values and who replaced them');
select ok((select (lot_history->0->>'set_at')::timestamptz = '2026-11-01 08:00:00+07'::timestamptz and lot_history->0->>'replaced_at' is not null
           from public.lab_mdr_tests where id = current_setting('test.r211')::bigint),
  'the history entry keeps the old time of setting and records when it was replaced');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0003F2', '2026-11-10', '08:00', '212', '2026-11-02', 'T0003 2-11-26.xls'))),
  jsonb_build_object('received', 1, 'set', 0, 'unchanged', 0, 'no_result', 0, 'ambiguous', 0, 'conflict', 1,
    'items', jsonb_build_array(jsonb_build_object('index', 1, 'outcome', 'conflict', 'test_id', current_setting('test.r211')::bigint,
                                                  'machine_id', '211', 'id_differs', true, 'stored_production_date', '2026-11-01'))),
  'another production date without replace is a conflict that returns the stored date');
select is(public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0003F2', '2026-11-10', '08:00', '212', '2026-11-02', 'T0003 2-11-26.xls')), null)->'items'->0->>'outcome',
  'conflict', 'a null replace flag counts as false');
reset role;
select is((select jsonb_build_object('d', production_date, 'id', lot_report_id, 'src', lot_source_file, 'n', jsonb_array_length(lot_history))
           from public.lab_mdr_tests where id = current_setting('test.r211')::bigint),
  '{"d":"2026-11-01","id":"212","src":"T0003 1-11-26 2.xls","n":1}'::jsonb, 'a conflict changes nothing');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0003F2', '2026-11-10', '08:00', '213', '2026-11-02', 'T0003 2-11-26.xls')), true)->'items'->0->>'outcome',
  'set', 'replace overwrites another production date');
reset role;
select is((select jsonb_build_object('machine', machine_id, 'd', production_date, 'id', lot_report_id, 'm', lot_mill, 's', lot_strand, 'p', lot_specimen,
                                     'src', lot_source_file, 'h', jsonb_path_query_array(lot_history, '$[*].production_date'),
                                     'hid', jsonb_path_query_array(lot_history, '$[*].report_id'))
           from public.lab_mdr_tests where id = current_setting('test.r211')::bigint),
  '{"machine":"211","d":"2026-11-02","id":"213","m":2,"s":1,"p":3,"src":"T0003 2-11-26.xls",
    "h":["2026-11-01","2026-11-01"],"hid":["211","212"]}'::jsonb,
  'replace stores the new lot and appends the replaced values to the history in order');
select is((select count(*) from public.audit_logs where action = 'LAB_MDR_SET_LOTS'), 4::bigint,
  'four audit rows: the calls that set something (unchanged and conflict calls write none)');
select is((select metadata->'replace' || (metadata->'test_ids') from public.audit_logs where action = 'LAB_MDR_SET_LOTS' order by id desc limit 1),
  jsonb_build_array(true, current_setting('test.r211')::bigint), 'the replace call is audited with replace = true and its row');

-- 9. ประวัติเก็บ 20 รายการล่าสุด -----------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
do $$
begin
  for i in 1..22 loop
    perform public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.lot('T0005F2', '2026-11-10', '08:00', 'R' || i, '2026-11-03')));
  end loop;
end
$$;
reset role;
select is((select jsonb_build_object('id', lot_report_id, 'n', jsonb_array_length(lot_history),
                                     'first', lot_history->0->>'report_id', 'last', lot_history->19->>'report_id', 'm', lot_mill)
           from public.lab_mdr_tests where id = current_setting('test.r411')::bigint),
  '{"id":"R22","n":20,"first":"R2","last":"R21","m":null}'::jsonb,
  'after 22 settings the history keeps only the last 20 replaced values (the oldest is dropped)');

-- 10. feed: ห้าคีย์ใหม่ ส่วนอื่นเหมือนเดิม ---------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((public.app_lab_mdr_feed('F1', 'T0001')->'tests'->0) - array[
    'id', 'machine_id', 'test_date', 'test_time', 'temperature_c', 'set_minutes', 'ml', 'mh',
    'ts1_s', 'ts2_s', 't50_s', 't90_s', 't100_s', 'vc1', 'vc2', 'result', 'start_torque'],
  '{"production_date":"2026-11-05","lot_mill":1,"lot_strand":2,"lot_specimen":1,"lot_report_id":"121"}'::jsonb,
  'a test with a lot carries exactly the five new keys with values');
select is((select t - array[
    'id', 'machine_id', 'test_date', 'test_time', 'temperature_c', 'set_minutes', 'ml', 'mh',
    'ts1_s', 'ts2_s', 't50_s', 't90_s', 't100_s', 'vc1', 'vc2', 'result', 'start_torque']
           from jsonb_array_elements(public.app_lab_mdr_feed('F2', 'T0004')->'tests') t where t->>'machine_id' = '311'),
  '{"production_date":null,"lot_mill":null,"lot_strand":null,"lot_specimen":null,"lot_report_id":null}'::jsonb,
  'a test without a lot carries the five keys as JSON nulls');
select is((select count(*)::integer from jsonb_object_keys(public.app_lab_mdr_feed('F1', 'T0001')->'tests'->0)), 22,
  'a test carries the 16 earlier keys plus the five lot keys and t100_s (20270217010000) and nothing else');
select ok(public.app_lab_mdr_feed('F1', 'T0001')->'tests'->0 ?& array[
    'id', 'machine_id', 'test_date', 'test_time', 'temperature_c', 'set_minutes', 'ml', 'mh',
    'ts1_s', 'ts2_s', 't50_s', 't90_s', 'vc1', 'vc2', 'result', 'start_torque'],
  'all the earlier keys of a test are still present');
select is((select t->>'machine_id' || '/' || (t->>'lot_report_id') from jsonb_array_elements(public.app_lab_mdr_feed('F2', 'T0001')->'tests') t
           where (t->>'id')::bigint = current_setting('test.r130')::bigint),
  '130/120', 'the feed shows the machine id and the report id side by side');
select is(public.app_lab_mdr_feed('F1', 'T0001')->'tests'->0->'start_torque', '1'::jsonb, 'start_torque is unchanged');
select ok(public.app_lab_mdr_feed('F1', 'T0001') ?& array['formulas', 'tests', 'curve_date', 'curves'], 'the top-level keys are unchanged');
select is(jsonb_array_length(public.app_lab_mdr_feed('F1', 'T0001')->'curves'->0->'curve'), 10, 'the day curves still carry every point');
select is(public.app_lab_mdr_feed('F1')->'tests', '[]'::jsonb, 'the overview still sends no tests');
select is((select jsonb_agg(t->>'machine_id' order by o) from jsonb_array_elements(public.app_lab_mdr_feed('F2', 'T0001')->'tests') with ordinality as x(t, o)),
  '["0000", "130"]'::jsonb, 'the order of tests is unchanged (date desc, time, machine id)');
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_feed('F1', 'T0001') $$, 'NOT_AUTHORIZED', 'staff without LAB access still cannot read the feed');
reset role;

-- 11. คอลัมน์เดิมไม่ถูกแตะ ----------------------------------------------------------------
select is((select count(*) from public.lab_mdr_tests t join lot_before b using (id)
           where (to_jsonb(t) - array['production_date', 'lot_mill', 'lot_strand', 'lot_specimen', 'lot_report_id',
                                      'lot_source_file', 'lot_set_by', 'lot_set_at', 'lot_history']) is distinct from b.j),
  0::bigint, 'no column other than the lot columns changed on any row (machine_id included)');
select is((select count(*) from public.lab_mdr_tests), (select count(*) from lot_before), 'no row was added or removed');

-- 12. กติกาของตาราง (เขียนตรงด้วยผู้ใช้ฐานข้อมูล) ------------------------------------------------
select throws_ok(format($$ update public.lab_mdr_tests set production_date = '2026-11-01' where id = %s $$, current_setting('test.r311')),
  '23514', null, 'a production date without report id, source file and time of setting is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_mill = 1, lot_strand = 1, lot_specimen = 1 where id = %s $$, current_setting('test.r311')),
  '23514', null, 'mill/strand/specimen without a production date are refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_mill = 1 where id = %s $$, current_setting('test.r0000')),
  '23514', null, 'a mill without strand and specimen is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_specimen = 10 where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a specimen above 9 is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_mill = 0 where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a mill of 0 is refused');
select throws_ok(format($$ update public.lab_mdr_tests set production_date = '1999-12-31' where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a production date before 2000 is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_report_id = 'a b' where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a report id with a space is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_report_id = null where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a production date without a report id is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_source_file = '' where id = %s $$, current_setting('test.r121')),
  '23514', null, 'an empty source file is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_source_file = repeat('x', 201) where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a source file over 200 characters is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_set_at = null where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a production date without a time of setting is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_history = '{}'::jsonb where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a history that is not an array is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_history = (select jsonb_agg(i) from generate_series(1, 21) i) where id = %s $$, current_setting('test.r121')),
  '23514', null, 'a history of more than 20 entries is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_history = null where id = %s $$, current_setting('test.r121')),
  '23502', null, 'a null history is refused');
select throws_ok(format($$ update public.lab_mdr_tests set lot_set_by = '8b000000-0000-0000-0000-0000000000ff' where id = %s $$, current_setting('test.r121')),
  '23503', null, 'the setter must be an employee');
select lives_ok(format($$ update public.lab_mdr_tests set production_date = null, lot_mill = null, lot_strand = null, lot_specimen = null,
    lot_report_id = null, lot_source_file = null, lot_set_by = null, lot_set_at = null where id = %s $$, current_setting('test.r121')),
  'clearing every lot column together is allowed');

-- 13. admin ที่ปิดใช้งานแล้วเสียสิทธิ์ทันที ------------------------------------------------------
update public.employees set is_active = false where id = '50000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8b000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_set_lots(jsonb_build_array(pg_temp.good())) $$, 'NOT_AUTHORIZED', 'an inactive admin immediately loses the right to set lots');
reset role;

select * from finish();
rollback;
