-- ทดสอบ app_itua_employee_options (20270117010000_itua_employee_options.sql) — รายชื่อพนักงานให้ IT เลือกผูกกับผู้ใช้ในทะเบียนสิทธิ์
--   1) โครงสร้าง: SECURITY DEFINER + search_path ว่าง, authenticated เรียกได้/anon เรียกไม่ได้, มีด่าน lab-only, อ่านอย่างเดียว
--   2) สิทธิ์: เฉพาะผู้อยู่ใน itas_admins (it_admin ของใบสั่งงาน IT / ผจก. / พนักงาน / admin ที่ไม่อยู่ในรายชื่อ / ไม่ล็อกอิน เรียกไม่ได้)
--   3) เนื้อหา: คืนเฉพาะ 8 ช่อง (ไม่มีอีเมล/เบอร์), ตัดพนักงานที่ถูกลบ, พนักงานที่ปิดใช้งานแสดงเฉพาะเมื่อยังถูกผูกอยู่, เรียงตามรหัสพนักงาน
--   4) การผูก: ผูก/ยกเลิกผ่าน app_itua_save_user (employee_id) แล้วรายชื่อสะท้อนผลทันที, ผูกซ้ำกับแถวอื่นไม่ได้
--   5) โหมดทดสอบ: เห็นเฉพาะ persona ของโหมดทดสอบ + การผูกของโหมดทดสอบ (การผูกจริงมองไม่เห็น), ไม่เขียนอะไรเลย
-- ข้อมูลทดสอบเป็นบัญชีใหม่ (ITL-*) · persona SBX-IT-* มาจาก migration ใบสั่งงาน IT · SBX-IT-ADMIN อยู่ใน itas_admins (โหมดทดสอบ)
begin;

create extension if not exists pgtap with schema extensions;
select plan(54);

-- ตัวช่วย (ชั่วคราว) ---------------------------------------------------------
create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"1a700000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
-- แถวของพนักงานรหัสนี้ในรายชื่อที่คืนมา (null = ไม่อยู่ในรายชื่อ)
create function pg_temp.opt(p_no text) returns jsonb language sql as $$
  select e from jsonb_array_elements(public.app_itua_employee_options() -> 'employees') e where e ->> 'employee_no' = p_no $$;
-- รหัสพนักงานทดสอบ (ITL-*) ในรายชื่อ เรียงตามลำดับที่คืนมา
create function pg_temp.itl_order() returns text language sql as $$
  select coalesce(string_agg(e ->> 'employee_no', ',' order by ord), '') from jsonb_array_elements(public.app_itua_employee_options() -> 'employees') with ordinality t(e, ord) where e ->> 'employee_no' like 'ITL-%' $$;
create function pg_temp.uid(p_auth text) returns uuid language sql as $$
  select (e ->> 'id')::uuid from jsonb_array_elements(public.app_itua_list_users(p_auth) -> 'items') e where e ->> 'auth_id' = p_auth $$;
create function pg_temp.ts(p_auth text) returns timestamptz language sql as $$
  select (public.app_itua_get_user(pg_temp.uid(p_auth)) -> 'user' ->> 'updated_at')::timestamptz $$;

-- 1. โครงสร้าง ----------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itua_employee_options'), 1, 'the RPC exists (one signature)');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] and p.provolatile = 's' from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itua_employee_options'), 'it is SECURITY DEFINER with an empty search_path and STABLE');
select ok(has_function_privilege('authenticated', 'public.app_itua_employee_options()', 'execute') and not has_function_privilege('anon', 'public.app_itua_employee_options()', 'execute'), 'authenticated can call it and anon cannot');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%app_itua_employee_options%'), 'it has the lab-only guard');
select ok(pg_get_functiondef('public.app_itua_employee_options()'::regprocedure) !~* '(insert into|update\s+public|delete from|set_config)', 'it only reads (no insert, update, delete or setting)');
select ok(pg_get_functiondef('public.app_itua_employee_options()'::regprocedure) !~* '(\.email|phone|job_title|manager_id|auth_user_id|photo|password)', 'it never reads email, phone, title, manager, auth user, photo or any password');
select ok(array['app_itua_add_email', 'app_itua_close_email', 'app_itua_employee_options', 'app_itua_get_user', 'app_itua_list_catalog', 'app_itua_list_users', 'app_itua_matrix', 'app_itua_save_folder', 'app_itua_save_program', 'app_itua_save_user', 'app_itua_set_grants', 'app_itua_set_status', 'app_sandbox_purge_itua'] <@ (select array_agg(p.proname::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_itua\_%' or p.proname = 'app_sandbox_purge_itua')), 'every expected app_itua RPC (register + employee options) and the purge exist');

-- 2. ข้อมูลทดสอบ -------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
select ('1a700000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'itl-' || n || '@test.local', '{}'::jsonb
from generate_series(1, 4) n;
-- 1 ผู้ดูแลทะเบียน · 2 พนักงานทั่วไป · 3 it_admin ใบสั่งงาน IT แต่ไม่อยู่ใน itas_admins · 4 admin ระบบ (เข้าโหมดทดสอบ)
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@itl.test', d.id, r.id, case when v.n is null then null else ('1a700000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid end, v.active
from (values
  (1, 'ITL-ADM', 'MGT', 'staff', true),
  (2, 'ITL-STAFF', 'MGT', 'staff', true),
  (3, 'ITL-ITADM', 'MGT', 'staff', true),
  (4, 'ITL-SBXADMIN', 'MGT', 'admin', true),
  (null, 'ITL-A', 'MGT', 'staff', true),
  (null, 'ITL-B', 'MGT', 'staff', true),
  (null, 'ITL-C', 'MGT', 'staff', true),
  (null, 'ITL-OFF', 'MGT', 'staff', false),
  (null, 'ITL-OFFLINK', 'MGT', 'staff', false),
  (null, 'ITL-DEL', 'MGT', 'staff', true)
) as v(n, no, dep, role, active)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- พนักงานที่ถูกลบ (soft delete) ต้องไม่โผล่
update public.employees set deleted_at = now() where employee_no = 'ITL-DEL';
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver)
select e.id, true, false from public.employees e where e.employee_no = 'ITL-ITADM';
insert into public.itas_admins (employee_id, is_test) select e.id, false from public.employees e where e.employee_no = 'ITL-ADM';
select count(set_config('test.e_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no like 'ITL-%';
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('t.real_users', (select count(*)::text from public.itua_users), true));
select count(set_config('t.real_log', (select count(*)::text from public.itua_log), true));

-- 3. สิทธิ์: ผู้อยู่ใน itas_admins เท่านั้น ------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.try('select public.app_itua_employee_options()'), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนสิทธิ์ผู้ใช้ได้', 'an itwo it_admin that is not in itas_admins cannot list the employees');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.try('select public.app_itua_employee_options()'), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนสิทธิ์ผู้ใช้ได้', 'a plain employee cannot list the employees');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.try('select public.app_itua_employee_options()'), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนสิทธิ์ผู้ใช้ได้', 'an MNP admin that is not in itas_admins cannot list the employees');
select set_config('request.jwt.claims', '', true);
select is(substr(pg_temp.try('select public.app_itua_employee_options()'), 1, 5), '42501', 'a caller without a session cannot list the employees');
set local role anon;
select throws_ok($$ select public.app_itua_employee_options() $$, '42501', null, 'the anon role has no permission to call it');

-- 4. เนื้อหา -------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select ok(jsonb_typeof(public.app_itua_employee_options() -> 'employees') = 'array', 'the admin gets an employees array');
select is(pg_temp.itl_order(), 'ITL-A,ITL-ADM,ITL-B,ITL-C,ITL-ITADM,ITL-SBXADMIN,ITL-STAFF', 'active test employees are listed in employee-number order (inactive and deleted ones are not)');
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(pg_temp.opt('ITL-A')) k), array['department_code', 'department_name', 'employee_no', 'full_name', 'id', 'is_active', 'linked_auth_id', 'linked_user_id'], 'each row carries exactly the eight needed fields (no email, phone or other account data)');
select is(pg_temp.opt('ITL-A') ->> 'id', current_setting('test.e_itl_a'), 'the id is the employee id');
select is(pg_temp.opt('ITL-A') ->> 'full_name', 'ทดสอบ ITL-A', 'the full name is first name + last name');
select is(pg_temp.opt('ITL-A') ->> 'department_code', 'MGT', 'the department code is returned');
select ok(coalesce(pg_temp.opt('ITL-A') ->> 'department_name', '') <> '', 'and the department name');
select is(pg_temp.opt('ITL-A') ->> 'is_active', 'true', 'an active employee is flagged active');
select ok(pg_temp.opt('ITL-A') -> 'linked_user_id' = 'null'::jsonb and pg_temp.opt('ITL-A') -> 'linked_auth_id' = 'null'::jsonb, 'an employee nobody is linked to has null link fields');
select ok(pg_temp.opt('ITL-DEL') is null, 'a deleted employee is not listed');
select ok(pg_temp.opt('ITL-OFF') is null, 'an inactive employee that nobody is linked to is not listed');
select ok(not exists (select 1 from jsonb_array_elements(public.app_itua_employee_options() -> 'employees') e where e ->> 'employee_no' like 'SBX-%'), 'the test-mode personas are invisible in the real mode');

-- 5. การผูก (ผ่าน app_itua_save_user) แล้วรายชื่อสะท้อนผล ---------------------
select is(public.app_itua_save_user(null, '{"auth_id": "link.one", "name_th": "ทดสอบ หนึ่ง", "division": "office"}'::jsonb) ->> 'created', 'true', 'a register user is added');
select is(public.app_itua_save_user(null, '{"auth_id": "link.two", "name_th": "ทดสอบ สอง", "division": "office"}'::jsonb) ->> 'created', 'true', 'and a second one');
select is(public.app_itua_save_user(pg_temp.uid('link.one'), jsonb_build_object('employee_id', current_setting('test.e_itl_c')), 'ผูกบัญชีพนักงาน', pg_temp.ts('link.one')) ->> 'changed', 'true', 'the first user is linked to ITL-C');
select is(pg_temp.opt('ITL-C') ->> 'linked_auth_id', 'link.one', 'the list now shows who ITL-C is linked to (Auth. Name)');
select is(pg_temp.opt('ITL-C') ->> 'linked_user_id', pg_temp.uid('link.one')::text, 'and the register row id');
select ok(pg_temp.opt('ITL-B') -> 'linked_user_id' = 'null'::jsonb, 'other employees stay unlinked');
select throws_ok(format($$ select public.app_itua_save_user(%L, %L::jsonb, 'ผูกซ้ำ', %L) $$, pg_temp.uid('link.two'), jsonb_build_object('employee_id', current_setting('test.e_itl_c'))::text, pg_temp.ts('link.two')::text), '23514', 'พนักงานคนนี้ถูกผูกกับผู้ใช้อื่นในทะเบียนแล้ว', 'the database still refuses a second link to the same employee');
-- พนักงานที่ปิดใช้งานทีหลังแต่ยังถูกผูกอยู่: ต้องยังเห็น (IT จะได้รู้ว่าแถวทะเบียนไหนผูกกับบัญชีที่ปิดแล้ว) · ผูกตอนยังใช้งาน แล้วปิดบัญชีด้วย postgres
reset role;
select set_config('request.jwt.claims', '', true);
update public.employees set is_active = true where employee_no = 'ITL-OFFLINK';
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itua_save_user(pg_temp.uid('link.two'), jsonb_build_object('employee_id', current_setting('test.e_itl_offlink')), 'ผูกบัญชีพนักงาน', pg_temp.ts('link.two')) ->> 'changed', 'true', 'the second user is linked to ITL-OFFLINK while the account is still active');
reset role;
select set_config('request.jwt.claims', '', true);
update public.employees set is_active = false where employee_no = 'ITL-OFFLINK';
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.opt('ITL-OFFLINK') ->> 'linked_auth_id', 'link.two', 'an employee deactivated later is still listed while a register row is linked to it');
select is(pg_temp.opt('ITL-OFFLINK') ->> 'is_active', 'false', 'and flagged inactive');
select is(pg_temp.itl_order(), 'ITL-A,ITL-ADM,ITL-B,ITL-C,ITL-ITADM,ITL-OFFLINK,ITL-SBXADMIN,ITL-STAFF', 'the order stays by employee number with the linked inactive one in place');
select is(public.app_itua_save_user(pg_temp.uid('link.one'), '{"employee_id": null}'::jsonb, 'ยกเลิกการผูก', pg_temp.ts('link.one')) ->> 'changed', 'true', 'the link is removed (null) with a reason');
select ok(pg_temp.opt('ITL-C') -> 'linked_user_id' = 'null'::jsonb and pg_temp.opt('ITL-C') -> 'linked_auth_id' = 'null'::jsonb, 'the list shows ITL-C unlinked again');
select is(public.app_itua_save_user(pg_temp.uid('link.two'), jsonb_build_object('employee_id', current_setting('test.e_itl_c')), 'ย้ายการผูก', pg_temp.ts('link.two')) ->> 'changed', 'true', 'the second user is moved to ITL-C');
select ok(pg_temp.opt('ITL-OFFLINK') is null, 'a deactivated employee drops off the list once nothing is linked to it');
select is(pg_temp.opt('ITL-C') ->> 'linked_auth_id', 'link.two', 'and ITL-C shows its new owner');

-- 6. โหมดทดสอบ ---------------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid) $$, 'an admin enters the test mode as the IT staff persona (not in itas_admins)');
select throws_ok($$ select public.app_itua_employee_options() $$, '42501', 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนสิทธิ์ผู้ใช้ได้', 'the IT staff persona cannot list the employees');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'switching to the IT admin persona (in itas_admins)');
select ok(pg_temp.opt('SBX-IT-ADMIN') is not null and pg_temp.opt('SBX-IT-STAFF') is not null, 'the test mode lists the personas');
select ok(not exists (select 1 from jsonb_array_elements(public.app_itua_employee_options() -> 'employees') e where e ->> 'employee_no' like 'ITL-%'), 'and none of the real employees');
select ok(pg_temp.opt('SBX-IT-ADMIN') -> 'linked_user_id' = 'null'::jsonb, 'a persona is unlinked at first (the real links are invisible in the test mode)');
select is(public.app_itua_save_user(null, '{"auth_id": "link.two", "name_th": "ทดสอบ สอง (โหมดทดสอบ)", "division": "office"}'::jsonb) ->> 'created', 'true', 'the same Auth. Name can exist in the test world');
select is(public.app_itua_save_user(pg_temp.uid('link.two'), jsonb_build_object('employee_id', current_setting('test.p_sbx_it_admin')), 'ผูกบัญชีพนักงานทดสอบ', pg_temp.ts('link.two')) ->> 'changed', 'true', 'a test register row is linked to a persona');
select is(pg_temp.opt('SBX-IT-ADMIN') ->> 'linked_auth_id', 'link.two', 'the test-mode list shows the test-mode link');
select ok(pg_temp.opt('SBX-IT-STAFF') -> 'linked_user_id' = 'null'::jsonb, 'other personas stay unlinked');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select u.employee_id::text from public.itua_users u where u.auth_id = 'link.two' and not u.is_test), current_setting('test.e_itl_c'), 'the real link of link.two (ITL-C) is untouched by the test mode');
select is((select count(*)::int from public.itua_users where not is_test), current_setting('t.real_users')::int + 2, 'only the two real rows added by this test exist (the test mode wrote nothing real)');
select is((select count(*)::int from public.itua_log l where not l.is_test), current_setting('t.real_log')::int + 6, 'real log rows: two created + link + unlink + two moves (the options RPC itself writes no log)');

select * from finish();
rollback;
