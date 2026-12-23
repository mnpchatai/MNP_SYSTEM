-- เวลาทำงานและ OT ของงานที่ได้รับมอบ (20270306010000_bom_work_overtime.sql)
-- กติกาเวลา (พักเที่ยง · หยุดเอง 17:00 · OT หลัง 17:00 · เที่ยงคืน) · startGrOt · confirmGrOt ก่อนทำและหลังทำ · สิทธิ์
-- นาฬิกางานของเทสต์: private.bom_work_now() อ่าน test.clock (HH:MM ของวันนี้ตามเวลาไทย · o_t.at)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ----------------------------------------------------------------------------------------------------------------
select ok(array['startGrOt', 'confirmGrOt', 'closeGrAssignment'] <@ private.bom_client_actions() and array['startGrOt', 'confirmGrOt', 'closeGrAssignment'] <@ private.bom_staff_actions(),
  'both actions are on both lists');
select is(private.bom_gr_section('startGrOt') || '/' || private.bom_gr_section('confirmGrOt'), 'grAssignments/grAssignments', 'they go in the grAssignments section');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('bom_work_now', 'bom_work_end', 'bom_work_split', 'bom_gr_confirm_ot', 'bom_gr_work_accrue', 'bom_gr_save_work')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'clients cannot call the helpers');
select is((select count(*)::integer from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('bom_work_now', 'bom_work_end', 'bom_work_split', 'bom_gr_confirm_ot', 'bom_gr_work_accrue', 'bom_gr_save_work')
      and p.proconfig @> array['search_path=""']), 6, 'all have an empty search_path');
select is((select count(*)::integer from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('bom_gr_confirm_ot', 'bom_gr_work_accrue', 'bom_gr_save_work') and p.prosecdef), 3, 'the writers are security definer');

-- 2. กติกาเวลา ----------------------------------------------------------------------------------------------------------------------
create function pg_temp.sp(p_since text, p_to text, p_ot boolean, p_from text default null) returns text language sql as $$
  select s.normal_sec || '/' || s.ot_sec from private.bom_work_split((p_since || '+07')::timestamptz, (coalesce(p_from, p_since) || '+07')::timestamptz, (p_to || '+07')::timestamptz, p_ot) s
$$;
select is(pg_temp.sp('2026-12-23 09:26', '2026-12-23 11:04:25', false), '5905/0', 'a morning counts to the second');
select is(pg_temp.sp('2026-12-23 11:00', '2026-12-23 14:00', false), '7200/0', 'the lunch hour is taken out');
select is(pg_temp.sp('2026-12-23 12:10', '2026-12-23 12:50', false), '0/0', 'nothing counts inside lunch');
select is(pg_temp.sp('2026-12-23 16:00', '2026-12-24 08:00', false), '3600/0', 'a forgotten pause stops at 17:00');
select is(pg_temp.sp('2026-12-23 16:00', '2026-12-23 18:30', true), '3600/5400', 'with OT on, the time after 17:00 is OT');
select is(pg_temp.sp('2026-12-23 17:05', '2026-12-24 08:00', true), '0/24900', 'OT stops at midnight');
select is(pg_temp.sp('2026-12-27 08:00', '2026-12-27 17:00', false), '28800/0', 'Sunday 08:00-17:00 is ordinary time');
select is(pg_temp.sp('2026-12-23 16:00', '2026-12-23 18:30', true, '2026-12-23 17:30'), '0/3600', 'billing counts only from the last submit');
select is(pg_temp.sp('2026-12-23 08:00', '2026-12-24 08:00', false, '2026-12-23 19:00'), '0/0', 'a submit after the stop leaves nothing to bill');

create or replace function private.bom_work_now() returns timestamptz language sql stable set search_path = '' as $$
  select ((now() at time zone 'Asia/Bangkok')::date + current_setting('test.clock')::interval) at time zone 'Asia/Bangkok'
$$;
select set_config('test.clock', '09:00', true);

-- 3. บัญชีทดสอบและตัวช่วยของเทสต์ -------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8ed30000-0000-0000-0000-000000000001', 'grot-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8ed30000-0000-0000-0000-000000000101', 'GROT-ADMIN', 'Grot', 'Admin', 'grot-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8ed30000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select set_config('test.today', to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD'), true);

create schema o_t;
grant usage on schema o_t to authenticated;
create function o_t.ver() returns bigint language sql stable as $$ select (public.app_bom_master() ->> 'version')::bigint $$;
create function o_t.save(p_changes jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(p_changes, o_t.ver(), p_action)
$$;
create function o_t.gr(p_section text, p_rows jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(jsonb_build_object(p_section, jsonb_build_object('upsert', p_rows)), o_t.ver(), p_action)
$$;
create function o_t.uid(p_n integer) returns text language sql immutable as $$ select '00000000-0000-4000-8000-' || lpad(p_n::text, 12, '0') $$;
create function o_t.order_row(p_no text) returns jsonb language sql stable as $$
  select o from jsonb_array_elements(public.app_bom_master() -> 'orders') o where o ->> 'id' = p_no
$$;
create function o_t.assign(p_n integer, p_step text, p_worker text, p_qty integer) returns jsonb language sql volatile as $$
  select o_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', o_t.uid(p_n), 'jobId', 'JOB-W-GR', 'stepCode', p_step,
                                                   'workerId', current_setting('test.p_' || p_worker), 'perHour', 10, 'qty', p_qty)), 'assignGrWork')
$$;
-- แถวคำสั่งของเวลาทำงาน: { id } (+ ส่วนที่ต่าง)
create function o_t.act(p_action text, p_n integer, p_extra jsonb default '{}'::jsonb) returns jsonb language sql volatile as $$
  select o_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', o_t.uid(p_n)) || p_extra), p_action)
$$;
create function o_t.submit(p_n integer, p_rec integer, p_extra jsonb) returns jsonb language sql volatile as $$
  select o_t.act('submitGrWork', p_n, jsonb_build_object('recordId', o_t.uid(p_rec), 'good', 1, 'reject', 0, 'reason', '', 'note', '') || p_extra)
$$;
create function o_t.asg(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grAssignments') r where r ->> 'id' = o_t.uid(p_n)
$$;
create function o_t.rec(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grRecords') r where r ->> 'id' = o_t.uid(p_n)
$$;
create function o_t.job() returns jsonb language sql stable as $$
  select j from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-W-GR'
$$;
-- เพิ่มผลตรง (addGrRecord) ของพนักงาน GR
create function o_t.add(p_n integer, p_step text) returns jsonb language sql volatile as $$
  select o_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', o_t.uid(p_n), 'jobId', 'JOB-W-GR', 'stepCode', p_step, 'workDate', current_setting('test.today'),
                                                 'workerId', current_setting('test.p_sbx_gr_staff'), 'hours', 1, 'people', 1, 'good', 1, 'reject', 0, 'reason', '', 'note', '')), 'addGrRecord')
$$;
create function o_t.edit(p_n integer, p_extra jsonb) returns jsonb language sql volatile as $$
  select o_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', o_t.uid(p_n), 'stepCode', r ->> 'stepCode', 'workDate', r ->> 'workDate', 'workerId', r ->> 'workerId',
                                                 'hours', r -> 'hours', 'people', r -> 'people', 'good', r -> 'good', 'reject', r -> 'reject',
                                                 'reason', coalesce(r ->> 'reason', ''), 'note', r ->> 'note', 'editReason', 'นับผิด') || p_extra), 'editGrRecord')
  from (select o_t.rec(p_n) as r) x
$$;
-- จำลองเวลาที่ผ่านไป: ย้อนจุดเริ่มของช่วงที่กำลังทำ p_min นาที (เจ้าของเทสต์เขียนตรง)
create function o_t.rewind(p_n integer, p_min integer) returns void language sql volatile security definer as $$
  update public.bom_gr_assignments set run_since = run_since - make_interval(mins => p_min), bill_from = bill_from - make_interval(mins => p_min) where id = o_t.uid(p_n)::uuid;
  update public.bom_master_state set version = version + 1 where is_test;
$$;
create function o_t.done(p_n integer) returns integer language sql stable security definer as $$ select private.bom_gr_assigned_done(o_t.uid(p_n)::uuid) $$;
create function o_t.log_len(p_n integer) returns integer language sql stable security definer as $$
  select jsonb_array_length(work_log) from public.bom_gr_assignments where id = o_t.uid(p_n)::uuid $$;

-- 4. ข้อมูลตั้งต้น: ใบ 251215-26101 ปล่อยผลิต งาน GR (SE-W) ขั้น GR-04 / GR-09 / GR-06 (แผน 10) ------------------------------------------
create function pg_temp.at(p text) returns void language sql as $$ select set_config('test.clock', p, true) $$;
create function o_t.day(p_n integer) returns jsonb language sql stable as $$
  select d from jsonb_array_elements(o_t.asg(p_n) -> 'otDays') d where d ->> 'date' = current_setting('test.today')
$$;
create function o_t.confirm(p_n integer, p_day text default current_setting('test.today')) returns jsonb language sql volatile as $$
  select o_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', o_t.uid(p_n), 'workDate', p_day)), 'confirmGrOt')
$$;
grant execute on all functions in schema o_t to authenticated;

select set_config('request.jwt.claims', '{"sub":"8ed30000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.app_bom_save_master('{"grAssignments":{"upsert":[{}]}}'::jsonb, 0, 'startGrWork') $$, 'BOM_TEST_MODE_ONLY', 'outside test mode nobody starts GR work');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.ord', '{"id":"X","customer":"ACME","country":"TH","orderType":"SA","orderedAt":1762387200000,"whDue":1765065600000,"due":{"RB":1763000000000,"PK":1764000000000},"dueDefaults":["RB"],"revision":0,"status":"draft","items":[{"fgCode":"FG-W","qty":10,"colorSet":"A","note":""}],"explosion":[{"itemCode":"FG-W","kind":"FG","level":0,"fgQty":10,"required":10},{"itemCode":"SE-W","kind":"SE","level":1,"fgQty":10,"required":10,"parentCode":"FG-W"},{"itemCode":"RB-W","kind":"RB","level":2,"fgQty":10,"required":40,"parentCode":"SE-W"}],"explodedAt":null,"stockCounts":{},"note":""}', true);
select set_config('test.job', '{"id":"X","orderId":"X","dept":"GR","itemCode":"SE-W","name":"งานทดสอบเวลา","kind":"SE","uom":"pcs","qtyPlanned":10,"qtyRequired":10,"stockCounted":null,"qtyDone":0,"qtyReject":0,"dueAt":1764201600000,"status":"queued","externalRef":null,"fgCodes":["FG-W"],"reports":[]}', true);
select o_t.save('{"items":{"upsert":[
  {"code":"FG-W","kind":"FG","name":"สินค้า W","ownerDept":"PK","uom":"set"},
  {"code":"SE-W","kind":"SE","name":"ชิ้นยาง W","ownerDept":"GR","uom":"pcs"},
  {"code":"RB-W","kind":"RB","name":"เส้นยาง W","ownerDept":"RB","uom":"pcs","rubber":{"compound":"CP-1","color":"BK01","lengthMm":1000}}]}}'::jsonb, 'importFlat');
select o_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ord')::jsonb || '{"id":"251215-26101"}'::jsonb))), 'createOrder');
select o_t.save(jsonb_build_object(
  'orders', jsonb_build_object('upsert', jsonb_build_array(o_t.order_row('251215-26101') || '{"status":"released"}'::jsonb)),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.job')::jsonb || '{"id":"JOB-W-GR","orderId":"251215-26101"}'::jsonb))), 'releaseOrder');
select lives_ok($$ select o_t.gr('grPlans', jsonb_build_array(jsonb_build_object('jobId', 'JOB-W-GR', 'steps', '[{"code":"GR-04","qtyTarget":10},{"code":"GR-09","qtyTarget":10},{"code":"GR-06","qtyTarget":10}]'::jsonb)), 'setGrJobSteps') $$,
  'the planner sets the GR steps');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select o_t.assign(1, 'GR-04', 'sbx_gr_staff', 6) $$, 'the GR head assigns the cutting to the worker (6 pieces)');
select lives_ok($$ select o_t.assign(2, 'GR-09', 'sbx_gr_staff', 3) $$, 'and the drilling (3 pieces)');
select lives_ok($$ select o_t.assign(3, 'GR-06', 'sbx_gr_staff', 4) $$, 'and the grinding (4 pieces)');


-- 5. หยุดเองที่ 17:00 · เริ่มหลัง 17:00 = OT ---------------------------------------------------------------------------------------------
select is((o_t.asg(1) ->> 'runOt') || '/' || (o_t.asg(1) -> 'otDays')::text, 'false/[]', 'the snapshot carries the OT fields');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select o_t.act('startGrOt', 1) $$, 'BOM_INVALID_TRANSITION', 'no OT before the work starts');
select pg_temp.at('16:00');
select lives_ok($$ select o_t.act('startGrWork', 1) $$, 'the worker starts at 16:00');
select throws_ok($$ select o_t.act('startGrWork', 1) $$, 'BOM_INVALID_TRANSITION', 'it is running');
select pg_temp.at('18:00');
select throws_ok($$ select o_t.act('startGrOt', 1) $$, 'BOM_INVALID_TRANSITION', 'the clock stopped at 17:00, so OT cannot be switched on afterwards');
select lives_ok($$ select o_t.act('startGrWork', 1) $$, 'starting again at 18:00 is allowed');
select is((o_t.asg(1) ->> 'workedSec') || '/' || (o_t.asg(1) ->> 'runOt'), '3600/true', 'only the hour to 17:00 was kept and the new period is OT');
select pg_temp.at('18:30');
select lives_ok($$ select o_t.submit(1, 201, '{"good":1}'::jsonb) $$, 'the worker submits');
select is(o_t.rec(201) ->> 'hours', '1.5', 'the record has 1 hour + 30 minutes of OT');
select pg_temp.at('19:00');
select lives_ok($$ select o_t.act('pauseGrWork', 1) $$, 'and pauses at 19:00');
select is((o_t.asg(1) ->> 'workedSec') || '/' || (o_t.asg(1) ->> 'unbilledSec') || '/' || (o_t.asg(1) ->> 'runOt') || '/' || (o_t.day(1) ->> 'sec'), '7200/1800/false/3600', 'one hour of OT, half an hour still to bill');
select ok(o_t.day(1) ->> 'confirmedAt' is null, 'it waits for the head');

-- 6. ยืนยันหลังทำ · สิทธิ์ ---------------------------------------------------------------------------------------------------------------
select throws_ok($$ select o_t.confirm(1) $$, 'BOM_FORBIDDEN', 'the worker cannot confirm their own OT');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select o_t.confirm(1) $$, 'BOM_FORBIDDEN', 'nor the head of another department');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select o_t.confirm(1, '2020-01-01') $$, 'BOM_INVALID_TRANSITION', 'a day without OT takes no confirmation');
select throws_ok($$ select o_t.confirm(1, 'yesterday!') $$, 'BOM_INVALID_GR', 'the day must be a date');
select throws_ok($$ select o_t.act('startGrOt', 1) $$, 'BOM_FORBIDDEN', 'the head cannot switch OT on for the worker');
select throws_ok($$ select o_t.gr('grAssignments', '[]'::jsonb, 'confirmGrOt') $$, null, null, 'an empty request is refused');
select lives_ok($$ select o_t.confirm(1) $$, 'the GR head confirms the OT after the work');
select is((o_t.day(1) ->> 'sec') || '/' || (o_t.day(1) ->> 'confirmedBy'), '3600/' || current_setting('test.n_sbx_gr_amgr'), 'confirmed, with who did it');

-- 7. ยืนยันก่อนทำ · เปิด OT ก่อน 17:00 · ฝ่ายวางแผนยืนยันได้ ---------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select pg_temp.at('15:00');
select lives_ok($$ select o_t.confirm(2) $$, 'a planner confirms before the work');
select is((o_t.day(2) ->> 'sec') || '/' || (o_t.day(2) ->> 'confirmedBy'), '0/' || current_setting('test.n_sbx_pp_staff'), 'kept with no OT yet');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select pg_temp.at('16:30');
select lives_ok($$ select o_t.act('startGrWork', 2) $$, 'the worker starts at 16:30');
select lives_ok($$ select o_t.act('startGrOt', 2) $$, 'and switches OT on');
select throws_ok($$ select o_t.act('startGrOt', 2) $$, 'BOM_INVALID_TRANSITION', 'once');
select pg_temp.at('17:45');
select lives_ok($$ select o_t.act('startGrWork', 3) $$, 'starting another job pauses it at 17:45');
select is((o_t.asg(2) ->> 'workedSec') || '/' || (o_t.day(2) ->> 'sec') || '/' || (o_t.day(2) ->> 'confirmedBy'), '4500/2700/' || current_setting('test.n_sbx_pp_staff'), 'the clock ran through 17:00 and the earlier confirmation holds');

-- 8. ลืมพัก OT: หยุดเองเที่ยงคืน และหัวหน้ายืนยันได้แม้พนักงานยังไม่ปิดช่วง ------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select pg_temp.at('32:00');
select lives_ok($$ select o_t.confirm(3) $$, 'the next morning the head confirms the OT of a clock nobody paused');
select is((o_t.asg(3) ->> 'workedSec') || '/' || (o_t.day(3) ->> 'sec') || '/' || coalesce(o_t.asg(3) ->> 'runSince', 'null'), '22500/22500/null', 'counted to midnight and closed');

-- 9. กด ทำ OT แล้วมีผลทั้งวันกับทุกงานของคนนั้น · เริ่มหลังเที่ยงคืน = เวลาปกติ ---------------------------------------------------------------------
reset role;
create or replace function private.bom_work_now() returns timestamptz language sql stable set search_path = '' as $$
  select ((now() at time zone 'Asia/Bangkok')::date + 7 + current_setting('test.clock')::interval) at time zone 'Asia/Bangkok'
$$;
select set_config('test.today', to_char((now() at time zone 'Asia/Bangkok')::date + 7, 'YYYY-MM-DD'), true);
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select pg_temp.at('00:10');
select lives_ok($$ select o_t.act('startGrWork', 2) $$, 'the worker starts after midnight');
select set_config('test.before', o_t.asg(2) ->> 'workedSec', true);
select pg_temp.at('02:10');
select lives_ok($$ select o_t.act('pauseGrWork', 2) $$, 'and pauses two hours later');
select is(((o_t.asg(2) ->> 'workedSec')::integer - current_setting('test.before')::integer) || '/' || coalesce(o_t.day(2)::text, 'none'), '7200/none', 'midnight to 08:00 is ordinary time');
select pg_temp.at('16:00');
select lives_ok($$ select o_t.act('startGrWork', 2) $$, 'they start again at 16:00');
select lives_ok($$ select o_t.act('startGrOt', 2) $$, 'switch OT on');
select is((o_t.day(2) ->> 'sec') || '/' || (o_t.day(2) ->> 'on') || '/' || coalesce(o_t.day(2) ->> 'confirmedAt', 'null'), '0/true/null', 'the choice is kept for the day');
select pg_temp.at('16:30');
select lives_ok($$ select o_t.act('startGrWork', 3) $$, 'and move to another job before 17:00');
select is(o_t.asg(3) ->> 'runOt', 'true', 'which keeps running after 17:00 without pressing again');
select pg_temp.at('16:40');
select lives_ok($$ select o_t.act('pauseGrWork', 3) $$, 'a pause');
select pg_temp.at('16:50');
select lives_ok($$ select o_t.act('startGrWork', 3) $$, 'and a restart before 17:00');
select set_config('test.before', o_t.asg(3) ->> 'workedSec', true);
select pg_temp.at('19:00');
select lives_ok($$ select o_t.act('pauseGrWork', 3) $$, 'they stop at 19:00');
select is(((o_t.asg(3) ->> 'workedSec')::integer - current_setting('test.before')::integer) || '/' || (o_t.day(3) ->> 'sec'), '7800/7200', 'both hours after 17:00 are OT');

-- 10. OT ของหัวหน้าแผนก: ผู้จัดการโรงงานเท่านั้นยืนยันได้ ------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select o_t.assign(4, 'GR-04', 'sbx_gr_amgr', 2) $$, 'the GR head takes a task');
select is((o_t.asg(4) ->> 'workerHead') || '/' || (o_t.asg(3) ->> 'workerHead'), 'true/false', 'the snapshot says whose OT needs the factory manager');
select lives_ok($$ select o_t.act('startGrWork', 4) $$, 'and works after 17:00');
select pg_temp.at('20:00');
select lives_ok($$ select o_t.act('pauseGrWork', 4) $$, 'for an hour');
select throws_ok($$ select o_t.confirm(4) $$, 'BOM_FORBIDDEN', 'the head cannot confirm their own OT');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select o_t.confirm(4) $$, 'BOM_FORBIDDEN', 'nor can a planner');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_afm')::uuid);
select throws_ok($$ select o_t.confirm(4) $$, 'BOM_FORBIDDEN', 'nor the assistant factory manager');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select lives_ok($$ select o_t.confirm(4) $$, 'the factory manager confirms it');
select is((o_t.day(4) ->> 'sec') || '/' || (o_t.day(4) ->> 'confirmedBy'), '3600/' || current_setting('test.n_sbx_ft_fm'), 'with who did it');
select lives_ok($$ select o_t.confirm(3) $$, 'and may confirm a worker too');

reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::integer from public.bom_gr_assignments where not is_test), 0, 'no real data was written');
select * from finish();
rollback;
