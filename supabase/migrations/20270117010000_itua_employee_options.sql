-- ============================================================================
-- ทะเบียนสิทธิ์ผู้ใช้ (itua): รายชื่อพนักงานให้ IT เลือกผูกกับแถวในทะเบียน (employee_id)
--
-- เหตุผล: หน้า "สิทธิ์ของฉัน" ของใบขอสิทธิ์ (itar) อ่านสิทธิ์จาก itua_users ที่ผูก employee_id กับผู้เรียก
--   แต่ผู้ใช้ที่นำเข้าจาก Excel 33 คนยังไม่ผูกบัญชีพนักงานเลย (ตั้งใจตอนนำเข้า) · app_itua_save_user ตั้ง/ล้าง employee_id ได้อยู่แล้ว
--   (ตรวจพนักงานมีจริง/ไม่ถูกลบ/อยู่โหมดเดียวกัน/ไม่ผูกซ้ำ) ขาดแค่ "รายชื่อพนักงานให้เลือก" ที่ปลอดภัยสำหรับผู้ใช้กลุ่มนี้
--   (app_itar_search_subjects ต้องเป็น it_admin ของใบสั่งงาน IT + ต้องพิมพ์คำค้น ไม่เหมาะกับการไล่ผูกทีละแถว)
--
-- ฟังก์ชันใหม่ (ตัวเดียว ไม่ replace ฟังก์ชันใด ๆ):
--   public.app_itua_employee_options()  -> {employees: [{id, employee_no, full_name, department_code, department_name, is_active,
--                                                        linked_user_id, linked_auth_id}]}
--     - เฉพาะผู้อยู่ใน itas_admins (private.itua_require_admin เดียวกับ RPC อื่นของทะเบียน) + ด่าน lab-only
--     - เฉพาะพนักงานของโหมดเดียวกับผู้เรียก (จริง/ทดสอบ) ที่ไม่ถูกลบ · พนักงานที่ปิดใช้งานแล้วแสดงเฉพาะเมื่อยังถูกผูกกับแถวทะเบียน
--       (เพื่อให้เห็นว่าแถวนั้นผูกกับใคร) · โหมดทดสอบแสดง persona ทั้งหมดตามกติกาเดิมของระบบ
--     - คืนเฉพาะคอลัมน์ที่จำเป็น: ไม่มีอีเมล เบอร์โทร ตำแหน่ง หัวหน้า หรือข้อมูลบัญชีอื่น
--     - linked_user_id/linked_auth_id = แถว itua_users (โหมดเดียวกัน) ที่ผูกกับพนักงานคนนี้อยู่แล้ว (null = ยังไม่ผูก)
--       หน้าเว็บใช้ปิดตัวเลือกของคนที่ผูกกับแถวอื่นไปแล้ว (ฐานข้อมูลตรวจซ้ำอีกชั้นใน app_itua_save_user เสมอ)
--     - เรียงตามรหัสพนักงาน (collate "C") · เพดาน 2000 แถว · อ่านอย่างเดียว ไม่เขียนอะไร ไม่ลง log
--
-- ไม่มีตารางใหม่/คอลัมน์ใหม่/ข้อมูลเริ่มต้น · ไม่แตะ itua_* ตารางใด ๆ · private.sandbox_unguarded_tables() ไม่เปลี่ยน
--
-- ลำดับ deploy: หน้าเว็บทนกรณี RPC ยังไม่มี (ซ่อนช่อง "บัญชีพนักงานที่ผูก" เงียบ ๆ หน้าเดิมใช้ได้ปกติ) จึง merge ก่อนหรือหลัง apply ก็ไม่พัง
--   หลัง apply ตรวจ: authenticated เรียกได้/anon เรียกไม่ได้, secdef + search_path='', ผู้ที่ไม่อยู่ใน itas_admins ถูกปฏิเสธ
-- Rollback: drop function public.app_itua_employee_options();
-- ============================================================================

do $$
begin
  if to_regprocedure('private.itua_require_admin()') is null
     or to_regprocedure('private.lab_only_block()') is null
     or to_regclass('public.itua_users') is null then
    raise exception 'ไม่พบทะเบียนสิทธิ์ผู้ใช้ (itua) กรุณา apply 20270105010000_itua_user_access_register.sql ก่อน';
  end if;
end;
$$;

create or replace function public.app_itua_employee_options()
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
  v_actor := private.itua_require_admin();
  return jsonb_build_object(
    'employees', coalesce((
      select jsonb_agg(x.j order by x.employee_no collate "C")
      from (
        select e.employee_no,
               jsonb_build_object(
                 'id', e.id,
                 'employee_no', e.employee_no,
                 'full_name', btrim(e.first_name || ' ' || e.last_name),
                 'department_code', d.code,
                 'department_name', d.name_th,
                 'is_active', e.is_active,
                 'linked_user_id', u.id,
                 'linked_auth_id', u.auth_id
               ) as j
        from public.employees e
        join public.departments d on d.id = e.department_id
        left join public.itua_users u on u.employee_id = e.id and u.is_test = e.is_test
        where e.is_test = v_actor.is_test
          and e.deleted_at is null
          and (e.is_test or e.is_active or u.id is not null)
        order by e.employee_no collate "C"
        limit 2000) x), '[]'::jsonb));
end;
$$;

comment on function public.app_itua_employee_options() is
  'รายชื่อพนักงานให้ IT เลือกผูกกับผู้ใช้ในทะเบียนสิทธิ์ (เฉพาะ itas_admins · คืนเฉพาะรหัส/ชื่อ/แผนก/สถานะ + แถวทะเบียนที่ผูกอยู่)';

revoke all on function public.app_itua_employee_options() from public, anon;
grant execute on function public.app_itua_employee_options() to authenticated;
