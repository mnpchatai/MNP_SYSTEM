-- ทดสอบ 20270217010000_lab_mdr_t100.sql
--   กติกา: private.lab_mdr_t100 F1 = วินาทีแรกตั้งแต่จุดต่ำสุดที่แรงบิดถึง MH (ค่าสูงสุดของกราฟตั้งแต่จุดนั้น) เหมือน model.cureFromCurve ของหน้าเว็บ
--     F2 = หัวไฟล์ T100 หรือ T90 ของหัวไฟล์ที่ชื่อเลื่อน (มี T10 ไม่มี T100) เหมือน model.headerTimes · 0:00 / อ่านไม่ได้ = null
--   เติมค่าแถวเดิม: private.lab_mdr_t100_backfill แก้เฉพาะแถวที่ต่างจากกติกา เขียน audit_logs หนึ่งแถวสรุป · รันซ้ำไม่เปลี่ยนอะไร
--   อัปโหลด: รับ t100_s (number/null) · ไม่ส่ง = คิดเอง · F1 ปฏิเสธ t100 นอกกราฟหรือก่อน t90 · ฟีดคืน t100_s
--   สิทธิ์: ฟังก์ชัน private เรียกผ่าน API ไม่ได้ · RPC ที่ถูกแทนที่ยังเป็น security definer, search_path ว่าง, grant เดิม · ผู้ไม่มีสิทธิ์ LAB ถูกปฏิเสธ
--   ข้อมูลทั้งหมดเป็นข้อมูลสมมติ (สูตร X…)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -------------------------------------------------------------------
select has_column('public', 'lab_mdr_tests', 't100_s', 'lab_mdr_tests has t100_s');
select col_type_is('public', 'lab_mdr_tests', 't100_s', 'integer', 't100_s is an integer (seconds)');
select col_is_null('public', 'lab_mdr_tests', 't100_s', 't100_s may be null (no value)');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.lab_mdr_tests'::regclass and conname = 'lab_mdr_tests_t100_s_nonneg' and contype = 'c'),
  'the named check constraint exists');
select ok(not has_function_privilege('anon', 'private.lab_mdr_t100(text,real[],jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_t100(text,real[],jsonb)', 'execute')
          and not has_function_privilege('public', 'private.lab_mdr_t100(text,real[],jsonb)', 'execute')
          and not has_function_privilege('anon', 'private.lab_mdr_t100_backfill()', 'execute')
          and not has_function_privilege('authenticated', 'private.lab_mdr_t100_backfill()', 'execute')
          and not has_function_privilege('public', 'private.lab_mdr_t100_backfill()', 'execute'),
  'the rule and the backfill are not callable by API roles');
select ok((select bool_and(not prosecdef and proconfig @> array['search_path=""']) from pg_proc
           where oid in ('private.lab_mdr_t100(text,real[],jsonb)'::regprocedure, 'private.lab_mdr_t100_backfill()'::regprocedure)),
  'the private functions are not security definer and pin an empty search_path');
select is((select provolatile from pg_proc where oid = 'private.lab_mdr_t100(text,real[],jsonb)'::regprocedure), 'i'::"char", 'the rule is immutable');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
           where oid in ('public.app_lab_mdr_upload(jsonb)'::regprocedure, 'public.app_lab_mdr_feed(text,text,date)'::regprocedure)),
  'the replaced RPCs stay security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_upload(jsonb)', 'execute')
          and not has_function_privilege('public', 'public.app_lab_mdr_upload(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_upload(jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.app_lab_mdr_feed(text,text,date)', 'execute')
          and not has_function_privilege('public', 'public.app_lab_mdr_feed(text,text,date)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_feed(text,text,date)', 'execute'),
  'grants are unchanged: signed-in users reach the RPCs, anon and PUBLIC do not');

-- 2. กติกา F1: จากกราฟ (กราฟชุดเดียวกับ scripts/tests/lab-mdr-model.test.mjs) ---------------------------------
select is(private.lab_mdr_t100('F1', '{3,2,3,4,5,6,7,8,8.5,9}'::real[], '{}'::jsonb), 9, 'F1: the maximum at the last second');
select is(private.lab_mdr_t100('F1', '{12,6,2,4,6,7,7.5,7.4,7.4,7.4}'::real[], '{}'::jsonb), 6,
  'F1: the high value at second 0 (die closing, before the minimum) is not MH');
select is(private.lab_mdr_t100('F1', '{3,2,4,6,8,8,8,8,8,8}'::real[], '{}'::jsonb), 4, 'F1: a plateau gives the first second at MH');
-- 11.5028 เป็น real ไม่เท่ากับ numeric 11.5028 ทุกบิต: กติกาเทียบกับค่าสูงสุดของกราฟเอง ไม่ใช่ mh ที่เก็บ
select is(private.lab_mdr_t100('F1', '{12,3,2,5,9,11.5028,11.5028,11.4,11.4,11.4}'::real[], '{}'::jsonb), 5,
  'F1: a value like 11.5028 (not exact as real) is still found at the curve''s own maximum');
select is(private.lab_mdr_t100('F1', '{3,2,3,4,5,6,7,8,8.5,9}'::real[], '{"T100":"0:00"}'::jsonb), 9,
  'F1: the curve wins over a header T100 of 0:00 (the machine wrote 0:00 on some cured tests)');
select is(private.lab_mdr_t100('F1', null, '{"T100":"1:00"}'::jsonb), 60, 'F1 without a curve falls back to the header');

-- 3. กติกา F2: จากหัวไฟล์ --------------------------------------------------------------------------------------
select is(private.lab_mdr_t100('F2', null, '{"T50":"1:01","T90":"4:21","T100":"6:40"}'::jsonb), 400, 'F2: header T100');
select is(private.lab_mdr_t100('F2', null, '{"T10":"0:34","T30":"1:01","T50":"4:21","T90":"9:00"}'::jsonb), 540,
  'F2: a shifted header (T10 … T90, no T100) uses T90 = the real T100');
select is(private.lab_mdr_t100('F2', null, '{"T10":"0:34","T90":"9:00","T100":"7:05"}'::jsonb), 425, 'F2: T100 present = not shifted, even with T10');
select is(private.lab_mdr_t100('F2', null, '{"T90":"4:21","T100":"0:00"}'::jsonb), null, 'F2: 0:00 = no value');
select is(private.lab_mdr_t100('F2', null, '{"T50":"1:01","T90":"4:21"}'::jsonb), null, 'F2: no T100 and no T10 = no value');
select is(private.lab_mdr_t100('F2', null, '{"T100":" 12:05 "}'::jsonb), 725, 'F2: spaces around the value are trimmed');
select is(private.lab_mdr_t100('F2', null, '{"T100":"100:00"}'::jsonb), 6000, 'F2: three-digit minutes');
select is((select array_agg(private.lab_mdr_t100('F2', null, jsonb_build_object('T100', v)) order by o)
           from unnest(array['1:5', '6:60', '1000:00', 'abc', '', '٣:٠٠']) with ordinality as x(v, o)),
  array[null, null, null, null, null, null]::integer[], 'F2: anything that is not m:ss is no value');
select is(private.lab_mdr_t100('F2', '{1,2,3,4,5,6,7,8,9,10}'::real[], '{"T100":"1:00"}'::jsonb), 60,
  'F2: an attached curve does not change t100 (the header stays the source)');
select is(private.lab_mdr_t100('F2', null, null), null, 'no header = no value');

-- 4. เติมค่าแถวเดิม (ใส่ตรงเหมือนแถวก่อน migration · ไม่มีผู้ใช้ = เหมือนตอน migration) ---------------------------------------
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s, t100_s, curve, header) values
  -- A: F1 ยังไม่มีค่า · F: F1 ค่าผิด · E: F1 ถูกอยู่แล้ว
  ('XBFAF1', 'XBFA', 'F1', '1', date '2026-11-03', '08:00', 155, 1, 2, 9, 8, null, '{3,2,3,4,5,6,7,8,8.5,9}'::real[], '{}'::jsonb),
  ('XBFFF1', 'XBFF', 'F1', '1', date '2026-11-03', '08:00', 155, 1, 2, 7.5, 5, 1, '{12,6,2,4,6,7,7.5,7.4,7.4,7.4}'::real[], '{}'::jsonb),
  ('XBFEF1', 'XBFE', 'F1', '1', date '2026-11-03', '08:00', 155, 1, 2, 7.5, 5, 6, '{12,6,2,4,6,7,7.5,7.4,7.4,7.4}'::real[], '{}'::jsonb),
  -- B: F2 หัวไฟล์ปกติ · C: F2 หัวไฟล์ชื่อเลื่อน · D: F2 เครื่องเขียน 0:00 (ยังเป็น null)
  ('XBFBF2', 'XBFB', 'F2', '1', date '2026-11-03', '08:00', 155, 30, 8444, 34131, 261, null, null, '{"T50":"1:01","T90":"4:21","T100":"6:40"}'::jsonb),
  ('XBFCF2', 'XBFC', 'F2', '1', date '2026-11-03', '08:00', 155, 30, 6192, 17983, 261, null, null, '{"T10":"0:34","T30":"1:01","T50":"4:21","T90":"9:00"}'::jsonb),
  ('XBFDF2', 'XBFD', 'F2', '1', date '2026-11-03', '08:00', 155, 30, 8444, 34131, 261, null, null, '{"T90":"4:21","T100":"0:00"}'::jsonb);

select is(private.lab_mdr_t100_backfill(), 4, 'four results differed from the rule (A, F, B, C)');
select is((select jsonb_object_agg(test_name, t100_s) from public.lab_mdr_tests where test_name like 'XBF%'),
  '{"XBFAF1": 9, "XBFFF1": 6, "XBFEF1": 6, "XBFBF2": 400, "XBFCF2": 540, "XBFDF2": null}'::jsonb,
  'filled from the curve (F1) or the header (F2); a wrong value is corrected; 0:00 stays null');
select is((select jsonb_agg(jsonb_build_array(actor_id, entity_id, metadata->'updated')) from public.audit_logs where action = 'LAB_MDR_BACKFILL_T100' and entity_type = 'lab_mdr_tests'),
  '[[null, null, 4]]'::jsonb, 'one summary audit row, no actor (migration)');
select is(private.lab_mdr_t100_backfill(), 0, 'running again changes nothing');
select is((select count(*) from public.audit_logs where action = 'LAB_MDR_BACKFILL_T100'), 1::bigint, 'and writes no audit row');
select throws_ok($$ update public.lab_mdr_tests set t100_s = -1 where test_name = 'XBFAF1' $$, '23514', null, 'a negative t100 is refused by the check constraint');

-- 5. อัปโหลด -------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('88300000-0000-0000-0000-000000000001', 'lab-t100-admin@mnp.local', '{}'::jsonb),
  ('88300000-0000-0000-0000-000000000002', 'lab-t100-staff@mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '88300000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '88300000-0000-0000-0000-000000000002' where id = '50000000-0000-0000-0000-000000000003';

-- F1: กราฟเริ่มสูงที่วินาที 0 · model.cureFromCurve: ML 2 · MH 7.5 · ts1 3 · ts2 3 · t50 4 · t90 5 · t100 6
--   p_t100 = null → ไม่ส่งคีย์ t100_s (หน้าเว็บก่อน migration นี้) · ค่าอื่น (รวม JSON null) ส่งตามนั้น
create function pg_temp.f1_item(p_machine text, p_t100 jsonb) returns jsonb language sql as $$
  select jsonb_build_object('name', 'XTUPF1', 'machine_id', p_machine, 'test_date', '2026-11-02', 'test_time', '08:00',
    'temperature_c', 155, 'set_minutes', 1, 'ml', 2, 'mh', 7.5, 'ts1_s', 3, 'ts2_s', 3, 't50_s', 4, 't90_s', 5,
    'vc1', null, 'vc2', null, 'result', 'OK', 'header', '{}'::jsonb, 'curve', '[12, 6, 2, 4, 6, 7, 7.5, 7.4, 7.4, 7.4]'::jsonb)
    || case when p_t100 is null then '{}'::jsonb else jsonb_build_object('t100_s', p_t100) end
$$;
create function pg_temp.f2_item(p_machine text, p_t100 jsonb) returns jsonb language sql as $$
  select jsonb_build_object('name', 'XTUPF2', 'machine_id', p_machine, 'test_date', '2026-11-02', 'test_time', '08:00',
    'temperature_c', 155, 'set_minutes', 30, 'ml', 8444, 'mh', 34131, 'ts1_s', null, 'ts2_s', null, 't50_s', 61, 't90_s', 261,
    'vc1', null, 'vc2', null, 'result', 'OK', 'header', '{"T50":"1:01","T90":"4:21","T100":"7:05"}'::jsonb)
    || case when p_t100 is null then '{}'::jsonb else jsonb_build_object('t100_s', p_t100) end
$$;
grant execute on function pg_temp.f1_item(text, jsonb) to authenticated;
grant execute on function pg_temp.f2_item(text, jsonb) to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88300000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((public.app_lab_mdr_upload(jsonb_build_array(pg_temp.f1_item('1', '6'), pg_temp.f1_item('2', null), pg_temp.f1_item('3', 'null'),
                                                       pg_temp.f2_item('1', null), pg_temp.f2_item('2', '300')))->>'inserted')::integer, 5,
  'uploads with t100_s, without the key (an older page) and with JSON null are accepted');
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.f1_item('4', '10'))) $$,
  'LAB_MDR_INVALID_TEST', 'F1: t100 outside the curve (10 points = seconds 0–9) is refused');
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.f1_item('5', '4'))) $$,
  'LAB_MDR_INVALID_TEST', 'F1: t100 before t90 is refused');
select lives_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.f1_item('6', '5'))) $$,
  'F1: t100 equal to t90 is allowed');
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.f1_item('7', '"6"'))) $$,
  'LAB_MDR_INVALID_TEST', 't100_s as text is refused like the other times');
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.f2_item('3', '-1'))) $$,
  'LAB_MDR_INVALID_TEST', 'F2: a negative t100 is refused (check constraint)');
-- ผู้ไม่มีสิทธิ์ LAB ยังถูกปฏิเสธ
select set_config('request.jwt.claims', '{"sub":"88300000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_upload(jsonb_build_array(pg_temp.f1_item('8', '6'))) $$,
  'NOT_AUTHORIZED', 'staff without LAB access still cannot upload');
select throws_ok($$ select public.app_lab_mdr_feed('F1', 'XTUP') $$, 'NOT_AUTHORIZED', 'staff without LAB access still cannot read the feed');
select throws_ok($$ select private.lab_mdr_t100('F2', null, '{}'::jsonb) $$, '42501', null, 'signed-in users cannot call the rule');
select throws_ok($$ select private.lab_mdr_t100_backfill() $$, '42501', null, 'signed-in users cannot run the backfill');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select jsonb_object_agg(test_name || '/' || machine_id, t100_s) from public.lab_mdr_tests where formula = 'XTUP'),
  '{"XTUPF1/1": 6, "XTUPF1/2": 6, "XTUPF1/3": 6, "XTUPF1/6": 5, "XTUPF2/1": 425, "XTUPF2/2": 300}'::jsonb,
  'stored: the value sent, or the rule (curve for F1, header T100 for F2) when the page sent none');

-- 6. ฟีด -------------------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"88300000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select jsonb_agg(t->'t100_s' order by t->>'machine_id') from jsonb_array_elements(public.app_lab_mdr_feed('F1', 'XTUP')->'tests') t),
  '[6, 6, 6, 5]'::jsonb, 'the feed returns t100_s of F1 tests');
select is((select jsonb_agg(t->'t100_s' order by t->>'machine_id') from jsonb_array_elements(public.app_lab_mdr_feed('F2', 'XTUP')->'tests') t),
  '[425, 300]'::jsonb, 'and of F2 tests');
select ok(public.app_lab_mdr_feed('F2', 'XBFD')->'tests'->0 ? 't100_s', 'a test without t100 still carries the key');
select is(jsonb_typeof(public.app_lab_mdr_feed('F2', 'XBFD')->'tests'->0->'t100_s'), 'null', 'as a JSON null');
reset role;

set local role anon;
select throws_ok($$ select public.app_lab_mdr_feed('F1', 'XTUP') $$, '42501', null, 'anon is refused by the grant');
reset role;

select * from finish();
rollback;
