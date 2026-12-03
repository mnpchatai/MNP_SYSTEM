-- ทดสอบ 20270201010000_office_gm_notify_admin_view.sql (เจ้าของตัดสิน 03/12/2026)
--   A) โครงสร้าง: ฟังก์ชัน/trigger ใหม่ (SECURITY DEFINER, search_path ว่าง, ถอนสิทธิ์ anon/authenticated) · ไม่มี RPC สาธารณะใหม่ · ไม่ replace office_notify
--   B) helper กลาง office_is_system_admin / office_notify_role: ผู้รับตาม coalesce(acting_role_id, role_id) · active/ไม่ถูกลบ/ไม่ใช่บัญชีทดสอบ · exclude · role ไม่รู้จัก
--   C) แจ้งเตือนผู้จัดการทั่วไปเมื่อใบ "จบจริง": itwo/itrp received, itar acknowledged และ applied ของ revoke_all
--      ผู้จัดการทั่วไปตัวจริง + admin ที่ทำหน้าที่แทน (acting) ได้ · admin ที่ไม่ได้ตั้ง acting / บัญชี inactive / คนอื่นไม่ได้ · ผู้แจ้งที่เป็นผู้จัดการทั่วไปเองไม่ได้ซ้ำ
--      ก่อนจบงานไม่มีข้อความ [จบงาน] · ใบทดสอบ (โหมดทดสอบ) ไม่ส่ง
--   D) ผู้ดูแลระบบ (role_id = admin) เห็นทุกใบแบบอ่านอย่างเดียว: get_detail / list_it / my_role.can_view_all / พิมพ์ (ใช้ get_detail) · แต่อนุมัติ/เริ่ม/ส่งงาน/ยืนยันรับไม่ได้
--      และ "อนุมัติแทน" ใบของผู้อนุมัติขั้น IT ยังเป็นของหัวหน้า IT (is_it_viewer) เท่านั้น — admin ธรรมดา และ admin ที่ทำหน้าที่แทนผู้จัดการทั่วไป อนุมัติแทนไม่ได้
-- ผู้ใช้ทดสอบเป็นบัญชีจริงใหม่ (G-*) ในแผนกทดสอบ ZGA/ZGB
begin;

create extension if not exists pgtap with schema extensions;
select plan(138);

create function pg_temp.sub(n integer) returns text language sql as $$
  select format('{"sub":"5a100000-0000-0000-0000-%s","role":"authenticated"}', lpad(n::text, 12, '0')) $$;
-- รหัสพนักงานของผู้รับแจ้งเตือนของใบ (เรียงตามรหัส) ที่หัวข้อตรงรูปแบบ · ต้องเรียกด้วยสิทธิ์เจ้าของตาราง
create function pg_temp.who(p_url text, p_title_like text default '%') returns text language sql as $$
  select coalesce(string_agg(e.employee_no, ',' order by e.employee_no), '')
  from public.notifications n join public.employees e on e.id = n.recipient_id
  where n.action_url = p_url and n.title like p_title_like $$;
create function pg_temp.total(p_url text) returns integer language sql as $$
  select count(*)::int from public.notifications n where n.action_url = p_url $$;
create function pg_temp.items(p_id uuid) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('item_id', i ->> 'id', 'decision', 'applied') order by (i ->> 'line_no')::int) from jsonb_array_elements(public.app_itar_get_detail(p_id) -> 'items') i $$;

-- 1. โครงสร้าง ------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', true);
select ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('office_is_system_admin', 'office_notify_role', 'itwo_notify_gm_done', 'itrp_notify_gm_done', 'itar_notify_gm_done', 'itwo_is_staff', 'itrp_is_staff', 'itar_is_staff')), 'the new and replaced private functions are SECURITY DEFINER with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('office_is_system_admin', 'office_notify_role', 'itwo_notify_gm_done', 'itrp_notify_gm_done', 'itar_notify_gm_done', 'itwo_is_staff', 'itrp_is_staff', 'itar_is_staff') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'none of them can be called by anon or authenticated');
select is((select count(*)::int from pg_trigger t where not t.tgisinternal and t.tgname in ('itwo_events_notify_gm', 'itrp_events_notify_gm', 'itar_events_notify_gm') and t.tgtype & 1 = 1 and t.tgtype & 2 = 0 and (t.tgtype & 4) = 4), 3, 'the three row level AFTER INSERT triggers exist');
select is((select count(*)::int from pg_trigger t where t.tgrelid = 'public.itwo_events'::regclass and t.tgname = 'itwo_events_notify'), 1, 'and the existing per-module notification trigger is untouched');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like '%notify_role%' or p.proname like '%gm_done%' or p.proname like '%system_admin%')), 0, 'no public RPC was added (the browser cannot send these notifications)');
select ok(position('general_manager' in pg_get_functiondef('private.office_notify(uuid, text, text, text, uuid)'::regprocedure)) = 0, 'the shared private.office_notify was not replaced (it knows no role)');

-- 2. ข้อมูลทดสอบ ----------------------------------------------------------
insert into public.departments (code, name_th, name_en) values ('ZGA', 'แผนกทดสอบ G-A (มีผู้จัดการ)', 'ZG A'), ('ZGB', 'แผนกทดสอบ G-B', 'ZG B');
insert into auth.users (id, email, raw_user_meta_data)
select ('5a100000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'gm-u' || n || '@test.local', '{}'::jsonb from generate_series(1, 13) n;
insert into public.employees (employee_no, first_name, last_name, email, department_id, role_id, auth_user_id, is_active)
select v.no, 'ทดสอบ', v.no, lower(v.no) || '@gm.test', d.id, r.id, ('5a100000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, v.active
from (values
  (1, 'G-REQ', 'ZGA', 'staff', true),
  (2, 'G-MGR', 'ZGA', 'department_manager', true),
  (3, 'G-ADM', 'MGT', 'staff', true),
  (4, 'G-HEAD', 'MGT', 'staff', true),
  (5, 'G-GM1', 'MGT', 'general_manager', true),
  (6, 'G-GM2OFF', 'MGT', 'general_manager', false),
  (7, 'G-ADMIN', 'MGT', 'admin', true),
  (8, 'G-ADMGM', 'MGT', 'admin', true),
  (9, 'G-ADM2', 'MGT', 'staff', true),
  (10, 'G-GMREQ', 'ZGA', 'general_manager', true),
  (11, 'G-ADMOFF', 'MGT', 'admin', false),
  (12, 'G-OTHER', 'ZGB', 'staff', true),
  (13, 'G-REQ2', 'ZGA', 'staff', true)
) as v(n, no, dep, role, active)
join public.departments d on d.code = v.dep join public.roles r on r.code = v.role;
-- G-ADMGM = admin ที่ตั้ง "ทำหน้าที่แทน" เป็นผู้จัดการทั่วไป (หน้า Admin) · G-ADMIN = admin เต็มรูปแบบ (acting ว่าง)
update public.employees set acting_role_id = (select id from public.roles where code = 'general_manager') where employee_no = 'G-ADMGM';
-- G-ADM = ผู้ดูแลงาน IT + ผู้อนุมัติขั้น IT (+ itas_admins สำหรับบันทึกสิทธิ์) · G-ADM2 = ผู้ดูแลงาน IT · G-HEAD = หัวหน้า IT (ดูอย่างเดียว)
insert into public.itwo_staff (employee_id, is_it_admin, is_it_approver, is_it_viewer)
select e.id, v.adm, v.appr, v.head
from (values ('G-ADM', true, true, false), ('G-ADM2', true, false, false), ('G-HEAD', false, false, true)) v(no, adm, appr, head)
join public.employees e on e.employee_no = v.no;
insert into public.itas_admins (employee_id, is_test) select e.id, false from public.employees e where e.employee_no = 'G-ADM';
select count(set_config('t.e_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no like 'G-%';
select count(set_config('test.p_' || lower(replace(employee_no, '-', '_')), id::text, true)) from public.employees where employee_no in ('SBX-IT-STAFF', 'SBX-IT-ADMIN', 'SBX-IT-APPROVER', 'SBX-MGT-GM');
select is(pg_temp.total('/office/work-order/nothing'), 0, 'no notification exists for a fake link before the tests');

-- 3. helper กลาง: office_is_system_admin / office_notify_role -------------------
select is(private.office_is_system_admin(current_setting('t.e_g_admin')::uuid), true, 'system admin: role_id = admin');
select is(private.office_is_system_admin(current_setting('t.e_g_admgm')::uuid), true, 'system admin: an admin acting as general manager is still the real admin (role_id, not acting)');
select is(private.office_is_system_admin(current_setting('t.e_g_gm1')::uuid), false, 'a real general manager is not a system admin');
select is(private.office_is_system_admin(current_setting('t.e_g_adm')::uuid), false, 'IT staff is not a system admin');
select is(private.office_is_system_admin(current_setting('t.e_g_admoff')::uuid), false, 'an inactive admin is not a system admin');
select is(private.office_is_system_admin(null), false, 'null employee');
select is(private.office_notify_role('general_manager', 'ทดสอบบทบาท', 'x', '/office/work-order/role-1'), 3, 'office_notify_role: the two real general managers and the admin acting as one (inactive general manager and plain admin get nothing)');
select is(pg_temp.who('/office/work-order/role-1'), 'G-ADMGM,G-GM1,G-GMREQ', 'those three exactly (the inactive GM, the plain admin, the test persona SBX-MGT-GM and all other roles are skipped)');
select is(private.office_notify_role('general_manager', 'ยกเว้นคน', 'x', '/office/work-order/role-2', array[current_setting('t.e_g_gm1')::uuid]), 2, 'office_notify_role: an excluded person is skipped');
select is(pg_temp.who('/office/work-order/role-2'), 'G-ADMGM,G-GMREQ', 'and the others still get it');
select is(private.office_notify_role('general_manager', 'ยกเว้นคนไม่มี', 'x', '/office/work-order/role-3', null), 3, 'a null exclude list means nobody excluded');
select is(private.office_notify_role('no_such_role', 'ไม่มีบทบาท', 'x', '/office/work-order/role-4'), 0, 'an unknown role sends nothing');
select is(private.office_notify_role('  ', 'บทบาทว่าง', 'x', '/office/work-order/role-4'), 0, 'a blank role sends nothing');
select is(private.office_notify_role(null, 'บทบาท null', 'x', '/office/work-order/role-4'), 0, 'a null role sends nothing');
select is(private.office_notify_role('admin', 'บทบาท admin', 'x', '/office/work-order/role-5'), 1, 'the helper is general: role "admin" reaches the admin without acting (acting admin counts as its acting role)');
select is(pg_temp.who('/office/work-order/role-5'), 'G-ADMIN', 'only G-ADMIN');
select is(private.office_notify_role('general_manager', repeat('ห', 300), 'x', '/office/work-order/role-6'), 3, 'a long title is accepted per person');
select is((select max(char_length(n.title)) from public.notifications n where n.action_url = '/office/work-order/role-6'), 200, 'and cut to 200 characters by the shared office_notify');
-- ผู้จัดการทั่วไปที่ไม่ใช่ตัวกรองแผนก ID ได้อีเมล+push ตามปกติ (คิวเดียวกับโมดูล)
select is((select n.email_status || '/' || n.push_status from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/work-order/role-1' and e.employee_no = 'G-GM1'), 'pending/pending', 'the notification is queued for email and push like every other office notification');

-- 4. ใบสั่งงาน IT: ครบวงจร → แจ้งผู้จัดการทั่วไปเมื่อผู้แจ้งยืนยันรับงานเท่านั้น ---------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.w1', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบสั่งงานจบงาน', ((now() at time zone 'Asia/Bangkok')::date + 3), false)), true);
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w1')::uuid) $$, 'the department manager approves');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w1')::uuid) $$, 'the IT approver approves');
select lives_ok($$ select public.app_itwo_start(current_setting('t.w1')::uuid) $$, 'IT starts');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.w1')::uuid) $$, 'IT delivers');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/work-order/' || current_setting('t.w1'), '%[จบงาน]%'), '', 'before the requester receives the work nobody gets the finished message (delivering is not finishing)');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select lives_ok($$ select public.app_itwo_receive(current_setting('t.w1')::uuid) $$, 'the requester confirms receipt');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/work-order/' || current_setting('t.w1'), '%[จบงาน]%'), 'G-ADMGM,G-GM1,G-GMREQ', 'receipt: the real general managers and the admin acting as one are told');
select is((select n.title from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/work-order/' || current_setting('t.w1') and e.employee_no = 'G-GM1'), '[จบงาน] ใบสั่งงาน ' || (select doc_no from public.itwo_work_orders where id = current_setting('t.w1')::uuid), 'the title carries the document number');
select is((select n.body from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/work-order/' || current_setting('t.w1') and e.employee_no = 'G-GM1'), 'ผู้แจ้งรับงานแล้ว · ทดสอบ G-REQ · แผนกทดสอบ G-A (มีผู้จัดการ) · งานออกแบบ · ต้องการ ' || private.office_format_date((now() at time zone 'Asia/Bangkok')::date + 3), 'the body: received · requester · department · type · needed date');
select is((select count(*)::int from public.notifications n where n.action_url = '/office/work-order/' || current_setting('t.w1') and n.title like '%[จบงาน]%'), 3, 'exactly one finished message per general manager (the requester is not one of them)');
select is((select string_agg(distinct n.kind, ',') from public.notifications n where n.action_url = '/office/work-order/' || current_setting('t.w1') and n.title like '%[จบงาน]%'), 'event', 'they are normal event rows (bell, email, push)');
-- ผู้แจ้งเป็นผู้จัดการทั่วไปเอง: ไม่ส่งซ้ำถึงตัวเอง แต่ผู้จัดการทั่วไปคนอื่นยังได้
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(10), true);
select set_config('t.w2', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ผู้แจ้งเป็นผู้จัดการทั่วไป', ((now() at time zone 'Asia/Bangkok')::date + 3), false)), true);
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w2')::uuid) $$, 'department approval of the general manager''s own request');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w2')::uuid) $$, 'IT approval');
select lives_ok($$ select public.app_itwo_start(current_setting('t.w2')::uuid) $$, 'IT starts');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.w2')::uuid) $$, 'IT delivers');
select set_config('request.jwt.claims', pg_temp.sub(10), true);
select lives_ok($$ select public.app_itwo_receive(current_setting('t.w2')::uuid) $$, 'the general manager receives his own request');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/work-order/' || current_setting('t.w2'), '%[จบงาน]%'), 'G-ADMGM,G-GM1', 'the requester who is a general manager is not told about his own request; the other general managers are');
-- ใบด่วน: หัวข้อขึ้นต้น 🚨 [ด่วน] เหมือนข้อความอื่นของใบด่วน
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.w3', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบด่วน', ((now() at time zone 'Asia/Bangkok')::date + 3), true)), true);
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w3')::uuid) $$, 'urgent: department approval');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w3')::uuid) $$, 'urgent: IT approval');
select lives_ok($$ select public.app_itwo_start(current_setting('t.w3')::uuid) $$, 'urgent: IT starts');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.w3')::uuid) $$, 'urgent: IT delivers');
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select lives_ok($$ select public.app_itwo_receive(current_setting('t.w3')::uuid) $$, 'urgent: the requester receives');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select n.title from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/work-order/' || current_setting('t.w3') and n.title like '%[จบงาน]%' and e.employee_no = 'G-GM1'), '🚨 [ด่วน] [จบงาน] ใบสั่งงาน ' || (select doc_no from public.itwo_work_orders where id = current_setting('t.w3')::uuid), 'an urgent request keeps the urgent prefix on the finished message');

-- 5. โหมดทดสอบ: ใบทดสอบจบงานแล้วไม่ส่งถึงผู้จัดการทั่วไป ---------------------------------------
select set_config('t.n_before', (select count(*)::text from public.notifications), true);
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid) $$, 'the admin enters the test mode as the requester persona');
select set_config('t.t1', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบทดสอบจบงาน', ((now() at time zone 'Asia/Bangkok')::date + 3), false)), true);
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_admin')::uuid) $$, 'switch to the IT persona (admin + approver)');
select lives_ok($$ select public.app_itwo_approve(current_setting('t.t1')::uuid) $$, 'the persona approves');
select lives_ok($$ select public.app_itwo_start(current_setting('t.t1')::uuid) $$, 'the persona starts');
select lives_ok($$ select public.app_itwo_complete(current_setting('t.t1')::uuid) $$, 'the persona delivers');
select lives_ok($$ select public.app_sandbox_enter(current_setting('test.p_sbx_it_staff')::uuid) $$, 'back to the requester persona');
select lives_ok($$ select public.app_itwo_receive(current_setting('t.t1')::uuid) $$, 'the persona receives the test order');
select lives_ok($$ select public.app_sandbox_exit() $$, 'the admin leaves the test mode');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*)::int from public.itwo_events e where e.work_order_id = current_setting('t.t1')::uuid and e.action = 'received' and e.is_test), 1, 'the test order was received (the ISO event exists)');
select is((select count(*)::text from public.notifications), current_setting('t.n_before'), 'but no notification row was added by the whole test-mode flow (no general manager message either)');

-- 6. ใบแจ้งซ่อมคอมพิวเตอร์: received -------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.r1', (select id::text from public.app_itrp_create(null, 'PC-01', 'repair', null, 'computer', null, 'เปิดเครื่องไม่ติด', false)), true);
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r1')::uuid) $$, 'repair: the department manager approves');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r1')::uuid) $$, 'repair: the IT approver approves');
select lives_ok($$ select public.app_itrp_start(current_setting('t.r1')::uuid) $$, 'repair: IT starts');
select lives_ok($$ select public.app_itrp_complete(current_setting('t.r1')::uuid, 'สายหลวม', 'usage', null, 'internal', null, 'เสียบสายใหม่', null) $$, 'repair: IT delivers');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/repair/' || current_setting('t.r1'), '%[จบงาน]%'), '', 'repair: delivering is not finishing');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select lives_ok($$ select public.app_itrp_receive(current_setting('t.r1')::uuid) $$, 'repair: the requester confirms receipt');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/repair/' || current_setting('t.r1'), '%[จบงาน]%'), 'G-ADMGM,G-GM1,G-GMREQ', 'repair: the general managers are told on receipt');
select is((select n.title from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/repair/' || current_setting('t.r1') and e.employee_no = 'G-GM1' and n.title like '%[จบงาน]%'), '[จบงาน] ใบแจ้งซ่อม ' || (select doc_no from public.itrp_requests where id = current_setting('t.r1')::uuid), 'repair: the title carries the document number');
select is((select n.body from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/repair/' || current_setting('t.r1') and e.employee_no = 'G-GM1' and n.title like '%[จบงาน]%'), 'ผู้แจ้งรับงานแล้ว · ทดสอบ G-REQ · แผนกทดสอบ G-A (มีผู้จัดการ) · PC-01 · ซ่อม', 'repair: the body names the requester, department, device and kind');

-- 7. ใบขอสิทธิ์: acknowledged (ผู้ใช้รับทราบ) และ applied ของ revoke_all -----------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itua_save_folder('GF', 'โฟลเดอร์ทดสอบผู้จัดการทั่วไป', null, 10) $$, 'a folder to ask for');
select lives_ok($$ select public.app_itua_save_user(null, '{"auth_id": "g.user", "name_th": "ผู้ใช้ทะเบียนทดสอบ", "department_code": "ZGA", "division": "office"}'::jsonb) $$, 'a register user');
select set_config('t.u1', (select e ->> 'id' from jsonb_array_elements(public.app_itua_list_users('g.user') -> 'items') e where e ->> 'auth_id' = 'g.user'), true);
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select set_config('t.a1', (select id::text from public.app_itar_create('change', 'ขอสิทธิ์ทดสอบ', '[{"kind":"folder","target":"GF","to":"R"}]'::jsonb, null)), true);
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a1')), 'access: the department manager approves');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a1')), 'access: the IT approver approves');
select lives_ok(format($$ select public.app_itar_start('%s') $$, current_setting('t.a1')), 'access: IT starts');
select lives_ok(format($$ select public.app_itar_apply('%s', pg_temp.items('%s'), '%s'::uuid, null, true) $$, current_setting('t.a1'), current_setting('t.a1'), current_setting('t.u1')), 'access: IT records the rights (links the employee)');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/access/' || current_setting('t.a1'), '%[จบงาน]%'), '', 'access: recording the rights is not the end (the user still has to acknowledge)');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(1), true);
select lives_ok(format($$ select public.app_itar_acknowledge('%s') $$, current_setting('t.a1')), 'access: the user acknowledges');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/access/' || current_setting('t.a1'), '%[จบงาน]%'), 'G-ADMGM,G-GM1,G-GMREQ', 'access: the general managers are told when the user acknowledges (the requester, who clicked, is not)');
select is((select n.title from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/access/' || current_setting('t.a1') and e.employee_no = 'G-GM1' and n.title like '%[จบงาน]%'), '[จบงาน] ใบขอสิทธิ์ ' || (select doc_no from public.itar_requests where id = current_setting('t.a1')::uuid), 'access: the title carries the document number');
select ok((select n.body from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/access/' || current_setting('t.a1') and e.employee_no = 'G-GM1' and n.title like '%[จบงาน]%') like 'ผู้ใช้รับทราบสิทธิ์แล้ว · ทดสอบ G-REQ%', 'access: the body says the user acknowledged');
select is((select count(*)::int from public.notifications n where n.action_url = '/office/access/' || current_setting('t.a1') and n.title like '%[จบงาน]%'), 3, 'access: one finished message per general manager');
-- revoke_all จบทันทีเมื่อ IT apply (ไม่มี acknowledged): IT admin ที่ไม่ใช่ผู้อนุมัติยื่น
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(9), true);
select set_config('t.a2', (select id::text from public.app_itar_create('revoke_all', 'พนักงานลาออก', '[]'::jsonb, jsonb_build_object('employee_id', current_setting('t.e_g_req')))), true);
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a2')), 'revoke: the department manager approves');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a2')), 'revoke: the IT approver approves');
select lives_ok(format($$ select public.app_itar_start('%s') $$, current_setting('t.a2')), 'revoke: IT starts');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/access/' || current_setting('t.a2'), '%[จบงาน]%'), '', 'revoke: nothing before the rights are revoked');
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok(format($$ select public.app_itar_apply('%s', '[]'::jsonb) $$, current_setting('t.a2')), 'revoke: IT revokes everything (the request is finished at once)');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.who('/office/access/' || current_setting('t.a2'), '%[จบงาน]%'), 'G-ADMGM,G-GM1,G-GMREQ', 'revoke: the general managers are told when everything is revoked');
select ok((select n.body from public.notifications n join public.employees e on e.id = n.recipient_id where n.action_url = '/office/access/' || current_setting('t.a2') and e.employee_no = 'G-GM1' and n.title like '%[จบงาน]%') like 'ยกเลิกสิทธิ์ทั้งหมดเรียบร้อยแล้ว · %', 'revoke: the body says all rights were revoked');
select ok(not exists (select 1 from public.notifications n where n.action_url like '/office/access/%' and n.title like '%[จบงาน]%' and (n.title || ' ' || n.body) ~* '(password|รหัสผ่าน|secret)'), 'no finished message mentions a password or a secret');

-- 8. ผู้ดูแลระบบ (role_id = admin) เห็นทุกใบแบบอ่านอย่างเดียว ----------------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(13), true);
select set_config('t.w4', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบที่ admin ดู', ((now() at time zone 'Asia/Bangkok')::date + 3), false)), true);
select set_config('t.r4', (select id::text from public.app_itrp_create(null, 'PC-02', 'repair', null, 'computer', null, 'จอดับ', false)), true);
select set_config('t.a4', (select id::text from public.app_itar_create('change', 'ขอสิทธิ์ให้ admin ดู', '[{"kind":"folder","target":"GF","to":"R"}]'::jsonb, null)), true);
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select is((public.app_itwo_my_role() ->> 'can_view_all')::boolean, true, 'itwo my_role: admin can_view_all');
select is(((public.app_itwo_my_role() ->> 'is_it_admin')::boolean or (public.app_itwo_my_role() ->> 'is_it_approver')::boolean or (public.app_itwo_my_role() ->> 'is_it_viewer')::boolean or (public.app_itwo_my_role() ->> 'is_dept_approver')::boolean), false, 'itwo my_role: but none of the working or approving flags');
select is((public.app_itrp_my_role() ->> 'can_view_all')::boolean, true, 'itrp my_role: admin can_view_all');
select is((public.app_itar_my_role() ->> 'can_view_all')::boolean, true, 'itar my_role: admin can_view_all');
select is(((public.app_itar_my_role() ->> 'is_it_admin')::boolean or (public.app_itar_my_role() ->> 'is_it_approver')::boolean or (public.app_itar_my_role() ->> 'is_it_viewer')::boolean), false, 'itar my_role: and no IT flags either');
select is(public.app_itwo_get_detail(current_setting('t.w4')::uuid) ->> 'id', current_setting('t.w4'), 'itwo: the admin opens any order (detail, which also feeds the print page)');
select is(public.app_itrp_get_detail(current_setting('t.r4')::uuid) ->> 'id', current_setting('t.r4'), 'itrp: the admin opens any request');
select is(public.app_itar_get_detail(current_setting('t.a4')::uuid) ->> 'id', current_setting('t.a4'), 'itar: the admin opens any request');
select ok((select count(*) from public.app_itwo_list_it() where id = current_setting('t.w4')::uuid) = 1, 'itwo: the admin sees the order in the all-orders list');
select ok((select count(*) from public.app_itrp_list_it() where id = current_setting('t.r4')::uuid) = 1, 'itrp: the admin sees the request in the all-requests list');
select ok((select count(*) from public.app_itar_list_it() where id = current_setting('t.a4')::uuid) = 1, 'itar: the admin sees the request in the all-requests list');
select is(jsonb_array_length(coalesce(public.app_itwo_get_detail(current_setting('t.w4')::uuid) -> 'allowed_actions', '[]'::jsonb)), 0, 'itwo: the admin gets no action buttons from the detail');
select is(jsonb_array_length(coalesce(public.app_itrp_get_detail(current_setting('t.r4')::uuid) -> 'allowed_actions', '[]'::jsonb)), 0, 'itrp: the admin gets no action buttons from the detail');
select is(jsonb_array_length(coalesce(public.app_itar_get_detail(current_setting('t.a4')::uuid) -> 'allowed_actions', '[]'::jsonb)), 0, 'itar: the admin gets no action buttons from the detail');
select throws_ok($$ select public.app_itwo_approve(current_setting('t.w4')::uuid) $$, '42501', null, 'itwo: the admin cannot approve (department step)');
select throws_ok($$ select public.app_itrp_approve(current_setting('t.r4')::uuid) $$, '42501', null, 'itrp: the admin cannot approve (department step)');
select throws_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a4')), '42501', null, 'itar: the admin cannot approve (department step)');
select set_config('request.jwt.claims', pg_temp.sub(2), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w4')::uuid) $$, 'the department manager approves the itwo order');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r4')::uuid) $$, 'and the repair request');
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a4')), 'and the access request');
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select throws_ok($$ select public.app_itwo_approve(current_setting('t.w4')::uuid) $$, '42501', null, 'itwo: the admin cannot approve the IT step either');
select throws_ok($$ select public.app_itrp_approve(current_setting('t.r4')::uuid) $$, '42501', null, 'itrp: the admin cannot approve the IT step either');
select throws_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a4')), '42501', null, 'itar: the admin cannot approve the IT step either');
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w4')::uuid) $$, 'the IT approver approves the itwo order');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r4')::uuid) $$, 'and the repair request');
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a4')), 'and the access request');
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select throws_ok($$ select public.app_itwo_start(current_setting('t.w4')::uuid) $$, '42501', null, 'itwo: the admin cannot start the work');
select throws_ok($$ select public.app_itrp_start(current_setting('t.r4')::uuid) $$, '42501', null, 'itrp: the admin cannot start the work');
select throws_ok(format($$ select public.app_itar_start('%s') $$, current_setting('t.a4')), '42501', null, 'itar: the admin cannot take the work');
select throws_ok($$ select public.app_itwo_complete(current_setting('t.w4')::uuid) $$, '42501', null, 'itwo: the admin cannot deliver');
select throws_ok($$ select public.app_itwo_receive(current_setting('t.w4')::uuid) $$, '42501', null, 'itwo: the admin cannot confirm receipt for the requester');
select throws_ok($$ select public.app_itwo_set_staff('G-REQ', true, false) $$, '42501', null, 'itwo: the admin cannot grant IT rights to anybody');
-- ผู้ใช้ทั่วไปและผู้อนุมัติแผนกของแผนกอื่นยังไม่เห็นใบของคนอื่น (การเปลี่ยนแปลงไม่รั่ว)
select set_config('request.jwt.claims', pg_temp.sub(12), true);
select is((public.app_itwo_my_role() ->> 'can_view_all')::boolean, false, 'a plain employee: can_view_all stays false');
select throws_ok($$ select public.app_itwo_get_detail(current_setting('t.w4')::uuid) $$, '42501', null, 'a plain employee still cannot open someone else''s order');
select throws_ok($$ select count(*) from public.app_itwo_list_it() $$, '42501', null, 'and still has no IT list');
-- admin ที่ปิดใช้งาน/บัญชีทดสอบไม่ได้สิทธิ์เห็นทุกใบ (ตรวจที่ตัวช่วยตรงๆ)
reset role;
select set_config('request.jwt.claims', '', true);
select is(private.itwo_is_staff(current_setting('t.e_g_admoff')::uuid), false, 'an inactive admin has no view-all');
select is(private.itrp_is_staff(current_setting('t.e_g_admin')::uuid) and private.itar_is_staff(current_setting('t.e_g_admin')::uuid), true, 'the admin has view-all in the other two modules too');
select is(private.itar_is_staff(current_setting('t.e_g_gm1')::uuid), false, 'a real general manager gets no view-all from the role');

-- 9. "อนุมัติแทน" ยังผูกกับธง is_it_viewer เท่านั้น: ใบของผู้อนุมัติขั้น IT ----------------------------
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.sub(3), true);
select set_config('t.w5', (select id::text from public.app_itwo_create('design', null, 'no', null, 'ใบของผู้อนุมัติขั้น IT', ((now() at time zone 'Asia/Bangkok')::date + 3), false)), true);
select set_config('t.r5', (select id::text from public.app_itrp_create(null, 'PC-03', 'repair', null, 'computer', null, 'ผู้อนุมัติแจ้งเอง', false)), true);
select set_config('t.a5', (select id::text from public.app_itar_create('change', 'ผู้อนุมัติขอสิทธิ์เอง', '[{"kind":"folder","target":"GF","to":"R"}]'::jsonb, null)), true);
select is((select s.status from public.app_itwo_list_mine() s where s.id = current_setting('t.w5')::uuid), 'pending_it_mgr', 'itwo: the order of the IT approver waits at the IT step');
select throws_ok($$ select public.app_itwo_approve(current_setting('t.w5')::uuid) $$, '42501', null, 'itwo: the IT approver cannot approve his own order');
select set_config('request.jwt.claims', pg_temp.sub(7), true);
select throws_ok($$ select public.app_itwo_approve(current_setting('t.w5')::uuid) $$, '42501', null, 'itwo: a plain admin cannot approve in place of the head of IT');
select throws_ok($$ select public.app_itrp_approve(current_setting('t.r5')::uuid) $$, '42501', null, 'itrp: a plain admin cannot approve in place of the head of IT');
select throws_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a5')), '42501', null, 'itar: a plain admin cannot approve in place of the head of IT');
select set_config('request.jwt.claims', pg_temp.sub(8), true);
select throws_ok($$ select public.app_itwo_approve(current_setting('t.w5')::uuid) $$, '42501', null, 'itwo: an admin acting as general manager cannot either');
select throws_ok($$ select public.app_itrp_approve(current_setting('t.r5')::uuid) $$, '42501', null, 'itrp: an admin acting as general manager cannot either');
select throws_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a5')), '42501', null, 'itar: an admin acting as general manager cannot either');
select is((select count(*)::int from public.app_itwo_list_pending_approvals()), 0, 'and the admin has nothing waiting in the approvals tab');
select set_config('request.jwt.claims', pg_temp.sub(4), true);
select lives_ok($$ select public.app_itwo_approve(current_setting('t.w5')::uuid) $$, 'itwo: the head of IT (is_it_viewer) approves in place');
select lives_ok($$ select public.app_itrp_approve(current_setting('t.r5')::uuid) $$, 'itrp: the head of IT approves in place');
select lives_ok(format($$ select public.app_itar_approve('%s') $$, current_setting('t.a5')), 'itar: the head of IT approves in place');

select * from finish();
rollback;
