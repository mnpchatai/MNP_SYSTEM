-- ============================================================================
-- แปรรูปยาง GR: เริ่มงาน / พักงาน / ส่งงาน ของงานที่ได้รับมอบ + หัวหน้ายืนยันปิดงานเมื่อส่งครบยอด (ต่อยอด 20270302010000_bom_gr_assignments.sql)
--
-- คำตอบเจ้าของโรงงาน 2026-12-21
--   1) พนักงาน GR ต้องกด "เริ่มงาน" / "พักงาน" ในงานที่ได้รับมอบ ระบบนับชั่วโมงทำงานเองจากเวลาเริ่มถึงพัก (ไม่มีช่องพิมพ์ชั่วโมง)
--   2) ปุ่ม "ส่งงาน" แยกจากปุ่มเริ่ม / พัก: ลงจำนวนดี / เสีย (+ เหตุผลของเสีย) ได้เฉพาะงานที่เคยกดเริ่มแล้ว · ส่งได้หลายครั้ง
--      ส่งหนึ่งครั้ง = ผลรายวันหนึ่งแถว (public.bom_gr_records ผ่านตัวเขียนเดิม private.bom_gr_save_record) ชั่วโมง = เวลาทำงานตั้งแต่ส่งครั้งก่อน
--      (วินาที / 3600 ปัด 2 ตำแหน่ง อย่างน้อย 0.01 ไม่เกิน 24) · วันที่ทำงาน = วันนี้ตามเวลาไทย · ผู้ทำ = ผู้ส่ง · คน = 1
--   3) ส่งครบยอดที่มอบ (ดี + เสีย ตามการแบ่งยอดเก่าก่อนเดิม private.bom_gr_assigned_done) = หยุดนับเวลาเองและรอหัวหน้ายืนยันปิด
--      หัวหน้า GR / ฝ่ายวางแผนกด "ยืนยันปิด" = status closed (แถวที่ปิดยังอยู่ในลำดับแจกยอด ผลที่นับให้มันไม่ไหลไปแถวถัดไป)
--   4) พนักงาน GR (ไม่ใช่หัวหน้า ไม่ใช่กลุ่มวางแผน) เพิ่มผลรายวันด้วย addGrRecord ตรง ๆ ไม่ได้อีก (BOM_GR_START_FIRST) · แก้ผลของตัวเองได้ตามเดิมแต่แก้ชั่วโมงไม่ได้ (BOM_GR_HOURS_LOCKED)
--      หัวหน้าและฝ่ายวางแผนบันทึก / แก้แทนทุกคนได้ตามเดิม · PT / BG / PK ไม่เปลี่ยน
--   5) เริ่มงานหนึ่งขณะอีกงานของคนเดียวกันกำลังทำ = งานเดิมพักให้อัตโนมัติ (ทำได้ทีละงาน) · หัวหน้ายกเลิกการมอบที่กำลังนับเวลา = หยุดนับก่อนยกเลิก
--
-- สิ่งที่เพิ่ม
--   คอลัมน์ของ public.bom_gr_assignments: run_since (กำลังทำตั้งแต่ · null = พัก) · bill_from (ช่วงที่กำลังทำซึ่งยังไม่คิดเป็นชั่วโมง) · worked_sec · unbilled_sec
--     started_at (เริ่มครั้งแรก) · submit_record (ผลรายวันที่ส่งล่าสุดผ่าน submitGrWork · ตัวเขียนผลใช้ตรวจว่ามาจากการส่งงาน) · closed_by / closed_at · work_log ([{ s, e }] ms ไม่เกิน 1000 ช่วง เก็บไว้ตรวจย้อน ไม่ส่งให้ client)
--     status เพิ่ม closed · check: กำลังทำได้เฉพาะ open · closed ต้องมี closed_at
--   action ใหม่ (ส่วน grAssignments · แถวเดียว): startGrWork / pauseGrWork / closeGrAssignment { id } · submitGrWork { id, recordId, good, reject, reason, note }
--     ตัวเขียนใหม่ private.bom_gr_save_work · ตัวช่วย private.bom_gr_work_accrue (ปิดช่วงที่กำลังทำ)
--   ชุด grAssignments ของ snapshot / ส่วนต่าง: + runSince billFrom workedSec unbilledSec startedAt closedBy closedAt
--
-- นิยามที่แก้ในที่ด้วย replace จากนิยามที่ใช้อยู่ (ต้องพบข้อความเดิมพอดีหนึ่งที่ ไม่เช่นนั้น migration ล้ม): ลายเซ็น / security definer / search_path / สิทธิ์ เหมือนเดิม
--   private.bom_client_actions() · private.bom_staff_actions() · private.bom_gr_section(text) (ล่าสุด 20270302010000): + สี่ action
--   นิยามใหม่ทั้งตัว (create or replace จากนิยามล่าสุดของ 20270302010000): private.bom_gr_save_assignment(...) ส่งสี่ action ต่อให้ private.bom_gr_save_work · ยกเลิกหยุดนับเวลาก่อน
--     + ฟอร์มมอบหมาย (เจ้าของสั่ง 2026-12-22): แถวส่ง perHour แทน hours · ชั่วโมงตามแผน = qty ÷ perHour · มอบเกินยอดของใบได้ (ทำเผื่อสต็อก) · ขั้นที่มอบครบแล้ว = BOM_GR_ASSIGN_EXCEEDS
--       เป้าที่ใช้มอบเขียนเป็นเป้ามาตรฐานของรหัสชิ้น × ขั้นใน public.bom_gr_config (แผนก GR) · คอลัมน์ hours กว้างขึ้น numeric(6,2) ไม่เกิน 1000
--   private.bom_gr_save_record(...) (20270302010000): BOM_GR_START_FIRST / BOM_GR_HOURS_LOCKED ของพนักงาน GR
--   private.bom_records(bigint) (20270302010000): ช่องเวลาทำงานของชุด grAssignments
--   นิยามใหม่ทั้งตัว (create or replace จากนิยามล่าสุดของ 20270302010000): private.bom_gr_assigned_done(uuid) นับแถว closed ในลำดับแจกยอดด้วย
--   public.app_bom_save_master(...) (20270302010000): บันทึกตรวจสอบนับ grConfig +1 เมื่อการมอบเปลี่ยนเป้ามาตรฐาน
--   ไม่แตะ: private.bom_real_open() · ส่วน grAssignments และด่านโหมดทดสอบ / ใช้งานจริงเดิมของ app_bom_save_master (ครอบคลุมสี่ action) · REAL_STAFF_OPEN
--
-- รหัสข้อผิดพลาดใหม่ (ฝั่ง Pilot มีข้อความไทย): BOM_GR_START_FIRST · BOM_GR_HOURS_LOCKED
--
-- ลำดับ deploy: Pilot Web ใน PR เดียวกับไฟล์นี้ใช้สี่ action ใหม่ และพนักงาน GR ไม่มีฟอร์มบันทึกผลแล้ว
--   จึงต้อง apply ไฟล์นี้ที่ production (ด้วยการอนุมัติของผู้ใช้ ครั้งนี้เท่านั้น) ก่อน merge ตาม "Deployment order" ใน AGENTS.md
--   ก่อน apply: เทียบ md5(pg_get_functiondef(oid)) ของนิยามที่แก้ในที่ทุกตัว และของ private.bom_gr_save_assignment กับ private.bom_gr_assigned_done ที่แทนทั้งตัว (ก่อนแก้) กับ local stack ที่ผ่าน db:test แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot ใหม่ + ฐานข้อมูลเก่า: กดเริ่ม / ส่งงานแล้วฐานข้อมูลปฏิเสธ (BOM_INVALID_ACTION) พนักงาน GR ลงจำนวนไม่ได้ จึงห้าม merge ก่อน apply
--   Pilot เก่า + ฐานข้อมูลใหม่ (ช่วงระหว่าง apply กับ merge): พนักงาน GR บันทึกผลผ่านฟอร์มเก่าไม่ได้ (BOM_GR_START_FIRST) หัวหน้าบันทึกแทนได้ตามเดิม
--     และหัวหน้ามอบหมายงานด้วยฟอร์มเก่า (ส่ง hours ไม่ส่ง perHour) ไม่ได้ (BOM_INVALID_GR) จนกว่าจะ merge · โหมดทดสอบเท่านั้น
--
-- Rollback (ข้อมูลทดสอบเท่านั้น): create or replace ฟังก์ชันที่แก้ในที่กลับด้วยนิยามต้นทางข้างบน (md5 ก่อนแก้ดูจาก production) แล้ว
--   drop function private.bom_gr_save_work(public.employees, text, boolean, text, jsonb, bigint, bigint), private.bom_gr_work_accrue(uuid)
--   · update แถว closed กลับเป็น open · drop constraint ใหม่ · คืน check ของ status (open, cancelled) · drop คอลัมน์ใหม่ทั้งเก้า
--   · hours: update ค่าที่เกิน 24 เป็น 24 แล้ว alter type numeric(5,2) + check (hours > 0 and hours <= 24) · เป้าที่การมอบเขียนลง bom_gr_config คงไว้ (เป็นเป้าที่หัวหน้าตั้ง)
-- ============================================================================

-- 0. ตรวจฐานที่ migration นี้ต่อยอด -------------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.bom_gr_assignments') is null or to_regclass('public.bom_gr_records') is null or to_regclass('public.bom_jobs') is null then
    raise exception 'ไม่พบตารางมอบหมายงาน GR (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if to_regprocedure('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('public.app_bom_save_master(jsonb,bigint,text,jsonb,text)') is null
     or to_regprocedure('private.bom_gr_assigned_done(uuid)') is null or to_regprocedure('private.bom_gr_section(text)') is null
     or to_regprocedure('private.bom_client_actions()') is null or to_regprocedure('private.bom_staff_actions()') is null
     or to_regprocedure('private.bom_records(bigint)') is null or to_regprocedure('private.bom_gr_is_head(public.employees,text)') is null
     or to_regprocedure('private.bom_can_plan_orders(public.employees)') is null or to_regprocedure('private.bom_gr_today()') is null
     or to_regprocedure('private.bom_text(jsonb,text,integer,integer,text)') is null or to_regprocedure('private.bom_ms(timestamptz)') is null then
    raise exception 'ไม่พบฟังก์ชันของมอบหมายงาน GR ที่ migration นี้ต่อยอด (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bom_gr_assignments'
             and column_name in ('run_since', 'bill_from', 'worked_sec', 'unbilled_sec', 'started_at', 'submit_record', 'closed_by', 'closed_at', 'work_log')) then
    raise exception 'ตารางมอบหมายงาน GR มีคอลัมน์เวลาทำงานแล้ว (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

-- ตัวช่วยของ migration นี้เท่านั้น (อยู่ใน schema ชั่วคราว หายเมื่อจบการเชื่อมต่อ): แก้นิยามฟังก์ชันที่ใช้อยู่ด้วย replace ข้อความเดียว
-- ต้องพบข้อความเดิมพอดีหนึ่งที่ ไม่เช่นนั้นล้ม (นิยามของ production ไม่ตรงกับที่ migration นี้เขียนจาก)
-- migration ก่อนหน้าสร้าง pg_temp.patch_def ไว้ในเซสชันเดียวกัน (CLI รันทุกไฟล์บนการเชื่อมต่อเดียว) จึงลบก่อนสร้าง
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

-- 1. คอลัมน์และข้อบังคับ ---------------------------------------------------------------------------------------------------------------
alter table public.bom_gr_assignments
  add column run_since timestamptz,
  add column bill_from timestamptz,
  add column worked_sec integer not null default 0 check (worked_sec >= 0),
  add column unbilled_sec integer not null default 0 check (unbilled_sec >= 0),
  add column started_at timestamptz,
  add column submit_record uuid,
  add column closed_by uuid references public.employees(id) on delete set null,
  add column closed_at timestamptz,
  add column work_log jsonb not null default '[]'::jsonb check (jsonb_typeof(work_log) = 'array' and jsonb_array_length(work_log) <= 1000);
comment on column public.bom_gr_assignments.run_since is 'กำลังทำตั้งแต่ (null = พักอยู่ / ยังไม่เริ่ม) · startGrWork ตั้ง · pauseGrWork / ส่งครบยอด / ยืนยันปิด / ยกเลิก / เริ่มงานอื่น ล้าง';
comment on column public.bom_gr_assignments.bill_from is 'จุดเริ่มของช่วงที่กำลังทำซึ่งยังไม่ได้คิดเป็นชั่วโมงของผลที่ส่ง (ส่งงานขณะกำลังทำ = เริ่มนับใหม่จากตอนนั้น)';
comment on column public.bom_gr_assignments.unbilled_sec is 'วินาทีของช่วงที่พักแล้วซึ่งยังไม่ได้คิดเป็นชั่วโมงของผลที่ส่ง (ส่งงาน = 0)';
comment on column public.bom_gr_assignments.submit_record is 'ผลรายวันที่ส่งล่าสุดผ่าน submitGrWork · private.bom_gr_save_record ใช้ยืนยันว่าผลของพนักงาน GR มาจากการส่งงาน';

-- status เพิ่ม closed (ไม่รู้ชื่อ constraint ที่ระบบตั้งให้ จึงหาจากนิยาม)
do $$
declare
  v_name text;
begin
  for v_name in select c.conname from pg_constraint c
                where c.conrelid = 'public.bom_gr_assignments'::regclass and c.contype = 'c'
                  and pg_get_constraintdef(c.oid) like '%status%' and pg_get_constraintdef(c.oid) like '%''open''%' and pg_get_constraintdef(c.oid) not like '%cancel_reason%' loop
    execute format('alter table public.bom_gr_assignments drop constraint %I', v_name);
  end loop;
end $$;
alter table public.bom_gr_assignments add constraint bom_gr_assignments_status_check check (status in ('open', 'cancelled', 'closed'));
-- ชั่วโมงตามแผน (เจ้าของสั่ง 2026-12-22) = จำนวน ÷ เป้า/ชม. ระบบคิด ไม่ใช่ช่องที่หัวหน้ากรอก · งานหลายวันเกิน 24 ได้ ไม่เกิน 1000 (ตรงกับ GR_LIMITS.planHours ของ Pilot)
do $$
declare
  v_name text;
begin
  for v_name in select c.conname from pg_constraint c
                where c.conrelid = 'public.bom_gr_assignments'::regclass and c.contype = 'c'
                  and pg_get_constraintdef(c.oid) like '%hours%' and pg_get_constraintdef(c.oid) like '%24%' loop
    execute format('alter table public.bom_gr_assignments drop constraint %I', v_name);
  end loop;
end $$;
alter table public.bom_gr_assignments alter column hours type numeric(6, 2);
alter table public.bom_gr_assignments add constraint bom_gr_assignments_hours_check check (hours > 0 and hours <= 1000);
comment on column public.bom_gr_assignments.hours is 'ชั่วโมงตามแผน = จำนวน ÷ เป้า/ชม. ตอนมอบ (ปัด 2 ตำแหน่ง อย่างน้อย 0.01 ไม่เกิน 1000) ใช้คิดภาระงานต่อวันของผู้ทำ · ชั่วโมงที่ทำจริง = worked_sec';
alter table public.bom_gr_assignments add constraint bom_gr_assignments_run_check check (run_since is null or status = 'open');
alter table public.bom_gr_assignments add constraint bom_gr_assignments_closed_check check ((status = 'closed') = (closed_at is not null));
comment on table public.bom_gr_assignments is 'งานที่หัวหน้า GR / ฝ่ายวางแผนมอบให้พนักงาน GR (คน x งาน x ขั้น x วัน · ชั่วโมงและชิ้นที่มอบ) · พนักงานเริ่ม / พัก / ส่งงาน (เวลาทำงานอยู่ในแถว) · ส่งครบยอดแล้วหัวหน้ายืนยันปิด (closed) · เขียนผ่าน app_bom_save_master เท่านั้น';

-- 2. ยอดที่ทำแล้วของแถวมอบ: แถวที่ปิดแล้วยังอยู่ในลำดับแจกยอด (นิยามล่าสุด 20270302010000 + สถานะ closed) -------------------------------------
create or replace function private.bom_gr_assigned_done(p_asg uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select a.job_id, a.step_code, a.worker_id from public.bom_gr_assignments a where a.id = p_asg and a.status <> 'cancelled'
  ), ord as (
    -- มอบหมายที่ไม่ยกเลิก (เปิดอยู่หรือปิดแล้ว) ของผู้ทำคนเดียวกัน x งาน x ขั้น เรียงเก่าก่อน · before = ผลรวม qty ของแถวก่อนหน้า
    select a.id, a.qty, a.assigned_date, a.created_at,
           sum(a.qty) over (order by a.assigned_date, a.created_at, a.id) - a.qty as before,
           row_number() over (order by a.assigned_date, a.created_at, a.id) as rn
    from public.bom_gr_assignments a, me
    where a.job_id = me.job_id and a.step_code = me.step_code and a.worker_id = me.worker_id and a.status <> 'cancelled'
  ), total as (
    select coalesce(sum(r.good + r.reject), 0) as t
    from public.bom_gr_records r, me, ord
    where ord.rn = 1 and r.job_id = me.job_id and r.step_code = me.step_code and r.worker_id = me.worker_id and r.status = 'active'
      and r.work_date >= ord.assigned_date and r.created_at >= ord.created_at
  )
  select coalesce((select least(o.qty, greatest(0, t.t - o.before)) from ord o, total t where o.id = p_asg), 0)::integer
$$;
revoke all on function private.bom_gr_assigned_done(uuid) from public, anon, authenticated;

-- 3. ปิดช่วงที่กำลังทำ: บวกเวลา (วินาทีเต็ม) เข้า worked_sec / unbilled_sec · ปิดช่วงล่าสุดของ work_log · แถวที่พักอยู่แล้ว = ไม่ทำอะไร ---------------
create or replace function private.bom_gr_work_accrue(p_asg uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.bom_gr_assignments a set
    worked_sec = a.worked_sec + greatest(0, round(extract(epoch from (now() - a.run_since))))::integer,
    unbilled_sec = a.unbilled_sec + greatest(0, round(extract(epoch from (now() - coalesce(a.bill_from, a.run_since)))))::integer,
    work_log = case when jsonb_array_length(a.work_log) > 0 and not ((a.work_log -> -1) ? 'e')
                    then jsonb_set(a.work_log, '{-1,e}', to_jsonb(private.bom_ms(now()))) else a.work_log end,
    run_since = null,
    bill_from = null
  where a.id = p_asg and a.run_since is not null
$$;
revoke all on function private.bom_gr_work_accrue(uuid) from public, anon, authenticated;

-- 4. ตัวเขียน: startGrWork / pauseGrWork / submitGrWork / closeGrAssignment (แถวเดียว) -------------------------------------------------------
-- ลำดับตรวจ: รูปคำขอ -> แถวมอบ (โหมดเดียวกัน · ล็อก) -> ผู้เรียก (ปิด = หัวหน้า GR / ฝ่ายวางแผน · ที่เหลือ = ผู้ทำของแถวนั้นเท่านั้น) -> สถานะ
-- เริ่ม / ส่ง: ใบกำลังผลิต งานไม่พัก ฝ่ายวางแผนไม่ได้ปิดก่อนครบแผน ไม่รอฝ่ายวางแผนตัดสินการยกเลิกของฝ่ายขาย และยังไม่ครบยอดที่มอบ
-- คืน { jobs, orders } (ส่งงาน = ผลของตัวเขียนผลรายวันเดิม · อื่น ๆ = 0)
create or replace function private.bom_gr_save_work(p_actor public.employees, p_actor_name text, p_planner boolean, p_action text, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_test boolean := (select private.bom_test_mode());
  v_none constant jsonb := jsonb_build_object('jobs', 0, 'orders', 0);
  v_row jsonb;
  v_id text;
  v_rec_id text;
  v_asg public.bom_gr_assignments%rowtype;
  v_job public.bom_jobs%rowtype;
  v_ord public.bom_orders%rowtype;
  v_other uuid;
  v_bill integer;
  v_hours numeric;
  v_out jsonb;
begin
  if p_action not in ('startGrWork', 'pauseGrWork', 'submitGrWork', 'closeGrAssignment') then raise exception 'BOM_INVALID_GR'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) <> 1 then raise exception 'BOM_INVALID_GR'; end if;
  v_row := p_rows -> 0;
  if jsonb_typeof(v_row) <> 'object' then raise exception 'BOM_INVALID_GR'; end if;
  v_id := lower(private.bom_text(v_row, 'id', 40, 1, 'BOM_INVALID_GR'));
  if v_id !~ v_uuid then raise exception 'BOM_INVALID_GR'; end if;
  select * into v_asg from public.bom_gr_assignments a where a.is_test = v_test and a.id = v_id::uuid for update;
  if not found then raise exception 'BOM_INVALID_GR'; end if;
  if v_asg.changed_version > p_base and v_asg.changed_version <= p_cur then raise exception 'BOM_STALE'; end if;
  -- ล็อกแถวงาน (ลำดับเดียวกับการมอบ / ยกเลิก / บันทึกผล: แถวมอบ แล้วงาน)
  select * into v_job from public.bom_jobs j where j.id = v_asg.job_id for update;

  if p_action = 'closeGrAssignment' then
    if not (private.bom_gr_is_head(p_actor, 'GR') or private.bom_can_plan_orders(p_actor)) then raise exception 'BOM_FORBIDDEN'; end if;
    if v_asg.status <> 'open' or private.bom_gr_assigned_done(v_asg.id) < v_asg.qty then raise exception 'BOM_INVALID_TRANSITION'; end if;
    perform private.bom_gr_work_accrue(v_asg.id);
    update public.bom_gr_assignments set status = 'closed', closed_by = p_actor.id, closed_at = clock_timestamp(), updated_by = p_actor.id, updated_at = clock_timestamp()
    where id = v_asg.id;
    return v_none;
  end if;

  -- เริ่ม / พัก / ส่ง: เฉพาะผู้ทำของแถวนั้น (หัวหน้าและฝ่ายวางแผนกดแทนไม่ได้ · บันทึกแทนด้วยหน้าบันทึกผลรายวันตามเดิม)
  if v_asg.worker_id <> p_actor.id then raise exception 'BOM_FORBIDDEN'; end if;
  if v_asg.status <> 'open' then raise exception 'BOM_INVALID_TRANSITION'; end if;

  if p_action = 'pauseGrWork' then
    if v_asg.run_since is null then raise exception 'BOM_INVALID_TRANSITION'; end if;
    perform private.bom_gr_work_accrue(v_asg.id);
    update public.bom_gr_assignments set updated_by = p_actor.id, updated_at = clock_timestamp() where id = v_asg.id;
    return v_none;
  end if;

  select * into v_ord from public.bom_orders o where o.id = v_job.order_pk;
  -- งานที่เสร็จเพราะยอดถึงแผนยังเริ่ม / ส่งต่อได้ (มอบเกินยอดของใบ = ทำเผื่อสต็อก ต้องทำจนครบยอดที่มอบแล้วปิดได้) · ฝ่ายวางแผนปิดก่อนครบแผน = ไม่ได้ (เงื่อนไขเดียวกับ private.bom_gr_save_record)
  if v_ord.status not in ('released', 'in_progress') or v_job.status = 'hold'
     or (v_job.status = 'done' and v_job.qty_done + 0.000000001 < v_job.qty_planned) then raise exception 'BOM_INVALID_TRANSITION'; end if;
  if v_ord.sales_cancel_at is not null and v_ord.sales_cancel_choice is null then raise exception 'BOM_INVALID_TRANSITION'; end if;
  if private.bom_gr_assigned_done(v_asg.id) >= v_asg.qty then raise exception 'BOM_INVALID_TRANSITION'; end if;

  if p_action = 'startGrWork' then
    if v_asg.run_since is not null then raise exception 'BOM_INVALID_TRANSITION'; end if;
    -- ทำได้ทีละงาน: งานอื่นของคนเดียวกันที่กำลังทำอยู่ = พักให้
    for v_other in
      select a.id from public.bom_gr_assignments a
      where a.is_test = v_test and a.worker_id = p_actor.id and a.run_since is not null and a.id <> v_asg.id
      order by a.id
      for update
    loop
      perform private.bom_gr_work_accrue(v_other);
      update public.bom_gr_assignments set updated_by = p_actor.id, updated_at = clock_timestamp() where id = v_other;
    end loop;
    update public.bom_gr_assignments a set
      run_since = now(), bill_from = now(), started_at = coalesce(a.started_at, now()),
      work_log = case when jsonb_array_length(a.work_log) < 1000 then a.work_log || jsonb_build_array(jsonb_build_object('s', private.bom_ms(now()))) else a.work_log end,
      updated_by = p_actor.id, updated_at = clock_timestamp()
    where a.id = v_asg.id;
    return v_none;
  end if;

  -- submitGrWork: ต้องเคยกดเริ่มงาน · ชั่วโมง = เวลาที่ยังไม่ได้คิด (ช่วงที่พักแล้ว + ช่วงที่กำลังทำตั้งแต่ส่งครั้งก่อน)
  if v_asg.started_at is null then raise exception 'BOM_GR_START_FIRST'; end if;
  v_rec_id := lower(private.bom_text(v_row, 'recordId', 40, 1, 'BOM_INVALID_GR'));
  if v_rec_id !~ v_uuid then raise exception 'BOM_INVALID_GR'; end if;
  v_bill := v_asg.unbilled_sec + case when v_asg.run_since is null then 0
                                      else greatest(0, round(extract(epoch from (now() - coalesce(v_asg.bill_from, v_asg.run_since)))))::integer end;
  v_hours := least(24, greatest(0.01, round(v_bill / 3600.0, 2)));
  -- ผลรายวันผ่านตัวเขียนเดิม (ตรวจขั้นในแผน ผู้ทำ เหตุผล จำนวน ยอดของงานครบชุด) · submit_record = ผลนี้มาจากการส่งงานของแถวนี้
  update public.bom_gr_assignments set submit_record = v_rec_id::uuid where id = v_asg.id;
  v_out := private.bom_gr_save_record(p_actor, p_actor_name, p_planner, 'addGrRecord', jsonb_build_array(jsonb_build_object(
    'id', v_rec_id, 'jobId', v_job.job_no, 'stepCode', v_asg.step_code, 'workDate', to_char(private.bom_gr_today(), 'YYYY-MM-DD'),
    'workerId', p_actor.id::text, 'hours', v_hours, 'people', 1, 'good', v_row -> 'good', 'reject', coalesce(v_row -> 'reject', '0'::jsonb),
    'reason', coalesce(v_row -> 'reason', '""'::jsonb), 'note', coalesce(v_row -> 'note', '""'::jsonb))), p_base, p_cur);
  -- เวลาที่คิดเป็นชั่วโมงแล้วไม่นับซ้ำ · ครบยอดที่มอบ = หยุดนับเวลา รอหัวหน้ายืนยันปิด
  update public.bom_gr_assignments a set unbilled_sec = 0, bill_from = case when a.run_since is null then null else now() end,
    updated_by = p_actor.id, updated_at = clock_timestamp()
  where a.id = v_asg.id;
  if private.bom_gr_assigned_done(v_asg.id) >= v_asg.qty then perform private.bom_gr_work_accrue(v_asg.id); end if;
  return v_out;
end;
$$;
revoke all on function private.bom_gr_save_work(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 5. action และส่วน ------------------------------------------------------------------------------------------------------------------
select pg_temp.patch_def('private.bom_client_actions()'::regprocedure, '''assignGrWork'', ''cancelGrAssignment'',',
  '''assignGrWork'', ''cancelGrAssignment'', ''startGrWork'', ''pauseGrWork'', ''submitGrWork'', ''closeGrAssignment'',');
select pg_temp.patch_def('private.bom_staff_actions()'::regprocedure, '''assignGrWork'', ''cancelGrAssignment'',',
  '''assignGrWork'', ''cancelGrAssignment'', ''startGrWork'', ''pauseGrWork'', ''submitGrWork'', ''closeGrAssignment'',');
select pg_temp.patch_def('private.bom_gr_section(text)'::regprocedure, $f$when 'cancelGrAssignment' then 'grAssignments'$f$,
  $f$when 'cancelGrAssignment' then 'grAssignments'
    when 'startGrWork' then 'grAssignments'
    when 'pauseGrWork' then 'grAssignments'
    when 'submitGrWork' then 'grAssignments'
    when 'closeGrAssignment' then 'grAssignments'$f$);
revoke all on function private.bom_client_actions() from public, anon, authenticated;
revoke all on function private.bom_staff_actions() from public, anon, authenticated;
revoke all on function private.bom_gr_section(text) from public, anon, authenticated;
-- ตัวเขียนของส่วน grAssignments: นิยามใหม่ทั้งตัว (จากนิยามของ 20270302010000) ·
--   (ก) สี่ action ใหม่ไปตัวเขียนเวลาทำงาน (ก่อนด่านสิทธิ์ของการมอบ เพราะพนักงานเรียกได้) · (ข) ยกเลิกการมอบที่กำลังนับเวลา = หยุดนับก่อน (ข้อบังคับ bom_gr_assignments_run_check)
--   (ค) ฟอร์มมอบหมาย (เจ้าของสั่ง 2026-12-22): แถว { id, jobId, stepCode, workerId, qty, perHour } ไม่มี hours แล้ว
--       perHour = เป้า/ชม. ที่ 100% ของขั้น (ทุกแถวเท่ากัน 0 < perHour <= 100000) · ชั่วโมงตามแผนรายคน = round(qty / perHour, 2) อย่างน้อย 0.01 ไม่เกิน 1000
--       ยอดรวมเกินยอดของขั้นที่ยังไม่ได้มอบได้ (ทำเผื่อสต็อก) ไม่เกิน 10,000,000 · ขั้นที่ไม่เหลือยอดให้มอบแล้ว = BOM_GR_ASSIGN_EXCEEDS
--       เป้าที่ใช้มอบ = เป้ามาตรฐานของรหัสชิ้น × ขั้นในตั้งค่า GR (public.bom_gr_config แผนก GR · ต้องทำ/วันและค่าแรงต่อชิ้นของโมดูลต้นทุนอ่านค่านี้)
--       เปลี่ยน = แทนค่าเดิม คงจำนวนคน · ใหม่ = จำนวนคน 1 · ไม่มีแถวตั้งค่า = สร้างจากค่าเริ่มต้นของ GR · เท่าเดิม = ไม่แตะ · บันทึกตรวจสอบของ app_bom_save_master นับ grConfig +1 · มีคนแก้ตั้งค่าหลังหน้าจอโหลดและเป้าที่ส่งมาต่างจากค่าล่าสุด = BOM_STALE
create or replace function private.bom_gr_save_assignment(p_actor public.employees, p_actor_name text, p_planner boolean, p_action text, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_test boolean := (select private.bom_test_mode());
  v_today date := private.bom_gr_today();
  v_row jsonb;
  v_n integer;
  v_no text;
  v_step text;
  v_id text;
  v_worker_text text;
  v_hours numeric;
  v_qty numeric;
  v_per numeric;
  v_per_all numeric;
  v_total numeric := 0;
  v_norm jsonb := '[]'::jsonb;
  v_ids text[] := '{}';
  v_workers text[] := '{}';
  v_job public.bom_jobs%rowtype;
  v_ord public.bom_orders%rowtype;
  v_asg public.bom_gr_assignments%rowtype;
  v_cfg public.bom_gr_config%rowtype;
  v_default jsonb;
  v_targets jsonb;
  v_hit jsonb;
  v_target numeric;
  v_why text;
  v_config integer := 0;
begin
  if p_action in ('startGrWork', 'pauseGrWork', 'submitGrWork', 'closeGrAssignment') then
    return private.bom_gr_save_work(p_actor, p_actor_name, p_planner, p_action, p_rows, p_base, p_cur);
  end if;
  if p_action not in ('assignGrWork', 'cancelGrAssignment') then raise exception 'BOM_INVALID_GR'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'BOM_INVALID_GR'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n < 1 or v_n > 50 or (p_action = 'cancelGrAssignment' and v_n <> 1) then raise exception 'BOM_INVALID_GR'; end if;
  -- สิทธิ์: หัวหน้าแผนก GR หรือฝ่ายวางแผนของใบสั่งผลิต (ไม่ใช่ผู้จัดการแผนกอื่นในสายผลิต) · พนักงาน GR มอบงานหรือตั้งเป้าไม่ได้
  if not (private.bom_gr_is_head(p_actor, 'GR') or private.bom_can_plan_orders(p_actor)) then raise exception 'BOM_FORBIDDEN'; end if;

  if p_action = 'cancelGrAssignment' then
    v_row := p_rows -> 0;
    if jsonb_typeof(v_row) <> 'object' then raise exception 'BOM_INVALID_GR'; end if;
    v_id := lower(private.bom_text(v_row, 'id', 40, 1, 'BOM_INVALID_GR'));
    if v_id !~ v_uuid then raise exception 'BOM_INVALID_GR'; end if;
    v_why := private.bom_text(v_row, 'reason', 200, 3, 'BOM_INVALID_GR');
    select * into v_asg from public.bom_gr_assignments a where a.is_test = v_test and a.id = v_id::uuid for update;
    if not found then raise exception 'BOM_INVALID_GR'; end if;
    if v_asg.changed_version > p_base and v_asg.changed_version <= p_cur then raise exception 'BOM_STALE'; end if;
    select * into v_job from public.bom_jobs j where j.id = v_asg.job_id for update;
    if v_asg.status <> 'open' then raise exception 'BOM_INVALID_TRANSITION'; end if;
    -- แถวนี้มียอดทำแล้ว (done > 0 ตามการแบ่งยอดเก่าก่อน) = กำลังทำอยู่ ยกเลิกไม่ได้
    if private.bom_gr_assigned_done(v_asg.id) > 0 then
      raise exception 'BOM_GR_ASSIGN_STARTED';
    end if;
    perform private.bom_gr_work_accrue(v_asg.id);
    update public.bom_gr_assignments set status = 'cancelled', cancel_reason = v_why, updated_by = p_actor.id, updated_at = clock_timestamp() where id = v_asg.id;
    return jsonb_build_object('jobs', 0, 'orders', 0);
  end if;

  -- assignGrWork: รูปแถว
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'BOM_INVALID_GR'; end if;
    v_id := lower(private.bom_text(v_row, 'id', 40, 1, 'BOM_INVALID_GR'));
    if v_id !~ v_uuid or v_id = any (v_ids) then raise exception 'BOM_INVALID_GR'; end if;
    v_ids := v_ids || v_id;
    if v_no is null then
      v_no := private.bom_text(v_row, 'jobId', 40, 1, 'BOM_INVALID_GR');
      if v_no !~ '^[A-Za-z0-9._-]{1,40}$' then raise exception 'BOM_INVALID_GR'; end if;
      v_step := upper(private.bom_text(v_row, 'stepCode', 20, 1, 'BOM_INVALID_GR'));
    elsif private.bom_text(v_row, 'jobId', 40, 1, 'BOM_INVALID_GR') <> v_no or upper(private.bom_text(v_row, 'stepCode', 20, 1, 'BOM_INVALID_GR')) <> v_step then
      raise exception 'BOM_INVALID_GR';
    end if;
    v_worker_text := lower(private.bom_text(v_row, 'workerId', 40, 1, 'BOM_INVALID_GR'));
    if v_worker_text !~ v_uuid or v_worker_text = any (v_workers) then raise exception 'BOM_INVALID_GR'; end if;
    v_workers := v_workers || v_worker_text;
    -- เป้า/ชม. ของขั้น: ทุกแถวเท่ากัน
    v_per := private.bom_num(v_row -> 'perHour', 'BOM_INVALID_GR', 0, 100000);
    if v_per is null or v_per <= 0 or (v_per_all is not null and v_per <> v_per_all) then raise exception 'BOM_INVALID_GR'; end if;
    v_per_all := v_per;
    v_qty := private.bom_num(v_row -> 'qty', 'BOM_INVALID_GR', 1, 10000000);
    if v_qty is null or v_qty <> trunc(v_qty) then raise exception 'BOM_INVALID_GR'; end if;
    -- ชั่วโมงตามแผน = จำนวน ÷ เป้า (ระบบคิด · ชั่วโมงที่ทำจริงมาจากเริ่ม / พักงาน)
    v_hours := greatest(0.01, round(v_qty / v_per, 2));
    if v_hours > 1000 then raise exception 'BOM_INVALID_GR'; end if;
    v_total := v_total + v_qty;
    v_norm := v_norm || jsonb_build_array(jsonb_build_object('id', v_id, 'worker', v_worker_text, 'hours', v_hours, 'qty', v_qty));
  end loop;
  if v_total > 10000000 then raise exception 'BOM_INVALID_GR'; end if;

  -- งาน GR ของโหมดเดียวกัน (ล็อกแถวงาน: การมอบและการบันทึกผลของงานเดียวกันต่อคิวกัน)
  select * into v_job from public.bom_jobs j where j.is_test = v_test and j.job_no = v_no for update;
  if not found or v_job.dept <> 'GR' then raise exception 'BOM_INVALID_GR'; end if;
  select * into v_ord from public.bom_orders o where o.id = v_job.order_pk;
  if v_ord.status not in ('released', 'in_progress') or v_job.status in ('done', 'hold') then raise exception 'BOM_INVALID_TRANSITION'; end if;
  -- ฝ่ายขายยกเลิกใบกลางทางและฝ่ายวางแผนยังไม่ตัดสิน = ใบไม่รับงานใหม่ (เหมือน requireTakingWork ฝั่ง Pilot)
  if v_ord.sales_cancel_at is not null and v_ord.sales_cancel_choice is null then raise exception 'BOM_INVALID_TRANSITION'; end if;
  -- ขั้นต้องอยู่ในขั้นตอนของงาน (ต้องทำของขั้น = qtyTarget ในแผน)
  select (s.value ->> 'qtyTarget')::numeric into v_target
  from public.bom_gr_job_plans p cross join lateral jsonb_array_elements(p.steps) as s(value)
  where p.job_id = v_job.id and s.value ->> 'code' = v_step;
  if v_target is null then raise exception 'BOM_INVALID_GR'; end if;
  -- ผู้ทำทุกคนเป็นพนักงานแผนก GR ของโหมดเดียวกัน (ใช้งานจริง = active · บัญชีทดสอบ inactive เสมอตามข้อบังคับ employees_test_persona_inert)
  if exists (select 1 from unnest(v_workers) as w(id)
             where not exists (select 1 from public.employees e join public.departments d on d.id = e.department_id
                               where e.id = w.id::uuid and (e.is_active or e.is_test) and e.is_test = v_test and d.code = 'GR')) then
    raise exception 'BOM_INVALID_GR';
  end if;
  -- id เดิม (กดซ้ำ / ส่งซ้ำ) = ไม่นับซ้ำ
  if exists (select 1 from public.bom_gr_assignments a where a.id = any (v_ids::uuid[])) then raise exception 'BOM_INVALID_GR'; end if;
  -- คนเดียวกันมีมอบหมายเปิดอยู่ของงาน x ขั้นนี้แล้ว (ยังทำไม่ถึงยอด) = มอบซ้ำไม่ได้
  if exists (select 1 from public.bom_gr_assignments a
             where a.job_id = v_job.id and a.step_code = v_step and a.status = 'open' and a.worker_id = any (v_workers::uuid[])
               and private.bom_gr_assigned_done(a.id) < a.qty) then
    raise exception 'BOM_INVALID_TRANSITION';
  end if;
  -- ขั้นที่มอบครบแล้ว (ไม่เหลือยอดที่ยังไม่ได้มอบ) มอบเพิ่มไม่ได้ · ยังเหลือ = มอบเกินยอดของใบได้ (ทำเผื่อสต็อก)
  if private.bom_gr_step_open_remaining(v_job.id, v_step, v_target) < 1 then raise exception 'BOM_GR_ASSIGN_EXCEEDS'; end if;

  for v_row in select value from jsonb_array_elements(v_norm) loop
    insert into public.bom_gr_assignments (id, is_test, job_id, step_code, worker_id, assigned_date, hours, qty, created_by)
    values ((v_row ->> 'id')::uuid, v_test, v_job.id, v_step, (v_row ->> 'worker')::uuid, v_today, (v_row ->> 'hours')::numeric, (v_row ->> 'qty')::integer, p_actor.id);
  end loop;

  -- เป้ามาตรฐานของรหัสชิ้น × ขั้น (ตั้งค่า GR) · รหัสชิ้นของงานต้องอยู่ในทะเบียน (กติกาเดียวกับ private.bom_gr_save_config)
  if not exists (select 1 from public.bom_items i where i.is_test = v_test and i.code = v_job.item_code) then raise exception 'BOM_INVALID_GR'; end if;
  select * into v_cfg from public.bom_gr_config c where c.is_test = v_test and c.dept = 'GR' for update;
  if not found then
    v_default := private.bom_dept_default_config('GR');
    v_targets := coalesce(v_default -> 'targets', '[]'::jsonb);
  else
    v_targets := v_cfg.targets;
  end if;
  select t.value into v_hit from jsonb_array_elements(v_targets) t
  where t.value ->> 'itemCode' = v_job.item_code and t.value ->> 'stepCode' = v_step limit 1;
  if v_hit is null or (v_hit ->> 'perHour')::numeric is distinct from v_per_all then
    -- ตั้งค่าถูกแก้หลังหน้าจอโหลด และเป้าที่ส่งมาต่างจากค่าล่าสุด: เป้าที่ระบบใส่ให้ในฟอร์มเก่าต้องไม่ทับเป้าที่คนอื่นเพิ่งตั้ง (ด่านเดียวกับ private.bom_gr_save_config)
    if v_cfg.id is not null and v_cfg.changed_version > p_base and v_cfg.changed_version <= p_cur then raise exception 'BOM_STALE'; end if;
    if v_hit is null then
      if jsonb_array_length(v_targets) >= 2000 then raise exception 'BOM_INVALID_GR'; end if;
      v_targets := v_targets || jsonb_build_array(jsonb_build_object('itemCode', v_job.item_code, 'stepCode', v_step, 'perHour', trim_scale(v_per_all), 'people', 1));
    else
      select coalesce(jsonb_agg(case when t.value ->> 'itemCode' = v_job.item_code and t.value ->> 'stepCode' = v_step
                                     then t.value || jsonb_build_object('perHour', trim_scale(v_per_all)) else t.value end order by t.ord), '[]'::jsonb)
        into v_targets
      from jsonb_array_elements(v_targets) with ordinality as t(value, ord);
    end if;
    if v_cfg.id is not null then
      update public.bom_gr_config set targets = v_targets, updated_by = p_actor.id, updated_at = now() where id = v_cfg.id;
    else
      insert into public.bom_gr_config (is_test, dept, steps, reasons, targets, updated_by)
      values (v_test, 'GR', v_default -> 'steps', v_default -> 'reasons', v_targets, p_actor.id);
    end if;
    v_config := 1;
  end if;
  return jsonb_build_object('jobs', 0, 'orders', 0, 'config', v_config);
end;
$$;
revoke all on function private.bom_gr_save_assignment(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- บันทึกตรวจสอบ: การมอบที่เปลี่ยนเป้ามาตรฐานนับ grConfig +1 เหมือน saveGrConfig
select pg_temp.patch_def('public.app_bom_save_master(jsonb,bigint,text,jsonb,text)'::regprocedure,
  $f$      if (v_gr ->> 'jobs')::integer > 0 then$f$,
  $f$      if coalesce((v_gr ->> 'config')::integer, 0) > 0 then
        v_counts := v_counts || jsonb_build_object('grConfig', jsonb_build_object('upsert', (v_gr ->> 'config')::integer));
      end if;
      if (v_gr ->> 'jobs')::integer > 0 then$f$);
revoke all on function public.app_bom_save_master(jsonb, bigint, text, jsonb, text) from public, anon;
grant execute on function public.app_bom_save_master(jsonb, bigint, text, jsonb, text) to authenticated;

-- 6. พนักงาน GR: เพิ่มผลได้เฉพาะผ่านการส่งงาน · แก้ชั่วโมงเองไม่ได้ (วางหลังด่านเดิมทั้งหมด: ผิดแบบเดิม = รหัสเดิมก่อน) ------------------------------
select pg_temp.patch_def('private.bom_gr_save_record(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$  if p_action <> 'addGrRecord' and jsonb_array_length(v_rec.edits) >= 100 then raise exception 'BOM_INVALID_GR'; end if;$f$,
  $f$  -- เริ่ม / พัก / ส่งงาน (20270303010000): พนักงาน GR เพิ่มผลได้เฉพาะผลที่ submitGrWork ของแถวมอบที่เปิดอยู่ของตัวเองกำลังส่ง (submit_record)
  if p_action = 'addGrRecord' and not v_lead and v_job.dept = 'GR' and not exists (
       select 1 from public.bom_gr_assignments a
       where a.is_test = (select private.bom_test_mode()) and a.submit_record = v_id::uuid and a.worker_id = p_actor.id
         and a.job_id = v_job.id and a.step_code = v_step and a.status = 'open') then
    raise exception 'BOM_GR_START_FIRST';
  end if;
  -- ชั่วโมงของพนักงาน GR มาจากเวลาเริ่มถึงพัก: พนักงานแก้ชั่วโมงเองไม่ได้ (หัวหน้า / ฝ่ายวางแผนแก้ได้)
  if p_action = 'editGrRecord' and not v_lead and v_job.dept = 'GR' and v_hours is distinct from v_rec.hours then
    raise exception 'BOM_GR_HOURS_LOCKED';
  end if;
  if p_action <> 'addGrRecord' and jsonb_array_length(v_rec.edits) >= 100 then raise exception 'BOM_INVALID_GR'; end if;$f$);
revoke all on function private.bom_gr_save_record(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 7. ชุดเรคอร์ด grAssignments (snapshot + ส่วนต่าง): ช่องเวลาทำงานและการปิด (ms · วินาที) ------------------------------------------------------
select pg_temp.patch_def('private.bom_records(bigint)'::regprocedure,
  $f$          'updatedAt', private.bom_ms(a.updated_at))
        order by a.created_at, a.id)
      from public.bom_gr_assignments a$f$,
  $f$          'updatedAt', private.bom_ms(a.updated_at),
          'runSince', private.bom_ms(a.run_since), 'billFrom', private.bom_ms(a.bill_from), 'workedSec', a.worked_sec, 'unbilledSec', a.unbilled_sec,
          'startedAt', private.bom_ms(a.started_at), 'closedBy', case when a.closed_at is null then null else coalesce(private.bom_person(a.closed_by), '') end,
          'closedAt', private.bom_ms(a.closed_at))
        order by a.created_at, a.id)
      from public.bom_gr_assignments a$f$);
revoke all on function private.bom_records(bigint) from public, anon, authenticated;

drop function if exists pg_temp.patch_def(regprocedure, text, text);
