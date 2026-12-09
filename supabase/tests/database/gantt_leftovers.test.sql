-- แผนผลิต (Gantt) งานค้าง A–E (20270220010000_gantt_leftovers.sql)
--   A วันพักยางต่อชิ้น: หัวหน้า QA · หัวหน้า RB · แผนก PP · ผู้จัดการโรงงาน · ผู้ช่วยผู้จัดการโรงงาน · admin แก้ได้ (เหตุผล + ประวัติ · ไม่ได้ตั้ง = 4)
--   B วันคงที่ / วันสำรอง: แผนก PP · ผู้จัดการโรงงาน · admin แก้ได้ (เหตุผล + ประวัติ)
--   C app_gantt_actuals: ล็อตยางเส้นยาวที่ SR รับ (ผลวัด · คำตัดสินของหัวหน้า QA) + ล็อตแรกของ RubberFlow ต่องาน RB
--   E app_gantt_forecast_inputs: ข้อมูลเข้าเครื่องคำนวณของฝ่ายขาย ไม่มีชื่อคอมปาวด์ kg สูตร ราคา ชื่อพนักงาน ล็อต · rbMinutes คำนวณที่ฐานข้อมูล
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง / สิทธิ์ตาราง / lab-only / โหมดทดสอบ / anon · ทุกบทบาทในรายชื่อของเจ้าของ · รูปของคำขอ · ประวัติ
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated นอก throws_ok จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ -----------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c
           where c.oid in ('public.bom_item_rest_days'::regclass, 'public.bom_gantt_settings'::regclass, 'public.bom_gantt_setting_changes'::regclass)),
  'the three new tables have RLS enabled');
select ok(not exists (select 1 from unnest(array['public.bom_item_rest_days', 'public.bom_gantt_settings', 'public.bom_gantt_setting_changes']) t(tbl),
                      unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv)
                      where has_table_privilege(r.role, t.tbl, p.priv)),
  'anon and authenticated have no direct privilege on the new tables');
select ok(not has_sequence_privilege('anon', 'public.bom_gantt_setting_changes_id_seq', 'usage')
          and not has_sequence_privilege('authenticated', 'public.bom_gantt_setting_changes_id_seq', 'usage'),
  'nor on the history id sequence');
select is((select count(*)::integer from pg_policy p
           where p.polrelid in ('public.bom_item_rest_days'::regclass, 'public.bom_gantt_settings'::regclass, 'public.bom_gantt_setting_changes'::regclass)
             and p.polname like '%\_no\_direct\_access'), 3,
  'each table has the deny-all policy');
select is((select count(*)::integer from pg_policy p
           where p.polrelid in ('public.bom_item_rest_days'::regclass, 'public.bom_gantt_settings'::regclass, 'public.bom_gantt_setting_changes'::regclass)
             and p.polname = 'lab_only_no_access' and not p.polpermissive), 3,
  'and the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g
           where not g.tgisinternal and g.tgname like '%\_sandbox\_scope'
             and g.tgrelid in ('public.bom_item_rest_days'::regclass, 'public.bom_gantt_settings'::regclass, 'public.bom_gantt_setting_changes'::regclass)), 3,
  'test data is separated from real data by trigger on every new table');
select ok(array['bom_item_rest_days', 'bom_gantt_settings', 'bom_gantt_setting_changes', 'bom_plan_baselines', 'bom_plan_alerts', 'bom_plan_alert_states',
                'bom_group_overtime', 'bom_job_plans', 'bom_plan_changes', 'ncr_edit_history'] <@ private.sandbox_unguarded_tables(),
  'the new tables are in the sandbox-aware list and the earlier tables stay');
select ok(position('''bom_gantt_setting_changes'', ''bom_gantt_settings'', ''bom_item_rest_days'', ''bom_plan_alerts'''
                   in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
          and position('''bom_item_rest_days''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
            < position('''bom_items''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
          and position('''bom_plan_baselines''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0,
  'the BOM purge deletes the new tables before the items and keeps the earlier plan tables');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('public.app_gantt_settings()'::regprocedure, 'public.app_gantt_settings_save(jsonb,jsonb,text)'::regprocedure,
                           'public.app_gantt_rest_days_save(text,integer,text)'::regprocedure, 'public.app_gantt_actuals()'::regprocedure,
                           'public.app_gantt_forecast_inputs()'::regprocedure,
                           'private.gantt_settings_writer(public.employees)'::regprocedure, 'private.gantt_rest_days_writer(public.employees)'::regprocedure,
                           'private.gantt_settings_now(boolean)'::regprocedure, 'private.gantt_settings_json(public.employees,boolean)'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 9,
  'the new RPCs and helpers are security definer with an empty search_path');
select ok((select p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'private.gantt_days_object(jsonb,text[])'::regprocedure),
  'the pure validator has an empty search_path too');
select ok(not exists (
    select 1 from unnest(array['public.app_gantt_settings()', 'public.app_gantt_settings_save(jsonb,jsonb,text)', 'public.app_gantt_rest_days_save(text,integer,text)',
                               'public.app_gantt_actuals()', 'public.app_gantt_forecast_inputs()']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'the five RPCs are for authenticated only (anon cannot call them)');
select ok(not exists (
    select 1 from unnest(array['private.gantt_settings_writer(public.employees)', 'private.gantt_rest_days_writer(public.employees)',
                               'private.gantt_days_object(jsonb,text[])', 'private.gantt_settings_now(boolean)',
                               'private.gantt_settings_json(public.employees,boolean)']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or has_function_privilege('authenticated', f.sig, 'execute')),
  'clients cannot call the private helpers');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only (bom_real_open unchanged)');

-- 2. บัญชี ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f760000-0000-0000-0000-000000000001', 'gl-admin@test.local', '{}'),
  ('8f760000-0000-0000-0000-000000000003', 'mnplab001-gl@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f760000-0000-0000-0000-000000000101', 'GL-ADMIN', 'Gl', 'Admin', 'gl-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f760000-0000-0000-0000-000000000001'),
  ('8f760000-0000-0000-0000-000000000103', 'MNPLAB001', 'แล็บ', 'หนึ่ง', 'mnplab001-gl@test.local', 'LAB',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'staff'), '8f760000-0000-0000-0000-000000000003');
-- persona (is_test) เพิ่ม: ผู้ดูแลระบบ (ไม่มี persona บทบาท admin ในชุดตั้งต้น · inactive + ไม่มี auth_user_id ตาม employees_test_persona_inert)
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test) values
  ('SBX-GL-ADMIN', 'ทดสอบ', 'ผู้ดูแลระบบแผนผลิต', 'sbx-gl-admin@sandbox.local', 'ผู้ดูแลระบบ (ทดสอบ)',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), false, true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select is((select count(*)::integer from public.employees e join public.departments d on d.id = e.department_id join public.roles r on r.id = e.role_id
           where e.is_test and ((e.employee_no = 'SBX-QA-MGR' and d.code = 'QA' and r.code = 'department_manager')
                                or (e.employee_no = 'SBX-RB-MGR' and d.code = 'RB' and r.code = 'department_manager')
                                or (e.employee_no = 'SBX-PP-STAFF' and d.code = 'PP' and r.code = 'staff')
                                or (e.employee_no = 'SBX-FT-FM' and r.code = 'factory_manager')
                                or (e.employee_no = 'SBX-FT-AFM' and r.code = 'assistant_factory_manager')
                                or (e.employee_no = 'SBX-GL-ADMIN' and r.code = 'admin')
                                or (e.employee_no = 'SBX-MGT-GM' and r.code = 'general_manager')
                                or (e.employee_no = 'SBX-GR-AMGR' and d.code = 'GR' and r.code = 'assistant_department_manager')
                                or (e.employee_no = 'SBX-GR-STAFF' and d.code = 'GR' and r.code = 'staff')
                                or (e.employee_no = 'SBX-RB-STAFF' and d.code = 'RB' and r.code = 'staff')
                                or (e.employee_no = 'SBX-QA-STAFF' and d.code = 'QA' and r.code = 'staff')
                                or (e.employee_no = 'SBX-SA-STAFF' and d.code = 'SA')
                                or (e.employee_no = 'SBX-IT-STAFF' and d.code = 'IT'))), 13,
  'the personas used below belong to the departments and roles the rules name');

create schema gl_t;
grant usage on schema gl_t to authenticated;
create function gl_t.emp(p_no text) returns public.employees language sql stable as $$ select e.* from public.employees e where e.employee_no = p_no $$;
-- ทุกคีย์ของวัตถุทุกชั้นใน p (ใช้ตรวจว่าคำตอบไม่มีคีย์ต้องห้าม)
create function gl_t.keys(p jsonb) returns setof text language sql immutable as $$
  select distinct k.akey
  from (select p as v union all select x.x from jsonb_path_query(p, 'lax $.**') as x(x)) t,
       lateral jsonb_object_keys(case when jsonb_typeof(t.v) = 'object' then t.v else '{}'::jsonb end) as k(akey)
$$;
-- ประวัติของผู้เรียกปัจจุบัน (ตัด at ที่เป็นเวลาออก)
create function gl_t.hist() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(h.value - 'at' order by h.n), '[]'::jsonb)
  from jsonb_array_elements(public.app_gantt_settings() -> 'history') with ordinality as h(value, n)
$$;
create function gl_t.job(p_id text) returns jsonb language sql stable as $$
  select j from jsonb_array_elements(public.app_gantt_forecast_inputs() -> 'jobs') j where j ->> 'id' = p_id
$$;
create function gl_t.ms(p_at timestamptz) returns bigint language sql immutable as $$ select (extract(epoch from p_at) * 1000)::bigint $$;
-- steps ครบ 7 ขั้นของเวลามาตรฐาน RB (prep mix1 mix2 mix3 extrusion curing finishing)
create function gl_t.steps(p_minutes integer[]) returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('step', s.step, 'minutes', p_minutes[s.ord], 'workers', 2) order by s.ord)
  from unnest(array['prep', 'mix1', 'mix2', 'mix3', 'extrusion', 'curing', 'finishing']) with ordinality as s(step, ord)
$$;
grant execute on all functions in schema gl_t to authenticated;

select ok(private.gantt_rest_days_writer(gl_t.emp('SBX-QA-MGR')) and private.gantt_rest_days_writer(gl_t.emp('SBX-RB-MGR'))
          and private.gantt_rest_days_writer(gl_t.emp('SBX-PP-STAFF')) and private.gantt_rest_days_writer(gl_t.emp('SBX-FT-FM'))
          and private.gantt_rest_days_writer(gl_t.emp('SBX-FT-AFM')) and private.gantt_rest_days_writer(gl_t.emp('SBX-GL-ADMIN'))
          and not private.gantt_rest_days_writer(gl_t.emp('SBX-MGT-GM')) and not private.gantt_rest_days_writer(gl_t.emp('SBX-GR-AMGR'))
          and not private.gantt_rest_days_writer(gl_t.emp('SBX-RB-STAFF')) and not private.gantt_rest_days_writer(gl_t.emp('SBX-QA-STAFF'))
          and not private.gantt_rest_days_writer(gl_t.emp('SBX-SA-STAFF')) and not private.gantt_rest_days_writer(gl_t.emp('SBX-IT-STAFF')),
  'rest days: QA head, RB head, PP, factory manager, assistant factory manager and admin; nobody else');
select ok(private.gantt_settings_writer(gl_t.emp('SBX-PP-STAFF')) and private.gantt_settings_writer(gl_t.emp('SBX-FT-FM'))
          and private.gantt_settings_writer(gl_t.emp('SBX-GL-ADMIN'))
          and not private.gantt_settings_writer(gl_t.emp('SBX-FT-AFM')) and not private.gantt_settings_writer(gl_t.emp('SBX-MGT-GM'))
          and not private.gantt_settings_writer(gl_t.emp('SBX-QA-MGR')) and not private.gantt_settings_writer(gl_t.emp('SBX-RB-MGR'))
          and not private.gantt_settings_writer(gl_t.emp('SBX-GR-AMGR')) and not private.gantt_settings_writer(gl_t.emp('SBX-SA-STAFF'))
          and not private.gantt_settings_writer(gl_t.emp('SBX-IT-STAFF')),
  'fixed / fallback days: PP, factory manager and admin; nobody else');
select ok(private.gantt_days_object('{"ST":1,"SR":1.5,"QA":0,"WH":30}'::jsonb, array['ST', 'SR', 'QA', 'WH']) = '{"ST":1,"SR":1.5,"QA":0,"WH":30}'::jsonb
          and private.gantt_days_object('{"ST":1,"SR":1,"QA":1}'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object('{"ST":1,"SR":1,"QA":1,"WH":1,"RB":1}'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object('{"ST":1,"SR":1,"QA":1,"XX":1}'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object('{"ST":1,"SR":1,"QA":1,"WH":0.25}'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object('{"ST":1,"SR":1,"QA":1,"WH":30.5}'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object('{"ST":1,"SR":1,"QA":1,"WH":-0.5}'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object('{"ST":1,"SR":1,"QA":1,"WH":"1"}'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object('[1,1,1,1]'::jsonb, array['ST', 'SR', 'QA', 'WH']) is null
          and private.gantt_days_object(null, array['ST', 'SR', 'QA', 'WH']) is null,
  'the day validator keeps exactly the keys, numbers 0-30 in steps of 0.5');

-- ข้อมูลตั้งต้นใส่ตรงด้วยสิทธิ์เจ้าของตาราง (ยังไม่มี claims) · ข้อมูลสาธิตทั้งหมด
-- ชิ้นงาน: GL-RB1 (kgPerRoll 0.5) · GL-RB2 (250 g) · GL-RB3 (คอมปาวด์ไม่มีนาทีต่อ kg) · GL-FG1 (GR / PK) · GL-REAL = ข้อมูลจริง
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom, rubber, weight_g) values
  (true, 'GL-RB1', 'RB', 'เส้นยางสาธิต 1', 'RB', 'rod', '{"compound":"LC1","kgPerRoll":0.5}', 0),
  (true, 'GL-RB2', 'RB', 'เส้นยางสาธิต 2', 'RB', 'rod', '{"compound":"LC1"}', 250),
  (true, 'GL-RB3', 'RB', 'เส้นยางสาธิต 3', 'RB', 'rod', '{"compound":"LC-NONE"}', 100),
  (true, 'GL-FG1', 'FG', 'ชิ้นสาธิต', 'GR', 'pcs', null, 0);
insert into public.bom_items (code, kind, name, owner_dept, uom) values ('GL-REAL', 'FG', 'ชิ้นงานจริง', 'GR', 'pcs');
-- คอมปาวด์ LC1 สูตร LRC-1 (approved ชุดละ 20 kg) เวลามาตรฐาน LP-1 รวม 40 นาที → 2 นาที/kg
insert into public.bom_compounds (is_test, code, name, recipe_id) values (true, 'LC1', 'คอมปาวด์สาธิต', 'LRC-1');
insert into public.rf_recipes (is_test, recipe_code, revision, product_code, uom, batch_kg, stages, yield_per_kg, items, status) values
  (true, 'LRC-1', 1, 'LP-1', 'm', 20,
   '[{"stage":1,"mixerTemp":80,"dumpTemp":100,"mixMin":3},{"stage":2,"mixerTemp":90,"dumpTemp":110,"mixMin":2}]'::jsonb, 1,
   '[{"materialCode":"GM-1","phr":100,"stage":1}]'::jsonb, 'approved');
insert into public.rf_station_standards (is_test, product_code, effective_from, steps) values
  (true, 'LP-1', (now() at time zone 'Asia/Bangkok')::date - 30, gl_t.steps(array[10, 5, 5, 0, 10, 5, 5]));
-- ใบ: GL-PI-1 ปล่อยผลิต · GL-PI-2 ปิดแล้ว · GL-PI-3 ร่าง (ไม่อยู่ในข้อมูลคาดการณ์) · GL-REAL-PI = ข้อมูลจริง
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status, completed_at) values
  (true, 'GL-PI-1', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762500000000, 'released', null),
  (true, 'GL-PI-2', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762600000000, 'completed', timestamptz '2026-12-07 02:00:00+00'),
  (true, 'GL-PI-3', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762700000000, 'draft', null);
insert into public.bom_orders (pi_no, customer, country, order_type, ordered_at, wh_due, status) values
  ('GL-REAL-PI', 'ลูกค้าจริง', 'TH', 'SA', 1762300000000, 1762500000000, 'released');
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status, done_at, external_ref, reports)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', v.kind, v.uom, v.qty, v.qty, v.status, v.done_at, v.ref, v.reports
from (values
  ('GL-RJ1', 'GL-PI-1', 'RB', 'GL-RB1', 'RB', 'rod', 10, 'queued', null::timestamptz, '{"system":"rubberflow","woId":"WO-GL-1","kg":5.25}'::jsonb,
   '[{"at":1762300000000,"by":"ผู้รายงานลับ","good":3,"reject":0,"note":"บันทึกลับ","kind":"hold"}]'::jsonb),
  ('GL-RJ2', 'GL-PI-1', 'RB', 'GL-RB2', 'RB', 'rod', 8, 'queued', null, null, '[]'::jsonb),
  ('GL-RJ3', 'GL-PI-1', 'RB', 'GL-RB3', 'RB', 'rod', 5, 'queued', null, null, '[]'::jsonb),
  ('GL-GJ1', 'GL-PI-1', 'GR', 'GL-FG1', 'FG', 'pcs', 10, 'queued', null, null, '[]'::jsonb),
  ('GL-KJ2', 'GL-PI-2', 'PK', 'GL-FG1', 'FG', 'pcs', 4, 'done', timestamptz '2026-12-06 09:00:00+00', null, '[]'::jsonb),
  ('GL-DJ3', 'GL-PI-3', 'GR', 'GL-FG1', 'FG', 'pcs', 3, 'queued', null, null, '[]'::jsonb)
) v(job_no, pi_no, dept, item, kind, uom, qty, status, done_at, ref, reports)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;
insert into public.bom_jobs (job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required)
select 'GL-REALJ', o.id, 'GR', 'GL-REAL', 'งานจริง', 'FG', 'pcs', 1, 1 from public.bom_orders o where not o.is_test and o.pi_no = 'GL-REAL-PI';
-- WO ของ RubberFlow: WO-GL-1 ผูก GL-RJ1 (ล็อตแรกที่ไม่ยกเลิก 2026-12-01 01:00 UTC) · WO-GL-X ผูก GL-RJ2 แต่ยกเลิก (ไม่นับ)
insert into public.rf_orders (is_test, wo_no, customer, recipe_code, recipe_revision, uom, target_qty, start_date, due_date, status, source_job_no) values
  (true, 'WO-GL-1', 'ลูกค้าสาธิต', 'LRC-1', 1, 'rod', 10, 1762300000000, 1762400000000, 'in_progress', 'GL-RJ1'),
  (true, 'WO-GL-X', 'ลูกค้าสาธิต', 'LRC-1', 1, 'rod', 8, 1762300000000, 1762400000000, 'cancelled', 'GL-RJ2');
insert into public.rf_lots (is_test, lot_no, stage, order_no, uom, good_qty, created_at, cancelled_at, cancel_reason) values
  (true, 'MX-GL-0', 'mixing', 'WO-GL-1', 'kg', 20, timestamptz '2026-11-30 01:00:00+00', timestamptz '2026-11-30 02:00:00+00', 'ผสมผิดสูตร'),
  (true, 'MX-GL-1', 'mixing', 'WO-GL-1', 'kg', 20, timestamptz '2026-12-01 01:00:00+00', null, null),
  (true, 'EX-GL-1', 'extrusion', 'WO-GL-1', 'rod', 10, timestamptz '2026-12-02 01:00:00+00', null, null),
  (true, 'MX-GL-9', 'mixing', 'WO-GL-X', 'kg', 20, timestamptz '2026-11-29 01:00:00+00', null, null);
-- ล็อตยางเส้นยาว: ผ่าน (stored) · ไม่ผ่านแล้วหัวหน้า QA รับ (accept) · ยังไม่รับ (pending · ไม่ส่ง) · ล็อตนอกใบสั่ง (ไม่ส่ง)
insert into public.bom_rod_lots (is_test, lot_no, item_code, order_pk, job_no, wo_no, recipe_code, uom, qty_sent, status, qty_received, qc, received_at,
                                 decision, decision_note, decided_at)
select true, v.lot_no, 'GL-RB1', o.id, 'GL-RJ1', 'WO-GL-1', 'LRC-1', 'rod', 10, v.status, v.qty_received, v.qc, v.received_at, v.decision, v.note, v.decided_at
from (values
  ('ROD-GL-1', 'stored', 10::numeric, '{"values":{"thickness":2.1},"result":"pass","note":"วัดลับ"}'::jsonb, timestamptz '2026-12-03 02:00:00+00',
   null::text, null::text, null::timestamptz),
  ('ROD-GL-2', 'stored', 10, '{"values":{"thickness":2.6},"result":"fail","note":"หนาเกิน"}'::jsonb, timestamptz '2026-12-03 03:00:00+00',
   'accept', 'ใช้ได้ตามดุลยพินิจ', timestamptz '2026-12-04 03:00:00+00'),
  ('ROD-GL-3', 'pending', null, null, null, null, null, null)
) v(lot_no, status, qty_received, qc, received_at, decision, note, decided_at)
cross join (select id from public.bom_orders where is_test and pi_no = 'GL-PI-1') o;
insert into public.bom_rod_lots (is_test, lot_no, item_code, uom, qty_sent, status, qty_received, received_at, source, source_note)
values (true, 'ROD-GL-OPEN', 'GL-RB1', 'rod', 5, 'stored', 5, timestamptz '2026-12-02 02:00:00+00', 'opening', 'ยกยอดสาธิต');
-- GR: ตั้งค่า (เป้า 20 ชิ้น/ชม. · people ไม่ส่ง) · ขั้นตอนของงาน · ผลรายวัน 2 แถววันเดียวกัน + 1 แถวยกเลิก · การส่งงานให้ PK
insert into public.bom_gr_config (is_test, dept, steps, reasons, targets) values
  (true, 'GR', '[{"code":"G1","name":"ตัด","kind":"main","seq":1,"active":true,"extra":"ไม่ส่ง"}]'::jsonb, '["ขาด"]'::jsonb,
   '[{"itemCode":"GL-FG1","stepCode":"G1","perHour":20,"people":3}]'::jsonb)
on conflict (is_test, dept) do update set steps = excluded.steps, reasons = excluded.reasons, targets = excluded.targets;
insert into public.bom_gr_job_plans (is_test, job_id, steps)
select true, j.id, '[{"code":"G1","qtyTarget":10}]'::jsonb from public.bom_jobs j where j.is_test and j.job_no = 'GL-GJ1';
insert into public.bom_gr_records (id, is_test, job_id, step_code, work_date, worker_id, hours, people, good, reject, note, status, void_reason, created_at)
select gen_random_uuid(), true, j.id, 'G1', v.work_date, current_setting('test.p_sbx_gr_staff')::uuid, 2, 1, 5, 0, 'หมายเหตุลับ', v.status, v.void_reason, v.created_at
from (values
  (date '2026-12-05', 'active', null::text, timestamptz '2026-12-05 03:00:00+00'),
  (date '2026-12-05', 'active', null, timestamptz '2026-12-05 04:00:00+00'),
  (date '2026-12-04', 'void', 'บันทึกผิดวัน', timestamptz '2026-12-05 05:00:00+00')
) v(work_date, status, void_reason, created_at)
cross join (select id from public.bom_jobs where is_test and job_no = 'GL-GJ1') j;
insert into public.bom_gr_handovers (is_test, job_id, order_pk, item_code, qty, from_dept, to_dept, note, sent_at)
select true, j.id, j.order_pk, 'GL-FG1', 4, 'GR', 'PK', 'ส่งลับ', timestamptz '2026-12-06 02:00:00+00' from public.bom_jobs j where j.is_test and j.job_no = 'GL-GJ1';

set local role authenticated;

-- 3. ปฏิเสธ: anon · ไม่มี session · นอกโหมดทดสอบ · lab-only · ตารางตรง ---------------------------------------------------------
set local role anon;
select throws_ok('select public.app_gantt_settings()', '42501', null, 'anon cannot read the settings');
select throws_ok($$ select public.app_gantt_settings_save('{}'::jsonb, '{}'::jsonb, 'anon') $$, '42501', null, 'nor save them');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 2, 'anon') $$, '42501', null, 'nor save rest days');
select throws_ok('select public.app_gantt_actuals()', '42501', null, 'nor read the actuals');
select throws_ok('select public.app_gantt_forecast_inputs()', '42501', null, 'nor read the forecast inputs');
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok('select public.app_gantt_settings()', 'AUTH_REQUIRED', 'reading the settings requires a session');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 2, 'ไม่มีบัญชี') $$, 'AUTH_REQUIRED', 'saving rest days requires a session');
select throws_ok('select public.app_gantt_forecast_inputs()', 'AUTH_REQUIRED', 'reading the forecast inputs requires a session');

select set_config('request.jwt.claims', '{"sub":"8f760000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok('select public.app_gantt_settings()', 'BOM_TEST_MODE_ONLY', 'an admin outside test mode cannot read the settings');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}'::jsonb, 'นอกโหมดทดสอบ') $$,
  'BOM_TEST_MODE_ONLY', 'nor save them');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-REAL', 2, 'นอกโหมดทดสอบ') $$, 'BOM_TEST_MODE_ONLY', 'nor save rest days');
select throws_ok('select public.app_gantt_actuals()', 'BOM_TEST_MODE_ONLY', 'nor read the actuals');
select throws_ok('select public.app_gantt_forecast_inputs()', 'BOM_TEST_MODE_ONLY', 'nor read the forecast inputs');
select throws_ok('select count(*) from public.bom_item_rest_days', '42501', null, 'clients cannot read the rest-day table directly');
select throws_ok('select count(*) from public.bom_gantt_settings', '42501', null, 'nor the settings table');
select throws_ok('select count(*) from public.bom_gantt_setting_changes', '42501', null, 'nor the history');
select throws_ok($$ insert into public.bom_item_rest_days (item_code, rest_days) values ('GL-REAL', 1) $$, '42501', null, 'nor write rest days directly');
select throws_ok($$ insert into public.bom_gantt_setting_changes (kind, reason) values ('settings', 'ปลอมประวัติ') $$, '42501', null, 'nor write the history directly');

select set_config('request.jwt.claims', '{"sub":"8f760000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok('select public.app_gantt_settings()', 'LAB_ONLY_ACCOUNT', 'a lab-only account cannot read the settings');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 2, 'แล็บ') $$, 'LAB_ONLY_ACCOUNT', 'nor save rest days');
select throws_ok('select public.app_gantt_actuals()', 'LAB_ONLY_ACCOUNT', 'nor read the actuals');
select throws_ok('select public.app_gantt_forecast_inputs()', 'LAB_ONLY_ACCOUNT', 'nor read the forecast inputs');

select set_config('request.jwt.claims', '{"sub":"8f760000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 4. ค่าตั้งต้นและสิทธิ์ที่แต่ละบทบาทเห็น --------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(public.app_gantt_settings(),
  '{"fixedDays":{"ST":1,"SR":1,"QA":1,"WH":1},"fallbackDays":{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2},"restDays":{},"defaultRestDays":4,
    "history":[],"rights":{"settings":false,"restDays":false}}'::jsonb,
  'nothing saved yet = the defaults (1 day fixed · RB 4 · others 2 · rest 4) · the GR head reads but edits nothing');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":true,"restDays":true}'::jsonb, 'PP staff edit both');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":true,"restDays":true}'::jsonb, 'the factory manager edits both');
select public.app_sandbox_enter(current_setting('test.p_sbx_gl_admin')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":true,"restDays":true}'::jsonb, 'admin edits both');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_afm')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":false,"restDays":true}'::jsonb, 'the assistant factory manager edits rest days only');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":false,"restDays":true}'::jsonb, 'the QA head edits rest days only');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":false,"restDays":true}'::jsonb, 'the RB head edits rest days only');
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":false,"restDays":false}'::jsonb, 'the general manager is not in either list');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":false,"restDays":false}'::jsonb, 'RB staff read only');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":false,"restDays":false}'::jsonb, 'QA staff read only');
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select is(public.app_gantt_settings() -> 'rights', '{"settings":false,"restDays":false}'::jsonb, 'SA staff read only');
select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid);
select throws_ok('select public.app_gantt_settings()', 'BOM_FORBIDDEN', 'IT staff (neither BOM reader nor sales) cannot read the settings');
select throws_ok('select public.app_gantt_actuals()', 'BOM_FORBIDDEN', 'nor the actuals');
select throws_ok('select public.app_gantt_forecast_inputs()', 'BOM_FORBIDDEN', 'nor the forecast inputs');

-- 5. B วันคงที่ / วันสำรอง ------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_settings_save('{"ST":1,"SR":1.5,"QA":2,"WH":1}'::jsonb, '{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}'::jsonb, '  ปรับตามเวลาจริงของแผนก  ')
            - 'history',
  '{"fixedDays":{"ST":1,"SR":1.5,"QA":2,"WH":1},"fallbackDays":{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2},"restDays":{},"defaultRestDays":4,
    "rights":{"settings":true,"restDays":true}}'::jsonb,
  'PP staff save the fixed and fallback days and get the new settings back at once');
select is(gl_t.hist(),
  jsonb_build_array(jsonb_build_object('actorName', current_setting('test.n_sbx_pp_staff'), 'kind', 'settings', 'itemCode', null,
    'oldValue', '{"fixedDays":{"ST":1,"SR":1,"QA":1,"WH":1},"fallbackDays":{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}}'::jsonb,
    'newValue', '{"fixedDays":{"ST":1,"SR":1.5,"QA":2,"WH":1},"fallbackDays":{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}}'::jsonb,
    'reason', 'ปรับตามเวลาจริงของแผนก')),
  'one history row: the defaults as old value, the new set, the trimmed reason and the actor');
select ok((public.app_gantt_settings() -> 'history' -> 0 ->> 'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$', 'the history time is ISO UTC');
-- รูปของคำขอ (ไม่มีอะไรถูกเขียน)
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ขาดคลัง') $$,
  'GANTT_INVALID', 'a missing department is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":1,"RB":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'เกินมา') $$,
  'GANTT_INVALID', 'an extra department is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"WH":2}'::jsonb, 'ผิดแผนก') $$,
  'GANTT_INVALID', 'a fallback for a department without a queue is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":0.3}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ไม่ใช่ครึ่งวัน') $$,
  'GANTT_INVALID', 'days must be in steps of 0.5');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":31,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'นานเกิน') $$,
  'GANTT_INVALID', 'more than 30 days is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":-1,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ติดลบ') $$,
  'GANTT_INVALID', 'negative days are refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":"1","SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'เป็นข้อความ') $$,
  'GANTT_INVALID', 'a day given as text is refused');
select throws_ok($$ select public.app_gantt_settings_save(null, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ไม่มีชุด') $$, 'GANTT_INVALID', 'a missing set is refused');
select throws_ok($$ select public.app_gantt_settings_save('[1,1,1,1]'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'เป็นรายการ') $$,
  'GANTT_INVALID', 'a list instead of an object is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}'::jsonb, ' ab ') $$,
  'GANTT_REASON_REQUIRED', 'a reason shorter than 3 characters is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}'::jsonb, null) $$,
  'GANTT_REASON_REQUIRED', 'no reason is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}'::jsonb, repeat('ก', 501)) $$,
  'GANTT_REASON_REQUIRED', 'a reason longer than 500 characters is refused');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1.0,"SR":1.50,"QA":2,"WH":1}'::jsonb, '{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}'::jsonb, 'บันทึกซ้ำ') $$,
  'GANTT_NO_CHANGE', 'the same values (1.0 = 1) are not saved again');
select is(jsonb_array_length(gl_t.hist()), 1, 'the refused requests left no history');

select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1.5,"WH":0.5}'::jsonb, '{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}'::jsonb, 'ลดเวลารอของคลัง') -> 'fixedDays',
  '{"ST":1,"SR":1,"QA":1.5,"WH":0.5}'::jsonb, 'the factory manager changes the saved settings');
select public.app_sandbox_enter(current_setting('test.p_sbx_gl_admin')::uuid);
select is(public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1.5,"WH":0.5}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}'::jsonb, 'แพ็กใช้เวลามากขึ้น') -> 'fallbackDays',
  '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}'::jsonb, 'admin changes the fallback days');
select throws_ok($$ select public.app_gantt_settings_save('{"ST":1,"SR":1,"QA":1.5,"WH":0.50}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}'::jsonb, 'บันทึกซ้ำ') $$,
  'GANTT_NO_CHANGE', 'saving the current values again is refused');
-- ผู้ที่ไม่อยู่ในรายชื่อ: ถูกปฏิเสธก่อนตรวจค่า
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_afm')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ผู้ช่วยปรับ') $$,
  'BOM_FORBIDDEN', 'the assistant factory manager cannot save the fixed / fallback days');
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ผู้จัดการทั่วไปปรับ') $$,
  'BOM_FORBIDDEN', 'nor the general manager');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'หัวหน้า QA ปรับ') $$,
  'BOM_FORBIDDEN', 'nor the QA head');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'หัวหน้า RB ปรับ') $$,
  'BOM_FORBIDDEN', 'nor the RB head');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'หัวหน้า GR ปรับ') $$,
  'BOM_FORBIDDEN', 'nor the GR head');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'พนักงานปรับ') $$,
  'BOM_FORBIDDEN', 'nor RB staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ฝ่ายขายปรับ') $$,
  'BOM_FORBIDDEN', 'nor SA staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid);
select throws_ok($$ select public.app_gantt_settings_save('{"ST":2,"SR":1,"QA":1,"WH":1}'::jsonb, '{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}'::jsonb, 'ไอทีปรับ') $$,
  'BOM_FORBIDDEN', 'nor IT staff');

-- 6. A วันพักยางต่อชิ้น ---------------------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_mgr')::uuid);
select is(public.app_gantt_rest_days_save('GL-RB1', 2, 'ยางชนิดนี้พักสั้น') -> 'restDays', '{"GL-RB1":2}'::jsonb, 'the QA head sets the rest days of an item');
-- รูปของคำขอ (ไม่มีอะไรถูกเขียน)
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 31, 'นานเกิน') $$, 'GANTT_INVALID', 'more than 30 days is refused');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', -1, 'ติดลบ') $$, 'GANTT_INVALID', 'negative days are refused');
select throws_ok($$ select public.app_gantt_rest_days_save('NO-SUCH-ITEM', 2, 'ไม่มีชิ้นนี้') $$, 'GANTT_INVALID', 'an unknown item is refused');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-REAL', 2, 'ชิ้นของข้อมูลจริง') $$, 'GANTT_INVALID', 'an item of the real data is unknown in test mode');
select throws_ok($$ select public.app_gantt_rest_days_save('   ', 2, 'ไม่มีรหัส') $$, 'GANTT_INVALID', 'an empty item code is refused');
select throws_ok($$ select public.app_gantt_rest_days_save(null, 2, 'ไม่มีรหัส') $$, 'GANTT_INVALID', 'a missing item code is refused');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 3, 'ab') $$, 'GANTT_REASON_REQUIRED', 'a reason shorter than 3 characters is refused');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 3, null) $$, 'GANTT_REASON_REQUIRED', 'no reason is refused');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 2, 'ค่าเดิม') $$, 'GANTT_NO_CHANGE', 'the same value is not saved again');
select throws_ok($$ select public.app_gantt_rest_days_save('GL-FG1', null, 'ลบค่าที่ไม่มี') $$, 'GANTT_NO_CHANGE', 'removing a value that was never set changes nothing');
select is(jsonb_array_length(gl_t.hist()), 4, 'the refused requests left no history (3 settings + 1 rest-day row)');

select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select is(public.app_gantt_rest_days_save(' GL-RB1 ', 3, 'ทดลองแล้วต้องพักเพิ่ม') -> 'restDays', '{"GL-RB1":3}'::jsonb, 'the RB head changes it (the code is trimmed)');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_rest_days_save('GL-RB2', 0, 'ยางนี้ไม่ต้องพัก') -> 'restDays', '{"GL-RB1":3,"GL-RB2":0}'::jsonb, 'PP staff set 0 days for another item');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(public.app_gantt_rest_days_save('GL-RB3', 30, 'พักนานตามสเปกลูกค้า') -> 'restDays' -> 'GL-RB3', '30'::jsonb, 'the factory manager sets 30 days');
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_afm')::uuid);
select is(public.app_gantt_rest_days_save('GL-RB3', 5, 'ลูกค้าอนุมัติลดวันพัก') -> 'restDays' -> 'GL-RB3', '5'::jsonb, 'the assistant factory manager changes it');
select public.app_sandbox_enter(current_setting('test.p_sbx_gl_admin')::uuid);
select is(public.app_gantt_rest_days_save('GL-RB3', null, 'กลับไปใช้ค่าตั้งต้น') -> 'restDays', '{"GL-RB1":3,"GL-RB2":0}'::jsonb,
  'admin removes it (back to the default 4)');
-- ผู้ที่ไม่อยู่ในรายชื่อ
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 4, 'ผู้จัดการทั่วไปปรับ') $$, 'BOM_FORBIDDEN', 'the general manager cannot set rest days');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 4, 'หัวหน้า GR ปรับ') $$, 'BOM_FORBIDDEN', 'nor the GR head');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_staff')::uuid);
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 4, 'พนักงาน RB ปรับ') $$, 'BOM_FORBIDDEN', 'nor RB staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_qa_staff')::uuid);
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 4, 'พนักงาน QA ปรับ') $$, 'BOM_FORBIDDEN', 'nor QA staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 4, 'ฝ่ายขายปรับ') $$, 'BOM_FORBIDDEN', 'nor SA staff');
select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid);
select throws_ok($$ select public.app_gantt_rest_days_save('GL-RB1', 4, 'ไอทีปรับ') $$, 'BOM_FORBIDDEN', 'nor IT staff');

-- 7. ประวัติครบชุด (ผู้อ่าน BOM) · ฝ่ายขายเห็นค่าแต่ไม่เห็นประวัติ ---------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(gl_t.hist(), jsonb_build_array(
    jsonb_build_object('actorName', current_setting('test.n_sbx_gl_admin'), 'kind', 'rest_days', 'itemCode', 'GL-RB3', 'oldValue', 5, 'newValue', null, 'reason', 'กลับไปใช้ค่าตั้งต้น'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_ft_afm'), 'kind', 'rest_days', 'itemCode', 'GL-RB3', 'oldValue', 30, 'newValue', 5, 'reason', 'ลูกค้าอนุมัติลดวันพัก'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_ft_fm'), 'kind', 'rest_days', 'itemCode', 'GL-RB3', 'oldValue', null, 'newValue', 30, 'reason', 'พักนานตามสเปกลูกค้า'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_pp_staff'), 'kind', 'rest_days', 'itemCode', 'GL-RB2', 'oldValue', null, 'newValue', 0, 'reason', 'ยางนี้ไม่ต้องพัก'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_rb_mgr'), 'kind', 'rest_days', 'itemCode', 'GL-RB1', 'oldValue', 2, 'newValue', 3, 'reason', 'ทดลองแล้วต้องพักเพิ่ม'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_qa_mgr'), 'kind', 'rest_days', 'itemCode', 'GL-RB1', 'oldValue', null, 'newValue', 2, 'reason', 'ยางชนิดนี้พักสั้น'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_gl_admin'), 'kind', 'settings', 'itemCode', null,
      'oldValue', '{"fixedDays":{"ST":1,"SR":1,"QA":1.5,"WH":0.5},"fallbackDays":{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}}'::jsonb,
      'newValue', '{"fixedDays":{"ST":1,"SR":1,"QA":1.5,"WH":0.5},"fallbackDays":{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3}}'::jsonb, 'reason', 'แพ็กใช้เวลามากขึ้น'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_ft_fm'), 'kind', 'settings', 'itemCode', null,
      'oldValue', '{"fixedDays":{"ST":1,"SR":1.5,"QA":2,"WH":1},"fallbackDays":{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}}'::jsonb,
      'newValue', '{"fixedDays":{"ST":1,"SR":1,"QA":1.5,"WH":0.5},"fallbackDays":{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}}'::jsonb, 'reason', 'ลดเวลารอของคลัง'),
    jsonb_build_object('actorName', current_setting('test.n_sbx_pp_staff'), 'kind', 'settings', 'itemCode', null,
      'oldValue', '{"fixedDays":{"ST":1,"SR":1,"QA":1,"WH":1},"fallbackDays":{"RB":4,"GR":2,"PT":2,"BG":2,"PK":2}}'::jsonb,
      'newValue', '{"fixedDays":{"ST":1,"SR":1.5,"QA":2,"WH":1},"fallbackDays":{"RB":5,"GR":2,"PT":2,"BG":2.5,"PK":2}}'::jsonb, 'reason', 'ปรับตามเวลาจริงของแผนก')),
  'every save left exactly one history row (newest first) with the actor, old and new value and reason');
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select is(public.app_gantt_settings(),
  '{"fixedDays":{"ST":1,"SR":1,"QA":1.5,"WH":0.5},"fallbackDays":{"RB":4,"GR":2,"PT":2,"BG":2,"PK":3},"restDays":{"GL-RB1":3,"GL-RB2":0},"defaultRestDays":4,
    "history":[],"rights":{"settings":false,"restDays":false}}'::jsonb,
  'SA staff read the values the forecast needs, without the history (no names, no reasons)');

-- 8. C เวลาจริง ---------------------------------------------------------------------------------------------------------------------
select set_config('test.actuals',
  '{"rbLotStarts":{"GL-RJ1":"2026-12-01T01:00:00.000Z"},
    "rodLots":[{"jobId":"GL-RJ1","orderId":"GL-PI-1","itemCode":"GL-RB1","receivedAt":"2026-12-03T02:00:00.000Z","qcResult":"pass","status":"stored","decision":null,"decidedAt":null},
               {"jobId":"GL-RJ1","orderId":"GL-PI-1","itemCode":"GL-RB1","receivedAt":"2026-12-03T03:00:00.000Z","qcResult":"fail","status":"stored","decision":"accept","decidedAt":"2026-12-04T03:00:00.000Z"}]}',
  true);
select is(public.app_gantt_actuals(), current_setting('test.actuals')::jsonb,
  'SA staff read the actuals: the first non-cancelled RubberFlow lot of a live WO per RB job · received rod lots with the SR result and the QA decision only');
select public.app_sandbox_enter(current_setting('test.p_sbx_rb_mgr')::uuid);
select is(public.app_gantt_actuals(), current_setting('test.actuals')::jsonb, 'a BOM reader gets the same actuals');
select ok(position('ROD-GL' in public.app_gantt_actuals()::text) = 0 and position('วัดลับ' in public.app_gantt_actuals()::text) = 0
          and position('ใช้ได้ตามดุลยพินิจ' in public.app_gantt_actuals()::text) = 0 and position('thickness' in public.app_gantt_actuals()::text) = 0,
  'no lot number, measured value, note or decision note');

-- 9. E ข้อมูลเข้าเครื่องคำนวณของฝ่ายขาย ---------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select is(jsonb_path_query_array(public.app_gantt_forecast_inputs(), '$.orders[*].id'), '["GL-PI-1","GL-PI-2"]'::jsonb,
  'released, in-progress and completed orders of test mode (no draft, no real data) by warehouse due');
select is((select o from jsonb_array_elements(public.app_gantt_forecast_inputs() -> 'orders') o where o ->> 'id' = 'GL-PI-2'),
  jsonb_build_object('id', 'GL-PI-2', 'status', 'completed', 'whDue', 1762600000000, 'orderedAt', 1762300000000,
                     'completedAt', gl_t.ms(timestamptz '2026-12-07 02:00:00+00'), 'customer', 'ลูกค้าสาธิต'),
  'an order carries only id, status, warehouse due, order date, completion time and customer');
select is(jsonb_path_query_array(public.app_gantt_forecast_inputs(), '$.jobs[*].id'), '["GL-GJ1","GL-RJ1","GL-RJ2","GL-RJ3","GL-KJ2"]'::jsonb,
  'the jobs of those orders (not of the draft)');
select is(gl_t.job('GL-RJ1'),
  jsonb_build_object('id', 'GL-RJ1', 'orderId', 'GL-PI-1', 'dept', 'RB', 'itemCode', 'GL-RB1', 'qtyPlanned', 10, 'qtyDone', 0, 'qtyReject', 0,
                     'status', 'queued', 'doneAt', null, 'dueAt', null, 'createdAt', gl_t.ms(now()), 'linked', true,
                     'reports', '[{"at":1762300000000,"kind":"hold"}]'::jsonb, 'rbMinutes', 10),
  'an RB job: linked instead of the WO reference (no kg) · reports without name, quantities or note · 10 × 0.5 kg × 2 min/kg = 10 minutes');
select is(gl_t.job('GL-RJ2') -> 'rbMinutes', '4'::jsonb, 'weight in grams: 8 × 0.25 kg × 2 min/kg = 4 minutes');
select is(gl_t.job('GL-RJ3') -> 'rbMinutes', 'null'::jsonb, 'a compound without standard minutes = null');
select is(gl_t.job('GL-GJ1') -> 'rbMinutes', 'null'::jsonb, 'other departments have no RB minutes');
select is(gl_t.job('GL-KJ2') -> 'doneAt', to_jsonb(gl_t.ms(timestamptz '2026-12-06 09:00:00+00')), 'a done job carries its finish time');
select is((select c from jsonb_array_elements(public.app_gantt_forecast_inputs() -> 'grConfig') c where c ->> 'dept' = 'GR'),
  '{"dept":"GR","steps":[{"code":"G1","name":"ตัด","kind":"main","seq":1,"active":true}],"targets":[{"itemCode":"GL-FG1","stepCode":"G1","perHour":20}]}'::jsonb,
  'the GR config carries the steps and the targets per hour only (no reasons, people or other fields)');
select is((select p from jsonb_array_elements(public.app_gantt_forecast_inputs() -> 'grPlans') p where p ->> 'jobId' = 'GL-GJ1'),
  '{"jobId":"GL-GJ1","steps":[{"code":"G1","qtyTarget":10}]}'::jsonb, 'the job steps');
select is((select jsonb_agg(r order by r ->> 'workDate') from jsonb_array_elements(public.app_gantt_forecast_inputs() -> 'grRecords') r where r ->> 'jobId' = 'GL-GJ1'),
  jsonb_build_array(
    jsonb_build_object('jobId', 'GL-GJ1', 'workDate', '2026-12-04', 'createdAt', gl_t.ms(timestamptz '2026-12-05 05:00:00+00'), 'status', 'void'),
    jsonb_build_object('jobId', 'GL-GJ1', 'workDate', '2026-12-05', 'createdAt', gl_t.ms(timestamptz '2026-12-05 03:00:00+00'), 'status', 'active')),
  'daily records: one row per job, work day and status with the first entry time (no worker, hours, good or reject)');
select is((select jsonb_agg(h) from jsonb_array_elements(public.app_gantt_forecast_inputs() -> 'grHandovers') h where h ->> 'jobId' = 'GL-GJ1'),
  jsonb_build_array(jsonb_build_object('jobId', 'GL-GJ1', 'sentAt', gl_t.ms(timestamptz '2026-12-06 02:00:00+00'), 'status', 'sent')),
  'hand-overs: job, send time and status only');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(public.app_gantt_forecast_inputs()) k), 'grConfig,grHandovers,grPlans,grRecords,jobs,orders',
  'the forecast inputs have only the six lists');
select is((select coalesce(string_agg(k, ',' order by k), '') from gl_t.keys(public.app_gantt_forecast_inputs()) k
           where k not in ('orders', 'jobs', 'grConfig', 'grPlans', 'grRecords', 'grHandovers',
                           'id', 'status', 'whDue', 'orderedAt', 'completedAt', 'customer',
                           'orderId', 'dept', 'itemCode', 'qtyPlanned', 'qtyDone', 'qtyReject', 'doneAt', 'dueAt', 'createdAt', 'linked', 'reports', 'at', 'kind', 'rbMinutes',
                           'steps', 'targets', 'code', 'name', 'seq', 'active', 'stepCode', 'perHour', 'jobId', 'qtyTarget', 'workDate', 'sentAt')), '',
  'every key at every level is on the allowed list');
select ok(not exists (select 1 from gl_t.keys(public.app_gantt_forecast_inputs()) k
                      where k in ('compound', 'compounds', 'kg', 'kgPerRoll', 'kgPerUnit', 'weight', 'weightG', 'recipe', 'recipeId', 'recipeCode', 'recipes', 'lines',
                                  'boms', 'price', 'prices', 'unitCost', 'cost', 'image', 'workerId', 'workerName', 'by', 'createdBy', 'lotNo', 'lots', 'rodLots',
                                  'stock', 'externalRef', 'people', 'hours', 'good', 'reject', 'note', 'reasons', 'items', 'explosion', 'minutesPerKg')),
  'no compound, kg, weight, recipe, BOM line, price, cost, image, worker, lot or stock key');
select ok(position('LC1' in public.app_gantt_forecast_inputs()::text) = 0 and position('LRC-1' in public.app_gantt_forecast_inputs()::text) = 0
          and position('5.25' in public.app_gantt_forecast_inputs()::text) = 0 and position('ผู้รายงานลับ' in public.app_gantt_forecast_inputs()::text) = 0
          and position('บันทึกลับ' in public.app_gantt_forecast_inputs()::text) = 0 and position('หมายเหตุลับ' in public.app_gantt_forecast_inputs()::text) = 0
          and position('ส่งลับ' in public.app_gantt_forecast_inputs()::text) = 0 and position('ไม่ส่ง' in public.app_gantt_forecast_inputs()::text) = 0
          and position(current_setting('test.n_sbx_gr_staff') in public.app_gantt_forecast_inputs()::text) = 0
          and position('GL-REAL' in public.app_gantt_forecast_inputs()::text) = 0,
  'no compound or recipe code, WO kg, reporter, note, worker name or real data anywhere in the text');
select set_config('test.forecast', public.app_gantt_forecast_inputs()::text, true);
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_forecast_inputs(), current_setting('test.forecast')::jsonb, 'a planner gets the same forecast inputs as sales');

-- 10. ตารางหลังการบันทึก (อ่านด้วย reset role) -------------------------------------------------------------------------------------
reset role;
select is((select string_agg(r.item_code || '=' || r.rest_days, ',' order by r.item_code) from public.bom_item_rest_days r), 'GL-RB1=3,GL-RB2=0',
  'two rest-day rows remain (the removed one is gone) and none of the real data');
select ok((select bool_and(r.is_test) from public.bom_item_rest_days r) and (select bool_and(s.is_test) from public.bom_gantt_settings s)
          and (select bool_and(c.is_test) from public.bom_gantt_setting_changes c),
  'every row written in test mode is test data');
select is((select r.updated_by from public.bom_item_rest_days r where r.item_code = 'GL-RB1'), current_setting('test.p_sbx_rb_mgr')::uuid,
  'the rest-day row keeps who changed it last');
select is((select count(*)::integer from public.bom_gantt_settings), 1, 'one settings row per mode');
select is((select count(*)::integer from public.bom_gantt_setting_changes), 9, 'nine history rows (3 settings + 6 rest days)');
select ok(exists (select 1 from pg_constraint c where c.conrelid = 'public.bom_item_rest_days'::regclass and c.contype = 'f'
                    and c.confrelid = 'public.bom_items'::regclass and c.confdeltype = 'c'),
  'a rest-day value follows its item: deleting the item deletes the value');

select * from finish();
rollback;
