-- อบรมการทำงาน: คำตอบฝึกตอบ NCR และความเห็นของผู้ตรวจ (20270128010000_training_submissions.sql)
--   ทุกคนที่ใช้งานอยู่ส่งคำตอบได้หลายครั้ง (รวมบัญชี lab-only) และเห็นเฉพาะคำตอบ + ความเห็นของตนเอง
--   ผู้ตรวจ = admin / factory_manager / assistant_factory_manager / general_manager (บทบาทจริง ใช้งานอยู่ ไม่ใช่ lab-only)
--   เห็นทุกคำตอบและเขียนความเห็นได้ · คนอื่น (รวมผู้จัดการแผนก) ถูกปฏิเสธ · โหมดทดสอบของ admin ถูกปฏิเสธทุกฟังก์ชัน
-- อ่านตารางตรงด้วย reset role เท่านั้น (ในนาม authenticated จะได้ 42501)
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- 1. โครงสร้าง สิทธิ์ตาราง และสิทธิ์ฟังก์ชัน ------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.training_submissions'::regclass, 'public.training_comments'::regclass)),
  'both tables have RLS enabled');
select ok(not exists (
    select 1 from unnest(array['public.training_submissions', 'public.training_comments']) t(name), unnest(array['anon', 'authenticated']) r(role),
      unnest(array['select', 'insert', 'update', 'delete']) p(priv)
    where has_table_privilege(r.role, t.name, p.priv)),
  'anon and authenticated have no table privilege on either table');
select is((select count(*)::integer from pg_policy where polrelid in ('public.training_submissions'::regclass, 'public.training_comments'::regclass)
           and polname = 'lab_only_no_access' and not polpermissive), 2,
  'both tables carry the restrictive lab-only policy (and no other policy)');
select is((select count(*)::integer from pg_policy where polrelid in ('public.training_submissions'::regclass, 'public.training_comments'::regclass)), 2,
  'no permissive policy opens either table');
select is((select count(*)::integer from pg_trigger where tgname = 'sandbox_guard'
           and tgrelid in ('public.training_submissions'::regclass, 'public.training_comments'::regclass)), 2,
  'both tables carry the sandbox guard trigger');
select is((select count(*)::integer from pg_proc p
           where p.oid in ('public.app_training_submit(text,text,jsonb)'::regprocedure, 'public.app_training_my_submissions(text)'::regprocedure,
                           'public.app_training_review_list(text)'::regprocedure, 'public.app_training_review_detail(uuid)'::regprocedure,
                           'public.app_training_comment(uuid,text)'::regprocedure, 'private.training_reviewer_id()'::regprocedure,
                           'private.training_comments_json(uuid)'::regprocedure)
             and p.prosecdef and p.proconfig @> array['search_path=""']), 7,
  'every training function is security definer with an empty search_path');
select ok(not exists (
    select 1 from unnest(array['public.app_training_submit(text,text,jsonb)', 'public.app_training_my_submissions(text)', 'public.app_training_review_list(text)',
                               'public.app_training_review_detail(uuid)', 'public.app_training_comment(uuid,text)']) f(sig)
    where has_function_privilege('anon', f.sig, 'execute') or not has_function_privilege('authenticated', f.sig, 'execute')),
  'the RPCs are for authenticated only (anon is denied)');
select ok(not has_function_privilege('authenticated', 'private.training_reviewer_id()', 'execute')
          and not has_function_privilege('authenticated', 'private.training_comments_json(uuid)', 'execute')
          and not has_function_privilege('anon', 'private.training_reviewer_id()', 'execute'),
  'clients cannot call the private helpers');
select is((select count(*)::integer from private.lab_only_unguarded_functions()), 0, 'every callable public function keeps the lab-only guard or is allowed');
select ok(array['app_training_submit', 'app_training_my_submissions', 'app_training_review_list', 'app_training_review_detail', 'app_training_comment']
          <@ private.lab_only_allowed_functions()
          and array['app_my_approval_modules', 'app_update_own_profile', 'app_update_own_photo', 'app_request_credential_change', 'app_am_i_master', 'app_log_client_error']
          <@ private.lab_only_allowed_functions(),
  'lab-only accounts may call the training RPCs, and the earlier allowed functions are kept');

-- 2. บัญชีทดสอบ ----------------------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('7a000000-0000-0000-0000-000000000001', 'tr-rb@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000002', 'tr-gr@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000003', 'tr-fm@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000004', 'tr-afm@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000005', 'tr-gm@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000006', 'tr-admin@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000007', 'tr-dm@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000008', 'tr-off@test.local', '{}'),
  ('7a000000-0000-0000-0000-000000000009', 'tr-lab@test.local', '{}');
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id, is_active)
select v.id::uuid, v.no, v.first_name, 'ทดสอบอบรม', v.email, v.title, (select id from public.departments where code = v.dept),
       (select id from public.roles where code = v.role), v.auth::uuid, v.active
from (values
  ('7a000000-0000-0000-0000-000000000101', 'TR-RB', 'พนักงานอาร์บี', 'tr-rb@test.local', 'พนักงาน', 'RB', 'staff', '7a000000-0000-0000-0000-000000000001', true),
  ('7a000000-0000-0000-0000-000000000102', 'TR-GR', 'พนักงานจีอาร์', 'tr-gr@test.local', 'พนักงาน', 'GR', 'staff', '7a000000-0000-0000-0000-000000000002', true),
  ('7a000000-0000-0000-0000-000000000103', 'TR-FM', 'ผจก.โรงงาน', 'tr-fm@test.local', 'ผู้จัดการโรงงาน', 'FT', 'factory_manager', '7a000000-0000-0000-0000-000000000003', true),
  ('7a000000-0000-0000-0000-000000000104', 'TR-AFM', 'ผู้ช่วยโรงงาน', 'tr-afm@test.local', 'ผู้ช่วยผู้จัดการโรงงาน', 'FT', 'assistant_factory_manager', '7a000000-0000-0000-0000-000000000004', true),
  ('7a000000-0000-0000-0000-000000000105', 'TR-GM', 'ผจก.ทั่วไป', 'tr-gm@test.local', 'ผู้จัดการทั่วไป', 'FT', 'general_manager', '7a000000-0000-0000-0000-000000000005', true),
  ('7a000000-0000-0000-0000-000000000106', 'TR-ADMIN', 'แอดมิน', 'tr-admin@test.local', 'ผู้ดูแลระบบ', 'FT', 'admin', '7a000000-0000-0000-0000-000000000006', true),
  ('7a000000-0000-0000-0000-000000000107', 'TR-DM', 'ผจก.แผนก', 'tr-dm@test.local', 'ผู้จัดการแผนก RB', 'RB', 'department_manager', '7a000000-0000-0000-0000-000000000007', true),
  ('7a000000-0000-0000-0000-000000000108', 'TR-OFF', 'ผจก.ลาออก', 'tr-off@test.local', 'ผู้จัดการโรงงาน (ปิดบัญชี)', 'FT', 'factory_manager', '7a000000-0000-0000-0000-000000000008', false)
) v(id, no, first_name, email, title, dept, role, auth, active);
-- บัญชี lab-only ที่ถูกตั้งบทบาท admin: ส่งคำตอบได้ แต่ไม่เป็นผู้ตรวจ
insert into public.employees (id, employee_no, first_name, last_name, email, job_title, department_id, role_id, auth_user_id)
select '7a000000-0000-0000-0000-000000000109', 'MNPLAB002', 'แล็บ', 'สอง', 'tr-lab@test.local', 'LAB',
       (select id from public.departments where code = 'QA'), (select id from public.roles where code = 'admin'), '7a000000-0000-0000-0000-000000000009'
where not exists (select 1 from public.employees where upper(employee_no) = 'MNPLAB002');
update public.employees set auth_user_id = '7a000000-0000-0000-0000-000000000009' where upper(employee_no) = 'MNPLAB002';
select is((select count(*)::integer from public.employees where employee_no like 'TR-%' and department_id is not null and role_id is not null), 8,
  'test accounts have a department and a role');

create schema tr_t;
grant usage on schema tr_t to authenticated;
create function tr_t.as_user(p_auth text) returns text language sql volatile as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true) $$;
create function tr_t.answer(p_root text default 'ดายสึกเพราะแผน PM นับเป็นเดือน') returns jsonb language sql immutable as $$
  select jsonb_build_object('causes', jsonb_build_array('machine', 'method'), 'root_cause', p_root,
    'correction', 'กักล็อตและวัด 100%', 'prevention', 'บันทึกชั่วโมงฉีดทุกหัวดาย') $$;
grant execute on all functions in schema tr_t to authenticated;

set local role authenticated;

-- 3. ผู้ฝึก RB: ส่ง ส่งซ้ำ เห็นของตนเอง ---------------------------------------------------------------------------
select tr_t.as_user('7a000000-0000-0000-0000-000000000001');
select is(public.app_training_my_submissions('ncr'), '[]'::jsonb, 'a new trainee has no submissions yet');
select set_config('test.s1', (public.app_training_submit('ncr', 'rb-diameter', tr_t.answer()) ->> 'id'), true);
select ok(current_setting('test.s1') ~ '^[0-9a-f-]{36}$', 'an RB staff member can send an answer and gets its id back');
select is(public.app_training_submit('ncr', 'rb-diameter', tr_t.answer()) ->> 'id', current_setting('test.s1'),
  'sending the very same answer again within 30 seconds (double click) returns the same row');
select set_config('test.s2', (public.app_training_submit('ncr', 'rb-diameter', tr_t.answer('รูดายสึก ไม่มีบันทึกชั่วโมงใช้งาน')) ->> 'id'), true);
select isnt(current_setting('test.s2'), current_setting('test.s1'), 'a changed answer to the same case is kept as a new submission');
select lives_ok($$ select public.app_training_submit('ncr', 'gr-cut-length',
    '{"causes":["man","man"],"root_cause":"  ใบมีดทื่อ  ","correction":"คัดแยกทั้งล็อต","prevention":null}'::jsonb) $$,
  'prevention may be null, duplicate causes are merged, surrounding spaces trimmed');
select is(jsonb_array_length(public.app_training_my_submissions('ncr')), 3, 'the trainee sees all three of their submissions');
select is(public.app_training_my_submissions('ncr') -> 0 ->> 'case_id', 'gr-cut-length', 'newest first');
select is(public.app_training_my_submissions('ncr') -> 0 -> 'causes', '["man"]'::jsonb, 'causes were de-duplicated');
select is(public.app_training_my_submissions('ncr') -> 0 ->> 'root_cause', 'ใบมีดทื่อ', 'answers are stored trimmed');
select is(public.app_training_my_submissions('ncr') -> 0 -> 'prevention', 'null'::jsonb, 'an empty prevention is stored as null');

-- คำตอบที่ไม่ผ่านกติกาเดียวกับ app_ncr_respond
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', '{"causes":[],"root_cause":"ดายสึกมาก","correction":"กักล็อตทั้งหมด"}'::jsonb) $$,
  'TRAINING_CAUSES_REQUIRED', 'at least one 4M+E cause is required');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', '{"causes":["luck"],"root_cause":"ดายสึกมาก","correction":"กักล็อตทั้งหมด"}'::jsonb) $$,
  'TRAINING_CAUSES_REQUIRED', 'only the seven 4M+E cause codes are accepted');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', '{"causes":[1],"root_cause":"ดายสึกมาก","correction":"กักล็อตทั้งหมด"}'::jsonb) $$,
  'TRAINING_CAUSES_REQUIRED', 'cause codes must be strings');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', '{"causes":["man"],"root_cause":" สึก ","correction":"กักล็อตทั้งหมด"}'::jsonb) $$,
  'TRAINING_ROOT_CAUSE_REQUIRED', 'the root cause needs at least 5 characters after trimming');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', '{"causes":["man"],"root_cause":"ดายสึกมาก"}'::jsonb) $$,
  'TRAINING_CORRECTION_REQUIRED', 'the correction is required');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', '{"causes":["man"],"root_cause":"ดายสึกมาก","correction":"กักล็อตทั้งหมด","prevention":"ไม่"}'::jsonb) $$,
  'TRAINING_PREVENTION_INVALID', 'a written prevention needs at least 5 characters');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', jsonb_build_object('causes', jsonb_build_array('man'), 'root_cause', repeat('ก', 5001), 'correction', 'กักล็อตทั้งหมด')) $$,
  'TRAINING_ROOT_CAUSE_REQUIRED', 'answers are capped at 5,000 characters');
select throws_ok($$ select public.app_training_submit('ncr', 'RB-Diameter; drop', tr_t.answer()) $$, 'TRAINING_INVALID_CASE', 'a malformed case id is refused');
select throws_ok($$ select public.app_training_submit('qc', 'rb-diameter', tr_t.answer()) $$, 'TRAINING_INVALID_CASE', 'an unknown topic is refused');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', '"text"'::jsonb) $$, 'TRAINING_INVALID_ANSWER', 'the answer must be an object');

-- ผู้ฝึกไม่ใช่ผู้ตรวจ
select throws_ok($$ select public.app_training_review_list('ncr') $$, 'NOT_AUTHORIZED', 'a trainee cannot list everyone''s answers');
select throws_ok(format('select public.app_training_review_detail(%L)', current_setting('test.s1')), 'NOT_AUTHORIZED', 'nor open one in review mode');
select throws_ok(format('select public.app_training_comment(%L, %L)', current_setting('test.s1'), 'ดีมาก'), 'NOT_AUTHORIZED', 'nor comment, even on their own answer');
select throws_ok($$ select * from public.training_submissions $$, '42501', null, 'nor read the table directly');
select throws_ok($$ insert into public.training_comments (submission_id, author_id, body) values (current_setting('test.s1')::uuid, '7a000000-0000-0000-0000-000000000101', 'แอบเขียน') $$,
  '42501', null, 'nor write a comment row directly');

-- 4. ผู้ฝึก GR: เห็นเฉพาะของตนเอง --------------------------------------------------------------------------------
select tr_t.as_user('7a000000-0000-0000-0000-000000000002');
select is(public.app_training_my_submissions('ncr'), '[]'::jsonb, 'another trainee does not see the RB trainee''s answers');
select lives_ok($$ select public.app_training_submit('ncr', 'gr-grinding', tr_t.answer()) $$, 'a GR staff member can send an answer too');

-- 5. ผู้ตรวจทั้งสี่บทบาท ----------------------------------------------------------------------------------------------
select tr_t.as_user('7a000000-0000-0000-0000-000000000003');
select is(jsonb_array_length(public.app_training_review_list('ncr')), 4, 'the factory manager sees every submission (3 from RB staff + 1 from GR staff)');
select ok(not exists (select 1 from jsonb_array_elements(public.app_training_review_list('ncr')) x(value) where x.value ? 'root_cause'),
  'the list is a summary without the answer text');
select is((select x.value ->> 'department_code' from jsonb_array_elements(public.app_training_review_list('ncr')) x(value) where x.value ->> 'case_id' = 'gr-grinding'), 'GR',
  'each row carries the sender''s department at the time of sending');
select is(public.app_training_review_detail(current_setting('test.s2')::uuid) ->> 'root_cause', 'รูดายสึก ไม่มีบันทึกชั่วโมงใช้งาน', 'the factory manager opens one answer in full');
select is((public.app_training_review_detail(current_setting('test.s2')::uuid) ->> 'attempt')::integer, 2, 'it is the second attempt at that case');
select is((public.app_training_review_detail(current_setting('test.s1')::uuid) ->> 'attempts')::integer, 2, 'out of two attempts by that person');
select is(jsonb_array_length(public.app_training_comment(current_setting('test.s1')::uuid, '  สาเหตุยังเป็นอาการ ลองถามทำไมต่อ  ')), 1, 'the factory manager writes a comment');
select is(public.app_training_review_detail(current_setting('test.s1')::uuid) -> 'comments' -> 0 ->> 'body', 'สาเหตุยังเป็นอาการ ลองถามทำไมต่อ', 'the comment is stored trimmed');
select is(public.app_training_review_detail(current_setting('test.s1')::uuid) -> 'comments' -> 0 ->> 'author_name', 'ผจก.โรงงาน ทดสอบอบรม', 'with the reviewer''s name');
select throws_ok(format('select public.app_training_comment(%L, %L)', current_setting('test.s1'), ' ก '), 'TRAINING_COMMENT_INVALID', 'a comment needs at least 2 characters');
select throws_ok(format('select public.app_training_comment(%L, %L)', current_setting('test.s1'), repeat('ก', 2001)), 'TRAINING_COMMENT_INVALID', 'and at most 2,000');
select throws_ok($$ select public.app_training_comment('7a000000-0000-0000-0000-00000000ffff', 'ไม่มีใบนี้') $$, 'TRAINING_NOT_FOUND', 'commenting on an unknown answer is refused');
select throws_ok($$ select public.app_training_review_detail('7a000000-0000-0000-0000-00000000ffff') $$, 'TRAINING_NOT_FOUND', 'opening an unknown answer is refused');
select is(public.app_training_review_list('ncr') -> 0 ->> 'comment_count', '0', 'the newest answer (GR) has no comment yet');

select tr_t.as_user('7a000000-0000-0000-0000-000000000004');
select is(jsonb_array_length(public.app_training_comment(current_setting('test.s1')::uuid, 'แก้ไขดีแล้ว')), 2, 'the assistant factory manager can comment as well');
select tr_t.as_user('7a000000-0000-0000-0000-000000000005');
select is(jsonb_array_length(public.app_training_review_list('ncr')), 4, 'the general manager sees every submission');
select lives_ok(format('select public.app_training_comment(%L, %L)', current_setting('test.s2'), 'ป้องกันชัดเจน'), 'the general manager can comment');
select tr_t.as_user('7a000000-0000-0000-0000-000000000006');
select is(jsonb_array_length(public.app_training_review_list('ncr')), 4, 'admin sees every submission');
select is(jsonb_array_length(public.app_training_review_detail(current_setting('test.s1')::uuid) -> 'comments'), 2, 'admin sees both comments on the first answer');

-- 6. ผู้ที่ไม่ใช่ผู้ตรวจ --------------------------------------------------------------------------------------------
select tr_t.as_user('7a000000-0000-0000-0000-000000000007');
select throws_ok($$ select public.app_training_review_list('ncr') $$, 'NOT_AUTHORIZED', 'a department manager is not a reviewer');
select throws_ok(format('select public.app_training_comment(%L, %L)', current_setting('test.s1'), 'ความเห็น'), 'NOT_AUTHORIZED', 'and cannot comment');
select tr_t.as_user('7a000000-0000-0000-0000-000000000008');
select throws_ok($$ select public.app_training_review_list('ncr') $$, 'NOT_AUTHORIZED', 'an inactive factory manager is not a reviewer');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', tr_t.answer()) $$, 'NOT_AUTHORIZED', 'nor can an inactive account send answers');
select tr_t.as_user('7a000000-0000-0000-0000-000000000009');
select lives_ok($$ select public.app_training_submit('ncr', 'pk-mixed-label', tr_t.answer()) $$, 'a lab-only account can send an answer');
select is(jsonb_array_length(public.app_training_my_submissions('ncr')), 1, 'and sees it');
select throws_ok($$ select public.app_training_review_list('ncr') $$, 'NOT_AUTHORIZED', 'a lab-only account with the admin role is still not a reviewer');
select throws_ok(format('select public.app_training_comment(%L, %L)', current_setting('test.s1'), 'ความเห็น'), 'NOT_AUTHORIZED', 'and cannot comment');
select tr_t.as_user('00000000-0000-0000-0000-00000000dead');
select throws_ok($$ select public.app_training_my_submissions('ncr') $$, 'NOT_AUTHORIZED', 'a signed-in user without an employee row is refused');

-- 7. ผู้ฝึกเห็นความเห็นบนคำตอบของตนเอง --------------------------------------------------------------------------------
select tr_t.as_user('7a000000-0000-0000-0000-000000000001');
select is((select jsonb_array_length(x.value -> 'comments') from jsonb_array_elements(public.app_training_my_submissions('ncr')) x(value) where x.value ->> 'id' = current_setting('test.s1')), 2,
  'the trainee reads both reviewer comments on their first answer');
select is((select x.value -> 'comments' -> 0 ->> 'author_name' from jsonb_array_elements(public.app_training_my_submissions('ncr')) x(value) where x.value ->> 'id' = current_setting('test.s1')),
  'ผจก.โรงงาน ทดสอบอบรม', 'oldest comment first, with the reviewer''s name');
select ok(not exists (select 1 from jsonb_array_elements(public.app_training_my_submissions('ncr')) x(value), jsonb_array_elements(x.value -> 'comments') c(value)
                      where c.value ? 'author_id'), 'comment rows do not expose reviewer ids');

-- 8. โหมดทดสอบของ admin ---------------------------------------------------------------------------------------------
reset role;
insert into public.sandbox_sessions (admin_auth_user_id, admin_employee_id, persona_employee_id)
values ('7a000000-0000-0000-0000-000000000006', '7a000000-0000-0000-0000-000000000106', (select id from public.employees where employee_no = 'SBX-RB-STAFF'));
set local role authenticated;
select tr_t.as_user('7a000000-0000-0000-0000-000000000006');
select throws_ok($$ select public.app_training_submit('ncr', 'rb-diameter', tr_t.answer()) $$, 'SANDBOX_MODULE_UNSUPPORTED', 'admin in test mode cannot send answers');
select throws_ok($$ select public.app_training_my_submissions('ncr') $$, 'SANDBOX_MODULE_UNSUPPORTED', 'nor read their own');
select throws_ok($$ select public.app_training_review_list('ncr') $$, 'SANDBOX_MODULE_UNSUPPORTED', 'nor review');
select throws_ok(format('select public.app_training_review_detail(%L)', current_setting('test.s1')), 'SANDBOX_MODULE_UNSUPPORTED', 'nor open an answer');
select throws_ok(format('select public.app_training_comment(%L, %L)', current_setting('test.s1'), 'ความเห็น'), 'SANDBOX_MODULE_UNSUPPORTED', 'nor comment');

-- 9. ข้อมูลในตาราง ---------------------------------------------------------------------------------------------------
reset role;
select is((select count(*)::integer from public.training_submissions where employee_id::text like '7a000000-%'), 5,
  'five submissions are stored (RB 3, GR 1, lab-only 1: the double click did not add a row)');
select is((select count(*)::integer from public.training_comments c join public.training_submissions s on s.id = c.submission_id where s.employee_id::text like '7a000000-%'), 3,
  'three comments are stored');
select is((select department_id from public.training_submissions where id = current_setting('test.s1')::uuid), (select id from public.departments where code = 'RB'),
  'the sender''s department is kept on the submission');

select * from finish();
rollback;
