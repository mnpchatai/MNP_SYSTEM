-- ทดสอบใบลาออนไลน์ (20270210010000_hrlv_leave_requests.sql)
--   A) โครงสร้าง: 11 ตาราง (RLS เปิด ไม่มี grant ตรงแม้ service_role, policy lab-only, trigger เพิ่มได้อย่างเดียว/ลบไม่ได้) · RPC secdef + search_path ว่าง + anon เรียกไม่ได้
--      บัคเก็ต/policy ไฟล์แนบ · ลงทะเบียนโหมดทดสอบ (<@ ไม่นับตัวเลขรวม) · persona HR · seed (ประเภทลา กฎพักร้อน รหัสฟอร์ม)
--   B) ตั้งค่า: HR เท่านั้นแก้ได้ · ประเภทลา (เพิ่ม/แก้/ชื่อซ้ำ/ปิด) · กฎสิทธิ์ · ข้อมูลพนักงาน (เหตุผลเมื่อแก้) · ปรับสิทธิ์รายคน · เพิ่ม/ถอด HR (ห้ามแก้ตัวเอง/ต้องเหลือ ≥1) · log ครบ
--   C) นับเวลา: ทั้งวัน/ครึ่งวัน/รายชั่วโมง · ข้ามอาทิตย์/วันหยุดบริษัท · ไม่มีวันทำงาน · ข้ามปี · เวลานอกเวลางาน · ตัวอย่างก่อนยื่น (ok=false ไม่ raise)
--   D) สายอนุมัติ: รายเดือน (ผจก.แผนก -> HR -> ผจก.ทั่วไป) · รายวัน (-> ผจก.โรงงาน) · ผู้ช่วยกดไม่ได้ · ข้ามขั้น (ผู้ลาเป็นผจก./แผนกไม่มีผจก./HR ลาเอง/FM ลาเอง/GM ลาเอง) · acting GM
--      ห้ามอนุมัติใบตัวเอง · ไม่อนุมัติ/ยกเลิก/HR ยกเลิก/HR บันทึกแทน · กดซ้ำ/ผิดขั้น · แจ้งเตือนถูกคน
--   E) สิทธิ์วันลา: เกินสิทธิ์ปฏิเสธ · ลา− ไม่จำกัด · อายุงานไม่ถึง · ปรับรายคน · ซ้อนทับ · ย้อนหลังลาป่วย · ยอดคงเหลือ · ทะเบียนรายปี
--   F) การมองเห็น · ไฟล์แนบ · เลขที่เอกสาร (ตั้งเลขถัดไป ไม่ถอย แยกชุดทดสอบ) · เพิ่มได้อย่างเดียว/ลบไม่ได้
--   G) โหมดทดสอบ: ใบทดสอบแยกจากของจริง ไม่ส่งแจ้งเตือน ล้างข้อมูลทดสอบแล้วของจริงอยู่ครบ
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (LV-*) ในแผนกทดสอบ ZLA (มีผู้จัดการ) / ZLB (ไม่มีผู้จัดการ) · วันที่ใช้ พ.ย. 2027 (ไม่มีวันหยุดราชการ) เว้นแต่ระบุ
begin;

create extension if not exists pgtap with schema extensions;
select plan(@@PLAN@@);

create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"5c100000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
-- วันจันทร์ของสัปดาห์ที่ n นับจาก 01/11/2027 (จันทร์) · วันอาทิตย์ = +6
create function pg_temp.wk(n integer) returns date language sql as $$ select date '2027-11-01' + 7 * n $$;
create function pg_temp.eid(p text) returns uuid language sql security definer as $$ select id from public.employees where employee_no = p $$;
create function pg_temp.lt(p_code text) returns bigint language sql security definer as $$
  select id from public.hrlv_leave_types where code = p_code and not is_test $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Bangkok')::date $$;
-- รหัสพนักงานของผู้รับแจ้งเตือนของใบ (เรียงตามรหัส) ที่หัวข้อตรงรูปแบบ
create function pg_temp.who(p_id text, p_like text default '%') returns text language sql security definer as $$
  select coalesce(string_agg(e.employee_no, ',' order by e.employee_no), '')
  from public.notifications n join public.employees e on e.id = n.recipient_id
  where n.action_url = '/office/leave/' || p_id and n.title like p_like $$;
create function pg_temp.total_notif(p_id text) returns integer language sql security definer as $$
  select count(*)::int from public.notifications n where n.action_url = '/office/leave/' || p_id $$;
create function pg_temp.evs(p_id text) returns text language sql security definer as $$
  select coalesce(string_agg(action, ',' order by id), '') from public.hrlv_events where request_id = p_id::uuid $$;
create function pg_temp.st(p_id text) returns text language sql security definer as $$
  select status from public.hrlv_requests where id = p_id::uuid $$;
-- ยื่นใบลาของตัวเองแล้วคืน id (ทำงานตามสิทธิ์ของผู้เรียก)
create function pg_temp.mk(p_type bigint, p_unit text, p_s date, p_e date, p_half text default null, p_st time default null, p_et time default null, p_reason text default 'ธุระส่วนตัว')
returns uuid language sql as $$ select id from public.app_hrlv_create(p_type, p_unit, p_s, p_e, p_half, p_st, p_et, p_reason) $$;
create function pg_temp.act(p_n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', pg_temp.sub(p_n), true);
end $$;

-- 1. โครงสร้าง ------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
            and c.relname in ('hrlv_staff', 'hrlv_settings', 'hrlv_leave_types', 'hrlv_employee_profiles', 'hrlv_quota_rules', 'hrlv_quota_overrides',
                              'hrlv_admin_log', 'hrlv_doc_counters', 'hrlv_requests', 'hrlv_events', 'hrlv_attachments')), 11, 'all 11 hrlv tables exist with RLS enabled');
select ok(not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name like 'hrlv\_%'
                       and g.grantee in ('anon', 'authenticated', 'PUBLIC', 'service_role')), 'nobody has a direct grant on any hrlv table (not even the secret key)');
select ok(not exists (select 1 from pg_class s join pg_depend d on d.objid = s.oid and d.deptype in ('a', 'i') join pg_class t on t.oid = d.refobjid
                       where s.relkind = 'S' and t.relname like 'hrlv\_%'
                         and (has_sequence_privilege('anon', s.oid, 'usage') or has_sequence_privilege('authenticated', s.oid, 'usage') or has_sequence_privilege('service_role', s.oid, 'usage'))),
          'and no identity sequence is usable by anon, authenticated or service_role');
select is((select count(*)::int from pg_policy p join pg_class c on c.oid = p.polrelid where c.relname like 'hrlv\_%' and p.polname like '%\_no\_direct\_access'), 11, 'every table has the deny-all policy');
select is((select count(*)::int from pg_policy p join pg_class c on c.oid = p.polrelid where c.relname like 'hrlv\_%' and p.polname = 'lab_only_no_access' and not p.polpermissive), 11, 'and the restrictive lab-only policy');
select ok(array['hrlv_settings', 'hrlv_leave_types', 'hrlv_employee_profiles', 'hrlv_quota_rules', 'hrlv_quota_overrides', 'hrlv_admin_log', 'hrlv_doc_counters',
                'hrlv_requests', 'hrlv_events', 'hrlv_attachments', 'itwo_work_orders', 'itrp_requests', 'itar_attachments', 'ncr_reports'] <@ private.sandbox_unguarded_tables(),
          'the ten test-mode aware tables are registered in private.sandbox_unguarded_tables() next to the older names (no count check)');
select ok(exists (select 1 from pg_trigger t where t.tgrelid = 'public.hrlv_staff'::regclass and t.tgname = 'sandbox_guard' and not t.tgisinternal)
          and not ('hrlv_staff' = any (private.sandbox_unguarded_tables())), 'hrlv_staff is blocked while an admin is in test mode (sandbox_guard)');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'public.hrlv_events'::regclass and not t.tgisinternal
            and t.tgname in ('hrlv_events_sandbox_scope', 'hrlv_events_append_only', 'hrlv_events_no_truncate', 'hrlv_events_notify')), 4, 'hrlv_events has the sandbox scope, append-only, no-truncate and notify triggers');
select is((select count(*)::int from pg_trigger t where t.tgrelid = any (array['public.hrlv_admin_log'::regclass, 'public.hrlv_quota_overrides'::regclass, 'public.hrlv_attachments'::regclass])
            and not t.tgisinternal and (t.tgname like '%append\_only' or t.tgname like '%no\_truncate')), 6, 'admin_log, quota_overrides and attachments are append-only too (update/delete and truncate guards)');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'public.hrlv_requests'::regclass and not t.tgisinternal and t.tgname in ('hrlv_requests_guard', 'hrlv_requests_no_truncate', 'hrlv_requests_sandbox_scope')), 3, 'hrlv_requests has the status-only guard, no-truncate and sandbox scope');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_hrlv\_%' or p.proname = 'app_sandbox_purge_hrlv')
                       and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))),
          'every app_hrlv_* RPC (and the purge) is closed to anon and open to authenticated');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_hrlv\_%' or p.proname = 'app_sandbox_purge_hrlv')
                       and not (p.prosecdef and p.proconfig @> array['search_path=""'])), 'every app_hrlv_* RPC is SECURITY DEFINER with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'hrlv\_%'
                       and p.proname not in ('hrlv_storage_can_read', 'hrlv_storage_can_upload', 'hrlv_storage_test_file_removable')
                       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
          'the private hrlv helpers cannot be called by anon or authenticated (only the three storage policy helpers can be)');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like 'hrlv\_%' and p.proname <> all (array['hrlv_append_only_guard', 'hrlv_no_delete_guard', 'hrlv_request_guard'])
                       and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype and not p.proconfig @> array['search_path=""']), 'every private hrlv helper has an empty search_path');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%hrlv%'), 'every hrlv RPC still has the lab-only guard');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_hrlv_create', 'app_hrlv_create_for', 'app_hrlv_list_pending', 'app_hrlv_get_detail', 'app_hrlv_ledger')), 5, 'each core RPC exists exactly once (no overload)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_sandbox_purge_hrlv'), 1, 'the test-data purge exists');
select is((select count(*)::int from storage.buckets b where b.id in ('hrlv-files', 'hrlv-test-files') and not b.public and b.file_size_limit = 20971520), 2, 'two private 20 MB buckets exist for real and test files');
select is((select count(*)::int from pg_policy p where p.polrelid = 'storage.objects'::regclass and p.polname like 'hrlv\_%'), 5, 'five storage policies exist (read/upload real, read/upload/delete test) and none for update');
select is((select count(*)::int from employees where is_test and employee_no in ('SBX-HR-HR1', 'SBX-HR-HR2') and not is_active and auth_user_id is null), 2, 'the two HR test personas exist and cannot log in');
select is((select count(*)::int from public.hrlv_staff s join public.employees e on e.id = s.employee_id where e.is_test and e.employee_no in ('SBX-HR-HR1', 'SBX-HR-HR2')), 2, 'and both are HR staff in test mode');
select is((select string_agg(code || ':' || pay_group, ',' order by sort_order) from public.hrlv_leave_types where not is_test), 'personal:plus,sick:plus,maternity:plus,annual:plus,unpaid:minus', 'seeded leave types: four plus types and unpaid leave as minus (no Saturday type)');
select is((select string_agg(code, ',' order by sort_order) from public.hrlv_leave_types where is_test), 'personal,sick,maternity,annual,unpaid', 'the test side has the same seed');
select is((select count(*)::int from public.hrlv_quota_rules r join public.hrlv_leave_types lt on lt.id = r.leave_type_id where lt.code = 'annual' and r.min_service_months = 12 and r.days_per_year = 6 and r.employment_type is null), 2, 'annual leave rule seeded (>= 12 months = 6 days, real and test)');
select is((select form_code || ' ' || form_rev from public.hrlv_settings where not is_test), 'HR-FM17 Rev.00', 'form code and revision are seeded');
select is((select attach_hint_days::text || '/' || max_backdate_days::text from public.hrlv_leave_types where code = 'sick' and not is_test), '3/7', 'sick leave: attach hint at 3 days, back-dating up to 7 days');

-- 2. ข้อมูลทดสอบ ----------------------------------------------------------
insert into public.departments (code, name_th, name_en) values
  ('ZLA', 'แผนกทดสอบ L-A (มีผู้จัดการ)', 'ZL A'), ('ZLB', 'แผนกทดสอบ L-B (ไม่มีผู้จัดการ)', 'ZL B');
insert into auth.users (id, email, raw_user_meta_data)
select ('5c100000-0000-0000-0000-0000000000' || n)::uuid, 'lv-u' || n || '@test.local', '{}'::jsonb
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16']) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active, acting_role_id)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@lv.test', d.id, r.id, v.uid::uuid, true, (select ar.id from public.roles ar where ar.code = v.acting)
from (values
  ('LV-STAFF', 'ZLA', 'staff', '5c100000-0000-0000-0000-000000000001', null),
  ('LV-MGR', 'ZLA', 'department_manager', '5c100000-0000-0000-0000-000000000002', null),
  ('LV-AMGR', 'ZLA', 'assistant_department_manager', '5c100000-0000-0000-0000-000000000003', null),
  ('LV-HR1', 'HR', 'staff', '5c100000-0000-0000-0000-000000000004', null),
  ('LV-HR2', 'HR', 'staff', '5c100000-0000-0000-0000-000000000005', null),
  ('LV-GM', 'MGT', 'general_manager', '5c100000-0000-0000-0000-000000000006', null),
  ('LV-FM', 'FT', 'factory_manager', '5c100000-0000-0000-0000-000000000007', null),
  ('LV-AFM', 'FT', 'assistant_factory_manager', '5c100000-0000-0000-0000-000000000008', null),
  ('LV-DAILY', 'ZLA', 'staff', '5c100000-0000-0000-0000-000000000009', null),
  ('LV-STAFFB', 'ZLB', 'staff', '5c100000-0000-0000-0000-000000000010', null),
  ('LV-ADMIN', 'MGT', 'admin', '5c100000-0000-0000-0000-000000000011', null),
  ('LV-NOPROF', 'ZLA', 'staff', '5c100000-0000-0000-0000-000000000012', null),
  ('LV-OTHER', 'ZLA', 'staff', '5c100000-0000-0000-0000-000000000013', null),
  ('LV-ACT', 'MGT', 'admin', '5c100000-0000-0000-0000-000000000014', 'general_manager'),
  ('LV-NEW', 'ZLA', 'staff', '5c100000-0000-0000-0000-000000000015', null),
  ('LV-ADMIN2', 'MGT', 'admin', '5c100000-0000-0000-0000-000000000016', null)
) as v(no, dep, role, uid, acting)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- ผู้มีสิทธิ์ HR (บัญชีจริงใหม่ 2 คน)
insert into public.hrlv_staff (employee_id, is_hr) select id, true from public.employees where employee_no in ('LV-HR1', 'LV-HR2');
-- วันหยุดบริษัทสำหรับทดสอบ: พุธ 08/09/2027 (ถ้ามีอยู่แล้วก็ถือเป็นวันหยุดเหมือนกัน)
insert into public.company_holidays (holiday_date, name_th) values (date '2027-09-08', 'วันหยุดทดสอบใบลา') on conflict do nothing;

-- 3. ตั้งค่า: ผู้ที่ไม่ใช่ HR ทำไม่ได้ ------------------------------------------------
set local role authenticated;
select pg_temp.act(1);
select is((public.app_hrlv_my_role()->>'is_hr')::boolean, false, 'a plain employee is not HR');
select is((public.app_hrlv_my_role()->>'can_approve')::boolean, false, 'and cannot approve anything');
select is((public.app_hrlv_my_role()->>'has_profile')::boolean, false, 'and has no leave profile yet');
select throws_ok($$ select public.app_hrlv_create(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0), null, null, null, 'ธุระ') $$, '23514',
  'ยังไม่ได้ตั้งค่าข้อมูลพนักงาน (รายวัน/รายเดือน และวันเข้างาน) กรุณาติดต่อฝ่าย HR', 'an employee without a profile cannot file (asked to contact HR)');
select throws_ok($$ select * from public.app_hrlv_list_staff() $$, '42501', 'เฉพาะฝ่าย HR หรือผู้ดูแลระบบเท่านั้นที่ดูรายชื่อผู้มีสิทธิ์ HR ได้', 'a plain employee cannot list HR staff');
select throws_ok($$ select public.app_hrlv_save_leave_type(null, 'ลาทดสอบ', 'plus', true, 100, null, null) $$, '42501', 'เฉพาะฝ่าย HR เท่านั้นที่เพิ่มหรือแก้ประเภทลาได้', 'a plain employee cannot add a leave type');
select throws_ok($$ select * from public.app_hrlv_list_quota_rules() $$, '42501', null, 'a plain employee cannot read the quota rules');
select throws_ok($$ select public.app_hrlv_save_quota_rule(null, pg_temp.lt('annual'), null, 0, 1) $$, '42501', null, 'a plain employee cannot set a quota rule');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'monthly', date '2020-01-01', null) $$, '42501', null, 'a plain employee cannot set a profile (not even their own)');
select throws_ok($$ select * from public.app_hrlv_list_profiles() $$, '42501', null, 'a plain employee cannot list profiles');
select throws_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-STAFF'), 2027, pg_temp.lt('annual'), 30, 'ขอเอง') $$, '42501', null, 'a plain employee cannot raise their own quota');
select throws_ok($$ select public.app_hrlv_save_settings('X', 'Y') $$, '42501', null, 'a plain employee cannot change the form code');
select throws_ok($$ select public.app_hrlv_get_doc_counter() $$, '42501', null, 'a plain employee cannot read the document counter');
select throws_ok($$ select public.app_hrlv_set_next_doc_seq(500, null) $$, '42501', null, 'a plain employee cannot set the next document number');
select throws_ok($$ select * from public.app_hrlv_list_hr() $$, '42501', 'เฉพาะฝ่าย HR เท่านั้นที่ดูใบลาทั้งหมดได้', 'a plain employee cannot list every request');
select throws_ok($$ select public.app_hrlv_set_staff('LV-OTHER', true) $$, '42501', 'เฉพาะฝ่าย HR หรือผู้ดูแลระบบเท่านั้นที่ตั้งสิทธิ์ HR ได้', 'a plain employee cannot grant HR');
select is((select count(*)::int from public.app_hrlv_list_leave_types()), 5, 'everybody can list the five active leave types');
select is(public.app_hrlv_get_settings()->>'form_code', 'HR-FM17', 'and read the form code for printing');
select throws_ok($$ select public.app_hrlv_employee_balance(pg_temp.eid('LV-MGR'), 2027) $$, '42501', null, 'and cannot read somebody else''s balance');

-- 4. HR: ข้อมูลพนักงานสำหรับใบลา -----------------------------------------------------
select pg_temp.act(4);
select is((public.app_hrlv_my_role()->>'is_hr')::boolean, true, 'LV-HR1 is HR');
select is((public.app_hrlv_my_role()->>'can_approve')::boolean, true, 'and can approve (HR step)');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'weekly', date '2020-01-01', null) $$, '23514', 'กรุณาเลือกประเภทพนักงาน (รายวัน / รายเดือน)', 'the employment type must be daily or monthly');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'monthly', null, null) $$, '23514', 'กรุณาระบุวันเข้างานให้ถูกต้อง', 'the start date is required');
select lives_ok($$ select public.app_hrlv_set_profile(e.id, v.t, v.d::date, null) from (values
    ('LV-STAFF', 'monthly', '2020-01-01'), ('LV-MGR', 'monthly', '2020-01-01'), ('LV-AMGR', 'monthly', '2020-01-01'), ('LV-HR1', 'monthly', '2020-01-01'),
    ('LV-HR2', 'monthly', '2020-01-01'), ('LV-GM', 'monthly', '2020-01-01'), ('LV-FM', 'daily', '2020-01-01'), ('LV-AFM', 'monthly', '2020-01-01'),
    ('LV-DAILY', 'daily', '2020-01-01'), ('LV-STAFFB', 'monthly', '2020-01-01'), ('LV-ADMIN', 'monthly', '2020-01-01'), ('LV-OTHER', 'monthly', '2020-01-01'),
    ('LV-ACT', 'monthly', '2020-01-01'), ('LV-NEW', 'monthly', '2027-06-01'), ('LV-ADMIN2', 'monthly', '2020-01-01')) v(no, t, d)
  join public.employees e on e.employee_no = v.no $$, 'HR sets the profile of fifteen employees');
select is((select count(*)::int from public.app_hrlv_list_profiles(true) where employee_no like 'LV-%'), 1, 'only LV-NOPROF is still missing a profile');
select is((select employment_type || '/' || start_date::text from public.app_hrlv_list_profiles() where employee_no = 'LV-DAILY'), 'daily/2020-01-01', 'the profile list shows type and start date');
select lives_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'monthly', date '2020-01-01', null) $$, 'setting identical values again is a harmless no-op');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'daily', date '2020-01-01', null) $$, '23514', 'กรุณาระบุเหตุผลที่แก้ข้อมูลพนักงาน', 'changing an existing profile needs a reason');
select lives_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'daily', date '2020-01-01', 'ทดสอบเปลี่ยนเป็นรายวัน') $$, 'a reasoned change works');
select lives_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'monthly', date '2020-01-01', 'คืนเป็นรายเดือน') $$, 'and so does changing it back');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('SBX-HR-HR1'), 'monthly', date '2020-01-01', null) $$, '23514', 'ไม่พบพนักงานคนนี้', 'a test persona is not visible to real HR');

-- 5. HR: ประเภทลา กฎสิทธิ์ รหัสฟอร์ม -------------------------------------------------------
select throws_ok($$ select public.app_hrlv_save_leave_type(null, '   ', 'plus', true, 100, null, null) $$, '23514', 'กรุณากรอกชื่อประเภทลา', 'a leave type needs a name');
select throws_ok($$ select public.app_hrlv_save_leave_type(null, 'ลาทดสอบ', 'zero', true, 100, null, null) $$, '23514', 'กรุณาเลือกกลุ่มประเภทลา (ลา+ ไม่หักเงิน / ลา− หักเงิน)', 'and a valid group (plus or minus)');
select throws_ok($$ select public.app_hrlv_save_leave_type(null, 'ลากิจ', 'plus', true, 100, null, null) $$, '23514', 'มีประเภทลาชื่อนี้อยู่แล้ว', 'a duplicate name is refused');
select throws_ok($$ select public.app_hrlv_save_leave_type(null, 'ลาทดสอบ', 'plus', true, 100, 0, null) $$, '23514', null, 'the attach hint must be 1 to 366 days');
select set_config('t.lt_new', public.app_hrlv_save_leave_type(null, 'ลาบวช', 'plus', true, 50, 5, null)::text, true);
select is((select code from public.app_hrlv_list_leave_types() where id = current_setting('t.lt_new')::bigint), 'lt' || current_setting('t.lt_new'), 'HR adds a new leave type and the code is generated');
select is((select count(*)::int from public.app_hrlv_list_leave_types()), 6, 'it appears for everybody');
select lives_ok($$ select public.app_hrlv_save_leave_type(current_setting('t.lt_new')::bigint, 'ลาบวชพิเศษ', 'plus', false, 55, null, 3) $$, 'HR renames and deactivates it');
select is((select count(*)::int from public.app_hrlv_list_leave_types()), 5, 'a deactivated type is hidden from the form list');
select is((select count(*)::int from public.app_hrlv_list_leave_types(true)), 6, 'but HR still sees it with p_include_inactive');
select throws_ok($$ select public.app_hrlv_save_leave_type(99999999, 'ลาไม่มี', 'plus', true, 100, null, null) $$, '23514', 'ไม่พบประเภทลานี้', 'editing an unknown leave type is refused');
select throws_ok($$ select public.app_hrlv_save_quota_rule(null, pg_temp.lt('unpaid'), null, 0, 5) $$, '23514', 'กำหนดสิทธิ์วันลาได้เฉพาะประเภทลา+ (ไม่หักเงิน) ประเภทลา− ไม่จำกัดวัน', 'quota rules only apply to plus types');
select throws_ok($$ select public.app_hrlv_save_quota_rule(null, current_setting('t.lt_new')::bigint, null, 0, -1) $$, '23514', 'จำนวนวันต่อปีต้องอยู่ระหว่าง 0 ถึง 366', 'days per year must be non-negative');
select set_config('t.rule1', public.app_hrlv_save_quota_rule(null, current_setting('t.lt_new')::bigint, 'monthly', 0, 3)::text, true);
select throws_ok($$ select public.app_hrlv_save_quota_rule(null, current_setting('t.lt_new')::bigint, 'monthly', 0, 4) $$, '23514', 'มีกฎสิทธิ์ที่เงื่อนไขเดียวกัน (ประเภทลา ประเภทพนักงาน อายุงานขั้นต่ำ) อยู่แล้ว', 'the same condition cannot be added twice');
select lives_ok($$ select public.app_hrlv_save_quota_rule(current_setting('t.rule1')::bigint, current_setting('t.lt_new')::bigint, 'monthly', 6, 4) $$, 'HR edits a rule');
select is((select min_service_months::text || '/' || days_per_year::text from public.app_hrlv_list_quota_rules() where id = current_setting('t.rule1')::bigint), '6/4.00', 'the edit is visible');
select lives_ok($$ select public.app_hrlv_delete_quota_rule(current_setting('t.rule1')::bigint) $$, 'HR deletes a rule');
select is((select count(*)::int from public.app_hrlv_list_quota_rules() where leave_type_id = current_setting('t.lt_new')::bigint), 0, 'and it is gone');
select is(public.app_hrlv_save_settings('HR-FM17', 'Rev.01')->>'form_rev', 'Rev.01', 'HR changes the form revision');
select is(public.app_hrlv_get_settings()->>'form_rev', 'Rev.01', 'and everybody reads the new value');
select throws_ok($$ select public.app_hrlv_save_settings('', 'Rev.02') $$, '23514', 'กรุณากรอกรหัสฟอร์มและ Rev', 'an empty form code is refused');
select lives_ok($$ select public.app_hrlv_save_settings('HR-FM17', 'Rev.00') $$, 'HR restores the revision');

-- 6. เพิ่ม/ถอดผู้มีสิทธิ์ HR (ผู้ดูแลระบบ หรือ HR · ห้ามแก้ตัวเอง · ต้องเหลือ >= 1) -----------------
select throws_ok($$ select public.app_hrlv_set_staff('LV-HR1', false) $$, '42501', 'ไม่สามารถแก้สิทธิ์ HR ของตัวเองได้ กรุณาให้ผู้อื่นเป็นผู้ตั้งให้', 'HR cannot remove their own HR right');
select throws_ok($$ select public.app_hrlv_set_staff('NOPE-1', true) $$, '23514', 'ไม่พบรหัสพนักงานนี้', 'an unknown employee number is refused');
select lives_ok($$ select public.app_hrlv_set_staff('LV-OTHER', true) $$, 'HR can make a colleague HR');
select is((select count(*)::int from public.app_hrlv_list_staff() where employee_no like 'LV-%'), 3, 'the staff list shows three real HR (test personas are hidden in real mode)');
select lives_ok($$ select public.app_hrlv_set_staff('LV-OTHER', false) $$, 'and take it back');
select lives_ok($$ select public.app_hrlv_set_staff('LV-HR2', false) $$, 'HR1 removes HR2 (HR1 stays)');
select pg_temp.act(11);
select is((public.app_hrlv_my_role()->>'is_system_admin')::boolean, true, 'a system admin is flagged');
select is((public.app_hrlv_my_role()->>'is_hr')::boolean, false, 'but the admin is not HR (cannot see leave data)');
select throws_ok($$ select public.app_hrlv_set_staff('LV-ADMIN', true) $$, '42501', 'ไม่สามารถแก้สิทธิ์ HR ของตัวเองได้ กรุณาให้ผู้อื่นเป็นผู้ตั้งให้', 'an admin cannot make themselves HR');
select throws_ok($$ select public.app_hrlv_set_staff('LV-HR1', false) $$, '23514', 'ต้องเหลือผู้มีสิทธิ์ HR ที่ใช้งานอยู่อย่างน้อย 1 คน', 'removing the last working HR is refused');
select lives_ok($$ select public.app_hrlv_set_staff('LV-HR2', true) $$, 'an admin can add HR');
select is((select count(*)::int from public.app_hrlv_list_staff() where employee_no like 'LV-%'), 2, 'HR1 and HR2 are HR again');
select throws_ok($$ select * from public.app_hrlv_list_hr() $$, '42501', null, 'an admin who is not HR cannot read all requests');

-- @@MORE@@
select * from finish();
rollback;
