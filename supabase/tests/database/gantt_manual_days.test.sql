-- แผนผลิต (Gantt): จำนวนวันทำงานที่ตั้งเองต่องาน (20270221010000_gantt_manual_days.sql)
--   คีย์ days ของ app_gantt_save: จำนวนเต็ม 1–120 | null (ล้าง) · ผู้จัดคิวเดิม (ฝ่ายวางแผนทุกแผนก · หัวหน้าแผนกของตัวเอง) · งานที่ยังไม่เริ่มเท่านั้น
--   งานที่ฝ่ายวางแผนล็อก: หัวหน้าแผนกเปลี่ยนจำนวนวันไม่ได้ (GANTT_LOCKED) ฝ่ายวางแผนเปลี่ยนได้ · ประวัติ field 'days' (ค่าเดิม → ค่าใหม่)
--   app_gantt_plan: plans[].manualDays (จำนวนเต็ม | null) + manualDays: true ระดับบนสุด (ธงของหน้าเว็บ)
--   ตรวจทั้งฝั่งอนุญาตและปฏิเสธ: โครงสร้าง / สิทธิ์ฟังก์ชัน / anon · ฝ่ายวางแผน · หัวหน้าแผนก (แผนกตัวเอง / แผนกอื่น) · พนักงาน · งานที่เริ่มแล้ว
--   · งานที่ล็อก · รูปของค่า (0 / 121 / 2.5 / "3" / true / -1 / 4 หลัก) · ค่าเท่าเดิม · ประวัติ
-- ข้อควรระวัง: ถ้าอ่านตารางตรงในนาม authenticated จะเกิด 42501 และทำให้ทั้งไฟล์ล้ม ("No plan found") อ่านตารางด้วย reset role เท่านั้น
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้างและสิทธิ์ ------------------------------------------------------------------------------------------------
select ok(exists (select 1 from information_schema.columns c
                  where c.table_schema = 'public' and c.table_name = 'bom_job_plans' and c.column_name = 'manual_days' and c.data_type = 'integer'
                    and c.is_nullable = 'YES'),
  'job plans have a nullable integer manual_days column');
select is((select count(*)::integer from pg_constraint c
           where c.conrelid = 'public.bom_job_plans'::regclass and c.contype = 'c'
             and position('manual_days' in pg_get_constraintdef(c.oid)) > 0
             and position('120' in pg_get_constraintdef(c.oid)) > 0), 1,
  'one check keeps manual_days between 1 and 120');
select ok(position('''days''' in (select pg_get_constraintdef(c.oid) from pg_constraint c
                                  where c.conrelid = 'public.bom_plan_changes'::regclass and c.conname = 'bom_plan_changes_field_check')) > 0
          and position('''baseline''' in (select pg_get_constraintdef(c.oid) from pg_constraint c
                                          where c.conrelid = 'public.bom_plan_changes'::regclass and c.conname = 'bom_plan_changes_field_check')) > 0
          and position('''machine_group''' in (select pg_get_constraintdef(c.oid) from pg_constraint c
                                               where c.conrelid = 'public.bom_plan_changes'::regclass and c.conname = 'bom_plan_changes_field_check')) > 0,
  'the history accepts the days field and keeps the earlier fields');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('public.app_gantt_plan()'::regprocedure, 'public.app_gantt_save(text,bigint,text[],text,jsonb,text)'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 2,
  'the two replaced RPCs stay security definer with an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_gantt_save(text,bigint,text[],text,jsonb,text)', 'execute')
          and not has_function_privilege('anon', 'public.app_gantt_plan()', 'execute'),
  'anon cannot call the plan or the save');
select ok(has_function_privilege('authenticated', 'public.app_gantt_save(text,bigint,text[],text,jsonb,text)', 'execute')
          and has_function_privilege('authenticated', 'public.app_gantt_plan()', 'execute'),
  'authenticated can call both');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard');
select ok(not private.bom_real_open(), 'BOM is still test mode only');

-- 2. บัญชีทดสอบ ข้อมูลตั้งต้น และตัวช่วย ---------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('8f770000-0000-0000-0000-000000000001', 'gmd-admin@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('8f770000-0000-0000-0000-000000000101', 'GMD-ADMIN', 'Gmd', 'Admin', 'gmd-admin@test.local', 'System Administrator',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '8f770000-0000-0000-0000-000000000001');
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.n_' || lower(replace(employee_no, '-', '_')), first_name || ' ' || last_name, true)) from public.employees where is_test;
select is((select count(*)::integer from public.employees e join public.departments d on d.id = e.department_id join public.roles r on r.id = e.role_id
           where e.is_test and ((e.employee_no = 'SBX-PP-STAFF' and d.code = 'PP' and r.code = 'staff')
                                or (e.employee_no = 'SBX-GR-AMGR' and d.code = 'GR' and r.code = 'assistant_department_manager')
                                or (e.employee_no = 'SBX-GR-STAFF' and d.code = 'GR' and r.code = 'staff')
                                or (e.employee_no = 'SBX-PK-MGR' and d.code = 'PK' and r.code = 'department_manager'))), 4,
  'the personas used below belong to the departments and roles the rule names');

create schema md_t;
grant usage on schema md_t to authenticated;
create function md_t.emp(p_no text) returns public.employees language sql stable as $$ select e.* from public.employees e where e.employee_no = p_no $$;
select ok(private.bom_can_plan_orders(md_t.emp('SBX-PP-STAFF')) and not private.bom_can_plan_orders(md_t.emp('SBX-GR-AMGR'))
          and private.bom_gr_is_head(md_t.emp('SBX-GR-AMGR'), 'GR') and not private.bom_gr_is_head(md_t.emp('SBX-PK-MGR'), 'GR')
          and not private.bom_can_plan_orders(md_t.emp('SBX-GR-STAFF')) and not private.bom_gr_is_head(md_t.emp('SBX-GR-STAFF'), 'GR'),
  'PP staff plan every queue · the GR assistant manager is the GR head only · the PK head is not a GR head · GR staff are neither');

-- ชิ้นงาน ใบ งาน (โหมดทดสอบ) · ใบละงาน ชิ้นไม่ซ้ำ (unique order_pk, dept, item_code) · กำหนดส่งเรียงตามเลขใบ จึงรู้ลำดับคิวตั้งต้น:
--   GR = MD-1, MD-2 (MD-3 เริ่มแล้ว ไม่อยู่ในคิว)
insert into public.bom_items (is_test, code, kind, name, owner_dept, uom)
select true, 'MD-I' || g, 'FG', 'ชิ้นวันตั้งเอง ' || g, 'GR', 'pcs' from generate_series(1, 3) g;
insert into public.bom_orders (is_test, pi_no, customer, country, order_type, ordered_at, wh_due, status)
select true, 'MD-PI-' || g, 'ลูกค้าสาธิต', 'TH', 'SA', 1762300000000, 1762400000000 + g * 100000000, 'released' from generate_series(1, 3) g;
insert into public.bom_jobs (is_test, job_no, order_pk, dept, item_code, name, kind, uom, qty_planned, qty_required, status)
select true, v.job_no, o.id, v.dept, v.item, 'งานสาธิต', 'FG', 'pcs', 10, 10, v.status
from (values
  ('MD-1', 'GR', 'MD-I1', 'queued', 'MD-PI-1'),
  ('MD-2', 'GR', 'MD-I2', 'queued', 'MD-PI-2'),
  ('MD-3', 'GR', 'MD-I3', 'in_progress', 'MD-PI-3')
) v(job_no, dept, item, status, pi_no)
join public.bom_orders o on o.is_test and o.pi_no = v.pi_no;

create function md_t.ver(p_dept text) returns bigint language sql stable as $$ select (public.app_gantt_plan() -> 'versions' ->> p_dept)::bigint $$;
create function md_t.queue(p_dept text) returns text[] language sql stable as $$
  select coalesce(array_agg(e.value order by e.ord), '{}'::text[]) from jsonb_array_elements_text(public.app_gantt_plan() -> 'queues' -> p_dept) with ordinality as e(value, ord)
$$;
-- บันทึกค่าของงานด้วยคิวและรุ่นปัจจุบันของแผนก (ไม่ย้ายงาน)
create function md_t.save(p_dept text, p_job text, p_patch jsonb, p_reason text default 'ปรับจำนวนวันตามงานจริง') returns jsonb language sql volatile as $$
  select public.app_gantt_save(p_dept, md_t.ver(p_dept), md_t.queue(p_dept), p_job, p_patch, p_reason)
$$;
create function md_t.plan(p_job text) returns jsonb language sql stable as $$
  select p from jsonb_array_elements(public.app_gantt_plan() -> 'plans') p where p ->> 'jobId' = p_job
$$;
-- ประวัติของ field หนึ่ง เก่าสุดก่อน: รหัสงาน : จาก > เป็น
create function md_t.hist(p_field text) returns text language sql stable as $$
  select string_agg((e.c ->> 'jobId') || ':' || coalesce(e.c ->> 'from', 'null') || '>' || coalesce(e.c ->> 'to', 'null'), ',' order by e.ord desc)
  from jsonb_array_elements(public.app_gantt_plan() -> 'changes') with ordinality as e(c, ord) where e.c ->> 'field' = p_field and e.c ->> 'jobId' like 'MD-%'
$$;
create function md_t.day(p_offset integer) returns text language sql stable as $$
  select to_char((now() at time zone 'Asia/Bangkok')::date + p_offset, 'YYYY-MM-DD')
$$;
grant execute on all functions in schema md_t to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"8f770000-0000-0000-0000-000000000001","role":"authenticated"}', true);

-- 3. ฝ่ายวางแผน: ตั้ง แก้ ล้างจำนวนวัน ---------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(public.app_gantt_plan() -> 'manualDays', 'true'::jsonb, 'the plan tells the page that the database knows manual days');
select is(array_to_string(md_t.queue('GR'), ','), 'MD-1,MD-2', 'the GR queue holds the two jobs not yet started');
select is(md_t.save('GR', 'MD-1', '{"days":5}'::jsonb), '{"version":1}'::jsonb, 'the planner sets 5 working days on a queued job');
select is(md_t.plan('MD-1'), '{"jobId":"MD-1","dept":"GR","rank":1,"startNotBefore":null,"urgent":false,"locked":false,"machineGroupId":null,"manualDays":5}'::jsonb,
  'the plan row carries manualDays as an integer');
select is(md_t.plan('MD-2') -> 'manualDays', 'null'::jsonb, 'a job without an override has manualDays null');
select is(array_to_string(md_t.queue('GR'), ','), 'MD-1,MD-2', 'setting days does not move the job');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":5}'::jsonb) $$, 'GANTT_NO_CHANGE', 'sending the same number of days changes nothing and is refused');
-- รูปของค่าที่ไม่ถูกต้อง
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":0}'::jsonb) $$, 'GANTT_INVALID', '0 days is refused');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":121}'::jsonb) $$, 'GANTT_INVALID', '121 days is refused');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":2.5}'::jsonb) $$, 'GANTT_INVALID', 'a fraction is refused');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":"3"}'::jsonb) $$, 'GANTT_INVALID', 'a number in a string is refused');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":true}'::jsonb) $$, 'GANTT_INVALID', 'a boolean is refused');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":-1}'::jsonb) $$, 'GANTT_INVALID', 'a negative number is refused');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":99999999999}'::jsonb) $$, 'GANTT_INVALID', 'a number too long for an integer is refused, not an error');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":[3]}'::jsonb) $$, 'GANTT_INVALID', 'an array is refused');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":4}'::jsonb, 'ส') $$, 'GANTT_REASON_REQUIRED', 'a reason is still required');
select throws_ok($$ select md_t.save('GR', 'MD-3', '{"days":4}'::jsonb) $$, 'GANTT_STARTED', 'a started job cannot get manual days');
select is(md_t.ver('GR'), 1::bigint, 'the refused saves did not move the GR version');
select is(md_t.plan('MD-1') -> 'manualDays', '5'::jsonb, 'and did not change the days');
select is(md_t.save('GR', 'MD-1', '{"days":120}'::jsonb), '{"version":2}'::jsonb, '120 days is the upper bound and is accepted');
select is(md_t.save('GR', 'MD-1', '{"days":null}'::jsonb, 'กลับไปใช้เวลามาตรฐาน'), '{"version":3}'::jsonb, 'null clears the override');
select is(md_t.plan('MD-1') -> 'manualDays', 'null'::jsonb, 'the job follows the computed length again');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":null}'::jsonb) $$, 'GANTT_NO_CHANGE', 'clearing a job with no override changes nothing');
select throws_ok($$ select md_t.save('GR', 'MD-2', '{"days":null}'::jsonb) $$, 'GANTT_NO_CHANGE', 'nor does clearing a job whose plan row has none');
-- ฝ่ายวางแผนล็อกตำแหน่ง MD-1
select is(md_t.save('GR', 'MD-1', '{"locked":true}'::jsonb, 'ลูกค้ายืนยันวันรับของ'), '{"version":4}'::jsonb, 'the planner locks MD-1');

-- 4. หัวหน้าแผนก GR: แผนกตัวเอง · งานที่ไม่ล็อกได้ · งานที่ฝ่ายวางแผนล็อกไม่ได้ ---------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select is(public.app_gantt_plan() -> 'rights' -> 'depts', '["GR"]'::jsonb, 'the GR head edits the GR queue only');
select is(md_t.save('GR', 'MD-2', '{"days":3}'::jsonb, 'แม่พิมพ์ใหม่ใช้เวลานานกว่า'), '{"version":5}'::jsonb,
  'the GR head sets days on an unlocked GR job while another job is locked');
select is(md_t.plan('MD-2') -> 'manualDays', '3'::jsonb, 'the days are stored');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":4}'::jsonb) $$, 'GANTT_LOCKED', 'the head cannot set days on the job the planner locked');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":null}'::jsonb) $$, 'GANTT_NO_CHANGE',
  'sending the current value of a locked job is no change (not a lock error)');
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":0}'::jsonb) $$, 'GANTT_INVALID', 'a bad value is refused before the lock check');
select throws_ok($$ select md_t.save('GR', 'MD-3', '{"days":4}'::jsonb) $$, 'GANTT_STARTED', 'the head cannot set days on a started job');
select is(md_t.ver('GR'), 5::bigint, 'the refused saves did not move the version');

-- 5. ฝ่ายวางแผนแก้จำนวนวันของงานที่ล็อกได้ · หัวหน้าแผนกล้างไม่ได้ ------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pp_staff')::uuid);
select is(md_t.save('GR', 'MD-1', '{"days":4}'::jsonb, 'ลูกค้าขอเร่ง ทำ 4 วัน'), '{"version":6}'::jsonb, 'the planner sets days on the job the planner locked');
select is(md_t.plan('MD-1'), '{"jobId":"MD-1","dept":"GR","rank":1,"startNotBefore":null,"urgent":false,"locked":true,"machineGroupId":null,"manualDays":4}'::jsonb,
  'the job keeps its lock and gets the days');
select is(md_t.save('GR', 'MD-2', jsonb_build_object('days', 6, 'startNotBefore', md_t.day(2)), 'รอวัตถุดิบ ใช้เวลาเพิ่ม'), '{"version":7}'::jsonb,
  'days and a start-not-before date in one save');
select is(md_t.plan('MD-2') - 'rank', jsonb_build_object('jobId', 'MD-2', 'dept', 'GR', 'startNotBefore', md_t.day(2), 'urgent', false, 'locked', false,
                                                        'machineGroupId', null, 'manualDays', 6),
  'both values are stored');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_amgr')::uuid);
select throws_ok($$ select md_t.save('GR', 'MD-1', '{"days":null}'::jsonb) $$, 'GANTT_LOCKED', 'the head cannot clear the days of the locked job either');

-- 6. ผู้ที่ไม่ใช่ผู้จัดคิวของแผนก ---------------------------------------------------------------------------------------------
select public.app_sandbox_enter(current_setting('test.p_sbx_pk_mgr')::uuid);
select throws_ok($$ select public.app_gantt_save('GR', 7, array['MD-1', 'MD-2'], 'MD-2', '{"days":2}'::jsonb, 'หัวหน้าแผนกอื่นตั้งวัน') $$, 'BOM_FORBIDDEN',
  'the PK head cannot set days on a GR job (current version and queue)');
select public.app_sandbox_enter(current_setting('test.p_sbx_gr_staff')::uuid);
select is(public.app_gantt_plan() -> 'manualDays', 'true'::jsonb, 'GR staff read the flag');
select is(md_t.plan('MD-2') -> 'manualDays', '6'::jsonb, 'and the days of a job');
select throws_ok($$ select public.app_gantt_save('GR', 7, array['MD-1', 'MD-2'], 'MD-2', '{"days":2}'::jsonb, 'พนักงานตั้งวัน') $$, 'BOM_FORBIDDEN',
  'GR staff cannot set days (current version and queue)');
select is(md_t.ver('GR'), 7::bigint, 'the refused saves did not move the version');

-- 7. ประวัติ ----------------------------------------------------------------------------------------------------------
select is(md_t.hist('days'), 'MD-1:null>5,MD-1:5>120,MD-1:120>null,MD-2:null>3,MD-1:null>4,MD-2:3>6',
  'one days history row per accepted change (old > new as whole numbers, none = null), none for the refused ones');
select ok((select c ->> 'by' = current_setting('test.n_sbx_gr_amgr') and c ->> 'reason' = 'แม่พิมพ์ใหม่ใช้เวลานานกว่า' and c ->> 'dept' = 'GR'
                  and c ->> 'orderId' = 'MD-PI-2' and c -> 'subject' = 'null'::jsonb
           from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c where c ->> 'field' = 'days' and c ->> 'jobId' = 'MD-2' and c ->> 'to' = '3'),
  'the row names the head, the reason, the department and the order of the job');
select is(md_t.hist('start_not_before'), 'MD-2:null>' || md_t.day(2), 'the combined save also wrote its start-not-before row');
select is((select count(*)::integer from jsonb_array_elements(public.app_gantt_plan() -> 'changes') c where c ->> 'field' = 'order' and c ->> 'jobId' like 'MD-%'), 0,
  'setting days never writes an order row');

-- 8. ตารางยังถือค่าตามที่ RPC เขียน (อ่านด้วยสิทธิ์เจ้าของ) ---------------------------------------------------------------------
reset role;
select is((select string_agg(j.job_no || '=' || coalesce(p.manual_days::text, 'null'), ',' order by j.job_no)
           from public.bom_job_plans p join public.bom_jobs j on j.id = p.job_pk and j.is_test = p.is_test where p.is_test and j.job_no like 'MD-%'),
  'MD-1=4,MD-2=6', 'the stored manual days match the plan answer');

select * from finish();
rollback;
