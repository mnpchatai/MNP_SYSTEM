-- ทดสอบสิทธิ์ดู MNP LAB ของผู้จัดการแผนก QA และพนักงานแผนก RB (20270219010000_lab_access_qa_manager_rb_staff.sql)
--   อ่านได้: ผู้จัดการแผนก QA · พนักงานแผนก RB ทุกบทบาท (active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ)
--   เขียนไม่ได้: อัปโหลด แนบกราฟ ตั้งล็อต รับทราบสัญญาณ ตั้งช่วงอ้างอิง · ผล Lab ในหน้า NCR ยังเป็นของ admin
--   ไม่ได้สิทธิ์: พนักงาน QA ทั่วไป ผู้ช่วยผู้จัดการแผนก QA ผู้จัดการแผนกอื่น พนักงาน RB ที่ปิดใช้งาน / ถูกลบ / เป็นบัญชีทดสอบ
begin;

create extension if not exists pgtap with schema extensions;
select plan(36);

-- 1. โครงสร้าง ------------------------------------------------------------------
select ok(
  not has_function_privilege('authenticated', 'private.is_lab_rule_viewer(uuid)', 'execute')
    and not has_function_privilege('anon', 'private.is_lab_rule_viewer(uuid)', 'execute')
    and not has_function_privilege('public', 'private.is_lab_rule_viewer(uuid)', 'execute'),
  'the LAB viewer rule is not callable through the Data API'
);
select ok(pg_get_functiondef('private.can_write_lab()'::regprocedure) !~ 'is_lab_rule_viewer',
  'the LAB write rule does not include the new viewers');

-- 2. ผู้ใช้ทดสอบ -----------------------------------------------------------------
create function pg_temp.as_user(p_auth text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_user(text) to authenticated;

insert into auth.users (id, email, raw_user_meta_data)
select ('8f000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'lab-rule-' || n || '@mnp.local', '{}'::jsonb
from generate_series(1, 10) n;

insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active, is_test, deleted_at)
select v.id::uuid, v.no, 'ทดสอบ', v.no, v.email, 'ทดสอบ',
       (select d.id from public.departments d where d.code = v.dept), (select r.id from public.roles r where r.code = v.role),
       v.auth::uuid, v.active, v.test, v.deleted::timestamptz
from (values
  ('8f000000-0000-0000-0000-000000000101', 'LRQA01', 'lab-rule-1@mnp.local', 'QA', 'department_manager', '8f000000-0000-0000-0000-000000000001', true, false, null),
  ('8f000000-0000-0000-0000-000000000102', 'LRRB01', 'lab-rule-2@mnp.local', 'RB', 'staff', '8f000000-0000-0000-0000-000000000002', true, false, null),
  ('8f000000-0000-0000-0000-000000000103', 'LRQA02', 'lab-rule-3@mnp.local', 'QA', 'staff', '8f000000-0000-0000-0000-000000000003', true, false, null),
  ('8f000000-0000-0000-0000-000000000104', 'LRQA03', 'lab-rule-4@mnp.local', 'QA', 'assistant_department_manager', '8f000000-0000-0000-0000-000000000004', true, false, null),
  ('8f000000-0000-0000-0000-000000000105', 'LRGR01', 'lab-rule-5@mnp.local', 'GR', 'department_manager', '8f000000-0000-0000-0000-000000000005', true, false, null),
  ('8f000000-0000-0000-0000-000000000106', 'LRRB02', 'lab-rule-6@mnp.local', 'RB', 'staff', '8f000000-0000-0000-0000-000000000006', false, false, null),
  ('8f000000-0000-0000-0000-000000000107', 'LRRB03', 'lab-rule-7@mnp.local', 'RB', 'staff', null, false, true, null),
  ('8f000000-0000-0000-0000-000000000108', 'LRRB04', 'lab-rule-8@mnp.local', 'RB', 'staff', '8f000000-0000-0000-0000-000000000008', true, false, '2026-12-01'),
  ('8f000000-0000-0000-0000-000000000109', 'LRQA04', 'lab-rule-9@mnp.local', 'QA', 'department_manager', '8f000000-0000-0000-0000-000000000009', false, false, null)
) as v(id, no, email, dept, role, auth, active, test, deleted);
select is((select count(*) from public.employees where id::text like '8f000000-%'), 9::bigint, 'the nine test employees exist');

-- 3. ผู้จัดการแผนก QA: อ่านได้ เขียนไม่ได้ ------------------------------------------------
set local role authenticated;
select pg_temp.as_user('8f000000-0000-0000-0000-000000000001');
select is(public.app_lab_access(), true, 'the QA manager has MNP LAB access');
select is(public.app_lab_can_write(), false, 'the QA manager is view only');
select is(public.app_lab_only(), false, 'the QA manager is not a lab-only account');
select lives_ok($$ select public.app_lab_mdr_feed('F1') $$, 'the QA manager can read the MDR feed');
select lives_ok($$ select public.app_lab_mdr_trend('F1') $$, 'the QA manager can read the trend alerts');
select lives_ok($$ select public.app_lab_mdr_reference('F1') $$, 'the QA manager can read the reference ranges');
select throws_ok($$ select public.app_lab_mdr_upload('[]'::jsonb) $$, 'NOT_AUTHORIZED', 'the QA manager cannot upload MDR results');
select throws_ok($$ select public.app_lab_mdr_attach_curves('[]'::jsonb) $$, 'NOT_AUTHORIZED', 'the QA manager cannot attach curves');
select throws_ok($$ select public.app_lab_mdr_set_lots('[]'::jsonb, false) $$, 'NOT_AUTHORIZED', 'the QA manager cannot set lots');
select throws_ok($$ select public.app_lab_mdr_trend_ack(1, 'ยางล็อตใหม่') $$, 'NOT_AUTHORIZED', 'the QA manager cannot acknowledge a trend alert');
select throws_ok($$ select public.app_lab_mdr_reference_set('F1', 'A1', 5, 180, '2026-10-01', '2026-10-05', 'ตั้งใหม่') $$,
  'NOT_AUTHORIZED', 'the QA manager cannot set a reference range');
select throws_ok($$ select public.app_ncr_lab_lots('00000000-0000-0000-0000-000000000000', '[]'::jsonb) $$,
  'NOT_AUTHORIZED', 'the QA manager still cannot read Lab results inside NCR (admin only)');
select throws_ok($$ select count(*) from public.lab_mdr_tests $$, '42501', null, 'the QA manager cannot read the result table directly');

-- 4. พนักงานแผนก RB: อ่านได้ เขียนไม่ได้ --------------------------------------------------
select pg_temp.as_user('8f000000-0000-0000-0000-000000000002');
select is(public.app_lab_access(), true, 'an RB staff member has MNP LAB access');
select is(public.app_lab_can_write(), false, 'an RB staff member is view only');
select lives_ok($$ select public.app_lab_mdr_feed('F2') $$, 'an RB staff member can read the MDR feed');
select lives_ok($$ select public.app_lab_mdr_trend('F2') $$, 'an RB staff member can read the trend alerts');
select throws_ok($$ select public.app_lab_mdr_upload('[]'::jsonb) $$, 'NOT_AUTHORIZED', 'an RB staff member cannot upload MDR results');
select throws_ok($$ select public.app_lab_mdr_set_lots('[]'::jsonb, false) $$, 'NOT_AUTHORIZED', 'an RB staff member cannot set lots');
select throws_ok($$ select public.app_lab_mdr_trend_ack(1, 'ยางล็อตใหม่') $$, 'NOT_AUTHORIZED', 'an RB staff member cannot acknowledge a trend alert');
select throws_ok($$ select public.app_lab_mdr_reference_set('F2', 'A1', 5, 180, '2026-10-01', '2026-10-05', 'ตั้งใหม่') $$,
  'NOT_AUTHORIZED', 'an RB staff member cannot set a reference range');

-- 5. ไม่ได้สิทธิ์ -------------------------------------------------------------------------
select pg_temp.as_user('8f000000-0000-0000-0000-000000000003');
select is(public.app_lab_access(), false, 'a QA staff member who is not on the view list has no LAB access');
select throws_ok($$ select public.app_lab_mdr_feed('F1') $$, 'NOT_AUTHORIZED', 'a QA staff member cannot read the MDR feed');
select pg_temp.as_user('8f000000-0000-0000-0000-000000000004');
select is(public.app_lab_access(), false, 'a QA assistant manager has no LAB access (manager only)');
select pg_temp.as_user('8f000000-0000-0000-0000-000000000005');
select is(public.app_lab_access(), false, 'another department manager (GR) has no LAB access');
select throws_ok($$ select public.app_lab_mdr_feed('F1') $$, 'NOT_AUTHORIZED', 'another department manager cannot read the MDR feed');
select pg_temp.as_user('8f000000-0000-0000-0000-000000000006');
select is(public.app_lab_access(), false, 'a deactivated RB staff member has no LAB access');
select pg_temp.as_user('8f000000-0000-0000-0000-000000000009');
select is(public.app_lab_access(), false, 'a deactivated QA manager has no LAB access');
-- ถูกลบแต่ยัง active และผูกบัญชีล็อกอิน: current_employee_id ไม่กรอง deleted_at จึงถึงกติกาจริง
select pg_temp.as_user('8f000000-0000-0000-0000-000000000008');
select is(public.app_lab_access(), false, 'a deleted RB staff member has no LAB access');
reset role;
-- บัญชีทดสอบ (CHECK employees_test_persona_inert บังคับ inactive ไม่มีล็อกอิน) และบัญชีที่ถูกลบ: ตรวจที่กติกาโดยตรงด้วย
select is(private.is_lab_rule_viewer('8f000000-0000-0000-0000-000000000107'), false, 'a test RB account is not a LAB viewer');
select is(private.is_lab_rule_viewer('8f000000-0000-0000-0000-000000000108'), false, 'a deleted RB account is not a LAB viewer');

-- 6. ผู้รับแจ้งเตือนแนวโน้มไม่เปลี่ยน -------------------------------------------------------
select ok(not (private.lab_mdr_trend_recipients() && array['8f000000-0000-0000-0000-000000000101', '8f000000-0000-0000-0000-000000000102']::uuid[]),
  'the QA manager and RB staff do not receive trend notifications (RB heads only)');
select is(private.is_lab_rule_viewer('50000000-0000-0000-0000-000000000003'), false, 'a regular seed employee is not a LAB viewer');

select * from finish();
rollback;
