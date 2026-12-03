-- แผนผลิต (Gantt) เฟส 4 ขั้น M3.1 (20270131010000_gantt_phase4_m3_1_sa_links.sql)
--   ลิงก์ของแจ้งเตือนต่อผู้รับ: ฝ่ายขาย = หน้าใบของฝ่ายขาย ('/sa/order/<เลขใบ>' ใบเลยกำหนด / กลับมาทันกำหนด) หรือรายการใบ ('/sa/orders' สรุป 08:30 และอื่น ๆ)
--   คนอื่น = หน้าแผนผลิต ('/pp/gantt') · ลิงก์เดียวกันทั้งโหมดทดสอบ (bom_plan_alerts.action_url) และทางจริง (notifications.action_url) · รายการ (feed) มี url
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง / สิทธิ์คอลัมน์และฟังก์ชัน · ลิงก์ต่อชนิดและผู้รับ · เลขใบที่มีอักขระพิเศษ · ทางจริงหลังเปิดใช้
-- ข้อควรระวัง: อ่านตารางตรงในนาม authenticated นอก throws_ok จะเกิด 42501 ทั้งไฟล์ล้ม · อ่านด้วยฟังก์ชันช่วย (security definer ของไฟล์นี้) หรือ reset role
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -----------------------------------------------------------------------------------------------
select ok(exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bom_plan_alerts' and column_name = 'action_url'
                  and data_type = 'text' and is_nullable = 'YES'),
  'bom_plan_alerts has a nullable action_url');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update']) p(priv)
                      where has_column_privilege(r.role, 'public.bom_plan_alerts', 'action_url', p.priv)),
  'anon and authenticated have no privilege on the new column');
select ok(to_regprocedure('private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz)') is null,
  'the 7-argument sender is gone (one sender only)');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)'::regprocedure, 'private.gantt_alert_feed(uuid)'::regprocedure,
                           'private.gantt_alert_summary(timestamptz)'::regprocedure, 'public.app_gantt_alerts_sync(jsonb)'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 4,
  'the sender, the feed, the summary and the sync RPC stay security definer with an empty search_path');
select ok(not exists (select 1 from unnest(array['private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)', 'private.gantt_alert_feed(uuid)',
                                                 'private.gantt_alert_summary(timestamptz)']) f(sig)
                      where has_function_privilege('authenticated', f.sig, 'execute') or has_function_privilege('anon', f.sig, 'execute')),
  'clients cannot call the sender, the feed or the summary');
select ok(not has_function_privilege('anon', 'public.app_gantt_alerts_sync(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.app_gantt_alerts_sync(jsonb)', 'execute'),
  'the sync RPC keeps its grants (authenticated only)');
select ok(position('''/sa/orders''' in pg_get_functiondef('private.gantt_alert_summary(timestamptz)'::regprocedure)) > 0
          and position('''/pp/gantt''' in pg_get_functiondef('private.gantt_alert_summary(timestamptz)'::regprocedure)) > 0,
  'the real-mode "already sent today" check knows both summary links');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f760000-0000-0000-0000-000000000001', 'gm31-admin@test.local', '{}'),
  ('8f760000-0000-0000-0000-000000000002', 'gm31-sa-real@test.local', '{}'),
  ('8f760000-0000-0000-0000-000000000003', 'gm31-pp-real@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f760000-0000-0000-0000-000000000101', 'GM31-ADMIN', 'Gm31', 'Admin', 'gm31-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f760000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
create schema gm31_t;
grant usage on schema gm31_t to authenticated;
-- ลิงก์ของแจ้งเตือนทดสอบของบัญชีหนึ่งต่อชนิด (เรียงตามตัวอักษรแบบ C) · จำนวนแถว notifications (อ่านด้วยสิทธิ์เจ้าของไฟล์ทดสอบ)
create function gm31_t.urls(p_no text, p_kind text) returns text[] language sql stable security definer as $$
  select coalesce(array_agg(coalesce(a.action_url, '(null)') order by coalesce(a.action_url, '(null)') collate "C"), '{}'::text[])
  from public.bom_plan_alerts a join public.employees e on e.id = a.recipient_id where e.employee_no = p_no and a.kind = p_kind $$;
create function gm31_t.notes() returns bigint language sql stable security definer as $$ select count(*) from public.notifications $$;
create function gm31_t.late() returns jsonb language sql stable as $$
  select '{"late":[{"order":"M31-PI-1","daysLate":2,"depts":["GR"]},{"order":"M31/PI 2","daysLate":4}]}'::jsonb $$;
grant execute on all functions in schema gm31_t to authenticated;

select ok(private.bom_can_sell((select e from public.employees e where e.employee_no = 'SBX-SA-STAFF'))
          and not private.bom_can_sell((select e from public.employees e where e.employee_no = 'SBX-PP-STAFF'))
          and private.bom_gr_is_head((select e from public.employees e where e.employee_no = 'SBX-GR-AMGR'), 'GR'),
  'SA staff sell · PP staff do not · the GR assistant manager heads GR');

-- ใบที่ปล่อยผลิต (โหมดทดสอบ): M31-PI-1 มีงาน GR · "M31/PI 2" (เลขใบมีทับและช่องว่าง) มีงาน GR
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'M31-I' || g, 'FG', 'ชิ้นสาธิต ' || g, 'GR', 'pcs' from generate_series(1, 2) g;
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status)
values (true, 'M31-PI-1', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762500000000, 'released'),
       (true, 'M31/PI 2', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762600000000, 'released');
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status)
select true, v.job_no, o.id, 'GR', v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, 'queued'
from (values ('M31-1', 'M31-I1', 'M31-PI-1'), ('M31-2', 'M31-I2', 'M31/PI 2')) v(job_no, item, pi_no)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;
select set_config('test.notes', gm31_t.notes()::text, true);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f760000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok('select action_url from public.bom_plan_alerts', '42501', null, 'clients cannot read the new column directly');

-- 3. ใบเลยกำหนด: ฝ่ายขายได้ลิงก์หน้าใบ · ฝ่ายวางแผนและหัวหน้าแผนกได้หน้าแผนผลิต ------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.r', public.app_gantt_alerts_sync(gm31_t.late())::text, true);
select is(gm31_t.urls('SBX-SA-STAFF', 'late'), array['/sa/order/M31-PI-1', '/sa/order/M31/PI 2'],
  'late → SA gets the SA order page of each order (the order number as stored, slash and space included)');
select is(gm31_t.urls('SBX-PP-STAFF', 'late'), array['/pp/gantt', '/pp/gantt'], 'late → PP gets the plan page');
select is(gm31_t.urls('SBX-GR-AMGR', 'late'), array['/pp/gantt'], 'late → the GR head gets the plan page (only the order GR makes late)');
select ok(jsonb_array_length(current_setting('test.r')::jsonb -> 'alerts') = 2
          and (select bool_and(a ? 'url' and a ->> 'url' = '/pp/gantt') from jsonb_array_elements(current_setting('test.r')::jsonb -> 'alerts') a),
  'the caller''s list carries the link of each alert');
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select ok((select count(*) = 2 and bool_and(a ->> 'url' like '/sa/order/%' and a ->> 'kind' = 'late')
           from jsonb_array_elements(public.app_gantt_alerts() -> 'alerts') a),
  'SA reads its own list with the SA order links');

-- 4. กลับมาทันกำหนด: ลิงก์เดียวกับตอนเลยกำหนด --------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is((public.app_gantt_alerts_sync('{"late": []}'::jsonb) ->> 'resolved')::integer, 2, 'both orders are on time again');
select is(gm31_t.urls('SBX-SA-STAFF', 'on_time'), array['/sa/order/M31-PI-1', '/sa/order/M31/PI 2'], 'back on time → SA gets the SA order page');
select is(gm31_t.urls('SBX-PP-STAFF', 'on_time'), array['/pp/gantt', '/pp/gantt'], 'back on time → PP gets the plan page');
select is(gm31_t.urls('SBX-GR-AMGR', 'on_time'), array['/pp/gantt'], 'back on time → the GR head gets the plan page');
-- ใบ M31-PI-1 กลับไปเลยกำหนดภายใน 12 ชม. = เปิดสถานะเงียบ ๆ (ไว้ให้สรุป 08:30 มีใบเลยกำหนด)
select is(public.app_gantt_alerts_sync('{"late":[{"order":"M31-PI-1","daysLate":2,"depts":["GR"]}]}'::jsonb) - 'alerts', '{"notified":0,"resolved":0}'::jsonb,
  'late again within 12 hours is reopened silently');
select is(gm31_t.notes()::text, current_setting('test.notes'), 'test mode wrote nothing to public.notifications');

-- 5. ผู้ส่งโดยตรง: ฝ่ายขายที่ไม่มีเลขใบ = รายการใบของฝ่ายขาย · ฝ่ายวางแผนที่มีเลขใบ = หน้าแผนผลิต ---------------------------------
reset role;
select is(private.gantt_alert_send(true, array[current_setting('test.p_sbx_sa_staff')::uuid, current_setting('test.p_sbx_pp_staff')::uuid], 'queue', 'ทดสอบลิงก์', 'ทดสอบ'), 2,
  'a send without an order number');
select ok(gm31_t.urls('SBX-SA-STAFF', 'queue') = array['/sa/orders'] and gm31_t.urls('SBX-PP-STAFF', 'queue') = array['/pp/gantt'],
  'SA without an order number → the SA order list (SA cannot open the plan page); PP → the plan page');
select is(private.gantt_alert_send(true, array[current_setting('test.p_sbx_pp_staff')::uuid], 'urgent', 'ทดสอบลิงก์', 'ทดสอบ', null, now(), 'M31-PI-1'), 1,
  'a send with an order number to PP');
select is(gm31_t.urls('SBX-PP-STAFF', 'urgent'), array['/pp/gantt'], 'an order number never sends PP to the SA page');
select is(private.gantt_alert_send(true, array[current_setting('test.p_sbx_sa_staff')::uuid], 'urgent', 'ทดสอบลิงก์', 'ทดสอบ', null, now(), repeat('x', 250)), 1,
  'an abnormally long order number is still sent');
select is(gm31_t.urls('SBX-SA-STAFF', 'urgent'), array['/sa/orders'], 'but without the order in the link (the link stays within 300 characters)');
select throws_ok($$ insert into public.bom_plan_alerts (recipient_id, kind, title, action_url) values (current_setting('test.p_sbx_sa_staff')::uuid, 'late', 'ยาว', repeat('x', 301)) $$,
  '23514', null, 'the column refuses a link over 300 characters');

-- 6. สรุป 08:30 (pg_cron · ไม่มี session): ฝ่ายขาย = รายการใบของฝ่ายขาย · คนอื่น = หน้าแผนผลิต ------------------------------------
select set_config('request.jwt.claims', '', true);
delete from public.company_holidays where holiday_date = '2027-01-04';
select ok(private.gantt_alert_summary('2027-01-04 01:30:00+00') >= 3, 'Monday 08:30: summaries are sent');
select is(gm31_t.urls('SBX-SA-STAFF', 'summary'), array['/sa/orders'], 'the SA summary opens the SA order list');
select ok(gm31_t.urls('SBX-PP-STAFF', 'summary') = array['/pp/gantt'] and gm31_t.urls('SBX-GR-AMGR', 'summary') = array['/pp/gantt']
          and gm31_t.urls('SBX-FT-FM', 'summary') = array['/pp/gantt'],
  'PP, the GR head and the factory manager open the plan page');
select is(gm31_t.notes()::text, current_setting('test.notes'), 'the test-mode summary wrote nothing to public.notifications');

-- 7. ทางจริง (หลังเปิดใช้ BOM จริง): ลิงก์เดียวกันลง public.notifications ---------------------------------------------------------
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active) values
  ('8f760000-0000-0000-0000-000000000201', 'GM31-SA-REAL', 'Sa', 'Real', 'gm31-sa-real@test.local', 'Sales',
   (select id from public.departments where code = 'SA'), (select id from public.roles where code = 'staff'), '8f760000-0000-0000-0000-000000000002', true),
  ('8f760000-0000-0000-0000-000000000202', 'GM31-PP-REAL', 'Pp', 'Real', 'gm31-pp-real@test.local', 'Planner',
   (select id from public.departments where code = 'PP'), (select id from public.roles where code = 'staff'), '8f760000-0000-0000-0000-000000000003', true);
select is(private.gantt_alert_send(false, array['8f760000-0000-0000-0000-000000000201'::uuid], 'late', 'ทดสอบ', 'ทดสอบ', null, now(), 'M31-PI-1'), 0,
  'the real channel sends nothing while BOM is test mode only');
select set_config('test.open_def', pg_get_functiondef('private.bom_real_open()'::regprocedure), true);
create or replace function private.bom_real_open() returns boolean language sql stable set search_path = '' as $$ select true $$;
select is(private.gantt_alert_send(false, array['8f760000-0000-0000-0000-000000000201'::uuid, '8f760000-0000-0000-0000-000000000202'::uuid], 'late',
                                   'ใบสั่งผลิต GM31 จะเสร็จช้ากว่ากำหนดส่งคลัง', 'ทดสอบ', null, now(), 'M31/PI 2'), 2,
  'after go-live a late alert writes one notification per recipient');
select ok((select n.action_url = '/sa/order/M31/PI 2' and n.email_status = 'skipped' and n.push_status = 'pending'
           from public.notifications n where n.recipient_id = '8f760000-0000-0000-0000-000000000201' and n.title like 'ใบสั่งผลิต GM31%'),
  'the real SA notification opens the SA order page');
select ok((select n.action_url = '/pp/gantt' from public.notifications n where n.recipient_id = '8f760000-0000-0000-0000-000000000202' and n.title like 'ใบสั่งผลิต GM31%'),
  'the real PP notification opens the plan page');
select is(private.gantt_alert_send(false, array['8f760000-0000-0000-0000-000000000201'::uuid], 'summary', 'สรุปแผนผลิตเช้านี้: ทดสอบ GM31', 'ทดสอบ'), 1, 'a real SA summary');
select ok((select n.action_url = '/sa/orders' and n.email_status = 'pending' and n.push_status = 'skipped'
           from public.notifications n where n.recipient_id = '8f760000-0000-0000-0000-000000000201' and n.title = 'สรุปแผนผลิตเช้านี้: ทดสอบ GM31'),
  'the real SA summary opens the SA order list (bell + email)');
do $$ begin execute current_setting('test.open_def'); end $$;
select ok(not private.bom_real_open(), 'BOM is back to test mode only');

select * from finish();
rollback;
