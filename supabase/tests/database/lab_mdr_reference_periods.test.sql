-- ทดสอบช่วงอ้างอิงที่ตั้งไว้ของรายงานทดสอบ MDR (20270212010000_lab_mdr_reference_periods.sql)
--   โครงสร้าง: ตาราง RLS ไม่เปิดให้ Data API · lab-only guard · sandbox guard · ใช้อยู่ได้หนึ่งแถวต่อ สูตร × ชุด × เงื่อนไข
--   ตั้ง: บัญชี lab-only และ admin ตั้งได้ (ตรวจเหตุผล ช่วงวันที่ ผลพอ) · ตั้งใหม่ = แถวเดิมเลิกใช้ · กลับไปใช้อัตโนมัติ = เลิกใช้พร้อมเหตุผล · audit_logs
--   สิทธิ์: GODGAZ และหัวหน้าแผนก RB อ่านได้ ตั้งไม่ได้ · staff / ไม่มี subject / anon ถูกปฏิเสธ · โหมดทดสอบของ admin ตั้งไม่ได้
--   ผลของช่วงที่ตั้งไว้ต่อ app_lab_mdr_out_of_range อยู่ใน lab_mdr_out_of_range.test.sql · ข้อมูลทั้งหมดเป็นข้อมูลสมมติ (สูตร REFxxx, F2)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ----------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.lab_mdr_reference_periods'::regclass), 'the reference table has RLS enabled');
select ok(not has_table_privilege('authenticated', 'public.lab_mdr_reference_periods', 'select')
          and not has_table_privilege('authenticated', 'public.lab_mdr_reference_periods', 'insert')
          and not has_table_privilege('authenticated', 'public.lab_mdr_reference_periods', 'update')
          and not has_table_privilege('authenticated', 'public.lab_mdr_reference_periods', 'delete')
          and not has_table_privilege('anon', 'public.lab_mdr_reference_periods', 'select'),
  'the reference table is not reachable through the Data API');
select ok(exists (select 1 from pg_policy where polrelid = 'public.lab_mdr_reference_periods'::regclass and polname = 'lab_only_no_access'),
  'the lab-only guard covers the reference table');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.lab_mdr_reference_periods'::regclass and tgname = 'sandbox_guard' and not tgisinternal),
  'the sandbox guard covers the reference table');
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'lab_mdr_reference_periods_active_key' and indexdef ~* 'unique' and indexdef ~* 'where active'),
  'at most one active period per formula, part and condition (partial unique index)');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_reference(text,text)', 'execute')
          and not has_function_privilege('public', 'public.app_lab_mdr_reference(text,text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_reference(text,text)', 'execute'),
  'the read RPC is for signed-in users only');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_reference_set(text,text,numeric,numeric,date,date,text)', 'execute')
          and not has_function_privilege('public', 'public.app_lab_mdr_reference_set(text,text,numeric,numeric,date,date,text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_reference_set(text,text,numeric,numeric,date,date,text)', 'execute'),
  'the set RPC is for signed-in users only');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
           where oid in ('public.app_lab_mdr_reference(text,text)'::regprocedure,
                         'public.app_lab_mdr_reference_set(text,text,numeric,numeric,date,date,text)'::regprocedure,
                         'public.app_lab_mdr_out_of_range(text)'::regprocedure)),
  'the three RPCs are security definer with an empty search_path');
select ok((select provolatile = 's' from pg_proc where oid = 'public.app_lab_mdr_reference(text,text)'::regprocedure), 'the read RPC is stable');
select ok((select provolatile = 'v' from pg_proc where oid = 'public.app_lab_mdr_reference_set(text,text,numeric,numeric,date,date,text)'::regprocedure),
  'the set RPC is volatile');
select ok(not has_function_privilege('anon', 'public.app_lab_mdr_out_of_range(text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_lab_mdr_out_of_range(text)', 'execute'),
  'the replaced out-of-range summary keeps its grants');

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f000000-0000-0000-0000-000000000001', 'ref-rb-head@mnp.local', '{}'::jsonb),
  ('8f000000-0000-0000-0000-000000000005', 'ref-lab-only@mnp.local', '{}'::jsonb),
  ('8f000000-0000-0000-0000-000000000006', 'ref-godgaz@pilot.mnp.local', '{}'::jsonb),
  ('8f000000-0000-0000-0000-000000000007', 'ref-admin@mnp.local', '{}'::jsonb),
  ('8f000000-0000-0000-0000-000000000008', 'ref-staff@mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '8f000000-0000-0000-0000-000000000007' where id = '50000000-0000-0000-0000-000000000001';
update public.employees set auth_user_id = '8f000000-0000-0000-0000-000000000008' where id = '50000000-0000-0000-0000-000000000003';
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active)
select v.id::uuid, v.no, v.first_name, v.last_name, v.email, 'ทดสอบ',
       (select d.id from public.departments d where d.code = v.dept), (select r.id from public.roles r where r.code = v.role),
       v.auth::uuid, true
from (values
  -- หัวหน้าแผนก RB = ดู MNP LAB อย่างเดียว
  ('8f000000-0000-0000-0000-000000000011', 'REFRB01', 'หัวหน้า', 'อาร์บี', 'ref-rb-head@mnp.local', 'RB', 'department_manager', '8f000000-0000-0000-0000-000000000001'),
  -- บัญชี lab-only = ผู้เขียนของ LAB
  ('8f000000-0000-0000-0000-000000000015', 'MNPLAB002', 'แล็บ', 'สอง', 'ref-lab-only@mnp.local', 'QA', 'staff', '8f000000-0000-0000-0000-000000000005'),
  -- ดูอย่างเดียว (private.lab_access_employee_nos)
  ('8f000000-0000-0000-0000-000000000016', 'GODGAZ', 'ก็อด', 'แก๊ส', 'ref-godgaz@pilot.mnp.local', 'QA', 'staff', '8f000000-0000-0000-0000-000000000006')
) as v(id, no, first_name, last_name, email, dept, role, auth);
select is((select count(*) from public.employees where id::text like '8f000000-%'), 3::bigint, 'the three test employees exist');

create function pg_temp.as_user(p_auth text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated;

-- 3. ข้อมูล: REFA (F2 · 30 นาที 155 °C) 12 วัน วันละครั้ง 2026-11-02 ถึง 2026-11-13 · 165 °C 3 ครั้ง · REFB 12 วันของอีกสูตร
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s)
select 'REFAF2', 'REFA', 'F2', g::text, date '2026-11-01' + g, '08:00', 155, 30, 1000, 2000 + g, case when g % 2 = 1 then 600 else 620 end
from generate_series(1, 12) g;
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s)
select 'REFAF2', 'REFA', 'F2', 'H' || g, date '2026-11-01' + g, '09:00', 165, 30, 1000, 2000, 600
from generate_series(1, 3) g;
insert into public.lab_mdr_tests (test_name, formula, part, machine_id, test_date, test_time, temperature_c, set_minutes, ml, mh, t90_s)
select 'REFBF2', 'REFB', 'F2', g::text, date '2026-11-01' + g, '08:00', 155, 30, 1000, 2000 + g, 600
from generate_series(1, 12) g;

-- 4. บัญชี lab-only: ตรวจข้อมูลเข้า แล้วตั้ง ตั้งใหม่ และกลับไปใช้อัตโนมัติ ---------------------------------------------
set local role authenticated;
select pg_temp.as_user('8f000000-0000-0000-0000-000000000005');
select is(public.app_lab_mdr_reference('F2', 'REFA'), '{"active":[],"history":[]}'::jsonb, 'no period set yet: both lists are empty');
select throws_ok($$ select public.app_lab_mdr_reference('F3', 'REFA') $$, 'LAB_MDR_INVALID_PART', 'reading an unknown part is refused');
select throws_ok(format('select public.app_lab_mdr_reference(%L, %L)', 'F2', repeat('A', 41)), 'LAB_MDR_INVALID_FORMULA', 'reading a too long formula is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', '  ab  ') $$,
  'LAB_MDR_REF_INVALID_NOTE', 'a reason shorter than 3 characters after trimming is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', null) $$,
  'LAB_MDR_REF_INVALID_NOTE', 'a missing reason is refused');
select throws_ok(format('select public.app_lab_mdr_reference_set(%L, %L, 30, 155, %L, %L, %L)', 'F2', 'REFA', '2026-11-02', '2026-11-11', repeat('ก', 501)),
  'LAB_MDR_REF_INVALID_NOTE', 'a reason longer than 500 characters is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-11', '2026-11-02', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_REF_INVALID_RANGE', 'a start after the end is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', null, 'เปลี่ยนสูตร') $$,
  'LAB_MDR_REF_INVALID_RANGE', 'only one of the two dates is refused');
select throws_ok(format('select public.app_lab_mdr_reference_set(%L, %L, 30, 155, %L, %L, %L)', 'F2', 'REFA', '2026-11-02', current_date + 5, 'เปลี่ยนสูตร'),
  'LAB_MDR_REF_INVALID_RANGE', 'an end after tomorrow is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '1999-12-31', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_REF_INVALID_RANGE', 'a start before 2000 is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F3', 'REFA', 30, 155, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_INVALID_PART', 'an unknown part is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', '  ', 30, 155, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_INVALID_FORMULA', 'an empty formula is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'NOPE', 30, 155, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_REF_NO_TESTS', 'a formula without results is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 170, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_REF_NO_TESTS', 'a condition without results is refused');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-10', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_REF_TOO_FEW', '9 results are too few');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 165, '2026-11-02', '2026-11-13', 'เปลี่ยนสูตร') $$,
  'LAB_MDR_REF_TOO_FEW', 'the 165 °C condition has its own count (3 results)');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, null, null, 'กลับไปใช้อัตโนมัติ') $$,
  'LAB_MDR_REF_NOT_ACTIVE', 'going back to automatic without a set period is refused');

select is(public.app_lab_mdr_reference_set('F2', ' REFA ', 30, 155, '2026-11-02', '2026-11-11', '  เปลี่ยนสูตรตั้งแต่ 2 พ.ย.  ')->'active', 'true'::jsonb,
  'a lab-only account sets 10 results in 10 test days (formula and reason trimmed)');
select is((select jsonb_build_object('from', a->'ref_from', 'to', a->'ref_to', 'note', a->'note', 'by', a->'set_by_name', 'active', a->'active', 'min', a->'set_minutes', 'temp', a->'temperature_c')
           from jsonb_array_elements(public.app_lab_mdr_reference('F2', 'REFA')->'active') a),
  '{"from":"2026-11-02","to":"2026-11-11","note":"เปลี่ยนสูตรตั้งแต่ 2 พ.ย.","by":"แล็บ สอง","active":true,"min":30,"temp":155}'::jsonb,
  'the read RPC returns the active period with who set it');
select is(jsonb_array_length(public.app_lab_mdr_reference('F2', 'REFB')->'active'), 0, 'another formula has no period');
select is(public.app_lab_mdr_reference_set('F2', 'REFA', 30.0, 155.0, '2026-11-03', '2026-11-13', 'ช่วงใหม่หลังปรับเครื่อง')->'active', 'true'::jsonb,
  'setting again (the same condition written as 30.0 / 155.0) replaces the period');
select is(jsonb_array_length(public.app_lab_mdr_reference('F2', 'REFA')->'active'), 1, 'still one active period');
select is((select jsonb_agg(jsonb_build_object('from', h->'ref_from', 'active', h->'active', 'ended', h->'ended_at' <> 'null'::jsonb, 'by', h->'ended_by_name', 'end_note', h->'end_note'))
           from jsonb_array_elements(public.app_lab_mdr_reference('F2', 'REFA')->'history') h),
  '[{"from":"2026-11-03","active":true,"ended":false,"by":null,"end_note":null},{"from":"2026-11-02","active":false,"ended":true,"by":"แล็บ สอง","end_note":null}]'::jsonb,
  'the history lists the new period first and the replaced one as ended without a reason');
select is(public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, null, null, 'กลับไปใช้อัตโนมัติ')->'active', 'false'::jsonb,
  'going back to automatic ends the period');
select is(jsonb_array_length(public.app_lab_mdr_reference('F2', 'REFA')->'active'), 0, 'no active period after going back to automatic');
select is((public.app_lab_mdr_reference('F2', 'REFA')->'history'->0->>'end_note'), 'กลับไปใช้อัตโนมัติ', 'the reason for going back is kept as end_note');
select is(public.app_lab_mdr_reference_set('F2', 'REFB', 30, 155, '2026-11-02', '2026-11-13', 'ตั้งของอีกสูตร')->'active', 'true'::jsonb,
  'another formula is set on its own');
select is((select jsonb_agg(a->>'formula') from jsonb_array_elements(public.app_lab_mdr_reference('F2', null)->'active') a where a->>'formula' like 'REF%'),
  '["REFB"]'::jsonb, 'without a formula the read RPC returns the active periods of the whole part');
select is(public.app_lab_mdr_reference('F2', null)->'history', '[]'::jsonb, 'without a formula there is no history');
select is(jsonb_array_length(public.app_lab_mdr_reference('F1', null)->'active'), 0, 'one part never returns the periods of the other part');
select throws_ok($$ select * from public.lab_mdr_reference_periods $$, '42501', null, 'the writer still cannot read the table directly');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*) from public.audit_logs where entity_type = 'lab_mdr_reference_periods' and actor_id = '8f000000-0000-0000-0000-000000000015'
           and action = 'LAB_MDR_REFERENCE_SET'), 3::bigint, 'each period set is written to the audit log');
select is((select count(*) from public.audit_logs where entity_type = 'lab_mdr_reference_periods' and actor_id = '8f000000-0000-0000-0000-000000000015'
           and action = 'LAB_MDR_REFERENCE_AUTO'), 1::bigint, 'going back to automatic is written to the audit log');
select is((select count(*) from public.lab_mdr_reference_periods where formula = 'REFA' and set_by = '8f000000-0000-0000-0000-000000000015'), 2::bigint,
  'the replaced rows stay as history');
select throws_ok($$ insert into public.lab_mdr_reference_periods (formula, part, set_minutes, temperature_c, ref_from, ref_to, note)
                    values ('REFB', 'F2', 30, 155, '2026-11-02', '2026-11-13', 'ซ้ำ') $$,
  '23505', null, 'a second active period of the same condition is impossible');

-- 5. ดูอย่างเดียว: GODGAZ และหัวหน้าแผนก RB อ่านได้ ตั้งไม่ได้ ---------------------------------------------------
set local role authenticated;
select pg_temp.as_user('8f000000-0000-0000-0000-000000000006');
select lives_ok($$ select public.app_lab_mdr_reference('F2', 'REFA') $$, 'GODGAZ can read the periods');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'NOT_AUTHORIZED', 'GODGAZ (view only) cannot set a period');
select pg_temp.as_user('8f000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.app_lab_mdr_reference('F2', 'REFA') $$, 'the RB head can read the periods');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, null, null, 'กลับไปใช้อัตโนมัติ') $$,
  'NOT_AUTHORIZED', 'the RB head (view only) cannot change a period');

-- 6. ผู้ไม่มีสิทธิ์ -----------------------------------------------------------------------
select pg_temp.as_user('8f000000-0000-0000-0000-000000000008');
select throws_ok($$ select public.app_lab_mdr_reference('F2', 'REFA') $$, 'NOT_AUTHORIZED', 'staff without LAB access cannot read');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'NOT_AUTHORIZED', 'staff without LAB access cannot set');
select throws_ok($$ select * from public.lab_mdr_reference_periods $$, '42501', null, 'staff cannot read the table directly');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_lab_mdr_reference('F2', 'REFA') $$, 'AUTH_REQUIRED', 'a call without a subject cannot read');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  'AUTH_REQUIRED', 'a call without a subject cannot set');
reset role;
set local role anon;
select throws_ok($$ select public.app_lab_mdr_reference('F2', 'REFA') $$, '42501', null, 'anon cannot read (grant)');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', 'เปลี่ยนสูตร') $$,
  '42501', null, 'anon cannot set (grant)');
reset role;

-- 7. admin: ในโหมดทดสอบตั้งไม่ได้ · ออกแล้วตั้งได้ ---------------------------------------------------------------
select set_config('test.sbx_persona', (select id::text from public.employees where employee_no = 'SBX-RB-STAFF'), true);
set local role authenticated;
select pg_temp.as_user('8f000000-0000-0000-0000-000000000007');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.sbx_persona')::uuid) $$, 'the admin enters the sandbox');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', 'ทดสอบ') $$,
  'P0001', 'SANDBOX_MODULE_UNSUPPORTED', 'an admin in test mode cannot set a period');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the sandbox');
select is(public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, '2026-11-02', '2026-11-11', repeat('ข', 500))->'active', 'true'::jsonb,
  'an admin sets a period with a reason of exactly 500 characters');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select set_by from public.lab_mdr_reference_periods where formula = 'REFA' and active), '50000000-0000-0000-0000-000000000001'::uuid,
  'the admin is recorded as the one who set it');

-- 8. admin ที่ปิดใช้งานแล้วเสียสิทธิ์ทันที ------------------------------------------------------
update public.employees set is_active = false where id = '50000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.as_user('8f000000-0000-0000-0000-000000000007');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'REFA', 30, 155, null, null, 'กลับไปใช้อัตโนมัติ') $$,
  'NOT_AUTHORIZED', 'an inactive admin immediately loses the right to set');
reset role;

select * from finish();
rollback;
