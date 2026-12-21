-- ทดสอบ 20270202010000_requester_edit_request.sql: ผู้แจ้งแก้ไขรายละเอียดใบที่ส่งแล้ว
--   1) แก้ได้: ใบทั่วไปและใบแจ้งซ่อม MT ที่ยังไม่มีมติ (pending_approval) · ใบ more_info (หลังขั้นแรกอนุมัติ มีหมายเหตุขั้นและแจ้งผู้อนุมัติเดิม)
--      ลงประวัติ request_edits เฉพาะช่องที่เปลี่ยน (ค่าเดิม/ค่าใหม่) · แจ้งผู้อนุมัติขั้นปัจจุบัน · ไม่แตะขั้นอนุมัติ ไม่เขียน request_status_history
--   2) แก้ไม่ได้: คนอื่น ผู้อนุมัติ admin · ขั้นอนุมัติแล้วระหว่าง pending_approval · อนุมัติ/ไม่อนุมัติ/ยกเลิกแล้ว · MT ที่มีช่างแล้ว · IT_REPAIR
--      ช่อง/ค่าที่ไม่ถูกต้อง (คีย์ details ที่ไม่รู้จัก cc_other_note ชนิดข้อมูล ความยาว) · ไม่มีอะไรเปลี่ยน
--   3) สิทธิ์: anon เรียกไม่ได้ · ผู้ล็อกอินแก้/เพิ่ม/ลบ request_edits ตรง ๆ ไม่ได้ · อ่านได้เฉพาะคนที่เปิดใบได้
begin;

create extension if not exists pgtap with schema extensions;
select no_plan();

-- คน: ผู้แจ้ง (employee จาก seed) · พนักงานอื่น · ผจก.โรงงาน · ผจก.ทั่วไป · admin (seed) · ช่าง
insert into auth.users (id, email, raw_user_meta_data) values
  ('91000000-0000-0000-0000-000000000001', 'ed-requester@mnp.local', '{}'::jsonb),
  ('91000000-0000-0000-0000-000000000002', 'ed-other@mnp.local', '{}'::jsonb),
  ('91000000-0000-0000-0000-000000000003', 'ed-factory@mnp.local', '{}'::jsonb),
  ('91000000-0000-0000-0000-000000000004', 'ed-general@mnp.local', '{}'::jsonb),
  ('91000000-0000-0000-0000-000000000005', 'ed-admin@mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '91000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000003';
update public.employees set auth_user_id = '91000000-0000-0000-0000-000000000005' where id = '50000000-0000-0000-0000-000000000001';
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id) values
  ('91000000-0000-0000-0000-000000000012', 'ED-OTHER', 'ทดสอบ', 'พนักงานอื่น', 'ed-other@mnp.local', 'พนักงาน',
   '10000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000002'),
  ('91000000-0000-0000-0000-000000000013', 'ED-FM', 'ทดสอบ', 'ผู้จัดการโรงงาน', 'ed-factory@mnp.local', 'ผู้จัดการโรงงาน',
   '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', '91000000-0000-0000-0000-000000000003'),
  ('91000000-0000-0000-0000-000000000014', 'ED-GM', 'ทดสอบ', 'ผู้จัดการทั่วไป', 'ed-general@mnp.local', 'ผู้จัดการทั่วไป',
   '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000006', '91000000-0000-0000-0000-000000000004'),
  ('91000000-0000-0000-0000-000000000015', 'ED-TECH', 'ทดสอบ', 'ช่าง', 'ed-tech@mnp.local', 'ช่าง',
   '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', null);
insert into public.approval_module_permissions (employee_id, request_type_id)
select e.id, t.id
from public.employees e cross join public.request_types t
where e.employee_no in ('ED-FM', 'ED-GM') and t.code in ('MANAGEMENT', 'MT_REPAIR')
on conflict do nothing;

-- ใบทั่วไป (ผู้แจ้งเดียวกันทั้งหมด) + ขั้นอนุมัติ 2 ขั้นเหมือนใบจริง
insert into public.requests (id, request_no, request_type_id, requester_id, department_id, title, description, details, status, current_step)
select v.id, 'ED-TMP', t.id, '50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000007',
       v.title, v.description, v.details::jsonb, v.status::public.request_status, v.current_step
from (values
  ('91000000-0000-0000-0000-000000000101'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN1', 'รายละเอียดเดิม GEN1',
   '{"attachment_note":"เอกสารเดิม","cc_other_note":"สำเนาเดิม"}', 'pending_approval', 1),
  ('91000000-0000-0000-0000-000000000102'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN2', 'รายละเอียดเดิม GEN2', '{}', 'pending_approval', 1),
  ('91000000-0000-0000-0000-000000000103'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN3', 'รายละเอียดเดิม GEN3', '{}', 'more_info', 2),
  ('91000000-0000-0000-0000-000000000104'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN4', 'รายละเอียดเดิม GEN4', '{}', 'pending_approval', 2),
  ('91000000-0000-0000-0000-000000000105'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN5', 'รายละเอียดเดิม GEN5', '{}', 'approved', 0),
  ('91000000-0000-0000-0000-000000000106'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN6', 'รายละเอียดเดิม GEN6', '{}', 'rejected', 1),
  ('91000000-0000-0000-0000-000000000107'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN7', 'รายละเอียดเดิม GEN7', '{}', 'cancelled', 1),
  ('91000000-0000-0000-0000-000000000108'::uuid, 'IT_REPAIR', 'หัวข้อเดิม GEN8', 'รายละเอียดเดิม GEN8', '{"asset_code":"PC-1"}', 'pending_approval', 1),
  ('91000000-0000-0000-0000-000000000109'::uuid, 'MANAGEMENT', 'หัวข้อเดิม GEN9', 'รายละเอียดเดิม GEN9', '{}', 'more_info', 1)
) v(id, type_code, title, description, details, status, current_step)
join public.request_types t on t.code = v.type_code;

insert into public.approval_steps (request_id, step_order, step_name, approver_role_id)
select r.id, s.n, s.name, s.role_id
from public.requests r
cross join (values
  (1, 'ผู้จัดการโรงงาน', '20000000-0000-0000-0000-000000000005'::uuid),
  (2, 'ผู้จัดการทั่วไป', '20000000-0000-0000-0000-000000000006'::uuid)
) s(n, name, role_id)
where r.id::text like '91000000-0000-0000-0000-0000000001%';

-- GEN3: ผจก.โรงงานอนุมัติแล้ว ผจก.ทั่วไปขอข้อมูลเพิ่ม · GEN4: ผจก.โรงงานอนุมัติแล้ว รอ ผจก.ทั่วไป
update public.approval_steps set status = 'approved', acted_by = '91000000-0000-0000-0000-000000000013', acted_at = now(), comment = 'อนุมัติ'
where request_id in ('91000000-0000-0000-0000-000000000103', '91000000-0000-0000-0000-000000000104') and step_order = 1;
update public.approval_steps set status = 'more_info', acted_by = '91000000-0000-0000-0000-000000000014', acted_at = now(), comment = 'ขอรายละเอียดเพิ่ม'
where request_id = '91000000-0000-0000-0000-000000000103' and step_order = 2;
-- GEN9: ขั้นแรกขอข้อมูลเพิ่ม (ยังไม่มีขั้นที่อนุมัติ)
update public.approval_steps set status = 'more_info', acted_by = '91000000-0000-0000-0000-000000000013', acted_at = now(), comment = 'ขอรายละเอียดเพิ่ม'
where request_id = '91000000-0000-0000-0000-000000000109' and step_order = 1;

-- ใบแจ้งซ่อม MT สามใบ สร้างผ่าน RPC จริงเพื่อให้หัวข้อเป็นรูปแบบเดียวกับที่ใช้งานจริง
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_create_repair_request(
  (select m.department_id from public.machines m join public.departments d on d.id = m.department_id
   where m.is_active and d.is_active and d.is_repair_site order by m.code limit 1),
  (select m.id from public.machines m join public.departments d on d.id = m.department_id
   where m.is_active and d.is_active and d.is_repair_site order by m.code limit 1),
  'repair', 'ED_MT1 ท่อรั่วที่ข้อต่อ', false, date '2030-01-15') $$, 'requester creates MT request 1');
select lives_ok($$ select public.app_create_repair_request(
  (select m.department_id from public.machines m join public.departments d on d.id = m.department_id
   where m.is_active and d.is_active and d.is_repair_site order by m.code limit 1),
  (select m.id from public.machines m join public.departments d on d.id = m.department_id
   where m.is_active and d.is_active and d.is_repair_site order by m.code limit 1),
  'repair', 'ED_MT2 มอเตอร์ร้อน') $$, 'requester creates MT request 2');
select lives_ok($$ select public.app_create_repair_request(
  (select m.department_id from public.machines m join public.departments d on d.id = m.department_id
   where m.is_active and d.is_active and d.is_repair_site order by m.code limit 1),
  (select m.id from public.machines m join public.departments d on d.id = m.department_id
   where m.is_active and d.is_active and d.is_repair_site order by m.code limit 1),
  'repair', 'ED_MT3 สายพานหลวม') $$, 'requester creates MT request 3');
reset role;

create temp table mt_ids as
  select 'mt1'::text as k, id from public.requests where description like 'ED_MT1%'
  union all select 'mt2', id from public.requests where description like 'ED_MT2%'
  union all select 'mt3', id from public.requests where description like 'ED_MT3%';
grant select on pg_temp.mt_ids to authenticated;
-- MT2 มีช่างผู้รับผิดชอบ (assignee_id) · MT3 มีแถวในตารางช่าง
update public.requests set assignee_id = '91000000-0000-0000-0000-000000000015' where id = (select id from pg_temp.mt_ids where k = 'mt2');
insert into public.request_technicians (request_id, technician_id)
values ((select id from pg_temp.mt_ids where k = 'mt3'), '91000000-0000-0000-0000-000000000015');

select is((select count(*)::int from pg_temp.mt_ids), 3, 'three MT requests exist');
select is((select count(*)::int from public.notifications where request_id = (select id from pg_temp.mt_ids where k = 'mt1')
           and recipient_id = '91000000-0000-0000-0000-000000000013' and title = 'มีคำร้องรออนุมัติ'), 1, 'baseline: the factory manager has the creation notification only');

-- 0. โครงสร้างและสิทธิ์ ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_edit_request(uuid, jsonb)', 'execute'), 'anon cannot execute app_edit_request');
select ok(has_function_privilege('authenticated', 'public.app_edit_request(uuid, jsonb)', 'execute'), 'authenticated can execute app_edit_request');
select ok(not has_table_privilege('authenticated', 'public.request_edits', 'insert')
          and not has_table_privilege('authenticated', 'public.request_edits', 'update')
          and not has_table_privilege('authenticated', 'public.request_edits', 'delete')
          and has_table_privilege('authenticated', 'public.request_edits', 'select')
          and not has_table_privilege('anon', 'public.request_edits', 'select'),
  'request_edits: authenticated can only select, anon has nothing');
select ok((select relrowsecurity from pg_class where oid = 'public.request_edits'::regclass), 'request_edits has RLS enabled');
select ok(exists (select 1 from pg_policy where polrelid = 'public.request_edits'::regclass and polname = 'lab_only_no_access'), 'request_edits has the lab-only guard policy');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.request_edits'::regclass and tgname = 'sandbox_guard' and not tgisinternal), 'request_edits has the sandbox guard trigger');

-- 1. ไม่ได้ล็อกอิน -------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000101', '{"description":"ไม่ได้ล็อกอิน"}'::jsonb) $$,
  'AUTH_REQUIRED', 'no session cannot edit');

-- 2. คนอื่นแก้ไม่ได้ (ใบ GEN2 ยังไม่มีมติ) ---------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"description":"คนอื่นแก้"}'::jsonb) $$,
  'NOT_AUTHORIZED', 'another employee cannot edit');
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"description":"ผู้อนุมัติแก้"}'::jsonb) $$,
  'NOT_AUTHORIZED', 'the current approver cannot edit the content');
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"description":"ผู้อนุมัติขั้นถัดไปแก้"}'::jsonb) $$,
  'NOT_AUTHORIZED', 'a later approver cannot edit the content');
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"description":"admin แก้"}'::jsonb) $$,
  'NOT_AUTHORIZED', 'admin cannot edit the content');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-0000000009ff', '{"description":"ไม่มีใบนี้"}'::jsonb) $$,
  'REQUEST_NOT_FOUND', 'an unknown request id is refused');

-- 3. ผู้แจ้ง: ค่าที่ไม่ถูกต้อง (ทุกข้อไม่ควรเปลี่ยนอะไร) -----------------------------------------
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', null) $$, 'INVALID_CHANGES', 'null changes are refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '[]'::jsonb) $$, 'INVALID_CHANGES', 'array changes are refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{}'::jsonb) $$, 'NO_CHANGES', 'an empty patch changes nothing');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"description":"รายละเอียดเดิม GEN2"}'::jsonb) $$,
  'NO_CHANGES', 'saving the same value is refused as no change');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"title":"  หัวข้อเดิม GEN2  "}'::jsonb) $$,
  'NO_CHANGES', 'surrounding spaces do not count as a change');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"title":"ab"}'::jsonb) $$, 'INVALID_TITLE', 'title shorter than 3 is refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"title":7}'::jsonb) $$, 'INVALID_TITLE', 'non-text title is refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', jsonb_build_object('title', repeat('ก', 201))) $$,
  'INVALID_TITLE', 'title longer than 200 is refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"description":"  x  "}'::jsonb) $$, 'INVALID_DESCRIPTION', 'description shorter than 3 is refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', jsonb_build_object('description', repeat('ก', 5001))) $$,
  'INVALID_DESCRIPTION', 'description longer than 5000 is refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"request_type_id":"x"}'::jsonb) $$, 'INVALID_CHANGES', 'the type cannot be edited');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"request_no":"X-1"}'::jsonb) $$, 'INVALID_CHANGES', 'the request number cannot be edited');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"cc_department_ids":[]}'::jsonb) $$, 'INVALID_CHANGES', 'cc departments cannot be edited');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"needed_date":"2030-01-01"}'::jsonb) $$, 'INVALID_CHANGES', 'needed_date belongs to MT only');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"details":{"evil_key":"x"}}'::jsonb) $$, 'INVALID_DETAILS', 'an unknown detail key is refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"details":{"cc_other_note":"x"}}'::jsonb) $$,
  'INVALID_DETAILS', 'cc_other_note (part of the cc departments) is not editable');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"details":{"attachment_note":5}}'::jsonb) $$, 'INVALID_DETAILS', 'a non-text detail value is refused');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"details":{"attachment_note":null}}'::jsonb) $$, 'INVALID_DETAILS', 'a null detail value is refused (use an empty text to remove)');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102', '{"details":[]}'::jsonb) $$, 'INVALID_DETAILS', 'details must be an object');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000102',
  jsonb_build_object('details', jsonb_build_object('attachment_note', repeat('ก', 2001)))) $$, 'INVALID_DETAILS', 'a detail value longer than 2000 is refused');

-- 4. ผู้แจ้งแก้ใบทั่วไปที่ยังไม่มีมติ (GEN1) ---------------------------------------------------
select lives_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000101',
  '{"title":"หัวข้อใหม่ GEN1","description":"รายละเอียดใหม่ GEN1","details":{"attachment_note":"เอกสารใหม่"}}'::jsonb) $$,
  'requester edits a generic request that has no decision yet');
reset role;

select results_eq(
  $$ select title, description, details ->> 'attachment_note', details ->> 'cc_other_note', status::text, current_step
     from public.requests where id = '91000000-0000-0000-0000-000000000101' $$,
  $$ values ('หัวข้อใหม่ GEN1', 'รายละเอียดใหม่ GEN1', 'เอกสารใหม่', 'สำเนาเดิม', 'pending_approval', 1) $$,
  'the request has the new values, keeps the cc note and stays at the same status and step'
);
select is(
  (select last_changed_by from public.requests where id = '91000000-0000-0000-0000-000000000101'),
  '50000000-0000-0000-0000-000000000003'::uuid, 'last_changed_by is the requester');
select is((select count(*)::int from public.request_edits where request_id = '91000000-0000-0000-0000-000000000101'), 1, 'one history row is written');
select results_eq(
  $$ select edited_by, status_at_edit::text, after_step_name, old_values, new_values
     from public.request_edits where request_id = '91000000-0000-0000-0000-000000000101' $$,
  $$ values ('50000000-0000-0000-0000-000000000003'::uuid, 'pending_approval', null::text,
     '{"title":"หัวข้อเดิม GEN1","description":"รายละเอียดเดิม GEN1","details":{"attachment_note":"เอกสารเดิม"}}'::jsonb,
     '{"title":"หัวข้อใหม่ GEN1","description":"รายละเอียดใหม่ GEN1","details":{"attachment_note":"เอกสารใหม่"}}'::jsonb) $$,
  'the history row has the actor, the status and the old and new values'
);
select is((select count(*)::int from public.request_status_history where request_id = '91000000-0000-0000-0000-000000000101'), 0,
  'an edit never writes request_status_history (it would reset the waiting-since time)');
select results_eq(
  $$ select step_order, status::text, acted_at is null from public.approval_steps
     where request_id = '91000000-0000-0000-0000-000000000101' order by step_order $$,
  $$ values (1, 'pending', true), (2, 'pending', true) $$,
  'approval steps are untouched'
);
select results_eq(
  $$ select n.recipient_id, n.title, split_part(n.body, E'\n', 1), n.action_url from public.notifications n
     where n.request_id = '91000000-0000-0000-0000-000000000101' $$,
  $$ values ('91000000-0000-0000-0000-000000000013'::uuid,
     'ผู้แจ้งแก้ไขรายละเอียดใบ ' || (select request_no from public.requests where id = '91000000-0000-0000-0000-000000000101'),
     (select request_no from public.requests where id = '91000000-0000-0000-0000-000000000101') || ' · หัวข้อใหม่ GEN1',
     '/requests/91000000-0000-0000-0000-000000000101') $$,
  'only the approver of the current step is notified, with the agreed title, first body line and link'
);

-- แก้ซ้ำเฉพาะบางช่อง: เก็บเฉพาะช่องที่เปลี่ยน · ลบช่อง details ด้วยค่าว่าง · ใส่ช่องที่ฟอร์มกำหนดกลับ
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000101', '{"description":"รายละเอียดแก้อีกครั้ง GEN1"}'::jsonb) $$,
  'requester edits only the description');
select lives_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000101', '{"details":{"attachment_note":"   "}}'::jsonb) $$,
  'an empty detail value removes the field');
reset role;
select results_eq(
  $$ select old_values, new_values from public.request_edits
     where request_id = '91000000-0000-0000-0000-000000000101' order by created_at offset 1 limit 1 $$,
  $$ values ('{"description":"รายละเอียดใหม่ GEN1"}'::jsonb, '{"description":"รายละเอียดแก้อีกครั้ง GEN1"}'::jsonb) $$,
  'a partial edit stores only the changed field'
);
select results_eq(
  $$ select old_values, new_values from public.request_edits
     where request_id = '91000000-0000-0000-0000-000000000101' order by created_at offset 2 limit 1 $$,
  $$ values ('{"details":{"attachment_note":"เอกสารใหม่"}}'::jsonb, '{"details":{"attachment_note":null}}'::jsonb) $$,
  'removing a detail field stores old value and null'
);
select results_eq(
  $$ select details ? 'attachment_note', details ->> 'cc_other_note' from public.requests where id = '91000000-0000-0000-0000-000000000101' $$,
  $$ values (false, 'สำเนาเดิม') $$,
  'the detail field is gone and the other detail keys remain'
);

-- 5. ใบที่แก้ไม่ได้ ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000104', '{"description":"แก้หลังขั้นแรกอนุมัติ"}'::jsonb) $$,
  'REQUEST_NOT_EDITABLE', 'pending_approval after a step was approved is not editable');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000105', '{"description":"แก้ใบที่อนุมัติแล้ว"}'::jsonb) $$,
  'REQUEST_NOT_EDITABLE', 'an approved request is not editable');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000106', '{"description":"แก้ใบที่ไม่อนุมัติ"}'::jsonb) $$,
  'REQUEST_NOT_EDITABLE', 'a rejected request is not editable');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000107', '{"description":"แก้ใบที่ยกเลิก"}'::jsonb) $$,
  'REQUEST_NOT_EDITABLE', 'a cancelled request is not editable');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000108', '{"description":"แก้ใบ IT"}'::jsonb) $$,
  'REQUEST_TYPE_NOT_EDITABLE', 'IT_REPAIR is not editable here');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt2'), '{"description":"แก้หลังมีช่าง assignee"}'::jsonb) $$,
  'REQUEST_NOT_EDITABLE', 'an MT request with an assignee is not editable');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt3'), '{"description":"แก้หลังมีช่างในชุด"}'::jsonb) $$,
  'REQUEST_NOT_EDITABLE', 'an MT request with a technician row is not editable');
reset role;
select is((select count(*)::int from public.request_edits where request_id in (
  '91000000-0000-0000-0000-000000000104', '91000000-0000-0000-0000-000000000105', '91000000-0000-0000-0000-000000000106',
  '91000000-0000-0000-0000-000000000107', '91000000-0000-0000-0000-000000000108')), 0, 'refused edits leave no history');

-- 6. more_info หลังขั้นแรกอนุมัติ (GEN3) ----------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000103', '{"description":"รายละเอียดแก้ตามที่ขอ GEN3"}'::jsonb) $$,
  'requester edits a request waiting for more information');
reset role;
select results_eq(
  $$ select status_at_edit::text, after_step_name, old_values, new_values from public.request_edits
     where request_id = '91000000-0000-0000-0000-000000000103' $$,
  $$ values ('more_info', 'ผู้จัดการโรงงาน',
     '{"description":"รายละเอียดเดิม GEN3"}'::jsonb, '{"description":"รายละเอียดแก้ตามที่ขอ GEN3"}'::jsonb) $$,
  'the history notes the step that approved before the edit'
);
select results_eq(
  $$ select step_order, status::text, acted_by from public.approval_steps
     where request_id = '91000000-0000-0000-0000-000000000103' order by step_order $$,
  $$ values (1, 'approved', '91000000-0000-0000-0000-000000000013'::uuid), (2, 'more_info', '91000000-0000-0000-0000-000000000014'::uuid) $$,
  'earlier approvals stay valid and the more_info step is untouched'
);
select is((select status::text from public.requests where id = '91000000-0000-0000-0000-000000000103'), 'more_info', 'the request stays in more_info (resubmit is a separate action)');
select results_eq(
  $$ select recipient_id, title, split_part(body, E'\n', 1) from public.notifications where request_id = '91000000-0000-0000-0000-000000000103' $$,
  $$ values ('91000000-0000-0000-0000-000000000013'::uuid,
     'ผู้แจ้งแก้ไขรายละเอียดใบ ' || (select request_no from public.requests where id = '91000000-0000-0000-0000-000000000103'),
     (select request_no from public.requests where id = '91000000-0000-0000-0000-000000000103') || ' · หัวข้อเดิม GEN3') $$,
  'the approver of the earlier step is notified (the approver who asked for information is not)'
);
select ok(
  (select body from public.notifications where request_id = '91000000-0000-0000-0000-000000000103') like '%' || E'\n' || 'หมายเหตุ: แก้ไขหลังที่ท่านอนุมัติแล้ว' || E'\n' || '%',
  'the "edited after you approved" remark is kept as its own body line'
);

-- ส่งข้อมูลกลับเป็นอีกการกระทำหนึ่ง แล้วใบกลับไปรอ ผจก.ทั่วไป ซึ่งมีขั้นแรกอนุมัติแล้ว จึงแก้ไม่ได้อีก
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_resubmit_request('91000000-0000-0000-0000-000000000103', 'แก้แล้วครับ') $$, 'requester resubmits after the edit');
select throws_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000103', '{"description":"แก้อีกหลังส่งกลับ"}'::jsonb) $$,
  'REQUEST_NOT_EDITABLE', 'after resubmitting, a request with an approved step is no longer editable');

-- 7. more_info ที่ยังไม่มีขั้นอนุมัติ (GEN9): ไม่มีหมายเหตุขั้น ไม่แจ้งใคร ---------------------------------
select lives_ok($$ select public.app_edit_request('91000000-0000-0000-0000-000000000109', '{"title":"หัวข้อใหม่ GEN9"}'::jsonb) $$,
  'requester edits a more_info request that has no approved step');
reset role;
select results_eq(
  $$ select status_at_edit::text, after_step_name, old_values, new_values from public.request_edits
     where request_id = '91000000-0000-0000-0000-000000000109' $$,
  $$ values ('more_info', null::text, '{"title":"หัวข้อเดิม GEN9"}'::jsonb, '{"title":"หัวข้อใหม่ GEN9"}'::jsonb) $$,
  'no earlier approval means no step note'
);
select is((select count(*)::int from public.notifications where request_id = '91000000-0000-0000-0000-000000000109'), 0,
  'nobody is notified when there is no earlier approval and the request is waiting for the requester');

-- 8. ใบแจ้งซ่อม MT -----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"title":"แก้หัวข้อ MT เอง"}'::jsonb) $$,
  'INVALID_CHANGES', 'an MT title is derived and cannot be edited directly');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"details":{"x":"y"}}'::jsonb) $$,
  'INVALID_CHANGES', 'MT has no editable detail fields');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"needed_date":"abc"}'::jsonb) $$,
  'INVALID_NEEDED_DATE', 'a malformed date is refused');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"needed_date":"2030-02-30"}'::jsonb) $$,
  'INVALID_NEEDED_DATE', 'an impossible date is refused');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"is_urgent":"yes"}'::jsonb) $$,
  'INVALID_CHANGES', 'is_urgent must be a boolean');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"description":"ab"}'::jsonb) $$,
  'INVALID_DESCRIPTION', 'MT description shorter than 3 is refused');
select throws_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"is_urgent":false}'::jsonb) $$,
  'NO_CHANGES', 'MT with the same urgent flag changes nothing');

select lives_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'),
  '{"description":"อาการใหม่ ED_MT1 ท่อรั่ว","needed_date":"2030-02-01","is_urgent":true}'::jsonb) $$,
  'requester edits an MT request that has no decision yet');
reset role;
select results_eq(
  $$ select description, needed_date::text, is_urgent, priority::text, status::text from public.requests where id = (select id from pg_temp.mt_ids where k = 'mt1') $$,
  $$ values ('อาการใหม่ ED_MT1 ท่อรั่ว', '2030-02-01', true, 'urgent', 'pending_approval') $$,
  'MT description, needed date and urgent flag are updated and the priority follows is_urgent'
);
select is(
  (select title from public.requests where id = (select id from pg_temp.mt_ids where k = 'mt1')),
  (select left(trim(machine_name || ' — ' || 'อาการใหม่ ED_MT1 ท่อรั่ว'), 200) from public.requests where id = (select id from pg_temp.mt_ids where k = 'mt1')),
  'the MT title is recomputed exactly like at creation (machine — description)'
);
select results_eq(
  $$ select old_values - 'title', new_values - 'title' from public.request_edits where request_id = (select id from pg_temp.mt_ids where k = 'mt1') $$,
  $$ values ('{"description":"ED_MT1 ท่อรั่วที่ข้อต่อ","needed_date":"2030-01-15","is_urgent":false}'::jsonb,
             '{"description":"อาการใหม่ ED_MT1 ท่อรั่ว","needed_date":"2030-02-01","is_urgent":true}'::jsonb) $$,
  'the MT history keeps the old and new values of the changed fields'
);
select is(
  (select count(*)::int from public.notifications where request_id = (select id from pg_temp.mt_ids where k = 'mt1')
     and recipient_id = '91000000-0000-0000-0000-000000000013' and title like 'ผู้แจ้งแก้ไขรายละเอียดใบ %'),
  1, 'the first-step approver of the MT request is notified');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"needed_date":null}'::jsonb) $$,
  'requester clears the needed date');
select lives_ok($$ select public.app_edit_request((select id from pg_temp.mt_ids where k = 'mt1'), '{"is_urgent":false}'::jsonb) $$,
  'requester clears the urgent flag');
reset role;
select results_eq(
  $$ select needed_date is null, is_urgent, priority::text from public.requests where id = (select id from pg_temp.mt_ids where k = 'mt1') $$,
  $$ values (true, false, 'normal') $$,
  'the date is cleared and the priority goes back to normal'
);
select is(
  (select new_values from public.request_edits where request_id = (select id from pg_temp.mt_ids where k = 'mt1') order by created_at offset 1 limit 1),
  '{"needed_date":null}'::jsonb, 'clearing the date stores null as the new value');

-- 9. อ่านประวัติ: เฉพาะคนที่เปิดใบได้ -------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select ok((select count(*) from public.request_edits where request_id = '91000000-0000-0000-0000-000000000101') >= 3, 'the requester reads the history of the request');
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select ok((select count(*) from public.request_edits where request_id = '91000000-0000-0000-0000-000000000101') >= 3, 'the approver reads the history of the request');
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.request_edits), 0, 'an employee who cannot open the request sees no history rows');

-- 10. เขียนตรง ๆ ไม่ได้ ----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"91000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ insert into public.request_edits (request_id, edited_by, status_at_edit, old_values, new_values)
  values ('91000000-0000-0000-0000-000000000101', '50000000-0000-0000-0000-000000000003', 'pending_approval', '{}'::jsonb, '{}'::jsonb) $$,
  '42501', null, 'the requester cannot insert history rows directly');
select throws_ok($$ update public.request_edits set new_values = '{}'::jsonb where request_id = '91000000-0000-0000-0000-000000000101' $$,
  '42501', null, 'history rows cannot be updated directly');
select throws_ok($$ delete from public.request_edits where request_id = '91000000-0000-0000-0000-000000000101' $$,
  '42501', null, 'history rows cannot be deleted directly');
select throws_ok($$ update public.requests set title = 'แก้ตรง ๆ' where id = '91000000-0000-0000-0000-000000000101' $$,
  '42501', null, 'the request itself still cannot be updated through the Data API');
reset role;

select * from finish();
rollback;
