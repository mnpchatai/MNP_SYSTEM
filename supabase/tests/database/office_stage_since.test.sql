-- ทดสอบ stage_since ของ list RPC ระบบสำนักงาน (20270112010000_office_stage_since.sql) — ใบสั่งงาน IT (itwo) / ใบแจ้งซ่อม (itrp) / ใบขอสิทธิ์ IT (itar)
--   1) โครงสร้าง: ทั้ง 9 RPC ได้คอลัมน์ stage_since ท้ายสุด คอลัมน์เดิมครบตามลำดับ · SECURITY DEFINER + search_path ว่าง · anon เรียกไม่ได้ authenticated เรียกได้
--   2) ใบสั่งงาน IT: ค่าตรงกับ event ล่าสุดของแต่ละสถานะ (แจ้ง -> อนุมัติแผนก -> อนุมัติ IT -> รับงาน -> ส่งงาน -> ขอแก้ไข) · ถาม-ตอบนับ (info_requested / info_provided)
--      · ข้อยกเว้นงานด่วน (IT เริ่มก่อนอนุมัติครบ): ผู้อนุมัติไม่นับ started, งาน IT ไม่นับการอนุมัติตามหลังตอน in_progress · ไม่มี event = created_at
--   3) ใบแจ้งซ่อม (itrp): เส้นทางเดียวกัน
--   4) ใบขอสิทธิ์ IT (itar): แจ้ง -> อนุมัติ 2 ขั้น -> รับงาน และถาม-ตอบ · นับทุก event
-- เวลาในใบทดสอบถูกย้อนหลังด้วยฟังก์ชันชั่วคราวที่ปิด trigger ของตาราง events ชั่วคราว (ในธุรกรรมทดสอบเท่านั้น) เพื่อให้แต่ละ event มีเวลาต่างกัน
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (SS-*) ในแผนกทดสอบ ZSA ที่สร้างในไฟล์นี้
begin;

create extension if not exists pgtap with schema extensions;
select plan(96);

-- ตัวช่วย (ชั่วคราว) ---------------------------------------------------------
create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"1c500000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
-- เวลาทดสอบลำดับที่ n (n = 1..9) ห่างกัน 1 วันเศษ · ใช้ทั้งตอนย้อนเวลา event และตอนเทียบผล
create function pg_temp.t(n integer) returns timestamptz language sql as $$
  select timestamptz '2026-03-01 09:00:00+07' + (n - 1) * interval '1 day' + n * interval '7 minutes' $$;
-- ย้อนเวลา event ล่าสุดของ action นั้นในใบ (ปิด trigger ผู้ใช้ของตารางเฉพาะระหว่างแก้ แล้วเปิดคืน) · p_mod = itwo | itrp | itar
create function pg_temp.at(p_mod text, p_id uuid, p_action text, p_ts timestamptz) returns void language plpgsql security definer as $$
declare
  v_fk text := case when p_mod = 'itwo' then 'work_order_id' else 'request_id' end;
begin
  execute format('alter table public.%I_events disable trigger user', p_mod);
  execute format('update public.%1$I_events set created_at = $1 where id = (select max(id) from public.%1$I_events where %2$I = $2 and action = $3)', p_mod, v_fk)
    using p_ts, p_id, p_action;
  execute format('alter table public.%I_events enable trigger user', p_mod);
end $$;
-- ลบ event ทั้งหมดของใบ (ทดสอบ fallback created_at) · ใช้ได้เฉพาะในธุรกรรมทดสอบนี้
create function pg_temp.wipe(p_mod text, p_id uuid) returns void language plpgsql security definer as $$
declare
  v_fk text := case when p_mod = 'itwo' then 'work_order_id' else 'request_id' end;
begin
  execute format('alter table public.%I_events disable trigger user', p_mod);
  execute format('delete from public.%1$I_events where %2$I = $1', p_mod, v_fk) using p_id;
  execute format('alter table public.%I_events enable trigger user', p_mod);
end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Bangkok')::date $$;
-- ส่งงานของใบแจ้งซ่อมแบบกรอกขั้นต่ำ (เหมือน itrp_repair_requests.test.sql)
create function pg_temp.done(p_id uuid) returns uuid language sql as $f$
  select public.app_itrp_complete(p_id, 'สายไฟหลวม', 'usage', null, 'internal', null, 'เสียบสายใหม่', null, '[]'::jsonb) $f$;
-- stage_since ของใบจากรายการที่ผู้เรียกปัจจุบันเห็น (ข้อความ p_fn เช่น 'itwo_list_mine')
create function pg_temp.ss(p_fn text, p_id uuid) returns timestamptz language plpgsql as $$
declare
  v_result timestamptz;
begin
  execute format('select stage_since from public.app_%s() where id = $1', p_fn) into v_result using p_id;
  return v_result;
end $$;
create function pg_temp.cnt(p_fn text, p_id uuid) returns integer language plpgsql as $$
declare
  v_result integer;
begin
  execute format('select count(*)::int from public.app_%s() where id = $1', p_fn) into v_result using p_id;
  return v_result;
end $$;

-- 1. โครงสร้าง ----------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select proargnames from pg_proc where oid = 'public.app_itwo_list_mine()'::regprocedure),
  array['id', 'doc_no', 'status', 'is_urgent', 'request_type', 'details', 'needed_date', 'created_at', 'misc_detail', 'rework_round', 'rework_due_date', 'info_return_status', 'info_stage', 'stage_since', 'extension_count', 'can_extend'],
  'itwo list_mine keeps its columns in order, adds stage_since and (itwo 1.20) extension_count, can_extend last');
select is((select proargnames from pg_proc where oid = 'public.app_itwo_list_pending_approvals()'::regprocedure),
  array['id', 'doc_no', 'request_type', 'details', 'needed_date', 'is_urgent', 'status', 'created_at', 'requester_name', 'department_name', 'pending_step', 'misc_detail', 'info_return_status', 'info_stage', 'stage_since'],
  'itwo list_pending_approvals keeps its columns in order and adds stage_since last');
select is((select proargnames from pg_proc where oid = 'public.app_itwo_list_it()'::regprocedure),
  array['id', 'doc_no', 'status', 'is_urgent', 'request_type', 'details', 'needed_date', 'created_at', 'requester_full_name', 'department_name', 'has_dept_approved', 'has_it_mgr_approved', 'misc_detail', 'rework_round', 'rework_due_date', 'info_return_status', 'info_stage', 'stage_since', 'extension_count'],
  'itwo list_it keeps its columns in order, adds stage_since and (itwo 1.20) extension_count last');
select is((select proargnames from pg_proc where oid = 'public.app_itrp_list_mine()'::regprocedure),
  array['id', 'doc_no', 'status', 'is_urgent', 'asset_code', 'device_name', 'request_kind', 'request_kind_note', 'repair_target', 'symptom', 'created_at', 'rework_round', 'rework_due_date', 'info_return_status', 'info_stage', 'stage_since'],
  'itrp list_mine keeps its columns in order and adds stage_since last');
select is((select proargnames from pg_proc where oid = 'public.app_itrp_list_pending_approvals()'::regprocedure),
  array['id', 'doc_no', 'status', 'is_urgent', 'asset_code', 'device_name', 'request_kind', 'request_kind_note', 'repair_target', 'symptom', 'created_at', 'requester_name', 'department_name', 'pending_step', 'info_return_status', 'info_stage', 'stage_since'],
  'itrp list_pending_approvals keeps its columns in order and adds stage_since last');
select is((select proargnames from pg_proc where oid = 'public.app_itrp_list_it()'::regprocedure),
  array['id', 'doc_no', 'status', 'is_urgent', 'asset_code', 'device_name', 'request_kind', 'request_kind_note', 'repair_target', 'symptom', 'created_at', 'requester_full_name', 'department_name', 'has_dept_approved', 'has_it_mgr_approved', 'rework_round', 'rework_due_date', 'info_return_status', 'info_stage', 'stage_since'],
  'itrp list_it keeps its columns in order and adds stage_since last');
select is((select proargnames from pg_proc where oid = 'public.app_itar_list_mine()'::regprocedure),
  array['id', 'doc_no', 'status', 'request_type', 'subject_name', 'department_name', 'requester_name', 'created_at', 'item_count', 'info_return_status', 'info_stage', 'is_requester', 'needs_my_ack', 'stage_since'],
  'itar list_mine keeps its columns in order and adds stage_since last');
select is((select proargnames from pg_proc where oid = 'public.app_itar_list_pending_approvals()'::regprocedure),
  array['id', 'doc_no', 'status', 'request_type', 'subject_name', 'department_name', 'requester_name', 'created_at', 'item_count', 'pending_step', 'info_return_status', 'info_stage', 'stage_since'],
  'itar list_pending_approvals keeps its columns in order and adds stage_since last');
select is((select proargnames from pg_proc where oid = 'public.app_itar_list_it()'::regprocedure),
  array['id', 'doc_no', 'status', 'request_type', 'subject_name', 'department_name', 'requester_name', 'created_at', 'item_count', 'has_dept_approved', 'has_it_mgr_approved', 'info_return_status', 'info_stage', 'stage_since'],
  'itar list_it keeps its columns in order and adds stage_since last');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'app_itwo_list_mine', 'app_itwo_list_pending_approvals', 'app_itwo_list_it', 'app_itrp_list_mine', 'app_itrp_list_pending_approvals', 'app_itrp_list_it',
    'app_itar_list_mine', 'app_itar_list_pending_approvals', 'app_itar_list_it')), 9, 'each of the nine list RPCs exists exactly once (no leftover overload)');
select ok((select bool_and(pg_get_function_result(p.oid) like '%, stage_since timestamp with time zone%' and p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""'])
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'app_itwo_list_mine', 'app_itwo_list_pending_approvals', 'app_itwo_list_it', 'app_itrp_list_mine', 'app_itrp_list_pending_approvals', 'app_itrp_list_it',
    'app_itar_list_mine', 'app_itar_list_pending_approvals', 'app_itar_list_it')), 'all nine are STABLE SECURITY DEFINER with an empty search_path and return stage_since as timestamptz');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'app_itwo_list_mine', 'app_itwo_list_pending_approvals', 'app_itwo_list_it', 'app_itrp_list_mine', 'app_itrp_list_pending_approvals', 'app_itrp_list_it',
    'app_itar_list_mine', 'app_itar_list_pending_approvals', 'app_itar_list_it') and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))),
  'anon cannot execute any of the nine and authenticated can');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\_itwo\_%' or p.proname like 'app\_itrp\_%' or p.proname like 'app\_itar\_%')
    and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))), 'no itwo / itrp / itar RPC is executable by anon (drop and create did not reopen anything)');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%itwo%' or f like '%itrp%' or f like '%itar%'), 'every itwo / itrp / itar RPC still has the lab-only guard');

-- 2. ข้อมูลทดสอบ ----------------------------------------------------------
insert into public.departments (code, name_th, name_en) values ('ZSA', 'แผนกทดสอบ SS (มีผู้จัดการ)', 'ZS A');
insert into auth.users (id, email, raw_user_meta_data)
select ('1c500000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'ss-u' || n || '@test.local', '{}'::jsonb from generate_series(1, 4) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@ss.test', d.id, r.id, ('1c500000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, true
from (values
  (1, 'SS-REQ', 'ZSA', 'staff'),
  (2, 'SS-MGR', 'ZSA', 'department_manager'),
  (3, 'SS-ADM', 'MGT', 'staff'),
  (4, 'SS-APPR', 'MGT', 'general_manager')
) as v(n, no, dep, role)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- ADM = ผู้ดูแลงาน IT · APPR = ผู้อนุมัติขั้น IT (แยกคนกัน)
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver, is_it_viewer)
select e.id, v.adm, v.appr, false from (values ('SS-ADM', true, false), ('SS-APPR', false, true)) v(no, adm, appr)
join public.employees e on e.employee_no = v.no;

-- 3. ใบสั่งงาน IT (itwo): ตามขั้นของใบปกติ ------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.w1', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบปกติ', pg_temp.today() + 3, false)), true);
select set_config('t.w2', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบที่มีคำถาม', pg_temp.today() + 3, false)), true);
select set_config('t.w3', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบด่วน', pg_temp.today() + 3, true)), true);
select set_config('t.w4', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบที่ไม่มีประวัติ', pg_temp.today() + 3, false)), true);
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'created', pg_temp.t(1));
select pg_temp.at('itwo', current_setting('t.w2')::uuid, 'created', pg_temp.t(1));
select pg_temp.at('itwo', current_setting('t.w3')::uuid, 'created', pg_temp.t(1));
select is(pg_temp.ss('itwo_list_mine', current_setting('t.w1')::uuid), pg_temp.t(1), 'itwo: a new order is "since" its created event (mine)');
select ok(pg_temp.ss('itwo_list_mine', current_setting('t.w1')::uuid) <> (select created_at from public.app_itwo_list_mine() where id = current_setting('t.w1')::uuid), 'and stage_since comes from the events, not from created_at');

select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.ss('itwo_list_pending_approvals', current_setting('t.w1')::uuid), pg_temp.t(1), 'itwo: the department manager sees the order since it was filed');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w1')::uuid) $$, 'the department manager approves w1');
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'dept_approved', pg_temp.t(2));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.ss('itwo_list_pending_approvals', current_setting('t.w1')::uuid), pg_temp.t(2), 'itwo: the IT approver counts from the department approval (arrived at the IT step)');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w1')::uuid) $$, 'the IT approver approves w1');
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'it_mgr_approved', pg_temp.t(3));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.ss('itwo_list_it', current_setting('t.w1')::uuid), pg_temp.t(3), 'itwo: approved by both -> IT counts from the second approval');
select lives_ok($$ select public.app_itwo_start(current_setting('t.w1')::uuid) $$, 'IT starts w1');
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'started', pg_temp.t(4));
select is(pg_temp.ss('itwo_list_it', current_setting('t.w1')::uuid), pg_temp.t(4), 'itwo: after IT starts the work, the IT list counts from the start (the 26/11 example: not from the filing day)');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.w1')::uuid) $$, 'IT hands in w1');
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'completed', pg_temp.t(5));
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itwo_list_mine', current_setting('t.w1')::uuid), pg_temp.t(5), 'itwo: after the hand-in the requester counts from the hand-in (waiting for his confirmation)');
select lives_ok($$ select * from public.app_itwo_request_rework(current_setting('t.w1')::uuid, 'ขอแก้ไข', pg_temp.today() + 5) $$, 'the requester asks for a rework');
select pg_temp.at('itwo', current_setting('t.w1')::uuid, 'rework_requested', pg_temp.t(6));
select is(pg_temp.ss('itwo_list_mine', current_setting('t.w1')::uuid), pg_temp.t(6), 'itwo: a rework restarts the count');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.ss('itwo_list_it', current_setting('t.w1')::uuid), pg_temp.t(6), 'and the IT list counts from the rework request too');

-- 3b. ถาม-ตอบนับเป็นขั้น (info_requested / info_provided)
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_request_info(current_setting('t.w2')::uuid, 'ขอรายละเอียดเพิ่ม') $$, 'the manager asks the requester');
select pg_temp.at('itwo', current_setting('t.w2')::uuid, 'info_requested', pg_temp.t(2));
select is(pg_temp.ss('itwo_list_pending_approvals', current_setting('t.w2')::uuid), pg_temp.t(2), 'itwo: a question moves the order to "waiting for the requester" (counted from the question)');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itwo_list_mine', current_setting('t.w2')::uuid), pg_temp.t(2), 'itwo: the requester sees the same time (the order waits for him since the question)');
select lives_ok($$ select public.app_itwo_provide_info(current_setting('t.w2')::uuid, 'นี่คือรายละเอียด') $$, 'the requester answers');
select pg_temp.at('itwo', current_setting('t.w2')::uuid, 'info_provided', pg_temp.t(3));
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.ss('itwo_list_pending_approvals', current_setting('t.w2')::uuid), pg_temp.t(3), 'itwo: after the answer the order is back with the manager, counted from the answer');
select is(pg_temp.cnt('itwo_list_pending_approvals', current_setting('t.w2')::uuid), 1, 'the order is listed once (the question and the answer did not duplicate the row)');

-- 3c. งานด่วน: IT เริ่มก่อนอนุมัติครบ
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_start(current_setting('t.w3')::uuid) $$, 'IT starts the urgent order before the approvals');
select pg_temp.at('itwo', current_setting('t.w3')::uuid, 'started', pg_temp.t(2));
select is((select status from public.app_itwo_list_it() where id = current_setting('t.w3')::uuid), 'in_progress', 'the urgent order is in progress while the managers have not approved');
select is(pg_temp.ss('itwo_list_it', current_setting('t.w3')::uuid), pg_temp.t(2), 'itwo: the IT list counts from the start');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.ss('itwo_list_pending_approvals', current_setting('t.w3')::uuid), pg_temp.t(1), 'itwo: the department manager still counts from the filing (the start by IT does not shorten his wait)');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w3')::uuid) $$, 'the department manager approves the urgent order after it has started');
select pg_temp.at('itwo', current_setting('t.w3')::uuid, 'dept_approved', pg_temp.t(3));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.ss('itwo_list_pending_approvals', current_setting('t.w3')::uuid), pg_temp.t(3), 'itwo: the IT approver counts from the department approval (the start is skipped)');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.ss('itwo_list_it', current_setting('t.w3')::uuid), pg_temp.t(2), 'itwo: a late approval does not restart the IT count while the work is in progress');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itwo_list_mine', current_setting('t.w3')::uuid), pg_temp.t(3), 'itwo: the requester list counts every event (latest = the late approval)');

-- 3d. ไม่มี event = created_at
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.wipe('itwo', current_setting('t.w4')::uuid);
select is((select count(*)::int from public.itwo_events where work_order_id = current_setting('t.w4')::uuid), 0, 'the events of w4 were removed for the fallback check');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itwo_list_mine', current_setting('t.w4')::uuid), (select created_at from public.app_itwo_list_mine() where id = current_setting('t.w4')::uuid), 'itwo: an order without events falls back to created_at');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.ss('itwo_list_it', current_setting('t.w4')::uuid), (select created_at from public.app_itwo_list_it() where id = current_setting('t.w4')::uuid), 'in the IT list too');
select is(pg_temp.cnt('itwo_list_it', current_setting('t.w1')::uuid), 1, 'each order still appears once in the IT list (the extra column did not duplicate rows)');
select is((select count(*)::int from public.app_itwo_list_it() where id in (current_setting('t.w1')::uuid, current_setting('t.w2')::uuid, current_setting('t.w3')::uuid, current_setting('t.w4')::uuid)), 4, 'all four orders are listed');

-- 4. ใบแจ้งซ่อม (itrp) -------------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.r1', (select id::text from public.app_itrp_create(null, 'PC-01', 'repair', null, 'computer', null, 'เปิดเครื่องไม่ติด', false)), true);
select set_config('t.r2', (select id::text from public.app_itrp_create(null, 'PC-02', 'repair', null, 'computer', null, 'ช้า', false)), true);
select set_config('t.r3', (select id::text from public.app_itrp_create(null, 'PC-03', 'repair', null, 'computer', null, 'ด่วนมาก', true)), true);
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'created', pg_temp.t(1));
select pg_temp.at('itrp', current_setting('t.r2')::uuid, 'created', pg_temp.t(1));
select pg_temp.at('itrp', current_setting('t.r3')::uuid, 'created', pg_temp.t(1));
select is(pg_temp.ss('itrp_list_mine', current_setting('t.r1')::uuid), pg_temp.t(1), 'itrp: a new request is "since" its created event');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r1')::uuid) $$, 'the department manager approves r1');
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'dept_approved', pg_temp.t(2));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.ss('itrp_list_pending_approvals', current_setting('t.r1')::uuid), pg_temp.t(2), 'itrp: the IT approver counts from the department approval');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r1')::uuid) $$, 'the IT approver approves r1');
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'it_mgr_approved', pg_temp.t(3));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.ss('itrp_list_it', current_setting('t.r1')::uuid), pg_temp.t(3), 'itrp: approved by both -> IT counts from the second approval');
select lives_ok($$ select public.app_itrp_start(current_setting('t.r1')::uuid) $$, 'IT starts r1');
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'started', pg_temp.t(4));
select is(pg_temp.ss('itrp_list_it', current_setting('t.r1')::uuid), pg_temp.t(4), 'itrp: after IT starts the work the IT list counts from the start');
select lives_ok($$ select pg_temp.done(current_setting('t.r1')::uuid) $$, 'IT hands in r1');
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'completed', pg_temp.t(5));
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itrp_list_mine', current_setting('t.r1')::uuid), pg_temp.t(5), 'itrp: after the hand-in the requester counts from the hand-in');
select lives_ok($$ select public.app_itrp_request_rework(current_setting('t.r1')::uuid, 'ขอแก้ไข', pg_temp.today() + 3) $$, 'the requester asks for a rework');
select pg_temp.at('itrp', current_setting('t.r1')::uuid, 'rework_requested', pg_temp.t(6));
select is(pg_temp.ss('itrp_list_mine', current_setting('t.r1')::uuid), pg_temp.t(6), 'itrp: a rework restarts the count');
-- ถาม-ตอบ
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itrp_request_info(current_setting('t.r2')::uuid, 'ขอข้อมูลเพิ่ม') $$, 'the manager asks the requester (itrp)');
select pg_temp.at('itrp', current_setting('t.r2')::uuid, 'info_requested', pg_temp.t(2));
select is(pg_temp.ss('itrp_list_pending_approvals', current_setting('t.r2')::uuid), pg_temp.t(2), 'itrp: a question counts from the question');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select lives_ok($$ select public.app_itrp_provide_info(current_setting('t.r2')::uuid, 'ตอบแล้ว') $$, 'the requester answers (itrp)');
select pg_temp.at('itrp', current_setting('t.r2')::uuid, 'info_provided', pg_temp.t(3));
select is(pg_temp.ss('itrp_list_mine', current_setting('t.r2')::uuid), pg_temp.t(3), 'itrp: the answer is the latest event');
-- งานด่วน
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itrp_start(current_setting('t.r3')::uuid) $$, 'IT starts the urgent request before the approvals');
select pg_temp.at('itrp', current_setting('t.r3')::uuid, 'started', pg_temp.t(2));
select is(pg_temp.ss('itrp_list_it', current_setting('t.r3')::uuid), pg_temp.t(2), 'itrp: the IT list counts from the start');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.ss('itrp_list_pending_approvals', current_setting('t.r3')::uuid), pg_temp.t(1), 'itrp: the department manager still counts from the filing (the start is skipped)');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r3')::uuid) $$, 'the department manager approves after the start');
select pg_temp.at('itrp', current_setting('t.r3')::uuid, 'dept_approved', pg_temp.t(3));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.ss('itrp_list_it', current_setting('t.r3')::uuid), pg_temp.t(2), 'itrp: a late approval does not restart the IT count while in progress');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.ss('itrp_list_pending_approvals', current_setting('t.r3')::uuid), pg_temp.t(3), 'itrp: the IT approver counts from the department approval');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itrp_list_mine', current_setting('t.r3')::uuid), pg_temp.t(3), 'itrp: the requester list counts every event');

-- 5. ใบขอสิทธิ์ IT (itar) ----------------------------------------------------
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.a1', (select id::text from public.app_itar_create('change', 'ขอใช้อินเทอร์เน็ต', '[{"kind":"internet","to":true,"note":"ค้นข้อมูล"}]'::jsonb, null)), true);
select set_config('t.a2', (select id::text from public.app_itar_create('change', 'ขอใช้อินเทอร์เน็ตอีกใบ', '[{"kind":"internet","to":true,"note":"ค้นข้อมูล 2"}]'::jsonb, null)), true);
select pg_temp.at('itar', current_setting('t.a1')::uuid, 'created', pg_temp.t(1));
select pg_temp.at('itar', current_setting('t.a2')::uuid, 'created', pg_temp.t(1));
select is(pg_temp.ss('itar_list_mine', current_setting('t.a1')::uuid), pg_temp.t(1), 'itar: a new request is "since" its created event');
select is((select status from public.app_itar_list_mine() where id = current_setting('t.a1')::uuid), 'pending_dept', 'a1 waits for the department manager');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.ss('itar_list_pending_approvals', current_setting('t.a1')::uuid), pg_temp.t(1), 'itar: the department manager counts from the filing');
select lives_ok($$ select public.app_itar_approve(current_setting('t.a1')::uuid) $$, 'the department manager approves a1');
select pg_temp.at('itar', current_setting('t.a1')::uuid, 'dept_approved', pg_temp.t(2));
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select is(pg_temp.ss('itar_list_pending_approvals', current_setting('t.a1')::uuid), pg_temp.t(2), 'itar: the IT approver counts from the department approval');
select lives_ok($$ select public.app_itar_approve(current_setting('t.a1')::uuid) $$, 'the IT approver approves a1');
select pg_temp.at('itar', current_setting('t.a1')::uuid, 'it_mgr_approved', pg_temp.t(3));
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(pg_temp.ss('itar_list_it', current_setting('t.a1')::uuid), pg_temp.t(3), 'itar: approved by both -> IT counts from the second approval');
select lives_ok($$ select public.app_itar_start(current_setting('t.a1')::uuid) $$, 'IT takes a1');
select pg_temp.at('itar', current_setting('t.a1')::uuid, 'started', pg_temp.t(4));
select is(pg_temp.ss('itar_list_it', current_setting('t.a1')::uuid), pg_temp.t(4), 'itar: after IT takes the work the IT list counts from then');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itar_list_mine', current_setting('t.a1')::uuid), pg_temp.t(4), 'itar: the requester list counts every event (latest = the start)');
-- ถาม-ตอบ
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itar_request_info(current_setting('t.a2')::uuid, 'ต้องใช้กี่วัน') $$, 'the manager asks the requester (itar)');
select pg_temp.at('itar', current_setting('t.a2')::uuid, 'info_requested', pg_temp.t(2));
select is(pg_temp.ss('itar_list_pending_approvals', current_setting('t.a2')::uuid), pg_temp.t(2), 'itar: a question counts from the question');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(pg_temp.ss('itar_list_mine', current_setting('t.a2')::uuid), pg_temp.t(2), 'itar: the requester waits since the question');
select lives_ok($$ select public.app_itar_provide_info(current_setting('t.a2')::uuid, 'ตลอดปี') $$, 'the requester answers (itar)');
select pg_temp.at('itar', current_setting('t.a2')::uuid, 'info_provided', pg_temp.t(3));
select is(pg_temp.ss('itar_list_mine', current_setting('t.a2')::uuid), pg_temp.t(3), 'itar: the answer is the latest event');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is(pg_temp.ss('itar_list_pending_approvals', current_setting('t.a2')::uuid), pg_temp.t(3), 'itar: back with the manager, counted from the answer');

-- 6. คอลัมน์เดิมไม่เปลี่ยนค่า + ผู้ไม่มีสิทธิ์ยังเห็นเท่าเดิม --------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is((select count(*)::int from public.app_itwo_list_mine()), 4, 'the requester still lists his four work orders');
select is((select count(*)::int from public.app_itrp_list_mine()), 3, 'and his three repair requests');
select is((select count(*)::int from public.app_itar_list_mine()), 2, 'and his two access requests');
select is((select doc_no from public.app_itwo_list_mine() where id = current_setting('t.w1')::uuid), (select public.app_itwo_get_detail(current_setting('t.w1')::uuid) ->> 'doc_no'), 'the document number column is unchanged (itwo)');
select throws_ok($$ select * from public.app_itwo_list_it() $$, '42501', 'เฉพาะทีม IT เท่านั้นที่ดูรายการงานทั้งหมดได้', 'a requester still cannot open the IT list (itwo)');
select throws_ok($$ select * from public.app_itrp_list_it() $$, '42501', 'เฉพาะทีม IT เท่านั้นที่ดูรายการงานทั้งหมดได้', 'a requester still cannot open the IT list (itrp)');
select throws_ok($$ select * from public.app_itar_list_it() $$, '42501', 'เฉพาะทีม IT เท่านั้นที่ดูรายการงานทั้งหมดได้', 'a requester still cannot open the IT list (itar)');
select is((select count(*)::int from public.app_itwo_list_pending_approvals()), 0, 'the requester has nothing to approve (itwo)');
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$ select * from public.app_itwo_list_mine() $$, '42501', 'permission denied for function app_itwo_list_mine', 'anon cannot list (itwo)');
select throws_ok($$ select * from public.app_itrp_list_mine() $$, '42501', 'permission denied for function app_itrp_list_mine', 'anon cannot list (itrp)');
select throws_ok($$ select * from public.app_itar_list_mine() $$, '42501', 'permission denied for function app_itar_list_mine', 'anon cannot list (itar)');

select * from finish();
rollback;
