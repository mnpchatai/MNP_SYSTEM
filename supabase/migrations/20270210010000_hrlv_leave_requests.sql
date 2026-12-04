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
--   1) ขั้นแผนก   = พนักงานแผนกเดียวกับผู้ลาที่ทำหน้าที่ department_manager (coalesce(acting_role_id, role_id)) "เท่านั้น" (ผู้ช่วยผู้จัดการไม่ได้ ต่างจาก itwo) ใครกดก่อนนับ
--                   ผู้อนุมัติ = ผู้ถือบทบาทนี้ "ลบผู้ลา" · ไม่เหลือใครเลย (ผู้ลาเป็นผู้จัดการคนเดียวของแผนก/แผนกไม่มีผู้จัดการ) -> ข้ามขั้น (บันทึก event dept_skipped พร้อมเหตุผล)
--                   (admin ที่ตั้ง acting เป็นผู้จัดการให้ตัวเองจึงข้ามสายของใบตัวเองไม่ได้ ถ้ายังมีผู้ถือบทบาทคนอื่น)
--   2) ขั้น HR    = แถวใน hrlv_staff · ผู้ลาเป็น HR เอง -> ต้องเป็น HR คนอื่น ถ้าไม่มี HR คนอื่นเลย -> ข้ามขั้น (hr_skipped)
--   3) ขั้นสุดท้าย = รายเดือน: ผู้จัดการทั่วไป (coalesce(acting_role_id, role_id) = general_manager ตามแบบ #492 admin ตั้งคนทำแทนได้ในหน้า Admin)
--                   รายวัน: factory_manager "เท่านั้น" (ผู้ช่วยผู้จัดการโรงงานไม่ได้) · ไม่เหลือ (ผู้ลาเป็นผู้จัดการโรงงานเอง/ไม่มีผู้ถือบทบาท) -> ผู้จัดการทั่วไปอนุมัติแทน
--                   ทุกขั้น "ลบผู้ลา" · ข้ามขั้นสุดท้ายจบที่ HR (final_skipped) "เฉพาะ" เมื่อผู้ลาเองเป็นผู้จัดการทั่วไปคนเดียว · บทบาทว่างด้วยเหตุอื่น = ห้ามอนุมัติอัตโนมัติ
--                   ใบค้าง pending_final + แจ้ง HR ("ค้างขั้นสุดท้าย ไม่มีผู้อนุมัติ") จนมีผู้ถือบทบาทกลับมา (คำนวณใหม่ทุกครั้ง) หรือ HR ยกเลิก · ยื่นไม่ได้เฉพาะเมื่อไม่มี HR
--   - ผู้ลาอนุมัติ/ไม่อนุมัติใบของตัวเองไม่ได้ทุกกรณี · ไม่อนุมัติขั้นใด = rejected จบ (เหตุผลบังคับ) · ผู้ลายกเลิกได้ก่อนอนุมัติครบ (เหตุผลบังคับ)
--   - HR ยกเลิกใบของคนอื่นได้ทั้งที่อนุมัติครบแล้วและที่ยังรออนุมัติทุกขั้น (เหตุผลบังคับ แจ้งผู้ลา · ทางออกเมื่อใบค้างเพราะผู้อนุมัติหายระหว่างทาง) · HR ยกเลิกใบของตัวเองที่อนุมัติครบแล้วไม่ได้
--   - HR เปลี่ยนประเภทลา (app_hrlv_reclassify · ที่ขั้น HR หรือหลังอนุมัติครบ · ลา+ <-> ลา− · เหตุผลบังคับ · เช็กสิทธิ์วันลาเมื่อเปลี่ยนเป็นลา+ · บันทึก event hr_reclassified · ไม่เดินขั้น · แจ้งผู้ลา)
--   - หลักฐานตามหลัง: ผู้ลาแนบไฟล์ได้ขณะรออนุมัติและหลังอนุมัติครบจนถึงวันลาสุดท้าย + 30 วัน (HR แนบได้เสมอ ยกเว้น rejected/cancelled) · ทุกการแนบลง event attachment_added + แจ้ง HR (ไม่แจ้งเมื่อ HR แนบเอง)
--     HR "ขอหลักฐาน" (app_hrlv_request_evidence · event evidence_requested · แจ้งผู้ลา · ไม่หยุดสายอนุมัติ) · สถานะ none/requested/received/overdue คำนวณจาก events (private.hrlv_evidence) · รายการของ HR app_hrlv_list_evidence
--   - ขั้น HR: HR ที่เป็นผู้บันทึกแทน หรือเพิ่งอนุมัติขั้นแผนกของใบเดียวกัน กดขั้น HR ไม่ได้ถ้ายังมี HR คนอื่นที่ใช้ได้ (ถ้าไม่มีคนอื่นเลยยอมให้กด กันใบค้าง) = private.hrlv_hr_step_ids
--   - ผู้อนุมัติขั้นแผนกนับผู้ทำหน้าที่แทน (acting) department_manager = private.hrlv_is_dept_approver (จุดเดียว) · ผู้อนุมัติขั้นสุดท้าย (GM/FM รวม acting) "เห็นใบ" เฉพาะ pending_final หรือใบที่ตนเคยทำรายการ = private.hrlv_can_view
--   - "ขั้นถัดไป" ตัดสินตอนมาถึงขั้น (ไม่ใช่ตอนยื่น) จาก events (แหล่งความจริง) ผ่าน private.hrlv_step_state ฟังก์ชันเดียวที่ทั้ง RPC และ trigger แจ้งเตือนใช้
--
-- ข้อมูลที่ DB คำนวณเอง (ไม่เชื่อหน้าเว็บ): total_minutes = วันทำงาน (office_work_hours.working_isodow หัก company_holidays) x 480 นาที · ครึ่งวัน 240 · รายชั่วโมงหักพักเที่ยง
--   สิทธิ์ลา+ ต่อปีปฏิทิน (ปีของวันที่ลา): ใบที่ยังไม่ถูกปฏิเสธ/ยกเลิก (รวมที่ยังรออนุมัติ) + ใบนี้ ต้องไม่เกินสิทธิ์ · ลา− ไม่จำกัด
--   "ไม่มีกฎ = ไม่จำกัด" ตัดสินต่อประเภทลา: ประเภทที่ไม่มีกฎสักแถว = ไม่จำกัด · มีกฎอย่างน้อย 1 แถวแต่ไม่มีแถวที่ตรงกับคนนี้ (ประเภทพนักงาน/อายุงาน) = 0 วัน
--   หลักฐานแนบ (ใบรับรองแพทย์ ฯลฯ) ไม่บังคับ: มีแค่ข้อความเตือนตาม attach_hint_days
--   ไม่รับใบข้ามปีปฏิทิน · ไม่รับช่วงที่ไม่มีวันทำงาน · ไม่รับใบที่ซ้อนทับใบเดิมของคนเดียวกันที่ยังไม่ถูกปฏิเสธ/ยกเลิก
--
-- ISO: hrlv_events / hrlv_admin_log / hrlv_quota_overrides / hrlv_attachments เพิ่มได้อย่างเดียว (trigger กัน UPDATE/DELETE/TRUNCATE ยกเว้นล้างแถวทดสอบ)
--   hrlv_requests ลบไม่ได้ เปลี่ยนได้แค่ status ตามตารางการเปลี่ยนสถานะ · ทุกตารางเปิด RLS ไม่มี grant ตรงให้ใครรวม service_role (เขียน/อ่านผ่าน RPC เท่านั้น)
--
-- ของกลางที่ใช้ (ไม่คัดลอก): private.office_notify / office_notify_role (แจ้งเตือน) · office_clip / office_format_date · office_working_seconds / office_working_minutes + office_work_hours + company_holidays
--   (เวลาทำงาน) · employee_working_role_code (บทบาทที่ทำงาน = acting ก่อน ใช้หาผู้ทำหน้าที่ผู้จัดการทั่วไป/โรงงาน) · office_is_system_admin · sandbox_* / lab_only_* · itwo_allowed_mime_types /
--   itwo_ext_matches_mime / itwo_file_path_order_id (ชนิดไฟล์/path แนบไฟล์ ชุดเดียวกับใบสั่งงาน IT — ถ้า itwo เปลี่ยนต้องดูว่ากระทบ hrlv)
--   ไม่แก้ตาราง employees / departments / roles ของเพื่อน (เพิ่มแถว persona ทดสอบ 2 แถวใน employees แบบ migration โหมดทดสอบรุ่นก่อน ๆ เท่านั้น)
-- ตัวช่วยกลางใหม่ที่ migration นี้เพิ่ม (ไม่ผูกชื่อโมดูล ให้โมดูลสำนักงานอื่นใช้ต่อได้ · มีคอมเมนต์วิธีใช้เหนือนิยาม): private.office_work_cfg() / private.office_is_working_day(date)
--
-- วัตถุใหม่นอกเหนือจากตาราง/ฟังก์ชัน: ชนิดข้อมูล public.hrlv_request_row (แถวรายการใบลา ใช้ร่วมกันทุก RPC รายการ) · บัคเก็ต hrlv-files / hrlv-test-files + policy 5 ตัวบน storage.objects · persona SBX-HR-HR1 / SBX-HR-HR2
--
-- ข้อตัดสินใจนอกสเปก (ดู docs/hrlv-contract.md ข้อ "ข้อตัดสินใจ"): ประเภทลาไม่มีกฎสิทธิ์เลย = ไม่จำกัด แต่มีกฎแล้วอายุงานยังไม่ถึง = 0 วัน · เพดานยื่นย้อนหลังต่อประเภทลา (ลาป่วย 7 วัน HR บันทึกแทนไม่ติดเพดาน) ·
--   event final_skipped (ผู้จัดการทั่วไปลาเอง) · HR ยกเลิกใบของคนอื่นที่ยังรออนุมัติได้ทุกขั้น · HR เปลี่ยนประเภทลา · ล้างข้อมูลทดสอบไม่ลบค่าตั้งค่าฝั่งทดสอบ
--
-- ฟังก์ชันของโมดูลอื่นที่ "replace": private.sandbox_unguarded_tables() อย่างเดียว (แทรกชื่อตาราง hrlv_* ต่อท้ายนิยามที่ใช้อยู่ ไม่ตัดชื่อเดิม · ต้นทางล่าสุด 20270206010000)
--   (ไม่ replace ฟังก์ชันแจ้งเตือน/สิทธิ์ของ itwo/itrp/itar เลย)
--
-- ลำดับ deploy: ตารางและ RPC ใหม่ล้วน ยังไม่มีหน้าเว็บเรียก apply ก่อนหรือหลัง merge ได้
--   ก่อน apply ที่ production: เช็กว่าไม่มี migration ใหม่กว่า 20270207010000 / ชื่อชน และ private.sandbox_unguarded_tables() ยังมี 'itar_attachments'] ท้ายรายการครั้งเดียว
--   หลัง apply ตรวจ: 11 ตาราง hrlv_* RLS เปิด ไม่มี grant ตรง · RPC app_hrlv_* secdef + search_path='' + anon เรียกไม่ได้ · trigger hrlv_events 4 ตัวเปิด (sandbox scope / append-only / no-truncate / notify) ·
--   hrlv_staff = พนักงานแผนก HR ที่ใช้งานอยู่ · sandbox_unguarded_tables มีชื่อใหม่ครบ · bucket hrlv-files / hrlv-test-files private 20 MB
--
-- id ของ hrlv_events / hrlv_admin_log เป็น identity ตัวเดียวร่วมทั้งของจริงและทดสอบ: หลังล้างข้อมูลทดสอบ id ของของจริงจะเว้นช่อง (ไม่ใช่การลบประวัติจริง)
--   ผู้ตรวจ ISO ให้ใช้ created_at + เลขที่เอกสารอ้างอิงลำดับ
--
-- ย้อน (ตารางใหม่ ยังไม่มีข้อมูลจริง): drop function app_hrlv_* / app_sandbox_purge_hrlv / private.hrlv_* / private.office_work_cfg / private.office_is_working_day (ถ้าไม่มีโมดูลอื่นเรียกใช้) ; drop trigger hrlv_events_notify ; drop policy hrlv_* บน storage.objects ·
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
     or to_regprocedure('private.office_working_seconds(timestamptz, timestamptz)') is null
     or to_regprocedure('private.office_working_minutes(timestamptz, timestamptz)') is null then
    raise exception 'ไม่พบตัวช่วยกลางของระบบสำนักงาน (office_notify/office_notify_role/office_clip/office_format_date/office_is_system_admin/employee_working_role_code/office_working_seconds/office_working_minutes) ต้อง apply migration ของ itwo/#492 และเวลาทำงานก่อน';
  end if;
  -- ตัวช่วยกลางใหม่ที่ migration นี้สร้าง (office_work_cfg / office_is_working_day): ถ้ามีคนสร้างชื่อนี้ไว้ก่อนแล้วห้ามทับ (ความหมายอาจต่างกัน)
  if to_regprocedure('private.office_work_cfg()') is not null or to_regprocedure('private.office_is_working_day(date)') is not null then
    raise exception 'มี private.office_work_cfg() หรือ private.office_is_working_day(date) อยู่แล้ว (ชื่อชนกับตัวช่วยกลางที่ migration นี้จะสร้าง) ต้องตรวจก่อนว่าความหมายตรงกันหรือไม่';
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
--   ตัดสินต่อ "ประเภทลา": ไม่มีกฎสักแถวเลยทั้งประเภท (ไม่ว่าประเภทพนักงานใด) = ไม่จำกัด · มีกฎอย่างน้อย 1 แถวแล้วไม่มีแถวที่ตรงกับคนนี้ = 0 วัน
--   (ตรงประเภทพนักงานแต่อายุงานยังไม่ถึง = rule_not_yet · ไม่มีกฎของประเภทพนักงานนี้เลย = rule_not_applicable)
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

-- 1b. ตารางส่วน B: ใบลา + ประวัติ + ไฟล์แนบ -------------------------------------------------------
create table public.hrlv_requests (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  doc_no text not null unique,
  doc_year integer not null,
  doc_seq integer not null check (doc_seq >= 1),
  employee_id uuid not null references public.employees(id),
  -- snapshot ณ วันที่ยื่น (แผนก/ประเภทพนักงาน/กลุ่มลา เปลี่ยนทีหลังไม่กระทบใบเดิม)
  department_id uuid not null references public.departments(id),
  employment_type text not null check (employment_type in ('daily', 'monthly')),
  leave_type_id bigint not null,
  pay_group text not null check (pay_group in ('plus', 'minus')),
  unit text not null check (unit in ('full_day', 'half_day', 'hours')),
  start_date date not null,
  end_date date not null,
  half text check (half is null or half in ('am', 'pm')),
  start_time time,
  end_time time,
  -- DB คำนวณเอง (1 วัน = 480 นาที) ไม่เชื่อหน้าเว็บ
  total_minutes integer not null check (total_minutes > 0 and total_minutes <= 480 * 366),
  reason text not null check (btrim(reason) <> '' and char_length(reason) <= 500),
  -- HR บันทึกแทนพนักงาน: ผู้บันทึก + เหตุผลบังคับ
  filed_by uuid references public.employees(id),
  filed_reason text check (filed_reason is null or (btrim(filed_reason) <> '' and char_length(filed_reason) <= 500)),
  status text not null default 'pending_dept'
    check (status in ('pending_dept', 'pending_hr', 'pending_final', 'approved', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  constraint hrlv_requests_unit_shape check (
    (unit = 'full_day' and half is null and start_time is null and end_time is null)
    or (unit = 'half_day' and start_date = end_date and half is not null and start_time is null and end_time is null)
    or (unit = 'hours' and start_date = end_date and half is null and start_time is not null and end_time is not null and start_time < end_time)),
  constraint hrlv_requests_dates check (end_date >= start_date and extract(year from start_date) = extract(year from end_date)),
  constraint hrlv_requests_filed_pair check ((filed_by is null) = (filed_reason is null)),
  unique (is_test, doc_year, doc_seq),
  unique (id, is_test),
  foreign key (leave_type_id, is_test) references public.hrlv_leave_types (id, is_test)
);
create index hrlv_requests_employee_idx on public.hrlv_requests (employee_id, is_test, start_date);
create index hrlv_requests_department_idx on public.hrlv_requests (department_id);
create index hrlv_requests_status_idx on public.hrlv_requests (is_test, status);
create index hrlv_requests_leave_type_idx on public.hrlv_requests (leave_type_id);
create index hrlv_requests_filed_by_idx on public.hrlv_requests (filed_by) where filed_by is not null;
comment on table public.hrlv_requests is
  'ใบลา (HR-FM17) · ลบไม่ได้ เปลี่ยนได้แค่คอลัมน์ status ตามตารางการเปลี่ยนสถานะของ trigger · เขียนผ่าน app_hrlv_* เท่านั้น';

-- ประวัติสำหรับ ISO (ลายเซ็นอิเล็กทรอนิกส์): เพิ่มได้อย่างเดียว id (identity) เรียงตามลำดับเหตุการณ์จริง
--   ใบหนึ่งมีเหตุการณ์แรกเป็น created (ผู้ลายื่นเอง) หรือ filed_by_hr (HR บันทึกแทน) อย่างใดอย่างหนึ่ง
--   *_skipped = ข้ามขั้น (บันทึกในชื่อผู้ลาอัตโนมัติ พร้อมเหตุผลว่าข้ามเพราะอะไร) · rejected.step บอกว่าไม่อนุมัติที่ขั้นไหน
--   evidence_requested = HR ขอหลักฐาน (detail = {"due_date": "YYYY-MM-DD"}, reason = หมายเหตุ ไม่บังคับ) · attachment_added = มีการแนบไฟล์ (detail = {attachment_id, file_name}) · ทั้งสองไม่เดินขั้น
--   hr_reclassified = HR เปลี่ยนประเภทลา (ขั้น HR หรือหลังอนุมัติครบ ไม่เดินขั้น): detail = {"from": {id, code, name_th, pay_group}, "to": {...}} ณ ตอนนั้น (ชื่อประเภทลาเปลี่ยนทีหลังก็ไม่กระทบประวัติ)
create table public.hrlv_events (
  id bigint generated always as identity primary key,
  is_test boolean not null default false,
  request_id uuid not null,
  actor_id uuid not null references public.employees(id),
  action text not null check (action in (
    'created', 'filed_by_hr', 'dept_approved', 'dept_skipped', 'hr_approved', 'hr_skipped',
    'final_approved', 'final_skipped', 'rejected', 'cancelled', 'hr_reclassified', 'evidence_requested', 'attachment_added')),
  step text check (step is null or step in ('dept', 'hr', 'final')),
  reason text check (reason is null or char_length(reason) <= 500),
  -- รายละเอียดของเหตุการณ์ (ใช้กับ hr_reclassified เท่านั้น: ประเภทลาเดิม -> ใหม่) · เหตุการณ์อื่นต้องเป็น null
  detail jsonb,
  created_at timestamptz not null default now(),
  foreign key (request_id, is_test) references public.hrlv_requests (id, is_test),
  constraint hrlv_events_step_match check (
    (action in ('created', 'filed_by_hr', 'cancelled', 'hr_reclassified', 'evidence_requested', 'attachment_added') and step is null)
    or (action in ('dept_approved', 'dept_skipped') and step = 'dept')
    or (action in ('hr_approved', 'hr_skipped') and step = 'hr')
    or (action in ('final_approved', 'final_skipped') and step = 'final')
    or (action = 'rejected' and step is not null)),
  -- เหตุผลบังคับ: ไม่อนุมัติ / ยกเลิก / ข้ามขั้น / HR บันทึกแทน
  constraint hrlv_events_reason_required check (
    action not in ('rejected', 'cancelled', 'dept_skipped', 'hr_skipped', 'final_skipped', 'filed_by_hr', 'hr_reclassified')
    or (reason is not null and btrim(reason) <> '')),
  -- detail: เปลี่ยนประเภทลา = ประเภทเดิมและใหม่ (from/to มี id + ชื่อ + pay_group) · ขอหลักฐาน = due_date · แนบไฟล์ = attachment_id + file_name · เหตุการณ์อื่นห้ามมี detail
  constraint hrlv_events_detail_match check (
    (action = 'hr_reclassified'
       and detail is not null and jsonb_typeof(detail) = 'object'
       and jsonb_typeof(detail -> 'from') = 'object' and jsonb_typeof(detail -> 'to') = 'object'
       and (detail -> 'from') ?& array['id', 'name_th', 'pay_group'] and (detail -> 'to') ?& array['id', 'name_th', 'pay_group'])
    or (action = 'evidence_requested' and detail is not null and jsonb_typeof(detail) = 'object' and detail ? 'due_date')
    or (action = 'attachment_added' and detail is not null and jsonb_typeof(detail) = 'object' and detail ?& array['attachment_id', 'file_name'])
    or (action not in ('hr_reclassified', 'evidence_requested', 'attachment_added') and detail is null))
);
create index hrlv_events_request_idx on public.hrlv_events (request_id, is_test, id);
create index hrlv_events_actor_idx on public.hrlv_events (actor_id);
comment on table public.hrlv_events is
  'ประวัติการดำเนินการของใบลาสำหรับ ISO · เพิ่มได้อย่างเดียว ห้ามแก้/ลบ (trigger) · ถือเป็นลายเซ็นอิเล็กทรอนิกส์';

-- ทะเบียนไฟล์แนบ (ใบรับรองแพทย์ ฯลฯ) เพิ่มได้อย่างเดียว · ตัวไฟล์อยู่ใน Storage (บัคเก็ตตามโหมดของใบ)
create table public.hrlv_attachments (
  id uuid primary key default gen_random_uuid(),
  is_test boolean not null default false,
  request_id uuid not null,
  storage_path text not null unique,
  file_name text not null check (btrim(file_name) <> '' and char_length(file_name) <= 200),
  mime_type text not null check (char_length(mime_type) between 1 and 100),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  uploaded_by uuid not null references public.employees(id),
  created_at timestamptz not null default now(),
  foreign key (request_id, is_test) references public.hrlv_requests (id, is_test),
  -- ไฟล์ต้องอยู่ใต้โฟลเดอร์ของใบลาตัวเองเสมอ
  constraint hrlv_attachments_path_in_request_folder check (starts_with(storage_path, request_id::text || '/'))
);
create index hrlv_attachments_request_idx on public.hrlv_attachments (request_id, is_test, created_at);
create index hrlv_attachments_uploaded_by_idx on public.hrlv_attachments (uploaded_by);
comment on table public.hrlv_attachments is
  'ทะเบียนไฟล์แนบของใบลา · เพิ่มได้อย่างเดียว (trigger) เขียนผ่าน app_hrlv_add_attachment เท่านั้น';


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

-- "ถือบทบาทผู้อนุมัติขั้นแผนก" ไหม = จุดตัดสินเดียวของโมดูล (ทั้งหาผู้อนุมัติ ข้ามขั้นเมื่อผู้ลาเป็นผู้จัดการเอง ปุ่มในเมนู)
--   = บทบาทที่ทำงาน (coalesce(acting_role_id, role_id) ผ่านของกลาง private.employee_working_role_code ตามแบบ #492 admin ตั้งคนทำแทนได้) เป็น department_manager
--   (เจ้าของตัดสิน 04/12/2026) · ผู้ช่วยผู้จัดการแผนก (assistant_department_manager) ยังไม่นับ ต่างจาก itwo
create or replace function private.hrlv_is_dept_approver(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.employee_working_role_code(p_employee_id) = 'department_manager'
$$;
revoke all on function private.hrlv_is_dept_approver(uuid) from public, anon, authenticated;

-- ผู้อนุมัติขั้นแผนกของแผนกหนึ่ง = พนักงานของแผนกนั้นที่ private.hrlv_is_dept_approver · เงื่อนไข active เหมือน hrlv_hr_ids
create or replace function private.hrlv_dept_manager_ids(p_department_id uuid, p_is_test boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
  from public.employees e
  where e.department_id = p_department_id
    and e.deleted_at is null
    and e.is_test = p_is_test
    and (
      p_is_test
      or (e.is_active
          and e.auth_user_id is not null
          and upper(e.employee_no) <> all (private.lab_only_employee_nos()))
    )
    and private.hrlv_is_dept_approver(e.id)
$$;
revoke all on function private.hrlv_dept_manager_ids(uuid, boolean) from public, anon, authenticated;

-- ผู้ทำหน้าที่บทบาทหนึ่งในโหมดหนึ่ง · ใช้กับผู้จัดการทั่วไป/ผู้จัดการโรงงาน
--   บทบาทที่ทำงาน = private.employee_working_role_code (ของกลาง: coalesce(acting_role_id, role_id) ตามแบบ #492 admin ตั้งคนทำแทนได้ในหน้า Admin)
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
  where e.deleted_at is null
    and e.is_test = p_is_test
    and (
      p_is_test
      or (e.is_active
          and e.auth_user_id is not null
          and upper(e.employee_no) <> all (private.lab_only_employee_nos()))
    )
    and private.employee_working_role_code(e.id) = p_role_code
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
--   days = null -> ไม่จำกัด · source: override (ปรับรายคน) | rule (ตามกฎ) | rule_not_yet (มีกฎของประเภทพนักงานนี้แต่อายุงานยังไม่ถึง = 0)
--     | rule_not_applicable (ประเภทลานี้มีกฎ แต่ไม่มีกฎของประเภทพนักงานนี้เลย = 0) | none (ไม่มีกฎทั้งประเภท = ไม่จำกัด) | no_profile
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
  v_has_any_rule boolean;
  v_has_rule_for_type boolean;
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
  -- ไม่มีกฎสักแถวของประเภทลานี้ (ประเภทพนักงานใดก็ได้) = ไม่จำกัด · มีกฎแล้วแต่ไม่มีกฎที่ใช้กับประเภทพนักงานของคนนี้ = 0 วัน
  select count(*) > 0, coalesce(bool_or(r.employment_type is null or r.employment_type = v_prof.employment_type), false)
    into v_has_any_rule, v_has_rule_for_type
  from public.hrlv_quota_rules r
  where r.is_test = v_emp.is_test and r.leave_type_id = p_leave_type_id;
  if not v_has_any_rule then
    days := null;
    source := 'none';
    return;
  end if;
  if not v_has_rule_for_type then
    days := 0;
    source := 'rule_not_applicable';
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

-- 2b. ตัวช่วยภายใน (private) ส่วน B: ใบลา -----------------------------------------------------------
-- ใบลา: ลบไม่ได้ · แก้ได้เฉพาะ status ตามตารางการเปลี่ยนสถานะ (ปลายทาง rejected / cancelled เปิดใหม่ไม่ได้)
--   ข้อยกเว้นเดียว: leave_type_id + pay_group (snapshot ประเภทลา) เปลี่ยนได้เมื่อ HR เปลี่ยนประเภทลาที่ขั้น HR เท่านั้น =
--   อยู่ใน app_hrlv_reclassify (ตั้ง hrlv.reclassify = on แบบ transaction-local) · ใบต้องเป็น pending_hr หรือ approved และสถานะต้องไม่เปลี่ยนในคำสั่งเดียวกัน
create or replace function private.hrlv_request_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if private.hrlv_purge_allowed(old.is_test) then
      return old;
    end if;
    raise exception 'ใบลาลบไม่ได้ เปลี่ยนได้แค่สถานะ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  elsif tg_op = 'TRUNCATE' then
    raise exception 'ใบลาล้างทั้งตารางไม่ได้ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  end if;

  -- UPDATE: ทุกคอลัมน์ยกเว้น status (และ leave_type_id/pay_group ผ่าน app_hrlv_reclassify ด้านล่าง) ต้องไม่เปลี่ยน
  if (new.id, new.is_test, new.doc_no, new.doc_year, new.doc_seq, new.employee_id, new.department_id, new.employment_type,
      new.unit, new.start_date, new.end_date, new.half, new.start_time, new.end_time,
      new.total_minutes, new.reason, new.filed_by, new.filed_reason, new.created_at)
     is distinct from
     (old.id, old.is_test, old.doc_no, old.doc_year, old.doc_seq, old.employee_id, old.department_id, old.employment_type,
      old.unit, old.start_date, old.end_date, old.half, old.start_time, old.end_time,
      old.total_minutes, old.reason, old.filed_by, old.filed_reason, old.created_at) then
    raise exception 'ใบลาแก้ไขเนื้อหาไม่ได้ เปลี่ยนได้แค่สถานะ (ถ้าต้องแก้ ให้ยกเลิกแล้วยื่นใหม่)' using errcode = 'insufficient_privilege';
  end if;
  if (new.leave_type_id, new.pay_group) is distinct from (old.leave_type_id, old.pay_group) then
    if coalesce(current_setting('hrlv.reclassify', true), '') <> 'on' or old.status not in ('pending_hr', 'approved') or new.status <> old.status then
      raise exception 'ประเภทลาเปลี่ยนได้เฉพาะตอนฝ่าย HR เปลี่ยนประเภทลา (ที่ขั้น HR หรือหลังอนุมัติครบ) ใบที่ไม่อนุมัติหรือยกเลิกแล้วเปลี่ยนไม่ได้' using errcode = 'insufficient_privilege';
    end if;
  end if;

  if new.status is distinct from old.status and not (
       (old.status = 'pending_dept' and new.status in ('pending_hr', 'pending_final', 'approved', 'rejected', 'cancelled'))
    or (old.status = 'pending_hr' and new.status in ('pending_final', 'approved', 'rejected', 'cancelled'))
    or (old.status = 'pending_final' and new.status in ('approved', 'rejected', 'cancelled'))
    or (old.status = 'approved' and new.status = 'cancelled')
  ) then
    raise exception 'เปลี่ยนสถานะใบลาจาก % เป็น % ไม่ได้', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.hrlv_request_guard() from public, anon, authenticated;

-- ออกเลขที่เอกสาร (ฝั่งฐานข้อมูลเท่านั้น): ON CONFLICT DO UPDATE ล็อกแถวตัวนับของปีนั้น คนกดพร้อมกันจึงได้เลขไม่ซ้ำ
-- ปีคิดตามเวลาไทย (Asia/Bangkok) ไม่ใช่ UTC · ใบทดสอบใช้ตัวนับแยกและเลขขึ้นต้น TEST- · p_now ไว้ให้เทสต์จำลองช่วงข้ามปี
create or replace function private.hrlv_format_doc_no(p_is_test boolean, p_year integer, p_seq integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_is_test then 'TEST-' else '' end
    || 'LV-' || lpad((p_year % 100)::text, 2, '0') || '/'
    || case when p_seq < 1000 then lpad(p_seq::text, 3, '0') else p_seq::text end
$$;
revoke all on function private.hrlv_format_doc_no(boolean, integer, integer) from public, anon, authenticated;

create or replace function private.hrlv_next_doc_no(p_is_test boolean, p_now timestamptz default now(), out year_ce integer, out seq_no integer, out doc_no text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  year_ce := extract(year from (p_now at time zone 'Asia/Bangkok'))::integer;
  insert into public.hrlv_doc_counters as c (is_test, doc_year, last_seq)
  values (p_is_test, year_ce, 1)
  on conflict (is_test, doc_year) do update set last_seq = c.last_seq + 1, updated_at = now()
  returning c.last_seq into seq_no;
  doc_no := private.hrlv_format_doc_no(p_is_test, year_ce, seq_no);
end;
$$;
revoke all on function private.hrlv_next_doc_no(boolean, timestamptz) from public, anon, authenticated;

-- ตัวช่วยกลางของระบบสำนักงาน (ไม่ผูกชื่อโมดูล โมดูลอื่นเรียกใช้ต่อได้): private.office_work_cfg() / private.office_is_working_day(date)
--   วิธีใช้: select * from private.office_work_cfg();  -> work_start, work_end, break_start, break_end, working_isodow (1=จันทร์ .. 7=อาทิตย์)
--            select private.office_is_working_day(date '2027-01-04');  -> true ถ้าเป็นวันทำงาน (วันในสัปดาห์อยู่ใน working_isodow และไม่ใช่วันหยุดใน company_holidays)
--   ค่าเดียวกับที่ private.office_working_seconds ใช้ (ตาราง office_work_hours แถวเดียว + company_holidays) แต่คืนค่าตั้งค่าและตัดสินรายวัน
--   (office_working_seconds คืนแค่ผลรวมวินาที) · เรียกจากฟังก์ชัน security definer ของผู้ใช้เท่านั้น (ถอนสิทธิ์ anon/authenticated แล้ว)
-- เวลาทำงานของบริษัท (office_work_hours แถวเดียว · ไม่มีแถว = ค่าเริ่มต้น 08:00-17:00 พัก 12:00-13:00 จันทร์-เสาร์ เหมือน office_working_seconds)
create or replace function private.office_work_cfg(
  out work_start time,
  out work_end time,
  out break_start time,
  out break_end time,
  out working_isodow smallint[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg public.office_work_hours%rowtype;
begin
  select * into v_cfg from public.office_work_hours limit 1;
  work_start := coalesce(v_cfg.work_start, time '08:00');
  work_end := coalesce(v_cfg.work_end, time '17:00');
  break_start := coalesce(v_cfg.break_start, time '12:00');
  break_end := coalesce(v_cfg.break_end, time '13:00');
  working_isodow := coalesce(v_cfg.working_isodow, array[1, 2, 3, 4, 5, 6]::smallint[]);
end;
$$;
revoke all on function private.office_work_cfg() from public, anon, authenticated;

-- วันทำงานไหม: วันในสัปดาห์อยู่ใน working_isodow และไม่ใช่วันหยุดบริษัท (company_holidays)
create or replace function private.office_is_working_day(p_date date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.office_work_cfg() c where extract(isodow from p_date)::integer = any (c.working_isodow::integer[]))
    and not exists (select 1 from public.company_holidays h where h.holiday_date = p_date)
$$;
revoke all on function private.office_is_working_day(date) from public, anon, authenticated;

-- จำนวนนาทีลา (DB คำนวณเอง ไม่เชื่อหน้าเว็บ) พร้อมตรวจรูปแบบทั้งหมด · error เป็นภาษาไทยแสดงให้ผู้ใช้เห็นตรง ๆ
--   ทั้งวัน = วันทำงานในช่วง x 480 · ครึ่งวัน = 240 (วันเดียว เช้า/บ่าย) · รายชั่วโมง = วันเดียว ในเวลางาน หักพักเที่ยง
create or replace function private.hrlv_calc_minutes(
  p_unit text,
  p_start date,
  p_end date,
  p_half text,
  p_start_time time,
  p_end_time time
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg record;
  v_days integer;
  v_minutes integer;
begin
  select * into v_cfg from private.office_work_cfg();
  if p_unit is null or p_unit not in ('full_day', 'half_day', 'hours') then
    raise exception 'กรุณาเลือกหน่วยการลา (ทั้งวัน / ครึ่งวัน / รายชั่วโมง)' using errcode = 'check_violation';
  end if;
  if p_start is null or p_end is null then
    raise exception 'กรุณาระบุวันที่ลา' using errcode = 'check_violation';
  end if;
  if p_end < p_start then
    raise exception 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม' using errcode = 'check_violation';
  end if;
  if extract(year from p_start) <> extract(year from p_end) then
    raise exception 'ลาข้ามปีไม่ได้ กรุณาแยกเป็น 2 ใบ (ใบสิ้นปีและใบต้นปีถัดไป)' using errcode = 'check_violation';
  end if;

  if p_unit = 'full_day' then
    if p_half is not null or p_start_time is not null or p_end_time is not null then
      raise exception 'ลาทั้งวันไม่ต้องระบุครึ่งวันหรือเวลา' using errcode = 'check_violation';
    end if;
    select count(*)::integer into v_days
    from generate_series(0, p_end - p_start) n
    where private.office_is_working_day(p_start + n);
    if v_days = 0 then
      raise exception 'ช่วงวันที่เลือกไม่มีวันทำงานเลย (เป็นวันหยุดทั้งหมด)' using errcode = 'check_violation';
    end if;
    return v_days * 480;
  end if;

  if p_start <> p_end then
    raise exception 'ลาครึ่งวันหรือรายชั่วโมงต้องเป็นวันเดียวกัน' using errcode = 'check_violation';
  end if;
  if not private.office_is_working_day(p_start) then
    raise exception 'วันที่เลือกไม่ใช่วันทำงาน (วันหยุดบริษัทหรือวันอาทิตย์)' using errcode = 'check_violation';
  end if;

  if p_unit = 'half_day' then
    if p_half is null or p_half not in ('am', 'pm') then
      raise exception 'กรุณาเลือกลาครึ่งวันเช้าหรือบ่าย' using errcode = 'check_violation';
    end if;
    if p_start_time is not null or p_end_time is not null then
      raise exception 'ลาครึ่งวันไม่ต้องระบุเวลา' using errcode = 'check_violation';
    end if;
    return 240;
  end if;

  -- รายชั่วโมง
  if p_half is not null then
    raise exception 'ลารายชั่วโมงไม่ต้องระบุครึ่งวัน' using errcode = 'check_violation';
  end if;
  if p_start_time is null or p_end_time is null then
    raise exception 'กรุณาระบุเวลาเริ่มและเวลาสิ้นสุด' using errcode = 'check_violation';
  end if;
  if p_end_time <= p_start_time then
    raise exception 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม' using errcode = 'check_violation';
  end if;
  if p_start_time < v_cfg.work_start or p_end_time > v_cfg.work_end then
    raise exception 'เวลาลาต้องอยู่ในเวลาทำงาน (% - %)', to_char(v_cfg.work_start, 'HH24:MI'), to_char(v_cfg.work_end, 'HH24:MI')
      using errcode = 'check_violation';
  end if;
  v_minutes := private.office_working_minutes(
    (p_start + p_start_time) at time zone 'Asia/Bangkok', (p_start + p_end_time) at time zone 'Asia/Bangkok');
  if coalesce(v_minutes, 0) <= 0 then
    raise exception 'ช่วงเวลาที่เลือกไม่มีเวลาทำงาน (เช่น อยู่ในช่วงพักเที่ยง)' using errcode = 'check_violation';
  end if;
  return v_minutes;
end;
$$;
revoke all on function private.hrlv_calc_minutes(text, date, date, text, time, time) from public, anon, authenticated;

-- ช่วงเวลาที่ใบลาครอบ (ใช้ตรวจซ้อนทับ): ทั้งวัน = เที่ยงคืนวันเริ่ม ถึง เที่ยงคืนหลังวันสุดท้าย · ครึ่งวัน/รายชั่วโมง = ช่วงเวลานั้นของวัน
create or replace function private.hrlv_range(
  p_unit text,
  p_start date,
  p_end date,
  p_half text,
  p_start_time time,
  p_end_time time
)
returns tsrange
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg record;
begin
  if p_unit = 'full_day' then
    return tsrange(p_start::timestamp, (p_end + 1)::timestamp, '[)');
  end if;
  select * into v_cfg from private.office_work_cfg();
  if p_unit = 'half_day' then
    if p_half = 'am' then
      return tsrange(p_start + v_cfg.work_start, p_start + v_cfg.break_start, '[)');
    end if;
    return tsrange(p_start + v_cfg.break_end, p_start + v_cfg.work_end, '[)');
  end if;
  return tsrange(p_start + p_start_time, p_start + p_end_time, '[)');
end;
$$;
revoke all on function private.hrlv_range(text, date, date, text, time, time) from public, anon, authenticated;

-- ข้อความช่วงวันที่/เวลาลา (วว/ดด/ปปปป พ.ศ. ตรงกับหน้าจอ) ใช้ในแจ้งเตือน
create or replace function private.hrlv_period_text(p_unit text, p_start date, p_end date, p_half text, p_start_time time, p_end_time time)
returns text
language sql
stable
set search_path = ''
as $$
  select case p_unit
    when 'half_day' then private.office_format_date(p_start) || case p_half when 'am' then ' (ครึ่งวันเช้า)' else ' (ครึ่งวันบ่าย)' end
    when 'hours' then private.office_format_date(p_start) || ' ' || to_char(p_start_time, 'HH24:MI') || '-' || to_char(p_end_time, 'HH24:MI')
    else case when p_start = p_end then private.office_format_date(p_start)
              else private.office_format_date(p_start) || ' - ' || private.office_format_date(p_end) end
  end
$$;
revoke all on function private.hrlv_period_text(text, date, date, text, time, time) from public, anon, authenticated;

-- บทบาทผู้อนุมัติขั้นสุดท้ายของใบ = บทบาทแรกในลำดับที่ "ยังมีผู้ถือบทบาท (รวม acting) ที่ไม่ใช่ผู้ลา" · ไม่เหลือเลย -> null (ข้ามขั้น จบที่ HR)
--   รายเดือน: general_manager · รายวัน: factory_manager แล้ว general_manager (ผู้ลาเป็น factory_manager เอง หรือไม่มีผู้ถือบทบาทนี้ -> ผู้จัดการทั่วไปแทน)
--   ตัดผู้ลาออกจากผู้ถือบทบาททุกขั้น: admin ที่ตั้ง acting เป็นผู้จัดการให้ตัวเอง จึงข้ามสายอนุมัติของใบตัวเองไม่ได้ถ้ายังมีผู้ถือบทบาทคนอื่น
create or replace function private.hrlv_final_role(p_employee_id uuid, p_employment_type text, p_is_test boolean)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  foreach v_role in array case p_employment_type when 'monthly' then array['general_manager'] else array['factory_manager', 'general_manager'] end loop
    if exists (select 1 from private.hrlv_role_holder_ids(v_role, p_is_test) h(id) where h.id <> p_employee_id) then
      return v_role;
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function private.hrlv_final_role(uuid, text, boolean) from public, anon, authenticated;

-- สถานะของแต่ละขั้น ณ ตอนนี้ (จุดตัดสินเดียว ใช้ทั้ง RPC และ trigger แจ้งเตือน)
--   state: done (มี event อนุมัติ/ข้ามแล้ว) | skip (ต้องข้ามขั้นนี้ พร้อมเหตุผลใน reason) | pending (รอผู้อนุมัติ)
create or replace function private.hrlv_step_state(p_req public.hrlv_requests, p_step text, out state text, out reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  state := 'pending';
  reason := null;
  if exists (
       select 1 from public.hrlv_events e
       where e.request_id = p_req.id and e.step = p_step and e.action in (p_step || '_approved', p_step || '_skipped')) then
    state := 'done';
    return;
  end if;

  if p_step = 'dept' then
    -- ผู้อนุมัติขั้นแผนก = ผู้ถือบทบาทผู้จัดการแผนก (รวม acting) ของแผนกผู้ลา ลบผู้ลา · ไม่เหลือใคร = ข้ามขั้น (ผู้ลาที่เป็นผจก.เองแต่ยังมีผู้ถือบทบาทคนอื่น ต้องให้คนอื่นอนุมัติ)
    if not exists (
         select 1 from private.hrlv_dept_manager_ids(p_req.department_id, p_req.is_test) m(id) where m.id <> p_req.employee_id) then
      state := 'skip';
      reason := case when private.hrlv_is_dept_approver(p_req.employee_id)
                          and exists (select 1 from public.employees e where e.id = p_req.employee_id and e.department_id = p_req.department_id)
                     then 'ผู้ลาเป็นผู้จัดการแผนกเอง ข้ามขั้นผู้จัดการแผนก'
                     else 'แผนกของผู้ลาไม่มีผู้จัดการแผนก ข้ามไปขั้น HR' end;
    end if;
  elsif p_step = 'hr' then
    if not exists (select 1 from private.hrlv_hr_ids(p_req.is_test) h(id) where h.id <> p_req.employee_id)
       and private.hrlv_is_hr(p_req.employee_id) then
      state := 'skip';
      reason := 'ผู้ลาเป็น HR และไม่มี HR คนอื่น ข้ามขั้น HR';
    end if;
  elsif p_step = 'final' then
    -- ข้ามขั้นสุดท้ายได้ "เฉพาะ" เมื่อไม่มีผู้อนุมัติอื่นเลยเพราะผู้ลาเองเป็นผู้ถือบทบาทผู้จัดการทั่วไปคนเดียว (จบที่ HR)
    --   ไม่มีผู้อนุมัติเลยด้วยเหตุอื่น (บทบาทว่าง) = ห้ามอนุมัติอัตโนมัติ: ใบค้าง pending_final จนมีผู้ถือบทบาทกลับมา (คำนวณใหม่ทุกครั้ง) หรือ HR ยกเลิก · trigger แจ้งเตือน HR
    if private.hrlv_final_role(p_req.employee_id, p_req.employment_type, p_req.is_test) is null
       and p_req.employee_id in (select h from private.hrlv_role_holder_ids('general_manager', p_req.is_test) h) then
      state := 'skip';
      reason := 'ผู้ลาเป็นผู้จัดการทั่วไปเอง จบที่ขั้น HR';
    end if;
  end if;
end;
$$;
revoke all on function private.hrlv_step_state(public.hrlv_requests, text) from public, anon, authenticated;

-- เดินใบไปขั้นถัดไป (เรียกหลังบันทึก event ที่ปิดขั้นหนึ่ง และหลังสร้างใบ · ผู้เรียกล็อกแถวใบแล้ว)
--   ข้ามขั้นที่ต้องข้ามอัตโนมัติ (บันทึก event *_skipped ในชื่อผู้ลา) แล้วตั้งสถานะเป็นขั้นที่รอ หรือ approved ถ้าครบทุกขั้น
create or replace function private.hrlv_advance(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.hrlv_requests%rowtype;
  v_step text;
  v_state record;
begin
  select * into v_req from public.hrlv_requests r where r.id = p_request_id;
  foreach v_step in array array['dept', 'hr', 'final'] loop
    select * into v_state from private.hrlv_step_state(v_req, v_step);
    if v_state.state = 'done' then
      continue;
    end if;
    if v_state.state = 'pending' then
      if v_req.status is distinct from 'pending_' || v_step then
        update public.hrlv_requests set status = 'pending_' || v_step where id = v_req.id;
      end if;
      return;
    end if;
    -- skip: บันทึกในชื่อผู้ลา (ลายเซ็นอัตโนมัติ) พร้อมเหตุผล
    insert into public.hrlv_events (is_test, request_id, actor_id, action, step, reason)
    values (v_req.is_test, v_req.id, v_req.employee_id, v_step || '_skipped', v_step, v_state.reason);
  end loop;
  if v_req.status is distinct from 'approved' then
    update public.hrlv_requests set status = 'approved' where id = v_req.id;
  end if;
end;
$$;
revoke all on function private.hrlv_advance(uuid) from public, anon, authenticated;

-- HR ที่ "กดขั้น HR ของใบนี้ได้" (จุดตัดสินเดียว ใช้ทั้ง hrlv_can_decide ปุ่มเปลี่ยนประเภทลา และผู้รับแจ้งเตือนขั้น HR)
--   HR ที่ทำงานได้จริง (hrlv_hr_ids) ลบ ผู้ลาเอง · ผู้บันทึกแทน (filed_by) · คนที่อนุมัติขั้นแผนกของใบนี้ไปแล้ว (กันลายเซ็นซ้ำคนเดียว)
--   ถ้า "ไม่เหลือ HR คนอื่นที่ใช้ได้" เลย (ทุกคนติดเงื่อนไขข้างบน) ยอมให้ HR ที่ไม่ใช่ผู้ลากดได้ กันใบค้าง
create or replace function private.hrlv_hr_step_ids(p_req public.hrlv_requests)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with hr as (
    select h.id from private.hrlv_hr_ids(p_req.is_test) h(id) where h.id <> p_req.employee_id
  ),
  clean as (
    select hr.id from hr
    where hr.id is distinct from p_req.filed_by
      and not exists (select 1 from public.hrlv_events e
                      where e.request_id = p_req.id and e.action = 'dept_approved' and e.actor_id = hr.id)
  )
  select c.id from clean c
  union all
  select hr.id from hr where not exists (select 1 from clean)
$$;
revoke all on function private.hrlv_hr_step_ids(public.hrlv_requests) from public, anon, authenticated;

-- ผู้ทำรายการเป็นผู้อนุมัติขั้นสุดท้ายของใบนี้ไหม (รายเดือน = ผู้จัดการทั่วไป รายวัน = ผู้จัดการโรงงาน รวมคนทำแทน) · ใช้ทั้งตอนพิจารณาและตอนเห็นใบ
--   เป็นแค่การตรวจบทบาท (ไม่ดูสถานะ) · ขอบเขตการ "เห็นใบ" ของผู้อนุมัติขั้นสุดท้ายตัดสินใน private.hrlv_can_view (เฉพาะ pending_final หรือเคยทำรายการ)
create or replace function private.hrlv_is_final_holder(p_req public.hrlv_requests, p_actor_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_req.id is null or p_actor_id is null then
    return false;
  end if;
  v_role := private.hrlv_final_role(p_req.employee_id, p_req.employment_type, p_req.is_test);
  return v_role is not null
    and exists (select 1 from private.hrlv_role_holder_ids(v_role, p_req.is_test) h(id) where h.id = p_actor_id);
end;
$$;
revoke all on function private.hrlv_is_final_holder(public.hrlv_requests, uuid) from public, anon, authenticated;

-- ผู้ทำรายการพิจารณา (อนุมัติ/ไม่อนุมัติ) ใบนี้ได้ในขั้นปัจจุบันไหม (จุดตัดสินเดียว ใช้ทั้ง RPC รายการรออนุมัติ และปุ่มในหน้ารายละเอียด)
--   ผู้ลาพิจารณาใบตัวเองไม่ได้ทุกกรณี
create or replace function private.hrlv_can_decide(p_req public.hrlv_requests, p_actor_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_req.id is null or p_actor_id is null or p_req.employee_id = p_actor_id then
    return false;
  end if;
  if p_req.status = 'pending_dept' then
    return exists (select 1 from private.hrlv_dept_manager_ids(p_req.department_id, p_req.is_test) m(id) where m.id = p_actor_id);
  elsif p_req.status = 'pending_hr' then
    return exists (select 1 from private.hrlv_hr_step_ids(p_req) h(id) where h.id = p_actor_id);
  elsif p_req.status = 'pending_final' then
    return private.hrlv_is_final_holder(p_req, p_actor_id);
  end if;
  return false;
end;
$$;
revoke all on function private.hrlv_can_decide(public.hrlv_requests, uuid) from public, anon, authenticated;

-- ผู้ทำรายการเห็นใบนี้ได้ไหม: ผู้ลา / ผู้บันทึกแทน / HR ทุกใบ / ผู้จัดการแผนกของแผนกผู้ลา / ผู้อนุมัติขั้นสุดท้ายของใบนั้น / ผู้ที่เคยทำรายการกับใบนี้
--   ใบต้องอยู่โหมดเดียวกับผู้ทำรายการ
create or replace function private.hrlv_can_view(p_req public.hrlv_requests, p_actor public.employees)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_req.id is null or p_actor.id is null or p_req.is_test <> p_actor.is_test then
    return false;
  end if;
  if p_req.employee_id = p_actor.id or p_req.filed_by = p_actor.id or private.hrlv_is_hr(p_actor.id) then
    return true;
  end if;
  -- ผู้จัดการแผนกของแผนกผู้ลา (ขั้นแผนก): แก้ขอบเขตการเห็นได้ที่นี่ · ผู้อนุมัติขั้นสุดท้าย: แก้ที่ private.hrlv_is_final_holder
  if exists (select 1 from private.hrlv_dept_manager_ids(p_req.department_id, p_req.is_test) m(id) where m.id = p_actor.id) then
    return true;
  end if;
  -- ผู้อนุมัติขั้นสุดท้าย (GM/FM รวม acting) เห็นเฉพาะใบที่ถึงขั้นสุดท้ายแล้ว (pending_final) หรือที่ตนเคยทำรายการ (ข้างล่าง)
  --   ใบที่ยังรอขั้นแผนก/HR หรือจบแล้วโดยไม่เคยแตะ = ไม่เห็น · policy ของ Storage ใช้ฟังก์ชันนี้ จึงตรงกัน
  if p_req.status = 'pending_final' and private.hrlv_is_final_holder(p_req, p_actor.id) then
    return true;
  end if;
  return exists (select 1 from public.hrlv_events e where e.request_id = p_req.id and e.actor_id = p_actor.id);
end;
$$;
revoke all on function private.hrlv_can_view(public.hrlv_requests, public.employees) from public, anon, authenticated;

-- สถานะหลักฐานของใบ คำนวณจาก events ล้วน (ไม่เก็บซ้ำ): ดูคำขอ evidence_requested ล่าสุด (id มากสุด ค่าล่าสุดชนะ)
--   none = ไม่เคยถูกขอ · requested = มีคำขอและยังไม่มีการแนบไฟล์ (attachment_added โดยผู้ลาหรือ HR) หลังคำขอนั้น · received = แนบแล้วหลังคำขอ
--   overdue = requested และเลยวันกำหนดส่ง (วันนี้ตามเวลาไทย > due_date) · ไม่หยุดสายอนุมัติ · ใบ rejected/cancelled ยังคำนวณได้แต่รายการของ HR ไม่แสดง
create or replace function private.hrlv_evidence(p_request_id uuid, out status text, out due_date date, out requested_at timestamptz, out requested_by uuid, out note text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ev public.hrlv_events%rowtype;
begin
  select * into v_ev from public.hrlv_events e
  where e.request_id = p_request_id and e.action = 'evidence_requested' order by e.id desc limit 1;
  if v_ev.id is null then
    status := 'none';
    return;
  end if;
  due_date := (v_ev.detail ->> 'due_date')::date;
  requested_at := v_ev.created_at;
  requested_by := v_ev.actor_id;
  note := v_ev.reason;
  if exists (select 1 from public.hrlv_events e where e.request_id = p_request_id and e.action = 'attachment_added' and e.id > v_ev.id) then
    status := 'received';
  elsif (now() at time zone 'Asia/Bangkok')::date > due_date then
    status := 'overdue';
  else
    status := 'requested';
  end if;
end;
$$;
revoke all on function private.hrlv_evidence(uuid) from public, anon, authenticated;

-- วันสุดท้ายที่ผู้ลาแนบหลักฐานหลังอนุมัติได้ = max(วันลาสุดท้าย + 30, วันกำหนดส่งของคำขอหลักฐานล่าสุดที่ยังไม่ได้รับ (requested/overdue))
create or replace function private.hrlv_attach_until(p_req public.hrlv_requests)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(p_req.end_date + 30,
                  coalesce((select ev.due_date from private.hrlv_evidence(p_req.id) ev where ev.status in ('requested', 'overdue')), p_req.end_date + 30))
$$;
revoke all on function private.hrlv_attach_until(public.hrlv_requests) from public, anon, authenticated;

-- แนบไฟล์ได้ไหม (ตามสถานะ+บทบาท · เพดานจำนวนไฟล์ตรวจใน RPC): ผู้ลาแนบได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง private.hrlv_attach_until (เวลาไทย)
--   (หลักฐานตามหลัง เช่นใบรับรองแพทย์) · HR แนบได้ขณะรออนุมัติและหลังอนุมัติครบ (ไม่มีกำหนดเวลา) แต่ "ใบที่ตัวเองเป็นผู้ลา" ใช้กติกาเดียวกับผู้ลาทั่วไป
--   ใบ rejected/cancelled แนบไม่ได้ทุกคน
create or replace function private.hrlv_attach_open(p_req public.hrlv_requests, p_actor public.employees)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_req.id is not null and p_req.is_test = p_actor.is_test and (
    (p_req.employee_id = p_actor.id and (
       p_req.status in ('pending_dept', 'pending_hr', 'pending_final')
       or (p_req.status = 'approved' and (now() at time zone 'Asia/Bangkok')::date <= private.hrlv_attach_until(p_req))))
    or (p_req.employee_id <> p_actor.id and private.hrlv_is_hr(p_actor.id) and p_req.status in ('pending_dept', 'pending_hr', 'pending_final', 'approved'))
  )
$$;
revoke all on function private.hrlv_attach_open(public.hrlv_requests, public.employees) from public, anon, authenticated;

-- การกระทำที่ผู้ทำรายการทำได้กับใบนี้ตอนนี้ (ให้หน้ารายละเอียดแสดงปุ่ม · ตรรกะเดียวกับ RPC แต่ละตัว)
--   cancel: ผู้ลา (ขณะรออนุมัติ) · HR ของใบที่ผู้ลาเป็นคนอื่น (ใบอนุมัติครบแล้ว หรือใบที่ยังรออนุมัติทุกขั้น เช่นผู้อนุมัติหายระหว่างทาง) · HR ยกเลิกใบของตัวเองที่อนุมัติครบแล้วไม่ได้
--   reclassify: HR ที่กดขั้น HR ของใบนี้ได้ ขณะใบอยู่ที่ขั้น HR (pending_hr) · หรือ HR คนใดก็ได้ที่ไม่ใช่ผู้ลา เมื่ออนุมัติครบแล้ว (approved)
--   request_evidence: HR ที่ไม่ใช่ผู้ลา ทุกสถานะยกเว้น rejected/cancelled
create or replace function private.hrlv_allowed_actions(p_req public.hrlv_requests, p_actor public.employees)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actions text[] := '{}';
  v_pending boolean := p_req.status in ('pending_dept', 'pending_hr', 'pending_final');
  v_is_hr boolean;
begin
  if p_req.id is null or p_req.is_test <> p_actor.is_test then
    return v_actions;
  end if;
  v_is_hr := private.hrlv_is_hr(p_actor.id);
  if private.hrlv_can_decide(p_req, p_actor.id) then
    v_actions := v_actions || array['approve', 'reject'];
  end if;
  if (p_req.status = 'pending_hr' and v_is_hr and 'approve' = any (v_actions))
     or (p_req.status = 'approved' and v_is_hr and p_req.employee_id <> p_actor.id) then
    v_actions := array_append(v_actions, 'reclassify');
  end if;
  if v_is_hr and p_req.employee_id <> p_actor.id and p_req.status not in ('rejected', 'cancelled') then
    v_actions := array_append(v_actions, 'request_evidence');
  end if;
  if (p_req.employee_id = p_actor.id and v_pending)
     or (v_is_hr and p_req.employee_id <> p_actor.id and (p_req.status = 'approved' or v_pending)) then
    v_actions := array_append(v_actions, 'cancel');
  end if;
  if private.hrlv_attach_open(p_req, p_actor) then
    v_actions := array_append(v_actions, 'attach');
  end if;
  return v_actions;
end;
$$;
revoke all on function private.hrlv_allowed_actions(public.hrlv_requests, public.employees) from public, anon, authenticated;

-- ลายเซ็นของแต่ละขั้น (event อนุมัติ/ข้ามแรกของขั้นนั้น) ยังไม่ถึง = null
create or replace function private.hrlv_approvals_json(p_request_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'dept', (select jsonb_build_object('state', case when ev.action like '%\_skipped' then 'skipped' else 'approved' end,
                                       'by', a.first_name || ' ' || a.last_name, 'employee_no', a.employee_no, 'at', ev.created_at, 'reason', ev.reason)
             from public.hrlv_events ev join public.employees a on a.id = ev.actor_id
             where ev.request_id = p_request_id and ev.step = 'dept' and ev.action in ('dept_approved', 'dept_skipped') order by ev.id limit 1),
    'hr', (select jsonb_build_object('state', case when ev.action like '%\_skipped' then 'skipped' else 'approved' end,
                                     'by', a.first_name || ' ' || a.last_name, 'employee_no', a.employee_no, 'at', ev.created_at, 'reason', ev.reason)
           from public.hrlv_events ev join public.employees a on a.id = ev.actor_id
           where ev.request_id = p_request_id and ev.step = 'hr' and ev.action in ('hr_approved', 'hr_skipped') order by ev.id limit 1),
    'final', (select jsonb_build_object('state', case when ev.action like '%\_skipped' then 'skipped' else 'approved' end,
                                        'by', a.first_name || ' ' || a.last_name, 'employee_no', a.employee_no, 'at', ev.created_at, 'reason', ev.reason)
              from public.hrlv_events ev join public.employees a on a.id = ev.actor_id
              where ev.request_id = p_request_id and ev.step = 'final' and ev.action in ('final_approved', 'final_skipped') order by ev.id limit 1))
$$;
revoke all on function private.hrlv_approvals_json(uuid) from public, anon, authenticated;

-- ยอดสิทธิ์ของประเภทลาหนึ่งในปีปฏิทินหนึ่ง ณ ตอนนี้ (ใช้ทั้งตอนยื่น/ดูตัวอย่าง และตอน HR เปลี่ยนประเภทลา)
--   used = ใบอนุมัติแล้ว · pending = ใบที่ยังรออนุมัติ (ไม่นับ p_exclude_request_id = ใบที่กำลังตรวจเอง) · เฉพาะลา+ ที่มีสิทธิ์จำกัดจึงมี entitlement/remaining/over
--   คืน jsonb: used_minutes, pending_minutes, entitlement_minutes (null = ไม่จำกัด), remaining_minutes, over_quota (p_minutes เกินที่เหลือ), source (ดู private.hrlv_entitlement)
create or replace function private.hrlv_quota_check(
  p_employee public.employees,
  p_leave_type public.hrlv_leave_types,
  p_year integer,
  p_ref_date date,
  p_minutes integer,
  p_exclude_request_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ent record;
  v_used integer;
  v_pending integer;
  v_ent_minutes integer;
  v_remaining integer;
  v_over boolean := false;
  v_source text;
begin
  select coalesce(sum(r.total_minutes) filter (where r.status = 'approved'), 0)::integer,
         coalesce(sum(r.total_minutes) filter (where r.status in ('pending_dept', 'pending_hr', 'pending_final')), 0)::integer
    into v_used, v_pending
  from public.hrlv_requests r
  where r.employee_id = p_employee.id and r.is_test = p_employee.is_test and r.leave_type_id = p_leave_type.id
    and extract(year from r.start_date)::integer = p_year and r.status not in ('rejected', 'cancelled')
    and r.id is distinct from p_exclude_request_id;
  if p_leave_type.pay_group = 'plus' then
    select * into v_ent from private.hrlv_entitlement(p_employee.id, p_leave_type.id, p_year, p_ref_date);
    v_source := v_ent.source;
    if v_ent.days is not null then
      v_ent_minutes := round(v_ent.days * 480)::integer;
      v_remaining := v_ent_minutes - v_used - v_pending;
      v_over := p_minutes > v_remaining;
    end if;
  end if;
  return jsonb_build_object('used_minutes', v_used, 'pending_minutes', v_pending, 'entitlement_minutes', v_ent_minutes,
                            'remaining_minutes', v_remaining, 'over_quota', v_over, 'source', v_source);
end;
$$;
revoke all on function private.hrlv_quota_check(public.employees, public.hrlv_leave_types, integer, date, integer, uuid) from public, anon, authenticated;

-- ข้อความเมื่อเกินสิทธิ์ลา+ (ใช้ทั้งตอนยื่นและตอน HR เปลี่ยนเป็นประเภทลา+) แล้ว raise เป็นข้อความไทย
create or replace function private.hrlv_raise_over_quota(
  p_quota jsonb,
  p_type_name text,
  p_year integer,
  p_minutes integer,
  p_employment_type text
)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_quota ->> 'source' = 'rule_not_yet' then
    raise exception 'ยังไม่มีสิทธิ์%ในปี % (อายุงานยังไม่ถึงเกณฑ์) ถ้าต้องการลาให้เลือกประเภทลา− (หักเงิน) เช่น ลาไม่ได้รับค่าจ้าง',
      p_type_name, p_year + 543 using errcode = 'check_violation';
  elsif p_quota ->> 'source' = 'rule_not_applicable' then
    raise exception 'ไม่มีสิทธิ์%สำหรับพนักงาน%ในปี % (ไม่มีกฎสิทธิ์ของประเภทพนักงานนี้) ถ้าต้องการลาให้เลือกประเภทลา− (หักเงิน) เช่น ลาไม่ได้รับค่าจ้าง',
      p_type_name, case p_employment_type when 'daily' then 'รายวัน' else 'รายเดือน' end, p_year + 543 using errcode = 'check_violation';
  end if;
  raise exception 'สิทธิ์%ปี % ไม่พอ: สิทธิ์ทั้งปี % ใช้ไป % รออนุมัติ % ใบนี้ % คงเหลือ % (ถ้าต้องการลาต่อ ให้เลือกประเภทลา− หักเงิน เช่น ลาไม่ได้รับค่าจ้าง)',
    p_type_name, p_year + 543,
    private.hrlv_duration_text((p_quota ->> 'entitlement_minutes')::integer),
    private.hrlv_duration_text((p_quota ->> 'used_minutes')::integer),
    private.hrlv_duration_text((p_quota ->> 'pending_minutes')::integer),
    private.hrlv_duration_text(p_minutes),
    private.hrlv_duration_text(greatest((p_quota ->> 'remaining_minutes')::integer, 0))
    using errcode = 'check_violation';
end;
$$;
revoke all on function private.hrlv_raise_over_quota(jsonb, text, integer, integer, text) from public, anon, authenticated;

-- ตรวจและคำนวณก่อนยื่น (ใช้ร่วมกันทั้งยื่นจริงและดูตัวอย่าง): error ทุกกรณีเป็นข้อความไทย
--   คืน jsonb: total_minutes, leave_type, employment_type, start_date(วันเข้างาน), year, limited, entitlement_days/minutes, used_minutes, pending_minutes,
--   remaining_minutes (null = ไม่จำกัด), over_quota, attach_hint · "เกินสิทธิ์" ไม่ raise ที่นี่ (ให้หน้าเว็บเตือนและเสนอเปลี่ยนเป็นลา−) ผู้ยื่นจริง raise เอง
create or replace function private.hrlv_prepare(
  p_employee public.employees,
  p_leave_type_id bigint,
  p_unit text,
  p_start date,
  p_end date,
  p_half text,
  p_start_time time,
  p_end_time time,
  p_check_backdate boolean
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type public.hrlv_leave_types%rowtype;
  v_prof public.hrlv_employee_profiles%rowtype;
  v_minutes integer;
  v_range tsrange;
  v_overlap public.hrlv_requests%rowtype;
  v_year integer;
  v_quota jsonb;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  select * into v_type from public.hrlv_leave_types lt where lt.id = p_leave_type_id and lt.is_test = p_employee.is_test;
  if v_type.id is null then
    raise exception 'กรุณาเลือกประเภทลา' using errcode = 'check_violation';
  end if;
  if not v_type.is_active then
    raise exception 'ประเภทลานี้ปิดใช้งานแล้ว กรุณาเลือกประเภทลาอื่น' using errcode = 'check_violation';
  end if;
  select * into v_prof from public.hrlv_employee_profiles p where p.employee_id = p_employee.id;
  if v_prof.employee_id is null then
    raise exception 'ยังไม่ได้ตั้งค่าข้อมูลพนักงาน (รายวัน/รายเดือน และวันเข้างาน) กรุณาติดต่อฝ่าย HR' using errcode = 'check_violation';
  end if;

  v_minutes := private.hrlv_calc_minutes(p_unit, p_start, p_end, p_half, p_start_time, p_end_time);

  if p_check_backdate and v_type.max_backdate_days is not null and p_start < v_today - v_type.max_backdate_days then
    raise exception 'ใบ%ยื่นย้อนหลังได้ไม่เกิน % วัน (ถ้าเลยกำหนด กรุณาติดต่อฝ่าย HR ให้บันทึกแทน)', v_type.name_th, v_type.max_backdate_days
      using errcode = 'check_violation';
  end if;

  -- ซ้อนทับใบเดิมของคนเดียวกันที่ยังไม่ถูกปฏิเสธ/ยกเลิก
  v_range := private.hrlv_range(p_unit, p_start, p_end, p_half, p_start_time, p_end_time);
  select * into v_overlap
  from public.hrlv_requests r
  where r.employee_id = p_employee.id and r.is_test = p_employee.is_test and r.status not in ('rejected', 'cancelled')
    and private.hrlv_range(r.unit, r.start_date, r.end_date, r.half, r.start_time, r.end_time) && v_range
  order by r.created_at
  limit 1;
  if v_overlap.id is not null then
    raise exception 'ช่วงเวลานี้ซ้อนทับกับใบลาเลขที่ % ที่ยังไม่ถูกยกเลิกหรือไม่อนุมัติ', v_overlap.doc_no using errcode = 'check_violation';
  end if;

  -- สิทธิ์ต่อปีปฏิทิน (เฉพาะลา+) ใช้อายุงาน ณ วันแรกที่ลา
  v_year := extract(year from p_start)::integer;
  v_quota := private.hrlv_quota_check(p_employee, v_type, v_year, p_start, v_minutes, null);

  return jsonb_build_object(
    'total_minutes', v_minutes,
    'leave_type', jsonb_build_object('id', v_type.id, 'name_th', v_type.name_th, 'pay_group', v_type.pay_group),
    'pay_group', v_type.pay_group,
    'employment_type', v_prof.employment_type,
    'service_start_date', v_prof.start_date,
    'year', v_year,
    'limited', (v_quota ->> 'entitlement_minutes') is not null,
    'entitlement_source', v_quota ->> 'source',
    'entitlement_minutes', (v_quota ->> 'entitlement_minutes')::integer,
    'used_minutes', (v_quota ->> 'used_minutes')::integer,
    'pending_minutes', (v_quota ->> 'pending_minutes')::integer,
    'remaining_minutes', (v_quota ->> 'remaining_minutes')::integer,
    'over_quota', (v_quota ->> 'over_quota')::boolean,
    'attach_hint', v_type.attach_hint_days is not null and v_minutes >= v_type.attach_hint_days * 480,
    'attach_hint_days', v_type.attach_hint_days
  );
end;
$$;
revoke all on function private.hrlv_prepare(public.employees, bigint, text, date, date, text, time, time, boolean) from public, anon, authenticated;

-- ยอดสิทธิ์/การใช้ของพนักงานหนึ่งคนในปีหนึ่ง ต่อประเภทลา (ทะเบียน/หน้าจอ "สิทธิ์ของฉัน")
--   ประเภทลา = ที่เปิดใช้งาน + ที่ปิดแล้วแต่มีใบในปีนั้น · วันอ้างอิงคิดอายุงาน: ปีนี้ = วันนี้ · ปีก่อนหน้า = 31 ธ.ค. · ปีถัดไป = 1 ม.ค.
create or replace function private.hrlv_balance_json(p_employee_id uuid, p_year integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_emp public.employees%rowtype;
  v_prof public.hrlv_employee_profiles%rowtype;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_year integer := coalesce(p_year, extract(year from (now() at time zone 'Asia/Bangkok'))::integer);
  v_ref date;
  v_items jsonb;
begin
  select * into v_emp from public.employees e where e.id = p_employee_id;
  select * into v_prof from public.hrlv_employee_profiles p where p.employee_id = p_employee_id;
  v_ref := case
    when v_year < extract(year from v_today)::integer then make_date(v_year, 12, 31)
    when v_year > extract(year from v_today)::integer then make_date(v_year, 1, 1)
    else v_today end;
  select coalesce(jsonb_agg(x.item order by x.sort_order, x.id), '[]'::jsonb) into v_items
  from (
    select lt.id, lt.sort_order,
      jsonb_build_object(
        'leave_type_id', lt.id, 'code', lt.code, 'name_th', lt.name_th, 'pay_group', lt.pay_group, 'is_active', lt.is_active,
        'limited', lt.pay_group = 'plus' and ent.days is not null,
        'source', case when lt.pay_group = 'plus' then ent.source else 'none' end,
        'entitlement_days', case when lt.pay_group = 'plus' then ent.days end,
        'entitlement_minutes', case when lt.pay_group = 'plus' and ent.days is not null then round(ent.days * 480)::integer end,
        'used_minutes', u.used, 'pending_minutes', u.pending,
        'remaining_minutes', case when lt.pay_group = 'plus' and ent.days is not null then round(ent.days * 480)::integer - u.used - u.pending end
      ) as item
    from public.hrlv_leave_types lt
    cross join lateral private.hrlv_entitlement(p_employee_id, lt.id, v_year, v_ref) ent
    cross join lateral (
      select coalesce(sum(r.total_minutes) filter (where r.status = 'approved'), 0)::integer as used,
             coalesce(sum(r.total_minutes) filter (where r.status in ('pending_dept', 'pending_hr', 'pending_final')), 0)::integer as pending
      from public.hrlv_requests r
      where r.employee_id = p_employee_id and r.is_test = lt.is_test and r.leave_type_id = lt.id
        and extract(year from r.start_date)::integer = v_year and r.status not in ('rejected', 'cancelled')
    ) u
    where lt.is_test = v_emp.is_test and (lt.is_active or u.used + u.pending > 0)
  ) x;
  return jsonb_build_object(
    'employee_id', v_emp.id,
    'year', v_year,
    'reference_date', v_ref,
    'has_profile', v_prof.employee_id is not null,
    'employment_type', v_prof.employment_type,
    'service_start_date', v_prof.start_date,
    'service_months', case when v_prof.employee_id is null then null else private.hrlv_service_months(v_prof.start_date, v_ref) end,
    'items', v_items);
end;
$$;
revoke all on function private.hrlv_balance_json(uuid, integer) from public, anon, authenticated;

-- ไฟล์แนบ: Storage (บัคเก็ต + policy) ---------------------------------------------------------
-- ใช้ชนิดไฟล์/นามสกุล/รูปแบบ path ชุดเดียวกับใบสั่งงาน IT (private.itwo_allowed_mime_types / itwo_ext_matches_mime / itwo_file_path_order_id)
--   path ต้องเป็น <uuid ใบลา>/<uuid>.<นามสกุล>
-- on conflict do update: ถ้ามีคนสร้างไว้เองใน Dashboard ให้ตั้งค่ากลับเป็นตามที่กำหนดเสมอ (private เสมอ)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('hrlv-files', 'hrlv-files', false, 20971520, private.itwo_allowed_mime_types()),
  ('hrlv-test-files', 'hrlv-test-files', false, 20971520, private.itwo_allowed_mime_types())
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ฟังก์ชันตัดสินของ policy (เรียกด้วยสิทธิ์ผู้ใช้จึงต้อง grant ให้ authenticated · ตัวฟังก์ชันเป็น SECURITY DEFINER คืนแค่ true/false ตามสิทธิ์ของผู้เรียกเอง)
-- อ่านได้: ผู้ที่ hrlv_can_view ใบนั้น · ใบต้องอยู่โหมดเดียวกับบัคเก็ต (ของจริง/ทดสอบ) และกับผู้เรียก
create or replace function private.hrlv_storage_can_read(p_name text, p_is_test boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.hrlv_requests%rowtype;
  v_actor public.employees%rowtype;
  v_id uuid := private.itwo_file_path_order_id(p_name);
begin
  if v_id is null then
    return false;
  end if;
  v_actor := private.hrlv_actor_quiet();
  if v_actor.id is null then
    return false;
  end if;
  select * into v_req from public.hrlv_requests r where r.id = v_id;
  return v_req.id is not null and v_req.is_test = p_is_test and private.hrlv_can_view(v_req, v_actor);
end;
$$;
revoke all on function private.hrlv_storage_can_read(text, boolean) from public, anon;
grant execute on function private.hrlv_storage_can_read(text, boolean) to authenticated;

-- อัปโหลดได้: ผู้ที่แนบไฟล์ให้ใบนั้นได้ตามสถานะ+บทบาท (hrlv_attach_open) · ไฟล์ในโฟลเดอร์ของใบไม่เกิน 40 ไฟล์กัน spam
--   (เพดานจริง 30 ไฟล์ต่อใบบังคับที่ app_hrlv_add_attachment ตรงนี้เผื่ออัปโหลดแล้วลงทะเบียนไม่สำเร็จ · เพดาน ≤10 ไฟล์ "ต่อการอัปโหลดหนึ่งครั้ง" เป็นหน้าที่ของหน้าเว็บ)
create or replace function private.hrlv_storage_can_upload(p_name text, p_is_test boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.hrlv_requests%rowtype;
  v_actor public.employees%rowtype;
  v_id uuid := private.itwo_file_path_order_id(p_name);
begin
  if v_id is null then
    return false;
  end if;
  v_actor := private.hrlv_actor_quiet();
  if v_actor.id is null then
    return false;
  end if;
  select * into v_req from public.hrlv_requests r where r.id = v_id;
  if v_req.id is null or v_req.is_test <> p_is_test or v_actor.is_test <> p_is_test then
    return false;
  end if;
  if not private.hrlv_attach_open(v_req, v_actor) then
    return false;
  end if;
  return (
    select count(*) from storage.objects o
    where o.bucket_id = case when p_is_test then 'hrlv-test-files' else 'hrlv-files' end
      and starts_with(o.name, v_id::text || '/')
  ) < 40;
end;
$$;
revoke all on function private.hrlv_storage_can_upload(text, boolean) from public, anon;
grant execute on function private.hrlv_storage_can_upload(text, boolean) to authenticated;

-- ไฟล์ในบัคเก็ตทดสอบที่ลบ/อ่านเพื่อเก็บกวาดได้: admin ที่อยู่ในโหมดทดสอบ และไฟล์นั้นไม่มีแถวทะเบียน hrlv_attachments อ้างถึง
--   (ไฟล์ที่ลงทะเบียนแล้วต้องรอ app_sandbox_purge_hrlv ลบแถวทะเบียนก่อน แล้วหน้าเว็บลบไฟล์ตามรายการ path ที่ purge คืนมา)
create or replace function private.hrlv_storage_test_file_removable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (private.sandbox_persona()).id is not null
    and not exists (select 1 from public.hrlv_attachments a where a.storage_path = p_name)
$$;
revoke all on function private.hrlv_storage_test_file_removable(text) from public, anon;
grant execute on function private.hrlv_storage_test_file_removable(text) to authenticated;

-- policy ไม่มี UPDATE (เขียนทับ/upsert ไม่ได้) และบัคเก็ตจริงไม่มี DELETE (ISO: ไฟล์ที่อัปโหลดแต่ลงทะเบียนไม่สำเร็จค้างได้ ยอมรับ)
create policy hrlv_files_read on storage.objects for select to authenticated
using (bucket_id = 'hrlv-files' and private.hrlv_storage_can_read(name, false));
create policy hrlv_files_upload on storage.objects for insert to authenticated
with check (bucket_id = 'hrlv-files' and owner_id = (select auth.uid())::text
  and private.hrlv_storage_can_upload(name, false));

create policy hrlv_test_files_read on storage.objects for select to authenticated
using (bucket_id = 'hrlv-test-files'
  and (private.hrlv_storage_can_read(name, true) or private.hrlv_storage_test_file_removable(name)));
create policy hrlv_test_files_upload on storage.objects for insert to authenticated
with check (bucket_id = 'hrlv-test-files' and owner_id = (select auth.uid())::text
  and private.hrlv_storage_can_upload(name, true));
create policy hrlv_test_files_delete on storage.objects for delete to authenticated
using (bucket_id = 'hrlv-test-files' and private.hrlv_storage_test_file_removable(name));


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

do $$
declare
  v_table text;
begin
  foreach v_table in array array['hrlv_requests', 'hrlv_events', 'hrlv_attachments'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function private.sandbox_row_scope()',
                   v_table || '_sandbox_scope', v_table);
  end loop;
  foreach v_table in array array['hrlv_events', 'hrlv_attachments'] loop
    execute format('create trigger %I before update or delete on public.%I for each row execute function private.hrlv_append_only_guard()',
                   v_table || '_append_only', v_table);
    execute format('create trigger %I before truncate on public.%I for each statement execute function private.hrlv_append_only_guard()',
                   v_table || '_no_truncate', v_table);
  end loop;
end $$;

create trigger hrlv_requests_guard before update or delete on public.hrlv_requests
  for each row execute function private.hrlv_request_guard();
create trigger hrlv_requests_no_truncate before truncate on public.hrlv_requests
  for each statement execute function private.hrlv_request_guard();


-- 4. ปิดการเข้าถึงตรงทั้งหมด (deny-all) อ่าน/เขียนผ่าน RPC เท่านั้น --------------------------
do $$
declare
  v_table text;
  v_sequence text;
begin
  foreach v_table in array array[
    'hrlv_staff', 'hrlv_settings', 'hrlv_leave_types', 'hrlv_employee_profiles', 'hrlv_quota_rules', 'hrlv_quota_overrides',
    'hrlv_admin_log', 'hrlv_doc_counters', 'hrlv_requests', 'hrlv_events', 'hrlv_attachments'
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
  v_is_dept_manager := private.hrlv_is_dept_approver(v_actor.id);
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
  -- แยกหน้าที่: HR แก้ข้อมูลพนักงานของตัวเองไม่ได้ ถ้ายังมี HR คนอื่นที่ใช้งานอยู่ (ไม่มีคนอื่นเลยยอม)
  if p_employee_id = v_actor.id
     and exists (select 1 from private.hrlv_hr_ids(v_actor.is_test) h(id) where h.id <> v_actor.id) then
    raise exception 'ฝ่าย HR แก้ข้อมูลพนักงานของตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้ทำ' using errcode = 'insufficient_privilege';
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
  -- แยกหน้าที่: HR แก้สิทธิ์วันลาของตัวเองไม่ได้ ถ้ายังมี HR คนอื่นที่ใช้งานอยู่ (ไม่มีคนอื่นเลยยอม)
  if p_employee_id = v_actor.id
     and exists (select 1 from private.hrlv_hr_ids(v_actor.is_test) h(id) where h.id <> v_actor.id) then
    raise exception 'ฝ่าย HR ปรับสิทธิ์วันลาของตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้ทำ' using errcode = 'insufficient_privilege';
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

-- 7. ใบลา: ยื่น / พิจารณา / ยกเลิก ------------------------------------------------------------
-- ยื่นใบลาแทนที่เดียว (ของตัวเอง หรือ HR บันทึกแทนพนักงาน) · ตรวจทุกอย่างฝั่งฐานข้อมูล · ทุกอย่างอยู่ใน transaction เดียว
--   ล็อกต่อพนักงาน (advisory lock) กันยื่นสองใบพร้อมกันจนเกินสิทธิ์หรือซ้อนทับ
create or replace function private.hrlv_create(
  p_actor public.employees,
  p_employee_id uuid,
  p_leave_type_id bigint,
  p_unit text,
  p_start date,
  p_end date,
  p_half text,
  p_start_time time,
  p_end_time time,
  p_reason text,
  p_filed_reason text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_emp public.employees%rowtype;
  v_dept public.departments%rowtype;
  v_reason text := private.hrlv_clean(p_reason);
  v_filed_reason text := private.hrlv_clean(p_filed_reason);
  v_for_other boolean := p_employee_id is distinct from p_actor.id;
  v_prep jsonb;
  v_year integer;
  v_doc_year integer;
  v_doc_seq integer;
  v_doc_no text;
  v_id uuid;
begin
  select * into v_emp from public.employees e
  where e.id = p_employee_id and e.deleted_at is null and e.is_test = p_actor.is_test;
  if v_emp.id is null then
    raise exception 'ไม่พบพนักงานคนนี้' using errcode = 'check_violation';
  end if;
  if not (v_emp.is_test or v_emp.is_active) then
    raise exception 'พนักงานคนนี้ถูกปิดการใช้งาน ยื่นใบลาไม่ได้' using errcode = 'check_violation';
  end if;
  if v_for_other then
    if not private.hrlv_is_hr(p_actor.id) then
      raise exception 'เฉพาะฝ่าย HR เท่านั้นที่บันทึกใบลาแทนพนักงานได้' using errcode = 'insufficient_privilege';
    end if;
    if v_filed_reason is null then
      raise exception 'กรุณาระบุเหตุผลที่บันทึกใบลาแทนพนักงาน' using errcode = 'check_violation';
    end if;
    if char_length(v_filed_reason) > 500 then
      raise exception 'เหตุผลที่บันทึกแทนต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
    end if;
  else
    v_filed_reason := null;
  end if;
  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลการลา' using errcode = 'check_violation';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'เหตุผลการลาต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;
  select * into v_dept from public.departments d where d.id = v_emp.department_id;
  if v_dept.id is null or not v_dept.is_active then
    raise exception 'แผนกของพนักงานยังไม่ได้ตั้งค่าหรือถูกปิดใช้งาน กรุณาติดต่อ IT' using errcode = 'check_violation';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('hrlv:' || v_emp.id::text, 0));

  -- ตรวจรูปแบบ/วันทำงาน/ซ้อนทับ/ย้อนหลัง/สิทธิ์ (บันทึกแทนโดย HR ไม่ติดเพดานยื่นย้อนหลัง)
  v_prep := private.hrlv_prepare(v_emp, p_leave_type_id, p_unit, p_start, p_end, p_half, p_start_time, p_end_time, not v_for_other);
  v_year := (v_prep ->> 'year')::integer;
  if (v_prep ->> 'over_quota')::boolean then
    perform private.hrlv_raise_over_quota(
      jsonb_build_object('source', v_prep ->> 'entitlement_source', 'entitlement_minutes', v_prep -> 'entitlement_minutes',
                         'used_minutes', v_prep -> 'used_minutes', 'pending_minutes', v_prep -> 'pending_minutes',
                         'remaining_minutes', v_prep -> 'remaining_minutes'),
      v_prep -> 'leave_type' ->> 'name_th', v_year, (v_prep ->> 'total_minutes')::integer, v_prep ->> 'employment_type');
  end if;

  -- สายอนุมัติต้องเดินได้: ต้องมี HR (คนอื่นที่ไม่ใช่ผู้ลา หรือผู้ลาเองเป็น HR) ไม่เช่นนั้นใบจะค้างที่ขั้น HR
  --   ขั้นแผนก/ขั้นสุดท้ายไม่ต้องตรวจ: ไม่มีผู้อนุมัติ (นอกจากผู้ลา) = ข้ามขั้นอัตโนมัติ (ขั้นสุดท้ายรายวัน: ผู้จัดการโรงงาน -> ผู้จัดการทั่วไป -> จบที่ HR)
  if not private.hrlv_is_hr(v_emp.id)
     and not exists (select 1 from private.hrlv_hr_ids(v_emp.is_test) h(id) where h.id <> v_emp.id) then
    raise exception 'ยังไม่มีผู้ดูแลฝ่าย HR ที่ใช้งานอยู่ กรุณาติดต่อ IT' using errcode = 'check_violation';
  end if;

  -- เลขที่เอกสาร: ล็อกแถวตัวนับของปีนั้นจนจบ transaction จึงไม่ซ้ำแม้กดพร้อมกัน
  select n.year_ce, n.seq_no, n.doc_no into v_doc_year, v_doc_seq, v_doc_no from private.hrlv_next_doc_no(v_emp.is_test) n;

  insert into public.hrlv_requests as r (
    is_test, doc_no, doc_year, doc_seq, employee_id, department_id, employment_type, leave_type_id, pay_group,
    unit, start_date, end_date, half, start_time, end_time, total_minutes, reason, filed_by, filed_reason, status
  ) values (
    v_emp.is_test, v_doc_no, v_doc_year, v_doc_seq, v_emp.id, v_emp.department_id, v_prep ->> 'employment_type', p_leave_type_id, v_prep ->> 'pay_group',
    p_unit, p_start, p_end, p_half, p_start_time, p_end_time, (v_prep ->> 'total_minutes')::integer, v_reason,
    case when v_for_other then p_actor.id end, v_filed_reason, 'pending_dept'
  ) returning r.id into v_id;

  if v_for_other then
    insert into public.hrlv_events (is_test, request_id, actor_id, action, reason)
    values (v_emp.is_test, v_id, p_actor.id, 'filed_by_hr', v_filed_reason);
  else
    insert into public.hrlv_events (is_test, request_id, actor_id, action)
    values (v_emp.is_test, v_id, p_actor.id, 'created');
  end if;
  -- ข้ามขั้นที่ต้องข้าม แล้วตั้งสถานะเป็นขั้นที่รอ
  perform private.hrlv_advance(v_id);
  return v_id;
end;
$$;
revoke all on function private.hrlv_create(public.employees, uuid, bigint, text, date, date, text, time, time, text, text) from public, anon, authenticated;

-- ยื่นใบลาของตัวเอง
create or replace function public.app_hrlv_create(
  p_leave_type_id bigint,
  p_unit text,
  p_start_date date,
  p_end_date date,
  p_half text,
  p_start_time time,
  p_end_time time,
  p_reason text
)
returns table (id uuid, doc_no text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_id uuid;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  v_id := private.hrlv_create(v_actor, v_actor.id, p_leave_type_id, p_unit, p_start_date, p_end_date, p_half, p_start_time, p_end_time, p_reason, null);
  return query select r.id, r.doc_no from public.hrlv_requests r where r.id = v_id;
end;
$$;

-- HR บันทึกใบลาแทนพนักงาน (เหตุผลที่บันทึกแทนบังคับ) แล้ววิ่งสายอนุมัติตามปกติ · บันทึกแทนตัวเองไม่ได้ (ใช้ app_hrlv_create)
create or replace function public.app_hrlv_create_for(
  p_employee_id uuid,
  p_leave_type_id bigint,
  p_unit text,
  p_start_date date,
  p_end_date date,
  p_half text,
  p_start_time time,
  p_end_time time,
  p_reason text,
  p_filed_reason text
)
returns table (id uuid, doc_no text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_id uuid;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่บันทึกใบลาแทนพนักงานได้' using errcode = 'insufficient_privilege';
  end if;
  if p_employee_id is null or p_employee_id = v_actor.id then
    raise exception 'การบันทึกแทนใช้กับพนักงานคนอื่นเท่านั้น (ใบลาของตัวเองให้ยื่นตามปกติ)' using errcode = 'check_violation';
  end if;
  v_id := private.hrlv_create(v_actor, p_employee_id, p_leave_type_id, p_unit, p_start_date, p_end_date, p_half, p_start_time, p_end_time, p_reason, p_filed_reason);
  return query select r.id, r.doc_no from public.hrlv_requests r where r.id = v_id;
end;
$$;

-- ดูตัวอย่างก่อนยื่น: จำนวนนาที/วัน สิทธิ์คงเหลือ คำเตือนแนบเอกสาร · ข้อมูลไม่ผ่านกติกา (วันหยุด ซ้อนทับ ฯลฯ) ไม่ raise แต่คืน ok=false + error (ข้อความไทย)
--   เกินสิทธิ์ลา+ = ok=true แต่ over_quota=true (หน้าเว็บเตือนและเสนอเปลี่ยนเป็นลา−) · p_employee_id ว่าง = ตัวเอง (HR ดูของคนอื่นได้)
create or replace function public.app_hrlv_preview_minutes(
  p_leave_type_id bigint,
  p_unit text,
  p_start_date date,
  p_end_date date,
  p_half text,
  p_start_time time,
  p_end_time time,
  p_employee_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_emp public.employees%rowtype;
  v_prep jsonb;
  v_minutes integer;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if p_employee_id is null or p_employee_id = v_actor.id then
    v_emp := v_actor;
  else
    if not private.hrlv_is_hr(v_actor.id) then
      raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูตัวอย่างใบลาของพนักงานคนอื่นได้' using errcode = 'insufficient_privilege';
    end if;
    select * into v_emp from public.employees e
    where e.id = p_employee_id and e.deleted_at is null and e.is_test = v_actor.is_test;
    if v_emp.id is null then
      raise exception 'ไม่พบพนักงานคนนี้' using errcode = 'check_violation';
    end if;
  end if;
  begin
    v_prep := private.hrlv_prepare(v_emp, p_leave_type_id, p_unit, p_start_date, p_end_date, p_half, p_start_time, p_end_time, v_emp.id = v_actor.id);
  exception when check_violation then
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
  v_minutes := (v_prep ->> 'total_minutes')::integer;
  return v_prep || jsonb_build_object(
    'ok', true,
    'error', null,
    'duration_text', private.hrlv_duration_text(v_minutes),
    'days', round(v_minutes / 480.0, 2),
    'remaining_after_minutes', case when (v_prep ->> 'remaining_minutes') is null then null
                                    else (v_prep ->> 'remaining_minutes')::integer - v_minutes end);
end;
$$;

-- อนุมัติ / ไม่อนุมัติ: ฟังก์ชันภายในตัวเดียว (lock แถวใบ for update กันกดพร้อมกัน/กดซ้ำ ทุกอย่างอยู่ใน transaction เดียว)
create or replace function private.hrlv_decide(p_request_id uuid, p_approve boolean, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_reason text := private.hrlv_clean(p_reason);
  v_req public.hrlv_requests%rowtype;
  v_step text;
begin
  v_actor := private.hrlv_actor();
  -- ไม่อนุมัติต้องมีเหตุผล (ตรวจก่อนแตะข้อมูลใบ)
  if not coalesce(p_approve, false) then
    if v_reason is null then
      raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติ' using errcode = 'check_violation';
    end if;
    if char_length(v_reason) > 500 then
      raise exception 'เหตุผลต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
    end if;
  end if;

  select * into v_req from public.hrlv_requests r where r.id = p_request_id for update;
  -- เช็กสิทธิ์เห็นใบก่อนบอกสถานะใดๆ: คนที่ไม่มีสิทธิ์เห็นได้ข้อความเดียวกับ "ไม่มีใบนี้"
  if v_req.id is null or not private.hrlv_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบลานี้' using errcode = 'check_violation';
  end if;
  if v_req.employee_id = v_actor.id then
    raise exception 'ไม่สามารถอนุมัติหรือไม่อนุมัติใบลาของตัวเองได้' using errcode = 'insufficient_privilege';
  end if;
  if v_req.status not in ('pending_dept', 'pending_hr', 'pending_final') then
    raise exception '%', case v_req.status
      when 'approved' then 'ใบลานี้อนุมัติครบแล้ว'
      when 'rejected' then 'ใบลานี้ไม่อนุมัติไปแล้ว'
      when 'cancelled' then 'ใบลานี้ถูกยกเลิกแล้ว'
      else 'ใบลานี้ไม่อยู่ในขั้นที่ทำรายการนี้ได้' end using errcode = 'check_violation';
  end if;
  if not private.hrlv_can_decide(v_req, v_actor.id) then
    raise exception '%', case v_req.status
      when 'pending_dept' then 'ใบลานี้รอผู้จัดการแผนกของผู้ลาอนุมัติ คุณไม่มีสิทธิ์พิจารณาในขั้นนี้'
      when 'pending_hr' then 'ใบลานี้รออยู่ที่ขั้น HR คุณไม่มีสิทธิ์พิจารณาในขั้นนี้'
      else 'ใบลานี้รอผู้อนุมัติขั้นสุดท้าย คุณไม่มีสิทธิ์พิจารณาในขั้นนี้' end using errcode = 'insufficient_privilege';
  end if;

  v_step := substring(v_req.status from 9);
  if p_approve then
    insert into public.hrlv_events (is_test, request_id, actor_id, action, step)
    values (v_req.is_test, v_req.id, v_actor.id, v_step || '_approved', v_step);
    perform private.hrlv_advance(v_req.id);
  else
    update public.hrlv_requests set status = 'rejected' where id = v_req.id;
    insert into public.hrlv_events (is_test, request_id, actor_id, action, step, reason)
    values (v_req.is_test, v_req.id, v_actor.id, 'rejected', v_step, v_reason);
  end if;
end;
$$;
revoke all on function private.hrlv_decide(uuid, boolean, text) from public, anon, authenticated;

create or replace function public.app_hrlv_approve(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.lab_only_block();
  perform private.hrlv_decide(p_request_id, true, null);
end;
$$;

create or replace function public.app_hrlv_reject(p_request_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.lab_only_block();
  perform private.hrlv_decide(p_request_id, false, p_reason);
end;
$$;

-- ยกเลิก: ผู้ลายกเลิกได้ก่อนอนุมัติครบ · HR ยกเลิกใบของคนอื่นได้ทั้งใบที่อนุมัติครบแล้วและใบที่ยังรออนุมัติทุกขั้น (ทางออกเมื่อใบค้างเพราะผู้อนุมัติหายระหว่างทาง)
--   HR ยกเลิกใบของตัวเองที่อนุมัติครบแล้วไม่ได้ · เหตุผลบังคับ · ไม่ลบแถว
create or replace function public.app_hrlv_cancel(p_request_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_reason text := private.hrlv_clean(p_reason);
  v_req public.hrlv_requests%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลที่ยกเลิก' using errcode = 'check_violation';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'เหตุผลต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;
  select * into v_req from public.hrlv_requests r where r.id = p_request_id for update;
  -- เช็กสิทธิ์เห็นใบก่อนบอกสถานะใดๆ: คนที่ไม่มีสิทธิ์เห็นได้ข้อความเดียวกับ "ไม่มีใบนี้"
  if v_req.id is null or not private.hrlv_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบลานี้' using errcode = 'check_violation';
  end if;
  if v_req.status in ('rejected', 'cancelled') then
    raise exception '%', case v_req.status when 'rejected' then 'ใบลานี้ไม่อนุมัติไปแล้ว' else 'ใบลานี้ถูกยกเลิกแล้ว' end using errcode = 'check_violation';
  end if;
  if not ('cancel' = any (private.hrlv_allowed_actions(v_req, v_actor))) then
    if v_req.status = 'approved' and v_req.employee_id = v_actor.id and private.hrlv_is_hr(v_actor.id) then
      raise exception 'ฝ่าย HR ยกเลิกใบลาของตัวเองที่อนุมัติครบแล้วไม่ได้ ให้ HR คนอื่นเป็นผู้ยกเลิก' using errcode = 'insufficient_privilege';
    elsif v_req.status = 'approved' then
      raise exception 'ใบลาที่อนุมัติครบแล้วให้ฝ่าย HR เป็นผู้ยกเลิก' using errcode = 'insufficient_privilege';
    end if;
    raise exception 'เฉพาะผู้ลาหรือฝ่าย HR เท่านั้นที่ยกเลิกใบลาที่ยังรออนุมัติได้' using errcode = 'insufficient_privilege';
  end if;

  update public.hrlv_requests set status = 'cancelled' where id = v_req.id;
  insert into public.hrlv_events (is_test, request_id, actor_id, action, reason)
  values (v_req.is_test, v_req.id, v_actor.id, 'cancelled', v_reason);
end;
$$;

-- HR เปลี่ยนประเภทลา (เจ้าของสั่ง 04/12/2026: HR เป็นผู้ตัดสินว่าลานี้เป็นลา+ หรือลา− เช่นลาป่วยที่ไม่มีสิทธิ์ -> ลาไม่ได้รับค่าจ้าง)
--   ขณะ pending_hr: เฉพาะ HR ที่กดขั้น HR ของใบนั้นได้ (private.hrlv_can_decide) · หลังอนุมัติครบ (approved เช่นไม่ส่งหลักฐานตามกำหนด): HR คนใดก็ได้ที่ไม่ใช่ผู้ลา
--   ใบของตัวเองไม่ได้ · เหตุผลบังคับ · สถานะอื่น (pending_dept/pending_final/rejected/cancelled) ไม่ได้
--   ประเภทใหม่ต้องเปิดใช้งานและฝั่งเดียวกับใบ · เปลี่ยนเป็นลา− ได้เสมอ · เปลี่ยนเป็นลา+ ต้องผ่านเช็กสิทธิ์วันลา (ไม่นับใบนี้ซ้ำ ล็อกต่อพนักงานแบบเดียวกับตอนยื่น)
--   บันทึก event hr_reclassified (detail = ประเภทเดิม -> ใหม่ id/ชื่อ/pay_group ณ ตอนนั้น) + อัปเดต snapshot ของใบ (leave_type_id/pay_group) · ไม่เดินขั้น HR ต้องกดอนุมัติเอง
--   แจ้งผู้ลา (trigger แจ้งเตือน) · ทะเบียนรายปี/ยอดคงเหลือใช้ประเภทปัจจุบันของใบ
create or replace function public.app_hrlv_reclassify(p_request_id uuid, p_new_leave_type_id bigint, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_reason text := private.hrlv_clean(p_reason);
  v_req public.hrlv_requests%rowtype;
  v_emp public.employees%rowtype;
  v_old public.hrlv_leave_types%rowtype;
  v_new public.hrlv_leave_types%rowtype;
  v_year integer;
  v_quota jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลที่เปลี่ยนประเภทลา' using errcode = 'check_violation';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'เหตุผลต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;

  -- เช็กสิทธิ์เห็นใบก่อนบอกสถานะใดๆ แล้วล็อกพนักงานก่อนล็อกใบ (ลำดับเดียวกับตอนยื่น กัน deadlock) และอ่านใบซ้ำหลังล็อก
  select * into v_req from public.hrlv_requests r where r.id = p_request_id;
  if v_req.id is null or not private.hrlv_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบลานี้' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hrlv:' || v_req.employee_id::text, 0));
  select * into v_req from public.hrlv_requests r where r.id = p_request_id for update;

  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่เปลี่ยนประเภทลาได้' using errcode = 'insufficient_privilege';
  end if;
  if v_req.employee_id = v_actor.id then
    raise exception 'เปลี่ยนประเภทลาของใบตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้พิจารณา' using errcode = 'insufficient_privilege';
  end if;
  if v_req.status not in ('pending_hr', 'approved') then
    raise exception '%', case v_req.status
      when 'pending_dept' then 'ใบลานี้ยังรอผู้จัดการแผนก เปลี่ยนประเภทลาได้เมื่อใบมาถึงขั้น HR'
      when 'pending_final' then 'ใบลานี้ผ่านขั้น HR ไปแล้วและรออนุมัติขั้นสุดท้าย เปลี่ยนประเภทลาได้อีกครั้งเมื่ออนุมัติครบ'
      when 'rejected' then 'ใบลานี้ไม่อนุมัติไปแล้ว'
      else 'ใบลานี้ถูกยกเลิกแล้ว' end using errcode = 'check_violation';
  end if;
  -- ที่ขั้น HR: เฉพาะ HR ที่กดขั้น HR ของใบนี้ได้ (รวมกฎกันลายเซ็นซ้ำ) · หลังอนุมัติครบ: HR คนใดก็ได้ที่ไม่ใช่ผู้ลา (ตรวจแล้วข้างบน)
  if v_req.status = 'pending_hr' and not private.hrlv_can_decide(v_req, v_actor.id) then
    raise exception 'คุณไม่มีสิทธิ์พิจารณาใบนี้ที่ขั้น HR (ผู้บันทึกแทนหรือผู้อนุมัติขั้นแผนกของใบนี้ต้องให้ HR คนอื่นพิจารณา) จึงเปลี่ยนประเภทลาไม่ได้' using errcode = 'insufficient_privilege';
  end if;

  select * into v_new from public.hrlv_leave_types lt where lt.id = p_new_leave_type_id and lt.is_test = v_req.is_test;
  if v_new.id is null then
    raise exception 'กรุณาเลือกประเภทลา' using errcode = 'check_violation';
  end if;
  if not v_new.is_active then
    raise exception 'ประเภทลานี้ปิดใช้งานแล้ว กรุณาเลือกประเภทลาอื่น' using errcode = 'check_violation';
  end if;
  if v_new.id = v_req.leave_type_id then
    raise exception 'ประเภทลานี้เป็นประเภทเดิมของใบลาอยู่แล้ว' using errcode = 'check_violation';
  end if;
  select * into v_old from public.hrlv_leave_types lt where lt.id = v_req.leave_type_id and lt.is_test = v_req.is_test;

  -- เปลี่ยนเป็นลา+ ต้องมีสิทธิ์พอ (ไม่นับใบนี้ซ้ำ) · เปลี่ยนเป็นลา− ไม่จำกัดเสมอ
  if v_new.pay_group = 'plus' then
    select * into v_emp from public.employees e where e.id = v_req.employee_id;
    v_year := extract(year from v_req.start_date)::integer;
    v_quota := private.hrlv_quota_check(v_emp, v_new, v_year, v_req.start_date, v_req.total_minutes, v_req.id);
    if (v_quota ->> 'over_quota')::boolean then
      perform private.hrlv_raise_over_quota(v_quota, v_new.name_th, v_year, v_req.total_minutes, v_req.employment_type);
    end if;
  end if;

  perform set_config('hrlv.reclassify', 'on', true);  -- ใช้ได้ทั้ง pending_hr และ approved (trigger ตรวจสถานะซ้ำ)
  update public.hrlv_requests set leave_type_id = v_new.id, pay_group = v_new.pay_group where id = v_req.id;
  perform set_config('hrlv.reclassify', 'off', true);
  insert into public.hrlv_events (is_test, request_id, actor_id, action, reason, detail)
  values (v_req.is_test, v_req.id, v_actor.id, 'hr_reclassified', v_reason,
          jsonb_build_object(
            'from', jsonb_build_object('id', v_old.id, 'code', v_old.code, 'name_th', v_old.name_th, 'pay_group', v_req.pay_group),
            'to', jsonb_build_object('id', v_new.id, 'code', v_new.code, 'name_th', v_new.name_th, 'pay_group', v_new.pay_group)));
end;
$$;

-- HR ขอหลักฐาน (เช่นใบรับรองแพทย์ตามหลัง) ทุกสถานะยกเว้น rejected/cancelled · ใบของตัวเองไม่ได้ · ไม่หยุดสายอนุมัติ
--   p_due_date = วันกำหนดส่ง (หน้าเว็บส่งค่าเริ่มต้น วันนี้ + 7) ต้องไม่ย้อนอดีต (เวลาไทย) และไม่เกิน วันนี้ + 90 วัน · p_note ไม่บังคับ ≤ 500
--   บันทึก event evidence_requested (detail.due_date) + แจ้งผู้ลา · ขอซ้ำได้ (คำขอล่าสุดชนะ) · สถานะ requested/received/overdue คำนวณจาก events ที่ private.hrlv_evidence
create or replace function public.app_hrlv_request_evidence(p_request_id uuid, p_due_date date, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_note text := private.hrlv_clean(p_note);
  v_req public.hrlv_requests%rowtype;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  select * into v_req from public.hrlv_requests r where r.id = p_request_id for update;
  if v_req.id is null or not private.hrlv_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบลานี้' using errcode = 'check_violation';
  end if;
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ขอหลักฐานได้' using errcode = 'insufficient_privilege';
  end if;
  if v_req.employee_id = v_actor.id then
    raise exception 'ขอหลักฐานจากใบลาของตัวเองไม่ได้ ให้ HR คนอื่นเป็นผู้ขอ' using errcode = 'insufficient_privilege';
  end if;
  if v_req.status in ('rejected', 'cancelled') then
    raise exception '%', case v_req.status when 'rejected' then 'ใบลานี้ไม่อนุมัติไปแล้ว' else 'ใบลานี้ถูกยกเลิกแล้ว' end using errcode = 'check_violation';
  end if;
  if p_due_date is null then
    raise exception 'กรุณาระบุวันกำหนดส่งหลักฐาน' using errcode = 'check_violation';
  end if;
  if p_due_date < v_today then
    raise exception 'วันกำหนดส่งหลักฐานย้อนหลังไม่ได้' using errcode = 'check_violation';
  end if;
  if p_due_date > v_today + 90 then
    raise exception 'วันกำหนดส่งหลักฐานต้องไม่เกิน 90 วันนับจากวันนี้' using errcode = 'check_violation';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'หมายเหตุต้องไม่เกิน 500 ตัวอักษร' using errcode = 'check_violation';
  end if;
  insert into public.hrlv_events (is_test, request_id, actor_id, action, reason, detail)
  values (v_req.is_test, v_req.id, v_actor.id, 'evidence_requested', v_note, jsonb_build_object('due_date', p_due_date));
end;
$$;

-- 8. ลงทะเบียนไฟล์แนบที่อัปโหลดขึ้น Storage แล้ว -----------------------------------------------------
-- คืน id ทะเบียน · เรียกซ้ำด้วย path เดิมของใบเดียวกัน = คืน id เดิม (ปลอดภัยเวลาลองใหม่หลังเน็ตหลุด)
-- ขนาด/ชนิดไฟล์ใช้ค่าจาก Storage เป็นหลัก (ผู้ใช้โกหกไม่ได้) ค่าที่ส่งมาไม่ถูกเชื่อ · lock แถวใบก่อนนับ จึงกดพร้อมกันก็เกิน 10 ไฟล์ไม่ได้
create or replace function public.app_hrlv_add_attachment(
  p_request_id uuid,
  p_storage_path text,
  p_file_name text,
  p_mime_type text,
  p_size_bytes bigint
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_req public.hrlv_requests%rowtype;
  v_file_name text := private.hrlv_clean(p_file_name);
  v_existing public.hrlv_attachments%rowtype;
  v_object storage.objects%rowtype;
  v_mime text;
  v_size bigint;
  v_id uuid;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();

  select * into v_req from public.hrlv_requests r where r.id = p_request_id for update;
  -- เช็กสิทธิ์เห็นใบก่อนบอกสถานะใดๆ: คนที่ไม่มีสิทธิ์เห็นได้ข้อความเดียวกับ "ไม่มีใบนี้"
  if v_req.id is null or not private.hrlv_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบลานี้' using errcode = 'check_violation';
  end if;
  if not private.hrlv_attach_open(v_req, v_actor) then
    raise exception 'แนบไฟล์ให้ใบลานี้ไม่ได้ (ผู้ลาแนบได้ขณะรออนุมัติ และหลังอนุมัติครบจนถึง 30 วันหลังวันสุดท้ายที่ลา · ฝ่าย HR แนบได้จนกว่าใบจะจบ · ใบที่ไม่อนุมัติหรือยกเลิกแล้วแนบไม่ได้)' using errcode = 'insufficient_privilege';
  end if;
  -- path ต้องอยู่ใต้โฟลเดอร์ของใบนี้ และรูปแบบถูกต้อง
  if p_storage_path is null or private.itwo_file_path_order_id(p_storage_path) is distinct from v_req.id then
    raise exception 'ที่อยู่ไฟล์ไม่ถูกต้อง หรือไม่ใช่ไฟล์ของใบลานี้' using errcode = 'check_violation';
  end if;
  if v_file_name is null then
    raise exception 'กรุณาระบุชื่อไฟล์' using errcode = 'check_violation';
  end if;
  if char_length(v_file_name) > 200 then
    raise exception 'ชื่อไฟล์ต้องไม่เกิน 200 ตัวอักษร' using errcode = 'check_violation';
  end if;

  -- ลองใหม่หลังเน็ตหลุด: path เดิมของใบเดียวกันที่ลงทะเบียนแล้ว = คืนทะเบียนเดิม
  select * into v_existing from public.hrlv_attachments a where a.storage_path = p_storage_path;
  if v_existing.id is not null then
    if v_existing.request_id = v_req.id then
      return v_existing.id;
    end if;
    raise exception 'ไฟล์นี้ถูกลงทะเบียนไว้แล้ว' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.hrlv_attachments a where a.request_id = v_req.id) >= 30 then
    raise exception 'แนบไฟล์ได้ไม่เกิน 30 ไฟล์ต่อใบลา' using errcode = 'check_violation';
  end if;

  -- ไฟล์ต้องอยู่ใน Storage จริง ในบัคเก็ตตามโหมดของใบ และผู้เรียกเป็นคนอัปโหลดเอง
  select * into v_object
  from storage.objects o
  where o.bucket_id = case when v_req.is_test then 'hrlv-test-files' else 'hrlv-files' end
    and o.name = p_storage_path and o.owner_id = auth.uid()::text;
  if v_object.id is null then
    raise exception 'ไม่พบไฟล์ที่อัปโหลด กรุณาอัปโหลดไฟล์ใหม่' using errcode = 'check_violation';
  end if;
  -- ชนิดและขนาดใช้ค่าจาก metadata ของ Storage เท่านั้น (ค่า p_mime_type / p_size_bytes ที่ผู้เรียกส่งมาไม่ถูกเชื่อ และไม่ใช้เป็นค่าสำรอง)
  v_mime := nullif(v_object.metadata ->> 'mimetype', '');
  v_size := nullif(v_object.metadata ->> 'size', '')::bigint;
  if v_mime is null or v_size is null then
    raise exception 'ตรวจชนิดหรือขนาดของไฟล์ที่อัปโหลดไม่ได้ กรุณาอัปโหลดไฟล์ใหม่' using errcode = 'check_violation';
  end if;
  if v_mime <> all (private.itwo_allowed_mime_types()) then
    raise exception 'ชนิดไฟล์นี้ไม่รองรับ (รับรูปภาพ PDF Word Excel PowerPoint ข้อความ และ CSV)' using errcode = 'check_violation';
  end if;
  -- นามสกุลใน path ต้องตรงกับชนิดไฟล์ (กันตั้งนามสกุลหลอก)
  if not private.itwo_ext_matches_mime(p_storage_path, v_mime) then
    raise exception 'นามสกุลไฟล์ไม่ตรงกับชนิดของไฟล์ กรุณาอัปโหลดไฟล์ใหม่' using errcode = 'check_violation';
  end if;
  if v_size <= 0 or v_size > 20971520 then
    raise exception 'ไฟล์ต้องมีขนาดไม่เกิน 20 MB' using errcode = 'check_violation';
  end if;

  insert into public.hrlv_attachments (is_test, request_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  values (v_req.is_test, v_req.id, p_storage_path, v_file_name, v_mime, v_size, v_actor.id)
  returning hrlv_attachments.id into v_id;
  -- ทุกการแนบลงประวัติ (ลงทะเบียนซ้ำ path เดิมคืนก่อนถึงตรงนี้ จึงไม่มี event ซ้ำ) · ใช้คำนวณสถานะหลักฐาน และแจ้ง HR (trigger)
  insert into public.hrlv_events (is_test, request_id, actor_id, action, detail)
  values (v_req.is_test, v_req.id, v_actor.id, 'attachment_added', jsonb_build_object('attachment_id', v_id, 'file_name', v_file_name));
  return v_id;
end;
$$;

-- 9. RPC อ่าน: รายละเอียดใบ + รายการ -----------------------------------------------------------------
-- รายละเอียดทั้งใบสำหรับหน้ารายละเอียดและพิมพ์ · ไม่มีสิทธิ์หรือไม่มีใบ = error เหมือนกัน (ไม่บอกว่าใบมีอยู่หรือไม่)
-- เป็นทางเดียวที่ผู้ลาเห็น "ชื่อผู้ทำ event" (ตาราง employees ของคนอื่นอ่านไม่ได้)
create or replace function public.app_hrlv_get_detail(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_req public.hrlv_requests%rowtype;
  v_type public.hrlv_leave_types%rowtype;
  v_settings public.hrlv_settings%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  select * into v_req from public.hrlv_requests r where r.id = p_request_id;
  if v_req.id is null or not private.hrlv_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบลานี้หรือคุณไม่มีสิทธิ์ดูใบนี้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_type from public.hrlv_leave_types lt where lt.id = v_req.leave_type_id and lt.is_test = v_req.is_test;
  select * into v_settings from public.hrlv_settings s where s.is_test = v_req.is_test;

  return jsonb_build_object(
    'id', v_req.id,
    'is_test', v_req.is_test,
    'doc_no', v_req.doc_no,
    'doc_year', v_req.doc_year,
    'doc_seq', v_req.doc_seq,
    'status', v_req.status,
    'current_step', case v_req.status when 'pending_dept' then 'dept' when 'pending_hr' then 'hr' when 'pending_final' then 'final' end,
    'employee_id', v_req.employee_id,
    'department_id', v_req.department_id,
    'employment_type', v_req.employment_type,
    'employee', (
      select jsonb_build_object('employee_no', e.employee_no, 'full_name', e.first_name || ' ' || e.last_name,
                                'department', (select jsonb_build_object('code', d.code, 'name_th', d.name_th)
                                               from public.departments d where d.id = v_req.department_id),
                                'service_start_date', (select p.start_date from public.hrlv_employee_profiles p where p.employee_id = e.id))
      from public.employees e where e.id = v_req.employee_id),
    'leave_type', jsonb_build_object('id', v_type.id, 'code', v_type.code, 'name_th', v_type.name_th, 'pay_group', v_req.pay_group),
    -- ประเภทลาตอนยื่น (ถ้า HR เปลี่ยนประเภทลา; ไม่เคยเปลี่ยน = null) · ประวัติการเปลี่ยนทุกครั้งอยู่ใน events (action hr_reclassified)
    'original_leave_type', (select ev.detail -> 'from' from public.hrlv_events ev
                            where ev.request_id = v_req.id and ev.action = 'hr_reclassified' order by ev.id limit 1),
    'pay_group', v_req.pay_group,
    'unit', v_req.unit,
    'start_date', v_req.start_date,
    'end_date', v_req.end_date,
    'half', v_req.half,
    'start_time', v_req.start_time,
    'end_time', v_req.end_time,
    'total_minutes', v_req.total_minutes,
    'duration_text', private.hrlv_duration_text(v_req.total_minutes),
    'reason', v_req.reason,
    'filed_by', (select jsonb_build_object('employee_no', f.employee_no, 'full_name', f.first_name || ' ' || f.last_name)
                 from public.employees f where f.id = v_req.filed_by),
    'filed_reason', v_req.filed_reason,
    'created_at', v_req.created_at,
    'attach_hint', v_type.attach_hint_days is not null and v_req.total_minutes >= v_type.attach_hint_days * 480,
    'form', jsonb_build_object('form_code', v_settings.form_code, 'form_rev', v_settings.form_rev),
    -- ประวัติ ISO เรียงตาม id (identity = ลำดับเหตุการณ์จริง) พร้อมชื่อผู้ทำ
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', ev.id,
               'action', ev.action,
               'step', ev.step,
               'reason', ev.reason,
               'detail', ev.detail,
               'created_at', ev.created_at,
               'actor_employee_no', a.employee_no,
               'actor_full_name', a.first_name || ' ' || a.last_name
             ) order by ev.id), '[]'::jsonb)
      from public.hrlv_events ev
      join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id),
    'approvals', private.hrlv_approvals_json(v_req.id),
    -- สถานะหลักฐาน (none/requested/received/overdue) + คำขอล่าสุด · แนบได้ถึง attach_until (max(end_date+30, วันกำหนดส่งหลักฐานที่ยังไม่ได้รับ)) เฉพาะผู้ลาหลังอนุมัติ
    'evidence', (select jsonb_build_object('status', ev.status, 'due_date', ev.due_date, 'requested_at', ev.requested_at,
                   'requested_by_name', (select q.first_name || ' ' || q.last_name from public.employees q where q.id = ev.requested_by), 'note', ev.note)
                 from private.hrlv_evidence(v_req.id) ev),
    'attach_until', private.hrlv_attach_until(v_req),
    'attachments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', att.id,
               'file_name', att.file_name,
               'mime_type', att.mime_type,
               'size_bytes', att.size_bytes,
               'created_at', att.created_at,
               'uploaded_by_name', u.first_name || ' ' || u.last_name,
               'storage_path', att.storage_path,
               'bucket', case when att.is_test then 'hrlv-test-files' else 'hrlv-files' end
             ) order by att.created_at, att.id), '[]'::jsonb)
      from public.hrlv_attachments att
      join public.employees u on u.id = att.uploaded_by
      where att.request_id = v_req.id),
    'allowed_actions', to_jsonb(private.hrlv_allowed_actions(v_req, v_actor))
  );
end;
$$;

-- แถวรายการใบลา (ใช้ร่วมกันทุกรายการ: ใบของฉัน / รออนุมัติ / HR)
create type public.hrlv_request_row as (
  id uuid,
  doc_no text,
  status text,
  current_step text,
  leave_type_id bigint,
  leave_type_name text,
  pay_group text,
  unit text,
  start_date date,
  end_date date,
  half text,
  start_time time,
  end_time time,
  total_minutes integer,
  reason text,
  created_at timestamptz,
  employee_id uuid,
  employee_no text,
  employee_name text,
  department_code text,
  department_name text,
  employment_type text,
  attachment_count integer,
  filed_by_name text,
  -- สถานะหลักฐาน: none | requested | received | overdue (ดู private.hrlv_evidence) · วันกำหนดส่งของคำขอล่าสุด
  evidence_status text,
  evidence_due_date date
);

create or replace function private.hrlv_row(p_req public.hrlv_requests)
returns public.hrlv_request_row
language sql
stable
security definer
set search_path = ''
as $$
  select p_req.id, p_req.doc_no, p_req.status,
         case p_req.status when 'pending_dept' then 'dept' when 'pending_hr' then 'hr' when 'pending_final' then 'final' end,
         p_req.leave_type_id,
         (select lt.name_th from public.hrlv_leave_types lt where lt.id = p_req.leave_type_id and lt.is_test = p_req.is_test),
         p_req.pay_group, p_req.unit, p_req.start_date, p_req.end_date, p_req.half, p_req.start_time, p_req.end_time,
         p_req.total_minutes, p_req.reason, p_req.created_at, p_req.employee_id,
         e.employee_no, e.first_name || ' ' || e.last_name, d.code, d.name_th, p_req.employment_type,
         (select count(*)::integer from public.hrlv_attachments a where a.request_id = p_req.id),
         (select f.first_name || ' ' || f.last_name from public.employees f where f.id = p_req.filed_by),
         ev.status, ev.due_date
  from public.employees e, public.departments d, private.hrlv_evidence(p_req.id) ev
  where e.id = p_req.employee_id and d.id = p_req.department_id
$$;
revoke all on function private.hrlv_row(public.hrlv_requests) from public, anon, authenticated;

-- ใบของฉัน (ผู้ลา = ผู้เรียก) ใหม่สุดก่อน
create or replace function public.app_hrlv_list_mine()
returns setof public.hrlv_request_row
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
  return query
  select x.*
  from public.hrlv_requests r
  cross join lateral private.hrlv_row(r) x
  where r.employee_id = v_actor.id and r.is_test = v_actor.is_test
  order by r.created_at desc, r.doc_year desc, r.doc_seq desc;
end;
$$;

-- ใบที่ "รอผู้เรียกพิจารณา" ในขั้นปัจจุบัน (เงื่อนไขชุดเดียวกับตอนอนุมัติ ผ่าน private.hrlv_can_decide) เรียงตามวันที่ลาใกล้สุดก่อน
create or replace function public.app_hrlv_list_pending()
returns setof public.hrlv_request_row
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
  return query
  select x.*
  from public.hrlv_requests r
  cross join lateral private.hrlv_row(r) x
  where r.is_test = v_actor.is_test
    and r.status in ('pending_dept', 'pending_hr', 'pending_final')
    and private.hrlv_can_decide(r, v_actor.id)
  order by r.start_date, r.created_at, r.doc_year, r.doc_seq;
end;
$$;

-- จำนวนใบที่รอผู้เรียกพิจารณา (ป้ายตัวเลขบนเมนู)
create or replace function public.app_hrlv_pending_count()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_count integer;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  select count(*)::integer into v_count
  from public.hrlv_requests r
  where r.is_test = v_actor.is_test
    and r.status in ('pending_dept', 'pending_hr', 'pending_final')
    and private.hrlv_can_decide(r, v_actor.id);
  return v_count;
end;
$$;

-- ทุกใบสำหรับหน้า HR (เฉพาะผู้มีสิทธิ์ HR) กรองตามสถานะ/ปีของวันที่ลาได้ (null = ทั้งหมด) ใหม่สุดก่อน
create or replace function public.app_hrlv_list_hr(p_status text default null, p_year integer default null)
returns setof public.hrlv_request_row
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
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูใบลาทั้งหมดได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select x.*
  from public.hrlv_requests r
  cross join lateral private.hrlv_row(r) x
  where r.is_test = v_actor.is_test
    and (p_status is null or r.status = p_status)
    and (p_year is null or extract(year from r.start_date)::integer = p_year)
  order by r.created_at desc, r.doc_year desc, r.doc_seq desc;
end;
$$;

-- รายการใบที่มีคำขอหลักฐาน สำหรับ HR: p_only_open = true (ค่าเริ่มต้น) เฉพาะที่ยังรอ (requested) หรือเลยกำหนด (overdue) · false = ทุกใบที่เคยถูกขอ (รวม received)
--   ไม่รวมใบ rejected/cancelled (แนบไม่ได้แล้ว) · เกินกำหนดก่อน แล้วเรียงตามวันกำหนดส่ง
create or replace function public.app_hrlv_list_evidence(p_only_open boolean default true)
returns setof public.hrlv_request_row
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
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูรายการหลักฐานที่ขอได้' using errcode = 'insufficient_privilege';
  end if;
  return query
  select x.*
  from public.hrlv_requests r
  cross join lateral private.hrlv_row(r) x
  where r.is_test = v_actor.is_test and r.status not in ('rejected', 'cancelled')
    and x.evidence_status <> 'none'
    and (not coalesce(p_only_open, true) or x.evidence_status in ('requested', 'overdue'))
  order by (x.evidence_status = 'overdue') desc, x.evidence_due_date, r.created_at, r.doc_seq;
end;
$$;

-- 10. ยอดสิทธิ์ + ทะเบียนรายปี --------------------------------------------------------------------
-- ยอดสิทธิ์/การใช้ของตัวเอง ต่อประเภทลา (p_year ว่าง = ปีนี้ ตามเวลาไทย)
create or replace function public.app_hrlv_my_balance(p_year integer default null)
returns jsonb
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
  return private.hrlv_balance_json(v_actor.id, p_year);
end;
$$;

-- ยอดสิทธิ์/การใช้ของพนักงานคนอื่น (HR เท่านั้น)
create or replace function public.app_hrlv_employee_balance(p_employee_id uuid, p_year integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_emp public.employees%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูยอดสิทธิ์ของพนักงานคนอื่นได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_emp from public.employees e where e.id = p_employee_id and e.is_test = v_actor.is_test and e.deleted_at is null;
  if v_emp.id is null then
    raise exception 'ไม่พบพนักงานคนนี้' using errcode = 'check_violation';
  end if;
  return private.hrlv_balance_json(v_emp.id, p_year);
end;
$$;

-- ทะเบียนรายปีของพนักงานคนหนึ่ง สำหรับพิมพ์ "ใบลาหยุดงาน" (ลา+) และ "ใบบันทึกหยุดงาน" (ลา−) · ผู้ลาดูของตัวเอง / HR ดูได้ทุกคน
--   rows = ใบที่อนุมัติครบแล้วของปีนั้น (ตามปีของวันที่ลา) เรียงตามวันที่ลา พร้อมลายเซ็นแต่ละขั้น · แยกลา+/ลา− ด้วย pay_group (หน้าเว็บสร้างคอลัมน์ตามประเภทลาที่ใช้งานอัตโนมัติ)
--   balance = สิทธิ์ต่อประเภท (ช่อง "สิทธิการลา" บนหัวฟอร์ม) · totals = รวมนาทีต่อกลุ่มและต่อประเภท ("รวมวันหยุดที่ใช้ไป") · 1 วัน = 480 นาที
create or replace function public.app_hrlv_ledger(p_employee_id uuid, p_year integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_emp public.employees%rowtype;
  v_year integer := coalesce(p_year, extract(year from (now() at time zone 'Asia/Bangkok'))::integer);
  v_prof public.hrlv_employee_profiles%rowtype;
  v_settings public.hrlv_settings%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if p_employee_id is not null and p_employee_id <> v_actor.id and not private.hrlv_is_hr(v_actor.id) then
    raise exception 'ดูทะเบียนลาของพนักงานคนอื่นได้เฉพาะฝ่าย HR' using errcode = 'insufficient_privilege';
  end if;
  select * into v_emp from public.employees e
  where e.id = coalesce(p_employee_id, v_actor.id) and e.is_test = v_actor.is_test and e.deleted_at is null;
  if v_emp.id is null then
    raise exception 'ไม่พบพนักงานคนนี้' using errcode = 'check_violation';
  end if;
  select * into v_prof from public.hrlv_employee_profiles p where p.employee_id = v_emp.id;
  select * into v_settings from public.hrlv_settings s where s.is_test = v_emp.is_test;

  return jsonb_build_object(
    'year', v_year,
    'employee', jsonb_build_object(
      'id', v_emp.id, 'employee_no', v_emp.employee_no, 'full_name', v_emp.first_name || ' ' || v_emp.last_name,
      'department', (select jsonb_build_object('code', d.code, 'name_th', d.name_th) from public.departments d where d.id = v_emp.department_id),
      'employment_type', v_prof.employment_type, 'start_date', v_prof.start_date),
    'form', jsonb_build_object('form_code', v_settings.form_code, 'form_rev', v_settings.form_rev),
    'balance', private.hrlv_balance_json(v_emp.id, v_year),
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', r.id, 'doc_no', r.doc_no, 'created_at', r.created_at,
               'leave_type_id', r.leave_type_id,
               'leave_type_name', (select lt.name_th from public.hrlv_leave_types lt where lt.id = r.leave_type_id and lt.is_test = r.is_test),
               'pay_group', r.pay_group, 'unit', r.unit, 'start_date', r.start_date, 'end_date', r.end_date, 'half', r.half,
               'start_time', r.start_time, 'end_time', r.end_time, 'total_minutes', r.total_minutes,
               'duration_text', private.hrlv_duration_text(r.total_minutes), 'reason', r.reason,
               'filed_by_name', (select f.first_name || ' ' || f.last_name from public.employees f where f.id = r.filed_by),
               'approvals', private.hrlv_approvals_json(r.id)
             ) order by r.start_date, r.created_at, r.doc_seq), '[]'::jsonb)
      from public.hrlv_requests r
      where r.employee_id = v_emp.id and r.is_test = v_emp.is_test and r.status = 'approved'
        and extract(year from r.start_date)::integer = v_year),
    'totals', jsonb_build_object(
      'plus_minutes', (select coalesce(sum(r.total_minutes), 0) from public.hrlv_requests r
                       where r.employee_id = v_emp.id and r.is_test = v_emp.is_test and r.status = 'approved'
                         and r.pay_group = 'plus' and extract(year from r.start_date)::integer = v_year),
      'minus_minutes', (select coalesce(sum(r.total_minutes), 0) from public.hrlv_requests r
                        where r.employee_id = v_emp.id and r.is_test = v_emp.is_test and r.status = 'approved'
                          and r.pay_group = 'minus' and extract(year from r.start_date)::integer = v_year),
      'by_type', (
        select coalesce(jsonb_agg(jsonb_build_object('leave_type_id', t.leave_type_id, 'name_th', t.name_th, 'pay_group', t.pay_group,
                                                     'minutes', t.minutes) order by t.sort_order, t.leave_type_id), '[]'::jsonb)
        from (
          select r.leave_type_id, lt.name_th, r.pay_group, lt.sort_order, sum(r.total_minutes)::integer as minutes
          from public.hrlv_requests r
          join public.hrlv_leave_types lt on lt.id = r.leave_type_id and lt.is_test = r.is_test
          where r.employee_id = v_emp.id and r.is_test = v_emp.is_test and r.status = 'approved'
            and extract(year from r.start_date)::integer = v_year
          group by r.leave_type_id, lt.name_th, r.pay_group, lt.sort_order
        ) t))
  );
end;
$$;

-- 11. เลขที่เอกสารถัดไป (HR) ---------------------------------------------------------------------
create or replace function public.app_hrlv_get_doc_counter(p_year integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_year integer := coalesce(p_year, extract(year from (now() at time zone 'Asia/Bangkok'))::integer);
  v_last integer;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ดูตัวนับเลขที่เอกสารได้' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(max(c.last_seq), 0) into v_last
  from public.hrlv_doc_counters c where c.is_test = v_actor.is_test and c.doc_year = v_year;
  return jsonb_build_object(
    'year', v_year, 'last_seq', v_last, 'next_seq', v_last + 1,
    'next_doc_no', private.hrlv_format_doc_no(v_actor.is_test, v_year, v_last + 1),
    'is_test', v_actor.is_test);
end;
$$;

-- ตั้งเลขถัดไป: เดินหน้าอย่างเดียว (ห้ามถอยหรือซ้ำเลขที่ใช้แล้ว) พร้อมบันทึก log ลบไม่ได้ (เช่น ตอนเริ่มใช้จริงให้นับต่อจากทะเบียนกระดาษ)
create or replace function public.app_hrlv_set_next_doc_seq(p_next integer, p_year integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_this_year integer := extract(year from (now() at time zone 'Asia/Bangkok'))::integer;
  v_year integer := coalesce(p_year, extract(year from (now() at time zone 'Asia/Bangkok'))::integer);
  v_last integer;
  v_max_used integer;
begin
  perform private.lab_only_block();
  v_actor := private.hrlv_actor();
  if not private.hrlv_is_hr(v_actor.id) then
    raise exception 'เฉพาะฝ่าย HR เท่านั้นที่ตั้งเลขที่เอกสารถัดไปได้' using errcode = 'insufficient_privilege';
  end if;
  if p_next is null or p_next < 1 or p_next > 9999 then
    raise exception 'เลขถัดไปต้องเป็นจำนวนเต็ม 1 ถึง 9999' using errcode = 'check_violation';
  end if;
  if v_year < v_this_year or v_year > v_this_year + 1 then
    raise exception 'ตั้งเลขได้เฉพาะปีนี้หรือปีหน้า' using errcode = 'check_violation';
  end if;

  -- ล็อกแถวตัวนับ (สร้างถ้ายังไม่มี) กันชนกับการออกเลขที่กำลังเกิดขึ้น
  insert into public.hrlv_doc_counters (is_test, doc_year, last_seq)
  values (v_actor.is_test, v_year, 0)
  on conflict (is_test, doc_year) do nothing;
  select c.last_seq into v_last
  from public.hrlv_doc_counters c
  where c.is_test = v_actor.is_test and c.doc_year = v_year
  for update;
  select coalesce(max(r.doc_seq), 0) into v_max_used
  from public.hrlv_requests r
  where r.is_test = v_actor.is_test and r.doc_year = v_year;
  v_last := greatest(v_last, v_max_used);

  if p_next < v_last + 1 then
    raise exception 'ตั้งเลขถอยหลังหรือซ้ำเลขที่ใช้แล้วไม่ได้ (เลขที่ใช้ไปแล้วถึง %, เลขถัดไปต้องไม่น้อยกว่า %)', v_last, v_last + 1
      using errcode = 'check_violation';
  end if;

  if p_next > v_last + 1 then
    update public.hrlv_doc_counters set last_seq = p_next - 1, updated_at = now()
    where is_test = v_actor.is_test and doc_year = v_year;
    insert into public.hrlv_admin_log (is_test, actor_id, action, detail)
    values (v_actor.is_test, v_actor.id, 'doc_seq_set',
            jsonb_build_object('year', v_year, 'previous_next', v_last + 1, 'new_next', p_next));
  end if;
  return jsonb_build_object(
    'year', v_year, 'next_seq', p_next,
    'next_doc_no', private.hrlv_format_doc_no(v_actor.is_test, v_year, p_next), 'is_test', v_actor.is_test);
end;
$$;

-- 12. แจ้งเตือน (กระดิ่ง + อีเมล + Web Push) · ผ่านคิวกลาง public.notifications ด้วย private.office_notify ------------
-- วิธีทำ: trigger AFTER INSERT บน public.hrlv_events (ไม่ผูกกับ RPC ใด) เหตุการณ์ครบเสมอเพราะทุกการกระทำเขียน hrlv_events ในธุรกรรมเดียวกับการเปลี่ยนสถานะ
--   ถ้าสร้างแจ้งเตือนล้มเหลว ไม่ทำให้การอนุมัติ/ยื่นล้มตาม (ครอบด้วย exception block แล้ว raise warning) · ใบทดสอบ (is_test) ไม่ insert เลย
-- ตารางแจ้งเตือน (ไม่ส่งถึงคนที่กดเอง · ผู้รับต้อง active ผูกบัญชีล็อกอิน ไม่ใช่บัญชีทดสอบ/lab-only — office_notify ตรวจ):
--   created / filed_by_hr / dept_approved / dept_skipped / hr_approved / hr_skipped -> ผู้อนุมัติของ "ขั้นถัดไป" ถ้าขั้นนั้นต้องรออนุมัติจริง (ไม่ใช่ข้ามขั้น)
--        ขั้นแผนก = ผู้จัดการแผนก (department_manager) · ขั้น HR = hrlv_staff · ขั้นสุดท้าย = ผู้ทำหน้าที่ general_manager / factory_manager ตามประเภทพนักงาน (office_notify_role)
--        ขั้นถัดไปตัดสินจาก private.hrlv_step_state ตัวเดียวกับที่ RPC ใช้เดินใบ จึงตรงกันเสมอ
--   final_approved / final_skipped -> ผู้ลา "อนุมัติครบแล้ว" (ผู้จัดการทั่วไปลาเอง = จบที่ HR ได้ข้อความนี้ด้วย)
--   rejected -> ผู้ลา "ไม่ได้รับอนุมัติ" พร้อมขั้น เหตุผล และผู้กด
--   filed_by_hr -> ผู้ลา "HR บันทึกใบลาให้คุณ" · cancelled โดยคนอื่น (HR) -> ผู้ลา "ถูกยกเลิก" · hr_reclassified -> ผู้ลา "ฝ่าย HR เปลี่ยนประเภทลา" (จาก->เป็น เหตุผล ผู้กด; ไม่เดินขั้น ไม่แจ้งผู้อนุมัติ)
--   evidence_requested -> ผู้ลา "ฝ่าย HR ขอหลักฐานเพิ่มเติม" (วันกำหนดส่ง หมายเหตุ ผู้กด) · attachment_added โดยคนที่ไม่ใช่ HR -> HR ทุกคนที่ใช้งานอยู่ "ผู้ลาแนบหลักฐานเพิ่ม" (ไม่แจ้งเมื่อ HR แนบเอง · แนบรัวภายใน 10 นาทีแจ้งครั้งเดียว)
--   ผู้รับแจ้งขั้น HR = private.hrlv_hr_step_ids (HR ที่กดขั้น HR ของใบนั้นได้จริง)
--   ไม่แจ้ง: ผู้ลายกเลิกเอง
-- ปลายทางเมื่อกด: action_url = '/office/leave/<uuid ใบ>' (หน้าเว็บ/notify-email/notify-push ต้องแปลงเป็นหน้าใบลา — แก้ฝั่งโค้ดแยก)
create or replace function private.hrlv_notify_on_event()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.hrlv_requests%rowtype;
  v_name text;
  v_dept text;
  v_type text;
  v_actor_name text;
  v_summary text;
  v_title text;
  v_url text;
  v_step text;
  v_state record;
  v_role text;
  v_id uuid;
begin
  -- ใบทดสอบ ไม่ insert เลย
  if new.is_test then
    return new;
  end if;

  begin
    select * into v_req from public.hrlv_requests r where r.id = new.request_id;
    if v_req.id is null or v_req.is_test then
      return new;
    end if;
    select e.first_name || ' ' || e.last_name into v_name from public.employees e where e.id = v_req.employee_id;
    select e.first_name || ' ' || e.last_name into v_actor_name from public.employees e where e.id = new.actor_id;
    select d.name_th into v_dept from public.departments d where d.id = v_req.department_id;
    select lt.name_th into v_type from public.hrlv_leave_types lt where lt.id = v_req.leave_type_id and lt.is_test = v_req.is_test;
    -- "<ชื่อผู้ลา> · <แผนก> · <ประเภทลา> · <วัน/เวลา> · รวม <ระยะเวลา>"
    v_summary := concat_ws(' · ', v_name, v_dept, v_type,
                           private.hrlv_period_text(v_req.unit, v_req.start_date, v_req.end_date, v_req.half, v_req.start_time, v_req.end_time),
                           'รวม ' || private.hrlv_duration_text(v_req.total_minutes));
    v_title := 'ใบลา ' || v_req.doc_no;
    v_url := '/office/leave/' || v_req.id::text;

    -- 1) ขั้นถัดไปที่ต้องรออนุมัติจริง
    v_step := case new.action
      when 'created' then 'dept' when 'filed_by_hr' then 'dept'
      when 'dept_approved' then 'hr' when 'dept_skipped' then 'hr'
      when 'hr_approved' then 'final' when 'hr_skipped' then 'final' end;
    if v_step is not null then
      select * into v_state from private.hrlv_step_state(v_req, v_step);
      if v_state.state = 'pending' then
        if v_step = 'dept' then
          for v_id in
            select m.id from private.hrlv_dept_manager_ids(v_req.department_id, false) m(id) where m.id <> v_req.employee_id order by m.id
          loop
            perform private.office_notify(v_id, v_title || ' รอคุณอนุมัติ', v_summary, v_url, new.actor_id);
          end loop;
        elsif v_step = 'hr' then
          -- เฉพาะ HR ที่กดขั้น HR ของใบนี้ได้จริง (ไม่รวมผู้ลา ผู้บันทึกแทน ผู้อนุมัติขั้นแผนกของใบนี้ ถ้ามี HR คนอื่น)
          for v_id in
            select h.id from private.hrlv_hr_step_ids(v_req) h(id) order by h.id
          loop
            perform private.office_notify(v_id, v_title || ' รอฝ่าย HR ตรวจสอบ', v_summary, v_url, new.actor_id);
          end loop;
        else
          v_role := private.hrlv_final_role(v_req.employee_id, v_req.employment_type, false);
          if v_role is not null then
            perform private.office_notify_role(v_role, v_title || ' รอคุณอนุมัติ', v_summary, v_url, array[v_req.employee_id, new.actor_id]);
          else
            -- ขั้นสุดท้ายไม่มีผู้อนุมัติที่ใช้งานอยู่ (บทบาทว่าง): ใบค้าง แจ้ง HR (ไม่รวมผู้ลา) ให้ตามผู้อนุมัติหรือยกเลิก
            for v_id in
              select h.id from private.hrlv_hr_ids(false) h(id) where h.id <> v_req.employee_id order by h.id
            loop
              perform private.office_notify(v_id, v_title || ' ค้างขั้นสุดท้าย ไม่มีผู้อนุมัติ',
                concat_ws(' · ', v_summary, 'ไม่มีผู้จัดการ' || case when v_req.employment_type = 'monthly' then 'ทั่วไป' else 'โรงงานหรือผู้จัดการทั่วไป' end || 'ที่ใช้งานอยู่ — ติดตามหรือยกเลิกใบ'),
                v_url);
            end loop;
          end if;
        end if;
      end if;
    end if;

    -- 2) แจ้งผู้ลา
    if new.action in ('final_approved', 'final_skipped') then
      perform private.office_notify(v_req.employee_id, v_title || ' อนุมัติครบแล้ว', v_summary, v_url);
    elsif new.action = 'rejected' then
      perform private.office_notify(v_req.employee_id, v_title || ' ไม่ได้รับอนุมัติ',
        concat_ws(' · ', 'ขั้น' || case new.step when 'dept' then 'ผู้จัดการแผนก' when 'hr' then ' HR' else 'อนุมัติสุดท้าย' end,
                  'เหตุผล: ' || private.office_clip(new.reason, 200), 'โดย ' || v_actor_name),
        v_url);
    elsif new.action = 'filed_by_hr' then
      perform private.office_notify(v_req.employee_id, v_title || ' ฝ่าย HR บันทึกใบลาให้คุณ',
        concat_ws(' · ', v_summary, 'เหตุผลที่บันทึกแทน: ' || private.office_clip(new.reason, 150)), v_url);
    elsif new.action = 'evidence_requested' and new.actor_id <> v_req.employee_id then
      perform private.office_notify(v_req.employee_id, v_title || ' ฝ่าย HR ขอหลักฐานเพิ่มเติม',
        concat_ws(' · ', 'ส่งภายใน ' || private.office_format_date((new.detail ->> 'due_date')::date),
                  private.office_clip(new.reason, 200), 'โดย ' || v_actor_name),
        v_url);
    elsif new.action = 'attachment_added' then
      -- แจ้ง HR เมื่อ "ไม่ใช่ HR เป็นคนแนบ" (HR แนบเองไม่แจ้ง) · แนบหลายไฟล์ติดกันภายใน 10 นาทีของคนเดียวกันแจ้งครั้งเดียว (กัน spam)
      if not private.hrlv_is_hr(new.actor_id)
         and not exists (select 1 from public.hrlv_events p
                         where p.request_id = new.request_id and p.action = 'attachment_added' and p.actor_id = new.actor_id
                           and p.id < new.id and p.created_at > new.created_at - interval '10 minutes') then
        for v_id in
          select h.id from private.hrlv_hr_ids(false) h(id) where h.id <> new.actor_id order by h.id
        loop
          perform private.office_notify(v_id, v_title || ' ผู้ลาแนบหลักฐานเพิ่ม',
            concat_ws(' · ', v_summary, 'โดย ' || v_actor_name), v_url);
        end loop;
      end if;
    elsif new.action = 'hr_reclassified' and new.actor_id <> v_req.employee_id then
      perform private.office_notify(v_req.employee_id, v_title || ' ฝ่าย HR เปลี่ยนประเภทลา',
        concat_ws(' · ',
          'จาก ' || (new.detail -> 'from' ->> 'name_th') || case new.detail -> 'from' ->> 'pay_group' when 'plus' then ' (ลา+)' else ' (ลา−)' end
            || ' เป็น ' || (new.detail -> 'to' ->> 'name_th') || case new.detail -> 'to' ->> 'pay_group' when 'plus' then ' (ลา+)' else ' (ลา−)' end,
          'เหตุผล: ' || private.office_clip(new.reason, 200), 'โดย ' || v_actor_name),
        v_url);
    elsif new.action = 'cancelled' and new.actor_id <> v_req.employee_id then
      perform private.office_notify(v_req.employee_id, v_title || ' ถูกยกเลิก',
        concat_ws(' · ', v_actor_name, private.office_clip(new.reason, 200)), v_url);
    end if;
  exception when others then
    -- แจ้งเตือนเป็นเรื่องรอง ห้ามทำให้การยื่น/อนุมัติ (และบันทึก ISO) ล้มตาม
    raise warning 'hrlv_notify: สร้างแจ้งเตือนของ event % (ใบ %) ไม่สำเร็จ: % [%]', new.id, new.request_id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;
revoke all on function private.hrlv_notify_on_event() from public, anon, authenticated;

create trigger hrlv_events_notify
  after insert on public.hrlv_events
  for each row execute function private.hrlv_notify_on_event();

-- 13. ตารางใหม่รู้จักโหมดทดสอบ + ล้างข้อมูลทดสอบ -------------------------------------------------------
-- private.sandbox_unguarded_tables(): แทรกชื่อตาราง hrlv_* ต่อท้ายนิยามที่ใช้อยู่ (ไม่ตัดชื่อเดิม ไม่ทับงานของคนอื่นที่ต่อรายการไว้)
--   hrlv_staff ไม่อยู่ในรายการ: ติดด่าน sandbox_guard แทน (แก้ไม่ได้ระหว่างอยู่ในโหมดทดสอบ)
do $$
declare
  v_def text;
  v_anchor constant text := '''itar_attachments'']';
  v_names constant text := '''hrlv_settings'',''hrlv_leave_types'',''hrlv_employee_profiles'',''hrlv_quota_rules'',''hrlv_quota_overrides'',''hrlv_admin_log'','
                           '''hrlv_doc_counters'',''hrlv_requests'',''hrlv_events'',''hrlv_attachments''';
begin
  if not ('hrlv_requests' = any (private.sandbox_unguarded_tables())) then
    v_def := pg_get_functiondef('private.sandbox_unguarded_tables()'::regprocedure);
    if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
      raise exception 'private.sandbox_unguarded_tables(): ไม่พบหรือพบซ้ำ % ในนิยาม (ฐานไม่ใช่ฉบับที่คาดไว้)', v_anchor;
    end if;
    execute replace(v_def, v_anchor, '''itar_attachments'',' || v_names || ']');
  end if;
  if not (array['hrlv_settings', 'hrlv_leave_types', 'hrlv_employee_profiles', 'hrlv_quota_rules', 'hrlv_quota_overrides', 'hrlv_admin_log',
                'hrlv_doc_counters', 'hrlv_requests', 'hrlv_events', 'hrlv_attachments', 'itar_attachments', 'itwo_work_orders', 'itrp_requests']
          <@ private.sandbox_unguarded_tables()) then
    raise exception 'private.sandbox_unguarded_tables() หลังแก้ไม่ครบ';
  end if;
end $$;
revoke all on function private.sandbox_unguarded_tables() from public, anon, authenticated;

-- ล้างข้อมูลทดสอบ: ลบเฉพาะแถว is_test ของข้อมูลธุรกรรม (ใบลา ประวัติ ไฟล์แนบ ปรับสิทธิ์รายคน ประวัติตั้งค่า ตัวนับเลข) และเริ่มนับเลข TEST-… ใหม่
--   "ไม่ลบ" ค่าตั้งค่าฝั่งทดสอบ (ประเภทลา กฎสิทธิ์ ข้อมูลพนักงานของ persona รหัสฟอร์ม) เพื่อให้ลองต่อได้ทันที · ข้อมูลจริงไม่ถูกแตะ
--   files = path ของ "ทุกไฟล์" ในบัคเก็ต hrlv-test-files หลังล้างแถวทะเบียนแล้ว หน้าเว็บต้องลบผ่าน Storage API ต่อ (ลบด้วย SQL ไม่ได้)
--   ต้องเป็น admin จริงและอยู่ในโหมดทดสอบ (เหมือน app_sandbox_purge_itwo)
create or replace function public.app_sandbox_purge_hrlv()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin public.employees%rowtype;
  v_persona public.employees%rowtype;
  v_table text;
  v_n integer;
  v_deleted integer := 0;
  v_files text[];
  v_claim_sub text;
  v_claims text;
begin
  perform private.lab_only_block();
  v_admin := private.sandbox_admin();
  v_persona := private.sandbox_persona();
  if v_persona.id is null then
    raise exception 'SANDBOX_NOT_ACTIVE';
  end if;

  -- ล็อกตารางเขียนของโมดูลไว้จนจบ transaction (ยังอ่านได้) กันคนอื่นยื่น/อนุมัติใบทดสอบพร้อมกันระหว่างล้าง
  -- ลำดับล็อกเรียงตามลำดับที่ RPC อื่นแตะ (ตัวนับ -> ใบ -> ไฟล์แนบ -> ประวัติ -> ปรับสิทธิ์ -> admin_log) กัน deadlock
  lock table public.hrlv_doc_counters, public.hrlv_requests, public.hrlv_attachments, public.hrlv_events,
             public.hrlv_quota_overrides, public.hrlv_admin_log in exclusive mode;

  -- พักค่า claims ไว้แล้วเคลียร์ (transaction-local) ให้ trigger โหมดทดสอบไม่ต้องหา persona ทุกแถว
  -- ตั้ง hrlv.purge = on (transaction-local) ให้ trigger ประวัติยอมให้ลบแถวทดสอบเท่านั้น
  v_claim_sub := current_setting('request.jwt.claim.sub', true);
  v_claims := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('hrlv.purge', 'on', true);

  -- ลูกก่อนแม่: ประวัติ/ไฟล์แนบ (อ้างใบ) -> ใบ -> ปรับสิทธิ์ -> admin_log -> ตัวนับ
  foreach v_table in array array['hrlv_events', 'hrlv_attachments', 'hrlv_requests', 'hrlv_quota_overrides', 'hrlv_admin_log', 'hrlv_doc_counters'] loop
    execute format('delete from public.%I where is_test', v_table);
    get diagnostics v_n = row_count;
    v_deleted := v_deleted + v_n;
  end loop;

  perform set_config('hrlv.purge', 'off', true);
  perform set_config('request.jwt.claim.sub', coalesce(v_claim_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  select coalesce(array_agg(o.name order by o.name), '{}'::text[]) into v_files
  from storage.objects o where o.bucket_id = 'hrlv-test-files';

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (v_admin.id, 'HRLV_SANDBOX_PURGE', 'hrlv_requests', v_admin.id::text,
          jsonb_build_object('deleted', v_deleted, 'is_test', true, 'persona_employee_no', v_persona.employee_no,
                             'files_to_remove', cardinality(v_files)));
  return jsonb_build_object('deleted', v_deleted, 'files', to_jsonb(v_files));
end;
$$;

-- 14. สิทธิ์เรียกฟังก์ชัน: เฉพาะผู้ล็อกอินแล้ว (ภายในตรวจพนักงานและบทบาทซ้ำอีกชั้น) anon เรียกไม่ได้ ------------
do $$
declare
  v_sig text;
begin
  for v_sig in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'app\_hrlv\_%' or p.proname = 'app_sandbox_purge_hrlv')
  loop
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end $$;
