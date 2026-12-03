-- ทดสอบ "ผู้แจ้งขยายเวลา" ของใบสั่งงาน IT รุ่น 1.20 (20270206010000_itwo_extend_deadline.sql)
--   A) โครงสร้าง: ตาราง itwo_deadline_extensions (RLS เปิด ไม่มี grant, trigger 3 ตัว, ลงรายการโหมดทดสอบ) · event deadline_extended · RPC + helper ถูกสิทธิ์
--   B) สิทธิ์: ผู้แจ้งคนเดียวขยายได้ (ผจก./ผู้อนุมัติ IT/IT/คนอื่นไม่ได้) · ปุ่ม extend_deadline ขึ้นเฉพาะสถานะที่อนุมัติครบและก่อนส่งงาน
--   C) สถานะ: รออนุมัติ / งานด่วนที่ IT เริ่มก่อนอนุมัติครบ / ส่งงานแล้ว / จบ / ยกเลิก / ไม่อนุมัติ ขยายไม่ได้ · approved / in_progress / need_info ขยายได้
--   D) กติกาวันที่/เหตุผล: เหตุผลบังคับ (≤ 400) · วันใหม่ต้องหลังกำหนดปัจจุบัน ไม่ก่อนวันนี้ ไม่ไกลเกิน 3 ปี · ขยายหลายครั้งได้ · needed_date เดิมไม่ถูกแก้
--   E) ผลที่อ่านได้: get_detail / list_mine / list_it / list_pending_approvals ใช้กำหนดปัจจุบัน · ประวัติ event + ไทม์ไลน์ · เพิ่มได้อย่างเดียว
--   F) รอบแก้ไข: ใบที่ผู้แจ้งขอแก้ไขงานแล้ว ขยาย "กำหนดเสร็จของรอบแก้ไขล่าสุด" (needed_date ของใบเดิมไม่ขยับ)
--   G) แจ้งเตือน: ผู้ดูแลงาน IT ได้ข้อความพร้อมวันใหม่/เหตุผล · ผู้แจ้งและผู้อนุมัติไม่ได้ · ใบทดสอบไม่ส่ง
--   H) แดชบอร์ด: ตรงเวลา/เกินกำหนดเทียบกำหนดหลังขยาย + คีย์ extensions / performance.extended
--   I) โหมดทดสอบ + ล้างข้อมูลทดสอบ: ขยายในใบทดสอบได้ ลบเฉพาะแถวทดสอบ แถวจริงอยู่ครบ
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (XT-*) ในแผนกทดสอบ ZXA/ZXB ที่สร้างในไฟล์นี้ · persona SBX-IT-ADMIN มาจาก migration ของใบสั่งงาน IT
begin;

create extension if not exists pgtap with schema extensions;
select plan(196);

create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"4f700000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
create function pg_temp.fmt(d date) returns text language plpgsql security definer as $$ begin return private.office_format_date(d); end $$;
create function pg_temp.cnt_notif(p_order text) returns integer language sql security definer as $$ select count(*)::int from public.notifications n where n.action_url = '/office/work-order/' || p_order and n.title like '%ผู้แจ้งขยายเวลา%' $$;
create function pg_temp.cnt_ext_events(p_distinct boolean) returns integer language sql security definer as $$ select (case when p_distinct then count(distinct e.work_order_id) else count(*) end)::int from public.itwo_events e where e.action = 'deadline_extended' and not e.is_test $$;
-- เวลาอ้างอิงของด่านที่ใบมาถึงขั้นปัจจุบัน = event ล่าสุดที่ไม่ใช่ deadline_extended · และเวลา event ขยายล่าสุด (อ่านตาราง itwo_events ต้องใช้สิทธิ์เจ้าของ)
create function pg_temp.stage_ref(p_id uuid) returns timestamptz language sql security definer as $$ select max(e.created_at) from public.itwo_events e where e.work_order_id = p_id and e.action <> 'deadline_extended' $$;
create function pg_temp.ext_time(p_id uuid) returns timestamptz language sql security definer as $$ select max(e.created_at) from public.itwo_events e where e.work_order_id = p_id and e.action = 'deadline_extended' $$;
-- ข้อความแจ้งผู้จัดการทั่วไปตอนจบงาน (XT-APPR เป็น general_manager)
create function pg_temp.gm_body(p_order text) returns text language sql security definer as $$
  select n.body from public.notifications n join public.employees e on e.id = n.recipient_id
  where n.action_url = '/office/work-order/' || p_order and n.title like '%[จบงาน]%' and e.employee_no = 'XT-APPR' $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Bangkok')::date $$;
-- ย้ายเวลา event ล่าสุดของ action นั้นไปข้างหน้า p_days วัน (ปิด trigger ผู้ใช้เฉพาะระหว่างแก้ แล้วเปิดคืน) เพื่อให้ "วันที่ส่งงาน" ต่างจากวันที่ขยาย
create function pg_temp.shift(p_id uuid, p_action text, p_days integer) returns void language plpgsql security definer as $$
begin
  alter table public.itwo_events disable trigger user;
  update public.itwo_events set created_at = created_at + make_interval(days => p_days)
   where id = (select max(id) from public.itwo_events where work_order_id = p_id and action = p_action);
  alter table public.itwo_events enable trigger user;
end $$;
create function pg_temp.who(p_order text, p_title_like text default '%') returns text language sql security definer as $$
  select coalesce(string_agg(distinct e.employee_no, ','), '')
  from public.notifications n join public.employees e on e.id = n.recipient_id
  where n.action_url = '/office/work-order/' || p_order and n.title like p_title_like
$$;

-- 1. โครงสร้าง ------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = 'itwo_deadline_extensions' and c.relkind = 'r' and c.relrowsecurity), 1, 'itwo_deadline_extensions exists with RLS enabled');
select ok(not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name = 'itwo_deadline_extensions' and g.grantee in ('anon', 'authenticated', 'PUBLIC', 'service_role')), 'nobody has a direct grant on the table (not even the secret key)');
select is((select count(*)::int from pg_policy p join pg_class c on c.oid = p.polrelid where c.relname = 'itwo_deadline_extensions' and p.polname = 'itwo_deadline_extensions_no_direct_access'), 1, 'it has the deny-all policy');
select is((select count(*)::int from pg_policy p join pg_class c on c.oid = p.polrelid where c.relname = 'itwo_deadline_extensions' and p.polname = 'lab_only_no_access' and not p.polpermissive), 1, 'and the restrictive lab-only policy');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'public.itwo_deadline_extensions'::regclass and not t.tgisinternal and t.tgname in ('itwo_deadline_extensions_sandbox_scope', 'itwo_deadline_extensions_append_only', 'itwo_deadline_extensions_no_truncate')), 3, 'it has the sandbox scope, append-only and no-truncate triggers');
select ok(array['itwo_deadline_extensions', 'itwo_comments', 'itwo_reworks', 'itwo_work_orders'] <@ private.sandbox_unguarded_tables(), 'the new table is registered in private.sandbox_unguarded_tables() next to the older itwo tables (no count check)');
select ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'itwo_events_action_check')) like '%deadline_extended%', 'the events check accepts deadline_extended');
select ok(position('itwo_deadline_extensions' in pg_get_functiondef('public.app_sandbox_purge_itwo()'::regprocedure)) > 0, 'the test-data purge knows the new table');
select ok(to_regprocedure('public.app_itwo_extend_deadline(uuid, date, text)') is not null, 'app_itwo_extend_deadline(uuid, date, text) exists');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'public.app_itwo_extend_deadline(uuid, date, text)'::regprocedure), 'and is SECURITY DEFINER with an empty search_path');
select ok(not has_function_privilege('anon', 'public.app_itwo_extend_deadline(uuid, date, text)', 'execute') and has_function_privilege('authenticated', 'public.app_itwo_extend_deadline(uuid, date, text)', 'execute'), 'anon cannot call it and authenticated can');
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('itwo_current_deadline', 'itwo_extend_rework_id', 'itwo_can_extend')), 'the private helpers are SECURITY DEFINER with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('itwo_current_deadline', 'itwo_extend_rework_id', 'itwo_can_extend') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'and closed to anon and authenticated');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('app_itwo_list_mine', 'app_itwo_list_it', 'app_itwo_list_pending_approvals', 'app_itwo_get_detail', 'app_itwo_dashboard', 'app_itwo_extend_deadline')), 6, 'each replaced or new public RPC exists exactly once (no leftover overload)');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'app\_itwo\_%' and (has_function_privilege('anon', p.oid, 'execute') or not has_function_privilege('authenticated', p.oid, 'execute'))), 'no itwo RPC is executable by anon (the dropped and recreated lists included) and authenticated can call them');
select ok(not exists (select 1 from private.lab_only_unguarded_functions() f where f like '%itwo%'), 'every itwo RPC still has the lab-only guard');
select is((select proargnames[array_length(proargnames, 1) - 2 : array_length(proargnames, 1)] from pg_proc where oid = 'public.app_itwo_list_mine()'::regprocedure), array['stage_since', 'extension_count', 'can_extend'], 'list_mine keeps its old columns and adds extension_count, can_extend at the end');
select is((select proargnames[array_length(proargnames, 1) - 1 : array_length(proargnames, 1)] from pg_proc where oid = 'public.app_itwo_list_it()'::regprocedure), array['stage_since', 'extension_count'], 'list_it keeps its old columns and adds extension_count at the end');

-- 2. ข้อมูลทดสอบ ----------------------------------------------------------
insert into public.departments (code, name_th, name_en) values
  ('ZXA', 'แผนกทดสอบ X-A (มีผู้จัดการ)', 'ZX A'), ('ZXB', 'แผนกทดสอบ X-B (ไม่มีผู้จัดการ)', 'ZX B');
insert into auth.users (id, email, raw_user_meta_data)
select ('4f700000-0000-0000-0000-0000000000' || n)::uuid, 'itx-u' || n || '@test.local', '{}'::jsonb
from unnest(array['01', '02', '03', '04', '05', '06', '07']) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@itx.test', d.id, r.id, v.uid::uuid, true
from (values
  ('XT-REQ', 'ZXA', 'staff', '4f700000-0000-0000-0000-000000000001'),
  ('XT-MGR', 'ZXA', 'department_manager', '4f700000-0000-0000-0000-000000000002'),
  ('XT-ADM', 'MGT', 'staff', '4f700000-0000-0000-0000-000000000003'),
  ('XT-APPR', 'MGT', 'general_manager', '4f700000-0000-0000-0000-000000000004'),
  ('XT-OTHER', 'ZXA', 'staff', '4f700000-0000-0000-0000-000000000005'),
  ('XT-REQB', 'ZXB', 'staff', '4f700000-0000-0000-0000-000000000006'),
  ('XT-SBXADMIN', 'MGT', 'admin', '4f700000-0000-0000-0000-000000000007')
) as v(no, dep, role, uid)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- XT-ADM = ผู้ดูแลงาน IT อย่างเดียว · XT-APPR = ผู้อนุมัติขั้น IT อย่างเดียว
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver)
select e.id, v.adm, v.appr from (values ('XT-ADM', true, false), ('XT-APPR', false, true)) v(no, adm, appr)
join public.employees e on e.employee_no = v.no;
-- persona ผู้แจ้ง/ผู้จัดการแผนกในโหมดทดสอบ
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, is_active, is_test) values
  ('SBX-XT-STAFF', 'ทดสอบ', 'ผู้แจ้ง ZXA', 'sbx-xt-staff@sandbox.local', (select id from public.departments where code = 'ZXA'), (select id from public.roles where code = 'staff'), false, true),
  ('SBX-XT-MGR', 'ทดสอบ', 'ผจก. ZXA', 'sbx-xt-mgr@sandbox.local', (select id from public.departments where code = 'ZXA'), (select id from public.roles where code = 'department_manager'), false, true);
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where is_test;
select count(set_config('test.e_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no like 'XT-%';

-- 3. ใบ o1: ก่อนอนุมัติครบขยายไม่ได้ ----------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.o1', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบหลักของรุ่น 1.20', (pg_temp.today() + 3), false)), true);
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'pending_dept', 'o1 waits for the department');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["cancel"]'::jsonb, 'the requester can only cancel while waiting for the department (no extend)');
select is((select can_extend from public.app_itwo_list_mine() where id = current_setting('t.o1')::uuid), false, 'list_mine says the requester cannot extend yet');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ขยายเวลาได้หลังอนุมัติครบทั้งสองขั้นแล้วเท่านั้น', 'extending before the department approves is refused');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.o1')::uuid) $$, 'the department manager approves');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'pending_it_mgr', 'o1 waits for the IT approver');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["cancel"]'::jsonb, 'still no extend while the IT step is open');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ขยายเวลาได้หลังอนุมัติครบทั้งสองขั้นแล้วเท่านั้น', 'extending before the IT approver approves is refused');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.o1')::uuid) $$, 'the IT approver approves');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'approved', 'o1 is fully approved');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["cancel", "extend_deadline"]'::jsonb, 'now the requester can cancel or extend the deadline');
select is((select can_extend::text || '/' || extension_count::text from public.app_itwo_list_mine() where id = current_setting('t.o1')::uuid), 'true/0', 'list_mine shows can_extend with no extension yet');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'extend_target', jsonb_build_object('rework_id', null, 'round_no', 0, 'current_due', pg_temp.today() + 3), 'the extend target is the order itself with the original date');

-- 4. ใครขยายไม่ได้ -----------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(5), true);
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '42501', 'เฉพาะผู้แจ้งเท่านั้นที่ขยายเวลาได้', 'a colleague of the same department cannot extend');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '42501', 'เฉพาะผู้แจ้งเท่านั้นที่ขยายเวลาได้', 'the department manager cannot extend');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '[]'::jsonb, 'and sees no extend button');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '42501', 'เฉพาะผู้แจ้งเท่านั้นที่ขยายเวลาได้', 'the IT approver cannot extend');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '42501', 'เฉพาะผู้แจ้งเท่านั้นที่ขยายเวลาได้', 'the IT admin cannot extend on behalf of the requester');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["start", "request_info"]'::jsonb, 'the IT admin only gets start and ask (no extend)');
set local role anon;
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '42501', null, 'anon cannot call the RPC');
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '42501', 'กรุณาเข้าสู่ระบบ', 'a signed-out session is asked to log in');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select throws_ok($$ select public.app_itwo_extend_deadline('00000000-0000-0000-0000-000000000000'::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ไม่พบใบสั่งงานนี้', 'an unknown order is not found');

-- 5. กติกาวันที่ + เหตุผล ----------------------------------------------------
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, null) $$, '23514', 'กรุณากรอกเหตุผลที่ขอขยายเวลา', 'a missing reason is refused');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, E'  \n\t ') $$, '23514', 'กรุณากรอกเหตุผลที่ขอขยายเวลา', 'a blank reason is refused');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 6, repeat('ก', 401)) $$, '23514', 'เหตุผลที่ขอขยายเวลาต้องไม่เกิน 400 ตัวอักษร', 'a reason longer than 400 characters is refused');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, null, 'รอข้อมูล') $$, '23514', 'กรุณาเลือกวันที่ใหม่', 'a missing date is refused');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() - 1, 'รอข้อมูล') $$, '23514', 'วันที่ใหม่ต้องไม่ใช่วันที่ผ่านมาแล้ว', 'a past date is refused');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 3, 'รอข้อมูล') $$, '23514', 'วันที่ใหม่ต้องหลังกำหนดปัจจุบัน (' || pg_temp.fmt(pg_temp.today() + 3) || ')', 'the same date as the current deadline is refused (with the current date in the message)');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 1, 'รอข้อมูล') $$, '23514', 'วันที่ใหม่ต้องหลังกำหนดปัจจุบัน (' || pg_temp.fmt(pg_temp.today() + 3) || ')', 'an earlier date (even today or later) is refused: the deadline can only move forward');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 1200, 'รอข้อมูล') $$, '23514', 'วันที่ใหม่ไกลเกินไป (ไม่เกิน 3 ปีนับจากวันนี้)', 'a date more than three years away is refused');
select is(jsonb_array_length(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'), 0, 'none of the refused attempts left an extension row');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'current_needed_date', (pg_temp.today() + 3)::text, 'and the deadline did not move');

-- 6. ขยายสำเร็จ + ผลที่อ่านได้ -----------------------------------------------
select set_config('t.x1', public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 7, E'รอข้อมูลจากซัพพลายเออร์\n  บริษัท X')::text, true);
select is((current_setting('t.x1')::jsonb)->>'new_date', (pg_temp.today() + 7)::text, 'the RPC returns the new date');
select is((current_setting('t.x1')::jsonb)->>'old_date', (pg_temp.today() + 3)::text, 'and the old date');
select is(((current_setting('t.x1')::jsonb)->>'round_no')::int, 0, 'round 0 = the order itself (not a rework round)');
select ok((current_setting('t.x1')::jsonb)->'rework_id' = 'null'::jsonb and (current_setting('t.x1')::jsonb)->>'extension_id' is not null, 'with no rework id and an extension id');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'needed_date', (pg_temp.today() + 3)::text, 'the original needed_date stays (evidence for ISO)');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'current_needed_date', (pg_temp.today() + 7)::text, 'the current deadline is the extended date');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'latest_due_date', (pg_temp.today() + 7)::text, 'latest_due_date follows the current deadline');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'extension_count', '1', 'one extension is counted');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'extend_target'->>'current_due', (pg_temp.today() + 7)::text, 'the extend target moved to the new date');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'->0->>'reason', 'รอข้อมูลจากซัพพลายเออร์ บริษัท X', 'the reason is kept on one line (newline and extra spaces collapsed)');
select is((public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'->0->>'old_date') || '>' || (public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'->0->>'new_date'), (pg_temp.today() + 3)::text || '>' || (pg_temp.today() + 7)::text, 'the extension row keeps the old and the new date');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'->0->>'by_employee_no', 'XT-REQ', 'and who did it');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'->0->>'round_no', '0', 'and that it was the order itself (round 0)');
select is((select e->>'reason' from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'events') e where e->>'action' = 'deadline_extended'),
  'ขยายวันที่ต้องการงาน จาก ' || pg_temp.fmt(pg_temp.today() + 3) || ' เป็น ' || pg_temp.fmt(pg_temp.today() + 7) || ': รอข้อมูลจากซัพพลายเออร์ บริษัท X', 'the timeline event (ISO signature) says from, to and why');
select is((select e->>'actor_employee_no' from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'events') e where e->>'action' = 'deadline_extended'), 'XT-REQ', 'signed by the requester');
select is((select needed_date::text || '/' || extension_count::text || '/' || can_extend::text from public.app_itwo_list_mine() where id = current_setting('t.o1')::uuid), (pg_temp.today() + 7)::text || '/1/true', 'list_mine shows the current date, the count and that it can still be extended');
-- ขยายครั้งที่ 2 ต้องเลยกำหนดปัจจุบัน (ไม่ใช่กำหนดเดิม)
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 7, 'ซ้ำ') $$, '23514', 'วันที่ใหม่ต้องหลังกำหนดปัจจุบัน (' || pg_temp.fmt(pg_temp.today() + 7) || ')', 'the second extension must pass the current (already extended) deadline');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 5, 'ถอยกลับ') $$, '23514', 'วันที่ใหม่ต้องหลังกำหนดปัจจุบัน (' || pg_temp.fmt(pg_temp.today() + 7) || ')', 'moving the deadline backwards (even past the original date) is refused');
select lives_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 10, 'รอข้อมูลอีกรอบ') $$, 'a second extension works (no limit on the number of times)');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'extension_count', '2', 'two extensions are counted');
select is((select string_agg((x->>'old_date') || '>' || (x->>'new_date'), ',' order by (x->>'id')::bigint) from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions') x), (pg_temp.today() + 3)::text || '>' || (pg_temp.today() + 7)::text || ',' || (pg_temp.today() + 7)::text || '>' || (pg_temp.today() + 10)::text, 'the chain is old->new, then the new one starts from the previous new date');
select is((select count(*)::int from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'events') e where e->>'action' = 'deadline_extended'), 2, 'each extension has its own event in the timeline');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["cancel", "extend_deadline"]'::jsonb, 'the button stays available after extending');
-- stage_since ต้องไม่ขยับเมื่อขยายเวลา: ย้ายเวลา event ขยายไปข้างหน้า 5 วันให้ต่างจากเวลาเดิมชัดเจน (ในทรานแซกชันเดียวกัน now() คงที่)
select pg_temp.shift(current_setting('t.o1')::uuid, 'deadline_extended', 5);
select ok(pg_temp.ext_time(current_setting('t.o1')::uuid) > pg_temp.stage_ref(current_setting('t.o1')::uuid), 'precondition: the extension event is later than the last real stage event');
select is((select stage_since from public.app_itwo_list_mine() where id = current_setting('t.o1')::uuid), pg_temp.stage_ref(current_setting('t.o1')::uuid), 'list_mine stage_since ignores deadline_extended (does not restart the waiting days)');
-- IT เห็นกำหนดปัจจุบัน + ป้ายขยาย
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is((select needed_date::text || '/' || extension_count::text from public.app_itwo_list_it() where id = current_setting('t.o1')::uuid), (pg_temp.today() + 10)::text || '/2', 'the IT list shows the current deadline and the extension count');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'current_needed_date', (pg_temp.today() + 10)::text, 'the IT admin sees the current deadline in the detail');
select is((select stage_since from public.app_itwo_list_it() where id = current_setting('t.o1')::uuid), pg_temp.stage_ref(current_setting('t.o1')::uuid), 'list_it stage_since ignores deadline_extended too');
select pg_temp.shift(current_setting('t.o1')::uuid, 'deadline_extended', -5);
select is(jsonb_array_length(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'), 2, 'and the whole extension history');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is((public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'->1->>'by_full_name') is not null, true, 'the department manager sees the extension history too (read only)');
select throws_ok($$ select * from public.itwo_deadline_extensions $$, '42501', null, 'the table cannot be read directly by a signed-in user');
select throws_ok($$ insert into public.itwo_deadline_extensions (work_order_id, old_date, new_date, reason, created_by) values (current_setting('t.o1')::uuid, current_date, current_date + 1, 'x', current_setting('test.p_sbx_xt_staff')::uuid) $$, '42501', null, 'nor written directly');

-- 7. เพิ่มได้อย่างเดียว ---------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ update public.itwo_deadline_extensions set reason = 'แก้ย้อนหลัง' where work_order_id = current_setting('t.o1')::uuid $$, '42501', 'ประวัติการดำเนินการแก้ไขย้อนหลังไม่ได้ (บันทึกสำหรับ ISO)', 'an extension row cannot be edited');
select throws_ok($$ delete from public.itwo_deadline_extensions where work_order_id = current_setting('t.o1')::uuid $$, '42501', 'ประวัติการดำเนินการลบไม่ได้ (บันทึกสำหรับ ISO)', 'cannot be deleted');
select throws_ok($$ truncate public.itwo_deadline_extensions $$, '42501', 'ประวัติการดำเนินการล้างทั้งตารางไม่ได้ (บันทึกสำหรับ ISO)', 'and the table cannot be truncated');
select throws_ok($$ update public.itwo_work_orders set needed_date = needed_date + 30 where id = current_setting('t.o1')::uuid $$, '42501', 'ใบสั่งงานแก้ไขเนื้อหาไม่ได้ เปลี่ยนได้แค่สถานะ (ถ้าต้องแก้ ให้ยกเลิกแล้วแจ้งใหม่)', 'the original needed_date of the order is still locked');
select throws_ok($$ insert into public.itwo_deadline_extensions (is_test, work_order_id, old_date, new_date, reason, created_by) values (false, current_setting('t.o1')::uuid, current_date + 5, current_date + 5, 'วันเท่าเดิม', current_setting('test.e_xt_req')::uuid) $$, '23514', null, 'a row whose new date is not later than the old date is refused by the table');
select throws_ok($$ insert into public.itwo_deadline_extensions (is_test, work_order_id, old_date, new_date, reason, created_by) values (false, current_setting('t.o1')::uuid, current_date + 5, current_date + 6, E'บรรทัด\nใหม่', current_setting('test.e_xt_req')::uuid) $$, '23514', null, 'a reason with control characters is refused by the table');

-- 8. แจ้งเตือน (ใบจริง) -----------------------------------------------------------
select is(pg_temp.who(current_setting('t.o1'), '%ผู้แจ้งขยายเวลา%'), 'XT-ADM', 'only the IT admin was notified of the extensions (not the requester, the manager or the IT approver)');
select is((select count(*)::int from public.notifications n where n.action_url = '/office/work-order/' || current_setting('t.o1') and n.title like '%ผู้แจ้งขยายเวลา%'), 2, 'one notification per extension');
select ok(exists (select 1 from public.notifications n where n.action_url = '/office/work-order/' || current_setting('t.o1') and n.title like '%ผู้แจ้งขยายเวลา%' and n.body like '%กำหนดใหม่ ' || pg_temp.fmt(pg_temp.today() + 7) || ' (เดิม ' || pg_temp.fmt(pg_temp.today() + 3) || ')%'), 'the message carries the new date and the old date');
select ok(exists (select 1 from public.notifications n where n.action_url = '/office/work-order/' || current_setting('t.o1') and n.title like '%ผู้แจ้งขยายเวลา%' and n.body like '%เหตุผล: รอข้อมูลจากซัพพลายเออร์ บริษัท X%'), 'and the reason');
select ok((select bool_and(n.title ~ '^ใบสั่งงาน IT06-[0-9]{2}/[0-9]+ ผู้แจ้งขยายเวลา$') from public.notifications n where n.action_url = '/office/work-order/' || current_setting('t.o1') and n.title like '%ผู้แจ้งขยายเวลา%'), 'the title names the order (document number) and says the requester extended the time');

-- 9. สถานะอื่น: IT เริ่มงาน / ถามผู้แจ้ง / ส่งงาน / จบ --------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_start(current_setting('t.o1')::uuid) $$, 'the IT admin starts o1');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'in_progress', 'o1 is in progress');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["cancel", "extend_deadline"]'::jsonb, 'extending is still possible while IT works');
select lives_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 12, 'งานยังรอข้อมูลจากภายนอก') $$, 'and works in progress');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_request_info(current_setting('t.o1')::uuid, 'ขอรายละเอียดเพิ่ม') $$, 'IT asks the requester (status need_info)');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'need_info', 'o1 waits for the requester answer');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["cancel", "provide_info", "extend_deadline"]'::jsonb, 'while waiting for the answer the requester can also extend');
select lives_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 14, repeat('ก', 400)) $$, 'and extending in need_info works (reason of exactly 400 characters is accepted)');
select is((select char_length(x->>'reason') from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions') x order by (x->>'id')::bigint desc limit 1), 400, 'the 400 character reason is kept whole in the extension row');
select is((select char_length(e->>'reason') from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'events') e where e->>'action' = 'deadline_extended' order by (e->>'id')::bigint desc limit 1) > 400, true, 'and reaches the timeline event (ISO) with the prefix, nothing cut');
select ok((select (e->>'reason') like '%' || repeat('ก', 400) from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'events') e where e->>'action' = 'deadline_extended' order by (e->>'id')::bigint desc limit 1), 'the event reason ends with the full 400 characters');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'need_info', 'the extension does not change the status');
select lives_ok($$ select public.app_itwo_provide_info(current_setting('t.o1')::uuid, 'ตอบแล้ว') $$, 'the requester answers');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_complete(current_setting('t.o1')::uuid) $$, 'IT delivers o1');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'it_closed', 'o1 waits for the requester to confirm');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["receive", "request_rework"]'::jsonb, 'after delivery there is no extend button');
select is((select can_extend::text from public.app_itwo_list_mine() where id = current_setting('t.o1')::uuid), 'false', 'list_mine agrees');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 20, 'ส่งงานแล้วแต่ขอเพิ่ม') $$, '23514', 'ใบนี้ IT ส่งงานแล้ว ขยายเวลาไม่ได้ ถ้างานยังไม่เรียบร้อยให้กด แก้ไขงาน', 'extending after delivery is refused (use rework instead)');

-- 10. รอบแก้ไข: ขยายกำหนดเสร็จของรอบล่าสุด -----------------------------------------
select lives_ok($$ select public.app_itwo_request_rework(current_setting('t.o1')::uuid, 'แก้ส่วนที่ 2', pg_temp.today() + 20) $$, 'the requester asks for a rework due in 20 days');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'status', 'in_progress', 'the order is back in progress');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["extend_deadline"]'::jsonb, 'during the rework round the requester can extend');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'extend_target'->>'round_no', '1', 'the target is the rework round 1');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'extend_target'->>'current_due', (pg_temp.today() + 20)::text, 'with the rework due date as the current date');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'extension_count', '0', 'the extension count restarts for the new target');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 14, 'ย้อนกลับไปกำหนดเดิมของใบ') $$, '23514', 'วันที่ใหม่ต้องหลังกำหนดปัจจุบัน (' || pg_temp.fmt(pg_temp.today() + 20) || ')', 'the new date is compared with the rework deadline, not the order deadline');
select set_config('t.x2', public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 25, 'ผู้ขายส่งของช้า')::text, true);
select is(((current_setting('t.x2')::jsonb)->>'round_no')::int, 1, 'the extension is recorded against rework round 1');
select ok((current_setting('t.x2')::jsonb)->>'rework_id' is not null, 'with the rework id');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'reworks'->0->>'due_date', (pg_temp.today() + 20)::text, 'the rework original due date stays');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'reworks'->0->>'current_due_date', (pg_temp.today() + 25)::text, 'the rework current due date is the extended one');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'current_needed_date', (pg_temp.today() + 14)::text, 'the order deadline stays at its last extended date');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'latest_due_date', (pg_temp.today() + 25)::text, 'latest_due_date is the rework current date');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->>'extension_count', '1', 'one extension for the rework target');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'deadline_extensions'->4->>'round_no', '1', 'the history shows which round was extended');
select is((select needed_date::text || '/' || rework_round::text || '/' || rework_due_date::text || '/' || extension_count::text from public.app_itwo_list_mine() where id = current_setting('t.o1')::uuid), (pg_temp.today() + 14)::text || '/1/' || (pg_temp.today() + 25)::text || '/1', 'list_mine: order date, round, current rework date and its extension count');
select ok((select e->>'reason' from jsonb_array_elements(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'events') e where e->>'action' = 'deadline_extended' order by (e->>'id')::bigint desc limit 1) like 'ขยายวันที่ต้องการงาน (แก้ไขครั้งที่ 1) จาก %', 'the event text says it was the rework round');
select is(pg_temp.who(current_setting('t.o1'), '%ผู้แจ้งขยายเวลา%'), 'XT-ADM', 'still only the IT admin is notified');
select is(pg_temp.cnt_notif(current_setting('t.o1')), 5, 'five extensions have five notifications (2 + in progress + need_info + rework)');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is((select needed_date::text || '/' || rework_due_date::text from public.app_itwo_list_it() where id = current_setting('t.o1')::uuid), (pg_temp.today() + 14)::text || '/' || (pg_temp.today() + 25)::text, 'the IT list shows both current dates');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.o1')::uuid) $$, 'IT delivers the rework');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '["receive", "request_rework"]'::jsonb, 'no extend after the second delivery either');
select lives_ok($$ select public.app_itwo_receive(current_setting('t.o1')::uuid) $$, 'the requester receives the work');
select ok(pg_temp.gm_body(current_setting('t.o1')) like '%ต้องการ ' || pg_temp.fmt(pg_temp.today() + 14), 'the general manager finished message shows the current (extended) deadline, not the original needed date');
select ok(pg_temp.gm_body(current_setting('t.o1')) not like '%' || pg_temp.fmt(pg_temp.today() + 3) || '%', 'and not the original date');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o1')::uuid, pg_temp.today() + 40, 'จบแล้ว') $$, '23514', 'ใบสั่งงานนี้จบงานแล้ว (ได้รับงานแล้ว)', 'a finished order cannot be extended');
select is(public.app_itwo_get_detail(current_setting('t.o1')::uuid)->'allowed_actions', '[]'::jsonb, 'and has no action');

-- 11. ใบอื่น: งานด่วนก่อนอนุมัติครบ / ยกเลิก / ไม่อนุมัติ -----------------------------
select set_config('t.o2', (select id::text from public.app_itwo_create('design', null, 'no', null, 'งานด่วนรุ่น 1.20', (pg_temp.today() + 2), true)), true);
select set_config('t.o3', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบที่จะยกเลิก', (pg_temp.today() + 2), false)), true);
select set_config('t.o4', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบที่จะไม่อนุมัติ', (pg_temp.today() + 2), false)), true);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_start(current_setting('t.o2')::uuid) $$, 'IT starts the urgent order before the approvals are complete');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o2')::uuid)->>'status', 'in_progress', 'the urgent order is in progress');
select is(public.app_itwo_get_detail(current_setting('t.o2')::uuid)->'allowed_actions', '["cancel"]'::jsonb, 'but the requester still cannot extend (approvals are not complete)');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o2')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ขยายเวลาได้หลังอนุมัติครบทั้งสองขั้นแล้วเท่านั้น', 'extending the urgent order before the approvals is refused');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.o2')::uuid) $$, 'the manager approves the urgent order');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o2')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ขยายเวลาได้หลังอนุมัติครบทั้งสองขั้นแล้วเท่านั้น', 'one approval is still not enough');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.o2')::uuid) $$, 'the IT approver approves the urgent order');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select is(public.app_itwo_get_detail(current_setting('t.o2')::uuid)->'allowed_actions', '["cancel", "extend_deadline"]'::jsonb, 'once both approved the urgent in-progress order can be extended');
select lives_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o2')::uuid, pg_temp.today() + 5, 'รอผู้ขาย') $$, 'and it works');
select lives_ok($$ select public.app_itwo_cancel(current_setting('t.o3')::uuid, 'ยกเลิกทดสอบ') $$, 'the requester cancels o3');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o3')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ใบสั่งงานนี้ถูกยกเลิกแล้ว', 'a cancelled order cannot be extended');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_reject(current_setting('t.o4')::uuid, 'ไม่อนุมัติทดสอบ') $$, 'the manager rejects o4');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o4')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ใบสั่งงานนี้ไม่อนุมัติไปแล้ว', 'a rejected order cannot be extended');
select is((select count(*)::int from public.app_itwo_list_mine() where can_extend), 1, 'only o2 can be extended in the requester list now (o1 finished, o3 cancelled, o4 rejected)');
-- ใบที่รออนุมัติยังแสดงกำหนดเดิมในรายการรออนุมัติ
select set_config('t.o5', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบรออนุมัติ', (pg_temp.today() + 4), false)), true);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select is((select needed_date::text from public.app_itwo_list_pending_approvals() where id = current_setting('t.o5')::uuid), (pg_temp.today() + 4)::text, 'the approvals list still shows the date of an order that waits for approval');

-- 12. แผนกไม่มีผู้จัดการ (อนุมัติครั้งเดียวนับสองขั้น) ขยายได้ ---------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select set_config('t.o6', (select id::text from public.app_itwo_create('design', null, 'no', null, 'แผนกไม่มีผู้จัดการ', (pg_temp.today() + 2), false)), true);
select is(public.app_itwo_get_detail(current_setting('t.o6')::uuid)->>'status', 'pending_it_mgr', 'a department without a manager goes straight to the IT approver');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o6')::uuid, pg_temp.today() + 6, 'รอข้อมูล') $$, '23514', 'ขยายเวลาได้หลังอนุมัติครบทั้งสองขั้นแล้วเท่านั้น', 'extending before the IT approver acts is refused');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.o6')::uuid) $$, 'one click of the IT approver counts for both steps');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(6), true);
select is(public.app_itwo_get_detail(current_setting('t.o6')::uuid)->'allowed_actions', '["cancel", "extend_deadline"]'::jsonb, 'then the requester of that department can extend too');

-- 13. แดชบอร์ด: ตรงเวลา/เกินกำหนดเทียบกำหนดหลังขยาย ---------------------------------
-- ใบ d1: กำหนด D+1 ขยายเป็น D+6 · ใบ d2: กำหนด D+1 ไม่ขยาย · ทั้งสองใบ IT ส่งงานแล้ว (ย้ายเวลาส่งงานเป็น D+4: d1 ทันกำหนดที่ขยาย d2 เกินกำหนด)
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.d1', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบแดชบอร์ดที่ขยาย', (pg_temp.today() + 1), false)), true);
select set_config('t.d2', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบแดชบอร์ดที่ไม่ขยาย', (pg_temp.today() + 1), false)), true);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.d1')::uuid) $$, 'the manager approves d1');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.d2')::uuid) $$, 'and d2');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.d1')::uuid) $$, 'the IT approver approves d1');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.d2')::uuid) $$, 'and d2');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select lives_ok($$ select public.app_itwo_extend_deadline(current_setting('t.d1')::uuid, pg_temp.today() + 6, 'รอข้อมูลบุคคลที่สาม') $$, 'the requester extends d1 to D+6');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_start(current_setting('t.d1')::uuid) $$, 'IT starts d1');
select lives_ok($$ select public.app_itwo_start(current_setting('t.d2')::uuid) $$, 'and d2');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.d1')::uuid) $$, 'IT delivers d1');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.d2')::uuid) $$, 'and d2');
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.shift(current_setting('t.d1')::uuid, 'completed', 4), pg_temp.shift(current_setting('t.d2')::uuid, 'completed', 4);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select is(public.app_itwo_dashboard(pg_temp.today() + 3, pg_temp.today() + 10, 'day')->'performance'->>'delivered', '2', 'the dashboard counts the two deliveries dated D+4');
select is(public.app_itwo_dashboard(pg_temp.today() + 3, pg_temp.today() + 10, 'day')->'performance'->>'on_time', '1', 'on time = the extended order (D+4 is before the extended D+6)');
select is(public.app_itwo_dashboard(pg_temp.today() + 3, pg_temp.today() + 10, 'day')->'performance'->>'late', '1', 'late = the order that was not extended (D+4 is after D+1)');
select is(public.app_itwo_dashboard(pg_temp.today() + 3, pg_temp.today() + 10, 'day')->'performance'->>'extended', '1', 'and one of the delivered orders had its deadline extended');
select is((public.app_itwo_dashboard(pg_temp.today() - 1, pg_temp.today() + 10, 'month')->'extensions'->>'count')::int, pg_temp.cnt_ext_events(false), 'extensions.count equals the extension events in the range');
select is((public.app_itwo_dashboard(pg_temp.today() - 1, pg_temp.today() + 10, 'month')->'extensions'->>'orders')::int, pg_temp.cnt_ext_events(true), 'and extensions.orders the distinct orders');
select is(public.app_itwo_dashboard(pg_temp.today() + 100, pg_temp.today() + 101, 'day')->'extensions', '{"count": 0, "orders": 0}'::jsonb, 'an empty range gives zero extensions');
select is(public.app_itwo_dashboard(pg_temp.today() + 100, pg_temp.today() + 101, 'day')->'performance'->>'extended', '0', 'and zero extended deliveries');
-- คีย์เดิมของแดชบอร์ดยังอยู่ครบ (เพิ่มคีย์อย่างเดียว)
select ok(public.app_itwo_dashboard(pg_temp.today() - 1, pg_temp.today() + 10, 'month') ?& array['range', 'totals', 'by_type', 'by_department', 'series', 'performance', 'rework', 'questions', 'extensions'], 'the dashboard keeps every old key and adds extensions');

-- 14. โหมดทดสอบ + ล้างข้อมูลทดสอบ ------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select set_config('t.n_before', (select count(*)::text from public.notifications), true);
select set_config('t.real_ext', (select count(*)::text from public.itwo_deadline_extensions where not is_test), true);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_xt_staff')::uuid) $$, 'the admin enters the test mode as the requester persona');
select set_config('t.t1', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบทดสอบขยายเวลา', (pg_temp.today() + 2), false)), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_xt_mgr')::uuid) $$, 'switch to the department manager persona');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.t1')::uuid) $$, 'the manager persona approves');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'switch to the IT admin persona');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.t1')::uuid) $$, 'the IT persona approves the IT step');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_xt_staff')::uuid) $$, 'back to the requester persona');
select is(public.app_itwo_get_detail(current_setting('t.t1')::uuid)->'allowed_actions', '["cancel", "extend_deadline"]'::jsonb, 'the persona requester sees the extend button on the test order');
select throws_ok($$ select public.app_itwo_extend_deadline(current_setting('t.o2')::uuid, pg_temp.today() + 9, 'ข้ามโหมด') $$, '23514', 'ไม่พบใบสั่งงานนี้', 'a persona cannot extend a real order');
select lives_ok($$ select public.app_itwo_extend_deadline(current_setting('t.t1')::uuid, pg_temp.today() + 8, 'ทดสอบในโหมดทดสอบ') $$, 'the persona extends the test order');
select is(public.app_itwo_get_detail(current_setting('t.t1')::uuid)->>'current_needed_date', (pg_temp.today() + 8)::text, 'the test order has the new deadline');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itwo_deadline_extensions where is_test), 1, 'one test extension row exists');
select is((select count(*)::text from public.notifications), current_setting('t.n_before'), 'the test extension created no notification (no email, no push, no bell)');
select is((select count(*)::text from public.itwo_deadline_extensions where not is_test), current_setting('t.real_ext'), 'and no real extension row changed');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_xt_staff')::uuid) $$, 'the admin enters the test mode to purge');
select lives_ok($$ select public.app_sandbox_purge_itwo() $$, 'the purge runs');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itwo_deadline_extensions where is_test), 0, 'the purge removed the test extension rows');
select is((select count(*)::text from public.itwo_deadline_extensions where not is_test), current_setting('t.real_ext'), 'and kept every real extension row');
select is((select count(*)::int from public.itwo_events where not is_test and action = 'deadline_extended'), (select count(*)::int from public.itwo_deadline_extensions where not is_test), 'every real extension still has its event (one event per extension)');
select throws_ok($$ delete from public.itwo_deadline_extensions $$, '42501', 'ประวัติการดำเนินการลบไม่ได้ (บันทึกสำหรับ ISO)', 'real extension rows still cannot be deleted after a purge');

select * from finish();
rollback;
