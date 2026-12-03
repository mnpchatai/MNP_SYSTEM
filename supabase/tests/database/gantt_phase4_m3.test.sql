-- แผนผลิต (Gantt) เฟส 4 ขั้น M3 (20270130010000_gantt_phase4_m3_alerts.sql)
--   หน้าแผนผลิตส่งสถานะปัจจุบัน (ใบเลยกำหนด / วัตถุดิบไม่พอ / กลุ่มเครื่องเกินกำลัง) ให้ app_gantt_alerts_sync · ฐานข้อมูลแจ้งเฉพาะเมื่อสถานะเปลี่ยน
--   ย้ายคิว / งานด่วนแจ้งหัวหน้าแผนกจาก trigger ของประวัติ · สรุป 08:30 จากสถานะที่เก็บ · โหมดทดสอบเขียนเฉพาะ bom_plan_alerts (ไม่มี public.notifications)
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง / สิทธิ์ตาราง / lab-only / โหมดทดสอบ · ผู้รับต่อชนิด · ไม่แจ้งซ้ำ · กลับมาทันกำหนด · กุญแจผิด · ธุรกรรมเดียว
-- ข้อควรระวัง: อ่านตารางตรงในนาม authenticated นอก throws_ok จะเกิด 42501 ทั้งไฟล์ล้ม · อ่านด้วยฟังก์ชันช่วย (security definer ของไฟล์นี้) หรือ reset role
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -----------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.bom_plan_alert_states'::regclass, 'public.bom_plan_alerts'::regclass)),
  'both alert tables have RLS enabled');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv),
                        unnest(array['public.bom_plan_alert_states', 'public.bom_plan_alerts']) t(name)
                      where has_table_privilege(r.role, t.name, p.priv)),
  'anon and authenticated have no direct privilege on the alert tables');
select is((select count(*)::integer from pg_policy p where p.polname in ('bom_plan_alert_states_no_direct_access', 'bom_plan_alerts_no_direct_access')), 2,
  'each table has the deny-all policy');
select is((select count(*)::integer from pg_policy p where p.polrelid in ('public.bom_plan_alert_states'::regclass, 'public.bom_plan_alerts'::regclass)
           and p.polname = 'lab_only_no_access' and not p.polpermissive), 2, 'and the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g where not g.tgisinternal
           and g.tgname in ('bom_plan_alert_states_sandbox_scope', 'bom_plan_alerts_sandbox_scope')), 2, 'test data is separated from real data by trigger');
select ok(array['bom_plan_alert_states', 'bom_plan_alerts', 'bom_plan_baselines', 'bom_group_overtime', 'bom_plan_changes'] <@ private.sandbox_unguarded_tables(),
  'the alert tables are in the sandbox-aware list and the earlier tables stay');
select ok(position('''bom_plan_alerts''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
          and position('''bom_plan_alert_states''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
            < position('''bom_plan_baselines''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)),
  'the BOM purge deletes the alert tables before the baselines');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('public.app_gantt_alerts_sync(jsonb)'::regprocedure, 'public.app_gantt_alerts()'::regprocedure,
                           'private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)'::regprocedure, 'private.gantt_alert_summary(timestamptz)'::regprocedure,
                           'private.gantt_alert_on_change()'::regprocedure, 'private.gantt_alert_people(boolean,text,text)'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 6,
  'the RPCs and the private helpers are security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_gantt_alerts_sync(jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.app_gantt_alerts()', 'execute')
          and has_function_privilege('authenticated', 'public.app_gantt_alerts_sync(jsonb)', 'execute')
          and has_function_privilege('authenticated', 'public.app_gantt_alerts()', 'execute'),
  'anon cannot call the alert RPCs; authenticated can');
select ok(not exists (select 1 from unnest(array['private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)', 'private.gantt_alert_summary(timestamptz)',
                                                 'private.gantt_alert_people(boolean,text,text)', 'private.gantt_alert_feed(uuid)']) f(sig)
                      where has_function_privilege('authenticated', f.sig, 'execute') or has_function_privilege('anon', f.sig, 'execute')),
  'clients cannot call the private senders, the summary or the recipient lists');
select is((select count(*)::integer from pg_trigger g where g.tgrelid = 'public.bom_plan_changes'::regclass and g.tgname = 'bom_plan_changes_alert' and not g.tgisinternal), 1,
  'queue moves and urgent changes are announced by a trigger on the plan history');
select is((select count(*)::integer from cron.job j where j.jobname = 'gantt-alert-summary' and j.schedule = '30 1 * * 1-6'), 1,
  'the daily summary runs at 01:30 UTC = 08:30 Thai time, Monday to Saturday');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f750000-0000-0000-0000-000000000001', 'gm3-admin@test.local', '{}'),
  ('8f750000-0000-0000-0000-000000000002', 'gm3-pp-real@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f750000-0000-0000-0000-000000000101', 'GM3-ADMIN', 'Gm3', 'Admin', 'gm3-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f750000-0000-0000-0000-000000000001');
-- หัวหน้าแผนก ST (persona เพิ่ม · ผู้รับวัตถุดิบไม่พอ)
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test)
select 'SBX-ST-MGR-M3', 'ทดสอบ', 'ผจก. ST', 'sbx-st-mgr-m3@sandbox.local', 'ผจก. ST (ทดสอบ)', d.id, r.id, false, true
from public.departments d, public.roles r where d.code = 'ST' and r.code = 'department_manager';
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
create schema gm3_t;
grant usage on schema gm3_t to authenticated;
create function gm3_t.emp(p_no text) returns public.employees language sql stable as $$ select e.* from public.employees e where e.employee_no = p_no $$;
-- จำนวนแจ้งเตือนทดสอบของบัญชีหนึ่งต่อชนิด · จำนวนแถว notifications ทั้งหมด · สถานะของกุญแจ (อ่านด้วยสิทธิ์เจ้าของไฟล์ทดสอบ)
create function gm3_t.n(p_no text, p_kind text) returns integer language sql stable security definer as $$
  select count(*)::integer from public.bom_plan_alerts a join public.employees e on e.id = a.recipient_id where e.employee_no = p_no and a.kind = p_kind $$;
create function gm3_t.notes() returns bigint language sql stable security definer as $$ select count(*) from public.notifications $$;
create function gm3_t.active(p_kind text, p_subject text) returns boolean language sql stable security definer as $$
  select s.active from public.bom_plan_alert_states s where s.is_test and s.kind = p_kind and s.subject = p_subject $$;
create function gm3_t.st(p_kind text, p_subject text) returns public.bom_plan_alert_states language sql stable security definer as $$
  select s.* from public.bom_plan_alert_states s where s.is_test and s.kind = p_kind and s.subject = p_subject $$;
create function gm3_t.ctid(p_kind text, p_subject text) returns text language sql stable security definer as $$
  select s.ctid::text from public.bom_plan_alert_states s where s.is_test and s.kind = p_kind and s.subject = p_subject $$;
create function gm3_t.iso(p_offset interval) returns text language sql stable as $$
  select to_char((now() + p_offset) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;
create function gm3_t.monday(p_weeks integer default 0) returns text language sql stable as $$
  select to_char((now() at time zone 'Asia/Bangkok')::date - (extract(isodow from (now() at time zone 'Asia/Bangkok')::date)::integer - 1) + 7 * p_weeks, 'YYYY-MM-DD') $$;
create function gm3_t.late(p_order text, p_days integer, p_depts text[] default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('late', jsonb_build_array(jsonb_build_object('order', p_order, 'daysLate', p_days, 'depts', to_jsonb(p_depts)))) $$;
create function gm3_t.short(p_job text, p_source text default 'part', p_sources text[] default array['part']) returns jsonb language sql stable as $$
  select jsonb_build_object('shortage', jsonb_build_object('sources', to_jsonb(p_sources), 'items',
    case when p_job is null then '[]'::jsonb
         else jsonb_build_array(jsonb_build_object('job', p_job, 'source', p_source, 'plannedStart', gm3_t.iso(interval '1 day'), 'codes', 2)) end)) $$;
create function gm3_t.ver(p_dept text) returns bigint language sql stable as $$ select (public.app_gantt_plan() -> 'versions' ->> p_dept)::bigint $$;
grant execute on all functions in schema gm3_t to authenticated;

select ok(private.bom_can_read(gm3_t.emp('SBX-PP-STAFF')) and private.bom_can_read(gm3_t.emp('SBX-GR-AMGR')) and private.bom_can_sell(gm3_t.emp('SBX-SA-STAFF'))
          and not private.bom_can_read(gm3_t.emp('SBX-SA-STAFF')) and not private.bom_can_read(gm3_t.emp('SBX-IT-STAFF'))
          and private.bom_gr_is_head(gm3_t.emp('SBX-ST-MGR-M3'), 'ST'),
  'PP and the GR head read BOM · SA staff only sell · IT staff do neither · the extra persona heads ST');

-- ชิ้นงาน ใบ งาน กลุ่มเครื่อง (โหมดทดสอบ)
--   M3-PI-1: GR M3-1 + PK M3-3 · M3-PI-2: GR M3-2 · M3-PI-3: ST M3-4 · GR M3-6 (เริ่มแล้ว) · GR M3-7 · M3-PI-4 = ใบร่าง (GR M3-5)
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'M3-I' || g, 'FG', 'ชิ้นสาธิต ' || g, 'GR', 'pcs' from generate_series(1, 7) g;
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status)
select true, 'M3-PI-' || g, 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762400000000 + g * 100000000, case when g = 4 then 'draft' else 'released' end
from generate_series(1, 4) g;
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, v.status
from (values ('M3-1', 'GR', 'M3-I1', 'M3-PI-1', 'queued'), ('M3-2', 'GR', 'M3-I2', 'M3-PI-2', 'queued'), ('M3-3', 'PK', 'M3-I3', 'M3-PI-1', 'queued'),
             ('M3-4', 'ST', 'M3-I4', 'M3-PI-3', 'queued'), ('M3-5', 'GR', 'M3-I5', 'M3-PI-4', 'queued'), ('M3-6', 'GR', 'M3-I6', 'M3-PI-3', 'in_progress'),
             ('M3-7', 'GR', 'M3-I7', 'M3-PI-3', 'queued')) v(job_no, dept, item, pi_no, status)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;
insert into public.bom_machine_groups (is_test, dept, name, units) values (true, 'GR', 'เจียร์ M3', 2);
select set_config('test.group', (select id::text from public.bom_machine_groups where is_test and name = 'เจียร์ M3'), true);
select set_config('test.notes', gm3_t.notes()::text, true);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f750000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 3. ใบเลยกำหนด: แจ้งครั้งเดียว · กลับมาทันกำหนด · กันกระพริบ -------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_alerts(), '{"test":true,"alerts":[]}'::jsonb, 'test mode with no alert yet');
select set_config('test.r', public.app_gantt_alerts_sync(gm3_t.late('M3-PI-1', 3, array['GR']))::text, true);
select ok((current_setting('test.r')::jsonb ->> 'notified')::integer >= 3 and (current_setting('test.r')::jsonb ->> 'resolved')::integer = 0,
  'a new late order notifies its recipients');
select ok(gm3_t.n('SBX-PP-STAFF', 'late') = 1 and gm3_t.n('SBX-SA-STAFF', 'late') = 1 and gm3_t.n('SBX-GR-AMGR', 'late') = 1,
  'late → PP, SA and the head of the department that makes it late');
select ok(gm3_t.n('SBX-RB-MGR', 'late') = 0 and gm3_t.n('SBX-PK-MGR', 'late') = 0 and gm3_t.n('SBX-FT-FM', 'late') = 0 and gm3_t.n('SBX-MGT-GM', 'late') = 0
          and gm3_t.n('SBX-GR-STAFF', 'late') = 0 and gm3_t.n('SBX-ST-MGR-M3', 'late') = 0,
  'not other heads, not staff; factory and general managers wait for the 08:30 summary');
select ok((select bool_and(a ->> 'kind' = 'late' and a ->> 'title' like '%M3-PI-1%' and a ->> 'body' like '%3 วัน%' and a ->> 'body' like '%GR%')
           from jsonb_array_elements(current_setting('test.r')::jsonb -> 'alerts') a)
          and jsonb_array_length(current_setting('test.r')::jsonb -> 'alerts') = 1,
  'the caller gets its own list back; the text is built from the order number, days late and departments');
select set_config('test.ctid', gm3_t.ctid('late', 'M3-PI-1'), true);
select is(public.app_gantt_alerts_sync(gm3_t.late('M3-PI-1', 3, array['GR'])) - 'alerts', '{"notified":0,"resolved":0}'::jsonb, 'the same state twice = one alert');
select is(gm3_t.ctid('late', 'M3-PI-1'), current_setting('test.ctid'), 'an unchanged state is not rewritten (no row update on every page sync)');
select is(public.app_gantt_alerts_sync(gm3_t.late('M3-PI-1', 5, array['GR'])) - 'alerts', '{"notified":0,"resolved":0}'::jsonb, 'a still-late order with more days is updated silently');
select ok(gm3_t.ctid('late', 'M3-PI-1') <> current_setting('test.ctid') and (gm3_t.st('late', 'M3-PI-1')).detail = '{"daysLate": 5}'::jsonb, 'a changed detail is written');
select is(public.app_gantt_alerts_sync('{"overload": []}'::jsonb) - 'alerts', '{"notified":0,"resolved":0}'::jsonb, 'a kind that is not sent is not touched');
select ok(gm3_t.active('late', 'M3-PI-1'), 'the late state stays active');
-- การแจ้งเลยกำหนดเกิดเมื่อ 13 ชม.ก่อน: ถ้า "กลับมาทันกำหนด" ไม่นับเป็นการแจ้งล่าสุด ใบที่เลยอีกจะแจ้งซ้ำทันที (เลย / ทัน / เลย สลับไปมา)
reset role;
update public.bom_plan_alert_states set last_notified_at = now() - interval '13 hours' where is_test and kind = 'late' and subject = 'M3-PI-1';
set local role authenticated;
select is(public.app_gantt_alerts_sync('{"late": []}'::jsonb) - 'alerts',
          jsonb_build_object('notified', (current_setting('test.r')::jsonb ->> 'notified')::integer, 'resolved', 1),
  'when the order is on time again the state resolves and the same recipients are told');
select ok(gm3_t.n('SBX-PP-STAFF', 'on_time') = 1 and gm3_t.n('SBX-SA-STAFF', 'on_time') = 1 and gm3_t.n('SBX-GR-AMGR', 'on_time') = 1
          and gm3_t.n('SBX-RB-MGR', 'on_time') = 0,
  '"back on time" reaches PP, SA and the GR head');
select ok((gm3_t.st('late', 'M3-PI-1')).last_notified_at = now() and not (gm3_t.st('late', 'M3-PI-1')).active,
  'the back-on-time alert counts as the latest alert of the order');
select is(public.app_gantt_alerts_sync(gm3_t.late('M3-PI-1', 2, array['GR'])) - 'alerts', '{"notified":0,"resolved":0}'::jsonb,
  'late again within 12 hours of the last alert is reopened without a new alert (no flapping)');
select ok(gm3_t.active('late', 'M3-PI-1'), 'but the state is active again');
select is(public.app_gantt_alerts_sync('{"late": null}'::jsonb) - 'alerts', '{"notified":0,"resolved":0}'::jsonb, 'late = null means not computed');
select is(public.app_gantt_alerts_sync('{"late": []}'::jsonb) - 'alerts', '{"notified":0,"resolved":1}'::jsonb,
  'and on time again after a silent reopening sends no second "back on time"');
select ok(gm3_t.n('SBX-PP-STAFF', 'late') = 1 and gm3_t.n('SBX-PP-STAFF', 'on_time') = 1, 'PP got one late and one back-on-time alert in total');

-- 4. วัตถุดิบไม่พอ: ฝ่ายวางแผน + หัวหน้า ST + หัวหน้าแผนกของงาน · แหล่งที่ไม่ได้ส่งไม่ถูกแตะ ----------------------------------------
select is((public.app_gantt_alerts_sync(gm3_t.short('M3-2')) ->> 'resolved')::integer, 0, 'a part shortage is stored');
select ok(gm3_t.n('SBX-PP-STAFF', 'shortage') = 1 and gm3_t.n('SBX-ST-MGR-M3', 'shortage') = 1 and gm3_t.n('SBX-GR-AMGR', 'shortage') = 1,
  'shortage → PP, the ST head and the head of the job''s department');
select ok(gm3_t.n('SBX-SA-STAFF', 'shortage') = 0 and gm3_t.n('SBX-PK-MGR', 'shortage') = 0 and gm3_t.n('SBX-FT-FM', 'shortage') = 0,
  'not SA, not other heads, not the factory manager');
select is(public.app_gantt_alerts_sync(gm3_t.short(null, 'chemical', array['chemical'])) - 'alerts', '{"notified":0,"resolved":0}'::jsonb,
  'an empty chemical list does not clear a part shortage');
select ok(gm3_t.active('shortage', 'M3-2|part'), 'the part shortage stays');
select is(public.app_gantt_alerts_sync(gm3_t.short(null)) - 'alerts', '{"notified":0,"resolved":1}'::jsonb, 'an empty part list clears it');
select is(gm3_t.n('SBX-PP-STAFF', 'shortage') + gm3_t.n('SBX-PP-STAFF', 'on_time'), 2, 'clearing a shortage sends nothing');

-- 5. กลุ่มเครื่องเกินกำลัง: หัวหน้าแผนกของกลุ่ม + ฝ่ายวางแผน ---------------------------------------------------------------
select set_config('test.over', jsonb_build_object('overload', jsonb_build_array(jsonb_build_object(
  'group', current_setting('test.group'), 'week', gm3_t.monday(1), 'pct', 130.44, 'weeks', 2)))::text, true);
select is((public.app_gantt_alerts_sync(current_setting('test.over')::jsonb) ->> 'resolved')::integer, 0, 'an overloaded group is stored');
select ok(gm3_t.n('SBX-PP-STAFF', 'overload') = 1 and gm3_t.n('SBX-GR-AMGR', 'overload') = 1
          and gm3_t.n('SBX-RB-MGR', 'overload') = 0 and gm3_t.n('SBX-ST-MGR-M3', 'overload') = 0 and gm3_t.n('SBX-SA-STAFF', 'overload') = 0,
  'overload → the head of the group''s department and PP only');
select ok(exists (select 1 from jsonb_array_elements(public.app_gantt_alerts() -> 'alerts') a
                  where a ->> 'kind' = 'overload' and a ->> 'title' like '%เจียร์ M3%' and a ->> 'body' like '%130.4%%'),
  'the alert names the group from the database and the rounded load');

-- 6. คำขอที่ผิด: ปฏิเสธทั้งชุด ----------------------------------------------------------------------------------------------
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.late('NO-SUCH-PI', 2)) $$, 'GANTT_STALE', 'an unknown order');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.late('M3-PI-4', 2)) $$, 'GANTT_STALE', 'an order that is not released');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.late('M3-PI-1', 2, array['RB'])) $$, 'GANTT_INVALID', 'a department that has no job in the order');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.late('M3-PI-1', 2, array['GR', 'GR'])) $$, 'GANTT_INVALID', 'a department twice');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.late('M3-PI-1', 0)) $$, 'GANTT_INVALID', 'zero days late');
select throws_ok($$ select public.app_gantt_alerts_sync('{"late":[{"order":"M3-PI-1","daysLate":1.5}]}'::jsonb) $$, 'GANTT_INVALID', 'a fraction of a day');
select throws_ok($$ select public.app_gantt_alerts_sync('{"late":[{"order":"M3-PI-1","daysLate":2},{"order":"M3-PI-1","daysLate":3}]}'::jsonb) $$, 'GANTT_INVALID',
  'the same order twice');
select throws_ok($$ select public.app_gantt_alerts_sync('{"late":[{"order":"M3-PI-1","daysLate":"3"}]}'::jsonb) $$, 'GANTT_INVALID', 'days as text');
select throws_ok($$ select public.app_gantt_alerts_sync((select jsonb_build_object('late', jsonb_agg(jsonb_build_object('order', 'M3-PI-1', 'daysLate', 1))) from generate_series(1, 2001))) $$,
  'GANTT_INVALID', 'more than 2000 orders');
select throws_ok($$ select public.app_gantt_alerts_sync('{"late":[],"notes":"x"}'::jsonb) $$, 'GANTT_INVALID', 'an unknown key');
select throws_ok($$ select public.app_gantt_alerts_sync('[]'::jsonb) $$, 'GANTT_INVALID', 'not an object');
select throws_ok($$ select public.app_gantt_alerts_sync(null) $$, 'GANTT_INVALID', 'no state');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.short('M3-6')) $$, 'GANTT_STALE', 'a job that has started');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.short('M3-5')) $$, 'GANTT_STALE', 'a job of an order that is not released');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.short('M3-2', 'chemical', array['part'])) $$, 'GANTT_INVALID', 'a source that was not declared');
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.short('M3-2', 'stock', array['stock'])) $$, 'GANTT_INVALID', 'an unknown source');
select throws_ok($$ select public.app_gantt_alerts_sync(jsonb_build_object('shortage', jsonb_build_object('sources', jsonb_build_array('part'), 'items',
                      jsonb_build_array(jsonb_build_object('job', 'M3-2', 'source', 'part', 'plannedStart', gm3_t.iso(interval '40 days'), 'codes', 1))))) $$,
  'GANTT_INVALID', 'a planned start far outside the 3-day window');
select throws_ok($$ select public.app_gantt_alerts_sync('{"overload":[{"group":"not-a-uuid","week":"2027-01-04","pct":120,"weeks":1}]}'::jsonb) $$, 'GANTT_INVALID', 'a group id that is not a uuid');
select throws_ok($$ select public.app_gantt_alerts_sync(jsonb_build_object('overload', jsonb_build_array(jsonb_build_object(
                      'group', gen_random_uuid(), 'week', gm3_t.monday(), 'pct', 120, 'weeks', 1)))) $$, 'GANTT_STALE', 'an unknown group');
select throws_ok($$ select public.app_gantt_alerts_sync(jsonb_build_object('overload', jsonb_build_array(jsonb_build_object(
                      'group', current_setting('test.group'), 'week', to_char(gm3_t.monday()::date + 1, 'YYYY-MM-DD'), 'pct', 120, 'weeks', 1)))) $$,
  'GANTT_INVALID', 'a week that does not start on Monday');
select throws_ok($$ select public.app_gantt_alerts_sync(jsonb_build_object('overload', jsonb_build_array(jsonb_build_object(
                      'group', current_setting('test.group'), 'week', gm3_t.monday(6), 'pct', 120, 'weeks', 1)))) $$,
  'GANTT_INVALID', 'a week beyond the next four');
select throws_ok($$ select public.app_gantt_alerts_sync(jsonb_build_object('overload', jsonb_build_array(jsonb_build_object(
                      'group', current_setting('test.group'), 'week', gm3_t.monday(), 'pct', 100, 'weeks', 1)))) $$,
  'GANTT_INVALID', 'a load of 100% is not an overload');
select throws_ok($$ select public.app_gantt_alerts_sync(jsonb_build_object('overload', jsonb_build_array(jsonb_build_object(
                      'group', current_setting('test.group'), 'week', gm3_t.monday(), 'pct', 120, 'weeks', 5)))) $$,
  'GANTT_INVALID', 'more than four weeks');
-- ธุรกรรมเดียว: ใบ M3-PI-2 ที่ถูกต้องคู่กับกลุ่มเครื่องที่ไม่มี = ไม่มีอะไรถูกเขียน
select throws_ok($$ select public.app_gantt_alerts_sync(gm3_t.late('M3-PI-2', 4) || jsonb_build_object('overload', jsonb_build_array(jsonb_build_object(
                      'group', gen_random_uuid(), 'week', gm3_t.monday(), 'pct', 120, 'weeks', 1)))) $$, 'GANTT_STALE', 'a batch with one bad key is refused');
select ok(gm3_t.active('late', 'M3-PI-2') is null, 'and its valid part was not stored either');
select throws_ok('select count(*) from public.bom_plan_alert_states', '42501', null, 'clients cannot read the state table directly');
select throws_ok('select count(*) from public.bom_plan_alerts', '42501', null, 'nor the alert list');
select throws_ok($$ insert into public.bom_plan_alerts (recipient_id, kind, title) values (current_setting('test.p_sbx_pp_staff')::uuid, 'late', 'ปลอม') $$,
  '42501', null, 'nor write an alert');

-- 7. ย้ายคิว / งานด่วน: หัวหน้าแผนกของงาน ยกเว้นผู้ที่กดเอง ----------------------------------------------------------------
select is(public.app_gantt_plan() -> 'queues' -> 'GR', '["M3-1","M3-2","M3-7"]'::jsonb, 'the GR queue before the move');
select lives_ok($$ select public.app_gantt_save('GR', gm3_t.ver('GR'), array['M3-2', 'M3-1', 'M3-7'], 'M3-2', null, 'ลูกค้าเร่งรับของ') $$, 'the planner moves M3-2 to the front');
select ok(gm3_t.n('SBX-GR-AMGR', 'queue') = 1 and gm3_t.n('SBX-PP-STAFF', 'queue') = 0 and gm3_t.n('SBX-RB-MGR', 'queue') = 0 and gm3_t.n('SBX-GR-STAFF', 'queue') = 0,
  'a queue move → the GR head only (not the planner who moved it)');
select lives_ok($$ select public.app_gantt_save('GR', gm3_t.ver('GR'), array['M3-2', 'M3-1', 'M3-7'], 'M3-2', '{"urgent":true}'::jsonb, 'ลูกค้าขอด่วน') $$,
  'the planner marks M3-2 urgent');
select ok(gm3_t.n('SBX-GR-AMGR', 'urgent') = 1 and gm3_t.n('SBX-PP-STAFF', 'urgent') = 0, 'urgent → the GR head');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select ok(exists (select 1 from jsonb_array_elements(public.app_gantt_alerts() -> 'alerts') a
                  where a ->> 'kind' = 'queue' and a ->> 'title' like '%M3-2%' and a ->> 'body' like '%ลำดับที่ 2 เป็นลำดับที่ 1%' and a ->> 'body' like '%ลูกค้าเร่งรับของ%'),
  'the GR head reads who moved which job from where to where and why');
select ok(exists (select 1 from jsonb_array_elements(public.app_gantt_alerts() -> 'alerts') a where a ->> 'kind' = 'urgent' and a ->> 'title' like '%งานด่วน%'),
  'and the urgent alert');
select lives_ok($$ select public.app_gantt_save('GR', gm3_t.ver('GR'), array['M3-2', 'M3-7', 'M3-1'], 'M3-7', null, 'หัวหน้าสลับเอง') $$, 'the GR head moves a job');
select is(gm3_t.n('SBX-GR-AMGR', 'queue'), 1, 'the head who moved it is not told about the own move');
reset role;
select set_config('test.send_def', pg_get_functiondef('private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)'::regprocedure), true);
create or replace function private.gantt_alert_send(p_test boolean, p_recipients uuid[], p_kind text, p_title text, p_body text,
                                                    p_exclude uuid default null, p_at timestamptz default now(), p_order_pi text default null)
returns integer language plpgsql set search_path = '' as $$ begin raise exception 'gm3 test: sender down'; end $$;
set local role authenticated;
select lives_ok($$ select public.app_gantt_save('GR', gm3_t.ver('GR'), array['M3-2', 'M3-1', 'M3-7'], 'M3-1', null, 'ทดสอบแจ้งเตือนล้ม') $$,
  'a failing alert does not fail the plan save');
reset role;
select ok(exists (select 1 from public.bom_plan_changes c where c.is_test and c.job_no = 'M3-1' and c.field = 'order' and c.reason = 'ทดสอบแจ้งเตือนล้ม'),
  'and the history row is kept');
do $$ begin execute current_setting('test.send_def'); end $$;
select ok(position('raise exception' in pg_get_functiondef('private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)'::regprocedure)) = 0
          and (select p.prosecdef from pg_proc p where p.oid = 'private.gantt_alert_send(boolean,uuid[],text,text,text,uuid,timestamptz,text)'::regprocedure),
  'the real sender is back');
set local role authenticated;
select is((public.app_gantt_alerts_sync('{"late": []}'::jsonb) ->> 'resolved')::integer, 0, 'a department head may send the state too (BOM reader)');

-- 8. ผู้ไม่มีสิทธิ์ ---------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select ok((public.app_gantt_alerts() ->> 'test')::boolean and jsonb_array_length(public.app_gantt_alerts() -> 'alerts') = 2,
  'SA staff read their own list (late + back on time)');
select throws_ok($$ select public.app_gantt_alerts_sync('{"late": []}'::jsonb) $$, 'BOM_FORBIDDEN', 'SA staff cannot send the state (no capacity data, not a BOM reader)');
select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid);
select throws_ok($$ select public.app_gantt_alerts_sync('{"late": []}'::jsonb) $$, 'BOM_FORBIDDEN', 'IT staff cannot send the state');
select throws_ok($$ select public.app_gantt_alerts() $$, 'BOM_FORBIDDEN', 'nor read alerts');

-- ใบที่ยังเลยกำหนดตอนสรุปเช้า (M3-PI-2 · แผนกที่ทำให้ช้า: ไม่ระบุ)
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select ok((public.app_gantt_alerts_sync(gm3_t.late('M3-PI-2', 4)) ->> 'notified')::integer >= 2, 'another late order for the morning summary');
select is(gm3_t.notes()::text, current_setting('test.notes'), 'test mode wrote nothing to public.notifications');

-- 9. สรุป 08:30 (pg_cron · ไม่มี session) ---------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select ok(auth.uid() is null, 'the summary runs like pg_cron: no JWT, no user');
delete from public.company_holidays where holiday_date in ('2027-01-03', '2027-01-04', '2027-01-05');
select ok(private.gantt_alert_summary('2027-01-04 01:30:00+00') >= 5, 'Monday 08:30: one summary per recipient with something open');
select ok(gm3_t.n('SBX-FT-FM', 'summary') = 1 and gm3_t.n('SBX-MGT-GM', 'summary') = 1 and gm3_t.n('SBX-PP-STAFF', 'summary') = 1
          and gm3_t.n('SBX-SA-STAFF', 'summary') = 1 and gm3_t.n('SBX-GR-AMGR', 'summary') = 1,
  'factory manager, general manager, PP, SA and the GR head get the summary');
select ok(gm3_t.n('SBX-RB-MGR', 'summary') = 0 and gm3_t.n('SBX-ST-MGR-M3', 'summary') = 0 and gm3_t.n('SBX-GR-STAFF', 'summary') = 0,
  'heads with nothing open and staff get none');
select ok((select a.title like 'สรุปแผนผลิตเช้านี้: ใบเลยกำหนด 1 ใบ' and a.body like '%M3-PI-2%' and a.created_at = '2027-01-04 01:30:00+00'
           from public.bom_plan_alerts a where a.recipient_id = current_setting('test.p_sbx_sa_staff')::uuid and a.kind = 'summary'),
  'SA sees only the late order');
select ok((select a.title like '%ใบเลยกำหนด 1 ใบ%' and a.title like '%เครื่องเกินกำลัง 1 กลุ่ม%' and a.body like '%เจียร์ M3%'
           from public.bom_plan_alerts a where a.recipient_id = current_setting('test.p_sbx_ft_fm')::uuid and a.kind = 'summary'),
  'the factory manager sees everything open');
select is(private.gantt_alert_summary('2027-01-04 02:00:00+00'), 0, 'a second run the same day sends nothing');
-- ใบที่ปิดหลังรอบส่งสถานะล่าสุด (สถานะยัง active เพราะยังไม่มีใครเปิดหน้า) ไม่อยู่ในสรุปวันถัดไป · กลุ่มเครื่องที่ปิดใช้ก็เช่นกัน
update public.bom_orders set status = 'cancelled' where is_test and pi_no = 'M3-PI-2';
update public.bom_machine_groups set active = false where is_test and id = current_setting('test.group')::uuid;
select ok(private.gantt_alert_summary('2027-01-05 01:30:00+00') = 0
          and not exists (select 1 from public.bom_plan_alerts a where a.kind = 'summary' and a.created_at = '2027-01-05 01:30:00+00'),
  'Tuesday: the late order was cancelled and the group switched off, so nobody gets a summary');
update public.bom_orders set status = 'released' where is_test and pi_no = 'M3-PI-2';
update public.bom_machine_groups set active = true where is_test and id = current_setting('test.group')::uuid;
select is(private.gantt_alert_summary('2027-01-03 01:30:00+00'), 0, 'Sunday has no summary');
select is(gm3_t.notes()::text, current_setting('test.notes'), 'the test-mode summary wrote nothing to public.notifications');

-- 10. ช่องทางจริงปิดจนเปิดใช้ BOM จริง · ผู้รับจริงข้ามบัญชีที่ไม่ active / บัญชีทดสอบ ----------------------------------------------
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active) values
  ('8f750000-0000-0000-0000-000000000201', 'GM3-PP-REAL', 'Pp', 'Real', 'gm3-pp-real@test.local', 'Planner',
   (select id from public.departments where code = 'PP'), (select id from public.roles where code = 'staff'), '8f750000-0000-0000-0000-000000000002', true),
  ('8f750000-0000-0000-0000-000000000202', 'GM3-PP-GONE', 'Pp', 'Gone', 'gm3-pp-gone@test.local', 'Planner',
   (select id from public.departments where code = 'PP'), (select id from public.roles where code = 'staff'), null, false);
select ok('8f750000-0000-0000-0000-000000000201'::uuid = any (private.gantt_alert_people(false, 'pp'))
          and not ('8f750000-0000-0000-0000-000000000202'::uuid = any (private.gantt_alert_people(false, 'pp')))
          and not (current_setting('test.p_sbx_pp_staff')::uuid = any (private.gantt_alert_people(false, 'pp'))),
  'real recipients: active employees only, never an inactive or a test account');
select ok(current_setting('test.p_sbx_pp_staff')::uuid = any (private.gantt_alert_people(true, 'pp'))
          and not ('8f750000-0000-0000-0000-000000000201'::uuid = any (private.gantt_alert_people(true, 'pp'))),
  'test recipients: test accounts only');
select is(private.gantt_alert_send(false, array['8f750000-0000-0000-0000-000000000201'::uuid], 'late', 'ทดสอบ', 'ทดสอบ'), 0,
  'the real channel sends nothing while BOM is test mode only');
select is(gm3_t.notes()::text, current_setting('test.notes'), 'so no row in public.notifications');
select set_config('test.open_def', pg_get_functiondef('private.bom_real_open()'::regprocedure), true);
create or replace function private.bom_real_open() returns boolean language sql stable set search_path = '' as $$ select true $$;
select is(private.gantt_alert_send(false, array['8f750000-0000-0000-0000-000000000201'::uuid], 'late', 'ใบสั่งผลิต GM3 จะเสร็จช้ากว่ากำหนดส่งคลัง', 'ทดสอบ'), 1,
  'after go-live the real channel writes one notification');
select ok((select n.action_url = '/pp/gantt' and n.kind = 'event' and n.email_status = 'skipped' and n.push_status = 'pending'
           from public.notifications n where n.recipient_id = '8f750000-0000-0000-0000-000000000201' and n.title like 'ใบสั่งผลิต GM3%'),
  'an immediate alert = bell + push, no email');
select is(private.gantt_alert_send(false, array['8f750000-0000-0000-0000-000000000201'::uuid], 'summary', 'สรุปแผนผลิตเช้านี้: ทดสอบ', 'ทดสอบ'), 1, 'and the summary too');
select ok((select n.action_url = '/pp/gantt' and n.email_status = 'pending' and n.push_status = 'skipped'
           from public.notifications n where n.recipient_id = '8f750000-0000-0000-0000-000000000201' and n.title like 'สรุปแผนผลิต%'),
  'the summary = bell + email, no push');
select is(private.gantt_alert_send(false, array['8f750000-0000-0000-0000-000000000201'::uuid], 'late', 'ทดสอบผู้กดเอง', 'ทดสอบ', '8f750000-0000-0000-0000-000000000201'), 0,
  'never to the person who acted');
do $$ begin execute current_setting('test.open_def'); end $$;
select ok(not private.bom_real_open(), 'BOM is back to test mode only');
select set_config('request.jwt.claims', '{"sub":"8f750000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 11. ล้างข้อมูลทดสอบ ----------------------------------------------------------------------------------------------------
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select public.app_sandbox_purge_bom() $$, 'the admin purges the BOM test data');
reset role;
select ok(not exists (select 1 from public.bom_plan_alerts where is_test) and not exists (select 1 from public.bom_plan_alert_states where is_test),
  'the purge removes the test alerts and states');

select * from finish();
rollback;
