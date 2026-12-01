-- ทดสอบใบขอสิทธิ์ IT รอบที่ 1 หลังเจ้าของลองใช้งาน (20270116010000_itar_owner_round1.sql)
--   1) โครงสร้าง: คอลัมน์ชื่อ 4 ช่อง + CHECK + trigger กันแก้/ด่านก่อน INSERT, RPC ใหม่เป็น SECURITY DEFINER + search_path ว่าง + anon เรียกไม่ได้ + ด่าน lab-only
--   2) ใบขอใหม่: ชื่อ 4 ช่องบังคับ (ครบ/ชนิดตัวอักษร/ความยาว) · ประกอบชื่อเต็มให้ · ใบประเภทอื่นเป็น null · ใบเก่า (ไม่มี 4 ช่อง) ยังเปลี่ยนสถานะได้
--   3) ยกเลิกสิทธิ์ทั้งหมด (revoke_all) ยื่นได้เฉพาะ IT · ค้นหาผู้รับสิทธิ์/ยื่นแทนเฉพาะ IT
--   4) app_itar_suggest_auth_id: 2 ตัวแรกของนามสกุล, ชนแล้วขยาย, ชนจนหมดต่อเลข, ตัดอักขระ, โหมดทดสอบแยก, ผู้เรียก, ใช้กับ app_itar_apply ได้จริง
--   5) app_itar_my_rights: เฉพาะของตัวเอง ไม่มีรหัสผ่าน/ช่องลับ/user_id ภายใน · ไม่ผูก = linked false · โหมดทดสอบแยก
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (O-*) ในแผนก ZO* ที่สร้างในไฟล์นี้ · persona SBX-IT-* มาจาก migration ใบสั่งงาน
begin;

create extension if not exists pgtap with schema extensions;
select plan(118);

create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"4c400000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
create function pg_temp.mk(p_type text, p_reason text, p_items jsonb default '[]'::jsonb, p_subject jsonb default null) returns text language sql as $$
  select (select id::text from public.app_itar_create(p_type, p_reason, p_items, p_subject)) $$;
create function pg_temp.e(p_no text) returns text language sql as $$ select current_setting('t.e_' || lower(replace(p_no, '-', '_'))) $$;
-- ชื่อ 4 ช่องของใบขอใหม่ (ต่อด้วย || '{...}' เพื่อเติมช่องอื่น)
create function pg_temp.nm(p_fe text default 'Somchai', p_le text default 'Kaewsri') returns jsonb language sql as $$
  select jsonb_build_object('first_th', 'สมชาย', 'last_th', 'แก้วศรี', 'first_en', p_fe, 'last_en', p_le) $$;
-- ใบขอใหม่ของคนไม่มีบัญชี (ยื่นโดย IT) แล้วคืน Auth. Name ที่ระบบเสนอ
create function pg_temp.sug(p_fe text, p_le text) returns text language plpgsql as $$
declare v_id uuid;
begin
  v_id := pg_temp.mk('new', 'ทดสอบเสนอชื่อ', '[{"kind":"internet","to":true,"note":"ทดสอบ"}]'::jsonb,
                     pg_temp.nm(p_fe, p_le) || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office'))::uuid;
  return public.app_itar_suggest_auth_id(v_id) ->> 'auth_id';
end $$;
create function pg_temp.st(p_id uuid) returns text language sql as $$ select public.app_itar_get_detail(p_id) ->> 'status' $$;

-- 1. โครงสร้าง ----------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'itar_requests'
           and c.column_name in ('subject_first_th', 'subject_last_th', 'subject_first_en', 'subject_last_en') and c.is_nullable = 'YES' and c.data_type = 'text'), 4, 'itar_requests has the four nullable name columns');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.itar_requests'::regclass and conname = 'itar_requests_subject_parts_ck'), 'the four-or-none check exists');
select ok(exists (select 1 from pg_trigger t where t.tgrelid = 'public.itar_requests'::regclass and t.tgname = 'itar_requests_insert_guard' and t.tgtype & 4 = 4 and t.tgtype & 2 = 2 and not t.tgisinternal), 'the insert guard is a BEFORE INSERT row trigger');
select ok(position('subject_first_th' in pg_get_functiondef('private.itar_request_guard()'::regprocedure)) > 0 and position('subject_last_en' in pg_get_functiondef('private.itar_request_guard()'::regprocedure)) > 0, 'the request guard covers the four name columns (they cannot be edited afterwards)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itar_suggest_auth_id', 'app_itar_my_rights')), 2, 'both new RPCs exist');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itar_suggest_auth_id', 'app_itar_my_rights', 'app_itar_create', 'app_itar_search_subjects', 'app_itar_my_role', 'app_itar_get_detail')), 'the new and replaced RPCs are SECURITY DEFINER with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itar_suggest_auth_id', 'app_itar_my_rights') and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))), 'the new RPCs are callable by authenticated and not by anon');
select ok(not has_function_privilege('anon', 'private.itar_request_insert_guard()'::regprocedure, 'execute') and not has_function_privilege('authenticated', 'private.itar_request_insert_guard()'::regprocedure, 'execute'), 'the insert guard function is not callable by users');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%itar%'), 'every itar RPC (including the new ones) has the lab-only guard');
select is((select p.pronargs::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itar_my_rights'), 0, 'app_itar_my_rights takes no parameter (it cannot be pointed at another person)');
select ok(pg_get_functiondef('public.app_itar_my_rights()'::regprocedure) !~* '(pass|secret|licen[sc]e)', 'the "my rights" function mentions no password or secret');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = 'itar_resolve_subject' and pg_get_functiondef(p.oid) ~ 'itar_is_dept_approver'), 'the subject resolver no longer has the department-manager exception');

-- 2. ข้อมูลทดสอบ ----------------------------------------------------------
insert into public.departments (code, name_th, name_en) values
  ('ZOA', 'แผนกทดสอบ O-A (มีผู้จัดการ)', 'ZO A'), ('ZOM', 'แผนกทดสอบ O-M (ทีม IT)', 'ZO M');
insert into auth.users (id, email, raw_user_meta_data)
select ('4c400000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'itao-u' || n || '@test.local', '{}'::jsonb from generate_series(1, 9) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@itao.test', d.id, r.id, ('4c400000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, true
from (values
  (1, 'O-REQ', 'ZOA', 'staff'),
  (2, 'O-MGR', 'ZOA', 'department_manager'),
  (3, 'O-ADM', 'ZOM', 'staff'),
  (4, 'O-HEAD', 'ZOM', 'staff'),
  (5, 'O-ITONLY', 'ZOM', 'staff'),
  (6, 'O-LINK', 'ZOA', 'staff'),
  (7, 'O-OTHER', 'ZOA', 'staff'),
  (8, 'O-NONE', 'ZOA', 'staff'),
  (9, 'O-SBXADMIN', 'ZOM', 'admin')
) as v(n, no, dep, role)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- O-ADM = ผู้ดูแลงาน IT + ผู้อนุมัติขั้น IT + itas_admins · O-HEAD = หัวหน้า IT (ดูอย่างเดียว) · O-ITONLY = ผู้ดูแลงาน IT ที่ไม่อยู่ใน itas_admins
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver, is_it_viewer)
select e.id, v.adm, v.appr, v.head from (values ('O-ADM', true, true, false), ('O-HEAD', false, false, true), ('O-ITONLY', true, false, false)) v(no, adm, appr, head)
join public.employees e on e.employee_no = v.no;
insert into public.itas_admins (employee_id, is_test) select e.id, false from public.employees e where e.employee_no = 'O-ADM';
select count(set_config('t.e_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no like 'O-%';
select count(set_config('t.dept_zoa', (select id::text from public.departments where code = 'ZOA'), true));
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select is((select count(*)::int from public.itar_requests), 0, 'there are no access requests before the tests (clean database)');

-- ทะเบียนสิทธิ์ (ผ่าน RPC ของทะเบียนด้วยสิทธิ์ O-ADM)
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itua_save_folder('ACC', 'แชร์บัญชี', null, 10) $$, 'the register has the ACC folder');
select lives_ok($$ select public.app_itua_save_folder('HR', 'แชร์บุคคล', null, 20) $$, 'the register has the HR folder');
select lives_ok(format($$ select public.app_itua_save_user(null, '{"auth_id": "link.user", "name_th": "ผู้ใช้ผูกบัญชี", "name_en": "Link User", "department_code": "ZOA", "division": "office", "employee_id": "%s"}'::jsonb) $$, pg_temp.e('O-LINK')), 'register user link.user is linked to O-LINK');
select lives_ok(format($$ select public.app_itua_save_user(null, '{"auth_id": "other.user", "name_th": "ผู้ใช้อื่น", "department_code": "ZOA", "division": "factory", "employee_id": "%s"}'::jsonb) $$, pg_temp.e('O-OTHER')), 'register user other.user is linked to O-OTHER');
select lives_ok($$ select public.app_itua_save_user(null, '{"auth_id": "somchai.ka", "name_th": "ซ้ำ หนึ่ง", "department_code": "ZOA", "division": "office"}'::jsonb) $$, 'somchai.ka already exists in the register');
select lives_ok($$ select public.app_itua_save_user(null, '{"auth_id": "jane.li", "name_th": "ซ้ำ สอง", "department_code": "ZOA", "division": "office"}'::jsonb) $$, 'jane.li already exists');
select lives_ok($$ select public.app_itua_save_user(null, '{"auth_id": "amy.k", "name_th": "ซ้ำ สาม", "department_code": "ZOA", "division": "office"}'::jsonb) $$, 'amy.k already exists');
select lives_ok($$ select public.app_itua_save_user(null, '{"auth_id": "gone.pe", "name_th": "ลาออกแล้ว", "department_code": "ZOA", "division": "office"}'::jsonb) $$, 'gone.pe exists too');
select lives_ok($$ select public.app_itua_set_status((select (e ->> 'id')::uuid from jsonb_array_elements(public.app_itua_list_users('gone.pe') -> 'items') e where e ->> 'auth_id' = 'gone.pe'), 'resigned', 'ทดสอบ') $$, 'and gone.pe has resigned (the name stays taken)');
select lives_ok(format($$ select public.app_itua_set_grants((select (e ->> 'id')::uuid from jsonb_array_elements(public.app_itua_list_users('link.user') -> 'items') e where e ->> 'auth_id' = 'link.user'), '[{"kind": "folder", "code": "ACC", "from": null, "to": "F"}, {"kind": "internet", "from": false, "to": true}, {"kind": "program", "code": "IPRIME", "from": false, "to": true}]'::jsonb, 'ตั้งต้นสำหรับทดสอบ') $$), 'link.user has ACC:F, internet and a program');
select lives_ok($$ select public.app_itua_add_email((select (e ->> 'id')::uuid from jsonb_array_elements(public.app_itua_list_users('link.user') -> 'items') e where e ->> 'auth_id' = 'link.user'), 'link.user@itao.test', 'internal') $$, 'and an internal e-mail');
select lives_ok($$ select public.app_itua_set_grants((select (e ->> 'id')::uuid from jsonb_array_elements(public.app_itua_list_users('other.user') -> 'items') e where e ->> 'auth_id' = 'other.user'), '[{"kind": "folder", "code": "HR", "from": null, "to": "R"}]'::jsonb, 'ตั้งต้นสำหรับทดสอบ') $$, 'other.user has HR:R');

-- 3. ใบขอใหม่: ชื่อ 4 ช่อง ----------------------------------------------------
-- (ผู้ดูแลงาน IT ยื่นให้คนที่ไม่มีบัญชี · ต้องระบุแผนกกับฝ่ายด้วย)
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, jsonb_build_object('name_th', 'x y', 'name_en', 'x y', 'department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง) เพื่อใช้สร้างชื่อบัญชีผู้ใช้', 'the old name_th/name_en subject is not enough for a new request');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, (pg_temp.nm() - 'first_th') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง) เพื่อใช้สร้างชื่อบัญชีผู้ใช้', 'the Thai first name is required');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, (pg_temp.nm() - 'last_th') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง) เพื่อใช้สร้างชื่อบัญชีผู้ใช้', 'the Thai last name is required');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, (pg_temp.nm() - 'first_en') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง) เพื่อใช้สร้างชื่อบัญชีผู้ใช้', 'the English first name is required');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, jsonb_set(pg_temp.nm(), '{last_en}', '"   "') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง) เพื่อใช้สร้างชื่อบัญชีผู้ใช้', 'a blank English last name counts as missing');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, pg_temp.nm('Somchai2', 'Kaewsri') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ชื่อและนามสกุลภาษาอังกฤษใช้ได้เฉพาะตัวอักษรอังกฤษ ช่องว่าง ขีด (-) และจุด (.)', 'a digit in the English name is refused');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, pg_temp.nm('Somchai', 'แก้วศรี') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ชื่อและนามสกุลภาษาอังกฤษใช้ได้เฉพาะตัวอักษรอังกฤษ ช่องว่าง ขีด (-) และจุด (.)', 'Thai letters in the English field are refused');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, pg_temp.nm('Somchai', 'O''Neil') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ชื่อและนามสกุลภาษาอังกฤษใช้ได้เฉพาะตัวอักษรอังกฤษ ช่องว่าง ขีด (-) และจุด (.)', 'an apostrophe is not allowed either (only letters, space, hyphen and dot)');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, pg_temp.nm(repeat('A', 81), 'Kaewsri') || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ชื่อและนามสกุลต้องไม่เกิน 80 ตัวอักษรต่อช่อง และไม่มีอักขระควบคุม', 'each name part is limited to 80 characters');
select is(pg_temp.try($$ select pg_temp.mk('new', 'x', '[{"kind":"internet","to":true,"note":"x"}]'::jsonb, jsonb_set(pg_temp.nm(), '{first_th}', to_jsonb('สม' || chr(7) || 'ชาย')) || jsonb_build_object('department_id', current_setting('t.dept_zoa'), 'division', 'office')) $$),
  '23514: ชื่อและนามสกุลต้องไม่เกิน 80 ตัวอักษรต่อช่อง และไม่มีอักขระควบคุม', 'a control character in a Thai name is refused');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itar_requests), 0, 'every refused request left nothing behind');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(5), true);
-- ใบที่ถูกต้อง: ช่องว่างซ้ำถูกย่อ · ประกอบชื่อเต็มให้
select set_config('t.n1', pg_temp.mk('new', 'เข้าทำงานใหม่', '[{"kind":"internet","to":true,"note":"ทดสอบ"}]'::jsonb,
  jsonb_build_object('first_th', '  สมชาย   ใจดี ', 'last_th', 'แก้วศรี', 'first_en', 'Somchai   Jai', 'last_en', 'Kaew-Sri', 'department_id', current_setting('t.dept_zoa'), 'division', 'office')), true);
select is(public.app_itar_get_detail(current_setting('t.n1')::uuid) -> 'subject' ->> 'name_th', 'สมชาย ใจดี แก้วศรี', 'the Thai full name is composed from first + last (extra spaces collapsed)');
select is(public.app_itar_get_detail(current_setting('t.n1')::uuid) -> 'subject' ->> 'name_en', 'Somchai Jai Kaew-Sri', 'the English full name is composed too');
select is(public.app_itar_get_detail(current_setting('t.n1')::uuid) -> 'subject' ->> 'first_th', 'สมชาย ใจดี', 'the detail returns the first Thai name');
select is(public.app_itar_get_detail(current_setting('t.n1')::uuid) -> 'subject' ->> 'last_th', 'แก้วศรี', 'and the last Thai name');
select is(public.app_itar_get_detail(current_setting('t.n1')::uuid) -> 'subject' ->> 'first_en', 'Somchai Jai', 'and the first English name');
select is(public.app_itar_get_detail(current_setting('t.n1')::uuid) -> 'subject' ->> 'last_en', 'Kaew-Sri', 'and the last English name');
-- ใบขอใหม่ของพนักงานที่มีบัญชีแต่ยังไม่อยู่ในทะเบียน: ชื่อที่พิมพ์เป็นต้นทาง (ไม่ใช่ชื่อบัญชีพนักงาน)
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select set_config('t.n2', pg_temp.mk('new', 'เข้าทำงานใหม่', '[{"kind":"internet","to":true,"note":"ทดสอบ"}]'::jsonb, pg_temp.nm('Nonie', 'Nobody') || jsonb_build_object('division', 'office', 'employee_id', pg_temp.e('O-NONE'))), true);
select is(public.app_itar_get_detail(current_setting('t.n2')::uuid) -> 'subject' ->> 'name_en', 'Nonie Nobody', 'a new request for an employee uses the typed names');
select is(public.app_itar_get_detail(current_setting('t.n2')::uuid) -> 'subject' ->> 'name_th', 'สมชาย แก้วศรี', 'also for the Thai name (not the account name)');
select is(public.app_itar_get_detail(current_setting('t.n2')::uuid) -> 'subject' ->> 'has_account', 'true', 'and the account is still recorded for the acknowledgement');
-- ประเภทอื่น: 4 ช่องเป็น null (ส่งมาก็ไม่เก็บ)
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select set_config('t.c1', pg_temp.mk('change', 'ขอเพิ่ม', '[{"kind":"folder","target":"HR","from":null,"to":"R"}]'::jsonb, pg_temp.nm()), true);
select is((public.app_itar_get_detail(current_setting('t.c1')::uuid) -> 'subject' ->> 'first_th'), null, 'a change request does not keep the four name fields');
select is((public.app_itar_get_detail(current_setting('t.c1')::uuid) -> 'subject' ->> 'first_en'), null, 'not the English ones either');
select is(public.app_itar_get_detail(current_setting('t.c1')::uuid) -> 'subject' ->> 'name_en', 'Link User', 'and the names come from the register as before');
reset role;
select set_config('request.jwt.claims', '', true);
-- ด่านของฐานข้อมูล
select is(pg_temp.try(format($$ insert into public.itar_requests (is_test, doc_no, doc_year, doc_seq, requester_id, request_type, reason, department_id, subject_name_th, subject_division)
  values (false, 'X-2', 2026, 9002, '%s', 'new', 'x', current_setting('t.dept_zoa')::uuid, 'x', 'office') $$, pg_temp.e('O-REQ'))),
  '23514: ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง)', 'the database itself refuses a new request without the four names (insert guard)');
select ok(pg_temp.try(format($$ insert into public.itar_requests (is_test, doc_no, doc_year, doc_seq, requester_id, request_type, reason, department_id, subject_name_th, subject_division, subject_first_th, subject_last_th)
  values (false, 'X-3', 2026, 9003, '%s', 'change', 'x', current_setting('t.dept_zoa')::uuid, 'x', 'office', 'ก', 'ข') $$, pg_temp.e('O-REQ'))) like '23514%itar_requests_subject_parts_ck%', 'three of four names missing breaks the four-or-none check');
-- ใบเก่า (ก่อน migration นี้) ไม่มี 4 ช่อง: ยังเปลี่ยนสถานะได้ และแก้ 4 ช่องย้อนหลังไม่ได้
alter table public.itar_requests disable trigger itar_requests_insert_guard;
insert into public.itar_requests (is_test, doc_no, doc_year, doc_seq, requester_id, request_type, reason, department_id, subject_name_th, subject_name_en, subject_department_code, subject_division, status)
values (false, 'OLD-NEW-1', 2026, 9004, pg_temp.e('O-ITONLY')::uuid, 'new', 'ใบเก่า', current_setting('t.dept_zoa')::uuid, 'ผู้ใช้เก่า', 'Old Person', 'ZOA', 'office', 'pending_dept');
alter table public.itar_requests enable trigger itar_requests_insert_guard;
select count(set_config('t.old', (select id::text from public.itar_requests where doc_no = 'OLD-NEW-1'), true));
select is(pg_temp.try($$ update public.itar_requests set status = 'cancelled' where doc_no = 'OLD-NEW-1' $$), 'OK', 'an old "new" request without the four names can still change status (no check blocks it)');
select is(pg_temp.try($$ update public.itar_requests set subject_first_en = 'Old' where doc_no = 'OLD-NEW-1' $$), '42501: ใบขอสิทธิ์แก้ไขเนื้อหาไม่ได้ เปลี่ยนได้แค่สถานะ (ถ้าต้องแก้ ให้ยกเลิกแล้วยื่นใหม่)', 'the four names cannot be added or edited afterwards');
select is(pg_temp.try($$ update public.itar_requests set subject_first_en = 'Old' where doc_no = 'OLD-NEW-1' $$) like '42501%', true, 'the guard raises insufficient_privilege');

-- 4. ยกเลิกสิทธิ์ทั้งหมดเฉพาะ IT · ค้นหาผู้รับสิทธิ์เฉพาะ IT -----------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.try($$ select pg_temp.mk('revoke_all', 'ลาออก') $$), '42501: ยกเลิกสิทธิ์ทั้งหมด (ลาออก/ย้าย) ยื่นได้เฉพาะผู้ดูแลงาน IT เท่านั้น', 'an employee cannot file a revoke_all for himself');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.try(format($$ select pg_temp.mk('revoke_all', 'ลาออก', '[]'::jsonb, '{"employee_id": "%s"}'::jsonb) $$, pg_temp.e('O-LINK'))), '42501: ยกเลิกสิทธิ์ทั้งหมด (ลาออก/ย้าย) ยื่นได้เฉพาะผู้ดูแลงาน IT เท่านั้น', 'a department manager cannot revoke a subordinate of his own department');
select is(pg_temp.try($$ select public.app_itar_form_context('revoke_all') $$), '42501: ยกเลิกสิทธิ์ทั้งหมด (ลาออก/ย้าย) ยื่นได้เฉพาะผู้ดูแลงาน IT เท่านั้น', 'the form context refuses him too (no blank revoke form)');
select is(pg_temp.try($$ select public.app_itar_search_subjects('o-link') $$), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ค้นหาผู้รับสิทธิ์ได้', 'and he cannot search for subjects');
select is(public.app_itar_my_role() ->> 'can_file_for_others', 'false', 'my_role says a department manager cannot file for others');
select is(public.app_itar_my_role() ->> 'is_dept_approver', 'true', 'while he is still a department approver (approving is unchanged)');
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select is(pg_temp.try(format($$ select pg_temp.mk('revoke_all', 'ลาออก', '[]'::jsonb, '{"employee_id": "%s"}'::jsonb) $$, pg_temp.e('O-LINK'))), 'OK', 'an IT admin (not an approver, not in itas_admins) can file a revoke_all');
select is(public.app_itar_my_role() ->> 'can_file_for_others', 'true', 'and my_role says IT can file for others');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.try(format($$ select pg_temp.mk('revoke_all', 'ลาออก', '[]'::jsonb, '{"employee_id": "%s"}'::jsonb) $$, pg_temp.e('O-OTHER'))), 'OK', 'the IT admin who is also the approver can file one too');
select ok(jsonb_array_length(public.app_itar_search_subjects('o-') -> 'employees') >= 8, 'the IT admin can still search every employee');
-- ปุ่มถอนใบของตัวเอง (ยกเลิกใบขอสิทธิ์) ไม่เกี่ยว: ผู้ยื่นยังยกเลิกใบของตัวเองได้
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select is(pg_temp.try(format($$ select public.app_itar_cancel('%s', 'ไม่ต้องการแล้ว') $$, current_setting('t.c1'))), 'OK', 'an employee can still withdraw his own request (cancel is not the revoke_all)');
select is(pg_temp.st(current_setting('t.c1')::uuid), 'cancelled', 'and it is cancelled');

-- 5. เสนอ Auth. Name ---------------------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.sug('Pimchai', 'Srisuk'), 'pimchai.sr', 'two letters of the last name by default');
select is(pg_temp.sug('Somchai', 'Kaewsri'), 'somchai.kae', 'a taken name (somchai.ka) grows to three letters');
select is(public.app_itar_suggest_auth_id(current_setting('t.n1')::uuid) ->> 'auth_id', 'somchaijai.ka' , 'spaces and hyphens are stripped: "Somchai Jai" + "Kaew-Sri" -> somchaijai.ka (free)') ;
select is(pg_temp.sug('Jane', 'Li'), 'jane.li2', 'a taken name with a two-letter last name has no more letters: a number is appended');
select is(pg_temp.sug('Amy', 'K'), 'amy.k2', 'a one-letter last name also falls back to a number');
select is(pg_temp.sug('Gone', 'Person'), 'gone.per', 'a resigned user still holds the name (gone.pe is taken) so the next length is used');
select is(pg_temp.sug('MARY-ANN', 'De La Cruz'), 'maryann.de', 'upper case is lowered and spaces/hyphens are stripped from both parts');
select is(pg_temp.sug('Somchai', 'Kaewsri'), 'somchai.kae', 'the suggestion is stable (nothing is reserved by asking)');
-- ซ้ำกันสองระดับ: เพิ่ม somchai.kae เข้าทะเบียนจริง แล้วถามใหม่
select lives_ok($$ select public.app_itua_save_user(null, '{"auth_id": "somchai.kae", "name_th": "ซ้ำ สี่", "department_code": "ZOA", "division": "office"}'::jsonb) $$, 'somchai.kae gets taken as well');
select is(pg_temp.sug('Somchai', 'Kaewsri'), 'somchai.kaew', 'then four letters are used');
select lives_ok($$ select public.app_itua_save_user(null, '{"auth_id": "jane.li2", "name_th": "ซ้ำ ห้า", "department_code": "ZOA", "division": "office"}'::jsonb) $$, 'jane.li2 gets taken');
select is(pg_temp.sug('Jane', 'Li'), 'jane.li3', 'then the next number is used');
-- ใบเก่าที่ไม่มี 4 ช่อง: ตัดคำสุดท้ายของ name_en เป็นนามสกุล ("Old Person" -> old.pe)
select is(public.app_itar_suggest_auth_id(current_setting('t.old')::uuid) ->> 'auth_id', 'old.pe', 'an old "new" request without the four names splits subject_name_en at the last word');
-- ใบที่ไม่ใช่ใบขอใหม่ / ไม่พบ
select is(pg_temp.try(format($$ select public.app_itar_suggest_auth_id('%s') $$, current_setting('t.c1'))), '23514: เฉพาะใบขอสิทธิ์ใหม่ที่ต้องสร้างชื่อบัญชีผู้ใช้ (Auth. Name)', 'only a "new" request needs an Auth. Name');
select is(pg_temp.try(format($$ select public.app_itar_suggest_auth_id('%s') $$, gen_random_uuid())), '23514: ไม่พบใบขอสิทธิ์นี้', 'an unknown request id is refused');
-- ผู้เรียกที่ไม่ใช่ผู้บันทึกลงทะเบียน
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select is(pg_temp.try(format($$ select public.app_itar_suggest_auth_id('%s') $$, current_setting('t.n1'))), '42501: เฉพาะผู้ดูแลงาน IT ที่อยู่ในรายชื่อผู้ใช้ทะเบียนสิทธิ์เท่านั้นที่บันทึกสิทธิ์ลงทะเบียนได้', 'an IT admin outside itas_admins cannot ask for a suggestion');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.try(format($$ select public.app_itar_suggest_auth_id('%s') $$, current_setting('t.n1'))), '42501: เฉพาะผู้ดูแลงาน IT ที่อยู่ในรายชื่อผู้ใช้ทะเบียนสิทธิ์เท่านั้นที่บันทึกสิทธิ์ลงทะเบียนได้', 'a department manager cannot');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.try(format($$ select public.app_itar_suggest_auth_id('%s') $$, current_setting('t.n1'))), '42501: เฉพาะผู้ดูแลงาน IT ที่อยู่ในรายชื่อผู้ใช้ทะเบียนสิทธิ์เท่านั้นที่บันทึกสิทธิ์ลงทะเบียนได้', 'nor an ordinary employee');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.try(format($$ select public.app_itar_suggest_auth_id('%s') $$, current_setting('t.n1'))), '42501: กรุณาเข้าสู่ระบบ', 'nor a caller without a session');

-- ใช้คำแนะนำกับการบันทึกลงทะเบียนจริง (ใบ n1: ผจก. แผนกอนุมัติ -> ผู้อนุมัติขั้น IT -> รับงาน -> บันทึก)
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.n1')), 'the department manager approves the new-user request');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.n1')), 'the IT approver approves it');
select lives_ok(format($$ select public.app_itar_start('%s') $$, current_setting('t.n1')), 'IT takes the work');
select is(public.app_itar_suggest_auth_id(current_setting('t.n1')::uuid) ->> 'auth_id', 'somchaijai.ka', 'the suggestion for the request is still free before it is applied');
select lives_ok(format($$ select public.app_itar_apply('%s', jsonb_build_array(jsonb_build_object('item_id', (public.app_itar_get_detail('%s') -> 'items' -> 0 ->> 'id'), 'decision', 'applied')), null,
  jsonb_build_object('auth_id', public.app_itar_suggest_auth_id('%s') ->> 'auth_id')) $$, current_setting('t.n1'), current_setting('t.n1'), current_setting('t.n1')), 'IT applies the request with the suggested Auth. Name');
select is((select u ->> 'name_th' from jsonb_array_elements(public.app_itua_list_users('somchaijai.ka') -> 'items') u where u ->> 'auth_id' = 'somchaijai.ka'), 'สมชาย ใจดี แก้วศรี', 'the register user was created with the composed Thai name');
select is((select u ->> 'name_en' from jsonb_array_elements(public.app_itua_list_users('somchaijai.ka') -> 'items') u where u ->> 'auth_id' = 'somchaijai.ka'), 'Somchai Jai Kaew-Sri', 'and the composed English name');
select is(public.app_itar_suggest_auth_id(current_setting('t.n1')::uuid) ->> 'auth_id', 'somchaijai.kae', 'asking again after the apply moves on (the new user holds the name)');

-- 6. สิทธิ์ของฉัน -------------------------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select is(public.app_itar_my_rights() ->> 'linked', 'true', 'an employee linked to a register user gets his rights');
select is((select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(public.app_itar_my_rights()) k), 'linked,rights', 'the answer has only linked + rights');
select is((select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(public.app_itar_my_rights() -> 'rights') k),
  'auth_id,department_code,division,emails,folders,granted_doc_no,granted_on,internet,name_en,name_th,programs,status', 'the rights carry exactly the register facts (no internal user id, no secret)');
select is(public.app_itar_my_rights() -> 'rights' ->> 'auth_id', 'link.user', 'it is the Auth. Name of his own register user');
select is((select string_agg((f ->> 'code') || ':' || (f ->> 'level'), ',') from jsonb_array_elements(public.app_itar_my_rights() -> 'rights' -> 'folders') f), 'ACC:F', 'with his folder rights');
select is(public.app_itar_my_rights() -> 'rights' ->> 'internet', 'true', 'the internet flag');
select is(jsonb_array_length(public.app_itar_my_rights() -> 'rights' -> 'programs'), 1, 'the program rights');
select is(public.app_itar_my_rights() -> 'rights' -> 'emails' -> 0 ->> 'address', 'link.user@itao.test', 'and his active e-mail address');
select ok(public.app_itar_my_rights()::text !~* '(pass|secret|licen[sc]e)', 'no password or secret appears anywhere in the answer');
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select is(public.app_itar_my_rights() -> 'rights' ->> 'auth_id', 'other.user', 'another employee gets only his own register user');
select is((select string_agg((f ->> 'code') || ':' || (f ->> 'level'), ',') from jsonb_array_elements(public.app_itar_my_rights() -> 'rights' -> 'folders') f), 'HR:R', 'and his own folders (nothing of link.user)');
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select is(public.app_itar_my_rights(), '{"linked": false}'::jsonb, 'an employee without a register user gets linked = false');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(public.app_itar_my_rights(), '{"linked": false}'::jsonb, 'a department manager sees nothing of his subordinates (only himself)');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(public.app_itar_my_rights(), '{"linked": false}'::jsonb, 'an IT admin gets the same rule (no staff shortcut)');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.try($$ select public.app_itar_my_rights() $$), '42501: กรุณาเข้าสู่ระบบ', 'a caller without a session is refused');

-- 7. โหมดทดสอบแยกจากของจริง ----------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(9), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'the admin enters the test mode as the IT admin persona');
select lives_ok(format($$ select public.app_itua_save_user(null, '{"auth_id": "sbx.admin", "name_th": "ผู้ดูแลทดสอบ", "name_en": "Sbx Admin", "department_code": "IT", "division": "office", "employee_id": "%s"}'::jsonb) $$, current_setting('test.p_sbx_it_admin')), 'a test register user is linked to the persona');
select is(public.app_itar_my_rights() -> 'rights' ->> 'auth_id', 'sbx.admin', 'in test mode the persona sees the test register user');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_approver')::uuid) $$, 'switching to another persona');
select is(public.app_itar_my_rights(), '{"linked": false}'::jsonb, 'which has no register user (and sees nothing of the real or the other test ones)');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'back to the IT admin persona');
select is(pg_temp.sug('Somchai', 'Kaewsri'), 'somchai.ka', 'the suggestion looks only at the test register (real somchai.ka does not collide)');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
select is(public.app_itar_my_rights(), '{"linked": false}'::jsonb, 'outside the test mode the admin account has no real register user');
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select is(public.app_itar_my_rights() -> 'rights' ->> 'auth_id', 'link.user', 'a real employee still gets the real user (the test one never leaks)');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itua_users where is_test and auth_id = 'sbx.admin'), 1, 'the test register user exists only as a test row');

select * from finish();
rollback;
