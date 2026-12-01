-- ผู้ดูแลระบบจัดการแผนก: เพิ่ม/แก้ไข/ปิด-เปิด/ลบ ผ่าน RPC app_admin_*_department
-- ตรวจ: สิทธิ์ (anon / พนักงาน / admin), รูปแบบชื่อย่อ, ซ้ำไม่สนตัวพิมพ์, ชื่อย่อล็อกเมื่อมีข้อมูลอ้างอิง,
-- ปิดไม่ได้เมื่อมีพนักงาน active, ลบได้เฉพาะแผนกที่ไม่มีอะไรอ้างอิง, ตัวเลือกเครื่องจักร, audit_logs
begin;

create extension if not exists pgtap with schema extensions;
select plan(63);

insert into auth.users (id, email) values
  ('adda0000-0000-0000-0000-000000000001', 'dpadmin@example.com'),
  ('adda0000-0000-0000-0000-000000000002', 'dpstaff@example.com');

insert into public.employees (id, auth_user_id, employee_no, first_name, last_name, email, department_id, role_id) values
  ('adbb0000-0000-0000-0000-000000000001', 'adda0000-0000-0000-0000-000000000001', 'DPADMIN', 'ผู้ดูแล', 'ทดสอบ',
   'dpadmin@example.com', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004'),
  ('adbb0000-0000-0000-0000-000000000002', 'adda0000-0000-0000-0000-000000000002', 'DPSTAFF', 'พนักงาน', 'ทดสอบ',
   'dpstaff@example.com', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001');

create temp table dept_ids (label text primary key, id uuid);
grant select, insert, update on dept_ids to authenticated;

set local role authenticated;

-- ---------- สิทธิ์ ----------
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok(
  $$ select * from public.app_admin_list_departments() $$,
  'AUTH_REQUIRED', 'listing departments requires a signed-in user'
);

select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$ select * from public.app_admin_list_departments() $$,
  'NOT_AUTHORIZED', 'a staff member cannot list departments for management'
);
select throws_ok(
  $$ select public.app_admin_save_department(null, 'ZQ1', 'ทดสอบ', 'Test', false) $$,
  'NOT_AUTHORIZED', 'a staff member cannot create a department'
);
select throws_ok(
  $$ select public.app_admin_set_department_active('10000000-0000-0000-0000-000000000001', false) $$,
  'NOT_AUTHORIZED', 'a staff member cannot deactivate a department'
);
select throws_ok(
  $$ select public.app_admin_delete_department('10000000-0000-0000-0000-000000000001') $$,
  'NOT_AUTHORIZED', 'a staff member cannot delete a department'
);

-- ---------- เพิ่มแผนก ----------
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select throws_ok(
  $$ select public.app_admin_save_department(null, '1AB', 'ทดสอบ', null, false) $$,
  '23514', null, 'a code starting with a digit is rejected'
);
select throws_ok(
  $$ select public.app_admin_save_department(null, 'A', 'ทดสอบ', null, false) $$,
  '23514', null, 'a one-letter code is rejected'
);
select throws_ok(
  $$ select public.app_admin_save_department(null, 'ABCDEFG', 'ทดสอบ', null, false) $$,
  '23514', null, 'a seven-letter code is rejected'
);
select throws_ok(
  $$ select public.app_admin_save_department(null, 'A-B', 'ทดสอบ', null, false) $$,
  '23514', null, 'a code with a symbol is rejected'
);
select throws_ok(
  $$ select public.app_admin_save_department(null, 'ZQ1', '   ', null, false) $$,
  '23514', null, 'a blank Thai name is rejected'
);

insert into dept_ids values ('zq1', public.app_admin_save_department(null, ' zq1 ', ' แผนกทดสอบหนึ่ง ', '', false));
select ok((select id from dept_ids where label = 'zq1') is not null, 'an admin can create a department');

select throws_ok(
  $$ select public.app_admin_save_department(null, 'Zq1', 'ซ้ำ', null, false) $$,
  '23505', null, 'a duplicate code is rejected regardless of letter case'
);

reset role;
select results_eq(
  $$ select code, name_th, name_en, is_active, is_repair_site from public.departments where id = (select id from dept_ids where label = 'zq1') $$,
  $$ values ('ZQ1'::text, 'แผนกทดสอบหนึ่ง'::text, 'แผนกทดสอบหนึ่ง'::text, true, false) $$,
  'the code is upper-cased, the names are trimmed, a blank English name falls back to the Thai name'
);
select is(
  (select count(*) from public.audit_logs where action = 'CREATE_DEPARTMENT'
     and actor_id = 'adbb0000-0000-0000-0000-000000000001'
     and entity_id = (select id::text from dept_ids where label = 'zq1')
     and metadata -> 'after' ->> 'code' = 'ZQ1'),
  1::bigint, 'creating a department is audited with the new values'
);
select is(
  (select count(*) from public.machines where department_id = (select id from dept_ids where label = 'zq1')),
  0::bigint, 'a department that is not a repair site gets no machine options'
);

-- ---------- รายการ ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select results_eq(
  $$ select can_change_code, can_delete, can_deactivate, active_employee_count, code_locked_reason is null
       from public.app_admin_list_departments() where code = 'ZQ1' $$,
  $$ values (true, true, true, 0, true) $$,
  'an unused department can be renamed, deleted and deactivated'
);
select ok(
  (select count(*) from public.app_admin_list_departments()) >= 3,
  'the list contains the existing departments too'
);
select results_eq(
  $$ select can_change_code, can_delete, can_deactivate from public.app_admin_list_departments() where code = 'ID' $$,
  $$ values (false, false, false) $$,
  'a code that the system hard-codes is locked for rename, delete and deactivate'
);

-- ---------- แก้ไข ----------
select lives_ok(
  $$ select public.app_admin_save_department((select id from dept_ids where label = 'zq1'), 'ZQ9', 'แผนกทดสอบสอง', 'Test Two', true) $$,
  'an unused department can change its code, names and repair flag'
);
reset role;
select results_eq(
  $$ select code, name_th, name_en, is_repair_site from public.departments where id = (select id from dept_ids where label = 'zq1') $$,
  $$ values ('ZQ9'::text, 'แผนกทดสอบสอง'::text, 'Test Two'::text, true) $$,
  'the changes are stored'
);
select is(
  (select string_agg(code, ',' order by code collate "C") from public.machines
     where department_id = (select id from dept_ids where label = 'zq1') and is_placeholder),
  'ไม่มี,สร้างใหม่', 'turning on the repair flag adds the two placeholder machine options'
);
select is(
  (select count(*) from public.audit_logs where action = 'UPDATE_DEPARTMENT'
     and entity_id = (select id::text from dept_ids where label = 'zq1')
     and metadata -> 'before' ->> 'code' = 'ZQ1' and metadata -> 'after' ->> 'code' = 'ZQ9'
     and metadata -> 'before' ->> 'is_repair_site' = 'false' and metadata -> 'after' ->> 'is_repair_site' = 'true'),
  1::bigint, 'the update is audited with before and after values'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$ select public.app_admin_save_department((select id from dept_ids where label = 'zq1'), 'zq9', 'แผนกทดสอบสอง', 'Test Two', true) $$,
  'saving the same values again is accepted'
);
reset role;
select is(
  (select count(*) from public.audit_logs where action = 'UPDATE_DEPARTMENT' and entity_id = (select id::text from dept_ids where label = 'zq1')),
  1::bigint, 'saving without any change writes no new audit row'
);
select is(
  (select count(*) from public.machines where department_id = (select id from dept_ids where label = 'zq1') and is_placeholder),
  2::bigint, 'the placeholder machine options are not duplicated'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.app_admin_save_department((select id from dept_ids where label = 'zq1'), 'ID', 'ชื่อย่อซ้ำ', null, true) $$,
  '23505', null, 'renaming to a code that another department has is rejected'
);
select throws_ok(
  $$ select public.app_admin_save_department('adff0000-0000-0000-0000-00000000ffff', 'ZQ7', 'ไม่มีแผนกนี้', null, false) $$,
  'P0002', null, 'editing a department that does not exist is rejected'
);

-- ---------- มีพนักงานในแผนก: ชื่อย่อล็อก ปิด/ลบไม่ได้ ----------
reset role;
insert into public.employees (id, auth_user_id, employee_no, first_name, last_name, email, department_id, role_id)
values ('adbb0000-0000-0000-0000-000000000003', null, 'DPMEMBER', 'สมาชิก', 'ทดสอบ', 'dpmember@example.com',
        (select id from dept_ids where label = 'zq1'), '20000000-0000-0000-0000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select results_eq(
  $$ select can_change_code, can_delete, can_deactivate, active_employee_count,
            code_locked_reason like '%พนักงาน 1%', deactivate_blocked_reason like '%1 คน%'
       from public.app_admin_list_departments() where code = 'ZQ9' $$,
  $$ values (false, false, false, 1, true, true) $$,
  'a department with an active employee: code locked, delete and deactivate blocked, reasons name the employee count'
);
select throws_ok(
  $$ select public.app_admin_save_department((select id from dept_ids where label = 'zq1'), 'ZQ8', 'แผนกทดสอบสอง', 'Test Two', true) $$,
  '23503', null, 'the code cannot change once an employee refers to the department'
);
select lives_ok(
  $$ select public.app_admin_save_department((select id from dept_ids where label = 'zq1'), 'ZQ9', 'แผนกทดสอบสาม', 'Test Three', false) $$,
  'names and the repair flag can still change'
);
select throws_ok(
  $$ select public.app_admin_set_department_active((select id from dept_ids where label = 'zq1'), false) $$,
  '23503', null, 'a department with an active employee cannot be deactivated'
);
select throws_ok(
  $$ select public.app_admin_delete_department((select id from dept_ids where label = 'zq1')) $$,
  '23503', null, 'a department that an employee refers to cannot be deleted'
);

-- พนักงานคนนั้นถูกปิดใช้งานแล้ว: ปิดแผนกได้ แต่ยังลบ/แก้ชื่อย่อไม่ได้ (ยังมีแถวอ้างอิงอยู่)
reset role;
update public.employees set is_active = false where id = 'adbb0000-0000-0000-0000-000000000003';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select results_eq(
  $$ select can_change_code, can_delete, can_deactivate from public.app_admin_list_departments() where code = 'ZQ9' $$,
  $$ values (false, false, true) $$,
  'with only inactive employees left the department can be deactivated but still not renamed or deleted'
);
select lives_ok(
  $$ select public.app_admin_set_department_active((select id from dept_ids where label = 'zq1'), false) $$,
  'an admin can deactivate a department with no active employees'
);
reset role;
select is(
  (select is_active from public.departments where id = (select id from dept_ids where label = 'zq1')),
  false, 'the department is now inactive'
);
select is(
  (select count(*) from public.audit_logs where action = 'DEACTIVATE_DEPARTMENT'
     and entity_id = (select id::text from dept_ids where label = 'zq1')
     and metadata -> 'before' ->> 'is_active' = 'true' and metadata -> 'after' ->> 'is_active' = 'false'),
  1::bigint, 'deactivation is audited'
);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(
  (select is_active from public.app_admin_list_departments() where code = 'ZQ9'),
  false, 'the management list still shows an inactive department'
);
select lives_ok(
  $$ select public.app_admin_set_department_active((select id from dept_ids where label = 'zq1'), true) $$,
  'an inactive department can be reactivated'
);
reset role;
select is(
  (select count(*) from public.audit_logs where action = 'ACTIVATE_DEPARTMENT'
     and entity_id = (select id::text from dept_ids where label = 'zq1')),
  1::bigint, 'reactivation is audited'
);

-- ---------- ลบ ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into dept_ids values ('zq2', public.app_admin_save_department(null, 'ZQ2', 'แผนกที่จะลบ', 'To Delete', true));
select lives_ok(
  $$ select public.app_admin_delete_department((select id from dept_ids where label = 'zq2')) $$,
  'a department with no references can be deleted'
);
reset role;
select is(
  (select count(*) from public.departments where code = 'ZQ2')
  + (select count(*) from public.machines where department_id = (select id from dept_ids where label = 'zq2')),
  0::bigint, 'the department and its unused placeholder machine options are gone'
);
select is(
  (select count(*) from public.audit_logs where action = 'DELETE_DEPARTMENT'
     and entity_id = (select id::text from dept_ids where label = 'zq2')
     and metadata -> 'before' ->> 'code' = 'ZQ2'),
  1::bigint, 'deletion is audited with the deleted values'
);

-- ตัวเลือกเครื่องจักรที่ถูกใช้แล้ว หรือเครื่องจริง = มีการอ้างอิง ลบแผนกไม่ได้
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into dept_ids values ('zq3', public.app_admin_save_department(null, 'ZQ3', 'แผนกมีเครื่อง', 'Has Machine', false));
reset role;
insert into public.machines (code, name, department_id) values ('ZQ3-M1', 'เครื่องจริงทดสอบ', (select id from dept_ids where label = 'zq3'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.app_admin_delete_department((select id from dept_ids where label = 'zq3')) $$,
  '23503', null, 'a department that owns a real machine cannot be deleted'
);
select ok(
  (select delete_blocked_reason like '%เครื่องจักร 1%' from public.app_admin_list_departments() where code = 'ZQ3'),
  'the reason says where the department is used'
);

-- รหัสที่เก็บเป็นข้อความ (ไม่มี FK) ก็นับเป็นการอ้างอิง
insert into dept_ids values ('zq4', public.app_admin_save_department(null, 'ZQ4', 'แผนกมีตัวนับ', 'Has Counter', false));
reset role;
insert into public.document_counters (department_code, year_key, last_number) values ('ZQ4', '99', 1);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select results_eq(
  $$ select can_change_code, can_delete, delete_blocked_reason like '%ตัวนับเลขที่เอกสาร 1%'
       from public.app_admin_list_departments() where code = 'ZQ4' $$,
  $$ values (false, false, true) $$,
  'a document counter that stores the code counts as a reference'
);

-- รหัสที่ระบบเขียนไว้ตรง ๆ ลบไม่ได้แม้ไม่มีข้อมูลอ้างอิง
select throws_ok(
  $$ select public.app_admin_delete_department((select id from public.app_admin_list_departments() where code = 'ID')) $$,
  '23503', null, 'a system-reserved code cannot be deleted'
);
select throws_ok(
  $$ select public.app_admin_set_department_active((select id from public.app_admin_list_departments() where code = 'ID'), false) $$,
  '23503', null, 'a system-reserved code cannot be deactivated'
);

-- ---------- รหัสที่ระบบล็อก ----------
reset role;
select set_config('request.jwt.claims', '', true);
select ok(
  array['AC', 'AD', 'BD', 'BG', 'EX', 'FT', 'GR', 'HR', 'ID', 'IT', 'MGT', 'MS', 'MT',
        'PC', 'PK', 'PP', 'PT', 'QA', 'RB', 'SA', 'SE', 'SP', 'SR', 'ST', 'WH'] <@ private.department_system_codes()
  and array_length(private.department_system_codes(), 1) = 25,
  'every department code that the code base hard-codes is locked (25 codes)'
);
select ok(
  not (private.department_system_codes() && array['FIN', 'OPS', 'PUR']),
  'codes that appear only in seed data are not locked'
);

-- ---------- โหมดทดสอบ: จัดการแผนกไม่ได้ ----------
insert into public.employees (id, auth_user_id, employee_no, first_name, last_name, email, department_id, role_id, is_active, is_test)
values ('adbb0000-0000-0000-0000-000000000009', null, 'DPSBX', 'ทดสอบ', 'โหมดทดสอบ', 'dpsbx@example.com',
        '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', false, true);
insert into public.sandbox_sessions (admin_auth_user_id, admin_employee_id, persona_employee_id)
values ('adda0000-0000-0000-0000-000000000001', 'adbb0000-0000-0000-0000-000000000001', 'adbb0000-0000-0000-0000-000000000009');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ select public.app_admin_save_department(null, 'ZQS', 'ทดสอบโหมดทดสอบ', null, false) $$,
  '23514', null, 'writing a department while in sandbox mode is refused with a Thai message'
);
select lives_ok(
  $$ select * from public.app_admin_list_departments() $$,
  'the department list can still be read in sandbox mode'
);
reset role;
select set_config('request.jwt.claims', '', true);
delete from public.sandbox_sessions where admin_auth_user_id = 'adda0000-0000-0000-0000-000000000001';

-- ---------- ข้อมูลอ้างอิงเพิ่มเติม: สำเนาถึงแผนก / รหัสข้อความของใบขอสิทธิ์ / ใบที่ยังไม่จบ / ประเภทคำร้อง ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into dept_ids values ('zq5', public.app_admin_save_department(null, 'ZQ5', 'แผนกถูกสำเนาถึง', 'Cc Target', false));
insert into dept_ids values ('zq6', public.app_admin_save_department(null, 'ZQ6', 'แผนกมีใบค้าง', 'Open Doc', false));
insert into dept_ids values ('zq7', public.app_admin_save_department(null, 'ZQ7', 'แผนกเจ้าของประเภท', 'Type Owner', false));
insert into dept_ids values ('zq8', public.app_admin_save_department(null, 'ZQ8', 'แผนกในใบขอสิทธิ์', 'Itar Subject', false));
insert into dept_ids values ('zq9', public.app_admin_save_department(null, 'ZQ9B', 'แผนกมีใบที่จบแล้ว', 'Closed Doc', false));
reset role;
select set_config('request.jwt.claims', '', true);

insert into public.requests (id, request_no, request_type_id, requester_id, department_id, title, description, status, current_step, cc_department_ids)
select x.id::uuid, x.no, t.id, 'adbb0000-0000-0000-0000-000000000001', x.dept, x.no, 'ข้อมูลจำลอง', x.status::public.request_status, 0, x.cc
from (values
  ('adcc0000-0000-0000-0000-000000000001', 'ZQ-CC', '10000000-0000-0000-0000-000000000001'::uuid, 'completed', array[(select id from dept_ids where label = 'zq5')]),
  ('adcc0000-0000-0000-0000-000000000002', 'ZQ-OPEN', (select id from dept_ids where label = 'zq6'), 'in_progress', '{}'::uuid[]),
  ('adcc0000-0000-0000-0000-000000000003', 'ZQ-DONE', (select id from dept_ids where label = 'zq9'), 'completed', '{}'::uuid[])
) x(id, no, dept, status, cc) cross join public.request_types t where t.code = 'MT_REPAIR';

insert into public.request_types (code, prefix, name_th, name_en, owning_department_id)
values ('ZQT', 'ZQT', 'ประเภททดสอบ', 'Test Type', (select id from dept_ids where label = 'zq7'));

insert into public.itar_requests (doc_no, doc_year, doc_seq, requester_id, request_type, reason, department_id, subject_name_th, subject_department_code)
values ('ZQ-ITAR-1', 2099, 1, 'adbb0000-0000-0000-0000-000000000001', 'change', 'ทดสอบ',
        '10000000-0000-0000-0000-000000000001', 'ผู้ใช้ทดสอบ', 'zq8');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select results_eq(
  $$ select can_change_code, can_delete, delete_blocked_reason like '%ใบคำร้องที่ส่งสำเนาถึงแผนกนี้ 1%'
       from public.app_admin_list_departments() where code = 'ZQ5' $$,
  $$ values (false, false, true) $$,
  'a request that copies to the department (cc_department_ids) counts as a reference'
);
select results_eq(
  $$ select can_change_code, can_delete, delete_blocked_reason like '%ใบขอสิทธิ์ IT (แผนกของผู้ใช้) 1%'
       from public.app_admin_list_departments() where code = 'ZQ8' $$,
  $$ values (false, false, true) $$,
  'an IT access request that stores the department code as text counts as a reference'
);
select results_eq(
  $$ select can_deactivate, deactivate_blocked_reason like '%ใบที่ยังไม่จบ: ใบคำร้อง 1%'
       from public.app_admin_list_departments() where code = 'ZQ6' $$,
  $$ values (false, true) $$,
  'a department with an unfinished request cannot be deactivated'
);
select throws_ok(
  $$ select public.app_admin_set_department_active((select id from dept_ids where label = 'zq6'), false) $$,
  '23503', null, 'deactivating a department with an unfinished request is refused'
);
select results_eq(
  $$ select can_deactivate, can_delete from public.app_admin_list_departments() where code = 'ZQ9B' $$,
  $$ values (true, false) $$,
  'a department whose requests are all finished can be deactivated but not deleted'
);
select results_eq(
  $$ select can_deactivate, deactivate_blocked_reason like '%ประเภทคำร้องที่ยังเปิดใช้งานอยู่ 1 ประเภท%'
       from public.app_admin_list_departments() where code = 'ZQ7' $$,
  $$ values (false, true) $$,
  'the owning department of an active request type cannot be deactivated'
);
reset role;
select set_config('request.jwt.claims', '', true);
update public.request_types set is_active = false where code = 'ZQT';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"adda0000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(
  (select can_deactivate from public.app_admin_list_departments() where code = 'ZQ7'),
  true, 'once the request type is inactive the owning department can be deactivated'
);

-- ---------- สิทธิ์ฟังก์ชัน ----------
reset role;
select ok(
  not has_function_privilege('anon', 'public.app_admin_list_departments()', 'execute')
  and not has_function_privilege('anon', 'public.app_admin_save_department(uuid, text, text, text, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.app_admin_set_department_active(uuid, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.app_admin_delete_department(uuid)', 'execute'),
  'anon cannot execute the department management functions'
);
select ok(
  has_function_privilege('authenticated', 'public.app_admin_list_departments()', 'execute')
  and has_function_privilege('authenticated', 'public.app_admin_save_department(uuid, text, text, text, boolean)', 'execute'),
  'signed-in users can call them (the admin check is inside)'
);
select ok(
  not has_function_privilege('authenticated', 'private.department_usage(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.department_status(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.department_require_admin(boolean)', 'execute'),
  'the private helpers are not callable by users'
);
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'app\_admin\_%department%' and p.prosecdef
      and p.proconfig @> array['search_path=""']),
  4::bigint, 'all four public functions are security definer with an empty search_path'
);
select ok(
  (select count(*) = 1 from pg_policies where schemaname = 'public' and tablename = 'departments' and policyname = 'departments_read'),
  'the departments RLS policy is unchanged'
);

select * from finish();
rollback;
