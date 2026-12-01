-- ============================================================================
-- ใบขอสิทธิ์ IT (itar) รอบที่ 1 หลังเจ้าของลองในโหมดทดสอบ (1/12/2026): ชื่อผู้รับสิทธิ์ 4 ช่อง · เสนอ Auth. Name อัตโนมัติ ·
--   ยกเลิกสิทธิ์ทั้งหมดเฉพาะ IT · "สิทธิ์ของฉัน" (อ่านอย่างเดียว)
-- สัญญาสำหรับหน้าเว็บ: docs/itar-contract.md (ส่วน "รอบที่ 1 หลังลองใช้งาน")
--
-- สิ่งที่เปลี่ยน (เจ้าของตัดสินแล้ว)
--   A) ใบขอใหม่ (new) ต้องกรอกชื่อ-นามสกุลไทย และชื่อ-นามสกุลอังกฤษ ครบ 4 ช่อง (บังคับ) · เก็บคอลัมน์ใหม่ใน itar_requests:
--      subject_first_th / subject_last_th / subject_first_en / subject_last_en · ใบประเภทอื่นและใบเก่าเป็น null (ไม่พัง)
--      subject_name_th / subject_name_en เดิมยังคงอยู่ = ประกอบจาก "ชื่อ นามสกุล" ให้ ส่วนอื่นของระบบ (ใบพิมพ์ แจ้งเตือน รายการ) ใช้ต่อได้โดยไม่ต้องแก้
--      ส่ง 4 ช่องผ่าน p_subject เดิมของ app_itar_create: {first_th, last_th, first_en, last_en} (+ employee_id/department_id/division ตามเดิม) ไม่เปลี่ยน signature
--      ข้อบังคับ 4 ช่อง: ตรวจใน app_itar_create + trigger ก่อน INSERT (private.itar_request_insert_guard) + CHECK "ครบทั้ง 4 หรือว่างทั้ง 4"
--      (ไม่ทำ CHECK "new ต้องครบ 4" ตรง ๆ: ใบ new เดิมที่อาจมีในฐานจะ UPDATE สถานะไม่ได้ เพราะ CHECK ตรวจทุกครั้งที่แก้แถว แม้เป็นชนิด NOT VALID)
--      ช่องอังกฤษ: ตัวอักษรอังกฤษ/ช่องว่าง/ขีด/จุดเท่านั้น (ทั้งใน RPC และ CHECK) · ช่องละไม่เกิน 80 ตัวอักษร
--      trigger กันแก้ย้อนหลัง (private.itar_request_guard) ครอบ 4 คอลัมน์ใหม่
--   B) app_itar_suggest_auth_id(p_request_id): เสนอ Auth. Name ให้ใบขอใหม่ตอน IT บันทึกลงทะเบียน (เช็กซ้ำกับทะเบียนจริงของโหมดเดียวกัน รวมคนที่ลาออก)
--      กติกา: ชื่ออังกฤษตัวเล็ก + "." + นามสกุลอังกฤษตัวเล็ก 2 ตัวแรก · ซ้ำ -> 3, 4, ... ตัว · ซ้ำจนหมดนามสกุล -> ต่อท้ายเลข 2, 3, ...
--      ตัดอักขระที่ไม่ใช่ a-z ออกก่อน · ใบเก่าที่ไม่มี 4 ช่อง ใช้ subject_name_en ตัดคำสุดท้ายเป็นนามสกุล · ผู้เรียก = ผู้ที่บันทึกลงทะเบียนได้ (ผู้ดูแลงาน IT + itas_admins)
--      app_itar_apply ไม่ต้องแก้ (ยังรับ p_new_user.auth_id ตามเดิม · ชื่อผู้ใช้ใหม่ดึงจาก subject_name_th/en ที่ประกอบไว้) · ด่านสุดท้ายยังเป็น regex + unique ของ itua_users
--   C) ยกเลิกสิทธิ์ทั้งหมด (revoke_all — ลาออก/ย้าย) ยื่นได้เฉพาะผู้ดูแลงาน IT: app_itar_create + itar_resolve_subject (ใช้ร่วมกับ form_context) ปฏิเสธผู้อื่น
--      ลบข้อยกเว้นของผู้จัดการ/ผู้ช่วยแผนกใน resolve · ปุ่ม "ยกเลิกใบขอสิทธิ์" (ถอนใบตัวเอง app_itar_cancel) ไม่เกี่ยวและไม่เปลี่ยน
--      ผลพลอยได้: ผู้จัดการแผนกไม่มีเหตุต้องค้นหาผู้รับสิทธิ์/ยื่นแทนอีก -> app_itar_search_subjects เหลือเฉพาะผู้ดูแลงาน IT (เดิมเปิดให้ผู้จัดการค้นเพื่อยกเลิกทั้งหมด)
--      และ app_itar_my_role().can_file_for_others = เฉพาะผู้ดูแลงาน IT
--   E) app_itar_my_rights(): พนักงานดูสิทธิ์ปัจจุบันทั้งหมดของตัวเองจากทะเบียน (ผู้ใช้ itua ที่ผูก employee_id กับผู้เรียก ในโหมดเดียวกัน) อ่านอย่างเดียว
--      คืนเฉพาะของตัวเอง ไม่ใช้ id จากผู้เรียก · ใช้ private.itar_subject_rights เดิม (ทะเบียนไม่มีช่องลับ) แล้วตัด user_id ภายในออก · ไม่ผูก = {linked:false}
--      หมายเหตุ: ผู้ใช้ทะเบียนที่นำเข้าจาก Excel 33 คนยังไม่ผูกกับบัญชีพนักงาน (ตั้งใจไว้ตอนนำเข้า) -> "สิทธิ์ของฉัน" ว่างจนกว่า IT จะผูก (ผูกได้ตอน IT บันทึกใบ
--      ด้วย p_link_employee หรือแก้ในทะเบียน)
--   D, F เป็นหน้าเว็บอย่างเดียว (ไม่มีใน migration นี้)
--
-- ฟังก์ชันที่ replace (ทุกตัวเริ่มจากนิยามล่าสุดบน main ณ 1/12/2026 · ไม่มี migration ใดมา replace ต่อจากต้นทาง · ก่อน apply ที่ production
--   เทียบ md5(pg_get_functiondef(oid)) กับต้นทางก่อน)
--   - private.itar_request_guard()                                จาก 20270107010000_itar_access_requests.sql  แก้: เพิ่ม 4 คอลัมน์ชื่อในรายการที่แก้ไม่ได้
--   - private.itar_resolve_subject(public.employees, text, jsonb) จาก 20270107010000_itar_access_requests.sql  แก้: revoke_all เฉพาะ IT + ตัดข้อยกเว้นผู้จัดการแผนก
--   - public.app_itar_create(text, text, jsonb, jsonb)            จาก 20270107010000_itar_access_requests.sql  แก้: 4 ช่องชื่อ (new) + revoke_all เฉพาะ IT
--   - public.app_itar_search_subjects(text)                       จาก 20270107010000_itar_access_requests.sql  แก้: เฉพาะผู้ดูแลงาน IT
--   - public.app_itar_my_role()                                   จาก 20270107010000_itar_access_requests.sql  แก้: can_file_for_others
--   - public.app_itar_get_detail(uuid)                            จาก 20270107010000_itar_access_requests.sql  แก้: subject เพิ่ม first_th/last_th/first_en/last_en
--   ใหม่: private.itar_request_insert_guard(), public.app_itar_suggest_auth_id(uuid), public.app_itar_my_rights()
--   ไม่แตะ: itua_* ทั้งหมด (ไม่มี migration ฝั่งทะเบียนในรอบนี้) · app_itar_apply / apply_context / form_context · private.sandbox_unguarded_tables() (ไม่มีตารางใหม่)
--
-- ลำดับ deploy: หน้าเว็บรุ่นใหม่ทนกรณี RPC ยังไม่มี (ฟอร์มใบขอใหม่ส่ง name_th/name_en แบบเดิมไปด้วย · แท็บ "สิทธิ์ของฉัน" ซ่อนเงียบ ๆ · Auth. Name ไม่เติมให้) จึง merge ก่อนหรือหลัง apply ก็ไม่พัง
--
-- Rollback: create or replace 6 ฟังก์ชันกลับเป็นนิยามของ 20270107010000 · drop function public.app_itar_suggest_auth_id(uuid), public.app_itar_my_rights(), private.itar_request_insert_guard() ·
--   drop trigger itar_requests_insert_guard · drop constraint itar_requests_subject_parts_ck · drop column ทั้ง 4 (ทำได้เฉพาะเมื่อยังไม่มีใบ new ที่ใช้คอลัมน์นี้ ไม่เช่นนั้นข้อมูลชื่อที่แยกไว้จะหาย — ชื่อเต็มยังอยู่ใน subject_name_*)
-- ============================================================================

-- 0. ตรวจข้อมูลอ้างอิง -------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.itar_requests') is null
     or to_regprocedure('public.app_itar_create(text, text, jsonb, jsonb)') is null
     or to_regprocedure('private.itar_resolve_subject(public.employees, text, jsonb)') is null
     or to_regprocedure('private.itar_subject_rights(uuid)') is null then
    raise exception 'ไม่พบโมดูลใบขอสิทธิ์ (itar) กรุณา apply 20270107010000_itar_access_requests.sql ก่อน';
  end if;
  if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'itar_requests' and c.column_name = 'subject_first_th') then
    raise exception 'itar_requests มีคอลัมน์ชื่อ 4 ช่องอยู่แล้ว (migration นี้ถูก apply ไปแล้ว?)';
  end if;
end;
$$;

-- 1. คอลัมน์ชื่อ 4 ช่อง (เฉพาะใบขอใหม่ · ใบเก่า/ประเภทอื่น = null) --------------------------------
alter table public.itar_requests
  add column subject_first_th text check (subject_first_th is null or (btrim(subject_first_th) <> '' and char_length(subject_first_th) <= 80 and subject_first_th !~ '[[:cntrl:]]')),
  add column subject_last_th text check (subject_last_th is null or (btrim(subject_last_th) <> '' and char_length(subject_last_th) <= 80 and subject_last_th !~ '[[:cntrl:]]')),
  add column subject_first_en text check (subject_first_en is null or (char_length(subject_first_en) <= 80 and subject_first_en ~ '^[A-Za-z][A-Za-z .-]*$')),
  add column subject_last_en text check (subject_last_en is null or (char_length(subject_last_en) <= 80 and subject_last_en ~ '^[A-Za-z][A-Za-z .-]*$')),
  -- ครบทั้ง 4 หรือว่างทั้ง 4 (ใบขอใหม่ใบใหม่ต้องครบ — บังคับตอน INSERT โดย trigger ข้างล่างและ app_itar_create)
  add constraint itar_requests_subject_parts_ck check (num_nonnulls(subject_first_th, subject_last_th, subject_first_en, subject_last_en) in (0, 4));
comment on column public.itar_requests.subject_first_th is 'ใบขอใหม่: ชื่อ (ไทย) ของผู้รับสิทธิ์ · ใบเก่า/ประเภทอื่น null · ประกอบเป็น subject_name_th ให้แล้ว';
comment on column public.itar_requests.subject_first_en is 'ใบขอใหม่: ชื่อ (อังกฤษ) ของผู้รับสิทธิ์ ใช้เสนอ Auth. Name · ใบเก่า/ประเภทอื่น null';

-- ใบขอใหม่ที่สร้างหลัง migration นี้ต้องมีชื่อครบ 4 ช่อง (ด่านของฐานข้อมูลอีกชั้น · ไม่กระทบการ UPDATE ใบเดิม)
create or replace function private.itar_request_insert_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.request_type = 'new' and num_nonnulls(new.subject_first_th, new.subject_last_th, new.subject_first_en, new.subject_last_en) <> 4 then
    raise exception 'ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง)' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.itar_request_insert_guard() from public, anon, authenticated;
create trigger itar_requests_insert_guard before insert on public.itar_requests
  for each row execute function private.itar_request_insert_guard();

-- 2. ฟังก์ชันที่ replace -------------------------------------------------------------------------
-- กัน/แก้ใบ: ต้นทาง 20270107010000 · เพิ่ม 4 คอลัมน์ชื่อในรายการที่ห้ามเปลี่ยน
create or replace function private.itar_request_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if private.itar_purge_allowed(old.is_test) then
      return old;
    end if;
    raise exception 'ใบขอสิทธิ์ลบไม่ได้ เปลี่ยนได้แค่สถานะ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  elsif tg_op = 'TRUNCATE' then
    raise exception 'ใบขอสิทธิ์ล้างทั้งตารางไม่ได้ (บันทึกสำหรับ ISO)' using errcode = 'insufficient_privilege';
  end if;

  -- UPDATE: ทุกคอลัมน์ยกเว้นที่ระบุด้านล่างต้องไม่เปลี่ยน
  if (new.id, new.is_test, new.doc_no, new.doc_year, new.doc_seq, new.requester_id, new.request_type, new.reason, new.department_id,
      new.subject_employee_id, new.subject_name_th, new.subject_name_en, new.subject_department_code, new.subject_division, new.created_at,
      new.subject_first_th, new.subject_last_th, new.subject_first_en, new.subject_last_en)
     is distinct from
     (old.id, old.is_test, old.doc_no, old.doc_year, old.doc_seq, old.requester_id, old.request_type, old.reason, old.department_id,
      old.subject_employee_id, old.subject_name_th, old.subject_name_en, old.subject_department_code, old.subject_division, old.created_at,
      old.subject_first_th, old.subject_last_th, old.subject_first_en, old.subject_last_en) then
    raise exception 'ใบขอสิทธิ์แก้ไขเนื้อหาไม่ได้ เปลี่ยนได้แค่สถานะ (ถ้าต้องแก้ ให้ยกเลิกแล้วยื่นใหม่)' using errcode = 'insufficient_privilege';
  end if;

  if new.status is distinct from old.status and not (
       (old.status = 'pending_dept' and new.status in ('pending_it_mgr', 'approved', 'rejected', 'cancelled', 'need_info'))
    or (old.status = 'pending_it_mgr' and new.status in ('approved', 'rejected', 'cancelled', 'need_info'))
    or (old.status = 'approved' and new.status in ('in_progress', 'cancelled', 'need_info'))
    or (old.status = 'in_progress' and new.status in ('awaiting_ack', 'done', 'cancelled', 'need_info'))
    or (old.status = 'awaiting_ack' and new.status = 'done')
    -- need_info = รอผู้ยื่นตอบ: กลับสถานะเดิม (ตรวจต่อด้านล่าง) หรือจบด้วยยกเลิกเท่านั้น (ระหว่างรอคำตอบไม่อนุมัติไม่ได้)
    or (old.status = 'need_info' and new.status in ('pending_dept', 'pending_it_mgr', 'approved', 'in_progress', 'cancelled'))
  ) then
    raise exception 'เปลี่ยนสถานะใบขอสิทธิ์จาก % เป็น % ไม่ได้', old.status, new.status using errcode = 'check_violation';
  end if;

  -- ถามกลับผู้ยื่น: ต้องบันทึกสถานะที่จะกลับไปให้ตรงกับสถานะก่อนถาม · ตอนกลับต้องเป็นสถานะที่บันทึกไว้เท่านั้น (ยกเว้นยกเลิก)
  if new.status = 'need_info' and old.status <> 'need_info' and new.info_return_status is distinct from old.status then
    raise exception 'ถามกลับผู้ยื่นต้องบันทึกสถานะเดิมของใบ (%) ไว้เป็นสถานะที่จะกลับไป', old.status using errcode = 'check_violation';
  end if;
  if old.status = 'need_info' and new.status <> 'need_info'
     and new.status <> 'cancelled' and new.status is distinct from old.info_return_status then
    raise exception 'ใบที่รอผู้ยื่นตอบกลับได้เฉพาะสถานะเดิมก่อนถาม (%) เท่านั้น', old.info_return_status using errcode = 'check_violation';
  end if;
  if new.status = old.status and new.info_return_status is distinct from old.info_return_status then
    raise exception 'แก้สถานะที่ใบจะกลับไปไม่ได้' using errcode = 'check_violation';
  end if;

  -- ผลการบันทึกลงทะเบียน: ตั้งได้ครั้งเดียว (null -> ค่า) พร้อมออกจาก in_progress ไป awaiting_ack/done เท่านั้น
  if new.applied_summary is distinct from old.applied_summary
     or new.subject_user_id is distinct from old.subject_user_id then
    if not (old.status = 'in_progress' and new.status in ('awaiting_ack', 'done')
            and old.applied_summary is null and (old.subject_user_id is null or new.subject_user_id = old.subject_user_id)) then
      raise exception 'แก้ผลการบันทึกลงทะเบียนหรือผู้ใช้ที่ผูกกับใบไม่ได้ (ตั้งได้ครั้งเดียวตอน IT บันทึกลงทะเบียน)' using errcode = 'insufficient_privilege';
    end if;
  end if;
  -- ออกจาก in_progress ไป awaiting_ack/done ได้ก็ต่อเมื่อมีเหตุการณ์ applied ของใบนี้แล้ว · ไป done จาก awaiting_ack ต้องมี acknowledged
  if old.status = 'in_progress' and new.status in ('awaiting_ack', 'done') and not exists (
       select 1 from public.itar_events e where e.request_id = old.id and e.action = 'applied') then
    raise exception 'ต้องบันทึกลงทะเบียน (applied) ก่อนเปลี่ยนสถานะเป็น %', new.status using errcode = 'check_violation';
  end if;
  if old.status = 'awaiting_ack' and new.status = 'done' and not exists (
       select 1 from public.itar_events e where e.request_id = old.id and e.action = 'acknowledged') then
    raise exception 'ต้องมีการรับทราบ (acknowledged) ก่อนจบใบ' using errcode = 'check_violation';
  end if;

  -- หลังบันทึกลงทะเบียนแล้วยกเลิกไม่ได้ (สิทธิ์เปลี่ยนไปแล้ว ต้องยื่นใบใหม่เพื่อย้อน)
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' and exists (
       select 1 from public.itar_events e where e.request_id = old.id and e.action = 'applied') then
    raise exception 'ใบนี้ IT บันทึกสิทธิ์ลงทะเบียนแล้ว ยกเลิกไม่ได้ (ต้องยื่นใบใหม่เพื่อย้อนสิทธิ์)' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.itar_request_guard() from public, anon, authenticated;

-- หาผู้รับสิทธิ์ + ตรวจว่าผู้ยื่นยื่นให้ได้: ต้นทาง 20270107010000 · ยกเลิกทั้งหมดเฉพาะ IT · ผู้จัดการแผนกยื่นแทนไม่ได้อีก
create or replace function private.itar_resolve_subject(
  p_actor public.employees, p_type text, p_subject jsonb,
  out o_employee_id uuid, out o_user_id uuid, out o_name_th text, out o_name_en text,
  out o_department_id uuid, out o_department_code text, out o_division text)
returns record
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_subject jsonb := coalesce(p_subject, '{}'::jsonb);
  v_is_admin boolean := private.itar_is_it_admin(p_actor.id);
  v_emp_id uuid;
  v_user_id uuid;
  v_emp public.employees%rowtype;
  v_user public.itua_users%rowtype;
  v_linked public.itua_users%rowtype;
  v_dept public.departments%rowtype;
  v_name_th text;
  v_name_en text;
  v_division text;
  v_dept_param uuid;
begin
  -- ยกเลิกสิทธิ์ทั้งหมด (ลาออก/ย้าย) ยื่นได้เฉพาะผู้ดูแลงาน IT (เจ้าของสั่ง 1/12/2026) · ผู้จัดการแผนกไม่มีข้อยกเว้นอีกต่อไป
  if p_type = 'revoke_all' and not v_is_admin then
    raise exception 'ยกเลิกสิทธิ์ทั้งหมด (ลาออก/ย้าย) ยื่นได้เฉพาะผู้ดูแลงาน IT เท่านั้น' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(v_subject) <> 'object' then
    raise exception 'ข้อมูลผู้รับสิทธิ์ต้องเป็นรูปแบบ {ช่อง: ค่า}' using errcode = 'check_violation';
  end if;
  begin
    v_emp_id := nullif(btrim(coalesce(v_subject ->> 'employee_id', '')), '')::uuid;
    v_user_id := nullif(btrim(coalesce(v_subject ->> 'user_id', '')), '')::uuid;
    v_dept_param := nullif(btrim(coalesce(v_subject ->> 'department_id', '')), '')::uuid;
  exception when others then
    raise exception 'รหัสผู้รับสิทธิ์หรือแผนกไม่ถูกต้อง' using errcode = 'check_violation';
  end;
  v_name_th := private.itar_clean(v_subject ->> 'name_th');
  v_name_en := private.itar_clean(v_subject ->> 'name_en');
  v_division := private.itar_clean(v_subject ->> 'division');
  if v_name_th is not null and (char_length(v_name_th) > 200 or v_name_th ~ '[[:cntrl:]]') then
    raise exception 'ชื่อ (ไทย) ของผู้รับสิทธิ์ต้องไม่เกิน 200 ตัวอักษรและไม่มีอักขระควบคุม' using errcode = 'check_violation';
  end if;
  if v_name_en is not null and (char_length(v_name_en) > 200 or v_name_en ~ '[[:cntrl:]]') then
    raise exception 'ชื่อ (อังกฤษ) ของผู้รับสิทธิ์ต้องไม่เกิน 200 ตัวอักษรและไม่มีอักขระควบคุม' using errcode = 'check_violation';
  end if;
  if v_division is not null and v_division not in ('office', 'factory', 'manager', 'office_indesign') then
    raise exception 'ฝ่ายต้องเป็น สำนักงาน โรงงาน ผู้จัดการ หรือ สำนักงาน (InDesign)' using errcode = 'check_violation';
  end if;

  -- ไม่ระบุอะไรเลย = ตัวผู้ยื่นเอง
  if v_emp_id is null and v_user_id is null and v_name_th is null and v_name_en is null then
    v_emp_id := p_actor.id;
  end if;

  if v_user_id is not null then
    select * into v_user from public.itua_users u where u.id = v_user_id and u.is_test = p_actor.is_test;
    if v_user.id is null then
      raise exception 'ไม่พบผู้ใช้นี้ในทะเบียนสิทธิ์' using errcode = 'check_violation';
    end if;
    -- ผู้ใช้ทะเบียนที่ผูกกับพนักงานแล้ว = ใช้พนักงานคนนั้นเป็นผู้รับสิทธิ์ (เพื่อรับทราบในเว็บได้)
    if v_user.employee_id is not null then
      if v_emp_id is not null and v_emp_id <> v_user.employee_id then
        raise exception 'ผู้ใช้ในทะเบียนนี้ผูกกับพนักงานคนอื่นอยู่' using errcode = 'check_violation';
      end if;
      v_emp_id := v_user.employee_id;
    end if;
  end if;

  if v_emp_id is not null then
    select * into v_emp from public.employees e where e.id = v_emp_id and e.is_test = p_actor.is_test and e.deleted_at is null;
    if v_emp.id is null then
      raise exception 'ไม่พบพนักงานที่จะรับสิทธิ์' using errcode = 'check_violation';
    end if;
    if v_emp.id <> p_actor.id and not v_is_admin then
      raise exception 'ยื่นใบขอสิทธิ์แทนผู้อื่นได้เฉพาะผู้ดูแลงาน IT' using errcode = 'insufficient_privilege';
    end if;
    select * into v_linked from public.itua_users u where u.employee_id = v_emp.id and u.is_test = p_actor.is_test;
    if v_user.id is not null and v_linked.id is not null and v_linked.id <> v_user.id then
      raise exception 'พนักงานคนนี้ผูกกับผู้ใช้อื่นในทะเบียนสิทธิ์แล้ว' using errcode = 'check_violation';
    end if;
    if v_user.id is null then
      v_user := v_linked;
    elsif v_user.employee_id is null and not v_is_admin then
      -- ผู้ใช้ทะเบียนที่ยังไม่ผูกกับพนักงาน: เฉพาะผู้ดูแลงาน IT ที่จับคู่กับพนักงานให้ได้ (กันผูกข้ามคน)
      raise exception 'เฉพาะผู้ดูแลงาน IT ที่ผูกพนักงานกับผู้ใช้ในทะเบียนสิทธิ์ได้' using errcode = 'insufficient_privilege';
    end if;
    select * into v_dept from public.departments d where d.id = v_emp.department_id;
    v_name_th := v_emp.first_name || ' ' || v_emp.last_name;
    v_name_en := coalesce(v_user.name_en, v_name_en);
  else
    -- ไม่มีบัญชีพนักงาน: ยื่นได้เฉพาะผู้ดูแลงาน IT (ทุกประเภท)
    if v_user.id is not null then
      select * into v_dept from public.departments d where upper(d.code) = upper(v_user.department_code);
    end if;
    if not v_is_admin then
      raise exception 'ยื่นใบขอสิทธิ์ให้คนที่ไม่มีบัญชีได้เฉพาะผู้ดูแลงาน IT' using errcode = 'insufficient_privilege';
    end if;
    if v_user.id is not null then
      v_name_th := v_user.name_th;
      v_name_en := v_user.name_en;
    end if;
    if v_dept.id is null then
      select * into v_dept from public.departments d where d.id = v_dept_param;
      if v_dept.id is null then
        raise exception 'กรุณาเลือกแผนกของผู้รับสิทธิ์' using errcode = 'check_violation';
      end if;
    end if;
    if v_name_th is null and v_name_en is null then
      raise exception 'กรุณาระบุชื่อผู้รับสิทธิ์ (ไทยหรืออังกฤษอย่างน้อยหนึ่ง)' using errcode = 'check_violation';
    end if;
  end if;

  if not v_dept.is_active then
    raise exception 'แผนกของผู้รับสิทธิ์ถูกปิดใช้งาน กรุณาติดต่อ IT' using errcode = 'check_violation';
  end if;
  if p_type = 'new' and v_user.id is not null then
    raise exception 'ผู้ใช้นี้มีอยู่ในทะเบียนสิทธิ์แล้ว กรุณาเลือกประเภท "เปลี่ยนแปลง" แทน' using errcode = 'check_violation';
  end if;
  if p_type <> 'new' and v_user.id is not null and v_user.status <> 'active' then
    raise exception 'ผู้ใช้นี้ลาออกแล้วในทะเบียนสิทธิ์ ไม่สามารถขอเปลี่ยนแปลงหรือยกเลิกสิทธิ์ได้' using errcode = 'check_violation';
  end if;
  v_division := coalesce(v_user.division, v_division);
  if p_type = 'new' and v_division is null then
    raise exception 'กรุณาเลือกฝ่ายของผู้ใช้ใหม่ (สำนักงาน โรงงาน ผู้จัดการ หรือ สำนักงาน InDesign)' using errcode = 'check_violation';
  end if;

  o_employee_id := v_emp.id;
  o_user_id := v_user.id;
  o_name_th := v_name_th;
  o_name_en := v_name_en;
  o_department_id := v_dept.id;
  o_department_code := coalesce(v_user.department_code, v_dept.code);
  o_division := v_division;
end;
$$;

-- ยื่นใบขอสิทธิ์: ต้นทาง 20270107010000 · ใบขอใหม่รับชื่อ 4 ช่องใน p_subject {first_th,last_th,first_en,last_en} · ยกเลิกทั้งหมดเฉพาะ IT
create or replace function public.app_itar_create(
  p_request_type text,
  p_reason text,
  p_items jsonb default '[]'::jsonb,
  p_subject jsonb default null
)
returns table(id uuid, doc_no text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_type text := private.itar_clean(p_request_type);
  v_reason text := private.itar_clean(p_reason);
  v_subj record;
  -- ผู้รับสิทธิ์ที่ส่งเข้า resolve (ใบขอใหม่ประกอบชื่อไทย/อังกฤษจาก 4 ช่องให้) + ชื่อ 4 ช่องของใบขอใหม่
  v_subject_in jsonb := coalesce(p_subject, '{}'::jsonb);
  v_first_th text;
  v_last_th text;
  v_first_en text;
  v_last_en text;
  v_name_th text;
  v_name_en text;
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_el jsonb;
  v_ord integer := 0;
  v_norm jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_key text;
  v_known boolean;
  v_kind text;
  v_target text;
  v_from text;
  v_to text;
  v_note text;
  v_email_kind text;
  v_folder public.itua_folders%rowtype;
  v_program public.itua_programs%rowtype;
  v_cur_level text;
  v_cur_exists boolean;
  v_cur_internet boolean;
  v_label text;
  v_user public.itua_users%rowtype;
  v_dept_is_it boolean;
  v_actor_is_dept_role boolean;
  v_has_dept_approvers boolean;
  v_status text;
  v_doc_year integer;
  v_doc_seq integer;
  v_doc_no text;
  v_request_id uuid;
  v_item jsonb;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();

  if v_type is null or v_type not in ('new', 'change', 'revoke_all') then
    raise exception 'กรุณาเลือกประเภทคำขอ (ขอใหม่ เปลี่ยนแปลง หรือยกเลิกทั้งหมด)' using errcode = 'check_violation';
  end if;
  if v_reason is null then
    raise exception 'กรุณาระบุเหตุผลที่ขอ' using errcode = 'check_violation';
  end if;
  if char_length(v_reason) > 2000 then
    raise exception 'เหตุผลต้องไม่เกิน 2,000 ตัวอักษร' using errcode = 'check_violation';
  end if;

  if v_type = 'revoke_all' and not private.itar_is_it_admin(v_actor.id) then
    raise exception 'ยกเลิกสิทธิ์ทั้งหมด (ลาออก/ย้าย) ยื่นได้เฉพาะผู้ดูแลงาน IT เท่านั้น' using errcode = 'insufficient_privilege';
  end if;

  -- ใบขอใหม่: ต้องระบุ ชื่อ-นามสกุลไทย และ ชื่อ-นามสกุลอังกฤษ ครบ 4 ช่อง (ใช้สร้างชื่อบัญชีผู้ใช้ Auth. Name ตอน IT บันทึกลงทะเบียน)
  --   ช่องอังกฤษใช้ได้เฉพาะตัวอักษรอังกฤษ ช่องว่าง ขีด (-) จุด (.) · ประกอบเป็นชื่อเต็มลง subject_name_th / subject_name_en เหมือนเดิม ส่วนอื่นของระบบจึงไม่ต้องรู้จัก 4 ช่อง
  if v_type = 'new' then
    if jsonb_typeof(v_subject_in) <> 'object' then
      raise exception 'ข้อมูลผู้รับสิทธิ์ต้องเป็นรูปแบบ {ช่อง: ค่า}' using errcode = 'check_violation';
    end if;
    v_first_th := private.itar_clean(regexp_replace(coalesce(v_subject_in ->> 'first_th', ''), '\s+', ' ', 'g'));
    v_last_th := private.itar_clean(regexp_replace(coalesce(v_subject_in ->> 'last_th', ''), '\s+', ' ', 'g'));
    v_first_en := private.itar_clean(regexp_replace(coalesce(v_subject_in ->> 'first_en', ''), '\s+', ' ', 'g'));
    v_last_en := private.itar_clean(regexp_replace(coalesce(v_subject_in ->> 'last_en', ''), '\s+', ' ', 'g'));
    if v_first_th is null or v_last_th is null or v_first_en is null or v_last_en is null then
      raise exception 'ใบขอสิทธิ์ใหม่ต้องกรอกชื่อและนามสกุลให้ครบทั้งภาษาไทยและภาษาอังกฤษ (4 ช่อง) เพื่อใช้สร้างชื่อบัญชีผู้ใช้' using errcode = 'check_violation';
    end if;
    if char_length(v_first_th) > 80 or char_length(v_last_th) > 80 or char_length(v_first_en) > 80 or char_length(v_last_en) > 80
       or v_first_th ~ '[[:cntrl:]]' or v_last_th ~ '[[:cntrl:]]' then
      raise exception 'ชื่อและนามสกุลต้องไม่เกิน 80 ตัวอักษรต่อช่อง และไม่มีอักขระควบคุม' using errcode = 'check_violation';
    end if;
    if v_first_en !~ '^[A-Za-z][A-Za-z .-]*$' or v_last_en !~ '^[A-Za-z][A-Za-z .-]*$' then
      raise exception 'ชื่อและนามสกุลภาษาอังกฤษใช้ได้เฉพาะตัวอักษรอังกฤษ ช่องว่าง ขีด (-) และจุด (.)' using errcode = 'check_violation';
    end if;
    v_subject_in := v_subject_in || jsonb_build_object('name_th', v_first_th || ' ' || v_last_th, 'name_en', v_first_en || ' ' || v_last_en);
  end if;

  select * into v_subj from private.itar_resolve_subject(v_actor, v_type, v_subject_in);
  v_name_th := v_subj.o_name_th;
  v_name_en := v_subj.o_name_en;
  if v_type = 'new' then
    -- ชื่อที่ผู้ยื่นพิมพ์เป็นต้นทางของชื่อในทะเบียน (แม้ผู้รับสิทธิ์มีบัญชีพนักงานอยู่แล้ว)
    v_name_th := v_first_th || ' ' || v_last_th;
    v_name_en := v_first_en || ' ' || v_last_en;
  end if;
  -- ผู้รับสิทธิ์ที่ผูกทะเบียนแล้ว: รู้ค่าปัจจุบัน -> เทียบ from ได้ · ขอใหม่: ไม่มีสิทธิ์อะไรเลย (ค่าเดิม = ว่าง/ไม่มี)
  v_known := v_subj.o_user_id is not null or v_type = 'new';
  if v_subj.o_user_id is not null then
    select * into v_user from public.itua_users u where u.id = v_subj.o_user_id;
  end if;

  -- ตรวจรายการที่ขอ -> สร้างรายการแบบ normalize (v_norm) ยังไม่เขียนข้อมูล
  if jsonb_typeof(v_items) is distinct from 'array' then
    raise exception 'รายการสิทธิ์ที่ขอต้องเป็นรูปแบบ array' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(v_items) > 80 then
    raise exception 'ขอสิทธิ์ได้ครั้งละไม่เกิน 80 รายการ' using errcode = 'check_violation';
  end if;
  if v_type = 'revoke_all' and jsonb_array_length(v_items) > 0 then
    raise exception 'ประเภทยกเลิกสิทธิ์ทั้งหมดไม่ต้องระบุรายการสิทธิ์ (ระบบถอดสิทธิ์ทั้งหมดของผู้ใช้ให้)' using errcode = 'check_violation';
  end if;
  if v_type <> 'revoke_all' and jsonb_array_length(v_items) = 0 then
    raise exception 'กรุณาเลือกสิทธิ์ที่ต้องการอย่างน้อยหนึ่งรายการ' using errcode = 'check_violation';
  end if;

  for v_el in select e.value from jsonb_array_elements(v_items) e loop
    v_ord := v_ord + 1;
    if jsonb_typeof(v_el) <> 'object' then
      raise exception 'รายการที่ % ต้องเป็นรูปแบบ {ช่อง: ค่า}', v_ord using errcode = 'check_violation';
    end if;
    v_kind := private.itar_clean(v_el ->> 'kind');
    v_note := private.itar_clean(v_el ->> 'note');
    if v_note is not null and (char_length(v_note) > 500 or v_note ~ '[[:cntrl:]]') then
      raise exception 'รายการที่ %: หมายเหตุต้องไม่เกิน 500 ตัวอักษรและไม่มีอักขระควบคุม', v_ord using errcode = 'check_violation';
    end if;
    v_target := null;
    v_from := null;
    v_to := null;
    v_email_kind := null;

    if v_kind = 'folder' then
      v_target := upper(private.itar_clean(v_el ->> 'target'));
      v_label := 'โฟลเดอร์ ' || coalesce(v_target, '?');
      if v_target is null then
        raise exception 'รายการที่ %: กรุณาระบุรหัสโฟลเดอร์', v_ord using errcode = 'check_violation';
      end if;
      select * into v_folder from public.itua_folders f where f.is_test = v_actor.is_test and f.code = v_target;
      if v_folder.id is null then
        raise exception 'ไม่พบโฟลเดอร์ %', v_target using errcode = 'check_violation';
      end if;
      if not (v_el ? 'to') or jsonb_typeof(v_el -> 'to') not in ('null', 'string')
         or (jsonb_typeof(v_el -> 'to') = 'string' and (v_el ->> 'to') not in ('R', 'F')) then
        raise exception '%: สิทธิ์ที่ขอ (to) ต้องเป็น R, F หรือ null (ไม่มีสิทธิ์)', v_label using errcode = 'check_violation';
      end if;
      v_to := case when jsonb_typeof(v_el -> 'to') = 'string' then v_el ->> 'to' end;
      if v_to is not null and not v_folder.is_active then
        raise exception '%: โฟลเดอร์ปิดการใช้งานอยู่ ขอสิทธิ์ไม่ได้', v_label using errcode = 'check_violation';
      end if;
      if v_type = 'new' and v_to is null then
        raise exception '%: ขอสิทธิ์ใหม่เพิ่มสิทธิ์ได้อย่างเดียว', v_label using errcode = 'check_violation';
      end if;
      if v_known and v_type <> 'new' then
        if not (v_el ? 'from') or jsonb_typeof(v_el -> 'from') not in ('null', 'string')
           or (jsonb_typeof(v_el -> 'from') = 'string' and (v_el ->> 'from') not in ('R', 'F')) then
          raise exception '%: สิทธิ์ปัจจุบัน (from) ต้องเป็น R, F หรือ null (ไม่มีสิทธิ์)', v_label using errcode = 'check_violation';
        end if;
        v_from := case when jsonb_typeof(v_el -> 'from') = 'string' then v_el ->> 'from' end;
        select g.level into v_cur_level from public.itua_folder_grants g where g.user_id = v_subj.o_user_id and g.folder_id = v_folder.id;
        if v_cur_level is distinct from v_from then
          raise exception '%: สิทธิ์ปัจจุบันไม่ตรงกับที่หน้าจอเห็น (ถูกแก้ไปแล้ว) กรุณาโหลดข้อมูลล่าสุดแล้วลองใหม่', v_label using errcode = '40001';
        end if;
      end if;
      if v_known and v_from is not distinct from v_to then
        raise exception '%: สิทธิ์ที่ขอเหมือนเดิม ไม่มีการเปลี่ยนแปลง', v_label using errcode = 'check_violation';
      end if;
      v_key := 'folder:' || v_target;

    elsif v_kind = 'internet' then
      v_label := 'อินเทอร์เน็ต';
      if not (v_el ? 'to') or jsonb_typeof(v_el -> 'to') <> 'boolean' then
        raise exception '%: สิทธิ์ที่ขอ (to) ต้องเป็น true หรือ false', v_label using errcode = 'check_violation';
      end if;
      v_to := (v_el ->> 'to');
      if v_type = 'new' and v_to <> 'true' then
        raise exception '%: ขอสิทธิ์ใหม่เพิ่มสิทธิ์ได้อย่างเดียว', v_label using errcode = 'check_violation';
      end if;
      if v_known then
        if v_type = 'new' then
          v_from := 'false';
        else
          if not (v_el ? 'from') or jsonb_typeof(v_el -> 'from') <> 'boolean' then
            raise exception '%: สิทธิ์ปัจจุบัน (from) ต้องเป็น true หรือ false', v_label using errcode = 'check_violation';
          end if;
          v_from := (v_el ->> 'from');
          select u.internet into v_cur_internet from public.itua_users u where u.id = v_subj.o_user_id;
          if v_cur_internet::text <> v_from then
            raise exception '%: สิทธิ์ปัจจุบันไม่ตรงกับที่หน้าจอเห็น (ถูกแก้ไปแล้ว) กรุณาโหลดข้อมูลล่าสุดแล้วลองใหม่', v_label using errcode = '40001';
          end if;
        end if;
        if v_from = v_to then
          raise exception '%: สิทธิ์ที่ขอเหมือนเดิม ไม่มีการเปลี่ยนแปลง', v_label using errcode = 'check_violation';
        end if;
      end if;
      -- ขอเพิ่มอินเทอร์เน็ตต้องบอกเหตุผล (ตามฟอร์ม)
      if v_to = 'true' and v_note is null then
        raise exception 'กรุณาระบุเหตุผลที่ขอใช้อินเทอร์เน็ต' using errcode = 'check_violation';
      end if;
      v_key := 'internet:';

    elsif v_kind = 'program' then
      v_target := upper(private.itar_clean(v_el ->> 'target'));
      v_label := 'โปรแกรม ' || coalesce(v_target, '?');
      if v_target is null then
        raise exception 'รายการที่ %: กรุณาระบุรหัสโปรแกรม', v_ord using errcode = 'check_violation';
      end if;
      select * into v_program from public.itua_programs p where p.is_test = v_actor.is_test and p.code = v_target;
      if v_program.id is null then
        raise exception 'ไม่พบโปรแกรม %', v_target using errcode = 'check_violation';
      end if;
      if not (v_el ? 'to') or jsonb_typeof(v_el -> 'to') <> 'boolean' then
        raise exception '%: สิทธิ์ที่ขอ (to) ต้องเป็น true หรือ false', v_label using errcode = 'check_violation';
      end if;
      v_to := (v_el ->> 'to');
      if v_to = 'true' and not v_program.is_active then
        raise exception '%: โปรแกรมปิดการใช้งานอยู่ ขอสิทธิ์ไม่ได้', v_label using errcode = 'check_violation';
      end if;
      if v_type = 'new' and v_to <> 'true' then
        raise exception '%: ขอสิทธิ์ใหม่เพิ่มสิทธิ์ได้อย่างเดียว', v_label using errcode = 'check_violation';
      end if;
      if v_to = 'true' and v_program.code = 'OTHER' and v_note is null then
        raise exception '%: ต้องระบุว่าเป็นโปรแกรมอะไร', v_label using errcode = 'check_violation';
      end if;
      if v_known then
        if v_type = 'new' then
          v_from := 'false';
        else
          if not (v_el ? 'from') or jsonb_typeof(v_el -> 'from') <> 'boolean' then
            raise exception '%: สิทธิ์ปัจจุบัน (from) ต้องเป็น true หรือ false', v_label using errcode = 'check_violation';
          end if;
          v_from := (v_el ->> 'from');
          select exists (select 1 from public.itua_program_grants g where g.user_id = v_subj.o_user_id and g.program_id = v_program.id) into v_cur_exists;
          if v_cur_exists::text <> v_from then
            raise exception '%: สิทธิ์ปัจจุบันไม่ตรงกับที่หน้าจอเห็น (ถูกแก้ไปแล้ว) กรุณาโหลดข้อมูลล่าสุดแล้วลองใหม่', v_label using errcode = '40001';
          end if;
        end if;
        if v_from = v_to then
          raise exception '%: สิทธิ์ที่ขอเหมือนเดิม ไม่มีการเปลี่ยนแปลง', v_label using errcode = 'check_violation';
        end if;
      end if;
      v_key := 'program:' || v_target;

    elsif v_kind = 'email' then
      v_target := lower(private.itar_clean(v_el ->> 'target'));
      v_label := 'อีเมล ' || coalesce(v_target, '?');
      if v_target is null or char_length(v_target) > 200 or v_target !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        raise exception 'รายการที่ %: รูปแบบอีเมลไม่ถูกต้อง', v_ord using errcode = 'check_violation';
      end if;
      v_to := private.itar_clean(v_el ->> 'to');
      if v_to is null or v_to not in ('add', 'close') then
        raise exception '%: ต้องระบุ to เป็น add (ขออีเมลใหม่) หรือ close (ปิดอีเมล)', v_label using errcode = 'check_violation';
      end if;
      if v_type = 'new' and v_to <> 'add' then
        raise exception '%: ขอสิทธิ์ใหม่เพิ่มสิทธิ์ได้อย่างเดียว', v_label using errcode = 'check_violation';
      end if;
      if v_to = 'add' then
        v_email_kind := coalesce(private.itar_clean(v_el ->> 'email_kind'), 'extra');
        if v_email_kind not in ('internal', 'extra') then
          raise exception '%: ชนิดอีเมลต้องเป็น internal (อีเมลภายใน) หรือ extra (อื่น ๆ)', v_label using errcode = 'check_violation';
        end if;
        -- กันเดาว่าอีเมลใดมีในทะเบียน: พนักงานทั่วไปเช็กได้เฉพาะอีเมลของผู้รับสิทธิ์เอง · ผู้ดูแลงาน IT เช็กทั้งทะเบียน (ตอน apply เช็กทั้งทะเบียนอีกครั้งเสมอ)
        if exists (select 1 from public.itua_emails m
                   where m.is_test = v_actor.is_test and m.address = v_target and m.status = 'active'
                     and (private.itar_is_it_admin(v_actor.id) or m.user_id is not distinct from v_subj.o_user_id)) then
          raise exception '%: ที่อยู่นี้ถูกใช้งานอยู่ในทะเบียนแล้ว', v_label using errcode = 'check_violation';
        end if;
        if v_email_kind = 'internal' and v_subj.o_user_id is not null and exists (
             select 1 from public.itua_emails m where m.user_id = v_subj.o_user_id and m.kind = 'internal' and m.status = 'active') then
          raise exception '%: ผู้ใช้นี้มีอีเมลภายในที่ใช้งานอยู่แล้ว (มีได้ 1 ที่อยู่)', v_label using errcode = 'check_violation';
        end if;
      elsif v_subj.o_user_id is not null and not exists (
             select 1 from public.itua_emails m where m.user_id = v_subj.o_user_id and m.address = v_target and m.status = 'active') then
        raise exception '%: ไม่พบอีเมลนี้ที่ใช้งานอยู่ของผู้ใช้', v_label using errcode = 'check_violation';
      end if;
      v_key := 'email:' || v_target;

    else
      raise exception 'รายการที่ %: kind ต้องเป็น folder, internet, program หรือ email', v_ord using errcode = 'check_violation';
    end if;

    if v_key = any (v_seen) then
      raise exception '% ซ้ำกันในรายการเดียวกัน', v_label using errcode = 'check_violation';
    end if;
    v_seen := v_seen || v_key;
    v_norm := v_norm || jsonb_build_array(jsonb_build_object(
      'line_no', v_ord, 'kind', v_kind, 'target', v_target, 'from_known', v_known,
      'from_value', v_from, 'to_value', v_to, 'note', v_note, 'email_kind', v_email_kind));
  end loop;

  -- เลือกเส้นทางอนุมัติ (กติกาเดียวกับ itwo/itrp · แผนก = แผนกของผู้รับสิทธิ์)
  v_dept_is_it := private.itar_is_it_department(v_subj.o_department_id);
  v_actor_is_dept_role := private.itar_is_dept_approver(v_actor.id, v_subj.o_department_id, v_actor.is_test);
  v_has_dept_approvers := exists (
    select 1 from private.itar_dept_approvers(v_subj.o_department_id, v_actor.is_test) a(id)
    where a.id <> v_actor.id and a.id is distinct from v_subj.o_employee_id);

  -- ต้องมีผู้อนุมัติขั้น IT ที่อนุมัติใบนี้ได้จริงอย่างน้อย 1 คน ไม่เช่นนั้นใบจะค้างถาวร (ตัวอย่าง: ผู้ยื่นเป็นผู้อนุมัติขั้น IT และผู้รับสิทธิ์เป็นหัวหน้า IT คนเดียวที่ใช้งานอยู่
  -- หรือกลับกัน) -> ปฏิเสธตั้งแต่ยื่นพร้อมบอกทางออก · ตรวจก่อนออกเลขที่เอกสาร จึงไม่เปลือง/ไม่ทิ้งใบค้าง
  if not private.itar_it_stage_has_approver(v_actor.is_test, v_actor.id, v_subj.o_employee_id) then
    raise exception 'ใบนี้ไม่มีผู้อนุมัติขั้น IT ที่อนุมัติได้ (ไม่มีผู้อนุมัติที่ใช้งานอยู่ หรือผู้อนุมัติเป็นผู้ยื่นหรือผู้รับสิทธิ์ของใบนี้เอง) กรุณาให้ผู้ดูแลงาน IT คนอื่นยื่นแทน หรือติดต่อหัวหน้า IT' using errcode = 'check_violation';
  end if;
  if v_dept_is_it then
    -- ผู้รับสิทธิ์อยู่แผนก IT: ผู้อนุมัติขั้น IT กดครั้งเดียวนับทั้งสองขั้น (บันทึกตอนอนุมัติ)
    v_status := 'pending_it_mgr';
  elsif v_actor_is_dept_role then
    -- ผู้ยื่นเป็นผู้จัดการ/ผู้ช่วยของแผนกผู้รับสิทธิ์: ข้ามขั้นแผนก (บันทึก dept_approved ด้านล่าง)
    v_status := 'pending_it_mgr';
  elsif not v_has_dept_approvers then
    -- แผนกไม่มีผู้จัดการ/ผู้ช่วย: ส่งให้ผู้อนุมัติขั้น IT กดครั้งเดียวนับทั้งสองขั้น
    v_status := 'pending_it_mgr';
  else
    v_status := 'pending_dept';
  end if;

  -- เลขที่เอกสาร: ล็อกแถวตัวนับของปีนั้นจนจบ transaction จึงไม่ซ้ำแม้กดพร้อมกัน
  select n.year_ce, n.seq_no, n.doc_no
    into v_doc_year, v_doc_seq, v_doc_no
  from private.itar_next_doc_no(v_actor.is_test) n;

  insert into public.itar_requests as rq (
    is_test, doc_no, doc_year, doc_seq, requester_id, request_type, reason, department_id,
    subject_employee_id, subject_user_id, subject_name_th, subject_name_en, subject_department_code, subject_division, status,
    subject_first_th, subject_last_th, subject_first_en, subject_last_en
  ) values (
    v_actor.is_test, v_doc_no, v_doc_year, v_doc_seq, v_actor.id, v_type, v_reason, v_subj.o_department_id,
    v_subj.o_employee_id, v_subj.o_user_id, v_name_th, v_name_en, v_subj.o_department_code, v_subj.o_division, v_status,
    v_first_th, v_last_th, v_first_en, v_last_en
  ) returning rq.id into v_request_id;

  for v_item in select e.value from jsonb_array_elements(v_norm) e loop
    insert into public.itar_request_items (is_test, request_id, line_no, kind, target, from_known, from_value, to_value, note, email_kind)
    values (v_actor.is_test, v_request_id, (v_item ->> 'line_no')::smallint, v_item ->> 'kind', v_item ->> 'target',
            (v_item ->> 'from_known')::boolean, v_item ->> 'from_value', v_item ->> 'to_value', v_item ->> 'note', v_item ->> 'email_kind');
  end loop;

  -- ประวัติ ISO (ลำดับ: created ก่อน แล้วจึง dept_approved)
  insert into public.itar_events (is_test, request_id, actor_id, action, reason)
  values (
    v_actor.is_test, v_request_id, v_actor.id, 'created',
    case when not v_dept_is_it and not v_actor_is_dept_role and not v_has_dept_approvers
         then 'แผนกของผู้รับสิทธิ์ไม่มีผู้จัดการหรือผู้ช่วยผู้จัดการ ส่งให้ผู้อนุมัติขั้น IT อนุมัติครั้งเดียวนับเป็นทั้งสองขั้น'
    end);

  if v_actor_is_dept_role and not v_dept_is_it then
    insert into public.itar_events (is_test, request_id, actor_id, action, reason)
    values (v_actor.is_test, v_request_id, v_actor.id, 'dept_approved', 'ผู้ยื่นเป็นผู้จัดการ/ผู้ช่วยผู้จัดการแผนกของผู้รับสิทธิ์ อนุมัติในตัวเมื่อยื่นใบขอสิทธิ์');
  end if;

  id := v_request_id;
  doc_no := v_doc_no;
  return next;
end;
$$;

-- ค้นหาผู้รับสิทธิ์: ต้นทาง 20270107010000 · เหลือเฉพาะผู้ดูแลงาน IT (ผู้จัดการแผนกไม่ต้องยื่นแทนใครแล้ว)
create or replace function public.app_itar_search_subjects(p_search text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_q text := lower(coalesce(private.itar_clean(p_search), ''));
  v_is_admin boolean;
  v_is_register_admin boolean;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  v_is_admin := private.itar_is_it_admin(v_actor.id);
  v_is_register_admin := private.itar_is_itas_admin(v_actor.id, v_actor.is_test);
  if not v_is_admin then
    raise exception 'เฉพาะผู้ดูแลงาน IT เท่านั้นที่ค้นหาผู้รับสิทธิ์ได้' using errcode = 'insufficient_privilege';
  end if;
  if char_length(v_q) < 2 or char_length(v_q) > 100 then
    raise exception 'กรุณาพิมพ์คำค้นอย่างน้อย 2 ตัวอักษร' using errcode = 'check_violation';
  end if;

  return jsonb_build_object(
    'employees', coalesce((
      select jsonb_agg(x.j order by x.ord) from (
        select jsonb_build_object('id', e.id, 'employee_no', e.employee_no, 'full_name', e.first_name || ' ' || e.last_name,
                                  'department_id', e.department_id, 'department_name', d.name_th,
                                  'user_id', (select u.id from public.itua_users u where u.employee_id = e.id and u.is_test = e.is_test
                                              and v_is_register_admin)) as j,
               e.employee_no as ord
        from public.employees e
        join public.departments d on d.id = e.department_id
        where e.is_test = v_actor.is_test and e.deleted_at is null and (e.is_test or e.is_active)
          and (position(v_q in lower(e.employee_no)) > 0 or position(v_q in lower(e.first_name || ' ' || e.last_name)) > 0)
        order by e.employee_no
        limit 20) x), '[]'::jsonb),
    'users', coalesce((
      select jsonb_agg(x.j order by x.ord) from (
        select jsonb_build_object('id', u.id, 'auth_id', u.auth_id, 'name_th', u.name_th, 'name_en', u.name_en,
                                  'department_code', u.department_code, 'status', u.status, 'employee_id', u.employee_id) as j,
               u.auth_id as ord
        from public.itua_users u
        where u.is_test = v_actor.is_test
          and v_is_register_admin
          and (position(v_q in lower(u.auth_id)) > 0 or position(v_q in lower(coalesce(u.name_th, ''))) > 0
               or position(v_q in lower(coalesce(u.name_en, ''))) > 0)
        order by u.auth_id
        limit 20) x), '[]'::jsonb)
  );
end;
$$;

-- บทบาทของผู้เรียก: ต้นทาง 20270107010000 · can_file_for_others เฉพาะผู้ดูแลงาน IT
create or replace function public.app_itar_my_role()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_is_admin boolean;
  v_is_dept_approver boolean;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  v_is_admin := private.itar_is_it_admin(v_actor.id);
  v_is_dept_approver := private.itar_is_dept_approver(v_actor.id, v_actor.department_id, v_actor.is_test);
  return jsonb_build_object(
    'employee_id', v_actor.id,
    'employee_no', v_actor.employee_no,
    'full_name', v_actor.first_name || ' ' || v_actor.last_name,
    'is_test', v_actor.is_test,
    'department', (select jsonb_build_object('id', d.id, 'code', d.code, 'name_th', d.name_th)
                   from public.departments d where d.id = v_actor.department_id),
    'is_it_department', private.itar_is_it_department(v_actor.department_id),
    'is_dept_approver', v_is_dept_approver,
    'is_it_admin', v_is_admin,
    'is_it_approver', private.itar_is_it_approver(v_actor.id),
    'is_it_viewer', private.itar_is_it_viewer(v_actor.id),
    -- บันทึกลงทะเบียนสิทธิ์ได้ (ต้องเป็นทั้งผู้ดูแลงาน IT และอยู่ใน itas_admins ของโหมดนี้)
    'is_itas_admin', private.itar_is_itas_admin(v_actor.id, v_actor.is_test),
    -- ยื่นแทนผู้อื่นได้: เฉพาะผู้ดูแลงาน IT (ผู้จัดการ/ผู้ช่วยแผนกยื่นแทนไม่ได้แล้ว ตั้งแต่ 1/12/2026)
    'can_file_for_others', v_is_admin
  );
end;
$$;

-- รายละเอียดใบ: ต้นทาง 20270107010000 · subject เพิ่ม first_th/last_th/first_en/last_en
create or replace function public.app_itar_get_detail(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_req public.itar_requests%rowtype;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  select * into v_req from public.itar_requests w where w.id = p_request_id;
  if v_req.id is null or not private.itar_can_view(v_req, v_actor) then
    raise exception 'ไม่พบใบขอสิทธิ์นี้หรือคุณไม่มีสิทธิ์ดูใบนี้' using errcode = 'insufficient_privilege';
  end if;

  return jsonb_build_object(
    'id', v_req.id,
    'is_test', v_req.is_test,
    'doc_no', v_req.doc_no,
    'doc_year', v_req.doc_year,
    'doc_seq', v_req.doc_seq,
    'request_type', v_req.request_type,
    'reason', v_req.reason,
    'status', v_req.status,
    'info_return_status', v_req.info_return_status,
    'created_at', v_req.created_at,
    'requester_id', v_req.requester_id,
    'department_id', v_req.department_id,
    'requester', (
      select jsonb_build_object('employee_no', r.employee_no, 'full_name', r.first_name || ' ' || r.last_name)
      from public.employees r where r.id = v_req.requester_id),
    'department', (
      select jsonb_build_object('code', d.code, 'name_th', d.name_th)
      from public.departments d where d.id = v_req.department_id),
    -- ผู้รับสิทธิ์: snapshot ตอนยื่น · has_account = มีบัญชีพนักงาน (รับทราบในเว็บ) · user_id = ผู้ใช้ในทะเบียนที่ผูกแล้ว
    'subject', jsonb_build_object(
      'employee_id', v_req.subject_employee_id,
      'employee_no', (select s.employee_no from public.employees s where s.id = v_req.subject_employee_id),
      'user_id', v_req.subject_user_id,
      'name_th', v_req.subject_name_th,
      'name_en', v_req.subject_name_en,
      'first_th', v_req.subject_first_th,
      'last_th', v_req.subject_last_th,
      'first_en', v_req.subject_first_en,
      'last_en', v_req.subject_last_en,
      'department_code', v_req.subject_department_code,
      'division', v_req.subject_division,
      'has_account', v_req.subject_employee_id is not null),
    -- รายการสิทธิ์ที่ขอ (ก่อน -> หลัง) พร้อมผลที่ IT ตัดสิน (ถ้าตัดสินแล้ว)
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', i.id,
               'line_no', i.line_no,
               'kind', i.kind,
               'target', i.target,
               'target_name', case i.kind
                 when 'folder' then (select f.name from public.itua_folders f where f.is_test = v_req.is_test and f.code = i.target)
                 when 'program' then (select p.name from public.itua_programs p where p.is_test = v_req.is_test and p.code = i.target) end,
               'from_known', i.from_known,
               'from_value', i.from_value,
               'to_value', i.to_value,
               'note', i.note,
               'email_kind', i.email_kind,
               'result', (select jsonb_build_object('decision', r.decision, 'reason', r.reason, 'at', r.created_at)
                          from public.itar_item_results r where r.item_id = i.id)
             ) order by i.line_no), '[]'::jsonb)
      from public.itar_request_items i where i.request_id = v_req.id),
    -- สิทธิ์ปัจจุบันของผู้รับสิทธิ์ในทะเบียน (ถ้าผูกแล้ว)
    'subject_rights', case when v_req.subject_user_id is not null then private.itar_subject_rights(v_req.subject_user_id) end,
    'applied_summary', v_req.applied_summary,
    -- ประวัติ ISO เรียงตาม id (identity = ลำดับเหตุการณ์จริง) พร้อมชื่อผู้ทำ
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', ev.id,
               'action', ev.action,
               'reason', ev.reason,
               'created_at', ev.created_at,
               'actor_employee_no', a.employee_no,
               'actor_full_name', a.first_name || ' ' || a.last_name
             ) order by ev.id), '[]'::jsonb)
      from public.itar_events ev
      join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id),
    -- ไฟล์ตอนยื่น (ไฟล์ของข้อความถาม/ตอบอยู่ใน comments[].attachments · รูปใบรับทราบกระดาษอยู่ใน paper_attachments)
    'attachments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', att.id,
               'storage_path', att.storage_path,
               'bucket', case when att.is_test then 'itar-test-files' else 'itar-files' end,
               'file_name', att.file_name,
               'mime_type', att.mime_type,
               'size_bytes', att.size_bytes,
               'created_at', att.created_at,
               'uploaded_by_full_name', a.first_name || ' ' || a.last_name
             ) order by att.created_at, att.id), '[]'::jsonb)
      from public.itar_attachments att
      join public.employees a on a.id = att.uploaded_by
      where att.request_id = v_req.id and att.comment_id is null and not att.is_paper_ack),
    'paper_attachments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', att.id,
               'storage_path', att.storage_path,
               'bucket', case when att.is_test then 'itar-test-files' else 'itar-files' end,
               'file_name', att.file_name,
               'mime_type', att.mime_type,
               'size_bytes', att.size_bytes,
               'created_at', att.created_at,
               'uploaded_by_full_name', a.first_name || ' ' || a.last_name
             ) order by att.created_at, att.id), '[]'::jsonb)
      from public.itar_attachments att
      join public.employees a on a.id = att.uploaded_by
      where att.request_id = v_req.id and att.is_paper_ack),
    -- ถามตอบ (ทุกคนที่เห็นใบเห็นครบ) เรียงตามลำดับจริง (id)
    'comments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id,
               'kind', c.kind,
               'stage', c.stage,
               'body', c.body,
               'reply_to', c.reply_to,
               'created_at', c.created_at,
               'author_employee_no', a.employee_no,
               'author_full_name', a.first_name || ' ' || a.last_name,
               'attachments', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'id', att.id,
                          'storage_path', att.storage_path,
                          'bucket', case when att.is_test then 'itar-test-files' else 'itar-files' end,
                          'file_name', att.file_name,
                          'mime_type', att.mime_type,
                          'size_bytes', att.size_bytes,
                          'created_at', att.created_at
                        ) order by att.created_at, att.id), '[]'::jsonb)
                 from public.itar_attachments att
                 where att.comment_id = c.id)
             ) order by c.id), '[]'::jsonb)
      from public.itar_comments c
      join public.employees a on a.id = c.author_id
      where c.request_id = v_req.id),
    -- คำถามที่ค้างอยู่ (เฉพาะตอนใบ need_info) ไม่มี = null
    'info_pending', case when v_req.status = 'need_info' then (
      select jsonb_build_object(
               'comment_id', q.id,
               'stage', q.stage,
               'body', q.body,
               'asked_at', q.created_at,
               'asked_by_employee_no', a.employee_no,
               'asked_by_full_name', a.first_name || ' ' || a.last_name)
      from public.itar_comments q
      join public.employees a on a.id = q.author_id
      where q.id = (private.itar_pending_question(v_req.id)).id) end,
    -- ลายเซ็นอนุมัติ (event แรกของแต่ละขั้น) ยังไม่อนุมัติ = null
    'approvals', jsonb_build_object(
      'dept', (
        select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason)
        from public.itar_events ev join public.employees a on a.id = ev.actor_id
        where ev.request_id = v_req.id and ev.action = 'dept_approved'
        order by ev.id limit 1),
      'it_mgr', (
        select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason)
        from public.itar_events ev join public.employees a on a.id = ev.actor_id
        where ev.request_id = v_req.id and ev.action = 'it_mgr_approved'
        order by ev.id limit 1)
    ),
    -- ช่องลงนามบนใบพิมพ์: IT ผู้บันทึกสิทธิ์ (applied) · ผู้รับสิทธิ์รับทราบ (acknowledged · online = ผู้รับสิทธิ์เอง / paper = IT บันทึกแทน)
    'started', (
      select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at)
      from public.itar_events ev join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id and ev.action = 'started'
      order by ev.id limit 1),
    'applied', (
      select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason)
      from public.itar_events ev join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id and ev.action = 'applied'
      order by ev.id limit 1),
    'acknowledged', (
      select jsonb_build_object('by', a.first_name || ' ' || a.last_name, 'at', ev.created_at, 'reason', ev.reason,
                                'method', case when ev.actor_id = v_req.subject_employee_id then 'online' else 'paper' end)
      from public.itar_events ev join public.employees a on a.id = ev.actor_id
      where ev.request_id = v_req.id and ev.action = 'acknowledged'
      order by ev.id desc limit 1),
    'policy', private.itar_policy(),
    'allowed_actions', to_jsonb(private.itar_allowed_actions(v_req, v_actor))
  );
end;
$$;

-- 3. เสนอ Auth. Name ให้ใบขอใหม่ -----------------------------------------------------------------
--   คืน {auth_id, first_en, last_en} · auth_id = null เมื่อใบไม่มีชื่ออังกฤษพอจะสร้าง (IT พิมพ์เอง)
--   ผู้เรียก: ผู้ดูแลงาน IT ที่อยู่ใน itas_admins ของโหมดนั้น (คนเดียวกับที่ app_itar_apply อนุญาต) · เช็กซ้ำกับ itua_users ทุกสถานะในโหมดเดียวกัน (unique ของทะเบียน)
create or replace function public.app_itar_suggest_auth_id(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_req public.itar_requests%rowtype;
  v_first text;
  v_last text;
  v_len integer;
  v_n integer;
  v_k integer;
  v_cand text;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  if not (private.itar_is_it_admin(v_actor.id) and private.itar_is_itas_admin(v_actor.id, v_actor.is_test)) then
    raise exception 'เฉพาะผู้ดูแลงาน IT ที่อยู่ในรายชื่อผู้ใช้ทะเบียนสิทธิ์เท่านั้นที่บันทึกสิทธิ์ลงทะเบียนได้' using errcode = 'insufficient_privilege';
  end if;
  select * into v_req from public.itar_requests w where w.id = p_request_id;
  if v_req.id is null or v_req.is_test <> v_actor.is_test then
    raise exception 'ไม่พบใบขอสิทธิ์นี้' using errcode = 'check_violation';
  end if;
  if v_req.request_type <> 'new' then
    raise exception 'เฉพาะใบขอสิทธิ์ใหม่ที่ต้องสร้างชื่อบัญชีผู้ใช้ (Auth. Name)' using errcode = 'check_violation';
  end if;

  -- ชื่ออังกฤษ: ใช้ 4 ช่องของใบ · ใบเก่าที่ไม่มี 4 ช่อง ตัดคำสุดท้ายของ subject_name_en เป็นนามสกุล
  if v_req.subject_first_en is not null then
    v_first := v_req.subject_first_en;
    v_last := v_req.subject_last_en;
  elsif v_req.subject_name_en is not null and position(' ' in btrim(v_req.subject_name_en)) > 0 then
    v_first := regexp_replace(btrim(v_req.subject_name_en), '\s+\S+$', '');
    v_last := substring(btrim(v_req.subject_name_en) from '(\S+)$');
  end if;
  -- เหลือเฉพาะ a-z ตัวเล็ก (ช่องว่าง ขีด จุด ถูกตัด) · จำกัดความยาวให้ Auth. Name ไม่เกินกติกา 60 ตัวของทะเบียน
  v_first := left(regexp_replace(lower(coalesce(v_first, '')), '[^a-z]', '', 'g'), 25);
  v_last := left(regexp_replace(lower(coalesce(v_last, '')), '[^a-z]', '', 'g'), 25);
  if v_first = '' or v_last = '' then
    return jsonb_build_object('auth_id', null, 'first_en', v_first, 'last_en', v_last);
  end if;

  v_len := char_length(v_last);
  v_n := least(2, v_len);
  while v_n <= v_len loop
    v_cand := v_first || '.' || left(v_last, v_n);
    if not exists (select 1 from public.itua_users u where u.is_test = v_req.is_test and u.auth_id = v_cand) then
      return jsonb_build_object('auth_id', v_cand, 'first_en', v_first, 'last_en', v_last);
    end if;
    v_n := v_n + 1;
  end loop;

  -- ใช้นามสกุลครบทุกตัวแล้วยังซ้ำ: ต่อท้ายเลข 2, 3, ...
  v_k := 2;
  while v_k <= 99 loop
    v_cand := v_first || '.' || v_last || v_k::text;
    if not exists (select 1 from public.itua_users u where u.is_test = v_req.is_test and u.auth_id = v_cand) then
      return jsonb_build_object('auth_id', v_cand, 'first_en', v_first, 'last_en', v_last);
    end if;
    v_k := v_k + 1;
  end loop;
  raise exception 'หา Auth. Name ที่ไม่ซ้ำให้ไม่ได้ กรุณาพิมพ์เอง' using errcode = 'check_violation';
end;
$$;

-- 4. สิทธิ์ของฉัน ------------------------------------------------------------------------------------
--   พนักงานดูสิทธิ์ปัจจุบันทั้งหมดของตัวเอง (อ่านอย่างเดียว) · หาจาก itua_users.employee_id = ผู้เรียกในโหมดเดียวกัน · ไม่รับ id จากผู้เรียก
--   คืน {linked: false} เมื่อยังไม่ผูก · linked = true พร้อม rights (auth_id, ชื่อ, แผนก, ฝ่าย, สถานะ, internet, เลขใบ/วันที่ให้สิทธิ์ล่าสุด, folders, programs, emails ที่ใช้งาน)
--   ไม่มีรหัสผ่านหรือช่องลับใด ๆ (ทะเบียนไม่มีช่องลับ) · ตัด user_id ภายในออก
create or replace function public.app_itar_my_rights()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor public.employees%rowtype;
  v_user_id uuid;
begin
  perform private.lab_only_block();
  v_actor := private.itar_actor();
  select u.id into v_user_id
  from public.itua_users u
  where u.employee_id = v_actor.id and u.is_test = v_actor.is_test;
  if v_user_id is null then
    return jsonb_build_object('linked', false);
  end if;
  return jsonb_build_object('linked', true, 'rights', private.itar_subject_rights(v_user_id) - 'user_id');
end;
$$;

-- 5. สิทธิ์เรียกฟังก์ชัน (แบบเดียวกับ 20270107010000: private ถอนทุกคน · app_itar_* เฉพาะผู้ล็อกอินแล้ว) ----------------
do $$
declare
  v_sig text;
begin
  for v_sig in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and p.proname in ('itar_request_guard', 'itar_request_insert_guard', 'itar_resolve_subject')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_sig);
  end loop;
  for v_sig in
    select p.oid::regprocedure::text
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('app_itar_create', 'app_itar_search_subjects', 'app_itar_my_role', 'app_itar_get_detail',
                        'app_itar_suggest_auth_id', 'app_itar_my_rights')
  loop
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
  end loop;
end $$;
