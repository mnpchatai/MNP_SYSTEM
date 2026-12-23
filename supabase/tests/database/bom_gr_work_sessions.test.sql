-- เริ่มงาน / พักงาน / ส่งงาน / ยืนยันปิด ของงาน GR ที่ได้รับมอบ (20270303010000_bom_gr_work_sessions.sql)
-- โครงสร้าง / สิทธิ์ · startGrWork pauseGrWork submitGrWork (ผู้ทำของแถวเท่านั้น · ส่งได้หลังเริ่ม · ชั่วโมงจากเวลาเริ่มถึงพัก · ทีละงาน)
-- · ส่งครบยอด = หยุดนับเวลา รอยืนยันปิด · closeGrAssignment (หัวหน้า GR / ฝ่ายวางแผน · เฉพาะที่ส่งครบ) · ยกเลิกขณะนับเวลา = หยุดนับ
-- · พนักงาน GR เพิ่มผลตรงไม่ได้ (BOM_GR_START_FIRST) และแก้ชั่วโมงเองไม่ได้ (BOM_GR_HOURS_LOCKED)
-- now() คงที่ตลอดธุรกรรมของเทสต์: เวลาที่ผ่านไปจำลองด้วยการย้อน run_since / bill_from ในนามเจ้าของเทสต์ (w_t.rewind)
-- ข้อควรระวัง: อ่านตารางตรงในนาม authenticated = 42501 ทั้งไฟล์ล้ม · อ่านด้วยฟังก์ชัน security definer ของเทสต์หรือ snapshot
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
-- นาฬิกางานตายตัว 11:30 ของวันนี้ (20270306010000): ผลไม่ขึ้นกับเวลาที่รันเทสต์ (พักเที่ยง / 17:00 / เที่ยงคืน)
create or replace function private.bom_work_now() returns timestamptz language sql stable set search_path = '' as $$
  select ((now() at time zone 'Asia/Bangkok')::date + time '11:30') at time zone 'Asia/Bangkok'
$$;

-- 1. โครงสร้าง สิทธิ์ และรายการ action -------------------------------------------------------------------------------------------
select is((select count(*)::integer from information_schema.columns where table_schema = 'public' and table_name = 'bom_gr_assignments'
             and column_name in ('run_since', 'bill_from', 'worked_sec', 'unbilled_sec', 'started_at', 'submit_record', 'closed_by', 'closed_at', 'work_log')), 9,
  'the assignment rows carry the work clock and the close');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_gr_assignments'::regclass and c.conname = 'bom_gr_assignments_status_check'
                  and pg_get_constraintdef(c.oid) like '%closed%' and pg_get_constraintdef(c.oid) like '%cancelled%'),
  'the status takes closed and keeps the earlier values');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_gr_assignments'::regclass and c.conname = 'bom_gr_assignments_run_check'),
  'only an open assignment can run');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
                      where has_table_privilege(r.role, 'public.bom_gr_assignments', p.priv)),
  'still no direct table privilege');
select ok(array['startGrWork', 'pauseGrWork', 'submitGrWork', 'closeGrAssignment', 'assignGrWork', 'cancelGrAssignment', 'addGrRecord'] <@ private.bom_client_actions()
      and array['startGrWork', 'pauseGrWork', 'submitGrWork', 'closeGrAssignment', 'assignGrWork', 'cancelGrAssignment', 'addGrRecord'] <@ private.bom_staff_actions(),
  'the four actions are on both lists and the earlier ones stay');
select is(private.bom_gr_section('submitGrWork') || '/' || private.bom_gr_section('startGrWork') || '/' || private.bom_gr_section('pauseGrWork') || '/' || private.bom_gr_section('closeGrAssignment'),
  'grAssignments/grAssignments/grAssignments/grAssignments', 'they go in the grAssignments section');
select is((select count(*)::integer from pg_proc p where p.oid in ('private.bom_gr_save_work(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
            'private.bom_gr_work_accrue(uuid)'::regprocedure, 'private.bom_gr_assigned_done(uuid)'::regprocedure) and p.prosecdef and p.proconfig @> array['search_path=""']), 3,
  'the new and replaced helpers are security definer with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('bom_gr_save_work', 'bom_gr_work_accrue', 'bom_gr_assigned_done')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'clients cannot call them directly');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('private.bom_records(bigint)'::regprocedure, 'private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure)),
  'the patched functions keep security definer and the empty search_path');
select ok((select p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'private.bom_gr_section(text)'::regprocedure),
  'the patched section map keeps the empty search_path');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');

-- 2. บัญชีทดสอบและตัวช่วยของเทสต์ -------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8ed20000-0000-0000-0000-000000000001', 'grws-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8ed20000-0000-0000-0000-000000000101', 'GRWS-ADMIN', 'Grws', 'Admin', 'grws-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8ed20000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select set_config('test.today', to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD'), true);

create schema w_t;
grant usage on schema w_t to authenticated;
create function w_t.ver() returns bigint language sql stable as $$ select (public.app_bom_master() ->> 'version')::bigint $$;
create function w_t.save(p_changes jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(p_changes, w_t.ver(), p_action)
$$;
create function w_t.gr(p_section text, p_rows jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(jsonb_build_object(p_section, jsonb_build_object('upsert', p_rows)), w_t.ver(), p_action)
$$;
create function w_t.uid(p_n integer) returns text language sql immutable as $$ select '00000000-0000-4000-8000-' || lpad(p_n::text, 12, '0') $$;
create function w_t.order_row(p_no text) returns jsonb language sql stable as $$
  select o from jsonb_array_elements(public.app_bom_master() -> 'orders') o where o ->> 'id' = p_no
$$;
create function w_t.assign(p_n integer, p_step text, p_worker text, p_qty integer) returns jsonb language sql volatile as $$
  select w_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', w_t.uid(p_n), 'jobId', 'JOB-W-GR', 'stepCode', p_step,
                                                   'workerId', current_setting('test.p_' || p_worker), 'perHour', 10, 'qty', p_qty)), 'assignGrWork')
$$;
-- แถวคำสั่งของเวลาทำงาน: { id } (+ ส่วนที่ต่าง)
create function w_t.act(p_action text, p_n integer, p_extra jsonb default '{}'::jsonb) returns jsonb language sql volatile as $$
  select w_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', w_t.uid(p_n)) || p_extra), p_action)
$$;
create function w_t.submit(p_n integer, p_rec integer, p_extra jsonb) returns jsonb language sql volatile as $$
  select w_t.act('submitGrWork', p_n, jsonb_build_object('recordId', w_t.uid(p_rec), 'good', 1, 'reject', 0, 'reason', '', 'note', '') || p_extra)
$$;
create function w_t.asg(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grAssignments') r where r ->> 'id' = w_t.uid(p_n)
$$;
create function w_t.rec(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grRecords') r where r ->> 'id' = w_t.uid(p_n)
$$;
create function w_t.job() returns jsonb language sql stable as $$
  select j from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-W-GR'
$$;
-- เพิ่มผลตรง (addGrRecord) ของพนักงาน GR
create function w_t.add(p_n integer, p_step text) returns jsonb language sql volatile as $$
  select w_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', w_t.uid(p_n), 'jobId', 'JOB-W-GR', 'stepCode', p_step, 'workDate', current_setting('test.today'),
                                                 'workerId', current_setting('test.p_sbx_gr_staff'), 'hours', 1, 'people', 1, 'good', 1, 'reject', 0, 'reason', '', 'note', '')), 'addGrRecord')
$$;
create function w_t.edit(p_n integer, p_extra jsonb) returns jsonb language sql volatile as $$
  select w_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', w_t.uid(p_n), 'stepCode', r ->> 'stepCode', 'workDate', r ->> 'workDate', 'workerId', r ->> 'workerId',
                                                 'hours', r -> 'hours', 'people', r -> 'people', 'good', r -> 'good', 'reject', r -> 'reject',
                                                 'reason', coalesce(r ->> 'reason', ''), 'note', r ->> 'note', 'editReason', 'นับผิด') || p_extra), 'editGrRecord')
  from (select w_t.rec(p_n) as r) x
$$;
-- จำลองเวลาที่ผ่านไป: ย้อนจุดเริ่มของช่วงที่กำลังทำ p_min นาที (เจ้าของเทสต์เขียนตรง)
create function w_t.rewind(p_n integer, p_min integer) returns void language sql volatile security definer as $$
  update public.bom_gr_assignments set run_since = run_since - make_interval(mins => p_min), bill_from = bill_from - make_interval(mins => p_min) where id = w_t.uid(p_n)::uuid;
  update public.bom_master_state set version = version + 1 where is_test;
$$;
create function w_t.done(p_n integer) returns integer language sql stable security definer as $$ select private.bom_gr_assigned_done(w_t.uid(p_n)::uuid) $$;
create function w_t.log_len(p_n integer) returns integer language sql stable security definer as $$
  select jsonb_array_length(work_log) from public.bom_gr_assignments where id = w_t.uid(p_n)::uuid $$;

-- 3. ข้อมูลตั้งต้น: ใบ 251215-26101 ปล่อยผลิต งาน GR (SE-W) ขั้น GR-04 / GR-09 / GR-06 (แผน 10) ------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8ed20000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.app_bom_save_master('{"grAssignments":{"upsert":[{}]}}'::jsonb, 0, 'startGrWork') $$, 'BOM_TEST_MODE_ONLY', 'outside test mode nobody starts GR work');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.ord', '{"id":"X","customer":"ACME","country":"TH","orderType":"SA","orderedAt":1762387200000,"whDue":1765065600000,"due":{"RB":1763000000000,"PK":1764000000000},"dueDefaults":["RB"],"revision":0,"status":"draft","items":[{"fgCode":"FG-W","qty":10,"colorSet":"A","note":""}],"explosion":[{"itemCode":"FG-W","kind":"FG","level":0,"fgQty":10,"required":10},{"itemCode":"SE-W","kind":"SE","level":1,"fgQty":10,"required":10,"parentCode":"FG-W"},{"itemCode":"RB-W","kind":"RB","level":2,"fgQty":10,"required":40,"parentCode":"SE-W"}],"explodedAt":null,"stockCounts":{},"note":""}', true);
select set_config('test.job', '{"id":"X","orderId":"X","dept":"GR","itemCode":"SE-W","name":"งานทดสอบเวลา","kind":"SE","uom":"pcs","qtyPlanned":10,"qtyRequired":10,"stockCounted":null,"qtyDone":0,"qtyReject":0,"dueAt":1764201600000,"status":"queued","externalRef":null,"fgCodes":["FG-W"],"reports":[]}', true);
select w_t.save('{"items":{"upsert":[
  {"code":"FG-W","kind":"FG","name":"สินค้า W","ownerDept":"PK","uom":"set"},
  {"code":"SE-W","kind":"SE","name":"ชิ้นยาง W","ownerDept":"GR","uom":"pcs"},
  {"code":"RB-W","kind":"RB","name":"เส้นยาง W","ownerDept":"RB","uom":"pcs","rubber":{"compound":"CP-1","color":"BK01","lengthMm":1000}}]}}'::jsonb, 'importFlat');
select w_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ord')::jsonb || '{"id":"251215-26101"}'::jsonb))), 'createOrder');
select w_t.save(jsonb_build_object(
  'orders', jsonb_build_object('upsert', jsonb_build_array(w_t.order_row('251215-26101') || '{"status":"released"}'::jsonb)),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.job')::jsonb || '{"id":"JOB-W-GR","orderId":"251215-26101"}'::jsonb))), 'releaseOrder');
select lives_ok($$ select w_t.gr('grPlans', jsonb_build_array(jsonb_build_object('jobId', 'JOB-W-GR', 'steps', '[{"code":"GR-04","qtyTarget":10},{"code":"GR-09","qtyTarget":10},{"code":"GR-06","qtyTarget":10}]'::jsonb)), 'setGrJobSteps') $$,
  'the planner sets the GR steps');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select w_t.assign(1, 'GR-04', 'sbx_gr_staff', 6) $$, 'the GR head assigns the cutting to the worker (6 pieces)');
select lives_ok($$ select w_t.assign(2, 'GR-09', 'sbx_gr_staff', 3) $$, 'and the drilling (3 pieces)');
select lives_ok($$ select w_t.assign(3, 'GR-06', 'sbx_gr_staff', 4) $$, 'and the grinding (4 pieces)');
select ok(w_t.asg(1) ->> 'startedAt' is null, 'a new assignment has never started');
select is(coalesce(w_t.asg(1) ->> 'runSince', 'null') || '/' || (w_t.asg(1) ->> 'workedSec') || '/' || (w_t.asg(1) ->> 'unbilledSec') || '/' || coalesce(w_t.asg(1) ->> 'closedAt', 'null'),
  'null/0/0/null', 'the snapshot carries the clock fields');

-- 4. ส่งก่อนเริ่ม · ผู้อื่นกดแทน · พนักงานเพิ่มผลตรง ---------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select w_t.submit(1, 101, '{}'::jsonb) $$, 'BOM_GR_START_FIRST', 'submitting before the first start is refused');
select throws_ok($$ select w_t.add(102, 'GR-04') $$, 'BOM_GR_START_FIRST', 'GR staff cannot type a record of their assigned step');
select throws_ok($$ select w_t.act('pauseGrWork', 1) $$, 'BOM_INVALID_TRANSITION', 'nothing to pause before a start');
select throws_ok($$ select w_t.act('startGrWork', 99) $$, 'BOM_INVALID_GR', 'an unknown assignment is refused');
select throws_ok($$ select w_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', w_t.uid(1)), jsonb_build_object('id', w_t.uid(2))), 'startGrWork') $$, 'BOM_INVALID_GR', 'one row per call');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select w_t.act('startGrWork', 1) $$, 'BOM_FORBIDDEN', 'the head cannot start the worker''s assignment');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select w_t.act('startGrWork', 1) $$, 'BOM_FORBIDDEN', 'nor can a planner');

-- 5. เริ่ม → ส่ง (ชั่วโมงจากเวลา) → พัก ----------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select set_config('test.bv', w_t.ver()::text, true);
select lives_ok($$ select w_t.act('startGrWork', 1) $$, 'the worker starts the cutting');
select ok(w_t.asg(1) ->> 'runSince' is not null and w_t.asg(1) ->> 'startedAt' is not null and w_t.asg(1) ->> 'billFrom' is not null, 'it runs from now');
select is(w_t.ver(), current_setting('test.bv')::bigint + 1, 'one BOM counter step');
select is((public.app_bom_master_since(current_setting('test.bv')::bigint) -> 'changes' -> 'grAssignments' -> 'upsert') -> 0 ->> 'id', w_t.uid(1), 'the delta carries the started row');
select throws_ok($$ select w_t.act('startGrWork', 1) $$, 'BOM_INVALID_TRANSITION', 'a second start counts nothing');
select w_t.rewind(1, 90);
select lives_ok($$ select w_t.submit(1, 111, '{"good":2}'::jsonb) $$, 'the worker submits 2 good after 90 minutes');
select is((w_t.rec(111) ->> 'hours') || '/' || (w_t.rec(111) ->> 'people') || '/' || (w_t.rec(111) ->> 'stepCode') || '/' || (w_t.rec(111) ->> 'workDate') || '/' || (w_t.rec(111) ->> 'workerId')
          || '/' || (w_t.rec(111) ->> 'good'),
  '1.5/1/GR-04/' || current_setting('test.today') || '/' || current_setting('test.p_sbx_gr_staff') || '/2', 'one daily record: 1.5 hours from the clock, today, by the worker, one person');
select is(w_t.rec(111) ->> 'createdBy', current_setting('test.n_sbx_gr_staff'), 'recorded by the worker');
select ok(w_t.asg(1) ->> 'runSince' is not null and (w_t.asg(1) ->> 'unbilledSec')::integer = 0, 'submitting keeps the clock running and bills what was worked');
select lives_ok($$ select w_t.submit(1, 112, '{"good":1}'::jsonb) $$, 'a second submit at once');
select is(w_t.rec(112) ->> 'hours', '0.01', 'takes only the time since the last submit (at least 0.01 hours)');
select throws_ok($$ select w_t.submit(1, 112, '{"good":1}'::jsonb) $$, 'BOM_INVALID_GR', 'a record id is used once (a second press counts nothing)');
select throws_ok($$ select w_t.submit(1, 113, '{"reject":1}'::jsonb) $$, 'BOM_INVALID_GR', 'a reject needs a reason from the list');
select throws_ok($$ select w_t.submit(1, 113, '{"good":0}'::jsonb) $$, 'BOM_INVALID_GR', 'good or reject is above zero');
select throws_ok($$ select w_t.submit(1, 113, '{"recordId":"nope"}'::jsonb) $$, 'BOM_INVALID_GR', 'the record id is a uuid');
select is(w_t.job() ->> 'status', 'in_progress', 'the job is in progress');
select lives_ok($$ select w_t.act('pauseGrWork', 1) $$, 'the worker pauses');
select is(coalesce(w_t.asg(1) ->> 'runSince', 'null') || '/' || (w_t.asg(1) ->> 'workedSec'), 'null/5400', 'paused: 90 minutes worked, the clock stops');
select is(w_t.log_len(1), 1, 'one work period in the log');
select throws_ok($$ select w_t.act('pauseGrWork', 1) $$, 'BOM_INVALID_TRANSITION', 'a second pause counts nothing');
select lives_ok($$ select w_t.submit(1, 114, '{"good":1,"reject":1,"reason":"ขนาดไม่ได้"}'::jsonb) $$, 'a paused job that started before still takes a submit');
select is(w_t.rec(114) ->> 'hours' || '/' || (w_t.rec(114) ->> 'reject') || '/' || (w_t.rec(114) ->> 'reason'), '0.01/1/ขนาดไม่ได้', 'with the least hours, the reject and its reason');

-- 6. แก้ผลของตัวเอง: ตัวเลขได้ ชั่วโมงไม่ได้ · หัวหน้าแก้ชั่วโมงได้ -------------------------------------------------------------------------------
select throws_ok($$ select w_t.edit(111, '{"hours":2}'::jsonb) $$, 'BOM_GR_HOURS_LOCKED', 'the worker cannot change the hours the clock gave');
select lives_ok($$ select w_t.edit(111, '{"good":1}'::jsonb) $$, 'the worker corrects the count of their own record');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select w_t.edit(111, '{"good":2,"hours":1.75}'::jsonb) $$, 'the head may change the hours');
select is(w_t.rec(111) ->> 'hours' || '/' || (w_t.rec(111) ->> 'good'), '1.75/2', 'and they are kept');

-- 7. ทีละงาน: เริ่มงานอื่น = งานเดิมพักให้ ---------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select w_t.act('startGrWork', 1) $$, 'the worker starts the cutting again');
select w_t.rewind(1, 30);
select lives_ok($$ select w_t.act('startGrWork', 3) $$, 'then starts the grinding');
select is(coalesce(w_t.asg(1) ->> 'runSince', 'null') || '/' || (w_t.asg(1) ->> 'workedSec') || '/' || (w_t.asg(1) ->> 'unbilledSec'), 'null/7200/1800',
  'the cutting is paused for them with its 30 minutes kept to bill');
select ok(w_t.asg(3) ->> 'runSince' is not null, 'the grinding runs');
select is(w_t.log_len(1), 2, 'the cutting has two work periods');

-- 8. ส่งครบยอด = หยุดนับเวลา รอยืนยันปิด · เริ่ม / ส่งต่อไม่ได้ -----------------------------------------------------------------------------------
select lives_ok($$ select w_t.act('startGrWork', 1) $$, 'back to the cutting (5 of 6 done)');
select is(w_t.done(1), 5, 'five pieces counted so far');
select lives_ok($$ select w_t.submit(1, 121, '{"good":3}'::jsonb) $$, 'the worker submits more than what is left');
select is(w_t.rec(121) ->> 'hours', '0.5', 'the 30 minutes billed from the pause are in this record');
select is(w_t.done(1), 6, 'the assignment is full');
select is(coalesce(w_t.asg(1) ->> 'runSince', 'null') || '/' || (w_t.asg(1) ->> 'status'), 'null/open', 'a full assignment stops its clock and waits for the head');
select throws_ok($$ select w_t.act('startGrWork', 1) $$, 'BOM_INVALID_TRANSITION', 'a full assignment cannot start again');
select throws_ok($$ select w_t.submit(1, 122, '{}'::jsonb) $$, 'BOM_INVALID_TRANSITION', 'nor take another submit');
select throws_ok($$ select w_t.act('closeGrAssignment', 1) $$, 'BOM_FORBIDDEN', 'the worker cannot close it');

-- 9. ยืนยันปิด ------------------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select w_t.act('closeGrAssignment', 1) $$, 'BOM_FORBIDDEN', 'the head of another department cannot close it');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select w_t.act('closeGrAssignment', 2) $$, 'BOM_INVALID_TRANSITION', 'an assignment not yet full cannot be closed');
select lives_ok($$ select w_t.act('closeGrAssignment', 1) $$, 'the GR head confirms the close');
select is(w_t.asg(1) ->> 'status' || '/' || (w_t.asg(1) ->> 'closedBy'), 'closed/' || current_setting('test.n_sbx_gr_amgr'), 'closed, with who closed it');
select ok(w_t.asg(1) ->> 'closedAt' is not null, 'and when');
select is(w_t.done(1), 6, 'a closed assignment keeps what was counted for it');
select throws_ok($$ select w_t.act('closeGrAssignment', 1) $$, 'BOM_INVALID_TRANSITION', 'a second close counts nothing');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select w_t.act('startGrWork', 1) $$, 'BOM_INVALID_TRANSITION', 'a closed assignment cannot start');
select throws_ok($$ select w_t.add(123, 'GR-04') $$, 'BOM_GR_NOT_ASSIGNED', 'and the step takes no more records from the worker');
-- ฝ่ายวางแผนปิดได้ด้วย: เจาะ 3 ชิ้น
select lives_ok($$ select w_t.act('startGrWork', 2) $$, 'the worker starts the drilling');
select lives_ok($$ select w_t.submit(2, 131, '{"good":3}'::jsonb) $$, 'and submits all of it');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select w_t.act('closeGrAssignment', 2) $$, 'a planner closes it');

-- 10. ยกเลิกขณะนับเวลา = หยุดนับก่อน ----------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select ok(w_t.asg(3) ->> 'runSince' is null, 'starting the drilling paused the grinding');
select lives_ok($$ select w_t.act('startGrWork', 3) $$, 'the worker starts the grinding again (nothing reported on it yet)');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select w_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', w_t.uid(3), 'reason', 'เปลี่ยนคน')), 'cancelGrAssignment') $$,
  'the head cancels the running assignment');
select is(coalesce(w_t.asg(3) ->> 'runSince', 'null') || '/' || (w_t.asg(3) ->> 'status'), 'null/cancelled', 'cancelled with its clock stopped');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select w_t.act('pauseGrWork', 3) $$, 'BOM_INVALID_TRANSITION', 'a cancelled assignment takes no pause');

-- 11. งานพัก: เริ่มไม่ได้ ----------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select w_t.assign(4, 'GR-06', 'sbx_gr_staff', 2) $$, 'a new grinding assignment');
select lives_ok($$ select w_t.save(jsonb_build_object('jobs', jsonb_build_object('upsert', jsonb_build_array(w_t.job()
  || jsonb_build_object('status', 'hold', 'reports', (w_t.job() -> 'reports') || '[{"good":0,"reject":0,"note":"รอเครื่องเจียร์"}]'::jsonb)))), 'setJobStatus') $$,
  'the head puts the job on hold');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select w_t.act('startGrWork', 4) $$, 'BOM_INVALID_TRANSITION', 'a job on hold takes no start');

-- 11b. มอบเกินยอดของใบ (ทำเผื่อสต็อก): งานเสร็จเพราะยอดถึงแผนแล้วยังเริ่ม / ส่งต่อได้จนครบยอดที่มอบ แล้วปิดได้ (แผน 10 · ขั้นสุดท้าย GR-06)
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select w_t.save(jsonb_build_object('jobs', jsonb_build_object('upsert', jsonb_build_array(w_t.job() || '{"status":"in_progress"}'::jsonb))), 'setJobStatus') $$, 'the head lifts the hold');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select w_t.act('startGrWork', 4) $$, 'the worker starts the grinding');
select lives_ok($$ select w_t.submit(4, 141, '{"good":2}'::jsonb) $$, 'and submits its 2 pieces');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select w_t.assign(5, 'GR-06', 'sbx_gr_staff', 12) $$, 'the head assigns 12 when 8 are left (4 for stock)');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select w_t.act('startGrWork', 5) $$, 'the worker starts');
select lives_ok($$ select w_t.submit(5, 151, '{"good":8}'::jsonb) $$, 'and submits what the order needs');
select is((w_t.job() ->> 'status') || '/' || (w_t.job() ->> 'qtyDone') || '/' || w_t.done(5), 'done/10/8', 'the job is done by quantity while 4 assigned pieces are still open');
select lives_ok($$ select w_t.act('pauseGrWork', 5) $$, 'the worker pauses');
select lives_ok($$ select w_t.act('startGrWork', 5) $$, 'and may start again on the job done by quantity');
select lives_ok($$ select w_t.submit(5, 152, '{"good":4}'::jsonb) $$, 'and submits the pieces for stock');
select is((w_t.job() ->> 'status') || '/' || (w_t.job() ->> 'qtyDone') || '/' || w_t.done(5), 'done/14/12', 'they count for the job (2 + 8 + 4) and fill the assignment');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select w_t.act('closeGrAssignment', 5) $$, 'the head confirms the close');

-- 11c. ฝ่ายวางแผนปิดงานก่อนครบแผน: งานที่มอบไว้เริ่ม / ส่งไม่ได้
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select w_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ord')::jsonb || '{"id":"251215-26102"}'::jsonb))), 'createOrder');
select w_t.save(jsonb_build_object(
  'orders', jsonb_build_object('upsert', jsonb_build_array(w_t.order_row('251215-26102') || '{"status":"released"}'::jsonb)),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.job')::jsonb || '{"id":"JOB-W-GR2","orderId":"251215-26102"}'::jsonb))), 'releaseOrder');
select lives_ok($$ select w_t.gr('grPlans', jsonb_build_array(jsonb_build_object('jobId', 'JOB-W-GR2', 'steps', '[{"code":"GR-06","qtyTarget":10}]'::jsonb)), 'setGrJobSteps') $$, 'a second job has the grinding step');
select lives_ok($$ select w_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', w_t.uid(6), 'jobId', 'JOB-W-GR2', 'stepCode', 'GR-06',
  'workerId', current_setting('test.p_sbx_gr_staff'), 'perHour', 10, 'qty', 5)), 'assignGrWork') $$, 'the planner assigns 5 of it');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select w_t.act('startGrWork', 6) $$, 'the worker starts it');
select lives_ok($$ select w_t.act('pauseGrWork', 6) $$, 'and pauses');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select w_t.save(jsonb_build_object('jobs', jsonb_build_object('upsert', (
  select jsonb_agg(j || jsonb_build_object('status', 'done', 'reports', (j -> 'reports') || '[{"good":0,"reject":0,"note":"ลูกค้าลดจำนวน"}]'::jsonb))
  from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = 'JOB-W-GR2'))), 'setJobStatus') $$, 'the planner closes the job below the plan with a reason');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select w_t.act('startGrWork', 6) $$, 'BOM_INVALID_TRANSITION', 'a job the planners closed below the plan takes no start');
select throws_ok($$ select w_t.submit(6, 161, '{"good":1}'::jsonb) $$, 'BOM_INVALID_TRANSITION', 'nor a submit');

-- 12. ข้อมูลจริงไม่ถูกแตะ ------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::integer from public.bom_gr_assignments where not is_test), 0, 'no real data was written');
select * from finish();
rollback;
