-- ทดสอบ 20270227010000_mg_edit_cc.sql: ผู้ยื่นแก้ "สำเนาถึงแผนก" ของใบคำร้องถึงฝ่ายบริหาร (MANAGEMENT) หลังส่งแล้ว
--   1) แก้ได้: pending_approval / more_info / approved / in_progress · เพิ่มและเอาแผนกออก · แก้/ล้างช่อง "อื่นๆ"
--      ลงประวัติ request_edits เป็นรหัสแผนกเฉพาะช่องที่เปลี่ยน · หลังแก้สถานะ/ขั้นอนุมัติ/ประวัติสถานะไม่ขยับ
--   2) แก้ไม่ได้: คนอื่น ผู้อนุมัติ admin · rejected/cancelled/completed/acknowledged · ใบประเภทอื่น · ข้อมูลไม่ถูกต้อง · ไม่มีอะไรเปลี่ยน
--   3) แจ้งเตือน "ได้รับสำเนาคำร้อง": เฉพาะแผนกที่เพิ่มใหม่ และเฉพาะใบที่อนุมัติครบแล้ว (พนักงาน active เท่านั้น) · เอาออกไม่แจ้ง · ก่อนอนุมัติครบไม่แจ้ง
--      แต่การอนุมัติขั้นสุดท้ายส่งสำเนาตาม cc ที่แก้แล้ว
--   4) สิทธิ์อ่าน: เพิ่มแผนกหลังอนุมัติ = อ่านได้ · เอาออก = อ่านไม่ได้อีก
--   5) สิทธิ์ฟังก์ชัน: anon เรียกไม่ได้
begin;

create extension if not exists pgtap with schema extensions;
select no_plan();

-- คน: ผู้ยื่น (employee จาก seed) · พนักงานอื่น · ผจก.โรงงาน · ผจก.ทั่วไป · admin (seed) · พนักงานแผนก QA/PP/MT (รับสำเนา) · พนักงาน QA ที่ปิดใช้งาน
insert into auth.users (id, email, raw_user_meta_data) values
  ('93000000-0000-0000-0000-000000000001', 'mgcc-requester@mnp.local', '{}'::jsonb),
  ('93000000-0000-0000-0000-000000000002', 'mgcc-other@mnp.local', '{}'::jsonb),
  ('93000000-0000-0000-0000-000000000003', 'mgcc-factory@mnp.local', '{}'::jsonb),
  ('93000000-0000-0000-0000-000000000004', 'mgcc-general@mnp.local', '{}'::jsonb),
  ('93000000-0000-0000-0000-000000000005', 'mgcc-admin@mnp.local', '{}'::jsonb),
  ('93000000-0000-0000-0000-000000000006', 'mgcc-qa@mnp.local', '{}'::jsonb),
  ('93000000-0000-0000-0000-000000000007', 'mgcc-pp@mnp.local', '{}'::jsonb),
  ('93000000-0000-0000-0000-000000000008', 'mgcc-mt@mnp.local', '{}'::jsonb);
update public.employees set auth_user_id = '93000000-0000-0000-0000-000000000001' where id = '50000000-0000-0000-0000-000000000003';
update public.employees set auth_user_id = '93000000-0000-0000-0000-000000000005' where id = '50000000-0000-0000-0000-000000000001';

-- แผนกที่ปิดใช้งาน (ห้ามเพิ่มเป็นสำเนาใหม่)
insert into public.departments (id, code, name_th, name_en, is_active)
values ('93000000-0000-0000-0000-0000000000d1', 'ZQ', 'แผนกปิดทดสอบ', 'Closed test', false);

insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active) values
  ('93000000-0000-0000-0000-000000000012', 'MGCC-OTHER', 'ทดสอบ', 'พนักงานอื่น', 'mgcc-other@mnp.local', 'พนักงาน',
   '10000000-0000-0000-0000-000000000007', '20000000-0000-0000-0000-000000000001', '93000000-0000-0000-0000-000000000002', true),
  ('93000000-0000-0000-0000-000000000013', 'MGCC-FM', 'ทดสอบ', 'ผู้จัดการโรงงาน', 'mgcc-factory@mnp.local', 'ผู้จัดการโรงงาน',
   '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000005', '93000000-0000-0000-0000-000000000003', true),
  ('93000000-0000-0000-0000-000000000014', 'MGCC-GM', 'ทดสอบ', 'ผู้จัดการทั่วไป', 'mgcc-general@mnp.local', 'ผู้จัดการทั่วไป',
   '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000006', '93000000-0000-0000-0000-000000000004', true),
  ('93000000-0000-0000-0000-000000000016', 'MGCC-QA', 'ทดสอบ', 'แผนก QA', 'mgcc-qa@mnp.local', 'พนักงาน',
   (select id from public.departments where code = 'QA'), '20000000-0000-0000-0000-000000000001', '93000000-0000-0000-0000-000000000006', true),
  ('93000000-0000-0000-0000-000000000017', 'MGCC-PP', 'ทดสอบ', 'แผนก PP', 'mgcc-pp@mnp.local', 'พนักงาน',
   (select id from public.departments where code = 'PP'), '20000000-0000-0000-0000-000000000001', '93000000-0000-0000-0000-000000000007', true),
  ('93000000-0000-0000-0000-000000000018', 'MGCC-MT', 'ทดสอบ', 'แผนก MT', 'mgcc-mt@mnp.local', 'พนักงาน',
   (select id from public.departments where code = 'MT'), '20000000-0000-0000-0000-000000000001', '93000000-0000-0000-0000-000000000008', true),
  ('93000000-0000-0000-0000-000000000019', 'MGCC-QA2', 'ทดสอบ', 'แผนก QA ปิดใช้งาน', 'mgcc-qa2@mnp.local', 'พนักงาน',
   (select id from public.departments where code = 'QA'), '20000000-0000-0000-0000-000000000001', null, false);
insert into public.approval_module_permissions (employee_id, request_type_id)
select e.id, t.id
from public.employees e cross join public.request_types t
where e.employee_no in ('MGCC-FM', 'MGCC-GM') and t.code = 'MANAGEMENT'
on conflict do nothing;

-- ใบ (ผู้ยื่นคนเดียวกัน) สำเนาถึงแผนก QA ทุกใบ ยกเว้น C3 ที่ไม่มีสำเนา
--   C1 รออนุมัติ (ยังไม่มีมติ) มีช่อง "อื่นๆ" · C2 อนุมัติครบ · C3 more_info ไม่มีสำเนา · C4 ไม่อนุมัติ · C5 ยกเลิก · C6 รับทราบ(ปิด)
--   C7 เสร็จ · C8 in_progress (ใบเก่า) · C9 ใบแจ้งซ่อม IT (ประเภทอื่น)
insert into public.requests (id, request_no, request_type_id, requester_id, department_id, title, description, details, status, current_step, cc_department_ids)
select v.id, 'MGCC-TMP', t.id, '50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000007',
       v.title, v.description, v.details::jsonb, v.status::public.request_status, v.current_step,
       case when v.has_cc then array[(select id from public.departments where code = 'QA')] else '{}'::uuid[] end
from (values
  ('93000000-0000-0000-0000-000000000101'::uuid, 'MANAGEMENT', 'หัวข้อ C1', 'รายละเอียด C1', '{"attachment_note":"เอกสาร","cc_other_note":"เดิม"}', 'pending_approval', 1, true),
  ('93000000-0000-0000-0000-000000000102'::uuid, 'MANAGEMENT', 'หัวข้อ C2', 'รายละเอียด C2', '{}', 'approved', 0, true),
  ('93000000-0000-0000-0000-000000000103'::uuid, 'MANAGEMENT', 'หัวข้อ C3', 'รายละเอียด C3', '{}', 'more_info', 1, false),
  ('93000000-0000-0000-0000-000000000104'::uuid, 'MANAGEMENT', 'หัวข้อ C4', 'รายละเอียด C4', '{}', 'rejected', 1, true),
  ('93000000-0000-0000-0000-000000000105'::uuid, 'MANAGEMENT', 'หัวข้อ C5', 'รายละเอียด C5', '{}', 'cancelled', 1, true),
  ('93000000-0000-0000-0000-000000000106'::uuid, 'MANAGEMENT', 'หัวข้อ C6', 'รายละเอียด C6', '{}', 'acknowledged', 1, true),
  ('93000000-0000-0000-0000-000000000107'::uuid, 'MANAGEMENT', 'หัวข้อ C7', 'รายละเอียด C7', '{}', 'completed', 0, true),
  ('93000000-0000-0000-0000-000000000108'::uuid, 'MANAGEMENT', 'หัวข้อ C8', 'รายละเอียด C8', '{}', 'in_progress', 0, true),
  ('93000000-0000-0000-0000-000000000109'::uuid, 'IT_REPAIR', 'หัวข้อ C9', 'รายละเอียด C9', '{}', 'pending_approval', 1, true)
) v(id, type_code, title, description, details, status, current_step, has_cc)
join public.request_types t on t.code = v.type_code;

insert into public.approval_steps (request_id, step_order, step_name, approver_role_id)
select r.id, s.n, s.name, s.role_id
from public.requests r
cross join (values
  (1, 'ผู้จัดการโรงงาน', '20000000-0000-0000-0000-000000000005'::uuid),
  (2, 'ผู้จัดการทั่วไป', '20000000-0000-0000-0000-000000000006'::uuid)
) s(n, name, role_id)
where r.id::text like '93000000-0000-0000-0000-0000000001%';

-- C2 (อนุมัติครบ) และ C8 มีมติครบสองขั้น · C3 ขั้นแรกอนุมัติแล้ว ขั้นสอง more_info
update public.approval_steps set status = 'approved', acted_by = '93000000-0000-0000-0000-000000000013', acted_at = now(), comment = 'อนุมัติ'
where request_id in ('93000000-0000-0000-0000-000000000102', '93000000-0000-0000-0000-000000000108', '93000000-0000-0000-0000-000000000103') and step_order = 1;
update public.approval_steps set status = 'approved', acted_by = '93000000-0000-0000-0000-000000000014', acted_at = now(), comment = 'อนุมัติ'
where request_id in ('93000000-0000-0000-0000-000000000102', '93000000-0000-0000-0000-000000000108') and step_order = 2;
update public.approval_steps set status = 'more_info', acted_by = '93000000-0000-0000-0000-000000000014', acted_at = now(), comment = 'ขอรายละเอียดเพิ่ม'
where request_id = '93000000-0000-0000-0000-000000000103' and step_order = 2;

-- 0. โครงสร้างและสิทธิ์ ---------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.app_edit_request_cc(uuid, uuid[], text)', 'execute'), 'anon cannot execute app_edit_request_cc');
select ok(has_function_privilege('authenticated', 'public.app_edit_request_cc(uuid, uuid[], text)', 'execute'), 'authenticated can execute app_edit_request_cc');
select ok((select prosecdef from pg_proc where oid = 'public.app_edit_request_cc(uuid, uuid[], text)'::regprocedure), 'app_edit_request_cc is security definer');
select ok((select proconfig from pg_proc where oid = 'public.app_edit_request_cc(uuid, uuid[], text)'::regprocedure) @> array['search_path=""'], 'app_edit_request_cc has an empty search_path');

-- 1. ไม่ได้ล็อกอิน -------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101', '{}'::uuid[], null) $$,
  'AUTH_REQUIRED', 'no session cannot edit');

-- 2. คนอื่นแก้ไม่ได้ ------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101', '{}'::uuid[], null) $$,
  'NOT_AUTHORIZED', 'another employee cannot edit');
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101', '{}'::uuid[], null) $$,
  'NOT_AUTHORIZED', 'the approver cannot edit');
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101', '{}'::uuid[], null) $$,
  'NOT_AUTHORIZED', 'admin cannot edit');
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000006","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000102', '{}'::uuid[], null) $$,
  'NOT_AUTHORIZED', 'a copied department cannot edit the copy list');

-- 3. ผู้ยื่น: ใบที่แก้ไม่ได้ / ข้อมูลไม่ถูกต้อง / ไม่มีอะไรเปลี่ยน --------------------------------
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-0000000009ff', '{}'::uuid[], null) $$,
  'REQUEST_NOT_FOUND', 'an unknown request id is refused');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000104', '{}'::uuid[], null) $$,
  'REQUEST_NOT_EDITABLE', 'a rejected request cannot be edited');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000105', '{}'::uuid[], null) $$,
  'REQUEST_NOT_EDITABLE', 'a cancelled request cannot be edited');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000106', '{}'::uuid[], null) $$,
  'REQUEST_NOT_EDITABLE', 'an acknowledged (closed) request cannot be edited');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000107', '{}'::uuid[], null) $$,
  'REQUEST_NOT_EDITABLE', 'a completed request cannot be edited');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000109', '{}'::uuid[], null) $$,
  'REQUEST_TYPE_NOT_EDITABLE', 'a request of another type cannot be edited');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101', null, null) $$,
  'INVALID_CC_DEPARTMENTS', 'a null department list is refused');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101', array[null::uuid], null) $$,
  'INVALID_CC_DEPARTMENTS', 'a null department id is refused');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101',
  array['93000000-0000-0000-0000-0000000000ee'::uuid], null) $$,
  'INVALID_CC_DEPARTMENTS', 'an unknown department is refused');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101',
  array[(select id from public.departments where code = 'QA'), '93000000-0000-0000-0000-0000000000d1'::uuid], null) $$,
  'INVALID_CC_DEPARTMENTS', 'a newly added inactive department is refused');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101',
  array[(select id from public.departments where code = 'QA')], repeat('ก', 201)) $$,
  'INVALID_CC_OTHER_NOTE', 'a note longer than 200 is refused');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101',
  array[(select id from public.departments where code = 'QA')], 'เดิม') $$,
  'NO_CHANGES', 'the same departments and note change nothing');
select throws_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101',
  array[(select id from public.departments where code = 'QA'), (select id from public.departments where code = 'QA')], '  เดิม  ') $$,
  'NO_CHANGES', 'duplicates and surrounding spaces do not count as a change');

-- 4. ใบรออนุมัติ (C1): เพิ่ม PP เอา QA ออก แก้ช่องอื่นๆ -------------------------------------
select lives_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101',
  array[(select id from public.departments where code = 'PP')], 'ใหม่') $$,
  'requester edits the copy list of a pending request');
reset role;

select results_eq(
  $$ select cc_department_ids = array[(select id from public.departments where code = 'PP')],
            details ->> 'cc_other_note', details ->> 'attachment_note', status::text, current_step, title, last_changed_by
     from public.requests where id = '93000000-0000-0000-0000-000000000101' $$,
  $$ values (true, 'ใหม่', 'เอกสาร', 'pending_approval', 1, 'หัวข้อ C1', '50000000-0000-0000-0000-000000000003'::uuid) $$,
  'the request has the new copy list and note; other fields, status and step are unchanged'
);
select results_eq(
  $$ select edited_by, status_at_edit::text, after_step_name, old_values, new_values
     from public.request_edits where request_id = '93000000-0000-0000-0000-000000000101' $$,
  $$ values ('50000000-0000-0000-0000-000000000003'::uuid, 'pending_approval', null::text,
     '{"cc_departments":["QA"],"cc_other_note":"เดิม"}'::jsonb,
     '{"cc_departments":["PP"],"cc_other_note":"ใหม่"}'::jsonb) $$,
  'history stores department codes (not uuids) and both old and new values'
);
select is((select count(*)::int from public.request_status_history where request_id = '93000000-0000-0000-0000-000000000101'), 0,
  'a copy edit never writes request_status_history');
select results_eq(
  $$ select step_order, status::text, acted_at is null from public.approval_steps
     where request_id = '93000000-0000-0000-0000-000000000101' order by step_order $$,
  $$ values (1, 'pending', true), (2, 'pending', true) $$,
  'approval steps are untouched'
);
select is((select count(*)::int from public.notifications where request_id = '93000000-0000-0000-0000-000000000101' and title = 'ได้รับสำเนาคำร้อง'), 0,
  'no copy notification before the request is fully approved');

-- แก้เฉพาะช่องอื่นๆ: เก็บเฉพาะช่องที่เปลี่ยน · ล้างช่องด้วยค่าว่างแล้วคีย์หายจาก details
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000101',
  array[(select id from public.departments where code = 'PP')], '   ') $$, 'requester clears the other-note only');
reset role;
select results_eq(
  $$ select old_values, new_values from public.request_edits
     where request_id = '93000000-0000-0000-0000-000000000101' order by created_at desc, id limit 1 $$,
  $$ values ('{"cc_other_note":"ใหม่"}'::jsonb, '{"cc_other_note":null}'::jsonb) $$,
  'a note-only edit stores only the note (cleared = null)'
);
select ok(not (select details ? 'cc_other_note' from public.requests where id = '93000000-0000-0000-0000-000000000101'),
  'clearing the note removes the key from details');

-- 5. ใบอนุมัติครบ (C2): เพิ่ม PP + MT · แจ้งเตือนเฉพาะแผนกใหม่ -------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000102',
  array[(select id from public.departments where code = 'QA'), (select id from public.departments where code = 'PP'),
        (select id from public.departments where code = 'MT')], null) $$,
  'requester adds two departments after approval');
reset role;
select results_eq(
  $$ select status::text, current_step, (select count(*)::int from unnest(cc_department_ids)) from public.requests where id = '93000000-0000-0000-0000-000000000102' $$,
  $$ values ('approved', 0, 3) $$,
  'the approved request keeps its status and now has three departments'
);
select results_eq(
  $$ select status_at_edit::text, after_step_name, old_values, new_values
     from public.request_edits where request_id = '93000000-0000-0000-0000-000000000102' $$,
  $$ values ('approved', 'ผู้จัดการทั่วไป',
     '{"cc_departments":["QA"]}'::jsonb, '{"cc_departments":["MT","PP","QA"]}'::jsonb) $$,
  'history records the approved status, the last approving step and sorted codes'
);
-- ผู้รับ = พนักงาน active ทุกคนของแผนกที่เพิ่มใหม่ (PP, MT) ตามที่ app_approval_decision ทำตอนอนุมัติ (ข้อมูลตั้งต้นอาจมีพนักงานแผนกเหล่านี้อยู่แล้ว)
select is(
  (select count(*)::int from public.notifications n
   where n.request_id = '93000000-0000-0000-0000-000000000102' and n.title = 'ได้รับสำเนาคำร้อง'
     and n.recipient_id not in (select e.id from public.employees e
       where e.is_active and e.department_id in (select id from public.departments where code in ('PP', 'MT')))), 0,
  'copy notifications go only to active employees of the newly added departments');
select ok(
  exists (select 1 from public.notifications where request_id = '93000000-0000-0000-0000-000000000102' and recipient_id = '93000000-0000-0000-0000-000000000017')
  and exists (select 1 from public.notifications where request_id = '93000000-0000-0000-0000-000000000102' and recipient_id = '93000000-0000-0000-0000-000000000018'),
  'the PP and MT test employees were notified');
select results_eq(
  -- เทียบบรรทัดแรกของ body: trigger notifications_enrich_body (20270228010000) เติมรายละเอียดบรรทัดถัดไป
  $$ select title, split_part(body, E'\n', 1), action_url from public.notifications
     where request_id = '93000000-0000-0000-0000-000000000102' and recipient_id = '93000000-0000-0000-0000-000000000017' $$,
  $$ values ('ได้รับสำเนาคำร้อง',
              (select request_no from public.requests where id = '93000000-0000-0000-0000-000000000102') || ' · หัวข้อ C2',
              '/requests/93000000-0000-0000-0000-000000000102') $$,
  'the notification has the same title, body and link as the one sent at approval');
select is(
  (select count(*)::int from public.notifications n join public.employees e on e.id = n.recipient_id
   where n.request_id = '93000000-0000-0000-0000-000000000102' and n.title = 'ได้รับสำเนาคำร้อง'
     and (e.department_id = (select id from public.departments where code = 'QA') or not e.is_active)), 0,
  'the existing QA department and inactive employees are not notified');
create temp table mgcc_notified as
  select count(*)::int as n from public.notifications where request_id = '93000000-0000-0000-0000-000000000102' and title = 'ได้รับสำเนาคำร้อง';

-- แผนกที่เพิ่มหลังอนุมัติอ่านใบได้ทันที
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000007","role":"authenticated"}', true);
select isnt_empty($$ select 1 from public.requests where id = '93000000-0000-0000-0000-000000000102' $$,
  'a department added after approval can read the request');

-- เอา QA ออกหลังอนุมัติ: ไม่แจ้งแผนกที่เอาออก และ QA เปิดอ่านใบไม่ได้อีก
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000006","role":"authenticated"}', true);
select isnt_empty($$ select 1 from public.requests where id = '93000000-0000-0000-0000-000000000102' $$,
  'before removal the copied QA department can read the approved request');
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000102',
  array[(select id from public.departments where code = 'PP'), (select id from public.departments where code = 'MT')], null) $$,
  'requester removes QA after approval');
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000006","role":"authenticated"}', true);
select is_empty($$ select 1 from public.requests where id = '93000000-0000-0000-0000-000000000102' $$,
  'a department removed after approval loses read access');
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000007","role":"authenticated"}', true);
select isnt_empty($$ select 1 from public.requests where id = '93000000-0000-0000-0000-000000000102' $$,
  'a department that stays can still read');
reset role;
select is((select count(*)::int from public.notifications where request_id = '93000000-0000-0000-0000-000000000102' and title = 'ได้รับสำเนาคำร้อง'),
  (select n from mgcc_notified), 'removing a department sends no notification');
select is((select count(*)::int from public.request_edits where request_id = '93000000-0000-0000-0000-000000000102'), 2,
  'both edits are in the history');

-- 6. more_info (C3): เพิ่ม QA ได้ แต่ไม่แจ้งเพราะยังไม่อนุมัติครบ ---------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000103',
  array[(select id from public.departments where code = 'QA')], null) $$,
  'requester edits the copy list while more information is requested');
reset role;
select results_eq(
  $$ select status::text, status_at_edit::text, after_step_name from public.requests r
     join public.request_edits e on e.request_id = r.id where r.id = '93000000-0000-0000-0000-000000000103' $$,
  $$ values ('more_info', 'more_info', 'ผู้จัดการโรงงาน') $$,
  'the status stays more_info and the history names the step already approved'
);
select is((select count(*)::int from public.notifications where request_id = '93000000-0000-0000-0000-000000000103' and title = 'ได้รับสำเนาคำร้อง'), 0,
  'no copy notification while more_info');

-- 7. in_progress (ใบเก่า C8): เพิ่ม PP แจ้งเตือน ------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.app_edit_request_cc('93000000-0000-0000-0000-000000000108',
  array[(select id from public.departments where code = 'QA'), (select id from public.departments where code = 'PP')], null) $$,
  'requester edits a legacy in_progress request');
reset role;
select ok(exists (select 1 from public.notifications where request_id = '93000000-0000-0000-0000-000000000108'
                  and title = 'ได้รับสำเนาคำร้อง' and recipient_id = '93000000-0000-0000-0000-000000000017'),
  'the new department of an in_progress request is notified');
select is(
  (select count(*)::int from public.notifications n
   where n.request_id = '93000000-0000-0000-0000-000000000108' and n.title = 'ได้รับสำเนาคำร้อง'
     and n.recipient_id not in (select e.id from public.employees e
       where e.is_active and e.department_id = (select id from public.departments where code = 'PP'))), 0,
  'only the new department is notified for the in_progress request');

-- 8. การอนุมัติขั้นสุดท้ายส่งสำเนาตาม cc ที่แก้แล้ว (C1: cc = PP) ----------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select lives_ok($$ select public.app_approval_decision(
  (select id from public.approval_steps where request_id = '93000000-0000-0000-0000-000000000101' and step_order = 1), 'approved', null) $$,
  'the factory manager approves step 1 of the edited request');
select set_config('request.jwt.claims', '{"sub":"93000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select lives_ok($$ select public.app_approval_decision(
  (select id from public.approval_steps where request_id = '93000000-0000-0000-0000-000000000101' and step_order = 2), 'approved', null) $$,
  'the general manager approves the final step');
reset role;
select ok(exists (select 1 from public.notifications where request_id = '93000000-0000-0000-0000-000000000101'
                  and title = 'ได้รับสำเนาคำร้อง' and recipient_id = '93000000-0000-0000-0000-000000000017'),
  'final approval notifies the edited copy list (PP)');
select is(
  (select count(*)::int from public.notifications n
   where n.request_id = '93000000-0000-0000-0000-000000000101' and n.title = 'ได้รับสำเนาคำร้อง'
     and n.recipient_id not in (select e.id from public.employees e
       where e.is_active and e.department_id = (select id from public.departments where code = 'PP'))), 0,
  'final approval does not notify the removed QA department');

-- 9. ตารางประวัติแก้ตรงๆ ไม่ได้ (ยังเพิ่มได้ผ่าน RPC เท่านั้น) ---------------------------------------
select ok(not has_table_privilege('authenticated', 'public.request_edits', 'insert')
          and not has_table_privilege('authenticated', 'public.request_edits', 'update')
          and not has_table_privilege('authenticated', 'public.request_edits', 'delete'),
  'request_edits stays insert-only through the RPC (no direct write grants)');

select * from finish();
rollback;
