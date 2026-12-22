-- มอบหมายงาน GR + แจ้งแผนกจากผังสายการผลิต (20270302010000_bom_gr_assignments.sql)
-- โครงสร้าง / สิทธิ์ของตารางใหม่ · assignGrWork (หัวหน้า GR / ฝ่ายวางแผน ผ่าน · พนักงาน GR / หัวหน้าแผนกอื่นไม่ได้ · ยอดรวมไม่เกินที่ยังไม่ได้มอบ · ผู้ทำต้องเป็น GR)
-- · cancelGrAssignment (ผู้ทำยังไม่มีผล = ยกเลิกได้ · มีผลแล้ว = BOM_GR_ASSIGN_STARTED)
-- · กติกาบันทึกผล: พนักงาน GR เฉพาะงาน x ขั้นที่ได้รับมอบ (BOM_GR_NOT_ASSIGNED) · หัวหน้า / ฝ่ายวางแผนบันทึกแทนทุกคน · PT ไม่เปลี่ยน · มอบค้างข้ามวันยังบันทึกได้
-- · app_gantt_notify_dept (ผู้ดูผังผ่าน · พนักงานทั่วไปไม่ได้ · แจ้งซ้ำใบ x แผนก x วัน = duplicate)
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role หรือฟังก์ชัน security definer ของเทสต์
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้าง สิทธิ์ และรายการ action -------------------------------------------------------------------------------------------
select is((select count(*)::integer from pg_class c where c.oid in ('public.bom_gr_assignments'::regclass, 'public.bom_factory_notifies'::regclass) and c.relrowsecurity), 2,
  'both new tables have RLS enabled');
select ok(not exists (
    select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['public.bom_gr_assignments', 'public.bom_factory_notifies']) t(name),
                  unnest(array['select', 'insert', 'update', 'delete']) p(priv)
    where has_table_privilege(r.role, t.name, p.priv)),
  'anon and authenticated have no direct table privilege');
select is((select count(*)::integer from pg_policy p where p.polrelid in ('public.bom_gr_assignments'::regclass, 'public.bom_factory_notifies'::regclass)
             and p.polname like '%\_no\_direct\_access'), 2, 'both tables have the deny-all policy');
select is((select count(*)::integer from pg_policy p where p.polrelid in ('public.bom_gr_assignments'::regclass, 'public.bom_factory_notifies'::regclass)
             and p.polname = 'lab_only_no_access' and not p.polpermissive), 2, 'both tables have the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g where g.tgrelid in ('public.bom_gr_assignments'::regclass, 'public.bom_factory_notifies'::regclass)
             and g.tgname in ('bom_gr_assignments_sandbox_scope', 'bom_factory_notifies_sandbox_scope')), 2, 'test data is separated from real data by trigger');
select ok(array['bom_gr_assignments', 'bom_factory_notifies', 'bom_gr_records'] <@ private.sandbox_unguarded_tables(), 'the new tables know test mode and the earlier names stay');
select ok(position('bom_gr_assignments' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('bom_factory_notifies' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('bom_gr_records' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0,
  'the test-data purge removes the new rows');
select ok(array['assignGrWork', 'cancelGrAssignment', 'addGrRecord', 'cancelGrHandover'] <@ private.bom_client_actions()
      and array['assignGrWork', 'cancelGrAssignment', 'addGrRecord', 'cancelGrHandover'] <@ private.bom_staff_actions(),
  'the new actions are on both lists and the earlier ones stay');
select is((select count(*)::integer from pg_proc p where p.oid in ('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
            'private.bom_gr_assigned_done(uuid)'::regprocedure, 'private.bom_gr_step_open_remaining(uuid,text,numeric)'::regprocedure,
            'public.app_gantt_notify_dept(text,text)'::regprocedure) and p.prosecdef and p.proconfig @> array['search_path=""']), 4,
  'the new functions are security definer with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('bom_gr_save_assignment', 'bom_gr_assigned_done', 'bom_gr_step_open_remaining')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  'clients cannot call the new private functions directly');
select ok(not has_function_privilege('anon', 'public.app_gantt_notify_dept(text,text)', 'execute') and has_function_privilege('authenticated', 'public.app_gantt_notify_dept(text,text)', 'execute'),
  'the notify RPC is for signed-in users only');
select ok(not exists (select 1 from unnest(array['public.app_bom_save_master(jsonb,bigint,text,jsonb,text)', 'public.app_sandbox_purge_bom()']) f(sig)
                      where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'the replaced RPCs keep their grants');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
           where p.oid in ('private.bom_records(bigint)'::regprocedure, 'private.bom_delta(bigint)'::regprocedure, 'private.bom_gr_save(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
                           'private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
                           'public.app_bom_save_master(jsonb,bigint,text,jsonb,text)'::regprocedure, 'public.app_sandbox_purge_bom()'::regprocedure)),
  'the replaced functions are still security definer with an empty search_path');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_plan_alerts'::regclass and c.conname = 'bom_plan_alerts_kind_check'
                  and pg_get_constraintdef(c.oid) like '%factory_notify%' and pg_get_constraintdef(c.oid) like '%on_time%'),
  'the alert kinds keep the earlier ones and add factory_notify');

-- 2. บัญชีทดสอบและตัวช่วยของเทสต์ -------------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values ('8ed10000-0000-0000-0000-000000000001', 'gras-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8ed10000-0000-0000-0000-000000000101', 'GRAS-ADMIN', 'Gras', 'Admin', 'gras-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8ed10000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select is((select count(*)::integer from public.employees e join public.departments d on d.id = e.department_id join public.roles r on r.id = e.role_id
           where e.is_test and ((e.employee_no = 'SBX-GR-STAFF' and d.code = 'GR' and r.code = 'staff')
                                or (e.employee_no = 'SBX-GR-AMGR' and d.code = 'GR' and r.code = 'assistant_department_manager')
                                or (e.employee_no = 'SBX-PK-MGR' and d.code = 'PK' and r.code = 'department_manager')
                                or (e.employee_no = 'SBX-RB-MGR' and d.code = 'RB' and r.code = 'department_manager')
                                or (e.employee_no = 'SBX-PT-STAFF' and d.code = 'PT') or (e.employee_no = 'SBX-RB-STAFF' and d.code = 'RB')
                                or (e.employee_no = 'SBX-SA-STAFF' and d.code = 'SA') or (e.employee_no = 'SBX-PP-STAFF' and d.code = 'PP')
                                or (e.employee_no = 'SBX-MGT-GM' and r.code = 'general_manager') or (e.employee_no = 'SBX-FT-FM' and r.code = 'factory_manager'))), 10,
  'the personas used below belong to the departments and roles the rules name');
select set_config('test.today', to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD'), true);
select set_config('test.d1', to_char((now() at time zone 'Asia/Bangkok')::date - 1, 'YYYY-MM-DD'), true);

create schema a_t;
grant usage on schema a_t to authenticated;
create function a_t.ver() returns bigint language sql stable as $$ select (public.app_bom_master() ->> 'version')::bigint $$;
create function a_t.save(p_changes jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(p_changes, a_t.ver(), p_action)
$$;
create function a_t.gr(p_section text, p_rows jsonb, p_action text) returns jsonb language sql volatile as $$
  select public.app_bom_save_master(jsonb_build_object(p_section, jsonb_build_object('upsert', p_rows)), a_t.ver(), p_action)
$$;
create function a_t.uid(p_n integer) returns text language sql immutable as $$ select '00000000-0000-4000-8000-' || lpad(p_n::text, 12, '0') $$;
create function a_t.order_row(p_no text) returns jsonb language sql stable as $$
  select o from jsonb_array_elements(public.app_bom_master() -> 'orders') o where o ->> 'id' = p_no
$$;
-- แถวมอบหมายหนึ่งคน (persona = ชื่อที่ลงท้ายของ test.p_*) · 20270303010000 (เจ้าของสั่ง 2026-12-22): ส่ง perHour (เป้า/ชม. ของขั้น) แทน hours · ชั่วโมงตามแผน = qty ÷ perHour
create function a_t.row(p_n integer, p_job text, p_step text, p_worker text, p_per numeric, p_qty numeric) returns jsonb language sql stable as $$
  select jsonb_build_object('id', a_t.uid(p_n), 'jobId', p_job, 'stepCode', p_step, 'workerId', current_setting('test.p_' || p_worker), 'perHour', p_per, 'qty', p_qty)
$$;
-- เป้ามาตรฐานของรหัสชิ้น × ขั้นในตั้งค่า GR ของโหมดทดสอบ ('perHour/people' · ไม่มี = null)
create function a_t.target(p_item text, p_step text) returns text language sql stable security definer as $$
  select (t.value ->> 'perHour') || '/' || coalesce(t.value ->> 'people', '1')
  from public.bom_gr_config c cross join lateral jsonb_array_elements(c.targets) t
  where c.is_test and c.dept = 'GR' and t.value ->> 'itemCode' = p_item and t.value ->> 'stepCode' = p_step
$$;
-- จำลองคนอื่นแก้เป้ามาตรฐานหลังหน้าจอโหลด (trigger ประทับ changed_version = เวอร์ชันถัดไป) · เจ้าของเทสต์เขียนตรง
create function a_t.retarget(p_item text, p_step text, p_per numeric) returns void language sql volatile security definer as $$
  update public.bom_gr_config c set targets = (select jsonb_agg(case when t.value ->> 'itemCode' = p_item and t.value ->> 'stepCode' = p_step
                                                                     then t.value || jsonb_build_object('perHour', p_per) else t.value end order by t.ord)
                                               from jsonb_array_elements(c.targets) with ordinality as t(value, ord))
   where c.is_test and c.dept = 'GR';
  update public.bom_master_state set version = version + 1 where is_test;
$$;
create function a_t.assign(p_rows jsonb[]) returns jsonb language sql volatile as $$
  select a_t.gr('grAssignments', to_jsonb(p_rows), 'assignGrWork')
$$;
create function a_t.cancel(p_n integer, p_reason text) returns jsonb language sql volatile as $$
  select a_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', a_t.uid(p_n), 'reason', p_reason)), 'cancelGrAssignment')
$$;
create function a_t.asg(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grAssignments') r where r ->> 'id' = a_t.uid(p_n)
$$;
create function a_t.plan(p_job text, p_codes text[]) returns jsonb language sql volatile as $$
  select a_t.gr('grPlans', jsonb_build_array(jsonb_build_object('jobId', p_job, 'steps', (select jsonb_agg(jsonb_build_object('code', c, 'qtyTarget', 10) order by o) from unnest(p_codes) with ordinality u(c, o)))), 'setGrJobSteps')
$$;
-- เพิ่มผลรายวัน: worker = persona ที่ลงท้ายของ test.p_*
create function a_t.add(p_n integer, p_job text, p_step text, p_worker text, p_extra jsonb) returns jsonb language sql volatile as $$
  select a_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', a_t.uid(p_n), 'jobId', p_job, 'stepCode', p_step, 'workDate', current_setting('test.today'),
                                                 'workerId', current_setting('test.p_' || p_worker), 'hours', 8, 'people', 1, 'good', 1, 'reject', 0, 'reason', '', 'note', '') || p_extra), 'addGrRecord')
$$;
-- จำนวนแจ้งเตือนทดสอบของบัญชีหนึ่งต่อชนิด · จำนวนแถวกันซ้ำทั้งหมด (อ่านด้วยสิทธิ์เจ้าของไฟล์ทดสอบ)
create function a_t.n(p_no text, p_kind text) returns integer language sql stable security definer as $$
  select count(*)::integer from public.bom_plan_alerts a join public.employees e on e.id = a.recipient_id where e.employee_no = p_no and a.kind = p_kind $$;
create function a_t.notifies() returns integer language sql stable security definer as $$ select count(*)::integer from public.bom_factory_notifies $$;
-- ย้อนวันที่มอบของแถวหนึ่ง (จำลองมอบไว้เมื่อวาน) · เจ้าของเทสต์เขียนตรง
create function a_t.back_date(p_n integer, p_days integer) returns void language sql volatile security definer as $$
  update public.bom_gr_assignments set assigned_date = assigned_date - p_days where id = a_t.uid(p_n)::uuid;
  update public.bom_master_state set version = version + 1 where is_test;
$$;
-- จำลองฝ่ายขายยกเลิกใบที่เริ่มงานแล้ว (ยังไม่มีทางเลือกของฝ่ายวางแผน) · เจ้าของเทสต์เขียนตรง
create function a_t.mark_sales_cancel(p_no text) returns void language sql volatile security definer as $$
  update public.bom_orders set source = 'SA', sent_at = coalesce(sent_at, now()), sent_by = coalesce(sent_by, created_by), sales_cancel_at = now(), sales_cancel_reason = 'ลูกค้ายกเลิก'
   where is_test and pi_no = p_no;
  update public.bom_master_state set version = version + 1 where is_test;
$$;
create function a_t.job(p_no text) returns jsonb language sql stable as $$
  select j from jsonb_array_elements(public.app_bom_master() -> 'jobs') j where j ->> 'id' = p_no
$$;
create function a_t.audit() returns text language sql stable as $$ select public.app_bom_audit(1) -> 0 ->> 'detail' $$;
-- ส่วนที่ทำแล้วของแถวมอบหมาย (ฟังก์ชันภายใน · เจ้าของเทสต์อ่านตรง)
create function a_t.done(p_n integer) returns integer language sql stable security definer as $$ select private.bom_gr_assigned_done(a_t.uid(p_n)::uuid) $$;
create function a_t.rec(p_n integer) returns jsonb language sql stable as $$
  select r from jsonb_array_elements(public.app_bom_master() -> 'grRecords') r where r ->> 'id' = a_t.uid(p_n)
$$;
-- พนักงานกด เริ่มงาน แล้ว ส่งงาน ในงานที่ได้รับมอบ (ทางเดียวที่พนักงาน GR ลงจำนวนได้)
create function a_t.work(p_asg integer, p_rec integer, p_good integer) returns jsonb language sql volatile as $$
  select a_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', a_t.uid(p_asg))), 'startGrWork');
  select a_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', a_t.uid(p_asg), 'recordId', a_t.uid(p_rec), 'good', p_good, 'reject', 0, 'reason', '', 'note', '')), 'submitGrWork')
$$;
-- แก้ผล: ค่าปัจจุบันของผล + ส่วนที่ต่าง
create function a_t.edit(p_n integer, p_extra jsonb) returns jsonb language sql volatile as $$
  select a_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', a_t.uid(p_n), 'stepCode', r ->> 'stepCode', 'workDate', r ->> 'workDate', 'workerId', r ->> 'workerId',
                                                 'hours', r -> 'hours', 'people', r -> 'people', 'good', r -> 'good', 'reject', r -> 'reject',
                                                 'reason', coalesce(r ->> 'reason', ''), 'note', r ->> 'note', 'editReason', 'นับผิด') || p_extra), 'editGrRecord')
  from (select a_t.rec(p_n) as r) x
$$;

-- 3. นอกโหมดทดสอบ: การมอบหมายและการแจ้ง = BOM_TEST_MODE_ONLY -------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"8ed10000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.app_bom_save_master('{"grAssignments":{"upsert":[{}]}}'::jsonb, 0, 'assignGrWork') $$, 'BOM_TEST_MODE_ONLY', 'an admin outside test mode cannot assign GR work');
select throws_ok($$ select public.app_gantt_notify_dept('X', 'GR') $$, 'BOM_TEST_MODE_ONLY', 'nor notify a department');

-- 4. ข้อมูลตั้งต้น: ใบ 251214-26001 ปล่อยผลิตพร้อมงาน RB / GR / PT / PK · งาน GR มีขั้น GR-04 / GR-09 (แผน 10) ----------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select set_config('test.ord', '{"id":"X","customer":"ACME","country":"TH","orderType":"SA","orderedAt":1762387200000,"whDue":1765065600000,"due":{"RB":1763000000000,"PK":1764000000000},"dueDefaults":["RB"],"revision":0,"status":"draft","items":[{"fgCode":"FG-A","qty":10,"colorSet":"A","note":""}],"explosion":[{"itemCode":"FG-A","kind":"FG","level":0,"fgQty":10,"required":10},{"itemCode":"SE-A","kind":"SE","level":1,"fgQty":10,"required":10,"parentCode":"FG-A"},{"itemCode":"PT-A","kind":"PT","level":1,"fgQty":10,"required":10,"parentCode":"FG-A"},{"itemCode":"RB-A","kind":"RB","level":2,"fgQty":10,"required":40,"parentCode":"SE-A"}],"explodedAt":null,"stockCounts":{},"note":""}', true);
select set_config('test.job', '{"id":"X","orderId":"X","dept":"RB","itemCode":"RB-A","name":"งานทดสอบ","kind":"RB","uom":"pcs","qtyPlanned":10,"qtyRequired":10,"stockCounted":null,"qtyDone":0,"qtyReject":0,"dueAt":1764201600000,"status":"queued","externalRef":null,"fgCodes":["FG-A"],"reports":[]}', true);
select a_t.save('{"items":{"upsert":[
  {"code":"FG-A","kind":"FG","name":"สินค้า A","ownerDept":"PK","uom":"set"},
  {"code":"SE-A","kind":"SE","name":"ชิ้นยาง A","ownerDept":"GR","uom":"pcs"},
  {"code":"PT-A","kind":"PT","name":"แกนพลาสติก A","ownerDept":"PT","uom":"pcs"},
  {"code":"RB-A","kind":"RB","name":"เส้นยาง A","ownerDept":"RB","uom":"pcs","rubber":{"compound":"CP-1","color":"BK01","lengthMm":1000}}]}}'::jsonb, 'importFlat');
select a_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ord')::jsonb || '{"id":"251214-26001"}'::jsonb))), 'createOrder');
select a_t.save(jsonb_build_object(
  'orders', jsonb_build_object('upsert', jsonb_build_array(a_t.order_row('251214-26001') || '{"status":"released"}'::jsonb)),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(
    current_setting('test.job')::jsonb || '{"id":"JOB-1-RB","orderId":"251214-26001"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-1-GR","orderId":"251214-26001","dept":"GR","itemCode":"SE-A","kind":"SE"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-1-PT","orderId":"251214-26001","dept":"PT","itemCode":"PT-A","kind":"PT"}'::jsonb))), 'releaseOrder');
select lives_ok($$ select a_t.plan('JOB-1-GR', array['GR-04', 'GR-09']) $$, 'the planner sets the GR steps');
select lives_ok($$ select a_t.plan('JOB-1-PT', array['PT-01']) $$, 'and the PT step');
select is(public.app_bom_master() -> 'grAssignments', '[]'::jsonb, 'no assignment yet');

-- 5. assignGrWork: สิทธิ์ (ปฏิเสธ) ------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_FORBIDDEN', 'GR staff cannot assign work (not even to themselves)');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_FORBIDDEN', 'the head of another department cannot assign GR work');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_FORBIDDEN', 'nor can the RB department manager');
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_FORBIDDEN', 'nor sales');

-- 6. assignGrWork: ตรวจรูปคำขอและกติกา ---------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select a_t.gr('grAssignments', '[]'::jsonb, 'assignGrWork') $$, 'BOM_INVALID_GR', 'an empty request is refused');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 0, 6)]) $$, 'BOM_INVALID_GR', 'the target per hour is above zero');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 100001, 6)]) $$, 'BOM_INVALID_GR', 'at most 100,000 pieces an hour');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', null, 6)]) $$, 'BOM_INVALID_GR', 'a target is required');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6) - 'perHour' || '{"hours":1}'::jsonb]) $$, 'BOM_INVALID_GR', 'the old form (hours, no target) is refused');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 0.005, 6)]) $$, 'BOM_INVALID_GR', 'planned hours (pieces ÷ target) at most 1000');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 0)]) $$, 'BOM_INVALID_GR', 'at least one piece');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 1.5)]) $$, 'BOM_INVALID_GR', 'whole pieces only');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-05', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_INVALID_GR', 'the step must be in the plan of the job');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-RB', 'GR-04', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_INVALID_GR', 'only a job of a department with steps takes an assignment');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-PT', 'PT-01', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_FORBIDDEN', 'the GR head cannot assign a PT job (the PT head can: bom_dept_assignments.test.sql)');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-NONE', 'GR-04', 'sbx_gr_staff', 6, 6)]) $$, 'BOM_INVALID_GR', 'the job must exist');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_rb_staff', 6, 6)]) $$, 'BOM_INVALID_GR', 'the worker must be in GR');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6), a_t.row(2, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 2)]) $$, 'BOM_INVALID_GR', 'the same worker twice in one request is refused');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6), a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_amgr', 6, 2)]) $$, 'BOM_INVALID_GR', 'the same id twice in one request is refused');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 6, 6), a_t.row(2, 'JOB-1-GR', 'GR-09', 'sbx_gr_amgr', 6, 2)]) $$, 'BOM_INVALID_GR', 'one request is one job and one step');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', 8, 6), a_t.row(2, 'JOB-1-GR', 'GR-09', 'sbx_gr_amgr', 4, 5)]) $$, 'BOM_INVALID_GR', 'one target per step: every row carries the same target');
select throws_ok($$ select a_t.assign(array[a_t.row(1, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', 100000, 6000000), a_t.row(2, 'JOB-1-GR', 'GR-09', 'sbx_gr_amgr', 100000, 6000000)]) $$, 'BOM_INVALID_GR', 'the total is at most 10,000,000 pieces');
select is(a_t.target('SE-A', 'GR-09'), null, 'refused requests set no target');
select is(public.app_bom_master() -> 'grAssignments', '[]'::jsonb, 'nothing was stored by the refused requests');

-- 7. assignGrWork: ผ่าน (หัวหน้า GR · หลายคนในคำสั่งเดียว · ฝ่ายวางแผน) -----------------------------------------------------------------------
-- หัวหน้าบันทึกแทนพนักงานหนึ่งชิ้นในขั้น GR-04 ก่อน (ยอดที่ยังไม่ได้มอบเหลือ 9)
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select a_t.add(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{"good":1}'::jsonb) $$, 'BOM_GR_NOT_ASSIGNED', 'GR staff cannot record a step that nobody assigned to them');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.add(1, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{"good":1}'::jsonb) $$, 'the GR head records for a worker with no assignment');
select set_config('test.bv', a_t.ver()::text, true);
select is(a_t.target('SE-A', 'GR-04'), null, 'no target for the step yet (no GR settings row)');
select lives_ok($$ select a_t.assign(array[a_t.row(11, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 3, 6), a_t.row(12, 'JOB-1-GR', 'GR-04', 'sbx_gr_amgr', 3, 3)]) $$,
  'the GR head assigns two workers on one step in one request (the whole remainder: 10 - 1 recorded = 9)');
select is(a_t.target('SE-A', 'GR-04'), '3/1', 'the target used becomes the standard target of the item × step (one person when new)');
select is(a_t.ver(), current_setting('test.bv')::bigint + 1, 'one BOM counter step for the request');
select is((a_t.asg(11) ->> 'workerId') || '/' || (a_t.asg(11) ->> 'jobId') || '/' || (a_t.asg(11) ->> 'orderId') || '/' || (a_t.asg(11) ->> 'itemCode') || '/' || (a_t.asg(11) ->> 'stepCode')
          || '/' || (a_t.asg(11) ->> 'qty') || '/' || (a_t.asg(11) ->> 'hours') || '/' || (a_t.asg(11) ->> 'status') || '/' || (a_t.asg(11) ->> 'assignedDate'),
  current_setting('test.p_sbx_gr_staff') || '/JOB-1-GR/251214-26001/SE-A/GR-04/6/2/open/' || current_setting('test.today'), 'the row carries worker, job, order, item, step, qty, planned hours (6 ÷ 3), status and the server date');
select is(a_t.asg(12) ->> 'createdById', current_setting('test.p_sbx_gr_amgr'), 'the row keeps who assigned');
select ok(a_t.audit() like '%grAssignments +2%', 'the history counts two assignments');
select ok(a_t.audit() like '%grConfig +1%', 'and the change of the standard target');
select is((public.app_bom_master_since(current_setting('test.bv')::bigint) -> 'changes' -> 'grAssignments' -> 'upsert') -> 0 ->> 'stepCode', 'GR-04', 'the delta carries the new assignments');
select throws_ok($$ select a_t.assign(array[a_t.row(11, 'JOB-1-GR', 'GR-04', 'sbx_gr_amgr', 1, 1)]) $$, 'BOM_INVALID_GR', 'an assignment id is used once (a second press counts nothing)');
select throws_ok($$ select a_t.assign(array[a_t.row(13, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', 1, 1)]) $$, 'BOM_INVALID_TRANSITION', 'a worker with an open assignment on the step gets no second one');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select a_t.assign(array[a_t.row(21, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', 8, 7)]) $$, 'the planner assigns too');
select is(a_t.target('SE-A', 'GR-09'), '8/1', 'and sets the standard target of that step');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.assign(array[a_t.row(22, 'JOB-1-GR', 'GR-09', 'sbx_gr_amgr', 0.4, 4)]) $$, '4 pieces when 10 - 7 = 3 are left: more than the order is allowed (extra for stock)');
select is((a_t.asg(22) ->> 'qty') || '/' || (a_t.asg(22) ->> 'hours'), '4/10', 'planned hours 4 ÷ 0.4 = 10: overtime is allowed');
select is(a_t.target('SE-A', 'GR-09'), '0.4/1', 'an edited target replaces the standard target');

-- 8. กติกาบันทึกผลของพนักงาน GR ------------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select a_t.add(31, 'JOB-1-GR', 'GR-04', 'sbx_gr_amgr', '{}'::jsonb) $$, 'BOM_FORBIDDEN', 'staff still record their own work only');
-- เริ่ม / พัก / ส่งงาน (20270303010000): พนักงาน GR ลงจำนวนผ่าน submitGrWork เท่านั้น (ตรวจใน bom_gr_work_sessions.test.sql) · ผลด้านล่างหัวหน้า GR ลงแทน
select throws_ok($$ select a_t.add(31, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{"good":2}'::jsonb) $$, 'BOM_GR_START_FIRST', 'GR staff do not type a record for the step they are assigned');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.add(31, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{"good":2}'::jsonb) $$, 'the head records the assigned step for the worker');
select lives_ok($$ select a_t.add(32, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{"good":7}'::jsonb) $$, 'more than the assigned pieces is allowed (still open: 2 of 6 done)');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select a_t.add(33, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{}'::jsonb) $$, 'BOM_GR_NOT_ASSIGNED', 'once the assigned pieces are reported the assignment is finished');
select throws_ok($$ select a_t.add(34, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{"stepCode":"GR-05"}'::jsonb) $$, 'BOM_INVALID_GR', 'a step outside the plan is still invalid');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select a_t.add(36, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', '{"good":1}'::jsonb) $$, 'the planner records for any worker without an assignment');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.add(37, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', '{"good":1}'::jsonb) $$, 'the GR head records for any worker too');
select public.app_sandbox_enter(current_setting('test.p_sbx_pt_staff')::uuid);
select throws_ok($$ select a_t.add(38, 'JOB-1-PT', 'PT-01', 'sbx_pt_staff', '{"good":2}'::jsonb) $$, 'BOM_GR_NOT_ASSIGNED', 'PT staff follow the same rule since 20270304010000 (bom_dept_assignments.test.sql)');

-- 9. มอบค้างข้ามวัน: มอบไว้เมื่อวานแล้วยังบันทึกได้วันนี้ (และบันทึกของเมื่อวานเข้าเงื่อนไขด้วย) -------------------------------------------------------
select a_t.back_date(21, 1);
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select is(a_t.asg(21) ->> 'assignedDate', current_setting('test.d1'), 'the assignment is dated yesterday');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.add(41, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', jsonb_build_object('workDate', current_setting('test.d1'), 'good', 2)) $$, 'work dated yesterday fits an assignment made yesterday');
select lives_ok($$ select a_t.add(42, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', '{"good":1}'::jsonb) $$, 'an assignment from yesterday is still open today (3 of 7 done)');
select lives_ok($$ select a_t.add(43, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', '{"good":4}'::jsonb) $$, 'and takes the rest');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select a_t.add(44, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', '{}'::jsonb) $$, 'BOM_GR_NOT_ASSIGNED', 'then it is finished');

-- 10. cancelGrAssignment -----------------------------------------------------------------------------------------------------------------
select throws_ok($$ select a_t.cancel(12, 'ยกเลิก') $$, 'BOM_FORBIDDEN', 'GR staff cannot cancel');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select throws_ok($$ select a_t.cancel(12, 'ยกเลิก') $$, 'BOM_FORBIDDEN', 'nor the head of another department');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select a_t.cancel(12, 'ab') $$, 'BOM_INVALID_GR', 'a cancel needs a reason of three characters');
select throws_ok($$ select a_t.cancel(99, 'ยกเลิก') $$, 'BOM_INVALID_GR', 'an unknown assignment is refused');
select throws_ok($$ select a_t.cancel(11, 'เปลี่ยนคน') $$, 'BOM_GR_ASSIGN_STARTED', 'an assignment the worker has already reported on cannot be cancelled');
select is(a_t.asg(11) ->> 'status', 'open', 'it stays open');
select lives_ok($$ select a_t.cancel(12, 'เปลี่ยนคน') $$, 'an assignment with no record yet is cancelled by the head');
select is(a_t.asg(12) ->> 'status' || '/' || (a_t.asg(12) ->> 'cancelReason'), 'cancelled/เปลี่ยนคน', 'it keeps the reason');
select throws_ok($$ select a_t.cancel(12, 'อีกครั้ง') $$, 'BOM_INVALID_TRANSITION', 'a second cancel counts nothing');
select ok(a_t.audit() like '%grAssignments +1%', 'the history counts the cancel');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select a_t.add(51, 'JOB-1-GR', 'GR-04', 'sbx_gr_staff', '{}'::jsonb) $$, 'BOM_GR_NOT_ASSIGNED', 'a finished or cancelled assignment lets staff record nothing more');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select a_t.cancel(22, 'งานด่วนกว่า') $$, 'the planner cancels the other worker''s open assignment');
select lives_ok($$ select a_t.assign(array[a_t.row(23, 'JOB-1-GR', 'GR-09', 'sbx_gr_amgr', 4, 1)]) $$, 'the cancelled share can be assigned again (10 - 9 recorded = 1)');
select throws_ok($$ select a_t.assign(array[a_t.row(24, 'JOB-1-GR', 'GR-09', 'sbx_gr_staff', 4, 1)]) $$, 'BOM_GR_ASSIGN_EXCEEDS', 'and nothing more than that');

-- 11. แจ้งแผนกจากผังสายการผลิต (app_gantt_notify_dept) -------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select throws_ok($$ select public.app_gantt_notify_dept('251214-26001', 'GR') $$, 'BOM_FORBIDDEN', 'ordinary staff cannot notify');
select public.app_sandbox_enter(current_setting('test.p_sbx_pt_staff')::uuid);
select throws_ok($$ select public.app_gantt_notify_dept('251214-26001', 'GR') $$, 'BOM_FORBIDDEN', 'nor PT staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select throws_ok($$ select public.app_gantt_notify_dept('251214-26001', 'XX') $$, 'BOM_INVALID_PAYLOAD', 'an unknown department is refused');
select throws_ok($$ select public.app_gantt_notify_dept('251214-26001', 'GR; drop') $$, 'BOM_INVALID_PAYLOAD', 'nor free text');
select throws_ok($$ select public.app_gantt_notify_dept('NO-SUCH-ORDER', 'GR') $$, 'BOM_NOT_FOUND', 'the order must exist');
select throws_ok($$ select public.app_gantt_notify_dept(null, 'GR') $$, 'BOM_INVALID_PAYLOAD', 'an order is required');
select is(public.app_gantt_notify_dept('251214-26001', 'GR'), '{"ok": true, "duplicate": false}'::jsonb, 'a salesperson (SA) notifies the GR owners');
select ok(a_t.n('SBX-GR-AMGR', 'factory_notify') = 1 and a_t.n('SBX-PP-STAFF', 'factory_notify') = 1 and a_t.n('SBX-SA-STAFF', 'factory_notify') = 0
          and a_t.n('SBX-GR-STAFF', 'factory_notify') = 0 and a_t.n('SBX-PK-MGR', 'factory_notify') = 0,
  'the GR head and planning get it; the sender, staff and other heads do not');
select is(public.app_gantt_notify_dept('251214-26001', 'GR'), '{"ok": true, "duplicate": true}'::jsonb, 'the same order and department on the same day is a duplicate');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select is(public.app_gantt_notify_dept('251214-26001', 'GR'), '{"ok": true, "duplicate": true}'::jsonb, 'whoever presses it second');
select ok(a_t.n('SBX-GR-AMGR', 'factory_notify') = 1 and a_t.n('SBX-PP-STAFF', 'factory_notify') = 1 and a_t.notifies() = 1, 'a duplicate adds no alert and no row');
select is(public.app_gantt_notify_dept('251214-26001', 'PK'), '{"ok": true, "duplicate": false}'::jsonb, 'another department of the same order is a new notice (a department manager is a viewer)');
select ok(a_t.n('SBX-PK-MGR', 'factory_notify') = 1 and a_t.n('SBX-PP-STAFF', 'factory_notify') = 2 and a_t.n('SBX-RB-MGR', 'factory_notify') = 0, 'to the PK head and planning, not to the sender');
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select is(public.app_gantt_notify_dept('251214-26001', 'WH'), '{"ok": true, "duplicate": false}'::jsonb, 'the general manager notifies');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(public.app_gantt_notify_dept('251214-26001', 'ST'), '{"ok": true, "duplicate": false}'::jsonb, 'and the factory manager');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_notify_dept('251214-26001', 'QA'), '{"ok": true, "duplicate": false}'::jsonb, 'and planning');
select is(a_t.notifies(), 5, 'one stored notice per order, department and day');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select ok(exists (select 1 from jsonb_array_elements(public.app_gantt_alerts() -> 'alerts') a where a ->> 'kind' = 'factory_notify' and a ->> 'title' like '%251214-26001%'),
  'the notice shows in the test alert list the production plan page reads');

-- 12. ลำดับการนับผลเข้ากับแถวมอบหมาย: เก่าก่อน · มอบซ้ำวันเดียวกัน · ผลที่หัวหน้าลงก่อนมอบไม่นับ · แก้ผลของพนักงานเปลี่ยนขั้น / วันไม่ได้ ------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select a_t.save('{"items":{"upsert":[{"code":"SE-B","kind":"SE","name":"ชิ้นยาง B","ownerDept":"GR","uom":"pcs"}]}}'::jsonb, 'importFlat');
select a_t.save(jsonb_build_object('orders', jsonb_build_object('upsert', jsonb_build_array(current_setting('test.ord')::jsonb || '{"id":"251214-26002"}'::jsonb))), 'createOrder');
select lives_ok($$ select a_t.save(jsonb_build_object(
  'orders', jsonb_build_object('upsert', jsonb_build_array(a_t.order_row('251214-26002') || '{"status":"released"}'::jsonb)),
  'jobs', jsonb_build_object('upsert', jsonb_build_array(
    current_setting('test.job')::jsonb || '{"id":"JOB-2-GR","orderId":"251214-26002","dept":"GR","itemCode":"SE-B","kind":"SE"}'::jsonb,
    current_setting('test.job')::jsonb || '{"id":"JOB-3-GR","orderId":"251214-26002","dept":"GR","itemCode":"SE-A","kind":"SE"}'::jsonb))), 'releaseOrder') $$,
  'a second order is released with two more GR jobs');
select lives_ok($$ select a_t.plan('JOB-2-GR', array['GR-04', 'GR-09']) $$, 'the first has the same two steps (target 10)');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.assign(array[a_t.row(61, 'JOB-2-GR', 'GR-04', 'sbx_gr_staff', 4, 4)]) $$, 'the head assigns 4 pieces to the worker');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select a_t.work(61, 71, 4) $$, 'the worker starts and submits all 4');
select is(a_t.done(61), 4, 'the first assignment is finished');
select throws_ok($$ select a_t.add(72, 'JOB-2-GR', 'GR-04', 'sbx_gr_staff', '{}'::jsonb) $$, 'BOM_GR_NOT_ASSIGNED', 'and the worker has nothing left to report on that step');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.assign(array[a_t.row(62, 'JOB-2-GR', 'GR-04', 'sbx_gr_staff', 3, 3)]) $$, 'a second assignment on the same day for the same worker and step is allowed');
select is(a_t.done(61) || '/' || a_t.done(62), '4/0', 'the earlier reports go to the first assignment; the second starts at zero (not finished at once)');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select a_t.work(62, 72, 1) $$, 'the worker can report on the second assignment');
select is(a_t.done(61) || '/' || a_t.done(62), '4/1', 'one piece counts for the second');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select a_t.cancel(62, 'เปลี่ยนคน') $$, 'BOM_GR_ASSIGN_STARTED', 'a second assignment with a piece done cannot be cancelled');
select lives_ok($$ select a_t.assign(array[a_t.row(63, 'JOB-2-GR', 'GR-04', 'sbx_gr_amgr', 3, 3)]) $$, 'what is left (10 - 5 reported - 2 still open = 3) can be assigned to someone else');
select ok(a_t.audit() like '%grAssignments +1%' and a_t.audit() not like '%grConfig%', 'the same target again: the settings are not rewritten and not counted');
select lives_ok($$ select a_t.cancel(63, 'เปลี่ยนคน') $$, 'an assignment with nothing done is cancelled even though another one of the step has records');
-- ข้ามวัน: มอบเมื่อวานยังนับต่อ · ผลที่หัวหน้าลงก่อนมอบไม่นับเข้าแถวมอบ
select lives_ok($$ select a_t.add(73, 'JOB-2-GR', 'GR-09', 'sbx_gr_staff', '{"good":3}'::jsonb) $$, 'the head records 3 pieces for the worker before any assignment on GR-09');
select lives_ok($$ select a_t.assign(array[a_t.row(64, 'JOB-2-GR', 'GR-09', 'sbx_gr_staff', 5, 5)]) $$, 'then assigns 5 pieces of that step');
select is(a_t.done(64), 0, 'the record made before the assignment does not count for it');
select lives_ok($$ select a_t.assign(array[a_t.row(65, 'JOB-2-GR', 'GR-09', 'sbx_gr_amgr', 3, 3)]) $$, 'so 10 - 3 recorded - 5 open = 2 are left, and 3 can be assigned (one above the order, for stock)');
select is(a_t.asg(65) ->> 'qty', '3', 'with the typed quantity kept');
select a_t.back_date(64, 1);
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select a_t.work(64, 74, 2) $$, 'an assignment from yesterday takes today''s report');
select is(a_t.done(64), 2, 'and counts it');
-- แก้ผล: พนักงาน GR เปลี่ยนขั้น / วันที่ไม่ได้ (เลี่ยงกติกางานที่ได้รับมอบ)
select throws_ok($$ select a_t.edit(74, '{"stepCode":"GR-04"}'::jsonb) $$, 'BOM_GR_NOT_ASSIGNED', 'GR staff cannot move a record of their own to another step');
select throws_ok($$ select a_t.edit(74, jsonb_build_object('workDate', current_setting('test.d1'))) $$, 'BOM_GR_NOT_ASSIGNED', 'nor to another date');
select lives_ok($$ select a_t.edit(74, '{"good":1}'::jsonb) $$, 'but may correct the numbers on the same step and date');
select is(a_t.rec(74) ->> 'good', '1', 'the correction is stored');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select lives_ok($$ select a_t.edit(74, '{"stepCode":"GR-04"}'::jsonb) $$, 'the GR head may move a record to another step');

-- 13. มอบไม่ได้เมื่อใบรอ sales ตัดสินใจยกเลิก หรืองานพักไว้ ----------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select a_t.plan('JOB-3-GR', array['GR-04']) $$, 'the second job has a step');
select lives_ok($$ select a_t.save(jsonb_build_object('jobs', jsonb_build_object('upsert', jsonb_build_array(a_t.job('JOB-3-GR')
    || jsonb_build_object('status', 'hold', 'reports', (a_t.job('JOB-3-GR') -> 'reports') || '[{"good":0,"reject":0,"note":"รอเครื่องเจียร์"}]'::jsonb)))), 'setJobStatus') $$, 'it is put on hold');
select throws_ok($$ select a_t.assign(array[a_t.row(81, 'JOB-3-GR', 'GR-04', 'sbx_gr_staff', 4, 4)]) $$, 'BOM_INVALID_TRANSITION', 'a job on hold takes no assignment');
select lives_ok($$ select a_t.save(jsonb_build_object('jobs', jsonb_build_object('upsert', jsonb_build_array(a_t.job('JOB-3-GR') || '{"status":"in_progress"}'::jsonb))), 'setJobStatus') $$, 'the hold is lifted');
-- เป้าในฟอร์มเก่าไม่ทับเป้าที่คนอื่นเพิ่งตั้ง
select set_config('test.bv', a_t.ver()::text, true);
select a_t.retarget('SE-A', 'GR-04', 5);
select throws_ok($$ select public.app_bom_save_master(jsonb_build_object('grAssignments', jsonb_build_object('upsert', jsonb_build_array(a_t.row(81, 'JOB-3-GR', 'GR-04', 'sbx_gr_staff', 3, 4)))),
  current_setting('test.bv')::bigint, 'assignGrWork') $$, 'BOM_STALE', 'a target from before someone else changed the settings does not replace the newer one');
select is(a_t.target('SE-A', 'GR-04') || '/' || coalesce(a_t.asg(81) ->> 'id', 'none'), '5/1/none', 'the newer target stays and nothing is assigned');
select lives_ok($$ select a_t.assign(array[a_t.row(81, 'JOB-3-GR', 'GR-04', 'sbx_gr_staff', 4, 4)]) $$, 'after a reload the same assignment goes through');
select is(a_t.target('SE-A', 'GR-04'), '4/1', 'and its target is the new standard');
-- ตั้งขั้นตอน: ขั้นที่มอบแล้วเอาออกไม่ได้ (20270305010000) · ขั้นที่ไม่เคยมอบหรือยกเลิกการมอบแล้วเอาออกได้
select lives_ok($$ select a_t.plan('JOB-3-GR', array['GR-04', 'GR-06', 'GR-09']) $$, 'two more steps are added to the job');
select throws_ok($$ select a_t.plan('JOB-3-GR', array['GR-06', 'GR-09']) $$, 'BOM_STALE', 'a step with an open assignment cannot be taken out of the job');
select lives_ok($$ select a_t.plan('JOB-3-GR', array['GR-04', 'GR-09']) $$, 'a step never assigned can');
select lives_ok($$ select a_t.assign(array[a_t.row(83, 'JOB-3-GR', 'GR-09', 'sbx_gr_amgr', 2, 2)]) $$, 'the other step is assigned');
select throws_ok($$ select a_t.plan('JOB-3-GR', array['GR-04']) $$, 'BOM_STALE', 'and now has to stay');
select lives_ok($$ select a_t.cancel(83, 'มอบผิดขั้น') $$, 'the assignment is cancelled');
select lives_ok($$ select a_t.plan('JOB-3-GR', array['GR-04']) $$, 'and the step can be taken out again');
-- การมอบที่ปิดแล้วไม่กัน: มีผล active = ด่านเดิม · ยกเลิกผลแล้วเอาออกได้
select lives_ok($$ select a_t.plan('JOB-3-GR', array['GR-04', 'GR-09']) $$, 'the step is added back');
select lives_ok($$ select a_t.assign(array[a_t.row(84, 'JOB-3-GR', 'GR-09', 'sbx_gr_staff', 2, 2)]) $$, 'and assigned');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select lives_ok($$ select a_t.work(84, 85, 2) $$, 'the worker hands in all of it');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select a_t.gr('grAssignments', jsonb_build_array(jsonb_build_object('id', a_t.uid(84))), 'closeGrAssignment') $$, 'planning closes the assignment');
select throws_ok($$ select a_t.plan('JOB-3-GR', array['GR-04']) $$, 'BOM_INVALID_GR', 'a step with a result stays');
select lives_ok($$ select a_t.gr('grRecords', jsonb_build_array(jsonb_build_object('id', a_t.uid(85), 'reason', 'มอบผิดขั้น')), 'voidGrRecord') $$, 'the result is cancelled');
select lives_ok($$ select a_t.plan('JOB-3-GR', array['GR-04']) $$, 'then the step can be taken out although its assignment is closed');
select a_t.mark_sales_cancel('251214-26002');
select throws_ok($$ select a_t.assign(array[a_t.row(82, 'JOB-3-GR', 'GR-04', 'sbx_gr_amgr', 2, 2)]) $$, 'BOM_INVALID_TRANSITION', 'an order whose cancel waits for the planning choice takes no assignment');

reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::integer from public.bom_gr_assignments where is_test), 13, 'thirteen assignments are stored');
select is((select count(*)::integer from public.bom_gr_assignments where not is_test), 0, 'none of them is real data');
select * from finish();
rollback;
