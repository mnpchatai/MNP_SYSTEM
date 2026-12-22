-- ============================================================================
-- PT / BG / PK: มอบหมายงาน + เริ่ม / พัก / ส่งงาน + หัวหน้ายืนยันปิด แบบเดียวกับ GR (ต่อยอด 20270303010000_bom_gr_work_sessions.sql)
--
-- เจ้าของสั่ง 2026-12-22: ใช้แบบเดียวกับ GR กับแผนก PT BG PK · การเลือกขั้นตอนใช้ของเดิม (จะเพิ่มใหม่ทีหลัง) · ยังเป็นโหมดทดสอบ
--
-- กติกา (เหมือน GR ทุกข้อ แต่ยึดแผนกของงาน public.bom_jobs.dept)
--   มอบ / ยกเลิก / ยืนยันปิด: หัวหน้าของแผนกของงานนั้น หรือฝ่ายวางแผนของใบสั่งผลิต · หัวหน้าแผนกอื่น = BOM_FORBIDDEN
--   ผู้ทำต้องเป็นพนักงานของแผนกของงาน · เป้ามาตรฐานเขียนลงตั้งค่าของแผนกของงาน (public.bom_gr_config.dept)
--   พนักงาน PT / BG / PK (ไม่ใช่หัวหน้า ไม่ใช่กลุ่มวางแผน) ลงจำนวนผ่าน submitGrWork ของงานที่ได้รับมอบเท่านั้น:
--     addGrRecord ตรง = BOM_GR_NOT_ASSIGNED / BOM_GR_START_FIRST · แก้ผลตัวเองได้เฉพาะตัวเลข (ขั้น / วันที่ = BOM_GR_NOT_ASSIGNED · ชั่วโมง = BOM_GR_HOURS_LOCKED)
--   PK ยังบันทึกได้แม้ของที่ต้องรับยังมาไม่ครบ · ยอดดีของงาน = ดีของขั้นสุดท้าย · การส่งให้ PK / WH ไม่เปลี่ยน
--
-- นิยามที่แก้ในที่ด้วย replace จากนิยามที่ใช้อยู่ (ต้องพบข้อความเดิมพอดีหนึ่งที่ ไม่เช่นนั้น migration ล้ม): ลายเซ็น / security definer / search_path / สิทธิ์ เหมือนเดิม
--   private.bom_gr_save_assignment(...) (20270303010000) · private.bom_gr_save_work(...) (20270303010000) · private.bom_gr_save_record(...) (20270303010000)
--   ไม่เพิ่มตาราง คอลัมน์ action หรือรหัสข้อผิดพลาด · ไม่แตะ private.bom_real_open() / ด่านโหมดทดสอบของ app_bom_save_master
--
-- ลำดับ deploy: Pilot Web ใน PR เดียวกับไฟล์นี้ให้หัวหน้า PT / BG / PK มอบงาน และพนักงานสามแผนกไม่มีฟอร์มบันทึกผลแล้ว
--   จึงต้อง apply ไฟล์นี้ที่ production (ด้วยการอนุมัติของผู้ใช้ ครั้งนี้เท่านั้น) ก่อน merge ตาม "Deployment order" ใน AGENTS.md
--   ก่อน apply: เทียบ md5(pg_get_functiondef(oid)) ของสามฟังก์ชันข้างบนกับ stack ที่ผ่าน db:test แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot ใหม่ + ฐานข้อมูลเก่า: หัวหน้า PT / BG / PK มอบงานไม่ได้ (BOM_FORBIDDEN / BOM_INVALID_GR) พนักงานจึงไม่มีงานให้ลงจำนวน = ห้าม merge ก่อน apply
--   Pilot เก่า + ฐานข้อมูลใหม่ (ช่วงระหว่าง apply กับ merge): พนักงาน PT / BG / PK บันทึกผลด้วยฟอร์มเก่าไม่ได้ (BOM_GR_NOT_ASSIGNED) หัวหน้าบันทึกแทนได้ · โหมดทดสอบเท่านั้น
--
-- Rollback (ข้อมูลทดสอบเท่านั้น): create or replace สามฟังก์ชันกลับด้วยนิยามของ 20270303010000 (md5 ก่อนแก้ดูจาก production)
--   แถวมอบหมายของงาน PT / BG / PK ที่เปิดอยู่จะปิด / ยกเลิกได้โดยหัวหน้า GR หรือฝ่ายวางแผนเท่านั้น หรือลบ: delete from public.bom_gr_assignments a using public.bom_jobs j where j.id = a.job_id and j.dept <> 'GR'
--   เป้าที่การมอบเขียนลง bom_gr_config คงไว้ (เป็นเป้าที่หัวหน้าตั้ง)
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด -------------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bom_gr_assignments') is null or to_regclass('public.bom_gr_config') is null or to_regclass('public.bom_jobs') is null
     or to_regprocedure('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_gr_save_work(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null
     or to_regprocedure('private.bom_dept_default_config(text)') is null then
    raise exception 'ไม่พบตารางหรือฟังก์ชันของมอบหมายงานที่ migration นี้ต่อยอด (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- ตัวช่วยของ migration นี้เท่านั้น (schema ชั่วคราว): แก้นิยามฟังก์ชันที่ใช้อยู่ด้วย replace ข้อความเดียว ต้องพบข้อความเดิมพอดีหนึ่งที่
-- migration ก่อนหน้าอาจสร้างไว้ในเซสชันเดียวกัน (CLI รันทุกไฟล์บนการเชื่อมต่อเดียว) จึงลบก่อนสร้าง
drop function if exists pg_temp.patch_def(regprocedure, text, text);
create function pg_temp.patch_def(p_sig regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_sig);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_n <> 1 then
    raise exception 'แก้นิยาม % ไม่ได้: พบข้อความเดิม % ที่ (ต้องพบพอดีหนึ่งที่): %', p_sig, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- 1. มอบหมาย / ยกเลิก: แผนกของงาน -------------------------------------------------------------------------------------------------------
-- ด่านหยาบก่อนอ่านงาน: หัวหน้าของแผนกที่มีขั้นตอน หรือฝ่ายวางแผน (พนักงานและแผนกอื่นได้ BOM_FORBIDDEN ก่อนเหมือนเดิม) · ด่านจริง = แผนกของงานหลังล็อกแถวงาน
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$  if not (private.bom_gr_is_head(p_actor, 'GR') or private.bom_can_plan_orders(p_actor)) then raise exception 'BOM_FORBIDDEN'; end if;$f$,
  $f$  if not (private.bom_can_plan_orders(p_actor) or private.bom_gr_is_head(p_actor, 'GR') or private.bom_gr_is_head(p_actor, 'PT')
          or private.bom_gr_is_head(p_actor, 'BG') or private.bom_gr_is_head(p_actor, 'PK')) then raise exception 'BOM_FORBIDDEN'; end if;$f$);
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$    select * into v_job from public.bom_jobs j where j.id = v_asg.job_id for update;$f$,
  $f$    select * into v_job from public.bom_jobs j where j.id = v_asg.job_id for update;
    -- 20270304010000: หัวหน้ายกเลิกได้เฉพาะงานของแผนกตัวเอง
    if not (private.bom_gr_is_head(p_actor, v_job.dept) or private.bom_can_plan_orders(p_actor)) then raise exception 'BOM_FORBIDDEN'; end if;$f$);
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$  if not found or v_job.dept <> 'GR' then raise exception 'BOM_INVALID_GR'; end if;$f$,
  $f$  if not found or v_job.dept not in ('GR', 'PT', 'BG', 'PK') then raise exception 'BOM_INVALID_GR'; end if;
  -- 20270304010000: หัวหน้ามอบได้เฉพาะงานของแผนกตัวเอง
  if not (private.bom_gr_is_head(p_actor, v_job.dept) or private.bom_can_plan_orders(p_actor)) then raise exception 'BOM_FORBIDDEN'; end if;$f$);
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$e.is_test = v_test and d.code = 'GR')) then$f$, $f$e.is_test = v_test and d.code = v_job.dept)) then$f$);
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$where c.is_test = v_test and c.dept = 'GR' for update;$f$, $f$where c.is_test = v_test and c.dept = v_job.dept for update;$f$);
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$private.bom_dept_default_config('GR')$f$, $f$private.bom_dept_default_config(v_job.dept)$f$);
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$values (v_test, 'GR', v_default -> 'steps'$f$, $f$values (v_test, v_job.dept, v_default -> 'steps'$f$);
revoke all on function private.bom_gr_save_assignment(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 2. ยืนยันปิด: หัวหน้าของแผนกของงาน (v_job ถูกอ่านและล็อกไว้แล้ว) -----------------------------------------------------------------------
select pg_temp.patch_def('private.bom_gr_save_work(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$private.bom_gr_is_head(p_actor, 'GR')$f$, $f$private.bom_gr_is_head(p_actor, v_job.dept)$f$);
revoke all on function private.bom_gr_save_work(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 3. ผลรายวันของพนักงาน: ด่านงานที่ได้รับมอบ / เริ่มก่อนส่ง / ชั่วโมงแก้ไม่ได้ ใช้กับทุกแผนกที่มีขั้นตอน (ตัวเขียนนี้รับเฉพาะงาน GR / PT / BG / PK อยู่แล้ว) -------
select pg_temp.patch_def('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$  if p_action = 'addGrRecord' and not v_lead and v_job.dept = 'GR' and not exists (
       select 1 from public.bom_gr_assignments a
       where a.is_test = (select private.bom_test_mode()) and a.job_id = v_job.id$f$,
  $f$  if p_action = 'addGrRecord' and not v_lead and not exists (
       select 1 from public.bom_gr_assignments a
       where a.is_test = (select private.bom_test_mode()) and a.job_id = v_job.id$f$);
select pg_temp.patch_def('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$and not v_lead and v_job.dept = 'GR' and (v_step is distinct from v_rec.step_code$f$, $f$and not v_lead and (v_step is distinct from v_rec.step_code$f$);
select pg_temp.patch_def('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$  if p_action = 'addGrRecord' and not v_lead and v_job.dept = 'GR' and not exists (
       select 1 from public.bom_gr_assignments a
       where a.is_test = (select private.bom_test_mode()) and a.submit_record = v_id::uuid$f$,
  $f$  if p_action = 'addGrRecord' and not v_lead and not exists (
       select 1 from public.bom_gr_assignments a
       where a.is_test = (select private.bom_test_mode()) and a.submit_record = v_id::uuid$f$);
select pg_temp.patch_def('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$and not v_lead and v_job.dept = 'GR' and v_hours is distinct from v_rec.hours$f$, $f$and not v_lead and v_hours is distinct from v_rec.hours$f$);
revoke all on function private.bom_gr_save_record(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

comment on table public.bom_gr_assignments is 'งานที่หัวหน้าแผนก GR / PT / BG / PK หรือฝ่ายวางแผนมอบให้พนักงานของแผนกนั้น (คน x งาน x ขั้น x วัน · แผนก = bom_jobs.dept) · พนักงานเริ่ม / พัก / ส่งงาน ระบบนับเวลา · ส่งครบยอดแล้วหัวหน้ายืนยันปิด (closed) · เขียนผ่าน app_bom_save_master เท่านั้น';
comment on column public.bom_gr_assignments.submit_record is 'ผลรายวันที่ส่งล่าสุดผ่าน submitGrWork · private.bom_gr_save_record ใช้ยืนยันว่าผลของพนักงานมาจากการส่งงาน';

drop function if exists pg_temp.patch_def(regprocedure, text, text);
