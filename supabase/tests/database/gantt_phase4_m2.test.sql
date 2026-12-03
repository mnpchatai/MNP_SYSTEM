-- แผนผลิต (Gantt) เฟส 4 ขั้น M2 (20270129010000_gantt_phase4_m2_baseline.sql)
--   แผนตั้งต้นต่องาน: ฝ่ายวางแผน (private.bom_can_plan_orders) เก็บงานที่ยังไม่มีแผนตั้งต้น · เก็บทับได้เมื่อมีเหตุผล (ประวัติ field 'baseline' หนึ่งแถวต่องาน)
--   ผู้อ่าน BOM เห็นแผนตั้งต้นใน app_gantt_plan().baselines · ฝ่ายขายอย่างเดียวได้ [] · หัวหน้าแผนก / พนักงาน / ฝ่ายขาย / IT เก็บไม่ได้ · anon เรียกไม่ได้
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง / สิทธิ์ตาราง / lab-only / โหมดทดสอบ · เก็บครั้งแรก · เก็บทับ (มี / ไม่มีเหตุผล) · รูปของคำขอ · ธุรกรรมเดียว
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated นอก throws_ok จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -----------------------------------------------------------------------------------------------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.bom_plan_baselines'::regclass), 'the baseline table has RLS enabled');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
                      where has_table_privilege(r.role, 'public.bom_plan_baselines', p.priv)),
  'anon and authenticated have no direct privilege on the baseline table');
select is((select count(*)::integer from pg_policy p where p.polrelid = 'public.bom_plan_baselines'::regclass and p.polname = 'bom_plan_baselines_no_direct_access'), 1,
  'the table has the deny-all policy');
select is((select count(*)::integer from pg_policy p where p.polrelid = 'public.bom_plan_baselines'::regclass and p.polname = 'lab_only_no_access' and not p.polpermissive), 1,
  'and the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g where not g.tgisinternal and g.tgrelid = 'public.bom_plan_baselines'::regclass and g.tgname = 'bom_plan_baselines_sandbox_scope'), 1,
  'test data is separated from real data by trigger');
select ok(array['bom_plan_baselines', 'bom_group_overtime', 'bom_job_plans', 'bom_plan_queues', 'bom_plan_changes', 'ncr_edit_history'] <@ private.sandbox_unguarded_tables(),
  'the baseline table is in the sandbox-aware list and the earlier tables stay');
select ok(position('''bom_plan_baselines''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
          and position('''bom_plan_baselines''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
            < position('''bom_plan_changes''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
          and position('''bom_group_overtime''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0,
  'the BOM purge deletes baselines (before the history) and keeps the capacity tables');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('public.app_gantt_baseline_save(jsonb,text)'::regprocedure, 'public.app_gantt_plan()'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 2,
  'the new and the replaced RPC are security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_gantt_baseline_save(jsonb,text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_gantt_baseline_save(jsonb,text)', 'execute')
          and not has_function_privilege('anon', 'public.app_gantt_plan()', 'execute'),
  'anon cannot call the baseline save or the plan; authenticated can call the save');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f740000-0000-0000-0000-000000000001', 'gm2-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f740000-0000-0000-0000-000000000101', 'GM2-ADMIN', 'Gm2', 'Admin', 'gm2-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f740000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
create schema gm2_t;
grant usage on schema gm2_t to authenticated;
create function gm2_t.emp(p_no text) returns public.employees language sql stable as $$ select e.* from public.employees e where e.employee_no = p_no $$;
select ok(private.bom_can_plan_orders(gm2_t.emp('SBX-PP-STAFF')) and private.bom_can_read(gm2_t.emp('SBX-GR-AMGR'))
          and not private.bom_can_plan_orders(gm2_t.emp('SBX-GR-AMGR')) and private.bom_can_sell(gm2_t.emp('SBX-SA-STAFF'))
          and not private.bom_can_read(gm2_t.emp('SBX-SA-STAFF')) and not private.bom_can_read(gm2_t.emp('SBX-IT-STAFF')),
  'PP staff plan · the GR head reads but does not plan · SA staff sell only · IT staff do neither');

-- ชิ้นงาน ใบ งาน (โหมดทดสอบ) · GR = M2-1, M2-2 · PK = M2-3 · ST = M2-4 (แผนกที่ไม่มีคิว) · M2-5 = งานของใบร่าง (ใบไม่เปิด)
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'M2-I' || g, 'FG', 'ชิ้นสาธิต ' || g, 'GR', 'pcs' from generate_series(1, 5) g;
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status)
select true, 'M2-PI-' || g, 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762400000000 + g * 100000000, case when g = 5 then 'draft' else 'released' end
from generate_series(1, 5) g;
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, 'queued'
from (values ('M2-1', 'GR', 'M2-I1', 'M2-PI-1'), ('M2-2', 'GR', 'M2-I2', 'M2-PI-2'), ('M2-3', 'PK', 'M2-I3', 'M2-PI-3'),
             ('M2-4', 'ST', 'M2-I4', 'M2-PI-4'), ('M2-5', 'GR', 'M2-I5', 'M2-PI-5')) v(job_no, dept, item, pi_no)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;

-- แถวของคำขอ: เวลาเป็น ISO UTC · วันที่นับจากวันนี้ (อยู่ในช่วง 3 ปีก่อน – 5 ปีหลังเสมอ)
create function gm2_t.row(p_job text, p_start_days integer, p_finish_days integer) returns jsonb language sql stable as $$
  select jsonb_build_object('jobId', p_job,
    'plannedStart', to_char((date_trunc('day', now()) + make_interval(days => p_start_days) + interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'plannedFinish', to_char((date_trunc('day', now()) + make_interval(days => p_finish_days) + interval '9 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
$$;
create function gm2_t.baseline(p_job text) returns jsonb language sql stable as $$
  select b from jsonb_array_elements(public.app_gantt_plan() -> 'baselines') b where b ->> 'jobId' = p_job
$$;
grant execute on all functions in schema gm2_t to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f740000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 3. ฝ่ายวางแผน: เก็บครั้งแรก · เก็บทับพร้อมเหตุผล · ปฏิเสธรูปผิด ------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_plan() -> 'rights' -> 'baseline', 'true'::jsonb, 'the planner may keep baselines');
select is(public.app_gantt_plan() -> 'baselines', '[]'::jsonb, 'no baseline yet');
select is(public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-1', 1, 3), gm2_t.row('M2-2', 3, 5))), '{"saved":2,"replaced":0}'::jsonb,
  'the planner keeps the baseline of two jobs without one (no reason needed)');
select is(jsonb_array_length(public.app_gantt_plan() -> 'baselines'), 2, 'readers get both baselines');
select is(gm2_t.baseline('M2-1') ->> 'plannedStart', gm2_t.row('M2-1', 1, 3) ->> 'plannedStart', 'with the planned start sent');
select is(gm2_t.baseline('M2-1') ->> 'plannedFinish', gm2_t.row('M2-1', 1, 3) ->> 'plannedFinish', 'and the planned finish');
select ok((select bool_and(k in ('jobId', 'plannedStart', 'plannedFinish', 'savedAt')) from jsonb_object_keys(gm2_t.baseline('M2-1')) k),
  'a baseline row carries only the job, the two dates and when it was kept');
select is((select count(*)::integer from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c where c ->> 'field' = 'baseline'), 0,
  'keeping a first baseline writes no history');

select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-1', 2, 6))) $$, 'GANTT_REASON_REQUIRED',
  'an existing baseline is not overwritten without a reason');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-1', 2, 6)), '   ') $$, 'GANTT_REASON_REQUIRED',
  'a blank reason is no reason');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-1', 2, 6)), 'ab') $$, 'GANTT_REASON_REQUIRED',
  'a reason shorter than 3 characters');
-- ธุรกรรมเดียว: งานใหม่ M2-3 คู่กับงานที่มีแผนตั้งต้นแล้วโดยไม่มีเหตุผล = ไม่มีอะไรถูกเขียน
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-3', 4, 6), gm2_t.row('M2-1', 2, 6))) $$, 'GANTT_REASON_REQUIRED',
  'a batch with one existing baseline and no reason is refused');
select ok(gm2_t.baseline('M2-3') is null, 'and the new job in that batch was not kept either (one transaction)');

select is(public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-1', 2, 6), gm2_t.row('M2-2', 3, 5)), 'ลูกค้าเลื่อนรับของ'),
  '{"saved":0,"replaced":1}'::jsonb, 'with a reason the order is kept again: the changed job is replaced, the unchanged one skipped');
select is(gm2_t.baseline('M2-1') ->> 'plannedFinish', gm2_t.row('M2-1', 2, 6) ->> 'plannedFinish', 'the baseline holds the new dates');
select ok((select c ->> 'jobId' = 'M2-1' and c ->> 'orderId' = 'M2-PI-1' and c ->> 'dept' = 'GR' and c ->> 'reason' = 'ลูกค้าเลื่อนรับของ'
                  and c ->> 'by' = current_setting('test.n_sbx_pp_staff')
                  and c ->> 'from' ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/\d{4}-\d{2}-\d{2} \d{2}:\d{2}$' and c ->> 'to' ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/\d{4}-\d{2}-\d{2} \d{2}:\d{2}$'
                  and c ->> 'from' <> c ->> 'to'
           from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c where c ->> 'field' = 'baseline'),
  'one history row for the replaced job: old → new dates (Bangkok time), reason and actor');
select is((select count(*)::integer from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c where c ->> 'field' = 'baseline'), 1,
  'and no row for the unchanged job');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-1', 2, 6)), 'ซ้ำของเดิม') $$, 'GANTT_NO_CHANGE',
  'the same dates again are no change');
select is(public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-3', 4, 6), gm2_t.row('M2-1', 1, 7)), 'เก็บทับพร้อมงานใหม่'),
  '{"saved":1,"replaced":1}'::jsonb, 'a batch with a reason both adds new jobs and replaces old ones');

select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-2', 5, 3)), 'วันเสร็จก่อนวันเริ่ม') $$, 'GANTT_INVALID',
  'a finish before the start is refused');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-4', 1, 2))) $$, 'GANTT_INVALID',
  'a job of a department without a queue (ST) has no baseline');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-5', 1, 2))) $$, 'GANTT_STALE',
  'a job of an order that is not released');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('NO-SUCH-JOB', 1, 2))) $$, 'GANTT_STALE', 'an unknown job');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-2', 1, 2), gm2_t.row('M2-2', 1, 2)), 'ส่งซ้ำ') $$, 'GANTT_INVALID',
  'the same job twice');
select throws_ok($$ select public.app_gantt_baseline_save('[{"jobId":"M2-2","plannedStart":"now","plannedFinish":"tomorrow"}]'::jsonb, 'คำแทนวันที่') $$, 'GANTT_INVALID',
  'dates must be ISO 8601 with a time zone');
select throws_ok($$ select public.app_gantt_baseline_save('[{"jobId":"M2-2","plannedStart":"2026-02-30T01:00:00Z","plannedFinish":"2026-03-02T01:00:00Z"}]'::jsonb, 'วันที่ไม่มีจริง') $$,
  'GANTT_INVALID', 'a date that does not exist');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-2', 1, 4000)), 'ไกลเกิน') $$, 'GANTT_INVALID', 'more than five years ahead');
select throws_ok($$ select public.app_gantt_baseline_save('[]'::jsonb) $$, 'GANTT_INVALID', 'an empty list');
select throws_ok($$ select public.app_gantt_baseline_save('{"jobId":"M2-2"}'::jsonb) $$, 'GANTT_INVALID', 'not a list');
select throws_ok($$ select public.app_gantt_baseline_save(null) $$, 'GANTT_INVALID', 'no list');
select throws_ok($$ select public.app_gantt_baseline_save('["M2-2"]'::jsonb) $$, 'GANTT_INVALID', 'a row that is not an object');
select throws_ok('select count(*) from public.bom_plan_baselines', '42501', null, 'clients cannot read the baseline table directly');
select throws_ok($$ insert into public.bom_plan_baselines (job_pk, dept, job_no, order_no, planned_start, planned_finish)
                    values (gen_random_uuid(), 'GR', 'X', 'X', now(), now()) $$, '42501', null, 'nor write it');

-- 4. หัวหน้าแผนก: อ่านได้ เก็บไม่ได้ ---------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(public.app_gantt_plan() -> 'rights' -> 'baseline', 'false'::jsonb, 'a department head may not keep baselines');
select is(jsonb_array_length(public.app_gantt_plan() -> 'baselines'), 3, 'but reads them');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-2', 1, 9)), 'หัวหน้าเก็บเอง') $$, 'BOM_FORBIDDEN',
  'and cannot save one, even for the own department');

-- 5. ฝ่ายขาย: ไม่เห็นแผนตั้งต้น · เก็บไม่ได้ ---------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select is(public.app_gantt_plan() -> 'baselines', '[]'::jsonb, 'SA staff get no baselines (like the history)');
select is(public.app_gantt_plan() -> 'rights', '{"pp":false,"depts":[],"machineDepts":[],"baseline":false}'::jsonb, 'and no right at all');
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-2', 1, 9))) $$, 'BOM_FORBIDDEN', 'SA staff cannot keep a baseline');

-- 6. ผู้ที่ไม่ใช่ผู้อ่าน BOM: ถูกปฏิเสธ -----------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid);
select throws_ok($$ select public.app_gantt_baseline_save(jsonb_build_array(gm2_t.row('M2-2', 1, 9))) $$, 'BOM_FORBIDDEN', 'IT staff cannot keep a baseline');

-- 7. ตารางหลังการเก็บ (อ่านด้วย reset role) · ลบงาน = แผนตั้งต้นของงานนั้นถูกลบตาม (FK on delete cascade) ----------------------------
reset role;
select is((select string_agg(b.job_no || ':' || b.dept || ':' || b.order_no, ',' order by b.job_no) from public.bom_plan_baselines b where b.is_test), 'M2-1:GR:M2-PI-1,M2-2:GR:M2-PI-2,M2-3:PK:M2-PI-3',
  'one row per job with the job, department and order kept as text');
select ok((select bool_and(b.saved_by = current_setting('test.p_sbx_pp_staff')::uuid) from public.bom_plan_baselines b where b.is_test), 'saved by the planner');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_plan_baselines'::regclass and c.contype = 'f'
                    and c.confrelid = 'public.bom_jobs'::regclass and c.confdeltype = 'c'),
  'a baseline follows its job: deleting the job deletes the baseline');

select * from finish();
rollback;
