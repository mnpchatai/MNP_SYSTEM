-- อบรมการทำงาน (#/training): เก็บคำตอบฝึกตอบ NCR และความเห็นของผู้ตรวจ (เจ้าของระบบกำหนด 2026-12-02 หลัง PR #485)
--
-- 1. พนักงานกรอกฟอร์มฝึกตอบใบจำลองแล้วกดส่ง คำตอบถูกบันทึก ผู้ฝึกเห็นแค่ "ส่งแล้ว" (ไม่เห็นคำตอบตัวอย่างและเกณฑ์ตรวจ — หน้าเว็บ)
-- 2. ส่งใบเดิมซ้ำได้หลายครั้ง ทุกครั้งเก็บไว้พร้อมเวลา (ไม่แก้ ไม่ลบ)
-- 3. ผู้ตรวจ = admin · ผู้จัดการโรงงาน (factory_manager) · ผู้ช่วยผู้จัดการโรงงาน (assistant_factory_manager) · ผู้จัดการทั่วไป (general_manager)
--    ดูบทบาทจริงของบัญชี (employees.role_id ไม่ใช่ acting_role_id) และบัญชีต้องใช้งานอยู่ บัญชี lab-only ไม่เป็นผู้ตรวจแม้ตั้งบทบาท admin
--    ผู้ตรวจเห็นคำตอบทุกคน และเขียนความเห็นกลับได้ (ความเห็นแก้/ลบไม่ได้ แถวความเห็นจึงเป็นบันทึกย้อนหลังในตัว: ใคร เขียนอะไร เมื่อไร)
-- 4. ผู้ฝึกเห็นคำตอบของตนเองและความเห็นของผู้ตรวจบนคำตอบนั้น
--
-- ใครส่งได้: พนักงานทุกคนที่ล็อกอินและยังใช้งานอยู่ รวมบัญชี lab-only (MNPLAB…) และแผนก ID — เหมือนเมนูที่ทุกคนเห็น
--   ฟังก์ชัน app_training_* จึงอยู่ใน private.lab_only_allowed_functions() (ไม่มี private.lab_only_block())
-- โหมดทดสอบของ admin: ไม่รองรับ (SANDBOX_MODULE_UNSUPPORTED ทุกฟังก์ชัน และ trigger sandbox_guard บนทั้งสองตาราง) หน้าเว็บซ่อนเมนูในโหมดทดสอบ
--
-- สิทธิ์: ผ่าน RPC security definer เท่านั้น · ตารางเปิด RLS ไม่มี policy ให้ใคร ไม่ grant ให้ anon/authenticated
-- เนื้อหาใบจำลองและคำตอบตัวอย่างอยู่ในหน้าเว็บ (modules/training-ncr.js) ฐานข้อมูลเก็บแค่รหัสใบ (case_id) และคำตอบ
-- ช่องคำตอบและกติกาเดียวกับ app_ncr_respond: causes ≥ 1 หมวดจาก 7 หมวด 4M+E · root_cause / correction 5–5,000 ตัวอักษร · prevention ว่างหรือ 5–5,000
--
-- Rollback (ข้อมูลคำตอบหายทั้งหมด — export ก่อนถ้าต้องเก็บ):
--   drop function public.app_training_submit(text, text, jsonb); drop function public.app_training_my_submissions(text);
--   drop function public.app_training_review_list(text); drop function public.app_training_review_detail(uuid);
--   drop function public.app_training_comment(uuid, text); drop function private.training_reviewer_id();
--   drop table public.training_comments; drop table public.training_submissions;
--   แล้วนำนิยาม private.lab_only_allowed_functions() จาก 20261113010000_master_account.sql กลับมา

-- 1. ตาราง -------------------------------------------------------------------------------------------------
create table public.training_submissions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  -- แผนกของผู้ส่ง ณ เวลาส่ง (กรองตามแผนกในหน้าผู้ตรวจ ไม่เปลี่ยนตามเมื่อย้ายแผนกภายหลัง)
  department_id uuid references public.departments(id),
  topic text not null check (topic in ('ncr')),
  case_id text not null check (case_id ~ '^[a-z]{2}-[a-z0-9-]{1,40}$'),
  causes text[] not null check (
    cardinality(causes) between 1 and 7
    and causes <@ array['man', 'machine', 'material', 'method', 'measure', 'environment', 'other']::text[]),
  root_cause text not null check (char_length(btrim(root_cause, E' \t\r\n')) between 5 and 5000),
  correction text not null check (char_length(btrim(correction, E' \t\r\n')) between 5 and 5000),
  prevention text check (prevention is null or char_length(btrim(prevention, E' \t\r\n')) between 5 and 5000),
  created_at timestamptz not null default clock_timestamp()
);
create index training_submissions_employee_idx on public.training_submissions(employee_id, topic, created_at desc);
create index training_submissions_topic_idx on public.training_submissions(topic, created_at desc);
alter table public.training_submissions enable row level security;
revoke all on public.training_submissions from public, anon, authenticated;
select private.lab_only_guard_table('public.training_submissions');
select private.sandbox_guard_table('public.training_submissions');
comment on table public.training_submissions is
  'คำตอบฝึกตอบ NCR ของหน้าอบรมการทำงาน (#/training) ทุกครั้งที่ส่ง · เข้าถึงผ่าน app_training_* เท่านั้น';

create table public.training_comments (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.training_submissions(id) on delete cascade,
  author_id uuid not null references public.employees(id),
  body text not null check (char_length(btrim(body, E' \t\r\n')) between 2 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index training_comments_submission_idx on public.training_comments(submission_id, created_at);
create index training_comments_author_idx on public.training_comments(author_id);
alter table public.training_comments enable row level security;
revoke all on public.training_comments from public, anon, authenticated;
select private.lab_only_guard_table('public.training_comments');
select private.sandbox_guard_table('public.training_comments');
comment on table public.training_comments is
  'ความเห็นของผู้ตรวจ (admin / ผจก.โรงงาน / ผู้ช่วย ผจก.โรงงาน / ผจก.ทั่วไป) บนคำตอบฝึก · แก้/ลบไม่ได้ · เข้าถึงผ่าน app_training_* เท่านั้น';

-- 2. ตัวช่วย -----------------------------------------------------------------------------------------------
-- รหัสพนักงานของผู้ตรวจที่เรียกอยู่ หรือ NULL ถ้าไม่ใช่ผู้ตรวจ (บทบาทจริง · ใช้งานอยู่ · ไม่ใช่บัญชี lab-only)
create function private.training_reviewer_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
  from public.employees e
  join public.roles r on r.id = e.role_id
  where e.auth_user_id = (select auth.uid())
    and e.is_active
    and r.code in ('admin', 'factory_manager', 'assistant_factory_manager', 'general_manager')
    and upper(e.employee_no) <> all (private.lab_only_employee_nos())
  limit 1
$$;
revoke all on function private.training_reviewer_id() from public, anon, authenticated;

-- ความเห็นของคำตอบหนึ่งใบ เรียงตามเวลา (ใช้ทั้งหน้าผู้ฝึกและหน้าผู้ตรวจ)
create function private.training_comments_json(p_submission_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'body', c.body,
      'created_at', c.created_at,
      'author_name', btrim(coalesce(a.first_name, '') || ' ' || coalesce(a.last_name, ''))
    ) order by c.created_at, c.id), '[]'::jsonb)
  from public.training_comments c
  join public.employees a on a.id = c.author_id
  where c.submission_id = p_submission_id
$$;
revoke all on function private.training_comments_json(uuid) from public, anon, authenticated;

-- 3. ส่งคำตอบ (ทุกคน) ------------------------------------------------------------------------------------
-- p_answer = { causes: text[], root_cause, correction, prevention? } · คืน { id, created_at }
-- กดส่งซ้ำด้วยคำตอบเดิมทุกตัวอักษรภายใน 30 วินาที (กดสองครั้ง/เน็ตช้า) = คืนแถวเดิม ไม่เพิ่มแถวใหม่
create function public.app_training_submit(p_topic text, p_case_id text, p_answer jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_employee uuid;
  v_department uuid;
  v_causes text[];
  v_root text;
  v_correction text;
  v_prevention text;
  v_row public.training_submissions;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  select e.id, e.department_id into v_employee, v_department
  from public.employees e where e.auth_user_id = auth.uid() and e.is_active limit 1;
  if v_employee is null then raise exception 'NOT_AUTHORIZED'; end if;

  if p_topic is distinct from 'ncr' then raise exception 'TRAINING_INVALID_CASE'; end if;
  if p_case_id is null or p_case_id !~ '^[a-z]{2}-[a-z0-9-]{1,40}$' then raise exception 'TRAINING_INVALID_CASE'; end if;
  if p_answer is null or jsonb_typeof(p_answer) <> 'object' then raise exception 'TRAINING_INVALID_ANSWER'; end if;

  if jsonb_typeof(p_answer -> 'causes') is distinct from 'array'
    or exists (select 1 from jsonb_array_elements(p_answer -> 'causes') x(value) where jsonb_typeof(x.value) <> 'string') then
    raise exception 'TRAINING_CAUSES_REQUIRED';
  end if;
  select coalesce(array_agg(distinct x.value order by x.value), '{}'::text[]) into v_causes
  from jsonb_array_elements_text(p_answer -> 'causes') x(value);
  if cardinality(v_causes) = 0
    or not v_causes <@ array['man', 'machine', 'material', 'method', 'measure', 'environment', 'other']::text[] then
    raise exception 'TRAINING_CAUSES_REQUIRED';
  end if;

  if jsonb_typeof(p_answer -> 'root_cause') is distinct from 'string'
    or char_length(btrim(p_answer ->> 'root_cause', E' \t\r\n')) not between 5 and 5000 then
    raise exception 'TRAINING_ROOT_CAUSE_REQUIRED';
  end if;
  if jsonb_typeof(p_answer -> 'correction') is distinct from 'string'
    or char_length(btrim(p_answer ->> 'correction', E' \t\r\n')) not between 5 and 5000 then
    raise exception 'TRAINING_CORRECTION_REQUIRED';
  end if;
  if p_answer ? 'prevention' and jsonb_typeof(p_answer -> 'prevention') not in ('string', 'null') then
    raise exception 'TRAINING_PREVENTION_INVALID';
  end if;
  v_root := btrim(p_answer ->> 'root_cause', E' \t\r\n');
  v_correction := btrim(p_answer ->> 'correction', E' \t\r\n');
  v_prevention := nullif(btrim(coalesce(p_answer ->> 'prevention', ''), E' \t\r\n'), '');
  if v_prevention is not null and char_length(v_prevention) not between 5 and 5000 then
    raise exception 'TRAINING_PREVENTION_INVALID';
  end if;

  -- กันกดซ้ำพร้อมกันของคนเดียวกัน (สองคำขอในจังหวะเดียวกันเห็นแถวเดิมทั้งคู่)
  perform pg_advisory_xact_lock(hashtextextended('training_submit:' || v_employee::text, 0));
  select s.* into v_row
  from public.training_submissions s
  where s.employee_id = v_employee and s.topic = p_topic and s.case_id = p_case_id
    and s.created_at > now() - interval '30 seconds'
    and s.causes = v_causes and s.root_cause = v_root and s.correction = v_correction
    and s.prevention is not distinct from v_prevention
  order by s.created_at desc
  limit 1;
  if v_row.id is null then
    insert into public.training_submissions (employee_id, department_id, topic, case_id, causes, root_cause, correction, prevention)
    values (v_employee, v_department, p_topic, p_case_id, v_causes, v_root, v_correction, v_prevention)
    returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'created_at', v_row.created_at);
end;
$$;
revoke all on function public.app_training_submit(text, text, jsonb) from public, anon;
grant execute on function public.app_training_submit(text, text, jsonb) to authenticated;

-- 4. คำตอบของฉัน (ทุกคน) พร้อมความเห็นของผู้ตรวจ ใหม่สุดก่อน -------------------------------------------------
create function public.app_training_my_submissions(p_topic text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  v_employee := private.current_employee_id();
  if v_employee is null then raise exception 'NOT_AUTHORIZED'; end if;
  if p_topic is distinct from 'ncr' then raise exception 'TRAINING_INVALID_CASE'; end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'case_id', s.case_id, 'created_at', s.created_at,
        'causes', to_jsonb(s.causes), 'root_cause', s.root_cause, 'correction', s.correction, 'prevention', s.prevention,
        'comments', private.training_comments_json(s.id)
      ) order by s.created_at desc, s.id), '[]'::jsonb)
    from (
      select * from public.training_submissions
      where employee_id = v_employee and topic = p_topic
      order by created_at desc
      limit 500
    ) s
  );
end;
$$;
revoke all on function public.app_training_my_submissions(text) from public, anon;
grant execute on function public.app_training_my_submissions(text) to authenticated;

-- 5. ผู้ตรวจ: รายการคำตอบทุกคน (สรุป ไม่มีเนื้อคำตอบ) ใหม่สุดก่อน 2,000 แถว -------------------------------------
create function public.app_training_review_list(p_topic text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  if private.training_reviewer_id() is null then raise exception 'NOT_AUTHORIZED'; end if;
  if p_topic is distinct from 'ncr' then raise exception 'TRAINING_INVALID_CASE'; end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'case_id', s.case_id, 'created_at', s.created_at,
        'employee_id', s.employee_id, 'employee_no', e.employee_no,
        'employee_name', btrim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')),
        'department_code', d.code, 'department_name', d.name_th,
        'comment_count', (select count(*) from public.training_comments c where c.submission_id = s.id)
      ) order by s.created_at desc, s.id), '[]'::jsonb)
    from (
      select * from public.training_submissions
      where topic = p_topic
      order by created_at desc
      limit 2000
    ) s
    join public.employees e on e.id = s.employee_id
    left join public.departments d on d.id = s.department_id
  );
end;
$$;
revoke all on function public.app_training_review_list(text) from public, anon;
grant execute on function public.app_training_review_list(text) to authenticated;

-- 6. ผู้ตรวจ: คำตอบหนึ่งใบเต็ม พร้อมความเห็น และจำนวนครั้งที่คนนี้ส่งใบเดียวกัน --------------------------------------
create function public.app_training_review_detail(p_submission_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  if private.training_reviewer_id() is null then raise exception 'NOT_AUTHORIZED'; end if;

  select jsonb_build_object(
      'id', s.id, 'topic', s.topic, 'case_id', s.case_id, 'created_at', s.created_at,
      'employee_id', s.employee_id, 'employee_no', e.employee_no,
      'employee_name', btrim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')),
      'department_code', d.code, 'department_name', d.name_th,
      'causes', to_jsonb(s.causes), 'root_cause', s.root_cause, 'correction', s.correction, 'prevention', s.prevention,
      'attempt', (select count(*) from public.training_submissions o
                  where o.employee_id = s.employee_id and o.topic = s.topic and o.case_id = s.case_id
                    and (o.created_at, o.id) <= (s.created_at, s.id)),
      'attempts', (select count(*) from public.training_submissions o
                   where o.employee_id = s.employee_id and o.topic = s.topic and o.case_id = s.case_id),
      'comments', private.training_comments_json(s.id))
  into v_result
  from public.training_submissions s
  join public.employees e on e.id = s.employee_id
  left join public.departments d on d.id = s.department_id
  where s.id = p_submission_id;
  if v_result is null then raise exception 'TRAINING_NOT_FOUND'; end if;
  return v_result;
end;
$$;
revoke all on function public.app_training_review_detail(uuid) from public, anon;
grant execute on function public.app_training_review_detail(uuid) to authenticated;

-- 7. ผู้ตรวจ: เขียนความเห็นบนคำตอบ (2–2,000 ตัวอักษร) คืนความเห็นทั้งหมดของคำตอบนั้น ------------------------------
create function public.app_training_comment(p_submission_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reviewer uuid;
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if (private.sandbox_persona()).id is not null then raise exception 'SANDBOX_MODULE_UNSUPPORTED'; end if;
  v_reviewer := private.training_reviewer_id();
  if v_reviewer is null then raise exception 'NOT_AUTHORIZED'; end if;
  if char_length(v_body) not between 2 and 2000 then raise exception 'TRAINING_COMMENT_INVALID'; end if;
  perform 1 from public.training_submissions s where s.id = p_submission_id for share;
  if not found then raise exception 'TRAINING_NOT_FOUND'; end if;

  insert into public.training_comments (submission_id, author_id, body) values (p_submission_id, v_reviewer, v_body);
  return private.training_comments_json(p_submission_id);
end;
$$;
revoke all on function public.app_training_comment(uuid, text) from public, anon;
grant execute on function public.app_training_comment(uuid, text) to authenticated;

-- 8. บัญชี lab-only ใช้หน้าอบรมได้ (นิยามจาก 20261113010000_master_account.sql + ฟังก์ชัน app_training_* 5 ตัว)
--    ผู้ตรวจยังไม่รวมบัญชี lab-only เพราะ private.training_reviewer_id() ตัดรายชื่อนี้ออก
create or replace function private.lab_only_allowed_functions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'app_my_approval_modules',
    'app_update_own_profile', 'app_update_own_photo', 'app_request_credential_change',
    'app_am_i_master', 'app_log_client_error',
    'app_training_submit', 'app_training_my_submissions',
    'app_training_review_list', 'app_training_review_detail', 'app_training_comment'
  ]
$$;
revoke all on function private.lab_only_allowed_functions() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from private.lab_only_unguarded_functions()) then
    raise exception 'lab-only guard: some callable functions are still unguarded';
  end if;
end $$;
