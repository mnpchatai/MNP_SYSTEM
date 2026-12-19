-- สต็อกสินค้า (โหมดทดสอบ): ผู้จัดการทั่วไป ผู้จัดการโรงงาน และผู้ช่วยผู้จัดการโรงงาน บันทึก แก้ไข ยกเลิกได้เหมือนแผนก WH
--   (เจ้าของระบบตัดสิน 2026-12-19 · เดิมสามตำแหน่งนี้อ่านอย่างเดียว ตาม 20270224010000_stk_stock_module.sql)
--   แก้ที่เดียวคือ private.stk_can_write ซึ่งถูกใช้โดย
--     - private.stk_writer()            ประตูของ RPC ที่เขียนทุกตัว (app_stk_save_*, app_stk_post_draft, app_stk_set_paid,
--                                       app_stk_cancel_document, app_stk_photo_*, app_stk_import_stodo, app_sandbox_purge_stk)
--     - public.app_stk_snapshot()       access.canWrite และ access.canImport
--     - private.stk_storage_can()       policy อัปโหลด/ลบไฟล์ของบัคเก็ต stk-test-files
--   นำเข้าไฟล์ StoDo และล้างข้อมูลทดสอบ: เจ้าของระบบให้สามตำแหน่งนี้ทำได้ด้วย (ทั้งสองยังต้องผ่าน private.sandbox_admin() เหมือนเดิม)
--   สามตำแหน่งนี้ระบุด้วยรหัสบทบาทชุดเดียวกับที่ private.stk_can_read ใช้อยู่ · แผนกอื่นยังไม่เห็นโมดูล
--   ไม่แตะ: โหมดทดสอบเท่านั้น (private.stk_actor) · private.lab_only_block() · สิทธิ์เรียกฟังก์ชัน (ไม่ให้ client เรียก private.stk_can_write)
-- Rollback: รัน create or replace ของ private.stk_can_write จาก 20270224010000_stk_stock_module.sql (admin หรือแผนก WH) อีกครั้ง
--   เอกสารที่สามตำแหน่งนี้บันทึกไว้แล้วยังอยู่ (ชื่อผู้บันทึกอยู่ในประวัติและ audit_logs)

do $$
begin
  if to_regprocedure('private.stk_can_write(public.employees)') is null then
    raise exception 'private.stk_can_write is missing: apply 20270224010000_stk_stock_module.sql first';
  end if;
end $$;

create or replace function private.stk_can_write(p_actor public.employees)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.employee_role_code(p_actor.id) in ('admin', 'general_manager', 'factory_manager', 'assistant_factory_manager'), false)
      or exists (select 1 from public.departments d where d.id = p_actor.department_id and d.code = 'WH')
$$;
revoke all on function private.stk_can_write(public.employees) from public, anon, authenticated;
