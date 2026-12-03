-- ทดสอบ 20270203010000_office_gm_register_readonly.sql (เจ้าของตัดสิน 03/12/2026)
--   ผู้จัดการทั่วไป (coalesce(acting_role_id, role_id) = general_manager) ดูทะเบียนอุปกรณ์ IT (itas) และทะเบียนสิทธิ์ผู้ใช้ (itua) แบบอ่านอย่างเดียว
--   A) โครงสร้าง: ฟังก์ชันใหม่ SECURITY DEFINER + search_path ว่าง ถอนสิทธิ์ anon/authenticated · ไม่มี RPC สาธารณะใหม่ · RPC เขียน/ตู้เซฟไม่เรียกด่านอ่านใหม่
--   B) helper กลาง office_has_role: ตาม acting · active/ไม่ถูกลบ/ไม่ใช่บัญชีทดสอบ
--   C) my_access: ผู้ดูแล (itas_admins) = can_edit true · ผู้จัดการทั่วไป = read_only true (allowed ยัง false) · คนอื่นทุกคีย์ false
--   D) ผู้จัดการทั่วไปอ่านได้ทุก RPC อ่าน (itas 5 + itua 4) · ได้ข้อมูลอุปกรณ์แบบตัดค่าลับ (secrets = {} / ประวัติไม่มีคีย์ secrets) ส่วนผู้ดูแลได้ครบเหมือนเดิม
--   E) ผู้จัดการทั่วไปเรียก RPC เขียน/ตั้งค่า/ตู้เซฟ/ล้างข้อมูลทดสอบทุกตัวแล้วถูกปฏิเสธ และข้อมูลไม่เปลี่ยน
--   F) คนอื่นยังเข้าไม่ได้: admin ที่ไม่ใช่ผู้จัดการทั่วไป, พนักงาน, it_admin ใบสั่งงานที่ไม่อยู่ใน itas_admins, ผู้จัดการทั่วไปที่ปิดใช้งาน, ไม่ล็อกอิน, anon
--   G) โหมดทดสอบ: ผู้จัดการทั่วไปที่เข้าโหมดทดสอบ (ผู้ทำรายการเป็น persona) ไม่มีสิทธิ์ (กติกาเดียวกับ #492)
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (GMR-*) · persona SBX-IT-* มาจาก migration ใบสั่งงาน IT
begin;

create extension if not exists pgtap with schema extensions;
select plan(163);

create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"5b100000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
-- envelope ที่รูปแบบถูกต้อง (ไม่ใช่การเข้ารหัสจริง) · ใช้เป็น "ค่าลับ" ในการทดสอบ
create function pg_temp.env(p_seed integer, p_bytes integer default 32) returns jsonb language sql as $$
  select jsonb_build_object('v', 1,
    'n', replace(encode(decode(lpad(to_hex(p_seed), 24, '0'), 'hex'), 'base64'), chr(10), ''),
    'c', replace(encode(decode(repeat(lpad(to_hex(p_seed), 2, '0'), p_bytes), 'hex'), 'base64'), chr(10), '')) $$;
create function pg_temp.uid(p_auth text) returns uuid language sql as $$
  select (e ->> 'id')::uuid from jsonb_array_elements(public.app_itua_list_users(p_auth) -> 'items') e where e ->> 'auth_id' = p_auth $$;

-- 1. โครงสร้าง ----------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('office_has_role', 'itas_is_register_reader', 'itas_require_reader', 'itua_require_reader', 'itas_asset_view')), 'the new private functions are SECURITY DEFINER with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('office_has_role', 'itas_is_register_reader', 'itas_require_reader', 'itua_require_reader', 'itas_asset_view', 'itas_strip_secrets') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'none of the new private functions can be called by anon or authenticated');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_itas\_%' or p.proname like 'app\_itua\_%')), 23, 'the public register RPC set did not grow (itas 11 incl. my_access + itua 12 = 23 by name; the two purge functions have other names)');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_itas\_%' or p.proname like 'app\_itua\_%')), 'every register RPC is still SECURITY DEFINER, empty search_path, authenticated yes and anon no');
-- ด่านอ่านใหม่ใช้เฉพาะ RPC อ่าน: RPC เขียน/ตู้เซฟ/ผูกบัญชี/ล้างทดสอบ ต้องไม่เรียก
select is((select string_agg(p.proname, ',' order by p.proname collate "C") from pg_proc p where p.pronamespace = 'public'::regnamespace and pg_get_functiondef(p.oid) ~ 'itas_require_reader|itua_require_reader|itas_is_register_reader'), 'app_itas_asset_history,app_itas_get_asset,app_itas_host_overview,app_itas_list_assets,app_itas_list_types,app_itas_my_access,app_itua_get_user,app_itua_list_catalog,app_itua_list_users,app_itua_matrix', 'exactly the nine read RPCs plus my_access use the new reader gate');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itas_save_type', 'app_itas_save_asset', 'app_itas_vault_get', 'app_itas_vault_init', 'app_itas_vault_rotate', 'app_itua_save_user', 'app_itua_set_status', 'app_itua_set_grants', 'app_itua_add_email', 'app_itua_close_email', 'app_itua_save_folder', 'app_itua_save_program', 'app_itua_employee_options') and pg_get_functiondef(p.oid) ~ 'office_has_role|general_manager|register_reader|require_reader'), 'no write, vault or link RPC knows about the general manager');
select ok(pg_get_functiondef('public.app_itas_vault_get()'::regprocedure) ~ 'itas_require_admin' and pg_get_functiondef('public.app_itas_vault_init(text,integer,text,jsonb,integer,text,jsonb,text)'::regprocedure) ~ 'itas_require_admin', 'the vault RPCs still require the allowlist');
select ok(pg_get_functiondef('public.app_itas_get_asset(uuid)'::regprocedure) !~ 'itas_asset_json\(', 'the readers no longer call the raw asset JSON (they go through the secret-stripping view)');

-- 2. ข้อมูลทดสอบ -------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data)
select ('5b100000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'gmr-' || n || '@test.local', '{}'::jsonb from generate_series(1, 8) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@gmr.test', d.id, r.id, ('5b100000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, v.active
from (values
  (1, 'GMR-ADM', 'MGT', 'staff', true),
  (2, 'GMR-GM', 'MGT', 'general_manager', true),
  (3, 'GMR-ACT', 'MGT', 'admin', true),
  (4, 'GMR-ADMIN', 'MGT', 'admin', true),
  (5, 'GMR-STAFF', 'MGT', 'staff', true),
  (6, 'GMR-GMOFF', 'MGT', 'general_manager', false),
  (7, 'GMR-ITADM', 'MGT', 'staff', true),
  (8, 'GMR-ADMGM', 'MGT', 'general_manager', true)
) as v(n, no, dep, role, active)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- GMR-ACT = admin ที่ตั้ง "ทำหน้าที่แทน" ผู้จัดการทั่วไป (เหมือน FANG) · GMR-ADMGM = ผู้จัดการทั่วไปที่อยู่ใน itas_admins ด้วย (ต้องได้สิทธิ์เต็ม ไม่ลดลง)
update public.employees set acting_role_id = (select id from public.roles where code = 'general_manager') where employee_no = 'GMR-ACT';
-- GMR-ADM = ผู้ดูแลทะเบียน (itas_admins จริง) · GMR-ADMGM = ผู้จัดการทั่วไป + ผู้ดูแลทะเบียน · GMR-ITADM = it_admin ใบสั่งงาน IT ที่ไม่อยู่ใน itas_admins
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver) select e.id, true, false from public.employees e where e.employee_no = 'GMR-ITADM';
insert into public.itas_admins (employee_id, is_test) select e.id, false from public.employees e where e.employee_no in ('GMR-ADM', 'GMR-ADMGM');
select count(set_config('t.e_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no like 'GMR-%';
select count(set_config('t.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no in ('SBX-IT-STAFF', 'SBX-IT-ADMIN', 'SBX-IT-APPROVER');

-- 3. helper กลาง office_has_role ----------------------------------------------
select is(private.office_has_role(current_setting('t.e_gmr_gm')::uuid, 'general_manager'), true, 'office_has_role: a real general manager');
select is(private.office_has_role(current_setting('t.e_gmr_act')::uuid, 'general_manager'), true, 'office_has_role: an admin acting as general manager (acting_role_id wins)');
select is(private.office_has_role(current_setting('t.e_gmr_act')::uuid, 'admin'), false, 'office_has_role: the acting admin is NOT counted as admin by this helper (it asks about the working role)');
select is(private.office_has_role(current_setting('t.e_gmr_admin')::uuid, 'general_manager'), false, 'office_has_role: a plain admin is not a general manager');
select is(private.office_has_role(current_setting('t.e_gmr_staff')::uuid, 'general_manager'), false, 'office_has_role: staff is not');
select is(private.office_has_role(current_setting('t.e_gmr_gmoff')::uuid, 'general_manager'), false, 'office_has_role: an inactive general manager is not');
select is(private.office_has_role(current_setting('t.p_sbx_it_admin')::uuid, 'general_manager'), false, 'office_has_role: a test-mode persona is never a general manager');
select is(private.office_has_role(null, 'general_manager'), false, 'office_has_role: null employee');
select is(private.office_has_role(current_setting('t.e_gmr_gm')::uuid, null), false, 'office_has_role: null role code');
select is(private.office_has_role(current_setting('t.e_gmr_gm')::uuid, 'no_such_role'), false, 'office_has_role: unknown role code');

-- 4. ข้อมูลทะเบียนที่มีค่าลับ (สร้างโดยผู้ดูแล) --------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.com_id', (public.app_itas_save_asset(gen_random_uuid(), 'COMPUTER', '{"device_code": "gmr01", "name": "เครื่องทดสอบผู้จัดการทั่วไป", "status": "in_use"}'::jsonb, '{"auth_name": "gmr.test", "os": "Windows 11"}'::jsonb,
  jsonb_build_object('ip', pg_temp.env(1), 'license_os', pg_temp.env(2, 64)), null) -> 'asset' ->> 'id'), true);
select set_config('t.mon_id', (public.app_itas_save_asset(null, 'MONITOR', '{"name": "จอทดสอบ", "host_code": "gmr01", "slot": "Port 1", "status": "in_use"}'::jsonb) -> 'asset' ->> 'id'), true);
-- แก้ครั้งที่สอง เพื่อให้ประวัติมีทั้ง old_values และ new_values ที่ติดค่าลับ
select is(public.app_itas_save_asset(current_setting('t.com_id')::uuid, null, '{"note": "แก้ครั้งที่สอง"}'::jsonb, '{}'::jsonb, '{}'::jsonb,
  (public.app_itas_get_asset(current_setting('t.com_id')::uuid) ->> 'updated_at')::timestamptz) ->> 'changed', 'true', 'the register admin edits the computer (the history now has old and new secret-bearing rows)');
select is(public.app_itua_save_user(null, '{"auth_id": "gmr.one", "name_th": "ทดสอบ หนึ่ง", "division": "office"}'::jsonb) ->> 'created', 'true', 'the register admin adds a user to the access register');
select is(public.app_itua_save_folder('GMR1', 'โฟลเดอร์ทดสอบ', 'อธิบาย', 5) ->> 'code', 'GMR1', 'and a folder');
select is(public.app_itua_set_grants(pg_temp.uid('gmr.one'), '[{"kind": "folder", "code": "GMR1", "from": null, "to": "R"}]'::jsonb, 'ให้สิทธิ์ทดสอบ') ->> 'applied', '1', 'and a folder grant');
reset role;
select set_config('request.jwt.claims', '', true);
select set_config('t.users_before', (select count(*)::text from public.itua_users), true);
select set_config('t.assets_before', (select count(*)::text from public.itas_assets), true);
select set_config('t.alog_before', (select count(*)::text from public.itas_asset_log), true);
select set_config('t.ulog_before', (select count(*)::text from public.itua_log), true);
select set_config('t.vault_before', (select count(*)::text from public.itas_vault), true);

-- 5. my_access -------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itas_my_access(), '{"allowed": true, "is_test": false, "can_view": true, "can_edit": true, "read_only": false}'::jsonb, 'my_access: the register admin keeps allowed true and gains can_edit true');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(public.app_itas_my_access(), '{"allowed": false, "is_test": false, "can_view": true, "can_edit": false, "read_only": true}'::jsonb, 'my_access: a general manager is read-only (allowed stays false so an old web page never opens the edit screen)');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(public.app_itas_my_access(), '{"allowed": false, "is_test": false, "can_view": true, "can_edit": false, "read_only": true}'::jsonb, 'my_access: an admin acting as general manager is read-only too');
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select is(public.app_itas_my_access(), '{"allowed": true, "is_test": false, "can_view": true, "can_edit": true, "read_only": false}'::jsonb, 'my_access: a general manager who is also in itas_admins keeps full rights (not downgraded)');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(public.app_itas_my_access(), '{"allowed": false, "is_test": false, "can_view": false, "can_edit": false, "read_only": false}'::jsonb, 'my_access: a plain admin gets nothing (other admins are unchanged)');
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select is(public.app_itas_my_access(), '{"allowed": false, "is_test": false, "can_view": false, "can_edit": false, "read_only": false}'::jsonb, 'my_access: staff gets nothing');
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select is(public.app_itas_my_access(), '{"allowed": false, "is_test": false, "can_view": false, "can_edit": false, "read_only": false}'::jsonb, 'my_access: an itwo it_admin outside the allowlist gets nothing');

-- 6. ผู้จัดการทั่วไปอ่านได้ทุก RPC อ่าน + ตัดค่าลับ ------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.try('select public.app_itas_list_types()'), 'OK', 'GM reads the type list');
select ok(jsonb_array_length(public.app_itas_list_types()) = 23, 'and sees all 23 types');
select is(pg_temp.try('select public.app_itas_list_assets()'), 'OK', 'GM reads the asset list');
select ok((public.app_itas_list_assets() ->> 'total')::int = 2, 'and sees both assets');
select is((select e -> 'secrets' from jsonb_array_elements(public.app_itas_list_assets() -> 'items') e where e ->> 'device_code' = 'GMR01'), '{}'::jsonb, 'GM list: the computer secrets are stripped to {}');
select is((select e ->> 'name' from jsonb_array_elements(public.app_itas_list_assets() -> 'items') e where e ->> 'device_code' = 'GMR01'), 'เครื่องทดสอบผู้จัดการทั่วไป', 'GM list: everything else is intact');
select is(public.app_itas_get_asset(current_setting('t.com_id')::uuid) -> 'secrets', '{}'::jsonb, 'GM get_asset: secrets stripped');
select is(public.app_itas_get_asset(current_setting('t.com_id')::uuid) -> 'attrs' ->> 'auth_name', 'gmr.test', 'GM get_asset: the non-secret specific fields are visible');
select ok(public.app_itas_get_asset(current_setting('t.com_id')::uuid)::text !~ '"(v|n|c)"\s*:', 'GM get_asset: no envelope (v/n/c) appears anywhere in the JSON');
select is(pg_temp.try('select public.app_itas_asset_history(' || quote_literal(current_setting('t.com_id')) || ')'), 'OK', 'GM reads the asset history');
select ok(jsonb_array_length(public.app_itas_asset_history(current_setting('t.com_id')::uuid) -> 'log') = 2, 'GM history: created + updated log rows');
select ok(not exists (select 1 from jsonb_array_elements(public.app_itas_asset_history(current_setting('t.com_id')::uuid) -> 'log') l where (l -> 'new_values') ? 'secrets' or (l -> 'old_values') ? 'secrets'), 'GM history: no old_values/new_values carries a secrets key');
select ok(public.app_itas_asset_history(current_setting('t.com_id')::uuid)::text !~ '"(v|n|c)"\s*:', 'GM history: no ciphertext envelope anywhere');
select ok((select (l -> 'new_values' ->> 'name') = 'เครื่องทดสอบผู้จัดการทั่วไป' from jsonb_array_elements(public.app_itas_asset_history(current_setting('t.com_id')::uuid) -> 'log') l where l ->> 'action' = 'created'), 'GM history: other columns of the row are still there');
select ok(jsonb_array_length(public.app_itas_asset_history(current_setting('t.mon_id')::uuid) -> 'moves') = 1, 'GM history: moves are readable');
select ok(public.app_itas_host_overview('GMR01') -> 'device' ->> 'device_code' = 'GMR01' and (public.app_itas_host_overview('GMR01') ->> 'total_parts')::int = 1, 'GM host overview: the computer and its one part');
select is(public.app_itas_host_overview('GMR01') -> 'device' -> 'secrets', '{}'::jsonb, 'GM host overview: the computer secrets are stripped');
select ok(public.app_itas_host_overview('GMR01')::text !~ '"(v|n|c)"\s*:', 'GM host overview: no envelope anywhere');
select is(pg_temp.try('select public.app_itua_list_users()'), 'OK', 'GM reads the user list');
select is((public.app_itua_list_users() ->> 'total')::int, 1, 'and sees the one user');
select is(pg_temp.try('select public.app_itua_get_user(' || quote_literal(pg_temp.uid('gmr.one')::text) || ')'), 'OK', 'GM reads one user (folders, emails, programs, log)');
select is(jsonb_array_length(public.app_itua_get_user(pg_temp.uid('gmr.one')) -> 'folders'), 1, 'GM user page: the folder grant is there');
select is(pg_temp.try('select public.app_itua_matrix()'), 'OK', 'GM reads the matrix');
select is((public.app_itua_matrix() -> 'rows' -> 0 -> 'levels' ->> 'GMR1'), 'R', 'GM matrix: the grant level shows');
select is(pg_temp.try('select public.app_itua_list_catalog()'), 'OK', 'GM reads the folder and program catalog');
-- ผู้จัดการทั่วไปที่ทำหน้าที่แทน (admin acting) ก็เหมือนกัน
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(public.app_itas_get_asset(current_setting('t.com_id')::uuid) -> 'secrets', '{}'::jsonb, 'an admin acting as GM also gets the stripped asset');
select is(pg_temp.try('select public.app_itua_list_users()'), 'OK', 'and reads the user register');
-- ผู้ดูแลทะเบียน: ได้ครบเหมือนเดิม (ciphertext ยังอยู่)
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itas_get_asset(current_setting('t.com_id')::uuid) -> 'secrets' -> 'ip', pg_temp.env(1), 'the register admin still gets the secret ciphertext back exactly');
select ok((select (e -> 'secrets' -> 'ip') = pg_temp.env(1) from jsonb_array_elements(public.app_itas_list_assets() -> 'items') e where e ->> 'device_code' = 'GMR01'), 'the register admin list: ip secret intact');
select ok(exists (select 1 from jsonb_array_elements(public.app_itas_asset_history(current_setting('t.com_id')::uuid) -> 'log') l where (l -> 'new_values') ? 'secrets'), 'the register admin history still has the secrets key in new_values');
select ok((public.app_itas_host_overview('GMR01') -> 'device' -> 'secrets' -> 'license_os') = pg_temp.env(2, 64), 'the register admin host overview keeps secrets');
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select is(public.app_itas_get_asset(current_setting('t.com_id')::uuid) -> 'secrets' -> 'ip', pg_temp.env(1), 'a GM who is also a register admin gets the full data (not stripped)');

-- 7. ผู้จัดการทั่วไปเขียน/ตั้งค่า/ตู้เซฟ ไม่ได้ ---------------------------------------
create temp table pg_temp_writes (name text, sql text);
insert into pg_temp_writes values
  ('itas save_type', $$ select public.app_itas_save_type('ZZ_GM', 'ทดสอบ') $$),
  ('itas save_asset (new)', $$ select public.app_itas_save_asset(null, 'MONITOR', '{"name": "x"}'::jsonb) $$),
  ('itas save_asset (edit)', format($$ select public.app_itas_save_asset(%L::uuid, null, '{"note": "แก้โดย GM"}'::jsonb, '{}'::jsonb, '{}'::jsonb, now()) $$, current_setting('t.com_id'))),
  ('itas vault_get', $$ select public.app_itas_vault_get() $$),
  ('itas vault_init', $$ select public.app_itas_vault_init('PBKDF2-SHA256', 600000, 'AAAAAAAAAAAAAAAAAAAAAA==', '{}'::jsonb, 600000, 'AAAAAAAAAAAAAAAAAAAAAA==', '{}'::jsonb, 'x') $$),
  ('itas vault_rotate', $$ select public.app_itas_vault_rotate(1, 'change_password') $$),
  ('itas purge', $$ select public.app_sandbox_purge_itas() $$),
  ('itua save_user (new)', $$ select public.app_itua_save_user(null, '{"auth_id": "gmr.bad", "name_th": "x", "division": "office"}'::jsonb) $$),
  ('itua save_user (edit)', format($$ select public.app_itua_save_user(%L::uuid, '{"name_th": "แก้โดย GM"}'::jsonb, 'x', now()) $$, pg_temp.uid('gmr.one'))),
  ('itua set_status', format($$ select public.app_itua_set_status(%L::uuid, 'resigned', 'x') $$, pg_temp.uid('gmr.one'))),
  ('itua set_grants', format($$ select public.app_itua_set_grants(%L::uuid, '[{"kind": "internet", "from": false, "to": true}]'::jsonb, 'x') $$, pg_temp.uid('gmr.one'))),
  ('itua add_email', format($$ select public.app_itua_add_email(%L::uuid, 'gm@bad.co') $$, pg_temp.uid('gmr.one'))),
  ('itua close_email', $$ select public.app_itua_close_email('00000000-0000-0000-0000-000000000001', 'x') $$),
  ('itua save_folder', $$ select public.app_itua_save_folder('GMBAD', 'x') $$),
  ('itua save_program', $$ select public.app_itua_save_program('GMBAD', 'x') $$),
  ('itua employee_options', $$ select public.app_itua_employee_options() $$),
  ('itua purge', $$ select public.app_sandbox_purge_itua() $$);
grant select on pg_temp_writes to authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select ok(pg_temp.try(c.sql) like '42501:%' or (c.name like '%purge' and pg_temp.try(c.sql) <> 'OK'), 'a general manager is refused: ' || c.name) from pg_temp_writes c;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select ok(pg_temp.try(c.sql) like '42501:%' or (c.name like '%purge' and pg_temp.try(c.sql) <> 'OK'), 'an admin acting as general manager is refused: ' || c.name) from pg_temp_writes c;
-- ข้อความปฏิเสธของ RPC เขียนเป็นข้อความเดิม
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.try($$ select public.app_itas_save_asset(null, 'MONITOR', '{"name": "x"}'::jsonb) $$), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนอุปกรณ์ได้', 'the itas write message is unchanged');
select is(pg_temp.try($$ select public.app_itua_save_folder('GMBAD', 'x') $$), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนสิทธิ์ผู้ใช้ได้', 'the itua write message is unchanged');
-- ใบแจ้งซ่อมเปลี่ยนชิ้นส่วน (ทางอ้อมเขียนทะเบียน) ผู้จัดการทั่วไปก็ไม่ได้
select ok(pg_temp.try($$ select public.app_itrp_apply_part_changes('00000000-0000-0000-0000-000000000001', '[]'::jsonb) $$) like '42501:%', 'the repair-ticket part change (an indirect register write) is refused too');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::text from public.itas_assets), current_setting('t.assets_before'), 'nothing was added to the asset register by the refused writes');
select is((select count(*)::text from public.itas_asset_log), current_setting('t.alog_before'), 'the asset log did not change');
select is((select count(*)::text from public.itua_users), current_setting('t.users_before'), 'nothing was added to the user register');
select is((select count(*)::text from public.itua_log), current_setting('t.ulog_before'), 'the user register log did not change');
select is((select count(*)::text from public.itas_vault), current_setting('t.vault_before'), 'the vault was not initialised');
select is((select note from public.itas_assets where id = current_setting('t.com_id')::uuid), 'แก้ครั้งที่สอง', 'the computer was not edited by the general manager');
select is((select count(*)::int from public.itas_admins a join public.employees e on e.id = a.employee_id where e.employee_no in ('GMR-GM', 'GMR-ACT') and not a.is_test), 0, 'the general manager was not added to the allowlist');

-- 8. คนอื่นยังเข้าไม่ได้ ------------------------------------------------------------
create temp table pg_temp_reads (name text, sql text);
insert into pg_temp_reads values
  ('itas list_types', $$ select public.app_itas_list_types() $$),
  ('itas list_assets', $$ select public.app_itas_list_assets() $$),
  ('itas get_asset', $$ select public.app_itas_get_asset('00000000-0000-0000-0000-000000000001') $$),
  ('itas asset_history', $$ select public.app_itas_asset_history('00000000-0000-0000-0000-000000000001') $$),
  ('itas host_overview', $$ select public.app_itas_host_overview('GMR01') $$),
  ('itua list_users', $$ select public.app_itua_list_users() $$),
  ('itua get_user', $$ select public.app_itua_get_user('00000000-0000-0000-0000-000000000001') $$),
  ('itua matrix', $$ select public.app_itua_matrix() $$),
  ('itua list_catalog', $$ select public.app_itua_list_catalog() $$);
grant select on pg_temp_reads to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select ok(pg_temp.try(c.sql) like '42501:%', 'a plain admin (not the general manager) is refused: ' || c.name) from pg_temp_reads c;
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select ok(pg_temp.try(c.sql) like '42501:%', 'plain staff is refused: ' || c.name) from pg_temp_reads c;
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select ok(pg_temp.try(c.sql) like '42501:%', 'an itwo it_admin outside the allowlist is refused: ' || c.name) from pg_temp_reads c;
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select ok(pg_temp.try(c.sql) like '42501:%', 'an inactive general manager is refused: ' || c.name) from pg_temp_reads c;
select set_config('request.jwt.claims', '', true);
select ok(pg_temp.try(c.sql) like '42501:%', 'a caller without a session is refused: ' || c.name) from pg_temp_reads c;
reset role;
set local role anon;
select throws_ok($$ select public.app_itas_list_assets() $$, '42501', null, 'anon cannot list the assets');
select throws_ok($$ select public.app_itua_list_users() $$, '42501', null, 'anon cannot list the register users');
select throws_ok($$ select public.app_itas_my_access() $$, '42501', null, 'anon cannot call my_access');
reset role;

-- 9. โหมดทดสอบ: ผู้จัดการทั่วไป (ที่เป็น admin ทำหน้าที่แทน) เข้าโหมดทดสอบแล้วไม่มีสิทธิ์ ------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('t.p_sbx_it_staff')::uuid) $$, 'the admin acting as GM enters the test mode as the IT staff persona');
select is(public.app_itas_my_access(), '{"allowed": false, "is_test": true, "can_view": false, "can_edit": false, "read_only": false}'::jsonb, 'in the test mode the GM has no register access (the actor is a persona, never a general manager)');
select is(pg_temp.try('select public.app_itas_list_assets()'), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนอุปกรณ์ได้', 'and the asset list is refused in the test mode');
select is(pg_temp.try('select public.app_itua_list_users()'), '42501: เฉพาะผู้ดูแลงาน IT เท่านั้นที่ใช้ทะเบียนสิทธิ์ผู้ใช้ได้', 'and the user register is refused in the test mode');
select lives_ok($$ select public.app_sandbox_enter(current_setting('t.p_sbx_it_admin')::uuid) $$, 'switching to the IT admin persona (in itas_admins of the test world)');
select is(public.app_itas_my_access(), '{"allowed": true, "is_test": true, "can_view": true, "can_edit": true, "read_only": false}'::jsonb, 'the IT admin persona keeps full test-mode access as before');
select is((public.app_itas_list_assets() ->> 'total')::int, 0, 'and sees only the test world (the two real assets are invisible)');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
select is(public.app_itas_my_access() ->> 'read_only', 'true', 'back in the real mode the GM is read-only again');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::text from public.itas_assets where not is_test), current_setting('t.assets_before'), 'the real register is untouched by the test-mode visit');

select * from finish();
rollback;
