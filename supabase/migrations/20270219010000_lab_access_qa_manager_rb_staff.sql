-- ============================================================================
-- เปิด MNP LAB แบบดูอย่างเดียวให้ผู้จัดการแผนก QA และพนักงานทุกคนของแผนก RB
-- (เจ้าของสั่ง 2026-12-09: "เปิดสิทธิให้ผู้จัดการ QA และพนักงาน RB")
--
-- ก่อนหน้านี้ private.can_access_lab() (นิยามของ 20270211010000_lab_mdr_trend_alerts.sql) =
--   admin หรือบัญชี lab-only หรือ ID ในรายชื่อดูอย่างเดียว (private.lab_access_employee_nos: GODGAZ) หรือหัวหน้าแผนก RB
--
-- แนวคิด
--   - ให้สิทธิ์ตามกติกา ไม่ใช่ตามรายชื่อ ID: private.is_lab_rule_viewer(employee_id) = พนักงานที่ active ไม่ถูกลบ ไม่ใช่บัญชีทดสอบ และ
--       (บทบาท department_manager ในแผนก QA) หรือ (อยู่ในแผนก RB บทบาทใดก็ได้)
--     แผนกอ่านจาก employees.department_id → departments.code (private.bom_dept_of) บทบาทจาก employees.role_id (private.employee_role_code)
--     เหมือนเงื่อนไขหัวหน้าแผนก RB (private.is_rb_head_employee) · ผู้ช่วยผู้จัดการแผนก QA ไม่รวม (เจ้าของสั่งเฉพาะผู้จัดการ)
--   - private.can_access_lab() = นิยามเดิม + เงื่อนไขที่ห้า · รายชื่อ GODGAZ และหัวหน้าแผนก RB คงเดิม
--   - private.can_write_lab() ไม่เปลี่ยน (admin และบัญชี lab-only เท่านั้น): ผู้ดูกลุ่มใหม่ อัปโหลดผล แนบกราฟ ตั้งล็อต
--     รับทราบสัญญาณแนวโน้ม และตั้งช่วงอ้างอิง ไม่ได้ (ทุก RPC ที่เขียนของ LAB ตรวจ can_write_lab) หน้าเว็บซ่อนปุ่มเหล่านี้จาก app_lab_can_write
--   - ไม่เปลี่ยนผู้รับแจ้งเตือนแนวโน้ม (private.lab_mdr_trend_recipients = หัวหน้าแผนก RB เท่านั้น)
--   - app_ncr_lab_lots (ผล Lab ในหน้า NCR) ยังเป็นของ admin เท่านั้น (ตรวจ is_admin_employee เอง ไม่ใช้ can_access_lab)
--   - ไม่มีตารางใหม่ จึงไม่มี lab-only / sandbox guard เพิ่ม
--
-- ลำดับ deploy: หน้าเว็บไม่เปลี่ยน · apply migration นี้ที่ production เมื่อเจ้าของอนุมัติแล้วจึง merge
--   ก่อน apply ตรวจว่า private.can_access_lab() บน production ยังเป็นนิยามของ 20270211010000
--   (2026-12-09: md5(pg_get_functiondef) = 29bb87dc431c3627110b15a79926447d) · บล็อกตรวจด้านล่างหยุด migration ถ้าไม่ใช่
--
-- Rollback (ไม่มีข้อมูลถูกแก้):
--   นำ private.can_access_lab() กลับเป็นนิยามของ 20270211010000_lab_mdr_trend_alerts.sql;
--   drop function private.is_lab_rule_viewer(uuid);
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด ---------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.can_access_lab()') is null or to_regprocedure('private.can_write_lab()') is null
     or to_regprocedure('private.is_rb_head_employee(uuid)') is null or to_regprocedure('private.is_lab_access_employee(uuid)') is null
     or to_regprocedure('private.bom_dept_of(public.employees)') is null or to_regprocedure('private.employee_role_code(uuid)') is null then
    raise exception 'ไม่พบตัวช่วยสิทธิ์ของ LAB (can_access_lab / can_write_lab / is_rb_head_employee / is_lab_access_employee / bom_dept_of / employee_role_code)';
  end if;
  -- private.can_access_lab() ต้องยังเป็นนิยามของ 20270211010000 (มีหัวหน้าแผนก RB และยังไม่มีกติกาใหม่) ไม่เช่นนั้นการแทนที่ด้านล่างจะทับงานอื่น
  if pg_get_functiondef('private.can_access_lab()'::regprocedure) !~ 'private\.is_rb_head_employee\(private\.current_employee_id\(\)\)'
     or pg_get_functiondef('private.can_access_lab()'::regprocedure) !~ 'private\.is_lab_access_employee\(private\.current_employee_id\(\)\)'
     or pg_get_functiondef('private.can_access_lab()'::regprocedure) ~ 'is_lab_rule_viewer' then
    raise exception 'private.can_access_lab() ไม่ใช่นิยามของ 20270211010000_lab_mdr_trend_alerts.sql (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- 1. กติกาผู้ดู LAB ตามแผนกและบทบาท --------------------------------------------------------------------------------
create or replace function private.is_lab_rule_viewer(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employees e
    where e.id = p_employee_id
      and e.is_active
      and e.deleted_at is null
      and not e.is_test
      and (
        (coalesce(private.bom_dept_of(e) = 'QA', false)
           and coalesce(private.employee_role_code(e.id) = 'department_manager', false))
        or coalesce(private.bom_dept_of(e) = 'RB', false)
      )
  )
$$;
revoke all on function private.is_lab_rule_viewer(uuid) from public, anon, authenticated;

-- 2. จุดตัดสินเดียวของโมดูล: นิยามของ 20270211010000 + เงื่อนไขที่ห้า ------------------------------------------------
-- private.can_write_lab() ไม่เปลี่ยน: ผู้ดูตามกติกานี้อ่านได้อย่างเดียว
create or replace function private.can_access_lab()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_admin_employee(private.current_employee_id()), false)
      or coalesce(private.is_lab_only_employee(private.current_employee_id()), false)
      or coalesce(private.is_lab_access_employee(private.current_employee_id()), false)
      or coalesce(private.is_rb_head_employee(private.current_employee_id()), false)
      or coalesce(private.is_lab_rule_viewer(private.current_employee_id()), false)
$$;
revoke all on function private.can_access_lab() from public, anon, authenticated;
