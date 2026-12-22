-- ============================================================================
-- ตั้งขั้นตอนของงาน (setGrJobSteps): ขั้นที่มีการมอบหมายเปิดอยู่ เอาออกจากงานไม่ได้
--
-- ที่มา: ปุ่ม "มอบหมายเสร็จสิ้น" (เจ้าของสั่ง 2026-12-22) เอาขั้นที่ไม่เคยมอบออกจากงาน ถ้าอีกเครื่องเพิ่งมอบขั้นนั้นหลังหน้าจอโหลด
--   แผนเดิมไม่เปลี่ยนรุ่น (การมอบไม่แตะแถวแผน) เซิร์ฟเวอร์จึงรับแผนที่ไม่มีขั้นนั้น แล้วผู้ทำที่กดเริ่มงานไปแล้วส่งงานไม่ได้
-- สิ่งที่เพิ่ม: private.bom_gr_save_plan ตอบ BOM_STALE (หน้าเว็บทุกรุ่นรู้จัก: โหลดข้อมูลล่าสุดแล้วให้ทำใหม่) เมื่อแผนใหม่ไม่มีขั้นที่อยู่ในแผนเดิม
--   และมีการมอบหมายสถานะ open · ตรวจหลังล็อกแถวงาน ซึ่ง private.bom_gr_save_assignment ล็อกแถวเดียวกัน จึงไม่มีช่วงแทรก
--   ไม่รวม closed: ผู้ทำส่งงานครบแล้วและยกเลิกการมอบไม่ได้อีก (ขั้นที่ยังมีผล active มีด่านเดิมกันอยู่ · ยกเลิกผลแล้วจึงเอาขั้นออกได้)
--   ดูเฉพาะขั้นของแผนเดิม: งานที่มีการมอบค้างของขั้นที่ถูกเอาออกไปก่อนหน้านี้ยังแก้ขั้นตอนได้
-- ไม่เปลี่ยนตาราง ข้อมูล สิทธิ์ หรือรูปคำขอ · ใช้ได้กับหน้าเว็บรุ่นก่อนและรุ่นใหม่ (รุ่นก่อนจะเห็นข้อความ "มีผู้อื่นบันทึกไปก่อน" เมื่อเอาขั้นที่มอบแล้วออก)
-- ย้อนกลับ: create or replace private.bom_gr_save_plan ด้วยนิยามใน 20261224010000_bom_dept_steps.sql
-- ============================================================================

do $$
declare
  v_sig constant regprocedure := 'private.bom_gr_save_plan(public.employees,text,boolean,jsonb,bigint,bigint)'::regprocedure;
  v_def text := pg_get_functiondef(v_sig);
  v_old constant text := $f$  if v_found then
    update public.bom_gr_job_plans set steps = v_steps$f$;
  v_new constant text := $f$  -- ขั้นของแผนเดิมที่มีการมอบหมายเปิดอยู่เอาออกไม่ได้: หน้าจอที่ส่งมายังไม่เห็นการมอบนั้น (20270305010000)
  if exists (select 1 from public.bom_gr_assignments a where a.job_id = v_job.id and a.status = 'open'
               and a.step_code = any (v_old_codes) and not (a.step_code = any (v_codes))) then
    raise exception 'BOM_STALE';
  end if;
$f$;
begin
  -- ต้องพบข้อความเดิมพอดีหนึ่งที่ ไม่เช่นนั้นฐานไม่ใช่ฉบับที่ migration นี้เขียนจาก
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'แก้นิยาม % ไม่ได้: ฐานไม่ใช่ฉบับที่คาดไว้', v_sig;
  end if;
  execute replace(v_def, v_old, v_new || v_old);
end $$;
revoke all on function private.bom_gr_save_plan(public.employees, text, boolean, jsonb, bigint, bigint) from public, anon, authenticated;
