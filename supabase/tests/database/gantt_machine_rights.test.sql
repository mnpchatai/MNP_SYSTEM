-- แผนผลิต (Gantt) เฟส 3.1 (20270126010000_gantt_machine_rights.sql): เรื่องเครื่องจักรเป็นของหัวหน้าแผนก ไม่ใช่ฝ่ายวางแผน
--   ผู้แก้กลุ่มเครื่องของแผนก D (private.gantt_machine_writer) = หัวหน้าแผนก D หรือ factory_manager / assistant_factory_manager / admin
--   + general_manager ตั้งแต่เฟส 4 M1 (20270127010000_gantt_phase4_m1.sql)
--   เรื่องเครื่องจักร = กลุ่มเครื่อง · ค่าตั้งต้นของชิ้น · OT (app_gantt_capacity_save) · กลุ่มเครื่องของงาน (machineGroup ของ app_gantt_save)
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธต่อบทบาท: หัวหน้าแผนก (แผนกตัวเอง / แผนกอื่น) · พนักงานฝ่ายวางแผน · ผู้จัดการโรงงาน · ผู้ช่วยผู้จัดการโรงงาน · admin
--   · ผู้จัดการทั่วไป (เฟส 4 M1: ผู้แก้เครื่องจักรทุกแผนก และยังจัดคิว / ล็อกได้) · พนักงาน · งานที่ฝ่ายวางแผนล็อก (หัวหน้าแผนกเปลี่ยนกลุ่มได้ ย้าย / แก้วันเริ่มไม่ได้)
--   · งานที่เริ่มแล้ว · รูปของ rights ใน app_gantt_capacity / app_gantt_plan · ตัวช่วยที่ client เรียกไม่ได้
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. ตัวช่วยและสิทธิ์ของมัน ---------------------------------------------------------------------------------
select ok(to_regprocedure('private.gantt_machine_writer(public.employees,text)') is not null, 'the machine writer helper exists');
select ok(not has_function_privilege('anon', 'private.gantt_machine_writer(public.employees,text)', 'execute')
          and not has_function_privilege('authenticated', 'private.gantt_machine_writer(public.employees,text)', 'execute'),
  'clients cannot call the machine writer helper');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'private.gantt_machine_writer(public.employees,text)'::regprocedure),
  'the helper is security definer with an empty search_path');
select ok(not private.bom_real_open(), 'BOM is still test mode only');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f720000-0000-0000-0000-000000000001', 'gmr-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f720000-0000-0000-0000-000000000101', 'GMR-ADMIN', 'Gmr', 'Admin', 'gmr-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f720000-0000-0000-0000-000000000001');
-- persona เพิ่ม: ผู้ดูแลระบบ (ไม่มี persona บทบาท admin ในชุดตั้งต้น)
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test) values
  ('SBX-ADMIN-GMR', 'ทดสอบ', 'ผู้ดูแลระบบ', 'sbx-admin-gmr@sandbox.local', 'ผู้ดูแลระบบ (ทดสอบ)',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), false, true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select is((select count(*)::integer from public.employees e join public.departments d on d.id = e.department_id join public.roles r on r.id = e.role_id
           where e.is_test and ((e.employee_no = 'SBX-GR-AMGR' and d.code = 'GR' and r.code = 'assistant_department_manager')
                                or (e.employee_no = 'SBX-PK-MGR' and d.code = 'PK' and r.code = 'department_manager')
                                or (e.employee_no = 'SBX-GR-STAFF' and d.code = 'GR' and r.code = 'staff')
                                or (e.employee_no = 'SBX-PP-STAFF' and d.code = 'PP' and r.code = 'staff')
                                or (e.employee_no = 'SBX-FT-FM' and r.code = 'factory_manager')
                                or (e.employee_no = 'SBX-FT-AFM' and r.code = 'assistant_factory_manager')
                                or (e.employee_no = 'SBX-MGT-GM' and r.code = 'general_manager')
                                or (e.employee_no = 'SBX-ADMIN-GMR' and r.code = 'admin'))), 8,
  'the personas used below belong to the departments and roles the rule names');

-- กติกาของตัวช่วย (เรียกด้วยสิทธิ์เจ้าของ)
create schema gm_t;
grant usage on schema gm_t to authenticated;
create function gm_t.emp(p_no text) returns public.employees language sql stable as $$ select e.* from public.employees e where e.employee_no = p_no $$;
select is((select string_agg(v.no || ':' || u.dept, ',' order by v.ord, u.ord)
           from (values ('SBX-GR-AMGR', 1), ('SBX-PK-MGR', 2), ('SBX-FT-FM', 3), ('SBX-FT-AFM', 4), ('SBX-ADMIN-GMR', 5), ('SBX-MGT-GM', 6), ('SBX-PP-STAFF', 7), ('SBX-GR-STAFF', 8)) v(no, ord)
           cross join unnest(array['RB', 'GR', 'PT', 'BG', 'PK', 'ST']) with ordinality as u(dept, ord)
           where private.gantt_machine_writer(gm_t.emp(v.no), u.dept)),
  'SBX-GR-AMGR:GR,SBX-PK-MGR:PK,SBX-FT-FM:RB,SBX-FT-FM:GR,SBX-FT-FM:PT,SBX-FT-FM:BG,SBX-FT-FM:PK,SBX-FT-AFM:RB,SBX-FT-AFM:GR,SBX-FT-AFM:PT,SBX-FT-AFM:BG,SBX-FT-AFM:PK,'
  || 'SBX-ADMIN-GMR:RB,SBX-ADMIN-GMR:GR,SBX-ADMIN-GMR:PT,SBX-ADMIN-GMR:BG,SBX-ADMIN-GMR:PK,SBX-MGT-GM:RB,SBX-MGT-GM:GR,SBX-MGT-GM:PT,SBX-MGT-GM:BG,SBX-MGT-GM:PK',
  'machine writers: a head for the own department only · factory manager, assistant, general manager (phase 4 M1) and admin for every department with a queue · planner and staff for none · no one for ST');
select ok(not private.gantt_machine_writer(null::public.employees, 'GR') and not private.gantt_machine_writer(gm_t.emp('SBX-FT-FM'), null),
  'no actor or no department is never a machine writer');
select ok(private.bom_can_plan_orders(gm_t.emp('SBX-PP-STAFF')) and private.bom_can_plan_orders(gm_t.emp('SBX-MGT-GM'))
          and private.bom_can_plan_orders(gm_t.emp('SBX-FT-FM')) and private.bom_can_plan_orders(gm_t.emp('SBX-FT-AFM'))
          and private.bom_can_plan_orders(gm_t.emp('SBX-ADMIN-GMR')) and not private.bom_can_plan_orders(gm_t.emp('SBX-GR-AMGR')),
  'queue rights are unchanged: planner, general manager, factory manager, assistant and admin plan every queue; the GR head does not');

-- เครื่องสาธิตในทะเบียนเครื่องจักร (ไม่แยกโหมด)
insert into public.machines (code, name, department_id, is_placeholder, is_active, sort_order)
select v.code, v.name, d.id, false, true, 9101
from (values ('ZZGM-GR-1', 'เครื่องเจียร์สิทธิ์', 'GR'), ('ZZGM-RB-1', 'ไลน์อบสิทธิ์', 'RB')) v(code, name, dept)
join public.departments d on d.code = v.dept;

-- วันทำงานถัดไป (OT)
select set_config('test.workday', (
  select to_char(x.d, 'YYYY-MM-DD') from generate_series(1, 20) g, lateral (select (now() at time zone 'Asia/Bangkok')::date + g as d) x
  where extract(isodow from x.d) <> 7 and not exists (select 1 from public.company_holidays h where h.holiday_date = x.d)
  order by x.d limit 1), true);

-- ชิ้นงาน ใบ งาน (โหมดทดสอบ) · ใบละงาน กำหนดส่งเรียงตามเลขใบ จึงรู้ลำดับคิวตั้งต้น: GR = MJ-1, MJ-2, MJ-4 (MJ-3 เริ่มแล้ว) · RB = MR-1
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'GM-I' || g, 'FG', 'ชิ้นสาธิต ' || g, 'GR', 'pcs' from generate_series(1, 5) g;
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status)
select true, 'GM-PI-' || g, 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762400000000 + g * 100000000, 'released' from generate_series(1, 5) g;
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, v.status
from (values
  ('MJ-1', 'GR', 'GM-I1', 'queued', 'GM-PI-1'),
  ('MJ-2', 'GR', 'GM-I2', 'queued', 'GM-PI-2'),
  ('MJ-3', 'GR', 'GM-I3', 'in_progress', 'GM-PI-3'),
  ('MJ-4', 'GR', 'GM-I5', 'queued', 'GM-PI-4'),
  ('MR-1', 'RB', 'GM-I4', 'queued', 'GM-PI-5')
) v(job_no, dept, item, status, pi_no)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;
-- กลุ่มเครื่องของโหมดทดสอบ (ใส่ตรงด้วยสิทธิ์เจ้าของตาราง · ยังไม่มี claims จึง is_test คงตามที่ใส่)
insert into public.bom_machine_groups (is_test, dept, name, units, sort) values
  (true, 'GR', 'เจียร์สิทธิ์ A', 2, 1), (true, 'GR', 'เจียร์สิทธิ์ B', 1, 2), (true, 'RB', 'ไลน์อบสิทธิ์', 1, 1), (true, 'PK', 'บรรจุสิทธิ์', 1, 1);
select set_config('test.g_a', (select id::text from public.bom_machine_groups where is_test and name = 'เจียร์สิทธิ์ A'), true);
select set_config('test.g_b', (select id::text from public.bom_machine_groups where is_test and name = 'เจียร์สิทธิ์ B'), true);
select set_config('test.g_rb', (select id::text from public.bom_machine_groups where is_test and name = 'ไลน์อบสิทธิ์'), true);
select set_config('test.g_pk', (select id::text from public.bom_machine_groups where is_test and name = 'บรรจุสิทธิ์'), true);

create function gm_t.ver(p_dept text) returns bigint language sql stable as $$ select (public.app_gantt_plan() -> 'versions' ->> p_dept)::bigint $$;
create function gm_t.queue(p_dept text) returns text[] language sql stable as $$
  select coalesce(array_agg(e.value order by e.ord), '{}'::text[]) from jsonb_array_elements_text(public.app_gantt_plan() -> 'queues' -> p_dept) with ordinality as e(value, ord)
$$;
-- บันทึกค่าของงานด้วยคิวและรุ่นปัจจุบันของแผนก (ไม่ย้ายงาน) · ย้าย = ส่ง p_order เอง
create function gm_t.save(p_dept text, p_job text, p_patch jsonb, p_reason text default 'ตั้งกลุ่มเครื่องตามแบบงาน', p_order text[] default null) returns jsonb language sql volatile as $$
  select public.app_gantt_save(p_dept, gm_t.ver(p_dept), coalesce(p_order, gm_t.queue(p_dept)), p_job, p_patch, p_reason)
$$;
create function gm_t.csave(p_kind text, p_payload jsonb, p_reason text default 'ตั้งค่ากำลังการผลิต') returns jsonb language sql volatile as $$
  select public.app_gantt_capacity_save(p_kind, p_payload, p_reason)
$$;
create function gm_t.ot(p_group text, p_hours numeric) returns jsonb language sql volatile as $$
  select public.app_gantt_capacity_save('overtime', jsonb_build_object('groupId', p_group, 'date', current_setting('test.workday'), 'hours', p_hours), 'ลูกค้าเร่งของ')
$$;
create function gm_t.plan(p_job text) returns jsonb language sql stable as $$
  select p from jsonb_array_elements(public.app_gantt_plan() -> 'plans') p where p ->> 'jobId' = p_job
$$;
-- ประวัติของ field หนึ่ง เก่าสุดก่อน: (รหัสงาน หรือ subject) : จาก > เป็น
create function gm_t.hist(p_field text) returns text language sql stable as $$
  select string_agg(coalesce(nullif(e.c ->> 'jobId', ''), e.c ->> 'subject') || ':' || coalesce(e.c ->> 'from', 'null') || '>' || coalesce(e.c ->> 'to', 'null'),
                    ',' order by e.ord desc)
  from jsonb_array_elements(public.app_gantt_plan() -> 'changes') with ordinality as e(c, ord) where e.c ->> 'field' = p_field
$$;
create function gm_t.zz_machines() returns text language sql stable as $$
  select coalesce(string_agg(m ->> 'code', ',' order by m ->> 'code'), '') from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m where m ->> 'code' like 'ZZGM-%'
$$;
grant execute on all functions in schema gm_t to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f720000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 3. ฝ่ายวางแผน: อ่านได้ทุกอย่าง จัดคิวได้ทุกแผนก ไม่แตะเครื่องจักร ------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":true,"all":false,"depts":[]}'::jsonb, 'the planner plans queues but edits no machine group');
select is(gm_t.zz_machines(), '', 'and gets no machine list to pick from');
select is(jsonb_array_length(public.app_gantt_capacity() -> 'groups'), 4, 'the planner still reads every group');
select is(public.app_gantt_plan() -> 'rights', '{"pp":true,"depts":["RB","GR","PT","BG","PK"],"machineDepts":[],"baseline":true}'::jsonb,
  'plan rights: every queue, no job machine group');
select throws_ok($$ select gm_t.csave('group', '{"dept":"GR","name":"ฝ่ายวางแผนตั้ง","units":1}'::jsonb) $$, 'BOM_FORBIDDEN', 'the planner cannot create a group');
select throws_ok($$ select gm_t.csave('group', jsonb_build_object('id', current_setting('test.g_a'), 'name', 'เจียร์สิทธิ์ A', 'units', 3)) $$, 'BOM_FORBIDDEN',
  'nor edit one');
select throws_ok($$ select gm_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GM-I1', 'groupId', current_setting('test.g_a'))) $$, 'BOM_FORBIDDEN',
  'nor set an item default');
select throws_ok($$ select gm_t.ot(current_setting('test.g_a'), 2) $$, 'BOM_FORBIDDEN', 'nor add overtime');
select throws_ok($$ select gm_t.csave('machine', '[]'::jsonb) $$, 'BOM_FORBIDDEN', 'the right is checked before the payload (no machine department at all)');
select throws_ok($$ select gm_t.save('GR', 'MJ-1', jsonb_build_object('machineGroup', current_setting('test.g_a'))) $$, 'BOM_FORBIDDEN',
  'the planner cannot set the machine group of a job');
select throws_ok($$ select gm_t.save('GR', 'MJ-1', '{"machineGroup":null}'::jsonb) $$, 'BOM_FORBIDDEN',
  'even sending the current value is refused (the key itself needs the right, like urgent and locked for a head)');
select throws_ok($$ select gm_t.save('GR', 'MJ-3', jsonb_build_object('machineGroup', current_setting('test.g_a'))) $$, 'BOM_FORBIDDEN',
  'the machine right is checked before the started-job check');
select is(gm_t.ver('GR'), 0::bigint, 'the refused saves did not move the GR version');
select is(gm_t.save('GR', 'MJ-2', '{"locked":true}'::jsonb, 'ลูกค้ายืนยันวันรับของ'), '{"version":1}'::jsonb, 'the planner still locks a queue position');
select is(array_to_string(gm_t.queue('GR'), ','), 'MJ-1,MJ-2,MJ-4', 'the GR queue of jobs not yet started, MJ-2 locked in place 2');

-- 4. หัวหน้าแผนก GR: เครื่องจักรของ GR ทั้งหมด · แผนกอื่นไม่ได้ · งานที่ฝ่ายวางแผนล็อก --------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":false,"all":false,"depts":["GR"]}'::jsonb, 'the GR head edits GR machine matters only');
select is(gm_t.zz_machines(), 'ZZGM-GR-1', 'and picks from GR machines only');
select is(public.app_gantt_plan() -> 'rights', '{"pp":false,"depts":["GR"],"machineDepts":["GR"],"baseline":false}'::jsonb, 'plan rights: the GR queue and GR job machine groups');
select ok(gm_t.csave('group', '{"dept":"GR","name":"เจียร์หัวหน้า","units":1}'::jsonb, 'เพิ่มเครื่องเจียร์') -> 'groups' @> '[{"dept":"GR","name":"เจียร์หัวหน้า"}]'::jsonb,
  'the GR head creates a GR group');
select ok(gm_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GM-I1', 'groupId', current_setting('test.g_a')), 'ชิ้นนี้เจียร์ A') -> 'items'
            @> jsonb_build_array(jsonb_build_object('itemCode', 'GM-I1', 'groupId', current_setting('test.g_a'))),
  'sets a GR item default');
select ok(gm_t.ot(current_setting('test.g_a'), 2) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_a'), 'hours', 2)),
  'and adds overtime to a GR group');
select throws_ok($$ select gm_t.csave('group', '{"dept":"RB","name":"ไลน์หัวหน้า GR","units":1}'::jsonb) $$, 'BOM_FORBIDDEN', 'the GR head cannot create an RB group');
select throws_ok($$ select gm_t.csave('item_group', jsonb_build_object('dept', 'RB', 'itemCode', 'GM-I4', 'groupId', current_setting('test.g_rb'))) $$, 'BOM_FORBIDDEN',
  'nor set an RB item default');
select throws_ok($$ select gm_t.ot(current_setting('test.g_rb'), 2) $$, 'BOM_FORBIDDEN', 'nor add overtime to an RB group');
select throws_ok($$ select gm_t.save('RB', 'MR-1', jsonb_build_object('machineGroup', current_setting('test.g_rb'))) $$, 'BOM_FORBIDDEN', 'nor set the group of an RB job');
-- งานที่ฝ่ายวางแผนล็อก (MJ-2): เปลี่ยนกลุ่มได้ · ย้าย / แก้วันเริ่ม / ย้ายข้ามไม่ได้
select throws_ok($$ select gm_t.save('GR', 'MJ-2', '{}'::jsonb, 'เลื่อนขึ้นก่อน', array['MJ-2', 'MJ-1', 'MJ-4']) $$, 'GANTT_LOCKED', 'the head still cannot move the locked job');
select throws_ok($$ select gm_t.save('GR', 'MJ-1', '{}'::jsonb, 'เลื่อนลงหนึ่งลำดับ', array['MJ-2', 'MJ-1', 'MJ-4']) $$, 'GANTT_LOCKED', 'nor move another job across it');
select throws_ok($$ select gm_t.save('GR', 'MJ-4', '{}'::jsonb, 'ขึ้นก่อนงานที่ล็อก', array['MJ-1', 'MJ-4', 'MJ-2']) $$, 'GANTT_LOCKED', 'nor push it down');
select throws_ok($$ select gm_t.save('GR', 'MJ-2', jsonb_build_object('startNotBefore', to_char(current_date + 3, 'YYYY-MM-DD'))) $$, 'GANTT_LOCKED',
  'nor change its start-not-before date');
select throws_ok($$ select gm_t.save('GR', 'MJ-2', jsonb_build_object('machineGroup', current_setting('test.g_b')), 'ย้ายเครื่องและลำดับ', array['MJ-2', 'MJ-1', 'MJ-4']) $$, 'GANTT_LOCKED',
  'a group change that also moves the locked job is refused as a whole');
select throws_ok($$ select gm_t.save('GR', 'MJ-2', '{"locked":false}'::jsonb) $$, 'BOM_FORBIDDEN', 'nor unlock it');
select is(gm_t.ver('GR'), 1::bigint, 'the refused saves did not move the version');
select is(gm_t.save('GR', 'MJ-2', jsonb_build_object('machineGroup', current_setting('test.g_b')), 'เครื่อง A เสีย ย้ายไปเจียร์ B'), '{"version":2}'::jsonb,
  'the head changes the machine group of the job the planner locked, without approval');
select is(gm_t.plan('MJ-2') - 'rank', jsonb_build_object('jobId', 'MJ-2', 'dept', 'GR', 'startNotBefore', null, 'urgent', false, 'locked', true, 'machineGroupId', current_setting('test.g_b'), 'manualDays', null),
  'the job keeps its lock and gets the group');
select is(array_to_string(gm_t.queue('GR'), ','), 'MJ-1,MJ-2,MJ-4', 'and its queue position');
select ok((select c ->> 'reason' = 'เครื่อง A เสีย ย้ายไปเจียร์ B' and c ->> 'by' = current_setting('test.n_sbx_gr_amgr') and c ->> 'jobId' = 'MJ-2' and c ->> 'to' = 'เจียร์สิทธิ์ B'
           from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c where c ->> 'field' = 'machine_group' order by c ->> 'at' desc limit 1),
  'one machine_group history row with the reason, the head and the new group');
select is(gm_t.save('GR', 'MJ-1', jsonb_build_object('machineGroup', current_setting('test.g_a'))), '{"version":3}'::jsonb, 'the head sets the group of an unlocked job');
select throws_ok($$ select gm_t.save('GR', 'MJ-3', jsonb_build_object('machineGroup', current_setting('test.g_a'))) $$, 'GANTT_STARTED', 'a started job still cannot get a group');

-- 5. หัวหน้าแผนก PK: แผนกตัวเองเท่านั้น -------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":false,"all":false,"depts":["PK"]}'::jsonb, 'the PK head edits PK machine matters only');
select is(public.app_gantt_plan() -> 'rights' -> 'machineDepts', '["PK"]'::jsonb, 'and PK job groups only');
select ok(gm_t.ot(current_setting('test.g_pk'), 1) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_pk'), 'hours', 1)),
  'the PK head adds overtime to a PK group');
select throws_ok($$ select gm_t.csave('group', jsonb_build_object('id', current_setting('test.g_a'), 'name', 'เจียร์สิทธิ์ A', 'units', 3)) $$, 'BOM_FORBIDDEN',
  'the PK head cannot edit a GR group');
select throws_ok($$ select gm_t.save('GR', 'MJ-4', jsonb_build_object('machineGroup', current_setting('test.g_a'))) $$, 'BOM_FORBIDDEN', 'nor set the group of a GR job');

-- 6. พนักงาน: อ่านอย่างเดียว --------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":false,"all":false,"depts":[]}'::jsonb, 'GR staff edit no machine matter');
select is(public.app_gantt_plan() -> 'rights', '{"pp":false,"depts":[],"machineDepts":[],"baseline":false}'::jsonb, 'and no queue');
select throws_ok($$ select gm_t.csave('group', '{"dept":"GR","name":"พนักงานตั้ง","units":1}'::jsonb) $$, 'BOM_FORBIDDEN', 'GR staff cannot create a group');
select throws_ok($$ select gm_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GM-I3', 'groupId', current_setting('test.g_a'))) $$, 'BOM_FORBIDDEN',
  'nor set an item default');
select throws_ok($$ select gm_t.ot(current_setting('test.g_a'), 3) $$, 'BOM_FORBIDDEN', 'nor add overtime');
select throws_ok($$ select gm_t.save('GR', 'MJ-4', jsonb_build_object('machineGroup', current_setting('test.g_a'))) $$, 'BOM_FORBIDDEN', 'nor set the group of a job');

-- 7. ผู้จัดการทั่วไป (เฟส 4 M1 · 20270127010000): เครื่องจักรทุกแผนก + จัดคิว / ล็อกได้ทุกแผนก ---------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_mgt_gm')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":true,"all":true,"depts":["RB","GR","PT","BG","PK"]}'::jsonb, 'the general manager edits machine matters of every department');
select is(gm_t.zz_machines(), 'ZZGM-GR-1,ZZGM-RB-1', 'and picks from the machines of every department');
select is(public.app_gantt_plan() -> 'rights', '{"pp":true,"depts":["RB","GR","PT","BG","PK"],"machineDepts":["RB","GR","PT","BG","PK"],"baseline":true}'::jsonb,
  'plan rights: every queue and every job group');
select ok(gm_t.csave('group', '{"dept":"RB","name":"ผู้จัดการทั่วไปตั้ง","units":1}'::jsonb, 'เพิ่มไลน์อบสำรอง') -> 'groups' @> '[{"dept":"RB","name":"ผู้จัดการทั่วไปตั้ง","units":1}]'::jsonb,
  'the general manager creates an RB group');
select ok(gm_t.csave('item_group', jsonb_build_object('dept', 'PK', 'itemCode', 'GM-I1', 'groupId', current_setting('test.g_pk')), 'ชิ้นนี้บรรจุโต๊ะนี้') -> 'items'
            @> jsonb_build_array(jsonb_build_object('dept', 'PK', 'itemCode', 'GM-I1', 'groupId', current_setting('test.g_pk'))),
  'sets a PK item default');
select ok(gm_t.ot(current_setting('test.g_b'), 1) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_b'), 'hours', 1)),
  'adds overtime to a GR group');
select is(gm_t.save('GR', 'MJ-4', jsonb_build_object('machineGroup', current_setting('test.g_a')), 'ตามแบบงาน'), '{"version":4}'::jsonb, 'sets the group of a GR job');
select is(gm_t.save('RB', 'MR-1', '{"urgent":true}'::jsonb, 'ลูกค้าเร่งของ'), '{"version":1}'::jsonb, 'and still marks a job urgent');

-- 8. ผู้จัดการโรงงาน: เครื่องจักรทุกแผนก + คิวทุกแผนก -----------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_fm')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":true,"all":true,"depts":["RB","GR","PT","BG","PK"]}'::jsonb, 'the factory manager edits machine matters of every department');
select is(gm_t.zz_machines(), 'ZZGM-GR-1,ZZGM-RB-1', 'and picks from the machines of every department');
select is(public.app_gantt_plan() -> 'rights', '{"pp":true,"depts":["RB","GR","PT","BG","PK"],"machineDepts":["RB","GR","PT","BG","PK"],"baseline":true}'::jsonb,
  'plan rights: every queue and every job group');
select ok(gm_t.csave('group', jsonb_build_object('dept', 'RB', 'name', 'ไลน์อบผู้จัดการ', 'machineIds', jsonb_build_array((select m ->> 'id' from jsonb_array_elements(public.app_gantt_capacity() -> 'machines') m where m ->> 'code' = 'ZZGM-RB-1'))), 'เพิ่มไลน์อบ')
            -> 'groups' @> '[{"dept":"RB","name":"ไลน์อบผู้จัดการ","units":1}]'::jsonb,
  'the factory manager creates an RB group from a machine');
select ok(gm_t.csave('item_group', jsonb_build_object('dept', 'RB', 'itemCode', 'GM-I4', 'groupId', current_setting('test.g_rb')), 'ชิ้นนี้อบไลน์นี้') -> 'items'
            @> jsonb_build_array(jsonb_build_object('dept', 'RB', 'itemCode', 'GM-I4')),
  'sets an RB item default');
select ok(gm_t.ot(current_setting('test.g_rb'), 1.5) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_rb'), 'hours', 1.5)),
  'adds overtime to an RB group');
select is(gm_t.save('RB', 'MR-1', jsonb_build_object('machineGroup', current_setting('test.g_rb')), 'อบไลน์นี้'), '{"version":2}'::jsonb, 'sets the group of an RB job');
select is(gm_t.save('GR', 'MJ-4', jsonb_build_object('machineGroup', current_setting('test.g_b')), 'ตามแบบงาน'), '{"version":5}'::jsonb, 'and of a GR job');
select is(gm_t.save('GR', 'MJ-4', '{"locked":true}'::jsonb, 'ล็อกตามวันส่ง'), '{"version":6}'::jsonb, 'and still locks a queue position');
select throws_ok($$ select gm_t.save('GR', 'MJ-3', jsonb_build_object('machineGroup', current_setting('test.g_a'))) $$, 'GANTT_STARTED', 'a started job cannot get a group from anyone');

-- 9. ผู้ช่วยผู้จัดการโรงงาน และ admin: เครื่องจักรทุกแผนก -------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_ft_afm')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":true,"all":true,"depts":["RB","GR","PT","BG","PK"]}'::jsonb, 'the assistant factory manager edits machine matters of every department');
select is(public.app_gantt_plan() -> 'rights' -> 'machineDepts', '["RB","GR","PT","BG","PK"]'::jsonb, 'and every job group');
select ok(gm_t.csave('group', '{"dept":"PK","name":"บรรจุผู้ช่วย","units":2}'::jsonb, 'เพิ่มโต๊ะบรรจุ') -> 'groups' @> '[{"dept":"PK","name":"บรรจุผู้ช่วย","units":2}]'::jsonb,
  'the assistant creates a PK group');
select ok(gm_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GM-I2', 'groupId', current_setting('test.g_b')), 'ชิ้นนี้เจียร์ B') -> 'items'
            @> jsonb_build_array(jsonb_build_object('dept', 'GR', 'itemCode', 'GM-I2', 'groupId', current_setting('test.g_b'))),
  'sets a GR item default');
select ok(gm_t.ot(current_setting('test.g_pk'), 2.5) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_pk'), 'hours', 2.5)),
  'changes PK overtime');
select is(gm_t.save('GR', 'MJ-1', '{"machineGroup":null}'::jsonb, 'กลับไปตามค่าตั้งต้น'), '{"version":7}'::jsonb, 'and clears the group of a GR job');

select public.app_sandbox_enter(current_setting('test.p_sbx_admin_gmr')::uuid);
select is(public.app_gantt_capacity() -> 'rights', '{"pp":true,"all":true,"depts":["RB","GR","PT","BG","PK"]}'::jsonb, 'admin edits machine matters of every department');
select is(public.app_gantt_plan() -> 'rights' -> 'machineDepts', '["RB","GR","PT","BG","PK"]'::jsonb, 'and every job group');
select ok(gm_t.csave('group', jsonb_build_object('id', current_setting('test.g_a'), 'name', 'เจียร์สิทธิ์ A', 'units', 3), 'เพิ่มเครื่องที่สาม') -> 'groups'
            @> jsonb_build_array(jsonb_build_object('id', current_setting('test.g_a'), 'units', 3)),
  'admin edits a GR group');
select is(gm_t.save('GR', 'MJ-1', jsonb_build_object('machineGroup', current_setting('test.g_a')), 'ตามแบบงาน'), '{"version":8}'::jsonb, 'and sets the group of a GR job');
select ok(gm_t.csave('item_group', jsonb_build_object('dept', 'GR', 'itemCode', 'GM-I3', 'groupId', current_setting('test.g_a')), 'ชิ้นนี้เจียร์ A') -> 'items'
            @> jsonb_build_array(jsonb_build_object('dept', 'GR', 'itemCode', 'GM-I3', 'groupId', current_setting('test.g_a'))),
  'admin sets a GR item default');
select ok(gm_t.ot(current_setting('test.g_rb'), 3) -> 'overtime' @> jsonb_build_array(jsonb_build_object('groupId', current_setting('test.g_rb'), 'hours', 3)),
  'and changes RB overtime');

-- 10. ประวัติรวม ---------------------------------------------------------------------------------------------------
select is(gm_t.hist('machine_group'), 'MJ-2:null>เจียร์สิทธิ์ B,MJ-1:null>เจียร์สิทธิ์ A,MJ-4:null>เจียร์สิทธิ์ A,MR-1:null>ไลน์อบสิทธิ์,MJ-4:เจียร์สิทธิ์ A>เจียร์สิทธิ์ B,MJ-1:เจียร์สิทธิ์ A>null,MJ-1:null>เจียร์สิทธิ์ A',
  'one job group history row per accepted change, none for the refused ones');
select is((select count(*)::integer from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c where c ->> 'field' in ('group', 'item_group', 'overtime')), 16,
  'capacity history: 5 groups (GR head, general manager, factory manager, assistant, admin) + 5 item defaults (GR head, general manager, factory manager, assistant, admin) + 6 overtime rows (GR head, PK head, general manager, factory manager, assistant, admin)');

select * from finish();
rollback;
