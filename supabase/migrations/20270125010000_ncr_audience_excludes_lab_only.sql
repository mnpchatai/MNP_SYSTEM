-- NCR: บัญชี lab-only (private.lab_only_employee_nos(): MNPLAB001, MNPLAB002) ต้องไม่ได้รับแจ้งเตือน/งานค้างของ NCR
--
-- ปัญหา: บัญชี lab-only ถูกออกแบบให้เห็นเฉพาะโมดูล MNP LAB (20261019005000_lab_only_accounts.sql) แต่ private.ncr_audience
-- (จุดกลางที่เลือกผู้รับของ NCR) ไม่กรองบัญชีเหล่านี้ เมื่อบัญชีอยู่แผนก QA ด้วย role ผจก. (เช่น MNPLAB001) จะอยู่ในกลุ่ม
-- 'qa' / 'qa_managers' และได้แจ้งเตือน/อีเมลเตือนงานค้างของ NCR ทั้งที่เปิดหน้า NCR ไม่ได้
--
-- แก้: เพิ่มเงื่อนไขเดียวใน private.ncr_audience  and upper(e.employee_no) <> all (private.lab_only_employee_nos())
-- (รูปแบบเดียวกับ 20261209010000_itwo_notifications.sql; employee_no เก็บเป็นตัวพิมพ์ใหญ่ ใช้ upper() ตามตัวตรวจอื่นของ lab-only)
-- ใช้กับทุกกลุ่มผู้รับ (factory, general_manager, reporter, qa, qa_managers, responsible_managers) และไม่กรองด้วย is_active ซ้ำ
-- ส่วนอื่นของฟังก์ชัน (กิ่ง general_manager ใช้บทบาทที่ทำงาน, ใบทดสอบไม่มีผู้รับ, security definer, search_path ว่าง) เหมือนเดิมทุกบรรทัด
--
-- ผู้เรียก private.ncr_audience ที่ได้รับผล (ไม่ต้องแก้ฟังก์ชันเหล่านี้ เพราะเรียกผ่านจุดกลางนี้ทั้งหมด):
--   - private.ncr_notify (20261005010000) -> แจ้งเตือน NCR ทุกข้อความ: ออกใบ/ส่งแผนกตอบ/ตอบ/ติดตาม/ลงนาม/ขอและตอบข้อมูล/
--     แก้ไขส่วนที่ 1-4 (20270123010000, 20270124010000 เรียก ncr_notify)
--   - private.pending_work_items (20261021010000) -> ตัวเตือนงานค้างของ NCR (อีเมลเตือน 08:30/13:30 และ escalation) กิ่ง n.audience
--     และกิ่ง 'responsible_managers'
--   - public.app_master_pending_work (20261114010000) อ่านจาก private.pending_work_items ตัวเดียวกัน: NCR ที่ผู้รับเหลือเฉพาะบัญชี
--     lab-only จะขึ้นเป็นงานที่ "ไม่มีผู้รับผิดชอบ" แทนที่จะซ่อนอยู่ในงานค้างของบัญชีที่ใช้งานไม่ได้ (ตรงกับความตั้งใจ)
--   บัญชี lab-only จึงไม่ได้แจ้งเตือน ไม่มีแถว NCR ในงานค้าง และไม่ถูกเตือนทางอีเมล ส่วนผู้รับคนอื่นไม่เปลี่ยน
--   (ผู้ใช้ปกติแผนก QA/แผนกอื่นได้รับเหมือนเดิม; บัญชี lab-only ยังเข้า NCR ไม่ได้อยู่แล้วจากด่าน lab-only ใน RPC และ RLS)
--
-- นิยามต้นทาง: private.ncr_audience(uuid, text) จาก 20261102010000_ncr_gm_signoff_admin_acting_role.sql (ฉบับล่าสุด ไม่มี migration ใดแก้ต่อ)
--   md5(pg_get_functiondef(oid)) ของนิยามต้นทางบน local stack ที่ apply migration ถึง 20270124010000 = 1e1dabaac3b9eb1fd6e1208603fe25bc
--   ก่อน apply บนฐานจริงให้เทียบ md5 ตัวนี้กับฐานจริง ถ้าไม่ตรงห้าม apply จนกว่าจะตรวจว่ามีใครแก้ฟังก์ชันนี้ไปหรือไม่
-- สิทธิ์ execute คงเดิม: security definer, search_path ว่าง, revoke all from public, anon, authenticated (ไม่ grant ให้ใคร)
--
-- ลำดับ deploy: เปลี่ยนเฉพาะฐานข้อมูล ไม่มี client ใดพึ่ง migration นี้ (Pilot Web และ Next.js ไม่เรียก ncr_audience)
--   จึง apply ก่อนหรือหลัง merge ก็ได้ ไม่มีข้อมูลเดิมถูกแก้ แจ้งเตือนที่ส่งไปแล้วถึงบัญชี lab-only ยังอยู่ในตาราง notifications ตามเดิม
-- Rollback: create or replace private.ncr_audience กลับเป็นนิยามจาก 20261102010000_ncr_gm_signoff_admin_acting_role.sql
--   (ไม่มีข้อมูลที่ต้องย้อน)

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
