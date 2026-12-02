-- ทดสอบ 20270125010000_ncr_audience_excludes_lab_only.sql
--   private.ncr_audience (จุดกลางของแจ้งเตือน NCR และงานค้าง) ไม่คืนบัญชี lab-only (MNPLAB001, MNPLAB002) ในกลุ่มใดเลย
--   1) สิทธิ์ของฟังก์ชันไม่เปลี่ยน: security definer, search_path ว่าง, anon/authenticated เรียกไม่ได้
--   2) กลุ่ม qa / qa_managers / responsible_managers / factory / general_manager ไม่มีบัญชี lab-only และผู้ใช้ปกติยังอยู่ในกลุ่มเดิม
--   3) หลังการกระทำที่แจ้ง qa และ qa_managers บัญชี lab-only ไม่มีแจ้งเตือนของ NCR ผู้ใช้ปกติแผนก QA ได้รับตามปกติ
--   4) ตัวเตือนงานค้าง (private.pending_work_items) และงานค้างรวม (app_master_pending_work) ไม่มีรายการ NCR ของบัญชี lab-only
--   5) private.employee_supervisors ไม่คืนบัญชี lab-only (ไล่ไประดับถัดไปแทน) และสำเนา escalation ไม่ถึงบัญชี lab-only
--   6) private.ncr_responder_valid ปฏิเสธบัญชี lab-only: ระบุเป็นผู้ตอบด้วย app_ncr_dispose / app_ncr_assign_responder ไม่ได้
begin;

create extension if not exists pgtap with schema extensions;
select plan(33);

-- 1. สิทธิ์ของฟังก์ชัน ------------------------------------------------------------------------------
select ok(
  not has_function_privilege('anon', 'private.ncr_audience(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'private.ncr_audience(uuid, text)', 'execute'),
  'ncr_audience stays non-executable by anon and signed-in users'
);
select ok(
  (select p.prosecdef and p.proconfig = array['search_path=""']
   from pg_proc p where p.oid = 'private.ncr_audience(uuid, text)'::regprocedure),
  'ncr_audience stays security definer with an empty search_path'
);
select ok(
  not has_function_privilege('anon', 'private.employee_supervisors(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.employee_supervisors(uuid)', 'execute'),
  'employee_supervisors stays non-executable by anon and signed-in users'
);
select ok(
  (select p.prosecdef and p.proconfig = array['search_path=""']
   from pg_proc p where p.oid = 'private.employee_supervisors(uuid)'::regprocedure),
  'employee_supervisors stays security definer with an empty search_path'
);

-- 2. ผู้ใช้ทดสอบ ------------------------------------------------------------------------------------
-- 1 ผู้ออกใบ PK · 2 พนักงาน RB · 3 ผจก. RB · 4 ผจก.โรงงาน · 5 พนักงาน QA · 6 ผจก. QA
-- 7 MNPLAB001 = ผจก. QA (lab-only) · 8 MNPLAB002 = ผจก. RB (lab-only แผนกที่รับผิดชอบ)
insert into auth.users (id, email, raw_user_meta_data) values
  ('7e200000-0000-0000-0000-000000000001', 'ncral-pk@mnp.local', '{}'::jsonb),
  ('7e200000-0000-0000-0000-000000000002', 'ncral-rb-s@mnp.local', '{}'::jsonb),
  ('7e200000-0000-0000-0000-000000000003', 'ncral-rb-m@mnp.local', '{}'::jsonb),
  ('7e200000-0000-0000-0000-000000000004', 'ncral-fm@mnp.local', '{}'::jsonb),
  ('7e200000-0000-0000-0000-000000000005', 'ncral-qa-s@mnp.local', '{}'::jsonb),
  ('7e200000-0000-0000-0000-000000000006', 'ncral-qa-m@mnp.local', '{}'::jsonb),
  ('7e200000-0000-0000-0000-000000000007', 'mnplab001-ncral@pilot.mnp.local', '{}'::jsonb),
  ('7e200000-0000-0000-0000-000000000008', 'mnplab002-ncral@pilot.mnp.local', '{}'::jsonb);

insert into public.employees (id, employee_no, first_name, last_name, email, department_id, role_id, auth_user_id) values
  ('7e200000-0000-0000-0000-000000000101', 'NCRAL-PK', 'ทดสอบ', 'ผู้ออกใบ PK', 'ncral-pk@mnp.local',
   (select id from public.departments where code = 'PK'), (select id from public.roles where code = 'staff'), '7e200000-0000-0000-0000-000000000001'),
  ('7e200000-0000-0000-0000-000000000102', 'NCRAL-RB-S', 'ทดสอบ', 'พนักงาน RB', 'ncral-rb-s@mnp.local',
   (select id from public.departments where code = 'RB'), (select id from public.roles where code = 'staff'), '7e200000-0000-0000-0000-000000000002'),
  ('7e200000-0000-0000-0000-000000000103', 'NCRAL-RB-M', 'ทดสอบ', 'ผจก. RB', 'ncral-rb-m@mnp.local',
   (select id from public.departments where code = 'RB'), (select id from public.roles where code = 'department_manager'), '7e200000-0000-0000-0000-000000000003'),
  ('7e200000-0000-0000-0000-000000000104', 'NCRAL-FM', 'ทดสอบ', 'ผจก.โรงงาน', 'ncral-fm@mnp.local',
   (select id from public.departments where code = 'FT'), (select id from public.roles where code = 'factory_manager'), '7e200000-0000-0000-0000-000000000004'),
  ('7e200000-0000-0000-0000-000000000105', 'NCRAL-QA-S', 'ทดสอบ', 'พนักงาน QA', 'ncral-qa-s@mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'staff'), '7e200000-0000-0000-0000-000000000005'),
  ('7e200000-0000-0000-0000-000000000106', 'NCRAL-QA-M', 'ทดสอบ', 'ผจก. QA', 'ncral-qa-m@mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'department_manager'), '7e200000-0000-0000-0000-000000000006'),
  ('7e200000-0000-0000-0000-000000000107', 'MNPLAB001', 'แล็บ', 'หนึ่ง', 'mnplab001-ncral@pilot.mnp.local',
   (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'department_manager'), '7e200000-0000-0000-0000-000000000007'),
  ('7e200000-0000-0000-0000-000000000108', 'MNPLAB002', 'แล็บ', 'สอง', 'mnplab002-ncral@pilot.mnp.local',
   (select id from public.departments where code = 'RB'), (select id from public.roles where code = 'department_manager'), '7e200000-0000-0000-0000-000000000008');

-- ตัวช่วยของไฟล์ทดสอบ (security definer เพื่อให้เรียก RPC ในนามผู้ใช้แต่ละคนได้โดยไม่ต้องสลับ role) ถูก rollback ท้ายไฟล์
create function public.tst_act(p_n integer) returns void language sql as $$
  select set_config('request.jwt.claims',
    '{"sub":"7e200000-0000-0000-0000-' || lpad(p_n::text, 12, '0') || '","role":"authenticated"}', true)
$$;
-- ออกใบ -> ผจก.โรงงานส่งแผนก RB -> พนักงาน RB ตอบ (แจ้ง qa) -> พนักงาน QA ปิดประเด็น (แจ้ง qa_managers) รอ ผจก. QA ลงนาม
create function public.tst_ncr_signoff(p_name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public.tst_act(1);
  v_id := (public.app_ncr_issue(p_name, 100, 10, 'ท่อน', 'in_process', 'DIM', 'รูในใหญ่เกินสเปค 10±0.5mm วัดได้ 11.2mm',
    'P-100', 'ลูกค้า ก', 'C-1', 'PO-1', 'LOT-1', 20, 2) ->> 'id')::uuid;
  perform public.tst_act(4);
  perform public.app_ncr_dispose(v_id, array['sort'], array[(select id from public.departments where code = 'RB')], 'คัดแยก');
  perform public.tst_act(2);
  perform public.app_ncr_respond(v_id, array['machine'], 'อุณหภูมิอบไม่คงที่', 'คัดแยกและซ่อม', 'ปรับตั้งเครื่องอบ');
  perform public.tst_act(5);
  perform public.app_ncr_followup(v_id, 'close', 'ติดตามแล้ว เรียบร้อย');
  return v_id;
end;
$$;
select set_config('test.ncr', public.tst_ncr_signoff('NCRAL_A')::text, true);

-- 3. กลุ่มผู้รับ ------------------------------------------------------------------------------------
select results_eq(
  $$ select employee_id::text from private.ncr_audience(current_setting('test.ncr')::uuid, 'qa_managers') where employee_id::text like '7e200000-%' order by 1 $$,
  $$ values ('7e200000-0000-0000-0000-000000000106'::text) $$,
  'qa_managers: the normal QA manager is included and the lab-only QA manager (MNPLAB001) is not'
);
select results_eq(
  $$ select employee_id::text from private.ncr_audience(current_setting('test.ncr')::uuid, 'qa') where employee_id::text like '7e200000-%' order by 1 $$,
  $$ values ('7e200000-0000-0000-0000-000000000105'::text), ('7e200000-0000-0000-0000-000000000106'::text) $$,
  'qa: the normal QA staff and manager are included and MNPLAB001 is not'
);
select results_eq(
  $$ select employee_id::text from private.ncr_audience(current_setting('test.ncr')::uuid, 'responsible_managers') where employee_id::text like '7e200000-%' order by 1 $$,
  $$ values ('7e200000-0000-0000-0000-000000000102'::text), ('7e200000-0000-0000-0000-000000000103'::text) $$,
  'responsible_managers: the responsible department staff and manager are included and its lab-only manager (MNPLAB002) is not'
);
select results_eq(
  $$ select employee_id::text from private.ncr_audience(current_setting('test.ncr')::uuid, 'factory') where employee_id::text like '7e200000-%' $$,
  $$ values ('7e200000-0000-0000-0000-000000000104'::text) $$,
  'factory: the normal factory manager is still included'
);
select results_eq(
  $$ select employee_id::text from private.ncr_audience(current_setting('test.ncr')::uuid, 'reporter') where employee_id::text like '7e200000-%' $$,
  $$ values ('7e200000-0000-0000-0000-000000000101'::text) $$,
  'reporter: the issuer is still included'
);

-- กลุ่ม factory / general_manager / reporter ของบัญชี lab-only: เปลี่ยน role ของ MNPLAB002 ชั่วคราว (rollback ท้ายไฟล์)
update public.employees set role_id = (select id from public.roles where code = 'factory_manager')
where id = '7e200000-0000-0000-0000-000000000108';
select is(
  (select count(*)::int from private.ncr_audience(current_setting('test.ncr')::uuid, 'factory') where employee_id = '7e200000-0000-0000-0000-000000000108'),
  0,
  'factory: a lab-only account holding the factory manager role is excluded'
);
update public.employees set role_id = (select id from public.roles where code = 'general_manager')
where id = '7e200000-0000-0000-0000-000000000108';
select is(
  (select count(*)::int from private.ncr_audience(current_setting('test.ncr')::uuid, 'general_manager') where employee_id = '7e200000-0000-0000-0000-000000000108'),
  0,
  'general_manager: a lab-only account holding the general manager role is excluded'
);
update public.employees set role_id = (select id from public.roles where code = 'department_manager')
where id = '7e200000-0000-0000-0000-000000000108';
update public.ncr_reports set reporter_id = '7e200000-0000-0000-0000-000000000107' where id = current_setting('test.ncr')::uuid;
select is(
  (select count(*)::int from private.ncr_audience(current_setting('test.ncr')::uuid, 'reporter') where employee_id = '7e200000-0000-0000-0000-000000000107'),
  0,
  'reporter: a lab-only account recorded as the issuer is excluded'
);
update public.ncr_reports set reporter_id = '7e200000-0000-0000-0000-000000000101' where id = current_setting('test.ncr')::uuid;

-- กลุ่มปกติที่ไม่ใช่ lab-only ไม่ได้รับผลกระทบจากการแก้ role ข้างบน
select is(
  (select count(*)::int from private.ncr_audience(current_setting('test.ncr')::uuid, 'qa_managers') where employee_id = '7e200000-0000-0000-0000-000000000106'),
  1,
  'a normal QA manager is still in qa_managers'
);

-- 4. แจ้งเตือน ------------------------------------------------------------------------------------------
select ok(
  exists (select 1 from public.notifications where action_url = '/ncr/' || current_setting('test.ncr') and recipient_id = '7e200000-0000-0000-0000-000000000105'),
  'the normal QA employee was notified when the department responded (audience qa)'
);
select ok(
  exists (select 1 from public.notifications where action_url = '/ncr/' || current_setting('test.ncr') and recipient_id = '7e200000-0000-0000-0000-000000000106'),
  'the normal QA manager was notified after QA closed the follow-up (audience qa_managers)'
);
select is(
  (select count(*)::int from public.notifications
   where action_url = '/ncr/' || current_setting('test.ncr') and recipient_id in ('7e200000-0000-0000-0000-000000000107', '7e200000-0000-0000-0000-000000000108')),
  0,
  'no NCR notification row exists for the lab-only accounts after actions that notify qa and qa_managers'
);

-- 5. งานค้าง -------------------------------------------------------------------------------------------
select ok(
  exists (select 1 from private.pending_work_items(now()) w where w.item_type = 'ncr' and w.item_id = current_setting('test.ncr')::uuid
          and w.holder_id = '7e200000-0000-0000-0000-000000000106'),
  'the pending-work reminders still list the NCR for the normal QA manager'
);
select is(
  (select count(*)::int from private.pending_work_items(now()) w
   where w.holder_id in ('7e200000-0000-0000-0000-000000000107', '7e200000-0000-0000-0000-000000000108')),
  0,
  'the pending-work reminders list nothing for the lab-only accounts'
);

-- งานค้างรวมของ master: ผู้ถือใบที่รอ ผจก. QA คือบัญชีปกติ ไม่มีบัญชี lab-only
-- ตั้งธง master ได้เฉพาะตอนไม่มีผู้ล็อกอิน (trigger guard_master_employee) จึงล้างผู้ใช้ปัจจุบันก่อน
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, email, raw_user_meta_data) values ('7e200000-0000-0000-0000-000000000009', 'ncral-master@mnp.local', '{}'::jsonb);
insert into public.employees (id, employee_no, first_name, last_name, email, department_id, role_id, auth_user_id) values
  ('7e200000-0000-0000-0000-000000000109', 'NCRAL-MASTER', 'ทดสอบ', 'มาสเตอร์', 'ncral-master@mnp.local',
   (select id from public.departments where code = 'MGT'), (select id from public.roles where code = 'admin'), '7e200000-0000-0000-0000-000000000009');
update public.employees set is_master = true where id = '7e200000-0000-0000-0000-000000000109';
set local role authenticated;
select public.tst_act(9);
select ok(
  (select w.holders @> jsonb_build_array(jsonb_build_object('id', '7e200000-0000-0000-0000-000000000106'))
     and not (w.holders::text like '%7e200000-0000-0000-0000-000000000107%' or w.holders::text like '%7e200000-0000-0000-0000-000000000108%')
   from public.app_master_pending_work() w where w.item_id = current_setting('test.ncr')::uuid),
  'the master pending-work list names the normal QA manager as holder of the NCR and no lab-only account'
);
reset role;

-- 5. หัวหน้า (private.employee_supervisors) -------------------------------------------------------------
select set_eq(
  $$ select employee_id from private.employee_supervisors('7e200000-0000-0000-0000-000000000105') $$,
  array['7e200000-0000-0000-0000-000000000106'::uuid],
  'a QA staff member without manager_id escalates to the normal QA manager only, not to the lab-only QA manager'
);
-- ผจก. RB ปกติถูกปิดบัญชี เหลือแต่ ผจก. RB ที่เป็น lab-only จึงไล่ขึ้นไปผจก.โรงงาน
update public.employees set is_active = false where id = '7e200000-0000-0000-0000-000000000103';
select set_eq(
  $$ select employee_id from private.employee_supervisors('7e200000-0000-0000-0000-000000000102') $$,
  array['7e200000-0000-0000-0000-000000000104'::uuid],
  'when the only department manager left is a lab-only account the search moves up to the factory manager'
);
update public.employees set is_active = true where id = '7e200000-0000-0000-0000-000000000103';
-- manager_id ที่ตั้งไว้เป็นบัญชี lab-only: ไม่ใช้ ไล่ตามตำแหน่งแทน
update public.employees set manager_id = '7e200000-0000-0000-0000-000000000108' where id = '7e200000-0000-0000-0000-000000000102';
select set_eq(
  $$ select employee_id from private.employee_supervisors('7e200000-0000-0000-0000-000000000102') $$,
  array['7e200000-0000-0000-0000-000000000103'::uuid],
  'a manager_id that points to a lab-only account is skipped and the department manager is used'
);
update public.employees set manager_id = null where id = '7e200000-0000-0000-0000-000000000102';

-- 6. ผู้ตอบที่ระบุ (private.ncr_responder_valid) --------------------------------------------------------
select ok(
  private.ncr_responder_valid('7e200000-0000-0000-0000-000000000102', (select id from public.departments where code = 'RB'), false),
  'a normal employee of the department is a valid designated responder'
);
select ok(
  not private.ncr_responder_valid('7e200000-0000-0000-0000-000000000108', (select id from public.departments where code = 'RB'), false),
  'a lab-only account of the department is not a valid designated responder'
);
-- NCR B: ออกใบแล้วรอผจก.โรงงานพิจารณา
create function public.tst_ncr_issue(p_name text) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform public.tst_act(1);
  return (public.app_ncr_issue(p_name, 100, 10, 'ท่อน', 'in_process', 'DIM', 'รูในใหญ่เกินสเปค 10±0.5mm วัดได้ 11.2mm',
    'P-100', 'ลูกค้า ก', 'C-1', 'PO-1', 'LOT-1', 20, 2) ->> 'id')::uuid;
end;
$$;
select set_config('test.ncr_b', public.tst_ncr_issue('NCRAL_B')::text, true);
set local role authenticated;
select public.tst_act(4);
select throws_ok(
  $$ select public.app_ncr_dispose(current_setting('test.ncr_b')::uuid, array['sort'], array[(select id from public.departments where code = 'RB')],
       null, array['7e200000-0000-0000-0000-000000000108']::uuid[]) $$,
  'INVALID_RESPONDER',
  'the factory manager cannot name a lab-only account as the responder when disposing'
);
select lives_ok(
  $$ select public.app_ncr_dispose(current_setting('test.ncr_b')::uuid, array['sort'], array[(select id from public.departments where code = 'RB')],
       null, array['7e200000-0000-0000-0000-000000000102']::uuid[]) $$,
  'the factory manager can name a normal employee as the responder'
);
select throws_ok(
  $$ select public.app_ncr_assign_responder(current_setting('test.ncr_b')::uuid, (select id from public.departments where code = 'RB'),
       '7e200000-0000-0000-0000-000000000108') $$,
  'INVALID_RESPONDER',
  'the factory manager cannot change the responder to a lab-only account'
);
reset role;

-- 7. สำเนาเตือนหัวหน้า (escalation): ผู้ถือคือผู้ตอบที่ระบุ (พนักงาน RB) หัวหน้าตามตำแหน่งคือ ผจก. RB ปกติ ไม่ใช่ ผจก. RB ที่เป็น lab-only
select ok(
  private.send_pending_work_reminders('2030-01-07 08:30+07') > 0,
  'the 08:30 reminder run sends reminders'
);
select ok(
  private.send_pending_work_escalations('2030-01-07 10:30+07') > 0,
  'the 10:30 run escalates what is still pending'
);
select ok(
  exists (select 1 from public.notifications n, jsonb_array_elements(n.digest) e
          where n.recipient_id = '7e200000-0000-0000-0000-000000000103' and n.kind = 'escalation'
            and e ->> 'item_id' = current_setting('test.ncr_b')),
  'the normal department manager gets the escalation for the employee''s pending NCR'
);
select is(
  (select count(*)::int from public.notifications n
   where n.kind = 'escalation' and n.recipient_id in ('7e200000-0000-0000-0000-000000000107', '7e200000-0000-0000-0000-000000000108')),
  0,
  'no escalation notification exists for the lab-only accounts'
);

-- 6. ปฏิเสธ -------------------------------------------------------------------------------------------
set local role anon;
select throws_ok(
  $$ select * from private.ncr_audience(gen_random_uuid(), 'qa') $$,
  '42501',
  null,
  'anon cannot call ncr_audience'
);
reset role;
set local role authenticated;
select throws_ok(
  $$ select * from private.ncr_audience(gen_random_uuid(), 'qa') $$,
  '42501',
  null,
  'signed-in users cannot call ncr_audience'
);
reset role;

select * from finish();
rollback;
