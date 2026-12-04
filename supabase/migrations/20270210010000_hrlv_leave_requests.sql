-- ใบลาออนไลน์ (HR-FM17 ใบลาหยุดงาน) โมดูลใหม่ของระบบสำนักงาน (prefix hrlv_) — ส่วนฐานข้อมูล (ยังไม่มีหน้าเว็บ)
--
-- ที่มา: เจ้าของตัดสิน 04/12/2026 (สเปก docs/hr-leave-spec.md ใน repo Work-Order) · ต้นแบบโครง = ใบสั่งงาน IT (itwo): events เพิ่มได้อย่างเดียว,
--   เลขเอกสารออกฝั่งฐานข้อมูล, โหมดทดสอบ (is_test), RPC security definer ล้วน, แจ้งเตือนผ่าน trigger บน events · สัญญา RPC: docs/hrlv-contract.md
--
-- ส่วน A  ผู้ใช้ HR + ตั้งค่า: hrlv_staff (ผู้มีสิทธิ์ HR) · hrlv_leave_types (ประเภทลา HR เพิ่ม/แก้/ปิดเอง ลบไม่ได้) · hrlv_employee_profiles (รายวัน/รายเดือน + วันเข้างาน)
--   · hrlv_quota_rules (สิทธิ์วันลาต่อปีตามอายุงาน) · hrlv_quota_overrides (ปรับสิทธิ์รายคน) · hrlv_settings (รหัสฟอร์ม/Rev) · hrlv_admin_log (ประวัติการตั้งค่า)
-- ส่วน B  ใบลา + สายอนุมัติ: hrlv_requests / hrlv_events / hrlv_attachments / hrlv_doc_counters · RPC สร้าง/อนุมัติ/ไม่อนุมัติ/ยกเลิก/รายการ/รายละเอียด/ทะเบียนรายปี
-- ส่วน C  แจ้งเตือน (trigger บน hrlv_events) + ล้างข้อมูลทดสอบ + ลงทะเบียนตารางในโหมดทดสอบ + สิทธิ์เรียกฟังก์ชัน
--
-- สายอนุมัติ (ตัดสินที่ฐานข้อมูลทั้งหมด · เจ้าของยืนยัน 04/12/2026)
--   status: pending_dept -> pending_hr -> pending_final -> approved · ปลายทางอื่น rejected / cancelled
--   1) ขั้นแผนก   = พนักงานแผนกเดียวกับผู้ลาที่ role_id = department_manager "เท่านั้น" (ผู้ช่วยผู้จัดการไม่ได้ ต่างจาก itwo) ใครกดก่อนนับ
--                   ผู้ลาเป็น department_manager ของแผนกตัวเอง หรือแผนกไม่มี department_manager ที่ใช้งานอยู่ -> ข้ามขั้น (บันทึก event dept_skipped พร้อมเหตุผล)
--   2) ขั้น HR    = แถวใน hrlv_staff · ผู้ลาเป็น HR เอง -> ต้องเป็น HR คนอื่น ถ้าไม่มี HR คนอื่นเลย -> ข้ามขั้น (hr_skipped)
--   3) ขั้นสุดท้าย = รายเดือน: ผู้จัดการทั่วไป (coalesce(acting_role_id, role_id) = general_manager ตามแบบ #492 admin ตั้งคนทำแทนได้ในหน้า Admin)
--                   รายวัน: factory_manager "เท่านั้น" (ผู้ช่วยผู้จัดการโรงงานไม่ได้) · ผู้จัดการโรงงานลาเอง -> ผู้จัดการทั่วไปอนุมัติแทน
--                   ผู้จัดการทั่วไปลาเอง -> จบที่ขั้น HR (final_skipped)
--   - ผู้ลาอนุมัติ/ไม่อนุมัติใบของตัวเองไม่ได้ทุกกรณี · ไม่อนุมัติขั้นใด = rejected จบ (เหตุผลบังคับ) · ผู้ลายกเลิกได้ก่อนอนุมัติครบ (เหตุผลบังคับ)
--   - HR ยกเลิกใบที่อนุมัติครบแล้วได้ (เหตุผลบังคับ) · HR ยกเลิกใบที่ตัวเองบันทึกแทนพนักงานได้ขณะยังรออนุมัติ (พนักงานอาจไม่มีบัญชี)
--   - "ขั้นถัดไป" ตัดสินตอนมาถึงขั้น (ไม่ใช่ตอนยื่น) จาก events (แหล่งความจริง) ผ่าน private.hrlv_step_state ฟังก์ชันเดียวที่ทั้ง RPC และ trigger แจ้งเตือนใช้
--
-- ข้อมูลที่ DB คำนวณเอง (ไม่เชื่อหน้าเว็บ): total_minutes = วันทำงาน (office_work_hours.working_isodow หัก company_holidays) x 480 นาที · ครึ่งวัน 240 · รายชั่วโมงหักพักเที่ยง
--   สิทธิ์ลา+ ต่อปีปฏิทิน (ปีของวันที่ลา): ใบที่ยังไม่ถูกปฏิเสธ/ยกเลิก (รวมที่ยังรออนุมัติ) + ใบนี้ ต้องไม่เกินสิทธิ์ · ลา− ไม่จำกัด
--   ไม่รับใบข้ามปีปฏิทิน · ไม่รับช่วงที่ไม่มีวันทำงาน · ไม่รับใบที่ซ้อนทับใบเดิมของคนเดียวกันที่ยังไม่ถูกปฏิเสธ/ยกเลิก
--
-- ISO: hrlv_events / hrlv_admin_log / hrlv_quota_overrides / hrlv_attachments เพิ่มได้อย่างเดียว (trigger กัน UPDATE/DELETE/TRUNCATE ยกเว้นล้างแถวทดสอบ)
--   hrlv_requests ลบไม่ได้ เปลี่ยนได้แค่ status ตามตารางการเปลี่ยนสถานะ · ทุกตารางเปิด RLS ไม่มี grant ตรงให้ใครรวม service_role (เขียน/อ่านผ่าน RPC เท่านั้น)
--
-- ของกลางที่ใช้ (ไม่คัดลอก): private.office_notify / office_notify_role (แจ้งเตือน) · office_clip / office_format_date · office_working_seconds + office_work_hours + company_holidays
--   (เวลาทำงาน) · employee_working_role_code (บทบาทที่ทำงาน = acting ก่อน) · office_is_system_admin · sandbox_* / lab_only_* · itwo_allowed_mime_types /
--   itwo_ext_matches_mime / itwo_file_path_order_id (ชนิดไฟล์/path แนบไฟล์ ชุดเดียวกับใบสั่งงาน IT — ถ้า itwo เปลี่ยนต้องดูว่ากระทบ hrlv)
--   ไม่แก้ตาราง employees / departments / roles ของเพื่อน (เพิ่มแถว persona ทดสอบ 2 แถวใน employees แบบ migration โหมดทดสอบรุ่นก่อน ๆ เท่านั้น)
--
-- ฟังก์ชันของโมดูลอื่นที่ "replace": private.sandbox_unguarded_tables() อย่างเดียว (แทรกชื่อตาราง hrlv_* ต่อท้ายนิยามที่ใช้อยู่ ไม่ตัดชื่อเดิม · ต้นทางล่าสุด 20270206010000)
--   (ไม่ replace ฟังก์ชันแจ้งเตือน/สิทธิ์ของ itwo/itrp/itar เลย)
--
-- ลำดับ deploy: ตารางและ RPC ใหม่ล้วน ยังไม่มีหน้าเว็บเรียก apply ก่อนหรือหลัง merge ได้
--   ก่อน apply ที่ production: เช็กว่าไม่มี migration ใหม่กว่า 20270207010000 / ชื่อชน และ private.sandbox_unguarded_tables() ยังมี 'itar_attachments'] ท้ายรายการครั้งเดียว
--   หลัง apply ตรวจ: 11 ตาราง hrlv_* RLS เปิด ไม่มี grant ตรง · RPC app_hrlv_* secdef + search_path='' + anon เรียกไม่ได้ · trigger events 5 ตัวเปิด ·
--   hrlv_staff = พนักงานแผนก HR ที่ใช้งานอยู่ · sandbox_unguarded_tables มีชื่อใหม่ครบ · bucket hrlv-files / hrlv-test-files private 20 MB
--
-- id ของ hrlv_events / hrlv_admin_log เป็น identity ตัวเดียวร่วมทั้งของจริงและทดสอบ: หลังล้างข้อมูลทดสอบ id ของของจริงจะเว้นช่อง (ไม่ใช่การลบประวัติจริง)
--   ผู้ตรวจ ISO ให้ใช้ created_at + เลขที่เอกสารอ้างอิงลำดับ
--
-- ย้อน (ตารางใหม่ ยังไม่มีข้อมูลจริง): drop function app_hrlv_* / app_sandbox_purge_hrlv / private.hrlv_* ; drop trigger hrlv_events_notify ; drop policy hrlv_* บน storage.objects ·
--   ลบ bucket hrlv-* ว่างๆ ผ่าน Storage API · drop table (ลูกก่อนแม่) hrlv_attachments, hrlv_events, hrlv_requests, hrlv_doc_counters, hrlv_admin_log, hrlv_quota_overrides,
--   hrlv_quota_rules, hrlv_employee_profiles, hrlv_leave_types, hrlv_settings, hrlv_staff · ลบ persona employees.employee_no like 'SBX-HR-%' ·
--   คืน private.sandbox_unguarded_tables() เป็นฉบับก่อนหน้า (เอาชื่อ hrlv_* ออก) · ถ้ามีข้อมูลจริงแล้ว ห้ามย้อน (เป็นบันทึก ISO) ให้แก้ไปข้างหน้าด้วย migration ใหม่

-- 0. ตรวจข้อมูลอ้างอิงที่ migration นี้ต้องใช้ ---------------------------------------------
do $$
begin
  if not exists (select 1 from public.roles where code = 'staff')
     or not exists (select 1 from public.roles where code = 'department_manager')
     or not exists (select 1 from public.roles where code = 'general_manager')
     or not exists (select 1 from public.roles where code = 'factory_manager') then
    raise exception 'ไม่พบบทบาท staff / department_manager / general_manager / factory_manager ที่โมดูลใบลาใช้กำหนดสายอนุมัติ';
  end if;
  if not exists (select 1 from public.departments where code = 'HR') then
    raise exception 'ไม่พบแผนก HR (departments.code = ''HR'') ที่โมดูลใบลาใช้ตั้งผู้มีสิทธิ์ HR';
  end if;
  if to_regprocedure('private.office_notify(uuid, text, text, text, uuid)') is null
     or to_regprocedure('private.office_notify_role(text, text, text, text, uuid[])') is null
     or to_regprocedure('private.office_clip(text, integer)') is null
     or to_regprocedure('private.office_format_date(date)') is null
     or to_regprocedure('private.office_is_system_admin(uuid)') is null
     or to_regprocedure('private.employee_working_role_code(uuid)') is null
     or to_regprocedure('private.office_working_seconds(timestamptz, timestamptz)') is null then
    raise exception 'ไม่พบตัวช่วยกลางของระบบสำนักงาน (office_notify/office_notify_role/office_clip/office_format_date/office_is_system_admin/employee_working_role_code/office_working_seconds) ต้อง apply migration ของ itwo/#492 และเวลาทำงานก่อน';
  end if;
  if to_regprocedure('private.itwo_allowed_mime_types()') is null
     or to_regprocedure('private.itwo_ext_matches_mime(text, text)') is null
     or to_regprocedure('private.itwo_file_path_order_id(text)') is null then
    raise exception 'ไม่พบตัวช่วยไฟล์แนบของใบสั่งงาน IT (itwo_allowed_mime_types/itwo_ext_matches_mime/itwo_file_path_order_id) ต้อง apply itwo รุ่น 2 ก่อน';
  end if;
  if to_regclass('public.office_work_hours') is null or to_regclass('public.company_holidays') is null then
    raise exception 'ไม่พบตาราง office_work_hours / company_holidays';
  end if;
  if to_regclass('public.hrlv_requests') is not null or to_regclass('public.hrlv_staff') is not null then
    raise exception 'มีตาราง hrlv_* อยู่แล้ว (migration นี้เคย apply หรือมีงานอื่นสร้างชื่อชน)';
  end if;
  if not ('itar_attachments' = any (private.sandbox_unguarded_tables())) then
    raise exception 'private.sandbox_unguarded_tables() ไม่ใช่ฉบับที่คาดไว้ (ไม่มี itar_attachments)';
  end if;
end $$;

-- 1. ตารางส่วน A: ผู้ใช้ HR + ตั้งค่า -----------------------------------------------------------
-- ผู้มีสิทธิ์ HR ของโมดูลนี้ (roles ของระบบเพื่อนไม่มีบทบาท HR จึงใช้ตารางของเรา) แก้ผ่าน app_hrlv_set_staff เท่านั้น
-- ไม่รู้จักโหมดทดสอบ: ติดด่าน sandbox_guard (แก้ไม่ได้ระหว่างอยู่ในโหมดทดสอบ) · แถวของ persona seed ใน migration นี้
create table public.hrlv_staff (
  employee_id uuid primary key references public.employees(id),
  is_hr boolean not null default true,
  updated_by uuid references public.employees(id),
  updated_at timestamptz not null default now()
);
create index hrlv_staff_updated_by_idx on public.hrlv_staff (updated_by) where updated_by is not null;
comment on table public.hrlv_staff is
  'ผู้มีสิทธิ์ HR ของใบลา (บันทึกแทนพนักงาน ตั้งค่า ขั้นอนุมัติ HR เห็นทุกใบ) · แก้ผ่าน app_hrlv_set_staff เท่านั้น';

-- ค่าตั้งค่าโมดูล แถวเดียวต่อโหมด (จริง/ทดสอบ): รหัสฟอร์มและ Rev ที่พิมพ์บนใบ
create table public.hrlv_settings (
  is_test boolean primary key,
  form_code text not null check (btrim(form_code) <> '' and char_length(form_code) <= 30),
  form_rev text not null check (btrim(form_rev) <> '' and char_length(form_rev) <= 30),
  updated_by uuid references public.employees(id),
  updated_at timestamptz not null default now()
);
create index hrlv_settings_updated_by_idx on public.hrlv_settings (updated_by) where updated_by is not null;

-- ประเภทลา (HR เพิ่ม/แก้/ปิดได้ ลบไม่ได้) pay_group: plus = ลา+ ไม่หักเงิน · minus = ลา− หักเงิน
create table public.hrlv_leave_types (
  id bigint generated by default as identity primary key,
  is_test boolean not null default false,
  code text not null check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name_th text not null check (btrim(name_th) <> '' and char_length(name_th) <= 80),
  pay_group text not null check (pay_group in ('plus', 'minus')),
  is_active boolean not null default true,
  sort_order integer not null default 100 check (sort_order between 0 and 9999),
  -- เตือนให้แนบเอกสารเมื่อลา >= N วัน (null = ไม่เตือน) · ไม่ใช่เงื่อนไขบังคับ
  attach_hint_days integer check (attach_hint_days is null or attach_hint_days between 1 and 366),
  -- ยื่นย้อนหลังได้ไม่เกิน N วัน (null = ไม่จำกัด) · HR บันทึกแทนพนักงานไม่ติดเพดานนี้
  max_backdate_days integer check (max_backdate_days is null or max_backdate_days between 0 and 366),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (is_test, code),
  unique (is_test, name_th),
  unique (id, is_test)
);
comment on table public.hrlv_leave_types is
  'ประเภทลาของใบลา · HR เพิ่ม/แก้/ปิดใช้ได้ ลบไม่ได้ (trigger) · แก้ผ่าน app_hrlv_save_leave_type และบันทึก hrlv_admin_log ทุกครั้ง';

-- ประเภทพนักงาน + วันเข้างาน (HR ตั้ง ไม่แก้ตาราง employees ของเพื่อน) พนักงานที่ยังไม่มีแถวนี้ยื่นใบลาไม่ได้
create table public.hrlv_employee_profiles (
  employee_id uuid primary key references public.employees(id),
  is_test boolean not null default false,
  employment_type text not null check (employment_type in ('daily', 'monthly')),
  start_date date not null check (start_date between date '1990-01-01' and date '2100-01-01'),
  updated_by uuid references public.employees(id),
  updated_at timestamptz not null default now()
);
create index hrlv_employee_profiles_updated_by_idx on public.hrlv_employee_profiles (updated_by) where updated_by is not null;
comment on table public.hrlv_employee_profiles is
  'ประเภทพนักงาน (รายวัน/รายเดือน) และวันเข้างานสำหรับใบลา · แก้ผ่าน app_hrlv_set_profile (บันทึก hrlv_admin_log ก่อน→หลัง)';

-- กติกาสิทธิ์วันลาต่อปี: แถวที่ min_service_months มากที่สุดที่ <= อายุงาน (ณ วันแรกที่ลา) และตรงประเภทพนักงาน (null = ทั้งสอง) เป็นผู้ชนะ
--   ประเภทลาที่ไม่มีกฎเลย (สำหรับประเภทพนักงานนั้น) = ไม่จำกัด · มีกฎแต่อายุงานยังไม่ถึงกฎใดเลย = 0 วัน
create table public.hrlv_quota_rules (
  id bigint generated always as identity primary key,
  is_test boolean not null default false,
  leave_type_id bigint not null,
  employment_type text check (employment_type is null or employment_type in ('daily', 'monthly')),
  min_service_months integer not null default 0 check (min_service_months between 0 and 1200),
  days_per_year numeric(6, 2) not null check (days_per_year >= 0 and days_per_year <= 366),
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now(),
  foreign key (leave_type_id, is_test) references public.hrlv_leave_types (id, is_test)
);
create unique index hrlv_quota_rules_key_idx
  on public.hrlv_quota_rules (is_test, leave_type_id, coalesce(employment_type, '*'), min_service_months);
create index hrlv_quota_rules_created_by_idx on public.hrlv_quota_rules (created_by) where created_by is not null;

-- ปรับสิทธิ์รายคนรายปี (เหตุผลบังคับ) เพิ่มได้อย่างเดียว ค่าล่าสุด (id มากสุด) ของ (คน, ปี, ประเภทลา) ชนะกฎทั่วไป
create table public.hrlv_quota_overrides (
  id bigint generated always as identity primary key,
  is_test boolean not null default false,
  employee_id uuid not null references public.employees(id),
  year integer not null check (year between 2000 and 2999),
  leave_type_id bigint not null,
  days numeric(6, 2) not null check (days >= 0 and days <= 366),
  reason text not null check (btrim(reason) <> '' and char_length(reason) <= 500),
  created_by uuid not null references public.employees(id),
  created_at timestamptz not null default now(),
  foreign key (leave_type_id, is_test) references public.hrlv_leave_types (id, is_test)
);
create index hrlv_quota_overrides_lookup_idx on public.hrlv_quota_overrides (employee_id, year, leave_type_id, id desc);
create index hrlv_quota_overrides_created_by_idx on public.hrlv_quota_overrides (created_by);

-- ประวัติการตั้งค่าของโมดูล (เพิ่มได้อย่างเดียว): HR เพิ่ม/ถอด, ประเภทลา, กฎสิทธิ์, ข้อมูลพนักงาน, รหัสฟอร์ม, เลขเอกสาร
create table public.hrlv_admin_log (
  id bigint generated always as identity primary key,
  is_test boolean not null default false,
  actor_id uuid not null references public.employees(id),
  action text not null check (action in (
    'staff_added', 'staff_removed', 'leave_type_added', 'leave_type_changed', 'quota_rule_added', 'quota_rule_changed',
    'quota_rule_removed', 'profile_set', 'override_set', 'settings_changed', 'doc_seq_set')),
  target_employee_id uuid references public.employees(id),
  reason text check (reason is null or char_length(reason) <= 500),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index hrlv_admin_log_actor_idx on public.hrlv_admin_log (actor_id);
create index hrlv_admin_log_target_idx on public.hrlv_admin_log (target_employee_id) where target_employee_id is not null;

-- ตัวนับเลขที่เอกสารรายปี แยกชุดของจริง/ทดสอบ (ใช้ผ่านฟังก์ชันเท่านั้น)
create table public.hrlv_doc_counters (
  is_test boolean not null default false,
  doc_year integer not null check (doc_year between 2000 and 2999),
  last_seq integer not null default 0 check (last_seq between 0 and 99999),
  updated_at timestamptz not null default now(),
  primary key (is_test, doc_year)
);

-- @@PART_B_TABLES@@

-- 2. ตัวช่วยภายใน (private) ส่วน A --------------------------------------------------------------
-- ผู้ทำรายการ: persona (ถ้า admin อยู่ในโหมดทดสอบ) ไม่เช่นนั้นพนักงานจริงที่ใช้งานอยู่ของ session นี้
create or replace function private.hrlv_actor()
returns public.employees
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  if auth.uid() is null then
    raise exception 'กรุณาเข้าสู่ระบบ' using errcode = 'insufficient_privilege';
  end if;
  v_actor := private.sandbox_persona();
  if v_actor.id is not null then
    return v_actor;
  end if;
  select * into v_actor
  from public.employees e
  where e.auth_user_id = auth.uid() and e.is_active and e.deleted_at is null and not e.is_test
  limit 1;
  if v_actor.id is null then
    raise exception 'ไม่พบบัญชีพนักงานที่เปิดใช้งาน กรุณาเข้าสู่ระบบใหม่หรือติดต่อ IT' using errcode = 'insufficient_privilege';
  end if;
  return v_actor;
end;
$$;
revoke all on function private.hrlv_actor() from public, anon, authenticated;

-- ผู้ทำรายการแบบไม่ raise (ให้ policy ของ Storage ตอบ "ไม่ได้" แทน error) · id ว่าง = ไม่มี
create or replace function private.hrlv_actor_quiet()
returns public.employees
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  if auth.uid() is null then
    return v_actor;
  end if;
  v_actor := private.sandbox_persona();
  if v_actor.id is not null then
    return v_actor;
  end if;
  select * into v_actor
  from public.employees e
  where e.auth_user_id = auth.uid() and e.is_active and e.deleted_at is null and not e.is_test
  limit 1;
  return v_actor;
end;
$$;
revoke all on function private.hrlv_actor_quiet() from public, anon, authenticated;

-- ข้อความใช้ซ้ำ: ตัดช่องว่างรวม tab / ขึ้นบรรทัดใหม่ · ว่าง = null
create or replace function private.hrlv_clean(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(coalesce(p_text, ''), E' \t\r\n'), '')
$$;
revoke all on function private.hrlv_clean(text) from public, anon, authenticated;

-- ลบได้เฉพาะแถวทดสอบ ภายใน app_sandbox_purge_hrlv (ตั้ง hrlv.purge = on แบบ transaction-local) แถวจริงลบไม่ได้เลย
create or replace function private.hrlv_purge_allowed(p_is_test boolean)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_is_test and coalesce(current_setting('hrlv.purge', true), '') = 'on'
$$;
revoke all on function private.hrlv_purge_allowed(boolean) from public, anon, authenticated;

-- กันแก้/ลบทุกตารางที่เป็นบันทึกเพิ่มได้อย่างเดียว (events, admin_log, overrides, attachments)
create or replace function private.hrlv_append_only_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'บันทึกนี้แก้ไขย้อนหลังไม่ได้ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  elsif tg_op = 'DELETE' then
    if private.hrlv_purge_allowed(old.is_test) then
      return old;
    end if;
    raise exception 'บันทึกนี้ลบไม่ได้ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  end if;
  raise exception 'บันทึกนี้ล้างทั้งตารางไม่ได้ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
end;
$$;
revoke all on function private.hrlv_append_only_guard() from public, anon, authenticated;

-- ตารางตั้งค่าที่แก้ได้แต่ลบไม่ได้ (ประเภทลา, ข้อมูลพนักงาน, รหัสฟอร์ม)
create or replace function private.hrlv_no_delete_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if private.hrlv_purge_allowed(old.is_test) then
      return old;
    end if;
    raise exception 'ข้อมูลตั้งค่านี้ลบไม่ได้ (ปิดใช้งานแทน)' using errcode = 'insufficient_privilege';
  end if;
  raise exception 'ข้อมูลตั้งค่านี้ล้างทั้งตารางไม่ได้' using errcode = 'insufficient_privilege';
end;
$$;
revoke all on function private.hrlv_no_delete_guard() from public, anon, authenticated;

-- ผู้ทำรายการมีสิทธิ์ HR ไหม (แถวใน hrlv_staff) · ใช้ตรวจสิทธิ์ของผู้เรียกที่ผ่าน hrlv_actor แล้ว
create or replace function private.hrlv_is_hr(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.hrlv_staff s where s.employee_id = p_employee_id and s.is_hr)
$$;
revoke all on function private.hrlv_is_hr(uuid) from public, anon, authenticated;

-- HR ที่ "ทำงานได้จริง" ในโหมดนั้น (ใช้เลือกผู้อนุมัติขั้น HR และผู้รับแจ้งเตือน)
--   ของจริง: active + ไม่ถูกลบ + ผูกบัญชีล็อกอินแล้ว + ไม่ใช่บัญชีทดสอบ/lab-only · โหมดทดสอบ: persona ที่อยู่ใน hrlv_staff (persona ล็อกอินไม่ได้ตามดีไซน์)
create or replace function private.hrlv_hr_ids(p_is_test boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
  from public.hrlv_staff s
  join public.employees e on e.id = s.employee_id
  where s.is_hr
    and e.deleted_at is null
    and e.is_test = p_is_test
    and (
      p_is_test
      or (e.is_active
          and e.auth_user_id is not null
          and upper(e.employee_no) <> all (private.lab_only_employee_nos()))
    )
$$;
revoke all on function private.hrlv_hr_ids(boolean) from public, anon, authenticated;

-- ผู้อนุมัติขั้นแผนกของแผนกหนึ่ง = role_id เป็น department_manager เท่านั้น (ไม่ใช้ acting_role_id, ไม่นับผู้ช่วย) · เงื่อนไข active เหมือน hrlv_hr_ids
create or replace function private.hrlv_dept_manager_ids(p_department_id uuid, p_is_test boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
  from public.employees e
  join public.roles r on r.id = e.role_id
  where e.department_id = p_department_id
    and r.code = 'department_manager'
    and e.deleted_at is null
    and e.is_test = p_is_test
    and (
      p_is_test
      or (e.is_active
          and e.auth_user_id is not null
          and upper(e.employee_no) <> all (private.lab_only_employee_nos()))
    )
$$;
revoke all on function private.hrlv_dept_manager_ids(uuid, boolean) from public, anon, authenticated;

-- ผู้ทำหน้าที่บทบาทหนึ่ง (coalesce(acting_role_id, role_id) = roles.code ตามแบบ #492) ในโหมดหนึ่ง · ใช้กับผู้จัดการทั่วไป/ผู้จัดการโรงงาน
--   "factory_manager เท่านั้น" = ไม่ดู assistant_factory_manager เพราะเทียบ code ตรงตัว
create or replace function private.hrlv_role_holder_ids(p_role_code text, p_is_test boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
  from public.employees e
  join public.roles r on r.id = coalesce(e.acting_role_id, e.role_id)
  where r.code = p_role_code
    and e.deleted_at is null
    and e.is_test = p_is_test
    and (
      p_is_test
      or (e.is_active
          and e.auth_user_id is not null
          and upper(e.employee_no) <> all (private.lab_only_employee_nos()))
    )
$$;
revoke all on function private.hrlv_role_holder_ids(text, boolean) from public, anon, authenticated;

-- อายุงานเป็นเดือนเต็ม ณ วันที่อ้างอิง (ก่อนวันเข้างาน = 0)
create or replace function private.hrlv_service_months(p_start_date date, p_ref_date date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_ref_date <= p_start_date then 0
    else (extract(year from age(p_ref_date, p_start_date)) * 12 + extract(month from age(p_ref_date, p_start_date)))::integer end
$$;
revoke all on function private.hrlv_service_months(date, date) from public, anon, authenticated;

-- จำนวนเวลาเป็นข้อความไทย: 1 วัน = 480 นาที เช่น "1 วัน 2 ชม. 30 นาที" · 0 = "0 วัน"
create or replace function private.hrlv_duration_text(p_minutes integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(concat_ws(' ',
    case when coalesce(p_minutes, 0) / 480 > 0 then (p_minutes / 480)::text || ' วัน' end,
    case when coalesce(p_minutes, 0) % 480 / 60 > 0 then (p_minutes % 480 / 60)::text || ' ชม.' end,
    case when coalesce(p_minutes, 0) % 60 > 0 then (p_minutes % 60)::text || ' นาที' end), ''), '0 วัน')
$$;
revoke all on function private.hrlv_duration_text(integer) from public, anon, authenticated;

-- สิทธิ์วันลาต่อปีของพนักงานคนหนึ่ง ต่อประเภทลา (หน่วยวัน)
--   days = null -> ไม่จำกัด · source: override (ปรับรายคน) | rule (ตามกฎ) | rule_not_yet (มีกฎแต่อายุงานยังไม่ถึง = 0) | none (ไม่มีกฎ = ไม่จำกัด) | no_profile
--   p_ref_date = วันที่ใช้คิดอายุงาน (ใบลา = วันแรกที่ลา)
create or replace function private.hrlv_entitlement(
  p_employee_id uuid,
  p_leave_type_id bigint,
  p_year integer,
  p_ref_date date,
  out days numeric,
  out source text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_emp public.employees%rowtype;
  v_prof public.hrlv_employee_profiles%rowtype;
  v_override numeric;
  v_has_rules boolean;
  v_months integer;
  v_days numeric;
begin
  select * into v_emp from public.employees e where e.id = p_employee_id;
  if v_emp.id is null then
    days := null;
    source := 'none';
    return;
  end if;
  -- ปรับรายคน: ค่าล่าสุด (id มากสุด) ของ (คน, ปี, ประเภท) ชนะกฎทั่วไป
  select o.days into v_override
  from public.hrlv_quota_overrides o
  where o.employee_id = p_employee_id and o.is_test = v_emp.is_test and o.year = p_year and o.leave_type_id = p_leave_type_id
  order by o.id desc
  limit 1;
  if found then
    days := v_override;
    source := 'override';
    return;
  end if;
  select * into v_prof from public.hrlv_employee_profiles p where p.employee_id = p_employee_id;
  if v_prof.employee_id is null then
    days := null;
    source := 'no_profile';
    return;
  end if;
  select exists (
    select 1 from public.hrlv_quota_rules r
    where r.is_test = v_emp.is_test and r.leave_type_id = p_leave_type_id
      and (r.employment_type is null or r.employment_type = v_prof.employment_type)
  ) into v_has_rules;
  if not v_has_rules then
    days := null;
    source := 'none';
    return;
  end if;
  v_months := private.hrlv_service_months(v_prof.start_date, p_ref_date);
  select r.days_per_year into v_days
  from public.hrlv_quota_rules r
  where r.is_test = v_emp.is_test and r.leave_type_id = p_leave_type_id
    and (r.employment_type is null or r.employment_type = v_prof.employment_type)
    and r.min_service_months <= v_months
  order by r.min_service_months desc, (r.employment_type is not null) desc, r.id desc
  limit 1;
  if found then
    days := v_days;
    source := 'rule';
  else
    days := 0;
    source := 'rule_not_yet';
  end if;
end;
$$;
revoke all on function private.hrlv_entitlement(uuid, bigint, integer, date) from public, anon, authenticated;

-- @@PART_B_HELPERS@@

-- 3. trigger: โหมดทดสอบ + เพิ่มได้อย่างเดียว + ลบไม่ได้ ----------------------------------------
do $$
declare
  v_table text;
begin
  -- ทุกตารางที่มี is_test: กำหนด is_test จากโหมดผู้ทำรายการ (ไม่รับจาก client) และตรวจโหมดตรงกันตอนแก้/ลบ
  foreach v_table in array array[
    'hrlv_settings', 'hrlv_leave_types', 'hrlv_employee_profiles', 'hrlv_quota_rules', 'hrlv_quota_overrides',
    'hrlv_admin_log', 'hrlv_doc_counters'
  ] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.sandbox_row_scope()',
                   v_table || '_sandbox_scope', v_table);
  end loop;
  foreach v_table in array array['hrlv_quota_overrides', 'hrlv_admin_log'] loop
    execute format('create trigger %I before update or delete on public.%I for each row execute function private.hrlv_append_only_guard()',
                   v_table || '_append_only', v_table);
    execute format('create trigger %I before truncate on public.%I for each statement execute function private.hrlv_append_only_guard()',
                   v_table || '_no_truncate', v_table);
  end loop;
  foreach v_table in array array['hrlv_settings', 'hrlv_leave_types', 'hrlv_employee_profiles'] loop
    execute format('create trigger %I before delete on public.%I for each row execute function private.hrlv_no_delete_guard()',
                   v_table || '_no_delete', v_table);
    execute format('create trigger %I before truncate on public.%I for each statement execute function private.hrlv_no_delete_guard()',
                   v_table || '_no_truncate', v_table);
  end loop;
end $$;

-- @@PART_B_TRIGGERS@@

-- 4. ปิดการเข้าถึงตรงทั้งหมด (deny-all) อ่าน/เขียนผ่าน RPC เท่านั้น --------------------------
do $$
declare
  v_table text;
  v_sequence text;
begin
  foreach v_table in array array[
    'hrlv_staff', 'hrlv_settings', 'hrlv_leave_types', 'hrlv_employee_profiles', 'hrlv_quota_rules', 'hrlv_quota_overrides',
    'hrlv_admin_log', 'hrlv_doc_counters'@@PART_B_TABLE_NAMES@@
  ] loop
    -- ถอน service_role ด้วย: ตารางใหม่ได้สิทธิ์ตาม default privileges ของ Supabase ซึ่งเลี่ยง RLS ได้ (RPC เป็น SECURITY DEFINER เจ้าของ postgres ไม่กระทบ)
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', v_table);
    for v_sequence in
      select format('%I.%I', n.nspname, s.relname)
      from pg_catalog.pg_class s
      join pg_catalog.pg_namespace n on n.oid = s.relnamespace
      join pg_catalog.pg_depend d on d.objid = s.oid and d.deptype in ('a', 'i')
      where s.relkind = 'S' and d.refobjid = ('public.' || v_table)::regclass
    loop
      execute format('revoke all on sequence %s from public, anon, authenticated, service_role', v_sequence);
    end loop;
    execute format('alter table public.%I enable row level security', v_table);
    execute format('create policy %I on public.%I for all to authenticated using (false) with check (false)',
                   v_table || '_no_direct_access', v_table);
    -- บัญชี lab-only (MNPLAB001/002) ต้องมองไม่เห็นตารางของโมดูลนี้
    execute format('select private.lab_only_guard_table(%L)', 'public.' || v_table);
  end loop;
end $$;

-- hrlv_staff ไม่รู้จักโหมดทดสอบ: ติดด่าน sandbox_guard (แก้ไม่ได้ระหว่างอยู่ในโหมดทดสอบ กันแตะสิทธิ์ HR จริงโดยไม่ตั้งใจ)
select private.sandbox_guard_table('public.hrlv_staff');

-- 5. บัญชีทดสอบ (persona) + ข้อมูลตั้งต้น --------------------------------------------------------
-- persona HR 2 คน (inactive + ไม่มี auth_user_id = ล็อกอินไม่ได้ ตาม CHECK employees_test_persona_inert) ใช้ลอง "HR คนอื่นอนุมัติแทน HR ที่ลา"
insert into public.employees (employee_no, first_name, last_name, email, job_title, department_id, role_id, is_active, is_test)
select v.employee_no, 'ทดสอบ', v.last_name, lower(v.employee_no) || '@sandbox.local', v.last_name || ' (ทดสอบ)',
       d.id, r.id, false, true
from (values
  ('SBX-HR-HR1', 'HR คนที่ 1', 'HR', 'staff'),
  ('SBX-HR-HR2', 'HR คนที่ 2', 'HR', 'staff')
) as v(employee_no, last_name, dept_code, role_code)
join public.departments d on d.code = v.dept_code
join public.roles r on r.code = v.role_code
on conflict (employee_no) do nothing;

do $$
begin
  if (select count(*) from public.employees where is_test and employee_no in ('SBX-HR-HR1', 'SBX-HR-HR2')) <> 2 then
    raise exception 'สร้างบัญชีทดสอบ SBX-HR-* ไม่ครบ (ต้องมีแผนก HR และบทบาท staff)';
  end if;
end $$;

-- ผู้มีสิทธิ์ HR: persona 2 คน (โหมดทดสอบ) + พนักงานจริงที่ใช้งานอยู่ของแผนก code HR ทุกคน (ฐานข้อมูล CI/local ที่ไม่มีใคร = ไม่เพิ่ม)
insert into public.hrlv_staff (employee_id, is_hr)
select e.id, true
from public.employees e
where e.deleted_at is null
  and (e.is_test and e.employee_no in ('SBX-HR-HR1', 'SBX-HR-HR2'))
on conflict (employee_id) do nothing;
insert into public.hrlv_staff (employee_id, is_hr)
select e.id, true
from public.employees e
join public.departments d on d.id = e.department_id
where d.code = 'HR' and e.is_active and e.deleted_at is null and not e.is_test
on conflict (employee_id) do nothing;

-- รหัสฟอร์ม HR-FM17 Rev.00 (HR แก้ได้) ทั้งของจริงและทดสอบ
insert into public.hrlv_settings (is_test, form_code, form_rev) values (false, 'HR-FM17', 'Rev.00'), (true, 'HR-FM17', 'Rev.00');

-- ประเภทลาเริ่มต้น (ลา+: ลากิจ/ลาป่วย/ลาคลอด/พักผ่อนประจำปี · ลา−: ลาไม่ได้รับค่าจ้าง) ทั้งของจริงและทดสอบ
insert into public.hrlv_leave_types (is_test, code, name_th, pay_group, sort_order, attach_hint_days, max_backdate_days)
select t.is_test, v.code, v.name_th, v.pay_group, v.sort_order, v.attach_hint_days, v.max_backdate_days
from (values (false), (true)) as t(is_test)
cross join (values
  ('personal', 'ลากิจ', 'plus', 10, null::integer, null::integer),
  ('sick', 'ลาป่วย', 'plus', 20, 3, 7),
  ('maternity', 'ลาคลอด', 'plus', 30, null, null),
  ('annual', 'พักผ่อนประจำปี', 'plus', 40, null, null),
  ('unpaid', 'ลาไม่ได้รับค่าจ้าง', 'minus', 90, null, null)
) as v(code, name_th, pay_group, sort_order, attach_hint_days, max_backdate_days);

-- กฎสิทธิ์ตัวอย่างตามหมายเหตุบนฟอร์ม: พักผ่อนประจำปี อายุงาน >= 12 เดือน = 6 วัน (ทั้งรายวัน/รายเดือน) · HR แก้/เพิ่มได้ในหน้าตั้งค่า
insert into public.hrlv_quota_rules (is_test, leave_type_id, employment_type, min_service_months, days_per_year)
select lt.is_test, lt.id, null, 12, 6
from public.hrlv_leave_types lt where lt.code = 'annual';

-- ข้อมูลพนักงานของ persona ทดสอบ (รายเดือน เข้างาน 01/01/2020) ให้ลองยื่นใบลาในโหมดทดสอบได้ทันที · HR ในโหมดทดสอบแก้เป็นรายวันได้
insert into public.hrlv_employee_profiles (employee_id, is_test, employment_type, start_date)
select e.id, true, 'monthly', date '2020-01-01'
from public.employees e
where e.is_test and e.deleted_at is null
on conflict (employee_id) do nothing;

-- 6. RPC ส่วน A: บทบาทของผู้ใช้ + HR + ตั้งค่า -----------------------------------------------------
-- ตัวช่วยบอกบทบาทของผู้ใช้ปัจจุบันในโมดูลนี้ (ให้หน้าเว็บตัดสินเมนู/ปุ่ม ไม่ใช่ตัวบังคับสิทธิ์ — ทุก RPC ตรวจสิทธิ์เองอีกชั้น)
create or replace function public.app_hrlv_my_role()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_prof public.hrlv_employee_profiles%rowtype;
  v_is_dept_manager boolean;
  v_is_gm boolean;
  v_is_fm boolean;
  v_is_hr boolean;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  select * into v_prof from public.hrlv_employee_profiles p where p.employee_id = v_actor.id;
  v_is_hr := private.hrlv_is_hr(v_actor.id);
  v_is_dept_manager := exists (select 1 from public.roles r where r.id = v_actor.role_id and r.code = 'department_manager');
  v_is_gm := v_actor.id in (select h from private.hrlv_role_holder_ids('general_manager', v_actor.is_test) h);
  v_is_fm := v_actor.id in (select h from private.hrlv_role_holder_ids('factory_manager', v_actor.is_test) h);
  return jsonb_build_object(
    'employee_id', v_actor.id,
    'employee_no', v_actor.employee_no,
    'full_name', v_actor.first_name || ' ' || v_actor.last_name,
    'is_test', v_actor.is_test,
    'department', (select jsonb_build_object('id', d.id, 'code', d.code, 'name_th', d.name_th)
                   from public.departments d where d.id = v_actor.department_id),
    'is_hr', v_is_hr,
    'is_system_admin', private.office_is_system_admin(v_actor.id),
    'is_dept_manager', v_is_dept_manager,
    'is_general_manager', v_is_gm,
    'is_factory_manager', v_is_fm,
    'can_approve', v_is_hr or v_is_dept_manager or v_is_gm or v_is_fm,
    'has_profile', v_prof.employee_id is not null,
    'profile', case when v_prof.employee_id is null then null
                    else jsonb_build_object('employment_type', v_prof.employment_type, 'start_date', v_prof.start_date) end
  );
end;
$$;

-- รายชื่อผู้มีสิทธิ์ HR (HR หรือผู้ดูแลระบบดูได้)
create or replace function public.app_hrlv_list_staff()
returns table (
  employee_id uuid,
  employee_no text,
  full_name text,
  department_name text,
  is_active boolean,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not (private.hrlv_is_hr(v_actor.id) or private.office_is_system_admin(v_actor.id)) then
    raise exception 'เฉพาะฝ่าย HR หรือผู้ดูแลระบบเท่านั้นที่ดูรายชื่อผู้มีสิทธิ์ HR ได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.name_th, e.is_active, s.updated_at
  from public.hrlv_staff s
  join public.employees e on e.id = s.employee_id
  join public.departments d on d.id = e.department_id
  where s.is_hr and e.is_test = v_actor.is_test
  order by e.employee_no;
end;
$$;

-- เพิ่ม/ถอดผู้มีสิทธิ์ HR (HR หรือผู้ดูแลระบบ · เฉพาะของจริง) บันทึก hrlv_admin_log ที่ลบไม่ได้
--   แก้สิทธิ์ของตัวเองไม่ได้ทุกกรณี (แยกหน้าที่ ISO: กันยกตัวเองเป็น HR / กันล็อกตัวเองออก) · ต้องเหลือ HR ที่ใช้งานอยู่ (ผูกบัญชีล็อกอินแล้ว) อย่างน้อย 1 คนเสมอ
create or replace function public.app_hrlv_set_staff(p_employee_no text, p_is_hr boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_target public.employees%rowtype;
  v_make boolean := coalesce(p_is_hr, false);
  v_exists boolean;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if v_actor.is_test then
    raise exception 'ตั้งสิทธิ์ HR ในโหมดทดสอบไม่ได้' using errcode = 'check_violation';
  end if;
  if not (private.hrlv_is_hr(v_actor.id) or private.office_is_system_admin(v_actor.id)) then
    raise exception 'เฉพาะฝ่าย HR หรือผู้ดูแลระบบเท่านั้นที่ตั้งสิทธิ์ HR ได้' using errcode = 'insufficient_privilege';
  end if;

  select * into v_target
  from public.employees e
  where e.employee_no = upper(btrim(coalesce(p_employee_no, ''))) and not e.is_test and e.deleted_at is null;
  if v_target.id is null then
    raise exception 'ไม่พบรหัสพนักงานนี้' using errcode = 'check_violation';
  end if;
  if v_target.id = v_actor.id then
    raise exception 'ไม่สามารถแก้สิทธิ์ HR ของตัวเองได้ กรุณาให้ผู้อื่นเป็นผู้ตั้งให้' using errcode = 'insufficient_privilege';
  end if;
  if v_make and not v_target.is_active then
    raise exception 'พนักงานคนนี้ถูกปิดการใช้งาน ตั้งสิทธิ์ HR ไม่ได้' using errcode = 'check_violation';
  end if;

  -- ล็อกทั้งตาราง (มีไม่กี่แถว) กันสองคนแก้พร้อมกันจนเหลือไม่ครบ
  lock table public.hrlv_staff in exclusive mode;
  select exists (select 1 from public.hrlv_staff s where s.employee_id = v_target.id and s.is_hr) into v_exists;
  if v_make = v_exists then
    return;
  end if;

  if v_make then
    insert into public.hrlv_staff (employee_id, is_hr, updated_by) values (v_target.id, true, v_actor.id)
    on conflict (employee_id) do update set is_hr = true, updated_by = v_actor.id, updated_at = now();
  else
    delete from public.hrlv_staff where employee_id = v_target.id;
    if not exists (select 1 from private.hrlv_hr_ids(false)) then
      raise exception 'ต้องเหลือผู้มีสิทธิ์ HR ที่ใช้งานอยู่อย่างน้อย 1 คน' using errcode = 'check_violation';
    end if;
  end if;

  insert into public.hrlv_admin_log (is_test, actor_id, action, target_employee_id, detail)
  values (false, v_actor.id, case when v_make then 'staff_added' else 'staff_removed' end, v_target.id,
          jsonb_build_object('employee_no', v_target.employee_no));
end;
$$;

-- รหัสฟอร์ม/Rev ที่พิมพ์บนใบ (ทุกคนอ่านได้ ใช้ตอนพิมพ์) และ HR แก้ได้
create or replace function public.app_hrlv_get_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_row public.hrlv_settings%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  select * into v_row from public.hrlv_settings s where s.is_test = v_actor.is_test;
  return jsonb_build_object('form_code', v_row.form_code, 'form_rev', v_row.form_rev, 'is_test', v_actor.is_test);
end;
$$;

create or replace function public.app_hrlv_save_settings(p_form_code text, p_form_rev text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_code text := private.hrlv_clean(p_form_code);
  v_rev text := private.hrlv_clean(p_form_rev);
  v_old public.hrlv_settings%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่แก้ค่าตั้งค่าของใบลาได้' using errcode = 'insufficient_privilege';
  end if;
  if v_code is null or v_rev is null then
    raise exception 'กรุณากรอกรหัสฟอร์มและ Rev' using errcode = 'check_violation';
  end if;
  if char_length(v_code) > 30 or char_length(v_rev) > 30 then
    raise exception 'รหัสฟอร์มและ Rev ต้องไม่เกิน 30 ตัวอักษร' using errcode = 'check_violation';
  end if;
  select * into v_old from public.hrlv_settings s where s.is_test = v_actor.is_test for update;
  if v_old.form_code = v_code and v_old.form_rev = v_rev then
    return jsonb_build_object('form_code', v_code, 'form_rev', v_rev);
  end if;
  update public.hrlv_settings set form_code = v_code, form_rev = v_rev, updated_by = v_actor.id, updated_at = now()
  where is_test = v_actor.is_test;
  insert into public.hrlv_admin_log (is_test, actor_id, action, detail)
  values (v_actor.is_test, v_actor.id, 'settings_changed',
          jsonb_build_object('old', jsonb_build_object('form_code', v_old.form_code, 'form_rev', v_old.form_rev),
                             'new', jsonb_build_object('form_code', v_code, 'form_rev', v_rev)));
  return jsonb_build_object('form_code', v_code, 'form_rev', v_rev);
end;
$$;

-- ประเภทลา: ทุกคนอ่านที่ใช้งานอยู่ (ใช้เลือกตอนยื่น) · HR อ่านทั้งหมดรวมที่ปิดแล้วได้ (p_include_inactive) พร้อมจำนวนใบที่ใช้ประเภทนั้น
create or replace function public.app_hrlv_list_leave_types(p_include_inactive boolean default false)
returns table (
  id bigint,
  code text,
  name_th text,
  pay_group text,
  is_active boolean,
  sort_order integer,
  attach_hint_days integer,
  max_backdate_days integer,
  request_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_is_hr boolean;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  v_is_hr := private.hrlv_is_hr(v_actor.id);
  return query
  select lt.id, lt.code, lt.name_th, lt.pay_group, lt.is_active, lt.sort_order, lt.attach_hint_days, lt.max_backdate_days,
         case when v_is_hr then (select count(*) from public.hrlv_requests r where r.leave_type_id = lt.id and r.is_test = lt.is_test) else 0::bigint end
  from public.hrlv_leave_types lt
  where lt.is_test = v_actor.is_test
    and (lt.is_active or (v_is_hr and coalesce(p_include_inactive, false)))
  order by lt.sort_order, lt.id;
end;
$$;

-- เพิ่ม (p_id null) / แก้ประเภทลา · ลบไม่ได้ (ปิดใช้งานแทน) · บันทึก hrlv_admin_log ก่อน→หลังทุกครั้ง
-- การเปลี่ยนกลุ่ม ลา+/ลา− ไม่กระทบใบเดิม (ใบเก็บกลุ่มของตัวเองตอนยื่น)
create or replace function public.app_hrlv_save_leave_type(
  p_id bigint,
  p_name_th text,
  p_pay_group text,
  p_is_active boolean,
  p_sort_order integer,
  p_attach_hint_days integer,
  p_max_backdate_days integer
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_name text := private.hrlv_clean(p_name_th);
  v_active boolean := coalesce(p_is_active, true);
  v_sort integer := coalesce(p_sort_order, 100);
  v_old public.hrlv_leave_types%rowtype;
  v_id bigint;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่เพิ่มหรือแก้ประเภทลาได้' using errcode = 'insufficient_privilege';
  end if;
  if v_name is null then
    raise exception 'กรุณากรอกชื่อประเภทลา' using errcode = 'check_violation';
  end if;
  if char_length(v_name) > 80 then
    raise exception 'ชื่อประเภทลาต้องไม่เกิน 80 ตัวอักษร' using errcode = 'check_violation';
  end if;
  if p_pay_group is null or p_pay_group not in ('plus', 'minus') then
    raise exception 'กรุณาเลือกกลุ่มประเภทลา (ลา+ ไม่หักเงิน / ลา− หักเงิน)' using errcode = 'check_violation';
  end if;
  if v_sort < 0 or v_sort > 9999 then
    raise exception 'ลำดับแสดงต้องอยู่ระหว่าง 0 ถึง 9999' using errcode = 'check_violation';
  end if;
  if p_attach_hint_days is not null and (p_attach_hint_days < 1 or p_attach_hint_days > 366) then
    raise exception 'จำนวนวันที่เตือนให้แนบเอกสารต้องอยู่ระหว่าง 1 ถึง 366 (เว้นว่าง = ไม่เตือน)' using errcode = 'check_violation';
  end if;
  if p_max_backdate_days is not null and (p_max_backdate_days < 0 or p_max_backdate_days > 366) then
    raise exception 'จำนวนวันที่ยื่นย้อนหลังได้ต้องอยู่ระหว่าง 0 ถึง 366 (เว้นว่าง = ไม่จำกัด)' using errcode = 'check_violation';
  end if;

  begin
    if p_id is null then
      -- ขอ id ล่วงหน้าเพื่อสร้างรหัส (code) ที่ไม่ซ้ำโดยไม่ต้องให้ผู้ใช้ตั้ง
      v_id := nextval(pg_get_serial_sequence('public.hrlv_leave_types', 'id'));
      insert into public.hrlv_leave_types (id, is_test, code, name_th, pay_group, is_active, sort_order, attach_hint_days, max_backdate_days)
      values (v_id, v_actor.is_test, 'lt' || v_id::text, v_name, p_pay_group, v_active, v_sort, p_attach_hint_days, p_max_backdate_days);
      insert into public.hrlv_admin_log (is_test, actor_id, action, detail)
      values (v_actor.is_test, v_actor.id, 'leave_type_added',
              jsonb_build_object('id', v_id, 'name_th', v_name, 'pay_group', p_pay_group, 'is_active', v_active, 'sort_order', v_sort,
                                 'attach_hint_days', p_attach_hint_days, 'max_backdate_days', p_max_backdate_days));
    else
      select * into v_old from public.hrlv_leave_types lt where lt.id = p_id and lt.is_test = v_actor.is_test for update;
      if v_old.id is null then
        raise exception 'ไม่พบประเภทลานี้' using errcode = 'check_violation';
      end if;
      v_id := v_old.id;
      if (v_old.name_th, v_old.pay_group, v_old.is_active, v_old.sort_order, v_old.attach_hint_days, v_old.max_backdate_days)
         is not distinct from (v_name, p_pay_group, v_active, v_sort, p_attach_hint_days, p_max_backdate_days) then
        return v_id;
      end if;
      update public.hrlv_leave_types
      set name_th = v_name, pay_group = p_pay_group, is_active = v_active, sort_order = v_sort,
          attach_hint_days = p_attach_hint_days, max_backdate_days = p_max_backdate_days, updated_at = now()
      where id = v_old.id;
      insert into public.hrlv_admin_log (is_test, actor_id, action, detail)
      values (v_actor.is_test, v_actor.id, 'leave_type_changed',
              jsonb_build_object('id', v_old.id,
                'old', jsonb_build_object('name_th', v_old.name_th, 'pay_group', v_old.pay_group, 'is_active', v_old.is_active, 'sort_order', v_old.sort_order,
                                          'attach_hint_days', v_old.attach_hint_days, 'max_backdate_days', v_old.max_backdate_days),
                'new', jsonb_build_object('name_th', v_name, 'pay_group', p_pay_group, 'is_active', v_active, 'sort_order', v_sort,
                                          'attach_hint_days', p_attach_hint_days, 'max_backdate_days', p_max_backdate_days)));
    end if;
  exception when unique_violation then
    raise exception 'มีประเภทลาชื่อนี้อยู่แล้ว' using errcode = 'check_violation';
  end;
  return v_id;
end;
$$;

-- กฎสิทธิ์วันลาต่อปี (HR) ----------------------------------------------------------------------
create or replace function public.app_hrlv_list_quota_rules()
returns table (
  id bigint,
  leave_type_id bigint,
  leave_type_name text,
  pay_group text,
  employment_type text,
  min_service_months integer,
  days_per_year numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูกฎสิทธิ์วันลาได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select r.id, r.leave_type_id, lt.name_th, lt.pay_group, r.employment_type, r.min_service_months, r.days_per_year
  from public.hrlv_quota_rules r
  join public.hrlv_leave_types lt on lt.id = r.leave_type_id and lt.is_test = r.is_test
  where r.is_test = v_actor.is_test
  order by lt.sort_order, lt.id, r.employment_type nulls first, r.min_service_months;
end;
$$;

-- เพิ่ม (p_id null) / แก้กฎสิทธิ์ · ใช้กับประเภทลา+ เท่านั้น (ลา− ไม่จำกัด) · บันทึก hrlv_admin_log
create or replace function public.app_hrlv_save_quota_rule(
  p_id bigint,
  p_leave_type_id bigint,
  p_employment_type text,
  p_min_service_months integer,
  p_days_per_year numeric
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_type public.hrlv_leave_types%rowtype;
  v_months integer := coalesce(p_min_service_months, 0);
  v_old public.hrlv_quota_rules%rowtype;
  v_id bigint;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ตั้งกฎสิทธิ์วันลาได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_type from public.hrlv_leave_types lt where lt.id = p_leave_type_id and lt.is_test = v_actor.is_test;
  if v_type.id is null then
    raise exception 'ไม่พบประเภทลานี้' using errcode = 'check_violation';
  end if;
  if v_type.pay_group <> 'plus' then
    raise exception 'กำหนดสิทธิ์วันลาได้เฉพาะประเภทลา+ (ไม่หักเงิน) ประเภทลา− ไม่จำกัดวัน' using errcode = 'check_violation';
  end if;
  if p_employment_type is not null and p_employment_type not in ('daily', 'monthly') then
    raise exception 'ประเภทพนักงานต้องเป็นรายวัน รายเดือน หรือเว้นว่าง (ทั้งสองแบบ)' using errcode = 'check_violation';
  end if;
  if v_months < 0 or v_months > 1200 then
    raise exception 'อายุงานขั้นต่ำต้องอยู่ระหว่าง 0 ถึง 1,200 เดือน' using errcode = 'check_violation';
  end if;
  if p_days_per_year is null or p_days_per_year < 0 or p_days_per_year > 366 then
    raise exception 'จำนวนวันต่อปีต้องอยู่ระหว่าง 0 ถึง 366' using errcode = 'check_violation';
  end if;

  begin
    if p_id is null then
      insert into public.hrlv_quota_rules (is_test, leave_type_id, employment_type, min_service_months, days_per_year, created_by)
      values (v_actor.is_test, v_type.id, p_employment_type, v_months, p_days_per_year, v_actor.id)
      returning hrlv_quota_rules.id into v_id;
      insert into public.hrlv_admin_log (is_test, actor_id, action, detail)
      values (v_actor.is_test, v_actor.id, 'quota_rule_added',
              jsonb_build_object('id', v_id, 'leave_type_id', v_type.id, 'leave_type_name', v_type.name_th, 'employment_type', p_employment_type,
                                 'min_service_months', v_months, 'days_per_year', p_days_per_year));
    else
      select * into v_old from public.hrlv_quota_rules r where r.id = p_id and r.is_test = v_actor.is_test for update;
      if v_old.id is null then
        raise exception 'ไม่พบกฎสิทธิ์นี้' using errcode = 'check_violation';
      end if;
      v_id := v_old.id;
      if (v_old.leave_type_id, v_old.employment_type, v_old.min_service_months, v_old.days_per_year)
         is not distinct from (v_type.id, p_employment_type, v_months, p_days_per_year) then
        return v_id;
      end if;
      update public.hrlv_quota_rules
      set leave_type_id = v_type.id, employment_type = p_employment_type, min_service_months = v_months, days_per_year = p_days_per_year
      where id = v_old.id;
      insert into public.hrlv_admin_log (is_test, actor_id, action, detail)
      values (v_actor.is_test, v_actor.id, 'quota_rule_changed',
              jsonb_build_object('id', v_old.id,
                'old', jsonb_build_object('leave_type_id', v_old.leave_type_id, 'employment_type', v_old.employment_type,
                                          'min_service_months', v_old.min_service_months, 'days_per_year', v_old.days_per_year),
                'new', jsonb_build_object('leave_type_id', v_type.id, 'employment_type', p_employment_type,
                                          'min_service_months', v_months, 'days_per_year', p_days_per_year)));
    end if;
  exception when unique_violation then
    raise exception 'มีกฎสิทธิ์ที่เงื่อนไขเดียวกัน (ประเภทลา ประเภทพนักงาน อายุงานขั้นต่ำ) อยู่แล้ว' using errcode = 'check_violation';
  end;
  return v_id;
end;
$$;

-- ลบกฎสิทธิ์ (ตั้งค่าเท่านั้น ไม่ใช่บันทึก ISO · ประวัติการลบอยู่ใน hrlv_admin_log) ใบที่ยื่นแล้วไม่ถูกคำนวณย้อนหลัง
create or replace function public.app_hrlv_delete_quota_rule(p_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_old public.hrlv_quota_rules%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ลบกฎสิทธิ์วันลาได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_old from public.hrlv_quota_rules r where r.id = p_id and r.is_test = v_actor.is_test for update;
  if v_old.id is null then
    raise exception 'ไม่พบกฎสิทธิ์นี้' using errcode = 'check_violation';
  end if;
  delete from public.hrlv_quota_rules where id = v_old.id;
  insert into public.hrlv_admin_log (is_test, actor_id, action, detail)
  values (v_actor.is_test, v_actor.id, 'quota_rule_removed',
          jsonb_build_object('id', v_old.id, 'leave_type_id', v_old.leave_type_id, 'employment_type', v_old.employment_type,
                             'min_service_months', v_old.min_service_months, 'days_per_year', v_old.days_per_year));
end;
$$;

-- ข้อมูลพนักงานสำหรับใบลา (รายวัน/รายเดือน + วันเข้างาน) — HR ตั้ง ---------------------------------
-- รายชื่อพนักงานในโหมดเดียวกับผู้เรียก พร้อมข้อมูลที่ตั้งไว้ (has_profile = false คือยังยื่นใบลาไม่ได้) · p_only_missing = เฉพาะที่ยังไม่ตั้ง
create or replace function public.app_hrlv_list_profiles(p_only_missing boolean default false)
returns table (
  employee_id uuid,
  employee_no text,
  full_name text,
  department_code text,
  department_name text,
  is_active boolean,
  employment_type text,
  start_date date,
  has_profile boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูข้อมูลพนักงานสำหรับใบลาได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select e.id, e.employee_no, e.first_name || ' ' || e.last_name, d.code, d.name_th, e.is_active,
         p.employment_type, p.start_date, p.employee_id is not null
  from public.employees e
  join public.departments d on d.id = e.department_id
  left join public.hrlv_employee_profiles p on p.employee_id = e.id
  where e.is_test = v_actor.is_test and e.deleted_at is null and (e.is_test or e.is_active)
    and (not coalesce(p_only_missing, false) or p.employee_id is null)
  order by d.code, e.employee_no;
end;
$$;

-- ตั้ง/แก้ข้อมูลพนักงานสำหรับใบลา · แก้ของเดิมต้องมีเหตุผล · บันทึก hrlv_admin_log ก่อน→หลัง
create or replace function public.app_hrlv_set_profile(p_employee_id uuid, p_employment_type text, p_start_date date, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_target public.employees%rowtype;
  v_old public.hrlv_employee_profiles%rowtype;
  v_reason text := private.hrlv_clean(p_reason);
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ตั้งข้อมูลพนักงานสำหรับใบลาได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_target from public.employees e
  where e.id = p_employee_id and e.is_test = v_actor.is_test and e.deleted_at is null;
  if v_target.id is null then
    raise exception 'ไม่พบพนักงานคนนี้' using errcode = 'check_violation';
  end if;
  if p_employment_type is null or p_employment_type not in ('daily', 'monthly') then
    raise exception 'กรุณาเลือกประเภทพนักงาน (รายวัน / รายเดือน)' using errcode = 'check_violation';
  end if;
  if p_start_date is null or p_start_date < date '1990-01-01' or p_start_date > date '2100-01-01' then
    raise exception 'กรุณาระบุวันเข้างานให้ถูกต้อง' using errcode = 'check_violation';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'เหตุผลต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;

  select * into v_old from public.hrlv_employee_profiles p where p.employee_id = v_target.id for update;
  if v_old.employee_id is not null then
    if v_old.employment_type = p_employment_type and v_old.start_date = p_start_date then
      return;
    end if;
    if v_reason is null then
      raise exception 'กรุณาระบุเหตุผลที่แก้ข้อมูลพนักงาน' using errcode = 'check_violation';
    end if;
    update public.hrlv_employee_profiles
    set employment_type = p_employment_type, start_date = p_start_date, updated_by = v_actor.id, updated_at = now()
    where employee_id = v_target.id;
  else
    insert into public.hrlv_employee_profiles (employee_id, is_test, employment_type, start_date, updated_by)
    values (v_target.id, v_actor.is_test, p_employment_type, p_start_date, v_actor.id);
  end if;
  insert into public.hrlv_admin_log (is_test, actor_id, action, target_employee_id, reason, detail)
  values (v_actor.is_test, v_actor.id, 'profile_set', v_target.id, v_reason,
          jsonb_build_object('employee_no', v_target.employee_no,
            'old', case when v_old.employee_id is null then null
                        else jsonb_build_object('employment_type', v_old.employment_type, 'start_date', v_old.start_date) end,
            'new', jsonb_build_object('employment_type', p_employment_type, 'start_date', p_start_date)));
end;
$$;

-- ปรับสิทธิ์รายคนรายปี (เหตุผลบังคับ · เพิ่มได้อย่างเดียว ค่าล่าสุดชนะ) ---------------------------------
create or replace function public.app_hrlv_set_quota_override(
  p_employee_id uuid,
  p_year integer,
  p_leave_type_id bigint,
  p_days numeric,
  p_reason text
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_target public.employees%rowtype;
  v_type public.hrlv_leave_types%rowtype;
  v_reason text := private.hrlv_clean(p_reason);
  v_id bigint;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ปรับสิทธิ์วันลารายคนได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_target from public.employees e
  where e.id = p_employee_id and e.is_test = v_actor.is_test and e.deleted_at is null;
  if v_target.id is null then
    raise exception 'ไม่พบพนักงานคนนี้' using errcode = 'check_violation';
  end if;
  select * into v_type from public.hrlv_leave_types lt where lt.id = p_leave_type_id and lt.is_test = v_actor.is_test;
  if v_type.id is null then
    raise exception 'ไม่พบประเภทลานี้' using errcode = 'check_violation';
  end if;
  if v_type.pay_group <> 'plus' then
    raise exception 'ปรับสิทธิ์วันลาได้เฉพาะประเภทลา+ (ไม่หักเงิน)' using errcode = 'check_violation';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2999 then
    raise exception 'กรุณาระบุปีให้ถูกต้อง (ค.ศ.)' using errcode = 'check_violation';
  end if;
  if p_days is null or p_days < 0 or p_days > 366 then
    raise exception 'จำนวนวันต้องอยู่ระหว่าง 0 ถึง 366' using errcode = 'check_violation';
  end if;
  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลที่ปรับสิทธิ์' using errcode = 'check_violation';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'เหตุผลต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;

  insert into public.hrlv_quota_overrides (is_test, employee_id, year, leave_type_id, days, reason, created_by)
  values (v_actor.is_test, v_target.id, p_year, v_type.id, p_days, v_reason, v_actor.id)
  returning hrlv_quota_overrides.id into v_id;
  insert into public.hrlv_admin_log (is_test, actor_id, action, target_employee_id, reason, detail)
  values (v_actor.is_test, v_actor.id, 'override_set', v_target.id, v_reason,
          jsonb_build_object('employee_no', v_target.employee_no, 'year', p_year, 'leave_type_id', v_type.id,
                             'leave_type_name', v_type.name_th, 'days', p_days));
  return v_id;
end;
$$;

-- ประวัติการปรับสิทธิ์รายคน (ใหม่สุดก่อน) · is_current = ค่าที่ใช้อยู่ตอนนี้ของ (ปี, ประเภทลา) นั้น
create or replace function public.app_hrlv_list_quota_overrides(p_employee_id uuid, p_year integer default null)
returns table (
  id bigint,
  year integer,
  leave_type_id bigint,
  leave_type_name text,
  days numeric,
  reason text,
  created_by_name text,
  created_at timestamptz,
  is_current boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูประวัติการปรับสิทธิ์ได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select o.id, o.year, o.leave_type_id, lt.name_th, o.days, o.reason, c.first_name || ' ' || c.last_name, o.created_at,
         o.id = (select max(x.id) from public.hrlv_quota_overrides x
                 where x.employee_id = o.employee_id and x.year = o.year and x.leave_type_id = o.leave_type_id and x.is_test = o.is_test)
  from public.hrlv_quota_overrides o
  join public.hrlv_leave_types lt on lt.id = o.leave_type_id and lt.is_test = o.is_test
  join public.employees c on c.id = o.created_by
  where o.employee_id = p_employee_id and o.is_test = v_actor.is_test
    and (p_year is null or o.year = p_year)
  order by o.id desc;
end;
$$;

-- @@PART_B_RPC@@
