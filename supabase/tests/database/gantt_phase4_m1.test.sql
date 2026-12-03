-- แผนผลิต (Gantt) เฟส 4 ขั้น M1 (20270127010000_gantt_phase4_m1.sql)
--   ฝ่ายขาย (private.bom_can_sell) อ่าน app_gantt_plan / app_gantt_capacity / app_gantt_rb_rates ได้ เพื่อแสดงวันเสร็จคาดการณ์ของใบ
--   แต่ไม่เห็นประวัติ (changes = []) เหตุผลของ OT หรือรายการเครื่อง และไม่มีสิทธิ์แก้ (rights ว่างทั้งหมด · บันทึก = BOM_FORBIDDEN)
--   พนักงานที่ไม่ใช่ผู้อ่าน BOM และไม่ใช่ฝ่ายขาย ยังถูกปฏิเสธ · ผู้จัดการทั่วไปแก้กลุ่มเครื่อง ค่าตั้งต้นของชิ้น และ OT ได้ทุกแผนก
--   (ตารางสิทธิ์เครื่องจักรครบชุดอยู่ใน gantt_machine_rights.test.sql)
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ของฟังก์ชัน -----------------------------------------------------------------------------
select is((select count(*)::integer from pg_proc p
           where p.oid in ('public.app_gantt_plan()'::regprocedure, 'public.app_gantt_capacity()'::regprocedure, 'public.app_gantt_rb_rates()'::regprocedure,
                           'private.gantt_machine_writer(public.employees,text)'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 4,
  'the replaced functions are security definer with an empty search_path');
select ok(not exists (
    select 1 from unnest(array['public.app_gantt_plan()', 'public.app_gantt_capacity()', 'public.app_gantt_rb_rates()']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'the read RPCs are for authenticated only (anon is still denied)');
select ok(not has_function_privilege('anon', 'private.gantt_machine_writer(public.employees,text)', 'execute')
          and not has_function_privilege('authenticated', 'private.gantt_machine_writer(public.employees,text)', 'execute'),
  'clients cannot call the machine writer helper');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f730000-0000-0000-0000-000000000001', 'gp4-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f730000-0000-0000-0000-000000000101', 'GP4-ADMIN', 'Gp4', 'Admin', 'gp4-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f730000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
create schema gp4_t;
grant usage on schema gp4_t to authenticated;
create function gp4_t.emp(p_no text) returns public.employees language sql stable as $$ select e.* from public.employees e where e.employee_no = p_no $$;
select ok(private.bom_can_sell(gp4_t.emp('SBX-SA-STAFF')) and not private.bom_can_read(gp4_t.emp('SBX-SA-STAFF'))
          and not private.bom_can_sell(gp4_t.emp('SBX-IT-STAFF')) and not private.bom_can_read(gp4_t.emp('SBX-IT-STAFF'))
          and private.bom_can_read(gp4_t.emp('SBX-GR-AMGR')) and private.bom_can_plan_orders(gp4_t.emp('SBX-PP-STAFF'))
          and private.gantt_machine_writer(gp4_t.emp('SBX-MGT-GM'), 'RB') and private.gantt_machine_writer(gp4_t.emp('SBX-MGT-GM'), 'PK')
          and not private.gantt_machine_writer(gp4_t.emp('SBX-MGT-GM'), 'ST'),
  'SA staff sell but do not read BOM · IT staff do neither · the GR head reads · PP staff plan · the general manager writes machine matters of every queue department');

-- วันทำงานถัดไป (OT)
select set_config('test.workday', (
  select to_char(x.d, 'YYYY-MM-DD') from generate_series(1, 20) g, lateral (select (now() at time zone 'Asia/Bangkok')::date + g as d) x
  where extract(isodow from x.d) <> 7 and not exists (select 1 from public.company_holidays h where h.holiday_date = x.d)
  order by x.d limit 1), true);

-- ชิ้นงาน ใบ งาน กลุ่มเครื่อง (โหมดทดสอบ) · GR = P4-1, P4-2 · PK = P4-3
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'P4-I' || g, 'FG', 'ชิ้นสาธิต ' || g, 'GR', 'pcs' from generate_series(1, 3) g;
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status)
select true, 'P4-PI-' || g, 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762400000000 + g * 100000000, 'released' from generate_series(1, 3) g;
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, 'queued'
from (values ('P4-1', 'GR', 'P4-I1', 'P4-PI-1'), ('P4-2', 'GR', 'P4-I2', 'P4-PI-2'), ('P4-3', 'PK', 'P4-I3', 'P4-PI-3')) v(job_no, dept, item, pi_no)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;
insert into public.bom_machine_groups (is_test, dept, name, units, sort) values
  (true, 'GR', 'เจียร์เฟสสี่', 1, 1), (true, 'PK', 'บรรจุเฟสสี่', 1, 1);
select set_config('test.g_gr', (select id::text from public.bom_machine_groups where is_test and name = 'เจียร์เฟสสี่'), true);
select set_config('test.g_pk', (select id::text from public.bom_machine_groups where is_test and name = 'บรรจุเฟสสี่'), true);

create function gp4_t.ver(p_dept text) returns bigint language sql stable as $$ select (public.app_gantt_plan() -> 'versions' ->> p_dept)::bigint $$;
create function gp4_t.queue(p_dept text) returns text[] language sql stable as $$
  select coalesce(array_agg(e.value order by e.ord), '{}'::text[]) from jsonb_array_elements_text(public.app_gantt_plan() -> 'queues' -> p_dept) with ordinality as e(value, ord)
$$;
create function gp4_t.save(p_dept text, p_job text, p_patch jsonb, p_reason text default 'จัดตามกำหนดส่ง') returns jsonb language sql volatile as $$
  select public.app_gantt_save(p_dept, gp4_t.ver(p_dept), gp4_t.queue(p_dept), p_job, p_patch, p_reason)
$$;
create function gp4_t.ot(p_group text, p_hours numeric) returns jsonb language sql volatile as $$
  select public.app_gantt_capacity_save('overtime', jsonb_build_object('groupId', p_group, 'date', current_setting('test.workday'), 'hours', p_hours), 'ลูกค้าเร่งของ')
$$;
grant execute on all functions in schema gp4_t to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f730000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 3. ข้อมูลที่ผู้อ่าน BOM สร้างไว้: ฝ่ายวางแผนล็อกงาน · หัวหน้า GR ตั้งค่าตั้งต้นของชิ้นและ OT พร้อมเหตุผล ------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(gp4_t.save('GR', 'P4-2', '{"locked":true}'::jsonb, 'ลูกค้ายืนยันวันรับของ'), '{"version":1}'::jsonb, 'the planner locks a GR job');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select ok(public.app_gantt_capacity_save('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'P4-I1', 'groupId', current_setting('test.g_gr')), 'ชิ้นนี้เจียร์เครื่องนี้')
            -> 'items' @> jsonb_build_array(jsonb_build_object('itemCode', 'P4-I1')),
  'the GR head sets a GR item default');
select ok(gp4_t.ot(current_setting('test.g_gr'), 2) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_gr'), 'reason', 'ลูกค้าเร่งของ')),
  'the GR head adds overtime and, as a BOM reader, sees its reason');
select ok(jsonb_array_length(public.app_gantt_plan() -> 'changes') >= 3, 'a BOM reader sees the change history');

-- 4. ฝ่ายขาย: อ่านได้ ไม่เห็นประวัติ / เหตุผล / เครื่อง · แก้ไม่ได้ ---------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select is(public.app_gantt_plan() -> 'queues' -> 'GR', '["P4-1","P4-2"]'::jsonb, 'SA staff read the GR queue the estimate is built from');
select ok(public.app_gantt_plan() -> 'plans' @> '[{"jobId":"P4-2","dept":"GR","locked":true}]'::jsonb, 'and the stored plan rows');
select is(public.app_gantt_plan() -> 'changes', '[]'::jsonb, 'but no change history (no reason, no name)');
select is(public.app_gantt_plan() -> 'rights', '{"pp":false,"depts":[],"machineDepts":[],"baseline":false}'::jsonb, 'and no right to edit any queue or job group');
select is(public.app_gantt_plan() -> 'versions' -> 'GR', '1'::jsonb, 'the versions are the same ones planners see');
select is(jsonb_array_length(public.app_gantt_capacity() -> 'groups'), 2, 'SA staff read the machine groups');
select ok(public.app_gantt_capacity() -> 'items' @> jsonb_build_array(jsonb_build_object('dept', 'GR', 'itemCode', 'P4-I1', 'groupId', current_setting('test.g_gr'))),
  'and the item defaults');
select is(public.app_gantt_capacity() -> 'overtime',
  jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_gr'), 'date', current_setting('test.workday'), 'hours', 2)),
  'and the overtime hours without the reason');
select is(public.app_gantt_capacity() -> 'machines', '[]'::jsonb, 'but no machine list');
select is(public.app_gantt_capacity() -> 'rights', '{"pp":false,"all":false,"depts":[]}'::jsonb, 'and no right to edit machine matters');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(public.app_gantt_rb_rates()) k), 'missing,rates',
  'SA staff read the RB minutes per kg (only rates and missing: no recipe, weight or price)');
select throws_ok($$ select gp4_t.save('GR', 'P4-1', '{"urgent":true}'::jsonb, 'ฝ่ายขายเร่งงาน') $$, 'BOM_FORBIDDEN', 'SA staff cannot save the plan');
select throws_ok($$ select public.app_gantt_save('GR', 1, array['P4-2', 'P4-1'], 'P4-1', null, 'ฝ่ายขายจัดคิว') $$, 'BOM_FORBIDDEN', 'nor reorder a queue');
select throws_ok($$ select public.app_gantt_capacity_save('group', '{"dept":"GR","name":"ฝ่ายขายตั้ง","units":1}'::jsonb, 'ฝ่ายขายตั้ง') $$, 'BOM_FORBIDDEN',
  'nor create a machine group');
select throws_ok($$ select gp4_t.ot(current_setting('test.g_gr'), 3) $$, 'BOM_FORBIDDEN', 'nor add overtime');

-- 5. พนักงานที่ไม่ใช่ผู้อ่าน BOM และไม่ใช่ฝ่ายขาย: ยังถูกปฏิเสธ --------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid);
select throws_ok($$ select public.app_gantt_plan() $$, 'BOM_FORBIDDEN', 'IT staff cannot read the plan');
select throws_ok($$ select public.app_gantt_capacity() $$, 'BOM_FORBIDDEN', 'nor capacity');
select throws_ok($$ select public.app_gantt_rb_rates() $$, 'BOM_FORBIDDEN', 'nor the RB rates');
select throws_ok($$ select public.app_gantt_capacity_save('group', '{"dept":"GR","name":"ไอทีตั้ง","units":1}'::jsonb, 'ไอทีตั้ง') $$, 'BOM_FORBIDDEN', 'nor save');

-- 6. ผู้จัดการทั่วไป: เรื่องเครื่องจักรทุกแผนก -----------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":true,"all":true,"depts":["RB","GR","PT","BG","PK"]}'::jsonb, 'the general manager edits machine matters of every department');
select is(public.app_gantt_plan() -> 'rights' -> 'machineDepts', '["RB","GR","PT","BG","PK"]'::jsonb, 'and every job group');
select ok(public.app_gantt_capacity_save('group', '{"dept":"PK","name":"บรรจุผู้จัดการทั่วไป","units":2}'::jsonb, 'เพิ่มโต๊ะบรรจุ') -> 'groups'
            @> '[{"dept":"PK","name":"บรรจุผู้จัดการทั่วไป","units":2}]'::jsonb,
  'the general manager creates a PK group');
select ok(public.app_gantt_capacity_save('item_group', jsonb_build_object('dept', 'PK', 'itemCode', 'P4-I3', 'groupId', current_setting('test.g_pk')), 'ชิ้นนี้บรรจุโต๊ะนี้')
            -> 'items' @> jsonb_build_array(jsonb_build_object('dept', 'PK', 'itemCode', 'P4-I3', 'groupId', current_setting('test.g_pk'))),
  'sets a PK item default');
select ok(gp4_t.ot(current_setting('test.g_pk'), 1.5) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_pk'), 'hours', 1.5)),
  'adds overtime to a PK group');
select is(gp4_t.save('GR', 'P4-1', jsonb_build_object('machineGroup', current_setting('test.g_gr')), 'ตามแบบงาน'), '{"version":2}'::jsonb, 'and sets the group of a GR job');
select ok((select c ->> 'by' = current_setting('test.n_sbx_mgt_gm') and c ->> 'to' = 'เจียร์เฟสสี่' from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c
           where c ->> 'field' = 'machine_group' and c ->> 'jobId' = 'P4-1' limit 1),
  'the job group change is in the history with the actor');

-- 7. ฝ่ายขายหลังการแก้: ยังไม่เห็นประวัติ ---------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_sa_staff')::uuid);
select ok(public.app_gantt_plan() -> 'plans' @> jsonb_build_array(jsonb_build_object('jobId', 'P4-1', 'machineGroupId', current_setting('test.g_gr'))),
  'SA staff see the job group the estimate uses');
select is(public.app_gantt_plan() -> 'changes', '[]'::jsonb, 'and still no history');
select ok(not exists (select 1 from jsonb_array_elements(public.app_gantt_capacity() -> 'overtime') o where o ? 'reason'),
  'and no overtime reason');

select * from finish();
rollback;
