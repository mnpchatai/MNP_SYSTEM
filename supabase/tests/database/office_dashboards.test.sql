-- ทดสอบ 20270204010000_office_dashboards_repair_cost.sql — แดชบอร์ดสรุปของใบสั่งงาน IT (itwo) / ใบแจ้งซ่อม (itrp) + ช่องค่าใช้จ่ายของใบแจ้งซ่อม
--   1) โครงสร้าง: ฟังก์ชันใหม่ secdef + search_path ว่าง · anon เรียกไม่ได้ · helper private ผู้ใช้เรียกไม่ได้ · signature เดียว (complete / history_add / history_update ไม่มี overload)
--      คอลัมน์ใหม่ service_cost / cost · my_role มี can_view_dashboard
--   2) สิทธิ์: ทีม IT (admin / approver / viewer) + ผู้จัดการทั่วไปดูได้ · admin ทั่วไป พนักงาน ผู้จัดการแผนก ถูกปฏิเสธ · anon เรียกไม่ได้
--   3) ตรวจช่วงวันที่/หน่วยเวลา (ข้อความไทย) · bucket ทุกแบบ (day/week/month/quarter/year) · ขอบวันที่เวลาไทย (23:30 กับ 00:30)
--   4) ใบสั่งงาน: ยอดตามสถานะ แยกประเภท/แผนก ชุดเวลา เวลาทำงานสุทธิ (รวมรอบแก้ไข หักถาม-ตอบ) ตรงเวลา/เกินกำหนด จำนวนรอบแก้ไข/ถาม-ตอบ
--   5) ใบแจ้งซ่อม: ส่งงานพร้อมค่าบริการ (ตรวจค่า, เรียกแบบเดิมไม่ส่งค่าได้), ต้นทุน = อะไหล่ + ค่าบริการ + ประวัติ, ไม่นับซ้ำใบกับประวัติ,
--      ประวัติยกเลิกไม่นับ, ประวัติไม่มีวันที่ไม่ตกช่วงใด, กรองอุปกรณ์ (งานหลายเครื่องแบ่งต้นทุนเท่ากัน), top_devices, ข้อมูลเครื่องจาก itas ไม่มี secrets
--   6) ช่องค่าใช้จ่ายของประวัติ: เพิ่ม/แก้/ล้าง (แก้โดยไม่ส่ง cost ไม่ล้างค่าเดิม) เก็บรอยแก้ลง revisions · บันทึกการซ่อมแก้ย้อนหลังไม่ได้
--   7) โหมดทดสอบ: แดชบอร์ดเห็นเฉพาะข้อมูลทดสอบ
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (DB-*) ในแผนกทดสอบ ZDA (มีผู้จัดการ) / ZDB (ไม่มีผู้จัดการ → ผู้อนุมัติขั้น IT กดครั้งเดียวนับสองขั้น) ที่สร้างในไฟล์นี้
-- เวลาของใบถูกย้อนด้วยฟังก์ชันชั่วคราวที่ปิด trigger ผู้ใช้ของตารางเฉพาะระหว่างแก้ (ธุรกรรมทดสอบเท่านั้น) · วันที่ใช้ มี.ค. 2026 (02/03 = จันทร์)
begin;

create extension if not exists pgtap with schema extensions;
select plan(299);

-- ตัวช่วย (ชั่วคราว) ---------------------------------------------------------
create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"5d500000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
create function pg_temp.ts(p_text text) returns timestamptz language sql as $$ select (p_text || '+07')::timestamptz $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Bangkok')::date $$;
-- ย้อนเวลา event ล่าสุดของ action นั้นในใบ (p_mod = itwo | itrp)
create function pg_temp.at(p_mod text, p_id uuid, p_action text, p_ts timestamptz) returns void language plpgsql security definer as $$
declare
  v_fk text := case when p_mod = 'itwo' then 'work_order_id' else 'request_id' end;
begin
  execute format('alter table public.%I_events disable trigger user', p_mod);
  execute format('update public.%1$I_events set created_at = $1 where id = (select max(id) from public.%1$I_events where %2$I = $2 and action = $3)', p_mod, v_fk)
    using p_ts, p_id, p_action;
  execute format('alter table public.%I_events enable trigger user', p_mod);
end $$;
-- ย้อนวันเกิดของใบ (created_at ของใบ + event created) และวันที่ต้องการงาน (ใบสั่งงาน)
create function pg_temp.born(p_mod text, p_id uuid, p_ts timestamptz, p_needed date default null) returns void language plpgsql security definer as $$
begin
  if p_mod = 'itwo' then
    execute 'alter table public.itwo_work_orders disable trigger user';
    update public.itwo_work_orders set created_at = p_ts, needed_date = coalesce(p_needed, needed_date) where id = p_id;
    execute 'alter table public.itwo_work_orders enable trigger user';
  else
    execute 'alter table public.itrp_requests disable trigger user';
    update public.itrp_requests set created_at = p_ts where id = p_id;
    execute 'alter table public.itrp_requests enable trigger user';
  end if;
  perform pg_temp.at(p_mod, p_id, 'created', p_ts);
end $$;
create function pg_temp.dash_w(p_from date, p_to date, p_bucket text) returns jsonb language sql as $$ select public.app_itwo_dashboard(p_from, p_to, p_bucket) $$;
create function pg_temp.dash_r(p_from date, p_to date, p_bucket text, p_code text default null) returns jsonb language sql as $$ select public.app_itrp_dashboard(p_from, p_to, p_bucket, p_code) $$;
create function pg_temp.hist_id(p_code text, p_doc text) returns bigint language sql as $$
  select id from public.itrp_history_entries where device_code = p_code and doc_no = p_doc and not is_test $$;

reset role;
select set_config('request.jwt.claims', '', true);

-- 1. โครงสร้าง ----------------------------------------------------------
select ok(array['app_itwo_dashboard', 'app_itrp_dashboard'] <@ (select array_agg(p.proname::text) from pg_proc p where p.pronamespace = 'public'::regnamespace), 'both dashboard RPCs exist');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itwo_dashboard', 'app_itrp_dashboard')), 2, 'each dashboard RPC has exactly one signature');
select ok((select bool_and(p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itwo_dashboard', 'app_itrp_dashboard')), 'the dashboards are STABLE SECURITY DEFINER with an empty search_path, callable by authenticated and not by anon');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itrp_complete', 'app_itrp_history_add', 'app_itrp_history_update', 'app_itwo_my_role', 'app_itrp_my_role', 'app_itrp_history_get', 'app_itrp_device_history')),
  'the replaced RPCs keep SECURITY DEFINER + empty search_path + ACL (authenticated yes, anon no)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_complete'), 1, 'app_itrp_complete has exactly one signature (no ambiguous overload)');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_history_add'), 1, 'app_itrp_history_add has exactly one signature');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_history_update'), 1, 'app_itrp_history_update has exactly one signature');
select ok(to_regprocedure('public.app_itrp_complete(uuid, text, text, text, text, text, text, text, jsonb, jsonb, numeric)') is not null
  and (select p.pronargdefaults::int from pg_proc p where p.oid = 'public.app_itrp_complete(uuid, text, text, text, text, text, text, text, jsonb, jsonb, numeric)'::regprocedure) = 3, 'app_itrp_complete gained p_service_cost as the 11th argument (3 defaults: parts, devices, service cost)');
select ok(to_regprocedure('public.app_itrp_history_add(text, text, date, text, text, date, text, text, numeric)') is not null, 'app_itrp_history_add gained p_cost');
select ok(to_regprocedure('public.app_itrp_history_update(bigint, text, text, date, text, text, date, text, text, numeric, boolean)') is not null, 'app_itrp_history_update gained p_cost and p_clear_cost');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('office_is_dashboard_viewer', 'office_dashboard_check_range', 'office_dashboard_buckets', 'itrp_money_error', 'itrp_request_cost', 'itrp_dash_repairs', 'itrp_dash_costs')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'the new private helpers cannot be called by anon or authenticated');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('office_is_dashboard_viewer', 'office_dashboard_check_range', 'office_dashboard_buckets', 'itrp_money_error', 'itrp_request_cost', 'itrp_dash_repairs', 'itrp_dash_costs')), 7, 'the seven new helpers exist');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%dashboard%'), 'the dashboards have the lab-only guard (not in the unguarded list)');
select ok((select c.data_type = 'numeric' and c.numeric_precision = 12 and c.numeric_scale = 2 and c.is_nullable = 'YES' from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'itrp_repair_reports' and c.column_name = 'service_cost'), 'itrp_repair_reports.service_cost is nullable numeric(12,2)');
select ok((select c.data_type = 'numeric' and c.numeric_precision = 12 and c.numeric_scale = 2 and c.is_nullable = 'YES' from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'itrp_history_entries' and c.column_name = 'cost'), 'itrp_history_entries.cost is nullable numeric(12,2)');
select ok(not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name in ('itrp_repair_reports', 'itrp_history_entries') and g.grantee in ('anon', 'authenticated', 'service_role')), 'the two tables still have no direct grants (RPC only)');
select lives_ok($$ select private.office_dashboard_check_range(date '2026-03-01', date '2026-03-31', 'month') $$, 'check_range accepts a valid range');

-- 2. ข้อมูลทดสอบ (ผู้ใช้จริง ไม่ใช่ persona) ------------------------------
-- ให้ตัวทดสอบ (role authenticated) อ่านตารางเหล่านี้ตรงๆ เพื่อตรวจค่า — เฉพาะในธุรกรรมทดสอบนี้ (rollback ทิ้ง) · หลังตรวจโครงสร้าง "ไม่มี grant ตรง" ด้านบนแล้ว
grant select on public.itrp_requests, public.itrp_repair_reports, public.itrp_history_entries, public.itrp_history_entry_revisions to authenticated;
create policy dash_test_read on public.itrp_requests for select to authenticated using (true);
create policy dash_test_read on public.itrp_repair_reports for select to authenticated using (true);
create policy dash_test_read on public.itrp_history_entries for select to authenticated using (true);
create policy dash_test_read on public.itrp_history_entry_revisions for select to authenticated using (true);
insert into public.departments (code, name_th, name_en) values ('ZDA', 'แผนกทดสอบ D (มีผู้จัดการ)', 'ZD A'), ('ZDB', 'แผนกทดสอบ D (ไม่มีผู้จัดการ)', 'ZD B');
insert into auth.users (id, email, raw_user_meta_data)
select ('5d500000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'db-u' || n || '@test.local', '{}'::jsonb from generate_series(1, 8) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@db.test', d.id, r.id, ('5d500000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, true
from (values
  (1, 'DB-REQ', 'ZDA', 'staff'),
  (2, 'DB-MGR', 'ZDA', 'department_manager'),
  (3, 'DB-ADM', 'MGT', 'staff'),
  (4, 'DB-APPR', 'MGT', 'staff'),
  (5, 'DB-VIEW', 'MGT', 'staff'),
  (6, 'DB-GM', 'MGT', 'general_manager'),
  (7, 'DB-SYS', 'MGT', 'admin'),
  (8, 'DB-REQ2', 'ZDB', 'staff')
) as v(n, no, dep, role)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- ADM = ผู้ดูแลงาน IT · APPR = ผู้อนุมัติขั้น IT · VIEW = หัวหน้า IT (ดูอย่างเดียว) · GM = ผู้จัดการทั่วไป (ไม่อยู่ใน itwo_staff) · SYS = admin ทั่วไป (ไม่อยู่ใน itwo_staff ไม่ใช่ผู้จัดการทั่วไป)
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver, is_it_viewer)
select e.id, v.adm, v.appr, v.vw from (values ('DB-ADM', true, false, false), ('DB-APPR', false, true, false), ('DB-VIEW', false, false, true)) v(no, adm, appr, vw)
join public.employees e on e.employee_no = v.no;
-- persona โหมดทดสอบ: ผู้แจ้งแผนก ZDA (SBX-IT-ADMIN ที่มีอยู่แล้วเป็นผู้ดูแลงาน IT)
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, is_active, is_test) values
  ('SBX-D-STAFF', 'ทดสอบ', 'ผู้แจ้ง ZDA', 'sbx-d-staff@sandbox.local', (select id from public.departments where code = 'ZDA'), (select id from public.roles where code = 'staff'), false, true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.e_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no like 'DB-%';
select is((select count(*)::int from public.itwo_work_orders) + (select count(*)::int from public.itrp_requests) + (select count(*)::int from public.itrp_history_entries), 0, 'no orders, requests or history exist before the tests (clean database)');

-- 3. ใบสั่งงาน IT (real) ---------------------------------------------------
set local role authenticated;
-- w1 (ZDA, design): ส่งงาน → ขอแก้ไข → ถามระหว่างทำ → ตอบ → ส่งงานอีกรอบ → รับงาน · งาน 60 + (20 + 20) = 100 นาที · ตรงเวลา
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.w1', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบ w1', pg_temp.today() + 3, false)), true);
select pg_temp.born('itwo', current_setting('t.w1')::uuid, pg_temp.ts('2026-03-02 08:30'), date '2026-03-05');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select public.app_itwo_approve(current_setting('t.w1')::uuid);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'dept_approved', pg_temp.ts('2026-03-02 08:40'));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itwo_approve(current_setting('t.w1')::uuid);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'it_mgr_approved', pg_temp.ts('2026-03-02 08:50'));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itwo_start(current_setting('t.w1')::uuid);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'started', pg_temp.ts('2026-03-02 10:00'));
select public.app_itwo_complete(current_setting('t.w1')::uuid);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'completed', pg_temp.ts('2026-03-02 11:00'));
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select * from public.app_itwo_request_rework(current_setting('t.w1')::uuid, 'ต้องแก้ไข', pg_temp.today() + 5);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'rework_requested', pg_temp.ts('2026-03-03 09:00'));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itwo_request_info(current_setting('t.w1')::uuid, 'ขอข้อมูลเพิ่ม');
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'info_requested', pg_temp.ts('2026-03-03 09:20'));
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select public.app_itwo_provide_info(current_setting('t.w1')::uuid, 'นี่คือข้อมูล');
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'info_provided', pg_temp.ts('2026-03-03 09:40'));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itwo_complete(current_setting('t.w1')::uuid);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'completed', pg_temp.ts('2026-03-03 10:00'));
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select public.app_itwo_receive(current_setting('t.w1')::uuid);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'received', pg_temp.ts('2026-03-04 09:00'));
-- w2 (ZDA, design): ส่งงานแล้วรอยืนยัน · พฤหัส 09:00 → ศุกร์ 12:00 = 420 + 240 = 660 นาที · ส่งงานหลังวันที่ต้องการ (เกินกำหนด)
select set_config('t.w2', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบ w2', pg_temp.today() + 3, false)), true);
select pg_temp.born('itwo', current_setting('t.w2')::uuid, pg_temp.ts('2026-03-04 09:00'), date '2026-03-05');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select public.app_itwo_approve(current_setting('t.w2')::uuid);
select pg_temp.at('itwo', current_setting('t.w2')::uuid, 'dept_approved', pg_temp.ts('2026-03-04 09:10'));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itwo_approve(current_setting('t.w2')::uuid);
select pg_temp.at('itwo', current_setting('t.w2')::uuid, 'it_mgr_approved', pg_temp.ts('2026-03-04 09:20'));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itwo_start(current_setting('t.w2')::uuid);
select pg_temp.at('itwo', current_setting('t.w2')::uuid, 'started', pg_temp.ts('2026-03-05 09:00'));
select public.app_itwo_complete(current_setting('t.w2')::uuid);
select pg_temp.at('itwo', current_setting('t.w2')::uuid, 'completed', pg_temp.ts('2026-03-06 12:00'));
-- w3 (ZDB ไม่มีผู้จัดการ, misc, ด่วน): ผู้อนุมัติขั้น IT กดครั้งเดียวนับสองขั้น → approved
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select set_config('t.w3', (select id::text from public.app_itwo_create('misc', null, 'no', null, 'ใบ w3', pg_temp.today() + 3, true, 'งานเบ็ดเตล็ด')), true);
select pg_temp.born('itwo', current_setting('t.w3')::uuid, pg_temp.ts('2026-03-10 10:00'));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itwo_approve(current_setting('t.w3')::uuid);
-- w4 (ZDA): รออนุมัติแผนก
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.w4', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบ w4', pg_temp.today() + 3, false)), true);
select pg_temp.born('itwo', current_setting('t.w4')::uuid, pg_temp.ts('2026-03-12 09:00'));
-- w5 (ZDB): สร้างเดือน ก.พ. · เริ่ม/ส่งงาน/รับงานในเดือน มี.ค. · 90 นาที · ตรงเวลา (ส่งงานวันที่ต้องการพอดี)
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select set_config('t.w5', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบ w5', pg_temp.today() + 3, false)), true);
select pg_temp.born('itwo', current_setting('t.w5')::uuid, pg_temp.ts('2026-02-27 09:00'), date '2026-03-02');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itwo_approve(current_setting('t.w5')::uuid);
select pg_temp.at('itwo', current_setting('t.w5')::uuid, 'dept_approved', pg_temp.ts('2026-02-27 09:10'));
select pg_temp.at('itwo', current_setting('t.w5')::uuid, 'it_mgr_approved', pg_temp.ts('2026-02-27 09:10'));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itwo_start(current_setting('t.w5')::uuid);
select pg_temp.at('itwo', current_setting('t.w5')::uuid, 'started', pg_temp.ts('2026-03-02 14:00'));
select public.app_itwo_complete(current_setting('t.w5')::uuid);
select pg_temp.at('itwo', current_setting('t.w5')::uuid, 'completed', pg_temp.ts('2026-03-02 15:30'));
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select public.app_itwo_receive(current_setting('t.w5')::uuid);
select pg_temp.at('itwo', current_setting('t.w5')::uuid, 'received', pg_temp.ts('2026-03-03 10:00'));
-- w6 (ZDA): ผู้จัดการไม่อนุมัติ
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.w6', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบ w6', pg_temp.today() + 3, false)), true);
select pg_temp.born('itwo', current_setting('t.w6')::uuid, pg_temp.ts('2026-03-15 09:00'));
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select public.app_itwo_reject(current_setting('t.w6')::uuid, 'ไม่จำเป็น');
-- w7 (ZDA): ยกเลิก · สร้างหลังเที่ยงคืนของวันที่ 1 เม.ย. (เวลาไทย = 31 มี.ค. ตาม UTC) → ต้องไม่ตกเดือน มี.ค.
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.w7', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบ w7', pg_temp.today() + 3, false)), true);
select public.app_itwo_cancel(current_setting('t.w7')::uuid, 'ยกเลิก');
select pg_temp.born('itwo', current_setting('t.w7')::uuid, pg_temp.ts('2026-04-01 00:30'));
-- w8 (ZDA): สร้างเวลา 23:30 ของวันที่ 31 มี.ค. (เวลาไทย) → ต้องตกเดือน มี.ค. (ตาม UTC เป็นวันเดียวกันแต่ 16:30)
select set_config('t.w8', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบ w8', pg_temp.today() + 3, false)), true);
select pg_temp.born('itwo', current_setting('t.w8')::uuid, pg_temp.ts('2026-03-31 23:30'));

-- 4. สิทธิ์ ---------------------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month') $$, 'the IT admin can read the itwo dashboard');
select lives_ok($$ select pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month') $$, 'the IT admin can read the itrp dashboard');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month') $$, 'the IT approver can read the itwo dashboard');
select lives_ok($$ select pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month') $$, 'the IT approver can read the itrp dashboard');
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select lives_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month') $$, 'the IT head (view only) can read the itwo dashboard');
select lives_ok($$ select pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month') $$, 'the IT head (view only) can read the itrp dashboard');
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select lives_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month') $$, 'the general manager can read the itwo dashboard');
select lives_ok($$ select pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month') $$, 'the general manager can read the itrp dashboard');
select is((public.app_itwo_my_role()->>'can_view_dashboard')::boolean, true, 'itwo my_role: the general manager can_view_dashboard');
select is((public.app_itrp_my_role()->>'can_view_dashboard')::boolean, true, 'itrp my_role: the general manager can_view_dashboard');
select is((public.app_itwo_my_role()->>'can_view_all')::boolean, false, 'but the general manager still cannot view all orders (existing keys unchanged)');
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select throws_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month') $$, '42501', 'เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้', 'a plain system admin is refused (itwo)');
select throws_ok($$ select pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month') $$, '42501', 'เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้', 'a plain system admin is refused (itrp)');
select is((public.app_itwo_my_role()->>'can_view_dashboard')::boolean, false, 'itwo my_role: a plain system admin has can_view_dashboard = false');
select is((public.app_itwo_my_role()->>'can_view_all')::boolean, true, 'while a system admin can still view all orders (the two rights are separate)');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select throws_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month') $$, '42501', 'เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้', 'a requester is refused (itwo)');
select is((public.app_itrp_my_role()->>'can_view_dashboard')::boolean, false, 'itrp my_role: a requester has can_view_dashboard = false');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select throws_ok($$ select pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month') $$, '42501', 'เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้', 'a department manager is refused (itrp)');
select is((public.app_itwo_my_role()->>'can_view_dashboard')::boolean, false, 'itwo my_role: a department manager has can_view_dashboard = false');
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.app_itwo_dashboard(date '2026-03-01', date '2026-03-31', 'month') $$, '42501', 'permission denied for function app_itwo_dashboard', 'anon cannot call the itwo dashboard');
select throws_ok($$ select public.app_itrp_dashboard(date '2026-03-01', date '2026-03-31', 'month') $$, '42501', 'permission denied for function app_itrp_dashboard', 'anon cannot call the itrp dashboard');
reset role;

-- 5. ตรวจช่วงวันที่/หน่วยเวลา --------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select throws_ok($$ select pg_temp.dash_w(null, date '2026-03-31', 'month') $$, '23514', 'กรุณาระบุช่วงวันที่ (วันเริ่มและวันสิ้นสุด)', 'a missing from date is refused');
select throws_ok($$ select pg_temp.dash_w(date '2026-03-01', null, 'month') $$, '23514', 'กรุณาระบุช่วงวันที่ (วันเริ่มและวันสิ้นสุด)', 'a missing to date is refused');
select throws_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'hour') $$, '23514', 'หน่วยเวลาไม่ถูกต้อง (ใช้ได้เฉพาะ วัน สัปดาห์ เดือน ไตรมาส ปี)', 'an unknown bucket is refused');
select throws_ok($$ select pg_temp.dash_w(date '2026-03-01', date '2026-03-31', null) $$, '23514', 'หน่วยเวลาไม่ถูกต้อง (ใช้ได้เฉพาะ วัน สัปดาห์ เดือน ไตรมาส ปี)', 'a null bucket is refused');
select throws_ok($$ select pg_temp.dash_w(date '2026-03-31', date '2026-03-01', 'day') $$, '23514', 'วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด', 'from after to is refused');
select throws_ok($$ select pg_temp.dash_w(date '2010-01-01', date '2026-03-01', 'year') $$, '23514', 'ช่วงวันที่ยาวเกินไป (ดูได้ไม่เกิน 15 ปีต่อครั้ง)', 'a range longer than 15 years is refused');
select lives_ok($$ select pg_temp.dash_w(date '2011-03-02', date '2026-03-01', 'year') $$, 'a range of exactly 5,480 days is accepted');
select throws_ok($$ select pg_temp.dash_w(date '1980-01-01', date '1985-01-01', 'year') $$, '23514', 'ช่วงวันที่ไม่ถูกต้อง', 'a range before 1990 is refused');
select throws_ok($$ select pg_temp.dash_w(date '2026-01-01', date '2027-02-05', 'day') $$, '23514', 'ช่วงวันที่ยาวเกินไปสำหรับการแสดงรายวัน (ไม่เกิน 400 วัน) กรุณาเลือกหน่วยสัปดาห์หรือเดือน', 'day buckets over 400 days are refused');
select lives_ok($$ select pg_temp.dash_w(date '2026-01-01', date '2027-02-04', 'day') $$, 'exactly 400 days by day is accepted');
select throws_ok($$ select pg_temp.dash_r(date '2026-03-31', date '2026-03-01', 'day') $$, '23514', 'วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด', 'the itrp dashboard uses the same range check');
select throws_ok($$ select pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'bad' || chr(9) || 'code') $$, '23514', 'รหัสเครื่องมีอักขระที่ใช้ไม่ได้', 'a control character in the device code is refused');

-- 6. ใบสั่งงาน: ยอดรวม (เดือน มี.ค. 2026) --------------------------------------
-- ใบที่สร้างใน มี.ค.: w1 w2 w3 w4 w6 w8 = 6 · (w5 สร้าง ก.พ. · w7 สร้าง 1 เม.ย. 00:30 เวลาไทย)
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->>'created', '6', 'itwo: six orders were created in March (Thai-time borders: 31 Mar 23:30 in, 1 Apr 00:30 out)');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->'by_status', '{"approved": 1, "received": 1, "rejected": 1, "cancelled": 0, "it_closed": 1, "need_info": 0, "in_progress": 0, "pending_dept": 2, "pending_it_mgr": 0}'::jsonb, 'itwo: status of the orders created in March (received w1, handed-in w2, approved w3, waiting dept w4 + w8, rejected w6)');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->>'urgent', '1', 'itwo: one urgent order');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->>'waiting_approval', '2', 'itwo: two orders wait for approval');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->>'open', '4', 'itwo: four orders are still open (w2, w3, w4, w8)');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->>'delivered_in_range', '3', 'itwo: three orders were handed in during March (w1, w2, and w5 which was created in February)');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->>'received_in_range', '2', 'itwo: two orders were confirmed received in March (w1, w5)');
select is(pg_temp.dash_w(date '2026-04-01', date '2026-04-30', 'month')->'totals'->>'created', '1', 'itwo: April has the cancelled order created at 00:30 on 1 April');
select is(pg_temp.dash_w(date '2026-04-01', date '2026-04-30', 'month')->'totals'->'by_status'->>'cancelled', '1', 'and it is cancelled');
select is(pg_temp.dash_w(date '2026-02-01', date '2026-02-28', 'month')->'totals'->>'created', '1', 'itwo: February has w5');
select is(pg_temp.dash_w(date '2026-02-01', date '2026-02-28', 'month')->'totals'->>'delivered_in_range', '0', 'itwo: nothing was handed in during February');

-- แยกประเภท / แผนก
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'by_type', '[{"key": "design", "count": 5, "finished": 1}, {"key": "system_access", "count": 0, "finished": 0}, {"key": "misc", "count": 1, "finished": 0}]'::jsonb, 'itwo: by type lists all three types in a fixed order, including empty ones');
select is(jsonb_array_length(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'by_department'), 2, 'itwo: two departments in March');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'by_department'->0->>'code', 'ZDA', 'itwo: the department with more orders comes first');
select is(((pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'by_department'->0) - 'department_id' - 'name_th'), '{"code": "ZDA", "count": 5, "finished": 1}'::jsonb, 'itwo: ZDA has five orders and one finished');
select is(((pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'by_department'->1) - 'department_id' - 'name_th'), '{"code": "ZDB", "count": 1, "finished": 0}'::jsonb, 'itwo: ZDB has one order');

-- ผลงาน
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'performance', '{"late": 1, "extended": 0, "on_time": 2, "delivered": 3, "avg_work_minutes": 283, "with_work_minutes": 3, "median_work_minutes": 100}'::jsonb,
  'itwo: performance = 3 delivered; work minutes 100 (60 + the rework round 20 + 20 with the question deducted), 660, 90 → avg 283, median 100; on time 2 (w1, w5), late 1 (w2)');
select is(pg_temp.dash_w(date '2026-03-03', date '2026-03-03', 'day')->'performance'->>'delivered', '0', 'itwo: a second hand-in of w1 on 3 March is not a new delivery (only the first hand-in counts)');
select is(pg_temp.dash_w(date '2026-03-02', date '2026-03-02', 'day')->'performance'->>'delivered', '2', 'itwo: on 2 March the first hand-ins of w1 and w5');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'rework', '{"orders": 1, "rounds": 1}'::jsonb, 'itwo: one rework round on one order');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'questions', '{"asked": 1, "orders": 1, "answered": 1}'::jsonb, 'itwo: one question and one answer');
select is(pg_temp.dash_w(date '2026-03-04', date '2026-03-31', 'month')->'rework', '{"orders": 0, "rounds": 0}'::jsonb, 'itwo: the rework on 3 March is outside a range that starts on 4 March');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-01', 'day')->'performance', '{"late": 0, "extended": 0, "on_time": 0, "delivered": 0, "avg_work_minutes": null, "with_work_minutes": 0, "median_work_minutes": null}'::jsonb, 'itwo: an empty range gives zeros and null averages');

-- ชุดเวลา
select is(jsonb_array_length(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'series'), 1, 'itwo: month bucket gives one point for March');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'series'->0, '{"bucket_end": "2026-03-31", "created": 6, "received": 2, "delivered": 3, "bucket_start": "2026-03-01"}'::jsonb, 'itwo: the March point: created 6, delivered 3, received 2');
select is(jsonb_array_length(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'week')->'series'), 6, 'itwo: week buckets start on Monday (23 Feb is the first, 30 Mar the last) = 6 points');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'week')->'series'->0->>'bucket_start', '2026-02-23', 'itwo: the first week starts on Monday 23 Feb');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'week')->'series'->1, '{"bucket_end": "2026-03-08", "created": 2, "received": 2, "delivered": 3, "bucket_start": "2026-03-02"}'::jsonb, 'itwo: week of 2 March: created w1 + w2, delivered 3, received 2');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'week')->'series'->2->>'created', '3', 'itwo: week of 9 March: created w3, w4 and w6 (w6 on Sunday 15 March)');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'week')->'series'->5->>'created', '1', 'itwo: the last week (30 March) holds w8 created 31 March 23:30');
select is((select sum((p->>'created')::int) from jsonb_array_elements(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'week')->'series') p)::int, 6, 'itwo: the weekly created counts add up to the total');
select is(jsonb_array_length(pg_temp.dash_w(date '2026-03-01', date '2026-03-07', 'day')->'series'), 7, 'itwo: day buckets give one point per day (7)');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-07', 'day')->'series'->1, '{"bucket_end": "2026-03-02", "created": 1, "received": 0, "delivered": 2, "bucket_start": "2026-03-02"}'::jsonb, 'itwo: Monday 2 March: created w1, delivered w1 and w5');
select is(jsonb_array_length(pg_temp.dash_w(date '2026-01-01', date '2026-12-31', 'quarter')->'series'), 4, 'itwo: quarter buckets over a year = 4 points');
select is(pg_temp.dash_w(date '2026-01-01', date '2026-12-31', 'quarter')->'series'->0, '{"bucket_end": "2026-03-31", "created": 7, "received": 2, "delivered": 3, "bucket_start": "2026-01-01"}'::jsonb, 'itwo: Q1 ends on 31 March (created 7 = w1..w6 + w8 + w5 of February)');
select is(pg_temp.dash_w(date '2026-01-01', date '2026-12-31', 'quarter')->'series'->1->>'bucket_start', '2026-04-01', 'itwo: Q2 starts on 1 April');
select is(pg_temp.dash_w(date '2026-01-01', date '2026-12-31', 'quarter')->'series'->1->>'created', '1', 'itwo: Q2 holds the order created at 00:30 on 1 April');
select is(jsonb_array_length(pg_temp.dash_w(date '2026-01-01', date '2026-12-31', 'year')->'series'), 1, 'itwo: year bucket = 1 point');
select is(pg_temp.dash_w(date '2026-01-01', date '2026-12-31', 'year')->'series'->0->>'created', '8', 'itwo: all eight orders were created in 2026');
select is(pg_temp.dash_w(date '2026-01-01', date '2026-12-31', 'year')->'series'->0->>'bucket_end', '2026-12-31', 'itwo: the year bucket ends on 31 December');
select is(pg_temp.dash_w(date '2026-03-10', date '2026-03-20', 'month')->'series'->0->>'bucket_start', '2026-03-01', 'itwo: a bucket at the edge of the range starts on its natural first day (not clipped)');
select is(pg_temp.dash_w(date '2026-03-10', date '2026-03-20', 'month')->'totals'->>'created', '3', 'itwo: only orders inside 10-20 March are counted (w3, w4, w6) even though the bucket is the whole month');

-- 7. ใบแจ้งซ่อม: ใบ + ส่งงานพร้อมค่าบริการ (ข้อมูลจริง) -----------------------------
-- R1 (ZDA, DASH-PC1): อะไหล่ 2 × 1,500 + สาย (ไม่มีราคา) + ค่าบริการ 500 = 3,500 · 360 นาที (จ. 13:00-17:00 + อ. 08:00-10:00)
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.r1', (select id::text from public.app_itrp_create('DASH-PC1', 'เครื่องทดสอบ 1', 'repair', null, 'computer', null, 'อาการ R1', false)), true);
select pg_temp.born('itrp', current_setting('t.r1')::uuid, pg_temp.ts('2026-03-02 09:00'));
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select public.app_itrp_approve(current_setting('t.r1')::uuid);
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'dept_approved', pg_temp.ts('2026-03-02 09:10'));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itrp_approve(current_setting('t.r1')::uuid);
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'it_mgr_approved', pg_temp.ts('2026-03-02 09:20'));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itrp_start(current_setting('t.r1')::uuid);
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'started', pg_temp.ts('2026-03-02 13:00'));
-- ค่าบริการผิดรูปแบบ: ใบต้องไม่เปลี่ยนสถานะ
select throws_ok($$ select public.app_itrp_complete(current_setting('t.r1')::uuid, 'x', 'usage', null, 'external_onsite', null, 'x', null, '[]'::jsonb, '[]'::jsonb, -1) $$, '23514', 'ค่าซ่อมภายนอก/ค่าบริการต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'a negative service cost is refused');
select throws_ok($$ select public.app_itrp_complete(current_setting('t.r1')::uuid, 'x', 'usage', null, 'external_onsite', null, 'x', null, '[]'::jsonb, '[]'::jsonb, 10.005) $$, '23514', 'ค่าซ่อมภายนอก/ค่าบริการต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'a service cost with three decimals is refused');
select throws_ok($$ select public.app_itrp_complete(current_setting('t.r1')::uuid, 'x', 'usage', null, 'external_onsite', null, 'x', null, '[]'::jsonb, '[]'::jsonb, 100000000) $$, '23514', 'ค่าซ่อมภายนอก/ค่าบริการต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'a service cost of 100,000,000 is refused');
select throws_ok($$ select public.app_itrp_complete(current_setting('t.r1')::uuid, 'x', 'usage', null, 'external_onsite', null, 'x', null, '[]'::jsonb, '[]'::jsonb, 'NaN'::numeric) $$, '23514', 'ค่าซ่อมภายนอก/ค่าบริการต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'NaN is refused as a service cost');
select is((select status from public.itrp_requests where id = current_setting('t.r1')::uuid), 'in_progress', 'a refused service cost leaves the request in progress (nothing was written)');
select is((select count(*)::int from public.itrp_repair_reports where request_id = current_setting('t.r1')::uuid), 0, 'and no report was stored');
select lives_ok($$ select public.app_itrp_complete(p_request_id => current_setting('t.r1')::uuid, p_cause => 'ใช้งานหนัก', p_cause_kind => 'usage', p_cause_kind_note => null, p_repair_method => 'external_onsite', p_repair_vendor => null, p_repair_action => 'เปลี่ยน SSD',
  p_pr_po_no => null, p_parts => '[{"item_name": "SSD", "quantity": 2, "price": 1500}, {"item_name": "สายแลน", "quantity": 1, "price": null}]'::jsonb,
  p_devices => '[{"device_code": "dash-pc1"}]'::jsonb, p_service_cost => 500) $$, 'IT delivers R1 with a service cost of 500');
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'completed', pg_temp.ts('2026-03-03 10:00'));
select is((select service_cost from public.itrp_repair_reports where request_id = current_setting('t.r1')::uuid), 500.00::numeric, 'the service cost is stored on the report');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->>'service_cost', '500.00', 'get_detail: repair_report.service_cost');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->>'parts_cost', '3000.00', 'get_detail: parts_cost = 2 × 1,500 (a part without a price counts as 0)');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->>'total_cost', '3500.00', 'get_detail: total_cost = parts + service');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_reports'->0->>'total_cost', '3500.00', 'the report history (repair_reports[]) carries the cost keys too');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select public.app_itrp_receive(current_setting('t.r1')::uuid);
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'received', pg_temp.ts('2026-03-04 09:00'));
-- R2 (ZDB ไม่มีผู้จัดการ, DASH-PC1): เรียกแบบเดิมไม่ส่งค่าบริการ (หน้าเว็บรุ่นเก่า) · อะไหล่ 1,200.50 · 60 นาที
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select set_config('t.r2', (select id::text from public.app_itrp_create('DASH-PC1', 'เครื่องทดสอบ 1', 'replace_part', null, 'computer', null, 'อาการ R2', false)), true);
select pg_temp.born('itrp', current_setting('t.r2')::uuid, pg_temp.ts('2026-03-10 09:00'));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itrp_approve(current_setting('t.r2')::uuid);
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itrp_start(current_setting('t.r2')::uuid);
select pg_temp.at('itrp', current_setting('t.r2')::uuid, 'started', pg_temp.ts('2026-03-11 09:00'));
select lives_ok($$ select public.app_itrp_complete(current_setting('t.r2')::uuid, 'หมดอายุ', 'part_expired', null, 'internal', null, 'เปลี่ยนแรม', null, '[{"item_name": "RAM", "quantity": 1, "price": 1200.50}]'::jsonb, '[{"device_code": "DASH-PC1"}]'::jsonb) $$, 'the old 10-argument call (no service cost) still works');
select pg_temp.at('itrp', current_setting('t.r2')::uuid, 'completed', pg_temp.ts('2026-03-11 10:00'));
select is((select service_cost from public.itrp_repair_reports where request_id = current_setting('t.r2')::uuid), null::numeric, 'no service cost sent = stored as null');
select is(public.app_itrp_get_detail(current_setting('t.r2')::uuid)->'repair_report'->>'total_cost', '1200.50', 'total_cost = parts only when there is no service cost');
select is(public.app_itrp_get_detail(current_setting('t.r2')::uuid)->'repair_report'->'service_cost', 'null'::jsonb, 'service_cost is JSON null in get_detail');
-- R3 (ZDA): ซ่อมสองเครื่อง (DASH-PRT2 + DASH-PC3) อะไหล่ 900 + ค่าบริการ 100 = 1,000 · ส่งซ่อมนอก · 60 นาที
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.r3', (select id::text from public.app_itrp_create('DASH-PRT2', 'เครื่องพิมพ์', 'repair', null, 'device', null, 'อาการ R3', false)), true);
select pg_temp.born('itrp', current_setting('t.r3')::uuid, pg_temp.ts('2026-03-12 09:00'));
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select public.app_itrp_approve(current_setting('t.r3')::uuid);
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select public.app_itrp_approve(current_setting('t.r3')::uuid);
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select public.app_itrp_start(current_setting('t.r3')::uuid);
select pg_temp.at('itrp', current_setting('t.r3')::uuid, 'started', pg_temp.ts('2026-03-13 13:00'));
select lives_ok($$ select public.app_itrp_complete(current_setting('t.r3')::uuid, 'อื่นๆ', 'other', 'สายไฟขาด', 'sent_out', 'ร้านซ่อม X', 'ส่งซ่อม', null, '[{"item_name": "หมึก", "quantity": 1, "price": 900}]'::jsonb, '[{"device_code": "DASH-PRT2"}, {"device_code": "dash-pc3"}]'::jsonb, 100.00) $$, 'IT delivers R3 with two devices and a service cost of 100');
select pg_temp.at('itrp', current_setting('t.r3')::uuid, 'completed', pg_temp.ts('2026-03-13 14:00'));
-- R4 (ZDA): รออนุมัติแผนก · R5 (ZDA): ยกเลิก สร้าง 23:30 ของ 31 มี.ค. · R6: สร้าง 00:30 ของ 1 เม.ย. (นอกเดือน)
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.r4', (select id::text from public.app_itrp_create('DASH-PC9', 'เครื่อง 9', 'inspect', null, 'device', null, 'อาการ R4', false)), true);
select pg_temp.born('itrp', current_setting('t.r4')::uuid, pg_temp.ts('2026-03-20 09:00'));
select set_config('t.r5', (select id::text from public.app_itrp_create('DASH-PC9', 'เครื่อง 9', 'repair', null, 'computer', null, 'อาการ R5', false)), true);
select public.app_itrp_cancel(current_setting('t.r5')::uuid, 'ยกเลิก');
select pg_temp.born('itrp', current_setting('t.r5')::uuid, pg_temp.ts('2026-03-31 23:30'));
select set_config('t.r6', (select id::text from public.app_itrp_create('DASH-PC9', 'เครื่อง 9', 'repair', null, 'computer', null, 'อาการ R6', true)), true);
select pg_temp.born('itrp', current_setting('t.r6')::uuid, pg_temp.ts('2026-04-01 00:30'));

-- ประวัติเดิม (ค่าใช้จ่ายของประวัติ) ---------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itrp_history_add('dash-pc1', 'H-1', date '2026-03-05', 'อาการ H1', 'แก้ H1', date '2026-03-06', null, null, 750.25) $$, 'H1: manual history with a cost of 750.25 (finished 6 March)');
select lives_ok($$ select public.app_itrp_history_add('DASH-OLD', 'H-2', date '2025-12-01', 'อาการ H2', 'แก้ H2', date '2025-12-02', null, null, 200) $$, 'H2: an older history entry (December 2025)');
select lives_ok($$ select public.app_itrp_history_add('DASH-PC1', 'H-3', date '2026-03-20', 'อาการ H3', null, null, null, null) $$, 'H3: history without a cost and without a finish date (counted by the reported date)');
select lives_ok($$ select public.app_itrp_history_add('DASH-PC1', 'H-5', date '2026-03-25', 'อาการ H5', null, null, null, null, 10000) $$, 'H5: a history entry that will be voided');
select lives_ok($$ select public.app_itrp_history_void(pg_temp.hist_id('DASH-PC1', 'H-5'), 'ลงผิด') $$, 'H5 is voided');
select throws_ok($$ select public.app_itrp_history_add('DASH-PC1', 'H-6', date '2026-03-25', 'x', null, null, null, null, -5) $$, '23514', 'ค่าใช้จ่ายต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'a negative history cost is refused');
select throws_ok($$ select public.app_itrp_history_add('DASH-PC1', 'H-6', date '2026-03-25', 'x', null, null, null, null, 1.234) $$, '23514', 'ค่าใช้จ่ายต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'a history cost with three decimals is refused');
select lives_ok($$ select public.app_itrp_history_add('DASH-PC1', 'H-7', date '2026-03-26', 'x', null, null, null, null, 0) $$, 'a history cost of 0 is accepted');
-- H4: นำเข้าแบบไม่มีวันที่ใดเลย (import) ต้องไม่ตกช่วงใด แต่นับเป็น "ไม่มีวันที่"
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.itrp_history_entries (is_test, source, doc_no, device_code, symptom, cost, created_by)
values (false, 'import', 'H-4', 'DASH-X', 'ไม่มีวันที่', 999, current_setting('test.e_db_adm')::uuid);
set local role authenticated;

-- 8. ใบแจ้งซ่อม: ยอดรวม (เดือน มี.ค. 2026) ---------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->>'created', '5', 'itrp: five requests were created in March (R1-R5; R6 was created at 00:30 on 1 April)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->'by_status', '{"approved": 0, "received": 1, "rejected": 0, "cancelled": 1, "it_closed": 2, "need_info": 0, "in_progress": 0, "pending_dept": 1, "pending_it_mgr": 0}'::jsonb, 'itrp: statuses (R1 received, R2 + R3 handed in, R4 waiting, R5 cancelled)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->>'waiting_approval', '1', 'itrp: one request waits for approval');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->>'open', '3', 'itrp: three requests are open (R2, R3, R4)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->'by_kind', '{"other": 0, "repair": 3, "install": 0, "inspect": 1, "replace_part": 1}'::jsonb, 'itrp: by request kind');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->'by_target', '{"other": 0, "device": 2, "computer": 3}'::jsonb, 'itrp: by repair target');
select is(pg_temp.dash_r(date '2026-04-01', date '2026-04-30', 'month')->'requests'->>'urgent', '1', 'itrp: the urgent request R6 belongs to April');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->'by_department'->0->>'code', 'ZDA', 'itrp: ZDA first (R1, R3, R4, R5)');
select is(((pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->'by_department'->0) - 'department_id' - 'name_th'), '{"code": "ZDA", "count": 4, "finished": 1}'::jsonb, 'itrp: ZDA has 4 requests and 1 finished');
select is(((pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'requests'->'by_department'->1) - 'department_id' - 'name_th'), '{"code": "ZDB", "count": 1, "finished": 0}'::jsonb, 'itrp: ZDB has 1 request (R2)');
-- ครั้งซ่อม: ใบ R1 R2 R3 (ส่งงาน 3, 11, 13 มี.ค.) + ประวัติ H1 (6 มี.ค.) H3 (20 มี.ค. ใช้วันที่แจ้ง) H7 (26 มี.ค.) = 6 · H2 (ธ.ค. 2025), H4 (ไม่มีวันที่), H5 (ยกเลิก) ไม่นับ
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'count', '6', 'itrp: six repairs in March = 3 requests + 3 history entries (voided, undated and December entries do not count)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'from_requests', '3', 'itrp: three repairs come from requests');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'from_history', '3', 'itrp: three repairs come from the old history (kept separate, never double counted)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->'by_cause_kind', '{"other": 1, "usage": 1, "part_expired": 1}'::jsonb, 'itrp: by cause (requests only)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->'by_repair_method', '{"internal": 1, "sent_out": 1, "external_onsite": 1}'::jsonb, 'itrp: by repair method (requests only)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'avg_work_minutes', '160', 'itrp: average work minutes (360 + 60 + 60) / 3 = 160');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'median_work_minutes', '60', 'itrp: median work minutes = 60');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'without_device', '0', 'itrp: every repair has a device');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'history_undated', '1', 'itrp: one history entry has no date at all (reported separately)');
select is(pg_temp.dash_r(date '2026-12-01', date '2026-12-31', 'month')->'repairs'->>'count', '0', 'itrp: December 2026 has no repairs');
select is(pg_temp.dash_r(date '2025-12-01', date '2025-12-31', 'month')->'repairs'->>'count', '1', 'itrp: December 2025 has the old history entry H2');
select is(pg_temp.dash_r(date '2025-12-01', date '2025-12-31', 'month')->'cost'->>'history', '200.00', 'itrp: and its cost of 200');
-- ต้นทุน: อะไหล่ 3,000 + 1,200.50 + 900 = 5,100.50 · ค่าบริการ 500 + 100 = 600 · ประวัติ 750.25 + 0 + 0 = 750.25
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'cost', '{"parts": 5100.50, "total": 6450.75, "history": 750.25, "service": 600.00, "avg_per_repair": 1075.13, "requests_total": 5700.50}'::jsonb,
  'itrp: cost = parts 5,100.50 + service 600 + history 750.25 = 6,450.75; per repair 6,450.75 / 6 = 1,075.13; requests-only total 5,700.50');
select is(pg_temp.dash_r(date '2026-03-04', date '2026-03-06', 'day')->'cost'->>'history', '750.25', 'itrp: the history cost is counted on its finish date (6 March)');
select is(pg_temp.dash_r(date '2026-03-04', date '2026-03-05', 'day')->'cost'->>'total', '0.00', 'itrp: no cost on 4-5 March');
select is(pg_temp.dash_r(date '2026-03-03', date '2026-03-03', 'day')->'cost'->>'total', '3500.00', 'itrp: R1 cost (3,000 + 500) lands on its hand-in date 3 March');
-- ชุดเวลา
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'series'->0, '{"repairs": 6, "bucket_end": "2026-03-31", "cost_parts": 5100.50, "cost_total": 6450.75, "bucket_start": "2026-03-01", "cost_history": 750.25, "cost_service": 600.00, "requests_created": 5, "repairs_from_history": 3, "repairs_from_requests": 3}'::jsonb, 'itrp: the March point');
select is(jsonb_array_length(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'week')->'series'), 6, 'itrp: six weekly points');
select is((select sum((p->>'cost_total')::numeric) from jsonb_array_elements(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'week')->'series') p), 6450.75, 'itrp: weekly costs add up to the total');
select is((select sum((p->>'repairs')::int) from jsonb_array_elements(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'day')->'series') p)::int, 6, 'itrp: daily repairs add up to the total (31 points)');
select is(jsonb_array_length(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'day')->'series'), 31, 'itrp: day buckets give 31 points for March');
select is(pg_temp.dash_r(date '2026-01-01', date '2026-12-31', 'quarter')->'series'->0->>'requests_created', '5', 'itrp: Q1 has five requests');
select is(pg_temp.dash_r(date '2026-01-01', date '2026-12-31', 'quarter')->'series'->1->>'requests_created', '1', 'itrp: Q2 has R6');
select is(pg_temp.dash_r(date '2026-01-01', date '2026-12-31', 'year')->'series'->0->>'repairs', '6', 'itrp: the year point has the six repairs');
-- top_devices: DASH-PC1 = R1 + R2 + H1 + H3 + H7 (5 ครั้ง, ต้นทุน 3,500 + 1,200.50 + 750.25) · DASH-PC3 / DASH-PRT2 = 1 ครั้ง ต้นทุน 500 (แบ่งครึ่งของงาน 1,000)
select is(jsonb_array_length(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'), 3, 'itrp: three devices were repaired');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'->0->>'device_code', 'DASH-PC1', 'itrp: the most repaired device comes first');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'->0->>'repairs', '5', 'itrp: DASH-PC1 was repaired 5 times (R1, R2, H1, H3, H7)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'->0->>'cost', '5450.75', 'itrp: DASH-PC1 cost 3,500 + 1,200.50 + 750.25');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'->1->>'device_code', 'DASH-PC3', 'itrp: a tie in repairs and cost is broken by the device code (DASH-PC3 before DASH-PRT2)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'->1->>'cost', '500.00', 'itrp: a two-device job (1,000) is split equally: 500 each');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'->2->>'device_code', 'DASH-PRT2', 'itrp: and the other half goes to DASH-PRT2');
select is((select sum((t->>'cost')::numeric) from jsonb_array_elements(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices') t), 6450.75, 'itrp: the device costs add up to the total (no double counting of the shared job)');

-- 9. กรองอุปกรณ์ -----------------------------------------------------------
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', ' dash-pc1 ')->'range'->>'device_code', 'DASH-PC1', 'itrp filter: the device code is trimmed and upper-cased');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'requests'->>'created', '2', 'itrp filter DASH-PC1: two requests (R1, R2)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'repairs'->>'count', '5', 'itrp filter DASH-PC1: five repairs (R1, R2, H1, H3, H7)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'repairs'->>'from_history', '3', 'itrp filter DASH-PC1: three from the history');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'cost'->>'total', '5450.75', 'itrp filter DASH-PC1: cost 5,450.75');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'lifetime', '{"cost": 5450.75, "repairs": 5, "last_done_on": "2026-03-26", "first_done_on": "2026-03-03"}'::jsonb, 'itrp filter DASH-PC1: the lifetime summary (not bound to the range)');
select is(pg_temp.dash_r(date '2026-04-01', date '2026-04-30', 'month', 'dash-pc1')->'lifetime'->>'repairs', '5', 'itrp filter: the lifetime summary is the same for a different range');
select is(pg_temp.dash_r(date '2026-04-01', date '2026-04-30', 'month', 'dash-pc1')->'repairs'->>'count', '0', 'itrp filter: April has no repairs of DASH-PC1');
select is(pg_temp.dash_r(date '2026-04-01', date '2026-04-30', 'month', 'dash-pc1')->'requests'->>'created', '0', 'itrp filter: R6 is for DASH-PC9, not DASH-PC1');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc3')->'repairs'->>'count', '1', 'itrp filter DASH-PC3: the shared job counts once');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc3')->'cost'->>'total', '500.00', 'itrp filter DASH-PC3: half of the 1,000 job');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc3')->'requests'->>'created', '1', 'itrp filter DASH-PC3: the request is found through the devices of its report (its own asset code is DASH-PRT2)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-prt2')->'cost'->>'total', '500.00', 'itrp filter DASH-PRT2: the other half');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc9')->'requests'->>'created', '2', 'itrp filter DASH-PC9: R4 and R5 (R6 is created in April)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc9')->'repairs'->>'count', '0', 'itrp filter DASH-PC9: requests without a hand-in are not repairs');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'no-such')->'repairs'->>'count', '0', 'itrp filter: an unknown device gives zeros');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'no-such')->'device'->'itas', 'null'::jsonb, 'itrp filter: an unknown device has no itas info');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'no-such')->'lifetime'->>'repairs', '0', 'itrp filter: an unknown device has zero lifetime repairs');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'device', 'null'::jsonb, 'itrp: no device key content without a filter');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'lifetime', 'null'::jsonb, 'itrp: no lifetime without a filter');
-- ข้อมูลเครื่องจากทะเบียน itas (ต้องไม่มี secrets / attrs)
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.itas_assets (is_test, type_code, device_code, name, model, vendor, purchase_date, price, status, note, attrs, created_by, updated_by)
values (false, (select code from public.itas_types where not is_test order by sort, code limit 1), 'DASH-PC1', 'คอมทดสอบ', 'รุ่น X', 'ร้าน Y', date '2024-05-01', 25000, 'in_use',
        'ลับมาก-ห้ามหลุด', '{"ip": "10.9.9.9"}'::jsonb, current_setting('test.e_db_adm')::uuid, current_setting('test.e_db_adm')::uuid);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'device'->'itas'->>'name', 'คอมทดสอบ', 'itrp: the device info comes from itas (the general manager can read it too)');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'device'->'itas'->>'purchase_date', '2024-05-01', 'itrp: purchase date');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'device'->'itas'->>'price', '25000.00', 'itrp: purchase price');
select ok(position('ลับมาก' in pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')::text) = 0 and position('10.9.9.9' in pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')::text) = 0
  and not (pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month', 'dash-pc1')->'device'->'itas') ?| array['secrets', 'attrs'], 'itrp: no secret or attribute value or key appears anywhere in the dashboard');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'top_devices'->0->>'name', 'คอมทดสอบ', 'itrp: top_devices carries the itas name');

-- 10. ค่าใช้จ่ายของประวัติ: แก้/ล้าง (เก็บรอยแก้) ------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(public.app_itrp_history_get(pg_temp.hist_id('DASH-PC1', 'H-1'))->'entry'->>'cost', '750.25', 'history_get: entry.cost');
select is((select e->>'cost' from jsonb_array_elements(public.app_itrp_device_history('DASH-PC1')->'rows') e where e->>'doc_no' = 'H-1'), '750.25', 'device_history: a history row carries its cost');
select is((select e->>'cost_devices' from jsonb_array_elements(public.app_itrp_device_history('DASH-PC1')->'rows') e where e->>'doc_no' = 'H-1'), '1', 'device_history: cost_devices = 1 for history rows');
select is((select e->>'cost' from jsonb_array_elements(public.app_itrp_device_history('DASH-PC1')->'rows') e where e->>'doc_no' = 'H-3'), null, 'device_history: no cost = null');
select is((select e->>'cost' from jsonb_array_elements(public.app_itrp_device_history('DASH-PC1')->'rows') e where e->>'request_id' = current_setting('t.r1')), '3500.00', 'device_history: a request row carries the total cost of the job');
select is((select e->>'cost_devices' from jsonb_array_elements(public.app_itrp_device_history('DASH-PRT2')->'rows') e where e->>'request_id' = current_setting('t.r3')), '2', 'device_history: a two-device job says its cost is shared by 2 devices');
select is((select e->>'cost' from jsonb_array_elements(public.app_itrp_device_history('DASH-PRT2')->'rows') e where e->>'request_id' = current_setting('t.r3')), '1000.00', 'device_history: and shows the whole job cost');
-- แก้โดยไม่ส่ง cost (หน้าเว็บเก่า) ต้องไม่ล้างค่าเดิม
select lives_ok($$ select public.app_itrp_history_update(pg_temp.hist_id('DASH-PC1', 'H-1'), 'DASH-PC1', 'H-1', date '2026-03-05', 'อาการ H1 (แก้)', 'แก้ H1', date '2026-03-06', null, null) $$, 'an old-style update (9 arguments, no cost) works');
select is((select cost from public.itrp_history_entries where id = pg_temp.hist_id('DASH-PC1', 'H-1')), 750.25::numeric, 'and keeps the old cost (null = unchanged)');
select lives_ok($$ select public.app_itrp_history_update(pg_temp.hist_id('DASH-PC1', 'H-1'), 'DASH-PC1', 'H-1', date '2026-03-05', 'อาการ H1 (แก้)', 'แก้ H1', date '2026-03-06', null, null, 800) $$, 'an update that sets a new cost works');
select is((select cost from public.itrp_history_entries where id = pg_temp.hist_id('DASH-PC1', 'H-1')), 800.00::numeric, 'the new cost is stored');
select is((select (r.snapshot->>'cost')::numeric from public.itrp_history_entry_revisions r where r.entry_id = pg_temp.hist_id('DASH-PC1', 'H-1') and r.revision_no = 2), 750.25::numeric, 'the revision keeps the cost from before the change (750.25)');
select is((select (r.snapshot->>'cost')::numeric from public.itrp_history_entry_revisions r where r.entry_id = pg_temp.hist_id('DASH-PC1', 'H-1') and r.revision_no = 1), 750.25::numeric, 'the first revision (a text-only change) also carries the cost');
select throws_ok($$ select public.app_itrp_history_update(pg_temp.hist_id('DASH-PC1', 'H-1'), 'DASH-PC1', 'H-1', date '2026-03-05', 'อาการ H1 (แก้)', 'แก้ H1', date '2026-03-06', null, null, 800) $$, '23514', 'ไม่มีการเปลี่ยนแปลงจากรายการเดิม', 'resending the same cost is "no change"');
select throws_ok($$ select public.app_itrp_history_update(pg_temp.hist_id('DASH-PC1', 'H-1'), 'DASH-PC1', 'H-1', date '2026-03-05', 'อาการ H1 (แก้)', 'แก้ H1', date '2026-03-06', null, null) $$, '23514', 'ไม่มีการเปลี่ยนแปลงจากรายการเดิม', 'and so is an update with nothing different and no cost');
select throws_ok($$ select public.app_itrp_history_update(pg_temp.hist_id('DASH-PC1', 'H-1'), 'DASH-PC1', 'H-1', date '2026-03-05', 'อาการ H1 (แก้)', 'แก้ H1', date '2026-03-06', null, null, -1) $$, '23514', 'ค่าใช้จ่ายต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'a negative cost is refused on update');
select throws_ok($$ select public.app_itrp_history_update(pg_temp.hist_id('DASH-PC1', 'H-1'), 'DASH-PC1', 'H-1', date '2026-03-05', 'อาการ H1 (แก้)', 'แก้ H1', date '2026-03-06', null, null, 5, true) $$, '23514', 'ล้างค่าใช้จ่ายและระบุค่าใหม่พร้อมกันไม่ได้', 'clearing and setting the cost at once is refused');
select lives_ok($$ select public.app_itrp_history_update(pg_temp.hist_id('DASH-PC1', 'H-1'), 'DASH-PC1', 'H-1', date '2026-03-05', 'อาการ H1 (แก้)', 'แก้ H1', date '2026-03-06', null, null, null, true) $$, 'clearing the cost with p_clear_cost works');
select is((select cost from public.itrp_history_entries where id = pg_temp.hist_id('DASH-PC1', 'H-1')), null::numeric, 'the cost is now empty');
select is((select max(r.revision_no) from public.itrp_history_entry_revisions r where r.entry_id = pg_temp.hist_id('DASH-PC1', 'H-1')), 3, 'every change of the cost stored a revision (3 in total)');
select is((select (r.snapshot->>'cost')::numeric from public.itrp_history_entry_revisions r where r.entry_id = pg_temp.hist_id('DASH-PC1', 'H-1') and r.revision_no = 3), 800.00::numeric, 'the revision before the clear holds 800');
select is((select updated_by from public.itrp_history_entries where id = pg_temp.hist_id('DASH-PC1', 'H-1')), current_setting('test.e_db_adm')::uuid, 'the editor is recorded');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'cost'->>'history', '0.00', 'the dashboard follows the cleared cost (history cost 0 now)');
-- ISO: ตารางเพิ่มได้อย่างเดียว / รอยแก้
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ update public.itrp_repair_reports set service_cost = 1 where request_id = current_setting('t.r1')::uuid $$, '42501', 'ประวัติการดำเนินการแก้ไขย้อนหลังไม่ได้ (บันทึกสำหรับ ISO)', 'a delivered report cannot be edited afterwards (the service cost included)');
select throws_ok($$ update public.itrp_history_entries set cost = 1 where doc_no = 'H-3' and not is_test $$, '23514', 'ต้องระบุผู้แก้ไข', 'a direct change of the cost without an editor is refused (the audit trail needs the editor)');
select lives_ok($$ update public.itrp_history_entries set cost = 55.5, updated_by = current_setting('test.e_db_adm')::uuid where doc_no = 'H-3' and not is_test $$, 'a direct change with an editor is allowed and stores a revision');
select is((select count(*)::int from public.itrp_history_entry_revisions r join public.itrp_history_entries e on e.id = r.entry_id where e.doc_no = 'H-3' and not e.is_test), 1, 'the direct cost change stored a revision');
select throws_ok($$ update public.itrp_history_entries set cost = -1, updated_by = current_setting('test.e_db_adm')::uuid where doc_no = 'H-3' and not is_test $$, '23514', null, 'the table rejects a negative cost');
select throws_ok($$ update public.itrp_history_entries set cost = 100000000000 where doc_no = 'H-3' and not is_test $$, null, null, 'the table rejects a cost beyond numeric(12,2)');

-- 11. แก้ค่าบริการหลังส่งงาน (เก็บรอยแก้) --------------------------------------------
create function pg_temp.svc() returns numeric language sql as $$ select (pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'cost'->>'service')::numeric $$;
create function pg_temp.tot() returns numeric language sql as $$ select (pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'cost'->>'total')::numeric $$;
select set_config('t.rep1', (select id::text from public.itrp_repair_reports where request_id = current_setting('t.r1')::uuid), true);
select ok(to_regclass('public.itrp_report_cost_revisions') is not null and (select c.relrowsecurity from pg_class c where c.oid = 'public.itrp_report_cost_revisions'::regclass), 'the revisions table exists with RLS on');
select ok(not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name = 'itrp_report_cost_revisions' and g.grantee in ('public', 'anon', 'authenticated', 'service_role')), 'the revisions table has no direct grants');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'public.itrp_report_cost_revisions'::regclass and not t.tgisinternal and t.tgname in ('itrp_report_cost_revisions_sandbox_scope', 'itrp_report_cost_revisions_append_only', 'itrp_report_cost_revisions_no_truncate')), 3, 'sandbox scope, append-only and no-truncate triggers are in place');
select ok('itrp_report_cost_revisions' = any (private.sandbox_unguarded_tables()), 'the new table is in private.sandbox_unguarded_tables()');
select ok('itrp_request_devices' = any (private.sandbox_unguarded_tables()) and 'itwo_work_orders' = any (private.sandbox_unguarded_tables()), 'the existing names of that list are still there');
select ok(position('itrp_report_cost_revisions' in p.prosrc) > 0 and position('itrp_report_cost_revisions' in p.prosrc) < position('''itrp_repair_reports''' in p.prosrc), 'the purge deletes the revisions before the reports they point to')
  from pg_proc p where p.oid = 'public.app_sandbox_purge_itrp()'::regprocedure;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'app_itrp_set_service_cost'), 1, 'app_itrp_set_service_cost has exactly one signature');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute') from pg_proc p where p.proname = 'app_itrp_set_service_cost'), 'it is SECURITY DEFINER with an empty search_path (authenticated yes, anon no)');
select ok(not has_function_privilege('authenticated', 'private.itrp_report_service_cost(uuid)'::regprocedure, 'execute'), 'the effective-cost helper is private');
set local role authenticated;
select throws_ok($$ select count(*) from public.itrp_report_cost_revisions $$, '42501', 'permission denied for table itrp_report_cost_revisions', 'users cannot read the revisions table directly');
-- สิทธิ์: เฉพาะผู้ดูแลงาน IT
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, 'ทดสอบ') $$, '42501', 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แก้ค่าบริการได้', 'the IT approver cannot change the service cost');
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, 'ทดสอบ') $$, '42501', 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แก้ค่าบริการได้', 'the IT head (view only) cannot change it');
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, 'ทดสอบ') $$, '42501', 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แก้ค่าบริการได้', 'the general manager cannot change it');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, 'ทดสอบ') $$, '42501', 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่แก้ค่าบริการได้', 'the requester cannot change it');
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, 'ทดสอบ') $$, '42501', 'permission denied for function app_itrp_set_service_cost', 'anon cannot call it');
reset role;
set local role authenticated;
-- ตรวจค่า/เหตุผล (ไม่ต้องเขียนอะไร)
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select throws_ok($$ select public.app_itrp_set_service_cost(gen_random_uuid(), 800, 'ทดสอบ') $$, '23514', 'ไม่พบบันทึกการส่งงานนี้', 'an unknown report is refused');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, null) $$, '23514', 'กรุณาระบุเหตุผลที่แก้ค่าบริการ', 'the reason is required');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, '   ') $$, '23514', 'กรุณาระบุเหตุผลที่แก้ค่าบริการ', 'a blank reason is refused');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, repeat('ก', 501)) $$, '23514', 'เหตุผลต้องไม่เกิน 500 ตัวอักษรและห้ามมีอักขระควบคุม', 'a reason of 501 characters is refused');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, 'a' || chr(7) || 'b') $$, '23514', 'เหตุผลต้องไม่เกิน 500 ตัวอักษรและห้ามมีอักขระควบคุม', 'a control character in the reason is refused');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, -1, 'ทดสอบ') $$, '23514', 'ค่าซ่อมภายนอก/ค่าบริการต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'a negative cost is refused');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 10.005, 'ทดสอบ') $$, '23514', 'ค่าซ่อมภายนอก/ค่าบริการต้องเป็นตัวเลขไม่ติดลบ ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกิน 99,999,999.99 บาท', 'three decimals are refused');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 500, 'ทดสอบ') $$, '23514', 'ค่าบริการเท่าเดิม ไม่มีการเปลี่ยนแปลง', 'the same value as now is refused (500.00 from the delivery)');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 500.00, 'ทดสอบ') $$, '23514', 'ค่าบริการเท่าเดิม ไม่มีการเปลี่ยนแปลง', 'and also written as 500.00');
-- แก้ครั้งที่ 1: 500 → 800
select is(pg_temp.svc(), 600.00::numeric, 'before: the service cost of March is 600 (500 + 100)');
select set_config('t.tot0', pg_temp.tot()::text, true);
select lives_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 800, 'ใบเสร็จจริงเป็น 800') $$, 'IT admin changes 500 to 800');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->>'service_cost', '800.00', 'get_detail: the current service cost is the latest revision');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->>'total_cost', '3800.00', 'get_detail: total cost follows (3,000 parts + 800)');
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->'service_cost_revisions'), 1, 'get_detail: service_cost_revisions has one entry');
select is((public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->'service_cost_revisions'->0) - 'id' - 'created_at', '{"reason": "ใบเสร็จจริงเป็น 800", "new_cost": 800.00, "old_cost": 500.00, "changed_by_full_name": "ทดสอบ DB-ADM", "changed_by_employee_no": "DB-ADM"}'::jsonb, 'the revision shows old cost, new cost, reason and who changed it');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_reports'->0->>'service_cost', '800.00', 'repair_reports[] follows too');
select is(public.app_itrp_get_detail(current_setting('t.r2')::uuid)->'repair_report'->'service_cost_revisions', '[]'::jsonb, 'a report that was never changed has an empty revision list');
select is(pg_temp.svc(), 900.00::numeric, 'dashboard: service cost of March uses the new value (800 + 100)');
select is(pg_temp.tot() - current_setting('t.tot0')::numeric, 300.00::numeric, 'dashboard: total cost moved by exactly the 300 difference');
select is((select e->>'cost' from jsonb_array_elements(public.app_itrp_device_history('DASH-PC1')->'rows') e where e->>'request_id' = current_setting('t.r1')), '3800.00', 'device_history: the job cost uses the new value');
select is(pg_temp.dash_r(date '2026-03-03', date '2026-03-03', 'day')->'cost'->>'total', '3800.00', 'dashboard: still counted on the delivery date (3 March)');
-- แก้ครั้งที่ 2: ล้างค่า
select lives_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, null, 'ไม่มีค่าบริการจริง') $$, 'IT admin clears the service cost (null)');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->'service_cost', 'null'::jsonb, 'get_detail: cleared = JSON null');
select is(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->>'total_cost', '3000.00', 'get_detail: total cost = parts only');
select is(pg_temp.svc(), 100.00::numeric, 'dashboard: only the other job (100) has a service cost now');
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, null, 'ล้างซ้ำ') $$, '23514', 'ค่าบริการเท่าเดิม ไม่มีการเปลี่ยนแปลง', 'clearing an already empty cost is "no change"');
-- แก้ครั้งที่ 3: กลับเป็น 500
select lives_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 500, 'กลับเป็นค่าเดิม') $$, 'IT admin sets 500 again (from empty)');
select is(jsonb_array_length(public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->'service_cost_revisions'), 3, 'three revisions in the detail, oldest first');
select is((public.app_itrp_get_detail(current_setting('t.r1')::uuid)->'repair_report'->'service_cost_revisions'->2->>'reason'), 'กลับเป็นค่าเดิม', 'the newest revision comes last');
select is(pg_temp.svc(), 600.00::numeric, 'dashboard: back to 600');
select is(pg_temp.tot(), current_setting('t.tot0')::numeric, 'dashboard: and the total is back to the start');
-- ISO: รอยแก้ลบ/แก้ไม่ได้ และแถวรายงานเดิมไม่ถูกแตะ
reset role;
select set_config('request.jwt.claims', '', true);
select is((select string_agg(coalesce(v.old_cost::text, '-') || '>' || coalesce(v.new_cost::text, '-'), ',' order by v.id) from public.itrp_report_cost_revisions v where v.report_id = current_setting('t.rep1')::uuid), '500.00>800.00,800.00>-,->500.00', 'the revision chain is complete (500>800, 800>empty, empty>500)');
select is((select count(*)::int from public.itrp_report_cost_revisions v where v.report_id = current_setting('t.rep1')::uuid and v.created_by = current_setting('test.e_db_adm')::uuid and not v.is_test and v.request_id = current_setting('t.r1')::uuid), 3, 'each revision records who changed it, the request, and is a real row');
select is((select service_cost from public.itrp_repair_reports where id = current_setting('t.rep1')::uuid), 500.00::numeric, 'the delivered report row itself still holds the delivery value (never updated)');
select throws_ok($$ update public.itrp_report_cost_revisions set reason = 'x' $$, '42501', 'ประวัติการดำเนินการแก้ไขย้อนหลังไม่ได้ (บันทึกสำหรับ ISO)', 'revisions cannot be updated');
select throws_ok($$ delete from public.itrp_report_cost_revisions $$, '42501', 'ประวัติการดำเนินการลบไม่ได้ (บันทึกสำหรับ ISO)', 'revisions cannot be deleted');
select throws_ok($$ truncate public.itrp_report_cost_revisions $$, '42501', 'ประวัติการดำเนินการล้างทั้งตารางไม่ได้ (บันทึกสำหรับ ISO)', 'revisions cannot be truncated');
select throws_ok($$ insert into public.itrp_report_cost_revisions (report_id, request_id, old_cost, new_cost, reason, created_by) values (current_setting('t.rep1')::uuid, current_setting('t.r1')::uuid, 5, 5, 'x', current_setting('test.e_db_adm')::uuid) $$, '23514', null, 'the table rejects a "revision" that changes nothing');
select throws_ok($$ insert into public.itrp_report_cost_revisions (report_id, request_id, old_cost, new_cost, reason, created_by) values (current_setting('t.rep1')::uuid, current_setting('t.r1')::uuid, 5, 6, '  ', current_setting('test.e_db_adm')::uuid) $$, '23514', null, 'the table rejects an empty reason');
select throws_ok($$ insert into public.itrp_report_cost_revisions (report_id, request_id, old_cost, new_cost, reason, created_by) values (current_setting('t.rep1')::uuid, current_setting('t.r1')::uuid, 5, -6, 'x', current_setting('test.e_db_adm')::uuid) $$, '23514', null, 'the table rejects a negative cost');

-- 12. โหมดทดสอบ ----------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_d_staff')::uuid) $$, 'the admin enters the test mode as a requester persona');
select set_config('t.sw', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบทดสอบ', pg_temp.today() + 3, false)), true);
select set_config('t.sr', (select id::text from public.app_itrp_create('SBX-DASH-1', 'เครื่องทดสอบ', 'repair', null, 'computer', null, 'อาการทดสอบ', false)), true);
select throws_ok($$ select pg_temp.dash_w(pg_temp.today(), pg_temp.today(), 'day') $$, '42501', 'เฉพาะทีม IT และผู้จัดการทั่วไปเท่านั้นที่ดูแดชบอร์ดสรุปได้', 'a requester persona (not IT staff) is refused in the test mode');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'switching to the IT admin persona');
select is(pg_temp.dash_w(pg_temp.today(), pg_temp.today(), 'day')->'range'->>'is_test', 'true', 'test mode: the itwo dashboard says it is the test world');
select is(pg_temp.dash_w(pg_temp.today(), pg_temp.today(), 'day')->'totals'->>'created', '1', 'test mode: it sees only the test order');
select is(pg_temp.dash_w(date '2026-03-01', date '2026-03-31', 'month')->'totals'->>'created', '0', 'test mode: the real March orders are invisible');
select is(pg_temp.dash_r(pg_temp.today(), pg_temp.today(), 'day')->'requests'->>'created', '1', 'test mode: the itrp dashboard sees only the test request');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'repairs'->>'count', '0', 'test mode: the real repairs and history are invisible');
select is(pg_temp.dash_r(date '2026-03-01', date '2026-03-31', 'month')->'cost'->>'total', '0.00', 'test mode: and so is the real cost');
select is((public.app_itrp_my_role()->>'can_view_dashboard')::boolean, true, 'test mode: the IT admin persona can_view_dashboard');
-- ใบทดสอบที่ส่งงานแล้ว + แก้ค่าบริการในโหมดทดสอบ (แยกจากของจริง) แล้วล้างข้อมูลทดสอบ
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid) $$, 'the IT department requester persona');
select set_config('t.sr2', (select id::text from public.app_itrp_create('SBX-DASH-2', 'เครื่องทดสอบ 2', 'repair', null, 'computer', null, 'อาการทดสอบ 2', false)), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'the IT admin persona');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.sr2')::uuid) $$, 'one click approves the IT department request');
select lives_ok($$ select public.app_itrp_start(current_setting('t.sr2')::uuid) $$, 'IT admin persona starts');
select lives_ok($$ select public.app_itrp_complete(current_setting('t.sr2')::uuid, 'ทดสอบ', 'usage', null, 'internal', null, 'แก้ทดสอบ', null, '[{"item_name": "ชิ้นส่วน", "quantity": 1, "price": 100}]'::jsonb, '[{"device_code": "SBX-DASH-2"}]'::jsonb, 200) $$, 'IT admin persona delivers with a service cost of 200');
select set_config('t.srep', (select id::text from public.itrp_repair_reports where request_id = current_setting('t.sr2')::uuid), true);
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.rep1')::uuid, 999, 'ทดสอบ') $$, '23514', 'ไม่พบบันทึกการส่งงานนี้', 'test mode cannot change the service cost of a real report');
select lives_ok($$ select public.app_itrp_set_service_cost(current_setting('t.srep')::uuid, 350, 'ทดสอบแก้ในโหมดทดสอบ') $$, 'test mode: the persona changes 200 to 350');
select is(pg_temp.dash_r(pg_temp.today(), pg_temp.today(), 'day')->'cost', '{"parts": 100.00, "total": 450.00, "history": 0.00, "service": 350.00, "avg_per_repair": 450.00, "requests_total": 450.00}'::jsonb, 'test mode dashboard: parts 100 + service 350 (the latest revision), real costs invisible');
select is(public.app_itrp_get_detail(current_setting('t.sr2')::uuid)->'repair_report'->'service_cost_revisions'->0->>'old_cost', '200.00', 'test mode: the revision keeps the delivery value as old cost');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itrp_report_cost_revisions where is_test), 1, 'the test revision is flagged as a test row');
select is((select count(*)::int from public.itrp_report_cost_revisions where not is_test), 3, 'the real revisions are untouched by the test mode');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select throws_ok($$ select public.app_itrp_set_service_cost(current_setting('t.srep')::uuid, 999, 'ทดสอบ') $$, '23514', 'ไม่พบบันทึกการส่งงานนี้', 'a real IT admin cannot change the service cost of a test report');
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select lives_ok($$ select public.app_sandbox_purge_itrp() $$, 'the test-data purge runs');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itrp_report_cost_revisions where is_test), 0, 'the purge removed the test revision');
select is((select count(*)::int from public.itrp_report_cost_revisions where not is_test), 3, 'and kept the real revisions');
select is((select count(*)::int from public.itrp_repair_reports where is_test), 0, 'the test reports are purged too');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.dash_w(pg_temp.today(), pg_temp.today(), 'day')->'totals'->>'created', '0', 'real mode: the test order is invisible');
select is(pg_temp.dash_w(pg_temp.today(), pg_temp.today(), 'day')->'range'->>'is_test', 'false', 'real mode: the dashboard says it is the real world');
select is(pg_temp.dash_r(pg_temp.today(), pg_temp.today(), 'day')->'requests'->>'created', '0', 'real mode: the test request is invisible');

select * from finish();
rollback;
