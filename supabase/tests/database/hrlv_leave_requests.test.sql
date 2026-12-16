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
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (LV-*) ในแผนกทดสอบ ZLA (มีผู้จัดการ) / ZLB (ไม่มีผู้จัดการ) · วันที่ใช้ปี 2031 (ไกลพอที่วันหยุดจริงในตาราง company_holidays จะไม่มีทางมาชน · ใช้วันหยุดทดสอบที่ใส่เองตอนต้นไฟล์) เว้นแต่ระบุ
begin;

create extension if not exists pgtap with schema extensions;
select plan(706);

create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"5c100000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
-- วันจันทร์ของสัปดาห์ที่ n นับจาก 01/11/2031 (จันทร์) · วันอาทิตย์ = +6
create function pg_temp.wk(n integer) returns date language sql as $$ select date '2031-11-03' + 7 * n $$;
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
-- วันหยุดบริษัทสำหรับทดสอบ: พุธ 03/09/2031 (ใส่เองในปีไกลที่ตาราง company_holidays จริงไม่มีวันหยุด · test ทั้งไฟล์ rollback จึงไม่ค้าง)
insert into public.company_holidays (holiday_date, name_th) values (date '2031-09-03', 'วันหยุดทดสอบใบลา') on conflict do nothing;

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
select throws_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-STAFF'), 2031, pg_temp.lt('annual'), 30, 'ขอเอง') $$, '42501', null, 'a plain employee cannot raise their own quota');
select throws_ok($$ select public.app_hrlv_save_settings('X', 'Y') $$, '42501', null, 'a plain employee cannot change the form code');
select throws_ok($$ select public.app_hrlv_get_doc_counter() $$, '42501', null, 'a plain employee cannot read the document counter');
select throws_ok($$ select public.app_hrlv_set_next_doc_seq(500, null) $$, '42501', null, 'a plain employee cannot set the next document number');
select throws_ok($$ select * from public.app_hrlv_list_hr() $$, '42501', 'เฉพาะฝ่าย HR เท่านั้นที่ดูใบลาทั้งหมดได้', 'a plain employee cannot list every request');
select throws_ok($$ select public.app_hrlv_set_staff('LV-OTHER', true) $$, '42501', 'เฉพาะฝ่าย HR หรือผู้ดูแลระบบเท่านั้นที่ตั้งสิทธิ์ HR ได้', 'a plain employee cannot grant HR');
select is((select count(*)::int from public.app_hrlv_list_leave_types()), 5, 'everybody can list the five active leave types');
select is(public.app_hrlv_get_settings()->>'form_code', 'HR-FM17', 'and read the form code for printing');
select throws_ok($$ select public.app_hrlv_employee_balance(pg_temp.eid('LV-MGR'), 2031) $$, '42501', null, 'and cannot read somebody else''s balance');

-- 4. HR: ข้อมูลพนักงานสำหรับใบลา -----------------------------------------------------
select pg_temp.act(4);
select is((public.app_hrlv_my_role()->>'is_hr')::boolean, true, 'LV-HR1 is HR');
select is((public.app_hrlv_my_role()->>'can_approve')::boolean, true, 'and can approve (HR step)');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'weekly', date '2020-01-01', null) $$, '23514', 'กรุณาเลือกประเภทพนักงาน (รายวัน / รายเดือน)', 'the employment type must be daily or monthly');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-STAFF'), 'monthly', null, null) $$, '23514', 'กรุณาระบุวันเข้างานให้ถูกต้อง', 'the start date is required');
select lives_ok($$ select public.app_hrlv_set_profile(e.id, v.t, v.d::date, null) from (values
    ('LV-STAFF', 'monthly', '2020-01-01'), ('LV-MGR', 'monthly', '2020-01-01'), ('LV-AMGR', 'monthly', '2020-01-01'),
    ('LV-HR2', 'monthly', '2020-01-01'), ('LV-GM', 'monthly', '2020-01-01'), ('LV-FM', 'daily', '2020-01-01'), ('LV-AFM', 'monthly', '2020-01-01'),
    ('LV-DAILY', 'daily', '2020-01-01'), ('LV-STAFFB', 'monthly', '2020-01-01'), ('LV-ADMIN', 'monthly', '2020-01-01'), ('LV-OTHER', 'monthly', '2020-01-01'),
    ('LV-ACT', 'monthly', '2020-01-01'), ('LV-NEW', 'monthly', '2031-06-01'), ('LV-ADMIN2', 'monthly', '2020-01-01')) v(no, t, d)
  join public.employees e on e.employee_no = v.no $$, 'HR sets the profile of fourteen employees (not their own: the other HR does that)');
select throws_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-HR1'), 'monthly', date '2020-01-01', null) $$, '42501', 'ฝ่าย HR แก้ข้อมูลพนักงานของตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้ทำ', 'HR cannot set their own profile while another HR is working');
select pg_temp.act(5);
select lives_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-HR1'), 'monthly', date '2020-01-01', null) $$, 'the other HR sets it');
select throws_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-HR2'), 2031, pg_temp.lt('annual'), 10, 'ปรับให้ตัวเอง') $$, '42501', 'ฝ่าย HR ปรับสิทธิ์วันลาของตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้ทำ', 'HR cannot raise their own quota either');
select pg_temp.act(4);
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

-- 7. นับเวลาลา (ตัวอย่างก่อนยื่น: ไม่ผ่านกติกา = ok=false + ข้อความไทย ไม่ raise) ----------------------
reset role;
-- ผลของ SQL เป็นข้อความ "sqlstate ข้อความ" หรือ no error (ทำงานตามสิทธิ์ของผู้เรียก)
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'no error';
exception when others then return sqlstate || ' ' || sqlerrm; end $$;
create function pg_temp.fmt(p_year integer, p_seq integer) returns text language sql security definer as $$ select private.hrlv_format_doc_no(false, p_year, p_seq) $$;
create function pg_temp.doc(p_id text) returns text language sql security definer as $$ select doc_no from public.hrlv_requests where id = p_id::uuid $$;
-- เลขที่เอกสารเป็นรหัสภายใน: ข้อความที่ผู้ใช้เห็น (หัวข้อ/เนื้อหาแจ้งเตือน) ต้องไม่มีเลขนี้ · นับแจ้งเตือนของใบที่หัวข้อหรือเนื้อหามีเลข (security definer เพราะ notifications มี RLS)
create function pg_temp.doc_leaks(p_id text) returns integer language sql security definer as $$
  select count(*)::int from public.notifications n join public.hrlv_requests r on n.action_url = '/office/leave/' || r.id::text
  where r.id = p_id::uuid and (position(r.doc_no in n.title) > 0 or position(r.doc_no in coalesce(n.body, '')) > 0) $$;
create function pg_temp.title_of(p_id text, p_like text) returns text language sql security definer as $$
  select n.title from public.notifications n where n.action_url = '/office/leave/' || p_id and n.title like p_like order by n.id limit 1 $$;
-- ชื่อไทยของประเภทลา (security definer เพราะ role authenticated อ่านตาราง hrlv_leave_types ตรงไม่ได้)
create function pg_temp.lt_name(p_code text) returns text language sql security definer as $$
  select name_th from public.hrlv_leave_types where code = p_code and not is_test $$;
-- ข้อความ "ใบ<ประเภทลา> ช่วง <วว/ดด/ปปปป>" ของใบเดิมที่ error ซ้อนทับต้องบอก (แทนเลขที่เอกสาร)
create function pg_temp.ovl(p_id text) returns text language sql security definer as $$
  select 'ใบ' || lt.name_th || ' ช่วง ' || private.hrlv_period_text(r.unit, r.start_date, r.end_date, r.half, r.start_time, r.end_time)
  from public.hrlv_requests r join public.hrlv_leave_types lt on lt.id = r.leave_type_id and lt.is_test = r.is_test where r.id = p_id::uuid $$;
create function pg_temp.pv(p_type bigint, p_unit text, p_s date, p_e date, p_half text default null, p_st time default null, p_et time default null) returns jsonb language sql as $$
  select public.app_hrlv_preview_minutes(p_type, p_unit, p_s, p_e, p_half, p_st, p_et) $$;
set local role authenticated;
select pg_temp.act(1);
select is((pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-01', date '2031-09-07')->>'total_minutes')::int, 2400, 'a full-day range Monday to Sunday counts Mon, Tue, Thu, Fri, Sat only (Wednesday is a company holiday, Sunday is a day off) = 5 days = 2400 minutes');
select is(pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-01', date '2031-09-07')->>'duration_text', '5 วัน', 'and the duration text says 5 days');
select is((pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-01', date '2031-09-01')->>'total_minutes')::int, 480, 'one day is 480 minutes');
select is(pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-07', date '2031-09-07'), jsonb_build_object('ok', false, 'error', 'ช่วงวันที่เลือกไม่มีวันทำงานเลย (เป็นวันหยุดทั้งหมด)'), 'a Sunday-only range has no working day (ok=false, no exception)');
select is(pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-03', date '2031-09-03')->>'ok', 'false', 'a company holiday has no working day either');
select is((pg_temp.pv(pg_temp.lt('personal'), 'half_day', date '2031-09-01', date '2031-09-01', 'am')->>'total_minutes')::int, 240, 'a half day is 240 minutes');
select is(pg_temp.pv(pg_temp.lt('personal'), 'half_day', date '2031-09-01', date '2031-09-01', 'am')->>'duration_text', '4 ชม.', 'shown as 4 hours');
select is(pg_temp.pv(pg_temp.lt('personal'), 'half_day', date '2031-09-07', date '2031-09-07', 'pm')->>'error', 'วันที่เลือกไม่ใช่วันทำงาน (วันหยุดบริษัทหรือวันอาทิตย์)', 'a half day on Sunday is refused');
select is(pg_temp.pv(pg_temp.lt('personal'), 'half_day', date '2031-09-01', date '2031-09-01')->>'error', 'กรุณาเลือกลาครึ่งวันเช้าหรือบ่าย', 'a half day needs am or pm');
select is(pg_temp.pv(pg_temp.lt('personal'), 'half_day', date '2031-09-01', date '2031-09-02', 'am')->>'error', 'ลาครึ่งวันหรือรายชั่วโมงต้องเป็นวันเดียวกัน', 'a half day must be a single day');
select is((pg_temp.pv(pg_temp.lt('personal'), 'hours', date '2031-09-01', date '2031-09-01', null, time '09:00', time '11:00')->>'total_minutes')::int, 120, 'hours 09:00-11:00 = 120 minutes');
select is((pg_temp.pv(pg_temp.lt('personal'), 'hours', date '2031-09-01', date '2031-09-01', null, time '11:00', time '14:00')->>'total_minutes')::int, 120, 'hours 11:00-14:00 skip the lunch break (12:00-13:00) = 120 minutes');
select is(pg_temp.pv(pg_temp.lt('personal'), 'hours', date '2031-09-01', date '2031-09-01', null, time '12:00', time '13:00')->>'error', 'ช่วงเวลาที่เลือกไม่มีเวลาทำงาน (เช่น อยู่ในช่วงพักเที่ยง)', 'the lunch break alone has no working time');
select is(pg_temp.pv(pg_temp.lt('personal'), 'hours', date '2031-09-01', date '2031-09-01', null, time '07:00', time '09:00')->>'error', 'เวลาลาต้องอยู่ในเวลาทำงาน (08:00 - 17:00)', 'hours outside working time are refused');
select is(pg_temp.pv(pg_temp.lt('personal'), 'hours', date '2031-09-01', date '2031-09-01', null, time '11:00', time '10:00')->>'error', 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม', 'the end must be after the start');
select is(pg_temp.pv(pg_temp.lt('personal'), 'hours', date '2031-09-01', date '2031-09-01')->>'error', 'กรุณาระบุเวลาเริ่มและเวลาสิ้นสุด', 'hours need both times');
select is(pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-12-31', date '2032-01-02')->>'error', 'ลาข้ามปีไม่ได้ กรุณาแยกเป็น 2 ใบ (ใบสิ้นปีและใบต้นปีถัดไป)', 'a request across two calendar years is refused (file two requests)');
select is(pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-05', date '2031-09-01')->>'error', 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม', 'the end date cannot precede the start date');
select is(pg_temp.pv(pg_temp.lt('personal'), 'weekly', date '2031-09-01', date '2031-09-01')->>'error', 'กรุณาเลือกหน่วยการลา (ทั้งวัน / ครึ่งวัน / รายชั่วโมง)', 'an unknown unit is refused');
select is(pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-01', date '2031-09-01', 'am')->>'error', 'ลาทั้งวันไม่ต้องระบุครึ่งวันหรือเวลา', 'a full day does not take a half-day marker');
select is(pg_temp.pv(null, 'full_day', date '2031-09-01', date '2031-09-01')->>'error', 'กรุณาเลือกประเภทลา', 'a leave type is required');
select is(pg_temp.pv(current_setting('t.lt_new')::bigint, 'full_day', date '2031-09-01', date '2031-09-01')->>'error', 'ประเภทลานี้ปิดใช้งานแล้ว กรุณาเลือกประเภทลาอื่น', 'a deactivated leave type cannot be used');
select is((pg_temp.pv(pg_temp.lt('sick'), 'full_day', date '2031-09-01', date '2031-09-04')->>'attach_hint')::boolean, true, 'sick leave of 3 or more days warns to attach a document (Wednesday is a holiday: Mon, Tue, Thu = 3 days)');
select is((pg_temp.pv(pg_temp.lt('sick'), 'full_day', date '2031-09-01', date '2031-09-02')->>'attach_hint')::boolean, false, 'two days do not warn');
select is((pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-01', date '2031-09-01')->>'limited')::boolean, false, 'a type without a quota rule is unlimited');
select pg_temp.act(12);
select is(pg_temp.pv(pg_temp.lt('personal'), 'full_day', date '2031-09-01', date '2031-09-01')->>'error', 'ยังไม่ได้ตั้งค่าข้อมูลพนักงาน (รายวัน/รายเดือน และวันเข้างาน) กรุณาติดต่อฝ่าย HR', 'the preview also asks an employee without a profile to contact HR');

-- 8. สายอนุมัติรายเดือน: ผู้ลา -> ผจก.แผนก -> HR -> ผจก.ทั่วไป -----------------------------------
select pg_temp.act(1);
select set_config('t.r1', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select is(pg_temp.doc(current_setting('t.r1')), pg_temp.fmt(extract(year from pg_temp.today())::int, 1), 'the first request gets LV-YY/001 (year by Thailand time) issued by the database');
select is(pg_temp.st(current_setting('t.r1')), 'pending_dept', 'a monthly employee of a department with a manager waits for the department manager');
select is(pg_temp.evs(current_setting('t.r1')), 'created', 'the history starts with created');
select is(pg_temp.who(current_setting('t.r1'), '% รอคุณอนุมัติ'), 'LV-MGR', 'only the department manager is notified (not the assistant manager, not HR)');
select is(pg_temp.total_notif(current_setting('t.r1')), 1, 'and nobody else is notified yet');
select is(public.app_hrlv_get_detail(current_setting('t.r1')::uuid)->'allowed_actions', '["cancel", "attach"]'::jsonb, 'the requester can cancel or attach, not approve');
select is((select count(*)::int from public.app_hrlv_list_mine()), 1, 'list_mine shows the request');
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '42501', 'ไม่สามารถอนุมัติหรือไม่อนุมัติใบลาของตัวเองได้', 'the requester cannot approve their own request');
select pg_temp.act(3);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '23514', 'ไม่พบใบลานี้', 'the assistant department manager cannot approve (department_manager only) and sees the same answer as for a missing request');
select is((select count(*)::int from public.app_hrlv_list_pending()), 0, 'and the assistant sees nothing waiting');
select is(public.app_hrlv_pending_count(), 0, 'with a zero badge');
select pg_temp.act(13);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '23514', 'ไม่พบใบลานี้', 'a colleague cannot approve (not found: no right to see the request)');
select pg_temp.act(4);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '42501', 'ใบลานี้รอผู้จัดการแผนกของผู้ลาอนุมัติ คุณไม่มีสิทธิ์พิจารณาในขั้นนี้', 'HR cannot jump the department step');
select is(public.app_hrlv_get_detail(current_setting('t.r1')::uuid)->'allowed_actions', '["request_evidence", "cancel", "attach"]'::jsonb, 'HR may only attach or cancel (never approve) while the department step is open');
select pg_temp.act(2);
select is(public.app_hrlv_pending_count(), 1, 'the department manager sees one waiting request');
select is((select doc_no from public.app_hrlv_list_pending() limit 1), pg_temp.doc(current_setting('t.r1')), 'and it is this one');
select is(public.app_hrlv_get_detail(current_setting('t.r1')::uuid)->'allowed_actions', '["approve", "reject"]'::jsonb, 'with approve and reject buttons');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, 'the department manager approves');
select is(pg_temp.st(current_setting('t.r1')), 'pending_hr', 'the request moves to HR');
select is(pg_temp.who(current_setting('t.r1'), '% รอฝ่าย HR ตรวจสอบ'), 'LV-HR1,LV-HR2', 'both HR are notified (not the manager who pressed)');
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '42501', 'ใบลานี้รออยู่ที่ขั้น HR คุณไม่มีสิทธิ์พิจารณาในขั้นนี้', 'the manager cannot press again (replay): the step is HR now');
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, 'HR approves');
select is(pg_temp.st(current_setting('t.r1')), 'pending_final', 'the request moves to the final approver');
select is(pg_temp.who(current_setting('t.r1'), '% รอคุณอนุมัติ'), 'LV-ACT,LV-GM,LV-MGR', 'the final step notifies the general managers (the real one and the acting one), never the factory manager');
select pg_temp.act(7);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '23514', 'ไม่พบใบลานี้', 'the factory manager cannot approve a monthly employee (and cannot even see the request)');
select pg_temp.act(8);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '23514', 'ไม่พบใบลานี้', 'neither can the assistant factory manager');
select pg_temp.act(11);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '23514', 'ไม่พบใบลานี้', 'a plain admin cannot approve');
select pg_temp.act(6);
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, 'the general manager approves');
select is(pg_temp.st(current_setting('t.r1')), 'approved', 'the request is fully approved');
select is(pg_temp.evs(current_setting('t.r1')), 'created,dept_approved,hr_approved,final_approved', 'the history lists every signature in order');
select is(pg_temp.who(current_setting('t.r1'), '% อนุมัติครบแล้ว'), 'LV-STAFF', 'the requester is told it is approved');
select is(pg_temp.title_of(current_setting('t.r1'), '% อนุมัติครบแล้ว'), 'ใบลาของ ทดสอบ LV-STAFF (' || pg_temp.lt_name('personal') || ') อนุมัติครบแล้ว', 'the notification title names the requester and the leave type');
select is(pg_temp.doc_leaks(current_setting('t.r1')), 0, 'no notification title or body of the request shows the document number (it is an internal code)');
select is(public.app_hrlv_get_detail(current_setting('t.r1')::uuid)->'approvals'->'final'->>'employee_no', 'LV-GM', 'the final signature is the general manager');
select is(public.app_hrlv_get_detail(current_setting('t.r1')::uuid)->'approvals'->'dept'->>'state', 'approved', 'the department signature is marked approved (not skipped)');
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r1')::uuid) $$, '23514', 'ใบลานี้อนุมัติครบแล้ว', 'approving a finished request is refused');

-- 8b. ผู้อนุมัติที่ทำหน้าที่แทน (acting general manager) ใช้ได้เหมือนผู้จัดการทั่วไป -----------------------
select pg_temp.act(1);
select set_config('t.r2', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(1), pg_temp.wk(1))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.r2')::uuid);
select pg_temp.act(5);
select public.app_hrlv_approve(current_setting('t.r2')::uuid);
select pg_temp.act(14);
select is(public.app_hrlv_get_detail(current_setting('t.r2')::uuid)->'allowed_actions', '["approve", "reject"]'::jsonb, 'an admin acting as general manager can decide at the final step');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.r2')::uuid) $$, 'and approves (second HR also worked at the HR step)');
select is(pg_temp.evs(current_setting('t.r2')), 'created,dept_approved,hr_approved,final_approved', 'the full history is written');

-- 9. สายอนุมัติรายวัน: ขั้นสุดท้ายเป็นผู้จัดการโรงงานเท่านั้น -----------------------------------------
select pg_temp.act(9);
select set_config('t.r3', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.r3')::uuid);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.r3')::uuid);
select is(pg_temp.st(current_setting('t.r3')), 'pending_final', 'a daily employee waits for the final approver after HR');
select is(pg_temp.who(current_setting('t.r3'), '% รอคุณอนุมัติ'), 'LV-FM,LV-MGR', 'the factory manager is notified (not the general manager)');
select pg_temp.act(6);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r3')::uuid) $$, '23514', 'ไม่พบใบลานี้', 'the general manager cannot approve a daily employee');
select pg_temp.act(8);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r3')::uuid) $$, '23514', 'ไม่พบใบลานี้', 'the assistant factory manager cannot approve either (factory_manager only)');
select pg_temp.act(7);
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.r3')::uuid) $$, 'the factory manager approves');
select is(pg_temp.st(current_setting('t.r3')), 'approved', 'the daily request is approved');
select pg_temp.act(6);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r3')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'the general manager does not see a daily employee''s request');
select pg_temp.act(7);
select is(public.app_hrlv_get_detail(current_setting('t.r3')::uuid)->>'status', 'approved', 'but the factory manager does');
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r1')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'and does not see a monthly employee''s request');

-- 10. ข้ามขั้น (บันทึก event ในชื่อผู้ลาพร้อมเหตุผล) ----------------------------------------------------
-- ผู้ลาเป็นผู้จัดการแผนกเอง
select pg_temp.act(2);
select set_config('t.r4', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select is(pg_temp.evs(current_setting('t.r4')), 'created,dept_skipped', 'a department manager filing their own leave skips the department step');
select is(pg_temp.st(current_setting('t.r4')), 'pending_hr', 'and goes to HR');
select is(public.app_hrlv_get_detail(current_setting('t.r4')::uuid)->'approvals'->'dept'->>'state' || '/' || (public.app_hrlv_get_detail(current_setting('t.r4')::uuid)->'approvals'->'dept'->>'employee_no') || '/' || (public.app_hrlv_get_detail(current_setting('t.r4')::uuid)->'approvals'->'dept'->>'reason'), 'skipped/LV-MGR/ผู้ลาเป็นผู้จัดการแผนกเอง ข้ามขั้นผู้จัดการแผนก', 'the skipped step is signed in the requester''s name with the reason');
select is(pg_temp.who(current_setting('t.r4'), '% รอฝ่าย HR ตรวจสอบ'), 'LV-HR1,LV-HR2', 'HR is notified straight away');
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r4')::uuid) $$, '42501', 'ไม่สามารถอนุมัติหรือไม่อนุมัติใบลาของตัวเองได้', 'the manager cannot approve their own request at any step');
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.r4')::uuid);
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.r4')::uuid);
select is(pg_temp.st(current_setting('t.r4')), 'approved', 'the manager''s request finishes at the general manager');
-- แผนกไม่มีผู้จัดการ
select pg_temp.act(10);
select set_config('t.r5', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select is(pg_temp.evs(current_setting('t.r5')), 'created,dept_skipped', 'a department without a manager skips the department step');
select is((select e.reason from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.r5')::uuid)->'events') as e(action text, reason text) where e.action = 'dept_skipped'), 'แผนกของผู้ลาไม่มีผู้จัดการแผนก ข้ามไปขั้น HR', 'with the reason that the department has no manager');
select is(pg_temp.st(current_setting('t.r5')), 'pending_hr', 'and waits for HR');
-- HR ลาเอง: HR อีกคนอนุมัติ
select pg_temp.act(4);
select set_config('t.r6', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select is(pg_temp.st(current_setting('t.r6')), 'pending_hr', 'an HR employee''s own leave waits for another HR');
select is(pg_temp.who(current_setting('t.r6'), '% รอฝ่าย HR ตรวจสอบ'), 'LV-HR2', 'only the other HR is notified');
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r6')::uuid) $$, '42501', 'ไม่สามารถอนุมัติหรือไม่อนุมัติใบลาของตัวเองได้', 'HR cannot approve their own leave');
select pg_temp.act(5);
select public.app_hrlv_approve(current_setting('t.r6')::uuid);
select is(pg_temp.evs(current_setting('t.r6')), 'created,dept_skipped,hr_approved', 'the other HR signs the HR step');
-- HR ลาเอง และไม่มี HR คนอื่น: ข้ามขั้น HR
reset role;
delete from public.hrlv_staff where employee_id = pg_temp.eid('LV-HR2');
set local role authenticated;
select pg_temp.act(4);
select set_config('t.r7', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(1), pg_temp.wk(1))::text, true);
select is(pg_temp.evs(current_setting('t.r7')), 'created,dept_skipped,hr_skipped', 'the only HR filing their own leave skips the HR step');
select is(pg_temp.st(current_setting('t.r7')), 'pending_final', 'and goes straight to the final approver');
reset role;
insert into public.hrlv_staff (employee_id, is_hr) values (pg_temp.eid('LV-HR2'), true);
-- ผู้จัดการโรงงานลาเอง: ผู้จัดการทั่วไปอนุมัติแทน
set local role authenticated;
select pg_temp.act(7);
select set_config('t.r8', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select is(pg_temp.evs(current_setting('t.r8')), 'created,dept_skipped', 'the factory manager''s leave skips the department step (the FT department has no manager)');
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.r8')::uuid);
select is(pg_temp.st(current_setting('t.r8')), 'pending_final', 'HR approved: the final step is open');
select is(pg_temp.who(current_setting('t.r8'), '% รอคุณอนุมัติ'), 'LV-ACT,LV-GM', 'the general managers are notified instead of the factory manager');
select pg_temp.act(7);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r8')::uuid) $$, '42501', 'ไม่สามารถอนุมัติหรือไม่อนุมัติใบลาของตัวเองได้', 'the factory manager cannot approve their own leave');
select pg_temp.act(6);
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.r8')::uuid) $$, 'the general manager approves in their place');
-- ผู้จัดการทั่วไปลาเอง: ผู้ถือบทบาทผู้จัดการทั่วไปคนอื่น (รวมผู้ทำหน้าที่แทน LV-ACT) ต้องอนุมัติ · ไม่เหลือใคร -> จบที่ขั้น HR
select set_config('t.r9', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select is(pg_temp.evs(current_setting('t.r9')), 'created,dept_skipped', 'the general manager''s leave skips the department step');
select pg_temp.act(5);
select public.app_hrlv_approve(current_setting('t.r9')::uuid);
select is(pg_temp.st(current_setting('t.r9')), 'pending_final', 'after HR the general manager''s leave waits for the other general manager (the acting one)');
select is(pg_temp.who(current_setting('t.r9'), '% รอคุณอนุมัติ'), 'LV-ACT', 'only the acting general manager is asked (not the requester)');
select pg_temp.act(6);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r9')::uuid) $$, '42501', 'ไม่สามารถอนุมัติหรือไม่อนุมัติใบลาของตัวเองได้', 'the general manager cannot approve their own leave');
select pg_temp.act(14);
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.r9')::uuid) $$, 'the acting general manager approves it');
select is(pg_temp.evs(current_setting('t.r9')), 'created,dept_skipped,hr_approved,final_approved', 'a real final signature is written');
select is(pg_temp.who(current_setting('t.r9'), '% อนุมัติครบแล้ว'), 'LV-GM', 'the general manager is told it is approved');
-- ผู้ทำหน้าที่แทนผู้จัดการทั่วไปลาเอง: ผู้จัดการทั่วไปตัวจริงต้องอนุมัติ (ตั้ง acting ให้ตัวเองแล้วข้ามสายไม่ได้)
select set_config('t.r10', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.r10')::uuid);
select is(pg_temp.st(current_setting('t.r10')), 'pending_final', 'an acting general manager''s own leave waits for the real general manager');
select pg_temp.act(14);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r10')::uuid) $$, '42501', 'ไม่สามารถอนุมัติหรือไม่อนุมัติใบลาของตัวเองได้', 'and cannot be approved by the acting manager themself');
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.r10')::uuid);
select is(pg_temp.st(current_setting('t.r10')), 'approved', 'the real general manager approves it');
-- ผู้ถือบทบาทคนเดียว: จบที่ HR (พฤติกรรมเดิม)
reset role;
update public.employees set is_active = false where employee_no = 'LV-ACT';
set local role authenticated;
select pg_temp.act(6);
select set_config('t.r9b', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(13), pg_temp.wk(13))::text, true);
select pg_temp.act(5);
select public.app_hrlv_approve(current_setting('t.r9b')::uuid);
select is(pg_temp.evs(current_setting('t.r9b')), 'created,dept_skipped,hr_approved,final_skipped', 'when the general manager is the only holder the final step is skipped automatically');
select is(pg_temp.st(current_setting('t.r9b')), 'approved', 'and the leave ends at HR');
select is((select e.reason from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.r9b')::uuid)->'events') as e(action text, reason text) where e.action = 'final_skipped'), 'ผู้ลาเป็นผู้จัดการทั่วไปเอง จบที่ขั้น HR', 'with the reason');
select is(pg_temp.who(current_setting('t.r9b'), '% อนุมัติครบแล้ว'), 'LV-GM', 'the general manager is told it is approved');
reset role;
update public.employees set is_active = true where employee_no = 'LV-ACT';
update public.employees set is_active = false where employee_no = 'LV-GM';
set local role authenticated;
select pg_temp.act(14);
select set_config('t.r10b', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(13), pg_temp.wk(13))::text, true);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.r10b')::uuid);
select is(pg_temp.st(current_setting('t.r10b')), 'approved', 'an acting general manager who is the only holder also ends at HR');
reset role;
update public.employees set is_active = true where employee_no = 'LV-GM';
set local role authenticated;

-- 11. ไม่อนุมัติ (ทุกขั้น) / ยกเลิก / HR ยกเลิก -----------------------------------------------------
reset role;
create function pg_temp.past_start() returns date language sql as $$
  select case when extract(year from pg_temp.today() - 40) <> extract(year from pg_temp.today() - 33) then pg_temp.today() - 48 else pg_temp.today() - 40 end $$;
set local role authenticated;
select pg_temp.act(1);
select set_config('t.r11', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(2), pg_temp.wk(2))::text, true);
select pg_temp.act(2);
select throws_ok($$ select public.app_hrlv_reject(current_setting('t.r11')::uuid, '  ') $$, '23514', 'กรุณาระบุเหตุผลที่ไม่อนุมัติ', 'rejecting needs a reason');
select lives_ok($$ select public.app_hrlv_reject(current_setting('t.r11')::uuid, 'งานเร่งด่วนในแผนก') $$, 'the department manager rejects with a reason');
select is(pg_temp.st(current_setting('t.r11')), 'rejected', 'the request is rejected (final)');
select is(pg_temp.evs(current_setting('t.r11')), 'created,rejected', 'the history has created and rejected');
select is((select e.step || '/' || e.reason from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.r11')::uuid)->'events') as e(action text, step text, reason text) where e.action = 'rejected'), 'dept/งานเร่งด่วนในแผนก', 'the rejected event records the step and the reason');
select is(pg_temp.who(current_setting('t.r11'), '% ไม่ได้รับอนุมัติ'), 'LV-STAFF', 'the requester is told it was not approved');
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r11')::uuid) $$, '23514', 'ใบลานี้ไม่อนุมัติไปแล้ว', 'a rejected request cannot be approved afterwards');
select pg_temp.act(1);
select throws_ok($$ select public.app_hrlv_cancel(current_setting('t.r11')::uuid, 'ยกเลิก') $$, '23514', 'ใบลานี้ไม่อนุมัติไปแล้ว', 'nor cancelled');
-- ไม่อนุมัติที่ขั้น HR (ใบที่ไม่อนุมัติไม่กันช่วงเวลาเดิม จึงยื่นซ้ำช่วงเดียวกันได้)
select set_config('t.r12', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(2), pg_temp.wk(2))::text, true);
select is(pg_temp.st(current_setting('t.r12')), 'pending_dept', 'a rejected request does not block the same dates (filed again)');
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.r12')::uuid);
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_reject(current_setting('t.r12')::uuid, 'เอกสารไม่ครบ') $$, 'HR rejects at the HR step');
select is((select e.step from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.r12')::uuid)->'events') as e(action text, step text) where e.action = 'rejected'), 'hr', 'the step is recorded as hr');
-- ไม่อนุมัติที่ขั้นสุดท้าย
select pg_temp.act(1);
select set_config('t.r13', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(2), pg_temp.wk(2))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.r13')::uuid);
select pg_temp.act(5);
select public.app_hrlv_approve(current_setting('t.r13')::uuid);
select pg_temp.act(6);
select lives_ok($$ select public.app_hrlv_reject(current_setting('t.r13')::uuid, 'ช่วงปิดงบ') $$, 'the general manager rejects at the final step');
select is((select e.step from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.r13')::uuid)->'events') as e(action text, step text) where e.action = 'rejected'), 'final', 'the step is recorded as final');
select is(pg_temp.who(current_setting('t.r13'), '% ไม่ได้รับอนุมัติ'), 'LV-STAFF', 'the requester is told again');
-- ผู้ลายกเลิกเอง
select pg_temp.act(1);
select set_config('t.r14', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(2), pg_temp.wk(2))::text, true);
select throws_ok($$ select public.app_hrlv_cancel(current_setting('t.r14')::uuid, '') $$, '23514', 'กรุณาระบุเหตุผลที่ยกเลิก', 'cancelling needs a reason');
select pg_temp.act(13);
select throws_ok($$ select public.app_hrlv_cancel(current_setting('t.r14')::uuid, 'ยกเลิกแทน') $$, '23514', 'ไม่พบใบลานี้', 'a colleague cannot cancel somebody else''s request (not found)');
select pg_temp.act(4);
select is(public.app_hrlv_get_detail(current_setting('t.r14')::uuid)->'allowed_actions', '["request_evidence", "cancel", "attach"]'::jsonb, 'HR is offered cancel on any pending request (not only the ones it filed)');
select pg_temp.act(1);
select lives_ok($$ select public.app_hrlv_cancel(current_setting('t.r14')::uuid, 'เปลี่ยนแผน') $$, 'the requester cancels while waiting');
select is(pg_temp.st(current_setting('t.r14')), 'cancelled', 'the request is cancelled');
select is(pg_temp.evs(current_setting('t.r14')), 'created,cancelled', 'with a cancelled event');
select is(pg_temp.who(current_setting('t.r14'), '% ถูกยกเลิก'), '', 'a self-cancel notifies nobody');
select pg_temp.act(2);
select throws_ok($$ select public.app_hrlv_approve(current_setting('t.r14')::uuid) $$, '23514', 'ใบลานี้ถูกยกเลิกแล้ว', 'a cancelled request cannot be approved');
select pg_temp.act(1);
select throws_ok($$ select public.app_hrlv_cancel(current_setting('t.r14')::uuid, 'อีกครั้ง') $$, '23514', 'ใบลานี้ถูกยกเลิกแล้ว', 'and cannot be cancelled twice');
-- ใบที่อนุมัติครบแล้ว: ผู้ลายกเลิกเองไม่ได้ HR ยกเลิกได้
select throws_ok($$ select public.app_hrlv_cancel(current_setting('t.r1')::uuid, 'ไม่ไปแล้ว') $$, '42501', 'ใบลาที่อนุมัติครบแล้วให้ฝ่าย HR เป็นผู้ยกเลิก', 'the requester cannot cancel an approved request (HR does)');
select pg_temp.act(4);
select throws_ok($$ select public.app_hrlv_cancel(current_setting('t.r1')::uuid, '') $$, '23514', 'กรุณาระบุเหตุผลที่ยกเลิก', 'HR needs a reason too');
select is(public.app_hrlv_get_detail(current_setting('t.r1')::uuid)->'allowed_actions', '["reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'HR sees reclassify, request-evidence and cancel on an approved request');
select lives_ok($$ select public.app_hrlv_cancel(current_setting('t.r1')::uuid, 'พนักงานแจ้งเลื่อนวันลา') $$, 'HR cancels the approved request');
select is(pg_temp.st(current_setting('t.r1')), 'cancelled', 'it is cancelled');
select is(pg_temp.who(current_setting('t.r1'), '% ถูกยกเลิก'), 'LV-STAFF', 'the employee is told that HR cancelled it');
select is(pg_temp.evs(current_setting('t.r1')), 'created,dept_approved,hr_approved,final_approved,cancelled', 'and the signatures stay in the history');
select throws_ok($$ select public.app_hrlv_cancel(current_setting('t.r1')::uuid, 'อีกครั้ง') $$, '23514', 'ใบลานี้ถูกยกเลิกแล้ว', 'a cancelled request stays cancelled');

-- 12. HR บันทึกใบลาแทนพนักงาน --------------------------------------------------------------------
select pg_temp.act(1);
select throws_ok($$ select public.app_hrlv_create_for(pg_temp.eid('LV-OTHER'), pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0), null, null, null, 'ลา', 'พนักงานโทรแจ้ง') $$, '42501', 'เฉพาะฝ่าย HR เท่านั้นที่บันทึกใบลาแทนพนักงานได้', 'a plain employee cannot file on behalf of somebody');
select pg_temp.act(4);
select throws_ok($$ select public.app_hrlv_create_for(pg_temp.eid('LV-HR1'), pg_temp.lt('personal'), 'full_day', pg_temp.wk(3), pg_temp.wk(3), null, null, null, 'ลา', 'ทดสอบ') $$, '23514', 'การบันทึกแทนใช้กับพนักงานคนอื่นเท่านั้น (ใบลาของตัวเองให้ยื่นตามปกติ)', 'HR files their own leave the normal way');
select throws_ok($$ select public.app_hrlv_create_for(pg_temp.eid('LV-OTHER'), pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0), null, null, null, 'ลา', ' ') $$, '23514', 'กรุณาระบุเหตุผลที่บันทึกใบลาแทนพนักงาน', 'the reason for filing on behalf is required');
select throws_ok($$ select public.app_hrlv_create_for(pg_temp.eid('LV-NOPROF'), pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0), null, null, null, 'ลา', 'พนักงานโทรแจ้ง') $$, '23514', 'ยังไม่ได้ตั้งค่าข้อมูลพนักงาน (รายวัน/รายเดือน และวันเข้างาน) กรุณาติดต่อฝ่าย HR', 'a profile is needed for the employee too');
select throws_ok($$ select public.app_hrlv_create_for(pg_temp.eid('SBX-HR-HR2'), pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0), null, null, null, 'ลา', 'ทดสอบ') $$, '23514', 'ไม่พบพนักงานคนนี้', 'a test persona cannot be filed for in real mode');
select set_config('t.r15', (select id::text from public.app_hrlv_create_for(pg_temp.eid('LV-OTHER'), pg_temp.lt('personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0), null, null, null, 'ขาดงานไม่ได้แจ้ง', 'พนักงานโทรแจ้งเมื่อเช้า')), true);
select is(pg_temp.evs(current_setting('t.r15')), 'filed_by_hr', 'the first event is filed_by_hr (the employee did not sign)');
select is(pg_temp.st(current_setting('t.r15')), 'pending_dept', 'then it walks the normal chain');
select is(public.app_hrlv_get_detail(current_setting('t.r15')::uuid)->'filed_by'->>'employee_no', 'LV-HR1', 'the detail names who filed it');
select is(public.app_hrlv_get_detail(current_setting('t.r15')::uuid)->>'filed_reason', 'พนักงานโทรแจ้งเมื่อเช้า', 'and why');
select is(public.app_hrlv_get_detail(current_setting('t.r15')::uuid)->'allowed_actions', '["request_evidence", "cancel", "attach"]'::jsonb, 'HR can cancel the request it filed while it is pending');
select is(pg_temp.who(current_setting('t.r15'), '% ฝ่าย HR บันทึกใบลาให้คุณ'), 'LV-OTHER', 'the employee is told that HR filed it');
select is(pg_temp.who(current_setting('t.r15'), '% รอคุณอนุมัติ'), 'LV-MGR', 'and the department manager is asked to approve');
select pg_temp.act(13);
select is((select count(*)::int from public.app_hrlv_list_mine()), 1, 'the employee sees it in their own list');
select is((select filed_by_name is not null from public.app_hrlv_list_mine() limit 1), true, 'with the HR name');
select lives_ok($$ select public.app_hrlv_cancel(current_setting('t.r15')::uuid, 'พนักงานแจ้งว่าไม่ได้ลา') $$, 'the employee can cancel it too');
-- เพดานยื่นย้อนหลัง: ลาป่วยย้อนหลัง > 7 วัน พนักงานยื่นเองไม่ได้ แต่ HR บันทึกแทนได้
select pg_temp.act(16);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('sick'), 'full_day', pg_temp.past_start(), pg_temp.past_start() + 7, null, null, null, 'ป่วยหนัก') $$),
          '23514 ใบลาป่วยยื่นย้อนหลังได้ไม่เกิน 7 วัน (ถ้าเลยกำหนด กรุณาติดต่อฝ่าย HR ให้บันทึกแทน)', 'an employee cannot file a sick leave older than 7 days');
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_create_for(pg_temp.eid('LV-ADMIN2'), pg_temp.lt('sick'), 'full_day', pg_temp.past_start(), pg_temp.past_start() + 7, null, null, null, 'ป่วยหนัก', 'พนักงานส่งใบรับรองแพทย์ภายหลัง') $$, 'but HR can file it on their behalf (no back-dating limit)');

-- 13. สายอนุมัติต้องเดินได้ (ไม่มี HR / ไม่มีผู้อนุมัติขั้นสุดท้าย = ยื่นไม่ได้) --------------------------------
reset role;
update public.employees set is_active = false where employee_no in ('LV-HR1', 'LV-HR2');
set local role authenticated;
select pg_temp.act(1);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('personal'), 'full_day', pg_temp.wk(11), pg_temp.wk(11), null, null, null, 'ธุระ') $$),
          '23514 ยังไม่มีผู้ดูแลฝ่าย HR ที่ใช้งานอยู่ กรุณาติดต่อ IT', 'filing is refused while no HR is working (the request would be stuck)');
reset role;
update public.employees set is_active = true where employee_no in ('LV-HR1', 'LV-HR2');
update public.employees set is_active = false where employee_no = 'LV-FM';
set local role authenticated;
select pg_temp.act(9);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('personal'), 'full_day', pg_temp.wk(11), pg_temp.wk(11), null, null, null, 'ธุระ') $$),
          'no error', 'a daily employee can file without a factory manager: the final step falls back to the general manager');
select pg_temp.act(1);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('personal'), 'full_day', pg_temp.wk(11), pg_temp.wk(11), null, null, null, 'ธุระ') $$), 'no error', 'a monthly employee is not affected (the general manager is the final approver)');
reset role;
update public.employees set is_active = true where employee_no = 'LV-FM';
set local role authenticated;

-- 14. สิทธิ์วันลาต่อปี (ลา+ เกินสิทธิ์ปฏิเสธ · ลา− ไม่จำกัด · อายุงาน · ปรับรายคน) -----------------------------
select pg_temp.act(1);
select set_config('t.a1', pg_temp.mk(pg_temp.lt('annual'), 'full_day', pg_temp.wk(4), pg_temp.wk(4) + 4)::text, true);
select is(pg_temp.st(current_setting('t.a1')), 'pending_dept', 'five days of annual leave fit the 6-day quota (service >= 12 months)');
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('annual'), 'full_day', pg_temp.wk(5), pg_temp.wk(5) + 1, null, null, null, 'พักผ่อน') $$),
          '23514 สิทธิ์พักผ่อนประจำปีปี 2574 ไม่พอ: สิทธิ์ทั้งปี 6 วัน ใช้ไป 0 วัน รออนุมัติ 5 วัน ใบนี้ 2 วัน คงเหลือ 1 วัน (ถ้าต้องการลาต่อ ให้เลือกประเภทลา− หักเงิน เช่น ลาไม่ได้รับค่าจ้าง)',
          'two more days exceed the quota: refused with the remaining balance (pending requests count)');
select is(pg_temp.pv(pg_temp.lt('annual'), 'full_day', pg_temp.wk(5), pg_temp.wk(5) + 1) - 'attach_hint_days',
          jsonb_build_object('ok', true, 'error', null, 'total_minutes', 960, 'duration_text', '2 วัน', 'days', 2.00, 'limited', true, 'entitlement_source', 'rule',
                             'entitlement_minutes', 2880, 'used_minutes', 0, 'pending_minutes', 2400, 'remaining_minutes', 480, 'remaining_after_minutes', -480, 'over_quota', true,
                             'attach_hint', false, 'year', 2031, 'employment_type', 'monthly', 'service_start_date', '2020-01-01', 'pay_group', 'plus',
                             'leave_type', jsonb_build_object('id', pg_temp.lt('annual'), 'name_th', 'พักผ่อนประจำปี', 'pay_group', 'plus')),
          'the preview does not raise: it flags over_quota with the balance so the page can offer unpaid leave');
select is((select (i.item->>'entitlement_minutes') || '/' || (i.item->>'pending_minutes') || '/' || (i.item->>'used_minutes') || '/' || (i.item->>'remaining_minutes') || '/' || (i.item->>'source')
           from jsonb_array_elements(public.app_hrlv_my_balance(2031)->'items') i(item) where i.item->>'code' = 'annual'), '2880/2400/0/480/rule', 'my_balance shows the annual entitlement, pending usage and the remainder');
select is(jsonb_array_length(public.app_hrlv_my_balance(2031)->'items'), 5, 'the balance lists the five active types (the deactivated unused one is hidden)');
select is((select (i.item->>'limited')::boolean from jsonb_array_elements(public.app_hrlv_my_balance(2031)->'items') i(item) where i.item->>'code' = 'unpaid'), false, 'unpaid leave is never limited');
select lives_ok($$ select pg_temp.mk(pg_temp.lt('unpaid'), 'full_day', pg_temp.wk(12), pg_temp.wk(12) + 1) $$, 'unpaid leave (minus) is accepted without any quota');
select lives_ok($$ select public.app_hrlv_cancel(current_setting('t.a1')::uuid, 'เปลี่ยนแผน') $$, 'cancelling the five-day request frees the quota');
select set_config('t.a2', pg_temp.mk(pg_temp.lt('annual'), 'full_day', pg_temp.wk(5), pg_temp.wk(5) + 1)::text, true);
select is(pg_temp.err($$ select pg_temp.mk(pg_temp.lt('unpaid'), 'full_day', pg_temp.wk(5), pg_temp.wk(5) + 1) $$) like '23514 ช่วงเวลานี้ซ้อนทับกับใบ% ช่วง % ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ', true, 'a second request over the same days is refused even for another type (unpaid vs annual)');
select set_config('t.a3', pg_temp.mk(pg_temp.lt('annual'), 'full_day', pg_temp.wk(6), pg_temp.wk(6) + 3)::text, true);
select is(pg_temp.st(current_setting('t.a3')), 'pending_dept', 'a request that uses exactly the remaining quota (2 + 4 = 6 days) is accepted');
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.a2')::uuid);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.a2')::uuid);
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.a2')::uuid);
select pg_temp.act(1);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('annual'), 'half_day', pg_temp.wk(7), pg_temp.wk(7), 'am', null, null, 'พักผ่อน') $$),
          '23514 สิทธิ์พักผ่อนประจำปีปี 2574 ไม่พอ: สิทธิ์ทั้งปี 6 วัน ใช้ไป 2 วัน รออนุมัติ 4 วัน ใบนี้ 4 ชม. คงเหลือ 0 วัน (ถ้าต้องการลาต่อ ให้เลือกประเภทลา− หักเงิน เช่น ลาไม่ได้รับค่าจ้าง)',
          'even half a day more is refused: used (approved) and pending are counted separately');
-- ปรับสิทธิ์รายคน
select pg_temp.act(4);
select throws_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-OTHER'), 2031, pg_temp.lt('annual'), 1, '') $$, '23514', 'กรุณาระบุเหตุผลที่ปรับสิทธิ์', 'an override needs a reason');
select throws_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-OTHER'), 2031, pg_temp.lt('unpaid'), 1, 'ทดสอบ') $$, '23514', 'ปรับสิทธิ์วันลาได้เฉพาะประเภทลา+ (ไม่หักเงิน)', 'only plus types can be overridden');
select lives_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-OTHER'), 2031, pg_temp.lt('annual'), 1, 'โอนสิทธิ์ไปปีก่อน') $$, 'HR lowers one employee''s annual quota to 1 day');
select pg_temp.act(13);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('annual'), 'full_day', pg_temp.wk(4), pg_temp.wk(4) + 1, null, null, null, 'พักผ่อน') $$),
          '23514 สิทธิ์พักผ่อนประจำปีปี 2574 ไม่พอ: สิทธิ์ทั้งปี 1 วัน ใช้ไป 0 วัน รออนุมัติ 0 วัน ใบนี้ 2 วัน คงเหลือ 1 วัน (ถ้าต้องการลาต่อ ให้เลือกประเภทลา− หักเงิน เช่น ลาไม่ได้รับค่าจ้าง)',
          'the override beats the general rule');
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-OTHER'), 2031, pg_temp.lt('annual'), 3, 'ปรับสิทธิ์ใหม่') $$, 'the latest override wins (3 days)');
select is((select string_agg(o.days::text || ':' || o.is_current::text, ',' order by o.id desc) from public.app_hrlv_list_quota_overrides(pg_temp.eid('LV-OTHER'), 2031) o), '3.00:true,1.00:false', 'the override history keeps both rows, only the latest is current');
select is((select (i.item->>'entitlement_days') || '/' || (i.item->>'source') from jsonb_array_elements(public.app_hrlv_employee_balance(pg_temp.eid('LV-OTHER'), 2031)->'items') i(item) where i.item->>'code' = 'annual'), '3.00/override', 'HR reads the employee balance (override applied)');
select pg_temp.act(13);
select lives_ok($$ select pg_temp.mk(pg_temp.lt('annual'), 'full_day', pg_temp.wk(4), pg_temp.wk(4) + 1) $$, 'two days now fit the raised quota');
-- อายุงานยังไม่ถึงเกณฑ์
select pg_temp.act(15);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('annual'), 'full_day', pg_temp.wk(6), pg_temp.wk(6), null, null, null, 'พักผ่อน') $$),
          '23514 ยังไม่มีสิทธิ์พักผ่อนประจำปีในปี 2574 (อายุงานยังไม่ถึงเกณฑ์) ถ้าต้องการลาให้เลือกประเภทลา− (หักเงิน) เช่น ลาไม่ได้รับค่าจ้าง', 'an employee with less than 12 months of service has no annual leave yet');
select is((pg_temp.pv(pg_temp.lt('annual'), 'full_day', pg_temp.wk(6), pg_temp.wk(6))->>'over_quota')::boolean, true, 'the preview flags it as over quota');
select lives_ok($$ select pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(6), pg_temp.wk(6)) $$, 'but personal leave (no quota rule) is fine for them');
select pg_temp.act(4);
select is((select (i.item->>'entitlement_days') || '/' || (i.item->>'source') from jsonb_array_elements(public.app_hrlv_employee_balance(pg_temp.eid('LV-NEW'), 2031)->'items') i(item) where i.item->>'code' = 'annual'), '0/rule_not_yet', 'HR sees 0 days with source rule_not_yet');

-- 15. ซ้อนทับ ----------------------------------------------------------------------------------
select pg_temp.act(1);
select set_config('t.o1', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(8), pg_temp.wk(8))::text, true);
select is(pg_temp.err($$ select pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(8), pg_temp.wk(8)) $$), '23514 ช่วงเวลานี้ซ้อนทับกับ' || pg_temp.ovl(current_setting('t.o1')) || ' ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ', 'the same day twice is refused and names the existing request by type and dates (no document number)');
select is(pg_temp.err($$ select pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(8), pg_temp.wk(8) + 2) $$) like '23514 ช่วงเวลานี้ซ้อนทับกับใบ% ช่วง % ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ', true, 'a longer range that covers it is refused');
select set_config('t.o2', pg_temp.mk(pg_temp.lt('personal'), 'half_day', pg_temp.wk(9), pg_temp.wk(9), 'am')::text, true);
select lives_ok($$ select pg_temp.mk(pg_temp.lt('personal'), 'half_day', pg_temp.wk(9), pg_temp.wk(9), 'pm') $$, 'a morning half day and an afternoon half day on the same date do not overlap');
select is(pg_temp.err($$ select pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(9), pg_temp.wk(9)) $$), '23514 ช่วงเวลานี้ซ้อนทับกับ' || pg_temp.ovl(current_setting('t.o2')) || ' ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ', 'a full day over the two half days is refused and shows the half-day period');
select is(pg_temp.err($$ select pg_temp.mk(pg_temp.lt('personal'), 'hours', pg_temp.wk(9), pg_temp.wk(9), null, time '09:00', time '10:00') $$) like '23514 ช่วงเวลานี้ซ้อนทับกับใบ% ช่วง % ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ', true, 'hours inside the morning half day are refused');
select is(pg_temp.err($$ select pg_temp.mk(pg_temp.lt('personal'), 'hours', pg_temp.wk(9), pg_temp.wk(9), null, time '14:00', time '15:00') $$) like '23514 ช่วงเวลานี้ซ้อนทับกับใบ% ช่วง % ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ', true, 'and hours inside the afternoon half day');
select pg_temp.act(13);
select lives_ok($$ select pg_temp.mk(pg_temp.lt('personal'), 'half_day', pg_temp.wk(9), pg_temp.wk(9), 'am') $$, 'another employee can take the same half day');
select pg_temp.act(1);
select lives_ok($$ select public.app_hrlv_cancel(current_setting('t.o1')::uuid, 'ยกเลิกเพื่อยื่นใหม่') $$, 'a cancelled request frees its days');
select lives_ok($$ select pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(8), pg_temp.wk(8)) $$, 'so the same day can be filed again');

-- 16. ใครเห็นใบไหน ----------------------------------------------------------------------------
-- r2 = ใบรายเดือนของ LV-STAFF (แผนก ZLA) ที่อนุมัติครบแล้ว (ผจก.แผนก LV-MGR, HR LV-HR2, ผู้ทำหน้าที่แทนผจก.ทั่วไป LV-ACT)
select pg_temp.act(13);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r2')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'a colleague of the same department does not see it');
select pg_temp.act(3);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r2')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'neither does the assistant department manager');
select pg_temp.act(7);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r2')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'nor the factory manager (not the final approver of a monthly employee)');
select pg_temp.act(11);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r2')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'nor a system admin who is not HR');
select pg_temp.act(2);
select is(public.app_hrlv_get_detail(current_setting('t.r2')::uuid)->>'status', 'approved', 'the department manager of the employee sees it');
select pg_temp.act(4);
select is(public.app_hrlv_get_detail(current_setting('t.r2')::uuid)->>'doc_no', pg_temp.doc(current_setting('t.r2')), 'HR sees every request');
select pg_temp.act(6);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r2')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'the general manager does not see a finished monthly request he never touched (the acting general manager signed it)');
select pg_temp.act(14);
select is(public.app_hrlv_get_detail(current_setting('t.r2')::uuid)->>'status', 'approved', 'while the acting general manager who signed it still sees it');
select pg_temp.act(2);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r5')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'a department manager does not see another department''s request');
select pg_temp.act(1);
select is((select bool_and(employee_id = pg_temp.eid('LV-STAFF')) from public.app_hrlv_list_mine()), true, 'list_mine only returns the caller''s own requests');
select throws_ok($$ select public.app_hrlv_get_detail('00000000-0000-0000-0000-000000000000'::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'an unknown request gives the same answer (existence is not revealed)');
select pg_temp.act(6);
select is((select count(*)::int from public.app_hrlv_list_pending() where doc_no in (pg_temp.doc(current_setting('t.r6')), pg_temp.doc(current_setting('t.r7')))), 2, 'the general manager sees the two requests waiting at the final step');
select is(public.app_hrlv_pending_count() >= 2, true, 'and the badge counts them');
select pg_temp.act(7);
select is((select count(*)::int from public.app_hrlv_list_pending() where employment_type = 'monthly'), 0, 'the factory manager is never asked about monthly employees');
select pg_temp.act(2);
select is((select count(*)::int from public.app_hrlv_list_pending() where doc_no = pg_temp.doc(current_setting('t.a3'))), 1, 'the department manager sees a pending request of their department');
select is((select bool_and(department_code = 'ZLA' and status = 'pending_dept') from public.app_hrlv_list_pending()), true, 'and only requests of their own department waiting for them');
select pg_temp.act(4);
select is((select bool_and(status = 'approved') and count(*) >= 5 from public.app_hrlv_list_hr('approved', 2031)), true, 'HR filters all requests by status and year');
select is((select count(*)::int from public.app_hrlv_list_hr('cancelled', null) where doc_no = pg_temp.doc(current_setting('t.r1'))), 1, 'HR also sees cancelled requests');

-- 17. ไฟล์แนบ (ใบรับรองแพทย์): policy ของ Storage + ลงทะเบียน --------------------------------------------
select pg_temp.act(1);
select set_config('t.att', pg_temp.mk(pg_temp.lt('sick'), 'full_day', pg_temp.wk(10), pg_temp.wk(10) + 2, null, null, null, 'ป่วย')::text, true);
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000001.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 12345, "mimetype": "application/pdf"}'::jsonb) $$, 'the employee uploads a certificate into the folder of their own pending request');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000001.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 1}'::jsonb) $$, '23505', null, 'the same path cannot be overwritten (no upsert)');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.att') || '/มีชื่อไทย.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 1}'::jsonb) $$, '42501', null, 'a path that is not <request>/<uuid>.<ext> is refused');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000002.exe', '5c100000-0000-0000-0000-000000000001', '{"size": 1}'::jsonb) $$, '42501', null, 'an extension outside the allowed list is refused');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000003.pdf', '5c100000-0000-0000-0000-000000000002', '{"size": 1}'::jsonb) $$, '42501', null, 'the owner of the object must be the caller');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-test-files', current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000004.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 1}'::jsonb) $$, '42501', null, 'a real request cannot be uploaded into the test bucket');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.r2') || '/aaaaaaaa-0000-0000-0000-000000000005.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 10, "mimetype": "application/pdf"}'::jsonb) $$, 'the requester can upload into an approved request while the leave ended less than 30 days ago (evidence after the fact)');
select is((select count(*)::int from storage.objects where name like current_setting('t.att') || '/%'), 1, 'the uploader can read the file');
select pg_temp.act(13);
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000006.pdf', '5c100000-0000-0000-0000-000000000013', '{"size": 1}'::jsonb) $$, '42501', null, 'a colleague cannot upload into the folder');
select is((select count(*)::int from storage.objects where name like current_setting('t.att') || '/%'), 0, 'nor read it');
select pg_temp.act(2);
select is((select count(*)::int from storage.objects where name like current_setting('t.att') || '/%'), 1, 'the department manager reads it (an approver of that request)');
select pg_temp.act(7);
select is((select count(*)::int from storage.objects where name like current_setting('t.att') || '/%'), 0, 'the factory manager does not');
select pg_temp.act(1);
select set_config('t.fa', public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000001.pdf', 'ใบรับรองแพทย์.pdf', 'image/png', 1)::text, true);
select is(public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000001.pdf', 'ใบรับรองแพทย์.pdf', null, null)::text, current_setting('t.fa'), 'registering the same file again returns the same id (safe retry)');
select is((select (a->>'mime_type') || '/' || (a->>'size_bytes') || '/' || (a->>'bucket') from jsonb_array_elements(public.app_hrlv_get_detail(current_setting('t.att')::uuid)->'attachments') a), 'application/pdf/12345/hrlv-files', 'type and size come from Storage, not from what the caller sent');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-0000000000ff.pdf', 'x.pdf', null, null) $$), '23514 ไม่พบไฟล์ที่อัปโหลด กรุณาอัปโหลดไฟล์ใหม่', 'a file that is not in Storage is refused');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.r2') || '/aaaaaaaa-0000-0000-0000-000000000001.pdf', 'x.pdf', null, null) $$), '23514 ที่อยู่ไฟล์ไม่ถูกต้อง หรือไม่ใช่ไฟล์ของใบลานี้', 'a path in another request''s folder is refused');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, 'ไม่ใช่path', 'x.pdf', null, null) $$), '23514 ที่อยู่ไฟล์ไม่ถูกต้อง หรือไม่ใช่ไฟล์ของใบลานี้', 'a malformed path is refused');
select pg_temp.act(13);
select throws_ok($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/aaaaaaaa-0000-0000-0000-000000000001.pdf', 'x.pdf', null, null) $$, '23514', 'ไม่พบใบลานี้', 'a colleague cannot register a file (not found)');
select pg_temp.act(1);
-- รูปแบบไฟล์ที่ผิด: ตรวจจาก metadata ของ Storage
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('hrlv-files', current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000001.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 100, "mimetype": "application/zip"}'::jsonb),
    ('hrlv-files', current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000002.jpg', '5c100000-0000-0000-0000-000000000001', '{"size": 100, "mimetype": "application/pdf"}'::jsonb),
    ('hrlv-files', current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000003.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 30000000, "mimetype": "application/pdf"}'::jsonb),
    ('hrlv-files', current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000004.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 100}'::jsonb) $$, 'four odd files are uploaded to Storage');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000001.pdf', 'x.pdf', 'application/pdf', 1) $$), '23514 ชนิดไฟล์นี้ไม่รองรับ (รับรูปภาพ PDF Word Excel PowerPoint ข้อความ และ CSV)', 'a type outside the allowed list is refused');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000002.jpg', 'x.jpg', 'image/jpeg', 1) $$), '23514 นามสกุลไฟล์ไม่ตรงกับชนิดของไฟล์ กรุณาอัปโหลดไฟล์ใหม่', 'an extension that does not match the real type is refused');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000003.pdf', 'x.pdf', 'application/pdf', 1) $$), '23514 ไฟล์ต้องมีขนาดไม่เกิน 20 MB', 'a file over 20 MB is refused');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/bbbbbbbb-0000-0000-0000-000000000004.pdf', 'x.pdf', 'application/pdf', 1) $$), '23514 ตรวจชนิดหรือขนาดของไฟล์ที่อัปโหลดไม่ได้ กรุณาอัปโหลดไฟล์ใหม่', 'a file without Storage metadata is refused');
-- เพดาน 10 ไฟล์ต่อใบ
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata)
    select 'hrlv-files', current_setting('t.att') || '/' || md5('f' || n)::uuid || '.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 100, "mimetype": "application/pdf"}'::jsonb from generate_series(2, 32) n $$, 'thirty-one more files are uploaded (still under the folder cap of 40)');
select lives_ok($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/' || md5('f' || n)::uuid || '.pdf', 'f' || n || '.pdf', null, null) from generate_series(2, 30) n $$, 'twenty-nine more files are registered (thirty in total)');
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.att')::uuid, current_setting('t.att') || '/' || md5('f31')::uuid || '.pdf', 'f31.pdf', null, null) $$), '23514 แนบไฟล์ได้ไม่เกิน 30 ไฟล์ต่อใบลา', 'the thirty-first file is refused');
select is(jsonb_array_length(public.app_hrlv_get_detail(current_setting('t.att')::uuid)->'attachments'), 30, 'the detail lists thirty files');
select is(public.app_hrlv_get_detail(current_setting('t.att')::uuid)->>'attach_hint', 'true', 'a sick leave of 3 days carries the attach hint');
-- ผู้ลาแนบหลังอนุมัติครบไม่ได้ · HR แนบได้
select is(public.app_hrlv_get_detail(current_setting('t.r2')::uuid)->'allowed_actions', '["attach"]'::jsonb, 'an approved request offers the requester only attach (within 30 days of the last leave day), no cancel');
select pg_temp.act(4);
select is(public.app_hrlv_get_detail(current_setting('t.r2')::uuid)->'allowed_actions', '["reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'HR can still reclassify, request evidence, cancel or attach on an approved request');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.r2') || '/aaaaaaaa-0000-0000-0000-000000000009.pdf', '5c100000-0000-0000-0000-000000000004', '{"size": 500, "mimetype": "application/pdf"}'::jsonb) $$, 'HR uploads into an approved request');
select lives_ok($$ select public.app_hrlv_add_attachment(current_setting('t.r2')::uuid, current_setting('t.r2') || '/aaaaaaaa-0000-0000-0000-000000000009.pdf', 'หลักฐานเพิ่มเติม.pdf', null, null) $$, 'and registers it');
select pg_temp.act(1);
select is(pg_temp.err($$ select public.app_hrlv_add_attachment(current_setting('t.r2')::uuid, current_setting('t.r2') || '/aaaaaaaa-0000-0000-0000-000000000005.pdf', 'ใบรับรองแพทย์ตามหลัง.pdf', null, null) $$), 'no error', 'the requester registers evidence after approval');
select is((select count(*)::int from storage.objects where name like current_setting('t.r2') || '/%'), 2, 'and reads what HR attached too (own file + HR file)');

-- 18. เลขที่เอกสาร ------------------------------------------------------------------------------
reset role;
create function pg_temp.max_seq() returns integer language sql security definer as $$ select max(doc_seq) from public.hrlv_requests where not is_test $$;
create function pg_temp.next_no(p_seq integer) returns text language sql security definer as $$ select private.hrlv_format_doc_no(false, extract(year from (now() at time zone 'Asia/Bangkok'))::int, p_seq) $$;
set local role authenticated;
select pg_temp.act(4);
select is((public.app_hrlv_get_doc_counter()->>'next_seq')::int, pg_temp.max_seq() + 1, 'the counter says the next number is the highest issued + 1');
select is(public.app_hrlv_get_doc_counter()->>'next_doc_no', pg_temp.next_no(pg_temp.max_seq() + 1), 'formatted as LV-YY/NNN');
select throws_ok($$ select public.app_hrlv_set_next_doc_seq(1, null) $$, '23514', null, 'the next number can never go backwards (or repeat an issued one)');
select throws_ok($$ select public.app_hrlv_set_next_doc_seq(10000, null) $$, '23514', 'เลขถัดไปต้องเป็นจำนวนเต็ม 1 ถึง 9999', 'out of range numbers are refused');
select is(public.app_hrlv_set_next_doc_seq(pg_temp.max_seq() + 20, null)->>'next_doc_no', pg_temp.next_no(pg_temp.max_seq() + 20), 'HR moves the counter forward (for example to continue the paper register)');
select pg_temp.act(13);
select set_config('t.late', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wk(13), pg_temp.wk(13))::text, true);
select is(pg_temp.doc(current_setting('t.late')), pg_temp.next_no(pg_temp.max_seq()), 'the next request takes exactly that number (and max_seq now equals it)');
reset role;
select is((select count(distinct doc_no) = count(*) from public.hrlv_requests), true, 'every issued document number is unique');

-- 19. ทะเบียนรายปี (ใบลาหยุดงาน = ลา+ / ใบบันทึกหยุดงาน = ลา−) --------------------------------------------
select pg_temp.act(1);
select is(jsonb_array_length(public.app_hrlv_ledger(null, 2031)->'rows'), 2, 'the yearly ledger of 2031 lists the two approved requests (cancelled/rejected/pending are not included)');
select is((select string_agg(r->>'doc_no', ',' order by r->>'start_date') from jsonb_array_elements(public.app_hrlv_ledger(null, 2031)->'rows') r),
          pg_temp.doc(current_setting('t.r2')) || ',' || pg_temp.doc(current_setting('t.a2')), 'ordered by leave date');
select is(public.app_hrlv_ledger(null, 2031)->'rows'->0->'approvals'->'final'->>'employee_no', 'LV-ACT', 'every row carries the signatures of each step (final signed by the acting general manager)');
select is((public.app_hrlv_ledger(null, 2031)->'totals'->>'plus_minutes')::int, 1440, 'the plus total is 1 + 2 days = 1440 minutes');
select is((public.app_hrlv_ledger(null, 2031)->'totals'->>'minus_minutes')::int, 0, 'and nothing was taken as minus leave');
select is((select string_agg((t->>'name_th') || ':' || (t->>'minutes'), ',' order by (t->>'minutes')::int) from jsonb_array_elements(public.app_hrlv_ledger(null, 2031)->'totals'->'by_type') t), 'ลากิจ:480,พักผ่อนประจำปี:960', 'totals per leave type');
select is(public.app_hrlv_ledger(null, 2031)->'employee'->>'employment_type', 'monthly', 'the header carries the employment type');
select is(public.app_hrlv_ledger(null, 2031)->'form'->>'form_code', 'HR-FM17', 'and the form code');
select is(jsonb_array_length(public.app_hrlv_ledger(null, 2020)->'rows'), 0, 'a year without leave has an empty ledger');
select pg_temp.act(13);
select throws_ok($$ select public.app_hrlv_ledger(pg_temp.eid('LV-STAFF'), 2031) $$, '42501', 'ดูทะเบียนลาของพนักงานคนอื่นได้เฉพาะฝ่าย HR', 'a colleague cannot read somebody else''s ledger');
select pg_temp.act(4);
select is(jsonb_array_length(public.app_hrlv_ledger(pg_temp.eid('LV-STAFF'), 2031)->'rows'), 2, 'HR can');
select throws_ok($$ select public.app_hrlv_ledger(pg_temp.eid('SBX-HR-HR1'), 2031) $$, '23514', 'ไม่พบพนักงานคนนี้', 'a test persona is not found in real mode');

-- 20. เพิ่มได้อย่างเดียว / ลบไม่ได้ / เขียนตรงไม่ได้ --------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ update public.hrlv_events set reason = 'แก้ย้อนหลัง' $$, '42501', 'บันทึกนี้แก้ไขย้อนหลังไม่ได้ (บันทึกสำหรับ ISO)', 'an event cannot be changed');
select throws_ok($$ delete from public.hrlv_events $$, '42501', 'บันทึกนี้ลบไม่ได้ (บันทึกสำหรับ ISO)', 'an event cannot be deleted');
select throws_ok($$ truncate public.hrlv_events $$, '42501', 'บันทึกนี้ล้างทั้งตารางไม่ได้ (บันทึกสำหรับ ISO)', 'the event table cannot be truncated');
select throws_ok($$ update public.hrlv_requests set reason = 'แก้เหตุผลย้อนหลัง' where id = current_setting('t.r2')::uuid $$, '42501', 'ใบลาแก้ไขเนื้อหาไม่ได้ เปลี่ยนได้แค่สถานะ (ถ้าต้องแก้ ให้ยกเลิกแล้วยื่นใหม่)', 'a request''s content cannot be edited after filing');
select throws_ok($$ update public.hrlv_requests set total_minutes = 1 where id = current_setting('t.r2')::uuid $$, '42501', null, 'neither can the minutes');
select throws_ok($$ delete from public.hrlv_requests where id = current_setting('t.r2')::uuid $$, '42501', 'ใบลาลบไม่ได้ เปลี่ยนได้แค่สถานะ (บันทึกสำหรับ ISO)', 'a request cannot be deleted');
select is(pg_temp.err($$ truncate public.hrlv_requests $$) <> 'no error', true, 'the request table cannot be truncated');
select throws_ok($$ update public.hrlv_requests set status = 'pending_hr' where id = current_setting('t.r2')::uuid $$, '23514', 'เปลี่ยนสถานะใบลาจาก approved เป็น pending_hr ไม่ได้', 'an approved request cannot go back to pending');
select throws_ok($$ update public.hrlv_requests set status = 'approved' where id = current_setting('t.r11')::uuid $$, '23514', 'เปลี่ยนสถานะใบลาจาก rejected เป็น approved ไม่ได้', 'a rejected request cannot be reopened');
select throws_ok($$ update public.hrlv_requests set status = 'pending_dept' where id = current_setting('t.r14')::uuid $$, '23514', 'เปลี่ยนสถานะใบลาจาก cancelled เป็น pending_dept ไม่ได้', 'a cancelled request cannot be reopened');
select throws_ok($$ update public.hrlv_admin_log set reason = 'แก้' $$, '42501', null, 'the setup history cannot be changed');
select throws_ok($$ delete from public.hrlv_admin_log $$, '42501', null, 'or deleted');
select throws_ok($$ delete from public.hrlv_quota_overrides $$, '42501', null, 'quota overrides cannot be deleted');
select throws_ok($$ update public.hrlv_attachments set file_name = 'อื่น.pdf' $$, '42501', null, 'the attachment register cannot be changed');
select throws_ok($$ delete from public.hrlv_attachments $$, '42501', null, 'or deleted');
select throws_ok($$ delete from public.hrlv_leave_types $$, '42501', 'ข้อมูลตั้งค่านี้ลบไม่ได้ (ปิดใช้งานแทน)', 'a leave type cannot be deleted (deactivate instead)');
select throws_ok($$ delete from public.hrlv_employee_profiles $$, '42501', null, 'an employee profile cannot be deleted');
select is((select count(*)::int from public.hrlv_admin_log where action = 'profile_set' and not is_test), 15 + 2, 'every profile change is in the setup history (15 first-time + 2 reasoned changes of LV-STAFF)');
select is((select count(*)::int from public.hrlv_admin_log where action = 'override_set' and not is_test), 2, 'both overrides are logged with their reason');
select is((select count(*)::int from public.hrlv_admin_log where action in ('staff_added', 'staff_removed') and not is_test), 4, 'every HR add/removal is logged');
select ok(exists (select 1 from public.hrlv_admin_log where action = 'doc_seq_set' and not is_test and detail ? 'new_next'), 'moving the document counter is logged');
select ok(exists (select 1 from public.hrlv_admin_log where action = 'leave_type_changed' and detail -> 'old' ->> 'name_th' = 'ลาบวช' and detail -> 'new' ->> 'name_th' = 'ลาบวชพิเศษ'), 'leave type changes keep before and after');
select ok(exists (select 1 from public.hrlv_admin_log where action = 'quota_rule_removed') and exists (select 1 from public.hrlv_admin_log where action = 'quota_rule_changed'), 'quota rule edits and removals are logged');
select ok(exists (select 1 from public.hrlv_admin_log where action = 'settings_changed' and detail -> 'old' ->> 'form_rev' = 'Rev.00' and detail -> 'new' ->> 'form_rev' = 'Rev.01'), 'form code changes are logged');
-- เขียน/อ่านตรงไม่ได้ แม้เป็นผู้ล็อกอินหรือ secret key
set local role authenticated;
select pg_temp.act(4);
select throws_ok($$ select count(*) from public.hrlv_requests $$, '42501', null, 'a signed-in user (even HR) cannot read the table directly');
select throws_ok($$ insert into public.hrlv_staff (employee_id) values (pg_temp.eid('LV-STAFF')) $$, '42501', null, 'nor write to the HR table directly');
select throws_ok($$ update public.hrlv_leave_types set is_active = false $$, '42501', null, 'nor change leave types directly');
set local role service_role;
select throws_ok($$ select count(*) from public.hrlv_events $$, '42501', null, 'the secret key cannot read the history directly either');
set local role anon;
select throws_ok($$ select public.app_hrlv_my_role() $$, '42501', null, 'anon cannot call the role RPC');
select throws_ok($$ select * from public.app_hrlv_list_mine() $$, '42501', null, 'anon cannot list requests');
select throws_ok($$ select public.app_hrlv_create(1, 'full_day', date '2031-11-03', date '2031-11-03', null, null, null, 'x') $$, '42501', null, 'anon cannot file');
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_hrlv_my_role() $$, '42501', 'กรุณาเข้าสู่ระบบ', 'a signed-out session is asked to log in');
select set_config('request.jwt.claims', '{"sub":"5c100000-0000-0000-0000-000000000099","role":"authenticated"}', true);
select throws_ok($$ select public.app_hrlv_my_role() $$, '42501', 'ไม่พบบัญชีพนักงานที่เปิดใช้งาน กรุณาเข้าสู่ระบบใหม่หรือติดต่อ IT', 'an unknown login has no employee');

-- 21. โหมดทดสอบ: ใบทดสอบแยกจากของจริง ไม่ส่งแจ้งเตือน ล้างได้โดยของจริงไม่ถูกแตะ --------------------------------
reset role;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, is_active, is_test) values
  ('SBX-LV-STAFF', 'ทดสอบ', 'พนักงาน ZLA', 'sbx-lv-staff@sandbox.local', (select id from public.departments where code = 'ZLA'), (select id from public.roles where code = 'staff'), false, true),
  ('SBX-LV-MGR', 'ทดสอบ', 'ผจก. ZLA', 'sbx-lv-mgr@sandbox.local', (select id from public.departments where code = 'ZLA'), (select id from public.roles where code = 'department_manager'), false, true),
  ('SBX-LV-GM', 'ทดสอบ', 'ผจก.ทั่วไป', 'sbx-lv-gm@sandbox.local', (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'general_manager'), false, true);
create function pg_temp.real_count() returns integer language sql security definer as $$ select count(*)::int from public.hrlv_requests where not is_test $$;
create function pg_temp.test_count() returns integer language sql security definer as $$ select count(*)::int from public.hrlv_requests where is_test $$;
create function pg_temp.real_events() returns integer language sql security definer as $$ select count(*)::int from public.hrlv_events where not is_test $$;
select set_config('t.real_n', pg_temp.real_count()::text, true);
select set_config('t.real_ev', pg_temp.real_events()::text, true);
select set_config('t.real_seq', pg_temp.max_seq()::text, true);
set local role authenticated;
select pg_temp.act(11);
select lives_ok($$ select public.app_sandbox_enter(pg_temp.eid('SBX-HR-HR1')) $$, 'the admin enters the test mode as the HR persona');
select is((public.app_hrlv_my_role()->>'is_test')::boolean and (public.app_hrlv_my_role()->>'is_hr')::boolean, true, 'the persona is HR in test mode');
select is((select count(*)::int from public.app_hrlv_list_leave_types()), 5, 'the test side has its own five leave types');
select is((select count(*)::int from public.app_hrlv_list_profiles() where employee_no like 'SBX-LV-%'), 3, 'HR sees only test personas in test mode');
select lives_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('SBX-LV-STAFF'), 'monthly', date '2020-01-01', null) $$, 'HR sets a test persona profile');
select throws_ok($$ select public.app_hrlv_set_staff('LV-OTHER', true) $$, '23514', 'ตั้งสิทธิ์ HR ในโหมดทดสอบไม่ได้', 'HR rights cannot be changed in test mode');
select lives_ok($$ select public.app_sandbox_enter(pg_temp.eid('SBX-LV-STAFF')) $$, 'switch to the employee persona');
select set_config('t.s1', pg_temp.mk((select id from public.app_hrlv_list_leave_types() where code = 'personal'), 'full_day', pg_temp.wk(0), pg_temp.wk(0))::text, true);
select is((public.app_hrlv_get_detail(current_setting('t.s1')::uuid)->>'doc_no'), 'TEST-' || pg_temp.fmt(extract(year from pg_temp.today())::int, 1), 'a test request gets a TEST- number from its own counter');
select is(public.app_hrlv_get_detail(current_setting('t.s1')::uuid)->>'is_test', 'true', 'and is marked as a test request');
select lives_ok($$ select public.app_sandbox_enter(pg_temp.eid('SBX-LV-MGR')) $$, 'switch to the department manager persona');
select is(public.app_hrlv_pending_count(), 1, 'the persona manager sees the test request waiting');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.s1')::uuid) $$, 'and approves it');
select lives_ok($$ select public.app_sandbox_enter(pg_temp.eid('SBX-HR-HR1')) $$, 'switch to HR');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.s1')::uuid) $$, 'the HR persona approves the HR step');
select lives_ok($$ select public.app_sandbox_enter(pg_temp.eid('SBX-LV-GM')) $$, 'switch to the general manager persona');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.s1')::uuid) $$, 'and approves the final step');
select is(public.app_hrlv_get_detail(current_setting('t.s1')::uuid)->>'status', 'approved', 'the test request is fully approved');
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.r2')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'a real request is invisible in test mode');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
reset role;
select is(pg_temp.total_notif(current_setting('t.s1')), 0, 'no notification was created for the test request (nobody is bothered by test data)');
select is(pg_temp.real_count(), current_setting('t.real_n')::int, 'the real requests did not change');
select is(pg_temp.real_events(), current_setting('t.real_ev')::int, 'neither did the real history');
select is(pg_temp.max_seq(), current_setting('t.real_seq')::int, 'and the real document counter did not move');
select is(pg_temp.evs(current_setting('t.s1')), 'created,dept_approved,hr_approved,final_approved', 'the test history is complete');
set local role authenticated;
select pg_temp.act(1);
select throws_ok($$ select public.app_hrlv_get_detail(current_setting('t.s1')::uuid) $$, '42501', 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'a real employee cannot see a test request');
select is((select count(*)::int from public.app_hrlv_list_mine() where doc_no like 'TEST-%'), 0, 'and list_mine never shows one');
-- ล้างข้อมูลทดสอบ
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-test-files', 'ffffffff-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-000000000001.pdf', '5c100000-0000-0000-0000-000000000011', '{"size": 10, "mimetype": "application/pdf"}'::jsonb);
set local role authenticated;
select pg_temp.act(1);
select throws_ok($$ select public.app_sandbox_purge_hrlv() $$, 'NOT_AUTHORIZED', 'only an admin can purge');
select pg_temp.act(11);
select throws_ok($$ select public.app_sandbox_purge_hrlv() $$, 'SANDBOX_NOT_ACTIVE', 'and only while in test mode');
select public.app_sandbox_enter(pg_temp.eid('SBX-LV-STAFF'));
select is((public.app_sandbox_purge_hrlv()->>'deleted')::int >= 6, true, 'the purge deletes the test requests, history, counter and setup log');
select is(public.app_sandbox_purge_hrlv(), jsonb_build_object('deleted', 0, 'files', jsonb_build_array('ffffffff-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-000000000001.pdf')), 'a second purge deletes nothing more but still lists the test-bucket files for the page to remove through the Storage API');
select public.app_sandbox_exit();
reset role;
select is(pg_temp.test_count(), 0, 'no test request is left');
select is((select count(*)::int from public.hrlv_events where is_test), 0, 'no test event is left');
select is(pg_temp.real_count(), current_setting('t.real_n')::int, 'the real requests are all still there');
select is(pg_temp.real_events(), current_setting('t.real_ev')::int, 'and the real history is untouched');
select is((select count(*)::int from public.hrlv_leave_types where is_test), 5, 'the test leave types stay (so testing can continue straight away)');
select is((select count(*)::int from public.hrlv_employee_profiles where is_test and employee_id = pg_temp.eid('SBX-LV-STAFF')), 1, 'and so do the test persona profiles');
select is((select count(*)::int from public.audit_logs where action = 'HRLV_SANDBOX_PURGE'), 2, 'each purge is written to the audit log');
select is((select count(*)::int from public.hrlv_doc_counters where is_test), 0, 'the TEST- counter restarts');
select is((select count(*)::int from public.hrlv_doc_counters where not is_test), 1, 'while the real counter row remains');

-- 22. กฎสิทธิ์ต่อประเภทลา · HR เปลี่ยนประเภทลา · กันลายเซ็นซ้ำที่ขั้น HR · HR ยกเลิกใบที่ยังรออนุมัติ ---------------------
-- ใช้สัปดาห์ Feb-Jun 2031 (xw) ไม่ชนสัปดาห์ของ section ก่อนหน้า · ประเภทลาที่ต้องใช้กฎสิทธิ์สร้างใหม่ในส่วนนี้ (ไม่แตะกฎของประเภทเดิม)
reset role;
select set_config('request.jwt.claims', '', true);
create function pg_temp.xw(n integer) returns date language sql as $$ select date '2031-02-03' + 7 * n $$;
create function pg_temp.ltt(p_code text) returns bigint language sql security definer as $$ select id from public.hrlv_leave_types where code = p_code and is_test $$;
create function pg_temp.pay(p_id text) returns text language sql security definer as $$
  select r.pay_group || '/' || lt.name_th from public.hrlv_requests r join public.hrlv_leave_types lt on lt.id = r.leave_type_id and lt.is_test = r.is_test where r.id = p_id::uuid $$;
create function pg_temp.body(p_id text, p_like text) returns text language sql security definer as $$
  select n.body from public.notifications n where n.action_url = '/office/leave/' || p_id and n.title like p_like limit 1 $$;
-- นับแจ้งเตือนด้วย security definer (บน Supabase จริงตาราง notifications มี RLS ผู้ใช้เห็นเฉพาะของตัวเอง)
create function pg_temp.notif_n(p_id text, p_like text) returns integer language sql security definer as $$
  select count(*)::int from public.notifications n where n.action_url = '/office/leave/' || p_id and n.title like p_like $$;
create function pg_temp.acts(p_id text) returns jsonb language sql as $$ select public.app_hrlv_get_detail(p_id::uuid)->'allowed_actions' $$;
create function pg_temp.rc(p_id text, p_type bigint, p_reason text default 'ทดสอบเปลี่ยนประเภทลา') returns text language sql as $$
  select pg_temp.err(format('select public.app_hrlv_reclassify(%L::uuid, %s, %L)', p_id, coalesce(p_type::text, 'null'), p_reason)) $$;
create function pg_temp.cx(p_id text, p_reason text) returns text language sql as $$
  select pg_temp.err(format('select public.app_hrlv_cancel(%L::uuid, %L)', p_id, p_reason)) $$;
create function pg_temp.ap(p_id text) returns text language sql as $$
  select pg_temp.err(format('select public.app_hrlv_approve(%L::uuid)', p_id)) $$;

-- 22.1 ตัวช่วยกลาง office_work_cfg / office_is_working_day (เปลี่ยนชื่อจาก hrlv_*) + ฟังก์ชันใหม่ปิดจากผู้ใช้
select ok(to_regprocedure('private.office_work_cfg()') is not null and to_regprocedure('private.office_is_working_day(date)') is not null
          and to_regprocedure('private.hrlv_work_cfg()') is null and to_regprocedure('private.hrlv_is_working_day(date)') is null,
          'the work-time helpers are the shared private.office_work_cfg / office_is_working_day (no hrlv_-named copy)');
select ok(not has_function_privilege('anon', 'private.office_work_cfg()', 'execute') and not has_function_privilege('authenticated', 'private.office_work_cfg()', 'execute')
          and not has_function_privilege('anon', 'private.office_is_working_day(date)', 'execute') and not has_function_privilege('authenticated', 'private.office_is_working_day(date)', 'execute'),
          'and users cannot call them directly');
select is(private.office_is_working_day(date '2031-09-03'), false, 'the shared helper knows the company holiday the test inserted');
select is(private.office_is_working_day(date '2031-09-01'), true, 'a normal Monday is a working day');
select is(private.office_is_working_day(date '2031-09-07'), false, 'and Sunday is not');
select is((select work_start::text || '-' || work_end::text from private.office_work_cfg()), '08:00:00-17:00:00', 'the default working hours come back from the shared config helper');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('office_work_cfg', 'office_is_working_day', 'hrlv_hr_step_ids', 'hrlv_is_final_holder', 'hrlv_is_dept_approver', 'hrlv_quota_check', 'hrlv_raise_over_quota')
                       and not (p.proconfig @> array['search_path=""'])), 'the new helpers all have an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('hrlv_hr_step_ids', 'hrlv_is_final_holder', 'hrlv_is_dept_approver', 'hrlv_quota_check', 'hrlv_raise_over_quota')
                       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'and the new hrlv helpers are closed to anon and authenticated');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_hrlv_reclassify'), 1, 'the reclassify RPC exists once (and the earlier RPC checks cover its grants and search_path)');

-- 22.2 หลักฐานแนบไม่บังคับ: ลาป่วยเกินกำหนดเตือนอย่างเดียว ยื่นได้โดยไม่มีไฟล์
set local role authenticated;
select pg_temp.act(1);
select is(pg_temp.err($$ select public.app_hrlv_create(pg_temp.lt('sick'), 'full_day', pg_temp.xw(20), pg_temp.xw(20) + 4, null, null, null, 'ป่วยหลายวัน') $$), 'no error', 'a sick leave over the hint days is filed without any attachment (the hint is only a warning)');
select is((pg_temp.pv(pg_temp.lt('sick'), 'full_day', pg_temp.xw(21), pg_temp.xw(21) + 4)->>'attach_hint')::boolean, true, 'while the preview still shows the hint');

-- 22.3 สิทธิ์ลา+ ตัดสินต่อ "ประเภทลา": มีกฎอย่างน้อย 1 แถวแต่ไม่มีแถวที่ตรงกับคนนี้ = 0 วัน · ไม่มีกฎเลยทั้งประเภท = ไม่จำกัด
select pg_temp.act(4);
select set_config('t.x_month', public.app_hrlv_save_leave_type(null, 'ลาทดสอบสิทธิ์รายเดือน', 'plus', true, 200, null, null)::text, true);
select set_config('t.x_none', public.app_hrlv_save_leave_type(null, 'ลาทดสอบไม่มีกฎ', 'plus', true, 210, null, null)::text, true);
select set_config('t.x_quota', public.app_hrlv_save_leave_type(null, 'ลาทดสอบโควตา', 'plus', true, 220, null, null)::text, true);
select lives_ok($$ select public.app_hrlv_save_quota_rule(null, current_setting('t.x_month')::bigint, 'monthly', 0, 5) $$, 'HR gives the first test type a rule for monthly employees only');
select lives_ok($$ select public.app_hrlv_save_quota_rule(null, current_setting('t.x_quota')::bigint, null, 0, 1) $$, 'and the second a one-day rule for everybody');
select pg_temp.act(9);
select is(pg_temp.pv(current_setting('t.x_month')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0))->>'entitlement_source', 'rule_not_applicable', 'a daily employee has no matching rule for a type that only has a monthly rule: source rule_not_applicable');
select is((pg_temp.pv(current_setting('t.x_month')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0))->>'over_quota')::boolean, true, 'so any leave is over the (zero) quota');
select is((pg_temp.pv(current_setting('t.x_month')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0))->>'entitlement_minutes')::int, 0, 'with zero entitlement minutes');
select is(pg_temp.err($$ select public.app_hrlv_create(current_setting('t.x_month')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0), null, null, null, 'ลา') $$),
          '23514 ไม่มีสิทธิ์ลาทดสอบสิทธิ์รายเดือนสำหรับพนักงานรายวันในปี 2574 (ไม่มีกฎสิทธิ์ของประเภทพนักงานนี้) ถ้าต้องการลาให้เลือกประเภทลา− (หักเงิน) เช่น ลาไม่ได้รับค่าจ้าง',
          'filing it is refused with a message that names the employment type');
select is((pg_temp.pv(current_setting('t.x_none')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0))->>'limited')::boolean, false, 'a type with no rule at all is unlimited (also for a daily employee)');
select set_config('t.d1', pg_temp.mk(current_setting('t.x_none')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0))::text, true);
select is(pg_temp.st(current_setting('t.d1')), 'pending_dept', 'so a daily employee can file it');
select pg_temp.act(1);
select is((pg_temp.pv(current_setting('t.x_month')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0))->>'entitlement_minutes')::int, 2400, 'a monthly employee gets the five days of the same type');
select is((pg_temp.pv(current_setting('t.x_month')::bigint, 'full_day', pg_temp.xw(0), pg_temp.xw(0) + 5)->>'over_quota')::boolean, true, 'and six days are over it');
select pg_temp.act(4);
select is((select (i.item->>'entitlement_days') || '/' || (i.item->>'source') from jsonb_array_elements(public.app_hrlv_employee_balance(pg_temp.eid('LV-DAILY'), 2031)->'items') i(item) where i.item->>'name_th' = 'ลาทดสอบสิทธิ์รายเดือน'), '0/rule_not_applicable', 'HR sees the same on the daily employee''s balance');
select is((select (i.item->>'limited') from jsonb_array_elements(public.app_hrlv_employee_balance(pg_temp.eid('LV-DAILY'), 2031)->'items') i(item) where i.item->>'name_th' = 'ลาทดสอบไม่มีกฎ'), 'false', 'and the type without rules as unlimited');

-- 22.4 HR เปลี่ยนประเภทลา: สิทธิ์ สถานะ ประวัติ แจ้งเตือน
select pg_temp.act(1);
select set_config('t.x_a', pg_temp.mk(pg_temp.lt('sick'), 'full_day', pg_temp.xw(1), pg_temp.xw(1))::text, true);
select pg_temp.act(4);
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('unpaid')), '23514 ใบลานี้ยังรอผู้จัดการแผนก เปลี่ยนประเภทลาได้เมื่อใบมาถึงขั้น HR', 'HR cannot reclassify before the request reaches the HR step');
select is(pg_temp.acts(current_setting('t.x_a')), '["request_evidence", "cancel", "attach"]'::jsonb, 'and is not offered the button yet');
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.x_a')::uuid);
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('unpaid')), '42501 เฉพาะฝ่าย HR เท่านั้นที่เปลี่ยนประเภทลาได้', 'the department manager (can see the request) is not HR: refused');
select pg_temp.act(1);
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('unpaid')), '42501 เฉพาะฝ่าย HR เท่านั้นที่เปลี่ยนประเภทลาได้', 'the requester cannot change the type of their own leave');
select pg_temp.act(13);
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('unpaid')), '23514 ไม่พบใบลานี้', 'a colleague who cannot see the request gets "not found"');
select pg_temp.act(4);
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('unpaid'), '  '), '23514 กรุณาระบุเหตุผลที่เปลี่ยนประเภทลา', 'a reason is required');
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('unpaid'), repeat('ก', 501)), '23514 เหตุผลต้องไม่เกิน 500 ตัวอักษร', 'and at most 500 characters');
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('sick')), '23514 ประเภทลานี้เป็นประเภทเดิมของใบลาอยู่แล้ว', 'the new type must differ from the current one');
select is(pg_temp.rc(current_setting('t.x_a'), null), '23514 กรุณาเลือกประเภทลา', 'a type is required');
select is(pg_temp.rc(current_setting('t.x_a'), 99999999), '23514 กรุณาเลือกประเภทลา', 'an unknown type is refused');
select is(pg_temp.rc(current_setting('t.x_a'), current_setting('t.lt_new')::bigint), '23514 ประเภทลานี้ปิดใช้งานแล้ว กรุณาเลือกประเภทลาอื่น', 'a deactivated type is refused');
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.ltt('unpaid')), '23514 กรุณาเลือกประเภทลา', 'a test-mode type is not found in real mode');
select is(pg_temp.acts(current_setting('t.x_a')), '["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'at the HR step HR is offered approve, reject, reclassify, cancel and attach');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.x_a')::uuid, pg_temp.lt('unpaid'), 'ใช้สิทธิ์ลาป่วยครบแล้ว ให้เป็นลาไม่ได้รับค่าจ้าง') $$, 'HR changes sick leave (plus) to unpaid leave (minus)');
select is(pg_temp.st(current_setting('t.x_a')), 'pending_hr', 'the request stays at the HR step (nothing advances)');
select is(pg_temp.pay(current_setting('t.x_a')), 'minus/ลาไม่ได้รับค่าจ้าง', 'the type and pay group of the request follow the new type');
select is(pg_temp.evs(current_setting('t.x_a')), 'created,dept_approved,hr_reclassified', 'the history gets an hr_reclassified event after the department approval');
select is((select e.detail from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.x_a')::uuid)->'events') as e(action text, detail jsonb) where e.action = 'hr_reclassified'),
          jsonb_build_object('from', jsonb_build_object('id', pg_temp.lt('sick'), 'code', 'sick', 'name_th', 'ลาป่วย', 'pay_group', 'plus'),
                             'to', jsonb_build_object('id', pg_temp.lt('unpaid'), 'code', 'unpaid', 'name_th', 'ลาไม่ได้รับค่าจ้าง', 'pay_group', 'minus')),
          'the event keeps the old and new type (id, code, name and pay group at that time)');
select is((select e.actor_employee_no || '/' || e.reason from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.x_a')::uuid)->'events') as e(action text, actor_employee_no text, reason text) where e.action = 'hr_reclassified'),
          'LV-HR1/ใช้สิทธิ์ลาป่วยครบแล้ว ให้เป็นลาไม่ได้รับค่าจ้าง', 'with who did it and why');
select is(public.app_hrlv_get_detail(current_setting('t.x_a')::uuid)->'original_leave_type'->>'name_th', 'ลาป่วย', 'the detail shows the original type');
select is(public.app_hrlv_get_detail(current_setting('t.x_a')::uuid)->'leave_type'->>'name_th' || '/' || (public.app_hrlv_get_detail(current_setting('t.x_a')::uuid)->>'pay_group'), 'ลาไม่ได้รับค่าจ้าง/minus', 'and the current type and group are the new ones');
select is(pg_temp.who(current_setting('t.x_a'), '% ฝ่าย HR เปลี่ยนประเภทลา'), 'LV-STAFF', 'the requester is notified');
select is(pg_temp.body(current_setting('t.x_a'), '% ฝ่าย HR เปลี่ยนประเภทลา') like 'จาก ลาป่วย (ลา+) เป็น ลาไม่ได้รับค่าจ้าง (ลา−) · เหตุผล: ใช้สิทธิ์ลาป่วยครบแล้ว%โดย ทดสอบ LV-HR1', true, 'with the old and new type, the reason and who changed it');
select is(pg_temp.total_notif(current_setting('t.x_a')), 4, 'and nobody else (manager asked, both HR asked, requester told)');
select pg_temp.act(5);
select is(pg_temp.acts(current_setting('t.x_a')), '["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'the other HR can still decide and reclassify');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.x_a')::uuid) $$, 'HR still has to approve the HR step afterwards');
select is(pg_temp.st(current_setting('t.x_a')), 'pending_final', 'and then it moves to the final approver');
select is(pg_temp.rc(current_setting('t.x_a'), pg_temp.lt('personal')), '23514 ใบลานี้ผ่านขั้น HR ไปแล้วและรออนุมัติขั้นสุดท้าย เปลี่ยนประเภทลาได้อีกครั้งเมื่ออนุมัติครบ', 'while the request waits for the final approver the type cannot be changed');
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.x_a')::uuid);
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.x_a')::uuid, pg_temp.lt('personal'), 'ผู้ลาไม่ส่งหลักฐานตามกำหนด ให้ใช้ลากิจ') $$, 'once approved any HR may still change the type (e.g. evidence not delivered)');
select is(pg_temp.evs(current_setting('t.x_a')), 'created,dept_approved,hr_reclassified,hr_approved,final_approved,hr_reclassified', 'and the history keeps both changes in order');
select is(pg_temp.pay(current_setting('t.x_a')), 'plus/ลากิจ', 'the approved request follows the new type');
select is(pg_temp.who(current_setting('t.x_a'), '% ฝ่าย HR เปลี่ยนประเภทลา'), 'LV-STAFF,LV-STAFF', 'the requester is told twice (both changes)');
select is(pg_temp.notif_n(current_setting('t.x_a'), '% ฝ่าย HR เปลี่ยนประเภทลา'), 2, 'and one notification per change exists');
select pg_temp.act(1);
select is((select (r->>'pay_group') || '/' || (r->>'leave_type_name') from jsonb_array_elements(public.app_hrlv_ledger(null, 2031)->'rows') r where r->>'doc_no' = pg_temp.doc(current_setting('t.x_a'))), 'plus/ลากิจ', 'the yearly ledger uses the current type after the change (the leave moved to the plus register)');
-- ไม่ผ่านตัวบังคับของตารางถ้าไม่ผ่าน RPC
reset role;
select throws_ok($$ update public.hrlv_requests set leave_type_id = pg_temp.lt('annual') where id = current_setting('t.x_a')::uuid $$, '42501', 'ประเภทลาเปลี่ยนได้เฉพาะตอนฝ่าย HR เปลี่ยนประเภทลา (ที่ขั้น HR หรือหลังอนุมัติครบ) ใบที่ไม่อนุมัติหรือยกเลิกแล้วเปลี่ยนไม่ได้', 'the type cannot be changed by a plain update');
select set_config('hrlv.reclassify', 'on', true);
select throws_ok($$ update public.hrlv_requests set leave_type_id = pg_temp.lt('annual') where id = current_setting('t.r11')::uuid $$, '42501', null, 'not even with the switch on once the request is rejected');
select throws_ok($$ update public.hrlv_requests set leave_type_id = pg_temp.lt('annual'), status = 'cancelled' where id = current_setting('t.x_a')::uuid $$, '42501', null, 'nor with the switch on while the status changes in the same statement');
select set_config('hrlv.reclassify', '', true);
select throws_ok($$ insert into public.hrlv_events (is_test, request_id, actor_id, action, reason) values (false, current_setting('t.x_a')::uuid, pg_temp.eid('LV-HR1'), 'hr_reclassified', 'ไม่มีรายละเอียด') $$, '23514', null, 'a reclassify event without the from/to detail is refused');
select throws_ok($$ insert into public.hrlv_events (is_test, request_id, actor_id, action, reason, detail) values (false, current_setting('t.x_a')::uuid, pg_temp.eid('LV-HR1'), 'cancelled', 'x', '{"from": {}, "to": {}}') $$, '23514', null, 'and other events cannot carry a detail');
set local role authenticated;

-- 22.5 เปลี่ยนเป็นลา+ ต้องมีสิทธิ์พอ (ไม่นับใบนี้ซ้ำ) · ลา− ไม่จำกัด
select pg_temp.act(1);
select set_config('t.q1', pg_temp.mk(pg_temp.lt('unpaid'), 'full_day', pg_temp.xw(10), pg_temp.xw(10) + 1)::text, true);
select set_config('t.q2', pg_temp.mk(pg_temp.lt('unpaid'), 'full_day', pg_temp.xw(11), pg_temp.xw(11))::text, true);
select set_config('t.q3', pg_temp.mk(pg_temp.lt('unpaid'), 'full_day', pg_temp.xw(12), pg_temp.xw(12))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.q1')::uuid);
select public.app_hrlv_approve(current_setting('t.q2')::uuid);
select public.app_hrlv_approve(current_setting('t.q3')::uuid);
select pg_temp.act(4);
select is(pg_temp.rc(current_setting('t.q1'), current_setting('t.x_quota')::bigint),
          '23514 สิทธิ์ลาทดสอบโควตาปี 2574 ไม่พอ: สิทธิ์ทั้งปี 1 วัน ใช้ไป 0 วัน รออนุมัติ 0 วัน ใบนี้ 2 วัน คงเหลือ 1 วัน (ถ้าต้องการลาต่อ ให้เลือกประเภทลา− หักเงิน เช่น ลาไม่ได้รับค่าจ้าง)',
          'changing a two-day leave to a type with a one-day quota is refused with the same message as filing');
select is(pg_temp.pay(current_setting('t.q1')), 'minus/ลาไม่ได้รับค่าจ้าง', 'and the request is unchanged');
select is(pg_temp.evs(current_setting('t.q1')), 'created,dept_approved', 'with no event written');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.q2')::uuid, current_setting('t.x_quota')::bigint, 'มีสิทธิ์เหลือ') $$, 'a one-day leave fits the one-day quota (the request itself is not counted twice)');
select is(pg_temp.pay(current_setting('t.q2')), 'plus/ลาทดสอบโควตา', 'and becomes plus leave of that type');
select is(pg_temp.rc(current_setting('t.q3'), current_setting('t.x_quota')::bigint),
          '23514 สิทธิ์ลาทดสอบโควตาปี 2574 ไม่พอ: สิทธิ์ทั้งปี 1 วัน ใช้ไป 0 วัน รออนุมัติ 1 วัน ใบนี้ 1 วัน คงเหลือ 0 วัน (ถ้าต้องการลาต่อ ให้เลือกประเภทลา− หักเงิน เช่น ลาไม่ได้รับค่าจ้าง)',
          'the next request sees the pending one in the quota and is refused');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.q2')::uuid, pg_temp.lt('unpaid'), 'ถอนกลับเป็นลาไม่ได้รับค่าจ้าง') $$, 'changing to a minus type is always allowed');
select is(pg_temp.pay(current_setting('t.q2')), 'minus/ลาไม่ได้รับค่าจ้าง', 'and the pay group follows');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.q3')::uuid, current_setting('t.x_quota')::bigint, 'ตอนนี้ว่างแล้ว') $$, 'now the quota is free again and the other request can take it');
select is(pg_temp.evs(current_setting('t.q2')), 'created,dept_approved,hr_reclassified,hr_reclassified', 'every change is a separate event (the history of changes is kept)');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.q3')::uuid, pg_temp.lt('sick'), 'เปลี่ยนเป็นลาป่วย') $$, 'plus to plus works too');
select is(public.app_hrlv_get_detail(current_setting('t.q3')::uuid)->'original_leave_type'->>'name_th', 'ลาไม่ได้รับค่าจ้าง', 'the original type stays the one at filing time');
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.d1')::uuid);
select pg_temp.act(4);
select is(pg_temp.rc(current_setting('t.d1'), current_setting('t.x_month')::bigint),
          '23514 ไม่มีสิทธิ์ลาทดสอบสิทธิ์รายเดือนสำหรับพนักงานรายวันในปี 2574 (ไม่มีกฎสิทธิ์ของประเภทพนักงานนี้) ถ้าต้องการลาให้เลือกประเภทลา− (หักเงิน) เช่น ลาไม่ได้รับค่าจ้าง',
          'a daily employee cannot be moved to a plus type that only has monthly rules');

-- 22.6 ใบของ HR เอง / HR ผู้บันทึกแทน / HR ที่อนุมัติขั้นแผนกไปแล้ว (ถ้ามี HR คนอื่นที่ใช้ได้ = กดขั้น HR ไม่ได้)
select pg_temp.act(4);
select set_config('t.h1', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(13), pg_temp.xw(13))::text, true);
select is(pg_temp.st(current_setting('t.h1')), 'pending_hr', 'an HR employee''s own leave is at the HR step');
select is(pg_temp.rc(current_setting('t.h1'), pg_temp.lt('unpaid')), '42501 เปลี่ยนประเภทลาของใบตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้พิจารณา', 'HR cannot reclassify their own request');
select is(pg_temp.acts(current_setting('t.h1')), '["cancel", "attach"]'::jsonb, 'and is offered neither approve nor reclassify on it (cancel as the requester)');
select pg_temp.act(5);
select is(pg_temp.acts(current_setting('t.h1')), '["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'the other HR may do all of it');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.h1')::uuid, pg_temp.lt('unpaid'), 'HR คนอื่นเปลี่ยนให้') $$, 'the other HR reclassifies it');
select public.app_hrlv_approve(current_setting('t.h1')::uuid);
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.h1')::uuid);
select is(pg_temp.st(current_setting('t.h1')), 'approved', 'HR''s own approved request exists for the cancel test below');
select pg_temp.act(4);
select is(pg_temp.cx(current_setting('t.h1'), 'ยกเลิกเอง'), '42501 ฝ่าย HR ยกเลิกใบลาของตัวเองที่อนุมัติครบแล้วไม่ได้ ให้ HR คนอื่นเป็นผู้ยกเลิก', 'HR cannot cancel their own approved request');
select is(pg_temp.acts(current_setting('t.h1')), '["attach"]'::jsonb, 'and the button is not offered');
select pg_temp.act(5);
select is(pg_temp.cx(current_setting('t.h1'), 'HR คนอื่นยกเลิกให้'), 'no error', 'another HR can');
-- HR ผู้บันทึกแทน: กดขั้น HR ของใบนั้นไม่ได้ถ้ามี HR คนอื่น
select pg_temp.act(4);
select set_config('t.f1', (select id::text from public.app_hrlv_create_for(pg_temp.eid('LV-OTHER'), pg_temp.lt('personal'), 'full_day', pg_temp.xw(14), pg_temp.xw(14), null, null, null, 'ลา', 'พนักงานโทรแจ้ง')), true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.f1')::uuid);
select is(pg_temp.st(current_setting('t.f1')), 'pending_hr', 'the request HR1 filed on behalf waits at the HR step');
select is(pg_temp.who(current_setting('t.f1'), '% รอฝ่าย HR ตรวจสอบ'), 'LV-HR2', 'only the other HR is asked (not the one who filed it)');
select pg_temp.act(4);
select is(pg_temp.ap(current_setting('t.f1')), '42501 ใบลานี้รออยู่ที่ขั้น HR คุณไม่มีสิทธิ์พิจารณาในขั้นนี้', 'the HR who filed it cannot sign the HR step while another HR is available');
select is(pg_temp.acts(current_setting('t.f1')), '["request_evidence", "cancel", "attach"]'::jsonb, 'and is not offered approve or reclassify');
select is(pg_temp.rc(current_setting('t.f1'), pg_temp.lt('unpaid')), '42501 คุณไม่มีสิทธิ์พิจารณาใบนี้ที่ขั้น HR (ผู้บันทึกแทนหรือผู้อนุมัติขั้นแผนกของใบนี้ต้องให้ HR คนอื่นพิจารณา) จึงเปลี่ยนประเภทลาไม่ได้', 'nor reclassify');
select is((select count(*)::int from public.app_hrlv_list_pending() where doc_no = pg_temp.doc(current_setting('t.f1'))), 0, 'and it is not in the filer''s waiting list');
select pg_temp.act(5);
select is((select count(*)::int from public.app_hrlv_list_pending() where doc_no = pg_temp.doc(current_setting('t.f1'))), 1, 'while the other HR has it waiting');
-- ไม่มี HR คนอื่นที่ใช้ได้เลย = ยอม (กันใบค้าง)
reset role;
update public.employees set is_active = false where employee_no = 'LV-HR2';
set local role authenticated;
select pg_temp.act(4);
select is(pg_temp.acts(current_setting('t.f1')), '["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'when no other HR is working the filing HR may sign (the request would be stuck otherwise)');
select is(pg_temp.ap(current_setting('t.f1')), 'no error', 'and does');
reset role;
update public.employees set is_active = true where employee_no = 'LV-HR2';
-- HR ที่อนุมัติขั้นแผนกไปแล้ว กดขั้น HR ไม่ได้ (ผจก.แผนก LV-MGR เป็น HR อีกคนชั่วคราว)
insert into public.hrlv_staff (employee_id, is_hr) values (pg_temp.eid('LV-MGR'), true);
set local role authenticated;
select pg_temp.act(1);
select set_config('t.m1', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(15), pg_temp.xw(15))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.m1')::uuid);
select is(pg_temp.st(current_setting('t.m1')), 'pending_hr', 'the manager (also HR here) signed the department step');
select is(pg_temp.who(current_setting('t.m1'), '% รอฝ่าย HR ตรวจสอบ'), 'LV-HR1,LV-HR2', 'the HR step asks the other HR only, not the manager who already signed');
select is(pg_temp.ap(current_setting('t.m1')), '42501 ใบลานี้รออยู่ที่ขั้น HR คุณไม่มีสิทธิ์พิจารณาในขั้นนี้', 'the same person cannot sign both the department and the HR step while other HR are working');
select is(pg_temp.acts(current_setting('t.m1')), '["request_evidence", "cancel", "attach"]'::jsonb, 'and the buttons say so');
select is(pg_temp.rc(current_setting('t.m1'), pg_temp.lt('unpaid')), '42501 คุณไม่มีสิทธิ์พิจารณาใบนี้ที่ขั้น HR (ผู้บันทึกแทนหรือผู้อนุมัติขั้นแผนกของใบนี้ต้องให้ HR คนอื่นพิจารณา) จึงเปลี่ยนประเภทลาไม่ได้', 'including reclassify');
reset role;
update public.employees set is_active = false where employee_no in ('LV-HR1', 'LV-HR2');
set local role authenticated;
select pg_temp.act(2);
select is(pg_temp.acts(current_setting('t.m1')), '["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'with no other HR working the same person may sign the HR step');
select is(pg_temp.ap(current_setting('t.m1')), 'no error', 'and does');
reset role;
update public.employees set is_active = true where employee_no in ('LV-HR1', 'LV-HR2');
delete from public.hrlv_staff where employee_id = pg_temp.eid('LV-MGR');

-- 22.7 HR ยกเลิกใบที่ยังรออนุมัติ (ทุกขั้น) · ใบของตัวเอง / ผู้จัดการแผนก / เปลี่ยนบทบาทระหว่างทาง
set local role authenticated;
select pg_temp.act(1);
select set_config('t.c1', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(16), pg_temp.xw(16))::text, true);
select set_config('t.c2', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(17), pg_temp.xw(17))::text, true);
select pg_temp.act(2);
select is(pg_temp.cx(current_setting('t.c1'), 'ผจก.แผนกยกเลิกแทน'), '42501 เฉพาะผู้ลาหรือฝ่าย HR เท่านั้นที่ยกเลิกใบลาที่ยังรออนุมัติได้', 'the department manager (can see it) cannot cancel the request of an employee');
select public.app_hrlv_approve(current_setting('t.c2')::uuid);
select pg_temp.act(4);
select is(pg_temp.cx(current_setting('t.c1'), ' '), '23514 กรุณาระบุเหตุผลที่ยกเลิก', 'HR must give a reason when cancelling');
select is(pg_temp.cx(current_setting('t.c1'), 'ผู้ลาแจ้งทางโทรศัพท์ว่าไม่ลาแล้ว'), 'no error', 'HR cancels a request that is still at the department step (not one it filed)');
select is(pg_temp.st(current_setting('t.c1')), 'cancelled', 'it is cancelled');
select is(pg_temp.who(current_setting('t.c1'), '% ถูกยกเลิก'), 'LV-STAFF', 'and the requester is told');
select is(pg_temp.evs(current_setting('t.c1')), 'created,cancelled', 'with the cancel event in the history');
select is(pg_temp.cx(current_setting('t.c2'), 'ใบค้างที่ขั้น HR'), 'no error', 'HR cancels a request waiting at the HR step too');
select pg_temp.act(1);
select set_config('t.c3', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(18), pg_temp.xw(18))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.c3')::uuid);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.c3')::uuid);
select is(pg_temp.st(current_setting('t.c3')), 'pending_final', 'a request waiting at the final step');
select pg_temp.act(5);
select is(pg_temp.cx(current_setting('t.c3'), 'ผู้อนุมัติขั้นสุดท้ายลาออก'), 'no error', 'the other HR cancels it as well');
select is(pg_temp.evs(current_setting('t.c3')), 'created,dept_approved,hr_approved,cancelled', 'with every earlier signature kept');
-- เปลี่ยนบทบาทระหว่างทาง: ผู้จัดการแผนกถูกถอด ใบค้าง HR ยกเลิกได้
select pg_temp.act(1);
select set_config('t.c4', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(19), pg_temp.xw(19))::text, true);
reset role;
update public.employees set role_id = (select id from public.roles where code = 'staff') where employee_no = 'LV-MGR';
set local role authenticated;
select pg_temp.act(2);
select is(pg_temp.ap(current_setting('t.c4')), '23514 ไม่พบใบลานี้', 'the former manager no longer sees the request or approves it');
select is(public.app_hrlv_pending_count(), 0, 'and has nothing waiting');
select pg_temp.act(4);
select is(pg_temp.acts(current_setting('t.c4')), '["request_evidence", "cancel", "attach"]'::jsonb, 'nobody can approve the request now (the department has no manager) but HR can cancel it');
select is(pg_temp.cx(current_setting('t.c4'), 'ผู้อนุมัติถูกเปลี่ยนตำแหน่งระหว่างทาง'), 'no error', 'and does, with the reason');
reset role;
update public.employees set role_id = (select id from public.roles where code = 'department_manager') where employee_no = 'LV-MGR';
set local role authenticated;
select pg_temp.act(2);
select is((public.app_hrlv_my_role()->>'is_dept_manager')::boolean, true, 'the department approver role check comes from the single helper (manager: true)');
select pg_temp.act(3);
select is((public.app_hrlv_my_role()->>'is_dept_manager')::boolean, false, 'and the assistant manager: false');

-- 22.8 เปลี่ยนประเภทลาในโหมดทดสอบ: ใช้ประเภทฝั่งทดสอบ ไม่ส่งแจ้งเตือน
select pg_temp.act(11);
select public.app_sandbox_enter(pg_temp.eid('SBX-LV-STAFF'));
select set_config('t.s2', pg_temp.mk((select id from public.app_hrlv_list_leave_types() where code = 'personal'), 'full_day', pg_temp.xw(30), pg_temp.xw(30))::text, true);
select public.app_sandbox_enter(pg_temp.eid('SBX-LV-MGR'));
select public.app_hrlv_approve(current_setting('t.s2')::uuid);
select public.app_sandbox_enter(pg_temp.eid('SBX-HR-HR1'));
select is(pg_temp.rc(current_setting('t.s2'), pg_temp.lt('unpaid')), '23514 กรุณาเลือกประเภทลา', 'in test mode a real leave type is not found');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.s2')::uuid, (select id from public.app_hrlv_list_leave_types() where code = 'unpaid'), 'ทดสอบในโหมดทดสอบ') $$, 'the HR persona reclassifies a test request with the test-side type');
select is(public.app_hrlv_get_detail(current_setting('t.s2')::uuid)->'leave_type'->>'code' || '/' || (public.app_hrlv_get_detail(current_setting('t.s2')::uuid)->>'pay_group'), 'unpaid/minus', 'and it is minus leave now');
select is(public.app_hrlv_get_detail(current_setting('t.s2')::uuid)->'allowed_actions', '["approve", "reject", "reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'with the full button set for the HR persona');
select public.app_sandbox_exit();
reset role;
select is(pg_temp.total_notif(current_setting('t.s2')), 0, 'no notification is created for test-mode changes');
select is(pg_temp.evs(current_setting('t.s2')), 'created,dept_approved,hr_reclassified', 'but the test history is complete');
set local role authenticated;
select pg_temp.act(11);
select public.app_sandbox_enter(pg_temp.eid('SBX-LV-STAFF'));
select is((public.app_sandbox_purge_hrlv()->>'deleted')::int >= 3, true, 'the purge removes the test request and its history (reclassify events included)');
select public.app_sandbox_exit();
reset role;
select is((select count(*)::int from public.hrlv_events where is_test), 0, 'no test event is left');

-- 23. รอบ 3: acting department_manager · GM/FM เห็นใบเฉพาะ pending_final · แนบหลักฐานหลังอนุมัติ ≤30 วัน · HR ขอหลักฐาน · เปลี่ยนประเภทลาหลังอนุมัติ ---
reset role;
select set_config('request.jwt.claims', '', true);
-- วันทำงานล่าสุดที่ไม่เกินวันนี้ - p_back (จันทร์-ศุกร์ ที่ไม่ใช่วันหยุดบริษัท)
create function pg_temp.wd(p_back integer) returns date language plpgsql security definer as $$
declare d date := pg_temp.today() - p_back;
begin
  while extract(isodow from d) > 5 or exists (select 1 from public.company_holidays h where h.holiday_date = d) loop d := d - 1; end loop;
  return d;
end $$;
create function pg_temp.ev_n(p_id text, p_action text) returns integer language sql security definer as $$
  select count(*)::int from public.hrlv_events where request_id = p_id::uuid and action = p_action $$;
create function pg_temp.objs(p_id text) returns integer language sql as $$ select count(*)::int from storage.objects where name like p_id || '/%' $$;
create function pg_temp.reg(p_id text, p_hex text, p_name text default 'หลักฐาน.pdf') returns text language sql as $$
  select pg_temp.err(format('select public.app_hrlv_add_attachment(%L::uuid, %L, %L, null, null)', p_id, p_id || '/' || p_hex || '.pdf', p_name)) $$;
create function pg_temp.re(p_id text, p_due date, p_note text default null) returns text language sql as $$
  select pg_temp.err(format('select public.app_hrlv_request_evidence(%L::uuid, %L::date, %L)', p_id, p_due, p_note)) $$;
create function pg_temp.evs_status(p_id text) returns text language sql security definer as $$ select (private.hrlv_evidence(p_id::uuid)).status $$;
-- ผู้ใช้ใหม่: LV-ACTD = admin แผนก ZLA ที่ได้รับตั้งให้ทำหน้าที่แทน department_manager
insert into auth.users (id, email, raw_user_meta_data) values ('5c100000-0000-0000-0000-000000000017', 'lv-u17@test.local', '{}'::jsonb);
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active, acting_role_id)
select 'LV-ACTD', 'ทดสอบ', 'LV-ACTD', 'lv-actd@lv.test', d.id, r.id, '5c100000-0000-0000-0000-000000000017'::uuid, true, (select ar.id from public.roles ar where ar.code = 'department_manager')
from public.departments d, public.roles r where d.code = 'ZLA' and r.code = 'admin';
set local role authenticated;
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-ACTD'), 'monthly', date '2020-01-01', null) $$, 'HR gives the acting manager a leave profile');

-- 23.1 ขั้นแผนกนับ acting department_manager (ผู้ช่วยยังไม่นับ)
select pg_temp.act(17);
select is((public.app_hrlv_my_role()->>'is_dept_manager')::boolean, true, 'an admin acting as department_manager counts as a department approver');
select pg_temp.act(15);
select set_config('t.ad1', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(31), pg_temp.xw(31))::text, true);
select is(pg_temp.who(current_setting('t.ad1'), '% รอคุณอนุมัติ'), 'LV-ACTD,LV-MGR', 'the department step asks the real and the acting department manager (not the assistant)');
select pg_temp.act(17);
select is(pg_temp.acts(current_setting('t.ad1')), '["approve", "reject"]'::jsonb, 'the acting manager can decide the department step');
select is((select count(*)::int from public.app_hrlv_list_pending() where doc_no = pg_temp.doc(current_setting('t.ad1'))), 1, 'and has it in the waiting list');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.ad1')::uuid) $$, 'and approves it');
select is(public.app_hrlv_get_detail(current_setting('t.ad1')::uuid)->'approvals'->'dept'->>'employee_no', 'LV-ACTD', 'the department signature is the acting manager');
select is(pg_temp.st(current_setting('t.ad1')), 'pending_hr', 'the request moves on to HR');
select pg_temp.act(3);
select is(pg_temp.ap(current_setting('t.ad1')), '23514 ไม่พบใบลานี้', 'the assistant department manager still does not count');
-- ผู้ลาที่ทำหน้าที่ผจก.แผนกแทน ยื่นเอง = ข้ามขั้นแผนก
select pg_temp.act(17);
select set_config('t.ad2', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(32), pg_temp.xw(32))::text, true);
select is(pg_temp.evs(current_setting('t.ad2')), 'created', 'the acting manager''s own leave does NOT skip the department step while the real manager is there');
select is(pg_temp.who(current_setting('t.ad2'), '% รอคุณอนุมัติ'), 'LV-MGR', 'the real department manager must approve it');
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.ad1')::uuid);
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.ad1')::uuid);
select is(pg_temp.st(current_setting('t.ad1')), 'approved', 'the request signed by the acting manager completes');

-- 23.2 ผู้อนุมัติขั้นสุดท้าย (GM/FM รวม acting) เห็นใบเฉพาะ pending_final หรือที่ตนเคยทำรายการ
select pg_temp.act(1);
select set_config('t.g1', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(33), pg_temp.xw(33))::text, true);
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.g1') || '/cccccccc-0000-0000-0000-000000000001.pdf', '5c100000-0000-0000-0000-000000000001', '{"size": 10, "mimetype": "application/pdf"}'::jsonb);
set local role authenticated;
select pg_temp.act(1);
select pg_temp.reg(current_setting('t.g1'), 'cccccccc-0000-0000-0000-000000000001');
select pg_temp.act(6);
select is(pg_temp.err($$ select public.app_hrlv_get_detail(current_setting('t.g1')::uuid) $$), '42501 ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'the general manager does not see a request still at the department step');
select is(pg_temp.objs(current_setting('t.g1')), 0, 'nor its files (the storage policy follows the same rule)');
select pg_temp.act(14);
select is(pg_temp.err($$ select public.app_hrlv_get_detail(current_setting('t.g1')::uuid) $$), '42501 ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'nor the acting general manager');
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.g1')::uuid);
select pg_temp.act(6);
select is(pg_temp.err($$ select public.app_hrlv_get_detail(current_setting('t.g1')::uuid) $$), '42501 ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'nor while it is at the HR step');
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.g1')::uuid);
select pg_temp.act(6);
select is(public.app_hrlv_get_detail(current_setting('t.g1')::uuid)->>'status', 'pending_final', 'the general manager sees it once it reaches the final step');
select is(pg_temp.objs(current_setting('t.g1')), 1, 'and its files');
select pg_temp.act(14);
select is(public.app_hrlv_get_detail(current_setting('t.g1')::uuid)->>'status', 'pending_final', 'so does the acting general manager');
select pg_temp.act(7);
select is(pg_temp.err($$ select public.app_hrlv_get_detail(current_setting('t.g1')::uuid) $$), '42501 ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'the factory manager is not the final approver of a monthly employee');
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.g1')::uuid);
select is(public.app_hrlv_get_detail(current_setting('t.g1')::uuid)->>'status', 'approved', 'the one who signed still sees the approved request');
select pg_temp.act(14);
select is(pg_temp.err($$ select public.app_hrlv_get_detail(current_setting('t.g1')::uuid) $$), '42501 ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'while the acting general manager who never touched it no longer does once it is finished');
select is(pg_temp.objs(current_setting('t.g1')), 0, 'nor its files');
-- รายวัน: ผู้จัดการโรงงานเท่านั้น (ผู้ช่วยไม่เคย)
select pg_temp.act(9);
select set_config('t.g2', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(34), pg_temp.xw(34))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.g2')::uuid);
select pg_temp.act(7);
select is(pg_temp.err($$ select public.app_hrlv_get_detail(current_setting('t.g2')::uuid) $$), '42501 ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'the factory manager does not see a daily request at the HR step');
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.g2')::uuid);
select pg_temp.act(7);
select is(public.app_hrlv_get_detail(current_setting('t.g2')::uuid)->>'status', 'pending_final', 'but does at the final step');
select pg_temp.act(8);
select is(pg_temp.err($$ select public.app_hrlv_get_detail(current_setting('t.g2')::uuid) $$), '42501 ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้', 'the assistant factory manager never does');

-- 23.3 แนบหลักฐานหลังอนุมัติ: ผู้ลา ≤ วันลาสุดท้าย + 30 วัน · HR เสมอ · rejected/cancelled ไม่ได้
select pg_temp.act(13);
select set_config('t.p20', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wd(15), pg_temp.wd(15))::text, true);
select set_config('t.p40', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wd(45), pg_temp.wd(45))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.p20')::uuid);
select public.app_hrlv_approve(current_setting('t.p40')::uuid);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.p20')::uuid);
select public.app_hrlv_approve(current_setting('t.p40')::uuid);
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.p20')::uuid);
select public.app_hrlv_approve(current_setting('t.p40')::uuid);
select is(pg_temp.st(current_setting('t.p20')) || '/' || pg_temp.st(current_setting('t.p40')), 'approved/approved', 'two approved requests exist: one 15 days after, one 45 days after the leave day');
select pg_temp.act(13);
select is(pg_temp.acts(current_setting('t.p20')), '["attach"]'::jsonb, 'the requester may attach to the recent one');
select is(pg_temp.acts(current_setting('t.p40')), '[]'::jsonb, 'but not to the one older than 30 days');
select is((public.app_hrlv_get_detail(current_setting('t.p40')::uuid)->>'attach_until')::date, pg_temp.wd(45) + 30, 'the detail says until when (last leave day + 30 days)');
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values
  ('hrlv-files', current_setting('t.p20') || '/dddddddd-0000-0000-0000-000000000001.pdf', '5c100000-0000-0000-0000-000000000013', '{"size": 10, "mimetype": "application/pdf"}'::jsonb),
  ('hrlv-files', current_setting('t.p20') || '/dddddddd-0000-0000-0000-000000000002.pdf', '5c100000-0000-0000-0000-000000000013', '{"size": 10, "mimetype": "application/pdf"}'::jsonb);
set local role authenticated;
select pg_temp.act(13);
select throws_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.p40') || '/dddddddd-0000-0000-0000-000000000003.pdf', '5c100000-0000-0000-0000-000000000013', '{"size": 10, "mimetype": "application/pdf"}'::jsonb) $$, '42501', null, 'the storage policy refuses an upload after the 30 days');
select is(pg_temp.reg(current_setting('t.p20'), 'dddddddd-0000-0000-0000-000000000001', 'ใบรับรองแพทย์.pdf'), 'no error', 'the requester registers evidence on the recent approved request');
select is(pg_temp.ev_n(current_setting('t.p20'), 'attachment_added'), 1, 'an attachment_added event is written');
select is((select e.detail ->> 'file_name' from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.p20')::uuid)->'events') as e(action text, detail jsonb) where e.action = 'attachment_added'), 'ใบรับรองแพทย์.pdf', 'with the file name');
select is(pg_temp.who(current_setting('t.p20'), '% ผู้ลาแนบหลักฐานเพิ่ม'), 'LV-HR1,LV-HR2', 'both HR are told');
select is(pg_temp.reg(current_setting('t.p20'), 'dddddddd-0000-0000-0000-000000000001', 'ใบรับรองแพทย์.pdf'), 'no error', 'registering the same file again is harmless');
select is(pg_temp.ev_n(current_setting('t.p20'), 'attachment_added'), 1, 'and writes no second event');
select is(pg_temp.reg(current_setting('t.p20'), 'dddddddd-0000-0000-0000-000000000002', 'ใบรับรองแพทย์หน้า2.pdf'), 'no error', 'a second file follows');
select is(pg_temp.ev_n(current_setting('t.p20'), 'attachment_added'), 2, 'with its own event');
select is(pg_temp.who(current_setting('t.p20'), '% ผู้ลาแนบหลักฐานเพิ่ม'), 'LV-HR1,LV-HR2', 'but HR is not told again within ten minutes (one notification each)');
select is(pg_temp.reg(current_setting('t.p40'), 'dddddddd-0000-0000-0000-000000000003'), '42501 แนบไฟล์ให้ใบลานี้ไม่ได้ (ผู้ลาแนบได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง 30 วันหลังวันสุดท้ายที่ลา · ฝ่าย HR แนบได้จนกว่าใบจะจบ · ใบที่ไม่อนุมัติหรือยกเลิกแล้วแนบไม่ได้)', 'registering after the 30 days is refused');
select pg_temp.act(4);
select is(pg_temp.acts(current_setting('t.p40')), '["reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'HR can always attach to an approved request');
select set_config('t.n40', pg_temp.total_notif(current_setting('t.p40'))::text, true);
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.p40') || '/dddddddd-0000-0000-0000-000000000004.pdf', '5c100000-0000-0000-0000-000000000004', '{"size": 10, "mimetype": "application/pdf"}'::jsonb) $$, 'HR uploads to the old request');
select is(pg_temp.reg(current_setting('t.p40'), 'dddddddd-0000-0000-0000-000000000004', 'HR แนบให้.pdf'), 'no error', 'and registers it');
select is(pg_temp.total_notif(current_setting('t.p40')), current_setting('t.n40')::int, 'no notification for an HR attachment');
-- rejected / cancelled แนบไม่ได้ แม้เป็น HR
select is(pg_temp.reg(current_setting('t.r11'), 'dddddddd-0000-0000-0000-000000000005'), '42501 แนบไฟล์ให้ใบลานี้ไม่ได้ (ผู้ลาแนบได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง 30 วันหลังวันสุดท้ายที่ลา · ฝ่าย HR แนบได้จนกว่าใบจะจบ · ใบที่ไม่อนุมัติหรือยกเลิกแล้วแนบไม่ได้)', 'HR cannot attach to a rejected request');
select is(pg_temp.reg(current_setting('t.r14'), 'dddddddd-0000-0000-0000-000000000006'), '42501 แนบไฟล์ให้ใบลานี้ไม่ได้ (ผู้ลาแนบได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง 30 วันหลังวันสุดท้ายที่ลา · ฝ่าย HR แนบได้จนกว่าใบจะจบ · ใบที่ไม่อนุมัติหรือยกเลิกแล้วแนบไม่ได้)', 'nor to a cancelled one');
select pg_temp.act(1);
select is(pg_temp.reg(current_setting('t.r14'), 'dddddddd-0000-0000-0000-000000000007'), '42501 แนบไฟล์ให้ใบลานี้ไม่ได้ (ผู้ลาแนบได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง 30 วันหลังวันสุดท้ายที่ลา · ฝ่าย HR แนบได้จนกว่าใบจะจบ · ใบที่ไม่อนุมัติหรือยกเลิกแล้วแนบไม่ได้)', 'and neither can the requester');

-- 23.4 HR ขอหลักฐาน
select pg_temp.act(13);
select is(pg_temp.re(current_setting('t.p20'), pg_temp.today() + 7), '42501 เฉพาะฝ่าย HR เท่านั้นที่ขอหลักฐานได้', 'the requester cannot ask for evidence (not HR)');
select pg_temp.act(3);
select is(pg_temp.re(current_setting('t.p20'), pg_temp.today() + 7), '23514 ไม่พบใบลานี้', 'a colleague who cannot see the request gets "not found"');
select pg_temp.act(4);
select is(pg_temp.re(current_setting('t.p20'), null), '23514 กรุณาระบุวันกำหนดส่งหลักฐาน', 'a due date is required');
select is(pg_temp.re(current_setting('t.p20'), pg_temp.today() - 1), '23514 วันกำหนดส่งหลักฐานย้อนหลังไม่ได้', 'not in the past');
select is(pg_temp.re(current_setting('t.p20'), pg_temp.today() + 91), '23514 วันกำหนดส่งหลักฐานต้องไม่เกิน 90 วันนับจากวันนี้', 'nor more than 90 days ahead');
select is(pg_temp.re(current_setting('t.p20'), pg_temp.today() + 7, repeat('ก', 501)), '23514 หมายเหตุต้องไม่เกิน 500 ตัวอักษร', 'the note is at most 500 characters');
select is(pg_temp.re(current_setting('t.r11'), pg_temp.today() + 7), '23514 ใบลานี้ไม่อนุมัติไปแล้ว', 'a rejected request cannot be asked for evidence');
select is(pg_temp.re(current_setting('t.r14'), pg_temp.today() + 7), '23514 ใบลานี้ถูกยกเลิกแล้ว', 'nor a cancelled one');
select pg_temp.act(4);
select set_config('t.h2', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(35), pg_temp.xw(35))::text, true);
select is(pg_temp.re(current_setting('t.h2'), pg_temp.today() + 7), '42501 ขอหลักฐานจากใบลาของตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้ขอ', 'HR cannot ask evidence from their own leave');
select is(pg_temp.evs_status(current_setting('t.p20')), 'none', 'before any request the status is none (the two files already attached do not count as an answer)');

select lives_ok($$ select public.app_hrlv_request_evidence(current_setting('t.p20')::uuid, pg_temp.today() + 7, 'ขอใบรับรองแพทย์ฉบับจริง') $$, 'HR asks for evidence on an approved request (due in 7 days)');
select is(pg_temp.st(current_setting('t.p20')), 'approved', 'the request stays approved (asking never stops the approval chain)');
select is(pg_temp.evs_status(current_setting('t.p20')), 'requested', 'the status is requested (files attached before the request do not count)');
select is((select e.detail ->> 'due_date' || '/' || e.reason from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.p20')::uuid)->'events') as e(action text, detail jsonb, reason text) where e.action = 'evidence_requested'), (pg_temp.today() + 7)::text || '/ขอใบรับรองแพทย์ฉบับจริง', 'the event keeps the due date and the note');
select is(public.app_hrlv_get_detail(current_setting('t.p20')::uuid)->'evidence'->>'status', 'requested', 'the detail carries the evidence status');
select is((public.app_hrlv_get_detail(current_setting('t.p20')::uuid)->'evidence'->>'due_date')::date, pg_temp.today() + 7, 'the due date');
select is(public.app_hrlv_get_detail(current_setting('t.p20')::uuid)->'evidence'->>'requested_by_name', 'ทดสอบ LV-HR1', 'who asked');
select is(pg_temp.who(current_setting('t.p20'), '% ฝ่าย HR ขอหลักฐานเพิ่มเติม'), 'LV-OTHER', 'the requester is notified');
select is(pg_temp.body(current_setting('t.p20'), '% ฝ่าย HR ขอหลักฐานเพิ่มเติม') like 'ส่งภายใน %ขอใบรับรองแพทย์ฉบับจริง · โดย ทดสอบ LV-HR1', true, 'with the due date, the note and who asked');
select pg_temp.act(13);
select is((select evidence_status || '/' || evidence_due_date::text from public.app_hrlv_list_mine() where id = current_setting('t.p20')::uuid), 'requested/' || (pg_temp.today() + 7)::text, 'the requester''s own list shows the badge data');
select is(pg_temp.acts(current_setting('t.p20')), '["attach"]'::jsonb, 'and the requester is offered attach only');
select throws_ok($$ select * from public.app_hrlv_list_evidence() $$, '42501', 'เฉพาะฝ่าย HR เท่านั้นที่ดูรายการหลักฐานที่ขอได้', 'only HR sees the evidence list');
select pg_temp.act(5);
select is((select count(*)::int from public.app_hrlv_list_evidence() where doc_no = pg_temp.doc(current_setting('t.p20'))), 1, 'HR''s open evidence list contains the request');
-- ขอกับใบที่ยังรออนุมัติ: ได้ ไม่หยุดสาย
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_request_evidence(current_setting('t.ad2')::uuid, pg_temp.today() + 3, null) $$, 'HR can also ask on a request that is still waiting for approval (note is optional)');
select is(pg_temp.st(current_setting('t.ad2')), 'pending_dept', 'which keeps waiting at its step');
-- ผู้ลาแนบหลังถูกขอ = received
select pg_temp.act(13);
select lives_ok($$ insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.p20') || '/dddddddd-0000-0000-0000-000000000008.pdf', '5c100000-0000-0000-0000-000000000013', '{"size": 10, "mimetype": "application/pdf"}'::jsonb) $$, 'the requester uploads the asked evidence');
select is(pg_temp.reg(current_setting('t.p20'), 'dddddddd-0000-0000-0000-000000000008', 'ใบรับรองแพทย์ฉบับจริง.pdf'), 'no error', 'and registers it');
select is(pg_temp.evs_status(current_setting('t.p20')), 'received', 'the status becomes received');
select is((select evidence_status from public.app_hrlv_list_mine() where id = current_setting('t.p20')::uuid), 'received', 'also in the list');
select pg_temp.act(5);
select is((select count(*)::int from public.app_hrlv_list_evidence() where doc_no = pg_temp.doc(current_setting('t.p20'))), 0, 'it leaves the open list');
select is((select evidence_status from public.app_hrlv_list_evidence(false) where doc_no = pg_temp.doc(current_setting('t.p20'))), 'received', 'but the full list still shows it as received');

select is(pg_temp.who(current_setting('t.p20'), '% ผู้ลาแนบหลักฐานเพิ่ม'), 'LV-HR1,LV-HR2', 'HR is not told a third time (the same person attached within ten minutes)');

-- ขอซ้ำ: ค่าล่าสุดชนะ
select pg_temp.act(5);
select lives_ok($$ select public.app_hrlv_request_evidence(current_setting('t.p20')::uuid, pg_temp.today() + 3, 'ขอเพิ่มหน้าที่ขาด') $$, 'another HR asks again');
select is(pg_temp.evs_status(current_setting('t.p20')), 'requested', 'the status goes back to requested (the newest request wins)');
select is((public.app_hrlv_get_detail(current_setting('t.p20')::uuid)->'evidence'->>'due_date')::date, pg_temp.today() + 3, 'with the new due date');
select is(pg_temp.ev_n(current_setting('t.p20'), 'evidence_requested'), 2, 'both requests stay in the history');
select is((select evidence_status from public.app_hrlv_list_evidence() where doc_no = pg_temp.doc(current_setting('t.p20'))), 'requested', 'and it is back in the open list');
-- เลยกำหนด (จำลองคำขอที่กำหนดส่งเมื่อวาน ด้วยการเพิ่ม event โดยตรง — เพิ่มได้อย่างเดียว ไม่แก้ของเดิม)
reset role;
insert into public.hrlv_events (is_test, request_id, actor_id, action, detail)
values (false, current_setting('t.ad1')::uuid, pg_temp.eid('LV-HR1'), 'evidence_requested', jsonb_build_object('due_date', pg_temp.today() - 1));
set local role authenticated;
select pg_temp.act(4);
select is(pg_temp.evs_status(current_setting('t.ad1')), 'overdue', 'a request whose due date has passed is overdue');
select is((select string_agg(x.evidence_status, ',' order by (x.evidence_status = 'overdue') desc, x.evidence_due_date) from public.app_hrlv_list_evidence() x
           where x.doc_no in (pg_temp.doc(current_setting('t.ad1')), pg_temp.doc(current_setting('t.p20')))), 'overdue,requested', 'overdue requests sort first in HR''s open list');
select is((select x.doc_no from public.app_hrlv_list_evidence() x limit 1), pg_temp.doc(current_setting('t.ad1')), 'the overdue one is the first row');
select is(public.app_hrlv_get_detail(current_setting('t.ad1')::uuid)->'evidence'->>'status', 'overdue', 'the detail says overdue too');
select is((select count(*)::int from public.app_hrlv_list_evidence() x where x.evidence_status = 'received'), 0, 'received ones are not in the open list');
select is((select count(*)::int from public.app_hrlv_list_evidence(false) x where x.evidence_status = 'none'), 0, 'and nothing without a request is ever listed');

-- 23.5 เปลี่ยนประเภทลาหลังอนุมัติครบ (ไม่ส่งหลักฐานตามกำหนด)
select pg_temp.act(13);
select is(pg_temp.rc(current_setting('t.ad1'), pg_temp.lt('unpaid')), '23514 ไม่พบใบลานี้', 'a colleague of another request cannot reclassify (not found)');
select pg_temp.act(15);
select is(pg_temp.rc(current_setting('t.ad1'), pg_temp.lt('unpaid')), '42501 เฉพาะฝ่าย HR เท่านั้นที่เปลี่ยนประเภทลาได้', 'the requester of an approved request cannot reclassify it');
select pg_temp.act(5);
select is(pg_temp.acts(current_setting('t.ad1')), '["reclassify", "request_evidence", "cancel", "attach"]'::jsonb, 'any HR who is not the requester sees reclassify on an approved request');
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.ad1')::uuid, pg_temp.lt('unpaid'), 'ผู้ลาไม่ส่งหลักฐานเกินกำหนด') $$, 'HR changes an approved request after the evidence is overdue');
select is(pg_temp.st(current_setting('t.ad1')), 'approved', 'it stays approved');
select is(pg_temp.pay(current_setting('t.ad1')), 'minus/ลาไม่ได้รับค่าจ้าง', 'and becomes minus leave');
select is(pg_temp.who(current_setting('t.ad1'), '% ฝ่าย HR เปลี่ยนประเภทลา'), 'LV-NEW', 'the requester is told');
select is(pg_temp.ev_n(current_setting('t.ad1'), 'hr_reclassified'), 1, 'one hr_reclassified event after approval');
select pg_temp.act(15);
select is((select (r->>'pay_group') from jsonb_array_elements(public.app_hrlv_ledger(null, extract(year from pg_temp.xw(31))::int)->'rows') r where r->>'doc_no' = pg_temp.doc(current_setting('t.ad1'))), 'minus', 'the ledger lists it in the minus register');
-- เปลี่ยนเป็นลา+ หลังอนุมัติ ต้องเช็กสิทธิ์ (นับใบอนุมัติแล้วของประเภทนั้น ไม่นับใบนี้ซ้ำ)
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_reclassify(current_setting('t.p20')::uuid, current_setting('t.x_quota')::bigint, 'ให้ใช้สิทธิ์ลาที่เหลือ') $$, 'an approved one-day leave fits the free one-day quota');
select is(pg_temp.pay(current_setting('t.p20')), 'plus/ลาทดสอบโควตา', 'and becomes plus leave of that type');
select ok(extract(year from pg_temp.wd(15)) <> extract(year from pg_temp.wd(45))
          or pg_temp.rc(current_setting('t.p40'), current_setting('t.x_quota')::bigint) like '23514 สิทธิ์ลาทดสอบโควตาปี % ไม่พอ: สิทธิ์ทั้งปี 1 วัน ใช้ไป 1 วัน รออนุมัติ 0 วัน ใบนี้ 1 วัน คงเหลือ 0 วัน%',
          'a second approved day of the same type in the same year is over the quota (the approved one counts as used)');
select is(pg_temp.rc(current_setting('t.p20'), pg_temp.lt('unpaid'), 'กลับเป็นลา−'), 'no error', 'changing the approved request to minus leave is always allowed');
select is(pg_temp.ev_n(current_setting('t.p20'), 'hr_reclassified'), 2, 'each change is its own event');
select is(pg_temp.who(current_setting('t.p20'), '% ฝ่าย HR เปลี่ยนประเภทลา'), 'LV-OTHER,LV-OTHER', 'and the requester is told each time');
-- HR เปลี่ยนใบของตัวเองหลังอนุมัติไม่ได้ HR คนอื่นได้
select pg_temp.act(5);
select set_config('t.h3', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(36), pg_temp.xw(36))::text, true);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.h3')::uuid);
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.h3')::uuid);
select is(pg_temp.st(current_setting('t.h3')), 'approved', 'HR2''s own leave is approved');
select pg_temp.act(5);
select is(pg_temp.rc(current_setting('t.h3'), pg_temp.lt('unpaid')), '42501 เปลี่ยนประเภทลาของใบตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้พิจารณา', 'the HR requester cannot reclassify their own approved leave');
select is(pg_temp.re(current_setting('t.h3'), pg_temp.today() + 7), '42501 ขอหลักฐานจากใบลาของตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้ขอ', 'nor ask evidence from it');
select is(pg_temp.acts(current_setting('t.h3')), '["attach"]'::jsonb, 'their own approved leave offers only attach (still inside 30 days)');
select pg_temp.act(4);
select is(pg_temp.rc(current_setting('t.h3'), pg_temp.lt('unpaid')), 'no error', 'another HR can');
-- โครงสร้างของคอลัมน์ evidence ในแถวรายการ + ฟังก์ชันใหม่ปิดจากผู้ใช้
reset role;
select is((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.hrlv_request_row'::regtype::text::regclass::oid and a.attnum > 24 and not a.attisdropped), 'evidence_status,evidence_due_date', 'the list row type ends with the two evidence columns');
select ok(not has_function_privilege('anon', 'private.hrlv_evidence(uuid)', 'execute') and not has_function_privilege('authenticated', 'private.hrlv_evidence(uuid)', 'execute'), 'the evidence helper is closed to users');
select ok(has_function_privilege('authenticated', 'public.app_hrlv_request_evidence(uuid, date, text)', 'execute') and not has_function_privilege('anon', 'public.app_hrlv_request_evidence(uuid, date, text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_hrlv_list_evidence(boolean)', 'execute') and not has_function_privilege('anon', 'public.app_hrlv_list_evidence(boolean)', 'execute'), 'the new RPCs are open to authenticated only');
select throws_ok($$ insert into public.hrlv_events (is_test, request_id, actor_id, action) values (false, current_setting('t.p20')::uuid, pg_temp.eid('LV-HR1'), 'evidence_requested') $$, '23514', null, 'an evidence request without a due date is refused by the table');
select throws_ok($$ insert into public.hrlv_events (is_test, request_id, actor_id, action, detail) values (false, current_setting('t.p20')::uuid, pg_temp.eid('LV-HR1'), 'attachment_added', '{"file_name": "x"}') $$, '23514', null, 'and an attachment event without the attachment id');


-- 24. รอบ 4: หน้าต่างแนบตามคำขอหลักฐาน · HR แนบใบตัวเอง · ตัดผู้ลาออกจากผู้ถือบทบาททุกขั้น (acting เลี่ยงสายไม่ได้) · แยกหน้าที่ HR -------------
-- 24.1 หน้าต่างแนบของผู้ลา = max(วันลาสุดท้าย + 30, วันกำหนดส่งของคำขอหลักฐานล่าสุดที่ยังไม่ได้รับ)
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_request_evidence(current_setting('t.p40')::uuid, pg_temp.today() + 5, 'ขอเพิ่มเติมจากใบเก่า') $$, 'HR asks evidence on the old request (older than 30 days)');
select pg_temp.act(13);
select is(pg_temp.acts(current_setting('t.p40')), '["attach"]'::jsonb, 'the requester can attach again until the due date');
select is((public.app_hrlv_get_detail(current_setting('t.p40')::uuid)->>'attach_until')::date, pg_temp.today() + 5, 'attach_until follows the due date');
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('hrlv-files', current_setting('t.p40') || '/dddddddd-0000-0000-0000-000000000010.pdf', '5c100000-0000-0000-0000-000000000013', '{"size": 10, "mimetype": "application/pdf"}'::jsonb);
set local role authenticated;
select pg_temp.act(13);
select is(pg_temp.reg(current_setting('t.p40'), 'dddddddd-0000-0000-0000-000000000010'), 'no error', 'and does (the storage and RPC rules agree)');
select is(pg_temp.evs_status(current_setting('t.p40')), 'received', 'the evidence is received');
select is(pg_temp.acts(current_setting('t.p40')), '[]'::jsonb, 'after receiving it the window is back to last leave day + 30 (closed here)');
select is((public.app_hrlv_get_detail(current_setting('t.p40')::uuid)->>'attach_until')::date, pg_temp.wd(45) + 30, 'attach_until too');
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_request_evidence(current_setting('t.p40')::uuid, pg_temp.today() + 90, null) $$, 'a due date exactly 90 days ahead is accepted');
select pg_temp.act(13);
select is((public.app_hrlv_get_detail(current_setting('t.p40')::uuid)->>'attach_until')::date, pg_temp.today() + 90, 'and opens the window until then');
reset role;
insert into public.hrlv_events (is_test, request_id, actor_id, action, detail)
values (false, current_setting('t.p40')::uuid, pg_temp.eid('LV-HR1'), 'evidence_requested', jsonb_build_object('due_date', pg_temp.today() - 1));
set local role authenticated;
select pg_temp.act(13);
select is(pg_temp.evs_status(current_setting('t.p40')), 'overdue', 'an overdue request');
select ok((public.app_hrlv_get_detail(current_setting('t.p40')::uuid)->>'attach_until')::date < pg_temp.today(), 'the reported window end is in the past once the due date has passed');
select is(pg_temp.acts(current_setting('t.p40')), '[]'::jsonb, 'so the requester cannot attach');

-- 24.2 HR แนบใบที่ตัวเองเป็นผู้ลา: กติกาเดียวกับผู้ลาทั่วไป (หน้าต่างเวลา)
select pg_temp.act(4);
select set_config('t.hp', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.wd(46), pg_temp.wd(46))::text, true);
select pg_temp.act(5);
select public.app_hrlv_approve(current_setting('t.hp')::uuid);
select pg_temp.act(6);
select public.app_hrlv_approve(current_setting('t.hp')::uuid);
select is(pg_temp.st(current_setting('t.hp')), 'approved', 'an old approved leave of HR1 exists');
select pg_temp.act(4);
select is(pg_temp.acts(current_setting('t.hp')), '[]'::jsonb, 'HR1 gets no attach button on their own old leave (the HR right does not apply to their own request)');
select is(pg_temp.reg(current_setting('t.hp'), 'dddddddd-0000-0000-0000-000000000011'), '42501 แนบไฟล์ให้ใบลานี้ไม่ได้ (ผู้ลาแนบได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง 30 วันหลังวันสุดท้ายที่ลา · ฝ่าย HR แนบได้จนกว่าใบจะจบ · ใบที่ไม่อนุมัติหรือยกเลิกแล้วแนบไม่ได้)', 'and cannot register one');
select pg_temp.act(5);
select ok('attach' = any (array(select jsonb_array_elements_text(pg_temp.acts(current_setting('t.hp'))))), 'the other HR can attach to it');

-- 24.3 ตัดผู้ลาออกจากผู้ถือบทบาททุกขั้น: ขั้นสุดท้ายรายวัน ผจก.โรงงาน -> ผจก.ทั่วไป -> จบที่ HR
reset role;
update public.employees set is_active = false where employee_no = 'LV-FM';
set local role authenticated;
select pg_temp.act(9);
select set_config('t.f2', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(40), pg_temp.xw(40))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.f2')::uuid);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.f2')::uuid);
select is(pg_temp.st(current_setting('t.f2')), 'pending_final', 'a daily employee with no factory manager waits at the final step');
select is(pg_temp.who(current_setting('t.f2'), '% รอคุณอนุมัติ'), 'LV-ACT,LV-ACTD,LV-GM,LV-MGR', 'the general managers (real and acting) are asked instead (the department approvers were asked earlier)');
select pg_temp.act(6);
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.f2')::uuid) $$, 'the general manager approves');
select is(pg_temp.st(current_setting('t.f2')), 'approved', 'and the leave is approved');
reset role;
update public.employees set is_active = false where employee_no in ('LV-GM', 'LV-ACT');
set local role authenticated;
select pg_temp.act(9);
select set_config('t.f3', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(41), pg_temp.xw(41))::text, true);
select pg_temp.act(2);
select public.app_hrlv_approve(current_setting('t.f3')::uuid);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.f3')::uuid);
select is(pg_temp.evs(current_setting('t.f3')), 'created,dept_approved,hr_approved', 'with no factory manager and no general manager the leave is NOT approved automatically (no final_skipped event)');
select is(pg_temp.st(current_setting('t.f3')), 'pending_final', 'it stays at the final step');
select is(pg_temp.who(current_setting('t.f3'), '% ค้างขั้นสุดท้าย ไม่มีผู้อนุมัติ'), 'LV-HR1,LV-HR2', 'both HR are told that the leave is stuck without an approver (not the requester)');
select is(pg_temp.who(current_setting('t.f3'), '% รอคุณอนุมัติ'), 'LV-ACTD,LV-MGR', 'and nobody was asked to approve at the final step (only the earlier department notification exists)');
select pg_temp.act(4);
reset role;
-- ผู้ถือบทบาทกลับมา: ใบที่ค้างกดได้ (คำนวณใหม่ทุกครั้ง)
reset role;
update public.employees set is_active = true where employee_no = 'LV-GM';
set local role authenticated;
select pg_temp.act(6);
select is(pg_temp.acts(current_setting('t.f3')), '["approve", "reject"]'::jsonb, 'when the general manager is back the stuck leave can be decided');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.f3')::uuid) $$, 'and is approved by the general manager');
select is(pg_temp.st(current_setting('t.f3')), 'approved', 'a real final signature closes it');
-- ผู้จัดการโรงงานคนเดียวลา (GM/ACT ไม่ทำงาน) -> ค้าง (ไม่จบ HR) · GM กลับมาแล้วกดได้ · HR ยกเลิกได้
reset role;
update public.employees set is_active = true where employee_no = 'LV-FM';
update public.employees set is_active = false where employee_no in ('LV-GM', 'LV-ACT');
set local role authenticated;
select pg_temp.act(7);
select set_config('t.f4', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(42), pg_temp.xw(42))::text, true);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.f4')::uuid);
select is(pg_temp.st(current_setting('t.f4')), 'pending_final', 'the only factory manager''s own leave with no general manager waits too (not approved by itself)');
select is(pg_temp.who(current_setting('t.f4'), '% ค้างขั้นสุดท้าย ไม่มีผู้อนุมัติ'), 'LV-HR1,LV-HR2', 'HR is told');
select pg_temp.act(5);
select is(pg_temp.cx(current_setting('t.f4'), 'ไม่มีผู้อนุมัติขั้นสุดท้ายชั่วคราว'), 'no error', 'HR can cancel a leave stuck without a final approver');
select pg_temp.act(7);
select set_config('t.f5', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(45), pg_temp.xw(45))::text, true);
select pg_temp.act(4);
select public.app_hrlv_approve(current_setting('t.f5')::uuid);
reset role;
update public.employees set is_active = true where employee_no = 'LV-GM';
set local role authenticated;
select pg_temp.act(6);
select is(pg_temp.acts(current_setting('t.f5')), '["approve", "reject"]'::jsonb, 'once the general manager is back the factory manager''s own leave goes to them');
select lives_ok($$ select public.app_hrlv_approve(current_setting('t.f5')::uuid) $$, 'and is approved');
reset role;
update public.employees set is_active = true where employee_no in ('LV-GM', 'LV-ACT', 'LV-FM');
set local role authenticated;

-- 24.4 ขั้นแผนก: ผู้ลาที่เป็นผู้ถือบทบาทคนเดียวข้ามขั้น · ผู้ถือบทบาท acting ได้รับใบเมื่อผจก.ตัวจริงหาย
reset role;
update public.employees set is_active = false where employee_no = 'LV-MGR';
set local role authenticated;
select pg_temp.act(15);
select set_config('t.m2', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(44), pg_temp.xw(44))::text, true);
select is(pg_temp.who(current_setting('t.m2'), '% รอคุณอนุมัติ'), 'LV-ACTD', 'without the real manager the acting manager is the only approver of the department');
select pg_temp.act(17);
select set_config('t.m3', pg_temp.mk(pg_temp.lt('personal'), 'full_day', pg_temp.xw(43), pg_temp.xw(43))::text, true);
select is(pg_temp.evs(current_setting('t.m3')), 'created,dept_skipped', 'the acting manager alone files their own leave: the department step is skipped');
select is((select e.reason from jsonb_to_recordset(public.app_hrlv_get_detail(current_setting('t.m3')::uuid)->'events') as e(action text, reason text) where e.action = 'dept_skipped'), 'ผู้ลาเป็นผู้จัดการแผนกเอง ข้ามขั้นผู้จัดการแผนก', 'with the reason');
reset role;
update public.employees set is_active = true where employee_no = 'LV-MGR';
set local role authenticated;

-- 24.5 แยกหน้าที่: HR แก้ข้อมูล/ปรับสิทธิ์ของตัวเองได้เมื่อไม่มี HR คนอื่นที่ใช้งานอยู่
reset role;
update public.employees set is_active = false where employee_no = 'LV-HR2';
set local role authenticated;
select pg_temp.act(4);
select lives_ok($$ select public.app_hrlv_set_profile(pg_temp.eid('LV-HR1'), 'monthly', date '2020-01-01', null) $$, 'the only working HR may set their own profile');
select lives_ok($$ select public.app_hrlv_set_quota_override(pg_temp.eid('LV-HR1'), 2031, pg_temp.lt('annual'), 6, 'ปรับของตัวเองเมื่อไม่มี HR คนอื่น') $$, 'and their own quota');
reset role;
update public.employees set is_active = true where employee_no = 'LV-HR2';

select * from finish();
rollback;
