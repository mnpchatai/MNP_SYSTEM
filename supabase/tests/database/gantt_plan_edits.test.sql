-- แผนผลิต (Gantt) เฟส 2 (20270114010000_gantt_plan_edits.sql)
--   app_gantt_plan (ผู้อ่าน BOM · รวมคิวที่รอทำ queues) · app_gantt_rb_rates (นาทีต่อ kg ต่อคอมปาวด์ ไม่มีสูตร / น้ำหนัก / ราคา) · app_gantt_save (ฝ่ายวางแผนทุกแผนก · หัวหน้าแผนกของตัวเอง)
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง / สิทธิ์ตาราง / lab-only / โหมดทดสอบ · ผู้อ่าน · ฝ่ายวางแผน · หัวหน้าแผนก · พนักงาน · ชุดงานรอคิว (เริ่มแล้ว / พัก / ใบร่าง / WO)
--   · คิวที่ใช้จริง (private.gantt_queue: งานด่วนก่อน · รวมงานที่มี / ไม่มีลำดับ · ลำดับเท่ากัน) · ย้ายได้เฉพาะงานที่ระบุ · งานด่วนอยู่หน้า
--   · รุ่น · เหตุผล · ด่วน / ล็อก (หัวหน้าแผนกย้ายข้ามงานที่ล็อกไม่ได้) · วันเริ่มไม่ก่อน · ประวัติ (ลำดับที่รอทำ) · การลบงาน · การล้างข้อมูลทดสอบ
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------
select is((select count(*)::integer from pg_class c
           where c.oid in ('public.bom_job_plans'::regclass, 'public.bom_plan_queues'::regclass, 'public.bom_plan_changes'::regclass) and c.relrowsecurity), 3,
  'the three new tables have RLS enabled');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv),
                             unnest(array['public.bom_job_plans', 'public.bom_plan_queues', 'public.bom_plan_changes']) t(name)
                      where has_table_privilege(r.role, t.name, p.priv)),
  'anon and authenticated have no direct privilege on the new tables');
select ok(not has_sequence_privilege('authenticated', pg_get_serial_sequence('public.bom_plan_changes', 'seq'), 'usage')
          and not has_sequence_privilege('anon', pg_get_serial_sequence('public.bom_plan_changes', 'seq'), 'usage'),
  'clients cannot use the history sequence');
select is((select count(*)::integer from pg_policy p
           where (p.polrelid = 'public.bom_job_plans'::regclass and p.polname = 'bom_job_plans_no_direct_access')
              or (p.polrelid = 'public.bom_plan_queues'::regclass and p.polname = 'bom_plan_queues_no_direct_access')
              or (p.polrelid = 'public.bom_plan_changes'::regclass and p.polname = 'bom_plan_changes_no_direct_access')), 3,
  'each table has the deny-all policy');
select is((select count(*)::integer from pg_policy p
           where p.polrelid in ('public.bom_job_plans'::regclass, 'public.bom_plan_queues'::regclass, 'public.bom_plan_changes'::regclass)
             and p.polname = 'lab_only_no_access' and not p.polpermissive), 3,
  'and the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g where not g.tgisinternal
            and ((g.tgrelid = 'public.bom_job_plans'::regclass and g.tgname = 'bom_job_plans_sandbox_scope')
              or (g.tgrelid = 'public.bom_plan_queues'::regclass and g.tgname = 'bom_plan_queues_sandbox_scope')
              or (g.tgrelid = 'public.bom_plan_changes'::regclass and g.tgname = 'bom_plan_changes_sandbox_scope'))), 3,
  'each table separates test data from real data by trigger');
select ok(array['bom_job_plans', 'bom_plan_queues', 'bom_plan_changes', 'bom_order_requests', 'bom_gr_handovers', 'rf_part_categories', 'rf_station_standards',
                'itrp_request_devices', 'itar_requests', 'client_error_logs'] <@ private.sandbox_unguarded_tables(),
  'the new tables are sandbox aware and the patched list keeps the earlier tables');
select ok(array['bom_job_plans', 'bom_plan_queues', 'bom_plan_changes', 'bom_machine_groups', 'bom_item_machine_groups', 'bom_group_overtime', 'ncr_edit_history'] <@ private.sandbox_unguarded_tables(), 'the three plan tables, the three capacity tables and ncr_edit_history are in the sandbox-aware list');
select ok(position('bom_plan_changes' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('bom_job_plans' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('bom_plan_queues' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('bom_order_requests' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('request.jwt.claims' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0,
  'the BOM purge deletes the plan tables and keeps the earlier tables and the claims hand-off');
select ok(position('bom_plan_changes' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
          < position('''bom_jobs''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)),
  'the plan tables are purged before the jobs they point to');
select ok(not exists (
    select 1 from unnest(array['private.gantt_queue_depts()', 'private.gantt_job_started(public.bom_jobs)', 'private.gantt_pending(text,boolean)',
                               'private.gantt_queue(text,boolean)', 'private.sandbox_unguarded_tables()']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or has_function_privilege('authenticated', f.sig, 'execute')),
  'clients cannot call the private helpers');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('private.gantt_job_started(public.bom_jobs)'::regprocedure, 'private.gantt_pending(text,boolean)'::regprocedure,
                           'private.gantt_queue(text,boolean)'::regprocedure,
                           'public.app_gantt_plan()'::regprocedure, 'public.app_gantt_rb_rates()'::regprocedure,
                           'public.app_gantt_save(text,bigint,text[],text,jsonb,text)'::regprocedure, 'public.app_sandbox_purge_bom()'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 7,
  'the helpers, the RPCs and the patched purge are security definer with an empty search_path');
select ok(not exists (
    select 1 from unnest(array['public.app_gantt_plan()', 'public.app_gantt_rb_rates()', 'public.app_gantt_save(text,bigint,text[],text,jsonb,text)',
                               'public.app_sandbox_purge_bom()']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'the public RPCs are for authenticated only');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f700000-0000-0000-0000-000000000001', 'gantt-admin@test.local', '{}'),
  ('8f700000-0000-0000-0000-000000000002', 'gantt-staff@test.local', '{}'),
  ('8f700000-0000-0000-0000-000000000003', 'mnplab001-gantt@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f700000-0000-0000-0000-000000000101', 'GANTT-ADMIN', 'Gantt', 'Admin', 'gantt-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f700000-0000-0000-0000-000000000001'),
  ('8f700000-0000-0000-0000-000000000102', 'GANTT-PP-REAL', 'Gantt', 'Planner', 'gantt-staff@test.local', 'PP',
   (select id from public.departments where code = 'PP'), (select id from public.roles where code = 'staff'), '8f700000-0000-0000-0000-000000000002'),
  ('8f700000-0000-0000-0000-000000000103', 'MNPLAB001', 'แล็บ', 'หนึ่ง', 'mnplab001-gantt@test.local', 'LAB',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'staff'), '8f700000-0000-0000-0000-000000000003');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select is((select count(*)::integer from public.employees e join public.departments d on d.id = e.department_id join public.roles r on r.id = e.role_id
           where e.is_test and ((e.employee_no = 'SBX-PP-STAFF' and d.code = 'PP')
                                or (e.employee_no = 'SBX-GR-AMGR' and d.code = 'GR' and r.code = 'assistant_department_manager')
                                or (e.employee_no = 'SBX-GR-STAFF' and d.code = 'GR' and r.code = 'staff')
                                or (e.employee_no = 'SBX-PK-MGR' and d.code = 'PK' and r.code = 'department_manager')
                                or (e.employee_no = 'SBX-SA-STAFF' and d.code = 'SA'))), 5,
  'the personas used below belong to the departments and roles the rules name');
select ok(not private.bom_can_plan_orders((select e from public.employees e where e.employee_no = 'SBX-GR-AMGR'))
          and private.bom_gr_is_head((select e from public.employees e where e.employee_no = 'SBX-GR-AMGR'), 'GR')
          and not private.bom_gr_is_head((select e from public.employees e where e.employee_no = 'SBX-GR-AMGR'), 'PT')
          and private.bom_can_plan_orders((select e from public.employees e where e.employee_no = 'SBX-PP-STAFF'))
          and not private.bom_can_read((select e from public.employees e where e.employee_no = 'SBX-SA-STAFF'))
          and private.bom_can_read((select e from public.employees e where e.employee_no = 'SBX-GR-STAFF')),
  'the GR assistant manager is a GR head and not a planner · PP staff plan · SA staff do not read BOM · GR staff do');

create schema gt_t;
grant usage on schema gt_t to authenticated;
create function gt_t.ver(p_dept text) returns bigint language sql stable as $$ select (public.app_gantt_plan() -> 'versions' ->> p_dept)::bigint $$;
-- บันทึกด้วยรุ่นปัจจุบันของแผนก
create function gt_t.save(p_dept text, p_order text[], p_job text default null, p_patch jsonb default null, p_reason text default 'จัดคิวตามวันส่งลูกค้า')
returns jsonb language sql volatile as $$
  select public.app_gantt_save(p_dept, gt_t.ver(p_dept), p_order, p_job, p_patch, p_reason)
$$;
create function gt_t.plan(p_job text) returns jsonb language sql stable as $$
  select p from jsonb_array_elements(public.app_gantt_plan() -> 'plans') p where p ->> 'jobId' = p_job
$$;
create function gt_t.ranks(p_jobs text[]) returns text language sql stable as $$
  select string_agg(j || '=' || coalesce(gt_t.plan(j) ->> 'rank', '-'), ',' order by o) from unnest(p_jobs) with ordinality as u(j, o)
$$;
create function gt_t.changes() returns jsonb language sql stable as $$ select public.app_gantt_plan() -> 'changes' $$;
-- คิวที่รอทำของแผนกตามที่ app_gantt_plan ส่งให้หน้าเว็บ (รหัสงานคั่นด้วยจุลภาค)
create function gt_t.queue(p_dept text) returns text language sql stable as $$
  select coalesce(string_agg(e.value, ',' order by e.ord), '') from jsonb_array_elements_text(public.app_gantt_plan() -> 'queues' -> p_dept) with ordinality as e(value, ord)
$$;
create function gt_t.day(p_offset integer) returns text language sql stable as $$
  select to_char((now() at time zone 'Asia/Bangkok')::date + p_offset, 'YYYY-MM-DD')
$$;
-- steps ครบ 7 ขั้นของเวลามาตรฐาน: นาทีของแต่ละขั้นตามลำดับ prep mix1 mix2 mix3 extrusion curing finishing
create function gt_t.steps(p_minutes integer[]) returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('step', s.step, 'minutes', p_minutes[s.ord], 'workers', 2) order by s.ord)
  from unnest(array['prep', 'mix1', 'mix2', 'mix3', 'extrusion', 'curing', 'finishing']) with ordinality as s(step, ord)
$$;
grant execute on all functions in schema gt_t to authenticated;

-- ข้อมูลตั้งต้นใส่ตรงด้วยสิทธิ์เจ้าของตาราง (ยังไม่มี claims จึง is_test คงตามที่ใส่) · ข้อมูลสาธิตทั้งหมด ไม่ใช่ข้อมูลจริง
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'GT-I' || g, 'FG', 'ชิ้นสาธิต ' || g, 'GR', 'pcs' from generate_series(1, 9) g;
insert into public.bom_items (code, kind, name, owner_dept, uom) values ('GT-REAL', 'FG', 'ชิ้นงานจริง', 'GR', 'pcs');
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status) values
  (true, 'GT-PI-1', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762400000000, 'released'),
  (true, 'GT-PI-2', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762500000000, 'in_progress'),
  (true, 'GT-PI-3', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762600000000, 'draft'),
  (true, 'GT-PI-4', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762450000000, 'released'),
  (true, 'GT-PI-5', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762550000000, 'released');
insert into public.bom_orders (pi_no, customer, country, order_type, ordered_at, wh_due, status)
values ('GT-REAL-PI', 'ลูกค้าจริง', 'TH', 'SA', 1762300000000, 1762400000000, 'released');
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status, qty_done, external_ref)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, v.status, v.done, v.ref
from (values
  ('GJ-1', 'GT-PI-1', 'GR', 'GT-I1', 'queued', 0, null::jsonb),       -- รอคิว
  ('GJ-2', 'GT-PI-1', 'GR', 'GT-I2', 'queued', 0, null),              -- รอคิว
  ('GJ-3', 'GT-PI-2', 'GR', 'GT-I3', 'queued', 0, null),              -- รอคิว
  ('GJ-4', 'GT-PI-2', 'GR', 'GT-I4', 'in_progress', 0, null),         -- เริ่มแล้ว (สถานะ)
  ('GJ-5', 'GT-PI-1', 'GR', 'GT-I5', 'hold', 0, null),                -- พัก
  ('GJ-6', 'GT-PI-3', 'GR', 'GT-I6', 'queued', 0, null),              -- ใบร่าง
  ('GJ-7', 'GT-PI-2', 'GR', 'GT-I7', 'queued', 1, null),              -- เริ่มแล้ว (มียอด)
  ('GJ-8', 'GT-PI-1', 'GR', 'GT-I8', 'queued', 0, '{"system":"rubberflow","woId":"WO-GT-NONE"}'), -- เริ่มแล้ว (ผูก WO ที่หาไม่พบ)
  ('PJ-1', 'GT-PI-1', 'PT', 'GT-I1', 'queued', 0, null),              -- รอคิวของ PT
  -- RB ผูก WO ของ RubberFlow (WO ใส่ทีหลังสูตร): planned / released = รอคิว · in_progress = เริ่มแล้ว
  ('RJ-1', 'GT-PI-1', 'RB', 'GT-I2', 'queued', 0, '{"system":"rubberflow","woId":"WO-GT-P"}'),
  ('RJ-2', 'GT-PI-1', 'RB', 'GT-I3', 'queued', 0, '{"system":"rubberflow","woId":"WO-GT-R"}'),
  ('RJ-3', 'GT-PI-1', 'RB', 'GT-I4', 'queued', 0, '{"system":"rubberflow","woId":"WO-GT-I"}'),
  -- PK: คีย์ตั้งต้น KJ-1 KJ-5 KJ-7 (GT-PI-1) → KJ-3 (GT-PI-4) → KJ-2 (GT-PI-2) → KJ-4 KJ-6 (GT-PI-5) · แผนใส่ในข้อ 12
  ('KJ-1', 'GT-PI-1', 'PK', 'GT-I1', 'queued', 0, null),
  ('KJ-5', 'GT-PI-1', 'PK', 'GT-I2', 'queued', 0, null),
  ('KJ-7', 'GT-PI-1', 'PK', 'GT-I3', 'queued', 0, null),
  ('KJ-3', 'GT-PI-4', 'PK', 'GT-I1', 'queued', 0, null),
  ('KJ-2', 'GT-PI-2', 'PK', 'GT-I1', 'queued', 0, null),
  ('KJ-4', 'GT-PI-5', 'PK', 'GT-I1', 'queued', 0, null),
  ('KJ-6', 'GT-PI-5', 'PK', 'GT-I2', 'queued', 0, null)
) v(job_no, pi_no, dept, item, status, done, ref)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;
insert into public.bom_jobs (job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required)
select 'REAL-GJ', o.id, 'GR', 'GT-REAL', 'งานจริง', 'FG', 'pcs', 1, 1 from public.bom_orders o where not o.is_test and o.pi_no = 'GT-REAL-PI';
insert into public.bom_job_plans (job_pk, dept, queue_rank, locked)
select j.id, 'GR', 1, true from public.bom_jobs j where not j.is_test and j.job_no = 'REAL-GJ';
select is((select count(*)::integer from public.bom_job_plans where not is_test), 1, 'a real plan row exists (test mode must not see or purge it)');

-- เวลามาตรฐาน RB (ตัวเลขสาธิต): GC1 สูตร GRC-1 (approved rev 1 ชุดละ 20 kg · draft rev 2 ชุดละ 40 kg ไม่ใช้) เวลามาตรฐาน GP-1 = 50 นาที → 2.5 นาที/kg
--   GC2 สูตรไม่มี · GC3 ไม่มีเวลามาตรฐาน · GC4 ไม่ผูกสูตร (ไม่อยู่ในคำตอบ) · GC5 สูตรแบบน้ำหนัก 12 + 8 kg (batch_kg 99 ไม่ใช้) 30 นาที → 1.5
--   GC6 เวลามาตรฐานรวม 0 นาที · GC7 สูตรไม่มีรหัสสินค้า · GC9 ข้อมูลจริง (ไม่อยู่ในคำตอบของโหมดทดสอบ)
insert into public.bom_compounds (is_test, code, name, recipe_id) values
  (true, 'GC1', 'คอมปาวด์สาธิต 1', 'GRC-1'), (true, 'GC2', 'คอมปาวด์สาธิต 2', 'GRC-NONE'), (true, 'GC3', 'คอมปาวด์สาธิต 3', 'GRC-3'),
  (true, 'GC4', 'คอมปาวด์สาธิต 4', null), (true, 'GC5', 'คอมปาวด์สาธิต 5', 'GRC-5'), (true, 'GC6', 'คอมปาวด์สาธิต 6', 'GRC-6'),
  (true, 'GC7', 'คอมปาวด์สาธิต 7', 'GRC-7');
insert into public.bom_compounds (code, name, recipe_id) values ('GC9', 'คอมปาวด์จริง', 'GRC-1');
insert into public.rf_recipes (is_test, recipe_code, revision, product_code, uom, batch_kg, stages, yield_per_kg, items, status)
select v.is_test, v.code, v.rev, v.product, 'm', v.batch,
  '[{"stage":1,"mixerTemp":80,"dumpTemp":100,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":110,"mixMin":2}]'::jsonb, 1, v.items, v.status
from (values
  (true, 'GRC-1', 1, 'GP-1', 20, '[{"materialCode":"GM-1","phr":100,"stage":1}]'::jsonb, 'approved'),
  (true, 'GRC-1', 2, 'GP-1', 40, '[{"materialCode":"GM-1","phr":100,"stage":1}]'::jsonb, 'draft'),
  (true, 'GRC-3', 1, 'GP-3', 10, '[{"materialCode":"GM-1","phr":100,"stage":1}]'::jsonb, 'approved'),
  (true, 'GRC-5', 1, 'GP-5', 99, '[{"materialCode":"GM-1","phr":12,"stage":1,"kg":12,"unit":"kg"},{"materialCode":"GM-2","phr":8,"stage":0,"kg":8,"unit":"kg"}]'::jsonb, 'draft'),
  (true, 'GRC-6', 1, 'GP-6', 10, '[{"materialCode":"GM-1","phr":100,"stage":1}]'::jsonb, 'approved'),
  (true, 'GRC-7', 1, '', 10, '[{"materialCode":"GM-1","phr":100,"stage":1}]'::jsonb, 'approved'),
  (false, 'GRC-1', 1, 'GP-1', 5, '[{"materialCode":"GM-1","phr":100,"stage":1}]'::jsonb, 'approved')
) v(is_test, code, rev, product, batch, items, status);
insert into public.rf_orders (is_test, wo_no, customer, recipe_code, recipe_revision, uom, target_qty, start_date, due_date, status, source_job_no) values
  (true, 'WO-GT-P', 'ลูกค้าสาธิต', 'GRC-1', 1, 'rod', 10, 1762300000000, 1762400000000, 'planned', 'RJ-1'),
  (true, 'WO-GT-R', 'ลูกค้าสาธิต', 'GRC-1', 1, 'rod', 10, 1762300000000, 1762400000000, 'released', 'RJ-2'),
  (true, 'WO-GT-I', 'ลูกค้าสาธิต', 'GRC-1', 1, 'rod', 10, 1762300000000, 1762400000000, 'in_progress', 'RJ-3');
select is((select string_agg(g.job_no || ':' || g.pos, ',' order by g.pos) from private.gantt_queue('RB', true) g), 'RJ-1:1,RJ-2:2',
  'RB jobs linked to a planned or released work order are pending; the one past released (in progress) has started');
select is((select string_agg(g.job_no, ',' order by g.pos) from private.gantt_queue('PK', true) g), 'KJ-1,KJ-5,KJ-7,KJ-3,KJ-2,KJ-4,KJ-6',
  'without plan rows the queue follows the default key: warehouse due, order date, order number, job creation, job number');
insert into public.rf_station_standards (is_test, product_code, effective_from, steps, created_at) values
  (true, 'GP-1', (now() at time zone 'Asia/Bangkok')::date - 30, gt_t.steps(array[10, 5, 5, 0, 10, 5, 5]), now() - interval '2 days'),
  (true, 'GP-1', (now() at time zone 'Asia/Bangkok')::date - 30, gt_t.steps(array[10, 5, 5, 0, 10, 10, 10]), now() - interval '1 day'),
  (true, 'GP-1', (now() at time zone 'Asia/Bangkok')::date + 10, gt_t.steps(array[100, 100, 100, 100, 100, 100, 100]), now()),
  (true, 'GP-5', (now() at time zone 'Asia/Bangkok')::date - 30, gt_t.steps(array[5, 5, 5, 5, 5, 5, 0]), now()),
  (true, 'GP-6', (now() at time zone 'Asia/Bangkok')::date - 30, gt_t.steps(array[0, 0, 0, 0, 0, 0, 0]), now()),
  (false, 'GP-1', (now() at time zone 'Asia/Bangkok')::date - 30, gt_t.steps(array[1, 1, 1, 1, 1, 1, 1]), now());
select set_config('test.rates', '{"rates":[{"compound":"GC1","minutesPerKg":2.5},{"compound":"GC5","minutesPerKg":1.5}],"missing":[{"compound":"GC2","reason":"no-recipe"},{"compound":"GC3","reason":"no-standard"},{"compound":"GC6","reason":"no-standard"},{"compound":"GC7","reason":"no-standard"}]}', true);

-- 3. ปฏิเสธ: ไม่มี session · นอกโหมดทดสอบ · lab-only · ตารางตรง ------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_plan() $$, 'AUTH_REQUIRED', 'reading the plan requires a session');
select throws_ok($$ select public.app_gantt_rb_rates() $$, 'AUTH_REQUIRED', 'reading the RB rates requires a session');
select throws_ok($$ select public.app_gantt_save('GR', 0, '{}'::text[], null, null, 'ไม่มีบัญชี') $$, 'AUTH_REQUIRED', 'saving requires a session');

select set_config('request.jwt.claims', '{"sub":"8f700000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_plan() $$, 'BOM_TEST_MODE_ONLY', 'a real planner cannot read the plan while BOM is test mode only');
select throws_ok($$ select public.app_gantt_rb_rates() $$, 'BOM_TEST_MODE_ONLY', 'nor the RB rates');
select throws_ok($$ select public.app_gantt_save('GR', 0, '{}'::text[], null, null, 'ใช้งานจริง') $$, 'BOM_TEST_MODE_ONLY', 'nor save');
select throws_ok('select count(*) from public.bom_job_plans', '42501', null, 'clients cannot read the plan table directly');
select throws_ok('select count(*) from public.bom_plan_queues', '42501', null, 'clients cannot read the queue table directly');
select throws_ok('select count(*) from public.bom_plan_changes', '42501', null, 'clients cannot read the history table directly');
select throws_ok($$ insert into public.bom_plan_changes (dept, job_no, order_no, field, reason) values ('GR', 'X', 'X', 'order', 'ปลอม') $$, '42501', null,
  'clients cannot write the history directly');
select throws_ok($$ update public.bom_job_plans set locked = false $$, '42501', null, 'clients cannot write the plan table directly');

select set_config('request.jwt.claims', '{"sub":"8f700000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_plan() $$, 'LAB_ONLY_ACCOUNT', 'a lab-only account cannot read the plan');
select throws_ok($$ select public.app_gantt_rb_rates() $$, 'LAB_ONLY_ACCOUNT', 'nor the RB rates');
select throws_ok($$ select public.app_gantt_save('GR', 0, '{}'::text[], null, null, 'แล็บ') $$, 'LAB_ONLY_ACCOUNT', 'nor save');

select set_config('request.jwt.claims', '{"sub":"8f700000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_plan() $$, 'BOM_TEST_MODE_ONLY', 'an admin outside test mode cannot read the plan');
select throws_ok($$ select public.app_gantt_save('GR', 0, '{}'::text[], null, null, 'นอกโหมดทดสอบ') $$, 'BOM_TEST_MODE_ONLY', 'nor save');

-- 4. ใครอ่าน / ใครแก้ (โหมดทดสอบ) ---------------------------------------------------------------------
-- 4.1 ฝ่ายขาย: ไม่ใช่ผู้อ่าน BOM แต่อ่านแผนได้เพื่อดูวันเสร็จคาดการณ์ (เฟส 4 M1 · 20270127010000) · ไม่เห็นประวัติ ไม่มีสิทธิ์แก้
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select is(public.app_gantt_plan(),
  '{"versions":{"RB":0,"GR":0,"PT":0,"BG":0,"PK":0},
    "queues":{"RB":["RJ-1","RJ-2"],"GR":["GJ-1","GJ-2","GJ-3"],"PT":["PJ-1"],"BG":[],"PK":["KJ-1","KJ-5","KJ-7","KJ-3","KJ-2","KJ-4","KJ-6"]},
    "plans":[],"changes":[],"baselines":[],"rights":{"pp":false,"depts":[],"machineDepts":[],"baseline":false},"manualDays":true}'::jsonb,
  'SA staff read the plan (queues for the estimated finish) with no history and no right to edit');
select is(public.app_gantt_rb_rates(), current_setting('test.rates')::jsonb, 'and the RB minutes per kg (no recipe, weight or price)');
select throws_ok($$ select public.app_gantt_save('GR', 0, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, 'ฝ่ายขายจัดคิว') $$, 'BOM_FORBIDDEN', 'but SA staff cannot save');

-- 4.2 พนักงาน GR: อ่านได้ แก้ไม่ได้
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select is(public.app_gantt_plan(),
  '{"versions":{"RB":0,"GR":0,"PT":0,"BG":0,"PK":0},
    "queues":{"RB":["RJ-1","RJ-2"],"GR":["GJ-1","GJ-2","GJ-3"],"PT":["PJ-1"],"BG":[],"PK":["KJ-1","KJ-5","KJ-7","KJ-3","KJ-2","KJ-4","KJ-6"]},
    "plans":[],"changes":[],"baselines":[],"rights":{"pp":false,"depts":[],"machineDepts":[],"baseline":false},"manualDays":true}'::jsonb,
  'GR staff read the empty plan with every queue at version 0, the pending queue of every department (the same one saves are checked against) and no right to edit; the real plan row is not listed');
select is(public.app_gantt_rb_rates(), current_setting('test.rates')::jsonb,
  'GR staff read the RB minutes per kg: approved revision, latest standard in effect today, weight recipes by their line weights, and the missing reasons');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(public.app_gantt_rb_rates()) k), 'missing,rates', 'the RB rates answer has only rates and missing');
select ok(not exists (select 1 from jsonb_array_elements(public.app_gantt_rb_rates() -> 'rates') e, jsonb_object_keys(e) k where k not in ('compound', 'minutesPerKg'))
          and not exists (select 1 from jsonb_array_elements(public.app_gantt_rb_rates() -> 'missing') e, jsonb_object_keys(e) k where k not in ('compound', 'reason')),
  'no batch weight, minutes, recipe item, price or rate leaves the server');
select throws_ok($$ select public.app_gantt_save('GR', 0, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, 'พนักงานจัดคิว') $$, 'BOM_FORBIDDEN', 'GR staff cannot reorder the queue');

-- 4.3 สิทธิ์ที่บอกหน้าเว็บ
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(public.app_gantt_plan() -> 'rights', '{"pp":false,"depts":["GR"],"machineDepts":["GR"],"baseline":false}'::jsonb, 'the GR assistant manager may edit the GR queue and the GR machine groups only');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select is(public.app_gantt_plan() -> 'rights', '{"pp":false,"depts":["PK"],"machineDepts":["PK"],"baseline":false}'::jsonb, 'the PK manager may edit the PK queue and the PK machine groups only');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_plan() -> 'rights', '{"pp":true,"depts":["RB","GR","PT","BG","PK"],"machineDepts":[],"baseline":true}'::jsonb, 'the planner may edit every queue and no machine group (20270126010000)');
select is(public.app_gantt_rb_rates(), current_setting('test.rates')::jsonb, 'every reader gets the same RB rates');

-- 5. ฝ่ายวางแผนบันทึก ---------------------------------------------------------------------------------
-- 5.1 คำขอที่ไม่ถูกต้อง
select throws_ok($$ select public.app_gantt_save('ST', 0, '{}'::text[], null, null, 'แผนกที่ไม่มีคิว') $$, 'GANTT_INVALID', 'a department without a queue is refused');
select throws_ok($$ select public.app_gantt_save(null, 0, '{}'::text[], null, null, 'ไม่มีแผนก') $$, 'GANTT_INVALID', 'a missing department is refused');
select throws_ok($$ select public.app_gantt_save('gr', 0, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, 'ตัวพิมพ์เล็ก') $$, 'GANTT_INVALID', 'the department code is exact');
select throws_ok($$ select public.app_gantt_save('GR', 0, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, '') $$, 'GANTT_REASON_REQUIRED', 'an empty reason is refused');
select throws_ok($$ select public.app_gantt_save('GR', 0, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, null) $$, 'GANTT_REASON_REQUIRED', 'a missing reason is refused');
select throws_ok($$ select public.app_gantt_save('GR', 0, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, '  ab  ') $$, 'GANTT_REASON_REQUIRED',
  'a reason shorter than three characters after trimming is refused');
select throws_ok($$ select public.app_gantt_save('GR', 0, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, repeat('ก', 501)) $$, 'GANTT_REASON_REQUIRED',
  'a reason over 500 characters is refused');
select throws_ok($$ select public.app_gantt_save('GR', 1, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, 'รุ่นผิด') $$, 'GANTT_STALE', 'a version the server does not hold is stale');
select throws_ok($$ select public.app_gantt_save('GR', null, array['GJ-1', 'GJ-2', 'GJ-3'], null, null, 'ไม่มีรุ่น') $$, 'GANTT_STALE', 'a missing version is stale');
-- ชุดงานรอคิวของ GR = GJ-1 GJ-2 GJ-3 พอดี
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-3']) $$, 'GANTT_STALE', 'a missing pending job makes the order stale');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-3', 'GJ-4']) $$, 'GANTT_STALE', 'a job in progress is not accepted in the order');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-3', 'GJ-7']) $$, 'GANTT_STALE', 'a job with reported pieces is not accepted in the order');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-3', 'GJ-8']) $$, 'GANTT_STALE', 'a job linked to a work order that is no longer planned is not accepted');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-3', 'GJ-5']) $$, 'GANTT_STALE', 'a job on hold is not in the queue');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-3', 'GJ-6']) $$, 'GANTT_STALE', 'a job of a draft order is not in the queue');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-3', 'PJ-1']) $$, 'GANTT_STALE', 'a job of another department is not in the queue');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-3', 'REAL-GJ']) $$, 'GANTT_STALE', 'a real job is not in the test queue');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', 'GJ-2', 'GJ-3']) $$, 'GANTT_STALE', 'a job given twice is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-2', null, 'GJ-3']) $$, 'GANTT_STALE', 'a null entry is refused');
select throws_ok($$ select gt_t.save('GR', '{}'::text[]) $$, 'GANTT_STALE', 'an empty order is refused while jobs are pending');
select throws_ok($$ select gt_t.save('GR', null) $$, 'GANTT_STALE', 'a missing order is refused while jobs are pending');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2']) $$, 'GANTT_INVALID', 'the job the user moved or changed must be named');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], '  ') $$, 'GANTT_INVALID', 'a blank job is not a job');

-- 5.2 จัดคิวครั้งแรก: ย้ายได้เฉพาะงานที่ระบุ · ทุกงานได้ลำดับ 1..n · รุ่น 1 · ประวัติแถวเดียว (ตำแหน่งในบรรดางานที่ยังไม่เริ่ม เดิม → ใหม่)
--   คิวตอนนี้ (คีย์ตั้งต้น) = GJ-1 GJ-2 GJ-3
select is(gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-3'), '{"version":1}'::jsonb, 'the planner moves GJ-3 to the front of the GR queue and gets version 1');
select is(gt_t.ranks(array['GJ-3', 'GJ-1', 'GJ-2']), 'GJ-3=1,GJ-1=2,GJ-2=3', 'every pending job is ranked in the order sent');
select is(gt_t.queue('GR'), 'GJ-3,GJ-1,GJ-2', 'the queue readers get follows the saved order');
select is(public.app_gantt_plan() -> 'versions', '{"RB":0,"GR":1,"PT":0,"BG":0,"PK":0}'::jsonb, 'only the GR version moved');
select is(jsonb_array_length(gt_t.changes()), 1, 'one order history row per save: the named job only');
select is((select (c ->> 'jobId') || ':' || (c ->> 'field') || ':' || coalesce(c ->> 'from', 'null') || '>' || (c ->> 'to') from jsonb_array_elements(gt_t.changes()) c),
  'GJ-3:order:3>1', 'the row keeps the old and the new position among the jobs not yet started');
select ok((select bool_and(c ->> 'by' = current_setting('test.n_sbx_pp_staff') and c ->> 'reason' = 'จัดคิวตามวันส่งลูกค้า'
                           and c ->> 'dept' = 'GR' and c ->> 'orderId' = 'GT-PI-2'
                           and (c ->> 'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$')
           from jsonb_array_elements(gt_t.changes()) c),
  'the row names the person, the reason, the department, the order of the job and an ISO time');
select is(gt_t.plan('GJ-1'), '{"jobId":"GJ-1","dept":"GR","rank":2,"startNotBefore":null,"urgent":false,"locked":false,"machineGroupId":null,"manualDays":null}'::jsonb, 'a plan row has the agreed shape');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-3') $$, 'GANTT_NO_CHANGE', 'saving the same order changes nothing and is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1') $$, 'GANTT_NO_CHANGE', 'naming another job of the same order changes nothing either');
-- งานอื่นนอกจากงานที่ระบุถูกย้าย = ไม่ถูกต้อง ไม่มีอะไรถูกเขียน
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-3', 'GJ-2'], 'GJ-2') $$, 'GANTT_INVALID', 'only the named job may move: reordering GJ-1 and GJ-3 while naming GJ-2 is refused');
select is(gt_t.ranks(array['GJ-3', 'GJ-1', 'GJ-2']), 'GJ-3=1,GJ-1=2,GJ-2=3', 'and nothing was written');
select throws_ok($$ select public.app_gantt_save('GR', 0, array['GJ-1', 'GJ-2', 'GJ-3'], 'GJ-1', null, 'รุ่นเก่า') $$, 'GANTT_STALE', 'the old version is now stale');
select is(gt_t.ver('GR'), 1::bigint, 'the refused saves did not move the version');

-- 5.3 ฝ่ายวางแผนล็อก GJ-2 (ท้ายคิว) และตั้งวันเริ่มไม่ก่อน
select is(gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-2', jsonb_build_object('locked', true, 'startNotBefore', gt_t.day(3)), 'ลูกค้าเลื่อนรับของ'),
  '{"version":2}'::jsonb, 'the planner locks a job and sets its start-not-before date');
select is(gt_t.plan('GJ-2'), jsonb_build_object('jobId', 'GJ-2', 'dept', 'GR', 'rank', 3, 'startNotBefore', gt_t.day(3), 'urgent', false, 'locked', true, 'machineGroupId', null, 'manualDays', null),
  'the job is locked with its date and keeps its rank');
select is((select string_agg((c ->> 'field') || ':' || coalesce(c ->> 'from', 'null') || '>' || coalesce(c ->> 'to', 'null'), ',' order by c ->> 'field')
           from jsonb_array_elements(gt_t.changes()) c where c ->> 'reason' = 'ลูกค้าเลื่อนรับของ'),
  'locked:false>true,start_not_before:null>' || gt_t.day(3), 'one history row per patched field, nothing for the unchanged position');
-- ค่าใน patch ที่ไม่ถูกต้อง
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"rank":1}'::jsonb) $$, 'GANTT_INVALID', 'an unknown patch key is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"startNotBefore":"2026-13-01"}'::jsonb) $$, 'GANTT_INVALID', 'a month 13 is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"startNotBefore":"2027-02-30"}'::jsonb) $$, 'GANTT_INVALID', 'a day that does not exist is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"startNotBefore":"tomorrow"}'::jsonb) $$, 'GANTT_INVALID', 'a date must be YYYY-MM-DD');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"startNotBefore":20270101}'::jsonb) $$, 'GANTT_INVALID', 'a date must be a string');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', jsonb_build_object('startNotBefore', gt_t.day(800))) $$, 'GANTT_INVALID',
  'a date more than two years ahead is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', jsonb_build_object('startNotBefore', gt_t.day(-400))) $$, 'GANTT_INVALID',
  'a date more than a year back is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"urgent":"yes"}'::jsonb) $$, 'GANTT_INVALID', 'urgent must be true or false');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"locked":1}'::jsonb) $$, 'GANTT_INVALID', 'locked must be true or false');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '[]'::jsonb) $$, 'GANTT_INVALID', 'the patch must be an object');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], null, '{"urgent":true}'::jsonb) $$, 'GANTT_INVALID', 'a patch needs a job');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'NOPE', '{"urgent":true}'::jsonb) $$, 'GANTT_INVALID', 'an unknown job is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'PJ-1', '{"urgent":true}'::jsonb) $$, 'GANTT_INVALID', 'a job of another department is refused');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-4', '{"urgent":true}'::jsonb) $$, 'GANTT_STARTED', 'a started job cannot be patched');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-8', '{"urgent":true}'::jsonb) $$, 'GANTT_STARTED', 'a job past its work order release cannot be patched');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-5', '{"urgent":true}'::jsonb) $$, 'GANTT_STARTED', 'a job on hold cannot be patched');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-6', '{"urgent":true}'::jsonb) $$, 'GANTT_STARTED', 'a job outside the queue (draft order) cannot be patched');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-4') $$, 'GANTT_STARTED', 'a started job cannot be the moved job');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{}'::jsonb) $$, 'GANTT_NO_CHANGE', 'an empty patch changes nothing');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-2', '{"locked":true}'::jsonb) $$, 'GANTT_NO_CHANGE', 'repeating the current value changes nothing');
select is(gt_t.ver('GR'), 2::bigint, 'none of the refused patches moved the version');

-- 6. หัวหน้าแผนก GR (คิว GJ-3 GJ-1 GJ-2 · GJ-2 ล็อกไว้) ---------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"urgent":true}'::jsonb) $$, 'BOM_FORBIDDEN', 'a head cannot set urgent');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', '{"locked":true}'::jsonb) $$, 'BOM_FORBIDDEN', 'a head cannot lock a job');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-2', '{"locked":false}'::jsonb) $$, 'BOM_FORBIDDEN', 'a head cannot unlock a job');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-2', 'GJ-1'], 'GJ-2') $$, 'GANTT_LOCKED', 'a head cannot move a locked job');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-2', 'GJ-1'], 'GJ-1') $$, 'GANTT_LOCKED', 'nor shift it by moving another job across it');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-2', jsonb_build_object('startNotBefore', gt_t.day(5))) $$, 'GANTT_LOCKED',
  'a head cannot change the start-not-before date of a locked job');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-2', '{"startNotBefore":null}'::jsonb) $$, 'GANTT_LOCKED', 'nor clear it');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-2', jsonb_build_object('startNotBefore', gt_t.day(3))) $$, 'GANTT_NO_CHANGE',
  'sending the date a locked job already has is no change, not a lock error');
select throws_ok($$ select public.app_gantt_save('PT', 0, array['PJ-1'], 'PJ-1', null, 'หัวหน้า GR จัดคิว PT') $$, 'BOM_FORBIDDEN', 'a head cannot edit another department');
-- GJ-1 ขึ้นหน้า (ไม่ข้ามงานที่ล็อก): GJ-3 ถูกเลื่อนเลข 1 → 2 ตาม แต่ไม่มีแถวประวัติของ GJ-3
select is(gt_t.save('GR', array['GJ-1', 'GJ-3', 'GJ-2'], 'GJ-1', null, 'งานสั้นทำก่อน'), '{"version":3}'::jsonb,
  'the head moves GJ-1 to the front; the locked GJ-2 keeps its place');
select is(gt_t.ranks(array['GJ-1', 'GJ-3', 'GJ-2']), 'GJ-1=1,GJ-3=2,GJ-2=3', 'the ranks follow the head''s order, GJ-3 renumbered too');
select is((select string_agg((c ->> 'jobId') || ':' || (c ->> 'from') || '>' || (c ->> 'to') || ':' || (c ->> 'by'), ',')
           from jsonb_array_elements(gt_t.changes()) c where c ->> 'reason' = 'งานสั้นทำก่อน'),
  'GJ-1:2>1:' || current_setting('test.n_sbx_gr_amgr'), 'only the moved job gets a history row (by the head); the renumbered GJ-3 writes none');
select is(jsonb_array_length(gt_t.changes()), 4, 'the history grew by one row');
select is(gt_t.save('GR', array['GJ-1', 'GJ-3', 'GJ-2'], 'GJ-1', jsonb_build_object('startNotBefore', gt_t.day(1)), 'รอแม่พิมพ์'), '{"version":4}'::jsonb,
  'the head sets the start-not-before date of an unlocked job');
select is(gt_t.plan('GJ-1') ->> 'startNotBefore', gt_t.day(1), 'the date is stored');
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-3', 'GJ-2'], 'GJ-1', jsonb_build_object('startNotBefore', gt_t.day(1)), 'รอแม่พิมพ์') $$, 'GANTT_NO_CHANGE',
  'the same date again changes nothing');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select throws_ok($$ select gt_t.save('GR', array['GJ-1', 'GJ-3', 'GJ-2'], 'GJ-1', null, 'หัวหน้า PK จัดคิว GR') $$, 'BOM_FORBIDDEN', 'the PK manager cannot edit the GR queue');
select throws_ok($$ select gt_t.save('PK', array['KJ-1', 'KJ-5', 'KJ-7', 'KJ-3', 'KJ-2', 'KJ-4', 'KJ-6'], null, null, 'ไม่ระบุงาน') $$, 'GANTT_INVALID',
  'the PK manager must name the job they move');

-- 7. ฝ่ายวางแผนแก้ทุกแผนก ย้ายงานที่ล็อก ตั้งด่วน ------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($$ select gt_t.save('PT', array['PJ-1'], 'PJ-1', null, 'เลื่อนเลขอย่างเดียว') $$, 'GANTT_NO_CHANGE',
  'giving a never ranked job its own position is only a renumbering, not a change');
select is(gt_t.save('PT', array['PJ-1'], 'PJ-1', '{"urgent":true}'::jsonb, 'ตั้งคิว PT'), '{"version":1}'::jsonb, 'the planner edits another department');
select is(public.app_gantt_plan() -> 'versions', '{"RB":0,"GR":4,"PT":1,"BG":0,"PK":0}'::jsonb, 'each department keeps its own version');
select is(gt_t.save('GR', array['GJ-2', 'GJ-1', 'GJ-3'], 'GJ-2', '{"startNotBefore":null}'::jsonb, 'ลูกค้าเร่ง'), '{"version":5}'::jsonb,
  'the planner moves the locked job and clears its date');
select is(gt_t.ranks(array['GJ-2', 'GJ-1', 'GJ-3']), 'GJ-2=1,GJ-1=2,GJ-3=3', 'the locked job moved');
select is(gt_t.plan('GJ-2') -> 'locked', 'true'::jsonb, 'and stays locked');
select is((select string_agg((c ->> 'jobId') || ':' || (c ->> 'field') || ':' || coalesce(c ->> 'from', 'null') || '>' || coalesce(c ->> 'to', 'null'), ','
                             order by c ->> 'jobId', c ->> 'field')
           from jsonb_array_elements(gt_t.changes()) c where c ->> 'reason' = 'ลูกค้าเร่ง'),
  'GJ-2:order:3>1,GJ-2:start_not_before:' || gt_t.day(3) || '>null', 'the history has the move and the cleared date of GJ-2 only (GJ-1 and GJ-3 shifting is silent)');
-- งานด่วนต้องอยู่หน้างานไม่ด่วนเสมอ (หลังแก้)
select throws_ok($$ select gt_t.save('GR', array['GJ-2', 'GJ-1', 'GJ-3'], 'GJ-3', '{"urgent":true}'::jsonb, 'ลูกค้ารายใหญ่') $$, 'GANTT_INVALID',
  'a job marked urgent must move in front of every non-urgent job in the same save');
select is(gt_t.save('GR', array['GJ-3', 'GJ-2', 'GJ-1'], 'GJ-3', '{"urgent":true}'::jsonb, 'ลูกค้ารายใหญ่'), '{"version":6}'::jsonb,
  'the planner marks a job urgent and moves it to the front');
select is(gt_t.plan('GJ-3') -> 'urgent', 'true'::jsonb, 'the job is urgent');
select is((select string_agg((c ->> 'field') || ':' || (c ->> 'from') || '>' || (c ->> 'to'), ',' order by c ->> 'field')
           from jsonb_array_elements(gt_t.changes()) c where c ->> 'reason' = 'ลูกค้ารายใหญ่'),
  'order:3>1,urgent:false>true', 'the save writes the move and the urgent flag of that job');
select throws_ok($$ select gt_t.save('GR', array['GJ-2', 'GJ-3', 'GJ-1'], 'GJ-2', null, 'ข้ามงานด่วน') $$, 'GANTT_INVALID',
  'a non-urgent job cannot go in front of an urgent one');
-- ย้ายงานข้ามงานที่ล็อก: หัวหน้าแผนกไม่ได้ ฝ่ายวางแผนได้
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', null, 'ข้ามงานที่ล็อก') $$, 'GANTT_LOCKED',
  'a head cannot move GJ-1 in front of the locked GJ-2');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-1', null, 'ข้ามงานที่ล็อก'), '{"version":7}'::jsonb, 'the planner may move a job across a locked one');
select is((select string_agg((c ->> 'jobId') || ':' || (c ->> 'from') || '>' || (c ->> 'to'), ',') from jsonb_array_elements(gt_t.changes()) c where c ->> 'reason' = 'ข้ามงานที่ล็อก'),
  'GJ-1:3>2', 'positions in the history count jobs not yet started');

-- 8. งานพักออกจากคิว · งานที่เริ่มแล้วออกจากคิว (คิวตอนนี้ GJ-3 ด่วน · GJ-1 · GJ-2 ล็อก) -------------------------
reset role;
update public.bom_jobs set status = 'hold' where is_test and job_no = 'GJ-1';
set local role authenticated;
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-1', 'GJ-2'], 'GJ-3') $$, 'GANTT_STALE', 'a job put on hold leaves the pending set');
select is(gt_t.queue('GR'), 'GJ-3,GJ-2', 'readers get the queue without the held job');
-- เลื่อนเลขอย่างเดียว (GJ-2 3 → 2) ไม่นับว่าเปลี่ยน
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-2'], 'GJ-3', null, 'GJ-1 พักรอวัตถุดิบ') $$, 'GANTT_NO_CHANGE',
  'saving the queue without the held job is only a renumbering, not a change');
select is(gt_t.ranks(array['GJ-3', 'GJ-2', 'GJ-1']), 'GJ-3=1,GJ-2=3,GJ-1=2', 'the held job keeps its old plan row untouched');
select is(gt_t.plan('GJ-1') ->> 'startNotBefore', gt_t.day(1), 'including its date');
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-2'], 'GJ-1', '{"urgent":true}'::jsonb) $$, 'GANTT_STARTED', 'a held job cannot be patched');

reset role;
update public.bom_jobs set status = 'in_progress' where is_test and job_no = 'GJ-3';
set local role authenticated;
select throws_ok($$ select gt_t.save('GR', array['GJ-3', 'GJ-2'], 'GJ-2') $$, 'GANTT_STALE', 'a job that started leaves the pending set');
select throws_ok($$ select gt_t.save('GR', array['GJ-2'], 'GJ-3', '{"urgent":false}'::jsonb) $$, 'GANTT_STARTED', 'a started job cannot be patched');
select is(gt_t.save('GR', array['GJ-2'], 'GJ-2', jsonb_build_object('startNotBefore', gt_t.day(2)), 'GJ-3 เริ่มแล้ว'), '{"version":8}'::jsonb,
  'the remaining job gets a date; it stays first, so no order row');
select is(gt_t.plan('GJ-3'), '{"jobId":"GJ-3","dept":"GR","rank":1,"startNotBefore":null,"urgent":true,"locked":false,"machineGroupId":null,"manualDays":null}'::jsonb,
  'the started job keeps its plan row as it was');

-- 9. ประวัติ: ทุกคนที่อ่านแผนอ่านได้ ใหม่สุดก่อน ----------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select is(jsonb_array_length(gt_t.changes()), 12, 'GR staff read the whole history (1 + 2 + 1 + 1 + 1 PT + 2 + 2 + 1 + 0 + 1 rows)');
select is((gt_t.changes() -> 0 ->> 'jobId') || ':' || (gt_t.changes() -> 0 ->> 'field') || ':' || coalesce(gt_t.changes() -> 0 ->> 'from', 'null') || '>' || (gt_t.changes() -> 0 ->> 'to'),
  'GJ-2:start_not_before:null>' || gt_t.day(2), 'the newest change comes first');
select is((gt_t.changes() -> 11 ->> 'jobId') || ':' || (gt_t.changes() -> 11 ->> 'from') || '>' || (gt_t.changes() -> 11 ->> 'to'),
  'GJ-3:3>1', 'the first change comes last');
select is((select count(*)::integer from jsonb_array_elements(gt_t.changes()) c where c ->> 'dept' = 'PT'), 1, 'the history covers every department');
select is((select count(*)::integer from jsonb_array_elements(gt_t.changes()) c where c ->> 'field' = 'order'), 5,
  'one order row per save that moved its named job, never more than one per save (GJ-3, GJ-1, GJ-2, GJ-3, GJ-1)');
select is(jsonb_array_length(public.app_gantt_plan() -> 'plans'), 4, 'the plan lists the four test jobs that have a plan row (GJ-1 GJ-2 GJ-3 PJ-1)');
select is(public.app_gantt_plan() -> 'versions', '{"RB":0,"GR":8,"PT":1,"BG":0,"PK":0}'::jsonb, 'GR moved once per accepted save');

-- 10. ลบงานแล้ว: แถวแผนหาย ประวัติยังอยู่ (job_pk เป็น null) -------------------------------------------------------
reset role;
delete from public.bom_jobs where is_test and job_no = 'GJ-2';
select is((select count(*)::integer from public.bom_job_plans where is_test), 3, 'the plan row of the deleted job went with it (GJ-1 GJ-3 PJ-1 remain)');
select is((select count(*)::integer from public.bom_plan_changes c where c.is_test and c.job_no = 'GJ-2' and c.job_pk is null), 5,
  'the history of the deleted job stays (lock + date, move + cleared date, new date), without the job link');
select is((select count(*)::integer from public.bom_plan_changes c where c.is_test and c.job_no <> 'GJ-2' and c.job_pk is null), 0, 'other history keeps its job link');
select is((select count(*)::integer from public.bom_job_plans where not is_test), 1, 'the real plan row is untouched');
select is((select count(*)::integer from public.bom_plan_changes where not is_test) + (select count(*)::integer from public.bom_plan_queues where not is_test), 0,
  'nothing was written to the real queues');
set local role authenticated;
select is(jsonb_array_length(gt_t.changes()), 12, 'readers still see the history of the deleted job');

-- 10b. รายงานพักงานอย่างเดียวไม่นับว่าเริ่ม (คำตัดสิน 2026-12-01) · รายงานอื่นนับ -----------------------------------------
reset role;
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status, qty_done, reports)
select true, v.job_no, o.id, 'BG', v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, 'queued', 0, v.reports::jsonb
from (values
  ('BJ-HOLD', 'GT-I7', '[{"at":1762300000000,"kind":"hold","good":0,"reject":0,"note":"รอวัตถุดิบ"}]'),
  ('BJ-REPORT', 'GT-I8', '[{"at":1762300000000,"good":0,"reject":0,"note":"เริ่มตั้งเครื่อง"}]'),
  ('BJ-BOTH', 'GT-I9', '[{"at":1762300000000,"kind":"hold","note":"พัก"},{"at":1762300100000,"good":0,"note":"ทำต่อ"}]')
) v(job_no, item, reports)
join public.bom_orders o on o.is_test and o.pi_no = 'GT-PI-1';
select is((select string_agg(job_no, ',' order by job_no) from private.gantt_pending('BG', true)), 'BJ-HOLD',
  'a queued job whose only report is a hold is pending; a normal report (with or without a hold) means started');
set local role authenticated;
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select throws_ok($q$ select gt_t.save('BG', array['BJ-HOLD', 'BJ-REPORT'], 'BJ-HOLD') $q$, 'GANTT_STALE', 'a job with a normal report is not in the pending set');
select throws_ok($q$ select gt_t.save('BG', array['BJ-HOLD', 'BJ-BOTH'], 'BJ-HOLD') $q$, 'GANTT_STALE', 'a hold followed by a normal report is started');
select is(gt_t.save('BG', array['BJ-HOLD'], 'BJ-HOLD', jsonb_build_object('startNotBefore', gt_t.day(2)), 'BJ-HOLD กลับมารอคิว'), '{"version":1}'::jsonb,
  'a job held before any work is accepted in p_order');

-- 12. คิวที่ใช้จริง (private.gantt_queue) และกติกาของหัวหน้าแผนกกับงานที่ล็อก (PK) ------------------------------------
-- แผน: KJ-4 / KJ-2 ลำดับ 1 ทั้งคู่ (เท่ากัน = คีย์ตั้งต้น: KJ-2 ก่อน) · KJ-7 ลำดับ 3 · KJ-5 ด่วนไม่มีลำดับ · KJ-3 ด่วนลำดับ 7 · KJ-1 KJ-6 ไม่มีแถวแผน
--   ด่วน: KJ-5 (คีย์ 2) มาก่อน KJ-3 (คีย์ 4) · ไม่ด่วน: KJ-1 (คีย์ 1) ก่อน KJ-2 · KJ-6 (คีย์ 7) ต่อท้ายหลังงานที่มีลำดับทุกงาน · KJ-7 ตามลำดับ 3 แม้คีย์ 3
reset role;
insert into public.bom_job_plans (is_test, job_pk, dept, queue_rank, urgent)
select true, j.id, 'PK', v.rank, v.urgent
from (values ('KJ-4', 1, false), ('KJ-2', 1, false), ('KJ-7', 3, false), ('KJ-5', null::integer, true), ('KJ-3', 7, true)) v(job_no, rank, urgent)
join public.bom_jobs j on j.is_test and j.job_no = v.job_no;
select is((select string_agg(g.job_no || ':' || g.pos, ',' order by g.pos) from private.gantt_queue('PK', true) g),
  'KJ-5:1,KJ-3:2,KJ-1:3,KJ-2:4,KJ-4:5,KJ-7:6,KJ-6:7',
  'urgent jobs first; in each group ranked jobs (rank, then default key) merge with unranked jobs by the default key; an equal rank falls back to the default key');
set local role authenticated;
select is(gt_t.queue('PK'), 'KJ-5,KJ-3,KJ-1,KJ-2,KJ-4,KJ-7,KJ-6', 'app_gantt_plan gives readers the same queue');
select is(gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-1', 'KJ-2', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-4', '{"locked":true}'::jsonb, 'ลูกค้ายืนยันวันรับ'), '{"version":1}'::jsonb,
  'the planner locks KJ-4 in fifth place');
select throws_ok($$ select gt_t.save('PK', array['KJ-1', 'KJ-5', 'KJ-3', 'KJ-2', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-1', null, 'ขึ้นหน้างานด่วน') $$, 'GANTT_INVALID',
  'a non-urgent job cannot go in front of the urgent jobs');
select throws_ok($$ select gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-1', 'KJ-2', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-6', '{"urgent":true}'::jsonb, 'ด่วนแต่ไม่ย้าย') $$, 'GANTT_INVALID',
  'an urgent job left behind non-urgent jobs is refused');
select throws_ok($$ select gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-2', 'KJ-1', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-6', null, 'ย้ายงานอื่น') $$, 'GANTT_INVALID',
  'moving KJ-1 and KJ-2 while naming KJ-6 is refused');
select is(gt_t.ver('PK') || ':' || gt_t.queue('PK'), '1:KJ-5,KJ-3,KJ-1,KJ-2,KJ-4,KJ-7,KJ-6', 'the refused saves wrote nothing');
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select throws_ok($$ select gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-1', 'KJ-2', 'KJ-7', 'KJ-4', 'KJ-6'], 'KJ-7', null, 'ข้ามงานที่ล็อก') $$, 'GANTT_LOCKED',
  'the PK head cannot move KJ-7 in front of the locked KJ-4');
select throws_ok($$ select gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-1', 'KJ-2', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-4', '{"startNotBefore":null}'::jsonb, 'ไม่มีวันเดิม') $$, 'GANTT_NO_CHANGE',
  'an unchanged (empty) date on the locked job is no change');
select is(gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-2', 'KJ-1', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-1', null, 'สลับงานหน้าคิว'), '{"version":2}'::jsonb,
  'the PK head swaps two jobs in front of the locked one');
-- งานใหม่ที่ยังไม่มีลำดับ (KJ-8 ของ GT-PI-5 · คีย์มากกว่าทุกงาน) ต่อท้าย · หัวหน้าแผนกย้ายมันข้ามงานที่ล็อกไม่ได้ ฝ่ายวางแผนได้
reset role;
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required)
select true, 'KJ-8', o.id, 'PK', 'GT-I3', 'งานสาธิต', 'FG', 'pcs', 10, 10 from public.bom_orders o where o.is_test and o.pi_no = 'GT-PI-5';
set local role authenticated;
select is(gt_t.queue('PK'), 'KJ-5,KJ-3,KJ-2,KJ-1,KJ-4,KJ-7,KJ-6,KJ-8', 'a new job without a rank merges in by its default key');
select throws_ok($$ select gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-8', 'KJ-2', 'KJ-1', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-8', null, 'งานใหม่ลูกค้าเร่ง') $$, 'GANTT_LOCKED',
  'the PK head cannot move a new unranked job in front of the locked job either');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(gt_t.save('PK', array['KJ-5', 'KJ-3', 'KJ-8', 'KJ-2', 'KJ-1', 'KJ-4', 'KJ-7', 'KJ-6'], 'KJ-8', null, 'งานใหม่ลูกค้าเร่ง'), '{"version":3}'::jsonb,
  'the planner may');
select is(gt_t.queue('PK'), 'KJ-5,KJ-3,KJ-8,KJ-2,KJ-1,KJ-4,KJ-7,KJ-6', 'the queue is the saved order');
select is((select string_agg((e.c ->> 'jobId') || ':' || (e.c ->> 'field') || ':' || (e.c ->> 'from') || '>' || (e.c ->> 'to'), ',' order by e.ord desc)
           from jsonb_array_elements(gt_t.changes()) with ordinality as e(c, ord) where e.c ->> 'dept' = 'PK'),
  'KJ-4:locked:false>true,KJ-1:order:3>4,KJ-8:order:8>3', 'history positions are positions among the jobs not yet started, before and after the save');
-- RB: งานที่ผูก WO ที่ยังไม่เริ่มจัดลำดับได้ (ฐานข้อมูลรู้สถานะ WO หน้าเว็บไม่ต้องโหลด) · งานที่ WO เริ่มแล้ว = เริ่มแล้ว
select throws_ok($$ select gt_t.save('RB', array['RJ-1', 'RJ-2'], 'RJ-3', '{"urgent":true}'::jsonb, 'WO เริ่มแล้ว') $$, 'GANTT_STARTED',
  'an RB job whose work order is in progress has started');
select is(gt_t.save('RB', array['RJ-2', 'RJ-1'], 'RJ-2', null, 'สูตรนี้ผสมก่อน'), '{"version":1}'::jsonb, 'the planner reorders RB jobs linked to planned / released work orders');
select is(gt_t.queue('RB'), 'RJ-2,RJ-1', 'and every reader gets that RB queue');

-- 11. ล้างข้อมูลทดสอบ: ตารางแผนของโหมดทดสอบว่าง ข้อมูลจริงอยู่ครบ ----------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select lives_ok($$ select public.app_sandbox_purge_bom() $$, 'the admin purges the BOM test data');
reset role;
select is((select count(*)::integer from public.bom_job_plans where is_test) + (select count(*)::integer from public.bom_plan_queues where is_test)
          + (select count(*)::integer from public.bom_plan_changes where is_test), 0, 'no test plan row is left after the purge');
select is((select count(*)::integer from public.bom_job_plans where not is_test), 1, 'the real plan row survives the purge');

select * from finish();
rollback;
