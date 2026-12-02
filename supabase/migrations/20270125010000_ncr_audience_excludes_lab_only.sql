-- NCR: บัญชี lab-only (private.lab_only_employee_nos(): MNPLAB001, MNPLAB002) ต้องไม่ได้รับแจ้งเตือน/งานค้างของ NCR
--      ไม่ถูกเลือกเป็นผู้ตอบ NCR และไม่ถูกส่งสำเนาเตือนงานค้างของลูกน้อง
--
-- ปัญหา: บัญชี lab-only ถูกออกแบบให้เห็นเฉพาะโมดูล MNP LAB (20261019005000_lab_only_accounts.sql) แต่ฟังก์ชันกลางที่เลือกผู้รับ
-- ไม่กรองบัญชีเหล่านี้ เมื่อบัญชีอยู่แผนก QA ด้วย role ผจก. (เช่น MNPLAB001) จะอยู่ในกลุ่ม 'qa' / 'qa_managers'
-- และได้แจ้งเตือน/อีเมลเตือนงานค้างของ NCR ทั้งที่เปิดหน้า NCR ไม่ได้ และเมื่อกรองแล้วยังเหลือทางอ้อมอีก 2 ทาง
-- (ผจก.แผนกที่เป็นบัญชี lab-only ยังได้สำเนา escalation ของลูกน้อง และถูกระบุเป็นผู้ตอบได้)
--
-- แก้ 3 ฟังก์ชัน เพิ่มเงื่อนไขเดียว  upper(<employee_no>) <> all (private.lab_only_employee_nos())  (รูปแบบเดียวกับ
-- 20261209010000_itwo_notifications.sql; employee_no เก็บเป็นตัวพิมพ์ใหญ่ ใช้ upper() ตามตัวตรวจอื่นของ lab-only)
--   1) private.ncr_audience(uuid, text)  ทุกกลุ่มผู้รับ (factory, general_manager, reporter, qa, qa_managers, responsible_managers)
--      ส่วนอื่นของฟังก์ชัน (กิ่ง general_manager ใช้บทบาทที่ทำงาน, ใบทดสอบไม่มีผู้รับ) เหมือนเดิมทุกบรรทัด
--   2) private.employee_supervisors(uuid)  ทุกกิ่ง (manager_id ที่ตั้งไว้, ผจก./ผช.ผจก.แผนก, ผจก.โรงงาน, ผจก.ทั่วไป)
--      ถ้าหัวหน้าระดับนั้นเหลือแต่บัญชี lab-only ตัวแปร found/v_found เป็นเท็จ จึงไล่ขึ้นระดับถัดไปตามกติกาเดิม
--   3) private.ncr_responder_valid(uuid, uuid, boolean)  ปฏิเสธบัญชี lab-only เป็นผู้ตอบที่ระบุ
--      (app_ncr_assign_responder และ app_ncr_dispose ที่ระบุผู้ตอบจึงเลือกบัญชีนี้ไม่ได้)
--
-- ผู้เรียกที่ได้รับผล (ไม่ต้องแก้ฟังก์ชันเหล่านี้ เพราะเรียกผ่านจุดกลางทั้งหมด):
--   private.ncr_audience:
--   - private.ncr_notify (20261005010000) -> แจ้งเตือน NCR ทุกข้อความ: ออกใบ/ส่งแผนกตอบ/ตอบ/ติดตาม/ลงนาม/ขอและตอบข้อมูล/
--     แก้ไขส่วนที่ 1-4 (20270123010000, 20270124010000 เรียก ncr_notify)
--   - private.pending_work_items (20261021010000) -> ตัวเตือนงานค้างของ NCR (อีเมลเตือน 08:30/13:30 และ escalation) กิ่ง n.audience
--     และกิ่ง 'responsible_managers'
--   - public.app_master_pending_work (20261114010000) อ่านจาก private.pending_work_items ตัวเดียวกัน: NCR ที่ผู้รับเหลือเฉพาะบัญชี
--     lab-only จะขึ้นเป็นงานที่ "ไม่มีผู้รับผิดชอบ" แทนที่จะซ่อนอยู่ในงานค้างของบัญชีที่ใช้งานไม่ได้ (ตรงกับความตั้งใจ)
--   private.employee_supervisors:
--   - ผู้เรียกเดียวคือ private.send_pending_work_escalations (20261005010000) -> สำเนาเตือนหัวหน้าเมื่อลูกน้องมีงานค้างหลังรอบเตือน
--     ผลกระทบกับงานทุกชนิดไม่ใช่เฉพาะ NCR: บัญชี lab-only ไม่ได้เป็นผู้รับสำเนาอีกต่อไป และสำเนาเลื่อนไปหัวหน้าระดับถัดไป
--     (ผจก.แผนก -> ผจก.โรงงาน -> ผจก.ทั่วไป) ผู้ใช้ปกติได้รับเหมือนเดิม
--   private.ncr_responder_valid:
--   - public.app_ncr_assign_responder / app_ncr_dispose (20261020010000) ผู้ตอบที่ระบุและบัญชี lab-only จะได้ INVALID_RESPONDER
--   บัญชี lab-only จึงไม่ได้แจ้งเตือน ไม่มีแถว NCR ในงานค้าง ไม่ถูกเตือนหรือถูกส่งสำเนาทางอีเมล และเลือกเป็นผู้ตอบไม่ได้
--   (ผู้ใช้ปกติแผนก QA/แผนกอื่นได้รับเหมือนเดิม; บัญชี lab-only ยังเข้า NCR ไม่ได้อยู่แล้วจากด่าน lab-only ใน RPC และ RLS)
--   ไม่กรอง is_active ซ้ำ: บัญชีที่ถูกปิดก็ยังถือเป็น lab-only (fail-closed) เหมือนตัวตรวจอื่น
--
-- นิยามต้นทาง (เทียบ md5(pg_get_functiondef(oid)) บนฐานจริงก่อน apply ถ้าไม่ตรงห้าม apply จนกว่าจะตรวจว่ามีใครแก้ฟังก์ชันไปหรือไม่
--   ค่าด้านล่างวัดบน local stack ที่ apply migration ถึง 20270124010000 ด้วย PostgreSQL 16 ส่วนฐานจริงเป็น 17
--   ถ้าเฉพาะ md5 ต่างกันให้เทียบตัวฟังก์ชันด้วยตาประกอบ):
--   private.ncr_audience(uuid, text)                        20261102010000_ncr_gm_signoff_admin_acting_role.sql  md5 1e1dabaac3b9eb1fd6e1208603fe25bc
--   private.employee_supervisors(uuid)                      20261005010000_pending_work_reminders.sql            md5 376745767f2a292b48256cf3abe21676
--   private.ncr_responder_valid(uuid, uuid, boolean)        20261020010000_ncr_responder_designation.sql         md5 42abf4224291f4e0f1b2d38b8fd77a02
--   (ทั้งสามเป็นฉบับล่าสุด ไม่มี migration ใดแก้ต่อ) เปลี่ยนเฉพาะเงื่อนไข lab-only ส่วนที่เหลือคัดมาตามเดิม
-- สิทธิ์ execute คงเดิม: security definer, search_path ว่าง, revoke all from public, anon, authenticated (ไม่ grant ให้ใคร)
--
-- ลำดับ deploy: การเปลี่ยนฐานข้อมูลนี้กับการเปลี่ยน Pilot Web (ตัวกรองบัญชี lab-only ในรายชื่อผู้ตอบและ "รอใคร" ของหน้า NCR
--   ใช้รายการ ID ชุดเดียวกับ modules/lab-only-access.js) ไม่พึ่งกัน จะ apply ก่อนหรือหลัง merge ก็ได้ ไม่มีข้อมูลเดิมถูกแก้
--   แจ้งเตือนที่ส่งไปแล้วถึงบัญชี lab-only ยังอยู่ในตาราง notifications ตามเดิม ยังต้องได้รับอนุมัติก่อน apply บนฐานจริง
-- Rollback: create or replace ทั้งสามฟังก์ชันกลับเป็นนิยามต้นทางข้างบน (ไม่มีข้อมูลที่ต้องย้อน)

create or replace function private.ncr_audience(p_ncr_id uuid, p_audience text)
returns table (employee_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct e.id
  from public.ncr_reports n
  join public.employees e on e.is_active
  join public.roles r on r.id = e.role_id
  join public.roles wr on wr.id = coalesce(e.acting_role_id, e.role_id)
  where n.id = p_ncr_id
    and not n.is_test
    and upper(e.employee_no) <> all (private.lab_only_employee_nos())
    and case p_audience
      when 'factory' then r.code = 'factory_manager'
      when 'general_manager' then wr.code = 'general_manager'
      when 'reporter' then e.id = n.reporter_id
      when 'qa' then private.is_qa_department(e.department_id)
      when 'qa_managers' then private.is_qa_department(e.department_id)
        and r.code in ('department_manager', 'assistant_department_manager')
      when 'responsible_managers' then r.code in ('staff', 'department_manager', 'assistant_department_manager')
        and exists (
          select 1 from public.ncr_responsibilities x
          where x.ncr_id = n.id and x.department_id = e.department_id
            and (x.responder_id is null or x.responder_id = e.id)
        )
      else false
    end
$$;
revoke all on function private.ncr_audience(uuid, text) from public, anon, authenticated;

-- หัวหน้าของพนักงาน (ผู้รับสำเนาเมื่องานค้าง) -- คัดจาก 20261005010000_pending_work_reminders.sql ทุกบรรทัด
-- เพิ่มเฉพาะเงื่อนไข lab-only ในทุกกิ่ง
create or replace function private.employee_supervisors(p_employee_id uuid)
returns table (employee_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_employee public.employees%rowtype;
  v_role text;
  v_found boolean := false;
begin
  select * into v_employee from public.employees where id = p_employee_id;
  if v_employee.id is null then
    return;
  end if;

  return query
    select m.id from public.employees m
    where m.id = v_employee.manager_id and m.is_active and m.id <> v_employee.id
      and upper(m.employee_no) <> all (private.lab_only_employee_nos());
  if found then
    return;
  end if;

  select r.code into v_role from public.roles r where r.id = coalesce(v_employee.acting_role_id, v_employee.role_id);

  if v_role in ('staff', 'assistant_department_manager') then
    return query
      select e.id from public.employees e
      join public.roles r on r.id = e.role_id
      where e.is_active and e.id <> v_employee.id
        and upper(e.employee_no) <> all (private.lab_only_employee_nos())
        and e.department_id = v_employee.department_id
        and (r.code = 'department_manager'
             or (r.code = 'assistant_department_manager' and v_role <> 'assistant_department_manager'));
    v_found := found;
  end if;

  if not v_found and v_role in ('staff', 'assistant_department_manager', 'department_manager',
                                'assistant_factory_manager') then
    return query
      select e.id from public.employees e
      join public.roles r on r.id = coalesce(e.acting_role_id, e.role_id)
      where e.is_active and e.id <> v_employee.id
        and upper(e.employee_no) <> all (private.lab_only_employee_nos())
        and r.code = 'factory_manager';
    v_found := found;
  end if;

  if not v_found and v_role in ('staff', 'assistant_department_manager', 'department_manager',
                                'assistant_factory_manager', 'factory_manager') then
    return query
      select e.id from public.employees e
      join public.roles r on r.id = coalesce(e.acting_role_id, e.role_id)
      where e.is_active and e.id <> v_employee.id
        and upper(e.employee_no) <> all (private.lab_only_employee_nos())
        and r.code = 'general_manager';
  end if;
end;
$$;
revoke all on function private.employee_supervisors(uuid) from public, anon, authenticated;

-- ผู้ที่ระบุเป็นผู้ตอบได้ -- คัดจาก 20261020010000_ncr_responder_designation.sql เพิ่มเฉพาะเงื่อนไข lab-only
create or replace function private.ncr_responder_valid(p_employee_id uuid, p_department_id uuid, p_is_test boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employees e
    join public.roles r on r.id = e.role_id
    where e.id = p_employee_id
      and e.department_id = p_department_id
      and e.is_test = p_is_test
      and (e.is_test or (e.is_active and e.deleted_at is null))
      and upper(e.employee_no) <> all (private.lab_only_employee_nos())
      and r.code in ('staff', 'department_manager', 'assistant_department_manager')
  )
$$;
revoke all on function private.ncr_responder_valid(uuid, uuid, boolean) from public, anon, authenticated;
