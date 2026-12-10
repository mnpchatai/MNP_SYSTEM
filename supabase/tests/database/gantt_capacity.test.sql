-- แผนผลิต (Gantt) เฟส 3 (20270115010000_gantt_capacity.sql)
--   app_gantt_capacity (ผู้อ่าน BOM · เครื่องเฉพาะแผนกที่แก้ได้) · app_gantt_capacity_save (group / item_group / overtime · หัวหน้าแผนกของตัวเอง ·
--   ผู้จัดการโรงงานทุกแผนก ตั้งแต่ 20270126010000_gantt_machine_rights.sql ฝ่ายวางแผนแก้ไม่ได้ · ตารางสิทธิ์ครบชุดอยู่ใน gantt_machine_rights.test.sql)
--   app_gantt_save คีย์ machineGroup · app_gantt_plan machineGroupId / subject
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง / สิทธิ์ตาราง / lab-only / โหมดทดสอบ · ผู้อ่าน · พนักงาน · หัวหน้าแผนก (แผนกตัวเอง) · ผู้จัดการโรงงาน · ฝ่ายวางแผน
--   · เครื่องของแผนกอื่น / ปิดใช้ / placeholder · ชื่อซ้ำ · จำนวนเครื่อง · ปิดใช้กลุ่ม · ค่าตั้งต้นของชิ้น · OT (วันทำงาน / อาทิตย์ / วันหยุด / ช่วงวันที่ / ทีละ 0.5)
--   · กลุ่มเครื่องของงาน (แผนก / ปิดใช้ / งานที่เริ่มแล้ว / งานที่ล็อก) · ประวัติ · การล้างข้อมูลทดสอบ
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------
select is((select count(*)::integer from pg_class c
           where c.oid in ('public.bom_machine_groups'::regclass, 'public.bom_item_machine_groups'::regclass, 'public.bom_group_overtime'::regclass)
             and c.relrowsecurity), 3,
  'the three new tables have RLS enabled');
select ok(not exists (select 1 from unnest(array['anon', 'authenticated']) r(role), unnest(array['select', 'insert', 'update', 'delete']) p(priv),
                             unnest(array['public.bom_machine_groups', 'public.bom_item_machine_groups', 'public.bom_group_overtime']) t(name)
                      where has_table_privilege(r.role, t.name, p.priv)),
  'anon and authenticated have no direct privilege on the new tables');
select is((select count(*)::integer from pg_policy p
           where (p.polrelid = 'public.bom_machine_groups'::regclass and p.polname = 'bom_machine_groups_no_direct_access')
              or (p.polrelid = 'public.bom_item_machine_groups'::regclass and p.polname = 'bom_item_machine_groups_no_direct_access')
              or (p.polrelid = 'public.bom_group_overtime'::regclass and p.polname = 'bom_group_overtime_no_direct_access')), 3,
  'each table has the deny-all policy');
select is((select count(*)::integer from pg_policy p
           where p.polrelid in ('public.bom_machine_groups'::regclass, 'public.bom_item_machine_groups'::regclass, 'public.bom_group_overtime'::regclass)
             and p.polname = 'lab_only_no_access' and not p.polpermissive), 3,
  'and the restrictive lab-only policy');
select is((select count(*)::integer from pg_trigger g where not g.tgisinternal
            and ((g.tgrelid = 'public.bom_machine_groups'::regclass and g.tgname = 'bom_machine_groups_sandbox_scope')
              or (g.tgrelid = 'public.bom_item_machine_groups'::regclass and g.tgname = 'bom_item_machine_groups_sandbox_scope')
              or (g.tgrelid = 'public.bom_group_overtime'::regclass and g.tgname = 'bom_group_overtime_sandbox_scope'))), 3,
  'each table separates test data from real data by trigger');
select ok(array['bom_machine_groups', 'bom_item_machine_groups', 'bom_group_overtime', 'bom_job_plans', 'bom_plan_queues', 'bom_plan_changes',
                'bom_order_requests', 'rf_part_categories', 'rf_station_standards', 'itar_requests', 'client_error_logs'] <@ private.sandbox_unguarded_tables(),
  'the new tables are sandbox aware and the patched list keeps the earlier tables');
select ok(array['bom_machine_groups', 'bom_item_machine_groups', 'bom_group_overtime', 'ncr_edit_history'] <@ private.sandbox_unguarded_tables(), 'the three capacity tables and ncr_edit_history are in the sandbox-aware list');
select ok(position('''bom_group_overtime''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('''bom_item_machine_groups''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('''bom_machine_groups''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('''bom_plan_changes''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('''bom_plan_queues''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0
      and position('request.jwt.claims' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)) > 0,
  'the BOM purge deletes the capacity tables and keeps the plan tables and the claims hand-off');
select ok(position('''bom_group_overtime''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
            < position('''bom_machine_groups''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
          and position('''bom_item_machine_groups''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
            < position('''bom_machine_groups''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
          and position('''bom_job_plans''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
            < position('''bom_machine_groups''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
          and position('''bom_machine_groups''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure))
            < position('''bom_jobs''' in pg_get_functiondef('public.app_sandbox_purge_bom()'::regprocedure)),
  'overtime, item defaults and job plans are purged before the groups they point to');
select ok(not has_function_privilege('anon', 'private.gantt_json_uuid(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'private.gantt_json_uuid(jsonb)', 'execute'),
  'clients cannot call the private helper');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('public.app_gantt_capacity()'::regprocedure, 'public.app_gantt_capacity_save(text,jsonb,text)'::regprocedure,
                           'public.app_gantt_plan()'::regprocedure, 'public.app_gantt_save(text,bigint,text[],text,jsonb,text)'::regprocedure,
                           'public.app_sandbox_purge_bom()'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 5,
  'the RPCs and the patched purge are security definer with an empty search_path');
select ok(not exists (
    select 1 from unnest(array['public.app_gantt_capacity()', 'public.app_gantt_capacity_save(text,jsonb,text)', 'public.app_gantt_plan()',
                               'public.app_gantt_save(text,bigint,text[],text,jsonb,text)', 'public.app_sandbox_purge_bom()']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'the public RPCs are for authenticated only');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only');
select is((select count(*)::integer from information_schema.columns c
           where c.table_schema = 'public' and ((c.table_name = 'bom_job_plans' and c.column_name = 'machine_group_id')
                                             or (c.table_name = 'bom_plan_changes' and c.column_name = 'subject'))), 2,
  'job plans have a machine group and the history has a subject');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f710000-0000-0000-0000-000000000001', 'gcap-admin@test.local', '{}'),
  ('8f710000-0000-0000-0000-000000000002', 'gcap-staff@test.local', '{}'),
  ('8f710000-0000-0000-0000-000000000003', 'mnplab001-gcap@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f710000-0000-0000-0000-000000000101', 'GCAP-ADMIN', 'Gcap', 'Admin', 'gcap-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f710000-0000-0000-0000-000000000001'),
  ('8f710000-0000-0000-0000-000000000102', 'GCAP-PP-REAL', 'Gcap', 'Planner', 'gcap-staff@test.local', 'PP',
   (select id from public.departments where code = 'PP'), (select id from public.roles where code = 'staff'), '8f710000-0000-0000-0000-000000000002'),
  ('8f710000-0000-0000-0000-000000000103', 'MNPLAB001', 'แล็บ', 'หนึ่ง', 'mnplab001-gcap@test.local', 'LAB',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'staff'), '8f710000-0000-0000-0000-000000000003');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select ok(not private.bom_can_plan_orders((select e from public.employees e where e.employee_no = 'SBX-GR-AMGR'))
          and private.bom_gr_is_head((select e from public.employees e where e.employee_no = 'SBX-GR-AMGR'), 'GR')
          and not private.bom_gr_is_head((select e from public.employees e where e.employee_no = 'SBX-GR-AMGR'), 'RB')
          and private.bom_can_plan_orders((select e from public.employees e where e.employee_no = 'SBX-PP-STAFF'))
          and private.bom_gr_is_head((select e from public.employees e where e.employee_no = 'SBX-PK-MGR'), 'PK')
          and not private.bom_can_read((select e from public.employees e where e.employee_no = 'SBX-SA-STAFF'))
          and private.bom_can_read((select e from public.employees e where e.employee_no = 'SBX-GR-STAFF'))
          and not private.bom_gr_is_head((select e from public.employees e where e.employee_no = 'SBX-GR-STAFF'), 'GR'),
  'the GR assistant manager heads GR only · PP staff plan · the PK manager heads PK · SA staff do not read BOM · GR staff read and do not head');

-- เครื่องสาธิตในทะเบียนเครื่องจักร (ไม่แยกโหมด): GR ใช้งาน 3 · GR ปิดใช้ · GR placeholder · RB 1 · MT 1 (ไม่ใช่แผนกที่มีคิว)
insert into public.machines (code, name, department_id, is_placeholder, is_active, sort_order)
select v.code, v.name, d.id, v.ph, v.active, v.ord
from (values
  ('ZZGC-GR-1', 'เครื่องเจียร์สาธิต 1', 'GR', false, true, 9001),
  ('ZZGC-GR-2', 'เครื่องเจียร์สาธิต 2', 'GR', false, true, 9002),
  ('ZZGC-GR-3', 'เครื่องเจียร์สาธิต 3', 'GR', false, true, 9003),
  ('ZZGC-GR-OFF', 'เครื่องเจียร์ปิดใช้', 'GR', false, false, 9004),
  ('ZZGC-GR-PH', 'ไม่มี', 'GR', true, true, 9005),
  ('ZZGC-RB-1', 'ไลน์อบสาธิต', 'RB', false, true, 9001),
  ('ZZGC-MT-1', 'เครื่องของ MT', 'MT', false, true, 9001)
) v(code, name, dept, ph, active, ord)
join public.departments d on d.code = v.dept;
select is((select count(*)::integer from public.machines where code like 'ZZGC-%'), 7, 'the demo machines exist');
select set_config('test.m_gr1', (select id::text from public.machines where code = 'ZZGC-GR-1'), true);
select set_config('test.m_gr2', (select id::text from public.machines where code = 'ZZGC-GR-2'), true);
select set_config('test.m_gr3', (select id::text from public.machines where code = 'ZZGC-GR-3'), true);
select set_config('test.m_groff', (select id::text from public.machines where code = 'ZZGC-GR-OFF'), true);
select set_config('test.m_grph', (select id::text from public.machines where code = 'ZZGC-GR-PH'), true);
select set_config('test.m_rb1', (select id::text from public.machines where code = 'ZZGC-RB-1'), true);
select set_config('test.m_mt1', (select id::text from public.machines where code = 'ZZGC-MT-1'), true);

-- วันที่ที่ใช้: วันทำงานถัดไป · วันอาทิตย์ถัดไป · วันหยุดบริษัทสาธิต (วันธรรมดา ตั้งแต่ 30 วันข้างหน้า)
select set_config('test.workday', (
  select to_char(x.d, 'YYYY-MM-DD') from generate_series(1, 20) g, lateral (select (now() at time zone 'Asia/Bangkok')::date + g as d) x
  where extract(isodow from x.d) <> 7 and not exists (select 1 from public.company_holidays h where h.holiday_date = x.d)
  order by x.d limit 1), true);
select set_config('test.sunday', (
  select to_char(x.d, 'YYYY-MM-DD') from generate_series(1, 7) g, lateral (select (now() at time zone 'Asia/Bangkok')::date + g as d) x
  where extract(isodow from x.d) = 7 order by x.d limit 1), true);
select set_config('test.holiday', (
  select to_char(x.d, 'YYYY-MM-DD') from generate_series(30, 60) g, lateral (select (now() at time zone 'Asia/Bangkok')::date + g as d) x
  where extract(isodow from x.d) <> 7 and not exists (select 1 from public.company_holidays h where h.holiday_date = x.d)
  order by x.d limit 1), true);
insert into public.company_holidays (holiday_date, name_th) values (current_setting('test.holiday')::date, 'วันหยุดสาธิต');

-- ชิ้นงาน ใบ งาน (โหมดทดสอบ) · กลุ่มจริงหนึ่งกลุ่ม (โหมดทดสอบต้องไม่เห็นและไม่ล้าง)
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'GC-I' || g, 'FG', 'ชิ้นสาธิต ' || g, 'GR', 'pcs' from generate_series(1, 4) g;
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status)
values (true, 'GC-PI-1', 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762400000000, 'released');
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, v.status
from (values
  ('CJ-1', 'GR', 'GC-I1', 'queued'),       -- รอคิว
  ('CJ-2', 'GR', 'GC-I2', 'queued'),       -- รอคิว
  ('CJ-3', 'GR', 'GC-I3', 'in_progress'),  -- เริ่มแล้ว
  ('CR-1', 'RB', 'GC-I4', 'queued')        -- รอคิวของ RB (ไม่ผูก WO)
) v(job_no, dept, item, status)
join public.bom_orders o on o.is_test and o.pi_no = 'GC-PI-1';
insert into public.bom_machine_groups (dept, name, units) values ('GR', 'กลุ่มจริง', 2);
select is((select count(*)::integer from public.bom_machine_groups where not is_test), 1, 'a real group exists (test mode must not see or purge it)');

-- กติกาของตาราง (เขียนตรงด้วยสิทธิ์เจ้าของตาราง)
select throws_ok($$ insert into public.bom_plan_changes (is_test, dept, job_no, order_no, field, reason, subject)
                    values (true, 'GR', 'CJ-1', 'GC-PI-1', 'group', 'ผิดรูป', 'กลุ่ม') $$, '23514', null,
  'a capacity history row cannot name a job');
select throws_ok($$ insert into public.bom_plan_changes (is_test, dept, job_no, order_no, field, reason) values (true, 'GR', '', '', 'overtime', 'ผิดรูป') $$, '23514', null,
  'a capacity history row needs a subject');
select throws_ok($$ insert into public.bom_plan_changes (is_test, dept, job_no, order_no, field, reason) values (true, 'GR', '', '', 'order', 'ผิดรูป') $$, '23514', null,
  'a job history row still needs the job and the order');
select throws_ok($$ insert into public.bom_plan_changes (is_test, dept, job_no, order_no, field, reason) values (true, 'GR', 'CJ-1', 'GC-PI-1', 'colour', 'ผิดรูป') $$, '23514', null,
  'an unknown history field is refused');
select throws_ok($$ insert into public.bom_machine_groups (is_test, dept, name, units, machine_ids) values (true, 'GR', 'จำนวนไม่ตรง', 3, array[gen_random_uuid()]) $$, '23514', null,
  'a group with picked machines has exactly that many units');
select throws_ok($$ insert into public.bom_machine_groups (is_test, dept, name, units) values (true, 'ST', 'แผนกไม่มีคิว', 1) $$, '23514', null,
  'a group belongs to a department with a queue');
select throws_ok($$ insert into public.bom_group_overtime (is_test, group_id, work_date, hours, reason)
                    select true, g.id, current_date, 2.3, 'ทีละครึ่งชั่วโมง' from public.bom_machine_groups g limit 1 $$, '23514', null,
  'overtime is stored in half hours');

create schema gc_t;
grant usage on schema gc_t to authenticated;
create function gc_t.grp(p_name text) returns jsonb language sql stable as $$
  select g from jsonb_array_elements(public.app_gantt_capacity() -> 'groups') g where g ->> 'name' = p_name order by g ->> 'sort' limit 1
$$;
create function gc_t.csave(p_kind text, p_payload jsonb, p_reason text default 'ตั้งค่ากำลังการผลิต') returns jsonb language sql volatile as $$
  select public.app_gantt_capacity_save(p_kind, p_payload, p_reason)
$$;
create function gc_t.ver(p_dept text) returns bigint language sql stable as $$ select (public.app_gantt_plan() -> 'versions' ->> p_dept)::bigint $$;
create function gc_t.queue(p_dept text) returns text[] language sql stable as $$
  select coalesce(array_agg(e.value order by e.ord), '{}'::text[]) from jsonb_array_elements_text(public.app_gantt_plan() -> 'queues' -> p_dept) with ordinality as e(value, ord)
$$;
-- บันทึกค่าของงานด้วยคิวและรุ่นปัจจุบันของแผนก (ไม่ย้ายงาน)
create function gc_t.save(p_dept text, p_job text, p_patch jsonb, p_reason text default 'ตั้งกลุ่มเครื่องตามแบบงาน') returns jsonb language sql volatile as $$
  select public.app_gantt_save(p_dept, gc_t.ver(p_dept), gc_t.queue(p_dept), p_job, p_patch, p_reason)
$$;
create function gc_t.plan(p_job text) returns jsonb language sql stable as $$
  select p from jsonb_array_elements(public.app_gantt_plan() -> 'plans') p where p ->> 'jobId' = p_job
$$;
create function gc_t.changes() returns jsonb language sql stable as $$ select public.app_gantt_plan() -> 'changes' $$;
-- ประวัติของ field หนึ่ง เก่าสุดก่อน: subject (หรือรหัสงาน) : จาก > เป็น
create function gc_t.hist(p_field text) returns text language sql stable as $$
  select string_agg(coalesce(nullif(e.c ->> 'jobId', ''), e.c ->> 'subject') || ':' || coalesce(e.c ->> 'from', 'null') || '>' || coalesce(e.c ->> 'to', 'null'),
                    ',' order by e.ord desc)
  from jsonb_array_elements(gc_t.changes()) with ordinality as e(c, ord) where e.c ->> 'field' = p_field
$$;
create function gc_t.day(p_offset integer) returns text language sql stable as $$
  select to_char((now() at time zone 'Asia/Bangkok')::date + p_offset, 'YYYY-MM-DD')
$$;
create function gc_t.ot(p_group text, p_date text, p_hours numeric, p_reason text default 'ลูกค้าเร่งของ') returns jsonb language sql volatile as $$
  select public.app_gantt_capacity_save('overtime', jsonb_build_object('groupId', p_group, 'date', p_date, 'hours', p_hours), p_reason)
$$;
grant execute on all functions in schema gc_t to authenticated;

-- 3. ปฏิเสธ: ไม่มี session · นอกโหมดทดสอบ · lab-only · ตารางตรง ------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_capacity() $$, 'AUTH_REQUIRED', 'reading capacity requires a session');
select throws_ok($$ select public.app_gantt_capacity_save('group', '{"dept":"GR","name":"ไม่มีบัญชี","units":1}'::jsonb, 'ไม่มีบัญชี') $$, 'AUTH_REQUIRED',
  'saving capacity requires a session');

select set_config('request.jwt.claims', '{"sub":"8f710000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_capacity() $$, 'BOM_TEST_MODE_ONLY', 'a real planner cannot read capacity while BOM is test mode only');
select throws_ok($$ select public.app_gantt_capacity_save('group', '{"dept":"GR","name":"ใช้งานจริง","units":1}'::jsonb, 'ใช้งานจริง') $$, 'BOM_TEST_MODE_ONLY',
  'nor save it');
select throws_ok('select count(*) from public.bom_machine_groups', '42501', null, 'clients cannot read the group table directly');
select throws_ok('select count(*) from public.bom_item_machine_groups', '42501', null, 'clients cannot read the item default table directly');
select throws_ok('select count(*) from public.bom_group_overtime', '42501', null, 'clients cannot read the overtime table directly');
select throws_ok($$ insert into public.bom_machine_groups (dept, name, units) values ('GR', 'ปลอม', 1) $$, '42501', null, 'clients cannot write groups directly');
select throws_ok($$ update public.bom_group_overtime set hours = 8 $$, '42501', null, 'clients cannot write overtime directly');
select throws_ok($$ delete from public.bom_item_machine_groups $$, '42501', null, 'clients cannot delete item defaults directly');

select set_config('request.jwt.claims', '{"sub":"8f710000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_capacity() $$, 'LAB_ONLY_ACCOUNT', 'a lab-only account cannot read capacity');
select throws_ok($$ select public.app_gantt_capacity_save('group', '{"dept":"GR","name":"แล็บ","units":1}'::jsonb, 'แล็บ') $$, 'LAB_ONLY_ACCOUNT', 'nor save it');

select set_config('request.jwt.claims', '{"sub":"8f710000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_gantt_capacity() $$, 'BOM_TEST_MODE_ONLY', 'an admin outside test mode cannot read capacity');
select throws_ok($$ select public.app_gantt_capacity_save('group', '{"dept":"GR","name":"นอกโหมดทดสอบ","units":1}'::jsonb, 'นอกโหมดทดสอบ') $$, 'BOM_TEST_MODE_ONLY',
  'nor save it');

-- 4. ผู้อ่าน / ผู้ที่แก้ไม่ได้ (โหมดทดสอบ) -----------------------------------------------------------------
-- ฝ่ายขาย (เฟส 4 M1 · 20270127010000): อ่านกำลังการผลิตเพื่อวันเสร็จคาดการณ์ ไม่มีรายการเครื่อง ไม่มีสิทธิ์แก้
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select is(public.app_gantt_capacity(), '{"groups":[],"items":[],"overtime":[],"machines":[],"rights":{"pp":false,"all":false,"depts":[]}}'::jsonb,
  'SA staff read capacity with no machines and no right to edit');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"ฝ่ายขาย","units":1}'::jsonb) $$, 'BOM_FORBIDDEN', 'but SA staff cannot save it');

select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select is(public.app_gantt_capacity(), '{"groups":[],"items":[],"overtime":[],"machines":[],"rights":{"pp":false,"all":false,"depts":[]}}'::jsonb,
  'GR staff read empty capacity with no machines and no right to edit; the real group is not listed');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"พนักงาน","units":1}'::jsonb) $$, 'BOM_FORBIDDEN', 'GR staff cannot create a group');
select throws_ok($$ select gc_t.ot(gen_random_uuid()::text, gc_t.day(1), 2) $$, 'BOM_FORBIDDEN', 'nor add overtime');

select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":false,"all":false,"depts":["PK"]}'::jsonb, 'the PK manager may edit PK only');
select ok(not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m where m ->> 'dept' <> 'PK'),
  'and gets PK machines only');

-- 5. หัวหน้าแผนก GR ------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":false,"all":false,"depts":["GR"]}'::jsonb, 'the GR assistant manager may edit GR only');
select is((select string_agg(m ->> 'code', ',' order by m ->> 'code') from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m where m ->> 'code' like 'ZZGC-%'),
  'ZZGC-GR-1,ZZGC-GR-2,ZZGC-GR-3', 'the GR head gets active GR machines only (no inactive, placeholder, RB or MT machine)');
select ok(not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m where m ->> 'dept' <> 'GR'),
  'every machine listed is a GR machine');
select ok(not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m, jsonb_object_keys(m) k where k not in ('id', 'code', 'name', 'dept')),
  'a machine row has id, code, name and dept only');

-- 5.1 คำขอที่ไม่ถูกต้อง / ไม่มีสิทธิ์
select throws_ok($$ select gc_t.csave('group', '{"dept":"RB","name":"ไลน์อบ","units":1}'::jsonb) $$, 'BOM_FORBIDDEN', 'the GR head cannot create an RB group');
select throws_ok($$ select gc_t.csave('item_group', '{"dept":"RB","itemCode":"GC-I4","groupId":null}'::jsonb) $$, 'BOM_FORBIDDEN', 'nor set an RB item default');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":1}'::jsonb, '') $$, 'GANTT_REASON_REQUIRED', 'an empty reason is refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":1}'::jsonb, '  ab  ') $$, 'GANTT_REASON_REQUIRED',
  'a reason shorter than three characters after trimming is refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":1}'::jsonb, repeat('ก', 501)) $$, 'GANTT_REASON_REQUIRED', 'a reason over 500 characters is refused');
select throws_ok($$ select gc_t.csave('machine', '{"dept":"GR","name":"เจียร์","units":1}'::jsonb) $$, 'GANTT_INVALID', 'an unknown kind is refused');
select throws_ok($$ select gc_t.csave(null, '{"dept":"GR","name":"เจียร์","units":1}'::jsonb) $$, 'GANTT_INVALID', 'a missing kind is refused');
select throws_ok($$ select gc_t.csave('group', '[]'::jsonb) $$, 'GANTT_INVALID', 'the payload must be an object');
select throws_ok($$ select gc_t.csave('group', null) $$, 'GANTT_INVALID', 'a missing payload is refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"ST","name":"เจียร์","units":1}'::jsonb) $$, 'GANTT_INVALID', 'a department without a queue is refused');
select throws_ok($$ select gc_t.csave('group', '{"name":"เจียร์","units":1}'::jsonb) $$, 'GANTT_INVALID', 'a new group needs a department');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"","units":1}'::jsonb) $$, 'GANTT_INVALID', 'an empty name is refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"   ","units":1}'::jsonb) $$, 'GANTT_INVALID', 'a blank name is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', repeat('ก', 81), 'units', 1)) $$, 'GANTT_INVALID', 'a name over 80 characters is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', E'เจียร์\nสองบรรทัด', 'units', 1)) $$, 'GANTT_INVALID', 'a name with a control character is refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":5,"units":1}'::jsonb) $$, 'GANTT_INVALID', 'the name must be text');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์', 'machineIds', jsonb_build_array(current_setting('test.m_rb1')))) $$, 'GANTT_INVALID',
  'a machine of another department is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์', 'machineIds', jsonb_build_array(current_setting('test.m_mt1')))) $$, 'GANTT_INVALID',
  'a machine of a department without a queue is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์', 'machineIds', jsonb_build_array(current_setting('test.m_gr1'), current_setting('test.m_groff')))) $$,
  'GANTT_INVALID', 'an inactive machine is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์', 'machineIds', jsonb_build_array(current_setting('test.m_grph')))) $$, 'GANTT_INVALID',
  'a placeholder machine row is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์', 'machineIds', jsonb_build_array(current_setting('test.m_gr1'), current_setting('test.m_gr1')))) $$,
  'GANTT_INVALID', 'a machine given twice is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์', 'machineIds', jsonb_build_array(gen_random_uuid()::text))) $$, 'GANTT_INVALID',
  'an unknown machine is refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","machineIds":["M-1"]}'::jsonb) $$, 'GANTT_INVALID', 'a machine id must be a uuid');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์', 'machineIds', current_setting('test.m_gr1'))) $$, 'GANTT_INVALID',
  'machine ids must be a list');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":0}'::jsonb) $$, 'GANTT_INVALID', 'zero units are refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":201}'::jsonb) $$, 'GANTT_INVALID', 'more than 200 units are refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":2.5}'::jsonb) $$, 'GANTT_INVALID', 'units must be whole');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":"3"}'::jsonb) $$, 'GANTT_INVALID', 'units must be a number');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","machineIds":[]}'::jsonb) $$, 'GANTT_INVALID', 'no machine and no count is refused');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":1,"active":"yes"}'::jsonb) $$, 'GANTT_INVALID', 'active must be true or false');
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":"เจียร์","units":1,"sort":-1}'::jsonb) $$, 'GANTT_INVALID', 'a negative sort is refused');
select throws_ok($$ select gc_t.csave('group', '{"id":"not-a-uuid","dept":"GR","name":"เจียร์","units":1}'::jsonb) $$, 'GANTT_INVALID', 'a group id must be a uuid');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('id', gen_random_uuid(), 'dept', 'GR', 'name', 'เจียร์', 'units', 1)) $$, 'GANTT_INVALID',
  'an unknown group id is refused');
select is(public.app_gantt_capacity() -> 'groups', '[]'::jsonb, 'nothing was written by the refused saves');

-- 5.2 สร้างกลุ่ม: เลือกเครื่อง (จำนวน = จำนวนเครื่อง · ไม่อ่าน units ที่ส่ง) และพิมพ์จำนวน
select ok(gc_t.csave('group', jsonb_build_object('dept', 'GR', 'name', 'เจียร์ออโต้', 'machineIds', jsonb_build_array(current_setting('test.m_gr2'), current_setting('test.m_gr1')),
                                                 'units', 99), 'ตั้งกลุ่มเครื่องเจียร์') -> 'groups' @> '[{"name":"เจียร์ออโต้","units":2}]'::jsonb,
  'the GR head creates a group from two machines and the answer is the new capacity');
select set_config('test.g_auto', gc_t.grp('เจียร์ออโต้') ->> 'id', true);
select is(gc_t.grp('เจียร์ออโต้') - 'id', jsonb_build_object('dept', 'GR', 'name', 'เจียร์ออโต้', 'units', 2, 'active', true, 'sort', 1,
            'machineIds', (select jsonb_agg(u.mid order by u.mid) from unnest(array[current_setting('test.m_gr1')::uuid, current_setting('test.m_gr2')::uuid]) as u(mid))),
  'the group has the agreed shape: two units from the two machines, active, first in the department');
select ok(gc_t.csave('group', '{"dept":"GR","name":"  เจียร์บอล-ถ้วย  ","units":3}'::jsonb, 'ตั้งกลุ่มเครื่องเจียร์') -> 'groups' @> '[{"name":"เจียร์บอล-ถ้วย","units":3,"machineIds":[],"sort":2}]'::jsonb,
  'a group without machines keeps the typed count; the name is trimmed and the group goes last');
select set_config('test.g_ball', gc_t.grp('เจียร์บอล-ถ้วย') ->> 'id', true);
select throws_ok($$ select gc_t.csave('group', '{"dept":"GR","name":" เจียร์ออโต้ ","units":1}'::jsonb) $$, 'GANTT_INVALID', 'a second active group with the same name is refused');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('id', current_setting('test.g_auto'), 'dept', 'RB', 'name', 'เจียร์ออโต้', 'units', 1)) $$, 'GANTT_INVALID',
  'a group cannot move to another department');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('id', current_setting('test.g_auto'), 'name', 'เจียร์บอล-ถ้วย', 'units', 1)) $$, 'GANTT_INVALID',
  'nor take the name of another active group');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('id', current_setting('test.g_auto'), 'name', 'เจียร์ออโต้',
                                                                   'machineIds', jsonb_build_array(current_setting('test.m_gr1'), current_setting('test.m_gr2')))) $$, 'GANTT_NO_CHANGE',
  'the same machines in another order are no change');
select ok(gc_t.csave('group', jsonb_build_object('id', current_setting('test.g_auto'), 'name', 'เจียร์ออโต้',
                                                 'machineIds', jsonb_build_array(current_setting('test.m_gr1'), current_setting('test.m_gr2'), current_setting('test.m_gr3'))),
                     'เพิ่มเครื่องที่ 3') -> 'groups' @> jsonb_build_array(jsonb_build_object('id', current_setting('test.g_auto'), 'units', 3, 'active', true, 'sort', 1)),
  'the head adds a third machine; units follow and the sort is kept');
select is(gc_t.hist('group'), 'เจียร์ออโต้:null>2 เครื่อง,เจียร์บอล-ถ้วย:null>3 เครื่อง,เจียร์ออโต้:2 เครื่อง>3 เครื่อง',
  'one group history row per accepted save: name, then the unit summary before and after');
select ok((select bool_and(c ->> 'jobId' = '' and c ->> 'orderId' = '' and c ->> 'dept' = 'GR' and c ->> 'by' = current_setting('test.n_sbx_gr_amgr'))
           from jsonb_array_elements(gc_t.changes()) c where c ->> 'field' = 'group'),
  'group history rows name no job, belong to GR and name the head');

-- 5.3 ค่าตั้งต้นกลุ่มเครื่องของชิ้น
select ok(gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I1', 'groupId', current_setting('test.g_auto')), 'ชิ้นนี้เจียร์ออโต้')
            -> 'items' @> jsonb_build_array(jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I1', 'groupId', current_setting('test.g_auto'))),
  'the head sets the default group of an item');
select throws_ok($$ select gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', ' GC-I1 ', 'groupId', current_setting('test.g_auto'))) $$, 'GANTT_NO_CHANGE',
  'the same group again (code trimmed) is no change');
select throws_ok($$ select gc_t.csave('item_group', '{"dept":"GR","itemCode":"GC-I2","groupId":null}'::jsonb) $$, 'GANTT_NO_CHANGE', 'clearing an item without a default is no change');
select throws_ok($$ select gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', '', 'groupId', current_setting('test.g_auto'))) $$, 'GANTT_INVALID', 'an empty item code is refused');
select throws_ok($$ select gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', repeat('X', 61), 'groupId', current_setting('test.g_auto'))) $$, 'GANTT_INVALID',
  'an item code over 60 characters is refused');
select throws_ok($$ select gc_t.csave('item_group', '{"dept":"GR","itemCode":"GC-I2","groupId":"x"}'::jsonb) $$, 'GANTT_INVALID', 'a group id must be a uuid');
select throws_ok($$ select gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I2', 'groupId', gen_random_uuid())) $$, 'GANTT_INVALID', 'an unknown group is refused');
select throws_ok($$ select gc_t.csave('item_group', jsonb_build_object('dept', 'PK', 'itemCode', 'GC-I2', 'groupId', current_setting('test.g_auto'))) $$, 'BOM_FORBIDDEN',
  'the GR head cannot set a PK item default');
select ok(gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I1', 'groupId', current_setting('test.g_ball')), 'ย้ายไปเจียร์บอล') -> 'items'
            @> jsonb_build_array(jsonb_build_object('itemCode', 'GC-I1', 'groupId', current_setting('test.g_ball'))),
  'the head moves the item to another group');
select is(jsonb_array_length(gc_t.csave('item_group', '{"dept":"GR","itemCode":"GC-I1","groupId":null}'::jsonb, 'ไม่มีกลุ่มตายตัว') -> 'items'), 0,
  'and clears it');
select ok(gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I2', 'groupId', current_setting('test.g_auto')), 'ชิ้นนี้เจียร์ออโต้') -> 'items'
            = jsonb_build_array(jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I2', 'groupId', current_setting('test.g_auto'))),
  'items lists the defaults of the caller''s mode');
select is(gc_t.hist('item_group'), 'GC-I1:null>เจียร์ออโต้,GC-I1:เจียร์ออโต้>เจียร์บอล-ถ้วย,GC-I1:เจียร์บอล-ถ้วย>null,GC-I2:null>เจียร์ออโต้',
  'item default history: item code, then the group names before and after');

-- 5.4 OT: วันทำงานไม่เกิน 6 · วันอาทิตย์ / วันหยุดไม่เกิน 8 · ทีละ 0.5 · วันนี้ - 7 ถึงวันนี้ + 366 · 0 = ลบ
select ok(gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 6) -> 'overtime'
            @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_auto'), 'date', current_setting('test.workday'), 'hours', 6, 'reason', 'ลูกค้าเร่งของ')),
  'the head adds six hours of overtime on a working day');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 6.5) $$, 'GANTT_INVALID', 'more than six hours on a working day is refused');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 0.3) $$, 'GANTT_INVALID', 'overtime goes in half hours');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), -1) $$, 'GANTT_INVALID', 'negative hours are refused');
select throws_ok($$ select gc_t.csave('overtime', jsonb_build_object('groupId', current_setting('test.g_auto'), 'date', current_setting('test.workday'), 'hours', '2')) $$, 'GANTT_INVALID',
  'hours must be a number');
select throws_ok($$ select gc_t.csave('overtime', jsonb_build_object('groupId', current_setting('test.g_auto'), 'date', current_setting('test.workday'))) $$, 'GANTT_INVALID',
  'hours are required');
select ok(gc_t.ot(current_setting('test.g_auto'), current_setting('test.sunday'), 8) -> 'overtime' @> jsonb_build_array(jsonb_build_object('date', current_setting('test.sunday'), 'hours', 8)),
  'up to eight hours on a Sunday');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), current_setting('test.sunday'), 8.5) $$, 'GANTT_INVALID', 'but not more');
select ok(gc_t.ot(current_setting('test.g_auto'), current_setting('test.holiday'), 7.5) -> 'overtime' @> jsonb_build_array(jsonb_build_object('date', current_setting('test.holiday'), 'hours', 7.5)),
  'a company holiday on a weekday counts as a day off (7.5 hours accepted)');
select ok(gc_t.ot(current_setting('test.g_auto'), gc_t.day(-7), 2) -> 'overtime' @> jsonb_build_array(jsonb_build_object('date', gc_t.day(-7), 'hours', 2)),
  'overtime a week back is accepted');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), gc_t.day(-8), 2) $$, 'GANTT_INVALID', 'more than a week back is refused');
select ok(gc_t.ot(current_setting('test.g_auto'), gc_t.day(366), 1) -> 'overtime' @> jsonb_build_array(jsonb_build_object('date', gc_t.day(366), 'hours', 1)),
  'overtime 366 days ahead is accepted');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), gc_t.day(367), 1) $$, 'GANTT_INVALID', 'further ahead is refused');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), '2027-02-30', 1) $$, 'GANTT_INVALID', 'a day that does not exist is refused');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), 'tomorrow', 1) $$, 'GANTT_INVALID', 'a date must be YYYY-MM-DD');
select throws_ok($$ select gc_t.ot(gen_random_uuid()::text, current_setting('test.workday'), 1) $$, 'GANTT_INVALID', 'an unknown group is refused');
select throws_ok($$ select gc_t.csave('overtime', jsonb_build_object('date', current_setting('test.workday'), 'hours', 1)) $$, 'GANTT_INVALID', 'a group is required');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 6) $$, 'GANTT_NO_CHANGE', 'the same hours again are no change');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 4, 'ab') $$, 'GANTT_REASON_REQUIRED', 'overtime needs a reason');
select ok(gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 4, 'ลดเหลือสี่ชั่วโมง') -> 'overtime'
            @> jsonb_build_array(jsonb_build_object('date', current_setting('test.workday'), 'hours', 4, 'reason', 'ลดเหลือสี่ชั่วโมง')),
  'the head changes the hours; the row keeps the latest reason');
select ok(not (gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 0, 'ยกเลิก OT') -> 'overtime'
                 @> jsonb_build_array(jsonb_build_object('date', current_setting('test.workday')))),
  'zero hours remove the overtime');
select throws_ok($$ select gc_t.ot(current_setting('test.g_auto'), current_setting('test.workday'), 0) $$, 'GANTT_NO_CHANGE', 'removing overtime that does not exist is no change');
select is(gc_t.hist('overtime'),
  'เจียร์ออโต้ · ' || current_setting('test.workday') || ':null>6,เจียร์ออโต้ · ' || current_setting('test.sunday') || ':null>8,'
  || 'เจียร์ออโต้ · ' || current_setting('test.holiday') || ':null>7.5,เจียร์ออโต้ · ' || gc_t.day(-7) || ':null>2,'
  || 'เจียร์ออโต้ · ' || gc_t.day(366) || ':null>1,เจียร์ออโต้ · ' || current_setting('test.workday') || ':6>4,'
  || 'เจียร์ออโต้ · ' || current_setting('test.workday') || ':4>null',
  'overtime history: group and date, then the hours before and after');

-- 6. ผู้จัดการโรงงาน: ทุกแผนก · ปิดใช้กลุ่ม (ฝ่ายวางแผนไม่แก้กลุ่มเครื่องตั้งแต่ 20270126010000) ------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":true,"all":true,"depts":["RB","GR","PT","BG","PK"]}'::jsonb, 'the factory manager may edit every department');
select is((select string_agg(m ->> 'code', ',' order by m ->> 'code') from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m where m ->> 'code' like 'ZZGC-%'),
  'ZZGC-GR-1,ZZGC-GR-2,ZZGC-GR-3,ZZGC-RB-1', 'the factory manager gets the active machines of every department with a queue (not MT)');
select ok(not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m where m ->> 'dept' not in ('RB', 'GR', 'PT', 'BG', 'PK')),
  'no machine of another department is listed');
select ok(gc_t.csave('group', jsonb_build_object('dept', 'RB', 'name', 'ไลน์อบ Oven', 'machineIds', jsonb_build_array(current_setting('test.m_rb1'))), 'ตั้งไลน์อบ')
            -> 'groups' @> '[{"dept":"RB","name":"ไลน์อบ Oven","units":1,"sort":1}]'::jsonb,
  'the factory manager creates an RB group');
select set_config('test.g_oven', gc_t.grp('ไลน์อบ Oven') ->> 'id', true);
select is((select string_agg((g ->> 'dept') || ':' || (g ->> 'name'), ',' order by e.ord) from jsonb_array_elements(public.app_gantt_capacity() -> 'groups') with ordinality as e(g, ord)),
  'RB:ไลน์อบ Oven,GR:เจียร์ออโต้,GR:เจียร์บอล-ถ้วย', 'groups come in department order, then sort; the real group is not listed');
select throws_ok($$ select gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I3', 'groupId', current_setting('test.g_oven'))) $$, 'GANTT_INVALID',
  'an item default must use a group of the same department');
select ok(gc_t.csave('group', jsonb_build_object('id', current_setting('test.g_ball'), 'name', 'เจียร์บอล-ถ้วย', 'units', 3, 'active', false), 'เครื่องย้ายไปไลน์อื่น')
            -> 'groups' @> jsonb_build_array(jsonb_build_object('id', current_setting('test.g_ball'), 'active', false, 'units', 3)),
  'the factory manager deactivates a group; it stays listed');
select throws_ok($$ select gc_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GC-I3', 'groupId', current_setting('test.g_ball'))) $$, 'GANTT_INVALID',
  'an inactive group cannot become an item default');
select throws_ok($$ select gc_t.ot(current_setting('test.g_ball'), current_setting('test.workday'), 2) $$, 'GANTT_INVALID', 'nor get overtime');
select ok(gc_t.csave('group', '{"dept":"GR","name":"เจียร์บอล-ถ้วย","units":1}'::jsonb, 'ตั้งกลุ่มใหม่ชื่อเดิม') -> 'groups' @> '[{"name":"เจียร์บอล-ถ้วย","units":1,"active":true,"sort":3}]'::jsonb,
  'the name of an inactive group can be used again');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('id', current_setting('test.g_ball'), 'name', 'เจียร์บอล-ถ้วย', 'units', 3, 'active', true)) $$, 'GANTT_INVALID',
  'and the old group cannot come back under the same name while the new one is active');

-- หัวหน้าแผนก GR แก้กลุ่ม / OT ของ RB ไม่ได้
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select gc_t.ot(current_setting('test.g_oven'), current_setting('test.workday'), 2) $$, 'BOM_FORBIDDEN', 'the GR head cannot add overtime to an RB group');
select throws_ok($$ select gc_t.csave('group', jsonb_build_object('id', current_setting('test.g_oven'), 'name', 'ไลน์อบ Oven', 'units', 2)) $$, 'BOM_FORBIDDEN',
  'nor edit an RB group');

-- 7. กลุ่มเครื่องของงาน (app_gantt_save · machineGroup) ------------------------------------------------------
select is(array_to_string(gc_t.queue('GR'), ','), 'CJ-1,CJ-2', 'the GR queue holds the two jobs not yet started');
select is(gc_t.save('GR', 'CJ-1', jsonb_build_object('machineGroup', current_setting('test.g_auto'))), '{"version":1}'::jsonb,
  'the GR head sets the machine group of a queued job');
select is(gc_t.plan('CJ-1'), jsonb_build_object('jobId', 'CJ-1', 'dept', 'GR', 'rank', 1, 'startNotBefore', null, 'urgent', false, 'locked', false,
                                                'machineGroupId', current_setting('test.g_auto'), 'manualDays', null),
  'the plan row carries the machine group');
select is(gc_t.hist('machine_group'), 'CJ-1:null>เจียร์ออโต้', 'the history names the job and the group names');
select ok((select bool_and(c -> 'subject' = 'null'::jsonb and c ->> 'orderId' = 'GC-PI-1' and c ->> 'reason' = 'ตั้งกลุ่มเครื่องตามแบบงาน')
           from jsonb_array_elements(gc_t.changes()) c where c ->> 'field' = 'machine_group'),
  'a job history row has no subject and names the order');
select throws_ok($$ select gc_t.save('GR', 'CJ-1', jsonb_build_object('machineGroup', current_setting('test.g_auto'))) $$, 'GANTT_NO_CHANGE', 'the same group again is no change');
select throws_ok($$ select gc_t.save('GR', 'CJ-2', jsonb_build_object('machineGroup', current_setting('test.g_oven'))) $$, 'GANTT_INVALID', 'a group of another department is refused');
select throws_ok($$ select gc_t.save('GR', 'CJ-2', jsonb_build_object('machineGroup', current_setting('test.g_ball'))) $$, 'GANTT_INVALID', 'an inactive group is refused');
select throws_ok($$ select gc_t.save('GR', 'CJ-2', jsonb_build_object('machineGroup', gen_random_uuid())) $$, 'GANTT_INVALID', 'an unknown group is refused');
select throws_ok($$ select gc_t.save('GR', 'CJ-2', '{"machineGroup":"เจียร์ออโต้"}'::jsonb) $$, 'GANTT_INVALID', 'a group name is not a group id');
select throws_ok($$ select gc_t.save('GR', 'CJ-2', '{"machineGroup":5}'::jsonb) $$, 'GANTT_INVALID', 'a number is not a group id');
select throws_ok($$ select gc_t.save('GR', 'CJ-3', jsonb_build_object('machineGroup', current_setting('test.g_auto'))) $$, 'GANTT_STARTED', 'a started job cannot get a group');
select throws_ok($$ select gc_t.save('RB', 'CR-1', jsonb_build_object('machineGroup', current_setting('test.g_oven'))) $$, 'BOM_FORBIDDEN', 'the GR head cannot set an RB job');
select is(gc_t.ver('GR'), 1::bigint, 'the refused saves did not move the version');

select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(gc_t.save('RB', 'CR-1', jsonb_build_object('machineGroup', current_setting('test.g_oven')), 'อบในไลน์ Oven'), '{"version":1}'::jsonb, 'the factory manager sets an RB job');
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(gc_t.save('GR', 'CJ-2', '{"locked":true}'::jsonb, 'ล็อกตามวันส่ง'), '{"version":2}'::jsonb, 'the planner locks CJ-2');
select throws_ok($$ select gc_t.save('GR', 'CJ-2', jsonb_build_object('machineGroup', current_setting('test.g_auto'))) $$, 'BOM_FORBIDDEN',
  'the planner cannot change the machine group of a job (20270126010000)');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(gc_t.save('GR', 'CJ-1', '{"machineGroup":null}'::jsonb, 'กลับไปตามค่าตั้งต้น'), '{"version":3}'::jsonb, 'the head clears the group of an unlocked job');
select is(gc_t.plan('CJ-1') -> 'machineGroupId', 'null'::jsonb, 'the job follows the item default again');
select is(gc_t.save('GR', 'CJ-2', jsonb_build_object('machineGroup', current_setting('test.g_auto')), 'ล็อกแล้วแต่ย้ายเครื่อง'), '{"version":4}'::jsonb,
  'the head may set the group of a job the planner locked (the lock guards the queue position only)');
select is(gc_t.hist('machine_group'), 'CJ-1:null>เจียร์ออโต้,CR-1:null>ไลน์อบ Oven,CJ-1:เจียร์ออโต้>null,CJ-2:null>เจียร์ออโต้',
  'each accepted change of a job group writes one row');

-- 8. คำตอบและประวัติรวม --------------------------------------------------------------------------------------
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(public.app_gantt_capacity()) k), 'groups,items,machines,overtime,rights',
  'the capacity answer has the agreed keys');
select ok(not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'groups') g, jsonb_object_keys(g) k
                      where k not in ('id', 'dept', 'name', 'units', 'machineIds', 'active', 'sort'))
          and not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'items') g, jsonb_object_keys(g) k where k not in ('dept', 'itemCode', 'groupId'))
          and not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'overtime') g, jsonb_object_keys(g) k where k not in ('groupId', 'date', 'hours', 'reason')),
  'group, item and overtime rows carry the agreed keys only');
select ok((select bool_and(case when c ->> 'field' in ('group', 'item_group', 'overtime')
                                then c ->> 'jobId' = '' and c ->> 'orderId' = '' and coalesce(c ->> 'subject', '') <> ''
                                else c ->> 'jobId' <> '' and c ? 'subject' and c -> 'subject' = 'null'::jsonb end)
           from jsonb_array_elements(gc_t.changes()) c),
  'capacity rows have a subject and no job; job rows have a job and a null subject');
select is(jsonb_array_length(gc_t.changes()), 22, 'the history has every accepted save (6 group + 4 item default + 7 overtime + 4 job group + 1 lock rows)');
-- OT เก่ากว่า 35 วันไม่ส่ง (ใส่ตรงด้วยสิทธิ์เจ้าของตาราง)
reset role;
insert into public.bom_group_overtime (is_test, group_id, work_date, hours, reason)
values (true, current_setting('test.g_auto')::uuid, (now() at time zone 'Asia/Bangkok')::date - 36, 2, 'OT เก่า'),
       (true, current_setting('test.g_auto')::uuid, (now() at time zone 'Asia/Bangkok')::date - 35, 3, 'OT เก่าแต่ยังส่ง');
-- กลุ่มของงานต้องเป็นแผนกเดียวกับงาน (FK) · ลบกลุ่ม = งานกลับไปตามค่าตั้งต้น
select throws_ok($$ update public.bom_job_plans p set machine_group_id = current_setting('test.g_auto')::uuid
                    from public.bom_jobs j where j.id = p.job_pk and j.is_test and p.is_test and j.job_no = 'CR-1' $$, '23503', null,
  'a job plan cannot point at a group of another department');
set local role authenticated;
select is((select string_agg((o ->> 'date') || '=' || (o ->> 'hours'), ',' order by o ->> 'date') from jsonb_array_elements(public.app_gantt_capacity() -> 'overtime') o
           where o ->> 'date' < gc_t.day(-30)),
  gc_t.day(-35) || '=3', 'overtime from 35 days back is listed; older is not');

-- 9. ล้างข้อมูลทดสอบ: ตารางกำลังการผลิตของโหมดทดสอบว่าง ข้อมูลจริงอยู่ครบ ---------------------------------------
select lives_ok($$ select public.app_sandbox_purge_bom() $$, 'the admin purges the BOM test data');
reset role;
select is((select count(*)::integer from public.bom_machine_groups where is_test) + (select count(*)::integer from public.bom_item_machine_groups where is_test)
          + (select count(*)::integer from public.bom_group_overtime where is_test) + (select count(*)::integer from public.bom_plan_changes where is_test), 0,
  'no test capacity row or history is left after the purge');
select is((select count(*)::integer from public.bom_machine_groups where not is_test), 1, 'the real group survives the purge');
select is((select count(*)::integer from public.machines where code like 'ZZGC-%'), 7, 'the machine register is not touched');

select * from finish();
rollback;
