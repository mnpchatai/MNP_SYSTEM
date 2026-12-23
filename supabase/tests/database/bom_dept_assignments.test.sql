-- มอบหมายงาน + เริ่ม / พัก / ส่งงาน + ยืนยันปิด ของ PT / BG / PK (20270304010000_bom_dept_assignments.sql) · กติกาเดียวกับ GR ยึดแผนกของงาน
-- ต่อแผนก: หัวหน้าแผนกนั้น / ฝ่ายวางแผนมอบได้ · หัวหน้าแผนกอื่น พนักงาน ผู้ทำต่างแผนก = ปฏิเสธ · เป้าเขียนลงตั้งค่าของแผนกนั้น (ไม่ปนกัน)
-- · พนักงานลงจำนวนผ่านส่งงานเท่านั้น · ส่งครบแล้วหัวหน้าแผนกนั้นปิด · หัวหน้าแผนกอื่นยกเลิก / ปิดไม่ได้
-- ข้อควรระวัง: อ่านตารางตรงในนาม authenticated = 42501 ทั้งไฟล์ล้ม · อ่านด้วยฟังก์ชัน security definer ของเทสต์หรือ snapshot
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
-- นาฬิกางานตายตัว 11:30 ของวันนี้ (20270306010000): ผลไม่ขึ้นกับเวลาที่รันเทสต์ (พักเที่ยง / 17:00 / เที่ยงคืน)
create or replace function private.bom_work_now() returns timestamptz language sql stable set search_path = '' as $$
  select ((now() at time zone 'Asia/Bangkok')::date + time '11:30') at time zone 'Asia/Bangkok'
$$;

-- 1. ฟังก์ชันที่แก้ในที่คงคุณสมบัติความปลอดภัยเดิม --------------------------------------------------------------------------------------
select is((select count(*)::integer from pg_proc p where p.oid in ('private.bom_gr_save_work(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
            'private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
            'private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure) and p.prosecdef and p.proconfig @> array['search_path=""']), 3,
  'the three patched writers are security definer with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('bom_gr_save_work', 'bom_gr_save_assignment', 'bom_gr_save_record')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'clients cannot call them directly');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
                      where has_table_privilege(r.role, 'public.bom_gr_assignments', p.priv)), 'still no direct table privilege');

-- 2. บัญชีทดสอบและตัวช่วยของเทสต์ -------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8ed30000-0000-0000-0000-000000000001', 'deptasg-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8ed30000-0000-0000-0000-000000000101', 'DEPTASG-ADMIN', 'Deptasg', 'Admin', 'deptasg-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8ed30000-0000-0000-0000-000000000001');
-- หัวหน้าแผนกที่ไม่ใช่กลุ่มวางแผน (ผู้ช่วยผู้จัดการแผนก) ของ PT / BG / PK
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test)
select 'SBX-' || c || '-AMGR-A', 'ทดสอบ', 'หัวหน้า ' || c, 'sbx-' || lower(c) || '-amgr-a@sandbox.local', 'ผช. ผจก. แผนก ' || c || ' (ทดสอบ)',
  (select id from public.departments where code = c), (select id from public.roles where code = 'assistant_department_manager'), false, true
from unnest(array['PT', 'BG', 'PK']) c;
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select set_config('test.today', to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD'), true);

create schema d_t;
grant usage on schema d_t to authenticated;
create function d_t.ver() returns bigint language sql stable as $$ select (public.app_bom_master() ->> 'version')::bigint $$;
create function d_t.enter(p_who text) returns void language plpgsql as $$ begin perform public.app_sandbox_enter(current_setting('test.p_sbx_' || p_who)::uuid); end $$;
create function d_t.save(p_changes jsonb, p_action text) returns jsonb language sql volatile as $$ select public.app_bom_save_master(p_changes, d_t.ver(), p_action) $$;
create function d_t.gr(p_section text, p_rows jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(jsonb_build_object(p_section, jsonb_build_object('upsert', p_rows)), d_t.ver(), p_action)
$$;
create function d_t.uid(p_n integer) returns text language sql immutable as $$ select '00000000-0000-4000-8000-' || lpad(p_n::text, 12, '0') $$;
create function d_t.assign(p_n integer, p_job text, p_step text, p_who text, p_per numeric, p_qty integer) returns jsonb language sql volatile as $$
  select d_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', d_t.uid(p_n), 'jobId', p_job, 'stepCode', p_step,
                                                   'workerId', current_setting('test.p_sbx_' || p_who), 'perHour', p_per, 'qty', p_qty)), 'assignGrWork')
$$;
-- มอบจากข้อมูลรุ่น p_base (จอที่เปิดค้างไว้)
create function d_t.assign_at(p_base bigint, p_n integer, p_job text, p_step text, p_who text, p_per numeric, p_qty integer) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(jsonb_build_object('grAssignments', jsonb_build_object('upsert', jsonb_build_array(jsonb_build_object(
    'id', d_t.uid(p_n), 'jobId', p_job, 'stepCode', p_step, 'workerId', current_setting('test.p_sbx_' || p_who), 'perHour', p_per, 'qty', p_qty)))), p_base, 'assignGrWork')
$$;
create function d_t.act(p_action text, p_n integer, p_extra jsonb default '{}'::jsonb) returns jsonb language sql volatile as $$
  select d_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', d_t.uid(p_n)) || p_extra), p_action)
$$;
create function d_t.submit(p_n integer, p_rec integer, p_good integer) returns jsonb language sql volatile as $$
  select d_t.act('submitGrWork', p_n, jsonb_build_object('recordId', d_t.uid(p_rec), 'good', p_good, 'reject', 0, 'reason', '', 'note', ''))
$$;
create function d_t.add(p_n integer, p_job text, p_step text, p_who text) returns jsonb language sql volatile as $$
  select d_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', d_t.uid(p_n), 'jobId', p_job, 'stepCode', p_step, 'workDate', current_setting('test.today'),
                                                 'workerId', current_setting('test.p_sbx_' || p_who), 'hours', 1, 'people', 1, 'good', 1, 'reject', 0, 'reason', '', 'note', '')), 'addGrRecord')
$$;
create function d_t.rec(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grRecords') r where r ->> 'id' = d_t.uid(p_n)
$$;
create function d_t.edit(p_n integer, p_extra jsonb) returns jsonb language sql volatile as $$
  select d_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', d_t.uid(p_n), 'stepCode', r ->> 'stepCode', 'workDate', r ->> 'workDate', 'workerId', r ->> 'workerId',
                                                 'hours', r -> 'hours', 'people', r -> 'people', 'good', r -> 'good', 'reject', r -> 'reject',
                                                 'reason', '', 'note', '', 'editReason', 'นับผิด') || p_extra), 'editGrRecord')
  from (select d_t.rec(p_n) as r) x
$$;
create function d_t.asg(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grAssignments') r where r ->> 'id' = d_t.uid(p_n)
$$;
create function d_t.job(p_no text) returns jsonb language sql stable as $$
  select j from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = p_no
$$;
-- เป้ามาตรฐานทุกแผนกของรหัสชิ้น × ขั้น: 'แผนก:เป้า' คั่นด้วยจุลภาค (null = ไม่มี)
create function d_t.target(p_item text, p_step text) returns text language sql stable security definer as $$
  select string_agg(c.dept || ':' || (t.value ->> 'perHour'), ',' order by c.dept)
  from public.bom_gr_config c cross join lateral jsonb_array_elements(c.targets) t
  where c.is_test and t.value ->> 'itemCode' = p_item and t.value ->> 'stepCode' = p_step
$$;
create function d_t.rewind(p_n integer, p_min integer) returns void language sql volatile security definer as $$
  update public.bom_gr_assignments set run_since = run_since - make_interval(mins => p_min), bill_from = bill_from - make_interval(mins => p_min) where id = d_t.uid(p_n)::uuid;
  update public.bom_master_state set version = version + 1 where is_test;
$$;

-- กติกาชุดเดียวกันต่อแผนก · p_other = แผนกที่เทียบ (หัวหน้าและพนักงานของแผนกนั้นต้องถูกปฏิเสธ) · p_b = เลขเริ่มของ id
create function d_t.suite(p_dept text, p_step text, p_item text, p_other text, p_b integer) returns setof text language plpgsql as $$
declare
  j constant text := 'JOB-D-' || p_dept;
  me constant text := lower(p_dept) || '_staff';
  head constant text := lower(p_dept) || '_amgr_a';
  oth constant text := lower(p_other) || '_staff';
begin
  -- มอบ: ใครไม่ได้
  perform d_t.enter(me);
  return next throws_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 4)', p_b + 1, j, p_step, me), 'BOM_FORBIDDEN', p_dept || ': staff cannot assign work');
  return next throws_ok(format('select d_t.add(%s, %L, %L, %L)', p_b + 50, j, p_step, me), 'BOM_GR_NOT_ASSIGNED', p_dept || ': staff cannot record a step nobody assigned');
  perform d_t.enter('gr_amgr');
  return next throws_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 4)', p_b + 1, j, p_step, me), 'BOM_FORBIDDEN', p_dept || ': the GR head cannot assign it');
  perform d_t.enter(lower(p_other) || '_amgr_a');
  return next throws_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 4)', p_b + 1, j, p_step, me), 'BOM_FORBIDDEN', p_dept || ': nor the head of ' || p_other);
  -- มอบ: หัวหน้าแผนกของงาน
  perform d_t.enter(head);
  return next throws_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 4)', p_b + 1, j, p_step, oth), 'BOM_INVALID_GR', p_dept || ': the worker must be in the department of the job');
  return next throws_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 4)', p_b + 1, j, 'GR-04', me), 'BOM_INVALID_GR', p_dept || ': the step must be in the plan');
  return next throws_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 4)', p_b + 1, 'JOB-D-GR', 'GR-04', 'gr_staff'), 'BOM_FORBIDDEN', p_dept || ': its head cannot assign a GR job');
  return next is(d_t.target(p_item, p_step), null, p_dept || ': no target yet');
  return next lives_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 4)', p_b + 1, j, p_step, me), p_dept || ': the head assigns 4 pieces');
  return next is(d_t.target(p_item, p_step), p_dept || ':5', p_dept || ': the target is stored in the settings of the department only');
  return next is((d_t.asg(p_b + 1) ->> 'hours') || '/' || (d_t.asg(p_b + 1) ->> 'stepCode') || '/' || (d_t.asg(p_b + 1) ->> 'status'), '0.8/' || p_step || '/open', p_dept || ': planned hours 4 ÷ 5');
  -- ผู้ทำ: เริ่ม / พัก / ส่ง
  perform d_t.enter(oth);
  return next throws_ok(format('select d_t.act(%L, %s)', 'startGrWork', p_b + 1), 'BOM_FORBIDDEN', p_dept || ': another person cannot start it');
  perform d_t.enter(me);
  return next throws_ok(format('select d_t.submit(%s, %s, 1)', p_b + 1, p_b + 51), 'BOM_GR_START_FIRST', p_dept || ': no submit before the first start');
  return next throws_ok(format('select d_t.add(%s, %L, %L, %L)', p_b + 51, j, p_step, me), 'BOM_GR_START_FIRST', p_dept || ': staff cannot type a record of an assigned step either');
  return next lives_ok(format('select d_t.act(%L, %s)', 'startGrWork', p_b + 1), p_dept || ': the worker starts');
  perform d_t.rewind(p_b + 1, 30);
  return next lives_ok(format('select d_t.submit(%s, %s, 1)', p_b + 1, p_b + 51), p_dept || ': and submits 1 piece');
  return next is((d_t.rec(p_b + 51) ->> 'hours') || '/' || (d_t.rec(p_b + 51) ->> 'good'), '0.5/1', p_dept || ': the hours come from the clock');
  return next lives_ok(format('select d_t.act(%L, %s)', 'pauseGrWork', p_b + 1), p_dept || ': the worker pauses');
  return next throws_ok(format('select d_t.edit(%s, %L)', p_b + 51, '{"hours":2}'), 'BOM_GR_HOURS_LOCKED', p_dept || ': staff cannot change the hours');
  return next throws_ok(format('select d_t.edit(%s, jsonb_build_object(%L, %L))', p_b + 51, 'workDate', to_char(current_setting('test.today')::date - 1, 'YYYY-MM-DD')), 'BOM_GR_NOT_ASSIGNED',
    p_dept || ': nor move the record to another day');
  return next lives_ok(format('select d_t.edit(%s, %L)', p_b + 51, '{"good":2}'), p_dept || ': staff correct the count');
  perform d_t.enter(head);
  return next lives_ok(format('select d_t.edit(%s, %L)', p_b + 51, '{"good":1,"hours":0.75}'), p_dept || ': the head changes hours too');
  return next throws_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 1, '{"reason":"เปลี่ยนคน"}'), 'BOM_GR_ASSIGN_STARTED', p_dept || ': started work cannot be cancelled');
  return next throws_ok(format('select d_t.act(%L, %s)', 'closeGrAssignment', p_b + 1), 'BOM_INVALID_TRANSITION', p_dept || ': nor closed before the full quantity');
  -- ส่งครบ → ปิด
  perform d_t.enter(me);
  return next lives_ok(format('select d_t.submit(%s, %s, 3)', p_b + 1, p_b + 52), p_dept || ': the worker submits the rest');
  return next throws_ok(format('select d_t.act(%L, %s)', 'closeGrAssignment', p_b + 1), 'BOM_FORBIDDEN', p_dept || ': the worker cannot close it');
  perform d_t.enter('gr_amgr');
  return next throws_ok(format('select d_t.act(%L, %s)', 'closeGrAssignment', p_b + 1), 'BOM_FORBIDDEN', p_dept || ': nor the GR head');
  perform d_t.enter(lower(p_other) || '_amgr_a');
  return next throws_ok(format('select d_t.act(%L, %s)', 'closeGrAssignment', p_b + 1), 'BOM_FORBIDDEN', p_dept || ': nor the head of ' || p_other);
  perform d_t.enter(head);
  return next lives_ok(format('select d_t.act(%L, %s)', 'closeGrAssignment', p_b + 1), p_dept || ': its head confirms the close');
  return next is((d_t.asg(p_b + 1) ->> 'status') || '/' || (d_t.asg(p_b + 1) ->> 'closedBy'), 'closed/' || current_setting('test.n_sbx_' || head), p_dept || ': closed by that head');
  -- มอบเกินยอดของใบได้ · ยกเลิก: เฉพาะหัวหน้าแผนกของงาน / ฝ่ายวางแผน
  return next lives_ok(format('select d_t.assign(%s, %L, %L, %L, 6, 20)', p_b + 2, j, p_step, me), p_dept || ': more than the order needs is allowed');
  return next is(d_t.target(p_item, p_step), p_dept || ':6', p_dept || ': an edited target replaces the standard one');
  perform d_t.enter('gr_amgr');
  return next throws_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 2, '{"reason":"เปลี่ยนคน"}'), 'BOM_FORBIDDEN', p_dept || ': the GR head cannot cancel it');
  perform d_t.enter(lower(p_other) || '_amgr_a');
  return next throws_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 2, '{"reason":"เปลี่ยนคน"}'), 'BOM_FORBIDDEN', p_dept || ': nor the head of ' || p_other);
  perform d_t.enter(head);
  return next lives_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 2, '{"reason":"เปลี่ยนคน"}'), p_dept || ': its head cancels it');
  -- เป้าจากจอที่เปิดค้างไว้ ทับเป้าใหม่กว่าของแผนกไม่ได้
  perform set_config('test.base', d_t.ver()::text, true);
  return next lives_ok(format('select d_t.assign(%s, %L, %L, %L, 8, 1)', p_b + 4, j, p_step, me), p_dept || ': the target becomes 8');
  return next throws_ok(format('select d_t.assign_at(current_setting(%L)::bigint, %s, %L, %L, %L, 7, 1)', 'test.base', p_b + 5, j, p_step, head), 'BOM_STALE', p_dept || ': an old screen cannot replace the newer target');
  return next is(d_t.target(p_item, p_step), p_dept || ':8', p_dept || ': the newer target stays');
  return next lives_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 4, '{"reason":"เปลี่ยนคน"}'), p_dept || ': cleared again');
  -- งานของ GR: หัวหน้าแผนกอื่นยกเลิกหรือปิดไม่ได้
  perform d_t.enter('gr_amgr');
  return next lives_ok(format('select d_t.assign(%s, %L, %L, %L, 5, 1)', p_b + 6, 'JOB-D-GR', 'GR-04', 'gr_staff'), p_dept || ': GR has its own assignment');
  perform d_t.enter(head);
  return next throws_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 6, '{"reason":"เปลี่ยนคน"}'), 'BOM_FORBIDDEN', p_dept || ': its head cannot cancel GR work');
  return next throws_ok(format('select d_t.act(%L, %s)', 'closeGrAssignment', p_b + 6), 'BOM_FORBIDDEN', p_dept || ': nor close it');
  perform d_t.enter('gr_amgr');
  return next lives_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 6, '{"reason":"เปลี่ยนคน"}'), p_dept || ': the GR head can');
  -- ฝ่ายวางแผนมอบ / ยกเลิกได้ทุกแผนก
  perform d_t.enter('pp_staff');
  return next lives_ok(format('select d_t.assign(%s, %L, %L, %L, 6, 2)', p_b + 3, j, p_step, me), p_dept || ': planning assigns too');
  return next lives_ok(format('select d_t.act(%L, %s, %L)', 'cancelGrAssignment', p_b + 3, '{"reason":"เปลี่ยนแผน"}'), p_dept || ': and cancels');
end;
$$;

-- 3. ข้อมูลตั้งต้น: ใบ 251226-28001 ปล่อยผลิต งาน GR / PT / BG / PK (แผน 10) -----------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8ed30000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.app_bom_save_master('{"grAssignments":{"upsert":[{}]}}'::jsonb, 0, 'assignGrWork') $$, 'BOM_TEST_MODE_ONLY', 'outside test mode nobody assigns work');
select d_t.enter('pp_staff');
select set_config('test.ord', '{"id":"X","customer":"ACME","country":"TH","orderType":"SA","orderedAt":1762387200000,"whDue":1765065600000,"due":{"RB":1763000000000,"PK":1764000000000},"dueDefaults":["RB"],"revision":0,"status":"draft","items":[{"fgCode":"FG-D","qty":10,"colorSet":"A","note":""}],"explosion":[{"itemCode":"FG-D","kind":"FG","level":0,"fgQty":10,"required":10},{"itemCode":"SE-D","kind":"SE","level":1,"fgQty":10,"required":10,"parentCode":"FG-D"},{"itemCode":"PT-D","kind":"PT","level":1,"fgQty":10,"required":10,"parentCode":"FG-D"},{"itemCode":"BG-D","kind":"BG","level":1,"fgQty":10,"required":10,"parentCode":"FG-D"}],"explodedAt":null,"stockCounts":{},"note":""}', true);
select set_config('test.job', '{"id":"X","orderId":"251226-28001","dept":"GR","itemCode":"SE-D","name":"งานทดสอบมอบหมาย","kind":"SE","uom":"pcs","qtyPlanned":10,"qtyRequired":10,"stockCounted":null,"qtyDone":0,"qtyReject":0,"dueAt":1764201600000,"status":"queued","externalRef":null,"fgCodes":["FG-D"],"reports":[]}', true);
select d_t.save('{"items":{"upsert":[
  {"code":"FG-D","kind":"FG","name":"สินค้า D","ownerDept":"PK","uom":"set"},
  {"code":"SE-D","kind":"SE","name":"ชิ้นยาง D","ownerDept":"GR","uom":"pcs"},
  {"code":"PT-D","kind":"PT","name":"แกน D","ownerDept":"PT","uom":"pcs"},
  {"code":"BG-D","kind":"BG","name":"กระเป๋า D","ownerDept":"BG","uom":"pcs"}]}}'::jsonb, 'importFlat');
select d_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ord')::jsonb || '{"id":"251226-28001"}'::jsonb))), 'createOrder');
select d_t.save(jsonb_build_object(
  'orders', jsonb_build_object('upsert', (select jsonb_build_array(o || '{"status":"released"}'::jsonb) from jsonb_array_elements(public.app_bom_master() -> 'orders') o where o ->> 'id' = '251226-28001')),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(
    current_setting('test.job')::jsonb || '{"id":"JOB-D-GR"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-D-PT","dept":"PT","itemCode":"PT-D","kind":"PT"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-D-BG","dept":"BG","itemCode":"BG-D","kind":"BG"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-D-PK","dept":"PK","itemCode":"FG-D","kind":"FG","uom":"set"}'::jsonb))), 'releaseOrder');
select lives_ok(format($f$ select d_t.gr('grPlans', jsonb_build_array(jsonb_build_object('jobId', %L, 'steps', %L::jsonb)), 'setGrJobSteps') $f$, p.job, p.steps), p.job || ' has its steps')
from (values ('JOB-D-GR', '[{"code":"GR-04","qtyTarget":10}]'), ('JOB-D-PT', '[{"code":"PT-01","qtyTarget":10}]'), ('JOB-D-BG', '[{"code":"BG-02","qtyTarget":10}]'),
             ('JOB-D-PK', '[{"code":"PK-01","qtyTarget":10},{"code":"PK-02","qtyTarget":10},{"code":"PK-03","qtyTarget":10}]')) p(job, steps);

-- 4. กติกาชุดเดียวกันของสามแผนก ------------------------------------------------------------------------------------------------------
select * from d_t.suite('PT', 'PT-01', 'PT-D', 'BG', 1000);
select * from d_t.suite('BG', 'BG-02', 'BG-D', 'PK', 2000);
select * from d_t.suite('PK', 'PK-01', 'FG-D', 'PT', 3000);
select is((d_t.job('JOB-D-PT') ->> 'qtyDone') || '/' || (d_t.job('JOB-D-BG') ->> 'qtyDone') || '/' || (d_t.job('JOB-D-PK') ->> 'qtyDone'), '4/4/0',
  'PT and BG count their only step; PK counts its last step only (nothing boxed yet)');

-- 5. PK: ขั้นสุดท้ายนับเป็นยอดของงาน แม้ของจากแผนกอื่นยังมาไม่ครบ ---------------------------------------------------------------------------
select d_t.enter('pk_amgr_a');
select lives_ok($$ select d_t.assign(3010, 'JOB-D-PK', 'PK-03', 'pk_staff', 4, 2) $$, 'the PK head assigns the boxing');
select d_t.enter('pk_staff');
select lives_ok($$ select d_t.act('startGrWork', 3010) $$, 'the worker starts although nothing has arrived at PK');
select lives_ok($$ select d_t.submit(3010, 3060, 2) $$, 'and submits 2');
select is(d_t.job('JOB-D-PK') ->> 'qtyDone', '2', 'the boxed pieces are the good pieces of the PK job');

-- 6. ข้อมูลจริงไม่ถูกแตะ ------------------------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::integer from public.bom_gr_assignments where not is_test), 0, 'no real data was written');
select * from finish();
rollback;
