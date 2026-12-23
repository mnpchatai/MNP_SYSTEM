-- ============================================================================
-- เวลาทำงานและ OT ของงานที่ได้รับมอบ GR / PT / BG / PK (ต่อยอด 20270303010000 + 20270304010000)
--
-- เจ้าของสั่ง 2026-12-23
--   1) เวลาที่ทำหลัง 17:00 (เวลาไทย) ทุกวันเป็น OT ทั้งหมด (พัก 17:00 แล้วเริ่มใหม่ 17:05 / 18:00 ก็เป็น OT) · วันอาทิตย์ 08:00-17:00 ไม่เป็น OT
--   2) ไม่กดพักตอน 17:00 = นาฬิกาหยุดเองที่ 17:00 เว้นแต่กด "ทำ OT" (startGrOt) ไว้ก่อน · เริ่มงานหลัง 17:00 = OT เอง
--      กด ทำ OT แล้วมีผลทั้งวันกับทุกงานของคนนั้น (พัก / สลับงานก่อน 17:00 ไม่ต้องกดใหม่) · เริ่มหลังเที่ยงคืนถึง 08:00 = เวลาปกติ
--      OT ที่ไม่กดพักหยุดเองตอนเที่ยงคืนของวันนั้น
--   3) พักเที่ยง 12:00-13:00 หักออกอัตโนมัติ
--   4) หัวหน้าของแผนกของงานหรือฝ่ายวางแผนต้องยืนยัน OT ได้ทั้งก่อนทำและหลังทำ (confirmGrOt)
--      ก่อนทำ = วันนี้ของงานที่เปิดอยู่ · หลังทำ = วันใดก็ได้ที่มีเวลา OT · ยืนยันแล้วครอบคลุม OT ของงานนั้นทั้งวัน
--      OT ของหัวหน้าแผนกเอง: ผู้จัดการโรงงาน (factory_manager) ยืนยันเท่านั้น
--      OT ที่ยังไม่ยืนยันยังนับเป็นชั่วโมงของผลที่ส่งตามเวลาทำจริง (สถานะยืนยันไม่เปลี่ยนชั่วโมง)
--
-- สิ่งที่เพิ่ม
--   public.bom_gr_assignments: run_ot (ช่วงที่กำลังทำนับเลย 17:00 ได้) · ot_days ({ "YYYY-MM-DD": { s: วินาที OT, c: ผู้ยืนยัน, t: เวลายืนยัน ms, o: true = กด ทำ OT ของวันนั้น } })
--   private.bom_work_now() = now() (จุดเดียวที่นาฬิกางานอ่านเวลา · pgTAP แทนค่าในธุรกรรมของเทสต์ให้ผลไม่ขึ้นกับเวลาที่รัน)
--   private.bom_work_end(timestamptz, boolean) · private.bom_work_split(...) · private.bom_gr_confirm_ot(...)
--   action (ส่วน grAssignments): startGrOt { id } ผู้ทำ · confirmGrOt [{ id, workDate }] 1-50 แถว หัวหน้า / ฝ่ายวางแผน
--   ชุด grAssignments ของ snapshot / ส่วนต่าง: + runOt otDays [{ date, sec, on, confirmedBy, confirmedAt }] workerHead (ผู้ทำเป็นหัวหน้าของแผนกงาน)
-- นิยามใหม่ทั้งตัว: private.bom_gr_work_accrue(uuid) (20270303010000) · private.bom_gr_save_work(...) (20270303010000 + 20270304010000)
-- แก้ในที่ด้วย replace: private.bom_client_actions() · private.bom_staff_actions() · private.bom_gr_section(text) · private.bom_gr_save_assignment(...) · private.bom_records(bigint)
-- ลายเซ็น / security definer / search_path / สิทธิ์ เหมือนเดิม · ไม่แตะด่านโหมดทดสอบ
--
-- ลำดับ deploy: ต้อง apply ไฟล์นี้ที่ production (ด้วยการอนุมัติของผู้ใช้ ครั้งนี้เท่านั้น) ก่อน merge ตาม "Deployment order" ใน AGENTS.md
--   ก่อน apply: เทียบ md5(pg_get_functiondef(oid)) ของเจ็ดฟังก์ชันข้างบนกับ stack ที่ผ่าน db:test แล้ว apply "ไฟล์ที่อยู่บน branch" ตรง ๆ
--   Pilot ใหม่ + ฐานข้อมูลเก่า: ปุ่ม OT ถูกปฏิเสธ และหน้าจอแสดงเวลาหยุดที่ 17:00 ทั้งที่ฐานข้อมูลยังนับ = ห้าม merge ก่อน apply
--   Pilot เก่า + ฐานข้อมูลใหม่: ไม่มีปุ่ม ทำ OT และหน้าจอยังเดินเลย 17:00 / ไม่หักพักเที่ยง ทั้งที่ฐานข้อมูลหยุดแล้ว = apply แล้ว merge ติดกัน ก่อน 16:00 หรือนอกเวลางาน
--   แถวที่กำลังทำตอน apply: เริ่มตั้งแต่ 17:00 = เป็น OT · เริ่มก่อน 17:00 = นับถึง 17:00 ของวันที่เริ่ม (นับแถว run_since is not null ก่อน apply)
--
-- Rollback (ข้อมูลทดสอบเท่านั้น): create or replace เจ็ดฟังก์ชันกลับด้วยนิยามเดิม แล้ว drop สี่ฟังก์ชันใหม่ และคอลัมน์ run_ot, ot_days
-- ============================================================================

-- 0. ตรวจฐาน ----------------------------------------------------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.bom_gr_save_work(public.employees,text,boolean,text,jsonb,bigint,bigint)') is null
     or to_regprocedure('private.bom_gr_work_accrue(uuid)') is null
     or pg_get_functiondef('private.bom_gr_save_work(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure) not like '%private.bom_gr_is_head(p_actor, v_job.dept)%' then
    raise exception 'ไม่พบเวลาทำงานของงานที่ได้รับมอบ (ฐานไม่ใช่ฉบับที่คาดไว้)';
  end if;
end $$;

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

-- 1. คอลัมน์ ------------------------------------------------------------------------------------------------------------------------
alter table public.bom_gr_assignments
  add column run_ot boolean not null default false,
  add column ot_days jsonb not null default '{}'::jsonb check (jsonb_typeof(ot_days) = 'object');
comment on column public.bom_gr_assignments.run_ot is 'ช่วงที่กำลังทำนับเลย 17:00 ได้ (กด ทำ OT หรือเริ่มหลัง 17:00) · ไม่ใช่ = หยุดเองที่ 17:00';
comment on column public.bom_gr_assignments.ot_days is 'OT รายวัน { "YYYY-MM-DD": { s: วินาที, c: employees.id ผู้ยืนยัน, t: เวลายืนยัน (ms), o: true = กด ทำ OT ของวันนั้น } } · s = 0 = ยังไม่มีเวลา OT';

-- 2. กติกาเวลา (ตรงกับ grWorkSpan ใน modules/bom-rules.js) -----------------------------------------------------------------------------
create function private.bom_work_now()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now() $$;

-- เวลาที่ช่วงซึ่งเริ่มตอน p_since หยุดเอง: 17:00 ของวันนั้น · OT = เที่ยงคืน
create function private.bom_work_end(p_since timestamptz, p_ot boolean)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('day', p_since at time zone 'Asia/Bangkok') + case when p_ot then interval '24 hours' else interval '17 hours' end) at time zone 'Asia/Bangkok'
$$;

-- วินาทีทำงาน (หักพักเที่ยง) และวินาที OT ของช่วงที่เริ่มตอน p_since นับเฉพาะ p_from ถึง p_to
create function private.bom_work_split(p_since timestamptz, p_from timestamptz, p_to timestamptz, p_ot boolean, out normal_sec integer, out ot_sec integer)
language sql
stable
set search_path = ''
as $$
  with b as (
    select greatest(p_from, p_since) as f, least(p_to, private.bom_work_end(p_since, p_ot)) as t, private.bom_work_end(p_since, false) as five
  )
  select greatest(0, round(greatest(0, extract(epoch from least(t, five) - f))
                         - greatest(0, extract(epoch from least(t, five - interval '4 hours') - greatest(f, five - interval '5 hours')))))::integer,
         case when p_ot then greatest(0, round(extract(epoch from t - greatest(f, five))))::integer else 0 end
  from b
$$;
revoke all on function private.bom_work_now() from public, anon, authenticated;
revoke all on function private.bom_work_end(timestamptz, boolean) from public, anon, authenticated;
revoke all on function private.bom_work_split(timestamptz, timestamptz, timestamptz, boolean) from public, anon, authenticated;

-- แถวที่กำลังทำอยู่ตอน apply และเริ่มหลัง 17:00 = ช่วง OT ตามกติกาใหม่
update public.bom_gr_assignments set run_ot = true where run_since is not null and run_since >= private.bom_work_end(run_since, false);

-- 3. ปิดช่วงที่กำลังทำ: เวลาไม่เกินจุดที่หยุดเอง · OT สะสมลงวันที่เริ่มช่วง (คงการยืนยันของวันนั้น) -----------------------------------------------
create or replace function private.bom_gr_work_accrue(p_asg uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.bom_gr_assignments a set
    worked_sec = a.worked_sec + w.normal_sec + w.ot_sec,
    unbilled_sec = a.unbilled_sec + u.normal_sec + u.ot_sec,
    ot_days = case when w.ot_sec > 0 then a.ot_days || jsonb_build_object(d.day, coalesce(a.ot_days -> d.day, '{}'::jsonb)
                     || jsonb_build_object('s', coalesce((a.ot_days -> d.day ->> 's')::integer, 0) + w.ot_sec)) else a.ot_days end,
    work_log = case when jsonb_array_length(a.work_log) > 0 and not ((a.work_log -> -1) ? 'e')
                    then jsonb_set(a.work_log, '{-1,e}', to_jsonb(private.bom_ms(least(private.bom_work_now(), private.bom_work_end(a.run_since, a.run_ot))))) else a.work_log end,
    run_since = null,
    bill_from = null,
    run_ot = false
  from public.bom_gr_assignments s
    cross join lateral private.bom_work_split(s.run_since, s.run_since, private.bom_work_now(), s.run_ot) w
    cross join lateral private.bom_work_split(s.run_since, coalesce(s.bill_from, s.run_since), private.bom_work_now(), s.run_ot) u
    cross join lateral (select to_char(s.run_since at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as day) d
  where a.id = p_asg and s.id = a.id and a.run_since is not null
$$;
revoke all on function private.bom_gr_work_accrue(uuid) from public, anon, authenticated;

-- 4. ตัวเขียนของผู้ทำ (นิยามล่าสุด 20270303010000 + 20270304010000): + startGrOt · เริ่มใหม่หลังนาฬิกาหยุดเอง · ชั่วโมงตามกติกาเวลา -----------------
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
  v_now timestamptz := private.bom_work_now();
  v_today text := to_char(private.bom_work_now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD');
begin
  if p_action not in ('startGrWork', 'startGrOt', 'pauseGrWork', 'submitGrWork', 'closeGrAssignment') then raise exception 'BOM_INVALID_GR'; end if;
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
    if not (private.bom_gr_is_head(p_actor, v_job.dept) or private.bom_can_plan_orders(p_actor)) then raise exception 'BOM_FORBIDDEN'; end if;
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

  -- ทำ OT ต่อ: กดก่อน 17:00 ขณะกำลังทำ = นาฬิกาไม่หยุดเองที่ 17:00 (หลัง 17:00 นาฬิกาหยุดไปแล้ว ใช้ startGrWork เริ่มใหม่ นับเป็น OT เอง)
  if p_action = 'startGrOt' then
    if v_asg.run_since is null or v_asg.run_ot or v_now >= private.bom_work_end(v_asg.run_since, false) then raise exception 'BOM_INVALID_TRANSITION'; end if;
    -- o = เปิด OT ของวันนี้ไว้: ช่วงใหม่ของคนนี้วันนี้ (ทุกงาน) เป็น OT ต่อ
    update public.bom_gr_assignments a set run_ot = true,
      ot_days = a.ot_days || jsonb_build_object(v_today, jsonb_build_object('s', 0) || coalesce(a.ot_days -> v_today, '{}'::jsonb) || '{"o": true}'::jsonb),
      updated_by = p_actor.id, updated_at = clock_timestamp() where a.id = v_asg.id;
    return v_none;
  end if;

  select * into v_ord from public.bom_orders o where o.id = v_job.order_pk;
  -- งานที่เสร็จเพราะยอดถึงแผนยังเริ่ม / ส่งต่อได้ (มอบเกินยอดของใบ = ทำเผื่อสต็อก ต้องทำจนครบยอดที่มอบแล้วปิดได้) · ฝ่ายวางแผนปิดก่อนครบแผน = ไม่ได้ (เงื่อนไขเดียวกับ private.bom_gr_save_record)
  if v_ord.status not in ('released', 'in_progress') or v_job.status = 'hold'
     or (v_job.status = 'done' and v_job.qty_done + 0.000000001 < v_job.qty_planned) then raise exception 'BOM_INVALID_TRANSITION'; end if;
  if v_ord.sales_cancel_at is not null and v_ord.sales_cancel_choice is null then raise exception 'BOM_INVALID_TRANSITION'; end if;
  if private.bom_gr_assigned_done(v_asg.id) >= v_asg.qty then raise exception 'BOM_INVALID_TRANSITION'; end if;

  if p_action = 'startGrWork' then
    -- ช่วงเดิมหยุดเองไปแล้ว (17:00 / เที่ยงคืนของ OT) = ปิดช่วงนั้นก่อนแล้วเริ่มช่วงใหม่ · ยังนับอยู่ = เริ่มซ้ำไม่ได้
    if v_asg.run_since is not null then
      if v_now < private.bom_work_end(v_asg.run_since, v_asg.run_ot) then raise exception 'BOM_INVALID_TRANSITION'; end if;
      perform private.bom_gr_work_accrue(v_asg.id);
    end if;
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
      run_since = v_now, bill_from = v_now, started_at = coalesce(a.started_at, v_now),
      run_ot = v_now >= private.bom_work_end(v_now, false)
        or exists (select 1 from public.bom_gr_assignments o where o.is_test = v_test and o.worker_id = p_actor.id and (o.ot_days -> v_today) ? 'o'),
      work_log = case when jsonb_array_length(a.work_log) < 1000 then a.work_log || jsonb_build_array(jsonb_build_object('s', private.bom_ms(v_now))) else a.work_log end,
      updated_by = p_actor.id, updated_at = clock_timestamp()
    where a.id = v_asg.id;
    return v_none;
  end if;

  -- submitGrWork: ต้องเคยกดเริ่มงาน · ชั่วโมง = เวลาที่ยังไม่ได้คิด (ช่วงที่พักแล้ว + ช่วงที่กำลังทำตั้งแต่ส่งครั้งก่อน)
  if v_asg.started_at is null then raise exception 'BOM_GR_START_FIRST'; end if;
  v_rec_id := lower(private.bom_text(v_row, 'recordId', 40, 1, 'BOM_INVALID_GR'));
  if v_rec_id !~ v_uuid then raise exception 'BOM_INVALID_GR'; end if;
  v_bill := v_asg.unbilled_sec + case when v_asg.run_since is null then 0
                                      else (select s.normal_sec + s.ot_sec from private.bom_work_split(v_asg.run_since, coalesce(v_asg.bill_from, v_asg.run_since), v_now, v_asg.run_ot) s) end;
  v_hours := least(24, greatest(0.01, round(v_bill / 3600.0, 2)));
  -- ผลรายวันผ่านตัวเขียนเดิม (ตรวจขั้นในแผน ผู้ทำ เหตุผล จำนวน ยอดของงานครบชุด) · submit_record = ผลนี้มาจากการส่งงานของแถวนี้
  update public.bom_gr_assignments set submit_record = v_rec_id::uuid where id = v_asg.id;
  v_out := private.bom_gr_save_record(p_actor, p_actor_name, p_planner, 'addGrRecord', jsonb_build_array(jsonb_build_object(
    'id', v_rec_id, 'jobId', v_job.job_no, 'stepCode', v_asg.step_code, 'workDate', to_char(private.bom_gr_today(), 'YYYY-MM-DD'),
    'workerId', p_actor.id::text, 'hours', v_hours, 'people', 1, 'good', v_row -> 'good', 'reject', coalesce(v_row -> 'reject', '0'::jsonb),
    'reason', coalesce(v_row -> 'reason', '""'::jsonb), 'note', coalesce(v_row -> 'note', '""'::jsonb))), p_base, p_cur);
  -- เวลาที่คิดเป็นชั่วโมงแล้วไม่นับซ้ำ · ครบยอดที่มอบ = หยุดนับเวลา รอหัวหน้ายืนยันปิด
  update public.bom_gr_assignments a set unbilled_sec = 0, bill_from = case when a.run_since is null then null else v_now end,
    updated_by = p_actor.id, updated_at = clock_timestamp()
  where a.id = v_asg.id;
  if private.bom_gr_assigned_done(v_asg.id) >= v_asg.qty then perform private.bom_gr_work_accrue(v_asg.id); end if;
  return v_out;
end;
$$;
revoke all on function private.bom_gr_save_work(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 5. ยืนยัน OT: แถว { id, workDate } 1-50 แถว · หัวหน้าของแผนกของงานหรือฝ่ายวางแผน (OT ของหัวหน้าแผนก = ผู้จัดการโรงงาน) · ยืนยันแล้ว = ข้าม (คงผู้ยืนยันคนแรก) ---------------------
create function private.bom_gr_confirm_ot(p_actor public.employees, p_rows jsonb, p_base bigint, p_cur bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_test boolean := (select private.bom_test_mode());
  v_now timestamptz := private.bom_work_now();
  v_today text := to_char(private.bom_work_now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD');
  v_row jsonb;
  v_id text;
  v_day text;
  v_dept text;
  v_seen text[] := '{}';
  v_asg public.bom_gr_assignments%rowtype;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 50 then raise exception 'BOM_INVALID_GR'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r.value) <> 'object') then raise exception 'BOM_INVALID_GR'; end if;
  -- ล็อกตามลำดับ id: สองคนยืนยันพร้อมกันไม่ค้างกัน
  for v_row in select r.value from jsonb_array_elements(p_rows) r order by lower(r.value ->> 'id'), r.value ->> 'workDate' loop
    v_id := lower(private.bom_text(v_row, 'id', 40, 1, 'BOM_INVALID_GR'));
    v_day := private.bom_text(v_row, 'workDate', 10, 10, 'BOM_INVALID_GR');
    if v_id !~ v_uuid or v_day !~ '^\d{4}-\d{2}-\d{2}$' or (v_id || v_day) = any (v_seen) then raise exception 'BOM_INVALID_GR'; end if;
    v_seen := v_seen || (v_id || v_day);
    select * into v_asg from public.bom_gr_assignments a where a.is_test = v_test and a.id = v_id::uuid for update;
    if not found then raise exception 'BOM_INVALID_GR'; end if;
    select j.dept into v_dept from public.bom_jobs j where j.id = v_asg.job_id;
    if (select private.bom_gr_is_head(e, v_dept) from public.employees e where e.id = v_asg.worker_id) then
      if private.employee_role_code(p_actor.id) is distinct from 'factory_manager' then raise exception 'BOM_FORBIDDEN'; end if;
    elsif not (private.bom_gr_is_head(p_actor, v_dept) or private.bom_can_plan_orders(p_actor)) then raise exception 'BOM_FORBIDDEN'; end if;
    if v_asg.changed_version > p_base and v_asg.changed_version <= p_cur then raise exception 'BOM_STALE'; end if;
    -- ช่วงที่หยุดเองแล้วแต่ยังไม่ปิด: ปิดก่อน เพื่อให้ OT ของวันนั้นอยู่ใน ot_days
    if v_asg.run_since is not null and v_now >= private.bom_work_end(v_asg.run_since, v_asg.run_ot) then
      perform private.bom_gr_work_accrue(v_asg.id);
      select * into v_asg from public.bom_gr_assignments a where a.id = v_asg.id;
    end if;
    if (v_asg.ot_days -> v_day) ? 'c' then continue; end if;
    if coalesce((v_asg.ot_days -> v_day ->> 's')::integer, 0) = 0 and not (v_day = v_today and v_asg.status = 'open') then raise exception 'BOM_INVALID_TRANSITION'; end if;
    update public.bom_gr_assignments a set
      ot_days = a.ot_days || jsonb_build_object(v_day, jsonb_build_object('s', 0) || coalesce(a.ot_days -> v_day, '{}'::jsonb) || jsonb_build_object('c', p_actor.id, 't', private.bom_ms(v_now))),
      updated_by = p_actor.id, updated_at = clock_timestamp()
    where a.id = v_asg.id;
  end loop;
  return jsonb_build_object('jobs', 0, 'orders', 0);
end;
$$;
revoke all on function private.bom_gr_confirm_ot(public.employees, jsonb, bigint, bigint) from public, anon, authenticated;

-- 6. action และส่วน -----------------------------------------------------------------------------------------------------------------
select pg_temp.patch_def('private.bom_client_actions()'::regprocedure, '''closeGrAssignment'',', '''closeGrAssignment'', ''startGrOt'', ''confirmGrOt'',');
select pg_temp.patch_def('private.bom_staff_actions()'::regprocedure, '''closeGrAssignment'',', '''closeGrAssignment'', ''startGrOt'', ''confirmGrOt'',');
select pg_temp.patch_def('private.bom_gr_section(text)'::regprocedure, $f$when 'closeGrAssignment' then 'grAssignments'$f$,
  $f$when 'closeGrAssignment' then 'grAssignments'
    when 'startGrOt' then 'grAssignments'
    when 'confirmGrOt' then 'grAssignments'$f$);
select pg_temp.patch_def('private.bom_gr_save_assignment(public.employees,text,boolean,text,jsonb,bigint,bigint)'::regprocedure,
  $f$  if p_action in ('startGrWork', 'pauseGrWork', 'submitGrWork', 'closeGrAssignment') then$f$,
  $f$  if p_action = 'confirmGrOt' then return private.bom_gr_confirm_ot(p_actor, p_rows, p_base, p_cur); end if;
  if p_action in ('startGrWork', 'startGrOt', 'pauseGrWork', 'submitGrWork', 'closeGrAssignment') then$f$);
revoke all on function private.bom_client_actions() from public, anon, authenticated;
revoke all on function private.bom_staff_actions() from public, anon, authenticated;
revoke all on function private.bom_gr_section(text) from public, anon, authenticated;
revoke all on function private.bom_gr_save_assignment(public.employees, text, boolean, text, jsonb, bigint, bigint) from public, anon, authenticated;

-- 7. snapshot / ส่วนต่าง --------------------------------------------------------------------------------------------------------------
select pg_temp.patch_def('private.bom_records(bigint)'::regprocedure, $f$'workedSec', a.worked_sec,$f$,
  $f$'workedSec', a.worked_sec, 'runOt', a.run_ot,
          'workerHead', coalesce((select private.bom_gr_is_head(e, wj.dept) from public.employees e, public.bom_jobs wj where e.id = a.worker_id and wj.id = a.job_id), false),
          'otDays', coalesce((select jsonb_agg(jsonb_build_object('date', o.key, 'sec', o.value -> 's', 'on', o.value ? 'o',
              'confirmedBy', case when o.value ? 'c' then coalesce(private.bom_person((o.value ->> 'c')::uuid), '') end, 'confirmedAt', o.value -> 't') order by o.key)
            from jsonb_each(a.ot_days) o), '[]'::jsonb),$f$);
revoke all on function private.bom_records(bigint) from public, anon, authenticated;

drop function if exists pg_temp.patch_def(regprocedure, text, text);
